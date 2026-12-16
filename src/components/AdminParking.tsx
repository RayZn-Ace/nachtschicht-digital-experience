import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/fetchAllRows";
import type { Tables } from "@/integrations/supabase/types";
import { toast } from "sonner";
import { CarFront, ChevronDown, ChevronUp, FileText, Loader2, RefreshCw, Send } from "lucide-react";
import { formatBerlin, formatDate, reasonText } from "../../supabase/functions/_shared/parkingRules";

type Row = Tables<"parking_requests">;
const MAIL: Record<string, { label: string; color: string }> = {
  not_eligible: { label: "Nicht berechtigt", color: "bg-muted text-muted-foreground" },
  pending: { label: "Offen", color: "bg-yellow-500/20 text-yellow-400" },
  sending: { label: "In Arbeit", color: "bg-yellow-500/20 text-yellow-400" },
  sent: { label: "Gesendet", color: "bg-green-500/20 text-green-400" },
  failed: { label: "Fehlgeschlagen", color: "bg-destructive/20 text-destructive" },
};
const FILTERS = [["all", "Alle"], ["open", "Offen / fehlgeschlagen"], ["sent", "Gesendet"], ["not_eligible", "Nicht berechtigt"]] as const;
const isOpen = (r: Row) => ["pending", "sending", "failed"].includes(r.mail_status);
const ms = (s: string) => Date.parse(s);
const reasons = (r: Row) => r.decision_reasons.map((c) => reasonText(c, { visit_date: r.visit_date, entry_at: ms(r.entry_at), exit_at: ms(r.exit_at), violation_at: r.violation_at ? ms(r.violation_at) : null }));
// Mirrors the server rule; the server decides. A fresh "in Arbeit" claim is still running.
const canResend = (r: Row) => r.decision === "eligible" && (r.mail_status === "pending" || r.mail_status === "failed" ||
  (r.mail_status === "sending" && !!r.mail_claimed_at && Date.now() - ms(r.mail_claimed_at) > 5 * 60_000));

const AdminParking = () => {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>("all");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const { data: items = [], isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ["admin-parking-requests"],
    queryFn: () => fetchAllRows<Row>((from, to) => supabase.from("parking_requests").select("*").order("created_at", { ascending: false }).order("id").range(from, to)),
  });
  const shown = items.filter((r) => filter === "all" || (filter === "open" ? isOpen(r) : r.mail_status === filter));
  const count = (f: string) => items.filter((r) => f === "all" || (f === "open" ? isOpen(r) : r.mail_status === f)).length;

  const openFile = async (r: Row) => {
    if (!r.file_path) return;
    const { data, error } = await supabase.storage.from("parking-uploads").createSignedUrl(r.file_path, 60);
    if (error || !data?.signedUrl) { toast.error("Datei konnte nicht geöffnet werden."); return; }
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  };
  const resend = async (r: Row) => {
    if (!confirm(`Stornierungsanfrage für Aktenzeichen ${r.case_number} jetzt an BetterPark senden?`)) return;
    setBusy(r.id);
    // Single attempt; the server claims the request atomically and refuses anything already sent.
    const { data, error } = await supabase.functions.invoke("resend-parking-mail", { body: { id: r.id } });
    setBusy(null);
    if (!error && data?.status === "sent") toast.success("Anfrage wurde an BetterPark gesendet.");
    else {
      const body = await (error as { context?: Response } | null)?.context?.json?.().catch(() => null);
      toast.error(body?.status === "not_resendable" ? body.message : body?.status === "forbidden" ? "Keine Berechtigung." : "Versand nicht bestätigt. Die Anfrage bleibt als fehlgeschlagen markiert.");
    }
    qc.invalidateQueries({ queryKey: ["admin-parking-requests"] });
  };
  const dl = (label: string, value: React.ReactNode) => (
    <div><dt className="text-xs text-muted-foreground">{label}</dt><dd className="text-sm text-foreground break-words">{value || "–"}</dd></div>
  );

  return (
    <div>
      <div className="flex items-center justify-between mb-6 gap-3">
        <h2 className="font-display text-2xl tracking-wider text-foreground">
          <CarFront className="inline mr-2 text-primary" size={22} />PAR<span className="text-gradient">KING</span>
        </h2>
        <button onClick={() => refetch()} className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground min-h-[44px] px-2" aria-label="Aktualisieren">
          <RefreshCw size={16} className={isFetching ? "animate-spin" : ""} /> {shown.length} Einreichungen
        </button>
      </div>
      <div className="flex flex-wrap gap-2 mb-4">
        {FILTERS.map(([v, l]) => (
          <button key={v} onClick={() => setFilter(v)}
            className={`text-xs px-3 py-1.5 rounded-full transition-colors ${filter === v ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-foreground"}`}>
            {l} ({count(v)})
          </button>
        ))}
      </div>

      {isLoading ? <p className="text-muted-foreground text-sm text-center py-8">Lade Einreichungen...</p>
        : isError ? <p className="text-destructive text-sm text-center py-8">Einreichungen konnten nicht vollständig geladen werden. Bitte aktualisieren.</p>
        : shown.length === 0 ? <p className="text-muted-foreground text-sm text-center py-8">Keine Einreichungen vorhanden.</p>
        : (
          <div className="space-y-2">
            {shown.map((r) => {
              const open = expanded === r.id, st = MAIL[r.mail_status] ?? MAIL.pending, why = reasons(r);
              return (
                <div key={r.id} className="border border-border rounded-lg bg-card overflow-hidden">
                  <button type="button" onClick={() => setExpanded(open ? null : r.id)} aria-expanded={open}
                    className="w-full text-left flex items-start gap-3 p-3 hover:bg-muted/50 transition-colors">
                    <div className="flex-1 min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="text-sm font-medium text-foreground">{r.first_name} {r.last_name}</span>
                        <span className="text-xs text-muted-foreground font-mono">{r.case_number}</span>
                      </div>
                      <div className="text-xs text-muted-foreground break-all">{r.email}{r.phone ? ` · ${r.phone}` : ""}</div>
                      <div className="text-xs text-muted-foreground">Eingereicht: {formatBerlin(ms(r.created_at))}</div>
                      <div className="text-xs">
                        {r.decision === "eligible" ? <span className="text-green-400">Bedingungen erfüllt</span>
                          : <span className="text-destructive">Abgelehnt: {why.join(" ") || "–"}</span>}
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span className={`text-xs px-2 py-0.5 rounded-full whitespace-nowrap ${st.color}`}>{st.label}</span>
                      {r.mail_sent_at && <span className="text-[11px] text-muted-foreground">{formatBerlin(ms(r.mail_sent_at))}</span>}
                      {open ? <ChevronUp size={16} className="text-muted-foreground" /> : <ChevronDown size={16} className="text-muted-foreground" />}
                    </div>
                  </button>
                  {open && (
                    <div className="border-t border-border p-4 space-y-4">
                      <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {dl("Kennzeichen", `${r.license_plate} (${r.plate_country})`)}
                        {dl("Standort", `${r.location_label}${r.location_confirmed ? "" : " – vom Gast verneint"}`)}
                        {dl("Besuchsabend", `${formatDate(r.visit_date)}${r.guest_confirmed ? "" : " – Besuch nicht bestätigt"}`)}
                        {dl("Einfahrt", formatBerlin(ms(r.entry_at)))}
                        {dl("Ausfahrt", `${formatBerlin(ms(r.exit_at))}${r.exit_source === "duration" ? " (berechnet)" : ""}`)}
                        {dl("Parkdauer laut Schreiben", r.duration_minutes != null ? `${String(Math.floor(r.duration_minutes / 60)).padStart(2, "0")}:${String(r.duration_minutes % 60).padStart(2, "0")}` : null)}
                        {dl("Parkverstoß laut Schreiben", r.violation_at ? formatBerlin(ms(r.violation_at)) : null)}
                        {dl("Hinweis des Gastes", r.guest_note)}
                        {dl("Versand", `${st.label}${r.mail_sent_at ? `, ${formatBerlin(ms(r.mail_sent_at))}` : ""} · Versuche: ${r.mail_attempts}`)}
                        {dl("Kennung Mailanbieter", r.mail_provider_id)}
                        {dl("Letzter Fehler", r.mail_error)}
                      </dl>
                      <div className="flex flex-wrap gap-2">
                        {r.file_path ? (
                          <button onClick={() => openFile(r)} className="flex items-center gap-1.5 min-h-[44px] px-4 rounded-lg border border-border text-sm text-foreground hover:bg-muted">
                            <FileText size={16} /> Zahlungsaufforderung öffnen
                          </button>
                        ) : <span className="text-xs text-muted-foreground self-center">Keine Datei hochgeladen.</span>}
                        {canResend(r) && (
                          <button onClick={() => resend(r)} disabled={busy === r.id} className="flex items-center gap-1.5 min-h-[44px] px-4 rounded-lg bg-primary text-primary-foreground text-sm font-medium disabled:opacity-50">
                            {busy === r.id ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />} Erneut an BetterPark senden
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
    </div>
  );
};

export default AdminParking;
