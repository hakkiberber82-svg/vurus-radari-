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

type Eslesme = { shopifyVaryant: string; pfVaryant: number };

export async function podMagazayaEkle(briefId: number, i: number, renkSeti: 'koyu' | 'acik'): Promise<{ ok: boolean; mesaj: string; url?: string }> {
  const d = db();
  const { data: b } = await d.from('pod_brif').select('*').eq('id', briefId).maybeSingle();
  const f = b?.fikirler?.[i];
  const tasarim: string | undefined = b?.gorseller?.[i];
  if (!f || !tasarim) return { ok: false, mesaj: 'Önce baskı görselini üret.' };

  // 1) Katalog: hoodie varyantları (renk × beden)
  const kat = await pf(`/products/${HOODIE_ID}`);
  if (!/hoodie/i.test(String(kat?.product?.title || kat?.product?.type_name || ''))) throw new Error(`Printful ürünü ${HOODIE_ID} hoodie değil (${kat?.product?.title}).`);
  const renkler = RENK_SETLERI[renkSeti].filter(r => (kat.variants || []).some((v: any) => v.color === r.pf));
  if (!renkler.length) throw new Error('Seçilen renkler Printful kataloğunda yok.');
  const pfVaryantlar = (kat.variants || []).filter((v: any) => renkler.some(r => r.pf === v.color) && BEDENLER.includes(v.size) && v.in_stock !== false);

  // 2) Göğüs baskısı: kare tasarımı baskı alanının genişliğine sığdır, üste hizala
  const pfiles = await pf(`/mockup-generator/printfiles/${HOODIE_ID}`);
  const pfId = pfiles?.variant_printfiles?.find((x: any) => x.variant_id === pfVaryantlar[0]?.id)?.placements?.front;
  const alan = (pfiles?.printfiles || []).find((x: any) => x.printfile_id === pfId) || pfiles?.printfiles?.[0];
  const aw = Number(alan?.width || 1800), ah = Number(alan?.height || 2400);
  const boy = Math.min(aw, ah);
  const konum = { area_width: aw, area_height: ah, width: boy, height: boy, top: 0, left: Math.round((aw - boy) / 2) };

  // 3) Mockup: her renk için bir görsel (beden M), süreli linkleri kendi depomuza kaydet
  const ornek = renkler.map(r => pfVaryantlar.find((v: any) => v.color === r.pf && v.size === 'M') || pfVaryantlar.find((v: any) => v.color === r.pf)).filter(Boolean);
  const gorevSonuc = await pf(`/mockup-generator/create-task/${HOODIE_ID}`, { method: 'POST', body: JSON.stringify({
    variant_ids: ornek.map((v: any) => v.id), format: 'jpg', width: 1600,
    files: [{ placement: 'front', image_url: tasarim, position: konum }],
  }) });
  let mockuplar: string[] = [];
  for (let t = 0; t < 8; t++) {
    await bekle(t === 0 ? 11000 : 6000);
    const g = await pf(`/mockup-generator/task?task_key=${encodeURIComponent(gorevSonuc.task_key)}`);
    if (g?.status === 'completed') {
      const { gorselKaydet } = await import('./ai');
      const linkler = (g.mockups || []).map((m: any) => m.mockup_url || m.extra?.[0]?.url).filter(Boolean) as string[];
      mockuplar = await Promise.all(linkler.slice(0, 4).map((u, k) => gorselKaydet(u, `pod/${briefId}/mockup-${i}-${k}-${Date.now()}.jpg`).catch(() => u)));
      break;
    }
    if (g?.status === 'failed') throw new Error('Mockup üretilemedi: ' + (g.error || ''));
  }

  // 4) Shopify taslağı
  const slogan = String(f.slogan || '').trim();
  const baslik = `„${slogan}" Hoodie`;
  const aciklama = `<p><strong>„${slogan}"</strong>${f.ceviri ? '' : ''}</p>
<p>${String(f.konsept || '').length ? 'Für alle, die wissen, wovon hier die Rede ist.' : ''} Kuscheliger Unisex-Hoodie mit Kängurutasche und Kapuze – das perfekte Geschenk für Kollegen, Azubis und Meister.</p>
<ul>
<li>Material: 50 % Baumwolle, 50 % Polyester</li>
<li>Mittelschwerer Stoff, angenehm weich</li>
<li>Unisex-Passform, Größen S–3XL (Größentabelle beachten)</li>
<li>Wird nach deiner Bestellung für dich bedruckt – Lieferzeit ca. 5–8 Werktage</li>
<li>Pflege: auf links waschen, max. 30 °C, nicht in den Trockner</li>
</ul>`;
  const { taslakOlustur, urunVaryantlari } = await import('./shopifyAdmin');
  const varyantlar = renkler.flatMap(r => BEDENLER.filter(bd => pfVaryantlar.some((v: any) => v.color === r.pf && v.size === bd)).map(bd => ({ degerler: [r.de, bd], fiyat: fiyatBeden(bd) })));
  const sonuc = await taslakOlustur({
    baslik, aciklamaHtml: aciklama, fiyat: FIYAT, etiketler: ['pod', 'hoodie', 'printful', `brif-${briefId}`], urunTipi: 'Hoodie',
    gorseller: [...mockuplar, tasarim], koleksiyon: 'Sprüche-Hoodies', sablon: null,
    secenekler: { options: [{ ad: 'Farbe', degerler: renkler.map(r => r.de) }, { ad: 'Größe', degerler: BEDENLER.filter(bd => varyantlar.some(v => v.degerler[1] === bd)) }], varyantlar },
  });
  // taslakOlustur fiyatı ilk varyanta göre oranlar; beden farkını doğrudan uygula
  const sv = await urunVaryantlari(sonuc.id);
  const eslesme: Eslesme[] = sv.map(v => {
    const renk = renkler.find(r => r.de === v.secenekler['Farbe']);
    const pv = pfVaryantlar.find((x: any) => x.color === renk?.pf && x.size === v.secenekler['Größe']);
    return pv ? { shopifyVaryant: v.sayi, pfVaryant: pv.id } : null;
  }).filter(Boolean) as Eslesme[];
  await d.from('ayarlar').upsert({ anahtar: `pf_bekleyen:${sonuc.id}`, deger: JSON.stringify({ tasarim, eslesme, briefId, i, adminUrl: sonuc.adminUrl }) }, { onConflict: 'anahtar' });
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
  const k = JSON.parse(data.deger) as { tasarim: string; eslesme: (Eslesme & { tamam?: boolean })[] };
  let bagli = 0;
  for (const e of k.eslesme) {
    if (e.tamam) { bagli++; continue; }
    try {
      await pf(`/sync/variant/@${e.shopifyVaryant}`, { method: 'PUT', body: JSON.stringify({ variant_id: e.pfVaryant, files: [{ type: 'default', url: k.tasarim }] }) });
      e.tamam = true; bagli++;
    } catch { /* senkron henüz ürünü görmedi */ }
  }
  await d.from('ayarlar').update({ deger: JSON.stringify(k) }).eq('anahtar', `pf_bekleyen:${urunId}`);
  return { bagli, toplam: k.eslesme.length };
}
