create table outbox(seq bigserial primary key, queue text not null, body text not null);
create table accounts(id uuid primary key, username varchar(60) unique not null, name varchar(90) not null, role varchar(24) not null, hash varchar(100) not null, active boolean not null, generation int not null);
