import { db } from '@/lib/db';
import { hfGorsel, hfVar } from '@/lib/higgsfield';

// POD ürünü için Higgsfield ile mankenli yaşam fotoğrafları (arka planda, ürün oluşturulduktan sonra)
export type PodSahneIs = { urunId: string; baslik: string; slogan: string; yer: 'back' | 'front'; urunTipi: string; anaMockup: string; cocukMockup?: string | null; partner?: boolean };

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
  const sabit = `The garment/product must look EXACTLY like the reference image: same color, same print, same print size and position${is.slogan ? `, and the printed German text must read exactly "${is.slogan}" with correct spelling` : ''}. Do not add any other text, logos or watermarks. Photorealistic, natural light, authentic candid feel, premium fashion e-commerce photography, real German everyday setting.`;
  const sahneler: { p: string; ref: string[]; oran: string }[] = giyim ? [
    { p: `Lifestyle photo of an adult wearing exactly this ${tip}${is.yer === 'back' ? ', seen from behind so the back print is fully visible, looking over the shoulder' : ', front view, relaxed pose'}, on a city street in autumn. ${sabit}`, ref: [is.anaMockup], oran: '3:4' },
    { p: `Lifestyle photo of an adult wearing exactly this ${tip} at home on a cozy sofa with a coffee, ${is.yer === 'back' ? 'turned slightly so the back print is readable' : 'print clearly visible on the chest'}. ${sabit}`, ref: [is.anaMockup], oran: '3:4' },
    ...(is.partner || is.cocukMockup ? [{ p: `Warm lifestyle photo of a father and his young child wearing matching ${tip}s from the two references (adult wears the first, child wears the second), walking together in a park${is.yer === 'back' ? ', seen from behind so both back prints are visible' : ''}. ${sabit}`, ref: [is.anaMockup, ...(is.cocukMockup ? [is.cocukMockup] : [])], oran: '3:4' }] : []),
  ] : [
    { p: `Lifestyle product photo of exactly this ${tip} in use in a cozy modern German home, close enough that the print is clearly readable. ${sabit}`, ref: [is.anaMockup], oran: '4:3' },
    { p: `Gift scene: exactly this ${tip} on a wooden table next to wrapping paper and a small card, warm light, print clearly readable. ${sabit}`, ref: [is.anaMockup], oran: '4:3' },
  ];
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
  return `📸 ${urls.length} mankenli fotoğraf eklendi.`;
}
