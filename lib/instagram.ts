// 📸 Instagram organik avı: reklam kütüphanesinde görünmeyen, ORGANİK viral reels ile satan Alman mağazaları bulur.
// Akış: igBaslat (Almanca ürün hashtag'leri, reels) → Apify → webhook tur=ig → igIsle: çok izlenen yeni reels'lerin hesapları →
// profil linki → Shopify mağazası mı? → izlenen rakip mağazalara eklenir (ürünleri + satış takibi oradan gelir).
import { db } from './db';
import { calistirmaBilgisi, veriCek } from './apify';
import { BUTCE } from './config';

const AKTOR = 'apify~instagram-hashtag-scraper';
const PROFIL = 'apify~instagram-profile-scraper';
const API = 'https://api.apify.com/v2';
const GUN = 86_400_000;
const uygulamaUrl = () => (process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '')).replace(/\/$/, '');
// Almanca "bunu buldum, link bioda" tarzı ürün paylaşımlarının döndüğü etiketler (niş + genel)
const ETIKETLER = ['haushaltshelfer', 'küchenhelfer', 'katzenliebe', 'hundeliebe', 'geschenkidee', 'lifehack', 'musthave', 'produktempfehlung'];
const ETIKET_BASINA = 25;
const BUYUK = /amazon|etsy|temu|shein|aliexpress|ebay|otto\.de|tiktok|youtube|instagram|facebook|linktr\.ee|beacons|lnk\.bio|linkin\.bio|wa\.me|whatsapp|spotify|apple|google|ikea|zalando|dm\.de|rossmann|lidl|aldi|kaufland/i;

export async function igBaslat(elle = false): Promise<{ ok: boolean; mesaj: string }> {
  const t = process.env.APIFY_TOKEN; const url = uygulamaUrl();
  if (!t || !url) return { ok: false, mesaj: 'APIFY_TOKEN veya APP_URL eksik.' };
  const d = db();
  const { data: son } = await d.from('taramalar').select('id').eq('platform', 'ig').neq('durum', 'hata').gte('basladi', new Date(Date.now() - (elle ? 0.5 / 24 : 2.5) * GUN).toISOString()).limit(1);
  if (son?.length) return { ok: false, mesaj: elle ? 'Son 30 dakikada zaten bir Instagram taraması yapıldı.' : 'Instagram taraması yakın zamanda yapıldı.' };
  const tahmin = ETIKETLER.length * ETIKET_BASINA * 0.0026 + 25 * 0.0026;
  const ay = new Date(); ay.setUTCDate(1); ay.setUTCHours(0, 0, 0, 0);
  const { data: h } = await d.from('taramalar').select('maliyet_usd').gte('basladi', ay.toISOString());
  const harcama = (h || []).reduce((s: number, x: any) => s + Number(x.maliyet_usd || 0), 0);
  if (harcama + tahmin > BUTCE.aylikLimitUsd) return { ok: false, mesaj: `Aylık bütçe doldu (${harcama.toFixed(2)} $ / ${BUTCE.aylikLimitUsd} $).` };
  const { data: tr, error } = await d.from('taramalar').insert({ ulke: 'DE', durum: 'basladi', platform: 'ig', ozet: { etiketler: ETIKETLER } }).select('id').single();
  if (error || !tr) return { ok: false, mesaj: `Kayıt açılamadı: ${error?.message}` };
  const webhook = `${url}/api/apify-webhook?secret=${encodeURIComponent(process.env.CRON_SECRET || '')}&tarama=${tr.id}&ulke=DE&tur=ig`;
  const webhooks = Buffer.from(JSON.stringify([{ eventTypes: ['ACTOR.RUN.SUCCEEDED', 'ACTOR.RUN.FAILED', 'ACTOR.RUN.TIMED_OUT', 'ACTOR.RUN.ABORTED'], requestUrl: webhook }])).toString('base64');
  try {
    const r = await fetch(`${API}/acts/${AKTOR}/runs?token=${encodeURIComponent(t)}&timeout=900&maxTotalChargeUsd=${(ETIKETLER.length * ETIKET_BASINA * 0.003).toFixed(2)}&webhooks=${encodeURIComponent(webhooks)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hashtags: ETIKETLER, resultsType: 'reels', resultsLimit: ETIKET_BASINA }),
    });
    if (!r.ok) throw new Error(`Apify ${r.status}: ${(await r.text()).slice(0, 300)}`);
    const j = await r.json();
    await d.from('taramalar').update({ apify_run_id: j.data.id }).eq('id', tr.id);
    const ek = await import('./igUrun').then(x => x.igKelimeBaslat()).catch(() => '');
    return { ok: true, mesaj: `📸 Instagram organik taraması başladı (${ETIKETLER.length} etiket → mağazalar${ek}). 10–20 dakikada sonuçlar radarda.` };
  } catch (e: any) {
    await d.from('taramalar').update({ durum: 'hata', hata: String(e?.message || e).slice(0, 500) }).eq('id', tr.id);
    return { ok: false, mesaj: String(e?.message || e) };
  }
}

const alan = (u: string) => { try { return new URL(/^https?:/.test(u) ? u : `https://${u}`).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };

async function shopifyMi(domain: string): Promise<number | null> {
  try {
    const r = await fetch(`https://${domain}/products.json?limit=250`, { signal: AbortSignal.timeout(10_000), headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!r.ok) return null;
    const j = await r.json();
    return Array.isArray(j?.products) ? j.products.length : null;
  } catch { return null; }
}

export async function igIsle(tarama: number, runId: string): Promise<string> {
  const d = db();
  const bilgi = await calistirmaBilgisi(runId);
  const ham = bilgi.durum === 'SUCCEEDED' ? await veriCek(bilgi.datasetId) : [];
  const simdi = Date.now();
  // Yeni (≤45 gün) ve çok izlenen/beğenilen reels; hesap başına en iyisi
  const hesaplar = new Map<string, { izlenme: number; begeni: number; url: string; yazi: string }>();
  for (const p of ham) {
    const sahip = String(p.ownerUsername || '').trim(); if (!sahip) continue;
    const yas = (simdi - Date.parse(p.timestamp || 0)) / GUN;
    const izl = Number(p.videoPlayCount ?? p.videoViewCount ?? 0), beg = Number(p.likesCount ?? 0);
    if (!(yas <= 45) || (izl < 30_000 && beg < 800)) continue;
    const e = hesaplar.get(sahip);
    if (!e || izl > e.izlenme) hesaplar.set(sahip, { izlenme: izl, begeni: beg, url: String(p.url || ''), yazi: String(p.caption || '').slice(0, 200) });
  }
  const enIyi = [...hesaplar.entries()].sort((a, b) => b[1].izlenme - a[1].izlenme).slice(0, 25);
  let profiller: any[] = [];
  let usd2 = 0;
  if (enIyi.length) {
    const r = await fetch(`${API}/acts/${PROFIL}/run-sync-get-dataset-items?token=${encodeURIComponent(process.env.APIFY_TOKEN || '')}&timeout=200&maxTotalChargeUsd=0.12`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usernames: enIyi.map(([k]) => k) }), signal: AbortSignal.timeout(230_000),
    }).catch(() => null);
    if (r?.ok) { profiller = await r.json().catch(() => []); usd2 = profiller.length * 0.0026; }
  }
  const adaylar = new Map<string, string>();
  for (const pr of profiller) {
    const linkler = [pr.externalUrl, ...(pr.externalUrls || []).map((x: any) => x?.url || x)].filter(Boolean).map(String);
    for (const l of linkler) { const a = alan(l); if (a && !BUYUK.test(a) && !adaylar.has(a)) adaylar.set(a, String(pr.username || '')); }
  }
  const { izlenenMagazalar, magazaEkle } = await import('./magazaTakip');
  const mevcut = new Set(await izlenenMagazalar());
  const eklenecek: string[] = []; const notlar: string[] = [];
  for (const [a, sahip] of adaylar) {
    if (mevcut.has(a)) continue;
    const n = await shopifyMi(a);
    if (n == null) continue; // Shopify değil
    if (n >= 250) { notlar.push(`${a}: çok büyük katalog, atlandı`); continue; }
    eklenecek.push(a);
    const h = hesaplar.get(sahip); notlar.push(`${a} (@${sahip}${h ? `, ${Math.round(h.izlenme / 1000)}B izlenme` : ''})`);
    if (mevcut.size + eklenecek.length >= 45) break;
  }
  if (eklenecek.length) await magazaEkle(eklenecek);
  const mesaj = `📸 Instagram: ${ham.length} reels okundu, ${hesaplar.size} viral hesap, ${profiller.length} profil, ${eklenecek.length} yeni Shopify mağazası izlemeye alındı${notlar.length ? ': ' + notlar.slice(0, 8).join(' · ') : ''}.`;
  await d.from('taramalar').update({ durum: 'bitti', bitti: new Date().toISOString(), reklam_sayisi: ham.length, maliyet_usd: Number(((bilgi.usd ?? ham.length * 0.0023) + usd2).toFixed(3)), ozet: { etiketler: ETIKETLER, mesaj, magazalar: eklenecek } }).eq('id', tarama);
  return mesaj;
}
