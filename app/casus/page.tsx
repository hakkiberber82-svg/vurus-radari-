import { urunAnalizEt } from '../actions';
import { GonderButon } from '@/components/GonderButon';
import { yeniUrunler } from '@/lib/casus';
import { para } from '@/components/Ufak';
import { casusTara } from '../actions';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const bg = (u?: string | null) => (u ? { backgroundImage: `url("${u.replace(/"/g, '%22')}")` } : undefined);

export default async function Casus({ searchParams }: { searchParams: Promise<{ mesaj?: string; filtre?: string; kural?: string }> }) {
  const sp = await searchParams;
  let liste: Awaited<ReturnType<typeof yeniUrunler>> = [];
  try { liste = await yeniUrunler(10); } catch (e: any) {
    return <div className="pn"><p className="uyari">{String(e?.message || e)}</p><p className="sm">Supabase'te magaza_urunleri tablosu yoksa migration dosyasını çalıştır.</p></div>;
  }
  const kural = sp.kural === '1';
  const temel = liste.filter(u => kural || !u.kural_disi);
  const reklamli = temel.filter(u => u.reklam > 0);
  const goster = sp.filtre === 'reklamli' ? reklamli : temel;
  // Sıralama sadece ÜRÜNÜN kendi reklamlarına göre: en çok reklam açılan ve en hızlı (reklam/gün) ürün en üstte
  const hiz = (u: { reklam: number; gunOnce: number }) => u.reklam / Math.max(1, u.gunOnce);
  const sirali = [...goster].sort((a, b) => b.reklam - a.reklam || hiz(b) - hiz(a) || a.gunOnce - b.gunOnce).slice(0, 120);
  const magazaSay = new Set(temel.map(u => u.alan_adi)).size;

  return (
    <>
      <div className="baslik">
        <div>
          <h1>Rakip mağazaların yeni ürünleri</h1>
          <p>Reklamı dönen Shopify mağazalarının son 10 günde eklediği ürünler. Reklam başlamadan önce görmek en erken sinyaldir; bu ürüne en çok reklam açılanlar en üstte.</p>
        </div>
        <div className="ulke">
          <a href="/casus" className={sp.filtre === 'reklamli' ? '' : 'on'}>Hepsi {temel.length}</a>
          <a href="/casus?filtre=reklamli" className={sp.filtre === 'reklamli' ? 'on' : ''}>Reklamı başlayan {reklamli.length}</a>
        </div>
      </div>
      {sp.mesaj && <p className="bilgi">{sp.mesaj}</p>}
      <p className="sm mu" style={{ marginTop: -6 }}>{magazaSay} mağaza izleniyor. Her sabah Meta taramasıyla birlikte güncellenir. <a href={`/casus?${sp.filtre ? `filtre=${sp.filtre}&` : ''}${kural ? '' : 'kural=1'}`}>{kural ? 'Kural dışıları gizle' : 'Kural dışıları da göster'}</a></p>

      {!sirali.length && <div className="pn">Henüz kayıt yok. Aşağıdaki düğmeyle ilk taramayı başlat; sonraki günlerde yeni eklenen ürünler burada birikir.</div>}
      <div className="liste">
        {sirali.map(u => (
          <article className="kart" key={u.alan_adi + u.handle}>
            <a className="kart-g" href={u.link} target="_blank" rel="noopener noreferrer" style={bg(u.gorsel_url)} aria-label={u.baslik}>
              {!u.gorsel_url && <span className="yok">Görsel yok</span>}
              <span className={`asama ${u.reklam ? 'peron' : 'isiniyor'}`}>{u.reklam ? `${u.reklam} reklam açıldı` : 'Yeni test'}</span>
              <span className="puan-p" title="Kaç gün önce eklendi">{u.gunOnce}g</span>
            </a>
            <div className="kart-ic">
              <h3><a href={u.link} target="_blank" rel="noopener noreferrer">{u.baslik}</a></h3>
              {u.kural_disi && <span className="tag t-bad" style={{ alignSelf: 'flex-start' }}>Kural dışı: {u.kural_disi}</span>}
              <div className="fiyat">{para(u.fiyat)}{u.eski_fiyat ? <s>{para(u.eski_fiyat)}</s> : null}</div>
              <div className="olcu">
                <div><b>{u.gunOnce}</b><span>gün önce eklendi</span></div>
                <div><b>{u.reklam}</b><span>bu ürünün reklamı</span></div>
                <div><b>{u.reklam ? (u.reklam / Math.max(1, u.gunOnce)).toFixed(1).replace('.', ',') : '0'}</b><span>reklam / gün</span></div>
              </div>
              <p className="sm mu" style={{ margin: 0 }}>Sadece bu ürün sayfasına giden aktif reklamlar sayılır (mağazanın diğer ürünleri hariç). Bütün satıcılardaki tablo için analiz et.</p>
              <div className="alt">
                <div className="lnk"><a href={u.link} target="_blank" rel="noopener noreferrer">{u.alan_adi} ↗</a></div>
                <form action={urunAnalizEt}><input type="hidden" name="sorgu" value={u.baslik} /><input type="hidden" name="ulke" value="DE" /><GonderButon className="ghost" bekleme="Başlatılıyor…">🔎 Analiz et</GonderButon></form>
              </div>
            </div>
          </article>
        ))}
      </div>
      <form action={casusTara} className="satir" style={{ marginTop: 18 }}><button className="ghost">Şimdi tara (ücretsiz)</button></form>
      <p className="not">"Yeni test": mağaza ürünü ekledi ama henüz reklamı görünmüyor. "Reklam açıldı": mağaza bu yeni ürüne para basmaya başladı, yakından izle. Ürünü kopyalamak serbest; fotoğraf ve metin kopyalanmaz.</p>
    </>
  );
}
