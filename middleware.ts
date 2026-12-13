import { NextRequest, NextResponse } from 'next/server';
import { OTURUM_CEREZI, oturumDegeri } from './lib/oturum';

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname.startsWith('/api/cron') || pathname.startsWith('/api/apify-webhook') || pathname.startsWith('/api/ekle') || pathname.startsWith('/api/pod-sahne') || pathname.startsWith('/api/kontrol') || pathname.startsWith('/api/gorsel') || pathname.startsWith('/api/video') || pathname.startsWith('/api/is') || pathname.startsWith('/giris')) return NextResponse.next();
  const sifre = process.env.APP_SIFRE;
  if (!sifre) return new NextResponse('APP_SIFRE ortam değişkeni tanımlı değil.', { status: 500 });
  const beklenen = await oturumDegeri(sifre);
  if (req.cookies.get(OTURUM_CEREZI)?.value === beklenen) return NextResponse.next();
  const url = req.nextUrl.clone(); url.pathname = '/giris'; url.search = '';
  return NextResponse.redirect(url);
}

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'] };
