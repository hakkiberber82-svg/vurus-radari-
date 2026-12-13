import { db } from '@/lib/db';

// 🔍 Otomatik kalite kontrolü: görseller (yapay zekâ gözüyle) + sayfa + mağaza ayarları.
// Hatalı görseller galeriden çıkarılır; kritik sorun varsa ürün taslağa alınır (yayın kilidi).
export type KaliteSonuc = { durum: 'hazir' | 'uyari' | 'kritik'; sorunlar: string[]; duzeltilen: string[]; tarih: string };

type GorselNot = { i: number; ok: boolean; sorun?: string };

async function gorselleriDenetle(urller: string[], baslik: string, pod: boolean, ref?: string | null): Promise<GorselNot[]> {
  const k = process.env.ANTHROPIC_API_KEY;
  if (!k || !urller.length) return [];
  const notlar: GorselNot[] = [];
  for (let bas = 0; bas < urller.length; bas += 6) {
    const parca = urller.slice(bas, bas + 6);
    const content: any[] = [];
    if (ref) { content.push({ type: 'text', text: 'REFERANS (tedarikçinin GERÇEK ürün fotoğrafı, denetlenmez, sadece karşılaştırma için):' }); content.push({ type: 'image', source: { type: 'url', url: ref } }); }
    parca.forEach((u, j) => { content.push({ type: 'text', text: `Görsel ${bas + j}:` }); content.push({ type: 'image', source: { type: 'url', url: u.split('?')[0] + '?width=900' } }); });
    content.push({ type: 'text', text: `Ürün: "${baslik}". Bunlar bir Alman online mağazasının ürün galerisi. Her görseli SIKI denetle. Görsel HATALI sayılır eğer:
- üzerinde İngilizce ya da Çince metin varsa (Almanca olmayan her yazı),
- Almanca metinde yazım hatası, anlamsız/bozuk harfler, yarım kelimeler varsa,
- ürün belirgin şekilde bozuk, deforme ya da başlıktaki üründen farklı görünüyorsa,
${ref ? '- ürün REFERANS fotoğraftaki modelden FARKLI ise (başka gövde şekli, başka renk, başka parçalar, kesit/iç mekanizma gösterimi): müşteri başka ürün alacağını sanır, bu HATALIDIR,\n- referansta görünen AYIRT EDİCİ özellik (ör. tablaya gömülü priz paneli, cep, ekran, tuş, özel çerçeve şekli) görselde YOKSA ya da başka biçimdeyse (ör. gömülü priz yerine duvardan kablo): HATALIDIR,\n- ürün yanlış yerde/yanlış kullanımda gösteriliyorsa (ör. "Sofa arkası" ürünü sofanın yanında): HATALIDIR,\n' : ''}- Almanca yazı anlamsız, yarım cümle (virgülle bitiyor) ya da dil bilgisi bozuksa,
- fiyat, sahte indirim, yıldız/puan, başka marka logosu, filigran (köşedeki küçük yazılar dahil, ör. "AI生成", "豆包", mağaza adı) varsa,
${pod ? '- giyim baskısı: iki farklı motif tek baskıda birleşmişse, baskı yazısı bozuk/yanlışsa, aynı ürünün farklı görsellerinde baskı birbirini tutmuyorsa,\n' : ''}- çok bulanık, kesik ya da amatör duruyorsa.
Sadece JSON dizi döndür: [{"i":numara,"ok":true|false,"sorun":"ok=false ise Türkçe kısa sebep"}]` });
    try {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST', headers: { 'x-api-key': k, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model: process.env.ANTHROPIC_ANALIZ_MODEL || 'claude-sonnet-5-5', max_tokens: 1200, messages: [{ role: 'user', content }] }),
        signal: AbortSignal.timeout(90_000),
      });
      const j = await r.json();
      const t = (j.content || []).map((c: any) => c.text || '').join('');
      const d = JSON.parse(t.slice(t.indexOf('['), t.lastIndexOf(']') + 1));
      if (Array.isArray(d)) notlar.push(...d.filter((x: any) => typeof x?.i === 'number'));
    } catch { /* bu parti denetlenemedi: dokunma */ }
  }
  return notlar;
}

export async function kaliteKontrol(urunId: string, opts: { duzelt?: boolean; kilit?: boolean } = { duzelt: true, kilit: true }): Promise<KaliteSonuc> {
  const sa = await import('./shopifyAdmin');
  const u = await sa.urunDurumu(urunId);
  const pod = /hoodie|t-?shirt|tasse|poster|sweat/i.test(u.baslik);
  const sorunlar: string[] = [];
  const duzeltilen: string[] = [];
  let kritik = false;

  // 1) Görseller
  // Tedarikçinin gerçek ürün fotoğrafı: üretilen görsellerdeki ürün bununla aynı model olmalı
  const { data: tsl } = await db().from('ai_taslak').select('metin').eq('shopify_id', urunId).maybeSingle();
  const ref: string | null = (tsl as any)?.metin?.ref_foto || null;
  const notlar = await gorselleriDenetle(u.medya.map(m => m.url), u.baslik, pod, ref);
  const kotu = new Set(notlar.filter(n => n.ok === false).map(n => n.i));
  if (kotu.size) {
    const kalan = u.medya.filter((_, i) => !kotu.has(i));
    const sebepler = notlar.filter(n => n.ok === false).map(n => `#${n.i + 1}: ${n.sorun || 'hatalı'}`);
    if (opts.duzelt && kalan.length >= 3) {
      try { await sa.galeriyiAyarla(urunId, kalan.map(m => m.id)); duzeltilen.push(`🗑 ${kotu.size} hatalı görsel kaldırıldı (${sebepler.join(' · ').slice(0, 300)})`); }
      catch (e: any) { sorunlar.push(`Hatalı görseller kaldırılamadı: ${String(e?.message || e).slice(0, 100)}`); }
    } else sorunlar.push(`Hatalı görseller: ${sebepler.join(' · ').slice(0, 300)}`);
  }
  const gorselSayisi = u.medya.length - (duzeltilen.length ? kotu.size : 0);
  if (gorselSayisi < 3) { sorunlar.push(`Galeride sadece ${gorselSayisi} görsel var (en az 3 olmalı)`); kritik = true; }

  // 2) Sayfa içeriği (POD ürünlerinde sayfa verisi yok, açıklama yeterli)
  if (!pod) {
    const s = u.sayfa || {};
    const eksik = ['ozellikler', 'adimlar', 'karsilastirma', 'maddeler'].filter(k => !(s[k]?.length));
    if (!s.problem || !s.cozum) eksik.push('problem/çözüm');
    if (eksik.length) { sorunlar.push(`Sayfada eksik bölüm: ${eksik.join(', ')}`); kritik = true; }
    if (s.ozellikler?.length && !s.ozellikler.some((o: any) => o.gorsel)) sorunlar.push('Özellik fotoğrafları yok');
    // Sayfa içi özellik fotoğrafları da denetlenir; referanstan farklı/bozuk olan sayfadan çıkarılır (bölüm yazı kartı olarak kalır)
    const oz = (s.ozellikler || []).map((o: any, i: number) => ({ i, url: o.gorsel })).filter((x: any) => x.url);
    if (oz.length) {
      const on = await gorselleriDenetle(oz.map((x: any) => x.url), u.baslik, false, ref);
      const kotuOz = on.filter(n => n.ok === false).map(n => oz[n.i]?.i).filter((x: any) => x != null);
      if (kotuOz.length && opts.duzelt) {
        const yeni = s.ozellikler.map((o: any, i: number) => kotuOz.includes(i) ? { ...o, gorsel: undefined } : o);
        try { await sa.sayfaVerisiGuncelle(urunId, yeni); duzeltilen.push(`🗑 ${kotuOz.length} hatalı özellik fotoğrafı sayfadan kaldırıldı`); } catch { sorunlar.push('Hatalı özellik fotoğrafları kaldırılamadı'); }
      }
    }
    // Sayfa içi büyük görseller ("Kennst du das?" ve "So einfach geht's"): filigran / yanlış ürün varsa iyi bir galeri görseliyle değiştir
    const buyuk = (['gorsel_yasam', 'gorsel_detay'] as const).filter(k => s[k]);
    if (buyuk.length) {
      const sn = await gorselleriDenetle(buyuk.map(k => s[k]), u.baslik, false, ref);
      const kotu = sn.filter(n => n.ok === false).map(n => buyuk[n.i]).filter(Boolean);
      if (kotu.length) {
        const kullanilan = new Set(buyuk.map(k => s[k]));
        const yedek = (u.medya || []).map((m: any) => m.url).filter((g: string) => !kullanilan.has(g) && !/hf-(problem|fayda|kiyas)/.test(g));
        if (opts.duzelt && yedek.length) {
          try { await sa.sayfaAlanlariGuncelle(urunId, Object.fromEntries(kotu.map((k, i) => [k, yedek[i % yedek.length]]))); duzeltilen.push(`🔁 ${kotu.length} hatalı sayfa görseli (filigran/yanlış ürün) değiştirildi`); }
          catch { sorunlar.push('Hatalı sayfa görseli değiştirilemedi'); }
        } else sorunlar.push(`${kotu.length} sayfa görseli hatalı (filigran/yanlış ürün)`);
      }
    }
  }

  // 3) Mağaza ayarları
  if (u.fiyat <= 0) { sorunlar.push('Fiyat yok'); kritik = true; }
  if (u.durum === 'ACTIVE' && !u.vitrinde) {
    try { const { urunDurumDegistir } = sa; await urunDurumDegistir(urunId, 'ACTIVE'); duzeltilen.push('🛍 Online Store kanalında yayınlandı'); }
    catch { sorunlar.push('Aktif ama mağazada görünmüyor'); }
  }
  if (!u.koleksiyon) sorunlar.push('Hiçbir koleksiyonda değil');

  // 4) Yayın kilidi
  if (kritik && opts.kilit && u.durum === 'ACTIVE') {
    try { await sa.urunDurumDegistir(urunId, 'DRAFT'); duzeltilen.push('🔒 Kritik sorun yüzünden taslağa alındı'); } catch { /* */ }
  }

  const sonuc: KaliteSonuc = { durum: kritik ? 'kritik' : sorunlar.length ? 'uyari' : 'hazir', sorunlar, duzeltilen, tarih: new Date().toISOString() };
  await db().from('ayarlar').upsert({ anahtar: `kalite:${urunId}`, deger: JSON.stringify(sonuc) }, { onConflict: 'anahtar' });
  return sonuc;
}

export function kaliteOzet(k: KaliteSonuc): string {
  const bas = k.durum === 'hazir' ? '✅ Kalite: hazır' : k.durum === 'uyari' ? '⚠️ Kalite: küçük sorun' : '⛔ Kalite: kritik sorun';
  return [bas, ...k.duzeltilen, ...k.sorunlar.map(s => '• ' + s)].join(' · ');
}
