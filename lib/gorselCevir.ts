// 🇩🇪 Mağazadaki bir ürünün galerisinde İngilizce/Çince yazılı görselleri bul, yazıları Almancaya çevir ve aynı sıraya geri koy.
// Filigranlı ya da kesit/3D render görseller galeriden çıkarılır. Fiyat, metin, varyantlara dokunulmaz.
import { gql, urunMedyalari } from './shopifyAdmin';

export async function galeriAlmancaYap(urunId: string): Promise<string> {
  const medya = (await urunMedyalari(urunId)).filter(m => m.url);
  if (!medya.length) return 'Üründe görsel yok.';
  // Bizim ürettiğimiz Almanca görseller (hf-…, de-…) atlanır
  const adaylar = medya.map((m, i) => ({ ...m, sira: i })).filter(m => !/\/(hf-|de-)[^/]*$/.test(m.url.split('?')[0]));
  if (!adaylar.length) return 'Çevrilecek tedarikçi görseli yok.';
  const { yaziliGorseller, gorselAlmancaYap } = await import('./ai');
  const sonuc: { id: string; sira: number; yeni: string | null; sil: boolean }[] = [];
  for (let i = 0; i < adaylar.length; i += 6) {
    const parca = adaylar.slice(i, i + 6);
    const y = await yaziliGorseller(parca.map(p => p.url));
    for (let j = 0; j < parca.length; j++) {
      const p = parca[j], g = y[j];
      if (g?.kesit) { sonuc.push({ id: p.id, sira: p.sira, yeni: null, sil: true }); continue; }
      if (!g?.yazi) continue;
      const yeni = await gorselAlmancaYap(p.url, g.ceviri, `guzel/${urunId.split('/').pop()}`).catch(() => null);
      sonuc.push({ id: p.id, sira: p.sira, yeni, sil: !yeni });
    }
  }
  if (!sonuc.length) return '✅ Galeride yabancı dilde yazı bulunamadı.';
  // Yeni görselleri ekle
  const eklenecek = sonuc.filter(s => s.yeni);
  if (eklenecek.length) {
    const r: any = await gql(`mutation($p: ProductUpdateInput!, $m: [CreateMediaInput!]) { productUpdate(product: $p, media: $m) { userErrors { message } } }`,
      { p: { id: urunId }, m: eklenecek.map(s => ({ originalSource: s.yeni, mediaContentType: 'IMAGE' })) });
    const e = r.productUpdate.userErrors; if (e?.length) throw new Error(e.map((x: any) => x.message).join('; '));
  }
  // Eski (İngilizce/hatalı) görselleri çıkar
  await gql(`mutation($f: [FileUpdateInput!]!) { fileUpdate(files: $f) { userErrors { message } } }`,
    { f: sonuc.map(s => ({ id: s.id, referencesToRemove: [urunId] })) }).catch(() => null);
  // Yeni görselleri eskilerin yerine taşı (ilk görsel ilk sırada kalsın)
  try {
    const bekle = (ms: number) => new Promise(r => setTimeout(r, ms));
    let son = await urunMedyalari(urunId);
    for (let t = 0; t < 4 && son.some(m => !m.hazir); t++) { await bekle(3000); son = await urunMedyalari(urunId); }
    const yeniler = son.slice(son.length - eklenecek.length);
    const moves = eklenecek.map((s, i) => ({ id: yeniler[i]?.id, newPosition: String(Math.min(s.sira, son.length - 1)) })).filter(m => m.id).sort((a, b) => Number(a.newPosition) - Number(b.newPosition));
    if (moves.length) await gql(`mutation($id: ID!, $moves: [MoveInput!]!) { productReorderMedia(id: $id, moves: $moves) { mediaUserErrors { message } } }`, { id: urunId, moves });
  } catch { /* sıra opsiyonel */ }
  const silinen = sonuc.filter(s => s.sil).length;
  return `🇩🇪 ${eklenecek.length} görselin yazısı Almancaya çevrildi${silinen ? `, ${silinen} görsel (çevrilemedi/kesit) galeriden çıkarıldı` : ''}. Görselleri kontrol et.`;
}
