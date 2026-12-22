// Validazione degli input con schemi dichiarativi (RS-04).
// Gli oggetti sono "strict": un campo non previsto rende la richiesta non valida (RS-04.2).

import { z } from "zod";
import { CAPIENZA_MAX, CAPIENZA_MIN } from "./config";
import { inputNonValido } from "./errori";

const dataValida = (s: string) => {
  const [a, m, g] = s.split("-").map(Number);
  const d = new Date(Date.UTC(a, m - 1, g));
  return d.getUTCFullYear() === a && d.getUTCMonth() === m - 1 && d.getUTCDate() === g;
};

export const data = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(dataValida);
export const orario = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const dataOra = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/)
  .refine((s) => dataValida(s.slice(0, 10)));

const testoBreve = z.string().trim().min(1).max(80);

export const schemaNuovaPrenotazione = z.strictObject({
  aulaId: z.number().int().positive(),
  data,
  fascia: orario,
});

export const schemaCheckin = z.strictObject({
  codice: z.string().regex(/^[A-Z0-9]{6}$/),
});

export const schemaNuovaAula = z.strictObject({
  nome: testoBreve,
  sede: testoBreve,
  capienza: z.number().int().min(CAPIENZA_MIN).max(CAPIENZA_MAX),
});

export const schemaModificaAula = z
  .strictObject({
    nome: testoBreve.optional(),
    sede: testoBreve.optional(),
    capienza: z.number().int().min(CAPIENZA_MIN).max(CAPIENZA_MAX).optional(),
    stato: z.enum(["ATTIVA", "CHIUSA"]).optional(),
  })
  .refine((o) => Object.keys(o).length > 0);

export const schemaChiusura = z
  .strictObject({
    dal: dataOra,
    al: dataOra,
    motivo: z.string().trim().min(1).max(200),
    soloAnteprima: z.boolean().optional(),
  })
  .refine((o) => o.dal < o.al, { path: ["al"] });

export const schemaQueryData = z.object({ data });
export const schemaQueryOccupazione = z.object({ sede: testoBreve, data });
export const schemaQueryAudit = z.object({
  dal: data.optional(),
  al: data.optional(),
  tipo: z.string().regex(/^[A-Z_]{1,40}$/).optional(),
});
export const schemaQueryReportMensile = z.strictObject({
  anno: z
    .string()
    .regex(/^\d{4}$/)
    .transform(Number)
    .refine((a) => a >= 1970 && a <= 9999),
  mese: z
    .string()
    .regex(/^(0[1-9]|1[0-2])$/)
    .transform(Number),
  format: z.enum(["json", "csv"]).default("json"),
});

export const idAula = z.coerce.number().int().positive();
export const idPrenotazione = z.uuid();
export const schemaVuoto = z.strictObject({});

/** Valida `input` con `schema`; in caso di errore risponde 400 INPUT_NON_VALIDO con i campi errati. */
export function valida<T>(schema: z.ZodType<T>, input: unknown): T {
  const esito = schema.safeParse(input);
  if (!esito.success) {
    const campi = [...new Set(esito.error.issues.map((i) => i.path.join(".")).filter(Boolean))];
    throw inputNonValido(campi);
  }
  return esito.data;
}
