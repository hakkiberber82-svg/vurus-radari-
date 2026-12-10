// Higgsfield API (kullandıkça öde). Anahtarlar sadece Vercel'de: HF_API_KEY_ID + HF_API_KEY_SECRET.
// Varsayılan model: Marketing Studio Image 2.5 Flare (ürün/reklam fotoğrafı, referans görselle düzenleme).
const TABAN = 'https://api.higgsfield.ai';

// İki parça (HF_API_KEY_ID + HF_API_KEY_SECRET) ya da tek parça HF_API_KEY ("id:secret") kabul edilir
const anahtar = () => {
  const tek = (process.env.HF_API_KEY || '').trim();
  if (tek) return tek.replace(/^Key\s+/i, '');
  const id = (process.env.HF_API_KEY_ID || '').trim(), sec = (process.env.HF_API_KEY_SECRET || '').trim();
  return id && sec ? `${id}:${sec}` : '';
};
export const hfVar = () => !!anahtar();
const bas = () => ({ Authorization: `Key ${anahtar()}`, 'Content-Type': 'application/json' });
const uc = () => (process.env.HF_IMAGE_ENDPOINT || 'marketing-studio/image/flare').replace(/^\/+/, '');

export function oranBul(size?: string | null): string {
  if (size === '1024x1536') return '2:3';
  if (size === '1536x1024') return '3:2';
  return '1:1';
}

// Görseli üretir ve hazır olunca görsel adreslerini döndürür (en fazla ~150 sn bekler)
export async function hfGorsel(prompt: string, imageUrls: string[], oran = '1:1'): Promise<string[]> {
  if (!hfVar()) throw new Error('Higgsfield anahtarı tanımlı değil.');
  const govde: any = {
    prompt: prompt.slice(0, 5000),
    aspect_ratio: oran,
    resolution: process.env.HF_RESOLUTION || '1k',
    quality: process.env.HF_QUALITY || 'medium',
  };
  if (imageUrls.length) govde.image_urls = imageUrls.slice(0, 16);
  const r = await fetch(`${TABAN}/${uc()}`, {
    method: 'POST', headers: { ...bas(), 'Idempotency-Key': crypto.randomUUID() },
    body: JSON.stringify(govde), signal: AbortSignal.timeout(30_000),
  });
  if (!r.ok) throw new Error(`Higgsfield ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const j = await r.json();
  const durumUrl: string = j.status_url || `${TABAN}/requests/${j.request_id}/status`;
  const bitis = Date.now() + 150_000;
  let bekle = 2500;
  while (Date.now() < bitis) {
    await new Promise(res => setTimeout(res, bekle));
    bekle = Math.min(bekle + 1000, 6000);
    const s = await fetch(durumUrl, { headers: bas(), signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (!s?.ok) continue;
    const d = await s.json();
    if (d.status === 'completed') {
      const urls = (d.images || []).map((x: any) => x?.url).filter(Boolean);
      if (!urls.length) throw new Error('Higgsfield: görsel dönmedi.');
      return urls;
    }
    if (d.status === 'failed' || d.status === 'nsfw' || d.status === 'canceled') throw new Error(`Higgsfield: ${d.status}${d.error ? ' – ' + JSON.stringify(d.error).slice(0, 200) : ''}`);
  }
  throw new Error('Higgsfield: zaman aşımı.');
}

export async function hfTest(): Promise<{ ok: boolean; mesaj: string }> {
  if (!hfVar()) return { ok: false, mesaj: '❌ HF_API_KEY_ID / HF_API_KEY_SECRET Vercel\'de tanımlı değil (ekledikten sonra Redeploy gerekir).' };
  try {
    const r = await fetch(`${TABAN}/estimate/${uc()}`, {
      method: 'POST', headers: bas(), signal: AbortSignal.timeout(20_000),
      body: JSON.stringify({ prompt: 'Product photo of a ceramic mug on a wooden table', aspect_ratio: '1:1', resolution: process.env.HF_RESOLUTION || '1k', quality: process.env.HF_QUALITY || 'medium' }),
    });
    const t = await r.text();
    if (r.status === 401 || r.status === 403) return { ok: false, mesaj: `❌ Higgsfield anahtarı kabul edilmedi (${r.status}). Key ID ve Secret'ı kontrol et.` };
    if (!r.ok) return { ok: false, mesaj: `⚠️ Higgsfield bağlandı ama tahmin alınamadı (${r.status}): ${t.slice(0, 200)}` };
    let usd = ''; try { usd = JSON.parse(t).usd; } catch { /* */ }
    return { ok: true, mesaj: `✅ Higgsfield bağlı. Görsel başı yaklaşık ${usd || '?'} $. Ürün görselleri artık Higgsfield ile üretilecek.` };
  } catch (e: any) { return { ok: false, mesaj: 'Higgsfield hatası: ' + String(e?.message || e).slice(0, 200) }; }
}
