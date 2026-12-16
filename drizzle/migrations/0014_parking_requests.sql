-- Parking: BetterPark payment-request checks. Public writes only through the service-side functions;
-- admins read through RLS; uploads live in the private bucket "parking-uploads".
CREATE TABLE public.parking_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  first_name text NOT NULL, last_name text NOT NULL, email text NOT NULL, phone text,
  case_number text NOT NULL, case_key text NOT NULL,
  license_plate text NOT NULL, plate_country text NOT NULL DEFAULT 'DE',
  location_label text NOT NULL, location_confirmed boolean NOT NULL,
  visit_date date NOT NULL, guest_confirmed boolean NOT NULL,
  entry_at timestamptz NOT NULL, exit_at timestamptz NOT NULL,
  duration_minutes integer, exit_source text NOT NULL CHECK (exit_source IN ('duration','exit','both')),
  violation_at timestamptz, guest_note text,
  file_path text, file_mime text, file_size integer,
  decision text NOT NULL CHECK (decision IN ('eligible','rejected')),
  decision_reasons text[] NOT NULL DEFAULT '{}',
  mail_status text NOT NULL CHECK (mail_status IN ('not_eligible','pending','sending','sent','failed')),
  mail_attempts integer NOT NULL DEFAULT 0,
  mail_key_gen integer NOT NULL DEFAULT 0,
  mail_key_started_at timestamptz,
  mail_claimed_at timestamptz, mail_sent_at timestamptz, mail_provider_id text, mail_error text,
  CONSTRAINT parking_decision_mail_consistent CHECK ((decision = 'rejected') = (mail_status = 'not_eligible')),
  CONSTRAINT parking_sent_has_proof CHECK (mail_status <> 'sent' OR (mail_sent_at IS NOT NULL AND mail_provider_id IS NOT NULL)),
  CONSTRAINT parking_exit_after_entry CHECK (exit_at > entry_at)
);
-- One accepted request per Aktenzeichen, enforced atomically for concurrent submissions.
CREATE UNIQUE INDEX parking_requests_eligible_case_key ON public.parking_requests (case_key) WHERE decision = 'eligible';
CREATE INDEX parking_requests_created_at_idx ON public.parking_requests (created_at DESC, id);

GRANT SELECT ON public.parking_requests TO authenticated;
GRANT ALL ON public.parking_requests TO service_role;
ALTER TABLE public.parking_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins can view parking requests" ON public.parking_requests FOR SELECT TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

-- Rate-limited (existing hourly buckets), atomic insert. Returns status ok | duplicate | rate_limited.
CREATE FUNCTION public.submit_parking_request(p_row jsonb, p_email_key text, p_ip_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _r public.parking_requests; _id uuid; _existing text;
BEGIN
  IF NOT public.u18_take_slot('parking:email:' || p_email_key, 6)
     OR NOT public.u18_take_slot('parking:ip:' || p_ip_key, 30)
     OR NOT public.u18_take_slot('parking:global', 300) THEN
    RETURN jsonb_build_object('status', 'rate_limited');
  END IF;
  _r := jsonb_populate_record(NULL::public.parking_requests, p_row);
  INSERT INTO public.parking_requests (id, first_name, last_name, email, phone, case_number, case_key, license_plate, plate_country,
    location_label, location_confirmed, visit_date, guest_confirmed, entry_at, exit_at, duration_minutes, exit_source, violation_at,
    guest_note, decision, decision_reasons, mail_status)
  VALUES (COALESCE(_r.id, gen_random_uuid()), _r.first_name, _r.last_name, _r.email, _r.phone, _r.case_number, _r.case_key, _r.license_plate,
    COALESCE(_r.plate_country, 'DE'), _r.location_label, _r.location_confirmed, _r.visit_date, _r.guest_confirmed, _r.entry_at, _r.exit_at,
    _r.duration_minutes, _r.exit_source, _r.violation_at, _r.guest_note, _r.decision, COALESCE(_r.decision_reasons, '{}'),
    CASE WHEN _r.decision = 'eligible' THEN 'pending' ELSE 'not_eligible' END)
  ON CONFLICT (case_key) WHERE decision = 'eligible' DO NOTHING
  RETURNING id INTO _id;
  IF _id IS NULL THEN
    SELECT mail_status INTO _existing FROM public.parking_requests WHERE case_key = _r.case_key AND decision = 'eligible';
    RETURN jsonb_build_object('status', 'duplicate', 'mail_status', _existing);
  END IF;
  RETURN jsonb_build_object('status', 'ok', 'id', _id);
END $$;

-- Atomic send claim. Initial send: only 'pending'. Admin resend additionally: 'failed', or a 'sending' claim that
-- went stale; an attempt whose outcome is unclear is only repeated while the provider idempotency key
-- (mail_key_started_at, 23 h) still protects against a second acceptance.
CREATE FUNCTION public.claim_parking_mail(p_id uuid, p_resend boolean)
RETURNS SETOF public.parking_requests LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  UPDATE public.parking_requests SET mail_status = 'sending', mail_attempts = mail_attempts + 1, mail_claimed_at = now(),
    mail_key_started_at = COALESCE(mail_key_started_at, now())
  WHERE id = p_id AND decision = 'eligible' AND mail_sent_at IS NULL AND (
    mail_status = 'pending'
    OR (p_resend AND mail_status = 'failed' AND (mail_key_started_at IS NULL OR mail_key_started_at > now() - interval '23 hours'))
    OR (p_resend AND mail_status = 'sending' AND mail_claimed_at < now() - interval '5 minutes'
        AND mail_key_started_at > now() - interval '23 hours'))
  RETURNING *
$$;

REVOKE EXECUTE ON FUNCTION public.submit_parking_request(jsonb, text, text), public.claim_parking_mail(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_parking_request(jsonb, text, text), public.claim_parking_mail(uuid, boolean) TO service_role;

-- Private uploads: only admins may read (short-lived signed links); writes only by the service-side function.
CREATE POLICY "Admins can view parking uploads" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'parking-uploads' AND (SELECT public.has_role((SELECT auth.uid()), 'admin')));
