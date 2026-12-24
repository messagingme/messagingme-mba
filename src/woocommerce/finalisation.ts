import { z } from 'zod';
import { journaliser } from '../lib/journal';
import type { ClesWoo, RefusWoo, WebhookWoo } from './api';
import { adresseReceptionWoo, nomApplicationWoo, PHRASE_AILLEURS, PHRASE_AUTRE_PLATEFORME } from './gestion';
import type { AdresseParEspace } from '../agences/adresses';
import type { PgWooStore } from './store.pg';
import type { MessageResend } from '../support/resend';

/**
 * LA FINALISATION D'UN BRANCHEMENT WOOCOMMERCE (plan 2026-12-05, lot 1, tâche 4) : le travail de la file
 * `woocommerce-branchement`, un job par retour de WooCommerce accepté.
 *
 * Dans l'ordre, et chaque étape rejouable sans rien doubler :
 *   1. 🔴 les clés éprouvées contre l'adresse DU JETON (`lireReglages`) : des clés valides d'une AUTRE boutique, postées
 *      avec un vrai jeton, n'ouvrent pas celle-ci, et rien n'est gardé (cas 3 de « À surveiller ») ;
 *   2. la boutique branchée (une plateforme par espace, une boutique dans un seul espace) ;
 *   3. nos webhooks `order.created` et `order.updated` : ceux qui livrent déjà à notre adresse ne sont pas recréés ;
 *      un échec laisse la boutique branchée, et l'état le dit (la relecture du lot 2 les recrée) ;
 *   4. l'e-mail de sécurité à l'adresse de la boutique, une fois par branchement (contre le hameçonnage) ;
 *   5. la demande close, ses clés en attente effacées.
 * Une panne de la boutique (cause `panne`) lève : pg-boss rejoue le job.
 */

export const FILE_WOO_BRANCHEMENT = 'woocommerce-branchement';
export const jobBranchementWoo = z.object({ tenantId: z.uuid(), empreinte: z.string().regex(/^[a-f0-9]{64}$/) });
export type JobBranchementWoo = z.infer<typeof jobBranchementWoo>;

/** Au-delà de ce nombre de branchements réussis sur 24 heures, l'e-mail de sécurité n'est plus envoyé (borne d'un relais). */
export const AVIS_PAR_JOUR_MAX = 3;
/** Le nom de l'espace dans l'e-mail est coupé comme sur l'écran « Approuver ». */
const NOM_ESPACE_MAX = 60;

/** Les deux sujets du lot 1 ; le lot 2 en traite les événements. */
export const SUJETS_WOO = ['order.created', 'order.updated'] as const;

export interface DepsFinalisationWoo {
  store: Pick<PgWooStore, 'autorisationRecue' | 'finirAutorisation' | 'connecter' | 'acces' | 'noterWebhooks' | 'reserverAvis' | 'lire' | 'nomEspace' | 'langueDe' | 'branchementsDuJour'>;
  sonder(adresse: string): Promise<{ ok: true; adresse: string; nom: string | null } | RefusWoo>;
  lireReglages(adresse: string, cles: ClesWoo): Promise<{ ok: true; devise: string | null; email: string | null } | RefusWoo>;
  listerNosWebhooks(adresse: string, cles: ClesWoo, url: string): Promise<{ ok: true; webhooks: WebhookWoo[] } | RefusWoo>;
  creerWebhook(adresse: string, cles: ClesWoo, w: { nom: string; topic: string; url: string; secret: string }): Promise<{ ok: true; id: number } | RefusWoo>;
  reactiverWebhook(adresse: string, cles: ClesWoo, id: number): Promise<{ ok: true } | RefusWoo>;
  /** `envoisResend.produit`, au nom de l'agence chez un marchand ; `null` = Resend absent de l'instance : l'e-mail est sauté, rien n'échoue. */
  envoyerEmail: ((tenantId: string, m: MessageResend) => Promise<{ id: string }>) | null;
  /** L'API vue par cet espace (`racinePublique`), et le nom du produit pour lui : la boutique les voit tous les deux. */
  baseApi: AdresseParEspace;
  nomDuProduit(tenantId: string): Promise<string>;
}

export type IssueFinalisation = 'branchee' | 'deja_finie' | 'introuvable' | 'cles_refusees' | 'boutique_ailleurs' | 'autre_plateforme';

export class PanneBoutiqueWoo extends Error {}

export async function finaliserBranchement(deps: DepsFinalisationWoo, job: JobBranchementWoo): Promise<IssueFinalisation> {
  const { tenantId, empreinte } = job;
  const a = await deps.store.autorisationRecue(tenantId, empreinte);
  if (a === null) return 'introuvable';
  if (a.finie || a.cles === null) return 'deja_finie';
  const cles = a.cles;

  const reglages = await deps.lireReglages(a.adresse, cles);
  if (!reglages.ok) {
    if (reglages.cause === 'panne') throw new PanneBoutiqueWoo(reglages.message);
    await deps.store.finirAutorisation(tenantId, empreinte, reglages.message);
    journaliser('warn', 'woocommerce_cles_refusees', { tenantId, cause: reglages.cause });
    return 'cles_refusees';
  }
  const sonde = await deps.sonder(a.adresse);
  const c = await deps.store.connecter(tenantId, {
    adresse: a.adresse, cles, nom: sonde.ok ? sonde.nom : null, devise: reglages.devise, email: reglages.email, origine: a.origine, par: a.par,
  });
  if (c !== 'connectee') {
    await deps.store.finirAutorisation(tenantId, empreinte, c === 'autre_plateforme' ? PHRASE_AUTRE_PLATEFORME : PHRASE_AILLEURS);
    return c;
  }

  const acces = await deps.store.acces(tenantId);
  // Sans adresse publique de l'API, nos webhooks n'auraient pas d'adresse : la boutique reste branchée, sans eux, et
  // l'état le dit (moins de deux webhooks).
  const baseApi = await deps.baseApi(tenantId);
  if (acces !== null && baseApi.trim() === '') journaliser('error', 'woocommerce_sans_adresse_publique', { tenantId });
  if (acces !== null && baseApi.trim() !== '') {
    const { ids } = await reprendreNosWebhooks(deps, tenantId, a.adresse, cles, adresseReceptionWoo(baseApi, acces.reception), acces.secretWebhooks);
    await deps.store.noterWebhooks(tenantId, ids);
  }

  await envoyerAvis(deps, tenantId, a.par);
  await deps.store.finirAutorisation(tenantId, empreinte, null);
  journaliser('info', 'woocommerce_branchee', { tenantId, origine: a.origine });
  return 'branchee';
}

/** Ce que la reprise de nos webhooks appelle chez la boutique (`src/woocommerce/api.ts`, liés par le câblage). */
export type DepsWebhooksWoo = Pick<DepsFinalisationWoo, 'listerNosWebhooks' | 'creerWebhook' | 'reactiverWebhook' | 'nomDuProduit'>;

/**
 * NOS DEUX WEBHOOKS, REPRIS (la finalisation, puis la relecture de sûreté du lot 2) : un des nôtres présent et actif est
 * gardé, désactivé par WooCommerce (cinq échecs de suite) il est réactivé plutôt que doublé, absent il est recréé.
 * `refus` : la liste n'a pas pu se lire (la relecture coupe la boutique sur des clés refusées). La finalisation tente les
 * créations quand même ; la relecture non (`creerSansListe` faux).
 */
export async function reprendreNosWebhooks(
  deps: DepsWebhooksWoo, tenantId: string, adresse: string, cles: ClesWoo, url: string, secret: string,
  { creerSansListe = true }: { creerSansListe?: boolean } = {},
): Promise<{ ids: number[]; refus: RefusWoo | null }> {
  const ids: number[] = [];
  const deja = await deps.listerNosWebhooks(adresse, cles, url);
  // La relecture repasse toutes les 15 minutes : créer sans avoir lu la liste doublerait nos webhooks à chaque panne.
  if (!deja.ok && !creerSansListe) return { ids, refus: deja };
  const presents = deja.ok ? deja.webhooks : [];
  for (const topic of SUJETS_WOO) {
    const existant = presents.find((w) => w.topic === topic);
    if (existant) {
      if (existant.status === 'active' || (await deps.reactiverWebhook(adresse, cles, existant.id)).ok) {
        ids.push(existant.id);
        continue;
      }
    }
    const cree = await deps.creerWebhook(adresse, cles, { nom: `${await deps.nomDuProduit(tenantId)} (${topic})`, topic, url, secret });
    if (cree.ok) ids.push(cree.id);
    else journaliser('warn', 'woocommerce_webhook_non_cree', { tenantId, topic, cause: cree.cause });
  }
  return { ids, refus: deja.ok ? null : deja };
}

/** L'e-mail de sécurité, réservé AVANT l'envoi : un rejeu n'en envoie jamais un second. Jamais un refus du branchement. */
async function envoyerAvis(deps: DepsFinalisationWoo, tenantId: string, par: string | null): Promise<void> {
  if (deps.envoyerEmail === null) return;
  const b = await deps.store.lire(tenantId);
  if (b === null || b.email === null) return;
  // 🔴 L'adresse est celle que le propriétaire de la boutique a choisie : sans borne, des branchements en boucle feraient
  // de nous un relais d'envoi vers elle (relecture du lot 1). Au-delà, rien ne part, et c'est journalisé.
  if ((await deps.store.branchementsDuJour(tenantId)) >= AVIS_PAR_JOUR_MAX) {
    journaliser('warn', 'woocommerce_avis_borne', { tenantId });
    return;
  }
  const produit = await deps.nomDuProduit(tenantId);
  if (!(await deps.store.reserverAvis(tenantId))) return;
  try {
    const nomEspace = await deps.store.nomEspace(tenantId);
    const m = messageAvisWoo(await deps.store.langueDe(tenantId, par), { adresse: b.adresse, nomEspace, produit, le: new Date(b.brancheeLe) });
    await deps.envoyerEmail(tenantId, { to: b.email, ...m, cleIdempotence: `woocommerce-avis-${tenantId}-${b.brancheeLe}` });
  } catch (err) {
    journaliser('warn', 'woocommerce_avis_non_envoye', { tenantId, erreur: String(err) });
  }
}

/** Le texte de l'e-mail de sécurité : la boutique, l'espace, la date, et le geste pour révoquer la clé. */
export function messageAvisWoo(
  langue: 'fr' | 'en', p: { adresse: string; nomEspace: string | null; produit: string; le: Date },
): { subject: string; text: string } {
  const cle = nomApplicationWoo(p.nomEspace, p.produit);
  const espace = (p.nomEspace ?? '').replace(/\s+/g, ' ').trim().slice(0, NOM_ESPACE_MAX) || p.produit;
  if (langue === 'en') {
    const date = p.le.toLocaleString('en-GB', { timeZone: 'Europe/Paris', dateStyle: 'long', timeStyle: 'short' });
    return {
      subject: `Your WooCommerce store was connected to ${p.produit}`,
      text: [
        'Hello,', '',
        `The store ${p.adresse} was connected to the « ${espace} » workspace of ${p.produit} on ${date} (Paris time).`, '',
        'If you made this connection, there is nothing to do.', '',
        `Otherwise, revoke the access now: in your WordPress, WooCommerce > Settings > Advanced > REST API, delete the key « ${cle} ».`, '',
        `The ${p.produit} team`,
      ].join('\n'),
    };
  }
  const date = p.le.toLocaleString('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'long', timeStyle: 'short' });
  return {
    subject: `Votre boutique WooCommerce a été branchée à ${p.produit}`,
    text: [
      'Bonjour,', '',
      `La boutique ${p.adresse} a été branchée à l’espace « ${espace} » de ${p.produit} le ${date}.`, '',
      'Si vous êtes à l’origine de ce branchement, vous n’avez rien à faire.', '',
      `Sinon, révoquez l’accès dès maintenant : dans votre WordPress, WooCommerce > Réglages > Avancé > API REST, supprimez la clé « ${cle} ».`, '',
      `L’équipe ${p.produit}`,
    ].join('\n'),
  };
}
