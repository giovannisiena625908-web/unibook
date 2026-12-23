# Bozza di aggiornamento – Analisi funzionale (RF-022, RF-025, TS-01, TS-05)

| Campo | Valore |
| --- | --- |
| Documento target | `docs/raw/analisi-funzionale-v2.md` |
| Sezioni interessate | §5.1, §5.2, §8, §8.1, §11, §12 |
| Fonti di riferimento | `docs/raw/RF-022.md`, `docs/raw/adr/ADR-002-cancellazione-studente.md`, `docs/raw/RF-025.md`, `docs/raw/adr/ADR-003-report-mensile.md`, `wiki/index.md` |
| Stato | Bozza in attesa di approvazione umana (RS-12.3) |
| Data | 2026-12-23 |

> **Nota:** questa bozza non modifica alcun file in `docs/raw/`, `src/`, `tests/` o `wiki/`. Le modifiche riportate di seguito vanno integrate in `docs/raw/analisi-funzionale-v2.md` (o nella versione successiva approvata) solo dopo revisione umana.

---

## 1. Modifiche a §5.1 – Entità (`Prenotazione`)

In §5.1, nella tabella degli attributi dell'entità **Prenotazione**, sostituire la riga dell'attributo `stato`:

**Prima:**

```markdown
| stato | CONFERMATA, PRESENTE, NO_SHOW, ANNULLATA_DA_SISTEMA, CONCLUSA | |
```

**Dopo:**

```markdown
| stato | CONFERMATA, PRESENTE, NO_SHOW, ANNULLATA_DA_SISTEMA, ANNULLATA_DA_STUDENTE, CONCLUSA | `ANNULLATA_DA_STUDENTE` introdotto da RF-022 / ADR-002 |
```

*(Nessun'altra modifica alle entità `Aula`, `Studente`, `Chiusura`; `id` in `src/db/schema.sql` è già `TEXT PRIMARY KEY` UUID ai sensi di RS-03.4.)*

---

## 2. Modifiche a §5.2 – Stati della prenotazione

Sostituire l'intero contenuto di §5.2 con il seguente diagramma e testo (RF-022, ADR-002):

````markdown
### 5.2 Stati della prenotazione

```
               check-in entro 15 min            fine fascia
CONFERMATA ───────────────────────────► PRESENTE ───────────► CONCLUSA
    │
    ├── nessun check-in entro 15 min ───────────────► NO_SHOW
    │
    ├── chiusura straordinaria dell'aula ───────────► ANNULLATA_DA_SISTEMA
    │
    └── cancellazione dello studente (≥ 60 min) ────► ANNULLATA_DA_STUDENTE
```

Gli stati `NO_SHOW`, `ANNULLATA_DA_SISTEMA`, `ANNULLATA_DA_STUDENTE` e `CONCLUSA` sono finali.
````

**Dettagli normativi collegati (ADR-002):**
- È ammessa **una sola transizione** verso il nuovo stato: `CONFERMATA -> ANNULLATA_DA_STUDENTE` (nessuna transizione in uscita; una seconda `DELETE /prenotazioni/{id}` restituisce `409 STATO_NON_VALIDO`).
- Il termine è `ANTICIPO_CANCELLAZIONE_MINUTI = 60` (`src/config.ts`), calcolato con granularità al minuto in ora legale italiana (`Europe/Rome`, A-03 / RNF-07).
- Non viene inviata alcuna email di conferma `RF-018` alla cancellazione e non sono previsti limiti/penalità sulle cancellazioni ripetute all'ultimo momento (l'evento `PRENOTAZIONE_ANNULLATA` in audit consente il monitoraggio futuro).
- Allineamento già verificato nel codice: `src/db/schema.sql` (`CHECK (stato IN (... 'ANNULLATA_DA_STUDENTE' ...))`), `src/domain/regole.ts` (`StatoPrenotazione` include `"ANNULLATA_DA_STUDENTE"`, escluso da `STATI_CHE_OCCUPANO`).

---

## 3. Modifiche a §8 – Interfacce: API REST

Nella tabella degli endpoint di §8 aggiungere le due righe seguenti (in ordine: la `DELETE` nella sezione prenotazioni dopo `POST /prenotazioni/{id}/checkin`; la `GET /report/mensile` dopo `GET /occupazione`):

```markdown
| DELETE /prenotazioni/{id} | Cancella una propria prenotazione `CONFERMATA` fino a 60 minuti prima dell'inizio della fascia (`ANTICIPO_CANCELLAZIONE_MINUTI`); non idempotente (200 con `VistaPrenotazione`, audit `PRENOTAZIONE_ANNULLATA`, nessuna email RF-018) | STUDENTE, solo proprietario | RF-022 (ADR-002) |
| GET /report/mensile?anno=AAAA&mese=MM&format=json\|csv | Report mensile aggregato per `(aula, fascia)` su mesi già conclusi (`Europe/Rome`). Formato `json` di default o `csv` (`?format=csv`, difesa CSV Injection). Soglia privacy `k = 5` (`SOGLIA_MINIMA_REPORT = 5`) su studenti distinti: sotto soglia `oscurato: true` con tutti i conteggi e i tassi a `null` (vuoti in CSV); nessun totale aggregato, né `studentiDistinti`, né dati personali; audit `REPORT_MENSILE_GENERATO` | BIBLIOTECARIO | RF-025 (ADR-003), RS-07.4 |
```

**Dettaglio contrattuale di `GET /report/mensile` (verificato in `src/rotte.ts`, `src/validazione.ts`, `src/domain/report-mensile.ts`, `src/servizi/report.ts`):**
- Parametri validati con `z.strictObject` (`schemaQueryReportMensile`): `anno` (`^\d{4}$`, `1970..9999`), `mese` (`^(0[1-9]|1[0-2])$`), `format` opzionale (`"json" | "csv"`, default `"json"`). Qualsiasi parametro imprevisto produce `400 INPUT_NON_VALIDO`.
- Soglia `k = 5` (`SOGLIA_MINIMA_REPORT` in `src/config.ts`) calcolata internamente tramite `COUNT(DISTINCT p.studente_id)` per gruppo `(aula, fascia)` e mai esposta in risposta o nei log.
- Sotto soglia (`1 <= studentiDistinti < 5`): riga mantenuta con `oscurato: true` e i 7 campi `totale`, `concluse`, `noShow`, `annullateDaStudente`, `annullateDaSistema`, `tassoPresenza`, `tassoNoShow` tutti a `null` (campi vuoti in CSV).
- Nessun totale aggregato (né per aula, né per sede, né globale) e nessun dato personale in JSON o CSV (prevenzione del *differencing*, RS-07.4).
- Denominatore dei tassi: `concluse + noShow` (`null` se `0`); arrotondamento a 2 decimali in scala `0..100`.
- Export CSV: `Content-Type: text/csv; charset=utf-8`, `Content-Disposition: attachment; filename="report-mensile-AAAA-MM.csv"`, separatore `,`, intestazione fissa a 12 colonne, neutralizzazione dei prefissi `=`, `+`, `-`, `@`, `\t`, `\r` con apostrofo `'` e quoting RFC 4180 su `aulaNome` e `aulaSede`.

**Dettaglio contrattuale di `DELETE /prenotazioni/{id}` (verificato in `src/rotte.ts`, `src/servizi/prenotazioni.ts`):**
- Parametri query e body validati con `schemaVuoto` (`z.strictObject({})`): parametri/campi imprevisti producono `400 INPUT_NON_VALIDO`.
- Precedenza controlli: `401`/`403` (auth/ruolo) → `404 PRENOTAZIONE_NON_TROVATA` (UUID malformato, inesistente o di altro studente, risposta identica byte per byte; audit `RISORSA_ALTRUI_RICHIESTA` solo per risorsa altrui) → `409 STATO_NON_VALIDO` (stato diverso da `CONFERMATA`, inclusa seconda `DELETE`) → `409 CANCELLAZIONE_TARDIVA` (meno di 60 minuti all'inizio della fascia) → `200 OK` con `VistaPrenotazione` e audit `PRENOTAZIONE_ANNULLATA`.

---

## 4. Modifiche a §8.1 – Codici di errore

Applicare le seguenti modifiche puntuali alla tabella §8.1:

1. **Estendere** la riga esistente di `CHECKIN_NON_APERTO, CHECKIN_SCADUTO, STATO_NON_VALIDO` (preferibilmente separando `STATO_NON_VALIDO` per chiarezza di tracciabilità):

   **Prima:**
   ```markdown
   | CHECKIN_NON_APERTO, CHECKIN_SCADUTO, STATO_NON_VALIDO | 409 | RF-015 |
   ```

   **Dopo:**
   ```markdown
   | CHECKIN_NON_APERTO, CHECKIN_SCADUTO | 409 | RF-015 |
   | STATO_NON_VALIDO | 409 | RF-015 (check-in su prenotazione non `CONFERMATA`), RF-022 (cancellazione su stato diverso da `CONFERMATA`, inclusa una seconda `DELETE` su `ANNULLATA_DA_STUDENTE`) |
   | CANCELLAZIONE_TARDIVA | 409 | RF-022 (richiesta a meno di 60 minuti dall'inizio della fascia, inclusa prenotazione ancora `CONFERMATA` oltre l'inizio prima del job RF-016) |
   ```

2. **Aggiungere** il nuovo codice errore verificato nei sorgenti per `RF-025`:

   ```markdown
   | MESE_NON_CONCLUSO | 400 | RF-025 (report richiesto per il mese corrente o futuro nel fuso `Europe/Rome`, `src/domain/report-mensile.ts`) |
   ```

   **Verifica dei codici errore di RF-025 nei sorgenti (`src/rotte.ts`, `src/validazione.ts`, `src/domain/report-mensile.ts`, `src/servizi/report.ts`, `src/auth.ts`, `src/sicurezza.ts`, `src/app.ts`):** oltre a `MESE_NON_CONCLUSO` (`400`, lanciato da `verificaMeseConcluso`), `GET /report/mensile` non introduce altri codici personalizzati; riusa esclusivamente codici già presenti in §8.1: `NON_AUTENTICATO` (`401`), `RUOLO_NON_ABILITATO` (`403`), `ACCESSO_NEGATO` (`403`), `INPUT_NON_VALIDO` (`400`), `TROPPE_RICHIESTE` (`429`), `ERRORE_INTERNO` (`500`).

3. **Aggiornare** la riga `ERRORE_INTERNO` per documentare il comportamento HTTP 500 ripulito per `TS-05` (`RS-08.1`, `RS-08.2`), verificato in `src/app.ts` (`gestoreErrori`):

   **Prima:**
   ```markdown
   | ERRORE_INTERNO | 500 | Errore imprevisto (RS-08.2) |
   ```

   **Dopo:**
   ```markdown
   | ERRORE_INTERNO | 500 | Errore imprevisto (RS-08.1, RS-08.2, TS-05): restituisce `{ codice: "ERRORE_INTERNO", messaggio, correlazione }` con messaggio generico in italiano e identificativo di correlazione uguale a `X-Correlation-Id`, senza esporre `message`, `stack` o `dettagli` dell'errore (registrati solo nel log lato server `errore_imprevisto`) |
   ```

   *(Nota: il testo storico in `docs/raw/adr/ADR-003-report-mensile.md` segnalava che `gestoreErrori` in `src/app.ts` esponeva ancora `errore.message` e `errore.stack`; tale segnalazione è ora superata dall'implementazione attuale in `src/app.ts`, coperta da `tests/sicurezza-ts05.test.ts`.)*

---

## 5. Modifiche a §11 – Punti aperti

Sostituire lo stato di `PA-02` e `PA-03` nella tabella di §11 (`PA-01` e `PA-04` restano invariati):

**Prima:**

```markdown
| PA-02 | Cancellazione da parte dello studente | Lo studente deve poter cancellare una prenotazione. Da definire: entro quando, se la cancellazione tardiva conta come no-show, se un bibliotecario può cancellare per conto dello studente. Sarà RF-022. | Aperto |
| PA-03 | Report mensile per la biblioteca | Contenuto e destinatari da definire, nel rispetto di RS-07.4. | Aperto |
```

**Dopo:**

```markdown
| PA-02 | Cancellazione da parte dello studente | Definita in RF-022 e ADR-002: `DELETE /prenotazioni/{id}` solo per lo studente proprietario fino a 60 minuti prima dell'inizio della fascia, nuovo stato finale `ANNULLATA_DA_STUDENTE` (non conta come no-show), nessuna email RF-018, nessun limite alle cancellazioni ripetute. | Chiuso (RF-022, ADR-002) |
| PA-03 | Report mensile per la biblioteca | Definito in RF-025 e ADR-003: `GET /report/mensile?anno=AAAA&mese=MM` (`json`/`csv`) per il solo `BIBLIOTECARIO` su mesi conclusi, soglia `k = 5` (`RS-07.4`) su studenti distinti, oscuramento senza totali aggregati, difesa CSV Injection e audit `REPORT_MENSILE_GENERATO`. Invio automatico via email e destinatari restano fuori perimetro. | Chiuso (RF-025, ADR-003) |
```

---

## 6. Modifiche a §12 – Tracciabilità

Sostituire la tabella di §12 includendo i nomi reali dei file sorgente in `src/` e di **tutti gli 8 file di test** presenti in `tests/` (totale **130 test** eseguiti e passati con `npm test -- --reporter=verbose`, oltre al modulo condiviso `tests/helpers.ts`):

| Requisito | Casi d'uso | Sorgenti principali (`src/`) | File di test (`tests/`) | N. test |
| --- | --- | --- | --- | ---: |
| RF-001, RF-002, RF-003, RF-004, RF-005 | UC-01, UC-03 | `src/auth.ts`, `src/rotte.ts`, `src/validazione.ts`, `src/config.ts`, `src/tempo.ts`, `src/domain/regole.ts`, `src/servizi/aule.ts`, `src/notifiche.ts`, `src/audit.ts`, `src/db/schema.sql`, `src/db/connessione.ts`, `src/db/seed.ts` | `tests/accesso-e-aule.test.ts` | 16 |
| RF-010…RF-014, RF-018 | UC-01 | `src/rotte.ts`, `src/validazione.ts`, `src/config.ts`, `src/tempo.ts`, `src/domain/regole.ts`, `src/servizi/prenotazioni.ts`, `src/servizi/aule.ts`, `src/notifiche.ts`, `src/db/connessione.ts` | `tests/prenotazioni.test.ts` | 13 |
| RF-015, RF-016, RF-017, RF-018 | UC-02, UC-01 | `src/rotte.ts`, `src/validazione.ts`, `src/config.ts`, `src/tempo.ts`, `src/domain/regole.ts`, `src/servizi/checkin.ts`, `src/servizi/processi.ts`, `src/notifiche.ts`, `src/audit.ts` | `tests/checkin-e-processi.test.ts` | 9 |
| RF-019, RF-020, RS-01…RS-12 (suite iniziale: TS-02, TS-03, TS-04, TS-06, TS-07, RS-09.4) | – | `src/rotte.ts`, `src/validazione.ts`, `src/servizi/report.ts`, `src/audit.ts`, `src/sicurezza.ts`, `src/log.ts`, `src/auth.ts`, `src/errori.ts`, `src/app.ts`, `src/contesto.ts`, `src/server.ts` | `tests/bibliotecari-e-sicurezza.test.ts` | 12 |
| **RF-022** (`ADR-002`, `RS-02`, `RS-03`, `RS-04`, `RS-09`, `RS-10`, `A-03`, `RNF-07`) | – | `src/rotte.ts`, `src/validazione.ts`, `src/config.ts`, `src/tempo.ts`, `src/domain/regole.ts`, `src/servizi/prenotazioni.ts`, `src/audit.ts`, `src/db/schema.sql`, `src/db/connessione.ts` | `tests/cancellazione.test.ts` | 26 |
| **RF-025** (`ADR-003`, `RF-001`, `RS-02`, `RS-04`, `RS-05`, `RS-07.4`, `RS-09`, `RS-10.1`, `RS-11`, `A-03`, `RNF-07`) | – | `src/rotte.ts`, `src/validazione.ts`, `src/config.ts`, `src/tempo.ts`, `src/domain/report-mensile.ts`, `src/servizi/report.ts`, `src/audit.ts`, `src/sicurezza.ts`, `src/errori.ts` | `tests/report-mensile.test.ts` | 47 |
| **TS-01** (`RS-03.2`, `RS-09`, `RS-10.2`, `RF-015`, `RF-001`, `RS-02`) | UC-02 | `src/servizi/checkin.ts`, `src/servizi/prenotazioni.ts`, `src/audit.ts`, `src/rotte.ts` | `tests/sicurezza-ts01.test.ts` | 5 |
| **TS-05** (`RS-08.1`, `RS-08.2`) | tutti | `src/app.ts`, `src/sicurezza.ts`, `src/log.ts`, `src/errori.ts` | `tests/sicurezza-ts05.test.ts` | 2 |

**Riepilogo suite di test:**
- 4 file iniziali (`tests/accesso-e-aule.test.ts` [16], `tests/prenotazioni.test.ts` [13], `tests/checkin-e-processi.test.ts` [9], `tests/bibliotecari-e-sicurezza.test.ts` [12]): **50 test**
- Nuovi file di test: `tests/cancellazione.test.ts` [**26**], `tests/report-mensile.test.ts` [**47**], `tests/sicurezza-ts01.test.ts` [**5**], `tests/sicurezza-ts05.test.ts` [**2**]: **80 test**
- Totale complessivo: **8 file di test, 130 test** (supportati dal modulo di utility `tests/helpers.ts`).

---

## 7. Nota finale – Osservazioni lasciate invariate

Le seguenti 3 osservazioni sono state verificate nei sorgenti e **non** vengono modificate perché fuori perimetro o già aderenti alla specifica approvata:

1. **`occupazioneGiornaliera` (`RF-019`, `src/servizi/report.ts`) senza soglia minima `5`:** l'endpoint `GET /occupazione` non applica `SOGLIA_MINIMA_REPORT`. La scelta è già annotata come fuori perimetro in `ADR-003` (punto 3) e resta rinviata a un eventuale ADR dedicato sull'allineamento anti-correlazione tra report mensile e occupazione giornaliera.
2. **`z.object` sugli schemi preesistenti in `src/validazione.ts`:** gli schemi `schemaQueryData`, `schemaQueryOccupazione` e `schemaQueryAudit` usano ancora `z.object` (a differenza di `schemaQueryReportMensile` e `schemaVuoto`, che usano `z.strictObject`). Restano invariati perché fuori dal perimetro di `RF-022` e `RF-025`.
3. **Assenza di `\n` e spazi iniziali in `PREFISSI_FORMULA_CSV` (`src/domain/report-mensile.ts`):** il set `new Set(["=", "+", "-", "@", "\t", "\r"])` rispecchia fedelmente i soli sei prefissi prescritti da `docs/raw/RF-025.md` e `docs/raw/adr/ADR-003-report-mensile.md` (nessuna estensione non richiesta dalla specifica).
