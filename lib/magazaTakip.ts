// 🏪 Başarılı Alman mağazalarını izleme: her gün mağazalara YENİ eklenen ürünler bulunur (Shopify'ın herkese açık products.json'ı).
// Mantık: kazanan mağazalar ürünü kendi test edip para kazanınca kataloğa ekler/öne çıkarır → kanıtlanmış ürünü erken görürüz.
import { db } from './db';

const GUN = 86_400_000;
const VARSAYILAN = ['pfotchenliebe.com'];
type Iz = { urunler: Record<string, string>; son: string };

export async function izlenenMagazalar(): Promise<string[]> {
  const { data } = await db().from('ayarlar').select('deger').eq('anahtar', 'izlenen_magazalar').maybeSingle();
  try { const l = JSON.parse(data?.deger || 'null'); if (Array.isArray(l) && l.length) return l; } catch { /* varsayılan */ }
  return VARSAYILAN;
}

export async function izlenenMagazalarKaydet(metin: string): Promise<string[]> {
  const l = [...new Set(metin.split(/[\s,;]+/).map(s => s.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '')).filter(s => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(s)))].slice(0, 60);
  await db().from('ayarlar').upsert({ anahtar: 'izlenen_magazalar', deger: JSON.stringify(l) }, { onConflict: 'anahtar' });
  return l;
}

async function urunleriOku(domain: string): Promise<any[]> {
  const hepsi: any[] = [];
  for (let s = 1; s <= 4; s++) {
    const r = await fetch(`https://${domain}/products.json?limit=250&page=${s}`, { headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/120 Safari/537.36', Accept: 'application/json' }, signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (!r?.ok) break;
    const j = await r.json().catch(() => null);
    const p = j?.products || [];
    hepsi.push(...p);
    if (p.length < 250) break;
  }
  return hepsi;
}

export async function magazalariTara(): Promise<string> {
  const d = db();
  const liste = await izlenenMagazalar();
  const { podMu, ELE } = await import('./abd');
  const yeniler: { domain: string; p: any }[] = [];
  const notlar: string[] = [];
  for (const domain of liste) {
    const urunler = await urunleriOku(domain).catch(() => []);
    if (!urunler.length) { notlar.push(`${domain}: okunamadı (Shopify değil ya da kapalı)`); continue; }
    const anahtar = `mtakip:${domain}`;
    const { data } = await d.from('ayarlar').select('deger').eq('anahtar', anahtar).maybeSingle();
    let iz: Iz | null = null; try { iz = data?.deger ? JSON.parse(data.deger) : null; } catch { /* ilk */ }
    const ilk = !iz;
    let n = 0;
    for (const p of urunler) {
      const id = String(p.id);
      const yeni = ilk ? Date.now() - Date.parse(p.created_at || p.published_at || 0) < 30 * GUN : !iz!.urunler[id];
      if (yeni && !ELE.test(String(p.title)) && !podMu({ ad: p.title })) { yeniler.push({ domain, p }); n++; }
    }
    const kayit: Iz = { urunler: Object.fromEntries(urunler.map((p: any) => [String(p.id), String(p.created_at || '')])), son: new Date().toISOString() };
    await d.from('ayarlar').upsert({ anahtar, deger: JSON.stringify(kayit) }, { onConflict: 'anahtar' });
    notlar.push(`${domain}: ${urunler.length} ürün, ${n} yeni`);
  }
  if (!yeniler.length) return `Mağaza takibi: yeni ürün yok. (${notlar.join(' · ')})`;
  // Problem süzgeci + kayıt
  const { problemSuz, problemAlanlari } = await import('./problem');
  const suzulen = await problemSuz(yeniler.slice(0, 60), y => String(y.p.title), y => [String(y.p.product_type || ''), String(y.p.body_html || '').replace(/<[^>]+>/g, ' ').slice(0, 300)]);
  const pmap = new Map(suzulen.map(x => [x.aday, x.p]));
  for (const y of yeniler.slice(0, 60)) {
    const p = y.p;
    const pr = pmap.get(y);
    const fiyat = Number(p.variants?.[0]?.price) || null;
    const tukendi = (p.variants || []).length && (p.variants || []).every((v: any) => v.available === false);
    await d.from('urunler').upsert({
      anahtar: `mt:${y.domain}:${p.handle}`.slice(0, 200), ulke: 'DE', ad: String(p.title).slice(0, 140),
      ornek_link: `https://${y.domain}/products/${p.handle}`, gorsel_url: p.images?.[0]?.src || null,
      magazalar: [y.domain], magaza_sayisi: 1, aktif_reklam: 0, son7: 0, ilk_reklam: p.created_at || null,
      puan: 50 + (tukendi ? 20 : 0), puan_detay: { rakip: { domain: y.domain, eklendi: p.created_at, fiyat, tukendi } }, asama: 'rakip',
      not_metni: `🏪 ${y.domain} bu ürünü ${p.created_at ? new Date(p.created_at).toLocaleDateString('de-DE') : 'yakında'} ekledi${fiyat ? ` · ${fiyat} €` : ''}${tukendi ? ' · ⚠️ şu an TÜKENMİŞ (talep işareti)' : ''}.`,
      son_islem: '🏪 Rakip mağazada yeni.', guncellendi: new Date().toISOString(),
      ...(pr ? problemAlanlari(pr) : {}),
    }, { onConflict: 'anahtar' });
  }
  try { const { vayGuncelle } = await import('./vay'); await vayGuncelle(40); } catch { /* opsiyonel */ }
  return `Mağaza takibi: ${yeniler.length} yeni ürün (${suzulen.length} problem çözen). ${notlar.join(' · ')}`;
}

// Radar verisinden izleme önerisi: Meta'da en az 30 gündür reklamı dönen, çöp filtresinden geçen Alman Shopify mağazaları
export type MagazaOneri = { domain: string; urunSayisi: number; reklamliUrun: number; enUzunGun: number; aktif: number; ornek: string };
export async function magazaOnerileri(): Promise<MagazaOneri[]> {
  const d = db();
  const { data: pr } = await d.from('ayarlar').select('anahtar,deger').like('anahtar', 'mprofil:%');
  const profil = new Map<string, any>();
  for (const r of pr || []) { try { profil.set(String(r.anahtar).slice(8), JSON.parse(r.deger)); } catch { /* */ } }
  const izlenen = new Set(await izlenenMagazalar());
  const BUYUK = /amazon|ebay|otto|zalando|temu|shein|aliexpress|lidl|aldi|kaufland|mediamarkt|saturn|ikea|dm\.de|rossmann|tchibo|douglas|apple|google|facebook|instagram|tiktok|youtube/i;
  // Reklam analizlerindeki reklamveren listeleri (alan adı, Shopify mi, en uzun reklam, aktif mi)
  const sinir = new Date(Date.now() - 75 * GUN).toISOString();
  const { data: tr } = await d.from('taramalar').select('ulke,ozet').eq('platform', 'analiz').eq('durum', 'bitti').gte('basladi', sinir).limit(400);
  const ist = new Map<string, MagazaOneri>();
  for (const t of tr || []) {
    if (t.ulke && t.ulke !== 'DE') continue;
    const sonuc = t.ozet?.sonuc;
    const sorgu = String(t.ozet?.sorgu || '');
    for (const rv of (sonuc?.reklamverenler || []) as any[]) {
      const dom = String(rv.alanAdi || '').toLowerCase().replace(/^www\./, '');
      if (!dom || izlenen.has(dom) || BUYUK.test(dom) || rv.shopify === false) continue;
      const p = profil.get(dom);
      if (p?.cop) continue;
      const o = ist.get(dom) || { domain: dom, urunSayisi: p?.urun ?? 0, reklamliUrun: 0, enUzunGun: 0, aktif: 0, ornek: '' };
      o.reklamliUrun++; o.enUzunGun = Math.max(o.enUzunGun, Number(rv.enUzunGun) || 0); o.aktif += rv.durdu ? 0 : Number(rv.aktif) || 0;
      if (!o.ornek && sorgu) o.ornek = sorgu.slice(0, 60);
      ist.set(dom, o);
    }
  }
  return [...ist.values()].filter(o => o.enUzunGun >= 30 && o.aktif > 0 && (!o.urunSayisi || o.urunSayisi <= 400)).sort((a, b) => b.enUzunGun + b.aktif * 2 - (a.enUzunGun + a.aktif * 2)).slice(0, 30);
}

export async function magazaEkle(domainler: string[]): Promise<string[]> {
  const mevcut = await izlenenMagazalar();
  return izlenenMagazalarKaydet([...mevcut, ...domainler].join('\n'));
}
