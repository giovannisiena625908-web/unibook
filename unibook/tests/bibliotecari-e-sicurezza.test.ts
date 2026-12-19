import { describe, expect, it } from "vitest";
import { alle, AULA_STUDIO_2, creaScenario, F1, LUNEDI, MARTEDI, SALETTA } from "./helpers";

describe("RF-019 – Occupazione giornaliera", () => {
  it("RF-019 – mostra prenotati, presenti e no-show per fascia, senza dati personali", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -60));
    const presente = await s.prenota("studente1", SALETTA, LUNEDI, F1);
    await s.prenota("studente2", SALETTA, LUNEDI, F1);
    s.orologio.imposta(alle(LUNEDI, F1, 5));
    await s.come("studente1").post(`/prenotazioni/${presente.id}/checkin`, { codice: s.codiceCheckin(SALETTA, LUNEDI) });
    s.orologio.imposta(alle(LUNEDI, F1, 20));
    s.eseguiProcessi();

    const r = await s.come("bibliotecario").get(`/occupazione?sede=Biblioteca%20Centrale&data=${LUNEDI}`);
    expect(r.status).toBe(200);
    const saletta = r.body.aule.find((a: { aula: { id: number } }) => a.aula.id === SALETTA);
    expect(saletta.fasce.find((f: { fascia: string }) => f.fascia === F1)).toEqual({
      fascia: F1,
      prenotati: 2,
      presenti: 1,
      noShow: 1,
    });
    expect(JSON.stringify(r.body)).not.toMatch(/studente|D0000|example\.org/);
  });

  it("RF-019 – uno studente non può consultare l'occupazione (403)", async () => {
    const s = creaScenario();
    const r = await s.come("studente1").get(`/occupazione?sede=Biblioteca%20Centrale&data=${LUNEDI}`);
    expect(r.status).toBe(403);
  });
});

describe("RF-020 – Audit", () => {
  it("RF-020 – l'amministratore consulta l'audit e la consultazione viene registrata", async () => {
    const s = creaScenario();
    await s.come("bibliotecario").post("/aule", { nome: "Aula Verde", sede: "Polo Economia", capienza: 12 });
    const r = await s.come("admin").get("/audit?tipo=AULA_CREATA");
    expect(r.status).toBe(200);
    expect(r.body).toHaveLength(1);
    expect(r.body[0].utente_hash).toMatch(/^[0-9a-f]{16}$/);
    const consultazioni = s.db.prepare("SELECT COUNT(*) AS n FROM audit WHERE tipo = 'AUDIT_CONSULTATO'").get() as { n: number };
    expect(consultazioni.n).toBe(1);
  });

  it("RS-09.4 – gli eventi di audit non sono modificabili", () => {
    const s = creaScenario();
    s.db.exec("INSERT INTO audit (quando, tipo, esito) VALUES ('2026-12-07', 'ACCESSO_NEGATO', 'NEGATO')");
    expect(() => s.db.exec("DELETE FROM audit")).toThrow(/audit non modificabile/);
  });
});

describe("Requisiti di sicurezza (§10.14)", () => {
  it("TS-02 – un aulaId non numerico è rifiutato con INPUT_NON_VALIDO", async () => {
    const s = creaScenario();
    const r = await s.come("studente1").post("/prenotazioni", { aulaId: "1 OR 1=1", data: MARTEDI, fascia: F1 });
    expect(r.status).toBe(400);
    expect(r.body.codice).toBe("INPUT_NON_VALIDO");
    const n = s.db.prepare("SELECT COUNT(*) AS n FROM prenotazioni").get() as { n: number };
    expect(n.n).toBe(0);
  });

  it("TS-03 – un campo non previsto (ruolo) rende la richiesta non valida", async () => {
    const s = creaScenario();
    const r = await s.come("studente1").post("/prenotazioni", {
      aulaId: AULA_STUDIO_2,
      data: MARTEDI,
      fascia: F1,
      ruolo: "BIBLIOTECARIO",
    });
    expect(r.status).toBe(400);
    expect(r.body.codice).toBe("INPUT_NON_VALIDO");
  });

  it("TS-04 – uno studente che chiama /audit riceve 403 e l'evento viene registrato", async () => {
    const s = creaScenario();
    const r = await s.come("studente1").get("/audit");
    expect(r.status).toBe(403);
    const eventi = s.db.prepare("SELECT COUNT(*) AS n FROM audit WHERE tipo = 'AUTORIZZAZIONE_NEGATA'").get() as { n: number };
    expect(eventi.n).toBe(1);
  });

  it("TS-06 – i log non contengono email, nomi, matricole o codici di check-in", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -60));
    const p = await s.prenota("studente1", AULA_STUDIO_2, LUNEDI, F1);
    const codice = s.codiceCheckin(AULA_STUDIO_2, LUNEDI);
    s.orologio.imposta(alle(LUNEDI, F1, 5));
    await s.come("studente1").post(`/prenotazioni/${p.id}/checkin`, { codice });
    await s.come("bibliotecario").post(`/aule/${AULA_STUDIO_2}/chiusure`, {
      dal: `${MARTEDI}T08:00`,
      al: `${MARTEDI}T20:00`,
      motivo: "Disinfestazione",
    });
    s.eseguiProcessi();

    const tutto = s.log.righe.join("\n");
    expect(tutto).not.toMatch(/example\.org|Studente Uno|D000001/);
    expect(tutto).not.toContain(codice);
  });

  it("TS-07 – oltre 30 creazioni di prenotazione in un'ora risponde 429", async () => {
    const s = creaScenario();
    let ultimo = 0;
    for (let i = 0; i < 31; i++) {
      const r = await s.come("studente1").post("/prenotazioni", { aulaId: AULA_STUDIO_2, data: MARTEDI, fascia: "09:00" });
      ultimo = r.status;
    }
    expect(ultimo).toBe(429);
  });

  it("TS-08 – due richieste simultanee per l'ultimo posto producono una sola prenotazione", async () => {
    const s = creaScenario();
    await s.prenota("studente1", SALETTA, MARTEDI, F1);
    const [a, b] = await Promise.all([
      s.come("studente2").post("/prenotazioni", { aulaId: SALETTA, data: MARTEDI, fascia: F1 }),
      s.come("studente3").post("/prenotazioni", { aulaId: SALETTA, data: MARTEDI, fascia: F1 }),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    expect([a.body.codice, b.body.codice]).toContain("AULA_PIENA");
  });

  it("RS-11 – le risposte hanno le intestazioni di sicurezza e non rivelano il framework", async () => {
    const s = creaScenario();
    const r = await s.come("studente1").get("/aule");
    expect(r.headers["x-content-type-options"]).toBe("nosniff");
    expect(r.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(r.headers["x-powered-by"]).toBeUndefined();
    expect(r.headers["x-correlation-id"]).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("RS-04 – un corpo JSON malformato risponde 400 INPUT_NON_VALIDO", async () => {
    const s = creaScenario();
    const r = await s.come("studente1").post("/prenotazioni").set("Content-Type", "application/json").send("{non json");
    expect(r.status).toBe(400);
    expect(r.body.codice).toBe("INPUT_NON_VALIDO");
  });
});
