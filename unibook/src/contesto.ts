// Dipendenze condivise dall'applicazione. Nei test si passano versioni finte (orologio, log, notifiche).

import type { Database } from "./db/connessione";
import type { Logger } from "./log";
import type { Notificatore } from "./notifiche";
import type { Orologio } from "./tempo";

export interface Contesto {
  db: Database;
  orologio: Orologio;
  log: Logger;
  notificatore: Notificatore;
}

export type Ruolo = "STUDENTE" | "BIBLIOTECARIO" | "ADMIN";

export interface Utente {
  id: number;
  ssoSubject: string;
  ruolo: Ruolo;
  email: string;
}
