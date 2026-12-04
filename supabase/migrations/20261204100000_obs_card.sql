-- NeoRadar · OBS Card (Cartões de Observação)
-- Mesmo projeto Supabase do Emissions, do Waste Records e do Maintenance Logbook (neoradar-polaris-emissions).
-- Só cria objetos novos com prefixo obs_ (tabelas, funções, bucket obs-fotos). Não altera nenhuma tabela existente.
-- Unidades: reaproveita public.logbook_units (somente leitura, chave estrangeira).
--
-- Perfis (obs_members.role), gravados pela função entrar-central a partir do controle central (módulo obs-card):
--   observer = Ver      → abre cartões, vê os próprios e as ações atribuídas a ele
--   qsms     = Editar   → vê os cartões da unidade, analisa, classifica, atribui ações, verifica e encerra
--   admin    = Administrar → tudo do QSMS + configuração de campos, colunas, listas e matriz de risco
--
-- Direcionamento: o QSMS direciona o cartão a um departamento (lista 'department') e/ou a uma pessoa responsável
-- (ex.: Imediato, Chefe de Máquinas, Coordenador). Quem recebe vê o cartão, registra ações e a ação tomada.
--
-- Leitura dos cartões só pelas funções obs_cards_query / obs_card_get: elas aplicam a visibilidade por linha
-- (meus cartões x cartões da unidade) e a permissão de leitura de cada campo configurável.

-- ============================================================ tabelas
create table public.obs_members (
  email text not null check (email = lower(email)),
  unit_id uuid not null references public.logbook_units(id),
  role text not null check (role in ('observer', 'qsms', 'admin')),
  name text,
  company text,
  department text,                               -- código da lista 'department' (definido pelo administrador)
  active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by text,
  primary key (email, unit_id)
);
comment on table public.obs_members is 'OBS Card: perfil por unidade (observer | qsms | admin), gravado pela função entrar-central a partir do controle central de acessos (módulo obs-card).';

create table public.obs_settings (
  unit_id uuid primary key references public.logbook_units(id),
  protocol_prefix text not null default 'OBS' check (protocol_prefix ~ '^[A-Z0-9]{2,8}$'),
  risk_mode text not null default 'categories' check (risk_mode in ('categories', 'matrix')),
  risk_matrix jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by text
);

-- Listas configuráveis: empresas, locais, tipos de observação, classes de risco e listas dos campos criados.
-- Desativar nunca apaga: os cartões guardam o valor (code) e o histórico continua legível.
create table public.obs_options (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.logbook_units(id),
  list_key text not null check (list_key ~ '^[a-z][a-z0-9_:]{1,60}$'),
  code text not null check (char_length(code) between 1 and 80),
  label text not null check (char_length(label) between 1 and 200),
  label_i18n jsonb not null default '{}'::jsonb,
  sort integer not null default 0,
  active boolean not null default true,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (unit_id, list_key, code)
);

-- Configuração dos campos e colunas: um documento por versão. Rascunho → prévia → publicação.
-- config = { fields: [ {key, label, label_i18n, type, category, builtin, active, options_list,
--            required: {stages: ['open'|'treatment'|'close'], types: [codes]}, perms: {read: [roles], edit: [roles]},
--            show: {open, treatment, table, filters, export}, form_order, table_order } ] }
create table public.obs_field_configs (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.logbook_units(id),
  version integer not null,
  status text not null check (status in ('draft', 'published', 'archived')),
  config jsonb not null,
  created_at timestamptz not null default now(),
  created_by text,
  published_at timestamptz,
  published_by text,
  unique (unit_id, version)
);
create unique index obs_field_configs_one_draft on public.obs_field_configs (unit_id) where status = 'draft';
create unique index obs_field_configs_one_published on public.obs_field_configs (unit_id) where status = 'published';

create table public.obs_protocol_counters (
  unit_id uuid not null references public.logbook_units(id),
  year integer not null,
  last integer not null default 0,
  primary key (unit_id, year)
);

create table public.obs_cards (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.logbook_units(id),
  protocol text not null unique,
  client_id uuid not null unique,               -- envio idempotente: a nova tentativa devolve o mesmo cartão
  status text not null default 'aberto' check (status in ('aberto', 'em_analise', 'em_tratativa', 'aguardando_verificacao', 'encerrado')),
  observed_on date not null,
  observer_email text,
  observer_name text not null,
  filled_by_email text not null,
  filled_by_name text,
  company text not null,
  location_unit text not null,
  location text not null,
  observation_type text not null,
  description text not null check (char_length(description) <= 8000),
  risk_text text check (char_length(risk_text) <= 8000),
  immediate_action text check (char_length(immediate_action) <= 8000),
  no_immediate_action boolean not null default false,
  suggestion text check (char_length(suggestion) <= 8000),
  action_taken text check (char_length(action_taken) <= 8000),
  action_taken_by text,
  action_taken_by_name text,
  action_taken_at timestamptz,
  risk_class text not null default 'pendente',
  risk_probability text,
  risk_severity text,
  risk_classified_by text,
  risk_classified_at timestamptz,
  assigned_department text,                       -- direcionado ao departamento (lista 'department')
  assigned_email text,                            -- direcionado à pessoa responsável
  assigned_name text,
  assigned_by text,
  assigned_at timestamptz,
  custom jsonb not null default '{}'::jsonb,
  config_version integer,
  closed_at timestamptz,
  closed_by text,
  closed_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index obs_cards_unit_date on public.obs_cards (unit_id, observed_on desc);
create index obs_cards_observer on public.obs_cards (unit_id, observer_email);
create index obs_cards_filled on public.obs_cards (unit_id, filled_by_email);
create index obs_cards_status on public.obs_cards (unit_id, status);
create index obs_cards_assigned on public.obs_cards (unit_id, assigned_email);
create index obs_cards_assigned_dep on public.obs_cards (unit_id, assigned_department);

create table public.obs_actions (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references public.obs_cards(id),
  unit_id uuid not null references public.logbook_units(id),
  seq integer not null,
  description text not null check (char_length(description) between 1 and 4000),
  responsible_email text not null,
  responsible_name text,
  department text,                                -- departamento da ação (lista 'department')
  due_date date not null,
  status text not null default 'pendente' check (status in ('pendente', 'em_andamento', 'concluida', 'cancelada')),
  execution_text text check (char_length(execution_text) <= 8000),
  executed_by text,
  executed_by_name text,
  executed_at timestamptz,
  created_by text not null,
  created_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (card_id, seq)
);
create index obs_actions_resp on public.obs_actions (unit_id, responsible_email);
create index obs_actions_due on public.obs_actions (unit_id, status, due_date);

create table public.obs_events (
  id bigint generated always as identity primary key,
  card_id uuid not null references public.obs_cards(id),
  unit_id uuid not null references public.logbook_units(id),
  action_id uuid references public.obs_actions(id),
  kind text not null,
  field text,
  old_value text,
  new_value text,
  comment text,
  actor text,
  actor_name text,
  at timestamptz not null default now()
);
create index obs_events_card on public.obs_events (card_id, at);

-- kind: observation (fotos da abertura) | evidence (evidência de conclusão de uma ação) | field (campo arquivo/foto)
create table public.obs_attachments (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references public.obs_cards(id),
  unit_id uuid not null references public.logbook_units(id),
  action_id uuid references public.obs_actions(id),
  kind text not null check (kind in ('observation', 'evidence', 'field')),
  field_key text,
  path text not null unique,
  file_name text not null,
  mime text not null,
  bytes integer not null check (bytes > 0 and bytes <= 15728640),
  uploaded_by text not null,
  uploaded_by_name text,
  created_at timestamptz not null default now()
);
create index obs_attachments_card on public.obs_attachments (card_id);

-- ============================================================ RLS (escrita só por funções; leitura direta só do que não é sensível)
alter table public.obs_members enable row level security;
alter table public.obs_settings enable row level security;
alter table public.obs_options enable row level security;
alter table public.obs_field_configs enable row level security;
alter table public.obs_protocol_counters enable row level security;
alter table public.obs_cards enable row level security;
alter table public.obs_actions enable row level security;
alter table public.obs_events enable row level security;
alter table public.obs_attachments enable row level security;

-- ============================================================ funções de acesso
create or replace function public.obs_my_email() returns text
language sql stable security definer set search_path = '' as $$
  select a.email from public.access_list a
  where a.email = lower(coalesce(auth.jwt() ->> 'email', '')) and a.active
$$;

create or replace function public.obs_role(p_unit uuid) returns text
language sql stable security definer set search_path = '' as $$
  select m.role from public.obs_members m
  where m.unit_id = p_unit and m.active and m.email = public.obs_my_email()
$$;

create or replace function public.obs_can(p_unit uuid, p_min text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(case public.obs_role(p_unit)
    when 'admin' then true
    when 'qsms' then p_min in ('observer', 'qsms')
    when 'observer' then p_min = 'observer'
  end, false)
$$;

-- Quem age: nome do cadastro do módulo, senão o do access_list, senão o e-mail
create or replace function public.obs_actor(p_unit uuid) returns table(email text, name text, role text)
language sql stable security definer set search_path = '' as $$
  select e.email, coalesce(m.name, a.name, e.email), m.role
  from (select public.obs_my_email() as email) e
  left join public.obs_members m on m.unit_id = p_unit and m.email = e.email and m.active
  left join public.access_list a on a.email = e.email
  limit 1
$$;

create or replace function public.obs_my_department(p_unit uuid) returns text
language sql stable security definer set search_path = '' as $$
  select m.department from public.obs_members m
  where m.unit_id = p_unit and m.active and m.email = public.obs_my_email()
$$;

-- Quem recebeu o cartão: a pessoa direcionada ou, sem pessoa, quem é do departamento direcionado
create or replace function public.obs_is_assignee(p_card uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.obs_cards c
    where c.id = p_card and public.obs_can(c.unit_id, 'observer') and (
      c.assigned_email = public.obs_my_email()
      or (c.assigned_email is null and c.assigned_department is not null and c.assigned_department = public.obs_my_department(c.unit_id)))
  )
$$;

-- Pode ver o cartão: QSMS/Admin da unidade, quem observou, quem preencheu, quem recebeu o direcionamento,
-- o departamento direcionado, responsável por uma ação ou quem é do departamento de uma ação
create or replace function public.obs_can_see_card(p_card uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.obs_cards c
    where c.id = p_card and (
      public.obs_can(c.unit_id, 'qsms')
      or (public.obs_can(c.unit_id, 'observer') and (
        c.observer_email = public.obs_my_email() or c.filled_by_email = public.obs_my_email()
        or c.assigned_email = public.obs_my_email()
        or (c.assigned_department is not null and c.assigned_department = public.obs_my_department(c.unit_id))
        or exists (select 1 from public.obs_actions x where x.card_id = c.id and (x.responsible_email = public.obs_my_email()
             or (x.department is not null and x.department = public.obs_my_department(c.unit_id)))))))
  )
$$;

create policy obs_members_read on public.obs_members for select to authenticated
  using (email = public.obs_my_email() or public.obs_can(unit_id, 'observer'));
create policy obs_settings_read on public.obs_settings for select to authenticated using (public.obs_can(unit_id, 'observer'));
create policy obs_options_read on public.obs_options for select to authenticated using (public.obs_can(unit_id, 'observer'));
create policy obs_field_configs_read on public.obs_field_configs for select to authenticated
  using (public.obs_can(unit_id, case when status = 'published' then 'observer' else 'admin' end));
create policy obs_actions_read on public.obs_actions for select to authenticated using (public.obs_can_see_card(card_id));
create policy obs_events_read on public.obs_events for select to authenticated using (public.obs_can_see_card(card_id));
create policy obs_attachments_read on public.obs_attachments for select to authenticated using (public.obs_can_see_card(card_id));
-- obs_cards e obs_protocol_counters: sem leitura direta (só pelas funções abaixo)

-- ============================================================ configuração publicada e permissões de campo
create or replace function public.obs_published_config(p_unit uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select f.config from public.obs_field_configs f where f.unit_id = p_unit and f.status = 'published'), '{"fields":[]}'::jsonb)
$$;

-- Campos configuráveis (custom) que este perfil não pode ler saem do JSON
create or replace function public.obs_filter_custom(p_unit uuid, p_custom jsonb, p_role text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(k, v), '{}'::jsonb)
  from jsonb_each(coalesce(p_custom, '{}'::jsonb)) as e(k, v)
  where not exists (
    select 1 from jsonb_array_elements(public.obs_published_config(p_unit) -> 'fields') f
    where f ->> 'key' = e.k
      and jsonb_typeof(f -> 'perms' -> 'read') = 'array'
      and jsonb_array_length(f -> 'perms' -> 'read') > 0
      and not (f -> 'perms' -> 'read') ? p_role
  )
$$;

create or replace function public.obs_card_json(c public.obs_cards, p_role text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select (to_jsonb(c) - 'custom' - 'client_id') || jsonb_build_object('custom', public.obs_filter_custom(c.unit_id, c.custom, p_role))
$$;

-- Lista: p_scope = 'mine' (observei, preenchi ou tenho ação) | 'unit' (QSMS/Admin)
create or replace function public.obs_cards_query(p_unit uuid, p_scope text default 'mine') returns setof jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_role text := public.obs_role(p_unit); v_me text := public.obs_my_email(); v_dep text := public.obs_my_department(p_unit);
begin
  if v_role is null then raise exception 'OBS_FORBIDDEN'; end if;
  if p_scope = 'unit' and v_role not in ('qsms', 'admin') then raise exception 'OBS_FORBIDDEN'; end if;
  return query
    select public.obs_card_json(c, v_role) || jsonb_build_object(
      'departments', (select coalesce(jsonb_agg(distinct d), '[]'::jsonb) from (
          select c.assigned_department as d union select x.department from public.obs_actions x where x.card_id = c.id and x.status <> 'cancelada') s where d is not null),
      'actions_total', (select count(*) from public.obs_actions x where x.card_id = c.id and x.status <> 'cancelada'),
      'actions_open', (select count(*) from public.obs_actions x where x.card_id = c.id and x.status in ('pendente', 'em_andamento')),
      'actions_overdue', (select count(*) from public.obs_actions x where x.card_id = c.id and x.status in ('pendente', 'em_andamento') and x.due_date < current_date),
      'responsibles', (select coalesce(jsonb_agg(distinct x.responsible_email), '[]'::jsonb) from public.obs_actions x where x.card_id = c.id and x.status <> 'cancelada'),
      'photos', (select count(*) from public.obs_attachments a where a.card_id = c.id and a.kind = 'observation'))
    from public.obs_cards c
    where c.unit_id = p_unit and (
      p_scope = 'unit'
      or c.observer_email = v_me or c.filled_by_email = v_me or c.assigned_email = v_me
      or (v_dep is not null and c.assigned_department = v_dep)
      or exists (select 1 from public.obs_actions x where x.card_id = c.id and (x.responsible_email = v_me or (v_dep is not null and x.department = v_dep))))
    order by c.observed_on desc, c.created_at desc;
end $$;

create or replace function public.obs_card_get(p_card uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.obs_cards;
begin
  select * into c from public.obs_cards where id = p_card;
  if c.id is null or not public.obs_can_see_card(p_card) then raise exception 'OBS_NOT_FOUND'; end if;
  return public.obs_card_json(c, public.obs_role(c.unit_id));
end $$;

-- Ações (para a lista de vencidas e o painel): só as de cartões que a pessoa vê
create or replace function public.obs_actions_query(p_unit uuid, p_scope text default 'mine') returns setof jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_role text := public.obs_role(p_unit); v_me text := public.obs_my_email(); v_dep text := public.obs_my_department(p_unit);
begin
  if v_role is null then raise exception 'OBS_FORBIDDEN'; end if;
  if p_scope = 'unit' and v_role not in ('qsms', 'admin') then raise exception 'OBS_FORBIDDEN'; end if;
  return query
    select to_jsonb(x) || jsonb_build_object('protocol', c.protocol, 'card_status', c.status, 'observation_type', c.observation_type,
      'company', c.company, 'location', c.location, 'risk_class', c.risk_class)
    from public.obs_actions x join public.obs_cards c on c.id = x.card_id
    where x.unit_id = p_unit and (
      p_scope = 'unit' or x.responsible_email = v_me or c.observer_email = v_me or c.filled_by_email = v_me or c.assigned_email = v_me
      or (v_dep is not null and (x.department = v_dep or c.assigned_department = v_dep)))
    order by x.due_date, x.seq;
end $$;

-- ============================================================ abertura (idempotente)
create or replace function public.obs_next_protocol(p_unit uuid, p_date date) returns text
language plpgsql security definer set search_path = '' as $$
declare v_year int := extract(year from coalesce(p_date, current_date))::int; v_n int; v_prefix text;
begin
  insert into public.obs_protocol_counters (unit_id, year, last) values (p_unit, v_year, 1)
  on conflict (unit_id, year) do update set last = public.obs_protocol_counters.last + 1
  returning last into v_n;
  select coalesce((select s.protocol_prefix from public.obs_settings s where s.unit_id = p_unit), 'OBS') into v_prefix;
  return v_prefix || '-' || v_year || '-' || lpad(v_n::text, 4, '0');
end $$;

-- Valida um valor de lista configurável ativa (ou o valor que o cartão já tinha)
create or replace function public.obs_option_ok(p_unit uuid, p_list text, p_code text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.obs_options o where o.unit_id = p_unit and o.list_key = p_list and o.code = p_code and o.active)
$$;

-- Obrigatórios configurados para a etapa (campos ativos com required.stages contendo a etapa e, se houver, o tipo)
create or replace function public.obs_missing_required(p_unit uuid, p_stage text, p_type text, p_card jsonb) returns text
language sql stable security definer set search_path = '' as $$
  select f ->> 'key'
  from jsonb_array_elements(public.obs_published_config(p_unit) -> 'fields') f
  where coalesce((f ->> 'active')::boolean, true)
    and (f -> 'required' -> 'stages') ? p_stage
    and (jsonb_array_length(coalesce(f -> 'required' -> 'types', '[]'::jsonb)) = 0 or (f -> 'required' -> 'types') ? p_type)
    and (
      case when coalesce((f ->> 'builtin')::boolean, false)
        then coalesce(nullif(trim(p_card ->> (f ->> 'key')), ''), case when f ->> 'key' = 'immediate_action' and (p_card ->> 'no_immediate_action')::boolean then 'x' end) is null
             and not (f ->> 'key' = 'photos' and coalesce((p_card ->> 'photos_count')::int, 0) > 0)
             and not (f ->> 'key' = 'risk_class' and coalesce(p_card ->> 'risk_class', 'pendente') <> 'pendente')
        else (p_card -> 'custom' -> (f ->> 'key')) is null
          or (p_card -> 'custom' ->> (f ->> 'key')) in ('', '[]')
      end)
  limit 1
$$;

create or replace function public.obs_create_card(p_unit uuid, p_client_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_a record; c public.obs_cards; v_id uuid; v_protocol text; v_missing text; v_cfg int;
  v_obs_email text; v_obs_name text; v_custom jsonb;
begin
  if not public.obs_can(p_unit, 'observer') then raise exception 'OBS_FORBIDDEN'; end if;
  if p_client_id is null then raise exception 'OBS_CLIENT_ID_REQUIRED'; end if;
  select * into v_a from public.obs_actor(p_unit);
  -- Nova tentativa do mesmo envio: devolve o cartão já criado, sem duplicar
  select * into c from public.obs_cards where client_id = p_client_id;
  if c.id is not null then
    if c.filled_by_email <> v_a.email then raise exception 'OBS_CLIENT_ID_CONFLICT'; end if;
    return jsonb_build_object('id', c.id, 'protocol', c.protocol, 'existing', true);
  end if;

  if (p ->> 'observed_on') is null or (p ->> 'observed_on')::date > current_date + 1 or (p ->> 'observed_on')::date < date '2000-01-01' then
    raise exception 'OBS_DATE_INVALID';
  end if;
  if coalesce(trim(p ->> 'description'), '') = '' then raise exception 'OBS_REQUIRED:description'; end if;
  if coalesce(trim(p ->> 'company'), '') = '' then raise exception 'OBS_REQUIRED:company'; end if;
  if coalesce(trim(p ->> 'location'), '') = '' or coalesce(trim(p ->> 'location_unit'), '') = '' then raise exception 'OBS_REQUIRED:location'; end if;
  if coalesce(trim(p ->> 'observation_type'), '') = '' then raise exception 'OBS_REQUIRED:observation_type'; end if;
  if not public.obs_option_ok(p_unit, 'company', p ->> 'company') then raise exception 'OBS_OPTION_INVALID:company'; end if;
  if not public.obs_option_ok(p_unit, 'location', p ->> 'location') then raise exception 'OBS_OPTION_INVALID:location'; end if;
  if not public.obs_option_ok(p_unit, 'observation_type', p ->> 'observation_type') then raise exception 'OBS_OPTION_INVALID:observation_type'; end if;

  -- Observador: o próprio usuário, ou outra pessoa (fica guardado também quem preencheu)
  v_obs_email := nullif(lower(trim(p ->> 'observer_email')), '');
  v_obs_name := nullif(trim(p ->> 'observer_name'), '');
  if v_obs_email is null and v_obs_name is null then v_obs_email := v_a.email; v_obs_name := v_a.name; end if;
  if v_obs_email = v_a.email then v_obs_name := coalesce(v_obs_name, v_a.name); end if;
  if v_obs_name is null then
    select coalesce(m.name, v_obs_email) into v_obs_name from public.obs_members m where m.unit_id = p_unit and m.email = v_obs_email;
    v_obs_name := coalesce(v_obs_name, v_obs_email);
  end if;
  if char_length(v_obs_name) > 200 then raise exception 'OBS_FIELD_TOO_LONG'; end if;

  -- Abertura: classificação fica Pendente, a menos que o QSMS já classifique
  v_custom := coalesce(p -> 'custom', '{}'::jsonb);
  if jsonb_typeof(v_custom) <> 'object' then v_custom := '{}'::jsonb; end if;
  v_missing := public.obs_missing_required(p_unit, 'open', p ->> 'observation_type', p || jsonb_build_object('custom', v_custom, 'observer_name', v_obs_name));
  if v_missing is not null and v_missing not in ('photos') then raise exception 'OBS_REQUIRED:%', v_missing; end if;

  select f.version into v_cfg from public.obs_field_configs f where f.unit_id = p_unit and f.status = 'published';
  v_protocol := public.obs_next_protocol(p_unit, (p ->> 'observed_on')::date);

  insert into public.obs_cards (unit_id, protocol, client_id, observed_on, observer_email, observer_name, filled_by_email, filled_by_name,
    company, location_unit, location, observation_type, description, risk_text, immediate_action, no_immediate_action, suggestion,
    risk_class, custom, config_version)
  values (p_unit, v_protocol, p_client_id, (p ->> 'observed_on')::date, v_obs_email, v_obs_name, v_a.email, v_a.name,
    trim(p ->> 'company'), trim(p ->> 'location_unit'), trim(p ->> 'location'), trim(p ->> 'observation_type'), trim(p ->> 'description'),
    nullif(trim(p ->> 'risk_text'), ''), case when coalesce((p ->> 'no_immediate_action')::boolean, false) then null else nullif(trim(p ->> 'immediate_action'), '') end,
    coalesce((p ->> 'no_immediate_action')::boolean, false), nullif(trim(p ->> 'suggestion'), ''),
    'pendente', v_custom, v_cfg)
  returning id into v_id;

  insert into public.obs_events (card_id, unit_id, kind, new_value, actor, actor_name, comment)
  values (v_id, p_unit, 'created', 'aberto', v_a.email, v_a.name,
    case when v_obs_email is distinct from v_a.email then 'observer:' || v_obs_name end);
  return jsonb_build_object('id', v_id, 'protocol', v_protocol, 'existing', false);
end $$;

-- ============================================================ anexos
create or replace function public.obs_add_attachment(p_card uuid, p_kind text, p_action uuid, p_field text, p_path text, p_file_name text, p_mime text, p_bytes integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.obs_cards; v_a record; x public.obs_actions; v_id uuid; v_old uuid;
begin
  select * into c from public.obs_cards where id = p_card;
  if c.id is null or not public.obs_can_see_card(p_card) then raise exception 'OBS_FORBIDDEN'; end if;
  if split_part(p_path, '/', 1) <> c.unit_id::text or split_part(p_path, '/', 2) <> c.id::text then raise exception 'OBS_PATH_INVALID'; end if;
  if p_mime !~ '^(image/(jpeg|png|webp|heic|heif)|application/pdf)$' then raise exception 'OBS_FILE_TYPE'; end if;
  select * into v_a from public.obs_actor(c.unit_id);
  select a.id into v_old from public.obs_attachments a where a.path = p_path;
  if v_old is not null then return jsonb_build_object('id', v_old, 'existing', true); end if;
  if p_kind = 'observation' then
    -- fotos da observação: quem preencheu (na abertura ou depois) ou o QSMS
    if not (c.filled_by_email = v_a.email or c.observer_email = v_a.email or public.obs_can(c.unit_id, 'qsms')) then raise exception 'OBS_FORBIDDEN'; end if;
  elsif p_kind = 'evidence' then
    select * into x from public.obs_actions where id = p_action and card_id = p_card;
    if x.id is null then raise exception 'OBS_ACTION_INVALID'; end if;
    if not (x.responsible_email = v_a.email or public.obs_can(c.unit_id, 'qsms')) then raise exception 'OBS_FORBIDDEN'; end if;
  elsif p_kind = 'field' then
    if coalesce(p_field, '') = '' then raise exception 'OBS_FIELD_INVALID'; end if;
  else raise exception 'OBS_FILE_KIND';
  end if;
  insert into public.obs_attachments (card_id, unit_id, action_id, kind, field_key, path, file_name, mime, bytes, uploaded_by, uploaded_by_name)
  values (c.id, c.unit_id, case when p_kind = 'evidence' then p_action end, p_kind, case when p_kind = 'field' then p_field end,
    p_path, left(p_file_name, 200), p_mime, p_bytes, v_a.email, v_a.name)
  returning id into v_id;
  insert into public.obs_events (card_id, unit_id, action_id, kind, new_value, actor, actor_name)
  values (c.id, c.unit_id, case when p_kind = 'evidence' then p_action end, 'attachment:' || p_kind, left(p_file_name, 200), v_a.email, v_a.name);
  return jsonb_build_object('id', v_id, 'existing', false);
end $$;

-- ============================================================ tratativa
create or replace function public.obs_log(c public.obs_cards, p_kind text, p_field text, p_old text, p_new text, p_comment text, p_action uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_a record;
begin
  select * into v_a from public.obs_actor(c.unit_id);
  insert into public.obs_events (card_id, unit_id, action_id, kind, field, old_value, new_value, comment, actor, actor_name)
  values (c.id, c.unit_id, p_action, p_kind, p_field, p_old, p_new, nullif(trim(p_comment), ''), v_a.email, v_a.name);
end $$;

-- Recalcula o status depois de mudanças nas ações (não mexe em cartão encerrado)
create or replace function public.obs_recalc_status(p_card uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.obs_cards; v_total int; v_open int; v_new text;
begin
  select * into c from public.obs_cards where id = p_card for update;
  if c.status = 'encerrado' then return; end if;
  select count(*) filter (where status <> 'cancelada'), count(*) filter (where status in ('pendente', 'em_andamento'))
    into v_total, v_open from public.obs_actions where card_id = p_card;
  v_new := case when v_total = 0 then (case when c.status in ('em_tratativa', 'aguardando_verificacao') then 'em_analise' else c.status end)
                when v_open > 0 then 'em_tratativa' else 'aguardando_verificacao' end;
  if v_new <> c.status then
    update public.obs_cards set status = v_new, updated_at = now() where id = p_card;
    perform public.obs_log(c, 'status', 'status', c.status, v_new, null);
  end if;
end $$;

-- QSMS assume a análise (Aberto → Em análise)
create or replace function public.obs_start_analysis(p_card uuid, p_comment text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.obs_cards;
begin
  select * into c from public.obs_cards where id = p_card for update;
  if c.id is null or not public.obs_can(c.unit_id, 'qsms') then raise exception 'OBS_FORBIDDEN'; end if;
  if c.status <> 'aberto' then raise exception 'OBS_STATUS_INVALID'; end if;
  update public.obs_cards set status = 'em_analise', updated_at = now() where id = p_card;
  perform public.obs_log(c, 'status', 'status', c.status, 'em_analise', p_comment);
end $$;

-- Classificação do risco (categorias ou matriz configurada pelo QSMS). 'pendente' e 'nao_se_aplica' sempre aceitos.
create or replace function public.obs_classify(p_card uuid, p_class text, p_probability text, p_severity text, p_comment text) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.obs_cards; v_a record;
begin
  select * into c from public.obs_cards where id = p_card for update;
  if c.id is null or not public.obs_can(c.unit_id, 'qsms') then raise exception 'OBS_FORBIDDEN'; end if;
  if c.status = 'encerrado' then raise exception 'OBS_CLOSED'; end if;
  if p_class not in ('pendente', 'nao_se_aplica') and not public.obs_option_ok(c.unit_id, 'risk_class', p_class) then raise exception 'OBS_OPTION_INVALID:risk_class'; end if;
  select * into v_a from public.obs_actor(c.unit_id);
  update public.obs_cards set risk_class = p_class, risk_probability = nullif(p_probability, ''), risk_severity = nullif(p_severity, ''),
    risk_classified_by = v_a.email, risk_classified_at = now(),
    status = case when status = 'aberto' then 'em_analise' else status end, updated_at = now()
  where id = p_card;
  perform public.obs_log(c, 'classified', 'risk_class', c.risk_class, p_class, p_comment);
  if c.status = 'aberto' then perform public.obs_log(c, 'status', 'status', 'aberto', 'em_analise', null); end if;
end $$;

-- Edição de campos do cartão. Observador/quem preencheu: campos de abertura enquanto Aberto.
-- QSMS: todos os campos até o encerramento. Campos configuráveis: conforme perms.edit da configuração publicada.
create or replace function public.obs_update_card(p_card uuid, p jsonb, p_comment text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  c public.obs_cards; v_a record; v_role text; v_qsms boolean; v_owner boolean; k text; v_old text; v_new text;
  v_custom jsonb; f jsonb; v_can boolean;
  open_keys text[] := array['observed_on', 'company', 'location_unit', 'location', 'observation_type', 'description', 'risk_text',
                            'immediate_action', 'no_immediate_action', 'suggestion'];
begin
  select * into c from public.obs_cards where id = p_card for update;
  if c.id is null or not public.obs_can_see_card(p_card) then raise exception 'OBS_FORBIDDEN'; end if;
  if c.status = 'encerrado' then raise exception 'OBS_CLOSED'; end if;
  select * into v_a from public.obs_actor(c.unit_id);
  v_role := public.obs_role(c.unit_id);
  v_qsms := v_role in ('qsms', 'admin');
  v_owner := c.filled_by_email = v_a.email or c.observer_email = v_a.email;
  foreach k in array open_keys loop
    if p ? k then
      if not (v_qsms or (v_owner and c.status = 'aberto')) then raise exception 'OBS_FORBIDDEN'; end if;
      v_old := to_jsonb(c) ->> k; v_new := nullif(trim(p ->> k), '');
      if k in ('company', 'location', 'observation_type') and v_new is distinct from v_old and not public.obs_option_ok(c.unit_id, k, v_new) then
        raise exception 'OBS_OPTION_INVALID:%', k;
      end if;
      if k in ('observed_on', 'company', 'location_unit', 'location', 'observation_type', 'description') and v_new is null then raise exception 'OBS_REQUIRED:%', k; end if;
      if v_new is distinct from v_old then
        perform public.obs_log(c, 'edited', k, v_old, v_new, p_comment);
      end if;
    end if;
  end loop;
  update public.obs_cards set
    observed_on = coalesce((p ->> 'observed_on')::date, observed_on),
    company = coalesce(nullif(trim(p ->> 'company'), ''), company),
    location_unit = coalesce(nullif(trim(p ->> 'location_unit'), ''), location_unit),
    location = coalesce(nullif(trim(p ->> 'location'), ''), location),
    observation_type = coalesce(nullif(trim(p ->> 'observation_type'), ''), observation_type),
    description = coalesce(nullif(trim(p ->> 'description'), ''), description),
    risk_text = case when p ? 'risk_text' then nullif(trim(p ->> 'risk_text'), '') else risk_text end,
    no_immediate_action = case when p ? 'no_immediate_action' then coalesce((p ->> 'no_immediate_action')::boolean, false) else no_immediate_action end,
    immediate_action = case when p ? 'immediate_action' or p ? 'no_immediate_action' then
        case when coalesce((p ->> 'no_immediate_action')::boolean, no_immediate_action) then null else nullif(trim(coalesce(p ->> 'immediate_action', immediate_action)), '') end
      else immediate_action end,
    suggestion = case when p ? 'suggestion' then nullif(trim(p ->> 'suggestion'), '') else suggestion end,
    updated_at = now()
  where id = p_card;

  -- Campos configuráveis
  if jsonb_typeof(p -> 'custom') = 'object' then
    v_custom := c.custom;
    for k in select jsonb_object_keys(p -> 'custom') loop
      select x into f from jsonb_array_elements(public.obs_published_config(c.unit_id) -> 'fields') x where x ->> 'key' = k and not coalesce((x ->> 'builtin')::boolean, false);
      if f is null then raise exception 'OBS_FIELD_INVALID:%', k; end if;
      -- sem perfis definidos: QSMS, ou quem abriu enquanto Aberto; com perfis definidos: só esses perfis
      v_can := case when jsonb_array_length(coalesce(f -> 'perms' -> 'edit', '[]'::jsonb)) = 0
                  then v_qsms or (v_owner and c.status = 'aberto')
                  else (f -> 'perms' -> 'edit') ? v_role end;
      if not v_can then raise exception 'OBS_FORBIDDEN'; end if;
      if (c.custom -> k) is distinct from (p -> 'custom' -> k) then
        perform public.obs_log(c, 'edited', 'custom.' || k, c.custom ->> k, p -> 'custom' ->> k, p_comment);
        v_custom := jsonb_set(v_custom, array[k], p -> 'custom' -> k, true);
      end if;
    end loop;
    update public.obs_cards set custom = v_custom, updated_at = now() where id = p_card;
  end if;
end $$;

-- 10. Ação tomada: registrada depois, com autor e data (responsável por uma ação do cartão ou QSMS)
create or replace function public.obs_set_action_taken(p_card uuid, p_text text) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.obs_cards; v_a record;
begin
  select * into c from public.obs_cards where id = p_card for update;
  if c.id is null or not public.obs_can_see_card(p_card) then raise exception 'OBS_FORBIDDEN'; end if;
  if c.status = 'encerrado' then raise exception 'OBS_CLOSED'; end if;
  select * into v_a from public.obs_actor(c.unit_id);
  if not (public.obs_can(c.unit_id, 'qsms') or public.obs_is_assignee(c.id) or exists (select 1 from public.obs_actions x where x.card_id = c.id and x.responsible_email = v_a.email)) then
    raise exception 'OBS_FORBIDDEN';
  end if;
  if coalesce(trim(p_text), '') = '' or char_length(p_text) > 8000 then raise exception 'OBS_REQUIRED:action_taken'; end if;
  update public.obs_cards set action_taken = trim(p_text), action_taken_by = v_a.email, action_taken_by_name = v_a.name, action_taken_at = now(), updated_at = now()
  where id = p_card;
  perform public.obs_log(c, 'action_taken', 'action_taken', c.action_taken, trim(p_text), null);
end $$;

create or replace function public.obs_add_action(p_card uuid, p_description text, p_responsible text, p_due date, p_department text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.obs_cards; v_a record; v_seq int; v_id uuid; v_resp_name text; v_resp_dep text; v_dep text; v_resp text := lower(trim(p_responsible));
begin
  select * into c from public.obs_cards where id = p_card for update;
  -- QSMS, ou quem recebeu o cartão direcionado (ex.: Chefe de Máquinas distribui a ação na equipe)
  if c.id is null or not (public.obs_can(c.unit_id, 'qsms') or public.obs_is_assignee(p_card)) then raise exception 'OBS_FORBIDDEN'; end if;
  if c.status = 'encerrado' then raise exception 'OBS_CLOSED'; end if;
  if coalesce(trim(p_description), '') = '' then raise exception 'OBS_REQUIRED:action_description'; end if;
  if p_due is null then raise exception 'OBS_REQUIRED:due_date'; end if;
  select coalesce(m.name, a.name, m.email), m.department into v_resp_name, v_resp_dep
  from public.obs_members m left join public.access_list a on a.email = m.email
  where m.unit_id = c.unit_id and m.email = v_resp and m.active;
  if v_resp_name is null then raise exception 'OBS_RESPONSIBLE_INVALID'; end if;
  v_dep := coalesce(nullif(trim(p_department), ''), v_resp_dep);
  if v_dep is not null and not public.obs_option_ok(c.unit_id, 'department', v_dep) then raise exception 'OBS_OPTION_INVALID:department'; end if;
  select * into v_a from public.obs_actor(c.unit_id);
  select coalesce(max(seq), 0) + 1 into v_seq from public.obs_actions where card_id = p_card;
  insert into public.obs_actions (card_id, unit_id, seq, description, responsible_email, responsible_name, department, due_date, created_by, created_by_name)
  values (p_card, c.unit_id, v_seq, trim(p_description), v_resp, v_resp_name, v_dep, p_due, v_a.email, v_a.name)
  returning id into v_id;
  perform public.obs_log(c, 'action_added', 'action', v_dep, v_seq || ' · ' || v_resp_name || ' · ' || to_char(p_due, 'DD/MM/YYYY'), trim(p_description), v_id);
  perform public.obs_recalc_status(p_card);
  return jsonb_build_object('id', v_id, 'seq', v_seq);
end $$;

-- Direcionar o cartão a um departamento e/ou pessoa responsável (QSMS). Vazio nos dois = tira o direcionamento.
create or replace function public.obs_direct(p_card uuid, p_department text, p_responsible text, p_comment text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.obs_cards; v_a record; v_dep text := nullif(trim(p_department), ''); v_resp text := nullif(lower(trim(p_responsible)), '');
  v_name text; v_resp_dep text; v_old text; v_new text;
begin
  select * into c from public.obs_cards where id = p_card for update;
  if c.id is null or not public.obs_can(c.unit_id, 'qsms') then raise exception 'OBS_FORBIDDEN'; end if;
  if c.status = 'encerrado' then raise exception 'OBS_CLOSED'; end if;
  if v_resp is not null then
    select coalesce(m.name, a.name, m.email), m.department into v_name, v_resp_dep
    from public.obs_members m left join public.access_list a on a.email = m.email
    where m.unit_id = c.unit_id and m.email = v_resp and m.active;
    if v_name is null then raise exception 'OBS_RESPONSIBLE_INVALID'; end if;
    v_dep := coalesce(v_dep, v_resp_dep);
  end if;
  if v_dep is not null and not public.obs_option_ok(c.unit_id, 'department', v_dep) then raise exception 'OBS_OPTION_INVALID:department'; end if;
  select * into v_a from public.obs_actor(c.unit_id);
  v_old := concat_ws(' · ', c.assigned_department, c.assigned_name);
  v_new := concat_ws(' · ', v_dep, v_name);
  update public.obs_cards set assigned_department = v_dep, assigned_email = v_resp, assigned_name = v_name,
    assigned_by = v_a.email, assigned_at = now(),
    status = case when status = 'aberto' then 'em_analise' else status end, updated_at = now()
  where id = p_card;
  perform public.obs_log(c, 'directed', 'assigned', nullif(v_old, ''), nullif(v_new, ''), p_comment);
  if c.status = 'aberto' then perform public.obs_log(c, 'status', 'status', 'aberto', 'em_analise', null); end if;
end $$;

-- Atualiza uma ação: responsável registra andamento/execução; QSMS também altera prazo, responsável ou cancela.
create or replace function public.obs_update_action(p_action uuid, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare x public.obs_actions; c public.obs_cards; v_a record; v_qsms boolean; v_resp boolean; v_status text; v_name text;
begin
  select * into x from public.obs_actions where id = p_action for update;
  if x.id is null then raise exception 'OBS_NOT_FOUND'; end if;
  select * into c from public.obs_cards where id = x.card_id;
  if c.status = 'encerrado' then raise exception 'OBS_CLOSED'; end if;
  select * into v_a from public.obs_actor(c.unit_id);
  v_qsms := public.obs_can(c.unit_id, 'qsms') or public.obs_is_assignee(c.id); -- quem recebeu o cartão gerencia as ações dele
  v_resp := x.responsible_email = v_a.email and public.obs_can(c.unit_id, 'observer');
  if not (v_qsms or v_resp) then raise exception 'OBS_FORBIDDEN'; end if;
  v_status := coalesce(p ->> 'status', x.status);
  if v_status not in ('pendente', 'em_andamento', 'concluida', 'cancelada') then raise exception 'OBS_STATUS_INVALID'; end if;
  if v_status = 'cancelada' and not v_qsms then raise exception 'OBS_FORBIDDEN'; end if;
  if (p ? 'due_date' or p ? 'responsible_email' or p ? 'description') and not v_qsms then raise exception 'OBS_FORBIDDEN'; end if;
  if v_status = 'concluida' and coalesce(nullif(trim(p ->> 'execution_text'), ''), x.execution_text) is null then raise exception 'OBS_REQUIRED:execution_text'; end if;
  if p ? 'responsible_email' then
    select coalesce(m.name, m.email) into v_name from public.obs_members m where m.unit_id = c.unit_id and m.email = lower(p ->> 'responsible_email') and m.active;
    if v_name is null then raise exception 'OBS_RESPONSIBLE_INVALID'; end if;
  end if;
  update public.obs_actions set
    status = v_status,
    description = coalesce(nullif(trim(p ->> 'description'), ''), description),
    due_date = coalesce((p ->> 'due_date')::date, due_date),
    responsible_email = coalesce(lower(p ->> 'responsible_email'), responsible_email),
    responsible_name = coalesce(v_name, responsible_name),
    execution_text = coalesce(nullif(trim(p ->> 'execution_text'), ''), execution_text),
    executed_by = case when v_status = 'concluida' and x.status <> 'concluida' then v_a.email else executed_by end,
    executed_by_name = case when v_status = 'concluida' and x.status <> 'concluida' then v_a.name else executed_by_name end,
    executed_at = case when v_status = 'concluida' and x.status <> 'concluida' then now() else executed_at end,
    updated_at = now()
  where id = p_action;
  perform public.obs_log(c, 'action_updated', 'action.' || x.seq, x.status, v_status,
    coalesce(nullif(trim(p ->> 'execution_text'), ''), p ->> 'comment'), x.id);
  perform public.obs_recalc_status(c.id);
end $$;

-- Verificação e encerramento: ações concluídas (ou canceladas). Sem ações: tipo marcado como boa prática
-- (meta.close_without_action) ou justificativa obrigatória.
create or replace function public.obs_close(p_card uuid, p_comment text) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.obs_cards; v_a record; v_open int; v_total int; v_good boolean; v_missing text;
begin
  select * into c from public.obs_cards where id = p_card for update;
  if c.id is null or not public.obs_can(c.unit_id, 'qsms') then raise exception 'OBS_FORBIDDEN'; end if;
  if c.status = 'encerrado' then raise exception 'OBS_STATUS_INVALID'; end if;
  select count(*) filter (where status <> 'cancelada'), count(*) filter (where status in ('pendente', 'em_andamento'))
    into v_total, v_open from public.obs_actions where card_id = p_card;
  if v_open > 0 then raise exception 'OBS_ACTIONS_OPEN'; end if;
  select coalesce((o.meta ->> 'close_without_action')::boolean, false) into v_good
  from public.obs_options o where o.unit_id = c.unit_id and o.list_key = 'observation_type' and o.code = c.observation_type;
  if v_total = 0 and not coalesce(v_good, false) and coalesce(trim(p_comment), '') = '' then raise exception 'OBS_CLOSE_JUSTIFY'; end if;
  v_missing := public.obs_missing_required(c.unit_id, 'close', c.observation_type, to_jsonb(c));
  if v_missing is not null then raise exception 'OBS_REQUIRED:%', v_missing; end if;
  select * into v_a from public.obs_actor(c.unit_id);
  update public.obs_cards set status = 'encerrado', closed_at = now(), closed_by = v_a.email, closed_by_name = v_a.name, updated_at = now() where id = p_card;
  perform public.obs_log(c, 'status', 'status', c.status, 'encerrado', p_comment);
end $$;

create or replace function public.obs_reopen(p_card uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.obs_cards; v_open int; v_total int; v_new text;
begin
  select * into c from public.obs_cards where id = p_card for update;
  if c.id is null or not public.obs_can(c.unit_id, 'qsms') then raise exception 'OBS_FORBIDDEN'; end if;
  if c.status <> 'encerrado' then raise exception 'OBS_STATUS_INVALID'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'OBS_REOPEN_REASON'; end if;
  select count(*) filter (where status <> 'cancelada'), count(*) filter (where status in ('pendente', 'em_andamento'))
    into v_total, v_open from public.obs_actions where card_id = p_card;
  v_new := case when v_open > 0 then 'em_tratativa' when v_total > 0 then 'aguardando_verificacao' else 'em_analise' end;
  update public.obs_cards set status = v_new, closed_at = null, closed_by = null, closed_by_name = null, updated_at = now() where id = p_card;
  perform public.obs_log(c, 'reopened', 'status', 'encerrado', v_new, p_reason);
end $$;

create or replace function public.obs_add_comment(p_card uuid, p_comment text) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.obs_cards;
begin
  select * into c from public.obs_cards where id = p_card;
  if c.id is null or not public.obs_can_see_card(p_card) then raise exception 'OBS_FORBIDDEN'; end if;
  if coalesce(trim(p_comment), '') = '' or char_length(p_comment) > 4000 then raise exception 'OBS_REQUIRED:comment'; end if;
  perform public.obs_log(c, 'comment', null, null, null, p_comment);
end $$;

-- ============================================================ administração (perfil admin)
create or replace function public.obs_option_save(p_unit uuid, p_id uuid, p_list text, p_code text, p_label text, p_label_i18n jsonb, p_sort int, p_active boolean, p_meta jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_code text := coalesce(nullif(trim(p_code), ''), lower(regexp_replace(trim(p_label), '[^A-Za-z0-9]+', '_', 'g')));
begin
  if not public.obs_can(p_unit, 'admin') then raise exception 'OBS_FORBIDDEN'; end if;
  if p_id is null then
    insert into public.obs_options (unit_id, list_key, code, label, label_i18n, sort, active, meta)
    values (p_unit, p_list, left(v_code, 80), trim(p_label), coalesce(p_label_i18n, '{}'), coalesce(p_sort, 0), coalesce(p_active, true), coalesce(p_meta, '{}'))
    returning id into v_id;
  else
    -- o código não muda (os cartões guardam o código); só nome, ordem, ativo e extras
    update public.obs_options set label = trim(p_label), label_i18n = coalesce(p_label_i18n, label_i18n), sort = coalesce(p_sort, sort),
      active = coalesce(p_active, active), meta = coalesce(p_meta, meta), updated_at = now()
    where id = p_id and unit_id = p_unit returning id into v_id;
    if v_id is null then raise exception 'OBS_NOT_FOUND'; end if;
  end if;
  return v_id;
end $$;

create or replace function public.obs_settings_save(p_unit uuid, p_prefix text, p_risk_mode text, p_matrix jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.obs_can(p_unit, 'admin') then raise exception 'OBS_FORBIDDEN'; end if;
  insert into public.obs_settings (unit_id, protocol_prefix, risk_mode, risk_matrix, updated_by)
  values (p_unit, coalesce(p_prefix, 'OBS'), coalesce(p_risk_mode, 'categories'), coalesce(p_matrix, '{}'), public.obs_my_email())
  on conflict (unit_id) do update set protocol_prefix = excluded.protocol_prefix, risk_mode = excluded.risk_mode,
    risk_matrix = excluded.risk_matrix, updated_at = now(), updated_by = excluded.updated_by;
end $$;

-- Valida o documento de configuração (campos internos não podem sumir; chaves únicas e válidas)
create or replace function public.obs_config_check(p_unit uuid, p_config jsonb) returns void
language plpgsql stable security definer set search_path = '' as $$
declare v_pub jsonb := public.obs_published_config(p_unit); k text; f jsonb;
begin
  if jsonb_typeof(p_config -> 'fields') <> 'array' then raise exception 'OBS_CONFIG_INVALID'; end if;
  if (select count(*) from jsonb_array_elements(p_config -> 'fields')) <> (select count(distinct x ->> 'key') from jsonb_array_elements(p_config -> 'fields') x) then
    raise exception 'OBS_CONFIG_DUPLICATE_KEY';
  end if;
  for f in select * from jsonb_array_elements(p_config -> 'fields') loop
    if coalesce(f ->> 'key', '') !~ '^[a-z][a-z0-9_]{1,40}$' then raise exception 'OBS_CONFIG_KEY_INVALID:%', f ->> 'key'; end if;
    if coalesce(trim(f ->> 'label'), '') = '' then raise exception 'OBS_CONFIG_LABEL:%', f ->> 'key'; end if;
    if not coalesce((f ->> 'builtin')::boolean, false) and coalesce(f ->> 'type', '') not in ('text', 'textarea', 'number', 'date', 'select', 'multiselect', 'boolean', 'user', 'file') then
      raise exception 'OBS_CONFIG_TYPE:%', f ->> 'key';
    end if;
  end loop;
  -- campos já publicados não podem ser apagados (só desativados), para preservar o histórico
  for k in select x ->> 'key' from jsonb_array_elements(v_pub -> 'fields') x loop
    if not exists (select 1 from jsonb_array_elements(p_config -> 'fields') y where y ->> 'key' = k) then raise exception 'OBS_CONFIG_FIELD_REMOVED:%', k; end if;
  end loop;
  -- tipo de dado de um campo publicado não muda
  for f in select * from jsonb_array_elements(v_pub -> 'fields') loop
    if exists (select 1 from jsonb_array_elements(p_config -> 'fields') y where y ->> 'key' = f ->> 'key' and coalesce(y ->> 'type', '') <> coalesce(f ->> 'type', '')) then
      raise exception 'OBS_CONFIG_TYPE_CHANGED:%', f ->> 'key';
    end if;
  end loop;
end $$;

create or replace function public.obs_config_save_draft(p_unit uuid, p_config jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_version int;
begin
  if not public.obs_can(p_unit, 'admin') then raise exception 'OBS_FORBIDDEN'; end if;
  perform public.obs_config_check(p_unit, p_config);
  update public.obs_field_configs set config = p_config, created_at = now(), created_by = public.obs_my_email()
  where unit_id = p_unit and status = 'draft' returning version into v_version;
  if v_version is null then
    select coalesce(max(version), 0) + 1 into v_version from public.obs_field_configs where unit_id = p_unit;
    insert into public.obs_field_configs (unit_id, version, status, config, created_by) values (p_unit, v_version, 'draft', p_config, public.obs_my_email());
  end if;
  return v_version;
end $$;

create or replace function public.obs_config_publish(p_unit uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare d public.obs_field_configs;
begin
  if not public.obs_can(p_unit, 'admin') then raise exception 'OBS_FORBIDDEN'; end if;
  select * into d from public.obs_field_configs where unit_id = p_unit and status = 'draft' for update;
  if d.id is null then raise exception 'OBS_CONFIG_NO_DRAFT'; end if;
  perform public.obs_config_check(p_unit, d.config);
  update public.obs_field_configs set status = 'archived' where unit_id = p_unit and status = 'published';
  update public.obs_field_configs set status = 'published', published_at = now(), published_by = public.obs_my_email() where id = d.id;
  return d.version;
end $$;

create or replace function public.obs_config_discard_draft(p_unit uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.obs_can(p_unit, 'admin') then raise exception 'OBS_FORBIDDEN'; end if;
  delete from public.obs_field_configs where unit_id = p_unit and status = 'draft';
end $$;

-- Departamento de cada pessoa (administrador). O perfil continua vindo do login central.
create or replace function public.obs_member_set_department(p_unit uuid, p_email text, p_department text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_dep text := nullif(trim(p_department), '');
begin
  if not public.obs_can(p_unit, 'admin') then raise exception 'OBS_FORBIDDEN'; end if;
  if v_dep is not null and not public.obs_option_ok(p_unit, 'department', v_dep) then raise exception 'OBS_OPTION_INVALID:department'; end if;
  update public.obs_members set department = v_dep where unit_id = p_unit and email = lower(trim(p_email));
  if not found then raise exception 'OBS_NOT_FOUND'; end if;
end $$;

-- Pessoas da unidade (para escolher responsável, observador e campos do tipo usuário). Dados mínimos.
create or replace function public.obs_people(p_unit uuid) returns table(email text, name text, role text, company text, department text)
language sql stable security definer set search_path = '' as $$
  select m.email, coalesce(m.name, a.name, m.email), m.role, m.company, m.department
  from public.obs_members m left join public.access_list a on a.email = m.email
  where m.unit_id = p_unit and m.active and public.obs_can(p_unit, 'observer')
  order by 2
$$;

-- ============================================================ permissões de execução
revoke all on function public.obs_my_email(), public.obs_my_department(uuid), public.obs_is_assignee(uuid), public.obs_role(uuid), public.obs_can(uuid, text), public.obs_actor(uuid),
  public.obs_can_see_card(uuid), public.obs_published_config(uuid), public.obs_filter_custom(uuid, jsonb, text),
  public.obs_card_json(public.obs_cards, text), public.obs_cards_query(uuid, text), public.obs_card_get(uuid),
  public.obs_actions_query(uuid, text), public.obs_next_protocol(uuid, date), public.obs_option_ok(uuid, text, text),
  public.obs_missing_required(uuid, text, text, jsonb), public.obs_create_card(uuid, uuid, jsonb),
  public.obs_add_attachment(uuid, text, uuid, text, text, text, text, integer), public.obs_log(public.obs_cards, text, text, text, text, text, uuid),
  public.obs_recalc_status(uuid), public.obs_start_analysis(uuid, text), public.obs_classify(uuid, text, text, text, text),
  public.obs_update_card(uuid, jsonb, text), public.obs_set_action_taken(uuid, text), public.obs_add_action(uuid, text, text, date, text),
  public.obs_direct(uuid, text, text, text), public.obs_member_set_department(uuid, text, text),
  public.obs_update_action(uuid, jsonb), public.obs_close(uuid, text), public.obs_reopen(uuid, text), public.obs_add_comment(uuid, text),
  public.obs_option_save(uuid, uuid, text, text, text, jsonb, int, boolean, jsonb), public.obs_settings_save(uuid, text, text, jsonb),
  public.obs_config_check(uuid, jsonb), public.obs_config_save_draft(uuid, jsonb), public.obs_config_publish(uuid),
  public.obs_config_discard_draft(uuid), public.obs_people(uuid)
  from public, anon;

-- Funções que o site chama (as auxiliares ficam só para uso interno e para as políticas)
grant execute on function public.obs_my_email(), public.obs_role(uuid), public.obs_can(uuid, text), public.obs_can_see_card(uuid),
  public.obs_cards_query(uuid, text), public.obs_card_get(uuid), public.obs_actions_query(uuid, text),
  public.obs_create_card(uuid, uuid, jsonb), public.obs_add_attachment(uuid, text, uuid, text, text, text, text, integer),
  public.obs_start_analysis(uuid, text), public.obs_classify(uuid, text, text, text, text), public.obs_update_card(uuid, jsonb, text),
  public.obs_set_action_taken(uuid, text), public.obs_add_action(uuid, text, text, date, text), public.obs_update_action(uuid, jsonb),
  public.obs_direct(uuid, text, text, text), public.obs_member_set_department(uuid, text, text), public.obs_is_assignee(uuid),
  public.obs_close(uuid, text), public.obs_reopen(uuid, text), public.obs_add_comment(uuid, text),
  public.obs_option_save(uuid, uuid, text, text, text, jsonb, int, boolean, jsonb), public.obs_settings_save(uuid, text, text, jsonb),
  public.obs_config_save_draft(uuid, jsonb), public.obs_config_publish(uuid), public.obs_config_discard_draft(uuid), public.obs_people(uuid)
  to authenticated;

-- ============================================================ fotos e evidências (bucket privado)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('obs-fotos', 'obs-fotos', false, 15728640, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'])
on conflict (id) do nothing;

-- Caminho: <unit_id>/<card_id>/<arquivo>. Lê e grava quem vê o cartão, só na pasta da unidade certa
-- (a função obs_add_attachment confere depois o tipo de anexo e quem pode registrá-lo).
create or replace function public.obs_storage_ok(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_parts text[] := string_to_array(p_name, '/'); v_card uuid;
begin
  if array_length(v_parts, 1) <> 3 or v_parts[2] !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
  v_card := v_parts[2]::uuid;
  return exists (select 1 from public.obs_cards c where c.id = v_card and c.unit_id::text = v_parts[1]) and public.obs_can_see_card(v_card);
end $$;
revoke all on function public.obs_storage_ok(text) from public, anon;
grant execute on function public.obs_storage_ok(text) to authenticated;

create policy obs_fotos_read on storage.objects for select to authenticated
  using (bucket_id = 'obs-fotos' and public.obs_storage_ok(name));
create policy obs_fotos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'obs-fotos' and public.obs_storage_ok(name));
