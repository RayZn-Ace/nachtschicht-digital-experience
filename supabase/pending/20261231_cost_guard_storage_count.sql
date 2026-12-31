-- Die Upload-Regel wird vom Speicherdienst nur als Rechteprobe in einer zurückgerollten Transaktion ausgewertet;
-- ein schreibender Zähler ginge dabei verloren. Deshalb zählt die Regel jetzt lesend die tatsächlich gespeicherten Dateien.
CREATE OR REPLACE FUNCTION public.cost_guard_storage_slot(p_kind text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER COST 100000 SET search_path TO 'public', 'storage' AS $$
DECLARE _uid uuid; _svc text; _hour integer; _day integer; _own integer;
  _lim_h integer; _lim_d integer; _lim_u integer;
BEGIN
  IF COALESCE(current_setting('request.path', true), '') LIKE '/rpc/%' THEN RETURN false; END IF;
  IF p_kind = 'applicant_upload' THEN _svc := 'upload_applicant'; _lim_h := 60; _lim_d := 300;
  ELSIF p_kind = 'avatar_upload' THEN _svc := 'upload_avatar'; _lim_d := 500; _lim_u := 20;
    _uid := auth.uid();
    IF _uid IS NULL THEN RETURN false; END IF;
  ELSE RETURN false;
  END IF;
  IF EXISTS (SELECT 1 FROM public.cost_guard_limits WHERE key = _svc AND NOT enabled) THEN RETURN false; END IF;
  _lim_h := COALESCE((SELECT max_hits FROM public.cost_guard_limits WHERE key = _svc || ':service:3600' AND enabled), _lim_h);
  _lim_d := COALESCE((SELECT max_hits FROM public.cost_guard_limits WHERE key = _svc || ':service:86400' AND enabled), _lim_d);
  _lim_u := COALESCE((SELECT max_hits FROM public.cost_guard_limits WHERE key = _svc || ':user:86400' AND enabled), _lim_u);
  IF p_kind = 'applicant_upload' THEN
    SELECT count(*) FILTER (WHERE created_at > now() - interval '1 hour'), count(*) INTO _hour, _day
      FROM storage.objects WHERE bucket_id = 'avatars' AND name LIKE 'applicants/%' AND created_at > now() - interval '1 day';
    RETURN _hour < _lim_h AND _day < _lim_d;
  END IF;
  SELECT count(*), count(*) FILTER (WHERE name LIKE _uid::text || '/%') INTO _day, _own
    FROM storage.objects WHERE bucket_id = 'avatars' AND name NOT LIKE 'applicants/%' AND created_at > now() - interval '1 day';
  RETURN _day < _lim_d AND _own < _lim_u;
END $$;
REVOKE ALL ON FUNCTION public.cost_guard_storage_slot(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cost_guard_storage_slot(text) TO anon, authenticated, service_role;
