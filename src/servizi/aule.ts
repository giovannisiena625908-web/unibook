// Aule, disponibilità e chiusure straordinarie (RF-002, RF-004, RF-005).

import { registraAudit } from "../audit";
import { FASCE } from "../config";
import type { Contesto, Utente } from "../contesto";
import { inTransazione } from "../db/connessione";
import { eAttiva, fasciaSovrappostaAChiusura, STATI_CHE_OCCUPANO } from "../domain/regole";
import { ErroreApplicativo, nonTrovato } from "../errori";
import { oraLocale } from "../tempo";

export interface Aula {
  id: number;
  nome: string;
  sede: string;
  capienza: number;
  stato: "ATTIVA" | "CHIUSA";
}

interface Chiusura {
  dal: string;
  al: string;
}

const segnaposti = (n: number) => Array(n).fill("?").join(", ");

export function trovaAula(ctx: Contesto, id: number): Aula {
  const aula = ctx.db.prepare("SELECT id, nome, sede, capienza, stato FROM aule WHERE id = ?").get(id) as Aula | undefined;
  if (!aula) throw nonTrovato("L'aula");
  return aula;
}

export function elencoAuleAttive(ctx: Contesto): Aula[] {
  return ctx.db
    .prepare("SELECT id, nome, sede, capienza, stato FROM aule WHERE stato = 'ATTIVA' ORDER BY sede, nome")
    .all() as unknown as Aula[];
}

export function chiusureDelGiorno(ctx: Contesto, aulaId: number, data: string): Chiusura[] {
  // Una chiusura può iniziare il giorno prima o finire il giorno dopo: si filtra poi con la sovrapposizione.
  return ctx.db
    .prepare("SELECT dal, al FROM chiusure WHERE aula_id = ? AND substr(dal, 1, 10) <= ? AND substr(al, 1, 10) >= ?")
    .all(aulaId, data, data) as unknown as Chiusura[];
}

export function postiOccupati(ctx: Contesto, aulaId: number, data: string, fascia: string): number {
  const riga = ctx.db
    .prepare(
      `SELECT COUNT(*) AS n FROM prenotazioni
       WHERE aula_id = ? AND data = ? AND fascia = ? AND stato IN (${segnaposti(STATI_CHE_OCCUPANO.length)})`,
    )
    .get(aulaId, data, fascia, ...STATI_CHE_OCCUPANO) as { n: number };
  return riga.n;
}

/** RF-002 – Posti liberi per ogni fascia di una data. */
export function disponibilita(ctx: Contesto, aulaId: number, data: string) {
  const aula = trovaAula(ctx, aulaId);
  if (aula.stato !== "ATTIVA") throw nonTrovato("L'aula");
  const chiusure = chiusureDelGiorno(ctx, aulaId, data);
  return {
    aula: { id: aula.id, nome: aula.nome, sede: aula.sede, capienza: aula.capienza },
    data,
    fasce: FASCE.map((fascia) => {
      const chiusa = chiusure.some((c) => fasciaSovrappostaAChiusura(data, fascia, c.dal, c.al));
      return {
        fascia,
        prenotabile: !chiusa,
        postiLiberi: chiusa ? 0 : Math.max(0, aula.capienza - postiOccupati(ctx, aulaId, data, fascia)),
      };
    }),
  };
}

/** RF-004 – Creazione di un'aula. */
export function creaAula(ctx: Contesto, utente: Utente, dati: { nome: string; sede: string; capienza: number }, correlazione: string) {
  const esistente = ctx.db.prepare("SELECT id FROM aule WHERE nome = ? AND sede = ?").get(dati.nome, dati.sede);
  if (esistente) throw new ErroreApplicativo(409, "AULA_DUPLICATA", "Esiste già un'aula con questo nome nella sede.");
  const esito = ctx.db
    .prepare("INSERT INTO aule (nome, sede, capienza) VALUES (?, ?, ?)")
    .run(dati.nome, dati.sede, dati.capienza);
  const id = Number(esito.lastInsertRowid);
  registraAudit(ctx.db, { tipo: "AULA_CREATA", ssoSubject: utente.ssoSubject, esito: "OK", correlazione, dettaglio: { aulaId: id } });
  return trovaAula(ctx, id);
}

/** Prenotazioni future che occupano un posto, raggruppate per data e fascia. */
function occupazioneFutura(ctx: Contesto, aulaId: number) {
  const adesso = oraLocale(ctx.orologio.adesso());
  const righe = ctx.db
    .prepare(
      `SELECT data, fascia, stato, COUNT(*) AS n FROM prenotazioni
       WHERE aula_id = ? AND data >= ? AND stato IN (${segnaposti(STATI_CHE_OCCUPANO.length)})
       GROUP BY data, fascia, stato`,
    )
    .all(aulaId, adesso.data, ...STATI_CHE_OCCUPANO) as { data: string; fascia: string; stato: string; n: number }[];
  return righe.filter((r) => eAttiva(adesso, r));
}

/** RF-004 – Modifica o disattivazione di un'aula. */
export function modificaAula(
  ctx: Contesto,
  utente: Utente,
  aulaId: number,
  modifiche: { nome?: string; sede?: string; capienza?: number; stato?: "ATTIVA" | "CHIUSA" },
  correlazione: string,
) {
  const aula = trovaAula(ctx, aulaId);
  const future = occupazioneFutura(ctx, aulaId);

  if (modifiche.stato === "CHIUSA" && aula.stato === "ATTIVA" && future.length > 0) {
    throw new ErroreApplicativo(409, "AULA_CON_PRENOTAZIONI", "L'aula ha prenotazioni future: registra prima una chiusura straordinaria.");
  }
  if (modifiche.capienza !== undefined) {
    const perFascia = new Map<string, number>();
    for (const r of future) perFascia.set(`${r.data} ${r.fascia}`, (perFascia.get(`${r.data} ${r.fascia}`) ?? 0) + r.n);
    const massimo = Math.max(0, ...perFascia.values());
    if (modifiche.capienza < massimo) {
      throw new ErroreApplicativo(409, "CAPIENZA_INSUFFICIENTE", `La nuova capienza è inferiore alle prenotazioni già presenti (${massimo}).`);
    }
  }

  const nuova = { ...aula, ...modifiche };
  const duplicata = ctx.db
    .prepare("SELECT id FROM aule WHERE nome = ? AND sede = ? AND id <> ?")
    .get(nuova.nome, nuova.sede, aulaId);
  if (duplicata) throw new ErroreApplicativo(409, "AULA_DUPLICATA", "Esiste già un'aula con questo nome nella sede.");

  ctx.db
    .prepare("UPDATE aule SET nome = ?, sede = ?, capienza = ?, stato = ? WHERE id = ?")
    .run(nuova.nome, nuova.sede, nuova.capienza, nuova.stato, aulaId);
  registraAudit(ctx.db, {
    tipo: "AULA_MODIFICATA",
    ssoSubject: utente.ssoSubject,
    esito: "OK",
    correlazione,
    dettaglio: { aulaId, campi: Object.keys(modifiche).join(",") },
  });
  return trovaAula(ctx, aulaId);
}

/** RF-005 – Chiusura straordinaria: annulla le prenotazioni coinvolte e avvisa gli studenti. */
export function registraChiusura(
  ctx: Contesto,
  utente: Utente,
  aulaId: number,
  dati: { dal: string; al: string; motivo: string; soloAnteprima?: boolean },
  correlazione: string,
) {
  const aula = trovaAula(ctx, aulaId);
  const coinvolte = (
    ctx.db
      .prepare(
        `SELECT p.id, p.data, p.fascia, u.email FROM prenotazioni p JOIN utenti u ON u.id = p.studente_id
         WHERE p.aula_id = ? AND p.stato = 'CONFERMATA' AND p.data BETWEEN ? AND ?`,
      )
      .all(aulaId, dati.dal.slice(0, 10), dati.al.slice(0, 10)) as { id: string; data: string; fascia: string; email: string }[]
  ).filter((p) => fasciaSovrappostaAChiusura(p.data, p.fascia, dati.dal, dati.al));

  if (dati.soloAnteprima) return { anteprima: true, prenotazioniCoinvolte: coinvolte.length };

  const chiusuraId = inTransazione(ctx.db, () => {
    const esito = ctx.db
      .prepare("INSERT INTO chiusure (aula_id, dal, al, motivo, creata_da, creata_il) VALUES (?, ?, ?, ?, ?, ?)")
      .run(aulaId, dati.dal, dati.al, dati.motivo, utente.id, new Date().toISOString());
    const annulla = ctx.db.prepare("UPDATE prenotazioni SET stato = 'ANNULLATA_DA_SISTEMA' WHERE id = ?");
    for (const p of coinvolte) annulla.run(p.id);
    return Number(esito.lastInsertRowid);
  });

  registraAudit(ctx.db, {
    tipo: "CHIUSURA_REGISTRATA",
    ssoSubject: utente.ssoSubject,
    esito: "OK",
    correlazione,
    dettaglio: { aulaId, chiusuraId, prenotazioniAnnullate: coinvolte.length },
  });
  for (const p of coinvolte) {
    ctx.notificatore.invia({
      a: p.email,
      oggetto: "Prenotazione annullata per chiusura dell'aula",
      testo: `La tua prenotazione in ${aula.nome} del ${p.data} alle ${p.fascia} è stata annullata per una chiusura straordinaria.`,
    });
  }
  return { id: chiusuraId, prenotazioniAnnullate: coinvolte.length };
}
