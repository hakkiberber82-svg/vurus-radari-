import { NextRequest, NextResponse } from 'next/server';
import { taramayiBaslat, tiktokBaslat } from '@/lib/scan';
import { aktifUlkeler } from '@/lib/config';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Vercel Cron her gün çağırır (vercel.json). Vercel, CRON_SECRET'i Authorization başlığında gönderir.
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return NextResponse.json({ hata: 'yetkisiz' }, { status: 401 });
  const sonuc = [];
  const tiktok = req.nextUrl.searchParams.get('tur') === 'tiktok';
  for (const u of aktifUlkeler()) sonuc.push({ ulke: u.kod, ...(tiktok ? await tiktokBaslat(u.kod) : await taramayiBaslat(u.kod)) });
  return NextResponse.json({ sonuc });
}
