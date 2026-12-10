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

// Mağaza profili: Çinli/test "çöp" mağazası mı? Tüm ürün listesine bakar.
// İşaretler: yetişkin ürünü, tıklama tuzağı başlıklar (%-indirim, LAST DAY…), az ürünle çok alakasız kategori.
export const TUZAK = /(\d{2}\s?%\s?(rabatt|off)|last day|nur (noch )?heute|nur für kurze zeit|sonderangebot|limited time|flash sale|confidential delivery|buy \d+ get|🔥.*💥|💥.*🔥)/i;
const KATEGORI: [string, RegExp][] = [
  ['mutfak', /küche|kitchen|kochen|pfanne|messer|knife|cup|becher|tasse|flasche|bottle/i],
  ['evcil', /hund|katze|dog|cat|pet|haustier/i],
  ['güzellik', /haar|hair|haut|skin|beauty|make-?up|nagel|nail|wimper/i],
  ['giyim', /shirt|hoodie|jacke|jacket|hose|pants|kleid|dress|schuh|shoe|socken|bh\b|bra\b/i],
  ['alet', /werkzeug|tool|bohr|drill|schraub|auto|car\b/i],
  ['oyuncak', /spielzeug|toy|kinder|baby/i],
  ['ev', /lampe|lamp|kissen|pillow|decke|blanket|regal|garten|garden|putz|clean/i],
  ['elektronik', /usb|bluetooth|kabel|ladeg|charger|kopfhörer|headphone|led\b/i],
  ['dış mekân', /regenschirm|umbrella|camping|wandern|outdoor/i],
  ['sağlık', /massage|schmerz|pain|haltung|posture|fitness|sculpt/i],
  ['yetişkin', /dildo|vibrat|sex|erotik|erotic/i],
];
export type MagazaProfil = { cop: boolean; neden: string; urun: number };
export async function magazaProfili(alanAdi: string): Promise<MagazaProfil | null> {
  const r = await getir(`https://${alanAdi}/products.json?limit=250`, 10000);
  if (!r || !r.ok) return null;
  let urunler: any[] = [];
  try { urunler = (await r.json())?.products || []; } catch { return null; }
  if (!urunler.length) return { cop: false, neden: '', urun: 0 };
  const basliklar = urunler.map((p: any) => `${p.title || ''} ${p.product_type || ''}`);
  const tuzak = basliklar.filter(b => TUZAK.test(b)).length / basliklar.length;
  const kategoriler = new Set(KATEGORI.filter(([, re]) => basliklar.some(b => re.test(b))).map(([k]) => k));
  const nedenler: string[] = [];
  if (kategoriler.has('yetişkin')) nedenler.push('yetişkin ürünü de satıyor');
  if (tuzak >= 0.3) nedenler.push(`başlıkların %${Math.round(tuzak * 100)}'i indirim tuzağı`);
  if (kategoriler.size >= 5 && urunler.length <= 60) nedenler.push(`${urunler.length} üründe ${kategoriler.size} alakasız kategori`);
  return { cop: nedenler.length > 0, neden: nedenler.join(', '), urun: urunler.length };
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

// Rakip Shopify ürününün seçenek yapısı (Beden, Renk vb.). Sadece seçenek adları/değerleri ve fiyat oranları alınır;
// rakibin görseli ve metni kullanılmaz.
export type Secenekler = { options: { ad: string; degerler: string[] }[]; varyantlar: { degerler: string[]; fiyat: number }[] };
const temiz = (s: unknown) => String(s ?? '').replace(/[\u{1F300}-\u{1FAFF}☀-➿]/gu, '').replace(/[：:]+\s*$/u, '').replace(/\s+/g, ' ').trim().slice(0, 60);
export async function urunSecenekleri(link: string): Promise<Secenekler | null> {
  let u: URL;
  try { u = new URL(link); } catch { return null; }
  const m = /\/products\/([^/?#]+)/.exec(u.pathname);
  if (!m) return null;
  const r = await getir(`https://${u.hostname}/products/${m[1]}.js`);
  if (!r || !r.ok) return null;
  try {
    const j = await r.json();
    const ops = (Array.isArray(j.options) ? j.options : []).slice(0, 3).map((o: any) => ({ ad: temiz(o?.name ?? o), degerler: [] as string[] }))
      .filter((o: any) => o.ad && !/^title$/i.test(o.ad));
    if (!ops.length) return null;
    const tum = (Array.isArray(j.variants) ? j.variants : []).map((v: any) => ({
      degerler: [v.option1, v.option2, v.option3].slice(0, ops.length).map(temiz), fiyat: Number(v.price) / 100 || 0, var: v.available !== false,
    })).filter((v: any) => v.degerler.every(Boolean));
    const secili = (tum.some((v: any) => v.var) ? tum.filter((v: any) => v.var) : tum).slice(0, 60);
    if (secili.length < 2) return null;
    ops.forEach((o: any, i: number) => { o.degerler = [...new Set<string>(secili.map((v: any) => v.degerler[i]))]; });
    return { options: ops, varyantlar: secili.map((v: any) => ({ degerler: v.degerler, fiyat: v.fiyat })) };
  } catch { return null; }
}

// Rakip ürün galerisinin görsel linkleri (sadece hangi mesajları verdiğini analiz etmek için; görseller kopyalanmaz)
export async function rakipGaleri(link: string): Promise<string[]> {
  const m = String(link).match(/^https?:\/\/([^/]+)\/(?:[a-z-]+\/)?products\/([^/?#]+)/i);
  if (!m) return [];
  const r = await getir(`https://${m[1]}/products/${m[2]}.js`, 10000);
  if (!r || !r.ok) return [];
  try {
    const j = await r.json();
    return (j.images || []).map((u: string) => (String(u).startsWith('//') ? 'https:' + u : String(u))).slice(0, 8);
  } catch { return []; }
}
