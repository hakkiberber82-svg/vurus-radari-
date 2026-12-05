alter table reklamlar add column if not exists platform text not null default 'meta';
alter table urunler add column if not exists platformlar jsonb;
alter table taramalar add column if not exists platform text not null default 'meta';
