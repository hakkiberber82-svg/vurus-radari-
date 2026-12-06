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
