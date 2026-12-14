import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { magazayaEkle, taslakUret } from '@/lib/magazaya';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

// Sayfa üretimi + Shopify'a ekleme kendi çağrısında çalışır (tedarikçi webhook'unun süresini doldurmasın).
export async function POST(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  if (!process.env.CRON_SECRET || p.get('secret') !== process.env.CRON_SECRET) return NextResponse.json({ hata: 'yetkisiz' }, { status: 401 });
  const anahtar = String(p.get('anahtar') || '');
  const mod = p.get('mod'); // 'yayinla' | 'taslak' | 'onizleme' | 'ozellik'
  if (mod === 'ozellik') {
    const { ozellikFotolariEkle } = await import('@/lib/magazaya');
    const r = await ozellikFotolariEkle(anahtar).catch((e: any) => ({ ok: false, mesaj: String(e?.message || e) }));
    const d0 = db();
    // Son adım: kalite kontrolü (hatalı görselleri çıkarır, kritik sorunda taslağa alır)
    const { data: t0 } = await d0.from('ai_taslak').select('shopify_id').eq('anahtar', anahtar).maybeSingle();
    if (t0?.shopify_id) {
      // Tedarikçi görsellerinde kalan İngilizce/Çince yazıları Almancaya çevir (bu adım atlanırsa mağazada İngilizce görsel kalıyordu)
      const { galeriAlmancaYap } = await import('@/lib/gorselCevir');
      const c = await galeriAlmancaYap(t0.shopify_id).catch((e: any) => 'Görsel çeviri hatası: ' + String(e?.message || e).slice(0, 150));
      r.mesaj = `${r.mesaj} · ${c}`;
      const { kaliteKontrol, kaliteOzet } = await import('@/lib/kalite');
      const k = await kaliteKontrol(t0.shopify_id).catch(() => null);
      if (k) r.mesaj = `${r.mesaj} · ${kaliteOzet(k)}`;
      // Yayın kapısı: kontrol listesi tamamsa yayına alır, değilse taslakta tutar (son_islem'i kendisi yazar)
      const { yayinKapisi } = await import('@/lib/kapi');
      const kp = await yayinKapisi(anahtar).catch(() => null);
      if (kp) return NextResponse.json({ ...r, kapi: kp });
    }
    const { data: u0 } = await d0.from('urunler').select('son_islem').eq('anahtar', anahtar).maybeSingle();
    await d0.from('urunler').update({ son_islem: `${String(u0?.son_islem || '').slice(0, 380)} · ${r.mesaj}`.slice(0, 500) }).eq('anahtar', anahtar);
    return NextResponse.json(r);
  }
  const d = db();
  let m: string;
  try {
    m = mod === 'onizleme' ? (await taslakUret(anahtar)).mesaj : (await magazayaEkle(anahtar, mod === 'yayinla')).mesaj;
  } catch (e: any) { m = 'Otomatik ekleme hatası: ' + String(e?.message || e).slice(0, 300); }
  await d.from('urunler').update({ son_islem: m.slice(0, 500) }).eq('anahtar', anahtar);
  if (p.get('kuyruk') === '1') { const { sonrakiniBaslat } = await import('@/lib/yenile'); await sonrakiniBaslat(); }
  return NextResponse.json({ ok: true, mesaj: m });
}
