import { NextRequest, NextResponse } from 'next/server';
import { podSahneUret } from '@/lib/podSahne';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  if (!process.env.CRON_SECRET || p.get('secret') !== process.env.CRON_SECRET) return NextResponse.json({ hata: 'yetkisiz' }, { status: 401 });
  const id = String(p.get('id') || '');
  const mesaj = await podSahneUret(id).catch((e: any) => 'Hata: ' + String(e?.message || e).slice(0, 200));
  return NextResponse.json({ mesaj });
}
