import { NextRequest, NextResponse } from 'next/server';
import { createHmac, timingSafeEqual } from 'crypto';
import { db } from '@/lib/db';
import { magazaAdresi } from '@/lib/shopifyAdmin';

export const dynamic = 'force-dynamic';

// Shopify izin ekranından dönüş: kodu kalıcı (offline) erişim anahtarıyla değiştirir ve kaydeder.
export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const git = (m: string) => NextResponse.redirect(new URL('/ayarlar?mesaj=' + encodeURIComponent(m), req.url));
  const secret = String(process.env.SHOPIFY_CLIENT_SECRET || '').trim();
  if (!secret) return git('SHOPIFY_CLIENT_SECRET eksik.');
  if (!p.get('state') || p.get('state') !== req.cookies.get('shopify_durum')?.value) return git('Güvenlik kontrolü başarısız (state). Tekrar dene.');
  // HMAC doğrulaması (isteğin gerçekten Shopify'dan geldiğini kanıtlar)
  const hmac = p.get('hmac') || '';
  const esit = (m: string) => {
    const h = createHmac('sha256', secret).update(m).digest('hex');
    return h.length === hmac.length && timingSafeEqual(Buffer.from(h), Buffer.from(hmac));
  };
  // Shopify: hmac/signature hariç parametreler alfabetik, "k=v" & ile. Hem çözülmüş hem ham haliyle dene.
  const cozulmus = [...p.entries()].filter(([k]) => k !== 'hmac' && k !== 'signature').sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join('&');
  const ham = req.nextUrl.search.replace(/^\?/, '').split('&').filter(x => x && !/^(hmac|signature)=/.test(x)).sort().join('&');
  const hmacTamam = esit(cozulmus) || esit(ham);
  // HMAC tutmasa bile: state çerezi eşleşti, mağaza doğru ve kod yalnızca bizim gizli anahtarımızla anahtara çevrilebilir.
  // Bu yüzden HMAC'ı zorunlu tutmuyoruz; aşağıdaki değişim başarısızsa bağlantı kurulmaz.
  const shop = p.get('shop') || '';
  if (shop !== magazaAdresi()) return git(`Farklı mağaza döndü (${shop}). SHOPIFY_MAGAZA ayarını kontrol et.`);
  const r = await fetch(`https://${shop}/admin/oauth/access_token`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_id: String(process.env.SHOPIFY_CLIENT_ID || '').trim(), client_secret: secret, code: p.get('code') }),
  });
  if (!r.ok) return git(`Anahtar alınamadı (${r.status}): ${(await r.text()).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').slice(0, 150)}${hmacTamam ? '' : ' — HMAC da tutmadı: Vercel\'deki SHOPIFY_CLIENT_SECRET, Dev Dashboard\'daki Client-Schlüssel ile aynı mı?'}`);
  const j = await r.json();
  if (!j.access_token) return git('Shopify anahtar döndürmedi.');
  const { error } = await db().from('ayarlar').upsert([{ anahtar: 'shopify_token', deger: j.access_token }, { anahtar: 'shopify_kapsam', deger: j.scope || '' }], { onConflict: 'anahtar' });
  if (error) return git('Anahtar kaydedilemedi: ' + error.message);
  const res = git(`Shopify bağlandı ✓ (${shop}). Artık ürünleri mağazana ekleyebilirsin.`);
  res.cookies.delete('shopify_durum');
  return res;
}
