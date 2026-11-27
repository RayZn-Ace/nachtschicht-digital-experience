import { AlertTriangle } from "lucide-react";
import { isHoldConflict } from "@/lib/holdConflicts";

interface Row {
  id: string; status: string; event_id: string; buyer_name?: string | null; buyer_email: string;
  total_price: number; created_at: string;
  hold_conflict_at?: string | null; hold_conflict_last_at?: string | null; hold_conflict_count?: number | null;
}

const fmt = (d?: string | null) => (d ? new Date(d).toLocaleString("de-DE", { timeZone: "Europe/Berlin" }) : "–");

export default function HoldConflictPanel({ tickets, eventTitle }: { tickets: Row[]; eventTitle: (id: string) => string }) {
  const cases = tickets.filter(isHoldConflict);
  return (
    <section
      data-testid="hold-conflict-panel"
      className={`glass-card p-4 mb-6 border ${cases.length ? "border-destructive/60 bg-destructive/10" : "border-border"}`}
    >
      <div className="flex items-center gap-2">
        <AlertTriangle size={18} className={cases.length ? "text-destructive" : "text-muted-foreground"} />
        <h3 className="font-display tracking-wider text-foreground">ZAHLUNGSABGLEICH</h3>
        <span className={`ml-auto px-2 py-0.5 rounded-full text-xs font-bold ${cases.length ? "bg-destructive text-destructive-foreground" : "bg-muted text-muted-foreground"}`}>
          {cases.length} offen
        </span>
      </div>
      <p className="text-xs text-muted-foreground mt-2">
        Zahlung eingegangen, aber die Reservierungsfrist war abgelaufen und das Kontingent voll – deshalb wurden <strong>keine Tickets ausgegeben</strong>.
        Es gibt keine automatische Erstattung und keine Kundennachricht; bitte manuell klären (z. B. Erstattung über Kunden oder Kontingent prüfen).
      </p>
      {cases.length > 0 && (
        <div className="mt-3 space-y-2">
          {cases.map((t) => (
            <div key={t.id} className="rounded-md border border-destructive/40 p-3 text-sm grid gap-1 md:grid-cols-4">
              <div>
                <span className="font-mono text-xs">#{t.id.substring(0, 8).toUpperCase()}</span>
                <span className="ml-2 px-2 py-0.5 rounded-full text-xs bg-destructive/20 text-destructive">ABGLEICH</span>
              </div>
              <div className="truncate">{eventTitle(t.event_id)}</div>
              <div className="truncate">{t.buyer_name || "–"} · {t.buyer_email} · {Number(t.total_price).toFixed(2)}€</div>
              <div className="text-xs text-muted-foreground">
                Erste Meldung {fmt(t.hold_conflict_at)} · zuletzt {fmt(t.hold_conflict_last_at || t.hold_conflict_at)} · {Math.max(1, t.hold_conflict_count || 0)}×
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
