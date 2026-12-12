// Küçük görsel bileşenler (sunucu tarafında çizilir)

export const ASAMA: Record<string, [string, string]> = {
  peron: ['🟢 Peronda – şimdi bin', 't-ok'],
  isiniyor: ['🟡 Isınıyor – izle', 't-est'],
  izleniyor: ['⚪ İzleniyor', ''],
  kalkti: ['🔴 Tren kalktı', 't-bad'],
  bitti: ['⚫ Test bitti', ''],
  rakip: ['🏪 Rakip mağazada', ''],
  cj: ['📦 CJ yükselen', ''],
  abd: ['🇺🇸 ABD fırsatı', ''],
  ig: ['📸 Instagram organik', ''],
  alibaba: ['🏭 Alibaba çok satan', ''],
  pipi: ['🎯 Pipispy reklam', ''],
};

export const tarih = (s?: string | null) => (s ? String(s).slice(0, 10).split('-').reverse().join('.') : '–');
export const para = (n?: number | null) => (n == null ? '–' : Number(n).toFixed(2).replace('.', ',') + ' €');
export const sayiYaz = (n?: number | null) => (n == null ? '–' : Number(n).toLocaleString('de-DE'));

export function PuanCubugu({ d }: { d?: { dayaniklilik: number; cogalma: number; erisim: number; yayilma: number } | null }) {
  if (!d || d.dayaniklilik == null) return null;
  return (
    <div title={`Dayanıklılık ${d.dayaniklilik}/30 · Çoğalma ${d.cogalma}/25 · Erişim ${d.erisim}/25 · Yayılma ${d.yayilma}/20`}>
      <div className="bar">
        <span style={{ width: `${d.dayaniklilik}%` }} /><span style={{ width: `${d.cogalma}%` }} /><span style={{ width: `${d.erisim}%` }} /><span style={{ width: `${d.yayilma}%` }} />
      </div>
      <div className="sm mu" style={{ marginTop: 3 }}>Süre {d.dayaniklilik}/30 · Çoğalma {d.cogalma}/25 · Erişim {d.erisim}/25 · Az mağaza {d.yayilma}/20</div>
    </div>
  );
}

export function Cizgi({ degerler, w = 120, h = 32 }: { degerler: number[]; w?: number; h?: number }) {
  if (degerler.length < 2) return <span className="sm mu">Geçmiş birikiyor</span>;
  const max = Math.max(...degerler, 1), min = Math.min(...degerler, 0);
  const pts = degerler.map((v, i) => `${(i / (degerler.length - 1)) * w},${h - ((v - min) / (max - min || 1)) * (h - 4) - 2}`).join(' ');
  return <svg width={w} height={h} aria-label="Reklam sayısı geçmişi"><polyline points={pts} fill="none" stroke="#1F5FBF" strokeWidth="2" /></svg>;
}

export const kutuphaneAra = (ulke: string, q: string) =>
  `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=${ulke}&q=${encodeURIComponent(q)}&search_type=keyword_unordered&media_type=all`;
