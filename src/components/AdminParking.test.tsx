import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({ rows: [] as any[], invoke: vi.fn(), signed: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => { const q: any = { select: () => q, order: () => q, range: () => Promise.resolve({ data: h.rows, error: null }) }; return q; },
    functions: { invoke: h.invoke },
    storage: { from: () => ({ createSignedUrl: h.signed }) },
  },
}));
import AdminParking from "./AdminParking";

const base = { first_name: "Syn", last_name: "Thetic", email: "syn@example.invalid", phone: "+49 1", license_plate: "KL X 1", plate_country: "DE", location_label: "E center Daigle", location_confirmed: true,
  guest_confirmed: true, visit_date: "2026-12-11", entry_at: "2026-12-11T21:30:00Z", exit_at: "2026-12-12T01:40:00Z", duration_minutes: 250, exit_source: "duration", violation_at: null, guest_note: null,
  file_path: null, mail_attempts: 1, mail_claimed_at: null, mail_sent_at: null, mail_provider_id: null, mail_error: null, created_at: "2026-12-14T10:00:00Z", decision: "eligible", decision_reasons: [] };
const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AdminParking /></QueryClientProvider>);
const card = (caseNo: string) => screen.getByText(caseNo).closest("div.border") as HTMLElement;

describe("AdminParking", () => {
  beforeEach(() => {
    h.invoke.mockReset(); h.signed.mockReset(); vi.spyOn(window, "confirm").mockReturnValue(true); vi.spyOn(window, "open").mockReturnValue(null);
    h.rows = [
      { ...base, id: "1", case_number: "SYN-SENT", mail_status: "sent", mail_sent_at: "2026-12-14T10:00:05Z", mail_provider_id: "email_x", file_path: "1/a.pdf" },
      { ...base, id: "2", case_number: "SYN-FAILED", mail_status: "failed", mail_error: "http_500" },
      { ...base, id: "3", case_number: "SYN-REJ", decision: "rejected", decision_reasons: ["entry_before_window"], entry_at: "2026-12-11T14:08:00Z", exit_at: "2026-12-11T18:18:00Z", mail_status: "not_eligible", mail_attempts: 0 },
      { ...base, id: "4", case_number: "SYN-BUSY", mail_status: "sending", mail_claimed_at: new Date().toISOString() },
    ];
  });

  it("lists submission time, contact, Aktenzeichen, decision with reason and mail state", async () => {
    show();
    const sent = within(await waitFor(() => card("SYN-SENT")));
    expect(sent.getByText("Syn Thetic")).toBeInTheDocument();
    expect(sent.getByText("syn@example.invalid · +49 1")).toBeInTheDocument();
    expect(sent.getByText("Eingereicht: 14.12.2026, 11:00 Uhr")).toBeInTheDocument();
    expect(sent.getByText("Gesendet")).toBeInTheDocument();
    expect(sent.getByText("14.12.2026, 11:00 Uhr")).toBeInTheDocument();
    const rej = within(card("SYN-REJ"));
    expect(rej.getByText("Nicht berechtigt")).toBeInTheDocument();
    expect(rej.getByText(/Abgelehnt: Die Einfahrt \(11\.12\.2026, 15:08 Uhr\) liegt vor 19:00 Uhr/)).toBeInTheDocument();
    expect(within(card("SYN-FAILED")).getByText("Fehlgeschlagen")).toBeInTheDocument();
    expect(within(card("SYN-BUSY")).getByText("In Arbeit")).toBeInTheDocument();
  });

  it("offers resend only for accepted, unsent requests and opens files through a short-lived signed link", async () => {
    h.invoke.mockResolvedValue({ data: { status: "sent" }, error: null });
    h.signed.mockResolvedValue({ data: { signedUrl: "https://signed.test/x" }, error: null });
    show();
    for (const c of ["SYN-SENT", "SYN-REJ", "SYN-BUSY"]) {
      fireEvent.click(within(await waitFor(() => card(c))).getByRole("button", { expanded: false }));
      expect(within(card(c)).queryByRole("button", { name: /Erneut an BetterPark senden/ })).toBeNull();
      if (c === "SYN-SENT") {
        fireEvent.click(within(card(c)).getByRole("button", { name: /Zahlungsaufforderung öffnen/ }));
        await waitFor(() => expect(window.open).toHaveBeenCalledWith("https://signed.test/x", "_blank", "noopener,noreferrer"));
        expect(h.signed).toHaveBeenCalledWith("1/a.pdf", 60);
      }
    }
    fireEvent.click(within(card("SYN-FAILED")).getByRole("button", { expanded: false }));
    fireEvent.click(within(card("SYN-FAILED")).getByRole("button", { name: /Erneut an BetterPark senden/ }));
    await waitFor(() => expect(h.invoke).toHaveBeenCalledWith("resend-parking-mail", { body: { id: "2" } }));
    expect(h.invoke).toHaveBeenCalledTimes(1);
  });
});
