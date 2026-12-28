import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { AdresseParEspace } from '../agences/adresses';
import { journaliser } from '../lib/journal';
import { messageDe } from '../lib/erreur';
import type { IssueRetour } from '../../web/lib/partage/parcours-connexion';

/**
 * LA CONNEXION DU NUMÉRO PAR REDIRECTION, SUR TÉLÉPHONE (plan `docs/superpowers/plans/2026-12-21-redirection-mobile.md`).
 *
 * Sur téléphone, la fenêtre de Meta s'ouvre dans un autre onglet et son code de réussite doit revenir à notre page par le
 * lien entre les deux onglets : un passage dans WhatsApp Business le casse, et le code n'arrive nulle part. Ici, plus de
 * fenêtre : l'onglet LUI-MÊME part vers la boîte de dialogue de Meta, et Meta le renvoie sur notre API avec le code.
 * L'espace voyage dans `state`, signé et daté : c'est lui qui autorise la route de retour (classe `code-url`), aucune session n'y arrive.
 */

/**
 * Ce que porte `state` : l'espace, le membre, la coexistence, le lien de l'IA et la console où sa page était ouverte, le Oui à
 * l'import des anciennes conversations, l'échéance (ms) et un aléa.
 */
export interface EtatRedirection {
  t: string;
  u: string;
  c: boolean;
  l?: true;
  o?: string;
  h?: true;
  e: number;
  n: string;
}

/** Combien de temps un départ vers Meta reste valable : le parcours de Meta, coexistence comprise, tient dans ce délai. */
export const DUREE_ETAT_REDIRECTION_MS = 60 * 60_000;

const PREFIXE = 'es-redirection.v1.';
const enB64 = (b: Buffer | string): string => Buffer.from(b).toString('base64url');
const sceau = (secret: string, charge: string): Buffer => createHmac('sha256', secret).update(PREFIXE + charge).digest();

/** Signe l'état d'un départ vers Meta. `maintenant` est injecté pour les tests. */
export function signerEtat(
  secret: string, e: { tenantId: string; userId: string; coexistence: boolean; viaLien: boolean; page?: string; historique?: boolean }, maintenant = Date.now(),
): string {
  const etat: EtatRedirection = {
    t: e.tenantId, u: e.userId, c: e.coexistence, ...(e.viaLien ? { l: true as const, ...(e.page === undefined ? {} : { o: e.page }) } : {}),
    ...(e.historique ? { h: true as const } : {}),
    e: maintenant + DUREE_ETAT_REDIRECTION_MS, n: randomBytes(9).toString('base64url'),
  };
  const charge = enB64(JSON.stringify(etat));
  return `${charge}.${enB64(sceau(secret, charge))}`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** L'état s'il est signé par nous, de forme attendue et pas échu ; `null` sinon, sans dire pourquoi. */
export function lireEtat(secret: string, texte: unknown, maintenant = Date.now()): EtatRedirection | null {
  if (typeof texte !== 'string' || texte.length > 1000) return null;
  const [charge, signature, ...reste] = texte.split('.');
  if (!charge || !signature || reste.length > 0) return null;
  const attendu = sceau(secret, charge);
  const recu = Buffer.from(signature, 'base64url');
  if (recu.length !== attendu.length || !timingSafeEqual(recu, attendu)) return null;
  let e: unknown;
  try {
    e = JSON.parse(Buffer.from(charge, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  const o = e as Partial<EtatRedirection> | null;
  if (!o || typeof o !== 'object' || typeof o.t !== 'string' || !UUID.test(o.t) || typeof o.u !== 'string' || o.u === ''
    || typeof o.c !== 'boolean' || typeof o.e !== 'number' || typeof o.n !== 'string' || (o.l !== undefined && o.l !== true) || (o.h !== undefined && o.h !== true)
    || (o.o !== undefined && typeof o.o !== 'string')) return null;
  if (o.e < maintenant) return null;
  return o as EtatRedirection;
}

/**
 * L'adresse de la boîte de dialogue de Meta : la même configuration et les mêmes `extras` que la fenêtre
 * (`web/lib/fenetre-meta.ts`, hors ligne de crédit), plus l'adresse de retour et l'état. L'adresse de retour doit être
 * déclarée dans l'app Meta (« Valid OAuth Redirect URIs »), et redonnée telle quelle à l'échange du code.
 */
export function adresseDeMeta(p: {
  appId: string; configId: string; graphVersion: string; adresseRetour: string; etat: string; coexistence: boolean;
}): string {
  const extras = p.coexistence
    ? { setup: {}, featureType: 'whatsapp_business_app_onboarding', sessionInfoVersion: '3' }
    : { setup: {} };
  const qs = new URLSearchParams({
    client_id: p.appId,
    redirect_uri: p.adresseRetour,
    state: p.etat,
    config_id: p.configId,
    response_type: 'code',
    override_default_response_type: 'true',
    extras: JSON.stringify(extras),
  });
  return `https://www.facebook.com/${p.graphVersion}/dialog/oauth?${qs.toString()}`;
}


/** L'issue de la connexion faite au retour : celle de `connecterNumero`, réduite à ce que la page doit dire. */
export type IssueTerminer =
  | { ok: true; connected: true; aActiver: boolean }
  | { ok: true; connected: false }
  | { ok: false; cause: string | null };

export interface EmbeddedSignupRetourDeps {
  /** `AUTH_SECRET` : il signe l'état ; vide, la route n'est pas montée (`server.ts`). */
  secret: string;
  /** L'adresse de cette route telle que Meta l'appelle (déclarée dans l'app Meta), redonnée à l'échange du code. */
  adresseRetour: string;
  /** La console (`APP_URL`), où le client revient quand l'état ne dit pas mieux. */
  adresseConsole: string;
  /** La console de l'espace de l'état : celle de son agence pour un marchand. */
  consoleDe: AdresseParEspace;
  /**
   * Le membre qui est parti chez Meta peut-il encore connecter le numéro de cet espace (membre actif, admin effectif,
   * espace non suspendu) ? Relu au retour : l'état vaut une heure, un rôle retiré entre-temps ne doit pas relier un
   * numéro (relecture du lot). `departLe` (secondes, comme l'`iat` d'une session) : un départ d'avant la reprise du compte
   * (mot de passe changé) tombe comme la session ou le lien qui l'a demandé. Peut lever : la route le traite comme un refus.
   */
  autorise(tenantId: string, userId: string, departLe: number): Promise<boolean>;
  /**
   * L'espace a-t-il un numéro ACTIF (`numeroActifPourLeLien`) ? Le lien de l'IA ne relie alors plus rien
   * (`makeRequireAdminOuLien`) : un départ signé avant la connexion ne doit pas lui survivre. Peut lever : rien n'est relié.
   */
  numeroActif(tenantId: string): Promise<boolean>;
  /**
   * La connexion avec le code reçu (`connecterParRedirection`, `src/http/embedded-signup.ts`), `depart` étant ce que le
   * départ demandait. Peut lever.
   */
  terminer(
    tenantId: string, auteur: { auth: { userId: string; viaLien?: true } }, code: string, adresseRetour: string,
    depart: { coexistence: boolean; historique: boolean },
  ): Promise<IssueTerminer>;
  /** Le client a quitté le parcours chez Meta (`error` au retour) : trace et aide, au mieux. */
  annulee(tenantId: string, auteur: { auth: { userId: string; viaLien?: true } }, raison: string | null): Promise<void>;
}

/** Une raison rendue par Meta, réduite à un identifiant : jamais son texte libre. */
const raisonDe = (v: unknown): string | null => (typeof v === 'string' && /^[a-z_]{1,40}$/i.test(v) ? v : null);

/**
 * `GET /embedded-signup/retour` : Meta y renvoie l'onglet du client avec `code` et `state`, ou `error` s'il a quitté. La
 * réponse est TOUJOURS une redirection avec l'issue, vers la page d'où il est parti : le client est dans son navigateur, pas
 * dans une API. Un état illisible ou échu ne dit pas d'où il vient : la console.
 */
export function registerEmbeddedSignupRetour(app: FastifyInstance, deps: EmbeddedSignupRetourDeps): void {
  const console_ = deps.adresseConsole.replace(/\/+$/, '');
  const versLa = (page: string) => (issue: IssueRetour, cause?: string | null) =>
    `${page}?connexion=${issue}${cause ? `&cause=${encodeURIComponent(cause)}` : ''}`;

  app.get('/embedded-signup/retour', async (req, reply) => {
    const q = (req.query ?? {}) as Record<string, unknown>;
    const etat = lireEtat(deps.secret, q['state']);
    if (!etat) return reply.redirect(versLa(`${console_}/connecter-whatsapp`)('lien_invalide'), 303);
    // 🔴 La page du lien, sur le domaine où elle était ouverte : son jeton n'est lisible que là, et le client d'une agence l'ouvre
    // sous le nom de son agence (`/mcp` réécrit le lien), quand l'agence elle-même l'ouvre chez nous pour le même espace.
    const vers = versLa(etat.l ? `${etat.o ?? console_}/brancher` : `${await deps.consoleDe(etat.t).catch(() => console_)}/connecter-whatsapp`);
    let autorise = false;
    try {
      autorise = await deps.autorise(etat.t, etat.u, Math.floor((etat.e - DUREE_ETAT_REDIRECTION_MS) / 1000));
    } catch (err) {
      journaliser('error', 'es_retour_autorisation_illisible', { tenantId: etat.t, err: messageDe(err) });
    }
    if (!autorise) return reply.redirect(vers('lien_invalide'), 303);
    const auteur = { auth: { userId: etat.u, ...(etat.l ? { viaLien: true as const } : {}) } };
    if (typeof q['code'] !== 'string' || q['code'].trim() === '') {
      try {
        await deps.annulee(etat.t, auteur, raisonDe(q['error_reason']) ?? raisonDe(q['error']));
      } catch (err) {
        journaliser('error', 'es_retour_annulee_non_tracee', { tenantId: etat.t, err: messageDe(err) });
      }
      return reply.redirect(vers('annulee'), 303);
    }
    let r: IssueTerminer;
    try {
      // Le retour rejoué d'une connexion réussie passe aussi par ici : « relié » est alors vrai.
      if (etat.l && await deps.numeroActif(etat.t)) return reply.redirect(vers('ok'), 303);
      r = await deps.terminer(etat.t, auteur, q['code'].trim(), deps.adresseRetour, { coexistence: etat.c, historique: etat.h === true });
    } catch (err) {
      journaliser('error', 'es_retour_connexion_impossible', { tenantId: etat.t, err: messageDe(err) });
      return reply.redirect(vers('echec'), 303);
    }
    if (!r.ok) return reply.redirect(vers('echec', r.cause), 303);
    if (!r.connected) return reply.redirect(vers('sans_numero'), 303);
    return reply.redirect(vers(r.aActiver ? 'a_activer' : 'ok'), 303);
  });
}
