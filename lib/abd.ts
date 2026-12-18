// ABD → Almanya boşluğu: ABD'de reklamla tutan (uzun süredir dönen, çoğalan) ürünleri bulur,
// her biri için Almanya'da reklam analizi yapar ve "boşluk / erken / geç" kararı verir.
// Akış: abdBaslat (haftalık, pazartesi cron) → Apify (US) → webhook tur=abd → abdIsle
//       → her aday için analizBaslat(DE, {abd}) → analizIsle → abdKarar
import { db } from './db';
import { calistirmaBilgisi, veriCek } from './apify';
import { normalize, buyukMarkaMi, funnelMi, insanAdi, Reklam } from './score';
import { urunDetayi, sinirli } from './shopify';
import { BUTCE } from './config';
import type { AnalizSonuc } from './analiz';

const AKTOR = 'automation-lab~facebook-ads-library';
const API = 'https://api.apify.com/v2';
const GUN = 86_400_000;
const uygulamaUrl = () => (process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '')).replace(/\/$/, '');

// Dropshipping mağazalarının ABD reklamlarında sık geçen ifadeler (ABD_KELIMELERI ile değiştirilebilir)
const GENEL_KELIMELER = ['TikTok made me buy it', 'as seen on TikTok'];
// Problem-çözüm reklamlarının tipik kancaları: bu ifadelerle aranan reklamlar çoğunlukla bir derde çözüm satar
const PROBLEM_KANCALARI = ['tired of', 'say goodbye to', 'no more', 'finally a solution', 'problem solved', 'game changer for', 'never again', 'life hack', 'genius invention', 'stop struggling', 'the easiest way to', 'fixes in seconds', 'without the mess', 'hate when', 'must have for moms', 'must have for dog owners', 'must have for seniors', 'must have for car'];
const KELIME_BASINA = 40;
// Dropshipping'e uymayan ya da Almanya'da hukuken riskli kategoriler (gıda takviyesi, ilaç, kozmetik iddiaları, kişiselleştirilmiş takı, araç parçası)
// Kozmetik (krem, serum, makyaj, şampuan…) AB'de CPNP kaydı ve sorumlu kişi ister → dropshipping'e uygun değil
// Elektrikli cihazlar: Almanya'da WEEE (stiftung ear) kaydı + CE gerekir; engellenmez ama işaretlenir, otomatik eklenmez
export const ELEKTRIK = /\b(electric|elektrisch|elektro|rechargeable|akku|batter(y|ies)|usb|cordless|kabellos|wireless|bluetooth|led|lamp|lampe|heater|heizung|fan|ventilator|blow ?dryer|f(ö|oe)hn|dryer|trimmer|shaver|rasierer|massag(er|e gun)|vacuum|sauger|charger|ladeger(ä|ae)t|power ?bank|speaker|lautsprecher|camera|kamera|projector|beamer|heated|beheizt|smart|motor|mixer|blender|toaster|kettle|wasserkocher|gps|tracker|ortung|airtag|smart ?tag|alarm|sensor|funk)\b/i;

export const ELE = /\b(gehhilfe\w*|rollator\w*|gehstock\w*|krücke\w*|bandage\w*|orthese\w*|einlage\w*|kompression\w*|walking aid|slingshots?|schleuder\w*|zwille\w*|katapult\w*|armbrust\w*|crossbows?|pfeil ?und ?bogen|blowguns?|blasrohr\w*|knives|knife|messer|dolch\w*|schlagring\w*|taser|elektroschocker|pfefferspray|pepper ?spray|stun ?guns?|nunchaku|wurfstern\w*|airsoft|softair|gel ?blaster|luftgewehr\w*|pistol\w*|gewehr\w*|munition|ammo|gumm(y|ies)|supplement|leber\w*|tropfen|tinktur|entgiftung|capsules?|vitamins?|sea ?moss|probiotic|collagen|serum|mascara|creams?|lotion|moisturi[sz]er|lip ?(gloss|stick|oil|balm|liner)|foundation|concealer|toner|shampoo|conditioner|perfume|fragrance|sunscreen|spf|skin ?care|face ?mask|eyeliner|blush|bronzer|nail polish|hair ?oil|oil treatment|warts?|cbd|thc|weight ?loss|testosterone|glucose|blood (sugar|pressure)|oximeter|hearing aid|medical|thermometer|personali[sz]ed|custom name|tires?|insurance|loan|course|ebook|coaching|nahrungserg(ä|ae)nzung\w*|kapseln|tabletten|tropfen|darm\w*|\w*kur|vitamine?|kollagen|abnehm\w*|di(ä|ae)t\w*|creme|cremes|gesundheits\w*|k(ö|oe)rperdaten\w*|blutdruck\w*|blutzucker\w*|fitness ?tracker|smart ?watch|smartwatch|health ?(tracker|coach|band)|sleep ?tracker|haarausfall|potenz\w*|entgiftung|detox)\b/i;

// Almanya'daki aktif ürün kelimelerini İngilizceye çevirip ABD'de aynı kategorilerde arar
async function abdKelimeleri(): Promise<string[]> {
  const elle = (process.env.ABD_KELIMELERI || '').split(',').map(s => s.trim()).filter(Boolean);
  if (elle.length) return elle.slice(0, 10);
  const { data } = await db().from('kelimeler').select('kelime').eq('ulke', 'DE').eq('aktif', true).neq('tur', 'pod').limit(40);
  const de: string[] = [...new Set<string>((data || []).map((k: any) => String(k.kelime)))].sort(() => Math.random() - 0.5).slice(0, 6);
  const { ingilizceArama } = await import('./ai');
  const en = await sinirli(de, 3, k => ingilizceArama(k).catch(() => ''));
  // 6 problem kancası (her taramada farklı) + 2 Almanya'daki kategoriden kelime → aynı ürünler tekrar tekrar gelmez
  const kanca = [...PROBLEM_KANCALARI].sort(() => Math.random() - 0.5).slice(0, 6);
  void GENEL_KELIMELER;
  return [...new Set([...kanca, ...en.map(k => k.trim()).filter(k => k.length > 2).slice(0, 2)])].slice(0, 8);
}

export type AbdBilgi = {
  reklam: number; aktif: number; magaza: number; enUzunGun: number; ilk: string | null; link: string; fiyatUsd: number | null;
  videolar?: { id: string; video: string | null; gorsel: string | null; sayfa: string; baslik: string; gun: number }[];
  durum: 'aday' | 'pazar' | 'analiz' | 'bitti' | 'hata' | 'elendi';
  yeni7?: number;
  kaynak?: 'meta' | 'tiktok' | 'amazon'; satis30?: number | null; gelir30?: number | null; buyume?: number | null; kategori?: string | null;
  de?: { karar: AnalizSonuc['karar']; satici: number; aktifSatici: number; sonuc: 'bosluk' | 'erken' | 'gec' };
};

export const ABD_SONUC: Record<'bosluk' | 'erken' | 'gec', [string, string]> = {
  bosluk: ["🟢 Reklam boşluğu – Almanya'da Meta reklamı yok", 'iyi'],
  erken: ["🟡 Erken – Almanya'da birkaç reklamcı yeni", ''],
  gec: ["🔴 Geç – Almanya'da reklamcı çok", 'kotu'],
};

async function aylikHarcama(): Promise<number> {
  const ay = new Date(); ay.setUTCDate(1); ay.setUTCHours(0, 0, 0, 0);
  const { data } = await db().from('taramalar').select('maliyet_usd').gte('basladi', ay.toISOString());
  return (data || []).reduce((s: number, r: any) => s + Number(r.maliyet_usd || 0), 0);
}

export async function abdBaslat(elle = false): Promise<{ ok: boolean; mesaj: string }> {
  const t = process.env.APIFY_TOKEN;
  if (!t) return { ok: false, mesaj: 'APIFY_TOKEN eksik.' };
  const url = uygulamaUrl();
  if (!url) return { ok: false, mesaj: 'APP_URL ortam değişkeni eksik.' };
  const d = db();
  // Haftada iki kez (pazartesi, perşembe): son 2,5 günde ABD taraması yapıldıysa otomatik çalışmaz (elle başlatma 1 günde bir)
  const sinir = new Date(Date.now() - (elle ? 0.5 / 24 : 2.5) * GUN).toISOString();
  const { data: son } = await d.from('taramalar').select('id').eq('platform', 'abd').neq('durum', 'hata').gte('basladi', sinir).limit(1);
  if (son?.length) return { ok: false, mesaj: elle ? 'Son 30 dakikada zaten bir ABD taraması yapıldı.' : 'ABD taraması yakın zamanda yapıldı.' };
  const aramalar = await abdKelimeleri();
  const adaySayisi = Number(process.env.ABD_ADAY || 6);
  const tahmin = BUTCE.calistirmaUsd + aramalar.length * KELIME_BASINA * BUTCE.reklamBasinaUsd + adaySayisi * (BUTCE.calistirmaUsd + 60 * BUTCE.reklamBasinaUsd);
  const harcama = await aylikHarcama();
  if (harcama + tahmin > BUTCE.aylikLimitUsd) return { ok: false, mesaj: `Aylık bütçe doldu (${harcama.toFixed(2)} $ / ${BUTCE.aylikLimitUsd} $). ABD taraması yapılmadı.` };

  const { data: tr, error } = await d.from('taramalar').insert({ ulke: 'US', durum: 'basladi', platform: 'abd', ozet: { kelimeler: aramalar } }).select('id').single();
  if (error || !tr) return { ok: false, mesaj: `Kayıt açılamadı: ${error?.message}` };
  const webhook = `${url}/api/apify-webhook?secret=${encodeURIComponent(process.env.CRON_SECRET || '')}&tarama=${tr.id}&ulke=US&tur=abd`;
  const webhooks = Buffer.from(JSON.stringify([{ eventTypes: ['ACTOR.RUN.SUCCEEDED', 'ACTOR.RUN.FAILED', 'ACTOR.RUN.TIMED_OUT', 'ACTOR.RUN.ABORTED'], requestUrl: webhook }])).toString('base64');
  try {
    const r = await fetch(`${API}/acts/${AKTOR}/runs?token=${encodeURIComponent(t)}&timeout=900&maxTotalChargeUsd=${(aramalar.length * KELIME_BASINA * 0.0012 + 0.05).toFixed(2)}&webhooks=${encodeURIComponent(webhooks)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        searchQueries: aramalar, country: 'US', activeStatus: 'active', mediaType: 'all', adType: 'all',
        searchType: 'keyword_unordered', sortBy: 'impressions', maxAds: KELIME_BASINA, includeAdDetails: false,
      }),
    });
    if (!r.ok) throw new Error(`Apify ${r.status}: ${(await r.text()).slice(0, 300)}`);
    const j = await r.json();
    await d.from('taramalar').update({ apify_run_id: j.data.id }).eq('id', tr.id);
    return { ok: true, mesaj: `🇺🇸 ABD taraması başladı (${aramalar.length} arama). 10–20 dakika içinde adaylar Almanya analizine girer.` };
  } catch (e: any) {
    await d.from('taramalar').update({ durum: 'hata', hata: String(e?.message || e).slice(0, 500), bitti: new Date().toISOString() }).eq('id', tr.id);
    return { ok: false, mesaj: String(e?.message || e) };
  }
}

const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
const urunKoku = (handle: string) => slug(insanAdi(handle)).split('-').filter(w => w.length > 2 && !/^\d+$/.test(w)).slice(0, 4).join('-');

// Saf hesap: ABD reklamlarından en güçlü ürün adaylarını çıkarır
export function abdAdaylari(ham: any[], bugun = Date.now()) {
  const reklamlar = ham.map(x => normalize(x, 'US')).filter((r): r is Reklam => !!r && !!r.alanAdi && !!r.handle && !funnelMi(r.linkUrl) && /\/products\//.test(r.linkUrl) && !buyukMarkaMi(r) && !ELE.test(`${r.handle} ${r.baslik}`));
  const gruplar = new Map<string, Reklam[]>();
  for (const r of reklamlar) { const k = urunKoku(r.handle!); if (k) gruplar.set(k, [...(gruplar.get(k) || []), r]); }
  return [...gruplar].map(([kok, rs]) => {
    const yas = rs.map(r => (r.startDate ? Math.round((bugun - Date.parse(r.startDate)) / GUN) : 0));
    const enUzunGun = Math.max(0, ...yas);
    const reklam = rs.reduce((t, r) => t + r.kopya, 0);
    const magazalar = [...new Set(rs.map(r => r.pageName || r.alanAdi))];
    const orn = rs.find(r => r.gorsel) || rs[0];
    // Puan: çoğalma 40 (reklam kopyası), dayanıklılık 35 (en uzun gün), yayılma 25 (farklı mağaza)
    // ABD'de Meta erişim yayınlamıyor (sadece AB): ölçeklenme = aynı ürüne çok reklam varyantı + son 7 günde yeni reklam
    const yeni7 = rs.filter(r => r.startDate && bugun - Date.parse(r.startDate) <= 7 * GUN).reduce((t, r) => t + r.kopya, 0);
    const puan = Math.min(35, reklam * 3.5) + Math.min(30, Math.round(Math.min(enUzunGun, 60) / 2)) + Math.min(20, (magazalar.length - 1) * 10) + Math.min(15, yeni7 * 3);
    return { kok, rs, orn, reklam, aktif: rs.length, magazalar, enUzunGun, yeni7, ilk: rs.map(r => r.startDate).filter(Boolean).sort()[0] || null, puan };
  }).filter(a => a.enUzunGun >= 10 || a.reklam >= 4).sort((a, b) => b.puan - a.puan);
}

export async function abdIsle(taramaId: number, runId: string): Promise<string> {
  const d = db();
  await d.from('taramalar').update({ durum: 'isleniyor' }).eq('id', taramaId);
  const bilgi = await calistirmaBilgisi(runId);
  // Harcama sınırına takılıp durdurulan çalıştırmanın verisi de kullanılır
  const ham = bilgi.datasetId ? await veriCek(bilgi.datasetId).catch(() => [] as any[]) : [];
  if (bilgi.durum !== 'SUCCEEDED' && ham.length < 50) {
    await d.from('taramalar').update({ durum: 'hata', hata: `Apify durumu: ${bilgi.durum}`, bitti: new Date().toISOString(), maliyet_usd: bilgi.usd ?? 0 }).eq('id', taramaId);
    return `ABD taraması başarısız: ${bilgi.durum}`;
  }
  const maliyet = bilgi.usd ?? BUTCE.calistirmaUsd + ham.length * BUTCE.reklamBasinaUsd;
  const adaylar = abdAdaylari(ham);
  // Son 60 günde zaten incelenen ürünleri atla
  const anahtarlar = adaylar.map(a => `us:${a.kok}`);
  const { data: varolan } = await d.from('urunler').select('anahtar,guncellendi').in('anahtar', anahtarlar.length ? anahtarlar : ['-']);
  const yakin = new Set((varolan || []).filter((x: any) => Date.now() - Date.parse(x.guncellendi) < 60 * GUN).map((x: any) => x.anahtar));
  const { problemSuz, problemAlanlari } = await import('./problem');
  const suzulen = await problemSuz(adaylar.filter(a => !yakin.has(`us:${a.kok}`)).slice(0, 40), a => insanAdi(a.orn.handle!) || a.kok, a => a.rs.slice(0, 2).map(r => `${r.baslik} ${r.metin}`.slice(0, 200)));
  const problemMap = new Map(suzulen.map(x => [x.aday, x.p]));
  const secilen = suzulen.map(x => x.aday).sort((a, b) => (b.puan + problemMap.get(b)!.puan) - (a.puan + problemMap.get(a)!.puan)).slice(0, Number(process.env.ABD_ADAY || 10) + 10);
  const detaylar = await sinirli(secilen, 4, a => urunDetayi(a.orn.alanAdi, a.orn.handle!));

  const sonuclar: string[] = [];
  let sira = 0;
  for (const [i, a] of secilen.entries()) {
    const det = detaylar[i];
    const ad = (det?.baslik || insanAdi(a.orn.handle!) || a.kok).slice(0, 140);
    const anahtar = `us:${a.kok}`;
    const abd: AbdBilgi = { yeni7: a.yeni7, reklam: a.reklam, aktif: a.aktif, magaza: a.magazalar.length, enUzunGun: a.enUzunGun, ilk: a.ilk, link: a.orn.linkUrl, fiyatUsd: det?.fiyat ?? null, durum: 'analiz',
      videolar: [...a.rs].sort((x, y) => Number(!!y.video) - Number(!!x.video) || (x.startDate || '').localeCompare(y.startDate || '')).slice(0, 6)
        .map(r => ({ id: r.id, video: r.video, gorsel: r.gorsel, sayfa: r.pageName, baslik: (r.baslik || r.metin).slice(0, 120), gun: r.startDate ? Math.round((Date.now() - Date.parse(r.startDate)) / GUN) : 0 })) };
    await d.from('urunler').upsert({
      anahtar, ulke: 'DE', ad, ornek_link: a.orn.linkUrl, gorsel_url: det?.gorsel || a.orn.gorsel, video_url: a.orn.video,
      magazalar: a.magazalar.slice(0, 10), magaza_sayisi: a.magazalar.length, aktif_reklam: a.reklam, son7: 0, ilk_reklam: a.ilk,
      puan: a.puan, puan_detay: { abd }, asama: 'abd', not_metni: `🇺🇸 ABD'de ${a.enUzunGun} gündür reklamda, ${a.reklam} reklam, ${a.magazalar.length} mağaza.`,
      son_islem: '🛒 Kontrol sırasında…', guncellendi: new Date().toISOString(),
      ...problemAlanlari(problemMap.get(a)!),
    }, { onConflict: 'anahtar' });
    // İlk ABD_ADAY (10) ürün otomatik kontrol zincirine girer; kalanlar "aday" olarak listede bekler (Detay'dan tek tuşla kontrol)
    if (sira++ < Number(process.env.ABD_ADAY || 10)) { const r = await zincirBaslat(anahtar); sonuclar.push(`${ad}${r.ok ? '' : ' (kontrol başlamadı)'}`); }
    else await d.from('urunler').update({ puan_detay: { abd: { ...abd, durum: 'aday' } }, son_islem: '⏸ Aday: henüz kontrol edilmedi.' }).eq('anahtar', anahtar);
  }
  await d.from('taramalar').update({ durum: 'bitti', bitti: new Date().toISOString(), reklam_sayisi: ham.length, maliyet_usd: Number(maliyet.toFixed(3)), ozet: { reklam: ham.length, aday: adaylar.length, problem_gecen: suzulen.length, secilen: sonuclar } }).eq('id', taramaId);
  return `ABD: ${ham.length} reklam, ${adaylar.length} aday; Almanya analizine giden: ${sonuclar.join(' · ') || 'yok'}`;
}

// Almanya reklam analizinin sonucuna göre boşluk / erken / geç kararı
export async function abdKarar(anahtar: string, s: AnalizSonuc, kelime = ''): Promise<string> {
  const d = db();
  const { data: u } = await d.from('urunler').select('puan_detay,puan').eq('anahtar', anahtar).single();
  const eski = (u?.puan_detay?.abd || {}) as AbdBilgi;
  const sonuc: 'bosluk' | 'erken' | 'gec' = s.karar === 'bos' || s.aktifReklamveren === 0 ? 'bosluk' : s.aktifReklamveren <= 3 && s.karar !== 'doymus' ? 'erken' : 'gec';
  const abd: AbdBilgi = { ...eski, durum: 'bitti', de: { karar: s.karar, satici: s.reklamveren, aktifSatici: s.aktifReklamveren, sonuc } };
  await d.from('urunler').update({
    puan_detay: { ...(u?.puan_detay || {}), abd }, son_islem: `${ABD_SONUC[sonuc][0]} (${s.aktifReklamveren} aktif satıcı, ${s.reklamveren} satıcı denemiş).`,
    guncellendi: new Date().toISOString(),
  }).eq('anahtar', anahtar);
  await (await import('./karar')).kararTetikle(anahtar);
  // Doymamışsa Amazon.de fiyatına da bak (asıl tuzak: reklam yok ama Amazon'da 12 €'ya satılıyor)
  if (sonuc !== 'gec' && kelime) { try { const { pazarBaslat, pazarSonuclari } = await import('./pazar'); if (!(await pazarSonuclari([anahtar])).has(anahtar)) await pazarBaslat(anahtar, kelime); } catch { /* opsiyonel */ } }
  return ABD_SONUC[sonuc][0];
}

// İlerleme çubuğu için: son ABD taramasının durumu (gerçek veri: Apify'daki reklam sayısı ve biten Almanya analizleri)
export type AbdDurum = { yuzde: number; metin: string; kalanDk: number | null } | null;
export async function abdDurum(): Promise<AbdDurum> {
  const d = db();
  const { data } = await d.from('taramalar').select('id,durum,basladi,apify_run_id,ozet,platform').in('platform', ['abd', 'tts']).order('basladi', { ascending: false }).limit(1);
  const t = data?.[0];
  if (!t || t.durum === 'hata') return null;
  const gecenDk = (Date.now() - Date.parse(t.basladi)) / 60_000;
  if (t.durum === 'basladi' || t.durum === 'isleniyor') {
    if (gecenDk > 60) return null;
    if (t.platform === 'tts') return { yuzde: Math.min(55, Math.round(5 + gecenDk * 12)), metin: '🇺🇸 TikTok Shop ABD en çok satanları okunuyor…', kalanDk: Math.max(1, Math.round(4 - gecenDk)) + 5 };
    const hedef = Math.max(1, (t.ozet?.kelimeler?.length || 8) * KELIME_BASINA);
    let adet = 0;
    const tok = process.env.APIFY_TOKEN;
    if (t.apify_run_id && tok) {
      try {
        const r = await fetch(`${API}/actor-runs/${encodeURIComponent(t.apify_run_id)}?token=${encodeURIComponent(tok)}`, { cache: 'no-store' });
        const ds = (await r.json())?.data?.defaultDatasetId;
        if (ds) adet = Number((await (await fetch(`${API}/datasets/${ds}?token=${encodeURIComponent(tok)}`, { cache: 'no-store' })).json())?.data?.itemCount || 0);
      } catch { /* tahmini göster */ }
    }
    const oran = Math.min(0.97, adet / hedef);
    const kalan = oran > 0.05 ? Math.round(gecenDk * (1 - oran) / oran) + 5 : null;
    if (t.durum === 'isleniyor') return { yuzde: 60, metin: '🇺🇸 ABD reklamları işleniyor, en güçlü ürünler seçiliyor…', kalanDk: 6 };
    return { yuzde: Math.round(5 + oran * 55), metin: `🇺🇸 ABD reklamları taranıyor: ${adet} / ${hedef} reklam`, kalanDk: kalan };
  }
  // Tarama bitti: seçilen ürünlerin Almanya analizleri
  if (gecenDk > 120) return null;
  const { data: us } = await d.from('urunler').select('puan_detay').eq('asama', 'abd').gte('guncellendi', t.basladi);
  const hepsi = (us || []).filter((u: any) => u.puan_detay?.abd && u.puan_detay.abd.durum !== 'aday');
  // İkinci kaynak: biten Almanya analiz kayıtları (ürün satırı gecikse bile ilerleme doğru görünsün)
  const { data: an } = await d.from('taramalar').select('ozet,durum').eq('platform', 'analiz').gte('basladi', t.basladi).in('durum', ['bitti', 'hata']);
  const anBiten = (an || []).filter((x: any) => x.ozet?.abd).length;
  const biten = Math.max(anBiten, hepsi.filter((u: any) => !['analiz', 'pazar'].includes(u.puan_detay.abd.durum)).length);
  if (!hepsi.length || biten >= hepsi.length) return null;
  return { yuzde: Math.round(60 + (biten / hepsi.length) * 40), metin: `🛒🇩🇪 Amazon + Almanya kontrolü: ${biten} / ${hepsi.length} ürün bitti`, kalanDk: Math.max(1, (hepsi.length - biten) * 2) };
}

// ABD/TikTok adayı zinciri (ucuzdan pahalıya): Amazon.de fiyat kontrolü (0,02 $) → geçerse Almanya reklam analizi (0,035 $).
// Amazon'da ucuz çıkan ürün için reklam analizine para harcanmaz.
export async function zincirBaslat(anahtar: string): Promise<{ ok: boolean; mesaj: string }> {
  const d = db();
  const { data: u } = await d.from('urunler').select('puan_detay').eq('anahtar', anahtar).maybeSingle();
  const abd = (u?.puan_detay?.abd || {}) as AbdBilgi;
  const { aramaKelimeleri } = await import('./aramaKelime');
  const { pazarBaslat } = await import('./pazar');
  const k = await aramaKelimeleri(anahtar);
  const r = await pazarBaslat(anahtar, k.de, { abdZincir: true } as any);
  await d.from('urunler').update({ puan_detay: { ...(u?.puan_detay || {}), abd: { ...abd, durum: r.ok ? 'pazar' : 'hata' } }, son_islem: r.ok ? '🛒 Amazon.de fiyatı kontrol ediliyor; uygunsa Almanya reklam analizi yapılacak…' : r.mesaj.slice(0, 300) }).eq('anahtar', anahtar);
  return r;
}

// Zincirin 2. halkası: Amazon sonucu geldi
export async function zincirDevam(anahtar: string, ucuz: boolean, etiket: string): Promise<string> {
  const d = db();
  const { data: u } = await d.from('urunler').select('ad,puan_detay').eq('anahtar', anahtar).maybeSingle();
  const abd = (u?.puan_detay?.abd || {}) as AbdBilgi;
  if (ucuz) {
    await d.from('urunler').update({ puan_detay: { ...(u?.puan_detay || {}), abd: { ...abd, durum: 'elendi' } }, son_islem: `⏭️ ${etiket}. Almanya reklam analizi yapılmadı.` }).eq('anahtar', anahtar);
    await (await import('./karar')).kararTetikle(anahtar);
    return 'elendi (Amazon ucuz)';
  }
  const { analizBaslat } = await import('./analiz');
  const r = await analizBaslat(String(u?.ad || anahtar), 'DE', { abd: anahtar, kelimeBasina: 30, maksKelime: 2 });
  await d.from('urunler').update({ puan_detay: { ...(u?.puan_detay || {}), abd: { ...abd, durum: r.ok ? 'analiz' : 'hata' } }, son_islem: r.ok ? `${etiket} · 🇩🇪 Almanya reklam analizi yapılıyor…` : r.mesaj.slice(0, 300) }).eq('anahtar', anahtar);
  if (!r.ok) await (await import('./karar')).kararTetikle(anahtar);
  return r.ok ? 'Almanya analizine gönderildi' : r.mesaj;
}

// POD'a uygun ürünler (kişiselleştirilmiş, baskılı): radarda problem çözen ürünlerden ayrılır, POD tarafına gider
export const POD = /(personali[sz](iert|ed)|personalised|custom(ized)?|individuell|wunschname|wunschtext|mit (dein|ihr|eure)\w* (name|namen|foto|bild|text)|namen?s?(tasse|kette|schild|kissen)|(tasse|becher|mug)s?\b|kaffeetasse|poster|leinwand|canvas|wandbild|kunstdruck|fotodruck|bilderrahmen|t-?shirt|hoodie|kapuzenpullover|sweatshirt|pullover|tank ?top|kissenbezug|fotokissen|fotodecke|kuscheldecke mit|fußmatte|fussmatte|türschild|tuerschild|aufkleber|sticker|handyh(ü|ue)lle|phone ?case|tote ?bag|jutebeutel|socken mit|stammbaum|sternenkarte|star ?map|haustierportr(ä|ae)t|pet portrait|family shirt|partnerlook)/i;
// Kişiye özel TAKI/HEDİYE (fotoğraflı bileklik, kolye, madalyon, gravürlü anahtarlık…) POD baskı değildir:
// POD radarı sadece tişört/hoodie/kupa/poster tarıyor; bunlar ana radarda kalmalı (Aralık 2026: Thermo-Fotoarmband kaçırıldı).
export const TAKI_HEDIYE = /(armband|armbänder|bracelet|halskette|kette\b|necklace|anh(ä|ae)nger|pendant|medaillon|locket|ring\b|ohrring|schl(ü|ue)sselanh(ä|ae)nger|keychain|projektion|gravur|engraved|thermo|lampe|nachtlicht|night ?light|3d ?kristall|crystal|puzzle|spieluhr|music ?box)/i;
export const podMu = (u: any) => {
  const t = `${u?.ad || ''} ${u?.problem_analiz?.urun_adi_de || ''} ${u?.problem_analiz?.urun_adi || ''}`;
  return POD.test(t) && !TAKI_HEDIYE.test(t);
};
