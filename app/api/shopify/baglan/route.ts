import { NextRequest, NextResponse } from 'next/server';
import { KAPSAMLAR, magazaAdresi } from '@/lib/shopifyAdmin';

export const dynamic = 'force-dynamic';

// Shopify'a "bu uygulamaya izin ver" ekranı için yönlendirir (kalıcı erişim anahtarı almak için).
export async function GET(req: NextRequest) {
  const magaza = magazaAdresi();
  const id = String(process.env.SHOPIFY_CLIENT_ID || '').trim();
  if (!magaza || !id) return NextResponse.redirect(new URL('/ayarlar?mesaj=' + encodeURIComponent('SHOPIFY_MAGAZA ve SHOPIFY_CLIENT_ID gerekli.'), req.url));
  const durum = crypto.randomUUID();
  const geri = `${req.nextUrl.origin}/api/shopify/geri`;
  const u = `https://${magaza}/admin/oauth/authorize?client_id=${encodeURIComponent(id)}&scope=${encodeURIComponent(KAPSAMLAR)}&redirect_uri=${encodeURIComponent(geri)}&state=${durum}`;
  const res = NextResponse.redirect(u);
  res.cookies.set('shopify_durum', durum, { httpOnly: true, secure: true, sameSite: 'lax', maxAge: 600, path: '/' });
  return res;
}
