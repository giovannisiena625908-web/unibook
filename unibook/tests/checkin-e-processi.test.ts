import { describe, expect, it } from "vitest";
import { alle, AULA_STUDIO_2, creaScenario, DURATA, F1, LUNEDI, SALETTA } from "./helpers";

describe("RF-015 – Check-in", () => {
  it("RF-015 – 10 minuti dopo l'inizio, con il codice corretto, la prenotazione diventa PRESENTE", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -60));
    const p = await s.prenota("studente1", AULA_STUDIO_2, LUNEDI, F1);
    s.orologio.imposta(alle(LUNEDI, F1, 10));
    const r = await s.come("studente1").post(`/prenotazioni/${p.id}/checkin`, { codice: s.codiceCheckin(AULA_STUDIO_2, LUNEDI) });
    expect(r.status).toBe(200);
    expect(r.body.stato).toBe("PRESENTE");
  });

  it("RF-015 – 20 minuti dopo l'inizio il check-in è scaduto (CHECKIN_SCADUTO)", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -60));
    const p = await s.prenota("studente1", AULA_STUDIO_2, LUNEDI, F1);
    s.orologio.imposta(alle(LUNEDI, F1, 20));
    const r = await s.come("studente1").post(`/prenotazioni/${p.id}/checkin`, { codice: s.codiceCheckin(AULA_STUDIO_2, LUNEDI) });
    expect(r.status).toBe(409);
    expect(r.body.codice).toBe("CHECKIN_SCADUTO");
  });

  it("RF-015 – più di 15 minuti prima dell'inizio il check-in non è ancora aperto", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -60));
    const p = await s.prenota("studente1", AULA_STUDIO_2, LUNEDI, F1);
    s.orologio.imposta(alle(LUNEDI, F1, -20));
    const r = await s.come("studente1").post(`/prenotazioni/${p.id}/checkin`, { codice: s.codiceCheckin(AULA_STUDIO_2, LUNEDI) });
    expect(r.status).toBe(409);
    expect(r.body.codice).toBe("CHECKIN_NON_APERTO");
  });

  it("RF-015 – un codice errato è rifiutato con CODICE_ERRATO", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -60));
    const p = await s.prenota("studente1", AULA_STUDIO_2, LUNEDI, F1);
    s.orologio.imposta(alle(LUNEDI, F1, 5));
    const r = await s.come("studente1").post(`/prenotazioni/${p.id}/checkin`, { codice: "ZZZZZZ" });
    expect(r.status).toBe(400);
    expect(r.body.codice).toBe("CODICE_ERRATO");
  });

  it("RF-015 – dopo 5 codici errati in 10 minuti il check-in è bloccato per 10 minuti, anche con il codice giusto", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -60));
    const p = await s.prenota("studente1", AULA_STUDIO_2, LUNEDI, F1);
    const giusto = s.codiceCheckin(AULA_STUDIO_2, LUNEDI);
    s.orologio.imposta(alle(LUNEDI, F1, -10));
    for (let i = 0; i < 5; i++) {
      await s.come("studente1").post(`/prenotazioni/${p.id}/checkin`, { codice: "ZZZZZZ" });
      s.orologio.avanzaMinuti(1);
    }
    const bloccato = await s.come("studente1").post(`/prenotazioni/${p.id}/checkin`, { codice: giusto });
    expect(bloccato.status).toBe(429);
    expect(bloccato.body.codice).toBe("CHECKIN_BLOCCATO");

    const audit = s.db.prepare("SELECT COUNT(*) AS n FROM audit WHERE tipo = 'CHECKIN_BLOCCATO'").get() as { n: number };
    expect(audit.n).toBe(1);
  });
});

describe("RF-016 – Scadenza delle prenotazioni non confermate", () => {
  it("RF-016 – senza check-in, 20 minuti dopo l'inizio la prenotazione diventa NO_SHOW e libera il posto", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -60));
    const p = await s.prenota("studente1", SALETTA, LUNEDI, F1);
    await s.prenota("studente2", SALETTA, LUNEDI, F1);

    s.orologio.imposta(alle(LUNEDI, F1, 20));
    const esito = s.eseguiProcessi();

    expect(esito.noShow).toBe(2);
    expect(s.statoDi(p.id)).toBe("NO_SHOW");
    const r = await s.come("studente3").get(`/aule/${SALETTA}/disponibilita?data=${LUNEDI}`);
    expect(r.body.fasce.find((f: { fascia: string }) => f.fascia === F1).postiLiberi).toBe(2);
  });

  it("RF-016 – 15 minuti dopo l'inizio la prenotazione è ancora CONFERMATA (tolleranza)", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -60));
    const p = await s.prenota("studente1", SALETTA, LUNEDI, F1);
    s.orologio.imposta(alle(LUNEDI, F1, 15));
    s.eseguiProcessi();
    expect(s.statoDi(p.id)).toBe("CONFERMATA");
  });

  it("una prenotazione PRESENTE diventa CONCLUSA a fine fascia", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -60));
    const p = await s.prenota("studente1", SALETTA, LUNEDI, F1);
    s.orologio.imposta(alle(LUNEDI, F1));
    await s.come("studente1").post(`/prenotazioni/${p.id}/checkin`, { codice: s.codiceCheckin(SALETTA, LUNEDI) });
    s.orologio.imposta(alle(LUNEDI, F1, DURATA));
    s.eseguiProcessi();
    expect(s.statoDi(p.id)).toBe("CONCLUSA");
  });
});

describe("RF-017 – Promemoria", () => {
  it("RF-017 – il promemoria parte 60 minuti prima, una sola volta", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -90));
    await s.prenota("studente1", AULA_STUDIO_2, LUNEDI, F1);
    s.orologio.imposta(alle(LUNEDI, F1, -65));
    expect(s.eseguiProcessi().promemoria).toBe(0);
    s.orologio.imposta(alle(LUNEDI, F1, -60));
    expect(s.eseguiProcessi().promemoria).toBe(1);
    s.orologio.imposta(alle(LUNEDI, F1, -55));
    expect(s.eseguiProcessi().promemoria).toBe(0);
    expect(s.notificatore.inviate.at(-1)?.oggetto).toBe("Promemoria prenotazione");
  });
});
