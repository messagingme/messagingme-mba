import { ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import type { AnnotationsMcp, DepsMcp, OutilMcp } from './outils';
import { RefusOutil, booleen, dateAvecFuseau, entierBorne, limiteEntiere, refusDuCoeur, texteObligatoire, valeurOuRefus } from './saisie';
import { CHAMPS_CIBLE_EXCLUSIONS, CHAMPS_CIBLE_FILTRES, CHAMPS_CIBLE_IDENTIFIANTS, lireCibleMcp } from './cible';
import { ecriture, LOURDE, personneRequise, plafondCouteux, signataire } from './outils-agent';
import type { AnalyseEtResume, ContactFilters } from '../crm/contact-store.pg';
import { ACTIVITE_COMPLETE_DEPUIS, REPONSES_COMPLETES_DEPUIS, paysDuNumero } from '../crm/segments';
import { CLES_ACTIVITE, CLES_COMMANDES, CLES_LISANT_LA_REPONSE, CLES_SEGMENT, OP_SEGMENT } from '../../web/lib/partage/segments';
import { LONGUEUR_MAX_ETIQUETTE, nettoyerEtiquettes } from '../crm/poser-etiquette';
import { MAX_TAGS } from '../crm/contact-filters';
import { estUuid } from '../http/scope';
import { ASSIGNATIONS, preparerCampagne, refusDOuverture, type PreparationCampagneDeps } from '../http/preparation-campagne';
import { STATUT_REFUS_OFFRE, corpsRefusFonction } from '../offres/refus';
import { modeleDOuverture, ouvertureFigee } from '../workflow/ouverture-api';
import { canalDOuverture } from '../workflow/store.pg';
import { sansDisposition, type WorkflowGraph } from '../workflow/graph';
import { SCENARIO } from './outils-scenarios';
import { arreterCampagne, type CampagnesDep } from '../http/campaigns';
import { createCampaignWithRecipients, type CampaignRepoLike } from '../campaign/create';
import type { DepsLancement } from '../campaign/lancement';
import { eurosDisponibles, eurosManquants, messageManqueCredit } from '../credit-whatsapp/estimation';
import { canonique, empreinteEtat, type ConfirmationStore, type EtatConfirme } from '../campaign/confirmation';
import { modeleEnvoyable, numeroDEnvoi, type DepsModeleEnvoyable } from '../api/modele-envoi';
import { validateParamMapping } from '../crm/template';
import type { EchecsDeCampagne, PhoneNumberRow } from '../campaign/store.pg';
import { PAUSES_SANS_REPRISE, REFUS_HEURES_SANS_OUVERTURE, messageDePause, type MotifDePause } from '../campaign/pause';
import { RELANCE_131049 } from '../campaign/retry-sweep';
import { DEVENIRS, REPONDEURS_ETAGE } from '../campaign/etages';
import { devenirEffectif } from '../inbox/assignation-campagne';
import { horairesExploitables } from '../lib/heures-ouvrees';
import { LISTES } from './ecran';
import { lienConversationConsole } from '../lib/lien-conversation';
import { lireVue, proposer, reprendre, type VueMiseEnLigne } from '../mise-en-ligne/mise-en-ligne';
import { boutonDuOui } from './outils-mise-en-ligne';
import { SOCLE_FIELDS } from '../../web/lib/partage/champs';
import { champDEntete, enteteParDestinataire } from '../documents/entete';

/**
 * Ce que les outils de campagne lisent et écrivent, en plus des contacts et de l'Inbox du MCP. 🔴 Les MÊMES objets que
 * la console et l'API publique (`src/index.ts`) : `route` est le câblage de la route des campagnes, `modeles` celui de
 * `POST /v1/sends`. Un second câblage dériverait, et l'assistant préparerait avec d'autres garde-fous.
 */
export interface DepsCampagnesMcp {
  campagnes: {
    route: PreparationCampagneDeps & DepsLancement & {
      repo: CampaignRepoLike & {
        /** Supprime un brouillon jamais lancé (la garde métier de la console). */
        deleteDraftCampaign(campaignId: string, tenantId: string): Promise<boolean>;
        /** Déprogramme : la campagne programmée redevient un brouillon (`control_campaign`, le bouton de la console). */
        cancelSchedule(campaignId: string, tenantId: string): Promise<boolean>;
        /** L'état que montre le récapitulatif, relu en base ; `null` hors de l'espace. */
        etatPourConfirmation(tenantId: string, campaignId: string): Promise<EtatConfirme | null>;
        /**
         * Le motif et l'échéance d'une pause (`prepare_resume`, et le oui d'une reprise) : `null` hors de l'espace.
         */
        pauseDe(tenantId: string, campaignId: string): Promise<{ motif: MotifDePause | null; jusqua: Date | null } | null>;
        apercuDestinataires(tenantId: string, campaignId: string, n: number): Promise<string[]>;
        desabonnesParmiLesDestinataires(tenantId: string, campaignId: string): Promise<number>;
        /** Les numéros WhatsApp de l'espace, comme la console les liste. */
        listPhoneNumbers(tenantId: string): Promise<PhoneNumberRow[]>;
        /** Les destinataires en échec, par pages après `apres` (`list_campaign_failures`, lot « parité du lot 1 », point 2). */
        listFailedRecipients(campaignId: string, tenantId: string, apres: string | null, limite: number): Promise<EchecsDeCampagne | null>;
      } & Pick<CampagnesDep, 'listCampaignSummaries' | 'getCampaignDetail' | 'stopWebhookCampaign' | 'archiveCampaign' | 'unarchiveCampaign'>;
    };
    /** La lecture du modèle chez Meta et le numéro de l'espace, ceux de `POST /v1/sends`. */
    modeles: DepsModeleEnvoyable;
    confirmations: ConfirmationStore;
  };
}

/** Les noms des premiers destinataires, montrés pour vérifier la cible (décision de Julien : cinq). */
export const NOMS_DU_RECAPITULATIF = 5;

/**
 * Ce qu'une campagne de scénario fige, dit par les récapitulatifs comme par la page du oui (B10, livraison 9d, décision de
 * Julien du 2026-12-03) : son ouverture (`EtatConfirme.ouverture`, relue en base), que le moteur compare au départ de chaque
 * contact ; une campagne créée avant la colonne n'est pas comparée, et la phrase le dit.
 */
const REGLE_OUVERTURE_FIGEE = 'Frozen on this opening, its variables and its category: if the scenario is published again with '
  + 'another opening template (or no longer opens with it), the next recipients receive nothing, and get_campaign gives the '
  + 'reason for each.';
const REGLE_OUVERTURE_D_AVANT = 'Prepared before scenario campaigns were frozen on their opening template: if the scenario is '
  + 'published again with another opening template, that template leaves with these variables, without checking consent again.';

/**
 * Le scénario d'une campagne de scénario, relu en base, comme les récapitulatifs le rendent (`prepare_campaign`, et la
 * reprise de `control_campaign`, B10, livraison 9c) : la version que la campagne lancerait, jamais un modèle vide, et ce
 * que la campagne fige de son ouverture (`opening_rule`, B10, livraison 9d).
 */
const scenarioRelu = (etat: EtatConfirme): { scenario?: { id: string | null; name: string; version: number | null; published_at: string | null; opening_rule: string } } =>
  (etat.scenario === null ? {} : {
    scenario: {
      id: etat.workflowId, name: etat.scenario.nom, version: etat.scenario.version, published_at: etat.scenario.publieeLe,
      opening_rule: etat.ouverture === null ? REGLE_OUVERTURE_D_AVANT : REGLE_OUVERTURE_FIGEE,
    },
  });
export const LONGUEUR_MAX_NOM_MODELE = 512;
export const LONGUEUR_MAX_LANGUE = 15;
export const LONGUEUR_MAX_NOM_CAMPAGNE = 120;
/**
 * LE DÉBIT D'UNE CAMPAGNE DE CLAUDE (B10, livraison 8d, décision de Julien du 2026-12-02) : celui de la jauge de la
 * console, ses bornes et son défaut (`DEBIT_MIN`, `DEBIT_MAX`, `DEBIT_DEFAUT` de `web/lib/campagne-chaine.ts`, que l'image
 * de l'API ne copie pas : `tests/mcp-prepare-campaign.test.ts` exige les mêmes valeurs), et non le défaut du serveur
 * (`CAMPAIGN_DEFAULT_RATE_PER_MINUTE`, 30) : deux campagnes identiques partiraient sinon à deux vitesses selon qui les a
 * préparées. 80 est la borne de saisie de la route ; le plafond du canal s'applique à l'envoi (`plafondDuCanal`).
 */
export const DEBIT_MIN_CAMPAGNE = 1;
export const DEBIT_MAX_CAMPAGNE = 80;
export const DEBIT_PAR_DEFAUT_CAMPAGNE = 60;

/** « dimanche 31 octobre 2027 à 10 h », « à 10 h 30 » : l'heure de Paris, telle qu'on la dit. */
export function dateDeParis(d: Date): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.weekday} ${p.day} ${p.month} ${p.year} à ${Number(p.hour)} h${p.minute === '00' ? '' : ` ${p.minute}`}`;
}

/**
 * Ce que `prepare_resume` répond d'une campagne qui n'est pas en pause : rien à reprendre. Jamais « mettez-la en pause
 * d'abord », qui ferait suspendre une campagne en plein envoi pour la reprendre.
 */
const REFUS_HORS_PAUSE: Record<string, string> = {
  draft: 'cette campagne est un brouillon, jamais lancée : il n’y a rien à reprendre',
  scheduled: 'cette campagne est programmée : elle partira à sa date, il n’y a rien à reprendre',
  running: 'cette campagne est en cours d’envoi : il n’y a rien à reprendre',
  completed: 'cette campagne est terminée : il n’y a rien à reprendre',
  failed: 'cette campagne a échoué : elle ne se reprend pas, get_campaign_stats dit ce qui est parti',
};

/**
 * Un refus d'une fonction partagée (préparation, modèle, numéro) devient un refus d'outil, avec sa phrase, sa famille
 * (le statut et le code de la fonction) et, pour un refus d'offre, l'adresse de l'offre à proposer.
 */
function refusDe(
  r: { refus: { statut: number; code: string; message: string } }
    | { ok: false; status: number; body: { error: string; code?: string; upgradeUrl?: string } },
): never {
  if ('refus' in r) throw refusDuCoeur(r.refus);
  const { error, code, upgradeUrl } = r.body;
  throw refusDuCoeur({ statut: r.status, message: error, ...(code === undefined ? {} : { code }), ...(upgradeUrl === undefined ? {} : { upgradeUrl }) });
}

/**
 * LES CAMPAGNES DEPUIS L'ASSISTANT (spec docs/superpowers/specs/2026-10-20-campagnes-depuis-claude-design.md) : trouver
 * des contacts, les étiqueter (une étiquette fige une cible ; un segment enregistré en garde les critères, B10, livraison
 * 7g-5), préparer une campagne de modèle en brouillon, la lancer
 * sur confirmation. 🔴 Aucun moteur neuf : chaque outil appelle ce que la console appelle (`parseBulkTarget`, l'action
 * en masse, `preparerCampagne`, `lancerCampagne`). La fonction d'offre est `console`, celle qui garde les campagnes de la
 * console : ce qu'un espace fait dans l'écran, il le fait depuis son assistant, et rien de plus.
 */

const lecture = (title: string): AnnotationsMcp => ({ title, readOnlyHint: true, openWorldHint: false });

/** Contacts rendus par `find_contacts` : de quoi vérifier une cible, pas une fiche entière (`get_contact` la donne). */
export const MAX_CONTACTS_TROUVES = 100;
/**
 * Le décalage de `find_contacts`, au plus (B10, livraison 8b), pour feuilleter la liste au-delà de sa première page : un
 * million, au-delà de tout espace réel ; un `offset` SQL relit chaque ligne qu'il saute. Annoncé dans le schéma.
 */
export const DECALAGE_MAX_CONTACTS = 1_000_000;

/**
 * Les étiquettes à POSER (`add_tags`) ou à RETIRER (`remove_tags`, B10, livraison 7g-4), distinctes du filtre `tags` de la
 * cible. Nettoyées comme toute pose (`nettoyerEtiquettes`, celle de l'action en masse) ; au-delà du plafond, refusées
 * plutôt que tronquées. Absentes : aucune.
 */
function etiquettesDonnees(v: unknown, cle: 'add_tags' | 'remove_tags'): string[] {
  if (v === undefined) return [];
  if (!Array.isArray(v) || !v.every((e) => typeof e === 'string')) throw new RefusOutil(`paramètre « ${cle} » : une liste d’étiquettes est attendue`, 'invalid_args');
  if (v.length > MAX_TAGS) throw new RefusOutil(`paramètre « ${cle} » : ${MAX_TAGS} étiquettes au plus`, 'invalid_args');
  const propres = nettoyerEtiquettes(v, MAX_TAGS);
  if (propres.length === 0) throw new RefusOutil(`paramètre « ${cle} » : au moins une étiquette non vide`, 'invalid_args');
  return propres;
}

/** La dernière analyse d'une fiche, sous les noms de `search_contacts`. */
function analyseVue(ar: AnalyseEtResume | undefined): Record<string, unknown> | null {
  const a = ar?.analyse ?? null;
  if (a === null) return null;
  return {
    intent: a.intention, sentiment: a.sentiment, satisfaction: a.satisfaction, urgency: a.urgence, resolved: a.resolue,
    topic: a.sujet, analyzed_at: a.analyseLe.toISOString(),
  };
}

/**
 * Ce que l'assistant doit savoir pour lire un segment (spec du 2026-10-31) : depuis quand TOUTES les commandes sont
 * suivies (et la coupure d'une boutique coupée), depuis quand l'activité est complète. Seulement si le critère est posé.
 * Depuis le lot 5 des segments Shopify enrichis, la fenêtre du dernier rattrapage TERMINÉ, que le suivi lit au mieux.
 * Depuis le lot 6b, la date de la dernière synchronisation des étiquettes Shopify, quand leur critère est posé.
 */
async function suiviDeLaReponse(deps: DepsMcp, tenantId: string, f: ContactFilters): Promise<Record<string, string>> {
  const cles = (f.fieldFilters ?? []).filter((x) => x.op === OP_SEGMENT).map((x) => x.key);
  const commandes = cles.some((k) => (CLES_COMMANDES as readonly string[]).includes(k) || k === CLES_SEGMENT.commandeVsAnalyse);
  const activite = cles.some((k) => (CLES_ACTIVITE as readonly string[]).includes(k));
  // Lot 7c : les critères qui lisent la réponse (« a écrit », « sans jamais écrire ») ; complète depuis cette date
  // seulement, « jamais écrit » veut dire « aucun message connu ». « A cliqué » seul ne lit aucune réponse.
  const reponses = cles.some((k) => (CLES_LISANT_LA_REPONSE as readonly string[]).includes(k));
  // Les étiquettes Shopify (lot 6b) : « telles que la dernière synchronisation les a lues », avec sa date.
  const etiquettes = cles.includes(CLES_SEGMENT.etiquetteShopify);
  const boutique = commandes || etiquettes ? (await deps.contacts.suiviSegments(tenantId)).boutique : null;
  // La date de la lecture des collections (lot 6a) : « telles qu'elles sont dans la boutique à la dernière lecture ».
  const collection = cles.includes(CLES_SEGMENT.collection);
  return {
    ...(commandes && boutique ? { orders_recorded_since: boutique.commandesDepuis.toISOString() } : {}),
    ...(collection && boutique?.collectionsLuesLe ? { collections_read_at: boutique.collectionsLuesLe.toISOString() } : {}),
    ...(etiquettes && boutique?.etiquettesSynchroLe ? { shopify_tags_synced_at: boutique.etiquettesSynchroLe.toISOString() } : {}),
    ...(commandes && boutique?.rattrapage ? { orders_backfilled_since: boutique.rattrapage.depuis.toISOString(), orders_backfilled_at: boutique.rattrapage.le.toISOString() } : {}),
    ...(boutique?.coupeeLe ? { shop_cut_at: boutique.coupeeLe.toISOString() } : {}),
    ...(activite ? { activity_complete_since: ACTIVITE_COMPLETE_DEPUIS } : {}),
    ...(reponses ? { reply_complete_since: REPONSES_COMPLETES_DEPUIS } : {}),
  };
}

/**
 * 🔴 Ce que dit tout refus d'une REPRISE : préparer à nouveau une campagne en pause en créerait une neuve, vers TOUS ses
 * destinataires, ceux déjà servis compris.
 */
const CONSIGNE_DE_REPRISE = 'Pour reprendre cette campagne : un autre bouton par control_campaign (prepare_resume). '
  + 'Ne la préparez jamais à nouveau : ce serait écrire une seconde fois à ses destinataires.';

/**
 * Ce que le clic a fait d'une campagne (B8), aux mots de l'outil : `sending`, `scheduled`, `resumed`, `already_launched`.
 * Un refus noté au clic (la limite des modèles du mois, le Crédit WhatsApp, une date passée) devient le refus de l'outil,
 * avec sa famille. Pas encore fini (en cours, ou coupé à nouveau) : l'état, à relire.
 */
function lancementDuOui(campaignId: string, v: VueMiseEnLigne, enPause: boolean): Record<string, unknown> {
  const r = v.actions[0]?.resultat ?? null;
  if (r === null) return { campaign_id: campaignId, status: v.etat === 'en_cours' ? 'in_progress' : 'interrupted', go_live_id: v.id };
  if (!r.ok) {
    const famille = r.code === 'plan_limit_reached' ? 'plan_limit' : r.code === 'whatsapp_credit_exhausted' ? 'credit_required' : r.code === 'not_found' ? 'not_found' : 'conflict';
    // 🔴 Une campagne en pause ne se prépare jamais à nouveau : la consigne de reprise suit tout refus.
    throw new RefusOutil(enPause ? `${r.message} ${CONSIGNE_DE_REPRISE}` : r.message, famille, { cause: r.code });
  }
  const status = r.etat === 'programmee' ? 'scheduled' : r.etat === 'reprise' ? 'resumed' : r.etat === 'deja_partie' ? 'already_launched' : 'sending';
  return { campaign_id: campaignId, status, recipients: 'destinataires' in r ? r.destinataires : null, summary: v.recapitulatif };
}

/**
 * 🔴 UN MODÈLE « UN DOCUMENT PAR DESTINATAIRE » N'OUVRE PAS UNE CAMPAGNE (lot C du plan du 2026-12-18, relecture du lot B).
 * Une campagne n'a pas de PDF propre à chaque contact : le moteur refuserait chacun APRÈS le clic (il ne prépare jamais le
 * fichier d'exemple d'un modèle marqué), sur une campagne déjà créée. Refusé ici, avant le brouillon, par la MÊME question
 * que les chemins d'envoi (`enteteParDestinataire`), et seulement quand elle mord : sur un en-tête DOCUMENT hors carrousel
 * (la règle de `enteteDocument`, `src/index.ts`), lu sur la liste en cache de `list_templates` et seulement pour un
 * modèle marqué. Un scénario envoie le document d'un champ de la fiche (`champDEntete`) : celui-là passe ; la marque de
 * l'API, que le bloc refuse, non.
 */
async function refusDocumentParDestinataire(deps: DepsMcp, tenantId: string, name: string, language: string, quoi: 'modele' | 'scenario'): Promise<void> {
  const indices = await deps.modeles.modeles.indices.get(tenantId, name, language);
  if (!enteteParDestinataire(indices)) return;
  const champ = champDEntete(indices);
  if (quoi === 'scenario' && champ !== null) return;
  // Une liste en retard qui ne le montre pas : refusé quand même, la marque est là.
  const t = (await deps.modeles.lister(tenantId)).find((x) => x.name === name && x.language === language);
  if (t !== undefined && (t.headerFormat !== 'DOCUMENT' || t.isCarousel)) return;
  if (quoi === 'scenario') {
    throw new RefusOutil(`scenario : son modèle d’ouverture « ${name} » (${language}) attend le PDF de chaque destinataire, donné à chaque envoi par l’API : un scénario n’en a pas à lui donner, et chaque contact serait refusé. Retirez la marque (set_template_per_recipient_document) pour envoyer son fichier à tous, ou choisissez un champ de la fiche pour son document dans la console (Modèles)`, 'conflict');
  }
  throw new RefusOutil(champ !== null
    ? `le modèle « ${name} » (${language}) prend son document sur le champ « ${champ} » de la fiche : il ne part que d’un scénario, jamais d’une campagne`
    : `le modèle « ${name} » (${language}) envoie un PDF propre à chaque destinataire : une campagne n’en a pas à donner, et chaque contact serait refusé. Il part un par un, avec le PDF de la personne (send_template_to_contact et document_url, ou POST /v1/sends), ou retirez la marque (set_template_per_recipient_document) pour envoyer son fichier à tous`, 'conflict');
}

export const OUTILS_CAMPAGNES: OutilMcp[] = [
  {
    ...ficheOutilMcp('find_contacts'),
    fonction: 'console',
    description:
      'Finds the contacts of a target, the way the console\'s contact list filters them: tags (all or any), marketing '
      + 'consent, the store orders, Shopify or WooCommerce (count, amount spent, days since the last one), its products '
      + '(bought, not bought, days since the last purchase of one product), Shopify collections (bought in each of them, as they are in the '
      + 'store at the last reading, date given: collections_read_at), Shopify customer tags (the tags put on customers in '
      + 'Shopify, read by sync_shopify_customer_tags, date given: shopify_tags_synced_at; not the Messaging Me tags), the '
      + 'one-click "wrote without ordering" and "clicked without '
      + 'ordering", activity (wrote or clicked a tracked link '
      + 'within N days, or not for N days), replies and clicks apart (wrote within N days, clicked within N days, clicked '
      + 'within N days without ever writing), country by phone calling code, and on the Enterprise plan the fields of the '
      + 'latest conversation analysis (intent, sentiment, satisfaction, urgency, resolved...). Every criterion of the Contacts '
      + 'page too: tags left out (tags_exclude), a number prefix or digits (phone_prefix, phone_contains), a name '
      + '(name_search), the known unreachable left out (exclude_unreachable), the risk level (risk) and the fields of the '
      + 'contact record (fields); an exclusion never targets alone. Criteria combine: "customers '
      + 'with two orders in 90 days" is orders {"min":2,"within_days":90}; "Belgian customers inactive for 3 months" is '
      + 'countries ["BE"] and inactive_for_days 90. Orders are the paid orders recorded since orders_recorded_since (in '
      + 'the answer) and, after a catch-up of the order history (import_shopify_order_history, '
      + 'import_woocommerce_order_history), those created since orders_backfilled_since; activity is complete since '
      + 'activity_complete_since. Orders exist only for a workspace with a connected store, Shopify or WooCommerce '
      + '(get_shopify_state, get_woocommerce_state): we know an order only because the store sends it. Without a store, '
      + 'the orders criteria are refused: target by countries, activity or tags instead, and say so to the person. '
      + `Returns the total and up to ${MAX_CONTACTS_TROUVES} contacts per call (offset reads the next ones) with their country, and their `
      + 'latest analysis on the Business and Enterprise plans. At least one criterion is required: there is no "everyone" target. '
      + 'To keep a target, save its criteria under a name (create_saved_segment) and target them again with saved_segment, '
      + 'or tag its contacts to freeze who they are now (tag_contacts). A topic is not filterable: to target the '
      + 'contacts who talked about something, read their conversations (list_conversations, get_messages) and tag them.',
    annotations: lecture('Find contacts'),
    // Les fiches décochées (lot « parité du lot 1 », point 1) : pas ici, son total compte par les critères seuls.
    phraseClesInconnues: (inconnues) => (inconnues.includes('exclude_contact_ids')
      ? 'exclude_contact_ids ne se donne pas à find_contacts, qui compte par les critères seuls : prepare_campaign, tag_contacts, '
        + 'set_contact_field et set_contacts_consent le prennent, et la page du oui d’une campagne dit le nombre exact'
      : undefined),
    entree: {
      type: 'object',
      properties: {
        ...CHAMPS_CIBLE_FILTRES,
        limit: { type: 'integer', minimum: 1, maximum: MAX_CONTACTS_TROUVES, description: `Number of contacts returned (1 to ${MAX_CONTACTS_TROUVES}, default 20). The total is always counted.` },
        offset: { type: 'integer', minimum: 0, maximum: DECALAGE_MAX_CONTACTS, description: `How many contacts to skip, in the order of the list (most recently created first), to read the next page (0 to ${DECALAGE_MAX_CONTACTS}, default 0).` },
      },
    },
    async executer(deps, tenantId, args) {
      const fonctions = (await deps.offres.offreDe(tenantId)).droits.fonctions;
      const cible = await lireCibleMcp(args, fonctions, deps, tenantId, { identifiants: false });
      // `lireCibleMcp` refuse les identifiants ici : la cible est un jeu de filtres.
      const filtres = 'filters' in cible ? cible.filters : {};
      const [total, contacts] = await Promise.all([
        deps.contacts.count(tenantId, filtres),
        deps.contacts.query(tenantId, filtres, entierBorne(args, 'limit', 20, 1, MAX_CONTACTS_TROUVES), entierBorne(args, 'offset', 0, 0, DECALAGE_MAX_CONTACTS)),
      ]);
      const ids = contacts.map((c) => c.id);
      const [analyses, fils] = await Promise.all([
        fonctions.has('analyse') ? deps.contacts.analysesEtResumes(tenantId, ids) : Promise.resolve(null),
        // Lecture ratée : la clé manque, la liste part quand même (même règle que `get_contact`).
        deps.contacts.filsDesContacts(tenantId, ids).catch((e: unknown) => {
          console.warn('mcp: fil des fiches illisible, liste rendue sans lui:', e instanceof Error ? e.message : e);
          return null;
        }),
      ]);
      return {
        total,
        ...(await suiviDeLaReponse(deps, tenantId, filtres)),
        contacts: contacts.map((c) => ({
          contact_id: c.id, name: c.profileName, phone: c.phoneE164, country: paysDuNumero(c.phoneE164), opt_in: c.optInStatus, tags: c.tags,
          ...(analyses === null ? {} : { last_analysis: analyseVue(analyses.get(c.id)) }),
          // Le fil du contact dans l'Inbox de CET espace, `null` tant qu'il n'y en a pas (`lien_conversation` de la fiche).
          ...(fils === null ? {} : { conversation_url: fils.has(c.id) ? lienConversationConsole(tenantId, fils.get(c.id)!) : null }),
        })),
      };
    },
  },
  {
    ...ficheOutilMcp('tag_contacts'),
    fonction: 'console',
    description:
      'Adds tags to, or removes tags from, every contact of a target (same filters as find_contacts) or of a list of '
      + 'contacts or of conversations: add_tags, remove_tags or both, never the same tag in both. A tag freezes a target: '
      + 'the contacts tagged now keep it, and prepare_campaign can target the tag; a saved segment (saved_segment) keeps '
      + 'criteria instead, applied again at each use. Goes through the console\'s bulk action: it starts no automation '
      + 'and no scenario. It is also the only way to copy Shopify '
      + 'customer tags into a Messaging Me tag: target shopify_tags and add the tag of your choice; the copy is made now, '
      + 'for the records of that moment, and is never kept in sync (it gives no consent either). Returns how many contacts '
      + 'of the target were written, as tagged when adding and untagged when removing (a contact that did not carry a '
      + 'removed tag counts too: target that tag to count only its carriers). '
      + LOURDE,
    annotations: ecriture('Tag contacts', true, false),
    entree: {
      type: 'object',
      properties: {
        add_tags: {
          type: 'array', minItems: 1, maxItems: MAX_TAGS, items: { type: 'string', minLength: 1, maxLength: LONGUEUR_MAX_ETIQUETTE },
          description: 'The tags to add (e.g. "late-delivery-oct"). add_tags, remove_tags or both.',
        },
        // Le retrait d'étiquettes de l'action en masse (B10, livraison 7g-4) : la MÊME écriture, qui n'émet rien.
        remove_tags: {
          type: 'array', minItems: 1, maxItems: MAX_TAGS, items: { type: 'string', minLength: 1, maxLength: LONGUEUR_MAX_ETIQUETTE },
          description: 'The tags to remove from every contact of the target. add_tags, remove_tags or both.',
        },
        ...CHAMPS_CIBLE_FILTRES,
        ...CHAMPS_CIBLE_IDENTIFIANTS,
        ...CHAMPS_CIBLE_EXCLUSIONS,
      },
    },
    ecran: () => LISTES.contacts,
    async executer(deps, tenantId, args, personne) {
      signataire(personne);
      const addTags = etiquettesDonnees(args.add_tags, 'add_tags');
      const removeTags = etiquettesDonnees(args.remove_tags, 'remove_tags');
      if (addTags.length === 0 && removeTags.length === 0) {
        throw new RefusOutil('add_tags ou remove_tags : au moins une étiquette à poser ou à retirer', 'invalid_args');
      }
      // Une étiquette posée et retirée d'un même geste serait retirée (l'écriture retire après avoir posé) : refusée.
      const lesDeux = addTags.filter((t) => removeTags.includes(t));
      if (lesDeux.length > 0) throw new RefusOutil(`une étiquette à la fois posée et retirée : ${lesDeux.join(', ')}`, 'invalid_args');
      const fonctions = (await deps.offres.offreDe(tenantId)).droits.fonctions;
      const cible = await lireCibleMcp(args, fonctions, deps, tenantId, { identifiants: true });
      // Le plafond par espace de l'action en masse de la console, compté AVANT l'écriture.
      await plafondCouteux(deps, tenantId);
      const { affected } = await deps.contacts.applyEditsMany(tenantId, cible, {
        ...(addTags.length > 0 ? { addTags } : {}),
        ...(removeTags.length > 0 ? { removeTags } : {}),
      });
      return { ...(addTags.length > 0 ? { tagged: affected } : {}), ...(removeTags.length > 0 ? { untagged: affected } : {}) };
    },
  },
  {
    ...ficheOutilMcp('prepare_campaign'),
    fonction: 'console',
    description:
      'Prepares a WhatsApp template campaign WITHOUT sending anything: it creates a draft, visible in the console '
      + '(Campaigns), for a target (the criteria of find_contacts, analysis on the Enterprise plan, or a list of contacts or '
      + 'conversations), an APPROVED template and its variables, now or at a date. Or a scenario campaign: scenario instead '
      + 'of the template, and each recipient starts the PUBLISHED version of that scenario, which opens with its approved '
      + 'template (variables: those of that opening template); the campaign is frozen on that opening template: published '
      + 'again with another one, the next recipients receive nothing, and get_campaign says why. The same refusals as the '
      + 'console (a scenario that opens with a session message, waits before its first send, jumps to another scenario, or may '
      + 'open with several templates). '
      + 'Its yes page says the version, the opening template and every send of the journey, emails and API calls '
      + 'included. A scenario answers the replies itself: replies_to, assignment and responder are refused with it, and its '
      + 'summary leaves out the retry, which reaches none of its messages; it sends from the workspace\'s oldest number, the '
      + 'one its scenario sends from. Like a campaign of the console, it '
      + `sends at ${DEBIT_PAR_DEFAUT_CAMPAGNE} messages per minute at most and retries the sends that fail, unless rate_per_minute `
      + 'or retry_failures say otherwise, and it sends at any hour, unless business_hours_only keeps it to the workspace\'s '
      + 'opening hours. The replies go to the workspace\'s automatic responder, unless responder picks the Meta Business '
      + 'Agent or one active AI agent for them, or replies_to "inbox" gives them to the team, shared by assignment. Same checks as the console: a '
      + 'marketing template only reaches contacts who opted in, contacts who replied STOP are left out, and the '
      + 'category is the template\'s own at Meta. Returns a summary (targeted, sent, left out and why, five names, the '
      + 'billable volume, the rate, the retry, the hours, where the replies go) and go_live, the button of its yes: the link of the console page where an administrator of '
      + 'the workspace clicks its button, which names the effect (send to N contacts, or schedule the sending) and shows these settings. NOTHING LEAVES BEFORE THAT '
      + 'CLICK, which the person gives, never you: show the summary, then give the link. After the click, launch_campaign with '
      + 'campaign_id and go_live_id returns what left. To change the target, the template or the date, call '
      + 'prepare_campaign again with replaces: the previous draft is deleted, and its button no longer sends anything. ' + LOURDE,
    annotations: ecriture('Prepare a campaign', false, false),
    entree: {
      type: 'object',
      properties: {
        template_name: { type: 'string', minLength: 1, maxLength: LONGUEUR_MAX_NOM_MODELE, description: 'An APPROVED template (list_templates). Required without scenario, refused with it.' },
        template_language: { type: 'string', minLength: 1, maxLength: LONGUEUR_MAX_LANGUE, description: 'Its language code, e.g. "fr". Required without scenario, refused with it.' },
        // La campagne de scénario de l'assistant de la console (B10, livraison 9c), sous le nom des outils de scénario.
        scenario: {
          ...SCENARIO,
          description: 'Instead of template_name and template_language: a scenario of the Builder (its id or scn_ code: '
            + 'list_scenarios, get_scenario). Each recipient starts its PUBLISHED version, read at each start and at each '
            + 'next step of the journey: published again after the click, its new version plays from then on, as long as it '
            + 'opens with the same template; with another opening template, the next recipients receive nothing. It must open '
            + 'with an approved template (never a quick message, a question, a form, an AI agent, a wait or a "Go to" '
            + 'first): that template gives the category, and variables are its variables.',
        },
        variables: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              position: { type: 'integer', minimum: 1, description: '{{1}} is position 1; positions 1..N, each once.' },
              source: {
                type: 'object',
                description: '{"type":"attribute","key":"name"} or "phone" (the contact), {"type":"field","key":"<custom field>"}, '
                  + '{"type":"literal","value":"<text>"}, or {"type":"now"} (today\'s date).',
              },
              fallback: { type: 'string', description: 'Used when the source is empty for a contact.' },
            },
            required: ['position', 'source'],
          },
          description: 'One entry per variable of the template body, as in the console. Omit for a template without variables. '
            + 'With scenario: the variables of its opening template; omitted, the fields chosen in its opening block are '
            + 'used when they cover every variable, as the console sets them.',
        },
        scheduled_for: {
          type: 'string',
          description: 'ISO 8601 date WITH its time zone, in the future (e.g. 2026-10-21T10:00:00+02:00). Omit to launch as soon as it is confirmed.',
        },
        // Le débit et le réessai des échecs de la console (B10, livraison 8d) : la jauge de l'étape 5 et la case de l'étape
        // Canal, à leurs défauts ; `null` vaut une absence, comme pour `responder`.
        rate_per_minute: {
          type: ['integer', 'null'], minimum: DEBIT_MIN_CAMPAGNE, maximum: DEBIT_MAX_CAMPAGNE,
          description: `Messages sent per minute at most, ${DEBIT_MIN_CAMPAGNE} to ${DEBIT_MAX_CAMPAGNE}, as on the gauge of the console. `
            + `Omitted or null: ${DEBIT_PAR_DEFAUT_CAMPAGNE}, its default. A lower rate protects the quality rating of the number.`,
        },
        retry_failures: {
          type: 'boolean',
          // Ne dit que ce qui se fait (relecture de la 8d) : la relance d'un envoi bloqué par une limite de Meta (131049), que
          // la livraison 9e de B10 a réparée, par les nombres mêmes du balayage (`RELANCE_131049`).
          description: 'Retry the sends that fail, as the retry box of the console does: a send to an undeliverable number '
            + 'is tried once more, and the number is marked unreachable if it fails again; a send blocked by a Meta limit is '
            + `queued again once, in the morning (${RELANCE_131049.matinDebut}:00 to ${RELANCE_131049.matinFin}:00 in the `
            + `workspace's time zone), at least ${RELANCE_131049.delaiMinHeures} and at most ${RELANCE_131049.ageMaxHeures} `
            + 'hours after it failed, then leaves at the campaign\'s rate. With business_hours_only, both retries also wait '
            + 'for the workspace\'s opening hours. '
            + 'Omitted: true, its default. A scenario campaign keeps the box as the console does, but it reaches none of the '
            + 'scenario\'s messages: a message Meta cannot deliver comes back to the conversation, not to the campaign, and is '
            + 'not retried.',
        },
        // Les heures ouvrées de l'étape Canal de la console (B10, livraison 9b), à son défaut ; le rattrapage s'en dérive.
        business_hours_only: {
          type: 'boolean',
          description: 'Send only during the workspace\'s opening hours (get_business_hours), as the box of that name in the '
            + 'console: started outside them, or stopped by the closing time, the campaign waits for the next opening and '
            + 'resumes by itself; the retry of a failed send waits for the opening hours too. Omitted: false, its default: '
            + 'it sends, and retries, at any hour. With scenario, only the starts wait for the opening hours: the next steps '
            + 'of the scenario leave at their own time, unless a Wait block is set to the opening hours. Refused when the '
            + 'opening hours set for the workspace open no day: the campaign would never leave (hours never set are the '
            + 'server\'s, which do open).',
        },
        name: { type: 'string', minLength: 1, maxLength: LONGUEUR_MAX_NOM_CAMPAGNE, description: 'The campaign name in the console. Default: the template name.' },
        phone_number_id: {
          type: 'string',
          description: 'Required when the workspace has several WhatsApp numbers (the refusal lists them); otherwise its number. '
            + 'With scenario, the campaign sends from the workspace\'s oldest number, the one its scenario sends from: omit '
            + 'it, or give that number (any other is refused).',
        },
        replaces: { type: 'string', format: 'uuid', description: 'A draft prepared here before and never launched: it is deleted once the new one exists.' },
        // Le couple de la console (plan du 2026-10-30) : ce que l'écran sait dire, Claude doit pouvoir le dire. Les valeurs
        // sont celles que la validation accepte (`REPONDEURS_ETAGE`), jamais recopiées.
        responder: {
          type: ['string', 'null'], enum: [...REPONDEURS_ETAGE, null],
          description: 'Who answers when a contact replies to this campaign. Omitted or null (default): the workspace\'s '
            + 'automatic responder, the one set_default_responder chose. "mba": the Meta Business Agent, refused when the '
            + 'workspace\'s plan does not include it; if it is off when the contact replies, the conversation goes to the team. '
            + '"agent": an ACTIVE AI agent of this workspace, given by responder_agent_id (list_agents). Only the contact\'s '
            + 'FIRST reply after the send is routed this way. An AI agent keeps the conversation until it ends it, then the '
            + 'next messages go to the workspace\'s responder again; the Meta Business Agent keeps answering the contact until '
            + 'it hands the conversation over to the team or the team takes it back. The team keeps a conversation that a '
            + 'team member handled recently, or in which the contact is still waiting for the team\'s answer.',
        },
        responder_agent_id: {
          type: ['string', 'null'], format: 'uuid',
          description: 'With responder "agent" only: the id of an ACTIVE AI agent of this workspace (list_agents).',
        },
        // Les réponses à l'équipe et leur répartition, les questions de l'étape Contenu de la console (B10, livraison 9b),
        // sous les valeurs que la route accepte (`DEVENIRS`, `ASSIGNATIONS`), jamais recopiées.
        replies_to: {
          type: ['string', 'null'], enum: [...DEVENIRS, null],
          description: 'Where a contact\'s reply to this campaign goes, as the console asks it. Omitted or null (default): the '
            + 'automatic responder, as "mba". "mba": the automatic responder takes the conversation, the one responder picks, '
            + 'otherwise the workspace\'s. "inbox": the team takes it: no automatic responder answers the contact, and the '
            + 'conversation arrives in the Inbox, shared as assignment says; refused with responder.',
        },
        assignment: {
          type: ['string', 'null'], enum: [...ASSIGNATIONS, null],
          description: 'With replies_to "inbox" only: how the conversations are shared in the team, as the console asks it. '
            + '"personne": all to one member, assignment_member_id. "tour_de_role": each to the next member of the team, '
            + 'in turn, when it arrives. Omitted or null (default): to nobody, they wait in "To handle".',
        },
        assignment_member_id: {
          type: ['string', 'null'], format: 'uuid',
          description: 'With assignment "personne" only: the id of a member of this workspace (list_members), neither '
            + 'disabled nor with an invitation still pending.',
        },
        ...CHAMPS_CIBLE_FILTRES,
        ...CHAMPS_CIBLE_IDENTIFIANTS,
        ...CHAMPS_CIBLE_EXCLUSIONS,
      },
      // Ni l'un ni l'autre n'est requis seul (B10, livraison 9c) : le modèle (template_name et template_language), ou un
      // scenario ; l'outil refuse l'absence des deux, et les deux ensemble.
    },
    ecran: () => LISTES.campagnes,
    async executer(deps, tenantId, args, personne) {
      signataire(personne);
      const c = deps.campagnes;
      // Un modèle, ou un scénario (B10, livraison 9c) : jamais les deux, comme la formule de l'assistant de la console
      // (« Modèle seul », « Modèle et scénario ») ; `null` vaut une absence. Sans scénario, le modèle est exigé, comme avant.
      const donne = (cle: string): boolean => args[cle] !== undefined && args[cle] !== null;
      const scenarioRef = donne('scenario') ? texteObligatoire(args, 'scenario', 100) : null;
      if (scenarioRef !== null && (donne('template_name') || donne('template_language'))) {
        throw new RefusOutil('scenario, ou template_name et template_language : une campagne ouvre par le modèle de son scénario, ou par un modèle, jamais les deux', 'invalid_args');
      }
      const templateName = scenarioRef === null ? texteObligatoire(args, 'template_name', LONGUEUR_MAX_NOM_MODELE) : null;
      const templateLanguage = scenarioRef === null ? texteObligatoire(args, 'template_language', LONGUEUR_MAX_LANGUE) : null;
      // 🔴 Ce qui ne vaut pas pour une campagne de scénario : c'est le scénario qui répond (ses blocs, « Assigner à un agent »
      // pour l'équipe), et l'assistant de la console ne pose alors aucune de ces questions (`entreeDeCreation`,
      // `assignationProposable`, `repondeurAEnvoyer`). Refusé, jamais ignoré : Claude croirait l'avoir réglé.
      if (scenarioRef !== null) {
        for (const cle of ['replies_to', 'assignment', 'assignment_member_id', 'responder', 'responder_agent_id']) {
          if (donne(cle)) {
            throw new RefusOutil(`${cle} : sans objet pour une campagne de scénario, c’est le scénario qui répond aux réponses (ses blocs, et « Assigner à un agent » pour l’équipe), comme dans la console`, 'invalid_args');
          }
        }
      }
      const nomDonne = args.name === undefined || args.name === null ? null : texteObligatoire(args, 'name', LONGUEUR_MAX_NOM_CAMPAGNE);
      const paramMapping = validateParamMapping(args.variables ?? []);
      if (paramMapping === null) throw new RefusOutil('paramètre « variables » : une entrée par variable, positions 1..N, sources valides', 'invalid_args');
      // Le champ visé existe (lot 1 du CSM virtuel, B0d) : une faute de frappe ferait partir la campagne avec une variable
      // vide, que la console évite par sa liste déroulante. Les champs de base (prénom, e-mail) existent avant d'avoir servi.
      // Le même contrôle juge les champs choisis dans le bloc d'ouverture d'un scénario (relecture de la 9c).
      const champsInconnus = async (ps: NonNullable<typeof paramMapping>): Promise<string[]> => {
        const visees = ps.flatMap((p) => (p.source.type === 'field' ? [p.source.key] : []));
        if (visees.length === 0) return [];
        const connues = new Set([...SOCLE_FIELDS.map((s) => s.key), ...(await deps.champs.list(tenantId)).map((c) => c.key)]);
        return visees.filter((k) => !connues.has(k));
      };
      const inconnues = await champsInconnus(paramMapping);
      if (inconnues.length > 0) {
        throw new RefusOutil(`paramètre « variables » : champ inconnu (${inconnues.join(', ')}) ; list_fields donne les champs de l’espace, create_field en crée un`, 'not_found');
      }
      const prevueLe = dateAvecFuseau(args, 'scheduled_for') ?? null;
      if (prevueLe !== null && prevueLe.getTime() <= Date.now()) throw new RefusOutil('paramètre « scheduled_for » : la date est passée', 'invalid_args');
      const remplace = args.replaces === undefined || args.replaces === null ? null : args.replaces;
      if (remplace !== null && !estUuid(remplace)) throw new RefusOutil('paramètre « replaces » : identifiant de brouillon mal formé', 'invalid_args');
      // Le débit et le réessai des échecs, ceux de la console par défaut (B10, livraison 8d) : toujours passés à la
      // préparation, la campagne les porte donc toujours (sa case, jamais l'ancien réglage de l'espace). Un débit hors de
      // la jauge est refusé, jamais ramené : la page du oui dirait un autre nombre que celui que Claude a annoncé.
      const debit = args.rate_per_minute === undefined || args.rate_per_minute === null
        ? DEBIT_PAR_DEFAUT_CAMPAGNE
        : limiteEntiere(args.rate_per_minute, 'rate_per_minute', DEBIT_MIN_CAMPAGNE, DEBIT_MAX_CAMPAGNE);
      const reessayer = booleen(args, 'retry_failures') ?? true;
      // Les heures ouvrées, les réponses à l'équipe et leur répartition, celles de l'assistant de la console à ses défauts
      // (B10, livraison 9b, décisions de Julien du 2026-12-02) : lues avant toute lecture, jamais ramenées.
      const heuresOuvrees = booleen(args, 'business_hours_only') ?? false;
      const devenir = args.replies_to ?? undefined;
      if (devenir !== undefined && !DEVENIRS.includes(devenir as string)) {
        throw new RefusOutil('paramètre « replies_to » : « mba » ou « inbox »', 'invalid_args');
      }
      const assignation = args.assignment ?? undefined;
      if (assignation !== undefined && !(ASSIGNATIONS as readonly unknown[]).includes(assignation)) {
        throw new RefusOutil('paramètre « assignment » : « personne » ou « tour_de_role »', 'invalid_args');
      }
      // 🔴 La console ne pose la question de la répartition que quand les réponses vont à l'équipe (`assignationProposable`) :
      // seule, une répartition ferait de la campagne une campagne d'avant le devenir (`devenirEffectif`), à l'équipe sans
      // prendre le fil au répondeur automatique, un couple que la console n'écrit jamais.
      if (assignation !== undefined && devenir !== 'inbox') {
        throw new RefusOutil('assignment : seulement quand les réponses vont à l’équipe (replies_to « inbox »)', 'invalid_args');
      }
      const membre = args.assignment_member_id ?? undefined;
      if (membre !== undefined && !estUuid(membre)) {
        throw new RefusOutil('paramètre « assignment_member_id » : identifiant de membre mal formé (list_members)', 'invalid_args');
      }
      if (membre !== undefined && assignation !== 'personne') {
        throw new RefusOutil('assignment_member_id : seulement avec assignment « personne »', 'invalid_args');
      }
      // La personne d'une répartition : un membre de CET espace, ni désactivé ni invité en attente, ceux que la liste de
      // l'assistant laisse choisir (`EtapeContenu`), lus par la lecture de list_members, scopée à l'espace. La route ne la
      // juge pas (la clé étrangère de 0134 ne scope pas l'espace) : un identifiant recopié d'ailleurs serait gardé, et
      // personne ne recevrait ses conversations (`assignerSiLibre`). L'identifiant se compare en minuscules (`estUuid`
      // accepte les majuscules), et c'est celui de la base qui part (relecture de la 9b).
      let membreId: string | undefined;
      if (membre !== undefined) {
        const cherche = membre.toLowerCase();
        const m = (await deps.listerMembres(tenantId)).find((x) => x.id.toLowerCase() === cherche);
        if (m === undefined || m.disabled || m.pending) {
          throw new RefusOutil('assignment_member_id : aucun membre de cet espace ne peut recevoir de conversation sous cet identifiant (list_members : ni désactivé, ni invitation en attente)', 'not_found');
        }
        membreId = m.id;
      }
      // Aux heures ouvrées, dans un espace dont les heures réglées n'ouvrent aucun jour, la campagne se mettrait en pause
      // pour toujours (le moteur ne trouve aucune ouverture suivante, `prochaineOuverture`), ce que l'assistant de la
      // console dit au moment où l'on coche (`EtapeCanal`) : refusée, avec le geste qui la rend possible, et la même phrase
      // que le clic de son oui (`REFUS_HEURES_SANS_OUVERTURE`). Un espace qui n'a jamais réglé ses heures prend celles du
      // serveur, qui ouvrent : il est accepté. Lues comme le moteur les lit (`horairesEffectifsDe`, que `get` partage).
      if (heuresOuvrees) {
        const h = await deps.agentIa.reglages.get(tenantId);
        if (!horairesExploitables(h.timezone, h.businessHours)) throw new RefusOutil(`business_hours_only : ${REFUS_HEURES_SANS_OUVERTURE}`, 'conflict');
      }
      const fonctions = (await deps.offres.offreDe(tenantId)).droits.fonctions;
      const cible = await lireCibleMcp(args, fonctions, deps, tenantId, { identifiants: true });

      // 🔴 Ne se remplace qu'un brouillon de l'assistant (une confirmation existe), de cet espace, jamais lancé.
      if (remplace !== null) {
        const ancien = (await c.confirmations.existe(tenantId, remplace)) ? await c.route.repo.etatPourConfirmation(tenantId, remplace) : null;
        if (ancien === null) throw new RefusOutil('replaces : aucun brouillon préparé depuis l’assistant avec cet identifiant dans cet espace', 'not_found');
        if (ancien.status !== 'draft') throw new RefusOutil('replaces : cette campagne a déjà été lancée ou programmée, elle ne se remplace plus', 'conflict');
      }

      const numeros = await c.route.repo.listPhoneNumbers(tenantId);
      const numeroEnMots = (id: string): string => {
        const n = numeros.find((x) => x.id === id);
        return `${id} = ${n?.displayPhoneNumber ?? n?.verifiedName ?? '?'}`;
      };
      const demande = typeof args.phone_number_id === 'string' ? args.phone_number_id : undefined;
      // Un scénario n'a pas à choisir : il envoie depuis son numéro, plus bas (relecture de la 9c).
      if (scenarioRef === null && demande === undefined && numeros.length > 1) {
        throw new RefusOutil(`cet espace a plusieurs numéros WhatsApp : précisez phone_number_id (${numeros.map((n) => numeroEnMots(n.id)).join(', ')})`, 'invalid_args');
      }

      /**
       * LA CAMPAGNE DE SCÉNARIO (B10, livraison 9c, décision de Julien du 2026-12-02) : chaque destinataire démarre le
       * scénario, qui ouvre par son modèle. Un scénario du Builder de CET espace (la lecture des outils de scénario,
       * `lireParApi`), dont la version en ligne est celle qu'une campagne lance ; jugé avant le plafond et la lecture chez Meta
       * par la règle même de la route (`refusDOuverture`, que `preparerCampagne` rejuge plus bas) : la même phrase que la
       * console. Une ouverture RCS est refusée comme dans l'assistant de la console (une campagne WhatsApp ; le RCS est au
       * lot 7). Son modèle d'ouverture est celui qu'un envoi lit (`modeleDOuverture`, comme `POST /v1/sends`).
       */
      let scenario: { id: string; nom: string; graphe: WorkflowGraph; ouverture: NonNullable<ReturnType<typeof modeleDOuverture>>; numero: string } | null = null;
      if (scenarioRef !== null) {
        if (!fonctions.has('scenarios')) refusDe({ ok: false, status: STATUT_REFUS_OFFRE, body: corpsRefusFonction('scenarios') });
        const ligne = await deps.scenariosApi.scenarios.lireParApi(tenantId, scenarioRef);
        if (ligne === null) throw new RefusOutil('scenario : aucun scénario de cet espace sous cet identifiant ou ce code (list_scenarios)', 'not_found');
        if ((ligne.graph.nodes?.length ?? 0) === 0) {
          throw new RefusOutil(`scenario : « ${ligne.name} » n’a pas de version publiée, et une campagne lance la version en ligne : publiez-le d’abord (propose_go_live)`, 'conflict');
        }
        const refusDuScenario = refusDOuverture(ligne.graph);
        if (refusDuScenario !== null) refusDe({ ok: false, status: 400, body: { error: refusDuScenario } });
        if (canalDOuverture(ligne.graph) === 'rcs') {
          throw new RefusOutil('scenario : ce scénario ouvre par un message RCS, il ne peut donc pas ouvrir une campagne WhatsApp. Choisissez-en un qui démarre par un modèle approuvé.', 'invalid_args');
        }
        const ouverture = modeleDOuverture(ligne.graph);
        if (ouverture === null) throw new RefusOutil('scenario : le modèle d’ouverture de ce scénario n’a pas pu être identifié', 'invalid_args');
        // 🔴 Le numéro d'un scénario (relecture de la 9c) : son moteur envoie depuis le plus ancien numéro de l'espace
        // (`getTenantPhoneNumberId`, `numeroDeLEspace` de `src/socle.ts`), jamais depuis le `phone_number_id` de sa campagne.
        // La campagne porte donc celui-là, et un autre demandé est refusé en le nommant : Claude croirait l'avoir choisi.
        const sien = await numeroDEnvoi(c.modeles, tenantId, undefined);
        if ('refus' in sien) refusDe(sien);
        if (demande !== undefined && demande !== sien.phoneNumberId) {
          throw new RefusOutil(`phone_number_id : un scénario envoie depuis le plus ancien numéro de l’espace (${numeroEnMots(sien.phoneNumberId)}), jamais depuis un autre : retirez phone_number_id, ou donnez ce numéro`, 'invalid_args');
        }
        scenario = { id: ligne.id, nom: ligne.name, graphe: ligne.graph, ouverture, numero: sien.phoneNumberId };
      }

      await plafondCouteux(deps, tenantId);
      // Le modèle, ou celui qui ouvre le scénario, lu chez Meta comme `POST /v1/sends` le lit : sa catégorie fait celle de la
      // campagne. Les variables d'un scénario sont celles de son modèle d'ouverture ; sans elles, les champs choisis dans son
      // bloc d'ouverture en tiennent lieu s'ils les couvrent toutes, comme l'assistant de la console les pose (`duBloc`).
      const modele = scenario === null
        ? await modeleEnvoyable(c.modeles, tenantId, templateName ?? '', templateLanguage ?? '', paramMapping, 'modèle')
        : await modeleEnvoyable(c.modeles, tenantId, scenario.ouverture.templateName, scenario.ouverture.language, paramMapping, 'modèle d’ouverture du scénario', scenario.ouverture.sources);
      if ('refus' in modele) refusDe(modele);
      if (scenario === null) await refusDocumentParDestinataire(deps, tenantId, templateName ?? '', templateLanguage ?? '', 'modele');
      else await refusDocumentParDestinataire(deps, tenantId, scenario.ouverture.templateName, scenario.ouverture.language, 'scenario');
      // 🔴 Les champs choisis dans le bloc d'ouverture passent le contrôle des variables données (relecture de la 9c) : un
      // champ supprimé depuis écarterait chaque destinataire « sans la valeur d'une variable », au lieu d'être nommé.
      if (modele.params) {
        const duBloc = await champsInconnus(modele.params);
        if (duBloc.length > 0) {
          throw new RefusOutil(`scenario : champ inconnu (${duBloc.join(', ')}) choisi dans le bloc d’ouverture du scénario ; list_fields donne les champs de l’espace, create_field en crée un, ou donnez variables`, 'not_found');
        }
      }
      const variables = modele.params ?? paramMapping;
      const numero = scenario === null ? await numeroDEnvoi(c.modeles, tenantId, demande) : { phoneNumberId: scenario.numero };
      if ('refus' in numero) refusDe(numero);
      const nom = nomDonne ?? `${scenario?.nom ?? templateName ?? ''} (assistant)`;

      /**
       * Qui répond aux réponses (plan du 2026-10-30) : passé tel quel à `preparerCampagne`, qui le juge par la règle de la
       * console (`problemeDeRepondeur`) et lit l'agent scopé. Un répondeur désigné veut dire que le répondeur automatique
       * prend la main : sans `replies_to`, `devenir: 'mba'` voyage avec lui. Sans lui ni `replies_to`, rien ne change : un
       * devenir absent se lit déjà ainsi (`devenirEffectif`), ce que faisait toute campagne de l'assistant. Les réponses à
       * l'équipe (`replies_to` « inbox », B10, livraison 9b) avec un répondeur : refusées par la même règle (un répondeur ne
       * se choisit que si le répondeur automatique prend la main).
       */
      const repondeur = args.responder ?? undefined;
      const repondeurAgentId = args.responder_agent_id ?? undefined;
      const devenirPose = devenir ?? (repondeur !== undefined ? 'mba' : undefined);

      // Le chemin de la console, mot pour mot : la même validation, la même résolution de cible, le même plafond.
      // La catégorie est celle du modèle chez Meta (spec, choix 4) : l'assistant ne la choisit pas.
      const prepare = await preparerCampagne({
        phoneNumberId: numero.phoneNumberId, name: nom, category: modele.categorie,
        // Un scénario sous le nom de la route (`workflowId`), et alors aucun modèle : la route n'en lirait aucun.
        ...(scenario === null ? { templateName, templateLanguage } : { workflowId: scenario.id }),
        paramMapping: variables,
        contactTarget: cible, ratePerMinute: debit, reessayer,
        // 🔴 Les heures ouvrées et le rattrapage, le couple que l'assistant de la console écrit (`entreeDeCreation` :
        // `rattrapageHorsHoraires: !heuresOuvrees`, B10, livraison 9b), jamais un autre. Le rattrapage à toute heure
        // (relecture de la 8d) reste celui d'une campagne qui ne se borne pas aux heures ouvrées : sans lui, le réessai d'un
        // échec attendait les heures d'ouverture (celles du serveur quand l'espace n'en a réglé aucune), des jours pendant
        // lesquels « Déconnecter le numéro » pouvait arrêter la campagne, que ce réessai relançait ensuite avec toute son
        // attente (ce que `campaignRunJob` refuse désormais pour une campagne échouée).
        businessHoursOnly: heuresOuvrees,
        rattrapageHorsHoraires: !heuresOuvrees,
        ...(devenirPose !== undefined ? { devenir: devenirPose } : {}),
        ...(repondeur !== undefined ? { repondeur } : {}),
        ...(repondeurAgentId !== undefined ? { repondeurAgentId } : {}),
        // La répartition et sa personne, sous les noms de la route : `preparerCampagne` refuse « personne » sans personne.
        ...(assignation !== undefined ? { assignation } : {}),
        ...(membreId !== undefined ? { assignationUserId: membreId } : {}),
      }, tenantId, c.route);
      if (!prepare.ok) refusDe(prepare);
      const cree = await createCampaignWithRecipients({ ...prepare.input, prevueLe }, c.route.repo);
      // L'état RELU en base : celui que le oui garde, et que le clic relira.
      const etat = await c.route.repo.etatPourConfirmation(tenantId, cree.campaignId);
      // 🔴 Le scénario relu est celui que l'outil a jugé (relecture de la 9c) : republié entre sa lecture et la création, la
      // campagne porterait les variables et la catégorie d'un autre modèle d'ouverture, que la page montrerait. Comparé sans
      // la position des blocs (`sansDisposition`, la règle de la garde du clic) ; le brouillon est retiré, l'ancien reste. Et
      // l'ouverture figée par la préparation (B10, livraison 9d), lue sur SON graphe, est celle du modèle jugé chez Meta.
      if (scenario !== null && (etat === null || etat.workflowId !== scenario.id || etat.scenario === null
        || canonique(etat.scenario.graphe) !== canonique(sansDisposition(scenario.graphe))
        || canonique(etat.ouverture) !== canonique(ouvertureFigee(scenario.graphe)))) {
        await c.route.repo.deleteDraftCampaign(cree.campaignId, tenantId);
        throw new RefusOutil(`scenario : « ${scenario.nom} » a changé pendant la préparation (republié, modifié ou supprimé) : rien n’a été créé, préparez à nouveau`, 'conflict');
      }
      const ecartes = (motif: string): number => cree.skipped.filter((s) => s.reason === motif).length;
      const vises = prepare.input.contactIds?.length ?? 0;
      // 🔴 Les fiches décochées HORS de la cible (relecture de P1) : elles ne retirent personne, et la fiche qu'on voulait
      // retirer est peut-être une autre. Dites, jamais refusées : une fiche peut sortir de la cible entre la recherche et la
      // préparation. La cible sans elles se relit bornée à ce qu'elle peut compter au plus (la cible préparée, plus elles).
      const filtresCible = 'filters' in cible ? cible.filters : null;
      const decochees = 'filters' in cible ? cible.excludeIds ?? [] : [];
      const horsCible = filtresCible === null || decochees.length === 0 ? [] : await (async () => {
        const sans = new Set(await deps.contacts.contactIdsForTarget(tenantId, { filters: filtresCible, excludeIds: [] }, vises + decochees.length + 1));
        return decochees.filter((id) => !sans.has(id));
      })();
      // Bloqués, supprimés, sans numéro, doublons : écartés à la création sans motif propre (constat 4).
      const autres = Math.max(0, vises - cree.recipientCount - cree.skipped.length);
      // Les destinataires qui ont dit STOP restent inscrits mais sont écartés à l'envoi : ils comptent pour « rien ne part ».
      const desabonnes = cree.recipientCount === 0 ? 0 : await c.route.repo.desabonnesParmiLesDestinataires(tenantId, cree.campaignId);
      if (cree.recipientCount - desabonnes <= 0) {
        await c.route.repo.deleteDraftCampaign(cree.campaignId, tenantId);
        throw new RefusOutil(`aucun destinataire : ${ecartes('not_opted_in')} sans consentement marketing (un modèle MARKETING ne part qu'à qui a consenti), `
          + `${desabonnes} qui ont répondu STOP, ${ecartes('missing_variable')} sans la valeur d'une variable, ${autres} écartés (bloqués, supprimés ou sans numéro). Rien n'a été créé.`, 'conflict');
      }

      // L'ancien brouillon part APRÈS que le nouveau existe : un échec laisse deux brouillons, jamais zéro.
      const remplacement = remplace === null ? undefined : { campaign_id: remplace, deleted: await c.route.repo.deleteDraftCampaign(remplace, tenantId) };

      // La confirmation n'est plus un code qu'on recopie : elle reste la MARQUE d'un brouillon de l'assistant, que seul
      // `replaces` peut remplacer (0245).
      const pose = etat === null ? null : await c.confirmations.poser(tenantId, cree.campaignId, empreinteEtat(etat));
      if (etat === null || pose === null) throw new Error(`prepare_campaign : la campagne ${cree.campaignId} n'a pas pu recevoir sa marque`);
      // Le oui (B8) : l'état relu en base est gardé, et le clic le relit ; rien ne part avant lui.
      const oui = valeurOuRefus(await proposer(deps.misesEnLigne, tenantId, personneRequise(personne), [{ type: 'campagne', campagne: cree.campaignId }]));

      const apercu = await c.route.repo.apercuDestinataires(tenantId, cree.campaignId, NOMS_DU_RECAPITULATIF);
      const partiront = Math.max(0, cree.recipientCount - desabonnes);
      // La marge des modèles du mois, quand l'offre en a une (constat 4) : une campagne qui la dépasse serait refusée au lancement.
      const modelesDuMois = prevueLe === null ? await c.route.modelesDuLancement(tenantId, cree.campaignId) : null;
      // Le Crédit WhatsApp d'un espace sur la ligne (tâche 6) : ce que la campagne coûterait, au prix que le crédit débitera.
      const credit = await c.route.creditDuLancement(tenantId, cree.campaignId);
      return {
        campaign_id: cree.campaignId,
        status: 'draft',
        // Le modèle, ou celui qui ouvre le scénario ; le scénario et la version que la campagne lancerait, relus en base.
        template: scenario === null ? `${templateName} (${templateLanguage})` : `${scenario.ouverture.templateName} (${scenario.ouverture.language})`,
        ...scenarioRelu(etat),
        category: modele.categorie,
        scheduled_for: prevueLe === null ? null : { iso: prevueLe.toISOString(), paris: dateDeParis(prevueLe) },
        targeted: prepare.input.contactIds?.length ?? 0,
        will_send: partiront,
        excluded: { not_opted_in: ecartes('not_opted_in'), missing_variable: ecartes('missing_variable'), unsubscribed: desabonnes, other: autres },
        // Les fiches décochées (lot « parité du lot 1 », point 1) : combien la cible a perdu, et celles qui n'y étaient pas.
        ...(decochees.length > 0 ? { exclude_contact_ids: { left_out: decochees.length - horsCible.length, not_in_target: horsCible } } : {}),
        phone_number: numeros.find((n) => n.id === numero.phoneNumberId)?.displayPhoneNumber ?? numero.phoneNumberId,
        // Qui répondra : `null` = le répondeur de l'espace. Ce que la campagne porte, relu dans l'entrée validée. Une campagne de
        // scénario n'en porte pas (B10, livraison 9c) : c'est le scénario qui répond.
        ...(etat.scenario === null ? { responder: prepare.input.repondeur ?? null } : {}),
        ...(prepare.input.repondeurAgentId ? { responder_agent_id: prepare.input.repondeurAgentId } : {}),
        // Le débit et le réessai que la campagne porte, relus en base : ce que la page du oui dit (B10, livraison 8d). Le
        // réessai ne touche aucun message d'un scénario (relecture de la 9c) : annoncé, il serait cru, comme le répondeur.
        rate_per_minute: etat.ratePerMinute,
        ...(etat.scenario === null ? { retry_failures: etat.reessayer } : {}),
        // Les heures, ce que devient une réponse (par la règle de la réponse) et sa répartition, relus en base comme la page
        // du oui les dit (B10, livraison 9b) ; ni l'un ni l'autre pour une campagne de scénario (9c).
        business_hours_only: etat.heuresOuvrees,
        ...(etat.scenario === null ? { replies_to: devenirEffectif(etat).devenir, assignment: etat.assignation } : {}),
        ...(etat.scenario === null && etat.assignation === 'personne' ? {
          assignment_member_id: etat.assignationUserId, assignment_member_email: etat.assignationEmail, assignment_member_name: etat.assignationNom,
        } : {}),
        ...(modelesDuMois ? { monthly_templates: { limit: modelesDuMois.max, remaining: modelesDuMois.reste, needed: modelesDuMois.demandes } } : {}),
        sample: apercu,
        // Un volume, jamais un montant : un prix affiché à côté du bouton qui envoie serait cru (`EtapeRecap.tsx`). Sauf sur la
        // ligne du Crédit WhatsApp : le prix est alors celui que NOTRE crédit débitera, lu sur notre grille, et il décide
        // du lancement.
        billable_messages_up_to: partiront,
        ...(credit ? {
          whatsapp_credit: {
            estimated_cost_eur_excl_tax: eurosManquants(credit.montantMicroEur),
            balance_eur_excl_tax: eurosDisponibles(credit.soldeMicroEur),
            ...(credit.manqueMicroEur > 0 ? { missing_eur_excl_tax: eurosManquants(credit.manqueMicroEur), warning: messageManqueCredit(credit.manqueMicroEur) } : {}),
          },
        } : {}),
        // 🔴 Le oui (B8) : rien ne part avant le clic d'un admin sur la page de ce lien ; le code de confirmation a disparu.
        go_live: boutonDuOui(oui),
        ...(remplacement ? { replaced: remplacement } : {}),
        ...(remplacement && !remplacement.deleted
          ? { warning: 'The previous draft could not be deleted (it was launched or scheduled in the meantime): both campaigns now exist. Check Campaigns in the console before launching this one.' }
          : {}),
        next_step: 'Show this summary to the person, then the link of go_live: nothing leaves before an administrator clicks '
          + 'its button in the console. After the click, launch_campaign with campaign_id and go_live_id returns what left. '
          + 'Nothing has been sent.',
      };
    },
  },
  {
    ...ficheOutilMcp('launch_campaign'),
    fonction: 'console',
    description:
      'Returns what the click of an administrator did with a campaign prepared by prepare_campaign, or with the resume '
      + 'of a paused campaign prepared by control_campaign (prepare_resume): campaign_id, and the go_live_id of that '
      + 'summary. Nothing leaves without that click in the console, which the person gives, never you. Clicked: the campaign is '
      + 'sending, scheduled for its date, resumed, or had already left. A click cut short by an outage resumes here, after '
      + 'what was already done, and never sends twice. Not clicked yet: refused, the link waits for the click (24 hours '
      + 'after the preparation). Never prepare a paused campaign again with prepare_campaign: it would send to everyone. ' + LOURDE,
    // Le même identifiant rend le même résultat, et une reprise ne renvoie rien : idempotente. Monde ouvert : une reprise
    // coupée repart chez Meta.
    annotations: ecriture('Launch a campaign', true, true),
    entree: {
      type: 'object',
      properties: {
        campaign_id: { type: 'string', format: 'uuid', description: 'The campaign_id returned by prepare_campaign.' },
        go_live_id: { type: 'string', format: 'uuid', description: 'The go_live_id of its summary (prepare_campaign, or control_campaign prepare_resume).' },
      },
      required: ['campaign_id', 'go_live_id'],
    },
    ecran: () => LISTES.campagnes,
    async executer(deps, tenantId, args, personne) {
      signataire(personne);
      const campaignId = args.campaign_id;
      if (!estUuid(campaignId)) throw new RefusOutil('paramètre « campaign_id » : identifiant mal formé', 'invalid_args');
      const goLiveId = args.go_live_id;
      if (!estUuid(goLiveId)) throw new RefusOutil('paramètre « go_live_id » : identifiant mal formé', 'invalid_args');
      const etat = await deps.campagnes.route.repo.etatPourConfirmation(tenantId, campaignId);
      if (etat === null) throw new RefusOutil('campagne inconnue dans cet espace', 'not_found');
      const enPause = etat.status === 'paused';
      // La nature du oui AVANT toute reprise : sinon un autre oui, accepté et coupé, serait exécuté puis refusé.
      const lu = valeurOuRefus(await lireVue(deps.misesEnLigne, tenantId, goLiveId));
      const action = lu.actions.length === 1 ? lu.actions[0] : undefined;
      if (action?.type !== 'campagne' || action.campagne !== campaignId) {
        throw new RefusOutil('ce oui ne porte pas sur le lancement de cette campagne', 'conflict');
      }
      let v = lu;
      if (lu.etat === 'proposee' || lu.etat === 'expiree' || lu.etat === 'interrompue') {
        // Le plafond par espace du bouton « Lancer » de la console : seule une reprise coupée relance des envois.
        if (lu.etat === 'interrompue') await plafondCouteux(deps, tenantId);
        // 🔴 Jamais sans le clic : `reprendre` refuse une mise en ligne que personne n'a acceptée, et n'accepte jamais.
        const r = await reprendre(deps.misesEnLigne, tenantId, goLiveId);
        if (!r.ok && enPause) throw new RefusOutil(`${r.erreur} ${CONSIGNE_DE_REPRISE}`, 'conflict');
        v = valeurOuRefus(r);
      }
      return lancementDuOui(campaignId, v, enPause);
    },
  },
  /*
   * La marche arrière (plan du 2026-10-22, tâche 5) : les freins d'une campagne, et le chemin du retour. La pause et la
   * déprogrammation sont les gestes de la console (`pauseCampaign`, `cancelSchedule`), sans confirmation : ils arrêtent.
   * La reprise fait repartir des messages : elle ne fait que préparer un oui sur l'état en pause, et c'est le clic d'un
   * admin qui la lance (B8) ; `launch_campaign` en rend le résultat.
   */
  {
    ...ficheOutilMcp('control_campaign'),
    fonction: 'console',
    description:
      'The brakes of a campaign, and the way back. pause: stops a campaign that is sending, within seconds; what has '
      + 'left stays sent, and the recipients not yet reached wait. unschedule: a scheduled campaign goes back to draft, '
      + 'nothing leaves. stop: ends for good a campaign fed by an incoming webhook (it takes no more arrivals, its history '
      + 'stays; refused for any other campaign, which is paused instead): it cannot be undone, and it is meant for an '
      + 'explicit request from the person, a stop and a pause being often confused. prepare_resume: for a PAUSED campaign, returns the summary of what resuming would send (the '
      + 'recipients still waiting), why it paused (pause_message: a quality pause asks to check the number first) and '
      + 'go_live, the button of its yes: the link of the console page where an administrator clicks to resume. Refused '
      + 'for a pause that only another gesture lifts (the number unlinked, its subscription unpaid). Show the summary with '
      + 'the link: nothing resumes before the click, which the person gives, never you; after it, launch_campaign with go_live_id '
      + 'returns what resumed. Pausing needs no yes: it is the emergency gesture of the console. Never prepare a paused '
      + 'campaign again with prepare_campaign: it would send to everyone.',
    // Rien ne part chez un tiers ; chaque `prepare_resume` prépare un nouveau oui : pas idempotente.
    annotations: ecriture('Pause, unschedule, stop or prepare to resume a campaign', false, false),
    entree: {
      type: 'object',
      properties: {
        campaign_id: { type: 'string', format: 'uuid', description: 'The campaign id (prepare_campaign, get_campaign_stats).' },
        action: {
          type: 'string', enum: ['pause', 'unschedule', 'stop', 'prepare_resume'],
          description: 'pause a sending campaign, unschedule a scheduled one, stop a webhook-fed one for good, or prepare_resume a paused one.',
        },
      },
      required: ['campaign_id', 'action'],
    },
    ecran: () => LISTES.campagnes,
    async executer(deps, tenantId, args, personne) {
      signataire(personne);
      const c = deps.campagnes;
      const campaignId = args.campaign_id;
      if (!estUuid(campaignId)) throw new RefusOutil('paramètre « campaign_id » : identifiant mal formé', 'invalid_args');
      const action = args.action;
      if (action !== 'pause' && action !== 'unschedule' && action !== 'stop' && action !== 'prepare_resume') {
        throw new RefusOutil('paramètre « action » : pause, unschedule, stop ou prepare_resume', 'invalid_args');
      }
      // L'appartenance d'abord, comme la route de la console : une campagne d'ailleurs n'existe pas.
      if (!(await c.route.repo.campaignBelongsTo(campaignId, tenantId))) throw new RefusOutil('campagne inconnue dans cet espace', 'not_found');
      if (action === 'pause') {
        if (!(await c.route.repo.pauseCampaign(campaignId, tenantId))) {
          throw new RefusOutil('campagne non suspendable : elle n’est pas en cours d’envoi', 'conflict');
        }
        return { campaign_id: campaignId, status: 'paused' };
      }
      if (action === 'unschedule') {
        if (!(await c.route.repo.cancelSchedule(campaignId, tenantId))) throw new RefusOutil('campagne non programmée : rien à déprogrammer', 'conflict');
        return { campaign_id: campaignId, status: 'draft' };
      }
      // L'arrêt définitif d'une campagne au fil de l'eau (B10, livraison 5a) : la fonction de la route `POST .../stop`.
      if (action === 'stop') {
        const r = await arreterCampagne(c.route, tenantId, campaignId);
        // L'appartenance est vérifiée plus haut : un refus ici dit « pas arrêtable » (déjà arrêtée, ou pas au fil de l'eau).
        if (!r.ok) throw new RefusOutil('campagne non arrêtable : déjà arrêtée, ou pas au fil de l’eau (une autre se met en pause)', 'conflict', { action: LISTES.campagnes });
        return { campaign_id: campaignId, status: 'completed' };
      }
      const etat = await c.route.repo.etatPourConfirmation(tenantId, campaignId);
      if (etat === null) throw new RefusOutil('campagne inconnue dans cet espace', 'not_found');
      if (etat.status !== 'paused') {
        throw new RefusOutil(REFUS_HORS_PAUSE[etat.status] ?? `seule une campagne en pause se reprend (statut ${etat.status})`, 'conflict');
      }
      // Le motif, que la console affiche à la pause : une pause pour la qualité du numéro ne doit pas repartir sur un oui
      // donné sans son avertissement.
      const pause = await c.route.repo.pauseDe(tenantId, campaignId);
      const motif = pause?.motif ?? null;
      if (motif !== null && PAUSES_SANS_REPRISE.has(motif)) {
        throw new RefusOutil(`${messageDePause(motif, null, undefined)} Elle ne se reprend pas par ce geste.`, 'conflict');
      }
      // Le oui de la reprise (B8) : l'état relu en base est gardé, et le clic le relit ; une reprise faite entre-temps dans
      // la console le rend caduc.
      const oui = valeurOuRefus(await proposer(deps.misesEnLigne, tenantId, personneRequise(personne), [{ type: 'campagne', campagne: campaignId }]));
      return {
        campaign_id: campaignId,
        status: 'paused',
        // Une campagne de scénario n'a pas de modèle : son scénario, relu en base (relecture de la 9c).
        template: etat.scenario === null ? { name: etat.templateName, language: etat.templateLanguage } : null,
        ...scenarioRelu(etat),
        category: etat.category,
        recipients_waiting: etat.recipientCount,
        // Un volume, jamais un montant, comme le récapitulatif de `prepare_campaign`.
        billable_messages_up_to: etat.recipientCount,
        pause_reason: motif,
        pause_message: motif === null ? null : messageDePause(motif, pause?.jusqua ?? null, undefined),
        go_live: boutonDuOui(oui),
        next_step: 'Show this summary to the person, pause_message included (why the campaign stopped, and whether it '
          + 'resumes on its own), then the link of go_live: nothing resumes before an administrator clicks its button. After '
          + 'the click, launch_campaign with campaign_id and go_live_id returns what resumed. Nothing has been sent.',
      };
    },
  },
];
