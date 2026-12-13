// Kendi Shopify mağazana ürün taslağı (DRAFT) gönderme — Admin GraphQL API.
// Kimlik: SHOPIFY_MAGAZA (ornek.myshopify.com) + SHOPIFY_CLIENT_ID/SHOPIFY_CLIENT_SECRET (Dev Dashboard uygulaması,
// client credentials grant, 24 saatlik token) ya da eski usul SHOPIFY_ADMIN_TOKEN (shpat_...).
const SURUM = process.env.SHOPIFY_API_SURUM || '2026-01';
import { db } from './db';
let onbellek: { token: string; bitis: number } | null = null;
export const KAPSAMLAR = 'write_products,read_products,write_publications,read_publications';

export function shopifyEksik(): string | null {
  if (!process.env.SHOPIFY_MAGAZA) return "Vercel'de SHOPIFY_MAGAZA eksik (örnek: magazam.myshopify.com).";
  if (!process.env.SHOPIFY_ADMIN_TOKEN && !(process.env.SHOPIFY_CLIENT_ID && process.env.SHOPIFY_CLIENT_SECRET))
    return "Vercel'de SHOPIFY_CLIENT_ID ve SHOPIFY_CLIENT_SECRET eksik.";
  return null;
}

export const magazaAdresi = () => String(process.env.SHOPIFY_MAGAZA || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^admin\.shopify\.com\/store\//, '').replace(/\/.*$/, '').replace(/^([a-z0-9-]+)$/, '$1.myshopify.com');

async function token(): Promise<string> {
  if (process.env.SHOPIFY_ADMIN_TOKEN) return process.env.SHOPIFY_ADMIN_TOKEN;
  // 1) "Shopify'ı bağla" ile alınmış kalıcı anahtar
  try {
    const { data } = await db().from('ayarlar').select('deger').eq('anahtar', 'shopify_token').maybeSingle();
    if (data?.deger) return data.deger;
  } catch { /* ayarlar tablosu yoksa client credentials'a düş */ }
  // 2) client credentials (uygulama ile mağaza aynı organizasyondaysa)
  if (onbellek && onbellek.bitis > Date.now() + 60_000) return onbellek.token;
  const r = await fetch(`https://${magazaAdresi()}/admin/oauth/access_token`, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: String(process.env.SHOPIFY_CLIENT_ID || '').trim(), client_secret: String(process.env.SHOPIFY_CLIENT_SECRET || '').trim() }),
  });
  if (!r.ok) {
    const ham = await r.text();
    const neden = (ham.match(/<title>([^<]*)<\/title>/)?.[1] || ham).replace(/\s+/g, ' ').slice(0, 120);
    const ipucu = !magazaAdresi().endsWith('.myshopify.com')
      ? `SHOPIFY_MAGAZA "${magazaAdresi()}" bir .myshopify.com adresi değil; Shopify Admin > Einstellungen > Domains'teki xxx.myshopify.com adresini gir.`
      : `Ayarlar sayfasındaki "Shopify'ı bağla" düğmesiyle bağlan (önerilen). Ya da kontrol et: 1) SHOPIFY_MAGAZA = ${magazaAdresi()} doğru mağaza mı, 2) uygulama Dev Dashboard'da bu mağazaya "Installieren" ile yüklü mü, 3) Client ID / Secret boşluksuz kopyalandı mı.`;
    throw new Error(`Shopify token alınamadı (${r.status}, ${neden}). ${ipucu}`);
  }
  const j = await r.json();
  onbellek = { token: j.access_token, bitis: Date.now() + (Number(j.expires_in) || 86_000) * 1000 };
  return j.access_token;
}

export async function gql<T = any>(sorgu: string, degiskenler: object): Promise<T> {
  const r = await fetch(`https://${magazaAdresi()}/admin/api/${SURUM}/graphql.json`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'X-Shopify-Access-Token': await token() },
    body: JSON.stringify({ query: sorgu, variables: degiskenler }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.errors) throw new Error(`Shopify API: ${JSON.stringify(j.errors || j).slice(0, 300)}`);
  return j.data;
}

export async function taslakOlustur(o: {
  baslik: string; aciklamaHtml: string; fiyat: number; eskiFiyat?: number | null; etiketler: string[]; urunTipi?: string;
  seoBaslik?: string; seoAciklama?: string; gorseller: string[]; yayinla?: boolean; koleksiyon?: string | null;
  sayfa?: object | null; mevcutId?: string | null; sablon?: string | null; kategori?: string | null;
  secenekler?: { options: { ad: string; degerler: string[] }[]; varyantlar: { degerler: string[]; fiyat: number }[] } | null;
}): Promise<{ id: string; adminUrl: string; handle: string; uyari: string[] }> {
  const uyari: string[] = [];
  // Temadaki "trend" ürün şablonu bu yapılandırılmış veriyi (vurus.sayfa) bölüm bölüm çizer.
  const metafields = o.sayfa ? [{ namespace: 'vurus', key: 'sayfa', type: 'json', value: JSON.stringify(o.sayfa) }] : [];
  if (o.mevcutId) {
    const u = await gql(`mutation($product: ProductUpdateInput!) { productUpdate(product: $product) { product { id handle } userErrors { field message } } }`, {
      product: { id: o.mevcutId, title: o.baslik, descriptionHtml: o.aciklamaHtml, templateSuffix: 'trend', tags: o.etiketler, metafields,
        seo: { title: o.seoBaslik || o.baslik, description: o.seoAciklama || undefined } },
    });
    if (u.productUpdate.userErrors?.length) throw new Error('Shopify: ' + u.productUpdate.userErrors.map((e: any) => e.message).join('; '));
    // Görselleri yenile: productSet'in files listesi galeriyi tamamen değiştirir (eskiler kalkar, varyantlar dokunulmaz).
    // Not: fileUpdate write_files yetkisi ister; uygulamada yok, o yüzden productSet kullanılıyor.
    if (o.gorseller?.length) {
      try {
        const g = await gql(`mutation($id: ID!, $input: ProductSetInput!) { productSet(identifier: { id: $id }, input: $input, synchronous: true) { userErrors { field message } } }`, {
          id: o.mevcutId, input: { files: o.gorseller.map(src => ({ originalSource: src, contentType: 'IMAGE', alt: o.baslik })) },
        });
        const ge = g.productSet.userErrors;
        if (ge?.length) uyari.push('Görseller güncellenemedi: ' + ge.map((e: any) => e.message).join('; ').slice(0, 150));
      } catch (e: any) { uyari.push('Görsel güncelleme: ' + String(e?.message || e).slice(0, 150)); }
    }
    // Güncellemede de koleksiyona ekle (önceden sadece yeni ürünlerde yapılıyordu)
    if (o.koleksiyon) { try { await koleksiyonaEkle(o.mevcutId, o.koleksiyon); } catch (e: any) { uyari.push('Koleksiyon: ' + String(e?.message || e).slice(0, 120)); } }
    const sayi = o.mevcutId.split('/').pop();
    return { id: o.mevcutId, adminUrl: `https://${magazaAdresi()}/admin/products/${sayi}`, handle: u.productUpdate.product.handle, uyari };
  }
  // Varyantlı ürün: rakibin seçenek yapısı + bizim fiyatımız (pahalı varyantlar aynı oranda daha pahalı)
  const sec = o.secenekler && o.secenekler.options.length && o.secenekler.varyantlar.length > 1 ? o.secenekler : null;
  const minF = sec ? Math.min(...sec.varyantlar.map(v => v.fiyat).filter(f => f > 0)) || 0 : 0;
  const vFiyat = (f: number) => { if (!minF || !f || Math.abs(f / minF - 1) < 0.02) return o.fiyat; return Math.max(1, Math.round(o.fiyat * (f / minF)) - 0.01); };
  const d = await gql(`mutation($product: ProductCreateInput!, $media: [CreateMediaInput!]) {
    productCreate(product: $product, media: $media) {
      product { id handle variants(first: 1) { nodes { id selectedOptions { name value } } } }
      userErrors { field message }
    } }`, {
    product: {
      title: o.baslik, descriptionHtml: o.aciklamaHtml, status: o.yayinla ? 'ACTIVE' : 'DRAFT', templateSuffix: o.sablon === undefined ? 'trend' : o.sablon, ...(o.kategori ? { category: o.kategori } : {}), metafields, tags: o.etiketler, productType: o.urunTipi || undefined,
      seo: { title: o.seoBaslik || o.baslik, description: o.seoAciklama || undefined },
      ...(sec ? { productOptions: sec.options.map(op => ({ name: op.ad, values: op.degerler.map(name => ({ name })) })) } : {}),
    },
    media: o.gorseller.map(src => ({ originalSource: src, mediaContentType: 'IMAGE', alt: o.baslik })),
  });
  const pc = d.productCreate;
  if (pc.userErrors?.length) throw new Error('Shopify: ' + pc.userErrors.map((e: any) => e.message).join('; '));
  const id: string = pc.product.id;
  const varyant = pc.product.variants?.nodes?.[0]?.id;
  if (varyant) {
    const v = await gql(`mutation($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
      productVariantsBulkUpdate(productId: $productId, variants: $variants) { userErrors { field message } } }`, {
      productId: id,
      variants: [{ id: varyant, price: o.fiyat.toFixed(2), compareAtPrice: o.eskiFiyat ? o.eskiFiyat.toFixed(2) : null }],
    });
    const ue = v.productVariantsBulkUpdate?.userErrors;
    if (ue?.length) throw new Error('Fiyat ayarlanamadı: ' + ue.map((e: any) => e.message).join('; '));
  }
  if (sec && varyant) {
    // İlk varyantı Shopify oluşturdu; kalan kombinasyonları ekle
    const ilk = (pc.product.variants.nodes[0].selectedOptions || []).map((x: any) => x.value).join('|');
    const kalan = sec.varyantlar.filter(vr => vr.degerler.join('|') !== ilk);
    const ilkV = sec.varyantlar.find(vr => vr.degerler.join('|') === ilk);
    try {
      if (ilkV) await gql(`mutation($productId: ID!, $variants: [ProductVariantsBulkInput!]!) { productVariantsBulkUpdate(productId: $productId, variants: $variants) { userErrors { message } } }`,
        { productId: id, variants: [{ id: varyant, price: vFiyat(ilkV.fiyat).toFixed(2) }] });
      if (kalan.length) {
        const b = await gql(`mutation($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
          productVariantsBulkCreate(productId: $productId, variants: $variants) { userErrors { field message } } }`, {
          productId: id,
          variants: kalan.map(vr => ({
            optionValues: vr.degerler.map((name, i) => ({ optionName: sec.options[i].ad, name })),
            price: vFiyat(vr.fiyat).toFixed(2), inventoryPolicy: 'CONTINUE', inventoryItem: { tracked: false },
          })),
        });
        const be = b.productVariantsBulkCreate?.userErrors;
        if (be?.length) uyari.push('Varyantlar: ' + be.map((e: any) => e.message).join('; ').slice(0, 200));
      }
    } catch (e: any) { uyari.push('Varyantlar eklenemedi: ' + String(e?.message || e).slice(0, 150)); }
  }
  // Genel mağaza: ürünü kategorisinin koleksiyonuna koy (yoksa oluştur)
  if (o.koleksiyon) {
    try { await koleksiyonaEkle(id, o.koleksiyon); } catch (e: any) { uyari.push('Koleksiyon: ' + String(e?.message || e).slice(0, 120)); }
  }
  // Online mağazada yayınla (write_publications yetkisi gerekir)
  if (o.yayinla) {
    try { await onlineMagazadaYayinla(id); } catch (e: any) { uyari.push('Yayınlama: ' + String(e?.message || e).slice(0, 160)); }
  }
  const sayi = id.split('/').pop();
  return { id, adminUrl: `https://${magazaAdresi()}/admin/products/${sayi}`, handle: pc.product.handle, uyari };
}

export async function koleksiyonaEkle(urunId: string, baslik: string) {
  const ara = await gql(`query($q: String!) { collections(first: 5, query: $q) { nodes { id title } } }`, { q: `title:"${baslik.replace(/"/g, '')}"` });
  let kid: string | undefined = ara.collections.nodes.find((c: any) => c.title.toLowerCase() === baslik.toLowerCase())?.id;
  if (!kid) {
    const c = await gql(`mutation($input: CollectionInput!) { collectionCreate(input: $input) { collection { id } userErrors { message } } }`, { input: { title: baslik } });
    if (c.collectionCreate.userErrors?.length) throw new Error(c.collectionCreate.userErrors[0].message);
    kid = c.collectionCreate.collection.id;
    try { await onlineMagazadaYayinla(kid!); } catch { /* koleksiyon yayınlanamazsa ürün yine eklenir */ }
  }
  const e = await gql(`mutation($id: ID!, $productIds: [ID!]!) { collectionAddProducts(id: $id, productIds: $productIds) { userErrors { message } } }`, { id: kid, productIds: [urunId] });
  if (e.collectionAddProducts.userErrors?.length) throw new Error(e.collectionAddProducts.userErrors[0].message);
}

async function onlineMagazadaYayinla(id: string) {
  // Online Store kanalını kanal handle'ından bul (eski 'name' alanı kaldırıldı)
  const p = await gql(`{ publications(first: 20) { nodes { id catalog { title } } } }`, {});
  // Başlık dile göre değişir (Online Store / Onlineshop / Online-Shop); yanlış kanala yayınlamamak için ilk kanala düşme yok
  const pub = (process.env.SHOPIFY_ONLINE_PUB ? { id: process.env.SHOPIFY_ONLINE_PUB } : null) || p.publications.nodes.find((x: any) => /online[\s-]?(store|shop)|onlineshop/i.test(String(x.catalog?.title || '')));
  if (!pub) throw new Error('Satış kanalı bulunamadı');
  const r = await gql(`mutation($id: ID!, $input: [PublicationInput!]!) { publishablePublish(id: $id, input: $input) { userErrors { message } } }`, { id, input: [{ publicationId: pub.id }] });
  if (r.publishablePublish.userErrors?.length) throw new Error(r.publishablePublish.userErrors[0].message);
  // Doğrula: gerçekten online mağazada mı?
  const k = await gql(`query($id: ID!, $p: ID!) { node(id: $id) { ... on Product { publishedOnPublication(publicationId: $p) } ... on Collection { publishedOnPublication(publicationId: $p) } } }`, { id, p: pub.id }).catch(() => null);
  if (k?.node && k.node.publishedOnPublication === false) throw new Error('Online mağazada yayınlanamadı (kanal yetkisi?)');
}

// Ayarlar sayfası için: hangi mağazaya bağlıyız?
export async function baglantiDurumu(): Promise<{ bagli: boolean; magaza?: string; ad?: string; yontem?: string; hata?: string }> {
  if (!magazaAdresi()) return { bagli: false, hata: 'SHOPIFY_MAGAZA tanımlı değil.' };
  let yontem = 'yok';
  try {
    const { data } = await db().from('ayarlar').select('deger').eq('anahtar', 'shopify_token').maybeSingle();
    if (data?.deger) yontem = '"Shopify\'ı bağla" ile kalıcı anahtar';
  } catch { /* tablo yok */ }
  if (yontem === 'yok' && process.env.SHOPIFY_ADMIN_TOKEN) yontem = 'SHOPIFY_ADMIN_TOKEN';
  if (yontem === 'yok') yontem = 'client credentials';
  try {
    const d = await gql(`{ shop { name myshopifyDomain } }`, {});
    return { bagli: true, magaza: d.shop.myshopifyDomain, ad: d.shop.name, yontem };
  } catch (e: any) {
    return { bagli: false, magaza: magazaAdresi(), yontem, hata: String(e?.message || e).slice(0, 220) };
  }
}

// Ürünün tüm varyantları (Printful eşleştirmesi için): sayısal id + seçenek değerleri
export async function urunVaryantlari(urunId: string): Promise<{ id: string; sayi: string; secenekler: Record<string, string> }[]> {
  const d = await gql(`query($id: ID!) { product(id: $id) { variants(first: 100) { nodes { id selectedOptions { name value } } } } }`, { id: urunId });
  return (d.product?.variants?.nodes || []).map((v: any) => ({
    id: v.id, sayi: String(v.id).split('/').pop(),
    secenekler: Object.fromEntries((v.selectedOptions || []).map((o: any) => [o.name, o.value])),
  }));
}

// Ürün görsellerinin id'leri (galeri sırasıyla) ve varyantlara görsel bağlama
export async function urunMedyalari(urunId: string): Promise<{ id: string; url: string; hazir: boolean }[]> {
  const d = await gql(`query($id: ID!) { product(id: $id) { media(first: 50) { nodes { id status ... on MediaImage { image { url } } } } } }`, { id: urunId });
  return (d.product?.media?.nodes || []).map((m: any) => ({ id: m.id, url: String(m.image?.url || ''), hazir: m.status === 'READY' }));
}
export async function varyantGorselleri(urunId: string, atamalar: { id: string; mediaId: string }[]): Promise<string[]> {
  if (!atamalar.length) return [];
  const r = await gql(`mutation($productId: ID!, $variants: [ProductVariantsBulkInput!]!) { productVariantsBulkUpdate(productId: $productId, variants: $variants) { userErrors { message } } }`,
    { productId: urunId, variants: atamalar.map(a => ({ id: a.id, mediaId: a.mediaId })) });
  return (r.productVariantsBulkUpdate?.userErrors || []).map((e: any) => e.message);
}

export async function varyantFiyatlari(urunId: string, liste: { id: string; fiyat: number }[]): Promise<void> {
  if (!liste.length) return;
  const r = await gql(`mutation($productId: ID!, $variants: [ProductVariantsBulkInput!]!) { productVariantsBulkUpdate(productId: $productId, variants: $variants) { userErrors { message } } }`,
    { productId: urunId, variants: liste.map(x => ({ id: x.id, price: x.fiyat.toFixed(2) })) });
  const h = r.productVariantsBulkUpdate?.userErrors || [];
  if (h.length) throw new Error(h[0].message);
}

// 🛍 Mağazadaki ürünler (Ürünlerim sayfası)
export type MagazaUrunu = { id: string; sayi: string; baslik: string; durum: string; vitrinde: boolean; handle: string; gorsel: string | null; fiyat: string | null; guncelleme: string; adminUrl: string; onlineUrl: string | null };
export async function magazaUrunleri(): Promise<MagazaUrunu[]> {
  const out: MagazaUrunu[] = [];
  let after: string | null = null;
  for (let s = 0; s < 5; s++) {
    const d: any = await gql(`query($after:String){ products(first:100, after:$after, sortKey:UPDATED_AT, reverse:true){ nodes{ id title status handle updatedAt onlineStoreUrl onlineStorePreviewUrl featuredMedia{ preview{ image{ url } } } priceRangeV2{ minVariantPrice{ amount } } } pageInfo{ hasNextPage endCursor } } }`, { after });
    for (const p of d.products.nodes) {
      const sayi = String(p.id).split('/').pop()!;
      out.push({ id: p.id, sayi, baslik: p.title, durum: p.status, vitrinde: !!p.onlineStoreUrl, handle: p.handle, gorsel: p.featuredMedia?.preview?.image?.url || null,
        fiyat: p.priceRangeV2?.minVariantPrice?.amount || null, guncelleme: p.updatedAt,
        adminUrl: `https://${magazaAdresi()}/admin/products/${sayi}`, onlineUrl: p.onlineStorePreviewUrl || null });
    }
    if (!d.products.pageInfo.hasNextPage) break;
    after = d.products.pageInfo.endCursor;
  }
  return out;
}

export async function urunDurumDegistir(id: string, durum: 'ACTIVE' | 'DRAFT'): Promise<void> {
  const d: any = await gql(`mutation($p:ProductUpdateInput!){ productUpdate(product:$p){ userErrors{ message } } }`, { p: { id, status: durum } });
  const e = d.productUpdate.userErrors; if (e?.length) throw new Error(e.map((x: any) => x.message).join('; '));
  // "Aktif" tek başına yetmez: ürün Online Store satış kanalında da yayınlanmalı, yoksa müşteri göremez
  if (durum === 'ACTIVE') await onlineMagazadaYayinla(id);
}

export async function urunSil(id: string): Promise<void> {
  const d: any = await gql(`mutation($i:ProductDeleteInput!){ productDelete(input:$i){ deletedProductId userErrors{ message } } }`, { i: { id } });
  const e = d.productDelete.userErrors; if (e?.length) throw new Error(e.map((x: any) => x.message).join('; '));
}

// Sayfa verisindeki (vurus.sayfa) özellikleri günceller; diğer alanlar korunur
export async function sayfaAlanlariGuncelle(urunId: string, alanlar: Record<string, any>): Promise<void> {
  const d: any = await gql(`query($id: ID!) { product(id: $id) { metafield(namespace: "vurus", key: "sayfa") { value } } }`, { id: urunId });
  let s: any = {}; try { s = JSON.parse(d.product?.metafield?.value || '{}'); } catch { /* boş */ }
  Object.assign(s, alanlar);
  const u: any = await gql(`mutation($p: ProductUpdateInput!) { productUpdate(product: $p) { userErrors { message } } }`,
    { p: { id: urunId, metafields: [{ namespace: 'vurus', key: 'sayfa', type: 'json', value: JSON.stringify(s) }] } });
  const e = u.productUpdate.userErrors; if (e?.length) throw new Error(e.map((x: any) => x.message).join('; '));
}

export async function sayfaVerisiGuncelle(urunId: string, ozellikler: any[]): Promise<void> {
  const d: any = await gql(`query($id: ID!) { product(id: $id) { metafield(namespace: "vurus", key: "sayfa") { value } } }`, { id: urunId });
  let s: any = {}; try { s = JSON.parse(d.product?.metafield?.value || '{}'); } catch { /* boş */ }
  s.ozellikler = ozellikler;
  const u: any = await gql(`mutation($p: ProductUpdateInput!) { productUpdate(product: $p) { userErrors { message } } }`,
    { p: { id: urunId, metafields: [{ namespace: 'vurus', key: 'sayfa', type: 'json', value: JSON.stringify(s) }] } });
  const e = u.productUpdate.userErrors; if (e?.length) throw new Error(e.map((x: any) => x.message).join('; '));
}

// Yeni (mankenli) görselleri ürüne ekler ve galerinin en başına taşır: düz mockup'lar arkada kalır
export async function podSahneEkle(urunId: string, urls: string[], alt: string): Promise<void> {
  const once = new Set((await urunMedyalari(urunId)).map(m => m.id));
  const g: any = await gql(`mutation($p: ProductUpdateInput!, $m: [CreateMediaInput!]) { productUpdate(product: $p, media: $m) { userErrors { message } } }`,
    { p: { id: urunId }, m: urls.map(src => ({ originalSource: src, mediaContentType: 'IMAGE', alt })) });
  const e = g.productUpdate.userErrors; if (e?.length) throw new Error(e.map((x: any) => x.message).join('; '));
  const yeni = (await urunMedyalari(urunId)).filter(m => !once.has(m.id));
  if (yeni.length) await gql(`mutation($id: ID!, $moves: [MoveInput!]!) { productReorderMedia(id: $id, moves: $moves) { mediaUserErrors { message } } }`,
    { id: urunId, moves: yeni.map((m, i) => ({ id: m.id, newPosition: String(i) })) }).catch(() => null);
}

// Kalite kontrolü için ürünün mağazadaki durumu
export async function urunDurumu(id: string): Promise<{ baslik: string; durum: string; vitrinde: boolean; koleksiyon: number; fiyat: number; medya: { id: string; url: string }[]; sayfa: any }> {
  const d: any = await gql(`query($id: ID!) { product(id: $id) { title status onlineStoreUrl collections(first: 5) { nodes { id } } priceRangeV2 { minVariantPrice { amount } } media(first: 30) { nodes { id ... on MediaImage { image { url } } } } metafield(namespace: "vurus", key: "sayfa") { value } } }`, { id });
  const p = d.product;
  let sayfa: any = null; try { sayfa = JSON.parse(p.metafield?.value || 'null'); } catch { /* yok */ }
  return {
    baslik: p.title, durum: p.status, vitrinde: !!p.onlineStoreUrl, koleksiyon: p.collections.nodes.length,
    fiyat: Number(p.priceRangeV2?.minVariantPrice?.amount || 0),
    medya: p.media.nodes.filter((m: any) => m.image?.url).map((m: any) => ({ id: m.id, url: m.image.url })), sayfa,
  };
}

// Galeriyi verilen medya listesine indirger (sıra korunur)
export async function galeriyiAyarla(urunId: string, medyaIdleri: string[]): Promise<void> {
  const g: any = await gql(`mutation($id: ID!, $input: ProductSetInput!) { productSet(identifier: { id: $id }, input: $input, synchronous: true) { userErrors { message } } }`,
    { id: urunId, input: { files: medyaIdleri.map(i => ({ id: i })) } });
  const e = g.productSet.userErrors; if (e?.length) throw new Error(e.map((x: any) => x.message).join('; '));
}
