// Rotte dell'API REST (§8 dell'analisi). Ogni rotta dichiara i ruoli ammessi (RS-02).

import { Router } from "express";
import { richiediRuolo, utenteCorrente } from "./auth";
import type { Contesto } from "./contesto";
import { ErroreApplicativo } from "./errori";
import { creaAula, disponibilita, elencoAuleAttive, modificaAula, registraChiusura, trovaAula } from "./servizi/aule";
import { codiceDelGiorno, eseguiCheckin } from "./servizi/checkin";
import { annullaPrenotazione, creaPrenotazione, miePrenotazioni, prenotazioneNonTrovata } from "./servizi/prenotazioni";
import { periodoIso, serializzaReportMensileCsv } from "./domain/report-mensile";
import { consultaAudit, occupazioneGiornaliera, reportMensile } from "./servizi/report";
import {
  idAula,
  idPrenotazione,
  schemaCheckin,
  schemaChiusura,
  schemaModificaAula,
  schemaNuovaAula,
  schemaNuovaPrenotazione,
  schemaQueryAudit,
  schemaQueryData,
  schemaQueryOccupazione,
  schemaQueryReportMensile,
  schemaVuoto,
  valida,
} from "./validazione";

export function rotte(ctx: Contesto): Router {
  const r = Router();
  const studente = richiediRuolo(ctx, "STUDENTE");
  const bibliotecario = richiediRuolo(ctx, "BIBLIOTECARIO");
  const studenteOBibliotecario = richiediRuolo(ctx, "STUDENTE", "BIBLIOTECARIO");
  const admin = richiediRuolo(ctx, "ADMIN");

  // ---- Aule (RF-002, RF-004, RF-005) ----
  r.get("/aule", studenteOBibliotecario, (_req, res) => {
    res.json(elencoAuleAttive(ctx));
  });

  r.get("/aule/:id/disponibilita", studenteOBibliotecario, (req, res) => {
    const id = valida(idAula, req.params.id);
    const { data } = valida(schemaQueryData, req.query);
    res.json(disponibilita(ctx, id, data));
  });

  r.post("/aule", bibliotecario, (req, res) => {
    const dati = valida(schemaNuovaAula, req.body);
    res.status(201).json(creaAula(ctx, utenteCorrente(res), dati, res.locals.correlazione));
  });

  r.patch("/aule/:id", bibliotecario, (req, res) => {
    const id = valida(idAula, req.params.id);
    const modifiche = valida(schemaModificaAula, req.body);
    res.json(modificaAula(ctx, utenteCorrente(res), id, modifiche, res.locals.correlazione));
  });

  r.post("/aule/:id/chiusure", bibliotecario, (req, res) => {
    const id = valida(idAula, req.params.id);
    const dati = valida(schemaChiusura, req.body);
    const esito = registraChiusura(ctx, utenteCorrente(res), id, dati, res.locals.correlazione);
    res.status(dati.soloAnteprima ? 200 : 201).json(esito);
  });

  // A-02 – Il bibliotecario legge il codice di check-in da esporre in aula.
  r.get("/aule/:id/codice-checkin", bibliotecario, (req, res) => {
    const id = valida(idAula, req.params.id);
    const { data } = valida(schemaQueryData, req.query);
    trovaAula(ctx, id);
    res.json({ aulaId: id, data, codice: codiceDelGiorno(ctx, id, data) });
  });

  // ---- Prenotazioni (RF-010…RF-015) ----
  r.post("/prenotazioni", studente, (req, res) => {
    const richiesta = valida(schemaNuovaPrenotazione, req.body);
    res.status(201).json(creaPrenotazione(ctx, utenteCorrente(res), richiesta));
  });

  r.get("/prenotazioni/mie", studente, (_req, res) => {
    res.json(miePrenotazioni(ctx, utenteCorrente(res)));
  });

  r.post("/prenotazioni/:id/checkin", studente, (req, res) => {
    const id = idPrenotazione.safeParse(req.params.id);
    if (!id.success) throw new ErroreApplicativo(404, "PRENOTAZIONE_NON_TROVATA", "La prenotazione non esiste.");
    const { codice } = valida(schemaCheckin, req.body);
    res.json(eseguiCheckin(ctx, utenteCorrente(res), id.data, codice, res.locals.correlazione));
  });

  r.delete("/prenotazioni/:id", studente, (req, res) => {
    const id = idPrenotazione.safeParse(req.params.id);
    if (!id.success) throw prenotazioneNonTrovata();
    valida(schemaVuoto, req.query);
    if (req.body !== undefined) valida(schemaVuoto, req.body);
    res.json(annullaPrenotazione(ctx, utenteCorrente(res), id.data, res.locals.correlazione));
  });

  // ---- Bibliotecari e amministrazione (RF-019, RF-020, RF-025) ----
  r.get("/occupazione", bibliotecario, (req, res) => {
    const { sede, data } = valida(schemaQueryOccupazione, req.query);
    res.json(occupazioneGiornaliera(ctx, sede, data));
  });

  r.get("/report/mensile", bibliotecario, (req, res) => {
    const filtri = valida(schemaQueryReportMensile, req.query);
    const report = reportMensile(ctx, utenteCorrente(res), filtri, res.locals.correlazione);
    if (filtri.format === "csv") {
      const nomeFile = `report-mensile-${periodoIso(filtri.anno, filtri.mese)}.csv`;
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${nomeFile}"`);
      res.send(serializzaReportMensileCsv(report.righe));
      return;
    }
    res.json(report);
  });

  r.get("/audit", admin, (req, res) => {
    const filtri = valida(schemaQueryAudit, req.query);
    res.json(consultaAudit(ctx, utenteCorrente(res), filtri, res.locals.correlazione));
  });

  return r;
}
