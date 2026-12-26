create table outbox(seq bigserial primary key, queue text not null, body text not null);
create table payments(id uuid primary key,customer uuid, order_id uuid,kind text,amount bigint check(amount>0),status text,request_key text,scenario text,created timestamptz default now(),unique(customer,request_key));
create unique index once_per_stage on payments(order_id,kind) where status='SUCCESS';
