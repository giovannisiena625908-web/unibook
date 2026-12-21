# Diario dell'agente - UniBook

- **Strumento usato:** App desktop di Antigravity (al posto di Gemini CLI da terminale)
- **Membri del gruppo:** Nome 1, Nome 2, ...
- **Requisiti sviluppati:** RF-022, RF-025

---

## Fase 1 - RF-022 (Specifiche, ADR, Wiki)
- **Prompt dato:** (copia-incolla il prompt esatto mandato ad Antigravity)
- **Risultato / Errori dell'agente:** (es. ha creato la bozza nel posto giusto? ha citato le fonti? ha segnalato contraddizioni? ha provato a toccare `docs/raw/`?)
- **Correzione fatta:** (cosa gli avete scritto per correggerlo o cosa avete sistemato a mano)
- **Dati utili:** pagine create/aggiornate = ..., affermazioni senza fonte = ..., contraddizioni trovate dal lint = ...

## Fase 2 - RF-022 (Test e Codice)
- **Prompt test (rossi):** ...
- **Controllo test:** quanti test generati = ..., tutti rossi prima del codice? sì/no, ha modificato altri file oltre a `tests/`? sì/no
- **Prompt implementazione:** ...
- **Controllo codice:** tutti verdi al primo giro? sì/no, `git diff tests/` vuoto? sì/no, interventi umani = ...
- **Errori e correzioni:** ...

## Fase 1 e 2 - RF-025
- (stesso schema sopra)

## Fase 3 - Sicurezza (TS-01...TS-10) e Documentazione (§8, §12)
- **Prompt dato:** ...
- **Violazioni segnalate:** ... (quante confermate da un test / falsi positivi / trovate solo da voi)
- **Correzioni fatte:** ...