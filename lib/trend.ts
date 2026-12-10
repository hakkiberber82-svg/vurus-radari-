// 📈 Google Trends Almanya doğrulaması: ürünün Almanca arama ilgisi son 4 ayda yükseliyor mu, düşüyor mu?
// Düşen ürünler "Haftanın vuruşları" ve otomatik eklemeden çıkar; yükselenler öne geçer.
import { db } from './db';

const API = 'https://api.apify.com/v2';
const AKTOR = 'automationnation~google-trends-scraper';
const GUN = 86_400_000;
export type Trend = { yon: 'rising' | 'falling' | 'stable' | 'no data'; degisim: number | null; ort: number | null; kelime: string; tarih: string };

export async function trendGuncelle(limit = 25): Promise<string> {
  const t = process.env.APIFY_TOKEN;
  if (!t) return 'Trend: APIFY_TOKEN yok.';
  const d = db();
  const sinir = new Date(Date.now() - 21 * GUN).toISOString();
  const { data } = await d.from('urunler').select('anahtar,ad,problem_puan,problem_analiz,puan_detay,kural_disi').gte('guncellendi', sinir).order('guncellendi', { ascending: false }).limit(400);
  const { podMu, ELE } = await import('./abd');
  const aday = (data || []).filter((u: any) => !u.kural_disi && !podMu(u) && !ELE.test(String(u.ad || '')) && (u.problem_puan ?? 0) >= 50
    && (!u.puan_detay?.trend || Date.now() - Date.parse(u.puan_detay.trend.tarih) > 14 * GUN)).slice(0, limit);
  if (!aday.length) return 'Trend: kontrol edilecek ürün yok.';
  // 1) Almanların Google'da yazacağı kısa arama terimi
  const { claudeJson } = await import('./ai');
  const liste = aday.map((u: any, i: number) => `${i}. ${u.problem_analiz?.urun_adi_de || u.problem_analiz?.urun_adi || u.ad}`).join('\n');
  let kelimeler: string[] = [];
  try {
    const r = await claudeJson<{ k: { i: number; kelime: string }[] }>(
      'Almanya pazarını bilen bir SEO uzmanısın.',
      `Her ürün için Almanların Google'da bu ürünü ararken en sık yazacağı KISA Almanca arama terimini ver (1–3 kelime, marka yok, genel ürün adı; örn. "Leckmatte Hund", "Trinkbrunnen Katze", "Regencape Elektromobil").\n${liste}`,
      { type: 'object', properties: { k: { type: 'array', items: { type: 'object', properties: { i: { type: 'integer' }, kelime: { type: 'string' } }, required: ['i', 'kelime'] } } }, required: ['k'] },
      1500, process.env.ANTHROPIC_HIZLI_MODEL || 'claude-haiku-5-5',
    );
    kelimeler = aday.map((_: any, i: number) => String(r.k.find(x => x.i === i)?.kelime || '').trim());
  } catch { return 'Trend: arama terimleri üretilemedi.'; }
  const terimler = [...new Set(kelimeler.filter(Boolean))];
  if (!terimler.length) return 'Trend: terim yok.';
  // 2) Google Trends (DE, son 120 gün) — senkron çalıştır
  const bit = new Date(), bas = new Date(Date.now() - 120 * GUN);
  const f = (x: Date) => x.toISOString().slice(0, 10);
  let satirlar: any[] = [];
  try {
    const r = await fetch(`${API}/acts/${AKTOR}/run-sync-get-dataset-items?token=${encodeURIComponent(t)}&timeout=240&maxTotalChargeUsd=${(0.01 + terimler.length * 0.0015).toFixed(3)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(260_000),
      body: JSON.stringify({ searchTerms: terimler, geo: 'DE', customTimeRange: `${f(bas)} ${f(bit)}`, includeInterestByRegion: false, includeCities: false, includeRelatedQueries: false, includeRelatedTopics: false, language: 'de', timezoneOffset: -60 }),
    });
    if (!r.ok) return `Trend: Apify ${r.status}`;
    satirlar = await r.json();
  } catch (e: any) { return 'Trend: ' + String(e?.message || e).slice(0, 120); }
  const harita = new Map<string, any>(satirlar.filter((s: any) => s?.searchTerm).map((s: any) => [String(s.searchTerm).toLowerCase(), s]));
  let n = 0;
  for (let i = 0; i < aday.length; i++) {
    const u: any = aday[i];
    const k = kelimeler[i];
    const s = k ? harita.get(k.toLowerCase()) : null;
    if (!k) continue;
    const trend: Trend = {
      yon: s?.hasData === false || !s ? 'no data' : (['rising', 'falling', 'stable'].includes(s.trendDirection) ? s.trendDirection : 'stable'),
      degisim: typeof s?.changePercent === 'number' ? Math.round(s.changePercent) : null,
      ort: typeof s?.averageInterest === 'number' ? Math.round(s.averageInterest) : null,
      kelime: k, tarih: new Date().toISOString(),
    };
    await d.from('urunler').update({ puan_detay: { ...(u.puan_detay || {}), trend } }).eq('anahtar', u.anahtar);
    n++;
  }
  await d.from('taramalar').insert({ ulke: 'DE', durum: 'bitti', platform: 'trend', basladi: new Date().toISOString(), bitti: new Date().toISOString(), maliyet_usd: Number((terimler.length * 0.0009).toFixed(3)), ozet: { terim: terimler.length } }).then(() => null, () => null);
  return `Trend: ${n} ürünün Google Trends (DE) yönü güncellendi.`;
}

export function trendEtiketi(tr?: Trend | null): string | null {
  if (!tr) return null;
  if (tr.yon === 'rising') return `📈 Google'da yükseliyor${tr.degisim != null ? ` (+%${tr.degisim})` : ''} · "${tr.kelime}"`;
  if (tr.yon === 'falling') return `📉 Google'da düşüyor${tr.degisim != null ? ` (%${tr.degisim})` : ''} · "${tr.kelime}"`;
  if (tr.yon === 'stable') return `➖ Google'da sabit · "${tr.kelime}"`;
  return `· Google'da arama yok/az · "${tr.kelime}"`;
}
