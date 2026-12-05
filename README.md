# 🚂 Vuruş Radarı

Almanya'da (istersen başka ülkelerde de) Facebook/Instagram reklamlarında **yeni kazanmaya başlayan** ürünleri, sadece **Shopify kullanan küçük mağazalar** üzerinden bulur. Mantık: *Biri trene yükü yükledi; tren kalkmadan bin.*

Her gün otomatik çalışır, sonuçları kendi web panelinde gösterir, istersen Telegram'dan telefonuna mesaj atar.

---

## Nasıl karar veriyor?

Her ürün için **Vuruş Puanı (0–100)** hesaplanır:

| Sinyal | Puan | Ne anlama geliyor |
|---|---|---|
| Süre | 0–30 | Reklam kaç gündür açık? 7–21 gün en iyisi: kimse zarar eden reklamı haftalarca açık tutmaz. |
| Çoğalma | 0–25 | Aynı ürüne yeni reklam ve kopya ekleniyor mu? Ekleniyorsa satıcı bütçeyi büyütüyor. |
| Erişim | 0–25 | Meta'nın AB'de yayınladığı gerçek erişim (kaç kişiye ulaştı) ve günlük artışı. |
| Az mağaza | 0–20 | 1–3 mağaza satıyorsa tren hâlâ peronda; 4 ve üstü ise kaçmış. |

**Aşamalar:**

- 🟡 **Isınıyor:** İlk reklam 0–3 gün önce açıldı, test sürüyor. İzle.
- 🟢 **Peronda:** 4–21 gündür yayında, reklam veya erişim artıyor, en fazla 3 mağaza satıyor. **Şimdi bin.**
- 🔴 **Tren kalktı:** 4 veya daha fazla mağaza satıyor ya da 30 günden uzun süredir yayında ve 10'dan fazla reklamı var.
- ⚫ **Test bitti:** Dün ısınıyordu, bugün reklamları kapanmış; ürün tutmamış.

**Elenenler:**

- Büyük markalar: sayfa beğenisi 100.000'den fazla olanlar ya da Amazon, Etsy, Tchibo, JYSK, Philips, Bosch gibi alan adları.
- Shopify kullanmayan siteler ve funnel sayfaları.
- Kurallarına uymayan ürünler (elektronik/batarya, kozmetik, gıda, oyuncak, ilaç benzeri) panelde varsayılan olarak gizlenir; "Kural dışıları da göster" ile görebilirsin.

**Ekstra bilgiler:** Rakibin Shopify ürün sayfasından **satış fiyatı**, **üstü çizili fiyatı**, ürünü mağazaya **eklediği gün** ve **tedarikçi SKU'su** alınır. Aynı SKU'yu satan farklı mağazalar tek ürün olarak sayılır.

**Keşif:** Son 3 günde 8 veya daha fazla reklam açan yeni bir Shopify mağazası otomatik olarak izlemeye alınır (en fazla 15 mağaza).

---

## Kurulum (yaklaşık 30 dakika)

Gereken hesaplar ücretsiz: **Supabase** (veritabanı), **Vercel** (sunucu), **GitHub** (kodu Vercel'e aktarmak için) ve **Apify** (bu zaten sende var).

### 1. Supabase – veritabanı

1. supabase.com'da **New project** de. Bölge olarak **Frankfurt (eu-central-1)** seç.
2. Proje açılınca soldaki menüden **SQL Editor** → **New query**'ye gir. `supabase/schema.sql` dosyasının tamamını yapıştır ve **Run**'a bas.
3. **Project Settings → API** sayfasından iki bilgiyi bir kenara not et:
   - **Project URL** → `SUPABASE_URL`
   - **service_role** anahtarı → `SUPABASE_SERVICE_ROLE_KEY` (Bu anahtarı kimseyle paylaşma.)

### 2. Apify anahtarı

Apify'da **Settings → API & Integrations → Personal API tokens**'tan bir anahtar kopyala → `APIFY_TOKEN`.
Ayrıca **Billing**'den aylık harcama limitini 10 $ yap.

### 3. Kodu GitHub'a yükle

1. github.com'da **New repository** → adı `vurus-radari`, **Private** seç.
2. **uploading an existing file**'a tıkla. Bu klasördeki tüm dosya ve klasörleri sürükle (`node_modules` yok, gerek de yok) ve **Commit changes**'e bas.

### 4. Vercel – yayına al

1. vercel.com'a GitHub hesabınla gir. **Add New → Project** de ve `vurus-radari` deposunu seç.
2. **Environment Variables** bölümüne `.env.example`'daki değerleri gir:

| Değişken | Değer |
|---|---|
| `SUPABASE_URL` | 1. adımdan |
| `SUPABASE_SERVICE_ROLE_KEY` | 1. adımdan |
| `APIFY_TOKEN` | 2. adımdan |
| `APP_SIFRE` | Panele giriş şifren (kendin belirle) |
| `CRON_SECRET` | En az 32 karakterlik rastgele bir metin |
| `APP_URL` | Önce boş bırak; ilk yayından sonra Vercel'in verdiği adresi yaz (örn. `https://vurus-radari.vercel.app`) |
| `AKTIF_ULKELER` | `DE` |
| `AYLIK_LIMIT_USD` | `10` |

3. **Deploy**'a bas. Bitince verilen adresi `APP_URL` olarak ekle, sonra **Deployments → Redeploy** yap.

### 5. İlk tarama

1. Adresi aç ve şifrenle gir.
2. **Ayarlar → Şimdi tara**'ya bas. Sonuç 5–15 dakikada gelir; sayfayı yenile.
3. Bundan sonra radar her sabah **06:41**'de (Almanya kış saati) kendiliğinden çalışır. Ayar `vercel.json` içinde ve UTC cinsinden: `41 5 * * *`.

### 6. (İsteğe bağlı) Telegram bildirimi

1. Telegram'da **@BotFather**'a `/newbot` yaz ve token'ı al → `TELEGRAM_BOT_TOKEN`.
2. Botuna bir mesaj at. Ardından tarayıcıda `https://api.telegram.org/bot<TOKEN>/getUpdates` adresini aç ve `chat.id` değerini al → `TELEGRAM_CHAT_ID`.
3. Vercel'de bu iki değişkeni ekle ve Redeploy yap. Her taramadan sonra "🟢 PERONDA" mesajı gelir.

---

## Maliyet

- **Apify:** reklam başına 0,0005 $ + çalıştırma başına 0,005 $. Günde en fazla 10 mağaza ve 8 kelime, her biri için 30 reklam çekilir; bu yaklaşık **0,25 $/gün, ~7,5 $/ay** eder. Aylık limit (`AYLIK_LIMIT_USD`) aşılırsa tarama yapılmaz.
- **Supabase, Vercel, GitHub:** ücretsiz planlar yeterli.
- **Shopify kontrolü ve fiyat bilgisi:** ücretsiz; doğrudan mağazanın sitesinden alınır.

## Başka ülke eklemek

`lib/config.ts` içinde DE, AT, CH, NL, FR, GB, US, TR hazır. Vercel'de `AKTIF_ULKELER=DE,AT` yaz. Her ülke günde yaklaşık 0,25 $ ekler; bütçeyi de buna göre artır. Mağaza ve kelimeleri o ülke için Ayarlar sayfasından ekle (`/ayarlar?ulke=AT`). Erişim (reach) verisi sadece AB ülkelerinde var; ABD, İngiltere, İsviçre ve Türkiye'de puan süre, çoğalma ve mağaza sayısından hesaplanır.

## Mağaza eklemek

Facebook Reklam Kütüphanesi'nde mağazanın reklamlarını aç ve adresteki `view_all_page_id=...` linkini **Ayarlar → İzlenen mağazalar** alanına yapıştır.

## Bilmen gerekenler

- Reklam Kütüphanesi harcama ve satış göstermez. Puan, satışı **dolaylı** sinyallerden (süre, çoğalma, erişim) tahmin eder. Kesin satış verisi değildir.
- Bazı mağazalar (Cloudflare koruması) Shopify kontrolünü engelleyebilir. Bu durumda ürün sayfası `/products/` ile bitiyorsa "muhtemel Shopify" sayılır.
- Ürünü kopyalamak serbesttir; rakibin videosunu, fotoğrafını ve metnini kullanmak Almanya'da ihtarname (Abmahnung) sebebidir. Kendi çekimini yap.

## Dosyalar

```
app/                 Panel (Radar, Ürün detayı, Ayarlar, Giriş) ve API uçları
app/api/cron         Günlük taramayı başlatır (Vercel Cron)
app/api/apify-webhook  Apify bitince sonuçları işler
lib/score.ts         Puan ve aşama hesabı (saf mantık)
lib/scan.ts          Tarama akışı: Apify → filtre → Shopify kontrolü → gruplama → puan → kayıt → bildirim
lib/shopify.ts       Shopify kontrolü ve rakip ürün bilgisi
lib/apify.ts         Apify API
lib/config.ts        Ülkeler, bütçe, eşikler, büyük marka listesi, kural dışı kelimeler
supabase/schema.sql  Veritabanı tabloları ve başlangıç mağazaları
```
