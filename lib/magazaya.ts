// Tek tuşla mağazaya ekle: tedarikçi fotoğrafı → AI sayfa metni + görseller → Shopify ürünü (+ koleksiyon, yayın).
import { db } from './db';
import { aiEksik, sayfaHtml, urunGorselleriUret, urunMetniUret } from './ai';
import { shopifyEksik, taslakOlustur } from './shopifyAdmin';
import { urunSecenekleri } from './shopify';

const esc = (s: any) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const dokuzDokuz = (n: number) => Math.max(4.99, Math.round(n) - 0.01);

export async function taslakUret(anahtar: string): Promise<{ ok: boolean; mesaj: string }> {
  const eksik = aiEksik();
  if (eksik) return { ok: false, mesaj: eksik };
  const d = db();
  // Süre bütçesi: Vercel 300 sn'de keser. Opsiyonel görseller süre aşılacaksa atlanır, ürün yine de oluşur.
  const t0 = Date.now(); const gecen = () => (Date.now() - t0) / 1000;
  const zamanla = <T,>(p: Promise<T>, sn: number): Promise<T | null> => Promise.race([p.catch(() => null), new Promise<null>(r => setTimeout(() => r(null), Math.max(1, sn) * 1000))]);
  const kalan = (hedef: number) => Math.max(0, hedef - gecen());
  const { data: u } = await d.from('urunler').select('*').eq('anahtar', anahtar).maybeSingle();
  if (!u) return { ok: false, mesaj: 'Ürün bulunamadı.' };
  // Yasal kapı: tıbbi cihaz, takviye, kozmetik, marka ürünü vb. mağazaya hiç eklenmez
  const { ELE } = await import('./abd');
  if (ELE.test(String(u.ad || '')) || u.problem_analiz?.riskli === true) return { ok: false, mesaj: `⛔ Bu ürün eklenemez: ${u.problem_analiz?.risk_nedeni || "tıbbi cihaz / takviye / kozmetik / silah benzeri (sapan, bıçak…) / kişiye özel ya da marka ürünü. Almanya'da yasak ya da ek izin gerekir."}` };
  const { data: td } = await d.from('tedarikci').select('*').eq('urun_anahtari', anahtar).order('sira').limit(5);
  let adaylar = (td || []).filter((t: any) => t.gorsel);
  if (!adaylar.length) return { ok: false, mesaj: 'Tedarikçi fotoğrafı yok. Önce tedarikçi bulunmalı (görseller rakibin değil, tedarikçinin fotoğrafından üretilir).' };
  // Görsel eşleşme kapısı: tedarikçi gerçekten AYNI ürün mü? (CJ/elle bağlanan tedarikçi güvenilir sayılır.)
  // Yanlış tedarikçiyle sayfa+görsel üretmek hem krediyi yakar hem de müşteriye yanlış ürün gösterir.
  if (u.gorsel_url && !/^cj/.test(String(adaylar[0].kaynak || '')) && !String(adaylar[0].baslik || '').includes('elle seçildi')) {
    const { ayniUrunGorselSec } = await import('./ai');
    const es = await ayniUrunGorselSec(String(u.gorsel_url), adaylar.map((t: any) => String(t.gorsel)), String(u.problem_analiz?.urun_adi_de || u.ad));
    if (es && !es.length) return { ok: false, mesaj: '⛔ Bulunan tedarikçilerin hiçbiri rakibin ürünüyle aynı ürün değil (fotoğrafla arama yanlış ürün getirdi). Kredi harcanmadı. Ürün sayfasındaki tedarikçi listesinden doğru olanın linkini "CJ linkini ekle / tedarikçi linki" kutusuna yapıştır ya da tedarikçiyi yeniden ara.' };
    if (es?.length) adaylar = es.map(i => adaylar[i]);
  }
  let ref = adaylar[0];
  const { data: rk } = await d.from('reklamlar').select('metin').eq('urun_anahtari', anahtar).not('metin', 'is', null).limit(6);
  const alis = u.alis != null ? Number(u.alis) : ref.fiyat_eur != null ? Number(ref.fiyat_eur) : null;
  // Araştırma (paralel, ~1 dk): tedarikçinin gerçek ürün sayfası + Amazon.com'daki aynı ürünler
  const { tedarikDetayi, amazonArastirma } = await import('./arastirma');
  const { aramaKelimeleri } = await import('./aramaKelime');
  const [tdet, amz] = await Promise.all([
    tedarikDetayi(String(ref.link || '')).catch(() => null),
    aramaKelimeleri(anahtar).then(k => amazonArastirma(k.en)).catch(() => ''),
  ]);
  const tedarikDetay = tdet ? [`Özellikler: ${tdet.ozellikler}`, `Açıklama: ${tdet.aciklama}`, tdet.kargo ? `Almanya'ya kargo: ${tdet.kargo}` : ''].filter(Boolean).join('\n') : null;
  const metinUret = () => urunMetniUret({
    tedarikDetay, amazon: amz || null,
    ad: u.ad, rakipBaslik: u.ad, tedarikBaslik: ref.baslik, tedarikler: adaylar.map((t: any) => `${t.baslik} (${t.fiyat_eur ?? '?'} €)`), fiyat: u.satis_fiyat ? Number(u.satis_fiyat) : u.fiyat ? Number(u.fiyat) : null,
    alis, notlar: [u.problem ? `Çözdüğü dert (müşteri ağzından): ${u.problem}` : '', u.hedef_kitle ? `Hedef kitle: ${u.hedef_kitle}` : '', u.not_metni || ''].filter(Boolean).join(' | ') || null, reklamMetinleri: (rk || []).map((x: any) => String(x.metin)),
  });
  // Satış sayfası bölümleri eksik gelirse (özellikler, adımlar, SSS…) bir kez daha üret: eksik sayfa satmaz
  const eksikMi = (x: any) => !x?.maddeler?.length || !x?.ozellikler?.length || !x?.adimlar?.length || !x?.sss?.length || !x?.problem;
  let m = await metinUret();
  if (eksikMi(m)) { const m2 = await metinUret().catch(() => null); if (m2 && !eksikMi(m2)) m = m2; }
  // Hâlâ eksikse önceki (dolu) taslaktaki bölümlerle tamamla: yenileme sayfayı asla eskisinden fakir yapmasın
  if (eksikMi(m)) {
    const { data: eski } = await d.from('ai_taslak').select('metin').eq('anahtar', anahtar).maybeSingle();
    const e: any = eski?.metin || {};
    for (const k of ['maddeler', 'ozellikler', 'adimlar', 'sss', 'karsilastirma', 'dertler', 'kutu_icerigi'] as const) {
      if (!(m as any)[k]?.length && e[k]?.length) (m as any)[k] = k === 'ozellikler' ? e[k].map((o: any) => ({ ikon: o.ikon, baslik: o.baslik, metin: o.metin })) : e[k];
    }
    for (const k of ['problem', 'cozum', 'problem_kisa'] as const) if (!(m as any)[k] && e[k]) (m as any)[k] = e[k];
    if (eksikMi(m)) throw new Error('Sayfa metni eksik üretildi (özellikler/adımlar/SSS yok); mağazadaki sayfa değiştirilmedi. Birkaç dakika sonra tekrar dene.');
  }
  // Fable ürünü en iyi anlatan tedarikçiyi seçer; görseller ve alış fiyatı ondan alınır
  const sec = Number(m.tedarikci_sec);
  if (sec >= 1 && adaylar[sec - 1]) ref = adaylar[sec - 1];
  if (sec >= 1 && !u.alis_elle && ref.fiyat_eur != null) await d.from('urunler').update({ alis: Number(ref.fiyat_eur) }).eq('anahtar', anahtar);
  const uyariTedarik = sec === 0 ? `⚠️ Tedarikçi bu ürünle tam eşleşmiyor olabilir: ${m.tedarik_notu || ''} Siparişten önce AliExpress'te doğru ürünü kontrol et.` : null;
  const sahneler = m.gorsel_sahneleri?.length ? m.gorsel_sahneleri : ['clean white studio packshot with soft shadow', 'lifestyle in a modern German home', 'close-up detail of the main benefit'];
  // Tedarikçinin kendi fotoğrafları gerçek ürünü birebir gösterir (seçilen tedarikçi ise sadece onunkiler).
  // Sıra: [tedarikçi ana foto, AI yaşam sahnesi, AI detay, tedarikçi galerisi...]; şablon g[1]=yaşam, g[2]=detay kullanır.
  // Fable başka bir tedarikçi seçtiyse fotoğrafları o tedarikçinin sayfasından al
  const secDet = sec >= 1 && ref.link && ref.link !== adaylar[0]?.link ? await tedarikDetayi(String(ref.link)).catch(() => null) : tdet;
  const tedarikFoto = sec !== 0 ? (secDet?.gorseller || []) : [];
  // Ürünün ayırt edici özelliği görselde kaybolmasın (ör. şemsiyenin yere kadar inen şeffaf perdesi)
  const tarif = [u.problem_analiz?.urun_adi_de, m.seo_baslik, u.problem ? `solves: ${u.problem}` : ''].filter(Boolean).join(' – ').slice(0, 300);
  // Tedarikçi fotoğraflarındaki İngilizce/Çince yazılar → Almanca (düzen ve ürün aynı kalır). Tedarikçinin problem/özellik
  // infografikleri genelde en iyi satış görselleridir; çevrilerek korunur. En fazla 4 görsel çevrilir, kalan yazılılar atılır.
  let temizFoto = tedarikFoto.slice(0, 8);
  let cevrilmis: string[] = [];
  if (temizFoto.length) {
    const { yaziliGorseller, gorselAlmancaYap } = await import('./ai');
    const yazili = await yaziliGorseller(temizFoto);
    const klasor = `urun/${anahtar.replace(/[^a-z0-9]+/gi, '-').slice(0, 60)}`;
    let hak = 4;
    const sonuc = await Promise.all(temizFoto.map(async (g, i) => {
      if (yazili[i]?.kesit) return null; // kesit/iç mekanizma/3D render: hem galeriden hem referanstan çıkar
      if (!yazili[i]?.yazi) return g;
      if (hak-- <= 0) return null;
      return gorselAlmancaYap(g, yazili[i].ceviri, klasor).catch(() => null);
    }));
    // Yazısız (sade ürün) fotoğraflar önde ve AI'ya referans; çevrilmiş infografikler ayrı tutulur
    cevrilmis = sonuc.filter((x, i): x is string => !!x && !!yazili[i]?.yazi);
    temizFoto = temizFoto.filter((_, i) => !yazili[i]?.yazi && !yazili[i]?.kesit);
    if (!temizFoto.length && cevrilmis.length) temizFoto = tedarikFoto.filter((_, i) => !yazili[i]?.kesit).slice(0, 1);
  }
  // Almanca infografik (2. sıradaki görsel): kısa başlık + 3 fayda etiketi, metin sayfa metninden birebir
  const kisaltt = (x: string, n: number) => { const t = String(x || '').replace(/[.!]+$/, '').trim(); return t.length <= n ? t : t.slice(0, n).replace(/\s+\S*$/, ''); };
  const etiketler = ((m.ozellikler || []).map((o: any) => o.baslik).filter(Boolean).length >= 3 ? (m.ozellikler || []).map((o: any) => o.baslik) : (m.maddeler || [])).map((x: string) => kisaltt(x, 28)).slice(0, 3);
  // Profesyonel şablon slaytları (gerçek yazı tipi, yazım hatası yok): fayda, karşılaştırma, adımlar
  let slayt: { problem?: string; fayda?: string; kiyas?: string; adimlar?: string } = {};
  try {
    const { urunSlaytlari } = await import('./slaytlar');
    const { yukle } = await import('./ai');
    // Kısa ürün adı: başlığın ilk kısmı ("Hundefön 2000W"), kelime ortasından KESİLMEZ
    const kisaAd = (() => { const b = String(m.baslik || u.problem_analiz?.urun_adi_de || '').split(/\s[–-]\s|\s(mit|für|und|&)\s/i)[0].trim(); if (b.length <= 28) return b; return b.slice(0, 28).replace(/\s+\S*$/, ''); })();
    const ilkCumle = (x: string) => String(x || '').split(/(?<=[.?!])\s/)[0];
    const slaytMetin = {
      problemKisa: kisaltt(m.problem_kisa || ilkCumle(m.problem), 70),
      dertler: (m.dertler?.length ? m.dertler : (m.karsilastirma || []).map((r: any) => r.klasik)).map((x: string) => kisaltt(String(x).replace(/^[✘✔\s]+/, ''), 40)).slice(0, 3),
      baslik: (() => { const c = m.cozum ? ilkCumle(m.cozum).replace(/[.!]+$/, '') : ''; return c && c.length <= 70 ? c : kisaltt(m.maddeler?.[0] || m.baslik, 60); })(), maddeler: (m.maddeler || []).map((x: string) => kisaltt(x, 48)),
      karsilastirma: (m.karsilastirma || []).map((r: any) => ({ ozellik: r.ozellik, biz: kisaltt(r.biz, 48), klasik: kisaltt(r.klasik, 48) })),
      adimlar: (m.adimlar || []).map((x: string) => kisaltt(x, 90)), kisaAd,
    };
    const slaytFoto = temizFoto[0] || tedarikFoto[0] || ref.gorsel;
    const slaytKlasor = `urun/${anahtar.replace(/[^a-z0-9]+/gi, '-').slice(0, 60)}`;
    // Önce Higgsfield ile gerçek fotoğraflı reklam görselleri; eksik kalanlar şablon slaytıyla tamamlanır
    let hfS: typeof slayt = {};
    try { const { hfReklamSlaytlari } = await import('./hfSlaytlar'); if (kalan(150) > 20) hfS = (await zamanla(hfReklamSlaytlari(slaytMetin, slaytFoto, String(tarif || ''), yukle, slaytKlasor), kalan(150))) || {}; } catch { /* yedek: şablon */ }
    const sablon = (await zamanla(urunSlaytlari(slaytMetin, slaytFoto, yukle, slaytKlasor), Math.max(15, kalan(170)))) || {};
    slayt = { ...sablon, ...hfS };
  } catch { /* slaytlar opsiyonel */ }
  const info = slayt.fayda || null;
  void etiketler;
  // Rakibin galerisinde hangi dertler/özellikler görselle anlatılıyorsa, aynı mesajları ÖZGÜN Almanca görsellerle ver
  // (rakip yoksa sayfanın kendi problem/özellik metninden). Görsel ve metin kopyalanmaz.
  // Üç opsiyonel görsel işi PARALEL ve süre sınırlı (eskiden sırayla çalışıp 300 sn'yi aşıyordu)
  const klasorG = `urun/${anahtar.replace(/[^a-z0-9]+/gi, '-').slice(0, 60)}`;
  const anaFoto = temizFoto[0] || tedarikFoto[0] || ref.gorsel;
  const sinir = kalan(230);
  const konuIs = (async (): Promise<string[]> => {
    if (cevrilmis.length >= 2) return [];
    const { rakipGaleri } = await import('./shopify');
    const { rakipGorselKonulari, konuGorseli } = await import('./ai');
    const galeri = u.ornek_link && !/cjdropshipping|aliexpress/i.test(u.ornek_link) ? await rakipGaleri(u.ornek_link).catch(() => []) : [];
    let konular = galeri.length ? await rakipGorselKonulari(galeri, String(u.problem_analiz?.urun_adi_de || m.baslik)) : [];
    if (!konular.length && m.problem) konular = [{ tur: 'problem', baslik: kisaltt(m.alt_baslik || 'Kennst du das?', 40), etiketler: (m.karsilastirma || []).map((k: any) => kisaltt(String(k.klasik || '').replace(/^✘\s*/, ''), 24)).slice(0, 3), sahne: String(m.problem).slice(0, 300) }];
    return (await Promise.all(konular.slice(0, 3).map(k => konuGorseli(k, anaFoto, klasorG, tarif).catch(() => null)))).filter((x): x is string => !!x);
  })();
  const sahneIs = urunGorselleriUret(anaFoto, tedarikFoto.length ? sahneler.slice(1, 3) : sahneler, klasorG, tarif);
  const parcaIs = (async () => { const { parcaInfografik } = await import('./ai'); return temizFoto[0] ? parcaInfografik(temizFoto[0], String(u.problem_analiz?.urun_adi_de || m.baslik), klasorG) : null; })();
  const [konuR, sahneR, parcaR] = sinir > 15
    ? await Promise.all([zamanla(konuIs, sinir), zamanla(sahneIs, sinir), zamanla(parcaIs, sinir)])
    : [null, null, null];
  if (sinir <= 15 || konuR == null || sahneR == null || parcaR == null) console.warn(`Görsel süre bütçesi: ${Math.round(gecen())} sn, bazı opsiyonel görseller atlandı`);
  const konuGorselleri: string[] = konuR || [];
  const aiGorsel: string[] = (sahneR as string[] | null) || [];
  const parcaInfo: string | null = (parcaR as string | null) || null;
  const temel = temizFoto.length ? [temizFoto[0], ...aiGorsel, ...temizFoto.slice(1, 6)] : aiGorsel;
  const gercek = [...temizFoto.slice(0, 5), ...cevrilmis.slice(0, 3)];
  const aiListe = [parcaInfo, slayt.problem, info, slayt.kiyas, aiGorsel[0], slayt.adimlar, aiGorsel[1], ...konuGorselleri].filter(Boolean) as string[];
  const ai = aiListe.slice(0, gercek.length >= 3 ? 3 : 7);
  const gorseller = (gercek.length ? [gercek[0], ai[0], ...gercek.slice(1, 3), ai[1], ...gercek.slice(3), ...ai.slice(2)] : [...temel, ...ai])
    .filter((x, i, l): x is string => !!x && l.indexOf(x) === i).slice(0, 12);
  m.aciklama_html = sayfaHtml(m, gorseller);
  // Fiyat: elle girilen > piyasa. Amazon.de ortancası biliniyorsa onun ~%8 altı (pahalı görünmez, değer algısı korunur);
  // asla alışın 3 katından aşağı değil. Yapay zekânın önerisi sadece bunlardan yüksekse kullanılır.
  const pz = (await import('./pazar').then(x => x.pazarSonuclari([anahtar])).catch(() => new Map())).get(anahtar) as any;
  const ortanca = pz?.durum === 'bitti' && pz?.ortanca ? Number(pz.ortanca) : null;
  // Kademeli kâr çarpanı: ucuz üründe yüksek, pahalı üründe düşük (63 € alışlı ürün 300 € olmasın)
  const carpan = !alis ? 0 : alis < 15 ? 3.5 : alis < 40 ? 2.5 : 1.8;
  const maliyetFiyat = alis ? alis * carpan : 0;
  // Amazon.de ortancası varsa onun ~%8 altı (ama alışın en az 1,6 katı); yoksa maliyet çarpanı; o da yoksa yapay zekâ önerisi
  const hesap = ortanca && ortanca >= 12 ? Math.max(ortanca * 0.92, alis ? alis * 1.6 : 0)
    : maliyetFiyat || (m.onerilen_fiyat ? Number(m.onerilen_fiyat) : 0) || (u.fiyat ? Number(u.fiyat) : 0);
  // Kargo dahil maliyetin en az 2,2 katı (eskiden sadece ürün fiyatına bakılıyordu → 17,99 € gibi zararına fiyatlar)
  const { kargoTahmin, KAPI_CARPAN } = await import('./kapi');
  const tabanFiyat = alis ? (alis + kargoTahmin(ref, u.kargo != null ? Number(u.kargo) : null)) * (KAPI_CARPAN + 0.1) : 0;
  const hesap2 = Math.max(hesap || 0, tabanFiyat);
  const fiyat = Number(u.satis_fiyat) || (hesap2 ? dokuzDokuz(hesap2 >= 30 ? Math.ceil(hesap2 / 5) * 5 : Math.ceil(hesap2)) : 0);
  (m as any).ref_foto = temizFoto[0] || tedarikFoto[0] || ref.gorsel || null;
  (m as any).tarif = tarif;
  await d.from('ai_taslak').upsert({ anahtar, metin: m, gorseller, guncelleme: new Date().toISOString() }, { onConflict: 'anahtar' });
  if (!u.satis_fiyat && fiyat) await d.from('urunler').update({ satis_fiyat: fiyat }).eq('anahtar', anahtar);
  if (uyariTedarik) await d.from('urunler').update({ not_metni: [u.not_metni, uyariTedarik].filter(Boolean).join('\n').slice(0, 1000) }).eq('anahtar', anahtar);
  return { ok: true, mesaj: 'Ürün sayfası hazır.' };
}

export async function shopifyaGonder(anahtar: string, yayinla: boolean): Promise<{ ok: boolean; mesaj: string; url?: string }> {
  const eksik = shopifyEksik();
  if (eksik) return { ok: false, mesaj: eksik };
  const d = db();
  const [{ data: u }, { data: t }] = await Promise.all([
    d.from('urunler').select('*').eq('anahtar', anahtar).maybeSingle(),
    d.from('ai_taslak').select('*').eq('anahtar', anahtar).maybeSingle(),
  ]);
  if (!u || !t) return { ok: false, mesaj: 'Önce ürün sayfası üretilmeli.' };
  const fiyat = Number(u.satis_fiyat || u.fiyat || 0);
  if (!fiyat) return { ok: false, mesaj: 'Satış fiyatı yok; kâr hesabı kutusuna gir.' };
  const m = t.metin;
  const g: string[] = t.gorseller || [];
  // Şablon için yapılandırılmış sayfa verisi; açıklama alanı kısa tutulur (diğer kanallar ve SEO için).
  const sayfa = {
    alt_baslik: m.alt_baslik, problem_kisa: m.problem_kisa || "", dertler: m.dertler || [], maddeler: m.maddeler || [], problem: m.problem || '', cozum: m.cozum || '',
    ozellikler: m.ozellikler || [], adimlar: m.adimlar || [], karsilastirma: m.karsilastirma || [],
    sss: m.sss || [], kutu: m.kutu_icerigi || [], gorsel_yasam: g[1] || g[0] || '', gorsel_detay: g[2] || g[0] || '',
  };
  const kisa = `<p><strong>${esc(m.alt_baslik)}</strong></p><ul>${(m.maddeler || []).map((x: string) => `<li>${esc(x)}</li>`).join('')}</ul>${m.cozum ? `<p>${esc(m.cozum)}</p>` : ''}`;
  // Rakip sayfasında seçenekler (Beden, Renk…) varsa aynı yapıyı kur (sadece yeni ürünlerde)
  // CJ tedarikçisi varsa seçenekler (renk/beden) CJ'nin varyantlarından kurulur: siparişte birebir eşleşir
  const { data: cjT } = await d.from('tedarikci').select('link,kaynak').eq('urun_anahtari', anahtar).like('kaynak', 'cj%').order('sira').limit(1);
  const cjLink = cjT?.[0]?.link ? String(cjT[0].link) : null;
  const cjSec = !t.shopify_id && cjLink ? await import('./cj').then(x => x.cjSecenekler(cjLink, fiyat)).catch(() => null) : null;
  const secenekler = cjSec || (!t.shopify_id && u.ornek_link && !/cjdropshipping|aliexpress/i.test(u.ornek_link) ? await urunSecenekleri(u.ornek_link).catch(() => null) : null);
  const s = await taslakOlustur({ secenekler,
    baslik: m.baslik, aciklamaHtml: kisa, sayfa, mevcutId: t.shopify_id || null, fiyat, etiketler: m.etiketler || [], urunTipi: m.urun_tipi,
    seoBaslik: m.seo_baslik, seoAciklama: m.seo_aciklama, gorseller: t.gorseller || [], yayinla: false, koleksiyon: m.koleksiyon || null,
  });
  // Yayın isteniyorsa ürün önce taslak olarak kurulur; yayın kapısı (kapi.ts) kontrol listesi tamamsa yayına alır
  await d.from('ai_taslak').update({ shopify_id: s.id, shopify_url: s.adminUrl, durum: yayinla ? 'kontrolde' : 'taslak' }).eq('anahtar', anahtar);
  // Yeni ürün + CJ tedarikçi: Shopify ürününü CJ'ye otomatik bağla (siparişler CJ'ye düşsün)
  if (!t.shopify_id && cjLink) {
    const b = await import('./cj').then(x => x.cjBagla(s.id, cjLink)).catch((e: any) => `⚠️ CJ bağlantısı yapılamadı: ${String(e?.message || e).slice(0, 150)} – detay sayfasından "CJ'ye bağla"yı dene.`);
    await d.from('ayarlar').upsert({ anahtar: `cjbag:${s.id}`, deger: b }, { onConflict: 'anahtar' });
    s.uyari.push(b);
  }
  // Özellik fotoğrafları henüz yoksa ayrı arka plan çağrısında üretilsin (süre sınırına takılmasın)
  {
    // Özellik fotoğrafları yoksa üret (sonunda kalite kontrolü de çalışır); varsa doğrudan kalite kontrolü
    const base = (process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '')).replace(/\/$/, '');
    const sec = encodeURIComponent(process.env.CRON_SECRET || '');
    const url = (m.ozellikler || []).length && !(m.ozellikler || []).some((o: any) => o.gorsel)
      ? `${base}/api/ekle?secret=${sec}&anahtar=${encodeURIComponent(anahtar)}&mod=ozellik`
      : `${base}/api/gorsel?secret=${sec}&id=${encodeURIComponent(s.id)}`;
    try { await fetch(url, { method: 'POST', signal: AbortSignal.timeout(4000) }); } catch { /* arka planda sürer */ }
  }
  const ek = s.uyari.length ? ` (Not: ${s.uyari.join(' | ')})` : '';
  return { ok: true, url: s.adminUrl, mesaj: (secenekler ? `[${secenekler.varyantlar.length} varyant] ` : '') + (t.shopify_id ? 'Mağazadaki ürün güncellendi' : yayinla ? '🚦 Ürün Shopify\'da hazırlandı; görseller çevrilip kontrol listesi çalışıyor (1–3 dk), tamamsa yayına girer' : 'Ürün Shopify\'a taslak olarak eklendi') + ` – ${fiyat.toFixed(2).replace('.', ',')} €, koleksiyon: ${m.koleksiyon || '–'}.${ek}` };
}

// Tüm akış. Tedarikçi yoksa false döner (çağıran tedarikçi aramasını başlatır).
export async function magazayaEkle(anahtar: string, yayinla: boolean): Promise<{ ok: boolean; mesaj: string }> {
  const t = await taslakUret(anahtar);
  if (!t.ok) return t;
  return shopifyaGonder(anahtar, yayinla);
}

// 2. adım (ayrı çağrı, süre sınırına takılmasın): özellik fotoğraflarını üret, taslağa ve Shopify sayfa verisine yaz
export async function ozellikFotolariEkle(anahtar: string): Promise<{ ok: boolean; mesaj: string }> {
  const d = db();
  const { data: t } = await d.from('ai_taslak').select('metin,shopify_id').eq('anahtar', anahtar).maybeSingle();
  if (!t?.metin) return { ok: false, mesaj: 'Taslak yok.' };
  const m = t.metin;
  if (!m.ozellikler?.length || !m.ref_foto) return { ok: false, mesaj: 'Özellik veya referans foto yok.' };
  const { hfOzellikFotolari } = await import('./hfSlaytlar');
  const { yukle } = await import('./ai');
  const klasor = `urun/${anahtar.replace(/[^a-z0-9]+/gi, '-').slice(0, 60)}`;
  const foto = await hfOzellikFotolari(m.ozellikler, m.ref_foto, String(m.tarif || ''), yukle, klasor);
  let n = 0;
  // Sadece gerçekten açılan (resim olan, boş olmayan) fotoğrafları kullan; bozuk link sayfada "?" gösterir
  const saglam = await Promise.all(foto.map(async g => {
    if (!g) return false;
    try {
      const r = await fetch(g, { method: 'GET', headers: { Range: 'bytes=0-2047' }, signal: AbortSignal.timeout(15_000) });
      const tip = r.headers.get('content-type') || '';
      const boy = Number(r.headers.get('content-range')?.split('/')[1] || r.headers.get('content-length') || 0);
      return r.ok && tip.startsWith('image/') && boy > 8_000;
    } catch { return false; }
  }));
  foto.forEach((g, i) => { if (g && saglam[i] && m.ozellikler[i]) { m.ozellikler[i].gorsel = g; n++; } });
  if (!n) return { ok: false, mesaj: 'Özellik fotoğrafı üretilemedi.' };
  await d.from('ai_taslak').update({ metin: m }).eq('anahtar', anahtar);
  if (t.shopify_id) {
    const { sayfaVerisiGuncelle } = await import('./shopifyAdmin');
    await sayfaVerisiGuncelle(t.shopify_id, m.ozellikler);
  }
  return { ok: true, mesaj: `📸 ${n} özellik fotoğrafı eklendi.` };
}
