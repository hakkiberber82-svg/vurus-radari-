// Ürün analizi: elle girilen bir ürün için Meta Reklam Kütüphanesi'nde (aktif + durmuş reklamlar)
// "kim denedi, ne kadar sürdü, hâlâ dönüyor mu?" sorularını yanıtlar ve bir karar verir.
// Akış: analizBaslat (Claude Almanca arama kelimeleri üretir → Apify) → webhook → analizIsle.
import { db } from './db';
import { calistirmaBilgisi, veriCek } from './apify';
import { normalize, buyukMarkaMi, kelimeler as kelimeSeti, funnelMi } from './score';
import { shopifyMi, sinirli } from './shopify';
import { BUTCE } from './config';
import { aramaKelimeleriUret } from './ai';

const AKTOR = 'automation-lab~facebook-ads-library';
const API = 'https://api.apify.com/v2';
const KELIME_BASINA = 60;  // kelime başına en fazla reklam (aktif + durmuş)
const MAKS_KELIME = 4;

const uygulamaUrl = () => (process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '')).replace(/\/$/, '');
const GUN = 86_400_000;

export type Reklamveren = {
  ad: string; pageId: string; alanAdi: string; shopify: boolean | null; link: string; gorsel: string | null;
  reklam: number; aktif: number; ilk: string | null; son: string | null; enUzunGun: number; durdu: boolean; erisim: number | null;
};
export type AnalizSonuc = {
  karar: 'firsat' | 'tutuyor' | 'doymus' | 'tutmamis' | 'bos' | 'zayif';
  puan: number; neden: string[];
  toplamReklam: number; aktifReklam: number; reklamveren: number; aktifReklamveren: number; duranReklamveren: number;
  enUzunGun: number; ortancaGun: number; ilkReklam: string | null; son30Yeni: number; toplamErisim: number | null;
  reklamverenler: Reklamveren[];
  ornekler: { id: string; gorsel: string | null; baslik: string; sayfa: string; aktif: boolean; gun: number; link: string }[];
};

export const KARAR: Record<AnalizSonuc['karar'], [string, string, string]> = {
  firsat: ['🚀 Yükselişte – tren kalkmadan bin', 't-ok', 'Reklamlar uzun süre dönüyor ve yeni satıcılar giriyor, ama pazar henüz kalabalık değil.'],
  tutuyor: ['🟢 Tutuyor – kanıtlanmış ürün', 't-ok', 'En az bir satıcı 30 günden uzun süredir reklam veriyor: para kazandırdığına dair güçlü işaret.'],
  doymus: ['🟠 Doymuş – çok kalabalık', 't-est', 'Çok satıcı var ve pazar eski. Girilebilir ama farklılaşma ve iyi fiyat şart.'],
  tutmamis: ['🔴 Tutmamış – denenip bırakılmış', 't-bad', 'Satıcılar denemiş ama reklamları kısa sürede kapatmış. Büyük ihtimalle kârlı değil.'],
  zayif: ['🟡 Zayıf sinyal – izle', 't-est', 'Birkaç reklam var ama ne uzun süren ne de çoğalan bir kanıt yok.'],
  bos: ['⚪ Reklam yok – test edilmemiş', '', "DE'de bu ürüne reklam veren yok. Ya talep yok ya da fırsat; risk yüksek, küçük bir testle ölçülmeli."],
};

async function aylikHarcama(): Promise<number> {
  const ay = new Date(); ay.setUTCDate(1); ay.setUTCHours(0, 0, 0, 0);
  const { data } = await db().from('taramalar').select('maliyet_usd').gte('basladi', ay.toISOString());
  return (data || []).reduce((s: number, r: any) => s + Number(r.maliyet_usd || 0), 0);
}

// Link yapıştırıldıysa (ör. Facebook'tan gelen ?fbclid=… linki) ürün adını çıkar: Shopify'da /products/x.js, olmazsa linkteki ürün kısmı
async function linktenUrunAdi(s: string): Promise<string> {
  if (!/^https?:\/\//i.test(s)) return s;
  let u: URL; try { u = new URL(s); } catch { return s; }
  const handle = /\/products\/([^/?#]+)/.exec(u.pathname)?.[1];
  if (handle) {
    try {
      const r = await fetch(`${u.origin}/products/${handle}.js`, { signal: AbortSignal.timeout(10_000), headers: { 'User-Agent': 'Mozilla/5.0' } });
      if (r.ok) { const j = await r.json(); if (j?.title) return String(j.title); }
    } catch { /* linkteki ada düş */ }
    return decodeURIComponent(handle).replace(/[-_]+/g, ' ');
  }
  const son = u.pathname.split('/').filter(Boolean).pop() || '';
  return son.length >= 3 ? decodeURIComponent(son).replace(/[-_]+/g, ' ').replace(/\.\w+$/, '') : s;
}

export async function analizBaslat(sorgu: string, ulke = 'DE', opt: { otomatik?: string; abd?: string; kelimeBasina?: number; maksKelime?: number } = {}): Promise<{ ok: boolean; mesaj: string; id?: number }> {
  const kb = opt.kelimeBasina ?? KELIME_BASINA, mk = opt.maksKelime ?? MAKS_KELIME;
  sorgu = (await linktenUrunAdi(sorgu.trim())).slice(0, 200);
  if (sorgu.length < 3) return { ok: false, mesaj: 'Ürünü birkaç kelimeyle yaz (örn. "boydan korumalı şemsiye").' };
  const t = process.env.APIFY_TOKEN;
  if (!t) return { ok: false, mesaj: 'APIFY_TOKEN eksik.' };
  const url = uygulamaUrl();
  if (!url) return { ok: false, mesaj: 'APP_URL ortam değişkeni eksik.' };
  const tahmin = BUTCE.calistirmaUsd + mk * kb * BUTCE.reklamBasinaUsd;
  const harcama = await aylikHarcama();
  if (harcama + tahmin > BUTCE.aylikLimitUsd) return { ok: false, mesaj: `Aylık bütçe doldu (${harcama.toFixed(2)} $ / ${BUTCE.aylikLimitUsd} $).` };

  // Türkçe ya da Almanca girilen ürünü Almanya'da reklamlarda geçen Almanca arama kelimelerine çevir
  let aramalar: string[] = [];
  try { aramalar = await aramaKelimeleriUret(sorgu); } catch { /* yapay zekâ yoksa sorguyu olduğu gibi kullan */ }
  aramalar = [...new Set(aramalar.map(k => k.trim()).filter(Boolean))].slice(0, mk);
  if (!aramalar.length) aramalar = [sorgu];

  const d = db();
  const { data: tr, error } = await d.from('taramalar').insert({ ulke, durum: 'basladi', platform: 'analiz', ozet: { sorgu, kelimeler: aramalar, ...(opt.otomatik ? { otomatik: opt.otomatik } : {}), ...(opt.abd ? { abd: opt.abd } : {}) } }).select('id').single();
  if (error || !tr) return { ok: false, mesaj: `Kayıt açılamadı: ${error?.message}` };
  const webhook = `${url}/api/apify-webhook?secret=${encodeURIComponent(process.env.CRON_SECRET || '')}&tarama=${tr.id}&ulke=${ulke}&tur=analiz`;
  const webhooks = Buffer.from(JSON.stringify([{ eventTypes: ['ACTOR.RUN.SUCCEEDED', 'ACTOR.RUN.FAILED', 'ACTOR.RUN.TIMED_OUT', 'ACTOR.RUN.ABORTED'], requestUrl: webhook }])).toString('base64');
  try {
    const r = await fetch(`${API}/acts/${AKTOR}/runs?token=${encodeURIComponent(t)}&timeout=600&webhooks=${encodeURIComponent(webhooks)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        searchQueries: aramalar, country: ulke, activeStatus: 'all', mediaType: 'all', adType: 'all',
        searchType: 'keyword_unordered', sortBy: 'impressions', maxAds: kb, includeAdDetails: true,
      }),
    });
    if (!r.ok) throw new Error(`Apify ${r.status}: ${(await r.text()).slice(0, 300)}`);
    const j = await r.json();
    await d.from('taramalar').update({ apify_run_id: j.data.id }).eq('id', tr.id);
    return { ok: true, id: tr.id, mesaj: `Analiz başladı: ${aramalar.join(' · ')}. 3–8 dakika sürer.` };
  } catch (e: any) {
    await d.from('taramalar').update({ durum: 'hata', hata: String(e?.message || e).slice(0, 500), bitti: new Date().toISOString() }).eq('id', tr.id);
    return { ok: false, mesaj: String(e?.message || e) };
  }
}

const gunFark = (a: string, b: string) => Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / GUN));
const ortanca = (x: number[]) => { if (!x.length) return 0; const s = [...x].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

// Saf hesap: ham reklam listesinden karar çıkarır (test edilebilir)
export function analizHesapla(ham: any[], aramalar: string[], ulke: string, bugun = new Date().toISOString().slice(0, 10), shopify = new Map<string, boolean | null>()): AnalizSonuc {
  // Alakasız reklamları ayıkla: arama kelimelerinden en az birinin anlamlı bir kelimesi metinde geçmeli
  const anlamli = aramalar.map(k => [...kelimeSeti(k)]).filter(k => k.length);
  const gorulen = new Set<string>();
  const satirlar = ham.map(raw => {
    const r = normalize(raw, ulke);
    if (!r || gorulen.has(r.id)) return null;
    gorulen.add(r.id);
    const metin = `${r.baslik} ${r.metin} ${r.linkUrl}`.toLowerCase();
    if (anlamli.length && !anlamli.some(ks => ks.filter(w => metin.includes(w)).length >= (ks.length >= 3 ? 2 : 1))) return null;
    if (buyukMarkaMi(r)) return null;
    const bitis = r.aktif ? bugun : (typeof raw.endDate === 'string' ? raw.endDate.slice(0, 10) : r.startDate);
    const gun = r.startDate && bitis ? gunFark(r.startDate, bitis) : 0;
    return { r, gun, bitis };
  }).filter((x): x is NonNullable<typeof x> => !!x);

  const gruplar = new Map<string, typeof satirlar>();
  for (const s of satirlar) { const k = s.r.pageId || s.r.pageName; gruplar.set(k, [...(gruplar.get(k) || []), s]); }
  const reklamverenler: Reklamveren[] = [...gruplar.values()].map(g => {
    const ilk = g.map(s => s.r.startDate).filter(Boolean).sort()[0] || null;
    const son = g.map(s => s.bitis).filter(Boolean).sort().reverse()[0] || null;
    const aktif = g.filter(s => s.r.aktif).length;
    const orn = g.find(s => s.r.gorsel && !funnelMi(s.r.linkUrl)) || g[0];
    const erisimler = g.map(s => s.r.euErisim).filter((v): v is number => v != null);
    return {
      ad: orn.r.pageName || orn.r.alanAdi, pageId: orn.r.pageId, alanAdi: orn.r.alanAdi, shopify: shopify.get(orn.r.alanAdi) ?? null,
      link: orn.r.linkUrl, gorsel: orn.r.gorsel, reklam: g.reduce((t, s) => t + s.r.kopya, 0), aktif,
      ilk, son, enUzunGun: Math.max(0, ...g.map(s => s.gun)), durdu: aktif === 0, erisim: erisimler.length ? erisimler.reduce((a, b) => a + b, 0) : null,
    };
  }).sort((a, b) => b.aktif - a.aktif || b.enUzunGun - a.enUzunGun || b.reklam - a.reklam);

  const toplamReklam = satirlar.reduce((t, s) => t + s.r.kopya, 0);
  const aktifReklam = satirlar.filter(s => s.r.aktif).reduce((t, s) => t + s.r.kopya, 0);
  const aktifRv = reklamverenler.filter(r => !r.durdu);
  const duranRv = reklamverenler.filter(r => r.durdu);
  const enUzunGun = Math.max(0, ...satirlar.map(s => s.gun));
  const ortancaGun = ortanca(satirlar.map(s => s.gun));
  const ilkReklam = satirlar.map(s => s.r.startDate).filter(Boolean).sort()[0] || null;
  const sinir30 = new Date(Date.parse(bugun) - 30 * GUN).toISOString().slice(0, 10);
  const son30Yeni = satirlar.filter(s => s.r.startDate && s.r.startDate >= sinir30).length;
  const erisimler = satirlar.map(s => s.r.euErisim).filter((v): v is number => v != null);
  const toplamErisim = erisimler.length ? erisimler.reduce((a, b) => a + b, 0) : null;
  const pazarYasi = ilkReklam ? gunFark(ilkReklam, bugun) : 0;
  const uzunAktif = aktifRv.filter(r => r.enUzunGun >= 30).length;   // 30+ gündür reklamı dönen satıcı = kârlı işareti
  const kisaDuran = duranRv.filter(r => r.enUzunGun < 14).length;    // 2 haftadan kısa deneyip bırakan

  // Puan (0–100): dayanıklılık 35, aktif satıcı 20, yeni giriş 20, erişim 10, kalabalık cezası −15
  const neden: string[] = [];
  let puan = 0;
  puan += Math.min(35, Math.round(Math.min(enUzunGun, 90) / 90 * 25) + Math.min(10, uzunAktif * 5));
  puan += Math.min(20, aktifRv.length * 5);
  puan += Math.min(20, son30Yeni * 2);
  if (toplamErisim) puan += Math.min(10, Math.round(Math.log10(Math.max(1, toplamErisim)) * 2));
  if (aktifRv.length >= 8) puan -= Math.min(15, (aktifRv.length - 7) * 3);
  puan = Math.max(0, Math.min(100, puan));

  let karar: AnalizSonuc['karar'];
  if (!satirlar.length) karar = 'bos';
  else if (uzunAktif >= 1 && aktifRv.length >= 8 && pazarYasi > 180) karar = 'doymus';
  else if (uzunAktif >= 1 && son30Yeni >= 3 && aktifRv.length <= 7) karar = 'firsat';
  else if (uzunAktif >= 1) karar = 'tutuyor';
  else if (duranRv.length >= 2 && kisaDuran >= Math.ceil(duranRv.length / 2) && aktifRv.length === 0) karar = 'tutmamis';
  else karar = 'zayif';

  if (satirlar.length) {
    neden.push(`${reklamverenler.length} satıcı reklam vermiş; ${aktifRv.length} tanesi hâlâ aktif, ${duranRv.length} tanesi durmuş.`);
    neden.push(`En uzun süren reklam ${enUzunGun} gün${uzunAktif ? `; ${uzunAktif} satıcı 30+ gündür reklam veriyor` : '; 30 günü geçen aktif satıcı yok'}.`);
    if (kisaDuran) neden.push(`${kisaDuran} satıcı 2 haftadan kısa sürede reklamı kapatmış (tutmadı işareti).`);
    neden.push(`Son 30 günde ${son30Yeni} yeni reklam başlamış${son30Yeni >= 3 ? ' – ilgi artıyor' : ''}.`);
    if (ilkReklam) neden.push(`Bu üründe görülen ilk reklam: ${ilkReklam.split('-').reverse().join('.')} (${pazarYasi} gün önce).`);
  }

  const ornekler = [...satirlar].sort((a, b) => Number(b.r.aktif) - Number(a.r.aktif) || b.gun - a.gun).slice(0, 12)
    .map(s => ({ id: s.r.id, gorsel: s.r.gorsel, baslik: s.r.baslik || s.r.metin.slice(0, 90), sayfa: s.r.pageName, aktif: s.r.aktif, gun: s.gun, link: s.r.linkUrl }));

  return { karar, puan, neden, toplamReklam, aktifReklam, reklamveren: reklamverenler.length, aktifReklamveren: aktifRv.length, duranReklamveren: duranRv.length, enUzunGun, ortancaGun, ilkReklam, son30Yeni, toplamErisim, reklamverenler: reklamverenler.slice(0, 30), ornekler };
}

export async function analizIsle(taramaId: number, ulke: string, runId: string): Promise<string> {
  const d = db();
  const { data: t } = await d.from('taramalar').select('ozet').eq('id', taramaId).single();
  const ozet = (t?.ozet || {}) as any;
  await d.from('taramalar').update({ durum: 'isleniyor' }).eq('id', taramaId);
  const bilgi = await calistirmaBilgisi(runId);
  if (bilgi.durum !== 'SUCCEEDED') {
    await d.from('taramalar').update({ durum: 'hata', hata: `Apify durumu: ${bilgi.durum}`, bitti: new Date().toISOString(), maliyet_usd: bilgi.usd ?? 0 }).eq('id', taramaId);
    return `Apify başarısız: ${bilgi.durum}`;
  }
  const ham = await veriCek(bilgi.datasetId);
  const on = analizHesapla(ham, ozet.kelimeler || [ozet.sorgu || ''], ulke);
  // En önemli satıcıların Shopify olup olmadığını kontrol et (önbellekli)
  const alanlar = [...new Set(on.reklamverenler.slice(0, 15).map(r => r.alanAdi).filter(Boolean))];
  const shop = new Map<string, boolean | null>();
  if (alanlar.length) {
    const { data: bilinen } = await d.from('alan_adlari').select('alan_adi,shopify').in('alan_adi', alanlar);
    for (const b of bilinen || []) shop.set(b.alan_adi, b.shopify);
    const eksik = alanlar.filter(a => !shop.has(a));
    const s = await sinirli(eksik, 6, a => shopifyMi(a));
    const yaz = eksik.map((a, i) => ({ alan_adi: a, shopify: s[i], kontrol: new Date().toISOString() }));
    if (yaz.length) await d.from('alan_adlari').upsert(yaz);
    yaz.forEach(y => shop.set(y.alan_adi, y.shopify));
  }
  const sonuc = analizHesapla(ham, ozet.kelimeler || [ozet.sorgu || ''], ulke, undefined, shop);
  const maliyet = bilgi.usd ?? BUTCE.calistirmaUsd + ham.length * BUTCE.reklamBasinaUsd;
  await d.from('taramalar').update({ durum: 'bitti', bitti: new Date().toISOString(), reklam_sayisi: ham.length, maliyet_usd: maliyet, ozet: { ...ozet, sonuc } }).eq('id', taramaId);
  // ABD → Almanya boşluğu kararı
  if (ozet.abd) {
    const { abdKarar } = await import('./abd');
    return `${ozet.sorgu}: ${await abdKarar(String(ozet.abd), sonuc, String(ozet.kelimeler?.[0] || ozet.sorgu || ''))}`;
  }
  // Otomatik ekleme kapısı: sadece "Yükselişte" ve "Tutuyor" ürünler mağazaya eklenir
  if (ozet.otomatik) {
    const m = await otomatikKapi(String(ozet.otomatik), sonuc, taramaId, String(ozet.kelimeler?.[0] || ozet.sorgu || ''));
    return `${ozet.sorgu}: ${KARAR[sonuc.karar][0]} – ${m}`;
  }
  return `${ozet.sorgu}: ${KARAR[sonuc.karar][0]} (${sonuc.puan} puan, ${sonuc.reklamveren} satıcı)`;
}

const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

// Analizi Radar'a ürün olarak ekler: böylece kâr hesabı, tedarikçi, AI sayfa ve 🚀 mağazaya ekleme çalışır
export async function analiziRadaraEkle(id: number): Promise<{ ok: boolean; mesaj: string; anahtar?: string }> {
  const d = db();
  const { data: t } = await d.from('taramalar').select('ulke,ozet').eq('id', id).single();
  const o = (t?.ozet || {}) as any;
  const s = o.sonuc as AnalizSonuc | undefined;
  if (!t || !s) return { ok: false, mesaj: 'Analiz bitmemiş.' };
  const anahtar = `analiz:${slug(o.sorgu || String(id))}`;
  const en = s.reklamverenler.find(r => r.gorsel && r.shopify !== false) || s.reklamverenler.find(r => r.gorsel) || s.reklamverenler[0];
  const gorsel = en?.gorsel || s.ornekler.find(x => x.gorsel)?.gorsel || null;
  const asama = s.karar === 'firsat' ? 'peron' : s.karar === 'tutuyor' ? 'isiniyor' : s.karar === 'doymus' || s.karar === 'tutmamis' ? 'kalkti' : 'izleniyor';
  const { error } = await d.from('urunler').upsert({
    anahtar, ulke: t.ulke, ad: o.sorgu, ornek_link: en?.link || null, gorsel_url: gorsel,
    magazalar: s.reklamverenler.filter(r => !r.durdu).slice(0, 10).map(r => r.ad), magaza_sayisi: s.aktifReklamveren,
    aktif_reklam: s.aktifReklam, son7: 0, ilk_reklam: s.ilkReklam, toplam_erisim: s.toplamErisim, puan: s.puan, asama,
    not_metni: `Ürün analizinden eklendi: ${KARAR[s.karar][0]}`, guncellendi: new Date().toISOString(),
  }, { onConflict: 'anahtar' });
  if (error) return { ok: false, mesaj: error.message };
  return { ok: true, anahtar, mesaj: 'Radar\'a eklendi.' };
}

// Otomatik eklemede reklam analizinden geçen ürünü mağazaya gönderir (günlük kota: OTOMATIK_EKLE_ADET)
export const GECER_KARAR: AnalizSonuc['karar'][] = ['firsat', 'tutuyor'];
async function otomatikKapi(anahtar: string, s: AnalizSonuc, taramaId: number, kelime: string): Promise<string> {
  const d = db();
  const gecti = GECER_KARAR.includes(s.karar);
  const isaretle = (sonuc: string) => d.from('taramalar').select('ozet').eq('id', taramaId).single()
    .then(({ data }: any) => d.from('taramalar').update({ ozet: { ...(data?.ozet || {}), otomatik_sonuc: sonuc } }).eq('id', taramaId));
  if (!gecti) {
    await isaretle('zayif');
    await d.from('urunler').update({ son_islem: `⏭️ Otomatik ekleme atlandı: reklam analizi "${KARAR[s.karar][0]}" dedi.` }).eq('anahtar', anahtar);
    return 'atlandı (zayıf sinyal)';
  }
  {
    const { data: uu } = await d.from('urunler').select('ad,problem_analiz').eq('anahtar', anahtar).maybeSingle();
    const { tutmayanEslestir } = await import('./denenmis');
    const t = await tutmayanEslestir([String(uu?.problem_analiz?.urun_adi_de || uu?.ad || kelime)]);
    if (t.size) {
      await isaretle('tutmamis_tip');
      await d.from('urunler').update({ son_islem: `⏭️ Otomatik ekleme atlandı: Almanya'da denenip tutmamış ürün tipi (${t.get(0)}).` }).eq('anahtar', anahtar);
      return 'atlandı (denenip tutmamış ürün tipi)';
    }
  }
  const bugun = new Date(); bugun.setUTCHours(0, 0, 0, 0);
  const { data: bugunku } = await d.from('taramalar').select('ozet').eq('platform', 'analiz').gte('basladi', bugun.toISOString());
  const eklenen = (bugunku || []).filter((x: any) => x.ozet?.otomatik_sonuc === 'eklendi').length;
  const kota = Number(process.env.OTOMATIK_EKLE_ADET ?? 1);
  if (eklenen >= kota) { await isaretle('kota'); return 'güçlü ama bugünkü kota dolu (yarın tekrar denenir)'; }
  await isaretle('eklendi');
  // Son kapı: Amazon.de fiyat kontrolü (ucuzsa eklenmez; geçerse tedarikçi araması pazarIsle'den başlar)
  await d.from('urunler').update({ son_islem: `✅ Reklam analizi: ${KARAR[s.karar][0]}. Amazon.de fiyatı kontrol ediliyor…` }).eq('anahtar', anahtar);
  const { pazarBaslat } = await import('./pazar');
  const r = await pazarBaslat(anahtar, kelime, { otomatik: true, analizId: taramaId });
  if (!r.ok) {
    // Amazon kontrolü yapılamadıysa otomatik EKLEME YOK (eskiden kontrolsüz ekliyordu); yarın tekrar denenir
    await isaretle('pazar_hata');
    await d.from('urunler').update({ son_islem: `⏭️ Amazon.de kontrolü yapılamadı, otomatik eklenmedi: ${r.mesaj.slice(0, 200)}` }).eq('anahtar', anahtar);
    return 'eklenmedi (Amazon kontrolü yapılamadı)';
  }
  return 'Amazon.de fiyat kontrolüne gönderildi';
}
