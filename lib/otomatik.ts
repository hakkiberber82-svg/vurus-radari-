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
  const { data: adaylar } = await d.from('urunler')
    .select('anahtar,ad,puan,asama,gorsel_url,problem_puan')
    .eq('ulke', ulke).in('asama', ['peron', 'isiniyor']).is('kural_disi', null).not('gorsel_url', 'is', null)
    .order('puan', { ascending: false }).limit(60);
  const esik = Number(process.env.PROBLEM_ESIK ?? 60);
  const uygun = (adaylar || []).filter((u: any) => !atla.has(u.anahtar) && !String(u.anahtar).startsWith('analiz:'));
  const problemli = uygun.filter((u: any) => (u.problem_puan ?? -1) >= esik)
    .sort((a: any, b: any) => (b.puan + b.problem_puan) - (a.puan + a.problem_puan));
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
