-- Teste do fluxo completo no Postgres local (depois de 00_stub_supabase.sql e das migrações).
-- Cada bloco troca a pessoa (e-mail no JWT) e confere o resultado com assert.
\set ON_ERROR_STOP 1
insert into public.access_list (email, name) values ('obs@t.com', 'Olívia Observadora'), ('qsms@t.com', 'Quésia QSMS'),
  ('adm@t.com', 'Adão Admin'), ('outro@t.com', 'Otto Outro'), ('fora@t.com', 'Fora da unidade');
insert into public.obs_members (email, unit_id, role, name) values
  ('obs@t.com', 'da6148ce-4a6c-4785-874f-7bff19090f8e', 'observer', 'Olívia Observadora'),
  ('outro@t.com', 'da6148ce-4a6c-4785-874f-7bff19090f8e', 'observer', 'Otto Outro'),
  ('qsms@t.com', 'da6148ce-4a6c-4785-874f-7bff19090f8e', 'qsms', 'Quésia QSMS'),
  ('adm@t.com', 'da6148ce-4a6c-4785-874f-7bff19090f8e', 'admin', 'Adão Admin');

create table public.t_ctx (k text primary key, v text);
grant all on public.t_ctx to authenticated;

create or replace function public.t_as(p_email text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('email', p_email)::text, false)
$$;
grant execute on function public.t_as(text) to authenticated;

set role authenticated;

-- 1. Abertura com foto, observador = próprio usuário
select public.t_as('obs@t.com');
do $$
declare r jsonb; r2 jsonb; u uuid := 'da6148ce-4a6c-4785-874f-7bff19090f8e'; cid uuid := '11111111-1111-4111-8111-111111111111'; n int;
begin
  r := public.obs_create_card(u, cid, jsonb_build_object('observed_on', current_date, 'company', 'granenergia', 'location_unit', 'bordo',
    'location', 'conves', 'observation_type', 'condicao_insegura', 'description', 'Corrimão solto na escada do convés',
    'risk_text', 'Queda de altura', 'no_immediate_action', true, 'suggestion', 'Fixar corrimão'));
  assert r ->> 'protocol' = 'OBS-' || extract(year from current_date) || '-0001', 'protocolo ' || r::text;
  assert (r ->> 'existing')::boolean = false;
  -- nova tentativa do mesmo envio (falha de conexão) devolve o mesmo cartão
  r2 := public.obs_create_card(u, cid, jsonb_build_object('observed_on', current_date, 'company', 'granenergia', 'location_unit', 'bordo',
    'location', 'conves', 'observation_type', 'condicao_insegura', 'description', 'Corrimão solto na escada do convés'));
  assert r2 ->> 'id' = r ->> 'id' and (r2 ->> 'existing')::boolean, 'idempotente';
  select count(*) into n from public.obs_cards; -- sem leitura direta: 0 linhas visíveis
  assert n = 0, 'leitura direta de obs_cards deveria ser bloqueada';
  insert into public.t_ctx values ('card1', r ->> 'id');
  -- foto da observação
  perform public.obs_add_attachment((r ->> 'id')::uuid, 'observation', null, null, u || '/' || (r ->> 'id') || '/foto1.jpg', 'foto1.jpg', 'image/jpeg', 1000);
  -- repetir o registro da mesma foto não duplica
  perform public.obs_add_attachment((r ->> 'id')::uuid, 'observation', null, null, u || '/' || (r ->> 'id') || '/foto1.jpg', 'foto1.jpg', 'image/jpeg', 1000);
  select count(*) into n from public.obs_attachments where card_id = (r ->> 'id')::uuid;
  assert n = 1, 'foto duplicada';
  select count(*) into n from public.obs_cards_query(u, 'mine');
  assert n = 1, 'meus cartões';
  begin perform public.obs_cards_query(u, 'unit'); assert false, 'observador não vê a unidade';
  exception when raise_exception then assert sqlerrm = 'OBS_FORBIDDEN'; end;
  -- campos 1 a 6 obrigatórios
  begin perform public.obs_create_card(u, gen_random_uuid(), jsonb_build_object('observed_on', current_date, 'company', 'granenergia', 'location_unit', 'bordo', 'location', 'conves', 'observation_type', 'condicao_insegura'));
    assert false, 'descrição obrigatória';
  exception when raise_exception then assert sqlerrm = 'OBS_REQUIRED:description'; end;
end $$;
-- 2. Outro observador não vê o cartão; registro em nome de outra pessoa guarda quem preencheu
select public.t_as('outro@t.com');
do $$
declare u uuid := 'da6148ce-4a6c-4785-874f-7bff19090f8e'; n int; r jsonb; c jsonb;
begin
  select count(*) into n from public.obs_cards_query(u, 'mine');
  assert n = 0, 'outro observador vê cartão alheio';
  begin perform public.obs_card_get((select v from public.t_ctx where k = 'card1')::uuid); assert false;
  exception when raise_exception then assert sqlerrm = 'OBS_NOT_FOUND'; end;
  select count(*) into n from public.obs_attachments; assert n = 0, 'anexo alheio visível';
  r := public.obs_create_card(u, gen_random_uuid(), jsonb_build_object('observed_on', current_date, 'company', 'granenergia', 'location_unit', 'bordo',
    'location', 'cozinha', 'observation_type', 'boa_pratica', 'description', 'Uso correto de luvas na cozinha', 'observer_name', 'João Cozinheiro'));
  c := public.obs_card_get((r ->> 'id')::uuid);
  assert c ->> 'observer_name' = 'João Cozinheiro' and c ->> 'filled_by_email' = 'outro@t.com', 'observador x quem preencheu';
  insert into public.t_ctx values ('card2', r ->> 'id');
end $$;

-- 3. QSMS: vê a unidade, classifica, atribui ação ao observador
select public.t_as('qsms@t.com');
do $$
declare u uuid := 'da6148ce-4a6c-4785-874f-7bff19090f8e'; n int; c1 uuid := (select v from public.t_ctx where k = 'card1'); c jsonb; a jsonb;
begin
  select count(*) into n from public.obs_cards_query(u, 'unit'); assert n = 2, 'cartões da unidade';
  perform public.obs_start_analysis(c1, 'Analisando');
  perform public.obs_classify(c1, 'alto', null, null, 'Risco de queda');
  begin perform public.obs_classify(c1, 'inexistente', null, null, null); assert false;
  exception when raise_exception then assert sqlerrm like 'OBS_OPTION_INVALID%'; end;
  a := public.obs_add_action(c1, 'Fixar o corrimão com parafusos novos', 'obs@t.com', current_date + 3);
  insert into public.t_ctx values ('action1', a ->> 'id');
  c := public.obs_card_get(c1);
  assert c ->> 'status' = 'em_tratativa', 'status após ação: ' || (c ->> 'status');
  assert c ->> 'risk_class' = 'alto';
  begin perform public.obs_close(c1, null); assert false, 'não pode encerrar com ação aberta';
  exception when raise_exception then assert sqlerrm = 'OBS_ACTIONS_OPEN'; end;
end $$;

-- 4. Responsável registra a execução com evidência → Aguardando verificação
select public.t_as('obs@t.com');
do $$
declare u uuid := 'da6148ce-4a6c-4785-874f-7bff19090f8e'; c1 uuid := (select v from public.t_ctx where k = 'card1'); a1 uuid := (select v from public.t_ctx where k = 'action1'); c jsonb; n int;
begin
  begin perform public.obs_update_action(a1, '{"status":"concluida"}'); assert false, 'conclusão exige texto';
  exception when raise_exception then assert sqlerrm = 'OBS_REQUIRED:execution_text'; end;
  begin perform public.obs_update_action(a1, '{"status":"cancelada"}'); assert false, 'responsável não cancela';
  exception when raise_exception then assert sqlerrm = 'OBS_FORBIDDEN'; end;
  perform public.obs_add_attachment(c1, 'evidence', a1, null, u || '/' || c1 || '/evid1.jpg', 'evid1.jpg', 'image/jpeg', 2000);
  perform public.obs_update_action(a1, '{"status":"concluida","execution_text":"Corrimão fixado e testado"}');
  perform public.obs_set_action_taken(c1, 'Corrimão refixado pela manutenção');
  c := public.obs_card_get(c1);
  assert c ->> 'status' = 'aguardando_verificacao', 'status ' || (c ->> 'status');
  assert c ->> 'action_taken_by' = 'obs@t.com' and c ->> 'action_taken_at' is not null;
  select count(*) into n from public.obs_attachments where card_id = c1 and kind = 'evidence'; assert n = 1;
  begin perform public.obs_close(c1, null); assert false, 'observador não encerra';
  exception when raise_exception then assert sqlerrm = 'OBS_FORBIDDEN'; end;
end $$;

-- 5. QSMS verifica e encerra; reabertura exige justificativa; boa prática encerra sem ação
select public.t_as('qsms@t.com');
do $$
declare c1 uuid := (select v from public.t_ctx where k = 'card1'); c2 uuid := (select v from public.t_ctx where k = 'card2'); c jsonb; n int;
begin
  perform public.obs_close(c1, 'Verificado no local');
  c := public.obs_card_get(c1); assert c ->> 'status' = 'encerrado' and c ->> 'closed_by' = 'qsms@t.com';
  begin perform public.obs_reopen(c1, ''); assert false;
  exception when raise_exception then assert sqlerrm = 'OBS_REOPEN_REASON'; end;
  perform public.obs_reopen(c1, 'Corrimão soltou de novo');
  c := public.obs_card_get(c1); assert c ->> 'status' = 'aguardando_verificacao', 'reaberto ' || (c ->> 'status');
  perform public.obs_close(c1, 'Verificado de novo');
  perform public.obs_close(c2, null); -- boa prática: sem ação corretiva
  c := public.obs_card_get(c2); assert c ->> 'status' = 'encerrado';
  select count(*) into n from public.obs_events where card_id = c1; assert n >= 10, 'linha do tempo ' || n;
end $$;

-- 6. Admin cria uma coluna sem código (rascunho → prévia → publicação), com leitura só para QSMS/Admin
select public.t_as('adm@t.com');
do $$
declare u uuid := 'da6148ce-4a6c-4785-874f-7bff19090f8e'; cfg jsonb; v int; c3 jsonb;
begin
  select config into cfg from public.obs_field_configs where unit_id = u and status = 'published';
  cfg := jsonb_set(cfg, '{fields}', (cfg -> 'fields') || jsonb_build_array(jsonb_build_object(
    'key', 'turno', 'label', 'Turno', 'type', 'select', 'options_list', 'field:turno', 'category', 'identificacao', 'active', true,
    'required', jsonb_build_object('stages', '["open"]'::jsonb, 'types', '[]'::jsonb),
    'perms', jsonb_build_object('read', '["qsms","admin"]'::jsonb, 'edit', '[]'::jsonb),
    'show', jsonb_build_object('open', true, 'treatment', true, 'table', true, 'filters', true, 'export', true), 'form_order', 13, 'table_order', 3)));
  v := public.obs_config_save_draft(u, cfg);
  assert v = 4;
  -- remover um campo publicado é recusado
  begin perform public.obs_config_save_draft(u, jsonb_build_object('fields', '[]'::jsonb)); assert false;
  exception when raise_exception then assert sqlerrm like 'OBS_CONFIG_FIELD_REMOVED%'; end;
  perform public.obs_option_save(u, null, 'field:turno', 'dia', 'Dia', '{}', 1, true, '{}');
  perform public.obs_option_save(u, null, 'field:turno', 'noite', 'Noite', '{}', 2, true, '{}');
  assert public.obs_config_publish(u) = 4;
  -- obrigatório na abertura agora
  begin perform public.obs_create_card(u, gen_random_uuid(), jsonb_build_object('observed_on', current_date, 'company', 'granenergia', 'location_unit', 'bordo', 'location', 'conves', 'observation_type', 'condicao_insegura', 'description', 'x'));
    assert false, 'campo turno obrigatório';
  exception when raise_exception then assert sqlerrm = 'OBS_REQUIRED:turno'; end;
  c3 := public.obs_create_card(u, gen_random_uuid(), jsonb_build_object('observed_on', current_date, 'company', 'granenergia', 'location_unit', 'terra', 'location', 'escritorio', 'observation_type', 'oportunidade_melhoria', 'description', 'Cabo solto sob a mesa', 'custom', '{"turno":"dia"}'::jsonb));
  insert into public.t_ctx values ('card3', c3 ->> 'id');
  assert public.obs_card_get((c3 ->> 'id')::uuid) -> 'custom' ->> 'turno' = 'dia';
end $$;

-- 7. Permissão de leitura do campo novo: observador (autor) não recebe o valor
select public.t_as('obs@t.com');
do $$
declare u uuid := 'da6148ce-4a6c-4785-874f-7bff19090f8e'; r jsonb; c jsonb;
begin
  r := public.obs_create_card(u, gen_random_uuid(), jsonb_build_object('observed_on', current_date, 'company', 'granenergia', 'location_unit', 'bordo', 'location', 'oficina', 'observation_type', 'comportamento_inseguro', 'description', 'Sem óculos no esmeril', 'custom', '{"turno":"noite"}'::jsonb));
  c := public.obs_card_get((r ->> 'id')::uuid);
  assert not (c -> 'custom' ? 'turno'), 'observador não deveria ler o campo turno';
end $$;

-- 8. Pessoa sem perfil no módulo não faz nada
select public.t_as('fora@t.com');
do $$
begin
  begin perform public.obs_cards_query('da6148ce-4a6c-4785-874f-7bff19090f8e', 'mine'); assert false;
  exception when raise_exception then assert sqlerrm = 'OBS_FORBIDDEN'; end;
  begin perform public.obs_create_card('da6148ce-4a6c-4785-874f-7bff19090f8e', gen_random_uuid(), '{}'); assert false;
  exception when raise_exception then assert sqlerrm = 'OBS_FORBIDDEN'; end;
end $$;

-- 9. Fotos no armazenamento: quem vê o cartão grava/lê; outro observador não
select public.t_as('outro@t.com');
do $$
declare u text := 'da6148ce-4a6c-4785-874f-7bff19090f8e'; c1 text := (select v from public.t_ctx where k = 'card1'); c2 text := (select v from public.t_ctx where k = 'card2'); n int;
begin
  insert into storage.objects (bucket_id, name) values ('obs-fotos', u || '/' || c2 || '/minha.jpg');
  begin insert into storage.objects (bucket_id, name) values ('obs-fotos', u || '/' || c1 || '/intruso.jpg'); assert false, 'gravou foto em cartão alheio';
  exception when insufficient_privilege then null; end;
  begin insert into storage.objects (bucket_id, name) values ('obs-fotos', 'outra-unidade/' || c2 || '/x.jpg'); assert false, 'caminho com unidade errada';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
insert into storage.objects (bucket_id, name) values ('obs-fotos', 'da6148ce-4a6c-4785-874f-7bff19090f8e/' || (select v from public.t_ctx where k = 'card1') || '/foto1.jpg');
set role authenticated;
select public.t_as('outro@t.com');
do $$ declare n int; begin
  select count(*) into n from storage.objects where name like '%' || (select v from public.t_ctx where k = 'card1') || '%'; assert n = 0, 'leu foto alheia';
end $$;
select public.t_as('obs@t.com');
do $$ declare n int; begin
  select count(*) into n from storage.objects where name like '%' || (select v from public.t_ctx where k = 'card1') || '%'; assert n = 1, 'autor não lê a própria foto';
end $$;

reset role;

-- 10. Direcionamento a departamento e pessoa responsável (ex.: Chefe de Máquinas)
insert into public.access_list (email, name) values ('chefe@t.com', 'Chico Chefe de Máquinas'), ('mec@t.com', 'Mário Mecânico');
insert into public.obs_members (email, unit_id, role, name) values
  ('chefe@t.com', 'da6148ce-4a6c-4785-874f-7bff19090f8e', 'observer', 'Chico Chefe de Máquinas'),
  ('mec@t.com', 'da6148ce-4a6c-4785-874f-7bff19090f8e', 'observer', 'Mário Mecânico');
set role authenticated;
select public.t_as('qsms@t.com');
do $$ declare u uuid := 'da6148ce-4a6c-4785-874f-7bff19090f8e'; begin
  begin perform public.obs_member_set_department(u, 'chefe@t.com', 'maquinas'); assert false, 'QSMS não define departamento';
  exception when raise_exception then assert sqlerrm = 'OBS_FORBIDDEN'; end;
end $$;
select public.t_as('adm@t.com');
do $$ declare u uuid := 'da6148ce-4a6c-4785-874f-7bff19090f8e'; begin
  perform public.obs_member_set_department(u, 'chefe@t.com', 'maquinas');
  perform public.obs_member_set_department(u, 'mec@t.com', 'maquinas');
  begin perform public.obs_member_set_department(u, 'mec@t.com', 'inexistente'); assert false;
  exception when raise_exception then assert sqlerrm = 'OBS_OPTION_INVALID:department'; end;
end $$;
select public.t_as('obs@t.com');
do $$ declare r jsonb; begin
  r := public.obs_create_card('da6148ce-4a6c-4785-874f-7bff19090f8e', gen_random_uuid(), jsonb_build_object('observed_on', current_date, 'company', 'granenergia',
    'location_unit', 'bordo', 'location', 'praca_maquinas', 'observation_type', 'condicao_insegura', 'description', 'Vazamento de óleo no gerador 2', 'custom', jsonb_build_object('turno', 'dia')));
  insert into public.t_ctx values ('card4', r ->> 'id');
end $$;
select public.t_as('mec@t.com');
do $$ declare c4 uuid := (select v from public.t_ctx where k = 'card4'); begin
  begin perform public.obs_card_get(c4); assert false, 'mecânico viu antes do direcionamento';
  exception when raise_exception then assert sqlerrm = 'OBS_NOT_FOUND'; end;
end $$;
-- QSMS direciona só ao departamento de máquinas: toda a equipe vê e quem é do departamento distribui as ações
select public.t_as('qsms@t.com');
do $$ declare c4 uuid := (select v from public.t_ctx where k = 'card4'); c jsonb; begin
  perform public.obs_direct(c4, 'maquinas', null, 'Verificar e corrigir');
  c := public.obs_card_get(c4);
  assert c ->> 'assigned_department' = 'maquinas' and c ->> 'status' = 'em_analise', c::text;
  begin perform public.obs_direct(c4, 'nao_existe', null, null); assert false;
  exception when raise_exception then assert sqlerrm = 'OBS_OPTION_INVALID:department'; end;
end $$;
select public.t_as('mec@t.com');
do $$ declare c4 uuid := (select v from public.t_ctx where k = 'card4'); n int; begin
  perform public.obs_card_get(c4);
  select count(*) into n from public.obs_cards_query('da6148ce-4a6c-4785-874f-7bff19090f8e', 'mine') x where x ->> 'id' = c4::text;
  assert n = 1, 'cartão direcionado ao departamento aparece em Meus cartões';
  assert public.obs_is_assignee(c4);
end $$;
select public.t_as('outro@t.com');
do $$ declare c4 uuid := (select v from public.t_ctx where k = 'card4'); begin
  begin perform public.obs_card_get(c4); assert false, 'outro departamento viu';
  exception when raise_exception then assert sqlerrm = 'OBS_NOT_FOUND'; end;
end $$;
-- QSMS direciona à pessoa (Chefe de Máquinas): ele distribui a ação; o mecânico vê, mas não distribui
select public.t_as('qsms@t.com');
select public.obs_direct((select v from public.t_ctx where k = 'card4')::uuid, null, 'chefe@t.com', null);
select public.t_as('mec@t.com');
do $$ declare c4 uuid := (select v from public.t_ctx where k = 'card4'); begin
  assert not public.obs_is_assignee(c4);
  begin perform public.obs_add_action(c4, 'Trocar junta', 'mec@t.com', current_date + 3); assert false, 'mecânico distribuiu ação';
  exception when raise_exception then assert sqlerrm = 'OBS_FORBIDDEN'; end;
end $$;
select public.t_as('chefe@t.com');
do $$ declare c4 uuid := (select v from public.t_ctx where k = 'card4'); a jsonb; d text; begin
  assert public.obs_is_assignee(c4);
  assert (public.obs_card_get(c4) ->> 'assigned_department') = 'maquinas', 'departamento vem da pessoa';
  a := public.obs_add_action(c4, 'Trocar junta do gerador 2', 'mec@t.com', current_date + 3);
  select department into d from public.obs_actions where id = (a ->> 'id')::uuid;
  assert d = 'maquinas', 'ação herda o departamento do responsável';
  perform public.obs_set_action_taken(c4, 'Gerador isolado e área limpa');
end $$;
select public.t_as('mec@t.com');
do $$ declare c4 uuid := (select v from public.t_ctx where k = 'card4'); a uuid; begin
  select id into a from public.obs_actions where card_id = c4;
  perform public.obs_update_action(a, jsonb_build_object('status', 'concluida', 'execution_text', 'Junta trocada'));
  assert (public.obs_card_get(c4) ->> 'status') = 'aguardando_verificacao';
end $$;

-- 11. Modelo da planilha OBS CARD
select public.t_as('obs@t.com');
-- empresa não é obrigatória (modelo da planilha OBS CARD); se vier, precisa ser da lista
do $$
declare u uuid := 'da6148ce-4a6c-4785-874f-7bff19090f8e'; r jsonb; c jsonb;
begin
  r := public.obs_create_card(u, gen_random_uuid(), jsonb_build_object('observed_on', current_date, 'location_unit', 'bordo', 'location', 'heliponto',
    'observation_type', 'acidente', 'description', 'Sem empresa informada', 'custom', jsonb_build_object('turno', 'dia', 'subcategory', 'percepcao_risco', 'reporter_department', 'conves', 'wants_feedback', true)));
  c := public.obs_card_get((r ->> 'id')::uuid);
  assert c ->> 'company' is null and c -> 'custom' ->> 'subcategory' = 'percepcao_risco', 'cartão sem empresa';
  begin perform public.obs_create_card(u, gen_random_uuid(), jsonb_build_object('observed_on', current_date, 'company', 'nao_existe', 'location_unit', 'bordo', 'location', 'conves', 'observation_type', 'condicao_insegura', 'description', 'x'));
    assert false, 'empresa fora da lista';
  exception when raise_exception then assert sqlerrm = 'OBS_OPTION_INVALID:company'; end;
  perform public.obs_update_card((r ->> 'id')::uuid, jsonb_build_object('company', 'utc'));
  assert public.obs_card_get((r ->> 'id')::uuid) ->> 'company' = 'utc', 'empresa incluída depois';
  perform public.obs_update_card((r ->> 'id')::uuid, jsonb_build_object('company', ''));
  assert public.obs_card_get((r ->> 'id')::uuid) ->> 'company' is null, 'empresa retirada';
end $$;

-- 12. Administrador apaga cartões (com cópia no registro); QSMS e observador não podem
select public.t_as('qsms@t.com');
do $$ declare u uuid := 'da6148ce-4a6c-4785-874f-7bff19090f8e'; c uuid := (select v from public.t_ctx where k = 'card3');
begin
  begin perform public.obs_delete_cards(u, jsonb_build_array(c), null); assert false, 'QSMS não apaga';
  exception when raise_exception then assert sqlerrm = 'OBS_FORBIDDEN'; end;
end $$;
select public.t_as('adm@t.com');
do $$ declare u uuid := 'da6148ce-4a6c-4785-874f-7bff19090f8e'; c uuid := (select v from public.t_ctx where k = 'card1'); n int;
begin
  n := public.obs_delete_cards(u, jsonb_build_array(c, gen_random_uuid()), 'cartão de outra embarcação');
  assert n = 1, 'apaga só o que existe na unidade';
  assert public.obs_delete_cards(u, '[]'::jsonb, null) = 0;
end $$;
reset role;
do $$ declare c uuid := (select v from public.t_ctx where k = 'card1');
begin
  assert not exists (select 1 from public.obs_cards where id = c);
  assert not exists (select 1 from public.obs_events where card_id = c) and not exists (select 1 from public.obs_actions where card_id = c);
  assert exists (select 1 from public.obs_deleted_cards where card_id = c and deleted_by = 'adm@t.com'
    and reason = 'cartão de outra embarcação' and snapshot -> 'card' ->> 'protocol' = protocol
    and jsonb_array_length(snapshot -> 'events') > 0 and jsonb_array_length(snapshot -> 'actions') = 1);
end $$;

-- 13. Campo "Detalhe do local" publicado logo depois do local
reset role;
do $$ declare f jsonb := (select config from public.obs_field_configs where status = 'published'); lo int; ld int;
begin
  select (x ->> 'form_order')::int into lo from jsonb_array_elements(f -> 'fields') x where x ->> 'key' = 'location';
  select (x ->> 'form_order')::int into ld from jsonb_array_elements(f -> 'fields') x where x ->> 'key' = 'location_detail';
  assert ld = lo + 1, 'detalhe do local logo após o local';
end $$;

reset role;
select 'OK: fluxo completo' as resultado;
