// Notifiche via email (RF-017, RF-018).
// In questo progetto didattico l'invio è simulato: nessuna email reale lascia il computer.

import type { Logger } from "./log";

export interface Notifica {
  a: string; // email istituzionale: dato personale, mai nei log
  oggetto: string;
  testo: string;
}

export interface Notificatore {
  invia(notifica: Notifica): void;
}

/** Simula l'invio scrivendo nel log solo l'oggetto, mai il destinatario. */
export function notificatoreSimulato(log: Logger): Notificatore {
  return {
    invia: (n) => log.info("notifica_inviata", { oggetto: n.oggetto }),
  };
}

/** Per i test: conserva le notifiche in memoria. */
export class NotificatoreInMemoria implements Notificatore {
  readonly inviate: Notifica[] = [];
  invia(notifica: Notifica) {
    this.inviate.push(notifica);
  }
}
