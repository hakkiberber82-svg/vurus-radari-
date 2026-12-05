import { createClient, SupabaseClient } from '@supabase/supabase-js';

let istemci: SupabaseClient | null = null;

// Sadece sunucuda kullanılır (service_role anahtarı tarayıcıya asla gitmez)
export function db(): SupabaseClient {
  if (istemci) return istemci;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('SUPABASE_URL ve SUPABASE_SERVICE_ROLE_KEY ortam değişkenleri eksik.');
  anahtarKontrol(key.trim());
  istemci = createClient(url, key, { auth: { persistSession: false } });
  return istemci;
}

// Yanlış anahtar (publishable / anon) girilirse veritabanı boş görünür; bunu açıkça söyle.
export function anahtarKontrol(key: string) {
  const yanlis = 'SUPABASE_SERVICE_ROLE_KEY yanlış: herkese açık (publishable/anon) anahtar girilmiş. Supabase > Settings > API Keys sayfasından "sb_secret_..." ile başlayan gizli anahtarı ya da Legacy sekmesindeki "service_role" anahtarını gir, sonra Vercel\'de Redeploy yap.';
  if (key.startsWith('sb_publishable_')) throw new Error(yanlis);
  if (key.startsWith('eyJ')) {
    try {
      const govde = JSON.parse(Buffer.from(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
      if (govde.role && govde.role !== 'service_role') throw new Error(yanlis);
    } catch (e: any) { if (e?.message === yanlis) throw e; }
  }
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
