// Vuruş Radarı – tarama akışı: başlat (cron) → Apify → webhook → işle
import { db, bugunStr, hepsiniCek } from './db';
import { taramaBaslat, veriCek, calistirmaBilgisi } from './apify';
import { shopifyMi, urunDetayi, sinirli, magazaProfili, MagazaProfil } from './shopify';
import { normalize, buyukMarkaMi, funnelMi, grupla, puanla, sinyalMi, Reklam, UrunDetay, Onceki } from './score';
import { BUTCE, ESIK, ULKELER, limit } from './config';
import { telegramGonder } from './bildirim';
import { tiktokCalistir, tiktokNormalize } from './tiktok';
import { yorumlariGuncelle } from './yorum';
import { casusCalistir } from './casus';
import { otomatikEkle } from './otomatik';
import { problemAnalizi } from './problem';

const uygulamaUrl = () => (process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '')).replace(/\/$/, '');

export async function buAyHarcama(): Promise<number> {
  const ay = new Date(); ay.setUTCDate(1); ay.setUTCHours(0, 0, 0, 0);
  const { data } = await db().from('taramalar').select('maliyet_usd').gte('basladi', ay.toISOString());
  return (data || []).reduce((s: number, r: any) => s + Number(r.maliyet_usd || 0), 0);
}

// Almanca konuşulan komşu ülkeler (AT, CH) kendi listelerine ek olarak Almanya'nın mağaza/kelime listesini de kullanır.
export function listeUlkeleri(ulke: string): string[] {
  return ulke !== 'DE' && ULKELER[ulke]?.dil === 'de' ? [ulke, 'DE'] : [ulke];
}

export async function taramayiBaslat(ulke: string): Promise<{ ok: boolean; mesaj: string }> {
  const ayar = ULKELER[ulke];
  if (!ayar) return { ok: false, mesaj: `Bilinmeyen ülke: ${ulke}` };
  const url = uygulamaUrl();
  if (!url) return { ok: false, mesaj: 'APP_URL ortam değişkeni eksik (örn. https://vurus-radari.vercel.app).' };
  const harcama = await buAyHarcama();
  const maksMagaza = limit(ulke, BUTCE.maksMagaza), maksKelime = limit(ulke, BUTCE.maksKelime);
  const tahmin = BUTCE.calistirmaUsd + (maksMagaza * BUTCE.magazaBasinaReklam + maksKelime * BUTCE.kelimeBasinaReklam) * BUTCE.reklamBasinaUsd;
  if (harcama + tahmin > BUTCE.aylikLimitUsd) return { ok: false, mesaj: `Aylık bütçe doldu (${harcama.toFixed(2)} $ / ${BUTCE.aylikLimitUsd} $). Tarama yapılmadı.` };

  const d = db();
  const lu = listeUlkeleri(ulke);
  const { data: mg } = await d.from('magazalar').select('page_id').in('ulke', lu).eq('aktif', true).order('eklendi', { ascending: false }).limit(maksMagaza);
  const { data: kl } = await d.from('kelimeler').select('kelime').in('ulke', lu).eq('aktif', true).neq('tur', 'pod').limit(maksKelime);
  const sayfaIdleri = [...new Set<string>((mg || []).map((m: any) => String(m.page_id)))];
  const kelimeler = [...new Set<string>((kl || []).map((k: any) => String(k.kelime)))];
  if (!sayfaIdleri.length && !kelimeler.length) return { ok: false, mesaj: 'İzlenecek mağaza veya kelime yok. Ayarlar sayfasından ekle.' };

  const { data: t, error } = await d.from('taramalar').insert({ ulke, durum: 'basladi' }).select('id').single();
  if (error || !t) return { ok: false, mesaj: `Tarama kaydı açılamadı: ${error?.message}` };
  const webhook = `${url}/api/apify-webhook?secret=${encodeURIComponent(process.env.CRON_SECRET || '')}&tarama=${t.id}&ulke=${ulke}`;
  try {
    const { runId } = await taramaBaslat({ ulke, dil: ayar.dil, sayfaIdleri, kelimeler, magazaBasina: BUTCE.magazaBasinaReklam, kelimeBasina: BUTCE.kelimeBasinaReklam }, webhook);
    await d.from('taramalar').update({ apify_run_id: runId }).eq('id', t.id);
    return { ok: true, mesaj: `Tarama başladı (${sayfaIdleri.length} mağaza, ${kelimeler.length} kelime). Sonuç 5–15 dakika içinde gelir.` };
  } catch (e: any) {
    await d.from('taramalar').update({ durum: 'hata', hata: String(e?.message || e), bitti: new Date().toISOString() }).eq('id', t.id);
    return { ok: false, mesaj: String(e?.message || e) };
  }
}


// Shopify kontrolü yapar, uygun reklamları kaydeder (Meta ve TikTok ortak)
export async function reklamlariKaydet(ulke: string, kucuk: Reklam[], bugun: string): Promise<{ kayit: Reklam[]; elenenShopify: Set<string> }> {
  const d = db();
  // Shopify kontrolü (önbellekli)
  // Önce çok reklamı olan alan adları kontrol edilir (izlenen mağazalar doğal olarak öne çıkar)
  const alanSay = new Map<string, number>();
  for (const r of kucuk) if (!funnelMi(r.linkUrl)) alanSay.set(r.alanAdi, (alanSay.get(r.alanAdi) || 0) + r.kopya);
  const alanlar = [...alanSay].sort((a, b) => b[1] - a[1]).map(([a]) => a);
  const { data: bilinen } = await d.from('alan_adlari').select('alan_adi,shopify,kontrol').in('alan_adi', alanlar.length ? alanlar : ['-']);
  const shop = new Map<string, boolean | null>((bilinen || []).map((b: any) => [b.alan_adi, b.shopify]));
  const eski = (b: any) => b.shopify === null && Date.now() - Date.parse(b.kontrol) > 3 * 86_400_000;
  const kontrolEt = alanlar.filter(a => !shop.has(a) || (bilinen || []).some((b: any) => b.alan_adi === a && eski(b))).slice(0, 120);
  const sonuclar = await sinirli(kontrolEt, 8, a => shopifyMi(a));
  const yeniAlan = kontrolEt.map((a, i) => ({ alan_adi: a, shopify: sonuclar[i], kontrol: new Date().toISOString() }));
  if (yeniAlan.length) await d.from('alan_adlari').upsert(yeniAlan);
  yeniAlan.forEach(a => shop.set(a.alan_adi, a.shopify));
  // Shopify = true; anlaşılamayan ama /products/ yolu olan = muhtemel Shopify; funnel ve false = elenir
  // Hiç kontrol edilmemiş alan adı (günlük sınır aşıldıysa) bugün alınmaz, yarın kontrol edilir.
  const shopifyUygun = (r: Reklam) => !funnelMi(r.linkUrl) && shop.has(r.alanAdi) && (shop.get(r.alanAdi) === true || (shop.get(r.alanAdi) === null && /\/products\//.test(r.linkUrl)));
  const elenenShopify = new Set(kucuk.filter(r => !shopifyUygun(r)).map(r => r.pageName || r.alanAdi));

  // 3) Reklamları kaydet (sadece Shopify uygun olanlar)
  const kayit = kucuk.filter(shopifyUygun);
  const simdi = new Date().toISOString();
  for (let i = 0; i < kayit.length; i += 200) {
    const parca = kayit.slice(i, i + 200);
    await d.from('reklamlar').upsert(parca.map(r => ({
      ad_archive_id: r.id, ulke, page_id: r.pageId, page_name: r.pageName, page_likes: r.pageLikes, link_url: r.linkUrl, alan_adi: r.alanAdi,
      handle: r.handle, baslik: r.baslik, metin: r.metin, gorsel_url: r.gorsel, video_url: r.video, start_date: r.startDate,
      aktif: r.aktif, kopya_sayisi: r.kopya, eu_erisim: r.euErisim, son_goruldu: simdi, platform: r.platform,
    })), { onConflict: 'ad_archive_id', ignoreDuplicates: false });
    await d.from('reklam_gecmisi').upsert(parca.map(r => ({ ad_archive_id: r.id, tarih: bugun, aktif: r.aktif, eu_erisim: r.euErisim })));
  }
  return { kayit, elenenShopify };
}

export async function taramayiIsle(taramaId: number, ulke: string, runId: string): Promise<string> {
  const d = db();
  const bugun = bugunStr();
  await d.from('taramalar').update({ durum: 'isleniyor' }).eq('id', taramaId);
  const bilgi = await calistirmaBilgisi(runId);
  if (bilgi.durum !== 'SUCCEEDED') {
    await d.from('taramalar').update({ durum: 'hata', hata: `Apify durumu: ${bilgi.durum}`, bitti: new Date().toISOString(), maliyet_usd: bilgi.usd ?? 0 }).eq('id', taramaId);
    return `Apify çalıştırması başarısız: ${bilgi.durum}`;
  }
  const ham = await veriCek(bilgi.datasetId);
  const maliyet = bilgi.usd ?? BUTCE.calistirmaUsd + ham.length * BUTCE.reklamBasinaUsd;

  // 1) Normalleştir, büyük markaları ele
  const tum = ham.map(r => normalize(r, ulke)).filter((r): r is Reklam => !!r && !!r.alanAdi);
  const elenenMarka = new Set<string>();
  const kucuk = tum.filter(r => { if (buyukMarkaMi(r)) { elenenMarka.add(r.pageName); return false; } return true; });

  // 2–3) Shopify kontrolü ve kayıt
  const { kayit, elenenShopify } = await reklamlariKaydet(ulke, kucuk, bugun);
  const simdi = new Date().toISOString();

  // 3 gündür görülmeyen reklam artık aktif sayılmaz
  const sinir = new Date(Date.now() - 3 * 86_400_000).toISOString();
  await d.from('reklamlar').update({ aktif: false }).eq('ulke', ulke).lt('son_goruldu', sinir).eq('aktif', true);

  // 4) Son 3 günde görülen aktif reklamlar üzerinden ürünleri hesapla
  const aktifRows = await hepsiniCek((b, s) => d.from('reklamlar').select('*').eq('ulke', ulke).eq('aktif', true).gte('son_goruldu', sinir).order('ad_archive_id').range(b, s));
  const eskiAnahtar = new Map<string, string>((aktifRows || []).filter((x: any) => x.urun_anahtari).map((x: any) => [x.ad_archive_id, x.urun_anahtari]));
  const reklamlar: Reklam[] = (aktifRows || []).map((x: any) => ({
    id: x.ad_archive_id, ulke, pageId: x.page_id, pageName: x.page_name, pageLikes: x.page_likes, linkUrl: x.link_url, alanAdi: x.alan_adi,
    handle: x.handle, baslik: x.baslik || '', metin: x.metin || '', startDate: x.start_date, aktif: true, kopya: x.kopya_sayisi || 1,
    euErisim: x.eu_erisim, gorsel: x.gorsel_url, video: x.video_url, platform: x.platform === 'tiktok' ? 'tiktok' : 'meta',
  }));

  // 5) Rakip ürün sayfası bilgisi (fiyat, eklenme günü, SKU) – günde en fazla 60 yeni sayfa
  const sayfalar = [...new Set(reklamlar.filter(r => r.handle && !funnelMi(r.linkUrl)).map(r => `${r.alanAdi}/${r.handle}`))];
  const { data: detRows } = await d.from('urun_detay').select('*').in('alan_adi', [...new Set(reklamlar.map(r => r.alanAdi))].concat('-'));
  const detay = new Map<string, UrunDetay>();
  for (const x of detRows || []) detay.set(`${x.alan_adi}/${x.handle}`, { baslik: x.baslik, fiyat: x.fiyat, eskiFiyat: x.eski_fiyat, eklendi: x.eklendi, skuKok: x.sku_kok, gorsel: x.gorsel_url });
  const eksik = sayfalar.filter(s => !detay.has(s)).slice(0, 60);
  const yeniDet = await sinirli(eksik, 6, s => { const [a, ...h] = s.split('/'); return urunDetayi(a, h.join('/')); });
  const yazDet: any[] = [];
  eksik.forEach((s, i) => {
    const v = yeniDet[i]; const [a, ...h] = s.split('/');
    if (v) { detay.set(s, v); yazDet.push({ alan_adi: a, handle: h.join('/'), baslik: v.baslik, fiyat: v.fiyat, eski_fiyat: v.eskiFiyat, para_birimi: ULKELER[ulke]?.paraBirimi, sku_kok: v.skuKok, eklendi: v.eklendi, gorsel_url: v.gorsel }); }
  });
  if (yazDet.length) await d.from('urun_detay').upsert(yazDet);

  // 6) Grupla ve puanla
  const gruplar = grupla(reklamlar, detay);
  // Ürün anahtarı kalıcı olmalı: grubun reklamları daha önce bir ürüne bağlandıysa o anahtar kullanılır.
  const birlesen = new Set<string>();
  const grupAnahtari = new Map<string, string>();
  for (const [k, rs] of gruplar) {
    const say = new Map<string, number>();
    for (const r of rs) { const e = eskiAnahtar.get(r.id); if (e) say.set(e, (say.get(e) || 0) + 1); }
    const secilen = [...say].sort((a, b) => b[1] - a[1])[0]?.[0] || `${ulke}:${k}`;
    for (const e of say.keys()) if (e !== secilen) birlesen.add(e);
    grupAnahtari.set(k, secilen);
  }
  const anahtarlar = [...grupAnahtari.values()];
  const oncekiler = new Map<string, Onceki>();
  for (let i = 0; i < anahtarlar.length; i += 300) {
    const parca = anahtarlar.slice(i, i + 300);
    const ayOnce = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
    const data = await hepsiniCek<any>((b, s) => d.from('urun_gecmisi').select('anahtar,tarih,aktif_reklam,toplam_erisim').in('anahtar', parca).lt('tarih', bugun).gte('tarih', ayOnce).order('tarih', { ascending: false }).range(b, s));
    for (const x of data) if (!oncekiler.has(x.anahtar)) oncekiler.set(x.anahtar, { aktif_reklam: x.aktif_reklam, toplam_erisim: x.toplam_erisim, tarih: x.tarih });
  }
  const grupDetay = (k: string): UrunDetay | undefined => k.startsWith('sku:') ? [...detay.values()].find(v => `sku:${v.skuKok}` === k) : detay.get(k);
  const detayByAnahtar = new Map<string, UrunDetay | undefined>();
  const sonuc = [...gruplar].map(([k, rs]) => {
    const a = grupAnahtari.get(k)!;
    detayByAnahtar.set(a, grupDetay(k));
    return puanla(a, rs, grupDetay(k), oncekiler.get(a) ?? null, bugun);
  }).filter(sinyalMi);

  // 6b) Çöp/test mağazası profili (haftada bir yenilenir): ürünü satan TÜM mağazalar çöpse ürün kural dışı
  const adAlan = new Map(reklamlar.map(r => [r.id, r.alanAdi] as [string, string]));
  const urunAlan = new Map(sonuc.map(u => [u.anahtar, [...new Set(u.reklamIdleri.map(id => adAlan.get(id)).filter(Boolean) as string[])]]));
  const tumAlan = [...new Set([...urunAlan.values()].flat())];
  const profil = new Map<string, MagazaProfil>();
  const { data: prRows } = tumAlan.length ? await d.from('ayarlar').select('anahtar,deger').in('anahtar', tumAlan.map(a => `mprofil:${a}`)) : { data: [] as any[] };
  for (const x of prRows || []) { try { const v = JSON.parse(x.deger); if (Date.now() - Date.parse(v.tarih) < 7 * 86_400_000) profil.set(String(x.anahtar).slice(8), v); } catch { /* bozuk */ } }
  const yeniAlan = tumAlan.filter(a => !profil.has(a)).slice(0, 25);
  const yeniPr = await sinirli(yeniAlan, 5, a => magazaProfili(a).catch(() => null));
  const prYaz: any[] = [];
  yeniAlan.forEach((a, i) => { const v = yeniPr[i]; if (v) { profil.set(a, v); prYaz.push({ anahtar: `mprofil:${a}`, deger: JSON.stringify({ ...v, tarih: new Date().toISOString() }) }); } });
  if (prYaz.length) await d.from('ayarlar').upsert(prYaz, { onConflict: 'anahtar' });
  for (const u of sonuc) {
    const alanlar = urunAlan.get(u.anahtar) || [];
    const prs = alanlar.map(a => profil.get(a)).filter(Boolean) as MagazaProfil[];
    if (!u.kuralDisi && prs.length && prs.length === alanlar.length && prs.every(p => p.cop)) u.kuralDisi = `Test mağazası: ${prs[0].neden}`;
  }

  const urunSatirlari = sonuc.map(u => {
    const det = detayByAnahtar.get(u.anahtar);
    return {
      anahtar: u.anahtar, ulke, ad: u.ad, ornek_link: u.ornekLink, gorsel_url: u.gorsel, video_url: u.video,
      fiyat: det?.fiyat ?? null, eski_fiyat: det?.eskiFiyat ?? null, eklendi: det?.eklendi ?? null,
      magazalar: u.magazalar, magaza_sayisi: u.magazalar.length, aktif_reklam: u.aktifReklam, son7: u.son7, ilk_reklam: u.ilkReklam,
      toplam_erisim: u.toplamErisim, erisim_artis_yuzde: u.erisimArtisYuzde, reklam_artis: u.reklamArtis,
      puan: u.puan, puan_detay: u.detay, asama: u.asama, kural_disi: u.kuralDisi, platformlar: u.platformlar, guncellendi: simdi,
    };
  });
  for (let i = 0; i < urunSatirlari.length; i += 200) await d.from('urunler').upsert(urunSatirlari.slice(i, i + 200));
  // Ürün anahtarını reklamlara yaz (detay sayfası için)
  const reklamAnahtar: { ad_archive_id: string; urun_anahtari: string }[] = [];
  sonuc.forEach(u => u.reklamIdleri.forEach(id => reklamAnahtar.push({ ad_archive_id: id, urun_anahtari: u.anahtar })));
  for (let i = 0; i < reklamAnahtar.length; i += 300) {
    const parca = reklamAnahtar.slice(i, i + 300);
    for (const anahtar of [...new Set(parca.map(p => p.urun_anahtari))]) {
      await d.from('reklamlar').update({ urun_anahtari: anahtar }).in('ad_archive_id', parca.filter(p => p.urun_anahtari === anahtar).map(p => p.ad_archive_id));
    }
  }
  await d.from('urun_gecmisi').upsert(sonuc.map(u => ({ anahtar: u.anahtar, tarih: bugun, aktif_reklam: u.aktifReklam, magaza_sayisi: u.magazalar.length, toplam_erisim: u.toplamErisim, puan: u.puan, asama: u.asama })));

  // 6b) Satış hızı: yorum sayısı artışı (en iyi 40 ürün, ücretsiz)
  let yorumOkunan = 0;
  try { yorumOkunan = await yorumlariGuncelle(ulke, 40); } catch { /* yorumlar opsiyonel */ }
  // 6c) Rakip mağaza casusu: yeni eklenen ürünler (sadece DE; AT/CH aynı mağazalar)
  if (ulke === 'DE') { try { await casusCalistir('DE'); } catch { /* opsiyonel */ } }
  // Her sabah en iyi yeni ürünleri Trendvo'ya otomatik ekle (OTOMATIK_EKLE_ADET, varsayılan 1)
  try { await problemAnalizi(ulke, 60); } catch { /* opsiyonel */ }
  // Son analiz (tüm kaynaklar) + otomatik ekleme ayrı arka plan çağrısında (300 sn kendi süresi)
  if (ulke === 'DE') {
    try { await fetch(`${uygulamaUrl()}/api/is?secret=${encodeURIComponent(process.env.CRON_SECRET || '')}&gorev=final&ekle=1`, { method: 'POST', signal: AbortSignal.timeout(4000) }); }
    catch { /* yanıt beklenmez; iş arka planda sürer */ }
  }
  // Radarın en güçlü ürünleri için Amazon.de fiyat/satış kontrolü (günde PAZAR_GUNLUK, varsayılan 4)
  if (ulke === 'DE') { try { const { pazarToplu } = await import('./pazar'); await pazarToplu('DE'); } catch { /* opsiyonel */ } }

  // 7) Testi kaybedenler: dün ısınıyor/peron olup bugün listede olmayanlar
  const birlesenSil = [...birlesen].filter(a => !sonuc.some(u => u.anahtar === a));
  if (birlesenSil.length) await d.from('urunler').delete().in('anahtar', birlesenSil);
  const bugunkuler = new Set(sonuc.map(u => u.anahtar).concat(birlesenSil));
  const { data: acik } = await d.from('urunler').select('anahtar,ad,asama').eq('ulke', ulke).in('asama', ['isiniyor', 'peron', 'izleniyor']);
  const bitenler = (acik || []).filter((x: any) => !bugunkuler.has(x.anahtar));
  if (bitenler.length) await d.from('urunler').update({ asama: 'bitti', guncellendi: simdi }).in('anahtar', bitenler.map((x: any) => x.anahtar));

  // 8) Keşif: son 3 günde çok reklam açan yeni Shopify mağazalarını izlemeye al
  const { data: izlenen } = await d.from('magazalar').select('page_id,kaynak,eklendi,aktif').eq('ulke', ulke);
  const izlenenSet = new Set((izlenen || []).map((m: any) => m.page_id));
  const yeniSayac = new Map<string, { ad: string; alan: string; n: number }>();
  for (const r of kayit) {
    if (izlenenSet.has(r.pageId) || !r.startDate) continue;
    if (Date.now() - Date.parse(r.startDate) > 3 * 86_400_000) continue;
    const x = yeniSayac.get(r.pageId) || { ad: r.pageName, alan: r.alanAdi, n: 0 }; x.n += r.kopya; yeniSayac.set(r.pageId, x);
  }
  const eklenecek = [...yeniSayac].filter(([, v]) => v.n >= ESIK.kesifYeniMagazaReklam).sort((a, b) => b[1].n - a[1].n).slice(0, 3);
  if (eklenecek.length) {
    await d.from('magazalar').upsert(eklenecek.map(([id, v]) => ({ ulke, page_id: id, ad: v.ad, alan_adi: v.alan, kaynak: 'kesif', aktif: true })), { onConflict: 'ulke,page_id' });
    const aktifler = (izlenen || []).filter((m: any) => m.aktif).length + eklenecek.length;
    if (aktifler > ESIK.maksIzlenenMagaza) {
      const kesifler = (izlenen || []).filter((m: any) => m.aktif && m.kaynak === 'kesif').sort((a: any, b: any) => Date.parse(a.eklendi) - Date.parse(b.eklendi));
      const kapat = kesifler.slice(0, aktifler - ESIK.maksIzlenenMagaza).map((m: any) => m.page_id);
      if (kapat.length) await d.from('magazalar').update({ aktif: false }).eq('ulke', ulke).in('page_id', kapat);
    }
  }

  // 9) Özet ve bildirim
  const peron = sonuc.filter(u => u.asama === 'peron' && !u.kuralDisi).sort((a, b) => b.puan - a.puan);
  const isinan = sonuc.filter(u => u.asama === 'isiniyor' && !u.kuralDisi).sort((a, b) => b.puan - a.puan);
  const ozet = {
    reklam: ham.length, shopify_reklam: kayit.length, urun: sonuc.length, peron: peron.length, isiniyor: isinan.length,
    biten: bitenler.length, yeni_magaza: eklenecek.map(([, v]) => v.ad), elenen_marka: [...elenenMarka].slice(0, 20), elenen_shopify_degil: [...elenenShopify].slice(0, 20),
  };
  await d.from('taramalar').update({ durum: 'bitti', bitti: new Date().toISOString(), reklam_sayisi: ham.length, maliyet_usd: Number(maliyet.toFixed(3)), ozet }).eq('id', taramaId);

  const fiyatYaz = (a: string) => { const r = urunSatirlari.find(x => x.anahtar === a); return r?.fiyat ? ` · rakip ${r.fiyat.toFixed(2).replace('.', ',')} €` : ''; };
  const satirlar = [`🚂 Vuruş Radarı ${ULKELER[ulke]?.ad || ulke} – ${bugun}`];
  if (peron.length) peron.slice(0, 5).forEach(u => satirlar.push(`🟢 PERONDA (${u.puan}): ${u.ad} – ${u.magazalar.length} mağaza, ${u.aktifReklam} reklam, ilk ${u.ilkReklam}${fiyatYaz(u.anahtar)}`));
  else satirlar.push('Bugün peronda tren yok.');
  if (isinan.length) satirlar.push(`🟡 Isınan: ${isinan.slice(0, 5).map(u => u.ad).join(' · ')}`);
  if (bitenler.length) satirlar.push(`⚫ Testi kaybeden: ${bitenler.slice(0, 5).map((x: any) => x.ad).join(' · ')}`);
  if (eklenecek.length) satirlar.push(`➕ Yeni izlenen mağaza: ${eklenecek.map(([, v]) => v.ad).join(', ')}`);
  satirlar.push(`Maliyet: ${maliyet.toFixed(2)} $ · ${uygulamaUrl()}`);
  try { await siradakiTiktok(ulke); } catch { /* yoksay */ }
  await telegramGonder(satirlar.join('\n'));
  return satirlar.join('\n');
}

// ---------- TikTok ----------
// Her sabah Meta taramasından önce çalışır; sadece reklamları kaydeder.
// Ürün puanları Meta taramasının işlenmesinde iki platform birlikte hesaplanır.
export async function tiktokBaslat(ulke: string): Promise<{ ok: boolean; mesaj: string }> {
  const ayar = ULKELER[ulke];
  if (!ayar?.tiktok) return { ok: false, mesaj: `${ulke} için TikTok reklam kütüphanesi yok (sadece AB, İsviçre, İngiltere).` };
  if (process.env.TIKTOK_KAPALI === '1') return { ok: false, mesaj: 'TikTok taraması kapalı (TIKTOK_KAPALI=1).' };
  const url = uygulamaUrl();
  if (!url) return { ok: false, mesaj: 'APP_URL ortam değişkeni eksik.' };
  const harcama = await buAyHarcama();
  const tkMaks = limit(ulke, BUTCE.tiktokMaksKelime);
  const tahmin = tkMaks * 0.05; // gerçek ölçüm: kelime başına ~0,03-0,05 $
  if (harcama + tahmin > BUTCE.aylikLimitUsd) return { ok: false, mesaj: `Aylık bütçe doldu (${harcama.toFixed(2)} $). TikTok taraması yapılmadı.` };
  const d = db();
  const { data: kl } = await d.from('kelimeler').select('kelime').in('ulke', listeUlkeleri(ulke)).neq('tur', 'pod').eq('aktif', true).order('tur', { ascending: false }).order('id', { ascending: false }).limit(tkMaks);
  const kelimeler = [...new Set<string>((kl || []).map((k: any) => String(k.kelime)))];
  if (!kelimeler.length) return { ok: false, mesaj: 'TikTok için kelime yok.' };
  // Ücretsiz Apify planı aynı anda en fazla 5 çalıştırmaya izin veriyor:
  // kelimeleri sıraya koy, birer birer çalıştır (biri bitince webhook sıradakini başlatır).
  await d.from('taramalar').update({ durum: 'hata', hata: 'Sırada çok bekledi', bitti: new Date().toISOString() })
    .eq('platform', 'tiktok').eq('durum', 'sirada').lt('basladi', new Date(Date.now() - 20 * 3_600_000).toISOString());
  const { data: bekleyen } = await d.from('taramalar').select('id').eq('ulke', ulke).eq('platform', 'tiktok').in('durum', ['sirada', 'basladi']).limit(1);
  if (bekleyen?.length) return { ok: false, mesaj: 'TikTok taraması zaten sürüyor; birkaç dakika sonra sayfayı yenile.' };
  await d.from('taramalar').insert(kelimeler.map((kelime: string) => ({ ulke, durum: 'sirada', platform: 'tiktok', ozet: { kelime } })));
  const r = await siradakiTiktok(ulke);
  return { ok: true, mesaj: `TikTok: ${kelimeler.length} kelime sıraya alındı, tek tek taranacak (her biri ~1-2 dk). ${r}` };
}

// Sıradaki TikTok kelimesini başlatır. Aynı anda sadece 1 TikTok çalıştırması olur.
export async function siradakiTiktok(_ulke?: string): Promise<string> {
  // Tüm ülkeler için tek sıra: aynı anda sadece 1 TikTok çalıştırması (Apify limiti 5)
  const d = db();
  const url = uygulamaUrl();
  const { data: calisan } = await d.from('taramalar').select('id').eq('platform', 'tiktok').eq('durum', 'basladi').limit(1);
  if (calisan?.length) return '';
  const { data: s } = await d.from('taramalar').select('id,ulke,ozet').eq('platform', 'tiktok').eq('durum', 'sirada').order('id').limit(1);
  const t = s?.[0];
  if (!t) return '';
  const ulke = t.ulke;
  const kelime = String(t.ozet?.kelime || '');
  const webhook = `${url}/api/apify-webhook?secret=${encodeURIComponent(process.env.CRON_SECRET || '')}&tarama=${t.id}&ulke=${ulke}&tur=tiktok`;
  try {
    const { runId } = await tiktokCalistir(kelime, ulke, BUTCE.tiktokSayfa, webhook);
    await d.from('taramalar').update({ durum: 'basladi', apify_run_id: runId, basladi: new Date().toISOString() }).eq('id', t.id);
    return `„${kelime}” (${ulke}) başladı.`;
  } catch (e: any) {
    const m = String(e?.message || e);
    if (/concurrent|402/.test(m)) return 'Apify şu an meşgul, biraz sonra devam edecek.';
    await d.from('taramalar').update({ durum: 'hata', hata: m.slice(0, 500), bitti: new Date().toISOString() }).eq('id', t.id);
    return siradakiTiktok();
  }
}

export async function tiktokIsle(taramaId: number, ulke: string, runId: string): Promise<string> {
  const d = db();
  const bugun = bugunStr();
  const bilgi = await calistirmaBilgisi(runId);
  if (bilgi.durum !== 'SUCCEEDED') {
    await d.from('taramalar').update({ durum: 'hata', hata: `Apify durumu: ${bilgi.durum}`, bitti: new Date().toISOString(), maliyet_usd: bilgi.usd ?? 0 }).eq('id', taramaId);
    await siradakiTiktok(ulke);
    return `TikTok çalıştırması başarısız: ${bilgi.durum}`;
  }
  const ham = await veriCek(bilgi.datasetId);
  const maliyet = bilgi.usd ?? ham.length * BUTCE.tiktokReklamUsd;
  const tum = ham.map(r => tiktokNormalize(r, ulke)).filter((r): r is Reklam => !!r && !!r.alanAdi);
  const kucuk = tum.filter(r => !buyukMarkaMi(r));
  const { kayit } = await reklamlariKaydet(ulke, kucuk, bugun);
  const { data: eski } = await d.from('taramalar').select('ozet').eq('id', taramaId).single();
  const ozet = {
    ...(eski?.ozet || {}),
    reklam: ham.length, linkli: tum.length, shopify_reklam: kayit.length,
    // İlk kayıttaki alan adları: aktör çıktısı değişirse düzeltmek için
    ornek_alanlar: ham[0] ? Object.keys(ham[0]).slice(0, 40) : [],
  };
  await d.from('taramalar').update({ durum: 'bitti', bitti: new Date().toISOString(), reklam_sayisi: ham.length, maliyet_usd: Number(maliyet.toFixed(3)), ozet }).eq('id', taramaId);
  await siradakiTiktok(ulke);
  return `TikTok: ${ham.length} reklam, ${tum.length} linkli, ${kayit.length} Shopify`;
}
