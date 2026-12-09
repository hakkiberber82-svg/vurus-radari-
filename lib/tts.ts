// TikTok Shop ABD → Almanya: ABD TikTok Shop'ta son 30 günde en hızlı büyüyen ürünler (kadın odaklı kategoriler),
// Almanya'da reklam analizi + Amazon.de fiyat kontrolünden geçer. ABD akışıyla aynı kartlar ("🇺🇸→🇩🇪 Fırsatlar").
// Akış: ttsBaslat (haftalık, çarşamba cron) → Apify → webhook tur=tts → ttsIsle → analizBaslat(DE, {abd}) → abdKarar → pazar
import { db } from './db';
import { calistirmaBilgisi, veriCek } from './apify';
import { BUTCE } from './config';
import { ELE, type AbdBilgi } from './abd';

const AKTOR = 'lergassy~tiktok-shop-top-products-scraper';
const API = 'https://api.apify.com/v2';
const GUN = 86_400_000;
const uygulamaUrl = () => (process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '')).replace(/\/$/, '');
// Problem çözen ürünlerin çıktığı kategoriler (kadın odaklı: güzellik cihazları, ev, mutfak, evcil hayvan).
// Giyim/iç çamaşırı bilinçli olarak yok: sıradan ve doymuş. TTS_KATEGORILER ile değiştirilebilir.
const KATEGORILER = ['Beauty & Personal Care', 'Home Supplies', 'Kitchenware', 'Household Appliances', 'Pet Supplies', 'Tools & Hardware'];
const KATEGORI_BASINA = 25;

export async function ttsBaslat(elle = false): Promise<{ ok: boolean; mesaj: string }> {
  const t = process.env.APIFY_TOKEN;
  const url = uygulamaUrl();
  if (!t || !url) return { ok: false, mesaj: 'APIFY_TOKEN veya APP_URL eksik.' };
  const d = db();
  const sinir = new Date(Date.now() - (elle ? 0.5 / 24 : 6) * GUN).toISOString();
  const { data: son } = await d.from('taramalar').select('id').eq('platform', 'tts').neq('durum', 'hata').gte('basladi', sinir).limit(1);
  if (son?.length) return { ok: false, mesaj: elle ? 'Son 30 dakikada zaten bir TikTok Shop taraması yapıldı.' : 'TikTok Shop taraması bu hafta yapıldı.' };
  const kategoriler = (process.env.TTS_KATEGORILER || '').split(',').map(s => s.trim()).filter(Boolean);
  const liste = kategoriler.length ? kategoriler : KATEGORILER;
  const tahmin = 0.03 + liste.length * KATEGORI_BASINA * 0.0027 + Number(process.env.TTS_ADAY || 5) * 0.07;
  const ay = new Date(); ay.setUTCDate(1); ay.setUTCHours(0, 0, 0, 0);
  const { data: h } = await d.from('taramalar').select('maliyet_usd').gte('basladi', ay.toISOString());
  const harcama = (h || []).reduce((s: number, x: any) => s + Number(x.maliyet_usd || 0), 0);
  if (harcama + tahmin > BUTCE.aylikLimitUsd) return { ok: false, mesaj: `Aylık bütçe doldu (${harcama.toFixed(2)} $ / ${BUTCE.aylikLimitUsd} $).` };
  const { data: tr, error } = await d.from('taramalar').insert({ ulke: 'US', durum: 'basladi', platform: 'tts', ozet: { kategoriler: liste } }).select('id').single();
  if (error || !tr) return { ok: false, mesaj: `Kayıt açılamadı: ${error?.message}` };
  const webhook = `${url}/api/apify-webhook?secret=${encodeURIComponent(process.env.CRON_SECRET || '')}&tarama=${tr.id}&ulke=US&tur=tts`;
  const webhooks = Buffer.from(JSON.stringify([{ eventTypes: ['ACTOR.RUN.SUCCEEDED', 'ACTOR.RUN.FAILED', 'ACTOR.RUN.TIMED_OUT', 'ACTOR.RUN.ABORTED'], requestUrl: webhook }])).toString('base64');
  try {
    const r = await fetch(`${API}/acts/${AKTOR}/runs?token=${encodeURIComponent(t)}&timeout=600&maxTotalChargeUsd=${(0.05 + liste.length * KATEGORI_BASINA * 0.0035).toFixed(2)}&webhooks=${encodeURIComponent(webhooks)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      // "Viral olmaya giden": son 30 günde gelir büyümesine göre sıralı, ama en az 20.000 $ satış yapmış olsun
      body: JSON.stringify({ categories: liste, country: 'US', period: 'last30Day', sortBy: 'revenueGrowth', maxResultsPerSource: KATEGORI_BASINA, minRevenue: Number(process.env.TTS_MIN_GELIR || 20000), minPrice: 12, productPageFields: true }),
    });
    if (!r.ok) throw new Error(`Apify ${r.status}: ${(await r.text()).slice(0, 300)}`);
    const j = await r.json();
    await d.from('taramalar').update({ apify_run_id: j.data.id }).eq('id', tr.id);
    return { ok: true, mesaj: `🇺🇸 TikTok Shop ABD taraması başladı (${liste.length} kategori). 10–20 dakikada adaylar Almanya analizine girer.` };
  } catch (e: any) {
    await d.from('taramalar').update({ durum: 'hata', hata: String(e?.message || e).slice(0, 500), bitti: new Date().toISOString() }).eq('id', tr.id);
    return { ok: false, mesaj: String(e?.message || e) };
  }
}

// Saf hesap: en güçlü TikTok Shop adayları (büyüme + satış, kozmetik/takviye hariç)
export function ttsAdaylari(ham: any[]) {
  return ham.filter(r => r?.type === 'product' && r.title && r.productId && !ELE.test(String(r.title)) && !ELE.test((r.categoryNames || []).join(' ')))
    .map(r => {
      const buyume = Number(r.revenueGrowthPercent) || 0, satis = Number(r.unitsSold) || 0;
      // Puan: büyüme 45 (+%300'de tavan), satış hacmi 35 (log), fiyat bandı 20 (15–60 $ ideal dropshipping)
      const fiyat = Number(r.avgSellingPrice || r.price) || 0;
      const puan = Math.round(Math.min(45, Math.max(0, buyume) / 300 * 45) + Math.min(35, Math.log10(Math.max(1, satis)) * 8) + (fiyat >= 15 && fiyat <= 60 ? 20 : fiyat > 10 ? 10 : 0));
      return { r, puan, buyume, satis, fiyat };
    }).sort((a, b) => b.puan - a.puan);
}

export async function ttsIsle(taramaId: number, runId: string): Promise<string> {
  const d = db();
  await d.from('taramalar').update({ durum: 'isleniyor' }).eq('id', taramaId);
  const bilgi = await calistirmaBilgisi(runId);
  const ham = bilgi.datasetId ? await veriCek(bilgi.datasetId).catch(() => [] as any[]) : [];
  if (bilgi.durum !== 'SUCCEEDED' && ham.length < 10) {
    await d.from('taramalar').update({ durum: 'hata', hata: `Apify durumu: ${bilgi.durum}`, bitti: new Date().toISOString(), maliyet_usd: bilgi.usd ?? 0 }).eq('id', taramaId);
    return `TikTok Shop taraması başarısız: ${bilgi.durum}`;
  }
  const adaylar = ttsAdaylari(ham);
  const anahtarlar = adaylar.map(a => `tt:${a.r.productId}`);
  const { data: varolan } = await d.from('urunler').select('anahtar,guncellendi').in('anahtar', anahtarlar.length ? anahtarlar : ['-']);
  const yakin = new Set((varolan || []).filter((x: any) => Date.now() - Date.parse(x.guncellendi) < 60 * GUN).map((x: any) => x.anahtar));
  // Sadece gerçek bir derdi çözen ürünler Almanya analizine gider (sıradan ürünler, giyim vb. elenir)
  const { problemSuz, problemAlanlari } = await import('./problem');
  const suzulen = await problemSuz(adaylar.filter(a => !yakin.has(`tt:${a.r.productId}`)).slice(0, 40), a => String(a.r.title), a => [(a.r.categoryNames || []).join(' > ')]);
  const problemMap = new Map(suzulen.map(x => [x.aday, x.p]));
  const secilen = suzulen.map(x => x.aday).sort((a, b) => (b.puan + problemMap.get(b)!.puan) - (a.puan + problemMap.get(a)!.puan)).slice(0, Number(process.env.TTS_ADAY || 5));
  const { analizBaslat } = await import('./analiz');
  const sonuclar: string[] = [];
  for (const a of secilen) {
    const r = a.r;
    const anahtar = `tt:${r.productId}`;
    const ad = String(r.title).replace(/\s+/g, ' ').slice(0, 140);
    const gun = r.launchDate ? Math.round((Date.now() - Date.parse(r.launchDate)) / GUN) : 0;
    const abd: AbdBilgi = {
      kaynak: 'tiktok', reklam: 0, aktif: 0, magaza: 1, enUzunGun: gun, ilk: r.launchDate || null, link: r.url, fiyatUsd: a.fiyat || null, durum: 'analiz',
      satis30: a.satis || null, gelir30: Number(r.revenue) || null, buyume: Number.isFinite(a.buyume) ? Math.round(a.buyume) : null, kategori: (r.categoryNames || []).slice(-1)[0] || r.category || null,
    };
    await d.from('urunler').upsert({
      anahtar, ulke: 'DE', ad, ornek_link: r.url, gorsel_url: r.imageUrl || (r.imageUrls || [])[0] || null,
      magazalar: [r.shopName].filter(Boolean), magaza_sayisi: 1, aktif_reklam: 0, son7: 0, ilk_reklam: r.launchDate || null,
      puan: a.puan, puan_detay: { abd }, asama: 'abd', not_metni: `🇺🇸 TikTok Shop: 30 günde ${a.satis} satış, büyüme %${Math.round(a.buyume)}.`,
      son_islem: "🇩🇪 Almanya'da reklam analizi yapılıyor…", guncellendi: new Date().toISOString(),
      ...problemAlanlari(problemMap.get(a)!),
    }, { onConflict: 'anahtar' });
    const b = await analizBaslat(ad, 'DE', { abd: anahtar, kelimeBasina: 30, maksKelime: 2 });
    if (!b.ok) await d.from('urunler').update({ puan_detay: { abd: { ...abd, durum: 'hata' } }, son_islem: `Almanya analizi başlamadı: ${b.mesaj}`.slice(0, 300) }).eq('anahtar', anahtar);
    sonuclar.push(`${ad.slice(0, 50)}${b.ok ? '' : ' (analiz başlamadı)'}`);
  }
  const maliyet = bilgi.usd ?? 0.03 + ham.length * 0.0027;
  await d.from('taramalar').update({ durum: 'bitti', bitti: new Date().toISOString(), reklam_sayisi: ham.length, maliyet_usd: Number(maliyet.toFixed(3)), ozet: { urun: ham.length, aday: adaylar.length, problem_gecen: suzulen.length, secilen: sonuclar } }).eq('id', taramaId);
  return `TikTok Shop: ${ham.length} ürün, ${adaylar.length} aday, ${suzulen.length} problem çözen; Almanya analizine giden: ${sonuclar.join(' · ') || 'yok'}`;
}
