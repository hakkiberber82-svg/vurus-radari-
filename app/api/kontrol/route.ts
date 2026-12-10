import { NextRequest, NextResponse } from 'next/server';
import { kaliteKontrol } from '@/lib/kalite';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  if (!process.env.CRON_SECRET || p.get('secret') !== process.env.CRON_SECRET) return NextResponse.json({ hata: 'yetkisiz' }, { status: 401 });
  const r = await kaliteKontrol(String(p.get('id') || '')).catch((e: any) => ({ hata: String(e?.message || e) }));
  return NextResponse.json(r);
}
