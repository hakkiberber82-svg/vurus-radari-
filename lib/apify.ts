// Apify: Meta Reklam Kütüphanesi taraması (automation-lab/facebook-ads-library)
const AKTOR = 'automation-lab~facebook-ads-library';
const API = 'https://api.apify.com/v2';

function token(): string {
  const t = process.env.APIFY_TOKEN;
  if (!t) throw new Error('APIFY_TOKEN ortam değişkeni eksik.');
  return t;
}

export type TaramaGirdisi = {
  ulke: string;
  dil?: string;
  sayfaIdleri: string[];
  kelimeler: string[];
  magazaBasina: number;
  kelimeBasina: number;
};

const kutuphaneUrl = (ulke: string, pageId: string) =>
  `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=${ulke}&media_type=all&search_type=page&view_all_page_id=${encodeURIComponent(pageId)}`;

// İki ayrı çalıştırma yerine tek çalıştırma: Apify bir çalıştırmada en fazla 20 görev kabul ediyor.
// maxAds görev başına uygulanıyor; mağaza ve kelime için aynı değer kullanılır (küçük olanı).
export function aktorGirdisi(g: TaramaGirdisi) {
  return {
    adsLibraryUrls: g.sayfaIdleri.map(id => kutuphaneUrl(g.ulke, id)),
    searchQueries: g.kelimeler,
    country: g.ulke,
    activeStatus: 'active',
    mediaType: 'all',
    adType: 'all',
    searchType: 'keyword_unordered',
    sortBy: 'recent',
    maxAds: Math.min(g.magazaBasina, g.kelimeBasina),
    includeAdDetails: true, // AB erişimi; fiyatı değiştirmiyor
  };
}

// Çalıştırmayı başlatır; bitince Apify webhook ile bizim /api/apify-webhook adresimizi çağırır.
export async function taramaBaslat(g: TaramaGirdisi, webhookUrl: string): Promise<{ runId: string; datasetId: string }> {
  const webhooks = Buffer.from(JSON.stringify([
    { eventTypes: ['ACTOR.RUN.SUCCEEDED', 'ACTOR.RUN.FAILED', 'ACTOR.RUN.TIMED_OUT', 'ACTOR.RUN.ABORTED'], requestUrl: webhookUrl },
  ])).toString('base64');
  const url = `${API}/acts/${AKTOR}/runs?token=${encodeURIComponent(token())}&timeout=900&webhooks=${encodeURIComponent(webhooks)}`;
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(aktorGirdisi(g)) });
  if (!r.ok) throw new Error(`Apify çalıştırma başlatılamadı: ${r.status} ${(await r.text()).slice(0, 300)}`);
  const j = await r.json();
  return { runId: j.data.id, datasetId: j.data.defaultDatasetId };
}

export async function calistirmaBilgisi(runId: string): Promise<{ durum: string; datasetId: string; usd: number | null }> {
  const r = await fetch(`${API}/actor-runs/${encodeURIComponent(runId)}?token=${encodeURIComponent(token())}`);
  if (!r.ok) throw new Error(`Apify çalıştırma okunamadı: ${r.status}`);
  const j = await r.json();
  return { durum: j.data.status, datasetId: j.data.defaultDatasetId, usd: typeof j.data.usageTotalUsd === 'number' ? j.data.usageTotalUsd : null };
}

export async function veriCek(datasetId: string): Promise<any[]> {
  const hepsi: any[] = [];
  for (let offset = 0; offset < 5000; offset += 1000) {
    const r = await fetch(`${API}/datasets/${encodeURIComponent(datasetId)}/items?clean=true&format=json&limit=1000&offset=${offset}&token=${encodeURIComponent(token())}`);
    if (!r.ok) throw new Error(`Apify verisi okunamadı: ${r.status}`);
    const parca = await r.json();
    hepsi.push(...parca);
    if (parca.length < 1000) break;
  }
  return hepsi;
}
