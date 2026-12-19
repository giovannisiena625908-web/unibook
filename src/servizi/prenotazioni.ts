// Prenotazioni (RF-010…RF-014, RF-018).

import { randomUUID } from "node:crypto";
import { MAX_PRENOTAZIONI_ATTIVE, STORICO_GIORNI } from "../config";
import type { Contesto, Utente } from "../contesto";
import { inTransazione } from "../db/connessione";
import {
  eAttiva,
  fasciaSovrappostaAChiusura,
  STATI_CHE_OCCUPANO,
  verificaFasciaEGiorno,
  verificaFinestraDiPrenotazione,
} from "../domain/regole";
import { ErroreApplicativo } from "../errori";
import { aggiungiGiorni, oraLocale } from "../tempo";
import { chiusureDelGiorno, postiOccupati } from "./aule";

const segnaposti = (n: number) => Array(n).fill("?").join(", ");

export interface VistaPrenotazione {
  id: string;
  aula: { id: number; nome: string; sede: string };
  data: string;
  fascia: string;
  stato: string;
}

function vista(r: { id: string; aula_id: number; nome: string; sede: string; data: string; fascia: string; stato: string }): VistaPrenotazione {
  return { id: r.id, aula: { id: r.aula_id, nome: r.nome, sede: r.sede }, data: r.data, fascia: r.fascia, stato: r.stato };
}

/** RF-010 – Crea una prenotazione verificando RF-003, RF-011, RF-012, RF-013 e la capienza. */
export function creaPrenotazione(ctx: Contesto, utente: Utente, richiesta: { aulaId: number; data: string; fascia: string }): VistaPrenotazione {
  const { aulaId, data, fascia } = richiesta;
  const adesso = oraLocale(ctx.orologio.adesso());

  // RS-04.3: le regole su date e fasce si verificano prima di accedere al database.
  verificaFasciaEGiorno(data, fascia);
  verificaFinestraDiPrenotazione(adesso, data, fascia);

  const id = inTransazione(ctx.db, () => {
    const aula = ctx.db.prepare("SELECT id, nome, capienza, stato FROM aule WHERE id = ?").get(aulaId) as
      | { id: number; nome: string; capienza: number; stato: string }
      | undefined;
    if (!aula || aula.stato !== "ATTIVA") throw new ErroreApplicativo(404, "AULA_NON_TROVATA", "L'aula non esiste o non è prenotabile.");

    if (chiusureDelGiorno(ctx, aulaId, data).some((c) => fasciaSovrappostaAChiusura(data, fascia, c.dal, c.al))) {
      throw new ErroreApplicativo(409, "AULA_CHIUSA", "L'aula è chiusa in questa fascia.");
    }

    // RF-011 – Nessuna sovrapposizione per lo studente, anche in aule diverse.
    const stessaFascia = ctx.db
      .prepare(
        `SELECT COUNT(*) AS n FROM prenotazioni WHERE studente_id = ? AND data = ? AND fascia = ?
         AND stato IN (${segnaposti(STATI_CHE_OCCUPANO.length)})`,
      )
      .get(utente.id, data, fascia, ...STATI_CHE_OCCUPANO) as { n: number };
    if (stessaFascia.n > 0) {
      throw new ErroreApplicativo(409, "SOVRAPPOSIZIONE", "Hai già una prenotazione in questa fascia.");
    }

    // RF-012 – Limite di prenotazioni attive.
    const candidate = ctx.db
      .prepare(
        `SELECT stato, data, fascia FROM prenotazioni WHERE studente_id = ? AND data >= ?
         AND stato IN (${segnaposti(STATI_CHE_OCCUPANO.length)})`,
      )
      .all(utente.id, adesso.data, ...STATI_CHE_OCCUPANO) as { stato: string; data: string; fascia: string }[];
    if (candidate.filter((p) => eAttiva(adesso, p)).length >= MAX_PRENOTAZIONI_ATTIVE) {
      throw new ErroreApplicativo(409, "LIMITE_PRENOTAZIONI", `Hai già ${MAX_PRENOTAZIONI_ATTIVE} prenotazioni attive.`);
    }

    // Capienza: dentro la transazione, così due richieste per l'ultimo posto non passano entrambe (RNF-02).
    if (postiOccupati(ctx, aulaId, data, fascia) >= aula.capienza) {
      throw new ErroreApplicativo(409, "AULA_PIENA", "Non ci sono più posti in questa fascia.");
    }

    const nuovoId = randomUUID();
    ctx.db
      .prepare("INSERT INTO prenotazioni (id, studente_id, aula_id, data, fascia, stato, creata_il) VALUES (?, ?, ?, ?, ?, 'CONFERMATA', ?)")
      .run(nuovoId, utente.id, aulaId, data, fascia, new Date().toISOString());
    return nuovoId;
  });

  const creata = trovaPrenotazione(ctx, id)!;
  // RF-018 – Email di conferma all'indirizzo istituzionale.
  ctx.notificatore.invia({
    a: utente.email,
    oggetto: "Prenotazione confermata",
    testo: `Hai prenotato ${creata.aula.nome} il ${data} alle ${fascia}. Ricorda il check-in entro 15 minuti dall'inizio.`,
  });
  return creata;
}

export function trovaPrenotazione(ctx: Contesto, id: string): VistaPrenotazione | undefined {
  const r = ctx.db
    .prepare(
      `SELECT p.id, p.aula_id, a.nome, a.sede, p.data, p.fascia, p.stato
       FROM prenotazioni p JOIN aule a ON a.id = p.aula_id WHERE p.id = ?`,
    )
    .get(id) as Parameters<typeof vista>[0] | undefined;
  return r && vista(r);
}

/** RF-014 – Prenotazioni dello studente autenticato: future e ultimi 30 giorni. */
export function miePrenotazioni(ctx: Contesto, utente: Utente): VistaPrenotazione[] {
  const oggi = oraLocale(ctx.orologio.adesso()).data;
  const righe = ctx.db
    .prepare(
      `SELECT p.id, p.aula_id, a.nome, a.sede, p.data, p.fascia, p.stato
       FROM prenotazioni p JOIN aule a ON a.id = p.aula_id
       WHERE p.studente_id = ? AND p.data >= ?
       ORDER BY p.data, p.fascia`,
    )
    .all(utente.id, aggiungiGiorni(oggi, -STORICO_GIORNI)) as Parameters<typeof vista>[0][];
  return righe.map(vista);
}
