ALTER TABLE public.u18_forms ADD COLUMN IF NOT EXISTS access_token_hash text;
ALTER TABLE public.u18_forms ADD COLUMN IF NOT EXISTS email_send_count integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.u18_rate_buckets (
  bucket text PRIMARY KEY,
  window_start timestamptz NOT NULL DEFAULT now(),
  hits integer NOT NULL DEFAULT 0
);
GRANT ALL ON public.u18_rate_buckets TO service_role;
ALTER TABLE public.u18_rate_buckets ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.u18_take_slot(p_bucket text, p_limit integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _hits integer;
BEGIN
  INSERT INTO public.u18_rate_buckets AS b (bucket, window_start, hits)
  VALUES (p_bucket, now(), 1)
  ON CONFLICT (bucket) DO UPDATE SET
    hits = CASE WHEN b.window_start < now() - interval '1 hour' THEN 1 ELSE b.hits + 1 END,
    window_start = CASE WHEN b.window_start < now() - interval '1 hour' THEN now() ELSE b.window_start END
  RETURNING hits INTO _hits;
  RETURN _hits <= p_limit;
END $$;

CREATE OR REPLACE FUNCTION public.submit_u18_form(p_row jsonb, p_email_key text, p_ip_key text, p_token_hash text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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
END $$;

CREATE OR REPLACE FUNCTION public.claim_u18_email_send(p_id uuid, p_max integer)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH u AS (
    UPDATE public.u18_forms SET email_send_count = email_send_count + 1
    WHERE id = p_id AND email_send_count < p_max RETURNING 1)
  SELECT EXISTS (SELECT 1 FROM u)
$$;

REVOKE EXECUTE ON FUNCTION public.u18_take_slot(text, integer) FROM public, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.submit_u18_form(jsonb, text, text, text) FROM public, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.claim_u18_email_send(uuid, integer) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.u18_take_slot(text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.submit_u18_form(jsonb, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_u18_email_send(uuid, integer) TO service_role;