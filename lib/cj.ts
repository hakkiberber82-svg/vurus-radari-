// CJdropshipping API 2.0: tedarikçi araması (anahtar kelime) – CJ_API_KEY Vercel'de tanımlıysa devreye girer.
// Belgeler: https://developers.cjdropshipping.com/en/api/api2/api/product.html
import { db } from './db';

const API = 'https://developers.cjdropshipping.com/api2.0/v1';
export const USD_EUR = Number(process.env.USD_EUR || 0.92);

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
    if (!j?.result && j?.success !== true && j?.code !== 200) throw new Error(`CJ API (${yol}): ${j?.message || ""} [kod ${j?.code ?? "?"}] ${JSON.stringify(j).slice(0, 160)}`);
    return j.data;
  }
  throw new Error('CJ API: yetki hatası');
}

export async function cjGet(yol: string, q: Record<string, string | number>): Promise<any> {
  const url = `${API}/${yol}?${new URLSearchParams(Object.entries(q).map(([k, v]) => [k, String(v)]))}`;
  for (const yenile of [false, true]) {
    const tk = await token(yenile); await sira();
    const r = await fetch(url, { headers: { 'CJ-Access-Token': tk } });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 || j?.code === 1600001) continue; // anahtar süresi dolduysa bir kez yenile
    if (!j?.result && j?.success !== true && j?.code !== 200) throw new Error(`CJ API (${yol}): ${j?.message || ""} [kod ${j?.code ?? "?"}] ${JSON.stringify(j).slice(0, 160)}`);
    return j.data;
  }
  throw new Error('CJ API: yetki hatası');
}

const sayi = (v: any): number | null => { const m = /[\d.]+/.exec(String(v ?? '')); return m ? Number(m[0]) : null; };
// listV2 cevabının içindeki ürün dizisini bul (sürüm farklarına dayanıklı)
export const RENK: Record<string, string> = { black: 'Schwarz', white: 'Weiß', grey: 'Grau', gray: 'Grau', 'light gray': 'Hellgrau', 'light grey': 'Hellgrau', 'dark gray': 'Dunkelgrau', 'dark grey': 'Dunkelgrau', red: 'Rot', blue: 'Blau', 'sky blue': 'Himmelblau', 'light blue': 'Hellblau', 'dark blue': 'Dunkelblau', navy: 'Marineblau', 'navy blue': 'Marineblau', green: 'Grün', 'dark green': 'Dunkelgrün', 'light green': 'Hellgrün', yellow: 'Gelb', orange: 'Orange', pink: 'Rosa', 'light pink': 'Hellrosa', purple: 'Lila', violet: 'Violett', brown: 'Braun', beige: 'Beige', khaki: 'Khaki', gold: 'Gold', silver: 'Silber', transparent: 'Transparent', 'rose red': 'Rosenrot', 'wine red': 'Weinrot', coffee: 'Kaffeebraun', apricot: 'Apricot' };
// Kargo toplamı: gümrük/vergi ücretleri dahil (yalnız logisticPrice'a bakınca "Ordinary E" gibi gümrüğü ayrıca alınan yöntemler ucuz görünüyordu)
export const kargoToplam = (x: any): number | null => {
  const n = (v: any) => { const k = Number(v); return isFinite(k) ? k : 0; };
  if (x?.totalPostageFee != null && isFinite(Number(x.totalPostageFee))) return Number(x.totalPostageFee);
  if (x?.logisticPrice == null || !isFinite(Number(x.logisticPrice))) return null;
  return n(x.logisticPrice) + n(x.taxesFee) + n(x.clearanceOperationFee) + n(x.customsFee) + n(x.dutyFee);
};
export const renkDe = (x: string) => RENK[String(x).toLowerCase().trim()] || x;

export function urunleriBul(x: any): any[] {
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


// Ürünün Almanya deposunda gerçekten stoğu var mı? (freightCalculate DE çıkışlı sonucu stok olmasa da döndürüyor → pahalı "DE-DHL Paket" seçiliyordu)
export async function cjDeStok(vid: string): Promise<boolean> {
  try {
    const r = await cjGet('product/stock/queryByVid', { vid });
    const l = Array.isArray(r) ? r : r?.list || [];
    return l.some((x: any) => /^DE$/i.test(String(x.countryCode || '')) && Number(x.totalInventoryNum ?? x.storageNum ?? x.inventoryNum ?? 0) > 0);
  } catch { return false; }
}

// Almanya'ya kargo: ürünün ilk varyantı için en ucuz yöntem
export async function cjKargo(pid: string, cikis = 'CN'): Promise<{ eur: number; gun: string; ad: string } | null> {
  const det = await cjGet('product/query', { pid });
  const vid = det?.variants?.[0]?.vid;
  if (!vid) return null;
  if (cikis === 'DE' && !(await cjDeStok(String(vid)))) return null;
  const sonuc = await cjPost('logistic/freightCalculate', { startCountryCode: cikis, endCountryCode: 'DE', products: [{ quantity: 1, vid }] });
  const l = (Array.isArray(sonuc) ? sonuc : []).filter((x: any) => kargoToplam(x) != null && (cikis === 'DE' || !/^DE[-\s]/i.test(String(x.logisticName || ''))))
    .sort((a: any, b: any) => kargoToplam(a)! - kargoToplam(b)!)[0];
  if (!l) return null;
  return { eur: Math.round(kargoToplam(l)! * USD_EUR * 100) / 100, gun: String(l.logisticAging || ''), ad: String(l.logisticName || '') };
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

// ── Mağaza bağlantısı: Shopify ürününü CJ ürününe bağla (siparişler otomatik CJ'ye düşsün) ──
const pidBul = (link: string) => String(link).match(/-p-([\w-]{6,})\.html/i)?.[1] || null;

// CJ varyantlarından Shopify seçenekleri (ör. productKeyEn "Color-Size", variantKey "Black-L")
export async function cjSecenekler(link: string, fiyat: number) {
  const pid = pidBul(link);
  if (!pid || !cjAktif()) return null;
  const p = await cjGet('product/query', { pid });
  const vs = (p?.variants || []).filter((v: any) => v?.vid);
  if (vs.length < 2) return null;
  const adlar = String(p.productKeyEn || '').split('-').map((x: string) => x.trim()).filter(Boolean);
  const parcala = (v: any) => String(v.variantKey || v.variantNameEn || '').split('-').map((x: string) => x.trim()).filter(Boolean);
  const n = Math.max(1, Math.min(3, adlar.length || parcala(vs[0]).length || 1));
  const DE: Record<string, string> = { color: 'Farbe', colour: 'Farbe', size: 'Größe', style: 'Stil', type: 'Typ', specification: 'Ausführung', specifications: 'Ausführung', model: 'Modell' };
  const secAd = Array.from({ length: n }, (_, i) => DE[String(adlar[i] || '').toLowerCase()] || adlar[i] || (n === 1 ? 'Variante' : `Option ${i + 1}`));
  const satir = vs.map((v: any) => { const p2 = parcala(v); const deg = p2.length > n ? [...p2.slice(0, n - 1), p2.slice(n - 1).join('-')] : p2; return deg.length === n ? deg : null; }).filter(Boolean) as string[][];
  if (satir.length < 2) return null;
  // Renk adları Almanca (RENK, dosya başında) (müşteri "Light Pink" yerine "Hellrosa" görür); renk içeren seçeneğin adı "Farbe" olur
  const satirDe = satir.map(r => r.map(x => RENK[x.toLowerCase().trim()] || x));
  secAd.forEach((ad, i) => { if (satir.some(r => RENK[String(r[i]).toLowerCase().trim()])) secAd[i] = 'Farbe'; });
  satir.splice(0, satir.length, ...satirDe);
  return {
    options: secAd.map((ad, i) => ({ ad, degerler: [...new Set(satir.map(r => r[i]))] })),
    varyantlar: [...new Map(satir.map(r => [r.join('|'), { degerler: r, fiyat }])).values()].slice(0, 100),
  };
}

export async function cjBagla(shopifyUrunId: string, tedarikLink: string): Promise<string> {
  if (!cjAktif()) return 'CJ_API_KEY yok';
  const pid = pidBul(tedarikLink);
  if (!pid) return 'Tedarikçi CJ ürünü değil; bağlanmadı.';
  const urunNo = String(shopifyUrunId).split('/').pop()!;
  // 1) CJ'ye bağlı Shopify mağazası
  const magazalar = await cjGet('shop/getShops', {});
  const liste = Array.isArray(magazalar) ? magazalar : magazalar?.list || [];
  const shop = liste.find((m: any) => /shopify/i.test(String(m.type || m.platform || '')) && /0hea6c|trendvo/i.test(`${m.name} ${m.shopName || ''} ${m.url || ''} ${m.domain || ''}`))
    || liste.find((m: any) => /shopify/i.test(String(m.type || m.platform || '')));
  if (!shop?.id) return 'CJ\'de bağlı Shopify mağazası bulunamadı.';
  // 2) Yeni Shopify ürününü CJ'ye çek (CJ'nin ürünü tanıması için)
  try {
    await cjPost('shop/product/pull', { shopId: shop.id, productId: urunNo });
    for (let t = 0; t < 8; t++) { await bekle(4000); const pr = await cjGet('shop/product/pullProgress', { shopId: shop.id }).catch(() => null); if (!pr || /done|finish|success|complete/i.test(String(pr.status))) break; }
  } catch { /* çekme başarısızsa yine de bağlamayı dene */ }
  // 3) Varyant eşleştirme: Shopify seçenek değerleri ↔ CJ variantKey parçaları
  const { urunVaryantlari } = await import('./shopifyAdmin');
  const sv = await urunVaryantlari(shopifyUrunId);
  const p = await cjGet('product/query', { pid });
  const cv = (p?.variants || []).filter((v: any) => v?.vid);
  if (!cv.length) return 'CJ ürününde varyant bulunamadı.';
  const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9äöüß]+/g, ' ').trim();
  const varyantList = sv.map(v => {
    const deger = Object.values(v.secenekler).filter(x => !/default title/i.test(x)).map(norm);
    const enIyi = cv.map((c: any) => {
      const ham = String(c.variantKey || c.variantNameEn || '').split('-');
      const parca = [...ham.map(norm), ...ham.map(x => norm(renkDe(x)))];
      return { c, skor: deger.filter(d => parca.includes(d)).length - (deger.length && !deger.some(d => parca.includes(d)) ? 1 : 0) };
    }).sort((a: any, b: any) => b.skor - a.skor)[0];
    return { cjVariantId: String((deger.length ? enIyi.c : cv[0]).vid), platformVariantId: v.sayi, tam: !deger.length || enIyi.skor >= deger.length };
  });
  // 4) Lojistik: Almanya'ya en ucuz yöntem (DE deposu varsa oradan)
  let cikis = 'CN', yontem = 'CJPacket Ordinary';
  const deVar = await cjDeStok(varyantList[0].cjVariantId);
  let ornekAlanlar = '';
  for (const c of deVar ? ['DE', 'CN'] : ['CN']) {
    try {
      const f = await cjPost('logistic/freightCalculate', { startCountryCode: c, endCountryCode: 'DE', products: [{ quantity: 1, vid: varyantList[0].cjVariantId }] });
      // Çin çıkışında "DE-…" (Almanya deposu) yöntemleri ve fiyatsız satırlar elenir; en ucuz geçerli yöntem seçilir
      const l = (Array.isArray(f) ? f : []).filter((x: any) => kargoToplam(x) != null && (c === 'DE' || !/^DE[-\s]/i.test(String(x.logisticName || ''))))
        .sort((a: any, b: any) => kargoToplam(a)! - kargoToplam(b)!)[0];
      if (l?.logisticName) { cikis = c; yontem = `${String(l.logisticName)} ~${kargoToplam(l)!.toFixed(2)} $`; ornekAlanlar = Object.keys(l).join(','); break; }
    } catch { /* sonraki */ }
  }
  await cjPost('product/conn/connection', {
    shopId: shop.id, defaultArea: 1, logistics: yontem.replace(/ ~[\d.]+ \$$/, ''), cjProductId: pid, platformProductId: urunNo,
    sourceCountryCode: cikis, sourceCountry: cikis === 'DE' ? 'Germany' : 'China', targetCountryCode: 'DE', targetCountry: 'Germany',
    variantList: varyantList.map(({ cjVariantId, platformVariantId }) => ({ cjVariantId, platformVariantId })),
  });
  const eksik = varyantList.filter(v => !v.tam).length;
  return `🔗 CJ'ye bağlandı (${varyantList.length} varyant, ${cikis === 'DE' ? 'Almanya deposu' : 'Çin'} · ${yontem})${eksik ? ` – ${eksik} varyant tahmini eşleşti, CJ'de kontrol et` : ''}.`;
}
