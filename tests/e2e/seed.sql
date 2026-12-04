-- Pessoas do teste das telas (sem cartões).
insert into public.access_list (email, name) values ('obs@t.com', 'Olívia Observadora'), ('qsms@t.com', 'Quésia QSMS'),
  ('adm@t.com', 'Adão Admin'), ('outro@t.com', 'Otto Outro'), ('fora@t.com', 'Fora da unidade'), ('chefe@t.com', 'Chico Chefe de Máquinas');
insert into public.obs_members (email, unit_id, role, name) values
  ('obs@t.com', 'da6148ce-4a6c-4785-874f-7bff19090f8e', 'observer', 'Olívia Observadora'),
  ('outro@t.com', 'da6148ce-4a6c-4785-874f-7bff19090f8e', 'observer', 'Otto Outro'),
  ('qsms@t.com', 'da6148ce-4a6c-4785-874f-7bff19090f8e', 'qsms', 'Quésia QSMS'),
  ('adm@t.com', 'da6148ce-4a6c-4785-874f-7bff19090f8e', 'admin', 'Adão Admin'),
  ('chefe@t.com', 'da6148ce-4a6c-4785-874f-7bff19090f8e', 'observer', 'Chico Chefe de Máquinas');
