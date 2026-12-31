// Which AI model this server may use, and for whose apps. Without a key or an address there is none, and nothing else changes.
import net from 'node:net';
import { addressKind } from '../engine/net.js';

const GOOGLE = 'https://generativelanguage.googleapis.com/v1beta/openai';
// Google gives all of these away for free (December 2026). When the free limit of one is used up, the next one takes over.
const FREE_MODELS = ['gemini-helium', 'gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'];
const MOST_PARTS = 3; // An app is read in this many parts at most. Each of them takes three questions.

// "computer" and "network": the code goes no further than that.
function placeOf(host) {
  const name = host.replace(/^\[|\]$/g, '');
  if (/^(localhost|127\.|::1$|host\.docker\.internal$)/i.test(name)) return 'computer';
  return (net.isIP(name) && addressKind(name) === 'local') || /\.(?:local|lan|home|internal)$/i.test(name) || !/[.:]/.test(name) ? 'network' : 'internet';
}

// A key can be copied with quotes or a line break around it. No message may repeat it.
function readKey(name, value) {
  const key = value?.trim().replace(/^(["'])(.*)\1$/, '$2').trim();
  if (!key) return null;
  if (!/^[\x21-\x7E]{8,500}$/.test(key)) throw new Error(`${name} does not look like a key. Copy it once more, without spaces.`);
  return key;
}

// url: the address of a service, or null for Google. everyone: whether all people who use this server may use the AI model, or only its owner
export function readAiSettings({ url, key, googleKey, model, forWhom, isPrivate }) {
  const name = model?.trim();
  if (!['', 'owner', 'everyone'].includes(forWhom?.trim() ?? '')) throw new Error(`AI_FOR has to be "owner" or "everyone". It is "${forWhom}".`);
  const everyone = isPrivate || forWhom?.trim() === 'everyone';
  if (!url) {
    const own = readKey('GEMINI_API_KEY', googleKey);
    if (!own) return null;
    return { url: new URL(GOOGLE), key: own, models: name ? [name] : FREE_MODELS, name: 'Google', place: 'internet', isGoogle: true, everyone, room: 150_000, most: MOST_PARTS, isBrief: false };
  }
  if (!name) throw new Error('AI_MODEL is missing. Write down the name of the AI model that AI_URL should use.');
  // Ollama on this computer can also pass questions on to a model in its cloud, such as gemma4:cloud.
  const isPassedOn = /[:-]cloud$/i.test(name);
  const place = isPassedOn ? 'internet' : placeOf(url.hostname);
  if (url.protocol !== 'https:' && placeOf(url.hostname) === 'internet') throw new Error('AI_URL has to begin with https://, because code would travel unprotected otherwise.');
  const isGoogle = url.hostname === new URL(GOOGLE).hostname;
  // Small computers read slowly, and the models on them forget what stood at the beginning of a long text.
  const isNear = place !== 'internet';
  return {
    url, key: readKey('AI_KEY', key), models: [name], name: isGoogle ? 'Google' : isPassedOn ? 'Ollama' : isNear ? `the AI model ${place === 'computer' ? 'on this computer' : 'in this network'}` : url.hostname, place, isGoogle, everyone,
    room: isNear ? 60_000 : 150_000, most: isNear ? 2 : MOST_PARTS, isBrief: isNear,
  };
}
