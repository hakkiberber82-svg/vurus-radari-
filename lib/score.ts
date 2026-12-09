// Vuruş Radarı – saf hesap mantığı (veritabanı ve ağ kullanmaz, test edilebilir)
import { BUYUK_ALAN_ADLARI, ESIK, KURAL_DISI, MAKS_SAYFA_BEGENI } from './config';

export type Reklam = {
  id: string;
  ulke: string;
  pageId: string;
  pageName: string;
  pageLikes: number | null;
  linkUrl: string;
  alanAdi: string;
  handle: string | null;
  baslik: string;
  metin: string;
  startDate: string | null; // YYYY-MM-DD
  aktif: boolean;
  kopya: number;
  euErisim: number | null;
  gorsel: string | null;
  video: string | null;
  platform: 'meta' | 'tiktok';
};

export type UrunDetay = { baslik?: string | null; skuKok?: string | null; fiyat?: number | null; eskiFiyat?: number | null; eklendi?: string | null; gorsel?: string | null };

export type Onceki = { aktif_reklam: number; toplam_erisim: number | null; tarih: string } | null;

export type Asama = 'isiniyor' | 'peron' | 'kalkti' | 'izleniyor';

export type UrunSonuc = {
  anahtar: string;
  ad: string;
  ornekLink: string;
  gorsel: string | null;
  video: string | null;
  magazalar: string[];
  aktifReklam: number;
  son7: number;
  ilkReklam: string | null;
  yasGun: number | null;
  toplamErisim: number | null;
  erisimArtisYuzde: number | null;
  reklamArtis: number | null;
  puan: number;
  detay: { dayaniklilik: number; cogalma: number; erisim: number; yayilma: number };
  asama: Asama;
  kuralDisi: string | null;
  reklamIdleri: string[];
  platformlar: { meta: number; tiktok: number };
};

const sayi = (v: unknown): number | null => {
  if (typeof v === 'number' && isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() && isFinite(Number(v))) return Number(v);
  return null;
};

export function alanAdi(url: string): string {
  try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; }
}

export function handleAl(url: string): string | null {
  const m = /\/(products|funnel)\/([^/?#]+)/i.exec(url || '');
  if (!m) return null;
  try { return decodeURIComponent(m[2]).toLowerCase().slice(0, 120); } catch { return m[2].toLowerCase().slice(0, 120); }
}

export function funnelMi(url: string): boolean { return /\/funnel\//i.test(url || ''); }

function euErisimBul(d: any): number | null {
  if (!d || typeof d !== 'object') return null;
  for (const k of ['euTotalReach', 'eu_total_reach', 'totalReach', 'euReach']) {
    const v = sayi(d[k]); if (v != null) return v;
  }
  if (d.reach && typeof d.reach === 'object') return euErisimBul(d.reach);
  return null;
}

// Apify automation-lab/facebook-ads-library çıktısını ortak biçime çevirir
export function normalize(raw: any, ulke: string): Reklam | null {
  if (!raw || !raw.adArchiveId) return null;
  const link = String(raw.linkUrl || '');
  const arr = (v: unknown) => (Array.isArray(v) ? v.filter(x => typeof x === 'string') : []) as string[];
  return {
    id: String(raw.adArchiveId),
    ulke,
    pageId: String(raw.pageId || ''),
    pageName: String(raw.pageName || '').trim(),
    pageLikes: sayi(raw.pageLikeCount),
    linkUrl: link,
    alanAdi: alanAdi(link),
    handle: handleAl(link),
    baslik: String(raw.title || raw.linkDescription || '').slice(0, 300),
    metin: String(raw.bodyText || '').slice(0, 2000),
    startDate: typeof raw.startDate === 'string' ? raw.startDate.slice(0, 10) : null,
    aktif: raw.isActive !== false,
    kopya: sayi(raw.collationCount) || 1,
    euErisim: euErisimBul(raw.adDetails) ?? sayi(raw.reachEstimate),
    gorsel: arr(raw.imageUrls)[0] || arr(raw.videoPreviewUrls)[0] || null,
    video: arr(raw.videoUrls)[0] || null,
    platform: 'meta',
  };
}

export function buyukMarkaMi(r: Pick<Reklam, 'pageLikes' | 'alanAdi'>): boolean {
  if ((r.pageLikes || 0) > MAKS_SAYFA_BEGENI) return true;
  return BUYUK_ALAN_ADLARI.some(d => r.alanAdi.includes(d));
}

const kacis = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const KURAL_REGEX = KURAL_DISI.map(k => ({ etiket: k.etiket, re: new RegExp('(^|[^a-zäöüß])(' + k.kelimeler.map(w => kacis(w.trim())).join('|') + ')', 'i') }));
export function kuralDisi(metin: string): string | null {
  const t = metin.toLowerCase();
  for (const k of KURAL_REGEX) if (k.re.test(t)) return k.etiket;
  return null;
}

export function insanAdi(handle: string | null): string {
  if (!handle) return '';
  return handle.replace(/%[0-9a-f]{2}/gi, ' ').replace(/^news-/, '').replace(/[-_]+/g, ' ').replace(/\b\d{1,2}\b$/, '').replace(/\s+/g, ' ').trim();
}

// Shopify SKU'sundan tedarikçi kökünü çıkarır: "LN40548114HEI" → "LN40548114"
export function skuKok(sku: string | null | undefined): string | null {
  if (!sku) return null;
  const m = /^([A-Za-z]{0,4}\d{6,})/.exec(sku.trim());
  return m ? m[1].toUpperCase() : null;
}

const DURAK = new Set(['der', 'die', 'das', 'und', 'mit', 'für', 'fur', 'ein', 'eine', 'in', 'zu', 'von', 'auf', 'aus', 'the', 'and', 'for', 'with', 'set', 'neu', 'jetzt', 'rabatt', 'angebot', 'nur', 'heute']);
export function kelimeler(s: string): Set<string> {
  return new Set(s.toLowerCase().replace(/[^a-zäöüß0-9\s-]/g, ' ').split(/[\s-]+/).filter(w => w.length > 2 && !DURAK.has(w)));
}
function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let k = 0; for (const x of a) if (b.has(x)) k++;
  return k / (a.size + b.size - k);
}

// Reklamları ürünlere gruplar: aynı mağaza+ürün sayfası, aynı tedarikçi SKU kökü
// ya da ürün başlığı çok benzer (farklı mağazalar) ise tek ürün sayılır.
export function grupla(reklamlar: Reklam[], detay: Map<string, UrunDetay>): Map<string, Reklam[]> {
  const sayfaAnahtari = (r: Reklam) => r.handle ? `${r.alanAdi}/${r.handle}` : `${r.alanAdi}/#${r.pageId}`;
  const sayfalar = new Map<string, Reklam[]>();
  // Sadece belirli bir ÜRÜN sayfasına (/products/...) giden reklamlar sayılır. Ana sayfaya / koleksiyona giden reklamlar
  // mağazanın genel reklamıdır; bunları "ürün" gibi saymak mağazanın toplam reklamını ürüne yazmak olur.
  for (const r of reklamlar) { if (!r.handle) continue; const k = sayfaAnahtari(r); (sayfalar.get(k) || sayfalar.set(k, []).get(k)!).push(r); }
  const anahtarlar = [...sayfalar.keys()];
  const ebeveyn = new Map(anahtarlar.map(k => [k, k]));
  const bul = (k: string): string => { let p = ebeveyn.get(k)!; while (p !== ebeveyn.get(p)) p = ebeveyn.get(p)!; ebeveyn.set(k, p); return p; };
  const birlestir = (a: string, b: string) => { const x = bul(a), y = bul(b); if (x !== y) ebeveyn.set(y, x); };
  const skuSahibi = new Map<string, string>();
  const imza = new Map<string, Set<string>>();
  for (const k of anahtarlar) {
    const d = detay.get(k);
    if (d?.skuKok) { const s = skuSahibi.get(d.skuKok); if (s) birlestir(s, k); else skuSahibi.set(d.skuKok, k); }
    const ilk = sayfalar.get(k)![0];
    imza.set(k, kelimeler([d?.baslik || '', ilk.handle || ''].join(' ')));
  }
  for (let i = 0; i < anahtarlar.length; i++) for (let j = i + 1; j < anahtarlar.length; j++) {
    const a = anahtarlar[i], b = anahtarlar[j];
    if (a.split('/')[0] === b.split('/')[0]) continue; // aynı mağazanın farklı ürünleri birleşmez
    if (jaccard(imza.get(a)!, imza.get(b)!) >= 0.6) birlestir(a, b);
  }
  const gruplar = new Map<string, Reklam[]>();
  for (const k of anahtarlar) {
    const kok = bul(k);
    const d = detay.get(kok);
    const anahtar = d?.skuKok ? `sku:${d.skuKok}` : kok;
    (gruplar.get(anahtar) || gruplar.set(anahtar, []).get(anahtar)!).push(...sayfalar.get(k)!);
  }
  return gruplar;
}

const gunFarki = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

export function puanla(anahtar: string, rs: Reklam[], detay: UrunDetay | undefined, onceki: Onceki, bugun: string): UrunSonuc {
  const aktifler = rs.filter(r => r.aktif);
  const tarihler = aktifler.map(r => r.startDate).filter(Boolean).sort() as string[];
  const ilk = tarihler[0] || null;
  const yas = ilk ? Math.max(0, gunFarki(ilk, bugun)) : null;
  const son7 = tarihler.filter(t => gunFarki(t, bugun) <= 7).length;
  const magazalar = [...new Set(aktifler.map(r => r.pageName || r.alanAdi))].sort();
  const aktifReklam = aktifler.reduce((s, r) => s + Math.max(1, r.kopya), 0);
  const erisimler = aktifler.map(r => r.euErisim).filter((v): v is number => v != null);
  const toplamErisim = erisimler.length ? erisimler.reduce((a, b) => a + b, 0) : null;
  const reklamArtis = onceki ? aktifReklam - onceki.aktif_reklam : null;
  const erisimArtis = onceki?.toplam_erisim && toplamErisim != null ? ((toplamErisim - onceki.toplam_erisim) / onceki.toplam_erisim) * 100 : null;

  // 1) Dayanıklılık: kimse zarar eden reklamı haftalarca açık tutmaz
  const dayaniklilik = yas == null ? 0 : yas <= 3 ? 5 : yas <= 6 ? 15 : yas <= 21 ? 30 : yas <= 45 ? 20 : 10;
  // 2) Çoğalma: satıcı bütçeyi büyütüyor mu
  const ikiPlatform = aktifler.some(r => r.platform === 'tiktok') && aktifler.some(r => r.platform !== 'tiktok');
  // İki platformda birden reklam veriliyorsa (Meta + TikTok) satıcı ürüne güveniyor: +5
  const cogalma = Math.min(25, aktifReklam * 1.5 + son7 * 1.5 + Math.max(0, reklamArtis || 0) * 3 + (ikiPlatform ? 5 : 0));
  // 3) Erişim: AB'de Meta'nın yayınladığı gerçek erişim ve artışı
  let erisim = 0;
  if (toplamErisim != null && toplamErisim > 0) erisim = Math.min(18, Math.log10(toplamErisim) * 3.6);
  if (erisimArtis != null) erisim += erisimArtis >= 50 ? 7 : erisimArtis >= 15 ? 4 : erisimArtis > 0 ? 2 : 0;
  erisim = Math.min(25, erisim);
  // 4) Yayılma: ne kadar az mağaza, o kadar erken
  const m = magazalar.length;
  const yayilma = m === 0 ? 0 : m === 1 ? 20 : m === 2 ? 18 : m === 3 ? 14 : m === 4 ? 6 : 0;
  const puan = Math.round(dayaniklilik + cogalma + erisim + yayilma);

  let asama: Asama = 'izleniyor';
  if (m >= ESIK.kalktiMinMagaza || (yas != null && yas >= ESIK.kalktiMinGun && aktifReklam >= ESIK.kalktiMinReklam)) asama = 'kalkti';
  else if (yas != null && yas <= ESIK.isiniyorMaksGun) asama = 'isiniyor';
  else if (yas != null && yas >= ESIK.peronMinGun && yas <= ESIK.peronMaksGun && m <= ESIK.peronMaksMagaza &&
    ((reklamArtis != null && reklamArtis > 0) || (erisimArtis != null && erisimArtis > 0) || aktifReklam >= 5)) asama = 'peron';

  const ornek = rs[0];
  const metin = [detay?.baslik, ...rs.slice(0, 3).map(r => `${r.baslik} ${r.metin.slice(0, 300)} ${r.handle || ''}`)].join(' ');
  return {
    anahtar,
    ad: (detay?.baslik || insanAdi(ornek.handle) || ornek.baslik || ornek.metin.slice(0, 60)).replace(/[\u{1F300}-\u{1FAFF}☀-➿]/gu, '').trim().slice(0, 120),
    ornekLink: ornek.linkUrl,
    gorsel: detay?.gorsel || rs.find(r => r.gorsel)?.gorsel || null,
    video: rs.find(r => r.video)?.video || null,
    magazalar,
    aktifReklam,
    son7,
    ilkReklam: ilk,
    yasGun: yas,
    toplamErisim,
    erisimArtisYuzde: erisimArtis == null ? null : Math.round(erisimArtis * 10) / 10,
    reklamArtis,
    puan,
    detay: { dayaniklilik, cogalma: Math.round(cogalma), erisim: Math.round(erisim), yayilma },
    asama,
    kuralDisi: kuralDisi(metin),
    reklamIdleri: rs.map(r => r.id),
    platformlar: { meta: aktifler.filter(r => r.platform !== 'tiktok').length, tiktok: aktifler.filter(r => r.platform === 'tiktok').length },
  };
}

// Gürültü: tek mağaza ve çok az reklam → sinyal sayılmaz
export function sinyalMi(u: UrunSonuc): boolean {
  return u.aktifReklam >= ESIK.sinyalMinReklam || u.magazalar.length >= 2;
}
