// CJdropshipping API 2.0: tedarikçi araması (anahtar kelime) – CJ_API_KEY Vercel'de tanımlıysa devreye girer.
// Belgeler: https://developers.cjdropshipping.com/en/api/api2/api/product.html
import { db } from './db';

const API = 'https://developers.cjdropshipping.com/api2.0/v1';
const USD_EUR = Number(process.env.USD_EUR || 0.92);

export const cjAktif = () => !!process.env.CJ_API_KEY;

// Erişim anahtarı 180 gün geçerli; ayarlar tablosunda saklanır (her çağrıda yeniden giriş yapılmaz)
async function token(yenile = false): Promise<string> {
  const d = db();
  if (!yenile) {
    const { data } = await d.from('ayarlar').select('deger').eq('anahtar', 'cj_token').maybeSingle();
    try { const t = JSON.parse(data?.deger || 'null'); if (t?.token && Date.parse(t.bitis) > Date.now() + 86_400_000) return t.token; } catch { /* yok */ }
  }
  const r = await fetch(`${API}/authentication/getAccessToken`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apiKey: process.env.CJ_API_KEY }),
  });
  const j = await r.json().catch(() => ({}));
  const tk = j?.data?.accessToken;
  if (!tk) throw new Error(`CJ giriş başarısız: ${j?.message || r.status}`);
  const bitis = j?.data?.accessTokenExpiryDate || new Date(Date.now() + 170 * 86_400_000).toISOString();
  await d.from('ayarlar').upsert({ anahtar: 'cj_token', deger: JSON.stringify({ token: tk, bitis }) }, { onConflict: 'anahtar' });
  return tk;
}

const bekle = (ms: number) => new Promise(r => setTimeout(r, ms));
let sonCagri = 0;
// CJ sınırı: saniyede 1 çağrı
async function sira() { const f = Date.now() - sonCagri; if (f < 1100) await bekle(1100 - f); sonCagri = Date.now(); }

async function cjPost(yol: string, govde: any): Promise<any> {
  for (const yenile of [false, true]) {
    const tk = await token(yenile); await sira();
    const r = await fetch(`${API}/${yol}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CJ-Access-Token': tk }, body: JSON.stringify(govde) });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 || j?.code === 1600001) continue;
    if (!j?.result && j?.code !== 200) throw new Error(`CJ API: ${j?.message || r.status}`);
    return j.data;
  }
  throw new Error('CJ API: yetki hatası');
}

async function cjGet(yol: string, q: Record<string, string | number>): Promise<any> {
  const url = `${API}/${yol}?${new URLSearchParams(Object.entries(q).map(([k, v]) => [k, String(v)]))}`;
  for (const yenile of [false, true]) {
    const tk = await token(yenile); await sira();
    const r = await fetch(url, { headers: { 'CJ-Access-Token': tk } });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 || j?.code === 1600001) continue; // anahtar süresi dolduysa bir kez yenile
    if (!j?.result && j?.code !== 200) throw new Error(`CJ API: ${j?.message || r.status}`);
    return j.data;
  }
  throw new Error('CJ API: yetki hatası');
}

const sayi = (v: any): number | null => { const m = /[\d.]+/.exec(String(v ?? '')); return m ? Number(m[0]) : null; };
// listV2 cevabının içindeki ürün dizisini bul (sürüm farklarına dayanıklı)
function urunleriBul(x: any): any[] {
  if (Array.isArray(x)) return x.some(o => o && (o.id || o.pid) && (o.nameEn || o.productNameEn)) ? x : x.flatMap(urunleriBul);
  if (x && typeof x === 'object') return Object.values(x).flatMap(urunleriBul);
  return [];
}

export type CjAday = { urun_anahtari: string; kaynak: string; baslik: string; fiyat: number | null; para: string; fiyat_eur: number | null; link: string; gorsel: string | null; satis: number | null; puan: number | null; sira: number; benzerlik: number | null };

// İngilizce arama kelimesiyle CJ'de ara; önce Almanya deposu, yoksa tüm depolar
export async function cjAra(anahtar: string, kelime: string, adet = 5): Promise<CjAday[]> {
  if (!cjAktif() || !kelime.trim()) return [];
  const ara = async (ulke?: string) => {
    const veri = await cjGet('product/listV2', { keyWord: kelime.slice(0, 100), page: 1, size: 20, ...(ulke ? { countryCode: ulke } : {}) });
    return urunleriBul(veri).slice(0, adet).map((p: any) => ({ p, depo: ulke || '' }));
  };
  type S = { p: any; depo: string };
  let liste: S[] = await ara('DE').catch((): S[] => []);
  if (liste.length < 2) liste = liste.concat(await ara().catch((): S[] => [])).slice(0, adet);
  // İlk 2 sonuç için Almanya'ya kargo ücreti ve süresi (en ucuz yöntem)
  const kargolar = await Promise.all(liste.map(async ({ p, depo }, i) => i < 2 ? cjKargo(String(p.id || p.pid), depo || 'CN').catch(() => null) : null));
  return liste.map(({ p, depo }, i) => {
    const usd = sayi(p.nowPrice ?? p.discountPrice ?? p.sellPrice);
    const id = p.id || p.pid;
    const k = kargolar[i];
    return {
      urun_anahtari: anahtar, kaynak: depo ? `cj-${depo}` : 'cj',
      baslik: String(p.nameEn || p.productNameEn || '').slice(0, 260) + (depo ? ' [CJ Lager DE]' : ' [CJ]')
        + (k ? ` · Versand DE ~${k.eur.toFixed(2)} € (${k.gun || '?'} Tage, ${k.ad})` : p.deliveryCycle ? ` (${p.deliveryCycle} Tage)` : ''),
      fiyat: usd, para: 'USD', fiyat_eur: usd != null ? Math.round(usd * USD_EUR * 100) / 100 : null,
      link: `https://cjdropshipping.com/product/-p-${id}.html`, gorsel: p.bigImage || p.productImage || null,
      satis: null, puan: null, sira: i + 1, benzerlik: null,
    };
  });
}

// Almanya'ya kargo: ürünün ilk varyantı için en ucuz yöntem
export async function cjKargo(pid: string, cikis = 'CN'): Promise<{ eur: number; gun: string; ad: string } | null> {
  const det = await cjGet('product/query', { pid });
  const vid = det?.variants?.[0]?.vid;
  if (!vid) return null;
  const sonuc = await cjPost('logistic/freightCalculate', { startCountryCode: cikis, endCountryCode: 'DE', products: [{ quantity: 1, vid }] });
  const l = (Array.isArray(sonuc) ? sonuc : []).filter((x: any) => sayi(x.logisticPrice) != null)
    .sort((a: any, b: any) => (sayi(a.logisticPrice)! - sayi(b.logisticPrice)!))[0];
  if (!l) return null;
  return { eur: Math.round(sayi(l.logisticPrice)! * USD_EUR * 100) / 100, gun: String(l.logisticAging || ''), ad: String(l.logisticName || '') };
}

// Ayarlar sayfası: bağlantı testi (giriş + örnek arama)
export async function cjTest(): Promise<{ ok: boolean; mesaj: string }> {
  if (!cjAktif()) return { ok: false, mesaj: 'CJ_API_KEY Vercel\'de tanımlı değil (ekledikten sonra Redeploy gerekir).' };
  try {
    await token(true);
    const veri = await cjGet('product/listV2', { keyWord: 'pet hair remover', page: 1, size: 3 });
    const n = urunleriBul(veri).length;
    return { ok: true, mesaj: `✅ CJ bağlı. Örnek aramada ${n} ürün geldi.` };
  } catch (e: any) { return { ok: false, mesaj: `❌ ${String(e?.message || e).slice(0, 200)}` }; }
}

// Elle bulunan CJ ürün linki → ana tedarikçi (Almanya deposu varsa DE'den kargo)
export async function cjLinktenTedarik(anahtar: string, url: string) {
  // CJ linkleri farklı biçimlerde gelir: …-p-<sayı>.html, ?id=<UUID>, uygulamanın paylaşım (kısa) linki ya da sadece SKU
  const kimlikBul = (t: string) => {
    const x = decodeURIComponent(t);
    return (x.match(/-p-([\w-]{6,})\.html/i) || x.match(/[?&](?:id|pid|productId)=([\w-]{6,})/i)
      || x.match(/\b([0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12})\b/i) || x.match(/(\d{12,})/))?.[1];
  };
  const girdi = String(url).trim();
  let pid = kimlikBul(girdi);
  if (!pid && /^https?:/i.test(girdi)) {
    // Kısa/paylaşım linki: yönlendirmeyi takip edip son adreste ara
    try {
      const r = await fetch(girdi, { redirect: 'manual', signal: AbortSignal.timeout(8000) });
      const yer = r.headers.get('location') || '';
      pid = kimlikBul(yer) || kimlikBul(r.url) || kimlikBul(await r.text().catch(() => ''));
    } catch { /* */ }
  }
  const sku = !pid ? girdi.match(/\b(CJ[A-Z0-9]{6,})/i)?.[1] : undefined;
  if (!pid && !sku) throw new Error('Linkte CJ ürün numarası bulunamadı. CJ sayfasındaki SKU\'yu (ör. CJBHNSNS14555) yapıştırmayı dene.');
  const p = await cjGet('product/query', pid ? { pid } : { productSku: sku!.replace(/-.*$/, '') });
  if (!p) throw new Error('CJ bu ürünü döndürmedi.');
  pid = String(p.pid || pid);
  const usd = sayi(p.sellPrice ?? p.variants?.[0]?.variantSellPrice);
  const de = await cjKargo(pid, 'DE').catch(() => null);
  const k = de || await cjKargo(pid, 'CN').catch(() => null);
  const gorsel = String(p.bigImage || p.productImage || '').split(',')[0].replace(/^\[|\]$|"/g, '') || null;
  return {
    urun_anahtari: anahtar, kaynak: de ? 'cj-DE' : 'cj',
    baslik: String(p.productNameEn || '').slice(0, 240) + (de ? ' [CJ Lager DE]' : ' [CJ]')
      + (k ? ` · Versand DE ~${k.eur.toFixed(2)} € (${k.gun || '?'} Tage, ${k.ad})` : '') + ' · elle seçildi',
    fiyat: usd, para: 'USD', fiyat_eur: usd != null ? Math.round(usd * USD_EUR * 100) / 100 : null,
    link: `https://cjdropshipping.com/product/-p-${pid}.html`, gorsel,
    satis: null, puan: null, sira: 0, benzerlik: 1,
  };
}

// CJ ürün sayfası detayı (galeri, özellikler, açıklama) – sayfa üretimi için
export async function cjDetay(link: string): Promise<{ gorseller: string[]; ozellikler: string; aciklama: string; kargo: string } | null> {
  const pid = String(link).match(/-p-([\w-]{6,})\.html/i)?.[1];
  if (!pid || !cjAktif()) return null;
  const p = await cjGet('product/query', { pid });
  if (!p) return null;
  const ham = p.productImageSet ?? p.productImage ?? [];
  let liste: string[] = [];
  try { liste = Array.isArray(ham) ? ham : String(ham).trim().startsWith('[') ? JSON.parse(String(ham)) : String(ham).split(','); } catch { liste = String(ham).split(','); }
  const gorseller = [...new Set(liste.map(x => String(x).trim().replace(/^"|"$/g, '')).filter(x => /^https?:/.test(x)))].slice(0, 8);
  const ozellikler = [
    p.materialNameEn && `Material: ${[].concat(p.materialNameEn).join(', ')}`,
    p.packingNameEn && `Packing: ${[].concat(p.packingNameEn).join(', ')}`,
    p.productWeight && `Weight: ${p.productWeight} g`,
    p.variants?.length && `Variants: ${p.variants.slice(0, 12).map((v: any) => v.variantKey || v.variantNameEn).filter(Boolean).join(' | ')}`,
  ].filter(Boolean).join('; ');
  const aciklama = String(p.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 1500);
  return { gorseller, ozellikler, aciklama, kargo: '' };
}
