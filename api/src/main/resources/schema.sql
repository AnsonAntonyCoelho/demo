create table if not exists accounts (id bigint generated always as identity primary key, email varchar(254) unique not null, display_name varchar(80) not null, password_hash varchar(100) not null);
create table if not exists saved (account_id bigint references accounts(id), product_id varchar(40), primary key(account_id, product_id));
create table if not exists search_history (account_id bigint references accounts(id), query varchar(120), searched_at timestamp not null, primary key(account_id, query));
alter table accounts add column if not exists verified boolean default true not null;
alter table accounts alter column password_hash type varchar(255);
create table if not exists account_codes (
    id bigint generated always as identity primary key,
    account_id bigint not null references accounts(id),
    purpose varchar(12) not null,
    digest varchar(64) not null,
    created_at timestamp not null,
    expires_at timestamp not null,
    attempts integer default 0 not null,
    used boolean default false not null
);
create index if not exists account_codes_lookup on account_codes(account_id, purpose, created_at);
alter table accounts add column if not exists account_role varchar(16) default 'USER' not null;

create table if not exists product_view_history (
    account_id bigint not null references accounts(id) on delete cascade,
    product_id varchar(40) not null,
    product_name varchar(512) not null,
    category varchar(16) not null,
    last_viewed_at timestamp not null,
    view_count bigint not null,
    primary key (account_id, product_id)
);
create index if not exists product_view_history_recent on product_view_history(account_id, last_viewed_at);
alter table product_view_history add column if not exists product_image varchar(2048);
