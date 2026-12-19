// Connessione al database con il modulo SQLite integrato in Node (ADR-001).
// RS-05.1: tutte le query del progetto usano parametri (?), mai valori concatenati.

import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

export type Database = DatabaseSync;

export function apriDatabase(percorso: string): Database {
  const db = new DatabaseSync(percorso);
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(readFileSync(new URL("./schema.sql", import.meta.url), "utf8"));
  return db;
}

/** Esegue `operazione` in una transazione: tutto o niente (RNF-02, RS-10.3). */
export function inTransazione<T>(db: Database, operazione: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const risultato = operazione();
    db.exec("COMMIT");
    return risultato;
  } catch (errore) {
    db.exec("ROLLBACK");
    throw errore;
  }
}
