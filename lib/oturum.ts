export const OTURUM_CEREZI = 'vr_oturum';

export async function oturumDegeri(sifre: string): Promise<string> {
  const veri = new TextEncoder().encode('vurus-radari:' + sifre);
  const ozet = await crypto.subtle.digest('SHA-256', veri);
  return Array.from(new Uint8Array(ozet)).map(b => b.toString(16).padStart(2, '0')).join('');
}
