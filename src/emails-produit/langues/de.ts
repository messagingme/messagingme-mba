import type { TraductionsEmails } from '../traductions';

/** Les e-mails du produit en allemand. La clé est celle du catalogue ; le lien du bouton vient de lui (`traductions.ts`). */
export const DE: TraductionsEmails = {
  emails: {
    credit_epuise: {
      sujet: 'KI-Guthaben aufgebraucht: Ihre KI-Agenten antworten nicht mehr',
      corps: [
        'Guten Tag,',
        'Das KI-Guthaben des Arbeitsbereichs {{espace}} ist aufgebraucht. Ihre KI-Agenten, einschließlich der automatischen Antwort, antworten nicht mehr: Die Nachrichten, die sie übernommen hätten, landen für Ihr Team in der Inbox unter „Zu bearbeiten“.',
        'Laden Sie das Guthaben auf, damit sie wieder antworten, in der Konsole oder indem Sie Ihre KI darum bitten.',
        'Diese Benachrichtigung wird höchstens einmal pro Tag versendet.',
      ].join('\n\n'),
      bouton: 'KI-Guthaben aufladen',
    },
    numero_suspendu_fin: {
      sujet: 'Ihre WhatsApp-Nummer sendet keine Nachrichten mehr',
      corps: [
        'Guten Tag,',
        'Das Abonnement der WhatsApp-Nummer, die wir dem Arbeitsbereich {{espace}} bereitgestellt haben, ist beendet: Der Versand über diese Nummer ist gestoppt (Antworten aus der Inbox, Kampagnen, Szenarien, KI-Agenten und API).',
        'Die Nummer bleibt bis zum {{date_liberation}} für Ihren Arbeitsbereich reserviert. Um sie zu behalten, schließen Sie das Abonnement vor diesem Datum auf der Seite „WhatsApp verbinden“ der Konsole erneut ab, oder bitten Sie Ihre KI darum: Sie erhalten dieselbe Nummer zurück und müssen nichts neu einrichten.',
        'Nach diesem Datum wird sie freigegeben und kann Ihnen nicht mehr zurückgegeben werden.',
      ].join('\n\n'),
      bouton: '„WhatsApp verbinden“ öffnen',
    },
    numero_suspendu_impaye: {
      sujet: 'Ihre WhatsApp-Nummer sendet keine Nachrichten mehr',
      corps: [
        'Guten Tag,',
        'Die Verlängerung des Abonnements der WhatsApp-Nummer, die wir dem Arbeitsbereich {{espace}} bereitgestellt haben, ist seit 7 Tagen nicht bezahlt: Der Versand über diese Nummer ist gestoppt (Antworten aus der Inbox, Kampagnen, Szenarien, KI-Agenten und API).',
        'Bezahlen Sie die Rechnung auf der Seite „WhatsApp verbinden“ der Konsole („Mein Abonnement verwalten“), oder bitten Sie Ihre KI darum: Der Versand läuft weiter, sobald sie bezahlt ist.',
      ].join('\n\n'),
      bouton: '„WhatsApp verbinden“ öffnen',
    },
    numero_rappel_liberation: {
      sujet: 'Ihre WhatsApp-Nummer wird am {{date_liberation}} freigegeben',
      corps: [
        'Guten Tag,',
        'Das Abonnement der WhatsApp-Nummer, die wir dem Arbeitsbereich {{espace}} bereitgestellt haben, ist beendet, und die Nummer wird am {{date_liberation}} freigegeben: Sie verlässt dann Ihren Arbeitsbereich und kann Ihnen nicht mehr zurückgegeben werden.',
        'Um sie zu behalten, schließen Sie das Abonnement vor diesem Datum auf der Seite „WhatsApp verbinden“ der Konsole erneut ab, oder bitten Sie Ihre KI darum.',
      ].join('\n\n'),
      bouton: '„WhatsApp verbinden“ öffnen',
    },
    numero_libere: {
      sujet: 'Ihre WhatsApp-Nummer wurde freigegeben',
      corps: [
        'Guten Tag,',
        'Das Abonnement der WhatsApp-Nummer, die wir dem Arbeitsbereich {{espace}} bereitgestellt haben, ist seit 7 Tagen beendet. Die Nummer wurde daher freigegeben: Sie gehört nicht mehr zu Ihrem Arbeitsbereich und kann Ihnen nicht mehr zurückgegeben werden.',
        'Um WhatsApp weiter zu nutzen, verbinden Sie auf der Seite „WhatsApp verbinden“ der Konsole eine andere Nummer.',
      ].join('\n\n'),
      bouton: '„WhatsApp verbinden“ öffnen',
    },
    aide_connexion: {
      sujet: 'Ihre WhatsApp-Nummer ist noch nicht verbunden',
      corps: [
        'Guten Tag,',
        'Sie haben begonnen, die Nummer des Arbeitsbereichs {{espace}} zu verbinden, und es fehlen nur noch wenige Minuten. Öffnen Sie „WhatsApp verbinden“ erneut.',
        'Sie kommen auf einem Bildschirm nicht weiter? Schicken Sie uns einen Screenshot über die Seite „Support“ ({{lien_support}}), wir antworten Ihnen.',
      ].join('\n\n'),
      bouton: 'Verbindung fortsetzen',
    },
    aide_connexion_perdue: {
      sujet: 'Ihre WhatsApp-Nummer: Die Verbindung ist noch nicht abgeschlossen',
      corps: [
        'Guten Tag,',
        'Das Fenster von Meta wurde geschlossen oder hat die Verbindung zu unserer Seite verloren. Das kommt häufig vor, und Sie haben nichts kaputt gemacht.',
        'Öffnen Sie „WhatsApp verbinden“ erneut: Meta übernimmt in der Regel, was Sie bereits ausgefüllt haben. Schließen Sie keine Seite, bevor Sie auf den letzten Button von Meta geklickt haben: „Finish“ oder „Continue to feature setup“ (der Name kann abweichen). Ihre Nummer ist erst nach diesem Klick verbunden; die Bankkarte kann warten.',
      ].join('\n\n'),
      bouton: 'Verbindung fortsetzen',
    },
    aide_connexion_code: {
      sujet: 'Der Code von Meta: So bestätigen Sie ihn',
      corps: [
        'Guten Tag,',
        'Sie waren fast am Ziel. Öffnen Sie auf Ihrem Telefon in WhatsApp Business die Nachricht von „Facebook Business“, tippen Sie auf „Connect“ und scannen Sie den Code oder fügen Sie ihn ein.',
        'Kehren Sie dann zu Meta zurück und gehen Sie bis zum letzten Button: „Finish“ oder „Continue to feature setup“ (der Name kann abweichen). Ihre Nummer ist erst nach diesem Klick verbunden; die Bankkarte kann warten.',
      ].join('\n\n'),
      bouton: 'Verbindung fortsetzen',
    },
    aide_connexion_compte: {
      sujet: 'Welches Meta-Konto sollten Sie wählen?',
      corps: [
        'Guten Tag,',
        'Steht Ihr Unternehmen in der Liste? Wählen Sie es aus. Wenn nicht, wählen Sie „Create a business portfolio“ und geben Sie seinen Namen ein.',
        'Für diesen Schritt ist keine Bankkarte nötig.',
      ].join('\n\n'),
      bouton: 'Verbindung fortsetzen',
    },
    aide_connexion_finie: {
      sujet: 'Ihre WhatsApp-Nummer: Bei Meta ist alles erledigt, es fehlt nur noch ein Klick',
      corps: [
        'Guten Tag,',
        'Sie haben die Schritte bei Meta für die Nummer des Arbeitsbereichs {{espace}} abgeschlossen, aber unsere Seite hat das Ende der Verbindung nicht erhalten: Ihre Nummer ist noch nicht verbunden.',
        'Öffnen Sie „WhatsApp verbinden“ erneut und setzen Sie die Verbindung fort: Meta übernimmt in der Regel, was Sie bereits ausgefüllt haben. Lassen Sie die Seite geöffnet, bis sie meldet, dass Ihre Nummer verbunden ist.',
      ].join('\n\n'),
      bouton: 'Verbindung fortsetzen',
    },
    coexistence_coupee: {
      sujet: 'Ihre WhatsApp-Nummer sendet nicht mehr über Messaging Me',
      corps: [
        'Guten Tag,',
        'Meta hat die Verbindung zwischen Ihrer WhatsApp Business-App und Messaging Me für die Nummer {{numero}} des Arbeitsbereichs {{espace}} getrennt. {{cause}}',
        'Seitdem geht über Messaging Me keine Nachricht mehr hinaus (Antworten aus der Inbox, Kampagnen, Szenarien, KI-Agenten und API), und die laufenden WhatsApp-Kampagnen sind pausiert.',
        'Um die Verbindung wiederherzustellen, öffnen Sie die WhatsApp Business-App auf Ihrem Telefon und wählen Sie dann auf der Seite „WhatsApp verbinden“ der Konsole erneut, sie zu behalten, wie beim ersten Mal, oder bitten Sie Ihre KI darum. Die Kampagnen laufen weiter, sobald die Verbindung wieder steht. Falls Meta dabei ein neues WhatsApp-Konto anlegt, prüfen Sie Ihre Vorlagen und starten Sie Ihre Kampagnen dann selbst neu.',
      ].join('\n\n'),
      bouton: '„WhatsApp verbinden“ öffnen',
    },
    essai_rappel: {
      sujet: 'Ihre Testphase im {{formule}}-Tarif endet am {{date_fin_essai}}',
      corps: [
        'Guten Tag,',
        'Die kostenlose Testphase des {{formule}}-Tarifs im Arbeitsbereich {{espace}} endet am {{date_fin_essai}}.',
        'Um den {{formule}}-Tarif zu behalten, bezahlen Sie ihn auf der Seite „Tarif“ der Konsole, oder bitten Sie Ihre KI darum. Andernfalls wechselt Ihr Arbeitsbereich an diesem Tag zurück in den Free-Tarif: Nichts wird gelöscht, und sobald Sie den Tarif bezahlen, ist alles wieder verfügbar.',
      ].join('\n\n'),
      bouton: '{{formule}}-Tarif bezahlen',
    },
    essai_fini: {
      sujet: 'Ihre Testphase im {{formule}}-Tarif ist beendet',
      corps: [
        'Guten Tag,',
        'Die kostenlose Testphase des {{formule}}-Tarifs im Arbeitsbereich {{espace}} ist beendet: Ihr Arbeitsbereich ist wieder im Free-Tarif. Nichts wurde gelöscht.',
        'Um den {{formule}}-Tarif zurückzubekommen, bezahlen Sie ihn auf der Seite „Tarif“ der Konsole, oder bitten Sie Ihre KI darum: Alles ist sofort wieder verfügbar.',
      ].join('\n\n'),
      bouton: '{{formule}}-Tarif bezahlen',
    },
    pro_suite_numero: {
      sujet: 'Ihr Pro-Tarif endet am {{date_fin_pro}}: Was wird aus Ihrer Nummer?',
      corps: [
        'Guten Tag,',
        'Der Pro-Tarif des Arbeitsbereichs {{espace}} endet am {{date_fin_pro}}. Die WhatsApp-Nummer, die wir Ihnen bereitgestellt haben, war darin inbegriffen.',
        'Sie behalten sie über dieses Datum hinaus: Sie kostet dann {{prix_numero}} zzgl. MwSt. pro Monat, abgebucht von derselben Karte wie Ihr Pro-Tarif, und Sie müssen nichts neu einrichten.',
        'Wenn Sie die Nummer lieber zurückgeben möchten, wählen Sie das auf der Seite „Tarif“ der Konsole, oder bitten Sie Ihre KI darum: Der Versand über diese Nummer wird mit dem Ende des Pro-Tarifs gestoppt, und 7 Tage später wird sie freigegeben.',
      ].join('\n\n'),
      bouton: 'Seite „Tarif“ öffnen',
    },
    credit_bas: {
      sujet: 'KI-Guthaben fast aufgebraucht: noch {{solde}}',
      corps: [
        'Guten Tag,',
        'Das KI-Guthaben des Arbeitsbereichs {{espace}} ist unter 0,50 € gefallen: noch {{solde}}. Wenn es bei null ist, antworten Ihre KI-Agenten, einschließlich der automatischen Antwort, nicht mehr, und die Nachrichten landen in der Inbox unter „Zu bearbeiten“.',
        'Laden Sie es jetzt auf, in der Konsole oder indem Sie Ihre KI darum bitten, damit sie ohne Unterbrechung weiter antworten.',
      ].join('\n\n'),
      bouton: 'KI-Guthaben aufladen',
    },
    credit_whatsapp_bas: {
      sujet: 'Kreditlinie fast aufgebraucht: noch {{solde}}',
      corps: [
        'Guten Tag,',
        'Das Guthaben der Kreditlinie des Arbeitsbereichs {{espace}} ist unter 10 € gefallen: noch {{solde}}. Wenn es bei null ist, geht keine WhatsApp-Nachricht mehr von Ihrer Nummer hinaus, auch keine Antwort an Ihre Kunden, und Ihre Kampagnen werden pausiert.',
        'Laden Sie sie jetzt auf, in der Konsole oder indem Sie Ihre KI darum bitten, damit Ihre Nachrichten weiter hinausgehen.',
      ].join('\n\n'),
      bouton: 'Kreditlinie aufladen',
    },
    credit_whatsapp_epuise: {
      sujet: 'Kreditlinie aufgebraucht: WhatsApp-Nachrichten gestoppt',
      corps: [
        'Guten Tag,',
        'Die Kreditlinie des Arbeitsbereichs {{espace}} ist aufgebraucht. Es geht keine WhatsApp-Nachricht mehr von Ihrer Nummer hinaus, auch keine Antwort an Ihre Kunden: Ihre Kampagnen sind pausiert, und die Unterhaltungen, die die automatische Antwort übernommen hätte, landen in der Inbox unter „Zu bearbeiten“.',
        'Laden Sie die Kreditlinie auf, in der Konsole oder indem Sie Ihre KI darum bitten: Ihre Kampagnen laufen dann von selbst weiter.',
        'Diese Benachrichtigung wird höchstens einmal pro Tag versendet.',
      ].join('\n\n'),
      bouton: 'Kreditlinie aufladen',
    },
    budget_messages_seuil: {
      sujet: 'Budget für WhatsApp-Nachrichten: 80 % erreicht',
      corps: [
        'Guten Tag,',
        'Die WhatsApp-Nachrichten des Arbeitsbereichs {{espace}} haben 80 % seines Monatsbudgets von {{budget}} zzgl. MwSt. erreicht, berechnet zum höchsten Preis von Meta. Sobald das Budget erreicht ist, sendet Messaging Me bis zum 1. des nächsten Monats keine Nachricht mehr, die Meta berechnet. Nachrichten, die Meta nicht berechnet, etwa eine Antwort an einen Kunden, der gerade geschrieben hat, gehen weiterhin hinaus.',
        'Um das Budget zu erhöhen, bitten Sie Ihre KI darum.',
      ].join('\n\n'),
      bouton: null,
    },
    budget_messages_atteint: {
      sujet: 'WhatsApp-Budget erreicht: kostenpflichtige Nachrichten gestoppt',
      corps: [
        'Guten Tag,',
        'Der Arbeitsbereich {{espace}} hat sein Monatsbudget für WhatsApp-Nachrichten von {{budget}} zzgl. MwSt. erreicht. Messaging Me sendet bis zum 1. des nächsten Monats keine Nachricht mehr, die Meta berechnet: Ihre Kampagnen halten hier an, und ihre übrigen Empfänger erhalten nichts. Nachrichten, die Meta nicht berechnet, etwa eine Antwort an einen Kunden, der gerade geschrieben hat, gehen weiterhin hinaus.',
        'Um das Budget zu erhöhen, bitten Sie Ihre KI darum. Diese Benachrichtigung wird höchstens einmal pro Monat und Budgetbetrag versendet.',
      ].join('\n\n'),
      bouton: null,
    },
    paiement_refuse_numero: {
      sujet: 'Die Zahlung für Ihre WhatsApp-Nummer ist fehlgeschlagen',
      corps: [
        'Guten Tag,',
        'Die Zahlung für die Verlängerung der WhatsApp-Nummer, die wir dem Arbeitsbereich {{espace}} bereitgestellt haben, ist fehlgeschlagen. Unser Zahlungsdienstleister versucht es in den nächsten Tagen erneut.',
        'Ohne Zahlung wird der Versand über diese Nummer am {{date_coupure}} gestoppt (Antworten aus der Inbox, Kampagnen, Szenarien, KI-Agenten und API). Aktualisieren Sie Ihre Karte auf der Seite „WhatsApp verbinden“ der Konsole („Mein Abonnement verwalten“), oder bitten Sie Ihre KI darum.',
      ].join('\n\n'),
      bouton: 'Meine Karte aktualisieren',
    },
    paiement_refuse_pro: {
      sujet: 'Die Zahlung für Ihren Pro-Tarif ist fehlgeschlagen',
      corps: [
        'Guten Tag,',
        'Die Zahlung für die Verlängerung des Pro-Tarifs des Arbeitsbereichs {{espace}} ist fehlgeschlagen. Unser Zahlungsdienstleister versucht es in den nächsten Tagen erneut.',
        'Ohne Zahlung wechselt der Arbeitsbereich zurück in den Free-Tarif mit dessen Limits. Aktualisieren Sie Ihre Karte auf der Seite „Tarif“ der Konsole, oder bitten Sie Ihre KI darum.',
      ].join('\n\n'),
      bouton: 'Meine Karte aktualisieren',
    },
    agence_credit_bientot: {
      sujet: 'Laden Sie das Guthaben Ihrer Agentur vor dem {{date_echeance}} auf',
      corps: [
        'Guten Tag,',
        'Das Guthaben Ihrer Agentur (Arbeitsbereich {{espace}}) deckt nicht, was sich ab dem {{date_echeance}} verlängert: Für den kommenden Monat fehlen {{manque}} zzgl. MwSt.',
        'Ohne Aufladung wechseln die nicht mehr gedeckten Kunden an ihrem Verlängerungstag in den Free-Tarif, und Ihre Optionen enden. Es wird nichts gelöscht. Laden Sie im Tab „Abrechnung“ auf.',
      ].join('\n\n'),
      bouton: 'Mein Guthaben aufladen',
    },
    credit_whatsapp_bas_client: {
      sujet: '{{client}}: Kreditlinie fast aufgebraucht',
      corps: [
        'Guten Tag,',
        'Das Guthaben der Kreditlinie Ihres Kunden {{client}} ist unter 10 € gefallen: Es bleiben {{solde}}. Bei null geht keine WhatsApp-Nachricht mehr von seiner Nummer hinaus, auch keine Antwort an seine Kunden, und seine Kampagnen werden pausiert.',
        'Laden Sie sie unter „Kunden“, „Verwalten“ auf.',
      ].join('\n\n'),
      bouton: 'Für diesen Kunden aufladen',
    },
    credit_whatsapp_epuise_client: {
      sujet: '{{client}}: WhatsApp-Nachrichten gestoppt',
      corps: [
        'Guten Tag,',
        'Die Kreditlinie Ihres Kunden {{client}} ist aufgebraucht. Es geht keine WhatsApp-Nachricht mehr von seiner Nummer hinaus, auch keine Antwort an seine Kunden, und seine Kampagnen sind pausiert.',
        'Laden Sie sie unter „Kunden“, „Verwalten“ auf: Seine Kampagnen laufen dann von selbst weiter.',
        'Diese Benachrichtigung wird höchstens einmal pro Tag versendet.',
      ].join('\n\n'),
      bouton: 'Für diesen Kunden aufladen',
    },
    agence_credit_insuffisant: {
      sujet: 'Guthaben zu niedrig: Kunden Ihrer Agentur sind im Free-Tarif',
      corps: [
        'Guten Tag,',
        'Das Guthaben Ihrer Agentur (Arbeitsbereich {{espace}}) reicht nicht mehr für alle Ihre Kunden. In den Free-Tarif mit dessen Limits gewechselt: {{clients}}.',
        'Es wird nichts gelöscht. Sobald Sie aufladen, erhält jeder seinen Tarif zurück, ohne dass Sie etwas tun müssen.',
      ].join('\n\n'),
      bouton: 'Mein Guthaben aufladen',
    },
    paiement_refuse_solo: {
      sujet: 'Die Zahlung für Ihren Solo-Tarif ist fehlgeschlagen',
      corps: [
        'Guten Tag,',
        'Die Zahlung für die Verlängerung des Solo-Tarifs des Arbeitsbereichs {{espace}} ist fehlgeschlagen. Unser Zahlungsdienstleister versucht es in den nächsten Tagen erneut.',
        'Ohne Zahlung wechselt der Arbeitsbereich zurück in den Free-Tarif mit dessen Limits. Aktualisieren Sie Ihre Karte auf der Seite „Tarif“ der Konsole, oder bitten Sie Ihre KI darum.',
      ].join('\n\n'),
      bouton: 'Meine Karte aktualisieren',
    },
    paiement_refuse_pro_option: {
      sujet: 'Die Zahlung für Ihren Pro-Tarif ist fehlgeschlagen',
      corps: [
        'Guten Tag,',
        'Die Zahlung für die Verlängerung des Pro-Tarifs des Arbeitsbereichs {{espace}} ist fehlgeschlagen. Unser Zahlungsdienstleister versucht es in den nächsten Tagen erneut.',
        'Ohne Zahlung wechselt der Arbeitsbereich zurück in den Free-Tarif mit dessen Limits, und damit endet auch seine Option Kreditlinie: Die WhatsApp-Nachrichten der Nummern dieser Option werden gestoppt, auch die Antworten an Ihre Kunden. Das Guthaben der Kreditlinie bleibt erhalten. Aktualisieren Sie Ihre Karte auf der Seite „Tarif“ der Konsole, oder bitten Sie Ihre KI darum.',
      ].join('\n\n'),
      bouton: 'Meine Karte aktualisieren',
    },
    paiement_refuse_option_wa: {
      sujet: 'Die Zahlung für Ihre Option Kreditlinie ist fehlgeschlagen',
      corps: [
        'Guten Tag,',
        'Die Zahlung für die Verlängerung der Option Kreditlinie des Arbeitsbereichs {{espace}} ist fehlgeschlagen. Unser Zahlungsdienstleister versucht es in den nächsten Tagen erneut.',
        'Ohne Zahlung werden die WhatsApp-Nachrichten der Nummern dieser Option gestoppt, auch die Antworten an Ihre Kunden. Aktualisieren Sie Ihre Karte auf der Seite „Tarif“ der Konsole im Tab „Kreditlinie“.',
      ].join('\n\n'),
      bouton: 'Meine Karte aktualisieren',
    },
    option_wa_sans_droit: {
      sujet: 'Ihre Option Kreditlinie wurde gekündigt',
      corps: [
        'Guten Tag,',
        'Die Option Kreditlinie des Arbeitsbereichs {{espace}} wurde bezahlt, obwohl der Tarif des Arbeitsbereichs sie nicht mehr umfasste, zum Beispiel nach dem Ende einer Testphase des Pro-Tarifs. Wir haben sie gekündigt: Die Nummern dieser Option senden nicht über die Kreditlinie.',
        'Bei Fragen zu dieser Zahlung kontaktieren Sie uns über den Support in der Konsole.',
      ].join('\n\n'),
      bouton: 'Meinen Tarif ansehen',
    },
    ligne_credit_disponible: {
      sujet: 'Ihre WhatsApp-Nachrichten, bezahlt bei Messaging Me',
      corps: [
        'Guten Tag,',
        'Der Tarif des Arbeitsbereichs {{espace}} ist aktiv: Sie können Ihre WhatsApp-Nachrichten jetzt bei Messaging Me bezahlen, ohne Karte bei Meta, für {{prix_ligne}} zzgl. MwSt. pro Nummer und Monat.',
        'Eine Nummer, die ohne die WhatsApp Business-App verbunden ist, behält ihre Unterhaltungen, ihre Vorlagen werden kopiert, und deren Qualität beginnt wieder bei null; bei einer Nummer, die in der App bleibt, bezahlen Sie weiter mit Ihrer Karte bei Meta.',
      ].join('\n\n'),
      bouton: 'Option buchen',
    },
    annonce_solo: {
      sujet: 'Neu: die Konsole von Messaging Me für {{prix_solo_mois}} zzgl. MwSt. pro Monat',
      corps: [
        'Guten Tag,',
        'Der Arbeitsbereich {{espace}} ist im Free-Tarif. Heute starten wir Solo: die Konsole von Messaging Me für eine einzelne Person, für {{prix_solo_mois}} zzgl. MwSt. pro Monat oder {{prix_solo_an}} zzgl. MwSt. pro Jahr.',
        'Sie antworten Ihren Kunden in der Inbox, erstellen Ihre Szenarien, verfolgen Ihre Statistiken, und der Assistent baut mit Ihnen Ihren KI-Agenten auf, für 250 Kontakte statt 100. Ihr Widget trägt den Hinweis „Messaging Me“ nicht mehr.',
        'Solo buchen Sie auf der Seite „Tarif“, mit einem Klick, ohne Testphase. Für ein Team steht Pro an derselben Stelle weiterhin zur Wahl.',
      ].join('\n\n'),
      bouton: 'Solo ansehen',
    },
    annonce_plusieurs_numeros: {
      sujet: 'Neu: zwei WhatsApp-Nummern mit Solo, vier mit Pro',
      corps: [
        'Guten Tag,',
        'Sie haben eine zweite WhatsApp-Nummer, für eine andere Stadt oder ein anderes Geschäft? Sie kann jetzt zur ersten dazukommen, in einem einzigen Tarif und ohne Aufpreis.',
        'Der Solo-Tarif umfasst 2 Nummern und insgesamt 250 Kontakte, für {{prix_solo}} zzgl. MwSt. pro Monat. Der Pro-Tarif umfasst 4 Nummern und insgesamt 1.000 Kontakte, für {{prix_pro}} zzgl. MwSt. pro Monat. Jede Nummer behält ihre Unterhaltungen.',
        'Wählen Sie Ihren Tarif und schreiben Sie uns dann über den Support in der Konsole: Wir verbinden Ihre zweite Nummer für Sie.',
      ].join('\n\n'),
      bouton: 'Tarife ansehen',
    },
    ligne_credit_sur_demande: {
      sujet: 'Ihre WhatsApp-Nachrichten, bezahlt bei Messaging Me',
      corps: [
        'Guten Tag,',
        'Der Tarif des Arbeitsbereichs {{espace}} ist aktiv: Sie können Ihre WhatsApp-Nachrichten bei Messaging Me bezahlen, ohne Karte bei Meta, für {{prix_ligne}} zzgl. MwSt. pro Nummer und Monat. Die Kreditlinie gibt es auf Anfrage: Schreiben Sie uns über den Support in der Konsole.',
        'Eine Nummer, die ohne die WhatsApp Business-App verbunden ist, behält ihre Unterhaltungen, ihre Vorlagen werden kopiert, und deren Qualität beginnt wieder bei null; bei einer Nummer, die in der App bleibt, bezahlen Sie weiter mit Ihrer Karte bei Meta.',
      ].join('\n\n'),
      bouton: 'An den Support schreiben',
    },
    option_wa_arretee: {
      sujet: 'Ihr Versand über die Kreditlinie ist gestoppt',
      corps: [
        'Guten Tag,',
        'Die Option Kreditlinie des Arbeitsbereichs {{espace}} ist beendet: Ihr Versand über die Kreditlinie ist gestoppt, Ihr Guthaben bleibt erhalten.',
        'Um wieder zu senden, buchen Sie die Option erneut oder verbinden Sie Ihre Nummer mit Ihrer Karte bei Meta.',
      ].join('\n\n'),
      bouton: 'WhatsApp verbinden',
    },
    limite_modeles_80: {
      sujet: 'Sie haben 80 % der Vorlagen dieses Monats versendet',
      corps: [
        'Guten Tag,',
        'Der Arbeitsbereich {{espace}} hat 80 % der {{limite}} WhatsApp-Vorlagen versendet, die der Free-Tarif diesen Monat erlaubt. Darüber hinaus wird der Versand von Vorlagen bis zum nächsten Monat abgelehnt; Antworten innerhalb von 24 Stunden nach einer Nachricht des Kunden bleiben möglich.',
        'Der Pro-Tarif hat dieses Limit nicht.',
      ].join('\n\n'),
      bouton: 'Tarife ansehen',
    },
    limite_modeles_solo_80: {
      sujet: 'Sie haben 80 % der Vorlagen dieses Monats versendet',
      corps: [
        'Guten Tag,',
        'Der Arbeitsbereich {{espace}} hat 80 % der {{limite}} WhatsApp-Vorlagen versendet, die der Solo-Tarif diesen Monat erlaubt. Darüber hinaus wird der Versand von Vorlagen bis zum nächsten Monat abgelehnt; Antworten innerhalb von 24 Stunden nach einer Nachricht des Kunden bleiben möglich.',
        'Der Pro-Tarif hat dieses Limit nicht.',
      ].join('\n\n'),
      bouton: 'Tarife ansehen',
    },
    limite_modeles_100: {
      sujet: 'Limit erreicht: diesen Monat keine WhatsApp-Vorlagen mehr',
      corps: [
        'Guten Tag,',
        'Der Arbeitsbereich {{espace}} hat die {{limite}} WhatsApp-Vorlagen versendet, die der Free-Tarif diesen Monat erlaubt: Der Versand von Vorlagen (Kampagnen, Erinnerungen, Szenarien) wird bis zum nächsten Monat abgelehnt. Antworten innerhalb von 24 Stunden nach einer Nachricht des Kunden bleiben möglich.',
        'Wechseln Sie zu Pro, um ohne dieses Limit zu senden, und zwar sofort.',
      ].join('\n\n'),
      bouton: 'Zu Pro wechseln',
    },
    limite_modeles_solo_100: {
      sujet: 'Limit erreicht: diesen Monat keine WhatsApp-Vorlagen mehr',
      corps: [
        'Guten Tag,',
        'Der Arbeitsbereich {{espace}} hat die {{limite}} WhatsApp-Vorlagen versendet, die der Solo-Tarif diesen Monat erlaubt: Der Versand von Vorlagen (Kampagnen, Erinnerungen, Szenarien) wird bis zum nächsten Monat abgelehnt. Antworten innerhalb von 24 Stunden nach einer Nachricht des Kunden bleiben möglich.',
        'Wechseln Sie zu Pro, um ohne dieses Limit zu senden, und zwar sofort.',
      ].join('\n\n'),
      bouton: 'Zu Pro wechseln',
    },
    annonce_plafond_appels: {
      sujet: 'Ab dem {{date}}: {{limite_heure}} Aufrufe pro Stunde und {{limite_jour}} pro Tag im Free-Tarif',
      corps: [
        'Guten Tag,',
        'Ab dem {{date}} erlaubt der Free-Tarif {{limite_heure}} Aufrufe unserer API pro Stunde und {{limite_jour}} pro Tag. Darüber hinaus werden Aufrufe bis zur nächsten Stunde oder bis Mitternacht (Pariser Zeit) abgelehnt.',
        'Um ohne Unterbrechung weiterzuarbeiten, erlaubt der Solo-Tarif {{limite_heure_solo}} Aufrufe pro Stunde und {{limite_jour_solo}} pro Tag, für {{prix_solo}} zzgl. MwSt. pro Monat. Der Pro-Tarif erlaubt {{limite_heure_pro}} pro Stunde, ohne Tageslimit, für {{prix_pro}} zzgl. MwSt. pro Monat.',
      ].join('\n\n'),
      bouton: 'Zu Solo wechseln',
    },
    limite_appels_80: {
      sujet: 'Sie haben 80 % Ihrer heutigen Aufrufe verbraucht',
      corps: [
        'Guten Tag,',
        'Der Arbeitsbereich {{espace}} hat 80 % der {{limite}} API-Aufrufe verbraucht, die der Free-Tarif pro Tag erlaubt. Darüber hinaus werden Aufrufe bis Mitternacht (Pariser Zeit) abgelehnt.',
        'Der Solo-Tarif erlaubt {{limite_solo}} pro Tag, für {{prix_solo}} zzgl. MwSt. pro Monat. Der Pro-Tarif erlaubt {{limite_heure_pro}} pro Stunde, ohne Tageslimit, für {{prix_pro}} zzgl. MwSt. pro Monat.',
      ].join('\n\n'),
      bouton: 'Zu Solo wechseln',
    },
    limite_appels_100: {
      sujet: 'Ihr Arbeitsbereich hat sein Tageslimit für Aufrufe erreicht',
      corps: [
        'Guten Tag,',
        'Der Arbeitsbereich {{espace}} hat die {{limite}} API-Aufrufe erreicht, die der Free-Tarif pro Tag erlaubt. Aufrufe werden bis Mitternacht (Pariser Zeit) abgelehnt.',
        'Der Solo-Tarif erlaubt {{limite_solo}} pro Tag, für {{prix_solo}} zzgl. MwSt. pro Monat. Der Pro-Tarif erlaubt {{limite_heure_pro}} pro Stunde, ohne Tageslimit, für {{prix_pro}} zzgl. MwSt. pro Monat.',
      ].join('\n\n'),
      bouton: 'Zu Solo wechseln',
    },
    limite_appels_solo_80: {
      sujet: 'Sie haben 80 % Ihrer heutigen Aufrufe verbraucht',
      corps: [
        'Guten Tag,',
        'Der Arbeitsbereich {{espace}} hat 80 % der {{limite}} API-Aufrufe verbraucht, die der Solo-Tarif pro Tag erlaubt. Darüber hinaus werden Aufrufe bis Mitternacht (Pariser Zeit) abgelehnt.',
        'Der Pro-Tarif erlaubt {{limite_heure_pro}} pro Stunde, ohne Tageslimit, für {{prix_pro}} zzgl. MwSt. pro Monat.',
      ].join('\n\n'),
      bouton: 'Tarife ansehen',
    },
    limite_appels_solo_100: {
      sujet: 'Ihr Arbeitsbereich hat sein Tageslimit für Aufrufe erreicht',
      corps: [
        'Guten Tag,',
        'Der Arbeitsbereich {{espace}} hat die {{limite}} API-Aufrufe erreicht, die der Solo-Tarif pro Tag erlaubt. Aufrufe werden bis Mitternacht (Pariser Zeit) abgelehnt.',
        'Der Pro-Tarif erlaubt {{limite_heure_pro}} pro Stunde, ohne Tageslimit, für {{prix_pro}} zzgl. MwSt. pro Monat.',
      ].join('\n\n'),
      bouton: 'Tarife ansehen',
    },
    limite_appels_heure: {
      sujet: 'Ihr Arbeitsbereich hat sein Stundenlimit für Aufrufe erreicht',
      corps: [
        'Guten Tag,',
        'Der Arbeitsbereich {{espace}} hat die {{limite_heure}} API-Aufrufe erreicht, die der Free-Tarif pro Stunde erlaubt. Aufrufe werden bis zur nächsten Stunde abgelehnt.',
        'Der Solo-Tarif erlaubt {{limite_heure_solo}} pro Stunde und {{limite_jour_solo}} pro Tag, für {{prix_solo}} zzgl. MwSt. pro Monat. Der Pro-Tarif erlaubt {{limite_heure_pro}} pro Stunde, ohne Tageslimit, für {{prix_pro}} zzgl. MwSt. pro Monat.',
      ].join('\n\n'),
      bouton: 'Zu Solo wechseln',
    },
    limite_appels_solo_heure: {
      sujet: 'Ihr Arbeitsbereich hat sein Stundenlimit für Aufrufe erreicht',
      corps: [
        'Guten Tag,',
        'Der Arbeitsbereich {{espace}} hat die {{limite_heure}} API-Aufrufe erreicht, die der Solo-Tarif pro Stunde erlaubt. Aufrufe werden bis zur nächsten Stunde abgelehnt.',
        'Der Pro-Tarif erlaubt {{limite_heure_pro}} pro Stunde, ohne Tageslimit, für {{prix_pro}} zzgl. MwSt. pro Monat.',
      ].join('\n\n'),
      bouton: 'Tarife ansehen',
    },
    limite_appels_mois_80: {
      sujet: 'Sie haben 80 % Ihrer Aufrufe in diesem Monat verbraucht',
      corps: [
        'Guten Tag,',
        'Der Arbeitsbereich {{espace}} hat 80 % der {{limite_mois}} API-Aufrufe verbraucht, die der Free-Tarif pro Monat erlaubt. Darüber hinaus werden Aufrufe bis zum 1. des nächsten Monats abgelehnt.',
        'Der Solo-Tarif erlaubt {{limite_mois_solo}} pro Monat, für {{prix_solo}} zzgl. MwSt. pro Monat. Der Pro-Tarif erlaubt {{limite_heure_pro}} pro Stunde, ohne Tages- oder Monatslimit, für {{prix_pro}} zzgl. MwSt. pro Monat.',
      ].join('\n\n'),
      bouton: 'Zu Solo wechseln',
    },
    limite_appels_mois_100: {
      sujet: 'Ihr Arbeitsbereich hat sein Monatslimit für Aufrufe erreicht',
      corps: [
        'Guten Tag,',
        'Der Arbeitsbereich {{espace}} hat die {{limite_mois}} API-Aufrufe erreicht, die der Free-Tarif pro Monat erlaubt. Aufrufe werden bis zum 1. des nächsten Monats abgelehnt.',
        'Der Solo-Tarif erlaubt {{limite_mois_solo}} pro Monat, für {{prix_solo}} zzgl. MwSt. pro Monat. Der Pro-Tarif erlaubt {{limite_heure_pro}} pro Stunde, ohne Tages- oder Monatslimit, für {{prix_pro}} zzgl. MwSt. pro Monat.',
      ].join('\n\n'),
      bouton: 'Zu Solo wechseln',
    },
    limite_appels_mois_solo_80: {
      sujet: 'Sie haben 80 % Ihrer Aufrufe in diesem Monat verbraucht',
      corps: [
        'Guten Tag,',
        'Der Arbeitsbereich {{espace}} hat 80 % der {{limite_mois}} API-Aufrufe verbraucht, die der Solo-Tarif pro Monat erlaubt. Darüber hinaus werden Aufrufe bis zum 1. des nächsten Monats abgelehnt.',
        'Der Pro-Tarif erlaubt {{limite_heure_pro}} pro Stunde, ohne Tages- oder Monatslimit, für {{prix_pro}} zzgl. MwSt. pro Monat.',
      ].join('\n\n'),
      bouton: 'Tarife ansehen',
    },
    limite_appels_mois_solo_100: {
      sujet: 'Ihr Arbeitsbereich hat sein Monatslimit für Aufrufe erreicht',
      corps: [
        'Guten Tag,',
        'Der Arbeitsbereich {{espace}} hat die {{limite_mois}} API-Aufrufe erreicht, die der Solo-Tarif pro Monat erlaubt. Aufrufe werden bis zum 1. des nächsten Monats abgelehnt.',
        'Der Pro-Tarif erlaubt {{limite_heure_pro}} pro Stunde, ohne Tages- oder Monatslimit, für {{prix_pro}} zzgl. MwSt. pro Monat.',
      ].join('\n\n'),
      bouton: 'Tarife ansehen',
    },
    conversations_bientot_effacees: {
      sujet: '{{conversations}} Unterhaltungen werden innerhalb von {{horizon}} Tagen aus Messaging Me gelöscht',
      corps: [
        'Guten Tag,',
        'Mindestens {{conversations}} Unterhaltungen des Arbeitsbereichs {{espace}} werden in den nächsten {{horizon}} Tagen aus Messaging Me gelöscht: Der Free-Tarif bewahrt eine Unterhaltung nach ihrer letzten Nachricht noch {{conservation}} Tage lang auf.',
        'Wechseln Sie jetzt zu Pro, und Sie behalten sie: Der Verlauf bleibt {{conservation_pro}} Tage erhalten, in der Inbox ebenso wie für Ihre KI und Ihre Tools, für {{prix_pro}} zzgl. MwSt. pro Monat.',
        'Ihre Kontakte bleiben, und wenn Sie WhatsApp auch auf Ihrem Telefon nutzen, wird dort nichts gelöscht.',
      ].join('\n\n'),
      bouton: 'Meine Unterhaltungen behalten',
    },
    limite_contacts_80: {
      sujet: 'Sie nähern sich Ihrem Kontaktlimit',
      corps: [
        'Guten Tag,',
        'Der Arbeitsbereich {{espace}} hat {{contacts}} der {{limite}} Kontakte erreicht, die der Free-Tarif erlaubt, darunter auch die, die Ihnen von sich aus geschrieben haben. Darüber hinaus lassen sich keine Kontakte mehr erstellen oder importieren, und ein neuer Kunde, der Ihnen schreibt, wird nicht in Messaging Me aufgenommen.',
        'Der Pro-Tarif erlaubt {{limite_pro}}.',
      ].join('\n\n'),
      bouton: 'Tarife ansehen',
    },
    limite_contacts_solo_80: {
      sujet: 'Sie nähern sich Ihrem Kontaktlimit',
      corps: [
        'Guten Tag,',
        'Der Arbeitsbereich {{espace}} hat {{contacts}} der {{limite}} Kontakte erreicht, die der Solo-Tarif erlaubt, darunter auch die, die Ihnen von sich aus geschrieben haben. Darüber hinaus lassen sich keine Kontakte mehr erstellen oder importieren, und ein neuer Kunde, der Ihnen schreibt, wird nicht in Messaging Me aufgenommen.',
        'Der Pro-Tarif erlaubt {{limite_pro}}.',
      ].join('\n\n'),
      bouton: 'Tarife ansehen',
    },
    limite_contacts_100: {
      sujet: 'Limit erreicht: Ihr Free-Arbeitsbereich ist voll',
      corps: [
        'Guten Tag,',
        'Der Arbeitsbereich {{espace}} hat die {{limite}} Kontakte erreicht, die der Free-Tarif erlaubt, darunter auch die, die Ihnen von sich aus geschrieben haben: Das Erstellen oder Importieren eines Kontakts wird abgelehnt, und ein neuer Kunde, der Ihnen schreibt, wird nicht mehr in Messaging Me aufgenommen (seine Nachricht wird dort nicht gespeichert, und Ihre KI-Agenten antworten ihm nicht).',
        'Wechseln Sie zu Pro, um sofort bis zu {{limite_pro}} Kontakte zu verwalten, oder löschen Sie Kontakte, die Sie nicht mehr brauchen, indem Sie Ihre KI darum bitten.',
      ].join('\n\n'),
      bouton: 'Zu Pro wechseln',
    },
    limite_contacts_solo_100: {
      sujet: 'Limit erreicht: Ihr Solo-Arbeitsbereich ist voll',
      corps: [
        'Guten Tag,',
        'Der Arbeitsbereich {{espace}} hat die {{limite}} Kontakte erreicht, die der Solo-Tarif erlaubt, darunter auch die, die Ihnen von sich aus geschrieben haben: Das Erstellen oder Importieren eines Kontakts wird abgelehnt, und ein neuer Kunde, der Ihnen schreibt, wird nicht mehr in Messaging Me aufgenommen (seine Nachricht wird dort nicht gespeichert, und Ihre KI-Agenten antworten ihm nicht).',
        'Wechseln Sie zu Pro, um sofort bis zu {{limite_pro}} Kontakte zu verwalten, oder löschen Sie Kontakte, die Sie nicht mehr brauchen, indem Sie Ihre KI darum bitten.',
      ].join('\n\n'),
      bouton: 'Zu Pro wechseln',
    },
    limite_contacts_depassee: {
      sujet: 'Ihr Free-Arbeitsbereich hat zu viele Kontakte',
      corps: [
        'Guten Tag,',
        'Der Arbeitsbereich {{espace}} hat {{contacts}} Kontakte, bei {{limite}} im Free-Tarif (darunter auch die, die Ihnen von sich aus geschrieben haben). Löschen Sie mindestens {{a_supprimer}} davon, um wieder auf das Limit zu kommen, und noch einige mehr, um Platz zu schaffen, indem Sie Ihre KI darum bitten: Solange der Arbeitsbereich über seinem Limit liegt, sind diese Löschungen nicht pro Tag begrenzt.',
        'Solange der Arbeitsbereich voll ist, kann kein Kontakt erstellt oder importiert werden, und ein neuer Kunde, der Ihnen schreibt, wird nicht in Messaging Me aufgenommen (seine Nachricht wird dort nicht gespeichert, und Ihre KI-Agenten antworten ihm nicht). Ihre bestehenden Kontakte schreiben Ihnen und erhalten Ihre Nachrichten wie bisher.',
        'Wechseln Sie zu Pro, um sofort bis zu {{limite_pro}} Kontakte zu verwalten.',
      ].join('\n\n'),
      bouton: 'Meinen Tarif ansehen',
    },
    limite_contacts_solo_depassee: {
      sujet: 'Ihr Solo-Arbeitsbereich hat zu viele Kontakte',
      corps: [
        'Guten Tag,',
        'Der Arbeitsbereich {{espace}} hat {{contacts}} Kontakte, bei {{limite}} im Solo-Tarif (darunter auch die, die Ihnen von sich aus geschrieben haben). Löschen Sie mindestens {{a_supprimer}} davon, um wieder auf das Limit zu kommen, und noch einige mehr, um Platz zu schaffen, indem Sie Ihre KI darum bitten: Solange der Arbeitsbereich über seinem Limit liegt, sind diese Löschungen nicht pro Tag begrenzt.',
        'Solange der Arbeitsbereich voll ist, kann kein Kontakt erstellt oder importiert werden, und ein neuer Kunde, der Ihnen schreibt, wird nicht in Messaging Me aufgenommen (seine Nachricht wird dort nicht gespeichert, und Ihre KI-Agenten antworten ihm nicht). Ihre bestehenden Kontakte schreiben Ihnen und erhalten Ihre Nachrichten wie bisher.',
        'Wechseln Sie zu Pro, um sofort bis zu {{limite_pro}} Kontakte zu verwalten.',
      ].join('\n\n'),
      bouton: 'Meinen Tarif ansehen',
    },
    limite_contacts_pro_80: {
      sujet: 'Sie nähern sich Ihrem Kontaktlimit',
      corps: [
        'Guten Tag,',
        'Der Arbeitsbereich {{espace}} hat {{contacts}} der {{limite}} Kontakte erreicht, die der Pro-Tarif erlaubt, darunter auch die, die Ihnen von sich aus geschrieben haben. Darüber hinaus lassen sich keine Kontakte mehr erstellen oder importieren, und ein neuer Kunde, der Ihnen schreibt, wird nicht in Messaging Me aufgenommen.',
        'Fügen Sie {{contacts_pack}} Kontakte für {{prix_pack_mois}} zzgl. MwSt. pro Monat hinzu ({{prix_pack_an}} zzgl. MwSt. pro Jahr bei jährlichem Pro), mit einem Klick auf der Seite „Tarif“. Mit dem Business-Tarif ist noch mehr möglich: Fragen Sie ihn auf derselben Seite an.',
      ].join('\n\n'),
      bouton: 'Kontakte hinzufügen',
    },
    limite_contacts_pro_100: {
      sujet: 'Limit erreicht: Ihr Pro-Arbeitsbereich ist voll',
      corps: [
        'Guten Tag,',
        'Der Arbeitsbereich {{espace}} hat die {{limite}} Kontakte erreicht, die der Pro-Tarif erlaubt, darunter auch die, die Ihnen von sich aus geschrieben haben: Das Erstellen oder Importieren eines Kontakts wird abgelehnt, und ein neuer Kunde, der Ihnen schreibt, wird nicht mehr in Messaging Me aufgenommen (seine Nachricht wird dort nicht gespeichert, und Ihre KI-Agenten antworten ihm nicht).',
        'Fügen Sie {{contacts_pack}} Kontakte für {{prix_pack_mois}} zzgl. MwSt. pro Monat hinzu ({{prix_pack_an}} zzgl. MwSt. pro Jahr bei jährlichem Pro), mit einem Klick auf der Seite „Tarif“: Das Limit steigt, sobald die Zahlung angenommen ist. Mit dem Business-Tarif ist noch mehr möglich. Alternativ löschen Sie Kontakte, die Sie nicht mehr brauchen.',
      ].join('\n\n'),
      bouton: 'Kontakte hinzufügen',
    },
    limite_contacts_business_80: {
      sujet: 'Sie nähern sich Ihrem Kontaktlimit',
      corps: [
        'Guten Tag,',
        'Der Arbeitsbereich {{espace}} hat {{contacts}} der {{limite}} Kontakte erreicht, die der Business-Tarif erlaubt, darunter auch die, die Ihnen von sich aus geschrieben haben. Darüber hinaus lassen sich keine Kontakte mehr erstellen oder importieren, und ein neuer Kunde, der Ihnen schreibt, wird nicht in Messaging Me aufgenommen.',
        'Der Enterprise-Tarif legt die Anzahl der Kontakte nach Ihrem Bedarf fest: Fragen Sie ihn auf der Seite „Tarif“ an.',
      ].join('\n\n'),
      bouton: 'Tarife ansehen',
    },
    limite_contacts_business_100: {
      sujet: 'Limit erreicht: Ihr Business-Arbeitsbereich ist voll',
      corps: [
        'Guten Tag,',
        'Der Arbeitsbereich {{espace}} hat die {{limite}} Kontakte erreicht, die der Business-Tarif erlaubt, darunter auch die, die Ihnen von sich aus geschrieben haben: Das Erstellen oder Importieren eines Kontakts wird abgelehnt, und ein neuer Kunde, der Ihnen schreibt, wird nicht mehr in Messaging Me aufgenommen (seine Nachricht wird dort nicht gespeichert, und Ihre KI-Agenten antworten ihm nicht).',
        'Der Enterprise-Tarif legt die Anzahl der Kontakte nach Ihrem Bedarf fest: Fragen Sie ihn auf der Seite „Tarif“ an, oder löschen Sie Kontakte, die Sie nicht mehr brauchen.',
      ].join('\n\n'),
      bouton: 'Tarife ansehen',
    },
    limite_contacts_business_pack_80: {
      sujet: 'Sie nähern sich Ihrem Kontaktlimit',
      corps: [
        'Guten Tag,',
        'Der Arbeitsbereich {{espace}} hat {{contacts}} der {{limite}} Kontakte erreicht, die der Business-Tarif erlaubt, darunter auch die, die Ihnen von sich aus geschrieben haben. Darüber hinaus lassen sich keine Kontakte mehr erstellen oder importieren, und ein neuer Kunde, der Ihnen schreibt, wird nicht in Messaging Me aufgenommen.',
        'Fügen Sie {{contacts_pack}} Kontakte für {{prix_pack_mois}} zzgl. MwSt. pro Monat hinzu, mit einem Klick auf der Seite „Tarif“.',
      ].join('\n\n'),
      bouton: 'Kontakte hinzufügen',
    },
    limite_contacts_business_pack_100: {
      sujet: 'Limit erreicht: Ihr Business-Arbeitsbereich ist voll',
      corps: [
        'Guten Tag,',
        'Der Arbeitsbereich {{espace}} hat die {{limite}} Kontakte erreicht, die der Business-Tarif erlaubt, darunter auch die, die Ihnen von sich aus geschrieben haben: Das Erstellen oder Importieren eines Kontakts wird abgelehnt, und ein neuer Kunde, der Ihnen schreibt, wird nicht mehr in Messaging Me aufgenommen (seine Nachricht wird dort nicht gespeichert, und Ihre KI-Agenten antworten ihm nicht).',
        'Fügen Sie {{contacts_pack}} Kontakte für {{prix_pack_mois}} zzgl. MwSt. pro Monat hinzu, mit einem Klick auf der Seite „Tarif“: Das Limit steigt, sobald die Zahlung angenommen ist. Oder löschen Sie Kontakte, die Sie nicht mehr brauchen.',
      ].join('\n\n'),
      bouton: 'Kontakte hinzufügen',
    },
    espace_plein_entrant: {
      sujet: 'Arbeitsbereich voll: Ein neuer Kunde wurde nicht aufgenommen',
      corps: [
        'Guten Tag,',
        'Ein neuer Kunde hat Ihnen auf WhatsApp geschrieben, aber der Arbeitsbereich {{espace}} hat bereits die {{limite}} Kontakte, die sein Tarif erlaubt: Seine Nachricht ist nicht in Messaging Me angekommen. Es gibt für ihn weder Kontaktdaten noch eine Unterhaltung, und Ihre KI-Agenten haben ihm nicht geantwortet.',
        'Wechseln Sie zum nächsthöheren Tarif, um alle Ihre Kunden zu empfangen, oder löschen Sie Kontakte, die Sie nicht mehr brauchen, indem Sie Ihre KI darum bitten.',
        'Diese Benachrichtigung wird höchstens einmal pro Tag versendet.',
      ].join('\n\n'),
      bouton: 'Tarife ansehen',
    },
    espace_plein_entrant_business: {
      sujet: 'Arbeitsbereich voll: Ein neuer Kunde wurde nicht aufgenommen',
      corps: [
        'Guten Tag,',
        'Ein neuer Kunde hat Ihnen auf WhatsApp geschrieben, aber der Arbeitsbereich {{espace}} hat bereits die {{limite}} Kontakte, die Ihr Business-Tarif erlaubt: Seine Nachricht ist nicht in Messaging Me angekommen. Es gibt für ihn weder Kontaktdaten noch eine Unterhaltung, und Ihre KI-Agenten haben ihm nicht geantwortet.',
        'Fügen Sie {{contacts_pack}} Kontakte für {{prix_pack_mois}} zzgl. MwSt. pro Monat hinzu, mit einem Klick auf der Seite „Tarif“, oder löschen Sie Kontakte, die Sie nicht mehr brauchen, indem Sie Ihre KI darum bitten.',
        'Diese Benachrichtigung wird höchstens einmal pro Tag versendet.',
      ].join('\n\n'),
      bouton: 'Kontakte hinzufügen',
    },
    limite_contacts_entreprise_80: {
      sujet: 'Sie nähern sich dem Kontaktlimit Ihres Vertrags',
      corps: [
        'Guten Tag,',
        'Der Arbeitsbereich {{espace}} hat {{contacts}} der {{limite}} Kontakte erreicht, die Ihr Enterprise-Vertrag vorsieht, darunter auch die, die Ihnen von sich aus geschrieben haben.',
        'Um dieses Limit zu erhöhen, kontaktieren Sie uns über den Support in der Konsole: Wir passen es an Ihren Bedarf an.',
      ].join('\n\n'),
      bouton: 'An den Support schreiben',
    },
    limite_contacts_entreprise_100: {
      sujet: 'Limit erreicht: Ihr Enterprise-Arbeitsbereich ist voll',
      corps: [
        'Guten Tag,',
        'Der Arbeitsbereich {{espace}} hat die {{limite}} Kontakte erreicht, die Ihr Enterprise-Vertrag vorsieht, darunter auch die, die Ihnen von sich aus geschrieben haben: Das Erstellen oder Importieren eines Kontakts wird abgelehnt, und ein neuer Kunde, der Ihnen schreibt, wird nicht mehr in Messaging Me aufgenommen (seine Nachricht wird dort nicht gespeichert, und Ihre KI-Agenten antworten ihm nicht).',
        'Kontaktieren Sie uns über den Support in der Konsole: Wir erhöhen Ihr Limit.',
      ].join('\n\n'),
      bouton: 'An den Support schreiben',
    },
    limite_contacts_entreprise_remplacement: {
      sujet: 'Limit erreicht: Ihre ältesten Kontakte machen ab jetzt Platz',
      corps: [
        'Guten Tag,',
        'Der Arbeitsbereich {{espace}} hat die {{limite}} Kontakte erreicht, die Ihr Enterprise-Vertrag vorsieht, darunter auch die, die Ihnen von sich aus geschrieben haben. Die Option „Wenn der Arbeitsbereich voll ist, macht der älteste Kontakt Platz“ ist eingeschaltet: Ab jetzt löscht jeder neue Kontakt den ältesten, samt Unterhaltung, Nachrichten und Analyse. Das kann nicht rückgängig gemacht werden.',
        'Um alle Ihre Kontakte zu behalten, kontaktieren Sie uns über den Support in der Konsole: Wir erhöhen Ihr Limit.',
      ].join('\n\n'),
      bouton: 'An den Support schreiben',
    },
    espace_plein_entrant_entreprise: {
      sujet: 'Arbeitsbereich voll: Ein neuer Kunde wurde nicht aufgenommen',
      corps: [
        'Guten Tag,',
        'Ein neuer Kunde hat Ihnen auf WhatsApp geschrieben, aber der Arbeitsbereich {{espace}} hat bereits die {{limite}} Kontakte, die Ihr Enterprise-Vertrag vorsieht: Seine Nachricht ist nicht in Messaging Me angekommen. Es gibt für ihn weder Kontaktdaten noch eine Unterhaltung, und Ihre KI-Agenten haben ihm nicht geantwortet.',
        'Kontaktieren Sie uns über den Support in der Konsole: Wir erhöhen Ihr Limit.',
        'Diese Benachrichtigung wird höchstens einmal pro Tag versendet.',
      ].join('\n\n'),
      bouton: 'An den Support schreiben',
    },
    transfert_equipe: {
      sujet: 'Eine Unterhaltung wartet auf Ihr Team: {{contact}}',
      corps: [
        'Guten Tag,',
        'Die Unterhaltung mit {{contact}} wurde soeben an das Team des Arbeitsbereichs {{espace}} übergeben: Der Kontakt wartet auf eine Antwort.',
        'Sie können bis zum {{fin_fenetre}} frei antworten; danach ist eine genehmigte Vorlage nötig (für eine Nummer, die über die WhatsApp Business-App verknüpft ist, gilt diese Einschränkung nicht).',
      ].join('\n\n'),
      bouton: 'Unterhaltung öffnen',
    },
    transfert_equipe_free: {
      sujet: 'Eine Unterhaltung wartet auf Ihre Antwort: {{contact}}',
      corps: [
        'Guten Tag,',
        'Die Unterhaltung mit {{contact}} wurde soeben an das Team des Arbeitsbereichs {{espace}} übergeben: Der Kontakt wartet auf eine Antwort.',
        'Antworten Sie über Ihre KI, indem Sie nach den Unterhaltungen fragen, die auf eine Antwort warten, oder über Ihre eigene Anwendung. Auf beiden Wegen können Sie bis zum {{fin_fenetre}} frei antworten; danach ist eine genehmigte Vorlage nötig (für eine Nummer, die über die WhatsApp Business-App verknüpft ist, gilt diese Einschränkung nicht).',
        'Die Inbox der Konsole, um im Team zu antworten, ist Teil des Pro-Tarifs.',
      ].join('\n\n'),
      bouton: 'Pro-Tarif ansehen',
    },
    transfert_equipe_site: {
      sujet: 'Ein Besucher Ihrer Website wartet auf Ihr Team: {{contact}}',
      corps: [
        'Guten Tag,',
        'Ein Besucher Ihrer Website ({{contact}}) wartet auf eine Antwort: Seine Unterhaltung wurde soeben an das Team des Arbeitsbereichs {{espace}} übergeben.',
        'Sie können ihm jederzeit antworten, über Ihre KI oder über Ihre eigene Anwendung: Im Live Chat gilt die 24-Stunden-Grenze nicht. Er liest Ihre Antwort dort, wenn er noch auf Ihrer Website ist, sonst bei seinem nächsten Besuch.',
      ].join('\n\n'),
      bouton: 'Unterhaltung öffnen',
    },
    bienvenue: {
      sujet: 'Willkommen bei Messaging Me',
      corps: [
        'Guten Tag,',
        'Ihr Arbeitsbereich {{espace}} ist bereit. Mit drei Schritten nehmen Sie ihn in Betrieb: Verbinden Sie Ihre WhatsApp-Nummer, erstellen Sie aus Ihrer Website einen KI-Agenten, der Ihren Kunden antwortet, und setzen Sie die WhatsApp-Blase auf Ihre Website.',
        'Alles lässt sich in der Konsole erledigen oder indem Sie Ihre KI darum bitten: Ihre KI kennt jeden Schritt und macht dort weiter, wo Sie aufgehört haben.',
      ].join('\n\n'),
      bouton: 'Konsole öffnen',
    },
    relance_numero: {
      sujet: 'Ihre WhatsApp-Nummer ist noch nicht verbunden',
      corps: [
        'Guten Tag,',
        'Der Arbeitsbereich {{espace}} hat noch keine WhatsApp-Nummer. Das ist der erste Schritt: Ohne Nummer können Ihre Kunden Ihnen nicht schreiben.',
        'Verbinden Sie auf der Seite „WhatsApp verbinden“ der Konsole Ihre eigene Nummer, oder nehmen Sie dort in wenigen Minuten eine bereitgestellte Nummer, oder bitten Sie Ihre KI darum. Die Anleitung führt Sie mit wenigen Fragen zum richtigen Weg.',
      ].join('\n\n'),
      bouton: 'Meinen Weg finden',
    },
    relance_repondeur: {
      sujet: 'Ihre Nummer ist verbunden: Wer antwortet Ihren Kunden?',
      corps: [
        'Guten Tag,',
        'Die WhatsApp-Nummer des Arbeitsbereichs {{espace}} ist verbunden, aber es ist keine automatische Antwort eingerichtet: Jede Nachricht wartet darauf, dass jemand aus Ihrem Team antwortet.',
        'Erstellen Sie in wenigen Minuten einen KI-Agenten aus Ihrer Website, oder bitten Sie Ihre KI darum: Ihre Kunden erhalten dann zu jeder Uhrzeit eine Antwort.',
      ].join('\n\n'),
      bouton: 'KI-Agent erstellen',
    },
    relance_silence: {
      sujet: 'Ihre WhatsApp-Nummer hat noch keine Nachricht erhalten',
      corps: [
        'Guten Tag,',
        'Die WhatsApp-Nummer des Arbeitsbereichs {{espace}} ist seit einer Woche in Betrieb, hat aber noch keine Nachricht erhalten oder gesendet.',
        'Damit Ihre Kunden Ihnen schreiben, setzen Sie die WhatsApp-Blase auf Ihre Website, oder geben Sie Ihre Nummer weiter. Ihre KI kann die Blase erstellen und Ihnen den Code zum Einfügen geben.',
      ].join('\n\n'),
      bouton: 'WhatsApp-Blase hinzufügen',
    },
    recap_semaine: {
      sujet: 'Ihre Woche auf WhatsApp: {{messages_recus}} Nachrichten erhalten',
      corps: [
        'Guten Tag,',
        'Die Woche vom {{semaine_du}} im Arbeitsbereich {{espace}}:\nNachrichten: {{messages_recus}} erhalten, {{messages_envoyes}} gesendet. Unterhaltungen: {{conversations}}, davon {{demandes}} an Ihr Team übergeben.\nVerbleibendes KI-Guthaben: {{credit}}.',
        'Der Pro-Tarif bietet zusätzlich ausführliche Statistiken, die Inbox für das Team und Szenarien, ohne Limit für Vorlagen.',
      ].join('\n\n'),
      bouton: 'Tarife ansehen',
    },
    shopify_limite_contacts: {
      sujet: 'Shopify-Shop: Einige Kunden erhalten keine Nachrichten mehr',
      corps: [
        'Guten Tag,',
        'Der Arbeitsbereich {{espace}} hat das Kontaktlimit seines Tarifs erreicht: Die Bestellnachrichten des Shops {{boutique}} gehen nicht mehr an neue Kunden hinaus. Kunden, die bereits in Ihren Kontakten sind, erhalten sie weiterhin.',
        'Wechseln Sie zu einem höheren Tarif, damit wieder jeder Kunde seine Bestätigung erhält.',
      ].join('\n\n'),
      bouton: 'Tarife ansehen',
    },
    woocommerce_limite_contacts: {
      sujet: 'WooCommerce-Shop: Einige Kunden erhalten keine Nachrichten mehr',
      corps: [
        'Guten Tag,',
        'Der Arbeitsbereich {{espace}} hat das Kontaktlimit seines Tarifs erreicht: Die Bestellnachrichten des Shops {{boutique}} gehen nicht mehr an neue Kunden hinaus. Kunden, die bereits in Ihren Kontakten sind, erhalten sie weiterhin.',
        'Wechseln Sie zu einem höheren Tarif, damit wieder jeder Kunde seine Bestätigung erhält.',
      ].join('\n\n'),
      bouton: 'Tarife ansehen',
    },
    woocommerce_cles_refusees: {
      sujet: 'Ihr WooCommerce-Shop ist getrennt',
      corps: [
        'Guten Tag,',
        'Der Shop {{boutique}} lehnt die Schlüssel des Arbeitsbereichs {{espace}} jetzt ab: Sie wurden in WooCommerce gelöscht oder widerrufen. Der Shop ist getrennt, und seine Bestellnachrichten gehen nicht mehr hinaus.',
        'Damit sie wieder hinausgehen, verbinden Sie den Shop neu unter Tools > Integrationen > WooCommerce.',
      ].join('\n\n'),
      bouton: 'Shop neu verbinden',
    },
    shopify_demande_donnees: {
      sujet: 'Ein Kunde Ihres Shopify-Shops fragt nach seinen Daten',
      corps: [
        'Guten Tag,',
        'Shopify leitet uns die Anfrage eines Kunden des Shops {{boutique}} weiter, der wissen möchte, welche Daten Sie über ihn gespeichert haben. Die Anfrage finden Sie mit dem Namen des Kunden im Adminbereich Ihres Shops.',
        'Im Arbeitsbereich {{espace}} finden Sie seine Kontaktdaten anhand seiner Telefonnummer in den Kontakten der Konsole oder in Ihrer KI mit dem Tool get_contact. Es liegt an Ihnen, ihm zu antworten.',
      ].join('\n\n'),
      bouton: null,
    },
    scenario_programme_en_ligne: {
      sujet: 'Ihr Szenario „{{scenario}}“ ist live',
      corps: [
        'Guten Tag,',
        'Meta hat die Vorlage genehmigt, die Sie im Szenario „{{scenario}}“ geschrieben haben: Die von Ihnen veröffentlichte Version ist live, und Ihre Kontakte erhalten sie ab sofort.',
      ].join('\n\n'),
      bouton: 'Szenario öffnen',
    },
    scenario_programme_refuse: {
      sujet: '„{{scenario}}“ wurde nicht live geschaltet',
      corps: [
        'Guten Tag,',
        'Die von Ihnen veröffentlichte Version des Szenarios „{{scenario}}“ ist nicht live gegangen: {{raison}}. Für Ihre Kontakte hat sich nichts geändert: Die vorherige Version läuft weiter.',
        'Korrigieren Sie den Block im Builder und veröffentlichen Sie dann erneut.',
      ].join('\n\n'),
      bouton: 'Szenario korrigieren',
    },
    application_numero_coupe: {
      sujet: 'WhatsApp hat Ihre Nummer gesperrt',
      corps: [
        'Guten Tag,',
        'WhatsApp hat die Nummer {{numero}} gesperrt, die über die WhatsApp Business-App mit dem Arbeitsbereich {{espace}} verknüpft ist: Über Messaging Me geht keine Nachricht mehr hinaus und kommt keine mehr an.',
        'Eine von WhatsApp gesperrte Nummer kann nicht mehr verknüpft werden. Fragen Sie Ihre KI, wie es weitergeht: mit einer anderen Nummer oder mit der offiziellen WhatsApp API und einem Meta-Business-Konto.',
      ].join('\n\n'),
      bouton: null,
    },
    application_premiers_geles: {
      sujet: 'WhatsApp hat eine Nachricht Ihrer Nummer abgelehnt',
      corps: [
        'Guten Tag,',
        'WhatsApp hat eine Erstnachricht der Nummer {{numero}} abgelehnt, die über die WhatsApp Business-App mit dem Arbeitsbereich {{espace}} verknüpft ist. Die Erstnachrichten dieser Nummer (Shopify, Ihre KI, die API) sind für 72 Stunden ausgesetzt.',
        'Antworten an Kunden, die Ihnen schreiben, gehen weiterhin hinaus.',
      ].join('\n\n'),
      bouton: null,
    },
    application_appareil_retire: {
      sujet: 'Ihre WhatsApp-Nummer ist nicht mehr verknüpft',
      corps: [
        'Guten Tag,',
        'Die Nummer {{numero}} ist nicht mehr mit dem Arbeitsbereich {{espace}} verknüpft: Das Gerät „Messaging Me“ wurde auf dem Telefon entfernt (WhatsApp Business, Verknüpfte Geräte). Über Messaging Me geht keine Nachricht mehr hinaus und kommt keine mehr an.',
        'Um sie wieder zu verknüpfen, bitten Sie Ihre KI um einen neuen Verbindungslink: Sie müssen nur den QR-Code scannen.',
      ].join('\n\n'),
      bouton: null,
    },
    application_en_sommeil: {
      sujet: 'Ihre WhatsApp-Nummer ist im Ruhezustand',
      corps: [
        'Guten Tag,',
        'Die Nummer {{numero}}, die über die WhatsApp Business-App mit dem Arbeitsbereich {{espace}} verknüpft ist, hat seit {{jours}} Tagen keine Nachricht erhalten oder gesendet: Die Verbindung wurde in den Ruhezustand versetzt. Solange sie ruht, kommen die Nachrichten, die sie erhält, nicht bei Messaging Me an.',
        'Um sie zu reaktivieren, bitten Sie Ihre KI um einen neuen Verbindungslink.',
      ].join('\n\n'),
      bouton: null,
    },
    suivi_correction_prete: {
      sujet: 'Eine Korrektur wartet im Arbeitsbereich {{espace}} auf Ihren Klick',
      corps: [
        'Guten Tag,',
        'Nach einer Live-Schaltung im Arbeitsbereich {{espace}} hat unsere Nachkontrolle festgestellt, was nicht wie vorgesehen funktioniert:',
        '{{defauts}}',
        'Der KI-Assistent der Konsole hat eine Korrektur vorbereitet. Es ändert sich nichts, solange Sie nicht geklickt haben: Öffnen Sie „Korrektur ansehen“, lesen Sie, was sie bewirkt, und klicken Sie dann auf den Button auf der Seite.',
        'Dieser Button ist bis zum {{expire_le}} gültig. Danach bitten Sie den KI-Assistenten der Konsole erneut um die Korrektur.',
      ].join('\n\n'),
      bouton: 'Korrektur ansehen',
    },
    suivi_sans_credit: {
      sujet: 'Korrektur konnte nicht vorbereitet werden: KI-Guthaben aufgebraucht',
      corps: [
        'Guten Tag,',
        'Nach einer Live-Schaltung im Arbeitsbereich {{espace}} hat unsere Nachkontrolle festgestellt, was nicht wie vorgesehen funktioniert:',
        '{{defauts}}',
        'Der KI-Assistent der Konsole konnte die Korrektur nicht vorbereiten: Das KI-Guthaben des Arbeitsbereichs ist aufgebraucht. Laden Sie es über „KI-Guthaben aufladen“ auf und bitten Sie dann den KI-Assistenten der Konsole um die Korrektur („Hilfe“, dann „Begleitung starten“, oben rechts auf jedem Bildschirm).',
      ].join('\n\n'),
      bouton: 'KI-Guthaben aufladen',
    },
    suivi_sans_correction: {
      sujet: 'Offene Korrektur im Arbeitsbereich {{espace}}',
      corps: [
        'Guten Tag,',
        'Nach einer Live-Schaltung im Arbeitsbereich {{espace}} hat unsere Nachkontrolle festgestellt, was nicht wie vorgesehen funktioniert:',
        '{{defauts}}',
        'Der KI-Assistent der Konsole konnte die Korrektur nicht allein vorbereiten. Nehmen Sie sie in der Konsole gemeinsam mit ihm wieder auf („Hilfe“, dann „Begleitung starten“, oben rechts auf jedem Bildschirm), oder bitten Sie Ihre KI darum.',
      ].join('\n\n'),
      bouton: 'Konsole öffnen',
    },
    suivi_sans_correction_claude: {
      sujet: 'Im Arbeitsbereich {{espace}}: Bitten Sie Ihre KI um eine Korrektur',
      corps: [
        'Guten Tag,',
        'Nach einer Live-Schaltung im Arbeitsbereich {{espace}} hat unsere Nachkontrolle festgestellt, was nicht wie vorgesehen funktioniert:',
        '{{defauts}}',
        'Bitten Sie Ihre KI um die Korrektur: Ihre KI bereitet sie mit Ihnen vor, und Sie schalten sie mit einem Klick live.',
      ].join('\n\n'),
      bouton: null,
    },
  },
  aide: {
    depannage: { libelle: 'Kommen Sie nicht weiter? Die Fehlerbehebung, Schritt für Schritt', page: 'https://app.messagingme.fr/de/hilfe/probleme-beim-verbinden-der-nummer/' },
    guide: { libelle: 'Meine Nummer verbinden: die Anleitung mit wenigen Fragen', page: 'https://app.messagingme.fr/de/hilfe/leitfaden-whatsapp-nummer/' },
    application: { libelle: 'Meine WhatsApp Business-App behalten, Schritt für Schritt', page: 'https://app.messagingme.fr/de/hilfe/whatsapp-business-app-behalten/' },
    agent: { libelle: 'KI-Agent erstellen, Schritt für Schritt', page: 'https://app.messagingme.fr/de/hilfe/ki-agenten-erstellen/' },
    bulle: { libelle: 'Eine WhatsApp-Blase auf meine Website setzen, Schritt für Schritt', page: 'https://app.messagingme.fr/de/hilfe/whatsapp-button-auf-meiner-website/' },
    inbox: { libelle: 'Einem Kunden in der Inbox antworten, Schritt für Schritt', page: 'https://app.messagingme.fr/de/hilfe/in-der-inbox-antworten/' },
    chezMeta: { libelle: 'Was Sie bei Meta brauchen, Schritt für Schritt', page: 'https://app.messagingme.fr/de/hilfe/was-sie-bei-meta-brauchen/' },
    payerMeta: { libelle: 'Meta bezahlen: Ihre Karte oder die Kreditlinie', page: 'https://app.messagingme.fr/de/hilfe/meta-bezahlen-karte-hinterlegen/' },
    offre: { libelle: 'Meinen Tarif wählen: was jeder Tarif umfasst', page: 'https://app.messagingme.fr/de/hilfe/meinen-tarif-waehlen/' },
    shopify: { libelle: 'Meinen Shopify-Shop verbinden, Schritt für Schritt', page: 'https://app.messagingme.fr/de/hilfe/shopify-shop-verbinden/' },
    blocTemplate: { libelle: 'Der Block „Vorlage senden“, Schritt für Schritt', page: 'https://app.messagingme.fr/de/hilfe/block-vorlage-senden/' },
  },
};
