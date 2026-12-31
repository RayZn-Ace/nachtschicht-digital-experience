# Missbrauchs- und Kostenschutz – Stand 31.12.2026

Umsetzung des Workspace-Skills „kostenschutz“ für die tatsächlich vorhandenen Funktionen. Vorgaben sind kein Nachweis: unten steht je Punkt, was gebaut, getestet und aktiv ist.

## Aktivierungsstand

| Teil | Stand |
| --- | --- |
| Datenbank (`drizzle/migrations/0016_cost_guard.sql`, `0017_cost_guard_storage_count.sql`) | **aktiv** seit 31.12.2026 (Vorschau und Live teilen ein Backend) |
| Bucket `avatars`: höchstens 10 MB, nur JPEG/PNG/WebP/HEIC/HEIF | **aktiv** |
| 16 Serverfunktionen (Liste unten) | **bereitgestellt und aktiv** |
| Website-Änderungen (Bewerbungsfoto über geprüften Upload, Profilbild-Verkleinerung, Abfragepausen, verzögertes Bilderladen) | **nur im Code, nicht veröffentlicht** – braucht eine Veröffentlichung |
| Store-App | lädt weiter ihren alten Stand; nutzt die alten Wege, die serverseitig mitgeschützt sind |

Vor dieser Arbeit lagen auf `main` bereits zwei unveröffentlichte Commits nach dem veröffentlichten Stand `8b03e79` (16.12.): `267bff2` (nur `.env`) und `cc23cd1` (App-Adresse in `capacitor.config.ts`, AGENTS, roadmap). Eine Veröffentlichung nimmt beide mit.

Mit `mollie-webhook` war zunächst auch die am 28.11. getestete, bis dahin nicht bereitgestellte Fehlzahlungsmail ausgeliefert worden. **Korrigiert am 31.12. (siehe Nachtrag unten): der Versand ist per Schalter standardmäßig aus.** `send-booking-email` wurde **nicht** neu bereitgestellt.

## Gemeinsamer Baustein

- `public.cost_guard_take(dienst, slots)`: atomarer Zähler je Fenster (`INSERT … ON CONFLICT DO UPDATE`), nur für `service_role`. Slots werden in Reihenfolge geprüft: erst Ziel/Anrufer, dann Dienstkontingent – ein blockierter Anrufer verbraucht kein Dienstkontingent.
- Gespeichert werden Dienstname, Grenzart, Fenster und ein SHA-256-Hash. Keine IP, keine E-Mail, kein Inhalt.
- `supabase/functions/_shared/costGuard.ts`: `guard()` vor jeder kostenwirksamen Arbeit, `readJson()` (liest höchstens n Bytes, 413), `limited()` (429 mit `Retry-After`, 503 bei abgeschaltetem Dienst).
- Herkunft: `cf-connecting-ip` (vom Client nicht setzbar), sonst erster `x-forwarded-for`-Eintrag. Live belegt: Herkunftszähler werden angelegt. Dienstkontingente hängen nicht von der Herkunft ab.
- Störung der Zähler: KI, Kontakt-/Reservierungsmail, Banner, Eventbild-Mail, Bewerbungsfoto **schließen** (503). Ticket-Checkout, Lounge-Buchung, Ticket-/Rechnungs-PDF, Ticketmail nach Zahlung, U18, Webhook und Tracking **bleiben offen**.
- Konfiguration ohne Deployment in `cost_guard_limits` (nur Admins): `key = '<dienst>'` mit `enabled = false` stoppt genau diesen Dienst; `key = '<dienst>:<scope>:<fenster_sekunden>'` mit `max_hits` ersetzt den Codewert.
- Überwachung: `cost_guard_alerts` (je Dienst, Grenzart, Tag: Anzahl Ablehnungen; nur Admins lesen). Beim ersten Erreichen eines Dienstkontingents am Tag geht **eine** Mail an die Adresse aus den Rechnungseinstellungen (Resend, Idempotency-Key, 5 s, ein Versuch, ohne Personenbezug).
- Keine Tageszeitregel: nachts gelten dieselben Grenzen.

## Grenzwerte je Einstiegspunkt

Schreibweise: Ziel = E-Mail/Bestellung/Ticket (gehasht), Herkunft = Adresse des Anrufers (gehasht), Dienst = alle Anrufer zusammen.

| Dienst (`cost_guard`-Name) | Datei | Grenzen | Bei Zählerstörung |
| --- | --- | --- | --- |
| Chat (`chat`) | `chat/index.ts` | Anfrage ≤ 256 KB; Kontext: letzte 12 Nachrichten, je ≤ 2000, zusammen ≤ 8000 Zeichen, Rollen serverseitig; `max_tokens` 700; 45 s; Doppelanfrage 8 s; Herkunft 3/10 s, 10/min, 60/h, 150/Tag; Dienst 400/h, 3000/Tag, 30000/30 Tage | zu |
| Übersetzung (`translate`) | `translate/index.ts` | ≤ 200 KB, ≤ 30 Texte, je ≤ 8000, zusammen ≤ 40000 Zeichen; nur Zielsprache `en`; `max_tokens` 12000; 40 s; Herkunft 20/min, 200/h, 600/Tag; Dienst 600/h, 5000/Tag, 50000/30 Tage | zu |
| Banner-Bildmodell (`ai_banner`) | `analyze-image-crop/index.ts` | **nur Admins** (vorher ohne Anmeldung aufrufbar); nur Bilder der eigenen Adressen; Event muss existieren; 120 s; je Event 1/30 s; je Admin 10/h; Dienst 20/h, 40/Tag, 300/30 Tage | zu |
| Kontaktmail (`mail_contact`) | `send-contact-email/index.ts` | ≤ 20 KB; Name 120, Betreff 150, Nachricht 5000 Zeichen; Inhalt maskiert; Ziel 3/h, 6/Tag; Herkunft 10/h; Dienst 60/h, 300/Tag | zu |
| Reservierungsmail (`mail_reservation`) | `send-reservation-notification/index.ts` | ≤ 12 KB; Mail nur zu einer in den letzten 15 Min. gespeicherten Reservierung; Ziel 3/h, 6/Tag; Herkunft 10/h; Dienst 40/h, 200/Tag | zu |
| Ticket-Checkout (`checkout_ticket`) | `create-mollie-payment/index.ts` | ≤ 64 KB; Ziel 15/h; Herkunft 150/h; Dienst 2000/h, 15000/Tag (bisherige Spitze: 102 Tickets/h) | offen |
| Lounge-Buchung (`checkout_lounge`) | `create-lounge-payment/index.ts` | ≤ 16 KB; Eingabeprüfung; Doppelklick 5 s; Ziel 6/h; Herkunft 30/h; Dienst 200/h, 1000/Tag | offen |
| Ticket-PDF (`ticket_pdf`) | `generate-ticket-pdf/index.ts` | je Ticket 30/h; Herkunft 600/h; Dienst 6000/h, 40000/Tag | offen |
| Rechnungs-PDF (`invoice_pdf`) | `generate-invoice-pdf/index.ts` | je Rechnung 30/h; Herkunft 300/h; Dienst 3000/h, 20000/Tag | offen |
| Ticketmail nach Zahlung (`mail_ticket`) | `send-ticket-email/index.ts` | Serveraufruf: nur 10/Tag je Bestellung (Schleifenschutz) | offen |
| Ticketmail erneut senden (`mail_ticket_resend`) | `send-ticket-email/index.ts` | Wartezeit 60 s; je Bestellung 3/h, 6/Tag; Herkunft 60/h; Dienst 200/h, 600/Tag; ≤ 1000 Ticket-IDs | zu |
| U18-Mail (`mail_u18`) | `send-u18-email/index.ts` | zusätzlich zur bestehenden Höchstzahl je Formular: je Formular 6/h; Herkunft 120/h; Dienst 1500/h, 6000/Tag | offen |
| U18-PDF (`u18_pdf`) | `generate-u18-pdf/index.ts` | je Formular 30/h; Herkunft 300/h; Dienst 3000/h, 15000/Tag | offen |
| Eventbild-Mail (`mail_event_image`) | `send-event-image/index.ts` | je Event 1/10 Min., 3/Tag; Dienst 20/h, 60/Tag | zu |
| Zahlungs-Webhook (`webhook_mollie`) | `mollie-webhook/index.ts` | je Zahlung 40/10 Min.; Dienst 3000/10 Min., 60000/Tag; Antwort 429, Mollie wiederholt | offen |
| Tracking (`tracking`) | `track-event/index.ts` | ≤ 16 KB; Herkunft 3000/h; Dienst 60000/h, 600000/Tag | offen |
| Bewerbungsfoto geprüft (`upload_applicant_checked`) | `upload-applicant-photo/index.ts` | Herkunft 8/h; Dienst 60/h, 300/Tag | zu |
| Bewerbungsfoto direkt (`upload_applicant`) | Upload-Regel in 0016/0017 | 60 gespeicherte Dateien/h, 300/Tag (zählt auch geprüfte Uploads) | – |
| Profilbild direkt (`upload_avatar`) | Upload-Regel in 0016/0017 | je Konto 20 neue Dateien/Tag; alle Konten 500/Tag | – |
| Formulare direkt (`form_jobs`, `form_reservation`, `form_lostfound`, `form_newsletter`) | Trigger in 0016 | je E-Mail 3/3/5/5 pro h; je Herkunft 10/10/20/30 pro h; Dienst 60/60/100/400 pro h und 300/300/500/3000 pro Tag; Admins und Serverabläufe ausgenommen | – |

Unverändert und bereits geschützt: `submit-u18-form` (5/h je E-Mail, 120/h je Herkunft, 1500/h gesamt), `submit-parking-request` (6/30/300 pro h), `send-u18-email` (Höchstzahl je Formular), `resend-parking-mail` (atomarer Claim), `send-newsletter` (Admin, atomarer Claim, idempotente Stapel), Ticket-Reservierungen (`reserve_ticket_hold`).
Nur mit Admin-/Personalanmeldung erreichbar und ohne zusätzliche Mengenbegrenzung: `check-in-ticket`, `cancel-ticket`, `refund-ticket`, `create-invoice`, `create-lounge-invoice`, `manage-users`, `create-admin`, `send-booking-email`, `send-lostfound-email`, `delete-account` (eigenes Konto).

## Die elf Punkte

1. **Profil-/Bewerbungsfotos** – umgesetzt, teilweise erst nach Veröffentlichung wirksam.
   - Neu `upload-applicant-photo` + `_shared/imageInspect.ts`: echte Signatur (JPEG/PNG/WebP), lesbarer Bildkopf, Seiten 64–8000 px, ≤ 25 Mio. Pixel, ≤ 6 MB, genau ein Einzelbild (APNG/animiertes WebP/GIF/Video/PDF abgelehnt), genau eine Datei, Mengenlimit vor dem Einlesen.
   - Website (`src/lib/imageResize.ts`, `JobsPage`, `MeinBereichPage`, `ProfilPage`): Foto wird im Browser verkleinert (1600 bzw. 512 px) und als JPEG neu kodiert.
   - Direkter Speicherweg (Bestandsclients): Bucket-Grenzen 10 MB und Bildtypen (live belegt: MP4 → 415), Ordner-/Endungsregel unverändert, zusätzlich Mengenobergrenze in der Upload-Regel.
   - Offen: Der direkte Weg prüft nur den gemeldeten Dateityp, nicht Signatur/Pixel/Einzelbild. Schließen erst, wenn keine alten Clients mehr hochladen. Kein serverseitiges Neukodieren (Speichergrenze der Funktionen), kein Virenscanner. Bestehende 181 Bewerberdateien bleiben öffentlich abrufbar (Umstellungsplan in `docs/security-2026-11-27.md`). Parking-Upload unverändert (eigene Regeln, privat, 8 MB).
2. **KI-Eingaben** – umgesetzt und aktiv (Werte oben). Keine Anhänge/Seiten/Extraktion vorhanden.
3. **KI-Ausgabe/Laufzeit** – umgesetzt und aktiv: `max_tokens` und Zeitgrenze stehen im Anbieteraufruf; Chat bricht ab, wenn der Besucher die Verbindung schließt. Hinweis: ein abgebrochener Modellaufruf kann trotzdem berechnet werden. Parallelität wird über Kurzfenster begrenzt (3 in 10 s je Herkunft), nicht über einen echten Gleichzeitigkeitszähler. Bildmodell ohne `max_tokens` (Bildausgabe), dafür enge Kontingente. Die bestehenden direkten Gateway-Aufrufe und Modelle wurden beibehalten.
4. **Wiederholungen/Doppelaufrufe** – umgesetzt und aktiv: jede Anfrage zählt; gleiche Chatfrage 8 s gesperrt, Banner je Event 30 s, Lounge-Doppelklick 5 s, Ticketmail 60 s. Keine automatischen Wiederholungen bei KI.
5. **Chatkontext** – umgesetzt und aktiv: serverseitig gekürzt (12 Nachrichten, 8000 Zeichen), Rollen nie vom Client. Der Chat ist öffentlich, es gibt keinen gespeicherten Verlauf.
6. **Codes und Wiederzusendung** – SMS/OTP: nicht vorhanden. Passwort-Reset/Registrierungsmails versendet die Kontoverwaltung der Plattform mit deren Limits (hier nicht ausgelesen oder geändert). Eigene Wiederzusendungen (Ticketmail, U18-Mail, Parking) haben Wartezeit, Ziel-, Herkunfts- und Tagesgrenzen. Antworten nennen nur „zu viele Anfragen“ bzw. sind bei fehlender Reservierung neutral.
7. **Karten/Adresssuche** – nicht anwendbar: nur eine eingebettete Karte, keine Suche und kein Geocoding im Code.
8. **Bilder** – umgesetzt (nach Veröffentlichung wirksam): Listenbilder laden verzögert und nutzen über `src/components/ListImage.tsx` kleine Vorschaubilder fester Größe (längste Kante 640 px, für Highlights 1280 px; `src/lib/listImage.ts`). Die Vorschauen sind eigene JPEG-Dateien unter `previews/s640|s1280/…` in `event-images` und `albums`, keine Bildumwandlung auf Abruf, kein neuer Dienst. Neue Uploads (Eventbild, Loungebild, Albumcover, Albumfotos) erzeugen sie im Browser des Admins; beim Löschen von Albumfotos werden sie mit entfernt. Bestand: Rückfall auf das Original, bis ein Admin unter Fotoalben „Fehlende Vorschaubilder ergänzen“ klickt (höchstens 25 je Klick, Originale und Datensätze unverändert). Details im Nachtrag.
9. **Abfragen** – umgesetzt (Website, nach Veröffentlichung): Verfügbarkeit pausiert bei unsichtbarem Tab, Zufallsanteil, wachsende Abstände nach Fehlern (15 s → 120 s); Prüfung nach Zahlung 2 s → 8 s, endet nach 10 Versuchen; Live-Check-in und Lounge-Verfügbarkeit pausieren bei unsichtbarem Tab. Offen: keine serverseitige Drosselung der reinen Lese-Abfragen (`get_ticket_availability`, `get_lounge_availability`, `get_purchased_tickets`).
10. **Massenanmeldungen** – teilweise: öffentliche Formulare, Checkout und Uploads sind serverseitig begrenzt (auch direkt über die Daten-API). Geprüfte Passwörter gegen Datenlecks sind seit 28.11. an. Offen: kein Bot-Schutz (Captcha) bei Registrierung/Login – braucht einen Anbieter-Schlüssel und eine Plattformeinstellung; Registrierung bestätigt E-Mails laut Projektnotiz sofort (nicht erneut geprüft). Neue Konten erhalten keine kostenwirksamen Rechte; Gastkauf bleibt ohne Konto.
11. **Kontingente/Überwachung** – umgesetzt und aktiv (Baustein oben). Keine Geldbudgets, keine Nachtsperre. Offen: keine Anzeige im Adminbereich (Tabellen `cost_guard_alerts`/`cost_guard_limits`); Ablehnungen der Formular-Trigger erscheinen nicht in `cost_guard_alerts` (werden mit der abgelehnten Anfrage zurückgerollt); Anbieterseitige Limits bei Resend, Mollie und im KI-Gateway wurden nicht eingesehen.

## Tests (alle am 31.12.2026 ausgeführt, nur Testdaten und Mocks)

- `src/test/costGuard.database.test.ts` – 11/11 in isolierter PostgreSQL 18.7 gegen exakt die Migrations-SQL: Grenzwert, Überlauf mit Wartezeit, Rücksetzung, 60 gleichzeitige Aufrufe (genau 20 durch), Reihenfolge, Andrang über eine Adresse, Override/Schalter nur für einen Dienst, einmalige Warnung, Rechte (anon/Nutzer/Admin), Formular-Trigger, Upload-Regel.
  Aufruf: `POSTGRES_BIN=<pg>/bin bash scripts/test-ticket-holds.sh src/test/costGuard.database.test.ts`
- `supabase/functions/_shared/costGuard_test.ts` – 18/18 gegen die echten Handler mit nachgebauten Anbietern (`costGuardWorld.ts`): kein Anbieteraufruf bei Ablehnung, 413/400 vor Zählern, Nachtzeit, Dienstkontingent mit genau einer Warnmail ohne Personenbezug, Störung (KI zu, Verkauf offen), Admin-Pflicht und Adressprüfung beim Banner, Maskierung, Reservierungsbezug, 150 Gäste über eine Adresse im Checkout, Zustellung von 300 bezahlten Bestellungen, Webhook-Flut, Standbildprüfung.
  Aufruf: `DENO_NO_PACKAGE_JSON=1 deno test --allow-net --allow-env --allow-read supabase/functions/`
- Bestehende Handler-Tests weiter grün: zusammen 49/49 (Deno). Vitest 120 bestanden (43 Datenbanktests laufen nur mit isolierter Datenbank). `tsgo -b --noEmit` ohne Fehler, `vite build` erfolgreich, `deno check` für alle geänderten Funktionen fehlerfrei.
- Live, ohne Kauf/Mail/Bestandsdaten: zu große Chat-Anfrage 413; unzulässige Sprache 400; Banner ohne Anmeldung 401; ungültige Kontakt-/Reservierungs-/Ticketmail-Anfragen 400; unbekanntes Ticket 404; MP4 als Bewerbungsfoto 400; direkter MP4-Upload 415; anonymer Zugriff auf Zähler, Grenzwerte und `cost_guard_take` abgewiesen; Upload-Zählfunktion über die Daten-API liefert `false`. Zähler für `ticket_pdf` und `upload_applicant_checked` wurden dabei angelegt (Funktion → Datenbank belegt).

Nicht getestet: echte Modell-, Mail- und Zahlungsaufrufe; Lasttest; die veröffentlichte Website mit den neuen Website-Änderungen; Upload-Regel und Formular-Trigger gegen die echte Speicher-/Daten-API mit zulässigen Daten (nur isoliert); Admin-Banner mit echter Anmeldung.
`deno check` meldet zwei Altfehler in `refund-ticket` (nicht geändert, nicht bereitgestellt).

Datenbank-Linter nach der Änderung: neu und beabsichtigt sind „RLS ohne Policy“ auf `cost_guard_buckets` und die für Gäste ausführbare Zählfunktion der Upload-Regel; die übrigen Hinweise bestanden vorher.

## Nachtrag: Befund der unabhängigen Code-Prüfung (hoch, behoben)

Die Upload-Regel in 0016 führte einen schreibenden Zähler. Der Speicherdienst wertet die Regel aber nur als Rechteprobe in einer zurückgerollten Transaktion aus, der Zähler wäre nie gestiegen. Migration 0017 ersetzt ihn durch eine lesende Zählung der tatsächlich gespeicherten Dateien (letzte Stunde/letzter Tag); Grenzwerte, Schalter und Overrides in `cost_guard_limits` gelten weiter. Für diese Upload-Grenzen gibt es deshalb keine Einträge in `cost_guard_alerts` und keine Warnmail. Der Test bildet jetzt die zurückgerollte Rechteprobe nach (11/11). Gegen den echten Speicherdienst mit einer zulässigen Datei weiterhin nicht geprüft.

## Nachtrag: Fehlzahlungsmail wieder abgeschaltet (31.12.2026)

- Vorheriger Stand: Der zuletzt belegt bereitgestellte Webhook (Stand `7c4256e` plus Abgleichfall) stornierte bei fehlgeschlagener, abgebrochener oder abgelaufener Lounge-Zahlung nur die offene Buchung und versandte nichts. Die Mail kam mit `6875656` in den Quelltext und war laut `docs/security-2026-11-27.md` bis 16.12. nicht bereitgestellt. Die Bereitstellung der 16 Funktionen am 31.12. hat sie mitaktiviert.
- Zusätzliches Risiko in dieser Zeit: `send-booking-email` lief weiter im alten Stand und kennt die Fehlzahlungs-Formulierung nicht; ein Aufruf hätte dem Gast die bestehende Absage-Mail geschickt.
- Korrektur: `mollie-webhook` versendet diese Mail nur noch, wenn `LOUNGE_PAYMENT_FAILED_MAIL` exakt `on` ist. Die Variable ist nicht gesetzt (geprüft: nur vier Secrets, keines davon). Stornierung, Zahlungsbestätigung, Bestätigungsmail, Rechnung, Ticketweg, Kostenschutz unverändert; der zurückgehaltene Versandcode und seine Tests bleiben auf main.
- Tests (echter Handler, alle Außenverbindungen nachgebaut): 18/18 – Schalter aus/ungesetzt/`off`/`true`/`ON` bei failed, canceled, expired und parallelen Rückrufen: Buchung storniert, kein Aufruf einer anderen Funktion; bezahlte Buchung weiterhin bestätigt mit genau einer Bestätigungsmail und einer Rechnung; die bisherigen 7 Tests laufen nur mit Schalter `on`. `deno check` fehlerfrei.
- Bereitgestellt: ausschließlich `mollie-webhook` (Quell-Hash `ddc32253…`); Unterschied zum Stand vom Vormittag sind nur diese Zeilen. Live nur eine Abweisung geprüft (ohne Zahlungs-ID → 400).
- Wurde in der Zwischenzeit eine Mail ausgelöst? Kein Hinweis darauf, aber nicht lückenlos belegbar: Die Funktionsprotokolle des Tages decken nur wenige Sekunden ab (ein Webhook-Aufruf mit 400 aus der eigenen Prüfung, kein Aufruf von `send-booking-email`). In der Datenbank gibt es 5 stornierte Lounge-Buchungen, alle vor dem 05.11. angelegt, und 14 offene; die Tabelle hat keinen Änderungszeitpunkt, eine Stornierung einer älteren offenen Buchung in diesem Fenster lässt sich daher nicht ausschließen. Verlässlich klärt das nur das Versandprotokoll des Mailanbieters (kein Zugriff von hier).

## Nachtrag: kleine Listenbilder (Punkt 8, 31.12.2026)

- Ausgangslage (nur gelesen): Albumfotos im Mittel 6,8 MB (bis 21 MB), Eventbilder im Mittel 2 MB; jede Kachel lud das Original.
- Stellen: Eventliste, Startseite (Highlights 1280, Karten 640), Lounges, Lounge-Auswahl am Event, Lounge-Plan, Fotoalben und Albumfotos (Großansicht und Download bleiben Original), Ticket-/Kontolisten, Dashboard, Admin-Fotoalben. Statische Bilder, Avatare und alle anderen Speicher bleiben unverändert.
- Ohne Vorschau: ein fehlgeschlagener kleiner Abruf, danach Original; je Sitzung nur ein Versuch pro Bild.
- Tests: `src/lib/listImage.test.tsx` 5/5 (nur zwei Größen, nur zwei Speicher, Rückfall genau einmal, Ergänzen überspringt Vorhandenes und hält die Obergrenze ein); Vorschau im Browser: Eventliste ohne Vorschauen → 9 Rückfälle auf Originale; mit nachgebauten Vorschauen → 9 Kacheln mit 640 px und kein Abruf eines Originals; Startseiten-Highlight nutzt 1280. Website-Tests 125 grün.
- Nicht geprüft: Erzeugen und Speichern echter Vorschaubilder mit Admin-Anmeldung (kein Schreibtest im Bestand), HEIC-Dateien (werden ggf. nicht erzeugt → Original). Für den Bestand wurde nichts erzeugt. Beim Löschen eines ganzen Albums bleiben wie bisher die Dateien im Speicher liegen, also auch deren Vorschauen.
