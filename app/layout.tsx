import './globals.css';
import type { Metadata, Viewport } from 'next';

export const metadata: Metadata = { title: 'Vuruş Radarı', description: 'Yeni kazanmaya başlayan Shopify ürünleri' };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#0f1412' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="tr">
      <body>
        <header className="ust">
          <a href="/" className="logo">🚂 Vuruş Radarı</a>
          <nav><a href="/">Radar</a><a href="/pod">👕 POD</a><a href="/tiktok">❤️ TikTok</a><a href="/ayarlar">Ayarlar</a></nav>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
