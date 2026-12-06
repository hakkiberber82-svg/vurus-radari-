// TikTok Reklam Kütüphanesi (AB) – Apify lexis-solutions/tiktok-ads-scraper
// Aktörün çıktı alan adları belgelenmediği için alanlar esnek biçimde aranır.
import { Reklam, alanAdi, handleAl } from './score';

const AKTOR = 'lexis-solutions~tiktok-ads-scraper';
const API = 'https://api.apify.com/v2';

export async function tiktokCalistir(kelime: string, ulke: string, sayfa: number, webhookUrl: string): Promise<{ runId: string }> {
  const t = process.env.APIFY_TOKEN;
  if (!t) throw new Error('APIFY_TOKEN ortam değişkeni eksik.');
  const webhooks = Buffer.from(JSON.stringify([
    { eventTypes: ['ACTOR.RUN.SUCCEEDED', 'ACTOR.RUN.FAILED', 'ACTOR.RUN.TIMED_OUT', 'ACTOR.RUN.ABORTED'], requestUrl: webhookUrl },
  ])).toString('base64');
  const girdi = {
    query: kelime,
    country: ulke,
    adStatus: 'active',
    adType: 'all',
    sortBy: 'last_shown_date,desc',
    maxPages: sayfa,
    quickSearch: false, // açılış sayfası (Shopify linki) için detay gerekiyor
    proxyConfiguration: { useApifyProxy: true },
  };
  const r = await fetch(`${API}/acts/${AKTOR}/runs?token=${encodeURIComponent(t)}&timeout=900&webhooks=${encodeURIComponent(webhooks)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(girdi),
  });
  if (!r.ok) throw new Error(`TikTok taraması başlatılamadı: ${r.status} ${(await r.text()).slice(0, 300)}`);
  const j = await r.json();
  return { runId: j.data.id };
}

// Nesnede (iç içe en fazla 3 seviye) verilen anahtarlardan ilk dolu olanı bulur
function bul(o: any, anahtarlar: string[], derinlik = 0): any {
  if (!o || typeof o !== 'object' || derinlik > 3) return undefined;
  const kucuk = new Map(Object.keys(o).map(k => [k.toLowerCase().replace(/[_\s]/g, ''), k]));
  for (const a of anahtarlar) {
    const k = kucuk.get(a.toLowerCase().replace(/[_\s]/g, ''));
    if (k != null && o[k] != null && o[k] !== '' && typeof o[k] !== 'object') return o[k];
  }
  for (const v of Object.values(o)) {
    const ic = Array.isArray(v) ? v[0] : v;
    if (ic && typeof ic === 'object') { const x = bul(ic, anahtarlar, derinlik + 1); if (x !== undefined) return x; }
  }
  return undefined;
}

function tarihStr(v: any): string | null {
  if (v == null || v === '') return null;
  if (typeof v === 'number' || /^\d{9,13}$/.test(String(v))) {
    const n = Number(v); const ms = n < 1e12 ? n * 1000 : n;
    const d = new Date(ms); return isNaN(+d) ? null : d.toISOString().slice(0, 10);
  }
  const d = new Date(String(v)); return isNaN(+d) ? (String(v).match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? null) : d.toISOString().slice(0, 10);
}

// "10K-100K", "1.2M", 15000 → alt sınır sayısı
export function aralikAlt(v: any): number | null {
  if (v == null) return null;
  if (typeof v === 'number') return v;
  if (typeof v === 'object') return aralikAlt(v.min ?? v.lower ?? v.from ?? v.lowerBound ?? null);
  const m = String(v).replace(/,/g, '').match(/([\d.]+)\s*([KkMmBb])?/);
  if (!m) return null;
  const c = m[2]?.toUpperCase() === 'K' ? 1e3 : m[2]?.toUpperCase() === 'M' ? 1e6 : m[2]?.toUpperCase() === 'B' ? 1e9 : 1;
  return Math.round(parseFloat(m[1]) * c);
}

function linkBul(raw: any): string {
  const aday = bul(raw, ['adLandingUrl', 'landingPageUrl', 'landingUrl', 'landingPage', 'destinationUrl', 'clickUrl', 'link', 'url', 'websiteUrl']);
  const s = typeof aday === 'string' ? aday : Array.isArray(aday) ? String(aday[0] || '') : '';
  if (/^https?:\/\//.test(s) && !/tiktok\.com|tiktokcdn|byteoversea|ibyteimg/.test(s)) return s;
  // metin içinde geçen bir mağaza linki
  const metin = JSON.stringify(raw).match(/https?:\/\/[^"\s\\]+\/products\/[^"\s\\?]+/);
  return metin ? metin[0] : '';
}

export function tiktokNormalize(raw: any, ulke: string): Reklam | null {
  const id = bul(raw, ['adId', 'ad_id', 'id']);
  if (id == null) return null;
  const link = linkBul(raw);
  const video = bul(raw, ['adVideoUrl', 'videoUrl', 'video_url', 'playUrl', 'videoLink']);
  const gorsel = bul(raw, ['adVideoCover', 'coverUrl', 'cover', 'coverImage', 'coverImageUrl', 'imageUrl', 'thumbnail', 'posterUrl']);
  const bas = bul(raw, ['adStartDate', 'firstShownDate', 'first_shown_date', 'adStartDate', 'startDate', 'createTime', 'create_time']);
  const durum = String(bul(raw, ['status', 'adStatus', 'auditStatus']) ?? '').toLowerCase();
  const erisim = aralikAlt(bul(raw, ['uniqueUsersSeen', 'uniqueUsers', 'reachRange', 'reach', 'adImpressions', 'estimatedAudience', 'impression', 'impressions']));
  return {
    id: 'tt_' + String(id),
    ulke,
    pageId: 'tt_' + String(bul(raw, ['advertiserId', 'advertiser_id', 'adv_id', 'businessId', 'bcId']) ?? bul(raw, ['advertiserName', 'advertiser_name', 'businessName']) ?? alanAdi(link) ?? 'bilinmiyor'),
    pageName: String(bul(raw, ['advertiserName', 'advertiser_name', 'businessName', 'displayName', 'username', 'name']) ?? 'TikTok reklamvereni').trim(),
    pageLikes: typeof bul(raw, ['followerCount', 'followers']) === 'number' ? bul(raw, ['followerCount', 'followers']) : null,
    linkUrl: link,
    alanAdi: alanAdi(link),
    handle: handleAl(link),
    baslik: String(bul(raw, ['adText', 'adTitle', 'title']) ?? '').slice(0, 300),
    metin: String(bul(raw, ['caption', 'adText', 'adCaption', 'text', 'description']) ?? '').slice(0, 2000),
    startDate: tarihStr(bas),
    aktif: !/inactive|removed|ended|stopped|reject/.test(durum),
    kopya: 1,
    euErisim: erisim,
    gorsel: typeof gorsel === 'string' ? gorsel : null,
    video: typeof video === 'string' ? video : Array.isArray(video) ? (video[0] || null) : null,
    platform: 'tiktok',
  };
}
