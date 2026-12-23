// Check-in con il codice esposto in aula (RF-015) e protezione dai tentativi ripetuti (RS-10.2).

import { randomInt } from "node:crypto";
import { registraAudit } from "../audit";
import { CHECKIN_BLOCCO_MINUTI, CHECKIN_FINESTRA_ERRORI_MINUTI, CHECKIN_MAX_ERRORI } from "../config";
import type { Contesto, Utente } from "../contesto";
import { statoFinestraCheckin } from "../domain/regole";
import { ErroreApplicativo } from "../errori";
import { oraLocale } from "../tempo";
import { prenotazioneNonTrovata, trovaPrenotazione, type VistaPrenotazione } from "./prenotazioni";

const ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // senza caratteri ambigui (O/0, I/1)

/** A-02 – Codice giornaliero dell'aula: generato al primo uso e poi stabile per la giornata. */
export function codiceDelGiorno(ctx: Contesto, aulaId: number, data: string): string {
  const esistente = ctx.db.prepare("SELECT codice FROM codici_checkin WHERE aula_id = ? AND data = ?").get(aulaId, data) as
    | { codice: string }
    | undefined;
  if (esistente) return esistente.codice;
  const codice = Array.from({ length: 6 }, () => ALFABETO[randomInt(ALFABETO.length)]).join("");
  ctx.db.prepare("INSERT INTO codici_checkin (aula_id, data, codice) VALUES (?, ?, ?)").run(aulaId, data, codice);
  return codice;
}

/** RS-10.2 – Il check-in è bloccato per 10 minuti dopo 5 codici errati in 10 minuti. */
function bloccatoFinoA(ctx: Contesto, prenotazioneId: string): number | undefined {
  const adesso = ctx.orologio.adesso().getTime();
  const finestra = CHECKIN_FINESTRA_ERRORI_MINUTI * 60_000;
  const blocco = CHECKIN_BLOCCO_MINUTI * 60_000;
  const errori = (
    ctx.db
      .prepare("SELECT quando FROM tentativi_checkin_errati WHERE prenotazione_id = ? AND quando >= ? ORDER BY quando")
      .all(prenotazioneId, new Date(adesso - finestra - blocco).toISOString()) as { quando: string }[]
  ).map((e) => Date.parse(e.quando));

  for (let i = CHECKIN_MAX_ERRORI - 1; i < errori.length; i++) {
    if (errori[i] - errori[i - CHECKIN_MAX_ERRORI + 1] <= finestra && adesso < errori[i] + blocco) return errori[i] + blocco;
  }
  return undefined;
}

export function eseguiCheckin(
  ctx: Contesto,
  utente: Utente,
  prenotazioneId: string,
  codice: string,
  correlazione: string,
): VistaPrenotazione {
  const prenotazione = ctx.db
    .prepare("SELECT id, studente_id, aula_id, data, fascia, stato FROM prenotazioni WHERE id = ?")
    .get(prenotazioneId) as
    | { id: string; studente_id: number; aula_id: number; data: string; fascia: string; stato: string }
    | undefined;
  if (!prenotazione) throw prenotazioneNonTrovata();

  // TS-01 / RS-03.2: controllo di proprietà prima di qualsiasi altro controllo, con risposta 404 identica (RS-09).
  if (prenotazione.studente_id !== utente.id) {
    registraAudit(ctx.db, {
      tipo: "RISORSA_ALTRUI_RICHIESTA",
      ssoSubject: utente.ssoSubject,
      esito: "NEGATO",
      correlazione,
      dettaglio: { prenotazioneId },
    });
    throw prenotazioneNonTrovata();
  }

  if (bloccatoFinoA(ctx, prenotazioneId) !== undefined) {
    throw new ErroreApplicativo(429, "CHECKIN_BLOCCATO", "Troppi codici errati: riprova tra qualche minuto.");
  }
  if (prenotazione.stato !== "CONFERMATA") {
    throw new ErroreApplicativo(409, "STATO_NON_VALIDO", "Il check-in non è possibile per questa prenotazione.");
  }

  const finestra = statoFinestraCheckin(oraLocale(ctx.orologio.adesso()), prenotazione.data, prenotazione.fascia);
  if (finestra === "NON_APERTA") {
    throw new ErroreApplicativo(409, "CHECKIN_NON_APERTO", "Il check-in apre 15 minuti prima dell'inizio della fascia.");
  }
  if (finestra === "CHIUSA") {
    throw new ErroreApplicativo(409, "CHECKIN_SCADUTO", "Il tempo per il check-in è scaduto.");
  }

  if (codice !== codiceDelGiorno(ctx, prenotazione.aula_id, prenotazione.data)) {
    ctx.db
      .prepare("INSERT INTO tentativi_checkin_errati (prenotazione_id, quando) VALUES (?, ?)")
      .run(prenotazioneId, ctx.orologio.adesso().toISOString());
    if (bloccatoFinoA(ctx, prenotazioneId) !== undefined) {
      registraAudit(ctx.db, {
        tipo: "CHECKIN_BLOCCATO",
        ssoSubject: utente.ssoSubject,
        esito: "NEGATO",
        correlazione,
        dettaglio: { prenotazioneId },
      });
    }
    throw new ErroreApplicativo(400, "CODICE_ERRATO", "Il codice inserito non è corretto.");
  }

  ctx.db.prepare("UPDATE prenotazioni SET stato = 'PRESENTE' WHERE id = ? AND studente_id = ?").run(prenotazioneId, utente.id);
  return trovaPrenotazione(ctx, prenotazioneId)!;
}
