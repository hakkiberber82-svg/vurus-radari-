// Yapay zekâ: Almanca ürün metni (Claude) ve ürün/tasarım görselleri (OpenAI görsel modeli).
// Anahtarlar Vercel ortam değişkenlerinde: ANTHROPIC_API_KEY, OPENAI_API_KEY.
import { db } from './db';

// Ürün sayfaları için en güçlü model (Claude Fable); ANTHROPIC_MODEL ile değiştirilebilir.
const CLAUDE_MODEL = () => process.env.ANTHROPIC_MODEL || 'claude-fable-5-2';
// Aralık 2026: gpt-image-1 kapatıldı. Sunburst düzenleme (referans fotoğraf) için en isabetlisi.
const GORSEL_MODELLER = () => [process.env.OPENAI_IMAGE_MODEL, 'gpt-image-2.5-sunburst', 'gpt-image-2.5-flare', 'gpt-image-2'].filter(Boolean) as string[];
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

// Yapılandırılmış çıktı: Claude'u bir "araç" çağırmaya zorlar; API geçerli JSON nesnesi döndürür
// (metindeki tırnak/ölçü işaretleri JSON'u bozamaz).
export async function claudeJson<T>(sistem: string, istek: string, sema: object, maksToken = 4000, model = CLAUDE_MODEL(), serbest = false): Promise<T> {
  const k = process.env.ANTHROPIC_API_KEY;
  if (!k) throw new Error('ANTHROPIC_API_KEY eksik.');
  // Bazı modeller (ör. Fable) aracı zorunlu kılmayı desteklemiyor: o zaman "auto" ile iste.
  const zorla = !serbest && !/fable|mythos/i.test(model);
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': k, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model, max_tokens: maksToken, system: sistem + '\nSonucu MUTLAKA "cikti" aracını çağırarak döndür; ayrıca düz metin yazma.',
      messages: [{ role: 'user', content: istek }],
      tools: [{ name: 'cikti', description: 'Sonucu bu araçla döndür.', input_schema: sema }],
      tool_choice: zorla ? { type: 'tool', name: 'cikti' } : { type: 'auto' },
    }),
    signal: AbortSignal.timeout(150_000),
  });
  if (!r.ok) {
    const t = await r.text();
    // Model bu parametreyi desteklemiyorsa güvenli modelle bir kez daha dene
    if (/credit balance|insufficient|billing/i.test(t)) { try { const { isKaydet } = await import('./durum'); await isKaydet('claude_kredi', 'Claude kredisi bitti: ' + t.slice(0, 150), false); } catch { /* */ } throw new Error('Claude kredisi bitti. Claude Console\'dan kredi yükle.'); }
    // Aracı zorunlu kılma desteklenmiyorsa aynı modelle "auto" dene
    if (r.status === 400 && zorla && /tool_choice/i.test(t)) return claudeJson<T>(sistem, istek, sema, maksToken, model, true);
    if (r.status === 400 && model !== 'claude-sonnet-5-5') return claudeJson<T>(sistem, istek, sema, maksToken, 'claude-sonnet-5-5', serbest);
    throw new Error(`Claude API ${r.status}: ${t.slice(0, 300)}`);
  }
  const j = await r.json();
  if (j.stop_reason === 'max_tokens' && maksToken < 12000) return claudeJson<T>(sistem, istek, sema, Math.min(16000, maksToken * 2), model, serbest);
  const arac = (j.content || []).find((c: any) => c.type === 'tool_use');
  if (arac?.input) return arac.input as T;
  try { return jsonAl<T>((j.content || []).map((c: any) => c.text || '').join('')); }
  catch {
    if (model !== 'claude-sonnet-5-5') return claudeJson<T>(sistem, istek, sema, maksToken, 'claude-sonnet-5-5', serbest);
    throw new Error('Yapay zekâ cevabı okunamadı; tekrar dene.');
  }
}

const S = { type: 'string' } as const;
const SA = { type: 'array', items: { type: 'string' } } as const;
const URUN_SEMA = {
  type: 'object',
  properties: {
    baslik: S, alt_baslik: S, problem_kisa: S, dertler: SA, maddeler: SA, problem: S, cozum: S,
    ozellikler: { type: 'array', items: { type: 'object', properties: { ikon: S, baslik: S, metin: S }, required: ['ikon', 'baslik', 'metin'] } },
    adimlar: SA,
    karsilastirma: { type: 'array', items: { type: 'object', properties: { ozellik: S, biz: S, klasik: S }, required: ['ozellik', 'biz', 'klasik'] } },
    sss: { type: 'array', items: { type: 'object', properties: { soru: S, cevap: S }, required: ['soru', 'cevap'] } },
    kutu_icerigi: SA, etiketler: SA, seo_baslik: S, seo_aciklama: S, urun_tipi: S, koleksiyon: S,
    onerilen_fiyat: { type: 'number' }, reklam_kancalari: SA, gorsel_sahneleri: SA,
    tedarikci_sec: { type: 'number' }, tedarik_notu: S,
  },
  required: ['baslik', 'alt_baslik', 'maddeler', 'problem', 'cozum', 'ozellikler', 'adimlar', 'karsilastirma', 'sss', 'kutu_icerigi', 'etiketler', 'seo_baslik', 'seo_aciklama', 'urun_tipi', 'koleksiyon', 'reklam_kancalari', 'gorsel_sahneleri'],
};
const POD_SEMA = {
  type: 'object',
  properties: {
    fikirler: {
      type: 'array',
      items: { type: 'object', properties: { ad: S, slogan: S, ceviri: S, konsept: S, stil: S, renkler: S, urun: S, gorsel_istemi: S }, required: ['ad', 'slogan', 'ceviri', 'konsept', 'stil', 'renkler', 'urun', 'gorsel_istemi'] },
    },
  },
  required: ['fikirler'],
};

function jsonAl<T>(metin: string): T {
  const m = metin.match(/```(?:json)?\s*([\s\S]*?)```/) || metin.match(/(\{[\s\S]*\})/);
  return JSON.parse((m ? m[1] : metin).trim());
}

// ---------- Dönüşüm odaklı ürün sayfası ----------
export type UrunMetni = {
  baslik: string; alt_baslik: string; problem_kisa?: string; dertler?: string[]; aciklama_html: string; maddeler: string[]; etiketler: string[];
  seo_baslik: string; seo_aciklama: string; urun_tipi: string; koleksiyon: string; reklam_kancalari: string[]; gorsel_sahneleri: string[];
  problem: string; cozum: string; tedarikci_sec?: number; tedarik_notu?: string;
  ozellikler: { ikon: string; baslik: string; metin: string }[];
  adimlar: string[];
  karsilastirma: { ozellik: string; biz: string; klasik: string }[];
  sss: { soru: string; cevap: string }[];
  kutu_icerigi: string[];
  onerilen_fiyat?: number;
};

const kac = (s: any) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Temadan bağımsız görünen, satır içi stilli açıklama HTML'i. Sahte yorum, sahte sayaç, sahte stok yok.
export function sayfaHtml(m: UrunMetni, gorseller: string[]): string {
  const img = (u?: string) => (u ? `<p><img src="${kac(u)}" alt="${kac(m.baslik)}" style="width:100%;border-radius:14px;margin:8px 0"></p>` : '');
  const kutu = 'border:1px solid #e6e8ec;border-radius:14px;padding:18px;margin:18px 0';
  const ozellik = (m.ozellikler || []).slice(0, 6).map(o =>
    `<div style="flex:1 1 200px;background:#f6f8fb;border-radius:12px;padding:14px"><div style="font-size:26px;line-height:1">${kac(o.ikon)}</div><strong style="display:block;margin:8px 0 4px">${kac(o.baslik)}</strong><span style="color:#4a5568">${kac(o.metin)}</span></div>`).join('');
  const adimlar = (m.adimlar || []).slice(0, 4).map((s, i) =>
    `<li style="display:flex;gap:12px;align-items:flex-start;margin:10px 0"><span style="flex:none;width:28px;height:28px;border-radius:50%;background:#111827;color:#fff;display:inline-flex;align-items:center;justify-content:center;font-weight:700">${i + 1}</span><span>${kac(s)}</span></li>`).join('');
  const tablo = (m.karsilastirma || []).slice(0, 6).map(k =>
    `<tr><td style="padding:10px;border-bottom:1px solid #e6e8ec">${kac(k.ozellik)}</td><td style="padding:10px;border-bottom:1px solid #e6e8ec;text-align:center;font-weight:600;color:#0f7a43">${kac(k.biz)}</td><td style="padding:10px;border-bottom:1px solid #e6e8ec;text-align:center;color:#6b7280">${kac(k.klasik)}</td></tr>`).join('');
  const sss = (m.sss || []).slice(0, 6).map(q =>
    `<details style="border-bottom:1px solid #e6e8ec;padding:12px 0"><summary style="cursor:pointer;font-weight:600">${kac(q.soru)}</summary><p style="margin:8px 0 0;color:#4a5568">${kac(q.cevap)}</p></details>`).join('');
  return [
    `<p style="font-size:1.15em;font-weight:600;margin:0 0 10px">${kac(m.alt_baslik)}</p>`,
    `<ul style="list-style:none;padding:0;margin:0 0 14px">${(m.maddeler || []).slice(0, 5).map(x => `<li style="margin:6px 0">✅ ${kac(x)}</li>`).join('')}</ul>`,
    img(gorseller[1]),
    m.problem ? `<div style="${kutu}"><h3 style="margin:0 0 6px">Kennst du das?</h3><p style="margin:0;color:#4a5568">${kac(m.problem)}</p><h3 style="margin:14px 0 6px">Die Lösung</h3><p style="margin:0">${kac(m.cozum)}</p></div>` : '',
    ozellik ? `<h3>Darum lohnt es sich</h3><div style="display:flex;flex-wrap:wrap;gap:12px;margin:10px 0 18px">${ozellik}</div>` : '',
    img(gorseller[2]),
    adimlar ? `<h3>So einfach geht's</h3><ol style="list-style:none;padding:0;margin:0 0 18px">${adimlar}</ol>` : '',
    tablo ? `<h3>Im Vergleich</h3><table style="width:100%;border-collapse:collapse;margin:8px 0 18px"><thead><tr><th style="text-align:left;padding:10px;border-bottom:2px solid #111827"></th><th style="padding:10px;border-bottom:2px solid #111827">Unsere Lösung</th><th style="padding:10px;border-bottom:2px solid #111827;color:#6b7280">Herkömmlich</th></tr></thead><tbody>${tablo}</tbody></table>` : '',
    (m.kutu_icerigi || []).length ? `<div style="${kutu}"><h3 style="margin:0 0 6px">Lieferumfang</h3><ul style="margin:0;padding-left:18px">${m.kutu_icerigi.map(x => `<li>${kac(x)}</li>`).join('')}</ul></div>` : '',
    sss ? `<h3>Häufige Fragen</h3>${sss}` : '',
    `<p style="display:flex;flex-wrap:wrap;gap:16px;justify-content:center;color:#4a5568;margin-top:22px">🔒 Sichere Bezahlung &nbsp; ↩️ 14 Tage Widerrufsrecht &nbsp; 💬 Persönlicher Kundenservice</p>`,
  ].filter(Boolean).join('\n');
}

export async function urunMetniUret(o: { ad: string; rakipBaslik?: string | null; tedarikBaslik?: string | null; tedarikler?: string[]; fiyat?: number | null; alis?: number | null; notlar?: string | null; reklamMetinleri?: string[]; tedarikDetay?: string | null; amazon?: string | null }): Promise<UrunMetni> {
  const sistem = `Sen Almanya'da dönüşüm oranı yüksek Shopify ürün sayfaları yazan uzman bir e-ticaret metin yazarısın (CRO uzmanı).
Hedef: ziyaretçiyi 5 saniyede ikna eden, net, güven veren, mobilde kolay okunan bir sayfa.
Sayfa mantığı her zaman: ÖNCE PROBLEM (müşterinin kendini tanıdığı dert), SONRA ÇÖZÜM (bu ürün). Ürün özelliklerini değil, dertten kurtuluşu sat.
Kurallar:
- Müşteri metinleri doğal Almanca, samimi "du" hitabıyla. Kısa cümleler, somut fayda, duygusal + mantıksal ikna.
- Rakip metnini, marka adlarını ve rakip reklam cümlelerini KOPYALAMA; tamamen özgün yaz. Rakip reklam metinleri sadece müşterinin hangi derdine dokunulduğunu anlaman için.
- Almanya hukuku: kanıtsız iddia yok (UWG), sağlık/tıbbi vaat yok (HWG), "Testsieger/Nr. 1/klinisch getestet" yok, sahte müşteri yorumu, sahte geri sayım, sahte stok azlığı, sahte indirim (Streichpreis) YOK. Teslimat süresi ve garanti vaadi verme.
- ÜRÜNÜN KİMLİĞİ "Ürün" alanı ve rakip reklamlarıdır. Tedarikçi başlıkları sadece malzeme/teknik detay içindir; ürünün ana işlevini (ör. sakinleştirici, ısıtmalı, LED'li) ASLA düşürme, başlıkta ve maddelerde koru.
- Ana işlev sağlıkla/sakinleşmeyle ilgiliyse tıbbi vaat verme ama işlevi anlat: "mit entspannendem Duft", "kann zu mehr Ruhe beitragen" gibi yumuşak, dürüst ifadeler kullan; "heilt", "garantiert", "gegen Angststörung" yok.
- Tedarikçi listesinden "Ürün"ü EN İYİ anlatan adayı seç (tedarikci_sec = sıra numarası). Hiçbiri aynı ürün değilse 0 yaz ve tedarik_notu alanında Türkçe kısaca nedenini söyle.
- Karşılaştırma tablosu başka bir markayı değil "herkömmliche Lösungen" genel alternatifini karşılaştırır ve dürüst olur.
- "Tedarikçi ürün sayfası" ve "Amazon.com araştırması" verilirse: ölçü, malzeme, kapasite, kutu içeriği gibi GERÇEK bilgileri buradan al (uydurma). Amazon metnini ve cümlelerini KOPYALAMA; müşteri yorumlarındaki övgüleri fayda maddelerine, şikâyetleri SSS'e (dürüst cevapla) çevir.
- MALZEME ve TEKNİK İDDİA KURALI: Tedarikçi verisi Çin'den gelir ve sık sık yanlıştır (ör. metal iskeletli masaya "Material: Wood" yazar). Malzemeyi PARÇA PARÇA yaz (Gestell/Rahmen, Platte, Bezug…) ve sadece veri o parça için AÇIKÇA söylüyorsa. Emin değilsen "Holzoptik", "robustes Gestell" gibi tarafsız ifade kullan ya da malzemeden hiç bahsetme; SSS'e malzeme sorusu koyma. "Laut Hersteller" diye belirsiz veri aktarma. Elektrikli parçalarda (Steckdose, Akku) güç, sertifika (CE, VDE, TÜV) veya güvenlik iddiası UYDURMA.
- Sadece istenen JSON'u döndür.`;
  const istek = `Ürün: ${o.ad}
Rakip sayfa başlığı (anlamak için): ${o.rakipBaslik || '-'}
Tedarikçi adayları (AliExpress görsel araması):
${(o.tedarikler && o.tedarikler.length ? o.tedarikler : [o.tedarikBaslik || '-']).map((t, i) => `${i + 1}. ${t}`).join('\n')}
Alış fiyatı: ${o.alis ? o.alis.toFixed(2) + ' €' : '-'}  Planlanan satış fiyatı: ${o.fiyat ? o.fiyat.toFixed(2) + ' €' : '-'}
Rakip reklamlardan örnekler (kopyalama, sadece müşterinin derdini anla):
${(o.reklamMetinleri || []).slice(0, 5).map((x, i) => `${i + 1}. ${x.slice(0, 220)}`).join('\n') || '-'}
Notlar: ${o.notlar || '-'}
${o.tedarikDetay ? `
Tedarikçi ürün sayfası (gerçek ürün bilgisi):
${o.tedarikDetay}
` : ''}${o.amazon ? `
Amazon.com araştırması (aynı tür ürünler; kopyalama, bilgi ve müşteri dili için):
${o.amazon}
` : ''}
JSON:
{"baslik":"Almanca ürün adı, en fazla 60 karakter, marka yok, ana fayda içersin",
 "alt_baslik":"PROBLEM→ÇÖZÜM kancası, tek cümle: önce müşterinin derdi, sonra ürünün çözümü (ör. 'Nasse Beine auf dem Seniorenmobil? Dieses Cape hält dich rundum trocken.')",
 "problem_kisa":"müşterinin derdi, kısa soru cümlesi, en fazla 9 kelime (ör. 'Nasse Beine bei jeder Fahrt im Regen?')",
 "dertler":["müşterinin yaşadığı 3 somut, kısa dert (her biri en fazla 6 kelime)"],
 "maddeler":["5 kısa fayda maddesi (en fazla 8 kelime)"],
 "problem":"müşterinin yaşadığı sorun, 2 cümle",
 "cozum":"ürün bunu nasıl çözüyor, 2 cümle",
 "ozellikler":[{"ikon":"tek emoji","baslik":"2-4 kelime","metin":"1 cümle"}],
 "adimlar":["3 kullanım adımı"],
 "karsilastirma":[{"ozellik":"kriter","biz":"✔ kısa","klasik":"✘ kısa"}],
 "sss":[{"soru":"gerçek satın alma itirazı","cevap":"dürüst kısa cevap"}],
 "kutu_icerigi":["kutudan çıkanlar"],
 "etiketler":["6-10 Almanca etiket"],
 "seo_baslik":"en fazla 60 karakter","seo_aciklama":"en fazla 155 karakter",
 "urun_tipi":"Almanca ürün tipi","koleksiyon":"genel mağaza için Almanca ana kategori, şu listeden biri: Haushalt & Küche, Wohnen & Deko, Garten & Outdoor, Auto & Werkzeug, Haustier, Beauty & Pflege, Fitness & Sport, Baby & Kind, Elektronik & Gadgets, Mode & Accessoires, Geschenke",
 "onerilen_fiyat": "alış fiyatına ve rakip fiyatına göre önerdiğin satış fiyatı (sayı, .99 ile biten)",
 "reklam_kancalari":["TikTok/Reels için 5 Almanca ilk-3-saniye kancası"],
 "gorsel_sahneleri":["3 İngilizce sahne: 1) clean white studio packshot with soft shadow, 2) lifestyle scene in a modern German home showing the product in use, 3) close-up detail highlighting the main benefit"]}
Özellikler 4-6, karşılaştırma 4-5 satır, SSS 4-5 soru.`;
  const ist = istek.replace(/\n\nJSON:\n/, '\n\nSonucu cikti aracıyla, şu alanlarla döndür:\n');
  const eksik = (x: any) => !x?.maddeler?.length || !x?.ozellikler?.length || !x?.adimlar?.length || !x?.sss?.length || !x?.problem;
  // Uzun sayfa: yeterli token ver; bölümler eksik gelirse (kesilme/atlama) Sonnet ile bir kez daha yaz
  let m = await claudeJson<UrunMetni>(sistem, ist, URUN_SEMA, 9000).catch(() => null as any);
  if (eksik(m)) { const m2 = await claudeJson<UrunMetni>(sistem, ist, URUN_SEMA, 9000, process.env.ANTHROPIC_ANALIZ_MODEL || 'claude-sonnet-5-5').catch(() => null as any); if (m2 && (!m || !eksik(m2))) m = m2; }
  if (!m) throw new Error('Sayfa metni üretilemedi; tekrar dene.');
  m.aciklama_html = sayfaHtml(m, []);
  return m;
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
  const j = await claudeJson<{ fikirler: PodFikir[] }>(sistem, istek, POD_SEMA, 4000);
  return Array.isArray(j) ? (j as any) : j.fikirler;
}

// ---------- Görseller ----------
const b64Bayt = (s: string): Uint8Array => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export async function yukle(png: Uint8Array, yol: string): Promise<string> {
  const s = (db() as any).storage.from(KOVA);
  const { error } = await s.upload(yol, png, { contentType: 'image/png', upsert: true });
  if (error) throw new Error(`Görsel kaydedilemedi (Supabase Storage "${KOVA}" kovası var mı?): ${error.message}`);
  return s.getPublicUrl(yol).data.publicUrl as string;
}

// Dış bir görseli (ör. süreli Printful mockup linki) kalıcı olarak kendi depomuza al
export async function gorselKaydet(url: string, yol: string): Promise<string> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Görsel indirilemedi (${r.status})`);
  return yukle(new Uint8Array(await r.arrayBuffer()), yol);
}

// Higgsfield varsa ürün görselleri önce orada üretilir (maske/şeffaf arka plan gerektirenler OpenAI'da kalır); hata olursa OpenAI'ya düşer.
async function higgsfieldDene(kur: (model: string, sade: boolean) => FormData | object): Promise<string[] | null> {
  const { hfVar, hfGorsel, oranBul } = await import('@/lib/higgsfield');
  if (!hfVar() || process.env.HF_KAPALI === '1') return null;
  const g = kur('gpt-image-1', false);
  let prompt = '', size: string | null = null, maske = false, seffaf = false;
  const bloblar: Blob[] = [];
  if (g instanceof FormData) {
    prompt = String(g.get('prompt') || '');
    size = g.get('size') as string | null;
    maske = g.has('mask');
    seffaf = g.get('background') === 'transparent';
    for (const anah of ['image', 'image[]']) for (const v of g.getAll(anah)) if (v instanceof Blob) bloblar.push(v);
  } else {
    const o = g as any;
    prompt = String(o.prompt || ''); size = o.size || null; seffaf = o.background === 'transparent';
  }
  if (!prompt || maske || seffaf) return null;
  try {
    const urls: string[] = [];
    for (const b of bloblar) {
      const bayt = new Uint8Array(await b.arrayBuffer());
      urls.push(await yukle(bayt, `hf-girdi/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.png`));
    }
    const cikti = await hfGorsel(prompt, urls, oranBul(size));
    const sonuc: string[] = [];
    for (const u of cikti.slice(0, 1)) {
      const r = await fetch(u, { signal: AbortSignal.timeout(30_000) });
      if (!r.ok) continue;
      const bayt = new Uint8Array(await r.arrayBuffer());
      let ikili = ''; for (let i = 0; i < bayt.length; i += 0x8000) ikili += String.fromCharCode(...bayt.subarray(i, i + 0x8000));
      sonuc.push(btoa(ikili));
    }
    return sonuc.length ? sonuc : null;
  } catch (e) { console.error('Higgsfield → OpenAI yedeğine geçildi:', e); return null; }
}

async function openaiGorsel(yol: '/images/edits' | '/images/generations', kur: (model: string, sade: boolean) => FormData | object): Promise<string[]> {
  // Higgsfield sadece seçilmiş, satışı etkileyen görsellerde kullanılır (hfSlaytlar); diğerleri OpenAI'da kalır (maliyet)
  if (process.env.HF_HER_GORSEL === '1') { const hf = await higgsfieldDene(kur); if (hf) return hf; }
  const k = process.env.OPENAI_API_KEY;
  if (!k) throw new Error('OPENAI_API_KEY eksik.');
  let sonHata = '';
  // Model yoksa sıradakini dene; parametre desteklenmiyorsa (quality/background) sade istekle tekrar dene
  for (const model of GORSEL_MODELLER()) {
    for (const sade of [false, true]) {
      const govde = kur(model, sade);
      const form = govde instanceof FormData;
      const r = await fetch(`https://api.openai.com/v1${yol}`, {
        method: 'POST',
        headers: form ? { Authorization: `Bearer ${k}` } : { Authorization: `Bearer ${k}`, 'content-type': 'application/json' },
        body: form ? (govde as FormData) : JSON.stringify(govde),
        signal: AbortSignal.timeout(170_000),
      });
      if (r.ok) {
        const j = await r.json();
        return (j.data || []).map((x: any) => x.b64_json).filter(Boolean);
      }
      sonHata = `${r.status}: ${(await r.text()).slice(0, 300)}`;
      if (r.status !== 400 && r.status !== 404) throw new Error(`Görsel API ${sonHata}`);
      if (/model/i.test(sonHata) && /exist|not found|invalid_value|does not have access/i.test(sonHata)) break; // sıradaki model
    }
  }
  throw new Error(`Görsel API ${sonHata}`);
}

// Tedarikçi fotoğrafını referans alıp yeni ürün fotoğrafları üretir (rakibin fotoğrafı KULLANILMAZ).
export async function urunGorselleriUret(referansUrl: string, sahneler: string[], klasor: string, urunTarifi?: string | null): Promise<string[]> {
  const ref = await fetch(referansUrl, { signal: AbortSignal.timeout(20_000) });
  if (!ref.ok) throw new Error('Tedarikçi fotoğrafı indirilemedi.');
  const bayt = new Uint8Array(await ref.arrayBuffer());
  // Sunucunun söylediği tip güvenilmez (CJ "image/jpg" gönderiyor); dosyanın ilk baytlarına bak
  const tip = bayt[0] === 0x89 && bayt[1] === 0x50 ? 'image/png'
    : bayt[0] === 0xff && bayt[1] === 0xd8 ? 'image/jpeg'
    : bayt[8] === 0x57 && bayt[9] === 0x45 && bayt[10] === 0x42 && bayt[11] === 0x50 ? 'image/webp'
    : (ref.headers.get('content-type') || 'image/jpeg').replace('image/jpg', 'image/jpeg').split(';')[0];
  const sonuc = await Promise.all(sahneler.slice(0, 3).map(async (sahne, i) => {
    const b64 = (await openaiGorsel('/images/edits', (model, sade) => {
      const f = new FormData();
      f.append('model', model);
      f.append('image', new Blob([bayt as any], { type: tip }), tip.includes('png') ? 'ref.png' : tip.includes('webp') ? 'ref.webp' : 'ref.jpg');
      f.append('prompt', `Professional e-commerce product photo of exactly the product shown in the reference image (same shape, color and details).${urunTarifi ? ` The product is: ${urunTarifi}. Keep every distinctive part of it clearly visible and do not simplify it into a more ordinary product.` : ''} Scene: ${sahne}. Photorealistic, soft natural light, high detail, no text, no logos, no watermarks, no people's faces.`);
      f.append('size', '1024x1024');
      if (!sade) f.append('quality', process.env.OPENAI_IMAGE_QUALITY || 'medium');
      return f;
    }))[0];
    if (!b64) return null;
    return yukle(b64Bayt(b64), `${klasor}/${Date.now()}-${i}.png`);
  }));
  return sonuc.filter((x): x is string => !!x);
}

export async function tasarimGorseliUret(istem: string, klasor: string): Promise<string> {
  // Yapay zekâ bazen tasarımın yanına küçük bir hoodie/tişört önizlemesi çiziyor; bu baskıya da giriyor. Ürün kelimelerini temizle, açıkça yasakla.
  const temiz = istem.replace(/\b(t-?shirt|tee|hoodie|sweatshirt|shirt|mug|tasse|garment|apparel|mockup|mock-up)s?\b/gi, 'print');
  const prompt = `${temiz}. ONE single standalone artwork only, centered, filling the canvas. Do NOT draw any hoodie, shirt, garment, mug, product, model, preview, thumbnail or second smaller copy of the design. No mockup, no watermark, crisp edges, correct German spelling of the quoted text.`;
  const b64 = (await openaiGorsel('/images/generations', (model, sade) => sade
    ? { model, size: '1024x1024', prompt: prompt + ' Plain white background.' }
    : { model, size: '1024x1024', quality: process.env.OPENAI_IMAGE_QUALITY || 'medium', background: 'transparent', prompt }))[0];
  if (!b64) throw new Error('Görsel üretilemedi.');
  return yukle(b64Bayt(b64), `${klasor}/${Date.now()}.png`);
}

// Ürün analizi: Türkçe/Almanca ürün tarifini Almanya'daki reklamlarda geçen Almanca arama kelimelerine çevirir
export async function aramaKelimeleriUret(sorgu: string): Promise<string[]> {
  const r = await claudeJson<{ kelimeler: string[] }>(
    'Sen Almanya pazarını bilen bir e-ticaret araştırmacısısın. Verilen ürün için Meta Reklam Kütüphanesi\'nde (Almanya) arama yapılacak.',
    `Ürün: "${sorgu}"\nBu ürünün Almanca reklamlarında geçebilecek 3-4 kısa arama ifadesi üret (1-3 kelime). Satıcıların kullandığı gerçek ürün adlarını ve eş anlamlıları kullan, en yaygın olanı ilk sıraya koy. İlk ifade ÖZGÜL olsun: ürünü genel kategoriden ayıran kullanım alanını içersin (ör. "Elektromobil Regenponcho", sadece "Poncho" değil), çünkü Amazon.de fiyat karşılaştırması da bu ifadeyle yapılır. Marka adı, fiyat, "kaufen" gibi kelimeler ekleme.`,
    { type: 'object', properties: { kelimeler: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 4 } }, required: ['kelimeler'] },
    400,
  );
  return Array.isArray(r?.kelimeler) ? r.kelimeler.filter(k => typeof k === 'string').slice(0, 4) : [];
}

// Problem çözücü analizi: ucuz/hızlı modelle toplu (20'şer ürün)
export type ProblemSonuc = { no: number; urun_adi?: string; urun_adi_de?: string; problem: string; problem_tr: string; hedef_kitle: string; puan: number; aciliyet: number; wow: number; gosterilebilir: number; siradan: boolean; riskli?: boolean; risk_nedeni?: string; not: string };
export async function problemAnaliziUret(urunler: { no: number; ad: string; reklamlar: string[] }[]): Promise<ProblemSonuc[]> {
  const model = process.env.ANTHROPIC_HIZLI_MODEL || 'claude-haiku-5-5';
  const sistem = 'Sen Almanya pazarı için dropshipping ürün analistisin. Kazanan ürünler net ve acil bir derdi çözer, videoda 3 saniyede anlaşılır, mağazada kolay bulunmaz. Dürüst ve sert puanla: sıradan ürünlere düşük puan ver.';
  const istek = `Her ürün için analiz yap:
- problem: Almanca, müşterinin kendi ağzından kısa dert cümlesi (ör. "Mein Hund zieht ständig an der Leine"). Gerçek bir dert çözmüyorsa boş bırak.
- problem_tr: aynı derdin Türkçesi.
- urun_adi: Türkçe, ürünün GERÇEKTE ne olduğu, 2-6 kelime (reklam başlığı slogan/indirim/yanlış olabilir; ör. "Elektromobil için yağmur pançosu", "Katlanır duvar kurutmalığı").
- urun_adi_de: aynı ürünün Almanca kısa adı, 2-5 kelime (ör. "Elektromobil Regenponcho").
- hedef_kitle: Türkçe, kısa (ör. "köpek sahipleri, şehirde yaşayanlar").
- aciliyet, wow, gosterilebilir: 0-10.
- siradan: süpermarkette/Amazon'da her yerde olan basit ürünse true.
- puan: 0-100 toplam problem çözücü puanı (dert gücü + aciliyet + wow + gösterilebilirlik; sıradansa en fazla 40).
- riskli: true/false. SADECE şu durumlarda true (emin değilsen false): bilinen bir markanın kendi ürünü (Shark, Dyson, Apple, Philips…: marka hakkı), tıbbi cihaz/ölçüm (şeker, tansiyon ölçer: MDR), ilaç/takviye/kozmetik, silah, çocuk güvenliği riskli.
- risk_nedeni: riskli true ise kısa Türkçe neden, değilse boş.
- not: Türkçe tek cümle gerekçe.

Ürünler:
${urunler.map(u => `${u.no}. ${u.ad}${u.reklamlar.length ? ` | reklamdan: ${u.reklamlar.map(r => r.replace(/\s+/g, ' ').slice(0, 160)).join(' / ')}` : ''}`).join('\n')}`;
  const sema = { type: 'object', properties: { sonuclar: { type: 'array', items: { type: 'object', properties: {
    no: { type: 'number' }, urun_adi: S, urun_adi_de: S, problem: S, problem_tr: S, hedef_kitle: S, puan: { type: 'number' }, aciliyet: { type: 'number' }, wow: { type: 'number' }, gosterilebilir: { type: 'number' }, siradan: { type: 'boolean' }, riskli: { type: 'boolean' }, risk_nedeni: S, not: S,
  }, required: ['no', 'urun_adi', 'urun_adi_de', 'problem', 'problem_tr', 'hedef_kitle', 'puan', 'aciliyet', 'wow', 'gosterilebilir', 'siradan', 'not'] } } }, required: ['sonuclar'] };
  const r = await claudeJson<{ sonuclar: ProblemSonuc[] }>(sistem, istek, sema, 6000, model);
  return Array.isArray(r?.sonuclar) ? r.sonuclar : [];
}

// CJ araması için Almanca/Türkçe ürün adından kısa İngilizce arama ifadesi (ucuz model)
export async function ingilizceArama(ad: string): Promise<string> {
  const r = await claudeJson<{ kelime: string }>('Kısa ve doğru e-ticaret arama ifadeleri üretirsin.',
    `Ürün: "${ad}"\nCJdropshipping'de bu ürünü bulmak için 2-4 kelimelik İngilizce arama ifadesi yaz (marka, emoji, "angebot" gibi kelimeler olmadan).`,
    { type: 'object', properties: { kelime: S }, required: ['kelime'] }, 200, process.env.ANTHROPIC_HIZLI_MODEL || 'claude-haiku-5-5');
  return String(r?.kelime || '').trim();
}

// Amazon arama sonuçlarından hangilerinin aynı ürün türü olduğunu seçer (pazar yeri fiyat kontrolü)
export async function ayniUrunSec(urun: string, basliklar: string[]): Promise<number[]> {
  if (!basliklar.length) return [];
  const r = await claudeJson<{ ayni: number[] }>(
    'E-ticaret ürün eşleştiricisisin. SIKI eşleştirirsin: sadece müşterinin bizim ürün yerine gerçekten alabileceği, AYNI AYIRT EDİCİ ÖZELLİĞE sahip ürünleri seçersin. Aynı genel kategori YETMEZ (ör. bizimki "tüm vücudu örten perdeli Ganzkörper şemsiye" ise normal Taschenschirm/Regenschirm AYNI DEĞİL; bizimki "köpek için soğutma matı" ise normal battaniye AYNI DEĞİL). Aksesuar, yedek parça, alakasız ürünleri de seçmezsin. Emin değilsen seçme.',
    `Ürünümüz: "${urun}"\nAmazon.de arama sonuçları:\n${basliklar.map((b, i) => `${i + 1}. ${b.slice(0, 160)}`).join('\n')}\nBizim ürünümüzle AYNI ürün tipi (aynı ayırt edici özellik) olanların numaralarını ver (marka farkı önemli değil). Hiçbiri değilse boş liste.`,
    { type: 'object', properties: { ayni: { type: 'array', items: { type: 'integer' } } }, required: ['ayni'] },
    300, process.env.ANTHROPIC_HIZLI_MODEL || 'claude-haiku-5-5');
  return Array.isArray(r?.ayni) ? r.ayni.filter(n => Number.isInteger(n) && n >= 1 && n <= basliklar.length).map(n => n - 1) : [];
}

// Reklam başlığı ("NEU: Lockstoff, 2x stärker") arama için işe yaramaz: ürünün gerçekte ne olduğunu
// reklam metni ve problem analiziyle anlayıp İngilizce (AliExpress/TikTok) ve Almanca (Amazon/Meta) arama ifadesi üretir.
export async function urunAramaKelimeleri(g: { ad: string; problem?: string | null; hedef?: string | null; metinler?: string[] }): Promise<{ en: string; de: string; tanim: string }> {
  const r = await claudeJson<{ en: string; de: string; tanim: string }>(
    'E-ticaret ürün tanımlayıcısısın. Reklam başlıkları pazarlama sloganı olabilir; ürünün gerçekte NE olduğunu bul.',
    `Reklam başlığı: "${g.ad}"\n${g.problem ? `Çözdüğü dert: ${g.problem}\n` : ''}${g.hedef ? `Hedef kitle: ${g.hedef}\n` : ''}${(g.metinler || []).length ? `Reklam metinleri:\n${(g.metinler || []).map(m => '- ' + m.replace(/\s+/g, ' ').slice(0, 250)).join('\n')}\n` : ''}
en: AliExpress'te bu ürünü bulmak için 2-5 kelimelik İngilizce ürün adı; kullanım alanını içersin (ör. "mobility scooter rain poncho", sadece "poncho" değil). Marka, slogan, "neu", "angebot" yok.
de: Amazon.de'de aramak için 2-4 kelimelik Almanca ürün adı. ÖZGÜL olmalı: ürünü sıradan kategoriden ayıran kullanım alanını/hedefi içersin (ör. "Poncho" DEĞİL "Elektromobil Regenponcho"; "Abdeckung" DEĞİL "Grillabdeckung wasserdicht"). Tek kelimelik genel kategori adı verme.
tanim: Türkçe, ürünün ne olduğu tek kısa cümle.`,
    { type: 'object', properties: { en: S, de: S, tanim: S }, required: ['en', 'de', 'tanim'] },
    300, process.env.ANTHROPIC_HIZLI_MODEL || 'claude-haiku-5-5');
  return { en: String(r?.en || '').trim(), de: String(r?.de || '').trim(), tanim: String(r?.tanim || '').trim() };
}

// ABD POD reklamlarını Almanya POD temalarıyla aynı adlara eşler (tasarım değil, tema ölçülür)
export async function podTemaEsle(temaListesi: string[], reklamlar: { no: number; metin: string }[]): Promise<{ no: number; temalar: string[]; tip: string }[]> {
  const r = await claudeJson<{ sonuclar: { no: number; temalar: string[]; tip: string }[] }>(
    'Print-on-demand (baskılı tişört/hoodie/kupa) pazar analistisin. Reklamın hangi TEMAYA hitap ettiğini bulursun.',
    `Tema listesi (Kategori:Ad, Türkçe):\n${temaListesi.join(', ')}\n\nHer ABD reklamı için:
- temalar: listeden uyanlar ("kategori:Ad" biçiminde, birebir aynı yaz). Listede olmayan net bir niş varsa yeni ekle: "hobi:Pickleball", "kisi:Bonus baba" gibi (Türkçe ad). En fazla 4.
- tip: T-Shirt, Hoodie, Tasse ya da Diğer. Baskılı ürün değilse "Değil".

Reklamlar:\n${reklamlar.map(x => `${x.no}. ${x.metin.replace(/\s+/g, ' ').slice(0, 260)}`).join('\n')}`,
    { type: 'object', properties: { sonuclar: { type: 'array', items: { type: 'object', properties: { no: { type: 'number' }, temalar: { type: 'array', items: S }, tip: S }, required: ['no', 'temalar', 'tip'] } } }, required: ['sonuclar'] },
    6000, process.env.ANTHROPIC_HIZLI_MODEL || 'claude-haiku-5-5');
  return Array.isArray(r?.sonuclar) ? r.sonuclar : [];
}

// Almanya için özgün slogan fikirleri (ABD'deki tasarım kopyalanmaz)
export async function podSloganUret(temalar: { ad: string; ornekler: string[] }[]): Promise<{ ad: string; sloganlar: string[]; not: string }[]> {
  const r = await claudeJson<{ sonuclar: { ad: string; sloganlar: string[]; not: string }[] }>(
    'Almanya pazarı için baskılı tişört/hoodie sloganı yazan esprili bir metin yazarısın. Özgün yazarsın; ABD sloganlarını çevirmez, kopyalamazsın. Marka, ünlü isim, film/dizi alıntısı yok.',
    `Her tema için Almanca 3 kısa slogan (en fazla 6 kelime) ve Türkçe tek cümle not (Almanya'da nasıl konumlanır).\n${temalar.map(t => `- ${t.ad} (ABD'deki örnek reklam başlıkları, sadece tonu anlamak için: ${t.ornekler.slice(0, 3).join(' | ').slice(0, 300)})`).join('\n')}`,
    { type: 'object', properties: { sonuclar: { type: 'array', items: { type: 'object', properties: { ad: S, sloganlar: { type: 'array', items: S }, not: S }, required: ['ad', 'sloganlar', 'not'] } } }, required: ['sonuclar'] },
    3000, process.env.ANTHROPIC_HIZLI_MODEL || 'claude-haiku-5-5');
  return Array.isArray(r?.sonuclar) ? r.sonuclar : [];
}

// Kazanan FORMAT analizi: kanıtlı (uzun süredir yayında, çok mağazada) POD reklamlarının hangi tasarım FORMATI ile
// sattığını bulur (ör. "müşterinin seçtiği 4 ikon + isim", "çocuk fotoğraflı 90'lar bootleg kolaj"). Format telifli değildir;
// rakibin çizimi, sloganı ve fotoğrafı ise kopyalanmaz: her fikir özgün Almanca slogan ve özgün çizimle gelir.
export type PodFormat = PodFikir & { format: string; kanit: string; guven: 'yüksek' | 'orta' | 'düşük' };
export async function podFormatAnalizi(o: { tema: string; tip?: string | null; reklamlar: { gun: number; magaza: string; metin: string }[] }): Promise<PodFormat[]> {
  const sistem = `Sen Almanya POD pazarında kazanan ürünleri ayırt eden bir analistsin ve tasarımcısın.
- Kanıt sırası: uzun süredir kapanmayan reklam (30+ gün çok güçlü, 14+ orta, 7 altı sadece test) > aynı formatı kullanan farklı mağaza sayısı > aynı mağazanın aynı formata açtığı birden çok reklam.
- Dürüst ol: kanıt zayıfsa guven "düşük" yaz; "%100 tutar" gibi kesinlik yok. Ama kanıt zayıf olsa bile HER ZAMAN 3-4 format döndür (boş liste YOK); en iyi mevcut kanıtı kullan.
- Çıktı FORMAT ve ÖZGÜN fikir olmalı. Rakibin sloganını, çizimini, fotoğrafını, marka adını KOPYALAMA veya yakın taklit etme. Telifli karakter, logo, ünlü kişi yok.
- Sadece istenen JSON'u döndür.`;
  const istek = `Niş: ${o.tema}  Ürün tipi: ${o.tip || 'T-Shirt/Hoodie'}
Reklamlar (gün = kaç gündür yayında, mağaza, metin):
${o.reklamlar.slice(0, 30).map((r, i) => `${i + 1}. [${r.gun} gün · ${r.magaza}] ${r.metin.replace(/\s+/g, ' ').slice(0, 220)}`).join('\n')}

En güçlü kanıta sahip 3-4 FORMATI bul (mutlaka en az 3) ve her biri için özgün bir tasarım fikri üret. JSON:
{"formatlar":[{"format":"formatın kısa Türkçe adı","kanit":"Türkçe: hangi reklamlar, kaç gün, kaç mağaza","guven":"yüksek|orta|düşük","ad":"fikir adı","slogan":"YENİ Almanca slogan (en fazla 6 kelime)","ceviri":"Türkçesi","konsept":"Türkçe: neden bu formatta tutar","stil":"tipografi/illüstrasyon stili","renkler":"baskı renkleri + kumaş rengi","urun":"T-Shirt/Hoodie/Tasse","gorsel_istemi":"English prompt for an ORIGINAL print-ready design in this format: centered print design, plain background, no mockup, exact German text in quotes, flat vector style; no logos, no real people"}]}`;
  const r = await claudeJson<{ formatlar: PodFormat[] }>(sistem, istek, {
    type: 'object', properties: { formatlar: { type: 'array', items: { type: 'object', properties: {
      format: S, kanit: S, guven: S, ad: S, slogan: S, ceviri: S, konsept: S, stil: S, renkler: S, urun: S, gorsel_istemi: S,
    }, required: ['format', 'kanit', 'guven', 'ad', 'slogan', 'ceviri', 'konsept', 'stil', 'renkler', 'urun', 'gorsel_istemi'] }, minItems: 3, maxItems: 4 } }, required: ['formatlar'],
  }, 5000);
  const sira: Record<string, number> = { 'yüksek': 0, orta: 1, 'düşük': 2 };
  return (Array.isArray(r?.formatlar) ? r.formatlar : []).sort((a, b) => (sira[a.guven] ?? 3) - (sira[b.guven] ?? 3));
}

// Ölçekle: kazanan bir POD FORMATINI komşu nişlere uygular (ör. "Einmal mit Profis" iş esprisi → Elektriker, KFZ, Pflege…).
// Format serbesttir; slogan ve çizim her niş için özgün yazılır.
export async function podOlcekle(o: { reklamlar: string[]; tip?: string | null }): Promise<PodFormat[]> {
  const sistem = `Sen Almanya POD pazarında kazanan bir tasarım FORMATINI yeni nişlere taşıyan bir tasarımcısın.
- Önce reklamlardan formatı soyut olarak çıkar (yapı: karakter + üst/alt slogan, ikon seçimi + isim, fotoğraf kolajı vb.).
- Sonra bu formatı 6 FARKLI komşu nişe uygula (meslekler, hobiler, aile rolleri). Her niş için TAMAMEN YENİ Almanca slogan ve özgün çizim fikri.
- Rakibin sloganını, karakterini, çizimini, marka adını KOPYALAMA veya yakın taklit etme. Telifli karakter, logo, ünlü kişi yok.
- Sadece istenen JSON'u döndür.`;
  const istek = `Kazanan reklamlar (aynı tasarım, satıcı para basıyor):\n${o.reklamlar.slice(0, 8).map((x, i) => `${i + 1}. ${x.replace(/\s+/g, ' ').slice(0, 220)}`).join('\n')}
Ürün tipi: ${o.tip || 'T-Shirt/Hoodie'}
JSON: {"formatlar":[{"format":"formatın kısa Türkçe adı","kanit":"Türkçe: hangi niş ve neden tutar","guven":"orta","ad":"niş adı","slogan":"YENİ Almanca slogan","ceviri":"Türkçesi","konsept":"Türkçe kısa","stil":"stil","renkler":"renkler + kumaş","urun":"T-Shirt/Hoodie","gorsel_istemi":"English prompt for an ORIGINAL print-ready design: centered print design, plain background, no mockup, exact German text in quotes, flat vector style; original character, no logos, no real people"}]}`;
  const r = await claudeJson<{ formatlar: PodFormat[] }>(sistem, istek, {
    type: 'object', properties: { formatlar: { type: 'array', items: { type: 'object', properties: {
      format: S, kanit: S, guven: S, ad: S, slogan: S, ceviri: S, konsept: S, stil: S, renkler: S, urun: S, gorsel_istemi: S,
    }, required: ['format', 'kanit', 'guven', 'ad', 'slogan', 'ceviri', 'konsept', 'stil', 'renkler', 'urun', 'gorsel_istemi'] }, minItems: 4, maxItems: 6 } }, required: ['formatlar'],
  }, 5000);
  return Array.isArray(r?.formatlar) ? r.formatlar : [];
}

// Tedarikçi fotoğraflarındaki yazılar: hangi görselde yazı var ve her yazının kısa, doğal Almanca karşılığı (Claude Haiku, görsel)
export type GorselYazi = { yazi: boolean; kesit?: boolean; ceviri: { orijinal: string; almanca: string }[] };
export async function yaziliGorseller(urller: string[]): Promise<GorselYazi[]> {
  const bos = urller.map(() => ({ yazi: false, kesit: false, ceviri: [] }));
  const k = process.env.ANTHROPIC_API_KEY;
  if (!k || !urller.length) return bos;
  const content: any[] = [];
  urller.forEach((u, i) => { content.push({ type: 'text', text: `Bild ${i + 1}:` }, { type: 'image', source: { type: 'url', url: u } }); });
  content.push({ type: 'text', text: `Her görsel için: (1) "kesit": ürünün içi/motoru/mekanizması kesit, şeffaf gövde, patlatılmış çizim ya da 3D teknik render olarak mı gösteriliyor (gerçek fotoğraf değil)? (2) üzerinde okunabilir yazı/başlık/etiket bindirmesi var mı (ürünün kendi üzerindeki küçük logo hariç)? Varsa görseldeki HER yazı parçasını ve onun kısa, doğal, satış odaklı Almanca karşılığını ver (yaklaşık aynı uzunlukta; kanıtsız iddia ekleme; ölçüler/sayılar aynı kalsın).
Sadece JSON dizi döndür, görsel sırasıyla: [{"kesit":false,"yazi":true,"ceviri":[{"orijinal":"Clear Console View","almanca":"Freie Sicht aufs Bedienfeld"}]},{"kesit":true,"yazi":false,"ceviri":[]}]` });
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', headers: { 'x-api-key': k, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: process.env.ANTHROPIC_ANALIZ_MODEL || 'claude-sonnet-5-5', max_tokens: 2000, messages: [{ role: 'user', content }] }),
      signal: AbortSignal.timeout(60_000),
    });
    const j = await r.json();
    const t = (j.content || []).map((c: any) => c.text || '').join('');
    const d = JSON.parse(t.slice(t.indexOf('['), t.lastIndexOf(']') + 1));
    return urller.map((_, i) => ({ yazi: d?.[i]?.yazi === true, kesit: d?.[i]?.kesit === true, ceviri: Array.isArray(d?.[i]?.ceviri) ? d[i].ceviri.filter((c: any) => c?.orijinal && c?.almanca).slice(0, 8) : [] }));
  } catch { return bos; }
}

// Yazılı tedarikçi görselini ALMANCAYA çevir: düzen, ürün, fotoğraflar ve ikonlar aynı kalır, sadece yazılar Almanca olur
export async function gorselAlmancaYap(url: string, ceviri: { orijinal: string; almanca: string }[], klasor: string): Promise<string | null> {
  if (!ceviri.length) return gorselYaziTemizle(url, klasor);
  const ref = await fetch(url, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
  if (!ref?.ok) return null;
  const bayt = new Uint8Array(await ref.arrayBuffer());
  const tip = bayt[0] === 0x89 && bayt[1] === 0x50 ? 'image/png' : bayt[8] === 0x57 && bayt[9] === 0x45 ? 'image/webp' : 'image/jpeg';
  const liste = ceviri.map(c => `"${c.orijinal}" → "${c.almanca}"`).join('; ');
  const b64 = (await openaiGorsel('/images/edits', (model, sade) => {
    const f = new FormData();
    f.append('model', model);
    f.append('image', new Blob([bayt as any], { type: tip }), tip.includes('png') ? 'ref.png' : tip.includes('webp') ? 'ref.webp' : 'ref.jpg');
    f.append('prompt', `Keep this e-commerce image exactly as it is: same layout, same product, same photos, same icons, same colors and same font style. ONLY replace the written text with German, exactly as follows: ${liste}. Spell the German text exactly as given, with correct umlauts. No English words may remain. Do not add any other text, logos or watermarks.`);
    f.append('size', '1024x1024');
    if (!sade) f.append('quality', process.env.OPENAI_IMAGE_QUALITY || 'medium');
    return f;
  }).catch(() => []))[0];
  return b64 ? yukle(b64Bayt(b64), `${klasor}/de-${Date.now()}.png`) : null;
}

// Yazılı tedarikçi fotoğrafını temizle: tüm yazı/ikon/infografik kaldırılır, ürün ve sahne aynen kalır
export async function gorselYaziTemizle(url: string, klasor: string): Promise<string | null> {
  const ref = await fetch(url, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
  if (!ref?.ok) return null;
  const bayt = new Uint8Array(await ref.arrayBuffer());
  const tip = bayt[0] === 0x89 && bayt[1] === 0x50 ? 'image/png' : bayt[8] === 0x57 && bayt[9] === 0x45 ? 'image/webp' : 'image/jpeg';
  const b64 = (await openaiGorsel('/images/edits', (model, sade) => {
    const f = new FormData();
    f.append('model', model);
    f.append('image', new Blob([bayt as any], { type: tip }), tip.includes('png') ? 'ref.png' : tip.includes('webp') ? 'ref.webp' : 'ref.jpg');
    f.append('prompt', 'Remove ALL text, captions, headlines, words, letters, numbers, labels, badges, arrows, icons and infographic overlays from this image. Keep the product, any people and the background exactly as they are and fill the removed areas naturally. Photorealistic e-commerce photo, absolutely no text anywhere.');
    f.append('size', '1024x1024');
    if (!sade) f.append('quality', process.env.OPENAI_IMAGE_QUALITY || 'medium');
    return f;
  }).catch(() => []))[0];
  return b64 ? yukle(b64Bayt(b64), `${klasor}/temiz-${Date.now()}.png`) : null;
}

// Almanca infografik: ürün fotoğrafı + kısa Almanca başlık ve 3 fayda etiketi (yazı birebir verilir)
export async function infografikUret(referansUrl: string, metin: { baslik: string; etiketler: string[] }, klasor: string, urunTarifi?: string | null): Promise<string | null> {
  const ref = await fetch(referansUrl, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
  if (!ref?.ok) return null;
  const bayt = new Uint8Array(await ref.arrayBuffer());
  const tip = bayt[0] === 0x89 && bayt[1] === 0x50 ? 'image/png' : bayt[8] === 0x57 && bayt[9] === 0x45 ? 'image/webp' : 'image/jpeg';
  const etiket = metin.etiketler.filter(Boolean).slice(0, 3).map(e => `"${e}"`).join(', ');
  const b64 = (await openaiGorsel('/images/edits', (model, sade) => {
    const f = new FormData();
    f.append('model', model);
    f.append('image', new Blob([bayt as any], { type: tip }), tip.includes('png') ? 'ref.png' : tip.includes('webp') ? 'ref.webp' : 'ref.jpg');
    f.append('prompt', `Clean, modern e-commerce product infographic for a German online shop. Show exactly the product from the reference image (same shape, color and details)${urunTarifi ? `; the product is: ${urunTarifi}` : ''}, large and centered on a calm light background. Add ONLY this German text, spelled exactly as given with correct umlauts: headline at the top "${metin.baslik}"; three short labels with simple line icons pointing to the product: ${etiket}. No other words, no English, no prices, no logos, no watermark. Bold readable sans-serif typography, dark navy text, one accent color, generous spacing, premium look.`);
    f.append('size', '1024x1024');
    if (!sade) f.append('quality', process.env.OPENAI_IMAGE_QUALITY || 'medium');
    return f;
  }).catch(() => []))[0];
  return b64 ? yukle(b64Bayt(b64), `${klasor}/info-${Date.now()}.png`) : null;
}

// Rakibin galeri görsellerinin MESAJLARINI çıkar (problem / özellik / kullanım) ve bunları ÖZGÜN Almanca metne çevir.
// Görseller ve metinler kopyalanmaz; sadece hangi derde/özelliğe görselle dokunulduğu alınır.
export type GorselKonu = { tur: 'problem' | 'ozellik'; baslik: string; etiketler: string[]; sahne: string };
export async function rakipGorselKonulari(urller: string[], urunAdi: string): Promise<GorselKonu[]> {
  const k = process.env.ANTHROPIC_API_KEY;
  if (!k || !urller.length) return [];
  const content: any[] = urller.slice(0, 6).map(u => ({ type: 'image', source: { type: 'url', url: u } }));
  content.push({ type: 'text', text: `Ürün: ${urunAdi}. Bunlar bir rakibin ürün galerisi. Hangi görseller bir PROBLEMİ (müşterinin derdini) ya da bir ÖZELLİĞİ yazılı bir infografikle anlatıyor? En güçlü 3 mesajı seç ve bizim mağazamız için ÖZGÜN Almanca infografik planı yaz (rakibin cümlelerini çevirip kopyalama, kendi kısa ifadeni kullan; kanıtsız iddia, test/sağlık vaadi yok).
Sadece JSON dizi döndür: [{"tur":"problem"|"ozellik","baslik":"Almanca başlık, en fazla 5 kelime","etiketler":["Almanca 1-3 kelime", "...", "..."],"sahne":"İngilizce: görselde ne gösterilecek (problem için: ürün OLMADAN dertli durumun 3 küçük fotoğraf paneli; özellik için: ürünün o özelliği gösterdiği yakın çekim)"}]` });
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', headers: { 'x-api-key': k, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: process.env.ANTHROPIC_HIZLI_MODEL || 'claude-haiku-5-5', max_tokens: 1200, messages: [{ role: 'user', content }] }),
      signal: AbortSignal.timeout(60_000),
    });
    const j = await r.json();
    const t = (j.content || []).map((c: any) => c.text || '').join('');
    const d = JSON.parse(t.slice(t.indexOf('['), t.lastIndexOf(']') + 1));
    return (Array.isArray(d) ? d : []).filter((x: any) => x?.baslik && x?.sahne).slice(0, 3);
  } catch { return []; }
}

// Konuya göre Almanca infografik: problem → 3 panelli dert görseli (ürünsüz, üretim); özellik → ürün fotoğrafından yakın çekim + başlık
export async function konuGorseli(konu: GorselKonu, referansUrl: string | null, klasor: string, urunTarifi?: string | null): Promise<string | null> {
  const etiket = (konu.etiketler || []).filter(Boolean).slice(0, 3).map(e => `"${e}"`).join(', ');
  const metin = `Add ONLY this German text, spelled exactly as given with correct umlauts: headline "${konu.baslik}"${etiket ? `; short labels with simple line icons: ${etiket}` : ''}. No other words, no English, no prices, no logos, no watermark. Bold readable sans-serif typography, dark navy text, one accent color, clean premium layout.`;
  if (konu.tur === 'problem' || !referansUrl) {
    const b64 = (await openaiGorsel('/images/generations', (model, sade) => ({
      model, size: '1024x1024', ...(sade ? {} : { quality: process.env.OPENAI_IMAGE_QUALITY || 'medium' }),
      prompt: `E-commerce problem infographic for a German online shop. Three photorealistic photo panels side by side under a headline, showing this everyday problem (without any product): ${konu.sahne}. Light grey background. ${metin}`,
    })).catch(() => []))[0];
    return b64 ? yukle(b64Bayt(b64), `${klasor}/problem-${Date.now()}.png`) : null;
  }
  const ref = await fetch(referansUrl, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
  if (!ref?.ok) return null;
  const bayt = new Uint8Array(await ref.arrayBuffer());
  const tip = bayt[0] === 0x89 && bayt[1] === 0x50 ? 'image/png' : bayt[8] === 0x57 && bayt[9] === 0x45 ? 'image/webp' : 'image/jpeg';
  const b64 = (await openaiGorsel('/images/edits', (model, sade) => {
    const f = new FormData();
    f.append('model', model);
    f.append('image', new Blob([bayt as any], { type: tip }), tip.includes('png') ? 'ref.png' : tip.includes('webp') ? 'ref.webp' : 'ref.jpg');
    f.append('prompt', `E-commerce feature infographic for a German online shop. Show exactly the product from the reference image (same shape, color and details)${urunTarifi ? `; the product is: ${urunTarifi}` : ''} in this situation: ${konu.sahne}. Photorealistic. ${metin}`);
    f.append('size', '1024x1024');
    if (!sade) f.append('quality', process.env.OPENAI_IMAGE_QUALITY || 'medium');
    return f;
  }).catch(() => []))[0];
  return b64 ? yukle(b64Bayt(b64), `${klasor}/ozellik-${Date.now()}.png`) : null;
}

// 🔎 Tedarikçi görsellerinden hangileri rakibin ürünüyle AYNI ürün? (fotoğrafla arama bazen benzer renk/sahneye takılır:
// "katlanır çanta" yerine "plaj sırt çantası" getirir). Sonuç: aynı olanların sıra numaraları, en benzer önce. Hata olursa null.
export async function ayniUrunGorselSec(rakipUrl: string, adayUrller: string[], urunAdi: string): Promise<number[] | null> {
  const k = process.env.ANTHROPIC_API_KEY;
  if (!k || !rakipUrl || !adayUrller.length) return null;
  const content: any[] = [{ type: 'text', text: `REFERANS (satmak istediğimiz ürün: "${urunAdi}"):` }, { type: 'image', source: { type: 'url', url: rakipUrl } }];
  adayUrller.forEach((u, i) => content.push({ type: 'text', text: `Aday ${i}:` }, { type: 'image', source: { type: 'url', url: u } }));
  content.push({ type: 'text', text: `Hangi adaylar REFERANSTAKİ ürünle AYNI ürün (aynı tip, aynı şekil/yapı, aynı kullanım; renk ve arka plan farkı önemsiz)? Benzer sahne, benzer renk ya da aynı kategoride FARKLI ürün (ör. katlanır alışveriş çantası yerine plaj sırt çantası) AYNI DEĞİLDİR. Sadece JSON döndür: {"ayni":[en benzer önce aday numaraları]} – hiçbiri aynı değilse {"ayni":[]}` });
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', headers: { 'x-api-key': k, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: process.env.ANTHROPIC_HIZLI_MODEL || 'claude-haiku-5-5', max_tokens: 300, messages: [{ role: 'user', content }] }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!r.ok) return null;
    const j = await r.json();
    const t = (j.content || []).map((c: any) => c.text || '').join('');
    const d = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
    return Array.isArray(d?.ayni) ? d.ayni.map(Number).filter((n: number) => n >= 0 && n < adayUrller.length) : null;
  } catch { return null; }
}

// 📐 Parça açıklamalı infografik ("Jede Bürste hat eine Funktion"): ürünün GÖRÜNEN parçaları yuvarlak yakın çekim baloncuklarla,
// noktalı çizgilerle ürüne bağlanır, Almanca kısa etiketler. Parçalar önce gerçek fotoğraftan okunur (uydurma parça yok).
export async function parcaInfografik(referansUrl: string, urunAdi: string, klasor: string): Promise<string | null> {
  const k = process.env.ANTHROPIC_API_KEY; if (!k) return null;
  let plan: { baslik: string; alt: string; parcalar: { ad: string; yer: string }[] } | null = null;
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', headers: { 'x-api-key': k, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: process.env.ANTHROPIC_ANALIZ_MODEL || 'claude-sonnet-5-5', max_tokens: 800, messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'url', url: referansUrl } },
        { type: 'text', text: `Ürün: ${urunAdi}. Bu GERÇEK fotoğrafta açıkça görünen 3-4 ayırt edici parçayı belirle (görünmeyen/uydurma parça YOK). Alman online mağazası için parça açıklamalı infografik planı yap. Sadece JSON: {"baslik":"Almanca başlık, en fazla 5 kelime (ör. Jede Bürste hat eine Funktion)","alt":"Almanca tek kısa cümle, en fazla 12 kelime","parcalar":[{"ad":"Almanca 1-3 kelime etiket (ör. Obere Bürste)","yer":"İngilizce: parçanın fotoğraftaki yeri (ör. top center brush under the arch)"}]}. Sağlık/garanti iddiası yok.` },
      ] }] }), signal: AbortSignal.timeout(60_000),
    });
    const j = await r.json(); const t = (j.content || []).map((c: any) => c.text || '').join('');
    plan = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
  } catch { return null; }
  if (!plan?.parcalar?.length) return null;
  const ref = await fetch(referansUrl, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
  if (!ref?.ok) return null;
  const bayt = new Uint8Array(await ref.arrayBuffer());
  const tip = bayt[0] === 0x89 && bayt[1] === 0x50 ? 'image/png' : bayt[8] === 0x57 && bayt[9] === 0x45 ? 'image/webp' : 'image/jpeg';
  const parcalar = plan.parcalar.slice(0, 4);
  const b64 = (await openaiGorsel('/images/edits', (model, sade) => {
    const f = new FormData();
    f.append('model', model);
    f.append('image', new Blob([bayt as any], { type: tip }), tip.includes('png') ? 'ref.png' : tip.includes('webp') ? 'ref.webp' : 'ref.jpg');
    f.append('prompt', `Professional e-commerce "feature callout" infographic for a German online shop, square. Show EXACTLY the product from the reference photo (identical shape, colors, parts and proportions; do not redesign, add or remove any part), large on the left/center in a bright, realistic home setting. On the right side, ${parcalar.length} round magnified close-up circles, each showing a zoomed detail of that exact part of the SAME product, connected to the part with a thin dotted line ending in a small dot: ${parcalar.map((p, i) => `circle ${i + 1}: ${p.yer}, label below it "${p.ad}"`).join('; ')}. Headline at the top in bold: "${plan!.baslik}"; one smaller line under it: "${plan!.alt}". All text in German, spelled exactly as given with correct umlauts, no other text, no logos, no brand names, no prices, no stars, no watermark. Clean modern typography, high legibility.`);
    f.append('size', '1024x1024');
    if (!sade) f.append('quality', process.env.OPENAI_IMAGE_QUALITY || 'medium');
    return f;
  }).catch(() => []))[0];
  return b64 ? yukle(b64Bayt(b64), `${klasor}/parca-${Date.now()}.png`) : null;
}
