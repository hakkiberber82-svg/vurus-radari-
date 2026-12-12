// 🏪 Başarılı Alman mağazalarını izleme: her gün mağazalara YENİ eklenen ürünler bulunur (Shopify'ın herkese açık products.json'ı).
// Mantık: kazanan mağazalar ürünü kendi test edip para kazanınca kataloğa ekler/öne çıkarır → kanıtlanmış ürünü erken görürüz.
import { db } from './db';

const GUN = 86_400_000;
const VARSAYILAN = ['pfotchenliebe.com'];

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

// Satış takibi (Shophunter mantığı): Shopify'da bir ürün satılınca stok değişir ve products.json'daki updated_at güncellenir.
// Her gün karşılaştırıp "son 7 günün kaç gününde hareket vardı" sayılır. Mağaza aynı gün ürünlerin çoğunu
// topluca düzenlediyse (fiyat/etiket güncellemesi) o gün sayılmaz.
type Kayit = { c: string; u: string; g: string[] };
type Iz2 = { urunler: Record<string, Kayit | string>; son: string; gunler?: string[] };
const OTOMATIK_HEDEF = 25;

async function listeyiDoldur(): Promise<string> {
  const mevcut = await izlenenMagazalar();
  if (mevcut.length >= OTOMATIK_HEDEF) return '';
  const oneriler = await magazaOnerileri().catch(() => []);
  const ekle = oneriler.slice(0, OTOMATIK_HEDEF - mevcut.length).map(o => o.domain);
  if (!ekle.length) return '';
  await magazaEkle(ekle);
  return `➕ ${ekle.length} yeni mağaza izlemeye alındı. `;
}

async function magazaIsle(domain: string, bugun: string, podMu: (u: any) => boolean, ELE: RegExp) {
  const d = db();
  const urunler = await urunleriOku(domain).catch(() => []);
  if (!urunler.length) return { domain, not: `${domain}: okunamadı`, yeniler: [] as any[], satanlar: [] as any[] };
  const anahtar = `mtakip:${domain}`;
  const { data } = await d.from('ayarlar').select('deger').eq('anahtar', anahtar).maybeSingle();
  let iz: Iz2 | null = null; try { iz = data?.deger ? JSON.parse(data.deger) : null; } catch { /* ilk */ }
  const ilk = !iz;
  const eski = (id: string): Kayit | null => { const k = iz?.urunler[id]; return !k ? null : typeof k === 'string' ? { c: k, u: '', g: [] } : k; };
  const degisen = urunler.filter((p: any) => { const e = eski(String(p.id)); return e?.u && p.updated_at && p.updated_at !== e.u; });
  const toplu = degisen.length > Math.max(10, urunler.length * 0.4);
  const gunler = [...new Set([...(iz?.gunler || []), bugun])].slice(-14);
  const sinir7 = new Date(Date.now() - 7 * GUN).toISOString().slice(0, 10);
  const uygun = (p: any) => !ELE.test(String(p.title)) && !podMu({ ad: p.title });
  const yeniAday: any[] = []; const satanlar: any[] = [];
  const kayit: Iz2 = { urunler: {}, son: new Date().toISOString(), gunler };
  for (const p of urunler) {
    const id = String(p.id); const e = eski(id);
    let g = e?.g || [];
    if (!toplu && e?.u && p.updated_at && p.updated_at !== e.u && !g.includes(bugun)) g = [...g, bugun];
    g = g.filter(x => x >= new Date(Date.now() - 14 * GUN).toISOString().slice(0, 10));
    kayit.urunler[id] = { c: String(p.created_at || ''), u: String(p.updated_at || ''), g };
    const satis7 = g.filter(x => x >= sinir7).length;
    const yeni = ilk ? Date.now() - Date.parse(p.created_at || p.published_at || 0) < 30 * GUN : !e;
    if (!uygun(p)) continue;
    if (yeni) yeniAday.push({ domain, p, satis7 });
    else if (gunler.length >= 4 && satis7 >= 3) satanlar.push({ domain, p, satis7 });
  }
  await d.from('ayarlar').upsert({ anahtar, deger: JSON.stringify(kayit) }, { onConflict: 'anahtar' });
  // İlk okumada mağaza başına en yeni 5 ürün (yeni eklenen 25 mağaza radarı boğmasın)
  const yeniler = ilk ? yeniAday.sort((a, b) => Date.parse(b.p.created_at || 0) - Date.parse(a.p.created_at || 0)).slice(0, 5) : yeniAday;
  satanlar.sort((a, b) => b.satis7 - a.satis7);
  return { domain, not: `${domain}: ${urunler.length} ürün, ${yeniler.length} yeni, ${satanlar.length} satan${toplu ? ' (toplu düzenleme günü, satış sayılmadı)' : ''}`, yeniler, satanlar: satanlar.slice(0, 10) };
}

export async function magazalariTara(): Promise<string> {
  const d = db();
  const ek = await listeyiDoldur().catch(() => '');
  const liste = await izlenenMagazalar();
  const { podMu, ELE } = await import('./abd');
  const bugun = new Date().toISOString().slice(0, 10);
  const sonuclar: Awaited<ReturnType<typeof magazaIsle>>[] = [];
  for (let i = 0; i < liste.length; i += 5) {
    sonuclar.push(...await Promise.all(liste.slice(i, i + 5).map(m => magazaIsle(m, bugun, podMu, ELE).catch(() => ({ domain: m, not: `${m}: hata`, yeniler: [], satanlar: [] })))));
  }
  const notlar = sonuclar.map(x => x.not);
  const adaylar = [...sonuclar.flatMap(x => x.satanlar), ...sonuclar.flatMap(x => x.yeniler)].slice(0, 80);
  if (!adaylar.length) return `${ek}Mağaza takibi: yeni ya da satan ürün yok. (${notlar.join(' · ')})`;
  const anahtarOf = (y: any) => `mt:${y.domain}:${y.p.handle}`.slice(0, 200);
  const { data: varolan } = await d.from('urunler').select('anahtar,puan_detay,problem_puan,asama').in('anahtar', adaylar.map(anahtarOf));
  const vmap = new Map<string, any>((varolan || []).map((r: any) => [r.anahtar, r]));
  // Problem süzgeci sadece daha önce analiz edilmemiş ürünler için
  const { problemSuz, problemAlanlari } = await import('./problem');
  let analizsiz = adaylar.filter(y => vmap.get(anahtarOf(y))?.problem_puan == null);
  // Doymuş klasikler (WLAN repeater, tüy rulosu…) puanlanmadan elenir
  try {
    const { doymuslariBul } = await import('./yenilik');
    const doy = await doymuslariBul(analizsiz.map(y => String(y.p.title)));
    analizsiz = analizsiz.filter((_, i) => !doy.has(i));
  } catch { /* süzgeç opsiyonel */ }
  const suzulen = await problemSuz(analizsiz.slice(0, 60), y => String(y.p.title), y => [String(y.p.product_type || ''), String(y.p.body_html || '').replace(/<[^>]+>/g, ' ').slice(0, 300)]);
  const pmap = new Map(suzulen.map(x => [x.aday, x.p]));
  let satanSay = 0;
  for (const y of adaylar) {
    const p = y.p; const ak = anahtarOf(y); const v: any = vmap.get(ak);
    const pr = pmap.get(y);
    if (!v && !pr) continue; // analiz edildi ama problem çözmüyor → radara girmez
    const fiyat = Number(p.variants?.[0]?.price) || null;
    const tukendi = (p.variants || []).length && (p.variants || []).every((x: any) => x.available === false);
    if (y.satis7 >= 3) satanSay++;
    const rakip = { domain: y.domain, eklendi: p.created_at, fiyat, tukendi, satis7: y.satis7 };
    await d.from('urunler').upsert({
      anahtar: ak, ulke: 'DE', ad: String(p.title).slice(0, 140),
      ornek_link: `https://${y.domain}/products/${p.handle}`, gorsel_url: p.images?.[0]?.src || null,
      magazalar: [y.domain], magaza_sayisi: 1, aktif_reklam: 0, son7: 0, ilk_reklam: p.created_at || null,
      puan: 50 + (tukendi ? 10 : 0) + Math.min(30, y.satis7 * 5), puan_detay: { ...(v?.puan_detay || {}), rakip }, asama: v?.asama || 'rakip',
      not_metni: `🏪 ${y.domain}${y.satis7 >= 3 ? ` · 🛒 son 7 günün ${y.satis7} gününde satış hareketi` : ` bu ürünü ${p.created_at ? new Date(p.created_at).toLocaleDateString('de-DE') : 'yakında'} ekledi`}${fiyat ? ` · ${fiyat} €` : ''}${tukendi ? ' · ⚠️ TÜKENMİŞ' : ''}.`,
      son_islem: y.satis7 >= 3 ? '🛒 Rakip mağazada satıyor.' : '🏪 Rakip mağazada yeni.', guncellendi: new Date().toISOString(),
      ...(pr ? problemAlanlari(pr) : {}),
    }, { onConflict: 'anahtar' });
  }
  try { const { vayGuncelle } = await import('./vay'); await vayGuncelle(40); } catch { /* opsiyonel */ }
  return `${ek}Mağaza takibi: ${liste.length} mağaza, ${satanSay} satan ürün, ${adaylar.length - satanSay} yeni ürün (${suzulen.length} yeni problem çözen). ${notlar.join(' · ')}`;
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
