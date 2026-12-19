// Autenticazione e autorizzazione per ruolo (RF-001, RS-01, RS-02).
//
// ATTENZIONE – ACCESSO DIMOSTRATIVO. In produzione l'utente arriva dall'SSO di ateneo
// (OpenID Connect, RS-01). In questo progetto didattico l'SSO è sostituito
// dall'intestazione HTTP "X-Utente-Demo: <username>", che sceglie uno degli utenti
// sintetici di src/db/seed.ts. Non è un meccanismo sicuro e non va mai usato fuori dal corso.

import type { NextFunction, Request, Response } from "express";
import { registraAudit } from "./audit";
import type { Contesto, Ruolo, Utente } from "./contesto";
import { ErroreApplicativo, nonAutenticato, vietato } from "./errori";

const RUOLI_ABILITATI: Ruolo[] = ["STUDENTE", "BIBLIOTECARIO", "ADMIN"];

export function autenticazione(ctx: Contesto) {
  return (req: Request, res: Response, next: NextFunction) => {
    const username = req.header("X-Utente-Demo");
    const riga = username
      ? (ctx.db
          .prepare("SELECT id, sso_subject, ruolo, email FROM utenti WHERE username = ?")
          .get(username) as { id: number; sso_subject: string; ruolo: string; email: string } | undefined)
      : undefined;

    if (!riga) {
      registraAudit(ctx.db, { tipo: "ACCESSO_NEGATO", esito: "NEGATO", correlazione: res.locals.correlazione });
      throw nonAutenticato();
    }
    if (!RUOLI_ABILITATI.includes(riga.ruolo as Ruolo)) {
      registraAudit(ctx.db, {
        tipo: "ACCESSO_NEGATO",
        ssoSubject: riga.sso_subject,
        esito: "NEGATO",
        correlazione: res.locals.correlazione,
      });
      throw new ErroreApplicativo(403, "RUOLO_NON_ABILITATO", "Il tuo profilo non è abilitato al servizio.");
    }

    const utente: Utente = { id: riga.id, ssoSubject: riga.sso_subject, ruolo: riga.ruolo as Ruolo, email: riga.email };
    res.locals.utente = utente;
    next();
  };
}

/** RS-02: il ruolo è verificato lato server su ogni endpoint. */
export function richiediRuolo(ctx: Contesto, ...ruoli: Ruolo[]) {
  return (_req: Request, res: Response, next: NextFunction) => {
    const utente = res.locals.utente as Utente;
    if (!ruoli.includes(utente.ruolo)) {
      registraAudit(ctx.db, {
        tipo: "AUTORIZZAZIONE_NEGATA",
        ssoSubject: utente.ssoSubject,
        esito: "NEGATO",
        correlazione: res.locals.correlazione,
        dettaglio: { percorso: _req.path },
      });
      throw vietato();
    }
    next();
  };
}

export function utenteCorrente(res: Response): Utente {
  return res.locals.utente as Utente;
}
