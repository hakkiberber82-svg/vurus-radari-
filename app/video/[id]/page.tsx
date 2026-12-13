import { videoPaketi } from '@/lib/video';
import { urunlerimIslem } from '../../actions';
import { GonderButon } from '@/components/GonderButon';

export const dynamic = 'force-dynamic';

export default async function VideoSayfa({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const urunId = `gid://shopify/Product/${id}`;
  const p = await videoPaketi(urunId).catch(() => null);
  const uretiliyor = p?.durum === 'uretiliyor' && Date.now() - Date.parse(p.tarih) < 8 * 60_000;
  return (
    <>
      {uretiliyor && <meta httpEquiv="refresh" content="20" />}
      <h1>🎬 Video paketi</h1>
      <p className="mu"><a href="/urunlerim">← Ürünlerim</a>{p?.baslik ? ` · ${p.baslik}` : ''}</p>
      {!p && <p>Bu ürün için henüz video paketi yok.</p>}
      {p?.mesaj && <p className="bilgi">{uretiliyor ? '⏳ ' : ''}{p.mesaj}{uretiliyor ? ' Sayfa 20 saniyede bir kendiliğinden yenilenir.' : ''}</p>}
      <form action={urunlerimIslem} style={{ margin: '0 0 14px' }}>
        <input type="hidden" name="id" value={urunId} /><input type="hidden" name="islem" value="video" />
        <GonderButon className={p ? 'ghost' : ''} bekleme="Başlatılıyor…">{p ? '🔄 Yeniden üret (~5 €)' : '🎬 Video paketi üret (~5 €)'}</GonderButon>
      </form>

      {p && p.klipler.length > 0 && (
        <section className="pn" style={{ padding: '14px 16px' }}>
          <h2 style={{ margin: '0 0 4px' }}>Yapay zekâ klipleri</h2>
          <p className="mu sm" style={{ margin: '0 0 10px' }}>Gerçek ürün fotoğrafından 5 sn'lik dikey klipler. İndir, CapCut'ta senaryonun sahnelerine koy. TikTok/Instagram'da paylaşırken <b>"KI-generiert" (AI-generated) etiketini aç</b>. Kendi çektiğin gerçek video her zaman daha güvenilir görünür; klipleri ara sahne olarak kullan.</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(150px,1fr))', gap: 10 }}>
            {p.klipler.map((k, i) => (
              <div key={i}>
                {k.url ? <video src={k.url} controls playsInline muted loop style={{ width: '100%', aspectRatio: '9/16', borderRadius: 10, background: '#000' }} />
                  : <div style={{ aspectRatio: '9/16', borderRadius: 10, background: '#eef1f6', display: 'grid', placeItems: 'center', padding: 8, textAlign: 'center' }}><small>{k.durum === 'hata' ? `❌ ${k.hata}` : '⏳ üretiliyor'}</small></div>}
                {k.url && <a className="chip" href={k.url} download style={{ marginTop: 4, display: 'inline-block' }}>⬇️ İndir</a>}
              </div>
            ))}
          </div>
        </section>
      )}

      {p && p.senaryolar.length > 0 && (
        <section className="pn" style={{ padding: '14px 16px' }}>
          <h2 style={{ margin: '0 0 4px' }}>{p.senaryolar.length} senaryo</h2>
          <p className="mu sm" style={{ margin: '0 0 10px' }}>Her biri farklı bir kanca. Hepsini çek: hangisinin tuttuğunu izlenme ve "Kommentiere"-yorumları söyler. Kanıt: 20–30 bin izlenme ve 10+ satın alma yorumu.</p>
          {p.senaryolar.map((s, i) => {
            const ses = p.sesler.find(x => x.senaryo === i);
            return (
              <details key={i} className="pn" style={{ padding: '10px 14px', marginBottom: 8 }} open={i === 0}>
                <summary style={{ cursor: 'pointer', fontWeight: 700 }}>{i + 1}. {s.baslik}</summary>
                <p style={{ margin: '8px 0' }}><b>Kanca:</b> {s.kanca}</p>
                <ol className="sm" style={{ paddingLeft: 18, margin: '0 0 8px' }}>
                  {s.sahneler.map((x, n) => <li key={n}><b>{x.sn}</b> · {x.goruntu}{x.yazi ? <> · <i>Ekranda: „{x.yazi}"</i></> : null}</li>)}
                </ol>
                <p className="sm" style={{ margin: '0 0 6px' }}><b>Seslendirme:</b> {s.seslendirme}</p>
                {ses && <audio src={ses.url} controls style={{ width: '100%', margin: '4px 0' }} />}
                <p className="sm" style={{ margin: 0 }}><b>Kapanış:</b> Kommentiere „{s.kelime}" · <b>Müzik:</b> {s.muzik}</p>
              </details>
            );
          })}
        </section>
      )}
    </>
  );
}
