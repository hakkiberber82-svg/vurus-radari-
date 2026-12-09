// Printful API (PRINTFUL_TOKEN, tek mağaza: Trendvo). Shopify mağazası olduğu için ürünler Shopify'da oluşturulur,
// Printful senkronu ürünü görür, biz de varyantlara katalog ürünü + baskı dosyasını bağlarız (Ecommerce Platform Sync API).
const API = 'https://api.printful.com';

export const printfulAktif = () => !!process.env.PRINTFUL_TOKEN;

export async function pf(yol: string, init: RequestInit = {}): Promise<any> {
  const r = await fetch(`${API}${yol}`, {
    ...init,
    headers: { Authorization: `Bearer ${process.env.PRINTFUL_TOKEN}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || (j?.code && j.code >= 400)) throw new Error(`Printful ${r.status}: ${j?.error?.message || j?.result || r.statusText}`);
  return j.result;
}

export async function printfulTest(): Promise<{ ok: boolean; mesaj: string }> {
  if (!printfulAktif()) return { ok: false, mesaj: "PRINTFUL_TOKEN Vercel'de tanımlı değil (ekledikten sonra Redeploy gerekir)." };
  try {
    // Tek mağaza token'ında /store için ayrı izin gerekir; senkron ürün listesi yeterli kanıt
    const urunler = await pf('/sync/products?limit=100');
    return { ok: true, mesaj: `✅ Printful bağlı (Trendvo). Senkron çalışıyor, ${Array.isArray(urunler) ? urunler.length : 0} POD ürünü görünüyor.` };
  } catch (e: any) { return { ok: false, mesaj: `❌ ${String(e?.message || e).slice(0, 200)}` }; }
}
