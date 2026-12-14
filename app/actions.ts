'use server';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { db } from '@/lib/db';
import { OTURUM_CEREZI, oturumDegeri } from '@/lib/oturum';
import { taramayiBaslat, tiktokBaslat } from '@/lib/scan';
import { podBaslat } from '@/lib/pod';
import { topBaslat } from '@/lib/tiktokTop';
import { casusCalistir } from '@/lib/casus';
import { tedarikciAra } from '@/lib/tedarik';
import { aiEksik, podBrifiUret, tasarimGorseliUret } from '@/lib/ai';
import { shopifyEksik } from '@/lib/shopifyAdmin';
import { magazayaEkle, shopifyaGonder, taslakUret } from '@/lib/magazaya';
import { temaReklamlari } from '@/lib/pod';
import { analizBaslat, analiziRadaraEkle } from '@/lib/analiz';

export async function girisYap(form: FormData) {
  const sifre = String(form.get('sifre') || '');
  if (!process.env.APP_SIFRE || sifre !== process.env.APP_SIFRE) redirect('/giris?hata=1');
  (await cookies()).set(OTURUM_CEREZI, await oturumDegeri(sifre), { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 60 * 60 * 24 * 90 });
  redirect('/');
}

export async function cikisYap() {
  (await cookies()).delete(OTURUM_CEREZI);
  redirect('/giris');
}

export async function simdiTara(form: FormData) {
  const ulke = String(form.get('ulke') || 'DE');
  const r = await taramayiBaslat(ulke);
  redirect('/ayarlar?mesaj=' + encodeURIComponent(r.mesaj));
}

export async function tiktokTara(form: FormData) {
  const ulke = String(form.get('ulke') || 'DE');
  const r = await tiktokBaslat(ulke);
  redirect('/ayarlar?mesaj=' + encodeURIComponent(r.mesaj));
}

export async function podTara() {
  const r = await podBaslat('DE');
  redirect('/pod?mesaj=' + encodeURIComponent(r.mesaj));
}

export async function podAbdTara() {
  let m: string;
  try { const { podAbdBaslat } = await import('@/lib/podAbd'); m = (await podAbdBaslat(true)).mesaj; } catch (e: any) { m = String(e?.message || e); }
  redirect('/pod?mesaj=' + encodeURIComponent(m));
}

export async function topTara() {
  const r = await topBaslat('DE', true);
  redirect('/tiktok?mesaj=' + encodeURIComponent(r.mesaj));
}

export async function casusTara() {
  let m: string;
  try { m = await casusCalistir('DE'); } catch (e: any) { m = String(e?.message || e); }
  redirect('/casus?mesaj=' + encodeURIComponent(m));
}

export async function magazaEkle(form: FormData) {
  const ulke = String(form.get('ulke') || 'DE');
  let pageId = String(form.get('page_id') || '').trim();
  const m = /view_all_page_id=(\d+)/.exec(pageId) || /^(\d{5,})$/.exec(pageId);
  if (!m) redirect('/ayarlar?mesaj=' + encodeURIComponent('Sayfa kimliği sayı olmalı ya da Reklam Kütüphanesi linki (view_all_page_id=...) olmalı.'));
  pageId = m![1];
  const ad = String(form.get('ad') || '').trim() || pageId;
  await db().from('magazalar').upsert({ ulke, page_id: pageId, ad, kaynak: 'elle', aktif: true }, { onConflict: 'ulke,page_id' });
  revalidatePath('/ayarlar');
}

export async function magazaDegistir(form: FormData) {
  await db().from('magazalar').update({ aktif: form.get('aktif') === '1' }).eq('id', Number(form.get('id')));
  revalidatePath('/ayarlar');
}

export async function kelimeEkle(form: FormData) {
  const kelime = String(form.get('kelime') || '').trim();
  if (!kelime) return;
  await db().from('kelimeler').upsert({ ulke: String(form.get('ulke') || 'DE'), kelime, tur: String(form.get('tur') || 'urun'), aktif: true }, { onConflict: 'ulke,kelime' });
  revalidatePath('/ayarlar');
}

export async function kelimeSil(form: FormData) {
  await db().from('kelimeler').delete().eq('id', Number(form.get('id')));
  revalidatePath('/ayarlar');
}

export async function gecAction(form: FormData) {
  const anahtar = String(form.get('anahtar'));
  const d = db();
  const { data: u } = await d.from('urunler').select('puan_detay').eq('anahtar', anahtar).maybeSingle();
  await d.from('urunler').update({ puan_detay: { ...(u?.puan_detay || {}), gec: true } }).eq('anahtar', anahtar);
  revalidatePath('/');
}

export async function favoriDegistir(form: FormData) {
  const anahtar = String(form.get('anahtar'));
  await db().from('urunler').update({ favori: form.get('favori') === '1' }).eq('anahtar', anahtar);
  revalidatePath('/');
  revalidatePath('/urun/' + encodeURIComponent(anahtar));
}

export async function notKaydet(form: FormData) {
  const anahtar = String(form.get('anahtar'));
  await db().from('urunler').update({ not_metni: String(form.get('not') || '').slice(0, 2000) }).eq('anahtar', anahtar);
  revalidatePath('/urun/' + encodeURIComponent(anahtar));
}

// ---------- Tedarikçi, kâr, AI ve Shopify ----------
const urunYolu = (a: string) => '/urun/' + encodeURIComponent(a);
const sayiAl = (v: FormDataEntryValue | null): number | null => {
  const s = String(v ?? '').trim().replace(',', '.');
  return s === '' || isNaN(Number(s)) ? null : Number(s);
};

export async function tedarikBul(form: FormData) {
  const anahtar = String(form.get('anahtar'));
  const r = await tedarikciAra(anahtar);
  redirect(`${urunYolu(anahtar)}?mesaj=${encodeURIComponent(r.mesaj)}#kar`);
}

export async function karKaydet(form: FormData) {
  const anahtar = String(form.get('anahtar'));
  const alis = sayiAl(form.get('alis'));
  await db().from('urunler').update({
    satis_fiyat: sayiAl(form.get('satis')), alis, alis_elle: alis != null, kargo: sayiAl(form.get('kargo')), cpa: sayiAl(form.get('cpa')),
  }).eq('anahtar', anahtar);
  redirect(`${urunYolu(anahtar)}#kar`);
}

export async function aiTaslakUret(form: FormData) {
  const anahtar = String(form.get('anahtar'));
  let mesaj: string;
  try {
    const d = db();
    await d.from('urunler').update({ son_islem: null }).eq('anahtar', anahtar);
    const { data: td } = await d.from('tedarikci').select('id').eq('urun_anahtari', anahtar).not('gorsel', 'is', null).limit(1);
    if (!td?.length) {
      // Tedarikçi yoksa önce onu bul; bulununca sayfa otomatik üretilir (mağazaya gönderilmez)
      const eksik = aiEksik();
      if (eksik) mesaj = eksik;
      else {
        await d.from('urunler').update({ otomatik_ekle: true, otomatik_yayinla: null }).eq('anahtar', anahtar);
        const r = await tedarikciAra(anahtar);
        mesaj = r.ok ? 'Önce tedarikçi aranıyor; bulununca sayfa otomatik üretilecek (3–5 dakika). Sonra sayfayı yenile.' : r.mesaj;
      }
    } else mesaj = (await taslakUret(anahtar)).mesaj;
  } catch (e: any) { mesaj = 'Üretim hatası: ' + String(e?.message || e).slice(0, 300); }
  redirect(`${urunYolu(anahtar)}?mesaj=${encodeURIComponent(mesaj)}#ai`);
}

export async function shopifyGonder(form: FormData) {
  const anahtar = String(form.get('anahtar'));
  const yayinla = form.get('yayinla') === '1';
  let mesaj: string;
  try { mesaj = (await shopifyaGonder(anahtar, yayinla)).mesaj; } catch (e: any) { mesaj = 'Shopify hatası: ' + String(e?.message || e).slice(0, 300); }
  redirect(`${urunYolu(anahtar)}?mesaj=${encodeURIComponent(mesaj)}#ai`);
}

// Tek tuş: tedarikçi varsa hemen sayfayı üretip yayınlar; yoksa tedarikçi aramasını başlatır, arama bitince otomatik devam eder.
export async function tekTusEkle(form: FormData) {
  const anahtar = String(form.get('anahtar'));
  const yayinla = form.get('yayinla') !== '0';
  const geri = String(form.get('geri') || urunYolu(anahtar));
  const d = db();
  let mesaj: string;
  try {
    await d.from('urunler').update({ son_islem: null }).eq('anahtar', anahtar);
    await d.from('ayarlar').upsert({ anahtar: `ekle:${anahtar}`, deger: new Date().toISOString() }, { onConflict: 'anahtar' });
    { const { data: uu } = await d.from('urunler').select('ad,problem_analiz').eq('anahtar', anahtar).maybeSingle();
      const { ELE } = await import('@/lib/abd');
      if (ELE.test(String(uu?.ad || '')) || uu?.problem_analiz?.riskli === true) throw new Error("⛔ Bu ürün eklenemez: tıbbi cihaz / takviye / kozmetik / marka ürünü. Almanya'da ek izin ya da marka hakkı gerekir."); }
    // Amazon.de fiyat kontrolü yoksa paralelde başlat (eklemeyi bekletmez)
    try {
      const { pazarSonuclari, pazarBaslat } = await import('@/lib/pazar');
      if (!(await pazarSonuclari([anahtar])).has(anahtar)) {
        const { aramaKelimeleri } = await import('@/lib/aramaKelime');
        await pazarBaslat(anahtar, (await aramaKelimeleri(anahtar)).de);
      }
    } catch { /* opsiyonel */ }
    const { data: td } = await d.from('tedarikci').select('id').eq('urun_anahtari', anahtar).not('gorsel', 'is', null).limit(1);
    if (td?.length) {
      // Araştırma + sayfa + Shopify ayrı çağrıda çalışır; sayfa ilerlemeyi kendisi gösterir
      await d.from('urunler').update({ son_islem: '🧪 Araştırma (AliExpress sayfası + Amazon.com), Almanca sayfa ve görseller hazırlanıyor (2–4 dk)…' }).eq('anahtar', anahtar);
      const base = (process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '')).replace(/\/$/, '');
      try { await fetch(`${base}/api/ekle?secret=${encodeURIComponent(process.env.CRON_SECRET || '')}&anahtar=${encodeURIComponent(anahtar)}&mod=${yayinla ? 'yayinla' : 'taslak'}`, { method: 'POST', signal: AbortSignal.timeout(4000) }); } catch { /* arka planda sürer */ }
      mesaj = '';
    } else {
      const eksik = aiEksik() || shopifyEksik();
      if (eksik) mesaj = eksik;
      else {
        await d.from('urunler').update({ otomatik_ekle: true, otomatik_yayinla: yayinla }).eq('anahtar', anahtar);
        const r = await tedarikciAra(anahtar);
        mesaj = r.ok ? '' : r.mesaj;
        if (r.ok) await d.from('urunler').update({ son_islem: '⏳ İşlem sürüyor: tedarikçi aranıyor, ardından sayfa ve görseller üretilecek. 3–5 dakika sonra sayfayı yenile.' }).eq('anahtar', anahtar);
      }
    }
  } catch (e: any) { mesaj = 'Hata: ' + String(e?.message || e).slice(0, 300); }
  redirect(mesaj ? `${geri}${geri.includes('?') ? '&' : '?'}mesaj=${encodeURIComponent(mesaj)}` : `${urunYolu(anahtar)}#ekle`);
}

export async function podBrifUret(form: FormData) {
  const tema = String(form.get('tema'));
  const tip = String(form.get('tip') || '') || null;
  const eksik = aiEksik();
  if (eksik && !process.env.ANTHROPIC_API_KEY) redirect('/pod/brif?mesaj=' + encodeURIComponent(eksik));
  let id: number | null = null; let mesaj = '';
  try {
    const reklamlar = await temaReklamlari('DE', tema, tip);
    const ornekler = reklamlar.map((r: any) => String(r.metin || r.baslik || '')).filter(Boolean);
    const ad = tema.includes(':') ? tema.split(':')[1] : tema;
    const fikirler = await podBrifiUret({ tema: ad, ornekler, tip });
    const { data } = await db().from('pod_brif').insert({ tema, tip, fikirler }).select('id').single();
    id = data?.id ?? null;
  } catch (e: any) { mesaj = 'Hata: ' + String(e?.message || e).slice(0, 300); }
  redirect(`/pod/brif?${id ? `id=${id}` : ''}${mesaj ? `&mesaj=${encodeURIComponent(mesaj)}` : ''}`);
}

export async function podFormatUret(form: FormData) {
  const tema = String(form.get('tema'));
  const tip = String(form.get('tip') || '') || null;
  let id: number | null = null; let mesaj = '';
  try {
    const reklamlar = await temaReklamlari('DE', tema, tip);
    const ad = tema.includes(':') ? tema.split(':')[1] : tema;
    const { podFormatAnalizi } = await import('@/lib/ai');
    const gun = (s?: string | null) => (s ? Math.floor((Date.now() - Date.parse(s)) / 86_400_000) : 0);
    // En uzun süredir yayında olanlar önce (temaReklamlari zaten böyle sıralar)
    const fikirler = await podFormatAnalizi({ tema: ad, tip, reklamlar: reklamlar.map((r: any) => ({ gun: gun(r.start_date), magaza: String(r.alan_adi || r.page_name || ''), metin: String(r.metin || r.baslik || '') })) });
    if (!reklamlar.length) throw new Error('Bu temada aktif reklam yok.');
    // Model boş dönerse serbest brife düş (kullanıcı eli boş kalmasın)
    if (!fikirler.length) fikirler.push(...(await podBrifiUret({ tema: ad, ornekler: reklamlar.map((r: any) => String(r.metin || r.baslik || '')).filter(Boolean), tip })).map(f => ({ ...f, format: 'Serbest fikir', kanit: 'Format analizi sonuç vermedi', guven: 'düşük' as const })));
    const { data } = await db().from('pod_brif').insert({ tema, tip, fikirler }).select('id').single();
    id = data?.id ?? null;
  } catch (e: any) { mesaj = 'Hata: ' + String(e?.message || e).slice(0, 300); }
  redirect(`/pod/brif?${id ? `id=${id}` : ''}${mesaj ? `&mesaj=${encodeURIComponent(mesaj)}` : ''}`);
}

// 🚀 Ölçeklenen tasarım kartından: "tasarla" (bu nişte özgün fikirler) ya da "olcekle" (aynı formatı komşu nişlere taşı)
export async function podGrupIslem(form: FormData) {
  const ids = String(form.get('ids') || '').split(',').filter(Boolean).slice(0, 20);
  const mod = String(form.get('mod') || 'tasarla');
  const tip = String(form.get('tip') || '') || null;
  let id: number | null = null; let mesaj = '';
  try {
    const { data: rs } = await db().from('pod_reklamlar').select('*').in('ad_archive_id', ids);
    if (!rs?.length) throw new Error('Reklamlar bulunamadı.');
    const metinler = rs.map((r: any) => String(r.metin || r.baslik || '')).filter(Boolean);
    const tema = (rs.flatMap((r: any) => r.temalar || []) as string[]).find(t => !t.startsWith('stil:')) || `tasarim:${rs[0].alan_adi || rs[0].page_name}`;
    const { podFormatAnalizi, podOlcekle } = await import('@/lib/ai');
    const gun = (s?: string | null) => (s ? Math.floor((Date.now() - Date.parse(s)) / 86_400_000) : 0);
    const fikirler = mod === 'olcekle'
      ? await podOlcekle({ reklamlar: metinler, tip })
      : await podFormatAnalizi({ tema: tema.split(':')[1] || tema, tip, reklamlar: rs.map((r: any) => ({ gun: gun(r.start_date), magaza: String(r.alan_adi || r.page_name || ''), metin: String(r.metin || r.baslik || '') })) });
    if (!fikirler.length) throw new Error('Fikir üretilemedi, tekrar dene.');
    const { data } = await db().from('pod_brif').insert({ tema: mod === 'olcekle' ? `olcekle:${rs[0].alan_adi || 'format'}` : tema, tip, fikirler }).select('id').single();
    id = data?.id ?? null;
  } catch (e: any) { mesaj = 'Hata: ' + String(e?.message || e).slice(0, 300); }
  redirect(`/pod/brif?${id ? `id=${id}` : ''}${mesaj ? `&mesaj=${encodeURIComponent(mesaj)}` : ''}`);
}

export async function podGorselUret(form: FormData) {
  const id = Number(form.get('id')); const i = Number(form.get('i'));
  const git = (m?: string) => redirect(`/pod/brif?id=${id}${m ? `&mesaj=${encodeURIComponent(m)}` : ''}#f${i}`);
  if (!process.env.OPENAI_API_KEY) git("Vercel'de OPENAI_API_KEY eksik.");
  const d = db();
  const { data: b } = await d.from('pod_brif').select('*').eq('id', id).maybeSingle();
  const f = b?.fikirler?.[i];
  if (!f) git('Fikir bulunamadı.');
  try {
    // Partnerlook ("Kapitän / Leichtmatrose"): her parça ayrı baskı dosyası olur, tek görselde üst üste basılmaz
    const parcalar = String(f.slogan || '').split(/\s+\/\s+|\s+&\s+|\s+\+\s+/).map((x: string) => x.trim()).filter(Boolean);
    if (parcalar.length === 2) {
      const [a, c] = parcalar;
      const tek = (p: string, o: string) => `${f.gorsel_istemi}. IMPORTANT: this is ONE of two separate partner prints. Show ONLY the text "${p}" with its artwork. Do NOT include the text "${o}" anywhere.`;
      const [u1, u2] = await Promise.all([tasarimGorseliUret(tek(a, c), `pod/${id}`), tasarimGorseliUret(tek(c, a), `pod/${id}`)]);
      await d.from('pod_brif').update({ gorseller: { ...(b.gorseller || {}), [i]: u1, [`b_${i}`]: u2, [`motiv_${i}`]: [a, c] } }).eq('id', id);
    } else {
      const url = await tasarimGorseliUret(f.gorsel_istemi, `pod/${id}`);
      const g = { ...(b.gorseller || {}), [i]: url }; delete g[`b_${i}`]; delete g[`motiv_${i}`];
      await d.from('pod_brif').update({ gorseller: g }).eq('id', id);
    }
  } catch (e: any) { git('Görsel hatası: ' + String(e?.message || e).slice(0, 300)); }
  git();
}

export async function urunAnalizEt(form: FormData) {
  const sorgu = String(form.get('sorgu') || '');
  const ulke = String(form.get('ulke') || 'DE');
  let r: Awaited<ReturnType<typeof analizBaslat>>;
  try { r = await analizBaslat(sorgu, ulke); } catch (e: any) { r = { ok: false, mesaj: String(e?.message || e) }; }
  redirect(r.id ? `/analiz?id=${r.id}` : '/analiz?mesaj=' + encodeURIComponent(r.mesaj));
}

export async function analizRadara(form: FormData) {
  const id = Number(form.get('id'));
  const r = await analiziRadaraEkle(id);
  if (r.ok && r.anahtar) redirect(`/urun/${encodeURIComponent(r.anahtar)}`);
  redirect(`/analiz?id=${id}&mesaj=` + encodeURIComponent(r.mesaj));
}

// Radar'da işaretlenen 1–5 ürünü aynı anda mağazaya ekler (her biri için tedarikçi araması → sayfa → Shopify, arka planda)
export async function topluEkle(form: FormData) {
  const geri = String(form.get('geri') || '/');
  const secilen = [...new Set(form.getAll('anahtar').map(String).filter(Boolean))];
  const ekle = (m: string) => redirect(`${geri}${geri.includes('?') ? '&' : '?'}mesaj=${encodeURIComponent(m)}`);
  if (!secilen.length) ekle('Önce ürünleri işaretle.');
  if (secilen.length > 5) ekle('Aynı anda en fazla 5 ürün eklenebilir (Apify aynı anda 5 iş çalıştırıyor). 5 tane seç, bitince sıradakileri ekle.');
  const eksik = aiEksik() || shopifyEksik();
  if (eksik) ekle(eksik);
  const d = db();
  const ok: string[] = [], hata: string[] = [];
  for (const anahtar of secilen) {
    try {
      await d.from('urunler').update({ otomatik_ekle: true, otomatik_yayinla: true, son_islem: '⏳ Toplu ekleme: tedarikçi aranıyor, ardından sayfa ve görseller üretilecek.' }).eq('anahtar', anahtar);
      const r = await tedarikciAra(anahtar);
      if (r.ok) ok.push(anahtar);
      else {
        hata.push(`${anahtar.slice(0, 40)}: ${r.mesaj}`);
        await d.from('urunler').update({ otomatik_ekle: false, son_islem: r.mesaj.slice(0, 300) }).eq('anahtar', anahtar);
      }
    } catch (e: any) { hata.push(`${anahtar.slice(0, 40)}: ${String(e?.message || e).slice(0, 120)}`); }
  }
  ekle(`🚀 ${ok.length} ürün kuyruğa alındı; her biri 3–5 dakikada Trendvo'da yayında olur.${hata.length ? ` Başlatılamayanlar: ${hata.join(' · ')}` : ''}`);
}

// Otomatik ekleme akışını beklemeden şimdi çalıştır (en iyi yeni ürün)
export async function otomatikSimdi(form: FormData) {
  const geri = String(form.get('geri') || '/');
  let m: string;
  try { const { otomatikEkle } = await import('@/lib/otomatik'); m = await otomatikEkle('DE'); } catch (e: any) { m = String(e?.message || e); }
  redirect(`${geri}${geri.includes('?') ? '&' : '?'}mesaj=${encodeURIComponent(m)}`);
}

export async function pazarKontrol(form: FormData) {
  const anahtar = String(form.get('anahtar') || '');
  let m: string;
  try {
    const d = db();
    const { data: u } = await d.from('urunler').select('ad').eq('anahtar', anahtar).maybeSingle();
    // Özgül Almanca ürün adı ("Ganzkörper Regenschirm mit Vorhang"), genel kategori ("Regenschirm") DEĞİL
    const { aramaKelimeleri } = await import('@/lib/aramaKelime');
    let kelime = await aramaKelimeleri(anahtar).then(k => k.de).catch(() => '');
    if (!kelime) { const { aramaKelimeleriUret } = await import('@/lib/ai'); kelime = (await aramaKelimeleriUret(String(u?.ad || anahtar)).catch(() => []))[0] || String(u?.ad || ''); }
    const { pazarBaslat } = await import('@/lib/pazar');
    m = (await pazarBaslat(anahtar, kelime)).mesaj + ' – 1–2 dakika sürer.';
  } catch (e: any) { m = String(e?.message || e); }
  redirect(`/urun/${encodeURIComponent(anahtar)}?mesaj=${encodeURIComponent(m)}#amazon`);
}

export async function gunlukKararSimdi() {
  let m: string;
  try { const { gunlukKararlar } = await import('@/lib/karar'); m = await gunlukKararlar(); } catch (e: any) { m = String(e?.message || e); }
  redirect('/?mesaj=' + encodeURIComponent(m + ' Sonuçlar 3–6 dk içinde "Bu sabahın kararları" bölümünde.'));
}

export async function kararVerAksiyon(form: FormData) {
  const anahtar = String(form.get('anahtar') || '');
  let m: string;
  try { const { kararBaslat } = await import('@/lib/karar'); m = (await kararBaslat(anahtar, form.get('yeniden') === '1')).mesaj; } catch (e: any) { m = String(e?.message || e); }
  redirect(`/urun/${encodeURIComponent(anahtar)}?mesaj=${encodeURIComponent(m)}`);
}

export async function zincirKontrol(form: FormData) {
  const anahtar = String(form.get('anahtar') || '');
  let m: string;
  try { const { zincirBaslat } = await import('@/lib/abd'); m = (await zincirBaslat(anahtar)).mesaj; } catch (e: any) { m = String(e?.message || e); }
  redirect(`/urun/${encodeURIComponent(anahtar)}?mesaj=${encodeURIComponent(m + ' – 2–5 dakika sürer.')}#ekle`);
}

export async function ttsSimdi(form: FormData) {
  const geri = String(form.get('geri') || '/?asama=abd');
  let m: string;
  try { const { ttsBaslat } = await import('@/lib/tts'); m = (await ttsBaslat(true)).mesaj; } catch (e: any) { m = String(e?.message || e); }
  redirect(`${geri}${geri.includes('?') ? '&' : '?'}mesaj=${encodeURIComponent(m)}`);
}

export async function abdSimdi(form: FormData) {
  const geri = String(form.get('geri') || '/?asama=abd');
  let m: string;
  try { const { abdBaslat } = await import('@/lib/abd'); m = (await abdBaslat(true)).mesaj; } catch (e: any) { m = String(e?.message || e); }
  redirect(`${geri}${geri.includes('?') ? '&' : '?'}mesaj=${encodeURIComponent(m)}`);
}

// Rakip Shopify ürün linkinden doğrudan Trendvo'ya ekle (seçenekleri/varyantlarıyla)
// 📎 Herhangi bir link → radara (OTOMATİK EKLEME YOK): Instagram reel/post ya da Shopify ürün sayfası.
// Problem puanı, Amazon.de kontrolü ve tedarikçi araması başlar; karar kullanıcının.
export async function linkIncele(form: FormData) {
  const link = String(form.get('link') || '').trim();
  const geri = (m: string) => redirect('/?mesaj=' + encodeURIComponent(m));
  let u: URL | null = null; try { u = new URL(link); } catch { /* */ }
  if (!u) geri('Geçerli bir link yapıştır (Instagram reel/post ya da bir mağazanın ürün sayfası).');
  const host = u!.hostname.replace(/^www\./, '');
  if (/instagram\.com$/.test(host)) {
    const { igLinkIncele } = await import('@/lib/igUrun');
    const r = await igLinkIncele(link);
    if (!r.ok || !r.anahtar) geri(r.mesaj);
    redirect(`/urun/${encodeURIComponent(r.anahtar!)}?mesaj=${encodeURIComponent(r.mesaj)}`);
  }
  if (/(alibaba|aliexpress|cjdropshipping)\.com$/.test(host) || /aliexpress\./.test(host)) { const f = new FormData(); f.set('url', link); return cjUrunAnaliz(f); }
  if (/tiktok\.com$/.test(host)) {
    const { ttLinkIncele } = await import('@/lib/igUrun');
    const r = await ttLinkIncele(link);
    if (!r.ok || !r.anahtar) geri(r.mesaj);
    redirect(`/urun/${encodeURIComponent(r.anahtar!)}?mesaj=${encodeURIComponent(r.mesaj)}`);
  }
  let handle = /\/products\/([^/?#]+)/.exec(u!.pathname)?.[1];
  // Ana sayfa / koleksiyon linki (ör. tek ürün mağazası): mağazanın ana ürününü products.json'dan bul.
  // Kargo koruması, garanti, sürpriz kutu gibi eklentiler elenir; en çok görseli olan (eşitse en pahalı) ürün seçilir.
  const EK0 = /^(all|frontpage|home|main-menu|footer|default|index)$|shipping|protection|versicherung|garantie|warranty|insurance|mystery|überraschung|gift-?card|geschenkkarte|trinkgeld|priority|express/i;
  if (!handle) {
    // 0) Mağaza adıyla eşleşen ürün: zoomiebird.com → "zoomie-bird" (tek ürün mağazaları adını ana üründen alır;
    //    ana sayfada ana ürüne link olmayabilir, sepet eklentisine olur)
    try {
      const r = await fetch(`https://${u!.hostname}/products.json?limit=250`, { signal: AbortSignal.timeout(12_000), headers: { 'User-Agent': 'Mozilla/5.0' } });
      const j: any = r.ok ? await r.json() : null;
      const alan = u!.hostname.replace(/^(www|shop|de|eu)\./, '').split('.')[0].replace(/[^a-z0-9]/gi, '').toLowerCase();
      const norm = (x: string) => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const eslesen = (j?.products || []).filter((p: any) => !EK0.test(`${p.handle} ${p.title}`))
        .map((p: any) => ({ h: p.handle as string, n: norm(p.handle) }))
        .filter((x: any) => x.n.length >= 4 && (alan.includes(x.n) || x.n.includes(alan)))
        .sort((a: any, b: any) => b.n.length - a.n.length)[0];
      if (eslesen) handle = eslesen.h;
    } catch { /* */ }
  }
  if (!handle) {
    // 1) Ana sayfanın kendisi: tek ürün mağazalarında ana sayfa ürünü gösterir (og:url / canonical / en sık geçen ürün linki).
    //    Sepet eklentileri (projektör, garanti…) sayfada daha az geçer; en sık geçen ürün ana üründür.
    try {
      const r = await fetch(link, { signal: AbortSignal.timeout(12_000), headers: { 'User-Agent': 'Mozilla/5.0' } });
      const html = r.ok ? await r.text() : '';
      const og = /<meta[^>]+property=["']og:url["'][^>]+content=["'][^"']*\/products\/([^"'?#/]+)/i.exec(html)?.[1];
      const say = new Map<string, number>();
      for (const m of html.matchAll(/\/products\/([a-z0-9][a-z0-9\-_%]+)/gi)) { const h = m[1].toLowerCase(); if (!EK0.test(h)) say.set(h, (say.get(h) || 0) + 1); }
      // Ürün formu (sepete ekle) hangi ürünü gösteriyorsa o: "product":{"id":…,"handle":"…"} ya da ShopifyAnalytics meta
      // Sayfaya gömülü ürün JSON'larındaki "handle" alanları da sayılır (ana ürün linksiz gösterilse bile JSON'da birden çok kez geçer)
      for (const m of html.matchAll(/"handle"\s*:\s*"([a-z0-9][a-z0-9\-_]+)"/gi)) { const h = m[1].toLowerCase(); if (!EK0.test(h)) say.set(h, (say.get(h) || 0) + 2); }
      const enSikK = [...say.entries()].sort((a, b) => b[1] - a[1])[0];
      const enSik = enSikK && enSikK[1] >= 3 ? enSikK[0] : undefined; // tek bir yan ürün linki (upsell) yetmez
      const sec = [og, enSik].find(x => x && !EK0.test(x));
      if (sec) handle = sec;
    } catch { /* */ }
  }
  if (!handle) {
    try {
      const r = await fetch(`https://${u!.hostname}/products.json?limit=50`, { signal: AbortSignal.timeout(12_000), headers: { 'User-Agent': 'Mozilla/5.0' } });
      const j: any = r.ok ? await r.json() : null;
      const EK = /shipping|protection|versicherung|garantie|warranty|insurance|mystery|überraschung|gift ?card|geschenkkarte|tip|trinkgeld|priority|express/i;
      const aday = (j?.products || []).filter((p: any) => !EK.test(`${p.title} ${p.product_type}`) && (p.images || []).length)
        .sort((a: any, b: any) => (b.images.length - a.images.length) || (Number(b.variants?.[0]?.price || 0) - Number(a.variants?.[0]?.price || 0)))[0];
      if (aday?.handle) handle = aday.handle;
    } catch { /* */ }
  }
  if (!handle) geri('Bu link bir ürün sayfası değil ve mağazada ürün bulunamadı. Instagram reel/post linki ya da …/products/… içeren mağaza linki yapıştır.');
  const { urunDetayi } = await import('@/lib/shopify');
  const det = await urunDetayi(host, decodeURIComponent(handle!)).catch(() => null);
  if (!det?.baslik || !det.gorsel) geri('Bu linkten ürün bilgisi okunamadı (Shopify mağazası değil ya da erişim engelli).');
  const anahtar = `link:${host}:${decodeURIComponent(handle!)}`.slice(0, 200);
  const d = db();
  const { problemAnaliziUret } = await import('@/lib/ai');
  const { problemAlanlari } = await import('@/lib/problem');
  const pr = (await problemAnaliziUret([{ no: 0, ad: String(det!.baslik), reklamlar: [] }]).catch(() => []))[0];
  await d.from('urunler').upsert({ anahtar, ulke: 'DE', ad: det!.baslik, ornek_link: `https://${host}/products/${handle}`, gorsel_url: det!.gorsel,
    fiyat: det!.fiyat, eklendi: det!.eklendi, magazalar: [host], magaza_sayisi: 1, asama: 'rakip', guncellendi: new Date().toISOString(),
    son_islem: '📎 Linkten radara eklendi: Amazon.de kontrolü ve tedarikçi araması başladı.', ...(pr ? problemAlanlari(pr) : {}) }, { onConflict: 'anahtar' });
  const { aramaKelimeleri } = await import('@/lib/aramaKelime');
  const kel = await aramaKelimeleri(anahtar).then(x => x.de).catch(() => det!.baslik);
  const { kararBaslat } = await import('@/lib/karar');
  void kel;
  await Promise.all([kararBaslat(anahtar, true).catch(() => null), tedarikciAra(anahtar).catch(() => null)]);
  redirect(`/urun/${encodeURIComponent(anahtar)}?mesaj=${encodeURIComponent(`📎 "${det!.baslik}" radara eklendi. Amazon.de, Almanya reklamları ve tedarikçi kontrol ediliyor; 3–6 dk içinde net karar (Satar / Test et / Satma) en üstte görünür.`)}`);
}

export async function linktenEkle(form: FormData) {
  const link = String(form.get('link') || '').trim();
  const git = (m: string) => redirect('/analiz?mesaj=' + encodeURIComponent(m));
  let u: URL | null = null;
  try { u = new URL(link); } catch { /* */ }
  const handle = u ? /\/products\/([^/?#]+)/.exec(u.pathname)?.[1] : null;
  if (!u || !handle) git('Geçerli bir Shopify ürün linki yapıştır (…/products/… içeren).');
  const eksik = aiEksik() || shopifyEksik();
  if (eksik) git(eksik);
  const { urunDetayi, urunSecenekleri } = await import('@/lib/shopify');
  const alan = u!.hostname.replace(/^www\./, '');
  const det = await urunDetayi(alan, decodeURIComponent(handle!));
  if (!det?.baslik || !det.gorsel) git('Bu linkten ürün bilgisi okunamadı (Shopify mağazası değil ya da erişim engelli).');
  const sec = await urunSecenekleri(link).catch(() => null);
  const anahtar = `link:${alan}:${decodeURIComponent(handle!)}`.slice(0, 200);
  const d = db();
  const { error } = await d.from('urunler').upsert({
    anahtar, ulke: 'DE', ad: det!.baslik, ornek_link: `https://${alan}/products/${handle}`, gorsel_url: det!.gorsel,
    fiyat: det!.fiyat, eklendi: det!.eklendi, magazalar: [alan], magaza_sayisi: 1, asama: 'izleniyor',
    otomatik_ekle: true, otomatik_yayinla: true, guncellendi: new Date().toISOString(),
    son_islem: '⏳ Linkten ekleme: tedarikçi aranıyor, ardından sayfa ve görseller üretilecek.',
  }, { onConflict: 'anahtar' });
  if (error) git('Kayıt hatası: ' + error.message);
  // Aynı link daha önce eklenip mağazadan silindiyse eski taslağı sıfırla (yeniden oluşturulsun)
  await d.from('ai_taslak').delete().eq('anahtar', anahtar);
  const r = await tedarikciAra(anahtar);
  if (!r.ok) await d.from('urunler').update({ otomatik_ekle: false, son_islem: r.mesaj.slice(0, 300) }).eq('anahtar', anahtar);
  redirect(`/urun/${encodeURIComponent(anahtar)}?mesaj=` + encodeURIComponent(r.ok
    ? `🚀 "${det!.baslik}" ekleniyor${sec ? ` (${sec.varyantlar.length} varyant: ${sec.options.map(o => o.ad).join(', ')})` : ''}. 3–5 dakika sonra bu sayfayı yenile.`
    : r.mesaj));
}

// Problem çözücü analizini şimdi çalıştır (en fazla 60 ürün, ucuz model)
export async function problemSimdi(form: FormData) {
  const geri = String(form.get('geri') || '/?asama=problem');
  let m: string;
  try { const { problemAnalizi } = await import('@/lib/problem'); m = await problemAnalizi(String(form.get('ulke') || 'DE'), 60); } catch (e: any) { m = String(e?.message || e); }
  redirect(`${geri}${geri.includes('?') ? '&' : '?'}mesaj=${encodeURIComponent(m)}`);
}

export async function cjBaglantiTest() {
  const { cjTest } = await import('@/lib/cj');
  const r = await cjTest();
  redirect('/ayarlar?mesaj=' + encodeURIComponent(r.mesaj));
}

export async function printfulBaglantiTest() {
  const { printfulTest } = await import('@/lib/printful');
  const r = await printfulTest();
  redirect('/ayarlar?mesaj=' + encodeURIComponent(r.mesaj));
}

// 👕 POD tasarımını Trendvo'ya hoodie olarak ekle (Printful baskı + gönderim)
export async function podMagazayaGonder(form: FormData) {
  const id = Number(form.get('id')); const i = Number(form.get('i'));
  const renk = String(form.get('renk') || 'koyu') === 'acik' ? 'acik' : 'koyu';
  const yer = String(form.get('yer') || 'back') === 'front' ? 'front' : 'back';
  const cocuk = form.get('cocuk') === '1';
  let mesaj = '';
  try {
    const { podMagazayaEkle } = await import('@/lib/podMagaza');
    mesaj = (await podMagazayaEkle(id, i, renk, yer, cocuk)).mesaj;
  } catch (e: any) { mesaj = '❌ ' + String(e?.message || e).slice(0, 300); }
  redirect(`/pod/brif?id=${id}&mesaj=${encodeURIComponent(mesaj)}#f${i}`);
}

// ☕ POD tasarımını T-Shirt / Tasse / Poster olarak ekle
export async function podUrunGonder(form: FormData) {
  const id = Number(form.get('id')); const i = Number(form.get('i'));
  const tip = (['tshirt', 'tasse', 'poster'].includes(String(form.get('tip'))) ? String(form.get('tip')) : 'tshirt') as 'tshirt' | 'tasse' | 'poster';
  const renk = String(form.get('renk') || 'koyu') === 'acik' ? 'acik' : 'koyu';
  const yer = String(form.get('yer') || 'front') === 'back' ? 'back' : 'front';
  let mesaj = '';
  try { const { podUrunEkle } = await import('@/lib/podUrun'); mesaj = (await podUrunEkle(id, i, tip, renk, yer)).mesaj; }
  catch (e: any) { mesaj = '❌ ' + String(e?.message || e).slice(0, 300); }
  redirect(`/pod/brif?id=${id}&mesaj=${encodeURIComponent(mesaj)}#f${i}`);
}

export async function podPrintfulTamamla(form: FormData) {
  const id = Number(form.get('id')); const i = Number(form.get('i')); const pid = String(form.get('pid') || '');
  let mesaj = '';
  try {
    const { printfulBagla } = await import('@/lib/podMagaza');
    const r = await printfulBagla(pid);
    mesaj = r.toplam && r.bagli >= r.toplam ? `✅ Printful bağlantısı tamam (${r.toplam} varyant).` : `🟡 Printful ${r.bagli}/${r.toplam} varyantı gördü. Biraz sonra tekrar dene; Printful > Stores > Trendvo'da ürün görünüyor mu bak.`;
  } catch (e: any) { mesaj = '❌ ' + String(e?.message || e).slice(0, 300); }
  redirect(`/pod/brif?id=${id}&mesaj=${encodeURIComponent(mesaj)}#f${i}`);
}

// Elle bulunan CJ linkini ana tedarikçi yap
export async function tedarikciSec(form: FormData) {
  const anahtar = String(form.get('anahtar')); const id = String(form.get('id'));
  const d = db();
  const { data: t } = await d.from('tedarikci').select('id,baslik').eq('id', id).eq('urun_anahtari', anahtar).maybeSingle();
  let ekMesaj = '';
  if (t) {
    const { data: ilk } = await d.from('tedarikci').select('id').eq('urun_anahtari', anahtar).order('sira').limit(1);
    const ayni = String(ilk?.[0]?.id) === id;
    const { data: tsl } = await d.from('ai_taslak').select('shopify_id').eq('anahtar', anahtar).maybeSingle();
    if (tsl?.shopify_id) ekMesaj = ayni ? '' : ' ⚠️ Mağazadaki ürün eski tedarikçiyle hazırlanmıştı: sayfa ve görsellerin yenilenmesi için "Tek tuşla mağazama ekle"ye tekrar bas.';
    const { data: hepsi } = await d.from('tedarikci').select('id,sira').eq('urun_anahtari', anahtar);
    for (const x of hepsi || []) if (String(x.id) !== id) await d.from('tedarikci').update({ sira: Math.max(1, Number(x.sira || 0) + 1) }).eq('id', x.id);
    await d.from('tedarikci').update({ sira: 0, baslik: String(t.baslik || '').includes('elle seçildi') ? t.baslik : `${t.baslik} · elle seçildi` }).eq('id', id);
    { const { data: tf } = await d.from('tedarikci').select('fiyat_eur').eq('id', id).maybeSingle(); const { data: uu } = await d.from('urunler').select('alis_elle').eq('anahtar', anahtar).maybeSingle();
      if (tf?.fiyat_eur != null && !uu?.alis_elle) await d.from('urunler').update({ alis: Number(tf.fiyat_eur) }).eq('anahtar', anahtar); }
  }
  // Onaylanan tedarikçi mağazadaki ürünle aynıysa kontrol listesini hemen yeniden çalıştır (tamamsa yayına girer)
  if (t && !ekMesaj) {
    const { data: tsl } = await d.from('ai_taslak').select('shopify_id').eq('anahtar', anahtar).maybeSingle();
    if (tsl?.shopify_id) { const k = await (await import('@/lib/kapi')).yayinKapisi(anahtar).catch(() => null); if (k) ekMesaj = k.ok ? ' ✅ Kontrol listesi tamam, ürün yayında.' : ` 🚦 Hâlâ eksik: ${k.maddeler.filter(m => !m.ok).map(m => m.ad).join(', ')}.`; }
  }
  revalidatePath(`/urun/${encodeURIComponent(anahtar)}`);
  redirect(`/urun/${encodeURIComponent(anahtar)}?mesaj=${encodeURIComponent('✅ Tedarikçi onaylandı.' + ekMesaj)}`);
}

export async function cjLinkEkle(form: FormData) {
  const anahtar = String(form.get('anahtar') || ''); const url = String(form.get('url') || '').trim();
  let mesaj = '';
  try {
    const d = db();
    let satir: any;
    if (/alibaba\.com/i.test(url) || /aliexpress|^\d{8,}$/i.test(url)) {
      const ab = /alibaba\.com/i.test(url);
      const a: any = ab ? await (await import('@/lib/arastirma')).alibabaUrun(url) : await (await import('@/lib/arastirma')).aliexpressUrun(url);
      satir = { urun_anahtari: anahtar, kaynak: ab ? 'alibaba' : 'aliexpress', baslik: `${a.baslik}${ab && a.moq ? ` [MOQ ${a.moq} – acente siparişi]` : ''} · elle seçildi`,
        fiyat: a.fiyatEur, para: 'EUR', fiyat_eur: a.fiyatEur, link: a.link, gorsel: a.gorsel, satis: a.satis ?? null, puan: a.puan ?? null, sira: 0, benzerlik: 1 };
      const { data: digerleri } = await d.from('tedarikci').select('id,sira').eq('urun_anahtari', anahtar);
      for (const x of digerleri || []) await d.from('tedarikci').update({ sira: Math.max(1, Number(x.sira || 0) + 1) }).eq('id', x.id);
    } else {
      const { cjLinktenTedarik } = await import('@/lib/cj');
      satir = await cjLinktenTedarik(anahtar, url);
    }
    await d.from('tedarikci').delete().eq('urun_anahtari', anahtar).eq('link', satir.link);
    await d.from('tedarikci').insert(satir);
    // Alış fiyatı yeni tedarikçiden (elle girilmediyse); kâr ve kontrol listesi bununla hesaplanır
    if (satir.fiyat_eur != null) { const { data: uu } = await d.from('urunler').select('alis_elle').eq('anahtar', anahtar).maybeSingle(); if (!uu?.alis_elle) await d.from('urunler').update({ alis: Number(satir.fiyat_eur) }).eq('anahtar', anahtar); }
    mesaj = `✅ Tedarikçi eklendi ve seçildi (${satir.kaynak}): ${satir.fiyat_eur != null ? Number(satir.fiyat_eur).toFixed(2).replace('.', ',') + ' €' : 'fiyat ?'}${satir.kaynak === 'cj-DE' ? ' · Almanya deposu' : satir.kaynak === 'alibaba' ? ' · siparişi acente verir' : ''}. Sayfa ve görseller bu ürünün fotoğrafından üretilir.`;
  } catch (e: any) { mesaj = '❌ ' + String(e?.message || e).slice(0, 200); }
  redirect(`/urun/${encodeURIComponent(anahtar)}?mesaj=${encodeURIComponent(mesaj)}`);
}

// 🔎 Sıfırdan CJ ürünü: linki yapıştır → ürün oluşturulur, CJ ana tedarikçi olur, Amazon.de fiyatı + Almanya Meta reklamları kontrol edilir.
// Mağazaya ekleme kararı detay sayfasında (Mağazama ekle) verilir.
export async function cjUrunAnaliz(form: FormData) {
  const url = String(form.get('url') || '').trim();
  const git = (m: string) => redirect('/analiz?mesaj=' + encodeURIComponent(m));
  let satir: any; let anahtar = '';
  try {
    if (/alibaba\.com/i.test(url)) {
      const { alibabaUrun } = await import('@/lib/arastirma');
      const a = await alibabaUrun(url);
      anahtar = `ab:${a.id}`;
      satir = { kaynak: 'alibaba', baslik: `${a.baslik}${a.moq ? ` [MOQ ${a.moq} – acente siparişi]` : ''} · elle seçildi`, fiyat: a.fiyatEur, para: 'EUR', fiyat_eur: a.fiyatEur, link: a.link, gorsel: a.gorsel, satis: null, puan: null, sira: 0, benzerlik: 1 };
    } else if (/aliexpress|^\d{8,}$/i.test(url)) {
      // AliExpress linki (uygulamanın kısa linki dahil)
      const { aliexpressUrun } = await import('@/lib/arastirma');
      const a = await aliexpressUrun(url);
      anahtar = `ae:${a.id}`;
      satir = { kaynak: 'aliexpress', baslik: a.baslik + ' · elle seçildi', fiyat: a.fiyatEur, para: 'EUR', fiyat_eur: a.fiyatEur, link: a.link, gorsel: a.gorsel, satis: a.satis, puan: a.puan, sira: 0, benzerlik: 1 };
    } else {
      const { cjLinktenTedarik } = await import('@/lib/cj');
      satir = await cjLinktenTedarik('-', url);
      anahtar = `cj:${String(satir.link).match(/-p-([\w-]+)\.html/)?.[1]}`;
    }
  } catch (e: any) { git('❌ ' + String(e?.message || e).slice(0, 200)); }
  const ad = String(satir.baslik).split(' [CJ')[0].split(' [MOQ')[0].replace(' · elle seçildi', '').trim();
  const d = db();
  const { error } = await d.from('urunler').upsert({
    anahtar, ulke: 'DE', ad, ornek_link: satir.link, gorsel_url: satir.gorsel, magazalar: [], magaza_sayisi: 0, asama: 'izleniyor',
    guncellendi: new Date().toISOString(), son_islem: '🔎 Ürün analiz ediliyor: Amazon.de fiyatı ve Almanya reklamları kontrol ediliyor.',
  }, { onConflict: 'anahtar' });
  if (error) git('Kayıt hatası: ' + error.message);
  await d.from('tedarikci').delete().eq('urun_anahtari', anahtar).eq('link', satir.link);
  await d.from('tedarikci').insert({ ...satir, urun_anahtari: anahtar });
  const notlar: string[] = [];
  try {
    const { aramaKelimeleriUret } = await import('@/lib/ai');
    const kelimeler = await aramaKelimeleriUret(ad).catch(() => [] as string[]);
    const kelime = kelimeler[0] || ad;
    const { pazarBaslat } = await import('@/lib/pazar');
    notlar.push((await pazarBaslat(anahtar, kelime)).mesaj);
    const { analizBaslat } = await import('@/lib/analiz');
    const a = await analizBaslat(kelimeler.slice(0, 3).join(', ') || kelime, 'DE');
    if (a.id) { notlar.push('Almanya reklam analizi başladı'); await d.from('urunler').update({ son_islem: `🔎 Almanya'da bu ürünün reklamları: /analiz?id=${a.id} (2–3 dk). Amazon.de kontrolü aşağıda.` }).eq('anahtar', anahtar); }
  } catch (e: any) { notlar.push(String(e?.message || e).slice(0, 120)); }
  redirect(`/urun/${encodeURIComponent(anahtar)}?mesaj=${encodeURIComponent(`✅ "${ad}" eklendi: ${satir.fiyat_eur != null ? satir.fiyat_eur.toFixed(2).replace('.', ',') + ' € alış' : ''}${satir.kaynak === 'cj-DE' ? ' · Almanya deposu' : satir.kaynak === 'aliexpress' ? ' · AliExpress (Çin, CJ\'de Almanya deposunda aynısını bulursan daha hızlı)' : ''}. ${notlar.join(' · ')}. 2–3 dk sonra yenile; uygunsa "Mağazama ekle".`)}#amazon`);
}

// Mağazadaki ürünü CJ'ye (yeniden) bağla
export async function cjBaglaAksiyon(form: FormData) {
  const anahtar = String(form.get('anahtar') || '');
  let mesaj = '';
  try {
    const d = db();
    const [{ data: t }, { data: cjT }] = await Promise.all([
      d.from('ai_taslak').select('shopify_id').eq('anahtar', anahtar).maybeSingle(),
      d.from('tedarikci').select('link').eq('urun_anahtari', anahtar).like('kaynak', 'cj%').order('sira').limit(1),
    ]);
    if (!t?.shopify_id) mesaj = 'Önce ürünü mağazaya ekle.';
    else if (!cjT?.[0]?.link) mesaj = 'Bu ürünün CJ tedarikçisi yok. Önce "CJ linkini ekle" ile CJ ürününü bağla.';
    else {
      const { cjBagla } = await import('@/lib/cj'); mesaj = await cjBagla(String(t.shopify_id), String(cjT[0].link));
      await d.from('ayarlar').upsert({ anahtar: `cjbag:${t.shopify_id}`, deger: mesaj }, { onConflict: 'anahtar' });
      const k = await (await import('@/lib/kapi')).yayinKapisi(anahtar).catch(() => null);
      if (k) mesaj += k.ok ? ' ✅ Kontrol listesi tamam.' : ` 🚦 Eksik: ${k.maddeler.filter(m => !m.ok).map(m => m.ad).join(', ')}.`;
    }
  } catch (e: any) { mesaj = '❌ ' + String(e?.message || e).slice(0, 200); }
  redirect(`/urun/${encodeURIComponent(anahtar)}?mesaj=${encodeURIComponent(mesaj)}`);
}

// 🔄 Mağazadaki tüm ürünleri yeni formata geçir (sırayla, arka planda)
export async function tumUrunleriYenile() {
  const { yenilemeBaslat } = await import('@/lib/yenile');
  const r = await yenilemeBaslat();
  redirect('/ayarlar?mesaj=' + encodeURIComponent(r.mesaj));
}

export async function yenilemeyiDurdur() {
  const { yenilemeDurdur } = await import('@/lib/yenile');
  await yenilemeDurdur();
  redirect('/ayarlar?mesaj=' + encodeURIComponent('⏹ Yenileme durduruldu (şu an işlenen ürün bitirilir).'));
}

export async function higgsfieldBaglantiTest() {
  const { hfTest } = await import('@/lib/higgsfield');
  const r = await hfTest();
  redirect('/ayarlar?mesaj=' + encodeURIComponent(r.mesaj));
}

// 🛍 Ürünlerim: durum değiştir / sil / yeniden üret
export async function urunlerimIslem(form: FormData) {
  const id = String(form.get('id') || '');
  const islem = String(form.get('islem') || '');
  const d = db();
  let mesaj = '';
  try {
    const sa = await import('@/lib/shopifyAdmin');
    const { data: t } = await d.from('ai_taslak').select('anahtar').eq('shopify_id', id).maybeSingle();
    if (islem === 'yayinla' || islem === 'taslak') {
      await sa.urunDurumDegistir(id, islem === 'yayinla' ? 'ACTIVE' : 'DRAFT');
      if (t) await d.from('ai_taslak').update({ durum: islem === 'yayinla' ? 'yayinda' : 'taslak' }).eq('anahtar', t.anahtar);
      mesaj = islem === 'yayinla' ? '✅ Ürün yayında.' : '✅ Ürün taslağa alındı (mağazada görünmez).';
    } else if (islem === 'sil') {
      if (form.get('onay') !== 'evet') throw new Error('Silmek için "Eminim" kutusunu işaretle.');
      await sa.urunSil(id);
      if (t) await d.from('ai_taslak').update({ shopify_id: null, shopify_url: null, durum: null }).eq('anahtar', t.anahtar);
      mesaj = '🗑 Ürün Shopify\'dan silindi.';
    } else if (islem === 'guzellestir') {
      const { urunuGuzellestir } = await import('@/lib/guzellestir');
      mesaj = await urunuGuzellestir(id);
    } else if (islem === 'parca') {
      const { parcaEkle } = await import('@/lib/gorselCevir');
      mesaj = (await parcaEkle(id, true)) + ' Mağazada kontrol et: parçalar gerçek ürünle aynı mı?';
    } else if (islem === 'video') {
      const { videoArkaPlan } = await import('@/lib/video');
      await videoArkaPlan(id);
      mesaj = '🎬 Video paketi üretiliyor (3–5 dk). "🎬 Videolar" bağlantısından takip et.';
    } else if (islem === 'almanca') {
      const { galeriAlmancaYap } = await import('@/lib/gorselCevir');
      mesaj = await galeriAlmancaYap(id);
    } else if (islem === 'kontrol') {
      const { kaliteKontrol, kaliteOzet } = await import('@/lib/kalite');
      mesaj = kaliteOzet(await kaliteKontrol(id));
    } else if (islem === 'pod_sahne') {
      // Mevcut POD ürününe mankenli fotoğraflar
      const baslik = String(form.get('baslik') || '');
      const gorsel = String(form.get('gorsel') || '');
      if (!gorsel) throw new Error('Ürünün ana görseli yok.');
      const slogan = baslik.split(/\s+(Rückendruck|Frontdruck|\|)/)[0].trim();
      const yer: 'back' | 'front' = /Frontdruck/i.test(baslik) ? 'front' : 'back';
      const tip = /T-?Shirt/i.test(baslik) ? 'T-Shirt' : /Tasse/i.test(baslik) ? 'Tasse' : /Poster/i.test(baslik) ? 'Poster' : 'Hoodie';
      // Doğrudan üret (2–3 dk sürer; sonuç ya da hata sayfanın üstünde görünür)
      // Referans: Printful'un orijinal mockup'ları (önceki AI fotoğrafları değil). a = 1. motif, b = 2. motif, k = çocuk
      const medya = (await sa.urunMedyalari(id)).map(m => m.url.split('?')[0]);
      const bul = (r: RegExp) => medya.find(u => r.test(u.split('/').pop() || ''));
      const anaM = bul(/^mockup-\d+-a-/) || gorsel.split('?')[0];
      const { podSahneUret } = await import('@/lib/podSahne');
      mesaj = await podSahneUret(id, { urunId: id, baslik, slogan, yer, urunTipi: tip, anaMockup: anaM, ikinciMockup: bul(/^mockup-\d+-b-/) || null, cocukMockup: bul(/^mockup-\d+-k-/) || null, partner: /Kinder|Partner|&/i.test(baslik) });
    } else if (islem === 'yenile') {
      if (!t) throw new Error('Bu ürün Vuruş Radarı ile eklenmemiş; yeniden üretilemez.');
      // Çift basma kilidi: aynı ürün 12 dk içinde ikinci kez üretilmez (boşa görsel parası harcanmasın)
      const kilitA = `kilit:${t.anahtar}`;
      const { data: kl } = await d.from('ayarlar').select('deger').eq('anahtar', kilitA).maybeSingle();
      if (kl?.deger && Date.now() - Number(kl.deger) < 12 * 60_000) throw new Error('Bu ürün zaten yeniden üretiliyor; bitmesini bekle (en fazla ~10 dk).');
      await d.from('ayarlar').upsert({ anahtar: kilitA, deger: String(Date.now()) }, { onConflict: 'anahtar' });
      const { data: r } = await d.from('ai_taslak').select('durum').eq('anahtar', t.anahtar).maybeSingle();
      const base = (process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '')).replace(/\/$/, '');
      await d.from('urunler').update({ son_islem: '🔄 Sayfa ve görseller yeniden üretiliyor…' }).eq('anahtar', t.anahtar);
      try { await fetch(`${base}/api/ekle?secret=${encodeURIComponent(process.env.CRON_SECRET || '')}&anahtar=${encodeURIComponent(t.anahtar)}&mod=${r?.durum === 'yayinda' ? 'yayinla' : 'taslak'}`, { method: 'POST', signal: AbortSignal.timeout(4000) }); } catch { /* arka planda sürer */ }
      mesaj = '🔄 Yeniden üretim başladı (4–5 dk). Sonra sayfayı yenile.';
    }
  } catch (e: any) { mesaj = 'Hata: ' + String(e?.message || e).slice(0, 300); }
  redirect('/urunlerim?mesaj=' + encodeURIComponent(mesaj));
}

export async function amzSimdi(form: FormData) {
  const geri = String(form.get('geri') || '/?asama=abd');
  let m: string;
  try { const { amzBaslat } = await import('@/lib/amzTrend'); m = (await amzBaslat(true)).mesaj; } catch (e: any) { m = String(e?.message || e); }
  redirect(`${geri}${geri.includes('?') ? '&' : '?'}mesaj=${encodeURIComponent(m)}`);
}

export async function vaySimdi(form: FormData) {
  const geri = String(form.get('geri') || '/?asama=vurus');
  let m: string;
  try { const { vayGuncelle } = await import('@/lib/vay'); m = await vayGuncelle(60); } catch (e: any) { m = String(e?.message || e); }
  redirect(`${geri}${geri.includes('?') ? '&' : '?'}mesaj=${encodeURIComponent(m)}`);
}

export async function rakipSimdi(form: FormData) {
  const geri = String(form.get('geri') || '/?asama=rakip');
  let m: string;
  try { const { magazalariTara } = await import('@/lib/magazaTakip'); m = await magazalariTara(); } catch (e: any) { m = String(e?.message || e); }
  redirect(`${geri}${geri.includes('?') ? '&' : '?'}mesaj=${encodeURIComponent(m.slice(0, 600))}`);
}

export async function saglikSimdi(form: FormData) {
  const geri = String(form.get('geri') || '/');
  let m: string;
  try { const { saglikTesti } = await import('@/lib/durum'); const r = await saglikTesti(); const kotu = Object.entries(r).filter(([, v]) => !v.ok); m = kotu.length ? `🩺 ${kotu.length} bağlantıda sorun: ${kotu.map(([k, v]) => `${k}: ${v.mesaj}`).join(' · ')}` : '🩺 Tüm bağlantılar çalışıyor.'; }
  catch (e: any) { m = String(e?.message || e); }
  redirect(`${geri}${geri.includes('?') ? '&' : '?'}mesaj=${encodeURIComponent(m.slice(0, 600))}`);
}

export async function finalSimdi(form: FormData) {
  const geri = String(form.get('geri') || '/');
  let m: string;
  try { const { finalAnaliz } = await import('@/lib/final'); m = await finalAnaliz(); } catch (e: any) { m = String(e?.message || e); }
  redirect(`${geri}${geri.includes('?') ? '&' : '?'}mesaj=${encodeURIComponent(m.slice(0, 600))}`);
}

export async function igSimdi(form: FormData) {
  const geri = String(form.get('geri') || '/');
  let m: string;
  try { const { igBaslat } = await import('@/lib/instagram'); m = (await igBaslat(true)).mesaj; } catch (e: any) { m = String(e?.message || e); }
  redirect(`${geri}${geri.includes('?') ? '&' : '?'}mesaj=${encodeURIComponent(m.slice(0, 600))}`);
}

export async function pipiSimdi(form: FormData) {
  const geri = String(form.get('geri') || '/');
  let m: string;
  try { const { pipiAvla } = await import('@/lib/pipispy'); m = await pipiAvla(); } catch (e: any) { m = 'Hata: ' + String(e?.message || e); }
  try { const { isKaydet } = await import('@/lib/durum'); await isKaydet('pipi', m, !/^Hata/.test(m)); } catch { /* */ }
  redirect(`${geri}${geri.includes('?') ? '&' : '?'}mesaj=${encodeURIComponent(m.slice(0, 600))}`);
}

export async function igYorumSimdi(form: FormData) {
  const geri = String(form.get('geri') || '/');
  let m: string;
  try { const { igYorumGuncelle } = await import('@/lib/igUrun'); m = await igYorumGuncelle(); } catch (e: any) { m = 'Hata: ' + String(e?.message || e); }
  revalidatePath('/');
  redirect(`${geri}${geri.includes('?') ? '&' : '?'}mesaj=${encodeURIComponent(m.slice(0, 600))}`);
}

export async function alibabaSimdi(form: FormData) {
  const geri = String(form.get('geri') || '/');
  let m: string;
  try { const { alibabaAvla } = await import('@/lib/alibabaAvci'); m = await alibabaAvla(true); } catch (e: any) { m = String(e?.message || e); }
  redirect(`${geri}${geri.includes('?') ? '&' : '?'}mesaj=${encodeURIComponent(m.slice(0, 600))}`);
}

export async function cjSimdi(form: FormData) {
  const geri = String(form.get('geri') || '/?asama=cj');
  let m: string;
  try { const { cjAvla } = await import('@/lib/cjAvci'); m = await cjAvla(); } catch (e: any) { m = String(e?.message || e); }
  redirect(`${geri}${geri.includes('?') ? '&' : '?'}mesaj=${encodeURIComponent(m.slice(0, 600))}`);
}

export async function trendSimdi(form: FormData) {
  const geri = String(form.get('geri') || '/?asama=vurus');
  let m: string;
  try { const { trendGuncelle } = await import('@/lib/trend'); m = await trendGuncelle(25); } catch (e: any) { m = String(e?.message || e); }
  redirect(`${geri}${geri.includes('?') ? '&' : '?'}mesaj=${encodeURIComponent(m)}`);
}

export async function izlenenKaydet(form: FormData) {
  const { izlenenMagazalarKaydet } = await import('@/lib/magazaTakip');
  const l = await izlenenMagazalarKaydet(String(form.get('liste') || ''));
  redirect('/ayarlar?mesaj=' + encodeURIComponent(`🏪 ${l.length} mağaza izleniyor.`));
}

export async function onerilenMagazalariEkle(form: FormData) {
  const sec = form.getAll('dom').map(String).filter(Boolean);
  const { magazaEkle } = await import('@/lib/magazaTakip');
  const l = await magazaEkle(sec);
  redirect('/ayarlar?mesaj=' + encodeURIComponent(`🏪 ${sec.length} mağaza eklendi. Toplam ${l.length} mağaza izleniyor.`));
}

// 🚦 Kontrol listesini yeniden çalıştır (gerekirse önce kalite kontrolü); tamamsa ürünü yayına alır
export async function kapiCalistir(form: FormData) {
  const anahtar = String(form.get('anahtar') || '');
  let mesaj = '';
  try {
    const d = db();
    const { data: t } = await d.from('ai_taslak').select('shopify_id,durum').eq('anahtar', anahtar).maybeSingle();
    if (!t?.shopify_id) mesaj = 'Ürün henüz mağazaya eklenmedi.';
    else {
      if (form.get('kalite') === '1') { const { kaliteKontrol } = await import('@/lib/kalite'); await kaliteKontrol(String(t.shopify_id)); }
      const { yayinKapisi } = await import('@/lib/kapi');
      const k = await yayinKapisi(anahtar, { yayinla: true });
      mesaj = k.ok ? '✅ Kontrol listesi tamam: ürün mağazada yayında.' : `🚦 Ürün taslakta. Eksik: ${k.maddeler.filter(m => !m.ok).map(m => `${m.ad}${m.not ? ` (${m.not})` : ''}`).join(' · ')}`;
    }
  } catch (e: any) { mesaj = '❌ ' + String(e?.message || e).slice(0, 200); }
  revalidatePath(`/urun/${encodeURIComponent(anahtar)}`);
  redirect(`/urun/${encodeURIComponent(anahtar)}?mesaj=${encodeURIComponent(mesaj.slice(0, 600))}#ekle`);
}
