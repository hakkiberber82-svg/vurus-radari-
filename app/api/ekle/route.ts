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
  const mod = p.get('mod'); // 'yayinla' | 'taslak' | 'onizleme'
  const d = db();
  let m: string;
  try {
    m = mod === 'onizleme' ? (await taslakUret(anahtar)).mesaj : (await magazayaEkle(anahtar, mod === 'yayinla')).mesaj;
  } catch (e: any) { m = 'Otomatik ekleme hatası: ' + String(e?.message || e).slice(0, 300); }
  await d.from('urunler').update({ son_islem: m.slice(0, 500) }).eq('anahtar', anahtar);
  if (p.get('kuyruk') === '1') { const { sonrakiniBaslat } = await import('@/lib/yenile'); await sonrakiniBaslat(); }
  return NextResponse.json({ ok: true, mesaj: m });
}
