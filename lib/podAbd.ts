// POD ABD → Almanya: ABD'de baskılı ürün reklamlarında yükselen TEMALARI bulur, Almanya'daki temalarla karşılaştırır.
// Tasarım kopyalanmaz; sadece tema (kime, hobi, meslek, vesile) ölçülür ve Almanca özgün slogan fikri üretilir.
// Akış: podAbdBaslat (haftalık, cuma cron) → Apify (US) → webhook tur=podabd → podAbdIsle
import { db, bugunStr } from './db';
import { taramaBaslat, veriCek, calistirmaBilgisi } from './apify';
import { normalize, buyukMarkaMi } from './score';
import { BUTCE } from './config';
import { SOZLUK, temaIstatistikleri } from './pod';

const GUN = 86_400_000;
const uygulamaUrl = () => (process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '')).replace(/\/$/, '');
const KELIMELER = ['funny shirt', 'personalized hoodie', 'gift for dad shirt', 'mom shirt gift', 'custom name sweatshirt', 'dog mom shirt', 'retirement gift shirt', 'funny mug gift'];
const TIP = /\b(t-?shirts?|tee|shirts?|hoodie|sweatshirt|crewneck|pullover|mugs?|tumbler)\b/i;

export type PodFirsat = { anahtar: string; ad: string; abdMagaza: number; abdReklam: number; abdYeni7: number; deReklam: number; sloganlar: string[]; not: string; ornekler: string[] };

export async function podAbdBaslat(elle = false): Promise<{ ok: boolean; mesaj: string }> {
  const url = uygulamaUrl();
  if (!url) return { ok: false, mesaj: 'APP_URL eksik.' };
  const d = db();
  const sinir = new Date(Date.now() - (elle ? 0.5 / 24 : 6) * GUN).toISOString();
  const { data: son } = await d.from('taramalar').select('id').eq('platform', 'podabd').neq('durum', 'hata').gte('basladi', sinir).limit(1);
  if (son?.length) return { ok: false, mesaj: elle ? 'Son 30 dakikada zaten bir ABD POD taraması yapıldı.' : 'ABD POD taraması bu hafta yapıldı.' };
  const kelimeler = (process.env.POD_ABD_KELIMELERI || '').split(',').map(s => s.trim()).filter(Boolean);
  const liste = (kelimeler.length ? kelimeler : KELIMELER).slice(0, 10);
  const basina = 40;
  const ay = new Date(); ay.setUTCDate(1); ay.setUTCHours(0, 0, 0, 0);
  const { data: h } = await d.from('taramalar').select('maliyet_usd').gte('basladi', ay.toISOString());
  const harcama = (h || []).reduce((s: number, x: any) => s + Number(x.maliyet_usd || 0), 0);
  if (harcama + BUTCE.calistirmaUsd + liste.length * basina * BUTCE.reklamBasinaUsd > BUTCE.aylikLimitUsd) return { ok: false, mesaj: `Aylık bütçe doldu (${harcama.toFixed(2)} $).` };
  const { data: t, error } = await d.from('taramalar').insert({ ulke: 'US', durum: 'basladi', platform: 'podabd', ozet: { kelimeler: liste } }).select('id').single();
  if (error || !t) return { ok: false, mesaj: `Kayıt açılamadı: ${error?.message}` };
  const webhook = `${url}/api/apify-webhook?secret=${encodeURIComponent(process.env.CRON_SECRET || '')}&tarama=${t.id}&ulke=US&tur=podabd`;
  try {
    const { runId } = await taramaBaslat({ ulke: 'US', dil: 'en', sayfaIdleri: [], kelimeler: liste, magazaBasina: basina, kelimeBasina: basina }, webhook);
    await d.from('taramalar').update({ apify_run_id: runId }).eq('id', t.id);
    return { ok: true, mesaj: `🇺🇸 ABD POD taraması başladı (${liste.length} arama). 10–15 dakikada temalar gelir.` };
  } catch (e: any) {
    await d.from('taramalar').update({ durum: 'hata', hata: String(e?.message || e).slice(0, 500), bitti: new Date().toISOString() }).eq('id', t.id);
    return { ok: false, mesaj: String(e?.message || e) };
  }
}

export async function podAbdIsle(taramaId: number, runId: string): Promise<string> {
  const d = db();
  const bugun = bugunStr();
  await d.from('taramalar').update({ durum: 'isleniyor' }).eq('id', taramaId);
  const bilgi = await calistirmaBilgisi(runId);
  const ham = bilgi.datasetId ? await veriCek(bilgi.datasetId).catch(() => [] as any[]) : [];
  if (bilgi.durum !== 'SUCCEEDED' && ham.length < 30) {
    await d.from('taramalar').update({ durum: 'hata', hata: `Apify durumu: ${bilgi.durum}`, bitti: new Date().toISOString(), maliyet_usd: bilgi.usd ?? 0 }).eq('id', taramaId);
    return `ABD POD taraması başarısız: ${bilgi.durum}`;
  }
  const gorulen = new Set<string>();
  const adaylar = ham.map(x => normalize(x, 'US')).filter((r): r is NonNullable<typeof r> => {
    if (!r || gorulen.has(r.id) || buyukMarkaMi(r)) return false;
    gorulen.add(r.id);
    return TIP.test(`${r.baslik} ${r.metin} ${r.linkUrl}`);
  }).slice(0, 240);
  // Yapay zekâ temaları Almanya listesiyle aynı adlarla eşler (30'arlı gruplar)
  const { podTemaEsle, podSloganUret } = await import('./ai');
  const temaListesi = SOZLUK.map(([ad, kat]) => `${kat}:${ad}`);
  const satirlar: any[] = [];
  for (let i = 0; i < adaylar.length; i += 30) {
    const grup = adaylar.slice(i, i + 30);
    let es: { no: number; temalar: string[]; tip: string }[] = [];
    try { es = await podTemaEsle(temaListesi, grup.map((r, k) => ({ no: k + 1, metin: `${r.baslik} ${r.metin}` }))); } catch { continue; }
    for (const e of es) {
      const r = grup[Number(e.no) - 1];
      if (!r || e.tip === 'Değil') continue;
      const temalar = (e.temalar || []).filter(t => /^(kisi|hobi|meslek|vesile|stil):/.test(t)).slice(0, 4);
      if (!temalar.length) continue;
      satirlar.push({ ad_archive_id: `us_${r.id}`, ulke: 'US', page_id: r.pageId, page_name: r.pageName, alan_adi: r.alanAdi || null, link_url: r.linkUrl || null,
        baslik: r.baslik, metin: r.metin.slice(0, 1000), gorsel_url: r.gorsel, start_date: r.startDate, aktif: r.aktif, urun_tipi: ['T-Shirt', 'Hoodie', 'Tasse'].includes(e.tip) ? e.tip : 'Diğer',
        temalar, son_goruldu: bugun, ilk_goruldu: bugun });
    }
  }
  if (satirlar.length) {
    const { data: var_ } = await d.from('pod_reklamlar').select('ad_archive_id').in('ad_archive_id', satirlar.map(s => s.ad_archive_id));
    const eski = new Set((var_ || []).map((x: any) => x.ad_archive_id));
    const yeniler = satirlar.filter(s => !eski.has(s.ad_archive_id));
    const eskiler = satirlar.filter(s => eski.has(s.ad_archive_id)).map(({ ilk_goruldu, ...x }) => x);
    for (const g of [yeniler, eskiler]) for (let i = 0; i < g.length; i += 200) {
      const { error } = await d.from('pod_reklamlar').upsert(g.slice(i, i + 200), { onConflict: 'ad_archive_id' });
      if (error) throw new Error('pod_reklamlar (US): ' + error.message);
    }
  }
  // ABD temaları × Almanya temaları: ABD'de güçlü, Almanya'da zayıf olanlar fırsat
  const { data: us } = await d.from('pod_reklamlar').select('temalar,alan_adi,page_name,start_date,baslik').eq('ulke', 'US').eq('aktif', true).gte('son_goruldu', new Date(Date.now() - 21 * GUN).toISOString().slice(0, 10)).limit(3000);
  const deStat = await temaIstatistikleri('DE', null).catch(() => ({ temalar: [] as any[] }));
  const deMap = new Map<string, number>((deStat.temalar || []).map((t: any) => [t.anahtar, t.aktif]));
  const abd = new Map<string, { reklam: number; magaza: Set<string>; yeni7: number; ornek: string[] }>();
  for (const r of us || []) for (const t of r.temalar || []) {
    const x = abd.get(t) || { reklam: 0, magaza: new Set<string>(), yeni7: 0, ornek: [] };
    x.reklam++; x.magaza.add(r.alan_adi || r.page_name);
    if (r.start_date && Date.now() - Date.parse(r.start_date) <= 7 * GUN) x.yeni7++;
    if (x.ornek.length < 4 && r.baslik) x.ornek.push(String(r.baslik).slice(0, 90));
    abd.set(t, x);
  }
  const firsatHam = [...abd].filter(([, x]) => x.magaza.size >= 2 && x.reklam >= 3)
    .map(([anahtar, x]) => ({ anahtar, ad: anahtar.split(':')[1], abdMagaza: x.magaza.size, abdReklam: x.reklam, abdYeni7: x.yeni7, deReklam: deMap.get(anahtar) ?? 0, ornekler: x.ornek }))
    .filter(f => !f.anahtar.startsWith('stil:'))
    .sort((a, b) => (b.abdMagaza * 2 + b.abdYeni7 - b.deReklam * 2) - (a.abdMagaza * 2 + a.abdYeni7 - a.deReklam * 2)).slice(0, 10);
  let slogan: { ad: string; sloganlar: string[]; not: string }[] = [];
  try { slogan = await podSloganUret(firsatHam.slice(0, 8).map(f => ({ ad: f.ad, ornekler: f.ornekler }))); } catch { /* opsiyonel */ }
  const firsatlar: PodFirsat[] = firsatHam.map(f => { const s = slogan.find(x => x.ad === f.ad); return { ...f, sloganlar: s?.sloganlar || [], not: s?.not || '' }; });
  const maliyet = bilgi.usd ?? BUTCE.calistirmaUsd + ham.length * BUTCE.reklamBasinaUsd;
  await d.from('taramalar').update({ durum: 'bitti', bitti: new Date().toISOString(), reklam_sayisi: ham.length, maliyet_usd: Number(maliyet.toFixed(3)), ozet: { reklam: ham.length, pod: satirlar.length, firsatlar } }).eq('id', taramaId);
  return `ABD POD: ${ham.length} reklam, ${satirlar.length} POD, ${firsatlar.length} fırsat teması`;
}

export async function podAbdSon(): Promise<{ firsatlar: PodFirsat[]; tarih: string | null; durum: string | null }> {
  const { data } = await db().from('taramalar').select('ozet,durum,basladi').eq('platform', 'podabd').order('basladi', { ascending: false }).limit(3);
  const bitti = (data || []).find((x: any) => x.durum === 'bitti');
  return { firsatlar: (bitti?.ozet?.firsatlar || []) as PodFirsat[], tarih: bitti?.basladi || null, durum: data?.[0]?.durum || null };
}
