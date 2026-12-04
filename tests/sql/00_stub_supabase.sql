-- Simulação mínima do Supabase para testar as migrações num Postgres local (não vai para o projeto real).
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$; do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
create extension if not exists pgcrypto;
create schema auth;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
grant usage on schema auth to authenticated, anon; grant execute on function auth.jwt() to authenticated, anon;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
grant usage on schema storage to authenticated; grant select, insert on storage.objects to authenticated;
-- tabelas que já existem no projeto (só o necessário)
create table public.access_list (email text primary key, name text, role text, active boolean default true);
create table public.logbook_units (id uuid primary key default gen_random_uuid(), code text unique, name text, active boolean default true);
alter table public.access_list enable row level security;
create policy al on public.access_list for select to authenticated using (true);
grant usage on schema public to authenticated, anon;
grant select on all tables in schema public to authenticated;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
insert into public.logbook_units (id, code, name) values ('da6148ce-4a6c-4785-874f-7bff19090f8e', 'sayan-polaris', 'Sayan Polaris');
