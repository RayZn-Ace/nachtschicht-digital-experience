// Awaited, single-attempt internal mail trigger. No automatic retry (outcome may already be settled).
// Returns a redacted result: HTTP status or error class only, never tokens, URLs with secrets, or recipient data.
export type NotifyResult = { ok: true; status: number } | { ok: false; status?: number; error: string };

export async function notifyBookingMail(
  fetchFn: typeof fetch, supabaseUrl: string, serviceKey: string, body: Record<string, unknown>, timeoutMs = 8000,
): Promise<NotifyResult> {
  // Bounded wait so a hanging mail call cannot block the webhook response; timeout is reported, never retried.
  try {
    const res = await fetchFn(`${supabaseUrl}/functions/v1/send-booking-email`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${serviceKey}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    await res.body?.cancel().catch(() => {});
    return res.ok ? { ok: true, status: res.status } : { ok: false, status: res.status, error: "http_error" };
  } catch (e) {
    const name = e instanceof Error || e instanceof DOMException ? e.name : "";
    return { ok: false, error: name === "TimeoutError" ? "timeout" : (name || "network_error") };
  }
}
