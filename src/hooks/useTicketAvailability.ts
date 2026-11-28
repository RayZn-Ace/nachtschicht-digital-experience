import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { availabilityRefreshDelay, parseTicketAvailability, type TicketAvailability } from "@/lib/ticketAvailability";

export function useTicketAvailability(eventId: string | undefined, enabled: boolean) {
  const [snapshot, setSnapshot] = useState<TicketAvailability | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    let request = 0;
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
        timer = setTimeout(refresh, availabilityRefreshDelay(next));
      } catch {
        if (!current || id !== request) return;
        setSnapshot(null);
        setFailed(true);
        timer = setTimeout(refresh, 15_000);
      }
    };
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