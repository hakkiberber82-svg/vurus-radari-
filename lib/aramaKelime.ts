// Ürün başına arama kelimeleri (İngilizce/Almanca); 30 gün önbellekte tutulur.
import { unstable_cache } from 'next/cache';
import { db } from './db';
import { urunAramaKelimeleri } from './ai';

async function hesapla(anahtar: string): Promise<{ en: string; de: string; tanim: string }> {
  const d = db();
  const { data: u } = await d.from('urunler').select('ad,problem,hedef_kitle').eq('anahtar', anahtar).maybeSingle();
  const ad = String(u?.ad || anahtar);
  const yedek = { en: ad.split(' ').slice(0, 5).join(' '), de: ad.split(' ').slice(0, 4).join(' '), tanim: '' };
  if (!process.env.ANTHROPIC_API_KEY) return yedek;
  const { data: rk } = await d.from('reklamlar').select('metin,baslik').eq('urun_anahtari', anahtar).not('metin', 'is', null).limit(3);
  try {
    const r = await urunAramaKelimeleri({ ad, problem: u?.problem, hedef: u?.hedef_kitle, metinler: (rk || []).map((x: any) => `${x.baslik || ''} ${x.metin || ''}`) });
    return { en: r.en || yedek.en, de: r.de || yedek.de, tanim: r.tanim };
  } catch { return yedek; }
}

export const aramaKelimeleri = (anahtar: string) => unstable_cache(() => hesapla(anahtar), ['arama-kelime-v1', anahtar], { revalidate: 30 * 86_400 })();
