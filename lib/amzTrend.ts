// 📈 Amazon ABD "Movers & Shakers": son 24 saatte satış sırası en çok yükselen ürünler (problem çözen kategoriler).
// Almanya'ya henüz gelmemiş, talebi yeni patlayan ürünleri yakalamak için. Akış: amzBaslat (haftada 2) → Apify → webhook tur=amz → amzIsle → problem süzgeci → zincirBaslat (DE analizi)
import { db } from './db';
import { calistirmaBilgisi, veriCek } from './apify';
import { BUTCE } from './config';
import { ELE, type AbdBilgi } from './abd';

const AKTOR = 'santamaria-automations~amazon-bestsellers-scraper';
const API = 'https://api.apify.com/v2';
const GUN = 86_400_000;
const uygulamaUrl = () => (process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '')).replace(/\/$/, '');
// Amazon.com browse-node kimlikleri (URL ile Movers listesi boş dönüyordu): Home & Kitchen, Kitchen & Dining, Pet, Automotive, Baby, Tools, Sports, Patio/Garden, Office, Arts & Crafts
const LISTELER = ['1055398', '284507', '2619533011', '15684181', '165796011', '228013', '3375251', '2972638011', '1064954', '2617941011'];
const KAT_BASINA = 50;

export async function amzBaslat(elle = false): Promise<{ ok: boolean; mesaj: string }> {
  const t = process.env.APIFY_TOKEN;
  const url = uygulamaUrl();
  if (!t || !url) return { ok: false, mesaj: 'APIFY_TOKEN veya APP_URL eksik.' };
  const d = db();
  const sinir = new Date(Date.now() - (elle ? 0.5 / 24 : 2.5) * GUN).toISOString();
  const { data: son } = await d.from('taramalar').select('id').eq('platform', 'amz').neq('durum', 'hata').gte('basladi', sinir).limit(1);
  if (son?.length) return { ok: false, mesaj: elle ? 'Son 30 dakikada zaten bir Amazon trend taraması yapıldı.' : 'Amazon trend taraması yakın zamanda yapıldı.' };
  const tahmin = 0.01 + LISTELER.length * KAT_BASINA * 0.0009 + 8 * 0.07;
  const ay = new Date(); ay.setUTCDate(1); ay.setUTCHours(0, 0, 0, 0);
  const { data: h } = await d.from('taramalar').select('maliyet_usd').gte('basladi', ay.toISOString());
  const harcama = (h || []).reduce((s: number, x: any) => s + Number(x.maliyet_usd || 0), 0);
  if (harcama + tahmin > BUTCE.aylikLimitUsd) return { ok: false, mesaj: `Aylık bütçe doldu (${harcama.toFixed(2)} $ / ${BUTCE.aylikLimitUsd} $).` };
  const { data: tr, error } = await d.from('taramalar').insert({ ulke: 'US', durum: 'basladi', platform: 'amz', ozet: { listeler: LISTELER } }).select('id').single();
  if (error || !tr) return { ok: false, mesaj: `Kayıt açılamadı: ${error?.message}` };
  const webhook = `${url}/api/apify-webhook?secret=${encodeURIComponent(process.env.CRON_SECRET || '')}&tarama=${tr.id}&ulke=US&tur=amz`;
  const webhooks = Buffer.from(JSON.stringify([{ eventTypes: ['ACTOR.RUN.SUCCEEDED', 'ACTOR.RUN.FAILED', 'ACTOR.RUN.TIMED_OUT', 'ACTOR.RUN.ABORTED'], requestUrl: webhook }])).toString('base64');
  try {
    const r = await fetch(`${API}/acts/${AKTOR}/runs?token=${encodeURIComponent(t)}&timeout=600&maxTotalChargeUsd=${(0.05 + LISTELER.length * KAT_BASINA * 0.0012).toFixed(2)}&webhooks=${encodeURIComponent(webhooks)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ browseNodeIds: LISTELER, country: 'US', movers: true, maxResultsPerCategory: KAT_BASINA, language: 'en' }),
    });
    if (!r.ok) throw new Error(`Apify ${r.status}: ${(await r.text()).slice(0, 300)}`);
    const j = await r.json();
    await d.from('taramalar').update({ apify_run_id: j.data.id }).eq('id', tr.id);
    return { ok: true, mesaj: `📈 Amazon ABD trend taraması başladı (${LISTELER.length} kategori). 10–20 dakikada adaylar Almanya analizine girer.` };
  } catch (e: any) {
    await d.from('taramalar').update({ durum: 'hata', hata: String(e?.message || e).slice(0, 500), bitti: new Date().toISOString() }).eq('id', tr.id);
    return { ok: false, mesaj: String(e?.message || e) };
  }
}

// Puan: sıra (ilk 20 = en hızlı yükselen) + fiyat bandı + az yorum (yeni ürün, doymamış)
export function amzAdaylari(ham: any[]) {
  return ham.filter(r => r?.asin && r.title && !ELE.test(String(r.title)) && !ELE.test((r.categoryBreadCrumbs || []).join(' ')))
    .map(r => {
      const fiyat = Number(r.price?.value) || 0, yorum = Number(r.reviewsCount) || 0, sira = Number(r.position) || 100;
      const puan = Math.round(Math.max(0, 40 - sira * 0.4) + (fiyat >= 15 && fiyat <= 60 ? 30 : fiyat > 10 && fiyat <= 90 ? 15 : 0) + (yorum < 300 ? 30 : yorum < 2000 ? 18 : yorum < 10000 ? 8 : 0));
      return { r, puan, fiyat, yorum, sira };
    }).filter(a => a.fiyat >= 10).sort((a, b) => b.puan - a.puan);
}

export async function amzIsle(taramaId: number, runId: string): Promise<string> {
  const d = db();
  await d.from('taramalar').update({ durum: 'isleniyor' }).eq('id', taramaId);
  const bilgi = await calistirmaBilgisi(runId);
  const ham = bilgi.datasetId ? await veriCek(bilgi.datasetId).catch(() => [] as any[]) : [];
  if (bilgi.durum !== 'SUCCEEDED' && ham.length < 10) {
    await d.from('taramalar').update({ durum: 'hata', hata: `Apify durumu: ${bilgi.durum}`, bitti: new Date().toISOString(), maliyet_usd: bilgi.usd ?? 0 }).eq('id', taramaId);
    return `Amazon trend taraması başarısız: ${bilgi.durum}`;
  }
  const adaylar = amzAdaylari(ham);
  const anahtarlar = adaylar.map(a => `amz:${a.r.asin}`);
  const { data: varolan } = await d.from('urunler').select('anahtar,guncellendi').in('anahtar', anahtarlar.length ? anahtarlar : ['-']);
  const yakin = new Set((varolan || []).filter((x: any) => Date.now() - Date.parse(x.guncellendi) < 30 * GUN).map((x: any) => x.anahtar));
  const { problemSuz, problemAlanlari } = await import('./problem');
  const suzulen = await problemSuz(adaylar.filter(a => !yakin.has(`amz:${a.r.asin}`)).slice(0, 60), a => String(a.r.title), a => [(a.r.categoryBreadCrumbs || []).join(' > ') || String(a.r.categoryName || '')]);
  const problemMap = new Map(suzulen.map(x => [x.aday, x.p]));
  const secilen = suzulen.map(x => x.aday).sort((a, b) => (b.puan + problemMap.get(b)!.puan) - (a.puan + problemMap.get(a)!.puan)).slice(0, 18);
  const { zincirBaslat } = await import('./abd');
  const sonuclar: string[] = [];
  let sira = 0;
  for (const a of secilen) {
    const r = a.r;
    const anahtar = `amz:${r.asin}`;
    const ad = String(r.title).replace(/\s+/g, ' ').slice(0, 140);
    const abd: AbdBilgi = {
      kaynak: 'amazon', reklam: 0, aktif: 0, magaza: 1, enUzunGun: 0, ilk: null, link: r.url || `https://www.amazon.com/dp/${r.asin}`, fiyatUsd: a.fiyat || null, durum: 'analiz',
      kategori: (r.categoryBreadCrumbs || []).slice(-1)[0] || r.categoryName || null,
    };
    await d.from('urunler').upsert({
      anahtar, ulke: 'DE', ad, ornek_link: abd.link, gorsel_url: r.thumbnailImage || null,
      magazalar: [r.brand].filter(Boolean), magaza_sayisi: 1, aktif_reklam: 0, son7: 0, ilk_reklam: null,
      puan: a.puan, puan_detay: { abd }, asama: 'abd', not_metni: `📈 Amazon ABD Movers & Shakers: kategoride ${a.sira}. sıraya fırladı · ${a.yorum} yorum · ${a.fiyat} $.`,
      son_islem: '🛒 Kontrol sırasında…', guncellendi: new Date().toISOString(),
      ...problemAlanlari(problemMap.get(a)!),
    }, { onConflict: 'anahtar' });
    if (sira++ < 8) { const b = await zincirBaslat(anahtar); sonuclar.push(`${ad.slice(0, 50)}${b.ok ? '' : ' (kontrol başlamadı)'}`); }
    else await d.from('urunler').update({ puan_detay: { abd: { ...abd, durum: 'aday' } }, son_islem: '⏸ Aday: henüz kontrol edilmedi.' }).eq('anahtar', anahtar);
  }
  const maliyet = bilgi.usd ?? 0.01 + ham.length * 0.0009;
  await d.from('taramalar').update({ durum: 'bitti', bitti: new Date().toISOString(), reklam_sayisi: ham.length, maliyet_usd: Number(maliyet.toFixed(3)), ozet: { urun: ham.length, aday: adaylar.length, problem_gecen: suzulen.length, secilen: sonuclar } }).eq('id', taramaId);
  // Yeni adaylara "vay be" puanı
  try { const { vayGuncelle } = await import('./vay'); await vayGuncelle(30); } catch { /* opsiyonel */ }
  return `Amazon trend: ${ham.length} ürün, ${adaylar.length} aday, ${suzulen.length} problem çözen; Almanya analizine giden: ${sonuclar.join(' · ') || 'yok'}`;
}
