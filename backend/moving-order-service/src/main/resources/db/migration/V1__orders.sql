create table outbox(seq bigserial primary key, queue text not null, body text not null);
create table moving_orders(id uuid primary key,code varchar(20) unique,customer uuid not null,contact text,origin text,destination text,items text,scheduled timestamptz,status varchar(30), total bigint, revision bigint, quote uuid,mover uuid,created timestamptz);
create table history(seq bigserial primary key, order_id uuid references moving_orders, state text, who text, at_time timestamptz default now());
create table inbox(event_id uuid primary key);
