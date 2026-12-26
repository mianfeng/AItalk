import type { SupabaseClient } from '@supabase/supabase-js';
import { cleanCopy, type Remote } from './syncModel';
import type { Snapshot } from './studyStorage';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const enabled = !!(url && key?.startsWith('sb_publishable_'));
export let cloud: SupabaseClient;
export async function loadCloud() {
  if (!enabled) throw Error('Cloud not configured');
  const { createClient } = await import('@supabase/supabase-js');
  cloud ??= createClient(url, key, {
    auth: { storageKey: 'wayword.auth', persistSession: true, autoRefreshToken: true },
  });
  return cloud;
}
export const site = 'https://a-italk.vercel.app/';
export const conflict = '云端进度已变化，请重新同步后再试。';
const timeout = () => AbortSignal.timeout(16000);
export async function fetchCloud(uid: string): Promise<Remote | null> {
  const { data, error } = await cloud
    .from('wayword_progress')
    .select('revision,generation,snapshot')
    .eq('owner_id', uid)
    .abortSignal(timeout())
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return { ...data, snapshot: cleanCopy(data.snapshot) };
}
export async function head(uid: string) {
  const { data, error } = await cloud
    .from('wayword_progress')
    .select('revision,generation')
    .eq('owner_id', uid)
    .abortSignal(timeout())
    .single();
  if (error) throw error;
  return data;
}
export async function publish(
  uid: string,
  snapshot: Snapshot,
  prior?: Remote,
  replace = false,
): Promise<Remote> {
  const next: Remote = {
    snapshot: cleanCopy(snapshot),
    revision: crypto.randomUUID(),
    generation: replace || !prior ? crypto.randomUUID() : prior.generation,
  };
  const table = cloud.from('wayword_progress');
  const query = prior
    ? table.update(next).eq('owner_id', uid).eq('revision', prior.revision)
    : table.insert({ ...next, owner_id: uid });
  const { data, error } = await query.select('revision').abortSignal(timeout()).maybeSingle();
  if (error && error.code !== '23505') throw error;
  if (!data) throw Error(conflict);
  return next;
}
export function explain(e: any) {
  if (e?.message === conflict) return conflict;
  if (e?.code === 'email_not_confirmed') return '请先点击邮箱里的确认链接，然后登录。';
  if (e?.code === 'invalid_credentials') return '邮箱或密码不匹配。首次使用请先注册 Wayword。';
  if (e?.code === 'weak_password') return '请使用更强的密码，至少 8 位。';
  if (e?.status === 429) return '操作过于频繁，请稍后再试，也请检查垃圾邮件。';
  if (e?.code === 'email_address_not_authorized' || e?.code === 'email_address_invalid')
    return '请使用此项目 Supabase 团队成员的有效邮箱。';
  if (e?.code === 'user_already_exists') return '邮箱已注册，请直接登录。';
  if (e?.name === 'QuotaExceededError') return '设备存储空间不足，请先备份并释放空间。';
  if (e?.code === '42501' || e?.status === 401) return '没有访问权限，请重新登录。';
  if (e?.code === '23514') return '记录超过同步容量，请先导出备份。';
  return '暂时无法连接云端，请检查网络后重试。';
}
