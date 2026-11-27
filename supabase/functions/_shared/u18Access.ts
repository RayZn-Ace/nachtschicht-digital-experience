// Who may read/mail a U18 form: internal service calls, signed-in admins, or the submitter holding the form token.
// deno-lint-ignore-file no-explicit-any
export async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export type U18Caller = "service" | "admin" | "submitter" | null;

export async function resolveU18Caller(
  req: Request, admin: any, serviceKey: string,
  form: { access_token_hash: string | null; created_at: string }, token: unknown,
): Promise<U18Caller> {
  const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (bearer && bearer === serviceKey) return "service";
  if (typeof token === "string" && token.length >= 32 && form.access_token_hash &&
      (await sha256Hex(token)) === form.access_token_hash) return "submitter";
  // Transitional: forms from the old browser path have no token; only usable within 30 min of creation.
  if (!form.access_token_hash && Date.now() - Date.parse(form.created_at) < 30 * 60_000) return "submitter";
  if (bearer) {
    const { data } = await admin.auth.getUser(bearer);
    const uid = data?.user?.id;
    if (uid) {
      const { data: isAdmin } = await admin.rpc("has_role", { _user_id: uid, _role: "admin" });
      if (isAdmin === true) return "admin";
    }
  }
  return null;
}
