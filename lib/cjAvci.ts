// 📦 CJ avcısı: CJdropshipping kataloğunda son aylarda eklenmiş ve hızla çok mağaza tarafından listelenen ürünler.
// Hız = listelenme sayısı / gün (yeni ama hızla yayılan = yükselen, henüz doymamış). Çok eski + çok listelenen = doymuş, alınmaz.
// Problem süzgecinden geçenler radara (asama 'cj') girer, tedarikçisi hazır kaydedilir → Ekle tek adım; en iyileri Amazon.de kontrolüne gider.
import { db } from './db';
import { cjAktif, cjGet, urunleriBul, cjKargo, USD_EUR } from './cj';

const GUN = 86_400_000;
const sayi = (v: any): number | null => { const m = /[\d.]+/.exec(String(v ?? '')); return m ? Number(m[0]) : null; };

export async function cjAvla(): Promise<string> {
  if (!cjAktif()) return 'CJ bağlı değil (CJ_API_KEY yok).';
  const d = db();
  const { ELE, podMu } = await import('./abd');
  const simdi = Date.now();
  const ortak = { size: 100, orderBy: 1, sort: 'desc', startSellPrice: 3, endSellPrice: 25, features: 'enable_category' } as Record<string, string | number>;
  const sorgular: Record<string, string | number>[] = [
    { ...ortak, productFlag: 0, timeStart: simdi - 150 * GUN, page: 1 },
    { ...ortak, productFlag: 0, timeStart: simdi - 150 * GUN, page: 2 },
    { ...ortak, productFlag: 1, page: 1 },
    { ...ortak, countryCode: 'DE', timeStart: simdi - 180 * GUN, page: 1 },
  ];
  const ham = new Map<string, any>();
  const hatalar: string[] = [];
  const ekle = (liste: any[], de: boolean) => { for (const p of liste) { const id = String(p.id || p.pid || ''); if (id && !ham.has(id)) ham.set(id, { ...p, _de: de }); } };
  for (const q of sorgular) {
    let v = await cjGet('product/listV2', q).catch((e: any) => { hatalar.push(String(e?.message || e).slice(0, 120)); return null; });
    // İsteğe bağlı filtreler reddedilirse sade sorguyla tekrar dene
    if (!v) { const { features, productFlag, timeStart, ...sade } = q; void features; void productFlag; void timeStart; v = await cjGet('product/listV2', sade).catch(() => null); }
    ekle(urunleriBul(v), q.countryCode === 'DE');
  }
  // Eski uç nokta listelenme sayısına göre FİLTRE de destekliyor: son 150 günde eklenmiş, 30–1500 mağazanın listelediği ürünler
  const tarih = (t: number) => new Date(t).toISOString().slice(0, 19).replace('T', ' ');
  for (const sayfa of [1, 2]) {
    const v = await cjGet('product/list', { pageNum: sayfa, pageSize: 200, orderBy: 'listedNum', sort: 'desc', minListedNum: 30, maxListedNum: 1500, minPrice: 3, maxPrice: 25, createTimeFrom: tarih(simdi - 150 * GUN), createTimeTo: tarih(simdi) })
      .catch((e: any) => { hatalar.push(String(e?.message || e).slice(0, 120)); return null; });
    ekle(urunleriBul(v).map((p: any) => ({ ...p, createAt: p.createAt ?? (p.createTime ? Date.parse(String(p.createTime).replace(' ', 'T')) : undefined) })), false);
  }
  if (!ham.size) return `CJ avcısı: CJ sonuç döndürmedi.${hatalar.length ? ' Hata: ' + hatalar[0] : ''}`;
  const { data: bilinen } = await d.from('urunler').select('anahtar').like('anahtar', 'cj:%');
  const eski = new Set((bilinen || []).map((x: any) => x.anahtar));
  const adaylar = [...ham.values()].map(p => {
    const ad = String(p.nameEn || p.productNameEn || '');
    const yas = Math.max(7, Math.round((simdi - Number(p.createAt || simdi)) / GUN));
    const liste = Number(p.listedNum || 0);
    return { p, ad, yas, liste, hiz: liste / yas, usd: sayi(p.nowPrice ?? p.discountPrice ?? p.sellPrice) };
  }).filter(x => x.ad && !eski.has(`cj:${x.p.id || x.p.pid}`) && !ELE.test(x.ad) && !podMu({ ad: x.ad })
    && x.liste >= 30 && x.liste <= 1500 && x.yas <= 240 && x.hiz >= 0.5 && x.usd != null && x.usd >= 2)
    .sort((a, b) => b.hiz - a.hiz).slice(0, 60);
  if (!adaylar.length) {
    const ornek = [...ham.values()].slice(0, 3).map((p: any) => `listelenme ${p.listedNum ?? '?'}, ${p.createAt ? Math.round((simdi - Number(p.createAt)) / GUN) + ' gün' : 'tarih ?'}`).join(' | ');
    return `CJ avcısı: ${ham.size} ürün okundu, kriterlere uyan yeni ürün yok (zaten radarda olan: ${[...ham.keys()].filter(id => eski.has('cj:' + id)).length}). Örnek: ${ornek}`;
  }
  const { doymuslariBul } = await import('./yenilik');
  const doymus = await doymuslariBul(adaylar.map(a => a.ad));
  const taze = adaylar.filter((_, i) => !doymus.has(i));
  adaylar.length = 0; adaylar.push(...taze);
  if (!adaylar.length) return `CJ avcısı: yükselen ürünlerin hepsi Almanya'da doymuş klasik ürünler.`;
  const { problemSuz, problemAlanlari } = await import('./problem');
  const suzulen = await problemSuz(adaylar, a => a.ad, a => [String(a.p.threeCategoryName || a.p.twoCategoryName || '')]);
  if (!suzulen.length) return `CJ avcısı: ${ham.size} ürün okundu, ${adaylar.length} hızla yükselen var ama hiçbiri problem çözen çıkmadı. İlk 5: ${adaylar.slice(0, 5).map(a => a.ad.slice(0, 40)).join(' · ')}`;
  let n = 0;
  for (const { aday: a, p: pr } of suzulen) {
    const id = String(a.p.id || a.p.pid);
    const anahtar = `cj:${id}`;
    const link = `https://cjdropshipping.com/product/-p-${id}.html`;
    const gorsel = String(a.p.bigImage || a.p.productImage || '') || null;
    const k = n < 12 ? await cjKargo(id, a.p._de ? 'DE' : 'CN').catch(() => null) : null;
    const eur = Math.round(a.usd! * USD_EUR * 100) / 100;
    await d.from('urunler').upsert({
      anahtar, ulke: 'DE', ad: a.ad.slice(0, 140), ornek_link: link, gorsel_url: gorsel,
      magazalar: [], magaza_sayisi: 0, aktif_reklam: 0, son7: 0, ilk_reklam: a.p.createAt ? new Date(Number(a.p.createAt)).toISOString() : null,
      puan: Math.min(95, 50 + Math.round(a.hiz * 6)), asama: 'cj',
      puan_detay: { cj: { pid: id, liste: a.liste, yas: a.yas, hiz: Math.round(a.hiz * 10) / 10, usd: a.usd, depo: a.p._de ? 'DE' : 'CN', kargo: k?.eur ?? null } },
      not_metni: `📦 CJ: ${a.yas} günde ${a.liste} mağaza listeledi (günde ~${a.hiz.toFixed(1)}) · alış ~${eur.toFixed(2)} €${k ? ` + kargo ~${k.eur.toFixed(2)} €` : ''}${a.p._de ? ' · 🇩🇪 Almanya deposu' : ''}.`,
      son_islem: '📦 CJ avcısı buldu.', guncellendi: new Date().toISOString(), ...problemAlanlari(pr),
    }, { onConflict: 'anahtar' });
    const { data: td } = await d.from('tedarikci').select('id').eq('urun_anahtari', anahtar).limit(1);
    if (!td?.length) await d.from('tedarikci').insert({
      urun_anahtari: anahtar, kaynak: a.p._de ? 'cj-DE' : 'cj',
      baslik: a.ad.slice(0, 240) + (a.p._de ? ' [CJ Lager DE]' : ' [CJ]') + (k ? ` · Versand DE ~${k.eur.toFixed(2)} € (${k.gun || '?'} Tage, ${k.ad})` : ''),
      fiyat: a.usd, para: 'USD', fiyat_eur: eur, link, gorsel, satis: null, puan: null, sira: 0, benzerlik: 1,
    });
    n++;
  }
  // En iyi 5 için Amazon.de fiyat kontrolü (otomatik ekleme bu sonuca bakar)
  const enIyi = suzulen.sort((x, y) => (y.p.puan ?? 0) + y.aday.hiz * 5 - (x.p.puan ?? 0) - x.aday.hiz * 5).slice(0, 5);
  const { pazarBaslat } = await import('./pazar');
  const { aramaKelimeleri } = await import('./aramaKelime');
  for (const { aday: a } of enIyi) {
    const anahtar = `cj:${a.p.id || a.p.pid}`;
    const kelime = await aramaKelimeleri(anahtar).then(x => x.de).catch(() => a.ad);
    await pazarBaslat(anahtar, kelime || a.ad).catch(() => null);
  }
  try { const { vayGuncelle } = await import('./vay'); await vayGuncelle(30); } catch { /* opsiyonel */ }
  return `CJ avcısı: ${ham.size} ürün okundu, ${adaylar.length} hızla yükselen, ${n} problem çözen radara eklendi; en iyi ${enIyi.length} için Amazon.de kontrolü başladı.`;
}
