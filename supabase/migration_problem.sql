-- Problem çözücü radar (v7): her ürün için yapay zekâ analizi
alter table urunler add column if not exists problem_puan int;
alter table urunler add column if not exists problem text;
alter table urunler add column if not exists hedef_kitle text;
alter table urunler add column if not exists problem_analiz jsonb;
alter table urunler add column if not exists problem_tarih timestamptz;
create index if not exists urunler_problem on urunler (ulke, problem_puan desc);
