import { db } from '@/lib/db';
import { aktifUlkeler, ULKELER } from '@/lib/config';
import { Cizgi, para, sayiYaz, tarih } from '@/components/Ufak';
import { gunlukKararSimdi, abdSimdi, ttsSimdi, amzSimdi, vaySimdi, rakipSimdi, trendSimdi, cjSimdi, finalSimdi, igSimdi, linkIncele, favoriDegistir, otomatikSimdi, problemSimdi, tekTusEkle, topluEkle, gecAction } from './actions';
import { GonderButon } from '@/components/GonderButon';
import { ABD_SONUC, abdDurum, ELE, ELEKTRIK, podMu } from '@/lib/abd';
import { trendEtiketi } from '@/lib/trend';
import { kanitAnaliz } from '@/lib/kanit';
import { gununSecimi } from '@/lib/final';
import { gunlukKararListesi, KARAR_ETIKET } from '@/lib/karar';
import { SistemDurumu } from './SistemDurumu';
import { PAZAR_KARAR, pazarSonuclari } from '@/lib/pazar';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const SIRA = ['peron', 'isiniyor', 'izleniyor', 'kalkti', 'bitti'];
const ASAMA_AD: Record<string, string> = { peron: 'Peronda', isiniyor: 'Isınıyor', izleniyor: 'İzleniyor', abd: '🇺🇸 ABD', kalkti: 'Kalktı', bitti: 'Test bitti', rakip: '🏪 Rakip', cj: '📦 CJ' };
const HIZ: Record<string, string> = { hizlaniyor: '🚀 Satış hızlanıyor', sabit: 'Satış sabit', yavasliyor: '📉 Yavaşlıyor' };
const gunOnce = (s?: string | null) => (s ? Math.max(0, Math.floor((Date.now() - Date.parse(s)) / 86_400_000)) : null);
const bg = (u?: string | null) => (u ? { backgroundImage: `url("${u.replace(/"/g, '%22')}")` } : undefined);

const skorGun = (u: any) => (u.puan_detay?.rakip?.satis7 ?? 0) * 8 + Math.min(20, (u.puan_detay?.cj?.hiz ?? 0) * 4) + (u.problem_puan ?? 0) + (u.puan_detay?.vay?.puan ?? 0) + (u.puan_detay?.trend?.yon === 'rising' ? 15 : 0) + (u.puan ?? 0) / 4;

// PiPiADS web aramaları (kullanıcının aylık planı; API değil).
// DE: Almanya, Almanca reklam, 14+ gün yayında, son görülene göre.
// US: ABD'de son 90 günde açılmış, 14–90 gündür yayında, en çok gösterime göre → Almanya'da henüz doymamış viral adaylar.
const PIPI_ARAMALAR: [string, string][] = [['🐱 Kedi', 'Katze'], ['🐶 Köpek', 'Hund'], ['🍳 Mutfak', 'Küche'], ['🏠 Ev', 'Haushalt'], ['🚗 Araba', 'Auto'], ['🧹 Temizlik', 'Reinigung'], ['🔎 Hepsi', '']];
const PIPI_ABD: [string, string][] = [['🐱 Cat', 'cat'], ['🐶 Dog', 'dog'], ['🍳 Kitchen', 'kitchen'], ['🏠 Home', 'home'], ['🚗 Car', 'car'], ['🧹 Cleaning', 'cleaning'], ['🔎 Hepsi', '']];
const pipiLink = (k: string, ulke: 'DE' | 'US' = 'DE') => {
  const q = new URLSearchParams({ is_participle: 'false', region: `["${ulke}"]`, search_type: '1', data_type: '[1]', sort_type: 'desc', current_page: '1', put_day_min: '14' });
  if (ulke === 'DE') { q.set('ad_language', '["de"]'); q.set('sort', '2'); }
  else { const simdi = Math.floor(Date.now() / 1000); q.set('sort', '4'); q.set('put_day_max', '90'); q.set('create_time_start', String(simdi - 90 * 86400)); q.set('create_time_end', String(simdi)); }
  if (k) q.set('extend_keywords', JSON.stringify([{ type: 1, keyword: k }]));
  return `https://www.pipiads.com/de/ad-search?${q.toString()}`;
};

export default async function Radar({ searchParams }: { searchParams: Promise<{ ulke?: string; asama?: string; kural?: string; mesaj?: string }> }) {
  const sp = await searchParams;
  const ulkeler = aktifUlkeler();
  const ulke = (sp.ulke || ulkeler[0]?.kod || 'DE').toUpperCase();
  const gunModu = !sp.asama;
  const asama = sp.asama || 'aktif';
  const kuralDisiGoster = sp.kural === '1';
  let d: ReturnType<typeof db>;
  try { d = db(); } catch (e: any) {
    return <div className="pn"><p className="uyari">{String(e?.message || e)}</p></div>;
  }

  const { data: hepsi } = await d.from('urunler').select('*').eq('ulke', ulke).order('puan', { ascending: false }).limit(400);
  const tumu = (hepsi || []).filter((u: any) => kuralDisiGoster || !u.kural_disi);
  // Kişiselleştirilmiş/baskılı ürünler (Tasse, Poster, T-Shirt…) radardan ayrılır → POD sekmesi
  const podListe = tumu.filter(podMu);
  const urunler = tumu.filter((u: any) => !podMu(u));
  const sayac: Record<string, number> = {};
  for (const u of urunler) sayac[u.asama] = (sayac[u.asama] || 0) + 1;
  // Fırsatlar sıralaması: Almanya reklam sonucu + Amazon sonucu birlikte (en iyi: boşluk/erken + Amazon fiyatı yüksek)
  const abdPazar = asama === 'abd' ? await pazarSonuclari(urunler.filter((u: any) => u.asama === 'abd').map((u: any) => u.anahtar)).catch(() => new Map()) : new Map();
  const PZ: Record<string, number> = { uygun: 0, yok: 0, dikkat: 1, ucuz: 5 };
  const abdRank = (u: any) => { const a = u.puan_detay?.abd; if (a?.durum === 'elendi') return 9; if (a?.durum === 'aday') return 6; const de = a?.de?.sonuc; const p: any = abdPazar.get(u.anahtar); return (de === 'gec' ? 3 : de ? 0 : 2) + (p?.durum === 'bitti' ? PZ[p.karar] ?? 1 : 1); };
  // ABD fırsatları: sadece gerçekten problem çözen (puan ≥ 65), sıradan olmayan, yasaklı kategoride olmayan ürünler
  const abdIyi = (u: any) => u.asama === 'abd' && (u.problem_puan ?? 0) >= 65 && u.problem_analiz?.siradan !== true && !ELE.test(String(u.ad || ''));
  const goster = (asama === 'pod' ? podListe : urunler)
    .filter((u: any) => asama === 'kanit' ? kanitAnaliz(u).kanitli && !ELE.test(String(u.ad || '')) && u.problem_analiz?.riskli !== true : asama === 'aktif' ? ['peron', 'isiniyor'].includes(u.asama) : asama === 'favori' ? u.favori : asama === 'pod' ? true : asama === 'vurus' ? (u.puan_detay?.vay?.puan ?? 0) >= 50 && u.puan_detay?.trend?.yon !== 'falling' : asama === 'abd' ? abdIyi(u) : asama === 'problem' ? (u.problem_puan ?? 0) >= 50 : u.asama === asama)
    .sort((a: any, b: any) => asama === 'vurus' ? (b.puan_detay?.vay?.puan ?? 0) + (b.puan_detay?.trend?.yon === 'rising' ? 10 : 0) - (a.puan_detay?.vay?.puan ?? 0) - (a.puan_detay?.trend?.yon === 'rising' ? 10 : 0) : asama === 'rakip' || asama === 'cj' ? (b.puan_detay?.vay?.puan ?? b.problem_puan ?? 0) + (b.puan_detay?.cj?.hiz ?? 0) * 5 - (a.puan_detay?.vay?.puan ?? a.problem_puan ?? 0) - (a.puan_detay?.cj?.hiz ?? 0) * 5 : asama === 'kanit' ? kanitAnaliz(b).skor - kanitAnaliz(a).skor || (b.problem_puan ?? 0) - (a.problem_puan ?? 0) || b.puan - a.puan : asama === 'abd' ? abdRank(a) - abdRank(b) || (b.puan + (b.problem_puan ?? 0)) - (a.puan + (a.problem_puan ?? 0)) : asama === 'problem' ? (b.problem_puan + b.puan) - (a.problem_puan + a.puan) : SIRA.indexOf(a.asama) - SIRA.indexOf(b.asama) || b.puan - a.puan)
    .slice(0, asama === 'vurus' ? 10 : 120);
  // ⭐ Günün 5 adayı: tüm kaynaklardan (Meta, Amazon trend, TikTok Shop, rakip) sadece kanıtlı/aktif, Google'da düşmeyen, doymamış ürünler
  const { data: ekliler } = await d.from('ai_taslak').select('anahtar').not('shopify_id', 'is', null);
  const ekli = new Set((ekliler || []).map((x: any) => x.anahtar));
  const metinAd = (u: any) => `${u.ad || ''} ${u.problem_analiz?.urun_adi_de || ''} ${u.problem_analiz?.urun_adi || ''}`;
  const gunPazar: Map<string, any> = gunModu ? await pazarSonuclari(urunler.filter((u: any) => u.asama === 'cj').map((u: any) => u.anahtar)).catch(() => new Map()) : new Map();
  const adayNeden = (u: any): string | null => {
    const k = kanitAnaliz(u);
    const de = u.puan_detay?.abd?.de?.sonuc;
    const vay = u.puan_detay?.vay?.puan ?? 0;
    const cj = u.puan_detay?.cj;
    if (u.asama === 'cj' && cj && cj.hiz >= 1 && !['ucuz', 'dikkat'].includes(gunPazar.get(u.anahtar)?.karar)) return `📦 CJ'de ${cj.yas} günde ${cj.liste} mağaza listeledi (hızla yükseliyor)${gunPazar.get(u.anahtar)?.durum === 'bitti' ? " · Amazon.de'de ucuzu yok" : ''}`;
    const s7 = u.puan_detay?.rakip?.satis7 ?? 0;
    if (s7 >= 3) return `🛒 ${u.puan_detay.rakip.domain} mağazasında son 7 günün ${s7} gününde satış hareketi`;
    if (k.kanitli) return k.sinyaller.slice(0, 2).join(' · ');
    if (u.asama === 'peron' || u.asama === 'isiniyor') return `Almanya'da ${u.magaza_sayisi || 'az'} mağaza yeni ölçekliyor, pazar doymamış`;
    if (abdIyi(u) && (de === 'bosluk' || de === 'erken')) return de === 'bosluk' ? "🇺🇸 ABD'de satıyor, Almanya'da henüz kimse satmıyor" : "🇺🇸 ABD'de satıyor, Almanya'da yeni başlıyor";
    if (u.asama === 'rakip' && (u.puan_detay?.rakip?.tukendi || vay >= 60)) return u.puan_detay?.rakip?.tukendi ? `🏪 Rakip mağazada tükendi: talep var` : `🏪 Başarılı rakip mağazaya yeni eklendi`;
    return null;
  };
  // 🧠 Son analizin seçimi (36 saatten yeni) varsa ana liste odur; yoksa kurallı yedek liste
  let secimHata = '';
  const gk = gunModu ? await gunlukKararListesi().catch(() => null) : null;
  const secim = gunModu ? await gununSecimi().catch((e: any) => { secimHata = String(e?.message || e); return null; }) : null;
  const secimUrun = new Map<string, any>();
  if (secim?.liste?.length) { const { data: su } = await d.from('urunler').select('*').in('anahtar', secim.liste.map((x: any) => x.anahtar)); for (const x of su || []) secimUrun.set(x.anahtar, x); }
  const secimTaze = secim && Date.now() - Date.parse(secim.tarih) < 36 * 3_600_000;
  const secimListe = secimTaze ? secim!.liste.map((s: any) => ({ u: secimUrun.get(s.anahtar), neden: `${s.kaynak} · ${s.puan}/100 · ${s.neden}`, s }))
    .filter((x: any) => x.u && !ekli.has(x.u.anahtar) && !x.u.puan_detay?.gec && x.s?.karar !== 'izle').slice(0, 3) : null;
  // Analiz eskiyse (36 saat) arka planda yenile; yedek liste gösterme (elenmemiş ürün kafa karıştırır)
  if (gunModu && !secimTaze) { const { finaliTazele } = await import('@/lib/final'); await finaliTazele(); }
  const yedekAdaylar = gunModu ? urunler
    .filter((u: any) => !ekli.has(u.anahtar) && !u.puan_detay?.gec && !u.kural_disi && u.problem_analiz?.riskli !== true && u.problem_analiz?.siradan !== true
      && !ELE.test(metinAd(u)) && u.puan_detay?.trend?.yon !== 'falling' && (u.problem_puan ?? 0) >= 50 && !kanitAnaliz(u).sprey && Number(u.magaza_sayisi || 0) <= 6)
    .map((u: any) => ({ u, neden: adayNeden(u) }))
    .filter((x: any) => x.neden)
    .sort((a: any, b: any) => skorGun(b.u) - skorGun(a.u))
    .slice(0, 5) : [];
  const gunAdaylari = secimListe ?? [];
  void yedekAdaylar;
  // 🆕 Son 24 saatte bulunan ürünler, kaynağa göre (ana ekranda "nerede bu ürünler?" sorusu kalmasın)
  const gun1 = new Date(Date.now() - 26 * 3_600_000).toISOString();
  const { data: yeniler } = gunModu ? await d.from('urunler').select('anahtar,ad,gorsel_url,asama,problem_analiz,problem_puan,puan,kural_disi,puan_detay').eq('ulke', ulke).gte('ilk_goruldu', gun1).order('puan', { ascending: false }).limit(200) : { data: [] as any[] };
  const yeniKaynak = (u: any) => podMu(u) ? '🎨 POD' : u.asama === 'pipi' ? '🎯 Pipispy' : u.asama === 'alibaba' ? '🏭 Alibaba' : u.asama === 'ig' ? '📸 Instagram' : u.asama === 'cj' ? '📦 CJ' : u.asama === 'abd' ? '🇺🇸 ABD' : u.asama === 'rakip' ? '🏪 Rakip' : '🇩🇪 Meta';
  // Sadece işe yarayanlar: problem puanı ≥ 50, yasaklı kategori (takviye, kozmetik, tıbbi…) değil, riskli/sıradan değil
  const isimMetni = (u: any) => `${u.ad || ''} ${u.problem_analiz?.urun_adi_de || ''} ${u.problem_analiz?.urun_adi || ''}`;
  const yeniPazar: Map<string, any> = (yeniler || []).length ? await pazarSonuclari((yeniler || []).map((u: any) => u.anahtar)).catch(() => new Map()) : new Map();
  // Mağazada zaten benzeri olan ürünler (ör. ikinci bir GPS tracker) tekrar önerilmez
  const { data: magTs } = gunModu ? await d.from('ai_taslak').select('anahtar').not('shopify_id', 'is', null) : { data: [] as any[] };
  const { data: magUr } = (magTs || []).length ? await d.from('urunler').select('anahtar,ad,problem_analiz').in('anahtar', (magTs || []).map((x: any) => x.anahtar)) : { data: [] as any[] };
  const kelimeler = (t: string) => new Set(t.toLowerCase().replace(/[^a-z0-9äöüß ]+/g, ' ').split(/\s+/).filter(w => w.length >= 4 && !/^(mini|set|für|with|neu|premium|pro|tragbar|portable|smart)$/.test(w)));
  const magazaKelime: Set<string>[] = (magUr || []).map((u: any) => kelimeler(`${u.ad || ''} ${u.problem_analiz?.urun_adi_de || ''}`));
  const magazadaVar = (u: any) => { if ((magTs || []).some((x: any) => x.anahtar === u.anahtar)) return true; const k = kelimeler(isimMetni(u)); return magazaKelime.some((m: Set<string>) => [...k].filter(w => m.has(w)).length >= 2); };
  const yeniGruplar = ['🎯 Pipispy', '🇩🇪 Meta', '📸 Instagram', '🏭 Alibaba', '📦 CJ', '🇺🇸 ABD', '🏪 Rakip', '🎨 POD'].map(k => ({ k, l: (yeniler || []).filter((u: any) => !u.kural_disi && yeniKaynak(u) === k && !magazadaVar(u)
    && !ELE.test(isimMetni(u)) && u.problem_analiz?.riskli !== true && u.problem_analiz?.siradan !== true && (k === '🎨 POD' || (u.problem_puan ?? 0) >= 50)
    && !['ucuz', 'dikkat'].includes(String(yeniPazar.get(u.anahtar)?.karar)))
    .sort((a: any, b: any) => (b.problem_puan ?? 0) - (a.problem_puan ?? 0)) })).filter(g => g.l.length);
  // 💬 Instagram ürünleri: en çok "almak istiyorum" yorumu alanlar
  const { data: igUr } = gunModu ? await d.from('urunler').select('anahtar,ad,gorsel_url,puan_detay,problem_puan').eq('asama', 'ig').gte('guncellendi', new Date(Date.now() - 7 * 86_400_000).toISOString()).limit(150) : { data: [] as any[] };
  // Sıra: GÜNLÜK hız (satın alma yorumu + izlenme / reel yaşı). Eski viral değil, yeni patlayan önde.
  // Satın alma yorumu izlenmeden çok daha değerli: 1 "istiyorum" yorumu = 2.000 izlenme
  const igHiz = (u: any) => ((u.puan_detay?.ig?.yorum?.tahmin ?? 0) * 2000 + Number(u.puan_detay?.ig?.izlenme || 0)) / Math.max(1, Number(u.puan_detay?.ig?.yas ?? 30));
  const igSirali = (igUr || []).filter((u: any) => !ELE.test(String(u.ad || '')) && (u.puan_detay?.ig?.yas ?? 0) <= 30 && (u.problem_puan == null || u.problem_puan >= 40) && (!u.puan_detay?.ig?.yorum || u.puan_detay.ig.yorum.tahmin >= 5) && !magazadaVar(u)).sort((a: any, b: any) => igHiz(b) - igHiz(a)).slice(0, 8);
  const igSayildi = (igUr || []).some((u: any) => u.puan_detay?.ig?.yorum);
  // Sayılmamış Instagram ürünü varsa yorum sayımını arka planda kendiliğinden başlat (düğme gerekmez)
  if (gunModu && (igUr || []).length && !igSayildi) {
    const base = (process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '')).replace(/\/$/, '');
    try { await fetch(`${base}/api/is?secret=${encodeURIComponent(process.env.CRON_SECRET || '')}&gorev=igyorum`, { method: 'POST', signal: AbortSignal.timeout(1500) }); } catch { /* arka planda sürer */ }
  }
  // 📸 Instagram'ın bulduğu mağazalar ve onlardan gelen ürünler
  const { data: igT } = gunModu ? await d.from('taramalar').select('ozet,bitti').eq('platform', 'ig').eq('durum', 'bitti').order('basladi', { ascending: false }).limit(3) : { data: [] as any[] };
  const igMagazalar: string[] = Array.from(new Set<string>((igT || []).flatMap((x: any) => x.ozet?.magazalar || [])));
  const { data: igU } = igMagazalar.length ? await d.from('urunler').select('anahtar,ad,gorsel_url,problem_analiz,puan_detay').eq('asama', 'rakip').overlaps('magazalar', igMagazalar).order('guncellendi', { ascending: false }).limit(12) : { data: [] as any[] };
  const igUrunler = igU || [];
  // 🛰 Ana ekran paneli verileri
  const { data: tsl } = gunModu ? await d.from('ai_taslak').select('durum').not('shopify_id', 'is', null) : { data: [] as any[] };
  const yayindaSay = (tsl || []).filter((x: any) => x.durum === 'yayinda').length;
  const onaySay = (tsl || []).filter((x: any) => x.durum !== 'yayinda').length;
  const kaynakSay = [
    { ad: 'Meta 🇩🇪', a: 'aktif', n: urunler.filter((u: any) => ['peron', 'isiniyor', 'kalkti', 'izleniyor'].includes(u.asama)).length, renk: '#1F5FBF' },
    { ad: 'Pipispy 🎯', a: 'pipi', n: urunler.filter((u: any) => u.asama === 'pipi').length, renk: '#E0457B' },
    { ad: 'CJ 📦', a: 'cj', n: urunler.filter((u: any) => u.asama === 'cj').length, renk: '#FFCC00' },
    { ad: 'ABD 🇺🇸', a: 'abd', n: urunler.filter((u: any) => u.asama === 'abd').length, renk: '#1A9A5C' },
    { ad: 'Rakip 🏪', a: 'rakip', n: urunler.filter((u: any) => u.asama === 'rakip').length, renk: '#C98A0B' },
  ];
  const kaynakToplam = Math.max(1, kaynakSay.reduce((a, b) => a + b.n, 0));
  const blipler = gunAdaylari.slice(0, 5).map((x: any, i: number) => {
    const puan = Number(String(x.neden).match(/(\d+)\/100/)?.[1] || 70);
    const aci = (i * 72 + 25) * Math.PI / 180; const r = 18 + (100 - Math.min(99, puan)) * 0.55;
    return { x: 60 + r * Math.cos(aci), y: 60 + r * Math.sin(aci), puan };
  });
  // Kalkışa hazır: yasaklı kategoriler (takviye, sağlık cihazı, kozmetik…) burada da gösterilmez
  const tablo = urunler.filter((u: any) => ['peron', 'isiniyor'].includes(u.asama) && !ELE.test(`${u.ad || ''} ${u.problem_analiz?.urun_adi_de || ''} ${u.problem_analiz?.urun_adi || ''}`) && u.problem_analiz?.riskli !== true)
    .sort((a: any, b: any) => SIRA.indexOf(a.asama) - SIRA.indexOf(b.asama) || b.puan - a.puan).slice(0, 6);

  const anahtarlar = goster.map((u: any) => u.anahtar);
  const pazar = await pazarSonuclari(anahtarlar).catch(() => new Map());
  const { data: gecmis } = anahtarlar.length
    ? await d.from('urun_gecmisi').select('anahtar,tarih,aktif_reklam').in('anahtar', anahtarlar).gte('tarih', new Date(Date.now() - 14 * 86_400_000).toISOString().slice(0, 10)).order('tarih').limit(1000)
    : { data: [] as any[] };
  const seri = new Map<string, number[]>();
  for (const g of gecmis || []) (seri.get(g.anahtar) || seri.set(g.anahtar, []).get(g.anahtar)!).push(g.aktif_reklam);

  const { data: son } = await d.from('taramalar').select('*').eq('ulke', ulke).eq('platform', 'meta').order('basladi', { ascending: false }).limit(1);
  const t = son?.[0];
  const abdIlerleme = await abdDurum().catch(() => null);
  const link = (a: string) => `/?ulke=${ulke}&asama=${a}${kuralDisiGoster ? '&kural=1' : ''}`;
  const saat = t ? new Date(t.basladi).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : null;

  const filtreler: [string, string, number][] = [
    ['kanit', '💰 Kanıtlı kazananlar', urunler.filter((u: any) => kanitAnaliz(u).kanitli && !ELE.test(String(u.ad || '')) && u.problem_analiz?.riskli !== true).length],
    ['abd', '🇺🇸→🇩🇪 Fırsatlar', urunler.filter((u: any) => u.asama === 'abd' && (u.problem_puan ?? 0) >= 65 && u.problem_analiz?.siradan !== true && !ELE.test(String(u.ad || ''))).length],
    ['problem', '🧩 Problem çözenler', urunler.filter((u: any) => (u.problem_puan ?? 0) >= 50).length],
    ['aktif', 'Peron ve ısınan', (sayac.peron || 0) + (sayac.isiniyor || 0)],
    ['peron', 'Peronda', sayac.peron || 0],
    ['isiniyor', 'Isınıyor', sayac.isiniyor || 0],
    ['izleniyor', 'İzlenen', sayac.izleniyor || 0],
    ['kalkti', 'Kalktı', sayac.kalkti || 0],
    ['favori', '★ Favoriler', urunler.filter((u: any) => u.favori).length],
    ['vurus', '🔥 Haftanın vuruşları', Math.min(10, urunler.filter((u: any) => (u.puan_detay?.vay?.puan ?? 0) >= 50 && u.puan_detay?.trend?.yon !== 'falling').length)],
    ['rakip', '🏪 Rakip yenileri', urunler.filter((u: any) => u.asama === 'rakip').length],
    ['cj', '📦 CJ yükselenler', urunler.filter((u: any) => u.asama === 'cj').length],
    ['pod', "🎨 POD'a uygun", podListe.length],
  ];

  return (
    <>
      <div className="baslik">
        <div>
          <h1>{ULKELER[ulke]?.ad || ulke}: kazanmaya başlayan ürünler</h1>
          <p>Küçük Shopify mağazalarının yeni ölçeklediği ürünler. Tren kalkmadan, yani pazar doymadan önce yakala.</p>
        </div>
        {ulkeler.length > 1 && (
          <div className="ulke" aria-label="Ülke">
            {ulkeler.map(u => <a key={u.kod} href={`/?ulke=${u.kod}`} className={u.kod === ulke ? 'on' : ''}>{u.kod}</a>)}
          </div>
        )}
      </div>

      {sp.mesaj && <p className="bilgi">{sp.mesaj}</p>}
      {abdIlerleme && (
        <a className="pn ilerleme" href={`/?ulke=${ulke}&asama=abd`}>
          <meta httpEquiv="refresh" content="15" />
          <div className="ilerleme-ust"><span>{abdIlerleme.metin}</span><b>%{abdIlerleme.yuzde}</b></div>
          <div className="ilerleme-bar"><span style={{ width: `${abdIlerleme.yuzde}%` }} /></div>
          <small className="mu">{abdIlerleme.kalanDk ? `Yaklaşık ${abdIlerleme.kalanDk} dk kaldı · ` : ''}Sayfa 15 saniyede bir kendiliğinden yenilenir.</small>
        </a>
      )}
      {gunModu && (
        <section className="pn" aria-label="Günün 5 adayı" style={{ padding: '14px 16px' }}>
          <h2 style={{ margin: '0 0 4px' }}>🏆 Bugünün ürünleri</h2>
          <p className="mu sm" style={{ margin: '0 0 10px' }}>Bütün kaynaklar (Meta reklamları, Instagram organik videoları, PiPiADS, rakip mağazalar, CJ, ABD) her gün taranır. Buraya sadece şu 4 kapıdan geçen ürünler gelir: <b>1)</b> marka ya da yasaklı değil, <b>2)</b> satış/talep kanıtı var (2+ mağaza, 14+ gün reklam ya da Instagram'da 5+ "almak istiyorum" yorumu), <b>3)</b> Amazon.de'de ucuzu yok, <b>4)</b> alış × 2,5 Amazon fiyatının altında.</p>
          <p className="mu sm" style={{ margin: '0 0 8px' }}>{secimTaze ? `Son analiz: ${new Date(secim!.tarih).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : secimHata || '⏳ Analiz yenileniyor, birkaç dakika sonra sayfayı yenile.'}</p>
          {secimTaze && !gunAdaylari.length && <p style={{ fontWeight: 600 }}>Bugün 4 kapıdan geçen ürün yok. Zorla ürün eklemek para kaybettirir; yarınki taramayı bekle. Bu arada Instagram'da gördüğün bir ürünü aşağıya yapıştırıp incelet.</p>}
          <div style={{ display: 'grid', gap: 10 }}>
            {gunAdaylari.map(({ u, neden, s }: any) => (
              <div key={u.anahtar} className="aday-kart">
                <a href={`/urun/${encodeURIComponent(u.anahtar)}`} className="aday-g" style={bg(u.gorsel_url)} aria-label={u.ad}>
                  {String(neden).match(/(\d+)\/100/) && <span className="aday-puan">{String(neden).match(/(\d+)\/100/)![1]}</span>}
                </a>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <a href={`/urun/${encodeURIComponent(u.anahtar)}`} style={{ fontWeight: 700, display: 'block' }}>{u.problem_analiz?.urun_adi_de || u.problem_analiz?.urun_adi || u.ad}</a>
                  {s?.karar && <span className={`chip ${s.karar === 'ekle' ? 't-ok' : ''}`} style={{ display: 'inline-block', margin: '2px 0', fontWeight: 700 }}>{s.karar === 'ekle' ? '✅ Ekle: kanıtı güçlü' : '🧪 Ekle ve önce organik videoyla test et'}</span>}
                  <small style={{ display: 'block' }}>{s?.kaynak ? `${s.kaynak} · ${s.neden}` : neden}</small>
                  {s?.kanitlar?.length ? <ul className="sm" style={{ margin: '4px 0', paddingLeft: 18 }}>{s.kanitlar.map((k: string, n: number) => <li key={n}>{k}</li>)}</ul> : null}
                  {s?.risk && <small style={{ display: 'block', color: '#b54708' }}>⚠️ {s.risk}</small>}
                  {ELEKTRIK.test(metinAd(u)) && <small style={{ display: 'block', color: '#b54708' }}>⚡ Elektrikli: tedarikçiden CE belgesi iste, WEEE kaydını kontrol et</small>}
                  {(u.problem || u.problem_analiz?.problem) && <small className="mu" style={{ display: "block" }}>🧩 {String(u.problem || u.problem_analiz?.problem).slice(0, 90)}</small>}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <form action={tekTusEkle}>
                    <input type="hidden" name="anahtar" value={u.anahtar} /><input type="hidden" name="yayinla" value="1" /><input type="hidden" name="geri" value={`/?ulke=${ulke}`} />
                    <GonderButon bekleme="Ekleniyor">Ekle</GonderButon>
                  </form>
                  <form action={gecAction}>
                    <input type="hidden" name="anahtar" value={u.anahtar} />
                    <button className="ghost">Geç</button>
                  </form>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {gunModu && gk && gk.satirlar.length > 0 && (
        <section className="pn" aria-label="Bu sabahın kararları" style={{ padding: '14px 16px' }}>
          <h2 style={{ margin: '0 0 4px' }}>🎯 Bu sabahın kararları</h2>
          <p className="mu sm" style={{ margin: '0 0 10px' }}>Radardaki en umut verici {gk.satirlar.length} ürün her sabah otomatik kontrol edilir (Amazon.de, Almanya reklamları, tedarikçi fiyatı). {new Date(gk.tarih).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</p>
          <div style={{ display: 'grid', gap: 8 }}>
            {gk.satirlar.map(r => (
              <a key={r.anahtar} href={`/urun/${encodeURIComponent(r.anahtar)}`} className="aday-kart" style={{ color: 'inherit' }}>
                <span className="aday-g" style={r.gorsel ? { backgroundImage: `url("${String(r.gorsel).replace(/"/g, '%22')}")` } : {}} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <b style={{ display: 'block' }}>{r.ad}</b>
                  {r.k?.durum === 'bitti' && r.k.karar ? <><span className={`tag ${KARAR_ETIKET[r.k.karar][1]}`}>{KARAR_ETIKET[r.k.karar][0]}</span> <small className="mu">{r.k.puan}/100</small><small style={{ display: 'block' }}>{r.k.ozet}</small></>
                    : <small className="mu">{r.k?.durum === 'hata' ? '⚠️ Kontrol başarısız – ürüne girip yeniden dene' : '⏳ Kontrol ediliyor…'}</small>}
                </span>
              </a>
            ))}
          </div>
        </section>
      )}
      {gunModu && (!gk || !gk.satirlar.length) && (
        <form action={gunlukKararSimdi} className="pn" style={{ padding: '12px 16px' }}>
          <b>🎯 Radardaki en iyi 5 ürün satar mı?</b>
          <p className="mu sm" style={{ margin: '4px 0 8px' }}>Her sabah otomatik yapılır. Beklemek istemezsen şimdi başlat (~0,30 $).</p>
          <GonderButon bekleme="Kontroller başlatılıyor…">🎯 Şimdi karar ver</GonderButon>
        </form>
      )}
      {gunModu && (
        <form action={linkIncele} className="pn link-kutu" aria-label="Link ile ürün incele">
          <label htmlFor="lnk"><b>📎 Gördüğün ürünü incelet</b><small>Instagram reel/post, TikTok videosu, bir mağazanın ürün linki ya da tedarikçi linki (Alibaba, AliExpress, CJ) yapıştır: problem puanı, Amazon.de kontrolü ve tedarikçi gelir. Otomatik eklenmez.</small></label>
          <div><input id="lnk" name="link" type="url" inputMode="url" placeholder="Instagram, TikTok, mağaza ya da tedarikçi linki" required />
          <GonderButon bekleme="İnceleniyor…|Video/sayfa okunuyor ve ürün çıkarılıyor (~1 dk).">İncele</GonderButon></div>
          <div className="sm" style={{ marginTop: 10 }}>
            <b>🎯 PiPiADS'te elle tara</b> (Almanya, 14+ gündür yayında). Beğendiğin reklamın mağaza linkini yukarı yapıştır.
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
              {PIPI_ARAMALAR.map(([ad, k]) => <a key={ad} className="pipi-btn" target="_blank" rel="noopener noreferrer" href={pipiLink(k)}>{ad}</a>)}
            </div>
            <div style={{ marginTop: 10 }}><b>🇺🇸 ABD'de viral → Almanya'da yok</b> (son 90 günde açılmış, 14+ gündür yayında, en çok izlenen). Linki yapıştırınca radar Amazon.de ve Almanya reklamlarına bakar; Almanya'da doluysa 🔴 SATMA der.</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
              {PIPI_ABD.map(([ad, k]) => <a key={'us' + ad} className="pipi-btn" target="_blank" rel="noopener noreferrer" href={pipiLink(k, 'US')}>{ad}</a>)}
            </div>
          </div>
        </form>
      )}
      <details className="gelismis" open={!gunModu}>
      <summary className="pn" style={{ cursor: 'pointer', fontWeight: 700, padding: '10px 16px' }}>⚙️ Gelişmiş (tüm sekmeler, taramalar, listeler)</summary>
      <div style={{ display: 'grid', gap: 12, margin: '12px 0' }}>
      {gunModu && (
        <section className="radar-pano" aria-label="Günün özeti">
          <div className="rp-sol">
            <div className="rp-ust">🛰 Vuruş Radarı · {new Date().toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', weekday: 'long', day: '2-digit', month: '2-digit' })}</div>
            <div className="rp-baslik">{gunAdaylari.length ? <>Bugün <b>{gunAdaylari.length}</b> güçlü aday yakalandı</> : <>Bugün radar sessiz</>}</div>
            <div className="rp-kpi">
              <div><span>🛰</span><b>{t?.ozet?.reklam ? sayiYaz(t.ozet.reklam) : '–'}</b><small>reklam okundu</small></div>
              <div><span>🎯</span><b>{urunler.length}</b><small>radarda ürün</small></div>
              <div><span>🚀</span><b>{gunAdaylari.length}</b><small>günün adayı</small></div>
              <div><span>🛍</span><b>{yayindaSay}</b><small>mağazada</small></div>
              <a href="/urunlerim?f=taslak" className={onaySay ? 'dikkat' : ''}><span>📝</span><b>{onaySay}</b><small>onay bekliyor</small></a>
            </div>
            <div className="rp-kaynak" aria-label="Kaynaklara göre ürünler">
              <div className="rp-bar">{kaynakSay.map(k => k.n > 0 && <i key={k.ad} style={{ width: `${(k.n / kaynakToplam) * 100}%`, background: k.renk }} />)}</div>
              <div className="rp-lejant">{kaynakSay.map(k => <a key={k.ad} href={`/?ulke=${ulke}&asama=${k.a}`} style={{ color: 'inherit' }}><i style={{ background: k.renk }} />{k.ad} <b>{k.n}</b> ›</a>)}</div>
              <small style={{ color: '#9FB6DA', display: 'block', marginTop: 4 }}>Bir kaynağa dokun: o kaynağın bütün ürünleri açılır.</small>
            </div>
          </div>
          <svg className="rp-radar" viewBox="0 0 120 120" aria-hidden="true">
            <defs><radialGradient id="rpz" cx="50%" cy="50%" r="50%"><stop offset="0%" stopColor="#1C3D73" /><stop offset="100%" stopColor="#0B1F42" /></radialGradient>
              <linearGradient id="rps" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stopColor="#FFCC00" stopOpacity="0" /><stop offset="100%" stopColor="#FFCC00" stopOpacity=".55" /></linearGradient></defs>
            <circle cx="60" cy="60" r="58" fill="url(#rpz)" stroke="#2C5291" />
            {[44, 30, 16].map(r => <circle key={r} cx="60" cy="60" r={r} fill="none" stroke="#2C5291" strokeWidth=".6" />)}
            <path d="M60 2V118M2 60H118" stroke="#2C5291" strokeWidth=".5" />
            <g className="rp-tarama"><path d="M60 60 L60 2 A58 58 0 0 1 110 31 Z" fill="url(#rps)" /></g>
            {blipler.map((b: any, i: number) => <g key={i}><circle cx={b.x} cy={b.y} r="5" fill="#FFCC00" opacity=".25" className="rp-nabiz" style={{ animationDelay: `${i * .4}s` }} /><circle cx={b.x} cy={b.y} r="2.4" fill="#FFCC00" /></g>)}
            <circle cx="60" cy="60" r="2" fill="#fff" />
          </svg>
        </section>
      )}
      {gunModu && <SistemDurumu geri={`/?ulke=${ulke}`} />}
      {gunModu && yeniGruplar.length > 0 && (
        <section className="pn" style={{ padding: '14px 16px' }} aria-label="Bugün bulunanlar">
          <h2 style={{ margin: '0 0 4px' }}>🆕 Bugün bulunanlar</h2>
          <p className="mu sm" style={{ margin: '0 0 8px' }}>Son taramalarda bulunan yeni ürünlerden sadece bir derdi çözenler (problem puanı 50+), yasaklı kategoriler hariç. En güçlü solda. Ürüne dokun: detay, tedarikçi ve Ekle.</p>
          {yeniGruplar.map(g => (
            <div key={g.k} style={{ marginBottom: 12 }}>
              <b className="sm">{g.k} · {g.l.length}</b>
              <div className="yatay-liste">
                {g.l.slice(0, 12).map((u: any) => (
                  <a key={u.anahtar} href={`/urun/${encodeURIComponent(u.anahtar)}`} className="yatay-kart">
                    <span style={bg(u.gorsel_url)} />
                    <small>{String(u.problem_analiz?.urun_adi_de || u.problem_analiz?.urun_adi || u.ad).slice(0, 44)}</small>
                    {u.problem_puan != null && <em>🧩 {u.problem_puan}{yeniPazar.get(u.anahtar)?.durum === 'bitti' ? ` · 🛒 ${yeniPazar.get(u.anahtar)?.karar === 'yok' ? 'Amazon\'da yok' : 'Amazon iyi'}` : ' · 🛒 ?'}</em>}
                    {(u.puan_detay?.ig?.yorum?.tahmin ?? 0) > 0 && <small style={{ display: 'block', color: 'var(--ok)', fontWeight: 700 }}>💬 ~{u.puan_detay.ig.yorum.tahmin} kişi almak istiyor</small>}
                  </a>
                ))}
              </div>
            </div>
          ))}
        </section>
      )}
      {gunModu && igSirali.length > 0 && (
        <section className="pn" style={{ padding: '14px 16px' }} aria-label="Instagram ürünleri">
          <h2 style={{ margin: '0 0 4px' }}>💬 Instagram ürünleri: kaç kişi almak istiyor?</h2>
          <p className="mu sm" style={{ margin: '0 0 8px' }}>Son 30 gün içinde paylaşılmış organik reels'lerdeki ürünler. Sadece "link / nereden alırım / istiyorum" yorumları sayılır; beğeni ve 😍 talep sayılmaz. Sıra GÜNLÜK hıza göre: bu hafta patlayan, 2 ay önceki eski viralden önce gelir.</p>
          <div className="yatay-liste">
            {igSirali.map((u: any) => (
              <a key={u.anahtar} href={`/urun/${encodeURIComponent(u.anahtar)}`} className="yatay-kart">
                <span style={bg(u.gorsel_url)} />
                <small>{String(u.ad).slice(0, 44)}</small>
                {u.puan_detay?.ig?.yorum ? <em style={{ color: 'var(--ok)' }}>💬 ~{u.puan_detay.ig.yorum.tahmin} kişi</em> : <em>💬 sayılmadı</em>}
                <small style={{ display: 'block', fontWeight: 700, color: (u.puan_detay?.ig?.yas ?? 99) <= 14 ? 'var(--ok)' : 'inherit' }}>🕒 {u.puan_detay?.ig?.yas ?? '?'} gün önce{(u.puan_detay?.ig?.yas ?? 99) <= 14 ? ' · taze' : ''}</small>
                <small className="mu">{(() => { const v = Number(u.puan_detay?.ig?.izlenme || 0); return v >= 1e6 ? `${(v / 1e6).toFixed(1).replace('.', ',')} Mio` : `${Math.round(v / 1000)} bin`; })()} izlenme{u.problem_puan != null ? ` · 🧩 ${u.problem_puan}` : ''}</small>
              </a>
            ))}
          </div>
          {!igSayildi && <p className="sm mu" style={{ margin: '8px 0 0' }}>⏳ Yorumlar şu an arka planda sayılıyor, 1 dakika sonra sayfayı yenile.</p>}
        </section>
      )}
      {gunModu && igMagazalar.length > 0 && (
        <section className="pn" style={{ padding: '14px 16px' }} aria-label="Instagram'ın bulduğu mağazalar">
          <h2 style={{ margin: '0 0 4px' }}>📸 Instagram'ın bulduğu mağazalar</h2>
          <p className="mu sm" style={{ margin: '0 0 8px' }}>Organik viral reels'lerden bulunan Shopify mağazaları. Ürünleri her sabah rakip takibiyle radara girer, satış hareketi olanlar Günün adaylarına çıkar.</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
            {igMagazalar.map(m => <a key={m} href={`https://${m}`} target="_blank" className="chip">{m} ↗</a>)}
          </div>
          {igUrunler.length ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(110px,1fr))', gap: 10 }}>
              {igUrunler.map((u: any) => (
                <a key={u.anahtar} href={`/urun/${encodeURIComponent(u.anahtar)}`} style={{ color: 'inherit' }}>
                  <div style={{ ...bg(u.gorsel_url), aspectRatio: '1', borderRadius: 10 }} />
                  <small style={{ display: 'block', marginTop: 4, lineHeight: 1.2 }}>{String(u.problem_analiz?.urun_adi_de || u.ad).slice(0, 50)}</small>
                  {(u.puan_detay?.rakip?.satis7 ?? 0) > 0 && <small style={{ color: 'var(--ok)', fontWeight: 700 }}>🛒 {u.puan_detay.rakip.satis7}/7 gün satış</small>}
                </a>
              ))}
            </div>
          ) : (
            <form action={rakipSimdi}>
              <input type="hidden" name="geri" value={`/?ulke=${ulke}`} />
              <GonderButon className="ghost" bekleme="Mağazalar okunuyor…|İzlenen mağazaların ürünleri okunuyor ve süzülüyor (1–2 dk).">🏪 Bu mağazaların ürünlerini şimdi getir</GonderButon>
            </form>
          )}
        </section>
      )}
      {gunModu && <section className="pn" style={{ padding: '10px 16px' }}>
          <details style={{ margin: '0 0 10px' }}>
            <summary className="sm" style={{ cursor: 'pointer', fontWeight: 600 }}>🔎 Elle tarama başlat</summary>
            <div style={{ marginTop: 8 }}>
          <form action={finalSimdi} style={{ margin: '0 0 8px' }}>
            <input type="hidden" name="geri" value={`/?ulke=${ulke}`} />
            <GonderButon bekleme="Analiz ediliyor…|Tüm kaynakların ürünleri tek tek puanlanıyor (~1 dk). Sayfadan çıkma.">🧠 Şimdi hepsini analiz et</GonderButon>
          </form>
          <form action={igSimdi} style={{ margin: '0 0 8px' }}>
            <input type="hidden" name="geri" value={`/?ulke=${ulke}`} />
            <GonderButon className="ghost" bekleme="Başlatılıyor…">📸 Instagram'da organik viral mağazaları ara</GonderButon>
          </form>
          <form action={cjSimdi} style={{ margin: '0 0 12px' }}>
            <input type="hidden" name="geri" value={`/?ulke=${ulke}`} />
            <GonderButon className="ghost" bekleme="CJ taranıyor…|CJ kataloğu okunuyor ve ürünler puanlanıyor (1–2 dk). Sayfadan çıkma.">📦 CJ avcısı: şimdi CJ'de ara</GonderButon>
          </form>
            </div>
          </details>
      </section>}
      </div>
      <section className="tablo" aria-label="Peronda bekleyen ürünler">
        <div className="tablo-bas">
          <h2>Kalkışa hazır</h2>
          <span className="saat">{saat ? `Son tarama ${saat}` : 'Henüz tarama yok'}{t?.ozet?.reklam ? `, ${sayiYaz(t.ozet.reklam)} reklam okundu` : ''}</span>
        </div>
        {tablo.length ? (
          <>
            <div className="satir-t bas-s" aria-hidden="true">
              <span>Mağaza</span><span /><span>Ürün</span><span className="gizle">Reklam</span><span className="gizle">Fiyat</span><span>Durum</span>
            </div>
            {tablo.map((u: any) => (
              <a key={u.anahtar} className="satir-t" href={`/urun/${encodeURIComponent(u.anahtar)}`}>
                <span className="gleis" title="Bu ürünü reklamla satan Shopify mağazası sayısı">{u.magaza_sayisi}</span>
                <span className="kucuk-g" style={bg(u.gorsel_url)} />
                <span className="ad">{u.problem_analiz?.urun_adi || u.ad}<small>İlk reklam {gunOnce(u.ilk_reklam) ?? '–'} gün önce, {(u.magazalar || []).slice(0, 2).join(', ')}</small></span>
                <span className="deger gizle">{u.aktif_reklam}<small>{u.son7 ? `+${u.son7} bu hafta` : 'ürün reklamı'}</small></span>
                <span className="deger gizle">{para(u.fiyat)}<small>rakip fiyatı</small></span>
                <span className={`durum-t ${u.asama}`}>{u.asama === 'peron' ? 'Şimdi bin' : 'Isınıyor'}</span>
              </a>
            ))}
          </>
        ) : <p className="tablo-bos">Şu an peronda tren yok. Isınan ürünler 4. günlerinde buraya gelir.</p>}
      </section>

      <nav className="filtre" aria-label="Aşama filtresi">
        {filtreler.map(([k, ad, n]) => <a key={k} href={link(k)} className={asama === k ? 'on' : ''}>{ad} <b>{n}</b></a>)}
        <span className="ayir" />
        <a href={`/?ulke=${ulke}&asama=${asama}${kuralDisiGoster ? '' : '&kural=1'}`}>{kuralDisiGoster ? 'Kural dışıları gizle' : 'Kural dışıları göster'}</a>
      </nav>

      <details className="pn" style={{ padding: '10px 16px' }} open={['abd', 'rakip', 'vurus'].includes(asama)}>
        <summary style={{ cursor: 'pointer', fontWeight: 700 }}>🔎 Taramaları elle başlat (ABD Meta, Amazon trend, TikTok Shop, rakip mağazalar, Google Trends, vay puanı)</summary>
        <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
      {(
        <form action={abdSimdi} className="pn" style={{ display: 'flex', gap: 12, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', padding: '12px 16px' }}>
          <input type="hidden" name="geri" value={`/?ulke=${ulke}&asama=abd`} />
          <span className="sm">🇺🇸→🇩🇪 <b>ABD → Almanya boşluğu:</b> her pazartesi ve perşembe ABD'de uzun süredir dönen ve çoğalan reklamlar bulunur, problem çözen en güçlü 6 ürün Almanya'da reklam analizinden geçer. <b>🟢 Reklam boşluğu</b> = ABD'de tutuyor, Almanya'da Meta'da reklamını yapan yok (Amazon/eBay'de yine de satılıyor olabilir, fiyatına bak). Otomatik ekleme önce bu listeden (🟡 Erken, sonra 🟢 Boşluk) seçer.</span>
          <GonderButon className="ghost" bekleme="Başlatılıyor…|ABD reklamları taranıyor; adaylar 10–20 dakikada Almanya analizine girer.">Şimdi ABD tara (Meta)</GonderButon>
        </form>
      )}
      {(
        <form action={amzSimdi} className="pn" style={{ display: 'flex', gap: 12, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', padding: '12px 16px' }}>
          <input type="hidden" name="geri" value={`/?ulke=${ulke}&asama=abd`} />
          <span className="sm">📈 <b>Amazon ABD Movers &amp; Shakers:</b> salı ve cuma, ABD Amazon'da son 24 saatte satışı en çok fırlayan ürünler (ev, mutfak, evcil hayvan, bahçe, oto, bebek, alet, spor). Az yorumlu (yeni) ve problem çözenler Almanya analizine gider.</span>
          <GonderButon className="ghost" bekleme="Başlatılıyor…|Amazon trend listeleri okunuyor; adaylar 10–20 dakikada Almanya analizine girer.">Şimdi Amazon trend tara</GonderButon>
        </form>
      )}
      {(
        <form action={cjSimdi} className="pn" style={{ display: 'flex', gap: 12, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', padding: '12px 16px' }}>
          <input type="hidden" name="geri" value={`/?ulke=${ulke}&asama=cj`} />
          <span className="sm">📦 <b>CJ avcısı:</b> her gün CJdropshipping'te son aylarda eklenip hızla çok mağazanın listelediği (yükselen, doymamış), 3–25 $ alışlı, problem çözen ürünler. Tedarikçisi hazır gelir.</span>
          <GonderButon className="ghost" bekleme="Taranıyor…|CJ kataloğu okunuyor ve ürünler puanlanıyor (1–2 dk).">Şimdi CJ'de ara</GonderButon>
        </form>
      )}
      {(
        <form action={rakipSimdi} className="pn" style={{ display: 'flex', gap: 12, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', padding: '12px 16px' }}>
          <input type="hidden" name="geri" value={`/?ulke=${ulke}&asama=rakip`} />
          <span className="sm">🏪 <b>Rakip mağaza yenileri:</b> izlenen başarılı Alman mağazalarına her gün yeni eklenen ürünler. Kazanan mağaza ürünü test edip para kazanınca kataloğa ekler; ⚠️ <b>tükenmiş</b> olanlar talebin işaretidir. Mağaza listesini Ayarlar'dan düzenle.</span>
          <GonderButon className="ghost" bekleme="Taranıyor…|Mağazaların ürün listeleri okunuyor (~1 dk).">Şimdi mağazaları tara</GonderButon>
        </form>
      )}
      {(
        <form action={trendSimdi} className="pn" style={{ display: 'flex', gap: 12, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', padding: '12px 16px' }}>
          <input type="hidden" name="geri" value={`/?ulke=${ulke}&asama=vurus`} />
          <span className="sm">📈 <b>Google Trends (DE):</b> ürünlerin Almanya'daki arama ilgisi son 4 ayda yükseliyor mu? Düşenler bu listeden çıkar, yükselenler öne geçer. Her gün otomatik.</span>
          <GonderButon className="ghost" bekleme="Kontrol ediliyor…|Google Trends okunuyor (1–3 dk).">Google Trends kontrol et</GonderButon>
        </form>
      )}
      {(
        <form action={vaySimdi} className="pn" style={{ display: 'flex', gap: 12, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', padding: '12px 16px' }}>
          <input type="hidden" name="geri" value={`/?ulke=${ulke}&asama=vurus`} />
          <span className="sm">🔥 <b>Haftanın vuruşları:</b> son 3 haftada bulunan ürünler "vay be" puanıyla sıralanır (3 saniyede gösterilebilir mi, yeni mi, fiyatına değer mi, gerçek derdi çözüyor mu, reklamı kolay mı). En iyi 10 ürün (50+); 🔥 70+ olanlar gerçek "vay be" adayları.</span>
          <GonderButon className="ghost" bekleme="Puanlanıyor…|Yeni ürünler değerlendiriliyor (~1 dk).">Yeni ürünleri puanla</GonderButon>
        </form>
      )}
      {(
        <form action={ttsSimdi} className="pn" style={{ display: 'flex', gap: 12, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', padding: '12px 16px' }}>
          <input type="hidden" name="geri" value={`/?ulke=${ulke}&asama=abd`} />
          <span className="sm">🎵 <b>TikTok Shop ABD:</b> her çarşamba ABD TikTok Shop'ta son 30 günde en hızlı büyüyen ürünler (güzellik cihazları, ev, mutfak, ev aletleri, evcil hayvan, alet). Sadece <b>gerçek bir derdi çözen</b> ürünler (problem puanı 60+) Almanya analizi ve Amazon.de kontrolüne gider; giyim, kozmetik ve sıradan ürünler elenir.</span>
          <GonderButon className="ghost" bekleme="Başlatılıyor…|TikTok Shop ABD en çok satanları okunuyor; adaylar 10–20 dakikada Almanya analizine girer.">Şimdi TikTok Shop tara</GonderButon>
        </form>
      )}
        </div>
      </details>
      <form action={otomatikSimdi} className="pn" style={{ display: 'flex', gap: 12, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', padding: '12px 16px' }}>
        <input type="hidden" name="geri" value={`/?ulke=${ulke}&asama=${asama}`} />
        <span className="sm">🤖 <b>Otomatik ekleme açık:</b> her sabah son analizin en iyisi denenir ama <b>sadece Almanya'da kanıtlıysa</b> eklenir: reklam analizi <b>Tutuyor/Yükselişte</b> demeli ya da rakip mağazada düzenli satış olmalı. Ayrıca Amazon.de'de ucuzu olmamalı ve Almanya'da denenip tutmamış ürün tipi olmamalı. CJ ve ABD ürünleri kanıt yoksa sadece öneri olarak kalır.</span>
        <GonderButon className="ghost" bekleme="Başlatılıyor…|Adaylar reklam analizine gönderiliyor; güçlü çıkan ürün 5–10 dakikada mağazaya eklenir.">Şimdi 1 ürün ekle</GonderButon>
      </form>
      <form action={problemSimdi} className="pn" style={{ display: 'flex', gap: 12, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', padding: '12px 16px' }}>
        <input type="hidden" name="ulke" value={ulke} /><input type="hidden" name="geri" value={`/?ulke=${ulke}&asama=problem`} />
        <span className="sm">🧩 <b>Problem çözücü analizi:</b> her ürünün hangi derdi çözdüğü ve ne kadar güçlü olduğu (0–100). Her sabah yeni ürünler kendiliğinden analiz edilir.</span>
        <GonderButon className="ghost" bekleme="Analiz ediliyor…|Ürünler 20'şerli gruplar halinde puanlanıyor (1–2 dakika).">Şimdi analiz et</GonderButon>
      </form>
      {!goster.length && <div className="pn mu">Bu filtrede ürün yok. Her sabahki taramayla liste dolar.</div>}
      <div className="liste">
        {goster.map((u: any) => {
          const gun = gunOnce(u.ilk_reklam);
          return (
            <article className="kart" key={u.anahtar}>
              <a className="kart-g" href={`/urun/${encodeURIComponent(u.anahtar)}`} style={bg(u.gorsel_url)} aria-label={u.ad}>
                {!u.gorsel_url && <span className="yok">Görsel yok</span>}
                <span className={`asama ${u.asama}`}>{ASAMA_AD[u.asama] || u.asama}</span>
                <span className="puan-p" title="Vuruş puanı (0–100)">{u.puan}</span>
                {u.satis_hizi && HIZ[u.satis_hizi] && <span className="hiz">{HIZ[u.satis_hizi]}</span>}
              </a>
              <div className="kart-ic">
                <label className="sec"><input type="checkbox" name="anahtar" value={u.anahtar} form="toplu" /> Seç</label>
                <h3><a href={`/urun/${encodeURIComponent(u.anahtar)}`}>{u.problem_analiz?.urun_adi || u.ad}</a></h3>
                {u.problem_analiz?.urun_adi && <small className="mu" style={{ marginTop: -4, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 1, WebkitBoxOrient: 'vertical' as const }} title="Rakibin reklam/sayfa başlığı">Rakip başlığı: {u.ad}</small>}
                {u.puan_detay?.trend && <small style={{ color: u.puan_detay.trend.yon === 'rising' ? '#067647' : u.puan_detay.trend.yon === 'falling' ? '#b42318' : '#667085' }}>{trendEtiketi(u.puan_detay.trend)}</small>}
                {u.puan_detay?.vay && <small style={{ fontWeight: 600, color: u.puan_detay.vay.puan >= 70 ? '#c2410c' : '#667085' }}>🔥 Vay be: {u.puan_detay.vay.puan}/100 · {u.puan_detay.vay.neden}</small>}
                {u.problem_puan != null && (
                  <div className={`dert ${u.problem_puan >= 50 ? 'iyi' : ''}`} title={u.problem_analiz?.not || ''}>
                    <b>🧩 {u.problem_puan}</b> {u.problem_analiz?.problem_tr || (u.problem_puan < 30 ? 'Belirgin bir dert çözmüyor' : '')}
                    {u.hedef_kitle ? <small> · {u.hedef_kitle}</small> : null}
                  </div>
                )}
                {u.puan_detay?.abd && (() => {
                  const a = u.puan_detay.abd; const de = a.de ? ABD_SONUC[a.de.sonuc as 'bosluk'] : null;
                  return (
                    <div className={`dert ${de?.[1] === 'iyi' ? 'iyi' : ''}`}>
                      {a.kaynak === 'tiktok'
                        ? <><b>🎵🇺🇸</b> TikTok Shop: 30 günde {sayiYaz(a.satis30)} satış{a.buyume != null ? `, büyüme %${a.buyume}` : ''}{a.fiyatUsd ? ` · ${Number(a.fiyatUsd).toFixed(2)} $` : ''}</>
                        : <><b>🇺🇸</b> {a.enUzunGun} gündür, {a.reklam} reklam{a.yeni7 ? ` (+${a.yeni7} bu hafta 🚀)` : ''}, {a.magaza} mağaza{a.fiyatUsd ? ` · ${a.fiyatUsd.toFixed(2)} $` : ''}</>}
                      <small> · {de ? `${de[0]}${a.de.aktifSatici ? ` (${a.de.aktifSatici} aktif satıcı)` : ''}` : a.durum === 'hata' ? 'Kontrol başlamadı' : a.durum === 'aday' ? '⏸ Aday – Detay\'dan kontrol et' : a.durum === 'elendi' ? '🔴 Amazon\'da ucuz – elendi' : a.durum === 'pazar' ? '🛒 Amazon kontrol ediliyor…' : '🇩🇪 analiz ediliyor…'}</small>
                    </div>
                  );
                })()}
                {(() => {
                  const pz: any = pazar.get(u.anahtar);
                  if (!pz) return null;
                  if (pz.durum !== 'bitti') return <div className="dert"><b>🛒</b> Amazon.de fiyatı kontrol ediliyor…</div>;
                  const k = PAZAR_KARAR[pz.karar as 'yok'];
                  return (
                    <div className={`dert ${k[1] === 'iyi' ? 'iyi' : ''}`}>
                      <b>🛒</b> {k[0]}{pz.ortanca != null ? <small> · {pz.ilan} ilan, ortanca {para(pz.ortanca)}{pz.satisMetni ? ` · ${pz.satisMetni}` : ''}</small> : null}
                    </div>
                  );
                })()}
                {(ELE.test(String(u.ad || '')) || u.problem_analiz?.riskli === true) && <span className="tag t-bad" style={{ alignSelf: 'flex-start' }}>⛔ Eklenemez: tıbbi/takviye/kozmetik/marka</span>}
                {ELEKTRIK.test(String(u.ad || '')) && !ELE.test(String(u.ad || '')) && <span className="tag t-est" style={{ alignSelf: 'flex-start' }} title="Almanya'da elektrikli cihaz satışı için WEEE (stiftung ear) kaydı ve CE işareti gerekir. Tedarikçide WEEE numarası yoksa satma.">⚡ Elektrikli: WEEE/CE kontrol et</span>}
                {u.kural_disi && <span className="tag t-bad" style={{ alignSelf: 'flex-start' }}>Kural dışı: {u.kural_disi}</span>}
                {(() => {
                  const k = kanitAnaliz(u);
                  if (k.testMagaza) return <div className="dert" title="Başlıkta indirim/aciliyet tuzağı var (ör. '47 % RABATT', 'LAST DAY 60% OFF'). Bu tip mağazalar her kategoriden ürünü aynı anda test eder; reklamın uzun süre açık olması satış kanıtı değildir."><b>🎰</b> Test mağazası (tıklama tuzağı başlık): kanıt sayılmaz</div>;
                  if (k.sprey) return <div className="dert" title="Çok reklam ama reklam başına erişim düşük ya da reklamlar çok yeni: genelde Çinli/test mağazalarının deneme reklamları. Satış kanıtı değil."><b>🎯</b> Sprey reklam: çok reklam, az erişim (test makinesi, kanıt değil)</div>;
                  if (!k.sinyaller.length) return null;
                  return <div className={`dert ${k.kanitli ? 'iyi' : ''}`}><b>{k.kanitli ? '💰 Kanıtlı' : '💰'}</b> {k.sinyaller.join(' · ')}</div>;
                })()}
                <div className="fiyat">{!u.fiyat && u.puan_detay?.abd?.fiyatUsd ? <>{Number(u.puan_detay.abd.fiyatUsd).toFixed(2).replace('.', ',')} $ <small className="mu">ABD fiyatı</small></> : <>{para(u.fiyat)}{u.eski_fiyat ? <s>{para(u.eski_fiyat)}</s> : null}</>}</div>
                {u.puan_detay?.abd?.kaynak === 'tiktok' ? (
                <div className="olcu">
                  <div><b>{sayiYaz(u.puan_detay.abd.satis30)}</b><span>satış / 30 gün</span></div>
                  <div><b>%{u.puan_detay.abd.buyume ?? '–'}</b><span>büyüme</span></div>
                  <div><b>{gun ?? '–'}</b><span>gündür satışta</span></div>
                </div>
                ) : (
                <>
                {(u.toplam_erisim || u.son7) ? (
                  <div className={`dert ${(u.erisim_artis_yuzde ?? 0) > 0 || (u.son7 ?? 0) >= 2 ? 'iyi' : ''}`} title="Ölçeklenme: satıcı bu ürüne para basıyor mu?">
                    <b>🚀</b> {u.toplam_erisim ? `${sayiYaz(u.toplam_erisim)} AB erişimi` : ''}{u.erisim_artis_yuzde != null ? ` · ${u.erisim_artis_yuzde > 0 ? '+' : ''}${Math.round(u.erisim_artis_yuzde)}% dünden` : ''}{u.son7 ? ` · +${u.son7} yeni reklam (7 gün)` : ''}
                  </div>
                ) : null}
                <div className="olcu">
                  <div><b>{u.magaza_sayisi}</b><span>satan mağaza</span></div>
                  <div><b>{u.aktif_reklam}</b><span>bu ürünün reklamı</span>{u.son7 ? <div className="art">+{u.son7} bu hafta</div> : null}</div>
                  <div><b>{gun ?? '–'}</b><span>gündür yayında</span></div>
                </div>
                </>
                )}
                <div className="sm mu" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span>
                    {u.yorum != null ? `${sayiYaz(u.yorum)} yorum${u.yorum_artis7 ? ` (+${u.yorum_artis7})` : ''}` : (u.magazalar || []).slice(0, 2).join(', ')}
                    {u.platformlar?.tiktok ? `, TikTok ${u.platformlar.tiktok}` : ''}
                  </span>
                  <Cizgi degerler={seri.get(u.anahtar) || []} w={90} h={26} />
                </div>
                <div className="alt">
                  <div className="lnk">
                    {u.ornek_link && <a href={u.ornek_link} target="_blank" rel="noopener noreferrer">Rakip sayfası ↗</a>}
                    <a href={`/urun/${encodeURIComponent(u.anahtar)}#videolar`}>{u.video_url || u.puan_detay?.abd?.videolar?.some((v: any) => v.video) ? '🎬 Videolar' : 'Detay'}</a>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                  <form action={tekTusEkle}>
                    <input type="hidden" name="anahtar" value={u.anahtar} /><input type="hidden" name="yayinla" value="1" /><input type="hidden" name="geri" value={`/?ulke=${ulke}&asama=${asama}`} />
                    <GonderButon className="yildiz" title="Tek tuşla mağazama ekle" ariaLabel="Mağazama ekle" bekleme="Ekleniyor">🚀</GonderButon>
                  </form>
                  <form action={favoriDegistir}>
                    <input type="hidden" name="anahtar" value={u.anahtar} /><input type="hidden" name="favori" value={u.favori ? '0' : '1'} />
                    <button className={`yildiz${u.favori ? ' on' : ''}`} aria-label={u.favori ? 'Favoriden çıkar' : 'Favoriye ekle'}>{u.favori ? '★' : '☆'}</button>
                  </form>
                  </div>
                </div>
              </div>
            </article>
          );
        })}
      </div>
      <form id="toplu" action={topluEkle} className="toplu-bar">
        <input type="hidden" name="geri" value={`/?ulke=${ulke}&asama=${asama}`} />
        <span><b className="toplu-say" /> ürün seçildi <span className="mu">(en fazla 5)</span></span>
        <GonderButon bekleme="Başlatılıyor…|Her ürün için tedarikçi aranıyor; sayfalar arka planda üretilip mağazaya eklenecek.">🚀 Seçilenleri mağazaya ekle</GonderButon>
      </form>
      <p className="not">
        Vuruş puanı: reklamın ne kadar süredir açık olduğu, yeni reklam açılıp açılmadığı, AB erişimi ve az mağaza. Ürünü kopyalamak serbest; rakibin videosunu, fotoğrafını ve metnini kullanma.
      </p>
      </details>
    </>
  );
}
