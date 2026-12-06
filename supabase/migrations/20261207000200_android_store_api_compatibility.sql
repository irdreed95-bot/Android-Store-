-- Compatibility layer for the Fastify API.
-- Run only after the Android Store schema exists in android_store.
create extension if not exists citext;

create table if not exists android_store.users (
  id uuid primary key default gen_random_uuid(),
  email citext not null unique,
  password_hash text not null,
  display_name text not null,
  status text not null default 'active' check (status in ('active','suspended','banned')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table android_store.roles add column if not exists name text;
update android_store.roles set name=code where name is null;
alter table android_store.roles alter column name set not null;
create unique index if not exists roles_name_uidx on android_store.roles(name);

alter table android_store.user_roles drop constraint if exists user_roles_user_id_fkey;
alter table android_store.user_roles add constraint user_roles_user_id_fkey foreign key (user_id) references android_store.users(id) on delete cascade;
alter table android_store.user_roles drop constraint if exists user_roles_granted_by_fkey;
alter table android_store.user_roles add constraint user_roles_granted_by_fkey foreign key (granted_by) references android_store.users(id) on delete set null;
alter table android_store.activation_code_batches drop constraint if exists activation_code_batches_created_by_fkey;
alter table android_store.activation_code_batches add constraint activation_code_batches_created_by_fkey foreign key (created_by) references android_store.users(id) on delete set null;
alter table android_store.activation_codes drop constraint if exists activation_codes_created_by_fkey;
alter table android_store.activation_codes add constraint activation_codes_created_by_fkey foreign key (created_by) references android_store.users(id) on delete set null;
alter table android_store.activation_codes drop constraint if exists activation_codes_redeemed_by_fkey;
alter table android_store.activation_codes add constraint activation_codes_redeemed_by_fkey foreign key (redeemed_by) references android_store.users(id) on delete set null;
alter table android_store.subscriptions drop constraint if exists subscriptions_user_id_fkey;
alter table android_store.subscriptions add constraint subscriptions_user_id_fkey foreign key (user_id) references android_store.users(id) on delete cascade;
alter table android_store.applications drop constraint if exists applications_created_by_fkey;
alter table android_store.applications add constraint applications_created_by_fkey foreign key (created_by) references android_store.users(id) on delete set null;
alter table android_store.sources drop constraint if exists sources_created_by_fkey;
alter table android_store.sources add constraint sources_created_by_fkey foreign key (created_by) references android_store.users(id) on delete set null;
alter table android_store.downloads drop constraint if exists downloads_user_id_fkey;
alter table android_store.downloads add constraint downloads_user_id_fkey foreign key (user_id) references android_store.users(id) on delete cascade;
alter table android_store.favorites drop constraint if exists favorites_user_id_fkey;
alter table android_store.favorites add constraint favorites_user_id_fkey foreign key (user_id) references android_store.users(id) on delete cascade;
alter table android_store.notifications drop constraint if exists notifications_user_id_fkey;
alter table android_store.notifications add constraint notifications_user_id_fkey foreign key (user_id) references android_store.users(id) on delete cascade;
alter table android_store.audit_logs drop constraint if exists audit_logs_actor_user_id_fkey;
alter table android_store.audit_logs add constraint audit_logs_actor_user_id_fkey foreign key (actor_user_id) references android_store.users(id) on delete set null;
alter table android_store.security_logs drop constraint if exists security_logs_user_id_fkey;
alter table android_store.security_logs add constraint security_logs_user_id_fkey foreign key (user_id) references android_store.users(id) on delete set null;

alter table android_store.activation_codes drop constraint if exists activation_codes_status_check;
alter table android_store.activation_codes alter column status set default 'available';
update android_store.activation_codes set status='available' where status='unused';
alter table android_store.activation_codes add constraint activation_codes_status_check check (status in ('available','redeemed','revoked','expired'));
alter table android_store.activation_codes add column if not exists starts_at timestamptz;
alter table android_store.subscription_plans add column if not exists active boolean not null default true;

alter table android_store.applications add column if not exists developer text not null default 'Unknown';
alter table android_store.applications add column if not exists icon_url text;
alter table android_store.applications add column if not exists featured boolean not null default false;
alter table android_store.applications add column if not exists published boolean not null default false;

alter table android_store.application_versions add column if not exists file_key text;
update android_store.application_versions set file_key=storage_path where file_key is null;
alter table android_store.application_versions alter column file_key set not null;
alter table android_store.application_versions add column if not exists published boolean not null default false;
alter table android_store.application_versions add column if not exists min_android_sdk integer;

alter table android_store.sources add column if not exists url text;
alter table android_store.sources add column if not exists description text;
alter table android_store.sources add column if not exists icon_url text;
alter table android_store.sources add column if not exists enabled boolean not null default false;
alter table android_store.sources add column if not exists last_synced_at timestamptz;
alter table android_store.sources drop constraint if exists sources_source_type_check;
alter table android_store.sources add constraint sources_source_type_check check (source_type in ('json','fdroid-index','custom-api','manual','repository','url','feed'));

alter table android_store.downloads alter column version_id drop not null;
alter table android_store.downloads add column if not exists application_version_id uuid;
update android_store.downloads set application_version_id=version_id where application_version_id is null;
alter table android_store.downloads add constraint downloads_application_version_id_fkey foreign key (application_version_id) references android_store.application_versions(id) on delete cascade;
alter table android_store.downloads add column if not exists ip inet;

alter table android_store.audit_logs add column if not exists actor_id uuid;
update android_store.audit_logs set actor_id=actor_user_id where actor_id is null;
alter table android_store.audit_logs add column if not exists result text not null default 'success';
alter table android_store.audit_logs add column if not exists metadata jsonb not null default '{}'::jsonb;
update android_store.audit_logs set metadata=details where metadata='{}'::jsonb and details<>'{}'::jsonb;

alter table android_store.security_logs add column if not exists event text;
update android_store.security_logs set event=event_type where event is null;
alter table android_store.security_logs alter column event set not null;
alter table android_store.security_logs add column if not exists ip inet;
alter table android_store.security_logs add column if not exists metadata jsonb not null default '{}'::jsonb;
update android_store.security_logs set metadata=details where metadata='{}'::jsonb and details<>'{}'::jsonb;
alter table android_store.subscriptions add column if not exists updated_at timestamptz not null default now();

do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname='android_store'
  loop
    execute format('alter table android_store.%I enable row level security', t.tablename);
    execute format('revoke all on table android_store.%I from public, anon, authenticated', t.tablename);
    execute format('grant all on table android_store.%I to service_role', t.tablename);
  end loop;
end $$;
grant usage on schema android_store to service_role;

-- Support optional custom subscription plans created from the admin API.
alter table android_store.subscription_plans alter column code
  set default ('custom-' || substr(replace(gen_random_uuid()::text,'-',''),1,12));
alter table android_store.subscription_plans drop constraint if exists subscription_plans_code_check;
alter table android_store.subscription_plans add constraint subscription_plans_code_check
  check (code ~ '^[a-z0-9][a-z0-9_-]{1,63}$');

-- API fields used for activation expiry and optional Android package metadata.
alter table android_store.activation_codes add column if not exists expires_at timestamptz;
alter table android_store.applications alter column package_name drop not null;
