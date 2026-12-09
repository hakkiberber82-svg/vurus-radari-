import { db } from '@/lib/db';
import { KARAR, type AnalizSonuc } from '@/lib/analiz';
import { kutuphaneAra, sayiYaz, tarih } from '@/components/Ufak';
import { GonderButon } from '@/components/GonderButon';
import { analizRadara, cjUrunAnaliz, linktenEkle, urunAnalizEt } from '../actions';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const bg = (u?: string | null) => (u ? { backgroundImage: `url("${u.replace(/"/g, '%22')}")` } : undefined);
const sayfaReklamlari = (ulke: string, pageId: string) =>
  `https://www.facebook.com/ads/library/?active_status=all&ad_type=all&country=${ulke}&media_type=all&search_type=page&view_all_page_id=${encodeURIComponent(pageId)}`;

export default async function Analiz({ searchParams }: { searchParams: Promise<{ id?: string; mesaj?: string }> }) {
  const sp = await searchParams;
  const d = db();
  const { data: gecmis } = await d.from('taramalar').select('id,ulke,durum,basladi,ozet,hata').eq('platform', 'analiz').order('basladi', { ascending: false }).limit(20);
  const secili = sp.id ? (gecmis || []).find((g: any) => String(g.id) === sp.id) || (await d.from('taramalar').select('id,ulke,durum,basladi,ozet,hata').eq('id', Number(sp.id)).maybeSingle()).data : null;
  const o = (secili?.ozet || {}) as any;
  const s = o.sonuc as AnalizSonuc | undefined;
  const calisiyor = secili && (secili.durum === 'basladi' || secili.durum === 'isleniyor') && Date.now() - Date.parse(secili.basladi) < 20 * 60_000;

  return (
    <>
      {calisiyor && <meta httpEquiv="refresh" content="20" />}
      <div className="baslik">
        <div>
          <h1>Ürün analizi</h1>
          <p>Aklındaki ürünü yaz: Almanya'daki Meta reklamlarında kim denemiş, reklamlar ne kadar sürmüş, hâlâ dönüyor mu? Sonunda tek cümlelik bir karar alırsın.</p>
        </div>
      </div>
      {sp.mesaj && <p className="bilgi">{sp.mesaj}</p>}

      <form action={urunAnalizEt} className="pn" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <input name="sorgu" required minLength={3} placeholder="örn. boydan korumalı şemsiye / Ganzkörper Regenschirm" style={{ flex: '1 1 320px', padding: '11px 12px', fontSize: 16, borderRadius: 9, border: '1px solid var(--cizgi)' }} />
        <select name="ulke" defaultValue="DE" style={{ padding: '10px', fontSize: 16, borderRadius: 9 }} aria-label="Ülke">
          <option value="DE">🇩🇪 DE</option><option value="AT">🇦🇹 AT</option><option value="CH">🇨🇭 CH</option>
        </select>
        <GonderButon bekleme="Başlatılıyor…|Arama kelimeleri hazırlanıyor, reklam kütüphanesi taranacak.">Analiz et</GonderButon>
      </form>

      <form action={cjUrunAnaliz} className="pn" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <b style={{ flex: '1 1 100%' }}>📦 Tedarikçi ürününü analiz et (CJ / AliExpress)</b>
        <span className="sm mu" style={{ flex: '1 1 100%', marginTop: -6 }}>CJ ya da AliExpress'te bulduğun ürünün linkini yapıştır (uygulamanın paylaş linki de olur): alış fiyatı, depo ve kargo okunur, Amazon.de fiyatı ve Almanya'daki Meta reklamları kontrol edilir, kâr hesaplanır. Uygunsa tek tuşla mağazana eklersin.</span>
        <input name="url" required placeholder="CJ / AliExpress linki ya da CJ SKU" style={{ flex: '1 1 320px', padding: '11px 12px', fontSize: 16, borderRadius: 9, border: '1px solid var(--cizgi)' }} />
        <GonderButon bekleme="Tedarikçiden okunuyor…|Fiyat, depo ve kargo okunuyor; Amazon ve reklam kontrolü başlıyor (AliExpress ~30 sn).">🔎 Analiz et</GonderButon>
      </form>

      <form action={linktenEkle} className="pn" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <b style={{ flex: '1 1 100%' }}>🔗 Linkten mağazaya ekle</b>
        <span className="sm mu" style={{ flex: '1 1 100%', marginTop: -6 }}>Rakip Shopify ürün linkini yapıştır: seçenekleri (beden, renk…) okunur, tedarikçi bulunur, sayfa ve görseller üretilip Trendvo'ya eklenir. Rakibin fotoğrafı ve metni kullanılmaz.</span>
        <input name="link" type="url" required placeholder="https://…/products/…" style={{ flex: '1 1 320px', padding: '11px 12px', fontSize: 16, borderRadius: 9, border: '1px solid var(--cizgi)' }} />
        <GonderButon bekleme="Ekleniyor…|Ürün bilgisi okunuyor, tedarikçi aranıyor.">🚀 Mağazaya ekle</GonderButon>
      </form>

      {secili && (
        <div className="pn">
          <p className="sm mu" style={{ margin: 0 }}>{tarih(secili.basladi)} · {secili.ulke} · aranan: {(o.kelimeler || []).join(' · ')}</p>
          <h2 style={{ margin: '6px 0 10px' }}>{o.sorgu}</h2>
          {calisiyor && <p className="bilgi"><span className="donen" aria-hidden="true" /> Reklam kütüphanesi taranıyor (aktif ve durmuş reklamlar). Genelde 3–8 dakika sürer; sayfa kendini yeniliyor.</p>}
          {secili.durum === 'hata' && <p className="uyari">Analiz başarısız: {secili.hata}</p>}
          {s && (
            <>
              <span className={`tag ${KARAR[s.karar][1]}`} style={{ fontSize: 16, padding: '8px 12px' }}>{KARAR[s.karar][0]}</span>
              <span className="tag">{s.puan} puan</span>
              <p style={{ margin: '8px 0 12px' }}>{KARAR[s.karar][2]}</p>
              <div className="olcu" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(120px,1fr))' }}>
                <div><b>{s.reklamveren}</b><span>satıcı denemiş</span></div>
                <div><b>{s.aktifReklamveren}</b><span>hâlâ aktif</span></div>
                <div><b>{s.duranReklamveren}</b><span>durdurmuş</span></div>
                <div><b>{s.enUzunGun}g</b><span>en uzun reklam</span></div>
                <div><b>{s.son30Yeni}</b><span>son 30 günde yeni</span></div>
                <div><b>{sayiYaz(s.toplamErisim)}</b><span>AB erişimi</span></div>
              </div>
              {s.neden.length > 0 && <ul style={{ margin: '12px 0 0', paddingLeft: 18 }}>{s.neden.map((n, i) => <li key={i}>{n}</li>)}</ul>}
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 14, alignItems: 'center' }}>
                {s.reklamveren > 0 && (
                  <form action={analizRadara}>
                    <input type="hidden" name="id" value={secili.id} />
                    <GonderButon bekleme="Ekleniyor…">Radar'a ekle → kâr, tedarikçi, 🚀 mağaza</GonderButon>
                  </form>
                )}
                <div className="lnk"><a href={kutuphaneAra(secili.ulke, (o.kelimeler || [o.sorgu])[0])} target="_blank" rel="noopener noreferrer">Reklam kütüphanesinde aç ↗</a></div>
              </div>
            </>
          )}
        </div>
      )}

      {s && s.reklamverenler.length > 0 && (
        <div className="pn" style={{ overflowX: 'auto' }}>
          <h2 style={{ marginTop: 0 }}>Kim denedi?</h2>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
            <thead><tr style={{ textAlign: 'left' }}><th>Satıcı</th><th>Durum</th><th>Reklam</th><th>En uzun</th><th>İlk → son</th><th>Shopify</th></tr></thead>
            <tbody>
              {s.reklamverenler.map(r => (
                <tr key={r.pageId + r.ad} style={{ borderTop: '1px solid var(--cizgi)' }}>
                  <td style={{ padding: '7px 6px 7px 0' }}><a href={sayfaReklamlari(secili!.ulke, r.pageId)} target="_blank" rel="noopener noreferrer">{r.ad}</a><div className="sm mu">{r.alanAdi}</div></td>
                  <td>{r.durdu ? <span className="tag t-bad">Durdu</span> : <span className="tag t-ok">{r.aktif} aktif</span>}</td>
                  <td>{r.reklam}</td>
                  <td>{r.enUzunGun} gün</td>
                  <td className="sm">{tarih(r.ilk)} → {r.durdu ? tarih(r.son) : 'bugün'}</td>
                  <td>{r.shopify === true ? '✓' : r.shopify === false ? '–' : '?'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="sm mu" style={{ marginBottom: 0 }}>30 günden uzun süren reklam genelde kârlı demektir; 2 haftadan kısa sürede kapatılan reklam "tutmadı" işaretidir.</p>
        </div>
      )}

      {s && s.ornekler.length > 0 && (
        <>
          <h2>Örnek reklamlar</h2>
          <div className="liste">
            {s.ornekler.map(x => (
              <article className="kart" key={x.id}>
                <a className="kart-g" href={`https://www.facebook.com/ads/library/?id=${x.id}`} target="_blank" rel="noopener noreferrer" style={bg(x.gorsel)} aria-label={x.baslik}>
                  {!x.gorsel && <span className="yok">Görsel yok</span>}
                  <span className={`asama ${x.aktif ? 'peron' : 'kalkti'}`}>{x.aktif ? 'Aktif' : 'Durdu'}</span>
                  <span className="puan-p" title="Reklamın yayında kaldığı gün">{x.gun}g</span>
                </a>
                <div className="kart-ic">
                  <h3 style={{ fontSize: 16 }}>{x.baslik || '(başlıksız)'}</h3>
                  <div className="sm mu">{x.sayfa}</div>
                  {x.link && <div className="lnk"><a href={x.link} target="_blank" rel="noopener noreferrer">Satış sayfası ↗</a></div>}
                </div>
              </article>
            ))}
          </div>
        </>
      )}

      {(gecmis || []).length > 0 && (
        <div className="pn" style={{ marginTop: 18 }}>
          <h2 style={{ marginTop: 0 }}>Önceki analizler</h2>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {(gecmis || []).map((g: any) => {
              const so = g.ozet?.sonuc as AnalizSonuc | undefined;
              return (
                <li key={g.id} style={{ margin: '4px 0' }}>
                  <a href={`/analiz?id=${g.id}`}>{g.ozet?.sorgu || `#${g.id}`}</a>{' '}
                  <span className="sm mu">{tarih(g.basladi)} · {g.ulke} · {so ? KARAR[so.karar][0] : g.durum === 'hata' ? 'hata' : 'sürüyor…'}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </>
  );
}
