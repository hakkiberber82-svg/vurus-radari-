-- Ayarlar tablosu (son analiz, rakip mağaza takibi, kuyruklar, kilitler, kalite karnesi…)
create table if not exists ayarlar (anahtar text primary key, deger text);
alter table ayarlar enable row level security;
grant all on ayarlar to service_role;
notify pgrst, 'reload schema';
