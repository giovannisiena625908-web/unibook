# ADR-001 – SQLite come base dati

Stato: approvato · 2026-10-15
Fonte: riunione tecnica di avvio del progetto

## Contesto
UniBook gestisce poche migliaia di prenotazioni al giorno e gira su un singolo server di ateneo.
Il servizio ICT chiede di evitare un database server da installare e mantenere, se non necessario.
Il requisito più delicato è RNF-02: nessuna doppia assegnazione dell'ultimo posto con richieste concorrenti.

## Decisione
Si usa SQLite tramite il modulo integrato di Node.js (node:sqlite), con un unico processo applicativo.
Le operazioni di creazione usano transazioni BEGIN IMMEDIATE, che serializzano le scritture.

## Conseguenze
- Nessun modulo nativo da compilare e nessun database server da gestire.
- La concorrenza dell'ultimo posto (RNF-02, TS-08) è garantita dalle transazioni.
- Il modulo node:sqlite in Node 22 è indicato come sperimentale: rischio accettato, da rivalutare a ogni aggiornamento di Node.
- Se i volumi crescono o servono più processi applicativi, si migrerà a PostgreSQL con un nuovo ADR.
