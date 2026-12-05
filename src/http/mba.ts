import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Guard } from '../auth/middleware';
import { AudienceNonConfirmee, FENETRES_BUDGET, MbaClient, UNITES_BUDGET, ecrireRollout, ecrireRolloutPuisDrapeau, modifierSettings } from '../mba/client';
import type {
  AgentSettings, BudgetAgent, BusinessInfo, Faq, FenetreBudget, InsightConversations, InsightEvenement, InsightOutil, Skill, UniteBudget,
} from '../mba/client';
import { ID_MESSAGE_RE, validerCreation, validerModification } from '../mba/messages-interactifs';
import { extraireDepuisCsvHorsBoucle, extraireDepuisHtmlHorsBoucle, extraireDepuisJson, normaliser, planifierImport } from '../mba/faq-import';
import type { FaqRow } from '../mba/faq-import';
import {
  CORPS_SKILL_MAX, DESCRIPTION_SKILL_MAX, EXTENSIONS_FICHIER, MAX_FICHIER, PRIX_MESSAGE_AGENT_USD, TITRE_SKILL_MAX,
  extensionCoherente, tailleFichierOk, titreSkillValide,
} from '../../web/lib/partage/agent-meta';
import { urlRecuperable } from '../lib/page-distante';
import type { PageDistante } from '../lib/page-distante';
import { espaceVerifie, nonEmpty } from './scope';
import { MetaApiError } from '../meta/errors';
import { calculerCompletion } from '../mba/completion';
import { appliquerActivation, EtatMetaIllisible, MetaARefuse, type ActivationDeps } from '../mba/activation';
import { creerAlignerAudience } from '../mba/audience';
import type { ReglageDuRepondeur } from '../repondeur/mode';
import { handoffVouluMaintenant } from '../mba/handoff';
import type { ChoixMessagePassage, HorairesEffectifs, MbaHandoffMode } from '../settings/store.pg';
import {
  appliquerMutationConnaissance,
  type MutationConnaissanceMba, type ResultatMutationConnaissance,
} from '../mba/connaissance';
import { messageDe } from '../lib/erreur';
import type { EssaisMbaStore } from '../mba/essais';
import { ESSAIS_AFFICHES } from '../agent/test-runs';

/**
 * Configuration du Meta Business Agent depuis la console : base de connaissance (informations business, FAQ,
 * fichiers, sites), compétences, réglages et bac à sable. La liste d'autorisation n'a plus de route : la plateforme
 * la tient seule (`src/mba/liste.ts`), et une entrée posée à la main serait ignorée de notre table. Groupe admin (ces routes écrivent
 * la connaissance publique de la marque).
 * 🔴 La surface MBA est indexée par numéro : `phoneNumberBelongsToTenant` est ici le vrai contrôle d'isolation,
 * sans lui un admin piloterait l'agent du numéro d'un autre client en changeant l'id dans l'URL.
 */

export interface MbaRouteDeps {
  /**
   * L'historique des réglages (les fixtures qui ne l'observent pas passent `historiqueMuet`). 🔴 Chez Meta, une
   * suppression est définitive : la ligne écrite ici est le seul exemplaire du contenu effacé.
   */
  journaliserSuppression(tenantId: string, ligne: {
    element: 'faq' | 'competence' | 'site' | 'fichier' | 'message_interactif';
    cible: string;
    libelle: string;
    avant: unknown;
    acteurId: string | null;
  }): Promise<void>;
  meta: {
    /** Client MBA du tenant (token résolu par tenant, repli global en sommeil). */
    mbaClientForTenant(tenantId: string): Promise<MbaClient>;
    /**
     * Lit le compte WhatsApp de l'espace chez Meta, pour en connaître le Business Manager propriétaire : c'est lui qui
     * porte le plafond de l'agent. Notre base n'en garde que le nom.
     */
    phoneClientForTenant(tenantId: string): Promise<{ getWabaHealth(wabaId: string): Promise<{ ownerBusinessId?: string; ownerBusinessName?: string }> }>;
  };
  repo: {
    /**
     * Numéro Meta de l'espace, résolu côté serveur. `null` = aucun numéro connecté. C'est ce qui permet la route
     * d'activation, la seule de ce module qui ne reçoit pas le numéro du navigateur.
     */
    getTenantPhoneNumberId(tenantId: string): Promise<string | null>;
    /** Le compte WhatsApp de l'espace. `null` = aucun compte relié. */
    getTenantWabaId(tenantId: string): Promise<string | null>;
    /** 🔴 Le numéro appartient-il à ce tenant ? Contrôle d'isolation, en base. */
    phoneNumberBelongsToTenant(phoneNumberId: string, tenantId: string): Promise<boolean>;
  };
  reglages: {
    /**
     * Écrit notre drapeau `tenant_settings.mba_enabled` (l'agent de Meta disponible ; RC6 : il ne répond au client qu'en
     * mode `mba`, que ce même écrivain pose ou retire selon sa règle, `PgTenantSettingsStore.setMbaEnabled`). Les deux
     * interrupteurs l'écrivent après Meta : `mba-activation` (l'Accueil) et `rollout` (l'onglet Aperçu).
     */
    setMbaEnabled(tenantId: string, enabled: boolean): Promise<void>;
    /**
     * Le répondeur de l'espace, relu APRÈS un allumage pour aligner l'audience de l'agent (`src/mba/audience.ts`), et son
     * mode de passage de main, relu quand on écrit le message de passage sans l'interrupteur (`handoffVouluMaintenant`).
     */
    get(tenantId: string): Promise<ReglageDuRepondeur & { mbaHandoffMode: MbaHandoffMode | null }>;
    /** Les heures d'ouverture effectives, pour le mode « heures ouvrées » (`handoffVouluMaintenant`). */
    horairesEffectifs(tenantId: string): Promise<HorairesEffectifs>;
    /** Le message de passage gardé en base : Meta cache le bloc d'un passage éteint (`avecMessageEnBase`). */
    lireMessagePassage(tenantId: string): Promise<ChoixMessagePassage | null>;
    poserMessagePassage(tenantId: string, choix: ChoixMessagePassage): Promise<void>;
  };
  /**
   * Attendre, en millisecondes, avant la seconde relecture de l'audience à l'allumage (`ecrireRollout`). Injectée et
   * requise : un test vérifie l'attente sans dormir.
   */
  attendre(ms: number): Promise<void>;
  /** Récupère une page pour l'import de FAQ depuis une URL. Injecté pour rester testable sans réseau. */
  fetchUrl?(url: string): Promise<PageDistante>;
  formulaires: {
    /**
     * 🔴 Ce formulaire est-il un formulaire PUBLIÉ de CET espace ? Filtré sur l'espace en base
     * (`PgFlowStore.isPublished`) : sans ce filtre, un espace ferait ouvrir par son agent le formulaire d'un autre.
     * Publié, parce que Meta refuse un message interactif actif sur un formulaire en brouillon (mesuré le 2026-10-07).
     */
    estPublie(tenantId: string, flowId: string): Promise<boolean>;
  };
  /**
   * Les essais de l'onglet « Tester » (`src/mba/essais.ts`) : écrits après chaque réponse du bac à sable, relus au retour
   * sur l'onglet. Requis : un câblage qui l'oublierait ne compile pas.
   */
  essais: Pick<EssaisMbaStore, 'ecrire' | 'lister'>;
  stats: {
    /**
     * Les messages écrits par l'agent de Meta, depuis toujours. Par espace et non par numéro : `conversations`
     * n'a pas de `phone_number_id`. Un espace à deux numéros verrait la somme.
     */
    messagesEcritsParMba(tenantId: string, depuis?: Date): Promise<number>;
  };
}

/**
 * Les 30 derniers jours, en dates `AAAA-MM-JJ` DU PACIFIQUE pour Meta (ses statistiques d'événements comptent en jours
 * du Pacifique : une date UTC serait « demain » pour Meta entre 0 h et 7 h UTC), et l'instant de début pour notre
 * comptage (30 x 24 h, à quelques heures près de la fenêtre de Meta : c'est une estimation, et elle le dit).
 */
export function trenteDerniersJours(maintenant: Date): { debut: string; fin: string; depuis: Date } {
  const fin = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(maintenant);
  const debut = new Date(Date.parse(`${fin}T12:00:00Z`) - 29 * 86_400_000).toISOString().slice(0, 10);
  return { debut, fin, depuis: new Date(maintenant.getTime() - 30 * 86_400_000) };
}

/** Le délai d'une lecture de statistiques chez Meta : la carte de Performance lab ne doit pas pendre sur Meta. */
const DELAI_INSIGHTS_MS = 8_000;

/** Le premier plafond, dans nos mots ; `autres` dit combien d'autres Meta porte (posés ailleurs que chez nous). */
export function versPlafonds(budgets: readonly BudgetAgent[], entreprise: string | null): {
  plafond: { unite: UniteBudget; fenetre: FenetreBudget; max: number } | null; autres: number; entreprise: string | null;
} {
  const b = budgets[0];
  return {
    plafond: b ? { unite: b.unit_type, fenetre: b.time_window, max: b.max_budget } : null,
    autres: Math.max(0, budgets.length - 1),
    entreprise,
  };
}

/**
 * Meta refuse le plafond à un Business Manager qui ne l'a pas (403 documenté : « The agent budget API is not enabled for
 * this business integration ») : un message en français plutôt que l'anglais de Meta en 422 (relecture du 2026-10-02).
 */
export function refusPlafond(err: unknown): string | null {
  return err instanceof MetaApiError && err.httpStatus === 403
    ? 'Meta n’ouvre pas encore le plafond de l’agent à ce Business Manager (refus 403). Le plafond se règle alors dans WhatsApp Manager.'
    : null;
}

/** Au-delà, ce n'est plus un import de FAQ : Meta prévient qu'« a few hundred » dégrade déjà les réponses. */
export const MAX_IMPORT = 500;

/** Les bornes d'un champ de la fiche d'activité, et d'un champ de son contact : la route et l'outil les appliquent. */
export const MAX_CHAMP_ACTIVITE = 5000;
export const MAX_CHAMP_CONTACT = 1000;

/** Les bornes d'un essai du bac à sable : le message joué et l'identifiant de conversation gardé en base. */
export const MESSAGE_ESSAI_MAX = 4096;
export const CONVERSATION_ESSAI_MAX = 256;

const DATA_URL_RE = /^data:([a-z0-9.+/-]+);base64,([A-Za-z0-9+/=]+)$/i;

/**
 * Les réglages lus chez Meta, avec le message de passage gardé en base quand Meta cache le bloc (passage éteint) : sans
 * lui, l'écran annonçait « aucun choix » hors horaires. Sans `enabled`, qu'on ne connaît pas : l'écran ne lit que le
 * choix et le texte. Un bloc visible reste celui de Meta, qui est ce qui s'applique.
 */
export async function avecMessageEnBase(
  settings: AgentSettings | null,
  deps: Pick<MbaRouteDeps, 'reglages'>,
  tenantId: string,
): Promise<AgentSettings | null> {
  if (settings === null || settings.handoff) return settings;
  const choix = await deps.reglages.lireMessagePassage(tenantId);
  return choix === null ? settings : { ...settings, handoff: { ...choix } };
}

/** Tenant vérifié, numéro vérifié comme étant le sien. null = déjà répondu (404). */
async function numeroVerifie(
  req: FastifyRequest,
  reply: FastifyReply,
  deps: MbaRouteDeps,
): Promise<{ tenant: string; pn: string } | null> {
  const tenant = espaceVerifie(req);
  const { phoneNumberId } = req.params as { phoneNumberId: string };
  if (!(await deps.repo.phoneNumberBelongsToTenant(phoneNumberId, tenant))) {
    await reply.code(404).send({ error: 'numéro inconnu pour ce tenant' });
    return null;
  }
  return { tenant, pn: phoneNumberId };
}

/** Contexte commun aux routes qui parlent à Meta : numéro vérifié, client prêt. null = déjà répondu. */
async function contexte(
  req: FastifyRequest,
  reply: FastifyReply,
  deps: MbaRouteDeps,
): Promise<{ tenant: string; pn: string; client: MbaClient } | null> {
  const n = await numeroVerifie(req, reply, deps);
  if (!n) return null;
  return { ...n, client: await deps.meta.mbaClientForTenant(n.tenant) };
}

/** Meta rend ces champs sans contrat vérifié : on ne garde que du texte. */
const texteOuNul = (v: unknown): string | null => (typeof v === 'string' ? v : null);

/**
 * L'adapter HTTP fournit l'identité ; le module possède l'écriture Meta et sa règle d'historique. Exporté pour les outils
 * de l'agent de Meta (lot 7 du CSM, livraison 7.1) : un outil écrit comme un formulaire de la console, au nom de la
 * personne, avec la MÊME règle (seules les suppressions se journalisent).
 */
export async function appliquerDepuisFormulaire(
  deps: Pick<MbaRouteDeps, 'journaliserSuppression'>,
  ctx: { tenant: string; pn: string; client: MbaClient },
  acteurId: string | null,
  mutation: MutationConnaissanceMba,
): Promise<ResultatMutationConnaissance> {
  return appliquerMutationConnaissance(
    {
      historique: {
        ecrire: async (tenantId, ligne) => {
          if (ligne.operation !== 'suppression' || ligne.cible === null) return;
          const element = ligne.element;
          if (element !== 'faq' && element !== 'competence' && element !== 'site' && element !== 'fichier') return;
          await deps.journaliserSuppression(tenantId, {
            element,
            cible: ligne.cible,
            libelle: ligne.libelle,
            avant: ligne.avant,
            acteurId: ligne.acteurId,
          });
        },
      },
    },
    {
      tenantId: ctx.tenant, phoneNumberId: ctx.pn, client: ctx.client,
      origine: 'formulaire', acteur: { id: acteurId, email: null },
    },
    mutation,
  );
}

export function valeurMutation(resultat: ResultatMutationConnaissance): unknown {
  if (resultat.historique !== 'indisponible') return resultat.valeur;
  const valeur = typeof resultat.valeur === 'object' && resultat.valeur !== null ? resultat.valeur : { valeur: resultat.valeur };
  return { ...valeur, avertissements: ['historique_indisponible'] };
}

/**
 * Le message interactif reste hors du module de connaissance, mais garde la même prélecture best-effort. Exporté pour
 * `delete_meta_agent_interactive_message` (lot 7 du CSM, livraison 7.2).
 */
export async function supprimerMessageInteractifAvecTrace(
  deps: MbaRouteDeps,
  tenant: string,
  acteurId: string | null,
  cible: string,
  lister: () => Promise<ReadonlyArray<{ id?: string; titre?: string }>>,
  supprimer: () => Promise<unknown>,
): Promise<{ deleted: string; avertissements?: ['historique_indisponible'] }> {
  const avant = (await lister().catch(() => [])).find((x) => x.id === cible);
  await supprimer();
  const libelle = `Message interactif : ${avant?.titre ?? cible}`;
  try {
    await deps.journaliserSuppression(tenant, {
      element: 'message_interactif', cible, libelle,
      avant: avant ?? { id: cible }, acteurId,
    });
    return { deleted: cible };
  } catch (err) {
    // Meta a déjà supprimé le message : répondre 500 inviterait à recommencer un geste irréversible déjà passé.
    // eslint-disable-next-line no-console
    console.warn(`message interactif MBA : « ${libelle} » supprimé mais NON journalisé (${tenant}) :`, messageDe(err));
    return { deleted: cible, avertissements: ['historique_indisponible'] };
  }
}

/**
 * `agent_id` de la configuration courante, lu à chaque fois. Les skills l'exigent explicitement : sans lui,
 * Meta écrit sous « les settings les plus récemment créés », donc potentiellement sous une configuration qui
 * n'est pas celle qu'on croit piloter. null = numéro pas encore onboardé côté Meta.
 */
export async function agentIdDe(client: Pick<MbaClient, 'getSettings'>, pn: string): Promise<string | null> {
  const s = await client.getSettings(pn);
  return typeof s?.agent_id === 'string' ? s.agent_id : null;
}

/** Chaîne bornée, ou undefined si absente. `null` (effacement explicite) est distingué de l'absence. */
export function champTexte(v: unknown, max: number): { error: string } | { valeur: string | undefined } {
  if (v === undefined) return { valeur: undefined };
  if (v === null) return { valeur: '' };
  if (typeof v !== 'string') return { error: 'texte attendu' };
  if (v.length > max) return { error: `texte trop long (max ${max} caractères)` };
  return { valeur: v };
}

/**
 * Extraction des Q/R d'un corps de requête : `items`, `csv` (texte collé ou fichier) ou `url`. Exportée pour les outils
 * de l'import (`preview_meta_agent_faq_import`, `import_meta_agent_faq`), qui reçoivent les mêmes trois sources.
 */
export async function extraireImportFaq(
  corps: Record<string, unknown>,
  deps: Pick<MbaRouteDeps, 'fetchUrl'>,
): Promise<{ error: string; code: number } | { lignes: FaqRow[]; source: string }> {
  if (Array.isArray(corps.items)) {
    return { lignes: extraireDepuisJson(corps.items), source: 'items' };
  }

  if (nonEmpty(corps.csv)) {
    return { lignes: await extraireDepuisCsvHorsBoucle(corps.csv), source: 'csv' };
  }

  if (nonEmpty(corps.url)) {
    if (!deps.fetchUrl) return { error: 'import depuis une URL indisponible', code: 503 };
    if (!urlRecuperable(corps.url)) return { error: 'URL invalide ou non autorisée (http(s) et hôte public attendus)', code: 400 };
    let page: PageDistante;
    try {
      page = await deps.fetchUrl(corps.url.trim());
    } catch (err) {
      return { error: `page injoignable : ${err instanceof Error ? err.message : 'erreur réseau'}`, code: 422 };
    }
    if (page.status >= 400) return { error: `la page a répondu HTTP ${page.status}`, code: 422 };
    const type = page.contentType.toLowerCase();
    if (type.includes('json')) {
      try {
        return { lignes: extraireDepuisJson(JSON.parse(page.body)), source: 'url (json)' };
      } catch {
        return { error: 'la page annonce du JSON mais il est illisible', code: 422 };
      }
    }
    if (type.includes('csv') || type.includes('plain')) return { lignes: await extraireDepuisCsvHorsBoucle(page.body), source: 'url (csv)' };
    return { lignes: await extraireDepuisHtmlHorsBoucle(page.body), source: 'url (html)' };
  }

  return { error: 'source requise : items, csv ou url', code: 400 };
}

/**
 * L'état de l'agent sur un numéro, ce que l'écran affiche à l'ouverture et que `get_meta_agent` rend : l'agent est-il
 * ouvert par Meta sur ce numéro, et dans quel état. `eligible` et `settings` sont lus séparément parce qu'ils échouent
 * séparément : un numéro éligible mais pas encore onboardé renvoie `settings: null`, ce qui n'est pas une erreur mais une
 * étape.
 */
export async function lireEtatMba(
  deps: Pick<MbaRouteDeps, 'reglages'>,
  ctx: { tenant: string; pn: string; client: Pick<MbaClient, 'isEligible' | 'getSettings'> },
): Promise<{ phoneNumberId: string; eligible: boolean; onboarded: boolean; agentId: string | null; settings: AgentSettings | null }> {
  const eligible = await ctx.client.isEligible(ctx.pn).catch(() => false);
  const settings = eligible ? await ctx.client.getSettings(ctx.pn).catch(() => null) : null;
  return {
    phoneNumberId: ctx.pn,
    eligible,
    onboarded: settings !== null,
    agentId: typeof settings?.agent_id === 'string' ? settings.agent_id : null,
    settings: await avecMessageEnBase(settings, deps, ctx.tenant),
  };
}

/**
 * « Où en est la configuration », en une lecture (sémantique de l'écran de Meta, « 4 of 5 tasks completed »), pour la
 * route et `get_meta_agent`. Six lectures en `allSettled` : une route de Meta en erreur ne prive pas des autres. Un échec
 * devient `null`, que `calculerCompletion` traduit en « pas lu », jamais en « à faire ». Sans agent créé, les compétences
 * n'existent pas : `null` aussi.
 */
export async function lireCompletionMba(client: MbaClient, pn: string): Promise<ReturnType<typeof calculerCompletion>> {
  const settings = await client.getSettings(pn).catch(() => null);
  const agentId = typeof settings?.agent_id === 'string' ? settings.agent_id : null;
  const [bi, faqs, skills, sites, fichiers] = await Promise.all([
    client.getBusinessInfo(pn).catch(() => null),
    client.listFaqs(pn).catch(() => null),
    agentId ? client.listSkills(pn, agentId).catch(() => null) : Promise.resolve(null),
    client.listWebsites(pn).catch(() => null),
    client.listFiles(pn).catch(() => null),
  ]);
  return calculerCompletion({ settings, businessInfo: bi, faqs, skills, websites: sites, files: fichiers });
}

/** Question et réponse sont toutes deux obligatoires, à la création comme à la modification (schéma Meta). */
export function lireFaq(body: unknown): { error: string } | { faq: Faq } {
  const b = (body ?? {}) as Record<string, unknown>;
  if (!nonEmpty(b.question)) return { error: 'question requise' };
  if (!nonEmpty(b.answer)) return { error: 'answer requise' };
  return { faq: { question: b.question.trim(), answer: b.answer.trim() } };
}

/** Une consigne (« skill ») : titre en minuscules, chiffres et tirets, déclencheur et corps bornés comme chez Meta. */
export function lireSkill(body: unknown): { error: string } | { skill: Skill } {
  const b = (body ?? {}) as Record<string, unknown>;
  if (!nonEmpty(b.title)) return { error: 'title requis' };
  const title = b.title.trim().toLowerCase();
  if (title.length > TITRE_SKILL_MAX) return { error: `title trop long (max ${TITRE_SKILL_MAX} caractères)` };
  if (!titreSkillValide(title)) return { error: 'title invalide (minuscules, chiffres et tirets, ex. « politique-de-retour »)' };
  if (!nonEmpty(b.description)) return { error: 'description requise (elle dit QUAND appliquer la consigne)' };
  if (b.description.length > DESCRIPTION_SKILL_MAX) return { error: `description trop longue (max ${DESCRIPTION_SKILL_MAX} caractères)` };
  if (!nonEmpty(b.skill)) return { error: 'skill requis (les instructions elles-mêmes)' };
  if (b.skill.length > CORPS_SKILL_MAX) return { error: `skill trop long (max ${CORPS_SKILL_MAX} caractères)` };
  return { skill: { title, description: b.description.trim(), skill: b.skill.trim() } };
}

/** Ce qu'un import de FAQ a fait, tel que la route et `import_meta_agent_faq` le rendent. */
export interface ImportFaqFait {
  created: number;
  updated: number;
  unchanged: number;
  remaining: number;
  ids: { created: string[]; updated: string[] };
  failed: { question: string; error: string } | null;
}

/**
 * Applique un import de FAQ (route et `import_meta_agent_faq`). Meta n'a pas de création en lot : N appels séquentiels
 * (concurrence 1, le 429 est le risque principal). Arrêt à la première erreur en rendant ce qui a été appliqué : le plan
 * étant calculé par comparaison, relancer reprend là où ça s'est arrêté. `maxEcritures` arrête aussi après ce nombre
 * d'écritures, sans échec : l'outil s'en sert pour tenir sous le délai de la passerelle ; la route n'en pose pas.
 */
export async function appliquerImportFaq(
  deps: Pick<MbaRouteDeps, 'journaliserSuppression'>,
  ctx: { tenant: string; pn: string; client: MbaClient },
  acteurId: string | null,
  lignes: FaqRow[],
  o: { maxEcritures?: number } = {},
): Promise<ImportFaqFait> {
  const max = o.maxEcritures ?? Infinity;
  const plan = planifierImport(await ctx.client.listFaqs(ctx.pn), lignes);
  const cree: string[] = [];
  const misAJour: string[] = [];
  // Compté à part des identifiants : Meta n'est pas tenu de renvoyer un `id`, et une entrée bel et bien
  // créée dont l'id manque ne doit pas être recomptée comme « restant à faire » au prochain passage.
  let creees = 0;
  let echec: { question: string; error: string } | null = null;

  for (const f of plan.aCreer) {
    if (creees >= max) break;
    try {
      const r = await appliquerDepuisFormulaire(deps, ctx, acteurId, { type: 'faq.ajouter', valeur: f });
      creees += 1;
      const id = (r.valeur as { id?: unknown } | null)?.id;
      if (typeof id === 'string') cree.push(id);
    } catch (err) {
      echec = { question: f.question, error: err instanceof Error ? err.message : 'erreur inconnue' };
      break;
    }
  }
  if (!echec) {
    for (const f of plan.aMettreAJour) {
      if (creees + misAJour.length >= max) break;
      try {
        await appliquerDepuisFormulaire(deps, ctx, acteurId, { type: 'faq.modifier', id: f.id, valeur: f });
        misAJour.push(f.id);
      } catch (err) {
        echec = { question: f.question, error: err instanceof Error ? err.message : 'erreur inconnue' };
        break;
      }
    }
  }
  return {
    created: creees,
    updated: misAJour.length,
    unchanged: plan.inchangees,
    remaining: plan.aCreer.length - creees + (plan.aMettreAJour.length - misAJour.length),
    ids: { created: cree, updated: misAJour },
    failed: echec,
  };
}

/**
 * Un tour du bac à sable (onglet « Tester » et `test_meta_agent`) : joué contre l'agent sans destinataire réel et sans
 * l'allumer. Meta écrit deux fois dans sa doc que les jetons consommés ici ne sont pas facturés : c'est le seul moyen
 * honnête de vérifier une configuration avant de l'exposer à un client.
 */
export async function essayerMba(
  deps: Pick<MbaRouteDeps, 'essais'>,
  ctx: { tenant: string; pn: string; client: Pick<MbaClient, 'test'> },
  message: string,
  conversationId: string | undefined,
): Promise<Awaited<ReturnType<MbaClient['test']>>> {
  const rep = await ctx.client.test(ctx.pn, message, conversationId);
  /**
   * L'historique s'écrit après la réponse et ne peut pas la faire échouer, comme les essais de l'agent IA
   * (`src/agent/essai.ts`) : on journalise et on rend la réponse. L'attente est voulue, l'écran relit l'historique
   * juste après. La conversation retenue est celle que Meta rend, sinon celle qu'on lui a envoyée.
   */
  try {
    await deps.essais.ecrire(ctx.tenant, ctx.pn, {
      conversationId: texteOuNul(rep.conversation_id) ?? conversationId ?? null,
      message,
      reponse: texteOuNul(rep.agent_response),
      raisonPassage: texteOuNul(rep.handoff_reason),
      raisonSansReponse: texteOuNul(rep.no_response_reason),
    });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(`mba: ESSAI NON ARCHIVÉ pour le tenant ${ctx.tenant}`, messageDe(err));
  }
  return rep;
}

/** Ce que dit la console quand Meta ne nomme pas le Business Manager propriétaire du compte WhatsApp. */
export const SANS_ENTREPRISE = 'Le plafond de l’agent se règle sur le Business Manager qui possède votre compte WhatsApp, et Meta ne nous l’a pas indiqué. Reliez d’abord un numéro WhatsApp.';

/**
 * Le Business Manager propriétaire du compte WhatsApp de l'espace : c'est LUI qui porte les plafonds de l'agent, et lui que
 * Meta facture (route `mba-budget` et outils du plafond). Relu chez Meta à chaque fois ; `null` sans compte relié ou si
 * Meta ne le dit pas.
 */
export async function entrepriseDeLEspace(
  deps: Pick<MbaRouteDeps, 'repo' | 'meta'>,
  tenant: string,
): Promise<{ id: string; nom: string | null } | null> {
  const waba = await deps.repo.getTenantWabaId(tenant);
  if (!waba) return null;
  const info = await (await deps.meta.phoneClientForTenant(tenant)).getWabaHealth(waba);
  return info.ownerBusinessId ? { id: info.ownerBusinessId, nom: info.ownerBusinessName ?? null } : null;
}

/**
 * Le tableau de l'agent (Performance lab), sur les 30 derniers jours (route `mba-insights` et `get_meta_agent_stats`) :
 * ce que Meta en dit (conversations, outils, événements) et notre compte de ses messages, avec le prix public pour une
 * ESTIMATION de coût. Chaque lecture est indépendante : une panne devient `null`, jamais zéro, et n'éteint pas les
 * autres. `null` : aucun numéro, rien à montrer.
 */
export async function lireTableauMba(deps: Pick<MbaRouteDeps, 'repo' | 'meta' | 'stats'>, tenant: string): Promise<{
  debut: string; fin: string; conversations: InsightConversations | null; outils: InsightOutil[] | null;
  evenements: InsightEvenement[] | null; messages: number | null; prixParMessageUsd: typeof PRIX_MESSAGE_AGENT_USD;
} | null> {
  const pn = await deps.repo.getTenantPhoneNumberId(tenant);
  if (!pn) return null;
  const client = await deps.meta.mbaClientForTenant(tenant);
  const { debut, fin, depuis } = trenteDerniersJours(new Date());
  const [conversations, outils, evenements, messages] = await Promise.all([
    client.insightsConversations(pn, debut, fin, AbortSignal.timeout(DELAI_INSIGHTS_MS)).catch(() => null),
    client.insightsOutils(pn, debut, fin, AbortSignal.timeout(DELAI_INSIGHTS_MS)).catch(() => null),
    client.insightsEvenements(pn, debut, fin, AbortSignal.timeout(DELAI_INSIGHTS_MS)).catch(() => null),
    deps.stats.messagesEcritsParMba(tenant, depuis).catch(() => null),
  ]);
  return { debut, fin, conversations, outils, evenements, messages, prixParMessageUsd: PRIX_MESSAGE_AGENT_USD };
}

/** Ce qu'une écriture des réglages demande, lu et contrôlé par l'appelant (la route, ou `update_meta_agent_settings`). */
export interface DemandeReglagesMba {
  neverSay?: string[];
  followupEnabled?: boolean;
  handoffEnabled?: boolean;
  handoffMessage?: string;
  handoffMessageSelection?: 'DEFAULT' | 'AGENT' | 'CUSTOM';
}

/**
 * Les réglages de l'agent (route `settings` et `update_meta_agent_settings`) : seules les clés reconnues changent, le
 * reste de l'objet est repassé tel quel par `modifierSettings` (le PUT de Meta est un remplacement complet). Le passage
 * de main : ses trois champs vont dans le même sous-objet, que `modifierSettings` fusionne avec l'existant.
 */
export async function appliquerReglagesMba(
  deps: Pick<MbaRouteDeps, 'reglages'>,
  ctx: { tenant: string; pn: string; client: MbaClient },
  d: DemandeReglagesMba,
): Promise<{ error: string } | { settings: AgentSettings | null }> {
  const patch: Record<string, unknown> = {};
  if (d.neverSay !== undefined) patch.never_say_phrases = d.neverSay;
  if (d.followupEnabled !== undefined) patch.followup = { enabled: d.followupEnabled };
  const handoff: Record<string, unknown> = {};
  if (d.handoffEnabled !== undefined) handoff.enabled = d.handoffEnabled;
  if (d.handoffMessage !== undefined) {
    // Seul, le texte changerait chez Meta et pas en base, qui le remettrait à la bascule suivante.
    if (d.handoffMessageSelection === undefined) return { error: 'handoffMessage s’envoie avec handoffMessageSelection' };
    handoff.message = d.handoffMessage;
  }
  /** Le message de passage choisi par cet appel, enregistré en base une fois accepté par Meta. */
  let choix: ChoixMessagePassage | undefined;
  if (d.handoffMessageSelection !== undefined) {
    // `CUSTOM` sans texte laisserait l'agent annoncer un transfert avec on ne sait quelle phrase. On exige le
    // texte dans le même appel plutôt que d'aller relire l'existant : la règle est prévisible.
    if (d.handoffMessageSelection === 'CUSTOM') {
      if (d.handoffMessage === undefined) return { error: 'handoffMessage requis avec handoffMessageSelection CUSTOM' };
      choix = { message_selection: 'CUSTOM', message: d.handoffMessage };
    } else {
      choix = { message_selection: d.handoffMessageSelection };
    }
    handoff.message_selection = d.handoffMessageSelection;
  }
  if (Object.keys(handoff).length > 0) {
    // 🔴 Meta refuse un `handoff` sans `enabled`, et cache celui d'un passage éteint : sans cette ligne, choisir le
    // message échouait pour tout espace qui n'en avait jamais choisi (MUTAC, 2026-11-25).
    if (handoff.enabled === undefined) handoff.enabled = await handoffVouluMaintenant(deps.reglages, ctx.tenant);
    // 🔴 Toute écriture du bloc reprend le message de passage de la base : Meta le cache dès que le passage est éteint,
    // et le balayage le perdait en le rallumant (MUTAC, 2026-11-26). Un choix neuf ne s'y enregistre qu'APRÈS que Meta
    // l'a accepté : refusé mais gardé, il ferait échouer chaque bascule du balayage, qui le reprend.
    patch.handoff = choix === undefined ? { ...(await deps.reglages.lireMessagePassage(ctx.tenant)), ...handoff } : handoff;
  }
  if (Object.keys(patch).length === 0) return { error: 'aucun réglage à modifier' };
  await modifierSettings(ctx.client, ctx.pn, patch);
  if (choix !== undefined) await deps.reglages.poserMessagePassage(ctx.tenant, choix);
  return { settings: await avecMessageEnBase(await ctx.client.getSettings(ctx.pn), deps, ctx.tenant) };
}

/** Les deux refus de l'interrupteur (route `mba-activation` et `set_meta_agent_active`) : on n'a pas pu demander, ou Meta a dit non. */
export const ETAT_META_ILLISIBLE = 'L’état de l’agent chez Meta n’a pas pu être lu. Rien n’a été changé, réessayez dans un instant.';
export const META_A_REFUSE = 'Meta a refusé de changer l’état de l’agent. Rien n’a été changé de notre côté.';

/**
 * Ce que l'allumage et l'extinction de l'agent de Meta demandent (`appliquerActivation`), construit UNE fois pour ses
 * deux appelants : l'interrupteur de l'Accueil (`PUT .../mba-activation`, plus bas) et « Qui répond au client » (RC6),
 * qui allume l'agent de Meta par ce même chemin quand on le choisit (`src/repondeur/reglage.ts`, câblé dans `src/index.ts`).
 * Une seconde construction écrirait un jour chez Meta autrement que l'Accueil.
 */
export function activationPour(deps: Pick<MbaRouteDeps, 'repo' | 'meta' | 'reglages' | 'attendre'>): ActivationDeps {
  return {
    // Par l'objet, jamais la méthode détachée : une méthode de classe y perdrait son `this`.
    numeroDuTenant: (t) => deps.repo.getTenantPhoneNumberId(t),
    eligible: async (t, pn) => (await deps.meta.mbaClientForTenant(t)).isEligible(pn),
    // `ecrireRollout` relit puis n'écrit que `rollout` et l'audience, dans l'ordre que Meta prescrit : un modèle
    // typé fermé effacerait `never_say_phrases`, `followup` et tout champ que Meta ajouterait.
    ecrireChezMeta: async (t, pn, enabled) => {
      await ecrireRollout(await deps.meta.mbaClientForTenant(t), pn, enabled, { attendre: (ms) => deps.attendre(ms) });
    },
    ecrireDrapeau: (t, enabled) => deps.reglages.setMbaEnabled(t, enabled),
    alignerAudience: alignerAudiencePour(deps),
  };
}

/** L'alignement de l'audience de l'agent sur le répondeur (`src/mba/audience.ts`), avec les dépendances des routes. */
export function alignerAudiencePour(deps: Pick<MbaRouteDeps, 'repo' | 'meta' | 'reglages'>): (tenantId: string) => Promise<void> {
  return creerAlignerAudience({
    // Par l'objet, jamais la méthode détachée : une méthode de classe y perdrait son `this`.
    reglages: { get: (t) => deps.reglages.get(t) },
    numero: (t) => deps.repo.getTenantPhoneNumberId(t),
    client: (t) => deps.meta.mbaClientForTenant(t),
  });
}

export function registerMba(app: FastifyInstance, deps: MbaRouteDeps, garde: Guard): void {
  const g = { preHandler: garde };
  const base = '/tenants/:tenantId/mba/:phoneNumberId';

  // ---------- Plafond et tableau de l'agent (routes de Meta relevées le 2026-10-02) ----------

  /** Le plafond de l'agent, pour l'onglet Activation. Les routes ne prennent pas de numéro : le serveur le résout. */
  app.get('/tenants/:tenantId/mba-budget', g, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const bm = await entrepriseDeLEspace(deps, tenant);
    if (!bm) return reply.code(409).send({ error: SANS_ENTREPRISE });
    try {
      return reply.code(200).send(versPlafonds(await (await deps.meta.mbaClientForTenant(tenant)).lireBudgets(bm.id), bm.nom));
    } catch (err) {
      const refus = refusPlafond(err);
      if (refus !== null) return reply.code(409).send({ error: refus });
      throw err;
    }
  });

  /**
   * Pose ou retire le plafond. 🔴 Le POST de Meta REMPLACE tous les plafonds du Business Manager : un plafond posé
   * ailleurs disparaît, et l'écran le dit avant (`autres`). `{ plafond: null }` retire tout, donc illimité.
   */
  app.put('/tenants/:tenantId/mba-budget', g, async (req, reply) => {
    const tenant = espaceVerifie(req);
    // Un corps JSON primitif (nombre, chaîne) ferait lever `in` : 400, jamais 500.
    if (typeof req.body !== 'object' || req.body === null || Array.isArray(req.body)) {
      return reply.code(400).send({ error: 'plafond requis (objet, ou null pour le retirer)' });
    }
    const b = req.body as Record<string, unknown>;
    if (!('plafond' in b)) return reply.code(400).send({ error: 'plafond requis (objet, ou null pour le retirer)' });
    let budgets: BudgetAgent[] = [];
    if (b.plafond !== null) {
      const p = b.plafond as Record<string, unknown> | undefined;
      if (typeof p !== 'object' || p === undefined) return reply.code(400).send({ error: 'plafond invalide' });
      if (!UNITES_BUDGET.includes(p.unite as UniteBudget)) return reply.code(400).send({ error: "unite invalide ('token' | 'ai_turn')" });
      if (!FENETRES_BUDGET.includes(p.fenetre as FenetreBudget)) {
        return reply.code(400).send({ error: "fenetre invalide ('one_day' | 'seven_days' | 'fourteen_days' | 'thirty_days')" });
      }
      if (typeof p.max !== 'number' || !Number.isSafeInteger(p.max) || p.max < 1) {
        return reply.code(400).send({ error: 'max invalide (entier, au moins 1)' });
      }
      budgets = [{ unit_type: p.unite as UniteBudget, time_window: p.fenetre as FenetreBudget, max_budget: p.max }];
    }
    const bm = await entrepriseDeLEspace(deps, tenant);
    if (!bm) return reply.code(409).send({ error: SANS_ENTREPRISE });
    const client = await deps.meta.mbaClientForTenant(tenant);
    try {
      await client.ecrireBudgets(bm.id, budgets);
      // Relu chez Meta : c'est ce que Meta applique qui s'affiche, pas ce qu'on a cru envoyer.
      return reply.code(200).send(versPlafonds(await client.lireBudgets(bm.id), bm.nom));
    } catch (err) {
      const refus = refusPlafond(err);
      if (refus !== null) return reply.code(409).send({ error: refus });
      throw err;
    }
  });

  /**
   * Le tableau de l'agent (Performance lab), sur les 30 derniers jours : ce que Meta en dit (conversations, outils,
   * événements) et notre compte de ses messages, avec le prix public pour une ESTIMATION de coût. Chaque lecture est
   * indépendante : une panne devient `null`, jamais zéro, et n'éteint pas les autres. `numero: false` = rien à montrer.
   */
  app.get('/tenants/:tenantId/mba-insights', g, async (req, reply) => {
    const tableau = await lireTableauMba(deps, espaceVerifie(req));
    if (tableau === null) return reply.code(200).send({ numero: false });
    return reply.code(200).send({ numero: true, ...tableau });
  });

  // ---------- État général ----------

  /** « Où en est la configuration » (`lireCompletionMba`, partagée avec `get_meta_agent`). */
  app.get(`${base}/completion`, g, async (req, reply) => {
    const ctx = await contexte(req, reply, deps);
    if (!ctx) return;
    return reply.code(200).send(await lireCompletionMba(ctx.client, ctx.pn));
  });

  /**
   * Combien de messages l'agent de Meta a écrits, depuis toujours. `messages: null` quand on ne sait pas, jamais
   * 0 : un zéro affirmerait que l'agent n'a parlé à personne.
   */
  app.get(`${base}/messages`, g, async (req, reply) => {
    const ctx = await contexte(req, reply, deps);
    if (!ctx) return;
    return reply.code(200).send({ messages: await deps.stats.messagesEcritsParMba(ctx.tenant) });
  });

  /** Ce que l'écran affiche à l'ouverture (`lireEtatMba`, partagée avec `get_meta_agent`). */
  app.get(`${base}/status`, g, async (req, reply) => {
    const ctx = await contexte(req, reply, deps);
    if (!ctx) return;
    return reply.code(200).send(await lireEtatMba(deps, ctx));
  });

  /**
   * Réglages : seules les clés reconnues sont modifiables, le reste de l'objet est repassé tel quel par
   * `modifierSettings` (le PUT de Meta est un remplacement complet). L'allumage n'est pas ici : action à
   * conséquence asymétrique (éteindre coupe tous les fils, rallumer ne reprend que les nouveaux), elle a sa route.
   * L'audience non plus : elle vaut toujours la liste, que la plateforme tient, et `modifierSettings` la pose à
   * chaque écriture. La demander est refusé en le disant, plutôt qu'ignoré en silence.
   */
  app.patch(`${base}/settings`, g, async (req, reply) => {
    const ctx = await contexte(req, reply, deps);
    if (!ctx) return;
    const b = (req.body ?? {}) as Record<string, unknown>;
    const demande: DemandeReglagesMba = {};

    if (b.aiAudience !== undefined) {
      return reply.code(400).send({
        error: 'aiAudience ne se règle plus : l’agent de Meta ne répond qu’aux contacts de sa liste, que la plateforme tient elle-même (elle y met les conversations qu’elle lui confie).',
      });
    }
    if (b.neverSay !== undefined) {
      if (!Array.isArray(b.neverSay) || !b.neverSay.every((p) => nonEmpty(p))) {
        return reply.code(400).send({ error: 'neverSay invalide (tableau de textes non vides)' });
      }
      demande.neverSay = (b.neverSay as string[]).map((p) => p.trim());
    }
    if (b.followupEnabled !== undefined) {
      if (typeof b.followupEnabled !== 'boolean') return reply.code(400).send({ error: 'followupEnabled invalide (booléen)' });
      demande.followupEnabled = b.followupEnabled;
    }
    if (b.handoffEnabled !== undefined) {
      if (typeof b.handoffEnabled !== 'boolean') return reply.code(400).send({ error: 'handoffEnabled invalide (booléen)' });
      demande.handoffEnabled = b.handoffEnabled;
    }
    if (b.handoffMessage !== undefined) {
      if (!nonEmpty(b.handoffMessage)) return reply.code(400).send({ error: 'handoffMessage invalide (texte non vide)' });
      demande.handoffMessage = b.handoffMessage.trim();
    }
    if (b.handoffMessageSelection !== undefined) {
      const selection = b.handoffMessageSelection;
      if (selection !== 'DEFAULT' && selection !== 'AGENT' && selection !== 'CUSTOM') {
        return reply.code(400).send({ error: "handoffMessageSelection invalide ('DEFAULT' | 'AGENT' | 'CUSTOM')" });
      }
      demande.handoffMessageSelection = selection;
    }
    const fait = await appliquerReglagesMba(deps, ctx, demande);
    if ('error' in fait) return reply.code(400).send({ error: fait.error });
    return reply.code(200).send(fait.settings);
  });

  /**
   * Allumage / extinction, route séparée. Meta documente l'asymétrie : `false` arrête l'agent sur toutes les
   * conversations, y compris en cours ; `true` ne le remet que sur les nouvelles. L'écran doit le dire avant.
   * L'allumage suit l'ordre que Meta prescrit (audience, relecture, puis `rollout`) : `ecrireRollout`.
   * 🔴 Puis notre drapeau, comme `mba-activation` : Meta d'abord, nous ensuite. Sans lui, un espace allumé depuis
   * l'Aperçu avait l'agent allumé chez Meta et le drapeau à `false`, que lit toute la mécanique de la liste : ses
   * réponses en `standby` n'étaient pas requalifiées, et personne ne les prenait.
   */
  app.put(`${base}/rollout`, g, async (req, reply) => {
    const ctx = await contexte(req, reply, deps);
    if (!ctx) return;
    const enabled = (req.body as { enabled?: unknown } | null)?.enabled;
    if (typeof enabled !== 'boolean') return reply.code(400).send({ error: 'enabled requis (booléen)' });
    try {
      await ecrireRolloutPuisDrapeau(ctx.client, ctx.pn, enabled, { attendre: (ms) => deps.attendre(ms) }, (e) => deps.reglages.setMbaEnabled(ctx.tenant, e));
      // Allumé sur la liste, puis ouvert à tout le monde s'il est le répondeur (`src/mba/audience.ts`) ; ne lève jamais.
      await alignerAudiencePour(deps)(ctx.tenant);
    } catch (err) {
      // 4xx, jamais 5xx : Cloudflare remplacerait le corps, et l'écran ne dirait plus pourquoi rien n'a changé.
      if (!(err instanceof AudienceNonConfirmee)) throw err;
      // eslint-disable-next-line no-console
      console.error(`mba rollout: ${err.message} (${ctx.tenant})`);
      return reply.code(409).send({ error: 'Meta n’a pas confirmé que l’agent ne répond qu’aux contacts de sa liste : il n’a pas été allumé. Réessayez dans un instant.' });
    }
    return reply.code(200).send(await ctx.client.getSettings(ctx.pn));
  });

  // ---------- Informations business ----------

  app.get(`${base}/business-info`, g, async (req, reply) => {
    const ctx = await contexte(req, reply, deps);
    if (!ctx) return;
    return reply.code(200).send(await ctx.client.getBusinessInfo(ctx.pn));
  });

  /**
   * PATCH et non PUT, volontairement : côté Meta la ressource est en remplacement complet. Le module de connaissance
   * relit l'existant avant d'écrire ; l'écran n'envoie donc que ce qu'il modifie sans effacer le reste.
   */
  app.patch(`${base}/business-info`, g, async (req, reply) => {
    const ctx = await contexte(req, reply, deps);
    if (!ctx) return;
    const b = (req.body ?? {}) as Record<string, unknown>;
    const champs: Array<[keyof BusinessInfo, string]> = [
      ['business_description', 'description'],
      ['payment_method', 'paymentMethod'],
      ['return_policy', 'returnPolicy'],
      ['purchase_info', 'purchaseInfo'],
      ['delivery_and_shipping', 'deliveryAndShipping'],
    ];
    const patch: BusinessInfo = {};
    for (const [cible, clef] of champs) {
      const r = champTexte(b[clef], MAX_CHAMP_ACTIVITE);
      if ('error' in r) return reply.code(400).send({ error: `${clef} : ${r.error}` });
      if (r.valeur !== undefined) (patch as Record<string, unknown>)[cible] = r.valeur;
    }

    const contact = b.contact;
    if (contact !== undefined) {
      if (typeof contact !== 'object' || contact === null || Array.isArray(contact)) {
        return reply.code(400).send({ error: 'contact invalide (objet attendu)' });
      }
      const c = contact as Record<string, unknown>;
      const sortie: Record<string, string> = {};
      for (const clef of ['email', 'hours_of_operation', 'address'] as const) {
        const r = champTexte(c[clef], MAX_CHAMP_CONTACT);
        if ('error' in r) return reply.code(400).send({ error: `contact.${clef} : ${r.error}` });
        if (r.valeur !== undefined) sortie[clef] = r.valeur;
      }
      patch.contact_info = sortie;
    }

    if (Object.keys(patch).length === 0) return reply.code(400).send({ error: 'aucun champ à modifier' });
    const resultat = await appliquerDepuisFormulaire(deps, ctx, req.auth?.userId ?? null, {
      type: 'business.modifier', patch,
    });
    return reply.code(200).send(valeurMutation(resultat));
  });

  // ---------- FAQ ----------

  app.get(`${base}/faq`, g, async (req, reply) => {
    const ctx = await contexte(req, reply, deps);
    if (!ctx) return;
    const faqs = await ctx.client.listFaqs(ctx.pn);
    // Compteur remonté explicitement : Meta dégrade en silence au-delà de quelques centaines d'entrées, il
    // faut que l'écran puisse le montrer en permanence plutôt que de le découvrir dans la qualité des réponses.
    return reply.code(200).send({ faqs, count: Array.isArray(faqs) ? faqs.length : 0 });
  });

  app.post(`${base}/faq`, g, async (req, reply) => {
    const ctx = await contexte(req, reply, deps);
    if (!ctx) return;
    const lu = lireFaq(req.body);
    if ('error' in lu) return reply.code(400).send({ error: lu.error });
    const resultat = await appliquerDepuisFormulaire(deps, ctx, req.auth?.userId ?? null, {
      type: 'faq.ajouter', valeur: lu.faq,
    });
    return reply.code(201).send(valeurMutation(resultat));
  });

  app.put(`${base}/faq/:faqId`, g, async (req, reply) => {
    const ctx = await contexte(req, reply, deps);
    if (!ctx) return;
    const lu = lireFaq(req.body);
    if ('error' in lu) return reply.code(400).send({ error: lu.error });
    const { faqId } = req.params as { faqId: string };
    const resultat = await appliquerDepuisFormulaire(deps, ctx, req.auth?.userId ?? null, {
      type: 'faq.modifier', id: faqId, valeur: lu.faq,
    });
    return reply.code(200).send(valeurMutation(resultat));
  });

  app.delete(`${base}/faq/:faqId`, g, async (req, reply) => {
    const ctx = await contexte(req, reply, deps);
    if (!ctx) return;
    const { faqId } = req.params as { faqId: string };
    const resultat = await appliquerDepuisFormulaire(deps, ctx, req.auth?.userId ?? null, {
      type: 'faq.supprimer', id: faqId,
    });
    return reply.code(200).send(valeurMutation(resultat));
  });

  /**
   * Aperçu d'un import, sans aucune écriture chez Meta. Étape obligatoire : la FAQ n'a ni suppression en lot ni
   * corbeille, on montre donc d'abord ce qui serait créé, mis à jour et laissé tel quel.
   */
  app.post(`${base}/faq/preview`, g, async (req, reply) => {
    const ctx = await contexte(req, reply, deps);
    if (!ctx) return;
    const extrait = await extraireImportFaq((req.body ?? {}) as Record<string, unknown>, deps);
    if ('error' in extrait) return reply.code(extrait.code).send({ error: extrait.error });
    const lignes = normaliser(extrait.lignes);
    if (lignes.length === 0) {
      return reply.code(422).send({ error: 'aucune paire question/réponse trouvée dans cette source', source: extrait.source });
    }
    if (lignes.length > MAX_IMPORT) {
      return reply.code(422).send({ error: `${lignes.length} questions trouvées, maximum ${MAX_IMPORT} par import`, source: extrait.source });
    }
    const plan = planifierImport(await ctx.client.listFaqs(ctx.pn), lignes);
    return reply.code(200).send({ source: extrait.source, total: lignes.length, ...plan });
  });

  /** Applique l'import (`appliquerImportFaq`, partagée avec `import_meta_agent_faq`) ; 207 quand il s'est arrêté en route. */
  app.post(`${base}/faq/import`, g, async (req, reply) => {
    const ctx = await contexte(req, reply, deps);
    if (!ctx) return;
    const extrait = await extraireImportFaq((req.body ?? {}) as Record<string, unknown>, deps);
    if ('error' in extrait) return reply.code(extrait.code).send({ error: extrait.error });
    const lignes = normaliser(extrait.lignes);
    if (lignes.length === 0) return reply.code(422).send({ error: 'aucune paire question/réponse trouvée dans cette source' });
    if (lignes.length > MAX_IMPORT) {
      return reply.code(422).send({ error: `${lignes.length} questions trouvées, maximum ${MAX_IMPORT} par import` });
    }
    const fait = await appliquerImportFaq(deps, ctx, req.auth?.userId ?? null, lignes);
    return reply.code(fait.failed ? 207 : 200).send({
      source: extrait.source,
      ...fait,
    });
  });

  // ---------- Skills (personnalité et procédures, pas du tool calling) ----------

  app.get(`${base}/skills`, g, async (req, reply) => {
    const ctx = await contexte(req, reply, deps);
    if (!ctx) return;
    const agentId = await agentIdDe(ctx.client, ctx.pn);
    if (agentId === null) return reply.code(200).send({ skills: [], agentId: null });
    return reply.code(200).send({ skills: await ctx.client.listSkills(ctx.pn, agentId), agentId });
  });

  app.post(`${base}/skills`, g, async (req, reply) => {
    const ctx = await contexte(req, reply, deps);
    if (!ctx) return;
    const lu = lireSkill(req.body);
    if ('error' in lu) return reply.code(400).send({ error: lu.error });
    const resultat = await appliquerDepuisFormulaire(deps, ctx, req.auth?.userId ?? null, {
      type: 'competence.ajouter', valeur: lu.skill,
    });
    return reply.code(201).send(valeurMutation(resultat));
  });

  app.put(`${base}/skills/:skillId`, g, async (req, reply) => {
    const ctx = await contexte(req, reply, deps);
    if (!ctx) return;
    const lu = lireSkill(req.body);
    if ('error' in lu) return reply.code(400).send({ error: lu.error });
    const { skillId } = req.params as { skillId: string };
    const resultat = await appliquerDepuisFormulaire(deps, ctx, req.auth?.userId ?? null, {
      type: 'competence.modifier', id: skillId, valeur: lu.skill,
    });
    return reply.code(200).send(valeurMutation(resultat));
  });

  app.delete(`${base}/skills/:skillId`, g, async (req, reply) => {
    const ctx = await contexte(req, reply, deps);
    if (!ctx) return;
    const { skillId } = req.params as { skillId: string };
    const resultat = await appliquerDepuisFormulaire(deps, ctx, req.auth?.userId ?? null, {
      type: 'competence.supprimer', id: skillId,
    });
    return reply.code(200).send(valeurMutation(resultat));
  });

  // ---------- Messages interactifs (agent-ui-skills) ----------

  /**
   * Les composants WhatsApp que l'agent de Meta compose lui-même (`src/mba/messages-interactifs.ts`, spec
   * `docs/superpowers/specs/2026-10-07-messages-interactifs-design.md`). La validation passe AVANT l'appel : type,
   * bornes en octets, formulaire publié de l'espace. Comme les autres onglets, seule la suppression se journalise.
   */
  app.get(`${base}/messages-interactifs`, g, async (req, reply) => {
    const ctx = await contexte(req, reply, deps);
    if (!ctx) return;
    return reply.code(200).send({ messages: await ctx.client.listMessagesInteractifs(ctx.pn) });
  });

  app.post(`${base}/messages-interactifs`, g, async (req, reply) => {
    const ctx = await contexte(req, reply, deps);
    if (!ctx) return;
    const v = validerCreation((req.body ?? {}) as Record<string, unknown>);
    if (!v.ok) return reply.code(400).send({ error: v.erreur });
    if (v.valeur.formulaireId !== null && !(await deps.formulaires.estPublie(ctx.tenant, v.valeur.formulaireId))) {
      return reply.code(400).send({ error: 'ce formulaire n’est pas un formulaire publié de cet espace' });
    }
    return reply.code(201).send(await ctx.client.creerMessageInteractif(ctx.pn, v.valeur));
  });

  app.put(`${base}/messages-interactifs/:messageId`, g, async (req, reply) => {
    const ctx = await contexte(req, reply, deps);
    if (!ctx) return;
    const { messageId } = req.params as { messageId: string };
    if (!ID_MESSAGE_RE.test(messageId)) return reply.code(400).send({ error: 'identifiant de message interactif invalide' });
    const v = validerModification((req.body ?? {}) as Record<string, unknown>);
    if (!v.ok) return reply.code(400).send({ error: v.erreur });
    return reply.code(200).send(await ctx.client.modifierMessageInteractif(ctx.pn, messageId, v.valeur));
  });

  app.delete(`${base}/messages-interactifs/:messageId`, g, async (req, reply) => {
    const ctx = await contexte(req, reply, deps);
    if (!ctx) return;
    const { messageId } = req.params as { messageId: string };
    if (!ID_MESSAGE_RE.test(messageId)) return reply.code(400).send({ error: 'identifiant de message interactif invalide' });
    const resultat = await supprimerMessageInteractifAvecTrace(
      deps, ctx.tenant, req.auth?.userId ?? null, messageId,
      () => ctx.client.listMessagesInteractifs(ctx.pn),
      () => ctx.client.supprimerMessageInteractif(ctx.pn, messageId),
    );
    return reply.code(200).send(resultat);
  });

  // ---------- Sites web ----------

  app.get(`${base}/websites`, g, async (req, reply) => {
    const ctx = await contexte(req, reply, deps);
    if (!ctx) return;
    return reply.code(200).send({ websites: await ctx.client.listWebsites(ctx.pn) });
  });

  /**
   * L'URL est validée ici : le schéma Meta est un simple `string`, et une adresse sans `https://` y part en 400
   * générique. Autant refuser en nommant le problème.
   */
  app.post(`${base}/websites`, g, async (req, reply) => {
    const ctx = await contexte(req, reply, deps);
    if (!ctx) return;
    const url = (req.body as { url?: unknown } | null)?.url;
    if (!nonEmpty(url)) {
      return reply.code(400).send({ error: 'url invalide (adresse complète attendue, ex. https://www.exemple.fr)' });
    }
    const resultat = await appliquerDepuisFormulaire(deps, ctx, req.auth?.userId ?? null, {
      type: 'site.ajouter', url,
    });
    return reply.code(201).send(valeurMutation(resultat));
  });

  app.delete(`${base}/websites/:websiteId`, g, async (req, reply) => {
    const ctx = await contexte(req, reply, deps);
    if (!ctx) return;
    const { websiteId } = req.params as { websiteId: string };
    const resultat = await appliquerDepuisFormulaire(deps, ctx, req.auth?.userId ?? null, {
      type: 'site.supprimer', id: websiteId,
    });
    return reply.code(200).send(valeurMutation(resultat));
  });

  // ---------- Fichiers de connaissance ----------

  app.get(`${base}/files`, g, async (req, reply) => {
    const ctx = await contexte(req, reply, deps);
    if (!ctx) return;
    return reply.code(200).send({ files: await ctx.client.listFiles(ctx.pn) });
  });

  /**
   * Upload d'un document (data URL base64, comme la route média). `file_name` est séparé du binaire côté Meta, et
   * rien ne garantit qu'il déduise le type : on impose une extension cohérente avec le type MIME déclaré, sinon
   * l'ingestion peut échouer en silence.
   */
  app.post(`${base}/files`, { ...g, bodyLimit: 28 * 1024 * 1024 }, async (req, reply) => {
    const ctx = await contexte(req, reply, deps);
    if (!ctx) return;
    const b = (req.body ?? {}) as Record<string, unknown>;
    if (!nonEmpty(b.fileName)) return reply.code(400).send({ error: 'fileName requis' });
    if (!nonEmpty(b.dataUrl)) return reply.code(400).send({ error: 'dataUrl requis' });
    const m = DATA_URL_RE.exec(b.dataUrl);
    if (!m) return reply.code(400).send({ error: 'dataUrl invalide (data URL base64 attendue)' });

    const mime = (m[1] ?? '').toLowerCase();
    const attendue = EXTENSIONS_FICHIER[mime];
    if (attendue === undefined) {
      return reply.code(400).send({ error: 'format non accepté par Meta (pdf, doc, docx, png, jpg, csv, xlsx)' });
    }
    const nom = b.fileName.trim();
    if (!extensionCoherente(nom, mime)) {
      return reply.code(400).send({ error: `le nom du fichier doit finir par .${attendue} pour correspondre à son contenu` });
    }

    const octets = Buffer.from(m[2] ?? '', 'base64');
    if (octets.length === 0) return reply.code(400).send({ error: 'fichier vide' });
    if (!tailleFichierOk(octets.length)) {
      return reply.code(400).send({ error: `fichier trop lourd (max ${Math.round(MAX_FICHIER / 1024 / 1024)} Mo)` });
    }
    const cree = await ctx.client.uploadFile(ctx.pn, nom, new Blob([octets], { type: mime }));
    // Un 201 de Meta veut dire « fichier reçu », pas « contenu exploitable » : aucun champ n'expose
    // l'indexation. L'écran doit le dire au lieu de laisser croire que la connaissance est en place.
    return reply.code(201).send({ ...cree, indexationInconnue: true });
  });

  app.delete(`${base}/files/:fileId`, g, async (req, reply) => {
    const ctx = await contexte(req, reply, deps);
    if (!ctx) return;
    const { fileId } = req.params as { fileId: string };
    const resultat = await appliquerDepuisFormulaire(deps, ctx, req.auth?.userId ?? null, {
      type: 'fichier.supprimer', id: fileId,
    });
    return reply.code(200).send(valeurMutation(resultat));
  });

  // ---------- Bac à sable ----------

  /** Joue un message contre l'agent sans l'allumer, puis l'archive (`essayerMba`, partagée avec `test_meta_agent`). */
  app.post(`${base}/test`, g, async (req, reply) => {
    const ctx = await contexte(req, reply, deps);
    if (!ctx) return;
    const b = (req.body ?? {}) as Record<string, unknown>;
    if (!nonEmpty(b.message)) return reply.code(400).send({ error: 'message requis' });
    if (b.message.length > MESSAGE_ESSAI_MAX) return reply.code(400).send({ error: `message trop long (max ${MESSAGE_ESSAI_MAX} caractères)` });
    const conversationId = nonEmpty(b.conversationId) ? b.conversationId : undefined;
    // Gardé tel quel quand Meta n'en rend pas : borné comme le message, jamais un texte sans fin en base.
    if (conversationId !== undefined && conversationId.length > CONVERSATION_ESSAI_MAX) return reply.code(400).send({ error: `conversationId trop long (max ${CONVERSATION_ESSAI_MAX} caractères)` });
    return reply.code(200).send(await essayerMba(deps, ctx, b.message.trim(), conversationId));
  });

  /**
   * Les derniers tours d'essai de ce numéro, du plus récent au plus ancien : 200 avec une liste vide, jamais 404 pour
   * « rien encore ». Lus chez nous seulement : aucun appel à Meta, donc pas de client.
   */
  app.get(`${base}/test/essais`, g, async (req, reply) => {
    const n = await numeroVerifie(req, reply, deps);
    if (!n) return;
    return reply.code(200).send({ essais: await deps.essais.lister(n.tenant, n.pn, ESSAIS_AFFICHES) });
  });

  /**
   * Allumer ou éteindre l'agent de Meta en un appel, décidé côté serveur. `PUT .../rollout` exige que le navigateur
   * connaisse le numéro et l'éligibilité : ici il envoie une intention et reçoit ce qui a été fait. Le corps reste
   * `{ enabled }` : y ajouter `phoneNumberId` rouvrirait l'arbitrage côté navigateur.
   */
  app.put('/tenants/:tenantId/mba-activation', g, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const b = (req.body ?? {}) as { enabled?: unknown };
    if (typeof b.enabled !== 'boolean') return reply.code(400).send({ error: 'enabled booléen requis' });
    try {
      const r = await appliquerActivation(activationPour(deps), tenant, b.enabled);
      return reply.code(200).send(r);
    } catch (err) {
      /**
       * 4xx, jamais 5xx (Cloudflare remplacerait le corps). Les deux cas se distinguent à l'écran : « on n'a pas pu
       * demander » se réessaie, « Meta a refusé » se diagnostique.
       */
      if (err instanceof EtatMetaIllisible) {
        // eslint-disable-next-line no-console
        console.error(`mba-activation: état illisible (${tenant}):`, err.message);
        return reply.code(409).send({ error: ETAT_META_ILLISIBLE });
      }
      if (err instanceof MetaARefuse) {
        // eslint-disable-next-line no-console
        console.error(`mba-activation: Meta a refusé (${tenant}):`, err.message);
        return reply.code(409).send({ error: META_A_REFUSE });
      }
      throw err;
    }
  });
}
