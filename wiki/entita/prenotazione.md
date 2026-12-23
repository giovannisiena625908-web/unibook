Entità centrale del dominio UniBook che rappresenta l'assegnazione di un posto in un'aula, in una data e fascia oraria, a uno studente.
Questa pagina raccoglie lo stato e le transizioni introdotte da RF-022 e decise in ADR-002 in relazione al ciclo di vita della prenotazione.

## Stati e transizioni
- La prenotazione in stato `CONFERMATA` è l'unico stato in cui la cancellazione da parte dello studente proprietario è ammessa (`RF-022`) (fonte: raw/RF-022.md, Termini definiti).
- A seguito della cancellazione andata a buon fine, la prenotazione passa nello stato `ANNULLATA_DA_STUDENTE` (`RF-022`) (fonte: raw/RF-022.md, RF-022 e Termini definiti).
- Secondo `ADR-002`, lo stato `ANNULLATA_DA_STUDENTE` viene aggiunto al diagramma degli stati (§5.2) come stato finale irreversibile, con una sola transizione in ingresso `CONFERMATA → ANNULLATA_DA_STUDENTE` e nessuna transizione in uscita (fonte: raw/adr/ADR-002-cancellazione-studente.md, Decisione 1).
- Non sono ammesse transizioni di cancellazione da stati diversi da `CONFERMATA` (`PRESENTE`, `NO_SHOW`, `ANNULLATA_DA_SISTEMA`, `CONCLUSA`) né da una prenotazione già `ANNULLATA_DA_STUDENTE`: la richiesta risponde `409 STATO_NON_VALIDO` e lo stato non cambia (`RF-022`, `ADR-002`) (fonte: raw/RF-022.md, Ordine di precedenza dei controlli ed eccezioni e Criteri di accettazione; raw/adr/ADR-002-cancellazione-studente.md, Decisione 1).
- Lo stato `ANNULLATA_DA_STUDENTE` non viene eliminato fisicamente dal database, così da mantenere lo storico degli ultimi 30 giorni (`RF-014`) e distinguere la scelta volontaria dello studente da `ANNULLATA_DA_SISTEMA` (`RF-005`) (fonte: raw/adr/ADR-002-cancellazione-studente.md, Decisione 1 e Conseguenze).

## Effetti dello stato `ANNULLATA_DA_STUDENTE`
- Non occupa più un posto in aula: la disponibilità aumenta e il posto torna prenotabile (`RF-002`, `RF-010`) (fonte: raw/RF-022.md, Effetti sulle regole collegate; raw/adr/ADR-002-cancellazione-studente.md, Conseguenze Punto 1).
- Non conta come prenotazione attiva (`RF-012`) né blocca una nuova prenotazione nella stessa data e fascia oraria (`RF-011`) (fonte: raw/RF-022.md, Effetti sulle regole collegate).
- Una chiusura straordinaria successiva (`RF-005`) non sovrascrive lo stato `ANNULLATA_DA_STUDENTE` in `ANNULLATA_DA_SISTEMA` (fonte: raw/RF-022.md, Effetti sulle regole collegate).
- Al minuto `-60`, se la prenotazione è già `ANNULLATA_DA_STUDENTE`, il promemoria (`RF-017`) non viene inviato (fonte: raw/RF-022.md, Effetti sulle regole collegate).
- Non conta come no-show ai fini della penalità (`RF-021`) (fonte: raw/RF-022.md, RF-022 e Effetti sulle regole collegate).
- Nel report mensile aggregato (`RF-025`, `ADR-003`), `ANNULLATA_DA_STUDENTE` è conteggiata separatamente in `annullateDaStudente`, distinta da `ANNULLATA_DA_SISTEMA` (`annullateDaSistema`), ed entrambe sono escluse dal denominatore `concluse + noShow` di `tassoPresenza` e `tassoNoShow` (pur rientrando in `totale` e nel calcolo interno di `studentiDistinti`) (fonte: raw/RF-025.md, Termini definiti; raw/adr/ADR-003-report-mensile.md, Decisione 1).
- Sempre nel report mensile (`RF-025`, `ADR-003`), `CONCLUSA` e `NO_SHOW` alimentano `concluse`, `noShow` e il denominatore dei tassi; eventuali prenotazioni residue in stati non finali (`CONFERMATA`, `PRESENTE`) non rientrano nel denominatore né nei contatori di stato finale ma contribuiscono a `totale` e `studentiDistinti` (fonte: raw/RF-025.md, Termini definiti; raw/adr/ADR-003-report-mensile.md, Decisione 1).

## Note di allineamento documentale e applicativo
- Lo stato `ANNULLATA_DA_STUDENTE` non è ancora integrato in `docs/raw/analisi-funzionale-v2.md` §5.1–§5.2, ma è predisposto nella bozza di aggiornamento `docs/raw/aggiornamento-analisi-rf022-rf025.md` (marcata `Bozza in attesa di approvazione umana`, `RS-12.3`) con il nuovo diagramma degli stati §5.2 (`CONFERMATA -> ANNULLATA_DA_STUDENTE`, stati finali `NO_SHOW`, `ANNULLATA_DA_SISTEMA`, `ANNULLATA_DA_STUDENTE`, `CONCLUSA`) e la chiusura di `PA-02` (`RF-022`, `ADR-002`) e `PA-03` (`RF-025`, `ADR-003`) in §11 (fonte: raw/adr/ADR-002-cancellazione-studente.md, Conseguenze Punto 1; raw/aggiornamento-analisi-rf022-rf025.md, 1. Modifiche a §5.1 – Entità (Prenotazione), 2. Modifiche a §5.2 – Stati della prenotazione e 5. Modifiche a §11 – Punti aperti).
- Nessun'altra modifica alle entità `Aula`, `Studente` e `Chiusura`: `id` in `src/db/schema.sql` è già `TEXT PRIMARY KEY` UUID (`RS-03.4`) (fonte: raw/aggiornamento-analisi-rf022-rf025.md, 1. Modifiche a §5.1 – Entità (Prenotazione)).
- A livello applicativo, l'allineamento previsto da `ADR-002` è verificato nel codice: `src/db/schema.sql` include `'ANNULLATA_DA_STUDENTE'` nel vincolo `CHECK (stato IN (...))`, e `src/domain/regole.ts` include `"ANNULLATA_DA_STUDENTE"` in `StatoPrenotazione` mantenendolo escluso da `STATI_CHE_OCCUPANO` (fonte: raw/adr/ADR-002-cancellazione-studente.md, Conseguenze Punto 1; raw/aggiornamento-analisi-rf022-rf025.md, 2. Modifiche a §5.2 – Stati della prenotazione).

## Pagine correlate
- [[cancellazione-prenotazione]]
- [[adr-002-cancellazione-studente]]
- [[report-mensile]]
- [[adr-003-report-mensile]]
- [[sicurezza-e-codici-errore]]
