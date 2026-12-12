// 🏭 Alibaba avcısı: Alibaba'da çok satılan (soldCount), ucuz (≤10 $), videolu, "vay be" potansiyelli yeni ürünler.
// Problem süzgecinden geçenler radara (asama 'alibaba') girer; tedarikçisi (Alibaba linki) hazır kaydedilir — siparişi acente verir.
// En iyi 5'i için Amazon.de kontrolü başlar. Otomatik ekleme yok (Almanya kanıtı şartı geçerli).
import { db } from './db';

const AKTOR = 'blueskyscraper~alibaba-products-scraper';
const API = 'https://api.apify.com/v2';
export const ALIBABA_KELIMELER = ['2026 new arrival gadget', 'innovative home product 2026', 'creative kitchen tool new', 'new pet product 2026', 'innovative car gadget', 'new cleaning gadget 2026', 'creative baby product', 'new design storage', 'innovative travel product', 'new garden gadget 2026', 'unique gift gadget', 'patented household gadget'];

export async function alibabaAvla(elle = false): Promise<string> {
  const t = process.env.APIFY_TOKEN; if (!t) return 'APIFY_TOKEN eksik.';
  if (!elle && ![3, 6].includes(new Date().getUTCDay())) return 'Alibaba taraması bugün değil (Çar/Cmt).';
  const d = db();
  const { ELE, podMu } = await import('./abd');
  const r = await fetch(`${API}/acts/${AKTOR}/run-sync-get-dataset-items?token=${encodeURIComponent(t)}&timeout=220&maxTotalChargeUsd=0.4`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ keywords: ALIBABA_KELIMELER, maxResultsPerInput: 40, maxPrice: 10, excludeAds: true, maxItems: 500, monitoringStoreName: 'vurus-radari-yeni' }),
    signal: AbortSignal.timeout(240_000),
  }).catch(() => null);
  if (!r?.ok) return `Hata: Alibaba taraması başarısız${r ? ` (${r.status})` : ''}.`;
  const ham: any[] = (await r.json().catch(() => [])).filter((x: any) => x?.type === 'product' && x.productId && x.title);
  const { data: bilinen } = await d.from('urunler').select('anahtar').like('anahtar', 'ab:%');
  const eski = new Set((bilinen || []).map((x: any) => x.anahtar));
  const gor = new Set<string>();
  // YENİ ilanlar: (1) izleme modu sadece önceki taramalarda hiç görülmemiş ilanları döndürür,
  // (2) Alibaba ürün numaraları zamanla artar → numarası en büyük %40 = en yeni eklenenler. Yeni ilanın satışı henüz olmaz;
  // bu yüzden satış şartı yok, video ya da yenilik yeterli. Çok satan eski ilanlar ancak videoluysa ve doymuş değilse kalır.
  const idSayi = (x: any) => Number(String(x.productId).slice(0, 15)) || 0;
  const sirali = [...ham].map(idSayi).sort((a, b) => b - a);
  const yeniEsik = sirali[Math.floor(sirali.length * 0.4)] ?? 0;
  const adaylar = ham.filter(x => {
    const k = `ab:${x.productId}`; if (eski.has(k) || gor.has(k)) return false; gor.add(k);
    const yeni = idSayi(x) >= yeniEsik;
    return !ELE.test(String(x.title)) && !podMu({ ad: x.title }) && (yeni || x.hasVideo || Number(x.soldCount || 0) >= 30) && Number(x.priceMax ?? x.priceMin ?? 99) <= 10;
  }).sort((a, b) => (idSayi(b) - idSayi(a)) + (b.hasVideo ? 1e9 : 0) - (a.hasVideo ? 1e9 : 0)).slice(0, 60);
  if (!adaylar.length) return `Alibaba: ${ham.length} ürün okundu, kriterlere uyan yeni ürün yok.`;
  // Doymuş klasikleri puanlamadan ele (tüy rulosu, su pınarı…)
  const { doymuslariBul } = await import('./yenilik');
  const doymus = await doymuslariBul(adaylar.map(a => String(a.title)));
  const yeniAdaylar = adaylar.filter((_, i) => !doymus.has(i));
  adaylar.length = 0; adaylar.push(...yeniAdaylar);
  if (!adaylar.length) return `Alibaba: ${ham.length} ürün okundu; çok satanların hepsi Almanya'da doymuş klasik ürünler, yeni bir şey yok.`;
  const { problemSuz, problemAlanlari } = await import('./problem');
  const suzulen = await problemSuz(adaylar, a => String(a.title), a => [String(a.category || '')]);
  const { USD_EUR } = await import('./cj');
  let n = 0;
  for (const { aday: a, p: pr } of suzulen) {
    const anahtar = `ab:${a.productId}`;
    const usd = Number(a.priceMax ?? a.priceMin ?? 0) || null;
    const eur = usd ? Math.round(usd * USD_EUR * 100) / 100 : null;
    await d.from('urunler').upsert({
      anahtar, ulke: 'DE', ad: String(a.title).slice(0, 140), ornek_link: a.url, gorsel_url: a.image || a.images?.[0] || null,
      magazalar: [], magaza_sayisi: 0, aktif_reklam: 0, son7: 0, asama: 'alibaba',
      puan: Math.min(95, 45 + Math.round(Math.log10(Math.max(10, Number(a.soldCount || 10))) * 10) + (a.hasVideo ? 5 : 0)),
      puan_detay: { alibaba: { satis: a.soldCount ?? null, usd, moq: a.minOrder ?? null, video: !!a.hasVideo, kategori: a.category || null, yeni: idSayi(a) >= yeniEsik } },
      not_metni: `🏭 Alibaba${idSayi(a) >= yeniEsik ? ' 🆕 yeni ilan' : ''}: ${a.soldText || (a.soldCount ? `${a.soldCount} satış` : 'satış ?')} · ${a.priceText || (usd ? `${usd} $` : '')}${a.minOrderText ? ` · MOQ ${a.minOrderText}` : ''}${a.hasVideo ? ' · 🎬 videolu' : ''}. Siparişi acente verir.`,
      son_islem: '🏭 Alibaba avcısı buldu.', guncellendi: new Date().toISOString(), ...problemAlanlari(pr),
    }, { onConflict: 'anahtar' });
    const { data: td } = await d.from('tedarikci').select('id').eq('urun_anahtari', anahtar).limit(1);
    if (!td?.length) await d.from('tedarikci').insert({ urun_anahtari: anahtar, kaynak: 'alibaba', baslik: `${String(a.title).slice(0, 200)}${a.minOrder ? ` [MOQ ${a.minOrder} – acente siparişi]` : ''}`,
      fiyat: eur, para: 'EUR', fiyat_eur: eur, link: a.url, gorsel: a.image || null, satis: a.soldCount ?? null, puan: a.productRating ?? null, sira: 0, benzerlik: 1 });
    n++;
  }
  const enIyi = [...suzulen].sort((x, y) => (y.p.puan ?? 0) - (x.p.puan ?? 0)).slice(0, 5);
  const { pazarBaslat } = await import('./pazar');
  const { aramaKelimeleri } = await import('./aramaKelime');
  for (const { aday: a } of enIyi) {
    const anahtar = `ab:${a.productId}`;
    const kel = await aramaKelimeleri(anahtar).then(k => k.de).catch(() => '');
    await pazarBaslat(anahtar, kel || String(a.title)).catch(() => null);
  }
  try { const { vayGuncelle } = await import('./vay'); await vayGuncelle(30); } catch { /* */ }
  return `🏭 Alibaba: ${ham.length} ürün okundu, ${doymus.size} doymuş klasik elendi, ${adaylar.length} yeni aday, ${n} problem çözen radara eklendi; en iyi ${enIyi.length} için Amazon.de kontrolü başladı.`;
}
