import { KARAR_AD, KATEGORI_AD, Kategori, TemaSatiri, temaIstatistikleri, temaReklamlari } from '@/lib/pod';
import { tarih } from '@/components/Ufak';
import { podTara } from '../actions';

export const dynamic = 'force-dynamic';

const DURUM: Record<TemaSatiri['durum'], string> = {
  yukseliyor: '🔥 Yükseliyor', kanitli: '✅ Kanıtlı', yeni: '🆕 Yeni', izleniyor: '👀 İzleniyor',
};
const TIPLER = ['T-Shirt', 'Hoodie', 'Tasse'];

function Tablo({ satirlar, tip, limit = 15 }: { satirlar: TemaSatiri[]; tip: string | null; limit?: number }) {
  if (!satirlar.length) return <p className="sm mu">Henüz yeterli veri yok.</p>;
  return (
    <table>
      <thead><tr><th>Tema</th><th>Durum</th><th>Mağaza</th><th>Reklam</th><th>Son 7 gün</th><th>En eski</th></tr></thead>
      <tbody>{satirlar.slice(0, limit).map(s => (
        <tr key={s.anahtar}>
          <td><a href={`/pod?tema=${encodeURIComponent(s.anahtar)}${tip ? `&tip=${tip}` : ''}`}>{s.ad}</a></td>
          <td className="sm">{DURUM[s.durum]}</td>
          <td>{s.magaza}</td><td>{s.aktif}</td><td>{s.yeni7 ? `+${s.yeni7}` : '–'}</td>
          <td className="sm">{s.enEskiGun} gün</td>
        </tr>))}
      </tbody>
    </table>
  );
}

export default async function Pod({ searchParams }: { searchParams: Promise<{ tip?: string; tema?: string; mesaj?: string }> }) {
  const sp = await searchParams;
  const tip = sp.tip && TIPLER.includes(sp.tip) ? sp.tip : null;
  const ulke = 'DE';
  let veri: Awaited<ReturnType<typeof temaIstatistikleri>>;
  try { veri = await temaIstatistikleri(ulke, tip); } catch (e: any) {
    return <div className="pn"><p className="uyari">{String(e?.message || e)}</p><p className="sm">Supabase'te POD tablosu yoksa migration_pod.sql dosyasını çalıştır.</p></div>;
  }
  const filtre = (t: string | null) => `/pod${t ? `?tip=${t}` : ''}`;

  if (sp.tema) {
    const reklamlar = await temaReklamlari(ulke, sp.tema, tip);
    const ad = sp.tema.includes(':') ? sp.tema.split(':')[1] : sp.tema;
    const mag = new Set(reklamlar.map((r: any) => r.alan_adi || r.page_name));
    return (
      <>
        <p><a href={filtre(tip)}>← POD Radarı</a></p>
        <h1>👕 {ad}</h1>
        <p className="sm mu">{reklamlar.length} aktif reklam · {mag.size} mağaza{tip ? ` · sadece ${tip}` : ''}</p>
        <p className="uyari sm">Bu reklamlar TEMA kanıtıdır. Tasarımları, sözleri ve fotoğrafları kopyalama; aynı kitleye kendi özgün tasarımını yap.</p>
        <div className="pn">
          <table>
            <thead><tr><th></th><th>Başladı</th><th>Mağaza</th><th>Ürün</th><th>Metin</th><th></th></tr></thead>
            <tbody>{reklamlar.slice(0, 80).map((r: any) => (
              <tr key={r.ad_archive_id}>
                <td>{r.gorsel_url ? <img src={r.gorsel_url} alt="" width={56} height={56} style={{ objectFit: 'cover', borderRadius: 6 }} /> : null}</td>
                <td className="sm">{tarih(r.start_date)}</td>
                <td className="sm">{r.page_name}{r.alan_adi ? <div>{r.link_url ? <a href={String(r.link_url).split('?')[0]} target="_blank" rel="noopener noreferrer">{r.alan_adi} ↗</a> : <span className="mu">{r.alan_adi}</span>}</div> : null}</td>
                <td className="sm">{r.urun_tipi}</td>
                <td className="sm">{String(r.metin || r.baslik || '').slice(0, 160)}</td>
                <td className="sm"><a href={`https://www.facebook.com/ads/library/?id=${r.ad_archive_id}`} target="_blank" rel="noopener noreferrer">Gör</a></td>
              </tr>))}
            </tbody>
          </table>
        </div>
      </>
    );
  }

  const katlar: Kategori[] = ['hobi', 'meslek', 'kisi', 'vesile', 'stil'];
  const kalabalik = [...veri.kombolar, ...veri.temalar.filter(t => t.kat === 'hobi' || t.kat === 'meslek')].filter(t => t.karar === 'kalabalik').slice(0, 5);
  return (
    <>
      <h1>👕 POD Fırsatları · DE</h1>
      {sp.mesaj && <p className="bilgi">{sp.mesaj}</p>}
      <p className="sm">
        Ürün: <a href={filtre(null)} style={{ fontWeight: tip ? 400 : 700 }}>Hepsi</a>
        {TIPLER.map(t => <a key={t} href={filtre(t)} style={{ marginLeft: 10, fontWeight: tip === t ? 700 : 400 }}>{t}</a>)}
        <span className="mu"> · {veri.toplam} aktif reklam{veri.sonTarih ? `, son tarama ${tarih(veri.sonTarih)}` : ''}</span>
      </p>

      {!veri.firsatlar.length && <div className="pn"><p>Henüz net bir niş fırsatı yok. Birkaç günlük veri birikince burada en iyi 5 niş çıkacak.</p></div>}
      {veri.firsatlar.map((f, i) => (
        <div className="pn" key={f.anahtar} style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
          {f.ornekGorsel ? <img src={f.ornekGorsel} alt="" width={64} height={64} style={{ objectFit: 'cover', borderRadius: 8, flexShrink: 0 }} /> : null}
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 18, fontWeight: 700 }}>{i + 1}. {f.ad}</div>
            <div className="sm" style={{ margin: '2px 0 6px' }}>{KARAR_AD[f.karar]} · fırsat puanı {f.firsat}</div>
            <div className="sm">
              <b>Kanıt:</b> {f.magaza} mağaza, {f.aktif} aktif reklam, en eskisi {f.enEskiGun} gündür yayında{f.yeni7 ? `, son 7 günde +${f.yeni7} yeni` : ''}.
            </div>
            <div className="sm">
              <b>Ne yap:</b> {f.tipEn || 'T-Shirt'}{f.stilEn ? ` · ${f.stilEn.toLowerCase()}` : ''}{f.vesileEn ? ` · ${f.vesileEn} için` : ''} — kendi özgün tasarımınla.
            </div>
            {f.magazaListesi.length > 0 && (
              <ol className="sm" style={{ margin: '8px 0 4px', paddingLeft: 18 }}>
                {f.magazaListesi.map(m => (
                  <li key={m.ad + m.alan} style={{ marginBottom: 3 }}>
                    {m.link
                      ? <a href={m.link} target="_blank" rel="noopener noreferrer">{m.alan || m.ad}</a>
                      : <span>{m.alan || m.ad}</span>}
                    <span className="mu"> · {m.reklam} reklam · {m.gun} gün</span>
                    {m.link && /\/products\//.test(m.link) ? <span className="mu"> · ürün sayfası</span> : null}
                  </li>
                ))}
              </ol>
            )}
            <div className="sm" style={{ marginTop: 4 }}><a href={`/pod?tema=${encodeURIComponent(f.anahtar)}${tip ? `&tip=${tip}` : ''}`}>Rakip reklamları gör →</a></div>
          </div>
        </div>
      ))}

      {kalabalik.length > 0 && (
        <p className="sm mu">🔴 Uzak dur (10+ mağaza): {kalabalik.map(k => k.ad).join(', ')}</p>
      )}

      <details className="pn">
        <summary style={{ cursor: 'pointer' }}>Tüm temalar ve detaylı tablolar</summary>
        <h3>🎯 Kime + ilgi alanı</h3>
        <Tablo satirlar={veri.kombolar} tip={tip} />
        {katlar.map(k => (
          <div key={k}>
            <h3>{KATEGORI_AD[k]}</h3>
            <Tablo satirlar={veri.temalar.filter(t => t.kat === k)} tip={tip} limit={10} />
          </div>
        ))}
      </details>

      <form action={podTara} className="satir"><button className="ghost">POD'u şimdi tara</button></form>
      <p className="sm mu">🟢 Şimdi gir: 2+ mağaza son 7 günde yeni reklam açıyor. 🔵 Kanıtlı: 30+ gündür 2+ mağazada yayında, henüz kalabalık değil. Genel temalar (anne, espri, isimli) niş olmadığı için listede yok; onlar tasarım stili olarak "Ne yap" satırında.</p>
    </>
  );
}
