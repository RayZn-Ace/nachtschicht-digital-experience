// Awaited, single-attempt internal mail trigger. No automatic retry (outcome may already be settled).
// Returns a redacted result: HTTP status or error class only, never tokens, URLs with secrets, or recipient data.
export type NotifyResult = { ok: true; status: number } | { ok: false; status?: number; error: string };

export async function notifyBookingMail(
  fetchFn: typeof fetch, supabaseUrl: string, serviceKey: string, body: Record<string, unknown>,
): Promise<NotifyResult> {
  try {
    const res = await fetchFn(`${supabaseUrl}/functions/v1/send-booking-email`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${serviceKey}` },
      body: JSON.stringify(body),
    });
    await res.body?.cancel().catch(() => {});
    return res.ok ? { ok: true, status: res.status } : { ok: false, status: res.status, error: "http_error" };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.name : "network_error" };
  }
}
