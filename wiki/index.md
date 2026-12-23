# Indice della wiki di UniBook

Una riga per pagina: link e sintesi. Aggiornato a ogni ingest.

## Entità
- [[prenotazione]] — Ciclo di vita e stati della prenotazione, incluso `ANNULLATA_DA_STUDENTE` (`RF-022`, `ADR-002`), contributo al report mensile (`RF-025`, `ADR-003`) e allineamento §5.1–§5.2 / `PA-02`–`PA-03`.

## Concetti
- [[cancellazione-prenotazione]] — Cancellazione da parte dello studente proprietario (`RF-022`, `PA-02` chiuso in bozza): `DELETE /prenotazioni/{id}`, `schemaVuoto`, termine di 60 min, audit `PRENOTAZIONE_ANNULLATA`/`RISORSA_ALTRUI_RICHIESTA` (`TS-01`) e concorrenza.
- [[report-mensile]] — Report mensile aggregato per `(aula, fascia)` (`RF-025`, `PA-03` chiuso in bozza): `GET /report/mensile`, solo `BIBLIOTECARIO`, JSON/CSV con difesa CSV Injection, soglia `SOGLIA_MINIMA_REPORT = 5` (`RS-07.4`), audit `REPORT_MENSILE_GENERATO` e `⚠ Contraddizione` su `TS-05`.
- [[sicurezza-e-codici-errore]] — Fix di sicurezza `TS-01` (`RS-03.2`, `RS-09`, `RS-10.2`) e `TS-05` (`RS-08.1`, `RS-08.2`, `500 ERRORE_INTERNO` con `correlazione`), aggiornamenti a §8.1, tracciabilità §12 (8 file, 130 test), osservazioni invariate e `⚠ Contraddizione` con `ADR-003`.

## Decisioni
- [[adr-002-cancellazione-studente]] — Decisioni sui punti aperti di `RF-022` (`PA-02` chiuso in bozza): diagramma degli stati (§5.2), nessuna email `RF-018`, nessun limite alle cancellazioni ripetute e recepimento nei test (`cancellazione.test.ts`, `sicurezza-ts01.test.ts`).
- [[adr-003-report-mensile]] — Decisioni approvate sui punti aperti di `RF-025` (`PA-03` chiuso in bozza): indicatori e annullamenti, export JSON/CSV e CSV Injection, soglia privacy e anti-differencing, periodo concluso, righe vuote e `⚠ Contraddizione` su `gestoreErrori`/`TS-05`.
