// Shopify kontrolü ve rakip ürün bilgisi (fiyat, eklenme tarihi, tedarikçi SKU kökü)
import { skuKok, UrunDetay } from './score';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';

async function getir(url: string, ms = 8000): Promise<Response | null> {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try { return await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json,text/javascript,*/*' }, signal: c.signal, redirect: 'follow' }); }
  catch { return null; }
  finally { clearTimeout(t); }
}

// true = Shopify, false = Shopify değil, null = anlaşılamadı (engellendi / zaman aşımı)
export async function shopifyMi(alanAdi: string): Promise<boolean | null> {
  const r = await getir(`https://${alanAdi}/cart.js`);
  if (!r) return null;
  const pb = (r.headers.get('powered-by') || '') + (r.headers.get('x-shopid') || '') + (r.headers.get('x-shopify-stage') || '');
  if (/shopify/i.test(pb) || r.headers.has('x-shopid')) return true;
  if (r.status === 403 || r.status === 429 || r.status === 503) return null;
  try {
    const j = await r.json();
    if (j && typeof j === 'object' && 'token' in j && Array.isArray(j.items)) return true;
  } catch { /* JSON değil */ }
  return r.status === 404 || r.ok ? false : null;
}

export async function urunDetayi(alanAdi: string, handle: string): Promise<UrunDetay | null> {
  const r = await getir(`https://${alanAdi}/products/${encodeURIComponent(handle)}.js`);
  if (!r || !r.ok) return null;
  try {
    const j = await r.json();
    const v = Array.isArray(j.variants) ? j.variants[0] : null;
    const img = typeof j.featured_image === 'string' ? (j.featured_image.startsWith('//') ? 'https:' + j.featured_image : j.featured_image) : null;
    return {
      baslik: typeof j.title === 'string' ? j.title.replace(/[\u{1F300}-\u{1FAFF}☀-➿]/gu, '').trim() : null,
      fiyat: typeof j.price === 'number' ? j.price / 100 : null,
      eskiFiyat: typeof j.compare_at_price === 'number' && j.compare_at_price > 0 ? j.compare_at_price / 100 : null,
      eklendi: typeof j.created_at === 'string' ? j.created_at.slice(0, 10) : null,
      skuKok: skuKok(v?.sku),
      gorsel: img,
    };
  } catch { return null; }
}

// Basit eşzamanlılık sınırı
export async function sinirli<T, R>(liste: T[], esz: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const sonuc: R[] = new Array(liste.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(esz, liste.length) }, async () => {
    while (i < liste.length) { const k = i++; sonuc[k] = await fn(liste[k]); }
  }));
  return sonuc;
}
