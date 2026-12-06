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
  const mesaj = [...p.entries()].filter(([k]) => k !== 'hmac' && k !== 'signature').sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join('&');
  const hesap = createHmac('sha256', secret).update(mesaj).digest('hex');
  if (hmac.length !== hesap.length || !timingSafeEqual(Buffer.from(hmac), Buffer.from(hesap))) return git('Güvenlik kontrolü başarısız (HMAC).');
  const shop = p.get('shop') || '';
  if (shop !== magazaAdresi()) return git(`Farklı mağaza döndü (${shop}). SHOPIFY_MAGAZA ayarını kontrol et.`);
  const r = await fetch(`https://${shop}/admin/oauth/access_token`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_id: String(process.env.SHOPIFY_CLIENT_ID || '').trim(), client_secret: secret, code: p.get('code') }),
  });
  if (!r.ok) return git(`Anahtar alınamadı (${r.status}).`);
  const j = await r.json();
  if (!j.access_token) return git('Shopify anahtar döndürmedi.');
  const { error } = await db().from('ayarlar').upsert([{ anahtar: 'shopify_token', deger: j.access_token }, { anahtar: 'shopify_kapsam', deger: j.scope || '' }], { onConflict: 'anahtar' });
  if (error) return git('Anahtar kaydedilemedi: ' + error.message);
  const res = git(`Shopify bağlandı ✓ (${shop}). Artık ürünleri mağazana ekleyebilirsin.`);
  res.cookies.delete('shopify_durum');
  return res;
}
