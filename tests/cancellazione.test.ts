import { randomUUID } from "node:crypto";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { pseudonimo } from "../src/audit";
import { aggiungiGiorni } from "../src/tempo";
import {
  alle,
  AULA_GIALLA,
  AULA_STUDIO_1,
  AULA_STUDIO_2,
  creaScenario,
  DURATA,
  F1,
  F2,
  F3,
  LUNEDI,
  MARTEDI,
  type NomeUtente,
  SALETTA,
} from "./helpers";

const UUID_INESISTENTE = "00000000-0000-4000-8000-000000000099";
const ANTICIPO_CANCELLAZIONE_MINUTI = 60; // RF-022 (ANTICIPO_CANCELLAZIONE_MINUTI in src/config.ts)

/** Invia DELETE /prenotazioni/:id, facoltativamente come un utente demo (senza modificare tests/helpers.ts). */
function elimina(s: ReturnType<typeof creaScenario>, id: string, utente?: NomeUtente) {
  const req = request(s.app).delete(`/prenotazioni/${id}`);
  return utente ? req.set("X-Utente-Demo", utente) : req;
}

function inserisciNoShowStorico(s: ReturnType<typeof creaScenario>, username: NomeUtente, data: string, fascia: string) {
  const utente = s.db.prepare("SELECT id FROM utenti WHERE username = ?").get(username) as { id: number };
  s.db
    .prepare(
      `INSERT INTO prenotazioni (id, studente_id, aula_id, data, fascia, stato, creata_il)
       VALUES (?, ?, ?, ?, ?, 'NO_SHOW', ?)`,
    )
    .run(randomUUID(), utente.id, AULA_STUDIO_1, data, fascia, new Date().toISOString());
}

function contaNoShowUltimi30Giorni(s: ReturnType<typeof creaScenario>, username: NomeUtente, oggi: string): number {
  const utente = s.db.prepare("SELECT id FROM utenti WHERE username = ?").get(username) as { id: number };
  const riga = s.db
    .prepare(
      `SELECT COUNT(*) AS n FROM prenotazioni
       WHERE studente_id = ? AND stato = 'NO_SHOW' AND data BETWEEN ? AND ?`,
    )
    .get(utente.id, aggiungiGiorni(oggi, -30), oggi) as { n: number };
  return riga.n;
}

function contaAudit(s: ReturnType<typeof creaScenario>, tipo: string): number {
  return (s.db.prepare("SELECT COUNT(*) AS n FROM audit WHERE tipo = ?").get(tipo) as { n: number }).n;
}

describe("RF-022 – Esito positivo della cancellazione", () => {
  it("RF-022 (RF-002, RF-010, RF-014, ADR-002) – entro il termine risponde 200 con VistaPrenotazione, stato ANNULLATA_DA_STUDENTE e libera il posto", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -90));
    const p1 = await s.prenota("studente1", SALETTA, LUNEDI, F1);
    await s.prenota("studente2", SALETTA, LUNEDI, F1);

    const r = await elimina(s, p1.id, "studente1");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      id: p1.id,
      aula: { id: SALETTA, nome: "Saletta Silenzio", sede: "Biblioteca Centrale" },
      data: LUNEDI,
      fascia: F1,
      stato: "ANNULLATA_DA_STUDENTE",
    });
    expect(s.statoDi(p1.id)).toBe("ANNULLATA_DA_STUDENTE");

    // RF-014 / ADR-002 Decisione 1: la riga resta nello storico (non eliminata fisicamente).
    const mie = await s.come("studente1").get("/prenotazioni/mie");
    expect(mie.status).toBe(200);
    expect(mie.body).toContainEqual(expect.objectContaining({ id: p1.id, stato: "ANNULLATA_DA_STUDENTE" }));

    // RF-002: la disponibilità della fascia torna ad avere 1 posto libero.
    const disp = await s.come("studente3").get(`/aule/${SALETTA}/disponibilita?data=${LUNEDI}`);
    expect(disp.status).toBe(200);
    expect(disp.body.fasce.find((f: { fascia: string }) => f.fascia === F1).postiLiberi).toBe(1);

    // RF-010: un altro studente può prenotare il posto appena liberato.
    const nuova = await s.come("studente3").post("/prenotazioni", { aulaId: SALETTA, data: LUNEDI, fascia: F1 });
    expect(nuova.status).toBe(201);
  });
});

describe("RF-022 – Confine temporale al minuto in Europe/Rome", () => {
  it("RF-022 (RF-002, A-03, RNF-07) – esattamente 60 minuti prima dell'inizio (ora solare CET) risponde 200 e libera il posto", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -90));
    const p = await s.prenota("studente1", SALETTA, LUNEDI, F1);
    await s.prenota("studente2", SALETTA, LUNEDI, F1);

    s.orologio.imposta(alle(LUNEDI, F1, -ANTICIPO_CANCELLAZIONE_MINUTI));
    expect(s.orologio.adesso().toISOString()).toBe("2026-12-07T08:00:00.000Z");

    const r = await elimina(s, p.id, "studente1");
    expect(r.status).toBe(200);
    expect(r.body.stato).toBe("ANNULLATA_DA_STUDENTE");
    expect(s.statoDi(p.id)).toBe("ANNULLATA_DA_STUDENTE");

    const disp = await s.come("studente3").get(`/aule/${SALETTA}/disponibilita?data=${LUNEDI}`);
    expect(disp.body.fasce.find((f: { fascia: string }) => f.fascia === F1).postiLiberi).toBe(1);
  });

  it("RF-022 (A-03, RNF-07) – 59 minuti prima dell'inizio (ora solare CET) risponde 409 CANCELLAZIONE_TARDIVA senza cambiare stato", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -90));
    const p = await s.prenota("studente1", SALETTA, LUNEDI, F1);

    s.orologio.imposta(alle(LUNEDI, F1, -(ANTICIPO_CANCELLAZIONE_MINUTI - 1)));
    expect(s.orologio.adesso().toISOString()).toBe("2026-12-07T08:01:00.000Z");

    const r = await elimina(s, p.id, "studente1");
    expect(r.status).toBe(409);
    expect(r.body).toEqual({ codice: "CANCELLAZIONE_TARDIVA", messaggio: expect.any(String) });
    expect(s.statoDi(p.id)).toBe("CONFERMATA");
  });

  it("RF-022 (A-03, RNF-07) – rispetta il fuso Europe/Rome anche in ora legale estiva (CEST, UTC+2)", async () => {
    const LUNEDI_ESTIVO = "2026-06-15";
    const s = creaScenario(alle(LUNEDI_ESTIVO, F1, -90));
    const p1 = await s.prenota("studente1", AULA_STUDIO_1, LUNEDI_ESTIVO, F1);
    const p2 = await s.prenota("studente2", AULA_STUDIO_1, LUNEDI_ESTIVO, F1);

    // 09:00 CEST = 07:00Z -> esattamente 60 min prima delle 10:00 CEST -> 200
    s.orologio.imposta(alle(LUNEDI_ESTIVO, F1, -ANTICIPO_CANCELLAZIONE_MINUTI));
    expect(s.orologio.adesso().toISOString()).toBe("2026-06-15T07:00:00.000Z");
    const ok = await elimina(s, p1.id, "studente1");
    expect(ok.status).toBe(200);
    expect(ok.body.stato).toBe("ANNULLATA_DA_STUDENTE");

    // 09:01 CEST = 07:01Z -> 59 min prima delle 10:00 CEST -> 409 CANCELLAZIONE_TARDIVA
    s.orologio.imposta(alle(LUNEDI_ESTIVO, F1, -(ANTICIPO_CANCELLAZIONE_MINUTI - 1)));
    expect(s.orologio.adesso().toISOString()).toBe("2026-06-15T07:01:00.000Z");
    const tardiva = await elimina(s, p2.id, "studente2");
    expect(tardiva.status).toBe(409);
    expect(tardiva.body.codice).toBe("CANCELLAZIONE_TARDIVA");
    expect(s.statoDi(p2.id)).toBe("CONFERMATA");
  });

  it("RF-022 (RF-016) – prenotazione ancora CONFERMATA oltre l'inizio fascia (prima del job RF-016) risponde 409 CANCELLAZIONE_TARDIVA", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -90));
    const p = await s.prenota("studente1", SALETTA, LUNEDI, F1);

    s.orologio.imposta(alle(LUNEDI, F1, 20));
    expect(s.statoDi(p.id)).toBe("CONFERMATA");

    const r = await elimina(s, p.id, "studente1");
    expect(r.status).toBe(409);
    expect(r.body).toEqual({ codice: "CANCELLAZIONE_TARDIVA", messaggio: expect.any(String) });
    expect(s.statoDi(p.id)).toBe("CONFERMATA");
  });
});

describe("RF-022 – Precedenza dei controlli: esistenza e proprietà (RS-03.2)", () => {
  it("RF-022 (RS-03.2) – prenotazione altrui, inesistente e id malformato rispondono 404 PRENOTAZIONE_NON_TROVATA identici byte per byte", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -90));
    const pAltruiConfermata = await s.prenota("studente1", AULA_STUDIO_1, LUNEDI, F1);

    const rInesistente = await elimina(s, UUID_INESISTENTE, "studente2");
    const rMalformato = await elimina(s, "non-un-uuid", "studente2");
    const rAltrui = await elimina(s, pAltruiConfermata.id, "studente2");

    for (const r of [rInesistente, rMalformato, rAltrui]) {
      expect(r.status).toBe(404);
      expect(r.body.codice).toBe("PRENOTAZIONE_NON_TROVATA");
    }
    expect(Buffer.from(rMalformato.text)).toEqual(Buffer.from(rInesistente.text));
    expect(Buffer.from(rAltrui.text)).toEqual(Buffer.from(rInesistente.text));
    expect(s.statoDi(pAltruiConfermata.id)).toBe("CONFERMATA");
  });

  it("RF-022 (RS-03.2) – proprietà ha precedenza su stato e termine: prenotazione altrui PRESENTE o tardiva risponde 404 identica byte per byte", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -90));
    const pAltruiPresente = await s.prenota("studente1", AULA_STUDIO_1, LUNEDI, F1);
    const pAltruiTardiva = await s.prenota("studente1", AULA_STUDIO_2, LUNEDI, F2);

    // Porta pAltruiPresente in PRESENTE prima della richiesta di studente2.
    s.orologio.imposta(alle(LUNEDI, F1, 5));
    const ci = await s.come("studente1").post(`/prenotazioni/${pAltruiPresente.id}/checkin`, {
      codice: s.codiceCheckin(AULA_STUDIO_1, LUNEDI),
    });
    expect(ci.status).toBe(200);
    expect(s.statoDi(pAltruiPresente.id)).toBe("PRESENTE");

    const rInesistente = await elimina(s, UUID_INESISTENTE, "studente2");
    const rPresente = await elimina(s, pAltruiPresente.id, "studente2");

    // Sposta l'orologio a -59 min rispetto a F2 (oltre il termine di cancellazione, ma ancora CONFERMATA).
    s.orologio.imposta(alle(LUNEDI, F2, -59));
    const rTardiva = await elimina(s, pAltruiTardiva.id, "studente2");

    for (const r of [rInesistente, rPresente, rTardiva]) {
      expect(r.status).toBe(404);
      expect(r.body.codice).toBe("PRENOTAZIONE_NON_TROVATA");
    }
    expect(Buffer.from(rPresente.text)).toEqual(Buffer.from(rInesistente.text));
    expect(Buffer.from(rTardiva.text)).toEqual(Buffer.from(rInesistente.text));
    expect(s.statoDi(pAltruiPresente.id)).toBe("PRESENTE");
    expect(s.statoDi(pAltruiTardiva.id)).toBe("CONFERMATA");
  });
});

describe("RF-022 – Stato non valido e non-idempotenza (ADR-002)", () => {
  it("RF-022 (ADR-002) – prenotazione in stato PRESENTE risponde 409 STATO_NON_VALIDO senza cambiare stato", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -90));
    const p = await s.prenota("studente1", AULA_STUDIO_1, LUNEDI, F1);
    s.orologio.imposta(alle(LUNEDI, F1, 5));
    await s.come("studente1").post(`/prenotazioni/${p.id}/checkin`, { codice: s.codiceCheckin(AULA_STUDIO_1, LUNEDI) });
    expect(s.statoDi(p.id)).toBe("PRESENTE");

    const r = await elimina(s, p.id, "studente1");
    expect(r.status).toBe(409);
    expect(r.body.codice).toBe("STATO_NON_VALIDO");
    expect(s.statoDi(p.id)).toBe("PRESENTE");
  });

  it("RF-022 (ADR-002) – prenotazione in stato NO_SHOW risponde 409 STATO_NON_VALIDO senza cambiare stato", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -90));
    const p = await s.prenota("studente1", AULA_STUDIO_1, LUNEDI, F1);
    s.orologio.imposta(alle(LUNEDI, F1, 20));
    s.eseguiProcessi();
    expect(s.statoDi(p.id)).toBe("NO_SHOW");

    const r = await elimina(s, p.id, "studente1");
    expect(r.status).toBe(409);
    expect(r.body.codice).toBe("STATO_NON_VALIDO");
    expect(s.statoDi(p.id)).toBe("NO_SHOW");
  });

  it("RF-022 (ADR-002) – prenotazione in stato ANNULLATA_DA_SISTEMA risponde 409 STATO_NON_VALIDO senza cambiare stato", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -90));
    const p = await s.prenota("studente1", AULA_STUDIO_2, MARTEDI, F2);
    await s.come("bibliotecario").post(`/aule/${AULA_STUDIO_2}/chiusure`, {
      dal: alle(MARTEDI, F2),
      al: alle(MARTEDI, F2, DURATA),
      motivo: "Manutenzione impianto",
    });
    expect(s.statoDi(p.id)).toBe("ANNULLATA_DA_SISTEMA");

    const r = await elimina(s, p.id, "studente1");
    expect(r.status).toBe(409);
    expect(r.body.codice).toBe("STATO_NON_VALIDO");
    expect(s.statoDi(p.id)).toBe("ANNULLATA_DA_SISTEMA");
  });

  it("RF-022 (ADR-002) – prenotazione in stato CONCLUSA risponde 409 STATO_NON_VALIDO senza cambiare stato", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -90));
    const p = await s.prenota("studente1", AULA_STUDIO_1, LUNEDI, F1);
    s.orologio.imposta(alle(LUNEDI, F1, 5));
    await s.come("studente1").post(`/prenotazioni/${p.id}/checkin`, { codice: s.codiceCheckin(AULA_STUDIO_1, LUNEDI) });
    s.orologio.imposta(alle(LUNEDI, F1, DURATA));
    s.eseguiProcessi();
    expect(s.statoDi(p.id)).toBe("CONCLUSA");

    const r = await elimina(s, p.id, "studente1");
    expect(r.status).toBe(409);
    expect(r.body.codice).toBe("STATO_NON_VALIDO");
    expect(s.statoDi(p.id)).toBe("CONCLUSA");
  });

  it("RF-022 (ADR-002) – seconda DELETE su prenotazione già ANNULLATA_DA_STUDENTE risponde 409 STATO_NON_VALIDO (non-idempotenza)", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -90));
    const p = await s.prenota("studente1", AULA_STUDIO_1, LUNEDI, F1);

    const prima = await elimina(s, p.id, "studente1");
    expect(prima.status).toBe(200);
    expect(s.statoDi(p.id)).toBe("ANNULLATA_DA_STUDENTE");

    const seconda = await elimina(s, p.id, "studente1");
    expect(seconda.status).toBe(409);
    expect(seconda.body.codice).toBe("STATO_NON_VALIDO");
    expect(s.statoDi(p.id)).toBe("ANNULLATA_DA_STUDENTE");
    expect(contaAudit(s, "PRENOTAZIONE_ANNULLATA")).toBe(1);
  });
});

describe("RF-022 – Autenticazione e autorizzazione per ruolo (RF-001, RS-02)", () => {
  it("RF-022 (RF-001) – utente non autenticato riceve 401 NON_AUTENTICATO e stato invariato", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -90));
    const p = await s.prenota("studente1", AULA_STUDIO_1, LUNEDI, F1);

    const r = await elimina(s, p.id);
    expect(r.status).toBe(401);
    expect(r.body).toEqual({ codice: "NON_AUTENTICATO", messaggio: expect.any(String) });
    expect(s.statoDi(p.id)).toBe("CONFERMATA");
  });

  it("RF-022 (RF-001) – utente senza ruolo abilitato riceve 403 RUOLO_NON_ABILITATO e stato invariato", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -90));
    const p = await s.prenota("studente1", AULA_STUDIO_1, LUNEDI, F1);

    const r = await elimina(s, p.id, "ospite");
    expect(r.status).toBe(403);
    expect(r.body.codice).toBe("RUOLO_NON_ABILITATO");
    expect(s.statoDi(p.id)).toBe("CONFERMATA");
  });

  it("RF-022 (RS-02) – BIBLIOTECARIO riceve 403 ACCESSO_NEGATO e non cancella per conto dello studente", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -90));
    const p = await s.prenota("studente1", AULA_STUDIO_1, LUNEDI, F1);

    const r = await elimina(s, p.id, "bibliotecario");
    expect(r.status).toBe(403);
    expect(r.body.codice).toBe("ACCESSO_NEGATO");
    expect(s.statoDi(p.id)).toBe("CONFERMATA");
  });

  it("RF-022 (RS-02) – ADMIN riceve 403 ACCESSO_NEGATO e stato invariato", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -90));
    const p = await s.prenota("studente1", AULA_STUDIO_1, LUNEDI, F1);

    const r = await elimina(s, p.id, "admin");
    expect(r.status).toBe(403);
    expect(r.body.codice).toBe("ACCESSO_NEGATO");
    expect(s.statoDi(p.id)).toBe("CONFERMATA");
  });
});

describe("RF-022 – Audit e privacy (RS-09)", () => {
  it("RF-022 (RS-09) – registra evento PRENOTAZIONE_ANNULLATA con utente pseudonimizzato e senza dati personali in chiaro", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -90));
    const p = await s.prenota("studente1", AULA_STUDIO_1, LUNEDI, F1);

    const r = await elimina(s, p.id, "studente1");
    expect(r.status).toBe(200);

    const eventi = s.db
      .prepare("SELECT quando, tipo, utente_hash, esito, correlazione, dettaglio FROM audit WHERE tipo = 'PRENOTAZIONE_ANNULLATA'")
      .all() as { quando: string; tipo: string; utente_hash: string; esito: string; correlazione: string; dettaglio: string | null }[];

    expect(eventi).toHaveLength(1);
    expect(eventi[0]).toMatchObject({
      tipo: "PRENOTAZIONE_ANNULLATA",
      utente_hash: pseudonimo("demo-studente1"),
      esito: "OK",
      correlazione: r.headers["x-correlation-id"],
    });
    expect(eventi[0].quando).toBeTruthy();

    const serializzato = JSON.stringify(eventi[0]);
    expect(serializzato).not.toMatch(/demo-studente1|studente1|Studente Uno|D000001|example\.org/);
    expect(s.log.righe.join("\n")).not.toMatch(/demo-studente1|studente1|Studente Uno|D000001|example\.org/);
  });
});

describe("RF-022 – Concorrenza (RS-10.3, ADR-001)", () => {
  it("RF-022 (RS-10.3, TS-08, ADR-001) – due DELETE simultanee sulla stessa prenotazione danno una sola 200 (1 evento audit) e una 409 STATO_NON_VALIDO", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -90));
    const p = await s.prenota("studente1", AULA_STUDIO_1, LUNEDI, F1);

    const [a, b] = await Promise.all([elimina(s, p.id, "studente1"), elimina(s, p.id, "studente1")]);

    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const ok = a.status === 200 ? a : b;
    const conflitto = a.status === 409 ? a : b;

    expect(ok.body.stato).toBe("ANNULLATA_DA_STUDENTE");
    expect(conflitto.body.codice).toBe("STATO_NON_VALIDO");
    expect(s.statoDi(p.id)).toBe("ANNULLATA_DA_STUDENTE");
    expect(contaAudit(s, "PRENOTAZIONE_ANNULLATA")).toBe(1);
  });
});

describe("RF-022 – Effetti collegati e decisioni ADR-002", () => {
  it("RF-022 (RF-018, ADR-002) – la cancellazione non invia alcuna notifica email in NotificatoreInMemoria", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -90));
    const p = await s.prenota("studente1", AULA_STUDIO_2, LUNEDI, F1);
    const notifichePrima = s.notificatore.inviate.length;

    const r = await elimina(s, p.id, "studente1");
    expect(r.status).toBe(200);
    expect(s.notificatore.inviate).toHaveLength(notifichePrima);
  });

  it("RF-022 (RF-017, ADR-002) – il promemoria RF-017 al minuto -60 non viene inviato se la prenotazione è già ANNULLATA_DA_STUDENTE", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -90));
    const p = await s.prenota("studente1", AULA_STUDIO_2, LUNEDI, F1);
    const r = await elimina(s, p.id, "studente1");
    expect(r.status).toBe(200);

    s.orologio.imposta(alle(LUNEDI, F1, -60));
    const esito = s.eseguiProcessi();
    expect(esito.promemoria).toBe(0);
    expect(s.notificatore.inviate.some((n) => n.oggetto === "Promemoria prenotazione")).toBe(false);
  });

  it("RF-022 (RF-021) – una prenotazione ANNULLATA_DA_STUDENTE non diventa no-show e non conta nel conteggio no-show degli ultimi 30 giorni", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -90));
    inserisciNoShowStorico(s, "studente1", aggiungiGiorni(LUNEDI, -10), F1);
    inserisciNoShowStorico(s, "studente1", aggiungiGiorni(LUNEDI, -5), F2);

    const p = await s.prenota("studente1", AULA_STUDIO_1, LUNEDI, F1);
    const del = await elimina(s, p.id, "studente1");
    expect(del.status).toBe(200);

    s.orologio.imposta(alle(LUNEDI, F1, 20));
    const esito = s.eseguiProcessi();

    expect(esito.noShow).toBe(0);
    expect(s.statoDi(p.id)).toBe("ANNULLATA_DA_STUDENTE");
    expect(contaNoShowUltimi30Giorni(s, "studente1", LUNEDI)).toBe(2);

    const nuova = await s.come("studente1").post("/prenotazioni", { aulaId: AULA_STUDIO_1, data: MARTEDI, fascia: F1 });
    expect(nuova.status).toBe(201);
  });

  it("RF-022 (RF-021) – una penalità attiva (3 no-show in 30 giorni) non blocca la DELETE di una prenotazione già esistente", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -90));
    inserisciNoShowStorico(s, "studente1", aggiungiGiorni(LUNEDI, -10), F1);
    inserisciNoShowStorico(s, "studente1", aggiungiGiorni(LUNEDI, -5), F2);

    const daScadere = await s.prenota("studente1", AULA_STUDIO_1, LUNEDI, F1);
    const daCancellare = await s.prenota("studente1", AULA_STUDIO_1, MARTEDI, F2);

    // Il terzo no-show negli ultimi 30 giorni fa scattare la finestra di penalità RF-021.
    s.orologio.imposta(alle(LUNEDI, F1, 20));
    s.eseguiProcessi();
    expect(s.statoDi(daScadere.id)).toBe("NO_SHOW");
    expect(contaNoShowUltimi30Giorni(s, "studente1", LUNEDI)).toBe(3);

    const r = await elimina(s, daCancellare.id, "studente1");
    expect(r.status).toBe(200);
    expect(r.body.stato).toBe("ANNULLATA_DA_STUDENTE");
    expect(s.statoDi(daCancellare.id)).toBe("ANNULLATA_DA_STUDENTE");
  });

  it("RF-022 (RF-012) – la prenotazione ANNULLATA_DA_STUDENTE libera uno slot dal limite di prenotazioni attive", async () => {
    const s = creaScenario();
    const p1 = await s.prenota("studente1", AULA_STUDIO_1, MARTEDI, F1);
    await s.prenota("studente1", AULA_STUDIO_1, MARTEDI, F2);

    const bloccata = await s.come("studente1").post("/prenotazioni", { aulaId: AULA_STUDIO_1, data: MARTEDI, fascia: F3 });
    expect(bloccata.status).toBe(409);
    expect(bloccata.body.codice).toBe("LIMITE_PRENOTAZIONI");

    const del = await elimina(s, p1.id, "studente1");
    expect(del.status).toBe(200);

    const terza = await s.come("studente1").post("/prenotazioni", { aulaId: AULA_STUDIO_1, data: MARTEDI, fascia: F3 });
    expect(terza.status).toBe(201);
  });

  it("RF-022 (RF-011) – dopo la cancellazione lo studente può riprenotare la stessa data e fascia oraria", async () => {
    const s = creaScenario();
    const p = await s.prenota("studente1", AULA_STUDIO_1, MARTEDI, F1);

    const sovrapposta = await s.come("studente1").post("/prenotazioni", { aulaId: AULA_GIALLA, data: MARTEDI, fascia: F1 });
    expect(sovrapposta.status).toBe(409);
    expect(sovrapposta.body.codice).toBe("SOVRAPPOSIZIONE");

    const del = await elimina(s, p.id, "studente1");
    expect(del.status).toBe(200);

    const riprenotata = await s.come("studente1").post("/prenotazioni", { aulaId: AULA_GIALLA, data: MARTEDI, fascia: F1 });
    expect(riprenotata.status).toBe(201);
    expect(riprenotata.body.stato).toBe("CONFERMATA");
  });

  it("RF-022 (RF-005, ADR-002) – una chiusura straordinaria successiva non sovrascrive lo stato ANNULLATA_DA_STUDENTE", async () => {
    const s = creaScenario();
    const annullata = await s.prenota("studente1", AULA_STUDIO_2, MARTEDI, F2);
    const attiva = await s.prenota("studente2", AULA_STUDIO_2, MARTEDI, F2);

    const del = await elimina(s, annullata.id, "studente1");
    expect(del.status).toBe(200);
    const notifichePrima = s.notificatore.inviate.length;

    const chiusura = await s.come("bibliotecario").post(`/aule/${AULA_STUDIO_2}/chiusure`, {
      dal: alle(MARTEDI, F2),
      al: alle(MARTEDI, F2, DURATA),
      motivo: "Manutenzione straordinaria",
    });

    expect(chiusura.status).toBe(201);
    expect(chiusura.body.prenotazioniAnnullate).toBe(1);
    expect(s.statoDi(annullata.id)).toBe("ANNULLATA_DA_STUDENTE");
    expect(s.statoDi(attiva.id)).toBe("ANNULLATA_DA_SISTEMA");
    expect(s.notificatore.inviate.length - notifichePrima).toBe(1);
    expect(s.notificatore.inviate.at(-1)?.a).toBe("studente2@unibook.example.org");
  });

  it("RF-022 (ADR-002) – cancellazioni valide ripetute anche al limite -60 minuti riescono senza blocchi o penalità", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -60));

    for (let i = 0; i < 4; i++) {
      const p = await s.prenota("studente1", AULA_STUDIO_1, LUNEDI, F1);
      const del = await elimina(s, p.id, "studente1");
      expect(del.status).toBe(200);
      expect(del.body.stato).toBe("ANNULLATA_DA_STUDENTE");
    }

    expect(contaAudit(s, "PRENOTAZIONE_ANNULLATA")).toBe(4);
    const ulteriore = await s.come("studente1").post("/prenotazioni", { aulaId: AULA_STUDIO_1, data: LUNEDI, fascia: F1 });
    expect(ulteriore.status).toBe(201);
  });
});
