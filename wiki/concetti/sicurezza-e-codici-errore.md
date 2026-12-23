Sintesi dei fix di sicurezza `TS-01` (`RS-03.2`, `RS-09`, `RS-10.2`) e `TS-05` (`RS-08.1`, `RS-08.2`) e degli aggiornamenti alla tabella dei codici errore (§8.1) e alla tracciabilità (§12) per `RF-022` e `RF-025`.
Raccoglie inoltre la segnalazione di contraddizione tra `ADR-003` e la bozza di aggiornamento su `gestoreErrori` (`500 ERRORE_INTERNO`) e le osservazioni lasciate invariate fuori perimetro.

## Fix di sicurezza `TS-01` (`RS-03.2`, `RS-09`, `RS-10.2`)
- `TS-01` copre i controlli su `RS-03.2`, `RS-09`, `RS-10.2`, `RF-015`, `RF-001` e `RS-02` (caso d'uso `UC-02`) nei sorgenti `src/servizi/checkin.ts`, `src/servizi/prenotazioni.ts`, `src/audit.ts` e `src/rotte.ts`, verificati da `tests/sicurezza-ts01.test.ts` (5 test) (fonte: raw/aggiornamento-analisi-rf022-rf025.md, 6. Modifiche a §12 – Tracciabilità).
- In `DELETE /prenotazioni/{id}` (`RF-022`, `ADR-002`), `{id}` malformato, inesistente o appartenente a un altro studente restituiscono tutti `404 PRENOTAZIONE_NON_TROVATA` con risposta identica byte per byte (`RS-03.2`), registrando l'evento di audit `RISORSA_ALTRUI_RICHIESTA` solo quando la risorsa appartiene a un altro studente (fonte: raw/aggiornamento-analisi-rf022-rf025.md, 3. Modifiche a §8 – Interfacce: API REST).

## Fix di sicurezza `TS-05` (`RS-08.1`, `RS-08.2`)
- Per `ERRORE_INTERNO` (`HTTP 500`, `RS-08.1`, `RS-08.2`, `TS-05`), `gestoreErrori` in `src/app.ts` restituisce `{ codice: "ERRORE_INTERNO", messaggio, correlazione }` con messaggio generico in italiano e identificativo di correlazione uguale a `X-Correlation-Id`, senza esporre `message`, `stack` o `dettagli` dell'errore (registrati solo nel log lato server `errore_imprevisto`) (fonte: raw/aggiornamento-analisi-rf022-rf025.md, 4. Modifiche a §8.1 – Codici di errore).
- Il fix `TS-05` coinvolge `src/app.ts`, `src/sicurezza.ts`, `src/log.ts` e `src/errori.ts` ed è verificato da `tests/sicurezza-ts05.test.ts` (2 test) (fonte: raw/aggiornamento-analisi-rf022-rf025.md, 4. Modifiche a §8.1 – Codici di errore e 6. Modifiche a §12 – Tracciabilità).

## ⚠ Contraddizione su `gestoreErrori` (`500 ERRORE_INTERNO` / `TS-05`)
- **⚠ Contraddizione:** [[adr-003-report-mensile]] riporta la segnalazione in `docs/raw/adr/ADR-003-report-mensile.md` secondo cui `gestoreErrori` in `src/app.ts` espone ancora `errore.message` e `errore.stack` sui `500 ERRORE_INTERNO` (`RS-08.2` / `TS-05`) (fonte: raw/adr/ADR-003-report-mensile.md, Conseguenze Punto 2). Al contrario, `docs/raw/aggiornamento-analisi-rf022-rf025.md` dichiara superata tale segnalazione, documentando il fix `TS-05` in `src/app.ts` coperto da `tests/sicurezza-ts05.test.ts` (fonte: raw/aggiornamento-analisi-rf022-rf025.md, 4. Modifiche a §8.1 – Codici di errore).
- **Decisione richiesta:** poiché la nuova fonte è ancora marcata `Bozza in attesa di approvazione umana (RS-12.3)` e le contraddizioni si chiudono solo con un ADR approvato, serve conferma umana (o aggiornamento/ADR approvato) per chiudere formalmente la segnalazione in `ADR-003` (fonte: raw/aggiornamento-analisi-rf022-rf025.md, intestazione).

## Aggiornamenti ai codici di errore (§8.1)
- `CHECKIN_NON_APERTO, CHECKIN_SCADUTO` (`409`) restano riferiti a `RF-015`, separati da `STATO_NON_VALIDO` (fonte: raw/aggiornamento-analisi-rf022-rf025.md, 4. Modifiche a §8.1 – Codici di errore).
- `STATO_NON_VALIDO` (`409`) copre sia `RF-015` (check-in su prenotazione non `CONFERMATA`) sia `RF-022` (cancellazione su stato diverso da `CONFERMATA`, inclusa una seconda `DELETE` su `ANNULLATA_DA_STUDENTE`) (fonte: raw/aggiornamento-analisi-rf022-rf025.md, 4. Modifiche a §8.1 – Codici di errore).
- `CANCELLAZIONE_TARDIVA` (`409`, `RF-022`): richiesta a meno di 60 minuti dall'inizio della fascia, inclusa prenotazione ancora `CONFERMATA` oltre l'inizio prima del job `RF-016` (fonte: raw/aggiornamento-analisi-rf022-rf025.md, 4. Modifiche a §8.1 – Codici di errore).
- `MESE_NON_CONCLUSO` (`400`, `RF-025`): report richiesto per il mese corrente o futuro nel fuso `Europe/Rome` (`verificaMeseConcluso` in `src/domain/report-mensile.ts`); è l'unico codice personalizzato introdotto da `GET /report/mensile`, che riusa altrimenti `NON_AUTENTICATO` (`401`), `RUOLO_NON_ABILITATO` (`403`), `ACCESSO_NEGATO` (`403`), `INPUT_NON_VALIDO` (`400`), `TROPPE_RICHIESTE` (`429`) ed `ERRORE_INTERNO` (`500`) (fonte: raw/aggiornamento-analisi-rf022-rf025.md, 4. Modifiche a §8.1 – Codici di errore).
- `ERRORE_INTERNO` (`500`, `RS-08.1`, `RS-08.2`, `TS-05`): aggiornato secondo il comportamento ripulito con `correlazione` (vedi sopra `⚠ Contraddizione`) (fonte: raw/aggiornamento-analisi-rf022-rf025.md, 4. Modifiche a §8.1 – Codici di errore).

## Riepilogo di tracciabilità (§12) e suite di test
- Suite complessiva verificata con `npm test -- --reporter=verbose`: **8 file di test, 130 test** (supportati da `tests/helpers.ts`), ripartiti tra 4 file iniziali (**50 test**) e 4 nuovi file (**80 test**) (fonte: raw/aggiornamento-analisi-rf022-rf025.md, 6. Modifiche a §12 – Tracciabilità):
  - `tests/accesso-e-aule.test.ts` (`16` test): `RF-001..RF-005` (`UC-01`, `UC-03`)
  - `tests/prenotazioni.test.ts` (`13` test): `RF-010..RF-014`, `RF-018` (`UC-01`)
  - `tests/checkin-e-processi.test.ts` (`9` test): `RF-015..RF-018` (`UC-02`, `UC-01`)
  - `tests/bibliotecari-e-sicurezza.test.ts` (`12` test): `RF-019`, `RF-020`, `RS-01..RS-12` (suite iniziale: `TS-02`, `TS-03`, `TS-04`, `TS-06`, `TS-07`, `RS-09.4`)
  - `tests/cancellazione.test.ts` (`26` test): `RF-022`, `ADR-002`, `RS-02`, `RS-03`, `RS-04`, `RS-09`, `RS-10`, `A-03`, `RNF-07`
  - `tests/report-mensile.test.ts` (`47` test): `RF-025`, `ADR-003`, `RF-001`, `RS-02`, `RS-04`, `RS-05`, `RS-07.4`, `RS-09`, `RS-10.1`, `RS-11`, `A-03`, `RNF-07`
  - `tests/sicurezza-ts01.test.ts` (`5` test): `TS-01`, `RS-03.2`, `RS-09`, `RS-10.2`, `RF-015`, `RF-001`, `RS-02` (`UC-02`)
  - `tests/sicurezza-ts05.test.ts` (`2` test): `TS-05`, `RS-08.1`, `RS-08.2` (tutti i casi d'uso)

## Osservazioni lasciate invariate (fuori perimetro)
1. **`occupazioneGiornaliera` (`RF-019`, `src/servizi/report.ts`) senza soglia minima `5`:** `GET /occupazione` non applica `SOGLIA_MINIMA_REPORT`; scelta annotata fuori perimetro in `ADR-003` e rinviata a eventuale ADR dedicato (fonte: raw/aggiornamento-analisi-rf022-rf025.md, 7. Nota finale – Osservazioni lasciate invariate).
2. **`z.object` sugli schemi preesistenti in `src/validazione.ts`:** `schemaQueryData`, `schemaQueryOccupazione` e `schemaQueryAudit` usano ancora `z.object` (a differenza di `schemaQueryReportMensile` e `schemaVuoto`, che usano `z.strictObject`), lasciati invariati perché fuori perimetro di `RF-022` e `RF-025` (fonte: raw/aggiornamento-analisi-rf022-rf025.md, 7. Nota finale – Osservazioni lasciate invariate).
3. **`PREFISSI_FORMULA_CSV` (`src/domain/report-mensile.ts`):** limitato ai soli 6 prefissi `=`, `+`, `-`, `@`, `\t`, `\r` (senza `\n` e spazi iniziali), fedelmente alla specifica `RF-025` / `ADR-003` (fonte: raw/aggiornamento-analisi-rf022-rf025.md, 7. Nota finale – Osservazioni lasciate invariate).

## Stato della fonte
- `docs/raw/aggiornamento-analisi-rf022-rf025.md` è collocata in `docs/raw/` ma riporta nell'intestazione `Stato | Bozza in attesa di approvazione umana (RS-12.3)` e propone modifiche destinate a `docs/raw/analisi-funzionale-v2.md` (§5.1, §5.2, §8, §8.1, §11, §12) (fonte: raw/aggiornamento-analisi-rf022-rf025.md, intestazione).

## Pagine correlate
- [[cancellazione-prenotazione]]
- [[report-mensile]]
- [[adr-002-cancellazione-studente]]
- [[adr-003-report-mensile]]
- [[prenotazione]]
