// ✨ Dışarıdan gelen ürünü (ör. Inkedjoy kişiye özel hediye) güzelleştir: Almanca satış sayfası (Fable) + Higgsfield görselleri.
// DOKUNULMAYANLAR: başlık, fiyat, varyantlar/seçenekler, mevcut fotoğraflar, açıklama (kişiselleştirme uygulaması bunlara bağlı).
// İSTİSNA: DSers/AliExpress'ten İngilizce gelen normal ürün → başlık, açıklama, SEO ve seçenek ADLARI Almancaya çevrilir.
// Varyantlar silinmez/eklenmez (DSers eşleştirmesi varyant kimliğine bağlı, isim değişince bozulmaz); fiyata dokunulmaz.
import { gql, koleksiyonaEkle } from './shopifyAdmin';
import { urunMetniUret, yukle } from './ai';

const kisaltt = (x: string, n: number) => { const t = String(x || '').replace(/[.!]+$/, '').trim(); return t.length <= n ? t : t.slice(0, n).replace(/\s+\S*$/, ''); };
const ilkCumle = (x: string) => String(x || '').split(/(?<=[.?!])\s/)[0];

export async function urunuGuzellestir(urunId: string): Promise<string> {
  const d: any = await gql(`query($id: ID!) { product(id: $id) { title descriptionHtml productType vendor tags
    media(first: 10) { nodes { ... on MediaImage { image { url } } } } priceRangeV2 { minVariantPrice { amount } }
    options { id name values optionValues { id name } } } }`, { id: urunId });
  const p = d.product; if (!p) throw new Error('Ürün bulunamadı.');
  const fotolar: string[] = (p.media?.nodes || []).map((n: any) => n?.image?.url).filter(Boolean);
  if (!fotolar.length) throw new Error('Üründe fotoğraf yok; önce tedarikçi fotoğrafları gelmeli.');
  const aciklama = String(p.descriptionHtml || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 3000);
  const secenek = (p.options || []).map((o: any) => `${o.name}: ${(o.values || []).join(', ')}`).join(' | ');
  const kisiye = /personali|custom|individuell|personalisiert|name|foto/i.test(`${p.title} ${aciklama} ${secenek}`);
  // DSers/AliExpress importu: kişiye özel değil ve başlık Almanca değil (İngilizce kelimeler ya da çok uzun Ali başlığı)
  const almancaDegil = !/[äöüß]/i.test(p.title) && /\b(for|with|and|the|new|women|men|kids|portable|table|holder|storage|home|style|set of|pcs)\b/i.test(p.title) || String(p.title).length > 90;
  const tamYenile = !kisiye && almancaDegil;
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
  const { sayfaHtml } = await import('./ai');
  const yeniAd = tamYenile && m.baslik ? String(m.baslik).slice(0, 120) : null;
  const r: any = await gql(`mutation($p: ProductUpdateInput!, $m: [CreateMediaInput!]) { productUpdate(product: $p, media: $m) { userErrors { message } } }`, {
    p: { id: urunId, templateSuffix: 'trend', tags: etiketler,
      ...(yeniAd ? { title: yeniAd, descriptionHtml: sayfaHtml(m, fotolar.slice(0, 3)), productType: m.urun_tipi || p.productType || undefined } : {}), metafields: [{ namespace: 'vurus', key: 'sayfa', type: 'json', value: JSON.stringify(sayfa) }],
      seo: { title: m.seo_baslik || undefined, description: m.seo_aciklama || undefined } },
    m: yeniFoto.map(src => ({ originalSource: src, mediaContentType: 'IMAGE', alt: p.title })),
  });
  const e = r.productUpdate.userErrors; if (e?.length) throw new Error(e.map((x: any) => x.message).join('; '));
  if (kisiye) await koleksiyonaEkle(urunId, 'Geschenke').catch(() => null);
  // Seçenek adları ve değerleri Almancaya (Color→Farbe, Brown→Braun); varyant kimlikleri aynı kalır
  let secenekCeviri = 0;
  if (tamYenile && (p.options || []).some((o: any) => o.name !== 'Title')) {
    try {
      const { claudeJson } = await import('./ai');
      const kelimeler: string[] = (p.options || []).filter((o: any) => o.name !== 'Title').flatMap((o: any) => [o.name, ...(o.optionValues || []).map((v: any) => v.name)]);
      const c = await claudeJson<{ ceviri: { orijinal: string; almanca: string }[] }>(
        'Online-Shop ürün seçeneklerini (seçenek adı ve değerleri) doğal, kısa Almancaya çevir. Ölçü/sayı/model kodlarını aynen bırak (ör. "100cm", "2 Pcs" → "2 Stück"). Zaten Almanca olanı aynen döndür.',
        kelimeler.map((k: string) => `- ${k}`).join('\n'),
        { type: 'object', properties: { ceviri: { type: 'array', items: { type: 'object', properties: { orijinal: { type: 'string' }, almanca: { type: 'string' } }, required: ['orijinal', 'almanca'] } } }, required: ['ceviri'] },
        1500, process.env.ANTHROPIC_HIZLI_MODEL || 'claude-haiku-5-5');
      const tr = new Map((c.ceviri || []).map(x => [x.orijinal, String(x.almanca || '').trim().slice(0, 60)]));
      for (const o of (p.options || []).filter((o: any) => o.name !== 'Title')) {
        const ad = tr.get(o.name) || o.name;
        const degerler = (o.optionValues || []).map((v: any) => ({ id: v.id, name: tr.get(v.name) || v.name })).filter((v: any, i: number) => v.name && v.name !== o.optionValues[i].name);
        // Aynı ada çevrilen iki değer çakışmasın
        const adlar = (o.optionValues || []).map((v: any) => tr.get(v.name) || v.name);
        if (new Set(adlar).size !== adlar.length) continue;
        const rr: any = await gql(`mutation($pid: ID!, $o: OptionUpdateInput!, $v: [OptionValueUpdateInput!]) { productOptionUpdate(productId: $pid, option: $o, optionValuesToUpdate: $v) { userErrors { message } } }`,
          { pid: urunId, o: { id: o.id, name: ad }, v: degerler });
        if (!rr.productOptionUpdate.userErrors?.length) secenekCeviri++;
      }
    } catch { /* seçenek çevirisi opsiyonel */ }
  }
  if (tamYenile && m.koleksiyon) await koleksiyonaEkle(urunId, m.koleksiyon).catch(() => null);
  // Tedarikçi görsellerindeki İngilizce yazılar + parça infografiği: arka planda otomatik
  await (await import('./gorselCevir')).gorselleriArkaPlandaDuzelt(urunId);
  if (tamYenile) return `✨ DSers ürünü Almancaya çevrildi ve güzelleştirildi: yeni başlık "${yeniAd}", Almanca açıklama + satış sayfası, ${yeniFoto.length} reklam görseli, ${oz.filter(Boolean).length} özellik fotoğrafı${secenekCeviri ? `, ${secenekCeviri} seçenek Almancaya çevrildi` : ''}. Fiyata ve varyantlara dokunulmadı (DSers eşleştirmesi bozulmaz); fiyatı kontrol et. Görsellerdeki yazılar arka planda Almancaya çevriliyor ve infografik ekleniyor (3–5 dk).`;
  return `✨ Sayfa güzelleştirildi: Almanca satış sayfası, ${yeniFoto.length} reklam görseli ve ${oz.filter(Boolean).length} özellik fotoğrafı eklendi${kisiye ? ', "Geschenke" kategorisine kondu' : ''}. Başlık, fiyat, seçenekler ve kişiselleştirme ayarlarına dokunulmadı. Görsellerdeki yazılar arka planda Almancaya çevriliyor (3–5 dk).`;
}
