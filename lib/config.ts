// Vuruş Radarı – ayarlar. Yeni ülke eklemek için ULKELER'e bir kayıt ekle
// ve AKTIF_ULKELER ortam değişkenine kodunu yaz (örn. "DE,AT").

export type UlkeAyar = {
  kod: string;            // Meta Reklam Kütüphanesi ülke kodu
  ad: string;
  dil: string;            // reklam dili filtresi (iki harf)
  paraBirimi: string;
  olcek?: number; // 0-1: mağaza/kelime limitlerini küçültür (DACH komşuları DE ile örtüşür)
  kesifKelimeleri: string[]; // dropshipping mağazalarının sık kullandığı ifadeler
  euErisim: boolean;      // Meta bu ülkede erişim (reach) yayınlıyor mu (AB = evet)
  tiktok?: boolean;       // TikTok reklam kütüphanesi bu ülkeyi kapsıyor mu (AB + CH + GB)
};

export const ULKELER: Record<string, UlkeAyar> = {
  DE: { tiktok: true, kod: 'DE', ad: 'Almanya', dil: 'de', paraBirimi: 'EUR', euErisim: true,
    kesifKelimeleri: ['Befristetes Angebot', 'Versand in 24 Stunden', '50 % Rabatt', 'Nur heute', 'Jetzt bestellen'] },
  AT: { tiktok: true, olcek: 0.5, kod: 'AT', ad: 'Avusturya', dil: 'de', paraBirimi: 'EUR', euErisim: true,
    kesifKelimeleri: ['Befristetes Angebot', 'Gratis Versand', '50 % Rabatt'] },
  CH: { tiktok: true, olcek: 0.5, kod: 'CH', ad: 'İsviçre', dil: 'de', paraBirimi: 'CHF', euErisim: false,
    kesifKelimeleri: ['Gratis Versand', '50 % Rabatt', 'Nur heute'] },
  NL: { tiktok: true, kod: 'NL', ad: 'Hollanda', dil: 'nl', paraBirimi: 'EUR', euErisim: true,
    kesifKelimeleri: ['Gratis verzending', '50% korting', 'Alleen vandaag'] },
  FR: { tiktok: true, kod: 'FR', ad: 'Fransa', dil: 'fr', paraBirimi: 'EUR', euErisim: true,
    kesifKelimeleri: ['Livraison gratuite', '50% de réduction', "Aujourd'hui seulement"] },
  GB: { tiktok: true, kod: 'GB', ad: 'İngiltere', dil: 'en', paraBirimi: 'GBP', euErisim: false,
    kesifKelimeleri: ['Free shipping', '50% off', 'Today only'] },
  US: { kod: 'US', ad: 'ABD', dil: 'en', paraBirimi: 'USD', euErisim: false,
    kesifKelimeleri: ['Free shipping', '50% off', 'Limited time offer'] },
  TR: { kod: 'TR', ad: 'Türkiye', dil: 'tr', paraBirimi: 'TRY', euErisim: false,
    kesifKelimeleri: ['Ücretsiz kargo', '%50 indirim', 'Sadece bugün'] },
};

export function aktifUlkeler(): UlkeAyar[] {
  const kodlar = (process.env.AKTIF_ULKELER || 'DE').split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
  return kodlar.map(k => ULKELER[k]).filter(Boolean);
}

// Bütçe koruması: bir taramada en fazla bu kadar reklam çekilir.
// 0,0005 $/reklam + 0,005 $/çalıştırma → 500 reklam ≈ 0,26 $/gün ≈ 7,8 $/ay
export const BUTCE = {
  reklamBasinaUsd: 0.0005,
  calistirmaUsd: 0.005,
  magazaBasinaReklam: Number(process.env.TARAMA_REKLAM || 40),
  kelimeBasinaReklam: Number(process.env.TARAMA_REKLAM || 40),
  maksMagaza: 10,       // Apify tek çalıştırmada en fazla 20 görev kabul ediyor
  maksKelime: 8,
  aylikLimitUsd: Number(process.env.AYLIK_LIMIT_USD || 10),
  // TikTok (lexis-solutions/tiktok-ads-scraper): 0,00049 $/reklam, sayfa başı 12 reklam
  tiktokReklamUsd: 0.00049,
  tiktokSayfa: 2,       // kelime başına 2 sayfa = en fazla 24 reklam
  tiktokMaksKelime: 4,
};

// Büyük marka / pazar yeri elemesi
export const MAKS_SAYFA_BEGENI = 100_000;
export const BUYUK_ALAN_ADLARI = [
  'amazon.', 'amzn.', 'amzlink', 'etsy.', 'ebay.', 'otto.de', 'kaufland.', 'tchibo.', 'jysk.', 'aboutyou.',
  'zalando.', 'ikea.', 'lidl.', 'aldi', 'mediamarkt.', 'saturn.', 'philips.', 'bosch', 'dm.de', 'rossmann.',
  'temu.', 'shein.', 'aliexpress.', 'apple.com', 'google.', 'play.google', 'itunes.', 'facebook.', 'instagram.',
  'galaxus.', 'idealo.', 'decathlon.', 'hm.com', 'zara.', 'douglas.', 'criteo.', 'whatnot.',
];

// Kullanıcının kurallarına göre satılmayacak kategoriler (sinyal olarak gösterilir ama uyarı alır)
export const KURAL_DISI: { etiket: string; kelimeler: string[] }[] = [
  { etiket: 'Elektronik / batarya', kelimeler: ['akku', 'usb', 'aufladbar', 'wiederaufladbar', 'elektrisch', 'batterie', 'led', 'bluetooth', 'kabellos', 'ladestation', 'lautsprecher', 'rpm', 'turbo-fan', 'ventilator', 'kamera', 'smartwatch', 'lithium', 'akkubetrieben', 'heizdecke'] },
  { etiket: 'Kozmetik', kelimeler: ['creme', 'serum', 'mascara', 'foundation', 'blush', 'lippenstift', 'make-up', 'makeup', 'haarol', 'haaröl', 'nagel', 'nail', 'wimpern', 'lidschatten', 'concealer', 'parfum', 'duft', 'kosmetik', 'anti-aging', 'falten'] },
  { etiket: 'Gıda / takviye', kelimeler: ['kapseln', 'tabletten', 'nahrungsergänzung', 'extrakt', 'tropfen', 'vitamin', 'tee ', 'kaffee', 'protein', 'pulver'] },
  { etiket: 'Oyuncak', kelimeler: ['spielzeug', 'kinderspielzeug', 'puzzle für kinder', 'plüsch'] },
  { etiket: 'İlaç benzeri / medikal', kelimeler: ['schmerzmittel', 'medizin', 'arzneimittel', 'heilt', 'therapie'] },
];

// Vuruş Puanı ve aşama eşikleri
export const ESIK = {
  isiniyorMaksGun: 3,     // ilk reklam 0–3 gün önce
  peronMinGun: 4,
  peronMaksGun: 21,
  peronMaksMagaza: 3,
  kalktiMinMagaza: 4,
  kalktiMinGun: 30,
  kalktiMinReklam: 10,
  sinyalMinReklam: 3,     // bundan az reklamı olan tek mağazalı ürünler gürültü sayılır
  kesifYeniMagazaReklam: 8, // keşifte son 3 günde bu kadar reklam açan Shopify mağazası izlemeye alınır
  maksIzlenenMagaza: 15,
};

export function limit(ulke: string, n: number): number {
  const o = ULKELER[ulke]?.olcek ?? 1;
  return Math.max(1, Math.round(n * o));
}
