-- Copia di riferimento dello schema del database alla versione 1.0 dell'analisi.
-- Lo schema in uso dall'applicazione è in src/db/schema.sql.

-- UniBook – schema del database (SQLite)
-- Allineato al modello di dominio, §5 di docs/raw/analisi-funzionale-v1.md.
-- Date "YYYY-MM-DD" e orari "HH:MM" in ora di Roma; istanti tecnici in ISO 8601 UTC.

PRAGMA foreign_keys = ON;

-- Utenti: profili creati dagli attributi ricevuti dall'SSO (RF-001, RS-07.1).
-- La colonna username esiste solo per l'accesso dimostrativo che sostituisce l'SSO.
CREATE TABLE IF NOT EXISTS utenti (
  id                INTEGER PRIMARY KEY,
  sso_subject       TEXT NOT NULL UNIQUE,
  username          TEXT NOT NULL UNIQUE,
  ruolo             TEXT NOT NULL,
  matricola         TEXT,
  email             TEXT NOT NULL,
  nome_visualizzato TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS aule (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  nome      TEXT NOT NULL CHECK (length(nome) BETWEEN 1 AND 80),
  sede      TEXT NOT NULL CHECK (length(sede) BETWEEN 1 AND 80),
  capienza  INTEGER NOT NULL CHECK (capienza BETWEEN 1 AND 200),
  stato     TEXT NOT NULL DEFAULT 'ATTIVA' CHECK (stato IN ('ATTIVA', 'CHIUSA')),
  UNIQUE (nome, sede)
);

-- Chiusure straordinarie (RF-005). dal/al: "YYYY-MM-DDTHH:MM", intervallo [dal, al).
CREATE TABLE IF NOT EXISTS chiusure (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  aula_id    INTEGER NOT NULL REFERENCES aule(id),
  dal        TEXT NOT NULL,
  al         TEXT NOT NULL,
  motivo     TEXT NOT NULL CHECK (length(motivo) BETWEEN 1 AND 200),
  creata_da  INTEGER NOT NULL REFERENCES utenti(id),
  creata_il  TEXT NOT NULL
);

-- Prenotazioni (RF-010…RF-016). id UUID: identificativi non enumerabili (RS-03.4).
CREATE TABLE IF NOT EXISTS prenotazioni (
  id                   TEXT PRIMARY KEY,
  studente_id          INTEGER NOT NULL REFERENCES utenti(id),
  aula_id              INTEGER NOT NULL REFERENCES aule(id),
  data                 TEXT NOT NULL,
  fascia               TEXT NOT NULL,
  stato                TEXT NOT NULL CHECK (stato IN
                         ('CONFERMATA', 'PRESENTE', 'NO_SHOW', 'ANNULLATA_DA_SISTEMA', 'CONCLUSA')),
  promemoria_inviato   INTEGER NOT NULL DEFAULT 0,
  creata_il            TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_prenotazioni_aula ON prenotazioni (aula_id, data, fascia);
CREATE INDEX IF NOT EXISTS idx_prenotazioni_studente ON prenotazioni (studente_id, data);

-- Codici di check-in giornalieri per aula (A-02, RF-015). Dato riservato: mai nei log.
CREATE TABLE IF NOT EXISTS codici_checkin (
  aula_id  INTEGER NOT NULL REFERENCES aule(id),
  data     TEXT NOT NULL,
  codice   TEXT NOT NULL,
  PRIMARY KEY (aula_id, data)
);

-- Tentativi di check-in con codice errato (RF-015, RS-10.2).
CREATE TABLE IF NOT EXISTS tentativi_checkin_errati (
  prenotazione_id  TEXT NOT NULL REFERENCES prenotazioni(id),
  quando           TEXT NOT NULL
);

-- Audit di sicurezza (RS-09). utente_hash: identificativo pseudonimizzato.
CREATE TABLE IF NOT EXISTS audit (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  quando       TEXT NOT NULL,
  tipo         TEXT NOT NULL,
  utente_hash  TEXT,
  esito        TEXT NOT NULL,
  correlazione TEXT,
  dettaglio    TEXT
);

-- RS-09.4: i log di audit non sono modificabili dall'applicazione.
CREATE TRIGGER IF NOT EXISTS audit_nessuna_modifica BEFORE UPDATE ON audit
BEGIN SELECT RAISE(ABORT, 'audit non modificabile'); END;
CREATE TRIGGER IF NOT EXISTS audit_nessuna_cancellazione BEFORE DELETE ON audit
BEGIN SELECT RAISE(ABORT, 'audit non modificabile'); END;
