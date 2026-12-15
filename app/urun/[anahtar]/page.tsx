import { notFound } from 'next/navigation';
import { db } from '@/lib/db';
import { ASAMA, PuanCubugu, kutuphaneAra, para, sayiYaz, tarih } from '@/components/Ufak';
import { kapiCalistir, kararVerAksiyon, aiTaslakUret, cjBaglaAksiyon, cjLinkEkle, karKaydet, notKaydet, pazarKontrol, zincirKontrol, shopifyGonder, tedarikBul, tekTusEkle, tedarikciSec } from '../../actions';
import { PAZAR_KARAR, pazarSonuclari } from '@/lib/pazar';
import { ABD_SONUC } from '@/lib/abd';

// Eski kayıtlardaki yanıltıcı etiketi güncel haliyle göster
const eskiEtiket = (m: string) => m.replace("🟢 Boşluk – Almanya'da satan yok", "🟢 Reklam boşluğu – Almanya'da Meta reklamı yok").replace("🟡 Erken – Almanya'da birkaç satıcı yeni", "🟡 Erken – Almanya'da birkaç reklamcı yeni").replace("🔴 Geç – Almanya'da dolu", "🔴 Geç – Almanya'da reklamcı çok").replace(/\(\d+ aktif satıcı, \d+ satıcı denemiş\)\.?/, '').trim();
import { karHesapla } from '@/lib/tedarik';
import { GonderButon } from '@/components/GonderButon';

export const maxDuration = 300;

export const dynamic = 'force-dynamic';

export default async function UrunSayfasi({ params, searchParams }: { params: Promise<{ anahtar: string }>; searchParams: Promise<{ mesaj?: string }> }) {
  const anahtar = decodeURIComponent((await params).anahtar);
  const sp = await searchParams;
  const d = db();
  const { data: u } = await d.from('urunler').select('*').eq('anahtar', anahtar).maybeSingle();
  if (!u) notFound();
  const { data: gecmis } = await d.from('urun_gecmisi').select('*').eq('anahtar', anahtar).order('tarih', { ascending: false }).limit(60);
  const { data: reklamlar } = await d.from('reklamlar').select('*').eq('urun_anahtari', anahtar).order('start_date', { ascending: false }).limit(100);
  const [{ data: tedarik }, { data: taslak }, { data: aramalar }] = await Promise.all([
    d.from('tedarikci').select('*').eq('urun_anahtari', anahtar).order('sira').limit(6),
    d.from('ai_taslak').select('*').eq('anahtar', anahtar).maybeSingle(),
    d.from('taramalar').select('durum,basladi,hata').eq('platform', 'tedarik').eq('ozet->>anahtar', anahtar).order('basladi', { ascending: false }).limit(1),
  ]);
  const sonArama = aramalar?.[0];
  const { kapiOku, tedarikOnayli } = await import('@/lib/kapi');
  const [kapi, { data: ekleKayit }] = await Promise.all([kapiOku(anahtar).catch(() => null), d.from('ayarlar').select('deger').eq('anahtar', `ekle:${anahtar}`).maybeSingle()]);
  const ekleBasladi = ekleKayit?.deger ? Date.parse(String(ekleKayit.deger)) : 0;
  const tedarikOk = tedarikOnayli(tedarik?.[0]);
  const araniyor = sonArama?.durum === 'basladi' && Date.now() - Date.parse(sonArama.basladi) < 15 * 60_000;
  const satis = Number(u.satis_fiyat || u.fiyat || 0);
  const kargo = u.kargo ?? 4.5;
  const cpa = u.cpa ?? Math.round(satis * 0.35 * 100) / 100;
  const kar = satis && u.alis != null ? karHesapla({ satis, alis: Number(u.alis), kargo: Number(kargo), cpa: Number(cpa) }) : null;
  const KARAR: Record<string, [string, string]> = { kar: ['Kâr eder', 't-ok'], ince: ['İnce marj', 't-est'], zarar: ['Zarar eder', 't-bad'] };
  const [ad, cls] = ASAMA[u.asama] || ['?', ''];
  const pz: any = (await pazarSonuclari([anahtar]).catch(() => new Map())).get(anahtar);
  const abdVid = (u.puan_detay?.abd?.videolar || []) as any[];
  const videolar = [
    ...(reklamlar || []).filter((r: any) => r.video_url).map((r: any) => ({ id: r.ad_archive_id, video: r.video_url, gorsel: r.gorsel_url, sayfa: r.page_name, baslik: (r.metin || r.baslik || '').slice(0, 120), aktif: r.aktif, tiktok: r.platform === 'tiktok', gun: r.start_date ? Math.round((Date.now() - Date.parse(r.start_date)) / 86_400_000) : 0 })),
    ...abdVid.filter(v => v.video).map(v => ({ ...v, aktif: true, tiktok: false, abd: true })),
  ].sort((a: any, b: any) => Number(b.aktif) - Number(a.aktif) || b.gun - a.gun).slice(0, 8);
  const { aramaKelimeleri } = await import('@/lib/aramaKelime');
  const ak = await aramaKelimeleri(anahtar).catch(() => ({ en: (u.ad || '').split(' ').slice(0, 4).join(' '), de: (u.ad || '').split(' ').slice(0, 4).join(' '), tanim: '' }));
  const aramaKelimesi = ak.de;
  const { kararOku, kararZamanAsimi, KARAR_ETIKET } = await import('@/lib/karar');
  const krr = await kararZamanAsimi(anahtar, await kararOku(anahtar).catch(() => null)).catch(() => null);

  return (
    <>
      <p className="sm"><a href="/">← Radar</a></p>
      <div className="pn" id="karar" style={{ borderWidth: 2 }}>
        {krr?.durum === 'bitti' && krr.karar ? (
          <>
            <span className={`tag ${KARAR_ETIKET[krr.karar][1]}`} style={{ fontSize: 18, padding: '6px 12px' }}>{KARAR_ETIKET[krr.karar][0]}</span>
            <span className="mu" style={{ marginLeft: 8 }}>{krr.puan}/100</span>
            <p style={{ fontSize: 17, fontWeight: 600, margin: '10px 0 6px' }}>{krr.ozet}</p>
            {!!krr.nedenler?.length && <ul style={{ margin: '4px 0 8px 18px' }}>{krr.nedenler.map((n, i) => <li key={i}>{n}</li>)}</ul>}
            {!!krr.riskler?.length && <p className="sm"><b>⚠️ Risk:</b> {krr.riskler.join(' · ')}</p>}
            {krr.fiyat ? <p className="sm"><b>💶 Önerilen satış fiyatı:</b> {para(krr.fiyat)}{krr.maliyet ? ` · tahmini maliyet ${para(krr.maliyet)}` : ''}{krr.kar != null ? ` · reklamdan önce ~${para(krr.kar)} kâr` : ''}</p> : null}
            {!!krr.eksik?.length && <p className="sm mu">Eksik veri: {krr.eksik.join(', ')} – karar bu yüzden daha az kesin.</p>}
            <form action={kararVerAksiyon} style={{ marginTop: 8 }}><input type="hidden" name="anahtar" value={anahtar} /><input type="hidden" name="yeniden" value="1" /><GonderButon className="ghost" bekleme="Kontroller başlatılıyor…">🔄 Yeniden değerlendir</GonderButon></form>
          </>
        ) : krr?.durum === 'bekliyor' ? (
          <>
            <meta httpEquiv="refresh" content="20" />
            <p style={{ margin: 0, fontWeight: 600 }}><i className="donen" /> 🔎 Satar mı? Kontrol ediliyor…</p>
            <p className="sm mu">{krr.mesaj} Sayfa 20 saniyede bir yenilenir; en geç {9} dakika içinde karar burada görünür.</p>
          </>
        ) : (
          <>
            <p style={{ margin: '0 0 6px', fontWeight: 600 }}>🔎 Bu ürün satar mı?</p>
            {krr?.durum === 'hata' && <p className="uyari">Son karar denemesi başarısız: {krr.mesaj}</p>}
            <p className="sm mu">Amazon.de fiyatı, Almanya Meta reklamları, tedarikçi fiyatı ve rakip verileri kontrol edilir; sonuç net: 🟢 Satar · 🟡 Test et · 🔴 Satma.</p>
            <form action={kararVerAksiyon}><input type="hidden" name="anahtar" value={anahtar} /><GonderButon bekleme="Kontroller başlatılıyor…">🎯 Karar ver (~0,07 $)</GonderButon></form>
          </>
        )}
      </div>
      <div className="pn">
        <span className={`tag ${cls}`}>{ad}</span>{u.kural_disi && <span className="tag t-bad">Kural dışı: {u.kural_disi}</span>}{u.satis_hizi && u.satis_hizi !== 'bilinmiyor' ? <span className={`tag ${u.satis_hizi === 'hizlaniyor' ? 't-ok' : u.satis_hizi === 'yavasliyor' ? 't-bad' : ''}`}>{u.satis_hizi === 'hizlaniyor' ? '🚀 Satış hızlanıyor' : u.satis_hizi === 'yavasliyor' ? '📉 Yavaşlıyor' : '➖ Sabit'}</span> : null}
        <h1 style={{ marginTop: 6 }}>{u.problem_analiz?.urun_adi || u.ad} {Number(u.puan) > 0 && <span className="mu">· {u.puan} puan</span>}</h1>
        {u.problem_analiz?.urun_adi && <p className="sm mu" style={{ marginTop: -6 }}>Rakip başlığı: {u.ad}</p>}
        <PuanCubugu d={u.puan_detay} />
        <dl className="dl" style={{ marginTop: 10 }}>
          {u.problem_puan != null && <><dt>🧩 Problem puanı</dt><dd><b>{u.problem_puan}</b>/100 · {u.problem_analiz?.problem_tr || '–'}{u.hedef_kitle ? ` · ${u.hedef_kitle}` : ''}<div className="sm mu">{u.problem_analiz?.not}{u.problem_analiz ? ` (aciliyet ${u.problem_analiz.aciliyet}/10, wow ${u.problem_analiz.wow}/10, videoda anlatılabilirlik ${u.problem_analiz.gosterilebilir}/10)` : ''}</div></dd></>}
          {u.puan_detay?.ig && <><dt>📸 Instagram</dt><dd><a href={u.puan_detay.ig.url} target="_blank" rel="noopener noreferrer">@{u.puan_detay.ig.sahip}</a> · {Number(u.puan_detay.ig.izlenme || 0).toLocaleString('de-DE')} izlenme · {Number(u.puan_detay.ig.begeni || 0).toLocaleString('de-DE')} beğeni
            {u.puan_detay.ig.yorum ? <div style={{ marginTop: 4 }}><b style={{ color: 'var(--ok)' }}>💬 Satın alma niyeti: ~{u.puan_detay.ig.yorum.tahmin} kişi</b> <span className="sm mu">({u.puan_detay.ig.yorum.toplam} yorumun {u.puan_detay.ig.yorum.ornek} tanesi okundu, {u.puan_detay.ig.yorum.niyet} tanesi "link / nereden alırım / istiyorum"{u.puan_detay.ig.yorum.kelime ? ` ya da "${String(u.puan_detay.ig.yorum.kelime).toUpperCase()}" çağrısı` : ''})</span></div> : <div className="sm mu">Satın alma yorumu henüz sayılmadı (sayaç 12.12. itibarıyla yeni reellerde çalışıyor).</div>}</dd></>}
          <dt>Mağazalar</dt><dd>{(u.magazalar || []).join(', ')}</dd>
          <dt>Bu ürünün aktif reklamı</dt><dd>{u.aktif_reklam} · son 7 gün {u.son7}</dd>
          <dt>İlk reklam</dt><dd>{tarih(u.ilk_reklam)}</dd>
          <dt>Mağazaya eklendi</dt><dd>{tarih(u.eklendi)}</dd>
          <dt>Rakip fiyatı</dt><dd>{para(u.fiyat)} {u.eski_fiyat ? `(üstü çizili ${para(u.eski_fiyat)})` : ''}</dd>
          <dt>AB erişimi</dt><dd>{sayiYaz(u.toplam_erisim)}{u.erisim_artis_yuzde != null ? ` · ${u.erisim_artis_yuzde > 0 ? '+' : ''}${u.erisim_artis_yuzde}% dünden` : ''}</dd>
          {u.tt_begeni != null && <><dt>TikTok etkileşim</dt><dd>❤️ {sayiYaz(u.tt_begeni)} beğeni{u.tt_ctr != null ? ` · CTR skoru ${Number(u.tt_ctr).toFixed(2)}` : ''}</dd></>}
          <dt>Yorum sayısı</dt><dd>{u.yorum ?? 'okunamadı'}{u.yorum_artis7 != null ? ` · son 7 gün ${u.yorum_artis7 > 0 ? '+' : ''}${u.yorum_artis7}` : ''}</dd>
        </dl>
        {ak.tanim && <p className="sm" style={{ marginTop: 12 }}>🔎 <b>Ürün:</b> {ak.tanim} <span className="mu">· arama: „{ak.en}” / „{ak.de}”</span></p>}
        <div className="lnk-buton">
          {u.ornek_link && <a href={u.ornek_link} target="_blank" rel="noopener noreferrer">🏪 Rakip sayfası</a>}
          <a href={kutuphaneAra(u.ulke, aramaKelimesi)} target="_blank" rel="noopener noreferrer">📚 Reklam kütüphanesi</a>
          <a href={`https://www.tiktok.com/search/video?q=${encodeURIComponent(ak.en)}`} target="_blank" rel="noopener noreferrer">🎵 TikTok videoları</a>
          <a href={`https://www.aliexpress.com/wholesale?SearchText=${encodeURIComponent(ak.en)}`} target="_blank" rel="noopener noreferrer">🛍️ AliExpress</a>
          <a href={`https://de.aliexpress.com/w/wholesale-${encodeURIComponent(String(ak.en || '').trim().replace(/\s+/g, '-'))}.html?shipFromCountry=DE`} target="_blank" rel="noopener noreferrer" title="Sadece Almanya deposundan gönderen satıcılar (2–5 gün teslimat)">🇩🇪 AliExpress DE-Lager</a>
          <a href={`https://www.amazon.de/s?k=${encodeURIComponent(aramaKelimesi)}`} target="_blank" rel="noopener noreferrer">🛒 Amazon.de</a>
          <a href={`https://www.amazon.com/s?k=${encodeURIComponent(ak.en)}`} target="_blank" rel="noopener noreferrer">🇺🇸 Amazon.com</a>
        </div>
      </div>


      <div className="pn" id="kar">
        <h2 style={{ marginTop: 0 }}>Kâr hesabı ve tedarikçi</h2>
        <form action={karKaydet} className="satir" style={{ alignItems: 'flex-end' }}>
          <input type="hidden" name="anahtar" value={u.anahtar} />
          <label className="sm">Satış fiyatın (€)<br /><input name="satis" defaultValue={satis || ''} inputMode="decimal" style={{ width: 110 }} /></label>
          <label className="sm">Alış (€)<br /><input name="alis" defaultValue={u.alis ?? ''} inputMode="decimal" style={{ width: 100 }} /></label>
          <label className="sm">Kargo (€)<br /><input name="kargo" defaultValue={kargo} inputMode="decimal" style={{ width: 90 }} /></label>
          <label className="sm">Reklam / satış (€)<br /><input name="cpa" defaultValue={cpa || ''} inputMode="decimal" style={{ width: 110 }} /></label>
          <button>Hesapla</button>
        </form>
        {kar ? (
          <div style={{ marginTop: 14 }}>
            <span className={`tag ${KARAR[kar.karar][1]}`} style={{ fontSize: 15 }}>{KARAR[kar.karar][0]}</span>
            <div className="olcu" style={{ gridTemplateColumns: 'repeat(4,1fr)', marginTop: 8 }}>
              <div><b>{para(kar.kar)}</b><span>sipariş başı net kâr</span></div>
              <div><b>%{kar.marj}</b><span>marj</span></div>
              <div><b>{kar.basabasRoas ?? '–'}</b><span>başabaş ROAS</span></div>
              <div><b>{para(kar.maliyet)}</b><span>alış + kargo</span></div>
            </div>
            <p className="sm mu" style={{ marginTop: 8 }}>
              {para(satis)} satıştan: KDV %19 {para(kar.kdv)}, ödeme ücreti {para(kar.odeme)}, ürün ve kargo {para(kar.maliyet)}, reklam {para(Number(cpa))}.
              Başabaş ROAS: reklama harcadığın her 1 € için en az bu kadar ciro gerekir.
            </p>
          </div>
        ) : <p className="sm mu" style={{ marginTop: 10 }}>Alış fiyatını gir ya da aşağıdan tedarikçi bul; kâr otomatik hesaplanır.</p>}

        <h3 style={{ marginTop: 18 }}>Tedarikçiler (AliExpress, fotoğrafla arama)</h3>
        <p className="sm mu">Sayfa ve görseller ⭐ seçili tedarikçinin fotoğrafından üretilir. Rakibin ürünüyle aynı olanı seç; yanlış ürün seçiliyse "Doğru ürün bu, seç"e bas.</p>
        {tedarik?.length ? (
          <div className="liste" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(170px,1fr))', gap: 12, marginTop: 10 }}>
            {tedarik.map((t: any, i: number) => (
              <div key={t.id} style={{ display: 'grid', gap: 6, outline: i === 0 ? '3px solid var(--plaka)' : 'none', borderRadius: 14 }}>
              <a href={t.link} target="_blank" rel="noopener noreferrer" className="kart" style={{ color: 'var(--tx)' }}>
                <span className="kart-g" style={{ aspectRatio: '1/1', ...(t.gorsel ? { backgroundImage: `url("${String(t.gorsel).replace(/"/g, '%22')}")` } : {}) }} />
                <span className="kart-ic" style={{ padding: 10, gap: 4 }}>
                  <b style={{ fontSize: 20, fontFamily: 'var(--display)' }}>{t.fiyat_eur != null ? para(t.fiyat_eur) : `${t.fiyat ?? '–'} ${t.para || ''}`}</b>
                  <span className="sm" style={{ overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' as const }}>{t.baslik}</span>
                  <span className="sm mu">{t.satis ? `${sayiYaz(t.satis)} satış` : ''}{t.puan ? ` · ${t.puan}★` : ''}</span>
                </span>
              </a>
              {i === 0 ? (tedarikOk ? <small style={{ textAlign: 'center', fontWeight: 700 }}>⭐ Seçili ve onaylı tedarikçi</small>
                : <form action={tedarikciSec}><input type="hidden" name="anahtar" value={anahtar} /><input type="hidden" name="id" value={t.id} /><button style={{ width: '100%' }}>⭐ Doğru ürün, onayla</button></form>)
                : <form action={tedarikciSec}><input type="hidden" name="anahtar" value={anahtar} /><input type="hidden" name="id" value={t.id} /><button className="ghost" style={{ width: '100%' }}>✅ Doğru ürün bu, seç</button></form>}
              </div>
            ))}
          </div>
        ) : araniyor ? <p className="bilgi">⏳ Tedarikçi aranıyor… (sayfa kendiliğinden yenilenir)</p>
          : sonArama?.durum === 'hata' ? <p className="uyari">Son arama başarısız: {sonArama.hata}</p>
          : sonArama?.durum === 'bitti' ? <p className="sm mu">Son aramada eşleşen tedarikçi bulunamadı.</p>
          : <p className="sm mu">Henüz arama yapılmadı.</p>}
        <form action={tedarikBul} className="satir" style={{ marginTop: 12 }}>
          <input type="hidden" name="anahtar" value={u.anahtar} />
          <GonderButon className="ghost" bekleme="Arama başlatılıyor…">{tedarik?.length ? 'Tedarikçileri yenile' : 'Tedarikçi bul'} (~0,03 $)</GonderButon>
        </form>
        <form action={cjLinkEkle} className="satir" style={{ marginTop: 8 }}>
          <input type="hidden" name="anahtar" value={u.anahtar} />
          <input name="url" placeholder="Tedarikçi linki: CJ, AliExpress ya da Alibaba" style={{ flex: 1, minWidth: 220 }} required />
          <GonderButon className="ghost" bekleme="Tedarikçi okunuyor…">Tedarikçi linkini ekle</GonderButon>
        </form>
        {taslak?.shopify_id && (tedarik || []).some((t: any) => String(t.kaynak || '').startsWith('cj')) && (
          <form action={cjBaglaAksiyon} style={{ marginTop: 8 }}>
            <input type="hidden" name="anahtar" value={u.anahtar} />
            <GonderButon className="ghost" bekleme="CJ'ye bağlanıyor…|Shopify ürünü CJ'ye çekiliyor, varyantlar eşleştiriliyor.">🔗 Mağazadaki ürünü CJ'ye bağla</GonderButon>
          </form>
        )}
        <p className="sm mu">Fiyatlar yaklaşık € (USD × 0,92). Siparişten önce tedarikçi sayfasında kargo süresi, varyant fiyatı ve yorumları kontrol et.</p>
      </div>

      <div className="pn" id="ai">
        <h2 style={{ marginTop: 0 }} id="ekle">Mağazama ekle</h2>
        <p className="sm mu">Tek tuş: tedarikçiyi bulur, Claude Fable ile satış odaklı Almanca ürün sayfası yazar, tedarikçi fotoğrafından 3 yeni görsel üretir, ürünü doğru koleksiyona koyar. Yayın kontrol listesi (tedarikçi onayı, fiyat, Almanca görseller, CJ bağlantısı) tamamsa mağazada yayınlar, değilse taslakta bekletir. Rakibin fotoğrafı ve metni kullanılmaz.</p>
        {(() => {
          const si = String(u.son_islem || '');
          const adim = araniyor || si.startsWith('⏳ İşlem sürüyor') ? 1 : si.startsWith('🧪') ? 2 : 0;
          if (!adim) return null;
          // 8 dakikadan uzun süren işlem büyük ihtimalle süre sınırına takılıp kesildi
          if (ekleBasladi && Date.now() - ekleBasladi > 8 * 60_000) return (
            <div className="uyari" style={{ margin: '10px 0' }}>
              <b>⚠️ İşlem takıldı.</b> {Math.round((Date.now() - ekleBasladi) / 60_000)} dakikadır bitmedi; büyük ihtimalle süre sınırına takılıp yarıda kesildi.
              <form action={tekTusEkle} style={{ marginTop: 8 }}><input type="hidden" name="anahtar" value={u.anahtar} /><input type="hidden" name="yayinla" value="1" /><GonderButon bekleme="Yeniden başlatılıyor…">🔄 Yeniden dene</GonderButon></form>
            </div>
          );
          const ad = ['Tedarikçi bulunuyor (AliExpress fotoğraf + kelime araması)', 'Araştırma: tedarikçi sayfası + Amazon.com yorumları', 'Almanca sayfa, görseller ve Shopify'];
          return (
            <div className="adimlar" aria-live="polite">
              <meta httpEquiv="refresh" content="15" />
              {ad.map((a, i) => {
                const n = i + 1, durum = n < adim ? 'bitti' : n === adim ? 'aktif' : 'bekliyor';
                return <div key={a} className={`adim ${durum}`}><span>{durum === 'bitti' ? '✓' : durum === 'aktif' ? <i className="donen" /> : n}</span>{a}</div>;
              })}
              <small className="mu">Sayfa 15 saniyede bir kendiliğinden yenilenir. Bitince sonuç burada görünür.</small>
            </div>
          );
        })()}
        {(sp.mesaj || (u.son_islem && !araniyor && !/^(🧪|⏳ İşlem sürüyor)/.test(u.son_islem) && !(u.puan_detay?.abd?.de && /Boşluk|Erken –|Geç –/.test(u.son_islem)))) && <p className="bilgi">{sp.mesaj || eskiEtiket(String(u.son_islem))}</p>}
        {u.puan_detay?.abd?.durum === 'aday' && (
          <form action={zincirKontrol} style={{ margin: '8px 0' }}>
            <input type="hidden" name="anahtar" value={anahtar} />
            <GonderButon className="ghost" bekleme="Başlatılıyor…">🛒🇩🇪 Amazon + Almanya kontrolü yap (~0,06 $)</GonderButon>
          </form>
        )}
        {['pazar', 'analiz'].includes(u.puan_detay?.abd?.durum) && <p className="sm">⏳ {u.puan_detay.abd.durum === 'pazar' ? 'Amazon.de fiyatı kontrol ediliyor…' : 'Almanya reklam analizi yapılıyor…'}<meta httpEquiv="refresh" content="20" /></p>}
        {u.puan_detay?.abd?.de && (
          <p className="sm">🇺🇸→🇩🇪 Almanya reklam analizi: <b>{ABD_SONUC[u.puan_detay.abd.de.sonuc as 'erken'][0]}</b> ({u.puan_detay.abd.de.aktifSatici} aktif, {u.puan_detay.abd.de.satici} denemiş)</p>
        )}
        {(!pz || pz.durum !== 'bitti') ? (
          <p className="uyari sm">🛒 Amazon.de fiyatı henüz kontrol edilmedi. Eklemeden önce <a href="#amazon">aşağıdan kontrol et</a>: Amazon'da çok ucuzsa reklamla satmak zor.</p>
        ) : pz.karar === 'ucuz' ? (
          <p className="uyari sm">⚠️ {PAZAR_KARAR.ucuz[0]}: Amazon'da ortanca {para(pz.ortanca)}. Bu ürünü eklemeni önermiyorum.</p>
        ) : (
          <p className="sm">🛒 {PAZAR_KARAR[pz.karar as 'yok'][0]}{pz.ortanca != null ? ` · ortanca ${para(pz.ortanca)}` : ''}</p>
        )}
        {taslak?.shopify_id && (
          <div style={{ background: kapi?.ok ? '#ECFDF3' : '#FFF8E6', border: `1px solid ${kapi?.ok ? '#12b76a' : '#f5c451'}`, borderRadius: 12, padding: '10px 14px', margin: '10px 0' }}>
            <b>🚦 Yayın kontrol listesi</b> <span className="sm mu">{kapi ? `(${new Date(kapi.tarih).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })})` : '(henüz çalışmadı)'}</span>
            {!tedarikOk && tedarik?.[0] && (
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', margin: '8px 0' }}>
                {tedarik[0].gorsel && <img src={tedarik[0].gorsel} alt="" style={{ width: 72, height: 72, objectFit: 'cover', borderRadius: 8 }} />}
                <div className="sm" style={{ flex: 1 }}>Bu tedarikçi ürünü, satmak istediğin ürünle <b>aynı mı</b>? <a href={tedarik[0].link} target="_blank" rel="noopener noreferrer">Tedarikçi sayfası</a>
                  <form action={tedarikciSec} style={{ marginTop: 6 }}><input type="hidden" name="anahtar" value={anahtar} /><input type="hidden" name="id" value={tedarik[0].id} /><button>✅ Evet, doğru ürün</button></form>
                  <span className="mu">Değilse yukarıdaki "Tedarikçi linkini ekle" kutusuna doğru CJ/AliExpress linkini yapıştır.</span>
                </div>
              </div>
            )}
            {kapi && <ul className="sm" style={{ margin: '6px 0', paddingLeft: 18 }}>{kapi.maddeler.map((m: any) => <li key={m.ad}>{m.ok ? '✅' : '❌'} {m.ad}{m.not ? <span className="mu"> – {m.not}</span> : null}</li>)}</ul>}
            <form action={kapiCalistir}><input type="hidden" name="anahtar" value={anahtar} /><input type="hidden" name="kalite" value="1" /><GonderButon className="ghost" bekleme="Kontrol ediliyor…|Görseller, fiyat, tedarikçi ve CJ bağlantısı kontrol ediliyor (~1 dk).">🚦 Kontrol et ve tamamsa yayınla</GonderButon></form>
          </div>
        )}
        <div className="satir" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '10px 0' }}>
          <form action={tekTusEkle}><input type="hidden" name="anahtar" value={u.anahtar} /><input type="hidden" name="yayinla" value="1" /><GonderButon style={{ background: 'var(--ok)', fontSize: 19, padding: '12px 18px' }} bekleme="Mağazana ekleniyor…|Tedarikçi, Almanca sayfa, 3 görsel ve Shopify adımları çalışıyor. 1–3 dakika sürer; bu sayfayı kapatma.">🚀 Tek tuşla mağazama ekle</GonderButon></form>
          <form action={tekTusEkle}><input type="hidden" name="anahtar" value={u.anahtar} /><input type="hidden" name="yayinla" value="0" /><GonderButon className="ghost" bekleme="Taslak hazırlanıyor…|Sayfa ve görseller üretiliyor, sonra Shopify'a taslak olarak gönderilecek. 1–3 dakika; sayfayı kapatma.">Taslak olarak ekle</GonderButon></form>
        </div>
        {taslak ? (
          <div style={{ marginTop: 10 }}>
            <div className="liste" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(160px,1fr))', gap: 10 }}>
              {(taslak.gorseller || []).map((g: string) => <a key={g} href={g} target="_blank" rel="noopener noreferrer"><img src={g} alt="" style={{ width: '100%', aspectRatio: '1/1', objectFit: 'cover', borderRadius: 10 }} /></a>)}
            </div>
            <h3 style={{ marginTop: 14 }}>{taslak.metin?.baslik}</h3>
            <p style={{ margin: '4px 0 8px' }}>{taslak.metin?.alt_baslik}</p>
            <div className="sm" style={{ background: '#F6F8FB', borderRadius: 10, padding: 12 }} dangerouslySetInnerHTML={{ __html: String(taslak.metin?.aciklama_html || '').replace(/<(script|iframe|style)[\s\S]*?<\/\1>/gi, '').replace(/ on\w+="[^"]*"/gi, '') }} />
            {taslak.metin?.reklam_kancalari?.length ? <p className="sm" style={{ marginTop: 10 }}><b>Video kancaları:</b> {taslak.metin.reklam_kancalari.join(' | ')}</p> : null}
            <p className="sm mu">Etiketler: {(taslak.metin?.etiketler || []).join(', ')}</p>
          </div>
        ) : null}
        <div className="satir" style={{ marginTop: 12, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <form action={aiTaslakUret}><input type="hidden" name="anahtar" value={u.anahtar} /><GonderButon className={taslak ? 'ghost' : ''} bekleme="Sayfa üretiliyor…|Claude Almanca metni yazıyor, 3 görsel üretiliyor. 1–3 dakika.">{taslak ? 'Sayfayı yeniden üret' : 'Sadece sayfayı üret (önizleme)'} (~0,20 $)</GonderButon></form>
          {taslak && <form action={shopifyGonder}><input type="hidden" name="anahtar" value={u.anahtar} /><input type="hidden" name="yayinla" value="1" /><GonderButon bekleme="Shopify'a gönderiliyor…">{taslak.shopify_id ? 'Mağazadaki ürünü güncelle' : 'Bu sayfayı yayınla'}</GonderButon></form>}
          {taslak?.shopify_url && <a href={taslak.shopify_url} target="_blank" rel="noopener noreferrer" style={{ alignSelf: 'center', fontWeight: 600 }}>Shopify'da aç ↗</a>}
        </div>
        <p className="sm mu">Üretim 1–3 dakika sürer, sayfa bu sırada yükleniyor görünür. Sahte yorum, sahte indirim ve sahte geri sayım kullanılmaz (Almanya'da Abmahnung riski). Yayından sonra mağazanda bir kez kontrol et.</p>
      </div>

      <div className="pn">
        <h2 style={{ marginTop: 0 }}>Notum</h2>
        <form action={notKaydet}>
          <input type="hidden" name="anahtar" value={u.anahtar} />
          <textarea name="not" defaultValue={u.not_metni || ''} rows={3} style={{ width: '100%' }} placeholder="Tedarikçi, hedef fiyat, video fikri…" />
          <button style={{ marginTop: 6 }}>Kaydet</button>
        </form>
      </div>


      <div className="pn" id="amazon">
        {pz && pz.durum !== 'bitti' && pz.durum !== 'hata' && <meta httpEquiv="refresh" content="20" />}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <h2 style={{ margin: 0 }}>🛒 Amazon.de fiyat kontrolü</h2>
          <form action={pazarKontrol}><input type="hidden" name="anahtar" value={anahtar} /><GonderButon className="ghost" bekleme="Başlatılıyor…">{pz ? 'Yeniden kontrol et' : 'Amazon fiyatını kontrol et'}</GonderButon></form>
        </div>
        {!pz ? <p className="sm mu">Henüz kontrol edilmedi. Reklamla satacağımız ürün Amazon'da çok ucuzsa müşteri oradan alır; eklemeden önce bak.</p>
          : pz.durum === 'hata' ? <p className="sm mu">Kontrol başarısız oldu, tekrar dene.</p>
          : pz.durum !== 'bitti' ? <p className="sm mu">Kontrol ediliyor… (1–2 dakika, sayfa kendiliğinden yenilenir)</p>
          : (
            <>
              <p><b>{PAZAR_KARAR[pz.karar as 'yok'][0]}</b>{pz.ortanca != null ? <> · {pz.ilan} benzer ilan · ortanca <b>{para(pz.ortanca)}</b> · en düşük {para(pz.enDusuk)} · toplam {sayiYaz(pz.yorum)} yorum{pz.satisMetni ? <> · en çok satan: <b>{pz.satisMetni}</b></> : null}</> : null}</p>
              {pz.ornekler?.length ? (
                <table><thead><tr><th>Amazon ilanı</th><th>Fiyat</th><th>Yorum</th><th>Satış</th></tr></thead>
                  <tbody>{pz.ornekler.map((x: any, i: number) => <tr key={i}><td className="sm"><a href={x.url} target="_blank" rel="noopener noreferrer">{x.baslik}</a></td><td>{para(x.fiyat)}</td><td>{sayiYaz(x.yorum)}</td><td className="sm">{x.satis || '–'}</td></tr>)}</tbody>
                </table>
              ) : null}
              <p className="sm mu">Kural: ortanca fiyat 18 €'nun altındaysa otomatik eklenmez, 18–30 € arası dikkat, 30 € üstü fiyat alanı var.</p>
            </>
          )}
      </div>

      <div className="pn" id="videolar">
        <h2 style={{ marginTop: 0 }}>🎬 Reklam videoları ({videolar.length})</h2>
        {u.puan_detay?.abd?.kaynak === 'tiktok' && (
          <p className="sm">🎵 Bu ürün ABD TikTok Shop'tan: <a href={u.ornek_link} target="_blank" rel="noopener noreferrer">TikTok Shop sayfası ↗</a> · <a href={`https://www.tiktok.com/search/video?q=${encodeURIComponent(String(u.ad).split(' ').slice(0, 6).join(' '))}`} target="_blank" rel="noopener noreferrer">TikTok'ta videolarını izle ↗</a></p>
        )}
        {videolar.length ? (
          <div className="vid-liste">
            {videolar.map((v: any) => (
              <figure key={v.id} className="vid">
                <video src={v.video} poster={v.gorsel || undefined} controls playsInline preload="none" />
                <figcaption className="sm">
                  <b>{v.abd ? '🇺🇸 ' : ''}{v.sayfa}</b> · {v.gun} gündür {v.aktif ? 'yayında' : '(kapandı)'}
                  <span className="mu"> · {v.baslik}</span>
                  <a href={v.tiktok ? `https://library.tiktok.com/ads/detail/?ad_id=${String(v.id).replace(/^tt_/, '')}` : `https://www.facebook.com/ads/library/?id=${v.id}`} target="_blank" rel="noopener noreferrer"> Kütüphanede aç ↗</a>
                </figcaption>
              </figure>
            ))}
          </div>
        ) : <p className="sm mu">Bu ürünün kayıtlı reklamlarında video yok (sadece görsel reklam olabilir).</p>}
        <p className="sm mu">En uzun süredir dönen videolar önce. Video açılmazsa linkin süresi dolmuştur; "Kütüphanede aç" ile izle. Kanca, açı ve gösterim fikri için incele; rakibin videosunu kendi reklamında kullanma, kendi çekimini yap.</p>
      </div>
      <div className="pn">
        <h2 style={{ marginTop: 0 }}>Günlük geçmiş</h2>
        <table><thead><tr><th>Tarih</th><th>Aşama</th><th>Puan</th><th>Reklam</th><th>Mağaza</th><th>AB erişimi</th></tr></thead>
          <tbody>{(gecmis || []).map((g: any) => <tr key={g.tarih}><td>{tarih(g.tarih)}</td><td>{(ASAMA[g.asama] || [g.asama])[0]}</td><td>{g.puan}</td><td>{g.aktif_reklam}</td><td>{g.magaza_sayisi}</td><td>{sayiYaz(g.toplam_erisim)}</td></tr>)}</tbody>
        </table>
      </div>

      <div className="pn">
        <h2 style={{ marginTop: 0 }}>Reklamlar ({reklamlar?.length || 0})</h2>
        <table><thead><tr><th>Başladı</th><th>Kanal</th><th>Mağaza</th><th>Durum</th><th>Kopya</th><th>Erişim</th><th>Metin</th><th></th></tr></thead>
          <tbody>{(reklamlar || []).map((r: any) => (
            <tr key={r.ad_archive_id}>
              <td>{tarih(r.start_date)}</td><td>{r.platform === 'tiktok' ? 'TikTok' : 'Meta'}</td><td>{r.page_name}</td><td>{r.aktif ? 'Aktif' : 'Kapandı'}</td><td>{r.kopya_sayisi}</td><td>{sayiYaz(r.eu_erisim)}</td>
              <td className="sm">{(r.metin || r.baslik || '').slice(0, 140)}</td>
              <td><a href={r.platform === 'tiktok' ? `https://library.tiktok.com/ads/detail/?ad_id=${String(r.ad_archive_id).replace(/^tt_/, '')}` : `https://www.facebook.com/ads/library/?id=${r.ad_archive_id}`} target="_blank" rel="noopener noreferrer">Gör</a>{r.video_url ? <> · <a href={r.video_url} target="_blank" rel="noopener noreferrer">Video</a></> : null}</td>
            </tr>))}</tbody>
        </table>
        <p className="sm mu">Rakibin videosunu, fotoğrafını ve metnini kendi reklamında kullanma; açıyı ve kancayı incele, kendi çekimini yap.</p>
      </div>
    </>
  );
}
