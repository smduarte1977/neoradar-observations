-- NeoRadar · OBS Card: campos no modelo da planilha OBS CARD usada pela operação (pedido do Sergio, 05/12/2026).
-- Empresa deixa de ser obrigatória (lista de exemplo com as empresas do POB), entram "Seu departamento", "Subcategoria",
-- "Deseja retorno?" e "Retorno ao autor"; tipos de observação e locais iguais aos da planilha; severidade × frequência na
-- matriz de risco 5 × 5 com o avaliador do cartão. Tudo em português e inglês (e espanhol/norueguês nas telas).
-- Só mexe em tabelas obs_*.

alter table public.obs_cards alter column company drop not null;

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
  if coalesce(trim(p ->> 'location'), '') = '' or coalesce(trim(p ->> 'location_unit'), '') = '' then raise exception 'OBS_REQUIRED:location'; end if;
  if coalesce(trim(p ->> 'observation_type'), '') = '' then raise exception 'OBS_REQUIRED:observation_type'; end if;
  if nullif(trim(p ->> 'company'), '') is not null and not public.obs_option_ok(p_unit, 'company', trim(p ->> 'company')) then raise exception 'OBS_OPTION_INVALID:company'; end if;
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
    nullif(trim(p ->> 'company'), ''), trim(p ->> 'location_unit'), trim(p ->> 'location'), trim(p ->> 'observation_type'), trim(p ->> 'description'),
    nullif(trim(p ->> 'risk_text'), ''), case when coalesce((p ->> 'no_immediate_action')::boolean, false) then null else nullif(trim(p ->> 'immediate_action'), '') end,
    coalesce((p ->> 'no_immediate_action')::boolean, false), nullif(trim(p ->> 'suggestion'), ''),
    'pendente', v_custom, v_cfg)
  returning id into v_id;

  insert into public.obs_events (card_id, unit_id, kind, new_value, actor, actor_name, comment)
  values (v_id, p_unit, 'created', 'aberto', v_a.email, v_a.name,
    case when v_obs_email is distinct from v_a.email then 'observer:' || v_obs_name end);
  return jsonb_build_object('id', v_id, 'protocol', v_protocol, 'existing', false);
end $$;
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
      if k in ('company', 'location', 'observation_type') and v_new is not null and v_new is distinct from v_old and not public.obs_option_ok(c.unit_id, k, v_new) then
        raise exception 'OBS_OPTION_INVALID:%', k;
      end if;
      if k in ('observed_on', 'location_unit', 'location', 'observation_type', 'description') and v_new is null then raise exception 'OBS_REQUIRED:%', k; end if;
      if v_new is distinct from v_old then
        perform public.obs_log(c, 'edited', k, v_old, v_new, p_comment);
      end if;
    end if;
  end loop;
  update public.obs_cards set
    observed_on = coalesce((p ->> 'observed_on')::date, observed_on),
    company = case when p ? 'company' then nullif(trim(p ->> 'company'), '') else company end,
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

insert into public.obs_options (unit_id, list_key, code, label, label_i18n, sort, meta)
select u.id, 'observation_type', v.code, v.label, v.i18n, v.sort, v.meta
from public.logbook_units u, (values
    ('condicao_insegura', 'Condição insegura', '{"en": "Unsafe condition", "es": "Condición insegura", "no": "Usikker tilstand"}'::jsonb, 1, '{"color": "alert"}'::jsonb),
    ('comportamento_inseguro', 'Ato inseguro', '{"en": "Unsafe act", "es": "Acto inseguro", "no": "Usikker handling"}'::jsonb, 2, '{"color": "amber"}'::jsonb),
    ('boa_pratica', 'Observação positiva', '{"en": "Positive observation", "es": "Observación positiva", "no": "Positiv observasjon"}'::jsonb, 3, '{"color": "signal", "close_without_action": true}'::jsonb),
    ('oportunidade_melhoria', 'Sugestão', '{"en": "Suggestion", "es": "Sugerencia", "no": "Forslag"}'::jsonb, 4, '{"color": "radar"}'::jsonb),
    ('acidente', 'Acidente', '{"en": "Accident", "es": "Accidente", "no": "Ulykke"}'::jsonb, 5, '{"color": "alert"}'::jsonb),
    ('parada_trabalho', 'Parada de trabalho', '{"en": "Work stoppage", "es": "Parada de trabajo", "no": "Arbeidsstans"}'::jsonb, 6, '{"color": "amber"}'::jsonb)
  ) as v(code, label, i18n, sort, meta)
on conflict (unit_id, list_key, code) do update set label = excluded.label, label_i18n = excluded.label_i18n, sort = excluded.sort, meta = public.obs_options.meta || excluded.meta, active = true, updated_at = now();

insert into public.obs_options (unit_id, list_key, code, label, label_i18n, sort, meta)
select u.id, 'subcategory', v.code, v.label, v.i18n, v.sort, v.meta
from public.logbook_units u, (values
    ('manutencao', 'Manutenção', '{"en": "Maintenance", "es": "Mantenimiento", "no": "Vedlikehold"}'::jsonb, 1, '{}'::jsonb),
    ('percepcao_risco', 'Percepção de risco', '{"en": "Risk perception", "es": "Percepción de riesgo", "no": "Risikoforståelse"}'::jsonb, 2, '{}'::jsonb),
    ('organizacao_limpeza', 'Organização e limpeza', '{"en": "Housekeeping", "es": "Orden y limpieza", "no": "Orden og renhold"}'::jsonb, 3, '{}'::jsonb),
    ('procedimento', 'Procedimento', '{"en": "Procedure", "es": "Procedimiento", "no": "Prosedyre"}'::jsonb, 4, '{}'::jsonb),
    ('equipamentos_ferramentas', 'Equipamentos e ferramentas', '{"en": "Equipment and tools", "es": "Equipos y herramientas", "no": "Utstyr og verktøy"}'::jsonb, 5, '{}'::jsonb),
    ('epi_capacete', 'EPI - Capacete', '{"en": "PPE - Helmet", "es": "EPP - Casco", "no": "PVU - Hjelm"}'::jsonb, 6, '{}'::jsonb),
    ('epi_oculos', 'EPI - Óculos', '{"en": "PPE - Safety glasses", "es": "EPP - Gafas", "no": "PVU - Vernebriller"}'::jsonb, 7, '{}'::jsonb),
    ('epi_luvas', 'EPI - Luvas', '{"en": "PPE - Gloves", "es": "EPP - Guantes", "no": "PVU - Hansker"}'::jsonb, 8, '{}'::jsonb),
    ('epi_outros', 'EPI - Outros', '{"en": "PPE - Other", "es": "EPP - Otros", "no": "PVU - Annet"}'::jsonb, 9, '{}'::jsonb),
    ('reconhecimento', 'Reconhecimento', '{"en": "Recognition", "es": "Reconocimiento", "no": "Anerkjennelse"}'::jsonb, 10, '{"types": ["boa_pratica"]}'::jsonb)
  ) as v(code, label, i18n, sort, meta)
on conflict (unit_id, list_key, code) do update set label = excluded.label, label_i18n = excluded.label_i18n, sort = excluded.sort, meta = public.obs_options.meta || excluded.meta, active = true, updated_at = now();

insert into public.obs_options (unit_id, list_key, code, label, label_i18n, sort, meta)
select u.id, 'reporter_department', v.code, v.label, v.i18n, v.sort, v.meta
from public.logbook_units u, (values
    ('conves', 'Convés', '{"en": "Deck", "es": "Cubierta", "no": "Dekk"}'::jsonb, 1, '{}'::jsonb),
    ('maquinas', 'Máquinas', '{"en": "Engine room", "es": "Máquinas", "no": "Maskin"}'::jsonb, 2, '{}'::jsonb),
    ('passadico', 'Passadiço', '{"en": "Bridge", "es": "Puente", "no": "Bro"}'::jsonb, 3, '{}'::jsonb),
    ('qsms', 'QSMS', '{"en": "HSEQ", "es": "QHSE", "no": "HMSK"}'::jsonb, 4, '{}'::jsonb),
    ('manutencao', 'Manutenção', '{"en": "Maintenance", "es": "Mantenimiento", "no": "Vedlikehold"}'::jsonb, 5, '{}'::jsonb),
    ('eletrica', 'Elétrica', '{"en": "Electrical", "es": "Eléctrica", "no": "Elektro"}'::jsonb, 6, '{}'::jsonb),
    ('hotelaria', 'Hotelaria', '{"en": "Catering", "es": "Hotelería", "no": "Forpleining"}'::jsonb, 7, '{}'::jsonb),
    ('integridade', 'Integridade', '{"en": "Integrity", "es": "Integridad", "no": "Integritet"}'::jsonb, 8, '{}'::jsonb),
    ('recepcao_radio', 'Recepção e rádio', '{"en": "Reception and radio", "es": "Recepción y radio", "no": "Resepsjon og radio"}'::jsonb, 9, '{}'::jsonb),
    ('operacao', 'Operação', '{"en": "Operations", "es": "Operación", "no": "Drift"}'::jsonb, 10, '{}'::jsonb),
    ('almoxarifado', 'Almoxarifado', '{"en": "Warehouse", "es": "Almacén", "no": "Lager"}'::jsonb, 11, '{}'::jsonb),
    ('ti', 'TI', '{"en": "IT", "es": "TI", "no": "IT"}'::jsonb, 12, '{}'::jsonb),
    ('terceirizada', 'Empresa terceirizada', '{"en": "3rd party", "es": "Empresa contratista", "no": "Underleverandør"}'::jsonb, 13, '{}'::jsonb),
    ('base', 'Base em terra', '{"en": "Shorebase", "es": "Base en tierra", "no": "Landbase"}'::jsonb, 14, '{}'::jsonb)
  ) as v(code, label, i18n, sort, meta)
on conflict (unit_id, list_key, code) do update set label = excluded.label, label_i18n = excluded.label_i18n, sort = excluded.sort, meta = public.obs_options.meta || excluded.meta, active = true, updated_at = now();

insert into public.obs_options (unit_id, list_key, code, label, label_i18n, sort, meta)
select u.id, 'location', v.code, v.label, v.i18n, v.sort, v.meta
from public.logbook_units u, (values
    ('conves', 'Convés principal', '{"en": "Main deck", "es": "Cubierta principal", "no": "Hoveddekk"}'::jsonb, 1, '{"unit": "bordo"}'::jsonb),
    ('deck_carga', 'Deck de carga', '{"en": "Cargo deck", "es": "Cubierta de carga", "no": "Lastedekk"}'::jsonb, 2, '{"unit": "bordo"}'::jsonb),
    ('praca_maquinas', 'Praça de máquinas', '{"en": "Engine room", "es": "Sala de máquinas", "no": "Maskinrom"}'::jsonb, 3, '{"unit": "bordo"}'::jsonb),
    ('ponte', 'Passadiço / ponte de comando', '{"en": "Bridge", "es": "Puente de mando", "no": "Bro"}'::jsonb, 4, '{"unit": "bordo"}'::jsonb),
    ('casario', 'Casario', '{"en": "Superstructure", "es": "Superestructura", "no": "Overbygg"}'::jsonb, 5, '{"unit": "bordo"}'::jsonb),
    ('acomodacoes', 'Acomodações / camarotes', '{"en": "Accommodation / cabins", "es": "Alojamientos / camarotes", "no": "Boligkvarter / lugarer"}'::jsonb, 6, '{"unit": "bordo"}'::jsonb),
    ('cozinha', 'Cozinha', '{"en": "Galley", "es": "Cocina", "no": "Bysse"}'::jsonb, 7, '{"unit": "bordo"}'::jsonb),
    ('refeitorio', 'Refeitório', '{"en": "Mess room", "es": "Comedor", "no": "Messe"}'::jsonb, 8, '{"unit": "bordo"}'::jsonb),
    ('lavanderia', 'Lavanderia', '{"en": "Laundry", "es": "Lavandería", "no": "Vaskeri"}'::jsonb, 9, '{"unit": "bordo"}'::jsonb),
    ('heliponto', 'Helideck', '{"en": "Helideck", "es": "Helipuerto", "no": "Helidekk"}'::jsonb, 10, '{"unit": "bordo"}'::jsonb),
    ('gangway', 'Gangway', '{"en": "Gangway", "es": "Pasarela (gangway)", "no": "Gangvei"}'::jsonb, 11, '{"unit": "bordo"}'::jsonb),
    ('guindaste', 'Guindaste', '{"en": "Crane", "es": "Grúa", "no": "Kran"}'::jsonb, 12, '{"unit": "bordo"}'::jsonb),
    ('oficina', 'Oficina', '{"en": "Workshop", "es": "Taller", "no": "Verksted"}'::jsonb, 13, '{"unit": "bordo"}'::jsonb),
    ('bote_resgate', 'Bote de resgate', '{"en": "Rescue boat", "es": "Bote de rescate", "no": "Redningsbåt"}'::jsonb, 14, '{"unit": "bordo"}'::jsonb),
    ('enfermaria', 'Enfermaria', '{"en": "Hospital / sick bay", "es": "Enfermería", "no": "Sykelugar"}'::jsonb, 15, '{"unit": "bordo"}'::jsonb),
    ('academia_lazer', 'Academia e lazer', '{"en": "Gym and leisure", "es": "Gimnasio y ocio", "no": "Treningsrom og fritid"}'::jsonb, 16, '{"unit": "bordo"}'::jsonb),
    ('almox_bordo', 'Almoxarifado de bordo', '{"en": "Onboard store", "es": "Almacén a bordo", "no": "Lager om bord"}'::jsonb, 17, '{"unit": "bordo"}'::jsonb),
    ('outro_bordo', 'Outro local a bordo', '{"en": "Other location on board", "es": "Otro lugar a bordo", "no": "Annet sted om bord"}'::jsonb, 18, '{"unit": "bordo"}'::jsonb)
  ) as v(code, label, i18n, sort, meta)
on conflict (unit_id, list_key, code) do update set label = excluded.label, label_i18n = excluded.label_i18n, sort = excluded.sort, meta = public.obs_options.meta || excluded.meta, active = true, updated_at = now();

-- Empresas de exemplo: as do POB da Sayan Polaris (o administrador ajusta em Listas). A empresa não é obrigatória.
insert into public.obs_options (unit_id, list_key, code, label, label_i18n, sort, meta)
select u.id, 'company', v.code, v.label, v.i18n, v.sort, v.meta
from public.logbook_units u, (values
    ('granenergia', 'GRANENERGIA', '{}'::jsonb, 1, '{"source": "pob"}'::jsonb),
    ('utc', 'UTC', '{}'::jsonb, 2, '{"source": "pob"}'::jsonb),
    ('mota_engil', 'MOTA ENGIL', '{}'::jsonb, 3, '{"source": "pob"}'::jsonb),
    ('mota_ppgm_ii', 'MOTA PPGM-II', '{}'::jsonb, 4, '{"source": "pob"}'::jsonb),
    ('manserv', 'MANSERV', '{}'::jsonb, 5, '{"source": "pob"}'::jsonb),
    ('petrobras', 'PETROBRAS', '{}'::jsonb, 6, '{"source": "pob"}'::jsonb),
    ('gc', 'GC', '{}'::jsonb, 7, '{"source": "pob"}'::jsonb),
    ('gc_hotelaria', 'GC HOTELARIA', '{}'::jsonb, 8, '{"source": "pob"}'::jsonb),
    ('gc_operacoes', 'GC OPERAÇÕES', '{}'::jsonb, 9, '{"source": "pob"}'::jsonb),
    ('osm', 'OSM', '{}'::jsonb, 10, '{"source": "pob"}'::jsonb),
    ('engeman', 'ENGEMAN', '{}'::jsonb, 11, '{"source": "pob"}'::jsonb),
    ('mota_insup', 'MOTA INSUP', '{}'::jsonb, 12, '{"source": "pob"}'::jsonb),
    ('mota_ecop', 'MOTA ECOP', '{}'::jsonb, 13, '{"source": "pob"}'::jsonb),
    ('bk_consultoria', 'BK CONSULTORIA', '{}'::jsonb, 14, '{"source": "pob"}'::jsonb),
    ('csm_energy', 'CSM ENERGY', '{}'::jsonb, 15, '{"source": "pob"}'::jsonb),
    ('veper', 'VEPER', '{}'::jsonb, 16, '{"source": "pob"}'::jsonb),
    ('wilhelmsen_ships_service', 'WILHELMSEN SHIPS SERVICE', '{}'::jsonb, 17, '{"source": "pob"}'::jsonb),
    ('frateli', 'FRATELI', '{}'::jsonb, 18, '{"source": "pob"}'::jsonb),
    ('forship', 'FORSHIP', '{}'::jsonb, 19, '{"source": "pob"}'::jsonb),
    ('smst', 'SMST', '{}'::jsonb, 20, '{"source": "pob"}'::jsonb),
    ('ls', 'LS', '{}'::jsonb, 21, '{"source": "pob"}'::jsonb),
    ('infotec', 'INFOTEC', '{}'::jsonb, 22, '{"source": "pob"}'::jsonb),
    ('vectra', 'VECTRA', '{}'::jsonb, 23, '{"source": "pob"}'::jsonb),
    ('uti_vida', 'UTI VIDA', '{}'::jsonb, 24, '{"source": "pob"}'::jsonb),
    ('wcrhx', 'WCRHX', '{}'::jsonb, 25, '{"source": "pob"}'::jsonb),
    ('vida', 'VIDA', '{}'::jsonb, 26, '{"source": "pob"}'::jsonb),
    ('halliburton', 'HALLIBURTON', '{}'::jsonb, 27, '{"source": "pob"}'::jsonb),
    ('contratec', 'CONTRATEC', '{}'::jsonb, 28, '{"source": "pob"}'::jsonb),
    ('vms', 'VMS', '{}'::jsonb, 29, '{"source": "pob"}'::jsonb),
    ('blueocean', 'BLUEOCEAN', '{}'::jsonb, 30, '{"source": "pob"}'::jsonb),
    ('tsl', 'TSL', '{}'::jsonb, 31, '{"source": "pob"}'::jsonb),
    ('olicampos', 'OLICAMPOS', '{}'::jsonb, 32, '{"source": "pob"}'::jsonb),
    ('kongsberg', 'KONGSBERG', '{}'::jsonb, 33, '{"source": "pob"}'::jsonb),
    ('python_engenharia', 'PYTHON ENGENHARIA', '{}'::jsonb, 34, '{"source": "pob"}'::jsonb),
    ('elinq', 'ELINQ', '{}'::jsonb, 35, '{"source": "pob"}'::jsonb),
    ('control', 'CONTROL', '{}'::jsonb, 36, '{"source": "pob"}'::jsonb),
    ('seacroft', 'SEACROFT', '{}'::jsonb, 37, '{"source": "pob"}'::jsonb),
    ('sulzer', 'SULZER', '{}'::jsonb, 38, '{"source": "pob"}'::jsonb),
    ('gcb', 'GCB', '{}'::jsonb, 39, '{"source": "pob"}'::jsonb),
    ('nordeste', 'NORDESTE', '{}'::jsonb, 40, '{"source": "pob"}'::jsonb),
    ('oceaneering', 'OCEANEERING', '{}'::jsonb, 41, '{"source": "pob"}'::jsonb),
    ('mackay_marine', 'MACKAY MARINE', '{}'::jsonb, 42, '{"source": "pob"}'::jsonb),
    ('capco', 'CAPCO', '{}'::jsonb, 43, '{"source": "pob"}'::jsonb),
    ('one_net', 'ONE NET', '{}'::jsonb, 44, '{"source": "pob"}'::jsonb),
    ('huisman', 'HUISMAN', '{}'::jsonb, 45, '{"source": "pob"}'::jsonb),
    ('speedcast', 'SPEEDCAST', '{}'::jsonb, 46, '{"source": "pob"}'::jsonb),
    ('bureau_veritas', 'BUREAU VERITAS', '{}'::jsonb, 47, '{"source": "pob"}'::jsonb),
    ('telnav', 'TELNAV', '{}'::jsonb, 48, '{"source": "pob"}'::jsonb),
    ('gt_quimica', 'GT QUIMICA', '{}'::jsonb, 49, '{"source": "pob"}'::jsonb),
    ('all_pest', 'ALL PEST', '{}'::jsonb, 50, '{"source": "pob"}'::jsonb),
    ('gam_pragas', 'GAM PRAGAS', '{}'::jsonb, 51, '{"source": "pob"}'::jsonb),
    ('gran_pragas', 'GRAN PRAGAS', '{}'::jsonb, 52, '{"source": "pob"}'::jsonb),
    ('sansim', 'SANSIM', '{}'::jsonb, 53, '{"source": "pob"}'::jsonb),
    ('sandech', 'SANDECH', '{}'::jsonb, 54, '{"source": "pob"}'::jsonb),
    ('hoed', 'HOED', '{}'::jsonb, 55, '{"source": "pob"}'::jsonb),
    ('outra', 'Outra empresa', '{"en": "Other company", "es": "Otra empresa", "no": "Annet selskap"}'::jsonb, 999, '{}'::jsonb)
  ) as v(code, label, i18n, sort, meta)
on conflict do nothing;

update public.obs_options set active = false, updated_at = now() where list_key = 'company' and code = 'sayan';

insert into public.obs_options (unit_id, list_key, code, label, label_i18n, sort, meta)
select u.id, 'risk_class', v.code, v.label, v.i18n, v.sort, v.meta
from public.logbook_units u, (values
    ('sem_risco', 'Sem risco', '{"en": "No risk", "es": "Sin riesgo", "no": "Ingen risiko"}'::jsonb, 0, '{"color": "signal"}'::jsonb),
    ('baixo', 'Baixo (1 a 3)', '{"en": "Low (1 to 3)", "es": "Bajo (1 a 3)", "no": "Lav (1 til 3)"}'::jsonb, 1, '{"color": "signal"}'::jsonb),
    ('medio', 'Médio (4 a 9)', '{"en": "Medium (4 to 9)", "es": "Medio (4 a 9)", "no": "Middels (4 til 9)"}'::jsonb, 2, '{"color": "amber"}'::jsonb),
    ('alto', 'Alto (10 a 15)', '{"en": "High (10 to 15)", "es": "Alto (10 a 15)", "no": "Høy (10 til 15)"}'::jsonb, 3, '{"color": "alert"}'::jsonb),
    ('critico', 'Crítico (16 a 25)', '{"en": "Critical (16 to 25)", "es": "Crítico (16 a 25)", "no": "Kritisk (16 til 25)"}'::jsonb, 4, '{"color": "alert"}'::jsonb)
  ) as v(code, label, i18n, sort, meta)
on conflict (unit_id, list_key, code) do update set label = excluded.label, label_i18n = excluded.label_i18n, sort = excluded.sort, meta = public.obs_options.meta || excluded.meta, active = true, updated_at = now();

-- Matriz de risco 5 × 5: frequência × severidade; resultado = nível (1 a 25) em faixas; severidade desprezível = sem risco.
update public.obs_settings set risk_mode = 'matrix', risk_matrix = '{"probability": [{"code": "p1", "label": "Raro", "label_i18n": {"en": "Rare", "es": "Raro", "no": "Sjelden"}, "score": 1}, {"code": "p2", "label": "Improvável", "label_i18n": {"en": "Unlikely", "es": "Improbable", "no": "Usannsynlig"}, "score": 2}, {"code": "p3", "label": "Possível", "label_i18n": {"en": "Possible", "es": "Posible", "no": "Mulig"}, "score": 3}, {"code": "p4", "label": "Provável", "label_i18n": {"en": "Likely", "es": "Probable", "no": "Sannsynlig"}, "score": 4}, {"code": "p5", "label": "Quase sempre", "label_i18n": {"en": "Almost always", "es": "Casi siempre", "no": "Nesten alltid"}, "score": 5}], "severity": [{"code": "s1", "label": "Desprezível ou sem risco", "label_i18n": {"en": "Negligible or no risk", "es": "Despreciable o sin riesgo", "no": "Ubetydelig eller ingen risiko"}, "score": 1}, {"code": "s2", "label": "Baixo", "label_i18n": {"en": "Low", "es": "Bajo", "no": "Lav"}, "score": 2}, {"code": "s3", "label": "Moderado", "label_i18n": {"en": "Moderate", "es": "Moderado", "no": "Moderat"}, "score": 3}, {"code": "s4", "label": "Alto", "label_i18n": {"en": "High", "es": "Alto", "no": "Høy"}, "score": 4}, {"code": "s5", "label": "Crítico", "label_i18n": {"en": "Critical", "es": "Crítico", "no": "Kritisk"}, "score": 5}], "cells": {"p1|s1": "sem_risco", "p1|s2": "baixo", "p1|s3": "baixo", "p1|s4": "medio", "p1|s5": "medio", "p2|s1": "sem_risco", "p2|s2": "medio", "p2|s3": "medio", "p2|s4": "medio", "p2|s5": "alto", "p3|s1": "sem_risco", "p3|s2": "medio", "p3|s3": "medio", "p3|s4": "alto", "p3|s5": "alto", "p4|s1": "sem_risco", "p4|s2": "medio", "p4|s3": "alto", "p4|s4": "critico", "p4|s5": "critico", "p5|s1": "sem_risco", "p5|s2": "alto", "p5|s3": "alto", "p5|s4": "critico", "p5|s5": "critico"}, "axis_labels": {"probability": {"pt": "Frequência", "en": "Frequency", "es": "Frecuencia", "no": "Frekvens"}, "severity": {"pt": "Severidade", "en": "Severity", "es": "Severidad", "no": "Alvorlighet"}}}'::jsonb, updated_at = now(), updated_by = 'migracao'
where risk_mode = 'categories' and risk_matrix = '{}'::jsonb;

-- Configuração versão nova (publicada) no modelo da planilha; a anterior fica arquivada.
do $$
declare u record; v int;
begin
  for u in select id from public.logbook_units loop
    if exists (select 1 from public.obs_field_configs f where f.unit_id = u.id and f.config @> '{"fields":[{"key":"subcategory"}]}'::jsonb) then continue; end if;
    select coalesce(max(version), 0) + 1 into v from public.obs_field_configs where unit_id = u.id;
    delete from public.obs_field_configs where unit_id = u.id and status = 'draft';
    update public.obs_field_configs set status = 'archived' where unit_id = u.id and status = 'published';
    insert into public.obs_field_configs (unit_id, version, status, config, created_by, published_at, published_by)
    values (u.id, v, 'published', '{"fields": [{"key": "protocol", "label": "Protocolo", "label_i18n": {"pt": "Protocolo", "en": "Protocol", "es": "Protocolo", "no": "Protokoll"}, "builtin": true, "type": "text", "category": "identificacao", "active": true, "show": {"open": false, "treatment": false, "table": true, "filters": false, "export": true}, "form_order": 0, "table_order": 1, "required": {"stages": [], "types": []}, "perms": {"read": [], "edit": []}, "system": true}, {"key": "status", "label": "Status", "label_i18n": {"pt": "Status", "en": "Status", "es": "Estado", "no": "Status"}, "builtin": true, "type": "select", "category": "tratativa", "active": true, "show": {"open": false, "treatment": false, "table": true, "filters": true, "export": true}, "form_order": 0, "table_order": 2, "required": {"stages": [], "types": []}, "perms": {"read": [], "edit": []}, "system": true}, {"key": "observed_on", "label": "Data", "label_i18n": {"pt": "Data", "en": "Date", "es": "Fecha", "no": "Dato"}, "builtin": true, "type": "date", "category": "identificacao", "active": true, "show": {"open": true, "treatment": true, "table": true, "filters": true, "export": true}, "form_order": 1, "table_order": 3, "required": {"stages": ["open"], "types": []}, "perms": {"read": [], "edit": []}, "locked": true}, {"key": "observer_name", "label": "Nome", "label_i18n": {"pt": "Nome", "en": "Name", "es": "Nombre", "no": "Navn"}, "builtin": true, "type": "user", "category": "identificacao", "active": true, "show": {"open": true, "treatment": true, "table": true, "filters": false, "export": true}, "form_order": 2, "table_order": 4, "required": {"stages": ["open"], "types": []}, "perms": {"read": [], "edit": []}, "locked": true}, {"key": "company", "label": "Empresa", "label_i18n": {"pt": "Empresa", "en": "Company", "es": "Empresa", "no": "Selskap"}, "builtin": true, "type": "select", "category": "identificacao", "active": true, "show": {"open": true, "treatment": true, "table": true, "filters": true, "export": true}, "form_order": 3, "table_order": 5, "required": {"stages": [], "types": []}, "perms": {"read": [], "edit": []}, "options_list": "company"}, {"key": "reporter_department", "label": "Seu departamento", "label_i18n": {"pt": "Seu departamento", "en": "Your department", "es": "Su departamento", "no": "Din avdeling"}, "builtin": false, "type": "select", "category": "identificacao", "active": true, "show": {"open": true, "treatment": true, "table": true, "filters": true, "export": true}, "form_order": 4, "table_order": 6, "required": {"stages": [], "types": []}, "perms": {"read": [], "edit": []}, "options_list": "reporter_department"}, {"key": "location", "label": "Unidade e área ou local da observação", "label_i18n": {"pt": "Unidade e área ou local da observação", "en": "Unit and area or location observed", "es": "Unidad y área o lugar observado", "no": "Enhet og område eller sted"}, "builtin": true, "type": "select", "category": "identificacao", "active": true, "show": {"open": true, "treatment": true, "table": true, "filters": true, "export": true}, "form_order": 5, "table_order": 7, "required": {"stages": ["open"], "types": []}, "perms": {"read": [], "edit": []}, "locked": true, "options_list": "location"}, {"key": "description", "label": "Descrição", "label_i18n": {"pt": "Descrição", "en": "Description", "es": "Descripción", "no": "Beskrivelse"}, "builtin": true, "type": "textarea", "category": "observacao", "active": true, "show": {"open": true, "treatment": true, "table": true, "filters": false, "export": true}, "form_order": 6, "table_order": 8, "required": {"stages": ["open"], "types": []}, "perms": {"read": [], "edit": []}, "locked": true}, {"key": "observation_type", "label": "Tipo de observação", "label_i18n": {"pt": "Tipo de observação", "en": "Type of observation", "es": "Tipo de observación", "no": "Type observasjon"}, "builtin": true, "type": "select", "category": "observacao", "active": true, "show": {"open": true, "treatment": true, "table": true, "filters": true, "export": true}, "form_order": 7, "table_order": 9, "required": {"stages": ["open"], "types": []}, "perms": {"read": [], "edit": []}, "locked": true, "options_list": "observation_type"}, {"key": "subcategory", "label": "Subcategoria", "label_i18n": {"pt": "Subcategoria", "en": "Subcategory", "es": "Subcategoría", "no": "Underkategori"}, "builtin": false, "type": "select", "category": "observacao", "active": true, "show": {"open": true, "treatment": true, "table": true, "filters": true, "export": true}, "form_order": 8, "table_order": 10, "required": {"stages": [], "types": []}, "perms": {"read": [], "edit": []}, "options_list": "subcategory"}, {"key": "immediate_action", "label": "Ação (o que foi feito na hora)", "label_i18n": {"pt": "Ação (o que foi feito na hora)", "en": "Action (what was done on the spot)", "es": "Acción (lo que se hizo en el momento)", "no": "Tiltak (hva som ble gjort på stedet)"}, "builtin": true, "type": "textarea", "category": "tratativa", "active": true, "show": {"open": true, "treatment": true, "table": false, "filters": false, "export": true}, "form_order": 9, "table_order": 20, "required": {"stages": [], "types": []}, "perms": {"read": [], "edit": []}}, {"key": "risk_text", "label": "Consequência (o que pode acontecer, qual o risco)", "label_i18n": {"pt": "Consequência (o que pode acontecer, qual o risco)", "en": "Consequence (what could happen, what is the risk)", "es": "Consecuencia (qué puede pasar, cuál es el riesgo)", "no": "Konsekvens (hva kan skje, hva er risikoen)"}, "builtin": true, "type": "textarea", "category": "risco", "active": true, "show": {"open": true, "treatment": true, "table": false, "filters": false, "export": true}, "form_order": 10, "table_order": 21, "required": {"stages": [], "types": []}, "perms": {"read": [], "edit": []}}, {"key": "suggestion", "label": "Solução proposta", "label_i18n": {"pt": "Solução proposta", "en": "Proposed solution", "es": "Solución propuesta", "no": "Foreslått løsning"}, "builtin": true, "type": "textarea", "category": "tratativa", "active": true, "show": {"open": true, "treatment": true, "table": false, "filters": false, "export": true}, "form_order": 11, "table_order": 22, "required": {"stages": [], "types": []}, "perms": {"read": [], "edit": []}}, {"key": "photos", "label": "Fotografias", "label_i18n": {"pt": "Fotografias", "en": "Photos", "es": "Fotografías", "no": "Bilder"}, "builtin": true, "type": "file", "category": "evidencias", "active": true, "show": {"open": true, "treatment": true, "table": true, "filters": false, "export": false}, "form_order": 12, "table_order": 30, "required": {"stages": [], "types": []}, "perms": {"read": [], "edit": []}}, {"key": "wants_feedback", "label": "Deseja retorno sobre este cartão?", "label_i18n": {"pt": "Deseja retorno sobre este cartão?", "en": "Would you like feedback on this card?", "es": "¿Desea una respuesta sobre esta tarjeta?", "no": "Ønsker du tilbakemelding på dette kortet?"}, "builtin": false, "type": "boolean", "category": "identificacao", "active": true, "show": {"open": true, "treatment": true, "table": false, "filters": true, "export": true}, "form_order": 13, "table_order": 25, "required": {"stages": [], "types": []}, "perms": {"read": [], "edit": []}}, {"key": "risk_class", "label": "Matriz de risco", "label_i18n": {"pt": "Matriz de risco", "en": "Risk matrix", "es": "Matriz de riesgo", "no": "Risikomatrise"}, "builtin": true, "type": "select", "category": "risco", "active": true, "show": {"open": false, "treatment": true, "table": true, "filters": true, "export": true}, "form_order": 14, "table_order": 11, "required": {"stages": [], "types": []}, "perms": {"read": [], "edit": []}, "options_list": "risk_class"}, {"key": "risk_severity", "label": "Severidade", "label_i18n": {"pt": "Severidade", "en": "Severity", "es": "Severidad", "no": "Alvorlighet"}, "builtin": true, "type": "select", "category": "risco", "active": true, "show": {"open": false, "treatment": false, "table": true, "filters": false, "export": true}, "form_order": 0, "table_order": 12, "required": {"stages": [], "types": []}, "perms": {"read": [], "edit": []}, "system": true}, {"key": "risk_probability", "label": "Frequência", "label_i18n": {"pt": "Frequência", "en": "Frequency", "es": "Frecuencia", "no": "Frekvens"}, "builtin": true, "type": "select", "category": "risco", "active": true, "show": {"open": false, "treatment": false, "table": true, "filters": false, "export": true}, "form_order": 0, "table_order": 13, "required": {"stages": [], "types": []}, "perms": {"read": [], "edit": []}, "system": true}, {"key": "evaluator", "label": "Avaliador do cartão", "label_i18n": {"pt": "Avaliador do cartão", "en": "Card evaluator", "es": "Evaluador de la tarjeta", "no": "Kortets vurderer"}, "builtin": true, "type": "user", "category": "risco", "active": true, "show": {"open": false, "treatment": false, "table": true, "filters": false, "export": true}, "form_order": 0, "table_order": 14, "required": {"stages": [], "types": []}, "perms": {"read": [], "edit": []}, "system": true}, {"key": "action_taken", "label": "Medida corretiva ou preventiva", "label_i18n": {"pt": "Medida corretiva ou preventiva", "en": "Corrective or preventive measure", "es": "Medida correctiva o preventiva", "no": "Korrigerende eller forebyggende tiltak"}, "builtin": true, "type": "textarea", "category": "tratativa", "active": true, "show": {"open": false, "treatment": true, "table": false, "filters": false, "export": true}, "form_order": 15, "table_order": 23, "required": {"stages": [], "types": []}, "perms": {"read": [], "edit": []}}, {"key": "feedback", "label": "Retorno ao autor do cartão", "label_i18n": {"pt": "Retorno ao autor do cartão", "en": "Feedback to the card author", "es": "Respuesta al autor de la tarjeta", "no": "Tilbakemelding til forfatteren"}, "builtin": false, "type": "textarea", "category": "tratativa", "active": true, "show": {"open": false, "treatment": true, "table": false, "filters": false, "export": true}, "form_order": 16, "table_order": 24, "required": {"stages": [], "types": []}, "perms": {"read": [], "edit": ["qsms", "admin"]}}, {"key": "responsible", "label": "Responsável", "label_i18n": {"pt": "Responsável", "en": "Responsible", "es": "Responsable", "no": "Ansvarlig"}, "builtin": true, "type": "user", "category": "tratativa", "active": true, "show": {"open": false, "treatment": false, "table": true, "filters": true, "export": true}, "form_order": 0, "table_order": 15, "required": {"stages": [], "types": []}, "perms": {"read": [], "edit": []}, "system": true}, {"key": "department", "label": "Direcionado para", "label_i18n": {"pt": "Direcionado para", "en": "Directed to", "es": "Dirigido a", "no": "Sendt til"}, "builtin": true, "type": "select", "category": "tratativa", "active": true, "show": {"open": false, "treatment": false, "table": true, "filters": true, "export": true}, "form_order": 0, "table_order": 16, "required": {"stages": [], "types": []}, "perms": {"read": [], "edit": []}, "system": true, "options_list": "department"}]}'::jsonb, 'migracao', now(), 'migracao');
  end loop;
end $$;
