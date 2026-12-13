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
  // Otomatik eklenen ürün HER ZAMAN taslak olur: yayına sen karar verirsin
  const yayinla = false;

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
        if (atla.has(s.anahtar) || s.karar !== 'ekle') continue; // sadece 4 kapıdan geçip "Ekle" kararı alanlar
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
  // Eski kurallı yollar (ABD listesi, Meta radarı) kapatıldı: elenmemiş ürün eklemesinler.
  // Otomatik ekleme sadece "Bugünün ürünleri"nde (4 kapı) "Ekle" kararı alan ürünleri taslak olarak ekler.
  return 'Otomatik ekleme: bugün 4 kapıdan geçip "Ekle" kararı alan ürün yok, hiçbir şey eklenmedi.';
}
