import { NextRequest, NextResponse } from 'next/server';

// Arka plan: ürün için video paketi (senaryolar + yapay zekâ klipleri + seslendirme)
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  if (!process.env.CRON_SECRET || p.get('secret') !== process.env.CRON_SECRET) return NextResponse.json({ hata: 'yetkisiz' }, { status: 401 });
  const { videoUret } = await import('@/lib/video');
  const mesaj = await videoUret(String(p.get('id') || ''));
  return NextResponse.json({ mesaj });
}
