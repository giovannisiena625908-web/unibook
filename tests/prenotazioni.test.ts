import { describe, expect, it } from "vitest";
import { alle, AULA_GIALLA, AULA_STUDIO_1, AULA_STUDIO_2, creaScenario, DURATA, F0, F1, F2, F3, LUNEDI, MARTEDI, SALETTA } from "./helpers";

describe("RF-010 – Creare una prenotazione", () => {
  it("RF-010 – con posti liberi crea una prenotazione CONFERMATA (201)", async () => {
    const s = creaScenario();
    const r = await s.come("studente1").post("/prenotazioni", { aulaId: AULA_STUDIO_1, data: MARTEDI, fascia: F1 });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ data: MARTEDI, fascia: F1, stato: "CONFERMATA", aula: { id: AULA_STUDIO_1 } });
    expect(r.body.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("RF-010 – con l'aula piena risponde 409 AULA_PIENA", async () => {
    const s = creaScenario();
    await s.prenota("studente1", SALETTA, MARTEDI, F1);
    await s.prenota("studente2", SALETTA, MARTEDI, F1);
    const r = await s.come("studente3").post("/prenotazioni", { aulaId: SALETTA, data: MARTEDI, fascia: F1 });
    expect(r.status).toBe(409);
    expect(r.body.codice).toBe("AULA_PIENA");
  });

  it("RF-010 – un'aula inesistente risponde 404 AULA_NON_TROVATA", async () => {
    const s = creaScenario();
    const r = await s.come("studente1").post("/prenotazioni", { aulaId: 999, data: MARTEDI, fascia: F1 });
    expect(r.status).toBe(404);
    expect(r.body.codice).toBe("AULA_NON_TROVATA");
  });
});

describe("RF-011 – Nessuna sovrapposizione", () => {
  it("RF-011 – la stessa fascia in un'altra aula è rifiutata con SOVRAPPOSIZIONE", async () => {
    const s = creaScenario();
    await s.prenota("studente1", AULA_STUDIO_1, MARTEDI, F1);
    const r = await s.come("studente1").post("/prenotazioni", { aulaId: AULA_GIALLA, data: MARTEDI, fascia: F1 });
    expect(r.status).toBe(409);
    expect(r.body.codice).toBe("SOVRAPPOSIZIONE");
  });
});

describe("RF-012 – Limite di prenotazioni attive", () => {
  it("RF-012 – la terza prenotazione attiva è rifiutata con LIMITE_PRENOTAZIONI", async () => {
    const s = creaScenario();
    await s.prenota("studente1", AULA_STUDIO_1, MARTEDI, F1);
    await s.prenota("studente1", AULA_STUDIO_1, MARTEDI, F2);
    const r = await s.come("studente1").post("/prenotazioni", { aulaId: AULA_STUDIO_1, data: MARTEDI, fascia: F3 });
    expect(r.status).toBe(409);
    expect(r.body.codice).toBe("LIMITE_PRENOTAZIONI");
  });

  it("RF-012 – una prenotazione CONCLUSA non conta nel limite", async () => {
    const s = creaScenario(alle(LUNEDI, F0, -10));
    const passata = await s.prenota("studente1", AULA_STUDIO_1, LUNEDI, F0);
    await s.prenota("studente1", AULA_STUDIO_1, MARTEDI, F1);

    s.orologio.imposta(alle(LUNEDI, F0, 5));
    await s.come("studente1").post(`/prenotazioni/${passata.id}/checkin`, { codice: s.codiceCheckin(AULA_STUDIO_1, LUNEDI) });
    s.orologio.imposta(alle(LUNEDI, F0, DURATA + 1));
    s.eseguiProcessi();
    expect(s.statoDi(passata.id)).toBe("CONCLUSA");

    const r = await s.come("studente1").post("/prenotazioni", { aulaId: AULA_STUDIO_1, data: MARTEDI, fascia: F2 });
    expect(r.status).toBe(201);
  });
});

describe("RF-013 – Anticipo massimo", () => {
  it("RF-013 – oltre 7 giorni risponde FUORI_FINESTRA", async () => {
    const s = creaScenario();
    const r = await s.come("studente1").post("/prenotazioni", { aulaId: AULA_STUDIO_1, data: "2026-12-15", fascia: F1 });
    expect(r.status).toBe(400);
    expect(r.body.codice).toBe("FUORI_FINESTRA");
  });

  it("RF-013 – esattamente 7 giorni dopo è ancora prenotabile", async () => {
    const s = creaScenario();
    const r = await s.come("studente1").post("/prenotazioni", { aulaId: AULA_STUDIO_1, data: "2026-12-14", fascia: F1 });
    expect(r.status).toBe(201);
  });

  it("RF-013 – una fascia già iniziata risponde FASCIA_INIZIATA", async () => {
    const s = creaScenario(alle(LUNEDI, F1, 30));
    const r = await s.come("studente1").post("/prenotazioni", { aulaId: AULA_STUDIO_1, data: LUNEDI, fascia: F1 });
    expect(r.status).toBe(400);
    expect(r.body.codice).toBe("FASCIA_INIZIATA");
  });

  it("RF-013 – la fascia successiva a quella in corso è prenotabile", async () => {
    const s = creaScenario(alle(LUNEDI, F1, 30));
    const r = await s.come("studente1").post("/prenotazioni", { aulaId: AULA_STUDIO_1, data: LUNEDI, fascia: F2 });
    expect(r.status).toBe(201);
  });
});

describe("RF-014 – Le mie prenotazioni", () => {
  it("RF-014 – ogni studente vede solo le proprie prenotazioni", async () => {
    const s = creaScenario();
    const mia = await s.prenota("studente1", AULA_STUDIO_1, MARTEDI, F1);
    await s.prenota("studente2", AULA_STUDIO_1, MARTEDI, F2);
    const r = await s.come("studente1").get("/prenotazioni/mie");
    expect(r.status).toBe(200);
    expect(r.body.map((p: { id: string }) => p.id)).toEqual([mia.id]);
  });

  it("RF-014 – un bibliotecario non ha \"mie prenotazioni\" (403)", async () => {
    const s = creaScenario();
    const r = await s.come("bibliotecario").get("/prenotazioni/mie");
    expect(r.status).toBe(403);
  });
});

describe("RF-018 – Notifiche", () => {
  it("RF-018 – alla creazione viene inviata un'email di conferma all'indirizzo dello studente", async () => {
    const s = creaScenario();
    await s.prenota("studente1", AULA_STUDIO_2, MARTEDI, F1);
    expect(s.notificatore.inviate).toHaveLength(1);
    expect(s.notificatore.inviate[0]).toMatchObject({ a: "studente1@unibook.example.org", oggetto: "Prenotazione confermata" });
  });
});
