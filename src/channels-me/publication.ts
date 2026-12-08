import { normalizeText, POSSESSEUR_LIEN_CHAINE } from '../automation/match';
import type { AutomationInput } from '../automation/store.pg';
import { estDemandeArret } from '../crm/consentement';
import { lireJetonDeTest } from '../workflow/test-token';
import { lienWaMe } from '../lib/wa-me';
import type { EtatScenario } from '../workflow/store.pg';
import type { Connexion, Message } from './types';
import type { LienRow } from './link-store.pg';
import { ChannelsMeApiError } from './client';
import { motCleDepuisPhrase, nouveauJeton, textePreRempli } from './jeton';
import { journaliserDistantChannelsMe } from './journal';

const COOLDOWN_LIEN_SECONDES = 300;

export interface ConnexionsPublicationChannelsMe {
  getSecrets(tenantId: string): Promise<Connexion | null>;
}

export interface ClientPublicationChannelsMe {
  createMessage(cx: Connexion, message: { text: string; mediaUrl?: string }): Promise<Message>;
  /** Les messages de la chaîne : l'unicité d'une publication au oui les relit (`dejaParu`). */
  getMessages(cx: Connexion): Promise<Message[]>;
}

export interface LiensPublicationChannelsMe {
  create(tenantId: string, lien: {
    workflowId: string;
    startNodeId: string | null;
    token: string;
    phrase: string;
    automationId: string | null;
    maxParHeure: number | null;
  }): Promise<LienRow>;
  byId(tenantId: string, id: string): Promise<LienRow | null>;
  supprimerAutomationCompagnon(tenantId: string, automationId: string): Promise<void>;
  messagesContenantLaPhrase(tenantId: string, phrase: string): Promise<number>;
  allumerAutomation(tenantId: string, linkId: string): Promise<void>;
}

export interface PostsPublicationChannelsMe {
  create(tenantId: string, post: { cmMessageId: string; linkId: string | null }): Promise<void>;
}

export interface AutomationsPublicationChannelsMe {
  create(tenantId: string, input: AutomationInput): Promise<{ id: string }>;
}

export interface PublicationChannelsMeDeps {
  connexions: ConnexionsPublicationChannelsMe;
  client: ClientPublicationChannelsMe;
  liens: LiensPublicationChannelsMe;
  posts: PostsPublicationChannelsMe;
  automations: AutomationsPublicationChannelsMe;
  phraseEnConflit(tenantId: string, phrase: string): Promise<boolean>;
  scenarioEtat(tenantId: string, workflowId: string): Promise<EtatScenario>;
  getDisplayPhoneNumber(tenantId: string): Promise<string | null>;
}

export type ResultatCreationLien =
  | { kind: 'cree'; lien: LienRow; numero: string }
  | { kind: 'scenario_inconnu' }
  | { kind: 'numero_absent' }
  | { kind: 'phrase_inexploitable' }
  | { kind: 'phrase_arret' }
  | { kind: 'phrase_jeton_de_test' }
  | { kind: 'phrase_conflit' }
  | { kind: 'phrase_deja_vue'; occurrences: number }
  | { kind: 'phrase_conflit_course' };

export type AvertissementPublicationChannelsMe =
  | 'automation_non_allumee'
  | 'trace_manquante'
  | 'reponse_inattendue';

export type ResultatPublication =
  | {
      kind: 'publie';
      post: { cmMessageId: string | null; linkId: string | null };
      avertissements: AvertissementPublicationChannelsMe[];
    }
  | { kind: 'connexion_absente' }
  | { kind: 'lien_inconnu' }
  | { kind: 'scenario_inconnu' }
  | { kind: 'scenario_vide' }
  | { kind: 'numero_absent' }
  | { kind: 'delivrance_ambigue' }
  | { kind: 'identifiants_refuses' }
  | { kind: 'publication_refusee' };

/** Ce qu'une publication vérifie AVANT de publier, et le texte final qui partira (le bouton ajouté). */
export type ResultatPreparation =
  | { kind: 'pret'; texte: string; lien: LienRow | null }
  | { kind: 'connexion_absente' }
  | { kind: 'lien_inconnu' }
  | { kind: 'scenario_inconnu' }
  | { kind: 'scenario_vide' }
  | { kind: 'numero_absent' };

/**
 * La marge sous l'instant d'unicité : l'horloge de Channels Me peut retarder sur la nôtre, et un post paru après le clic
 * ne doit pas sembler paru avant lui.
 */
export const MARGE_UNICITE_MS = 10 * 60 * 1000;

/** Deux textes de post égaux à l'espacement près : le fournisseur peut réécrire les fins de ligne. */
const texteComparable = (t: string | null | undefined): string => (t ?? '').replace(/\s+/g, ' ').trim();

export interface PublicationChannelsMe {
  creerLien(input: {
    tenantId: string;
    workflowId: string;
    startNodeId: string | null;
    phrase: string;
    maxParHeure: number | null;
  }): Promise<ResultatCreationLien>;
  /**
   * Les gardes d'une publication (connexion, lien, scénario publié, numéro) et le texte final, SANS publier : ce que la
   * page du oui montre (lot 7 du CSM, livraison 7.11), par le MÊME calcul que `publier`.
   */
  preparer(input: { tenantId: string; text: string; linkId: string | undefined }): Promise<ResultatPreparation>;
  /**
   * 🔴 L'UNICITÉ D'UNE PUBLICATION AU OUI (lot 7 du CSM, livraison 7.11) : Channels Me n'a pas de clé d'idempotence, et une
   * exécution de la page du oui coupée après la publication se reprend. Le post au texte final `texte` est-il déjà paru
   * sur la chaîne depuis `depuis` (moins `MARGE_UNICITE_MS`) ? Trouvé, son bouton et sa trace sont réparés s'ils
   * manquaient (`avertissements` : ce que la réparation n'a pas pu faire). Lève quand la chaîne est illisible ; sans
   * connexion enregistrée, `paru: false` (le relevé dira pourquoi).
   */
  dejaParu(input: { tenantId: string; texte: string; depuis: string; linkId: string | null }): Promise<
    { paru: false } | { paru: true; avertissements: AvertissementPublicationChannelsMe[] }
  >;
  publier(input: {
    tenantId: string;
    text: string;
    mediaUrl: string | undefined;
    linkId: string | undefined;
  }): Promise<ResultatPublication>;
}

function estViolationUnique(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === '23505';
}

export function creerPublicationChannelsMe(deps: PublicationChannelsMeDeps): PublicationChannelsMe {
  /** Les gardes d'une publication et son texte final, avec la connexion qui servira à publier (jamais rendue). */
  const preparerAvecConnexion = async (input: { tenantId: string; text: string; linkId: string | undefined }) => {
    const { tenantId, text, linkId } = input;
    const connexion = await deps.connexions.getSecrets(tenantId);
    if (connexion === null) return { kind: 'connexion_absente' as const };
    if (linkId === undefined) return { kind: 'pret' as const, texte: text, lien: null, connexion };
    const lien = await deps.liens.byId(tenantId, linkId);
    if (lien === null) return { kind: 'lien_inconnu' as const };
    const etat = await deps.scenarioEtat(tenantId, lien.workflowId);
    if (etat === 'inconnu') return { kind: 'scenario_inconnu' as const };
    if (etat !== 'ok') return { kind: 'scenario_vide' as const };
    const url = lienWaMe(await deps.getDisplayPhoneNumber(tenantId), textePreRempli(lien.phrase));
    if (url === null) return { kind: 'numero_absent' as const };
    return { kind: 'pret' as const, texte: `${text}\n\n${url}`, lien, connexion };
  };

  /**
   * 🔴 L'UNICITÉ D'UNE PUBLICATION AU OUI : un message au MÊME texte final (à l'espacement près), paru depuis `depuisIso`
   * moins la marge, ou sans date de parution (dans le doute, rien ne repart) ; jamais un brouillon (nos posts partent en
   * publication immédiate). Une lecture en échec LÈVE. Trouvé, c'est une reprise : le bouton du lien est rallumé et la
   * trace écrite, comme la publication interrompue l'aurait fait (les deux sont idempotents ; la trace a son index unique).
   */
  const paruDepuis = async (
    tenantId: string, connexion: Connexion, texte: string, depuisIso: string, linkId: string | null,
  ): Promise<{ avertissements: AvertissementPublicationChannelsMe[] } | null> => {
    const depuis = Date.parse(depuisIso) - MARGE_UNICITE_MS;
    const messages = await deps.client.getMessages(connexion);
    const trouve = messages.find((m) => m.is_draft !== true && texteComparable(m.text) === texteComparable(texte)
      && (m.published_at == null || !(Date.parse(m.published_at) < depuis)));
    if (trouve === undefined) return null;
    const avertissements: AvertissementPublicationChannelsMe[] = [];
    if (linkId !== null) {
      try {
        await deps.liens.allumerAutomation(tenantId, linkId);
      } catch (err) {
        journaliserDistantChannelsMe(tenantId, 'post_allumage', err);
        avertissements.push('automation_non_allumee');
      }
    }
    try {
      await deps.posts.create(tenantId, { cmMessageId: String(trouve.id), linkId });
    } catch (err) {
      if (!estViolationUnique(err)) {
        journaliserDistantChannelsMe(tenantId, 'post_trace', err);
        avertissements.push('trace_manquante');
      }
    }
    return { avertissements };
  };

  return {
    async dejaParu({ tenantId, texte, depuis, linkId }) {
      const connexion = await deps.connexions.getSecrets(tenantId);
      if (connexion === null) return { paru: false };
      const r = await paruDepuis(tenantId, connexion, texte, depuis, linkId);
      return r === null ? { paru: false } : { paru: true, avertissements: r.avertissements };
    },

    async creerLien(input): Promise<ResultatCreationLien> {
      const { tenantId, workflowId, startNodeId, phrase, maxParHeure } = input;

      if ((await deps.scenarioEtat(tenantId, workflowId)) === 'inconnu') return { kind: 'scenario_inconnu' };

      const numero = await deps.getDisplayPhoneNumber(tenantId);
      if (numero === null) return { kind: 'numero_absent' };
      if (normalizeText(phrase) === '') return { kind: 'phrase_inexploitable' };
      if (estDemandeArret(phrase)) return { kind: 'phrase_arret' };
      // 🔴 Un mot de test de scénario ne devient jamais la phrase d'un lien de chaîne : chaque abonné rejouerait le brouillon.
      if (lireJetonDeTest(phrase) !== null) return { kind: 'phrase_jeton_de_test' };
      if (await deps.phraseEnConflit(tenantId, phrase)) return { kind: 'phrase_conflit' };

      const occurrences = await deps.liens.messagesContenantLaPhrase(tenantId, phrase);
      if (occurrences > 0) return { kind: 'phrase_deja_vue', occurrences };

      const token = nouveauJeton();
      const { id: automationId } = await deps.automations.create(tenantId, { rayon: 'general',
        name: `Chaine : ${phrase}`.slice(0, 200),
        triggerKind: 'keyword',
        triggerConfig: { keywords: [motCleDepuisPhrase(phrase)], mode: 'contains' },
        conditionGroup: null,
        workflowId,
        startNodeId,
        cooldownSeconds: COOLDOWN_LIEN_SECONDES,
        enabled: false,
        possedePar: POSSESSEUR_LIEN_CHAINE,
        maxFiresPerHour: maxParHeure,
      });

      try {
        const lien = await deps.liens.create(tenantId, {
          workflowId, startNodeId, token, phrase, automationId, maxParHeure,
        });
        return { kind: 'cree', lien, numero };
      } catch (err) {
        await deps.liens.supprimerAutomationCompagnon(tenantId, automationId).catch((errRattrapage: unknown) => {
          journaliserDistantChannelsMe(tenantId, 'link_rattrapage_automation', errRattrapage);
        });
        journaliserDistantChannelsMe(tenantId, 'link_create', err);
        if (estViolationUnique(err)) return { kind: 'phrase_conflit_course' };
        throw err;
      }
    },

    preparer: async (input) => {
      const p = await preparerAvecConnexion(input);
      return p.kind === 'pret' ? { kind: 'pret', texte: p.texte, lien: p.lien } : p;
    },

    async publier(input): Promise<ResultatPublication> {
      const { tenantId, mediaUrl } = input;
      const p = await preparerAvecConnexion(input);
      if (p.kind !== 'pret') return p;
      const { connexion, lien, texte: texteDuPost } = p;

      const avertissements: AvertissementPublicationChannelsMe[] = [];
      let publie: Message | null = null;
      try {
        publie = await deps.client.createMessage(connexion, {
          text: texteDuPost,
          ...(mediaUrl !== undefined ? { mediaUrl } : {}),
        });
      } catch (err) {
        journaliserDistantChannelsMe(tenantId, 'post_create', err);
        if (err instanceof ChannelsMeApiError && err.status === 0) return { kind: 'delivrance_ambigue' };
        if (err instanceof ChannelsMeApiError && (err.status === 401 || err.status === 403)) {
          return { kind: 'identifiants_refuses' };
        }
        if (!(err instanceof ChannelsMeApiError) || err.status < 200 || err.status >= 300) {
          return { kind: 'publication_refusee' };
        }
        avertissements.push('reponse_inattendue');
      }

      if (lien !== null) {
        try {
          await deps.liens.allumerAutomation(tenantId, lien.id);
        } catch (err) {
          journaliserDistantChannelsMe(tenantId, 'post_allumage', err);
          avertissements.push('automation_non_allumee');
        }
      }

      const cmMessageId = publie === null ? null : String(publie.id);
      if (cmMessageId !== null) {
        try {
          await deps.posts.create(tenantId, { cmMessageId, linkId: lien?.id ?? null });
        } catch (err) {
          journaliserDistantChannelsMe(tenantId, 'post_trace', err);
          avertissements.push('trace_manquante');
        }
      }

      return {
        kind: 'publie',
        post: { cmMessageId, linkId: lien?.id ?? null },
        avertissements,
      };
    },
  };
}
