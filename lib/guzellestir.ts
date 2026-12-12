// ✨ Dışarıdan gelen ürünü (ör. Inkedjoy kişiye özel hediye) güzelleştir: Almanca satış sayfası (Fable) + Higgsfield görselleri.
// DOKUNULMAYANLAR: başlık, fiyat, varyantlar/seçenekler, mevcut fotoğraflar, açıklama (kişiselleştirme uygulaması bunlara bağlı).
import { gql, koleksiyonaEkle } from './shopifyAdmin';
import { urunMetniUret, yukle } from './ai';

const kisaltt = (x: string, n: number) => { const t = String(x || '').replace(/[.!]+$/, '').trim(); return t.length <= n ? t : t.slice(0, n).replace(/\s+\S*$/, ''); };
const ilkCumle = (x: string) => String(x || '').split(/(?<=[.?!])\s/)[0];

export async function urunuGuzellestir(urunId: string): Promise<string> {
  const d: any = await gql(`query($id: ID!) { product(id: $id) { title descriptionHtml productType vendor tags
    media(first: 10) { nodes { ... on MediaImage { image { url } } } } priceRangeV2 { minVariantPrice { amount } }
    options { name values } } }`, { id: urunId });
  const p = d.product; if (!p) throw new Error('Ürün bulunamadı.');
  const fotolar: string[] = (p.media?.nodes || []).map((n: any) => n?.image?.url).filter(Boolean);
  if (!fotolar.length) throw new Error('Üründe fotoğraf yok; önce tedarikçi fotoğrafları gelmeli.');
  const aciklama = String(p.descriptionHtml || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 3000);
  const secenek = (p.options || []).map((o: any) => `${o.name}: ${(o.values || []).join(', ')}`).join(' | ');
  const kisiye = /personali|custom|individuell|personalisiert|name|foto/i.test(`${p.title} ${aciklama} ${secenek}`);
  const uret = () => urunMetniUret({
    ad: p.title, tedarikBaslik: p.title, fiyat: Number(p.priceRangeV2?.minVariantPrice?.amount || 0) || null,
    tedarikDetay: `Açıklama: ${aciklama}${secenek ? `\nSeçenekler: ${secenek}` : ''}`,
    notlar: kisiye ? [
      'Bu bir KİŞİYE ÖZEL HEDİYE ürünü: müşteri isim, yazı veya fotoğraf ekleyerek kişiselleştirir, her parça tek tek üretilir.',
      'Problem: Standart hediyeler kişisel değil; gerçekten anlamlı, duygusal bir hediye bulmak zor (Muttertag, Geburtstag, Jahrestag, Weihnachten, Hochzeit).',
      'Çözüm: Sevdiklerinin isimleri/anıları ile tek olan bir hatıra. Duygusal ama abartısız yaz.',
      'Adımlar: 1) Seçenekleri seç (şekil/renk/boyut) 2) İsim, yazı veya fotoğrafını ekle 3) Bestellen – özel olarak üretilir.',
      'Karşılaştırma: "Standart Geschenk" ile kıyasla. SSS\'de kişiselleştirmenin nasıl yapıldığını ve isimleri kontrol etmenin önemini anlat.',
      'Hukuk: Kişiselleştirilmiş üründe iade hakkı istisnası olabilir; iade/teslimat süresi vaadi VERME. Fiyat ve seçenek uydurma.',
    ].join(' ') : 'Mevcut ürün; sadece bilgisi verilen özellikleri kullan, uydurma.',
  });
  const eksik = (x: any) => !x?.maddeler?.length || !x?.ozellikler?.length || !x?.adimlar?.length || !x?.sss?.length || !x?.problem;
  let m: any = await uret();
  if (eksik(m)) { const m2 = await uret().catch(() => null); if (m2 && !eksik(m2)) m = m2; }
  if (eksik(m)) throw new Error('Sayfa metni eksik üretildi; ürüne dokunulmadı. Tekrar dene.');

  const klasor = `guzel/${String(urunId).split('/').pop()}`;
  const kisaAd = (() => { const b = String(m.baslik || p.title).split(/\s[–-]\s|\s(mit|für|und|&)\s/i)[0].trim(); return b.length <= 28 ? b : b.slice(0, 28).replace(/\s+\S*$/, ''); })();
  const slaytMetin = {
    problemKisa: kisaltt(m.problem_kisa || ilkCumle(m.problem), 70),
    dertler: (m.dertler?.length ? m.dertler : (m.karsilastirma || []).map((r: any) => r.klasik)).map((x: string) => kisaltt(String(x).replace(/^[✘✔\s]+/, ''), 40)).slice(0, 3),
    baslik: (() => { const c = m.cozum ? ilkCumle(m.cozum).replace(/[.!]+$/, '') : ''; return c && c.length <= 70 ? c : kisaltt(m.maddeler?.[0] || m.baslik, 60); })(),
    maddeler: (m.maddeler || []).map((x: string) => kisaltt(x, 48)),
    karsilastirma: (m.karsilastirma || []).map((r: any) => ({ ozellik: r.ozellik, biz: kisaltt(r.biz, 48), klasik: kisaltt(r.klasik, 48) })),
    adimlar: (m.adimlar || []).map((x: string) => kisaltt(x, 90)), kisaAd,
  };
  const { hfReklamSlaytlari, hfOzellikFotolari } = await import('./hfSlaytlar');
  const [sl, oz] = await Promise.all([
    hfReklamSlaytlari(slaytMetin as any, fotolar[0], '', yukle, klasor).catch(() => ({} as any)),
    hfOzellikFotolari(m.ozellikler || [], fotolar[0], '', yukle, klasor).catch(() => [] as (string | null)[]),
  ]);
  const ozellikler = (m.ozellikler || []).map((o: any, i: number) => (oz[i] ? { ...o, gorsel: oz[i] } : o));
  const sayfa = {
    alt_baslik: m.alt_baslik, problem_kisa: m.problem_kisa || '', dertler: m.dertler || [], maddeler: m.maddeler || [], problem: m.problem || '', cozum: m.cozum || '',
    ozellikler, adimlar: m.adimlar || [], karsilastirma: m.karsilastirma || [], sss: m.sss || [], kutu: m.kutu_icerigi || [],
    gorsel_yasam: sl.problem || fotolar[1] || fotolar[0], gorsel_detay: sl.fayda || fotolar[2] || fotolar[0],
  };
  const yeniFoto = [sl.problem, sl.fayda, sl.kiyas].filter(Boolean) as string[];
  const etiketler = Array.from(new Set([...(p.tags || []), ...(kisiye ? ['geschenk', 'personalisiert'] : [])]));
  const r: any = await gql(`mutation($p: ProductUpdateInput!, $m: [CreateMediaInput!]) { productUpdate(product: $p, media: $m) { userErrors { message } } }`, {
    p: { id: urunId, templateSuffix: 'trend', tags: etiketler, metafields: [{ namespace: 'vurus', key: 'sayfa', type: 'json', value: JSON.stringify(sayfa) }],
      seo: { title: m.seo_baslik || undefined, description: m.seo_aciklama || undefined } },
    m: yeniFoto.map(src => ({ originalSource: src, mediaContentType: 'IMAGE', alt: p.title })),
  });
  const e = r.productUpdate.userErrors; if (e?.length) throw new Error(e.map((x: any) => x.message).join('; '));
  if (kisiye) await koleksiyonaEkle(urunId, 'Geschenke').catch(() => null);
  return `✨ Sayfa güzelleştirildi: Almanca satış sayfası, ${yeniFoto.length} reklam görseli ve ${oz.filter(Boolean).length} özellik fotoğrafı eklendi${kisiye ? ', "Geschenke" kategorisine kondu' : ''}. Başlık, fiyat, seçenekler ve kişiselleştirme ayarlarına dokunulmadı.`;
}
