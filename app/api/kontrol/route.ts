import { NextRequest, NextResponse } from 'next/server';
import { kaliteKontrol } from '@/lib/kalite';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  if (!process.env.CRON_SECRET || p.get('secret') !== process.env.CRON_SECRET) return NextResponse.json({ hata: 'yetkisiz' }, { status: 401 });
  const id = String(p.get('id') || '');
  const r = await kaliteKontrol(id).catch((e: any) => ({ hata: String(e?.message || e) }));
  // Yayın kapısı: kalite sonrası kontrol listesi; tamamsa yayına alır
  const { anahtarBul, yayinKapisi } = await import('@/lib/kapi');
  const anahtar = await anahtarBul(id).catch(() => null);
  const kapi = anahtar ? await yayinKapisi(anahtar).catch(() => null) : null;
  return NextResponse.json({ kalite: r, kapi });
}
