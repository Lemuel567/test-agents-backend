// Reads an answer that arrives in small pieces. So nobody has to guess how long a slow model may think before it is given up.
const MOST = 2_000_000; // Characters
// Ways of the services to say that they stopped the answer themselves
const STOPPED = /safety|content_filter|blocked|prohibited|recitation|spii|blocklist/i;

// Models are asked for plain JSON. Some still put it in a box or write a sentence before it.
export function readJson(text) {
  const plain = text.replace(/^\uFEFF/, '').trim();
  for (const part of [plain, /```(?:json)?\s*\n([\s\S]*?)\n\s*```/.exec(plain)?.[1], plain.slice(plain.indexOf('{'), plain.lastIndexOf('}') + 1)]) {
    if (!part) continue;
    try {
      const value = JSON.parse(part);
      if (value && typeof value === 'object') return value;
    } catch { /* The next way may work. */ }
  }
  return null;
}

// Returns { answer, tokens } or { problem }.
export async function readAnswer(response, signal) {
  const broken = (said) => ({ problem: { kind: 'broken', said } });
  const decoder = new TextDecoder();
  let rest = '';
  let text = '';
  let end = null;
  let tokens = null;
  let failed = null;
  const take = (line) => {
    if (!line.startsWith('data:')) return;
    const data = line.slice(5).trim();
    if (!data || data === '[DONE]') return;
    const [message] = [JSON.parse(data)].flat();
    if (message.error) failed = String(message.error.message ?? message.error.code ?? 'It stopped.').slice(0, 300);
    const [choice] = message.choices ?? [];
    text += choice?.delta?.content ?? choice?.message?.content ?? '';
    end = choice?.finish_reason ?? end;
    if (message.usage) tokens = { read: message.usage.prompt_tokens ?? 0, written: message.usage.completion_tokens ?? 0 };
  };
  try {
    // Some services ignore the wish for pieces and send everything at once.
    if (/^application\/json/i.test(response.headers.get('content-type') ?? '')) take(`data:${await response.text()}`);
    else {
      for await (const piece of response.body) {
        rest += decoder.decode(piece, { stream: true });
        const lines = rest.split(/\r?\n/);
        rest = lines.pop();
        lines.forEach(take);
        if (text.length > MOST) return broken('The answer is far too long.');
      }
      take(rest);
    }
  } catch (err) {
    signal?.throwIfAborted();
    return broken(err.message);
  }
  if (failed) return broken(failed);
  if (STOPPED.test(end ?? '')) return { problem: { kind: 'refused', said: 'The service stopped the answer.' } };
  if (end === 'length') return broken('The answer was cut off.');
  const answer = readJson(text);
  return answer ? { answer, tokens } : broken('The answer is not in the agreed form.');
}
