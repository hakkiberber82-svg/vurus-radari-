'use server';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { db } from '@/lib/db';
import { OTURUM_CEREZI, oturumDegeri } from '@/lib/oturum';
import { taramayiBaslat, tiktokBaslat } from '@/lib/scan';
import { podBaslat } from '@/lib/pod';
import { topBaslat } from '@/lib/tiktokTop';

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

export async function topTara() {
  const r = await topBaslat('DE', true);
  redirect('/tiktok?mesaj=' + encodeURIComponent(r.mesaj));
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
