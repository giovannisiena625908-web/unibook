// Middleware trasversali di sicurezza: correlazione (RS-08.2), intestazioni (RS-11.3), limiti (RS-10.1).

import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { LIMITE_CREAZIONI_PRENOTAZIONE_ORA, LIMITE_RICHIESTE_MINUTO } from "./config";
import type { Contesto, Utente } from "./contesto";
import { ErroreApplicativo } from "./errori";

export function correlazione(_req: Request, res: Response, next: NextFunction) {
  const id = randomUUID();
  res.locals.correlazione = id;
  res.setHeader("X-Correlation-Id", id);
  next();
}

export function intestazioniDiSicurezza(_req: Request, res: Response, next: NextFunction) {
  res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cache-Control", "no-store");
  next();
}

/** Limiti di richieste per utente, in memoria. Va montato dopo l'autenticazione. */
export function limitatoreDiRichieste(ctx: Contesto) {
  const contatori = new Map<string, { inizio: number; conteggio: number }>();

  function superaLimite(chiave: string, durataMs: number, massimo: number): boolean {
    const adesso = ctx.orologio.adesso().getTime();
    const c = contatori.get(chiave);
    if (!c || adesso - c.inizio >= durataMs) {
      contatori.set(chiave, { inizio: adesso, conteggio: 1 });
      return false;
    }
    c.conteggio += 1;
    return c.conteggio > massimo;
  }

  return (req: Request, res: Response, next: NextFunction) => {
    const utente = res.locals.utente as Utente;
    const troppe = () => new ErroreApplicativo(429, "TROPPE_RICHIESTE", "Troppe richieste: riprova più tardi.");

    if (superaLimite(`${utente.id}:minuto`, 60_000, LIMITE_RICHIESTE_MINUTO)) throw troppe();
    if (req.method === "POST" && req.path === "/prenotazioni") {
      if (superaLimite(`${utente.id}:creazioni`, 3_600_000, LIMITE_CREAZIONI_PRENOTAZIONE_ORA)) throw troppe();
    }
    next();
  };
}
