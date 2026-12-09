// POD Radarı: T-shirt / hoodie reklamlarından hangi TEMALARIN satıldığını bulur.
// Tasarım kopyalanmaz; sadece tema (kime, hangi hobi/meslek, hangi vesile) ölçülür.
import { db, bugunStr, hepsiniCek } from './db';
import { taramaBaslat, veriCek, calistirmaBilgisi } from './apify';
import { normalize, buyukMarkaMi } from './score';
import { BUTCE } from './config';

export const POD_VARSAYILAN_KELIMELER = [
  'T-Shirt mit Spruch', 'Hoodie mit Spruch', 'personalisiertes T-Shirt', 'personalisierter Hoodie',
  'Shirt Geschenk für Papa', 'lustiges T-Shirt', 'Pullover mit Namen', 'Familien Shirts',
];

export type Kategori = 'kisi' | 'hobi' | 'meslek' | 'vesile' | 'stil';
export const KATEGORI_AD: Record<Kategori, string> = {
  kisi: 'Kime', hobi: 'Hobi / ilgi', meslek: 'Meslek', vesile: 'Vesile', stil: 'Stil',
};

// [tema adı (Türkçe), kategori, Almanca kalıp]
export const SOZLUK: [string, Kategori, RegExp][] = [
  ['Baba', 'kisi', /\b(papa|vater|vati|daddy|papi)s?\b/i],
  ['Anne', 'kisi', /\b(mama|mutter|mami|mom)s?\b/i],
  ['Dede', 'kisi', /\b(opa|opi|gro(ß|ss)vater)s?\b/i],
  ['Nine', 'kisi', /\b(oma|omi|gro(ß|ss)mutter)s?\b/i],
  ['Kardeş', 'kisi', /\b(bruder|schwester|geschwister|schwesterherz|br(ü|u)der)\b/i],
  ['Arkadaş', 'kisi', /\b(beste[n]? freundin(nen)?|freundinnen|best friends?|bff|kumpel|bros?)\b/i],
  ['Sevgili / eş', 'kisi', /\b(freund|partner(in)?|ehemann|ehefrau|(dein|deinen|mein|meinen) mann|(deine|meine) frau|p(ä|a)rchen|paar|liebling|schatz)\b/i],
  ['Çocuk', 'kisi', /\b(kind(er)?|sohn|tochter|baby|kids?)\b/i],
  ['Aile', 'kisi', /\b(familie|family|partnerlook|mini ?(&|und) ?me)\b/i],
  ['İş arkadaşı', 'kisi', /\b(kolleg(e|in|en)|b(ü|u)ro|team|chef(in)?)\b/i],
  ['Gelin / kaynana', 'kisi', /\b(schwieger\w*)\b/i],
  ['Köpek', 'hobi', /\b(hund\w*|dog|herrchen|frauchen)\b/i],
  ['Kedi', 'hobi', /\b(katze\w*|kater|cat)\b/i],
  ['At', 'hobi', /\b(pferd\w*|reiten|reiterin)\b/i],
  ['Balıkçılık', 'hobi', /\b(angeln|angler\w*|fisch\w*|karpfen)\b/i],
  ['Avcılık', 'hobi', /\b(jagd|j(ä|a)ger\w*|hirsch\w*)\b/i],
  ['Futbol', 'hobi', /\b(fu(ß|ss)ball\w*|kicker)\b/i],
  ['Dart', 'hobi', /\b(dart\w*)\b/i],
  ['Motosiklet', 'hobi', /\b(motorrad\w*|biker\w*)\b/i],
  ['Araba / traktör', 'hobi', /\b(auto|schrauber|traktor\w*|trecker|tuning)\b/i],
  ['Kamp / doğa', 'hobi', /\b(camping|camper|wandern|berg\w*|outdoor)\b/i],
  ['Bahçe', 'hobi', /\b(garten\w*|g(ä|a)rtner\w*)\b/i],
  ['Mangal', 'hobi', /\b(grill\w*|bbq)\b/i],
  ['Bira / şarap', 'hobi', /\b(bier|wein|prost|saufen)\b/i],
  ['Kahve tutkunu', 'hobi', /\b(kaffee(liebhaber|junkie|s(ü|u)chtig)\w*|coffee ?lover)\b/i],
  ['Oyun', 'hobi', /\b(gaming|gamer|zocken|playstation)\b/i],
  ['Spor / fitness', 'hobi', /\b(fitness|gym|laufen|radfahren|fahrrad|padel|tennis|golf|bowling|handball|volleyball)\b/i],
  ['Müzik', 'hobi', /\b(musik|gitarre|schlagzeug|festival)\b/i],
  ['Hemşire / bakım', 'meslek', /\b(pflege\w*|krankenschwester|krankenpfleger|altenpfleg\w*)\b/i],
  ['Usta / zanaat', 'meslek', /\b(handwerk\w*|elektriker|maurer|dachdecker|tischler|schreiner|mechaniker|kfz|installateur)\b/i],
  ['İtfaiye', 'meslek', /\b(feuerwehr\w*)\b/i],
  ['Polis', 'meslek', /\b(polizei|polizist\w*)\b/i],
  ['Öğretmen', 'meslek', /\b(lehrer\w*|erzieher\w*|kita)\b/i],
  ['Tır şoförü', 'meslek', /\b(lkw|trucker|fernfahrer|berufskraftfahrer)\b/i],
  ['Çiftçi', 'meslek', /\b(bauer|landwirt\w*|bäuerin)\b/i],
  ['Fachkräftemangel / ofis esprisi', 'meslek', /\b(fachkr(ä|a)ft\w*|feierabend|montag|arbeit)\b/i],
  ['Emekli', 'meslek', /\b(rente|rentner\w*|ruhestand|pension\w*)\b/i],
  ['Noel', 'vesile', /\b(weihnacht\w*|xmas|advent|nikolaus)\b/i],
  ['Doğum günü', 'vesile', /\b(geburtstag\w*|birthday)\b/i],
  ['Babalar günü', 'vesile', /\b(vatertag)\b/i],
  ['Anneler günü', 'vesile', /\b(muttertag)\b/i],
  ['Sevgililer günü', 'vesile', /\b(valentin\w*)\b/i],
  ['Düğün / JGA', 'vesile', /\b(hochzeit|jga|junggesell\w*|braut|br(ä|a)utigam)\b/i],
  ['Mezuniyet / Abi', 'vesile', /\b(abi|abitur|abschluss|einschulung)\b/i],
  ['Doğum / hamilelik', 'vesile', /\b(schwanger\w*|geburt|baby ?shower|werdende)\b/i],
  ['Oktoberfest / karnaval', 'vesile', /\b(oktoberfest|wiesn|karneval|fasching)\b/i],
  ['İsimli / kişisel', 'stil', /\b(personalisier\w*|individuell\w*|mit (deinem |eurem )?namen?|wunschname|namen)\b/i],
  ['Fotoğraflı', 'stil', /\b(foto\w*|kinderfotos?|eurem bild|deinem bild)\b/i],
  ['Espri / söz', 'stil', /\b(spruch|spr(ü|u)che|lustig\w*|witzig\w*|humor)\b/i],
  ['Retro / vintage', 'stil', /\b(retro|vintage|90er|80er)\b/i],
  ['Yöresel / memleket', 'stil', /\b(heimat\w*|ostblock|ruhrpott|bayern|sachsen|emsland|norddeutsch\w*|kiez|flagge\w*)\b/i],
];

export function podTemalari(metin: string): { ad: string; kat: Kategori }[] {
  const out: { ad: string; kat: Kategori }[] = [];
  for (const [ad, kat, re] of SOZLUK) if (re.test(metin)) out.push({ ad, kat });
  return out;
}

export function urunTipi(metin: string): string | null {
  if (/\b(hoodie|kapuzen\w*|pullover|pulli|sweat\w*)\b/i.test(metin)) return 'Hoodie';
  if (/\b(t-?shirts?|shirts?|tee|oberteil)\b/i.test(metin)) return 'T-Shirt';
  if (/\b(tasse|becher|mug)\b/i.test(metin)) return 'Tasse';
  if (/\b(socken|kissen|decke|poster|leinwand|schl(ü|u)sselanh(ä|a)nger|kerze)\b/i.test(metin)) return 'Diğer';
  return null;
}

// POD kapısı: sadece gerçekten baskılı tişört/hoodie/tasa satan reklamlar.
// Takviye, gadget, funnel (try./get. alt alan adları) ve sadece "shirt" kelimesi geçen alakasız reklamlar elenir.
const POD_SINYAL = /\b(personalisier\w*|individuell\w*|bedruck\w*|aufdruck|druck|motiv\w*|spruch|spr(ü|u)che|design\w*|mit (deinem |eurem |ihrem )?namen?|wunschname|wunschtext|unisex|baumwolle|oversize\w*|geschenkidee|r(ü|u)ckendruck|auf dem r(ü|u)cken|frontprint|backprint)\b/i;
const URUN_YOLU = /\/products\/[^/?#]*(shirt|hoodie|pullover|pulli|sweat|tasse|becher|tee)/i;
const POD_DEGIL = /\b(kapsel\w*|gummies|tabletten|nahrungserg(ä|a)nzung|libido|potenz|abnehm\w*|di(ä|a)t|stimmung|schlafzimmer|cubes|serum|creme|haarausfall|gelenk\w*|schmerz\w*|stromausfall|powerbank|klima\w*|ventilator|staubsauger|ladeger(ä|a)t)\b/i;
const FUNNEL_HOST = /^(try|get|go|join|offer|angebot|lp)\./i;

export function podMu(metin: string, link?: string | null): boolean {
  let host = '', yol = '';
  try { if (link) { const u = new URL(link); host = u.hostname.replace(/^www\./, ''); yol = u.pathname; } } catch { /* yoksay */ }
  if (FUNNEL_HOST.test(host)) return false;
  if (POD_DEGIL.test(metin)) return false;
  if (URUN_YOLU.test(yol)) return true;
  return !!urunTipi(metin) && urunTipi(metin) !== 'Diğer' && POD_SINYAL.test(metin);
}

const uygulamaUrl = () => (process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '')).replace(/\/$/, '');

export async function podKelimeleri(ulke: string): Promise<string[]> {
  const { data } = await db().from('kelimeler').select('kelime').eq('ulke', ulke).eq('tur', 'pod').eq('aktif', true);
  const k = (data || []).map((x: any) => String(x.kelime));
  return k.length ? k : POD_VARSAYILAN_KELIMELER;
}

export async function podBaslat(ulke = 'DE'): Promise<{ ok: boolean; mesaj: string }> {
  if (process.env.POD_KAPALI === '1') return { ok: false, mesaj: 'POD taraması kapalı (POD_KAPALI=1).' };
  const url = uygulamaUrl();
  if (!url) return { ok: false, mesaj: 'APP_URL ortam değişkeni eksik.' };
  const d = db();
  const kelimeler = (await podKelimeleri(ulke)).slice(0, 10);
  const basina = 30;
  const ay = new Date(); ay.setUTCDate(1); ay.setUTCHours(0, 0, 0, 0);
  const { data: h } = await d.from('taramalar').select('maliyet_usd').gte('basladi', ay.toISOString());
  const harcama = (h || []).reduce((s: number, x: any) => s + Number(x.maliyet_usd || 0), 0);
  const tahmin = BUTCE.calistirmaUsd + kelimeler.length * basina * BUTCE.reklamBasinaUsd;
  if (harcama + tahmin > BUTCE.aylikLimitUsd) return { ok: false, mesaj: `Aylık bütçe doldu (${harcama.toFixed(2)} $). POD taraması yapılmadı.` };
  const { data: t, error } = await d.from('taramalar').insert({ ulke, durum: 'basladi', platform: 'pod', ozet: { kelime: kelimeler.length + ' POD kelimesi' } }).select('id').single();
  if (error || !t) return { ok: false, mesaj: `Tarama kaydı açılamadı: ${error?.message}` };
  const webhook = `${url}/api/apify-webhook?secret=${encodeURIComponent(process.env.CRON_SECRET || '')}&tarama=${t.id}&ulke=${ulke}&tur=pod`;
  try {
    const { runId } = await taramaBaslat({ ulke, dil: 'de', sayfaIdleri: [], kelimeler, magazaBasina: basina, kelimeBasina: basina }, webhook);
    await d.from('taramalar').update({ apify_run_id: runId }).eq('id', t.id);
    return { ok: true, mesaj: `POD taraması başladı (${kelimeler.length} kelime). Sonuç 5–10 dakikada gelir.` };
  } catch (e: any) {
    await d.from('taramalar').update({ durum: 'hata', hata: String(e?.message || e).slice(0, 500), bitti: new Date().toISOString() }).eq('id', t.id);
    return { ok: false, mesaj: String(e?.message || e) };
  }
}

export async function podIsle(taramaId: number, ulke: string, runId: string): Promise<string> {
  const d = db();
  const bugun = bugunStr();
  const bilgi = await calistirmaBilgisi(runId);
  if (bilgi.durum !== 'SUCCEEDED') {
    await d.from('taramalar').update({ durum: 'hata', hata: `Apify durumu: ${bilgi.durum}`, bitti: new Date().toISOString(), maliyet_usd: bilgi.usd ?? 0 }).eq('id', taramaId);
    return `POD çalıştırması başarısız: ${bilgi.durum}`;
  }
  const ham = await veriCek(bilgi.datasetId);
  const satirlar: any[] = [];
  const gorulen = new Set<string>();
  for (const raw of ham) {
    const r = normalize(raw, ulke);
    if (!r || gorulen.has(r.id) || buyukMarkaMi(r)) continue;
    const metin = `${r.baslik} ${r.metin} ${r.linkUrl}`;
    if (!podMu(`${r.baslik} ${r.metin}`, r.linkUrl)) continue; // POD değil (takviye, gadget, funnel vb.)
    const tip = urunTipi(metin) || 'T-Shirt';
    gorulen.add(r.id);
    satirlar.push({
      ad_archive_id: r.id, ulke, page_id: r.pageId, page_name: r.pageName, alan_adi: r.alanAdi || null,
      link_url: r.linkUrl || null, baslik: r.baslik, metin: r.metin.slice(0, 1000), gorsel_url: r.gorsel,
      start_date: r.startDate, aktif: r.aktif, urun_tipi: tip,
      temalar: podTemalari(metin).map(t => `${t.kat}:${t.ad}`), son_goruldu: bugun,
      eu_erisim: r.euErisim ?? null, kopya: r.kopya || 1,
    });
  }
  // ilk_goruldu sadece yeni reklamlarda yazılır
  const idler = satirlar.map(s => s.ad_archive_id);
  const eski = new Set<string>();
  const eskiErisim = new Map<string, number | null>();
  for (let i = 0; i < idler.length; i += 200) {
    const { data, error } = await d.from('pod_reklamlar').select('ad_archive_id,eu_erisim').in('ad_archive_id', idler.slice(i, i + 200));
    const veri = error ? (await d.from('pod_reklamlar').select('ad_archive_id').in('ad_archive_id', idler.slice(i, i + 200))).data : data;
    for (const x of (veri || []) as any[]) { eski.add(x.ad_archive_id); eskiErisim.set(x.ad_archive_id, x.eu_erisim ?? null); }
  }
  // Ölçeklenme: bir önceki taramadaki erişim saklanır (erişim artışı = reklama para basılıyor)
  for (const x of satirlar) if (eskiErisim.get(x.ad_archive_id) != null && eskiErisim.get(x.ad_archive_id) !== x.eu_erisim) x.onceki_erisim = eskiErisim.get(x.ad_archive_id);
  for (const s of satirlar) if (!eski.has(s.ad_archive_id)) s.ilk_goruldu = bugun;
  // Toplu upsert'te satırların sütunları aynı olmalı: yeni (ilk_goruldu var) ve eski reklamlar ayrı yazılır,
  // yoksa eski satırların ilk_goruldu alanı null gönderilir ve not-null kuralı patlar.
  const yeniler = satirlar.filter(x => !eski.has(x.ad_archive_id));
  const eskiler = satirlar.filter(x => eski.has(x.ad_archive_id)).map(({ ilk_goruldu, ...x }: any) => x);
  // Sütun takımları aynı olsun: onceki_erisim sadece bazı satırlarda var → ayrı gruplara böl
  const ayir = (g: any[]) => [g.filter(x => 'onceki_erisim' in x), g.filter(x => !('onceki_erisim' in x))];
  for (const grup of [...ayir(yeniler), ...ayir(eskiler)]) for (let i = 0; i < grup.length; i += 200) {
    let { error } = await d.from('pod_reklamlar').upsert(grup.slice(i, i + 200), { onConflict: 'ad_archive_id' });
    // migration_pod_erisim.sql henüz çalışmadıysa erişim alanları olmadan yaz
    if (error && /eu_erisim|onceki_erisim|kopya/.test(error.message)) ({ error } = await d.from('pod_reklamlar').upsert(grup.slice(i, i + 200).map(({ eu_erisim, onceki_erisim, kopya, ...x }: any) => x), { onConflict: 'ad_archive_id' }));
    if (error) throw new Error('pod_reklamlar: ' + error.message);
  }
  // 4 gündür görülmeyenler kapandı say
  const sinir = new Date(Date.now() - 4 * 86_400_000).toISOString().slice(0, 10);
  await d.from('pod_reklamlar').update({ aktif: false }).eq('ulke', ulke).eq('aktif', true).lt('son_goruldu', sinir);
  const ozet = { kelime: 'POD', reklam: ham.length, pod_reklam: satirlar.length, yeni: satirlar.length - eski.size };
  await d.from('taramalar').update({ durum: 'bitti', bitti: new Date().toISOString(), reklam_sayisi: ham.length, maliyet_usd: Number((bilgi.usd ?? ham.length * BUTCE.reklamBasinaUsd).toFixed(3)), ozet }).eq('id', taramaId);
  return `POD: ${ham.length} reklam, ${satirlar.length} POD, ${ozet.yeni} yeni`;
}

// ---------- Tema istatistikleri (sayfa için) ----------
export type TemaSatiri = {
  anahtar: string; ad: string; kat: Kategori; magaza: number; aktif: number; yeni7: number;
  enEskiGun: number; durum: 'yukseliyor' | 'kanitli' | 'yeni' | 'izleniyor'; puan: number; magazalar: string[];
  firsat: number; karar: 'simdi' | 'kanitli' | 'kalabalik' | 'izle';
  tipEn: string | null; stilEn: string | null; vesileEn: string | null; ornekGorsel: string | null;
  gorseller: string[];
  magazaListesi: { ad: string; alan: string | null; reklam: number; gun: number; link: string | null }[];
};

export const KARAR_AD: Record<TemaSatiri['karar'], string> = {
  simdi: '🟢 Şimdi gir', kanitli: '🔵 Kanıtlı, gir', kalabalik: '🔴 Kalabalık', izle: '⚪ İzle',
};

// Rakip mağazalar: en çok reklam veren ve en uzun süredir yayında olan önce; ürün sayfası linkiyle.
const temizLink = (u?: string | null): string | null => {
  if (!u || !/^https?:\/\//.test(u)) return null;
  try { const x = new URL(u); x.search = ''; x.hash = ''; return x.toString(); } catch { return null; }
};
function magazaSirala(liste: any[], gun: (s?: string | null) => number) {
  const m = new Map<string, { ad: string; alan: string | null; reklam: number; gun: number; link: string | null }>();
  for (const r of liste) {
    const k = r.alan_adi || r.page_name;
    const e = m.get(k) || { ad: r.page_name, alan: r.alan_adi || null, reklam: 0, gun: 0, link: null };
    e.reklam++;
    e.gun = Math.max(e.gun, gun(r.start_date));
    const l = temizLink(r.link_url);
    if (l && (!e.link || (/\/products\//.test(l) && !/\/products\//.test(e.link)))) e.link = l;
    m.set(k, e);
  }
  return [...m.values()].sort((a, b) => b.reklam - a.reklam || b.gun - a.gun).slice(0, 6);
}

const enCok = (xs: (string | null | undefined)[]): string | null => {
  const m = new Map<string, number>();
  for (const x of xs) if (x) m.set(x, (m.get(x) || 0) + 1);
  let en: string | null = null, n = 0;
  for (const [k, v] of m) if (v > n) { en = k; n = v; }
  return en;
};

export async function temaIstatistikleri(ulke: string, tip: string | null): Promise<{ temalar: TemaSatiri[]; kombolar: TemaSatiri[]; firsatlar: TemaSatiri[]; toplam: number; sonTarih: string | null }> {
  let q = db().from('pod_reklamlar').select('ad_archive_id,page_name,alan_adi,start_date,ilk_goruldu,son_goruldu,aktif,temalar,urun_tipi,gorsel_url,link_url,baslik,metin').eq('ulke', ulke).eq('aktif', true);
  if (tip) q = q.eq('urun_tipi', tip);
  const rs: any[] = (await hepsiniCek((a, b) => q.range(a, b), 5000)).filter((r: any) => podMu(`${r.baslik || ''} ${r.metin || ''}`, r.link_url));
  const bugun = Date.now();
  const gun = (s?: string | null) => (s ? Math.floor((bugun - Date.parse(s)) / 86_400_000) : 0);
  const topla = (anahtarlar: (r: any) => string[]) => {
    const m = new Map<string, any[]>();
    for (const r of rs) for (const a of anahtarlar(r)) (m.get(a) || m.set(a, []).get(a)!).push(r);
    const out: TemaSatiri[] = [];
    for (const [anahtar, liste] of m) {
      const mag = [...new Set(liste.map(r => r.alan_adi || r.page_name))];
      if (liste.length < 2) continue;
      const yeni7 = liste.filter(r => gun(r.start_date) <= 7).length;
      const enEskiGun = Math.max(...liste.map(r => gun(r.start_date)));
      const durum: TemaSatiri['durum'] =
        yeni7 >= 3 && mag.length >= 2 ? 'yukseliyor' :
        enEskiGun >= 60 && mag.length >= 3 ? 'kanitli' :
        enEskiGun <= 14 ? 'yeni' : 'izleniyor';
      const puan = Math.round(Math.min(30, mag.length * 5) + Math.min(30, yeni7 * 4) + Math.min(25, enEskiGun / 6) + Math.min(15, liste.length));
      const [kat, ad] = anahtar.includes(' + ') ? ['kisi', anahtar] : anahtar.split(':');
      // Fırsat = kanıtlanmış talep + yükseliş − rekabet. Tatlı nokta: 2–6 mağaza.
      const m = mag.length;
      const rekabet = m <= 1 ? -15 : m <= 6 ? 20 : m <= 9 ? 0 : -25;
      const firsat = Math.round(Math.min(35, enEskiGun / 3) + Math.min(30, yeni7 * 6) + rekabet + Math.min(15, liste.length * 1.5));
      const karar: TemaSatiri['karar'] = m >= 10 ? 'kalabalik' : yeni7 >= 2 && m >= 2 ? 'simdi' : enEskiGun >= 30 && m >= 2 ? 'kanitli' : 'izle';
      const tumT = liste.flatMap(r => (r.temalar || []) as string[]);
      out.push({
        anahtar, ad: anahtar.includes(' + ') ? anahtar : ad, kat: kat as Kategori, magaza: m, aktif: liste.length, yeni7, enEskiGun, durum, puan, magazalar: mag.slice(0, 8),
        firsat, karar,
        tipEn: enCok(liste.map(r => r.urun_tipi)),
        stilEn: enCok(tumT.filter(t => t.startsWith('stil:')).map(t => t.slice(5))),
        vesileEn: enCok(tumT.filter(t => t.startsWith('vesile:')).map(t => t.slice(7))),
        ornekGorsel: liste.find(r => r.gorsel_url)?.gorsel_url || null,
        magazaListesi: magazaSirala(liste, gun),
        gorseller: (() => {
          const g: string[] = []; const m = new Set<string>();
          for (const r of liste) { const k = r.alan_adi || r.page_name; if (r.gorsel_url && !m.has(k)) { m.add(k); g.push(r.gorsel_url); } if (g.length >= 3) break; }
          return g;
        })(),
      });
    }
    return out.sort((a, b) => b.puan - a.puan);
  };
  const temalar = topla(r => (r.temalar || []) as string[]);
  // Kombinasyon: kişi × (hobi | meslek)  → "Baba + Balıkçılık"
  const kombolar = topla(r => {
    const t = (r.temalar || []) as string[];
    const kisi = t.filter(x => x.startsWith('kisi:')).map(x => x.slice(5));
    const ilgi = t.filter(x => x.startsWith('hobi:') || x.startsWith('meslek:')).map(x => x.split(':')[1]);
    return kisi.flatMap(k => ilgi.map(i => `${k} + ${i}`));
  });
  // Odak listesi: sadece NİŞ olanlar (hobi, meslek, kişi+ilgi). "Anne", "Espri" gibi genel temalar niş değildir.
  const nisler = [...kombolar, ...temalar.filter(t => t.kat === 'hobi' || t.kat === 'meslek')]
    .filter(t => t.karar !== 'izle' || t.magaza >= 2)
    .sort((a, b) => b.firsat - a.firsat);
  const firsatlar: TemaSatiri[] = [];
  const kullanilan = new Set<string>();
  for (const n of nisler) {
    const ilgi = n.ad.includes(' + ') ? n.ad.split(' + ')[1] : n.ad;
    if (n.karar === 'kalabalik' || kullanilan.has(ilgi)) continue; // aynı hobiyi iki kez gösterme
    kullanilan.add(ilgi);
    firsatlar.push(n);
    if (firsatlar.length >= 5) break;
  }
  const sonTarih = rs.reduce((m: string | null, r: any) => (!m || r.son_goruldu > m ? r.son_goruldu : m), null);
  return { temalar, kombolar, firsatlar, toplam: rs.length, sonTarih };
}

export async function temaReklamlari(ulke: string, anahtar: string, tip: string | null) {
  let q = db().from('pod_reklamlar').select('*').eq('ulke', ulke).eq('aktif', true);
  if (tip) q = q.eq('urun_tipi', tip);
  if (anahtar.includes(' + ')) {
    const [k, i] = anahtar.split(' + ');
    q = q.contains('temalar', [`kisi:${k}`]);
    const rs: any[] = (await hepsiniCek((a, b) => q.range(a, b), 2000)).filter((r: any) => podMu(`${r.baslik || ''} ${r.metin || ''}`, r.link_url));
    // En uzun süredir yayında olan (hâlâ aktif) reklam önce: para kazandırmasa çoktan kapatılırdı
    return rs.filter(r => (r.temalar || []).some((t: string) => t.endsWith(':' + i) && !t.startsWith('kisi:'))).sort((a, b) => String(a.start_date || '9').localeCompare(String(b.start_date || '9')));
  }
  q = q.contains('temalar', [anahtar]);
  const rs: any[] = (await hepsiniCek((a, b) => q.range(a, b), 2000)).filter((r: any) => podMu(`${r.baslik || ''} ${r.metin || ''}`, r.link_url));
  return rs.sort((a, b) => String(a.start_date || '9').localeCompare(String(b.start_date || '9')));
}
