// Yapay zekâ: Almanca ürün metni (Claude) ve ürün/tasarım görselleri (OpenAI görsel modeli).
// Anahtarlar Vercel ortam değişkenlerinde: ANTHROPIC_API_KEY, OPENAI_API_KEY.
import { db } from './db';

const CLAUDE_MODEL = () => process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';
const GORSEL_MODEL = () => process.env.OPENAI_IMAGE_MODEL || 'gpt-image-1';
export const KOVA = 'urun-gorselleri';

export function aiEksik(): string | null {
  const e: string[] = [];
  if (!process.env.ANTHROPIC_API_KEY) e.push('ANTHROPIC_API_KEY');
  if (!process.env.OPENAI_API_KEY) e.push('OPENAI_API_KEY');
  return e.length ? `Vercel'de şu anahtar(lar) eksik: ${e.join(', ')}. Ekledikten sonra Redeploy yap.` : null;
}

async function claude(sistem: string, istek: string, maksToken = 2500): Promise<string> {
  const k = process.env.ANTHROPIC_API_KEY;
  if (!k) throw new Error('ANTHROPIC_API_KEY eksik.');
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': k, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: CLAUDE_MODEL(), max_tokens: maksToken, system: sistem, messages: [{ role: 'user', content: istek }] }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!r.ok) throw new Error(`Claude API ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const j = await r.json();
  return (j.content || []).map((c: any) => c.text || '').join('');
}

function jsonAl<T>(metin: string): T {
  const m = metin.match(/```(?:json)?\s*([\s\S]*?)```/) || metin.match(/(\{[\s\S]*\})/);
  return JSON.parse((m ? m[1] : metin).trim());
}

// ---------- Ürün metni ----------
export type UrunMetni = {
  baslik: string; alt_baslik: string; aciklama_html: string; maddeler: string[]; etiketler: string[];
  seo_baslik: string; seo_aciklama: string; urun_tipi: string; reklam_kancalari: string[]; gorsel_sahneleri: string[];
};

export async function urunMetniUret(o: { ad: string; rakipBaslik?: string | null; tedarikBaslik?: string | null; fiyat?: number | null; notlar?: string | null }): Promise<UrunMetni> {
  const sistem = `Sen Almanya pazarı için çalışan deneyimli bir Shopify metin yazarısın. Kurallar:
- Tüm müşteri metinleri akıcı, doğal Almanca (Sie-Form değil, samimi du-Form), abartısız ve dürüst.
- Rakip metnini veya marka adlarını KOPYALAMA; tamamen özgün yaz. Başka markaların adını kullanma.
- Sağlık, tıbbi veya garanti edilemeyecek iddialar yok (UWG ve HWG'ye uy). "Testsieger", "Nr. 1" gibi kanıtsız ifadeler yok.
- Teslimat süresi, iade ve garanti hakkında söz verme (mağaza politikası belirler).
- Sadece istenen JSON'u döndür.`;
  const istek = `Ürün: ${o.ad}
Rakip sayfa başlığı (sadece ne olduğunu anlamak için, kopyalama): ${o.rakipBaslik || '-'}
Tedarikçi başlığı: ${o.tedarikBaslik || '-'}
Hedef satış fiyatı: ${o.fiyat ? o.fiyat.toFixed(2) + ' €' : '-'}
Notlar: ${o.notlar || '-'}

Şu JSON'u üret:
{"baslik": "Almanca ürün adı, en fazla 60 karakter, marka yok",
 "alt_baslik": "tek cümlelik fayda vaadi",
 "aciklama_html": "<p>…</p><ul><li>…</li></ul> biçiminde 120-200 kelimelik Almanca açıklama; sorun → çözüm → kullanım → ne kutudan çıkar",
 "maddeler": ["5 kısa fayda maddesi"],
 "etiketler": ["6-10 Almanca Shopify etiketi"],
 "seo_baslik": "en fazla 60 karakter",
 "seo_aciklama": "en fazla 155 karakter",
 "urun_tipi": "Almanca kategori",
 "reklam_kancalari": ["TikTok/Reels için 5 Almanca ilk-3-saniye kancası"],
 "gorsel_sahneleri": ["3 İngilizce görsel sahne tarifi: 1) clean white studio packshot, 2) lifestyle in a modern German home, 3) close-up in use"]}`;
  return jsonAl<UrunMetni>(await claude(sistem, istek));
}

// ---------- POD tasarım brifi ----------
export type PodFikir = { ad: string; slogan: string; ceviri: string; konsept: string; stil: string; renkler: string; urun: string; gorsel_istemi: string };

export async function podBrifiUret(o: { tema: string; ornekler: string[]; tip?: string | null }): Promise<PodFikir[]> {
  const sistem = `Sen Almanya pazarı için print-on-demand (tişört, hoodie, tasa) tasarımcısısın.
- Fikirler TAMAMEN ÖZGÜN olmalı. Örnek reklam metinleri sadece kitleyi anlamak için; slogan, kelime oyunu ya da görseli kopyalama.
- Telifli karakter, marka, logo, ünlü kişi, film/dizi/şarkı alıntısı YOK. Tescilli olabilecek popüler sloganları kullanma.
- Almanca sloganlar doğal, kısa (en fazla 6 kelime), hedef kitlenin konuştuğu dilde. Hakaret veya ayrımcılık yok.
- Sadece istenen JSON dizisini döndür.`;
  const istek = `Niş: ${o.tema}
Ürün tipi: ${o.tip || 'T-Shirt veya Hoodie'}
Bu nişteki rakip reklamlardan örnek metinler (kopyalama, sadece kitle için):
${o.ornekler.slice(0, 8).map((x, i) => `${i + 1}. ${x.slice(0, 200)}`).join('\n')}

6 farklı tasarım fikri üret. JSON dizisi:
[{"ad":"kısa Türkçe fikir adı","slogan":"Almanca slogan","ceviri":"sloganın Türkçesi","konsept":"Türkçe 1-2 cümle: neden bu kitleye tutar","stil":"tipografi/illüstrasyon stili (Türkçe)","renkler":"baskı renkleri ve önerilen kumaş rengi","urun":"T-Shirt/Hoodie/Tasse","gorsel_istemi":"İngilizce, baskıya hazır tasarım için görsel üretim istemi: centered print design, transparent or plain background, no mockup, exact German text in quotes, flat vector style"}]`;
  const j = jsonAl<PodFikir[] | { fikirler: PodFikir[] }>(await claude(sistem, istek, 3000));
  return Array.isArray(j) ? j : j.fikirler;
}

// ---------- Görseller ----------
const b64Bayt = (s: string): Uint8Array => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function yukle(png: Uint8Array, yol: string): Promise<string> {
  const s = (db() as any).storage.from(KOVA);
  const { error } = await s.upload(yol, png, { contentType: 'image/png', upsert: true });
  if (error) throw new Error(`Görsel kaydedilemedi (Supabase Storage "${KOVA}" kovası var mı?): ${error.message}`);
  return s.getPublicUrl(yol).data.publicUrl as string;
}

async function openaiGorsel(yol: '/images/edits' | '/images/generations', govde: FormData | object): Promise<string[]> {
  const k = process.env.OPENAI_API_KEY;
  if (!k) throw new Error('OPENAI_API_KEY eksik.');
  const form = govde instanceof FormData;
  const r = await fetch(`https://api.openai.com/v1${yol}`, {
    method: 'POST',
    headers: form ? { Authorization: `Bearer ${k}` } : { Authorization: `Bearer ${k}`, 'content-type': 'application/json' },
    body: form ? (govde as FormData) : JSON.stringify(govde),
    signal: AbortSignal.timeout(150_000),
  });
  if (!r.ok) throw new Error(`Görsel API ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const j = await r.json();
  return (j.data || []).map((x: any) => x.b64_json).filter(Boolean);
}

// Tedarikçi fotoğrafını referans alıp yeni ürün fotoğrafları üretir (rakibin fotoğrafı KULLANILMAZ).
export async function urunGorselleriUret(referansUrl: string, sahneler: string[], klasor: string): Promise<string[]> {
  const ref = await fetch(referansUrl, { signal: AbortSignal.timeout(20_000) });
  if (!ref.ok) throw new Error('Tedarikçi fotoğrafı indirilemedi.');
  const tip = ref.headers.get('content-type') || 'image/jpeg';
  const bayt = new Uint8Array(await ref.arrayBuffer());
  const sonuc = await Promise.all(sahneler.slice(0, 3).map(async (sahne, i) => {
    const f = new FormData();
    f.append('model', GORSEL_MODEL());
    f.append('image', new Blob([bayt], { type: tip }), tip.includes('png') ? 'ref.png' : 'ref.jpg');
    f.append('prompt', `Professional e-commerce product photo of exactly the product shown in the reference image (same shape, color and details). Scene: ${sahne}. Photorealistic, soft natural light, high detail, no text, no logos, no watermarks, no people's faces.`);
    f.append('size', '1024x1024');
    f.append('quality', process.env.OPENAI_IMAGE_QUALITY || 'medium');
    const b64 = (await openaiGorsel('/images/edits', f))[0];
    if (!b64) return null;
    return yukle(b64Bayt(b64), `${klasor}/${Date.now()}-${i}.png`);
  }));
  return sonuc.filter((x): x is string => !!x);
}

export async function tasarimGorseliUret(istem: string, klasor: string): Promise<string> {
  const b64 = (await openaiGorsel('/images/generations', {
    model: GORSEL_MODEL(), size: '1024x1024', quality: process.env.OPENAI_IMAGE_QUALITY || 'medium', background: 'transparent',
    prompt: `${istem}. Print-ready apparel design only, centered, no t-shirt mockup, no watermark, crisp edges, correct German spelling of the quoted text.`,
  }))[0];
  if (!b64) throw new Error('Görsel üretilemedi.');
  return yukle(b64Bayt(b64), `${klasor}/${Date.now()}.png`);
}
