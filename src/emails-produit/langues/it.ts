import type { TraductionsEmails } from '../traductions';

/** Les e-mails du produit en italien. La clé est celle du catalogue ; le lien du bouton vient de lui (`traductions.ts`). */
export const IT: TraductionsEmails = {
  emails: {
    credit_epuise: {
      sujet: 'Credito IA esaurito: i suoi agenti IA non rispondono più',
      corps: [
        'Buongiorno,',
        'Il credito IA dello spazio {{espace}} è esaurito. I suoi agenti IA, compreso il risponditore automatico, non rispondono più: i messaggi che avrebbero gestito arrivano in «Da gestire» nell’Inbox, per il suo team.',
        'Ricarichi il credito perché riprendano a rispondere, dalla console o chiedendolo alla sua IA.',
        'Questo avviso viene inviato al massimo una volta al giorno.',
      ].join('\n\n'),
      bouton: 'Ricarica il credito IA',
    },
    numero_suspendu_fin: {
      sujet: 'Il suo numero WhatsApp non invia più messaggi',
      corps: [
        'Buongiorno,',
        'L’abbonamento del numero WhatsApp fornito allo spazio {{espace}} è terminato: gli invii da questo numero sono interrotti (risposte dall’Inbox, campagne, scenari, agenti IA e API).',
        'Il numero resta riservato al suo spazio fino al giorno {{date_liberation}}. Per mantenerlo, si riabboni prima di quella data dalla pagina «Collega WhatsApp» della console, oppure lo chieda alla sua IA: riavrà lo stesso numero, senza riconfigurare nulla.',
        'Dopo quella data, il numero verrà liberato e non potrà più esserle restituito.',
      ].join('\n\n'),
      bouton: 'Apri «Collega WhatsApp»',
    },
    numero_suspendu_impaye: {
      sujet: 'Il suo numero WhatsApp non invia più messaggi',
      corps: [
        'Buongiorno,',
        'Il rinnovo dell’abbonamento del numero WhatsApp fornito allo spazio {{espace}} risulta non pagato da 7 giorni: gli invii da questo numero sono interrotti (risposte dall’Inbox, campagne, scenari, agenti IA e API).',
        'Paghi la fattura dalla pagina «Collega WhatsApp» della console («Gestisci il mio abbonamento»), oppure lo chieda alla sua IA: gli invii riprendono appena il pagamento è effettuato.',
      ].join('\n\n'),
      bouton: 'Apri «Collega WhatsApp»',
    },
    numero_rappel_liberation: {
      sujet: 'Il suo numero WhatsApp verrà liberato il giorno {{date_liberation}}',
      corps: [
        'Buongiorno,',
        'L’abbonamento del numero WhatsApp fornito allo spazio {{espace}} è terminato, e il numero verrà liberato il giorno {{date_liberation}}: lascerà il suo spazio e non potrà più esserle restituito.',
        'Per mantenerlo, si riabboni prima di quella data dalla pagina «Collega WhatsApp» della console, oppure lo chieda alla sua IA.',
      ].join('\n\n'),
      bouton: 'Apri «Collega WhatsApp»',
    },
    numero_libere: {
      sujet: 'Il suo numero WhatsApp è stato liberato',
      corps: [
        'Buongiorno,',
        'L’abbonamento del numero WhatsApp fornito allo spazio {{espace}} è terminato da 7 giorni, quindi il numero è stato liberato: non fa più parte del suo spazio e non può più esserle restituito.',
        'Per continuare con WhatsApp, colleghi un altro numero dalla pagina «Collega WhatsApp» della console.',
      ].join('\n\n'),
      bouton: 'Apri «Collega WhatsApp»',
    },
    aide_connexion: {
      sujet: 'Il suo numero WhatsApp non è ancora collegato',
      corps: [
        'Buongiorno,',
        'Ha iniziato a collegare il numero dello spazio {{espace}} e mancano solo pochi minuti. Riapra «Collega WhatsApp».',
        'Una schermata la blocca? Ci invii uno screenshot dalla pagina Assistenza ({{lien_support}}) e le rispondiamo.',
      ].join('\n\n'),
      bouton: 'Riprendere il collegamento',
    },
    aide_connexion_perdue: {
      sujet: 'Il suo numero WhatsApp: resta da completare il collegamento',
      corps: [
        'Buongiorno,',
        'La finestra di Meta si è chiusa o ha perso il collegamento con la nostra pagina. Succede spesso, e lei non ha rotto nulla.',
        'Riapra «Collega WhatsApp»: Meta di solito riprende ciò che ha già compilato. Non chiuda nessuna pagina prima di aver premuto l’ultimo pulsante di Meta: «Finish» o «Continue to feature setup» (il nome può variare). Il numero è collegato solo dopo questo clic; la carta di credito può aspettare.',
      ].join('\n\n'),
      bouton: 'Riprendere il collegamento',
    },
    aide_connexion_code: {
      sujet: 'Il codice di Meta: come confermarlo',
      corps: [
        'Buongiorno,',
        'Era quasi alla fine. Sul telefono, apra in WhatsApp Business il messaggio di «Facebook Business», tocchi «Connect», poi scansioni o incolli il codice.',
        'Torni quindi su Meta e arrivi fino all’ultimo pulsante: «Finish» o «Continue to feature setup» (il nome può variare). Il numero è collegato solo dopo questo clic; la carta di credito può aspettare.',
      ].join('\n\n'),
      bouton: 'Riprendere il collegamento',
    },
    aide_connexion_compte: {
      sujet: 'Quale account Meta scegliere?',
      corps: [
        'Buongiorno,',
        'La sua azienda è nell’elenco? La scelga. Altrimenti, scelga «Create a business portfolio» e ne inserisca il nome.',
        'In questo passaggio non serve alcuna carta di credito.',
      ].join('\n\n'),
      bouton: 'Riprendere il collegamento',
    },
    aide_connexion_finie: {
      sujet: 'Il suo numero WhatsApp: su Meta è tutto fatto, manca solo un pulsante',
      corps: [
        'Buongiorno,',
        'Ha completato i passaggi di Meta per il numero dello spazio {{espace}}, ma la nostra pagina non ha ricevuto la fine del collegamento: il suo numero non è ancora collegato.',
        'Riapra «Collega WhatsApp» e riprenda il collegamento: Meta di solito riprende ciò che ha già compilato. Tenga aperta la pagina finché non le segnala che il numero è collegato.',
      ].join('\n\n'),
      bouton: 'Riprendere il collegamento',
    },
    coexistence_coupee: {
      sujet: 'Il suo numero WhatsApp non invia più messaggi con Messaging Me',
      corps: [
        'Buongiorno,',
        'Meta ha interrotto il collegamento tra la sua app WhatsApp Business e Messaging Me per il numero {{numero}} dello spazio {{espace}}. {{cause}}',
        'Da allora, nessun messaggio parte più da Messaging Me (risposte dall’Inbox, campagne, scenari, agenti IA e API), e le campagne WhatsApp in corso sono in pausa.',
        'Per ripristinare il collegamento, apra l’app WhatsApp Business sul telefono, poi scelga di nuovo di mantenerla dalla pagina «Collega WhatsApp» della console, come la prima volta, oppure lo chieda alla sua IA. Le campagne riprendono appena il collegamento è ripristinato. Se in questa occasione Meta crea un nuovo account WhatsApp, verifichi i suoi modelli, poi rilanci manualmente le campagne.',
      ].join('\n\n'),
      bouton: 'Apri «Collega WhatsApp»',
    },
    essai_rappel: {
      sujet: 'La sua prova del piano {{formule}} termina il giorno {{date_fin_essai}}',
      corps: [
        'Buongiorno,',
        'La prova gratuita del piano {{formule}} dello spazio {{espace}} termina il giorno {{date_fin_essai}}.',
        'Per mantenere il piano {{formule}}, lo paghi dalla pagina «Piano» della console, oppure lo chieda alla sua IA. Altrimenti, a quella data il suo spazio torna al piano Free: nulla viene cancellato, e pagando il piano tutto si riapre.',
      ].join('\n\n'),
      bouton: 'Paga il piano {{formule}}',
    },
    essai_fini: {
      sujet: 'La sua prova del piano {{formule}} è terminata',
      corps: [
        'Buongiorno,',
        'La prova gratuita del piano {{formule}} dello spazio {{espace}} è terminata: il suo spazio è tornato al piano Free. Nulla è stato cancellato.',
        'Per riavere il piano {{formule}}, lo paghi dalla pagina «Piano» della console, oppure lo chieda alla sua IA: tutto si riapre subito.',
      ].join('\n\n'),
      bouton: 'Paga il piano {{formule}}',
    },
    pro_suite_numero: {
      sujet: 'Il suo piano Pro termina il giorno {{date_fin_pro}}: e il suo numero?',
      corps: [
        'Buongiorno,',
        'Il piano Pro dello spazio {{espace}} termina il giorno {{date_fin_pro}}. Il numero WhatsApp che le abbiamo fornito era incluso.',
        'A quella data, il numero resta suo: costerà {{prix_numero}} al mese, IVA esclusa, addebitati sulla stessa carta del piano Pro, senza riconfigurare nulla.',
        'Se preferisce restituirlo, lo scelga nella pagina «Piano» della console, oppure lo chieda alla sua IA: gli invii da questo numero si interromperanno alla fine del piano Pro, poi il numero verrà liberato 7 giorni dopo.',
      ].join('\n\n'),
      bouton: 'Apri la pagina «Piano»',
    },
    credit_bas: {
      sujet: 'Credito IA quasi esaurito: saldo {{solde}}',
      corps: [
        'Buongiorno,',
        'Il credito IA dello spazio {{espace}} è sceso sotto 0,50 €: il saldo è di {{solde}}. Quando arriverà a zero, i suoi agenti IA, compreso il risponditore automatico, non risponderanno più, e i messaggi arriveranno in «Da gestire» nell’Inbox.',
        'Ricarichi subito, dalla console o chiedendolo alla sua IA, perché continuino a rispondere senza interruzioni.',
      ].join('\n\n'),
      bouton: 'Ricarica il credito IA',
    },
    credit_whatsapp_bas: {
      sujet: 'Linea di credito quasi esaurita: saldo {{solde}}',
      corps: [
        'Buongiorno,',
        'Il saldo della linea di credito dello spazio {{espace}} è sceso sotto 10 €: ora è di {{solde}}. Quando arriverà a zero, nessun messaggio WhatsApp partirà più dal suo numero, comprese le risposte ai suoi clienti, e le sue campagne andranno in pausa.',
        'Ricarichi subito, dalla console o chiedendolo alla sua IA, perché i suoi messaggi continuino a partire.',
      ].join('\n\n'),
      bouton: 'Ricarica la linea di credito',
    },
    credit_whatsapp_epuise: {
      sujet: 'Linea di credito esaurita: i messaggi WhatsApp non partono più',
      corps: [
        'Buongiorno,',
        'La linea di credito dello spazio {{espace}} è esaurita. Nessun messaggio WhatsApp parte più dal suo numero, comprese le risposte ai suoi clienti: le sue campagne sono in pausa, e le conversazioni che il risponditore automatico avrebbe gestito arrivano in «Da gestire» nell’Inbox.',
        'Ricarichi la linea di credito, dalla console o chiedendolo alla sua IA: le sue campagne riprendono da sole.',
        'Questo avviso viene inviato al massimo una volta al giorno.',
      ].join('\n\n'),
      bouton: 'Ricarica la linea di credito',
    },
    budget_messages_seuil: {
      sujet: 'Budget dei messaggi WhatsApp: raggiunto l’80%',
      corps: [
        'Buongiorno,',
        'I messaggi WhatsApp dello spazio {{espace}} hanno raggiunto l’80% del suo budget mensile di {{budget}}, IVA esclusa, calcolati alla tariffa più alta di Meta. Una volta raggiunto il budget, Messaging Me non invierà più alcun messaggio fatturato da Meta fino al 1º del mese prossimo. I messaggi che Meta non fattura, come la risposta a un cliente che ha appena scritto, continueranno a partire.',
        'Per aumentare il budget, lo chieda alla sua IA.',
      ].join('\n\n'),
      bouton: null,
    },
    budget_messages_atteint: {
      sujet: 'Budget WhatsApp raggiunto: i messaggi a pagamento sono fermi',
      corps: [
        'Buongiorno,',
        'Lo spazio {{espace}} ha raggiunto il suo budget mensile dei messaggi WhatsApp, {{budget}}, IVA esclusa. Messaging Me non invia più alcun messaggio fatturato da Meta fino al 1º del mese prossimo: le sue campagne si fermano qui, e i destinatari rimanenti non ricevono nulla. I messaggi che Meta non fattura, come la risposta a un cliente che ha appena scritto, continuano a partire.',
        'Per aumentare il budget, lo chieda alla sua IA. Questo avviso viene inviato al massimo una volta al mese e per importo di budget.',
      ].join('\n\n'),
      bouton: null,
    },
    paiement_refuse_numero: {
      sujet: 'Il pagamento del suo numero WhatsApp non è riuscito',
      corps: [
        'Buongiorno,',
        'Il pagamento del rinnovo del numero WhatsApp fornito allo spazio {{espace}} non è riuscito. Il nostro fornitore di servizi di pagamento riproverà nei prossimi giorni.',
        'Senza pagamento, gli invii da questo numero verranno interrotti il giorno {{date_coupure}} (risposte dall’Inbox, campagne, scenari, agenti IA e API). Aggiorni la sua carta dalla pagina «Collega WhatsApp» della console («Gestisci il mio abbonamento»), oppure lo chieda alla sua IA.',
      ].join('\n\n'),
      bouton: 'Aggiorna la mia carta',
    },
    paiement_refuse_pro: {
      sujet: 'Il pagamento del suo piano Pro non è riuscito',
      corps: [
        'Buongiorno,',
        'Il pagamento del rinnovo del piano Pro dello spazio {{espace}} non è riuscito. Il nostro fornitore di servizi di pagamento riproverà nei prossimi giorni.',
        'Senza pagamento, lo spazio tornerà al piano Free, con i suoi limiti. Aggiorni la sua carta dalla pagina «Piano» della console, oppure lo chieda alla sua IA.',
      ].join('\n\n'),
      bouton: 'Aggiorna la mia carta',
    },
    agence_credit_bientot: {
      sujet: 'Ricarichi il credito della sua agenzia prima del {{date_echeance}}',
      corps: [
        'Buongiorno,',
        'Il credito della sua agenzia (spazio {{espace}}) non copre ciò che si rinnova dal {{date_echeance}}: mancano {{manque}} IVA esclusa per il prossimo mese.',
        'Senza ricarica, i clienti non più coperti passano al piano Free alla loro scadenza, e le sue opzioni si fermano. Nulla sarà cancellato. Ricarichi dalla scheda «Fatturazione».',
      ].join('\n\n'),
      bouton: 'Ricarica il mio credito',
    },
    credit_whatsapp_bas_client: {
      sujet: '{{client}}: linea di credito quasi esaurita',
      corps: [
        'Buongiorno,',
        'Il saldo della linea di credito del suo cliente {{client}} scende sotto i 10 €: restano {{solde}}. Quando arriverà a zero, nessun messaggio WhatsApp partirà più dal suo numero, comprese le risposte ai suoi clienti, e le sue campagne si metteranno in pausa.',
        'La ricarichi in «Clienti», «Gestisci».',
      ].join('\n\n'),
      bouton: 'Ricarica per questo cliente',
    },
    credit_whatsapp_epuise_client: {
      sujet: '{{client}}: i messaggi WhatsApp non partono più',
      corps: [
        'Buongiorno,',
        'La linea di credito del suo cliente {{client}} è esaurita. Nessun messaggio WhatsApp parte più dal suo numero, comprese le risposte ai suoi clienti, e le sue campagne sono in pausa.',
        'La ricarichi in «Clienti», «Gestisci»: le sue campagne riprendono da sole.',
        'Questo avviso viene inviato al massimo una volta al giorno.',
      ].join('\n\n'),
      bouton: 'Ricarica per questo cliente',
    },
    agence_credit_insuffisant: {
      sujet: 'Credito insufficiente: alcuni clienti della sua agenzia sono nel piano Free',
      corps: [
        'Buongiorno,',
        'Il credito della sua agenzia (spazio {{espace}}) non basta più per pagare tutti i suoi clienti. Passati al piano Free, con i suoi limiti: {{clients}}.',
        'Nulla viene cancellato. Appena ricarica, ognuno ritrova il suo piano, senza rifare nulla.',
      ].join('\n\n'),
      bouton: 'Ricarica il mio credito',
    },
    paiement_refuse_solo: {
      sujet: 'Il pagamento del suo piano Solo non è riuscito',
      corps: [
        'Buongiorno,',
        'Il pagamento del rinnovo del piano Solo dello spazio {{espace}} non è riuscito. Il nostro fornitore di servizi di pagamento riproverà nei prossimi giorni.',
        'Senza pagamento, lo spazio tornerà al piano Free, con i suoi limiti. Aggiorni la sua carta dalla pagina «Piano» della console, oppure lo chieda alla sua IA.',
      ].join('\n\n'),
      bouton: 'Aggiorna la mia carta',
    },
    paiement_refuse_pro_option: {
      sujet: 'Il pagamento del suo piano Pro non è riuscito',
      corps: [
        'Buongiorno,',
        'Il pagamento del rinnovo del piano Pro dello spazio {{espace}} non è riuscito. Il nostro fornitore di servizi di pagamento riproverà nei prossimi giorni.',
        'Senza pagamento, lo spazio tornerà al piano Free, con i suoi limiti, e con il piano Pro terminerà anche l’opzione Linea di credito: i messaggi WhatsApp dei numeri dell’opzione si interromperanno, comprese le risposte ai suoi clienti. Il saldo della linea di credito viene conservato. Aggiorni la sua carta dalla pagina «Piano» della console, oppure lo chieda alla sua IA.',
      ].join('\n\n'),
      bouton: 'Aggiorna la mia carta',
    },
    paiement_refuse_option_wa: {
      sujet: 'Il pagamento della sua opzione Linea di credito non è riuscito',
      corps: [
        'Buongiorno,',
        'Il pagamento del rinnovo dell’opzione Linea di credito dello spazio {{espace}} non è riuscito. Il nostro fornitore di servizi di pagamento riproverà nei prossimi giorni.',
        'Senza pagamento, i messaggi WhatsApp dei numeri dell’opzione si interromperanno, comprese le risposte ai suoi clienti. Aggiorni la sua carta dalla scheda Linea di credito della pagina «Piano» della console.',
      ].join('\n\n'),
      bouton: 'Aggiorna la mia carta',
    },
    option_wa_sans_droit: {
      sujet: 'La sua opzione Linea di credito è stata disdetta',
      corps: [
        'Buongiorno,',
        'L’opzione Linea di credito dello spazio {{espace}} è stata pagata quando il piano dello spazio non la prevedeva più, per esempio dopo la fine di una prova del piano Pro. L’abbiamo disdetta: i numeri dell’opzione non inviano tramite la linea di credito.',
        'Per qualsiasi domanda su questo pagamento, ci contatti dalla pagina Assistenza della console.',
      ].join('\n\n'),
      bouton: 'Vedi il mio piano',
    },
    ligne_credit_disponible: {
      sujet: 'I suoi messaggi WhatsApp, pagati presso Messaging Me',
      corps: [
        'Buongiorno,',
        'Il piano dello spazio {{espace}} è attivo: ora può pagare i suoi messaggi WhatsApp presso Messaging Me, senza carta presso Meta, {{prix_ligne}} al mese per numero, IVA esclusa.',
        'Un numero collegato senza l’app WhatsApp Business mantiene le sue conversazioni, i suoi modelli vengono copiati e la loro qualità riparte da zero; i messaggi di un numero che resta nell’app si pagano ancora con la sua carta presso Meta.',
      ].join('\n\n'),
      bouton: 'Attiva l’opzione',
    },
    annonce_solo: {
      sujet: 'Novità: la console Messaging Me a {{prix_solo_mois}} al mese, IVA esclusa',
      corps: [
        'Buongiorno,',
        'Lo spazio {{espace}} è nel piano Free. Oggi apriamo Solo: la console di Messaging Me per una sola persona, a {{prix_solo_mois}} al mese, IVA esclusa, o {{prix_solo_an}} all’anno, IVA esclusa.',
        'Risponde ai suoi clienti nell’Inbox, crea i suoi scenari, segue le sue statistiche, e l’assistente costruisce con lei il suo agente IA, per 250 contatti invece di 100. Il suo widget non riporta più la dicitura «Messaging Me».',
        'Il piano Solo si attiva nella pagina Piano, con un clic, senza prova. Per un team, Pro resta disponibile nello stesso punto.',
      ].join('\n\n'),
      bouton: 'Vedi il piano Solo',
    },
    annonce_plusieurs_numeros: {
      sujet: 'Novità: due numeri WhatsApp con il piano Solo, quattro con il Pro',
      corps: [
        'Buongiorno,',
        'Ha un secondo numero WhatsApp, per un’altra città o un’altra attività? Ora può aggiungersi al primo, con un solo piano e senza costi aggiuntivi.',
        'Il piano Solo comprende 2 numeri e 250 contatti in tutto, a {{prix_solo}} al mese, IVA esclusa. Il piano Pro comprende 4 numeri e 1.000 contatti in tutto, a {{prix_pro}} al mese, IVA esclusa. Ogni numero mantiene le sue conversazioni.',
        'Scelga il suo piano, poi ci scriva dalla pagina Assistenza della console: colleghiamo noi il suo secondo numero.',
      ].join('\n\n'),
      bouton: 'Vedi i piani',
    },
    ligne_credit_sur_demande: {
      sujet: 'I suoi messaggi WhatsApp, pagati presso Messaging Me',
      corps: [
        'Buongiorno,',
        'Il piano dello spazio {{espace}} è attivo: può pagare i suoi messaggi WhatsApp presso Messaging Me, senza carta presso Meta, {{prix_ligne}} al mese per numero, IVA esclusa. La linea di credito è disponibile su richiesta: ci scriva dalla pagina Assistenza della console.',
        'Un numero collegato senza l’app WhatsApp Business mantiene le sue conversazioni, i suoi modelli vengono copiati e la loro qualità riparte da zero; i messaggi di un numero che resta nell’app si pagano ancora con la sua carta presso Meta.',
      ].join('\n\n'),
      bouton: 'Scrivi all’assistenza',
    },
    option_wa_arretee: {
      sujet: 'I suoi invii con la linea di credito sono interrotti',
      corps: [
        'Buongiorno,',
        'L’opzione Linea di credito dello spazio {{espace}} è terminata: i suoi invii con la linea di credito sono interrotti, il suo saldo viene conservato.',
        'Per inviare di nuovo, riattivi l’opzione oppure colleghi il suo numero con la sua carta presso Meta.',
      ].join('\n\n'),
      bouton: 'Collega WhatsApp',
    },
    limite_modeles_80: {
      sujet: 'Ha inviato l’80% dei modelli di questo mese',
      corps: [
        'Buongiorno,',
        'Lo spazio {{espace}} ha inviato l’80% dei {{limite}} modelli WhatsApp consentiti questo mese dal piano Free. Oltre questo limite, gli invii di modelli verranno rifiutati fino al mese prossimo; le risposte entro 24 ore da un messaggio del cliente restano possibili.',
        'Il piano Pro non ha questo limite.',
      ].join('\n\n'),
      bouton: 'Vedi i piani',
    },
    limite_modeles_solo_80: {
      sujet: 'Ha inviato l’80% dei modelli di questo mese',
      corps: [
        'Buongiorno,',
        'Lo spazio {{espace}} ha inviato l’80% dei {{limite}} modelli WhatsApp consentiti questo mese dal piano Solo. Oltre questo limite, gli invii di modelli verranno rifiutati fino al mese prossimo; le risposte entro 24 ore da un messaggio del cliente restano possibili.',
        'Il piano Pro non ha questo limite.',
      ].join('\n\n'),
      bouton: 'Vedi i piani',
    },
    limite_modeles_100: {
      sujet: 'Limite raggiunto: i modelli WhatsApp non partono più questo mese',
      corps: [
        'Buongiorno,',
        'Lo spazio {{espace}} ha inviato i {{limite}} modelli WhatsApp consentiti questo mese dal piano Free: gli invii di modelli (campagne, promemoria, scenari) vengono rifiutati fino al mese prossimo. Le risposte entro 24 ore da un messaggio del cliente restano possibili.',
        'Passi a Pro per inviare senza questo limite, da subito.',
      ].join('\n\n'),
      bouton: 'Passa a Pro',
    },
    limite_modeles_solo_100: {
      sujet: 'Limite raggiunto: i modelli WhatsApp non partono più questo mese',
      corps: [
        'Buongiorno,',
        'Lo spazio {{espace}} ha inviato i {{limite}} modelli WhatsApp consentiti questo mese dal piano Solo: gli invii di modelli (campagne, promemoria, scenari) vengono rifiutati fino al mese prossimo. Le risposte entro 24 ore da un messaggio del cliente restano possibili.',
        'Passi a Pro per inviare senza questo limite, da subito.',
      ].join('\n\n'),
      bouton: 'Passa a Pro',
    },
    annonce_plafond_appels: {
      sujet: 'Dal {{date}}, {{limite_heure}} chiamate all’ora e {{limite_jour}} al giorno nel piano Free',
      corps: [
        'Buongiorno,',
        'Dal {{date}}, il piano Free consente {{limite_heure}} chiamate alla nostra API all’ora e {{limite_jour}} al giorno. Oltre questo limite, le chiamate saranno rifiutate fino all’ora successiva, o fino a mezzanotte, ora di Parigi.',
        'Per continuare senza interruzioni, il piano Solo consente {{limite_heure_solo}} chiamate all’ora e {{limite_jour_solo}} al giorno, a {{prix_solo}} al mese, IVA esclusa. Il piano Pro ne consente {{limite_heure_pro}} all’ora, senza limite giornaliero, a {{prix_pro}} al mese, IVA esclusa.',
      ].join('\n\n'),
      bouton: 'Passa a Solo',
    },
    limite_appels_80: {
      sujet: 'Ha usato l’80 % delle chiamate di oggi',
      corps: [
        'Buongiorno,',
        'Lo spazio {{espace}} ha usato l’80 % delle {{limite}} chiamate all’API consentite ogni giorno dal piano Free. Oltre questo limite, le chiamate saranno rifiutate fino a mezzanotte, ora di Parigi.',
        'Il piano Solo ne consente {{limite_solo}} al giorno, a {{prix_solo}} al mese, IVA esclusa. Il piano Pro ne consente {{limite_heure_pro}} all’ora, senza limite giornaliero, a {{prix_pro}} al mese, IVA esclusa.',
      ].join('\n\n'),
      bouton: 'Passa a Solo',
    },
    limite_appels_100: {
      sujet: 'Il suo spazio ha raggiunto il limite di chiamate di oggi',
      corps: [
        'Buongiorno,',
        'Lo spazio {{espace}} ha raggiunto le {{limite}} chiamate all’API consentite ogni giorno dal piano Free. Le chiamate vengono rifiutate fino a mezzanotte, ora di Parigi.',
        'Il piano Solo ne consente {{limite_solo}} al giorno, a {{prix_solo}} al mese, IVA esclusa. Il piano Pro ne consente {{limite_heure_pro}} all’ora, senza limite giornaliero, a {{prix_pro}} al mese, IVA esclusa.',
      ].join('\n\n'),
      bouton: 'Passa a Solo',
    },
    limite_appels_solo_80: {
      sujet: 'Ha usato l’80 % delle chiamate di oggi',
      corps: [
        'Buongiorno,',
        'Lo spazio {{espace}} ha usato l’80 % delle {{limite}} chiamate all’API consentite ogni giorno dal piano Solo. Oltre questo limite, le chiamate saranno rifiutate fino a mezzanotte, ora di Parigi.',
        'Il piano Pro ne consente {{limite_heure_pro}} all’ora, senza limite giornaliero, a {{prix_pro}} al mese, IVA esclusa.',
      ].join('\n\n'),
      bouton: 'Vedi i piani',
    },
    limite_appels_solo_100: {
      sujet: 'Il suo spazio ha raggiunto il limite di chiamate di oggi',
      corps: [
        'Buongiorno,',
        'Lo spazio {{espace}} ha raggiunto le {{limite}} chiamate all’API consentite ogni giorno dal piano Solo. Le chiamate vengono rifiutate fino a mezzanotte, ora di Parigi.',
        'Il piano Pro ne consente {{limite_heure_pro}} all’ora, senza limite giornaliero, a {{prix_pro}} al mese, IVA esclusa.',
      ].join('\n\n'),
      bouton: 'Vedi i piani',
    },
    limite_appels_heure: {
      sujet: 'Il suo spazio ha raggiunto il limite di chiamate dell’ora',
      corps: [
        'Buongiorno,',
        'Lo spazio {{espace}} ha raggiunto le {{limite_heure}} chiamate all’API consentite ogni ora dal piano Free. Le chiamate vengono rifiutate fino all’ora successiva.',
        'Il piano Solo ne consente {{limite_heure_solo}} all’ora e {{limite_jour_solo}} al giorno, a {{prix_solo}} al mese, IVA esclusa. Il piano Pro ne consente {{limite_heure_pro}} all’ora, senza limite giornaliero, a {{prix_pro}} al mese, IVA esclusa.',
      ].join('\n\n'),
      bouton: 'Passa a Solo',
    },
    limite_appels_solo_heure: {
      sujet: 'Il suo spazio ha raggiunto il limite di chiamate dell’ora',
      corps: [
        'Buongiorno,',
        'Lo spazio {{espace}} ha raggiunto le {{limite_heure}} chiamate all’API consentite ogni ora dal piano Solo. Le chiamate vengono rifiutate fino all’ora successiva.',
        'Il piano Pro ne consente {{limite_heure_pro}} all’ora, senza limite giornaliero, a {{prix_pro}} al mese, IVA esclusa.',
      ].join('\n\n'),
      bouton: 'Vedi i piani',
    },
    limite_appels_mois_80: {
      sujet: 'Ha usato l’80 % delle chiamate del mese',
      corps: [
        'Buongiorno,',
        'Lo spazio {{espace}} ha usato l’80 % delle {{limite_mois}} chiamate all’API consentite ogni mese dal piano Free. Oltre questo limite, le chiamate saranno rifiutate fino al giorno 1 del mese prossimo.',
        'Il piano Solo ne consente {{limite_mois_solo}} al mese, a {{prix_solo}} al mese, IVA esclusa. Il piano Pro ne consente {{limite_heure_pro}} all’ora, senza limite giornaliero né mensile, a {{prix_pro}} al mese, IVA esclusa.',
      ].join('\n\n'),
      bouton: 'Passa a Solo',
    },
    limite_appels_mois_100: {
      sujet: 'Il suo spazio ha raggiunto il limite di chiamate del mese',
      corps: [
        'Buongiorno,',
        'Lo spazio {{espace}} ha raggiunto le {{limite_mois}} chiamate all’API consentite ogni mese dal piano Free. Le chiamate vengono rifiutate fino al giorno 1 del mese prossimo.',
        'Il piano Solo ne consente {{limite_mois_solo}} al mese, a {{prix_solo}} al mese, IVA esclusa. Il piano Pro ne consente {{limite_heure_pro}} all’ora, senza limite giornaliero né mensile, a {{prix_pro}} al mese, IVA esclusa.',
      ].join('\n\n'),
      bouton: 'Passa a Solo',
    },
    limite_appels_mois_solo_80: {
      sujet: 'Ha usato l’80 % delle chiamate del mese',
      corps: [
        'Buongiorno,',
        'Lo spazio {{espace}} ha usato l’80 % delle {{limite_mois}} chiamate all’API consentite ogni mese dal piano Solo. Oltre questo limite, le chiamate saranno rifiutate fino al giorno 1 del mese prossimo.',
        'Il piano Pro ne consente {{limite_heure_pro}} all’ora, senza limite giornaliero né mensile, a {{prix_pro}} al mese, IVA esclusa.',
      ].join('\n\n'),
      bouton: 'Vedi i piani',
    },
    limite_appels_mois_solo_100: {
      sujet: 'Il suo spazio ha raggiunto il limite di chiamate del mese',
      corps: [
        'Buongiorno,',
        'Lo spazio {{espace}} ha raggiunto le {{limite_mois}} chiamate all’API consentite ogni mese dal piano Solo. Le chiamate vengono rifiutate fino al giorno 1 del mese prossimo.',
        'Il piano Pro ne consente {{limite_heure_pro}} all’ora, senza limite giornaliero né mensile, a {{prix_pro}} al mese, IVA esclusa.',
      ].join('\n\n'),
      bouton: 'Vedi i piani',
    },
    conversations_bientot_effacees: {
      sujet: '{{conversations}} conversazioni verranno cancellate da Messaging Me entro {{horizon}} giorni',
      corps: [
        'Buongiorno,',
        'Almeno {{conversations}} conversazioni dello spazio {{espace}} verranno cancellate da Messaging Me nei prossimi {{horizon}} giorni: il piano Free conserva una conversazione per {{conservation}} giorni dopo l’ultimo messaggio.',
        'Passi subito a Pro e le conserva: la cronologia resta {{conservation_pro}} giorni, nell’Inbox e anche per la sua IA e i suoi strumenti, a {{prix_pro}} al mese, IVA esclusa.',
        'I suoi contatti restano e, se usa WhatsApp anche sul telefono, lì non viene cancellato nulla.',
      ].join('\n\n'),
      bouton: 'Conservare le mie conversazioni',
    },
    limite_contacts_80: {
      sujet: 'Si sta avvicinando al suo limite di contatti',
      corps: [
        'Buongiorno,',
        'Lo spazio {{espace}} ha raggiunto {{contacts}} dei {{limite}} contatti consentiti dal piano Free, compresi quelli che le hanno scritto per primi. Oltre questo limite, non sarà più possibile crearne o importarne, e un nuovo cliente che le scrive non entrerà in Messaging Me.',
        'Il piano Pro ne consente {{limite_pro}}.',
      ].join('\n\n'),
      bouton: 'Vedi i piani',
    },
    limite_contacts_solo_80: {
      sujet: 'Si sta avvicinando al suo limite di contatti',
      corps: [
        'Buongiorno,',
        'Lo spazio {{espace}} ha raggiunto {{contacts}} dei {{limite}} contatti consentiti dal piano Solo, compresi quelli che le hanno scritto per primi. Oltre questo limite, non sarà più possibile crearne o importarne, e un nuovo cliente che le scrive non entrerà in Messaging Me.',
        'Il piano Pro ne consente {{limite_pro}}.',
      ].join('\n\n'),
      bouton: 'Vedi i piani',
    },
    limite_contacts_100: {
      sujet: 'Limite raggiunto: il suo spazio Free è pieno',
      corps: [
        'Buongiorno,',
        'Lo spazio {{espace}} ha raggiunto i {{limite}} contatti consentiti dal piano Free, compresi quelli che le hanno scritto per primi: la creazione o l’importazione di un contatto viene rifiutata, e un nuovo cliente che le scrive non entra più in Messaging Me (il suo messaggio non vi viene registrato, e i suoi agenti IA non gli rispondono).',
        'Passi a Pro per gestirne fino a {{limite_pro}}, da subito, oppure elimini i contatti che non le servono più, chiedendolo alla sua IA.',
      ].join('\n\n'),
      bouton: 'Passa a Pro',
    },
    limite_contacts_solo_100: {
      sujet: 'Limite raggiunto: il suo spazio Solo è pieno',
      corps: [
        'Buongiorno,',
        'Lo spazio {{espace}} ha raggiunto i {{limite}} contatti consentiti dal piano Solo, compresi quelli che le hanno scritto per primi: la creazione o l’importazione di un contatto viene rifiutata, e un nuovo cliente che le scrive non entra più in Messaging Me (il suo messaggio non vi viene registrato, e i suoi agenti IA non gli rispondono).',
        'Passi a Pro per gestirne fino a {{limite_pro}}, da subito, oppure elimini i contatti che non le servono più, chiedendolo alla sua IA.',
      ].join('\n\n'),
      bouton: 'Passa a Pro',
    },
    limite_contacts_depassee: {
      sujet: 'Il suo spazio Free ha troppi contatti',
      corps: [
        'Buongiorno,',
        'Lo spazio {{espace}} ha {{contacts}} contatti, su {{limite}} previsti dal piano Free (compresi quelli che le hanno scritto per primi). Ne elimini almeno {{a_supprimer}} per tornare al limite, e qualcuno in più per fare posto, chiedendolo alla sua IA: finché lo spazio supera il suo limite, queste eliminazioni non hanno un tetto giornaliero.',
        'Finché lo spazio è pieno, nessun contatto può essere creato o importato, e un nuovo cliente che le scrive non entra in Messaging Me (il suo messaggio non vi viene registrato, e i suoi agenti IA non gli rispondono). I suoi contatti attuali le scrivono e ricevono i suoi messaggi come prima.',
        'Passi a Pro per gestirne fino a {{limite_pro}}, da subito.',
      ].join('\n\n'),
      bouton: 'Vedi il mio piano',
    },
    limite_contacts_solo_depassee: {
      sujet: 'Il suo spazio Solo ha troppi contatti',
      corps: [
        'Buongiorno,',
        'Lo spazio {{espace}} ha {{contacts}} contatti, su {{limite}} previsti dal piano Solo (compresi quelli che le hanno scritto per primi). Ne elimini almeno {{a_supprimer}} per tornare al limite, e qualcuno in più per fare posto, chiedendolo alla sua IA: finché lo spazio supera il suo limite, queste eliminazioni non hanno un tetto giornaliero.',
        'Finché lo spazio è pieno, nessun contatto può essere creato o importato, e un nuovo cliente che le scrive non entra in Messaging Me (il suo messaggio non vi viene registrato, e i suoi agenti IA non gli rispondono). I suoi contatti attuali le scrivono e ricevono i suoi messaggi come prima.',
        'Passi a Pro per gestirne fino a {{limite_pro}}, da subito.',
      ].join('\n\n'),
      bouton: 'Vedi il mio piano',
    },
    limite_contacts_pro_80: {
      sujet: 'Si sta avvicinando al suo limite di contatti',
      corps: [
        'Buongiorno,',
        'Lo spazio {{espace}} ha raggiunto {{contacts}} dei {{limite}} contatti consentiti dal piano Pro, compresi quelli che le hanno scritto per primi. Oltre questo limite, non sarà più possibile crearne o importarne, e un nuovo cliente che le scrive non entrerà in Messaging Me.',
        'Aggiunga {{contacts_pack}} contatti a {{prix_pack_mois}} al mese, IVA esclusa ({{prix_pack_an}} all’anno, IVA esclusa, con Pro annuale), con un clic dalla pagina Piano. Il piano Business va oltre: lo richieda dalla stessa pagina.',
      ].join('\n\n'),
      bouton: 'Aggiungi contatti',
    },
    limite_contacts_pro_100: {
      sujet: 'Limite raggiunto: il suo spazio Pro è pieno',
      corps: [
        'Buongiorno,',
        'Lo spazio {{espace}} ha raggiunto i {{limite}} contatti consentiti dal piano Pro, compresi quelli che le hanno scritto per primi: la creazione o l’importazione di un contatto viene rifiutata, e un nuovo cliente che le scrive non entra più in Messaging Me (il suo messaggio non vi viene registrato, e i suoi agenti IA non gli rispondono).',
        'Aggiunga {{contacts_pack}} contatti a {{prix_pack_mois}} al mese, IVA esclusa ({{prix_pack_an}} all’anno, IVA esclusa, con Pro annuale), con un clic dalla pagina Piano: il limite aumenta appena il pagamento è accettato. Il piano Business va oltre; in alternativa, elimini i contatti che non le servono più.',
      ].join('\n\n'),
      bouton: 'Aggiungi contatti',
    },
    limite_contacts_business_80: {
      sujet: 'Si sta avvicinando al suo limite di contatti',
      corps: [
        'Buongiorno,',
        'Lo spazio {{espace}} ha raggiunto {{contacts}} dei {{limite}} contatti consentiti dal piano Business, compresi quelli che le hanno scritto per primi. Oltre questo limite, non sarà più possibile crearne o importarne, e un nuovo cliente che le scrive non entrerà in Messaging Me.',
        'Il piano Enterprise fissa il numero di contatti in base alle sue esigenze: lo richieda dalla pagina Piano.',
      ].join('\n\n'),
      bouton: 'Vedi i piani',
    },
    limite_contacts_business_100: {
      sujet: 'Limite raggiunto: il suo spazio Business è pieno',
      corps: [
        'Buongiorno,',
        'Lo spazio {{espace}} ha raggiunto i {{limite}} contatti consentiti dal piano Business, compresi quelli che le hanno scritto per primi: la creazione o l’importazione di un contatto viene rifiutata, e un nuovo cliente che le scrive non entra più in Messaging Me (il suo messaggio non vi viene registrato, e i suoi agenti IA non gli rispondono).',
        'Il piano Enterprise fissa il numero di contatti in base alle sue esigenze: lo richieda dalla pagina Piano, oppure elimini i contatti che non le servono più.',
      ].join('\n\n'),
      bouton: 'Vedi i piani',
    },
    limite_contacts_business_pack_80: {
      sujet: 'Si sta avvicinando al suo limite di contatti',
      corps: [
        'Buongiorno,',
        'Lo spazio {{espace}} ha raggiunto {{contacts}} dei {{limite}} contatti consentiti dal piano Business, compresi quelli che le hanno scritto per primi. Oltre questo limite, non sarà più possibile crearne o importarne, e un nuovo cliente che le scrive non entrerà in Messaging Me.',
        'Aggiunga {{contacts_pack}} contatti a {{prix_pack_mois}} al mese, IVA esclusa, con un clic dalla pagina Piano.',
      ].join('\n\n'),
      bouton: 'Aggiungi contatti',
    },
    limite_contacts_business_pack_100: {
      sujet: 'Limite raggiunto: il suo spazio Business è pieno',
      corps: [
        'Buongiorno,',
        'Lo spazio {{espace}} ha raggiunto i {{limite}} contatti consentiti dal piano Business, compresi quelli che le hanno scritto per primi: la creazione o l’importazione di un contatto viene rifiutata, e un nuovo cliente che le scrive non entra più in Messaging Me (il suo messaggio non vi viene registrato, e i suoi agenti IA non gli rispondono).',
        'Aggiunga {{contacts_pack}} contatti a {{prix_pack_mois}} al mese, IVA esclusa, con un clic dalla pagina Piano: il limite aumenta appena il pagamento è accettato. Oppure elimini i contatti che non le servono più.',
      ].join('\n\n'),
      bouton: 'Aggiungi contatti',
    },
    espace_plein_entrant: {
      sujet: 'Il suo spazio è pieno: un nuovo cliente non è entrato',
      corps: [
        'Buongiorno,',
        'Un nuovo cliente le ha scritto su WhatsApp, ma lo spazio {{espace}} ha già i {{limite}} contatti consentiti dal suo piano: il suo messaggio non è entrato in Messaging Me. Non ha né scheda né conversazione, e i suoi agenti IA non gli hanno risposto.',
        'Passi al piano superiore per ricevere tutti i suoi clienti, oppure elimini i contatti che non le servono più, chiedendolo alla sua IA.',
        'Questo avviso viene inviato al massimo una volta al giorno.',
      ].join('\n\n'),
      bouton: 'Vedi i piani',
    },
    espace_plein_entrant_business: {
      sujet: 'Il suo spazio è pieno: un nuovo cliente non è entrato',
      corps: [
        'Buongiorno,',
        'Un nuovo cliente le ha scritto su WhatsApp, ma lo spazio {{espace}} ha già i {{limite}} contatti consentiti dal suo piano Business: il suo messaggio non è entrato in Messaging Me. Non ha né scheda né conversazione, e i suoi agenti IA non gli hanno risposto.',
        'Aggiunga {{contacts_pack}} contatti a {{prix_pack_mois}} al mese, IVA esclusa, con un clic dalla pagina Piano, oppure elimini i contatti che non le servono più, chiedendolo alla sua IA.',
        'Questo avviso viene inviato al massimo una volta al giorno.',
      ].join('\n\n'),
      bouton: 'Aggiungi contatti',
    },
    limite_contacts_entreprise_80: {
      sujet: 'Si sta avvicinando al limite di contatti del suo contratto',
      corps: [
        'Buongiorno,',
        'Lo spazio {{espace}} ha raggiunto {{contacts}} dei {{limite}} contatti previsti dal suo contratto Enterprise, compresi quelli che le hanno scritto per primi.',
        'Per aumentare questo limite, ci contatti dalla pagina Assistenza della console: lo adattiamo alle sue esigenze.',
      ].join('\n\n'),
      bouton: 'Scrivi all’assistenza',
    },
    limite_contacts_entreprise_100: {
      sujet: 'Limite raggiunto: il suo spazio Enterprise è pieno',
      corps: [
        'Buongiorno,',
        'Lo spazio {{espace}} ha raggiunto i {{limite}} contatti previsti dal suo contratto Enterprise, compresi quelli che le hanno scritto per primi: la creazione o l’importazione di un contatto viene rifiutata, e un nuovo cliente che le scrive non entra più in Messaging Me (il suo messaggio non vi viene registrato, e i suoi agenti IA non gli rispondono).',
        'Ci contatti dalla pagina Assistenza della console: aumentiamo il suo limite.',
      ].join('\n\n'),
      bouton: 'Scrivi all’assistenza',
    },
    limite_contacts_entreprise_remplacement: {
      sujet: 'Limite raggiunto: i contatti più vecchi lasceranno il posto',
      corps: [
        'Buongiorno,',
        'Lo spazio {{espace}} ha raggiunto i {{limite}} contatti previsti dal suo contratto Enterprise, compresi quelli che le hanno scritto per primi. L’opzione «Quando lo spazio è pieno, il contatto più vecchio lascia il posto» è attiva: d’ora in poi, ogni nuovo contatto cancella il più vecchio, con la sua conversazione, i suoi messaggi e la sua analisi. È irreversibile.',
        'Per mantenere tutti i suoi contatti, ci contatti dalla pagina Assistenza della console: aumentiamo il suo limite.',
      ].join('\n\n'),
      bouton: 'Scrivi all’assistenza',
    },
    espace_plein_entrant_entreprise: {
      sujet: 'Il suo spazio è pieno: un nuovo cliente non è entrato',
      corps: [
        'Buongiorno,',
        'Un nuovo cliente le ha scritto su WhatsApp, ma lo spazio {{espace}} ha già i {{limite}} contatti previsti dal suo contratto Enterprise: il suo messaggio non è entrato in Messaging Me. Non ha né scheda né conversazione, e i suoi agenti IA non gli hanno risposto.',
        'Ci contatti dalla pagina Assistenza della console: aumentiamo il suo limite.',
        'Questo avviso viene inviato al massimo una volta al giorno.',
      ].join('\n\n'),
      bouton: 'Scrivi all’assistenza',
    },
    transfert_equipe: {
      sujet: 'Una conversazione attende il suo team: {{contact}}',
      corps: [
        'Buongiorno,',
        'La conversazione con {{contact}} è stata appena passata al team dello spazio {{espace}}: il contatto attende una risposta.',
        'Può rispondere liberamente fino al giorno {{fin_fenetre}}; dopo, serve un modello approvato (un numero collegato tramite l’app WhatsApp Business non ha questo limite).',
      ].join('\n\n'),
      bouton: 'Apri la conversazione',
    },
    transfert_equipe_free: {
      sujet: 'Una conversazione attende la sua risposta: {{contact}}',
      corps: [
        'Buongiorno,',
        'La conversazione con {{contact}} è stata appena passata al team dello spazio {{espace}}: il contatto attende una risposta.',
        'Risponda dalla sua IA, chiedendole le conversazioni in attesa di risposta, oppure dalla sua applicazione. In entrambi i casi, la risposta è libera fino al giorno {{fin_fenetre}}; dopo, serve un modello approvato (un numero collegato tramite l’app WhatsApp Business non ha questo limite).',
        'L’Inbox della console, per rispondere in team, fa parte del piano Pro.',
      ].join('\n\n'),
      bouton: 'Vedi il piano Pro',
    },
    transfert_equipe_site: {
      sujet: 'Un visitatore del suo sito attende il suo team: {{contact}}',
      corps: [
        'Buongiorno,',
        'Un visitatore del suo sito ({{contact}}) attende una risposta: la sua conversazione è stata appena passata al team dello spazio {{espace}}.',
        'Può rispondergli in qualsiasi momento, dalla sua IA o dalla sua applicazione: la Live Chat non ha il limite delle 24 ore. Leggerà lì la sua risposta se è ancora sul sito, altrimenti alla prossima visita.',
      ].join('\n\n'),
      bouton: 'Apri la conversazione',
    },
    bienvenue: {
      sujet: 'Le diamo il benvenuto in Messaging Me',
      corps: [
        'Buongiorno,',
        'Il suo spazio {{espace}} è pronto. Bastano tre passi per metterlo in servizio: collegare il suo numero WhatsApp, creare un agente IA a partire dal suo sito perché risponda ai suoi clienti, e aggiungere la bolla WhatsApp al suo sito.',
        'Può fare tutto dalla console, oppure chiedendolo alla sua IA: conosce ogni passo e riprende da dove si era fermato.',
      ].join('\n\n'),
      bouton: 'Apri la console',
    },
    relance_numero: {
      sujet: 'Il suo numero WhatsApp non è ancora collegato',
      corps: [
        'Buongiorno,',
        'Lo spazio {{espace}} non ha ancora un numero WhatsApp. È il primo passo: senza numero, i suoi clienti non possono scriverle.',
        'Colleghi il suo numero, oppure ottenga in pochi minuti un numero fornito da noi, dalla pagina «Collega WhatsApp» della console, o lo chieda alla sua IA. La guida la porta sulla strada giusta, in poche domande.',
      ].join('\n\n'),
      bouton: 'Trova il mio percorso',
    },
    relance_repondeur: {
      sujet: 'Il suo numero è collegato: chi risponde ai suoi clienti?',
      corps: [
        'Buongiorno,',
        'Il numero WhatsApp dello spazio {{espace}} è collegato, ma nessun risponditore automatico è attivo: ogni messaggio aspetta che qualcuno del suo team risponda.',
        'Crei un agente IA a partire dal suo sito in pochi minuti, oppure lo chieda alla sua IA: i suoi clienti avranno una risposta a qualsiasi ora.',
      ].join('\n\n'),
      bouton: 'Crea un agente IA',
    },
    relance_silence: {
      sujet: 'Il suo numero WhatsApp non ha ancora ricevuto messaggi',
      corps: [
        'Buongiorno,',
        'Il numero WhatsApp dello spazio {{espace}} è in servizio da una settimana, ma non ha ancora ricevuto né inviato alcun messaggio.',
        'Perché i suoi clienti le scrivano, aggiunga la bolla WhatsApp al suo sito, oppure condivida il suo numero. La sua IA può creare la bolla e darle il codice da incollare.',
      ].join('\n\n'),
      bouton: 'Aggiungi la bolla WhatsApp',
    },
    recap_semaine: {
      sujet: 'La sua settimana su WhatsApp: {{messages_recus}} messaggi ricevuti',
      corps: [
        'Buongiorno,',
        'La settimana iniziata il giorno {{semaine_du}} per lo spazio {{espace}}:\nMessaggi: {{messages_recus}} ricevuti, {{messages_envoyes}} inviati. Conversazioni: {{conversations}}, di cui {{demandes}} passate al suo team.\nCredito IA residuo: {{credit}}.',
        'Il piano Pro aggiunge le statistiche dettagliate, l’Inbox per il team e gli scenari, senza limite di modelli.',
      ].join('\n\n'),
      bouton: 'Vedi i piani',
    },
    shopify_limite_contacts: {
      sujet: 'Negozio Shopify: alcuni clienti non ricevono più i messaggi',
      corps: [
        'Buongiorno,',
        'Lo spazio {{espace}} ha raggiunto il limite di contatti del suo piano: i messaggi d’ordine del negozio {{boutique}} non partono più verso i nuovi clienti. I clienti già presenti nei suoi contatti li ricevono ancora.',
        'Passi a un piano superiore perché ogni cliente riceva di nuovo la sua conferma.',
      ].join('\n\n'),
      bouton: 'Vedi i piani',
    },
    woocommerce_limite_contacts: {
      sujet: 'Negozio WooCommerce: alcuni clienti non ricevono più i messaggi',
      corps: [
        'Buongiorno,',
        'Lo spazio {{espace}} ha raggiunto il limite di contatti del suo piano: i messaggi d’ordine del negozio {{boutique}} non partono più verso i nuovi clienti. I clienti già presenti nei suoi contatti li ricevono ancora.',
        'Passi a un piano superiore perché ogni cliente riceva di nuovo la sua conferma.',
      ].join('\n\n'),
      bouton: 'Vedi i piani',
    },
    woocommerce_cles_refusees: {
      sujet: 'Il suo negozio WooCommerce è scollegato',
      corps: [
        'Buongiorno,',
        'Il negozio {{boutique}} ora rifiuta le chiavi dello spazio {{espace}}: sono state eliminate o revocate in WooCommerce. Il negozio è scollegato, e i suoi messaggi d’ordine non partono più.',
        'Per farli ripartire, ricolleghi il negozio da Strumenti > Integrazioni > WooCommerce.',
      ].join('\n\n'),
      bouton: 'Ricollega il negozio',
    },
    shopify_demande_donnees: {
      sujet: 'Un cliente del suo negozio Shopify chiede i propri dati',
      corps: [
        'Buongiorno,',
        'Shopify ci trasmette la richiesta di un cliente del negozio {{boutique}} che vuole conoscere i dati che lei conserva su di lui. La richiesta, con il nome del cliente, si trova nel pannello di amministrazione del suo negozio.',
        'Nello spazio {{espace}}, la scheda del cliente si trova cercando il suo numero di telefono nei contatti della console, oppure dalla sua IA con lo strumento get_contact. Spetta a lei rispondergli.',
      ].join('\n\n'),
      bouton: null,
    },
    scenario_programme_en_ligne: {
      sujet: 'Il suo scenario «{{scenario}}» è online',
      corps: [
        'Buongiorno,',
        'Meta ha approvato il modello che ha scritto nello scenario «{{scenario}}»: la versione che ha pubblicato è online, e i suoi contatti ora ricevono questa.',
      ].join('\n\n'),
      bouton: 'Apri lo scenario',
    },
    scenario_programme_refuse: {
      sujet: '«{{scenario}}» non è andato online',
      corps: [
        'Buongiorno,',
        'La versione dello scenario «{{scenario}}» che ha pubblicato non è andata online: {{raison}}. Per i suoi contatti non è cambiato nulla: la versione precedente continua a funzionare.',
        'Corregga il blocco nel builder, poi pubblichi di nuovo.',
      ].join('\n\n'),
      bouton: 'Correggi lo scenario',
    },
    application_numero_coupe: {
      sujet: 'WhatsApp ha bloccato il suo numero',
      corps: [
        'Buongiorno,',
        'WhatsApp ha bloccato il numero {{numero}}, collegato allo spazio {{espace}} tramite l’app WhatsApp Business: tramite Messaging Me non parte e non arriva più alcun messaggio.',
        'Un numero bloccato da WhatsApp non può più essere ricollegato. Chieda alla sua IA come proseguire: con un altro numero, oppure con l’API WhatsApp ufficiale e un account Meta Business.',
      ].join('\n\n'),
      bouton: null,
    },
    application_premiers_geles: {
      sujet: 'WhatsApp ha rifiutato un messaggio del suo numero',
      corps: [
        'Buongiorno,',
        'WhatsApp ha rifiutato un primo messaggio del numero {{numero}}, collegato allo spazio {{espace}} tramite l’app WhatsApp Business. I primi messaggi di questo numero (Shopify, la sua IA, l’API) sono sospesi per 72 ore.',
        'Le risposte ai clienti che le scrivono continuano a partire.',
      ].join('\n\n'),
      bouton: null,
    },
    application_appareil_retire: {
      sujet: 'Il suo numero WhatsApp non è più collegato',
      corps: [
        'Buongiorno,',
        'Il numero {{numero}} non è più collegato allo spazio {{espace}}: il dispositivo Messaging Me è stato rimosso dal telefono (WhatsApp Business, Dispositivi collegati). Tramite Messaging Me non parte e non arriva più alcun messaggio.',
        'Per ricollegarlo, chieda alla sua IA un nuovo link di collegamento: basta scansionare il QR code.',
      ].join('\n\n'),
      bouton: null,
    },
    application_en_sommeil: {
      sujet: 'Il suo numero WhatsApp è in standby',
      corps: [
        'Buongiorno,',
        'Il numero {{numero}}, collegato allo spazio {{espace}} tramite l’app WhatsApp Business, non ha ricevuto né inviato alcun messaggio da {{jours}} giorni: il suo collegamento è stato messo in standby. Finché resta in standby, i messaggi che riceve non arrivano in Messaging Me.',
        'Per riattivarlo, chieda alla sua IA un nuovo link di collegamento.',
      ].join('\n\n'),
      bouton: null,
    },
    suivi_correction_prete: {
      sujet: 'Una correzione attende il suo clic nello spazio {{espace}}',
      corps: [
        'Buongiorno,',
        'Dopo una messa online nello spazio {{espace}}, il nostro controllo successivo ha rilevato ciò che non funziona come previsto:',
        '{{defauts}}',
        'L’assistente IA della console ha preparato una correzione. Nulla cambia finché non fa clic: apra «Vedi la correzione», legga cosa fa, poi faccia clic sul pulsante della pagina.',
        'Il pulsante resta valido fino al giorno {{expire_le}}. Dopo, chieda di nuovo la correzione all’assistente IA della console.',
      ].join('\n\n'),
      bouton: 'Vedi la correzione',
    },
    suivi_sans_credit: {
      sujet: 'Impossibile preparare una correzione: credito IA esaurito',
      corps: [
        'Buongiorno,',
        'Dopo una messa online nello spazio {{espace}}, il nostro controllo successivo ha rilevato ciò che non funziona come previsto:',
        '{{defauts}}',
        'L’assistente IA della console non ha potuto preparare la correzione: il credito IA dello spazio è esaurito. Lo ricarichi con «Ricarica il credito IA», poi chieda la correzione all’assistente IA della console («Aiuto», poi «Fatti guidare», in alto a destra in ogni schermata).',
      ].join('\n\n'),
      bouton: 'Ricarica il credito IA',
    },
    suivi_sans_correction: {
      sujet: 'Una correzione da riprendere nello spazio {{espace}}',
      corps: [
        'Buongiorno,',
        'Dopo una messa online nello spazio {{espace}}, il nostro controllo successivo ha rilevato ciò che non funziona come previsto:',
        '{{defauts}}',
        'L’assistente IA della console non ha potuto preparare la correzione da solo. La riprenda nella console insieme all’assistente («Aiuto», poi «Fatti guidare», in alto a destra in ogni schermata), oppure la chieda alla sua IA.',
      ].join('\n\n'),
      bouton: 'Apri la console',
    },
    suivi_sans_correction_claude: {
      sujet: 'Una correzione da chiedere alla sua IA nello spazio {{espace}}',
      corps: [
        'Buongiorno,',
        'Dopo una messa online nello spazio {{espace}}, il nostro controllo successivo ha rilevato ciò che non funziona come previsto:',
        '{{defauts}}',
        'Chieda la correzione alla sua IA: la preparerà con lei, e lei la metterà online con un clic.',
      ].join('\n\n'),
      bouton: null,
    },
  },
  aide: {
    depannage: { libelle: 'Qualche problema? Come risolverlo, passo per passo', page: 'https://app.messagingme.fr/it/aiuto/risolvere-i-problemi-di-collegamento-del-numero/' },
    guide: { libelle: 'Collegare il mio numero: la guida, in poche domande', page: 'https://app.messagingme.fr/it/aiuto/guida-al-numero-whatsapp/' },
    application: { libelle: 'Mantenere la mia app WhatsApp Business, passo per passo', page: 'https://app.messagingme.fr/it/aiuto/mantenere-la-mia-app-whatsapp-business/' },
    agent: { libelle: 'Creare un agente IA, passo per passo', page: 'https://app.messagingme.fr/it/aiuto/creare-un-agente-ia/' },
    bulle: { libelle: 'Mettere una bolla WhatsApp sul mio sito, passo per passo', page: 'https://app.messagingme.fr/it/aiuto/mettere-una-bolla-whatsapp-sul-mio-sito/' },
    inbox: { libelle: 'Rispondere a un cliente nell’Inbox, passo per passo', page: 'https://app.messagingme.fr/it/aiuto/rispondere-nell-inbox/' },
    chezMeta: { libelle: 'Che cosa serve su Meta, passo dopo passo', page: 'https://app.messagingme.fr/it/aiuto/cosa-serve-presso-meta/' },
    payerMeta: { libelle: 'Pagare Meta: la sua carta o la linea di credito', page: 'https://app.messagingme.fr/it/aiuto/pagare-meta-inserire-la-sua-carta/' },
    offre: { libelle: 'Scegliere il mio piano: cosa include ciascuno', page: 'https://app.messagingme.fr/it/aiuto/scegliere-il-mio-piano/' },
    shopify: { libelle: 'Collegare il mio negozio Shopify, passo per passo', page: 'https://app.messagingme.fr/it/aiuto/collegare-il-mio-negozio-shopify/' },
    blocTemplate: { libelle: 'Il blocco «Invia un modello», passo per passo', page: 'https://app.messagingme.fr/it/aiuto/blocco-invio-modello/' },
  },
};
