// Sayfa üretmeden önce araştırma: (1) seçilen AliExpress tedarikçisinin ürün sayfası (tüm fotoğraflar, özellikler,
// Almanya'ya kargo) ve (2) Amazon.com'daki aynı ürünler (özellik maddeleri, teknik tablo, müşteri yorumları).
// Amazon metni ve fotoğrafı KULLANILMAZ; sadece gerçek bilgi ve müşterinin dili için okunur.
const API = 'https://api.apify.com/v2';

async function senkron(aktor: string, girdi: object, maksUsd: number, sureSn = 80): Promise<any[]> {
  const t = process.env.APIFY_TOKEN;
  if (!t) return [];
  try {
    const r = await fetch(`${API}/acts/${aktor}/run-sync-get-dataset-items?token=${encodeURIComponent(t)}&timeout=${sureSn}&maxTotalChargeUsd=${maksUsd}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(girdi), signal: AbortSignal.timeout((sureSn + 10) * 1000),
    });
    if (!r.ok) return [];
    const j = await r.json();
    return Array.isArray(j) ? j : [];
  } catch { return []; }
}

const ilk = (o: any, ks: string[]): any => { for (const k of ks) { const v = k.split('.').reduce((a: any, p) => (a == null ? a : a[p]), o); if (v != null && v !== '' && !(Array.isArray(v) && !v.length)) return v; } return null; };
const metin = (v: any): string => Array.isArray(v) ? v.map(x => typeof x === 'string' ? x : x?.name && x?.value ? `${x.name}: ${x.value}` : x?.key && x?.value ? `${x.key}: ${x.value}` : x?.attrName ? `${x.attrName}: ${x.attrValue}` : '').filter(Boolean).join('; ') : typeof v === 'object' && v ? Object.entries(v).map(([k, x]) => `${k}: ${x}`).join('; ') : String(v || '');

export type Tedarik = { gorseller: string[]; ozellikler: string; aciklama: string; kargo: string };
export async function tedarikDetayi(link: string): Promise<Tedarik | null> {
  if (/cjdropshipping/i.test(link)) { const { cjDetay } = await import('./cj'); return cjDetay(link).catch(() => null); }
  if (/alibaba\.com/i.test(link)) return alibabaDetay(link);
  const id = (link.match(/item\/(\d+)/) || [])[1];
  if (!id) return null;
  const [x] = await senkron('piotrv1001~aliexpress-product-details-scraper', { productIds: [id], shipTo: 'DE', currency: 'EUR', maxItems: 1, includeDescription: true }, 0.03);
  if (!x) return null;
  const gorsellerHam = ilk(x, ['images', 'imageUrls', 'image_urls', 'gallery', 'productImages', 'imagePathList', 'media.images']) || [];
  const gorseller = (Array.isArray(gorsellerHam) ? gorsellerHam : []).map((g: any) => typeof g === 'string' ? g : g?.url || g?.src || '').filter(Boolean)
    .map((g: string) => g.startsWith('//') ? `https:${g}` : g).slice(0, 8);
  const kargo = metin(ilk(x, ['shipping', 'shippingOptions', 'logistics', 'deliveryOptions'])).slice(0, 400);
  return { gorseller, ozellikler: metin(ilk(x, ['specifications', 'specs', 'properties', 'attributes'])).slice(0, 1500), aciklama: String(ilk(x, ['descriptionText', 'description']) || '').replace(/\s+/g, ' ').slice(0, 1500), kargo };
}

export async function amazonArastirma(kelime: string): Promise<string> {
  if (!kelime) return '';
  const rows = await senkron('alfalfa~amazon-product-scraper', { keywords: [kelime], domain: 'amazon.com', maxItems: 3, scrapeDetails: true, includeSponsored: false }, 0.03);
  return rows.slice(0, 3).map((r, i) => {
    const yorumlar = (r.productPageReviews || []).slice(0, 4).map((y: any) => `(${y.ratingScore}★) ${String(y.reviewTitle || '')}: ${String(y.reviewDescription || '').replace(/\s+/g, ' ').slice(0, 220)}`).join(' | ');
    const ozet = r.aiReviewsSummary?.text ? String(r.aiReviewsSummary.text).slice(0, 400) : '';
    return `${i + 1}. ${String(r.title || '').slice(0, 120)} (${r.stars ?? '?'}★, ${r.reviewsCount ?? '?'} yorum, ${r.price?.value ?? '?'} $)
   Özellikler: ${(r.features || []).slice(0, 6).join(' / ').slice(0, 900)}
   Teknik: ${metin(r.attributes || r.productOverview).slice(0, 400)}
   Müşteriler ne diyor: ${ozet}
   Yorumlar: ${yorumlar}`;
  }).join('\n');
}

// Elle bulunan AliExpress linki → ürün bilgisi (başlık, € fiyat, görsel, satış, puan). Uygulamanın kısa linki (a.aliexpress.com/_…) da çalışır.
export async function aliexpressId(link: string): Promise<string | null> {
  const bul = (t: string) => (decodeURIComponent(t).match(/item\/(\d{8,})/) || decodeURIComponent(t).match(/(?:productIds?|itemId|objectId)=(\d{8,})/) || [])[1] || null;
  let id = bul(link);
  if (!id && /^https?:/i.test(link)) {
    try {
      const r = await fetch(link, { redirect: 'manual', signal: AbortSignal.timeout(8000) });
      id = bul(r.headers.get('location') || '') || bul(await r.text().catch(() => ''));
    } catch { /* */ }
  }
  if (!id && /^\d{8,}$/.test(link.trim())) id = link.trim();
  return id;
}
export async function aliexpressUrun(link: string) {
  const id = await aliexpressId(link);
  if (!id) throw new Error('AliExpress ürün numarası bulunamadı. Uygulamada Paylaş → Linki kopyala ile dene.');
  const [x] = await senkron('piotrv1001~aliexpress-product-details-scraper', { productIds: [id], shipTo: 'DE', currency: 'EUR', maxItems: 1, includeDescription: false }, 0.03);
  if (!x) throw new Error('AliExpress ürünü okunamadı (bir süre sonra tekrar dene).');
  const sayi = (v: any) => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/[^0-9.,]/g, '').replace(',', '.')); return Number.isFinite(n) && n > 0 ? n : null; };
  const fiyat = sayi(ilk(x, ['salePrice', 'price.min', 'price.value', 'prices.salePrice', 'minPrice', 'price', 'originalPrice']));
  const g = ilk(x, ['images', 'imageUrls', 'productImages', 'imagePathList', 'image', 'imageUrl']);
  const gorsel = (Array.isArray(g) ? (typeof g[0] === 'string' ? g[0] : g[0]?.url) : g) || null;
  return {
    id, baslik: String(ilk(x, ['title', 'productTitle', 'name', 'subject']) || 'AliExpress ürünü').slice(0, 240),
    fiyatEur: fiyat, gorsel: gorsel && String(gorsel).startsWith('//') ? `https:${gorsel}` : gorsel,
    satis: sayi(ilk(x, ['orders', 'sold', 'tradeCount', 'salesCount'])), puan: sayi(ilk(x, ['rating', 'averageStar', 'starRating', 'evaluation.rating'])),
    link: `https://www.aliexpress.com/item/${id}.html`,
  };
}

// 🏭 Alibaba ürünü (link ile). Toptan (MOQ) olduğu için siparişi dropshipping acentesi verir; biz sayfa + görsel üretiriz.
const ALIBABA = 'piotrv1001~alibaba-product-details-scraper';
// Aktör productUrls'i {url} nesnesi olarak ister; ID biliniyorsa productIds daha sağlam.
const alibabaHam = async (girdi: string) => {
  const link = await alibabaLinkCoz(girdi.trim());
  const id = (link.match(/(\d{10,})\.html/) || [])[1];
  const sorgu = id ? { productIds: [id], maxItems: 1 } : { productUrls: [{ url: link }], maxItems: 1 };
  return (await senkron(ALIBABA, sorgu, 0.03, 90))[0] || null;
};
const sayiAl = (v: any) => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/[^0-9.,]/g, '').replace(',', '.')); return Number.isFinite(n) && n > 0 ? n : null; };
const gorselListe = (x: any) => {
  const g = ilk(x, ['images', 'imageUrls', 'productImages', 'gallery', 'media.images', 'image']) || [];
  return (Array.isArray(g) ? g : [g]).map((v: any) => typeof v === 'string' ? v : v?.url || v?.src || v?.fullPathImageURI || '').filter(Boolean)
    .map((v: string) => v.startsWith('//') ? `https:${v}` : v).slice(0, 10);
};

// Uygulamanın kısa paylaş linki (alibaba.com/x/…) → gerçek ürün sayfası (/product-detail/…_<id>.html)
export async function alibabaLinkCoz(link: string): Promise<string> {
  const urunMu = (u: string) => /alibaba\.com\/product-detail\/[^?#\s"']*\d{8,}\.html/i.test(u);
  const ayikla = (t: string) => { const d = t.replace(/\\\//g, '/'); const m = d.match(/https?:\/\/[a-z.]*alibaba\.com\/product-detail\/[^?#\s"'<>]*?\d{8,}\.html/i); return m ? m[0].replace(/^https?:\/\/[a-z.]*alibaba\.com/i, 'https://www.alibaba.com') : null; };
  if (urunMu(link)) return link.split('?')[0].replace(/^https?:\/\/[a-z.]*alibaba\.com/i, 'https://www.alibaba.com');
  let url = link;
  for (let i = 0; i < 6; i++) {
    try {
      const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(8000), headers: { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148' } });
      const loc = r.headers.get('location');
      if (loc) { const sonraki = new URL(loc, url).toString(); const c = ayikla(decodeURIComponent(sonraki)); if (c) return c; url = sonraki; continue; }
      const c = ayikla(decodeURIComponent(await r.text().catch(() => ''))); if (c) return c;
      break;
    } catch { break; }
  }
  const id = (decodeURIComponent(url).match(/(?:productId|offerId|id)=(\d{10,})/) || decodeURIComponent(url).match(/_(\d{10,})\.html/) || [])[1];
  return id ? `https://www.alibaba.com/product-detail/_${id}.html` : link;
}

export async function alibabaUrun(girdi: string) {
  if (!/alibaba\.com/i.test(girdi)) throw new Error('Alibaba linki değil.');
  const link = await alibabaLinkCoz(girdi.trim());
  const x = await alibabaHam(link);
  if (!x) throw new Error(`Alibaba ürünü okunamadı. Denenen link: ${link.slice(0, 120)}. Tarayıcıda ürünü açıp adres çubuğundaki uzun linki yapıştırmayı dene.`);
  // Fiyat: en düşük adet kademesindeki birim fiyat (acentenin küçük siparişte ödeyeceği fiyata en yakın)
  const kademeler: any[] = ilk(x, ['priceTiers', 'ladderPrices', 'quantityPrices', 'prices', 'price.tiers']) || [];
  const kademeFiyat = Array.isArray(kademeler) && kademeler.length ? sayiAl(kademeler[0]?.price ?? kademeler[0]?.unitPrice ?? kademeler[0]?.value ?? kademeler[0]) : null;
  const fiyat = kademeFiyat ?? sayiAl(ilk(x, ['price.max', 'maxPrice', 'priceMax', 'price.value', 'price', 'priceRange']));
  const para = String(ilk(x, ['currency', 'price.currency', 'priceCurrency']) || 'USD').toUpperCase();
  const { USD_EUR } = await import('./cj');
  const eur = fiyat == null ? null : Math.round((para === 'EUR' ? fiyat : fiyat * USD_EUR) * 100) / 100;
  const moq = sayiAl(ilk(x, ['moq', 'minOrder', 'minimumOrderQuantity', 'minOrderQuantity']));
  const gorseller = gorselListe(x);
  const id = (link.match(/(\d{10,})/) || [])[1] || String(ilk(x, ['id', 'productId']) || Date.now());
  return {
    id, baslik: String(ilk(x, ['title', 'productTitle', 'name', 'subject']) || 'Alibaba ürünü').slice(0, 220), fiyatEur: eur, moq,
    gorsel: gorseller[0] || null, gorseller, link: link.split('?')[0],
    ozellikler: metin(ilk(x, ['specifications', 'attributes', 'properties', 'specs'])).slice(0, 1500),
  };
}

export async function alibabaDetay(link: string): Promise<Tedarik | null> {
  const x = await alibabaHam(link).catch(() => null);
  if (!x) return null;
  return { gorseller: gorselListe(x), ozellikler: metin(ilk(x, ['specifications', 'attributes', 'properties', 'specs'])).slice(0, 1500),
    aciklama: String(ilk(x, ['description', 'descriptionText']) || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 1500),
    kargo: `Toptan tedarikçi (Alibaba). Sipariş dropshipping acentesi üzerinden; MOQ ${sayiAl(ilk(x, ['moq', 'minOrder', 'minimumOrderQuantity'])) ?? '?'}.` };
}
