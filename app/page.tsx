import { db } from '@/lib/db';
import { aktifUlkeler, ULKELER } from '@/lib/config';
import { ASAMA, Cizgi, PuanCubugu, para, sayiYaz, tarih } from '@/components/Ufak';
import { favoriDegistir } from './actions';

export const dynamic = 'force-dynamic';

const SIRA = ['peron', 'isiniyor', 'izleniyor', 'kalkti', 'bitti'];

export default async function Radar({ searchParams }: { searchParams: Promise<{ ulke?: string; asama?: string; kural?: string }> }) {
  const sp = await searchParams;
  const ulkeler = aktifUlkeler();
  const ulke = (sp.ulke || ulkeler[0]?.kod || 'DE').toUpperCase();
  const asama = sp.asama || 'aktif';
  const kuralDisiGoster = sp.kural === '1';
  let d: ReturnType<typeof db>;
  try { d = db(); } catch (e: any) {
    return <div className="pn"><p className="uyari">{String(e?.message || e)}</p></div>;
  }

  const { data: hepsi } = await d.from('urunler').select('*').eq('ulke', ulke).order('puan', { ascending: false }).limit(400);
  const urunler = (hepsi || []).filter((u: any) => kuralDisiGoster || !u.kural_disi);
  const sayac: Record<string, number> = {};
  for (const u of urunler) sayac[u.asama] = (sayac[u.asama] || 0) + 1;
  const goster = urunler
    .filter((u: any) => asama === 'aktif' ? ['peron', 'isiniyor'].includes(u.asama) : asama === 'favori' ? u.favori : u.asama === asama)
    .sort((a: any, b: any) => SIRA.indexOf(a.asama) - SIRA.indexOf(b.asama) || b.puan - a.puan)
    .slice(0, 120);

  const anahtarlar = goster.map((u: any) => u.anahtar);
  const { data: gecmis } = anahtarlar.length
    ? await d.from('urun_gecmisi').select('anahtar,tarih,aktif_reklam').in('anahtar', anahtarlar).gte('tarih', new Date(Date.now() - 14 * 86_400_000).toISOString().slice(0, 10)).order('tarih').limit(1000)
    : { data: [] as any[] };
  const seri = new Map<string, number[]>();
  for (const g of gecmis || []) (seri.get(g.anahtar) || seri.set(g.anahtar, []).get(g.anahtar)!).push(g.aktif_reklam);

  const { data: son } = await d.from('taramalar').select('*').eq('ulke', ulke).eq('platform', 'meta').order('basladi', { ascending: false }).limit(1);
  const t = son?.[0];
  const link = (a: string) => `/?ulke=${ulke}&asama=${a}${kuralDisiGoster ? '&kural=1' : ''}`;

  return (
    <>
      <h1>{ULKELER[ulke]?.ad || ulke} · kazanmaya başlayan Shopify ürünleri</h1>
      <p className="sm mu">
        Son tarama: {t ? `${tarih(t.basladi)} · ${t.durum}${t.ozet ? ` · ${t.ozet.reklam} reklam, ${t.ozet.shopify_reklam} Shopify` : ''}` : 'henüz yok'}
        {ulkeler.length > 1 && <> · Ülke: {ulkeler.map(u => <a key={u.kod} href={`/?ulke=${u.kod}`} style={{ marginLeft: 6 }}>{u.kod}</a>)}</>}
      </p>
      <div className="ozet">
        <a href={link('peron')} className={asama === 'peron' ? 'on' : ''}><b>{sayac.peron || 0}</b>🟢 Peronda</a>
        <a href={link('isiniyor')} className={asama === 'isiniyor' ? 'on' : ''}><b>{sayac.isiniyor || 0}</b>🟡 Isınıyor</a>
        <a href={link('kalkti')} className={asama === 'kalkti' ? 'on' : ''}><b>{sayac.kalkti || 0}</b>🔴 Kalktı</a>
        <a href={link('favori')} className={asama === 'favori' ? 'on' : ''}><b>{urunler.filter((u: any) => u.favori).length}</b>⭐ Favoriler</a>
      </div>
      <p className="sm">
        <a href={link('aktif')}>Peron + ısınan</a> · <a href={link('izleniyor')}>İzlenen ({sayac.izleniyor || 0})</a> · <a href={link('bitti')}>Testi bitenler ({sayac.bitti || 0})</a> ·{' '}
        <a href={`/?ulke=${ulke}&asama=${asama}${kuralDisiGoster ? '' : '&kural=1'}`}>{kuralDisiGoster ? 'Kural dışıları gizle' : 'Kural dışıları da göster'}</a>
      </p>
      {!goster.length && <div className="pn mu">Bu filtrede ürün yok. İlk taramadan sonra burası dolar; ısınan ürünler 4. gününde perona geçer.</div>}
      <div className="liste">
        {goster.map((u: any) => {
          const [ad, cls] = ASAMA[u.asama] || ['?', ''];
          return (
            <article className="kart" key={u.anahtar}>
              <div className="bas">
                {u.gorsel_url ? <img src={u.gorsel_url} alt="" loading="lazy" /> : <div style={{ width: 72, height: 72, borderRadius: 10, background: 'var(--pn2)' }} />}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <span className={`tag ${cls}`}>{ad}</span>{u.kural_disi && <span className="tag t-bad">Kural dışı: {u.kural_disi}</span>}{u.satis_hizi && u.satis_hizi !== 'bilinmiyor' ? <span className={`tag ${u.satis_hizi === 'hizlaniyor' ? 't-ok' : u.satis_hizi === 'yavasliyor' ? 't-bad' : ''}`}>{u.satis_hizi === 'hizlaniyor' ? '🚀 Satış hızlanıyor' : u.satis_hizi === 'yavasliyor' ? '📉 Yavaşlıyor' : '➖ Sabit'}</span> : null}
                  <h3><a href={`/urun/${encodeURIComponent(u.anahtar)}`} style={{ color: 'var(--tx)' }}>{u.ad}</a></h3>
                </div>
                <div style={{ textAlign: 'right' }}><div className="puan">{u.puan}</div><div className="sm mu">puan</div></div>
              </div>
              <PuanCubugu d={u.puan_detay} />
              <dl className="dl">
                <dt>Mağaza</dt><dd>{u.magaza_sayisi} · {(u.magazalar || []).join(', ')}</dd>
                <dt>Aktif reklam</dt><dd>{u.aktif_reklam}{u.platformlar?.tiktok ? ` (Meta ${u.platformlar.meta || 0} · TikTok ${u.platformlar.tiktok})` : ''} (son 7 gün: {u.son7}){u.reklam_artis != null && u.reklam_artis !== 0 ? ` · ${u.reklam_artis > 0 ? '+' : ''}${u.reklam_artis} dünden` : ''}</dd>
                <dt>İlk reklam</dt><dd>{tarih(u.ilk_reklam)}{u.eklendi ? ` · mağazaya eklendi ${tarih(u.eklendi)}` : ''}</dd>
                <dt>Rakip fiyatı</dt><dd>{para(u.fiyat)}{u.eski_fiyat ? <span className="mu"> (üstü çizili {para(u.eski_fiyat)})</span> : null}</dd>
                {u.tt_begeni != null && <><dt>TikTok</dt><dd>❤️ {sayiYaz(u.tt_begeni)} beğeni{u.tt_ctr != null ? ` · CTR %${(Number(u.tt_ctr) * (Number(u.tt_ctr) < 1 ? 100 : 1)).toFixed(1)}` : ''} (en iyi reklamlar listesinde)</dd></>}
                {u.yorum != null && <><dt>Yorum</dt><dd>{u.yorum}{u.yorum_artis7 != null ? ` · son 7 gün ${u.yorum_artis7 > 0 ? '+' : ''}${u.yorum_artis7}` : ' · artış yarından itibaren'}</dd></>}
                <dt>AB erişimi</dt><dd>{sayiYaz(u.toplam_erisim)}{u.erisim_artis_yuzde != null ? ` · ${u.erisim_artis_yuzde > 0 ? '+' : ''}${u.erisim_artis_yuzde}%` : ''}</dd>
                <dt>Trend</dt><dd><Cizgi degerler={seri.get(u.anahtar) || []} /></dd>
              </dl>
              <div className="lnk">
                <a href={u.ornek_link} target="_blank" rel="noopener noreferrer">Rakip sayfası</a>
                <a href={`/urun/${encodeURIComponent(u.anahtar)}`}>Reklamlar ve geçmiş</a>
                <form action={favoriDegistir} style={{ display: 'inline' }}>
                  <input type="hidden" name="anahtar" value={u.anahtar} /><input type="hidden" name="favori" value={u.favori ? '0' : '1'} />
                  <button className="ghost" style={{ padding: '2px 8px' }}>{u.favori ? '★ Favoride' : '☆ Favori'}</button>
                </form>
              </div>
            </article>
          );
        })}
      </div>
      <p className="sm mu" style={{ marginTop: 16 }}>
        Puan: süre (reklam ne kadar süredir açık) + çoğalma (yeni reklam ve kopyalar) + AB erişimi ve artışı + az mağaza. Ürünü kopyalamak serbest; rakibin videosunu, fotoğrafını ve metnini kullanma.
      </p>
    </>
  );
}
