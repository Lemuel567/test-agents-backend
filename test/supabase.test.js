// Supabase answers every browser directly. So the rules in the database decide whether people can make themselves an administrator.
import { cases, line } from './pairs.js';

const pkg = { '@supabase/supabase-js': '2.0.0', react: '19.0.0' };
const client = { 'src/lib/supabase.js': line("import { createClient } from '@supabase/supabase-js';", 'export const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY);') };
const table = (...columns) => line('create table public.profiles (', '  id uuid primary key references auth.users(id) on delete cascade,', '  name text not null,', ...columns.map((c, i) => `  ${c}${i < columns.length - 1 ? ',' : ''}`), ');', 'alter table public.profiles enable row level security;');
const role = "role text not null default 'member' check (role in ('admin', 'member'))";
const sql = (...rows) => ({ ...client, 'supabase/migrations/001_start.sql': line(...rows) });
const own = 'create policy "Users can update own profile" on public.profiles for update using (auth.uid() = id);';
const admins = "create policy \"Admins manage everything\" on public.profiles for all using (exists (select 1 from public.profiles where id = auth.uid() and role = 'admin'));";

cases([
  {
    rule: 'role-from-browser', about: 'people who change their own row in Supabase', pkg, sure: true,
    fine: [
      sql(table(role), admins),
      sql(table('avatar_url text'), own),
      sql(table(role), own, 'revoke update on public.profiles from authenticated, anon;', 'grant update (name) on public.profiles to authenticated;'),
      sql(table(role), "create policy \"Users can update own profile\" on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id and role = 'member');"),
      sql(table(role), own, 'create function public.keep_role() returns trigger language plpgsql as $$', 'begin', '  if new.role <> old.role then', "    raise exception 'no';", '  end if;', '  return new;', 'end;', '$$;', 'create trigger keep_role before update on public.profiles for each row execute function public.keep_role();'),
      sql(table(role), "create policy \"Join\" on public.profiles for insert with check (auth.uid() = id and role = 'member');"),
      sql(table(role), 'create policy "Join" on public.profiles for insert with check (auth.uid() = id);', 'create function public.handle_new_user() returns trigger language plpgsql security definer as $$ begin insert into public.profiles (id, name) values (new.id, new.email); return new; end; $$;', 'create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();'),
    ],
    flawed: [
      sql(table(role), own),
      sql(table('is_admin boolean default false'), 'CREATE POLICY own ON profiles FOR ALL TO authenticated USING ((select auth.uid()) = id) WITH CHECK ((select auth.uid()) = id);'),
      sql(table('avatar_url text'), own, "alter table public.profiles add column if not exists role text default 'member';"),
      sql(table(role), 'create policy "Join" on public.profiles for insert with check (auth.uid() = id);'),
      { ...client, 'database_schema.sql': line('CREATE TABLE IF NOT EXISTS profiles (', '  id UUID PRIMARY KEY REFERENCES auth.users(id),', "  role TEXT NOT NULL CHECK (role IN ('ADMIN', 'STUDENT')),", '  phone TEXT', ');', 'ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;', 'CREATE POLICY "Users can update own profile" ON profiles FOR UPDATE USING (auth.uid() = id);') },
    ],
  },
  {
    rule: 'mass-assignment', about: 'people who give themselves credits in Supabase', pkg, sure: true,
    fine: [sql(table('credits integer not null default 0'), 'create policy "See own" on public.profiles for select using (auth.uid() = id);'), sql(table('bio text'), own)],
    flawed: [sql(table('credits integer not null default 0', 'bio text'), own), sql(table("plan text default 'free'"), own)],
  },
  {
    rule: 'table-open-to-all', about: 'rows in the name of somebody else', pkg, sure: true,
    fine: [
      sql('create table public.messages (id uuid primary key, name text, text text);', 'alter table public.messages enable row level security;', 'create policy "Write to us" on public.messages for insert with check (true);'),
      sql('create table public.posts (id uuid primary key, user_id uuid not null references auth.users(id), text text);', 'alter table public.posts enable row level security;', 'create policy "Write" on public.posts for insert with check (auth.uid() = user_id);'),
    ],
    flawed: sql('create table public.posts (id uuid primary key, user_id uuid not null references auth.users(id), text text);', 'alter table public.posts enable row level security;', 'create policy "Write" on public.posts for insert with check (true);'),
  },
]);
