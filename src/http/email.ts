import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { gardeEtendue, type Guard, type PreHandler } from '../auth/middleware';
import type { EmailAccountResolver } from '../email/resolver';
import { estRefusAdresseInterne } from '../lib/connexion-publique';
import type { Langue } from '../../web/lib/partage/langues';
import { espaceVerifie } from './scope';
import { messageDe } from '../lib/erreur';
import { makeJournal, type AuditSink } from '../audit/journal';
import { corpsDuRefus, refus, type Issue, type Refus, type StatutRefus } from '../lib/issue';
import { refusFonction } from '../offres/refus';
import { AccesGmailRetire, GmailIndisponible, PlafondGmailAtteint } from '../email/gmail';
import { echangerCodeGmail, type ConfigOauthGoogle, type RefusEchangeGoogle } from '../google/oauth';
import { CHEMIN_RETOUR_GMAIL, DUREE_ETAT_GMAIL_MS, adresseAutorisationGmail, lireEtatGmail, signerEtatGmail } from '../google/gmail-autorisation';
import type {
  DecryptedEmailAccount,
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
 *
 * Les boîtes Gmail (plan `2026-12-06-gmail-smtp-email.md`) : « Connecter Gmail » rend l'adresse de Google, avec un état
 * signé (`src/google/gmail-autorisation.ts`) ; la page de retour de la console poste le code, et la boîte se crée, ou se
 * reconnecte en gardant son identifiant. Une boîte Gmail ne change que son libellé, son nom d'expéditeur et sa réponse à.
 * 🔴 Supprimer une boîte Gmail ne révoque l'accès chez Google que si plus rien ne se sert du compte (une autre boîte Gmail,
 * une connexion Google Sheets, dans n'importe quel espace) : la révocation retire tous les droits du compte à l'application.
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
  reponsesDansInbox: z.boolean().optional(),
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
  getById(tenantId: string, id: string): Promise<EmailAccount | null>;
  getDecrypted(tenantId: string, id: string): Promise<DecryptedEmailAccount | null>;
  creerGmail(tenantId: string, e: { label: string; email: string; jeton: string; reponsesDansInbox: boolean }): Promise<EmailAccount>;
  renouvelerJetonGmail(tenantId: string, id: string, e: { email: string; jeton: string }): Promise<'ok' | 'autre_adresse' | 'introuvable'>;
  create(tenantId: string, input: EmailAccountInput): Promise<EmailAccount>;
  update(tenantId: string, id: string, patch: EmailAccountUpdate): Promise<EmailAccount | null>;
  softDelete(tenantId: string, id: string): Promise<boolean>;
  markVerified(tenantId: string, id: string): Promise<void>;
  langueDe(tenantId: string, userId: string): Promise<Langue>;
}

export interface EmailTemplatesDep {
  list(tenantId: string): Promise<EmailTemplate[]>;
  create(tenantId: string, input: EmailTemplateInput): Promise<EmailTemplate>;
  update(tenantId: string, id: string, patch: EmailTemplateUpdate): Promise<EmailTemplate | null>;
  softDelete(tenantId: string, id: string): Promise<boolean>;
}

/** Révoquer l'accès d'un compte Google, et compter ce qui s'en sert encore (boîtes Gmail vivantes et connexions Sheets, tous espaces). */
export interface RevocationGmail {
  revoquer(jeton: string): Promise<boolean>;
  usages(email: string): Promise<number>;
}

export interface DepsRoutesGmail {
  /** Le client OAuth de Google (celui de Google Sheets et de la connexion à la console). */
  oauth: ConfigOauthGoogle;
  /** Le secret qui signe l'état (`AUTH_SECRET`, une clé dérivée pour ce seul usage). */
  secretEtat: string;
  /** Les origines de la console : la seule base d'une adresse de retour. */
  originesConsole: readonly string[];
  /** Client OAuth complet et chiffrement prêt : sinon « Connecter Gmail » ne s'affiche pas. */
  disponible: boolean;
  revocation: RevocationGmail;
  maintenant?: () => number;
}

/** Recevoir les réponses dans l'Inbox : prêt sur cette instance (le Worker de réception et son secret), et compris dans l'offre ? */
export interface ReponsesEmailDep {
  pretes: boolean;
  comprises(tenantId: string): Promise<boolean>;
}

export const REPONSES_PAS_PRETES = 'recevoir les réponses dans l’Inbox n’est pas encore ouvert sur cette instance';

/** Pourquoi ce réglage ne peut pas s'allumer, ou `null`. L'éteindre reste toujours permis. */
async function refusDesReponses(d: ReponsesEmailDep, tenant: string): Promise<Refus | null> {
  if (!d.pretes) return refus(409, REPONSES_PAS_PRETES);
  return (await d.comprises(tenant)) ? null : refusFonction('email_aller_retour');
}

export interface EmailRoutesDeps {
  accounts: EmailAccountsDep;
  reponses: ReponsesEmailDep;
  templates: EmailTemplatesDep;
  /** Même instance que le scénario dans le processus : les écritures invalident son cache. */
  resolver: Pick<EmailAccountResolver, 'prepareSend' | 'invalidate'>;
  /**
   * Le journal des actions (lot 5) : une boîte porte un mot de passe, l'ajouter, la modifier ou la retirer se trace. Le
   * détail ne porte que l'hôte, le port et si le mot de passe a changé, jamais l'identifiant ni le mot de passe.
   */
  audit: AuditSink;
  gmail: DepsRoutesGmail;
}

/** L'auteur d'un geste : la requête de la console, ou l'administrateur au nom de qui Claude ou le oui agit. */
type Auteur = { auth?: { userId: string } };

export const BOITE_INCONNUE = 'compte introuvable';
export const GMAIL_CHAMPS_FIGES = 'une boîte Gmail ne change que son libellé, son nom d’expéditeur et son adresse de réponse';
/** Ce qu'une boîte Gmail ne laisse pas changer. */
const CHAMPS_SMTP = ['host', 'port', 'secure', 'username', 'password', 'fromAddress'] as const;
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
  deps: { accounts: Pick<EmailAccountsDep, 'update' | 'getById'>; reponses: ReponsesEmailDep; resolver: Pick<EmailRoutesDeps['resolver'], 'invalidate'>; audit: AuditSink },
  tenant: string, id: string, saisie: unknown, auteur: Auteur,
): Promise<Issue<EmailAccount & { hasPassword: true }>> {
  const parsed = accountPatch.safeParse(saisie);
  if (!parsed.success) return refus(400, 'compte invalide');
  // 🔴 Une boîte Gmail parle à l'API de Google avec le compte connecté : un serveur, un identifiant ou une adresse
  // d'envoi changés la casseraient, ou changeraient l'expéditeur des scénarios en silence.
  if (CHAMPS_SMTP.some((c) => parsed.data[c] !== undefined) && (await deps.accounts.getById(tenant, id))?.fournisseur === 'gmail') {
    return refus(400, GMAIL_CHAMPS_FIGES);
  }
  if (parsed.data.reponsesDansInbox === true) {
    const non = await refusDesReponses(deps.reponses, tenant);
    if (non !== null) return non;
  }
  const ecrit = await sansDoublon(() => deps.accounts.update(tenant, id, parsed.data), LIBELLE_PRIS);
  if (!ecrit.ok) return ecrit;
  const updated = ecrit.valeur;
  if (!updated) return refus(404, BOITE_INCONNUE);
  // Le transport en cache (hôte/identifiants) serait sinon périmé après ce patch.
  deps.resolver.invalidate(id);
  // La console renvoie tout le formulaire à chaque édition : lister les champs reçus ne dirait rien de ce qui a changé.
  // Le mot de passe se dit par sa seule présence ; l'hôte et le port sont relus sur la boîte écrite.
  await makeJournal(deps.audit)(tenant, auteur, 'email.boite_modifiee', { kind: 'boite_email', id }, {
    hote: updated.host, port: updated.port, motDePasseChange: 'password' in parsed.data, reponsesDansInbox: updated.reponsesDansInbox,
  });
  return { ok: true, valeur: publicAccount(updated) };
}

/** Supprime une boîte (suppression douce) : les blocs qui la désignent n'envoient plus rien. */
export async function supprimerBoite(
  deps: {
    accounts: Pick<EmailAccountsDep, 'softDelete' | 'getById' | 'getDecrypted'>; resolver: Pick<EmailRoutesDeps['resolver'], 'invalidate'>; audit: AuditSink;
    revocationGmail: RevocationGmail;
  },
  tenant: string, id: string, auteur: Auteur,
): Promise<Issue<null>> {
  // Seule une boîte Gmail se déchiffre ici (son jeton, pour la révocation) : un mot de passe SMTP illisible ne doit jamais
  // empêcher sa suppression.
  const avant = (await deps.accounts.getById(tenant, id))?.fournisseur === 'gmail' ? await deps.accounts.getDecrypted(tenant, id) : null;
  const ok = await deps.accounts.softDelete(tenant, id);
  deps.resolver.invalidate(id);
  if (!ok) return refus(404, BOITE_INCONNUE);
  let detail: Record<string, unknown> | undefined;
  if (avant?.fournisseur === 'gmail') {
    // Compté APRÈS la suppression : la boîte partie ne se compte plus. Au mieux : un échec chez Google n'empêche rien.
    let revoque = false;
    try {
      revoque = (await deps.revocationGmail.usages(avant.fromAddress)) === 0 && (await deps.revocationGmail.revoquer(avant.password));
    } catch {
      revoque = false;
    }
    detail = { fournisseur: 'gmail', revoque };
  }
  await makeJournal(deps.audit)(tenant, auteur, 'email.boite_supprimee', { kind: 'boite_email', id }, detail);
  return { ok: true, valeur: null };
}

/** Le message de test d'une boîte, dans chaque langue : l'objet, puis le texte. */
const TEST_BOITE: Readonly<Record<Langue, readonly [string, string]>> = {
  fr: ['Test de votre boîte SMTP', 'Ceci est un test de votre boîte SMTP.'],
  en: ['Test of your SMTP mailbox', 'This is a test of your SMTP mailbox.'],
  es: ['Prueba de su buzón SMTP', 'Esta es una prueba de su buzón SMTP.'],
  pt: ['Teste da sua caixa SMTP', 'Este é um teste da sua caixa SMTP.'],
  de: ['Test Ihres SMTP-Postfachs', 'Dies ist ein Test Ihres SMTP-Postfachs.'],
  it: ['Test della sua casella SMTP', 'Questo è un test della sua casella SMTP.'],
  tr: ['SMTP posta kutunuzun testi', 'Bu, SMTP posta kutunuzun bir testidir.'],
  id: ['Uji kotak surat SMTP Anda', 'Ini adalah uji kotak surat SMTP Anda.'],
  ar: ['اختبار صندوق بريد SMTP الخاص بك', 'هذا اختبار لصندوق بريد SMTP الخاص بك.'],
};

/**
 * Envoie le message de test d'une boîte, dans la langue de qui le demande : un refus (422) sur échec, jamais une panne (Cloudflare remplacerait le corps
 * d'un 5xx). Un hôte interne refusé à l'ouverture de la socket se dit, sans citer l'adresse.
 */
export async function testerBoite(
  deps: { accounts: Pick<EmailAccountsDep, 'markVerified' | 'langueDe'>; resolver: Pick<EmailRoutesDeps['resolver'], 'prepareSend'> },
  tenant: string, id: string, auteur: Auteur, saisie: unknown,
): Promise<Issue<{ ok: true }>> {
  const parsed = testSendBody.safeParse(saisie);
  if (!parsed.success) return refus(400, 'destinataire de test invalide');
  const send = await deps.resolver.prepareSend(tenant, id);
  if (!send) return refus(404, BOITE_INCONNUE);
  try {
    const [subject, text] = TEST_BOITE[auteur.auth ? await deps.accounts.langueDe(tenant, auteur.auth.userId) : 'fr'];
    await send({ to: parsed.data.to, subject, text });
    await deps.accounts.markVerified(tenant, id);
    return { ok: true, valeur: { ok: true } };
  } catch (err) {
    // `console.error` et non `req.log` : Fastify est construit en `logger: false`, `req.log` est muet.
    // eslint-disable-next-line no-console
    console.error(`email: test SMTP échoué (compte ${id}):`, messageDe(err));
    if (estRefusAdresseInterne(err)) return refus(422, 'cet hôte SMTP n’est pas joignable depuis notre infrastructure');
    if (err instanceof AccesGmailRetire || err instanceof PlafondGmailAtteint || err instanceof GmailIndisponible) return refus(422, err.message);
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

const corpsAutorisation = z.object({ origine: z.string().trim().min(1).max(200), boiteId: z.string().uuid().optional() }).strict();
const corpsConnexion = z.object({
  code: z.string().trim().min(1).max(2000), etat: z.string().trim().min(1).max(2000), origine: z.string().trim().min(1).max(200),
}).strict();

const REFUS_ECHANGE_GMAIL: Record<RefusEchangeGoogle, [StatutRefus, string]> = {
  code: [400, 'La connexion à Google n’a pas abouti (le code a expiré ou a déjà servi) : recommencez depuis Tools > SMTP email.'],
  sans_jeton: [400, 'Google n’a pas donné d’accès durable à cette boîte : recommencez depuis Tools > SMTP email.'],
  droit: [400, 'L’envoi de mails a été décoché chez Google : recommencez en le laissant coché.'],
  identite: [400, 'Google n’a pas confirmé l’adresse de ce compte : recommencez avec un compte dont l’adresse est vérifiée.'],
  // 422 et non 5xx : Cloudflare remplacerait le corps d'un 5xx, et l'écran perdrait le message.
  panne: [422, 'Google ne répond pas : réessayez dans un instant.'],
};
/** Un libellé déjà pris reçoit un suffixe : « ventes@exemple.fr (2) », jusqu'à neuf boîtes du même compte. */
const SUFFIXES_LIBELLE = 9;

/** Connecter une boîte Gmail, ou la reconnecter : le code échangé chez Google, la boîte créée ou son jeton renouvelé. */
async function connecterGmail(
  deps: Pick<EmailRoutesDeps, 'accounts' | 'reponses' | 'resolver' | 'audit' | 'gmail'>, tenant: string, saisie: unknown, auteur: Auteur,
): Promise<Issue<EmailAccount & { hasPassword: true }>> {
  const g = deps.gmail;
  if (!g.disponible) return refus(503, 'La connexion à Gmail n’est pas configurée sur cette instance.');
  const corps = corpsConnexion.safeParse(saisie);
  if (!corps.success) return refus(400, 'code, etat et origine : ceux de la page de retour de Google sont requis.');
  const etat = lireEtatGmail(corps.data.etat, g.secretEtat, (g.maintenant ?? Date.now)());
  if (!etat) return refus(400, 'La connexion à Google a expiré : recommencez depuis Tools > SMTP email.');
  if (etat.tenantId !== tenant) return refus(409, 'Cette connexion a été lancée depuis un autre espace : revenez-y, ou recommencez ici.');
  if (etat.userId !== auteur.auth?.userId) return refus(403, 'Cette connexion a été lancée par un autre membre : recommencez.');
  if (!g.originesConsole.includes(corps.data.origine)) return refus(400, 'origine : la connexion doit revenir sur une page de la console.');
  const boite = etat.boiteId !== null ? await deps.accounts.getById(tenant, etat.boiteId) : null;
  if (etat.boiteId !== null && boite?.fournisseur !== 'gmail') return refus(404, BOITE_INCONNUE);
  const r = await echangerCodeGmail(g.oauth, corps.data.code, corps.data.origine + CHEMIN_RETOUR_GMAIL);
  if (!r.ok) return refus(...REFUS_ECHANGE_GMAIL[r.cause]);
  const journal = makeJournal(deps.audit);

  if (boite) {
    const issue = await deps.accounts.renouvelerJetonGmail(tenant, boite.id, { email: r.email, jeton: r.jetonRafraichissement });
    if (issue === 'autre_adresse') return refus(409, `Connectez le compte ${boite.fromAddress} : c’est celui de cette boîte.`);
    if (issue === 'introuvable') return refus(404, BOITE_INCONNUE);
    deps.resolver.invalidate(boite.id);
    await journal(tenant, auteur, 'email.boite_modifiee', { kind: 'boite_email', id: boite.id }, { fournisseur: 'gmail', jetonRenouvele: true });
    const relue = await deps.accounts.getById(tenant, boite.id);
    return relue ? { ok: true, valeur: publicAccount(relue) } : refus(404, BOITE_INCONNUE);
  }

  const email = r.email.trim().toLowerCase();
  const reponsesDansInbox = (await refusDesReponses(deps.reponses, tenant)) === null;
  for (let n = 1; n <= SUFFIXES_LIBELLE; n += 1) {
    const label = n === 1 ? email : `${email} (${n})`;
    const cree = await sansDoublon(() => deps.accounts.creerGmail(tenant, { label, email, jeton: r.jetonRafraichissement, reponsesDansInbox }), LIBELLE_PRIS);
    if (!cree.ok && cree.statut === 409) continue;
    if (!cree.ok) return cree;
    await journal(tenant, auteur, 'email.boite_ajoutee', { kind: 'boite_email', id: cree.valeur.id }, { fournisseur: 'gmail' });
    return { ok: true, valeur: publicAccount(cree.valeur) };
  }
  return refus(409, LIBELLE_PRIS);
}

export function registerEmailRoutes(app: FastifyInstance, deps: EmailRoutesDeps, garde: Guard, limiteCouteuse?: PreHandler): void {
  const opts = { preHandler: garde };
  // Les deux routes de Gmail appellent Google (ou en préparent l'appel) : sous le plafond des routes coûteuses, comme Sheets.
  const optsLourds = gardeEtendue(garde, limiteCouteuse);
  const journal = makeJournal(deps.audit);

  // ---- Boîtes SMTP ----
  app.get('/tenants/:tenantId/email/accounts', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const accounts = await deps.accounts.list(tenant);
    return reply.code(200).send({ accounts: accounts.map(publicAccount), gmailDisponible: deps.gmail.disponible, reponsesDisponibles: deps.reponses.pretes });
  });

  // ---- Boîtes Gmail ----
  app.post('/tenants/:tenantId/email/gmail/autorisation', optsLourds, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const g = deps.gmail;
    if (!g.disponible) return reply.code(503).send({ error: 'La connexion à Gmail n’est pas configurée sur cette instance.' });
    const corps = corpsAutorisation.safeParse(req.body ?? {});
    if (!corps.success || !g.originesConsole.includes(corps.data.origine)) {
      return reply.code(400).send({ error: 'origine : la connexion doit partir d’une page de la console.' });
    }
    const userId = req.auth?.userId;
    if (!userId) return reply.code(401).send({ error: 'session requise' });
    let loginHint: string | undefined;
    if (corps.data.boiteId !== undefined) {
      const boite = await deps.accounts.getById(tenant, corps.data.boiteId);
      if (boite?.fournisseur !== 'gmail') return reply.code(404).send({ error: BOITE_INCONNUE });
      loginHint = boite.fromAddress;
    }
    const etat = signerEtatGmail(
      { tenantId: tenant, userId, boiteId: corps.data.boiteId ?? null, expireA: (g.maintenant ?? Date.now)() + DUREE_ETAT_GMAIL_MS }, g.secretEtat,
    );
    const adresse = adresseAutorisationGmail({ clientId: g.oauth.clientId, redirectUri: corps.data.origine + CHEMIN_RETOUR_GMAIL, etat, ...(loginHint ? { loginHint } : {}) });
    return reply.code(200).send({ adresse });
  });

  app.post('/tenants/:tenantId/email/gmail/connexion', optsLourds, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const r = await connecterGmail(deps, tenant, req.body ?? {}, req);
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    return reply.code(200).send(r.valeur);
  });

  app.post('/tenants/:tenantId/email/accounts', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const parsed = accountCreate.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'compte invalide' });
    // Une boîte neuve range les réponses dans l'Inbox dès que l'offre le permet (décision de Julien du 2026-12-27), sauf refus dit.
    const reponsesDansInbox = parsed.data.reponsesDansInbox !== false && (await refusDesReponses(deps.reponses, tenant)) === null;
    const cree = await sansDoublon(() => deps.accounts.create(tenant, { ...parsed.data, reponsesDansInbox }), LIBELLE_PRIS);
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
    const r = await supprimerBoite({ ...deps, revocationGmail: deps.gmail.revocation }, tenant, id, req);
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    return reply.code(200).send({ ok: true });
  });

  // Test d'envoi : 422 sur échec, jamais 5xx (Cloudflare en remplacerait le corps) ; journalisé dans les deux cas.
  app.post('/tenants/:tenantId/email/accounts/:id/test', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { id } = req.params as { id: string };
    const r = await testerBoite(deps, tenant, id, req, req.body);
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
