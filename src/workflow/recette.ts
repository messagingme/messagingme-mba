import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { CodeApi } from '../api/erreurs';
import { MAX_NODES } from './graph';
import { QUESTION_LIMITES, QUESTION_MAX_ROWS, QUESTION_UNITS, UNIT_MS, WAIT_MAX_MS, WAIT_UNITS, problemeLienBouton } from './engine';
import { LONGUEUR_MAX_ETIQUETTE } from '../crm/poser-etiquette';
import { VALEUR_ACCEPTEE } from '../api/modele-envoi';
import {
  MAX_REPONSES_RAPIDES, MAX_TEXTE_REPONSE_RAPIDE, TEXTE_MAX_AVEC_FICHIER_OU_BOUTON, TEXTE_MAX_SIMPLE,
} from '../../web/lib/partage/message-rapide';
import { STATUTS_CONVERSATION } from '../../web/lib/partage/statuts-conversation';
import { MAX_LIGNES_EXTRACTION } from '../../web/lib/partage/extraire-json';
import { cheminValide, LONGUEUR_CHEMIN_MAX } from '../../web/lib/partage/chemin-json';
import { MAX_DESTINATAIRES_EMAIL } from '../../web/lib/partage/blocs';
import { BORNES_SHEETS, MODES_SHEETS, MOTIF_SPREADSHEET_ID, VALEURS_CALCULEES, type ModeSheets, type ValeurCalculee } from '../../web/lib/partage/action-sheets';
import { CHAMP_MAINTENANT, DELAI_JS_MS, MAX_CODE_JS } from '../../web/lib/partage/fonction-js';
import { GENRES_PIECE, type GenrePiece } from '../../web/lib/partage/question-piece';
import { MAX_FAMILLES_CONDITION } from './conditions';
import { rcsSuggestionSchema } from '../rcs/schema';
import type { RcsSuggestion } from '../rcs/types';
import { RCS_TEXTE_MAX } from '../../web/lib/partage/rcs';
import { CLES_FILTRABLES, lireFiltreFiche, operateursDuChamp } from '../crm/filtre-fiche';
import { champFiche } from '../crm/champs-fiche';
import { NOTE_MAX, NOTE_MIN } from '../../web/lib/partage/analyse';
import {
  CODE_SORTIE_RE, LONGUEUR_CODE_SORTIE, MAX_SORTIES, SORTIE_ECHEC, SORTIE_HUMAIN, SORTIE_PLAFOND, SORTIE_SANS_SOURCE,
} from '../../web/lib/partage/sorties-agent';

/**
 * LA RECETTE D'UN SCÉNARIO, CE QUE L'API ET LE MCP REÇOIVENT (spec `docs/superpowers/specs/2026-11-02-scenarios-api-design.md`).
 *
 * Une arborescence sans identifiant ni position : le serveur la valide ici, puis la compile en graphe
 * (`recette-graphe.ts`). Le graphe brut n'est jamais accepté de l'extérieur : `parseGraph` ne regarde pas le contenu d'un
 * bloc, et un bloc mal rempli y devient un passe-plat muet.
 *
 * Les branches sont des LISTES et pas des objets indexés par leur texte : un moteur JavaScript range d'abord les clés
 * qui ressemblent à des entiers (« 1 », « 2 »), et l'ordre des réponses rapides est celui que le contact voit.
 *
 * 🔴 LA RECETTE EST LE CONTRAT PUBLIC DE `/v1/scenarios` : on n'y fait qu'AJOUTER. Une forme ou une clé neuve ne change
 * jamais la lecture d'une recette d'avant, ni la recette relue d'un graphe qu'elle savait déjà dire : son empreinte, qu'un
 * `If-Match` en cours renvoie, ne bouge pas (`tests/workflow-recette-graphe.test.ts` les fige).
 */

export type SourceRecette = { champ: string } | { texte: string } | { attribut: 'name' | 'phone' };
export interface Branche { texte: string; suite: Etape }
export interface EtapeTemplate {
  /**
   * `document` : le PDF envoyé dans l'en-tête Document à la place du fichier déposé à la création du template (« Document
   * envoyé » du bloc, `documentUrl`), le même pour tous les contacts.
   */
  template: { nom: string; langue: string; variables?: Record<string, SourceRecette>; document?: { url: string } };
  boutons?: Branche[];
  autre_reponse?: Etape;
  /** Meta n'a pas pu livrer le template : la sortie « En cas d'échec » (poignée `non_livre`, 2026-11-20). */
  si_echec?: Etape;
  /**
   * Le contact a cliqué sur un bouton LIEN du template : la sortie « A cliqué sur le lien » de ce bouton (poignée
   * `clic:btn:<rang>`, 2026-11-30 ; dans la recette depuis la 7g-7). Une branche par bouton lien, nommée par son texte ;
   * facultative, comme dans la console : un bouton sans branche ne réveille rien, le parcours attend une réponse écrite.
   */
  si_clic?: Branche[];
}
export interface EtapeMessage {
  /**
   * `lien` : le bouton de lien du message rapide (le message interactif de WhatsApp à bouton de lien), au lieu de réponses rapides, que Meta exclut à
   * côté ; dans la recette depuis le 2026-12-07 (essai 353 : sans lui, le CSM n'avait qu'un modèle de Meta pour inviter
   * un client qui vient d'écrire). Le moteur l'envoie tel quel (`lienActif`, `lienTexte`, `lienUrl` du bloc) ; quand
   * l'intégration Calendly est branchée, un lien Calendly y reçoit de quoi rattacher la réservation au contact.
   */
  message: { texte: string; fichier?: { url: string }; lien?: { texte: string; url: string } };
  reponses?: Branche[];
  autre_reponse?: Etape;
  suite?: Etape;
}
/** Une règle d'arrêt de l'agent (son code, déclaré sur sa fiche) et la suite de sa sortie (7g-9). */
export interface SortieRegle { code: string; suite: Etape }
/**
 * Un agent IA. Sans aucune clé de sortie, comme avant la 7g-9 : ses règles d'arrêt, le transfert à un humain et « pas de
 * réponse » mènent à une fin silencieuse, « aucune source », le plafond et l'échec technique à l'équipe. Avec `sorties`
 * (même vide), le câblage est celui de la console (7g-9) : chaque sortie donnée mène à sa suite, et une sortie non donnée
 * ne mène nulle part (la plateforme la traite : l'équipe, ou le répondeur pour « pas de réponse »).
 */
export interface EtapeAgent {
  agent: { agent_id: string };
  sorties?: SortieRegle[];
  /** L'agent passe la main à un humain (`sortie:humain`). */
  si_humain?: Etape;
  /** Le contact ne répond plus dans le délai de l'agent (`timeout`). */
  sans_reponse?: Etape;
  /** L'agent n'a trouvé aucune source (`sortie:sans_source`). */
  sans_source?: Etape;
  /** Tours, appels d'outils ou budget épuisés (`sortie:plafond`). */
  si_plafond?: Etape;
  /** Le modèle ou un envoi a échoué (`sortie:echec`). */
  si_echec?: Etape;
}
/**
 * Le passage à l'équipe (bloc « Assigner à un groupe/agent ») : à un membre de l'espace, à un groupe (Business et
 * Entreprise, sa règle choisit qui), ou au pot commun sans l'un ni l'autre. Jamais les deux (0334).
 */
export interface EtapeHumain { humain: { membre?: string; groupe?: string } }
/**
 * L'envoi à l'agent de Meta (bloc « Envoyer au MBA », lot 7 du CSM virtuel, livraison 7.5) : le parcours s'arrête et
 * l'agent de Meta prend la conversation, quel que soit le répondeur de l'espace ; éteint, elle va à l'équipe. Le bloc n'a
 * aucun réglage et aucune sortie : la forme est un objet vide, terminale comme `humain`.
 */
export interface EtapeVersMba { vers_mba: Record<string, never> }
/** Un bouton d'un message RCS : une forme de la bibliothèque (`rcsSuggestionSchema`), sans `postbackData`, renuméroté à l'envoi. */
export type BoutonRcs = RcsSuggestion extends infer B ? (B extends unknown ? Omit<B, 'postbackData'> : never) : never;
/**
 * Un message RCS (bloc « Message RCS », lot 7 du CSM virtuel, livraison 7.7), tel que la console l'écrit : un texte, une
 * image d'en-tête facultative et des boutons de la bibliothèque. Trois sorties : `reponses` (une par bouton Réponse,
 * désigné par son texte), `si_injoignable` (« Non joignable en RCS ») et `suite` (« Envoyé »).
 */
export interface EtapeRcs {
  rcs: { texte: string; image?: string; boutons?: BoutonRcs[] };
  reponses?: Branche[];
  si_injoignable?: Etape;
  suite?: Etape;
}
/** Une ligne du menu d'une Question : ce que le contact choisit, et la suite de ce choix. */
export interface LigneMenu { titre: string; description?: string; suite: Etape }
export type UniteEcheance = (typeof QUESTION_UNITS)[number];
/** L'échéance « pas de réponse » d'une Question : les unités et le plafond du bloc Attente. */
export interface Echeance { valeur: number; unite: UniteEcheance }
/**
 * Une Question (lot 1 du CSM virtuel, B5) : elle attend la réponse du contact et la range dans `champ`. Avec un menu
 * (liste interactive WhatsApp), une suite par ligne et `autre_reponse` pour une réponse écrite ; sans menu, `suite`.
 * `sans_reponse` est la suite à l'échéance (une relance, l'équipe) : elle va avec `sans_reponse_apres`, jamais seule.
 * `fichiers_attendus` (« Attendre un fichier » de la console, 2026-12-25) va de même avec `fichier_recu`, la suite d'un fichier
 * d'un de ces types : la publication refuse une attente sans elle. Tout autre fichier part comme une réponse écrite.
 */
export interface EtapeQuestion {
  question: { texte: string; champ?: string; bouton?: string; ranger_choix?: true; fichiers_attendus?: GenrePiece[]; sans_reponse_apres?: Echeance };
  menu?: LigneMenu[];
  fichier_recu?: Etape;
  autre_reponse?: Etape;
  suite?: Etape;
  sans_reponse?: Etape;
}
/**
 * Ce qui remplit un champ sans valeur écrite (7g-7) : l'instant du passage (`maintenant`, la date et l'heure dans le
 * fuseau de l'espace) ou le dernier message écrit par le contact (`derniere_saisie`). Les deux natures de la console
 * (`valueKind` : `now`, `derniere_saisie`), que le moteur calcule au passage (`valeurDuChamp`).
 */
export const REMPLIR_AVEC = ['maintenant', 'derniere_saisie'] as const;
export type RemplirAvec = (typeof REMPLIR_AVEC)[number];
/**
 * Une opération d'une Action, jouée dans l'ordre : poser une étiquette, en retirer, donner une valeur à un champ (écrite,
 * ou la date ou la dernière saisie), en vider. Le consentement n'en fait pas partie : il vient du contact, jamais d'une
 * recette.
 */
export type Operation =
  | { etiquette: string }
  | { retirer_etiquettes: string[] }
  | { champ: string; valeur: string }
  | { champ: string; remplir_avec: RemplirAvec }
  | { vider_champs: string[] }
  | { ecrire_sheet: EcritureSheetRecette };
/**
 * Une colonne qu'écrit « ecrire_sheet » (intégration Google Sheets) : son en-tête, tel qu'écrit dans la première ligne de
 * l'onglet, puis un champ de la fiche, une valeur calculée au passage, ou un texte fixe (vide : la cellule est vidée).
 */
export type ColonneSheetRecette = { entete: string } & ({ champ: string } | { valeur_calculee: ValeurCalculee } | { texte: string });
/**
 * « Écrire dans Google Sheets » (intégration Google Sheets, tâche 8) : une Sheet choisie dans l'espace
 * (`get_google_sheets_state`), un onglet, un mode, l'en-tête de la colonne du téléphone (le repérage, toujours écrite),
 * celui de l'espace (facultatif), et les colonnes. La forme de la console : `web/lib/partage/action-sheets.ts`.
 */
export interface EcritureSheetRecette {
  sheet: string; onglet: string; mode: ModeSheets; colonne_telephone: string; colonne_espace?: string; colonnes: ColonneSheetRecette[];
}
export interface EtapeAction { action: Operation[]; suite?: Etape }
export type UniteAttente = (typeof WAIT_UNITS)[number];
/**
 * Une Attente (7g-7) : les trois modes du bloc de la console. Un délai (les unités du bloc, secondes comprises), une date
 * murale dans le fuseau de l'espace (`AAAA-MM-JJTHH:MM`, ce que la console saisit), ou les prochaines heures ouvrées.
 */
export type Attente = { valeur: number; unite: UniteAttente } | { date: string } | { heures_ouvrees: true };
export interface EtapeAttente { attente: Attente; suite?: Etape }
/**
 * Un Formulaire (7g-7) : un formulaire WhatsApp PUBLIÉ de l'espace, son texte d'accroche et le libellé du bouton qui
 * l'ouvre. Deux sorties, comme le bloc de la console : le formulaire renvoyé (`si_rempli`, poignée `rempli`) et toute autre
 * réponse (l'arête libre), que prend aussi un formulaire renvoyé quand `si_rempli` manque (le moteur).
 */
export interface EtapeFormulaire {
  formulaire: { formulaire_id: string; texte?: string; bouton?: string };
  si_rempli?: Etape;
  autre_reponse?: Etape;
}
/** Une ligne d'un bloc « Extraire du JSON » : un chemin dans le JSON lu (vide : le JSON entier), le champ qui reçoit. */
export interface LigneExtraire { chemin: string; champ: string; prendre?: 'nombre' }
/** « Extraire du JSON » (7g-7) : lire un champ JSON et ranger des valeurs dans d'autres champs, puis continuer. */
export interface EtapeExtraire { extraire: { source: string; lignes: LigneExtraire[] }; suite?: Etape }
/** Un destinataire d'e-mail (7g-8) : une adresse écrite, ou le champ du contact qui porte la sienne. */
export type DestinataireEmail = { adresse: string } | { champ: string };
/**
 * Un E-mail (7g-8) : le bloc « Envoi de mail » de la console. Une boîte d'envoi et un modèle de l'espace (leurs
 * identifiants : `list_email_accounts`, `list_email_templates`), et de 1 à 3 destinataires, le premier en « À », les
 * suivants en copie cachée. Une seule sortie : l'envoi n'attend rien, et un échec n'arrête pas le parcours.
 */
export interface EtapeEmail { email: { boite: string; modele: string; destinataires: DestinataireEmail[] }; suite?: Etape }
/**
 * Un Appel API (7g-8) : le bloc « Appel API » de la console, qui DÉSIGNE un appel déclaré dans Connecteurs API (son
 * adresse, sa méthode, ses variables et son corps vivent là, éprouvés par « Essayer »), et le champ où ranger sa réponse
 * (absent : l'appel pousse, sans rien ranger). Une seule sortie : un échec vide le champ, le parcours continue.
 */
export interface EtapeAppelApi { appel_api: { appel_id: string; champ?: string }; suite?: Etape }
/**
 * Une Fonction JS (7g-8) : le bloc « Fonction JS » de la console. Son code (le corps d'une fonction qui reçoit la valeur
 * lue et rend le résultat), le champ lu (`now` : l'instant du passage) et le champ qui reçoit le résultat.
 */
export interface EtapeFonctionJs { fonction_js: { code: string; source: string; champ: string }; suite?: Etape }
/** Une durée d'une condition de date (7g-9) : « remonte à plus (ou à moins) de ». */
export interface DureeCondition { valeur: number; unite: (typeof UNITES_DUREE_CONDITION)[number] }
/**
 * Une condition du bloc Condition (7g-9), sous la forme de son panneau : un champ (de la fiche, un attribut, ou un champ
 * système `systeme:…`), la dernière analyse, une étiquette, le jour, les heures ouvrées, l'heure, les coordonnées. Les
 * opérateurs sont ceux du moteur (`src/workflow/conditions.ts`). Jamais le consentement : il n'entre pas dans une recette.
 */
export type ClauseCondition =
  | { champ: string; operateur: string; valeur?: string; valeurs?: string[]; duree?: DureeCondition }
  | { analyse: string; operateur: string; valeur?: string }
  | { etiquette: string; operateur: 'has' | 'not_has' }
  | { jour: 'is_weekday' | 'is_weekend' | 'is_one_of'; jours?: number[] }
  | { heures_ouvrees: 'within' | 'outside' }
  | { heure: string; operateur: 'before' | 'after' }
  | { coordonnees: 'has_phone' | 'has_email' | 'has_bsuid' };
/**
 * Une famille du bloc Condition (7g-9) : son nom (absent : « Si réunie » pour la première, « Famille N » sinon), ses
 * conditions combinées en ET (le défaut, qui ne s'écrit pas) ou en OU, et la suite de sa sortie (absente : rien ne suit).
 */
export interface FamilleCondition { nom?: string; combiner?: 'any'; clauses: ClauseCondition[]; suite?: Etape }
/**
 * Une Condition (7g-9) : le bloc « Condition » de la console. Ses familles se testent de haut en bas, le contact suit la
 * PREMIÈRE vraie, sinon « Sinon » (`sinon`). Une sortie sans suite termine le parcours, comme dans la console.
 */
export interface EtapeCondition { condition: FamilleCondition[]; sinon?: Etape }
export type Etape =
  | EtapeTemplate | EtapeMessage | EtapeAgent | EtapeHumain | EtapeVersMba | EtapeRcs | EtapeQuestion | EtapeAction | EtapeAttente | EtapeFormulaire
  | EtapeExtraire | EtapeEmail | EtapeAppelApi | EtapeFonctionJs | EtapeCondition;
export interface Recette { nom: string; entree: Etape }

/** Un refus, avec l'endroit exact de la recette : un appelant (souvent un modèle) doit pouvoir corriger sans deviner. */
export interface RefusRecette { ok: false; code: CodeApi; message: string; chemin: string }
export type Lu<T> = { ok: true; valeur: T } | RefusRecette;

export const PROFONDEUR_MAX_RECETTE = 20;
export const NOM_SCENARIO_MAX = 120;
/** Meta : 25 caractères pour le texte d'un bouton de template, 10 boutons au plus. */
export const MAX_TEXTE_BOUTON_TEMPLATE = 25;
export const MAX_BOUTONS_TEMPLATE = 10;
export const LONGUEUR_CHAMP_MAX = 64;
export const LONGUEUR_TEXTE_VARIABLE_MAX = 1024;
export const LONGUEUR_URL_FICHIER_MAX = 2048;
/** Meta : 20 caractères pour le libellé du bouton de lien d'un message interactif (`display_text`). */
export const LIEN_TEXTE_MAX = 20;
/** Le refus d'une adresse de bouton de lien que le moteur n'enverrait pas (`problemeLienBouton`). */
const ADRESSE_DU_LIEN = 'une adresse http ou https qui se lit, écrite en entier, sans variable {{…}}';
/** Chaque fichier se télécharge une fois à l'écriture pour être vérifié : leur nombre borne la durée de l'appel. */
export const MAX_FICHIERS_RECETTE = 10;
/** Les attributs de la fiche qu'une variable peut citer : le nom du profil WhatsApp et le numéro. */
export const ATTRIBUTS_RECETTE = ['name', 'phone'] as const;
/** Une Question : les plafonds de la liste interactive de WhatsApp, ceux du moteur (`QUESTION_LIMITES`). */
export const TEXTE_QUESTION_MAX = QUESTION_LIMITES.body;
export const BOUTON_MENU_MAX = QUESTION_LIMITES.bouton;
export const TITRE_LIGNE_MAX = QUESTION_LIMITES.titre;
export const DESCRIPTION_LIGNE_MAX = QUESTION_LIMITES.description;
export const LIGNES_MENU_MAX = QUESTION_MAX_ROWS;
/** L'échéance d'une Question : les unités et le plafond du bloc Attente (`WAIT_MAX_MS`, 30 jours). */
export const UNITES_ECHEANCE = QUESTION_UNITS;
export const ECHEANCE_MAX_JOURS = WAIT_MAX_MS / UNIT_MS.days;
/** Une Action : ses opérations, une étiquette (64 caractères, `poserEtiquette`), une valeur, une liste à retirer ou vider. */
export const OPERATIONS_MAX = 10;
/**
 * Le bloc « Message RCS » (livraison 7.7) : 3 072 caractères (`RCS_TEXTE_MAX`), 2 000 avec une image (le texte d'une carte,
 * `rcsCardSchema`) ; 11 boutons, 4 avec une image (ceux d'une carte) ; une image en `https://` de 255 caractères.
 */
export const RCS_TEXTE_RECETTE_MAX = RCS_TEXTE_MAX;
export const RCS_TEXTE_AVEC_IMAGE_MAX = 2000;
export const RCS_BOUTONS_MAX = 11;
export const RCS_BOUTONS_AVEC_IMAGE_MAX = 4;
export const RCS_IMAGE_URL_MAX = 255;
export const RCS_LIBELLE_MAX = 25;
export const ETIQUETTE_MAX = LONGUEUR_MAX_ETIQUETTE;
export const VALEUR_CHAMP_RECETTE_MAX = 1000;
export const LISTE_OPERATION_MAX = 20;
/**
 * Une Attente (7g-7) : les unités du bloc de la console (`WAIT_UNITS`), et ses bornes. 59 secondes au plus, comme le
 * panneau (au-delà, les minutes prennent le relais), et 30 jours au plus en tout (`WAIT_MAX_MS`, que le moteur applique
 * en ramenant : la recette refuse plutôt que de promettre une attente qu'il ne tiendra pas).
 */
export const UNITES_ATTENTE = WAIT_UNITS;
export const SECONDES_ATTENTE_MAX = 59;
export const ATTENTE_MAX_JOURS = WAIT_MAX_MS / UNIT_MS.days;
/** La date d'une Attente : une heure murale `AAAA-MM-JJTHH:MM`, ce que le champ de la console saisit. */
const DATE_ATTENTE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
/**
 * Un Formulaire (7g-7) : l'identifiant d'un formulaire (`list_whatsapp_forms`), des chiffres chez Meta, ou le nôtre pour celui qui est
 * né sans WhatsApp (`web/lib/partage/formulaire-chez-meta.ts`), son texte d'accroche (le corps d'un message interactif, 1 024 caractères
 * chez Meta) et le libellé du bouton qui l'ouvre (30, la borne du panneau et du moteur, `actionOf`).
 */
export const ID_FORMULAIRE = /^(?:[0-9]{1,40}|[a-z]+_[0-9a-f]{32})$/;
export const TEXTE_FORMULAIRE_MAX = TEXTE_MAX_AVEC_FICHIER_OU_BOUTON;
export const BOUTON_FORMULAIRE_MAX = 30;
/** « Extraire du JSON » (7g-7) : les lignes du bloc (`MAX_LIGNES_EXTRACTION`) et la longueur d'un chemin (`chemin-json`). */
export const LIGNES_EXTRACTION_MAX = MAX_LIGNES_EXTRACTION;
export const CHEMIN_EXTRACTION_MAX = LONGUEUR_CHEMIN_MAX;
/** Un E-mail (7g-8) : ses destinataires (`MAX_DESTINATAIRES_EMAIL`, le panneau et le moteur) et une adresse (RFC 5321). */
export const DESTINATAIRES_EMAIL_MAX = MAX_DESTINATAIRES_EMAIL;
export const ADRESSE_EMAIL_MAX = 254;
/**
 * Une Fonction JS (7g-8) : son code (`MAX_CODE_JS`, le plafond du bac à sable), et la source « maintenant », l'instant du
 * passage, que le panneau propose à côté des champs (`CHAMP_MAINTENANT`).
 */
export const CODE_JS_MAX = MAX_CODE_JS;
export const SOURCE_MAINTENANT = CHAMP_MAINTENANT;
/** Les champs qu'un destinataire d'e-mail ne vise pas : ils ne portent jamais d'adresse (`emailResolvableFields`). */
export const CHAMPS_SANS_ADRESSE = ['name', 'wa_id'] as const;
/**
 * Une Condition (7g-9) : ses familles (`MAX_FAMILLES_CONDITION`, le moteur tronque au-delà), le nom d'une famille (la
 * borne du champ de saisie du panneau), ses conditions, une liste de pays, et la durée d'une condition de date (dix ans,
 * comme l'ancienneté d'une analyse, `JOURS_MAX` de `src/crm/filtre-fiche.ts`).
 */
export const FAMILLES_CONDITION_MAX = MAX_FAMILLES_CONDITION;
export const NOM_FAMILLE_MAX = 40;
export const CLAUSES_FAMILLE_MAX = 20;
export const PAYS_CONDITION_MAX = 250;
export const DUREE_CONDITION_MAX_JOURS = 3650;
export const UNITES_DUREE_CONDITION = ['minutes', 'hours', 'days'] as const;
/** Les attributs de la fiche qu'une condition lit à côté des champs : le panneau les propose (`BASE_FIELDS`). */
export const ATTRIBUTS_CONDITION = ['name', 'phone', 'bsuid'] as const;
/** Les champs SYSTÈME d'une condition : le panneau les propose sous « Système » (`systeme:<kind>`, qu'aucune clé ne porte). */
export const CHAMP_DERNIER_MESSAGE = 'systeme:dernier_message_recu';
export const CHAMP_LANGUE = 'systeme:langue_detectee';
export const CHAMP_PAYS = 'systeme:pays';
export const CHAMP_STATUT = 'systeme:statut_conversation';
/**
 * Les opérateurs d'une condition sur un champ, ceux que le panneau propose selon son type (`ClauseOperands`) : texte (et
 * adresse web), nombre, oui ou non, JSON, date. Un champ système a les siens.
 */
export const OPERATEURS_TEXTE = ['contains', 'not_contains', 'eq', 'not_empty', 'empty'] as const;
export const OPERATEURS_NOMBRE = ['eq', 'neq', 'lt', 'lte', 'gt', 'gte', 'not_empty', 'empty'] as const;
export const OPERATEURS_OUI_NON = ['is_true', 'is_false'] as const;
export const OPERATEURS_JSON = ['not_empty', 'empty', 'contains'] as const;
export const OPERATEURS_DATE = ['after', 'before', 'older_than', 'newer_than', 'not_empty', 'empty'] as const;
export const OPERATEURS_LANGUE = ['is', 'is_not', 'not_empty', 'empty'] as const;
export const OPERATEURS_STATUT = ['is', 'is_not'] as const;
/** Les opérateurs qu'une condition sur un champ peut porter, tous types confondus : le type se juge à la compilation. */
const OPERATEURS_CHAMP: readonly string[] = [...new Set([...OPERATEURS_TEXTE, ...OPERATEURS_NOMBRE, ...OPERATEURS_OUI_NON, ...OPERATEURS_JSON, ...OPERATEURS_DATE])];
/**
 * Les sorties qu'un agent IA a toujours (`AGENT_SORTIES_RESERVEES` du panneau) : la clé de la recette, la poignée du
 * moteur, et le code de sortie qu'un tour rend. Une règle d'arrêt qui porterait l'un de ces codes ne se distingue pas de
 * la sortie de la plateforme (même poignée) : elle se suit par la clé réservée.
 */
export const SORTIES_RESERVEES_AGENT = [
  { cle: 'si_humain', poignee: `sortie:${SORTIE_HUMAIN}`, code: SORTIE_HUMAIN },
  { cle: 'sans_reponse', poignee: 'timeout', code: null },
  { cle: 'sans_source', poignee: `sortie:${SORTIE_SANS_SOURCE}`, code: SORTIE_SANS_SOURCE },
  { cle: 'si_plafond', poignee: `sortie:${SORTIE_PLAFOND}`, code: SORTIE_PLAFOND },
  { cle: 'si_echec', poignee: `sortie:${SORTIE_ECHEC}`, code: SORTIE_ECHEC },
] as const;
export const SORTIES_AGENT_MAX = MAX_SORTIES;
/**
 * Ce que chaque champ de la dernière analyse accepte dans une condition, DÉRIVÉ des champs de la fiche
 * (`operateursDuChamp`, la lecture des filtres d'analyse) : jamais une liste recopiée.
 */
export const AIDE_ANALYSE_CONDITION = CLES_FILTRABLES.map((cle) => {
  const champ = champFiche(cle)!;
  const valeurs = champ.type.nature === 'choix' ? ` (valeur: codes separated by commas among ${champ.type.valeurs.join(', ')})`
    : champ.type.nature === 'note' ? ` (valeur: a score from ${NOTE_MIN} to ${NOTE_MAX})`
      : champ.type.nature === 'date' ? ` (valeur: 1 to ${DUREE_CONDITION_MAX_JOURS} days)` : '';
  return `${cle}: ${operateursDuChamp(champ).join(', ')}${valeurs}`;
}).join('; ');

const refus = (chemin: string, message: string, code: CodeApi = 'invalid_body'): RefusRecette =>
  ({ ok: false, code, message: `${chemin} : ${message}`, chemin });

const SOURCE = z.union([
  z.object({ champ: z.string().trim().min(1).max(LONGUEUR_CHAMP_MAX) }).strict(),
  // Meta refuse un retour à la ligne, une tabulation ou cinq espaces de suite (132018), à CHAQUE envoi.
  z.object({ texte: z.string().min(1).max(LONGUEUR_TEXTE_VARIABLE_MAX).regex(VALEUR_ACCEPTEE) }).strict(),
  z.object({ attribut: z.enum(ATTRIBUTS_RECETTE) }).strict(),
]);
/**
 * Ce que l'envoi fait d'un fichier donné par son adresse, dit au modèle et dans le contrat de l'API : lu à l'écriture sous les
 * gardes de l'envoi (`PLAFONDS_ENTETE`, aucune redirection), puis gardé chez Meta (`MEDIA_CACHE_JOURS`). Tenu par un test.
 */
export const GARDE_DU_FICHIER = 'read once now to check it (16 MB at most, 5 MB for an image, no redirect), then kept up to 7 days once sent: '
  + 'to change the file, give it a new address, and never a signed link that expires';

/**
 * Un fichier que WhatsApp envoie, par son adresse https. Exporté pour la relecture d'un bloc de la console
 * (`recette-graphe.ts`) : ce que la recette refuse ne s'y décrit pas.
 */
export const FICHIER_RECETTE = z.object({
  url: z.string().trim().max(LONGUEUR_URL_FICHIER_MAX).regex(/^https:\/\/[^\s/]+\/?\S*$/),
}).strict();
const TEMPLATE = z.object({
  nom: z.string().trim().min(1).max(512).regex(/^[a-z0-9_]+$/),
  langue: z.string().trim().regex(/^[a-z]{2,3}(_[A-Z]{2,3})?$/),
  variables: z.record(z.string().regex(/^[1-9][0-9]{0,2}$/), SOURCE).optional(),
  document: FICHIER_RECETTE.optional(),
}).strict();
/**
 * Le bouton de lien d'un message rapide, aux règles du moteur (`problemeLienBouton`) dites à l'écriture : un libellé, une
 * adresse http ou https qui se lit, écrite en entier. Une variable `{{champ}}` y est refusée : le moteur la remplace
 * contact par contact, et refuse le message entier chez un contact sans ce champ, ce qu'aucune recette ne vérifie.
 * Exporté pour la relecture d'un bloc de la console (`recette-graphe.ts`) : ce que la recette refuse ne s'y décrit pas.
 */
export const LIEN_RECETTE = z.object({
  texte: z.string().trim().min(1).max(LIEN_TEXTE_MAX),
  url: z.string().trim().max(LONGUEUR_URL_FICHIER_MAX).regex(/^https?:\/\/[^\s/]+\/?\S*$/),
}).strict().superRefine((lien, ctx) => {
  if (problemeLienBouton(lien) !== null) ctx.addIssue({ code: 'custom', path: ['url'], message: ADRESSE_DU_LIEN });
});
const MESSAGE = z.object({
  texte: z.string(),
  fichier: FICHIER_RECETTE.optional(),
  lien: LIEN_RECETTE.optional(),
}).strict();
const AGENT = z.object({ agent_id: z.uuid() }).strict();
const HUMAIN = z.object({ membre: z.uuid().optional(), groupe: z.uuid().optional() }).strict();
/** Le bloc « Envoyer au MBA » n'a aucun réglage : un objet vide, et rien d'autre. */
const VERS_MBA = z.object({}).strict();
const BRANCHE = z.object({ texte: z.string(), suite: z.unknown() }).strict();
const QUESTION = z.object({
  texte: z.string(),
  champ: z.string().trim().min(1).max(LONGUEUR_CHAMP_MAX).optional(),
  bouton: z.string().trim().min(1).max(BOUTON_MENU_MAX).optional(),
  ranger_choix: z.boolean().optional(),
  fichiers_attendus: z.array(z.enum(GENRES_PIECE)).min(1).max(GENRES_PIECE.length).optional(),
  sans_reponse_apres: z.object({ valeur: z.number().int().min(1), unite: z.enum(UNITES_ECHEANCE) }).strict().optional(),
}).strict();
const LIGNE = z.object({ titre: z.string(), description: z.string().optional(), suite: z.unknown() }).strict();
const ETIQUETTE = z.string().trim().min(1).max(ETIQUETTE_MAX);
const CLE_CHAMP = z.string().trim().min(1).max(LONGUEUR_CHAMP_MAX);
const ENTETE_SHEET = z.string().trim().min(1).max(BORNES_SHEETS.enteteMax);
const ECRITURE_SHEET = z.object({
  sheet: z.string().trim().regex(MOTIF_SPREADSHEET_ID),
  onglet: z.string().trim().min(1).max(BORNES_SHEETS.ongletMax),
  mode: z.enum(MODES_SHEETS).optional(),
  colonne_telephone: ENTETE_SHEET,
  colonne_espace: ENTETE_SHEET.optional(),
  colonnes: z.array(z.union([
    z.object({ entete: ENTETE_SHEET, champ: CLE_CHAMP }).strict(),
    z.object({ entete: ENTETE_SHEET, valeur_calculee: z.enum(VALEURS_CALCULEES) }).strict(),
    z.object({ entete: ENTETE_SHEET, texte: z.string().max(BORNES_SHEETS.texteMax) }).strict(),
  ])).min(1).max(BORNES_SHEETS.colonnesMax),
}).strict();
const OPERATION = z.union([
  z.object({ etiquette: ETIQUETTE }).strict(),
  z.object({ retirer_etiquettes: z.array(ETIQUETTE).min(1).max(LISTE_OPERATION_MAX) }).strict(),
  z.object({ champ: CLE_CHAMP, valeur: z.string().min(1).max(VALEUR_CHAMP_RECETTE_MAX) }).strict(),
  z.object({ champ: CLE_CHAMP, remplir_avec: z.enum(REMPLIR_AVEC) }).strict(),
  z.object({ vider_champs: z.array(CLE_CHAMP).min(1).max(LISTE_OPERATION_MAX) }).strict(),
  z.object({ ecrire_sheet: ECRITURE_SHEET }).strict(),
]);
const ATTENTE_DELAI = z.object({ valeur: z.number().int().min(1), unite: z.enum(UNITES_ATTENTE) }).strict();
const ATTENTE_DATE = z.object({ date: z.string().trim().regex(DATE_ATTENTE) }).strict();
const ATTENTE_OUVERTURE = z.object({ heures_ouvrees: z.literal(true) }).strict();
const FORMULAIRE = z.object({
  formulaire_id: z.string().trim().regex(ID_FORMULAIRE),
  texte: z.string().optional(),
  bouton: z.string().optional(),
}).strict();
const EXTRAIRE = z.object({ source: CLE_CHAMP, lignes: z.array(z.unknown()) }).strict();
const LIGNE_EXTRAIRE = z.object({
  chemin: z.string().trim().max(CHEMIN_EXTRACTION_MAX),
  champ: CLE_CHAMP,
  prendre: z.enum(['valeur', 'nombre']).optional(),
}).strict();
const EMAIL = z.object({ boite: z.uuid(), modele: z.uuid(), destinataires: z.array(z.unknown()) }).strict();
const DESTINATAIRE = z.union([
  z.object({ adresse: z.string().trim().min(1).max(ADRESSE_EMAIL_MAX) }).strict(),
  z.object({ champ: CLE_CHAMP }).strict(),
]);
const APPEL_API = z.object({ appel_id: z.uuid(), champ: CLE_CHAMP.optional() }).strict();
const FONCTION_JS = z.object({ code: z.string().max(CODE_JS_MAX), source: CLE_CHAMP, champ: CLE_CHAMP }).strict();
const FAMILLE = z.object({
  nom: z.string().optional(),
  combiner: z.enum(['all', 'any']).optional(),
  clauses: z.array(z.unknown()).max(CLAUSES_FAMILLE_MAX),
  suite: z.unknown().optional(),
}).strict();
const DUREE = z.object({ valeur: z.number().int().min(1), unite: z.enum(UNITES_DUREE_CONDITION) }).strict();
/** Une date d'une condition : `now`, l'instant du passage, ou une heure murale `AAAA-MM-JJTHH:MM` (le champ du panneau). */
const DATE_CONDITION = /^(now|\d{4}-\d{2}-\d{2}T\d{2}:\d{2})$/;
const CLAUSE_CHAMP = z.object({
  champ: CLE_CHAMP,
  operateur: z.string(),
  valeur: z.string().max(VALEUR_CHAMP_RECETTE_MAX).optional(),
  valeurs: z.array(z.string()).max(PAYS_CONDITION_MAX).optional(),
  duree: DUREE.optional(),
}).strict();
const CLAUSE_ANALYSE = z.object({ analyse: z.enum(CLES_FILTRABLES), operateur: z.string(), valeur: z.string().max(VALEUR_CHAMP_RECETTE_MAX).optional() }).strict();
// Sans `trim` : une étiquette se pose rognée (`normaliserEtiquette`), une condition qui en porterait une entourée d'espaces
// ne serait jamais vraie (lue plus bas).
const CLAUSE_ETIQUETTE = z.object({ etiquette: z.string().min(1).max(ETIQUETTE_MAX), operateur: z.enum(['has', 'not_has']) }).strict();
const CLAUSE_JOUR = z.object({
  jour: z.enum(['is_weekday', 'is_weekend', 'is_one_of']),
  jours: z.array(z.number().int().min(0).max(6)).min(1).max(7).optional(),
}).strict();
const CLAUSE_HEURES_OUVREES = z.object({ heures_ouvrees: z.enum(['within', 'outside']) }).strict();
const CLAUSE_HEURE = z.object({ heure: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), operateur: z.enum(['before', 'after']) }).strict();
const CLAUSE_COORDONNEES = z.object({ coordonnees: z.enum(['has_phone', 'has_email', 'has_bsuid']) }).strict();
/** La clé qui dit de quoi parle une condition : exactement une par condition. */
const FORMES_CLAUSE = {
  champ: CLAUSE_CHAMP, analyse: CLAUSE_ANALYSE, etiquette: CLAUSE_ETIQUETTE, jour: CLAUSE_JOUR,
  heures_ouvrees: CLAUSE_HEURES_OUVREES, heure: CLAUSE_HEURE, coordonnees: CLAUSE_COORDONNEES,
} as const;
const SORTIE_REGLE = z.object({ code: z.string().regex(CODE_SORTIE_RE), suite: z.unknown() }).strict();

const CLES_ETAPE = {
  template: ['template', 'boutons', 'autre_reponse', 'si_echec', 'si_clic'],
  message: ['message', 'reponses', 'autre_reponse', 'suite'],
  agent: ['agent', 'sorties', ...SORTIES_RESERVEES_AGENT.map((s) => s.cle)],
  humain: ['humain'],
  vers_mba: ['vers_mba'],
  rcs: ['rcs', 'reponses', 'si_injoignable', 'suite'],
  question: ['question', 'menu', 'fichier_recu', 'autre_reponse', 'suite', 'sans_reponse'],
  action: ['action', 'suite'],
  attente: ['attente', 'suite'],
  formulaire: ['formulaire', 'si_rempli', 'autre_reponse'],
  extraire: ['extraire', 'suite'],
  email: ['email', 'suite'],
  appel_api: ['appel_api', 'suite'],
  fonction_js: ['fonction_js', 'suite'],
  condition: ['condition', 'sinon'],
} as const;
type Forme = keyof typeof CLES_ETAPE;
/**
 * Les formes qu'une étape peut prendre, telles que la lecture les connaît : la description que Claude lit pour écrire
 * un scénario (`src/mcp/outils-scenarios.ts`) doit les dire toutes, et `tests/mcp-outils-scenarios.test.ts` l'exige (la
 * livraison 7.5 du lot 7 avait appris `vers_mba` à la lecture sans le dire au modèle).
 */
export const FORMES_ETAPE: readonly string[] = Object.keys(CLES_ETAPE);

/** Le chemin d'un problème Zod, à la suite de celui de l'objet lu. */
function cheminDe(base: string, morceaux: ReadonlyArray<PropertyKey>): string {
  return morceaux.reduce<string>((c, m) => (typeof m === 'number' ? `${c}[${m}]` : `${c}.${String(m)}`), base);
}

/** Une phrase française par problème Zod : le message anglais de Zod n'est pas montrable à un client. */
function phraseZod(i: z.core.$ZodIssue): string {
  switch (i.code) {
    case 'unrecognized_keys': return `clé inconnue : ${i.keys.join(', ')}`;
    case 'too_big': return `trop long ou trop nombreux (${String(i.maximum)} au plus)`;
    case 'too_small': return 'vide';
    case 'invalid_type': return `type invalide (attendu : ${i.expected})`;
    case 'invalid_union': return 'forme inconnue';
    case 'invalid_value': return `valeur non admise (${i.values.map(String).join(', ')})`;
    case 'invalid_format': return 'format invalide';
    case 'invalid_key': return 'clé invalide';
    // Les seuls refus `custom` de ce fichier portent une phrase française (`LIEN_RECETTE`).
    case 'custom': return i.message;
    default: return 'valeur invalide';
  }
}

function lireAvec<T>(schema: z.ZodType<T>, brut: unknown, chemin: string): Lu<T> {
  const r = schema.safeParse(brut);
  if (r.success) return { ok: true, valeur: r.data };
  const i = r.error.issues[0]!;
  return refus(cheminDe(chemin, i.path), phraseZod(i));
}

interface Compte { etapes: number }

function lireBranches(brut: unknown, chemin: string, max: number, maxTexte: number, profondeur: number, compte: Compte): Lu<Branche[]> {
  if (!Array.isArray(brut)) return refus(chemin, 'une liste attendue');
  if (brut.length > max) return refus(chemin, `${max} au plus`);
  const vus = new Set<string>();
  const sortie: Branche[] = [];
  for (const [i, b] of brut.entries()) {
    const ici = `${chemin}[${i}]`;
    const lu = lireAvec(BRANCHE, b, ici);
    if (!lu.ok) return lu;
    const texte = lu.valeur.texte.trim();
    if (texte === '') return refus(`${ici}.texte`, 'vide');
    if (texte.length > maxTexte) return refus(`${ici}.texte`, `${maxTexte} caractères au plus`);
    if (vus.has(texte)) return refus(`${ici}.texte`, `« ${texte} » figure deux fois`);
    vus.add(texte);
    const suite = lireEtape(lu.valeur.suite, `${ici}.suite`, profondeur + 1, compte);
    if (!suite.ok) return suite;
    sortie.push({ texte, suite: suite.valeur });
  }
  return { ok: true, valeur: sortie };
}

/** Les lignes du menu d'une Question : titre exigé et distinct, description facultative, une suite chacune. */
function lireLignes(brut: unknown, chemin: string, profondeur: number, compte: Compte): Lu<LigneMenu[]> {
  if (!Array.isArray(brut)) return refus(chemin, 'une liste attendue');
  if (brut.length > LIGNES_MENU_MAX) return refus(chemin, `${LIGNES_MENU_MAX} lignes au plus`);
  const vus = new Set<string>();
  const sortie: LigneMenu[] = [];
  for (const [i, l] of brut.entries()) {
    const ici = `${chemin}[${i}]`;
    const lu = lireAvec(LIGNE, l, ici);
    if (!lu.ok) return lu;
    const titre = lu.valeur.titre.trim();
    if (titre === '') return refus(`${ici}.titre`, 'vide');
    if (titre.length > TITRE_LIGNE_MAX) return refus(`${ici}.titre`, `${TITRE_LIGNE_MAX} caractères au plus`);
    if (vus.has(titre)) return refus(`${ici}.titre`, `« ${titre} » figure deux fois`);
    vus.add(titre);
    const description = (lu.valeur.description ?? '').trim();
    if (description.length > DESCRIPTION_LIGNE_MAX) return refus(`${ici}.description`, `${DESCRIPTION_LIGNE_MAX} caractères au plus`);
    const suite = lireEtape(lu.valeur.suite, `${ici}.suite`, profondeur + 1, compte);
    if (!suite.ok) return suite;
    sortie.push({ titre, ...(description !== '' ? { description } : {}), suite: suite.valeur });
  }
  return { ok: true, valeur: sortie };
}

/**
 * Une Question : la question, son menu, ses suites. Chaque combinaison que le moteur ne jouerait pas est refusée avec
 * son chemin : un bouton ou un choix à ranger sans menu, `suite` avec menu, une échéance ou une attente de fichier sans sa
 * suite, et l'inverse.
 */
function lireQuestion(
  objet: Record<string, unknown>, chemin: string, profondeur: number, compte: Compte,
  lireSiPresente: (cle: string) => Lu<Etape | undefined>,
): Lu<Etape> {
  const q = lireAvec(QUESTION, objet.question, `${chemin}.question`);
  if (!q.ok) return q;
  const { texte, champ, bouton, ranger_choix: ranger, fichiers_attendus: fichiers, sans_reponse_apres: echeance } = q.valeur;
  if (texte.trim() === '') return refus(`${chemin}.question.texte`, 'vide');
  if (texte.length > TEXTE_QUESTION_MAX) return refus(`${chemin}.question.texte`, `${TEXTE_QUESTION_MAX} caractères au plus`);
  if (echeance && echeance.valeur * UNIT_MS[echeance.unite] > WAIT_MAX_MS) {
    return refus(`${chemin}.question.sans_reponse_apres`, `${ECHEANCE_MAX_JOURS} jours au plus`);
  }
  if (ranger === true && champ === undefined) return refus(`${chemin}.question.ranger_choix`, 'ranger le choix demande « champ »');
  const etape: EtapeQuestion = {
    question: {
      texte, ...(champ ? { champ } : {}), ...(bouton ? { bouton } : {}), ...(ranger === true ? { ranger_choix: true as const } : {}),
      // Dans l'ordre de la console, chacun une fois : deux recettes qui attendent la même chose ont la même empreinte.
      ...(fichiers ? { fichiers_attendus: GENRES_PIECE.filter((g) => fichiers.includes(g)) } : {}),
      ...(echeance ? { sans_reponse_apres: echeance } : {}),
    },
  };
  if (objet.menu !== undefined) {
    const m = lireLignes(objet.menu, `${chemin}.menu`, profondeur, compte);
    if (!m.ok) return m;
    if (m.valeur.length > 0) etape.menu = m.valeur;
  }
  if (etape.menu) {
    if (objet.suite !== undefined) return refus(`${chemin}.suite`, 'avec un menu, les suites sont ses lignes et « autre_reponse » (la réponse écrite)');
    const autre = lireSiPresente('autre_reponse');
    if (!autre.ok) return autre;
    if (autre.valeur) etape.autre_reponse = autre.valeur;
  } else {
    if (bouton !== undefined) return refus(`${chemin}.question.bouton`, 'sans menu, pas de bouton : il ouvre la liste des lignes');
    if (ranger === true) return refus(`${chemin}.question.ranger_choix`, 'sans menu, il n’y a pas de choix à ranger');
    if (objet.autre_reponse !== undefined) return refus(`${chemin}.autre_reponse`, 'sans menu, la réponse écrite va dans « suite »');
    const suite = lireSiPresente('suite');
    if (!suite.ok) return suite;
    if (suite.valeur) etape.suite = suite.valeur;
  }
  if (fichiers && objet.fichier_recu === undefined) {
    return refus(`${chemin}.fichier_recu`, 'une question qui attend un fichier demande la suite du fichier reçu, au besoin l’équipe ({ "humain": {} })');
  }
  if (!fichiers && objet.fichier_recu !== undefined) {
    return refus(`${chemin}.fichier_recu`, 'sans « question.fichiers_attendus », la question n’attend aucun fichier : rien ne mène ici');
  }
  const recu = lireSiPresente('fichier_recu');
  if (!recu.ok) return recu;
  if (recu.valeur) etape.fichier_recu = recu.valeur;
  if (echeance && objet.sans_reponse === undefined) {
    return refus(`${chemin}.sans_reponse`, 'une échéance demande sa suite : une relance, ou l’équipe ({ "humain": {} })');
  }
  if (!echeance && objet.sans_reponse !== undefined) {
    return refus(`${chemin}.sans_reponse`, 'sans « question.sans_reponse_apres », la question attend sans échéance : rien ne mène ici');
  }
  const sans = lireSiPresente('sans_reponse');
  if (!sans.ok) return sans;
  if (sans.valeur) etape.sans_reponse = sans.valeur;
  return { ok: true, valeur: etape };
}

/**
 * Une Attente : un délai entier (59 secondes au plus en secondes, comme le panneau), une date murale réelle, ou les
 * heures ouvrées ; 30 jours au plus. Une seule des trois formes, chacune lue par son schéma pour que le refus dise où.
 */
function lireAttente(brut: unknown, chemin: string): Lu<Attente> {
  if (brut === null || typeof brut !== 'object' || Array.isArray(brut)) {
    return refus(chemin, 'une attente attendue : { "valeur", "unite" }, { "date" } ou { "heures_ouvrees": true }');
  }
  const o = brut as Record<string, unknown>;
  if ('date' in o) {
    const d = lireAvec(ATTENTE_DATE, o, chemin);
    if (!d.ok) return d;
    // Une date que le calendrier n'a pas (un 31 avril, 24:00) : `Date` la reporterait au lendemain, en silence.
    const instant = new Date(`${d.valeur.date}:00Z`);
    if (Number.isNaN(instant.getTime()) || instant.toISOString().slice(0, 16) !== d.valeur.date) return refus(`${chemin}.date`, 'une date qui n’existe pas');
    return { ok: true, valeur: { date: d.valeur.date } };
  }
  if ('heures_ouvrees' in o) {
    const h = lireAvec(ATTENTE_OUVERTURE, o, chemin);
    return h.ok ? { ok: true, valeur: { heures_ouvrees: true } } : h;
  }
  if (!('valeur' in o) && !('unite' in o)) {
    return refus(chemin, 'une attente attendue : { "valeur", "unite" }, { "date" } ou { "heures_ouvrees": true }');
  }
  const a = lireAvec(ATTENTE_DELAI, o, chemin);
  if (!a.ok) return a;
  const { valeur, unite } = a.valeur;
  if (unite === 'seconds' && valeur > SECONDES_ATTENTE_MAX) {
    return refus(`${chemin}.valeur`, `${SECONDES_ATTENTE_MAX} secondes au plus : au-delà, des minutes`);
  }
  if (valeur * UNIT_MS[unite] > WAIT_MAX_MS) return refus(chemin, `${ATTENTE_MAX_JOURS} jours au plus`);
  return { ok: true, valeur: { valeur, unite } };
}

/** Un Formulaire : son identifiant, son texte d'accroche et le libellé de son bouton, rognés et bornés. */
function lireFormulaire(brut: unknown, chemin: string): Lu<EtapeFormulaire['formulaire']> {
  const f = lireAvec(FORMULAIRE, brut, chemin);
  if (!f.ok) return f;
  const lu: EtapeFormulaire['formulaire'] = { formulaire_id: f.valeur.formulaire_id };
  if (f.valeur.texte !== undefined) {
    const texte = f.valeur.texte.trim();
    if (texte === '') return refus(`${chemin}.texte`, 'vide : sans texte, l’accroche est « Formulaire : <nom du formulaire> »');
    if (texte.length > TEXTE_FORMULAIRE_MAX) return refus(`${chemin}.texte`, `${TEXTE_FORMULAIRE_MAX} caractères au plus`);
    lu.texte = texte;
  }
  if (f.valeur.bouton !== undefined) {
    const bouton = f.valeur.bouton.trim();
    if (bouton === '') return refus(`${chemin}.bouton`, 'vide : sans libellé, le bouton dit « Envoyer »');
    if (bouton.length > BOUTON_FORMULAIRE_MAX) return refus(`${chemin}.bouton`, `${BOUTON_FORMULAIRE_MAX} caractères au plus`);
    lu.bouton = bouton;
  }
  return { ok: true, valeur: lu };
}

/**
 * « Extraire du JSON » : la source, et de 1 à 20 lignes, chacune un chemin lisible (ou vide, le JSON entier) et sa cible.
 * `prendre: "valeur"`, le défaut, ne s'écrit pas : la forme rendue est celle que la relecture redonnera.
 */
function lireExtraire(brut: unknown, chemin: string): Lu<EtapeExtraire['extraire']> {
  const x = lireAvec(EXTRAIRE, brut, chemin);
  if (!x.ok) return x;
  const { source, lignes: brutes } = x.valeur;
  if (brutes.length === 0) return refus(`${chemin}.lignes`, 'vide');
  if (brutes.length > LIGNES_EXTRACTION_MAX) return refus(`${chemin}.lignes`, `${LIGNES_EXTRACTION_MAX} lignes au plus`);
  const lignes: LigneExtraire[] = [];
  for (const [i, b] of brutes.entries()) {
    const ici = `${chemin}.lignes[${i}]`;
    const l = lireAvec(LIGNE_EXTRAIRE, b, ici);
    if (!l.ok) return l;
    if (l.valeur.chemin !== '' && !cheminValide(l.valeur.chemin)) {
      return refus(`${ici}.chemin`, 'un chemin illisible : des clés et des rangs, comme commande.statut, articles[0].nom ou articles[-1] ; vide pour le JSON entier');
    }
    lignes.push({ chemin: l.valeur.chemin, champ: l.valeur.champ, ...(l.valeur.prendre === 'nombre' ? { prendre: 'nombre' as const } : {}) });
  }
  return { ok: true, valeur: { source, lignes } };
}

/**
 * Un E-mail (7g-8) : sa boîte, son modèle, et de 1 à 3 destinataires distincts, chacun une adresse valide ou un champ.
 * L'adresse est rognée : c'est ce que le moteur envoie (`adressesDestinataires`), et la forme que la relecture redonnera.
 */
function lireEmail(brut: unknown, chemin: string): Lu<EtapeEmail['email']> {
  const e = lireAvec(EMAIL, brut, chemin);
  if (!e.ok) return e;
  const brutes = e.valeur.destinataires;
  if (brutes.length === 0) return refus(`${chemin}.destinataires`, 'vide : au moins un destinataire');
  if (brutes.length > DESTINATAIRES_EMAIL_MAX) return refus(`${chemin}.destinataires`, `${DESTINATAIRES_EMAIL_MAX} destinataires au plus`);
  const destinataires: DestinataireEmail[] = [];
  const vus = new Set<string>();
  for (const [i, b] of brutes.entries()) {
    const ici = `${chemin}.destinataires[${i}]`;
    const d = lireAvec(DESTINATAIRE, b, ici);
    if (!d.ok) return d;
    if ('adresse' in d.valeur && !z.email().safeParse(d.valeur.adresse).success) return refus(`${ici}.adresse`, 'une adresse e-mail invalide');
    const cle = 'adresse' in d.valeur ? `a:${d.valeur.adresse.toLowerCase()}` : `c:${d.valeur.champ}`;
    if (vus.has(cle)) return refus(ici, 'deux fois le même destinataire');
    vus.add(cle);
    destinataires.push(d.valeur);
  }
  return { ok: true, valeur: { boite: e.valeur.boite, modele: e.valeur.modele, destinataires } };
}

/** Une Fonction JS (7g-8) : un code qui n'est pas blanc (le moteur ne joue pas un bloc sans code), gardé tel quel. */
function lireFonctionJs(brut: unknown, chemin: string): Lu<EtapeFonctionJs['fonction_js']> {
  const f = lireAvec(FONCTION_JS, brut, chemin);
  if (!f.ok) return f;
  if (f.valeur.code.trim() === '') return refus(`${chemin}.code`, 'vide : le corps d’une fonction qui fait return');
  return { ok: true, valeur: { code: f.valeur.code, source: f.valeur.source, champ: f.valeur.champ } };
}

/** Une date d'une condition (`now`, ou une heure murale qui existe au calendrier), lue comme celle d'une Attente. */
function dateDeCondition(v: string | undefined, chemin: string): RefusRecette | null {
  if (v === undefined || !DATE_CONDITION.test(v)) return refus(chemin, '« now » ou une date AAAA-MM-JJTHH:MM attendue');
  if (v === 'now') return null;
  const instant = new Date(`${v}:00Z`);
  return Number.isNaN(instant.getTime()) || instant.toISOString().slice(0, 16) !== v ? refus(chemin, 'une date qui n’existe pas') : null;
}

/**
 * Une condition sur un champ (7g-9) : sa forme seule, l'opérateur et ce qu'il demande (une valeur, une date, une durée, une
 * liste). Le type du champ, qui décide des opérateurs que le panneau propose, se juge à la compilation (`compilerCondition`).
 * Une valeur ne se rogne pas : le moteur compare la valeur telle quelle (`matchStringOp`).
 */
function lireClauseChamp(c: z.infer<typeof CLAUSE_CHAMP>, chemin: string): Lu<ClauseCondition> {
  const { champ, operateur: op, valeur, valeurs, duree } = c;
  const sans = (cles: ReadonlyArray<'valeur' | 'valeurs' | 'duree'>): RefusRecette | null => {
    const de = cles.find((k) => c[k] !== undefined);
    return de === undefined ? null : refus(`${chemin}.${de}`, `sans objet avec l’opérateur « ${op} »`);
  };
  if (champ.startsWith('systeme:')) {
    if (champ === CHAMP_PAYS) {
      if (op !== 'is_one_of') return refus(`${chemin}.operateur`, 'valeur non admise (is_one_of)');
      const r = sans(['valeur', 'duree']);
      if (r) return r;
      if (valeurs === undefined || valeurs.length === 0) return refus(`${chemin}.valeurs`, 'vide : au moins un pays, son code à deux lettres (FR)');
      if (valeurs.some((p) => !/^[A-Z]{2}$/.test(p))) return refus(`${chemin}.valeurs`, 'un code pays à deux lettres majuscules (FR, BE)');
      if (new Set(valeurs).size !== valeurs.length) return refus(`${chemin}.valeurs`, 'un pays figure deux fois');
      return { ok: true, valeur: { champ, operateur: op, valeurs } };
    }
    if (champ === CHAMP_LANGUE) {
      if (!(OPERATEURS_LANGUE as readonly string[]).includes(op)) return refus(`${chemin}.operateur`, `valeur non admise (${OPERATEURS_LANGUE.join(', ')})`);
      const r = sans(['valeurs', 'duree']);
      if (r) return r;
      if (op === 'empty' || op === 'not_empty') return sans(['valeur']) ?? { ok: true, valeur: { champ, operateur: op } };
      if (valeur === undefined || !/^[a-z]{2}$/.test(valeur)) return refus(`${chemin}.valeur`, 'un code de langue à deux lettres minuscules (en, es)');
      return { ok: true, valeur: { champ, operateur: op, valeur } };
    }
    if (champ === CHAMP_STATUT) {
      if (!(OPERATEURS_STATUT as readonly string[]).includes(op)) return refus(`${chemin}.operateur`, `valeur non admise (${OPERATEURS_STATUT.join(', ')})`);
      const r = sans(['valeurs', 'duree']);
      if (r) return r;
      if (valeur === undefined || !(STATUTS_CONVERSATION as readonly string[]).includes(valeur)) return refus(`${chemin}.valeur`, `un statut de l’Inbox attendu : ${STATUTS_CONVERSATION.join(', ')}`);
      return { ok: true, valeur: { champ, operateur: op, valeur } };
    }
    if (champ !== CHAMP_DERNIER_MESSAGE) return refus(`${chemin}.champ`, `champ système inconnu (${CHAMP_DERNIER_MESSAGE}, ${CHAMP_LANGUE}, ${CHAMP_PAYS}, ${CHAMP_STATUT})`);
    if (!(OPERATEURS_DATE as readonly string[]).includes(op)) return refus(`${chemin}.operateur`, `valeur non admise (${OPERATEURS_DATE.join(', ')})`);
  }
  if (!OPERATEURS_CHAMP.includes(op)) return refus(`${chemin}.operateur`, `valeur non admise (${OPERATEURS_CHAMP.join(', ')})`);
  if (valeurs !== undefined) return refus(`${chemin}.valeurs`, `sans objet avec l’opérateur « ${op} »`);
  if (op === 'before' || op === 'after') {
    const r = sans(['duree']) ?? dateDeCondition(valeur, `${chemin}.valeur`);
    return r ?? { ok: true, valeur: { champ, operateur: op, valeur: valeur! } };
  }
  if (op === 'older_than' || op === 'newer_than') {
    const r = sans(['valeur']);
    if (r) return r;
    if (duree === undefined) return refus(`${chemin}.duree`, 'une durée attendue : { "valeur", "unite" }');
    if (duree.valeur * UNIT_MS[duree.unite] > DUREE_CONDITION_MAX_JOURS * UNIT_MS.days) return refus(`${chemin}.duree`, `${DUREE_CONDITION_MAX_JOURS} jours au plus`);
    return { ok: true, valeur: { champ, operateur: op, duree: { valeur: duree.valeur, unite: duree.unite } } };
  }
  if (duree !== undefined) return refus(`${chemin}.duree`, `sans objet avec l’opérateur « ${op} »`);
  if (op === 'empty' || op === 'not_empty' || op === 'is_true' || op === 'is_false') return sans(['valeur']) ?? { ok: true, valeur: { champ, operateur: op } };
  // contains, not_contains, eq, neq, lt, lte, gt, gte : une valeur. Vide, le moteur ne contraindrait rien (tout le monde
  // passerait) : refusée. Les comparaisons de nombre en demandent un.
  if (valeur === undefined || valeur.trim() === '') return refus(`${chemin}.valeur`, 'vide : la valeur à comparer');
  if (op !== 'eq' && op !== 'contains' && op !== 'not_contains' && !Number.isFinite(Number(valeur))) return refus(`${chemin}.valeur`, 'un nombre attendu');
  return { ok: true, valeur: { champ, operateur: op, valeur } };
}

/** Une condition du bloc Condition (7g-9) : une seule forme, lue par son schéma. Le consentement est refusé en clair. */
function lireClause(brut: unknown, chemin: string): Lu<ClauseCondition> {
  if (brut === null || typeof brut !== 'object' || Array.isArray(brut)) return refus(chemin, 'une condition attendue');
  const o = brut as Record<string, unknown>;
  if ('consentement' in o || 'optin' in o) {
    return refus(chemin, 'le consentement n’entre jamais dans une recette : une condition sur lui se règle dans la console');
  }
  const formes = (Object.keys(FORMES_CLAUSE) as Array<keyof typeof FORMES_CLAUSE>).filter((f) => f in o);
  if (formes.length !== 1) return refus(chemin, `exactement une forme attendue parmi ${Object.keys(FORMES_CLAUSE).join(', ')}`);
  const forme = formes[0]!;
  if (forme === 'champ') {
    const c = lireAvec(CLAUSE_CHAMP, o, chemin);
    return c.ok ? lireClauseChamp(c.valeur, chemin) : c;
  }
  if (forme === 'analyse') {
    const a = lireAvec(CLAUSE_ANALYSE, o, chemin);
    if (!a.ok) return a;
    const sansValeur = a.valeur.operateur === 'empty' || a.valeur.operateur === 'not_empty' || a.valeur.operateur === 'is_true' || a.valeur.operateur === 'is_false';
    if (sansValeur && a.valeur.valeur !== undefined) return refus(`${chemin}.valeur`, `sans objet avec l’opérateur « ${a.valeur.operateur} »`);
    // La lecture des filtres d'analyse (la liste des contacts, une campagne, le moteur) : la valeur rendue est la sienne.
    const f = lireFiltreFiche(a.valeur.analyse, a.valeur.operateur, a.valeur.valeur ?? '');
    if (!f.ok) return refus(chemin, f.raison);
    return { ok: true, valeur: { analyse: f.filtre.cle, operateur: f.filtre.op, ...(f.filtre.valeur !== '' ? { valeur: f.filtre.valeur } : {}) } };
  }
  if (forme === 'etiquette') {
    const e = lireAvec(CLAUSE_ETIQUETTE, o, chemin);
    if (!e.ok) return e;
    if (e.valeur.etiquette.trim() !== e.valeur.etiquette) return refus(`${chemin}.etiquette`, 'sans espace aux bords : une étiquette se pose rognée');
    return e;
  }
  if (forme === 'jour') {
    const j = lireAvec(CLAUSE_JOUR, o, chemin);
    if (!j.ok) return j;
    if ((j.valeur.jour === 'is_one_of') !== (j.valeur.jours !== undefined)) {
      return refus(`${chemin}.jours`, 'avec « is_one_of » seulement : les jours, de 0 (dimanche) à 6 (samedi)');
    }
    if (j.valeur.jours && new Set(j.valeur.jours).size !== j.valeur.jours.length) return refus(`${chemin}.jours`, 'un jour figure deux fois');
    return j;
  }
  return lireAvec<ClauseCondition>(FORMES_CLAUSE[forme] as z.ZodType<ClauseCondition>, o, chemin);
}

/**
 * Une Condition (7g-9) : de 1 à 10 familles, chacune son nom facultatif (rogné, 40 caractères), ses conditions (ET, le
 * défaut qui ne s'écrit pas, ou OU) et sa suite facultative ; puis `sinon`.
 */
function lireCondition(
  objet: Record<string, unknown>, chemin: string, profondeur: number, compte: Compte,
  lireSiPresente: (cle: string) => Lu<Etape | undefined>,
): Lu<Etape> {
  const brutes = objet.condition;
  if (!Array.isArray(brutes)) return refus(`${chemin}.condition`, 'une liste de familles attendue');
  if (brutes.length === 0) return refus(`${chemin}.condition`, 'vide : au moins une famille');
  if (brutes.length > FAMILLES_CONDITION_MAX) return refus(`${chemin}.condition`, `${FAMILLES_CONDITION_MAX} familles au plus`);
  const familles: FamilleCondition[] = [];
  for (const [i, b] of brutes.entries()) {
    const ici = `${chemin}.condition[${i}]`;
    const f = lireAvec(FAMILLE, b, ici);
    if (!f.ok) return f;
    const famille: FamilleCondition = { clauses: [] };
    if (f.valeur.nom !== undefined) {
      const nom = f.valeur.nom.trim();
      if (nom === '') return refus(`${ici}.nom`, 'vide : sans nom, la famille s’appelle « Si réunie » ou « Famille N »');
      if (nom.length > NOM_FAMILLE_MAX) return refus(`${ici}.nom`, `${NOM_FAMILLE_MAX} caractères au plus`);
      famille.nom = nom;
    }
    if (f.valeur.combiner === 'any') famille.combiner = 'any';
    for (const [j, c] of f.valeur.clauses.entries()) {
      const lu = lireClause(c, `${ici}.clauses[${j}]`);
      if (!lu.ok) return lu;
      famille.clauses.push(lu.valeur);
    }
    if (f.valeur.suite !== undefined) {
      const suite = lireEtape(f.valeur.suite, `${ici}.suite`, profondeur + 1, compte);
      if (!suite.ok) return suite;
      famille.suite = suite.valeur;
    }
    familles.push(famille);
  }
  const etape: EtapeCondition = { condition: familles };
  const sinon = lireSiPresente('sinon');
  if (!sinon.ok) return sinon;
  if (sinon.valeur) etape.sinon = sinon.valeur;
  return { ok: true, valeur: etape };
}

/**
 * Un agent IA et, depuis la 7g-9, les suites de ses sorties : `sorties` (les règles d'arrêt suivies, chacune une fois)
 * dit que le câblage est celui de la console ; une sortie de la plateforme (`si_humain`…) ne se donne qu'avec lui, pour
 * que personne ne croie garder les fins silencieuses d'avant en n'en donnant qu'une.
 */
function lireAgent(
  objet: Record<string, unknown>, chemin: string, profondeur: number, compte: Compte,
  lireSiPresente: (cle: string) => Lu<Etape | undefined>,
): Lu<Etape> {
  const a = lireAvec(AGENT, objet.agent, `${chemin}.agent`);
  if (!a.ok) return a;
  const etape: EtapeAgent = { agent: a.valeur };
  if (objet.sorties === undefined) {
    const donnee = SORTIES_RESERVEES_AGENT.find((s) => objet[s.cle] !== undefined);
    if (donnee) {
      return refus(`${chemin}.sorties`, `avec « ${donnee.cle} », donnez aussi « sorties » (les règles d’arrêt suivies, même vide) : `
        + 'les sorties non données ne mènent alors nulle part, comme dans la console');
    }
    return { ok: true, valeur: etape };
  }
  if (!Array.isArray(objet.sorties)) return refus(`${chemin}.sorties`, 'une liste attendue');
  if (objet.sorties.length > SORTIES_AGENT_MAX) return refus(`${chemin}.sorties`, `${SORTIES_AGENT_MAX} au plus`);
  const sorties: SortieRegle[] = [];
  const vus = new Set<string>();
  for (const [i, b] of objet.sorties.entries()) {
    const ici = `${chemin}.sorties[${i}]`;
    const s = lireAvec(SORTIE_REGLE, b, ici);
    if (!s.ok) return s;
    const reservee = SORTIES_RESERVEES_AGENT.find((r) => r.code === s.valeur.code);
    if (reservee) return refus(`${ici}.code`, `« ${s.valeur.code} » est une sortie de la plateforme : sa suite est « ${reservee.cle} »`);
    if (vus.has(s.valeur.code)) return refus(`${ici}.code`, `« ${s.valeur.code} » figure deux fois`);
    vus.add(s.valeur.code);
    const suite = lireEtape(s.valeur.suite, `${ici}.suite`, profondeur + 1, compte);
    if (!suite.ok) return suite;
    sorties.push({ code: s.valeur.code, suite: suite.valeur });
  }
  etape.sorties = sorties;
  for (const r of SORTIES_RESERVEES_AGENT) {
    const s = lireSiPresente(r.cle);
    if (!s.ok) return s;
    if (s.valeur) etape[r.cle] = s.valeur;
  }
  return { ok: true, valeur: etape };
}

/** Une opération, ses listes sans doublon : la forme rendue est celle que la relecture redonnera. */
function operationPropre(o: z.infer<typeof OPERATION>): Operation {
  if ('retirer_etiquettes' in o) return { retirer_etiquettes: [...new Set(o.retirer_etiquettes)] };
  if ('vider_champs' in o) return { vider_champs: [...new Set(o.vider_champs)] };
  if ('ecrire_sheet' in o) return { ecrire_sheet: ecritureSheetPropre(o.ecrire_sheet) };
  return o;
}

/**
 * Une écriture dans Google Sheets telle que la relecture la redonnera (`reglageSheets`) : le mode par défaut posé, un
 * en-tête présent deux fois réduit à sa première colonne, et les colonnes de repérage (téléphone, espace) retirées de la
 * liste, que le moteur écrit toujours lui-même.
 */
function ecritureSheetPropre(e: z.infer<typeof ECRITURE_SHEET>): EcritureSheetRecette {
  const vus = new Set([e.colonne_telephone, ...(e.colonne_espace !== undefined ? [e.colonne_espace] : [])]);
  const colonnes: ColonneSheetRecette[] = [];
  for (const c of e.colonnes) {
    if (vus.has(c.entete)) continue;
    vus.add(c.entete);
    colonnes.push(c);
  }
  return {
    sheet: e.sheet, onglet: e.onglet, mode: e.mode ?? 'mettre_a_jour_ou_ajouter', colonne_telephone: e.colonne_telephone,
    ...(e.colonne_espace !== undefined ? { colonne_espace: e.colonne_espace } : {}), colonnes,
  };
}

/**
 * Le contenu d'un message RCS : texte, image, boutons (chacun jugé par `rcsSuggestionSchema`, plus bas). L'image se juge
 * comme celle d'une carte de la bibliothèque (`rcsCardSchema` : `url()`), en https : une adresse que l'envoi refuserait
 * (`https://:80/x`) est refusée à l'écriture.
 */
const RCS = z.object({
  texte: z.string(),
  image: z.string().trim().max(RCS_IMAGE_URL_MAX).url().regex(/^https:\/\//).optional(),
  boutons: z.array(z.unknown()).optional(),
}).strict();

/**
 * Le contenu d'un message RCS, jugé comme la bibliothèque le juge : le texte (2 000 avec une image), chaque bouton par
 * `rcsSuggestionSchema` (son `postbackData` est facultatif ici, et retiré : l'envoi le renumérote), 4 boutons avec une
 * image ; deux boutons Réponse distincts, puisqu'une suite désigne le sien par son texte. Exportée : la relecture d'un
 * bloc de la console passe par elle, pour ne rendre qu'une forme que l'écriture accepterait.
 */
export function lireContenuRcs(brut: unknown, chemin: string): Lu<EtapeRcs['rcs']> {
  const r = lireAvec(RCS, brut, chemin);
  if (!r.ok) return r;
  const texte = r.valeur.texte.trim();
  const image = r.valeur.image;
  if (texte === '') return refus(`${chemin}.texte`, 'vide');
  const maxTexte = image ? RCS_TEXTE_AVEC_IMAGE_MAX : RCS_TEXTE_RECETTE_MAX;
  if (texte.length > maxTexte) return refus(`${chemin}.texte`, `${maxTexte} caractères au plus${image ? ' avec une image' : ''}`);
  const bruts = r.valeur.boutons ?? [];
  const maxBoutons = image ? RCS_BOUTONS_AVEC_IMAGE_MAX : RCS_BOUTONS_MAX;
  if (bruts.length > maxBoutons) return refus(`${chemin}.boutons`, `${maxBoutons} boutons au plus${image ? ' avec une image' : ''}`);
  const boutons: BoutonRcs[] = [];
  const reponses = new Set<string>();
  for (const [i, b] of bruts.entries()) {
    const ici = `${chemin}.boutons[${i}]`;
    if (b === null || typeof b !== 'object' || Array.isArray(b)) return refus(ici, 'un bouton attendu');
    const lu = lireAvec(rcsSuggestionSchema, { postbackData: 'bouton', ...(b as Record<string, unknown>) }, ici);
    if (!lu.ok) return lu;
    const { postbackData: _p, ...bouton } = lu.valeur;
    if (bouton.text.trim() === '') return refus(`${ici}.text`, 'vide');
    if (bouton.kind === 'reply') {
      const t = bouton.text.trim();
      if (reponses.has(t)) return refus(`${ici}.text`, `le bouton Réponse « ${t} » figure deux fois`);
      reponses.add(t);
    }
    boutons.push(bouton as BoutonRcs);
  }
  return { ok: true, valeur: { texte, ...(image ? { image } : {}), ...(boutons.length > 0 ? { boutons } : {}) } };
}

/**
 * Un message RCS (livraison 7.7) : son contenu, une suite par bouton Réponse (chacun la sienne, rangées dans l'ordre des
 * boutons : la recette relue est la même), « Non joignable » et « Envoyé ».
 */
function lireRcs(
  objet: Record<string, unknown>, chemin: string, profondeur: number, compte: Compte,
  lireSiPresente: (cle: string) => Lu<Etape | undefined>,
): Lu<Etape> {
  const c = lireContenuRcs(objet.rcs, `${chemin}.rcs`);
  if (!c.ok) return c;
  const etape: EtapeRcs = { rcs: c.valeur };
  const textes = (c.valeur.boutons ?? []).flatMap((b) => (b.kind === 'reply' ? [b.text.trim()] : []));
  if (objet.reponses !== undefined) {
    const r = lireBranches(objet.reponses, `${chemin}.reponses`, RCS_BOUTONS_MAX, RCS_LIBELLE_MAX, profondeur, compte);
    if (!r.ok) return r;
    for (const [i, b] of r.valeur.entries()) {
      if (!textes.includes(b.texte)) {
        return refus(`${chemin}.reponses[${i}].texte`, `« ${b.texte} » n’est pas un bouton Réponse du message${textes.length > 0 ? ` (${textes.map((t) => `« ${t} »`).join(', ')})` : ' (il n’en a aucun)'}`);
      }
    }
    if (r.valeur.length > 0) etape.reponses = [...r.valeur].sort((a, b) => textes.indexOf(a.texte) - textes.indexOf(b.texte));
  }
  const sans = textes.find((t) => !etape.reponses?.some((b) => b.texte === t));
  if (sans !== undefined) {
    return refus(`${chemin}.reponses`, `le bouton Réponse « ${sans} » n’a pas de suite : donnez-la dans « reponses » (au besoin { "humain": {} })`);
  }
  const injoignable = lireSiPresente('si_injoignable');
  if (!injoignable.ok) return injoignable;
  if (injoignable.valeur) etape.si_injoignable = injoignable.valeur;
  const suite = lireSiPresente('suite');
  if (!suite.ok) return suite;
  if (suite.valeur) etape.suite = suite.valeur;
  return { ok: true, valeur: etape };
}

function lireEtape(brut: unknown, chemin: string, profondeur: number, compte: Compte): Lu<Etape> {
  if (profondeur > PROFONDEUR_MAX_RECETTE) return refus(chemin, `profondeur de ${PROFONDEUR_MAX_RECETTE} étapes au plus`);
  if ((compte.etapes += 1) > MAX_NODES) return refus(chemin, `${MAX_NODES} étapes au plus`);
  if (brut === null || typeof brut !== 'object' || Array.isArray(brut)) return refus(chemin, 'une étape attendue');
  const objet = brut as Record<string, unknown>;
  const formes = (Object.keys(CLES_ETAPE) as Forme[]).filter((f) => f in objet);
  if (formes.length !== 1) {
    return refus(chemin, `exactement une forme attendue parmi ${FORMES_ETAPE.join(', ')}`);
  }
  const forme = formes[0]!;
  const permises: readonly string[] = CLES_ETAPE[forme];
  const inconnue = Object.keys(objet).find((k) => !permises.includes(k));
  if (inconnue !== undefined) return refus(chemin, `clé inconnue : ${inconnue}`);
  const lireSiPresente = (cle: string): Lu<Etape | undefined> =>
    objet[cle] === undefined ? { ok: true, valeur: undefined } : lireEtape(objet[cle], `${chemin}.${cle}`, profondeur + 1, compte);

  if (forme === 'agent') return lireAgent(objet, chemin, profondeur, compte, lireSiPresente);
  if (forme === 'condition') return lireCondition(objet, chemin, profondeur, compte, lireSiPresente);
  if (forme === 'humain') {
    const h = lireAvec(HUMAIN, objet.humain, `${chemin}.humain`);
    if (!h.ok) return h;
    // En minuscules : la base rend les identifiants ainsi, et un uuid en majuscules désigne le même membre.
    const membre = h.valeur.membre?.toLowerCase();
    const groupe = h.valeur.groupe?.toLowerCase();
    if (membre !== undefined && groupe !== undefined) return refus(`${chemin}.humain`, 'une personne (membre) OU un groupe (groupe), jamais les deux');
    return { ok: true, valeur: { humain: { ...(membre !== undefined ? { membre } : {}), ...(groupe !== undefined ? { groupe } : {}) } } };
  }
  if (forme === 'vers_mba') {
    const v = lireAvec(VERS_MBA, objet.vers_mba, `${chemin}.vers_mba`);
    if (!v.ok) return v;
    return { ok: true, valeur: { vers_mba: {} } };
  }
  if (forme === 'rcs') return lireRcs(objet, chemin, profondeur, compte, lireSiPresente);
  if (forme === 'question') return lireQuestion(objet, chemin, profondeur, compte, lireSiPresente);
  if (forme === 'action') {
    if (!Array.isArray(objet.action)) return refus(`${chemin}.action`, 'une liste d’opérations attendue');
    if (objet.action.length === 0) return refus(`${chemin}.action`, 'vide');
    if (objet.action.length > OPERATIONS_MAX) return refus(`${chemin}.action`, `${OPERATIONS_MAX} opérations au plus`);
    const operations: Operation[] = [];
    for (const [i, o] of objet.action.entries()) {
      const lu = lireAvec(OPERATION, o, `${chemin}.action[${i}]`);
      if (!lu.ok) return lu;
      operations.push(operationPropre(lu.valeur));
    }
    const suite = lireSiPresente('suite');
    if (!suite.ok) return suite;
    return { ok: true, valeur: { action: operations, ...(suite.valeur ? { suite: suite.valeur } : {}) } };
  }
  if (forme === 'attente') {
    const a = lireAttente(objet.attente, `${chemin}.attente`);
    if (!a.ok) return a;
    const suite = lireSiPresente('suite');
    if (!suite.ok) return suite;
    return { ok: true, valeur: { attente: a.valeur, ...(suite.valeur ? { suite: suite.valeur } : {}) } };
  }
  if (forme === 'formulaire') {
    const f = lireFormulaire(objet.formulaire, `${chemin}.formulaire`);
    if (!f.ok) return f;
    const etape: EtapeFormulaire = { formulaire: f.valeur };
    const rempli = lireSiPresente('si_rempli');
    if (!rempli.ok) return rempli;
    if (rempli.valeur) etape.si_rempli = rempli.valeur;
    const autre = lireSiPresente('autre_reponse');
    if (!autre.ok) return autre;
    if (autre.valeur) etape.autre_reponse = autre.valeur;
    return { ok: true, valeur: etape };
  }
  if (forme === 'extraire') {
    const x = lireExtraire(objet.extraire, `${chemin}.extraire`);
    if (!x.ok) return x;
    const suite = lireSiPresente('suite');
    if (!suite.ok) return suite;
    return { ok: true, valeur: { extraire: x.valeur, ...(suite.valeur ? { suite: suite.valeur } : {}) } };
  }
  if (forme === 'email') {
    const e = lireEmail(objet.email, `${chemin}.email`);
    if (!e.ok) return e;
    const suite = lireSiPresente('suite');
    if (!suite.ok) return suite;
    return { ok: true, valeur: { email: e.valeur, ...(suite.valeur ? { suite: suite.valeur } : {}) } };
  }
  if (forme === 'appel_api') {
    const a = lireAvec(APPEL_API, objet.appel_api, `${chemin}.appel_api`);
    if (!a.ok) return a;
    const suite = lireSiPresente('suite');
    if (!suite.ok) return suite;
    const appel = { appel_id: a.valeur.appel_id, ...(a.valeur.champ !== undefined ? { champ: a.valeur.champ } : {}) };
    return { ok: true, valeur: { appel_api: appel, ...(suite.valeur ? { suite: suite.valeur } : {}) } };
  }
  if (forme === 'fonction_js') {
    const f = lireFonctionJs(objet.fonction_js, `${chemin}.fonction_js`);
    if (!f.ok) return f;
    const suite = lireSiPresente('suite');
    if (!suite.ok) return suite;
    return { ok: true, valeur: { fonction_js: f.valeur, ...(suite.valeur ? { suite: suite.valeur } : {}) } };
  }
  if (forme === 'template') {
    const t = lireAvec(TEMPLATE, objet.template, `${chemin}.template`);
    if (!t.ok) return t;
    const etape: EtapeTemplate = { template: t.valeur };
    if (objet.boutons !== undefined) {
      const b = lireBranches(objet.boutons, `${chemin}.boutons`, MAX_BOUTONS_TEMPLATE, MAX_TEXTE_BOUTON_TEMPLATE, profondeur, compte);
      if (!b.ok) return b;
      if (b.valeur.length > 0) etape.boutons = b.valeur;
    }
    const autre = lireSiPresente('autre_reponse');
    if (!autre.ok) return autre;
    if (autre.valeur) etape.autre_reponse = autre.valeur;
    const echec = lireSiPresente('si_echec');
    if (!echec.ok) return echec;
    if (echec.valeur) etape.si_echec = echec.valeur;
    if (objet.si_clic !== undefined) {
      const c = lireBranches(objet.si_clic, `${chemin}.si_clic`, MAX_BOUTONS_TEMPLATE, MAX_TEXTE_BOUTON_TEMPLATE, profondeur, compte);
      if (!c.ok) return c;
      if (c.valeur.length > 0) etape.si_clic = c.valeur;
    }
    return { ok: true, valeur: etape };
  }

  const m = lireAvec(MESSAGE, objet.message, `${chemin}.message`);
  if (!m.ok) return m;
  const etape: EtapeMessage = {
    message: {
      texte: m.valeur.texte, ...(m.valeur.fichier ? { fichier: m.valeur.fichier } : {}), ...(m.valeur.lien ? { lien: m.valeur.lien } : {}),
    },
  };
  if (objet.reponses !== undefined) {
    const r = lireBranches(objet.reponses, `${chemin}.reponses`, MAX_REPONSES_RAPIDES, MAX_TEXTE_REPONSE_RAPIDE, profondeur, compte);
    if (!r.ok) return r;
    if (r.valeur.length > 0) etape.reponses = r.valeur;
  }
  // Meta envoie un bouton de lien OU des réponses rapides (deux messages interactifs distincts) : jamais les deux.
  if (etape.message.lien && etape.reponses) return refus(`${chemin}.reponses`, 'un message à bouton de lien n’a pas de réponses rapides : Meta envoie l’un ou l’autre');
  if (m.valeur.texte.trim() === '') return refus(`${chemin}.message.texte`, 'vide');
  // Meta borne le corps d'un interactif et la légende d'un fichier à 1 024 ; un texte simple à 4 096.
  const plafond = etape.reponses || etape.message.fichier || etape.message.lien ? TEXTE_MAX_AVEC_FICHIER_OU_BOUTON : TEXTE_MAX_SIMPLE;
  if (m.valeur.texte.length > plafond) return refus(`${chemin}.message.texte`, `${plafond} caractères au plus`);
  // Un message sans réponse rapide n'attend pas le contact (`walk`, moteur) : sa seule suite est l'étape d'après.
  if (etape.reponses) {
    if (objet.suite !== undefined) return refus(`${chemin}.suite`, 'un message à réponses rapides attend le contact : ses suites sont ses réponses et « autre_reponse »');
    const autre = lireSiPresente('autre_reponse');
    if (!autre.ok) return autre;
    if (autre.valeur) etape.autre_reponse = autre.valeur;
  } else {
    if (objet.autre_reponse !== undefined) return refus(`${chemin}.autre_reponse`, 'un message sans réponse rapide n’attend pas le contact : son étape d’après va dans « suite »');
    const suite = lireSiPresente('suite');
    if (!suite.ok) return suite;
    if (suite.valeur) etape.suite = suite.valeur;
  }
  return { ok: true, valeur: etape };
}

/** Lit une recette reçue de l'extérieur. Ne lève jamais. */
export function lireRecette(brut: unknown): Lu<Recette> {
  if (brut === null || typeof brut !== 'object' || Array.isArray(brut)) return refus('corps', 'un objet { nom, entree } attendu');
  const objet = brut as Record<string, unknown>;
  const inconnue = Object.keys(objet).find((k) => k !== 'nom' && k !== 'entree');
  if (inconnue !== undefined) return refus('corps', `clé inconnue : ${inconnue}`);
  const nom = typeof objet.nom === 'string' ? objet.nom.trim() : '';
  if (nom === '') return refus('nom', 'vide');
  if (nom.length > NOM_SCENARIO_MAX) return refus('nom', `${NOM_SCENARIO_MAX} caractères au plus`);
  const entree = lireEtape(objet.entree, 'entree', 1, { etapes: 0 });
  if (!entree.ok) return entree;
  if (referencesDe(entree.valeur).fichiers.length > MAX_FICHIERS_RECETTE) {
    return refus('entree', `${MAX_FICHIERS_RECETTE} fichiers distincts au plus par scénario`);
  }
  return { ok: true, valeur: { nom, entree: entree.valeur } };
}

/**
 * LA RECETTE TELLE QUE LE CONTRAT OPENAPI LA DÉCRIT (`src/api/openapi/registre.ts`). Le contrat ne porte pas de schéma
 * récursif (chaque référence doit se résoudre dans le document) : l'étape d'entrée est décrite en entier, une étape
 * imbriquée est un objet de la même forme. Les bornes sont les constantes de `lireRecette`, qui reste le seul juge.
 */
const suiteDoc = z.record(z.string(), z.unknown()).describe('Another step, of the same shape as entree: exactly one of template, message, agent, humain, vers_mba, question, action, attente, formulaire, extraire, email, appel_api, fonction_js, condition, rcs.');
/** Un bouton du bloc RCS, tel que le contrat le décrit : les six formes de la bibliothèque, sans `postbackData` (l'envoi le pose). */
const boutonRcsDoc = z.union(rcsSuggestionSchema.options.map((o: z.ZodObject) => o.omit({ postbackData: true }).strict()));
/** Une condition (7g-9), telle que le contrat la décrit ; `lireClause` reste le seul juge. */
const clauseDoc = z.union([
  z.strictObject({
    champ: z.string().min(1).max(LONGUEUR_CHAMP_MAX).describe(`A field of the workspace, name, phone or bsuid, or a system field: ${CHAMP_DERNIER_MESSAGE}, ${CHAMP_LANGUE}, ${CHAMP_PAYS}, ${CHAMP_STATUT}.`),
    operateur: z.string().describe(`By field type, as in the console: text ${OPERATEURS_TEXTE.join(', ')}; number ${OPERATEURS_NOMBRE.join(', ')}; yes/no ${OPERATEURS_OUI_NON.join(', ')}; JSON ${OPERATEURS_JSON.join(', ')}; date and ${CHAMP_DERNIER_MESSAGE} ${OPERATEURS_DATE.join(', ')}; ${CHAMP_LANGUE} ${OPERATEURS_LANGUE.join(', ')}; ${CHAMP_PAYS} is_one_of; ${CHAMP_STATUT} ${OPERATEURS_STATUT.join(', ')} (is: the conversation carries this status, among others).`),
    valeur: z.string().min(1).max(VALEUR_CHAMP_RECETTE_MAX).optional().describe(`The value compared as written (a number for a number comparison); for before and after, now or YYYY-MM-DDTHH:MM in the workspace time zone; for a language, its two-letter code; for the conversation status, one of ${STATUTS_CONVERSATION.join(', ')}. Absent for empty, not_empty, is_true, is_false.`),
    valeurs: z.array(z.string()).min(1).max(PAYS_CONDITION_MAX).optional().describe(`${CHAMP_PAYS} only: two-letter country codes (FR), from the contact's number.`),
    duree: z.strictObject({ valeur: z.number().int().min(1), unite: z.enum(UNITES_DUREE_CONDITION) }).optional()
      .describe(`older_than and newer_than only: ${DUREE_CONDITION_MAX_JOURS} days at most.`),
  }),
  z.strictObject({
    analyse: z.enum(CLES_FILTRABLES).describe('A field of the latest conversation analysis.'),
    operateur: z.string().describe(`As the field allows: ${AIDE_ANALYSE_CONDITION}.`),
    valeur: z.string().optional().describe('Absent for empty, not_empty, is_true and is_false.'),
  }),
  z.strictObject({ etiquette: z.string().min(1).max(ETIQUETTE_MAX).describe('A tag, without surrounding spaces.'), operateur: z.enum(['has', 'not_has']) }),
  z.strictObject({
    jour: z.enum(['is_weekday', 'is_weekend', 'is_one_of']),
    jours: z.array(z.number().int().min(0).max(6)).min(1).max(7).optional().describe('With is_one_of only: 0 (Sunday) to 6 (Saturday), distinct.'),
  }),
  z.strictObject({ heures_ouvrees: z.enum(['within', 'outside']).describe('The business hours of the workspace.') }),
  z.strictObject({ heure: z.string().describe('HH:MM, in the workspace time zone.'), operateur: z.enum(['before', 'after']) }),
  z.strictObject({ coordonnees: z.enum(['has_phone', 'has_email', 'has_bsuid']) }),
]).describe('One condition. Never the contact\'s consent: a condition on it is set in the console.');
const brancheDoc = z.strictObject({ texte: z.string().min(1), suite: suiteDoc });
const etapeDoc = z.union([
  z.strictObject({
    template: z.strictObject({
      nom: z.string().min(1).max(512).describe('An APPROVED template of the workspace.'),
      langue: z.string().describe('Its language code, e.g. fr or en_US.'),
      variables: z.record(z.string(), z.union([
        z.strictObject({ champ: z.string().min(1).max(LONGUEUR_CHAMP_MAX) }),
        z.strictObject({ texte: z.string().min(1).max(LONGUEUR_TEXTE_VARIABLE_MAX).describe('No line break, no tab, at most four spaces in a row (Meta refuses them at every send).') }),
        z.strictObject({ attribut: z.enum(ATTRIBUTS_RECETTE) }),
      ])).optional().describe('Position ({{1}} is "1") to source. Absent: the field associations set in the console.'),
      document: z.strictObject({
        url: z.string().max(LONGUEUR_URL_FICHIER_MAX).describe(`A public https address ending in .pdf, ${GARDE_DU_FICHIER}. A PDF of the media library keeps its name on the phone, any other arrives as document.pdf.`),
      }).optional().describe('Only for a template with a DOCUMENT header: the PDF every contact receives, in place of the sample file of the template. Absent: that sample file is sent.'),
    }),
    boutons: z.array(brancheDoc.extend({ texte: z.string().min(1).max(MAX_TEXTE_BOUTON_TEMPLATE) })).max(MAX_BOUTONS_TEMPLATE).optional()
      .describe('One branch per QUICK_REPLY button of the template, named by its exact text; every quick reply needs one.'),
    autre_reponse: suiteDoc.optional().describe('The contact writes instead of tapping a button. Only for a template with at least one button that carries a label, of any kind (a quick reply, a link, a phone number).'),
    si_echec: suiteDoc.optional().describe('Meta could not deliver the template (failed status): the fallback step, e.g. a free message, an AI agent or { "humain": {} }.'),
    si_clic: z.array(brancheDoc.extend({ texte: z.string().min(1).max(MAX_TEXTE_BOUTON_TEMPLATE) })).max(MAX_BOUTONS_TEMPLATE).optional()
      .describe('The contact tapped a LINK (URL) button of the template: one branch per link button, named by its exact text, each optional. Only a link our redirection tracks wakes it (a template created in the console or through the API); a click does not reopen the 24-hour window.'),
  }),
  z.strictObject({
    message: z.strictObject({
      texte: z.string().min(1).max(TEXTE_MAX_SIMPLE).describe(`${TEXTE_MAX_SIMPLE} characters; ${TEXTE_MAX_AVEC_FICHIER_OU_BOUTON} with a file, quick replies or a link button.`),
      fichier: z.strictObject({
        url: z.string().max(LONGUEUR_URL_FICHIER_MAX).describe(`A public https address: JPEG, PNG or GIF image, MP4 video, PDF, ${GARDE_DU_FICHIER}.`),
      }).optional(),
      lien: z.strictObject({
        texte: z.string().min(1).max(LIEN_TEXTE_MAX).describe('The label of the button.'),
        url: z.string().max(LONGUEUR_URL_FICHIER_MAX).describe('The http or https address the button opens, written in full: no {{variable}}. With the Calendly integration connected, a Calendly booking link also gets what attaches the booking to the contact.'),
      }).optional().describe('ONE link button instead of quick replies (Meta sends one or the other): a message to a contact who has just written, e.g. a booking link, with no template, no Meta review and no consent to attest. The message does not wait: its next step is suite.'),
    }),
    reponses: z.array(brancheDoc.extend({ texte: z.string().min(1).max(MAX_TEXTE_REPONSE_RAPIDE) })).max(MAX_REPONSES_RAPIDES).optional()
      .describe(`Up to ${MAX_REPONSES_RAPIDES} quick replies, distinct, in the order the contact sees them; never with lien.`),
    autre_reponse: suiteDoc.optional().describe('With quick replies: the contact writes instead of tapping.'),
    suite: suiteDoc.optional().describe('Without quick replies (a plain message, or one with lien): the step played right after (the message does not wait).'),
  }),
  z.strictObject({
    agent: z.strictObject({ agent_id: z.uuid() }).describe('An active AI agent of the workspace; it holds the conversation and leaves it through one of its outputs. Without any output key, as before: its stop rules, the hand-over to a human and no reply end the scenario, no source, the cap and a failure go to the team.'),
    sorties: z.array(z.strictObject({
      code: z.string().max(LONGUEUR_CODE_SORTIE).describe('The code of a stop rule of the agent (get_agent), never humain, sans_source, plafond or echec.'),
      suite: suiteDoc,
    })).max(SORTIES_AGENT_MAX).optional()
      .describe('The stop rules followed, each once, with their step. Given (even empty), the outputs are wired as in the console: an output not given leads nowhere, the platform handles it (the team; for no reply, the workspace\'s responder; after the hand-over, the agent\'s own escalation).'),
    si_humain: suiteDoc.optional().describe('With sorties: the agent handed over to a human.'),
    sans_reponse: suiteDoc.optional().describe('With sorties: the contact stopped answering within the agent\'s delay.'),
    sans_source: suiteDoc.optional().describe('With sorties: the agent found no source to answer.'),
    si_plafond: suiteDoc.optional().describe('With sorties: turns, tool calls or budget exhausted.'),
    si_echec: suiteDoc.optional().describe('With sorties: the model or a send failed.'),
  }),
  z.strictObject({ humain: z.strictObject({
    membre: z.uuid().optional().describe('A member of the workspace (list_members): the conversation is assigned to them.'),
    groupe: z.uuid().optional().describe('A group of the workspace (list_groups, Business and Enterprise plans): its rule picks who takes the conversation, or the group keeps it.'),
  }).describe('Hands the conversation to the team; it ends the scenario. With membre or groupe (never both), it goes to that member or group; without either, to the shared pool.') }),
  z.strictObject({ vers_mba: z.strictObject({}).describe('Hands the conversation to Meta\'s agent (the "Send to MBA" block, nothing to set): it ends the scenario, and the agent answers the contact\'s last message at once, whoever answers the workspace. Switched off (get_meta_agent), the conversation goes to the team instead.') }),
  z.strictObject({
    question: z.strictObject({
      texte: z.string().min(1).max(TEXTE_QUESTION_MAX).describe('The question sent to the contact, who answers it.'),
      champ: z.string().min(1).max(LONGUEUR_CHAMP_MAX).optional().describe('A field of the workspace: the written answer is stored in it.'),
      bouton: z.string().min(1).max(BOUTON_MENU_MAX).optional().describe('With a menu only: the label of the button that opens the list.'),
      ranger_choix: z.boolean().optional().describe('With a menu and champ only: true stores the title of the chosen line in the field.'),
      fichiers_attendus: z.array(z.enum(GENRES_PIECE)).min(1).max(GENRES_PIECE.length).optional()
        .describe('The question waits for a file of one of these types, whatever the way it is sent (a photo sent as a document is a photo): fichier_recu is then played. champ receives a dated mention, never the file; an API call placed after sends that field as a link to the file, valid 15 minutes.'),
      sans_reponse_apres: z.strictObject({ valeur: z.number().int().min(1), unite: z.enum(UNITES_ECHEANCE) }).optional()
        .describe(`No answer after this delay (${ECHEANCE_MAX_JOURS} days at most): sans_reponse is played. Absent: the question waits with no end.`),
    }),
    menu: z.array(z.strictObject({
      titre: z.string().min(1).max(TITRE_LIGNE_MAX), description: z.string().max(DESCRIPTION_LIGNE_MAX).optional(), suite: suiteDoc,
    })).max(LIGNES_MENU_MAX).optional().describe(`A WhatsApp list of up to ${LIGNES_MENU_MAX} lines with distinct titles; every line needs its step.`),
    fichier_recu: suiteDoc.optional().describe('Required with fichiers_attendus, refused without: the step played when a file of an expected type arrives.'),
    autre_reponse: suiteDoc.optional().describe('With a menu: the contact writes instead of choosing a line.'),
    suite: suiteDoc.optional().describe('Without a menu: the step played after the answer; with fichiers_attendus, when the contact writes or sends a file of another type.'),
    sans_reponse: suiteDoc.optional().describe('Required with sans_reponse_apres, refused without: the step played when the delay runs out (a reminder, the team).'),
  }),
  z.strictObject({
    action: z.array(z.union([
      z.strictObject({ etiquette: z.string().min(1).max(ETIQUETTE_MAX).describe('Adds this tag to the contact.') }),
      z.strictObject({ retirer_etiquettes: z.array(z.string().min(1).max(ETIQUETTE_MAX)).min(1).max(LISTE_OPERATION_MAX) }),
      z.strictObject({
        champ: z.string().min(1).max(LONGUEUR_CHAMP_MAX).describe('A field of the workspace.'),
        valeur: z.string().min(1).max(VALEUR_CHAMP_RECETTE_MAX).describe('Its value, as text, matching the field type.'),
      }),
      z.strictObject({
        champ: z.string().min(1).max(LONGUEUR_CHAMP_MAX).describe('A field of the workspace, not a JSON field.'),
        remplir_avec: z.enum(REMPLIR_AVEC).describe('maintenant: the date and time the contact reaches the step, in the workspace time zone; derniere_saisie: the last message the contact wrote (empty if none).'),
      }),
      z.strictObject({ vider_champs: z.array(z.string().min(1).max(LONGUEUR_CHAMP_MAX)).min(1).max(LISTE_OPERATION_MAX) }),
      z.strictObject({
        ecrire_sheet: z.strictObject({
          sheet: z.string().regex(MOTIF_SPREADSHEET_ID).describe('The id of a Sheet picked in the workspace (get_google_sheets_state, sheets[].id).'),
          onglet: z.string().min(1).max(BORNES_SHEETS.ongletMax).describe('The tab, by its name (get_google_sheets_state with spreadsheet_id: tabs[].tab).'),
          mode: z.enum(MODES_SHEETS).optional().describe('mettre_a_jour_ou_ajouter (default): the contact row, or a new one; ajouter: a new row on every pass; mettre_a_jour: the contact row only, nothing if none.'),
          colonne_telephone: z.string().min(1).max(BORNES_SHEETS.enteteMax).describe('The header of the column that holds the phone: always written, it finds the contact row.'),
          colonne_espace: z.string().min(1).max(BORNES_SHEETS.enteteMax).optional().describe('For a Sheet shared by several workspaces: the header of the column that holds the workspace name; the row is found by phone AND workspace.'),
          colonnes: z.array(z.union([
            z.strictObject({ entete: z.string().min(1).max(BORNES_SHEETS.enteteMax), champ: z.string().min(1).max(LONGUEUR_CHAMP_MAX).describe('A field of the workspace.') }),
            z.strictObject({ entete: z.string().min(1).max(BORNES_SHEETS.enteteMax), valeur_calculee: z.enum(VALEURS_CALCULEES).describe('telephone, date_ecriture (date and time of the write, workspace time zone), resume (summary of the last conversation analysis), nom_espace.') }),
            z.strictObject({ entete: z.string().min(1).max(BORNES_SHEETS.enteteMax), texte: z.string().max(BORNES_SHEETS.texteMax).describe('A fixed text; empty clears the cell.') }),
          ])).min(1).max(BORNES_SHEETS.colonnesMax).describe('One entry per header of the first row of the tab, matched by its text.'),
        }).describe('Writes the contact row in a Google Sheet (Pro plan and above): the headers come from get_google_sheets_state.'),
      }),
    ])).min(1).max(OPERATIONS_MAX).describe('Operations played in order, never the contact\'s consent: add a tag, remove tags, give a field a value (written, or the date or the last input), clear fields, write the contact row in a Google Sheet.'),
    suite: suiteDoc.optional().describe('The step played right after.'),
  }),
  z.strictObject({
    attente: z.union([
      z.strictObject({
        valeur: z.number().int().min(1).describe(`A whole number: ${SECONDES_ATTENTE_MAX} seconds at most in seconds, ${ATTENTE_MAX_JOURS} days at most in all.`),
        unite: z.enum(UNITES_ATTENTE),
      }),
      z.strictObject({ date: z.string().describe(`A wall-clock date and time in the workspace time zone, YYYY-MM-DDTHH:MM, at most ${ATTENTE_MAX_JOURS} days after the write (refused beyond: the engine wakes a contact after ${ATTENTE_MAX_JOURS} days). Already past: nobody waits.`) }),
      z.strictObject({ heures_ouvrees: z.literal(true).describe('Until the next business hours of the workspace; no wait within them.') }),
    ]).describe(`Pauses the scenario, then plays suite. A wait of 24 hours or more (a date and business hours count as such) closes the WhatsApp window: only a template reaches the contact after it. Refused before the first send.`),
    suite: suiteDoc.optional().describe('The step played when the wait ends.'),
  }),
  z.strictObject({
    formulaire: z.strictObject({
      formulaire_id: z.string().describe('A PUBLISHED WhatsApp form of the workspace (its Meta id, digits).'),
      texte: z.string().min(1).max(TEXTE_FORMULAIRE_MAX).optional().describe('The message text above the button. Absent: "Formulaire : <form name>".'),
      bouton: z.string().min(1).max(BOUTON_FORMULAIRE_MAX).optional().describe('The label of the button that opens the form. Absent: "Envoyer".'),
    }).describe('Sends the form within the 24-hour window and waits; the answers are saved as the form says.'),
    si_rempli: suiteDoc.optional().describe('The contact sent the form back. Absent: a sent-back form also takes autre_reponse.'),
    autre_reponse: suiteDoc.optional().describe('The contact writes instead.'),
  }),
  z.strictObject({
    extraire: z.strictObject({
      source: z.string().min(1).max(LONGUEUR_CHAMP_MAX).describe('A JSON field of the workspace, where an API call stores its answer.'),
      lignes: z.array(z.strictObject({
        chemin: z.string().max(CHEMIN_EXTRACTION_MAX).describe('Keys and ranks: order.status, items[0].name, items[-1] (the last); empty: the whole JSON.'),
        champ: z.string().min(1).max(LONGUEUR_CHAMP_MAX).describe('The field that receives the value.'),
        prendre: z.enum(['valeur', 'nombre']).optional().describe('valeur (default): the value found; nombre: the number of items of the list found.'),
      })).min(1).max(LIGNES_EXTRACTION_MAX),
    }).describe('Reads the JSON field and stores values in other fields. A missing path, or an empty or non-JSON source, EMPTIES the target field.'),
    suite: suiteDoc.optional().describe('The step played right after.'),
  }),
  z.strictObject({
    email: z.strictObject({
      boite: z.uuid().describe('A mailbox of the workspace (its id).'),
      modele: z.uuid().describe('An email template of the workspace (its id); its {{field}} variables take the contact\'s values.'),
      destinataires: z.array(z.union([
        z.strictObject({ adresse: z.string().min(1).max(ADRESSE_EMAIL_MAX).describe('A written email address.') }),
        z.strictObject({ champ: z.string().min(1).max(LONGUEUR_CHAMP_MAX).describe('A field of the contact holding an address, e.g. email; never name or wa_id.') }),
      ])).min(1).max(DESTINATAIRES_EMAIL_MAX).describe('Distinct recipients: the first in To, the others in Bcc. An address that resolves to nothing is skipped.'),
    }).describe('Sends the email and goes on without waiting; a failure is logged and never stops the journey. Needs the email feature of the plan.'),
    suite: suiteDoc.optional().describe('The step played right after.'),
  }),
  z.strictObject({
    appel_api: z.strictObject({
      appel_id: z.uuid().describe('A call declared in the workspace\'s API connectors (its id): its address, method, variables and body live there.'),
      champ: z.string().min(1).max(LONGUEUR_CHAMP_MAX).optional().describe('A field of the workspace where the answer is stored (a JSON field receives it whole). Absent: the call only sends.'),
    }).describe('Runs the call and goes on without waiting; a failure empties the field. The variables the call declares from the contact record leave with it.'),
    suite: suiteDoc.optional().describe('The step played right after.'),
  }),
  z.strictObject({
    fonction_js: z.strictObject({
      code: z.string().min(1).max(CODE_JS_MAX).describe('The body of a function that receives the value read and returns the result (return is required).'),
      source: z.string().min(1).max(LONGUEUR_CHAMP_MAX).describe(`The field read, or ${SOURCE_MAINTENANT} for the date and time of the passage.`),
      champ: z.string().min(1).max(LONGUEUR_CHAMP_MAX).describe('The field that receives the result; a failure empties it.'),
    }).describe(`Transforms a value in a sandbox without network, in ${DELAI_JS_MS} ms at most; test_js_function tries it.`),
    suite: suiteDoc.optional().describe('The step played right after.'),
  }),
  z.strictObject({
    condition: z.array(z.strictObject({
      nom: z.string().min(1).max(NOM_FAMILLE_MAX).optional().describe('The name shown on its output. Absent: "Si réunie" for the first, "Famille N" otherwise.'),
      combiner: z.enum(['all', 'any']).optional().describe('all (default): every condition is true; any: at least one is. With no condition, all is always true and any never.'),
      clauses: z.array(clauseDoc).max(CLAUSES_FAMILLE_MAX),
      suite: suiteDoc.optional().describe('The step played when this group is the first true one. Absent: the scenario ends there.'),
    })).min(1).max(FAMILLES_CONDITION_MAX).describe('Groups of conditions tested top to bottom: the contact takes the FIRST true one, otherwise sinon. Plays at once, waits for nothing.'),
    sinon: suiteDoc.optional().describe('No group is true. Absent: the scenario ends there.'),
  }),
  z.strictObject({
    rcs: z.strictObject({
      texte: z.string().min(1).max(RCS_TEXTE_RECETTE_MAX).describe(`${RCS_TEXTE_RECETTE_MAX} characters; ${RCS_TEXTE_AVEC_IMAGE_MAX} with an image. A {{field}} is filled from the contact's record.`),
      image: z.string().max(RCS_IMAGE_URL_MAX).optional().describe('The https address of a JPEG, PNG or GIF header image, which makes the message a card.'),
      boutons: z.array(boutonRcsDoc).max(RCS_BOUTONS_MAX).optional()
        .describe(`Up to ${RCS_BOUTONS_MAX} buttons (${RCS_BOUTONS_AVEC_IMAGE_MAX} with an image), in the order the contact sees them; two reply buttons never with the same text.`),
    }).describe('An RCS message (the "RCS message" block), sent through the RCS channel of the workspace (Enterprise plan). A carousel stays in the console.'),
    reponses: z.array(brancheDoc.extend({ texte: z.string().min(1).max(RCS_LIBELLE_MAX) })).max(RCS_BOUTONS_MAX).optional()
      .describe('One per reply button, texte being its exact text; every reply button needs one (if need be { "humain": {} }).'),
    si_injoignable: suiteDoc.optional().describe('RCS cannot reach the contact (a phone without RCS, a message not delivered): most often a WhatsApp template in its place.'),
    suite: suiteDoc.optional().describe('Without reply buttons, the step once the message is delivered; with them, the step when the contact writes instead of tapping.'),
  }),
]);
export const schemaRecetteDoc = z.strictObject({
  nom: z.string().min(1).max(NOM_SCENARIO_MAX).describe('Unique in the workspace, case-insensitive.'),
  entree: etapeDoc,
}).describe(`A scenario recipe, at most ${PROFONDEUR_MAX_RECETTE} steps deep, ${MAX_NODES} steps and ${MAX_FICHIERS_RECETTE} distinct files. Every write publishes at once.`);
export const schemaRemplacementDoc = schemaRecetteDoc.extend({
  empreinte: z.string().optional().describe('The fingerprint read by GET, if not sent in If-Match.'),
});

/** Les sous-étapes d'une étape, dans l'ordre où le contact peut les rencontrer. */
export function sousEtapes(e: Etape): Etape[] {
  if ('template' in e) {
    return [
      ...(e.boutons ?? []).map((b) => b.suite), ...(e.autre_reponse ? [e.autre_reponse] : []), ...(e.si_echec ? [e.si_echec] : []),
      ...(e.si_clic ?? []).map((b) => b.suite),
    ];
  }
  if ('message' in e) {
    return [...(e.reponses ?? []).map((b) => b.suite), ...(e.autre_reponse ? [e.autre_reponse] : []), ...(e.suite ? [e.suite] : [])];
  }
  if ('rcs' in e) {
    return [...(e.reponses ?? []).map((b) => b.suite), ...(e.si_injoignable ? [e.si_injoignable] : []), ...(e.suite ? [e.suite] : [])];
  }
  if ('question' in e) {
    return [
      ...(e.menu ?? []).map((l) => l.suite), ...(e.fichier_recu ? [e.fichier_recu] : []), ...(e.autre_reponse ? [e.autre_reponse] : []),
      ...(e.suite ? [e.suite] : []), ...(e.sans_reponse ? [e.sans_reponse] : []),
    ];
  }
  if ('formulaire' in e) return [...(e.si_rempli ? [e.si_rempli] : []), ...(e.autre_reponse ? [e.autre_reponse] : [])];
  if ('action' in e || 'attente' in e || 'extraire' in e || 'email' in e || 'appel_api' in e || 'fonction_js' in e) return e.suite ? [e.suite] : [];
  // 🔴 Les suites de la 7g-9 : sans elles, `referencesDe` ne verrait ni un e-mail ni un appel posé sous une famille ou une
  // sortie d'agent, et ce qui part vers un tiers se publierait sans clic, hors de l'offre.
  if ('condition' in e) return [...e.condition.flatMap((f) => (f.suite ? [f.suite] : [])), ...(e.sinon ? [e.sinon] : [])];
  if ('agent' in e) {
    return [...(e.sorties ?? []).map((s) => s.suite), ...SORTIES_RESERVEES_AGENT.flatMap((r) => { const s = e[r.cle]; return s ? [s] : []; })];
  }
  return [];
}

/** Ce que la recette nomme et que le serveur doit aller lire avant de la compiler. */
export function referencesDe(entree: Etape): {
  templates: Array<{ nom: string; langue: string }>; agents: string[]; champs: string[]; fichiers: string[]; formulaires: string[];
  /** Ceux des `fichiers` qu'un en-tête Document envoie : des PDF, et rien d'autre. */
  documents: string[];
  /** Les boîtes d'envoi, les modèles d'e-mail et les appels déclarés que nomment les blocs de la 7g-8. */
  boites: string[]; modelesEmail: string[]; appels: string[];
  /** Une Attente datée : elle se juge contre l'heure et le fuseau de l'espace (`compilerAttente`). */
  attenteDatee: boolean;
  /** Les membres et les groupes que vise un passage à l'équipe (bloc « Assigner ») : de l'espace, ou refusés. */
  membres: string[]; groupes: string[];
  /** Les Sheets où écrit une Action (intégration Google Sheets) : choisies dans l'espace, ou refusées. */
  sheets: string[];
  /** Un bloc « Message RCS » : la fonction `rcs` de l'offre (Entreprise), comme ses outils et sa bibliothèque. */
  rcs: boolean;
} {
  const templates = new Map<string, { nom: string; langue: string }>();
  const agents = new Set<string>();
  const champs = new Set<string>();
  const fichiers = new Set<string>();
  const documents = new Set<string>();
  const formulaires = new Set<string>();
  const boites = new Set<string>();
  const modelesEmail = new Set<string>();
  const appels = new Set<string>();
  const sheets = new Set<string>();
  const membres = new Set<string>();
  const groupes = new Set<string>();
  let attenteDatee = false;
  let rcs = false;
  const visiter = (e: Etape): void => {
    if ('template' in e) {
      templates.set(`${e.template.nom}|${e.template.langue}`, { nom: e.template.nom, langue: e.template.langue });
      for (const s of Object.values(e.template.variables ?? {})) if ('champ' in s) champs.add(s.champ);
      if (e.template.document) { fichiers.add(e.template.document.url); documents.add(e.template.document.url); }
    } else if ('message' in e) {
      if (e.message.fichier) fichiers.add(e.message.fichier.url);
    } else if ('rcs' in e) {
      // Son image se juge sur sa forme, comme dans la bibliothèque (`lireContenuRcs`) : c'est le fournisseur RCS qui la
      // télécharge, et les bornes de `verifierFichier` sont celles de WhatsApp.
      rcs = true;
    } else if ('agent' in e) {
      agents.add(e.agent.agent_id);
    } else if ('humain' in e) {
      if (e.humain.membre !== undefined) membres.add(e.humain.membre);
      if (e.humain.groupe !== undefined) groupes.add(e.humain.groupe);
    } else if ('question' in e) {
      if (e.question.champ) champs.add(e.question.champ);
    } else if ('action' in e) {
      for (const o of e.action) {
        if ('champ' in o) champs.add(o.champ);
        if ('ecrire_sheet' in o) {
          sheets.add(o.ecrire_sheet.sheet);
          for (const c of o.ecrire_sheet.colonnes) if ('champ' in c) champs.add(c.champ);
        }
        if ('vider_champs' in o) for (const c of o.vider_champs) champs.add(c);
      }
    } else if ('attente' in e) {
      if ('date' in e.attente) attenteDatee = true;
    } else if ('formulaire' in e) {
      formulaires.add(e.formulaire.formulaire_id);
    } else if ('extraire' in e) {
      champs.add(e.extraire.source);
      for (const l of e.extraire.lignes) champs.add(l.champ);
    } else if ('email' in e) {
      boites.add(e.email.boite);
      modelesEmail.add(e.email.modele);
      for (const d of e.email.destinataires) if ('champ' in d) champs.add(d.champ);
    } else if ('appel_api' in e) {
      appels.add(e.appel_api.appel_id);
      if (e.appel_api.champ !== undefined) champs.add(e.appel_api.champ);
    } else if ('fonction_js' in e) {
      if (e.fonction_js.source !== SOURCE_MAINTENANT) champs.add(e.fonction_js.source);
      champs.add(e.fonction_js.champ);
    } else if ('condition' in e) {
      // Les champs que lit une condition (7g-9), hors champs système : leur liste et leur type viennent de l'espace.
      for (const f of e.condition) for (const c of f.clauses) if ('champ' in c && !c.champ.startsWith('systeme:')) champs.add(c.champ);
    }
    sousEtapes(e).forEach(visiter);
  };
  visiter(entree);
  return { templates: [...templates.values()], agents: [...agents], champs: [...champs], fichiers: [...fichiers], documents: [...documents], formulaires: [...formulaires],
    boites: [...boites], modelesEmail: [...modelesEmail], appels: [...appels], attenteDatee, membres: [...membres], groupes: [...groupes],
    sheets: [...sheets], rcs,
  };
}

function canonique(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonique);
  if (v !== null && typeof v === 'object') {
    return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonique((v as Record<string, unknown>)[k])]));
  }
  return v;
}

/**
 * L'empreinte d'une recette : ce qui protège un remplacement contre une modification faite entre-temps. Elle porte sur
 * la RECETTE et pas sur le graphe : la console réenregistre un scénario à la simple ouverture (les positions bougent),
 * et une empreinte du graphe refuserait l'API à tort.
 */
export function empreinteRecette(e: Etape): string {
  return createHash('sha256').update(JSON.stringify(canonique(e))).digest('hex').slice(0, 32);
}
