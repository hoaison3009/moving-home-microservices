export const schema = `
create extension if not exists btree_gist;
create table vehicles(id uuid primary key default gen_random_uuid(),plate text unique not null,kind text not null,active boolean default true);
insert into vehicles(plate,kind) values ('29C-125.68','Xe tải 1,5 tấn'),('30H-306.22','Xe tải 2,5 tấn');
create table assignments(
 id uuid primary key default gen_random_uuid(),order_id uuid unique not null,code text,vehicle uuid references vehicles,mover uuid not null,
 mover_name text,starts timestamptz not null, ends timestamptz not null, status text default 'ASSIGNED',
 check(ends>starts),
 exclude using gist(vehicle with =,tstzrange(starts,ends,'[)') with &&),
 exclude using gist(mover with =,tstzrange(starts,ends,'[)') with &&)
);
create table outbox(seq bigserial primary key,body jsonb not null);`;

export function next(status: string) {
  const states = [
    "ASSIGNED",
    "ACCEPTED",
    "ARRIVED",
    "LOADING",
    "TRANSPORTING",
    "UNLOADING",
    "COMPLETED",
  ];
  const i = states.indexOf(status);
  return i < 0 ? undefined : states[i + 1];
}
