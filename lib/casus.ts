// Rakip mağaza casusu: reklamı dönen Shopify mağazalarının /products.json listesini her gün okur.
// Mağazaya YENİ eklenen ürün = yeni test. Reklamı açılmadan önce görmek en erken tren sinyalidir.
import { db, bugunStr, hepsiniCek } from './db';
import { sinirli } from './shopify';
import { kuralDisi } from './score';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';
export const CASUS_MAKS_MAGAZA = 25;

async function urunListesi(alan: string): Promise<any[] | null> {
  try {
    const r = await fetch(`https://${alan}/products.json?limit=250`, {
      headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(9000), redirect: 'follow',
    });
    if (!r.ok) return null;
    const j = await r.json();
    return Array.isArray(j?.products) ? j.products : null;
  } catch { return null; }
}

const temizBaslik = (s: string) => String(s || '').replace(/[\u{1F300}-\u{1FAFF}☀-➿]/gu, '').trim().slice(0, 300);

// İzlenecek mağazalar: elle eklenenler + son günlerde en çok aktif reklamı olan Shopify mağazaları
export async function casusMagazalari(ulke = 'DE'): Promise<{ alan: string; reklam: number }[]> {
  const d = db();
  const rs: any[] = await hepsiniCek((a, b) => d.from('reklamlar').select('alan_adi').eq('ulke', ulke).eq('aktif', true).range(a, b), 6000);
  const say = new Map<string, number>();
  for (const r of rs) if (r.alan_adi) say.set(r.alan_adi, (say.get(r.alan_adi) || 0) + 1);
  const { data: mg } = await d.from('magazalar').select('alan_adi').eq('aktif', true).not('alan_adi', 'is', null);
  for (const m of mg || []) if (m.alan_adi && !say.has(m.alan_adi)) say.set(m.alan_adi, 0);
  const alanlar = [...say.keys()];
  const { data: sh } = await d.from('alan_adlari').select('alan_adi,shopify,buyuk_marka').in('alan_adi', alanlar.length ? alanlar : ['-']);
  const uygun = new Set((sh || []).filter((x: any) => x.shopify === true && !x.buyuk_marka).map((x: any) => x.alan_adi));
  return [...say].filter(([a]) => uygun.has(a)).sort((a, b) => b[1] - a[1]).slice(0, CASUS_MAKS_MAGAZA).map(([alan, reklam]) => ({ alan, reklam }));
}

export async function casusCalistir(ulke = 'DE'): Promise<string> {
  const d = db();
  const bugun = bugunStr();
  const magazalar = await casusMagazalari(ulke);
  const sonuc = await sinirli(magazalar, 6, async m => ({ m, urunler: await urunListesi(m.alan) }));
  let toplam = 0, yeni = 0, okunan = 0;
  for (const { m, urunler } of sonuc) {
    if (!urunler) continue;
    okunan++;
    const idler = urunler.map(u => Number(u.id)).filter(Boolean);
    const { data: eski } = await d.from('magaza_urunleri').select('urun_id').eq('alan_adi', m.alan).in('urun_id', idler.length ? idler : [0]);
    const var_ = new Set((eski || []).map((x: any) => Number(x.urun_id)));
    const satirlar = urunler.map(u => {
      const v = Array.isArray(u.variants) ? u.variants[0] : null;
      const fiyat = v?.price != null ? Number(v.price) : null;
      const eski_fiyat = v?.compare_at_price != null && Number(v.compare_at_price) > 0 ? Number(v.compare_at_price) : null;
      const gorsel = u.images?.[0]?.src || null;
      const baslik = temizBaslik(u.title);
      const satir: any = {
        alan_adi: m.alan, urun_id: Number(u.id), handle: String(u.handle || ''), baslik,
        fiyat, eski_fiyat, gorsel_url: gorsel, urun_tipi: String(u.product_type || '').slice(0, 100),
        olusturma: u.created_at || null, yayin: u.published_at || u.created_at || null,
        kural_disi: kuralDisi(`${baslik} ${u.product_type || ''}`) || null,
        magaza_reklam: m.reklam, son_goruldu: bugun,
      };
      if (!var_.has(Number(u.id))) { satir.ilk_goruldu = bugun; yeni++; }
      return satir;
    }).filter(s => s.urun_id && s.handle);
    toplam += satirlar.length;
    for (let i = 0; i < satirlar.length; i += 200) {
      const { error } = await d.from('magaza_urunleri').upsert(satirlar.slice(i, i + 200), { onConflict: 'alan_adi,urun_id' });
      if (error) throw new Error('magaza_urunleri: ' + error.message);
    }
  }
  return `Casus: ${okunan}/${magazalar.length} mağaza okundu, ${toplam} ürün, ${yeni} ilk kez görüldü`;
}

export type CasusUrun = {
  alan_adi: string; handle: string; baslik: string; fiyat: number | null; eski_fiyat: number | null; gorsel_url: string | null;
  yayin: string | null; gunOnce: number; magaza_reklam: number; reklam: number; kural_disi: string | null; link: string;
};

// Son N günde mağazalara eklenen ürünler + o ürüne reklam açılmış mı
export async function yeniUrunler(gun = 10): Promise<CasusUrun[]> {
  const d = db();
  const sinir = new Date(Date.now() - gun * 86_400_000).toISOString();
  const rs: any[] = await hepsiniCek((a, b) => d.from('magaza_urunleri').select('*').gte('yayin', sinir).order('yayin', { ascending: false }).range(a, b), 3000);
  if (!rs.length) return [];
  // Aynı ürüne açılmış reklamlar
  const alanlar = [...new Set(rs.map(r => r.alan_adi))];
  const rk: any[] = await hepsiniCek((a, b) => d.from('reklamlar').select('alan_adi,handle,kopya_sayisi').in('alan_adi', alanlar).eq('aktif', true).range(a, b), 6000);
  const reklamSay = new Map<string, number>();
  // Meta aynı reklamın kopyalarını tek kayıtta toplar (collationCount): gerçek reklam sayısı = kopyaların toplamı
  for (const r of rk) if (r.handle) { const k = `${r.alan_adi}/${r.handle}`; reklamSay.set(k, (reklamSay.get(k) || 0) + (Number(r.kopya_sayisi) || 1)); }
  return rs.map(r => ({
    alan_adi: r.alan_adi, handle: r.handle, baslik: r.baslik, fiyat: r.fiyat, eski_fiyat: r.eski_fiyat, gorsel_url: r.gorsel_url,
    yayin: r.yayin, gunOnce: r.yayin ? Math.max(0, Math.floor((Date.now() - Date.parse(r.yayin)) / 86_400_000)) : 0,
    magaza_reklam: r.magaza_reklam || 0, reklam: reklamSay.get(`${r.alan_adi}/${r.handle}`) || 0, kural_disi: r.kural_disi,
    link: `https://${r.alan_adi}/products/${r.handle}`,
  }));
}
