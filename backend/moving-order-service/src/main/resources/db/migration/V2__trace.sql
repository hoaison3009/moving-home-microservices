alter table outbox add column available_at timestamptz not null default now();
create index outbox_due on outbox(available_at);
