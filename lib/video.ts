// 🎬 Organik video paketi (ürün başına):
//  1) 15 Almanca senaryo (kanca → kutu açılışı → ritimde gösterim → "Kommentiere 'WORT'")
//  2) Gerçek ürün fotoğrafından 9:16, 5 sn'lik yapay zekâ klipleri (Higgsfield image-to-video), bütçe sınırlı
//  3) En iyi 3 senaryo için Almanca seslendirme (OpenAI TTS)
// Her şey ayarlar tablosunda "video:<ürün no>" altında tutulur; dosyalar Supabase Storage'a kalıcı kopyalanır.
// Yapay zekâ klipleri TikTok/Instagram'da "KI-generiert" etiketiyle paylaşılmalı.
import { db } from './db';
import { KOVA } from './ai';

export type Senaryo = { baslik: string; kanca: string; sahneler: { sn: string; goruntu: string; yazi: string }[]; seslendirme: string; kelime: string; muzik: string };
export type Klip = { istem: string; url?: string; durum: 'bekliyor' | 'hazir' | 'hata'; hata?: string; model?: string };
export type VideoPaket = { urunId: string; baslik: string; tarih: string; durum: 'uretiliyor' | 'hazir' | 'hata'; mesaj?: string; senaryolar: Senaryo[]; klipler: Klip[]; sesler: { senaryo: number; url: string }[] };

const TABAN = 'https://api.higgsfield.ai';
const hfAnahtar = () => {
  const tek = (process.env.HF_API_KEY || '').trim();
  if (tek) return tek.replace(/^Key\s+/i, '');
  const id = (process.env.HF_API_KEY_ID || '').trim(), sec = (process.env.HF_API_KEY_SECRET || '').trim();
  return id && sec ? `${id}:${sec}` : '';
};
const bas = () => ({ Authorization: `Key ${hfAnahtar()}`, 'Content-Type': 'application/json' });
// Denenecek image-to-video modelleri (ilk çalışan kullanılır). Vercel'de HF_VIDEO_ENDPOINT ile sabitlenebilir.
const ADAYLAR = () => [process.env.HF_VIDEO_ENDPOINT, 'kling-video/v2.5-turbo/standard/image-to-video', 'bytedance/seedance/v1/pro/fast/image-to-video', 'bytedance/seedance/v1/lite/image-to-video', 'higgsfield-ai/dop/standard']
  .filter(Boolean).map(x => String(x).replace(/^\/+/, ''));
const anahtar = (urunId: string) => `video:${urunId.split('/').pop()}`;

export async function videoPaketi(urunId: string): Promise<VideoPaket | null> {
  const { data } = await db().from('ayarlar').select('deger').eq('anahtar', anahtar(urunId)).maybeSingle();
  if (!data?.deger) return null;
  return typeof data.deger === 'string' ? JSON.parse(data.deger) : data.deger;
}
async function kaydet(p: VideoPaket) {
  await db().from('ayarlar').upsert({ anahtar: anahtar(p.urunId), deger: JSON.stringify(p) }, { onConflict: 'anahtar' });
}
async function dosyaKaydet(url: string, yol: string, tip: string): Promise<string> {
  const r = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`İndirilemedi (${r.status})`);
  const s = (db() as any).storage.from(KOVA);
  const { error } = await s.upload(yol, new Uint8Array(await r.arrayBuffer()), { contentType: tip, upsert: true });
  if (error) throw new Error('Depoya kaydedilemedi: ' + error.message);
  return s.getPublicUrl(yol).data.publicUrl as string;
}

// --- Higgsfield: klip isteği gönder (model ve alan adı farklarına dayanıklı) ---
async function klipGonder(foto: string, istem: string): Promise<{ statusUrl: string; model: string }> {
  let son = '';
  for (const m of ADAYLAR()) {
    for (const govde of [
      { prompt: istem, image_url: foto, duration: 5, aspect_ratio: '9:16' },
      { prompt: istem, image_urls: [foto], duration: 5, aspect_ratio: '9:16' },
      { prompt: istem, image_url: foto },
    ]) {
      const r = await fetch(`${TABAN}/${m}`, { method: 'POST', headers: { ...bas(), 'Idempotency-Key': crypto.randomUUID() }, body: JSON.stringify(govde), signal: AbortSignal.timeout(30_000) }).catch(() => null);
      if (!r) continue;
      if (r.ok) { const j = await r.json(); return { statusUrl: j.status_url || `${TABAN}/requests/${j.request_id}/status`, model: m }; }
      son = `${m} → ${r.status}: ${(await r.text()).slice(0, 160)}`;
      if (r.status === 404) break;           // bu model yok: sıradakine geç
      if (r.status === 401 || r.status === 403) throw new Error('Higgsfield anahtarı kabul edilmedi.');
      if (/credit|balance|insufficient/i.test(son)) throw new Error('Higgsfield kredisi yetersiz.');
    }
  }
  throw new Error('Video modeli bulunamadı: ' + son);
}
async function klipBekle(statusUrl: string, bitis: number): Promise<string> {
  let bekle = 5000;
  while (Date.now() < bitis) {
    await new Promise(r => setTimeout(r, bekle)); bekle = Math.min(bekle + 2000, 10_000);
    const s = await fetch(statusUrl, { headers: bas(), signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (!s?.ok) continue;
    const d = await s.json();
    if (d.status === 'completed') { const u = d.video?.url || d.videos?.[0]?.url; if (!u) throw new Error('Video dönmedi.'); return u; }
    if (['failed', 'nsfw', 'canceled'].includes(d.status)) throw new Error(`Higgsfield: ${d.status}${d.error ? ' – ' + String(d.error).slice(0, 150) : ''}`);
  }
  throw new Error('Zaman aşımı (klip hâlâ üretiliyor olabilir).');
}

// --- OpenAI TTS: Almanca seslendirme ---
async function seslendir(metin: string): Promise<Uint8Array> {
  const r = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST', headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: process.env.OPENAI_TTS_MODEL || 'gpt-4o-mini-tts', voice: process.env.OPENAI_TTS_VOICE || 'nova', input: metin.slice(0, 1200), instructions: 'Sprich natürliches, lockeres Deutsch wie ein begeisterter TikTok-Creator, nicht wie Werbung.', response_format: 'mp3' }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!r.ok) throw new Error(`Seslendirme ${r.status}: ${(await r.text()).slice(0, 150)}`);
  return new Uint8Array(await r.arrayBuffer());
}

export async function videoUret(urunId: string): Promise<string> {
  const baslangic = Date.now();
  const { gql, urunMedyalari } = await import('./shopifyAdmin');
  const d: any = await gql(`query($id: ID!) { product(id: $id) { title descriptionHtml metafield(namespace: "vurus", key: "sayfa") { value } } }`, { id: urunId });
  const baslik = String(d.product?.title || '');
  let sayfa: any = {}; try { sayfa = JSON.parse(d.product?.metafield?.value || '{}'); } catch { /* */ }
  const aciklama = String(d.product?.descriptionHtml || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 1500);
  // Gerçek ürün fotoğrafları (bizim ürettiğimiz infografik/çeviri/slayt görselleri hariç)
  const fotolar = (await urunMedyalari(urunId)).map(m => m.url).filter(u => u && !/\/(hf-|de-|parca-|info-|\d{13}-\d\.png)/.test(u.split('?')[0]));
  const p: VideoPaket = { urunId, baslik, tarih: new Date().toISOString(), durum: 'uretiliyor', mesaj: 'Senaryolar yazılıyor…', senaryolar: [], klipler: [], sesler: [] };
  await kaydet(p);
  try {
    // 1) Senaryolar + klip istemleri
    const { claudeJson } = await import('./ai');
    const S = { type: 'string' } as const;
    const r = await claudeJson<{ senaryolar: Senaryo[]; klipler: string[] }>(
      `Du bist ein deutscher TikTok/Reels-Creator für organische Produktvideos (kein Werbe-Ton). Schreibe 15 UNTERSCHIEDLICHE Kurzvideo-Skripte (15–25 Sek.) für das Produkt.
Struktur jedes Skripts: 1) Hook in den ersten 2 Sek. (Problem, Neugier oder überraschender Moment – jedes Skript ein anderer Hook-Typ), 2) Unboxing/erster Blick, 3) Produkt in Aktion im Rhythmus (Beat-Drop), 4) Schluss: "Kommentiere '<WORT>' und ich schick dir den Link" mit EINEM kurzen, produktbezogenen deutschen Wort in Großbuchstaben.
Regeln: keine Heilversprechen, keine erfundenen Zahlen/Tests, keine Fake-Bewertungen, keine Preise, keine Marken. Szenen kurz und filmbar mit dem Handy. "yazi" = kurzer Bildschirmtext (max. 6 Wörter).
Zusätzlich 4 englische Bewegungs-Prompts ("klipler") für ein KI-Bild-zu-Video-Modell, das aus dem echten Produktfoto einen 5-Sek.-Clip macht: nur Kamerabewegung, Licht und realistische Handlung mit GENAU diesem Produkt (keine neuen Teile, kein Text, keine Logos), vertikal, ruhige realistische Bewegung.`,
      `Produkt: ${baslik}\nProblem: ${sayfa.problem || ''}\nNutzen: ${(sayfa.maddeler || []).join('; ')}\nBeschreibung: ${aciklama}`,
      { type: 'object', properties: { senaryolar: { type: 'array', items: { type: 'object', properties: { baslik: S, kanca: S, sahneler: { type: 'array', items: { type: 'object', properties: { sn: S, goruntu: S, yazi: S }, required: ['sn', 'goruntu', 'yazi'] } }, seslendirme: S, kelime: S, muzik: S }, required: ['baslik', 'kanca', 'sahneler', 'seslendirme', 'kelime', 'muzik'] } }, klipler: { type: 'array', items: S } }, required: ['senaryolar', 'klipler'] },
      12000, process.env.ANTHROPIC_ANALIZ_MODEL || 'claude-sonnet-5-5');
    p.senaryolar = (r.senaryolar || []).slice(0, 15);
    p.mesaj = 'Klipler ve seslendirmeler üretiliyor (2–4 dk)…';
    const adet = Math.max(1, Math.min(4, Number(process.env.VIDEO_KLIP_ADET || 4)));
    p.klipler = fotolar.length ? (r.klipler || []).slice(0, adet).map(istem => ({ istem, durum: 'bekliyor' as const })) : [];
    await kaydet(p);
    const klasor = `video/${urunId.split('/').pop()}`;
    const bitis = baslangic + 270_000;
    // 2) Klipler (paralel; her biri farklı ürün fotoğrafıyla) + 3) seslendirme
    const klipIsleri = p.klipler.map(async (k, i) => {
      try {
        const { statusUrl, model } = await klipGonder(fotolar[i % fotolar.length], k.istem);
        k.model = model;
        const url = await klipBekle(statusUrl, bitis);
        k.url = await dosyaKaydet(url, `${klasor}/klip-${Date.now()}-${i}.mp4`, 'video/mp4');
        k.durum = 'hazir';
      } catch (e: any) { k.durum = 'hata'; k.hata = String(e?.message || e).slice(0, 200); }
    });
    const sesIsleri = p.senaryolar.slice(0, 3).map(async (s, i) => {
      try {
        const b = await seslendir(s.seslendirme);
        const st = (db() as any).storage.from(KOVA); const yol = `${klasor}/ses-${Date.now()}-${i}.mp3`;
        const { error } = await st.upload(yol, b, { contentType: 'audio/mpeg', upsert: true });
        if (!error) p.sesler.push({ senaryo: i, url: st.getPublicUrl(yol).data.publicUrl });
      } catch { /* seslendirme opsiyonel */ }
    });
    await Promise.all([...klipIsleri, ...sesIsleri]);
    const hazir = p.klipler.filter(k => k.durum === 'hazir').length;
    p.durum = 'hazir';
    p.mesaj = `🎬 ${p.senaryolar.length} senaryo${p.klipler.length ? `, ${hazir}/${p.klipler.length} yapay zekâ klibi` : ' (ürün fotoğrafı bulunamadı, klip üretilmedi)'}, ${p.sesler.length} Almanca seslendirme hazır.${p.klipler.some(k => k.durum === 'hata') ? ' Bazı klipler üretilemedi: ' + (p.klipler.find(k => k.hata)?.hata || '') : ''}`;
    await kaydet(p);
    return p.mesaj;
  } catch (e: any) {
    p.durum = 'hata'; p.mesaj = 'Hata: ' + String(e?.message || e).slice(0, 300);
    await kaydet(p);
    return p.mesaj;
  }
}

export async function videoArkaPlan(urunId: string) {
  const base = (process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '')).replace(/\/$/, '');
  try { await fetch(`${base}/api/video?secret=${encodeURIComponent(process.env.CRON_SECRET || '')}&id=${encodeURIComponent(urunId)}`, { method: 'POST', signal: AbortSignal.timeout(3000) }); } catch { /* arka planda sürer */ }
}
