ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS hold_expires_at timestamptz;
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS hold_conflict_at timestamptz;
UPDATE public.tickets SET hold_expires_at = created_at + interval '30 minutes'
  WHERE status = 'pending' AND hold_expires_at IS NULL;
CREATE INDEX IF NOT EXISTS tickets_event_status_idx ON public.tickets (event_id, status);
CREATE INDEX IF NOT EXISTS tickets_type_status_idx ON public.tickets (ticket_type_id, status);

CREATE OR REPLACE FUNCTION public.ticket_level_taken(p_event_id uuid, p_type_id uuid, p_now timestamptz)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(sum(quantity), 0)::int FROM public.tickets
  WHERE (CASE WHEN p_type_id IS NULL THEN event_id = p_event_id ELSE ticket_type_id = p_type_id END)
    AND (status IN ('confirmed','paid')
      OR (status = 'pending' AND COALESCE(hold_expires_at, created_at + interval '30 minutes') > p_now))
$$;

CREATE OR REPLACE FUNCTION public.reserve_ticket_hold(p_event_id uuid, p_rows jsonb, p_status text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _now timestamptz := clock_timestamp();
  _ev record; _lv record; _req int; _left int; _taken int;
  _scarce_types uuid[] := '{}'; _event_scarce boolean := false;
  _expires timestamptz; _ids uuid[];
BEGIN
  IF p_status NOT IN ('pending','confirmed') THEN RAISE EXCEPTION 'invalid_status'; END IF;
  IF jsonb_typeof(p_rows) <> 'array' OR jsonb_array_length(p_rows) NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'invalid_rows';
  END IF;
  SELECT id, title, ticket_quantity INTO _ev FROM public.events WHERE id = p_event_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'event_not_found'; END IF;

  -- category level
  FOR _lv IN
    SELECT t.id, t.name, t.quantity, t.event_id, t.is_active, sum(COALESCE((r->>'quantity')::int, 1))::int AS req
    FROM jsonb_array_elements(p_rows) r
    JOIN public.ticket_types t ON t.id = NULLIF(r->>'ticket_type_id','')::uuid
    GROUP BY t.id, t.name, t.quantity, t.event_id, t.is_active
  LOOP
    IF _lv.event_id <> p_event_id OR NOT _lv.is_active THEN
      RETURN jsonb_build_object('ok', false, 'name', _lv.name, 'left', 0);
    END IF;
    IF _lv.quantity > 0 THEN
      _taken := public.ticket_level_taken(p_event_id, _lv.id, _now);
      _left := _lv.quantity - _taken;
      IF _lv.req > _left THEN RETURN jsonb_build_object('ok', false, 'name', _lv.name, 'left', GREATEST(_left, 0)); END IF;
      IF (_left - _lv.req) * 10 < _lv.quantity THEN _scarce_types := _scarce_types || _lv.id; END IF;
    END IF;
  END LOOP;

  -- event level
  SELECT sum(COALESCE((r->>'quantity')::int, 1))::int INTO _req FROM jsonb_array_elements(p_rows) r;
  IF COALESCE(_ev.ticket_quantity, 0) > 0 THEN
    _taken := public.ticket_level_taken(p_event_id, NULL, _now);
    _left := _ev.ticket_quantity - _taken;
    IF _req > _left THEN RETURN jsonb_build_object('ok', false, 'name', _ev.title, 'left', GREATEST(_left, 0)); END IF;
    _event_scarce := (_left - _req) * 10 < _ev.ticket_quantity;
  END IF;

  IF p_status = 'pending' THEN
    _expires := _now + CASE WHEN _event_scarce OR cardinality(_scarce_types) > 0
      THEN interval '20 minutes' ELSE interval '30 minutes' END;
  END IF;

  WITH ins AS (
    INSERT INTO public.tickets (event_id, user_id, buyer_email, buyer_name, buyer_phone, discount_code_id,
      status, ticket_type_id, quantity, total_price, fee_amount, qr_code, created_at, hold_expires_at)
    SELECT p_event_id, x.user_id, x.buyer_email, x.buyer_name, x.buyer_phone, x.discount_code_id,
      p_status, x.ticket_type_id, COALESCE(x.quantity, 1), x.total_price, COALESCE(x.fee_amount, 0), x.qr_code,
      _now, _expires
    FROM jsonb_populate_recordset(NULL::public.tickets, p_rows) x
    RETURNING id)
  SELECT array_agg(id) INTO _ids FROM ins;

  -- Shorten (never extend) other open holds in levels that are now scarce
  UPDATE public.tickets SET hold_expires_at = LEAST(hold_expires_at, created_at + interval '20 minutes')
  WHERE status = 'pending' AND hold_expires_at > _now
    AND hold_expires_at > created_at + interval '20 minutes'
    AND ((_event_scarce AND event_id = p_event_id) OR ticket_type_id = ANY(_scarce_types));

  RETURN jsonb_build_object('ok', true, 'ids', to_jsonb(_ids), 'hold_expires_at', _expires,
    'scarce', _event_scarce OR cardinality(_scarce_types) > 0);
END $$;

CREATE OR REPLACE FUNCTION public.confirm_ticket_hold(p_ids uuid[])
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _now timestamptz := clock_timestamp(); _ev uuid; _lv record; _limit int; _n int;
BEGIN
  IF cardinality(p_ids) NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'invalid_ids'; END IF;
  FOR _ev IN SELECT DISTINCT event_id FROM public.tickets WHERE id = ANY(p_ids) ORDER BY 1 LOOP
    PERFORM 1 FROM public.events WHERE id = _ev FOR UPDATE;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM public.tickets WHERE id = ANY(p_ids) AND status = 'pending') THEN
    RETURN 'noop';
  END IF;
  -- Expired holds need free capacity again (they are no longer counted)
  IF EXISTS (SELECT 1 FROM public.tickets WHERE id = ANY(p_ids) AND status = 'pending'
             AND COALESCE(hold_expires_at, created_at + interval '30 minutes') <= _now) THEN
    FOR _lv IN
      SELECT event_id, ticket_type_id, sum(quantity)::int AS req FROM public.tickets
      WHERE id = ANY(p_ids) AND status = 'pending'
        AND COALESCE(hold_expires_at, created_at + interval '30 minutes') <= _now
      GROUP BY GROUPING SETS ((event_id), (event_id, ticket_type_id))
    LOOP
      IF _lv.ticket_type_id IS NULL THEN
        SELECT ticket_quantity INTO _limit FROM public.events WHERE id = _lv.event_id;
      ELSE
        SELECT quantity INTO _limit FROM public.ticket_types WHERE id = _lv.ticket_type_id;
      END IF;
      IF COALESCE(_limit, 0) > 0 AND
         public.ticket_level_taken(_lv.event_id, _lv.ticket_type_id, _now) + _lv.req > _limit THEN
        UPDATE public.tickets SET hold_conflict_at = COALESCE(hold_conflict_at, _now)
          WHERE id = ANY(p_ids) AND status = 'pending';
        RETURN 'conflict';
      END IF;
    END LOOP;
  END IF;
  UPDATE public.tickets SET status = 'confirmed' WHERE id = ANY(p_ids) AND status = 'pending';
  GET DIAGNOSTICS _n = ROW_COUNT;
  RETURN CASE WHEN _n > 0 THEN 'confirmed' ELSE 'noop' END;
END $$;

REVOKE EXECUTE ON FUNCTION public.ticket_level_taken(uuid, uuid, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.reserve_ticket_hold(uuid, jsonb, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.confirm_ticket_hold(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ticket_level_taken(uuid, uuid, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.reserve_ticket_hold(uuid, jsonb, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.confirm_ticket_hold(uuid[]) TO service_role;