// Les textes que `site.js` écrit, en italien (cookies, formulaires) : chargé avant lui par les seules pages de /it/.
// `tests/vitrine-moteur.test.ts` en tient la forme.
window.MM_TEXTES = {
  demos: {
    'csm-virtuel': 'CSM virtuale',
    'campagnes-et-scenarios': 'Campagne e scenari',
    'publicites-click-to-whatsapp': 'Inserzioni Click-to-WhatsApp',
    'chaines-whatsapp': 'Canali WhatsApp',
    'conversations-en-actions': 'Analisi delle conversazioni',
    'whatsapp-et-rcs': 'WhatsApp e RCS',
    'pilotage-des-couts': 'Controllo dei costi',
    'inbox-partagee': 'Inbox condivisa',
    'hubspot': 'Integrazione HubSpot',
    'salesforce': 'Salesforce',
    'dynamics': 'Dynamics 365',
    'klaviyo': 'Klaviyo'
  },
  demoShopify: 'Buongiorno, vorrei vedere una demo di 15 minuti di Messaging Me per Shopify. Il mio negozio: ',
  demo: 'Buongiorno, vorrei vedere una demo di Messaging Me: {demo}.',
  aide: 'Buongiorno, ho una domanda sulla pagina di aiuto {page}: ',
  erreurs: {
    champs: 'Un campo manca o non è valido. Controlli il modulo e lo invii di nuovo.',
    trop: 'In questo momento arrivano molti messaggi: riprovi tra qualche minuto, oppure ci scriva a ',
    envoi: 'Il suo messaggio non è stato inviato. Riprovi, oppure ci scriva a '
  },
  cookies: {
    texte: 'Cookie di Google e di Meta: statistiche, registrazione e pubblicità personalizzata.',
    avis: 'Può cambiare la sua scelta in qualsiasi momento con «Gestisci i cookie», in fondo alla pagina.',
    politique: 'Informativa sui cookie (in inglese)', lien: 'https://www.messagingme.fr/en/politique-de-cookies-ue-messaging-me/',
    refuser: 'Rifiuta tutto', accepter: 'Accetta tutto', personnaliser: 'Personalizza', enregistrer: 'Salva le mie scelte',
    usages: [
      ['mesure', 'Statistiche:', 'Google Analytics conta le visite, le pagine viste e i passaggi della registrazione.'],
      ['pub', 'Pubblicità:', 'Il pixel di Meta dice a Meta quali pagine visita. Con un account, Meta riceve anche la sua registrazione, il collegamento del suo primo numero WhatsApp e il suo primo pagamento, con il suo indirizzo email reso illeggibile. Serve a misurare le nostre inserzioni e a mostrarle a lei e a persone con un profilo simile.']
    ]
  }
};
