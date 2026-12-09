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

async function cjGet(yol: string, q: Record<string, string | number>): Promise<any> {
  const url = `${API}/${yol}?${new URLSearchParams(Object.entries(q).map(([k, v]) => [k, String(v)]))}`;
  for (const yenile of [false, true]) {
    const r = await fetch(url, { headers: { 'CJ-Access-Token': await token(yenile) } });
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
  return liste.map(({ p, depo }, i) => {
    const usd = sayi(p.nowPrice ?? p.discountPrice ?? p.sellPrice);
    const id = p.id || p.pid;
    return {
      urun_anahtari: anahtar, kaynak: depo ? `cj-${depo}` : 'cj',
      baslik: String(p.nameEn || p.productNameEn || '').slice(0, 280) + (depo ? ' [CJ Lager DE]' : ' [CJ]') + (p.deliveryCycle ? ` (${p.deliveryCycle} Tage)` : ''),
      fiyat: usd, para: 'USD', fiyat_eur: usd != null ? Math.round(usd * USD_EUR * 100) / 100 : null,
      link: `https://cjdropshipping.com/product/-p-${id}.html`, gorsel: p.bigImage || p.productImage || null,
      satis: null, puan: null, sira: i + 1, benzerlik: null,
    };
  });
}
