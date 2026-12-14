// 📸 Instagram reels → ÜRÜN. İki yol:
// 1) Elle: kullanıcı bir reel/post linki yapıştırır → videonun yazısı + kapak görseli okunur → ürün çıkarılır → radara (asama 'ig')
//    → problem puanı + Amazon.de kontrolü + tedarikçi araması otomatik başlar. Ürüne OTOMATİK EKLEME YOK; karar kullanıcıda.
// 2) Otomatik: "Kommentiere LINK" tarzı organik ürün reels'leri anahtar kelimeyle taranır (webhook tur=igk) → aynı akış.
import { db } from './db';
import { calistirmaBilgisi, veriCek } from './apify';

const API = 'https://api.apify.com/v2';
const GUN = 86_400_000;
const uygulamaUrl = () => (process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '')).replace(/\/$/, '');
export const IG_KELIMELER = ['kommentiere link', 'schreib link', 'link in bio produkt', 'amazon fundstück', 'haushalt gadget', 'genialer helfer', 'gadget küche', 'must have produkt'];

type Reel = { kod: string; url: string; yazi: string; kapak: string | null; izlenme: number; begeni: number; sahip: string; tarih: string | null; yorum: YorumSinyal };
type YorumSinyal = { toplam: number; ornek: number; niyet: number; tahmin: number; kelime: string | null };

// 🛒 Satın alma niyeti: "nereden alırım / link / preis" yorumları ve "Kommentiere WARM" çağrısına gelen kelime yorumları.
// "Çok güzel 😍" talep DEĞİLDİR; sadece almak isteyenlerin yorumları sayılır.
const NIYET = /(\blink+\w*|wo (kann|gibt|bekomm|kauf)|woher|where (can|do|to|is)|how much|preis|price|kosten|kaufen|bestell|haben will|will (ich|das|haben)|ich will|i want|i need|need (this|it|one|that)|brauch|want (this|one|it)|\binfo\b|\bdm\b|\bshop\b|\bsend\b|kommentiert)/i;
function yorumSinyali(p: any, yazi: string): YorumSinyal {
  const kelime = /(?:kommentiere|kommentier|schreib|comment|type)\s*[„"“'»]?\s*([A-Za-zÄÖÜäöüß]{2,15})/i.exec(yazi)?.[1]?.toLowerCase() || null;
  const yorumlar: string[] = (p.latestComments || p.comments || []).map((c: any) => String(c?.text || c || '')).filter(Boolean);
  const toplam = Number(p.commentsCount ?? yorumlar.length ?? 0);
  const niyet = yorumlar.filter(t => (kelime && t.trim().toLowerCase().replace(/[^a-zäöüß]/g, '') === kelime) || NIYET.test(t)).length;
  const tahmin = yorumlar.length ? Math.round((niyet / yorumlar.length) * toplam) : 0;
  return { toplam, ornek: yorumlar.length, niyet, tahmin, kelime };
}
const reelYap = (p: any): Reel => ({
  kod: String(p.shortCode || p.id || ''), url: String(p.url || (p.shortCode ? `https://www.instagram.com/reel/${p.shortCode}/` : '')),
  yazi: String(p.caption || '').slice(0, 1200), kapak: p.displayUrl || p.thumbnailUrl || p.images?.[0] || null,
  izlenme: Number(p.videoPlayCount ?? p.videoViewCount ?? 0), begeni: Number(p.likesCount ?? 0), sahip: String(p.ownerUsername || ''), tarih: p.timestamp || null,
  yorum: yorumSinyali(p, String(p.caption || '')),
});

// Reel yazılarından satılabilir fiziksel ürünü çıkar (tek ucuz model çağrısı)
async function urunleriCikar(reeller: Reel[]): Promise<Map<number, { ad_de: string; ad_en: string; arama_de: string }>> {
  const { claudeJson } = await import('./ai');
  const r = await claudeJson<{ urunler: { no: number; urun: boolean; ad_de: string; ad_en: string; arama_de: string }[] }>(
    'Instagram reel açıklamalarından, videoda tanıtılan SATILABİLİR FİZİKSEL ÜRÜNÜ çıkar. Tarif, kişisel vlog, hizmet, uygulama, kurs, kozmetik/takviye/ilaç, marka ürünü (Dyson, Apple…) ise urun=false. ad_de: kısa Almanca ürün adı; ürünü sıradan kategoriden AYIRAN özelliği mutlaka içersin (ör. sadece "Regenschirm" DEĞİL "Ganzkörper-Regenschirm mit Vorhang"; "Wäscheständer" DEĞİL "Faltbarer Wandwäscheständer"), ad_en: aynı özgüllükte İngilizce (AliExpress araması için), arama_de: aynı özgüllükte Amazon.de arama kelimesi. Karakter/marka adlarını (Grinch, Disney, Marvel vb.) ürün adına YAZMA; bunlar telifli tasarımdır, sadece ürün tipini yaz.',
    reeller.map((x, i) => `#${i} (@${x.sahip}, ${x.izlenme} izlenme): ${x.yazi.replace(/\s+/g, ' ').slice(0, 500)}`).join('\n'),
    { type: 'object', properties: { urunler: { type: 'array', items: { type: 'object', properties: { no: { type: 'integer' }, urun: { type: 'boolean' }, ad_de: { type: 'string' }, ad_en: { type: 'string' }, arama_de: { type: 'string' } }, required: ['no', 'urun', 'ad_de', 'ad_en', 'arama_de'] } } }, required: ['urunler'] },
    3000, process.env.ANTHROPIC_HIZLI_MODEL || 'claude-haiku-5-5');
  const m = new Map<number, { ad_de: string; ad_en: string; arama_de: string }>();
  for (const u of r.urunler || []) if (u.urun && reeller[u.no] && u.ad_de) m.set(u.no, u);
  return m;
}

// Reel → radar ürünü (+ problem puanı); döner: anahtar
async function radaraKoy(x: Reel, u: { ad_de: string; ad_en: string; arama_de: string }, elle: boolean): Promise<string> {
  const d = db();
  const anahtar = `ig:${x.kod}`.slice(0, 200);
  let gorsel: string | null = null;
  if (x.kapak) { try { const { gorselKaydet } = await import('./ai'); gorsel = await gorselKaydet(x.kapak, `ig/${x.kod}.jpg`); } catch { gorsel = x.kapak; } }
  const { problemAnaliziUret } = await import('./ai');
  const { problemAlanlari } = await import('./problem');
  const pr = (await problemAnaliziUret([{ no: 0, ad: `${u.ad_de} (${u.ad_en})`, reklamlar: [x.yazi.slice(0, 600)] }]).catch(() => []))[0];
  const yas = x.tarih ? Math.round((Date.now() - Date.parse(x.tarih)) / GUN) : null;
  await d.from('urunler').upsert({
    anahtar, ulke: 'DE', ad: u.ad_de.slice(0, 140), ornek_link: x.url, gorsel_url: gorsel, magazalar: [], magaza_sayisi: 0, aktif_reklam: 0, son7: 0,
    asama: 'ig', puan: Math.min(95, 40 + Math.round(Math.log10(Math.max(10, x.izlenme)) * 9) + Math.min(15, Math.round(Math.log10(Math.max(1, x.yorum.tahmin)) * 6))),
    puan_detay: { ig: { url: x.url, izlenme: x.izlenme, begeni: x.begeni, sahip: x.sahip, yas, ad_en: u.ad_en, arama_de: u.arama_de, elle, yorum: x.yorum } },
    not_metni: `📸 Instagram @${x.sahip}: ${x.izlenme ? `${Math.round(x.izlenme / 1000)}B izlenme` : ''}${x.begeni ? ` · ${x.begeni} beğeni` : ''}${x.yorum.toplam ? ` · ${x.yorum.toplam} yorum${x.yorum.ornek ? `, ~${x.yorum.tahmin} satın alma niyetli 🛒` : ''}${x.yorum.kelime ? ` ("${x.yorum.kelime.toUpperCase()}" çağrısı)` : ''}` : ''}${yas != null ? ` · ${yas} gün önce` : ''}.`,
    son_islem: elle ? '📸 Linkten eklendi: Amazon.de kontrolü ve tedarikçi araması başladı.' : '📸 Instagram organik reel.',
    guncellendi: new Date().toISOString(), ...(pr ? problemAlanlari(pr) : {}),
  }, { onConflict: 'anahtar' });
  return anahtar;
}

// Elle verilen link: Amazon.de + Almanya reklam zinciri ve tedarikçi araması; sonunda net karar (Satar / Test et / Satma)
async function kontrolleriBaslat(anahtar: string, aramaDe: string) {
  void aramaDe;
  const { kararBaslat } = await import('./karar');
  const { tedarikciAra } = await import('./tedarik');
  await Promise.all([kararBaslat(anahtar, true).catch(() => null), tedarikciAra(anahtar).catch(() => null)]);
}

// 1) Elle link
export async function igLinkIncele(link: string): Promise<{ ok: boolean; mesaj: string; anahtar?: string }> {
  const t = process.env.APIFY_TOKEN; if (!t) return { ok: false, mesaj: 'APIFY_TOKEN eksik.' };
  const r = await fetch(`${API}/acts/apify~instagram-scraper/run-sync-get-dataset-items?token=${encodeURIComponent(t)}&timeout=120&maxTotalChargeUsd=0.05`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ directUrls: [link], resultsType: 'posts', resultsLimit: 1 }), signal: AbortSignal.timeout(150_000),
  }).catch(() => null);
  if (!r?.ok) return { ok: false, mesaj: `Instagram okunamadı${r ? ` (${r.status})` : ''}. Link herkese açık bir reel/post mu?` };
  const items = await r.json().catch(() => []);
  const p = (items || []).find((x: any) => x && (x.caption || x.displayUrl));
  if (!p) return { ok: false, mesaj: 'Bu linkte video/post bilgisi bulunamadı (gizli hesap olabilir).' };
  const x = reelYap(p);
  const urun = (await urunleriCikar([x])).get(0);
  if (!urun) return { ok: false, mesaj: `Bu videoda satılabilir bir fiziksel ürün bulunamadı (ya da kozmetik/takviye/marka ürünü). Açıklama: "${x.yazi.slice(0, 120)}"` };
  const anahtar = await radaraKoy(x, urun, true);
  await kontrolleriBaslat(anahtar, urun.arama_de || urun.ad_de);
  return { ok: true, anahtar, mesaj: `📸 "${urun.ad_de}" radara eklendi. Amazon.de kontrolü ve tedarikçi araması başladı (2–4 dk); sonuçlar bu sayfada görünür.` };
}

// 🎵 TikTok linki (vm.tiktok.com/… kısa linkleri dahil): video + ilk yorumlar → ürün → radar (Instagram ile aynı akış)
export async function ttLinkIncele(link: string): Promise<{ ok: boolean; mesaj: string; anahtar?: string }> {
  const t = process.env.APIFY_TOKEN; if (!t) return { ok: false, mesaj: 'APIFY_TOKEN eksik.' };
  // Kısa linki (vm.tiktok.com / tiktok.com/t/…) tam video linkine çevir: yönlendirmeleri tek tek izle
  let tam = link.split('?')[0];
  const tamMi = (u: string) => /tiktok\.com\/@[^/]+\/(video|photo)\/\d+/.test(u);
  if (!tamMi(tam)) {
    let simdiki = link, id: string | null = null;
    for (let i = 0; i < 6; i++) {
      try {
        const r0 = await fetch(simdiki, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' }, signal: AbortSignal.timeout(10_000) });
        const yer = r0.headers.get('location');
        const bak = yer ? new URL(yer, simdiki).toString() : '';
        if (bak && tamMi(bak)) { tam = bak.split('?')[0]; break; }
        id = /\/(?:video|v)\/(\d{15,22})/.exec(bak)?.[1] || id;
        if (!yer) { const html = await r0.text().catch(() => ''); const m = /https:\/\/www\.tiktok\.com\/@[\w.\-]+\/video\/\d+/.exec(html); if (m) tam = m[0]; else { const vid = /"(?:id|itemId|aweme_id)"\s*:\s*"(\d{15,22})"/.exec(html)?.[1]; if (vid) id = vid; } break; }
        simdiki = bak;
      } catch { break; }
    }
    if (!tamMi(tam) && id) tam = `https://www.tiktok.com/@tiktok/video/${id}`;
    if (!tamMi(tam)) return { ok: false, mesaj: 'TikTok kısa linki açılamadı. TikTok uygulamasında "Teilen → Link kopieren" yerine videoyu tarayıcıda açıp adres çubuğundaki uzun linki (tiktok.com/@…/video/…) yapıştır.' };
  }
  const r = await fetch(`${API}/acts/clockworks~tiktok-scraper/run-sync-get-dataset-items?token=${encodeURIComponent(t)}&timeout=150&maxTotalChargeUsd=0.5`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ postURLs: [tam], resultsPerPage: 1, commentsPerPost: 30, shouldDownloadVideos: false, shouldDownloadCovers: true }), signal: AbortSignal.timeout(180_000),
  }).catch(() => null);
  if (!r?.ok) { const hata = r ? String((await r.json().catch(() => null))?.error?.message || '').slice(0, 160) : ''; return { ok: false, mesaj: `TikTok okunamadı${r ? ` (${r.status})` : ''}${hata ? `: ${hata}` : ''}. Link: ${tam}` }; }
  const items = await r.json().catch(() => []);
  const p = (items || []).find((x: any) => x && (x.text || x.videoMeta));
  if (!p) return { ok: false, mesaj: 'Bu linkte video bilgisi bulunamadı (gizli ya da silinmiş olabilir).' };
  let yorumlar: any[] = [];
  if (p.commentsDatasetUrl) { try { const c = await fetch(String(p.commentsDatasetUrl).replace(/\?.*$/, '') + `?token=${encodeURIComponent(t)}&clean=1&limit=60`, { signal: AbortSignal.timeout(20_000) }); if (c.ok) yorumlar = await c.json(); } catch { /* */ } }
  const yazi = String(p.text || '');
  const x: Reel = {
    kod: `tt${p.id || Date.now()}`, url: String(p.webVideoUrl || tam), yazi: yazi.slice(0, 1200),
    kapak: p.videoMeta?.coverUrl || p.videoMeta?.originalCoverUrl || p.covers?.[0] || null,
    izlenme: Number(p.playCount || 0), begeni: Number(p.diggCount || 0), sahip: String(p.authorMeta?.name || p.authorMeta?.nickName || ''), tarih: p.createTimeISO || null,
    yorum: yorumSinyali({ latestComments: (yorumlar || []).map((c: any) => ({ text: c.text })), commentsCount: Number(p.commentCount || yorumlar.length || 0) }, yazi),
  };
  const urun = (await urunleriCikar([x])).get(0);
  if (!urun) return { ok: false, mesaj: `Bu videoda satılabilir bir fiziksel ürün bulunamadı (ya da kozmetik/takviye/marka ürünü). Açıklama: "${yazi.slice(0, 120)}"` };
  const anahtar = await radaraKoy(x, urun, true);
  await kontrolleriBaslat(anahtar, urun.arama_de || urun.ad_de);
  return { ok: true, anahtar, mesaj: `🎵 TikTok: "${urun.ad_de}" radara eklendi (${x.izlenme.toLocaleString('de-DE')} izlenme${x.yorum.ornek ? `, ~${x.yorum.tahmin} kişi almak istiyor` : ''}). Amazon.de, Almanya reklamları ve tedarikçi kontrol ediliyor; 3–6 dk içinde net karar en üstte görünür.` };
}

// 2) Otomatik anahtar kelime taraması (igBaslat içinden ikinci çalıştırma olarak başlatılır)
export async function igKelimeBaslat(): Promise<string> {
  const t = process.env.APIFY_TOKEN; const url = uygulamaUrl(); if (!t || !url) return '';
  const d = db();
  const { data: tr } = await d.from('taramalar').insert({ ulke: 'DE', durum: 'basladi', platform: 'igk', ozet: { kelimeler: IG_KELIMELER } }).select('id').single();
  if (!tr) return '';
  const webhook = `${url}/api/apify-webhook?secret=${encodeURIComponent(process.env.CRON_SECRET || '')}&tarama=${tr.id}&ulke=DE&tur=igk`;
  const webhooks = Buffer.from(JSON.stringify([{ eventTypes: ['ACTOR.RUN.SUCCEEDED', 'ACTOR.RUN.FAILED', 'ACTOR.RUN.TIMED_OUT', 'ACTOR.RUN.ABORTED'], requestUrl: webhook }])).toString('base64');
  const r = await fetch(`${API}/acts/apify~instagram-hashtag-scraper/runs?token=${encodeURIComponent(t)}&timeout=900&maxTotalChargeUsd=0.6&webhooks=${encodeURIComponent(webhooks)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hashtags: IG_KELIMELER, keywordSearch: true, resultsType: 'reels', resultsLimit: 25 }),
  }).catch(() => null);
  if (!r?.ok) { await d.from('taramalar').update({ durum: 'hata', hata: `Apify ${r?.status}` }).eq('id', tr.id); return ' (ürün reels taraması başlatılamadı)'; }
  const j = await r.json(); await d.from('taramalar').update({ apify_run_id: j.data.id }).eq('id', tr.id);
  return ' + 🎬 ürün reels taraması ("Kommentiere LINK" vb.)';
}

const gunYas = (x: Reel) => x.tarih ? Math.max(1, (Date.now() - Date.parse(x.tarih)) / GUN) : 30;
const hiz = (x: Reel) => (x.yorum.tahmin * 2000 + x.izlenme) / gunYas(x);

export async function igKelimeIsle(tarama: number, runId: string): Promise<string> {
  const d = db();
  const bilgi = await calistirmaBilgisi(runId);
  const ham = bilgi.durum === 'SUCCEEDED' ? await veriCek(bilgi.datasetId) : [];
  const { data: eski } = await d.from('urunler').select('anahtar').like('anahtar', 'ig:%');
  const var_ = new Set((eski || []).map((x: any) => x.anahtar));
  const reeller = ham.map(reelYap).filter(x => x.kod && !var_.has(`ig:${x.kod}`) && (x.izlenme >= 40_000 || x.begeni >= 1_000)
    && (!x.tarih || Date.now() - Date.parse(x.tarih) < 30 * GUN))
    // Hız: günlük izlenme + günlük satın alma yorumu. 2 ay önceki eski viral değil, BU HAFTA patlayan önce gelir.
    .sort((a, b) => hiz(b) - hiz(a)).slice(0, 40);
  let n = 0; const adlar: string[] = []; const enIyi: { anahtar: string; arama: string; puan: number }[] = [];
  if (reeller.length) {
    const urunler = await urunleriCikar(reeller).catch(() => new Map());
    const goruldu = new Set<string>();
    for (const [i, u] of urunler) {
      const k = u.ad_de.toLowerCase(); if (goruldu.has(k)) continue; goruldu.add(k);
      const anahtar = await radaraKoy(reeller[i], u, false).catch(() => null);
      if (!anahtar) continue;
      n++; adlar.push(`${u.ad_de} (${Math.round(reeller[i].izlenme / 1000)}B)`);
      const { data: s } = await d.from('urunler').select('problem_puan').eq('anahtar', anahtar).maybeSingle();
      if ((s?.problem_puan ?? 0) >= 55) enIyi.push({ anahtar, arama: u.arama_de || u.ad_de, puan: s!.problem_puan });
    }
    // En iyi 5'i için Amazon.de kontrolü (otomatik ekleme yok)
    const { pazarBaslat } = await import('./pazar');
    for (const e of enIyi.sort((a, b) => b.puan - a.puan).slice(0, 5)) await pazarBaslat(e.anahtar, e.arama).catch(() => null);
  }
  if (n) { try { const { finaliTazele } = await import('./final'); await finaliTazele(); } catch { /* */ } }
  const mesaj = `🎬 Ürün reels: ${ham.length} reel okundu, ${reeller.length} viral, ${n} ürün radara eklendi${adlar.length ? ': ' + adlar.slice(0, 6).join(' · ') : ''}.`;
  await d.from('taramalar').update({ durum: 'bitti', bitti: new Date().toISOString(), reklam_sayisi: ham.length, maliyet_usd: Number((bilgi.usd ?? ham.length * 0.0023).toFixed(3)), ozet: { kelimeler: IG_KELIMELER, mesaj } }).eq('id', tarama);
  return mesaj;
}

// 💬 Radardaki Instagram ürünlerinin satın alma yorumlarını son taramaların verisinden (yeniden ücret ödemeden) hesapla
export async function igYorumGuncelle(): Promise<string> {
  const d = db();
  const { data: tr } = await d.from('taramalar').select('apify_run_id').eq('platform', 'igk').not('apify_run_id', 'is', null).order('id', { ascending: false }).limit(4);
  const kayit = new Map<string, any>();
  for (const t of tr || []) {
    try { const b = await calistirmaBilgisi(t.apify_run_id); for (const p of await veriCek(b.datasetId)) { const k = String(p.shortCode || ''); if (k && !kayit.has(k)) kayit.set(k, p); } } catch { /* eski veri silinmiş olabilir */ }
  }
  const { data: urunler } = await d.from('urunler').select('anahtar,puan_detay').like('anahtar', 'ig:%').limit(500);
  let n = 0; const enIyi: { ad: string; t: number }[] = [];
  for (const u of urunler || []) {
    const p = kayit.get(String(u.anahtar).slice(3)); if (!p) continue;
    const y = yorumSinyali(p, String(p.caption || ''));
    await d.from('urunler').update({ puan_detay: { ...(u.puan_detay || {}), ig: { ...(u.puan_detay?.ig || {}), yorum: y } } }).eq('anahtar', u.anahtar);
    n++; enIyi.push({ ad: String(u.puan_detay?.ig?.ad_en || u.anahtar), t: y.tahmin });
  }
  enIyi.sort((a, b) => b.t - a.t);
  return n ? `💬 ${n} Instagram ürününün yorumları sayıldı. En çok almak istenen: ${enIyi.slice(0, 3).map(x => `${x.ad} (~${x.t})`).join(' · ')}` : '💬 Sayılacak Instagram ürünü bulunamadı (tarama verisi silinmiş olabilir).';
}
