import { db } from '@/lib/db';
import { magazaUrunleri } from '@/lib/shopifyAdmin';
import { urunlerimIslem } from '../actions';
import { GonderButon } from '@/components/GonderButon';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export default async function Urunlerim({ searchParams }: { searchParams: Promise<{ mesaj?: string; f?: string }> }) {
  const sp = await searchParams;
  let urunler: Awaited<ReturnType<typeof magazaUrunleri>> = [];
  let hata = '';
  try { urunler = await magazaUrunleri(); } catch (e: any) { hata = String(e?.message || e); }
  const { data: tas } = await db().from('ai_taslak').select('anahtar,shopify_id');
  const { data: uu } = await db().from('urunler').select('anahtar,son_islem');
  const { data: ps } = await db().from('ayarlar').select('anahtar,deger').like('anahtar', 'pod_sahne_sonuc:%');
  const { data: ks } = await db().from('ayarlar').select('anahtar,deger').like('anahtar', 'kalite:%');
  const { kaliteOzet } = await import('@/lib/kalite');
  const kaliteOf = new Map<string, any>((ks || []).map((x: any): [string, any] => { try { return [String(x.anahtar).replace('kalite:', ''), JSON.parse(x.deger)]; } catch { return [x.anahtar, null]; } }));
  const sahneOf = new Map((ps || []).map((x: any) => [String(x.anahtar).replace('pod_sahne_sonuc:', ''), x.deger]));
  const anahtarOf = new Map((tas || []).filter((t: any) => t.shopify_id).map((t: any) => [t.shopify_id, t.anahtar]));
  const islemOf = new Map((uu || []).map((u: any) => [u.anahtar, u.son_islem]));
  const f = sp.f || 'hepsi';
  const liste = urunler.filter(u => f === 'hepsi' || (f === 'yayinda' ? u.durum === 'ACTIVE' : u.durum !== 'ACTIVE'));
  const yayinda = urunler.filter(u => u.durum === 'ACTIVE').length;

  return (
    <>
      <h1>Ürünlerim</h1>
      {sp.mesaj && <p className="bilgi">{sp.mesaj}</p>}
      {hata && <p className="uyari">Shopify'a ulaşılamadı: {hata}</p>}
      {urunler.length - yayinda > 0 && <p className="pn" style={{ padding: '10px 16px', borderLeft: '4px solid #f79009' }}>📝 <b>{urunler.length - yayinda} ürün onayını bekliyor.</b> Otomatik eklenen ürünler taslak gelir: fotoğraflara ve fiyata bak, beğendiysen <b>Yayınla</b>'ya bas. <a href="/urunlerim?f=taslak">Taslakları göster</a></p>}
      <p className="sm">
        Trendvo'da {urunler.length} ürün · {yayinda} yayında · {urunler.length - yayinda} taslak &nbsp;
        {[['hepsi', 'Hepsi'], ['yayinda', 'Yayında'], ['taslak', 'Taslak']].map(([k, ad]) =>
          <a key={k} href={`/urunlerim?f=${k}`} style={{ marginLeft: 8, fontWeight: f === k ? 700 : 400 }}>{ad}</a>)}
      </p>
      {liste.map(u => {
        const anahtar = anahtarOf.get(u.id) as string | undefined;
        const son = anahtar ? islemOf.get(anahtar) : null;
        return (
          <div key={u.id} className="pn" style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
            {u.gorsel
              ? <img src={u.gorsel + (u.gorsel.includes('?') ? '&' : '?') + 'width=160'} alt="" width={72} height={72} style={{ borderRadius: 10, objectFit: 'cover', flex: 'none' }} />
              : <div style={{ width: 72, height: 72, borderRadius: 10, background: '#eef1f6', flex: 'none' }} />}
            <div style={{ flex: 1, minWidth: 0 }}>
              <strong style={{ display: 'block' }}>{u.baslik}</strong>
              <span className="sm mu">
                {u.durum === 'ACTIVE' ? (u.vitrinde ? '🟢 Yayında' : '🟠 Aktif ama mağazada GÖRÜNMÜYOR') : '⚪ Taslak'}{u.fiyat ? ` · ${Number(u.fiyat).toFixed(2).replace('.', ',')} €` : ''} · {new Date(u.guncelleme).toLocaleDateString('de-DE')}
                {anahtar ? ' · Vuruş Radarı' : ''}
              </span>
              {son && <p className="sm mu" style={{ margin: '4px 0 0' }}>{String(son).slice(0, 140)}</p>}
              {kaliteOf.get(u.id) && <p className="sm" style={{ margin: '4px 0 0', color: kaliteOf.get(u.id).durum === 'hazir' ? '#067647' : kaliteOf.get(u.id).durum === 'uyari' ? '#b54708' : '#b42318' }}>{kaliteOzet(kaliteOf.get(u.id)).slice(0, 400)}</p>}
              {sahneOf.get(u.id) && <p className="sm mu" style={{ margin: '4px 0 0' }}>{String(sahneOf.get(u.id)).slice(0, 220)}</p>}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                <a href={u.adminUrl} target="_blank"><button type="button" className="ghost">Shopify'da aç</button></a>
                {u.onlineUrl && <a href={u.onlineUrl} target="_blank"><button type="button" className="ghost">Mağazada gör</button></a>}
                {anahtar && <a href={`/urun/${encodeURIComponent(anahtar)}`}><button type="button" className="ghost">Radar sayfası</button></a>}
                {anahtar && <form action={urunlerimIslem}><input type="hidden" name="id" value={u.id} /><input type="hidden" name="islem" value="yenile" /><GonderButon bekleme="Başlatılıyor…">🔄 Yeniden üret</GonderButon></form>}
                {!anahtar && /hoodie|t-?shirt|tasse|poster/i.test(u.baslik) && u.gorsel && <form action={urunlerimIslem}><input type="hidden" name="id" value={u.id} /><input type="hidden" name="islem" value="pod_sahne" /><input type="hidden" name="baslik" value={u.baslik} /><input type="hidden" name="gorsel" value={u.gorsel} /><GonderButon bekleme="Fotoğraflar üretiliyor…|2–3 dakika sürer, sayfayı kapatma.">📸 Mankenli foto ekle (2–3 dk)</GonderButon></form>}
                {!anahtar && <form action={urunlerimIslem}><input type="hidden" name="id" value={u.id} /><input type="hidden" name="islem" value="guzellestir" /><GonderButon bekleme="Güzelleştiriliyor…|Almanca satış sayfası ve görseller hazırlanıyor (2–3 dk, ~0,3 $). Sayfadan çıkma.">✨ Sayfayı güzelleştir</GonderButon></form>}
                <form action={urunlerimIslem}><input type="hidden" name="id" value={u.id} /><input type="hidden" name="islem" value="parca" /><GonderButon className="ghost" bekleme="Infografik hazırlanıyor…|Parçalar fotoğraftan okunuyor, Almanca etiketli görsel üretiliyor (~1 dk).">📐 Açıklamalı infografik ekle</GonderButon></form>
                <form action={urunlerimIslem}><input type="hidden" name="id" value={u.id} /><input type="hidden" name="islem" value="video" /><GonderButon className="ghost" bekleme="Başlatılıyor…">🎬 Video paketi üret (~5 €)</GonderButon></form>
                <a className="chip" href={`/video/${String(u.id).split('/').pop()}`}>🎬 Videolar</a>
                <form action={urunlerimIslem}><input type="hidden" name="id" value={u.id} /><input type="hidden" name="islem" value="almanca" /><GonderButon className="ghost" bekleme="Çevriliyor…|Görsellerdeki yazılar okunuyor ve Almancaya çevriliyor (1–3 dk). Sayfadan çıkma.">🇩🇪 Resim yazılarını Almancaya çevir</GonderButon></form>
                <form action={urunlerimIslem}><input type="hidden" name="id" value={u.id} /><input type="hidden" name="islem" value="kontrol" /><GonderButon className="ghost" bekleme="Kontrol ediliyor…|Görseller tek tek inceleniyor (~30–60 sn).">🔍 Kontrol et</GonderButon></form>
                <form action={urunlerimIslem}><input type="hidden" name="id" value={u.id} /><input type="hidden" name="islem" value={u.durum === 'ACTIVE' && u.vitrinde ? 'taslak' : 'yayinla'} /><button className={u.durum === 'ACTIVE' && !u.vitrinde ? '' : 'ghost'}>{u.durum === 'ACTIVE' ? (u.vitrinde ? 'Taslağa al' : 'Mağazada yayınla') : 'Yayınla'}</button></form>
              </div>
              <form action={urunlerimIslem} style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8 }}>
                <input type="hidden" name="id" value={u.id} /><input type="hidden" name="islem" value="sil" />
                <label className="sm"><input type="checkbox" name="onay" value="evet" /> Eminim</label>
                <button className="ghost" style={{ color: '#b42318' }}>🗑 Sil</button>
              </form>
            </div>
          </div>
        );
      })}
      {!hata && !liste.length && <p className="sm mu">Bu filtrede ürün yok.</p>}
    </>
  );
}
