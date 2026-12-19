// Gestione del tempo. Tutte le regole usano l'ora di Roma (A-03, RNF-07).
// Le date sono stringhe "YYYY-MM-DD", gli orari "HH:MM", gli istanti oggetti Date.

export const FUSO_ORARIO = "Europe/Rome";

/** Sorgente dell'ora corrente: in produzione l'orologio di sistema, nei test un orologio finto. */
export interface Orologio {
  adesso(): Date;
}

export const orologioDiSistema: Orologio = { adesso: () => new Date() };

/** Un istante espresso come ora "a muro" di Roma. */
export interface OraLocale {
  data: string; // YYYY-MM-DD
  minuti: number; // minuti dalla mezzanotte, 0–1439
}

const formato = new Intl.DateTimeFormat("en-CA", {
  timeZone: FUSO_ORARIO,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function oraLocale(istante: Date): OraLocale {
  const parti = Object.fromEntries(formato.formatToParts(istante).map((p) => [p.type, p.value]));
  return {
    data: `${parti.year}-${parti.month}-${parti.day}`,
    minuti: Number(parti.hour) * 60 + Number(parti.minute),
  };
}

export function minutiDaOrario(orario: string): number {
  const [ore, minuti] = orario.split(":").map(Number);
  return ore * 60 + minuti;
}

function giorniDallEpoca(data: string): number {
  const [a, m, g] = data.split("-").map(Number);
  return Math.round(Date.UTC(a, m - 1, g) / 86_400_000);
}

/** Indice monotono in minuti di un'ora locale: serve a confrontare e sottrarre orari locali. */
export function minutiAssoluti(data: string, minuti: number): number {
  return giorniDallEpoca(data) * 1440 + minuti;
}

export function minutiAssolutiDi(ora: OraLocale): number {
  return minutiAssoluti(ora.data, ora.minuti);
}

/** "YYYY-MM-DDTHH:MM" → minuti assoluti. */
export function minutiAssolutiDaDataOra(dataOra: string): number {
  const [data, orario] = dataOra.split("T");
  return minutiAssoluti(data, minutiDaOrario(orario));
}

/** Giorni da `da` a `a` (positivo se `a` è dopo `da`). */
export function giorniTra(da: string, a: string): number {
  return giorniDallEpoca(a) - giorniDallEpoca(da);
}

export function aggiungiGiorni(data: string, giorni: number): string {
  const [a, m, g] = data.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, g + giorni)).toISOString().slice(0, 10);
}

/** 0 = domenica … 6 = sabato. */
export function giornoDellaSettimana(data: string): number {
  const [a, m, g] = data.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, g)).getUTCDay();
}

/** "YYYY-MM-DDTHH:MM" in ora di Roma → istante. Usato dall'orologio finto dei test. */
export function istanteDaOraLocale(dataOra: string): Date {
  const [data, orario] = dataOra.split("T");
  const [a, m, g] = data.split("-").map(Number);
  const obiettivo = minutiAssoluti(data, minutiDaOrario(orario));
  let ipotesi = Date.UTC(a, m - 1, g) + minutiDaOrario(orario) * 60_000;
  for (let i = 0; i < 3; i++) {
    const scarto = minutiAssolutiDi(oraLocale(new Date(ipotesi))) - obiettivo;
    if (scarto === 0) break;
    ipotesi -= scarto * 60_000;
  }
  return new Date(ipotesi);
}
