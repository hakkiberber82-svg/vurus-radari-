import { SistemDurumu } from '../SistemDurumu';
import { db } from '@/lib/db';
import { aktifUlkeler, BUTCE } from '@/lib/config';
import { buAyHarcama } from '@/lib/scan';
import { tarih } from '@/components/Ufak';
import { baglantiDurumu } from '@/lib/shopifyAdmin';
import { izlenenKaydet, onerilenMagazalariEkle, higgsfieldBaglantiTest, cjBaglantiTest, printfulBaglantiTest, tumUrunleriYenile, yenilemeyiDurdur, cikisYap, kelimeEkle, kelimeSil, magazaDegistir, magazaEkle, simdiTara, tiktokTara } from '../actions';

export const dynamic = 'force-dynamic';

export default async function Ayarlar({ searchParams }: { searchParams: Promise<{ mesaj?: string; ulke?: string }> }) {
  const sb = await baglantiDurumu().catch((e: any) => ({ bagli: false, hata: String(e?.message || e) } as any));
  const sp = await searchParams;
  const ulkeler = aktifUlkeler();
  const ulke = (sp.ulke || ulkeler[0]?.kod || 'DE').toUpperCase();
  let d: ReturnType<typeof db>;
  try { d = db(); } catch (e: any) {
    return <><h1>Ayarlar</h1><p className="uyari">{String(e?.message || e)}</p></>;
  }
  const [{ data: mg, error: mgHata }, { data: kl }, { data: tr }, harcama] = await Promise.all([
    d.from('magazalar').select('*').eq('ulke', ulke).order('aktif', { ascending: false }).order('eklendi', { ascending: false }),
    d.from('kelimeler').select('*').eq('ulke', ulke).order('tur'),
    d.from('taramalar').select('*').eq('ulke', ulke).order('basladi', { ascending: false }).limit(25),
    buAyHarcama(),
  ]);
  const { kuyrukDurumu, magazadakiUrunSayisi } = await import('@/lib/yenile');
  const [kuyruk, urunSayisi] = await Promise.all([kuyrukDurumu().catch(() => null), magazadakiUrunSayisi().catch(() => 0)]);
  const { izlenenMagazalar } = await import('@/lib/magazaTakip');
  const izlenen = await izlenenMagazalar().catch(() => [] as string[]);
  const { magazaOnerileri } = await import('@/lib/magazaTakip');
  const oneriler = await magazaOnerileri().catch(() => []);
  const aktifMagaza = (mg || []).filter((m: any) => m.aktif).length;

  return (
    <>
      <h1>Ayarlar · {ulke}</h1>
      <SistemDurumu geri={`/ayarlar?ulke=${ulke}`} />
      {ulkeler.length > 1 && <p className="sm">{ulke !== 'DE' ? 'Bu ülke Almanya listesini de kullanır (aynı dil). ' : ''}Ülke: {ulkeler.map(u => <a key={u.kod} href={`/ayarlar?ulke=${u.kod}`} style={{ marginLeft: 8, fontWeight: u.kod === ulke ? 700 : 400 }}>{u.kod}</a>)}</p>}
      {sp.mesaj && <p className="bilgi">{sp.mesaj}</p>}
      {mgHata && <p className="uyari">Veritabanı hatası: {mgHata.message}. Supabase anahtarını ve SQL kurulumunu kontrol et.</p>}

      <div className="pn">
        <h2 style={{ marginTop: 0 }}>Shopify bağlantısı</h2>
        {sb.bagli
          ? <p className="bilgi">✅ Bağlı mağaza: <b>{sb.ad}</b> ({sb.magaza}). Yöntem: {sb.yontem}.</p>
          : <p className="uyari">❌ Bağlı değil{sb.magaza ? ` (${sb.magaza})` : ''}. {sb.hata}</p>}
        <p className="sm mu">Ürünleri mağazana eklemek için bir kez bağlan. Shopify izin ekranı açılır, "Installieren / Zulassen" de; sonra buraya geri dönersin.</p>
        <a href="/api/shopify/baglan"><button type="button">{sb.bagli ? 'Yeniden bağla' : "Shopify'ı bağla"}</button></a>
      </div>
      <div className="pn">
        <h2 style={{ marginTop: 0 }}>🔄 Tüm ürünleri yenile</h2>
        <p className="sm mu">Sadece YAYINDA olan {urunSayisi} ürünün sayfası ve görselleri yeni formatla baştan üretilir (taslaktakiler atlanır). Maliyet ~{(urunSayisi * 0.3).toFixed(1)} $.</p>
        {kuyruk
          ? <><p className="bilgi">⏳ Sürüyor: {kuyruk.toplam - kuyruk.liste.length}/{kuyruk.toplam}{kuyruk.su_an ? ` · şu an: ${kuyruk.su_an}` : ''}</p>
              <form action={yenilemeyiDurdur}><button className="ghost">Durdur</button></form></>
          : <form action={tumUrunleriYenile}><button type="submit" disabled={!urunSayisi}>Tüm ürünleri yenile</button></form>}
      </div>
      <div className="pn">
        <h2 style={{ marginTop: 0 }}>🏪 İzlenen rakip mağazalar</h2>
        <p className="sm mu">Başarılı Alman Shopify mağazaları. Her gün yeni eklenen ürünleri Radar → "Rakip yenileri"ne düşer. Her satıra bir alan adı (ör. pfotchenliebe.com).</p>
        <form action={izlenenKaydet}>
          <textarea name="liste" rows={6} defaultValue={izlenen.join('\n')} style={{ width: '100%' }} />
          <button type="submit">Kaydet</button>
        </form>
        <h3 style={{ marginBottom: 4 }}>Radardan öneriler</h3>
        <p className="sm mu">Meta'da en az 30 gündür reklam veren ve reklamı ŞU AN HÂLÂ AKTİF olan Shopify mağazaları (hâlâ para harcıyorsa büyük ihtimalle kârlı). İzlemek istediklerini işaretle.</p>
        {oneriler.length ? (
          <form action={onerilenMagazalariEkle}>
            {oneriler.map(o => (
              <label key={o.domain} className="sm" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '6px 0', borderBottom: '1px solid #eef1f6' }}>
                <input type="checkbox" name="dom" value={o.domain} />
                <span><b>{o.domain}</b>{o.urunSayisi ? ` · ${o.urunSayisi} ürün` : ''} · en uzun reklam {o.enUzunGun} gün · {o.aktif} aktif reklam<br /><span className="mu">{o.ornek ? `ürün: ${o.ornek}` : ''}</span> · <a href={`https://${o.domain}`} target="_blank">aç</a></span>
              </label>
            ))}
            <button type="submit" style={{ marginTop: 8 }}>Seçilenleri izlemeye ekle</button>
          </form>
        ) : <p className="sm mu">Şu an öneri yok (radarda 30+ gündür reklamı dönen uygun Alman mağazası bulunamadı).</p>}
      </div>
      <div className="pn">
        <h2 style={{ marginTop: 0 }}>Higgsfield (görseller)</h2>
        {process.env.HF_API_KEY || (process.env.HF_API_KEY_ID && process.env.HF_API_KEY_SECRET)
          ? <p className="bilgi">🔑 Anahtar tanımlı. Ürün ve POD sahne görselleri Higgsfield ile üretilir; hata olursa OpenAI yedek olarak devreye girer.</p>
          : <p className="uyari">❌ HF_API_KEY tanımlı değil (Vercel'e ekleyip Redeploy yap). Görseller şimdilik OpenAI ile üretiliyor.</p>}
        <form action={higgsfieldBaglantiTest}><button type="submit">Bağlantıyı test et</button></form>
      </div>
      <div className="pn">
        <h2 style={{ marginTop: 0 }}>CJdropshipping</h2>
        {process.env.CJ_API_KEY
          ? <p className="bilgi">🔑 API anahtarı tanımlı. Tedarikçi aramasında CJ (önce Almanya deposu) + Almanya kargo ücreti gösterilir.</p>
          : <p className="uyari">❌ CJ_API_KEY tanımlı değil.</p>}
        <p className="sm mu">Siparişler: Trendvo, CJ'deki Shopify uygulamasıyla bağlı; siparişler CJ'ye otomatik düşer, takip numarası Shopify'a döner.</p>
        <form action={cjBaglantiTest}><button type="submit">Bağlantıyı test et</button></form>
      </div>
      <div className="pn">
        <h2 style={{ marginTop: 0 }}>Printful (POD)</h2>
        {process.env.PRINTFUL_TOKEN
          ? <p className="bilgi">🔑 Token tanımlı. POD ürünleri Trendvo'da oluşturulur, Printful baskı ve gönderimi yapar.</p>
          : <p className="uyari">❌ PRINTFUL_TOKEN tanımlı değil.</p>}
        <form action={printfulBaglantiTest}><button type="submit">Bağlantıyı test et</button></form>
      </div>
      <div className="pn">
        <h2 style={{ marginTop: 0 }}>Bütçe ve tarama</h2>
        <p className="sm">Bu ay Apify harcaması: <b>{harcama.toFixed(2)} $</b> / {BUTCE.aylikLimitUsd} $ limit. Otomatik tarama her gün 06:41'de (kış saati; yaz saatinde 07:41).</p>
        <p className="sm mu">Bir taramada en fazla {BUTCE.maksMagaza} mağaza ve {BUTCE.maksKelime} kelime, her biri için {BUTCE.magazaBasinaReklam} reklam çekilir (≈ 0,25 $).</p>
        <form action={simdiTara} className="satir"><input type="hidden" name="ulke" value={ulke} /><button>Şimdi tara (Meta)</button></form>
        <form action={tiktokTara} className="satir"><input type="hidden" name="ulke" value={ulke} /><button>TikTok'u şimdi tara</button></form>
      </div>

      <div className="pn">
        <h2 style={{ marginTop: 0 }}>İzlenen Shopify mağazaları ({aktifMagaza} aktif)</h2>
        <p className="sm mu">Radar bu mağazaların yeni reklamlarını her gün çeker. Keşif, hızlı büyüyen yeni mağazaları kendisi ekler. Taramada ilk {BUTCE.maksMagaza} aktif mağaza kullanılır (en yeniler önce).</p>
        <form action={magazaEkle} className="satir" style={{ marginBottom: 10 }}>
          <input type="hidden" name="ulke" value={ulke} />
          <input name="page_id" placeholder="Sayfa kimliği ya da Reklam Kütüphanesi linki" required style={{ flex: 2, minWidth: 220 }} />
          <input name="ad" placeholder="Mağaza adı" style={{ flex: 1, minWidth: 120 }} />
          <button>Ekle</button>
        </form>
        <table><thead><tr><th>Mağaza</th><th>Kaynak</th><th>Eklendi</th><th></th></tr></thead>
          <tbody>{(mg || []).map((m: any) => (
            <tr key={m.id} style={{ opacity: m.aktif ? 1 : 0.5 }}>
              <td><a href={`https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=${ulke}&view_all_page_id=${m.page_id}`} target="_blank" rel="noopener noreferrer">{m.ad}</a>{m.alan_adi ? <span className="mu sm"> · {m.alan_adi}</span> : null}</td>
              <td>{m.kaynak === 'kesif' ? 'Keşif' : 'Elle'}</td><td>{tarih(m.eklendi)}</td>
              <td><form action={magazaDegistir}><input type="hidden" name="id" value={m.id} /><input type="hidden" name="aktif" value={m.aktif ? '0' : '1'} /><button className="ghost" style={{ padding: '2px 8px' }}>{m.aktif ? 'Durdur' : 'Aç'}</button></form></td>
            </tr>))}</tbody>
        </table>
      </div>

      <div className="pn">
        <h2 style={{ marginTop: 0 }}>Kelimeler</h2>
        <p className="sm mu">Keşif kelimeleri yeni mağaza bulur ("Befristetes Angebot" gibi dropshipping kalıpları); ürün kelimeleri belirli ürünü takip eder.</p>
        <form action={kelimeEkle} className="satir" style={{ marginBottom: 10 }}>
          <input type="hidden" name="ulke" value={ulke} />
          <input name="kelime" placeholder="Almanca kelime" required style={{ flex: 2 }} />
          <select name="tur"><option value="urun">Ürün</option><option value="kesif">Keşif</option><option value="pod">POD (tişört/hoodie)</option></select>
          <button>Ekle</button>
        </form>
        {(kl || []).map((k: any) => (
          <form key={k.id} action={kelimeSil} style={{ display: 'inline-block', margin: '0 6px 6px 0' }}>
            <input type="hidden" name="id" value={k.id} />
            <span className="tag">{k.tur === 'kesif' ? '🔎' : k.tur === 'pod' ? '👕' : '📦'} {k.kelime} <button className="ghost" style={{ padding: '0 4px', marginLeft: 4 }} title="Sil">×</button></span>
          </form>
        ))}
      </div>

      <div className="pn">
        <h2 style={{ marginTop: 0 }}>Son taramalar</h2>
        <table><thead><tr><th>Tarih</th><th>Kanal</th><th>Durum</th><th>Reklam</th><th>Peron / Isınan</th><th>Maliyet</th><th>Not</th></tr></thead>
          <tbody>{(tr || []).map((t: any) => (
            <tr key={t.id}><td>{tarih(t.basladi)}</td><td>{t.platform === 'tiktok' ? 'TikTok' : t.platform === 'pod' ? 'POD' : t.platform === 'ttop' ? 'TikTok Top' : 'Meta'}</td><td>{t.durum}</td><td>{t.reklam_sayisi}</td><td>{t.platform === 'ttop' ? (t.ozet?.eslesen != null ? `${t.ozet.eslesen} Radar eşleşmesi` : '–') : t.platform === 'pod' ? (t.ozet?.pod_reklam != null ? `POD ${t.ozet.pod_reklam} · yeni ${t.ozet.yeni}` : '–') : t.platform === 'tiktok' ? (t.ozet?.kelime ? `„${t.ozet.kelime}” · Shopify ${t.ozet.shopify_reklam ?? '–'}` : '–') : t.ozet ? `${t.ozet.peron} / ${t.ozet.isiniyor}` : '–'}</td><td>{Number(t.maliyet_usd || 0).toFixed(2)} $</td>
              <td className="sm">{t.hata || (t.ozet?.yeni_magaza?.length ? 'Yeni mağaza: ' + t.ozet.yeni_magaza.join(', ') : '')}</td></tr>))}</tbody>
        </table>
      </div>

      <form action={cikisYap}><button className="ghost">Çıkış yap</button></form>
    </>
  );
}
