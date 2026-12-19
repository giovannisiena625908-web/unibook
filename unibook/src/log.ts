// Log applicativo in formato JSON, una riga per evento.
// RS-09.3: mai email, nomi, matricole, cookie, token, codici di check-in o segreti.

export interface Logger {
  info(evento: string, dati?: Record<string, unknown>): void;
  errore(evento: string, dati?: Record<string, unknown>): void;
}

export const loggerConsole: Logger = {
  info: (evento, dati) => console.log(JSON.stringify({ livello: "info", evento, quando: new Date().toISOString(), ...dati })),
  errore: (evento, dati) => console.error(JSON.stringify({ livello: "errore", evento, quando: new Date().toISOString(), ...dati })),
};

/** Logger per i test: tiene le righe in memoria, così si può verificare cosa viene scritto. */
export class LoggerInMemoria implements Logger {
  readonly righe: string[] = [];
  info(evento: string, dati?: Record<string, unknown>) {
    this.righe.push(JSON.stringify({ livello: "info", evento, ...dati }));
  }
  errore(evento: string, dati?: Record<string, unknown>) {
    this.righe.push(JSON.stringify({ livello: "errore", evento, ...dati }));
  }
}
