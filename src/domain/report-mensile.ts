// Regole di dominio pure per il report mensile (RF-025, ADR-003):
// calcolo metriche, soglia di privacy (RS-07.4), controllo periodo e serializzazione CSV sicura.

import { SOGLIA_MINIMA_REPORT } from "../config";
import { ErroreApplicativo } from "../errori";
import type { OraLocale } from "../tempo";

export const INTESTAZIONE_CSV_REPORT_MENSILE =
  "aulaId,aulaNome,aulaSede,fascia,oscurato,totale,concluse,noShow,annullateDaStudente,annullateDaSistema,tassoPresenza,tassoNoShow";

const PREFISSI_FORMULA_CSV = new Set(["=", "+", "-", "@", "\t", "\r"]);

export interface GruppoReportMensileDb {
  aulaId: number;
  aulaNome: string;
  aulaSede: string;
  fascia: string;
  studentiDistinti: number;
  totale: number;
  concluse: number;
  noShow: number;
  annullateDaStudente: number;
  annullateDaSistema: number;
}

export interface RigaReportMensile {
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
}

export function periodoIso(anno: number, mese: number): string {
  return `${anno}-${String(mese).padStart(2, "0")}`;
}

export function intervalloMese(anno: number, mese: number): { inizio: string; fineEsclusa: string } {
  const inizio = `${periodoIso(anno, mese)}-01`;
  const fineEsclusa = mese === 12 ? `${anno + 1}-01-01` : `${periodoIso(anno, mese + 1)}-01`;
  return { inizio, fineEsclusa };
}

/** RF-025, A-03, RNF-07 – Il mese è concluso se strettamente precedente al mese corrente in Europe/Rome. */
export function eMeseConcluso(adesso: OraLocale, anno: number, mese: number): boolean {
  const annoCorrente = Number(adesso.data.slice(0, 4));
  const meseCorrente = Number(adesso.data.slice(5, 7));
  return anno < annoCorrente || (anno === annoCorrente && mese < meseCorrente);
}

export function verificaMeseConcluso(adesso: OraLocale, anno: number, mese: number): void {
  if (!eMeseConcluso(adesso, anno, mese)) {
    throw new ErroreApplicativo(400, "MESE_NON_CONCLUSO", "Il report mensile è disponibile solo per mesi già conclusi.");
  }
}

/** RF-025, ADR-003 – Tasso percentuale (0..100) arrotondato a 2 decimali; null se denominatore === 0. */
export function calcolaTasso(numeratore: number, denominatore: number): number | null {
  if (denominatore === 0) return null;
  return Math.round((numeratore / denominatore) * 10_000) / 100;
}

/** RF-025, RS-07.4 – Costruisce la riga del report applicando l'oscuramento sotto soglia senza esporre studentiDistinti. */
export function costruisciRigaReportMensile(
  gruppo: GruppoReportMensileDb,
  sogliaMinima = SOGLIA_MINIMA_REPORT,
): RigaReportMensile {
  const aula = { id: gruppo.aulaId, nome: gruppo.aulaNome, sede: gruppo.aulaSede };
  if (gruppo.studentiDistinti < sogliaMinima) {
    return {
      aula,
      fascia: gruppo.fascia,
      oscurato: true,
      totale: null,
      concluse: null,
      noShow: null,
      annullateDaStudente: null,
      annullateDaSistema: null,
      tassoPresenza: null,
      tassoNoShow: null,
    };
  }

  const denominatore = gruppo.concluse + gruppo.noShow;
  return {
    aula,
    fascia: gruppo.fascia,
    oscurato: false,
    totale: gruppo.totale,
    concluse: gruppo.concluse,
    noShow: gruppo.noShow,
    annullateDaStudente: gruppo.annullateDaStudente,
    annullateDaSistema: gruppo.annullateDaSistema,
    tassoPresenza: calcolaTasso(gruppo.concluse, denominatore),
    tassoNoShow: calcolaTasso(gruppo.noShow, denominatore),
  };
}

/** RF-025, ADR-003 – Neutralizza la CSV Injection anteponendo un apostrofo ai prefissi di formula. */
export function neutralizzaCsvInjection(valore: string): string {
  if (valore.length > 0 && PREFISSI_FORMULA_CSV.has(valore[0])) {
    return `'${valore}`;
  }
  return valore;
}

/** RFC 4180 – Racchiude il campo tra doppi apici raddoppiando eventuali doppi apici interni. */
export function quotaCsvRfc4180(valore: string): string {
  return `"${valore.replaceAll('"', '""')}"`;
}

function campoTestoSicuroCsv(valore: string): string {
  return quotaCsvRfc4180(neutralizzaCsvInjection(valore));
}

function campoInteroCsv(valore: number | null): string {
  return valore === null ? "" : String(valore);
}

function campoTassoCsv(valore: number | null): string {
  return valore === null ? "" : valore.toFixed(2);
}

/** RF-025, ADR-003 – Serializza le righe del report mensile in CSV UTF-8 con difesa da CSV Injection. */
export function serializzaReportMensileCsv(righe: RigaReportMensile[]): string {
  const linee = [INTESTAZIONE_CSV_REPORT_MENSILE];
  for (const r of righe) {
    linee.push(
      [
        String(r.aula.id),
        campoTestoSicuroCsv(r.aula.nome),
        campoTestoSicuroCsv(r.aula.sede),
        quotaCsvRfc4180(r.fascia),
        String(r.oscurato),
        campoInteroCsv(r.totale),
        campoInteroCsv(r.concluse),
        campoInteroCsv(r.noShow),
        campoInteroCsv(r.annullateDaStudente),
        campoInteroCsv(r.annullateDaSistema),
        campoTassoCsv(r.tassoPresenza),
        campoTassoCsv(r.tassoNoShow),
      ].join(","),
    );
  }
  return linee.join("\n");
}
