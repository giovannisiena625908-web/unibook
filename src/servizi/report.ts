// Occupazione giornaliera (RF-019), consultazione dell'audit (RF-020) e report mensile (RF-025).
// I report mostrano solo numeri aggregati: mai nomi, email, matricole o studentiDistinti.

import { registraAudit } from "../audit";
import { FASCE, SOGLIA_MINIMA_REPORT } from "../config";
import type { Contesto, Utente } from "../contesto";
import {
  costruisciRigaReportMensile,
  intervalloMese,
  periodoIso,
  verificaMeseConcluso,
  type GruppoReportMensileDb,
  type RigaReportMensile,
} from "../domain/report-mensile";
import { oraLocale } from "../tempo";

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

export interface ReportMensile {
  anno: number;
  mese: number;
  sogliaMinima: number;
  righe: RigaReportMensile[];
}

export function reportMensile(
  ctx: Contesto,
  utente: Utente,
  params: { anno: number; mese: number; format: "json" | "csv" },
  correlazione: string,
): ReportMensile {
  verificaMeseConcluso(oraLocale(ctx.orologio.adesso()), params.anno, params.mese);
  const { inizio, fineEsclusa } = intervalloMese(params.anno, params.mese);

  const gruppi = ctx.db
    .prepare(
      `SELECT
         p.aula_id AS aulaId,
         a.nome AS aulaNome,
         a.sede AS aulaSede,
         p.fascia AS fascia,
         COUNT(DISTINCT p.studente_id) AS studentiDistinti,
         COUNT(*) AS totale,
         SUM(CASE WHEN p.stato = 'CONCLUSA' THEN 1 ELSE 0 END) AS concluse,
         SUM(CASE WHEN p.stato = 'NO_SHOW' THEN 1 ELSE 0 END) AS noShow,
         SUM(CASE WHEN p.stato = 'ANNULLATA_DA_STUDENTE' THEN 1 ELSE 0 END) AS annullateDaStudente,
         SUM(CASE WHEN p.stato = 'ANNULLATA_DA_SISTEMA' THEN 1 ELSE 0 END) AS annullateDaSistema
       FROM prenotazioni p
       JOIN aule a ON a.id = p.aula_id
       WHERE p.data >= ? AND p.data < ?
       GROUP BY p.aula_id, a.nome, a.sede, p.fascia
       ORDER BY a.sede ASC, a.nome ASC, a.id ASC, p.fascia ASC`,
    )
    .all(inizio, fineEsclusa) as unknown as GruppoReportMensileDb[];

  const righe = gruppi.map((g) => costruisciRigaReportMensile(g, SOGLIA_MINIMA_REPORT));

  registraAudit(ctx.db, {
    tipo: "REPORT_MENSILE_GENERATO",
    ssoSubject: utente.ssoSubject,
    esito: "OK",
    correlazione,
    dettaglio: { periodo: periodoIso(params.anno, params.mese), formato: params.format },
  });

  return {
    anno: params.anno,
    mese: params.mese,
    sogliaMinima: SOGLIA_MINIMA_REPORT,
    righe,
  };
}
