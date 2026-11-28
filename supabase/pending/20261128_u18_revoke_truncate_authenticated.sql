-- Signed-in app users never need to empty the whole U18 table; TRUNCATE bypasses RLS.
-- Only this privilege is revoked; REFERENCES/TRIGGER/MAINTAIN stay documented for a separate review.
REVOKE TRUNCATE ON public.u18_forms FROM authenticated;
