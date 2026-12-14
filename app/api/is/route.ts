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
    else if (gorev === 'alibaba') mesaj = await (await import('@/lib/alibabaAvci')).alibabaAvla(p.get('elle') === '1');
    else if (gorev === 'igyorum') mesaj = await (await import('@/lib/igUrun')).igYorumGuncelle();
    else if (gorev === 'pipi') mesaj = await (await import('@/lib/pipispy')).pipiAvla();
    else if (gorev === 'cj') mesaj = await (await import('@/lib/cjAvci')).cjAvla();
    else if (gorev === 'final') {
      const { isKaydet } = await import('@/lib/durum');
      try { mesaj = await (await import('@/lib/final')).finalAnaliz(); } catch (e: any) { mesaj = 'Hata: ' + String(e?.message || e).slice(0, 300); }
      await isKaydet('final', mesaj);
      if (p.get('ekle') === '1') {
        let o: string; try { o = await (await import('@/lib/otomatik')).otomatikEkle('DE'); } catch (e: any) { o = 'Hata: ' + String(e?.message || e).slice(0, 300); }
        await isKaydet('otomatik', o); mesaj += ' · ' + o;
      }
      return NextResponse.json({ gorev, mesaj });
    }
    else if (gorev === 'karar') mesaj = await (await import('@/lib/karar')).gunlukKararlar();
    else if (gorev === 'saglik') { const { saglikTesti } = await import('@/lib/durum'); const r = await saglikTesti(); mesaj = Object.entries(r).map(([k, v]) => `${k}:${v.ok ? 'ok' : 'HATA'}`).join(' '); }
    else if (gorev === 'trend') mesaj = await (await import('@/lib/trend')).trendGuncelle(25);
    else if (gorev === 'vay') mesaj = await (await import('@/lib/vay')).vayGuncelle(60);
    else mesaj = 'bilinmeyen görev';
  } catch (e: any) { mesaj = 'Hata: ' + String(e?.message || e).slice(0, 300); }
  if (gorev && ['rakip', 'cj', 'trend', 'vay', 'alibaba', 'pipi', 'karar'].includes(gorev) && !/bugün değil/.test(mesaj)) { const { isKaydet } = await import('@/lib/durum'); await isKaydet(gorev, mesaj, !/^Hata/.test(mesaj)); }
  return NextResponse.json({ gorev, mesaj });
}
