// Avvio del server. Configurazione da variabili d'ambiente (RS-06): vedi .env.example.

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { creaApp } from "./app";
import { INTERVALLO_PROCESSI_MINUTI } from "./config";
import { apriDatabase } from "./db/connessione";
import { popolaDatiDemo, UTENTI_DEMO } from "./db/seed";
import { loggerConsole } from "./log";
import { notificatoreSimulato } from "./notifiche";
import { eseguiProcessiPianificati } from "./servizi/processi";
import { orologioDiSistema } from "./tempo";

try {
  process.loadEnvFile(); // legge .env se esiste; i valori restano solo nel processo
} catch {
  // nessun file .env: si usano i valori predefiniti
}

const porta = Number(process.env.PORT ?? 3000);
const percorsoDb = process.env.DB_PATH ?? "data/unibook.db";

if (percorsoDb !== ":memory:") mkdirSync(dirname(percorsoDb), { recursive: true });
const db = apriDatabase(percorsoDb);
if (process.env.DATI_DEMO !== "no") popolaDatiDemo(db);

const ctx = { db, orologio: orologioDiSistema, log: loggerConsole, notificatore: notificatoreSimulato(loggerConsole) };
const app = creaApp(ctx);

setInterval(() => eseguiProcessiPianificati(ctx), INTERVALLO_PROCESSI_MINUTI * 60_000);

app.listen(porta, () => {
  console.log(`UniBook in ascolto su http://localhost:${porta}`);
  console.log(`Accesso dimostrativo: intestazione "X-Utente-Demo" con uno di: ${UTENTI_DEMO.map((u) => u.username).join(", ")}`);
});
