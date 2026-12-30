import type { TraductionsEmails } from '../traductions';

/** Les e-mails du produit en espagnol. La clé est celle du catalogue ; le lien du bouton vient de lui (`traductions.ts`). */
export const ES: TraductionsEmails = {
  emails: {
    credit_epuise: {
      sujet: 'Crédito de IA agotado: sus agentes de IA ya no responden',
      corps: [
        'Hola,',
        'El crédito de IA del espacio {{espace}} está agotado. Sus agentes de IA, incluido el contestador automático, ya no responden: los mensajes que habrían atendido llegan a «Por atender» en la Inbox, para su equipo.',
        'Recargue el crédito para que vuelvan a responder, desde la consola o pidiéndoselo a su IA.',
        'Esta alerta se envía como máximo una vez al día.',
      ].join('\n\n'),
      bouton: 'Recargar el crédito de IA',
    },
    numero_suspendu_fin: {
      sujet: 'Su número de WhatsApp ya no envía mensajes',
      corps: [
        'Hola,',
        'La suscripción del número de WhatsApp proporcionado al espacio {{espace}} ha terminado: sus envíos están detenidos (respuestas de la Inbox, campañas, escenarios, agentes de IA y API).',
        'El número queda reservado para su espacio hasta el {{date_liberation}}. Para conservarlo, vuelva a suscribirse antes de esa fecha desde la página «Conectar WhatsApp» de la consola, o pídaselo a su IA: recuperará el mismo número, sin tener que volver a configurar nada.',
        'Pasada esa fecha, el número se liberará y ya no podrá recuperarlo.',
      ].join('\n\n'),
      bouton: 'Abrir «Conectar WhatsApp»',
    },
    numero_suspendu_impaye: {
      sujet: 'Su número de WhatsApp ya no envía mensajes',
      corps: [
        'Hola,',
        'La renovación de la suscripción del número de WhatsApp proporcionado al espacio {{espace}} lleva 7 días sin pagarse: sus envíos están detenidos (respuestas de la Inbox, campañas, escenarios, agentes de IA y API).',
        'Pague la factura desde la página «Conectar WhatsApp» de la consola («Gestionar mi suscripción»), o pídaselo a su IA: los envíos se reanudan en cuanto se pague.',
      ].join('\n\n'),
      bouton: 'Abrir «Conectar WhatsApp»',
    },
    numero_rappel_liberation: {
      sujet: 'Su número de WhatsApp se liberará el {{date_liberation}}',
      corps: [
        'Hola,',
        'La suscripción del número de WhatsApp proporcionado al espacio {{espace}} ha terminado, y el número se liberará el {{date_liberation}}: saldrá de su espacio y ya no podrá recuperarlo.',
        'Para conservarlo, vuelva a suscribirse antes de esa fecha desde la página «Conectar WhatsApp» de la consola, o pídaselo a su IA.',
      ].join('\n\n'),
      bouton: 'Abrir «Conectar WhatsApp»',
    },
    numero_libere: {
      sujet: 'Su número de WhatsApp se ha liberado',
      corps: [
        'Hola,',
        'La suscripción del número de WhatsApp proporcionado al espacio {{espace}} terminó hace 7 días, por lo que el número se ha liberado: ya no forma parte de su espacio y no es posible recuperarlo.',
        'Para seguir usando WhatsApp, conecte otro número desde la página «Conectar WhatsApp» de la consola.',
      ].join('\n\n'),
      bouton: 'Abrir «Conectar WhatsApp»',
    },
    aide_connexion: {
      sujet: 'Su número de WhatsApp aún no está conectado',
      corps: [
        'Hola,',
        'Ha empezado a conectar el número del espacio {{espace}} y solo faltan unos minutos. Vuelva a abrir «Conectar WhatsApp».',
        '¿Una pantalla le bloquea? Envíenos una captura desde la página Soporte ({{lien_support}}) y le respondemos.',
      ].join('\n\n'),
      bouton: 'Retomar la conexión',
    },
    aide_connexion_perdue: {
      sujet: 'Su número de WhatsApp: falta terminar la conexión',
      corps: [
        'Hola,',
        'La ventana de Meta se cerró o perdió el vínculo con nuestra página. Ocurre a menudo, y usted no ha roto nada.',
        'Vuelva a abrir «Conectar WhatsApp»: Meta suele recuperar lo que ya ha rellenado. No cierre ninguna página antes de haber pulsado el último botón de Meta: «Finish» o «Continue to feature setup» (su nombre puede variar). Su número solo queda conectado después de ese clic; la tarjeta bancaria puede esperar.',
      ].join('\n\n'),
      bouton: 'Retomar la conexión',
    },
    aide_connexion_code: {
      sujet: 'El código de Meta: cómo validarlo',
      corps: [
        'Hola,',
        'Estaba a punto de terminar. En su teléfono, abra en WhatsApp Business el mensaje de «Facebook Business», pulse «Connect» y después escanee o pegue el código.',
        'Luego vuelva a Meta y llegue hasta el último botón: «Finish» o «Continue to feature setup» (su nombre puede variar). Su número solo queda conectado después de ese clic; la tarjeta bancaria puede esperar.',
      ].join('\n\n'),
      bouton: 'Retomar la conexión',
    },
    aide_connexion_compte: {
      sujet: '¿Qué cuenta de Meta elegir?',
      corps: [
        'Hola,',
        '¿Su empresa está en la lista? Elíjala. Si no, elija «Create a business portfolio» y escriba su nombre.',
        'En este paso no hace falta ninguna tarjeta bancaria.',
      ].join('\n\n'),
      bouton: 'Retomar la conexión',
    },
    aide_connexion_finie: {
      sujet: 'Su número de WhatsApp: todo está hecho en Meta, solo falta un botón',
      corps: [
        'Hola,',
        'Ha terminado los pasos de Meta para el número del espacio {{espace}}, pero nuestra página no recibió el final de la conexión: su número aún no está conectado.',
        'Vuelva a abrir «Conectar WhatsApp» y retome la conexión: Meta suele recuperar lo que ya ha rellenado. Mantenga la página abierta hasta que le indique que su número está conectado.',
      ].join('\n\n'),
      bouton: 'Retomar la conexión',
    },
    coexistence_coupee: {
      sujet: 'Su número de WhatsApp ya no envía mensajes desde Messaging Me',
      corps: [
        'Hola,',
        'Meta ha cortado el vínculo entre su aplicación WhatsApp Business y Messaging Me para el número {{numero}} del espacio {{espace}}. {{cause}}',
        'Desde entonces, ya no sale ningún mensaje desde Messaging Me (respuestas de la Inbox, campañas, escenarios, agentes de IA y API), y las campañas de WhatsApp en curso están en pausa.',
        'Para restablecer el vínculo, abra la aplicación WhatsApp Business en su teléfono y vuelva a conectar el número conservando la aplicación, desde la página «Conectar WhatsApp» de la consola, como la primera vez, o pídaselo a su IA. Las campañas se reanudan en cuanto se restablece el vínculo. Si en esa ocasión Meta crea una nueva cuenta de WhatsApp, revise sus plantillas y después reanude usted mismo sus campañas.',
      ].join('\n\n'),
      bouton: 'Abrir «Conectar WhatsApp»',
    },
    essai_rappel: {
      sujet: 'Su prueba del plan {{formule}} termina el {{date_fin_essai}}',
      corps: [
        'Hola,',
        'La prueba gratuita del plan {{formule}} del espacio {{espace}} termina el {{date_fin_essai}}.',
        'Para conservar el plan {{formule}}, páguelo desde la página «Plan» de la consola, o pídaselo a su IA. De lo contrario, su espacio volverá al plan Free en esa fecha: no se borra nada, y al pagar el plan todo se vuelve a abrir.',
      ].join('\n\n'),
      bouton: 'Pagar el plan {{formule}}',
    },
    essai_fini: {
      sujet: 'Su prueba del plan {{formule}} ha terminado',
      corps: [
        'Hola,',
        'La prueba gratuita del plan {{formule}} del espacio {{espace}} ha terminado: su espacio ha vuelto al plan Free. No se ha borrado nada.',
        'Para recuperar el plan {{formule}}, páguelo desde la página «Plan» de la consola, o pídaselo a su IA: todo se vuelve a abrir de inmediato.',
      ].join('\n\n'),
      bouton: 'Pagar el plan {{formule}}',
    },
    pro_suite_numero: {
      sujet: 'Su plan Pro termina el {{date_fin_pro}}: ¿y su número de WhatsApp?',
      corps: [
        'Hola,',
        'El plan Pro del espacio {{espace}} termina el {{date_fin_pro}}. El número de WhatsApp que le proporcionamos estaba incluido en él.',
        'En esa fecha, usted lo conserva: costará {{prix_numero}} sin IVA al mes, cobrados en la misma tarjeta que su plan Pro, sin tener que volver a configurar nada.',
        'Si prefiere devolverlo, indíquelo en la página «Plan» de la consola, o pídaselo a su IA: sus envíos se detendrán al terminar el plan Pro, y el número se liberará 7 días después.',
      ].join('\n\n'),
      bouton: 'Abrir la página «Plan»',
    },
    credit_bas: {
      sujet: 'Crédito de IA casi agotado: quedan {{solde}}',
      corps: [
        'Hola,',
        'El crédito de IA del espacio {{espace}} ha bajado de 0,50 €: quedan {{solde}}. Cuando llegue a cero, sus agentes de IA, incluido el contestador automático, dejarán de responder, y los mensajes irán a «Por atender» en la Inbox.',
        'Recargue ahora, desde la consola o pidiéndoselo a su IA, para que sigan funcionando sin interrupción.',
      ].join('\n\n'),
      bouton: 'Recargar el crédito de IA',
    },
    credit_whatsapp_bas: {
      sujet: 'Línea de crédito casi agotada: quedan {{solde}}',
      corps: [
        'Hola,',
        'El saldo de la línea de crédito del espacio {{espace}} ha bajado de 10 €: quedan {{solde}}. Cuando llegue a cero, ya no saldrá ningún mensaje de WhatsApp de su número, ni siquiera las respuestas a sus clientes, y sus campañas se pondrán en pausa.',
        'Recargue ahora, desde la consola o pidiéndoselo a su IA, para que sus mensajes sigan saliendo.',
      ].join('\n\n'),
      bouton: 'Recargar la línea de crédito',
    },
    credit_whatsapp_epuise: {
      sujet: 'Línea de crédito agotada: sus mensajes de WhatsApp ya no salen',
      corps: [
        'Hola,',
        'La línea de crédito del espacio {{espace}} está agotada. Ya no sale ningún mensaje de WhatsApp de su número, ni siquiera las respuestas a sus clientes: sus campañas están en pausa, y las conversaciones que habría atendido el contestador automático llegan a «Por atender» en la Inbox.',
        'Recargue la línea de crédito, desde la consola o pidiéndoselo a su IA: sus campañas se reanudan solas.',
        'Esta alerta se envía como máximo una vez al día.',
      ].join('\n\n'),
      bouton: 'Recargar la línea de crédito',
    },
    budget_messages_seuil: {
      sujet: 'Presupuesto de mensajes de WhatsApp: 80 % alcanzado',
      corps: [
        'Hola,',
        'Los mensajes de WhatsApp del espacio {{espace}} han alcanzado el 80 % de su presupuesto mensual de {{budget}} sin IVA, contados a la tarifa más alta de Meta. Una vez alcanzado el presupuesto, Messaging Me dejará de enviar los mensajes que Meta factura, hasta el día 1 del mes siguiente. Los mensajes que Meta no factura, como una respuesta a un cliente que acaba de escribir, seguirán saliendo.',
        'Para aumentar el presupuesto, pídaselo a su IA.',
      ].join('\n\n'),
      bouton: null,
    },
    budget_messages_atteint: {
      sujet: 'Presupuesto de WhatsApp alcanzado: envíos facturados detenidos',
      corps: [
        'Hola,',
        'El espacio {{espace}} ha alcanzado su presupuesto mensual de {{budget}} sin IVA para los mensajes de WhatsApp. Messaging Me ya no envía ningún mensaje que Meta facture, hasta el día 1 del mes siguiente: sus campañas se detienen ahí, y los destinatarios que faltaban no reciben el mensaje. Los mensajes que Meta no factura, como una respuesta a un cliente que acaba de escribir, siguen saliendo.',
        'Para aumentar el presupuesto, pídaselo a su IA. Esta alerta se envía como máximo una vez al mes y por importe de presupuesto.',
      ].join('\n\n'),
      bouton: null,
    },
    paiement_refuse_numero: {
      sujet: 'El pago de su número de WhatsApp ha fallado',
      corps: [
        'Hola,',
        'El pago de la renovación del número de WhatsApp proporcionado al espacio {{espace}} ha fallado. Nuestro proveedor de pagos volverá a intentarlo en los próximos días.',
        'Sin el pago, los envíos del número se detendrán el {{date_coupure}} (respuestas de la Inbox, campañas, escenarios, agentes de IA y API). Actualice su tarjeta desde la página «Conectar WhatsApp» de la consola («Gestionar mi suscripción»), o pídaselo a su IA.',
      ].join('\n\n'),
      bouton: 'Actualizar mi tarjeta',
    },
    paiement_refuse_pro: {
      sujet: 'El pago de su plan Pro ha fallado',
      corps: [
        'Hola,',
        'El pago de la renovación del plan Pro del espacio {{espace}} ha fallado. Nuestro proveedor de pagos volverá a intentarlo en los próximos días.',
        'Sin el pago, el espacio volverá al plan Free, con sus límites. Actualice su tarjeta desde la página «Plan» de la consola, o pídaselo a su IA.',
      ].join('\n\n'),
      bouton: 'Actualizar mi tarjeta',
    },
    agence_credit_bientot: {
      sujet: 'Recargue el crédito de su agencia antes del {{date_echeance}}',
      corps: [
        'Hola,',
        'El crédito de su agencia (espacio {{espace}}) no cubre lo que se renueva a partir del {{date_echeance}}: faltan {{manque}} sin IVA para el próximo mes.',
        'Sin recarga, los clientes que ya no estén cubiertos pasan al plan Free en su fecha de renovación, y sus opciones se detienen. No se borrará nada. Recargue desde la pestaña «Facturación».',
      ].join('\n\n'),
      bouton: 'Recargar mi crédito',
    },
    credit_whatsapp_bas_client: {
      sujet: '{{client}}: línea de crédito casi agotada',
      corps: [
        'Hola,',
        'El saldo de la línea de crédito de su cliente {{client}} baja de 10 €: quedan {{solde}}. Cuando llegue a cero, no saldrá ningún mensaje de WhatsApp de su número, ni siquiera las respuestas a sus clientes, y sus campañas se pondrán en pausa.',
        'Recárguela en «Clientes», «Gestionar».',
      ].join('\n\n'),
      bouton: 'Recargar para este cliente',
    },
    credit_whatsapp_epuise_client: {
      sujet: '{{client}}: sus mensajes de WhatsApp ya no salen',
      corps: [
        'Hola,',
        'La línea de crédito de su cliente {{client}} está agotada. Ya no sale ningún mensaje de WhatsApp de su número, ni siquiera las respuestas a sus clientes, y sus campañas están en pausa.',
        'Recárguela en «Clientes», «Gestionar»: sus campañas se reanudan solas.',
        'Esta alerta se envía como máximo una vez al día.',
      ].join('\n\n'),
      bouton: 'Recargar para este cliente',
    },
    agence_credit_insuffisant: {
      sujet: 'Crédito insuficiente: hay clientes de su agencia en el plan Free',
      corps: [
        'Hola,',
        'El crédito de su agencia (espacio {{espace}}) ya no basta para pagar a todos sus clientes. Han pasado al plan Free, con sus límites: {{clients}}.',
        'No se borra nada. En cuanto recargue, cada uno recupera su plan, sin rehacer nada.',
      ].join('\n\n'),
      bouton: 'Recargar mi crédito',
    },
    paiement_refuse_solo: {
      sujet: 'El pago de su plan Solo ha fallado',
      corps: [
        'Hola,',
        'El pago de la renovación del plan Solo del espacio {{espace}} ha fallado. Nuestro proveedor de pagos volverá a intentarlo en los próximos días.',
        'Sin el pago, el espacio volverá al plan Free, con sus límites. Actualice su tarjeta desde la página «Plan» de la consola, o pídaselo a su IA.',
      ].join('\n\n'),
      bouton: 'Actualizar mi tarjeta',
    },
    paiement_refuse_pro_option: {
      sujet: 'El pago de su plan Pro ha fallado',
      corps: [
        'Hola,',
        'El pago de la renovación del plan Pro del espacio {{espace}} ha fallado. Nuestro proveedor de pagos volverá a intentarlo en los próximos días.',
        'Sin el pago, el espacio volverá al plan Free, con sus límites, y su opción Línea de crédito se detendrá con él: los mensajes de WhatsApp de los números de la opción dejarán de salir, incluidas las respuestas a sus clientes. El saldo de la línea de crédito se conserva. Actualice su tarjeta desde la página «Plan» de la consola, o pídaselo a su IA.',
      ].join('\n\n'),
      bouton: 'Actualizar mi tarjeta',
    },
    paiement_refuse_option_wa: {
      sujet: 'El pago de su opción Línea de crédito ha fallado',
      corps: [
        'Hola,',
        'El pago de la renovación de la opción Línea de crédito del espacio {{espace}} ha fallado. Nuestro proveedor de pagos volverá a intentarlo en los próximos días.',
        'Sin el pago, los mensajes de WhatsApp de los números de la opción dejarán de salir, incluidas las respuestas a sus clientes. Actualice su tarjeta desde la pestaña Línea de crédito de la página «Plan» de la consola.',
      ].join('\n\n'),
      bouton: 'Actualizar mi tarjeta',
    },
    option_wa_sans_droit: {
      sujet: 'Su opción Línea de crédito se ha cancelado',
      corps: [
        'Hola,',
        'La opción Línea de crédito del espacio {{espace}} se pagó cuando el plan del espacio ya no la incluía, por ejemplo, tras el fin de una prueba del plan Pro. La hemos cancelado: sus números no envían a través de la línea de crédito.',
        'Para cualquier pregunta sobre este pago, contáctenos desde el Soporte de la consola.',
      ].join('\n\n'),
      bouton: 'Ver mi plan',
    },
    ligne_credit_disponible: {
      sujet: 'Sus mensajes de WhatsApp, pagados en Messaging Me',
      corps: [
        'Hola,',
        'El plan del espacio {{espace}} está activo: ya puede pagar sus mensajes de WhatsApp en Messaging Me, sin tarjeta en Meta, por {{prix_ligne}} sin IVA por número y mes.',
        'Un número conectado sin la aplicación WhatsApp Business conserva sus conversaciones, sus plantillas se copian y la calidad de estas vuelve a empezar de cero; los mensajes de un número que conserva la aplicación siguen pagándose con la tarjeta que usted tiene en Meta.',
      ].join('\n\n'),
      bouton: 'Contratar la opción',
    },
    annonce_solo: {
      sujet: 'Nuevo: la consola de Messaging Me por {{prix_solo_mois}} sin IVA al mes',
      corps: [
        'Hola,',
        'El espacio {{espace}} está en el plan Free. Hoy lanzamos el plan Solo: la consola de Messaging Me para una sola persona, por {{prix_solo_mois}} sin IVA al mes o {{prix_solo_an}} sin IVA al año.',
        'Con él, usted responde a sus clientes en la Inbox, construye sus escenarios, sigue sus estadísticas, y el asistente construye su agente de IA con usted, para 250 contactos en lugar de 100. Su widget ya no lleva la mención «Messaging Me».',
        'El plan Solo se contrata en la página Plan, con un clic, sin prueba. Para un equipo, el plan Pro sigue disponible en el mismo lugar.',
      ].join('\n\n'),
      bouton: 'Ver el plan Solo',
    },
    annonce_plusieurs_numeros: {
      sujet: 'Nuevo: dos números de WhatsApp con el plan Solo, cuatro con el Pro',
      corps: [
        'Hola,',
        '¿Tiene un segundo número de WhatsApp, para otra ciudad u otra actividad? Ahora puede unirse al primero, con un solo plan y sin coste adicional.',
        'El plan Solo cubre 2 números y 250 contactos en total, por {{prix_solo}} sin IVA al mes. El plan Pro cubre 4 números y 1000 contactos en total, por {{prix_pro}} sin IVA al mes. Cada número conserva sus conversaciones.',
        'Elija su plan y luego escríbanos desde el Soporte de la consola: nosotros conectamos su segundo número por usted.',
      ].join('\n\n'),
      bouton: 'Ver los planes',
    },
    ligne_credit_sur_demande: {
      sujet: 'Sus mensajes de WhatsApp, pagados en Messaging Me',
      corps: [
        'Hola,',
        'El plan del espacio {{espace}} está activo: puede pagar sus mensajes de WhatsApp en Messaging Me, sin tarjeta en Meta, por {{prix_ligne}} sin IVA por número y mes. La línea de crédito está disponible previa solicitud: escríbanos desde el Soporte de la consola.',
        'Un número conectado sin la aplicación WhatsApp Business conserva sus conversaciones, sus plantillas se copian y la calidad de estas vuelve a empezar de cero; los mensajes de un número que conserva la aplicación siguen pagándose con la tarjeta que usted tiene en Meta.',
      ].join('\n\n'),
      bouton: 'Escribir a Soporte',
    },
    option_wa_arretee: {
      sujet: 'Sus envíos por la línea de crédito se han detenido',
      corps: [
        'Hola,',
        'La opción Línea de crédito del espacio {{espace}} ha terminado: sus envíos por la línea de crédito están detenidos, su saldo se conserva.',
        'Para volver a enviar: contrate de nuevo la opción, o conecte su número con su tarjeta en Meta.',
      ].join('\n\n'),
      bouton: 'Conectar WhatsApp',
    },
    limite_modeles_80: {
      sujet: 'Ha enviado el 80 % de las plantillas de este mes',
      corps: [
        'Hola,',
        'El espacio {{espace}} ha enviado el 80 % de las {{limite}} plantillas de WhatsApp que el plan Free permite este mes. Por encima de ese límite, los envíos de plantillas se rechazarán hasta el mes que viene; las respuestas dentro de las 24 horas siguientes a un mensaje del cliente siguen siendo posibles.',
        'El plan Pro no tiene este límite.',
      ].join('\n\n'),
      bouton: 'Ver los planes',
    },
    limite_modeles_solo_80: {
      sujet: 'Ha enviado el 80 % de las plantillas de este mes',
      corps: [
        'Hola,',
        'El espacio {{espace}} ha enviado el 80 % de las {{limite}} plantillas de WhatsApp que el plan Solo permite este mes. Por encima de ese límite, los envíos de plantillas se rechazarán hasta el mes que viene; las respuestas dentro de las 24 horas siguientes a un mensaje del cliente siguen siendo posibles.',
        'El plan Pro no tiene este límite.',
      ].join('\n\n'),
      bouton: 'Ver los planes',
    },
    limite_modeles_100: {
      sujet: 'Límite alcanzado: sus plantillas de WhatsApp ya no salen este mes',
      corps: [
        'Hola,',
        'El espacio {{espace}} ha enviado las {{limite}} plantillas de WhatsApp que el plan Free permite este mes: los envíos de plantillas (campañas, recordatorios, escenarios) se rechazan hasta el mes que viene. Las respuestas dentro de las 24 horas siguientes a un mensaje del cliente siguen siendo posibles.',
        'Pase a Pro para enviar sin este límite, de inmediato.',
      ].join('\n\n'),
      bouton: 'Pasar a Pro',
    },
    limite_modeles_solo_100: {
      sujet: 'Límite alcanzado: sus plantillas de WhatsApp ya no salen este mes',
      corps: [
        'Hola,',
        'El espacio {{espace}} ha enviado las {{limite}} plantillas de WhatsApp que el plan Solo permite este mes: los envíos de plantillas (campañas, recordatorios, escenarios) se rechazan hasta el mes que viene. Las respuestas dentro de las 24 horas siguientes a un mensaje del cliente siguen siendo posibles.',
        'Pase a Pro para enviar sin este límite, de inmediato.',
      ].join('\n\n'),
      bouton: 'Pasar a Pro',
    },
    annonce_plafond_appels: {
      sujet: 'A partir del {{date}}, {{limite_heure}} llamadas por hora y {{limite_jour}} al día en el plan Free',
      corps: [
        'Hola,',
        'A partir del {{date}}, el plan Free permite {{limite_heure}} llamadas a nuestra API por hora y {{limite_jour}} al día. Por encima de ese límite, las llamadas se rechazarán hasta la hora siguiente, o hasta la medianoche, hora de París.',
        'Para continuar sin interrupción, el plan Solo permite {{limite_heure_solo}} llamadas por hora y {{limite_jour_solo}} al día, por {{prix_solo}} sin IVA al mes. El plan Pro permite {{limite_heure_pro}} por hora, sin límite diario, por {{prix_pro}} sin IVA al mes.',
      ].join('\n\n'),
      bouton: 'Pasar a Solo',
    },
    limite_appels_80: {
      sujet: 'Ha usado el 80 % de sus llamadas de hoy',
      corps: [
        'Hola,',
        'El espacio {{espace}} ha usado el 80 % de las {{limite}} llamadas a la API que el plan Free permite al día. Por encima de ese límite, las llamadas se rechazarán hasta la medianoche, hora de París.',
        'El plan Solo permite {{limite_solo}} al día, por {{prix_solo}} sin IVA al mes. El plan Pro permite {{limite_heure_pro}} por hora, sin límite diario, por {{prix_pro}} sin IVA al mes.',
      ].join('\n\n'),
      bouton: 'Pasar a Solo',
    },
    limite_appels_100: {
      sujet: 'Su espacio ha alcanzado su límite de llamadas de hoy',
      corps: [
        'Hola,',
        'El espacio {{espace}} ha alcanzado las {{limite}} llamadas a la API que el plan Free permite al día. Las llamadas se rechazan hasta la medianoche, hora de París.',
        'El plan Solo permite {{limite_solo}} al día, por {{prix_solo}} sin IVA al mes. El plan Pro permite {{limite_heure_pro}} por hora, sin límite diario, por {{prix_pro}} sin IVA al mes.',
      ].join('\n\n'),
      bouton: 'Pasar a Solo',
    },
    limite_appels_solo_80: {
      sujet: 'Ha usado el 80 % de sus llamadas de hoy',
      corps: [
        'Hola,',
        'El espacio {{espace}} ha usado el 80 % de las {{limite}} llamadas a la API que el plan Solo permite al día. Por encima de ese límite, las llamadas se rechazarán hasta la medianoche, hora de París.',
        'El plan Pro permite {{limite_heure_pro}} por hora, sin límite diario, por {{prix_pro}} sin IVA al mes.',
      ].join('\n\n'),
      bouton: 'Ver los planes',
    },
    limite_appels_solo_100: {
      sujet: 'Su espacio ha alcanzado su límite de llamadas de hoy',
      corps: [
        'Hola,',
        'El espacio {{espace}} ha alcanzado las {{limite}} llamadas a la API que el plan Solo permite al día. Las llamadas se rechazan hasta la medianoche, hora de París.',
        'El plan Pro permite {{limite_heure_pro}} por hora, sin límite diario, por {{prix_pro}} sin IVA al mes.',
      ].join('\n\n'),
      bouton: 'Ver los planes',
    },
    limite_appels_heure: {
      sujet: 'Su espacio ha alcanzado su límite de llamadas por hora',
      corps: [
        'Hola,',
        'El espacio {{espace}} ha alcanzado las {{limite_heure}} llamadas a la API que el plan Free permite por hora. Las llamadas se rechazan hasta la hora siguiente.',
        'El plan Solo permite {{limite_heure_solo}} por hora y {{limite_jour_solo}} al día, por {{prix_solo}} sin IVA al mes. El plan Pro permite {{limite_heure_pro}} por hora, sin límite diario, por {{prix_pro}} sin IVA al mes.',
      ].join('\n\n'),
      bouton: 'Pasar a Solo',
    },
    limite_appels_solo_heure: {
      sujet: 'Su espacio ha alcanzado su límite de llamadas por hora',
      corps: [
        'Hola,',
        'El espacio {{espace}} ha alcanzado las {{limite_heure}} llamadas a la API que el plan Solo permite por hora. Las llamadas se rechazan hasta la hora siguiente.',
        'El plan Pro permite {{limite_heure_pro}} por hora, sin límite diario, por {{prix_pro}} sin IVA al mes.',
      ].join('\n\n'),
      bouton: 'Ver los planes',
    },
    limite_appels_mois_80: {
      sujet: 'Ha usado el 80 % de sus llamadas del mes',
      corps: [
        'Hola,',
        'El espacio {{espace}} ha usado el 80 % de las {{limite_mois}} llamadas a la API que el plan Free permite al mes. Por encima de ese límite, las llamadas se rechazarán hasta el día 1 del próximo mes.',
        'El plan Solo permite {{limite_mois_solo}} al mes, por {{prix_solo}} sin IVA al mes. El plan Pro permite {{limite_heure_pro}} por hora, sin límite diario ni mensual, por {{prix_pro}} sin IVA al mes.',
      ].join('\n\n'),
      bouton: 'Pasar a Solo',
    },
    limite_appels_mois_100: {
      sujet: 'Su espacio ha alcanzado su límite de llamadas del mes',
      corps: [
        'Hola,',
        'El espacio {{espace}} ha alcanzado las {{limite_mois}} llamadas a la API que el plan Free permite al mes. Las llamadas se rechazan hasta el día 1 del próximo mes.',
        'El plan Solo permite {{limite_mois_solo}} al mes, por {{prix_solo}} sin IVA al mes. El plan Pro permite {{limite_heure_pro}} por hora, sin límite diario ni mensual, por {{prix_pro}} sin IVA al mes.',
      ].join('\n\n'),
      bouton: 'Pasar a Solo',
    },
    limite_appels_mois_solo_80: {
      sujet: 'Ha usado el 80 % de sus llamadas del mes',
      corps: [
        'Hola,',
        'El espacio {{espace}} ha usado el 80 % de las {{limite_mois}} llamadas a la API que el plan Solo permite al mes. Por encima de ese límite, las llamadas se rechazarán hasta el día 1 del próximo mes.',
        'El plan Pro permite {{limite_heure_pro}} por hora, sin límite diario ni mensual, por {{prix_pro}} sin IVA al mes.',
      ].join('\n\n'),
      bouton: 'Ver los planes',
    },
    limite_appels_mois_solo_100: {
      sujet: 'Su espacio ha alcanzado su límite de llamadas del mes',
      corps: [
        'Hola,',
        'El espacio {{espace}} ha alcanzado las {{limite_mois}} llamadas a la API que el plan Solo permite al mes. Las llamadas se rechazan hasta el día 1 del próximo mes.',
        'El plan Pro permite {{limite_heure_pro}} por hora, sin límite diario ni mensual, por {{prix_pro}} sin IVA al mes.',
      ].join('\n\n'),
      bouton: 'Ver los planes',
    },
    conversations_bientot_effacees: {
      sujet: '{{conversations}} conversaciones se borran de Messaging Me en los próximos {{horizon}} días',
      corps: [
        'Hola,',
        'Al menos {{conversations}} conversaciones del espacio {{espace}} se borran de Messaging Me en los próximos {{horizon}} días: el plan Free conserva una conversación durante los {{conservation}} días siguientes a su último mensaje.',
        'Pase a Pro ahora y las conserva: el historial se queda {{conservation_pro}} días, en la Inbox y también para su IA y sus herramientas, por {{prix_pro}} sin IVA al mes.',
        'Sus contactos se quedan y, si también usa WhatsApp en su teléfono, allí no se borra nada.',
      ].join('\n\n'),
      bouton: 'Conservar mis conversaciones',
    },
    limite_contacts_80: {
      sujet: 'Está cerca de su límite de contactos',
      corps: [
        'Hola,',
        'El espacio {{espace}} tiene {{contacts}} de los {{limite}} contactos que permite el plan Free, incluidos los que le escribieron primero. Por encima de ese límite, ya no será posible crear ni importar contactos, y un cliente nuevo que le escriba no entrará en Messaging Me.',
        'El plan Pro permite {{limite_pro}}.',
      ].join('\n\n'),
      bouton: 'Ver los planes',
    },
    limite_contacts_solo_80: {
      sujet: 'Está cerca de su límite de contactos',
      corps: [
        'Hola,',
        'El espacio {{espace}} tiene {{contacts}} de los {{limite}} contactos que permite el plan Solo, incluidos los que le escribieron primero. Por encima de ese límite, ya no será posible crear ni importar contactos, y un cliente nuevo que le escriba no entrará en Messaging Me.',
        'El plan Pro permite {{limite_pro}}.',
      ].join('\n\n'),
      bouton: 'Ver los planes',
    },
    limite_contacts_100: {
      sujet: 'Límite alcanzado: su espacio Free está lleno',
      corps: [
        'Hola,',
        'El espacio {{espace}} ha alcanzado los {{limite}} contactos que permite el plan Free, incluidos los que le escribieron primero: ya no se puede crear ni importar ningún contacto, y un cliente nuevo que le escriba ya no entra en Messaging Me (el mensaje no se registra, y sus agentes de IA no le responden).',
        'Pase a Pro para gestionar hasta {{limite_pro}}, de inmediato, o elimine los contactos que ya no necesite, pidiéndoselo a su IA.',
      ].join('\n\n'),
      bouton: 'Pasar a Pro',
    },
    limite_contacts_solo_100: {
      sujet: 'Límite alcanzado: su espacio Solo está lleno',
      corps: [
        'Hola,',
        'El espacio {{espace}} ha alcanzado los {{limite}} contactos que permite el plan Solo, incluidos los que le escribieron primero: ya no se puede crear ni importar ningún contacto, y un cliente nuevo que le escriba ya no entra en Messaging Me (el mensaje no se registra, y sus agentes de IA no le responden).',
        'Pase a Pro para gestionar hasta {{limite_pro}}, de inmediato, o elimine los contactos que ya no necesite, pidiéndoselo a su IA.',
      ].join('\n\n'),
      bouton: 'Pasar a Pro',
    },
    limite_contacts_depassee: {
      sujet: 'Su espacio Free tiene demasiados contactos',
      corps: [
        'Hola,',
        'El espacio {{espace}} tiene {{contacts}} contactos, frente a los {{limite}} del plan Free (incluidos los que le escribieron primero). Elimine al menos {{a_supprimer}} para volver al límite, y algunos más para hacer sitio, pidiéndoselo a su IA: mientras el espacio supere su límite, estas eliminaciones no tienen tope diario.',
        'Mientras el espacio esté lleno, no se puede crear ni importar ningún contacto, y un cliente nuevo que le escriba no entra en Messaging Me (el mensaje no se registra, y sus agentes de IA no le responden). Sus contactos actuales le escriben y reciben sus mensajes como antes.',
        'Pase a Pro para gestionar hasta {{limite_pro}}, de inmediato.',
      ].join('\n\n'),
      bouton: 'Ver mi plan',
    },
    limite_contacts_solo_depassee: {
      sujet: 'Su espacio Solo tiene demasiados contactos',
      corps: [
        'Hola,',
        'El espacio {{espace}} tiene {{contacts}} contactos, frente a los {{limite}} del plan Solo (incluidos los que le escribieron primero). Elimine al menos {{a_supprimer}} para volver al límite, y algunos más para hacer sitio, pidiéndoselo a su IA: mientras el espacio supere su límite, estas eliminaciones no tienen tope diario.',
        'Mientras el espacio esté lleno, no se puede crear ni importar ningún contacto, y un cliente nuevo que le escriba no entra en Messaging Me (el mensaje no se registra, y sus agentes de IA no le responden). Sus contactos actuales le escriben y reciben sus mensajes como antes.',
        'Pase a Pro para gestionar hasta {{limite_pro}}, de inmediato.',
      ].join('\n\n'),
      bouton: 'Ver mi plan',
    },
    limite_contacts_pro_80: {
      sujet: 'Está cerca de su límite de contactos',
      corps: [
        'Hola,',
        'El espacio {{espace}} tiene {{contacts}} de los {{limite}} contactos que permite el plan Pro, incluidos los que le escribieron primero. Por encima de ese límite, ya no será posible crear ni importar contactos, y un cliente nuevo que le escriba no entrará en Messaging Me.',
        'Añada {{contacts_pack}} contactos por {{prix_pack_mois}} sin IVA al mes ({{prix_pack_an}} sin IVA al año con el plan Pro anual), con un clic desde la página Plan. El plan Business va más allá: solicítelo desde la misma página.',
      ].join('\n\n'),
      bouton: 'Añadir contactos',
    },
    limite_contacts_pro_100: {
      sujet: 'Límite alcanzado: su espacio Pro está lleno',
      corps: [
        'Hola,',
        'El espacio {{espace}} ha alcanzado los {{limite}} contactos que permite el plan Pro, incluidos los que le escribieron primero: ya no se puede crear ni importar ningún contacto, y un cliente nuevo que le escriba ya no entra en Messaging Me (el mensaje no se registra, y sus agentes de IA no le responden).',
        'Añada {{contacts_pack}} contactos por {{prix_pack_mois}} sin IVA al mes ({{prix_pack_an}} sin IVA al año con el plan Pro anual), con un clic desde la página Plan: el límite sube en cuanto se acepta el pago. El plan Business va más allá; también puede eliminar los contactos que ya no necesite.',
      ].join('\n\n'),
      bouton: 'Añadir contactos',
    },
    limite_contacts_business_80: {
      sujet: 'Está cerca de su límite de contactos',
      corps: [
        'Hola,',
        'El espacio {{espace}} tiene {{contacts}} de los {{limite}} contactos que permite el plan Business, incluidos los que le escribieron primero. Por encima de ese límite, ya no será posible crear ni importar contactos, y un cliente nuevo que le escriba no entrará en Messaging Me.',
        'El plan Enterprise fija el número de contactos a su medida: solicítelo desde la página Plan.',
      ].join('\n\n'),
      bouton: 'Ver los planes',
    },
    limite_contacts_business_100: {
      sujet: 'Límite alcanzado: su espacio Business está lleno',
      corps: [
        'Hola,',
        'El espacio {{espace}} ha alcanzado los {{limite}} contactos que permite el plan Business, incluidos los que le escribieron primero: ya no se puede crear ni importar ningún contacto, y un cliente nuevo que le escriba ya no entra en Messaging Me (el mensaje no se registra, y sus agentes de IA no le responden).',
        'El plan Enterprise fija el número de contactos a su medida: solicítelo desde la página Plan, o elimine los contactos que ya no necesite.',
      ].join('\n\n'),
      bouton: 'Ver los planes',
    },
    limite_contacts_business_pack_80: {
      sujet: 'Está cerca de su límite de contactos',
      corps: [
        'Hola,',
        'El espacio {{espace}} tiene {{contacts}} de los {{limite}} contactos que permite el plan Business, incluidos los que le escribieron primero. Por encima de ese límite, ya no será posible crear ni importar contactos, y un cliente nuevo que le escriba no entrará en Messaging Me.',
        'Añada {{contacts_pack}} contactos por {{prix_pack_mois}} sin IVA al mes, con un clic desde la página Plan.',
      ].join('\n\n'),
      bouton: 'Añadir contactos',
    },
    limite_contacts_business_pack_100: {
      sujet: 'Límite alcanzado: su espacio Business está lleno',
      corps: [
        'Hola,',
        'El espacio {{espace}} ha alcanzado los {{limite}} contactos que permite el plan Business, incluidos los que le escribieron primero: ya no se puede crear ni importar ningún contacto, y un cliente nuevo que le escriba ya no entra en Messaging Me (el mensaje no se registra, y sus agentes de IA no le responden).',
        'Añada {{contacts_pack}} contactos por {{prix_pack_mois}} sin IVA al mes, con un clic desde la página Plan: el límite sube en cuanto se acepta el pago. O elimine los contactos que ya no necesite.',
      ].join('\n\n'),
      bouton: 'Añadir contactos',
    },
    espace_plein_entrant: {
      sujet: 'Su espacio está lleno: un cliente nuevo no ha entrado',
      corps: [
        'Hola,',
        'Un cliente nuevo le ha escrito por WhatsApp, pero el espacio {{espace}} ya tiene los {{limite}} contactos que permite su plan: el mensaje no ha entrado en Messaging Me. Ese cliente no tiene ficha ni conversación, y sus agentes de IA no le han respondido.',
        'Pase al plan superior para recibir a todos sus clientes, o elimine los contactos que ya no necesite, pidiéndoselo a su IA.',
        'Esta alerta se envía como máximo una vez al día.',
      ].join('\n\n'),
      bouton: 'Ver los planes',
    },
    espace_plein_entrant_business: {
      sujet: 'Su espacio está lleno: un cliente nuevo no ha entrado',
      corps: [
        'Hola,',
        'Un cliente nuevo le ha escrito por WhatsApp, pero el espacio {{espace}} ya tiene los {{limite}} contactos que permite su plan Business: el mensaje no ha entrado en Messaging Me. Ese cliente no tiene ficha ni conversación, y sus agentes de IA no le han respondido.',
        'Añada {{contacts_pack}} contactos por {{prix_pack_mois}} sin IVA al mes, con un clic desde la página Plan, o elimine los contactos que ya no necesite, pidiéndoselo a su IA.',
        'Esta alerta se envía como máximo una vez al día.',
      ].join('\n\n'),
      bouton: 'Añadir contactos',
    },
    limite_contacts_entreprise_80: {
      sujet: 'Está cerca del límite de contactos de su contrato',
      corps: [
        'Hola,',
        'El espacio {{espace}} tiene {{contacts}} de los {{limite}} contactos que prevé su contrato Enterprise, incluidos los que le escribieron primero.',
        'Para aumentar este límite, contáctenos desde el Soporte de la consola: lo ajustamos a sus necesidades.',
      ].join('\n\n'),
      bouton: 'Escribir a Soporte',
    },
    limite_contacts_entreprise_100: {
      sujet: 'Límite alcanzado: su espacio Enterprise está lleno',
      corps: [
        'Hola,',
        'El espacio {{espace}} ha alcanzado los {{limite}} contactos que prevé su contrato Enterprise, incluidos los que le escribieron primero: ya no se puede crear ni importar ningún contacto, y un cliente nuevo que le escriba ya no entra en Messaging Me (el mensaje no se registra, y sus agentes de IA no le responden).',
        'Contáctenos desde el Soporte de la consola: aumentamos su límite.',
      ].join('\n\n'),
      bouton: 'Escribir a Soporte',
    },
    limite_contacts_entreprise_remplacement: {
      sujet: 'Límite alcanzado: sus contactos más antiguos cederán su lugar',
      corps: [
        'Hola,',
        'El espacio {{espace}} ha alcanzado los {{limite}} contactos que prevé su contrato Enterprise, incluidos los que le escribieron primero. La opción «Eliminar los más antiguos cuando el espacio esté lleno» está activada: a partir de ahora, cada contacto nuevo borra el más antiguo, con su conversación, sus mensajes y su análisis. Es irreversible.',
        'Para conservar todos sus contactos, contáctenos desde el Soporte de la consola: aumentamos su límite.',
      ].join('\n\n'),
      bouton: 'Escribir a Soporte',
    },
    espace_plein_entrant_entreprise: {
      sujet: 'Su espacio está lleno: un cliente nuevo no ha entrado',
      corps: [
        'Hola,',
        'Un cliente nuevo le ha escrito por WhatsApp, pero el espacio {{espace}} ya tiene los {{limite}} contactos que prevé su contrato Enterprise: el mensaje no ha entrado en Messaging Me. Ese cliente no tiene ficha ni conversación, y sus agentes de IA no le han respondido.',
        'Contáctenos desde el Soporte de la consola: aumentamos su límite.',
        'Esta alerta se envía como máximo una vez al día.',
      ].join('\n\n'),
      bouton: 'Escribir a Soporte',
    },
    transfert_equipe: {
      sujet: 'Una conversación espera a su equipo: {{contact}}',
      corps: [
        'Hola,',
        'La conversación con {{contact}} se acaba de traspasar al equipo del espacio {{espace}}: el contacto espera una respuesta.',
        'Puede responderle libremente hasta el {{fin_fenetre}}; después, se necesita una plantilla aprobada (un número vinculado mediante la aplicación WhatsApp Business no tiene este límite).',
      ].join('\n\n'),
      bouton: 'Abrir la conversación',
    },
    transfert_equipe_free: {
      sujet: 'Una conversación espera su respuesta: {{contact}}',
      corps: [
        'Hola,',
        'La conversación con {{contact}} se acaba de traspasar al equipo del espacio {{espace}}: el contacto espera una respuesta.',
        'Respóndale desde su IA, pidiéndole las conversaciones que esperan respuesta, o desde su aplicación. En ambos casos, la respuesta es libre hasta el {{fin_fenetre}}; después, se necesita una plantilla aprobada (un número vinculado mediante la aplicación WhatsApp Business no tiene este límite).',
        'La Inbox de la consola, para responder en equipo, forma parte del plan Pro.',
      ].join('\n\n'),
      bouton: 'Ver el plan Pro',
    },
    transfert_equipe_site: {
      sujet: 'Un visitante de su sitio web espera a su equipo: {{contact}}',
      corps: [
        'Hola,',
        'Un visitante de su sitio web ({{contact}}) espera una respuesta: su conversación se acaba de traspasar al equipo del espacio {{espace}}.',
        'Puede responderle en cualquier momento, desde su IA o desde su aplicación: el Live Chat no tiene el límite de 24 horas. Leerá su respuesta allí si sigue en su sitio web; si no, en su próxima visita.',
      ].join('\n\n'),
      bouton: 'Abrir la conversación',
    },
    bienvenue: {
      sujet: 'Le damos la bienvenida a Messaging Me',
      corps: [
        'Hola,',
        'Su espacio {{espace}} está listo. Tres pasos lo ponen en servicio: conectar su número de WhatsApp, construir un agente de IA a partir de su sitio web para que responda a sus clientes, y poner la burbuja de WhatsApp en su sitio web.',
        'Todo se puede hacer desde la consola, o pidiéndoselo a su IA: conoce cada paso y retoma donde usted lo dejó.',
      ].join('\n\n'),
      bouton: 'Abrir la consola',
    },
    relance_numero: {
      sujet: 'Su número de WhatsApp aún no está conectado',
      corps: [
        'Hola,',
        'El espacio {{espace}} aún no tiene número de WhatsApp. Es el primer paso: sin número, sus clientes no pueden escribirle.',
        'Conecte su propio número, o elija un número proporcionado por Messaging Me en unos minutos, desde la página «Conectar WhatsApp» de la consola, o pídaselo a su IA. La guía le lleva al camino adecuado, en unas pocas preguntas.',
      ].join('\n\n'),
      bouton: 'Encontrar mi camino',
    },
    relance_repondeur: {
      sujet: 'Su número está conectado: ¿quién responde a sus clientes?',
      corps: [
        'Hola,',
        'El número de WhatsApp del espacio {{espace}} está conectado, pero no hay ningún contestador automático en funcionamiento: cada mensaje espera a que alguien de su equipo responda.',
        'Construya un agente de IA a partir de su sitio web en unos minutos, o pídaselo a su IA: sus clientes tendrán respuesta a cualquier hora.',
      ].join('\n\n'),
      bouton: 'Construir un agente de IA',
    },
    relance_silence: {
      sujet: 'Su número de WhatsApp aún no ha recibido ningún mensaje',
      corps: [
        'Hola,',
        'El número de WhatsApp del espacio {{espace}} lleva una semana en servicio, pero aún no ha recibido ni enviado ningún mensaje.',
        'Para que sus clientes le escriban, ponga la burbuja de WhatsApp en su sitio web, o comparta su número. Su IA puede crear la burbuja y darle el código que debe pegar.',
      ].join('\n\n'),
      bouton: 'Poner la burbuja de WhatsApp',
    },
    recap_semaine: {
      sujet: 'Su semana en WhatsApp: {{messages_recus}} mensajes recibidos',
      corps: [
        'Hola,',
        'La semana del {{semaine_du}} en el espacio {{espace}}:\n{{messages_recus}} mensajes recibidos, {{messages_envoyes}} enviados, {{conversations}} conversaciones, {{demandes}} de ellas traspasadas a su equipo.\nCrédito de IA restante: {{credit}}.',
        'El plan Pro añade las estadísticas detalladas, la Inbox del equipo y los escenarios, sin límite de plantillas.',
      ].join('\n\n'),
      bouton: 'Ver los planes',
    },
    shopify_limite_contacts: {
      sujet: 'Algunos clientes de su tienda Shopify ya no reciben sus mensajes',
      corps: [
        'Hola,',
        'El espacio {{espace}} ha alcanzado el límite de contactos de su plan: los mensajes de pedido de la tienda {{boutique}} ya no salen para los clientes nuevos. Los clientes que ya están en sus contactos los siguen recibiendo.',
        'Pase a un plan superior para que cada cliente vuelva a recibir su confirmación.',
      ].join('\n\n'),
      bouton: 'Ver los planes',
    },
    woocommerce_limite_contacts: {
      sujet: 'Algunos clientes de su tienda WooCommerce ya no reciben sus mensajes',
      corps: [
        'Hola,',
        'El espacio {{espace}} ha alcanzado el límite de contactos de su plan: los mensajes de pedido de la tienda {{boutique}} ya no salen para los clientes nuevos. Los clientes que ya están en sus contactos los siguen recibiendo.',
        'Pase a un plan superior para que cada cliente vuelva a recibir su confirmación.',
      ].join('\n\n'),
      bouton: 'Ver los planes',
    },
    woocommerce_cles_refusees: {
      sujet: 'Su tienda WooCommerce está desconectada',
      corps: [
        'Hola,',
        'La tienda {{boutique}} rechaza ahora las claves del espacio {{espace}}: se han eliminado o revocado en WooCommerce. La tienda está desconectada, y sus mensajes de pedido ya no salen.',
        'Para reanudarlos, vuelva a conectar la tienda desde Herramientas > Integraciones > WooCommerce.',
      ].join('\n\n'),
      bouton: 'Volver a conectar la tienda',
    },
    shopify_demande_donnees: {
      sujet: 'Un cliente de su tienda Shopify solicita sus datos',
      corps: [
        'Hola,',
        'Shopify nos transmite la solicitud de un cliente de la tienda {{boutique}} que quiere conocer los datos que usted tiene sobre él. La solicitud, con el nombre del cliente, está en el panel de administración de su tienda.',
        'En el espacio {{espace}}, su ficha se encuentra por el número de teléfono en los contactos de la consola, o desde su IA con la herramienta get_contact. Es usted quien debe responderle.',
      ].join('\n\n'),
      bouton: null,
    },
    scenario_programme_en_ligne: {
      sujet: 'Su escenario «{{scenario}}» está en línea',
      corps: [
        'Hola,',
        'Meta ha aprobado la plantilla que usted escribió en el escenario «{{scenario}}»: la versión que publicó está en línea, y sus contactos ya la reciben.',
      ].join('\n\n'),
      bouton: 'Abrir el escenario',
    },
    scenario_programme_refuse: {
      sujet: '«{{scenario}}» no se ha puesto en línea',
      corps: [
        'Hola,',
        'La versión del escenario «{{scenario}}» que usted publicó no se ha puesto en línea: {{raison}}. Nada ha cambiado para sus contactos: la versión anterior sigue funcionando.',
        'Corrija el bloque en el constructor y vuelva a publicar.',
      ].join('\n\n'),
      bouton: 'Corregir el escenario',
    },
    application_numero_coupe: {
      sujet: 'WhatsApp ha inhabilitado su número',
      corps: [
        'Hola,',
        'WhatsApp ha inhabilitado el número {{numero}}, vinculado al espacio {{espace}} mediante la aplicación WhatsApp Business: ya no sale ni entra ningún mensaje por Messaging Me.',
        'Un número inhabilitado por WhatsApp no se puede volver a vincular. Pregunte a su IA cómo seguir: otro número, o la API oficial de WhatsApp con una cuenta de Meta Business.',
      ].join('\n\n'),
      bouton: null,
    },
    application_premiers_geles: {
      sujet: 'WhatsApp ha rechazado un mensaje de su número',
      corps: [
        'Hola,',
        'WhatsApp ha rechazado un primer mensaje del número {{numero}}, vinculado al espacio {{espace}} mediante la aplicación WhatsApp Business. Los primeros mensajes de este número (Shopify, su IA, la API) quedan suspendidos durante 72 horas.',
        'Las respuestas a los clientes que le escriben siguen saliendo.',
      ].join('\n\n'),
      bouton: null,
    },
    application_appareil_retire: {
      sujet: 'Su número de WhatsApp ya no está vinculado',
      corps: [
        'Hola,',
        'El número {{numero}} ya no está vinculado al espacio {{espace}}: el dispositivo Messaging Me se ha retirado desde el teléfono (WhatsApp Business, Dispositivos vinculados). Ya no sale ni entra ningún mensaje por Messaging Me.',
        'Para volver a vincularlo, pida a su IA un nuevo enlace de conexión: basta con escanear el código QR.',
      ].join('\n\n'),
      bouton: null,
    },
    application_en_sommeil: {
      sujet: 'Su número de WhatsApp está en reposo',
      corps: [
        'Hola,',
        'El número {{numero}}, vinculado al espacio {{espace}} mediante la aplicación WhatsApp Business, no ha recibido ni enviado ningún mensaje desde hace {{jours}} días: su conexión se ha puesto en reposo. Mientras siga en reposo, los mensajes que recibe no llegan a Messaging Me.',
        'Para reactivarlo, pida a su IA un nuevo enlace de conexión.',
      ].join('\n\n'),
      bouton: null,
    },
    suivi_correction_prete: {
      sujet: 'Una corrección espera su clic en el espacio {{espace}}',
      corps: [
        'Hola,',
        'Tras una puesta en línea en el espacio {{espace}}, nuestro seguimiento ha detectado lo que no funciona como estaba previsto:',
        '{{defauts}}',
        'El asistente de IA de la consola ha preparado una corrección. Nada cambia hasta que usted haga clic: abra «Ver la corrección», lea lo que hace y después haga clic en el botón de la página.',
        'Ese botón es válido hasta el {{expire_le}}. Pasado ese plazo, vuelva a pedir la corrección al asistente de IA de la consola.',
      ].join('\n\n'),
      bouton: 'Ver la corrección',
    },
    suivi_sans_credit: {
      sujet: 'No se ha podido preparar una corrección: crédito de IA agotado',
      corps: [
        'Hola,',
        'Tras una puesta en línea en el espacio {{espace}}, nuestro seguimiento ha detectado lo que no funciona como estaba previsto:',
        '{{defauts}}',
        'El asistente de IA de la consola no ha podido preparar la corrección: el crédito de IA del espacio está agotado. Recárguelo con «Recargar el crédito de IA» y después pida la corrección al asistente de IA de la consola («Ayuda» y luego «Recibir acompañamiento», arriba a la derecha de cada pantalla).',
      ].join('\n\n'),
      bouton: 'Recargar el crédito de IA',
    },
    suivi_sans_correction: {
      sujet: 'Una corrección pendiente en el espacio {{espace}}',
      corps: [
        'Hola,',
        'Tras una puesta en línea en el espacio {{espace}}, nuestro seguimiento ha detectado lo que no funciona como estaba previsto:',
        '{{defauts}}',
        'El asistente de IA de la consola no ha podido preparar la corrección por sí solo. Retómela en la consola con el asistente («Ayuda» y luego «Recibir acompañamiento», arriba a la derecha de cada pantalla), o pídasela a su IA.',
      ].join('\n\n'),
      bouton: 'Abrir la consola',
    },
    suivi_sans_correction_claude: {
      sujet: 'Una corrección que debe pedir a su IA en el espacio {{espace}}',
      corps: [
        'Hola,',
        'Tras una puesta en línea en el espacio {{espace}}, nuestro seguimiento ha detectado lo que no funciona como estaba previsto:',
        '{{defauts}}',
        'Pida la corrección a su IA: la preparará con usted, y usted la pondrá en línea con un clic.',
      ].join('\n\n'),
      bouton: null,
    },
  },
  aide: {
    depannage: { libelle: '¿Algo no funciona? Solución de problemas, paso a paso', page: 'https://app.messagingme.fr/es/ayuda/resolver-problemas-de-conexion-del-numero/' },
    guide: { libelle: 'Conectar mi número: la guía, en unas pocas preguntas', page: 'https://app.messagingme.fr/es/ayuda/guia-del-numero-de-whatsapp/' },
    application: { libelle: 'Conservar mi aplicación WhatsApp Business, paso a paso', page: 'https://app.messagingme.fr/es/ayuda/conservar-mi-aplicacion-whatsapp-business/' },
    agent: { libelle: 'Construir un agente de IA, paso a paso', page: 'https://app.messagingme.fr/es/ayuda/crear-un-agente-de-ia/' },
    bulle: { libelle: 'Poner una burbuja de WhatsApp en mi sitio web, paso a paso', page: 'https://app.messagingme.fr/es/ayuda/poner-un-boton-de-whatsapp-en-mi-sitio/' },
    inbox: { libelle: 'Responder a un cliente en la Inbox, paso a paso', page: 'https://app.messagingme.fr/es/ayuda/responder-en-la-inbox/' },
    chezMeta: { libelle: 'Lo que necesita en Meta, paso a paso', page: 'https://app.messagingme.fr/es/ayuda/lo-que-necesita-en-meta/' },
    payerMeta: { libelle: 'Pagar a Meta: su tarjeta o la línea de crédito', page: 'https://app.messagingme.fr/es/ayuda/pagar-a-meta-anadir-su-tarjeta/' },
    offre: { libelle: 'Elegir mi plan: qué incluye cada uno', page: 'https://app.messagingme.fr/es/ayuda/elegir-mi-plan/' },
    shopify: { libelle: 'Conectar mi tienda Shopify, paso a paso', page: 'https://app.messagingme.fr/es/ayuda/conectar-mi-tienda-shopify/' },
    blocTemplate: { libelle: 'El bloque «Enviar una plantilla», paso a paso', page: 'https://app.messagingme.fr/es/ayuda/bloque-envio-de-plantilla/' },
  },
};
