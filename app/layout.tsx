import './globals.css';
import type { Metadata, Viewport } from 'next';
import { Barlow, Barlow_Condensed } from 'next/font/google';

const barlow = Barlow({ subsets: ['latin', 'latin-ext'], weight: ['400', '500', '600'], variable: '--font-barlow', display: 'swap' });
const barlowC = Barlow_Condensed({ subsets: ['latin', 'latin-ext'], weight: ['600', '700'], variable: '--font-barlow-c', display: 'swap' });

export const metadata: Metadata = { title: 'Vuruş Radarı', description: 'Yeni kazanmaya başlayan Shopify ürünleri' };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#14305E' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="tr" className={`${barlow.variable} ${barlowC.variable}`}>
      <body>
        <header className="ust">
          <div className="ust-ic">
            <a href="/" className="logo"><span className="plk">VR</span><span className="uzun">Vuruş Radarı</span></a>
            <nav><a href="/">Radar</a><a href="/urunlerim">Ürünlerim</a><a href="/ayarlar">Ayarlar</a><details className="daha"><summary>Daha fazla</summary><div><a href="/analiz">Analiz</a><a href="/casus">Casus</a><a href="/pod">POD</a></div></details></nav>
          </div>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
