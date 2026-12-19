// Occupazione giornaliera (RF-019) e consultazione dell'audit (RF-020).
// L'occupazione mostra solo numeri aggregati: mai nomi o matricole.

import { registraAudit } from "../audit";
import { FASCE } from "../config";
import type { Contesto, Utente } from "../contesto";

export function occupazioneGiornaliera(ctx: Contesto, sede: string, data: string) {
  const aule = ctx.db
    .prepare("SELECT id, nome, capienza FROM aule WHERE sede = ? AND stato = 'ATTIVA' ORDER BY nome")
    .all(sede) as { id: number; nome: string; capienza: number }[];
  const conteggi = ctx.db.prepare(
    `SELECT
       SUM(CASE WHEN stato IN ('CONFERMATA', 'PRESENTE', 'CONCLUSA', 'NO_SHOW') THEN 1 ELSE 0 END) AS prenotati,
       SUM(CASE WHEN stato IN ('PRESENTE', 'CONCLUSA') THEN 1 ELSE 0 END) AS presenti,
       SUM(CASE WHEN stato = 'NO_SHOW' THEN 1 ELSE 0 END) AS noShow
     FROM prenotazioni WHERE aula_id = ? AND data = ? AND fascia = ?`,
  );
  return {
    sede,
    data,
    aule: aule.map((a) => ({
      aula: { id: a.id, nome: a.nome, capienza: a.capienza },
      fasce: FASCE.map((fascia) => {
        const c = conteggi.get(a.id, data, fascia) as { prenotati: number | null; presenti: number | null; noShow: number | null };
        return { fascia, prenotati: c.prenotati ?? 0, presenti: c.presenti ?? 0, noShow: c.noShow ?? 0 };
      }),
    })),
  };
}

export function consultaAudit(
  ctx: Contesto,
  utente: Utente,
  filtri: { dal?: string; al?: string; tipo?: string },
  correlazione: string,
) {
  const condizioni: string[] = [];
  const parametri: string[] = [];
  if (filtri.dal) {
    condizioni.push("quando >= ?");
    parametri.push(filtri.dal);
  }
  if (filtri.al) {
    condizioni.push("quando < date(?, '+1 day')");
    parametri.push(filtri.al);
  }
  if (filtri.tipo) {
    condizioni.push("tipo = ?");
    parametri.push(filtri.tipo);
  }
  const dove = condizioni.length ? `WHERE ${condizioni.join(" AND ")}` : "";
  const eventi = ctx.db
    .prepare(`SELECT quando, tipo, utente_hash, esito, correlazione, dettaglio FROM audit ${dove} ORDER BY id DESC LIMIT 500`)
    .all(...parametri);
  registraAudit(ctx.db, { tipo: "AUDIT_CONSULTATO", ssoSubject: utente.ssoSubject, esito: "OK", correlazione });
  return eventi;
}
