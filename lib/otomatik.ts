// Otomatik ürün ekleme: her sabah Meta taraması bitince en iyi N ürünü (varsayılan 1) Trendvo'ya ekler.
// Akış ürün başına: tedarikçi araması (Apify) → webhook → AI sayfa + görseller → Shopify (yayında).
// Kapatmak için Vercel'de OTOMATIK_EKLE_ADET=0.
import { db } from './db';
import { analizBaslat } from './analiz';
import { aiEksik } from './ai';
import { shopifyEksik } from './shopifyAdmin';
import { problemAnalizi } from './problem';

export async function otomatikEkle(ulke = 'DE'): Promise<string> {
  const adet = Number(process.env.OTOMATIK_EKLE_ADET ?? 1);
  if (!adet || adet < 1) return 'Otomatik ekleme kapalı';
  const eksik = aiEksik() || shopifyEksik();
  if (eksik) return `Otomatik ekleme yapılamadı: ${eksik}`;
  const d = db();
  const yayinla = process.env.OTOMATIK_YAYINLA !== '0';

  // Daha önce mağazaya eklenmiş ya da son 30 günde denenmiş (tedarikçi aranmış) ürünleri atla
  const [{ data: eklenen }, { data: denenen }] = await Promise.all([
    d.from('ai_taslak').select('anahtar').not('shopify_id', 'is', null),
    d.from('taramalar').select('ozet').eq('platform', 'tedarik').gte('basladi', new Date(Date.now() - 30 * 86_400_000).toISOString()),
  ]);
  const { data: analizli } = await d.from('taramalar').select('ozet').eq('platform', 'analiz').gte('basladi', new Date(Date.now() - 30 * 86_400_000).toISOString());
  const atla = new Set<string>([
    ...(eklenen || []).map((x: any) => x.anahtar), ...(denenen || []).map((x: any) => x.ozet?.anahtar).filter(Boolean),
    // son 30 günde otomatik analizde zayıf çıkan ya da analizi süren ürünler
    ...(analizli || []).filter((x: any) => x.ozet?.otomatik && x.ozet?.otomatik_sonuc !== 'kota').map((x: any) => x.ozet.otomatik),
  ]);

  // Önce analiz edilmemiş adayları puanlat (ucuz model), sonra problem çözenleri tercih et
  try { await problemAnalizi(ulke, 40); } catch { /* opsiyonel */ }
  const esikAbd = Number(process.env.PROBLEM_ESIK ?? 60);
  // 0. öncelik: 🧠 son analizin seçtiği en iyi ürünler (tüm kaynaklar; Meta kanıtlı olanlar önde)
  {
    const { gununSecimi } = await import('./final');
    const gs = await gununSecimi();
    if (gs?.liste?.length && Date.now() - Date.parse(gs.tarih) < 36 * 3_600_000) {
      const { pazarSonuclari: ps, pazarBaslat: pb } = await import('./pazar');
      const { ELE: E, ELEKTRIK: EL, podMu: pm } = await import('./abd');
      const pz = await ps(gs.liste.map(x => x.anahtar));
      const base = (process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '')).replace(/\/$/, '');
      const msj: string[] = [];
      let n = 0;
      for (const s of gs.liste) {
        if (n >= adet) break;
        if (atla.has(s.anahtar)) continue;
        const { data: u } = await d.from('urunler').select('anahtar,ad,asama,problem_analiz').eq('anahtar', s.anahtar).maybeSingle();
        if (!u || E.test(String(u.ad || '')) || pm(u) || u.problem_analiz?.riskli === true) continue;
        const p: any = pz.get(s.anahtar);
        if (p?.durum === 'bitti' && p.karar === 'ucuz') continue;
        const ad = String(u.ad || '').slice(0, 40);
        const yay = yayinla && !EL.test(String(u.ad || ''));
        n++;
        const { data: ud } = await d.from('urunler').select('puan_detay').eq('anahtar', s.anahtar).maybeSingle();
        const satanRakip = (ud?.puan_detay?.rakip?.satis7 ?? 0) >= 3;
        if (!satanRakip) {
          // KANIT ŞARTI: rakip mağazada satış hareketi yoksa, Almanya'da reklam analizi bu ürün tipine "Tutuyor/Yükselişte" demeli.
          // (Meta, CJ, ABD fark etmez; analiz geçerse Amazon kapısı → mağaza; geçmezse sadece öneri olarak kalır)
          await d.from('urunler').update({ son_islem: `🧠 Son analiz seçti (${s.puan}): ${s.neden} Reklam analizi yapılıyor…` }).eq('anahtar', s.anahtar);
          const r = await analizBaslat(String(u.problem_analiz?.urun_adi_de || u.ad || s.anahtar), ulke, { otomatik: s.anahtar, kelimeBasina: 30, maksKelime: 2 }).catch((e: any) => ({ ok: false, mesaj: String(e?.message || e) }));
          msj.push(`${s.kaynak} ${ad}: ${r.ok ? 'reklam analizi başladı' : r.mesaj}`);
          continue;
        }
        if (p?.durum !== 'bitti') {
          const { aramaKelimeleri } = await import('./aramaKelime');
          const kel = await aramaKelimeleri(s.anahtar).then(x => x.de).catch(() => String(u.ad));
          const r = await pb(s.anahtar, kel || String(u.ad), { otomatik: true });
          msj.push(`${s.kaynak} ${ad}: ${r.ok ? 'Amazon.de kontrolü, uygunsa eklenecek' : r.mesaj}`);
          continue;
        }
        const { data: td } = await d.from('tedarikci').select('id').eq('urun_anahtari', s.anahtar).not('gorsel', 'is', null).limit(1);
        await d.from('urunler').update({ son_islem: `🧠 Son analiz seçti (${s.puan}): ${s.neden} Mağazaya ekleniyor…` }).eq('anahtar', s.anahtar);
        if (td?.length) {
          try { await fetch(`${base}/api/ekle?secret=${encodeURIComponent(process.env.CRON_SECRET || '')}&anahtar=${encodeURIComponent(s.anahtar)}&mod=${yay ? 'yayinla' : 'taslak'}`, { method: 'POST', signal: AbortSignal.timeout(4000) }); } catch { /* arka planda */ }
          msj.push(`${s.kaynak} ${ad}: mağazaya ekleniyor`);
        } else {
          const { tedarikciAra } = await import('./tedarik');
          await d.from('urunler').update({ otomatik_ekle: true, otomatik_yayinla: yay }).eq('anahtar', s.anahtar);
          const r = await tedarikciAra(s.anahtar);
          msj.push(`${s.kaynak} ${ad}: ${r.ok ? 'tedarikçi aranıyor, sonra eklenecek' : r.mesaj}`);
        }
      }
      if (msj.length) return `Otomatik ekleme (🧠 son analiz): ${msj.join(' · ')}`;
    }
  }
  // 1. öncelik: ABD'de tutan, Almanya'da pazarı doymamış ürünler (Almanya analizi zaten yapıldı: 🟡 Erken / 🟢 Boşluk)
  const { data: abdUrunler } = await d.from('urunler').select('anahtar,ad,puan,gorsel_url,problem_puan,puan_detay')
    .eq('ulke', ulke).eq('asama', 'abd').is('kural_disi', null).not('gorsel_url', 'is', null).order('puan', { ascending: false }).limit(60);
  const SIRA: Record<string, number> = { erken: 0, bosluk: 1 };
  // Amazon kontrolü yapılmamış eski ABD ürünlerini de kontrole gönder (en fazla 6)
  {
    const { pazarSonuclari: ps, pazarBaslat: pb } = await import('./pazar');
    const varolan = await ps((abdUrunler || []).map((u: any) => u.anahtar));
    const eksik = (abdUrunler || []).filter((u: any) => SIRA[u.puan_detay?.abd?.de?.sonuc] != null && !varolan.has(u.anahtar)).slice(0, 6);
    for (const u of eksik.slice(1)) {
      const { data: an } = await d.from('taramalar').select('ozet').eq('platform', 'analiz').eq('ozet->>abd', u.anahtar).order('basladi', { ascending: false }).limit(1);
      await pb(u.anahtar, String(an?.[0]?.ozet?.kelimeler?.[0] || u.ad)).catch(() => null);
    }
  }
  const { pazarSonuclari, pazarBaslat, PAZAR_KARAR } = await import('./pazar');
  const pazar = await pazarSonuclari((abdUrunler || []).map((u: any) => u.anahtar));
  const { ELE, ELEKTRIK, podMu } = await import('./abd');
  const abdAday = (abdUrunler || []).filter((u: any) => !atla.has(u.anahtar) && !podMu(u) && u.puan_detay?.trend?.yon !== 'falling' && !ELE.test(String(u.ad || '')) && SIRA[u.puan_detay?.abd?.de?.sonuc] != null && u.problem_puan != null && u.problem_puan >= esikAbd - 10 && pazar.get(u.anahtar)?.karar !== 'ucuz')
    .sort((a: any, b: any) => SIRA[a.puan_detay.abd.de.sonuc] - SIRA[b.puan_detay.abd.de.sonuc] || (b.puan + (b.problem_puan ?? 50)) - (a.puan + (a.problem_puan ?? 50)))
    .slice(0, adet);
  // ABD ürünleri Almanya kanıtı olmadan otomatik eklenmez (sadece öneri); eski davranış için ABD_OTOMATIK=1
  if (abdAday.length && process.env.ABD_OTOMATIK === '1') {
    const { tedarikciAra } = await import('./tedarik');
    const { ABD_SONUC } = await import('./abd');
    const msj: string[] = [];
    for (const u of abdAday) {
      const etiket = ABD_SONUC[u.puan_detay.abd.de.sonuc as 'erken'][0];
      const pz = pazar.get(u.anahtar);
      if (pz?.durum === 'basladi' || pz?.durum === 'isleniyor') { msj.push(`${String(u.ad).slice(0, 40)}: Amazon kontrolü sürüyor`); continue; }
      if (!pz || pz.durum !== 'bitti') {
        // Amazon fiyatı henüz bilinmiyor: önce kontrol et, uygunsa pazarIsle mağazaya ekler
        const { data: an } = await d.from('taramalar').select('ozet').eq('platform', 'analiz').eq('ozet->>abd', u.anahtar).order('basladi', { ascending: false }).limit(1);
        const r = await pazarBaslat(u.anahtar, String(an?.[0]?.ozet?.kelimeler?.[0] || u.ad), { otomatik: true });
        msj.push(`${String(u.ad).slice(0, 40)} (${etiket}): ${r.ok ? 'Amazon.de fiyatı kontrol ediliyor, uygunsa eklenecek' : r.mesaj}`);
        continue;
      }
      await d.from('urunler').update({ otomatik_ekle: true, otomatik_yayinla: yayinla && !ELEKTRIK.test(String(u.ad || '')), son_islem: `✅ ABD'de tutuyor, Almanya: ${etiket}, ${PAZAR_KARAR[pz.karar][0]}. Tedarikçi aranıyor, ardından sayfa üretilip mağazaya eklenecek.` }).eq('anahtar', u.anahtar);
      const r = await tedarikciAra(u.anahtar);
      if (!r.ok) await d.from('urunler').update({ otomatik_ekle: false, son_islem: r.mesaj.slice(0, 300) }).eq('anahtar', u.anahtar);
      msj.push(`${String(u.ad).slice(0, 40)} (${etiket}): ${r.ok ? 'mağazaya ekleniyor' : r.mesaj}`);
    }
    return `Otomatik ekleme (🇺🇸→🇩🇪): ${msj.join(' · ')}`;
  }

  // 2. öncelik: Almanya radarında yükselen ürünler (reklam analizinden geçmesi şart)
  const { data: adaylar } = await d.from('urunler')
    .select('anahtar,ad,puan,asama,gorsel_url,problem_puan,ilk_reklam,aktif_reklam,toplam_erisim,erisim_artis_yuzde,son7,magaza_sayisi,ornek_link,puan_detay')
    .eq('ulke', ulke).in('asama', ['peron', 'isiniyor', 'kalkti']).is('kural_disi', null).not('gorsel_url', 'is', null)
    .order('puan', { ascending: false }).limit(60);
  const esik = Number(process.env.PROBLEM_ESIK ?? 60);
  const uygun = (adaylar || []).filter((u: any) => !atla.has(u.anahtar) && !String(u.anahtar).startsWith('analiz:') && !podMu(u) && !ELE.test(String(u.ad || '')));
  // Önce kanıtlı kazananlar (para kazandığı belli olan), sprey reklamlı test ürünleri hiç alınmaz
  const { kanitAnaliz } = await import('./kanit');
  const problemli = uygun.filter((u: any) => (u.problem_puan ?? -1) >= esik && !kanitAnaliz(u).sprey && !kanitAnaliz(u).testMagaza && (u.asama !== 'kalkti' || kanitAnaliz(u).kanitli))
    .sort((a: any, b: any) => (Number(kanitAnaliz(b).kanitli) - Number(kanitAnaliz(a).kanitli)) || kanitAnaliz(b).skor - kanitAnaliz(a).skor || (b.puan + b.problem_puan) - (a.puan + a.problem_puan));
  // Problem analizi henüz yoksa (migration çalışmadıysa) eski davranış: sadece Radar puanı
  const secilen = (problemli.length ? problemli : uygun.every((u: any) => u.problem_puan == null) ? uygun : []).slice(0, adet * 3);
  if (!secilen.length) return `Otomatik ekleme: problem puanı ${esik}+ olan yeni ürün yok`;

  // Her aday için hızlı reklam analizi (aktif + durmuş reklamlar). Sadece "Yükselişte/Tutuyor" çıkanlar eklenir;
  // günde en fazla OTOMATIK_EKLE_ADET ürün (kota analiz sonucunda kontrol edilir).
  const sonuc: string[] = [];
  for (const u of secilen) {
    await d.from('urunler').update({ son_islem: '🔎 Otomatik ekleme: reklam analizi yapılıyor (aktif + durmuş reklamlar). Güçlü çıkarsa mağazaya eklenecek.' }).eq('anahtar', u.anahtar);
    const r = await analizBaslat(String(u.ad || u.anahtar), ulke, { otomatik: u.anahtar, kelimeBasina: 30, maksKelime: 2 }).catch((e: any) => ({ ok: false, mesaj: String(e?.message || e) }));
    sonuc.push(`${String(u.ad || '').slice(0, 40)}: ${r.ok ? 'analiz başladı' : r.mesaj}`);
  }
  void yayinla;
  return `Otomatik ekleme: ${secilen.length} aday analiz ediliyor, güçlü çıkan en fazla ${adet} ürün eklenecek. ${sonuc.join(' · ')}`;
}
