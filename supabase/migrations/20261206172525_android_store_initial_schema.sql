-- Android Store initial schema for the dedicated Supabase project.
-- RLS is enabled on every public table. Client roles receive no direct table grants;
-- the trusted backend must use a server-side database connection or privileged function.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;

CREATE TYPE account_status AS ENUM ('active','suspended','banned');
CREATE TYPE subscription_status AS ENUM ('active','expired','revoked','suspended');
CREATE TYPE code_status AS ENUM ('available','redeemed','expired','revoked');

CREATE TABLE public.users (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), email CITEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, display_name TEXT NOT NULL, status account_status NOT NULL DEFAULT 'active', created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE public.roles (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), name TEXT UNIQUE NOT NULL);
CREATE TABLE public.user_roles (user_id UUID REFERENCES public.users(id) ON DELETE CASCADE, role_id UUID REFERENCES public.roles(id) ON DELETE CASCADE, PRIMARY KEY(user_id, role_id));
CREATE TABLE public.subscription_plans (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), name TEXT UNIQUE NOT NULL, duration_days INTEGER NOT NULL CHECK (duration_days > 0), active BOOLEAN NOT NULL DEFAULT true, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE public.activation_code_batches (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), label TEXT, created_by UUID REFERENCES public.users(id), created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE public.activation_codes (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), code_hash TEXT UNIQUE NOT NULL, plan_id UUID NOT NULL REFERENCES public.subscription_plans(id), batch_id UUID REFERENCES public.activation_code_batches(id), starts_at TIMESTAMPTZ, status code_status NOT NULL DEFAULT 'available', redeemed_by UUID REFERENCES public.users(id), redeemed_at TIMESTAMPTZ, expires_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE public.subscriptions (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE, plan_id UUID NOT NULL REFERENCES public.subscription_plans(id), activation_code_id UUID UNIQUE REFERENCES public.activation_codes(id), status subscription_status NOT NULL DEFAULT 'active', starts_at TIMESTAMPTZ NOT NULL, ends_at TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE public.application_categories (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), name TEXT UNIQUE NOT NULL, slug TEXT UNIQUE NOT NULL);
CREATE TABLE public.applications (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL, developer TEXT NOT NULL, description TEXT NOT NULL, icon_url TEXT, category_id UUID REFERENCES public.application_categories(id), featured BOOLEAN NOT NULL DEFAULT false, published BOOLEAN NOT NULL DEFAULT false, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE public.application_versions (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), application_id UUID NOT NULL REFERENCES public.applications(id) ON DELETE CASCADE, version_name TEXT NOT NULL, version_code INTEGER NOT NULL, file_key TEXT NOT NULL, file_size_bytes BIGINT NOT NULL CHECK(file_size_bytes > 0), sha256 TEXT NOT NULL, min_android_sdk INTEGER, published BOOLEAN NOT NULL DEFAULT false, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE(application_id, version_code));
CREATE TABLE public.application_images (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), application_id UUID NOT NULL REFERENCES public.applications(id) ON DELETE CASCADE, file_url TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0);
CREATE TABLE public.sources (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), name TEXT NOT NULL, url TEXT NOT NULL, source_type TEXT NOT NULL, description TEXT, icon_url TEXT, enabled BOOLEAN NOT NULL DEFAULT false, last_synced_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE public.downloads (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), user_id UUID NOT NULL REFERENCES public.users(id), application_version_id UUID NOT NULL REFERENCES public.application_versions(id), ip INET, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE public.favorites (user_id UUID REFERENCES public.users(id) ON DELETE CASCADE, application_id UUID REFERENCES public.applications(id) ON DELETE CASCADE, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY(user_id, application_id));
CREATE TABLE public.notifications (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), title TEXT NOT NULL, body TEXT NOT NULL, audience TEXT NOT NULL DEFAULT 'all', created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE public.audit_logs (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), actor_id UUID REFERENCES public.users(id), action TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id UUID, result TEXT NOT NULL, metadata JSONB NOT NULL DEFAULT '{}', created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE public.security_logs (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), user_id UUID REFERENCES public.users(id), event TEXT NOT NULL, ip INET, metadata JSONB NOT NULL DEFAULT '{}', created_at TIMESTAMPTZ NOT NULL DEFAULT now());

CREATE INDEX subscriptions_user_active_idx ON public.subscriptions(user_id, status, ends_at);
CREATE INDEX applications_published_idx ON public.applications(published, featured, updated_at DESC);
CREATE INDEX downloads_user_idx ON public.downloads(user_id, created_at DESC);

INSERT INTO public.roles(name) VALUES ('user'), ('admin') ON CONFLICT DO NOTHING;
INSERT INTO public.subscription_plans(name,duration_days) VALUES ('Weekly',7),('Monthly',30),('Annual',365) ON CONFLICT DO NOTHING;

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activation_code_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activation_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.application_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.application_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.application_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.downloads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.favorites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.security_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
