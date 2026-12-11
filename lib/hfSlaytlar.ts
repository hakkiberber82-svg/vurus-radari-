import type { SlaytMetin } from './slaytlar';
import { hfGorsel, hfVar } from './higgsfield';

// Higgsfield ile reklam tarzı galeri görselleri: gerçekçi yaşam fotoğrafı + kısa, kesin Almanca yazı.
// Rakip görseli/metni KULLANILMAZ; sadece kendi ürün fotoğrafımız ve kendi sayfa metnimiz.
// Anahtarlar şablon slaytlarıyla aynı: problem · fayda · kiyas · adimlar (galeri sırası değişmez).
type Sonuc = { problem?: string; fayda?: string; kiyas?: string; adimlar?: string };

const TEMEL = (tarif: string) =>
  `The product is exactly the one in the reference image (same shape, color, material and details)${tarif ? `: ${tarif}` : ''}. Do NOT redesign, restyle or recolor the product, do NOT show cutaways or internal parts; if unsure, show it smaller but identical. ` +
  'Premium German e-commerce ad graphic, square, light warm-grey rounded card background, bold modern geometric sans-serif typography (like Poppins), dark near-black text with ONE warm accent color, generous spacing, clean layout, photorealistic photos with natural light in a real German home. ' +
  'All visible text must be in German and spelled EXACTLY as given in quotes, with correct umlauts; no other words, no English, no prices, no numbers that are not given, no ratings, no stars, no logos, no brand names, no watermarks.';

const q = (s: string) => `"${String(s).replace(/"/g, "'")}"`;

export async function hfReklamSlaytlari(m: SlaytMetin, fotoUrl: string | null, tarif: string, yukle: (b: Uint8Array, yol: string) => Promise<string>, klasor: string): Promise<Sonuc> {
  if (!hfVar() || !fotoUrl) return {};
  const ref = [fotoUrl];
  const isler: [keyof Sonuc, string][] = [];
  const dertler = (m.dertler || []).slice(0, 4);
  if (m.problemKisa && dertler.length >= 2)
    isler.push(['problem', `${TEMEL(tarif)} Layout: small accent-colored uppercase kicker ${q('Kennst du das?')} at top, big bold headline ${q(m.problemKisa)}. Below, a list of ${dertler.length} short rows, each with a small round accent icon and the text: ${dertler.map(q).join(', ')}. At the bottom a wide realistic photo showing the frustrating everyday situation this product solves (WITHOUT the product), relatable and authentic. Bottom caption on a dark rounded bar: ${q(`Genau dafür gibt es ${m.kisaAd}.`)}`]);
  if (m.maddeler.length >= 2)
    isler.push(['fayda', `${TEMEL(tarif)} Before/after ad. Accent uppercase kicker ${q('Vorher / Nachher')}, big bold headline ${q(m.baslik)}. Two side-by-side rounded photos: left labeled with a white pill ${q('Vorher')} shows the problem situation without the product; right labeled with an accent pill ${q('Nachher')} shows the same scene solved, with the product in use. Under the left photo a bold caption ${q(dertler[0] || 'Ohne')}; under the right photo a bold caption ${q(m.maddeler[0])}.`]);
  const kiyas = m.karsilastirma.filter(r => r.biz && r.klasik && !/^✘/.test(r.biz)).slice(0, 4);
  if (kiyas.length >= 3)
    isler.push(['kiyas', `${TEMEL(tarif)} Comparison ad. Accent uppercase kicker ${q('Der Vergleich')}, big bold headline ${q(`Mehr als ein gewöhnliches Produkt.`)}. Two columns: left column header ${q(m.kisaAd)} with a photo of the product and green check rows: ${kiyas.map(r => q(r.biz)).join(', ')}; right column header ${q('Herkömmlich')} with a greyed generic plain alternative (no brand) and red cross rows: ${kiyas.map(r => q(r.klasik)).join(', ')}.`]);
  const ad = m.adimlar.slice(0, 3);
  if (ad.length >= 2)
    isler.push(['adimlar', `${TEMEL(tarif)} How-to ad. Accent uppercase kicker ${q('So einfach geht’s')}, big bold headline ${q(`In ${ad.length} Schritten startklar.`)}. ${ad.length} rounded photo tiles in a row or grid, each showing one step of using the product by a person's hands in a real home, each with an accent number circle and a short caption: ${ad.map((x, i) => `${i + 1}. ${q(x.split(/[,.;:–-]/)[0].slice(0, 40))}`).join(', ')}.`]);
  const sonuc: Sonuc = {};
  await Promise.all(isler.map(async ([anah, prompt]) => {
    try {
      const [u] = await hfGorsel(prompt, ref, '1:1');
      const r = await fetch(u, { signal: AbortSignal.timeout(30_000) });
      if (!r.ok) return;
      sonuc[anah] = await yukle(new Uint8Array(await r.arrayBuffer()), `${klasor}/hf-${anah}-${Date.now()}.png`);
    } catch (e) { console.error('Higgsfield slayt atlandı:', anah, e); }
  }));
  return sonuc;
}

// Her özellik için kendi fotoğrafı (yazısız, gerçek ev ortamı) → sayfada görsel + metin satırları
export async function hfOzellikFotolari(ozellikler: { baslik?: string; metin?: string }[], fotoUrl: string | null, tarif: string, yukle: (b: Uint8Array, yol: string) => Promise<string>, klasor: string): Promise<(string | null)[]> {
  if (!hfVar() || !fotoUrl || !ozellikler?.length) return [];
  return Promise.all(ozellikler.slice(0, 3).map(async (o, i) => {
    try {
      const prompt = `Photorealistic premium lifestyle product photo, exactly the product from the reference image (same shape, color, material and details)${tarif ? `: ${tarif}` : ''}. Do NOT redesign, restyle or recolor it, no cutaways or internal parts. ` +
        `The photo visually demonstrates this benefit: "${String(o.baslik || '')}" – ${String(o.metin || '').slice(0, 220)}. ` +
        'Authentic scene in a modern German home, natural window light, shallow depth of field, close enough that the relevant detail of the product is clearly visible, real people only as hands or from behind, pets allowed. ' +
        'Absolutely no text, no letters, no numbers, no labels, no icons, no logos, no watermarks.';
      const [u] = await hfGorsel(prompt, [fotoUrl], '4:3');
      const r = await fetch(u, { signal: AbortSignal.timeout(30_000) });
      if (!r.ok) return null;
      return await yukle(new Uint8Array(await r.arrayBuffer()), `${klasor}/hf-ozellik-${i}-${Date.now()}.png`);
    } catch (e) { console.error('Özellik fotoğrafı atlandı:', i, e); return null; }
  }));
}
