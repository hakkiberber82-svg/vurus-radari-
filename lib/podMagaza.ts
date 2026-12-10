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

// Kalıp = Printful katalog ürünü (yetişkin hoodie / çocuk hoodie) ve Shopify'daki beden etiketleri
type Kalip = { ad: 'Erwachsene' | 'Kinder'; id: number; varyantlar: any[]; bedenler: { pf: string; etiket: string; fiyat: number }[]; konum: any; optionGroups: string[] };

async function cocukHoodieId(): Promise<number | null> {
  if (process.env.PRINTFUL_KIDS_HOODIE_ID) return Number(process.env.PRINTFUL_KIDS_HOODIE_ID);
  const liste = await pf('/products').catch(() => []);
  const ad = (p: any) => String(p?.title || p?.model || '');
  const p = (liste || []).find((x: any) => /youth heavy blend hoodie/i.test(ad(x))) || (liste || []).find((x: any) => /(youth|kids).*hoodie/i.test(ad(x)));
  return p?.id ?? null;
}

async function kalipHazirla(ad: Kalip['ad'], id: number, renkler: { pf: string }[], yer: string): Promise<Kalip | null> {
  const kat = await pf(`/products/${id}`);
  if (!/hoodie/i.test(String(kat?.product?.title || kat?.product?.type_name || ''))) return null;
  const COCUK = ['XS', 'S', 'M', 'L', 'XL'];
  const sira = ad === 'Kinder' ? COCUK : BEDENLER;
  const varyantlar = (kat.variants || []).filter((v: any) => renkler.some(r => r.pf === v.color) && sira.includes(v.size) && v.in_stock !== false);
  if (!varyantlar.length) return null;
  const cocukFiyat = Number(process.env.POD_COCUK_FIYAT || 39.99);
  const bedenler = sira.filter(b => varyantlar.some((v: any) => v.size === b)).map(b => ad === 'Kinder'
    ? { pf: b, etiket: `Kinder ${b}`, fiyat: cocukFiyat }
    : { pf: b, etiket: b, fiyat: fiyatBeden(b) });
  const pfiles = await pf(`/mockup-generator/printfiles/${id}`);
  const pfId = pfiles?.variant_printfiles?.find((x: any) => x.variant_id === varyantlar[0]?.id)?.placements?.[yer];
  const alan = (pfiles?.printfiles || []).find((x: any) => x.printfile_id === pfId) || pfiles?.printfiles?.[0];
  const aw = Number(alan?.width || 1800), ah = Number(alan?.height || 2400);
  const boy = Math.min(aw, ah);
  // İnsan üzerinde (model/lifestyle) mockup grupları varsa onları iste
  const optionGroups = ((pfiles?.option_groups || []) as string[]).filter(g => /men|women|couple|lifestyle|kid|youth|model|person|wear/i.test(g));
  return { ad, id, varyantlar, bedenler, optionGroups, konum: { area_width: aw, area_height: ah, width: boy, height: boy, top: 0, left: Math.round((aw - boy) / 2) } };
}

export async function podMagazayaEkle(briefId: number, i: number, renkSeti: 'koyu' | 'acik', yer: 'back' | 'front' = 'back', cocuk = true): Promise<{ ok: boolean; mesaj: string; url?: string }> {
  const d = db();
  const { data: b } = await d.from('pod_brif').select('*').eq('id', briefId).maybeSingle();
  const f = b?.fikirler?.[i];
  const tasarim: string | undefined = b?.gorseller?.[i];
  // Partnerlook: iki ayrı motif → "Motiv" seçeneği, her varyant kendi baskı dosyasıyla
  const tasarim2: string | undefined = b?.gorseller?.[`b_${i}`];
  const motivler: string[] = tasarim2 && Array.isArray(b?.gorseller?.[`motiv_${i}`]) ? b.gorseller[`motiv_${i}`] : [];
  const dosya = (m?: string) => (motivler.length && m === motivler[1] ? tasarim2! : tasarim!);
  if (!f || !tasarim) return { ok: false, mesaj: 'Önce baskı görselini üret.' };
  const uyarilar: string[] = [];

  // 1) Kalıplar: yetişkin hoodie (+ çocuk hoodie, Papa & Kind için)
  const renkAday = RENK_SETLERI[renkSeti];
  const yetiskin = await kalipHazirla('Erwachsene', HOODIE_ID, renkAday, yer);
  if (!yetiskin) throw new Error(`Printful ürünü ${HOODIE_ID} hoodie değil ya da seçilen renkler yok.`);
  let kidsKalip: Kalip | null = null;
  if (cocuk) {
    try { const kid = await cocukHoodieId(); if (kid) kidsKalip = await kalipHazirla('Kinder', kid, renkAday, yer); } catch { /* opsiyonel */ }
    if (!kidsKalip) uyarilar.push('Çocuk hoodie Printful kataloğunda bulunamadı; sadece yetişkin bedenleri eklendi.');
  }
  const kaliplar = [yetiskin, ...(kidsKalip ? [kidsKalip] : [])];
  const renkler = renkAday.filter(r => yetiskin.varyantlar.some((v: any) => v.color === r.pf));
  const pfVaryant = (k: Kalip, renkPf: string, beden: string) => k.varyantlar.find((v: any) => v.color === renkPf && v.size === beden);

  // 2) Mockup'lar (mümkünse insan üzerinde); süreli linkler kendi depomuza kaydedilir
  type Mockup = { url: string; vids: number[]; kalip: string; motiv: number; ana?: boolean };
  const mockupUret = async (k: Kalip, url: string, varyantlar: any[], etiket: string, motiv: number): Promise<Mockup[]> => {
    const govde = (gruplu: boolean) => JSON.stringify({
      variant_ids: varyantlar.map((v: any) => v.id), format: 'jpg', width: 1600,
      ...(gruplu && k.optionGroups.length ? { option_groups: k.optionGroups } : {}),
      files: [{ placement: yer, image_url: url, position: k.konum }],
    });
    let gorev: any = null;
    for (let t = 0; t < 3 && !gorev; t++) {
      try { gorev = await pf(`/mockup-generator/create-task/${k.id}`, { method: 'POST', body: govde(t < 2) }); }
      catch (e: any) { if (/429|rate|too many/i.test(String(e?.message))) await bekle(35000); else if (t >= 1) throw e; }
    }
    if (!gorev) return [];
    for (let t = 0; t < 10; t++) {
      await bekle(t === 0 ? 11000 : 6000);
      const g = await pf(`/mockup-generator/task?task_key=${encodeURIComponent(gorev.task_key)}`);
      if (g?.status === 'completed') {
        const { gorselKaydet } = await import('./ai');
        // Ana mockup + ek açılar/insan üzerinde görseller (extra)
        const liste = (g.mockups || []).flatMap((m: any) => [
          ...(m.extra || []).filter((x: any) => x?.url && /men|women|couple|lifestyle|kid|youth|model|person|wear/i.test(`${x.title} ${x.option_group} ${x.option}`)).map((x: any) => ({ u: x.url, vids: m.variant_ids || [] })),
          { u: m.mockup_url, vids: m.variant_ids || [], ana: true },
        ]).filter((x: any) => x.u);
        return Promise.all(liste.slice(0, 5).map(async (x: any, n: number) => ({
          url: await gorselKaydet(x.u, `pod/${briefId}/mockup-${i}-${etiket}-${n}-${Date.now()}.jpg`).catch(() => x.u), vids: x.vids, kalip: k.ad, motiv, ana: !!x.ana,
        })));
      }
      if (g?.status === 'failed') { uyarilar.push('Mockup: ' + (g.error || 'üretilemedi')); return []; }
    }
    return [];
  };
  const ornek = (k: Kalip) => renkler.map(r => pfVaryant(k, r.pf, k.ad === 'Kinder' ? 'M' : 'L') || k.varyantlar.find((v: any) => v.color === r.pf)).filter(Boolean);
  const mockA = await mockupUret(yetiskin, tasarim, ornek(yetiskin), 'a', 0);
  const mockB = tasarim2 ? await mockupUret(yetiskin, tasarim2, ornek(yetiskin).slice(0, 1), 'b', 1).catch((): Mockup[] => []) : [];
  // Çocuk mockup'ı: partnerlook'ta ikinci motif (Papa = 1. motif, Kind = 2. motif)
  const mockK = kidsKalip ? await mockupUret(kidsKalip, tasarim2 || tasarim, ornek(kidsKalip).slice(0, 1), 'k', tasarim2 ? 1 : 0).catch((): Mockup[] => []) : [];
  // Yaşam tarzı arka planı: her motifin ilk düz mockup'ı (yetişkin) bir sahneye yerleştirilir; baskı piksel piksel korunur
  const sahneler = ['a cozy rustic workshop wall with wooden shelves and tools, warm evening light', 'a bright Scandinavian living room with a wooden hanger rack and plants'];
  const arkaPlanli: Mockup[] = [];
  try {
    if ((await import('./higgsfield')).hfVar()) throw new Error('higgsfield');
    const { podArkaPlan } = await import('./podArka');
    const { yukle } = await import('./ai');
    const adaylar = [mockA.find(m => m.ana), mockB.find(m => m.ana)].filter(Boolean) as Mockup[];
    const sonuc = await Promise.all(adaylar.map((m, n) => podArkaPlan(m.url, sahneler[n % sahneler.length], yukle, `pod/${briefId}/sahne-${i}-${n}-${Date.now()}.jpg`).catch(() => null)));
    sonuc.forEach((u, n) => { if (u) arkaPlanli.push({ ...adaylar[n], url: u, ana: false }); });
  } catch { /* arka plan opsiyonel */ }
  if (arkaPlanli.length) mockA.unshift(...arkaPlanli.filter(m => m.motiv === 0));
  if (arkaPlanli.some(m => m.motiv === 1)) mockB.unshift(...arkaPlanli.filter(m => m.motiv === 1));
  const tumMockup = [...mockA.slice(0, 2), ...mockB.slice(0, 2), ...mockK.slice(0, 2), ...mockA.slice(2), ...mockB.slice(2), ...mockK.slice(2)].slice(0, 10);

  // 3) Shopify ürünü
  const slogan = String(f.slogan || '').trim().replace(/\s+\/\s+/g, ' & ');
  const baslik = `${slogan} ${yer === 'back' ? 'Rückendruck' : 'Frontdruck'} | Hoodie${kidsKalip ? ' Erwachsene & Kinder' : ' Unisex'}`;
  const tablo = await bedenTablosu(yetiskin).catch(() => '');
  const tabloK = kidsKalip ? await bedenTablosu(kidsKalip).catch(() => '') : '';
  const aciklama = `<p><strong>„${slogan}"</strong> – für alle, die wissen, wovon hier die Rede ist.${motivler.length ? ` Als Partnerlook: „${motivler[0]}" und „${motivler[1]}" einzeln wählbar${kidsKalip ? ' – auch in Kindergrößen, perfekt für Papa & Kind' : ''}.` : kidsKalip ? ' Auch in Kindergrößen erhältlich.' : ''}</p>
<h3>Produktdetails</h3>
<ul>
<li>${yer === 'back' ? 'Großer Druck auf dem Rücken' : 'Druck auf der Vorderseite'}</li>
<li>Material: 50 % Baumwolle, 50 % Polyester</li>
<li>Mittelschwerer, weicher Stoff mit Kapuze und Kängurutasche</li>
<li>Erwachsene: Unisex S–3XL${kidsKalip ? ` · Kinder: ${kidsKalip.bedenler.map(x => x.pf).join(', ')}` : ''}</li>
</ul>
<h3>Passform</h3>
<p>Fällt normal aus. Nimm deine übliche Größe – für einen lockeren Oversize-Look eine Größe größer.</p>
${tablo ? `<details><summary><strong>Größentabelle Erwachsene (cm)</strong></summary>${tablo}</details>` : ''}
${tabloK ? `<details><summary><strong>Größentabelle Kinder (cm)</strong></summary>${tabloK}</details>` : ''}
${tablo || tabloK ? '<p><small>Maße am flach liegenden Hoodie gemessen, Abweichungen von ±2 cm möglich.</small></p>' : ''}
<h3>Lieferung</h3>
<p>Dein Hoodie wird nach deiner Bestellung individuell für dich bedruckt. Lieferzeit ca. 5–8 Werktage.</p>
<h3>Pflege</h3>
<p>Auf links waschen, max. 30 °C, nicht in den Trockner, nicht direkt auf dem Druck bügeln.</p>
<p><small>Du hast ein 14-tägiges Widerrufsrecht – Details findest du in unserer Widerrufsbelehrung.</small></p>`;
  const { taslakOlustur, urunVaryantlari } = await import('./shopifyAdmin');
  const bedenSirasi = kaliplar.flatMap(k => k.bedenler);
  const kombinasyon = (r: { pf: string; de: string }) => bedenSirasi.filter(bd => {
    const k = kaliplar.find(x => x.bedenler.includes(bd))!;
    return !!pfVaryant(k, r.pf, bd.pf);
  }).map(bd => ({ r, bd }));
  const varyantlar = (motivler.length ? motivler : [null]).flatMap(m => renkler.flatMap(r => kombinasyon(r).map(({ bd }) => ({ degerler: [...(m ? [m] : []), r.de, bd.etiket], fiyat: bd.fiyat }))));
  const secenekler = [
    ...(motivler.length ? [{ ad: 'Motiv', degerler: motivler }] : []),
    { ad: 'Farbe', degerler: renkler.map(r => r.de) },
    { ad: 'Größe', degerler: bedenSirasi.map(x => x.etiket).filter(e => varyantlar.some(v => v.degerler[v.degerler.length - 1] === e)) },
  ];
  const sonuc = await taslakOlustur({
    baslik, aciklamaHtml: aciklama, fiyat: FIYAT, etiketler: ['pod', 'hoodie', 'printful', `brif-${briefId}`, ...(kidsKalip ? ['kinder', 'partnerlook'] : [])], urunTipi: 'Hoodie',
    gorseller: tumMockup.length ? tumMockup.map(m => m.url) : [tasarim, ...(tasarim2 ? [tasarim2] : [])],
    kategori: 'gid://shopify/TaxonomyCategory/aa-1-13-13', koleksiyon: motivler.length || kidsKalip ? 'Partnerlook' : 'Sprüche-Hoodies', sablon: null,
    secenekler: { options: secenekler, varyantlar },
  });
  sonuc.uyari.push(...uyarilar);
  const sv = await urunVaryantlari(sonuc.id);
  const kalipBul = (etiket: string) => { for (const k of kaliplar) { const bd = k.bedenler.find(x => x.etiket === etiket); if (bd) return { k, bd }; } return null; };
  // Fiyatlar: beden bazında kesin fiyat (çocuk bedenleri daha ucuz)
  try {
    const { varyantFiyatlari } = await import('./shopifyAdmin');
    await varyantFiyatlari(sonuc.id, sv.map(v => ({ id: v.id, fiyat: kalipBul(v.secenekler['Größe'])?.bd.fiyat ?? FIYAT })));
  } catch (e: any) { sonuc.uyari.push('Fiyatlar: ' + String(e?.message || e).slice(0, 100)); }
  const eslesme: Eslesme[] = sv.map(v => {
    const renk = renkler.find(r => r.de === v.secenekler['Farbe']);
    const kb = kalipBul(v.secenekler['Größe']);
    const pv = kb && renk ? pfVaryant(kb.k, renk.pf, kb.bd.pf) : null;
    return pv ? { shopifyVaryant: v.sayi, pfVaryant: pv.id, dosya: dosya(v.secenekler['Motiv']) } : null;
  }).filter(Boolean) as Eslesme[];

  // Varyant görseli: motif + kalıp + renk eşleşmesi
  try {
    const { urunMedyalari, varyantGorselleri } = await import('./shopifyAdmin');
    let medya = await urunMedyalari(sonuc.id);
    for (let t = 0; t < 3 && medya.some(m => !m.hazir); t++) { await bekle(4000); medya = await urunMedyalari(sonuc.id); }
    const dosyaAdi = (u: string) => (u.split('/').pop() || '').split('?')[0].replace(/\.(jpe?g|png)$/i, '');
    const medyaId = (url?: string) => url ? medya.find(m => dosyaAdi(m.url).startsWith(dosyaAdi(url).slice(0, 30)))?.id : undefined;
    const atamalar = sv.map(v => {
      const renk = renkler.find(r => r.de === v.secenekler['Farbe']);
      const kb = kalipBul(v.secenekler['Größe']);
      const motiv = motivler.length && v.secenekler['Motiv'] === motivler[1] ? 1 : 0;
      const vid = kb && renk ? ornek(kb.k).find((x: any) => x.color === renk.pf)?.id : undefined;
      const aday = tumMockup.filter(m => m.kalip === kb?.k.ad && m.motiv === motiv);
      const yedek = tumMockup.filter(m => m.motiv === motiv);
      const m = aday.find(x => x.vids.includes(vid)) || aday[0] || yedek.find(x => x.vids.includes(vid)) || yedek[0];
      const id = medyaId(m?.url);
      return id ? { id: v.id, mediaId: id } : null;
    }).filter(Boolean) as { id: string; mediaId: string }[];
    const h = await varyantGorselleri(sonuc.id, atamalar);
    if (h.length) sonuc.uyari.push('Varyant görselleri: ' + h[0]);
  } catch (e: any) { sonuc.uyari.push('Varyant görselleri atanamadı: ' + String(e?.message || e).slice(0, 120)); }
  // Mankenli yaşam fotoğrafları (Higgsfield) ayrı arka plan çağrısında üretilir
  try {
    const { hfVar } = await import('./higgsfield');
    const ana = mockA.find(m => m.ana) || mockA[0];
    if (hfVar() && ana) {
      const { podSahneKaydet } = await import('./podSahne');
      await podSahneKaydet({ urunId: sonuc.id, baslik, slogan, yer, urunTipi: 'Hoodie', anaMockup: ana.url, ikinciMockup: (mockB.find(m => m.ana) || mockB[0])?.url || null, cocukMockup: mockK[0]?.url || null, partner: !!(motivler.length || kidsKalip) });
      const base = (process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '')).replace(/\/$/, '');
      try { await fetch(`${base}/api/pod-sahne?secret=${encodeURIComponent(process.env.CRON_SECRET || '')}&id=${encodeURIComponent(sonuc.id)}`, { method: 'POST', signal: AbortSignal.timeout(4000) }); } catch { /* arka planda sürer */ }
      sonuc.uyari.push('📸 Mankenli fotoğraflar 2–3 dk içinde galeriye eklenecek.');
    }
  } catch { /* opsiyonel */ }
  await d.from('ayarlar').upsert({ anahtar: `pf_bekleyen:${sonuc.id}`, deger: JSON.stringify({ tasarim, yer, eslesme, briefId, i, adminUrl: sonuc.adminUrl }) }, { onConflict: 'anahtar' });
  await d.from('pod_brif').update({ gorseller: { ...(b.gorseller || {}), [`urun_${i}`]: sonuc.adminUrl, [`pid_${i}`]: sonuc.id } }).eq('id', briefId);

  // 4) Printful senkronu ürünü görünce bağla (olmazsa "tamamla" düğmesi tekrar dener)
  let bagli = 0;
  for (let t = 0; t < 3 && bagli < eslesme.length; t++) {
    await bekle(10000);
    bagli = (await printfulBagla(sonuc.id)).bagli;
  }
  const insan = tumMockup.length > kaliplar.length + motivler.length;
  const uyari = sonuc.uyari.length ? ` Not: ${sonuc.uyari.join(' ')}` : '';
  return {
    ok: true, url: sonuc.adminUrl,
    mesaj: (bagli >= eslesme.length
      ? `✅ Hoodie taslak olarak eklendi ve Printful'a bağlandı (${eslesme.length} varyant${kidsKalip ? ', çocuk bedenleri dahil' : ''}).`
      : `🟡 Hoodie taslak eklendi; Printful ${bagli}/${eslesme.length} varyantı gördü. 1–2 dk sonra "Printful bağlantısını tamamla"ya bas.`)
      + (insan ? '' : ' (Bu hoodie için Printful insan üzerinde mockup vermedi; düz mockup kullanıldı.)') + uyari,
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
async function bedenTablosu(k: Kalip): Promise<string> {
  const BEDENLER = k.bedenler.map(x => x.pf);
  const r = await pf(`/products/${k.id}/sizes?unit=cm`);
  const t = (r?.size_tables || []).find((x: any) => x.type === 'product_measure') || r?.size_tables?.[0];
  if (!t?.measurements?.length) return '';
  const bedenler = BEDENLER.filter(b => t.measurements.some((m: any) => (m.values || []).some((v: any) => v.size === b)));
  const deger = (v: any) => (v?.value ?? (v?.min_value && v?.max_value ? `${v.min_value}–${v.max_value}` : '')) || '–';
  const satirlar = t.measurements.map((m: any) => `<tr><td>${String(m.type_label || '').replace(/^Length$/i, 'Länge').replace(/^Width$/i, 'Breite').replace(/Sleeve length/i, 'Ärmellänge').replace(/Chest/i, 'Brust')}</td>${bedenler.map(b => `<td>${deger((m.values || []).find((v: any) => v.size === b))}</td>`).join('')}</tr>`).join('');
  return `<table><thead><tr><th></th>${bedenler.map(b => `<th>${b}</th>`).join('')}</tr></thead><tbody>${satirlar}</tbody></table>`;
}
