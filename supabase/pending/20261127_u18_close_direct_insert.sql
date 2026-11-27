-- Apply ONLY together with/after publishing the frontend that uses submit-u18-form.
-- Closes direct anonymous writes to minors' data; submissions go through the validated function (service_role).
DROP POLICY IF EXISTS "Anyone can submit u18 form" ON public.u18_forms;
REVOKE INSERT, UPDATE, DELETE ON public.u18_forms FROM anon;
REVOKE SELECT ON public.u18_forms FROM anon;
REVOKE INSERT, UPDATE ON public.u18_forms FROM authenticated;
GRANT ALL ON public.u18_forms TO service_role;
