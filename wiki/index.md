# Indice della wiki di UniBook

Una riga per pagina: link e sintesi. Aggiornato a ogni ingest.

## Entità
- [[prenotazione]] — Ciclo di vita e stati della prenotazione, incluso il nuovo stato finale `ANNULLATA_DA_STUDENTE` (`RF-022`, `ADR-002`).

## Concetti
- [[cancellazione-prenotazione]] — Cancellazione da parte dello studente proprietario (`RF-022`): `DELETE /prenotazioni/{id}`, termine di 60 min, precedenza errori, concorrenza e audit.

## Decisioni
- [[adr-002-cancellazione-studente]] — Decisioni sui punti aperti di `RF-022`: diagramma degli stati (§5.2), nessuna email `RF-018` e nessun limite alle cancellazioni ripetute.
