// Audit di sicurezza (RS-09). Gli utenti sono identificati solo da un hash del sso_subject.

import { createHash } from "node:crypto";
import type { Database } from "./db/connessione";

export type TipoEventoAudit =
  | "ACCESSO_NEGATO"
  | "AUTORIZZAZIONE_NEGATA"
  | "RISORSA_ALTRUI_RICHIESTA"
  | "AULA_CREATA"
  | "AULA_MODIFICATA"
  | "CHIUSURA_REGISTRATA"
  | "CHECKIN_BLOCCATO"
  | "PRENOTAZIONE_ANNULLATA"
  | "AUDIT_CONSULTATO"
  | "REPORT_MENSILE_GENERATO";

export function pseudonimo(ssoSubject: string): string {
  return createHash("sha256").update(ssoSubject).digest("hex").slice(0, 16);
}

export function registraAudit(
  db: Database,
  evento: {
    tipo: TipoEventoAudit;
    ssoSubject?: string;
    esito: "OK" | "NEGATO";
    correlazione?: string;
    dettaglio?: Record<string, string | number>;
  },
): void {
  db.prepare(
    `INSERT INTO audit (quando, tipo, utente_hash, esito, correlazione, dettaglio)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(
    new Date().toISOString(),
    evento.tipo,
    evento.ssoSubject ? pseudonimo(evento.ssoSubject) : null,
    evento.esito,
    evento.correlazione ?? null,
    evento.dettaglio ? JSON.stringify(evento.dettaglio) : null,
  );
}
