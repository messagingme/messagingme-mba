// Les textes que `site.js` écrit, en espagnol (cookies, formulaires) : chargé avant lui par les seules pages de /es/.
// `tests/vitrine-moteur.test.ts` en tient la forme.
window.MM_TEXTES = {
  demos: {
    'csm-virtuel': 'CSM virtual',
    'campagnes-et-scenarios': 'Campañas y escenarios',
    'publicites-click-to-whatsapp': 'Anuncios Click-to-WhatsApp',
    'chaines-whatsapp': 'Canales de WhatsApp',
    'conversations-en-actions': 'Análisis de conversaciones',
    'whatsapp-et-rcs': 'WhatsApp y RCS',
    'pilotage-des-couts': 'Control de costes',
    'inbox-partagee': 'Inbox compartida',
    'hubspot': 'Integración con HubSpot',
    'salesforce': 'Salesforce',
    'dynamics': 'Dynamics 365',
    'klaviyo': 'Klaviyo'
  },
  demoShopify: 'Hola, me gustaría ver una demostración de 15 minutos de Messaging Me para Shopify. Mi tienda: ',
  demo: 'Hola, me gustaría ver una demostración de Messaging Me: {demo}.',
  aide: 'Hola, tengo una pregunta sobre la página de ayuda {page}: ',
  erreurs: {
    champs: 'Falta un campo o no es válido. Revise el formulario y vuelva a enviarlo.',
    trop: 'Hay muchos mensajes en este momento: inténtelo de nuevo en unos minutos o escríbanos a ',
    envoi: 'No se ha podido enviar su mensaje. Inténtelo de nuevo o escríbanos a '
  },
  cookies: {
    texte: 'Cookies de Google y Meta: audiencia, registro y anuncios personalizados.',
    avis: 'Puede cambiar de opinión en cualquier momento en «Gestionar cookies», al pie de la página.',
    politique: 'Política de cookies (en inglés)', lien: 'https://www.messagingme.fr/en/politique-de-cookies-ue-messaging-me/',
    refuser: 'Rechazar todo', accepter: 'Aceptar todo', personnaliser: 'Personalizar', enregistrer: 'Guardar mis opciones',
    usages: [
      ['mesure', 'Medición de audiencia:', 'Google Analytics cuenta las visitas, las páginas vistas y los pasos del registro.'],
      ['pub', 'Publicidad:', 'el píxel de Meta le comunica a Meta las páginas que usted visita. Con una cuenta, Meta también recibe su registro, la conexión de su primer número de WhatsApp y su primer pago, con su correo en un formato ilegible. Sirve para medir nuestros anuncios y mostrárselos a usted y a personas con un perfil parecido.']
    ]
  }
};
