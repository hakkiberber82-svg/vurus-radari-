// POD tasarımı → Trendvo'da T-Shirt / Tasse / Poster (taslak) + Printful eşleştirmesi.
// Hoodie akışı (podMagaza.ts) aynen kalır; burası diğer ürün türleri için sade akış:
// Printful katalog ürünü → mockup → Shopify taslağı → Printful senkronu görünce varyant + baskı dosyası bağlanır.
import { db } from './db';
import { pf } from './printful';

export type PodTip = 'tshirt' | 'tasse' | 'poster';
const bekle = (ms: number) => new Promise(r => setTimeout(r, ms));

type Beden = { esles: RegExp; etiket: string; fiyat: number };
type Profil = {
  ad: string; en: string; env: string; bul: RegExp[]; renkli: boolean; giyim: boolean;
  bedenler: Beden[]; koleksiyon: string; etiket: string;
  aciklama: (slogan: string, yer: 'back' | 'front', renkler: string[], bedenler: string[]) => string;
};

const WIDERRUF = '<p><small>Da dieses Produkt erst nach deiner Bestellung individuell für dich bedruckt wird, beträgt die Lieferzeit ca. 5–8 Werktage. Details zum Widerrufsrecht findest du in unserer Widerrufsbelehrung.</small></p>';

const PROFIL: Record<PodTip, Profil> = {
  tshirt: {
    ad: 'T-Shirt', en: 'T-shirt', env: 'PRINTFUL_TSHIRT_ID', renkli: true, giyim: true,
    bul: [/bella.*canvas.*3001/i, /unisex staple t-?shirt/i, /unisex.*t-?shirt/i],
    bedenler: [
      { esles: /^S$/, etiket: 'S', fiyat: 29.99 }, { esles: /^M$/, etiket: 'M', fiyat: 29.99 }, { esles: /^L$/, etiket: 'L', fiyat: 29.99 },
      { esles: /^XL$/, etiket: 'XL', fiyat: 29.99 }, { esles: /^2XL$/, etiket: '2XL', fiyat: 31.99 }, { esles: /^3XL$/, etiket: '3XL', fiyat: 33.99 },
    ],
    koleksiyon: 'Sprüche-Shirts', etiket: 't-shirt',
    aciklama: (s, yer, renkler, bedenler) => `<p><strong>„${s}"</strong> – für alle, die wissen, wovon hier die Rede ist.</p>
<h3>Produktdetails</h3>
<ul>
<li>${yer === 'back' ? 'Großer Druck auf dem Rücken' : 'Druck auf der Vorderseite'}</li>
<li>Weiches, leichtes Unisex-T-Shirt aus Baumwolle (je nach Farbe mit Polyesteranteil)</li>
<li>Farben: ${renkler.join(', ')} · Größen: ${bedenler.join(', ')}</li>
</ul>
<h3>Passform</h3>
<p>Fällt normal aus. Für einen lockeren Look eine Größe größer wählen.</p>
<h3>Pflege</h3>
<p>Auf links waschen, max. 30 °C, nicht in den Trockner, nicht direkt auf dem Druck bügeln.</p>${WIDERRUF}`,
  },
  tasse: {
    ad: 'Tasse', en: 'ceramic mug', env: 'PRINTFUL_TASSE_ID', renkli: false, giyim: false,
    bul: [/white glossy mug/i, /^mug$/i, /glossy mug/i],
    bedenler: [{ esles: /11\s*oz/i, etiket: '330 ml', fiyat: 19.99 }, { esles: /15\s*oz/i, etiket: '440 ml', fiyat: 22.99 }],
    koleksiyon: 'Tassen', etiket: 'tasse',
    aciklama: (s, _y, _r, bedenler) => `<p><strong>„${s}"</strong> – die Tasse für alle, die wissen, wovon hier die Rede ist. Ein ideales Geschenk.</p>
<h3>Produktdetails</h3>
<ul>
<li>Weiße Keramiktasse mit glänzender Oberfläche</li>
<li>Größen: ${bedenler.join(', ')}</li>
<li>Spülmaschinen- und mikrowellengeeignet</li>
</ul>${WIDERRUF}`,
  },
  poster: {
    ad: 'Poster', en: 'framed-style wall poster', env: 'PRINTFUL_POSTER_ID', renkli: false, giyim: false,
    bul: [/enhanced matte paper poster \(cm\)/i, /matte.*poster.*cm/i, /enhanced matte paper poster/i, /poster/i],
    bedenler: [
      { esles: /21\s*[x×]\s*30|a4/i, etiket: '21 × 30 cm', fiyat: 19.99 },
      { esles: /30\s*[x×]\s*40/i, etiket: '30 × 40 cm', fiyat: 24.99 },
      { esles: /50\s*[x×]\s*70/i, etiket: '50 × 70 cm', fiyat: 34.99 },
      // Zoll-Variante als Ersatz, falls der cm-Katalog fehlt
      { esles: /^12[″"]?\s*[x×]\s*16/i, etiket: '30 × 40 cm', fiyat: 24.99 },
      { esles: /^18[″"]?\s*[x×]\s*24/i, etiket: '45 × 60 cm', fiyat: 29.99 },
    ],
    koleksiyon: 'Poster', etiket: 'poster',
    aciklama: (s, _y, _r, bedenler) => `<p><strong>„${s}"</strong> – als Poster für die Wand. Ein schönes Geschenk.</p>
<h3>Produktdetails</h3>
<ul>
<li>Mattes, kräftiges Premium-Papier</li>
<li>Größen: ${bedenler.join(', ')}</li>
<li>Rahmen nicht im Lieferumfang enthalten</li>
</ul>${WIDERRUF}`,
  },
};

const RENKLER: Record<'koyu' | 'acik', { pf: string; de: string }[]> = {
  koyu: [{ pf: 'Black', de: 'Schwarz' }, { pf: 'Navy', de: 'Navy' }, { pf: 'Dark Grey Heather', de: 'Dunkelgrau meliert' }, { pf: 'Asphalt', de: 'Anthrazit' }],
  acik: [{ pf: 'White', de: 'Weiß' }, { pf: 'Athletic Heather', de: 'Grau meliert' }, { pf: 'Heather Dust', de: 'Sand' }, { pf: 'Soft Cream', de: 'Creme' }],
};

async function katalogId(p: Profil): Promise<number> {
  if (process.env[p.env]) return Number(process.env[p.env]);
  const liste: any[] = await pf('/products').catch(() => []);
  const ad = (x: any) => `${x?.title || ''} ${x?.model || ''}`;
  for (const r of p.bul) { const x = liste.find(y => r.test(ad(y)) || r.test(String(y?.model || ''))); if (x?.id) return x.id; }
  throw new Error(`Printful kataloğunda ${p.ad} bulunamadı (${p.env} ile elle ayarlanabilir).`);
}

export async function podUrunEkle(briefId: number, i: number, tip: PodTip, renkSeti: 'koyu' | 'acik', yer: 'back' | 'front' = 'front'): Promise<{ ok: boolean; mesaj: string; url?: string }> {
  const p = PROFIL[tip];
  const d = db();
  const { data: b } = await d.from('pod_brif').select('*').eq('id', briefId).maybeSingle();
  const f = b?.fikirler?.[i];
  const tasarim: string | undefined = b?.gorseller?.[i];
  if (!f || !tasarim) return { ok: false, mesaj: 'Önce baskı görselini üret.' };
  if (!p.giyim) yer = 'front';
  const uyarilar: string[] = [];

  // 1) Katalog + varyantlar
  const id = await katalogId(p);
  const kat = await pf(`/products/${id}`);
  const tum: any[] = (kat?.variants || []).filter((v: any) => v.in_stock !== false);
  const renkler = p.renkli ? RENKLER[renkSeti].filter(r => tum.some(v => v.color === r.pf)).slice(0, 3) : [];
  if (p.renkli && !renkler.length) throw new Error(`${p.ad}: seçilen renkler Printful'da yok.`);
  const bedenler: (Beden & { pfBoy: string })[] = [];
  for (const bd of p.bedenler) {
    if (bedenler.some(x => x.etiket === bd.etiket)) continue;
    const v = tum.find(v => bd.esles.test(String(v.size || v.name || '')));
    if (v) bedenler.push({ ...bd, pfBoy: String(v.size) });
  }
  if (!bedenler.length) throw new Error(`${p.ad}: uygun boy bulunamadı.`);
  const pfVaryant = (renkPf: string | null, boy: string) => tum.find(v => String(v.size) === boy && (!renkPf || v.color === renkPf));

  // 2) Baskı alanı + mockup
  const yerKey = p.giyim ? yer : 'default';
  const pfiles = await pf(`/mockup-generator/printfiles/${id}`);
  const ilk = pfVaryant(renkler[0]?.pf ?? null, bedenler[0].pfBoy);
  const pl = pfiles?.variant_printfiles?.find((x: any) => x.variant_id === ilk?.id)?.placements || {};
  const yerAd = pl[yerKey] ? yerKey : Object.keys(pl)[0] || yerKey;
  const alan = (pfiles?.printfiles || []).find((x: any) => x.printfile_id === pl[yerAd]) || pfiles?.printfiles?.[0];
  const aw = Number(alan?.width || 1800), ah = Number(alan?.height || 2400);
  const boy = Math.min(aw, ah);
  const konum = { area_width: aw, area_height: ah, width: boy, height: boy, top: Math.round((ah - boy) / 2), left: Math.round((aw - boy) / 2) };
  const ornekler = (p.renkli ? renkler.map(r => pfVaryant(r.pf, bedenler[Math.min(2, bedenler.length - 1)].pfBoy) || tum.find(v => v.color === r.pf)) : [ilk]).filter(Boolean);
  const mockup: { url: string; vids: number[]; ana: boolean }[] = [];
  try {
    let gorev: any = null;
    for (let t = 0; t < 3 && !gorev; t++) {
      try { gorev = await pf(`/mockup-generator/create-task/${id}`, { method: 'POST', body: JSON.stringify({ variant_ids: ornekler.map((v: any) => v.id), format: 'jpg', width: 1600, files: [{ placement: yerAd, image_url: tasarim, position: konum }] }) }); }
      catch (e: any) { if (/429|rate|too many/i.test(String(e?.message))) await bekle(35000); else if (t >= 1) throw e; }
    }
    for (let t = 0; gorev && t < 10; t++) {
      await bekle(t === 0 ? 11000 : 6000);
      const g = await pf(`/mockup-generator/task?task_key=${encodeURIComponent(gorev.task_key)}`);
      if (g?.status === 'completed') {
        const { gorselKaydet } = await import('./ai');
        const liste = (g.mockups || []).flatMap((m: any) => [{ u: m.mockup_url, vids: m.variant_ids || [], ana: true }, ...(m.extra || []).filter((x: any) => x?.url).map((x: any) => ({ u: x.url, vids: m.variant_ids || [], ana: false }))]).filter((x: any) => x.u);
        mockup.push(...await Promise.all(liste.slice(0, 8).map(async (x: any, n: number) => ({ url: await gorselKaydet(x.u, `pod/${briefId}/${tip}-${i}-${n}-${Date.now()}.jpg`).catch(() => x.u), vids: x.vids, ana: x.ana }))));
        break;
      }
      if (g?.status === 'failed') { uyarilar.push('Mockup: ' + (g.error || 'üretilemedi')); break; }
    }
  } catch (e: any) { uyarilar.push('Mockup: ' + String(e?.message || e).slice(0, 120)); }

  // 3) Shopify taslağı
  const slogan = String(f.slogan || '').trim().replace(/\s+\/\s+/g, ' & ');
  const baslik = p.giyim ? `${slogan} ${yer === 'back' ? 'Rückendruck' : 'Frontdruck'} | ${p.ad} Unisex` : `${slogan} | ${p.ad}`;
  const varyantlar = (p.renkli ? renkler : [null]).flatMap(r => bedenler.filter(bd => pfVaryant(r?.pf ?? null, bd.pfBoy)).map(bd => ({ degerler: [...(r ? [r.de] : []), bd.etiket], fiyat: bd.fiyat })));
  const secenekler = [
    ...(p.renkli ? [{ ad: 'Farbe', degerler: renkler.map(r => r.de) }] : []),
    { ad: 'Größe', degerler: bedenler.map(x => x.etiket).filter(e => varyantlar.some(v => v.degerler[v.degerler.length - 1] === e)) },
  ];
  const { taslakOlustur, urunVaryantlari, varyantFiyatlari } = await import('./shopifyAdmin');
  const sonuc = await taslakOlustur({
    baslik, aciklamaHtml: p.aciklama(slogan, yer, renkler.map(r => r.de), secenekler[secenekler.length - 1].degerler),
    fiyat: bedenler[0].fiyat, etiketler: ['pod', p.etiket, 'printful', `brif-${briefId}`], urunTipi: p.ad,
    gorseller: mockup.length ? mockup.sort((a, b) => Number(b.ana) - Number(a.ana)).map(m => m.url).slice(0, 8) : [tasarim],
    kategori: null, koleksiyon: p.koleksiyon, sablon: null, secenekler: { options: secenekler, varyantlar },
  });
  sonuc.uyari.push(...uyarilar);
  const sv = await urunVaryantlari(sonuc.id);
  const bedenBul = (e: string) => bedenler.find(x => x.etiket === e);
  try { await varyantFiyatlari(sonuc.id, sv.map(v => ({ id: v.id, fiyat: bedenBul(v.secenekler['Größe'])?.fiyat ?? bedenler[0].fiyat }))); }
  catch (e: any) { sonuc.uyari.push('Fiyatlar: ' + String(e?.message || e).slice(0, 100)); }
  const eslesme = sv.map(v => {
    const r = p.renkli ? renkler.find(x => x.de === v.secenekler['Farbe']) : null;
    const bd = bedenBul(v.secenekler['Größe']);
    const pv = bd && (!p.renkli || r) ? pfVaryant(r?.pf ?? null, bd.pfBoy) : null;
    return pv ? { shopifyVaryant: v.sayi, pfVaryant: pv.id, dosya: tasarim } : null;
  }).filter(Boolean) as { shopifyVaryant: string; pfVaryant: number; dosya: string }[];

  // Renk varyantına kendi mockup'ı
  if (p.renkli && mockup.length) {
    try {
      const { urunMedyalari, varyantGorselleri } = await import('./shopifyAdmin');
      let medya = await urunMedyalari(sonuc.id);
      for (let t = 0; t < 3 && medya.some(m => !m.hazir); t++) { await bekle(4000); medya = await urunMedyalari(sonuc.id); }
      const dosyaAdi = (u: string) => (u.split('/').pop() || '').split('?')[0].replace(/\.(jpe?g|png)$/i, '');
      const atamalar = sv.map(v => {
        const r = renkler.find(x => x.de === v.secenekler['Farbe']);
        const vid = r ? ornekler.find((x: any) => x.color === r.pf)?.id : undefined;
        const m = mockup.find(x => x.ana && x.vids.includes(vid)) || mockup[0];
        const mid = medya.find(x => dosyaAdi(x.url).startsWith(dosyaAdi(m.url).slice(0, 30)))?.id;
        return mid ? { id: v.id, mediaId: mid } : null;
      }).filter(Boolean) as { id: string; mediaId: string }[];
      await varyantGorselleri(sonuc.id, atamalar);
    } catch (e: any) { sonuc.uyari.push('Varyant görselleri: ' + String(e?.message || e).slice(0, 100)); }
  }

  // Yaşam fotoğrafları (Higgsfield, arka planda)
  try {
    const { hfVar } = await import('./higgsfield');
    const ana = mockup.find(m => m.ana);
    if (hfVar() && ana) {
      const { podSahneKaydet } = await import('./podSahne');
      await podSahneKaydet({ urunId: sonuc.id, baslik, slogan, yer, urunTipi: p.en, anaMockup: ana.url, ikinciMockup: mockup.filter(m => m.ana)[1]?.url || null });
      const base = (process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '')).replace(/\/$/, '');
      try { await fetch(`${base}/api/pod-sahne?secret=${encodeURIComponent(process.env.CRON_SECRET || '')}&id=${encodeURIComponent(sonuc.id)}`, { method: 'POST', signal: AbortSignal.timeout(4000) }); } catch { /* arka planda sürer */ }
      sonuc.uyari.push('📸 Yaşam fotoğrafları 2–3 dk içinde galeriye eklenecek.');
    }
  } catch { /* opsiyonel */ }

  await d.from('ayarlar').upsert({ anahtar: `pf_bekleyen:${sonuc.id}`, deger: JSON.stringify({ tasarim, yer: p.giyim ? yer : 'front', eslesme, briefId, i, adminUrl: sonuc.adminUrl }) }, { onConflict: 'anahtar' });
  await d.from('pod_brif').update({ gorseller: { ...(b.gorseller || {}), [`urun_${tip}_${i}`]: sonuc.adminUrl, [`pid_${tip}_${i}`]: sonuc.id } }).eq('id', briefId);

  const { printfulBagla } = await import('./podMagaza');
  let bagli = 0;
  for (let t = 0; t < 3 && bagli < eslesme.length; t++) { await bekle(10000); bagli = (await printfulBagla(sonuc.id)).bagli; }
  const uyari = sonuc.uyari.length ? ` Not: ${sonuc.uyari.join(' ')}` : '';
  return {
    ok: true, url: sonuc.adminUrl,
    mesaj: (bagli >= eslesme.length
      ? `✅ ${p.ad} taslak olarak eklendi ve Printful'a bağlandı (${eslesme.length} varyant).`
      : `🟡 ${p.ad} taslak eklendi; Printful ${bagli}/${eslesme.length} varyantı gördü. 1–2 dk sonra "Printful bağlantısını tamamla"ya bas.`) + uyari,
  };
}
