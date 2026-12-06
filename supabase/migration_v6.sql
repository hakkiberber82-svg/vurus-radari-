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
