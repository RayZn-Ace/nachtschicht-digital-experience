-- Read-only snapshot of the ACTIVE production definitions (2026-11-28, HEAD 6875656) relevant to U18 access.
-- Used only by the isolated loopback PostgreSQL test; never applied to the app database.
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
CREATE TABLE public.events(id uuid PRIMARY KEY DEFAULT gen_random_uuid());
CREATE TABLE public.user_roles(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, role text NOT NULL);
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.u18_forms (id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY, event_id uuid REFERENCES public.events(id), event_title text NOT NULL, event_date timestamp with time zone, parent_name text NOT NULL, parent_address text NOT NULL, parent_country text NOT NULL DEFAULT 'Deutschland'::text, parent_phone text NOT NULL, parent_birthday date NOT NULL, minor_name text NOT NULL, minor_address text NOT NULL, minor_country text NOT NULL DEFAULT 'Deutschland'::text, minor_phone text NOT NULL, minor_birthday date NOT NULL, supervisor_name text, supervisor_address text, supervisor_country text, supervisor_email text, supervisor_phone text, supervisor_birthday date, email text NOT NULL, has_signature boolean NOT NULL DEFAULT false, accept_newsletter boolean NOT NULL DEFAULT false, created_at timestamp with time zone NOT NULL DEFAULT now(), parent_zip text DEFAULT ''::text, parent_city text DEFAULT ''::text, minor_zip text DEFAULT ''::text, minor_city text DEFAULT ''::text, supervisor_zip text, supervisor_city text, has_supervisor_signature boolean NOT NULL DEFAULT false, parent_signature text, supervisor_signature text, access_token_hash text, email_send_count integer NOT NULL DEFAULT 0);
CREATE TABLE public.u18_rate_buckets (bucket text PRIMARY KEY, window_start timestamp with time zone DEFAULT now(), hits integer DEFAULT 0);
ALTER TABLE public.u18_forms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.u18_rate_buckets ENABLE ROW LEVEL SECURITY;
-- Active grants (live aclexplode re-read 2026-11-28 16:00 UTC, PostgreSQL 17): anon none; authenticated SELECT, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN on u18_forms; none on u18_rate_buckets.
GRANT SELECT, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON public.u18_forms TO authenticated;
GRANT ALL ON public.u18_forms, public.u18_rate_buckets TO service_role;

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role::text = _role
  )
$function$;
CREATE OR REPLACE FUNCTION public.u18_take_slot(p_bucket text, p_limit integer) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _hits integer;
BEGIN
  INSERT INTO public.u18_rate_buckets AS b (bucket, window_start, hits)
  VALUES (p_bucket, now(), 1)
  ON CONFLICT (bucket) DO UPDATE SET
    hits = CASE WHEN b.window_start < now() - interval '1 hour' THEN 1 ELSE b.hits + 1 END,
    window_start = CASE WHEN b.window_start < now() - interval '1 hour' THEN now() ELSE b.window_start END
  RETURNING hits INTO _hits;
  RETURN _hits <= p_limit;
END $function$;
CREATE OR REPLACE FUNCTION public.submit_u18_form(p_row jsonb, p_email_key text, p_ip_key text, p_token_hash text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _id uuid := gen_random_uuid(); _r public.u18_forms;
BEGIN
  IF NOT public.u18_take_slot('email:' || p_email_key, 5)
     OR NOT public.u18_take_slot('ip:' || p_ip_key, 120)
     OR NOT public.u18_take_slot('global', 1500) THEN
    RAISE EXCEPTION 'rate_limited' USING ERRCODE = 'P0001';
  END IF;
  _r := jsonb_populate_record(NULL::public.u18_forms, p_row);
  INSERT INTO public.u18_forms (
    id, event_id, event_title, event_date, parent_name, parent_address, parent_zip, parent_city, parent_country,
    parent_phone, parent_birthday, minor_name, minor_address, minor_zip, minor_city, minor_country, minor_phone,
    minor_birthday, supervisor_name, supervisor_address, supervisor_zip, supervisor_city, supervisor_country,
    supervisor_email, supervisor_phone, supervisor_birthday, email, has_signature, has_supervisor_signature,
    accept_newsletter, parent_signature, supervisor_signature, access_token_hash)
  VALUES (
    _id, _r.event_id, _r.event_title, _r.event_date, _r.parent_name, _r.parent_address, _r.parent_zip, _r.parent_city, _r.parent_country,
    _r.parent_phone, _r.parent_birthday, _r.minor_name, _r.minor_address, _r.minor_zip, _r.minor_city, _r.minor_country, _r.minor_phone,
    _r.minor_birthday, _r.supervisor_name, _r.supervisor_address, _r.supervisor_zip, _r.supervisor_city, _r.supervisor_country,
    _r.supervisor_email, _r.supervisor_phone, _r.supervisor_birthday, _r.email, COALESCE(_r.has_signature, false), COALESCE(_r.has_supervisor_signature, false),
    COALESCE(_r.accept_newsletter, false), _r.parent_signature, _r.supervisor_signature, p_token_hash);
  RETURN _id;
END $function$;
-- Active function grants: has_role to anon/authenticated/service_role; U18 functions service_role only.
REVOKE EXECUTE ON FUNCTION public.u18_take_slot(text,integer), public.submit_u18_form(jsonb,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.u18_take_slot(text,integer), public.submit_u18_form(jsonb,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.has_role(uuid,text) TO anon, authenticated, service_role;

-- Active policies (verbatim from pg_policies).
CREATE POLICY "Admins can delete u18 forms" ON public.u18_forms AS PERMISSIVE FOR DELETE TO public USING (has_role(auth.uid(), 'admin'::text));
CREATE POLICY "Admins can view u18 forms" ON public.u18_forms AS PERMISSIVE FOR SELECT TO public USING (has_role(auth.uid(), 'admin'::text));
CREATE POLICY "Anyone can submit u18 form" ON public.u18_forms AS PERMISSIVE FOR INSERT TO anon,authenticated WITH CHECK (((event_id IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM events e
  WHERE (e.id = u18_forms.event_id))) AND ((length(COALESCE(parent_name, ''::text)) >= 1) AND (length(COALESCE(parent_name, ''::text)) <= 200)) AND ((length(COALESCE(minor_name, ''::text)) >= 1) AND (length(COALESCE(minor_name, ''::text)) <= 200)) AND (length(COALESCE(email, ''::text)) <= 255) AND ((email IS NULL) OR (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'::text))));
