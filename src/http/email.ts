import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Guard } from '../auth/middleware';
import type { EmailAccountResolver } from '../email/resolver';
import { estRefusAdresseInterne } from '../lib/connexion-publique';
import { espaceVerifie } from './scope';
import { messageDe } from '../lib/erreur';
import { makeJournal, type AuditSink } from '../audit/journal';
import { corpsDuRefus, refus, type Issue } from '../lib/issue';
import type {
  EmailAccount,
  EmailAccountInput,
  EmailAccountUpdate,
  EmailTemplate,
  EmailTemplateInput,
  EmailTemplateUpdate,
} from '../email/types';

/**
 * Routes des boîtes SMTP et modèles d'email (bloc « Envoi de mail »), admin : monté sur `g.admin` (la garde porte
 * l'auth et le rôle, `tests/role-admin.test.ts` le tient), l'étape d'espace vérifie l'espace de chaque route.
 * Le mot de passe SMTP reste dans le module d'envoi ; la route ne reçoit qu'une fonction d'envoi préparée.
 *
 * Les gestes vivent dans des fonctions que les routes ET les outils de Claude appellent (lot 1 du CSM virtuel, B10,
 * livraison 7b) : `modifierBoite`, `supprimerBoite`, `testerBoite`, `creerModeleEmail`, `modifierModeleEmail`,
 * `supprimerModeleEmail`. La création d'une boîte reste à la route seule : son mot de passe se tape dans la console, il ne
 * passe jamais par Claude.
 */

const accountCreate = z.object({
  label: z.string().min(1),
  host: z.string().min(1),
  port: z.number().int().min(1).max(65535),
  secure: z.boolean(),
  username: z.string().min(1),
  password: z.string().min(1),
  fromAddress: z.string().email(),
  fromName: z.string().nullish(),
  replyTo: z.string().email().nullish(),
});
/** Exportés pour la parité des champs (`tests/parite/champs.ts`) : le schéma que la route applique, jamais recopié. */
export const accountPatch = accountCreate.partial();

export const templateCreate = z.object({
  name: z.string().min(1),
  format: z.enum(['basic', 'html']),
  subject: z.string().min(1),
  body: z.string().min(1),
});
export const templatePatch = templateCreate.partial();

export const testSendBody = z.object({ to: z.string().email() });

/** Ajoute juste l'indicateur d'affichage : `EmailAccount` ne porte déjà aucun secret. */
function publicAccount(a: EmailAccount): EmailAccount & { hasPassword: true } {
  return { ...a, hasPassword: true };
}

/** Surface minimale du store de comptes, par interface pour rester injectable par un faux store sans Postgres. */
export interface EmailAccountsDep {
  list(tenantId: string): Promise<EmailAccount[]>;
  create(tenantId: string, input: EmailAccountInput): Promise<EmailAccount>;
  update(tenantId: string, id: string, patch: EmailAccountUpdate): Promise<EmailAccount | null>;
  softDelete(tenantId: string, id: string): Promise<boolean>;
  markVerified(tenantId: string, id: string): Promise<void>;
}

export interface EmailTemplatesDep {
  list(tenantId: string): Promise<EmailTemplate[]>;
  create(tenantId: string, input: EmailTemplateInput): Promise<EmailTemplate>;
  update(tenantId: string, id: string, patch: EmailTemplateUpdate): Promise<EmailTemplate | null>;
  softDelete(tenantId: string, id: string): Promise<boolean>;
}

export interface EmailRoutesDeps {
  accounts: EmailAccountsDep;
  templates: EmailTemplatesDep;
  /** Même instance que le scénario dans le processus : les écritures invalident son cache. */
  resolver: Pick<EmailAccountResolver, 'prepareSend' | 'invalidate'>;
  /**
   * Le journal des actions (lot 5) : une boîte porte un mot de passe, l'ajouter, la modifier ou la retirer se trace. Le
   * détail ne porte que l'hôte, le port et si le mot de passe a changé, jamais l'identifiant ni le mot de passe.
   */
  audit: AuditSink;
}

/** L'auteur d'un geste : la requête de la console, ou l'administrateur au nom de qui Claude ou le oui agit. */
type Auteur = { auth?: { userId: string } };

export const BOITE_INCONNUE = 'compte introuvable';
export const MODELE_EMAIL_INCONNU = 'modèle introuvable';
/** Les index uniques de 0062 : le libellé d'une boîte et le nom d'un modèle, chacun une fois par espace. */
const LIBELLE_PRIS = 'une autre boîte porte déjà ce libellé';
const NOM_PRIS = 'un autre modèle porte déjà ce nom';

/** Une écriture qu'un index unique peut refuser : sa violation (23505) devient le refus 409 qui la dit, jamais une panne. */
async function sansDoublon<T>(ecrire: () => Promise<T>, message: string): Promise<Issue<T>> {
  try {
    return { ok: true, valeur: await ecrire() };
  } catch (err) {
    if ((err as { code?: string } | null)?.code === '23505') return refus(409, message);
    throw err;
  }
}

/** Modifie une boîte : seuls les champs fournis changent ; le transport en cache est invalidé, le geste journalisé. */
export async function modifierBoite(
  deps: { accounts: Pick<EmailAccountsDep, 'update'>; resolver: Pick<EmailRoutesDeps['resolver'], 'invalidate'>; audit: AuditSink },
  tenant: string, id: string, saisie: unknown, auteur: Auteur,
): Promise<Issue<EmailAccount & { hasPassword: true }>> {
  const parsed = accountPatch.safeParse(saisie);
  if (!parsed.success) return refus(400, 'compte invalide');
  const ecrit = await sansDoublon(() => deps.accounts.update(tenant, id, parsed.data), LIBELLE_PRIS);
  if (!ecrit.ok) return ecrit;
  const updated = ecrit.valeur;
  if (!updated) return refus(404, BOITE_INCONNUE);
  // Le transport en cache (hôte/identifiants) serait sinon périmé après ce patch.
  deps.resolver.invalidate(id);
  // La console renvoie tout le formulaire à chaque édition : lister les champs reçus ne dirait rien de ce qui a changé.
  // Le mot de passe se dit par sa seule présence ; l'hôte et le port sont relus sur la boîte écrite.
  await makeJournal(deps.audit)(tenant, auteur, 'email.boite_modifiee', { kind: 'boite_email', id }, {
    hote: updated.host, port: updated.port, motDePasseChange: 'password' in parsed.data,
  });
  return { ok: true, valeur: publicAccount(updated) };
}

/** Supprime une boîte (suppression douce) : les blocs qui la désignent n'envoient plus rien. */
export async function supprimerBoite(
  deps: { accounts: Pick<EmailAccountsDep, 'softDelete'>; resolver: Pick<EmailRoutesDeps['resolver'], 'invalidate'>; audit: AuditSink },
  tenant: string, id: string, auteur: Auteur,
): Promise<Issue<null>> {
  const ok = await deps.accounts.softDelete(tenant, id);
  deps.resolver.invalidate(id);
  if (!ok) return refus(404, BOITE_INCONNUE);
  await makeJournal(deps.audit)(tenant, auteur, 'email.boite_supprimee', { kind: 'boite_email', id });
  return { ok: true, valeur: null };
}

/**
 * Envoie le message de test d'une boîte : un refus (422) sur échec, jamais une panne (Cloudflare remplacerait le corps
 * d'un 5xx). Un hôte interne refusé à l'ouverture de la socket se dit, sans citer l'adresse.
 */
export async function testerBoite(
  deps: { accounts: Pick<EmailAccountsDep, 'markVerified'>; resolver: Pick<EmailRoutesDeps['resolver'], 'prepareSend'> },
  tenant: string, id: string, saisie: unknown,
): Promise<Issue<{ ok: true }>> {
  const parsed = testSendBody.safeParse(saisie);
  if (!parsed.success) return refus(400, 'destinataire de test invalide');
  const send = await deps.resolver.prepareSend(tenant, id);
  if (!send) return refus(404, BOITE_INCONNUE);
  try {
    await send({ to: parsed.data.to, subject: 'Test MessagingMe', text: 'Ceci est un test de votre boîte SMTP.' });
    await deps.accounts.markVerified(tenant, id);
    return { ok: true, valeur: { ok: true } };
  } catch (err) {
    // `console.error` et non `req.log` : Fastify est construit en `logger: false`, `req.log` est muet.
    // eslint-disable-next-line no-console
    console.error(`email: test SMTP échoué (compte ${id}):`, messageDe(err));
    if (estRefusAdresseInterne(err)) return refus(422, 'cet hôte SMTP n’est pas joignable depuis notre infrastructure');
    return refus(422, 'envoi de test échoué');
  }
}

export async function creerModeleEmail(deps: { templates: Pick<EmailTemplatesDep, 'create'> }, tenant: string, saisie: unknown): Promise<Issue<EmailTemplate>> {
  const parsed = templateCreate.safeParse(saisie);
  if (!parsed.success) return refus(400, 'modèle invalide');
  return sansDoublon(() => deps.templates.create(tenant, parsed.data), NOM_PRIS);
}

/** Modifie un modèle : seuls les champs fournis changent. */
export async function modifierModeleEmail(
  deps: { templates: Pick<EmailTemplatesDep, 'update'> }, tenant: string, id: string, saisie: unknown,
): Promise<Issue<EmailTemplate>> {
  const parsed = templatePatch.safeParse(saisie);
  if (!parsed.success) return refus(400, 'modèle invalide');
  const ecrit = await sansDoublon(() => deps.templates.update(tenant, id, parsed.data), NOM_PRIS);
  if (!ecrit.ok) return ecrit;
  return ecrit.valeur ? { ok: true, valeur: ecrit.valeur } : refus(404, MODELE_EMAIL_INCONNU);
}

export async function supprimerModeleEmail(deps: { templates: Pick<EmailTemplatesDep, 'softDelete'> }, tenant: string, id: string): Promise<Issue<null>> {
  return (await deps.templates.softDelete(tenant, id)) ? { ok: true, valeur: null } : refus(404, MODELE_EMAIL_INCONNU);
}

export function registerEmailRoutes(app: FastifyInstance, deps: EmailRoutesDeps, garde: Guard): void {
  const opts = { preHandler: garde };
  const journal = makeJournal(deps.audit);

  // ---- Boîtes SMTP ----
  app.get('/tenants/:tenantId/email/accounts', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const accounts = await deps.accounts.list(tenant);
    return reply.code(200).send({ accounts: accounts.map(publicAccount) });
  });

  app.post('/tenants/:tenantId/email/accounts', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const parsed = accountCreate.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'compte invalide' });
    const cree = await sansDoublon(() => deps.accounts.create(tenant, parsed.data), LIBELLE_PRIS);
    if (!cree.ok) return reply.code(cree.statut).send(corpsDuRefus(cree));
    const created = cree.valeur;
    await journal(tenant, req, 'email.boite_ajoutee', { kind: 'boite_email', id: created.id }, { hote: parsed.data.host, port: parsed.data.port });
    return reply.code(200).send(publicAccount(created));
  });

  app.patch('/tenants/:tenantId/email/accounts/:id', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { id } = req.params as { id: string };
    const r = await modifierBoite(deps, tenant, id, req.body, req);
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    return reply.code(200).send(r.valeur);
  });

  app.delete('/tenants/:tenantId/email/accounts/:id', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { id } = req.params as { id: string };
    const r = await supprimerBoite(deps, tenant, id, req);
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    return reply.code(200).send({ ok: true });
  });

  // Test d'envoi : 422 sur échec, jamais 5xx (Cloudflare en remplacerait le corps) ; journalisé dans les deux cas.
  app.post('/tenants/:tenantId/email/accounts/:id/test', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { id } = req.params as { id: string };
    const r = await testerBoite(deps, tenant, id, req.body);
    if (!r.ok) return reply.code(r.statut).send(r.statut === 422 ? { ok: false, error: r.erreur } : corpsDuRefus(r));
    return reply.code(200).send({ ok: true });
  });

  // ---- Modèles d'email ----
  app.get('/tenants/:tenantId/email/templates', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    return reply.code(200).send({ templates: await deps.templates.list(tenant) });
  });

  app.post('/tenants/:tenantId/email/templates', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const r = await creerModeleEmail(deps, tenant, req.body);
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    return reply.code(200).send(r.valeur);
  });

  app.patch('/tenants/:tenantId/email/templates/:id', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { id } = req.params as { id: string };
    const r = await modifierModeleEmail(deps, tenant, id, req.body);
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    return reply.code(200).send(r.valeur);
  });

  app.delete('/tenants/:tenantId/email/templates/:id', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { id } = req.params as { id: string };
    const r = await supprimerModeleEmail(deps, tenant, id);
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    return reply.code(200).send({ ok: true });
  });
}
