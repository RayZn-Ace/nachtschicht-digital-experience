-- ROLLOUT STEP 3 – apply only after (1) frontend is published and (2) generate-u18-pdf is deployed.
-- Closes direct writes to minors' data; submissions go only through submit-u18-form (service_role RPC).
-- Admins keep SELECT/DELETE through their existing has_role('admin') policies.
DROP POLICY IF EXISTS "Anyone can submit u18 form" ON public.u18_forms;
REVOKE ALL ON public.u18_forms FROM anon;
REVOKE INSERT, UPDATE ON public.u18_forms FROM authenticated;
GRANT ALL ON public.u18_forms TO service_role;
-- Rollback (only in an emergency, reopens the critical finding):
-- CREATE POLICY "Anyone can submit u18 form" ON public.u18_forms FOR INSERT TO anon, authenticated WITH CHECK (true);
-- GRANT INSERT ON public.u18_forms TO anon, authenticated;
