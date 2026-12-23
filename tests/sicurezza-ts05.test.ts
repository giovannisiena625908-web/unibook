import { randomUUID } from "node:crypto";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { creaScenario, LUNEDI } from "./helpers";

function estraiLogErroreImprevisto(righe: string[]) {
  return righe
    .map((riga) => JSON.parse(riga) as { evento?: string; correlazione?: string; messaggio?: string })
    .find((riga) => riga.evento === "errore_imprevisto");
}

function verificaRispostaErroreInterno(
  risposta: request.Response,
  righeLog: string[],
  frammentiVietati: string[],
) {
  expect(risposta.status).toBe(500);
  expect(risposta.body.codice).toBe("ERRORE_INTERNO");
  expect(risposta.body.correlazione).toMatch(/^[0-9a-f-]{36}$/);
  expect(risposta.body.correlazione).toBe(risposta.headers["x-correlation-id"]);

  const logErrore = estraiLogErroreImprevisto(righeLog);
  expect(logErrore?.correlazione).toBe(risposta.body.correlazione);

  expect(typeof risposta.body.messaggio).toBe("string");
  expect(risposta.body.messaggio.trim().length).toBeGreaterThan(0);
  if (logErrore?.messaggio) {
    expect(risposta.body.messaggio).not.toContain(logErrore.messaggio);
  }
  for (const frammento of frammentiVietati) {
    expect(risposta.body.messaggio).not.toContain(frammento);
  }
  expect(risposta.body.messaggio).not.toMatch(/SQLITE|SELECT|FROM|INSERT|UPDATE|DELETE|node:sqlite|\.ts:\d+/i);

  expect(risposta.body).not.toHaveProperty("dettagli");
  expect(risposta.body).not.toHaveProperty("stack");
  expect(JSON.stringify(risposta.body)).not.toMatch(/\n\s+at\s+|\.ts:\d+:\d+|gestoreErrori|Error:/);
}

describe("TS-05 / RS-08.1 / RS-08.2 – Gestione degli errori imprevisti", () => {
  it("TS-05 / RS-08.1 / RS-08.2 – tabella mancante su RF-025 restituisce 500 ERRORE_INTERNO senza dettagli tecnici né stack", async () => {
    const s = creaScenario(`${LUNEDI}T08:30`);
    s.db.exec("DROP TABLE prenotazioni");

    const r = await s.come("bibliotecario").get("/report/mensile?anno=2026&mese=11");

    verificaRispostaErroreInterno(r, s.log.righe, ["no such table", "prenotazioni"]);
  });

  it("TS-05 / RS-08.1 / RS-08.2 – database chiuso su RF-022 restituisce 500 ERRORE_INTERNO senza dettagli tecnici né stack", async () => {
    const s = creaScenario(`${LUNEDI}T08:30`);
    s.db.close();

    const r = await request(s.app)
      .delete(`/prenotazioni/${randomUUID()}`)
      .set("X-Utente-Demo", "studente1");

    verificaRispostaErroreInterno(r, s.log.righe, ["database is not open", "SQLITE", "ERR_INVALID_STATE"]);
  });
});
