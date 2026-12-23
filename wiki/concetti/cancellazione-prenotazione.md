Regola funzionale `RF-022` (priorità M, chiude `PA-02`) che permette allo studente proprietario di cancellare una prenotazione `CONFERMATA` entro 60 minuti dall'inizio della fascia.
L'operazione è esposta tramite `DELETE /prenotazioni/{id}`, non invia email di conferma (`RF-018`) e non prevede limiti sulle cancellazioni ripetute secondo `ADR-002`.

## Regola di dominio (`RF-022`)
- Solo lo studente autenticato proprietario (ruolo `STUDENTE`, verificato lato server secondo `RS-03.1`, `RS-03.3`) può cancellare una propria prenotazione in stato `CONFERMATA` tramite `DELETE /prenotazioni/{id}` (fonte: raw/RF-022.md, RF-022 e Termini definiti).
- Il termine di cancellazione è di 60 minuti prima dell'inizio della fascia oraria (`RF-003`), definito dalla costante `ANTICIPO_CANCELLAZIONE_MINUTI` (= 60) in `src/config.ts` (fonte: raw/RF-022.md, RF-022, Termini definiti e Riepilogo dei riferimenti applicativi).
- Il calcolo ha granularità al minuto (coerente con `minutiAssolutiDi` in `src/domain/regole.ts`) ed è riferito all'ora legale italiana (`Europe/Rome`, `A-03`, `RNF-07`): con differenza `>= 60` minuti (incluso `== 60`) la cancellazione è ammessa; con `< 60` minuti è tardiva (fonte: raw/RF-022.md, RF-022).
- In caso di esito positivo, il sistema risponde `HTTP 200` con `VistaPrenotazione` (`id`, `aula: { id, nome, sede }`, `data`, `fascia`, `stato: "ANNULLATA_DA_STUDENTE"`), aggiorna lo stato in `ANNULLATA_DA_STUDENTE` e libera il posto (fonte: raw/RF-022.md, RF-022 e Riepilogo dei riferimenti applicativi).
- L'operazione registra l'evento di audit `PRENOTAZIONE_ANNULLATA` senza dati personali in chiaro (`RS-09`) e la prenotazione non conta come no-show per la penalità (`RF-021`) (fonte: raw/RF-022.md, RF-022 e Riepilogo dei riferimenti applicativi).

## Ordine di precedenza dei controlli ed eccezioni
Tutte le risposte di errore seguono il formato `{ codice, messaggio }` in italiano (§6, `RS-08`, `RNF-05`) nel seguente ordine tassativo (fonte: raw/RF-022.md, Ordine di precedenza dei controlli ed eccezioni):
1. **Autenticazione e ruolo (`401` / `403`):** non autenticato `401 NON_AUTENTICATO` (`RF-001`), privo di ruolo `403 RUOLO_NON_ABILITATO` (`RF-001`), ruolo diverso da `STUDENTE` (inclusi `BIBLIOTECARIO` e `ADMIN`) `403 ACCESSO_NEGATO` (`RS-02`); il bibliotecario non cancella per conto dello studente (fonte: raw/RF-022.md, Ordine di precedenza dei controlli ed eccezioni).
2. **Esistenza e proprietà (`404`):** `{id}` malformato (non UUID), inesistente o di un altro studente restituisce `404 PRENOTAZIONE_NON_TROVATA` con risposta identica byte per byte in tutti i casi (`RS-03.2`), prima dei controlli su stato e termine; l'evento di audit `RISORSA_ALTRUI_RICHIESTA` viene registrato solo per risorsa altrui (`TS-01`, `RS-09`) (fonte: raw/RF-022.md, Ordine di precedenza dei controlli ed eccezioni; raw/aggiornamento-analisi-rf022-rf025.md, 3. Modifiche a §8 – Interfacce: API REST).
3. **Stato (`409`):** stato diverso da `CONFERMATA` — inclusa una seconda `DELETE` su una prenotazione già `ANNULLATA_DA_STUDENTE` (operazione non idempotente) — restituisce `409 STATO_NON_VALIDO` senza modificare lo stato (fonte: raw/RF-022.md, Ordine di precedenza dei controlli ed eccezioni).
4. **Termine (`409`):** meno di `ANTICIPO_CANCELLAZIONE_MINUTI` (60 minuti) all'inizio della fascia — inclusa una prenotazione ancora `CONFERMATA` oltre l'inizio della fascia prima del job `RF-016` — restituisce `409 CANCELLAZIONE_TARDIVA` senza modificare lo stato (fonte: raw/RF-022.md, Ordine di precedenza dei controlli ed eccezioni).

## Requisiti trasversali e sicurezza
- **Validazione input (`RS-04.2`):** parametri query e body sono validati con `schemaVuoto` (`z.strictObject({})`); parametri o campi non previsti sono rifiutati con `400 INPUT_NON_VALIDO` (fonte: raw/RF-022.md, Riferimenti trasversali e sicurezza; raw/aggiornamento-analisi-rf022-rf025.md, 3. Modifiche a §8 – Interfacce: API REST).
- **Rate limiting (`RS-10.1`):** soggetto al limite globale di 60 richieste/minuto per utente (`429 TROPPE_RICHIESTE`) (fonte: raw/RF-022.md, Riferimenti trasversali e sicurezza).
- **Concorrenza (`RS-10.3`, `ADR-001`):** transizione atomica; su due `DELETE /prenotazioni/{id}` simultanee una sola restituisce `200` (con un solo evento `PRENOTAZIONE_ANNULLATA`) e l'altra `409 STATO_NON_VALIDO` (fonte: raw/RF-022.md, Riferimenti trasversali e sicurezza).
- **Audit (`RS-09.1`, `RS-09.2`, `RS-09.3`):** l'esito positivo registra `PRENOTAZIONE_ANNULLATA` con data/ora, hash di `sso_subject`, esito e correlazione, senza dati personali in chiaro; gli errori `401`, `403` e `404` su prenotazione altrui seguono `RS-09.1` (fonte: raw/RF-022.md, Riferimenti trasversali e sicurezza).
- **Errori imprevisti (`RS-08.2`):** `500 ERRORE_INTERNO` con identificativo di correlazione (fonte: raw/RF-022.md, Riferimenti trasversali e sicurezza).

## Effetti sulle regole collegate
- **Disponibilità e capienza (`RF-002`, `RF-010`):** il posto torna disponibile (fonte: raw/RF-022.md, Effetti sulle regole collegate).
- **Prenotazioni attive e sovrapposizione (`RF-011`, `RF-012`):** non conta più come prenotazione attiva e lo studente può riprenotare la stessa data e fascia oraria (fonte: raw/RF-022.md, Effetti sulle regole collegate).
- **Chiusura straordinaria (`RF-005`):** non sovrascrive `ANNULLATA_DA_STUDENTE` con `ANNULLATA_DA_SISTEMA` (fonte: raw/RF-022.md, Effetti sulle regole collegate).
- **Penalità no-show (`RF-021`):** non conta come no-show; una penalità attiva blocca solo `POST /prenotazioni` e non impedisce `DELETE` su prenotazioni esistenti (fonte: raw/RF-022.md, Effetti sulle regole collegate).
- **Promemoria (`RF-017`):** al minuto `-60` non viene inviato se la prenotazione è già `ANNULLATA_DA_STUDENTE` (fonte: raw/RF-022.md, Effetti sulle regole collegate).
- **Email di conferma (`RF-018`) e cancellazioni ripetute:** secondo `ADR-002` non viene inviata alcuna email di conferma alla cancellazione e non vengono introdotti limiti o penalità per cancellazioni ripetute a ridosso del termine (fonte: raw/adr/ADR-002-cancellazione-studente.md, Decisione 2 e 3).

## Criteri di accettazione
- Coprono esito positivo entro il termine (es. 90 min e limite esatto `-60` min), cancellazione tardiva (`-59` min e oltre l'inizio fascia prima di `RF-016`), stato diverso da `CONFERMATA`, seconda `DELETE` non idempotente, prenotazione altrui/inesistente/`{id}` malformato con `404` identica byte per byte, ruoli `BIBLIOTECARIO` e `ADMIN` (`403 ACCESSO_NEGATO`), due `DELETE` simultanee, audit `PRENOTAZIONE_ANNULLATA` senza dati personali ed esclusione dal conteggio no-show (`RF-021`) (fonte: raw/RF-022.md, Criteri di accettazione).

## Note sullo stato della fonte
- La tabella iniziale di `docs/raw/RF-022.md` riporta ancora `Stato | Bozza in attesa di approvazione` e i tre punti aperti (diagramma degli stati §5.2, email di conferma `RF-018`, limiti alle cancellazioni ripetute) come "da chiudere con ADR"; tali punti risultano indirizzati in `docs/raw/adr/ADR-002-cancellazione-studente.md` (fonte: raw/RF-022.md, intestazione e Punti aperti; raw/adr/ADR-002-cancellazione-studente.md, Contesto e Decisione).
- La bozza `docs/raw/aggiornamento-analisi-rf022-rf025.md` (`Stato: Bozza in attesa di approvazione umana`, `RS-12.3`) recepisce `DELETE /prenotazioni/{id}` in §8, separa `STATO_NON_VALIDO` da `CHECKIN_NON_APERTO`/`CHECKIN_SCADUTO` e aggiunge `CANCELLAZIONE_TARDIVA` in §8.1, chiude formalmente `PA-02` in §11 (`Chiuso (RF-022, ADR-002)`) e traccia `tests/cancellazione.test.ts` (26 test) e `tests/sicurezza-ts01.test.ts` (5 test, `TS-01`) in §12 (fonte: raw/aggiornamento-analisi-rf022-rf025.md, 3. Modifiche a §8 – Interfacce: API REST, 4. Modifiche a §8.1 – Codici di errore, 5. Modifiche a §11 – Punti aperti e 6. Modifiche a §12 – Tracciabilità).

## Pagine correlate
- [[prenotazione]]
- [[adr-002-cancellazione-studente]]
- [[sicurezza-e-codici-errore]]
