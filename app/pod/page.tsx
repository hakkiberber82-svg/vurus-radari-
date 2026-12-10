import { KATEGORI_AD, Kategori, TemaSatiri, temaIstatistikleri, temaReklamlari, podMu } from '@/lib/pod';
import { tarih } from '@/components/Ufak';
import { podBrifUret, podTara, podAbdTara, podFormatUret, podGrupIslem } from '../actions';
import { podAbdSon } from '@/lib/podAbd';
import { GonderButon } from '@/components/GonderButon';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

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
  // Sekme sayıları: her ürün tipinde kaç aktif POD reklamı var
  const { db } = await import('@/lib/db');
  const { data: tumHam } = await db().from('pod_reklamlar').select('*').eq('ulke', ulke).eq('aktif', true).limit(5000);
  // Sayılar ve galeri, temalarla aynı POD filtresinden geçer (sekme sayısı ile liste tutarlı olsun)
  const tum = (tumHam || []).filter((r: any) => podMu(`${r.baslik || ''} ${r.metin || ''}`, r.link_url));
  const tipSay: Record<string, number> = { hepsi: tum.length };
  for (const x of tum) tipSay[x.urun_tipi] = (tipSay[x.urun_tipi] || 0) + 1;
  const gunOnce = (d?: string | null) => (d ? Math.floor((Date.now() - Date.parse(d)) / 86_400_000) : 0);
  // 🚀 Ölçeklenen tasarımlar: aynı ürün sayfasına (aynı tasarım) giden reklamlar gruplanır.
  // Sinyal: satıcı aynı tasarıma çok reklam varyantı açıyor + erişim büyüyor + uzun süredir yayında.
  const tasarimAnahtari = (r: any) => { try { const u = new URL(r.link_url); const y = u.pathname.replace(/\/$/, ''); return /\/products\//.test(y) ? `${u.hostname}${y}` : null; } catch { return null; } };
  const gruplar = new Map<string, any[]>();
  for (const r of tum.filter((r: any) => !tip || r.urun_tipi === tip)) { const k = tasarimAnahtari(r); if (k) gruplar.set(k, [...(gruplar.get(k) || []), r]); }
  const olcek = [...gruplar].map(([k, rs]) => {
    const erisim = rs.reduce((t, r) => t + (Number(r.eu_erisim) || 0), 0);
    const onceki = rs.reduce((t, r) => t + (Number(r.onceki_erisim ?? r.eu_erisim) || 0), 0);
    const varyant = rs.reduce((t, r) => t + (Number(r.kopya) || 1), 0);
    const enEski = Math.max(...rs.map((r: any) => gunOnce(r.start_date)));
    const yeni7 = rs.filter((r: any) => gunOnce(r.start_date) <= 7).length;
    const artis = onceki ? Math.round((erisim - onceki) / onceki * 100) : null;
    const puan = varyant * 10 + yeni7 * 8 + Math.min(40, enEski) + (artis && artis > 0 ? Math.min(40, artis) : 0) + Math.min(30, Math.log10(Math.max(1, erisim)) * 5);
    return { k, rs, erisim, varyant, enEski, yeni7, artis, puan, gorsel: rs.find((r: any) => r.gorsel_url)?.gorsel_url, magaza: rs[0].alan_adi || rs[0].page_name, link: rs[0].link_url };
  }).filter(g => g.varyant >= 2).sort((a, b) => b.puan - a.puan).slice(0, 8);
  const galeri = tum.filter((r: any) => !tip || r.urun_tipi === tip).filter((r: any) => r.gorsel_url)
    .sort((a: any, b: any) => String(a.start_date || '9').localeCompare(String(b.start_date || '9'))).slice(0, 24);

  if (sp.tema) {
    const reklamlar = await temaReklamlari(ulke, sp.tema, tip);
    const ad = sp.tema.includes(':') ? sp.tema.split(':')[1] : sp.tema;
    const mag = new Set(reklamlar.map((r: any) => r.alan_adi || r.page_name));
    return (
      <>
        <p><a href={filtre(tip)}>← POD Radarı</a></p>
        <h1>👕 {ad}</h1>
        <p className="sm">🎨 Radarda bulunan kişiselleştirilmiş/baskılı ürünler (Tasse, Poster, T-Shirt…) artık ayrı listede: <a href="/?asama=pod">Radar → POD'a uygun</a></p>
        <p className="sm mu">{reklamlar.length} aktif reklam · {mag.size} mağaza · {reklamlar.filter((r: any) => r.start_date && Date.now() - Date.parse(r.start_date) >= 30 * 86_400_000).length} tanesi 30+ gündür yayında{tip ? ` · sadece ${tip}` : ''}</p>
        <div className="satir" style={{ margin: '8px 0 12px', gap: 10, flexWrap: 'wrap' }}>
          <form action={podFormatUret}><input type="hidden" name="tema" value={sp.tema} /><input type="hidden" name="tip" value={tip || ''} /><GonderButon bekleme="Kazanan formatlar analiz ediliyor…|En uzun süredir yayında olan reklamlar inceleniyor, 30–60 saniye.">🏆 Kazanan formatları bul + özgün tasarım</GonderButon></form>
          <form action={podBrifUret}><input type="hidden" name="tema" value={sp.tema} /><input type="hidden" name="tip" value={tip || ''} /><GonderButon className="ghost" bekleme="Fikirler üretiliyor…|Claude 6 özgün tasarım fikri yazıyor, 20–60 saniye.">Serbest tasarım brifi</GonderButon></form>
        </div>
        <p className="sm">Sıralama: <b>en uzun süredir yayında olan önce.</b> Bir reklam 30+ gündür kapanmadıysa satıcıya para kazandırıyor demektir (✅ Kanıtlı). Son 7 günde başlayanlar sadece test (🧪), henüz bir şey kanıtlamaz.</p>
        <p className="uyari sm">Bu reklamlar TEMA kanıtıdır. Tasarımları, sözleri ve fotoğrafları kopyalama; aynı kitleye kendi özgün tasarımını yap.</p>
        <div className="pn">
          <table>
            <thead><tr><th></th><th>Yayında</th><th>Mağaza</th><th>Ürün</th><th>Metin</th><th></th></tr></thead>
            <tbody>{reklamlar.slice(0, 80).map((r: any) => (
              <tr key={r.ad_archive_id}>
                <td>{r.gorsel_url ? <img src={r.gorsel_url} alt="" width={56} height={56} style={{ objectFit: 'cover', borderRadius: 6 }} /> : null}</td>
                <td className="sm">{(() => { const g = r.start_date ? Math.floor((Date.now() - Date.parse(r.start_date)) / 86_400_000) : null; return <><b>{g ?? '–'} gün</b>{g != null && <div>{g >= 30 ? '✅ Kanıtlı' : g >= 14 ? '🟡 Tutuyor' : g >= 7 ? '⏳ İzle' : '🧪 Test'}</div>}<div className="mu">{tarih(r.start_date)}</div></>; })()}</td>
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
  const bg = (u?: string | null) => (u ? { backgroundImage: `url("${u.replace(/"/g, '%22')}")` } : undefined);
  const KARAR_KISA: Record<string, string> = { simdi: 'Şimdi gir', kanitli: 'Kanıtlı, gir', kalabalik: 'Kalabalık', izle: 'İzle' };
  return (
    <>
      <div className="baslik">
        <div>
          <h1>Tişört ve hoodie nişleri</h1>
          <p>Almanya'da reklamı dönen POD temaları. Uzun süredir satan ama henüz kalabalık olmayan nişler önde.</p>
        </div>
        <div className="ulke" aria-label="Ürün tipi">
          <a href={filtre(null)} className={tip ? '' : 'on'}>Hepsi <b>{tipSay.hepsi}</b></a>
          {TIPLER.map(t => <a key={t} href={filtre(t)} className={tip === t ? 'on' : ''}>{t} <b>{tipSay[t] || 0}</b></a>)}
        </div>
      </div>
      {sp.mesaj && <p className="bilgi">{sp.mesaj}</p>}
      <p className="sm mu" style={{ marginTop: -6 }}>{tip ? <b>Sadece {tip}: </b> : null}{veri.toplam} aktif POD reklamı{veri.sonTarih ? `, son tarama ${tarih(veri.sonTarih)}` : ''}.</p>

      <div className="pn">
        <h2 style={{ marginTop: 0 }}>🚀 Ölçeklenen tasarımlar <span className="mu sm">· satıcı aynı tasarıma para basıyor</span></h2>
        {!olcek.length ? <p className="sm mu">Henüz aynı tasarıma birden çok reklam açan satıcı yok.</p> : (
          <div className="pod-galeri">
            {olcek.map(g => (
              <div key={g.k} className="pod-k">
                <a href={String(g.link || '').split('?')[0]} target="_blank" rel="noopener noreferrer" style={{ display: 'contents', color: 'inherit' }}>
                  <span className="pod-g" style={g.gorsel ? { backgroundImage: `url("${String(g.gorsel).replace(/"/g, '%22')}")` } : undefined} />
                  <b>{g.varyant} reklam{g.yeni7 ? ` · +${g.yeni7} yeni` : ''}</b>
                  <small>{g.enEski} gün{g.erisim ? ` · ${(g.erisim / 1000).toFixed(g.erisim >= 10000 ? 0 : 1)}B erişim` : ''}{g.artis ? ` · ${g.artis > 0 ? '+' : ''}${g.artis}%` : ''}</small>
                  <small>{g.magaza}</small>
                </a>
                <form action={podGrupIslem}><input type="hidden" name="ids" value={g.rs.map((r: any) => r.ad_archive_id).join(',')} /><input type="hidden" name="tip" value={tip || ''} /><input type="hidden" name="mod" value="tasarla" /><GonderButon className="mini" bekleme="Tasarlanıyor…|30–60 sn">🎨 Bu nişe benzer tasarla</GonderButon></form>
                <form action={podGrupIslem}><input type="hidden" name="ids" value={g.rs.map((r: any) => r.ad_archive_id).join(',')} /><input type="hidden" name="tip" value={tip || ''} /><input type="hidden" name="mod" value="olcekle" /><GonderButon className="mini ghost" bekleme="Ölçekleniyor…|30–60 sn">🚀 Başka nişlere uyarla</GonderButon></form>
              </div>))}
          </div>
        )}
        <p className="sm"><b>🎨 Bu nişe benzer tasarla:</b> aynı kitleye, kazanan formatta özgün tasarım fikirleri. <b>🚀 Başka nişlere uyarla:</b> aynı kazanan formatı 6 komşu nişe taşı (ör. iş esprisi → elektrikçi, hemşire, kamyoncu…). İkisinde de slogan ve çizim özgün, kopya yok.</p>
        <p className="sm mu">Bir satıcı aynı tasarım için çok sayıda reklam varyantı açıyor, yenilerini ekliyor ve erişim büyüyorsa o tasarım satıyor demektir; kaybedene kimse para basmaz. Erişim artışı her sabahki taramayla birikir.</p>
      </div>
      <div className="pn">
        <h2 style={{ marginTop: 0 }}>{tip ? `${tip} reklamları` : 'Tüm POD reklamları'} <span className="mu sm">· en uzun süredir yayında olan önce</span></h2>
        {!galeri.length ? <p className="sm mu">Bu tipte görselli reklam yok.</p> : (
          <div className="pod-galeri">
            {galeri.map((r: any) => { const g = gunOnce(r.start_date); return (
              <a key={r.ad_archive_id} href={`https://www.facebook.com/ads/library/?id=${r.ad_archive_id}`} target="_blank" rel="noopener noreferrer" className="pod-k">
                <span className="pod-g" style={{ backgroundImage: `url("${String(r.gorsel_url).replace(/"/g, '%22')}")` }} />
                <b>{g} gün {g >= 30 ? '✅' : g >= 14 ? '🟡' : g >= 7 ? '⏳' : '🧪'}</b>
                <small>{r.alan_adi || r.page_name}</small>
              </a>); })}
          </div>
        )}
        <p className="sm mu">✅ 30+ gün kanıtlı · 🟡 14+ tutuyor · ⏳ 7+ izle · 🧪 test. Tasarımı kopyalama; tema ve formatı incele.</p>
      </div>
      <AbdTemalari />
      {!veri.firsatlar.length && <div className="pn">Henüz net bir niş yok. Birkaç günlük veri birikince en iyi 5 niş burada çıkar.</div>}
      <div className="nisler">
        {veri.firsatlar.map((f, i) => {
          const g = f.gorseller.length ? f.gorseller : f.ornekGorsel ? [f.ornekGorsel] : [];
          return (
            <article className="nis" key={f.anahtar}>
              <div className={`mozaik${g.length < 2 ? ' tek' : ''}`}>
                <div style={bg(g[0])} />
                {g.length >= 2 && <div style={bg(g[1])} />}
                {g.length >= 2 && <div style={bg(g[2] || g[0])} />}
                <span className="sira">{i + 1}</span>
              </div>
              <div className="nis-ic">
                <h3 style={{ fontSize: 24 }}>{f.ad}</h3>
                <span className={`karar ${f.karar}`}>{KARAR_KISA[f.karar]}</span>
                <div className="olcu">
                  <div><b>{f.magaza}</b><span>mağaza</span></div>
                  <div><b>{f.aktif}</b><span>reklam</span>{f.yeni7 ? <div className="art">+{f.yeni7} bu hafta</div> : null}</div>
                  <div><b>{f.enEskiGun}</b><span>gündür satıyor</span></div>
                </div>
                <div className="yap"><b>Ne yap:</b> {f.tipEn || 'T-Shirt'}{f.stilEn ? `, ${f.stilEn.toLowerCase()}` : ''}{f.vesileEn ? `, ${f.vesileEn} için` : ''}. Kendi özgün tasarımınla.</div>
                {f.magazaListesi.length > 0 && (
                  <ul className="rakip" aria-label="Rakip mağazalar">
                    {f.magazaListesi.map(m => (
                      <li key={m.ad + m.alan}>
                        {m.link ? <a href={m.link} target="_blank" rel="noopener noreferrer">{m.alan || m.ad} ↗</a> : <b>{m.alan || m.ad}</b>}
                        <span>{m.reklam} reklam, {m.gun} gün</span>
                      </li>
                    ))}
                  </ul>
                )}
                <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                  <form action={podBrifUret}><input type="hidden" name="tema" value={f.anahtar} /><input type="hidden" name="tip" value={tip || ''} /><GonderButon bekleme="Fikirler üretiliyor…">Tasarım brifi üret</GonderButon></form>
                  <a className="sm" style={{ fontWeight: 600 }} href={`/pod?tema=${encodeURIComponent(f.anahtar)}${tip ? `&tip=${tip}` : ''}`}>Reklamları gör</a>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {kalabalik.length > 0 && <p className="uyari" style={{ marginTop: 18 }}>Uzak dur, 10'dan fazla mağaza var: {kalabalik.map(k => k.ad).join(', ')}</p>}

      <details className="pn" style={{ marginTop: 18 }}>
        <summary>Tüm temalar ve tablolar</summary>
        <h2>Kime ve ilgi alanı</h2>
        <Tablo satirlar={veri.kombolar} tip={tip} />
        {katlar.map(k => (
          <div key={k}>
            <h2>{KATEGORI_AD[k]}</h2>
            <Tablo satirlar={veri.temalar.filter(t => t.kat === k)} tip={tip} limit={10} />
          </div>
        ))}
      </details>

      <form action={podTara} className="satir"><button className="ghost">POD'u şimdi tara</button></form>
      <p className="not">Şimdi gir: 2 veya daha fazla mağaza son 7 günde yeni reklam açıyor. Kanıtlı: 30 günden uzun süredir birden fazla mağazada yayında, henüz kalabalık değil. Reklamlar tema kanıtıdır; tasarım, söz ve fotoğraf kopyalanmaz.</p>
    </>
  );
}

// 🇺🇸→🇩🇪 ABD'de yükselen, Almanya'da az olan POD temaları (haftalık)
async function AbdTemalari() {
  const v = await podAbdSon().catch(() => ({ firsatlar: [], tarih: null, durum: null }));
  return (
    <div className="pn">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <h2 style={{ margin: 0 }}>🇺🇸→🇩🇪 Fırsat temaları</h2>
        <form action={podAbdTara}><GonderButon className="ghost" bekleme="Başlatılıyor…|ABD POD reklamları taranıyor; temalar 10–15 dakikada gelir.">Şimdi ABD POD tara</GonderButon></form>
      </div>
      <p className="sm mu">ABD'de birden fazla mağazanın reklamını yaptığı ama Almanya'da az ya da hiç reklamı olmayan temalar. Haftada bir (cuma) güncellenir{v.tarih ? `, son: ${tarih(v.tarih)}` : ''}{v.durum && v.durum !== 'bitti' && v.durum !== 'hata' ? ' · şu an taranıyor…' : ''}. Tasarım kopyalanmaz: sloganlar Almanca ve özgündür.</p>
      {!v.firsatlar.length ? <p className="sm">Henüz ABD taraması yok. Butona bas, 10–15 dakika sonra burada çıkar.</p> : (
        <table>
          <thead><tr><th>Tema</th><th>🇺🇸 Mağaza</th><th>🇺🇸 Reklam</th><th>🇩🇪 Reklam</th><th>Almanca slogan fikirleri</th></tr></thead>
          <tbody>{v.firsatlar.map(f => (
            <tr key={f.anahtar}>
              <td><b>{f.ad}</b>{f.abdYeni7 ? <div className="sm mu">+{f.abdYeni7} bu hafta</div> : null}</td>
              <td>{f.abdMagaza}</td><td>{f.abdReklam}</td>
              <td>{f.deReklam ? f.deReklam : <span className="tag t-ok">0 – boşluk</span>}</td>
              <td className="sm">{f.sloganlar.length ? <ul style={{ margin: 0, paddingLeft: 16 }}>{f.sloganlar.map(x => <li key={x}>„{x}”</li>)}</ul> : '–'}{f.not ? <div className="mu">{f.not}</div> : null}</td>
            </tr>))}
          </tbody>
        </table>
      )}
    </div>
  );
}
