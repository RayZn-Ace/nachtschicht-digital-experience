DROP POLICY IF EXISTS "Anyone can submit u18 form" ON public.u18_forms;
REVOKE ALL ON public.u18_forms FROM anon;
REVOKE INSERT, UPDATE ON public.u18_forms FROM authenticated;
GRANT ALL ON public.u18_forms TO service_role;