// Dati di prova SINTETICI (RS-07.2): persone, matricole ed email sono inventate.
// Il dominio example.org è riservato agli esempi e non appartiene a nessuno.

import type { Database } from "./connessione";

export const UTENTI_DEMO = [
  { username: "studente1", ruolo: "STUDENTE", matricola: "D000001", nome: "Studente Uno" },
  { username: "studente2", ruolo: "STUDENTE", matricola: "D000002", nome: "Studente Due" },
  { username: "studente3", ruolo: "STUDENTE", matricola: "D000003", nome: "Studente Tre" },
  { username: "bibliotecario", ruolo: "BIBLIOTECARIO", matricola: null, nome: "Bibliotecario Demo" },
  { username: "admin", ruolo: "ADMIN", matricola: null, nome: "Amministratore Demo" },
  { username: "ospite", ruolo: "OSPITE", matricola: null, nome: "Utente Senza Ruolo" },
] as const;

export const AULE_DEMO = [
  { nome: "Aula Studio 1", sede: "Biblioteca Centrale", capienza: 40 },
  { nome: "Aula Studio 2", sede: "Biblioteca Centrale", capienza: 20 },
  { nome: "Saletta Silenzio", sede: "Biblioteca Centrale", capienza: 2 },
  { nome: "Aula Gialla", sede: "Polo Economia", capienza: 30 },
] as const;

export function popolaDatiDemo(db: Database): void {
  const giaPopolato = db.prepare("SELECT COUNT(*) AS n FROM utenti").get() as { n: number };
  if (giaPopolato.n > 0) return;

  const inserisciUtente = db.prepare(
    `INSERT INTO utenti (sso_subject, username, ruolo, matricola, email, nome_visualizzato)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  for (const u of UTENTI_DEMO) {
    inserisciUtente.run(`demo-${u.username}`, u.username, u.ruolo, u.matricola, `${u.username}@unibook.example.org`, u.nome);
  }

  const inserisciAula = db.prepare("INSERT INTO aule (nome, sede, capienza) VALUES (?, ?, ?)");
  for (const a of AULE_DEMO) inserisciAula.run(a.nome, a.sede, a.capienza);
}
