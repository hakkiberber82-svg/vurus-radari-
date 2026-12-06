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
