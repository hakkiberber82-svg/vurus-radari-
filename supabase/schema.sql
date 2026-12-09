-- Vuruş Radarı – Supabase veritabanı şeması
-- Supabase panelinde: SQL Editor > New query > bu dosyanın tamamını yapıştır > Run

create table if not exists magazalar (
  id bigserial primary key,
  ulke text not null default 'DE',
  page_id text not null,
  ad text not null,
  alan_adi text,
  kaynak text not null default 'elle',        -- 'elle' | 'kesif'
  aktif boolean not null default true,
  eklendi timestamptz not null default now(),
  unique (ulke, page_id)
);

create table if not exists kelimeler (
  id bigserial primary key,
  ulke text not null default 'DE',
  kelime text not null,
  tur text not null default 'urun',           -- 'urun' | 'kesif'
  aktif boolean not null default true,
  unique (ulke, kelime)
);

create table if not exists taramalar (
  id bigserial primary key,
  ulke text not null,
  apify_run_id text,
  durum text not null default 'basladi',      -- basladi | isleniyor | bitti | hata
  basladi timestamptz not null default now(),
  bitti timestamptz,
  reklam_sayisi int default 0,
  maliyet_usd numeric(8,3) default 0,
  ozet jsonb,
  hata text
);

create table if not exists alan_adlari (
  alan_adi text primary key,
  shopify boolean,                            -- null = bilinmiyor
  buyuk_marka boolean not null default false,
  kontrol timestamptz not null default now()
);

create table if not exists reklamlar (
  ad_archive_id text primary key,
  ulke text not null,
  page_id text,
  page_name text,
  page_likes int,
  link_url text,
  alan_adi text,
  handle text,
  urun_anahtari text,
  baslik text,
  metin text,
  gorsel_url text,
  video_url text,
  start_date date,
  aktif boolean not null default true,
  kopya_sayisi int default 1,
  eu_erisim bigint,
  ilk_goruldu timestamptz not null default now(),
  son_goruldu timestamptz not null default now()
);
create index if not exists reklamlar_urun on reklamlar (urun_anahtari);
create index if not exists reklamlar_ulke_aktif on reklamlar (ulke, aktif);

create table if not exists reklam_gecmisi (
  ad_archive_id text not null references reklamlar(ad_archive_id) on delete cascade,
  tarih date not null,
  aktif boolean not null,
  eu_erisim bigint,
  primary key (ad_archive_id, tarih)
);

create table if not exists urun_detay (
  alan_adi text not null,
  handle text not null,
  baslik text,
  fiyat numeric(10,2),
  eski_fiyat numeric(10,2),
  para_birimi text,
  sku_kok text,
  eklendi date,
  gorsel_url text,
  kontrol timestamptz not null default now(),
  primary key (alan_adi, handle)
);

create table if not exists urunler (
  anahtar text primary key,
  ulke text not null,
  ad text,
  ornek_link text,
  gorsel_url text,
  video_url text,
  fiyat numeric(10,2),
  eski_fiyat numeric(10,2),
  eklendi date,
  magazalar text[] not null default '{}',
  magaza_sayisi int not null default 0,
  aktif_reklam int not null default 0,
  son7 int not null default 0,
  ilk_reklam date,
  toplam_erisim bigint,
  erisim_artis_yuzde numeric(8,1),
  reklam_artis int,
  puan int not null default 0,
  puan_detay jsonb,
  asama text not null default 'izleniyor',    -- isiniyor | peron | kalkti | izleniyor | bitti
  kural_disi text,
  favori boolean not null default false,
  not_metni text,
  ilk_goruldu timestamptz not null default now(),
  guncellendi timestamptz not null default now()
);
create index if not exists urunler_ulke_asama on urunler (ulke, asama, puan desc);

create table if not exists urun_gecmisi (
  anahtar text not null references urunler(anahtar) on delete cascade,
  tarih date not null,
  aktif_reklam int,
  magaza_sayisi int,
  toplam_erisim bigint,
  puan int,
  asama text,
  primary key (anahtar, tarih)
);

-- Uygulama sadece sunucu tarafında service_role anahtarıyla erişir.
-- Tarayıcıdan doğrudan erişimi kapatmak için RLS açık, politika yok.
alter table magazalar enable row level security;
alter table kelimeler enable row level security;
alter table taramalar enable row level security;
alter table alan_adlari enable row level security;
alter table reklamlar enable row level security;
alter table reklam_gecmisi enable row level security;
alter table urun_detay enable row level security;
alter table urunler enable row level security;
alter table urun_gecmisi enable row level security;

-- Başlangıç verisi: Almanya'da izlenen Shopify dropshipping mağazaları (05.12.2026 taraması)
insert into magazalar (ulke, page_id, ad, alan_adi) values
  ('DE','1063322546859425','Heimcart','heimcart.com'),
  ('DE','1024841670716354','Hallohier','hallohier.com'),
  ('DE','101382739541922','Yasuxi','yasuxi.com'),
  ('DE','933004596552578','Wornia','wornia.com'),
  ('DE','1287774137762900','Miloapet','miloapet.de'),
  ('DE','116707808115301','KisBe','kisbe.de')
on conflict do nothing;

insert into kelimeler (ulke, kelime, tur) values
  ('DE','Befristetes Angebot','kesif'),
  ('DE','Versand in 24 Stunden','kesif'),
  ('DE','50 % Rabatt','kesif'),
  ('DE','Nur heute','kesif'),
  ('DE','Jetzt bestellen','kesif'),
  ('DE','Leckmatte','urun'),
  ('DE','Ratschenschlüssel Set','urun'),
  ('DE','Thermovorhang','urun')
on conflict do nothing;

insert into alan_adlari (alan_adi, shopify) values
  ('heimcart.com',true),('hallohier.com',true),('yasuxi.com',true),('wornia.com',true),
  ('miloapet.de',true),('kisbe.de',true),('feelkokoro.de',true),
  ('connectput.com',false),('m.freudeshaus.de',false),('m.kaufjoy.de',false)
on conflict do nothing;

-- TikTok (v2)
alter table reklamlar add column if not exists platform text not null default 'meta';
alter table urunler add column if not exists platformlar jsonb;
alter table taramalar add column if not exists platform text not null default 'meta';

-- POD Radarı (v3)
create table if not exists pod_reklamlar (
  ad_archive_id text primary key,
  ulke text not null,
  page_id text, page_name text, alan_adi text, link_url text,
  baslik text, metin text, gorsel_url text,
  start_date date, aktif boolean not null default true,
  urun_tipi text, temalar text[] not null default '{}',
  ilk_goruldu date not null default current_date,
  son_goruldu date not null default current_date
);
create index if not exists pod_reklamlar_ulke_aktif on pod_reklamlar (ulke, aktif);
create index if not exists pod_reklamlar_temalar on pod_reklamlar using gin (temalar);
alter table pod_reklamlar enable row level security;
grant all on pod_reklamlar to service_role;
insert into kelimeler (ulke, kelime, tur) values
  ('DE','T-Shirt mit Spruch','pod'),('DE','Hoodie mit Spruch','pod'),('DE','personalisiertes T-Shirt','pod'),
  ('DE','personalisierter Hoodie','pod'),('DE','Shirt Geschenk für Papa','pod'),('DE','lustiges T-Shirt','pod'),
  ('DE','Pullover mit Namen','pod'),('DE','Familien Shirts','pod')
on conflict (ulke, kelime) do nothing;

-- Satış hızı (v4)
create table if not exists yorum_gecmisi (
  alan_adi text not null, handle text not null, tarih date not null,
  yorum integer not null, puan numeric,
  primary key (alan_adi, handle, tarih)
);
alter table yorum_gecmisi enable row level security;
grant all on yorum_gecmisi to service_role;
alter table urunler add column if not exists yorum integer;
alter table urunler add column if not exists yorum_artis7 integer;
alter table urunler add column if not exists satis_hizi text;

-- TikTok etkileşim (v5)
create table if not exists tiktok_top (
  id text primary key, ulke text not null, tarih date not null, sira integer,
  reklamci text, baslik text, link_url text, alan_adi text, handle text,
  begeni bigint, yorum bigint, paylasim bigint, ctr numeric, gosterim bigint,
  sektor text, kapak text, video text, urun_anahtari text
);
create index if not exists tiktok_top_tarih on tiktok_top (ulke, tarih);
alter table tiktok_top enable row level security;
grant all on tiktok_top to service_role;
alter table urunler add column if not exists tt_begeni bigint;
alter table urunler add column if not exists tt_ctr numeric;

alter table tiktok_top add column if not exists hedef text;
alter table tiktok_top add column if not exists detay_url text;
alter table tiktok_top add column if not exists shopify boolean;
-- v6: rakip casusu, tedarikçi + kâr, AI taslak, POD brifi
create table if not exists magaza_urunleri (
  alan_adi text not null, urun_id bigint not null, handle text not null, baslik text,
  fiyat numeric, eski_fiyat numeric, gorsel_url text, urun_tipi text,
  olusturma timestamptz, yayin timestamptz, kural_disi text, magaza_reklam integer default 0,
  ilk_goruldu date not null default current_date, son_goruldu date not null default current_date,
  primary key (alan_adi, urun_id)
);
create index if not exists magaza_urunleri_yayin on magaza_urunleri (yayin desc);
create table if not exists tedarikci (
  id bigserial primary key, urun_anahtari text not null, kaynak text, baslik text,
  fiyat numeric, para text, fiyat_eur numeric, link text, gorsel text, satis integer, puan numeric,
  sira integer, benzerlik numeric, tarih timestamptz not null default now()
);
create index if not exists tedarikci_urun on tedarikci (urun_anahtari);
create table if not exists ai_taslak (
  anahtar text primary key, metin jsonb, gorseller text[] default '{}',
  shopify_id text, shopify_url text, guncelleme timestamptz default now()
);
create table if not exists pod_brif (
  id bigserial primary key, tema text not null, tip text, fikirler jsonb, gorseller jsonb not null default '{}',
  tarih timestamptz not null default now()
);
alter table urunler add column if not exists satis_fiyat numeric;
alter table urunler add column if not exists alis numeric;
alter table urunler add column if not exists alis_elle boolean default false;
alter table urunler add column if not exists kargo numeric;
alter table urunler add column if not exists cpa numeric;
alter table magaza_urunleri enable row level security;
alter table tedarikci enable row level security;
alter table ai_taslak enable row level security;
alter table pod_brif enable row level security;
grant all on magaza_urunleri, tedarikci, ai_taslak, pod_brif to service_role;
grant all on all sequences in schema public to service_role;
-- AI görselleri için herkese açık depolama kovası (Shopify görselleri buradan çeker)
insert into storage.buckets (id, name, public) values ('urun-gorselleri', 'urun-gorselleri', true)
on conflict (id) do update set public = true;
-- v7: tek tuşla mağazaya ekleme
alter table urunler add column if not exists otomatik_ekle boolean default false;
alter table urunler add column if not exists otomatik_yayinla boolean default true;
alter table urunler add column if not exists son_islem text;
alter table ai_taslak add column if not exists durum text;
-- v8: ayarlar (Shopify kalıcı anahtarı)
create table if not exists ayarlar (anahtar text primary key, deger text);
alter table ayarlar enable row level security;
grant all on ayarlar to service_role;

-- Problem çözücü radar (v7)
alter table urunler add column if not exists problem_puan int;
alter table urunler add column if not exists problem text;
alter table urunler add column if not exists hedef_kitle text;
alter table urunler add column if not exists problem_analiz jsonb;
alter table urunler add column if not exists problem_tarih timestamptz;
create index if not exists urunler_problem on urunler (ulke, problem_puan desc);
