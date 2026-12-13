// 🧠 Son analiz ("hepsini analiz et"): tüm kaynakların bulduğu ürünler (🇩🇪 Meta, 📦 CJ, 🇺🇸 ABD/Amazon/TikTok, 🏪 rakip mağazalar)
// tek listede toplanır, kanıtlarıyla birlikte yapay zekâya verilir ve aynı ölçüyle puanlanır. En iyi 5 = "Günün 5 adayı".
// Öncelik: Almanya'da satışı hızlanan (Meta kanıtlı) > dünyada viral + Almanya'da boşluk (CJ/ABD) > rakip yenileri.
import { db } from './db';

export type Secim = { anahtar: string; puan: number; neden: string; kaynak: string; kanitlar?: string[]; risk?: string; karar?: 'ekle' | 'test' | 'izle' };
const GUN = 86_400_000;

export const kaynakAdi = (u: any) => u.asama === 'pipi' ? '🎯 Pipispy' : u.asama === 'alibaba' ? '🏭 Alibaba' : u.asama === 'ig' ? '📸 Instagram' : u.asama === 'cj' ? '📦 CJ' : u.asama === 'abd' ? '🇺🇸 ABD' : u.asama === 'rakip' ? '🏪 Rakip' : '🇩🇪 Meta';

export async function gununSecimi(): Promise<{ tarih: string; liste: Secim[] } | null> {
  const { data, error } = await db().from('ayarlar').select('deger').eq('anahtar', 'gunun_secimi').maybeSingle();
  if (error) throw new Error('Son analiz okunamadı: ' + error.message);
  const v = data?.deger;
  if (!v) return null;
  return typeof v === 'string' ? JSON.parse(v) : v;
}

export async function finalAnaliz(): Promise<string> {
  const d = db();
  const { ELE, ELEKTRIK, podMu } = await import('./abd');
  const { kanitAnaliz } = await import('./kanit');
  const { pazarSonuclari } = await import('./pazar');
  // Henüz problem analizi yapılmamış ürünleri önce puanlat (ucuz model)
  try { const { problemAnalizi } = await import('./problem'); await problemAnalizi('DE', 60); } catch { /* opsiyonel */ }
  const { data: hepsi } = await d.from('urunler').select('*').eq('ulke', 'DE').is('kural_disi', null)
    .in('asama', ['peron', 'isiniyor', 'kalkti', 'izleniyor', 'abd', 'rakip', 'cj', 'ig', 'alibaba', 'pipi']).gte('problem_puan', 45).order('puan', { ascending: false }).limit(800);
  const { data: ekliler } = await d.from('ai_taslak').select('anahtar').not('shopify_id', 'is', null);
  const ekli = new Set((ekliler || []).map((x: any) => x.anahtar));
  const metin = (u: any) => `${u.ad || ''} ${u.problem_analiz?.urun_adi_de || ''} ${u.problem_analiz?.urun_adi || ''}`;
  const aday = (hepsi || []).filter((u: any) => !ekli.has(u.anahtar) && !u.puan_detay?.gec && !podMu(u) && !ELE.test(metin(u))
    && u.problem_analiz?.riskli !== true && u.problem_analiz?.siradan !== true && u.puan_detay?.trend?.yon !== 'falling'
    && u.puan_detay?.abd?.durum !== 'elendi' && !kanitAnaliz(u).sprey && !kanitAnaliz(u).testMagaza);
  if (!aday.length) { await kaydet([]); return 'Son analiz: değerlendirilecek ürün yok.'; }
  const pz = await pazarSonuclari(aday.map((u: any) => u.anahtar)).catch(() => new Map());
  // Ön eleme: Amazon'da ucuz olanlar çıkar; kaynak başına en iyi 12 (her kaynak temsil edilsin)
  const on = (u: any) => (u.problem_puan ?? 0) + (u.puan_detay?.vay?.puan ?? 0) + (kanitAnaliz(u).kanitli ? 40 : 0) + (['peron', 'isiniyor'].includes(u.asama) ? 25 : 0)
    + Math.min(25, (u.puan_detay?.cj?.hiz ?? 0) * 4) + (u.puan_detay?.rakip?.satis7 ?? 0) * 8 + (u.puan_detay?.trend?.yon === 'rising' ? 15 : 0);
  // SERT KAPILAR (bunlardan geçmeyen tavsiye listesine hiç giremez):
  // 1) Satış/talep kanıtı  2) Amazon.de kontrol edilmiş ve ucuz/orta değil  3) alış × 2,5 < Amazon ortancası
  const kanitVar = (u: any) => kanitAnaliz(u).kanitli || Number(u.magaza_sayisi || 0) >= 2 || (u.puan_detay?.ig?.yorum?.tahmin ?? 0) >= 5
    || (u.puan_detay?.pipi?.gun ?? 0) >= 14 || (u.puan_detay?.rakip?.satis7 ?? 0) >= 2 || (u.puan_detay?.cj?.hiz ?? 0) >= 2
    || (u.puan_detay?.abd?.durum === 'aday' && ['bosluk', 'erken'].includes(u.puan_detay?.abd?.de?.sonuc));
  const kanitli = aday.filter(kanitVar);
  // Amazon'u hiç kontrol edilmemiş kanıtlı adaylar: kontrolü başlat (bitince analiz kendiliğinden tazelenir)
  const bekleyen = kanitli.filter((u: any) => !pz.get(u.anahtar)).sort((a: any, b: any) => on(b) - on(a)).slice(0, 6);
  if (bekleyen.length) {
    const { pazarBaslat } = await import('./pazar');
    await Promise.all(bekleyen.map((u: any) => pazarBaslat(u.anahtar, String(u.problem_analiz?.urun_adi_de || u.ad || ''), { final: true }).catch(() => null)));
  }
  const fiyatUygun = (u: any) => { const p: any = pz.get(u.anahtar); const alis = Number(u.alis || 0); return !(alis > 0 && p?.ortanca && alis * 2.5 > p.ortanca); };
  const gecen = kanitli.filter((u: any) => { const p: any = pz.get(u.anahtar); return p?.durum === 'bitti' && !['ucuz', 'dikkat'].includes(p.karar) && fiyatUygun(u); });
  const gruplar = new Map<string, any[]>();
  for (const u of gecen) { const k = kaynakAdi(u); (gruplar.get(k) || gruplar.set(k, []).get(k)!).push(u); }
  const secilen = [...gruplar.values()].flatMap(l => l.sort((a, b) => on(b) - on(a)).slice(0, 12));
  if (!secilen.length) { await kaydet([]); return `Son analiz: kapılardan geçen ürün yok (${kanitli.length} kanıtlı aday; ${bekleyen.length} tanesinin Amazon.de kontrolü başladı).`; }
  // Almanya'da denenip tutmamış ürün tipleri elenir
  const { tutmayanEslestir } = await import('./denenmis');
  const tutmayan = await tutmayanEslestir(secilen.map((u: any) => String(u.problem_analiz?.urun_adi_de || u.ad)));
  for (const i of [...tutmayan.keys()].sort((a, b) => b - a)) {
    await d.from('urunler').update({ son_islem: `🔴 Almanya'da denenip tutmamış ürün tipi (${tutmayan.get(i)}); otomatik seçilmez.` }).eq('anahtar', secilen[i].anahtar);
    secilen.splice(i, 1);
  }
  if (!secilen.length) { await kaydet([]); return `Son analiz: adayların hepsi Almanya'da denenip tutmamış ürün tipleri.`; }

  const satir = (u: any, i: number) => {
    const k = kanitAnaliz(u); const p: any = pz.get(u.anahtar); const t = u.puan_detay?.trend; const cj = u.puan_detay?.cj; const rk = u.puan_detay?.rakip; const abd = u.puan_detay?.abd;
    return [`#${i} [${kaynakAdi(u)}] ${u.problem_analiz?.urun_adi_de || u.ad}${u.problem_analiz?.urun_adi_de && u.ad && u.ad !== u.problem_analiz.urun_adi_de ? ` (orijinal ad: ${String(u.ad).slice(0, 100)})` : ''}`,
      `problem: ${u.problem || u.problem_analiz?.problem || '-'} (puan ${u.problem_puan})`,
      u.puan_detay?.vay?.puan != null ? `wow puanı ${u.puan_detay.vay.puan}` : '',
      ['peron', 'isiniyor', 'kalkti', 'izleniyor'].includes(u.asama) ? `Almanya Meta: ${u.aktif_reklam} aktif reklam, ${u.magaza_sayisi} mağaza, ilk reklam ${u.ilk_reklam ? Math.round((Date.now() - Date.parse(u.ilk_reklam)) / GUN) + ' gün önce' : '?'}, bu hafta +${u.son7 || 0} yeni reklam, aşama ${u.asama}` : '',
      k.sinyaller.length ? `kanıt: ${k.sinyaller.join('; ')}${k.kanitli ? ' (KANITLI)' : ''}` : '',
      u.puan_detay?.alibaba ? `Alibaba: ${u.puan_detay.alibaba.satis ?? '?'} satış, ${u.puan_detay.alibaba.usd ?? '?'} $${u.puan_detay.alibaba.video ? ', videolu' : ''} (acente ile tedarik)` : '',
      u.puan_detay?.pipi ? (u.puan_detay.pipi.tur === 'reklam' ? `PiPiADS: Almanya'da aktif ${u.puan_detay.pipi.plat} reklamı, ${u.puan_detay.pipi.gun ?? '?'} gün, ${u.puan_detay.pipi.izlenme ?? '?'} izlenme, ${u.puan_detay.pipi.begeni ?? '?'} beğeni` : `PiPiADS: Avrupa'da reklamı hızla büyüyen ürün (${u.puan_detay.pipi.video ?? '?'} reklam videosu, büyüme ${u.puan_detay.pipi.oran ?? '?'})`) : '',
      cj ? `CJ: ${cj.yas} günde ${cj.liste} mağaza listeledi (günde ${cj.hiz}), alış ~${cj.usd} $` : '',
      rk?.satis7 ? `rakip mağaza ${rk.domain}: son 7 günün ${rk.satis7} gününde satış hareketi` : rk ? `rakip mağaza ${rk.domain} yeni ekledi` : '',
      abd?.de?.sonuc ? `ABD'de tutuyor; Almanya durumu: ${abd.de.sonuc}` : '',
      u.puan_detay?.ig ? `Instagram organik reel: ${u.puan_detay.ig.izlenme} izlenme, ${u.puan_detay.ig.yas ?? '?'} gün önce (@${u.puan_detay.ig.sahip})${u.puan_detay.ig.yorum?.toplam ? `, ${u.puan_detay.ig.yorum.toplam} yorum, tahmini ${u.puan_detay.ig.yorum.tahmin} SATIN ALMA NİYETLİ yorum (gerçek talep sinyali; beğeni talep değildir)` : ''}` : '',
      t ? `Google Trends DE: ${t.yon} (${t.degisim ?? '?'}%)` : '',
      p?.durum === 'bitti' ? `Amazon.de: ${p.karar}, ortanca ${p.ortanca ?? '?'} €` : 'Amazon.de: kontrol edilmedi',
      ELEKTRIK.test(metin(u)) ? 'elektrikli (CE/WEEE gerekir)' : '',
    ].filter(Boolean).join(' | ');
  };
  const { claudeJson } = await import('./ai');
  const r = await claudeJson<{ secim: { no: number; puan: number; neden: string; kanitlar?: string[]; risk?: string; karar?: 'ekle' | 'test' | 'izle' }[] }>(
    `Sen Almanya pazarında Shopify dropshipping için ürün seçen deneyimli bir medya alıcısısın. Aşağıdaki adaylar farklı kaynaklardan geldi.
Her birini aynı ölçüyle 0-100 puanla ve EN İYİ en fazla 3 ürünü seç. Bu adayların hepsi kanıt, Amazon.de ve fiyat kontrolünden geçti. Ölçüt ağırlıkları:
1) SATIŞ KANITI (en önemli): Almanya'da satışı hızlanan, uzun süredir reklamı açık, çok mağazada satan (Meta kanıtlı) ya da rakip mağazada düzenli satış hareketi olan ürün. Test etmeye gerek kalmayacak kadar kanıtlı olan öne geçer.
2) ALMANYA POTANSİYELİ: dünyada/ABD'de viral (CJ'de hızla listeleniyor, ABD'de tutuyor) ama Almanya'da henüz doymamış.
2b) ORGANİK TALEP: Instagram'da SATIN ALMA NİYETLİ yorum ("link", "wo kaufen", "I want" ya da "Kommentiere X" çağrısına gelen kelime) güçlü talep kanıtıdır; özellikle reel tazeyse (≤14 gün). Beğeni ve izlenme tek başına talep değildir.
3) WOW + PROBLEM: gerçek bir derdi çözüyor, videoda "vay be" dedirtiyor, Amazon'da her yerde ucuza yok.
4) MARJ: Amazon.de fiyatı yüksek ya da yok; alış ucuz.
5) RİSK: tıbbi/kozmetik/sezonu geçmiş ürünler düşük puan. Orijinal adında bir MARKA geçen ürün (ör. Snow Joe, Philips, Dyson, OXO) markalı üründür, biz satamayız: puan en fazla 20, seçme. Elektrikli ürün elenmez ama küçük eksi.
Zayıf adayları seçme; Gerçekten iyi değilse hiç seçme; 3'ten az iyi ürün varsa az seç. Alanlar Türkçe ve kısa: "neden" TEK cümle özet; "kanitlar" en fazla 3 somut kanıt (rakam içersin, ör. "Almanya'da 40 gündür 6 mağaza reklam veriyor", "Instagram'da ~900 kişi link istedi, 5 gün önce", "Amazon.de'de yok"); "risk" TEK kısa cümle en büyük risk (yoksa "belirgin risk yok"); "karar": ekle = kanıtı güçlü, hemen mağazaya; test = umut verici, organik video/küçük testle dene; izle = henüz erken.`,
    secilen.map(satir).join('\n'), { type: 'object', properties: { secim: { type: 'array', items: { type: 'object', properties: { no: { type: 'integer' }, puan: { type: 'integer' }, neden: { type: 'string' }, kanitlar: { type: 'array', items: { type: 'string' } }, risk: { type: 'string' }, karar: { type: 'string', enum: ['ekle', 'test', 'izle'] } }, required: ['no', 'puan', 'neden', 'kanitlar', 'risk', 'karar'] } } }, required: ['secim'] }, 4500, process.env.ANTHROPIC_ANALIZ_MODEL || 'claude-sonnet-5-5');
  const liste: Secim[] = (r.secim || []).filter(s => secilen[s.no]).filter(s => s.karar !== 'izle' && s.puan >= 60).sort((a, b) => b.puan - a.puan).slice(0, 3)
    .map(s => ({ anahtar: secilen[s.no].anahtar, puan: s.puan, neden: String(s.neden).slice(0, 220), kaynak: kaynakAdi(secilen[s.no]), kanitlar: (s.kanitlar || []).slice(0, 3).map(k => String(k).slice(0, 140)), risk: String(s.risk || '').slice(0, 140), karar: s.karar }));
  await kaydet(liste);
  return `🧠 Son analiz: ${aday.length} aday, ${secilen.length} tanesi derin incelendi, en iyi ${liste.length} seçildi: ${liste.map(x => `${x.kaynak} ${x.puan}`).join(', ')}.`;
}

async function kaydet(liste: Secim[]) {
  const { error } = await db().from('ayarlar').upsert({ anahtar: 'gunun_secimi', deger: JSON.stringify({ tarih: new Date().toISOString(), liste }) }, { onConflict: 'anahtar' });
  if (error) throw new Error('Son analiz kaydedilemedi: ' + error.message);
}

// Yeni kaynak verisi geldiğinde (Instagram, PiPiADS) tavsiye listesini arka planda tazele (otomatik ekleme yok)
export async function finaliTazele(zorla = false) {
  // Aynı yarım saatte birden fazla analiz başlatma (sayfa yenilemeleri ve art arda biten kontroller)
  try {
    const d = db();
    const { data } = await d.from('ayarlar').select('deger').eq('anahtar', 'final_tetik').maybeSingle();
    const son = Number(typeof data?.deger === 'string' ? data.deger : data?.deger ?? 0);
    if (!zorla && Date.now() - son < 30 * 60_000) return;
    await d.from('ayarlar').upsert({ anahtar: 'final_tetik', deger: JSON.stringify(Date.now()) }, { onConflict: 'anahtar' });
  } catch { /* */ }
  const base = (process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '')).replace(/\/$/, '');
  try { await fetch(`${base}/api/is?secret=${encodeURIComponent(process.env.CRON_SECRET || '')}&gorev=final`, { method: 'POST', signal: AbortSignal.timeout(2500) }); } catch { /* arka planda sürer */ }
}
