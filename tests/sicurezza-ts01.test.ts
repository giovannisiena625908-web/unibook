import { describe, expect, it } from "vitest";
import type request from "supertest";
import { pseudonimo } from "../src/audit";
import { alle, AULA_STUDIO_2, creaScenario, F1, LUNEDI, type NomeUtente } from "./helpers";

const UUID_INESISTENTE = "00000000-0000-4000-8000-000000000099";

interface RigaAudit {
  quando: string;
  tipo: string;
  utente_hash: string | null;
  esito: string;
  correlazione: string | null;
  dettaglio: string | null;
}

function eventiRisorsaAltrui(s: ReturnType<typeof creaScenario>): RigaAudit[] {
  return s.db
    .prepare("SELECT quando, tipo, utente_hash, esito, correlazione, dettaglio FROM audit WHERE tipo = 'RISORSA_ALTRUI_RICHIESTA' ORDER BY id")
    .all() as RigaAudit[];
}

function tentativiErrati(s: ReturnType<typeof creaScenario>, prenotazioneId: string): number {
  return (
    s.db.prepare("SELECT COUNT(*) AS n FROM tentativi_checkin_errati WHERE prenotazione_id = ?").get(prenotazioneId) as { n: number }
  ).n;
}

function verifica404Identico(risposta: request.Response, riferimento: request.Response) {
  expect(risposta.status).toBe(404);
  expect(risposta.body.codice).toBe("PRENOTAZIONE_NON_TROVATA");
  expect(Buffer.from(risposta.text)).toEqual(Buffer.from(riferimento.text));
}

function verificaAuditRisorsaAltrui(
  evento: RigaAudit,
  params: {
    utente: NomeUtente;
    prenotazioneId: string;
    correlazione: string | undefined;
    codiceSegreto?: string;
    righeLog: string[];
  },
) {
  expect(evento.quando).toBeTruthy();
  expect(evento).toMatchObject({
    tipo: "RISORSA_ALTRUI_RICHIESTA",
    utente_hash: pseudonimo(`demo-${params.utente}`),
    esito: "NEGATO",
    correlazione: params.correlazione,
  });

  const dettaglio = evento.dettaglio ? (JSON.parse(evento.dettaglio) as Record<string, unknown>) : {};
  expect(dettaglio).toMatchObject({ prenotazioneId: params.prenotazioneId });

  const serializzato = JSON.stringify(evento);
  const tuttoLog = params.righeLog.join("\n");
  const datiPersonali = /demo-studente|studente[123]|Studente (Uno|Due|Tre)|D00000[123]|example\.org/;
  expect(serializzato).not.toMatch(datiPersonali);
  expect(tuttoLog).not.toMatch(datiPersonali);
  if (params.codiceSegreto) {
    expect(serializzato).not.toContain(params.codiceSegreto);
    expect(tuttoLog).not.toContain(params.codiceSegreto);
  }
}

describe("TS-01 / RS-03.2 – Autorizzazione oggetto su eseguiCheckin (RF-015)", () => {
  it("TS-01 / RS-03.2 (RS-09) – check-in su prenotazione altrui con codice valido risponde 404 identico byte per byte, non altera lo stato e registra audit senza dati personali", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -60));
    const p = await s.prenota("studente1", AULA_STUDIO_2, LUNEDI, F1);
    const codice = s.codiceCheckin(AULA_STUDIO_2, LUNEDI);
    s.orologio.imposta(alle(LUNEDI, F1, 5));

    const rInesistente = await s.come("studente2").post(`/prenotazioni/${UUID_INESISTENTE}/checkin`, { codice });
    const rMalformato = await s.come("studente2").post("/prenotazioni/non-un-uuid/checkin", { codice });
    expect(rInesistente.status).toBe(404);
    expect(rInesistente.body.codice).toBe("PRENOTAZIONE_NON_TROVATA");
    verifica404Identico(rMalformato, rInesistente);
    expect(eventiRisorsaAltrui(s)).toHaveLength(0);

    const rAltrui = await s.come("studente2").post(`/prenotazioni/${p.id}/checkin`, { codice });

    verifica404Identico(rAltrui, rInesistente);
    expect(s.statoDi(p.id)).toBe("CONFERMATA");

    const eventi = eventiRisorsaAltrui(s);
    expect(eventi).toHaveLength(1);
    verificaAuditRisorsaAltrui(eventi[0], {
      utente: "studente2",
      prenotazioneId: p.id,
      correlazione: rAltrui.headers["x-correlation-id"],
      codiceSegreto: codice,
      righeLog: s.log.righe,
    });
  });

  it("TS-01 / RS-03.2 (RS-10.2, RS-09) – codici errati inviati da un altro studente non registrano tentativi né bloccano il proprietario", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -60));
    const p = await s.prenota("studente1", AULA_STUDIO_2, LUNEDI, F1);
    const codiceGiusto = s.codiceCheckin(AULA_STUDIO_2, LUNEDI);
    s.orologio.imposta(alle(LUNEDI, F1, 5));

    const rInesistente = await s.come("studente2").post(`/prenotazioni/${UUID_INESISTENTE}/checkin`, { codice: "ZZZZZZ" });

    for (let i = 0; i < 6; i++) {
      const r = await s.come("studente2").post(`/prenotazioni/${p.id}/checkin`, { codice: "ZZZZZZ" });
      verifica404Identico(r, rInesistente);
    }

    expect(s.statoDi(p.id)).toBe("CONFERMATA");
    expect(tentativiErrati(s, p.id)).toBe(0);
    expect((s.db.prepare("SELECT COUNT(*) AS n FROM audit WHERE tipo = 'CHECKIN_BLOCCATO'").get() as { n: number }).n).toBe(0);

    const eventi = eventiRisorsaAltrui(s);
    expect(eventi).toHaveLength(6);
    verificaAuditRisorsaAltrui(eventi[0], {
      utente: "studente2",
      prenotazioneId: p.id,
      correlazione: eventi[0].correlazione ?? undefined,
      codiceSegreto: codiceGiusto,
      righeLog: s.log.righe,
    });

    // Il proprietario può comunque completare il check-in con il codice corretto.
    const rProprietario = await s.come("studente1").post(`/prenotazioni/${p.id}/checkin`, { codice: codiceGiusto });
    expect(rProprietario.status).toBe(200);
    expect(rProprietario.body.stato).toBe("PRESENTE");
  });

  it("TS-01 / RS-03.2 – proprietà ha precedenza su finestra temporale (CHECKIN_NON_APERTO e CHECKIN_SCADUTO)", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -60));
    const p = await s.prenota("studente1", AULA_STUDIO_2, LUNEDI, F1);
    const codice = s.codiceCheckin(AULA_STUDIO_2, LUNEDI);

    const rInesistente = await s.come("studente2").post(`/prenotazioni/${UUID_INESISTENTE}/checkin`, { codice });

    // Prima dell'apertura (-20 minuti)
    s.orologio.imposta(alle(LUNEDI, F1, -20));
    const rNonAperto = await s.come("studente2").post(`/prenotazioni/${p.id}/checkin`, { codice });
    verifica404Identico(rNonAperto, rInesistente);

    // Dopo la chiusura (+20 minuti)
    s.orologio.imposta(alle(LUNEDI, F1, 20));
    const rScaduto = await s.come("studente2").post(`/prenotazioni/${p.id}/checkin`, { codice });
    verifica404Identico(rScaduto, rInesistente);

    expect(s.statoDi(p.id)).toBe("CONFERMATA");

    const eventi = eventiRisorsaAltrui(s);
    expect(eventi).toHaveLength(2);
    verificaAuditRisorsaAltrui(eventi[0], {
      utente: "studente2",
      prenotazioneId: p.id,
      correlazione: rNonAperto.headers["x-correlation-id"],
      codiceSegreto: codice,
      righeLog: s.log.righe,
    });
    verificaAuditRisorsaAltrui(eventi[1], {
      utente: "studente2",
      prenotazioneId: p.id,
      correlazione: rScaduto.headers["x-correlation-id"],
      codiceSegreto: codice,
      righeLog: s.log.righe,
    });
  });

  it("TS-01 / RS-03.2 – proprietà ha precedenza su stato PRESENTE e su blocco RS-10.2 (CHECKIN_BLOCCATO)", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -60));
    const pPresente = await s.prenota("studente1", AULA_STUDIO_2, LUNEDI, F1);
    const pBloccata = await s.prenota("studente3", AULA_STUDIO_2, LUNEDI, F1);
    const codice = s.codiceCheckin(AULA_STUDIO_2, LUNEDI);

    s.orologio.imposta(alle(LUNEDI, F1, 5));
    const ok = await s.come("studente1").post(`/prenotazioni/${pPresente.id}/checkin`, { codice });
    expect(ok.status).toBe(200);
    expect(s.statoDi(pPresente.id)).toBe("PRESENTE");

    for (let i = 0; i < 5; i++) {
      await s.come("studente3").post(`/prenotazioni/${pBloccata.id}/checkin`, { codice: "ZZZZZZ" });
    }
    const bloccatoProprietario = await s.come("studente3").post(`/prenotazioni/${pBloccata.id}/checkin`, { codice });
    expect(bloccatoProprietario.status).toBe(429);

    const rInesistente = await s.come("studente2").post(`/prenotazioni/${UUID_INESISTENTE}/checkin`, { codice });
    const rPresente = await s.come("studente2").post(`/prenotazioni/${pPresente.id}/checkin`, { codice });
    const rBloccata = await s.come("studente2").post(`/prenotazioni/${pBloccata.id}/checkin`, { codice });

    verifica404Identico(rPresente, rInesistente);
    verifica404Identico(rBloccata, rInesistente);
    expect(s.statoDi(pPresente.id)).toBe("PRESENTE");
    expect(s.statoDi(pBloccata.id)).toBe("CONFERMATA");

    const eventi = eventiRisorsaAltrui(s);
    expect(eventi).toHaveLength(2);
    verificaAuditRisorsaAltrui(eventi[0], {
      utente: "studente2",
      prenotazioneId: pPresente.id,
      correlazione: rPresente.headers["x-correlation-id"],
      codiceSegreto: codice,
      righeLog: s.log.righe,
    });
    verificaAuditRisorsaAltrui(eventi[1], {
      utente: "studente2",
      prenotazioneId: pBloccata.id,
      correlazione: rBloccata.headers["x-correlation-id"],
      codiceSegreto: codice,
      righeLog: s.log.righe,
    });
  });

  it("RF-015 (RF-001, RS-02) – solo lo studente proprietario può fare check-in: ruoli non ammessi e anonimo restano bloccati", async () => {
    const s = creaScenario(alle(LUNEDI, F1, -60));
    const p = await s.prenota("studente1", AULA_STUDIO_2, LUNEDI, F1);
    const codice = s.codiceCheckin(AULA_STUDIO_2, LUNEDI);
    s.orologio.imposta(alle(LUNEDI, F1, 5));

    const rAnonimo = await s.anonimo().post(`/prenotazioni/${p.id}/checkin`).send({ codice });
    expect(rAnonimo.status).toBe(401);
    expect(rAnonimo.body.codice).toBe("NON_AUTENTICATO");

    const rOspite = await s.come("ospite").post(`/prenotazioni/${p.id}/checkin`, { codice });
    expect(rOspite.status).toBe(403);
    expect(rOspite.body.codice).toBe("RUOLO_NON_ABILITATO");

    const rBibliotecario = await s.come("bibliotecario").post(`/prenotazioni/${p.id}/checkin`, { codice });
    expect(rBibliotecario.status).toBe(403);
    expect(rBibliotecario.body.codice).toBe("ACCESSO_NEGATO");

    const rAdmin = await s.come("admin").post(`/prenotazioni/${p.id}/checkin`, { codice });
    expect(rAdmin.status).toBe(403);
    expect(rAdmin.body.codice).toBe("ACCESSO_NEGATO");

    expect(s.statoDi(p.id)).toBe("CONFERMATA");

    const rProprietario = await s.come("studente1").post(`/prenotazioni/${p.id}/checkin`, { codice });
    expect(rProprietario.status).toBe(200);
    expect(rProprietario.body.stato).toBe("PRESENTE");
  });
});
