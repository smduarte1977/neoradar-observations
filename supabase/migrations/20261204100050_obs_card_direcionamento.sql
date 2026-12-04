-- NeoRadar · OBS Card: direcionamento do cartão e das ações a departamento e pessoa responsável
-- (ex.: Imediato, Chefe de Máquinas, Coordenador). Quem recebe vê o cartão, distribui ações à equipe e registra a ação tomada.
-- Só altera tabelas obs_ criadas na migração anterior.
alter table public.obs_members add column department text;
alter table public.obs_cards add column assigned_department text, add column assigned_email text, add column assigned_name text,
  add column assigned_by text, add column assigned_at timestamptz;
alter table public.obs_actions add column department text;
create index obs_cards_assigned on public.obs_cards (unit_id, assigned_email);
create index obs_cards_assigned_dep on public.obs_cards (unit_id, assigned_department);


create or replace function public.obs_my_department(p_unit uuid) returns text
language sql stable security definer set search_path = '' as $$
  select m.department from public.obs_members m
  where m.unit_id = p_unit and m.active and m.email = public.obs_my_email()
$$;

create or replace function public.obs_is_assignee(p_card uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.obs_cards c
    where c.id = p_card and public.obs_can(c.unit_id, 'observer') and (
      c.assigned_email = public.obs_my_email()
      or (c.assigned_email is null and c.assigned_department is not null and c.assigned_department = public.obs_my_department(c.unit_id)))
  )
$$;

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

drop function public.obs_add_action(uuid, text, text, date);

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

create or replace function public.obs_member_set_department(p_unit uuid, p_email text, p_department text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_dep text := nullif(trim(p_department), '');
begin
  if not public.obs_can(p_unit, 'admin') then raise exception 'OBS_FORBIDDEN'; end if;
  if v_dep is not null and not public.obs_option_ok(p_unit, 'department', v_dep) then raise exception 'OBS_OPTION_INVALID:department'; end if;
  update public.obs_members set department = v_dep where unit_id = p_unit and email = lower(trim(p_email));
  if not found then raise exception 'OBS_NOT_FOUND'; end if;
end $$;

drop function public.obs_people(uuid);

create or replace function public.obs_people(p_unit uuid) returns table(email text, name text, role text, company text, department text)
language sql stable security definer set search_path = '' as $$
  select m.email, coalesce(m.name, a.name, m.email), m.role, m.company, m.department
  from public.obs_members m left join public.access_list a on a.email = m.email
  where m.unit_id = p_unit and m.active and public.obs_can(p_unit, 'observer')
  order by 2
$$;

revoke all on function public.obs_my_department(uuid), public.obs_is_assignee(uuid), public.obs_add_action(uuid, text, text, date, text),
  public.obs_direct(uuid, text, text, text), public.obs_member_set_department(uuid, text, text), public.obs_people(uuid) from public, anon;
grant execute on function public.obs_is_assignee(uuid), public.obs_add_action(uuid, text, text, date, text),
  public.obs_direct(uuid, text, text, text), public.obs_member_set_department(uuid, text, text), public.obs_people(uuid) to authenticated;
