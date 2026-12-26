alter table moving_orders add column saga_id uuid unique;
create table saga_instances (
 id uuid primary key, order_id uuid unique not null references moving_orders,
 phase varchar(32) not null, attempt int not null default 0,
 mode text not null default 'OK', mover uuid, updated timestamptz not null default now()
);
create table saga_steps (
 seq bigserial primary key, saga_id uuid references saga_instances not null,
 step text not null,attempt int not null,detail text not null,trace_id char(32) not null,
 created timestamptz default clock_timestamp()
);
create index saga_step_lookup on saga_steps(saga_id,seq);
-- Allow existing paid orders waiting for a dispatcher to enter the new flow.
update moving_orders set saga_id=gen_random_uuid() where status in ('CONFIRMED','DEPOSIT_PAID');
insert into saga_instances(id,order_id,phase)
 select saga_id,id,case when status='CONFIRMED' then 'WAIT_DEPOSIT' else 'WAIT_DISPATCH' end
 from moving_orders where saga_id is not null;
