// Valori di dominio e di sicurezza. Ogni costante cita il requisito da cui deriva
// (docs/raw/analisi-funzionale-v1.md). Se un requisito cambia, si cambia qui.

/** RF-003 – Orari di inizio delle fasce prenotabili. */
export const FASCE = ["08:00", "10:00", "12:00", "14:00", "16:00", "18:00"] as const;

/** RF-003 – Durata di una fascia, in minuti. */
export const DURATA_FASCIA_MINUTI = 120;

/** RF-003 – Giorni prenotabili (0 = domenica … 6 = sabato): dal lunedì al sabato. */
export const GIORNI_PRENOTABILI = [1, 2, 3, 4, 5, 6];

/** RF-012 – Numero massimo di prenotazioni attive per studente. */
export const MAX_PRENOTAZIONI_ATTIVE = 2;

/** RF-013 – Giorni di calendario prenotabili in anticipo. */
export const GIORNI_ANTICIPO_MAX = 7;

/** RF-014 – Giorni di storico mostrati nelle "mie prenotazioni". */
export const STORICO_GIORNI = 30;

/** RF-015 – Il check-in apre 15 minuti prima dell'inizio della fascia… */
export const CHECKIN_APERTURA_MINUTI_PRIMA = 15;

/** RF-015, RF-016 – …e chiude 15 minuti dopo: oltre, la prenotazione diventa NO_SHOW. */
export const CHECKIN_TOLLERANZA_MINUTI = 15;

/** RF-015, RS-10 – Blocco del check-in dopo troppi codici errati. */
export const CHECKIN_MAX_ERRORI = 5;
export const CHECKIN_FINESTRA_ERRORI_MINUTI = 10;
export const CHECKIN_BLOCCO_MINUTI = 10;

/** RF-017 – Anticipo del promemoria, in minuti. */
export const PROMEMORIA_MINUTI_PRIMA = 60;

/** RF-022 – Anticipo minimo per la cancellazione da parte dello studente, in minuti. */
export const ANTICIPO_CANCELLAZIONE_MINUTI = 60;

/** RF-004 – Limiti della capienza di un'aula. */
export const CAPIENZA_MIN = 1;
export const CAPIENZA_MAX = 200;

/** RS-10 – Limiti di richieste per utente. */
export const LIMITE_CREAZIONI_PRENOTAZIONE_ORA = 30;
export const LIMITE_RICHIESTE_MINUTO = 60;

/** RF-016 – Intervallo del processo pianificato, in minuti. */
export const INTERVALLO_PROCESSI_MINUTI = 5;

/** RF-025, RS-07.4 – Soglia minima di studenti distinti per esporre le metriche nel report mensile. */
export const SOGLIA_MINIMA_REPORT = 5;
