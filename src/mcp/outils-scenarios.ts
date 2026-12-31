import { ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import { GENRES_PIECE, type GenrePiece } from '../../web/lib/partage/question-piece';
import {
  MAX_REPONSES_RAPIDES, MAX_TEXTE_REPONSE_RAPIDE, TEXTE_MAX_AVEC_FICHIER_OU_BOUTON, TEXTE_MAX_SIMPLE,
} from '../../web/lib/partage/message-rapide';
import type { AnnotationsMcp, DepsMcp, OutilMcp, ProprieteEntree } from './outils';
import { RefusOutil, entierBorne, limiteEntiere, refusDuCoeur, texteObligatoire, valeurOuRefus as issueOuRefus } from './saisie';
import { ENTREE_PERIODE, lirePeriode, listeDuFiltre } from './outils-chiffres';
import { CODE_ERREUR_MAX, LISTE_FILTRE_MAX, contactsDuCode } from '../http/stats';
import { estUuid } from '../http/scope';
import { STATS_TZ } from '../stats/range';
import { BORNES_MODELE } from '../api/modele-meta';
import { newTestToken, waMeTestLink } from '../workflow/test-token';
import { PARCOURS_MAX, PASSAGES_MAX, type LecteurDeroule } from '../workflow/deroule.pg';
import type { PgErreursLivraisonStore } from '../ops/erreurs-livraison.pg';
import { waIdOf } from '../crm/identity';
import { e164DepuisSaisie } from '../crm/phone';
import { LOURDE, ecriture, personneRequise, signataire } from './outils-agent';
import { proposer } from '../mise-en-ligne/mise-en-ligne';
import { boutonDuOui } from './outils-mise-en-ligne';
import { departsDe } from '../http/workflows';
import type { PgWorkflowStore } from '../workflow/store.pg';
import { preparerEnvoiIndividuel } from './outils-modeles';
import { VALEUR_ACCEPTEE } from '../api/modele-envoi';
import { MAX_NODES } from '../workflow/graph';
import { SORTIE_MAX, simulerParcours, type ContactFictif, type ReponseSimulee } from '../workflow/simulation';
import { ECRANS, LISTES, lire } from './ecran';
import {
  ADRESSE_EMAIL_MAX, ATTENTE_MAX_JOURS, BOUTON_FORMULAIRE_MAX, BOUTON_MENU_MAX, CHEMIN_EXTRACTION_MAX, CODE_JS_MAX,
  DESCRIPTION_LIGNE_MAX, DESTINATAIRES_EMAIL_MAX, ECHEANCE_MAX_JOURS, SOURCE_MAINTENANT,
  ETIQUETTE_MAX, GARDE_DU_FICHIER, LIGNES_EXTRACTION_MAX, LIGNES_MENU_MAX, LISTE_OPERATION_MAX, LONGUEUR_CHAMP_MAX,
  LONGUEUR_URL_FICHIER_MAX, MAX_BOUTONS_TEMPLATE, MAX_FICHIERS_RECETTE, MAX_TEXTE_BOUTON_TEMPLATE, NOM_SCENARIO_MAX, OPERATIONS_MAX, PROFONDEUR_MAX_RECETTE,
  REMPLIR_AVEC, SECONDES_ATTENTE_MAX, TEXTE_FORMULAIRE_MAX, TEXTE_QUESTION_MAX, TITRE_LIGNE_MAX, UNITES_ATTENTE, UNITES_ECHEANCE,
  VALEUR_CHAMP_RECETTE_MAX,
  AIDE_ANALYSE_CONDITION, CHAMP_DERNIER_MESSAGE, CHAMP_LANGUE, CHAMP_PAYS, CHAMP_STATUT, CLAUSES_FAMILLE_MAX, DUREE_CONDITION_MAX_JOURS, FAMILLES_CONDITION_MAX,
  NOM_FAMILLE_MAX, OPERATEURS_DATE, OPERATEURS_JSON, OPERATEURS_LANGUE, OPERATEURS_NOMBRE, OPERATEURS_OUI_NON, OPERATEURS_STATUT, OPERATEURS_TEXTE,
  PAYS_CONDITION_MAX, SORTIES_AGENT_MAX, LIEN_TEXTE_MAX,
  RCS_BOUTONS_AVEC_IMAGE_MAX, RCS_BOUTONS_MAX, RCS_IMAGE_URL_MAX, RCS_LIBELLE_MAX, RCS_TEXTE_AVEC_IMAGE_MAX, RCS_TEXTE_RECETTE_MAX,
} from '../workflow/recette';
import {
  creerScenario, lireScenarioEnLecture, remplacerScenario, renommerScenario, supprimerScenario, type DepsScenariosApi, type ResultatScenario,
} from '../workflow/scenarios-api';
import { STATUTS_CONVERSATION } from '../../web/lib/partage/statuts-conversation';
// L'autonomie des outils d'agent qui visent un scénario publié par Claude (B10, livraison 7g-3, relecture).
import { autonomieApresPublication } from './outil-d-agent';

/**
 * LES SCÉNARIOS DEPUIS CLAUDE (spec `docs/superpowers/specs/2026-11-02-scenarios-api-design.md`) : créer, relire,
 * remplacer, supprimer un scénario par sa recette. 🔴 Aucune logique ici : le MÊME service que `/v1/scenarios`
 * (`src/workflow/scenarios-api.ts`). Les écritures exigent une personne (`exigePersonne`) : un scénario publié écrit à de
 * vrais contacts, et une clé `mcp:write` branchée sur un agent qui lit des messages de clients ne doit pas pouvoir en
 * publier un.
 */
export interface DepsScenariosMcp {
  scenariosApi: DepsScenariosApi;
  /** Le déroulé d'un contact dans un scénario (lot 1 du CSM virtuel, B6b) : `PgDeroule`. */
  deroule: LecteurDeroule;
  /** Les deux journaux d'erreurs de la console (B6b) : le magasin de `/erreurs-livraison` et `/erreurs-systeme`. */
  erreurs: Pick<PgErreursLivraisonStore, 'lister' | 'listerEchecsSysteme'>;
  /** Le jeton du lien de test d'un scénario (B6b) : posé au premier appel, rendu tel quel ensuite (le magasin de la console). */
  liensDeTest: { ensureTestToken(id: string, tenantId: string, token: string): Promise<string | null> };
  /**
   * Le numéro de Meta de l'espace, tel que la console le lit pour son lien de test (`getDisplayPhoneNumber`) : jamais
   * celui de la seule application WhatsApp Business, dont la filière ne lit pas les mots de test (relecture du lot F).
   */
  numeroAffiche(tenantId: string): Promise<string | null>;
  /**
   * Ce qui tient encore à un scénario sans retenir sa suppression (B10, livraison 7g-6) : ses contacts en cours, les outils
   * d'agent qui le visent, son lien d'essai, que `get_scenario` rend avec ses départs (`PgWorkflowStore`, passé entier).
   */
  attachesDesScenarios: Pick<PgWorkflowStore, 'attaches'>;
}

/**
 * Ce qui lance un scénario du Builder, ou tient encore à lui (B10, livraison 7g-6), lu par les MÊMES fonctions que la
 * console, sur son MÊME câblage (`editeurScenarios`) : ses départs tels que le Builder les montre (`departsDe`), ce qui le
 * vise tel que le refus de sa suppression le nomme (`utilisationsDuScenario`), puis ce que `UTILISATIONS` ne compte pas
 * (`attaches`). En clés anglaises ; les phrases de la console restent les siennes.
 */
async function ceQuiLeLance(deps: DepsMcp, tenantId: string, id: string): Promise<Record<string, unknown>> {
  const scenarios = deps.editeurScenarios.scenarios;
  const [departs, utilise, attaches] = await Promise.all([
    // `lireScenarioEnLecture` ne lit que le Builder : son rayon est `general`.
    departsDe(scenarios, tenantId, { id, rayon: 'general' }),
    scenarios.utilisationsDuScenario(tenantId, id),
    deps.attachesDesScenarios.attaches(tenantId, id),
  ]);
  return {
    windows: departs.map((d) => ({ block: d.noeudId, window: d.fenetre === 'ouverte' ? 'open' : 'closed', by: d.raison === '' ? null : d.raison })),
    used_by: utilise,
    agent_tools: attaches.outilsDAgent.map((o) => ({ tool: o.outil, agent: o.agent, meta_agent: o.meta })),
    test_link: attaches.lienDEssai,
    contacts_in_progress: attaches.parcoursEnCours,
    // Les brouillons qui le nomment, que sa suppression viderait sans que la console les retienne (relecture de la 7g-6).
    drafts: { campaigns: attaches.brouillons.campagnes, ads: attaches.brouillons.publicites },
  };
}

/**
 * Les journaux d'erreurs lus par Claude : 100 lignes au plus (écrit aussi en clair dans `entierBorne`, que le test des
 * bornes lit et compare au schéma), les contacts d'un code d'échec compris (la route en montre 200, au-delà du budget d'un
 * client MCP : relecture de 7f-1), et les 10 dernières erreurs d'un contact dans son déroulé.
 */
const ERREURS_MAX = 100;
const ERREURS_DU_CONTACT = 10;
const RECHERCHE_ERREURS_MAX = 120;

/** Un texte de recherche facultatif, borné et refusé au-delà (jamais coupé en silence). */
function rechercheFacultative(args: Record<string, unknown>, cle: string): string | undefined {
  const v = args[cle];
  if (v === undefined || v === null || (typeof v === 'string' && v.trim() === '')) return undefined;
  if (typeof v !== 'string' || v.trim().length > RECHERCHE_ERREURS_MAX) {
    throw new RefusOutil(`paramètre « ${cle} » : un texte de ${RECHERCHE_ERREURS_MAX} caractères au plus`, 'invalid_args');
  }
  return v.trim();
}

const lecture = (title: string): AnnotationsMcp => ({ title, readOnlyHint: true, openWorldHint: false });

/** Rend la valeur, ou lève le refus du service avec son chemin : le modèle corrige l'endroit exact. */
function valeurOuRefus<T>(r: ResultatScenario<T>): T {
  if (r.ok) return r.valeur;
  const chemin = typeof r.details?.chemin === 'string' ? ` (à ${r.details.chemin})` : '';
  const id = typeof r.details?.id === 'string' ? ` Scénario existant : ${r.details.id}.` : '';
  const upgradeUrl = typeof r.details?.upgradeUrl === 'string' ? r.details.upgradeUrl : undefined;
  throw refusDuCoeur({ statut: r.statut, code: r.code, message: `${r.message}${chemin}.${id}`, ...(upgradeUrl === undefined ? {} : { upgradeUrl }) });
}

/**
 * 🔴 LA RECETTE ANNONCÉE AU MODÈLE porte chaque borne que `lireRecette` applique : le schéma MCP ne décrit pas une
 * récursion, donc la forme d'une étape est dite ici, et le test `tests/mcp-outils-scenarios.test.ts` exige chaque borne.
 */
const FORME_ETAPE = 'A step is an object with EXACTLY ONE of these forms. '
  + '(1) { "template": { "nom", "langue", "variables"?, "document"? }, "boutons"?, "autre_reponse"?, "si_echec"?, "si_clic"? }: sends an '
  + 'APPROVED template of the '
  + 'workspace (create it first with create_template; get_template_status says when Meta approves it). In a draft '
  + '(brouillon: true), a template still pending at Meta is accepted too, and propose_go_live waits for its approval. '
  + '"variables" maps a '
  + `template position ("1" for {{1}}) to { "champ": a field key (list_fields, ${LONGUEUR_CHAMP_MAX} characters) } or `
  + '{ "texte": fixed text, with no line break, no tab and at most four spaces in a row } or { "attribut": "name" | "phone" }; '
  + 'absent: the associations set in the console. "document": { "url": a public https address ending in .pdf, '
  + `${LONGUEUR_URL_FICHIER_MAX} characters }, for a template with a DOCUMENT header only: every contact receives this PDF in place `
  + `of the sample file the template was created with, with no new review by Meta; ${GARDE_DU_FICHIER} `
  + '(add_media puts a file in the media library, gives its address, and keeps its name on the phone; any other address arrives '
  + 'as document.pdf). Absent, the sample file leaves. Refused on a template '
  + 'whose PDF comes from the contact or from the call (get_template_status, per_recipient_document). '
  + 'A carousel template is refused. "boutons": a '
  + `list of { "texte", "suite" }, one per QUICK_REPLY button of the template, "texte" being its exact text (${MAX_TEXTE_BOUTON_TEMPLATE} `
  + `characters, ${MAX_BOUTONS_TEMPLATE} buttons at most); EVERY quick reply needs one, if need be { "humain": {} }. A template without `
  + 'any button ends the scenario. "autre_reponse": the step when the contact writes instead of tapping (a template whose '
  + 'buttons are only links also waits for that). '
  + '"si_echec": the step played when Meta cannot deliver the template (failed status: no WhatsApp on the number, '
  + 'undeliverable), e.g. { "humain": {} } so the team takes over; never a contact who said STOP. "si_clic": a list of '
  + '{ "texte", "suite" }, at most one per LINK (URL) button of the template, "texte" being its exact text: the step played '
  + 'when the contact taps that link, each optional (a link without one wakes nothing, the scenario keeps waiting for a '
  + 'written answer). Only a link our redirection tracks wakes it (a template created with create_template or in the '
  + 'console; not one imported from Meta), and a tap does not reopen the 24-hour window. '
  + '(2) { "message": { "texte", "fichier"?, "lien"? }, "reponses"?, "autre_reponse"?, "suite"? }: a free message within the '
  + `24-hour window. "texte": ${TEXTE_MAX_SIMPLE} characters, ${TEXTE_MAX_AVEC_FICHIER_OU_BOUTON} with a file, quick replies or a link button. "fichier": `
  + `{ "url": a public https address (${LONGUEUR_URL_FICHIER_MAX} characters) of a JPEG, PNG or GIF image, an MP4 video or a PDF }, `
  + `${GARDE_DU_FICHIER}. "reponses": up to ${MAX_REPONSES_RAPIDES} quick replies { "texte", "suite" }, `
  + `${MAX_TEXTE_REPONSE_RAPIDE} characters each, distinct, in the order the contact sees them; with them, "autre_reponse" is `
  + 'the step when the contact writes. Without quick replies the message does not wait: "suite" is the next step. '
  + `"lien": { "texte": the button label (${LIEN_TEXTE_MAX} characters), "url": the http or https address it opens, written in `
  + 'full (no {{variable}}) }: ONE link button instead of quick replies, never with "reponses" (Meta sends one or the other), '
  + 'e.g. a booking link for a contact who has just written: no template, no Meta review, no consent to attest. Read back '
  + 'from the console too: keep it when rewriting a step that has it. The message does not wait: "suite" is the next step. '
  + '(3) { "agent": { "agent_id" }, "sorties"?, "si_humain"?, "sans_reponse"?, "sans_source"?, "si_plafond"?, "si_echec"? }: an '
  + 'active AI agent of the workspace (list_agents) holds the conversation and leaves it through one of its outputs. Without '
  + 'any output key, its stop rules, the hand-over to a human and no reply end the scenario, and no source, the cap and a '
  + `failure go to the team. "sorties": the stop rules followed (get_agent), each once as { "code", "suite" }, ${SORTIES_AGENT_MAX} `
  + 'at most; given, even empty, the outputs are wired as in the console: "si_humain" (it handed over to a human), '
  + '"sans_reponse" (no reply within the agent\'s delay), "sans_source" (no source to answer), "si_plafond" (turns, tool calls '
  + 'or budget exhausted), "si_echec" (the model or a send failed) each lead to their step, and an output not given leads '
  + 'nowhere: the team takes over (after a hand-over, through the agent\'s own escalation; after no reply, the workspace\'s '
  + 'responder). (4) { "humain": { "membre"?, "groupe"? } }: the conversation goes to the team (To handle); it ends the '
  + 'scenario. Without membre or groupe, to the shared pool; "membre": a member id (list_members), the conversation is '
  + 'assigned to them; "groupe": a group id (list_groups, Business and Enterprise plans), its rule hands it to an agent or '
  + 'the group keeps it; never both. '
  + '(5) { "question": { "texte", "champ"?, "bouton"?, "ranger_choix"?, "fichiers_attendus"?, "sans_reponse_apres"? }, "menu"?, '
  + `"fichier_recu"?, "autre_reponse"?, "suite"?, "sans_reponse"? }: asks the contact and waits for the answer. "texte": ${TEXTE_QUESTION_MAX} characters. "champ": a `
  + 'field key (list_fields) that stores the written answer. "menu": a WhatsApp list of up to '
  + `${LIGNES_MENU_MAX} lines { "titre", "description"?, "suite" } (titre ${TITRE_LIGNE_MAX} characters, distinct; description `
  + `${DESCRIPTION_LIGNE_MAX}); EVERY line needs its step; with a menu, "bouton" (${BOUTON_MENU_MAX} characters) labels the button `
  + 'that opens the list, "ranger_choix": true stores the chosen title in "champ", and "autre_reponse" is the step when the '
  + 'contact writes; without a menu, "suite" is the step after the answer. "fichiers_attendus": the question waits for a file '
  + `(a photo of an invoice, a PDF), one or more of ${GENRES_PIECE.map((g) => `"${g}"`).join(', ')}, by its real type: then `
  + '"fichier_recu" (required with it, refused without) is played, and a file of another type goes like a written answer. "champ" '
  + 'receives a dated mention, never the file; an appel_api step placed after, whose call takes that field as a variable, sends '
  + 'a link to the file in its place, valid 15 minutes: that is how a system of the client stores or reads it (without "champ", '
  + 'the call has no file). No step reads what a file says. "sans_reponse_apres": { "valeur": a whole number '
  + `from 1, "unite": ${UNITES_ECHEANCE.map((u) => `"${u}"`).join(', ')} }, ${ECHEANCE_MAX_JOURS} days at most: then "sans_reponse" `
  + '(required with it, refused without) is played, e.g. { "humain": {} }. A reminder there must respect the 24-hour '
  + 'window: a free message or a question reaches the contact only within 24 hours of their last message; beyond, '
  + 'only a template does. '
  + `(6) { "action": [operations], "suite"? }: ${OPERATIONS_MAX} operations at most, played in order: { "etiquette": a tag `
  + `(${ETIQUETTE_MAX} characters) to add }, { "retirer_etiquettes": [tags] }, { "champ": a field key, "valeur": its value as text `
  + `(${VALEUR_CHAMP_RECETTE_MAX} characters, matching the field type) }, { "champ": a field key that is not a JSON field, `
  + `"remplir_avec": ${REMPLIR_AVEC.map((r) => `"${r}"`).join(' or ')} } (maintenant: the date and time the contact reaches the `
  + 'step, in the workspace time zone; derniere_saisie: the last message the contact wrote, empty if none), '
  + `{ "vider_champs": [field keys] }, lists of ${LISTE_OPERATION_MAX} at most, and { "ecrire_sheet": { "sheet": the id of a Sheet picked in the workspace, "onglet": its tab, "mode"?: "mettre_a_jour_ou_ajouter" (default: the contact row, or a new one), "ajouter" (a new row on every pass) or "mettre_a_jour" (the contact row only), "colonne_telephone": the header of the phone column (always written, it finds the contact row), "colonne_espace"?: the header of a workspace-name column for a Sheet shared by several workspaces, "colonnes": [{ "entete": a header of the first row, then "champ": a field key, "valeur_calculee": "telephone", "date_ecriture", "resume" or "nom_espace", or "texte": a fixed text }] } } (Pro plan and above; ids, tabs and headers from get_google_sheets_state). Never the contact's consent. "suite": the next step. `
  + '(7) { "attente": { "valeur", "unite" } | { "date" } | { "heures_ouvrees": true }, "suite"? }: pauses the scenario, then '
  + `plays "suite". "valeur": a whole number from 1, "unite": ${UNITES_ATTENTE.map((u) => `"${u}"`).join(', ')}, `
  + `${SECONDES_ATTENTE_MAX} seconds at most in seconds and ${ATTENTE_MAX_JOURS} days at most in all; "date": a wall-clock date and `
  + `time in the workspace time zone, "YYYY-MM-DDTHH:MM", at most ${ATTENTE_MAX_JOURS} days after the write (refused beyond; `
  + 'already past: nobody waits); "heures_ouvrees": until the next '
  + 'business hours (get_business_hours). A wait cannot come before the first message. A wait of 24 hours or more, a date '
  + 'or business hours count as long waits: after them, a free message, a question or a form no longer reaches the '
  + 'contact who has not written within 24 hours; only a template does. '
  + '(8) { "formulaire": { "formulaire_id", "texte"?, "bouton"? }, "si_rempli"?, "autre_reponse"? }: sends a PUBLISHED '
  + 'WhatsApp form of the workspace (its id, from list_whatsapp_forms) within the 24-hour window, and waits. "texte": the '
  + `message above the button (${TEXTE_FORMULAIRE_MAX} characters; absent: "Formulaire : <form name>"), "bouton": the label of `
  + `the button that opens it (${BOUTON_FORMULAIRE_MAX} characters; absent: "Envoyer"). The answers are saved where the form `
  + 'says (get_whatsapp_form). "si_rempli": the step when the contact sends the form back (absent: it takes "autre_reponse"); '
  + '"autre_reponse": the step when the contact writes instead. '
  + '(9) { "extraire": { "source", "lignes" }, "suite"? }: reads a JSON field of the workspace ("source", where an API call '
  + `stores its answer) and stores values in other fields: "lignes", 1 to ${LIGNES_EXTRACTION_MAX} lines { "chemin", "champ", `
  + `"prendre"? }, "chemin" made of keys and ranks (order.status, items[0].name, items[-1] for the last; ${CHEMIN_EXTRACTION_MAX} `
  + 'characters; "" for the whole JSON), "champ" the field that receives it, "prendre": "valeur" (default) or "nombre" (the '
  + 'number of items of the list found). A missing path, or an empty or non-JSON source, EMPTIES the target field. '
  + '(10) { "email": { "boite", "modele", "destinataires" }, "suite"? }: sends an email of the workspace: "boite" a mailbox id '
  + `(list_email_accounts), "modele" an email template id (list_email_templates), "destinataires" 1 to ${DESTINATAIRES_EMAIL_MAX} distinct `
  + `{ "adresse": a written address (${ADRESSE_EMAIL_MAX} characters) } or { "champ": a contact field holding one, e.g. email, never name or `
  + 'wa_id }, the first in To, the others in Bcc. It goes on without waiting; a failure never stops the journey. Needs the email '
  + 'feature of the plan. (11) { "appel_api": { "appel_id", "champ"? }, "suite"? }: runs a call declared in the API connectors '
  + '(list_connector_calls, its id), whose address, method, variables and body live there; "champ" stores its answer (a JSON '
  + 'field receives it whole; absent, the call only sends). It goes on without waiting; a failure empties the field. (12) '
  + `{ "fonction_js": { "code", "source", "champ" }, "suite"? }: "code" (${CODE_JS_MAX} characters) is the body of a function that `
  + `receives the value of "source" (a field, or "${SOURCE_MAINTENANT}" for the date and time of the passage) and returns the result, `
  + 'stored in "champ"; a failure empties it. test_js_function tries the code. '
  + `(13) { "condition": [groups], "sinon"? }: tests 1 to ${FAMILLES_CONDITION_MAX} groups top to bottom, at once: the contact takes `
  + `the FIRST true one, otherwise "sinon". A group: { "nom"? (${NOM_FAMILLE_MAX} characters, shown on its output; absent: the `
  + 'default name of the console), "combiner"?: "all" (default: every condition is true) or "any" (at least one), "clauses": up to '
  + `${CLAUSES_FAMILLE_MAX} conditions, "suite"? }; a group or "sinon" without a step ends the scenario there. A condition is EXACTLY `
  + 'one of: { "champ": a field key (list_fields) or name, phone, bsuid, "operateur", "valeur"? }, the operators of its type as in '
  + `the console: text ${OPERATEURS_TEXTE.join(', ')}; number ${OPERATEURS_NOMBRE.join(', ')}; yes/no ${OPERATEURS_OUI_NON.join(', ')}; `
  + `JSON ${OPERATEURS_JSON.join(', ')}; date ${OPERATEURS_DATE.join(', ')} (before and after: "valeur" "now" or "YYYY-MM-DDTHH:MM" in `
  + 'the workspace time zone; older_than and newer_than: "duree": { "valeur": a whole number from 1, "unite": minutes, hours or '
  + `days }, ${DUREE_CONDITION_MAX_JOURS} days at most); the system fields "${CHAMP_DERNIER_MESSAGE}" (the date operators), `
  + `"${CHAMP_LANGUE}" (${OPERATEURS_LANGUE.join(', ')}; "valeur" a two-letter code), "${CHAMP_PAYS}" (is_one_of, "valeurs": 1 to `
  + `${PAYS_CONDITION_MAX} two-letter codes, from the contact's number) and "${CHAMP_STATUT}" (${OPERATEURS_STATUT.join(', ')}; "valeur" one of `
  + `${STATUTS_CONVERSATION.join(', ')}: the Inbox statuses the conversation carries at that moment, several at once possible. Launched by a campaign, `
  + `from the Inbox or by a link, the condition reads the status just before the launch; in a scenario started by a message of the `
  + `contact, traitee and en_attente are already cleared by it, and a scenario does not act on a conversation the team holds). Or { "analyse": a field of the latest analysis, "operateur", `
  + `"valeur"? } (${AIDE_ANALYSE_CONDITION}), { "etiquette", "operateur": "has" or "not_has" }, { "jour": "is_weekday", `
  + '"is_weekend" or "is_one_of" with "jours": 0 (Sunday) to 6 }, { "heures_ouvrees": "within" or "outside" }, { "heure": "HH:MM", '
  + '"operateur": "before" or "after" }, { "coordonnees": "has_phone", "has_email" or "has_bsuid" }. A value is compared as '
  + 'written and never empty. Never the contact\'s consent: a condition on it stays in the console. '
  + '(14) { "vers_mba": {} }: hands the conversation to Meta\'s agent (the "Send to MBA" block, nothing to set): it ends '
  + 'the scenario, and the agent answers the contact\'s last message at once, whoever answers the workspace; switched off '
  + '(get_meta_agent), the conversation goes to the team instead. A scenario that sends nothing and only hands over '
  + '(vers_mba or humain, after actions or conditions; never after an attente, refused like a wait before a send) is '
  + 'written with ouverture null, for an automation, the default responder or an AI agent tool to start it; a send (send_scenario_to_contact, launch_campaign, POST /v1/sends) '
  + 'refuses it. '
  + '(15) { "rcs": { "texte", "image"?, "boutons"? }, "reponses"?, "si_injoignable"?, "suite"? }: an RCS message, the "RCS message" '
  + 'block of the console, sent through the RCS channel of the workspace (get_rcs_channel; Enterprise plan). '
  + `"texte": ${RCS_TEXTE_RECETTE_MAX} characters, ${RCS_TEXTE_AVEC_IMAGE_MAX} with an image; a {{field}} is filled from the contact's `
  + `record. "image": the https address of a JPEG, PNG or GIF header image (${RCS_IMAGE_URL_MAX} characters), which makes the message a card. `
  + `"boutons": up to ${RCS_BOUTONS_MAX} buttons (${RCS_BOUTONS_AVEC_IMAGE_MAX} with an image), in the order the contact sees them, `
  + 'each one of the six forms of create_rcs_message, without postbackData: { "kind": "reply", "text" }, { "kind": "openUrl", '
  + '"text", "url" }, { "kind": "dial", "text", "phoneNumber" }, { "kind": "calendar", "text", "title" (100 characters), '
  + '"description"? (500), "startAt", "endAt" (YYYY-MM-DDTHH:MM:SS, or a {{field}}) }, { "kind": "showLocation", "text", '
  + `"latitude", "longitude", "label"? (100) }, { "kind": "requestLocation", "text" }; "text" ${RCS_LIBELLE_MAX} characters, never blank, two `
  + 'reply buttons never with the same text. "reponses": one { "texte", "suite" } per reply button, "texte" being its exact '
  + 'text; EVERY reply button needs one, if need be { "humain": {} }. "si_injoignable": the step when RCS cannot reach the '
  + 'contact (a phone without RCS, a message not delivered), most often a WhatsApp template in its place. "suite": without '
  + 'reply buttons, the step once the message is delivered; with them, the step when the contact writes instead of tapping. '
  + 'A carousel stays in the console. '
  + `At most ${PROFONDEUR_MAX_RECETTE} steps deep, ${MAX_NODES} steps and ${MAX_FICHIERS_RECETTE} distinct files.`;

const RECETTE: Record<'nom' | 'entree', ProprieteEntree> = {
  nom: {
    type: 'string', minLength: 1, maxLength: NOM_SCENARIO_MAX,
    description: `The scenario name, unique in the workspace (case-insensitive), ${NOM_SCENARIO_MAX} characters.`,
  },
  entree: { type: 'object', description: `The first step of the scenario. ${FORME_ETAPE}` },
};

/** Un scénario du Builder désigné par son identifiant ou son code ; repris par `prepare_campaign` (B10, livraison 9c). */
export const SCENARIO: ProprieteEntree = {
  type: 'string', minLength: 1, maxLength: 100,
  description: 'The scenario id, or its scn_ code (create_scenario, get_scenario, list_scenarios).',
};

const PUBLIE = 'Without brouillon, the write PUBLISHES at once: a published scenario writes to nobody until a send '
  + '(send_scenario_to_contact, launch_campaign, POST /v1/sends), the default responder (set_default_responder) or an AI '
  + 'agent tool that targets it (a block, a launch, a chained step) starts it. Publishing a new version withdraws the '
  + 'autonomy of such tools that acted on their own: nobody saw this version, the result names them, and giving it back '
  + 'stays a click in the console. '
  + 'With brouillon: true, only the DRAFT is written and only its test link plays it (get_scenario_test_link), without '
  + 'sending its emails nor running its API calls unless the published version has the very same block: propose_go_live (action "publier") then '
  + 'shows it to an administrator, whose click publishes it. Prepare every change for a person that way. '
  + 'A recipe with an email or appel_api step is refused without brouillon: the page of propose_go_live names the emails '
  + 'and calls it makes, and the contact data they take, before the click. '
  + 'A rule added to an AI agent after the write is not wired: it goes to the team until the scenario is replaced.';

/** `brouillon` (lot 1 du CSM virtuel, B4) : n'écrire que la version de travail. Absent ou faux : l'écriture publie. */
const BROUILLON: ProprieteEntree = {
  type: 'boolean',
  description: 'true: write the DRAFT only (nothing published; only its test link plays it, without its new emails and API calls; propose_go_live publishes it on an '
    + 'administrator\'s click). Absent or false: the write publishes at once.',
};

/**
 * La simulation (lot 1 du CSM virtuel, B6) : ses bornes, annoncées dans le schéma et la description de l'outil.
 * 🔴 Les valeurs de la fiche fictive sont bornées comme celles d'une vraie fiche (`VALEUR_CHAMP_RECETTE_MAX`, la borne
 * d'un champ texte) : sans borne, des blocs « Extraire du JSON » recopiaient une valeur de plusieurs centaines de Ko
 * à chaque ligne et figeaient la copie de l'API (relecture du lot F) ; la sortie a en plus son budget (`SORTIE_MAX`).
 */
const REPONSES_SIMULEES_MAX = 20;
const CHAMPS_FICTIFS_MAX = 50;
/** Un choix se donne par son texte (une ligne de menu en a 24, un bouton 20, une réponse de template 25). */
const CHOIX_SIMULE_MAX = 200;
/** Une réponse écrite : la longueur d'un message texte WhatsApp. */
const TEXTE_SIMULE_MAX = 4096;

/** Les réponses du contact fictif, chacune d'une seule forme, ou un refus qui dit laquelle ne va pas, et pourquoi. */
function reponsesSimulees(brut: unknown): ReponseSimulee[] {
  if (!Array.isArray(brut)) throw new RefusOutil('paramètre « reponses » : une liste', 'invalid_args');
  if (brut.length > REPONSES_SIMULEES_MAX) throw new RefusOutil(`paramètre « reponses » : ${REPONSES_SIMULEES_MAX} au plus`, 'invalid_args');
  return brut.map((r, i) => {
    const o = r !== null && typeof r === 'object' && !Array.isArray(r) ? (r as Record<string, unknown>) : {};
    const cles = Object.keys(o);
    const trop = (cle: string, max: number): never => {
      throw new RefusOutil(`paramètre « reponses[${i}].${cle} » : ${max} caractères au plus`, 'invalid_args');
    };
    if (cles.length === 1 && typeof o.choix === 'string' && o.choix.trim() !== '') return o.choix.length <= CHOIX_SIMULE_MAX ? { choix: o.choix } : trop('choix', CHOIX_SIMULE_MAX);
    if (cles.length === 1 && typeof o.texte === 'string' && o.texte.trim() !== '') return o.texte.length <= TEXTE_SIMULE_MAX ? { texte: o.texte } : trop('texte', TEXTE_SIMULE_MAX);
    if (cles.length === 1 && o.sans_reponse === true) return { sans_reponse: true as const };
    // Le formulaire renvoyé et le clic sur un bouton lien (7g-7) : les deux sorties des blocs neufs de la recette.
    if (cles.length === 1 && o.formulaire_rempli === true) return { formulaire_rempli: true as const };
    if (cles.length === 1 && typeof o.clic === 'string' && o.clic.trim() !== '') return o.clic.length <= CHOIX_SIMULE_MAX ? { clic: o.clic } : trop('clic', CHOIX_SIMULE_MAX);
    // La sortie d'un agent IA, que la simulation ne joue jamais (7g-9).
    if (cles.length === 1 && typeof o.sortie_agent === 'string' && o.sortie_agent.trim() !== '') return o.sortie_agent.length <= CHOIX_SIMULE_MAX ? { sortie_agent: o.sortie_agent } : trop('sortie_agent', CHOIX_SIMULE_MAX);
    // Un fichier envoyé par le contact fictif, par son genre (la Question qui attend un fichier).
    if (cles.length === 1 && GENRES_PIECE.includes(o.fichier as GenrePiece)) return { fichier: o.fichier as GenrePiece };
    throw new RefusOutil(`paramètre « reponses[${i}] » : exactement un de { "choix": texte }, { "texte": texte }, { "sans_reponse": true }, { "formulaire_rempli": true }, { "clic": texte }, { "sortie_agent": texte }, { "fichier": ${GENRES_PIECE.join(' | ')} }`, 'invalid_args');
  });
}

/** La fiche de départ du contact fictif : des valeurs de champ en texte et des étiquettes, bornées. */
function contactFictif(brut: unknown): ContactFictif {
  if (brut === undefined || brut === null) return {};
  if (typeof brut !== 'object' || Array.isArray(brut)) throw new RefusOutil('paramètre « contact » : un objet { champs?, etiquettes? }', 'invalid_args');
  const o = brut as Record<string, unknown>;
  const inconnue = Object.keys(o).find((k) => k !== 'champs' && k !== 'etiquettes');
  if (inconnue !== undefined) throw new RefusOutil(`paramètre « contact » : clé inconnue « ${inconnue} »`, 'invalid_args');
  const champs: Record<string, string> = {};
  if (o.champs !== undefined) {
    if (o.champs === null || typeof o.champs !== 'object' || Array.isArray(o.champs)) throw new RefusOutil('paramètre « contact.champs » : un objet clé vers valeur', 'invalid_args');
    const entrees = Object.entries(o.champs as Record<string, unknown>);
    if (entrees.length > CHAMPS_FICTIFS_MAX) throw new RefusOutil(`paramètre « contact.champs » : ${CHAMPS_FICTIFS_MAX} au plus`, 'invalid_args');
    for (const [k, v] of entrees) {
      if (k.length > LONGUEUR_CHAMP_MAX) throw new RefusOutil(`paramètre « contact.champs » : une clé de ${LONGUEUR_CHAMP_MAX} caractères au plus`, 'invalid_args');
      if (typeof v !== 'string') throw new RefusOutil(`paramètre « contact.champs.${k} » : une valeur en texte`, 'invalid_args');
      if (v.length > VALEUR_CHAMP_RECETTE_MAX) {
        throw new RefusOutil(`paramètre « contact.champs.${k} » : ${VALEUR_CHAMP_RECETTE_MAX} caractères au plus, comme sur une fiche`, 'invalid_args');
      }
      champs[k] = v;
    }
  }
  let etiquettes: string[] = [];
  if (o.etiquettes !== undefined) {
    if (!Array.isArray(o.etiquettes) || o.etiquettes.length > CHAMPS_FICTIFS_MAX
      || o.etiquettes.some((e) => typeof e !== 'string' || e.length > ETIQUETTE_MAX)) {
      throw new RefusOutil(`paramètre « contact.etiquettes » : une liste de ${CHAMPS_FICTIFS_MAX} textes de ${ETIQUETTE_MAX} caractères au plus`, 'invalid_args');
    }
    etiquettes = o.etiquettes as string[];
  }
  return { champs, etiquettes };
}

/** Le booléen `brouillon`, ou un refus : jamais deviné. */
function optionBrouillon(args: Record<string, unknown>): { brouillon: boolean } {
  const b = args.brouillon;
  if (b === undefined || b === null) return { brouillon: false };
  if (typeof b !== 'boolean') throw new RefusOutil('paramètre « brouillon » : true ou false', 'invalid_args');
  return { brouillon: b };
}

export const OUTILS_SCENARIOS: OutilMcp[] = [
  {
    ...ficheOutilMcp('create_scenario'),
    fonction: 'scenarios',
    description: 'Creates a scenario from a recipe. Returns its id and scn_ code, publie, and the published recipe read '
      + 'back with entreeCode (the nod_ code of the first step), empreinte and ouverture; with brouillon, these are null '
      + 'and brouillon holds the recipe and the empreinte to pass to update_scenario. ' + PUBLIE,
    annotations: ecriture('Create a scenario', false, false),
    entree: { type: 'object', properties: { ...RECETTE, brouillon: BROUILLON }, required: ['nom', 'entree'], additionalProperties: false },
    ecran: (_args, r) => ECRANS.scenario(lire(r, 'id')),
    async executer(deps, tenantId, args, personne) {
      const auteur = { userId: signataire(personne), acces: null };
      const options = optionBrouillon(args);
      const { brouillon: _b, ...recette } = args;
      return valeurOuRefus(await creerScenario(deps.scenariosApi, tenantId, recette, 'mcp', auteur, options));
    },
  },
  {
    ...ficheOutilMcp('get_scenario'),
    fonction: 'scenarios',
    description: 'Reads ANY scenario of the Builder. As a recipe, with its empreinte, needed by update_scenario: publie (it '
      + 'has a published version), recette and empreinte of the published version (null for a scenario that only exists as '
      + 'a draft, or whose published version a recipe cannot say), and brouillon, the draft waiting to be published, with '
      + 'its own recette and empreinte (null without draft; brouillonNonDecrit: a draft from the console that a recipe '
      + 'cannot say). What a recipe cannot say (a "Go to" step, branches that join, a carousel, '
      + 'a team hand-off aimed at both a member and a group, a condition on consent...) is read anyway, as a '
      + 'read-only view: graph (the published version) and draft_graph (the draft), null when a recipe says them. Each '
      + 'holds not_describable (why; only the console editor rewrites it, update_scenario cannot), entry (the id of the '
      + 'first block) and blocks: id, code (nod_), type, name, summary (its line in the console), content (what it does) '
      + 'and outputs (output: the exit as the editor stores it, next for the plain exit; label: the text of a button, a '
      + 'menu line, a Condition family or an agent output, when known; to: the id of the block it leads to). starts: what '
      + 'launches it or still holds to it, read as the console reads it: windows (the starts the Builder shows: block, null '
      + 'for the entry; window, open or closed there; by, what starts it, null for a message of the contact), used_by (what '
      + 'uses it, as the console names it when it refuses to delete it: automations, scheduled campaigns, ads, widgets, chain '
      + 'links, the default responder, Shopify automations, "Go to" steps of other scenarios), agent_tools (the AI agent '
      + 'tools that target it, and the agent that carries each), test_link (it has a test link), contacts_in_progress '
      + '(contacts waiting in it for an answer or a wake-up) and drafts (the draft campaigns and draft ads that name it, '
      + 'which its deletion would leave without it). A recipe read here can still be refused by update_scenario '
      + 'when nothing would leave at launch, e.g. one that begins with an attente (a console automation may); a scenario that '
      + 'only hands over (vers_mba or humain) is written all the same, with ouverture null.',
    annotations: lecture('Read a scenario'),
    entree: { type: 'object', properties: { scenario: SCENARIO }, required: ['scenario'], additionalProperties: false },
    async executer(deps, tenantId, args) {
      // Tout scénario du Builder (B10, livraison 7g-6) : ce que la recette ne dit pas se rend en vue, jamais refusé.
      const vue = valeurOuRefus(await lireScenarioEnLecture(deps.scenariosApi, tenantId, texteObligatoire(args, 'scenario', 100)));
      return { ...vue, starts: await ceQuiLeLance(deps, tenantId, vue.id) };
    },
  },
  {
    ...ficheOutilMcp('simulate_scenario'),
    fonction: 'scenarios',
    description: 'Plays a scenario for a FICTITIOUS contact and sends nothing, calls no connector, writes nothing: returns '
      + 'each step (the effects planned: messages with their file or link button, questions, tags, fields), what the scenario then waits for (the choices '
      + 'offered, the no-answer delay), the exit each answer takes and the field it fills, and how it ends (fin.etat: '
      + 'equipe, termine, repondeur, agent_ia, agent_de_meta, autre_scenario, attend_une_reponse, reponse_impossible). '
      + 'version: "brouillon" or "publie"; absent, the draft when there is one, otherwise the published version. '
      + `reponses: the contact's answers in order, ${REPONSES_SIMULEES_MAX} at most, each EXACTLY one of { "choix": the text `
      + 'of a button, quick reply or menu line }, { "texte": a written answer }, { "sans_reponse": true } (the no-answer '
      + 'delay runs out), { "formulaire_rempli": true } (the contact sends back the form a Form step sent), { "clic": the '
      + 'text of a link button of the template sent, listed in attente.reponse.liens } (it takes that link\'s si_clic step; '
      + 'a link without one wakes nothing, said as reponse_impossible), { "sortie_agent": the output an AI agent leaves by, '
      + 'among attente.reponse.sorties_agent: one of its stop rule codes, humain, sans_source, plafond or echec }: an AI agent '
      + 'is never played, it is named in non_joue, and this answer (or { "sans_reponse": true }, its no-reply delay) says '
      + `which output it takes; without one, the simulation stops at the agent (agent_ia); { "fichier": ${GENRES_PIECE.join(' | ')} }, `
      + 'a file the contact sends: one of attente.reponse.fichiers plays fichier_recu, any other goes like a written answer. A Condition plays on the '
      + 'fictitious record (contact.champs, contact.etiquettes) and takes the branch the scenario would. The contact has just written when the scenario '
      + 'starts with a message; started by a template, it is held as not having written until its first answer (the window '
      + 'stays closed). A wait or a delay of 24 hours or more without a reply closes the WhatsApp window, as in production, and '
      + 'a link tap does not reopen it: a message sent after it, window closed, is refused by Meta, and its choices are not '
      + 'offered. An email, an API call or a JS function is named in non_joue, never sent nor run: '
      + 'the field it would fill keeps the contact\'s starting value, so give one in contact.champs to try a branch. Not '
      + 'simulated, so said here: the answers of a sent-back form (the fields it fills keep their starting value), the space\'s business '
      + 'hours (a Condition on them takes the closed branch, a wait until they open does not wait), the contact\'s name, '
      + 'phone, language, last message received and latest analysis (empty for a Condition), and Meta\'s agent as the space\'s responder (a template without a '
      + 'button waits here, while in production the next step leaves at once). The output stops at '
      + `${SORTIE_MAX} characters. Show the person two contacts (one who goes to the end, one who goes to the team) `
      + 'before propose_go_live.',
    annotations: lecture('Simulate a scenario'),
    entree: {
      type: 'object',
      properties: {
        scenario: SCENARIO,
        version: { type: 'string', enum: ['brouillon', 'publie'], description: 'Which version to play. Absent: the draft, otherwise the published one.' },
        reponses: {
          type: 'array', maxItems: REPONSES_SIMULEES_MAX,
          description: 'The fictitious contact\'s answers, in order: each exactly one of choix, texte, sans_reponse, formulaire_rempli, clic, sortie_agent, fichier.',
          items: {
            type: 'object',
            properties: {
              choix: { type: 'string', maxLength: CHOIX_SIMULE_MAX, description: 'The text of a button, quick reply or menu line.' },
              texte: { type: 'string', maxLength: TEXTE_SIMULE_MAX, description: 'A written answer.' },
              sans_reponse: { type: 'boolean', enum: [true], description: 'The no-answer delay runs out.' },
              formulaire_rempli: { type: 'boolean', enum: [true], description: 'The contact sends back the form a Form step sent.' },
              clic: { type: 'string', maxLength: CHOIX_SIMULE_MAX, description: 'The text of a link (URL) button of the template sent.' },
              sortie_agent: { type: 'string', maxLength: CHOIX_SIMULE_MAX, description: 'The output an AI agent leaves by: a stop rule code, humain, sans_source, plafond or echec.' },
              fichier: { type: 'string', enum: [...GENRES_PIECE], description: 'A file of this type, sent by the contact.' },
            },
            additionalProperties: false,
          },
        },
        contact: {
          type: 'object',
          description: 'Optional starting record, read by the conditions.',
          properties: {
            champs: {
              type: 'object',
              description: `Field key (${LONGUEUR_CHAMP_MAX} characters at most) to text value (${VALEUR_CHAMP_RECETTE_MAX} characters at most, as on a real record), ${CHAMPS_FICTIFS_MAX} at most.`,
            },
            etiquettes: {
              type: 'array', maxItems: CHAMPS_FICTIFS_MAX, items: { type: 'string', maxLength: ETIQUETTE_MAX },
              description: 'The contact\'s tags.',
            },
          },
          additionalProperties: false,
        },
      },
      required: ['scenario', 'reponses'],
      additionalProperties: false,
    },
    async executer(deps, tenantId, args) {
      const ref = texteObligatoire(args, 'scenario', 100);
      const reponses = reponsesSimulees(args.reponses);
      const contact = contactFictif(args.contact);
      const version = args.version;
      if (version !== undefined && version !== 'brouillon' && version !== 'publie') {
        throw new RefusOutil('paramètre « version » : brouillon ou publie', 'invalid_args');
      }
      const ligne = await deps.scenariosApi.scenarios.lireParApi(tenantId, ref);
      if (!ligne) throw new RefusOutil('scénario introuvable dans cet espace', 'not_found');
      const brouillon = ligne.draftGraph && ligne.draftGraph.nodes.length > 0 ? ligne.draftGraph : null;
      const publie = ligne.graph.nodes.length > 0 ? ligne.graph : null;
      const graphe = version === 'publie' ? publie : version === 'brouillon' ? brouillon : (brouillon ?? publie);
      if (graphe === null) {
        throw new RefusOutil(version === 'publie' || (version === undefined && brouillon === null)
          ? 'ce scénario n’a pas de version publiée' : 'ce scénario n’a pas de brouillon', 'conflict');
      }
      return { scenario: ligne.id, version: graphe === brouillon ? 'brouillon' : 'publie', ...simulerParcours(graphe, reponses, contact) };
    },
  },
  {
    ...ficheOutilMcp('get_scenario_test_link'),
    fonction: 'scenarios',
    description: 'The test link of a scenario, as in the console: a WhatsApp link to the workspace number with a test word '
      + 'already typed (mot). Whoever sends that word from their own phone goes through the scenario as its draft stands '
      + 'now (its published version when it has no draft), without it going live: the way to try a draft from a phone '
      + 'before propose_go_live. An email or API call step of the draft runs only if the published version has the very same '
      + 'step; otherwise it is skipped and logged. The word stays the same for the scenario. lien and numero are null while no number is '
      + 'connected. When Meta\'s agent answers everyone in this workspace, it also replies to the test word: the tester '
      + 'then sees two voices.',
    // Le premier appel pose le jeton, puis le rend tel quel (comme le POST de la console) : une valeur stable du scénario,
    // lue par aucun autre outil. `AnnotationsMcp` ne connaît que la lecture et l'écriture destructive : c'est une lecture.
    annotations: lecture('Get the test link of a scenario'),
    entree: { type: 'object', properties: { scenario: SCENARIO }, required: ['scenario'], additionalProperties: false },
    async executer(deps, tenantId, args) {
      const ligne = await deps.scenariosApi.scenarios.lireParApi(tenantId, texteObligatoire(args, 'scenario', 100));
      if (!ligne) throw new RefusOutil('scénario introuvable dans cet espace', 'not_found');
      // Le même jeton que la console : posé au premier appel, idempotent ensuite.
      const mot = await deps.liensDeTest.ensureTestToken(ligne.id, tenantId, newTestToken());
      if (mot === null) throw new RefusOutil('scénario introuvable dans cet espace', 'not_found');
      const numero = await deps.numeroAffiche(tenantId);
      return { scenario: ligne.id, mot, numero, lien: waMeTestLink(numero, mot) };
    },
  },
  {
    ...ficheOutilMcp('get_contact_journey'),
    fonction: 'scenarios',
    description: 'Where a real contact stands in a scenario, and what happened to them: their last runs (statut waiting '
      + `for an answer, sleeping until reprise, inbox once handed to the team, done; bloc, the block they wait on; the ${PARCOURS_MAX} latest), the `
      + `blocks they passed (passages, oldest first, ${PASSAGES_MAX} at most: sent, delivered, read, failed, reply_button `
      + `with its exit, reply_text; within those runs, 90 days at most), and the ${ERREURS_DU_CONTACT} last delivery errors of their number (Meta's code and message). Blocks are `
      + 'named from the scenario (id, type, code). Use it to follow the first real conversations after propose_go_live '
      + 'and to give the cause of a failure; list_delivery_errors and list_system_errors cover the whole workspace.',
    annotations: lecture('Read a contact journey'),
    entree: {
      type: 'object',
      properties: {
        scenario: SCENARIO,
        phone: { type: 'string', minLength: 1, maxLength: 32, description: 'The contact\'s number, with the country code (+33612345678).' },
      },
      required: ['scenario', 'phone'],
      additionalProperties: false,
    },
    async executer(deps, tenantId, args) {
      const ligne = await deps.scenariosApi.scenarios.lireParApi(tenantId, texteObligatoire(args, 'scenario', 100));
      if (!ligne) throw new RefusOutil('scénario introuvable dans cet espace', 'not_found');
      const phone = e164DepuisSaisie(texteObligatoire(args, 'phone', 32));
      if (phone === null) throw new RefusOutil('numéro illisible : donnez-le au format international (+33612345678)', 'invalid_args');
      const c = await deps.contacts.findByPhone(tenantId, phone);
      if (!c) throw new RefusOutil('aucun contact avec ce numéro dans cet espace', 'not_found');
      const waId = waIdOf(c.phoneE164, c.bsuid, null);
      const d = waId ? await deps.deroule.lire(tenantId, ligne.id, waId) : { parcours: [], passages: [] };
      // Un bloc se nomme par le scénario : celui d'un parcours de test vit dans le brouillon, les autres dans le publié.
      const blocs = new Map([...(ligne.draftGraph?.nodes ?? []), ...ligne.graph.nodes].map((n) => [n.id, {
        id: n.id, type: n.type, ...(typeof n.data.code === 'string' && n.data.code !== '' ? { code: n.data.code } : {}),
      }]));
      const bloc = (id: string) => blocs.get(id) ?? { id };
      // Le journal cherche le numéro par morceau : un numéro plus long qui le contient n'est pas ce contact.
      const chiffres = phone.replace(/\D/g, '');
      const erreurs = (await deps.erreurs.lister(tenantId, { telephone: chiffres, limit: ERREURS_DU_CONTACT }))
        .filter((e) => e.telephone.replace(/\D/g, '') === chiffres);
      return {
        contact: { id: c.id, phone },
        scenario: { id: ligne.id, nom: ligne.name },
        parcours: d.parcours.map((p) => ({ ...p, bloc: p.bloc === null ? null : bloc(p.bloc) })),
        passages: d.passages.map((p) => ({ ...p, bloc: bloc(p.bloc) })),
        erreurs_de_livraison: erreurs,
      };
    },
  },
  {
    ...ficheOutilMcp('list_delivery_errors'),
    fonction: null,
    description: 'The delivery error log of the console: what Meta answered when a message (campaign, scenario, free '
      + 'message) did not leave or did not arrive, newest first, with the number, the contact, Meta\'s code and message. '
      + `limit: the ${ERREURS_MAX} most recent at most (default 50): narrow with q (the text), telephone (a number) or code (one of Meta's codes).`,
    annotations: lecture('List delivery errors'),
    entree: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: ERREURS_MAX, description: 'How many errors, newest first.' },
        q: { type: 'string', maxLength: RECHERCHE_ERREURS_MAX, description: 'Text searched in the error, the campaign or the contact.' },
        telephone: { type: 'string', maxLength: RECHERCHE_ERREURS_MAX, description: 'A number, or part of it.' },
        code: { type: 'integer', minimum: 0, description: 'One of Meta\'s error codes (131026, 131049...).' },
      },
      additionalProperties: false,
    },
    async executer(deps, tenantId, args) {
      const code = args.code;
      if (code !== undefined && code !== null && !(typeof code === 'number' && Number.isInteger(code) && code >= 0)) {
        throw new RefusOutil('paramètre « code » : un code d’erreur de Meta, un entier', 'invalid_args');
      }
      const q = rechercheFacultative(args, 'q');
      const telephone = rechercheFacultative(args, 'telephone');
      const erreurs = await deps.erreurs.lister(tenantId, {
        limit: entierBorne(args, 'limit', 50, 1, 100),
        ...(q ? { q } : {}), ...(telephone ? { telephone } : {}), ...(typeof code === 'number' ? { code } : {}),
      });
      return { erreurs };
    },
  },
  {
    // Les contacts derrière un code de `get_error_stats` (B10, livraison 7f-1), par la fonction de la route de la console
    // (`contactsDuCode`) et son câblage (`chiffres.route`). Les mêmes lignes que `list_delivery_errors`, sans personne
    // exigée comme lui ; la fonction de sa route, la console.
    ...ficheOutilMcp('list_error_contacts'),
    fonction: 'console',
    description: 'The contacts reached by one Meta error code on the campaign sends of the period (default: the last 30 '
      + 'days; get_error_stats gives the codes), newest first: each failure with the number called, the contact (id, name), '
      + 'the campaign, Meta\'s message, its origin (envoi: refused at sending; livraison: sent, then reported failed) and '
      + `its time. campaign_ids or template_names narrow to some campaigns or templates. ${ERREURS_MAX} at most: tronque says `
      + 'the list was cut. The same list as the console\'s Statistics screen when a code is opened.',
    annotations: lecture('List the contacts of an error code'),
    entree: {
      type: 'object',
      properties: {
        code: { type: 'integer', minimum: 0, maximum: CODE_ERREUR_MAX, description: 'A Meta error code, as get_error_stats returns it (131049...).' },
        du: ENTREE_PERIODE.du!, au: ENTREE_PERIODE.au!,
        campaign_ids: {
          type: 'array', items: { type: 'string', format: 'uuid' }, maxItems: LISTE_FILTRE_MAX,
          description: 'Only these campaigns (their campaign_id, from get_error_stats or list_campaigns).',
        },
        template_names: {
          type: 'array', items: { type: 'string', minLength: 1, maxLength: BORNES_MODELE.nom }, maxItems: LISTE_FILTRE_MAX,
          description: 'Only the campaigns of these templates.',
        },
      },
      required: ['code'],
      additionalProperties: false,
    },
    async executer(deps, tenantId, args) {
      const code = limiteEntiere(args.code, 'code', 0, CODE_ERREUR_MAX);
      const { range } = lirePeriode({ du: args.du, au: args.au });
      const campaignIds = listeDuFiltre(args, 'campaign_ids', estUuid, 'identifiants de campagne');
      const templateNames = listeDuFiltre(
        args, 'template_names', (v): v is string => typeof v === 'string' && v !== '' && v.length <= BORNES_MODELE.nom, 'noms de modèle',
      );
      return {
        periode: { du: range.from, au: range.to, fuseau: STATS_TZ },
        code,
        ...await contactsDuCode(deps.chiffres.route, tenantId, range, code, { campaignIds, templateNames }, ERREURS_MAX),
      };
    },
  },
  {
    ...ficheOutilMcp('list_system_errors'),
    fonction: null,
    description: 'The system half of the console\'s error log: the calls to the customer\'s own systems (an API call '
      + 'block, a connector) that did not succeed, newest first, with the HTTP status and the error. '
      + `limit: the ${ERREURS_MAX} most recent at most (default 50).`,
    annotations: lecture('List system errors'),
    entree: {
      type: 'object',
      properties: { limit: { type: 'integer', minimum: 1, maximum: ERREURS_MAX, description: 'How many errors, newest first.' } },
      additionalProperties: false,
    },
    async executer(deps, tenantId, args) {
      return { erreurs: await deps.erreurs.listerEchecsSysteme(tenantId, entierBorne(args, 'limit', 50, 1, 100)) };
    },
  },
  {
    ...ficheOutilMcp('update_scenario'),
    fonction: 'scenarios',
    description: 'Replaces a WHOLE scenario. Without brouillon, only a scenario created through the API or by a connected AI, '
      + 'and it is published. With brouillon: true, any scenario of the Builder, the console\'s included, as long as a '
      + 'recipe can say it: only its draft changes. Pass the empreinte read by get_scenario (the draft\'s when it has one, '
      + 'otherwise the published one): if the scenario changed in the meantime (in the console too), the call is refused '
      + 'instead of overwriting. A step where a contact can be waiting (attente, question, template, formulaire, agent, '
      + 'message with reponses) keeps its id, so that contact resumes there, when it stays at the same place or moves '
      + 'unchanged (the same step and the same steps after it); changed AND moved, or removed, it gets a new id and a contact '
      + 'waiting on it leaves the scenario: propose_go_live says so before a draft goes live, a direct replacement does not. '
      + 'Refused (unsendable_target) when nothing would leave at launch, e.g. a recipe that begins with an attente, even one '
      + 'get_scenario read from a console automation; a recipe that only hands over (vers_mba or humain) is written, with '
      + 'ouverture null. With brouillon, the name of a published scenario cannot change (a send '
      + 'may target it by name; rename_scenario renames it at once), and the result reads the scenario back as get_scenario does: a published version that a '
      + 'recipe cannot say comes as graph, its draft rewritten all the same. ' + PUBLIE,
    annotations: ecriture('Replace a scenario', true, false),
    entree: {
      type: 'object',
      properties: {
        scenario: SCENARIO,
        ...RECETTE,
        empreinte: { type: 'string', minLength: 1, maxLength: 100, description: 'The empreinte read by get_scenario or returned by the last write: brouillon.empreinte when the scenario has a draft, otherwise empreinte.' },
        brouillon: BROUILLON,
      },
      required: ['scenario', 'nom', 'entree', 'empreinte'],
      additionalProperties: false,
    },
    ecran: (_args, r) => ECRANS.scenario(lire(r, 'id')),
    async executer(deps, tenantId, args, personne) {
      const auteur = { userId: signataire(personne), acces: null };
      const ref = texteObligatoire(args, 'scenario', 100);
      const options = optionBrouillon(args);
      const { scenario: _ref, empreinte, brouillon: _b, ...recette } = args;
      const vue = valeurOuRefus(await remplacerScenario(
        deps.scenariosApi, tenantId, ref, recette, typeof empreinte === 'string' ? empreinte : undefined, 'mcp', auteur, options,
      ));
      // 🔴 Publié par Claude, personne ne l'a vu : les outils d'agent autonomes qui le visent perdent leur autonomie (relecture de la 7g-3).
      return options.brouillon ? vue : { ...vue, ...await autonomieApresPublication(deps.bibliothequeOutils, tenantId, vue.id) };
    },
  },
  /*
   * RENOMMER UN SCÉNARIO (lot « parité du lot 1 », point 4) : le crayon de la liste des scénarios de la console, pour tout
   * scénario du Builder, celui de la console compris. Le nom seul, tout de suite, comme dans la console : il ne change ni
   * ce qui part ni à qui. 🔴 Il casse en revanche un envoi par l'ancien NOM (`/v1/sends`), que l'outil dit.
   */
  {
    ...ficheOutilMcp('rename_scenario'),
    fonction: 'scenarios',
    description: 'Renames a scenario of the Builder, made in the console or by a connected AI, published or not, at once, as the '
      + 'pencil of the console Scenarios list does: only its name changes; its id, its scn_ code, what it sends and its '
      + `draft stay. The name is unique in the workspace (case and edge spaces ignored), ${NOM_SCENARIO_MAX} characters at most. `
      + 'An application that starts it BY ITS NAME through POST /v1/sends (target scenario) no longer finds it until it '
      + 'switches to the new name or, better, to its scn_ code (a change of case alone still finds it; a_savoir says which). A '
      + 'go-live waiting for a click that names it (publication, responder, deletion, a send) must be prepared again. '
      + 'Returns the old and the new name.',
    annotations: ecriture('Rename a scenario', true, false),
    entree: {
      type: 'object',
      properties: {
        scenario: SCENARIO,
        nom: { type: 'string', minLength: 1, maxLength: NOM_SCENARIO_MAX, description: `The new name, unique in the workspace, ${NOM_SCENARIO_MAX} characters at most.` },
      },
      required: ['scenario', 'nom'],
      additionalProperties: false,
    },
    ecran: () => LISTES.scenarios,
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const ref = texteObligatoire(args, 'scenario', 100);
      const r = valeurOuRefus(await renommerScenario(deps.scenariosApi, tenantId, ref, args.nom, 'mcp', { userId: p.userId, acces: null }));
      return {
        id: r.id, code: r.code, nom: r.nom, ancien_nom: r.ancienNom,
        a_savoir: r.ancienNom.trim().toLowerCase() === r.nom.trim().toLowerCase()
          ? 'Seule la casse change : un envoi par le nom le trouve toujours.'
          : `Une application qui l’envoyait par son nom (« ${r.ancienNom} », POST /v1/sends) doit passer au nouveau nom, ou mieux à son code ${r.code}.`,
      };
    },
  },
  {
    ...ficheOutilMcp('delete_scenario'),
    fonction: 'scenarios',
    description: 'Deletes a scenario. One created by create_scenario or through the API is deleted at once ({ id, supprime: '
      + 'true }). Any other (made in the console, or a copy made by duplicate_scenario, which is a console scenario) is NOT '
      + 'deleted here: the tool prepares its deletion and returns supprime false, its summary (recapitulatif) and go_live, '
      + 'the button of its yes: the link of the console page where an administrator clicks it (never you), after reading '
      + 'what the deletion cuts (the contacts in progress in it, the AI agent tools that target it, its test link, the draft '
      + 'campaigns and draft ads that name it, an application that starts it by its code or name). Show the summary, then '
      + 'give the link; get_go_live with go_live_id then tells what was done. Either way it is refused, the refusal naming '
      + 'it, while something uses it (an automation, a scheduled campaign, an ad, a widget, a chain link, the default '
      + 'responder, a "Go to" step of another scenario), and the click does nothing if what was shown has changed since (a '
      + 'tool that targets it, a draft that names it, one more contact in progress). It cannot be undone: a scenario made '
      + 'again has another code. get_scenario tells beforehand what starts it.',
    // Un scénario de la console : chaque appel prépare un nouveau oui, rien ne part avant le clic (pas idempotente).
    annotations: ecriture('Delete a scenario', false, false),
    entree: { type: 'object', properties: { scenario: SCENARIO }, required: ['scenario'], additionalProperties: false },
    ecran: () => LISTES.scenarios,
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const ref = texteObligatoire(args, 'scenario', 100);
      // 🔴 Un scénario fait dans la console part au OUI d'un admin (B10, livraison 7g-6, décision de la 7g), par la
      // suppression de la console : `supprimerScenario` le refuse toujours, l'API ne le supprime jamais. La marque
      // d'origine ne se pose qu'à la création : elle ne change pas entre cette lecture et le clic.
      const ligne = await deps.scenariosApi.scenarios.lireParApi(tenantId, ref);
      if (ligne?.origine === 'console') {
        const oui = issueOuRefus(await proposer(deps.misesEnLigne, tenantId, p, [{ type: 'suppression_scenario', scenario: ligne.id }]));
        return { id: ligne.id, supprime: false, recapitulatif: oui.recapitulatif, go_live: boutonDuOui(oui) };
      }
      return valeurOuRefus(await supprimerScenario(deps.scenariosApi, tenantId, ref, 'mcp', { userId: p.userId, acces: null }));
    },
  },
  /*
   * Faire PARTIR un scénario vers une personne (plan `2026-11-03-outil-envoyer-scenario.md`) : le trou de l'essai réel du
   * 2026-11-02, où il a fallu `POST /v1/sends` depuis un terminal. Le même envoi que `send_template_to_contact`
   * (`preparerEnvoiIndividuel`), cible `scenario`, au oui depuis B8 : l'outil prépare, le clic d'un admin envoie. Le
   * scénario se désigne par son identifiant, son code ou son nom, et le oui garde son code (`src/mise-en-ligne/envois.ts`).
   */
  {
    ...ficheOutilMcp('send_scenario_to_contact'),
    fonction: 'scenarios',
    description:
      'Prepares starting a published scenario for ONE person, even outside the 24-hour window, and returns its summary '
      + '(recapitulatif) and go_live, the button of its yes: the link of the console page where an administrator of the '
      + 'workspace clicks its start button. NOTHING IS SENT BEFORE THAT CLICK, which the person gives, never you: '
      + 'show the summary, then give the link. The click sends once, through the same path as POST /v1/sends: STOP, number '
      + 'unlinked or suspended, the plan\'s monthly templates. The scenario must open with an APPROVED template (or an RCS '
      + 'message); one that opens with a quick message, a question, a form or an AI agent is refused here, as it needs the '
      + 'person to have written within 24 hours. Its category is the one Meta gives the opening template (an RCS opening is '
      + 'recorded as utility). At the click, it takes the conversation back from a team member or an AI agent handling the '
      + 'person, and replaces a scenario the person was in. The click declares, on the user\'s behalf and under their '
      + 'responsibility, that the person agreed to receive their messages: the record becomes opted in (marketing '
      + 'included), with who declared it; consent is not a parameter. A person who sent STOP is refused. The person is '
      + 'designated by phone (with the country code: +33612345678) or contact_id; an unknown number creates its contact '
      + 'record at the click. values: one value per variable {{1}}, {{2}}... of the OPENING template body, in order (read '
      + 'the person\'s record with get_contact for their first name, for example). After the click, the first message '
      + 'goes out within the minute and the person\'s replies follow the scenario: get_go_live with go_live_id returns '
      + `send_id. ${LOURDE}`,
    // Rien ne part avant le clic d'un admin ; chaque appel prépare un nouveau oui : pas idempotente, rien chez un tiers.
    // Destructrice pour la règle du répertoire de Claude (voir `AnnotationsMcp`), comme l'envoi d'un modèle.
    annotations: ecriture('Send a scenario to a contact', false, false),
    entree: {
      type: 'object',
      properties: {
        scenario: {
          type: 'string', minLength: 1, maxLength: 200,
          description: 'The scenario id (list_scenarios), its scn_ code (create_scenario, get_scenario), or its name.',
        },
        phone: { type: 'string', pattern: '^\\+[1-9][0-9]{7,14}$', description: 'The number with the country code. Or contact_id.' },
        contact_id: { type: 'string', format: 'uuid', minLength: 36, maxLength: 36, description: 'The id of a contact record. Or phone.' },
        values: {
          type: 'array', maxItems: 50,
          items: { type: 'string', minLength: 1, maxLength: 1024, pattern: VALEUR_ACCEPTEE.source },
          description: 'One value per variable of the opening template body, in order ({{1}} then {{2}}...), without line '
            + 'breaks, tabs or more than four spaces in a row (Meta refuses them). Omitted or empty: the fields chosen in the '
            + 'opening block are used, when they cover every variable.',
        },
      },
      required: ['scenario'],
      additionalProperties: false,
    },
    ecran: () => LISTES.inbox,
    async executer(deps, tenantId, args, personne) {
      return preparerEnvoiIndividuel(deps, tenantId, args, personne, { type: 'envoi_scenario', scenario: texteObligatoire(args, 'scenario', 200) });
    },
  },
];
