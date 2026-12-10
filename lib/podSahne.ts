import { db } from '@/lib/db';
import { hfGorsel, hfVar } from '@/lib/higgsfield';

// POD ürünü için Higgsfield ile mankenli yaşam fotoğrafları (arka planda, ürün oluşturulduktan sonra)
export type PodSahneIs = { urunId: string; baslik: string; slogan: string; yer: 'back' | 'front'; urunTipi: string; anaMockup: string; ikinciMockup?: string | null; cocukMockup?: string | null; partner?: boolean };

export async function podSahneKaydet(is: PodSahneIs) {
  await db().from('ayarlar').upsert({ anahtar: `pod_sahne:${is.urunId}`, deger: JSON.stringify(is) }, { onConflict: 'anahtar' });
}

export async function podSahneUret(urunId: string, dogrudan?: PodSahneIs): Promise<string> {
  if (!hfVar()) return 'Higgsfield anahtarı yok (HF_API_KEY).';
  const d = db();
  let is: PodSahneIs;
  if (dogrudan) is = dogrudan;
  else {
    const { data } = await d.from('ayarlar').select('deger').eq('anahtar', `pod_sahne:${urunId}`).maybeSingle();
    if (!data?.deger) return 'İş bulunamadı.';
    is = JSON.parse(data.deger);
  }
  const tip = is.urunTipi.toLowerCase();
  const giyim = /hoodie|shirt|pullover|sweat/.test(tip);
  // Baskı metni prompt'a YAZILMAZ: model referanstaki baskıyı birebir kopyalar (yazı uydurmasın, motifleri birleştirmesin)
  const sabit = 'Copy the garment and its print EXACTLY from the reference image: same color, same artwork, same words, same size and position. Never merge, add, remove or change any word or element of the print. No other text, logos or watermarks anywhere. Photorealistic, natural light, authentic candid feel, premium fashion e-commerce photography, real German everyday setting.';
  const sirt = is.yer === 'back' ? 'seen from behind so the back print is fully visible and sharp' : 'front view, print clearly visible on the chest';
  const sahneler: { p: string; ref: string[]; oran: string }[] = [];
  if (giyim && is.partner && is.cocukMockup) {
    // Partnerlook: her kişi KENDİ motifini giyer
    sahneler.push({ p: `Lifestyle photo of a father (man in his 30s) wearing exactly the ${tip} from the reference, ${sirt}, walking on a German city street in autumn. ${sabit}`, ref: [is.anaMockup], oran: '3:4' });
    sahneler.push({ p: `Lifestyle photo of a young child (about 6 years old) wearing exactly the ${tip} from the reference, ${sirt}, playing in a park. ${sabit}`, ref: [is.cocukMockup], oran: '3:4' });
    sahneler.push({ p: `Warm lifestyle photo of a father and his young child standing side by side, ${sirt}. The FATHER wears exactly the ${tip} from the FIRST reference image; the CHILD wears exactly the ${tip} from the SECOND reference image. Each person keeps their own print; never combine or swap the prints. Park setting, golden hour. ${sabit}`, ref: [is.anaMockup, is.cocukMockup], oran: '3:4' });
  } else if (giyim) {
    sahneler.push({ p: `Lifestyle photo of an adult wearing exactly the ${tip} from the reference, ${sirt}, on a German city street in autumn. ${sabit}`, ref: [is.anaMockup], oran: '3:4' });
    sahneler.push({ p: `Lifestyle photo of an adult wearing exactly the ${tip} from the reference at home on a cozy sofa with a coffee, ${sirt}. ${sabit}`, ref: [is.anaMockup], oran: '3:4' });
    if (is.ikinciMockup) sahneler.push({ p: `Lifestyle photo of an adult wearing exactly the ${tip} from the reference, ${sirt}, outdoors by a lake. ${sabit}`, ref: [is.ikinciMockup], oran: '3:4' });
  } else {
    sahneler.push({ p: `Lifestyle product photo of exactly this ${tip} from the reference in use in a cozy modern German home, print clearly readable. ${sabit}`, ref: [is.anaMockup], oran: '4:3' });
    sahneler.push({ p: `Gift scene: exactly this ${tip} from the reference on a wooden table next to wrapping paper, warm light, print clearly readable. ${sabit}`, ref: [is.anaMockup], oran: '4:3' });
  }
  const { yukle } = await import('@/lib/ai');
  const hatalar: string[] = [];
  const urls = (await Promise.all(sahneler.map(async (s, n) => {
    try {
      const [u] = await hfGorsel(s.p, s.ref, s.oran);
      const r = await fetch(u, { signal: AbortSignal.timeout(30_000) });
      if (!r.ok) return null;
      return await yukle(new Uint8Array(await r.arrayBuffer()), `pod/sahne/${urunId.split('/').pop()}-${n}-${Date.now()}.png`);
    } catch (e: any) { hatalar.push(String(e?.message || e).slice(0, 120)); console.error('POD sahne atlandı', n, e); return null; }
  }))).filter((x): x is string => !!x);
  if (!urls.length) return 'Mankenli fotoğraf üretilemedi: ' + (hatalar[0] || 'bilinmeyen hata');
  const { podSahneEkle } = await import('@/lib/shopifyAdmin');
  await podSahneEkle(urunId, urls, is.baslik);
  await d.from('ayarlar').delete().eq('anahtar', `pod_sahne:${urunId}`);
  // Kalite kontrolü: bozuk baskılı / birleşmiş motifli fotoğraflar otomatik çıkarılır
  const { kaliteKontrol, kaliteOzet } = await import('@/lib/kalite');
  const k = await kaliteKontrol(urunId).catch(() => null);
  return `📸 ${urls.length} mankenli fotoğraf eklendi.${k ? ' ' + kaliteOzet(k) : ''}`;
}
