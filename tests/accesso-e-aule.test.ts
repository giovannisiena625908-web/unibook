import { describe, expect, it } from "vitest";
import { FASCE } from "../src/config";
import { alle, AULA_STUDIO_2, creaScenario, DOMENICA, DURATA, F1, F2, F3, F4, LUNEDI, MARTEDI, SALETTA, ULTIMA } from "./helpers";

describe("RF-001 – Accesso", () => {
  it("RF-001 – senza autenticazione risponde 401 e nessun dato", async () => {
    const s = creaScenario();
    const r = await s.anonimo().get("/aule");
    expect(r.status).toBe(401);
    expect(r.body).toEqual({ codice: "NON_AUTENTICATO", messaggio: expect.any(String) });
  });

  it("RF-001 – un utente senza ruolo abilitato riceve 403 RUOLO_NON_ABILITATO", async () => {
    const s = creaScenario();
    const r = await s.come("ospite").get("/aule");
    expect(r.status).toBe(403);
    expect(r.body.codice).toBe("RUOLO_NON_ABILITATO");
  });
});

describe("RF-002 – Consultazione della disponibilità", () => {
  it("RF-002 – con capienza 20 e 5 prenotazioni la fascia mostra 15 posti liberi", async () => {
    const s = creaScenario();
    for (const u of ["studente1", "studente2", "studente3"] as const) await s.prenota(u, AULA_STUDIO_2, MARTEDI, F1);
    s.db
      .prepare(
        `INSERT INTO prenotazioni (id, studente_id, aula_id, data, fascia, stato, creata_il) VALUES
         ('00000000-0000-4000-8000-000000000001', 1, ?, ?, ?, 'CONFERMATA', 'x'),
         ('00000000-0000-4000-8000-000000000002', 2, ?, ?, ?, 'PRESENTE', 'x')`,
      )
      .run(AULA_STUDIO_2, MARTEDI, F1, AULA_STUDIO_2, MARTEDI, F1);

    const r = await s.come("studente1").get(`/aule/${AULA_STUDIO_2}/disponibilita?data=${MARTEDI}`);
    expect(r.status).toBe(200);
    expect(r.body.fasce.find((f: { fascia: string }) => f.fascia === F1).postiLiberi).toBe(15);
  });

  it("RF-002 – le fasce coinvolte da una chiusura risultano non prenotabili", async () => {
    const s = creaScenario();
    await s.come("bibliotecario").post(`/aule/${AULA_STUDIO_2}/chiusure`, {
      dal: alle(MARTEDI, F2),
      al: alle(MARTEDI, F3, DURATA),
      motivo: "Manutenzione impianto",
    });
    const r = await s.come("studente1").get(`/aule/${AULA_STUDIO_2}/disponibilita?data=${MARTEDI}`);
    const prenotabili = Object.fromEntries(r.body.fasce.map((f: { fascia: string; prenotabile: boolean }) => [f.fascia, f.prenotabile]));
    expect(prenotabili).toEqual(Object.fromEntries(FASCE.map((f) => [f, f !== F2 && f !== F3])));
  });

  it("RF-002 – mostra solo le aule attive", async () => {
    const s = creaScenario();
    await s.come("bibliotecario").patch(`/aule/${SALETTA}`, { stato: "CHIUSA" });
    const r = await s.come("studente1").get("/aule");
    expect(r.body.map((a: { id: number }) => a.id)).not.toContain(SALETTA);
  });
});

describe("RF-003 – Fasce orarie", () => {
  it("RF-003 – un orario diverso dall'inizio di una fascia è rifiutato con FASCIA_NON_VALIDA", async () => {
    const s = creaScenario();
    const r = await s.come("studente1").post("/prenotazioni", { aulaId: AULA_STUDIO_2, data: MARTEDI, fascia: "09:00" });
    expect(r.status).toBe(400);
    expect(r.body.codice).toBe("FASCIA_NON_VALIDA");
  });

  it("RF-003 – la domenica non è prenotabile", async () => {
    const s = creaScenario();
    const r = await s.come("studente1").post("/prenotazioni", { aulaId: AULA_STUDIO_2, data: DOMENICA, fascia: F1 });
    expect(r.status).toBe(400);
    expect(r.body.codice).toBe("GIORNO_NON_PRENOTABILE");
  });

  it("RF-003 – il sabato l'ultima fascia del giorno è prenotabile", async () => {
    const s = creaScenario();
    const r = await s.come("studente1").post("/prenotazioni", { aulaId: AULA_STUDIO_2, data: "2026-12-12", fascia: ULTIMA });
    expect(r.status).toBe(201);
  });
});

describe("RF-004 – Gestione delle aule", () => {
  it("RF-004 – uno studente non può creare aule", async () => {
    const s = creaScenario();
    const r = await s.come("studente1").post("/aule", { nome: "Nuova", sede: "Biblioteca Centrale", capienza: 10 });
    expect(r.status).toBe(403);
  });

  it("RF-004 – il bibliotecario crea un'aula", async () => {
    const s = creaScenario();
    const r = await s.come("bibliotecario").post("/aule", { nome: "Aula Verde", sede: "Polo Economia", capienza: 12 });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ nome: "Aula Verde", capienza: 12, stato: "ATTIVA" });
  });

  it("RF-004 – un'aula con prenotazioni future non può essere disattivata", async () => {
    const s = creaScenario();
    await s.prenota("studente1", AULA_STUDIO_2, MARTEDI, F1);
    const r = await s.come("bibliotecario").patch(`/aule/${AULA_STUDIO_2}`, { stato: "CHIUSA" });
    expect(r.status).toBe(409);
    expect(r.body.codice).toBe("AULA_CON_PRENOTAZIONI");
  });

  it("RF-004 – una riduzione di capienza sotto le prenotazioni esistenti è rifiutata e non modifica nulla", async () => {
    const s = creaScenario();
    for (const u of ["studente1", "studente2", "studente3"] as const) await s.prenota(u, AULA_STUDIO_2, MARTEDI, F1);
    const r = await s.come("bibliotecario").patch(`/aule/${AULA_STUDIO_2}`, { capienza: 2 });
    expect(r.status).toBe(409);
    expect(r.body.codice).toBe("CAPIENZA_INSUFFICIENTE");
    const aula = s.db.prepare("SELECT capienza FROM aule WHERE id = ?").get(AULA_STUDIO_2) as { capienza: number };
    expect(aula.capienza).toBe(20);
  });
});

describe("RF-005 – Chiusura straordinaria", () => {
  it("RF-005 – le prenotazioni coinvolte vengono annullate e ogni studente riceve una notifica", async () => {
    const s = creaScenario();
    const p1 = await s.prenota("studente1", AULA_STUDIO_2, MARTEDI, F2);
    const p2 = await s.prenota("studente2", AULA_STUDIO_2, MARTEDI, F2);
    const p3 = await s.prenota("studente3", AULA_STUDIO_2, MARTEDI, F3);
    const p4 = await s.prenota("studente1", AULA_STUDIO_2, MARTEDI, F3);
    const fuori = await s.prenota("studente2", AULA_STUDIO_2, MARTEDI, F4);
    const notificheIniziali = s.notificatore.inviate.length;

    const r = await s.come("bibliotecario").post(`/aule/${AULA_STUDIO_2}/chiusure`, {
      dal: alle(MARTEDI, F2),
      al: alle(MARTEDI, F3, DURATA),
      motivo: "Manutenzione impianto",
    });

    expect(r.status).toBe(201);
    expect(r.body.prenotazioniAnnullate).toBe(4);
    for (const p of [p1, p2, p3, p4]) expect(s.statoDi(p.id)).toBe("ANNULLATA_DA_SISTEMA");
    expect(s.statoDi(fuori.id)).toBe("CONFERMATA");
    expect(s.notificatore.inviate.length - notificheIniziali).toBe(4);
  });

  it("RF-005 – non si può prenotare una fascia chiusa", async () => {
    const s = creaScenario();
    await s.come("bibliotecario").post(`/aule/${AULA_STUDIO_2}/chiusure`, {
      dal: alle(MARTEDI, F2),
      al: alle(MARTEDI, F3, DURATA),
      motivo: "Manutenzione impianto",
    });
    const r = await s.come("studente1").post("/prenotazioni", { aulaId: AULA_STUDIO_2, data: MARTEDI, fascia: F3 });
    expect(r.status).toBe(409);
    expect(r.body.codice).toBe("AULA_CHIUSA");
  });

  it("RF-005 – l'anteprima conta le prenotazioni coinvolte senza modificarle", async () => {
    const s = creaScenario();
    const p = await s.prenota("studente1", AULA_STUDIO_2, MARTEDI, F2);
    const r = await s.come("bibliotecario").post(`/aule/${AULA_STUDIO_2}/chiusure`, {
      dal: alle(MARTEDI, F2),
      al: alle(MARTEDI, F2, DURATA),
      motivo: "Verifica",
      soloAnteprima: true,
    });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ anteprima: true, prenotazioniCoinvolte: 1 });
    expect(s.statoDi(p.id)).toBe("CONFERMATA");
  });
});

describe("Date di riferimento", () => {
  it("il 7 dicembre 2026 è un lunedì", () => {
    expect(new Date(`${LUNEDI}T12:00:00Z`).getUTCDay()).toBe(1);
  });
});
