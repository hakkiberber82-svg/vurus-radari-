// 🩺 Sistem durumu: her arka plan işinin son sonucu + bağlantı/kredi sağlık testi. Sessiz hata kalmasın.
import { db } from './db';

export type IsDurum = { tarih: string; ok: boolean; mesaj: string };
export const ISLER: [string, string][] = [
  ['meta', '🇩🇪 Meta taraması'], ['cj', '📦 CJ avcısı'], ['pipi', '🎯 Pipispy (PiPiADS)'], ['alibaba', '🏭 Alibaba avcısı'], ['rakip', '🏪 Rakip mağazalar'], ['abd', '🇺🇸 ABD / Amazon / TikTok'], ['instagram', '📸 Instagram mağazalar'], ['instagram_urun', '🎬 Instagram ürün reels'],
  ['trend', '📈 Google Trends'], ['vay', '🔥 Vay puanı'], ['final', '🧠 Son analiz'], ['otomatik', '🤖 Otomatik ekleme'],
];
export const SAGLIK: [string, string][] = [
  ['supabase', 'Veritabanı'], ['claude', 'Claude (yapay zekâ)'], ['higgsfield', 'Higgsfield (görsel)'], ['apify', 'Apify (tarama)'], ['cj', 'CJ'], ['shopify', 'Shopify'],
];

// Sadece işin KENDİSİ hata verdiyse ❌ (bir mağazanın okunamaması gibi alt notlar hata sayılmaz)
const HATA = /^(hata|error|❌)|kredisi bitti|credit balance/i;

export async function isKaydet(gorev: string, mesaj: string, ok?: boolean) {
  const v: IsDurum = { tarih: new Date().toISOString(), ok: ok ?? !HATA.test(mesaj), mesaj: String(mesaj).slice(0, 400) };
  try { await db().from('ayarlar').upsert({ anahtar: `durum:${gorev}`, deger: JSON.stringify(v) }, { onConflict: 'anahtar' }); } catch { /* */ }
}

export async function durumlariOku(): Promise<{ isler: Record<string, IsDurum | null>; saglik: Record<string, IsDurum> | null; kredi: IsDurum | null; tabloYok?: boolean }> {
  const { data, error } = await db().from('ayarlar').select('anahtar,deger').like('anahtar', 'durum:%');
  if (error) return { isler: {}, saglik: null, kredi: null, tabloYok: true };
  const m = new Map((data || []).map((r: any) => [r.anahtar, r.deger]));
  const oku = (k: string) => { try { const v = m.get(k); return v ? (typeof v === 'string' ? JSON.parse(v) : v) : null; } catch { return null; } };
  return { isler: Object.fromEntries(ISLER.map(([k]) => [k, oku(`durum:${k}`)])), saglik: oku('durum:saglik'), kredi: oku('durum:claude_kredi') };
}

export async function saglikTesti(): Promise<Record<string, IsDurum>> {
  const t = () => new Date().toISOString();
  const s: Record<string, IsDurum> = {};
  const dene = async (k: string, f: () => Promise<string>) => {
    try { s[k] = { tarih: t(), ok: true, mesaj: await f() }; } catch (e: any) { s[k] = { tarih: t(), ok: false, mesaj: String(e?.message || e).slice(0, 220) }; }
  };
  await Promise.all([
    dene('supabase', async () => { const { error } = await db().from('ayarlar').select('anahtar').limit(1); if (error) throw new Error(error.message); return 'bağlı'; }),
    dene('claude', async () => {
      const k = process.env.ANTHROPIC_API_KEY; if (!k) throw new Error('ANTHROPIC_API_KEY yok');
      const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': k, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model: process.env.ANTHROPIC_HIZLI_MODEL || 'claude-haiku-5-5', max_tokens: 1, messages: [{ role: 'user', content: 'ok' }] }), signal: AbortSignal.timeout(20_000) });
      if (!r.ok) { const x = await r.text(); throw new Error(/credit|balance/i.test(x) ? 'KREDİ BİTTİ – Claude Console\'dan kredi yükle' : `${r.status}: ${x.slice(0, 150)}`); }
      return 'çalışıyor';
    }),
    dene('higgsfield', async () => { const { hfTest } = await import('./higgsfield'); const r = await hfTest(); if (!r.ok) throw new Error(r.mesaj); return 'bağlı'; }),
    dene('apify', async () => {
      const tk = process.env.APIFY_TOKEN; if (!tk) throw new Error('APIFY_TOKEN yok');
      const r = await fetch('https://api.apify.com/v2/users/me/limits', { headers: { Authorization: `Bearer ${tk}` }, signal: AbortSignal.timeout(20_000) });
      if (!r.ok) throw new Error(`${r.status}`);
      const j = (await r.json())?.data || {};
      const kul = Number(j.current?.monthlyUsageUsd ?? 0), lim = Number(j.limits?.maxMonthlyUsageUsd ?? 0);
      if (lim && kul >= lim * 0.95) throw new Error(`Aylık limit doldu: ${kul.toFixed(2)} / ${lim} $`);
      return lim ? `bu ay ${kul.toFixed(2)} / ${lim} $ kullanıldı` : 'bağlı';
    }),
    dene('cj', async () => { const { cjAktif, cjGet } = await import('./cj'); if (!cjAktif()) throw new Error('CJ_API_KEY yok'); await cjGet('product/listV2', { size: 1, page: 1 }); return 'bağlı'; }),
    dene('shopify', async () => { const { gql } = await import('./shopifyAdmin'); const r: any = await gql('{ shop { name } }', {}); return `bağlı (${r?.shop?.name || 'mağaza'})`; }),
  ]);
  try { await db().from('ayarlar').upsert({ anahtar: 'durum:saglik', deger: JSON.stringify(s) }, { onConflict: 'anahtar' }); } catch { /* */ }
  return s;
}
