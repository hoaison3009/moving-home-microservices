create table refund_inbox(event_id uuid primary key);
create table refunds(
 id uuid primary key, payment_id uuid unique not null references payments,
 saga_id uuid unique not null, order_id uuid unique not null, amount bigint not null check(amount>0),
 created timestamptz not null default now()
);
alter table payments add column saga_id uuid;
