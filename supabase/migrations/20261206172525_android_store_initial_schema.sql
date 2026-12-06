-- Android Store isolated schema. No objects are created in public.
create extension if not exists pgcrypto;

create schema if not exists android_store;

create table android_store.roles (
  id smallint generated always as identity primary key,
  code text not null unique check (code in ('owner','admin','moderator','user')),
  label text not null,
  created_at timestamptz not null default now()
);

create table android_store.subscription_plans (
  id smallint generated always as identity primary key,
  code text not null unique check (code in ('weekly','monthly','annual')),
  name text not null,
  duration_days integer not null check (duration_days > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table android_store.sources (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  source_type text not null default 'manual' check (source_type in ('manual','repository','url','feed')),
  source_url text,
  is_enabled boolean not null default true,
  last_checked_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table android_store.application_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table android_store.applications (
  id uuid primary key default gen_random_uuid(),
  category_id uuid references android_store.application_categories(id) on delete set null,
  name text not null,
  slug text not null unique,
  package_name text not null unique,
  short_description text not null default '',
  description text not null default '',
  icon_path text,
  status text not null default 'draft' check (status in ('draft','published','hidden','archived')),
  source_id uuid references android_store.sources(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table android_store.user_roles (
  user_id uuid not null references auth.users(id) on delete cascade,
  role_id smallint not null references android_store.roles(id) on delete restrict,
  granted_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (user_id, role_id)
);

create table android_store.activation_code_batches (
  id uuid primary key default gen_random_uuid(),
  plan_id smallint not null references android_store.subscription_plans(id),
  quantity integer not null check (quantity > 0),
  created_by uuid references auth.users(id) on delete set null,
  label text,
  created_at timestamptz not null default now()
);

create table android_store.activation_codes (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid references android_store.activation_code_batches(id) on delete set null,
  plan_id smallint not null references android_store.subscription_plans(id),
  code_hash text not null unique,
  status text not null default 'unused' check (status in ('unused','redeemed','revoked','expired')),
  created_by uuid references auth.users(id) on delete set null,
  redeemed_by uuid references auth.users(id) on delete set null,
  redeemed_at timestamptz,
  created_at timestamptz not null default now()
);

create table android_store.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_id smallint not null references android_store.subscription_plans(id),
  activation_code_id uuid not null unique references android_store.activation_codes(id),
  status text not null default 'active' check (status in ('active','expired','revoked')),
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

create table android_store.application_versions (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references android_store.applications(id) on delete cascade,
  version_name text not null,
  version_code bigint not null check (version_code > 0),
  storage_bucket text not null default 'android-store',
  storage_path text not null unique,
  sha256 text not null,
  file_size_bytes bigint not null check (file_size_bytes > 0),
  min_sdk integer,
  target_sdk integer,
  release_notes text not null default '',
  is_current boolean not null default false,
  created_at timestamptz not null default now(),
  unique(application_id, version_code)
);

create table android_store.application_images (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references android_store.applications(id) on delete cascade,
  storage_path text not null,
  image_type text not null default 'screenshot' check (image_type in ('icon','screenshot','banner')),
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table android_store.downloads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  application_id uuid not null references android_store.applications(id) on delete cascade,
  version_id uuid not null references android_store.application_versions(id) on delete restrict,
  subscription_id uuid not null references android_store.subscriptions(id) on delete restrict,
  downloaded_at timestamptz not null default now(),
  ip_hash text,
  user_agent text
);

create table android_store.favorites (
  user_id uuid not null references auth.users(id) on delete cascade,
  application_id uuid not null references android_store.applications(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, application_id)
);

create table android_store.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  title text not null,
  body text not null,
  data jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table android_store.audit_logs (
  id bigint generated always as identity primary key,
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table android_store.security_logs (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users(id) on delete set null,
  event_type text not null,
  severity text not null default 'info' check (severity in ('info','warning','critical')),
  ip_hash text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index subscriptions_user_status_end_idx on android_store.subscriptions(user_id,status,ends_at desc);
create index activation_codes_batch_idx on android_store.activation_codes(batch_id);
create index applications_category_status_idx on android_store.applications(category_id,status);
create index versions_current_idx on android_store.application_versions(application_id,is_current);
create index downloads_user_date_idx on android_store.downloads(user_id,downloaded_at desc);
create index notifications_user_date_idx on android_store.notifications(user_id,created_at desc);
create index audit_logs_date_idx on android_store.audit_logs(created_at desc);
create index security_logs_date_idx on android_store.security_logs(created_at desc);

insert into android_store.roles(code,label) values
 ('owner','Owner'),('admin','Administrator'),('moderator','Moderator'),('user','User')
on conflict (code) do nothing;

insert into android_store.subscription_plans(code,name,duration_days) values
 ('weekly','Weekly',7),('monthly','Monthly',30),('annual','Annual',365)
on conflict (code) do nothing;

do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname='android_store'
  loop
    execute format('alter table android_store.%I enable row level security',t.tablename);
    execute format('revoke all on table android_store.%I from public,anon,authenticated',t.tablename);
    execute format('grant all on table android_store.%I to service_role',t.tablename);
  end loop;
end $$;
grant usage on schema android_store to service_role;
grant usage,select on all sequences in schema android_store to service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('android-store','android-store',false,524288000,array['application/vnd.android.package-archive'])
on conflict (id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
