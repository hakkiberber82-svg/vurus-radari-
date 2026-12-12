import { NextRequest, NextResponse } from 'next/server';
import { taramayiIsle, tiktokIsle } from '@/lib/scan';
import { podIsle } from '@/lib/pod';
import { topIsle } from '@/lib/tiktokTop';
import { tedarikIsle } from '@/lib/tedarik';
import { analizIsle } from '@/lib/analiz';
import { abdIsle } from '@/lib/abd';
import { amzIsle } from '@/lib/amzTrend';
import { pazarIsle } from '@/lib/pazar';
import { ttsIsle } from '@/lib/tts';
import { podAbdIsle } from '@/lib/podAbd';
import { igIsle } from '@/lib/instagram';
import { igKelimeIsle } from '@/lib/igUrun';
import { db } from '@/lib/db';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

// Apify çalıştırması bitince burayı çağırır.
export async function POST(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const secret = process.env.CRON_SECRET;
  if (!secret || p.get('secret') !== secret) return NextResponse.json({ hata: 'yetkisiz' }, { status: 401 });
  const tarama = Number(p.get('tarama'));
  const ulke = (p.get('ulke') || 'DE').toUpperCase();
  const govde = await req.json().catch(() => ({}));
  let runId: string | undefined = govde?.resource?.id || govde?.eventData?.actorRunId;
  if (!runId && tarama) {
    const { data } = await db().from('taramalar').select('apify_run_id').eq('id', tarama).single();
    runId = data?.apify_run_id || undefined;
  }
  if (!tarama || !runId) return NextResponse.json({ hata: 'tarama veya run bulunamadı' }, { status: 400 });
  try {
    const tur = p.get('tur');
    const ozet = tur === 'tiktok' ? await tiktokIsle(tarama, ulke, runId) : tur === 'pod' ? await podIsle(tarama, ulke, runId) : tur === 'ttop' ? await topIsle(tarama, ulke, runId) : tur === 'analiz' ? await analizIsle(tarama, ulke, runId) : tur === 'abd' ? await abdIsle(tarama, runId) : tur === 'pazar' ? await pazarIsle(tarama, runId) : tur === 'tts' ? await ttsIsle(tarama, runId) : tur === 'amz' ? await amzIsle(tarama, runId) : tur === 'podabd' ? await podAbdIsle(tarama, runId) : tur === 'ig' ? await igIsle(tarama, runId) : tur === 'igk' ? await igKelimeIsle(tarama, runId) : tur === 'tedarik' ? await tedarikIsle(tarama, String(p.get('anahtar') || ''), runId) : await taramayiIsle(tarama, ulke, runId);
    const kayitAdi = tur === 'igk' ? 'instagram_urun' : tur === 'ig' ? 'instagram' : !tur ? 'meta' : ['abd', 'amz', 'tts', 'ttop'].includes(tur) ? 'abd' : null;
    if (kayitAdi) { const { isKaydet } = await import('@/lib/durum'); await isKaydet(kayitAdi, typeof ozet === 'string' ? ozet : `${ulke}: tarama bitti${(ozet as any)?.reklam ? ` (${(ozet as any).reklam} reklam)` : ''}`, true); }
    return NextResponse.json({ ok: true, ozet });
  } catch (e: any) {
    const tur2 = p.get('tur'); const kayitAdi2 = tur2 === 'igk' ? 'instagram_urun' : tur2 === 'ig' ? 'instagram' : !tur2 ? 'meta' : ['abd', 'amz', 'tts', 'ttop'].includes(tur2) ? 'abd' : null;
    if (kayitAdi2) { try { const { isKaydet } = await import('@/lib/durum'); await isKaydet(kayitAdi2, 'Hata: ' + String(e?.message || e), false); } catch { /* */ } }
    await db().from('taramalar').update({ durum: 'hata', hata: String(e?.message || e).slice(0, 500), bitti: new Date().toISOString() }).eq('id', tarama);
    return NextResponse.json({ hata: String(e?.message || e) }, { status: 500 });
  }
}
