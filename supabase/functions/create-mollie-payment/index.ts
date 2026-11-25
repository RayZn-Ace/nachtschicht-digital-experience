import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { priceOrder, safeRedirectUrl, type TypePricing } from "../_shared/checkoutPricing.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const mollieApiKey = Deno.env.get("MOLLIE_API_KEY");
    if (!mollieApiKey) {
      return new Response(JSON.stringify({ error: "MOLLIE_API_KEY not configured" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    const body = await req.json().catch(() => null);
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    if (!body || typeof body !== "object") return json({ error: "Invalid request" }, 400);
    const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const event_id = body.event_id;
    const guest_name = typeof body.guest_name === "string" ? body.guest_name.trim().slice(0, 200) : "";
    const guest_email = typeof body.guest_email === "string" ? body.guest_email.trim().toLowerCase().slice(0, 255) : "";
    const guest_phone = typeof body.guest_phone === "string" ? body.guest_phone.trim().slice(0, 40) : null;
    const discount_code_id = body.discount_code_id && UUID.test(String(body.discount_code_id)) ? String(body.discount_code_id) : null;
    const use_global_price = body.use_global_price === true;
    const redirect_url = safeRedirectUrl(body.redirect_url);
    if (typeof event_id !== "string" || !UUID.test(event_id) || !guest_name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guest_email) || typeof body.final_total !== "number") {
      return json({ error: "Missing required fields" }, 400);
    }
    if (!redirect_url) return json({ error: "Invalid redirect" }, 400);

    // Owner of the order comes from the verified session, never from the request body.
    let user_id: string | null = null;
    const authHeader = req.headers.get("Authorization");
    if (authHeader?.startsWith("Bearer ")) {
      const { data: u } = await adminClient.auth.getUser(authHeader.slice(7));
      user_id = u?.user?.id ?? null;
    }

    // Trusted event + ticket type data
    const { data: ev, error: evErr } = await adminClient.from("events")
      .select("title, is_published, external_ticket_url, ticket_price, ticket_quantity, fee_enabled, fee_type, fee_mode, fee_amount, insurance_enabled, insurance_amount")
      .eq("id", event_id).maybeSingle();
    if (evErr) throw new Error("event lookup failed");
    if (!ev || !ev.is_published || ev.external_ticket_url) return json({ error: "Event nicht buchbar" }, 409);

    const rawCart = (use_global_price ? {} : body.cart) as Record<string, { quantity: unknown; ticket_type_id: unknown }> | null;
    const cartItems = Object.values(rawCart && typeof rawCart === "object" ? rawCart : {})
      .map((i) => ({ ticket_type_id: String(i?.ticket_type_id ?? ""), quantity: Number(i?.quantity) }))
      .filter((i) => i.quantity !== 0);
    const global_quantity = use_global_price ? Number(body.global_quantity) : 0;
    const qtyOk = (q: number) => Number.isInteger(q) && q >= 1 && q <= 50;
    if (use_global_price ? !qtyOk(global_quantity) : (cartItems.length === 0 || cartItems.length > 20 || cartItems.some((i) => !UUID.test(i.ticket_type_id) || !qtyOk(i.quantity)) || new Set(cartItems.map((i) => i.ticket_type_id)).size !== cartItems.length)) {
      return json({ error: "Ungültige Ticketauswahl" }, 400);
    }
    const typeMap = new Map<string, TypePricing & { event_id: string; is_active: boolean; name: string }>();
    if (!use_global_price) {
      const { data: types, error: tErr } = await adminClient.from("ticket_types")
        .select("id, name, price, event_id, is_active, fee_override_enabled, fee_mode_override, fee_amount_override")
        .in("id", cartItems.map((i) => i.ticket_type_id));
      if (tErr) throw new Error("ticket type lookup failed");
      for (const t of types || []) typeMap.set(t.id, t as any);
    }
    let discountTerms: { discount_type: string; discount_value: number } | null = null;
    if (discount_code_id) {
      const nowIso = new Date().toISOString();
      const { data: dc } = await adminClient.from("discount_codes")
        .select("discount_type, discount_value, event_id, is_active, max_uses, uses, valid_from, valid_until")
        .eq("id", discount_code_id).maybeSingle();
      const valid = dc && dc.is_active && (!dc.event_id || dc.event_id === event_id) &&
        (dc.max_uses == null || dc.uses < dc.max_uses) && (!dc.valid_from || dc.valid_from <= nowIso) &&
        (!dc.valid_until || dc.valid_until > nowIso) && (dc.discount_type === "percent" || dc.discount_type === "fixed");
      if (!valid) return json({ error: "Rabattcode ist nicht mehr gültig. Bitte neu eingeben." }, 409);
      discountTerms = dc;
    }
    const priced = priceOrder(ev as any,
      use_global_price ? [{ type: null, quantity: global_quantity }] : cartItems.map((i) => ({ type: typeMap.get(i.ticket_type_id) ?? null, quantity: i.quantity })),
      discountTerms, body.insurance_selected === true);
    const final_total = priced.total;
    if (Math.abs(final_total - body.final_total) > 0.01) {
      console.warn("checkout total mismatch", { event_id });
      return json({ error: "Der Preis hat sich geändert. Bitte Seite neu laden." }, 409);
    }
    const cart = Object.fromEntries(cartItems.map((i) => [i.ticket_type_id, i]));

    // Server-side quota check: confirmed tickets + pending ones from the last 30 min reserve capacity
    const holdSince = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    const countTaken = async (col: "ticket_type_id" | "event_id", id: string) => {
      const { count: c1, error: e1 } = await adminClient.from("tickets").select("id", { count: "exact", head: true })
        .eq(col, id).in("status", ["confirmed", "paid"]);
      const { count: c2, error: e2 } = await adminClient.from("tickets").select("id", { count: "exact", head: true })
        .eq(col, id).eq("status", "pending").gte("created_at", holdSince);
      if (e1 || e2) throw new Error("quota check failed");
      return (c1 || 0) + (c2 || 0);
    };
    const soldOutResponse = (name: string, left: number) => new Response(JSON.stringify({
      error: left > 0 ? `Für "${name}" sind nur noch ${left} Tickets verfügbar.` : `"${name}" ist ausverkauft.`,
    }), { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    if (use_global_price) {
      const { data: ev } = await adminClient.from("events").select("title, ticket_quantity").eq("id", event_id).single();
      if (ev?.ticket_quantity && ev.ticket_quantity > 0) {
        const left = ev.ticket_quantity - await countTaken("event_id", event_id);
        if ((global_quantity || 0) > left) return soldOutResponse(ev.title, Math.max(0, left));
      }
    } else {
      const items = Object.values(cart as Record<string, { quantity: number; ticket_type_id: string }>).filter((i) => i.quantity > 0);
      for (const item of items) {
        const { data: tt } = await adminClient.from("ticket_types").select("name, quantity, event_id, is_active").eq("id", item.ticket_type_id).single();
        if (!tt || tt.event_id !== event_id || !tt.is_active) return soldOutResponse(tt?.name || "Ticket", 0);
        if (tt.quantity > 0) {
          const left = tt.quantity - await countTaken("ticket_type_id", item.ticket_type_id);
          if (item.quantity > left) return soldOutResponse(tt.name, Math.max(0, left));
        }
      }
    }

    // Helper: create individual ticket rows (one per unit) instead of one row with quantity > 1
    function buildIndividualInserts(
      baseFields: Record<string, any>,
      quantity: number,
      totalPrice: number,
      feeAmount: number,
      ticketTypeId?: string,
    ) {
      const pricePerTicket = +(totalPrice / quantity).toFixed(2);
      const feePerTicket = +(feeAmount / quantity).toFixed(2);
      const inserts = [];
      for (let i = 0; i < quantity; i++) {
        inserts.push({
          ...baseFields,
          ticket_type_id: ticketTypeId || null,
          quantity: 1,
          total_price: pricePerTicket,
          fee_amount: feePerTicket,
          qr_code: `TKT-${crypto.randomUUID()}`,
        });
      }
      return inserts;
    }

    const baseFields = (status: string) => ({
      event_id, user_id, buyer_email: guest_email, buyer_name: guest_name, buyer_phone: guest_phone,
      discount_code_id, status,
    });
    const buildAll = (status: string) => priced.lines.flatMap((l) =>
      buildIndividualInserts(baseFields(status), l.quantity, status === "confirmed" ? 0 : l.total, status === "confirmed" ? 0 : l.fee, l.ticket_type_id ?? undefined));

    // For free tickets, create directly as confirmed
    if (final_total <= 0) {
      const inserts = buildAll("confirmed");
      const { data, error } = await adminClient.from("tickets").insert(inserts).select("id");
      if (error) throw error;
      const ticketIds = data?.map((t: any) => t.id) || [];

      // Increment discount uses
      if (discount_code_id) {
        const { data: dc } = await adminClient
          .from("discount_codes")
          .select("uses")
          .eq("id", discount_code_id)
          .single();
        if (dc) {
          await adminClient
            .from("discount_codes")
            .update({ uses: (dc as any).uses + 1 })
            .eq("id", discount_code_id)
            .eq("uses", (dc as any).uses);
        }
      }

      // Fire-and-forget: invoice + email
      if (ticketIds.length > 0) {
        fetch(`${supabaseUrl}/functions/v1/create-invoice`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${serviceRoleKey}` },
          body: JSON.stringify({ ticket_ids: ticketIds }),
        }).catch(console.error);
        fetch(`${supabaseUrl}/functions/v1/send-ticket-email`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${serviceRoleKey}` },
          body: JSON.stringify({ ticket_ids: ticketIds }),
        }).catch(console.error);
      }

      return new Response(JSON.stringify({ success: true, free: true, ticket_ids: ticketIds }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Paid tickets: create as pending, then create Mollie payment
    const inserts = buildAll("pending");

    const { data, error } = await adminClient.from("tickets").insert(inserts).select("id");
    if (error) throw error;
    const ticketIds = data?.map((t: any) => t.id) || [];

    // Fetch event title for Mollie description
    const { data: eventData } = await adminClient.from("events").select("title").eq("id", event_id).single();
    const eventTitle = eventData?.title || "Ticket";

    // Create Mollie payment
    const webhookUrl = `${supabaseUrl}/functions/v1/mollie-webhook`;
    const mollieRes = await fetch("https://api.mollie.com/v2/payments", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${mollieApiKey}`,
      },
      body: JSON.stringify({
        amount: {
          currency: "EUR",
          value: final_total.toFixed(2),
        },
        description: `Ticket: ${eventTitle}`.substring(0, 255),
        redirectUrl: `${redirect_url}?payment=success&ticket_ids=${ticketIds.join(",")}`,
        webhookUrl,
        metadata: {
          ticket_ids: ticketIds,
          discount_code_id: discount_code_id || null,
          expected_total: final_total.toFixed(2),
        },
      }),
    });

    if (!mollieRes.ok) {
      const errBody = await mollieRes.text();
      console.error("Mollie error:", mollieRes.status, errBody.slice(0, 300));
      // Cleanup: delete pending tickets
      await adminClient.from("tickets").delete().in("id", ticketIds);
      return new Response(JSON.stringify({ error: "Payment creation failed" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const molliePayment = await mollieRes.json();
    const checkoutUrl = molliePayment._links?.checkout?.href;

    if (!checkoutUrl) {
      await adminClient.from("tickets").delete().in("id", ticketIds);
      return new Response(JSON.stringify({ error: "No checkout URL returned" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ checkoutUrl, ticket_ids: ticketIds }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("create-mollie-payment failed:", err instanceof Error ? err.message : "unknown");
    return new Response(JSON.stringify({ error: "Failed" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
