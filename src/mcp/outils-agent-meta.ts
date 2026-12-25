import { ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import {
  CORPS_SKILL_MAX, DESCRIPTION_SKILL_MAX, EXTENSIONS_FICHIER, MAX_FICHIER, TITRE_SKILL_MAX, TITRE_SKILL_RE, extensionCoherente,
  tailleFichierOk,
} from '../../web/lib/partage/agent-meta';
import { ID_FORMULAIRE_MESSAGE_RE } from '../../web/lib/partage/messages-interactifs';
import {
  CONSIGNE_MAX, ID_MESSAGE_RE, TITRE_MAX, TITRE_RE, TYPES_MESSAGE_INTERACTIF, validerCreation, validerModification,
  type MessageInteractif,
} from '../mba/messages-interactifs';
import type { DepsMcp, OutilMcp, ProprieteEntree } from './outils';
import { RefusOutil, entierBorne, refusDuCoeur, texteObligatoire, valeurOuRefus } from './saisie';
import { ecriture, lecture, personneRequise, plafondCouteux } from './outils-agent';
import { typeImage } from '../rcs/image';
import { PAS_POUR_360DIALOG } from './outils-prerequis';
import { ECRANS, LISTES } from './ecran';
import { MetaApiError } from '../meta/errors';
import { CompteChez360dialog } from '../meta/credentials';
import { texteDe } from '../lib/erreur';
import { RefusConnaissanceMba } from '../mba/connaissance';
import { EtatMetaIllisible, MetaARefuse, appliquerActivation } from '../mba/activation';
import { MODE_HANDOFF_PAR_DEFAUT } from '../mba/handoff';
import { MODES_PASSAGE_MBA } from '../http/settings';
import type { MbaHandoffMode } from '../settings/store.pg';
import {
  TYPES_SAISISSABLES, blocsOutilsMba, creerOutilMba, listerOutilsMba, modifierOutilMba, outilsMcpMba, proposerOutilMcpMba,
  reactiverOutilMba, retirerOutilMba,
} from '../http/mba-outils';
import { BORNES_OUTIL_MBA, type CibleVue, type OutilMbaVue, type TypeOutilMba } from '../../web/lib/partage/outils-mba';
import { modeEffectif } from '../repondeur/mode';
import { proposer } from '../mise-en-ligne/mise-en-ligne';
import { boutonDuOui } from './outils-mise-en-ligne';
import { NOM_CONNECTEUR_RELAIS, outilsSansRetour, type Geste } from '../mba/publication';
import { FENETRES_BUDGET, UNITES_BUDGET, type FenetreBudget, type UniteBudget } from '../mba/client';
import { normaliser, planifierImport, type FaqRow } from '../mba/faq-import';
import type { AgentSettings, BusinessInfo, Faq, KnowledgeFile, MbaClient, Skill, Website } from '../mba/client';
import type { CompletionMba, EtatTache, TacheMba } from '../mba/completion';
import { ESSAIS_AFFICHES } from '../agent/test-runs';
import {
  CONVERSATION_ESSAI_MAX, MAX_CHAMP_ACTIVITE, MAX_CHAMP_CONTACT, MAX_IMPORT, MESSAGE_ESSAI_MAX,
  agentIdDe, appliquerDepuisFormulaire, appliquerImportFaq, champTexte, essayerMba, extraireImportFaq, lireCompletionMba,
  lireEtatMba, lireFaq, lireSkill, supprimerMessageInteractifAvecTrace, valeurMutation,
  ETAT_META_ILLISIBLE, META_A_REFUSE, SANS_ENTREPRISE, activationPour, appliquerReglagesMba, entrepriseDeLEspace,
  lireTableauMba, refusPlafond, versPlafonds, type DemandeReglagesMba,
} from '../http/mba';

/**
 * L'AGENT DE META DEPUIS CLAUDE (lot 7 du CSM virtuel, livraisons 7.1 et 7.2, plan
 * `docs/superpowers/plans/2026-12-04-csm-lot7-agent-meta.md`) : son état, sa fiche d'activité, sa FAQ, ses consignes, le
 * bac à sable (7.1), ses messages interactifs, ses sites et ses documents (7.2), ses réglages, son interrupteur, son
 * plafond et son tableau des 30 jours (7.3), ses outils et quand il passe la main (7.4), leur envoi chez Meta, au oui d'un
 * admin (7.5), par les MÊMES gestes que ses onglets de la console (`src/http/mba.ts`, qui les exporte) et le MÊME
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

// ---------- Livraison 7.2 : les messages interactifs, les sites et les documents ----------

const vueMessage = (m: MessageInteractif, entier = true): Record<string, unknown> => ({
  message_id: m.id,
  title: m.titre,
  type: m.type,
  active: m.actif,
  instructions: entier ? m.consigne : m.consigne.slice(0, EXTRAIT_INSTRUCTIONS),
  ...(entier ? {} : { instructions_truncated: m.consigne.length > EXTRAIT_INSTRUCTIONS }),
  form_id: m.formulaireId,
  created_at: m.creeLe ? new Date(m.creeLe * 1000).toISOString() : null,
  updated_at: m.modifieLe ? new Date(m.modifieLe * 1000).toISOString() : null,
});
const vueSite = (w: Website): Record<string, unknown> => ({
  website_id: w.id ?? null, url: w.url, crawl_status: w.crawl_status ?? null, pages_crawled: w.pages_crawled ?? null,
  last_crawled_at: w.last_crawled_at ?? null,
});
const vueFichier = (f: KnowledgeFile): Record<string, unknown> => ({
  file_id: f.id, file_name: f.file_name ?? null, status: f.status ?? null, created_at: f.created_at ?? null,
});

const ID_MESSAGE: ProprieteEntree = {
  type: 'string', minLength: 1, maxLength: 200, pattern: ID_MESSAGE_RE.source,
  description: 'The interactive message id, from list_meta_agent_interactive_messages.',
};
const TITRE_MESSAGE: ProprieteEntree = {
  type: 'string', minLength: 1, maxLength: TITRE_MAX, pattern: TITRE_RE.source,
  description: `Lowercase letters, digits and hyphens, e.g. booking-buttons; ${TITRE_MAX} bytes at most.`,
};
const CONSIGNE_MESSAGE: ProprieteEntree = {
  type: 'string', minLength: 1, maxLength: CONSIGNE_MAX,
  description: 'WHEN the agent sends this component and WHAT it puts in it (the buttons, the list, the link), in natural '
    + `language; ${CONSIGNE_MAX} bytes at most, an accented letter counting two.`,
};
const URL_SITE: ProprieteEntree = {
  type: 'string', minLength: 1, maxLength: 2048, pattern: '^https?://', description: 'The full address of the site, e.g. https://www.example.com.',
};
const URL_FICHIER: ProprieteEntree = {
  type: 'string', minLength: 1, maxLength: 2048, pattern: '^https://',
  description: 'The public HTTPS address of the file, its final one (a redirection is not followed).',
};

/** Les refus de la validation commune nomment les champs de la console : l'outil les nomme comme ses paramètres. */
function enParametres(erreur: string): string {
  return erreur
    .replace(/^titre\b/, 'title')
    .replace(/^consigne\b/, 'instructions')
    .replace(/^actif\b/, 'active')
    .replace(/^un formulaire/, 'form_id : un formulaire');
}

function idMessage(args: Record<string, unknown>): string {
  const id = texteObligatoire(args, 'message_id', 200);
  if (!ID_MESSAGE_RE.test(id)) throw new RefusOutil('identifiant de message interactif invalide (list_meta_agent_interactive_messages)', 'invalid_args');
  return id;
}

/** Le type d'un document se lit sur l'extension de son nom, comme la console l'exige (`extensionCoherente`). */
function typeDuDocument(nom: string): string | null {
  const ext = (nom.split('.').pop() ?? '').toLowerCase();
  const mime = Object.keys(EXTENSIONS_FICHIER).find((m) => extensionCoherente(`x.${ext}`, m));
  return mime ?? null;
}
const FORMATS_DOCUMENT = [...new Set(Object.values(EXTENSIONS_FICHIER))].join(', ');

const commencePar = (o: Buffer, sig: readonly number[]): boolean => o.length >= sig.length && sig.every((b, i) => o[i] === b);
/**
 * Le contenu téléchargé est-il bien du type que son nom annonce ? Le nom seul ne prouve rien : un lien de partage qui
 * AFFICHE le fichier rend une page web, que Meta accepterait en PDF sans jamais pouvoir la lire. Les signatures : PDF,
 * images (`typeImage`), ZIP pour docx et xlsx, OLE2 pour doc ; un CSV ne commence pas par une balise ni ne porte d'octet nul.
 */
function contenuConforme(mime: string, o: Buffer): boolean {
  if (mime === 'application/pdf') return o.subarray(0, 5).toString('latin1') === '%PDF-';
  if (mime === 'image/png' || mime === 'image/jpeg') return typeImage(o) === mime;
  if (mime === 'application/msword') return commencePar(o, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  if (mime === 'text/csv') {
    const debut = o.subarray(0, 1024);
    return !debut.includes(0) && !/^\uFEFF?\s*</.test(debut.toString('utf8'));
  }
  return commencePar(o, [0x50, 0x4b, 0x03, 0x04]);
}

// ---------- Livraison 7.3 : les réglages, l'interrupteur, le plafond de dépense et le tableau des 30 jours ----------

const SELECTIONS_PASSAGE = ['DEFAULT', 'AGENT', 'CUSTOM'] as const;

/** Un numéro relié par 360dialog n'a pas d'agent de Meta à régler : la phrase des autres outils. Toute autre panne passe. */
async function refusSi360dialog(deps: DepsMcp, tenantId: string): Promise<void> {
  if (!(await deps.agentMeta.repo.getTenantPhoneNumberId(tenantId))) return;
  await deps.agentMeta.meta.mbaClientForTenant(tenantId).catch((err: unknown) => {
    if (err instanceof CompteChez360dialog) throw new RefusOutil(PAS_POUR_360DIALOG, 'conflict');
  });
}
const VERS_CHEZ_META = { applique: 'applied', aucun_numero: 'no_number', non_eligible: 'not_eligible' } as const;

/** Le refus d'un plafond que Meta ne permet pas sur ce Business Manager (403) : la phrase de la console, jamais une panne. */
async function auPlafond<T>(appel: () => Promise<T>): Promise<T> {
  try {
    return await appel();
  } catch (err) {
    const refus = refusPlafond(err);
    if (refus !== null) throw new RefusOutil(refus, 'conflict', { cause: 'meta_rejected' });
    throw err;
  }
}

async function entrepriseDuPlafond(deps: DepsMcp, tenantId: string): Promise<{ id: string; nom: string | null }> {
  const bm = await chezMeta(() => entrepriseDeLEspace(deps.agentMeta, tenantId));
  if (!bm) throw new RefusOutil(SANS_ENTREPRISE, 'conflict');
  return bm;
}

/**
 * 🔴 Les deux unités ne bornent pas la même chose (Meta, `BudgetAgent`) : en jetons, la dépense de tout le Business
 * Manager ; en réponses, CHAQUE conversation, ce qui n'est pas un plafond de dépense (la console le dit depuis le
 * 2026-10-02, `web/components/MbaPlafond.tsx`). La vue le porte, pour que Claude ne présente jamais l'un pour l'autre.
 */
const vuePlafond = (p: ReturnType<typeof versPlafonds>): Record<string, unknown> => ({
  cap: p.plafond === null ? null : {
    unit: p.plafond.unite, window: p.plafond.fenetre, max: p.plafond.max,
    applies_to: p.plafond.unite === 'token' ? 'business_manager' : 'each_conversation',
    spending_cap: p.plafond.unite === 'token',
  },
  other_caps: p.autres,
  business: p.entreprise,
});

/** Les refus du geste partagé des réglages nomment les champs de la route : l'outil les nomme comme ses paramètres. */
const enParametresReglages = (e: string): string =>
  e.split('handoffMessageSelection').join('hand_off_message_selection').split('handoffMessage').join('hand_off_message');

// ---------- Livraison 7.4 : ses outils (l'onglet Outils), et quand il passe la main ----------

const BO = BORNES_OUTIL_MBA;
const A_ENVOYER = ' Meta only knows it once sent: the console Tools tab lists what waits under "To send", and '
  + 'publish_meta_agent_tools prepares sending it (a save made in the console sends it too, naming what else goes).';
const OUTIL_MBA_ID: ProprieteEntree = {
  type: 'string', format: 'uuid', minLength: 1, maxLength: 100, description: 'The tool id (list_meta_agent_tools).',
};

/** Les mots d'un outil, aux bornes de l'onglet (`BORNES_OUTIL_MBA`) : le schéma les annonce, `texteDeLOutil` les applique. */
const TEXTES_OUTIL_MBA: Record<string, ProprieteEntree> = {
  name: {
    type: 'string', pattern: '^[a-z0-9_]{1,64}$', minLength: 1, maxLength: 64,
    description: 'The technical name the agent calls: lowercase letters, digits and underscores, unique among its tools.',
  },
  title: { type: 'string', minLength: 1, maxLength: BO.titre, description: 'A short title, as the console shows it.' },
  description: { type: 'string', minLength: 1, maxLength: BO.texte, description: 'When the agent should use it.' },
  do_not_use: { type: 'string', minLength: 1, maxLength: BO.texte, description: 'When the agent must not use it.' },
};

const SCENARIO_PUBLIE: ProprieteEntree = { type: 'string', format: 'uuid', description: 'The published scenario (list_scenarios).' };

const formeCible = (
  type: TypeOutilMba,
  quoi: string,
  proprietes: Record<string, ProprieteEntree>,
  requises: string[],
): Omit<ProprieteEntree, 'description'> => ({
  type: 'object',
  properties: { type: { type: 'string', enum: [type], description: quoi }, ...proprietes },
  required: ['type', ...requises],
  additionalProperties: false,
});

/** La cible d'un outil, fixée par l'administrateur et jamais par l'agent : une forme par type de l'onglet. */
const CIBLE_OUTIL_MBA: ProprieteEntree = {
  type: 'object',
  description: 'What the tool does, fixed here and never chosen by the agent: one form per type.',
  oneOf: [
    formeCible('tag', 'Sets a tag on the contact.', {
      tag: { type: 'string', minLength: 1, maxLength: BO.tag, description: 'The tag.' },
    }, ['tag']),
    formeCible('champ', 'Fills a contact field.', {
      field: { type: 'string', minLength: 1, maxLength: BO.champ, description: 'The key of a contact field of the workspace (list_fields).' },
      values: {
        type: 'array', maxItems: BO.valeurs, items: { type: 'string', minLength: 1, maxLength: BO.valeur },
        description: 'The values the agent chooses from; empty or absent: any value.',
      },
    }, ['field']),
    formeCible('bloc', 'Sends a block of a published scenario to the customer.', {
      workflow_id: SCENARIO_PUBLIE,
      block_code: { type: 'string', minLength: 1, maxLength: 128, description: 'The code of the block (list_meta_agent_tool_blocks).' },
    }, ['workflow_id', 'block_code']),
    formeCible('scenario', 'Starts a published scenario for the customer.', { workflow_id: SCENARIO_PUBLIE }, ['workflow_id']),
    formeCible('connecteur', 'Calls an API request of the workspace.', {
      request_id: { type: 'string', format: 'uuid', description: 'The API request (list_connector_calls).' },
    }, ['request_id']),
  ],
};

/**
 * 🔴 LES CIBLES QUI ENVOIENT AU CLIENT (relecture de la 7.4) : le relais relit la cible d'un outil à chaque appel, donc la
 * nouvelle cible d'un outil déjà envoyé chez Meta, ou le rallumage d'un tel outil, agirait aussitôt dans les vraies
 * conversations, sans l'envoi qui le montre. Depuis Claude, un outil bloc ou scénario n'entre en service que par l'envoi :
 * il se crée (et attend l'envoi), il ne se recible pas et ne se rallume pas. Claude ne sait pas s'il est déjà envoyé.
 */
const CIBLES_QUI_ENVOIENT: ReadonlySet<string> = new Set(['bloc', 'scenario']);
const RECIBLAGE_PAR_LA_CONSOLE = 'depuis une IA connectée, un outil qui envoie au client (bloc ou scénario) ne change pas de cible, et un '
  + 'outil ne devient pas un tel outil : déjà envoyé chez Meta, il agirait aussitôt dans les conversations. Créez un autre outil '
  + '(add_meta_agent_tool), qui attend l’envoi, ou changez la cible dans l’onglet Outils de la console';
const RALLUMAGE_PAR_LA_CONSOLE = 'depuis une IA connectée, un outil qui envoie au client (bloc ou scénario) ne se rallume pas : déjà envoyé '
  + 'chez Meta, il enverrait aussitôt. Rallumez-le dans l’onglet Outils de la console';

/** Les clés de chaque forme de la cible : une clé d'une autre forme est refusée, jamais ignorée en silence. */
const CLES_DE_LA_CIBLE: Record<TypeOutilMba, { permises: readonly string[]; requises: readonly string[] }> = {
  tag: { permises: ['tag'], requises: ['tag'] },
  champ: { permises: ['field', 'values'], requises: ['field'] },
  bloc: { permises: ['workflow_id', 'block_code'], requises: ['workflow_id', 'block_code'] },
  scenario: { permises: ['workflow_id'], requises: ['workflow_id'] },
  connecteur: { permises: ['request_id'], requises: ['request_id'] },
};

/** La cible de Claude dans les mots de la console (`CibleSaisie`) : le schéma de l'onglet la valide ensuite, comme celle de l'écran. */
function cibleDeLaConsole(t: unknown): Record<string, unknown> {
  if (t === null || typeof t !== 'object' || Array.isArray(t)) {
    throw new RefusOutil('paramètre « target » : un objet { type, … }', 'invalid_args');
  }
  const c = t as Record<string, unknown>;
  if (!(TYPES_SAISISSABLES as readonly unknown[]).includes(c.type)) {
    throw new RefusOutil(`target.type : ${TYPES_SAISISSABLES.join(', ')}`, 'invalid_args');
  }
  const type = c.type as TypeOutilMba;
  const enTrop = Object.keys(c).filter((k) => k !== 'type' && !CLES_DE_LA_CIBLE[type].permises.includes(k));
  if (enTrop.length > 0) throw new RefusOutil(`target.${enTrop[0]} : sans objet avec le type ${type}`, 'invalid_args');
  const manque = CLES_DE_LA_CIBLE[type].requises.find((k) => c[k] === undefined);
  if (manque !== undefined) throw new RefusOutil(`target.${manque} requis avec le type ${type}`, 'invalid_args');
  for (const k of CLES_DE_LA_CIBLE[type].permises) {
    const v = c[k];
    if (v === undefined) continue;
    if (k === 'values' ? !Array.isArray(v) || !v.every((x) => typeof x === 'string') : typeof v !== 'string') {
      throw new RefusOutil(`target.${k} : ${k === 'values' ? 'une liste de textes' : 'un texte'}`, 'invalid_args');
    }
  }
  switch (type) {
    case 'tag': return { type, tag: c.tag };
    case 'champ': return { type, champ: c.field, ...(c.values === undefined ? {} : { valeurs: c.values }) };
    case 'bloc': return { type, workflowId: c.workflow_id, code: c.block_code };
    case 'scenario': return { type, workflowId: c.workflow_id };
    case 'connecteur': return { type, requeteId: c.request_id };
  }
}

/** Un texte de l'outil : requis, ou absent s'il est facultatif ; aux bornes de l'onglet, jamais tronqué. */
function texteDeLOutil(args: Record<string, unknown>, cle: string, maxi: number, requis: boolean): string | undefined {
  const v = args[cle];
  if (v === undefined && !requis) return undefined;
  if (typeof v !== 'string' || v.trim() === '') throw new RefusOutil(`paramètre « ${cle} » requis (texte non vide)`, 'invalid_args');
  if (v.trim().length > maxi) throw new RefusOutil(`paramètre « ${cle} » trop long (${maxi} caractères au plus)`, 'invalid_args');
  return v.trim();
}

function vueCibleOutil(c: CibleVue): Record<string, unknown> {
  switch (c.type) {
    case 'tag': return { type: 'tag', tag: c.tag };
    case 'champ': return { type: 'champ', field: c.champ, values: c.valeurs };
    case 'bloc': return { type: 'bloc', workflow_id: c.workflowId, block_code: c.code, scenario: c.scenario, block: c.bloc };
    case 'scenario': return { type: 'scenario', workflow_id: c.workflowId, scenario: c.scenario };
    case 'connecteur': return { type: 'connecteur', request_id: c.requeteId, label: c.libelle };
    case 'mcp': return { type: 'mcp', server_id: c.sourceId, server: c.serveur };
    case 'inconnu': return { type: 'inconnu' };
  }
}

const vueOutilMbaPourClaude = (o: OutilMbaVue): Record<string, unknown> => ({
  tool_id: o.id, name: o.name, title: o.title, description: o.description, do_not_use: o.nePasUtiliser, active: o.actif,
  type: o.type, target: vueCibleOutil(o.cible), risk: o.risque, target_missing: o.cibleManquante,
  also_used_by: o.aussiUtilisePar, publishable: o.publiable,
});

/**
 * L'outil tel que l'onglet le montre après l'écriture ; `null` s'il n'y figure plus, ou si la relecture échoue : l'écriture
 * est faite, et la dire ratée ferait rejouer une création, qui buterait sur son propre nom (relecture de la 7.4).
 */
async function outilApres(deps: DepsMcp, tenantId: string, id: string): Promise<Record<string, unknown> | null> {
  try {
    const o = (await listerOutilsMba(deps.mbaOutils, tenantId)).outils.find((x) => x.id === id);
    return o ? vueOutilMbaPourClaude(o) : null;
  } catch {
    return null;
  }
}

// ---------- Livraison 7.5 : leur envoi chez Meta, au oui d'un admin ----------

const QUE_PREPARE_ICI = 'Nothing changes before an administrator clicks the button of go_live in the console (the person clicks it, '
  + 'never you): show the summary, then give the link. Returns the summary and go_live.';
const CHANGEMENTS: Readonly<Record<Geste['type'], string>> = {
  connecteur_creer: 'create_connector', connecteur_modifier: 'update_connector', connecteur_supprimer: 'delete_connector',
  outil_creer: 'create_tool', outil_modifier: 'update_tool', outil_supprimer: 'delete_tool',
};
const vueGestePublication = (g: Geste): Record<string, unknown> => ({
  change: CHANGEMENTS[g.type],
  name: g.nom,
  ...(g.type === 'connecteur_supprimer' && g.nom !== NOM_CONNECTEUR_RELAIS ? { not_ours: true } : {}),
});

export const OUTILS_AGENT_META: OutilMcp[] = [
  {
    ...ficheOutilMcp('get_meta_agent'),
    fonction: 'agent_meta',
    description:
      'Reads the Meta Business Agent of the workspace WhatsApp number: Meta\'s own AI agent, which answers customers on '
      + 'WhatsApp from the knowledge set in the console (Meta Business Agent page). Tells whether Meta opened it on this '
      + 'number (eligible), whether it is set up (onboarded), its settings (switched_on: Meta\'s on/off switch; audience: '
      + 'ALLOWLISTED_ONLY when it only answers the conversations the platform hands it, EVERYONE when it answers everyone '
      + 'as the workspace default responder; follow_up; never_say_phrases; hand_off), hand_off_mode (when it hands '
      + 'customers over to the team: always, never or business_hours, set_meta_agent_hand_off_mode; null when unknown), '
      + 'the setup tasks done and left (null '
      + 'while Meta has not opened it on the number), and how many messages it has written (null when unknown). Its '
      + 'knowledge: get_meta_agent_business_info, list_meta_agent_faq, list_meta_agent_skills; try it with test_meta_agent.',
    annotations: lecture('Read the Meta Business Agent', true),
    entree: SANS_ARGUMENT,
    async executer(deps, tenantId) {
      const ctx = await contexteMeta(deps, tenantId);
      const [etat, messages, modePassage] = await Promise.all([
        lireEtatMba(deps.agentMeta, ctx),
        // `null` quand on ne sait pas, jamais 0 : un zéro affirmerait que l'agent n'a parlé à personne.
        deps.agentMeta.stats.messagesEcritsParMba(tenantId).catch(() => null),
        // Le mode de l'espace, comme l'onglet Activation : sans choix, « toujours » (`MODE_HANDOFF_PAR_DEFAUT`).
        deps.agentMeta.reglages.get(tenantId).then((r) => r.mbaHandoffMode ?? MODE_HANDOFF_PAR_DEFAUT, () => null),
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
        hand_off_mode: modePassage,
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
      + 'conversation. Each turn is kept for list_meta_agent_tests and the console Test tab. Meta\'s sandbox returns the text '
      + 'of the answer only: an interactive message the agent would send does not show here.',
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

  {
    ...ficheOutilMcp('list_meta_agent_interactive_messages'),
    fonction: 'agent_meta',
    description:
      'Lists the interactive messages of the Meta Business Agent (console Interactive messages tab): WhatsApp components '
      + 'the agent composes itself in its answers (reply buttons, list, link button, form, image, location, location '
      + 'request, carousels), each with its instructions (when to send it and what to put in it), whether it is active, '
      + `and the form it opens (type flow). The list gives the first ${EXTRAIT_INSTRUCTIONS} characters of the instructions `
      + '(instructions_truncated); message_id gives that one message in full.',
    annotations: lecture('List the Meta Business Agent interactive messages', true),
    entree: {
      type: 'object',
      properties: { message_id: { ...ID_MESSAGE, description: 'Gives that one message with its instructions in full.' } },
      additionalProperties: false,
    },
    async executer(deps, tenantId, args) {
      const voulu = args.message_id === undefined ? undefined : idMessage(args);
      const ctx = await contexteMeta(deps, tenantId);
      const tous = await chezMeta(() => ctx.client.listMessagesInteractifs(ctx.pn));
      const messages = Array.isArray(tous) ? tous : [];
      if (voulu === undefined) return { interactive_messages: messages.map((m) => vueMessage(m, false)) };
      const m = messages.find((x) => x.id === voulu);
      if (!m) throw new RefusOutil('message interactif inconnu de cet agent (list_meta_agent_interactive_messages)', 'not_found');
      return { interactive_messages: [vueMessage(m)] };
    },
  },
  {
    ...ficheOutilMcp('create_meta_agent_interactive_message'),
    fonction: 'agent_meta',
    description:
      'Creates an interactive message of the Meta Business Agent, as the console does: a title, a type, and its '
      + 'instructions. A flow message opens a WhatsApp form: form_id is required for it, refused for any other type, and '
      + 'must be a PUBLISHED form of the workspace (list_whatsapp_forms). The type and the form never change afterwards.'
      + EN_DIRECT,
    annotations: ecriture('Create a Meta Business Agent interactive message', false, true),
    entree: {
      type: 'object',
      properties: {
        title: TITRE_MESSAGE,
        type: { type: 'string', enum: [...TYPES_MESSAGE_INTERACTIF], description: 'The WhatsApp component.' },
        instructions: CONSIGNE_MESSAGE,
        form_id: {
          type: 'string', minLength: 1, maxLength: 20, pattern: ID_FORMULAIRE_MESSAGE_RE.source,
          description: 'The Meta id of a published WhatsApp form of the workspace, for type flow only (list_whatsapp_forms).',
        },
      },
      required: ['title', 'type', 'instructions'],
      additionalProperties: false,
    },
    ecran: () => ECRANS.agentMeta('messages_interactifs'),
    async executer(deps, tenantId, args, personne) {
      personneRequise(personne);
      const v = validerCreation({ titre: args.title, type: args.type, consigne: args.instructions, formulaireId: args.form_id });
      if (!v.ok) throw new RefusOutil(enParametres(v.erreur), 'invalid_args');
      const ctx = await contexteMeta(deps, tenantId);
      // 🔴 Filtré sur l'espace en base, comme la route : un message ne peut ouvrir que les formulaires publiés de SON espace.
      if (v.valeur.formulaireId !== null && !(await deps.agentMeta.formulaires.estPublie(tenantId, v.valeur.formulaireId))) {
        throw new RefusOutil('form_id : ce formulaire n’est pas un formulaire publié de cet espace (list_whatsapp_forms)', 'invalid_args');
      }
      return vueMessage(await chezMeta(() => ctx.client.creerMessageInteractif(ctx.pn, v.valeur)));
    },
  },
  {
    ...ficheOutilMcp('update_meta_agent_interactive_message'),
    fonction: 'agent_meta',
    description:
      'Updates an interactive message of the Meta Business Agent (message_id from list_meta_agent_interactive_messages), '
      + 'as the console does: only the fields provided change, among its title, its instructions and whether it is active '
      + '(active false: the agent no longer sends it). Its type and its form never change: delete it and create another.'
      + EN_DIRECT,
    annotations: ecriture('Update a Meta Business Agent interactive message', true, true),
    phraseClesInconnues: (inconnues) => (inconnues.some((c) => c === 'type' || c === 'form_id')
      ? 'le type et le formulaire ne se changent pas : supprimez ce message et recréez-le'
      : undefined),
    entree: {
      type: 'object',
      properties: {
        message_id: ID_MESSAGE,
        title: TITRE_MESSAGE,
        instructions: CONSIGNE_MESSAGE,
        active: { type: 'boolean', description: 'Whether the agent may send it.' },
      },
      required: ['message_id'],
      additionalProperties: false,
    },
    ecran: () => ECRANS.agentMeta('messages_interactifs'),
    async executer(deps, tenantId, args, personne) {
      personneRequise(personne);
      const id = idMessage(args);
      const voulu: Record<string, unknown> = {};
      if (args.title !== undefined) voulu.titre = args.title;
      if (args.instructions !== undefined) voulu.consigne = args.instructions;
      if (args.active !== undefined) voulu.actif = args.active;
      if (Object.keys(voulu).length === 0) throw new RefusOutil('rien à changer : title, instructions ou active', 'invalid_args');
      const v = validerModification(voulu);
      if (!v.ok) throw new RefusOutil(enParametres(v.erreur), 'invalid_args');
      const ctx = await contexteMeta(deps, tenantId);
      return vueMessage(await chezMeta(() => ctx.client.modifierMessageInteractif(ctx.pn, id, v.valeur)));
    },
  },
  {
    ...ficheOutilMcp('delete_meta_agent_interactive_message'),
    fonction: 'agent_meta',
    description: 'Deletes an interactive message of the Meta Business Agent (message_id from '
      + 'list_meta_agent_interactive_messages). Meta keeps no copy: it stays readable in the History tab of the console.'
      + EN_DIRECT,
    annotations: ecriture('Delete a Meta Business Agent interactive message', true, true),
    entree: { type: 'object', properties: { message_id: ID_MESSAGE }, required: ['message_id'], additionalProperties: false },
    ecran: () => ECRANS.agentMeta('messages_interactifs'),
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const id = idMessage(args);
      const ctx = await contexteMeta(deps, tenantId);
      return chezMeta(() => supprimerMessageInteractifAvecTrace(
        deps.agentMeta, tenantId, p.userId, id,
        () => ctx.client.listMessagesInteractifs(ctx.pn),
        () => ctx.client.supprimerMessageInteractif(ctx.pn, id),
      ));
    },
  },
  {
    ...ficheOutilMcp('list_meta_agent_websites'),
    fonction: 'agent_meta',
    description: 'Lists the websites Meta reads for the Meta Business Agent knowledge (console Websites tab), each with '
      + 'where Meta stands in reading it (crawl_status, pages_crawled, last_crawled_at).',
    annotations: lecture('List the Meta Business Agent websites', true),
    entree: SANS_ARGUMENT,
    async executer(deps, tenantId) {
      const ctx = await contexteMeta(deps, tenantId);
      const sites = await chezMeta(() => ctx.client.listWebsites(ctx.pn));
      return { websites: (Array.isArray(sites) ? sites : []).map(vueSite) };
    },
  },
  {
    ...ficheOutilMcp('add_meta_agent_website'),
    fonction: 'agent_meta',
    description: 'Adds a website to the Meta Business Agent knowledge, as the console does, by its full address. Meta reads '
      + 'it afterwards: list_meta_agent_websites tells where it stands.',
    annotations: ecriture('Add a Meta Business Agent website', false, true),
    entree: { type: 'object', properties: { url: URL_SITE }, required: ['url'], additionalProperties: false },
    ecran: () => ECRANS.agentMeta('sites'),
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const url = texteObligatoire(args, 'url', 2048);
      const ctx = await contexteMeta(deps, tenantId);
      return valeurMutation(await chezMeta(() => appliquerDepuisFormulaire(deps.agentMeta, ctx, p.userId, { type: 'site.ajouter', url })));
    },
  },
  {
    ...ficheOutilMcp('delete_meta_agent_website'),
    fonction: 'agent_meta',
    description: 'Removes a website from the Meta Business Agent knowledge (website_id from list_meta_agent_websites). It '
      + 'stays readable in the History tab of the console.' + EN_DIRECT,
    annotations: ecriture('Remove a Meta Business Agent website', true, true),
    entree: { type: 'object', properties: { website_id: ID_META('website', 'list_meta_agent_websites') }, required: ['website_id'], additionalProperties: false },
    ecran: () => ECRANS.agentMeta('sites'),
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const id = texteObligatoire(args, 'website_id', 200);
      const ctx = await contexteMeta(deps, tenantId);
      return valeurMutation(await chezMeta(() => appliquerDepuisFormulaire(deps.agentMeta, ctx, p.userId, { type: 'site.supprimer', id })));
    },
  },
  {
    ...ficheOutilMcp('list_meta_agent_files'),
    fonction: 'agent_meta',
    description: 'Lists the documents of the Meta Business Agent knowledge (console Files tab), each with its name. Meta '
      + 'gives no reading status for a document, and its content does not read back.',
    annotations: lecture('List the Meta Business Agent files', true),
    entree: SANS_ARGUMENT,
    async executer(deps, tenantId) {
      const ctx = await contexteMeta(deps, tenantId);
      const fichiers = await chezMeta(() => ctx.client.listFiles(ctx.pn));
      return { files: (Array.isArray(fichiers) ? fichiers : []).map(vueFichier) };
    },
  },
  {
    ...ficheOutilMcp('add_meta_agent_file'),
    fonction: 'agent_meta',
    description:
      'Adds a document to the Meta Business Agent knowledge from its public HTTPS address, as the console Files tab does '
      + 'from the computer. The server downloads it (no redirection followed, an address inside a private network '
      + `refused), ${MAX_FICHIER / 1024 / 1024} MB at most. Its type is read from the extension of name, as in the console: `
      + `${FORMATS_DOCUMENT}, and its content must match (a sharing link that SHOWS the file returns a web page, refused). `
      + 'Counts toward the heavy operations of the workspace. Meta reads it afterwards: accepting the file does not say it '
      + 'has read it, indexing_unknown says so.',
    annotations: ecriture('Add a Meta Business Agent file', false, true),
    entree: {
      type: 'object',
      properties: {
        url: URL_FICHIER,
        name: { type: 'string', minLength: 1, maxLength: 120, description: `The file name with its extension (${FORMATS_DOCUMENT}), e.g. "Price list 2027.pdf".` },
      },
      required: ['url', 'name'],
      additionalProperties: false,
    },
    ecran: () => ECRANS.agentMeta('fichiers'),
    async executer(deps, tenantId, args, personne) {
      personneRequise(personne);
      const url = texteObligatoire(args, 'url', 2048);
      const nom = texteObligatoire(args, 'name', 120);
      const mime = typeDuDocument(nom);
      if (mime === null) throw new RefusOutil(`format non accepté par Meta : le nom doit finir par ${FORMATS_DOCUMENT}`, 'unsupported');
      const ctx = await contexteMeta(deps, tenantId);
      // Le plafond des opérations lourdes de l'espace, comme `add_media` sur le même chemin de téléchargement.
      await plafondCouteux(deps, tenantId);
      const rendre = deps.medias.places.prendre();
      if (rendre === null) throw new RefusOutil('trop de fichiers en cours de téléchargement, réessayez dans un instant', 'rate_limited', { reessayerDansS: 2 });
      try {
        const lu = await deps.medias.telecharger(url, MAX_FICHIER);
        if ('refus' in lu) {
          throw new RefusOutil(`fichier : ${lu.refus}`, lu.refus.startsWith('fichier trop lourd') ? 'too_large' : 'invalid_args');
        }
        if (lu.octets.length === 0) throw new RefusOutil('fichier vide', 'invalid_args');
        if (!tailleFichierOk(lu.octets.length)) throw new RefusOutil(`fichier trop lourd (${MAX_FICHIER / 1024 / 1024} Mo au plus)`, 'too_large');
        if (!contenuConforme(mime, lu.octets)) {
          throw new RefusOutil(`l’adresse ne rend pas un fichier ${EXTENSIONS_FICHIER[mime]} : sans doute une page web (un lien de partage qui affiche le fichier au lieu de le télécharger)`, 'unsupported');
        }
        const octets = lu.octets;
        const cree = await chezMeta(() => ctx.client.uploadFile(ctx.pn, nom, new Blob([new Uint8Array(octets)], { type: mime })));
        // Un dépôt accepté par Meta veut dire « fichier reçu », pas « contenu exploitable » : aucun champ ne dit l'indexation.
        // Un 201 sans corps lisible : le dépôt est fait, la console le tolère aussi.
        return { file: cree !== null && typeof cree === 'object' ? vueFichier(cree) : null, indexing_unknown: true };
      } finally {
        rendre();
      }
    },
  },
  {
    ...ficheOutilMcp('delete_meta_agent_file'),
    fonction: 'agent_meta',
    description: 'Removes a document from the Meta Business Agent knowledge (file_id from list_meta_agent_files). It stays '
      + 'named in the History tab of the console.' + EN_DIRECT,
    annotations: ecriture('Remove a Meta Business Agent file', true, true),
    entree: { type: 'object', properties: { file_id: ID_META('file', 'list_meta_agent_files') }, required: ['file_id'], additionalProperties: false },
    ecran: () => ECRANS.agentMeta('fichiers'),
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const id = texteObligatoire(args, 'file_id', 200);
      const ctx = await contexteMeta(deps, tenantId);
      return valeurMutation(await chezMeta(() => appliquerDepuisFormulaire(deps.agentMeta, ctx, p.userId, { type: 'fichier.supprimer', id })));
    },
  },
  {
    ...ficheOutilMcp('update_meta_agent_settings'),
    fonction: 'agent_meta',
    description:
      'Changes the settings of the Meta Business Agent, as the console Overview tab does: only the fields provided change. '
      + 'never_say_phrases: the COMPLETE list of phrases it must never say (an empty list clears it). follow_up: whether '
      + 'it follows up a customer who stops answering. hand_off_message_selection: who writes the message announcing a '
      + 'hand-off to the team, Meta (DEFAULT), the agent itself (AGENT) or the text of hand_off_message (CUSTOM, which '
      + 'requires it); hand_off_message goes with hand_off_message_selection. Not set here: whether it hands over at all '
      + '(set_meta_agent_hand_off_mode), and its audience, which follows the workspace default responder.'
      + EN_DIRECT,
    annotations: ecriture('Update the Meta Business Agent settings', true, true),
    phraseClesInconnues: (inconnues) => {
      if (inconnues.some((c) => c === 'audience' || c === 'ai_audience')) {
        return 'l’audience de l’agent de Meta ne se règle pas : il répond aux conversations que la plateforme lui confie, et à toutes s’il est le répondeur de l’espace (set_default_responder)';
      }
      if (inconnues.some((c) => c === 'hand_off_enabled' || c === 'hand_off')) {
        return 'le passage à l’équipe (toujours, jamais ou aux heures d’ouverture) se règle par set_meta_agent_hand_off_mode, comme dans l’onglet Activation : écrit ici chez Meta, il serait défait par le réglage de l’espace';
      }
      return undefined;
    },
    entree: {
      type: 'object',
      properties: {
        never_say_phrases: { type: 'array', items: { type: 'string', minLength: 1 }, description: 'The complete list of phrases it must never say.' },
        follow_up: { type: 'boolean', description: 'Whether it follows up a customer who stops answering.' },
        hand_off_message_selection: { type: 'string', enum: [...SELECTIONS_PASSAGE], description: 'Who writes the hand-off message.' },
        hand_off_message: { type: 'string', minLength: 1, description: 'The hand-off message, with hand_off_message_selection CUSTOM.' },
      },
      additionalProperties: false,
    },
    ecran: () => ECRANS.agentMeta('apercu'),
    async executer(deps, tenantId, args, personne) {
      personneRequise(personne);
      const demande: DemandeReglagesMba = {};
      if (args.never_say_phrases !== undefined) {
        const l = args.never_say_phrases;
        if (!Array.isArray(l) || !l.every((p) => typeof p === 'string' && p.trim() !== '')) {
          throw new RefusOutil('paramètre « never_say_phrases » : une liste de textes non vides', 'invalid_args');
        }
        demande.neverSay = (l as string[]).map((p) => p.trim());
      }
      // 🔴 Pas d'interrupteur du passage ici (`handoffEnabled`, que la route accepte encore) : il suit le mode de l'espace
      // (`mbaHandoffMode`), que la console règle et que le balayage réapplique (`src/mba/handoff.ts`). Écrit chez Meta par
      // cet outil, il serait défait aux heures d'ouverture suivantes, après que l'outil a répondu « fait ».
      if (args.follow_up !== undefined) {
        if (typeof args.follow_up !== 'boolean') throw new RefusOutil('paramètre « follow_up » : un booléen', 'invalid_args');
        demande.followupEnabled = args.follow_up;
      }
      if (args.hand_off_message !== undefined) {
        const m = args.hand_off_message;
        if (typeof m !== 'string' || m.trim() === '') throw new RefusOutil('paramètre « hand_off_message » : un texte non vide', 'invalid_args');
        demande.handoffMessage = m.trim();
      }
      if (args.hand_off_message_selection !== undefined) {
        const sel = args.hand_off_message_selection;
        if (!(SELECTIONS_PASSAGE as readonly unknown[]).includes(sel)) {
          throw new RefusOutil('paramètre « hand_off_message_selection » : DEFAULT, AGENT ou CUSTOM', 'invalid_args');
        }
        demande.handoffMessageSelection = sel as DemandeReglagesMba['handoffMessageSelection'];
      }
      if (Object.keys(demande).length === 0) throw new RefusOutil('rien à changer : au moins un réglage', 'invalid_args');
      const ctx = await contexteMeta(deps, tenantId);
      const fait = await chezMeta(() => appliquerReglagesMba(deps.agentMeta, ctx, demande));
      if ('error' in fait) throw new RefusOutil(enParametresReglages(fait.error), 'invalid_args');
      return { settings: vueReglages(fait.settings) };
    },
  },
  {
    ...ficheOutilMcp('set_meta_agent_active'),
    fonction: 'agent_meta',
    description:
      'Switches the Meta Business Agent on or off at Meta, as the switch of the console Home does, with the same effect on '
      + 'who answers customers. 🔴 Switched on while nobody answers on their own (the team answers, mode equipe, the '
      + 'default, or the default responder is gone), it would BECOME the workspace default responder and answer EVERY '
      + 'customer who writes, replies to templates included: that is PREPARED, like set_default_responder in mode "mba". '
      + 'This call then changes nothing, at Meta or here: it returns the summary and go_live, and the agent is switched on '
      + 'and answers only when an administrator clicks the button of the go_live link in the console (the person clicks it, '
      + 'never you): show the summary, then give the link; it is refused when the agent cannot be switched on (no connected '
      + 'number, or not opened by Meta). With another default responder (an AI agent, a scenario, an application), '
      + 'switching it on happens at once: it stays on standby and only takes the conversations a scenario sends it (its '
      + 'Send to MBA block). Switching it off happens at once: when it is the default responder, the conversations go back '
      + 'to the team. Meta stops it on all its conversations, ongoing ones included; switched on again, it only takes new '
      + 'ones. Say this to the person before the call. Response of a change made at once: its state, what was done at Meta '
      + '(applied; no_number or not_eligible when there is no agent to switch, and then only the workspace flag changes), '
      + 'and responder: who answers customers after the call, as set_default_responder names it (null if it could not be '
      + 'read). Response of a prepared change: recapitulatif and go_live; after the click, get_go_live with its go_live_id '
      + 'gives the result.',
    // Monde ouvert : l'écriture part chez Meta. Non idempotente : allumé quand personne ne répond, chaque appel prépare un
    // nouveau oui, qui remplace le précédent.
    annotations: ecriture('Switch the Meta Business Agent on or off', false, true),
    entree: {
      type: 'object',
      properties: { enabled: { type: 'boolean', description: 'true switches it on, false switches it off.' } },
      required: ['enabled'],
      additionalProperties: false,
    },
    ecran: () => LISTES.accueil,
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const enabled = args.enabled;
      if (typeof enabled !== 'boolean') throw new RefusOutil('paramètre « enabled » : un booléen', 'invalid_args');
      // Un numéro relié par 360dialog : la phrase des autres outils. Sans ce contrôle, l'éligibilité l'emballerait en « état
      // illisible, réessayez » (`appliquerActivation`), qu'aucun nouvel essai ne changerait.
      await refusSi360dialog(deps, tenantId);
      // 🔴 Allumé quand personne ne répond (l'équipe, ou une cible disparue), il DEVIENDRAIT le répondeur et répondrait à
      // tout le monde (la règle de `setMbaEnabled`) : un robot désigné depuis Claude, donc préparé au clic d'un
      // administrateur (lot 2 du CSM virtuel, B1, décision de Julien du 2026-12-07), par le geste de `set_default_responder`
      // en mode `mba`, qui allume chez Meta puis désigne : l'état final de l'interrupteur. Allumé en veille (un autre
      // répondeur en place) et éteint : directs, comme l'équipe choisie depuis Claude.
      if (enabled && modeEffectif(await deps.agentMeta.reglages.get(tenantId)) === 'equipe') {
        const oui = valeurOuRefus(await proposer(deps.misesEnLigne, tenantId, p, [{ type: 'configuration_repondeur', choix: { mode: 'mba' } }]));
        return {
          recapitulatif: oui.recapitulatif,
          go_live: boutonDuOui(oui),
          a_savoir: `Rien n’a changé : un administrateur clique « ${oui.libelle} » dans la console, après avoir lu ce qui change. `
            + 'Après le clic, get_go_live avec go_live_id dit ce qui a été fait.',
        };
      }
      let r: Awaited<ReturnType<typeof appliquerActivation>>;
      try {
        r = await chezMeta(() => appliquerActivation(activationPour(deps.agentMeta), tenantId, enabled));
      } catch (err) {
        if (err instanceof EtatMetaIllisible) throw new RefusOutil(ETAT_META_ILLISIBLE, 'unavailable');
        if (err instanceof MetaARefuse) throw new RefusOutil(META_A_REFUSE, 'conflict', { cause: 'meta_rejected' });
        throw err;
      }
      // 🔴 Notre drapeau change aussi le répondeur (`setMbaEnabled`) : éteint quand il l'était, l'équipe reprend (allumé
      // quand personne ne répondait, il est passé par le oui ci-dessus). Relu après le geste, comme la console relit sa
      // carte ; sous une offre qui a l'agent de Meta (la seule où l'outil s'exécute), donc les scénarios, `sousLOffre` n'y
      // change rien. Une relecture ratée ne fait pas passer pour raté un geste fait.
      const responder = await deps.agentMeta.reglages.get(tenantId).then(modeEffectif, () => null);
      return { enabled: r.enabled, at_meta: VERS_CHEZ_META[r.chezMeta], phone_number_id: r.phoneNumberId, responder };
    },
  },
  {
    ...ficheOutilMcp('get_meta_agent_budget'),
    fonction: 'agent_meta',
    description:
      'Reads the cap of the Meta Business Agent, as the console Activation tab shows it. Meta holds it on the Business '
      + 'Manager that owns the WhatsApp account, the one Meta bills (business): all its WhatsApp numbers share it, those of '
      + 'other workspaces included. unit token: a SPENDING cap, the tokens of every conversation of the Business Manager '
      + 'over the window; unit ai_turn: the most replies of the agent in EACH conversation over the window, which is NOT a '
      + 'spending cap (it does not limit the number of conversations). The window slides (one_day, seven_days, '
      + 'fourteen_days or thirty_days); at the cap, the agent finishes its reply and hands over to the team until the window '
      + 'slides. cap null: no cap. other_caps: how many caps Meta holds beyond the first one, set elsewhere (WhatsApp '
      + 'Manager).',
    annotations: lecture('Read the Meta Business Agent cap', true),
    entree: SANS_ARGUMENT,
    async executer(deps, tenantId) {
      const bm = await entrepriseDuPlafond(deps, tenantId);
      const client = await chezMeta(() => deps.agentMeta.meta.mbaClientForTenant(tenantId));
      return vuePlafond(versPlafonds(await chezMeta(() => auPlafond(() => client.lireBudgets(bm.id))), bm.nom));
    },
  },
  {
    ...ficheOutilMcp('set_meta_agent_budget'),
    fonction: 'agent_meta',
    description:
      'Sets or removes the cap of the Meta Business Agent, as the console Activation tab does: unit, window and max '
      + 'together set it; remove_cap true removes it (no cap: Meta bills every turn of the agent). unit token is a SPENDING '
      + 'cap across the Business Manager that Meta bills, shared by all its WhatsApp numbers, those of other workspaces '
      + 'included; unit ai_turn bounds the replies of the agent in EACH conversation and is NOT a spending cap (it does not '
      + 'limit the number of conversations). The window slides; at the cap, the agent finishes its reply and hands over to '
      + 'the team. Meta REPLACES all the caps of the Business Manager at once: the call is refused when it would erase caps '
      + 'set elsewhere (other_caps of get_meta_agent_budget) unless replace_other_caps is true, and when it would replace '
      + 'the spending cap in tokens by a cap in replies unless replace_spending_cap is true. Returns the cap as Meta '
      + 'applies it, read again.',
    annotations: ecriture('Set the Meta Business Agent cap', true, true),
    entree: {
      type: 'object',
      properties: {
        unit: {
          type: 'string', enum: [...UNITES_BUDGET],
          description: 'token: a spending cap across the Business Manager; ai_turn: the replies of the agent in each conversation, not a spending cap.',
        },
        window: { type: 'string', enum: [...FENETRES_BUDGET], description: 'The sliding period the cap applies to.' },
        max: { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER, description: 'The cap, in units, over the window.' },
        remove_cap: { type: 'boolean', enum: [true], description: 'Removes the cap.' },
        replace_other_caps: { type: 'boolean', description: 'Allows erasing the caps set elsewhere.' },
        replace_spending_cap: {
          type: 'boolean',
          description: 'Allows replacing the spending cap in tokens by a cap in replies, which leaves the spend without a bound.',
        },
      },
      additionalProperties: false,
    },
    ecran: () => ECRANS.agentMeta('activation'),
    async executer(deps, tenantId, args, personne) {
      personneRequise(personne);
      if (args.remove_cap !== undefined && args.remove_cap !== true) throw new RefusOutil('paramètre « remove_cap » : true, ou absent', 'invalid_args');
      const retirer = args.remove_cap === true;
      const fournis = (['unit', 'window', 'max'] as const).filter((c) => args[c] !== undefined);
      if (retirer && fournis.length > 0) throw new RefusOutil('remove_cap, ou unit, window et max : pas les deux', 'invalid_args');
      if (!retirer && fournis.length !== 3) throw new RefusOutil('unit, window et max ensemble pour poser un plafond, ou remove_cap pour le retirer', 'invalid_args');
      let voulu: Array<{ unit_type: UniteBudget; time_window: FenetreBudget; max_budget: number }> = [];
      if (!retirer) {
        if (!UNITES_BUDGET.includes(args.unit as UniteBudget)) throw new RefusOutil('paramètre « unit » : token ou ai_turn', 'invalid_args');
        if (!FENETRES_BUDGET.includes(args.window as FenetreBudget)) {
          throw new RefusOutil('paramètre « window » : one_day, seven_days, fourteen_days ou thirty_days', 'invalid_args');
        }
        if (typeof args.max !== 'number' || !Number.isSafeInteger(args.max) || args.max < 1) {
          throw new RefusOutil('paramètre « max » : un entier, au moins 1', 'invalid_args');
        }
        voulu = [{ unit_type: args.unit as UniteBudget, time_window: args.window as FenetreBudget, max_budget: args.max }];
      }
      const bm = await entrepriseDuPlafond(deps, tenantId);
      const client = await chezMeta(() => deps.agentMeta.meta.mbaClientForTenant(tenantId));
      // 🔴 Meta remplace TOUS les plafonds du Business Manager : un plafond posé ailleurs disparaîtrait sans que la personne
      // l'ait su. La console le montre avant ; l'outil exige qu'on le dise.
      const actuels = await chezMeta(() => auPlafond(() => client.lireBudgets(bm.id)));
      if (actuels.length > 1 && args.replace_other_caps !== true) {
        throw new RefusOutil(`Meta tient ${actuels.length - 1} autre(s) plafond(s) sur ce Business Manager, posé(s) ailleurs : les remplacer demande replace_other_caps`, 'conflict');
      }
      // 🔴 Un plafond en réponses ne borne que chaque conversation (`BudgetAgent`) : remplacer par lui le plafond en jetons
      // laisserait la dépense du Business Manager sans borne, alors que la personne croit l'avoir limitée (« pas plus de 500
      // réponses par mois »). Le retrait, lui, se demande en clair (`remove_cap`).
      const laisseLaDepenseSansBorne = !retirer && !voulu.some((b) => b.unit_type === 'token') && actuels.some((b) => b.unit_type === 'token');
      if (laisseLaDepenseSansBorne && args.replace_spending_cap !== true) {
        throw new RefusOutil(
          'le plafond en jetons borne la dépense de tout le Business Manager ; un plafond en réponses ne borne que chaque conversation, pas la dépense : '
          + 'le mettre à sa place laisserait la dépense sans borne, ce que replace_spending_cap autorise',
          'conflict',
        );
      }
      await chezMeta(() => auPlafond(() => client.ecrireBudgets(bm.id, voulu)));
      // Relu chez Meta : c'est ce que Meta applique qui se rend, pas ce qu'on a cru envoyer.
      return vuePlafond(versPlafonds(await chezMeta(() => auPlafond(() => client.lireBudgets(bm.id))), bm.nom));
    },
  },
  {
    ...ficheOutilMcp('get_meta_agent_stats'),
    fonction: 'agent_meta',
    description:
      'Reads the dashboard of the Meta Business Agent over the last 30 days, as the console Performance lab shows it: the '
      + 'conversations it answered and those waiting for the team, its tools and its events as Meta counts them (in '
      + 'Pacific days), the messages it wrote as we count them, and Meta\'s public price per message, for an ESTIMATE of '
      + 'the cost. A reading Meta could not give is null, never 0.',
    annotations: lecture('Read the Meta Business Agent dashboard', true),
    entree: SANS_ARGUMENT,
    async executer(deps, tenantId) {
      const t = await chezMeta(() => lireTableauMba(deps.agentMeta, tenantId));
      if (t === null) throw new RefusOutil(SANS_NUMERO, 'conflict');
      return {
        period: { from: t.debut, to: t.fin },
        conversations: t.conversations === null ? null : { answered: t.conversations.traitees, waiting_for_team: t.conversations.enAttenteEquipe },
        tools: t.outils === null ? null : t.outils.map((o) => ({
          name: o.nom, raw_name: o.brut, conversations: o.conversations, latency_ms: o.latenceMs, success_rate: o.succes, error_rate: o.erreurs,
          timeout_rate: o.timeouts,
        })),
        events: t.evenements === null ? null : t.evenements.map((e) => ({ type: e.type, received: e.recus, handled: e.traites, latency_ms: e.latenceMs })),
        messages_written: t.messages,
        price_per_message_usd: t.prixParMessageUsd,
      };
    },
  },
  {
    ...ficheOutilMcp('list_meta_agent_tools'),
    fonction: 'agent_meta',
    description:
      'Lists the tools of the Meta Business Agent, active or not, as the console Tools tab shows them: home-made tools '
      + '(tag: sets a tag on the contact; champ: fills a contact field; bloc: sends a block of a published scenario; '
      + 'scenario: starts a published scenario), connectors (an API request of the workspace) and MCP tools. For each: '
      + 'its name and texts, its target, risk (read, write, or irreversible: a bloc or scenario tool sends to the '
      + 'customer), target_missing (why the agent cannot use it), also_used_by (the AI agents that share it) and '
      + 'publishable.' + A_ENVOYER,
    annotations: lecture('List the Meta Business Agent tools', false),
    entree: SANS_ARGUMENT,
    async executer(deps, tenantId) {
      await numeroMeta(deps, tenantId);
      return { tools: (await listerOutilsMba(deps.mbaOutils, tenantId)).outils.map(vueOutilMbaPourClaude) };
    },
  },
  {
    ...ficheOutilMcp('list_meta_agent_tool_blocks'),
    fonction: 'agent_meta',
    description:
      'Lists the blocks of a published scenario of the workspace (list_scenarios) that a bloc tool of the Meta Business '
      + 'Agent can send (add_meta_agent_tool), as the console Tools tab offers them: sendable false, with the reason, for '
      + 'a block that cannot be sent alone. Only the scenarios of the Builder are offered: another or an unknown scenario '
      + 'gives an empty list.',
    annotations: lecture('List the blocks a Meta Business Agent tool can send', false),
    entree: {
      type: 'object',
      properties: { workflow_id: { type: 'string', format: 'uuid', description: 'The published scenario (list_scenarios).' } },
      required: ['workflow_id'],
      additionalProperties: false,
    },
    async executer(deps, tenantId, args) {
      const blocs = valeurOuRefus(await blocsOutilsMba(deps.mbaOutils, tenantId, args.workflow_id));
      return {
        blocks: blocs.map((b) => ({
          workflow_id: b.workflowId, scenario: b.scenario, block_code: b.code, name: b.nom, type: b.type, sendable: b.envoyable, reason: b.raison,
        })),
      };
    },
  },
  {
    ...ficheOutilMcp('list_meta_agent_mcp_tools'),
    fonction: 'agent_meta',
    description:
      'Lists the tools of the workspace MCP servers that can be given to the Meta Business Agent (add_meta_agent_mcp_tool), '
      + 'as the console Tools tab offers them: only those offered to agents in Tools > MCP connectors, with their server, '
      + 'risk and the AI agents that already use them. Their settings live in Tools > MCP connectors.',
    annotations: lecture('List the MCP tools for the Meta Business Agent', false),
    entree: SANS_ARGUMENT,
    async executer(deps, tenantId) {
      await numeroMeta(deps, tenantId);
      return {
        tools: (await outilsMcpMba(deps.mbaOutils, tenantId)).map((o) => ({
          tool_id: o.id, name: o.name, title: o.title, description: o.description, server: o.serveur, risk: o.risque, also_used_by: o.aussiUtilisePar,
        })),
      };
    },
  },
  {
    ...ficheOutilMcp('add_meta_agent_mcp_tool'),
    fonction: 'agent_meta',
    description:
      'Gives an MCP tool of the workspace (list_meta_agent_mcp_tools) to the Meta Business Agent, as the console Tools tab '
      + 'does, active at once in the workspace, in the name of the person connected. Refused, with the reason, when the tool '
      + 'is not offered to agents, already given, or when the agent already has a tool of that name.' + A_ENVOYER,
    annotations: ecriture('Give an MCP tool to the Meta Business Agent', false, false),
    entree: { type: 'object', properties: { tool_id: OUTIL_MBA_ID }, required: ['tool_id'], additionalProperties: false },
    ecran: () => ECRANS.agentMeta('outils'),
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const id = texteObligatoire(args, 'tool_id', 100);
      await numeroMeta(deps, tenantId);
      valeurOuRefus(await proposerOutilMcpMba(deps.mbaOutils, tenantId, id, p.userId));
      return { tool: await outilApres(deps, tenantId, id) };
    },
  },
  {
    ...ficheOutilMcp('add_meta_agent_tool'),
    fonction: 'agent_meta',
    description:
      'Creates a tool of the Meta Business Agent, as the console Tools tab does, active at once in the workspace, in the '
      + 'name of the person connected: name (the technical name the agent calls), title, description (when the agent '
      + 'should use it), do_not_use (when it must not), and its target, fixed here and never chosen by the agent: tag '
      + '(sets the tag on the contact), champ (fills a contact field of the workspace, list_fields, with one of values '
      + 'when given, any value otherwise), bloc (sends a block of a published scenario, list_meta_agent_tool_blocks), '
      + 'scenario (starts a published scenario) or connecteur (calls an API request of the workspace, '
      + 'list_connector_calls; its risk follows the request method). 🔴 A bloc or scenario tool sends to the customer '
      + 'each time the agent calls it, and a message sent cannot be recalled.' + A_ENVOYER,
    annotations: ecriture('Create a Meta Business Agent tool', false, false),
    entree: {
      type: 'object',
      properties: { ...TEXTES_OUTIL_MBA, target: CIBLE_OUTIL_MBA },
      required: ['name', 'title', 'description', 'do_not_use', 'target'],
      additionalProperties: false,
    },
    ecran: () => ECRANS.agentMeta('outils'),
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const corps = {
        name: texteDeLOutil(args, 'name', 64, true),
        title: texteDeLOutil(args, 'title', BO.titre, true),
        description: texteDeLOutil(args, 'description', BO.texte, true),
        nePasUtiliser: texteDeLOutil(args, 'do_not_use', BO.texte, true),
        cible: cibleDeLaConsole(args.target),
      };
      await numeroMeta(deps, tenantId);
      const fait = valeurOuRefus(await creerOutilMba(deps.mbaOutils, tenantId, corps, p.userId));
      return { tool: await outilApres(deps, tenantId, fait.id) };
    },
  },
  {
    ...ficheOutilMcp('update_meta_agent_tool'),
    fonction: 'agent_meta',
    description:
      'Changes a home-made tool or a connector of the Meta Business Agent, as the console Tools tab does: only the fields '
      + 'provided change, and target, when given, replaces the whole target (a champ target without values accepts any '
      + 'value). Refused for an MCP tool (its words live in Tools > MCP connectors), for a new target on a connector '
      + '(create another tool for another request), for a connecteur target on a home-made tool, and for any new target '
      + 'that is, or replaces, a bloc or scenario target (one that sends to the customer: create another tool, which waits '
      + 'for the sending). Another new target of a tool already sent to Meta applies at once, the relay reading it on each '
      + 'call; the words of a connector change at once for the AI agents that share it (also_used_by); its name and texts '
      + 'reach Meta once sent.' + A_ENVOYER,
    annotations: ecriture('Update a Meta Business Agent tool', true, false),
    entree: {
      type: 'object',
      properties: { tool_id: OUTIL_MBA_ID, ...TEXTES_OUTIL_MBA, target: CIBLE_OUTIL_MBA },
      required: ['tool_id'],
      additionalProperties: false,
    },
    ecran: () => ECRANS.agentMeta('outils'),
    async executer(deps, tenantId, args, personne) {
      personneRequise(personne);
      const id = texteObligatoire(args, 'tool_id', 100);
      const corps: Record<string, unknown> = {};
      const nom = texteDeLOutil(args, 'name', 64, false);
      const titre = texteDeLOutil(args, 'title', BO.titre, false);
      const description = texteDeLOutil(args, 'description', BO.texte, false);
      const nePasUtiliser = texteDeLOutil(args, 'do_not_use', BO.texte, false);
      if (nom !== undefined) corps.name = nom;
      if (titre !== undefined) corps.title = titre;
      if (description !== undefined) corps.description = description;
      if (nePasUtiliser !== undefined) corps.nePasUtiliser = nePasUtiliser;
      if (args.target !== undefined) corps.cible = cibleDeLaConsole(args.target);
      await numeroMeta(deps, tenantId);
      if (corps.cible !== undefined) {
        const actuel = (await listerOutilsMba(deps.mbaOutils, tenantId)).outils.find((o) => o.id === id);
        const nouveau = (corps.cible as { type: string }).type;
        if (actuel !== undefined && (CIBLES_QUI_ENVOIENT.has(actuel.type) || CIBLES_QUI_ENVOIENT.has(nouveau))) {
          throw new RefusOutil(RECIBLAGE_PAR_LA_CONSOLE, 'conflict');
        }
      }
      valeurOuRefus(await modifierOutilMba(deps.mbaOutils, tenantId, id, corps));
      return { tool: await outilApres(deps, tenantId, id) };
    },
  },
  {
    ...ficheOutilMcp('delete_meta_agent_tool'),
    fonction: 'agent_meta',
    description:
      'Removes a tool from the Meta Business Agent, as the console Tools tab does. Its definition goes too, unless an AI '
      + 'agent still uses it or it comes from an MCP server (definition_deleted false: it stays for them). It stops working '
      + 'for the agent at once (the relay refuses it), and Meta deletes it at the next sending, for good: Meta never gives '
      + 'back a deleted tool.',
    annotations: ecriture('Remove a Meta Business Agent tool', true, false),
    entree: { type: 'object', properties: { tool_id: OUTIL_MBA_ID }, required: ['tool_id'], additionalProperties: false },
    ecran: () => ECRANS.agentMeta('outils'),
    async executer(deps, tenantId, args, personne) {
      personneRequise(personne);
      const id = texteObligatoire(args, 'tool_id', 100);
      await numeroMeta(deps, tenantId);
      const issue = valeurOuRefus(await retirerOutilMba(deps.mbaOutils, tenantId, id));
      return { deleted: id, definition_deleted: issue === 'supprime' };
    },
  },
  {
    ...ficheOutilMcp('reactivate_meta_agent_tool'),
    fonction: 'agent_meta',
    description:
      'Switches back on a tool of the Meta Business Agent that went off when the person who gave it left the workspace, '
      + 'as the console Tools tab does, in the name of the person connected; refused for a bloc or scenario tool (it would '
      + 'send at once if already sent to Meta: switch it back on in the console Tools tab). Only switching on: a tool to '
      + 'stop is removed (delete_meta_agent_tool).',
    annotations: ecriture('Switch a Meta Business Agent tool back on', true, false),
    entree: { type: 'object', properties: { tool_id: OUTIL_MBA_ID }, required: ['tool_id'], additionalProperties: false },
    ecran: () => ECRANS.agentMeta('outils'),
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const id = texteObligatoire(args, 'tool_id', 100);
      await numeroMeta(deps, tenantId);
      const actuel = (await listerOutilsMba(deps.mbaOutils, tenantId)).outils.find((o) => o.id === id);
      if (actuel !== undefined && CIBLES_QUI_ENVOIENT.has(actuel.type)) throw new RefusOutil(RALLUMAGE_PAR_LA_CONSOLE, 'conflict');
      // Le corps de la console (`{ valeur: true }`) : la même règle que la route, seulement rallumer.
      valeurOuRefus(await reactiverOutilMba(deps.mbaOutils, tenantId, id, { valeur: true }, p.userId));
      return { tool: await outilApres(deps, tenantId, id) };
    },
  },
  {
    ...ficheOutilMcp('set_meta_agent_hand_off_mode'),
    fonction: 'agent_meta',
    description:
      'Sets when the Meta Business Agent hands customers over to the team, as the console Activation tab does: always, '
      + 'never, or business_hours (only during the opening hours of the workspace, get_business_hours: the switch then '
      + 'follows them through the day). Saved here first, then applied at Meta: at_meta applied; not_applied when Meta '
      + 'could not take it (it stays saved here: call again to apply it, or check with get_meta_agent that Meta opened its '
      + 'agent on the number); no_number without a WhatsApp number. Refused for a number linked through 360dialog. The '
      + 'message announcing the hand-off is set by update_meta_agent_settings.',
    annotations: ecriture('Set when the Meta Business Agent hands over', true, true),
    entree: {
      type: 'object',
      properties: { mode: { type: 'string', enum: [...MODES_PASSAGE_MBA], description: 'always, never, or business_hours.' } },
      required: ['mode'],
      additionalProperties: false,
    },
    ecran: () => ECRANS.agentMeta('activation'),
    async executer(deps, tenantId, args, personne) {
      personneRequise(personne);
      const mode = args.mode;
      if (!(MODES_PASSAGE_MBA as readonly unknown[]).includes(mode)) {
        throw new RefusOutil('paramètre « mode » : always, business_hours ou never', 'invalid_args');
      }
      // `reglerModeHandoff` avale le refus d'un numéro 360dialog et rendrait « réessayez », qu'aucun essai ne changerait.
      await refusSi360dialog(deps, tenantId);
      // Le geste de l'onglet Activation (`reglerMbaHandoff`) rend « appliqué » sans numéro, faute d'agent à régler :
      // l'outil dit la vraie raison.
      const pn = await deps.agentMeta.repo.getTenantPhoneNumberId(tenantId);
      const r = await deps.reglerMbaHandoff(tenantId, mode as MbaHandoffMode);
      return { mode, at_meta: pn === null ? 'no_number' : r.appliqueChezMeta ? 'applied' : 'not_applied' };
    },
  },
  {
    ...ficheOutilMcp('get_meta_agent_publication'),
    fonction: 'agent_meta',
    description:
      'What sending the Meta Business Agent tools to Meta would change, as the console Tools tab computes it before "Send '
      + 'to Meta", nothing written: each change in the order it would be made (create_connector, update_connector, '
      + 'delete_connector, create_tool, update_tool, delete_tool) with its name. A connector at Meta that Messaging Me did '
      + 'not create (not_ours: an old setup, or one added by hand at Meta) is deleted with its tools. irreversible: the '
      + 'tools written at Meta (title, name) that act without return once the agent calls them (they send to the customer, or delete at '
      + 'a third party). No change: Meta already has the tools as they are here. publish_meta_agent_tools prepares the '
      + 'sending. Refused for a number linked through 360dialog.',
    annotations: lecture('Preview sending the Meta Business Agent tools', true),
    entree: SANS_ARGUMENT,
    async executer(deps, tenantId) {
      await numeroMeta(deps, tenantId);
      await refusSi360dialog(deps, tenantId);
      const apercu = valeurOuRefus(await chezMeta(() => deps.mbaPublication.apercevoir(tenantId)));
      const outils = (await listerOutilsMba(deps.mbaOutils, tenantId)).outils;
      return {
        changes: apercu.gestes.map(vueGestePublication),
        irreversible: outilsSansRetour(apercu.gestes, outils).map((o) => ({ title: o.titre, name: o.nom })),
      };
    },
  },
  {
    ...ficheOutilMcp('publish_meta_agent_tools'),
    fonction: 'agent_meta',
    description:
      'Prepares sending the Meta Business Agent tools to Meta, as "Send to Meta" in the console Tools tab: the page of the '
      + 'click lists each change (get_meta_agent_publication), names any connector at Meta that Messaging Me did not create '
      + '(deleted with its tools, and what it held with it), the key set on the EngageMe connector (the agent calls the tools '
      + 'with it, on behalf of any contact who writes), and the tools that act without return once the agent calls them in '
      + 'real conversations. Refused when there is nothing to send. At the click, nothing goes beyond what was shown: a tool '
      + 'added or removed since, or one that became irreversible, makes the click refuse (a text edited since goes as it is '
      + 'then). ' + QUE_PREPARE_ICI,
    annotations: ecriture('Prepare sending the Meta Business Agent tools to Meta', false, false),
    entree: SANS_ARGUMENT,
    ecran: () => ECRANS.agentMeta('outils'),
    async executer(deps, tenantId, _args, personne) {
      const p = personneRequise(personne);
      await numeroMeta(deps, tenantId);
      await refusSi360dialog(deps, tenantId);
      const oui = valeurOuRefus(await chezMeta(() => proposer(deps.misesEnLigne, tenantId, p, [{ type: 'publication_mba' }])));
      return { recapitulatif: oui.recapitulatif, go_live: boutonDuOui(oui) };
    },
  },
];
