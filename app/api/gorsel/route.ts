import { NextRequest, NextResponse } from 'next/server';

// Arka plan: galerideki İngilizce/Çince yazılı görselleri Almancaya çevir, parça infografiği ekle, sonra kalite kontrolünü başlat.
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  if (!process.env.CRON_SECRET || p.get('secret') !== process.env.CRON_SECRET) return NextResponse.json({ hata: 'yetkisiz' }, { status: 401 });
  const id = String(p.get('id') || '');
  const { galeriAlmancaYap, parcaEkle } = await import('@/lib/gorselCevir');
  const sonuc: string[] = [];
  sonuc.push(await galeriAlmancaYap(id).catch((e: any) => 'Çeviri hatası: ' + String(e?.message || e).slice(0, 200)));
  sonuc.push(await parcaEkle(id).catch((e: any) => 'Infografik hatası: ' + String(e?.message || e).slice(0, 200)));
  const base = (process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '')).replace(/\/$/, '');
  try { await fetch(`${base}/api/kontrol?secret=${encodeURIComponent(process.env.CRON_SECRET || '')}&id=${encodeURIComponent(id)}`, { method: 'POST', signal: AbortSignal.timeout(3000) }); } catch { /* */ }
  return NextResponse.json({ id, sonuc });
}
