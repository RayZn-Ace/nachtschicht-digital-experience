-- APPLIED 2026-11-28 as drizzle/migrations/0012_u18_drop_reintroduced_direct_insert.sql (kept for history). Forward-only correction for the policy re-created by drizzle 0010.
-- Removes only the direct INSERT policy on u18_forms. Grants, submit_u18_form, admin SELECT/DELETE stay unchanged.
-- Public U18 submissions continue exclusively via the submit-u18-form function (service role -> submit_u18_form RPC).
DROP POLICY IF EXISTS "Anyone can submit u18 form" ON public.u18_forms;
