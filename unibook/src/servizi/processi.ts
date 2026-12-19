// Processi pianificati del "Sistema" (§3): ogni 5 minuti.
// RF-016 no-show, conclusione delle prenotazioni PRESENTE, RF-017 promemoria.

import type { Contesto } from "../contesto";
import { eConclusa, eNoShow, eTempoDiPromemoria } from "../domain/regole";
import { aggiungiGiorni, oraLocale } from "../tempo";

export function eseguiProcessiPianificati(ctx: Contesto) {
  const adesso = oraLocale(ctx.orologio.adesso());
  const daIeri = aggiungiGiorni(adesso.data, -1);
  const esito = { noShow: 0, concluse: 0, promemoria: 0 };

  const candidate = ctx.db
    .prepare(
      `SELECT p.id, p.data, p.fascia, p.stato, p.promemoria_inviato, a.nome AS aula, u.email
       FROM prenotazioni p JOIN aule a ON a.id = p.aula_id JOIN utenti u ON u.id = p.studente_id
       WHERE p.stato IN ('CONFERMATA', 'PRESENTE') AND p.data >= ?`,
    )
    .all(daIeri) as {
    id: string;
    data: string;
    fascia: string;
    stato: string;
    promemoria_inviato: number;
    aula: string;
    email: string;
  }[];

  const cambiaStato = ctx.db.prepare("UPDATE prenotazioni SET stato = ? WHERE id = ?");
  const segnaPromemoria = ctx.db.prepare("UPDATE prenotazioni SET promemoria_inviato = 1 WHERE id = ?");

  for (const p of candidate) {
    if (eNoShow(adesso, p)) {
      cambiaStato.run("NO_SHOW", p.id);
      esito.noShow++;
    } else if (eConclusa(adesso, p)) {
      cambiaStato.run("CONCLUSA", p.id);
      esito.concluse++;
    } else if (p.stato === "CONFERMATA" && !p.promemoria_inviato && eTempoDiPromemoria(adesso, p)) {
      ctx.notificatore.invia({
        a: p.email,
        oggetto: "Promemoria prenotazione",
        testo: `Tra poco inizia la tua prenotazione in ${p.aula} (${p.data}, ${p.fascia}).`,
      });
      segnaPromemoria.run(p.id);
      esito.promemoria++;
    }
  }

  if (esito.noShow || esito.concluse || esito.promemoria) ctx.log.info("processi_pianificati", esito);
  return esito;
}
