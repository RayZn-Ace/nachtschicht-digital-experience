-- Kostenschutz (31.12.2026): verteilte, atomare Zähler vor kostenwirksamer Arbeit. Rein additiv.
-- Zähler speichern nur Dienstname, Art der Grenze und einen SHA-256-Hash (keine IP, keine E-Mail im Klartext).
CREATE TABLE public.cost_guard_buckets (
  bucket text PRIMARY KEY,
  window_start timestamptz NOT NULL DEFAULT now(),
  hits integer NOT NULL DEFAULT 0
);
ALTER TABLE public.cost_guard_buckets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cost_guard_buckets FROM PUBLIC, anon, authenticated;

-- Betriebsschalter und Grenzwert-Overrides ohne neues Deployment.
-- key = '<dienst>' (enabled=false stoppt nur diesen Dienst) oder '<dienst>:<scope>:<fenster_sekunden>' (max_hits ersetzt den Codewert).
CREATE TABLE public.cost_guard_limits (
  key text PRIMARY KEY,
  max_hits integer CHECK (max_hits IS NULL OR max_hits >= 0),
  enabled boolean NOT NULL DEFAULT true,
  note text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.cost_guard_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cost_guard_limits FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cost_guard_limits TO authenticated;
CREATE POLICY "Admins manage cost guard limits" ON public.cost_guard_limits FOR ALL TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'))) WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

-- Datensparsame Auffälligkeiten: je Dienst, Grenzart und Tag eine Zeile mit Anzahl abgelehnter Anfragen.
CREATE TABLE public.cost_guard_alerts (
  service text NOT NULL,
  scope text NOT NULL,
  day date NOT NULL,
  hits integer NOT NULL DEFAULT 0,
  first_at timestamptz NOT NULL DEFAULT now(),
  last_at timestamptz NOT NULL DEFAULT now(),
  notified_at timestamptz,
  PRIMARY KEY (service, scope, day)
);
ALTER TABLE public.cost_guard_alerts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cost_guard_alerts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.cost_guard_alerts TO authenticated;
CREATE POLICY "Admins read cost guard alerts" ON public.cost_guard_alerts FOR SELECT TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

-- p_slots: [{"scope":"ip","key":"<hash>","limit":10,"window":60,"alert":false}, ...] in Prüfreihenfolge
-- (erst Anrufer/Ziel, dann Dienstkontingente: ein einzelner blockierter Anrufer verbraucht kein Dienstkontingent).
CREATE FUNCTION public.cost_guard_take(p_service text, p_slots jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _s jsonb; _scope text; _win integer; _limit integer; _ovr integer; _hits integer; _start timestamptz;
  _notified timestamptz; _notify boolean := false; _retry integer;
BEGIN
  IF p_service IS NULL OR p_service !~ '^[a-z0-9_-]{1,40}$' OR jsonb_typeof(p_slots) <> 'array' OR jsonb_array_length(p_slots) > 12 THEN
    RAISE EXCEPTION 'invalid_slots';
  END IF;
  IF EXISTS (SELECT 1 FROM public.cost_guard_limits WHERE key = p_service AND NOT enabled) THEN
    RETURN jsonb_build_object('ok', false, 'scope', 'disabled', 'retry_after', 3600, 'notify', false);
  END IF;
  FOR _s IN SELECT * FROM jsonb_array_elements(p_slots) LOOP
    _scope := _s->>'scope'; _win := (_s->>'window')::integer; _limit := (_s->>'limit')::integer;
    IF _scope !~ '^[a-z0-9_]{1,24}$' OR _win NOT BETWEEN 1 AND 2764800 OR _limit < 0 THEN RAISE EXCEPTION 'invalid_slot'; END IF;
    SELECT max_hits INTO _ovr FROM public.cost_guard_limits WHERE key = p_service || ':' || _scope || ':' || _win AND enabled;
    _limit := COALESCE(_ovr, _limit);
    INSERT INTO public.cost_guard_buckets AS b (bucket, window_start, hits)
    VALUES (p_service || ':' || _scope || ':' || _win || ':' || left(COALESCE(_s->>'key', ''), 64), now(), 1)
    ON CONFLICT (bucket) DO UPDATE SET
      hits = CASE WHEN b.window_start <= now() - make_interval(secs => _win) THEN 1 ELSE b.hits + 1 END,
      window_start = CASE WHEN b.window_start <= now() - make_interval(secs => _win) THEN now() ELSE b.window_start END
    RETURNING hits, window_start INTO _hits, _start;
    IF _hits > _limit THEN
      INSERT INTO public.cost_guard_alerts AS a (service, scope, day, hits) VALUES (p_service, _scope, (now() AT TIME ZONE 'UTC')::date, 1)
      ON CONFLICT (service, scope, day) DO UPDATE SET hits = a.hits + 1, last_at = now()
      RETURNING notified_at INTO _notified;
      IF COALESCE((_s->>'alert')::boolean, false) AND _notified IS NULL THEN
        UPDATE public.cost_guard_alerts SET notified_at = now()
          WHERE service = p_service AND scope = _scope AND day = (now() AT TIME ZONE 'UTC')::date AND notified_at IS NULL;
        _notify := FOUND;
      END IF;
      _retry := GREATEST(1, CEIL(EXTRACT(EPOCH FROM (_start + make_interval(secs => _win) - now())))::integer);
      RETURN jsonb_build_object('ok', false, 'scope', _scope, 'retry_after', _retry, 'notify', _notify);
    END IF;
  END LOOP;
  -- Gelegentliche Bereinigung abgelaufener Zähler (längstes Fenster: 32 Tage).
  IF random() < 0.01 THEN DELETE FROM public.cost_guard_buckets WHERE window_start < now() - interval '33 days'; END IF;
  RETURN jsonb_build_object('ok', true);
END $$;
REVOKE ALL ON FUNCTION public.cost_guard_take(text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cost_guard_take(text, jsonb) TO service_role;

CREATE FUNCTION public.cost_guard_hash(p text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS
$$ SELECT left(encode(sha256(convert_to(COALESCE(p, ''), 'UTF8')), 'hex'), 40) $$;

-- Rolle und Herkunft einer Data-API-Anfrage (leer bei internem SQL, z. B. Migrationen).
CREATE FUNCTION public.cost_guard_request_role() RETURNS text LANGUAGE sql STABLE SET search_path TO 'public' AS $$
  SELECT COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb->>'role', NULLIF(current_setting('request.jwt.claim.role', true), ''))
$$;
CREATE FUNCTION public.cost_guard_request_origin() RETURNS text LANGUAGE plpgsql STABLE SET search_path TO 'public' AS $$
DECLARE _h jsonb;
BEGIN
  _h := NULLIF(current_setting('request.headers', true), '')::jsonb;
  RETURN NULLIF(btrim(COALESCE(NULLIF(_h->>'cf-connecting-ip', ''), split_part(COALESCE(_h->>'x-forwarded-for', ''), ',', 1))), '');
EXCEPTION WHEN others THEN RETURN NULL;
END $$;

-- Öffentliche Formulare, die direkt über die Data API schreiben (auch Bestandsclients):
-- TG_ARGV = Dienst, E-Mail-Spalte, je Ziel/Stunde, je Herkunft/Stunde, gesamt/Stunde, gesamt/Tag.
-- Admins, Serverfunktionen und internes SQL sind ausgenommen.
CREATE FUNCTION public.cost_guard_form_insert() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _role text := public.cost_guard_request_role(); _slots jsonb := '[]'::jsonb; _mail text; _ip text; _r jsonb;
BEGIN
  IF _role IS NULL OR _role NOT IN ('anon', 'authenticated') THEN RETURN NEW; END IF;
  IF _role = 'authenticated' AND public.has_role(auth.uid(), 'admin') THEN RETURN NEW; END IF;
  _mail := NULLIF(lower(btrim(COALESCE(to_jsonb(NEW)->>TG_ARGV[1], ''))), '');
  _ip := public.cost_guard_request_origin();
  IF _mail IS NOT NULL THEN
    _slots := _slots || jsonb_build_object('scope', 'target', 'key', public.cost_guard_hash(_mail), 'limit', TG_ARGV[2]::int, 'window', 3600);
  END IF;
  IF _ip IS NOT NULL THEN
    _slots := _slots || jsonb_build_object('scope', 'origin', 'key', public.cost_guard_hash(_ip), 'limit', TG_ARGV[3]::int, 'window', 3600);
  END IF;
  _slots := _slots || jsonb_build_object('scope', 'service', 'limit', TG_ARGV[4]::int, 'window', 3600)
                   || jsonb_build_object('scope', 'service', 'limit', TG_ARGV[5]::int, 'window', 86400);
  _r := public.cost_guard_take(TG_ARGV[0], _slots);
  IF NOT (_r->>'ok')::boolean THEN
    RAISE EXCEPTION 'rate_limited' USING ERRCODE = 'P0001', HINT = 'Zu viele Anfragen. Bitte später erneut versuchen.';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.cost_guard_form_insert() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER cost_guard_job_applications BEFORE INSERT ON public.job_applications
  FOR EACH ROW EXECUTE FUNCTION public.cost_guard_form_insert('form_jobs', 'email', '3', '10', '60', '300');
CREATE TRIGGER cost_guard_reservations BEFORE INSERT ON public.reservations
  FOR EACH ROW EXECUTE FUNCTION public.cost_guard_form_insert('form_reservation', 'email', '3', '10', '60', '300');
CREATE TRIGGER cost_guard_lost_and_found BEFORE INSERT ON public.lost_and_found
  FOR EACH ROW EXECUTE FUNCTION public.cost_guard_form_insert('form_lostfound', 'email', '5', '20', '100', '500');
CREATE TRIGGER cost_guard_newsletter_subscribers BEFORE INSERT ON public.newsletter_subscribers
  FOR EACH ROW EXECUTE FUNCTION public.cost_guard_form_insert('form_newsletter', 'email', '5', '30', '400', '3000');

-- Direkte Speicher-Uploads (Bewerbungsfoto ohne Konto, eigenes Profilbild): Mengenobergrenze in der Upload-Regel.
-- Über die Data API (/rpc) aufgerufen zählt die Funktion nicht und erlaubt nichts.
CREATE FUNCTION public.cost_guard_storage_slot(p_kind text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER COST 100000 SET search_path TO 'public' AS $$
DECLARE _r jsonb; _uid uuid;
BEGIN
  IF COALESCE(current_setting('request.path', true), '') LIKE '/rpc/%' THEN RETURN false; END IF;
  IF p_kind = 'applicant_upload' THEN
    _r := public.cost_guard_take('upload_applicant', '[{"scope":"service","limit":60,"window":3600,"alert":true},{"scope":"service","limit":300,"window":86400,"alert":true}]'::jsonb);
  ELSIF p_kind = 'avatar_upload' THEN
    _uid := auth.uid();
    IF _uid IS NULL THEN RETURN false; END IF;
    _r := public.cost_guard_take('upload_avatar', jsonb_build_array(
      jsonb_build_object('scope', 'user', 'key', public.cost_guard_hash(_uid::text), 'limit', 20, 'window', 86400),
      jsonb_build_object('scope', 'service', 'limit', 500, 'window', 86400, 'alert', true)));
  ELSE
    RETURN false;
  END IF;
  RETURN (_r->>'ok')::boolean;
END $$;
REVOKE ALL ON FUNCTION public.cost_guard_storage_slot(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cost_guard_storage_slot(text) TO anon, authenticated, service_role;

DROP POLICY "Anyone can upload applicant photos" ON storage.objects;
CREATE POLICY "Anyone can upload applicant photos" ON storage.objects FOR INSERT TO anon, authenticated
  WITH CHECK ((bucket_id = 'avatars'::text) AND ((storage.foldername(name))[1] = 'applicants'::text) AND (array_length(storage.foldername(name), 1) = 1)
    AND (lower(storage.extension(name)) = ANY (ARRAY['jpg'::text, 'jpeg'::text, 'png'::text, 'webp'::text, 'heic'::text, 'gif'::text]))
    AND (NOT (owner IS DISTINCT FROM auth.uid())) AND public.cost_guard_storage_slot('applicant_upload'));
DROP POLICY "Users can upload own avatar" ON storage.objects;
CREATE POLICY "Users can upload own avatar" ON storage.objects FOR INSERT TO public
  WITH CHECK ((bucket_id = 'avatars'::text) AND ((storage.foldername(name))[1] = (auth.uid())::text) AND public.cost_guard_storage_slot('avatar_upload'));
REVOKE ALL ON FUNCTION public.cost_guard_hash(text), public.cost_guard_request_role(), public.cost_guard_request_origin() FROM PUBLIC, anon, authenticated;
