import { NextRequest, NextResponse } from 'next/server';

// Uzun arka plan işleri (cron 60 sn ile sınırlı; bu işler ayrı çağrıda 300 sn'ye kadar çalışır)
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  if (!process.env.CRON_SECRET || p.get('secret') !== process.env.CRON_SECRET) return NextResponse.json({ hata: 'yetkisiz' }, { status: 401 });
  const gorev = p.get('gorev');
  let mesaj = '';
  try {
    if (gorev === 'rakip') mesaj = await (await import('@/lib/magazaTakip')).magazalariTara();
    else if (gorev === 'cj') mesaj = await (await import('@/lib/cjAvci')).cjAvla();
    else if (gorev === 'final') {
      mesaj = await (await import('@/lib/final')).finalAnaliz();
      if (p.get('ekle') === '1') mesaj += ' · ' + await (await import('@/lib/otomatik')).otomatikEkle('DE');
    }
    else if (gorev === 'trend') mesaj = await (await import('@/lib/trend')).trendGuncelle(25);
    else if (gorev === 'vay') mesaj = await (await import('@/lib/vay')).vayGuncelle(60);
    else mesaj = 'bilinmeyen görev';
  } catch (e: any) { mesaj = 'Hata: ' + String(e?.message || e).slice(0, 300); }
  return NextResponse.json({ gorev, mesaj });
}
