// 🎯 Pipispy (PiPiADS verisi): Avrupa'da reklamı hızla büyüyen ürünler + Almanya'da etkileşimi yüksek, aktif Facebook/TikTok ürün reklamları.
// Kredi: dönen her sonuç = 1 kredi. Günlük üst sınır PIPI_GUNLUK_KREDI (varsayılan 60 ≈ 1,2 $). Kredi yoksa hiçbir şey yapmaz.
// Bulunanlar problem süzgecinden geçer → radara (asama 'pipi') girer → en iyi 5'i için Amazon.de + tedarikçi araması başlar.
import { db } from './db';

const URL_API = 'https://www.pipispy.com/open-api/v1/data';

type Cevap = { code: number; message?: string; data?: { data?: any[]; page?: any }; remaining_credits?: number; consumed_credits?: number };

export async function pipiCagri(uri: string, params: Record<string, any>): Promise<Cevap> {
  const key = process.env.PIPIADS_API_KEY;
  if (!key) throw new Error('PIPIADS_API_KEY eksik (Vercel ayarlarına ekle).');
  const r = await fetch(URL_API, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ key, uri, params }), signal: AbortSignal.timeout(60_000),
  });
  const j: Cevap = await r.json().catch(() => ({ code: r.status, message: 'okunamadı' }));
  if (j.remaining_credits != null) { try { await db().from('ayarlar').upsert({ anahtar: 'pipi:kredi', deger: String(j.remaining_credits) }, { onConflict: 'anahtar' }); } catch { /* */ } }
  if (j.code === 401) throw new Error('Pipispy anahtarı geçersiz (401).');
  return j;
}

const krediYok = (j: Cevap) => j.remaining_credits === 0 || /credit|insufficient|balance|余额|积分/i.test(String(j.message || ''));
const sn = (ms: number) => Math.floor(ms / 1000);

export async function pipiAvla(): Promise<string> {
  if (!process.env.PIPIADS_API_KEY) return '⏸️ Pipispy bağlı değil (PIPIADS_API_KEY yok).';
  const butce = Math.max(10, Number(process.env.PIPI_GUNLUK_KREDI || 60));
  const boy = Math.min(50, Math.max(5, Math.floor(butce / 3)));
  const simdi = Date.now();
  const notlar: string[] = [];
  const ham: { id: string; ad: string; gorsel: string | null; link: string | null; detay: any; not: string }[] = [];

  // 1) Avrupa'da reklam oynatması en hızlı büyüyen ürünler (haftalık sıralama; boşsa dünkü günlük)
  const pzt = new Date(); pzt.setUTCHours(0, 0, 0, 0); pzt.setUTCDate(pzt.getUTCDate() - ((pzt.getUTCDay() + 6) % 7) - 7);
  const dun = new Date(); dun.setUTCHours(0, 0, 0, 0); dun.setUTCDate(dun.getUTCDate() - 1);
  for (const [type, time] of [[2, sn(+pzt)], [1, sn(+dun)]] as const) {
    const j = await pipiCagri('/v3/api/open/rank/ad-product/list', { current_page: 1, page_size: boy, sort_key: 'count_growth', sort_type: 'desc', time, type, plat_type: 0, region: 'DE,AT,CH' });
    if (krediYok(j)) return '⏸️ Pipispy kredisi yok. Pipispy hesabından "Buy Data" ile kredi yükleyince otomatik çalışır.';
    if (j.code !== 200) { notlar.push(`sıralama hata ${j.code}: ${String(j.message || '').slice(0, 80)}`); continue; }
    const l = j.data?.data || [];
    for (const x of l) if (x?.id && x?.title) ham.push({ id: `pp:${x.id}`, ad: String(x.title), gorsel: x.image || null, link: null,
      detay: { tur: 'yukselen', buyume: x.count_growth ?? null, oran: x.growth_rate ?? null, video: x.video_count ?? null, fiyat: x.usd_price ?? x.price ?? null, platform: x.platform ?? null },
      not: `🎯 Pipispy: Avrupa'da reklamı hızla büyüyor (${x.video_count ?? '?'} reklam videosu, büyüme ${x.growth_rate != null ? Math.round(Number(x.growth_rate) * 100) / 100 : '?'})${x.usd_price ? ` · satış ~${x.usd_price} $` : ''}` });
    notlar.push(`yükselen ürün ${l.length}`);
    if (l.length) break;
  }

  // 2) Almanya'da aktif, son 3 haftada başlamış, etkileşimi yüksek ürün reklamları (Facebook + TikTok)
  for (const [plat, adi] of [[2, 'Facebook'], [1, 'TikTok']] as const) {
    const j = await pipiCagri('/v3/api/open/adspy/list', {
      current_page: 1, page_size: boy, plat_type: plat, region: ['DE'], ad_state: 1, sort: 6, sort_type: 'desc',
      create_time_start: sn(simdi - 21 * 86_400_000), create_time_end: sn(simdi),
      shop_type: ['shopify', 'woocommerce', 'shopline', 'shoplazza', 'wix'],
    });
    if (krediYok(j)) { notlar.push(`${adi}: kredi bitti`); break; }
    if (j.code !== 200) { notlar.push(`${adi} hata ${j.code}: ${String(j.message || '').slice(0, 80)}`); continue; }
    const l = j.data?.data || [];
    for (const x of l) {
      const ad = String(x.app_title || x.desc || '').replace(/\s+/g, ' ').trim().slice(0, 140);
      if (!x?.video_id || ad.length < 4) continue;
      ham.push({ id: `pp:ad:${x.video_id}`, ad, gorsel: x.cover || x.image || null, link: x.pack_url || null,
        detay: { tur: 'reklam', plat: adi, izlenme: x.play_count ?? null, begeni: x.digg_count ?? null, paylasim: x.share_count ?? null, gun: x.put_days ?? null, video: x.video_url || null, metin: String(x.desc || '').slice(0, 300) },
        not: `🎯 Pipispy: Almanya'da aktif ${adi} reklamı · ${x.put_days ?? '?'} gündür yayında · ${x.play_count != null ? Number(x.play_count).toLocaleString('de-DE') : '?'} izlenme, ${x.digg_count ?? '?'} beğeni` });
    }
    notlar.push(`${adi} reklam ${l.length}`);
  }
  if (!ham.length) return `🎯 Pipispy: sonuç gelmedi (${notlar.join(', ')}).`;

  const d = db();
  const { ELE, podMu } = await import('./abd');
  const { data: bilinen } = await d.from('urunler').select('anahtar').like('anahtar', 'pp:%');
  const eski = new Set((bilinen || []).map((x: any) => x.anahtar));
  const gor = new Set<string>();
  let adaylar = ham.filter(x => {
    const k = x.ad.toLowerCase().slice(0, 40);
    if (eski.has(x.id) || gor.has(k)) return false; gor.add(k);
    return !ELE.test(x.ad) && !podMu({ ad: x.ad });
  });
  if (!adaylar.length) return `🎯 Pipispy: ${ham.length} kayıt okundu, hepsi zaten radarda ya da yasaklı kategori (${notlar.join(', ')}).`;
  const { doymuslariBul } = await import('./yenilik');
  const doymus = await doymuslariBul(adaylar.map(a => a.ad));
  adaylar = adaylar.filter((_, i) => !doymus.has(i));
  const { problemSuz, problemAlanlari } = await import('./problem');
  const suzulen = await problemSuz(adaylar, a => a.ad, a => [a.detay.metin || '']);
  for (const { aday: a, p: pr } of suzulen) {
    const izl = Number(a.detay.izlenme || 0), buy = Number(a.detay.buyume || 0);
    await d.from('urunler').upsert({
      anahtar: a.id, ulke: 'DE', ad: a.ad, ornek_link: a.link, gorsel_url: a.gorsel,
      magazalar: [], magaza_sayisi: 0, aktif_reklam: a.detay.tur === 'reklam' ? 1 : 0, son7: 0, asama: 'pipi',
      puan: Math.min(95, 50 + Math.round(Math.log10(Math.max(10, izl || buy || 10)) * 6)),
      puan_detay: { pipi: a.detay }, not_metni: a.not,
      son_islem: '🎯 Pipispy buldu.', guncellendi: new Date().toISOString(), ...problemAlanlari(pr),
    }, { onConflict: 'anahtar' });
  }
  const enIyi = [...suzulen].sort((x, y) => (y.p.puan ?? 0) - (x.p.puan ?? 0)).slice(0, 5);
  const { pazarBaslat } = await import('./pazar');
  const { tedarikciAra } = await import('./tedarik');
  const { aramaKelimeleri } = await import('./aramaKelime');
  for (const { aday: a } of enIyi) {
    const kel = await aramaKelimeleri(a.id).then(k => k.de).catch(() => '');
    await Promise.all([pazarBaslat(a.id, kel || a.ad).catch(() => null), tedarikciAra(a.id).catch(() => null)]);
  }
  if (suzulen.length) { try { const { finaliTazele } = await import('./final'); await finaliTazele(); } catch { /* */ } }
  const { data: kr } = await d.from('ayarlar').select('deger').eq('anahtar', 'pipi:kredi').maybeSingle();
  return `🎯 Pipispy: ${ham.length} kayıt (${notlar.join(', ')}), ${doymus.size} doymuş elendi, ${suzulen.length} problem çözen radara eklendi; en iyi ${enIyi.length} için Amazon.de + tedarikçi araması başladı. Kalan kredi: ${kr?.deger ?? '?'}.`;
}
