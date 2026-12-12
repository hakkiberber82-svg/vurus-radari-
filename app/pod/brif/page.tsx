import { db } from '@/lib/db';
import { tarih } from '@/components/Ufak';
import { podGorselUret, podMagazayaGonder, podPrintfulTamamla, podUrunGonder } from '../../actions';
import { GonderButon } from '@/components/GonderButon';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export default async function Brif({ searchParams }: { searchParams: Promise<{ id?: string; mesaj?: string }> }) {
  const sp = await searchParams;
  const d = db();
  const { data: son } = await d.from('pod_brif').select('id,tema,tip,tarih').order('id', { ascending: false }).limit(20);
  const id = Number(sp.id || son?.[0]?.id || 0);
  const { data: b } = id ? await d.from('pod_brif').select('*').eq('id', id).maybeSingle() : { data: null as any };
  const ad = (t: string) => (t.includes(':') ? t.split(':')[1] : t);

  return (
    <>
      <p className="sm"><a href="/pod">← POD nişleri</a></p>
      <div className="baslik">
        <div>
          <h1>{b ? `Tasarım brifi: ${ad(b.tema)}` : 'Tasarım brifleri'}</h1>
          <p>Yapay zekânın bu niş için önerdiği özgün tasarım fikirleri ve Almanca sloganlar. Beğendiğin fikrin baskıya hazır görselini üretebilirsin.</p>
        </div>
      </div>
      {sp.mesaj && <p className="bilgi">{sp.mesaj}</p>}
      {!b && <div className="pn">Henüz brif yok. POD sayfasında bir nişin altındaki "Tasarım brifi üret" düğmesine bas.</div>}
      {b && (
        <div className="nisler">
          {(b.fikirler || []).map((f: any, i: number) => {
            const g = b.gorseller?.[i];
            return (
              <article className="nis" key={i} id={`f${i}`}>
                {g ? <a href={g} target="_blank" rel="noopener noreferrer" style={{ background: 'repeating-conic-gradient(#E1E7EF 0 25%, #fff 0 50%) 0 0/20px 20px' }}><img src={g} alt={f.slogan} style={{ width: '100%', aspectRatio: '1/1', objectFit: 'contain' }} /></a> : null}
                <div className="nis-ic">
                  <span className="karar">{f.urun || b.tip || 'T-Shirt'}</span>
                  {f.format && <div className={`dert ${f.guven === 'yüksek' ? 'iyi' : ''}`}><b>🏆 {f.format}</b> · güven: {f.guven}<small> · {f.kanit}</small></div>}
                  <div style={{ font: '700 30px/1.1 var(--display)' }}>„{f.slogan}”</div>
                  <div className="sm mu">{f.ceviri}</div>
                  <h3>{f.ad}</h3>
                  <p className="sm" style={{ margin: 0 }}>{f.konsept}</p>
                  <div className="yap"><b>Stil:</b> {f.stil}<br /><b>Renkler:</b> {f.renkler}</div>
                  <form action={podGorselUret}>
                    <input type="hidden" name="id" value={b.id} /><input type="hidden" name="i" value={i} />
                    <GonderButon className={g ? 'ghost' : ''} bekleme="Görsel üretiliyor…|30–60 saniye sürer.">{g ? 'Yeniden üret' : 'Baskı görselini üret'} (~0,05 $)</GonderButon>
                  </form>
                  {b.gorseller?.[`b_${i}`] && (
                    <div className="sm" style={{ marginTop: 6 }}>
                      👫 Partnerlook: 2. motif ({(b.gorseller[`motiv_${i}`] || [])[1]})
                      <a href={b.gorseller[`b_${i}`]} target="_blank" rel="noopener noreferrer" style={{ display: 'block', background: 'repeating-conic-gradient(#E1E7EF 0 25%, #fff 0 50%) 0 0/20px 20px', marginTop: 4 }}><img src={b.gorseller[`b_${i}`]} alt="2. motif" style={{ width: '50%', aspectRatio: '1/1', objectFit: 'contain' }} /></a>
                    </div>
                  )}
                  {g && <a className="sm" href={g} download style={{ fontWeight: 600 }}>PNG'yi indir</a>}
                  {g && (
                    <form action={podMagazayaGonder} style={{ marginTop: 8 }}>
                      <input type="hidden" name="id" value={b.id} /><input type="hidden" name="i" value={i} />
                      <select name="renk" defaultValue="koyu" style={{ marginBottom: 6, width: '100%' }}>
                        <option value="koyu">Koyu hoodie (siyah, lacivert, antrasit): açık renkli baskı için</option>
                        <option value="acik">Açık hoodie (beyaz, gri, kum): koyu renkli baskı için</option>
                      </select>
                      <select name="yer" defaultValue="back" style={{ marginBottom: 6, width: '100%' }}>
                        <option value="back">Sırt baskısı (Rückendruck): rakiplerin kazanan formatı</option>
                        <option value="front">Ön baskı (göğüs)</option>
                      </select>
                      <label className="sm" style={{ display: 'block', marginBottom: 6 }}>
                        <input type="checkbox" name="cocuk" value="1" defaultChecked={!!b.gorseller?.[`b_${i}`]} /> Çocuk bedenleri de ekle (Papa & Kind / aile kombini)
                      </label>
                      <GonderButon className={b.gorseller?.[`urun_${i}`] ? 'ghost' : ''} bekleme="Hoodie hazırlanıyor…|Mockup + Shopify + Printful, 1–2 dakika sürer.">{b.gorseller?.[`urun_${i}`] ? '👕 Yeni tasarımla tekrar ekle (eski taslağı Shopify\'da sil)' : "👕 Trendvo'ya hoodie olarak ekle"}</GonderButon>
                    </form>
                  )}
                  {g && (
                    <details style={{ marginTop: 8 }}>
                      <summary className="sm" style={{ fontWeight: 600, cursor: 'pointer' }}>☕ Başka ürün olarak da ekle: T-Shirt, Tasse, Poster</summary>
                      <form action={podUrunGonder} style={{ marginTop: 6 }}>
                        <input type="hidden" name="id" value={b.id} /><input type="hidden" name="i" value={i} />
                        <select name="tip" defaultValue="tshirt" style={{ marginBottom: 6, width: '100%' }}>
                          <option value="tshirt">👕 T-Shirt (29,99 €)</option>
                          <option value="tasse">☕ Tasse, 330 / 440 ml (19,99 / 22,99 €)</option>
                          <option value="poster">🖼️ Poster, 21×30 / 30×40 / 50×70 cm (19,99–34,99 €)</option>
                        </select>
                        <select name="renk" defaultValue="koyu" style={{ marginBottom: 6, width: '100%' }}>
                          <option value="koyu">T-Shirt koyu (siyah, lacivert, gri): açık renkli baskı için</option>
                          <option value="acik">T-Shirt açık (beyaz, gri, kum): koyu renkli baskı için</option>
                        </select>
                        <select name="yer" defaultValue="front" style={{ marginBottom: 6, width: '100%' }}>
                          <option value="front">T-Shirt ön baskı</option>
                          <option value="back">T-Shirt sırt baskısı</option>
                        </select>
                        <p className="sm mu" style={{ margin: '0 0 6px' }}>Tasse ve Poster'de renk ve baskı yeri seçimi kullanılmaz. Tasse beyaz olduğu için koyu renkli baskılar en iyi sonucu verir.</p>
                        <GonderButon className="ghost" bekleme="Ürün hazırlanıyor…|Mockup + Shopify + Printful, 1–2 dakika sürer.">➕ Trendvo'ya ekle (taslak)</GonderButon>
                      </form>
                      {(['tshirt', 'tasse', 'poster'] as const).filter(t => b.gorseller?.[`urun_${t}_${i}`]).map(t => (
                        <div key={t} className="sm" style={{ marginTop: 6 }}>
                          ✅ {t === 'tshirt' ? 'T-Shirt' : t === 'tasse' ? 'Tasse' : 'Poster'} taslağı: <a href={b.gorseller[`urun_${t}_${i}`]} target="_blank" rel="noopener noreferrer" style={{ fontWeight: 600 }}>Shopify'da aç</a>
                          <form action={podPrintfulTamamla} style={{ marginTop: 4 }}>
                            <input type="hidden" name="id" value={b.id} /><input type="hidden" name="i" value={i} /><input type="hidden" name="pid" value={b.gorseller[`pid_${t}_${i}`] || ''} />
                            <GonderButon className="ghost" bekleme="Kontrol ediliyor…">🔗 Printful bağlantısını tamamla</GonderButon>
                          </form>
                        </div>
                      ))}
                    </details>
                  )}
                  {b.gorseller?.[`urun_${i}`] && (
                    <div className="sm" style={{ marginTop: 8 }}>
                      ✅ Trendvo'da taslak: <a href={b.gorseller[`urun_${i}`]} target="_blank" rel="noopener noreferrer" style={{ fontWeight: 600 }}>Shopify'da aç</a>
                      <form action={podPrintfulTamamla} style={{ marginTop: 6 }}>
                        <input type="hidden" name="id" value={b.id} /><input type="hidden" name="i" value={i} /><input type="hidden" name="pid" value={b.gorseller[`pid_${i}`] || ''} />
                        <GonderButon className="ghost" bekleme="Kontrol ediliyor…">🔗 Printful bağlantısını tamamla</GonderButon>
                      </form>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
      <p className="not">Yazıları üretilen görselde mutlaka kontrol et; yapay zekâ harfleri bazen yanlış yazar. Satıştan önce sloganı DPMA/EUIPO marka kayıtlarında ara (tescilli bir slogan olmasın).</p>
      {son && son.length > 1 && (
        <div className="pn">
          <h2 style={{ marginTop: 0 }}>Önceki brifler</h2>
          <ul className="rakip">{son.map((x: any) => <li key={x.id}><a href={`/pod/brif?id=${x.id}`}>{ad(x.tema)}{x.tip ? `, ${x.tip}` : ''}</a><span>{tarih(x.tarih)}</span></li>)}</ul>
        </div>
      )}
    </>
  );
}
