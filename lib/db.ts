import { createClient, SupabaseClient } from '@supabase/supabase-js';

let istemci: SupabaseClient | null = null;

// Sadece sunucuda kullanılır (service_role anahtarı tarayıcıya asla gitmez)
export function db(): SupabaseClient {
  if (istemci) return istemci;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('SUPABASE_URL ve SUPABASE_SERVICE_ROLE_KEY ortam değişkenleri eksik.');
  istemci = createClient(url, key, { auth: { persistSession: false } });
  return istemci;
}

export const bugunStr = (d = new Date()) => d.toISOString().slice(0, 10);

// Supabase bir sorguda en fazla 1000 satır döndürür; bu yardımcı sayfa sayfa hepsini çeker.
export async function hepsiniCek<T = any>(sorgu: (bas: number, son: number) => PromiseLike<{ data: T[] | null; error?: any }>, maks = 20000): Promise<T[]> {
  const sonuc: T[] = [];
  for (let bas = 0; bas < maks; bas += 1000) {
    const { data, error } = await sorgu(bas, bas + 999);
    if (error) throw new Error(error.message || String(error));
    sonuc.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return sonuc;
}
