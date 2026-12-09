// POD tasarımı → Trendvo'da hoodie (taslak) + Printful eşleştirmesi.
// Akış: Printful katalog (Gildan 18500) → mockup → Shopify ürünü (Farbe × Größe) → Printful senkronu ürünü görünce
// her Shopify varyantına katalog varyantı + baskı dosyası bağlanır (PUT /sync/variant/@{shopifyVariantId}).
import { db } from './db';
import { pf } from './printful';

const HOODIE_ID = Number(process.env.PRINTFUL_HOODIE_ID || 146); // Unisex Heavy Blend Hoodie | Gildan 18500
const BEDENLER = ['S', 'M', 'L', 'XL', '2XL', '3XL'];
const RENK_SETLERI: Record<string, { pf: string; de: string }[]> = {
  koyu: [{ pf: 'Black', de: 'Schwarz' }, { pf: 'Navy', de: 'Navy' }, { pf: 'Dark Heather', de: 'Dunkelgrau meliert' }],
  acik: [{ pf: 'White', de: 'Weiß' }, { pf: 'Sport Grey', de: 'Grau meliert' }, { pf: 'Sand', de: 'Sand' }],
};
const FIYAT = Number(process.env.POD_HOODIE_FIYAT || 49.99);
const fiyatBeden = (b: string) => (b === '2XL' ? FIYAT + 3 : b === '3XL' ? FIYAT + 5 : FIYAT);
const bekle = (ms: number) => new Promise(r => setTimeout(r, ms));

type Eslesme = { shopifyVaryant: string; pfVaryant: number; dosya?: string };

export async function podMagazayaEkle(briefId: number, i: number, renkSeti: 'koyu' | 'acik', yer: 'back' | 'front' = 'back'): Promise<{ ok: boolean; mesaj: string; url?: string }> {
  const d = db();
  const { data: b } = await d.from('pod_brif').select('*').eq('id', briefId).maybeSingle();
  const f = b?.fikirler?.[i];
  const tasarim: string | undefined = b?.gorseller?.[i];
  // Partnerlook: iki ayrı motif → "Motiv" seçeneği, her varyant kendi baskı dosyasıyla
  const tasarim2: string | undefined = b?.gorseller?.[`b_${i}`];
  const motivler: string[] = tasarim2 && Array.isArray(b?.gorseller?.[`motiv_${i}`]) ? b.gorseller[`motiv_${i}`] : [];
  const dosya = (m?: string) => (motivler.length && m === motivler[1] ? tasarim2! : tasarim!);
  if (!f || !tasarim) return { ok: false, mesaj: 'Önce baskı görselini üret.' };

  // 1) Katalog: hoodie varyantları (renk × beden)
  const kat = await pf(`/products/${HOODIE_ID}`);
  if (!/hoodie/i.test(String(kat?.product?.title || kat?.product?.type_name || ''))) throw new Error(`Printful ürünü ${HOODIE_ID} hoodie değil (${kat?.product?.title}).`);
  const renkler = RENK_SETLERI[renkSeti].filter(r => (kat.variants || []).some((v: any) => v.color === r.pf));
  if (!renkler.length) throw new Error('Seçilen renkler Printful kataloğunda yok.');
  const pfVaryantlar = (kat.variants || []).filter((v: any) => renkler.some(r => r.pf === v.color) && BEDENLER.includes(v.size) && v.in_stock !== false);

  // 2) Göğüs baskısı: kare tasarımı baskı alanının genişliğine sığdır, üste hizala
  const pfiles = await pf(`/mockup-generator/printfiles/${HOODIE_ID}`);
  const pfId = pfiles?.variant_printfiles?.find((x: any) => x.variant_id === pfVaryantlar[0]?.id)?.placements?.[yer];
  const alan = (pfiles?.printfiles || []).find((x: any) => x.printfile_id === pfId) || pfiles?.printfiles?.[0];
  const aw = Number(alan?.width || 1800), ah = Number(alan?.height || 2400);
  const boy = Math.min(aw, ah);
  const konum = { area_width: aw, area_height: ah, width: boy, height: boy, top: 0, left: Math.round((aw - boy) / 2) };

  // Göğüs baskısı ortalı üstte; sırt baskısı da üstten başlar (rakiplerdeki gibi büyük sırt baskısı)
  // 3) Mockup: her renk için bir görsel (beden M), süreli linkleri kendi depomuza kaydet
  const ornek = renkler.map(r => pfVaryantlar.find((v: any) => v.color === r.pf && v.size === 'M') || pfVaryantlar.find((v: any) => v.color === r.pf)).filter(Boolean);
  type Mockup = { url: string; vids: number[] };
  const mockupUret = async (url: string, varyantlar: any[], etiket: string): Promise<Mockup[]> => {
    const gorev = await pf(`/mockup-generator/create-task/${HOODIE_ID}`, { method: 'POST', body: JSON.stringify({
      variant_ids: varyantlar.map((v: any) => v.id), format: 'jpg', width: 1600,
      files: [{ placement: yer, image_url: url, position: konum }],
    }) });
    for (let t = 0; t < 8; t++) {
      await bekle(t === 0 ? 11000 : 6000);
      const g = await pf(`/mockup-generator/task?task_key=${encodeURIComponent(gorev.task_key)}`);
      if (g?.status === 'completed') {
        const { gorselKaydet } = await import('./ai');
        const liste = (g.mockups || []).map((m: any) => ({ u: m.mockup_url || m.extra?.[0]?.url, vids: (m.variant_ids || []) as number[] })).filter((x: any) => x.u);
        return Promise.all(liste.slice(0, 4).map(async (x: any, k: number) => ({ url: await gorselKaydet(x.u, `pod/${briefId}/mockup-${i}-${etiket}-${k}-${Date.now()}.jpg`).catch(() => x.u), vids: x.vids })));
      }
      if (g?.status === 'failed') throw new Error('Mockup üretilemedi: ' + (g.error || ''));
    }
    return [];
  };
  const mockA = await mockupUret(tasarim, ornek, 'a');
  const mockB = tasarim2 ? await mockupUret(tasarim2, ornek.slice(0, 1), 'b').catch((): Mockup[] => []) : [];
  const mockuplar = [...mockA.slice(0, 2), ...mockB, ...mockA.slice(2)].map(m => m.url);

  // 4) Shopify taslağı
  const slogan = String(f.slogan || '').trim().replace(/\s+\/\s+/g, ' & ');
  const baslik = `${slogan} ${yer === 'back' ? 'Rückendruck' : 'Frontdruck'} | Hoodie Unisex`;
  const tablo = await bedenTablosu().catch(() => '');
  const aciklama = `<p><strong>„${slogan}"</strong> – für alle, die wissen, wovon hier die Rede ist. Das Geschenk für Kollegen, Azubis und Meister.</p>
<h3>Produktdetails</h3>
<ul>
<li>${yer === 'back' ? 'Großer Druck auf dem Rücken' : 'Druck auf der Vorderseite'}</li>
<li>Material: 50 % Baumwolle, 50 % Polyester</li>
<li>Mittelschwerer, weicher Stoff mit Kapuze und Kängurutasche</li>
<li>Unisex-Passform, Größen S–3XL</li>
</ul>
<h3>Passform</h3>
<p>Fällt normal aus. Nimm deine übliche Größe – für einen lockeren Oversize-Look eine Größe größer.</p>
${tablo ? `<details><summary><strong>Größentabelle (cm)</strong></summary>${tablo}<p><small>Maße am flach liegenden Hoodie gemessen, Abweichungen von ±2 cm möglich.</small></p></details>` : ''}
<h3>Lieferung</h3>
<p>Dein Hoodie wird nach deiner Bestellung individuell für dich bedruckt. Lieferzeit ca. 5–8 Werktage.</p>
<h3>Pflege</h3>
<p>Auf links waschen, max. 30 °C, nicht in den Trockner, nicht direkt auf dem Druck bügeln.</p>
<p><small>Du hast ein 14-tägiges Widerrufsrecht – Details findest du in unserer Widerrufsbelehrung.</small></p>`;
  const { taslakOlustur, urunVaryantlari } = await import('./shopifyAdmin');
  const bedenVar = (r: { pf: string }) => BEDENLER.filter(bd => pfVaryantlar.some((v: any) => v.color === r.pf && v.size === bd));
  const varyantlar = motivler.length
    ? motivler.flatMap(m => renkler.flatMap(r => bedenVar(r).map(bd => ({ degerler: [m, r.de, bd], fiyat: fiyatBeden(bd) }))))
    : renkler.flatMap(r => bedenVar(r).map(bd => ({ degerler: [r.de, bd], fiyat: fiyatBeden(bd) })));
  const secenekler = [
    ...(motivler.length ? [{ ad: 'Motiv', degerler: motivler }] : []),
    { ad: 'Farbe', degerler: renkler.map(r => r.de) },
    { ad: 'Größe', degerler: BEDENLER.filter(bd => varyantlar.some(v => v.degerler[v.degerler.length - 1] === bd)) },
  ];
  const sonuc = await taslakOlustur({
    baslik, aciklamaHtml: aciklama, fiyat: FIYAT, etiketler: ['pod', 'hoodie', 'printful', `brif-${briefId}`], urunTipi: 'Hoodie',
    // Galeride sadece mockup'lar (şeffaf ham tasarım beyaz sayfada görünmez); mockup yoksa tasarım
    gorseller: mockuplar.length ? mockuplar : [tasarim, ...(tasarim2 ? [tasarim2] : [])], kategori: 'gid://shopify/TaxonomyCategory/aa-1-13-13', koleksiyon: motivler.length ? 'Partnerlook' : 'Sprüche-Hoodies', sablon: null,
    secenekler: { options: secenekler, varyantlar },
  });
  // taslakOlustur fiyatı ilk varyanta göre oranlar; beden farkını doğrudan uygula
  const sv = await urunVaryantlari(sonuc.id);
  const eslesme: Eslesme[] = sv.map(v => {
    const renk = renkler.find(r => r.de === v.secenekler['Farbe']);
    const pv = pfVaryantlar.find((x: any) => x.color === renk?.pf && x.size === v.secenekler['Größe']);
    return pv ? { shopifyVaryant: v.sayi, pfVaryant: pv.id, dosya: dosya(v.secenekler['Motiv']) } : null;
  }).filter(Boolean) as Eslesme[];
  // Varyant seçilince doğru mockup görünsün: motif + renk eşleşmesi (yoksa motifin ilk mockup'ı)
  try {
    const { urunMedyalari, varyantGorselleri } = await import('./shopifyAdmin');
    let medya = await urunMedyalari(sonuc.id);
    for (let t = 0; t < 3 && medya.some(m => !m.hazir); t++) { await bekle(4000); medya = await urunMedyalari(sonuc.id); }
    const dosyaAdi = (u: string) => (u.split('/').pop() || '').split('?')[0].replace(/\.(jpe?g|png)$/i, '');
    const medyaId = (url?: string) => url ? medya.find(m => dosyaAdi(m.url).startsWith(dosyaAdi(url).slice(0, 30)))?.id : undefined;
    const atamalar = sv.map(v => {
      const renk = renkler.find(r => r.de === v.secenekler['Farbe']);
      const vid = ornek.find((x: any) => x.color === renk?.pf)?.id;
      const grup = motivler.length && v.secenekler['Motiv'] === motivler[1] ? mockB : mockA;
      const m = grup.find(x => x.vids.includes(vid)) || grup[0];
      const id = medyaId(m?.url);
      return id ? { id: v.id, mediaId: id } : null;
    }).filter(Boolean) as { id: string; mediaId: string }[];
    const h = await varyantGorselleri(sonuc.id, atamalar);
    if (h.length) sonuc.uyari.push('Varyant görselleri: ' + h[0]);
  } catch (e: any) { sonuc.uyari.push('Varyant görselleri atanamadı: ' + String(e?.message || e).slice(0, 120)); }
  await d.from('ayarlar').upsert({ anahtar: `pf_bekleyen:${sonuc.id}`, deger: JSON.stringify({ tasarim, yer, eslesme, briefId, i, adminUrl: sonuc.adminUrl }) }, { onConflict: 'anahtar' });
  await d.from('pod_brif').update({ gorseller: { ...(b.gorseller || {}), [`urun_${i}`]: sonuc.adminUrl, [`pid_${i}`]: sonuc.id } }).eq('id', briefId);

  // 5) Printful senkronu ürünü görsün diye bekle, sonra bağla (olmazsa "tamamla" düğmesi tekrar dener)
  let bagli = 0;
  for (let t = 0; t < 4 && bagli < eslesme.length; t++) {
    await bekle(10000);
    bagli = (await printfulBagla(sonuc.id)).bagli;
  }
  const uyari = sonuc.uyari.length ? ` Not: ${sonuc.uyari.join(' ')}` : '';
  return {
    ok: true, url: sonuc.adminUrl,
    mesaj: bagli >= eslesme.length
      ? `✅ Hoodie taslak olarak Trendvo'ya eklendi ve Printful'a bağlandı (${eslesme.length} varyant). Kontrol edip yayına al.${uyari}`
      : `🟡 Hoodie Trendvo'ya taslak eklendi; Printful henüz ${bagli}/${eslesme.length} varyantı gördü. 1–2 dk sonra "Printful bağlantısını tamamla"ya bas.${uyari}`,
  };
}

// Shopify varyantlarını Printful katalog varyantı + baskı dosyasıyla eşle (tekrar çağrılabilir)
export async function printfulBagla(urunId: string): Promise<{ bagli: number; toplam: number }> {
  const d = db();
  const { data } = await d.from('ayarlar').select('deger').eq('anahtar', `pf_bekleyen:${urunId}`).maybeSingle();
  if (!data?.deger) return { bagli: 0, toplam: 0 };
  const k = JSON.parse(data.deger) as { tasarim: string; yer?: string; eslesme: (Eslesme & { tamam?: boolean })[] };
  let bagli = 0;
  for (const e of k.eslesme) {
    if (e.tamam) { bagli++; continue; }
    try {
      await pf(`/sync/variant/@${e.shopifyVaryant}`, { method: 'PUT', body: JSON.stringify({ variant_id: e.pfVaryant, files: [{ type: k.yer === 'back' ? 'back' : 'default', url: e.dosya || k.tasarim }] }) });
      e.tamam = true; bagli++;
    } catch { /* senkron henüz ürünü görmedi */ }
  }
  await d.from('ayarlar').update({ deger: JSON.stringify(k) }).eq('anahtar', `pf_bekleyen:${urunId}`);
  return { bagli, toplam: k.eslesme.length };
}

// Printful beden kılavuzu → cm tablosu (ürün ölçüleri)
async function bedenTablosu(): Promise<string> {
  const r = await pf(`/products/${HOODIE_ID}/sizes?unit=cm`);
  const t = (r?.size_tables || []).find((x: any) => x.type === 'product_measure') || r?.size_tables?.[0];
  if (!t?.measurements?.length) return '';
  const bedenler = BEDENLER.filter(b => t.measurements.some((m: any) => (m.values || []).some((v: any) => v.size === b)));
  const deger = (v: any) => (v?.value ?? (v?.min_value && v?.max_value ? `${v.min_value}–${v.max_value}` : '')) || '–';
  const satirlar = t.measurements.map((m: any) => `<tr><td>${String(m.type_label || '').replace(/^Length$/i, 'Länge').replace(/^Width$/i, 'Breite').replace(/Sleeve length/i, 'Ärmellänge').replace(/Chest/i, 'Brust')}</td>${bedenler.map(b => `<td>${deger((m.values || []).find((v: any) => v.size === b))}</td>`).join('')}</tr>`).join('');
  return `<table><thead><tr><th></th>${bedenler.map(b => `<th>${b}</th>`).join('')}</tr></thead><tbody>${satirlar}</tbody></table>`;
}
