// Keeps everything in a Postgres database, for servers whose own disk is wiped at every start, such as the free ones of Render.
import { HttpError } from '../http-error.js';

const MB = 1024 * 1024;
const MOST_TRIES = 3;
// The line broke, so it is worth trying again. A free database goes to sleep when nobody needs it, and closes its lines then.
const isLost = (err) => /^(ECONN\w+|EPIPE|ETIMEDOUT|08\w{3}|57P0[123])$/.test(err.code) || /connection (was closed|terminated|error)|client has encountered a connection error/i.test(err.message);
// Mistakes in what SENTINEL itself asked for. Everything else says that the database is not there for it.
const isOwnMistake = (err) => /^(0A|2[1-7]|42)/.test(err.code);
const FULL = '53100';
const BIG_NUMBER = 20; // What Postgres calls the type BIGINT. Its driver hands those over as text, because they can be too large for JavaScript.

export async function openPostgres(url, tables, { mostMb }) {
  const { default: pg } = await import('pg');
  const isOpen = url.searchParams.get('sslmode') === 'disable' || /^(localhost|127\.|\[::1\])/.test(url.hostname);
  const pool = new pg.Pool({
    host: url.hostname.replace(/^\[|\]$/g, ''), port: Number(url.port) || 5432, database: decodeURIComponent(url.pathname.slice(1)),
    user: decodeURIComponent(url.username), password: decodeURIComponent(url.password),
    ssl: !isOpen, // The certificate is always checked.
    max: 4, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 15_000, query_timeout: 20_000, keepAlive: true, application_name: 'sentinel',
    types: { getTypeParser: (type, format) => (type === BIG_NUMBER ? Number : pg.types.getTypeParser(type, format)) },
  });
  // A line that breaks says so twice: to whoever waits for an answer, and here. Without these two, the second one would end the server.
  pool.on('error', () => {});
  pool.on('connect', (client) => client.on('error', () => {}));

  async function use(work) {
    for (let tries = 1; ; tries++) {
      let client = null;
      try {
        client = await pool.connect();
        const result = await work(client);
        client.release();
        return result;
      } catch (err) {
        client?.release(true); // This line is not used again. That also undoes changes that belong together.
        if ((client && !isLost(err)) || tries >= MOST_TRIES) throw err;
        await new Promise((resolve) => setTimeout(resolve, tries * 500));
      }
    }
  }
  const ask = (work) => use(work).catch((err) => {
    if (isOwnMistake(err)) throw err;
    console.error('The database does not answer:', err.message);
    throw err.code === FULL ? new HttpError(507, 'This server is full, so it cannot keep anything new at the moment.', { cause: err }) : new HttpError(503, 'SENTINEL cannot reach its database at the moment. Try again in a minute.', { cause: err });
  });

  // The SQL has a question mark for each value, and Postgres wants $1, $2 and so on.
  const numbered = new Map();
  const n = (sql) => {
    if (!numbered.has(sql)) {
      let count = 0;
      numbered.set(sql, sql.replace(/\?/g, () => `$${++count}`));
    }
    return numbered.get(sql);
  };

  // Two servers may start at the same time, so the second one waits for the first.
  await use((client) => client.query(`BEGIN; SELECT pg_advisory_xact_lock(7364); ${tables}; COMMIT`)).catch(async (err) => {
    await pool.end();
    throw new Error(`The database in DATABASE_URL could not be opened: ${err.message}`, { cause: err });
  });
  return {
    rows: async (sql, ...values) => (await ask((client) => client.query(n(sql), values))).rows,
    run: async (sql, ...values) => (await ask((client) => client.query(n(sql), values))).rowCount,
    together: (steps) => ask(async (client) => {
      await client.query('BEGIN');
      for (const [sql, ...values] of steps) await client.query(n(sql), values);
      await client.query('COMMIT');
    }),
    // Reports take by far the most space. Postgres uses the space of deleted ones again, so only those that are still there count.
    async room() {
      const { rows } = await ask((client) => client.query(`SELECT (pg_database_size(current_database()) - pg_total_relation_size('scans')
        + coalesce((SELECT sum(pg_column_size(report)) FROM scans), 0) * 1.1)::bigint AS used`));
      return mostMb * MB - rows[0].used;
    },
    close: () => pool.end(),
  };
}
