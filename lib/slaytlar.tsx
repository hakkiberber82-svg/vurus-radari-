// Profesyonel, şablonlu Almanca ürün görselleri (Next.js ImageResponse / Satori).
// Yazılar yapay zekâ tarafından çizilmez: gerçek yazı tipiyle basılır → yazım hatası yok, her üründe aynı kalitede tasarım.
import { ImageResponse } from 'next/og';
import sharp from 'sharp';

const W = 1080;
const RENK = { ink: '#121A33', soft: '#5B6478', accent: '#2F45D8', accentSoft: '#E8ECFF', bg: '#F4F6FB', ok: '#12805C', bad: '#C2412D', white: '#FFFFFF' };

type Agirlik = 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900;
let fontlar: { name: string; data: ArrayBuffer; weight: Agirlik; style: 'normal' }[] | null = null;
async function fontYukle() {
  if (fontlar) return fontlar;
  const al = async (dosya: string) => (await fetch(`https://raw.githubusercontent.com/google/fonts/main/ofl/poppins/${dosya}`, { signal: AbortSignal.timeout(15_000) })).arrayBuffer();
  const [b, s, m] = await Promise.all([al('Poppins-Bold.ttf'), al('Poppins-SemiBold.ttf'), al('Poppins-Medium.ttf')]);
  fontlar = [{ name: 'P', data: b, weight: 700, style: 'normal' }, { name: 'P', data: s, weight: 600, style: 'normal' }, { name: 'P', data: m, weight: 500, style: 'normal' }];
  return fontlar;
}

// Ürün fotoğrafını kare PNG data-URL'e çevir (Satori webp/büyük dosyalarla zorlanır)
async function fotoData(url: string, boy = 900): Promise<string | null> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    if (!r.ok) return null;
    const b = await sharp(new Uint8Array(await r.arrayBuffer())).resize(boy, boy, { fit: 'cover' }).jpeg({ quality: 88 }).toBuffer();
    return `data:image/jpeg;base64,${b.toString('base64')}`;
  } catch { return null; }
}

const temiz = (x: string) => String(x || '').replace(/^[✔✘✓✗×\s]+/, '').trim();
const Tik = ({ ok = true, boy = 40 }: { ok?: boolean; boy?: number }) => (
  <div style={{ display: 'flex', width: boy, height: boy, borderRadius: boy, background: ok ? RENK.accent : '#F3D9D3', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
    <svg width={boy * 0.55} height={boy * 0.55} viewBox="0 0 20 20">{ok
      ? <path d="M4 10.5l4 4 8-9" fill="none" stroke="#fff" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
      : <path d="M5 5l10 10M15 5L5 15" fill="none" stroke={RENK.bad} strokeWidth="2.8" strokeLinecap="round" />}</svg>
  </div>
);

async function ciz(el: any): Promise<Uint8Array> {
  const r = new ImageResponse(el, { width: W, height: W, fonts: await fontYukle() });
  return new Uint8Array(await r.arrayBuffer());
}

export type SlaytMetin = { problemKisa?: string; dertler?: string[]; baslik: string; altBaslik?: string; maddeler: string[]; karsilastirma: { ozellik: string; biz: string; klasik: string }[]; adimlar: string[]; kisaAd: string };

// 0) Problem slaytı: müşterinin derdi → altta çözüm şeridi (ürün)
function problem(m: SlaytMetin, foto: string | null) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: W, height: W, background: '#FBF4F2', padding: 64, fontFamily: 'P' }}>
      <div style={{ display: 'flex', fontSize: 26, fontWeight: 700, color: RENK.bad, letterSpacing: 2 }}>DAS PROBLEM</div>
      <div style={{ display: 'flex', fontSize: 62, fontWeight: 700, color: RENK.ink, lineHeight: 1.12, letterSpacing: -1, marginTop: 14 }}>{m.problemKisa}</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 24, marginTop: 44, flex: 1 }}>
        {(m.dertler || []).slice(0, 3).map((d, i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 20, background: RENK.white, borderRadius: 24, padding: '24px 28px' }}>
            <Tik ok={false} boy={44} />
            <div style={{ display: 'flex', fontSize: 31, fontWeight: 600, color: RENK.ink }}>{d}</div>
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 24, background: RENK.accent, borderRadius: 28, padding: 22 }}>
        {foto ? <img src={foto} width={120} height={120} style={{ borderRadius: 20, objectFit: 'cover' }} /> : null}
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', fontSize: 24, fontWeight: 600, color: '#C9D1FF' }}>Die Lösung</div>
          <div style={{ display: 'flex', fontSize: 36, fontWeight: 700, color: RENK.white }}>{m.kisaAd}</div>
        </div>
      </div>
    </div>
  );
}

// 1) Fayda (çözüm) slaytı: başlık + ürün kartı + 3–4 fayda
function fayda(m: SlaytMetin, foto: string | null) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: W, height: W, background: RENK.bg, padding: 64, fontFamily: 'P' }}>
      <div style={{ display: 'flex', fontSize: 26, fontWeight: 700, color: RENK.accent, letterSpacing: 2 }}>DIE LÖSUNG</div>
      <div style={{ display: 'flex', fontSize: 56, fontWeight: 700, color: RENK.ink, lineHeight: 1.12, letterSpacing: -1, marginTop: 14 }}>{m.baslik}</div>
      {m.altBaslik ? <div style={{ display: 'flex', fontSize: 28, fontWeight: 500, color: RENK.soft, marginTop: 16, lineHeight: 1.35 }}>{m.altBaslik}</div> : null}
      <div style={{ display: 'flex', flex: 1, marginTop: 40, gap: 40, alignItems: 'center' }}>
        {foto ? <img src={foto} width={470} height={470} style={{ borderRadius: 36, objectFit: 'cover', boxShadow: '0 30px 60px -30px rgba(18,26,51,.45)' }} /> : null}
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, gap: 26 }}>
          {m.maddeler.slice(0, 4).map((x, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
              <Tik />
              <div style={{ display: 'flex', fontSize: 29, fontWeight: 600, color: RENK.ink, lineHeight: 1.25 }}>{x}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// 2) Karşılaştırma slaytı: "Ohne" ↔ "Mit"
function kiyas(m: SlaytMetin) {
  const satir = m.karsilastirma.filter(r => r.biz && r.klasik && !/^✘/.test(r.biz)).slice(0, 4);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: W, height: W, background: RENK.white, padding: 64, fontFamily: 'P' }}>
      <div style={{ display: 'flex', fontSize: 56, fontWeight: 700, color: RENK.ink, letterSpacing: -1 }}>Der Unterschied</div>
      <div style={{ display: 'flex', marginTop: 40, gap: 24, flex: 1 }}>
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, background: '#F6F2F1', borderRadius: 32, padding: 36, gap: 28 }}>
          <div style={{ display: 'flex', fontSize: 30, fontWeight: 700, color: RENK.bad }}>Ohne</div>
          {satir.map((r, i) => (<div key={i} style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}><Tik ok={false} boy={36} /><div style={{ display: 'flex', fontSize: 25, fontWeight: 500, color: RENK.soft, lineHeight: 1.3 }}>{temiz(r.klasik)}</div></div>))}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, background: RENK.accentSoft, borderRadius: 32, padding: 36, gap: 28, border: `3px solid ${RENK.accent}` }}>
          <div style={{ display: 'flex', fontSize: 30, fontWeight: 700, color: RENK.accent }}>{`Mit ${m.kisaAd}`}</div>
          {satir.map((r, i) => (<div key={i} style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}><Tik boy={36} /><div style={{ display: 'flex', fontSize: 25, fontWeight: 600, color: RENK.ink, lineHeight: 1.3 }}>{temiz(r.biz)}</div></div>))}
        </div>
      </div>
    </div>
  );
}

// 3) Adımlar slaytı: "So einfach geht's"
function adimlar(m: SlaytMetin, foto: string | null) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: W, height: W, background: RENK.bg, padding: 64, fontFamily: 'P' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', fontSize: 56, fontWeight: 700, color: RENK.ink, letterSpacing: -1 }}>So einfach geht's</div>
        {foto ? <img src={foto} width={190} height={190} style={{ borderRadius: 28, objectFit: 'cover' }} /> : null}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 26, marginTop: 44 }}>
        {m.adimlar.slice(0, 3).map((a, i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 28, background: RENK.white, borderRadius: 28, padding: '30px 34px', boxShadow: '0 16px 40px -28px rgba(18,26,51,.35)' }}>
            <div style={{ display: 'flex', width: 72, height: 72, borderRadius: 72, background: RENK.accent, color: RENK.white, fontSize: 36, fontWeight: 700, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{String(i + 1)}</div>
            <div style={{ display: 'flex', fontSize: 29, fontWeight: 500, color: RENK.ink, lineHeight: 1.35 }}>{a}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

export async function urunSlaytlari(m: SlaytMetin, fotoUrl: string | null, yukle: (b: Uint8Array, yol: string) => Promise<string>, klasor: string): Promise<{ problem?: string; fayda?: string; kiyas?: string; adimlar?: string }> {
  const foto = fotoUrl ? await fotoData(fotoUrl) : null;
  const sonuc: { problem?: string; fayda?: string; kiyas?: string; adimlar?: string } = {};
  const isler: [keyof typeof sonuc, () => any][] = [];
  if (m.problemKisa && (m.dertler || []).length >= 2) isler.push(['problem', () => problem(m, foto)]);
  if (m.maddeler.length >= 3) isler.push(['fayda', () => fayda(m, foto)]);
  if (m.karsilastirma.filter(r => r.biz && r.klasik && !/^✘/.test(r.biz)).length >= 3) isler.push(['kiyas', () => kiyas(m)]);
  if (m.adimlar.length >= 2) isler.push(['adimlar', () => adimlar(m, foto)]);
  await Promise.all(isler.map(async ([ad, el]) => {
    try { sonuc[ad] = await yukle(await ciz(el()), `${klasor}/slayt-${ad}-${Date.now()}.png`); } catch { /* bu slayt atlanır */ }
  }));
  return sonuc;
}
