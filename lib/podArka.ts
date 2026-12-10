// POD mockup'ına yaşam tarzı arka planı: giysi (ve baskı) piksel piksel korunur, sadece düz arka plan değişir.
// 1) Kenarlardan taşma doldurma ile düz arka planı bul → maske  2) OpenAI ile sadece arka planı boya
// 3) Orijinal giysiyi üstüne geri yapıştır (baskıdaki yazı asla bozulmaz).
import sharp from 'sharp';

const BOY = 1024;

async function indir(url: string): Promise<Uint8Array> {
  const r = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error('Mockup indirilemedi');
  return new Uint8Array(await r.arrayBuffer());
}

// Düz arka plan maskesi: köşe rengine benzeyen ve kenara bağlı pikseller = arka plan
function arkaPlanMaskesi(rgb: Uint8Array, en: number, boy: number, tol = 22): Uint8Array {
  const n = en * boy, arka = new Uint8Array(n);
  const k = [0, en - 1, (boy - 1) * en, n - 1].map(i => [rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]]);
  const ref = [0, 1, 2].map(c => Math.round(k.reduce((s, x) => s + x[c], 0) / 4));
  const benzer = (i: number) => Math.abs(rgb[i * 3] - ref[0]) + Math.abs(rgb[i * 3 + 1] - ref[1]) + Math.abs(rgb[i * 3 + 2] - ref[2]) <= tol * 3;
  const yigin = new Int32Array(n); let ust = 0;
  const it = (i: number) => { if (!arka[i] && benzer(i)) { arka[i] = 1; yigin[ust++] = i; } };
  for (let x = 0; x < en; x++) { it(x); it((boy - 1) * en + x); }
  for (let y = 0; y < boy; y++) { it(y * en); it(y * en + en - 1); }
  while (ust) {
    const i = yigin[--ust], x = i % en;
    if (x > 0) it(i - 1); if (x < en - 1) it(i + 1); if (i >= en) it(i - en); if (i < n - en) it(i + en);
  }
  return arka;
}

export async function podArkaPlan(mockupUrl: string, sahne: string, yukle: (b: Uint8Array, yol: string) => Promise<string>, yol: string): Promise<string | null> {
  const k = process.env.OPENAI_API_KEY;
  if (!k) return null;
  const ham = await indir(mockupUrl);
  const { data: rgb, info } = await sharp(ham).resize(BOY, BOY, { fit: 'contain', background: '#ffffff' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const arka = arkaPlanMaskesi(rgb, info.width, info.height);
  const oran = arka.reduce((s, v) => s + v, 0) / arka.length;
  if (oran < 0.25 || oran > 0.95) return null; // düz arka plan yok (ör. model fotoğrafı) → dokunma
  // Maske: arka plan şeffaf (boyanacak), giysi opak (korunacak)
  const maskeRaw = new Uint8Array(BOY * BOY * 4);
  const giysiRaw = new Uint8Array(BOY * BOY * 4);
  for (let i = 0; i < BOY * BOY; i++) {
    const a = arka[i] ? 0 : 255;
    maskeRaw[i * 4] = maskeRaw[i * 4 + 1] = maskeRaw[i * 4 + 2] = 0; maskeRaw[i * 4 + 3] = a;
    giysiRaw[i * 4] = rgb[i * 3]; giysiRaw[i * 4 + 1] = rgb[i * 3 + 1]; giysiRaw[i * 4 + 2] = rgb[i * 3 + 2]; giysiRaw[i * 4 + 3] = a;
  }
  const raw = { raw: { width: BOY, height: BOY, channels: 4 as const } };
  const goruntuPng = await sharp(rgb, { raw: { width: BOY, height: BOY, channels: 3 } }).png().toBuffer();
  const maskePng = await sharp(maskeRaw, raw).png().toBuffer();
  // Kenar yumuşatma: giysi katmanının alfasını 1 px bulanıklaştır
  const giysiPng = await sharp(giysiRaw, raw).png().toBuffer();

  const f = new FormData();
  f.append('model', process.env.OPENAI_IMAGE_MODEL || 'gpt-image-1');
  f.append('image', new Blob([goruntuPng as any], { type: 'image/png' }), 'mockup.png');
  f.append('mask', new Blob([maskePng as any], { type: 'image/png' }), 'mask.png');
  f.append('prompt', `Replace ONLY the transparent background area with a photorealistic lifestyle scene: ${sahne}. The garment in the opaque area must stay exactly as it is, as if it hangs naturally in this scene, with a soft realistic shadow. Warm natural light, shallow depth of field, no people, no text, no logos.`);
  f.append('size', '1024x1024');
  const r = await fetch('https://api.openai.com/v1/images/edits', { method: 'POST', headers: { Authorization: `Bearer ${k}` }, body: f, signal: AbortSignal.timeout(120_000) });
  if (!r.ok) return null;
  const b64 = (await r.json())?.data?.[0]?.b64_json;
  if (!b64) return null;
  const sonuc = await sharp(Buffer.from(b64, 'base64')).resize(BOY, BOY)
    .composite([{ input: giysiPng, blend: 'over' }]).jpeg({ quality: 88 }).toBuffer();
  return yukle(new Uint8Array(sonuc), yol);
}
