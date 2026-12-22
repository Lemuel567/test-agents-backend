// Tiny structured logger. Writes JSON lines to stdout so logs are greppable.
function emit(level, msg, meta) {
  const line = { ts: new Date().toISOString(), level, msg };
  if (meta && Object.keys(meta).length) line.meta = meta;
  process.stdout.write(JSON.stringify(line) + '\n');
}

export const log = {
  info: (msg, meta) => emit('info', msg, meta),
  warn: (msg, meta) => emit('warn', msg, meta),
  error: (msg, meta) => emit('error', msg, meta),
  debug: (msg, meta) => { if (process.env.SENTINEL_DEBUG) emit('debug', msg, meta); },
};
