// Errori applicativi: stato HTTP, codice stabile e messaggio per l'utente (formato di §6 dell'analisi).
// Il messaggio non contiene mai dettagli tecnici (RS-08).

export class ErroreApplicativo extends Error {
  constructor(
    public readonly stato: number,
    public readonly codice: string,
    messaggio: string,
  ) {
    super(messaggio);
    this.name = "ErroreApplicativo";
  }
}

export const nonAutenticato = () =>
  new ErroreApplicativo(401, "NON_AUTENTICATO", "Devi accedere per usare il servizio.");

export const vietato = () =>
  new ErroreApplicativo(403, "ACCESSO_NEGATO", "Non hai i permessi per questa operazione.");

export const nonTrovato = (cosa = "La risorsa") =>
  new ErroreApplicativo(404, "NON_TROVATO", `${cosa} non esiste.`);

export const inputNonValido = (campi: string[]) =>
  new ErroreApplicativo(
    400,
    "INPUT_NON_VALIDO",
    campi.length ? `Dati non validi: ${campi.join(", ")}.` : "Dati non validi.",
  );
