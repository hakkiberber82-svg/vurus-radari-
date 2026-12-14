// Pazar yeri fiyat kontrolü: ürün Amazon.de'de kaça satılıyor, ne kadar satıyor?
// Reklamla 30-50 €'ya satacağımız ürün Amazon'da 12 €'ya varsa müşteri oradan alır → otomatik eklenmez.
// Akış: pazarBaslat → Apify (Amazon DE arama) → webhook tur=pazar → pazarIsle
import { db } from './db';
import { calistirmaBilgisi, veriCek } from './apify';
import { ayniUrunSec } from './ai';

const AKTOR = 'santamaria-automations~amazon-search-scraper';
const API = 'https://api.apify.com/v2';
const uygulamaUrl = () => (process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '')).replace(/\/$/, '');

export type PazarSonuc = {
  karar: 'yok' | 'uygun' | 'dikkat' | 'ucuz';
  ilan: number; ortanca: number | null; enDusuk: number | null; yorum: number; satisMetni: string | null; aylikSatis: number;
  ornekler: { baslik: string; fiyat: number | null; url: string; yorum: number | null; satis: string | null; gorsel: string | null }[];
};
export const PAZAR_KARAR: Record<PazarSonuc['karar'], [string, string]> = {
  yok: ["🟢 Amazon'da yok – gerçek boşluk", 'iyi'],
  uygun: ["🟢 Amazon fiyatı yüksek – fiyat alanı var", 'iyi'],
  dikkat: ["🟡 Amazon'da orta fiyatla var – farklılaşma lazım", ''],
  ucuz: ["🔴 Amazon'da ucuz – reklamla satmak zor", 'kotu'],
};
// Eşikler (ortanca Amazon fiyatı, €): altı "ucuz", arası "dikkat"
const ESIK_UCUZ = Number(process.env.PAZAR_UCUZ_EUR || 18);
const ESIK_UYGUN = Number(process.env.PAZAR_UYGUN_EUR || 30);
// Amazon.de'de ürün var diye fırsat ölmez: sadece talep zaten Amazon'da toplanmışsa (çok yorum ya da çok satış) "doymuş" sayılır.
// Az yorumlu, az satışlı ürün = Almanya'da var ama kimse iyi tanıtmamış → reklamla uyandırılabilir talep.
export const amazonDoymus = (s: { yorum?: number | null; aylikSatis?: number | null } | null | undefined) => !!s && ((Number(s.yorum) || 0) >= 2000 || (Number(s.aylikSatis) || 0) >= 500);

export async function pazarBaslat(anahtar: string, kelime: string, opt: { otomatik?: boolean; analizId?: number; abdZincir?: boolean; final?: boolean } = {}): Promise<{ ok: boolean; mesaj: string }> {
  const t = process.env.APIFY_TOKEN;
  const url = uygulamaUrl();
  if (!t || !url) return { ok: false, mesaj: 'APIFY_TOKEN veya APP_URL eksik.' };
  kelime = kelime.trim().slice(0, 120);
  if (!kelime) return { ok: false, mesaj: 'Arama kelimesi yok.' };
  const d = db();
  const { data: u } = await d.from('urunler').select('ad').eq('anahtar', anahtar).maybeSingle();
  const { data: tr, error } = await d.from('taramalar').insert({ ulke: 'DE', durum: 'basladi', platform: 'pazar', ozet: { anahtar, kelime, urun: u?.ad || kelime, ...opt } }).select('id').single();
  if (error || !tr) return { ok: false, mesaj: `Kayıt açılamadı: ${error?.message}` };
  const webhook = `${url}/api/apify-webhook?secret=${encodeURIComponent(process.env.CRON_SECRET || '')}&tarama=${tr.id}&ulke=DE&tur=pazar`;
  const webhooks = Buffer.from(JSON.stringify([{ eventTypes: ['ACTOR.RUN.SUCCEEDED', 'ACTOR.RUN.FAILED', 'ACTOR.RUN.TIMED_OUT', 'ACTOR.RUN.ABORTED'], requestUrl: webhook }])).toString('base64');
  try {
    const r = await fetch(`${API}/acts/${AKTOR}/runs?token=${encodeURIComponent(t)}&timeout=300&maxTotalChargeUsd=0.08&webhooks=${encodeURIComponent(webhooks)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ searchQueries: [kelime], country: 'DE', language: 'AUTO', maxResultsPerQuery: 10, maxPages: 1, sortBy: 'relevance', includeSponsored: true, concurrency: 2 }),
    });
    if (!r.ok) throw new Error(`Apify ${r.status}: ${(await r.text()).slice(0, 300)}`);
    const j = await r.json();
    await d.from('taramalar').update({ apify_run_id: j.data.id }).eq('id', tr.id);
    return { ok: true, mesaj: `Amazon.de fiyat kontrolü başladı: „${kelime}”` };
  } catch (e: any) {
    await d.from('taramalar').update({ durum: 'hata', hata: String(e?.message || e).slice(0, 500), bitti: new Date().toISOString() }).eq('id', tr.id);
    return { ok: false, mesaj: String(e?.message || e) };
  }
}

// "1K+ bought in past month" / "Mehr als 1.000 Mal im letzten Monat gekauft" → 1000
export function satisSayisi(m: string | null | undefined): number {
  if (!m) return 0;
  const x = m.replace(/\s/g, '').match(/(\d+(?:[.,]\d+)?)(K|Tsd|k)?/);
  if (!x) return 0;
  let n = parseFloat(x[2] ? x[1].replace(',', '.') : x[1].replace(/[.,]/g, ''));
  if (x[2]) n *= 1000;
  return Math.round(n);
}

export function pazarHesapla(satirlar: any[]): PazarSonuc {
  const fiyatlar = satirlar.map(r => Number(r.price?.value)).filter(v => v > 0).sort((a, b) => a - b);
  const ortanca = fiyatlar.length ? fiyatlar[Math.floor(fiyatlar.length / 2)] : null;
  const enIyi = [...satirlar].sort((a, b) => satisSayisi(b.purchaseVolumeText) - satisSayisi(a.purchaseVolumeText))[0];
  const karar: PazarSonuc['karar'] = !satirlar.length || ortanca == null ? 'yok' : ortanca < ESIK_UCUZ ? 'ucuz' : ortanca < ESIK_UYGUN ? 'dikkat' : 'uygun';
  return {
    karar, ilan: satirlar.length, ortanca, enDusuk: fiyatlar[0] ?? null,
    yorum: satirlar.reduce((t, r) => t + (Number(r.reviewsCount) || 0), 0),
    satisMetni: enIyi?.purchaseVolumeText || null,
    aylikSatis: satirlar.reduce((t, r) => t + satisSayisi(r.purchaseVolumeText), 0),
    ornekler: satirlar.slice(0, 6).map(r => ({ baslik: String(r.title || '').slice(0, 140), fiyat: Number(r.price?.value) || null, url: String(r.url || ''), yorum: r.reviewsCount ?? null, satis: r.purchaseVolumeText || null, gorsel: r.thumbnailImage || null })),
  };
}

export async function pazarIsle(taramaId: number, runId: string): Promise<string> {
  const d = db();
  const { data: t } = await d.from('taramalar').select('ozet').eq('id', taramaId).single();
  const o = (t?.ozet || {}) as any;
  const bilgi = await calistirmaBilgisi(runId);
  const ham = bilgi.datasetId ? await veriCek(bilgi.datasetId).catch(() => [] as any[]) : [];
  if (bilgi.durum !== 'SUCCEEDED' && !ham.length) {
    await d.from('taramalar').update({ durum: 'hata', hata: `Apify durumu: ${bilgi.durum}`, bitti: new Date().toISOString(), maliyet_usd: bilgi.usd ?? 0 }).eq('id', taramaId);
    return `Amazon kontrolü başarısız: ${bilgi.durum}`;
  }
  // Sadece aynı tür ürünleri say (aksesuar ve alakasız sonuçlar hariç)
  let sec: number[] = [];
  // Ürünün ne olduğunu (ayırt edici özelliğiyle) eşleştiriciye ver: "Regenschirm" ile "Ganzkörper-Schirm mit Vorhang" karışmasın
  const tanim = o.anahtar ? await import('./aramaKelime').then(x => x.aramaKelimeleri(o.anahtar)).then(k => k.tanim).catch(() => '') : '';
  let secHata = false;
  try { sec = await ayniUrunSec(`${o.urun || o.kelime}${tanim ? ` — ${tanim}` : ''} (arama: ${o.kelime})`, ham.map(r => String(r.title || ''))); } catch { sec = ham.map((_, i) => i); secHata = true; }
  const sonuc = pazarHesapla(sec.map(i => ham[i]).filter(Boolean));
  await d.from('taramalar').update({ durum: 'bitti', bitti: new Date().toISOString(), reklam_sayisi: ham.length, maliyet_usd: bilgi.usd ?? 0.03, ozet: { ...o, sonuc } }).eq('id', taramaId);

  const etiket = PAZAR_KARAR[sonuc.karar][0];
  // Tavsiye listesi için başlatılan kontrollerin sonuncusu bitince analizi tazele
  if (o.final) {
    const { data: acik } = await d.from('taramalar').select('id,ozet').eq('platform', 'pazar').eq('durum', 'basladi').gte('basladi', new Date(Date.now() - 3_600_000).toISOString()).limit(50);
    if (!(acik || []).some((x: any) => x.ozet?.final)) { const { finaliTazele } = await import('./final'); await finaliTazele(true); }
  }
  if (o.abdZincir) {
    const { zincirDevam } = await import('./abd');
    const m = await zincirDevam(o.anahtar, sonuc.karar === 'ucuz' && amazonDoymus(sonuc), `${etiket}${sonuc.ortanca != null ? ` (ortanca ${sonuc.ortanca.toFixed(2).replace('.', ',')} €)` : ''}`);
    return `${o.urun}: ${etiket} – ${m}`;
  }
  const ozetMetin = `${etiket}${sonuc.ortanca != null ? ` · ${sonuc.ilan} ilan, ortanca ${sonuc.ortanca.toFixed(2).replace('.', ',')} €` : ''}${sonuc.satisMetni ? ` · ${sonuc.satisMetni}` : ''}`;
  if (o.otomatik) {
    // Otomatik eklemede son kapı: Amazon'da ucuzsa ürün eklenmez
    // Yapay zekâ "aynı ürün yok" dediyse ama Amazon'da sonuç varsa: ilk sonuçlar ucuzsa yine de risk say (otomatikte temkinli ol)
    // Sadece eşleştirici HATA verdiyse ham sonuçlara bak; eşleştirici "aynısı yok" dediyse ürün gerçekten farklıdır (ör. Ganzkörper-Schirm)
    const hamSonuc = secHata && ham.length >= 3 ? pazarHesapla(ham.slice(0, 6)) : null;
    const { tutmayanEslestir } = await import('./denenmis');
    const tutmadi = await tutmayanEslestir([String(o.urun || o.kelime || '')]);
    if (tutmadi.size) {
      await d.from('urunler').update({ son_islem: `⏭️ Otomatik ekleme atlandı: Almanya'da denenip tutmamış ürün tipi (${tutmadi.get(0)}).` }).eq('anahtar', o.anahtar);
      return `${o.urun}: denenip tutmamış ürün tipi – eklenmedi`;
    }
    if (sonuc.karar === 'ucuz' || (sonuc.karar === 'yok' && hamSonuc?.karar === 'ucuz')) {
      await d.from('urunler').update({ otomatik_ekle: false, son_islem: `⏭️ Otomatik ekleme atlandı: ${ozetMetin}` }).eq('anahtar', o.anahtar);
      if (o.analizId) {
        const { data: a } = await d.from('taramalar').select('ozet').eq('id', o.analizId).single();
        await d.from('taramalar').update({ ozet: { ...(a?.ozet || {}), otomatik_sonuc: 'pazar_ucuz' } }).eq('id', o.analizId);
      }
      return `${o.urun}: ${ozetMetin} – atlandı`;
    }
    // Tedarikçisi zaten kayıtlıysa (ör. CJ avcısı) aramaya gerek yok: doğrudan sayfa üret
    const { data: tdv } = await d.from('tedarikci').select('id').eq('urun_anahtari', o.anahtar).not('gorsel', 'is', null).limit(1);
    if (tdv?.length) {
      const { data: u2 } = await d.from('urunler').select('ad').eq('anahtar', o.anahtar).maybeSingle();
      const { ELEKTRIK: EL } = await import('./abd');
      const yay = false && !EL.test(String(u2?.ad || o.urun || ''));
      await d.from('urunler').update({ son_islem: `✅ ${ozetMetin}. Sayfa üretilip mağazaya ekleniyor…` }).eq('anahtar', o.anahtar);
      try { await fetch(`${uygulamaUrl()}/api/ekle?secret=${encodeURIComponent(process.env.CRON_SECRET || '')}&anahtar=${encodeURIComponent(o.anahtar)}&mod=${yay ? 'yayinla' : 'taslak'}`, { method: 'POST', signal: AbortSignal.timeout(4000) }); } catch { /* arka planda */ }
      return `${o.urun}: ${ozetMetin} – mağazaya ekleniyor`;
    }
    const { tedarikciAra } = await import('./tedarik');
    const { data: uu } = await d.from('urunler').select('ad').eq('anahtar', o.anahtar).maybeSingle();
    const { ELEKTRIK } = await import('./abd');
    await d.from('urunler').update({ otomatik_ekle: true, otomatik_yayinla: false && !ELEKTRIK.test(String(uu?.ad || o.urun || '')), son_islem: `✅ ${ozetMetin}. Tedarikçi aranıyor, ardından sayfa üretilip mağazaya eklenecek.` }).eq('anahtar', o.anahtar);
    const r = await tedarikciAra(o.anahtar);
    if (!r.ok) await d.from('urunler').update({ otomatik_ekle: false, son_islem: r.mesaj.slice(0, 300) }).eq('anahtar', o.anahtar);
    return `${o.urun}: ${ozetMetin} – ${r.ok ? 'mağazaya ekleniyor' : r.mesaj}`;
  }
  await d.from('urunler').update({ son_islem: ozetMetin }).eq('anahtar', o.anahtar);
  return `${o.urun}: ${ozetMetin}`;
}

// Ürünlerin en son pazar kontrolleri (kartlar ve detay sayfası için)
export async function pazarSonuclari(anahtarlar: string[]): Promise<Map<string, PazarSonuc & { tarih: string; durum: string }>> {
  const m = new Map<string, PazarSonuc & { tarih: string; durum: string }>();
  if (!anahtarlar.length) return m;
  const { data } = await db().from('taramalar').select('ozet,durum,basladi').eq('platform', 'pazar').in('ozet->>anahtar', anahtarlar.slice(0, 300)).order('basladi', { ascending: false }).limit(600);
  for (const x of data || []) {
    const a = x.ozet?.anahtar;
    if (!a || m.has(a)) continue;
    m.set(a, { ...(x.ozet?.sonuc || { karar: 'yok', ilan: 0, ortanca: null, enDusuk: null, yorum: 0, satisMetni: null, aylikSatis: 0, ornekler: [] }), tarih: x.basladi, durum: x.durum });
  }
  return m;
}

// Günlük: radarın en güçlü (problem çözen, yükselen) ürünlerinden Amazon kontrolü olmayanları kontrole gönderir
export async function pazarToplu(ulke = 'DE', adet = Number(process.env.PAZAR_GUNLUK || 4)): Promise<string> {
  if (!adet) return 'Amazon toplu kontrol kapalı';
  const d = db();
  const { data: aday } = await d.from('urunler').select('anahtar,puan,problem_puan').eq('ulke', ulke).in('asama', ['peron', 'isiniyor'])
    .is('kural_disi', null).gte('problem_puan', 50).order('puan', { ascending: false }).limit(60);
  const liste = (aday || []).sort((a: any, b: any) => (b.puan + b.problem_puan) - (a.puan + a.problem_puan));
  const varolan = await pazarSonuclari(liste.map((u: any) => u.anahtar));
  const eksik = liste.filter((u: any) => !varolan.has(u.anahtar)).slice(0, adet);
  const { aramaKelimeleri } = await import('./aramaKelime');
  let say = 0;
  for (const u of eksik) {
    try { const k = await aramaKelimeleri(u.anahtar); if ((await pazarBaslat(u.anahtar, k.de)).ok) say++; } catch { /* sonraki */ }
  }
  return `Amazon kontrolü: ${say} ürün gönderildi`;
}
