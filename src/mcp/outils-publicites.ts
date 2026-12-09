import { ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import type { DepsMcp, OutilMcp, ProprieteEntree } from './outils';
import { RefusOutil } from './saisie';
import { ecriture, lecture, personneRequise, plafondCouteux } from './outils-agent';
import { LISTES } from './ecran';
import { estUuid } from '../http/scope';
import {
  AUDIENCES_MAX, BORNES_BROUILLON, BROUILLON_INTROUVABLE, PUB_INTROUVABLE, REFUS_PUB_DIFFUSE, champsDuBrouillon,
  issueDeLEchecPub, type PubsRouteDeps,
} from '../http/pubs';
import { AGE_MIN_ADVANTAGE_BAS, AGE_MIN_ADVANTAGE_HAUT, BOUTONS_PUB } from '../../web/lib/partage/publicite';
import type { BrouillonPub, ChampsBrouillon } from '../pubs/brouillons.pg';
import type { Publicite } from '../pubs/publicites.pg';
import type { AudiencePoussee } from '../pubs/audiences.pg';
import type { EtapeEntonnoir } from '../pubs/entonnoir';

/**
 * LES PUBLICITÉS CLICK-TO-WHATSAPP DEPUIS CLAUDE (lot 7 du CSM virtuel, livraison 7.14, plan
 * `docs/superpowers/plans/2026-12-09-csm-lot7-publicites.md`) : le menu Publicités, par les MÊMES fonctions que ses routes
 * (`src/http/pubs.ts`) et le MÊME objet (`depsPubs`). Fonction `publicites`, au nom d'une personne, comme les écritures de
 * l'écran, réservées aux administrateurs ; les lectures aussi, comme les autres intégrations.
 * 🔴 Décisions de Julien du 2026-12-09 : publier une pub et relancer une pub en pause restent des boutons de la console (ce
 * sont eux qui font dépenser), la pause est directe ; créer une audience depuis un segment reste à la console ; Claude
 * prépare des brouillons SANS visuel. Aucun outil ici ne crée, ne publie ni ne relance une publicité.
 */
export type DepsPublicitesMcp = PubsRouteDeps;

const PUB_ID: ProprieteEntree = { type: 'string', format: 'uuid', description: 'The ad id (list_ads).' };
const BROUILLON_ID: ProprieteEntree = { type: 'string', format: 'uuid', description: 'The draft id (list_ad_drafts).' };

/** Un échec de la connexion publicitaire ou de Meta, dans les mots de la route (`issueDeLEchecPub`), en refus d'outil. */
function refusDeLEchec(err: unknown, quoi: string, tenantId: string): RefusOutil {
  const i = issueDeLEchecPub(err, quoi, tenantId);
  return new RefusOutil(i.error, i.statut === 502 ? 'unavailable' : 'conflict', { cause: i.code });
}

/** Un identifiant attendu en uuid : refusé avant la base, qui lèverait sur une autre forme. */
function idDe(args: Record<string, unknown>, cle: string, quoi: string): string {
  const v = args[cle];
  if (typeof v !== 'string' || !estUuid(v)) throw new RefusOutil(`paramètre « ${cle} » : l’identifiant ${quoi}`, 'invalid_args');
  return v;
}

const iso = (d: Date | null): string | null => (d === null ? null : d.toISOString());

/** Une publicité sous les noms de l'outil : ce que la liste de l'écran montre, sans les identifiants internes de Meta. */
function vuePub(p: Publicite): Record<string, unknown> {
  return {
    id: p.id, name: p.nom, state: p.etat, meta_status: p.statutMeta, rejection_reason: p.motifRefus,
    total_budget: p.budgetTotal, start: iso(p.debut), end: iso(p.fin), destination: p.destination, scenario_id: p.workflowId,
    qualification_tag: p.tagQualification, spend: p.depense, impressions: p.impressions, reach: p.couverture, clicks: p.clics,
    figures_read_at: iso(p.luLe), created_at: iso(p.creeLe), archived_at: iso(p.archiveeLe),
  };
}

const vueEtape = (e: EtapeEntonnoir): Record<string, unknown> => ({ count: e.nombre, cost: e.cout, rate: e.passage });

/** Un nombre qu'un brouillon garde en texte, rendu comme l'outil le prend : vide ou illisible, `null`. */
const nombreDe = (t: string): number | null => (t.trim() !== '' && Number.isFinite(Number(t)) ? Number(t) : null);

/** Un brouillon sous les noms de l'outil, JAMAIS ses octets : `has_visual` dit seulement s'il en porte un. */
function vueBrouillon(b: BrouillonPub): Record<string, unknown> {
  return {
    id: b.id, name: b.nom, title: b.titre, text: b.texte, prefilled_message: b.messagePreRempli, welcome_message: b.accueil,
    total_budget: nombreDe(b.budgetTotal), start: b.debut, end: b.fin,
    countries: b.pays.split(',').map((c) => c.trim()).filter((c) => c !== ''),
    age_min: nombreDe(b.ageMin), destination: b.destination, scenario_id: b.workflowId, qualification_tag: b.tagQualification,
    audiences_included: b.audiencesIncluses, audiences_excluded: b.audiencesExclues, button: b.bouton,
    has_visual: b.aUnVisuel ? 'image' : b.videoId !== null ? 'video' : null,
    created_at: b.creeLe, updated_at: b.modifieLe,
  };
}

/** Une audience construite depuis un segment, sous les noms de l'outil : son suivi, sans ses critères internes. */
const vueAudienceSegment = (a: AudiencePoussee): Record<string, unknown> => ({
  id: a.id, meta_audience_id: a.audienceId, name: a.nom, status: a.statut, pushed: a.pousses, received: a.recus,
  invalid: a.invalides, error: a.erreur, created_at: iso(a.creeLe), updated_at: iso(a.majLe),
});

/** La date et l'heure que le champ de l'écran écrit (`datetime-local`), dans le fuseau du compte publicitaire. */
const DATE_HEURE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):[0-5]\d$/;
const PAYS = /^[A-Za-z]{2}$/;
const ID_META = /^\d{1,40}$/;
/**
 * La date existe-t-elle au calendrier ? `Date.parse` accepte un 31 février (il le reporte au 3 mars, mesuré), quand le
 * champ date et heure de l'écran le refuse et rouvrirait le brouillon sur une date vide, sans le dire.
 */
function dateDuCalendrier(v: string): boolean {
  const [jour = '', heure = ''] = v.split('T');
  const [a, m, d] = jour.split('-').map(Number) as [number, number, number];
  const [hh, mm] = heure.split(':').map(Number) as [number, number];
  const t = new Date(Date.UTC(a, m - 1, d, hh, mm));
  return t.getUTCFullYear() === a && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** Le budget total d'un brouillon, en unités de la devise du compte : au-delà, une faute de frappe, pas un budget. */
const BUDGET_MAX = 1_000_000;

const texte = (max: number, quoi: string): ProprieteEntree => ({
  type: ['string', 'null'], maxLength: max, description: `${quoi}, ${max} characters at most; null empties it.`,
});

/** Les champs d'un brouillon, sous leurs noms anglais, avec les bornes de la route (`BORNES_BROUILLON`). */
const CHAMPS: Record<string, ProprieteEntree> = {
  name: texte(BORNES_BROUILLON.nom, 'The internal name of the ad'),
  title: texte(BORNES_BROUILLON.titre, 'The headline shown under the visual'),
  text: texte(BORNES_BROUILLON.texte, 'The main text of the ad'),
  prefilled_message: texte(BORNES_BROUILLON.messagePreRempli, 'The message already typed in WhatsApp when the person taps'),
  welcome_message: texte(BORNES_BROUILLON.accueil, 'The first message sent to the person who writes'),
  total_budget: {
    type: ['number', 'null'], minimum: 1, maximum: BUDGET_MAX,
    description: `The total budget, in the currency of the ad account (get_ads_state), from 1 to ${BUDGET_MAX}; null empties it.`,
  },
  start: {
    type: ['string', 'null'], pattern: DATE_HEURE.source,
    description: 'The start, YYYY-MM-DDTHH:mm, local time as the console form takes it; null empties it.',
  },
  end: {
    type: ['string', 'null'], pattern: DATE_HEURE.source,
    description: 'The end, YYYY-MM-DDTHH:mm, local time; null empties it.',
  },
  countries: {
    type: ['array', 'null'], maxItems: 50, items: { type: 'string', pattern: PAYS.source },
    description: `The targeted countries, two-letter codes (FR, BE...), ${BORNES_BROUILLON.pays} characters at most once joined; null or [] empties them.`,
  },
  age_min: {
    type: ['integer', 'null'], minimum: AGE_MIN_ADVANTAGE_BAS, maximum: AGE_MIN_ADVANTAGE_HAUT,
    description: `The minimum age, ${AGE_MIN_ADVANTAGE_BAS} to ${AGE_MIN_ADVANTAGE_HAUT} (Meta Advantage+ sets the maximum); null empties it.`,
  },
  destination: {
    type: 'string', enum: ['scenario', 'agent_meta'],
    description: 'Who answers the people who write: scenario (a published scenario of the workspace, scenario_id) or agent_meta (the Meta agent).',
  },
  scenario_id: {
    type: ['string', 'null'], format: 'uuid',
    description: 'The scenario that answers, for destination scenario (list_scenarios); null empties it.',
  },
  qualification_tag: texte(BORNES_BROUILLON.tagQualification, 'The tag that marks a qualified lead'),
  audiences_included: {
    type: 'array', maxItems: AUDIENCES_MAX, items: { type: 'string', pattern: ID_META.source },
    description: `The ids of the custom audiences to target (list_ad_audiences), ${AUDIENCES_MAX} at most.`,
  },
  audiences_excluded: {
    type: 'array', maxItems: AUDIENCES_MAX, items: { type: 'string', pattern: ID_META.source },
    description: `The ids of the custom audiences to leave out, ${AUDIENCES_MAX} at most, none also included.`,
  },
  button: { type: 'string', enum: [...BOUTONS_PUB], description: 'The button of the ad.' },
};

/** Les clés du corps de la route que chaque champ de l'outil remplit. */
type CorpsTexte = Record<'nom' | 'titre' | 'texte' | 'messagePreRempli' | 'accueil' | 'budgetTotal' | 'debut' | 'fin' | 'pays' | 'ageMin' | 'tagQualification', string>;

const donne = (args: Record<string, unknown>, cle: string): boolean => args[cle] !== undefined;

/** Un texte de l'outil : `null` vide le champ, au-delà de sa borne un refus. */
function texteDe(args: Record<string, unknown>, cle: string, max: number): string {
  const v = args[cle];
  if (v === null) return '';
  if (typeof v !== 'string' || v.length > max) throw new RefusOutil(`paramètre « ${cle} » : un texte de ${max} caractères au plus`, 'invalid_args');
  return v;
}

/**
 * Les champs donnés par l'outil, traduits vers le corps de la route : chacun dans la forme que le formulaire de la console
 * relit (les pays joints par des virgules, la date et l'heure de son champ, l'âge minimum d'Advantage+, le budget en nombre).
 */
function corpsDesArgs(args: Record<string, unknown>): Partial<CorpsTexte> & Record<string, unknown> {
  const c: Partial<CorpsTexte> & Record<string, unknown> = {};
  const textes: Array<[string, keyof CorpsTexte, number]> = [
    ['name', 'nom', BORNES_BROUILLON.nom], ['title', 'titre', BORNES_BROUILLON.titre], ['text', 'texte', BORNES_BROUILLON.texte],
    ['prefilled_message', 'messagePreRempli', BORNES_BROUILLON.messagePreRempli],
    ['welcome_message', 'accueil', BORNES_BROUILLON.accueil], ['qualification_tag', 'tagQualification', BORNES_BROUILLON.tagQualification],
  ];
  for (const [cle, champ, max] of textes) if (donne(args, cle)) c[champ] = texteDe(args, cle, max);
  if (donne(args, 'total_budget')) {
    const v = args.total_budget;
    if (v !== null && (typeof v !== 'number' || !Number.isFinite(v) || v < 1 || v > BUDGET_MAX)) {
      throw new RefusOutil(`paramètre « total_budget » : un nombre de 1 à ${BUDGET_MAX}`, 'invalid_args');
    }
    c.budgetTotal = v === null ? '' : String(v);
  }
  for (const [cle, champ] of [['start', 'debut'], ['end', 'fin']] as const) {
    if (!donne(args, cle)) continue;
    const v = args[cle];
    if (v !== null && (typeof v !== 'string' || !DATE_HEURE.test(v) || !dateDuCalendrier(v))) {
      throw new RefusOutil(`paramètre « ${cle} » : une date et une heure AAAA-MM-JJTHH:mm`, 'invalid_args');
    }
    c[champ] = v === null ? '' : v;
  }
  if (donne(args, 'countries')) {
    const v = args.countries;
    const liste = v === null ? [] : v;
    if (!Array.isArray(liste) || liste.length > 50 || !liste.every((p) => typeof p === 'string' && PAYS.test(p))) {
      throw new RefusOutil('paramètre « countries » : des codes de pays à deux lettres (FR, BE), 50 au plus', 'invalid_args');
    }
    const pays = [...new Set(liste.map((p) => (p as string).toUpperCase()))].join(',');
    if (pays.length > BORNES_BROUILLON.pays) throw new RefusOutil(`paramètre « countries » : ${BORNES_BROUILLON.pays} caractères au plus une fois joints`, 'invalid_args');
    c.pays = pays;
  }
  if (donne(args, 'age_min')) {
    const v = args.age_min;
    if (v !== null && (typeof v !== 'number' || !Number.isInteger(v) || v < AGE_MIN_ADVANTAGE_BAS || v > AGE_MIN_ADVANTAGE_HAUT)) {
      throw new RefusOutil(`paramètre « age_min » : un entier de ${AGE_MIN_ADVANTAGE_BAS} à ${AGE_MIN_ADVANTAGE_HAUT}`, 'invalid_args');
    }
    c.ageMin = v === null ? '' : String(v);
  }
  if (donne(args, 'destination')) {
    if (args.destination !== 'scenario' && args.destination !== 'agent_meta') throw new RefusOutil('paramètre « destination » : scenario ou agent_meta', 'invalid_args');
    c.destination = args.destination;
  }
  if (donne(args, 'scenario_id')) {
    const v = args.scenario_id;
    if (v !== null && (typeof v !== 'string' || !estUuid(v))) throw new RefusOutil('paramètre « scenario_id » : l’identifiant d’un scénario (list_scenarios)', 'invalid_args');
    c.workflowId = v;
  }
  for (const [cle, champ] of [['audiences_included', 'audiencesIncluses'], ['audiences_excluded', 'audiencesExclues']] as const) {
    if (!donne(args, cle)) continue;
    const v = args[cle];
    if (!Array.isArray(v) || v.length > AUDIENCES_MAX || !v.every((a) => typeof a === 'string' && ID_META.test(a))) {
      throw new RefusOutil(`paramètre « ${cle} » : des identifiants d’audience (list_ad_audiences), ${AUDIENCES_MAX} au plus`, 'invalid_args');
    }
    c[champ] = [...new Set(v as string[])];
  }
  if (donne(args, 'button')) {
    if (typeof args.button !== 'string' || !(BOUTONS_PUB as readonly string[]).includes(args.button)) {
      throw new RefusOutil(`paramètre « button » : ${BOUTONS_PUB.join(', ')}`, 'invalid_args');
    }
    c.bouton = args.button;
  }
  return c;
}

/** Le scénario d'un brouillon doit être de l'espace : la création de la pub le relira, l'outil le dit dès maintenant. */
async function scenarioDeLEspace(deps: DepsMcp, tenantId: string, workflowId: unknown): Promise<void> {
  if (typeof workflowId !== 'string') return;
  if ((await deps.publicites.scenarioEtat(tenantId, workflowId)) === 'inconnu') {
    throw new RefusOutil('scénario introuvable dans cet espace (list_scenarios)', 'not_found');
  }
}

/** Le corps final passé par la lecture de la route (`champsDuBrouillon`) : ses refus, dans ses mots. */
function champsVerifies(corps: Record<string, unknown>): ChampsBrouillon {
  const c = champsDuBrouillon(corps);
  if (!c.ok) throw new RefusOutil(c.erreur, 'invalid_args');
  return c.valeur;
}

export const OUTILS_PUBLICITES: OutilMcp[] = [
  {
    ...ficheOutilMcp('get_ads_state'),
    fonction: 'publicites',
    description: 'The ad account connection of the Ads menu: configured (the instance can connect one), connected, the ad '
      + 'account, the Facebook Page and whether it is linked to the WhatsApp number, the currency and time zone, and the '
      + 'account as Meta reports it (status: Meta account_status, 1 = active; has_payment_method). account is null when '
      + 'Meta could not be asked. Connecting, choosing the account and disconnecting happen in the console only (a '
      + 'Facebook login). Never a token.',
    annotations: lecture('Read the ads connection', true),
    entree: { type: 'object', properties: {}, additionalProperties: false },
    async executer(deps, tenantId, _args, personne) {
      personneRequise(personne);
      const p = deps.publicites;
      const c = await p.connexions.lire(tenantId);
      // Au mieux, comme la route : une panne chez Meta n'empêche pas de lire la connexion de notre base.
      const compte = c === null ? null : await p.etatCompte(tenantId).catch(() => null);
      return {
        configured: p.configId !== '',
        connected: c !== null,
        connection: c === null ? null : {
          ad_account_id: c.comptePubId, ad_account_name: c.compteNom, page_id: c.pageId, page_name: c.pageNom,
          page_linked: c.pageLiee, currency: c.devise, time_zone: c.fuseau, connected_at: iso(c.connecteLe),
          token_rejected_at: iso(c.jetonRejeteLe),
        },
        account: compte === null ? null : { status: compte.statut, disable_reason: compte.raisonDesactivation, has_payment_method: compte.moyenPaiement },
      };
    },
  },
  {
    ...ficheOutilMcp('list_ads'),
    fonction: 'publicites',
    description: 'The Click-to-WhatsApp ads of the workspace, as the Ads menu lists them: name, state (creation, '
      + 'echec_creation, prete: created at Meta and paused, publiee), meta_status and rejection_reason, the budget and dates, '
      + 'who answers (destination, scenario_id), and the figures last read at Meta (spend, impressions, reach, clicks, '
      + 'figures_read_at). archived_at: put away from the main list. get_ad reads the funnel of one.',
    annotations: lecture('List ads'),
    entree: { type: 'object', properties: {}, additionalProperties: false },
    async executer(deps, tenantId, _args, personne) {
      personneRequise(personne);
      return { ads: (await deps.publicites.publicites.lister(tenantId)).map(vuePub) };
    },
  },
  {
    ...ficheOutilMcp('get_ad'),
    fonction: 'publicites',
    description: 'One ad and its funnel, as its page in the console shows them: spend, impressions (cost per thousand), '
      + 'reach, clicks, leads (people who wrote), qualified leads, each with its count, cost and rate from the step '
      + 'before (null when not known yet), and not_handled (leads no one has answered).',
    annotations: lecture('Read an ad'),
    entree: { type: 'object', properties: { ad_id: PUB_ID }, required: ['ad_id'], additionalProperties: false },
    async executer(deps, tenantId, args, personne) {
      personneRequise(personne);
      const vue = await deps.publicites.lirePub(tenantId, idDe(args, 'ad_id', 'd’une publicité (list_ads)'));
      if (vue === null) throw new RefusOutil(PUB_INTROUVABLE, 'not_found');
      const e = vue.entonnoir;
      return {
        ad: vuePub(vue.publicite),
        funnel: {
          spend: e.depense, impressions: vueEtape(e.impressions), reach: e.couverture, clicks: vueEtape(e.clics),
          leads: vueEtape(e.leads), qualified: vueEtape(e.qualifies), not_handled: e.nonPrisEnCharge,
        },
      };
    },
  },
  {
    ...ficheOutilMcp('pause_ad'),
    fonction: 'publicites',
    description: 'Pauses an ad at Meta, as the Pause button does: its spending stops. Publishing an ad and resuming a paused '
      + 'one are console buttons only, since they make the budget spend.',
    // Mettre en pause deux fois laisse la même pub en pause ; l'appel part chez Meta.
    annotations: ecriture('Pause an ad', true, true),
    entree: { type: 'object', properties: { ad_id: PUB_ID }, required: ['ad_id'], additionalProperties: false },
    ecran: () => LISTES.publicites,
    async executer(deps, tenantId, args, personne) {
      personneRequise(personne);
      const id = idDe(args, 'ad_id', 'd’une publicité (list_ads)');
      // 🔴 HORS du plafond des opérations coûteuses, à la différence de la route : c'est le bouton d'arrêt d'une dépense, et
      // des lectures faites juste avant (les audiences) ne doivent jamais l'empêcher. Le principe est écrit sur la route
      // elle-même ; le plafond par personne du serveur MCP borne toujours la cadence.
      // La pub d'abord : la bascule lève une erreur nue sur un identifiant inconnu, qui se lirait comme une panne.
      if ((await deps.publicites.lirePub(tenantId, id)) === null) throw new RefusOutil(PUB_INTROUVABLE, 'not_found');
      try {
        await deps.publicites.basculerPub(tenantId, id, false);
      } catch (err) {
        throw refusDeLEchec(err, 'mise en pause', tenantId);
      }
      return { ad_id: id, paused: true };
    },
  },
  {
    ...ficheOutilMcp('set_ad_archived'),
    fonction: 'publicites',
    description: 'Puts an ad away from the main list of the Ads menu, or brings it back, as Archive and Unarchive do: '
      + 'nothing is sent to Meta. An ad that can still spend is refused: pause it first (pause_ad).',
    // Ranger deux fois ne change rien de plus ; rien ne sort de l'espace.
    annotations: ecriture('Archive an ad', true, false),
    entree: {
      type: 'object',
      properties: { ad_id: PUB_ID, archived: { type: 'boolean', description: 'true puts it away, false brings it back.' } },
      required: ['ad_id', 'archived'],
      additionalProperties: false,
    },
    ecran: () => LISTES.publicites,
    async executer(deps, tenantId, args, personne) {
      personneRequise(personne);
      const id = idDe(args, 'ad_id', 'd’une publicité (list_ads)');
      if (typeof args.archived !== 'boolean') throw new RefusOutil('paramètre « archived » : true ou false', 'invalid_args');
      const issue = await deps.publicites.publicites.archiver(tenantId, id, args.archived);
      if (issue === 'introuvable') throw new RefusOutil(PUB_INTROUVABLE, 'not_found');
      if (issue === 'diffuse') throw new RefusOutil(REFUS_PUB_DIFFUSE, 'conflict');
      return { ad_id: id, archived: args.archived };
    },
  },
  {
    ...ficheOutilMcp('list_ad_audiences'),
    fonction: 'publicites',
    description: 'The custom audiences of the connected ad account, read at Meta: id, name, subtype, approximate size '
      + '(null when Meta gives none), usable (only those can be targeted) and why not. truncated: Meta had more. Their '
      + 'ids go in audiences_included and audiences_excluded of a draft. Creating an audience from a segment of contacts '
      + 'happens in the console only.',
    annotations: lecture('List ad audiences', true),
    entree: { type: 'object', properties: {}, additionalProperties: false },
    async executer(deps, tenantId, _args, personne) {
      personneRequise(personne);
      // Le plafond des routes coûteuses, comme la route : la liste est lue chez Meta à chaque demande.
      await plafondCouteux(deps, tenantId);
      try {
        const l = await deps.publicites.audiences(tenantId);
        return {
          audiences: l.audiences.map((a) => ({
            id: a.id, name: a.nom, subtype: a.sousType, size_min: a.tailleMin, size_max: a.tailleMax, usable: a.utilisable, reason: a.raison,
          })),
          truncated: l.tronquee,
        };
      } catch (err) {
        throw refusDeLEchec(err, 'lecture des audiences', tenantId);
      }
    },
  },
  {
    ...ficheOutilMcp('list_segment_audiences'),
    fonction: 'publicites',
    description: 'The audiences built in the console from a segment of contacts, and how their push went: status (en_cours, '
      + 'a_jour, echec), how many numbers were pushed, how many Meta counted and how many were invalid, and the error of '
      + 'a failure. meta_audience_id is the id to target in a draft.',
    annotations: lecture('List segment audiences'),
    entree: { type: 'object', properties: {}, additionalProperties: false },
    async executer(deps, tenantId, _args, personne) {
      personneRequise(personne);
      try {
        return { audiences: (await deps.publicites.audiencesSegment.lister(tenantId)).map(vueAudienceSegment) };
      } catch (err) {
        throw refusDeLEchec(err, 'suivi des audiences', tenantId);
      }
    },
  },
  {
    ...ficheOutilMcp('list_ad_drafts'),
    fonction: 'publicites',
    description: 'The ad drafts of the Ads menu, the most recent first: every field of the form (create_ad_draft says '
      + 'each), and has_visual (image, video or null) without the visual itself. A draft spends nothing and exists only '
      + 'in the workspace, until an admin adds its visual and creates the ad in the console.',
    annotations: lecture('List ad drafts'),
    entree: { type: 'object', properties: {}, additionalProperties: false },
    async executer(deps, tenantId, _args, personne) {
      personneRequise(personne);
      return { drafts: (await deps.publicites.brouillons.lister(tenantId)).map(vueBrouillon) };
    },
  },
  {
    ...ficheOutilMcp('get_ad_draft'),
    fonction: 'publicites',
    description: 'One ad draft, every field of the form, and has_visual (image, video or null) without the visual itself.',
    annotations: lecture('Read an ad draft'),
    entree: { type: 'object', properties: { draft_id: BROUILLON_ID }, required: ['draft_id'], additionalProperties: false },
    async executer(deps, tenantId, args, personne) {
      personneRequise(personne);
      const b = await deps.publicites.brouillons.lire(tenantId, idDe(args, 'draft_id', 'd’un brouillon (list_ad_drafts)'));
      if (b === null) throw new RefusOutil(BROUILLON_INTROUVABLE, 'not_found');
      return vueBrouillon(b);
    },
  },
  {
    ...ficheOutilMcp('create_ad_draft'),
    fonction: 'publicites',
    description: 'Saves an ad draft in the Ads menu, as Save as draft does there, WITHOUT a visual: an admin adds the image '
      + 'or video in the console, then creates and publishes the ad there (creating, publishing and resuming an ad are '
      + 'console buttons, since they make the budget spend). Every field is optional, as a draft keeps unfinished work; '
      + 'each takes the form the console form reads back. Spends nothing and sends nothing to Meta.',
    // Un brouillon de plus à chaque appel : pas idempotente. Rien ne sort de l'espace.
    annotations: ecriture('Save an ad draft', false, false),
    entree: { type: 'object', properties: { ...CHAMPS }, additionalProperties: false },
    ecran: () => LISTES.publicites,
    async executer(deps, tenantId, args, personne) {
      personneRequise(personne);
      const corps = corpsDesArgs(args);
      await scenarioDeLEspace(deps, tenantId, corps.workflowId);
      // Ni `image` ni `video` : un brouillon de Claude n'a pas de visuel (décision de Julien du 2026-12-09).
      const id = await deps.publicites.brouillons.creer(tenantId, champsVerifies(corps));
      const b = await deps.publicites.brouillons.lire(tenantId, id);
      return b === null ? { id } : vueBrouillon(b);
    },
  },
  {
    ...ficheOutilMcp('update_ad_draft'),
    fonction: 'publicites',
    description: 'Changes an ad draft of the Ads menu. Only the fields provided change; the visual an admin added in the '
      + 'console stays. Same fields and checks as create_ad_draft; null empties a field.',
    // Écrire deux fois les mêmes champs ne change rien de plus ; rien ne sort de l'espace.
    annotations: ecriture('Update an ad draft', true, false),
    entree: {
      type: 'object',
      properties: { draft_id: BROUILLON_ID, ...CHAMPS },
      required: ['draft_id'],
      additionalProperties: false,
    },
    ecran: () => LISTES.publicites,
    async executer(deps, tenantId, args, personne) {
      personneRequise(personne);
      const id = idDe(args, 'draft_id', 'd’un brouillon (list_ad_drafts)');
      if (!Object.keys(CHAMPS).some((k) => donne(args, k))) throw new RefusOutil('rien à modifier : au moins un champ du brouillon', 'invalid_args');
      const nouveaux = corpsDesArgs(args);
      const b = await deps.publicites.brouillons.lire(tenantId, id);
      if (b === null) throw new RefusOutil(BROUILLON_INTROUVABLE, 'not_found');
      if (donne(args, 'scenario_id')) await scenarioDeLEspace(deps, tenantId, nouveaux.workflowId);
      // La route remplace TOUS les champs de texte : ceux que l'outil ne donne pas reprennent leur valeur. Les audiences
      // et le bouton, absents, ne sont pas touchés ; ni `image` ni `video` : le visuel de l'admin reste.
      const corps = {
        nom: b.nom, titre: b.titre, texte: b.texte, messagePreRempli: b.messagePreRempli, accueil: b.accueil,
        budgetTotal: b.budgetTotal, debut: b.debut, fin: b.fin, pays: b.pays, ageMin: b.ageMin, ageMax: b.ageMax,
        tagQualification: b.tagQualification, destination: b.destination, workflowId: b.workflowId,
        ...nouveaux,
        // Le refus « incluse et exclue » juge les deux listes ENTIÈRES : celle qu'on donne, et celle que le brouillon garde.
        ...(nouveaux.audiencesIncluses !== undefined || nouveaux.audiencesExclues !== undefined
          ? { audiencesIncluses: nouveaux.audiencesIncluses ?? b.audiencesIncluses, audiencesExclues: nouveaux.audiencesExclues ?? b.audiencesExclues }
          : {}),
      };
      if (!(await deps.publicites.brouillons.mettreAJour(tenantId, id, champsVerifies(corps)))) throw new RefusOutil(BROUILLON_INTROUVABLE, 'not_found');
      const relu = await deps.publicites.brouillons.lire(tenantId, id);
      return relu === null ? { id } : vueBrouillon(relu);
    },
  },
  {
    ...ficheOutilMcp('delete_ad_draft'),
    fonction: 'publicites',
    description: 'Deletes an ad draft of the Ads menu, its visual with it. Nothing existed at Meta for a draft. It cannot be undone.',
    // Supprimer deux fois ne supprime rien de plus (le second appel ne le trouve plus) ; rien ne sort de l'espace.
    annotations: ecriture('Delete an ad draft', true, false),
    entree: { type: 'object', properties: { draft_id: BROUILLON_ID }, required: ['draft_id'], additionalProperties: false },
    ecran: () => LISTES.publicites,
    async executer(deps, tenantId, args, personne) {
      personneRequise(personne);
      const id = idDe(args, 'draft_id', 'd’un brouillon (list_ad_drafts)');
      if (!(await deps.publicites.brouillons.supprimer(tenantId, id))) throw new RefusOutil(BROUILLON_INTROUVABLE, 'not_found');
      return { deleted: true, id };
    },
  },
];
