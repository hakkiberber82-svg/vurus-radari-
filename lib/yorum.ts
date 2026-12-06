// Satış hızı: ürün sayfasındaki yorum sayısının günlük artışı (+ reklam ve erişim artışı).
// Gerçek satış sayısı hiçbir mağazada açık değil; yorum artışı en dürüst dolaylı göstergedir.
import { db, bugunStr } from './db';
import { sinirli } from './shopify';

export type YorumSonuc = { yorum: number; puan: number | null; kaynak: string } | null;

const sayi = (s?: string | null) => {
  if (!s) return null;
  const n = Number(String(s).replace(/[.\s](?=\d{3}\b)/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

export function yorumAyikla(html: string): YorumSonuc {
  // 1) JSON-LD aggregateRating (temalar ve çoğu yorum uygulaması yazar)
  const ld = html.match(/"aggregateRating"\s*:\s*\{[^}]*\}/);
  if (ld) {
    const c = sayi(ld[0].match(/"(?:reviewCount|ratingCount)"\s*:\s*"?([\d.,]+)/)?.[1]);
    const p = sayi(ld[0].match(/"ratingValue"\s*:\s*"?([\d.,]+)/)?.[1]);
    if (c != null) return { yorum: c, puan: p, kaynak: 'json-ld' };
  }
  // 2) Judge.me
  const jm = html.match(/data-number-of-reviews=['"]?(\d+)/);
  if (jm) return { yorum: Number(jm[1]), puan: sayi(html.match(/data-average-rating=['"]?([\d.,]+)/)?.[1]), kaynak: 'judgeme' };
  // 3) Loox
  const lx = html.match(/class=['"][^'"]*loox-rating[^'"]*['"][^>]*data-raters=['"]?(\d+)/) || html.match(/data-raters=['"]?(\d+)/);
  if (lx) return { yorum: Number(lx[1]), puan: sayi(html.match(/data-rating=['"]?([\d.,]+)/)?.[1]), kaynak: 'loox' };
  // 4) Stamped / Okendo / Yotpo
  const st = html.match(/stamped-product-reviews-badge[^>]*data-count=['"]?(\d+)/) || html.match(/data-oke-reviews-count=['"]?(\d+)/) || html.match(/yotpo[^>]*data-reviews-count=['"]?(\d+)/i);
  if (st) return { yorum: Number(st[1]), puan: null, kaynak: 'diger' };
  // 5) Metin: "123 Bewertungen"
  const tx = html.match(/(\d[\d.]{0,6})\s*(?:Bewertungen|Rezensionen|Kundenbewertungen|reviews)\b/i);
  if (tx) { const n = sayi(tx[1]); if (n != null && n < 100000) return { yorum: n, puan: null, kaynak: 'metin' }; }
  return null;
}

export async function yorumOku(alanAdi: string, handle: string): Promise<YorumSonuc> {
  try {
    const r = await fetch(`https://${alanAdi}/products/${encodeURIComponent(handle)}`, {
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; VurusRadari/1.0)', 'accept-language': 'de-DE,de;q=0.9' },
      signal: AbortSignal.timeout(8000), redirect: 'follow',
    });
    if (!r.ok) return null;
    const html = (await r.text()).slice(0, 1_500_000);
    return yorumAyikla(html);
  } catch { return null; }
}

export type Hiz = 'hizlaniyor' | 'sabit' | 'yavasliyor' | 'bilinmiyor';
export function satisHizi(o: { yorumArtis7: number | null; reklamArtis: number | null; erisimArtis: number | null; son7: number | null }): Hiz {
  const y = o.yorumArtis7, ra = o.reklamArtis ?? 0, ea = o.erisimArtis ?? 0, s7 = o.son7 ?? 0;
  let arti = 0, eksi = 0;
  if (y != null) { if (y >= 3) arti += 2; else if (y >= 1) arti += 1; }
  if (ra > 0 || s7 >= 3) arti += 1; if (ra < 0) eksi += 1;
  if (ea >= 15) arti += 1; if (ea < -10) eksi += 1;
  if (arti >= 2 && arti > eksi) return 'hizlaniyor';
  if (eksi >= 2 || (eksi > arti && y === 0)) return 'yavasliyor';
  if (y == null && !o.reklamArtis && !o.erisimArtis) return 'bilinmiyor';
  return 'sabit';
}

// Günlük: puanı en yüksek aktif ürünlerin yorum sayısını oku, 7 günlük artışı hesapla.
export async function yorumlariGuncelle(ulke: string, maks = 40): Promise<number> {
  const d = db();
  const bugun = bugunStr();
  const { data: urunler } = await d.from('urunler')
    .select('anahtar,ornek_link,reklam_artis,erisim_artis_yuzde,son7')
    .eq('ulke', ulke).in('asama', ['peron', 'isiniyor', 'izleniyor', 'kalkti']).order('puan', { ascending: false }).limit(maks);
  const isler = (urunler || []).map((u: any) => {
    try {
      const x = new URL(u.ornek_link);
      const h = x.pathname.match(/\/products\/([^/?#]+)/)?.[1];
      return h ? { u, alan: x.hostname.replace(/^www\./, ''), handle: decodeURIComponent(h) } : null;
    } catch { return null; }
  }).filter(Boolean) as { u: any; alan: string; handle: string }[];

  const sonuclar = await sinirli(isler, 8, async is => ({ is, y: await yorumOku(is.alan, is.handle) }));
  const okunan = sonuclar.filter(s => s.y);
  if (okunan.length) {
    await d.from('yorum_gecmisi').upsert(okunan.map(s => ({ alan_adi: s.is.alan, handle: s.is.handle, tarih: bugun, yorum: s.y!.yorum, puan: s.y!.puan })), { onConflict: 'alan_adi,handle,tarih' });
  }
  const hafta = new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10);
  for (const s of sonuclar) {
    let yorumArtis7: number | null = null;
    if (s.y) {
      const { data: eski } = await d.from('yorum_gecmisi').select('yorum,tarih').eq('alan_adi', s.is.alan).eq('handle', s.is.handle)
        .gte('tarih', hafta).lt('tarih', bugun).order('tarih', { ascending: true }).limit(1);
      if (eski?.[0]) yorumArtis7 = s.y.yorum - Number(eski[0].yorum);
    }
    const hiz = satisHizi({ yorumArtis7, reklamArtis: s.is.u.reklam_artis, erisimArtis: s.is.u.erisim_artis_yuzde, son7: s.is.u.son7 });
    await d.from('urunler').update({ yorum: s.y?.yorum ?? null, yorum_artis7: yorumArtis7, satis_hizi: hiz }).eq('anahtar', s.is.u.anahtar);
  }
  return okunan.length;
}
