// TikTok Creative Center "Top Ads": Almanya'da en çok etkileşim alan reklamlar (beğeni, yorum, paylaşım, CTR).
// Meta reklam kütüphanesi beğeni vermiyor; etkileşim sinyali buradan gelir.
import { db, bugunStr } from './db';
import { alanAdi, handleAl } from './score';
import { calistirmaBilgisi, veriCek } from './apify';
import { shopifyMi, sinirli } from './shopify';

const AKTOR = 'azzouzana~tiktok-creative-center-top-ads-scraper';
const API = 'https://api.apify.com/v2';
export const TOP_ADET = 50;
export const TOP_USD_TAHMIN = 0.005 + TOP_ADET * 0.003;

const uygulamaUrl = () => (process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '')).replace(/\/$/, '');
const num = (v: any): number | null => {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return v;
  const s = String(v).trim().toUpperCase().replace(',', '.');
  const m = s.match(/^([\d.]+)\s*([KMB])?/);
  if (!m) return null;
  return Math.round(Number(m[1]) * (m[2] === 'K' ? 1e3 : m[2] === 'M' ? 1e6 : m[2] === 'B' ? 1e9 : 1));
};

// Ücretsiz Apify limitine ve bütçeye uygun: iki günde bir çalışır.
export function bugunTopGunuMu(): boolean {
  return Math.floor(Date.now() / 86_400_000) % 2 === 0;
}

export async function topBaslat(ulke = 'DE', zorla = false): Promise<{ ok: boolean; mesaj: string }> {
  // Almanya'da Creative Center listesi büyük markalar ve alakasız reklamlarla dolu çıktı (Aralık 2026);
  // otomatik tarama varsayılan olarak kapalı. Açmak için Vercel'de TIKTOK_TOP_AKTIF=1.
  if (!zorla && process.env.TIKTOK_TOP_AKTIF !== '1') return { ok: false, mesaj: 'TikTok etkileşim taraması kapalı.' };
  if (!zorla && !bugunTopGunuMu()) return { ok: false, mesaj: 'TikTok etkileşim taraması iki günde bir; bugün değil.' };
  const t = process.env.APIFY_TOKEN;
  if (!t) return { ok: false, mesaj: 'APIFY_TOKEN eksik.' };
  const url = uygulamaUrl();
  const d = db();
  const ay = new Date(); ay.setUTCDate(1); ay.setUTCHours(0, 0, 0, 0);
  const { data: h } = await d.from('taramalar').select('maliyet_usd').gte('basladi', ay.toISOString());
  const harcama = (h || []).reduce((s: number, x: any) => s + Number(x.maliyet_usd || 0), 0);
  const limit = Number(process.env.AYLIK_LIMIT_USD || 10);
  if (harcama + TOP_USD_TAHMIN > limit) return { ok: false, mesaj: `Aylık bütçe doldu (${harcama.toFixed(2)} $).` };
  const { data: tr } = await d.from('taramalar').insert({ ulke, durum: 'basladi', platform: 'ttop', ozet: { kelime: 'TikTok Top Ads' } }).select('id').single();
  if (!tr) return { ok: false, mesaj: 'Tarama kaydı açılamadı.' };
  const webhook = `${url}/api/apify-webhook?secret=${encodeURIComponent(process.env.CRON_SECRET || '')}&tarama=${tr.id}&ulke=${ulke}&tur=ttop`;
  const webhooks = Buffer.from(JSON.stringify([
    { eventTypes: ['ACTOR.RUN.SUCCEEDED', 'ACTOR.RUN.FAILED', 'ACTOR.RUN.TIMED_OUT', 'ACTOR.RUN.ABORTED'], requestUrl: webhook },
  ])).toString('base64');
  const girdi = { countryCode: ulke, period: '30', maxItems: TOP_ADET, extractDetails: true, orderBy: 'like', adFormat: 'All ad types', industry: 'All industries' };
  try {
    const r = await fetch(`${API}/acts/${AKTOR}/runs?token=${encodeURIComponent(t)}&timeout=600&webhooks=${encodeURIComponent(webhooks)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(girdi),
    });
    if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 300)}`);
    const j = await r.json();
    await d.from('taramalar').update({ apify_run_id: j.data.id }).eq('id', tr.id);
    return { ok: true, mesaj: 'TikTok etkileşim taraması başladı (en çok beğenilen 30 reklam).' };
  } catch (e: any) {
    await d.from('taramalar').update({ durum: 'hata', hata: String(e?.message || e).slice(0, 500), bitti: new Date().toISOString() }).eq('id', tr.id);
    return { ok: false, mesaj: String(e?.message || e) };
  }
}

export async function topIsle(taramaId: number, ulke: string, runId: string): Promise<string> {
  const d = db();
  const bugun = bugunStr();
  const bilgi = await calistirmaBilgisi(runId);
  if (bilgi.durum !== 'SUCCEEDED') {
    await d.from('taramalar').update({ durum: 'hata', hata: `Apify durumu: ${bilgi.durum}`, bitti: new Date().toISOString(), maliyet_usd: bilgi.usd ?? 0 }).eq('id', taramaId);
    return 'TikTok Top başarısız';
  }
  const ham = await veriCek(bilgi.datasetId);
  const satirlar = ham.map((x: any) => {
    const link = String(x.landingPageUrl || x.landing_page || x.landingPage || '');
    const temiz = link.replace(/\?.*$/, '');
    const id = String(x.adId || x.id || x.material_id || '');
    if (!id) return null;
    return {
      id, ulke, tarih: bugun, sira: num(x.rank), reklamci: String(x.advertiserName || x.brandName || (link ? alanAdi(link) : '') || '').slice(0, 200),
      baslik: String(x.adTitle || x.title || '').slice(0, 500), link_url: temiz || null,
      alan_adi: link ? alanAdi(link) || null : null, handle: link ? handleAl(link) : null,
      begeni: num(x.likes), yorum: num(x.comments), paylasim: num(x.shares),
      ctr: typeof x.ctr === 'number' ? x.ctr : num(x.ctr), gosterim: num(x.impressions),
      sektor: String(x.industryName || x.industry || '').slice(0, 100), kapak: x.coverUrl || null, video: x.videoUrl720p || x.videoUrl || null,
      hedef: String(x.objectiveKey || x.objective || '').replace('campaign_objective_', ''), detay_url: x.detailUrl || null, shopify: null as boolean | null,
    };
  }).filter(Boolean) as any[];
  // Mağaza mı? Sadece Shopify mağazaları bizim için anlamlı (Amazon linkleri, uygulamalar, büyük markalar değil)
  const alanlar = [...new Set(satirlar.map(s => s.alan_adi).filter(Boolean))] as string[];
  const { data: bilinen } = await d.from('alan_adlari').select('alan_adi,shopify').in('alan_adi', alanlar.length ? alanlar : ['-']);
  const shop = new Map<string, boolean | null>((bilinen || []).map((b: any) => [b.alan_adi, b.shopify]));
  const kontrol = alanlar.filter(a => !shop.has(a));
  const sonuc = await sinirli(kontrol, 8, a => shopifyMi(a));
  if (kontrol.length) await d.from('alan_adlari').upsert(kontrol.map((a, i) => ({ alan_adi: a, shopify: sonuc[i], kontrol: new Date().toISOString() })));
  kontrol.forEach((a, i) => shop.set(a, sonuc[i]));
  for (const s of satirlar) s.shopify = s.alan_adi ? shop.get(s.alan_adi) ?? null : false;
  if (satirlar.length) {
    const { error } = await d.from('tiktok_top').upsert(satirlar, { onConflict: 'id' });
    if (error) throw new Error('tiktok_top: ' + error.message);
  }
  // Radar ürünleriyle eşleştir: aynı mağaza + aynı ürün sayfası → ürüne etkileşim yaz
  let eslesen = 0;
  for (const s of satirlar.filter(s => s.alan_adi && s.handle)) {
    const { data: rk } = await d.from('reklamlar').select('urun_anahtari').eq('alan_adi', s.alan_adi).eq('handle', s.handle).not('urun_anahtari', 'is', null).limit(1);
    const anahtar = rk?.[0]?.urun_anahtari;
    if (!anahtar) continue;
    await d.from('urunler').update({ tt_begeni: s.begeni, tt_ctr: s.ctr }).eq('anahtar', anahtar);
    await d.from('tiktok_top').update({ urun_anahtari: anahtar }).eq('id', s.id);
    eslesen++;
  }
  const ozet = { kelime: 'TikTok Top Ads', reklam: ham.length, eslesen, shopify: satirlar.filter(s => s.shopify).length, ornek_alanlar: ham[0] ? Object.keys(ham[0]).slice(0, 40) : [] };
  await d.from('taramalar').update({ durum: 'bitti', bitti: new Date().toISOString(), reklam_sayisi: ham.length, maliyet_usd: Number((bilgi.usd ?? TOP_USD_TAHMIN).toFixed(3)), ozet }).eq('id', taramaId);
  return `TikTok Top: ${ham.length} reklam, ${eslesen} Radar ürünüyle eşleşti`;
}
