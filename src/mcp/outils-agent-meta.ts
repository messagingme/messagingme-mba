import { ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import { CORPS_SKILL_MAX, DESCRIPTION_SKILL_MAX, TITRE_SKILL_MAX, TITRE_SKILL_RE } from '../../web/lib/partage/agent-meta';
import type { DepsMcp, OutilMcp, ProprieteEntree } from './outils';
import { RefusOutil, entierBorne, refusDuCoeur, texteObligatoire } from './saisie';
import { ecriture, lecture, personneRequise } from './outils-agent';
import { PAS_POUR_360DIALOG } from './outils-prerequis';
import { ECRANS } from './ecran';
import { MetaApiError } from '../meta/errors';
import { CompteChez360dialog } from '../meta/credentials';
import { texteDe } from '../lib/erreur';
import { RefusConnaissanceMba } from '../mba/connaissance';
import { normaliser, planifierImport, type FaqRow } from '../mba/faq-import';
import type { AgentSettings, BusinessInfo, Faq, MbaClient, Skill } from '../mba/client';
import type { CompletionMba, EtatTache, TacheMba } from '../mba/completion';
import { ESSAIS_AFFICHES } from '../agent/test-runs';
import {
  CONVERSATION_ESSAI_MAX, MAX_CHAMP_ACTIVITE, MAX_CHAMP_CONTACT, MAX_IMPORT, MESSAGE_ESSAI_MAX,
  agentIdDe, appliquerDepuisFormulaire, appliquerImportFaq, champTexte, essayerMba, extraireImportFaq, lireCompletionMba,
  lireEtatMba, lireFaq, lireSkill, valeurMutation,
} from '../http/mba';

/**
 * L'AGENT DE META DEPUIS CLAUDE (lot 7 du CSM virtuel, livraison 7.1, plan
 * `docs/superpowers/plans/2026-12-04-csm-lot7-agent-meta.md`) : son état, sa fiche d'activité, sa FAQ, ses consignes et
 * le bac à sable, par les MÊMES gestes que ses onglets de la console (`src/http/mba.ts`, qui les exporte) et le MÊME
 * câblage (`MbaRouteDeps`, au journal des suppressions près, signé `mcp`). Fonction d'offre `agent_meta` (Business et
 * Entreprise) : en Pro, l'outil reste listé et refuse avec le lien de l'offre.
 *
 * 🔴 LE NUMÉRO SE RÉSOUT ICI, CÔTÉ SERVEUR (`getTenantPhoneNumberId`), comme l'interrupteur de l'Accueil : aucun outil
 * ne prend de numéro, donc aucun ne peut viser l'agent du numéro d'un autre client. La surface de Meta est indexée par
 * numéro : sur les routes, c'est `phoneNumberBelongsToTenant` qui tient cette isolation.
 *
 * Les écritures se font au nom d'une personne, directement, comme les formulaires de la console : seules les
 * suppressions entrent à l'historique des réglages (chez Meta, une suppression est définitive), et le serveur MCP
 * journalise de toute façon chaque écriture réussie. Ce que Meta ou le lecteur d'un import refuse revient en refus
 * lisible, jamais en « échec interne » qu'un agent relancerait.
 */

type ContexteMeta = { tenant: string; pn: string; client: MbaClient };

const SANS_NUMERO = 'aucun numéro WhatsApp relié à cet espace : l’agent de Meta vit sur le numéro, à connecter d’abord '
  + '(start_whatsapp_connection)';

/**
 * Un refus de Meta devient un refus lisible, avec la phrase de Meta : sinon l'assistant lirait une panne et renverrait la
 * même chose. Un refus qui se réessaie le dit (débit, panne de Meta), un refus local de la connaissance garde sa phrase, un
 * numéro relié par 360dialog reçoit celle de la console. Le reste est une panne.
 */
async function chezMeta<T>(appel: () => Promise<T>): Promise<T> {
  try {
    return await appel();
  } catch (err) {
    if (err instanceof CompteChez360dialog) throw new RefusOutil(PAS_POUR_360DIALOG, 'conflict');
    if (err instanceof RefusConnaissanceMba) throw new RefusOutil(err.message, err.statusCode === 409 ? 'conflict' : 'invalid_args');
    if (err instanceof MetaApiError) {
      const phrase = (err.userMessage ?? err.message).slice(0, 300);
      if (err.httpStatus === 429) {
        const s = Math.max(1, Math.ceil((err.retryAfterMs ?? 30_000) / 1000));
        throw new RefusOutil(`Meta limite les appels pour l’instant : ${phrase}`, 'rate_limited', { reessayerDansS: s, cause: 'meta_rejected' });
      }
      if (err.httpStatus >= 500) throw new RefusOutil(`Meta ne répond pas pour l’instant : ${phrase}`, 'unavailable', { cause: 'meta_rejected' });
      if (err.httpStatus >= 400 && !err.retryable) {
        throw new RefusOutil(`Meta a refusé : ${phrase}`, err.httpStatus === 404 ? 'not_found' : 'invalid_args', { cause: 'meta_rejected' });
      }
    }
    throw err;
  }
}

async function numeroMeta(deps: DepsMcp, tenantId: string): Promise<string> {
  const pn = await deps.agentMeta.repo.getTenantPhoneNumberId(tenantId);
  if (!pn) throw new RefusOutil(SANS_NUMERO, 'conflict');
  return pn;
}

async function contexteMeta(deps: DepsMcp, tenantId: string): Promise<ContexteMeta> {
  const pn = await numeroMeta(deps, tenantId);
  return { tenant: tenantId, pn, client: await chezMeta(() => deps.agentMeta.meta.mbaClientForTenant(tenantId)) };
}

const VERS_ETAT: Readonly<Record<EtatTache, string>> = { faite: 'done', a_faire: 'to_do', inconnue: 'unknown' };
const VERS_TACHE: Readonly<Record<TacheMba['cle'], string>> = {
  business_info: 'business_info', faq: 'faq', competences: 'skills', activation: 'switched_on', fichiers: 'files',
  sites: 'websites', connecteurs: 'connectors', outils: 'tools',
};

function vueCompletion(c: CompletionMba): Record<string, unknown> {
  return {
    required_done: c.faites,
    required_total: c.total,
    required_unknown: c.indeterminees,
    tasks: c.taches.map((t) => ({
      task: VERS_TACHE[t.cle], required: t.requise, state: VERS_ETAT[t.etat], ...(t.raison === undefined ? {} : { why: t.raison }),
    })),
  };
}

function vueReglages(s: AgentSettings | null): Record<string, unknown> | null {
  if (s === null) return null;
  const h = s.handoff;
  return {
    switched_on: s.rollout?.enabled === true,
    audience: s.ai_audience ?? null,
    follow_up: typeof s.followup?.enabled === 'boolean' ? s.followup.enabled : null,
    never_say_phrases: Array.isArray(s.never_say_phrases) ? s.never_say_phrases.filter((p) => typeof p === 'string') : [],
    hand_off: h ? {
      enabled: typeof h.enabled === 'boolean' ? h.enabled : null,
      message_selection: h.message_selection ?? null,
      message: typeof h.message === 'string' ? h.message : null,
    } : null,
  };
}

const vueFaq = (f: Faq): Record<string, unknown> => ({ faq_id: f.id ?? null, question: f.question, answer: f.answer });

/** Les instructions d'une compétence en liste : un extrait, l'entier se lit par `skill_id` (jusqu'à 20 000 caractères chacune). */
const EXTRAIT_INSTRUCTIONS = 500;
const vueSkill = (s: Skill, entiere: boolean): Record<string, unknown> => ({
  skill_id: s.id ?? null,
  title: s.title,
  description: s.description,
  instructions: entiere ? s.skill : s.skill.slice(0, EXTRAIT_INSTRUCTIONS),
  ...(entiere ? {} : { instructions_truncated: s.skill.length > EXTRAIT_INSTRUCTIONS }),
  status: s.status ?? null,
});

const ID_META = (quoi: string, outil: string): ProprieteEntree => ({
  type: 'string', minLength: 1, maxLength: 200, description: `The ${quoi} id, from ${outil}.`,
});
const QUESTION: ProprieteEntree = { type: 'string', minLength: 1, description: 'The question, as a customer would ask it.' };
const REPONSE: ProprieteEntree = { type: 'string', minLength: 1, description: 'The answer the agent gives.' };
const TITRE: ProprieteEntree = {
  type: 'string', minLength: 1, maxLength: TITRE_SKILL_MAX, pattern: TITRE_SKILL_RE.source,
  description: 'Lowercase letters, digits and hyphens, e.g. return-policy.',
};
const DECLENCHEUR: ProprieteEntree = {
  type: 'string', minLength: 1, maxLength: DESCRIPTION_SKILL_MAX,
  description: 'WHEN the agent applies the skill, e.g. "Apply when the customer asks about returns".',
};
const INSTRUCTIONS: ProprieteEntree = {
  type: 'string', minLength: 1, maxLength: CORPS_SKILL_MAX, description: 'What the agent does, in natural language.',
};

/** Une consigne des trois paramètres de l'outil ; `instructions` est le `skill` de Meta et de la route. */
function consigne(args: Record<string, unknown>): Skill {
  const lu = lireSkill({ title: args.title, description: args.description, skill: args.instructions });
  if ('error' in lu) throw new RefusOutil(lu.error.replace(/^skill /, 'instructions '), 'invalid_args');
  return lu.skill;
}

function questionReponse(args: Record<string, unknown>): Faq {
  const lu = lireFaq({ question: args.question, answer: args.answer });
  if ('error' in lu) throw new RefusOutil(lu.error, 'invalid_args');
  return lu.faq;
}

const CHAMPS_ACTIVITE = ['business_description', 'payment_method', 'return_policy', 'purchase_info', 'delivery_and_shipping'] as const;
const CHAMPS_CONTACT = ['email', 'hours_of_operation', 'address'] as const;
const champActivite = (description: string): ProprieteEntree => ({
  type: 'string', maxLength: MAX_CHAMP_ACTIVITE, description: `${description} An empty text clears it.`,
});
const champContact = (description: string): ProprieteEntree => ({
  type: 'string', maxLength: MAX_CHAMP_CONTACT, description: `${description} An empty text clears it.`,
});

/** Le texte d'une source CSV collée : au-delà, ce n'est plus une FAQ (cinq cents questions au plus de toute façon). */
export const MAX_CSV_IMPORT = 500_000;
const MAX_URL_IMPORT = 2048;
/**
 * Les écritures d'un appel d'import : une cinquantaine d'appels à Meta tiennent sous le délai de la passerelle (100 s).
 * Au-delà, l'outil rend la main avec `remaining`, et l'appel suivant reprend sur la même source : sans cette borne, un
 * import coupé par la passerelle et relancé par l'agent recréerait ce que le premier n'avait pas encore écrit.
 */
export const ECRITURES_PAR_IMPORT = 50;
/** Ce qu'un aperçu montre de chaque liste ; les comptes disent le reste. */
const APERCU_MAX = 100;

const SOURCES_IMPORT: Record<string, ProprieteEntree> = {
  items: {
    type: 'array', maxItems: MAX_IMPORT,
    items: {
      type: 'object',
      properties: { question: QUESTION, answer: REPONSE },
      required: ['question', 'answer'],
      additionalProperties: false,
    },
    description: `The questions and answers, ${MAX_IMPORT} at most.`,
  },
  csv: {
    type: 'string', minLength: 1, maxLength: MAX_CSV_IMPORT,
    description: 'Pasted CSV or TSV text: the question and answer columns by their name, else the first two columns.',
  },
  url: {
    type: 'string', minLength: 1, maxLength: MAX_URL_IMPORT,
    description: 'A public https page: JSON, CSV, or HTML with a FAQPage JSON-LD, <details><summary> or <dl> structure.',
  },
};

/**
 * Une source et une seule, bornée comme le schéma l'annonce, puis la même extraction que la route. Un refus du lecteur
 * (un CSV démesuré, une lecture interrompue à son échéance) revient avec sa phrase, comme sur la route.
 */
async function lignesDeLImport(deps: DepsMcp, args: Record<string, unknown>): Promise<{ lignes: FaqRow[]; source: string }> {
  const fournies = ['items', 'csv', 'url'].filter((c) => args[c] !== undefined);
  if (fournies.length !== 1) throw new RefusOutil('une source et une seule : items, csv ou url', 'invalid_args');
  if (args.items !== undefined && (!Array.isArray(args.items) || args.items.length > MAX_IMPORT)) {
    throw new RefusOutil(`paramètre « items » : une liste de ${MAX_IMPORT} questions au plus`, 'invalid_args');
  }
  if (args.csv !== undefined && (typeof args.csv !== 'string' || args.csv.length > MAX_CSV_IMPORT)) {
    throw new RefusOutil(`paramètre « csv » : un texte de ${MAX_CSV_IMPORT} caractères au plus`, 'invalid_args');
  }
  if (args.url !== undefined && (typeof args.url !== 'string' || args.url.length > MAX_URL_IMPORT)) {
    throw new RefusOutil(`paramètre « url » : une adresse de ${MAX_URL_IMPORT} caractères au plus`, 'invalid_args');
  }
  let extrait: Awaited<ReturnType<typeof extraireImportFaq>>;
  try {
    extrait = await extraireImportFaq({ items: args.items, csv: args.csv, url: args.url }, deps.agentMeta);
  } catch (e) {
    const statut = (e as { statusCode?: unknown } | null)?.statusCode;
    if (typeof statut === 'number' && statut >= 400 && statut < 500) throw refusDuCoeur({ statut, message: texteDe(e) });
    throw e;
  }
  if ('error' in extrait) throw new RefusOutil(extrait.error, extrait.code === 503 ? 'unavailable' : 'invalid_args');
  const lignes = normaliser(extrait.lignes);
  if (lignes.length === 0) throw new RefusOutil('aucune paire question/réponse trouvée dans cette source', 'invalid_args');
  if (lignes.length > MAX_IMPORT) throw new RefusOutil(`${lignes.length} questions trouvées, maximum ${MAX_IMPORT} par import`, 'too_large');
  return { lignes, source: extrait.source };
}

const SANS_ARGUMENT = { type: 'object' as const, properties: {}, additionalProperties: false as const };
const EN_DIRECT = ' Takes effect at once in the answers of a switched-on agent, as in the console.';

export const OUTILS_AGENT_META: OutilMcp[] = [
  {
    ...ficheOutilMcp('get_meta_agent'),
    fonction: 'agent_meta',
    description:
      'Reads the Meta Business Agent of the workspace WhatsApp number: Meta\'s own AI agent, which answers customers on '
      + 'WhatsApp from the knowledge set in the console (Meta Business Agent page). Tells whether Meta opened it on this '
      + 'number (eligible), whether it is set up (onboarded), its settings (switched_on: Meta\'s on/off switch; audience: '
      + 'ALLOWLISTED_ONLY when it only answers the conversations the platform hands it, EVERYONE when it answers everyone '
      + 'as the workspace default responder; follow_up; never_say_phrases; hand_off), the setup tasks done and left (null '
      + 'while Meta has not opened it on the number), and how many messages it has written (null when unknown). Its '
      + 'knowledge: get_meta_agent_business_info, list_meta_agent_faq, list_meta_agent_skills; try it with test_meta_agent.',
    annotations: lecture('Read the Meta Business Agent', true),
    entree: SANS_ARGUMENT,
    async executer(deps, tenantId) {
      const ctx = await contexteMeta(deps, tenantId);
      const [etat, messages] = await Promise.all([
        lireEtatMba(deps.agentMeta, ctx),
        // `null` quand on ne sait pas, jamais 0 : un zéro affirmerait que l'agent n'a parlé à personne.
        deps.agentMeta.stats.messagesEcritsParMba(tenantId).catch(() => null),
      ]);
      // Un agent que Meta n'a pas ouvert n'a rien à faire : l'écran tait lui aussi ses tâches (« offert et inerte »).
      const completion = etat.eligible ? await lireCompletionMba(ctx.client, ctx.pn) : null;
      return {
        phone_number_id: etat.phoneNumberId,
        eligible: etat.eligible,
        onboarded: etat.onboarded,
        agent_id: etat.agentId,
        settings: vueReglages(etat.settings),
        setup: completion === null ? null : vueCompletion(completion),
        messages_written: messages,
      };
    },
  },
  {
    ...ficheOutilMcp('get_meta_agent_business_info'),
    fonction: 'agent_meta',
    description:
      'Reads the business info the Meta Business Agent answers from (console Meta Business Agent, Business info tab): '
      + 'business description, payment methods, return policy, purchase info, delivery and shipping, and contact '
      + '(email, opening hours, address).',
    annotations: lecture('Read the Meta Business Agent business info', true),
    entree: SANS_ARGUMENT,
    async executer(deps, tenantId) {
      const ctx = await contexteMeta(deps, tenantId);
      const bi: BusinessInfo = await chezMeta(() => ctx.client.getBusinessInfo(ctx.pn));
      return {
        business_description: bi.business_description ?? null,
        payment_method: bi.payment_method ?? null,
        return_policy: bi.return_policy ?? null,
        purchase_info: bi.purchase_info ?? null,
        delivery_and_shipping: bi.delivery_and_shipping ?? null,
        contact_info: bi.contact_info ?? null,
      };
    },
  },
  {
    ...ficheOutilMcp('update_meta_agent_business_info'),
    fonction: 'agent_meta',
    description:
      'Updates the business info of the Meta Business Agent, as the console Business info tab does: only the fields '
      + 'provided change, an empty text clears a field, and the contact_info fields provided merge with the current ones.'
      + EN_DIRECT,
    annotations: ecriture('Update the Meta Business Agent business info', true, true),
    entree: {
      type: 'object',
      properties: {
        business_description: champActivite('What the business does.'),
        payment_method: champActivite('The payment methods accepted.'),
        return_policy: champActivite('The return policy.'),
        purchase_info: champActivite('How to buy.'),
        delivery_and_shipping: champActivite('Delivery and shipping.'),
        contact_info: {
          type: 'object',
          properties: {
            email: champContact('The contact email.'),
            hours_of_operation: champContact('The opening hours.'),
            address: champContact('The address.'),
          },
          additionalProperties: false,
          description: 'The contact details to change: email, hours_of_operation, address.',
        },
      },
      additionalProperties: false,
    },
    ecran: () => ECRANS.agentMeta('business'),
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const patch: BusinessInfo = {};
      for (const cle of CHAMPS_ACTIVITE) {
        const r = champTexte(args[cle], MAX_CHAMP_ACTIVITE);
        if ('error' in r) throw new RefusOutil(`paramètre « ${cle} » : ${r.error}`, 'invalid_args');
        if (r.valeur !== undefined) patch[cle] = r.valeur;
      }
      const contact = args.contact_info;
      if (contact !== undefined) {
        if (typeof contact !== 'object' || contact === null || Array.isArray(contact)) {
          throw new RefusOutil('paramètre « contact_info » : un objet (email, hours_of_operation, address)', 'invalid_args');
        }
        // Le serveur ne refuse les clés inconnues qu'au premier niveau : ici, une clé hors des trois ne serait pas écrite
        // et l'outil annoncerait pourtant un succès.
        const inconnues = Object.keys(contact).filter((c) => !(CHAMPS_CONTACT as readonly string[]).includes(c));
        if (inconnues.length > 0) {
          throw new RefusOutil(`paramètre « contact_info » : ${inconnues.join(', ')} inconnu ; email, hours_of_operation ou address`, 'invalid_args');
        }
        const sortie: Record<string, string> = {};
        for (const cle of CHAMPS_CONTACT) {
          const r = champTexte((contact as Record<string, unknown>)[cle], MAX_CHAMP_CONTACT);
          if ('error' in r) throw new RefusOutil(`paramètre « contact_info.${cle} » : ${r.error}`, 'invalid_args');
          if (r.valeur !== undefined) sortie[cle] = r.valeur;
        }
        if (Object.keys(sortie).length === 0) throw new RefusOutil('paramètre « contact_info » : rien à changer (email, hours_of_operation ou address)', 'invalid_args');
        patch.contact_info = sortie;
      }
      if (Object.keys(patch).length === 0) throw new RefusOutil('rien à changer : au moins un champ de la fiche d’activité', 'invalid_args');
      const ctx = await contexteMeta(deps, tenantId);
      const fait = await chezMeta(() => appliquerDepuisFormulaire(deps.agentMeta, ctx, p.userId, { type: 'business.modifier', patch }));
      return valeurMutation(fait);
    },
  },
  {
    ...ficheOutilMcp('list_meta_agent_faq'),
    fonction: 'agent_meta',
    description:
      'Lists the FAQ of the Meta Business Agent (the questions and answers it answers from), each entry with its faq_id, '
      + 'page by page (limit, offset; next_offset when there is more), and their count: Meta warns that a few hundred '
      + 'entries already degrade its answers.',
    annotations: lecture('List the Meta Business Agent FAQ', true),
    entree: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Entries per page, 100 by default.' },
        offset: { type: 'integer', minimum: 0, maximum: 9999, description: 'Entries to skip, from next_offset.' },
      },
      additionalProperties: false,
    },
    async executer(deps, tenantId, args) {
      const limit = entierBorne(args, 'limit', 100, 1, 200);
      const offset = entierBorne(args, 'offset', 0, 0, 9999);
      const ctx = await contexteMeta(deps, tenantId);
      const faqs = await chezMeta(() => ctx.client.listFaqs(ctx.pn));
      const page = faqs.slice(offset, offset + limit);
      return { count: faqs.length, offset, faq: page.map(vueFaq), next_offset: offset + page.length < faqs.length ? offset + page.length : null };
    },
  },
  {
    ...ficheOutilMcp('add_meta_agent_faq'),
    fonction: 'agent_meta',
    description: 'Adds a question and its answer to the Meta Business Agent FAQ, as the console FAQ tab does. For many at '
      + 'once, import_meta_agent_faq.' + EN_DIRECT,
    annotations: ecriture('Add a Meta Business Agent FAQ entry', false, true),
    entree: { type: 'object', properties: { question: QUESTION, answer: REPONSE }, required: ['question', 'answer'], additionalProperties: false },
    ecran: () => ECRANS.agentMeta('faq'),
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const faq = questionReponse(args);
      const ctx = await contexteMeta(deps, tenantId);
      return valeurMutation(await chezMeta(() => appliquerDepuisFormulaire(deps.agentMeta, ctx, p.userId, { type: 'faq.ajouter', valeur: faq })));
    },
  },
  {
    ...ficheOutilMcp('update_meta_agent_faq'),
    fonction: 'agent_meta',
    description: 'Replaces the question and the answer of a Meta Business Agent FAQ entry (faq_id from list_meta_agent_faq): '
      + 'both are required, as in the console.' + EN_DIRECT,
    annotations: ecriture('Update a Meta Business Agent FAQ entry', true, true),
    entree: {
      type: 'object',
      properties: { faq_id: ID_META('FAQ entry', 'list_meta_agent_faq'), question: QUESTION, answer: REPONSE },
      required: ['faq_id', 'question', 'answer'],
      additionalProperties: false,
    },
    ecran: () => ECRANS.agentMeta('faq'),
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const id = texteObligatoire(args, 'faq_id', 200);
      const faq = questionReponse(args);
      const ctx = await contexteMeta(deps, tenantId);
      return valeurMutation(await chezMeta(() => appliquerDepuisFormulaire(deps.agentMeta, ctx, p.userId, { type: 'faq.modifier', id, valeur: faq })));
    },
  },
  {
    ...ficheOutilMcp('delete_meta_agent_faq'),
    fonction: 'agent_meta',
    description: 'Deletes a Meta Business Agent FAQ entry (faq_id from list_meta_agent_faq). Meta keeps no copy: the entry '
      + 'stays readable in the History tab of the console.' + EN_DIRECT,
    annotations: ecriture('Delete a Meta Business Agent FAQ entry', true, true),
    entree: { type: 'object', properties: { faq_id: ID_META('FAQ entry', 'list_meta_agent_faq') }, required: ['faq_id'], additionalProperties: false },
    ecran: () => ECRANS.agentMeta('faq'),
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const id = texteObligatoire(args, 'faq_id', 200);
      const ctx = await contexteMeta(deps, tenantId);
      return valeurMutation(await chezMeta(() => appliquerDepuisFormulaire(deps.agentMeta, ctx, p.userId, { type: 'faq.supprimer', id })));
    },
  },
  {
    ...ficheOutilMcp('preview_meta_agent_faq_import'),
    fonction: 'agent_meta',
    description:
      'Previews a FAQ import into the Meta Business Agent without writing anything, from ONE source: items (questions and '
      + 'answers), csv (pasted text) or url (a public page). Tells which questions would be created, which updated (same '
      + `question, new answer; ${APERCU_MAX} of each at most, with their counts) and how many are already there unchanged. `
      + `${MAX_IMPORT} questions at most per import; nothing is ever deleted. Then import_meta_agent_faq with the same source.`,
    annotations: lecture('Preview a Meta Business Agent FAQ import', true),
    entree: { type: 'object', properties: SOURCES_IMPORT, additionalProperties: false },
    async executer(deps, tenantId, args, personne) {
      personneRequise(personne);
      // Le numéro d'abord, comme la route : un espace sans agent ne fait pas lire de page tierce.
      const ctx = await contexteMeta(deps, tenantId);
      const { lignes, source } = await lignesDeLImport(deps, args);
      const plan = planifierImport(await chezMeta(() => ctx.client.listFaqs(ctx.pn)), lignes);
      return {
        source,
        total: lignes.length,
        to_create_count: plan.aCreer.length,
        to_create: plan.aCreer.slice(0, APERCU_MAX).map((f) => ({ question: f.question, answer: f.answer })),
        to_update_count: plan.aMettreAJour.length,
        to_update: plan.aMettreAJour.slice(0, APERCU_MAX).map((f) => ({ faq_id: f.id, question: f.question, answer: f.answer })),
        unchanged: plan.inchangees,
      };
    },
  },
  {
    ...ficheOutilMcp('import_meta_agent_faq'),
    fonction: 'agent_meta',
    description:
      'Imports a FAQ into the Meta Business Agent from the same ONE source as preview_meta_agent_faq_import: creates the '
      + 'new questions, updates the changed answers, leaves the rest, deletes nothing. Meta has no bulk write: entries go '
      + `one by one, ${ECRITURES_PAR_IMPORT} per call at most, and the import stops at the first refusal. It tells what `
      + 'was done; while remaining is above 0 and nothing failed, call it again with the same source to go on, it resumes '
      + 'where it stopped.' + EN_DIRECT,
    annotations: ecriture('Import a Meta Business Agent FAQ', true, true),
    entree: { type: 'object', properties: SOURCES_IMPORT, additionalProperties: false },
    ecran: () => ECRANS.agentMeta('faq'),
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const ctx = await contexteMeta(deps, tenantId);
      const { lignes, source } = await lignesDeLImport(deps, args);
      return { source, ...(await chezMeta(() => appliquerImportFaq(deps.agentMeta, ctx, p.userId, lignes, { maxEcritures: ECRITURES_PAR_IMPORT }))) };
    },
  },
  {
    ...ficheOutilMcp('list_meta_agent_skills'),
    fonction: 'agent_meta',
    description:
      'Lists the skills of the Meta Business Agent (console Skills tab): natural-language instructions it applies when '
      + 'their description matches the conversation, each with its status (Meta reviews a skill before it acts: '
      + `pending_review, active, blocked). The list gives the first ${EXTRAIT_INSTRUCTIONS} characters of the instructions `
      + '(instructions_truncated); skill_id gives that one skill in full. agent_id null: the agent is not set up yet and '
      + 'has no skills.',
    annotations: lecture('List the Meta Business Agent skills', true),
    entree: {
      type: 'object',
      properties: { skill_id: ID_META('skill', 'this tool, without skill_id') },
      additionalProperties: false,
    },
    async executer(deps, tenantId, args) {
      const voulue = args.skill_id === undefined ? undefined : texteObligatoire(args, 'skill_id', 200);
      const ctx = await contexteMeta(deps, tenantId);
      const agentId = await chezMeta(() => agentIdDe(ctx.client, ctx.pn));
      if (agentId === null) return { agent_id: null, skills: [] };
      const skills = await chezMeta(() => ctx.client.listSkills(ctx.pn, agentId));
      if (voulue === undefined) return { agent_id: agentId, skills: skills.map((s) => vueSkill(s, false)) };
      const s = skills.find((x) => x.id === voulue);
      if (!s) throw new RefusOutil('compétence inconnue de cet agent (list_meta_agent_skills)', 'not_found');
      return { agent_id: agentId, skills: [vueSkill(s, true)] };
    },
  },
  {
    ...ficheOutilMcp('add_meta_agent_skill'),
    fonction: 'agent_meta',
    description:
      'Adds a skill to the Meta Business Agent, as the console Skills tab does: a title, a description that says WHEN to '
      + 'apply it, and the instructions. Meta reviews it before it acts (status pending_review). Refused while the agent '
      + 'is not set up.',
    annotations: ecriture('Add a Meta Business Agent skill', false, true),
    entree: {
      type: 'object',
      properties: { title: TITRE, description: DECLENCHEUR, instructions: INSTRUCTIONS },
      required: ['title', 'description', 'instructions'],
      additionalProperties: false,
    },
    ecran: () => ECRANS.agentMeta('competences'),
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const skill = consigne(args);
      const ctx = await contexteMeta(deps, tenantId);
      return valeurMutation(await chezMeta(() => appliquerDepuisFormulaire(deps.agentMeta, ctx, p.userId, { type: 'competence.ajouter', valeur: skill })));
    },
  },
  {
    ...ficheOutilMcp('update_meta_agent_skill'),
    fonction: 'agent_meta',
    description: 'Replaces the title, the description and the instructions of a Meta Business Agent skill (skill_id from '
      + 'list_meta_agent_skills, which gives its instructions in full): all three are required, as in the console. Meta '
      + 'reviews it again before it acts.',
    annotations: ecriture('Update a Meta Business Agent skill', true, true),
    entree: {
      type: 'object',
      properties: { skill_id: ID_META('skill', 'list_meta_agent_skills'), title: TITRE, description: DECLENCHEUR, instructions: INSTRUCTIONS },
      required: ['skill_id', 'title', 'description', 'instructions'],
      additionalProperties: false,
    },
    ecran: () => ECRANS.agentMeta('competences'),
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const id = texteObligatoire(args, 'skill_id', 200);
      const skill = consigne(args);
      const ctx = await contexteMeta(deps, tenantId);
      return valeurMutation(await chezMeta(() => appliquerDepuisFormulaire(deps.agentMeta, ctx, p.userId, { type: 'competence.modifier', id, valeur: skill })));
    },
  },
  {
    ...ficheOutilMcp('delete_meta_agent_skill'),
    fonction: 'agent_meta',
    description: 'Deletes a Meta Business Agent skill (skill_id from list_meta_agent_skills). Meta keeps no copy: the skill '
      + 'stays readable in the History tab of the console.' + EN_DIRECT,
    annotations: ecriture('Delete a Meta Business Agent skill', true, true),
    entree: { type: 'object', properties: { skill_id: ID_META('skill', 'list_meta_agent_skills') }, required: ['skill_id'], additionalProperties: false },
    ecran: () => ECRANS.agentMeta('competences'),
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const id = texteObligatoire(args, 'skill_id', 200);
      const ctx = await contexteMeta(deps, tenantId);
      return valeurMutation(await chezMeta(() => appliquerDepuisFormulaire(deps.agentMeta, ctx, p.userId, { type: 'competence.supprimer', id })));
    },
  },
  {
    ...ficheOutilMcp('test_meta_agent'),
    fonction: 'agent_meta',
    description:
      'Plays a customer message against the Meta Business Agent in Meta\'s sandbox, with no real recipient and without '
      + 'switching it on (Meta does not bill the sandbox): returns its answer, or why it handed the customer to a person '
      + '(hand_off_reason) or said nothing (no_response_reason). Pass back conversation_id to go on with the same test '
      + 'conversation. Each turn is kept for list_meta_agent_tests and the console Test tab.',
    annotations: ecriture('Test the Meta Business Agent', false, true),
    entree: {
      type: 'object',
      properties: {
        message: { type: 'string', minLength: 1, maxLength: MESSAGE_ESSAI_MAX, description: 'The customer message.' },
        conversation_id: {
          type: 'string', minLength: 1, maxLength: CONVERSATION_ESSAI_MAX,
          description: 'The conversation_id of an earlier turn, to go on with the same test conversation.',
        },
      },
      required: ['message'],
      additionalProperties: false,
    },
    ecran: () => ECRANS.agentMeta('test'),
    async executer(deps, tenantId, args, personne) {
      personneRequise(personne);
      // La borne de la route (`MESSAGE_ESSAI_MAX`), écrite en clair pour le test des bornes, qui la compare au schéma.
      const message = texteObligatoire(args, 'message', 4096);
      const conv = args.conversation_id;
      if (conv !== undefined && (typeof conv !== 'string' || conv.trim() === '' || conv.length > CONVERSATION_ESSAI_MAX)) {
        throw new RefusOutil(`paramètre « conversation_id » : celui d’un tour précédent (${CONVERSATION_ESSAI_MAX} caractères au plus)`, 'invalid_args');
      }
      const ctx = await contexteMeta(deps, tenantId);
      const rep = await chezMeta(() => essayerMba(deps.agentMeta, ctx, message, conv));
      return {
        response: typeof rep.agent_response === 'string' ? rep.agent_response : null,
        conversation_id: typeof rep.conversation_id === 'string' ? rep.conversation_id : conv ?? null,
        hand_off_reason: typeof rep.handoff_reason === 'string' ? rep.handoff_reason : null,
        no_response_reason: typeof rep.no_response_reason === 'string' ? rep.no_response_reason : null,
        quick_replies: Array.isArray(rep.quick_replies) ? rep.quick_replies : [],
      };
    },
  },
  {
    ...ficheOutilMcp('list_meta_agent_tests'),
    fonction: 'agent_meta',
    description: `Lists the last ${ESSAIS_AFFICHES} test turns of the Meta Business Agent (test_meta_agent and the console `
      + 'Test tab), most recent first.',
    annotations: lecture('List the Meta Business Agent tests'),
    entree: SANS_ARGUMENT,
    async executer(deps, tenantId) {
      const pn = await numeroMeta(deps, tenantId);
      const essais = await deps.agentMeta.essais.lister(tenantId, pn, ESSAIS_AFFICHES);
      return {
        tests: essais.map((e) => ({
          at: e.createdAt, conversation_id: e.conversationId, message: e.message, response: e.reponse,
          hand_off_reason: e.raisonPassage, no_response_reason: e.raisonSansReponse,
        })),
      };
    },
  },
];
