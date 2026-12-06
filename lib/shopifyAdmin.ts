// Kendi Shopify mağazana ürün taslağı (DRAFT) gönderme — Admin GraphQL API.
// Kimlik: SHOPIFY_MAGAZA (ornek.myshopify.com) + SHOPIFY_CLIENT_ID/SHOPIFY_CLIENT_SECRET (Dev Dashboard uygulaması,
// client credentials grant, 24 saatlik token) ya da eski usul SHOPIFY_ADMIN_TOKEN (shpat_...).
const SURUM = process.env.SHOPIFY_API_SURUM || '2026-01';
let onbellek: { token: string; bitis: number } | null = null;

export function shopifyEksik(): string | null {
  if (!process.env.SHOPIFY_MAGAZA) return "Vercel'de SHOPIFY_MAGAZA eksik (örnek: magazam.myshopify.com).";
  if (!process.env.SHOPIFY_ADMIN_TOKEN && !(process.env.SHOPIFY_CLIENT_ID && process.env.SHOPIFY_CLIENT_SECRET))
    return "Vercel'de SHOPIFY_CLIENT_ID ve SHOPIFY_CLIENT_SECRET eksik.";
  return null;
}

const magaza = () => String(process.env.SHOPIFY_MAGAZA || '').replace(/^https?:\/\//, '').replace(/\/.*$/, '');

async function token(): Promise<string> {
  if (process.env.SHOPIFY_ADMIN_TOKEN) return process.env.SHOPIFY_ADMIN_TOKEN;
  if (onbellek && onbellek.bitis > Date.now() + 60_000) return onbellek.token;
  const r = await fetch(`https://${magaza()}/admin/oauth/access_token`, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: process.env.SHOPIFY_CLIENT_ID || '', client_secret: process.env.SHOPIFY_CLIENT_SECRET || '' }),
  });
  if (!r.ok) throw new Error(`Shopify token alınamadı (${r.status}): ${(await r.text()).slice(0, 200)}. Uygulama mağazana yüklü mü, kapsamlarda write_products var mı?`);
  const j = await r.json();
  onbellek = { token: j.access_token, bitis: Date.now() + (Number(j.expires_in) || 86_000) * 1000 };
  return j.access_token;
}

async function gql<T = any>(sorgu: string, degiskenler: object): Promise<T> {
  const r = await fetch(`https://${magaza()}/admin/api/${SURUM}/graphql.json`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'X-Shopify-Access-Token': await token() },
    body: JSON.stringify({ query: sorgu, variables: degiskenler }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.errors) throw new Error(`Shopify API: ${JSON.stringify(j.errors || j).slice(0, 300)}`);
  return j.data;
}

export async function taslakOlustur(o: {
  baslik: string; aciklamaHtml: string; fiyat: number; eskiFiyat?: number | null; etiketler: string[]; urunTipi?: string;
  seoBaslik?: string; seoAciklama?: string; gorseller: string[];
}): Promise<{ id: string; adminUrl: string }> {
  const d = await gql(`mutation($product: ProductCreateInput!, $media: [CreateMediaInput!]) {
    productCreate(product: $product, media: $media) {
      product { id handle variants(first: 1) { nodes { id } } }
      userErrors { field message }
    } }`, {
    product: {
      title: o.baslik, descriptionHtml: o.aciklamaHtml, status: 'DRAFT', tags: o.etiketler, productType: o.urunTipi || undefined,
      seo: { title: o.seoBaslik || o.baslik, description: o.seoAciklama || undefined },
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
  const sayi = id.split('/').pop();
  return { id, adminUrl: `https://${magaza()}/admin/products/${sayi}` };
}
