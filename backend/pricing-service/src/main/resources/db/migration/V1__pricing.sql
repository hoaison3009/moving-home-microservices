create table outbox(seq bigserial primary key, queue text not null, body text not null);
create table rates(id integer primary key, truck bigint, km bigint, staff bigint, stairs bigint, packing bigint, package_fee bigint, hourly bigint);
insert into rates values (1,500000,15000,200000,200000,150000,1200000,250000);
create table quotations(id uuid primary key,order_id uuid,revision bigint,method text,units int,workers int, stairs boolean,packing boolean,base bigint,labor bigint,extra bigint,total bigint,note text,created timestamptz,unique(order_id,revision));
