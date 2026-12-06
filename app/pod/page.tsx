import { KATEGORI_AD, Kategori, TemaSatiri, temaIstatistikleri, temaReklamlari } from '@/lib/pod';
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
                <td className="sm">{r.page_name}{r.alan_adi ? <div className="mu">{r.alan_adi}</div> : null}</td>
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
  const yukselen = [...veri.temalar, ...veri.kombolar].filter(t => t.durum === 'yukseliyor').sort((a, b) => b.yeni7 - a.yeni7).slice(0, 8);
  return (
    <>
      <h1>👕 POD Radarı · DE</h1>
      {sp.mesaj && <p className="bilgi">{sp.mesaj}</p>}
      <p className="sm mu">
        Tişört, hoodie ve tasa reklamlarından hangi TEMALARIN satıldığını gösterir. {veri.toplam} aktif POD reklamı
        {veri.sonTarih ? ` · son tarama ${tarih(veri.sonTarih)}` : ''}.
      </p>
      <p className="sm">
        Ürün: <a href={filtre(null)} style={{ fontWeight: tip ? 400 : 700 }}>Hepsi</a>
        {TIPLER.map(t => <a key={t} href={filtre(t)} style={{ marginLeft: 10, fontWeight: tip === t ? 700 : 400 }}>{t}</a>)}
      </p>
      <form action={podTara} className="satir"><button>POD'u şimdi tara</button></form>

      <div className="pn">
        <h2 style={{ marginTop: 0 }}>🔥 Şu an yükselenler</h2>
        <p className="sm mu">Son 7 günde en az 2 mağazada 3+ yeni reklam açılan temalar: tren peronda.</p>
        <Tablo satirlar={yukselen} tip={tip} limit={8} />
      </div>

      <div className="pn">
        <h2 style={{ marginTop: 0 }}>🎯 Kime + ilgi alanı (en değerli)</h2>
        <p className="sm mu">"Baba + Balıkçılık" gibi kombinasyonlar: dar kitle, net mesaj, ucuz reklam.</p>
        <Tablo satirlar={veri.kombolar} tip={tip} />
      </div>

      {katlar.map(k => (
        <div className="pn" key={k}>
          <h2 style={{ marginTop: 0 }}>{KATEGORI_AD[k]}</h2>
          <Tablo satirlar={veri.temalar.filter(t => t.kat === k)} tip={tip} limit={10} />
        </div>
      ))}
      <p className="sm mu">✅ Kanıtlı: 60+ gündür 3+ mağazada yayında (satıyor). 🔥 Yükseliyor: yeni reklamlar açılıyor. 🆕 Yeni: 14 günden genç, henüz test aşamasında.</p>
    </>
  );
}
