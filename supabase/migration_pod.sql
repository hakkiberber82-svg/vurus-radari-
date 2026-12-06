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
