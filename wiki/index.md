# Indice della wiki di UniBook

Una riga per pagina: link e sintesi. Aggiornato a ogni ingest.

## Entità
- [[prenotazione]] — Ciclo di vita e stati della prenotazione, incluso `ANNULLATA_DA_STUDENTE` (`RF-022`, `ADR-002`) e il contributo degli stati al report mensile (`RF-025`, `ADR-003`).

## Concetti
- [[cancellazione-prenotazione]] — Cancellazione da parte dello studente proprietario (`RF-022`): `DELETE /prenotazioni/{id}`, termine di 60 min, precedenza errori, concorrenza e audit.
- [[report-mensile]] — Report mensile aggregato per `(aula, fascia)` (`RF-025`): `GET /report/mensile`, solo `BIBLIOTECARIO`, JSON/CSV con difesa CSV Injection, soglia `SOGLIA_MINIMA_REPORT = 5` (`RS-07.4`) e audit `REPORT_MENSILE_GENERATO`.

## Decisioni
- [[adr-002-cancellazione-studente]] — Decisioni sui punti aperti di `RF-022`: diagramma degli stati (§5.2), nessuna email `RF-018` e nessun limite alle cancellazioni ripetute.
- [[adr-003-report-mensile]] — Decisioni approvate sui punti aperti di `RF-025`: indicatori e annullamenti, export JSON/CSV e CSV Injection, soglia privacy e anti-differencing, periodo concluso e righe vuote.
