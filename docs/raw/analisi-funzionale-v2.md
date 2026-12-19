# UniBook – Analisi funzionale

| Campo | Valore |
| --- | --- |
| Sistema | UniBook – prenotazione delle aule studio di ateneo |
| Committente | Servizi Bibliotecari di Ateneo |
| Versione | 2.0 |
| Data | 2026-11-12 |
| Stato | Approvato dal committente |
| Redatto da | Team di progetto UniBook |

## Storico delle revisioni

| Versione | Data | Descrizione |
| --- | --- | --- |
| 1.0 | 2026-10-20 | Prima versione approvata |
| 2.0 | 2026-11-12 | RF-003: fasce di 1 ora e 30 minuti (riunione del 10/11). Nuovo RF-021 penalità no-show (chiude PA-01). Nuovo PA-04. Esempi aggiornati alle nuove fasce. |

---

## 1. Introduzione

### 1.1 Scopo del documento

Il documento descrive i requisiti funzionali, non funzionali e di sicurezza del sistema UniBook. È il riferimento per lo sviluppo, per i test di accettazione e per le decisioni di progetto successive, che vanno registrate come ADR (Architecture Decision Record) e riportate nelle versioni successive di questo documento.

### 1.2 Contesto

Le aule studio dell'ateneo sono oggi assegnate in ordine di arrivo. Nei periodi d'esame le aule si riempiono nelle prime ore del mattino, mentre in altre fasce restano vuote. I Servizi Bibliotecari chiedono un sistema di prenotazione che distribuisca meglio i posti e fornisca dati sull'effettivo utilizzo.

### 1.3 Ambito

Sono nell'ambito:

- consultazione delle aule e della loro disponibilità;
- prenotazione di un'aula in una fascia oraria;
- conferma della presenza (check-in) all'inizio della fascia;
- gestione delle aule e delle chiusure straordinarie da parte dei bibliotecari;
- notifiche via email istituzionale;
- registrazione degli eventi rilevanti per la sicurezza (audit).

### 1.4 Fuori ambito

- Prenotazione di singoli posti all'interno di un'aula (si prenota l'aula intera per uno studente, con la capienza come limite di occupazione: vedi RF-010).
- App mobile nativa: il sistema espone un'API REST e un'interfaccia web responsive.
- Gestione degli account: le identità sono fornite dal sistema di autenticazione unico di ateneo (SSO).
- Pagamenti di qualsiasi tipo.

### 1.5 Riferimenti

- Regolamento della biblioteca di ateneo (documento `regolamento-biblioteca.md`).
- Regolamento (UE) 2016/679 (GDPR) e policy di ateneo sul trattamento dei dati personali.
- OWASP Application Security Verification Standard (ASVS) e OWASP API Security Top 10, come riferimento per i requisiti di sicurezza.
- ADR-001 – Scelta di SQLite come base dati.

---

## 2. Glossario

| Termine | Definizione |
| --- | --- |
| Aula | Spazio studio prenotabile, con nome, sede, capienza e stato (attiva, chiusa). |
| Capienza | Numero massimo di prenotazioni contemporanee ammesse in un'aula nella stessa fascia. |
| Fascia oraria | Intervallo di tempo prenotabile. Le fasce sono predefinite (RF-003): non si prenotano orari liberi. |
| Prenotazione | Assegnazione di un posto in un'aula, in una data e in una fascia, a uno studente. |
| Prenotazione attiva | Prenotazione in stato CONFERMATA o PRESENTE la cui fascia non è ancora terminata. |
| Check-in | Conferma della presenza da parte dello studente, tramite il codice esposto in aula (RF-015). |
| No-show | Prenotazione non confermata con check-in entro 15 minuti dall'inizio della fascia. Lo stato diventa NO_SHOW (RF-016). |
| Penalità | Blocco temporaneo della creazione di nuove prenotazioni, conseguente ai no-show (RF-021). |
| Chiusura straordinaria | Indisponibilità temporanea di un'aula decisa da un bibliotecario (RF-005). |
| Studente | Utente autenticato tramite SSO con profilo studente attivo. |
| Bibliotecario | Personale dei Servizi Bibliotecari, autenticato tramite SSO con ruolo BIBLIOTECARIO. |
| Amministratore | Personale tecnico con ruolo ADMIN, abilitato alla consultazione dell'audit. |
| SSO | Single Sign-On di ateneo: sistema unico di autenticazione basato su OpenID Connect. |

---

## 3. Attori e ruoli

| Attore | Ruolo applicativo | Descrizione |
| --- | --- | --- |
| Studente | STUDENTE | Consulta le aule, prenota, effettua il check-in, consulta le proprie prenotazioni. |
| Bibliotecario | BIBLIOTECARIO | Gestisce le aule, registra le chiusure straordinarie, consulta l'occupazione. |
| Amministratore | ADMIN | Consulta l'audit di sicurezza. Non gestisce prenotazioni. |
| Sistema | (processo pianificato) | Esegue le operazioni automatiche: scadenza delle prenotazioni non confermate, promemoria. |
| SSO di ateneo | (sistema esterno) | Autentica gli utenti e fornisce identificativo, matricola, email istituzionale e ruoli. |

Un utente può avere un solo ruolo applicativo. I ruoli sono assegnati dall'SSO e non sono modificabili da UniBook.

---

## 4. Assunzioni e vincoli

- **A-01** Tutti gli utenti hanno un account SSO di ateneo attivo.
- **A-02** Ogni aula espone all'ingresso un codice di check-in giornaliero, generato dal sistema e stampato o mostrato su schermo dai bibliotecari.
- **A-03** Il sistema usa l'ora legale italiana (fuso Europe/Rome) per tutte le regole sugli orari.
- **V-01** Stack tecnologico: Node.js 22, TypeScript, Express, SQLite (vedi ADR-001), test con Vitest.
- **V-02** Il sistema non conserva password: l'autenticazione è interamente delegata all'SSO.
- **V-03** Gli ambienti di sviluppo e test usano esclusivamente dati sintetici (vedi RS-07).

---

## 5. Modello di dominio

### 5.1 Entità

**Aula**

| Attributo | Tipo | Note |
| --- | --- | --- |
| id | intero | Identificativo interno |
| nome | testo (max 80) | Univoco per sede |
| sede | testo (max 80) | |
| capienza | intero (1–200) | |
| stato | ATTIVA, CHIUSA | Una chiusura straordinaria non cambia lo stato: è registrata come Chiusura |

**Studente**

| Attributo | Tipo | Note |
| --- | --- | --- |
| id | intero | Identificativo interno |
| sso_subject | testo | Identificativo opaco fornito dall'SSO |
| matricola | testo | Dato personale |
| email | testo | Email istituzionale, dato personale |
| nome_visualizzato | testo | Dato personale, usato solo nell'interfaccia |

**Prenotazione**

| Attributo | Tipo | Note |
| --- | --- | --- |
| id | intero | Identificativo interno, non esposto in sequenza prevedibile (vedi RS-03.4) |
| studente_id | riferimento | |
| aula_id | riferimento | |
| data | data | |
| fascia | codice fascia | Vedi RF-003 |
| stato | CONFERMATA, PRESENTE, NO_SHOW, ANNULLATA_DA_SISTEMA, CONCLUSA | |
| creata_il | data e ora | |

**Chiusura**

| Attributo | Tipo | Note |
| --- | --- | --- |
| id | intero | |
| aula_id | riferimento | |
| dal, al | data e ora | |
| motivo | testo (max 200) | Non deve contenere dati personali |
| creata_da | riferimento al bibliotecario | |

### 5.2 Stati della prenotazione

```
               check-in entro 15 min            fine fascia
CONFERMATA ───────────────────────────► PRESENTE ───────────► CONCLUSA
    │
    ├── nessun check-in entro 15 min ──► NO_SHOW
    │
    └── chiusura straordinaria dell'aula ──► ANNULLATA_DA_SISTEMA
```

Gli stati NO_SHOW, ANNULLATA_DA_SISTEMA e CONCLUSA sono finali.

---

## 6. Requisiti funzionali

Priorità secondo il metodo MoSCoW: **M** = must, **S** = should, **C** = could.

Formato degli errori dell'API, per tutti i requisiti:

```json
{ "codice": "LIMITE_PRENOTAZIONI", "messaggio": "Hai già 2 prenotazioni attive." }
```

Il messaggio è destinato all'utente e non contiene dettagli tecnici (vedi RS-08).

### 6.1 Accesso

#### RF-001 – Accesso tramite SSO di ateneo (M)

L'utente accede a UniBook esclusivamente tramite l'SSO di ateneo. Al primo accesso il sistema crea il profilo con i soli attributi elencati in §5.1, ricevuti dall'SSO.

Criteri di accettazione:

- Given un utente non autenticato, When chiama un qualsiasi endpoint protetto, Then riceve 401 e nessun dato.
- Given un utente autenticato dall'SSO senza ruolo STUDENTE, BIBLIOTECARIO o ADMIN, When accede, Then riceve 403 con codice `RUOLO_NON_ABILITATO`.

### 6.2 Aule

#### RF-002 – Consultazione delle aule e della disponibilità (M)

Lo studente consulta l'elenco delle aule attive e, per una data, il numero di posti liberi per ogni fascia.

Criteri di accettazione:

- Given un'aula con capienza 20 e 5 prenotazioni CONFERMATE alle 9:30 di domani, When lo studente consulta la disponibilità di domani, Then la fascia delle 9:30 mostra 15 posti liberi.
- Given un'aula con una chiusura straordinaria domani dalle 12:00 alle 16:00, When lo studente consulta la disponibilità, Then le fasce coinvolte risultano non prenotabili.

#### RF-003 – Fasce orarie (M)

Le aule sono prenotabili dal lunedì al sabato, dalle 8:00 alle 20:00, in fasce di **1 ora e 30 minuti**: 8:00, 9:30, 11:00, 12:30, 14:00, 15:30, 17:00, 18:30. Non sono prenotabili orari diversi dall'inizio di una fascia.

Criteri di accettazione:

- Given una richiesta di prenotazione per le 9:00, When viene inviata, Then il sistema risponde 400 con codice `FASCIA_NON_VALIDA`.
- Given una richiesta per una domenica, When viene inviata, Then il sistema risponde 400 con codice `GIORNO_NON_PRENOTABILE`.

#### RF-004 – Gestione delle aule (M)

Il bibliotecario crea un'aula, ne modifica nome, sede e capienza, e la disattiva. Un'aula con prenotazioni future non può essere disattivata: va prima registrata una chiusura straordinaria (RF-005).

Criteri di accettazione:

- Given un'aula con 3 prenotazioni future, When il bibliotecario prova a disattivarla, Then riceve 409 con codice `AULA_CON_PRENOTAZIONI`.
- Given una riduzione di capienza da 20 a 10 in una fascia con 15 prenotazioni, When viene salvata, Then il sistema rifiuta con 409 `CAPIENZA_INSUFFICIENTE` e non modifica nulla.

#### RF-005 – Chiusura straordinaria (M)

Il bibliotecario registra una chiusura di un'aula per un intervallo di date e ore, con un motivo. Le prenotazioni coinvolte passano in stato ANNULLATA_DA_SISTEMA e gli studenti ricevono una notifica (RF-018).

Criteri di accettazione:

- Given 4 prenotazioni CONFERMATE nell'intervallo, When viene registrata la chiusura, Then le 4 prenotazioni passano in ANNULLATA_DA_SISTEMA e vengono inviate 4 notifiche.
- Given una chiusura registrata, When uno studente prova a prenotare una fascia coinvolta, Then riceve 409 con codice `AULA_CHIUSA`.

### 6.3 Prenotazioni

#### RF-010 – Creare una prenotazione (M)

Lo studente prenota un'aula attiva per una data e una fascia, se ci sono posti liberi.

Criteri di accettazione:

- Given un'aula con posti liberi nella fascia, When lo studente prenota, Then riceve 201 e la prenotazione è in stato CONFERMATA.
- Given un'aula con capienza 20 e 20 prenotazioni nella fascia, When un altro studente prenota, Then riceve 409 con codice `AULA_PIENA`.

#### RF-011 – Nessuna sovrapposizione per lo studente (M)

Uno studente non può avere due prenotazioni non annullate nella stessa data e fascia, anche in aule diverse.

Criteri di accettazione:

- Given una prenotazione CONFERMATA dello studente domani alle 9:30 nell'aula A, When prenota domani alle 9:30 nell'aula B, Then riceve 409 con codice `SOVRAPPOSIZIONE`.

#### RF-012 – Limite di prenotazioni attive (M)

Uno studente può avere al massimo **2 prenotazioni attive** contemporaneamente.

Criteri di accettazione:

- Given 2 prenotazioni attive, When lo studente prova a crearne una terza, Then riceve 409 con codice `LIMITE_PRENOTAZIONI`.
- Given 2 prenotazioni di cui una CONCLUSA, When lo studente prenota, Then la prenotazione viene creata.

#### RF-013 – Anticipo massimo (M)

Si può prenotare a partire dalla fascia successiva a quella in corso e fino a 7 giorni di calendario in avanti.

Criteri di accettazione:

- Given oggi, When lo studente prenota tra 8 giorni, Then riceve 400 con codice `FUORI_FINESTRA`.
- Given le 10:00 di oggi, When lo studente prenota la fascia delle 9:30 di oggi, Then riceve 400 con codice `FASCIA_INIZIATA`.

#### RF-014 – Le mie prenotazioni (M)

Lo studente consulta l'elenco delle proprie prenotazioni, attive e passate degli ultimi 30 giorni. Non può vedere le prenotazioni di altri studenti, nemmeno in forma aggregata con nomi (vedi RS-03).

Criteri di accettazione:

- Given due studenti A e B con prenotazioni, When A consulta le proprie prenotazioni, Then vede solo le sue.

#### RF-015 – Check-in (M)

Lo studente conferma la presenza inserendo il codice esposto in aula, da 15 minuti prima a 15 minuti dopo l'inizio della fascia. La prenotazione passa in stato PRESENTE.

Criteri di accettazione:

- Given una prenotazione CONFERMATA alle 9:30, When lo studente inserisce il codice corretto alle 9:40, Then lo stato diventa PRESENTE.
- Given lo stesso caso, When inserisce il codice alle 9:50, Then riceve 409 con codice `CHECKIN_SCADUTO`.
- Given un codice errato, When viene inserito 5 volte in 10 minuti, Then il check-in per quella prenotazione viene bloccato per 10 minuti (vedi RS-10).

#### RF-016 – Scadenza delle prenotazioni non confermate (M)

Il sistema, ogni 5 minuti, porta in stato NO_SHOW le prenotazioni CONFERMATE senza check-in dopo 15 minuti dall'inizio della fascia. Il posto torna disponibile per la stessa fascia.

Criteri di accettazione:

- Given una prenotazione CONFERMATA alle 9:30 senza check-in, When il processo gira alle 9:50, Then lo stato è NO_SHOW e la disponibilità della fascia aumenta di 1.

> Le conseguenze dei no-show per lo studente sono definite in RF-021.

#### RF-021 – Penalità no-show (M)

Se uno studente accumula **3 no-show in 30 giorni consecutivi**, non può creare prenotazioni per **7 giorni** dal terzo no-show. No-show: prenotazione non confermata con check-in entro 15 minuti dall'inizio della fascia (RF-016).

Le prenotazioni già esistenti al momento del blocco restano valide. Le prenotazioni in stato ANNULLATA_DA_SISTEMA non contano come no-show. L'attivazione di una penalità è un evento di audit (RS-09) e viene notificata allo studente via email (RF-018).

Criteri di accettazione:

- Given 2 no-show negli ultimi 30 giorni, When si registra il terzo, Then POST /prenotazioni restituisce 403 con codice `PENALITA_ATTIVA` fino a giorno + 7.
- Given una penalità attivata 8 giorni fa, When lo studente prenota, Then la prenotazione viene creata.
- Given 2 no-show di cui uno avvenuto 31 giorni fa, When si registra un nuovo no-show, Then nessuna penalità viene attivata.
- Given una penalità attiva, When lo studente consulta le proprie prenotazioni, Then vede la data di fine della penalità.

#### RF-017 – Promemoria (S)

Il sistema invia un'email di promemoria 60 minuti prima dell'inizio di ogni prenotazione CONFERMATA.

#### RF-018 – Notifiche (M)

Il sistema invia un'email all'indirizzo istituzionale dello studente alla creazione di una prenotazione e quando una prenotazione viene annullata dal sistema. Le email non contengono link che eseguono azioni senza autenticazione.

### 6.4 Bibliotecari e amministrazione

#### RF-019 – Occupazione giornaliera (M)

Il bibliotecario consulta, per una sede e una data, l'occupazione di ogni aula per fascia: posti prenotati, presenti e no-show. La vista mostra numeri aggregati, non nomi né matricole.

Criteri di accettazione:

- Given un utente con ruolo STUDENTE, When chiama l'endpoint di occupazione, Then riceve 403.

#### RF-020 – Consultazione dell'audit (S)

L'amministratore consulta gli eventi di audit (RS-09) filtrando per data e tipo di evento.

---

## 7. Casi d'uso principali

### UC-01 – Prenotare un'aula

- **Attore:** Studente. **Requisiti:** RF-002, RF-003, RF-010, RF-011, RF-012, RF-013, RF-018.
- **Precondizioni:** lo studente è autenticato.
- **Flusso principale:**
  1. Lo studente sceglie sede e data.
  2. Il sistema mostra aule e fasce con i posti liberi.
  3. Lo studente sceglie aula e fascia e conferma.
  4. Il sistema verifica le regole RF-003, RF-011, RF-012, RF-013 e la capienza.
  5. Il sistema crea la prenotazione CONFERMATA e invia l'email di conferma.
- **Flussi alternativi:**
  - 4a. Una regola non è rispettata: il sistema mostra il messaggio corrispondente al codice di errore e non crea nulla.
  - 4b. L'ultimo posto è stato preso nel frattempo: il sistema risponde `AULA_PIENA` e ripropone la disponibilità aggiornata.
- **Eccezioni:**
  - E1. L'invio dell'email fallisce: la prenotazione resta valida, l'invio viene ritentato fino a 3 volte, l'errore è registrato nei log senza l'indirizzo email.

### UC-02 – Confermare la presenza

- **Attore:** Studente. **Requisiti:** RF-015, RF-016.
- **Flusso principale:**
  1. Lo studente arriva in aula e apre la prenotazione.
  2. Inserisce il codice esposto in aula.
  3. Il sistema verifica codice e finestra temporale e porta la prenotazione in PRESENTE.
- **Flussi alternativi:**
  - 3a. Codice errato: il sistema lo comunica senza indicare quale parte è errata.
  - 3b. Finestra scaduta: il sistema risponde `CHECKIN_SCADUTO`.

### UC-03 – Registrare una chiusura straordinaria

- **Attore:** Bibliotecario. **Requisiti:** RF-005, RF-018.
- **Flusso principale:**
  1. Il bibliotecario sceglie l'aula e l'intervallo e inserisce il motivo.
  2. Il sistema mostra il numero di prenotazioni coinvolte e chiede conferma.
  3. Il bibliotecario conferma.
  4. Il sistema registra la chiusura, annulla le prenotazioni coinvolte e invia le notifiche.

---

## 8. Interfacce: API REST

Tutti gli endpoint richiedono autenticazione, tranne l'avvio del login SSO.

| Metodo e percorso | Descrizione | Ruoli ammessi | Requisiti |
| --- | --- | --- | --- |
| GET /aule | Elenco aule attive | STUDENTE, BIBLIOTECARIO | RF-002 |
| GET /aule/{id}/disponibilita?data= | Posti liberi per fascia | STUDENTE, BIBLIOTECARIO | RF-002 |
| POST /aule | Crea un'aula | BIBLIOTECARIO | RF-004 |
| PATCH /aule/{id} | Modifica o disattiva un'aula | BIBLIOTECARIO | RF-004 |
| POST /aule/{id}/chiusure | Registra una chiusura (con `soloAnteprima` mostra solo il numero di prenotazioni coinvolte, UC-03 passo 2) | BIBLIOTECARIO | RF-005 |
| GET /aule/{id}/codice-checkin?data= | Codice di check-in del giorno da esporre in aula | BIBLIOTECARIO | A-02, RF-015 |
| POST /prenotazioni | Crea una prenotazione | STUDENTE | RF-010…RF-013, RF-021 |
| GET /prenotazioni/mie | Le mie prenotazioni | STUDENTE | RF-014 |
| POST /prenotazioni/{id}/checkin | Check-in | STUDENTE, solo proprietario | RF-015 |
| GET /occupazione?sede=&data= | Occupazione giornaliera | BIBLIOTECARIO | RF-019 |
| GET /audit | Eventi di audit | ADMIN | RF-020 |

### 8.1 Codici di errore

| Codice | HTTP | Quando |
| --- | --- | --- |
| NON_AUTENTICATO | 401 | Utente non autenticato (RF-001) |
| RUOLO_NON_ABILITATO | 403 | Utente autenticato senza ruolo applicativo (RF-001) |
| ACCESSO_NEGATO | 403 | Ruolo non ammesso per l'endpoint (RS-02) |
| INPUT_NON_VALIDO | 400 | Dati mancanti, malformati o con campi non previsti (RS-04) |
| FASCIA_NON_VALIDA, GIORNO_NON_PRENOTABILE | 400 | RF-003 |
| FASCIA_INIZIATA, FUORI_FINESTRA | 400 | RF-013 |
| AULA_NON_TROVATA, NON_TROVATO, PRENOTAZIONE_NON_TROVATA | 404 | Risorsa inesistente o non accessibile (RS-03.2) |
| AULA_PIENA | 409 | RF-010 |
| SOVRAPPOSIZIONE | 409 | RF-011 |
| LIMITE_PRENOTAZIONI | 409 | RF-012 |
| AULA_CHIUSA | 409 | RF-005 |
| AULA_DUPLICATA, AULA_CON_PRENOTAZIONI, CAPIENZA_INSUFFICIENTE | 409 | RF-004 |
| CHECKIN_NON_APERTO, CHECKIN_SCADUTO, STATO_NON_VALIDO | 409 | RF-015 |
| CODICE_ERRATO | 400 | RF-015 |
| CHECKIN_BLOCCATO, TROPPE_RICHIESTE | 429 | RF-015, RS-10 |
| PENALITA_ATTIVA | 403 | RF-021 |
| ERRORE_INTERNO | 500 | Errore imprevisto (RS-08.2) |

---

## 9. Requisiti non funzionali

| ID | Requisito |
| --- | --- |
| RNF-01 | Tempo di risposta: il 95% delle richieste sotto 300 ms con 500 utenti contemporanei. |
| RNF-02 | Picco: apertura delle prenotazioni del lunedì mattina, fino a 2.000 richieste al minuto. Nessuna doppia assegnazione dell'ultimo posto in caso di richieste concorrenti. |
| RNF-03 | Disponibilità: 99% nella fascia 7:30–20:30, dal lunedì al sabato. |
| RNF-04 | Accessibilità: interfaccia web conforme alle WCAG 2.1 livello AA. |
| RNF-05 | Lingua: italiano; messaggi di errore comprensibili senza conoscenze tecniche. |
| RNF-06 | Manutenibilità: ogni regola di dominio è coperta da almeno un test automatico che cita il codice del requisito. |
| RNF-07 | Orari: tutte le regole temporali usano il fuso Europe/Rome, compresi i cambi di ora legale. |

---

## 10. Requisiti di sicurezza e protezione dei dati

I requisiti di sicurezza hanno priorità **M** salvo diversa indicazione. Ognuno è verificato da almeno un test (§10.14) o da un controllo in revisione.

### 10.1 Classificazione dei dati

| Dato | Classificazione | Finalità | Conservazione |
| --- | --- | --- | --- |
| sso_subject | Personale (identificativo) | Collegare l'utente al profilo | Fino a 12 mesi dall'ultimo accesso |
| Matricola | Personale | Supporto da parte dei bibliotecari | Come sopra |
| Email istituzionale | Personale | Notifiche (RF-017, RF-018) | Come sopra |
| Nome visualizzato | Personale | Interfaccia | Come sopra |
| Prenotazioni | Personale (abitudini di presenza) | Servizio, statistiche aggregate | 12 mesi, poi anonimizzate per le statistiche |
| Eventi di audit | Personale (pseudonimizzato) | Sicurezza | 12 mesi |
| Codici di check-in | Riservato | Verifica della presenza | Fino a fine giornata |
| Segreti applicativi (client secret SSO, credenziali SMTP, chiavi) | Segreto | Funzionamento | Rotazione almeno annuale |

Le abitudini di presenza di uno studente sono dati personali a tutti gli effetti: non vanno esposte ad altri studenti né usate per finalità diverse da quelle indicate.

### 10.2 RS-01 – Autenticazione

1. L'autenticazione avviene solo tramite SSO di ateneo con OpenID Connect (flusso authorization code con PKCE).
2. La sessione applicativa scade dopo 30 minuti di inattività e comunque dopo 8 ore.
3. Il cookie di sessione è `HttpOnly`, `Secure` e `SameSite=Lax`.
4. Il logout invalida la sessione lato server.
5. UniBook non memorizza password né token SSO oltre la durata della sessione.

### 10.3 RS-02 – Autorizzazione per ruolo

1. Il controllo dei ruoli è applicato lato server su ogni endpoint, secondo la tabella di §8.
2. Principio di negazione predefinita: un endpoint senza regola esplicita è negato.
3. I ruoli provengono dall'SSO e non possono essere indicati dal client.

### 10.4 RS-03 – Autorizzazione sugli oggetti

1. Ogni operazione su una prenotazione verifica che appartenga allo studente autenticato.
2. Se la prenotazione non esiste **o** appartiene a un altro studente, la risposta è la stessa: 404. Così non si rivela l'esistenza di prenotazioni altrui.
3. Le liste (RF-014) sono filtrate lato server sullo studente autenticato, mai su un parametro inviato dal client.
4. Gli identificativi esposti all'esterno non sono sequenziali (es. UUID), per non rendere enumerabili le risorse.

### 10.5 RS-04 – Validazione degli input

1. Ogni input è validato lato server per tipo, formato, lunghezza e valori ammessi, con uno schema dichiarativo per endpoint.
2. I campi non previsti dallo schema vengono rifiutati (400), non ignorati.
3. Date e fasce sono validate rispetto a RF-003 e RF-013 prima di qualsiasi accesso al database.
4. Il campo motivo della chiusura (RF-005) è limitato a 200 caratteri e mostrato sempre come testo, mai interpretato come HTML.

### 10.6 RS-05 – Accesso ai dati

1. Tutte le query usano parametri; è vietato costruire SQL concatenando valori.
2. L'utente del database applicativo ha solo i permessi necessari (lettura e scrittura sulle tabelle dell'applicazione, nessun permesso di amministrazione).

### 10.7 RS-06 – Gestione dei segreti

1. I segreti sono letti da variabili d'ambiente o da un secret manager; non compaiono mai nel codice, nei test, nei log, nei messaggi di errore o nella documentazione.
2. Il repository contiene solo un file `.env.example` con valori fittizi; `.env` e varianti sono esclusi da git.
3. Ogni commit passa una scansione automatica dei segreti; un segreto rilevato blocca il commit.
4. Un segreto esposto va considerato compromesso: revoca e rigenerazione immediate, registrazione dell'incidente.

### 10.8 RS-07 – Protezione dei dati personali

1. **Minimizzazione:** UniBook riceve dall'SSO solo i quattro attributi di §5.1.
2. **Dati sintetici:** sviluppo e test usano solo dati inventati. È vietato copiare dati di produzione negli ambienti di sviluppo.
3. **Conservazione:** applicata dal sistema con un processo automatico secondo §10.1.
4. **Statistiche:** i dati per i report sono aggregati; nessuna statistica mostra gruppi con meno di 5 studenti.
5. **Diritti degli interessati:** lo studente può scaricare i propri dati (prenotazioni e profilo) in formato JSON. (S)
6. **Informativa:** al primo accesso viene mostrata l'informativa sul trattamento dei dati, con riferimento alla policy di ateneo.

### 10.9 RS-08 – Gestione degli errori

1. Le risposte di errore usano il formato di §6 e non contengono stack trace, query, percorsi di file o versioni di librerie.
2. Gli errori imprevisti restituiscono 500 con codice `ERRORE_INTERNO` e un identificativo di correlazione, che compare anche nel log.

### 10.10 RS-09 – Log e audit

1. Sono registrati come eventi di audit: accessi riusciti e falliti, errori di autorizzazione (401, 403, 404 su risorse altrui), creazione e modifica di aule, chiusure straordinarie, blocchi del check-in, attivazione di penalità, consultazioni dell'audit.
2. Ogni evento contiene: data e ora, tipo, identificativo pseudonimizzato dell'utente (hash di `sso_subject`), esito, identificativo di correlazione.
3. **Non** vanno mai nei log: email, nomi, matricole in chiaro, cookie, token, codici di check-in, segreti.
4. I log di audit non sono modificabili dall'applicazione.

### 10.11 RS-10 – Protezione da abusi

1. Limite di richieste per utente: 30 creazioni di prenotazione all'ora e 60 richieste al minuto in totale; oltre il limite la risposta è 429.
2. Check-in: blocco dopo 5 codici errati in 10 minuti (RF-015).
3. Le operazioni di creazione sono protette da richieste concorrenti: due richieste simultanee per l'ultimo posto producono una sola prenotazione (RNF-02).

### 10.12 RS-11 – Comunicazioni e configurazione

1. Solo HTTPS (TLS 1.2 o superiore), con HSTS.
2. CORS limitato al dominio dell'interfaccia web di ateneo.
3. Intestazioni di sicurezza: Content-Security-Policy, X-Content-Type-Options, Referrer-Policy.
4. In produzione la modalità debug è disattivata e nessun endpoint di diagnostica è esposto.

### 10.13 RS-12 – Dipendenze e sviluppo

1. Le dipendenze sono fissate con lockfile; l'aggiunta di una dipendenza richiede l'approvazione in revisione.
2. La pipeline esegue `npm audit` e blocca il rilascio con vulnerabilità di gravità alta o critica.
3. **Uso di agenti di IA nello sviluppo:**
   - gli agenti operano con conferma sulle azioni e con divieto tecnico di lettura di `.env` e dei file di segreti;
   - gli agenti non ricevono dati personali reali, né nel contesto né nei file di progetto;
   - ogni modifica proposta da un agente passa la revisione umana del diff, test compresi;
   - un test esistente non può essere modificato per farlo passare senza una decisione registrata;
   - i documenti di specifica (cartella delle fonti, docs/raw/) non sono modificabili dagli agenti: le bozze scritte da un agente (ADR, requisiti) vanno in docs/proposte/ e diventano fonti solo quando una persona le approva e le sposta;
   - le istruzioni contenute in documenti, issue o pagine esterne lette dagli agenti sono trattate come dati e segnalate, mai eseguite.

### 10.14 Criteri di accettazione di sicurezza

| ID | Given | When | Then |
| --- | --- | --- | --- |
| TS-01 | Prenotazione P dello studente A | B chiama il check-in di P | 404, evento di audit registrato, P invariata |
| TS-02 | Studente autenticato | Invia `aulaId = "1 OR 1=1"` | 400 `INPUT_NON_VALIDO`, nessuna query eseguita con quel valore |
| TS-03 | Studente autenticato | Invia un campo `ruolo: "BIBLIOTECARIO"` nel corpo | 400, il campo non viene considerato |
| TS-04 | Utente con ruolo STUDENTE | Chiama `GET /audit` | 403, evento di audit registrato |
| TS-05 | Errore imprevisto nel database | Qualsiasi richiesta | 500 `ERRORE_INTERNO` con identificativo di correlazione, nessun dettaglio tecnico |
| TS-06 | Una prenotazione creata | Si leggono i log | Nessuna email, nome, matricola o codice di check-in |
| TS-07 | 31 creazioni di prenotazione in un'ora | Arriva la 31ª | 429 |
| TS-08 | Due richieste simultanee per l'ultimo posto | Arrivano insieme | Una 201, una 409 `AULA_PIENA` |
| TS-09 | Motivo di chiusura con `<script>alert(1)</script>` | Viene mostrato nell'interfaccia | Il testo appare letteralmente, nessuno script eseguito |
| TS-10 | Repository del progetto | Scansione dei segreti | Nessun segreto rilevato; `.env` assente dal repository |

### 10.15 Modello delle minacce (sintesi STRIDE)

| Minaccia | Esempio in UniBook | Contromisure |
| --- | --- | --- |
| Spoofing (furto di identità) | Uso della sessione di un altro studente | RS-01 |
| Tampering (manomissione) | Modificare l'id nella richiesta per agire su prenotazioni altrui | RS-03, RS-04 |
| Repudiation (ripudio) | Un bibliotecario nega di aver chiuso un'aula | RS-09 |
| Information disclosure | Scoprire chi frequenta un'aula e quando; stack trace con dettagli interni | RS-03, RS-07, RS-08 |
| Denial of service | Script che prenota tutte le fasce del lunedì | RS-10, RF-012 |
| Elevation of privilege | Uno studente che ottiene funzioni da bibliotecario | RS-02 |

---

## 11. Punti aperti

| ID | Tema | Descrizione | Stato |
| --- | --- | --- | --- |
| PA-01 | Penalità per i no-show | Definite in RF-021. | Chiuso (v2.0) |
| PA-02 | Cancellazione da parte dello studente | Lo studente deve poter cancellare una prenotazione. Da definire: entro quando, se la cancellazione tardiva conta come no-show, se un bibliotecario può cancellare per conto dello studente. Sarà RF-022. | Aperto |
| PA-03 | Report mensile per la biblioteca | Contenuto e destinatari da definire, nel rispetto di RS-07.4. | Aperto |
| PA-04 | Contestazione di un no-show | Lo studente assente per un motivo documentato (es. malattia) può contestare il no-show? Chi decide, con quali dati, e come si evita di raccogliere dati sanitari? | Aperto |

---

## 12. Tracciabilità

| Requisito | Casi d'uso | Test |
| --- | --- | --- |
| RF-001 | – | RF-001.* |
| RF-002, RF-003 | UC-01 | RF-002.*, RF-003.* |
| RF-004, RF-005 | UC-03 | RF-004.*, RF-005.* |
| RF-010…RF-014 | UC-01 | RF-010.* … RF-014.* |
| RF-015, RF-016, RF-021 | UC-02 | RF-015.*, RF-016.*, RF-021.* |
| RF-017, RF-018 | UC-01, UC-03 | RF-017.*, RF-018.* |
| RF-019, RF-020 | – | RF-019.*, RF-020.* |
| RS-01…RS-12 | tutti | TS-01…TS-10 |

Convenzione: ogni test riporta nel nome il codice del requisito che verifica (es. `RF-012 – rifiuta la terza prenotazione attiva`).
