// OBS Card usa o mesmo projeto Supabase do Emissions, do Waste Records e do Maintenance Logbook (neoradar-polaris-emissions):
// tabelas obs_* e perfis em obs_members. Chave pública: quem protege os dados são as regras RLS e as funções do banco.
export const SUPABASE_URL = 'https://byydaxfehuboecchimqb.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_2CkqsuSRTvRTsL8FFgKFsA_iHJxrBzx';
export const SYSTEM_NAME = 'NeoRadar - OBS Card';
export const MODULO = 'obs-card';
// Login sempre pela página da unidade no NeoRadar Systems
export const HUB_LOGIN = 'https://neoradarsystems.com/sayan-polaris';
export const BUCKET = 'obs-fotos';
