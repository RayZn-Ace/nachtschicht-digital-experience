ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS hold_conflict_last_at timestamptz;
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS hold_conflict_count integer NOT NULL DEFAULT 0;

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