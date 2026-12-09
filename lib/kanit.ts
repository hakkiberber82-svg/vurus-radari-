// 💰 Kanıtlı kazanan: "birisi bu üründen para kazanıyor mu?" sinyalleri.
// Çok reklam tek başına kanıt değil: Çinli/test mağazaları yüzlerce reklamı küçük bütçeyle dener (sprey).
// Kanıt = uzun süre açık kalan + bütçesi büyüyen + gerçek AB erişimi olan + birden çok satıcının sattığı ürün.
export type Kanit = { sinyaller: string[]; sprey: boolean; testMagaza: boolean; kanitli: boolean; skor: number };

const gun = (t?: string | null) => (t ? Math.floor((Date.now() - Date.parse(t)) / 86_400_000) : null);
const kisa = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace('.', ',')} Mio.` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n));

export function kanitAnaliz(u: any): Kanit {
  const s: string[] = [];
  const yas = gun(u.ilk_reklam);
  const reklam = Number(u.aktif_reklam || 0);
  const erisim = Number(u.toplam_erisim || 0);
  const basina = reklam ? erisim / reklam : 0;
  const artis = u.erisim_artis_yuzde != null ? Number(u.erisim_artis_yuzde) : null;
  const son7 = Number(u.son7 || 0);
  const magaza = Number(u.magaza_sayisi || 0);

  if (yas != null && yas >= 21) s.push(`🕐 ${yas} gündür reklamda`);
  if (yas != null && yas >= 10 && son7 >= 2) s.push(`🚀 eski ürüne +${son7} yeni reklam (ölçekleniyor)`);
  if (artis != null && artis >= 15) s.push(`📈 AB erişimi +%${Math.round(artis)}`);
  if (erisim >= 50_000 && basina >= 3_000) s.push(`👀 ${kisa(erisim)} gerçek AB erişimi`);
  if (magaza >= 2 && magaza <= 6) s.push(`👥 ${magaza} mağaza satıyor`);
  if (Number(u.yorum_artis7 || 0) >= 3) s.push(`⭐ +${u.yorum_artis7} yeni yorum (7 gün): gerçek satış`);
  const tt = u.puan_detay?.abd;
  if (tt?.kaynak === 'tiktok' && Number(tt.satis30 || 0) >= 500) s.push(`🛒 TikTok Shop: ${kisa(Number(tt.satis30))} satış/30 gün`);
  if (/\.(de|at|ch)(\/|$)/i.test(String(u.ornek_link || ''))) s.push('🇩🇪 yerel satıcı da satıyor');

  // Test/çöp mağaza: tıklama tuzağı başlıklar ("47 % RABATT", "LAST DAY 60% OFF", "Sonderangebot!", "Nur noch heute").
  // Bu mağazalar her kategoriden alakasız ürünü aynı anda dener (ör. şemsiye + oyuncak + mutfak aleti); reklamın süresi kanıt değildir.
  const baslik = String(u.ad || '');
  const testMagaza = /(\d{2}\s?%\s?(rabatt|off)|last day|nur (noch )?heute|nur für kurze zeit|sonderangebot|black friday|limited time|flash sale|confidential delivery|🔥.*💥|💥.*🔥)/i.test(baslik);
  if (testMagaza) s.length = 0;

  // Sprey: çok reklam ama reklam başına erişim düşük ya da reklamlar kısa ömürlü → test makinesi, kanıt değil
  const sprey = (reklam >= 20 && erisim > 0 && basina < 1_500) || (reklam >= 30 && (yas ?? 0) < 10);
  const skor = s.length - (sprey || testMagaza ? 3 : 0);
  // Sadece "uzun süredir reklamda" yetmez: en az bir bağımsız satış kanıtı şart (çok satıcı, gerçek erişim/artış, yorum, TikTok satışı)
  const bagimsiz = s.some(x => /^(👥|👀|📈|⭐|🛒)/u.test(x));
  return { sinyaller: s, sprey, testMagaza, kanitli: !sprey && !testMagaza && bagimsiz && s.length >= 3 && magaza <= 6, skor };
}
