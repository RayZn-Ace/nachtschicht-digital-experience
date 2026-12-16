-- The database grants new public tables to anon/authenticated by default (incl. TRUNCATE, which RLS does not cover).
REVOKE ALL ON public.parking_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.parking_requests TO authenticated;