// Regole di dominio pure: nessun accesso al database, nessun effetto collaterale.
// Ogni funzione cita il requisito che implementa.

import {
  ANTICIPO_CANCELLAZIONE_MINUTI,
  CHECKIN_APERTURA_MINUTI_PRIMA,
  CHECKIN_TOLLERANZA_MINUTI,
  DURATA_FASCIA_MINUTI,
  FASCE,
  GIORNI_ANTICIPO_MAX,
  GIORNI_PRENOTABILI,
  PROMEMORIA_MINUTI_PRIMA,
} from "../config";
import { ErroreApplicativo } from "../errori";
import {
  giornoDellaSettimana,
  giorniTra,
  minutiAssoluti,
  minutiAssolutiDaDataOra,
  minutiAssolutiDi,
  minutiDaOrario,
  type OraLocale,
} from "../tempo";

export type StatoPrenotazione =
  | "CONFERMATA"
  | "PRESENTE"
  | "NO_SHOW"
  | "ANNULLATA_DA_SISTEMA"
  | "ANNULLATA_DA_STUDENTE"
  | "CONCLUSA";

/** Stati che occupano un posto in aula (RF-010, RF-016: un NO_SHOW libera il posto). */
export const STATI_CHE_OCCUPANO: StatoPrenotazione[] = ["CONFERMATA", "PRESENTE"];

export function inizioFascia(data: string, fascia: string): number {
  return minutiAssoluti(data, minutiDaOrario(fascia));
}

export function fineFascia(data: string, fascia: string): number {
  return inizioFascia(data, fascia) + DURATA_FASCIA_MINUTI;
}

/** RF-003 – La fascia deve essere una di quelle previste, in un giorno prenotabile. */
export function verificaFasciaEGiorno(data: string, fascia: string): void {
  if (!(FASCE as readonly string[]).includes(fascia)) {
    throw new ErroreApplicativo(400, "FASCIA_NON_VALIDA", "L'orario scelto non è l'inizio di una fascia prenotabile.");
  }
  if (!GIORNI_PRENOTABILI.includes(giornoDellaSettimana(data))) {
    throw new ErroreApplicativo(400, "GIORNO_NON_PRENOTABILE", "Le aule non sono prenotabili in questo giorno.");
  }
}

/** RF-013 – Dalla fascia successiva a quella in corso, fino a 7 giorni in avanti. */
export function verificaFinestraDiPrenotazione(adesso: OraLocale, data: string, fascia: string): void {
  if (inizioFascia(data, fascia) <= minutiAssolutiDi(adesso)) {
    throw new ErroreApplicativo(400, "FASCIA_INIZIATA", "La fascia scelta è già iniziata o passata.");
  }
  if (giorniTra(adesso.data, data) > GIORNI_ANTICIPO_MAX) {
    throw new ErroreApplicativo(400, "FUORI_FINESTRA", `Puoi prenotare al massimo ${GIORNI_ANTICIPO_MAX} giorni in anticipo.`);
  }
}

/** Glossario – Prenotazione attiva: CONFERMATA o PRESENTE, con la fascia non ancora terminata. */
export function eAttiva(adesso: OraLocale, p: { stato: string; data: string; fascia: string }): boolean {
  return STATI_CHE_OCCUPANO.includes(p.stato as StatoPrenotazione) && fineFascia(p.data, p.fascia) > minutiAssolutiDi(adesso);
}

/** RF-015 – Finestra del check-in: da 15 minuti prima a 15 minuti dopo l'inizio. */
export function statoFinestraCheckin(adesso: OraLocale, data: string, fascia: string): "NON_APERTA" | "APERTA" | "CHIUSA" {
  const ora = minutiAssolutiDi(adesso);
  const inizio = inizioFascia(data, fascia);
  if (ora < inizio - CHECKIN_APERTURA_MINUTI_PRIMA) return "NON_APERTA";
  if (ora > inizio + CHECKIN_TOLLERANZA_MINUTI) return "CHIUSA";
  return "APERTA";
}

/** RF-016 – Una prenotazione CONFERMATA senza check-in diventa NO_SHOW dopo 15 minuti dall'inizio. */
export function eNoShow(adesso: OraLocale, p: { stato: string; data: string; fascia: string }): boolean {
  return p.stato === "CONFERMATA" && minutiAssolutiDi(adesso) > inizioFascia(p.data, p.fascia) + CHECKIN_TOLLERANZA_MINUTI;
}

/** Una prenotazione PRESENTE diventa CONCLUSA a fine fascia. */
export function eConclusa(adesso: OraLocale, p: { stato: string; data: string; fascia: string }): boolean {
  return p.stato === "PRESENTE" && minutiAssolutiDi(adesso) >= fineFascia(p.data, p.fascia);
}

/** RF-017 – Il promemoria parte quando mancano al massimo 60 minuti all'inizio. */
export function eTempoDiPromemoria(adesso: OraLocale, p: { data: string; fascia: string }): boolean {
  const mancano = inizioFascia(p.data, p.fascia) - minutiAssolutiDi(adesso);
  return mancano > 0 && mancano <= PROMEMORIA_MINUTI_PRIMA;
}

/** RF-022 – La cancellazione è ammessa fino a 60 minuti prima dell'inizio della fascia (granularità al minuto). */
export function eInTempoPerCancellazione(adesso: OraLocale, p: { data: string; fascia: string }): boolean {
  return inizioFascia(p.data, p.fascia) - minutiAssolutiDi(adesso) >= ANTICIPO_CANCELLAZIONE_MINUTI;
}

/** RF-005 – La fascia si sovrappone all'intervallo di chiusura [dal, al)? */
export function fasciaSovrappostaAChiusura(data: string, fascia: string, dal: string, al: string): boolean {
  return inizioFascia(data, fascia) < minutiAssolutiDaDataOra(al) && fineFascia(data, fascia) > minutiAssolutiDaDataOra(dal);
}
