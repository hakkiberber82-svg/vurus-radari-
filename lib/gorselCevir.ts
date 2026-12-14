// 🇩🇪 Mağazadaki bir ürünün galerisinde İngilizce/Çince yazılı görselleri bul, yazıları Almancaya çevir ve aynı sıraya geri koy.
// Filigranlı ya da kesit/3D render görseller galeriden çıkarılır. Fiyat, metin, varyantlara dokunulmaz.
import { gql, urunMedyalari } from './shopifyAdmin';

export async function galeriAlmancaYap(urunId: string): Promise<string> {
  const medya = (await urunMedyalari(urunId)).filter(m => m.url);
  if (!medya.length) return 'Üründe görsel yok.';
  // Bizim ürettiğimiz Almanca görseller (hf-…, de-…) atlanır
  const adaylar = medya.map((m, i) => ({ ...m, sira: i })).filter(m => !/\/(hf-|de-|parca-)[^/]*$/.test(m.url.split('?')[0]));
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
  // Yeni görseller eskilerin yerine; eski (İngilizce/hatalı) görseller galeriden çıkar.
  // productSet ile galeri tek seferde yeniden kurulur (fileUpdate referencesToRemove bu uygulamanın yetkisiyle sessizce çalışmıyordu).
  const bekle = (ms: number) => new Promise(r => setTimeout(r, ms));
  let son = await urunMedyalari(urunId);
  for (let t = 0; t < 6 && son.some(m => !m.hazir); t++) { await bekle(3000); son = await urunMedyalari(urunId); }
  const yeniler = son.slice(son.length - eklenecek.length);
  const yeniOf = new Map<string, string>(); eklenecek.forEach((s, k) => { if (yeniler[k]?.id) yeniOf.set(s.id, yeniler[k].id); });
  const silinecek = new Set(sonuc.map(s => s.id));
  const sira: string[] = [];
  for (const m of medya) { if (yeniOf.has(m.id)) sira.push(yeniOf.get(m.id)!); else if (!silinecek.has(m.id)) sira.push(m.id); }
  for (const m of son) if (!sira.includes(m.id) && !silinecek.has(m.id) && !yeniler.some(y => y.id === m.id)) sira.push(m.id);
  // Varyant (renk) fotoğrafları: galeri yeniden kurulunca bağlantı kopar; çevrilmiş karşılığına yeniden bağla
  const vq: any = await gql(`query($id: ID!) { product(id: $id) { variants(first: 100) { nodes { id media(first: 1) { nodes { id } } } } } }`, { id: urunId }).catch(() => null);
  const varyantlar: { id: string; medya?: string }[] = (vq?.product?.variants?.nodes || []).map((v: any) => ({ id: v.id, medya: v.media?.nodes?.[0]?.id }));
  const { galeriyiAyarla } = await import('./shopifyAdmin');
  if (sira.length) await galeriyiAyarla(urunId, sira);
  const yeniBag = varyantlar.filter(v => v.medya && (yeniOf.has(v.medya) || sira.includes(v.medya))).map(v => ({ id: v.id, mediaId: yeniOf.get(v.medya!) || v.medya! }));
  if (yeniBag.length) await gql(`mutation($p: ID!, $v: [ProductVariantsBulkInput!]!) { productVariantsBulkUpdate(productId: $p, variants: $v) { userErrors { message } } }`, { p: urunId, v: yeniBag }).catch(() => null);
  const silinen = sonuc.filter(s => s.sil).length;
  return `🇩🇪 ${eklenecek.length} görselin yazısı Almancaya çevrildi${silinen ? `, ${silinen} görsel (çevrilemedi/kesit) galeriden çıkarıldı` : ''}. Görselleri kontrol et.`;
}

// 📐 Parça açıklamalı infografik: gerçek ilk fotoğraftan üretilir, galerinin 2. sırasına konur. Zaten varsa tekrar üretilmez.
export async function parcaEkle(urunId: string, zorla = false): Promise<string> {
  const medya = await urunMedyalari(urunId);
  if (!zorla && medya.some(x => /\/parca-[^/]*$/.test(String(x.url || '').split('?')[0]))) return '📐 Infografik zaten var.';
  const gercek = medya.filter(x => x.url && !/\/(hf-|de-|parca-)/.test(x.url));
  if (!gercek.length) return 'Gerçek ürün fotoğrafı bulunamadı.';
  const d: any = await gql(`query($id: ID!) { product(id: $id) { title } }`, { id: urunId });
  const { parcaInfografik } = await import('./ai');
  const url = await parcaInfografik(gercek[0].url, String(d.product?.title || ''), `guzel/${urunId.split('/').pop()}`);
  if (!url) return 'Infografik üretilemedi.';
  await gql(`mutation($p: ProductUpdateInput!, $m: [CreateMediaInput!]) { productUpdate(product: $p, media: $m) { userErrors { message } } }`, { p: { id: urunId }, m: [{ originalSource: url, mediaContentType: 'IMAGE' }] });
  try {
    await new Promise(r => setTimeout(r, 5000));
    const son = await urunMedyalari(urunId); const yeni = son[son.length - 1];
    if (yeni) await gql(`mutation($id: ID!, $moves: [MoveInput!]!) { productReorderMedia(id: $id, moves: $moves) { mediaUserErrors { message } } }`, { id: urunId, moves: [{ id: yeni.id, newPosition: '1' }] });
  } catch { /* sıra opsiyonel */ }
  return '📐 Parça açıklamalı infografik 2. sıraya eklendi.';
}

// Ürün eklenince/güzelleştirilince arka planda: yabancı yazılı görselleri çevir → infografik ekle → kalite kontrolü
export async function gorselleriArkaPlandaDuzelt(urunId: string) {
  const base = (process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '')).replace(/\/$/, '');
  try { await fetch(`${base}/api/gorsel?secret=${encodeURIComponent(process.env.CRON_SECRET || '')}&id=${encodeURIComponent(urunId)}`, { method: 'POST', signal: AbortSignal.timeout(3000) }); } catch { /* arka planda sürer */ }
}
