// 🚦 Yayın kapısı: ürün ancak bu kontrollerden geçerse mağazada yayına girer, geçemezse taslakta kalır.
// Kontroller: tedarikçi onayı, fiyat ≥ maliyet × 2,2, kalite (yabancı yazılı/yanlış görsel, eksik sayfa),
// CJ bağlantısı, Online Store + Facebook/Instagram kanalında yayın.
import { db } from './db';

export const KAPI_CARPAN = 2.2;

export type KapiSonuc = { ok: boolean; maddeler: { ad: string; ok: boolean; not?: string }[]; tarih: string };

// Tedarikçi başlığındaki "Versand DE ~10,60 €" bilgisinden kargo; yoksa kaynağa göre tahmin
export function kargoTahmin(t: { baslik?: string | null; kaynak?: string | null } | null | undefined, elle?: number | null): number {
  if (elle != null && !isNaN(Number(elle)) && Number(elle) > 0) return Number(elle);
  const m = String(t?.baslik || '').match(/Versand DE ~\s*([\d.,]+)\s*€/);
  if (m) { const v = Number(m[1].replace(',', '.')); if (v > 0) return v; }
  return String(t?.kaynak || '') === 'cj-DE' ? 4.5 : 9;
}

export async function maliyetHesapla(anahtar: string): Promise<{ alis: number | null; kargo: number; maliyet: number | null; tedarik: any }> {
  const d = db();
  const [{ data: u }, { data: ted }] = await Promise.all([
    d.from('urunler').select('alis,kargo').eq('anahtar', anahtar).maybeSingle(),
    d.from('tedarikci').select('baslik,kaynak,fiyat_eur,link,gorsel').eq('urun_anahtari', anahtar).order('sira').limit(1),
  ]);
  const t = ted?.[0] || null;
  const alis = u?.alis != null ? Number(u.alis) : t?.fiyat_eur != null ? Number(t.fiyat_eur) : null;
  const kargo = kargoTahmin(t, u?.kargo != null ? Number(u.kargo) : null);
  return { alis, kargo, maliyet: alis != null ? Math.round((alis + kargo) * 100) / 100 : null, tedarik: t };
}

export const tedarikOnayli = (t: any) => !!t && /elle seçildi/.test(String(t.baslik || ''));

async function kanallar(): Promise<{ online?: string; fb?: string }> {
  const { gql } = await import('./shopifyAdmin');
  const p: any = await gql(`{ publications(first: 20) { nodes { id catalog { title } } } }`, {});
  const n = p.publications.nodes as any[];
  return {
    online: process.env.SHOPIFY_ONLINE_PUB || n.find(x => /online[\s-]?(store|shop)|onlineshop/i.test(String(x.catalog?.title || '')))?.id,
    fb: n.find(x => /facebook|instagram/i.test(String(x.catalog?.title || '')))?.id,
  };
}

// Kapıyı çalıştır. yayinla=true ise ve her şey tamamsa ürünü ACTIVE yapıp kanallarda yayınlar; değilse DRAFT'ta tutar.
export async function yayinKapisi(anahtar: string, opts: { yayinla?: boolean } = {}): Promise<KapiSonuc> {
  const d = db();
  const { gql } = await import('./shopifyAdmin');
  const { data: t } = await d.from('ai_taslak').select('shopify_id,durum').eq('anahtar', anahtar).maybeSingle();
  const maddeler: KapiSonuc['maddeler'] = [];
  const id = t?.shopify_id as string | undefined;
  if (!id) return { ok: false, maddeler: [{ ad: 'Shopify ürünü', ok: false, not: 'Ürün henüz Shopify\'a eklenmedi' }], tarih: new Date().toISOString() };
  const yayinIstegi = opts.yayinla ?? ['kontrolde', 'yayinda'].includes(String(t?.durum || ''));

  // 1) Tedarikçi onayı
  const mal = await maliyetHesapla(anahtar);
  maddeler.push({ ad: 'Tedarikçi onaylı', ok: tedarikOnayli(mal.tedarik), not: tedarikOnayli(mal.tedarik) ? undefined : 'Ürün sayfasında ⭐ tedarikçinin fotoğrafına bak, doğruysa "Doğru, onayla"ya bas' });

  // 2) Fiyat ≥ maliyet × 2,2
  const p: any = await gql(`query($id: ID!) { product(id: $id) { status variants(first: 100) { nodes { price } } } }`, { id });
  const fiyatlar = (p?.product?.variants?.nodes || []).map((v: any) => Number(v.price)).filter((x: number) => x > 0);
  const enDusuk = fiyatlar.length ? Math.min(...fiyatlar) : 0;
  const alt = mal.maliyet != null ? Math.round(mal.maliyet * KAPI_CARPAN * 100) / 100 : null;
  maddeler.push({ ad: `Fiyat ≥ maliyet × ${String(KAPI_CARPAN).replace('.', ',')}`, ok: alt == null ? false : enDusuk >= alt,
    not: alt == null ? 'Alış fiyatı bilinmiyor (kâr kutusuna gir)' : enDusuk >= alt ? `${enDusuk.toFixed(2)} € ≥ ${alt.toFixed(2)} € (alış ${mal.alis?.toFixed(2)} + kargo ${mal.kargo.toFixed(2)})` : `${enDusuk.toFixed(2)} € çok düşük; en az ${alt.toFixed(2)} € olmalı (alış ${mal.alis?.toFixed(2)} + kargo ${mal.kargo.toFixed(2)})` });

  // 3) Kalite: yabancı yazılı / yanlış ürün görseli, eksik sayfa
  const { data: k } = await d.from('ayarlar').select('deger').eq('anahtar', `kalite:${id}`).maybeSingle();
  const kal = k?.deger ? JSON.parse(String(k.deger)) : null;
  const kalOk = !!kal && kal.durum !== 'kritik' && !(kal.sorunlar || []).some((s: string) => /Hatalı görsel|yabancı|eksik bölüm/i.test(s));
  maddeler.push({ ad: 'Görseller Almanca ve doğru ürün, sayfa tam', ok: kalOk, not: !kal ? 'Kalite kontrolü henüz çalışmadı' : kalOk ? undefined : (kal.sorunlar || []).join(' · ').slice(0, 300) });

  // 4) CJ bağlantısı (tedarikçi CJ ise)
  if (String(mal.tedarik?.kaynak || '').startsWith('cj')) {
    const { data: c } = await d.from('ayarlar').select('deger').eq('anahtar', `cjbag:${id}`).maybeSingle();
    const cOk = /^🔗/.test(String(c?.deger || ''));
    maddeler.push({ ad: 'CJ\'ye bağlı (ucuz kargo)', ok: cOk, not: cOk ? String(c?.deger) : String(c?.deger || 'CJ bağlantısı yapılmadı – "Mağazadaki ürünü CJ\'ye bağla"ya bas') });
  }

  const hazir = maddeler.every(m => m.ok);
  // 5) Yayın: hepsi tamamsa ve yayın isteniyorsa ACTIVE + Online Store + Facebook/Instagram; değilse taslak
  if (hazir && yayinIstegi) {
    try {
      const kn = await kanallar();
      await gql(`mutation($p: ProductUpdateInput!) { productUpdate(product: $p) { userErrors { message } } }`, { p: { id, status: 'ACTIVE' } });
      const input = [kn.online, kn.fb].filter(Boolean).map(x => ({ publicationId: x }));
      const pr: any = input.length ? await gql(`mutation($id: ID!, $input: [PublicationInput!]!) { publishablePublish(id: $id, input: $input) { userErrors { message } } }`, { id, input }) : null;
      const pHata = (pr?.publishablePublish?.userErrors || []).map((x: any) => x.message).join('; ');
      // Doğrulama: onlineStoreUrl doluysa ürün online mağazada görünür (publishedOnPublication başka kanallarda yanlış false dönüyordu)
      const v: any = await gql(`query($id: ID!) { product(id: $id) { onlineStoreUrl } }`, { id });
      const yayinda = !!v?.product?.onlineStoreUrl;
      maddeler.push({ ad: 'Online Store + Facebook/Instagram\'da yayında', ok: yayinda, not: yayinda ? (pHata ? `Uyarı: ${pHata}` : undefined) : `Online mağazada yayınlanamadı${pHata ? `: ${pHata}` : ' (kanal yetkisi?)'}` });
      await d.from('ai_taslak').update({ durum: yayinda ? 'yayinda' : 'kontrolde' }).eq('anahtar', anahtar);
    } catch (e: any) { maddeler.push({ ad: 'Yayın', ok: false, not: String(e?.message || e).slice(0, 200) }); }
  } else if (yayinIstegi && p?.product?.status === 'ACTIVE') {
    // Kontrolden geçmeyen ürün müşteriye görünmesin
    await gql(`mutation($p: ProductUpdateInput!) { productUpdate(product: $p) { userErrors { message } } }`, { p: { id, status: 'DRAFT' } }).catch(() => null);
    await d.from('ai_taslak').update({ durum: 'kontrolde' }).eq('anahtar', anahtar);
  }
  const sonuc: KapiSonuc = { ok: maddeler.every(m => m.ok), maddeler, tarih: new Date().toISOString() };
  await d.from('ayarlar').upsert({ anahtar: `kapi:${anahtar}`, deger: JSON.stringify(sonuc) }, { onConflict: 'anahtar' });
  const ozet = sonuc.ok ? '✅ Kontrol listesi tamam: ürün mağazada yayında.' : `🚦 Ürün taslakta bekliyor. Eksik: ${maddeler.filter(m => !m.ok).map(m => m.ad).join(', ')}.`;
  await d.from('urunler').update({ son_islem: ozet }).eq('anahtar', anahtar);
  return sonuc;
}

export async function kapiOku(anahtar: string): Promise<KapiSonuc | null> {
  const { data } = await db().from('ayarlar').select('deger').eq('anahtar', `kapi:${anahtar}`).maybeSingle();
  try { return data?.deger ? JSON.parse(String(data.deger)) : null; } catch { return null; }
}

// Shopify ürün id'sinden anahtar
export async function anahtarBul(shopifyId: string): Promise<string | null> {
  const { data } = await db().from('ai_taslak').select('anahtar').eq('shopify_id', shopifyId).maybeSingle();
  return data?.anahtar || null;
}
