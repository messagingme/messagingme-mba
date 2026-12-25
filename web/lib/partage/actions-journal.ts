/**
 * Vocabulaire commun à l'écriture, à l'écran et au CSV. `audit_log.action` est un texte libre en base : dériver
 * `AuditAction` de ces clés empêche qu'une action nouvelle s'écrive sans libellés français et anglais.
 * Le détail n'y est jamais défini : le store filtre les données personnelles au point d'écriture, et chaque geste
 * décide quelles données non personnelles permettent d'expliquer son effet.
 */
const CATALOGUE_ACTIONS_AUDIT = {
  'contact.created': ['Contact ajouté', 'Contact added'],
  'contact.imported': ['Import de contacts', 'Contact import'],
  'contact.purged': ['Contact supprimé', 'Contact deleted'],
  // L'option « le plus ancien laisse sa place » (lot 2 du 2026-11-24) : les plus anciens purgés pour faire de la place, le
  // détail porte leur nombre, leurs identifiants internes et le chemin qui créait, jamais un numéro ni un nom.
  'contacts.remplaces': ['Contacts les plus anciens remplacés', 'Oldest contacts replaced'],
  'settings.contacts_remplacer_anciens': ['Remplacement des contacts les plus anciens réglé', 'Oldest contacts replacement set'],
  // La règle « effacer les contacts sans message depuis X jours » (2026-12-07) : chaque lot du balayage horaire porte le
  // nombre, les identifiants internes et X, jamais un numéro ni un nom ; le réglage porte X et sa valeur d'avant.
  'contacts.inactifs_effaces': ['Contacts sans message effacés', 'Contacts without messages deleted'],
  'settings.contacts_inactifs': ['Effacement des contacts sans message réglé', 'Deletion of contacts without messages set'],
  // L'appel de connecteur prévenu à chaque désabonnement (B10, livraison 1c), choisi au clic d'un admin : le détail porte
  // l'appel choisi et celui qu'il remplace, des identifiants, jamais une donnée de contact.
  'settings.poussee_optout': ['Appel prévenu des désabonnements choisi', 'Unsubscription push call chosen'],
  'settings.budget_messages': ['Budget mensuel des messages WhatsApp réglé', 'Monthly WhatsApp message budget set'],
  'contact.optin': ['Passage en opt-in', 'Marked as opted in'],
  'contact.optout': ['Passage en opt-out', 'Marked as opted out'],
  'workflow.published': ['Scénario mis en ligne', 'Scenario published'],
  // Menu « Scénario », lot 3 : un template écrit depuis un bloc (le détail porte l'état rendu par Meta), et la mise en
  // ligne programmée pendant sa validation (le détail porte le nombre de templates attendus).
  'workflow.modele_soumis': ['Template écrit depuis un bloc', 'Template written from a block'],
  'workflow.publication_programmee': ['Mise en ligne programmée', 'Publication scheduled'],
  'workflow.programmation_annulee': ['Mise en ligne programmée annulée', 'Scheduled publication cancelled'],
  // Un scénario supprimé par l'API ou le MCP (spec 2026-11-02-scenarios-api) : le détail ne porte que l'origine.
  'workflow.deleted': ['Scénario supprimé', 'Scenario deleted'],
  // Un scénario renommé par Claude (`rename_scenario`, lot « parité du lot 1 », point 4) : le détail porte l'origine, l'ancien
  // et le nouveau nom (une application qui l'envoyait par son nom ne le trouve plus).
  'workflow.renomme': ['Scénario renommé', 'Scenario renamed'],
  // Effacement irréversible : la trace ne porte que l'identifiant interne et le nombre de messages effacés.
  'conversation.effacee': ['Conversation effacée', 'Conversation erased'],
  // Le branchement d'un outil qui reçoit les signaux (lot 6 de l'API publique). Ni le libellé, ni la cible
  // (`integration` / `signaux`), ni le détail ne nomment l'outil : ce journal est un écran de la marque, et la
  // spec (§ 10) réserve ce nom à l'écran de réglage (`src/http/integration-batch.ts`).
  'integration.branchee': ['Outil branché sur les signaux', 'Tool connected to signals'],
  'integration.modifiee': ['Réglage d’un outil modifié', 'Tool settings changed'],
  'integration.debranchee': ['Outil débranché', 'Tool disconnected'],
  // Les webhooks sortants (lot 12) : le détail porte l'adresse et les types, jamais le secret.
  'evenements.adresse_creee': ['Webhook sortant créé', 'Outgoing webhook created'],
  'evenements.adresse_modifiee': ['Webhook sortant modifié', 'Outgoing webhook changed'],
  'evenements.adresse_supprimee': ['Webhook sortant supprimé', 'Outgoing webhook deleted'],
  'evenements.secret_tourne': ['Secret d’un webhook sortant renouvelé', 'Outgoing webhook secret rotated'],
  'evenements.envoi_rejoue': ['Envoi d’un webhook sortant rejoué', 'Outgoing webhook delivery replayed'],
  'evenements.echecs_rejoues': ['Échecs d’un webhook sortant rejoués', 'Outgoing webhook failures replayed'],
  // L'app Salesforce (plan du 2026-09-26) : ces libellés NOMMENT l'outil, décision de Julien du 2026-09-26.
  'salesforce.allumee': ['Salesforce allumé pour l’espace', 'Salesforce turned on for the workspace'],
  'salesforce.eteinte': ['Salesforce éteint pour l’espace', 'Salesforce turned off for the workspace'],
  'salesforce.connectee': ['Org Salesforce reliée', 'Salesforce org connected'],
  'salesforce.modifiee': ['Réglages Salesforce modifiés', 'Salesforce settings changed'],
  'salesforce.deconnectee': ['Org Salesforce déconnectée', 'Salesforce org disconnected'],
  'shopify.coupee': ['Boutique Shopify coupée', 'Shopify store cut'],
  // Le branchement et les messages depuis la console (conception 2026-10-22).
  'shopify.branchee': ['Boutique Shopify branchée', 'Shopify store connected'],
  'shopify.message': ['Message Shopify préparé', 'Shopify message prepared'],
  'shopify.reglage': ['Message Shopify réglé', 'Shopify message settings changed'],
  'shopify.import': ['Clients Shopify importés', 'Shopify customers imported'],
  // Le menu « Scénario », lot 5 : la pause de la boutique et l'interrupteur d'une automation (sa ligne).
  'shopify.pause': ['Boutique Shopify mise en pause', 'Shopify store paused'],
  'shopify.reprise': ['Boutique Shopify reprise', 'Shopify store resumed'],
  'shopify.ligne': ['Automation Shopify réglée', 'Shopify automation changed'],
  'shopify.attestation': ['Consentement des clients Shopify attesté ou retiré', 'Shopify customers consent confirmed or withdrawn'],
  // Segments Shopify enrichis, lot 5 : le rattrapage des commandes (le détail : la reprise, sa date de début ; 24 mois en Pro, lot 7a).
  'shopify.rattrapage': ['Rattrapage des commandes Shopify lancé', 'Shopify order history catch-up started'],
  // Segments Shopify enrichis, lot 6b : la synchronisation des étiquettes des clients, allumée ou éteinte, et lancée.
  'shopify.etiquettes': ['Synchronisation des étiquettes Shopify allumée ou éteinte', 'Shopify tags sync turned on or off'],
  'shopify.etiquettes_synchro': ['Synchronisation des étiquettes Shopify lancée', 'Shopify tags sync started'],
  'shopify.segments': ['Segments Shopify suivis modifiés', 'Followed Shopify segments changed'],
  // L'interrupteur du numéro sur l'Accueil (migration 0180). La cible est l'ESPACE, jamais le numéro affiché.
  'numero.delie': ['Numéro WhatsApp délié', 'WhatsApp number unlinked'],
  'numero.relie': ['Numéro WhatsApp relié', 'WhatsApp number relinked'],
  // Déconnexion définitive : identifiants Meta et étapes seulement, jamais le numéro affiché.
  'numero.deconnecte': ['Numéro WhatsApp déconnecté de l’espace', 'WhatsApp number disconnected from the workspace'],
  // Compte & équipe : le détail est VIDE. Un nom d'espace peut porter le nom d'une personne (inscription par
  // Google) ou un numéro, et ce journal n'en garde aucun (`src/audit/store.pg.ts`).
  'espace.renomme': ['Espace renommé', 'Workspace renamed'],
  // Le second facteur des admins, au choix de l'espace (migration 0230). Le détail est vide : l'action dit le sens.
  'espace.second_facteur_exige': ['Double authentification exigée des administrateurs', 'Two-factor authentication required for administrators'],
  'espace.second_facteur_libre': ['Double authentification laissée au choix des administrateurs', 'Two-factor authentication left to administrators'],
  // La double authentification (plan du 2026-09-25). Le détail ne porte ni code ni secret, seulement l'étape
  // d'un refus (`connexion`, `activation`, `codes`, `desactivation`).
  'mfa.active': ['Double authentification activée', 'Two-factor authentication enabled'],
  'mfa.code_secours_utilise': ['Code de secours utilisé', 'Backup code used'],
  'mfa.echec': ['Code de double authentification refusé', 'Two-factor code rejected'],
  'mfa.reinitialise': ['Double authentification réinitialisée', 'Two-factor authentication reset'],
  'mfa.codes_regeneres': ['Codes de secours régénérés', 'Backup codes regenerated'],
  'mfa.desactive': ['Double authentification désactivée', 'Two-factor authentication disabled'],
  // Claude connecté par le consentement (migration 0204), et l'accès révoqué depuis la page des clés d'API. Le
  // détail porte le client et les droits, jamais un jeton ni un code.
  'oauth.autorise': ['Claude autorisé dans l’espace', 'Claude authorized in the workspace'],
  'oauth.revoque': ['Accès de Claude révoqué', 'Claude access revoked'],
  // Les accès et les portes (2026-09-16) : ces actions s'écrivaient sans libellé, et l'écran montrait leur identifiant.
  'utilisateur.invite': ['Collaborateur invité', 'Teammate invited'],
  // Un lien d'invitation neuf copié depuis Compte et équipe (2026-11-19) : la ligne dit qui l'a tiré, jamais le lien.
  'utilisateur.lien_invitation': ['Lien d’invitation copié', 'Invitation link copied'],
  'utilisateur.role_change': ['Rôle d’un collaborateur changé', 'Teammate role changed'],
  'utilisateur.desactive': ['Collaborateur désactivé', 'Teammate deactivated'],
  'utilisateur.retire': ['Collaborateur retiré de l’espace', 'Teammate removed from the workspace'],
  // Les groupes de l'Inbox (2026-12-02, migration 0334) : la cible est le groupe. Le détail ne porte jamais son nom (il
  // peut nommer une personne) : la règle choisie, ou l'identifiant du membre visé et son poids.
  'groupe.cree': ['Groupe créé', 'Group created'],
  'groupe.modifie': ['Groupe renommé, ou sa règle changée', 'Group renamed, or its rule changed'],
  'groupe.supprime': ['Groupe supprimé', 'Group deleted'],
  'groupe.membre_pose': ['Membre mis dans un groupe, ou son poids changé', 'Member put in a group, or their weight changed'],
  'groupe.membre_retire': ['Membre retiré d’un groupe', 'Member removed from a group'],
  // Les six règles d’affectation et de visibilité (lots 3 et 4, Paramètres > Général) : le détail porte leur état avant et après.
  'settings.regles_affectation': ['Règles d’affectation et de visibilité de l’Inbox changées', 'Inbox assignment and visibility rules changed'],
  // Sur un compte existant seulement : une adresse inconnue n'a pas d'espace où écrire la tentative.
  'connexion.echouee': ['Connexion refusée', 'Sign-in failed'],
  // Écrite dans l'espace ouvert, au point unique `marquerConnexion` : le détail dit la méthode (mot de passe, Google,
  // changement d'espace, invitation acceptée), si l'espace a été choisi parmi plusieurs (`choixEspace`) et si le second
  // facteur a été passé. Un jeton de choix signé avant le lot J2 laisse la méthode `choix_espace`.
  'connexion.reussie': ['Connexion', 'Sign-in'],
  // Le mot de passe vaut pour toute l'identité : ces trois lignes s'écrivent dans chacun de ses espaces.
  'mot_de_passe.lien_demande': ['Lien de réinitialisation du mot de passe demandé', 'Password reset link requested'],
  'mot_de_passe.reinitialise': ['Mot de passe réinitialisé par lien', 'Password reset by link'],
  'mot_de_passe.change': ['Mot de passe changé', 'Password changed'],
  'cle_api.creee': ['Clé d’API créée', 'API key created'],
  'cle_api.revoquee': ['Clé d’API révoquée', 'API key revoked'],
  'webhook.cree': ['Webhook entrant créé', 'Incoming webhook created'],
  'webhook.modifie': ['Webhook entrant modifié', 'Incoming webhook changed'],
  'webhook.supprime': ['Webhook entrant supprimé', 'Incoming webhook deleted'],
  'webhook.secret_change': ['Secret d’un webhook entrant changé', 'Incoming webhook secret changed'],
  'connecteur.cree': ['Connecteur créé', 'Connector created'],
  'connecteur.modifie': ['Connecteur modifié', 'Connector changed'],
  'connecteur.supprime': ['Connecteur supprimé', 'Connector deleted'],
  'numero.connecte': ['Numéro WhatsApp connecté', 'WhatsApp number connected'],
  'compte.relie_sans_numero': ['Compte WhatsApp relié sans numéro', 'WhatsApp account linked without a number'],
  'numero.contact_perdu': ['Fenêtre de Meta sans retour', 'Meta window returned nothing'],
  // Le parcours de connexion disséqué (2026-12-15, lot 2) : ce que la page de connexion signale (`POST /embedded-signup/etape`)
  // et l'échec de l'enregistrement après la fenêtre. Le détail porte des identifiants de Meta (écran, code d'erreur, statut).
  'numero.page_ouverte': ['Page de connexion du numéro ouverte', 'Number connection page opened'],
  'numero.fenetre_ouverte': ['Fenêtre de Meta ouverte', 'Meta window opened'],
  'numero.fenetre_annulee': ['Fenêtre de Meta fermée sans aller au bout', 'Meta window closed before the end'],
  'numero.fenetre_erreur': ['Fenêtre de Meta fermée sur une erreur', 'Meta window closed on an error'],
  'numero.fenetre_quittee': ['Page quittée, fenêtre de Meta ouverte', 'Page left, Meta window open'],
  // Écrite par le serveur à la RÉOUVERTURE de la fenêtre (2026-12-21, l'espace azw1y0) : la précédente n'avait rien rendu,
  // ni code, ni annonce, ni page quittée. Le détail porte l'heure de cette ouverture restée sans issue.
  'numero.fenetre_sans_issue': ['Fenêtre de Meta restée sans issue', 'Meta window left without an outcome'],
  // Signalée par la page (2026-12-21, nbgpp1) : la fenêtre n'a pas pu s'ouvrir ; le détail porte la cause (`CAUSES_NON_OUVERTE`).
  'numero.fenetre_non_ouverte': ['Fenêtre de Meta pas ouverte', 'Meta window did not open'],
  'numero.support_ecrit': ['Support écrit pendant la connexion', 'Support contacted during the connection'],
  'numero.connexion_echouee': ['Connexion du numéro refusée après la fenêtre de Meta', 'Number connection refused after Meta’s window'],
  'numero.active': ['Numéro WhatsApp activé', 'WhatsApp number activated'],
  'contact.exporte': ['Historique d’un contact exporté', 'Contact history exported'],
  // L'export CSV d'une sélection du mini-CRM (2026-11-24) : le détail porte le nombre de fiches et les colonnes cochées.
  'contacts.exportes': ['Contacts exportés en CSV', 'Contacts exported to CSV'],
  // Les publicités Click-to-WhatsApp.
  'pubs.connectee': ['Compte publicitaire connecté', 'Ad account connected'],
  'pubs.actifs_choisis': ['Compte et page publicitaires choisis', 'Ad account and page selected'],
  'pubs.deconnectee': ['Compte publicitaire déconnecté', 'Ad account disconnected'],
  // Créer reste en pause chez Meta ; publier engage le budget du client, donc les deux gestes sont tracés séparément.
  'pubs.creee': ['Publicité créée', 'Ad created'],
  'pubs.publiee': ['Publicité publiée', 'Ad published'],
  'pubs.pausee': ['Publicité mise en pause', 'Ad paused'],
  'pubs.reprise': ['Publicité relancée', 'Ad resumed'],
  'pubs.archivee': ['Publicité archivée', 'Ad archived'],
  'pubs.desarchivee': ['Publicité désarchivée', 'Ad unarchived'],
  // Une audience personnalisée créée chez Meta depuis un segment (2026-12-01) : ce geste fait sortir les numéros des
  // contacts de l'espace vers Meta, il est donc tracé comme une écriture, avec le nom et l'identifiant de l'audience.
  'pubs.audience_creee': ['Audience publicitaire créée depuis un segment', 'Ad audience created from a segment'],
  // Écrite depuis l'exploitation (`/ops`) : l'acteur est l'adresse de l'exploitant, le détail ce qui a bougé.
  'api.limites_modifiees': ['Limites de l’API modifiées par l’exploitation', 'API limits changed by operations'],
  // Les réglages sensibles (lot 5) : jamais un mot de passe ni une clé, seulement ce qui a changé.
  'email.boite_ajoutee': ['Boîte d’envoi e-mail ajoutée', 'Email sending account added'],
  'email.boite_modifiee': ['Boîte d’envoi e-mail modifiée', 'Email sending account changed'],
  'email.boite_supprimee': ['Boîte d’envoi e-mail supprimée', 'Email sending account removed'],
  'rcs.canal_active': ['Canal RCS activé', 'RCS channel activated'],
  'rcs.canal_desactive': ['Canal RCS désactivé', 'RCS channel deactivated'],
  'ia.mention_reglee': ['Mention « je suis une IA » réglée', '“I am an AI” disclosure set'],
  'agent.modele_change': ['Modèle d’un agent IA changé', 'AI agent model changed'],
  'agent.mention_modifiee': ['Phrase de mention d’IA d’un agent modifiée', 'AI agent disclosure sentence changed'],
  // Les gestes d'une agence (0367, 0373), écrits à son journal et à celui de son client ; le montant d'un budget d'IA ne va qu'au sien.
  'agence.ouverte': ['Espace agence ouvert', 'Agency workspace opened'],
  // Ce que Stripe dit de son abonnement, écrit par le système dans la requête qui le range (`src/agences/abonnement.pg.ts`) :
  // ce qui se vend, des centimes et des dates, jamais une carte.
  'agence.carte_enregistree': ['Carte de l’agence enregistrée', 'Agency card saved'],
  'agence.abonnement_pris': ['Abonnement commencé par l’agence', 'Subscription started by the agency'],
  'agence.abonnement_change': ['Abonnement de l’agence mis à jour', 'Agency subscription updated'],
  'agence.resiliation_prevue': ['Fin de l’abonnement de l’agence programmée', 'End of the agency subscription scheduled'],
  'agence.resiliation_retiree': ['Fin programmée de l’abonnement de l’agence annulée', 'Scheduled end of the agency subscription cancelled'],
  'agence.abonnement_fini': ['Abonnement de l’agence terminé', 'Agency subscription ended'],
  'agence.facture_payee': ['Facture de l’agence payée', 'Agency invoice paid'],
  'agence.paiement_refuse': ['Paiement de l’agence refusé', 'Agency payment declined'],
  'agence.suspendue': ['Agence suspendue, impayée', 'Agency suspended, unpaid'],
  'agence.rouverte': ['Agence rouverte par son paiement', 'Agency reopened by its payment'],
  'agence.paiement_ouvert': ['Page de carte de l’agence ouverte chez Stripe', 'Agency card page opened at Stripe'],
  'agence.portail_ouvert': ['Abonnement agence ouvert chez Stripe', 'Agency subscription opened at Stripe'],
  'agence.ligne_prise': ['Ligne de crédit prise par l’agence', 'Credit line taken by the agency'],
  'agence.ligne_arretee': ['Ligne de crédit arrêtée par l’agence', 'Credit line stopped by the agency'],
  'agence.option_prise': ['Option prise par l’agence', 'Option taken by the agency'],
  'agence.option_arretee': ['Option arrêtée par l’agence', 'Option stopped by the agency'],
  'agence.client_cree': ['Espace client créé par l’agence', 'Client workspace created by the agency'],
  'agence.formule_changee': ['Formule changée par l’agence', 'Plan changed by the agency'],
  'agence.client_invite': ['Client invité dans son espace', 'Client invited to their workspace'],
  'agence.ia_reglee': ['IA d’un client réglée par l’agence', 'Client’s AI set by the agency'],
  'agence.marque_publiee': ['Marque de l’agence mise en ligne', 'Agency brand published'],
  'agence.domaine_ouvert': ['Domaine de l’agence ouvert', 'Agency domain opened'],
  'agence.domaine_retire': ['Domaine de l’agence retiré', 'Agency domain removed'],
  // Les gestes de Messaging Me dans l'espace : l'acteur est l'adresse de l'exploitant, jamais sa note libre.
  'ops.offre_posee': ['Offre posée par Messaging Me', 'Plan set by Messaging Me'],
  'ops.agence_reglee': ['Compte agence réglé par Messaging Me', 'Agency account set by Messaging Me'],
  'ops.marque_retiree': ['Marque de l’agence retirée par Messaging Me', 'Agency brand withdrawn by Messaging Me'],
  'ops.scenario_duplique': ['Scénario dupliqué depuis un autre espace par Messaging Me', 'Scenario duplicated from another workspace by Messaging Me'],
  'ops.verrou': ['Espace verrouillé ou déverrouillé par Messaging Me', 'Workspace locked or unlocked by Messaging Me'],
  'ops.cle_modele_revoquee': ['Clé du modèle révoquée par Messaging Me', 'Model key revoked by Messaging Me'],
  'ops.credit_ajoute': ['Crédit IA ajouté par Messaging Me', 'AI credit added by Messaging Me'],
  'ops.pub_connectee': ['Connexion publicitaire posée par Messaging Me', 'Ads connection set by Messaging Me'],
  'ops.risque_balaye': ['Risque de désengagement recalculé par Messaging Me', 'Disengagement risk recomputed by Messaging Me'],
  // La suppression d'un espace (lot J3, migration 0354) : la dernière ligne de son journal, écrite dans l'archive d'un an
  // (`audit_log_archive`) avec les nombres purgés, jamais le nom de l'espace.
  'espace.supprime': ['Espace supprimé par Messaging Me', 'Workspace deleted by Messaging Me'],
  'ops.espace_observe': ['Espace observé par Messaging Me (lecture seule)', 'Workspace viewed by Messaging Me (read-only)'],
  'ops.numero_rattache': ['Numéro WhatsApp rattaché par Messaging Me', 'WhatsApp number connected by Messaging Me'],
  // Le Crédit WhatsApp (plan du 2026-10-30) : le détail porte l'identifiant Meta du numéro, jamais le numéro affiché.
  'ops.ligne_credit_posee': ['Numéro passé à la ligne de crédit par Messaging Me', 'Number moved to the credit line by Messaging Me'],
  'ops.ligne_credit_retiree': ['Numéro retiré de la ligne de crédit par Messaging Me', 'Number removed from the credit line by Messaging Me'],
  // « Ne pas poser » (relecture du lot E6, jaune 5) : la ligne attendue ne viendra pas. Le détail ne porte que
  // l'identifiant Meta du numéro, jamais la note de l'exploitant, qui peut nommer le partenaire.
  'ops.attente_ligne_abandonnee': ['Attente de la ligne de crédit levée par Messaging Me', 'Credit line wait cleared by Messaging Me'],
  // La pièce reçue par un bloc Question (2026-11-02) : téléchargée par le lien qu'un Appel API de scénario a fabriqué.
  // La cible est le message, jamais le jeton ni le contact.
  'piece.telechargee': ['Pièce reçue téléchargée par un lien de scénario', 'Received attachment downloaded through a scenario link'],
  // Une écriture faite par un outil MCP, Claude Code ou demain le CSM virtuel (lot 1 du CSM virtuel, B0c). La cible est
  // l'outil ; le détail porte qui (`par` : une personne connectée ou une clé d'API) et l'écran de ce qui a été fait,
  // jamais les arguments, qui peuvent porter des données de contact.
  'mcp.ecriture': ['Écriture par un outil (Claude, MCP)', 'Write by a tool (Claude, MCP)'],
  // Le oui de mise en ligne (lot 1 du CSM virtuel, B2) : le clic d'un admin sur le bouton préparé par Claude, puis ce que
  // l'exécution a donné. La cible est la mise en ligne ; chaque action garde aussi sa propre trace (publication, répondeur).
  'mise_en_ligne.acceptee': ['Mise en ligne acceptée d’un clic', 'Go-live accepted with one click'],
  'mise_en_ligne.faite': ['Mise en ligne faite', 'Go-live done'],
  'mise_en_ligne.echouee': ['Mise en ligne arrêtée par un refus', 'Go-live stopped by a refusal'],
  // Lot J2 du journal d'audit complet (2026-12-07) : les gestes de la console qu'un auditeur demande et qui n'avaient pas
  // de ligne. Depuis Claude, les mêmes gestes laissent déjà la leur (`mcp.ecriture`, l'outil pour cible).
  // Les campagnes : la cible est la campagne ; le détail d'une programmation porte son heure, jamais un destinataire.
  'campagne.lancee': ['Campagne lancée', 'Campaign launched'],
  'campagne.programmee': ['Campagne programmée', 'Campaign scheduled'],
  'campagne.programmation_annulee': ['Programmation d’une campagne annulée', 'Campaign schedule cancelled'],
  'campagne.suspendue': ['Campagne suspendue', 'Campaign paused'],
  'campagne.reprise': ['Campagne reprise', 'Campaign resumed'],
  'campagne.arretee': ['Campagne au fil de l’eau arrêtée', 'Ongoing campaign stopped'],
  'campagne.supprimee': ['Campagne supprimée', 'Campaign deleted'],
  // Un agent IA créé ou supprimé : le détail porte son libellé (celui de l'agent, jamais d'une personne de l'espace).
  'agent.cree': ['Agent IA créé', 'AI agent created'],
  'agent.supprime': ['Agent IA supprimé', 'AI agent deleted'],
  // Bloquer coupe la relation avec un client : la cible est la fiche, le détail est vide (jamais le numéro).
  'contact.bloque': ['Contact bloqué', 'Contact blocked'],
  'contact.debloque': ['Contact débloqué', 'Contact unblocked'],
  // HubSpot : l'installation se termine chez HubSpot, la ligne dit qui a demandé le lien (et la portée facultative).
  'hubspot.lien_installation': ['Lien d’installation HubSpot demandé', 'HubSpot install link requested'],
  'hubspot.deconnecte': ['HubSpot déconnecté de l’espace', 'HubSpot disconnected from the workspace'],
  'hubspot.import': ['Liste HubSpot importée', 'HubSpot list imported'],
  // Le paiement, au clic de l'administrateur : la confirmation de Stripe arrive ensuite par son webhook, sans personne
  // derrière, et vit dans les tables d'abonnement et de crédit. Jamais un montant saisi, jamais une carte.
  'offre.paiement_ouvert': ['Paiement de la formule Pro ouvert chez Stripe', 'Pro plan payment opened at Stripe'],
  'offre.portail_ouvert': ['Espace de facturation Stripe ouvert', 'Stripe billing portal opened'],
  'offre.sieges': ['Utilisateurs de la formule Pro changés', 'Pro plan seats changed'],
  'offre.packs_contacts': ['Packs de contacts changés', 'Contact packs changed'],
  'offre.resiliation': ['Résiliation de la formule Pro posée ou annulée', 'Pro plan cancellation set or withdrawn'],
  'offre.pro_demarre': ['Formule Pro démarrée avant la fin de l’essai', 'Pro plan started before the end of the trial'],
  'offre.essai_ouvert': ['Essai gratuit ouvert, sans carte', 'Free trial started, no card'],
  'offre.essai_abandonne': ['Essai gratuit retiré avant la connexion du numéro (retour en Free)', 'Free trial withdrawn before the number was connected (back to Free)'],
  'offre.numero_rendu': ['Retour du numéro à la fin de la formule Pro réglé', 'Number return at the end of the Pro plan set'],
  'credit.paiement_ouvert': ['Achat de crédit IA ouvert chez Stripe', 'AI credit purchase opened at Stripe'],
} as const satisfies Record<string, readonly [string, string]>;

/** Une nouvelle action doit porter ses deux libellés avant de pouvoir être écrite. */
export type AuditAction = keyof typeof CATALOGUE_ACTIONS_AUDIT;

/** Une entrée historique peut avoir un identifiant inconnu : l'écran l'affiche alors tel quel. */
export const ACTIONS_JOURNAL: Readonly<Partial<Record<string, readonly [string, string]>>> = CATALOGUE_ACTIONS_AUDIT;
