# supabase/functions

- Every public or cost-bearing function calls `guard()` from supabase/functions/_shared/costGuard.ts (atomic `cost_guard_take` counters: target/origin first, service quota last) before provider, mail, model or storage work; optional services fail closed, sales/entry/paid delivery fail open — in-memory or UI-only limits do not survive instances or direct API calls.
- Public forms that write through the Data API keep their `cost_guard_form_insert` trigger, and direct storage upload rules keep `cost_guard_storage_slot`; limits and per-service switches are overridden in `cost_guard_limits`, never by removing the check.
- New guest-facing mails stay behind an env switch that defaults to off (e.g. `LOUNGE_PAYMENT_FAILED_MAIL`); deploying a function must never start an unrequested outgoing mail.
