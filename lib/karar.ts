// 🎯 Tek ürün kararı: "Satar mı, satmaz mı?"
// Linkle ya da radardan gelen bir ürün için tüm kanıtlar (Amazon.de, Almanya Meta reklamları, tedarikçi fiyatı,
// rakip fiyatı, problem/wow, Instagram/CJ/trend) toplanır; önce sert kurallar, sonra yapay zekâ net bir karar verir:
//   sat  = kanıt + marj var, mağazaya ekle
//   test = pazar açık ve marj iyi ama satış kanıtı zayıf → küçük bütçeyle dene
//   satma = Amazon'da ucuz / marj yok / riskli / pazar dolu
// Sonuç ayarlar tablosunda `karar:<anahtar>` altında tutulur (puan_detay'ı ezen eski güncellemelerden etkilenmez).
import { db } from './db';

export type Karar = {
  durum: 'bekliyor' | 'bitti' | 'hata';
  tarih: string;
  karar?: 'sat' | 'test' | 'satma';
  puan?: number;
  ozet?: string;
  nedenler?: string[];
  riskler?: string[];
  eksik?: string[];
  fiyat?: number | null;
  maliyet?: number | null;
  kar?: number | null;
  mesaj?: string;
};

export const KARAR_ETIKET: Record<'sat' | 'test' | 'satma', [string, string, string]> = {
  sat: ['🟢 SATAR – mağazaya ekle', 't-ok', 'Satış kanıtı ve kâr payı var.'],
  test: ['🟡 TEST ET – küçük bütçeyle dene', 't-est', 'Pazar açık ve kâr payı iyi, ama Almanya\'da satış kanıtı henüz zayıf.'],
  satma: ['🔴 SATMA', 't-bad', 'Bu ürünle para kaybetme ihtimali yüksek.'],
};

const anahtarAdi = (a: string) => `karar:${a}`.slice(0, 250);
const BEKLEME_DK = 9;

export async function kararOku(anahtar: string): Promise<Karar | null> {
  const { data } = await db().from('ayarlar').select('deger').eq('anahtar', anahtarAdi(anahtar)).maybeSingle();
  const v = data?.deger;
  if (!v) return null;
  return typeof v === 'string' ? JSON.parse(v) : v;
}

async function kaydet(anahtar: string, k: Karar) {
  await db().from('ayarlar').upsert({ anahtar: anahtarAdi(anahtar), deger: JSON.stringify(k) }, { onConflict: 'anahtar' });
}

// Eksik kontrolleri başlatır (Amazon.de → Almanya reklam analizi zinciri). Kontroller zaten bittiyse kararı hemen verir.
export async function kararBaslat(anahtar: string, zorla = false): Promise<{ ok: boolean; mesaj: string }> {
  const d = db();
  const { data: u } = await d.from('urunler').select('anahtar,puan_detay').eq('anahtar', anahtar).maybeSingle();
  if (!u) return { ok: false, mesaj: 'Ürün bulunamadı.' };
  const { pazarSonuclari, amazonDoymus } = await import('./pazar');
  const pz: any = (await pazarSonuclari([anahtar]).catch(() => new Map())).get(anahtar);
  const abd = u.puan_detay?.abd;
  const pazarTamam = pz?.durum === 'bitti';
  const pzs0 = pz?.sonuc || pz;
  const reklamTamam = !!abd?.de || abd?.durum === 'elendi' || (pzs0?.karar === 'ucuz' && amazonDoymus(pzs0));
  if (!zorla && pazarTamam && reklamTamam) { await kararHesapla(anahtar); return { ok: true, mesaj: 'Karar verildi.' }; }
  await kaydet(anahtar, { durum: 'bekliyor', tarih: new Date().toISOString(), mesaj: 'Amazon.de fiyatı ve Almanya Meta reklamları kontrol ediliyor…' });
  const { zincirBaslat } = await import('./abd');
  const r = await zincirBaslat(anahtar);
  if (!r.ok) { await kararHesapla(anahtar); return { ok: true, mesaj: `Kontrol başlatılamadı (${r.mesaj}); eldeki verilerle karar verildi.` }; }
  return { ok: true, mesaj: '🔎 Kontroller başladı: Amazon.de + Almanya reklamları (3–6 dk). Karar bitince burada görünür.' };
}

// Zincirin bir halkası bittiğinde çağrılır: karar bekleniyorsa ver
export async function kararTetikle(anahtar: string) {
  try { const k = await kararOku(anahtar); if (k?.durum === 'bekliyor') await kararHesapla(anahtar); } catch { /* opsiyonel */ }
}

// Sayfa açıldığında: uzun süre bekleyen kararı eldeki verilerle tamamla
export async function kararZamanAsimi(anahtar: string, k: Karar | null): Promise<Karar | null> {
  if (k?.durum !== 'bekliyor' || Date.now() - Date.parse(k.tarih) < BEKLEME_DK * 60_000) return k;
  await kararHesapla(anahtar).catch(() => null);
  return kararOku(anahtar);
}

export async function kararHesapla(anahtar: string): Promise<Karar> {
  const d = db();
  const { data: u } = await d.from('urunler').select('*').eq('anahtar', anahtar).maybeSingle();
  if (!u) throw new Error('Ürün bulunamadı.');
  const [{ data: ted }, { pazarSonuclari }, { ELE, ELEKTRIK, ABD_SONUC }, { kanitAnaliz }] = await Promise.all([
    d.from('tedarikci').select('fiyat_eur,baslik,kaynak').eq('urun_anahtari', anahtar).order('sira').limit(3),
    import('./pazar'), import('./abd'), import('./kanit'),
  ]);
  const pz: any = (await pazarSonuclari([anahtar]).catch(() => new Map())).get(anahtar);
  const pzs = pz?.durum === 'bitti' ? (pz.sonuc || pz) : null;
  const pd = u.puan_detay || {};
  const pa = u.problem_analiz || {};
  const ad = String(pa.urun_adi_de || u.ad || anahtar);
  const metin = `${u.ad || ''} ${pa.urun_adi_de || ''} ${pa.urun_adi || ''}`;
  const alis = Number(u.alis || 0) || Number(ted?.[0]?.fiyat_eur || 0) || null;
  const kargo = u.kargo != null ? Number(u.kargo) : 4.5;
  const maliyet = alis ? Math.round((alis + (u.alis ? kargo : 4.5)) * 100) / 100 : null;
  const rakipFiyat = Number(u.fiyat || 0) || null;
  const satis = Number(u.satis_fiyat || 0) || rakipFiyat;
  const k = kanitAnaliz(u);
  const de = pd.abd?.de;

  // 1) Sert kurallar (yapay zekâ bunları değiştiremez)
  const sert: string[] = [];
  if (ELE.test(metin)) sert.push('Yasaklı/riskli ürün grubu (tıbbi, silah benzeri vb.).');
  if (pa.riskli === true) sert.push(`Riskli ürün: ${pa.risk || pa.not || 'sağlık/güvenlik iddiası'}.`);
  const { amazonDoymus } = await import('./pazar');
  const doymus = amazonDoymus(pzs);
  // Amazon'da ucuz olmak tek başına ölüm değil; ucuz VE talep Amazon'da toplanmışsa (çok yorum/satış) sert kural
  if (pzs?.karar === 'ucuz' && doymus) sert.push(`Amazon.de'de ucuz ve doymuş: ortanca ${pzs.ortanca != null ? pzs.ortanca.toFixed(2).replace('.', ',') + ' €' : '?'}, ${pzs.yorum ?? '?'} yorum, ${pzs.satisMetni || 'çok satış'} – müşteri reklamdan değil Amazon'dan alır.`);
  // Kâr: alış Amazon ortancasının en fazla yarısı olmalı (set/hediye kurgusuyla Amazon'un biraz üstünde satılabilsin)
  if (alis && pzs?.ortanca && alis * 2 > pzs.ortanca) sert.push(`Kâr payı yok: alış ~${alis.toFixed(2)} €, Amazon ortancası ${pzs.ortanca.toFixed(2)} € (alış en fazla yarısı olmalı).`);
  if (maliyet && satis && satis < maliyet * 2.2) sert.push(`Satış fiyatı (${satis.toFixed(2)} €) maliyetin (${maliyet.toFixed(2)} €) 2,2 katından az – reklam masrafını karşılamaz.`);

  // 2) Kanıt özeti
  const satirlar = [
    `Ürün: ${ad}${u.ad && u.ad !== ad ? ` (orijinal ad: ${String(u.ad).slice(0, 120)})` : ''}`,
    pa.problem_tr || pa.problem ? `Çözdüğü problem: ${pa.problem_tr || pa.problem} (problem puanı ${u.problem_puan ?? '?'}/100, aciliyet ${pa.aciliyet ?? '?'}/10, wow ${pa.wow ?? '?'}/10, videoda gösterilebilirlik ${pa.gosterilebilir ?? '?'}/10)` : '',
    `Rakip: ${(u.magazalar || []).join(', ') || '-'}, rakip fiyatı ${rakipFiyat ? rakipFiyat.toFixed(2) + ' €' : '?'}, mağazaya eklenme ${u.eklendi ? String(u.eklendi).slice(0, 10) : '?'}`,
    `Bu ürünün Almanya'da (Meta) aktif reklamı: ${u.aktif_reklam ?? 0}, reklam veren mağaza: ${u.magaza_sayisi ?? 0}${u.ilk_reklam ? `, ilk reklam ${String(u.ilk_reklam).slice(0, 10)}` : ''}`,
    de ? `Almanya Meta reklam kütüphanesi taraması: ${ABD_SONUC[de.sonuc as 'erken']?.[0] || de.sonuc} – ${de.aktifSatici} aktif reklamcı, ${de.satici} reklamcı denemiş` : pd.abd?.durum === 'elendi' ? 'Almanya reklam analizi yapılmadı (Amazon ucuz çıktı)' : 'Almanya reklam analizi: yapılmadı',
    pzs ? `Amazon.de: ${pzs.karar}, ${pzs.ilan ?? '?'} benzer ilan, ortanca ${pzs.ortanca ?? '?'} €, en düşük ${pzs.enDusuk ?? '?'} €, toplam ${pzs.yorum ?? '?'} yorum, ayda ~${pzs.aylikSatis ?? '?'} satış${pzs.satisMetni ? ` (en iyi: ${pzs.satisMetni})` : ''} → ${doymus ? 'DOYMUŞ: talep Amazon\'da toplanmış' : 'UYANMAMIŞ TALEP: Amazon\'da var ama az yorum/az satış, kimse iyi tanıtmamış'}` : 'Amazon.de: kontrol edilmedi',
    alis ? `Tedarik: alış ~${alis.toFixed(2)} €${u.alis ? ' (kullanıcının girdiği)' : ' (AliExpress/CJ tahmini, kargo hariç)'}${ted?.[0]?.baslik ? ` – ${String(ted[0].baslik).slice(0, 80)}` : ''}` : 'Tedarik fiyatı: bilinmiyor',
    k.sinyaller.length ? `Diğer kanıtlar: ${k.sinyaller.join('; ')}${k.kanitli ? ' (KANITLI)' : ''}` : '',
    pd.ig ? `Instagram: ${pd.ig.izlenme} izlenme${pd.ig.yorum?.tahmin ? `, ~${pd.ig.yorum.tahmin} satın alma niyetli yorum` : ''}` : '',
    pd.cj ? `CJ: ${pd.cj.yas} günde ${pd.cj.liste} mağaza listeledi` : '',
    pd.trend ? `Google Trends DE: ${pd.trend.yon} (${pd.trend.degisim ?? '?'}%)` : '',
    pd.rakip?.satis7 ? `Rakip mağazada son 7 günün ${pd.rakip.satis7} gününde satış hareketi` : '',
    ELEKTRIK.test(metin) ? 'Elektrikli ürün: CE/WEEE belgesi gerekir.' : '',
    sert.length ? `SERT KURAL İHLALİ (karar SATMA olmalı): ${sert.join(' ')}` : '',
  ].filter(Boolean).join('\n');

  const eksik: string[] = [];
  if (!pzs) eksik.push('Amazon.de fiyat kontrolü');
  if (!de && pd.abd?.durum !== 'elendi') eksik.push('Almanya Meta reklam analizi');
  if (!alis) eksik.push('Tedarikçi fiyatı');

  try {
    const { claudeJson } = await import('./ai');
    const r = await claudeJson<{ karar: 'sat' | 'test' | 'satma'; puan: number; ozet: string; nedenler: string[]; riskler: string[]; fiyat: number | null }>(
      `Sen Almanya'da Shopify dropshipping yapan deneyimli bir medya alıcısısın. Kullanıcı bir ürün linki verdi ve NET bir karar istiyor: bu ürün Almanya'da Meta reklamıyla satar mı?
Hedef: "Almanya'da var ama kimse iyi reklamını yapmıyor" ürünleri yakalamak. Almanya'da kazananlar çoğu zaman yeni ürün değil; var olan bir ürünü iyi video/anlatım/set ile satıyor. Müşteri o ürünü Amazon'da aramıyor çünkü böyle bir çözüm olduğunu bilmiyor; reklamı görünce alıyor.
Karar seçenekleri:
- "sat": Satış kanıtı var (Almanya'da ya da başka ülkede uzun süredir açık reklamlar, satın alma niyetli yorumlar, rakipte satış hareketi) VE Almanya'da reklam boşluğu var (0–2 aktif reklamcı) VE Amazon.de'de talep uyanmamış (az yorum/az satış) VE kâr payı var.
- "test": Problem gerçek ve videoda iyi gösteriliyor, Almanya'da reklam boşluğu var, Amazon.de'de ya yok ya da var ama talep uyanmamış, kâr payı var; kanıt zayıf olsa da 50–100 € ile test etmeye değer.
- "satma": Amazon.de'de ucuz VE doymuş (talep zaten orada), kâr payı yok, riskli/markalı/tıbbi, Almanya'da çok aktif reklamcı (doymuş) ya da problem zayıf/sıradan.
Kurallar: "SERT KURAL İHLALİ" satırı varsa karar kesinlikle "satma". Amazon.de'de bulunmak TEK BAŞINA satma sebebi değildir: "UYANMAMIŞ TALEP" yazıyorsa bu bir fırsattır, olumlu say. Almanya'da birkaç reklamcının deneyip bırakması tek başına satma sebebi değildir (kötü video/teklif olabilir), ama riske yaz. Bilinmeyen veriyi var sayma; eksik veri varsa riske yaz. Rakibin mağazası tek başına satış kanıtı değildir. Orijinal adında marka geçiyorsa ürünün markasız muadili değerlendirilir; markayı riske yaz, sadece markasız muadil yoksa "satma".
"puan" 0-100 (satma <45, test 45-69, sat ≥70). "ozet": kullanıcıya TEK cümle, Türkçe, net ("Bu ürünü test et, çünkü…"). "nedenler": en fazla 3 kısa madde, rakam içersin. "riskler": en fazla 2 kısa madde. "fiyat": önerilen satış fiyatı € (bilinmiyorsa null; maliyetin en az 2,5 katı, .99 ile biten).`,
      satirlar,
      { type: 'object', properties: { karar: { type: 'string', enum: ['sat', 'test', 'satma'] }, puan: { type: 'integer' }, ozet: { type: 'string' }, nedenler: { type: 'array', items: { type: 'string' } }, riskler: { type: 'array', items: { type: 'string' } }, fiyat: { type: ['number', 'null'] } }, required: ['karar', 'puan', 'ozet', 'nedenler', 'riskler', 'fiyat'] },
      2500, process.env.ANTHROPIC_ANALIZ_MODEL || 'claude-sonnet-5-5');
    let karar = r.karar;
    if (sert.length) karar = 'satma';
    const fiyat = r.fiyat && r.fiyat > 0 ? Math.round(r.fiyat * 100) / 100 : null;
    const sonuc: Karar = {
      durum: 'bitti', tarih: new Date().toISOString(), karar,
      puan: Math.max(0, Math.min(100, sert.length ? Math.min(r.puan, 40) : r.puan)),
      ozet: String(r.ozet || '').slice(0, 260),
      nedenler: [...sert, ...(r.nedenler || [])].slice(0, 4).map(x => String(x).slice(0, 180)),
      riskler: (r.riskler || []).slice(0, 2).map(x => String(x).slice(0, 160)),
      eksik, fiyat, maliyet,
      kar: fiyat && maliyet ? Math.round((fiyat - maliyet - fiyat * 0.03 - 0.35) * 100) / 100 : null,
    };
    await kaydet(anahtar, sonuc);
    return sonuc;
  } catch (e: any) {
    const h: Karar = { durum: 'hata', tarih: new Date().toISOString(), mesaj: String(e?.message || e).slice(0, 300), eksik };
    await kaydet(anahtar, h);
    return h;
  }
}

// 🌅 Her sabah: radardaki en umut verici (henüz karar verilmemiş) adaylara otomatik karar.
// Apify bütçesi sınırlı olduğu için günde en fazla GUNLUK_KARAR (varsayılan 5) ürün; aynı ürüne 14 gün içinde tekrar bakılmaz.
export async function gunlukKararlar(): Promise<string> {
  const d = db();
  const adet = Math.max(1, Math.min(10, Number(process.env.GUNLUK_KARAR || 5)));
  const { ELE, podMu } = await import('./abd');
  const { data: hepsi } = await d.from('urunler').select('anahtar,ad,problem_puan,puan,problem_analiz,asama,guncellendi').eq('ulke', 'DE').is('kural_disi', null)
    .in('asama', ['peron', 'isiniyor', 'kalkti', 'izleniyor', 'abd', 'rakip', 'cj', 'ig', 'alibaba', 'pipi']).gte('problem_puan', 60)
    .gte('guncellendi', new Date(Date.now() - 21 * 86_400_000).toISOString()).order('problem_puan', { ascending: false }).limit(120);
  const { data: ekliler } = await d.from('ai_taslak').select('anahtar').not('shopify_id', 'is', null);
  const ekli = new Set((ekliler || []).map((x: any) => x.anahtar));
  const metin = (u: any) => `${u.ad || ''} ${u.problem_analiz?.urun_adi_de || ''} ${u.problem_analiz?.urun_adi || ''}`;
  const aday = (hepsi || []).filter((u: any) => !ekli.has(u.anahtar) && !podMu(u) && !ELE.test(metin(u)) && u.problem_analiz?.riskli !== true && u.problem_analiz?.siradan !== true);
  const { data: eski } = await d.from('ayarlar').select('anahtar,deger').in('anahtar', aday.map((u: any) => anahtarAdi(u.anahtar)));
  const yakin = new Set((eski || []).filter((x: any) => { const v = typeof x.deger === 'string' ? JSON.parse(x.deger) : x.deger; return v?.tarih && Date.now() - Date.parse(v.tarih) < 14 * 86_400_000; }).map((x: any) => x.anahtar));
  const secilen = aday.filter((u: any) => !yakin.has(anahtarAdi(u.anahtar)))
    .sort((a: any, b: any) => (b.problem_puan + (b.puan || 0) / 2) - (a.problem_puan + (a.puan || 0) / 2)).slice(0, adet);
  for (const u of secilen) await kararBaslat(u.anahtar).catch(() => null);
  const liste = secilen.map((u: any) => u.anahtar);
  await d.from('ayarlar').upsert({ anahtar: 'gunluk_karar', deger: JSON.stringify({ tarih: new Date().toISOString(), liste }) }, { onConflict: 'anahtar' });
  return `🎯 Günlük karar: ${liste.length} ürün kontrole gönderildi (${aday.length} uygun aday).`;
}

export async function gunlukKararListesi(): Promise<{ tarih: string; satirlar: { anahtar: string; ad: string; gorsel: string | null; k: Karar | null }[] } | null> {
  const d = db();
  const { data } = await d.from('ayarlar').select('deger').eq('anahtar', 'gunluk_karar').maybeSingle();
  if (!data?.deger) return null;
  const v = typeof data.deger === 'string' ? JSON.parse(data.deger) : data.deger;
  const liste: string[] = v?.liste || [];
  if (!liste.length) return { tarih: v.tarih, satirlar: [] };
  const [{ data: us }, { data: ks }] = await Promise.all([
    d.from('urunler').select('anahtar,ad,gorsel_url,problem_analiz').in('anahtar', liste),
    d.from('ayarlar').select('anahtar,deger').in('anahtar', liste.map(anahtarAdi)),
  ]);
  const km = new Map((ks || []).map((x: any) => [x.anahtar, typeof x.deger === 'string' ? JSON.parse(x.deger) : x.deger]));
  const sira = { sat: 0, test: 1, satma: 3 } as Record<string, number>;
  const satirlar = liste.map(a => { const u: any = (us || []).find((x: any) => x.anahtar === a); return { anahtar: a, ad: String(u?.problem_analiz?.urun_adi_de || u?.ad || a), gorsel: u?.gorsel_url || null, k: (km.get(anahtarAdi(a)) as Karar) || null }; })
    .sort((x, y) => (x.k?.karar ? sira[x.k.karar] : 2) - (y.k?.karar ? sira[y.k.karar] : 2));
  return { tarih: v.tarih, satirlar };
}
