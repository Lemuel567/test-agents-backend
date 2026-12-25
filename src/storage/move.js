// Takes all accounts and reports along from one Postgres database to another.
// What others need comes first, and the column says how to take a part at a time.
const TABLES = [['users', 'id'], ['sessions', 'token_hash'], ['scans', 'id'], ['answers', 'scan_id'], ['missed', 'id'], ['lessons', 'id']];

// All or nothing, so a move that breaks off can simply be tried again. The old database stays as it is.
export async function moveEverything(from, to) {
  await from.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY'); // As it was at one moment, even if someone still uses it
  if (!(await from.query("SELECT to_regclass('users') AS found")).rows[0].found) return { people: 0, reports: 0 }; // It was never used.
  await to.query('BEGIN');
  const count = {};
  for (const [table, column] of TABLES) {
    const all = (await from.query(`SELECT DISTINCT ${column} AS id FROM ${table}`)).rows.map((r) => r.id);
    const atOnce = table === 'scans' ? 1 : 200; // Reports are large.
    for (let i = 0; i < all.length; i += atOnce) {
      const { rows } = await from.query(`SELECT json_agg(t)::text AS part FROM ${table} t WHERE ${column} = ANY($1)`, [all.slice(i, i + atOnce)]);
      await to.query(`INSERT INTO ${table} SELECT * FROM json_populate_recordset(NULL::${table}, $1::json) ON CONFLICT DO NOTHING`, [rows[0].part]);
    }
    count[table] = all.length;
  }
  await to.query('COMMIT');
  await from.query('COMMIT');
  return { people: count.users, reports: count.scans };
}
