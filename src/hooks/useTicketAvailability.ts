import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { backoffDelay, tabVisible, withJitter } from "@/lib/polling";
import { availabilityRefreshDelay, parseTicketAvailability, type TicketAvailability } from "@/lib/ticketAvailability";

export function useTicketAvailability(eventId: string | undefined, enabled: boolean) {
  const [snapshot, setSnapshot] = useState<TicketAvailability | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    let request = 0;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setSnapshot(null);
    setFailed(false);
    if (!eventId || !enabled) return;
    const refresh = async () => {
      const id = ++request;
      clearTimeout(timer);
      try {
        const { data, error } = await supabase.rpc("get_ticket_availability", { p_event_id: eventId });
        if (!current || id !== request) return;
        if (error) throw error;
        const next = parseTicketAvailability(data, eventId);
        setSnapshot(next);
        setFailed(false);
        failures = 0;
        // Ablauf einer Reservierung exakt abwarten; die reguläre Auffrischung bekommt einen Zufallsanteil.
        const delay = availabilityRefreshDelay(next);
        timer = setTimeout(tick, delay >= 15_000 ? withJitter(delay) : delay);
      } catch {
        if (!current || id !== request) return;
        setSnapshot(null);
        setFailed(true);
        timer = setTimeout(tick, backoffDelay(15_000, failures++, 120_000));
      }
    };
    // Unsichtbare Tabs fragen nicht weiter ab; bei Rückkehr wird sofort aktualisiert.
    const tick = () => { if (tabVisible()) void refresh(); };
    const onFocus = () => { if (document.visibilityState !== "hidden") void refresh(); };
    void refresh();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      current = false;
      clearTimeout(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [eventId, enabled, attempt]);
  return { availability: snapshot?.event_id === eventId ? snapshot : null, failed, retry: () => setAttempt((n) => n + 1) };
}