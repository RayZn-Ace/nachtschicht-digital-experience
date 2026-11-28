CREATE OR REPLACE FUNCTION public.ticket_level_taken(p_event_id uuid, p_type_id uuid, p_now timestamptz)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(sum(quantity), 0)::int FROM public.tickets
  WHERE event_id = p_event_id AND (p_type_id IS NULL OR ticket_type_id = p_type_id)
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
  _now := clock_timestamp();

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
  _now := clock_timestamp();
  IF NOT EXISTS (SELECT 1 FROM public.tickets WHERE id = ANY(p_ids) AND status = 'pending') THEN
    RETURN 'noop';
  END IF;
  IF EXISTS (SELECT 1 FROM public.tickets WHERE id = ANY(p_ids) AND status = 'pending') THEN
    FOR _lv IN
      SELECT event_id, ticket_type_id, sum(quantity)::int AS req FROM public.tickets
      WHERE id = ANY(p_ids) AND status = 'pending'

      GROUP BY GROUPING SETS ((event_id), (event_id, ticket_type_id))
    LOOP
      IF _lv.ticket_type_id IS NULL THEN
        SELECT ticket_quantity INTO _limit FROM public.events WHERE id = _lv.event_id;
      ELSE
        SELECT quantity INTO _limit FROM public.ticket_types WHERE id = _lv.ticket_type_id;
      END IF;
      IF COALESCE(_limit, 0) > 0 AND
         public.ticket_level_taken(_lv.event_id, _lv.ticket_type_id, _now)
          - (SELECT COALESCE(sum(quantity), 0) FROM public.tickets
             WHERE id = ANY(p_ids) AND status = 'pending' AND event_id = _lv.event_id
               AND (_lv.ticket_type_id IS NULL OR ticket_type_id = _lv.ticket_type_id)
               AND COALESCE(hold_expires_at, created_at + interval '30 minutes') > _now)
          + _lv.req > _limit THEN
        UPDATE public.tickets SET hold_conflict_at = COALESCE(hold_conflict_at, _now),
          hold_conflict_last_at = _now, hold_conflict_count = hold_conflict_count + 1
          WHERE id = ANY(p_ids) AND status = 'pending';
        RETURN 'conflict';
      END IF;
    END LOOP;
  END IF;
  UPDATE public.tickets SET status = 'confirmed' WHERE id = ANY(p_ids) AND status = 'pending';
  GET DIAGNOSTICS _n = ROW_COUNT;
  RETURN CASE WHEN _n > 0 THEN 'confirmed' ELSE 'noop' END;
END $$;
REVOKE EXECUTE ON FUNCTION public.confirm_ticket_hold(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_ticket_hold(uuid[]) TO service_role;

-- Shortening is event-driven, transactional, and only touches still-valid holds.
CREATE OR REPLACE FUNCTION public.shorten_scarce_ticket_holds(p_event_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _now timestamptz := clock_timestamp(); _limit integer; _event_scarce boolean; _types uuid[];
BEGIN
  SELECT ticket_quantity INTO _limit FROM public.events WHERE id = p_event_id;
  _event_scarce := COALESCE(_limit, 0) > 0
    AND (_limit - public.ticket_level_taken(p_event_id, NULL, _now))::bigint * 10 < _limit;
  SELECT COALESCE(array_agg(id), '{}'::uuid[]) INTO _types FROM public.ticket_types
    WHERE event_id = p_event_id AND quantity > 0
      AND (quantity - public.ticket_level_taken(p_event_id, id, _now))::bigint * 10 < quantity;
  UPDATE public.tickets SET hold_expires_at = LEAST(
      COALESCE(hold_expires_at, created_at + interval '30 minutes'), created_at + interval '20 minutes')
    WHERE event_id = p_event_id AND status = 'pending'
      AND COALESCE(hold_expires_at, created_at + interval '30 minutes') > _now
      AND COALESCE(hold_expires_at, created_at + interval '30 minutes') > created_at + interval '20 minutes'
      AND (_event_scarce OR ticket_type_id = ANY(_types));
END $$;
REVOKE EXECUTE ON FUNCTION public.shorten_scarce_ticket_holds(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shorten_scarce_ticket_holds(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.ticket_limit_hold_trigger()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_TABLE_NAME = 'ticket_types' THEN
    -- Category UPDATE already owns its row. NOWAIT avoids a reversed-lock deadlock
    -- with checkout/confirmation; a concurrent edit fails atomically and can be retried.
    PERFORM 1 FROM public.events WHERE id = NEW.event_id FOR UPDATE NOWAIT;
    PERFORM public.shorten_scarce_ticket_holds(NEW.event_id);
  ELSE
    -- Event UPDATE already owns the same row lock as reserve/confirm.
    PERFORM public.shorten_scarce_ticket_holds(NEW.id);
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.ticket_limit_hold_trigger() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER ticket_type_limit_shortens_holds AFTER UPDATE OF quantity ON public.ticket_types
FOR EACH ROW WHEN (OLD.quantity IS DISTINCT FROM NEW.quantity)
EXECUTE FUNCTION public.ticket_limit_hold_trigger();
CREATE TRIGGER event_limit_shortens_holds AFTER UPDATE OF ticket_quantity ON public.events
FOR EACH ROW WHEN (OLD.ticket_quantity IS DISTINCT FROM NEW.ticket_quantity)
EXECUTE FUNCTION public.ticket_limit_hold_trigger();

-- Public, read-only aggregates for published events and public active categories only.
-- No buyer, order, ticket ID, token, or payment reference is returned.
CREATE OR REPLACE FUNCTION public.get_ticket_availability(p_event_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE _now timestamptz := statement_timestamp(); _limit integer; _taken integer;
  _remaining integer; _types jsonb; _next timestamptz;
BEGIN
  SELECT ticket_quantity INTO _limit FROM public.events
    WHERE id = p_event_id AND is_published = true;
  IF NOT FOUND THEN RETURN NULL; END IF;
  _taken := public.ticket_level_taken(p_event_id, NULL, _now);
  _remaining := CASE WHEN COALESCE(_limit, 0) > 0 THEN GREATEST(0, _limit - _taken) ELSE NULL END;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', id, 'remaining',
    CASE WHEN quantity > 0 THEN LEAST(GREATEST(0, quantity - public.ticket_level_taken(p_event_id, id, _now)), _remaining)
         ELSE _remaining END)), '[]'::jsonb) INTO _types
    FROM public.ticket_types WHERE event_id = p_event_id AND is_active AND is_public;
  SELECT min(COALESCE(hold_expires_at, created_at + interval '30 minutes')) INTO _next
    FROM public.tickets WHERE event_id = p_event_id AND status = 'pending'
      AND COALESCE(hold_expires_at, created_at + interval '30 minutes') > _now;
  RETURN jsonb_build_object('event_id', p_event_id, 'remaining', _remaining,
    'types', _types, 'as_of', _now, 'next_expiry', _next);
END $$;
REVOKE EXECUTE ON FUNCTION public.get_ticket_availability(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_ticket_availability(uuid) TO anon, authenticated, service_role;
