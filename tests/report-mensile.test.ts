import { randomUUID } from "node:crypto";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { pseudonimo } from "../src/audit";
import {
  alle,
  AULA_GIALLA,
  AULA_STUDIO_1,
  AULA_STUDIO_2,
  creaScenario,
  DURATA,
  F0,
  F1,
  F2,
  F3,
  SALETTA,
} from "./helpers";

const SOGLIA_MINIMA_REPORT = 5; // RF-025, RS-07.4 (SOGLIA_MINIMA_REPORT in src/config.ts)
const HEADER_CSV =
  "aulaId,aulaNome,aulaSede,fascia,oscurato,totale,concluse,noShow,annullateDaStudente,annullateDaSistema,tassoPresenza,tassoNoShow";

type StatoPrenotazione =
  | "CONFERMATA"
  | "PRESENTE"
  | "NO_SHOW"
  | "ANNULLATA_DA_SISTEMA"
  | "ANNULLATA_DA_STUDENTE"
  | "CONCLUSA";

type Scenario = ReturnType<typeof creaScenario>;

type RigaReport = {
  aula: { id: number; nome: string; sede: string };
  fascia: string;
  oscurato: boolean;
  totale: number | null;
  concluse: number | null;
  noShow: number | null;
  annullateDaStudente: number | null;
  annullateDaSistema: number | null;
  tassoPresenza: number | null;
  tassoNoShow: number | null;
};

type RigaAudit = {
  quando: string;
  tipo: string;
  utente_hash: string | null;
  esito: string;
  correlazione: string | null;
  dettaglio: string | null;
};

type StudenteSintetico = {
  id: number;
  ssoSubject: string;
  username: string;
  matricola: string;
  email: string;
  nome: string;
};

function idUtente(s: Scenario, username: string): number {
  const riga = s.db.prepare("SELECT id FROM utenti WHERE username = ?").get(username) as { id: number };
  return riga.id;
}

/** Restituisce gli id dei 3 studenti demo più eventuali studenti sintetici aggiuntivi creati solo nel DB in memoria. */
function preparaStudenti(s: Scenario, totale: number): StudenteSintetico[] {
  const esistenti = s.db
    .prepare(
      "SELECT id, sso_subject AS ssoSubject, username, matricola, email, nome_visualizzato AS nome FROM utenti WHERE ruolo = 'STUDENTE' ORDER BY id",
    )
    .all() as StudenteSintetico[];

  const risultato = [...esistenti];
  const inserisci = s.db.prepare(
    `INSERT INTO utenti (sso_subject, username, ruolo, matricola, email, nome_visualizzato)
     VALUES (?, ?, 'STUDENTE', ?, ?, ?)`,
  );

  let progressivo = esistenti.length + 1;
  while (risultato.length < totale) {
    const username = `studente${progressivo}`;
    const ssoSubject = `demo-${username}`;
    const matricola = `D${String(progressivo).padStart(6, "0")}`;
    const email = `${username}@unibook.example.org`;
    const nome = `Studente Sintetico ${progressivo}`;
    const info = inserisci.run(ssoSubject, username, matricola, email, nome);
    risultato.push({ id: Number(info.lastInsertRowid), ssoSubject, username, matricola, email, nome });
    progressivo += 1;
  }

  return risultato.slice(0, totale);
}

function creaAulaDb(s: Scenario, nome: string, sede: string, capienza = 40, stato: "ATTIVA" | "CHIUSA" = "ATTIVA"): number {
  const info = s.db
    .prepare("INSERT INTO aule (nome, sede, capienza, stato) VALUES (?, ?, ?, ?)")
    .run(nome, sede, capienza, stato);
  return Number(info.lastInsertRowid);
}

function inserisciPrenotazione(
  s: Scenario,
  dati: { studenteId: number; aulaId: number; data: string; fascia: string; stato: StatoPrenotazione },
): string {
  const id = randomUUID();
  s.db
    .prepare(
      `INSERT INTO prenotazioni (id, studente_id, aula_id, data, fascia, stato, creata_il)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, dati.studenteId, dati.aulaId, dati.data, dati.fascia, dati.stato, new Date("2026-11-01T08:00:00.000Z").toISOString());
  return id;
}

function inserisciStatiNelGruppo(
  s: Scenario,
  aulaId: number,
  fascia: string,
  studenti: StudenteSintetico[],
  stati: StatoPrenotazione[],
  dataIniziale = "2026-11-02",
): void {
  const [, , giornoIniziale] = dataIniziale.split("-").map(Number);
  stati.forEach((stato, indice) => {
    const studente = studenti[indice % studenti.length];
    const giorno = String(giornoIniziale + (indice % 20)).padStart(2, "0");
    inserisciPrenotazione(s, {
      studenteId: studente.id,
      aulaId,
      data: `2026-11-${giorno}`,
      fascia,
      stato,
    });
  });
}

function eventiAudit(s: Scenario, tipo: string): RigaAudit[] {
  return s.db
    .prepare("SELECT quando, tipo, utente_hash, esito, correlazione, dettaglio FROM audit WHERE tipo = ? ORDER BY id ASC")
    .all(tipo) as RigaAudit[];
}

/** Parser CSV minimo conforme a RFC 4180 (supporta campi quotati, "" e \r/\n dentro virgolette). */
function parseCsv(testo: string): string[][] {
  const righe: string[][] = [];
  let riga: string[] = [];
  let campo = "";
  let inVirgolette = false;

  for (let i = 0; i < testo.length; i++) {
    const ch = testo[i];
    if (inVirgolette) {
      if (ch === '"') {
        if (testo[i + 1] === '"') {
          campo += '"';
          i += 1;
        } else {
          inVirgolette = false;
        }
      } else {
        campo += ch;
      }
      continue;
    }

    if (ch === '"') {
      inVirgolette = true;
    } else if (ch === ",") {
      riga.push(campo);
      campo = "";
    } else if (ch === "\r" && testo[i + 1] === "\n") {
      riga.push(campo);
      righe.push(riga);
      riga = [];
      campo = "";
      i += 1;
    } else if (ch === "\n") {
      riga.push(campo);
      righe.push(riga);
      riga = [];
      campo = "";
    } else {
      campo += ch;
    }
  }

  if (inVirgolette) {
    throw new Error("CSV malformato: virgolette non chiuse");
  }
  if (campo.length > 0 || riga.length > 0) {
    riga.push(campo);
    righe.push(riga);
  }
  return righe;
}

function asserisciNessunDatoPersonale(testo: string, studentiExtra: StudenteSintetico[] = []): void {
  expect(testo).not.toMatch(/studente_id|sso_subject|matricola|nome_visualizzato|studentiDistinti/i);
  expect(testo).not.toMatch(/demo-studente|studente\d|Studente Uno|Studente Due|Studente Tre|Studente Sintetico/i);
  expect(testo).not.toMatch(/demo-bibliotecario|Bibliotecario Demo|demo-admin|Amministratore Demo/i);
  expect(testo).not.toMatch(/D0000\d{2}|example\.org/i);
  for (const st of studentiExtra) {
    expect(testo).not.toContain(st.email);
    expect(testo).not.toContain(st.matricola);
    expect(testo).not.toContain(st.ssoSubject);
    expect(testo).not.toContain(st.nome);
  }
}

describe("RF-025 – Autenticazione e autorizzazione per ruolo (RF-001, RS-02, RS-09.1)", () => {
  it("RF-025 (RF-001, RS-09.1) – utente non autenticato riceve 401 NON_AUTENTICATO e nessun dato", async () => {
    const s = creaScenario("2026-12-07T08:30");

    const r = await s.anonimo().get("/report/mensile?anno=2026&mese=11");

    expect(r.status).toBe(401);
    expect(r.body).toEqual({ codice: "NON_AUTENTICATO", messaggio: expect.any(String) });
    expect(eventiAudit(s, "ACCESSO_NEGATO")).toHaveLength(1);
    expect(eventiAudit(s, "ACCESSO_NEGATO")[0]).toMatchObject({ esito: "NEGATO", correlazione: r.headers["x-correlation-id"] });
    expect(eventiAudit(s, "REPORT_MENSILE_GENERATO")).toHaveLength(0);
  });

  it("RF-025 (RF-001, RS-09.1) – ospite senza ruolo abilitato riceve 403 RUOLO_NON_ABILITATO", async () => {
    const s = creaScenario("2026-12-07T08:30");

    const r = await s.come("ospite").get("/report/mensile?anno=2026&mese=11");

    expect(r.status).toBe(403);
    expect(r.body).toEqual({ codice: "RUOLO_NON_ABILITATO", messaggio: expect.any(String) });
    const audit = eventiAudit(s, "ACCESSO_NEGATO");
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      utente_hash: pseudonimo("demo-ospite"),
      esito: "NEGATO",
      correlazione: r.headers["x-correlation-id"],
    });
    expect(eventiAudit(s, "REPORT_MENSILE_GENERATO")).toHaveLength(0);
  });

  it("RF-025 (RS-02, RS-09.1) – STUDENTE riceve 403 ACCESSO_NEGATO, nessun dato e audit AUTORIZZAZIONE_NEGATA", async () => {
    const s = creaScenario("2026-12-07T08:30");
    const studenti = preparaStudenti(s, 5);
    inserisciStatiNelGruppo(s, AULA_STUDIO_1, F1, studenti, ["CONCLUSA", "CONCLUSA", "CONCLUSA", "CONCLUSA", "NO_SHOW"]);

    const r = await s.come("studente1").get("/report/mensile?anno=2026&mese=11");

    expect(r.status).toBe(403);
    expect(r.body).toEqual({ codice: "ACCESSO_NEGATO", messaggio: expect.any(String) });
    expect(r.text).not.toContain("righe");
    const audit = eventiAudit(s, "AUTORIZZAZIONE_NEGATA");
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      utente_hash: pseudonimo("demo-studente1"),
      esito: "NEGATO",
      correlazione: r.headers["x-correlation-id"],
    });
    expect(eventiAudit(s, "REPORT_MENSILE_GENERATO")).toHaveLength(0);
  });

  it("RF-025 (RS-02, RS-09.1) – ADMIN riceve 403 ACCESSO_NEGATO, nessun dato e audit AUTORIZZAZIONE_NEGATA", async () => {
    const s = creaScenario("2026-12-07T08:30");

    const r = await s.come("admin").get("/report/mensile?anno=2026&mese=11");

    expect(r.status).toBe(403);
    expect(r.body).toEqual({ codice: "ACCESSO_NEGATO", messaggio: expect.any(String) });
    expect(r.text).not.toContain("righe");
    const audit = eventiAudit(s, "AUTORIZZAZIONE_NEGATA");
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      utente_hash: pseudonimo("demo-admin"),
      esito: "NEGATO",
      correlazione: r.headers["x-correlation-id"],
    });
    expect(eventiAudit(s, "REPORT_MENSILE_GENERATO")).toHaveLength(0);
  });

  it("RF-025 (RS-02, ADR-003) – autenticazione e ruolo hanno precedenza sulla validazione dei parametri e sul mese", async () => {
    const s = creaScenario("2026-12-07T08:30");

    const anonimo = await s.anonimo().get("/report/mensile?anno=abc&mese=13&extra=1");
    expect(anonimo.status).toBe(401);
    expect(anonimo.body.codice).toBe("NON_AUTENTICATO");

    const studente = await s.come("studente1").get("/report/mensile?anno=2026&mese=12&extra=1");
    expect(studente.status).toBe(403);
    expect(studente.body.codice).toBe("ACCESSO_NEGATO");
  });
});

describe("RF-025 – Validazione parametri strictObject e periodo concluso (RS-04, A-03, RNF-07, ADR-003)", () => {
  const queryInvalide = [
    ["anno e mese assenti", ""],
    ["anno assente", "mese=11"],
    ["mese assente", "anno=2026"],
    ["mese a 1 cifra", "anno=2026&mese=1"],
    ["mese=00", "anno=2026&mese=00"],
    ["mese=13", "anno=2026&mese=13"],
    ["mese non numerico", "anno=2026&mese=abc"],
    ["anno a 2 cifre", "anno=26&mese=11"],
    ["anno=0000", "anno=0000&mese=11"],
    ["anno inferiore a 1970", "anno=1969&mese=11"],
    ["anno non numerico", "anno=abc&mese=11"],
    ["format non ammesso", "anno=2026&mese=11&format=xml"],
    ["parametro extra studenteId", "anno=2026&mese=11&studenteId=1"],
    ["parametro extra sede", "anno=2026&mese=11&sede=Biblioteca%20Centrale"],
    ["parametro extra ruolo", "anno=2026&mese=11&ruolo=ADMIN"],
    ["parametro extra generico", "anno=2026&mese=11&extra=1"],
  ] as const;

  it.each(queryInvalide)(
    "RF-025 (RS-04.1, RS-04.2, ADR-003) – %s risponde 400 INPUT_NON_VALIDO senza registrare audit",
    async (_descrizione, qs) => {
      const s = creaScenario("2026-12-07T08:30");

      const r = await s.come("bibliotecario").get(qs ? `/report/mensile?${qs}` : "/report/mensile");

      expect(r.status).toBe(400);
      expect(r.body).toEqual({ codice: "INPUT_NON_VALIDO", messaggio: expect.any(String) });
      expect(eventiAudit(s, "REPORT_MENSILE_GENERATO")).toHaveLength(0);
    },
  );

  it("RF-025 (RS-04, ADR-003) – parametri extra hanno precedenza sul controllo MESE_NON_CONCLUSO", async () => {
    const s = creaScenario("2026-12-07T08:30");

    const r = await s.come("bibliotecario").get("/report/mensile?anno=2026&mese=12&extra=1");

    expect(r.status).toBe(400);
    expect(r.body.codice).toBe("INPUT_NON_VALIDO");
  });

  it("RF-025 (A-03, RNF-07, ADR-003) – rifiuta il mese in corso e i mesi futuri con 400 MESE_NON_CONCLUSO", async () => {
    const s = creaScenario("2026-11-15T10:00");

    const corrente = await s.come("bibliotecario").get("/report/mensile?anno=2026&mese=11");
    expect(corrente.status).toBe(400);
    expect(corrente.body).toEqual({ codice: "MESE_NON_CONCLUSO", messaggio: expect.any(String) });

    const futuroStessoAnno = await s.come("bibliotecario").get("/report/mensile?anno=2026&mese=12");
    expect(futuroStessoAnno.status).toBe(400);
    expect(futuroStessoAnno.body.codice).toBe("MESE_NON_CONCLUSO");

    const futuroAnnoSuccessivo = await s.come("bibliotecario").get("/report/mensile?anno=2027&mese=01");
    expect(futuroAnnoSuccessivo.status).toBe(400);
    expect(futuroAnnoSuccessivo.body.codice).toBe("MESE_NON_CONCLUSO");

    expect(eventiAudit(s, "REPORT_MENSILE_GENERATO")).toHaveLength(0);
  });

  it("RF-025 (A-03, RNF-07, ADR-003) – rispetta il confine di mezzanotte di cambio anno nel fuso Europe/Rome (CET, UTC+1)", async () => {
    const s = creaScenario("2026-12-31T23:59");
    expect(s.orologio.adesso().toISOString()).toBe("2026-12-31T22:59:00.000Z");

    const ancoraAperto = await s.come("bibliotecario").get("/report/mensile?anno=2026&mese=12");
    expect(ancoraAperto.status).toBe(400);
    expect(ancoraAperto.body.codice).toBe("MESE_NON_CONCLUSO");

    // 2027-01-01T00:00 Europe/Rome corrisponde ancora al 2026-12-31T23:00Z in UTC.
    s.orologio.avanzaMinuti(1);
    expect(s.orologio.adesso().toISOString()).toBe("2026-12-31T23:00:00.000Z");

    const concluso = await s.come("bibliotecario").get("/report/mensile?anno=2026&mese=12");
    expect(concluso.status).toBe(200);
    expect(concluso.body).toEqual({ anno: 2026, mese: 12, sogliaMinima: SOGLIA_MINIMA_REPORT, righe: [] });

    const nuovoMese = await s.come("bibliotecario").get("/report/mensile?anno=2027&mese=01");
    expect(nuovoMese.status).toBe(400);
    expect(nuovoMese.body.codice).toBe("MESE_NON_CONCLUSO");
  });

  it("RF-025 (A-03, RNF-07, ADR-003) – rispetta il confine di mezzanotte in ora legale estiva (CEST, UTC+2)", async () => {
    const s = creaScenario("2026-06-30T23:59");
    expect(s.orologio.adesso().toISOString()).toBe("2026-06-30T21:59:00.000Z");

    const aperto = await s.come("bibliotecario").get("/report/mensile?anno=2026&mese=06");
    expect(aperto.status).toBe(400);
    expect(aperto.body.codice).toBe("MESE_NON_CONCLUSO");

    s.orologio.avanzaMinuti(1);
    expect(s.orologio.adesso().toISOString()).toBe("2026-06-30T22:00:00.000Z");

    const concluso = await s.come("bibliotecario").get("/report/mensile?anno=2026&mese=06");
    expect(concluso.status).toBe(200);
    expect(concluso.body).toEqual({ anno: 2026, mese: 6, sogliaMinima: SOGLIA_MINIMA_REPORT, righe: [] });
  });
});

describe("RF-025 – Mese senza prenotazioni e isolamento del periodo (ADR-003)", () => {
  it("RF-025 (RS-09, ADR-003) – mese concluso senza prenotazioni restituisce 200 righe: [] in JSON e registra audit", async () => {
    const s = creaScenario("2026-12-07T08:30");
    // Prenotazioni nei soli mesi adiacenti (ottobre e dicembre) non devono apparire in novembre.
    const studenteId = idUtente(s, "studente1");
    inserisciPrenotazione(s, { studenteId, aulaId: AULA_STUDIO_1, data: "2026-10-31", fascia: F1, stato: "CONCLUSA" });
    inserisciPrenotazione(s, { studenteId, aulaId: AULA_STUDIO_1, data: "2026-12-01", fascia: F1, stato: "CONCLUSA" });

    const r = await s.come("bibliotecario").get("/report/mensile?anno=2026&mese=11");

    expect(r.status).toBe(200);
    expect(r.headers["content-type"]).toMatch(/^application\/json;\s*charset=utf-8/i);
    expect(r.body).toEqual({ anno: 2026, mese: 11, sogliaMinima: SOGLIA_MINIMA_REPORT, righe: [] });
    const audit = eventiAudit(s, "REPORT_MENSILE_GENERATO");
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      tipo: "REPORT_MENSILE_GENERATO",
      utente_hash: pseudonimo("demo-bibliotecario"),
      esito: "OK",
      correlazione: r.headers["x-correlation-id"],
    });
    expect(JSON.parse(audit[0].dettaglio ?? "{}")).toEqual({ periodo: "2026-11", formato: "json" });
  });

  it("RF-025 (RS-09, ADR-003) – mese concluso senza prenotazioni in CSV restituisce 200 con sola intestazione e registra audit", async () => {
    const s = creaScenario("2026-12-07T08:30");

    const r = await s.come("bibliotecario").get("/report/mensile?anno=2026&mese=11&format=csv");

    expect(r.status).toBe(200);
    expect(r.headers["content-type"]).toMatch(/^text\/csv;\s*charset=utf-8/i);
    expect(r.headers["content-disposition"]).toBe('attachment; filename="report-mensile-2026-11.csv"');
    const righe = parseCsv(r.text);
    expect(righe).toEqual([HEADER_CSV.split(",")]);
    const audit = eventiAudit(s, "REPORT_MENSILE_GENERATO");
    expect(audit).toHaveLength(1);
    expect(JSON.parse(audit[0].dettaglio ?? "{}")).toEqual({ periodo: "2026-11", formato: "csv" });
  });
});

describe("RF-025 – Calcolo indicatori, annullamenti RF-022/RF-005 e casi limite (ADR-003)", () => {
  it("RF-025 (RF-022, RF-005, RF-016, ADR-003) – esito JSON di default con stati reali CONCLUSA, NO_SHOW, ANNULLATA_DA_STUDENTE e ANNULLATA_DA_SISTEMA", async () => {
    const NOV_LUNEDI = "2026-11-09";
    const NOV_MARTEDI = "2026-11-10";
    const s = creaScenario(alle(NOV_LUNEDI, F1, -90));

    // Flussi reali: ANNULLATA_DA_STUDENTE (RF-022), ANNULLATA_DA_SISTEMA (RF-005), CONCLUSA e NO_SHOW (RF-016).
    const pStud = await s.prenota("studente1", AULA_STUDIO_1, NOV_LUNEDI, F1);
    const pAnnullata1 = await s.prenota("studente1", AULA_STUDIO_1, NOV_MARTEDI, F1);
    const pAnnullata2 = await s.prenota("studente2", AULA_STUDIO_1, NOV_MARTEDI, F1);

    // Cancellazione tramite DELETE /prenotazioni/:id (RF-022; helpers.ts non espone delete).
    const rDel = await request(s.app).delete(`/prenotazioni/${pStud.id}`).set("X-Utente-Demo", "studente1");
    expect(rDel.status).toBe(200);
    expect(s.statoDi(pStud.id)).toBe("ANNULLATA_DA_STUDENTE");

    // Check-in per studente3 su NOV_LUNEDI/F1 → poi CONCLUSA; studente2 non fa check-in → NO_SHOW.
    const p3 = await s.prenota("studente3", AULA_STUDIO_1, NOV_LUNEDI, F1);
    await s.prenota("studente2", AULA_STUDIO_1, NOV_LUNEDI, F1);
    s.orologio.imposta(alle(NOV_LUNEDI, F1, 5));
    const ci = await s.come("studente3").post(`/prenotazioni/${p3.id}/checkin`, {
      codice: s.codiceCheckin(AULA_STUDIO_1, NOV_LUNEDI),
    });
    expect(ci.status).toBe(200);
    s.orologio.imposta(alle(NOV_LUNEDI, F1, DURATA));
    s.eseguiProcessi();

    // Chiusura straordinaria (RF-005) annulla pAnnullata1 e pAnnullata2 in NOV_MARTEDI/F1 → ANNULLATA_DA_SISTEMA.
    const chiusura = await s.come("bibliotecario").post(`/aule/${AULA_STUDIO_1}/chiusure`, {
      dal: alle(NOV_MARTEDI, F1),
      al: alle(NOV_MARTEDI, F1, DURATA),
      motivo: "Manutenzione straordinaria",
    });
    expect(chiusura.status).toBe(201);
    expect(s.statoDi(pAnnullata1.id)).toBe("ANNULLATA_DA_SISTEMA");
    expect(s.statoDi(pAnnullata2.id)).toBe("ANNULLATA_DA_SISTEMA");

    // Aggiunge 2 studenti sintetici con prenotazioni CONCLUSA nello stesso gruppo (AULA_STUDIO_1, F1) → 5 studenti distinti.
    const studenti = preparaStudenti(s, 5);
    inserisciPrenotazione(s, { studenteId: studenti[3].id, aulaId: AULA_STUDIO_1, data: "2026-11-16", fascia: F1, stato: "CONCLUSA" });
    inserisciPrenotazione(s, { studenteId: studenti[4].id, aulaId: AULA_STUDIO_1, data: "2026-11-16", fascia: F1, stato: "CONCLUSA" });

    // Sposta l'orologio a dicembre per rendere novembre concluso.
    s.orologio.imposta("2026-12-07T08:30");

    const r = await s.come("bibliotecario").get("/report/mensile?anno=2026&mese=11");

    expect(r.status).toBe(200);
    expect(r.headers["content-type"]).toMatch(/^application\/json;\s*charset=utf-8/i);
    // 3 CONCLUSA, 1 NO_SHOW, 1 ANNULLATA_DA_STUDENTE, 2 ANNULLATA_DA_SISTEMA → totale 7, denominatore 4
    expect(r.body).toEqual({
      anno: 2026,
      mese: 11,
      sogliaMinima: SOGLIA_MINIMA_REPORT,
      righe: [
        {
          aula: { id: AULA_STUDIO_1, nome: "Aula Studio 1", sede: "Biblioteca Centrale" },
          fascia: F1,
          oscurato: false,
          totale: 7,
          concluse: 3,
          noShow: 1,
          annullateDaStudente: 1,
          annullateDaSistema: 2,
          tassoPresenza: 75,
          tassoNoShow: 25,
        },
      ],
    });
  });

  it("RF-025 (ADR-003) – esclude ANNULLATA_DA_STUDENTE e ANNULLATA_DA_SISTEMA dal denominatore (8, 2, 5, 3 → 80% / 20%)", async () => {
    const s = creaScenario("2026-12-07T08:30");
    const studenti = preparaStudenti(s, 5);
    const stati: StatoPrenotazione[] = [
      ...Array<StatoPrenotazione>(8).fill("CONCLUSA"),
      ...Array<StatoPrenotazione>(2).fill("NO_SHOW"),
      ...Array<StatoPrenotazione>(5).fill("ANNULLATA_DA_STUDENTE"),
      ...Array<StatoPrenotazione>(3).fill("ANNULLATA_DA_SISTEMA"),
    ];
    inserisciStatiNelGruppo(s, AULA_STUDIO_1, F1, studenti, stati);

    const r = await s.come("bibliotecario").get("/report/mensile?anno=2026&mese=11&format=json");

    expect(r.status).toBe(200);
    expect(r.body.righe).toEqual([
      {
        aula: { id: AULA_STUDIO_1, nome: "Aula Studio 1", sede: "Biblioteca Centrale" },
        fascia: F1,
        oscurato: false,
        totale: 18,
        concluse: 8,
        noShow: 2,
        annullateDaStudente: 5,
        annullateDaSistema: 3,
        tassoPresenza: 80,
        tassoNoShow: 20,
      },
    ]);
  });

  it("RF-025 (ADR-003) – arrotonda tassoPresenza e tassoNoShow a 2 decimali (2 CONCLUSA, 1 NO_SHOW → 66.67 / 33.33)", async () => {
    const s = creaScenario("2026-12-07T08:30");
    const studenti = preparaStudenti(s, 5);
    inserisciStatiNelGruppo(s, AULA_STUDIO_1, F1, studenti, [
      "CONCLUSA",
      "CONCLUSA",
      "NO_SHOW",
      "ANNULLATA_DA_STUDENTE",
      "ANNULLATA_DA_SISTEMA",
    ]);

    const r = await s.come("bibliotecario").get("/report/mensile?anno=2026&mese=11");

    expect(r.status).toBe(200);
    expect(r.body.righe[0]).toMatchObject({
      oscurato: false,
      totale: 5,
      concluse: 2,
      noShow: 1,
      annullateDaStudente: 1,
      annullateDaSistema: 1,
      tassoPresenza: 66.67,
      tassoNoShow: 33.33,
    });
  });

  it("RF-025 (ADR-003) – denominatore zero su gruppo sopra soglia mantiene oscurato: false e imposta i tassi a null", async () => {
    const s = creaScenario("2026-12-07T08:30");
    const studenti = preparaStudenti(s, 5);
    inserisciStatiNelGruppo(s, AULA_STUDIO_1, F1, studenti, [
      "ANNULLATA_DA_STUDENTE",
      "ANNULLATA_DA_STUDENTE",
      "ANNULLATA_DA_STUDENTE",
      "ANNULLATA_DA_SISTEMA",
      "ANNULLATA_DA_SISTEMA",
    ]);

    const r = await s.come("bibliotecario").get("/report/mensile?anno=2026&mese=11");

    expect(r.status).toBe(200);
    expect(r.body.righe).toEqual([
      {
        aula: { id: AULA_STUDIO_1, nome: "Aula Studio 1", sede: "Biblioteca Centrale" },
        fascia: F1,
        oscurato: false,
        totale: 5,
        concluse: 0,
        noShow: 0,
        annullateDaStudente: 3,
        annullateDaSistema: 2,
        tassoPresenza: null,
        tassoNoShow: null,
      },
    ]);
  });

  it("RF-025 (ADR-003) – stati residui non finali (CONFERMATA, PRESENTE) rientrano solo in totale e studentiDistinti, non nei tassi", async () => {
    const s = creaScenario("2026-12-07T08:30");
    const studenti = preparaStudenti(s, 5);

    // Gruppo 1: 3 CONFERMATA + 2 PRESENTE → denominatore 0, sopra soglia (5 studenti distinti).
    inserisciStatiNelGruppo(s, AULA_STUDIO_1, F1, studenti, ["CONFERMATA", "CONFERMATA", "CONFERMATA", "PRESENTE", "PRESENTE"]);
    // Gruppo 2: 2 CONCLUSA + 1 NO_SHOW + 1 CONFERMATA + 1 PRESENTE → totale 5, denominatore 3.
    inserisciStatiNelGruppo(s, AULA_STUDIO_1, F2, studenti, ["CONCLUSA", "CONCLUSA", "NO_SHOW", "CONFERMATA", "PRESENTE"]);

    const r = await s.come("bibliotecario").get("/report/mensile?anno=2026&mese=11");

    expect(r.status).toBe(200);
    expect(r.body.righe).toEqual([
      {
        aula: { id: AULA_STUDIO_1, nome: "Aula Studio 1", sede: "Biblioteca Centrale" },
        fascia: F1,
        oscurato: false,
        totale: 5,
        concluse: 0,
        noShow: 0,
        annullateDaStudente: 0,
        annullateDaSistema: 0,
        tassoPresenza: null,
        tassoNoShow: null,
      },
      {
        aula: { id: AULA_STUDIO_1, nome: "Aula Studio 1", sede: "Biblioteca Centrale" },
        fascia: F2,
        oscurato: false,
        totale: 5,
        concluse: 2,
        noShow: 1,
        annullateDaStudente: 0,
        annullateDaSistema: 0,
        tassoPresenza: 66.67,
        tassoNoShow: 33.33,
      },
    ]);
  });

  it("RF-025 (ADR-003) – include aule disattivate (stato CHIUSA) con storico nel mese e ordina per sede, nome, id, fascia", async () => {
    const s = creaScenario("2026-12-07T08:30");
    const studenti = preparaStudenti(s, 5);
    const aulaChiusaId = creaAulaDb(s, "Aula Archiviata", "Biblioteca Centrale", 25, "CHIUSA");

    // Inserimenti fuori ordine per verificare l'ordinamento atteso: sede, nome, id, fascia.
    inserisciStatiNelGruppo(s, AULA_GIALLA, F0, studenti, ["CONCLUSA", "CONCLUSA", "CONCLUSA", "CONCLUSA", "CONCLUSA"]);
    inserisciStatiNelGruppo(s, AULA_STUDIO_1, F3, studenti, ["CONCLUSA", "CONCLUSA", "CONCLUSA", "CONCLUSA", "CONCLUSA"]);
    inserisciStatiNelGruppo(s, aulaChiusaId, F2, studenti, ["CONCLUSA", "CONCLUSA", "CONCLUSA", "CONCLUSA", "CONCLUSA"]);
    inserisciStatiNelGruppo(s, AULA_STUDIO_1, F1, studenti, ["CONCLUSA", "CONCLUSA", "CONCLUSA", "CONCLUSA", "CONCLUSA"]);

    const r = await s.come("bibliotecario").get("/report/mensile?anno=2026&mese=11");

    expect(r.status).toBe(200);
    const chiavi = (r.body.righe as RigaReport[]).map((x) => `${x.aula.sede}|${x.aula.nome}|${x.aula.id}|${x.fascia}`);
    expect(chiavi).toEqual([
      `Biblioteca Centrale|Aula Archiviata|${aulaChiusaId}|${F2}`,
      `Biblioteca Centrale|Aula Studio 1|${AULA_STUDIO_1}|${F1}`,
      `Biblioteca Centrale|Aula Studio 1|${AULA_STUDIO_1}|${F3}`,
      `Polo Economia|Aula Gialla|${AULA_GIALLA}|${F0}`,
    ]);
  });
});

describe("RF-025 – Soglia minima di anonimato e anti-differencing (RS-07.4, ADR-003)", () => {
  it("RF-025 (RS-07.4, ADR-003) – un solo studente con 6 prenotazioni nello stesso gruppo viene oscurato", async () => {
    const s = creaScenario("2026-12-07T08:30");
    const [unicoStudente] = preparaStudenti(s, 1);
    inserisciStatiNelGruppo(s, AULA_STUDIO_1, F1, [unicoStudente], [
      "CONCLUSA",
      "CONCLUSA",
      "CONCLUSA",
      "NO_SHOW",
      "ANNULLATA_DA_STUDENTE",
      "ANNULLATA_DA_SISTEMA",
    ]);

    const r = await s.come("bibliotecario").get("/report/mensile?anno=2026&mese=11");

    expect(r.status).toBe(200);
    expect(r.body.righe).toEqual([
      {
        aula: { id: AULA_STUDIO_1, nome: "Aula Studio 1", sede: "Biblioteca Centrale" },
        fascia: F1,
        oscurato: true,
        totale: null,
        concluse: null,
        noShow: null,
        annullateDaStudente: null,
        annullateDaSistema: null,
        tassoPresenza: null,
        tassoNoShow: null,
      },
    ]);
  });

  it("RF-025 (RS-07.4, ADR-003) – gruppo con 4 studenti distinti e più di 5 prenotazioni è oscurato; esattamente 5 studenti è visibile", async () => {
    const s = creaScenario("2026-12-07T08:30");
    const studenti = preparaStudenti(s, 5);

    // 4 studenti distinti × 2 prenotazioni = 8 prenotazioni, ma sotto soglia (4 < 5) → oscurato.
    inserisciStatiNelGruppo(s, AULA_STUDIO_1, F1, studenti.slice(0, 4), [
      "CONCLUSA",
      "CONCLUSA",
      "CONCLUSA",
      "NO_SHOW",
      "CONCLUSA",
      "NO_SHOW",
      "ANNULLATA_DA_STUDENTE",
      "ANNULLATA_DA_SISTEMA",
    ]);
    // Confine esatto: 5 studenti distinti (5 === SOGLIA_MINIMA_REPORT) → visibile.
    inserisciStatiNelGruppo(s, AULA_STUDIO_2, F2, studenti, ["CONCLUSA", "CONCLUSA", "CONCLUSA", "CONCLUSA", "NO_SHOW"]);

    const r = await s.come("bibliotecario").get("/report/mensile?anno=2026&mese=11");

    expect(r.status).toBe(200);
    expect(r.body.righe).toEqual([
      {
        aula: { id: AULA_STUDIO_1, nome: "Aula Studio 1", sede: "Biblioteca Centrale" },
        fascia: F1,
        oscurato: true,
        totale: null,
        concluse: null,
        noShow: null,
        annullateDaStudente: null,
        annullateDaSistema: null,
        tassoPresenza: null,
        tassoNoShow: null,
      },
      {
        aula: { id: AULA_STUDIO_2, nome: "Aula Studio 2", sede: "Biblioteca Centrale" },
        fascia: F2,
        oscurato: false,
        totale: 5,
        concluse: 4,
        noShow: 1,
        annullateDaStudente: 0,
        annullateDaSistema: 0,
        tassoPresenza: 80,
        tassoNoShow: 20,
      },
    ]);
  });

  it("RF-025 (RS-07.4, ADR-003) – soglia calcolata per singolo gruppo (aula, fascia) e non sull'intera aula", async () => {
    const s = creaScenario("2026-12-07T08:30");
    const studenti = preparaStudenti(s, 5);
    inserisciStatiNelGruppo(s, AULA_STUDIO_1, F1, studenti, ["CONCLUSA", "CONCLUSA", "CONCLUSA", "CONCLUSA", "CONCLUSA"]);
    inserisciStatiNelGruppo(s, AULA_STUDIO_1, F2, studenti.slice(0, 3), ["CONCLUSA", "NO_SHOW", "CONCLUSA"]);

    const r = await s.come("bibliotecario").get("/report/mensile?anno=2026&mese=11");

    expect(r.status).toBe(200);
    expect(r.body.righe[0].oscurato).toBe(false);
    expect(r.body.righe[1]).toMatchObject({ fascia: F2, oscurato: true, totale: null });
  });

  it("RF-025 (RS-07.4, ADR-003) – assenza di campi personali, studentiDistinti e totali aggregati ricostruibili in JSON e CSV", async () => {
    const s = creaScenario("2026-12-07T08:30");
    const studenti = preparaStudenti(s, 5);
    inserisciStatiNelGruppo(s, AULA_STUDIO_1, F1, studenti, ["CONCLUSA", "CONCLUSA", "CONCLUSA", "CONCLUSA", "NO_SHOW"]);
    inserisciStatiNelGruppo(s, SALETTA, F2, studenti.slice(0, 2), ["CONCLUSA", "NO_SHOW"]);

    const rJson = await s.come("bibliotecario").get("/report/mensile?anno=2026&mese=11");
    expect(rJson.status).toBe(200);
    expect(Object.keys(rJson.body).sort()).toEqual(["anno", "mese", "righe", "sogliaMinima"]);
    for (const riga of rJson.body.righe as RigaReport[]) {
      expect(Object.keys(riga).sort()).toEqual([
        "annullateDaSistema",
        "annullateDaStudente",
        "aula",
        "concluse",
        "fascia",
        "noShow",
        "oscurato",
        "tassoNoShow",
        "tassoPresenza",
        "totale",
      ]);
      expect(Object.keys(riga.aula).sort()).toEqual(["id", "nome", "sede"]);
    }
    asserisciNessunDatoPersonale(rJson.text, studenti);

    const rCsv = await s.come("bibliotecario").get("/report/mensile?anno=2026&mese=11&format=csv");
    expect(rCsv.status).toBe(200);
    asserisciNessunDatoPersonale(rCsv.text, studenti);
    const righeCsv = parseCsv(rCsv.text);
    // Solo intestazione + 2 gruppi effettivi: nessuna riga di totale per aula, sede o globale.
    expect(righeCsv).toHaveLength(3);
  });
});

describe("RF-025 – Esportazione CSV e difesa da CSV Injection (RS-11, ADR-003)", () => {
  it("RF-025 (ADR-003) – esporta CSV con intestazioni HTTP, 12 colonne, null vuoti e decimali con punto e 2 cifre", async () => {
    const s = creaScenario("2026-12-07T08:30");
    const studenti = preparaStudenti(s, 5);
    // Sopra soglia: 2 CONCLUSA, 1 NO_SHOW, 1 ANNULLATA_DA_STUDENTE, 1 ANNULLATA_DA_SISTEMA → 66.67 / 33.33
    inserisciStatiNelGruppo(s, AULA_STUDIO_1, F1, studenti, [
      "CONCLUSA",
      "CONCLUSA",
      "NO_SHOW",
      "ANNULLATA_DA_STUDENTE",
      "ANNULLATA_DA_SISTEMA",
    ]);
    // Sotto soglia: 3 studenti → tutti null
    inserisciStatiNelGruppo(s, AULA_STUDIO_2, F2, studenti.slice(0, 3), ["CONCLUSA", "NO_SHOW", "CONCLUSA"]);
    // Sopra soglia con denominatore zero: tassi null
    inserisciStatiNelGruppo(s, AULA_GIALLA, F3, studenti, [
      "ANNULLATA_DA_STUDENTE",
      "ANNULLATA_DA_STUDENTE",
      "ANNULLATA_DA_SISTEMA",
      "ANNULLATA_DA_SISTEMA",
      "ANNULLATA_DA_SISTEMA",
    ]);

    const r = await s.come("bibliotecario").get("/report/mensile?anno=2026&mese=11&format=csv");

    expect(r.status).toBe(200);
    expect(r.headers["content-type"]).toMatch(/^text\/csv;\s*charset=utf-8/i);
    expect(r.headers["content-disposition"]).toBe('attachment; filename="report-mensile-2026-11.csv"');
    expect(r.headers["x-content-type-options"]).toBe("nosniff");
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(r.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(r.headers["x-powered-by"]).toBeUndefined();
    expect(r.headers["x-correlation-id"]).toMatch(/^[0-9a-f-]{36}$/);

    const righe = parseCsv(r.text);
    expect(righe).toEqual([
      HEADER_CSV.split(","),
      [String(AULA_STUDIO_1), "Aula Studio 1", "Biblioteca Centrale", F1, "false", "5", "2", "1", "1", "1", "66.67", "33.33"],
      [String(AULA_STUDIO_2), "Aula Studio 2", "Biblioteca Centrale", F2, "true", "", "", "", "", "", "", ""],
      [String(AULA_GIALLA), "Aula Gialla", "Polo Economia", F3, "false", "5", "0", "0", "2", "3", "", ""],
    ]);
  });

  const payloadPericolosi = [
    ["uguale (=)", "=CMD|' /C calc'!A0"],
    ["piu (+)", "+SUM(A1:A2)"],
    ["meno (-)", "-2+3"],
    ["chiocciola (@)", "@SUM(1+1)"],
    ["tabulazione (\\t)", "\tFORMULA"],
    ["ritorno a capo (\\r)", "\rFORMULA"],
  ] as const;

  it.each(payloadPericolosi)(
    "RF-025 (ADR-003) – difesa CSV Injection su aulaNome e aulaSede con prefisso %s (JSON invariato)",
    async (_etichetta, payload) => {
      const s = creaScenario("2026-12-07T08:30");
      const studenti = preparaStudenti(s, 5);
      const aulaId = creaAulaDb(s, payload, payload);
      inserisciStatiNelGruppo(s, aulaId, F1, studenti, ["CONCLUSA", "CONCLUSA", "CONCLUSA", "CONCLUSA", "CONCLUSA"]);

      const rCsv = await s.come("bibliotecario").get("/report/mensile?anno=2026&mese=11&format=csv");
      expect(rCsv.status).toBe(200);
      const atteso = `'${payload}`;
      expect(rCsv.text).toContain(`"${atteso}"`);

      const righe = parseCsv(rCsv.text);
      expect(righe[1][1]).toBe(atteso);
      expect(righe[1][2]).toBe(atteso);

      // ADR-003 Decisione 2: in JSON i valori testuali non vengono alterati.
      const rJson = await s.come("bibliotecario").get("/report/mensile?anno=2026&mese=11&format=json");
      expect(rJson.status).toBe(200);
      expect(rJson.body.righe[0].aula.nome).toBe(payload);
      expect(rJson.body.righe[0].aula.sede).toBe(payload);
    },
  );

  it("RF-025 (ADR-003) – escaping RFC 4180 per doppi apici e virgole combinati con formula injection", async () => {
    const s = creaScenario("2026-12-07T08:30");
    const studenti = preparaStudenti(s, 5);
    const nome = '=SUM("A1",1)';
    const sede = 'Sede "Nord", Piano 2';
    const aulaId = creaAulaDb(s, nome, sede);
    inserisciStatiNelGruppo(s, aulaId, F1, studenti, ["CONCLUSA", "CONCLUSA", "CONCLUSA", "CONCLUSA", "CONCLUSA"]);

    const r = await s.come("bibliotecario").get("/report/mensile?anno=2026&mese=11&format=csv");

    expect(r.status).toBe(200);
    expect(r.text).toContain(`"'=SUM(""A1"",1)"`);
    expect(r.text).toContain(`"Sede ""Nord"", Piano 2"`);
    const righe = parseCsv(r.text);
    expect(righe[1][1]).toBe(`'${nome}`);
    expect(righe[1][2]).toBe(sede);
  });
});

describe("RF-025 – Audit REPORT_MENSILE_GENERATO, privacy e rate limiting (RS-09, RS-10.1)", () => {
  it("RF-025 (RS-09.1, RS-09.2, RS-09.3) – registra REPORT_MENSILE_GENERATO per JSON e CSV senza dati personali né conteggi", async () => {
    const s = creaScenario("2026-12-07T08:30");
    const studenti = preparaStudenti(s, 5);
    // Un gruppo sopra soglia e uno sotto soglia per assicurarsi che i conteggi non filtrino nell'audit.
    inserisciStatiNelGruppo(s, AULA_STUDIO_1, F1, studenti, ["CONCLUSA", "CONCLUSA", "CONCLUSA", "CONCLUSA", "NO_SHOW"]);
    inserisciStatiNelGruppo(s, SALETTA, F2, studenti.slice(0, 2), ["CONCLUSA", "NO_SHOW"]);

    const rJson = await s.come("bibliotecario").get("/report/mensile?anno=2026&mese=11");
    expect(rJson.status).toBe(200);

    const rCsv = await s.come("bibliotecario").get("/report/mensile?anno=2026&mese=11&format=csv");
    expect(rCsv.status).toBe(200);

    const audit = eventiAudit(s, "REPORT_MENSILE_GENERATO");
    expect(audit).toHaveLength(2);

    expect(audit[0]).toMatchObject({
      tipo: "REPORT_MENSILE_GENERATO",
      utente_hash: pseudonimo("demo-bibliotecario"),
      esito: "OK",
      correlazione: rJson.headers["x-correlation-id"],
    });
    expect(audit[0].quando).toBeTruthy();
    expect(JSON.parse(audit[0].dettaglio ?? "{}")).toEqual({ periodo: "2026-11", formato: "json" });

    expect(audit[1]).toMatchObject({
      tipo: "REPORT_MENSILE_GENERATO",
      utente_hash: pseudonimo("demo-bibliotecario"),
      esito: "OK",
      correlazione: rCsv.headers["x-correlation-id"],
    });
    expect(audit[1].quando).toBeTruthy();
    expect(JSON.parse(audit[1].dettaglio ?? "{}")).toEqual({ periodo: "2026-11", formato: "csv" });

    const auditSerializzato = JSON.stringify(audit);
    asserisciNessunDatoPersonale(auditSerializzato, studenti);
    expect(auditSerializzato).not.toMatch(/totale|righe|oscurat|concluse|noShow|annullat|tasso/i);
    asserisciNessunDatoPersonale(s.log.righe.join("\n"), studenti);
  });

  it("RF-025 (RS-10.1) – oltre 60 richieste/minuto allo stesso endpoint risponde 429 TROPPE_RICHIESTE", async () => {
    const s = creaScenario("2026-12-07T08:30");
    let ultima = { status: 0, body: {} as { codice?: string } };
    for (let i = 0; i < 61; i++) {
      ultima = await s.come("bibliotecario").get("/report/mensile?anno=2026&mese=11");
    }
    expect(ultima.status).toBe(429);
    expect(ultima.body.codice).toBe("TROPPE_RICHIESTE");
  });
});
