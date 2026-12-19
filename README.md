# UniBook

Prenotazione delle aule studio di ateneo. Progetto didattico del seminario
"L'IA per lo sviluppo software", corso di Intelligenza Artificiale, Università di Foggia.

Il sistema implementa la **versione 1.0** dell'analisi funzionale (`docs/raw/analisi-funzionale-v1.md`).
Le modifiche della versione 2.0 (fasce da 1h30, penalità RF-021) **non** sono ancora implementate:
sono il lavoro del laboratorio.

## Requisiti

- Node.js **22.13 o successivo** (consigliato l'ultimo Node 22 LTS o Node 24)
- Git
- Un terminale: su Windows usate **Git Bash**, installato insieme a Git

Il database è SQLite, tramite il modulo integrato di Node: non serve installare nulla.

## Avvio

```bash
npm install
npm test          # tutti i test devono passare
npm run dev       # API su http://localhost:3000
```

All'avvio vengono creati utenti e aule **di prova, con dati inventati**.

## Accesso dimostrativo

In produzione l'accesso avviene con l'SSO di ateneo (RS-01). Qui l'SSO è sostituito da
un'intestazione HTTP che sceglie un utente di prova:

```
X-Utente-Demo: studente1
```

| Utente | Ruolo |
| --- | --- |
| studente1, studente2, studente3 | STUDENTE |
| bibliotecario | BIBLIOTECARIO |
| admin | ADMIN |
| ospite | nessun ruolo abilitato (per provare RF-001) |

Non è un meccanismo sicuro: esiste solo per il corso.

## Esempi

```bash
# Aule disponibili
curl -s localhost:3000/aule -H "X-Utente-Demo: studente1"

# Posti liberi per una data (sostituite la data con un giorno da lunedì a sabato)
curl -s "localhost:3000/aule/2/disponibilita?data=2026-12-14" -H "X-Utente-Demo: studente1"

# Prenotare
curl -s -X POST localhost:3000/prenotazioni \
  -H "X-Utente-Demo: studente1" -H "Content-Type: application/json" \
  -d '{"aulaId": 2, "data": "2026-12-14", "fascia": "10:00"}'

# Le mie prenotazioni
curl -s localhost:3000/prenotazioni/mie -H "X-Utente-Demo: studente1"

# Codice di check-in del giorno (bibliotecario), poi check-in (studente)
curl -s "localhost:3000/aule/2/codice-checkin?data=2026-12-14" -H "X-Utente-Demo: bibliotecario"
curl -s -X POST localhost:3000/prenotazioni/<id>/checkin \
  -H "X-Utente-Demo: studente1" -H "Content-Type: application/json" \
  -d '{"codice": "<codice>"}'
```

L'elenco completo degli endpoint e dei codici di errore è nel §8 dell'analisi funzionale.

## Struttura

```
src/
  config.ts        costanti di dominio, ognuna con il requisito di origine
  domain/          regole pure (nessun accesso al database)
  servizi/         casi d'uso e accesso ai dati
  rotte.ts         endpoint e ruoli ammessi
  auth.ts          accesso dimostrativo e controllo dei ruoli
  sicurezza.ts     intestazioni, correlazione, limiti di richieste
  validazione.ts   schemi di validazione degli input
  db/              schema SQL e dati di prova
tests/             un file per area; ogni test cita il requisito (RF-xxx, TS-xx)
docs/raw/          fonti approvate: analisi, verbali, regolamento, ADR (non si modificano)
docs/proposte/     bozze scritte dagli agenti, in attesa di approvazione
wiki/              la wiki mantenuta dall'agente (vuota all'inizio)
.gemini/commands/  comandi /wiki:ingest, /wiki:lint, /wiki:ask per Gemini CLI
.claude/           skill, subagent e permessi per Claude Code
```

## Lavorare con un agente

- Gemini CLI legge `GEMINI.md`; Claude Code legge `CLAUDE.md`, che importa lo stesso file.
- Gli agenti non devono leggere `.env` (vedi `.geminiignore` e `.claude/settings.json`).
- Le bozze degli agenti vanno in `docs/proposte/`; le sposta in `docs/raw/` solo una persona, dopo averle rilette.

## Se avete scaricato lo zip invece di clonare

```bash
git init && git add -A && git commit -m "Progetto di partenza"
```

Nel laboratorio userete spesso `git diff` e `git status`: serve un repository.
