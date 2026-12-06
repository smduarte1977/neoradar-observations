-- OBS Card: o administrador apaga cartões (ex.: linhas importadas que não são da unidade) e campo "Detalhe do local".
-- Cada cartão apagado fica guardado por inteiro em obs_deleted_cards (cartão, ações, eventos e anexos), com quem apagou
-- e quando; as fotos continuam no armazenamento. Assim, um cartão apagado por engano pode ser recuperado.

create table if not exists public.obs_deleted_cards (
  id bigint generated always as identity primary key,
  unit_id uuid not null references public.logbook_units(id),
  card_id uuid not null,
  protocol text not null,
  snapshot jsonb not null,
  reason text,
  deleted_by text not null,
  deleted_by_name text,
  deleted_at timestamptz not null default now()
);
create index if not exists obs_deleted_cards_unit on public.obs_deleted_cards (unit_id, deleted_at desc);
alter table public.obs_deleted_cards enable row level security;
-- sem políticas: nenhuma leitura ou gravação direta; só pela função abaixo

-- p_cards: lista JSON de ids dos cartões
create or replace function public.obs_delete_cards(p_unit uuid, p_cards jsonb, p_reason text default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_a record; c public.obs_cards; v_n int := 0; v_ids uuid[];
begin
  if not public.obs_can(p_unit, 'admin') then raise exception 'OBS_FORBIDDEN'; end if;
  if jsonb_typeof(p_cards) is distinct from 'array' then raise exception 'OBS_INVALID'; end if;
  select coalesce(array_agg(x::uuid), '{}') into v_ids from jsonb_array_elements_text(p_cards) x;
  if cardinality(v_ids) = 0 then return 0; end if;
  if cardinality(v_ids) > 2000 then raise exception 'OBS_TOO_MANY'; end if;
  select * into v_a from public.obs_actor(p_unit);
  for c in select * from public.obs_cards where unit_id = p_unit and id = any(v_ids) for update loop
    insert into public.obs_deleted_cards (unit_id, card_id, protocol, snapshot, reason, deleted_by, deleted_by_name)
    values (c.unit_id, c.id, c.protocol, jsonb_build_object(
        'card', to_jsonb(c),
        'actions', (select coalesce(jsonb_agg(to_jsonb(x) order by x.seq), '[]'::jsonb) from public.obs_actions x where x.card_id = c.id),
        'events', (select coalesce(jsonb_agg(to_jsonb(x) order by x.at, x.id), '[]'::jsonb) from public.obs_events x where x.card_id = c.id),
        'attachments', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]'::jsonb) from public.obs_attachments x where x.card_id = c.id)),
      nullif(trim(p_reason), ''), v_a.email, v_a.name);
    delete from public.obs_events where card_id = c.id;
    delete from public.obs_attachments where card_id = c.id;
    delete from public.obs_actions where card_id = c.id;
    delete from public.obs_cards where id = c.id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke all on function public.obs_delete_cards(uuid, jsonb, text) from public, anon;
grant execute on function public.obs_delete_cards(uuid, jsonb, text) to authenticated;

-- Campo "Detalhe do local" (texto livre, opcional) logo depois de "Unidade e área ou local": a planilha antiga tinha o
-- local escrito à mão (ex.: "Camarote 617", "Corredor das câmaras frias"). Nova versão publicada da configuração.
do $$
declare u record; v_cfg jsonb; v_new jsonb; v_loc int; v int;
begin
  for u in select unit_id, config from public.obs_field_configs where status = 'published' loop
    v_cfg := u.config;
    if exists (select 1 from jsonb_array_elements(v_cfg -> 'fields') f where f ->> 'key' = 'location_detail') then continue; end if;
    select coalesce((f ->> 'form_order')::int, 5) into v_loc from jsonb_array_elements(v_cfg -> 'fields') f where f ->> 'key' = 'location';
    select jsonb_agg(case when (f ->> 'form_order')::numeric > v_loc then jsonb_set(f, '{form_order}', to_jsonb((f ->> 'form_order')::int + 1)) else f end order by ord)
      into v_new from jsonb_array_elements(v_cfg -> 'fields') with ordinality as t(f, ord);
    v_new := v_new || jsonb_build_array(jsonb_build_object(
      'key', 'location_detail', 'label', 'Detalhe do local',
      'label_i18n', jsonb_build_object('pt', 'Detalhe do local', 'en', 'Location detail', 'es', 'Detalle del lugar', 'no', 'Detaljer om stedet'),
      'help', 'Ex.: camarote 617, corredor das câmaras frias, escada do casario de proa.',
      'help_i18n', jsonb_build_object('pt', 'Ex.: camarote 617, corredor das câmaras frias, escada do casario de proa.',
        'en', 'E.g. cabin 617, cold room corridor, forward accommodation stairs.',
        'es', 'Ej.: camarote 617, pasillo de las cámaras frías, escalera de la superestructura de proa.',
        'no', 'F.eks. lugar 617, korridoren ved kjølerommene, trappen i forre boligdel.'),
      'builtin', false, 'type', 'text', 'category', 'identificacao', 'active', true,
      'show', jsonb_build_object('open', true, 'treatment', true, 'table', false, 'filters', false, 'export', true),
      'form_order', v_loc + 1, 'table_order', 19, 'required', jsonb_build_object('stages', '[]'::jsonb, 'types', '[]'::jsonb),
      'perms', jsonb_build_object('read', '[]'::jsonb, 'edit', '[]'::jsonb)));
    select coalesce(max(version), 0) + 1 into v from public.obs_field_configs where unit_id = u.unit_id;
    delete from public.obs_field_configs where unit_id = u.unit_id and status = 'draft';
    update public.obs_field_configs set status = 'archived' where unit_id = u.unit_id and status = 'published';
    insert into public.obs_field_configs (unit_id, version, status, config, created_by, published_at, published_by)
    values (u.unit_id, v, 'published', jsonb_set(v_cfg, '{fields}', v_new), 'migracao', now(), 'migracao');
  end loop;
end $$;
