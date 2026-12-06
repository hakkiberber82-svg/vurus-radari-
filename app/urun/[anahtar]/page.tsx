import { notFound } from 'next/navigation';
import { db } from '@/lib/db';
import { ASAMA, PuanCubugu, kutuphaneAra, para, sayiYaz, tarih } from '@/components/Ufak';
import { notKaydet } from '../../actions';

export const dynamic = 'force-dynamic';

export default async function UrunSayfasi({ params }: { params: Promise<{ anahtar: string }> }) {
  const anahtar = decodeURIComponent((await params).anahtar);
  const d = db();
  const { data: u } = await d.from('urunler').select('*').eq('anahtar', anahtar).maybeSingle();
  if (!u) notFound();
  const { data: gecmis } = await d.from('urun_gecmisi').select('*').eq('anahtar', anahtar).order('tarih', { ascending: false }).limit(60);
  const { data: reklamlar } = await d.from('reklamlar').select('*').eq('urun_anahtari', anahtar).order('start_date', { ascending: false }).limit(100);
  const [ad, cls] = ASAMA[u.asama] || ['?', ''];
  const aramaKelimesi = (u.ad || '').split(' ').slice(0, 4).join(' ');

  return (
    <>
      <p className="sm"><a href="/">← Radar</a></p>
      <div className="pn">
        <span className={`tag ${cls}`}>{ad}</span>{u.kural_disi && <span className="tag t-bad">Kural dışı: {u.kural_disi}</span>}{u.satis_hizi && u.satis_hizi !== 'bilinmiyor' ? <span className={`tag ${u.satis_hizi === 'hizlaniyor' ? 't-ok' : u.satis_hizi === 'yavasliyor' ? 't-bad' : ''}`}>{u.satis_hizi === 'hizlaniyor' ? '🚀 Satış hızlanıyor' : u.satis_hizi === 'yavasliyor' ? '📉 Yavaşlıyor' : '➖ Sabit'}</span> : null}
        <h1 style={{ marginTop: 6 }}>{u.ad} <span className="mu">· {u.puan} puan</span></h1>
        <PuanCubugu d={u.puan_detay} />
        <dl className="dl" style={{ marginTop: 10 }}>
          <dt>Mağazalar</dt><dd>{(u.magazalar || []).join(', ')}</dd>
          <dt>Aktif reklam</dt><dd>{u.aktif_reklam} · son 7 gün {u.son7}</dd>
          <dt>İlk reklam</dt><dd>{tarih(u.ilk_reklam)}</dd>
          <dt>Mağazaya eklendi</dt><dd>{tarih(u.eklendi)}</dd>
          <dt>Rakip fiyatı</dt><dd>{para(u.fiyat)} {u.eski_fiyat ? `(üstü çizili ${para(u.eski_fiyat)})` : ''}</dd>
          <dt>AB erişimi</dt><dd>{sayiYaz(u.toplam_erisim)}{u.erisim_artis_yuzde != null ? ` · ${u.erisim_artis_yuzde > 0 ? '+' : ''}${u.erisim_artis_yuzde}% dünden` : ''}</dd>
          {u.tt_begeni != null && <><dt>TikTok etkileşim</dt><dd>❤️ {sayiYaz(u.tt_begeni)} beğeni{u.tt_ctr != null ? ` · CTR %${(Number(u.tt_ctr) * (Number(u.tt_ctr) < 1 ? 100 : 1)).toFixed(1)}` : ''}</dd></>}
          <dt>Yorum sayısı</dt><dd>{u.yorum ?? 'okunamadı'}{u.yorum_artis7 != null ? ` · son 7 gün ${u.yorum_artis7 > 0 ? '+' : ''}${u.yorum_artis7}` : ''}</dd>
        </dl>
        <div className="lnk" style={{ marginTop: 10 }}>
          <a href={u.ornek_link} target="_blank" rel="noopener noreferrer">Rakip ürün sayfası</a>
          <a href={kutuphaneAra(u.ulke, aramaKelimesi)} target="_blank" rel="noopener noreferrer">Reklam kütüphanesinde ara</a>
          <a href={`https://www.aliexpress.com/wholesale?SearchText=${encodeURIComponent(aramaKelimesi)}`} target="_blank" rel="noopener noreferrer">AliExpress'te ara</a>
          <a href={`https://www.amazon.de/s?k=${encodeURIComponent(aramaKelimesi)}`} target="_blank" rel="noopener noreferrer">Amazon.de'de ara</a>
        </div>
      </div>

      <div className="pn">
        <h2 style={{ marginTop: 0 }}>Notum</h2>
        <form action={notKaydet}>
          <input type="hidden" name="anahtar" value={u.anahtar} />
          <textarea name="not" defaultValue={u.not_metni || ''} rows={3} style={{ width: '100%' }} placeholder="Tedarikçi, hedef fiyat, video fikri…" />
          <button style={{ marginTop: 6 }}>Kaydet</button>
        </form>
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
