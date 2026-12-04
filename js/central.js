// Cliente do login central do NeoRadar (pob-polaris): mesma sessão do hub, no mesmo domínio.
import { createClient } from '../lib/@supabase/supabase-js@2.49.4/index.esm.js';
import { CENTRAL } from './nr-login-central.js';

export const central = createClient(CENTRAL.url, CENTRAL.chave, { auth: { persistSession: true, autoRefreshToken: false, detectSessionInUrl: false } });

// Chamada ao banco central com a sessão em dia (renova se venceu)
export async function centralRpc(fn, args) {
  const { data: { session } } = await central.auth.getSession();
  if (!session) throw new Error('LOGIN_CENTRAL');
  if ((session.expires_at || 0) * 1000 < Date.now() + 30_000) await central.auth.refreshSession();
  const { data, error } = await central.rpc(fn, args);
  if (error) throw error;
  return data;
}
