import { db } from '@/lib/db';
import { sayiYaz, tarih } from '@/components/Ufak';
import { topTara } from '../actions';

export const dynamic = 'force-dynamic';

// Creative Center CTR değeri yüzde değil, sıralama skoru (0–1); yüksek = sektöre göre iyi
const ctrYaz = (c: any) => (c == null ? '–' : Number(c).toFixed(2));

export default async function TikTokTop({ searchParams }: { searchParams: Promise<{ mesaj?: string; hepsi?: string }> }) {
  const sp = await searchParams;
  let rs: any[] = [];
  try {
    const d = db();
    const { data: son } = await d.from('tiktok_top').select('tarih').eq('ulke', 'DE').order('tarih', { ascending: false }).limit(1);
    const t = son?.[0]?.tarih;
    if (t) {
      const { data } = await d.from('tiktok_top').select('*').eq('ulke', 'DE').eq('tarih', t).order('begeni', { ascending: false, nullsFirst: false }).limit(60);
      rs = data || [];
    }
  } catch (e: any) {
    return <div className="pn"><p className="uyari">{String(e?.message || e)}</p><p className="sm">Supabase'te tiktok_top tablosu yoksa migration_tiktok_top.sql dosyasını çalıştır.</p></div>;
  }
  const magazali = rs.filter(r => r.shopify === true);
  const liste = sp.hepsi ? rs : magazali;
  return (
    <>
      <h1>❤️ TikTok'ta en çok beğenilen reklamlar · DE</h1>
      {sp.mesaj && <p className="bilgi">{sp.mesaj}</p>}
      <p className="sm mu">
        TikTok Creative Center, Almanya, son 30 gün. Bunlar reklam (TikTok reklamları normal video gibi görünür). Beğeni gerçek tepkidir; CTR skoru 0–1 arası sıralamadır, yüksek = iyi tıklanıyor.
        {rs[0] ? ` Son güncelleme ${tarih(rs[0].tarih)}.` : ''} İki günde bir yenilenir.
      </p>
      <p className="sm">
        <a href="/tiktok" style={{ fontWeight: sp.hepsi ? 400 : 700 }}>Sadece Shopify mağazaları ({magazali.length})</a>
        <a href="/tiktok?hepsi=1" style={{ marginLeft: 12, fontWeight: sp.hepsi ? 700 : 400 }}>Hepsi ({rs.length})</a>
      </p>
      {!rs.length && <div className="pn"><p>Henüz veri yok. Aşağıdaki düğmeyle ilk taramayı başlat.</p></div>}
      {liste.map((r, i) => (
        <div className="pn" key={r.id} style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
          {r.kapak ? <img src={r.kapak} alt="" width={64} height={86} style={{ objectFit: 'cover', borderRadius: 8, flexShrink: 0 }} /> : null}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700 }}>{i + 1}. {r.reklamci || r.alan_adi || 'Bilinmeyen reklamcı'}{r.shopify ? <span className="tag t-ok" style={{ marginLeft: 6 }}>Shopify</span> : null}</div>
            <div className="sm mu" style={{ margin: '2px 0 4px' }}>{String(r.baslik || '').slice(0, 140)}</div>
            <div className="sm">
              ❤️ {sayiYaz(r.begeni)} beğeni · CTR skoru {ctrYaz(r.ctr)}{r.sektor ? ` · ${r.sektor}` : ''}{r.hedef === 'conversion' || r.hedef === 'product_sales' ? ' · 🛒 satış reklamı' : ''}
            </div>
            <div className="sm" style={{ marginTop: 4 }}>
              {r.link_url ? <a href={String(r.link_url).split('?')[0]} target="_blank" rel="noopener noreferrer">{r.alan_adi} ↗</a> : <span className="mu">link yok</span>}
              {r.urun_anahtari ? <> · <a href={`/urun/${encodeURIComponent(r.urun_anahtari)}`}>🚂 Radar'da var</a></> : null}
              {r.detay_url ? <> · <a href={r.detay_url} target="_blank" rel="noopener noreferrer">TikTok'ta aç</a></> : null}
              {r.video ? <> · <a href={r.video} target="_blank" rel="noopener noreferrer">Videoyu izle</a></> : null}
            </div>
          </div>
        </div>
      ))}
      <form action={topTara} className="satir"><button className="ghost">Şimdi yenile (~0,10 $)</button></form>
      <p className="sm mu">Videoyu ve metni kopyalama; neden tuttuğuna bak (ilk 3 saniye, ürünün gösterilme şekli, fiyat vurgusu) ve kendi videonu çek.</p>
    </>
  );
}
