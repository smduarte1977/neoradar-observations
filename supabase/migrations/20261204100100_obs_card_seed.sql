-- NeoRadar · OBS Card: valores iniciais para cada unidade ativa do Logbook (só insere o que ainda não existe).
-- O administrador muda tudo depois em Configurar campos e colunas / Listas.

insert into public.obs_settings (unit_id) select id from public.logbook_units on conflict do nothing;

-- Unidade do local observado: a própria embarcação e a base em terra
insert into public.obs_options (unit_id, list_key, code, label, label_i18n, sort)
select u.id, 'location_unit', v.code, coalesce(v.label, u.name), v.i18n, v.sort
from public.logbook_units u,
  (values ('bordo', null::text, '{}'::jsonb, 1),
          ('terra', 'Base em terra', '{"en":"Onshore base","es":"Base en tierra","no":"Landbase"}'::jsonb, 2)) as v(code, label, i18n, sort)
on conflict do nothing;

insert into public.obs_options (unit_id, list_key, code, label, label_i18n, sort, meta)
select u.id, 'location', v.code, v.label, v.i18n::jsonb, v.sort, jsonb_build_object('unit', v.unit)
from public.logbook_units u,
  (values
    ('conves', 'Convés principal', '{"en":"Main deck","es":"Cubierta principal","no":"Hoveddekk"}', 1, 'bordo'),
    ('praca_maquinas', 'Praça de máquinas', '{"en":"Engine room","es":"Sala de máquinas","no":"Maskinrom"}', 2, 'bordo'),
    ('ponte', 'Passadiço / ponte de comando', '{"en":"Bridge","es":"Puente de mando","no":"Bro"}', 3, 'bordo'),
    ('acomodacoes', 'Acomodações', '{"en":"Accommodation","es":"Alojamientos","no":"Boligkvarter"}', 4, 'bordo'),
    ('cozinha', 'Cozinha / refeitório', '{"en":"Galley / mess","es":"Cocina / comedor","no":"Bysse / messe"}', 5, 'bordo'),
    ('heliponto', 'Heliponto', '{"en":"Helideck","es":"Helipuerto","no":"Helidekk"}', 6, 'bordo'),
    ('oficina', 'Oficina', '{"en":"Workshop","es":"Taller","no":"Verksted"}', 7, 'bordo'),
    ('escritorio', 'Escritório', '{"en":"Office","es":"Oficina","no":"Kontor"}', 1, 'terra'),
    ('almoxarifado', 'Almoxarifado', '{"en":"Warehouse","es":"Almacén","no":"Lager"}', 2, 'terra'),
    ('cais', 'Cais / porto', '{"en":"Quay / port","es":"Muelle / puerto","no":"Kai / havn"}', 3, 'terra')
  ) as v(code, label, i18n, sort, unit)
on conflict do nothing;

insert into public.obs_options (unit_id, list_key, code, label, label_i18n, sort)
select u.id, 'company', 'sayan', 'Sayan', '{}'::jsonb, 1 from public.logbook_units u on conflict do nothing;

insert into public.obs_options (unit_id, list_key, code, label, label_i18n, sort, meta)
select u.id, 'observation_type', v.code, v.label, v.i18n::jsonb, v.sort, v.meta::jsonb
from public.logbook_units u,
  (values
    ('condicao_insegura', 'Condição insegura', '{"en":"Unsafe condition","es":"Condición insegura","no":"Usikker tilstand"}', 1, '{"color":"alert"}'),
    ('comportamento_inseguro', 'Comportamento inseguro', '{"en":"Unsafe behaviour","es":"Comportamiento inseguro","no":"Usikker atferd"}', 2, '{"color":"amber"}'),
    ('boa_pratica', 'Boa prática', '{"en":"Good practice","es":"Buena práctica","no":"God praksis"}', 3, '{"color":"signal","close_without_action":true}'),
    ('oportunidade_melhoria', 'Oportunidade de melhoria', '{"en":"Improvement opportunity","es":"Oportunidad de mejora","no":"Forbedringsmulighet"}', 4, '{"color":"radar"}')
  ) as v(code, label, i18n, sort, meta)
on conflict do nothing;

insert into public.obs_options (unit_id, list_key, code, label, label_i18n, sort, meta)
select u.id, 'risk_class', v.code, v.label, v.i18n::jsonb, v.sort, v.meta::jsonb
from public.logbook_units u,
  (values
    ('baixo', 'Baixo', '{"en":"Low","es":"Bajo","no":"Lav"}', 1, '{"color":"signal"}'),
    ('medio', 'Médio', '{"en":"Medium","es":"Medio","no":"Middels"}', 2, '{"color":"amber"}'),
    ('alto', 'Alto', '{"en":"High","es":"Alto","no":"Høy"}', 3, '{"color":"alert"}'),
    ('critico', 'Crítico', '{"en":"Critical","es":"Crítico","no":"Kritisk"}', 4, '{"color":"alert"}')
  ) as v(code, label, i18n, sort, meta)
on conflict do nothing;

-- Departamentos para direcionar cartões e ações (o administrador ajusta e marca o departamento de cada pessoa)
insert into public.obs_options (unit_id, list_key, code, label, label_i18n, sort, meta)
select u.id, 'department', v.code, v.label, v.i18n::jsonb, v.sort, v.meta::jsonb
from public.logbook_units u,
  (values
    ('conves', 'Convés (Imediato)', '{"en":"Deck (Chief Officer)","es":"Cubierta (Primer Oficial)","no":"Dekk (Overstyrmann)"}', 1, '{}'),
    ('maquinas', 'Máquinas (Chefe de Máquinas)', '{"en":"Engine (Chief Engineer)","es":"Máquinas (Jefe de Máquinas)","no":"Maskin (Maskinsjef)"}', 2, '{}'),
    ('coordenacao', 'Coordenação', '{"en":"Coordination","es":"Coordinación","no":"Koordinering"}', 3, '{}'),
    ('qsms', 'QSMS', '{"en":"HSEQ","es":"QHSE","no":"HMSK"}', 4, '{}')
  ) as v(code, label, i18n, sort, meta)
on conflict do nothing;

-- Configuração inicial (versão 1, publicada): os 12 campos da abertura na ordem fixa + colunas do sistema.
insert into public.obs_field_configs (unit_id, version, status, config, created_by, published_at, published_by)
select u.id, 1, 'published', jsonb_build_object('fields', jsonb_build_array(
  jsonb_build_object('key','protocol','label','Protocolo','builtin',true,'system',true,'type','text','category','identificacao','active',true,'show',jsonb_build_object('open',false,'treatment',false,'table',true,'filters',false,'export',true),'form_order',0,'table_order',1,'required',jsonb_build_object('stages','[]'::jsonb),'perms','{}'::jsonb),
  jsonb_build_object('key','status','label','Status','builtin',true,'system',true,'type','select','category','tratativa','active',true,'show',jsonb_build_object('open',false,'treatment',false,'table',true,'filters',true,'export',true),'form_order',0,'table_order',2,'required',jsonb_build_object('stages','[]'::jsonb),'perms','{}'::jsonb),
  jsonb_build_object('key','observed_on','label','Data da observação','builtin',true,'type','date','category','identificacao','active',true,'locked',true,'show',jsonb_build_object('open',true,'treatment',true,'table',true,'filters',true,'export',true),'form_order',1,'table_order',3,'required',jsonb_build_object('stages','["open"]'::jsonb),'perms','{}'::jsonb),
  jsonb_build_object('key','observer_name','label','Nome da pessoa que observou','builtin',true,'type','user','category','identificacao','active',true,'locked',true,'show',jsonb_build_object('open',true,'treatment',true,'table',true,'filters',false,'export',true),'form_order',2,'table_order',4,'required',jsonb_build_object('stages','["open"]'::jsonb),'perms','{}'::jsonb),
  jsonb_build_object('key','company','label','Empresa','builtin',true,'type','select','options_list','company','category','identificacao','active',true,'locked',true,'show',jsonb_build_object('open',true,'treatment',true,'table',true,'filters',true,'export',true),'form_order',3,'table_order',5,'required',jsonb_build_object('stages','["open"]'::jsonb),'perms','{}'::jsonb),
  jsonb_build_object('key','location','label','Local observado','builtin',true,'type','select','options_list','location','category','identificacao','active',true,'locked',true,'show',jsonb_build_object('open',true,'treatment',true,'table',true,'filters',true,'export',true),'form_order',4,'table_order',6,'required',jsonb_build_object('stages','["open"]'::jsonb),'perms','{}'::jsonb),
  jsonb_build_object('key','observation_type','label','Tipo de observação','builtin',true,'type','select','options_list','observation_type','category','observacao','active',true,'locked',true,'show',jsonb_build_object('open',true,'treatment',true,'table',true,'filters',true,'export',true),'form_order',5,'table_order',7,'required',jsonb_build_object('stages','["open"]'::jsonb),'perms','{}'::jsonb),
  jsonb_build_object('key','description','label','Descrição da observação','builtin',true,'type','textarea','category','observacao','active',true,'locked',true,'show',jsonb_build_object('open',true,'treatment',true,'table',true,'filters',false,'export',true),'form_order',6,'table_order',8,'required',jsonb_build_object('stages','["open"]'::jsonb),'perms','{}'::jsonb),
  jsonb_build_object('key','risk_text','label','Risco observado','builtin',true,'type','textarea','category','risco','active',true,'show',jsonb_build_object('open',true,'treatment',true,'table',false,'filters',false,'export',true),'form_order',7,'table_order',20,'required',jsonb_build_object('stages','[]'::jsonb),'perms','{}'::jsonb),
  jsonb_build_object('key','immediate_action','label','Ação imediata','builtin',true,'type','textarea','category','tratativa','active',true,'show',jsonb_build_object('open',true,'treatment',true,'table',false,'filters',false,'export',true),'form_order',8,'table_order',21,'required',jsonb_build_object('stages','[]'::jsonb),'perms','{}'::jsonb),
  jsonb_build_object('key','suggestion','label','Sugestão para evitar ou mitigar o risco','builtin',true,'type','textarea','category','tratativa','active',true,'show',jsonb_build_object('open',true,'treatment',true,'table',false,'filters',false,'export',true),'form_order',9,'table_order',22,'required',jsonb_build_object('stages','[]'::jsonb),'perms','{}'::jsonb),
  jsonb_build_object('key','action_taken','label','Ação tomada','builtin',true,'type','textarea','category','tratativa','active',true,'show',jsonb_build_object('open',false,'treatment',true,'table',false,'filters',false,'export',true),'form_order',10,'table_order',23,'required',jsonb_build_object('stages','[]'::jsonb),'perms','{}'::jsonb),
  jsonb_build_object('key','risk_class','label','Classificação do risco','builtin',true,'type','select','options_list','risk_class','category','risco','active',true,'show',jsonb_build_object('open',false,'treatment',true,'table',true,'filters',true,'export',true),'form_order',11,'table_order',9,'required',jsonb_build_object('stages','[]'::jsonb),'perms','{}'::jsonb),
  jsonb_build_object('key','photos','label','Fotografias','builtin',true,'type','file','category','evidencias','active',true,'show',jsonb_build_object('open',true,'treatment',true,'table',true,'filters',false,'export',false),'form_order',12,'table_order',10,'required',jsonb_build_object('stages','[]'::jsonb),'perms','{}'::jsonb),
  jsonb_build_object('key','responsible','label','Responsável','builtin',true,'system',true,'type','user','category','tratativa','active',true,'show',jsonb_build_object('open',false,'treatment',false,'table',true,'filters',true,'export',true),'form_order',0,'table_order',11,'required',jsonb_build_object('stages','[]'::jsonb),'perms','{}'::jsonb),
  jsonb_build_object('key','department','label','Direcionado para','builtin',true,'system',true,'type','select','options_list','department','category','tratativa','active',true,'show',jsonb_build_object('open',false,'treatment',false,'table',true,'filters',true,'export',true),'form_order',0,'table_order',12,'required',jsonb_build_object('stages','[]'::jsonb),'perms','{}'::jsonb)
)), 'migracao', now(), 'migracao'
from public.logbook_units u
where not exists (select 1 from public.obs_field_configs f where f.unit_id = u.id);
