// Strumenti comuni ai test: database in memoria, orologio finto, log e notifiche in memoria.

import request from "supertest";
import { creaApp } from "../src/app";
import { DURATA_FASCIA_MINUTI, FASCE } from "../src/config";
import type { Contesto } from "../src/contesto";
import { apriDatabase } from "../src/db/connessione";
import { popolaDatiDemo } from "../src/db/seed";
import { LoggerInMemoria } from "../src/log";
import { NotificatoreInMemoria } from "../src/notifiche";
import { codiceDelGiorno } from "../src/servizi/checkin";
import { eseguiProcessiPianificati } from "../src/servizi/processi";
import { istanteDaOraLocale, type Orologio } from "../src/tempo";

/** Orologio controllabile: si imposta con un'ora locale di Roma, "YYYY-MM-DDTHH:MM". */
export class OrologioFinto implements Orologio {
  private istante: Date;
  constructor(oraLocale: string) {
    this.istante = istanteDaOraLocale(oraLocale);
  }
  adesso() {
    return new Date(this.istante);
  }
  imposta(oraLocale: string) {
    this.istante = istanteDaOraLocale(oraLocale);
  }
  avanzaMinuti(minuti: number) {
    this.istante = new Date(this.istante.getTime() + minuti * 60_000);
  }
}

// Fasce lette dalla configurazione (RF-003): i test non dipendono dalla durata delle fasce,
// quindi restano validi anche se la durata cambia con una decisione di progetto.
export const F0 = FASCE[0]; // prima fascia del giorno
export const F1 = FASCE[1];
export const F2 = FASCE[2];
export const F3 = FASCE[3];
export const F4 = FASCE[4];
export const ULTIMA = FASCE[FASCE.length - 1];
export const DURATA = DURATA_FASCIA_MINUTI;

/** "HH:MM" più (o meno) dei minuti → "HH:MM". */
export function piu(orario: string, minuti: number): string {
  const [h, m] = orario.split(":").map(Number);
  const t = h * 60 + m + minuti;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}

/** Ora locale "YYYY-MM-DDTHH:MM" a `minuti` dall'orario indicato. */
export function alle(data: string, orario: string, minuti = 0): string {
  return `${data}T${piu(orario, minuti)}`;
}

// Date di riferimento dei test (lunedì 7 dicembre 2026).
export const LUNEDI = "2026-12-07";
export const MARTEDI = "2026-12-08";
export const DOMENICA = "2026-12-13";

// Aule dei dati demo (src/db/seed.ts).
export const AULA_STUDIO_1 = 1; // capienza 40
export const AULA_STUDIO_2 = 2; // capienza 20
export const SALETTA = 3; // capienza 2
export const AULA_GIALLA = 4; // capienza 30

export type NomeUtente = "studente1" | "studente2" | "studente3" | "bibliotecario" | "admin" | "ospite";

/** Crea un'applicazione nuova e isolata, con l'orologio fermo all'ora indicata. */
export function creaScenario(oraIniziale = `${LUNEDI}T08:30`) {
  const db = apriDatabase(":memory:");
  popolaDatiDemo(db);
  const orologio = new OrologioFinto(oraIniziale);
  const log = new LoggerInMemoria();
  const notificatore = new NotificatoreInMemoria();
  const ctx: Contesto = { db, orologio, log, notificatore };
  const app = creaApp(ctx);

  /** Richieste HTTP fatte "come" un utente demo. */
  const come = (utente: NomeUtente) => ({
    get: (url: string) => request(app).get(url).set("X-Utente-Demo", utente),
    post: (url: string, corpo: object = {}) => request(app).post(url).set("X-Utente-Demo", utente).send(corpo),
    patch: (url: string, corpo: object = {}) => request(app).patch(url).set("X-Utente-Demo", utente).send(corpo),
  });

  /** Scorciatoia: lo studente prenota e il test fallisce se la prenotazione non viene creata. */
  async function prenota(utente: NomeUtente, aulaId: number, data: string, fascia: string) {
    const risposta = await come(utente).post("/prenotazioni", { aulaId, data, fascia });
    if (risposta.status !== 201) throw new Error(`Prenotazione non creata: ${risposta.status} ${JSON.stringify(risposta.body)}`);
    return risposta.body as { id: string; stato: string };
  }

  return {
    ...ctx,
    orologio,
    log,
    notificatore,
    app,
    come,
    prenota,
    anonimo: () => request(app),
    codiceCheckin: (aulaId: number, data: string) => codiceDelGiorno(ctx, aulaId, data),
    eseguiProcessi: () => eseguiProcessiPianificati(ctx),
    statoDi: (id: string) => (db.prepare("SELECT stato FROM prenotazioni WHERE id = ?").get(id) as { stato: string }).stato,
  };
}
