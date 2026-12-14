import { durumlariOku, ISLER, SAGLIK } from '@/lib/durum';
import { saglikSimdi } from './actions';
import { GonderButon } from '@/components/GonderButon';

const zaman = (t?: string) => t ? new Date(t).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '–';
const SAAT = 3_600_000;
// Haftada iki kez çalışan işler (pzt+per) için daha uzun bekleme süresi
const ESIK: Record<string, number> = { instagram: 100, instagram_urun: 100, abd: 100 };

// 🩺 Tek bakışta: bugün ne çalıştı, ne hata verdi, kredi/bağlantı sorunu var mı. Sorun varsa kart açık gelir.
export async function SistemDurumu({ geri = '/' }: { geri?: string }) {
  const d = await durumlariOku().catch(() => null);
  if (!d) return null;
  if (d.tabloYok) return <section className="pn" style={{ padding: '12px 16px', borderLeft: '4px solid #d92d20' }}><b>❌ Veritabanı ayar tablosu okunamıyor.</b> <span className="sm">Supabase SQL Editor'da ayarlar tablosunu oluştur.</span></section>;
  const satirlar = ISLER.map(([k, ad]) => {
    const v = d.isler[k];
    const eski = v && Date.now() - Date.parse(v.tarih) > (ESIK[k] || 30) * SAAT;
    // Sadece mesajın kendisi hata diyorsa ❌ (eski kayıtlarda yanlış ok=false kalmış olabilir)
    const hata = v && !v.ok && /^(hata|error|❌)|kredisi bitti|credit balance|yetki|401|500/i.test(String(v.mesaj));
    const ikon = !v ? '⚪' : hata ? '❌' : eski ? '⚠️' : '✅';
    return { k, ad, v, ikon, sorun: ikon === '❌' || ikon === '⚠️' };
  });
  const saglik = SAGLIK.map(([k, ad]) => ({ k, ad, v: d.saglik?.[k] }));
  const krediSorun = d.kredi && !d.kredi.ok && Date.now() - Date.parse(d.kredi.tarih) < 24 * SAAT && !(d.saglik?.claude?.ok && Date.parse(d.saglik.claude.tarih) > Date.parse(d.kredi.tarih));
  const saglikSorun = saglik.some(x => x.v && !x.v.ok);
  const sorunSay = satirlar.filter(x => x.sorun).length + saglik.filter(x => x.v && !x.v.ok).length + (krediSorun ? 1 : 0);
  return (
    <details className="pn" open={!!krediSorun || saglikSorun} style={{ padding: '10px 16px', borderLeft: `4px solid ${sorunSay ? '#d92d20' : '#12b76a'}` }}>
      <summary style={{ cursor: 'pointer', fontWeight: 700 }}>{sorunSay ? `🩺 Sistem: ${sorunSay} sorun var` : '🩺 Sistem: her şey çalışıyor'}</summary>
      {krediSorun && <p style={{ color: '#b42318', fontWeight: 700, margin: '8px 0' }}>❌ Claude kredisi bitti ({zaman(d.kredi!.tarih)}). Sayfa yazımı, analiz ve kontroller durdu. Claude Console'dan kredi yükle, sonra "Sağlık testi"ne bas.</p>}
      <div className="sm" style={{ display: 'grid', gap: 4, marginTop: 8 }}>
        {satirlar.map(x => <div key={x.k}>{x.ikon} <b>{x.ad}</b> · {x.v ? `${zaman(x.v.tarih)} · ${x.v.mesaj.slice(0, 140)}` : 'henüz kayıt yok'}{x.ikon === '⚠️' ? ` (${ESIK[x.k] || 30} saattir çalışmadı)` : ''}</div>)}
      </div>
      <div className="sm" style={{ marginTop: 10 }}>
        <b>Bağlantılar</b>{d.saglik ? ` (test: ${zaman(Object.values(d.saglik)[0]?.tarih)})` : ' (henüz test edilmedi)'}
        <div style={{ display: 'grid', gap: 4, marginTop: 4 }}>
          {saglik.map(x => <div key={x.k}>{!x.v ? '⚪' : x.v.ok ? '✅' : '❌'} {x.ad}{x.v ? ` · ${x.v.mesaj.slice(0, 120)}` : ''}</div>)}
        </div>
      </div>
      <form action={saglikSimdi} style={{ marginTop: 10 }}>
        <input type="hidden" name="geri" value={geri} />
        <GonderButon className="ghost" bekleme="Test ediliyor…|Tüm bağlantılar ve krediler kontrol ediliyor (~20 sn).">🩺 Sağlık testi yap</GonderButon>
      </form>
      {saglikSorun && <p className="sm mu" style={{ marginTop: 6 }}>❌ olan bağlantıyı düzeltmeden o kaynaktan ürün gelmez.</p>}
    </details>
  );
}
