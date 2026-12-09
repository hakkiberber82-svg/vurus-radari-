-- POD ölçeklenme analizi: reklam başına AB erişimi (Meta DSA), önceki erişim ve kopya sayısı
alter table pod_reklamlar add column if not exists eu_erisim bigint;
alter table pod_reklamlar add column if not exists onceki_erisim bigint;
alter table pod_reklamlar add column if not exists kopya int default 1;
