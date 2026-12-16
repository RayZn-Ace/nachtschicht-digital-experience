import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CarFront, Send, Loader2, CheckCircle2, AlertTriangle, XCircle, Info } from "lucide-react";
import ScrollReveal from "@/components/ScrollReveal";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { usePageSEO } from "@/hooks/usePageSEO";
import { PARKING_LOCATION } from "../../supabase/functions/_shared/parkingRules";

const ENDPOINT = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/submit-parking-request`;
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const COUNTRIES = [["DE", "Deutschland"], ["FR", "Frankreich"], ["LU", "Luxemburg"], ["BE", "Belgien"], ["NL", "Niederlande"], ["AT", "Österreich"], ["CH", "Schweiz"], ["PL", "Polen"], ["IT", "Italien"], ["US", "USA"], ["XX", "Anderes Land"]];
const EMPTY = { first_name: "", last_name: "", email: "", phone: "", case_number: "", license_plate: "", plate_country: "DE", location_confirmed: "", guest_confirmed: "",
  visit_date: "", entry_date: "", entry_time: "", duration: "", exit_date: "", exit_time: "", violation_date: "", violation_time: "", note: "", privacy_accepted: "" };
type Form = typeof EMPTY;
type Result = { status: "sent" | "recorded_unsent" | "rejected" | "duplicate"; message: string; reasons?: string[]; file_note?: string };

const ParkingPage = () => {
  const [form, setForm] = useState<Form>(EMPTY);
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState("");
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (result) requestAnimationFrame(() => resultRef.current?.scrollIntoView({ block: "start" })); }, [result]);

  usePageSEO({
    title: "Parking – Nachtschicht Kaiserslautern | BetterPark-Zahlungsaufforderung prüfen",
    description: "Als Nachtschicht-Gast eine Zahlungsaufforderung von BetterPark erhalten? Hier zur Prüfung einreichen. Parkfenster am Öffnungsabend ab 19:00 Uhr.",
    canonical: "/parking",
  });

  const set = (k: keyof Form, v: string) => {
    setForm((f) => ({ ...f, [k]: v, ...(k === "visit_date" && !f.entry_date ? { entry_date: v } : {}) }));
    setErrors((e) => { const { [k]: _, ...rest } = e; return rest; });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    setSending(true); setGeneral("");
    const fd = new FormData();
    for (const [k, v] of Object.entries(form)) if (v !== "") fd.set(k, v);
    if (file) fd.set("file", file);
    try {
      // Single attempt, no automatic retry: the request may already be stored.
      const res = await fetch(ENDPOINT, { method: "POST", headers: { apikey: KEY, Authorization: `Bearer ${KEY}` }, body: fd });
      const body = await res.json().catch(() => null);
      if (body?.status === "invalid") {
        setErrors(body.fields ?? {});
        setGeneral("Bitte prüfen Sie die markierten Angaben und senden Sie das Formular erneut.");
        requestAnimationFrame(() => document.querySelector("[data-field-error]")?.scrollIntoView({ block: "center", behavior: "smooth" }));
      } else if (["sent", "recorded_unsent", "rejected", "duplicate"].includes(body?.status)) {
        setErrors({}); setResult(body);
      } else setGeneral(body?.message || "Die Anfrage konnte nicht verarbeitet werden. Bitte versuchen Sie es später erneut.");
    } catch {
      setGeneral("Keine Verbindung. Ob Ihre Anfrage angekommen ist, ist unklar. Bitte versuchen Sie es in einigen Minuten erneut.");
    }
    setSending(false);
  };

  const err = (k: string) => errors[k] ? <p data-field-error role="alert" className="text-xs text-destructive mt-1">{errors[k]}</p> : null;
  const field = (k: keyof Form, label: string, props: React.ComponentProps<typeof Input> = {}, hint?: string) => (
    <div>
      <Label htmlFor={k} className="text-sm text-foreground">{label}</Label>
      <Input id={k} value={form[k]} onChange={(e) => set(k, e.target.value)} aria-invalid={!!errors[k]}
        className={`mt-1 bg-muted border-border ${errors[k] ? "border-destructive" : ""}`} {...props} />
      {hint && <p className="text-xs text-muted-foreground mt-1">{hint}</p>}
      {err(k)}
    </div>
  );
  const yesNo = (k: "location_confirmed" | "guest_confirmed", legend: React.ReactNode) => (
    <fieldset>
      <legend className="text-sm text-foreground mb-2">{legend}</legend>
      <div className="grid grid-cols-2 gap-2">
        {[["yes", "Ja"], ["no", "Nein"]].map(([v, l]) => (
          <button key={v} type="button" aria-pressed={form[k] === v} onClick={() => set(k, v)}
            className={`min-h-[44px] px-4 py-2.5 rounded-lg border text-sm font-medium transition-all ${form[k] === v ? "bg-primary text-primary-foreground border-primary" : "bg-muted border-border text-foreground hover:border-primary/50"}`}>
            {l}
          </button>
        ))}
      </div>
      {err(k)}
    </fieldset>
  );
  const heading = (n: number, t: string) => (
    <h2 className="font-display text-xl tracking-wider text-foreground pt-2"><span className="text-primary mr-2">{n}</span>{t}</h2>
  );

  const tone = result?.status === "sent" ? { Icon: CheckCircle2, cls: "text-green-400", title: "ANFRAGE GESENDET" }
    : result?.status === "rejected" ? { Icon: XCircle, cls: "text-destructive", title: "NICHT ERFÜLLT" }
    : result?.status === "duplicate" ? { Icon: Info, cls: "text-primary", title: "BEREITS EINGEREICHT" }
    : { Icon: AlertTriangle, cls: "text-yellow-400", title: "ANFRAGE ERFASST" };

  return (
    <section className="section-padding min-h-screen">
      <div className="container mx-auto max-w-xl">
        <ScrollReveal>
          <div className="text-center mb-6">
            <div className="flex items-center justify-center gap-3 mb-2">
              <CarFront className="text-primary" size={28} />
              <h1 className="font-display text-3xl md:text-5xl tracking-wider text-foreground">PAR<span className="text-gradient">KING</span></h1>
            </div>
            <p className="text-muted-foreground mt-2">Sie waren Gast der Nachtschicht und haben eine Zahlungsaufforderung von BetterPark erhalten?</p>
            <p className="text-muted-foreground text-sm">Reichen Sie sie hier zur Prüfung ein. Sind die Bedingungen erfüllt, bitten wir BetterPark um Stornierung.</p>
          </div>
        </ScrollReveal>

        <ScrollReveal delay={0.05}>
          <div className="glass-card p-4 rounded-xl mb-4 text-sm text-muted-foreground space-y-1">
            <p className="text-foreground font-medium">Parkfenster für Nachtschicht-Gäste</p>
            <p>Parkplatz {PARKING_LOCATION.name}, {PARKING_LOCATION.address}.</p>
            <p>Freigeschaltet am Öffnungsabend ab <strong className="text-foreground">19:00 Uhr</strong> bis 10:00 Uhr am Folgetag. Ihr Fahrzeug können Sie noch bis <strong className="text-foreground">vor 12:00 Uhr</strong> am Folgetag abholen.</p>
            <p>Parkvorgänge vor 19:00 Uhr oder ab 12:00 Uhr am Folgetag können wir nicht stornieren lassen.</p>
          </div>
        </ScrollReveal>

        <ScrollReveal delay={0.1}>
          {result ? (
            <div ref={resultRef} className="glass-card p-6 rounded-xl text-center space-y-4 scroll-mt-24" role="status">
              <tone.Icon className={`mx-auto ${tone.cls}`} size={48} />
              <h2 className="font-display text-2xl tracking-wider text-foreground">{tone.title}</h2>
              <p className="text-foreground">{result.message}{result.status === "rejected" ? ":" : ""}</p>
              {result.reasons?.length ? (
                <ul className="text-sm text-muted-foreground text-left list-disc pl-5 space-y-1">{result.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
              ) : null}
              {result.file_note && <p className="text-xs text-yellow-400">{result.file_note}</p>}
              {result.status === "rejected" && (
                <Button variant="outline" onClick={() => setResult(null)}>Angaben korrigieren</Button>
              )}
              {result.status !== "rejected" && (
                <Button variant="outline" onClick={() => { setResult(null); setForm(EMPTY); setFile(null); }}>Weitere Zahlungsaufforderung einreichen</Button>
              )}
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="space-y-4 glass-card p-5 sm:p-6 rounded-xl">
              {heading(1, "IHRE DATEN")}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {field("first_name", "Vorname *", { autoComplete: "given-name", maxLength: 100 })}
                {field("last_name", "Nachname *", { autoComplete: "family-name", maxLength: 100 })}
              </div>
              {field("email", "E-Mail *", { type: "email", autoComplete: "email", maxLength: 255, placeholder: "name@beispiel.de" })}
              {field("phone", "Telefon (optional)", { type: "tel", autoComplete: "tel", maxLength: 40 })}

              {heading(2, "ZAHLUNGSAUFFORDERUNG")}
              {field("case_number", "Aktenzeichen *", { maxLength: 40, autoCapitalize: "characters", autoComplete: "off" }, "Steht im Schreiben von BetterPark als „Aktenzeichen“.")}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {field("license_plate", "Kennzeichen *", { maxLength: 15, autoCapitalize: "characters", autoComplete: "off", placeholder: "KL AB 123" })}
                <div>
                  <Label htmlFor="plate_country" className="text-sm text-foreground">Zulassungsland *</Label>
                  <select id="plate_country" value={form.plate_country} onChange={(e) => set("plate_country", e.target.value)}
                    className="mt-1 flex h-10 w-full rounded-md border border-border bg-muted px-3 text-sm text-foreground">
                    {COUNTRIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                  {err("plate_country")}
                </div>
              </div>

              {heading(3, "IHR BESUCH")}
              {field("visit_date", "Besuchsdatum (Datum des Öffnungsabends) *", { type: "date", className: "mt-1 bg-muted border-border w-full sm:w-[200px]" },
                "Der Abend, an dem Sie in die Nachtschicht gekommen sind, auch wenn Sie erst nach Mitternacht ausgefahren sind.")}
              {yesNo("guest_confirmed", "War die Nachtschicht an diesem Abend geöffnet und waren Sie dort Gast? *")}
              {yesNo("location_confirmed", <>Betrifft das Schreiben den Parkplatz <strong>{PARKING_LOCATION.name}, {PARKING_LOCATION.address}</strong>? *</>)}

              {heading(4, "PARKVORGANG LAUT SCHREIBEN")}
              <p className="text-xs text-muted-foreground">Im Schreiben stehen meist „Einfahrt“ und „Parkdauer“. Das Datum des Briefes und die Zahlungsfrist werden nicht benötigt.</p>
              <div className="grid grid-cols-2 gap-3">
                {field("entry_date", "Einfahrt Datum *", { type: "date" })}
                {field("entry_time", "Einfahrt Uhrzeit *", { type: "time" })}
              </div>
              {field("duration", "Parkdauer laut Schreiben (HH:MM)", { inputMode: "numeric", placeholder: "04:10", maxLength: 5, className: "mt-1 bg-muted border-border w-[140px]" },
                "Stunden und Minuten. Die Ausfahrt berechnen wir daraus.")}
              <p className="text-xs text-muted-foreground">oder, falls im Schreiben angegeben, die Ausfahrt:</p>
              <div className="grid grid-cols-2 gap-3">
                {field("exit_date", "Ausfahrt Datum", { type: "date" })}
                {field("exit_time", "Ausfahrt Uhrzeit", { type: "time" })}
              </div>
              <div className="grid grid-cols-2 gap-3">
                {field("violation_date", "Parkverstoß Datum (optional)", { type: "date" })}
                {field("violation_time", "Parkverstoß Uhrzeit (optional)", { type: "time" })}
              </div>
              <p className="text-xs text-muted-foreground -mt-2">Nur ausfüllen, wenn das Schreiben ausdrücklich einen Zeitpunkt des Parkverstoßes nennt.</p>

              {heading(5, "NACHWEIS & HINWEIS")}
              <div>
                <Label htmlFor="file" className="text-sm text-foreground">Foto der Zahlungsaufforderung (optional)</Label>
                <Input id="file" type="file" accept="image/jpeg,image/png,image/webp" aria-invalid={!!errors.file}
                  onChange={(e) => { setFile(e.target.files?.[0] ?? null); setErrors(({ file: _, ...rest }) => rest); }}
                  className="mt-1 bg-muted border-border file:text-foreground" />
                <p className="text-xs text-muted-foreground mt-1">Nur Fotos (JPG, PNG oder WebP), höchstens 8 MB. PDF-Dateien werden nicht angenommen. Nur für unsere interne Prüfung, wird nicht an BetterPark weitergeleitet.</p>
                {err("file")}
              </div>
              <div>
                <Label htmlFor="note" className="text-sm text-foreground">Hinweis (optional)</Label>
                <Textarea id="note" value={form.note} onChange={(e) => set("note", e.target.value)} maxLength={1000} rows={3} className="mt-1 bg-muted border-border" />
                <p className="text-xs text-muted-foreground mt-1">Bitte keine Bankdaten angeben.</p>
                {err("note")}
              </div>

              <div>
                <label className="flex items-start gap-3 text-sm text-muted-foreground cursor-pointer">
                  <input type="checkbox" checked={form.privacy_accepted === "yes"} onChange={(e) => set("privacy_accepted", e.target.checked ? "yes" : "")}
                    className="mt-0.5 h-5 w-5 shrink-0 accent-[hsl(var(--primary))]" />
                  <span>
                    Ich bin einverstanden, dass die Nachtschicht meine Angaben prüft und bei erfüllten Bedingungen Name, Aktenzeichen, Kennzeichen, Parkdaten, meinen Hinweis und meine E-Mail-Adresse zur Stornierungsanfrage an BetterPark weitergibt. Es gelten unsere{" "}
                    <Link to="/datenschutz" className="underline hover:text-primary">Datenschutzbestimmungen</Link>. *
                  </span>
                </label>
                {err("privacy_accepted")}
              </div>

              {general && <p role="alert" className="text-sm text-destructive">{general}</p>}
              <Button type="submit" disabled={sending} className="w-full min-h-[48px]">
                {sending ? <Loader2 className="animate-spin mr-2" size={18} /> : <Send size={18} className="mr-2" />}
                ZUR PRÜFUNG EINREICHEN
              </Button>
              <p className="text-xs text-muted-foreground text-center">Eine Stornierung entscheidet BetterPark. Wir können sie nicht garantieren.</p>
            </form>
          )}
        </ScrollReveal>
      </div>
    </section>
  );
};

export default ParkingPage;
