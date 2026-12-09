// Tedarikçi bulma (ürün fotoğrafıyla AliExpress görsel araması) ve kâr hesabı.
import { db } from './db';
import { calistirmaBilgisi, veriCek } from './apify';

const AKTOR = 'devcake~scraper-by-image';
const API = 'https://api.apify.com/v2';
export const TEDARIK_ADET = 6;
export const TEDARIK_USD = 0.005 * TEDARIK_ADET + 0.001;
export const USD_EUR = 0.92; // yaklaşık kur; kesin hesap için tedarikçi sayfasındaki € fiyatına bak

const uygulamaUrl = () => (process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '')).replace(/\/$/, '');

export async function tedarikciAra(anahtar: string): Promise<{ ok: boolean; mesaj: string }> {
  const t = process.env.APIFY_TOKEN;
  if (!t) return { ok: false, mesaj: 'APIFY_TOKEN eksik.' };
  const d = db();
  const { data: u } = await d.from('urunler').select('anahtar,ulke,gorsel_url,ad').eq('anahtar', anahtar).maybeSingle();
  if (!u) return { ok: false, mesaj: 'Ürün bulunamadı.' };
  if (!u.gorsel_url) return { ok: false, mesaj: 'Ürünün fotoğrafı yok; görselle arama yapılamıyor.' };
  const ay = new Date(); ay.setUTCDate(1); ay.setUTCHours(0, 0, 0, 0);
  const { data: h } = await d.from('taramalar').select('maliyet_usd').gte('basladi', ay.toISOString());
  const harcama = (h || []).reduce((s: number, x: any) => s + Number(x.maliyet_usd || 0), 0);
  if (harcama + TEDARIK_USD > Number(process.env.AYLIK_LIMIT_USD || 10)) return { ok: false, mesaj: `Aylık bütçe doldu (${harcama.toFixed(2)} $).` };
  const { data: tr } = await d.from('taramalar').insert({ ulke: u.ulke, durum: 'basladi', platform: 'tedarik', ozet: { kelime: u.ad, anahtar } }).select('id').single();
  if (!tr) return { ok: false, mesaj: 'Kayıt açılamadı.' };
  const webhook = `${uygulamaUrl()}/api/apify-webhook?secret=${encodeURIComponent(process.env.CRON_SECRET || '')}&tarama=${tr.id}&ulke=${u.ulke}&tur=tedarik&anahtar=${encodeURIComponent(anahtar)}`;
  const webhooks = Buffer.from(JSON.stringify([{ eventTypes: ['ACTOR.RUN.SUCCEEDED', 'ACTOR.RUN.FAILED', 'ACTOR.RUN.TIMED_OUT', 'ACTOR.RUN.ABORTED'], requestUrl: webhook }])).toString('base64');
  try {
    // Reklam görselleri (yazı, insan, sahne) eşleşmeyi bozar: rakibin Shopify ürün sayfasındaki temiz ürün fotoğrafını öne al
    const gorseller = [u.gorsel_url];
    try {
      const { data: uu } = await d.from('urunler').select('ornek_link').eq('anahtar', anahtar).maybeSingle();
      const link = String(uu?.ornek_link || '');
      if (/\/products\//.test(link)) {
        const { alanAdi, handleAl } = await import('./score');
        const { urunDetayi } = await import('./shopify');
        const det = await urunDetayi(alanAdi(link), handleAl(link) || '');
        if (det?.gorsel) gorseller.unshift(det.gorsel.startsWith('//') ? `https:${det.gorsel}` : det.gorsel);
      }
    } catch { /* temiz görsel opsiyonel */ }
    const r = await fetch(`${API}/acts/${AKTOR}/runs?token=${encodeURIComponent(t)}&timeout=300&webhooks=${encodeURIComponent(webhooks)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageUrls: [...new Set(gorseller)].slice(0, 2), targets: ['aliexpress'], maxProducts: TEDARIK_ADET, maxRetries: 1 }),
    });
    if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 300)}`);
    const j = await r.json();
    await d.from('taramalar').update({ apify_run_id: j.data.id }).eq('id', tr.id);
    return { ok: true, mesaj: 'Tedarikçi araması başladı; 1–3 dakika sonra sayfayı yenile.' };
  } catch (e: any) {
    await d.from('taramalar').update({ durum: 'hata', hata: String(e?.message || e).slice(0, 500), bitti: new Date().toISOString() }).eq('id', tr.id);
    return { ok: false, mesaj: String(e?.message || e) };
  }
}

const ilk = (o: any, ks: string[]): any => {
  for (const k of ks) {
    const v = k.split('.').reduce((a: any, p) => (a == null ? a : a[p]), o);
    if (v != null && v !== '') return v;
  }
  return null;
};
const fiyatSayi = (v: any): number | null => {
  if (v == null) return null;
  if (typeof v === 'number') return v;
  if (typeof v === 'object') return fiyatSayi(v.min ?? v.value ?? v.amount ?? v.price ?? null);
  const m = String(v).replace(/\s/g, '').match(/(\d+(?:[.,]\d{1,2})?)/);
  return m ? Number(m[1].replace(',', '.')) : null;
};


function satirCevir(ham: any[], anahtar: string): any[] {
  return ham.map((x: any, i: number) => {
    let fiyat = fiyatSayi(ilk(x, ['price_min', 'price', 'priceMin', 'salePrice', 'minPrice', 'price.min', 'prices.min', 'priceRange.min']));
    // AliExpress "yeni kullanıcı / Dollar Express" fiyatları (%50+ indirim) gerçek alış fiyatı değildir: normal fiyatı al
    const indirim = Number(ilk(x, ['price_discount_pct', 'raw.price_discount'])) || 0;
    const normal = fiyatSayi(ilk(x, ['price_original_min'])) ?? (Number(ilk(x, ['raw.raw.utLogMap.originPriceAmount'])) / 100 || null);
    if (indirim >= 50 && normal) fiyat = normal;
    const para = String(ilk(x, ['currency_code', 'priceCurrency', 'price.currency', 'currency']) || 'USD').toUpperCase().replace('$', 'USD');
    const link = ilk(x, ['product_url', 'url', 'productUrl', 'link', 'detailUrl', 'itemUrl']);
    if (!link) return null;
    const eur = fiyat == null ? null : para === 'EUR' ? fiyat : para === 'USD' ? fiyat * USD_EUR : null;
    return {
      urun_anahtari: anahtar, kaynak: String(ilk(x, ['provider', 'marketplace', 'target']) || 'aliexpress'),
      baslik: String(ilk(x, ['title', 'name', 'productTitle']) || '').slice(0, 300),
      fiyat, para, fiyat_eur: eur == null ? null : Math.round(eur * 100) / 100,
      link: String(link), gorsel: ilk(x, ['image_url', 'image', 'imageUrl', 'mainImage', 'images.0', 'thumbnail']) || null,
      satis: Number(String(ilk(x, ['sold_count', 'orders', 'sold', 'sales', 'tradeCount', 'salesCount']) ?? '').replace(/\D/g, '')) || null,
      puan: fiyatSayi(ilk(x, ['rating', 'averageRating', 'starRating'])),
      sira: Number(ilk(x, ['image_rank', 'matchRank', 'rank'])) || i + 1,
      benzerlik: fiyatSayi(ilk(x, ['similarity_score', 'similarity', 'score'])),
    };
  }).filter(Boolean) as any[];
}

export async function tedarikIsle(taramaId: number, anahtar: string, runId: string): Promise<string> {
  const d = db();
  const bilgi = await calistirmaBilgisi(runId);
  if (bilgi.durum !== 'SUCCEEDED') {
    await d.from('taramalar').update({ durum: 'hata', hata: `Apify durumu: ${bilgi.durum}`, bitti: new Date().toISOString(), maliyet_usd: bilgi.usd ?? 0 }).eq('id', taramaId);
    return 'Tedarik araması başarısız';
  }
  const ham = await veriCek(bilgi.datasetId);
  const gorulen = new Set<string>();
  const satirlar = satirCevir(ham, anahtar).filter((x: any) => { const k = (String(x.link).match(/item\/(\d+)/) || [])[1] || x.link; if (gorulen.has(k)) return false; gorulen.add(k); return true; });
  const { data: uad } = await d.from('urunler').select('ad,problem').eq('anahtar', anahtar).maybeSingle();
  const urunAdi = String(uad?.ad || anahtar);
  // Kelimeyle AliExpress araması (çok satanlar, Almanya fiyatı): görsel aramanın kaçırdıklarını yakalar
  try {
    const { urunAramaKelimeleri } = await import('./ai');
    const { data: rk } = await d.from('reklamlar').select('metin,baslik').eq('urun_anahtari', anahtar).not('metin', 'is', null).limit(3);
    const kw = (await urunAramaKelimeleri({ ad: urunAdi, problem: uad?.problem, metinler: (rk || []).map((x: any) => `${x.baslik || ''} ${x.metin || ''}`) })).en;
    if (kw && process.env.APIFY_TOKEN) {
      const r = await fetch(`${API}/acts/thirdwatch~aliexpress-product-scraper/run-sync-get-dataset-items?token=${encodeURIComponent(process.env.APIFY_TOKEN)}&timeout=70&maxTotalChargeUsd=0.06`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ queries: [kw], maxResults: 12, sortBy: 'orders', country: 'DE' }),
      });
      if (r.ok) {
        const kwHam = await r.json();
        const kwSatir = satirCevir(Array.isArray(kwHam) ? kwHam : [], anahtar).map((x: any, i: number) => ({ ...x, kaynak: 'aliexpress-kelime', sira: 100 + i }));
        const id = (l: string) => (l.match(/item\/(\d+)/) || [])[1] || l;
        const var_ = new Set(satirlar.map((x: any) => id(x.link)));
        satirlar.push(...kwSatir.filter((x: any) => !var_.has(id(x.link))));
      }
    }
  } catch { /* kelime araması opsiyonel */ }
  // Yapay zekâ eşleştirme: aynı işi gören ürünler öne (görünüşü benzeyen ama işlevi farklı ürünler arkaya)
  try {
    const { ayniUrunSec } = await import('./ai');
    const ayni = new Set(await ayniUrunSec(`${urunAdi}${uad?.problem ? ` (${uad.problem})` : ''}`, satirlar.map((x: any) => x.baslik)));
    satirlar.forEach((x: any, i: number) => { x.benzerlik = ayni.has(i) ? 1 : 0; });
    const kw = (x: any) => (x.sira >= 100 ? 1 : 0);
    satirlar.sort((a: any, b: any) => (b.benzerlik - a.benzerlik) || (kw(a) - kw(b)) || (kw(a) ? (b.satis || 0) - (a.satis || 0) : a.sira - b.sira));
    satirlar.forEach((x: any, i: number) => { x.sira = i + 1; });
  } catch { /* eşleştirme opsiyonel */ }
  // "Yeni kullanıcı / 1 $" kampanya fiyatları gerçek alış değildir: eşleşenlerin ortancasının %40'ının altı yok sayılır
  const ef = satirlar.filter((x: any) => x.benzerlik !== 0 && x.fiyat_eur > 0).map((x: any) => x.fiyat_eur).sort((a: number, b: number) => a - b);
  const ort = ef.length ? ef[Math.floor(ef.length / 2)] : 0;
  satirlar.forEach((x: any) => { if (ort && x.fiyat_eur != null && x.fiyat_eur < ort * 0.4) x.fiyat_eur = null; });

  // CJdropshipping (CJ_API_KEY varsa): Almanya deposundaki eşleşmeler en üste, sonra AliExpress
  try {
    const { cjAktif, cjAra } = await import('./cj');
    if (cjAktif()) {
      const { data: uu } = await d.from('urunler').select('ad').eq('anahtar', anahtar).maybeSingle();
      const { ingilizceArama } = await import('./ai');
      const kelime = await ingilizceArama(String(uu?.ad || anahtar)).catch(() => '');
      const cj = await cjAra(anahtar, kelime, 4);
      // CJ sonuçlarını da aynı-ürün kontrolünden geçir; işlevi farklı olanlar arkaya
      try {
        const { ayniUrunSec } = await import('./ai');
        const ayni = new Set(await ayniUrunSec(`${urunAdi}${uad?.problem ? ` (${uad.problem})` : ''}`, cj.map(c => c.baslik)));
        cj.forEach((c, i) => { c.benzerlik = ayni.has(i) ? 1 : 0; });
      } catch { /* opsiyonel */ }
      const deDepo = cj.filter(c => c.kaynak === 'cj-DE' && c.benzerlik !== 0);
      const digerCj = cj.filter(c => !(c.kaynak === 'cj-DE' && c.benzerlik !== 0));
      // Sıra: CJ DE deposu → AliExpress ilk 3 → diğer CJ → kalan AliExpress (Fable ilk 5 içinden en uygun olanı seçer)
      const ali = satirlar.sort((a: any, b: any) => a.sira - b.sira);
      const yeni = [...deDepo, ...ali.slice(0, 3), ...digerCj, ...ali.slice(3)];
      satirlar.splice(0, satirlar.length, ...yeni.map((x: any, i: number) => ({ ...x, sira: i + 1 })));
    }
  } catch { /* CJ opsiyonel; AliExpress sonuçlarıyla devam */ }
  await d.from('tedarikci').delete().eq('urun_anahtari', anahtar);
  if (satirlar.length) await d.from('tedarikci').insert(satirlar);
  // Alış fiyatı önerisi: en benzer ilk 3 sonuçtan en ucuz € fiyatı (kullanıcı değiştirmediyse)
  const ilk3 = satirlar.sort((a, b) => a.sira - b.sira).filter(s => s.benzerlik !== 0).slice(0, 3).map(s => s.fiyat_eur).filter((v): v is number => v != null && v > 0);
  const { data: u } = await d.from('urunler').select('alis_elle').eq('anahtar', anahtar).maybeSingle();
  if (ilk3.length && !u?.alis_elle) await d.from('urunler').update({ alis: Math.min(...ilk3) }).eq('anahtar', anahtar);
  await d.from('taramalar').update({
    durum: 'bitti', bitti: new Date().toISOString(), reklam_sayisi: ham.length, maliyet_usd: Number((bilgi.usd ?? TEDARIK_USD).toFixed(3)),
    ozet: { kelime: 'Tedarikçi', anahtar, sonuc: satirlar.length, ornek_alanlar: ham[0] ? Object.keys(ham[0]).slice(0, 40) : [] },
  }).eq('id', taramaId);
  // Tek tuş akışı: kullanıcı "mağazama ekle" dediyse şimdi devam et
  const { data: oto } = await d.from('urunler').select('otomatik_ekle,otomatik_yayinla').eq('anahtar', anahtar).maybeSingle();
  if (oto?.otomatik_ekle) {
    await d.from('urunler').update({ otomatik_ekle: false }).eq('anahtar', anahtar);
    if (!satirlar.some(s => s.gorsel)) {
      const m = 'AliExpress\'te eşleşen tedarikçi bulunamadı. Tedarikçiyi elle bulup alış fiyatını kâr kutusuna girebilirsin.';
      await d.from('urunler').update({ son_islem: m }).eq('anahtar', anahtar);
      return `Tedarik: ${satirlar.length} sonuç; ${m}`;
    }
    // Araştırma + AI sayfa + görseller + Shopify ayrı çağrıda (kendi 300 sn süresiyle) çalışır
    const mod = oto.otomatik_yayinla == null ? 'onizleme' : oto.otomatik_yayinla !== false ? 'yayinla' : 'taslak';
    await d.from('urunler').update({ son_islem: '🧪 Tedarikçi bulundu. Araştırma (AliExpress sayfası + Amazon.com), Almanca sayfa ve görseller hazırlanıyor (2–4 dk)…' }).eq('anahtar', anahtar);
    try {
      await fetch(`${uygulamaUrl()}/api/ekle?secret=${encodeURIComponent(process.env.CRON_SECRET || '')}&anahtar=${encodeURIComponent(anahtar)}&mod=${mod}`, { method: 'POST', signal: AbortSignal.timeout(4000) });
    } catch { /* yanıtı beklemiyoruz; işlem kendi çağrısında sürer */ }
    return `Tedarik: ${satirlar.length} sonuç; sayfa üretimi başladı`;
  }
  return `Tedarik: ${satirlar.length} sonuç`;
}

// ---------- Kâr hesabı (Almanya, KDV dahil satış fiyatı) ----------
export type KarGirdi = { satis: number; alis: number; kargo: number; cpa: number };
export type KarSonuc = {
  netSatis: number; kdv: number; odeme: number; maliyet: number; kar: number; marj: number; basabasRoas: number | null;
  karar: 'kar' | 'ince' | 'zarar';
};
export const KDV = 0.19;
export const ODEME_ORAN = 0.021, ODEME_SABIT = 0.25; // Shopify Payments, AB kartları (Basic plan)

export function karHesapla(g: KarGirdi): KarSonuc {
  const netSatis = g.satis / (1 + KDV);
  const kdv = g.satis - netSatis;
  const odeme = g.satis * ODEME_ORAN + ODEME_SABIT;
  const maliyet = g.alis + g.kargo;
  const katki = netSatis - odeme - maliyet; // reklam öncesi kalan
  const kar = katki - g.cpa;
  const marj = g.satis > 0 ? kar / g.satis : 0;
  const basabasRoas = katki > 0 ? g.satis / katki : null;
  const karar = kar >= 8 && marj >= 0.15 ? 'kar' : kar > 0 ? 'ince' : 'zarar';
  const r = (n: number) => Math.round(n * 100) / 100;
  return { netSatis: r(netSatis), kdv: r(kdv), odeme: r(odeme), maliyet: r(maliyet), kar: r(kar), marj: Math.round(marj * 1000) / 10, basabasRoas: basabasRoas ? Math.round(basabasRoas * 100) / 100 : null, karar };
}
