// Composizione dell'applicazione Express.

import express, { type NextFunction, type Request, type Response } from "express";
import { autenticazione } from "./auth";
import type { Contesto } from "./contesto";
import { ErroreApplicativo, inputNonValido } from "./errori";
import { rotte } from "./rotte";
import { correlazione, intestazioniDiSicurezza, limitatoreDiRichieste } from "./sicurezza";

export function creaApp(ctx: Contesto) {
  const app = express();
  app.disable("x-powered-by");

  app.use(correlazione);
  app.use(intestazioniDiSicurezza);
  app.use(express.json({ limit: "10kb" }));
  app.use(autenticazione(ctx));
  app.use(limitatoreDiRichieste(ctx));
  app.use(rotte(ctx));

  app.use((_req: Request, _res: Response) => {
    throw new ErroreApplicativo(404, "NON_TROVATO", "La risorsa richiesta non esiste.");
  });
  app.use(gestoreErrori(ctx));
  return app;
}

function gestoreErrori(ctx: Contesto) {
  return (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ErroreApplicativo) {
      res.status(err.stato).json({ codice: err.codice, messaggio: err.message });
      return;
    }
    // Corpo JSON malformato o troppo grande.
    const errHttp = err as { type?: string; status?: number };
    if (errHttp.type === "entity.parse.failed" || errHttp.type === "entity.too.large") {
      const e = inputNonValido([]);
      res.status(e.stato).json({ codice: e.codice, messaggio: e.message });
      return;
    }

    // Errore imprevisto: i dettagli tecnici restano solo nel log del server (RS-08.1, RS-08.2).
    const errore = err instanceof Error ? err : new Error(String(err));
    ctx.log.errore("errore_imprevisto", {
      correlazione: res.locals.correlazione,
      messaggio: errore.message,
      stack: errore.stack,
    });
    res.status(500).json({
      codice: "ERRORE_INTERNO",
      messaggio: "Si è verificato un errore interno. Riprova più tardi.",
      correlazione: res.locals.correlazione,
    });
  };
}
