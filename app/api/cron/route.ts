import { NextRequest, NextResponse } from 'next/server';
import { taramayiBaslat, tiktokBaslat } from '@/lib/scan';
import { podBaslat } from '@/lib/pod';
import { topBaslat } from '@/lib/tiktokTop';
import { aktifUlkeler } from '@/lib/config';
import { abdBaslat } from '@/lib/abd';
import { ttsBaslat } from '@/lib/tts';
import { amzBaslat } from '@/lib/amzTrend';
import { igBaslat } from '@/lib/instagram';
import { podAbdBaslat } from '@/lib/podAbd';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Vercel Cron her gün çağırır (vercel.json). Vercel, CRON_SECRET'i Authorization başlığında gönderir.
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return NextResponse.json({ hata: 'yetkisiz' }, { status: 401 });
  const sonuc = [];
  const tur = req.nextUrl.searchParams.get('tur');
  if (tur === 'pod') sonuc.push({ ulke: 'DE', ...(await podBaslat('DE')) });
  else for (const u of aktifUlkeler()) sonuc.push({ ulke: u.kod, ...(tur === 'tiktok' ? await tiktokBaslat(u.kod) : await taramayiBaslat(u.kod)) });
  // POD taraması TikTok sabah işiyle birlikte başlar (Vercel ücretsiz planında cron sayısı sınırlı)
  if (tur === 'tiktok') sonuc.push({ ulke: 'DE', pod: await podBaslat('DE'), top: await topBaslat('DE') });
  // ABD → Almanya boşluğu: haftada iki kez, pazartesi ve perşembe sabahki Meta taramasıyla birlikte
  if (!tur && [1, 4].includes(new Date().getUTCDay())) { try { sonuc.push({ ulke: 'US', ...(await abdBaslat()) }); } catch (e: any) { sonuc.push({ ulke: 'US', ok: false, mesaj: String(e?.message || e) }); } }
  // POD ABD → Almanya temaları: haftada bir, cuma
  if (!tur && new Date().getUTCDay() === 5) { try { sonuc.push({ ulke: 'US-POD', ...(await podAbdBaslat()) }); } catch (e: any) { sonuc.push({ ulke: 'US-POD', ok: false, mesaj: String(e?.message || e) }); } }
  // TikTok Shop ABD → Almanya: haftada bir, çarşamba
  // Amazon ABD Movers & Shakers: salı ve cuma
  if (!tur && [1, 4].includes(new Date().getUTCDay())) { try { sonuc.push({ ulke: 'DE-IG', ...(await igBaslat()) }); } catch (e: any) { sonuc.push({ ulke: 'DE-IG', ok: false, mesaj: String(e?.message || e) }); } }
  if (!tur && [2, 5].includes(new Date().getUTCDay())) { try { sonuc.push({ ulke: 'US-AMZ', ...(await amzBaslat()) }); } catch (e: any) { sonuc.push({ ulke: 'US-AMZ', ok: false, mesaj: String(e?.message || e) }); } }
  // Her gün: rakip mağaza yenileri, Google Trends doğrulaması ve "vay be" puanı — ayrı arka plan çağrılarında (cron 60 sn sınırı)
  if (!tur) {
    const base = (process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '')).replace(/\/$/, '');
    for (const gorev of ['saglik', 'rakip', 'cj', 'pipi', 'trend', 'vay', 'karar']) {
      try { await fetch(`${base}/api/is?secret=${encodeURIComponent(process.env.CRON_SECRET || '')}&gorev=${gorev}`, { method: 'POST', signal: AbortSignal.timeout(3000) }); } catch { /* arka planda sürer */ }
      sonuc.push({ ulke: gorev.toUpperCase(), ok: true, mesaj: 'arka planda başlatıldı' });
    }
  }
  if (!tur && new Date().getUTCDay() === 3) { try { sonuc.push({ ulke: 'US-TTS', ...(await ttsBaslat()) }); } catch (e: any) { sonuc.push({ ulke: 'US-TTS', ok: false, mesaj: String(e?.message || e) }); } }
  return NextResponse.json({ sonuc });
}
