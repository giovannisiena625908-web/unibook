# Regole della wiki di UniBook

Sei il manutentore di questa wiki. Le persone portano le fonti in docs/raw/;
tu scrivi e aggiorni le pagine in wiki/. Non modificare mai docs/raw/.

## Struttura
- entita/     una pagina per entità di dominio (es. aula.md, prenotazione.md, studente.md)
- concetti/   regole e termini (es. fascia-oraria.md, no-show.md, penalita.md, check-in.md)
- decisioni/  una pagina per ADR o decisione del committente
- index.md    catalogo: per ogni pagina, link e una riga di sintesi
- log.md      registro, solo in aggiunta: data, operazione, fonte, pagine toccate

## Ogni pagina
- Inizia con una sintesi di 2 righe
- Cita la fonte di ogni affermazione: (fonte: raw/nome-file.md, sezione)
- Riporta i codici dei requisiti quando esistono (RF-xxx, RS-xx, ADR-xxx)
- Collega le pagine correlate con [[nome-pagina]]
- Nomi dei file in minuscolo, parole separate da trattini

## Contraddizioni
Se una fonte nuova contraddice la wiki, non scegliere tu quale versione vale:
scrivi "⚠ Contraddizione" in entrambe le pagine coinvolte, con le due fonti in conflitto,
e chiedi una decisione. Una contraddizione si chiude solo con un ADR approvato.
