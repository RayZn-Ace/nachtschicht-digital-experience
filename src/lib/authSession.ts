import { supabase } from "@/integrations/supabase/client";
import { withDeadline } from "@/lib/readDeadline";

// Token attachment only; every receiving function still verifies authorization.
export const getSessionBounded = () => withDeadline(supabase.auth.getSession());

// Scanner: use the stored session; if it is missing/expired or the read stalls,
// refresh once so a long-open scanner does not report "not logged in".
export async function getScannerToken(): Promise<string | null> {
  const nowSec = Math.floor(Date.now() / 1000);
  const res = await getSessionBounded().catch(() => null);
  const s = res && !res.error ? res.data.session : null;
  if (s?.access_token && (!s.expires_at || s.expires_at - nowSec > 30)) return s.access_token;
  const refreshed = await withDeadline(supabase.auth.refreshSession(), 10_000).catch(() => null);
  return refreshed?.data.session?.access_token ?? null;
}
