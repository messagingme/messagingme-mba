import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import { gardeEtendue, type Guard, type PreHandler } from '../auth/middleware';
import { espaceVerifie, nonEmpty } from './scope';
import { emettreAideParEmail, LANGUES_AIDE, type LangueAide } from '../application/aide-connexion';
import { waIdOf } from '../crm/identity';
import { normalizePhone } from '../crm/phone';
import { objetOuNull } from '../webhooks/json';
import { makeJournal, type AuditSink } from '../audit/journal';
import {
  appareilDe, CAUSES_NON_OUVERTE, CODE_ERREUR_META, ECRAN_META, ETAPES_PAGE, type SignalEtape,
} from '../../web/lib/partage/parcours-connexion';
import { journaliser } from '../lib/journal';
import { corpsDuRefus, refus, type Issue } from '../lib/issue';
import { MESSAGE_COEXISTENCE_COUPEE } from '../meta/numero-delie';
import type { Prise, VerrousCourts } from '../db/verrous-courts';
import type { IssueTelegram } from '../ops/telegram';
import type { EmetteurEmails } from '../emails-produit/emission';
import type { BilanDeconnexion, IssueDeconnexion } from '../account/deconnexion-numero';
import {
  activerNumero,
  connecterNumero,
  EVENEMENT_COEXISTENCE,
  demanderCodeNumero,
  type CauseRefusConnexion,
  type DepsActivationNumero,
  type DepsConnexionNumero,
  type DepsDemandeCodeNumero,
  type TracerConnexionNumero,
} from '../account/connexion-numero';
import type { IssueTerminer } from './embedded-signup-retour';
import type { Journal } from '../audit/journal';

export interface EmbeddedSignupRouteDeps extends DepsConnexionNumero, DepsDemandeCodeNumero, DepsActivationNumero {
  /**
   * Journal d'audit (les fixtures qui ne l'observent pas passent `journalMuet`). Rattacher un numéro, c'est donner
   * une voix : le produit parle aux clients sous cette identité, et un token business chiffré est conservé.
   * 🔴 Le `detail` ne porte pas le numéro affiché (donnée personnelle, table jamais purgée), seulement les
   * identifiants Meta du compte et du numéro.
   */
  audit: AuditSink;
  /** config_id de la configuration ES (dashboard Meta, Facebook Login for Business). Vide -> feature OFF. */
  configId: string;
  /** App ID Meta (public : sert au FB.init du front). */
  appId: string;
  graphVersion: string;

  // ----- La fenêtre du partenaire (lot E du Crédit WhatsApp) -----

  /**
   * L'identifiant de la solution du partenaire (`solutionDuPartenaire`, `src/credit-whatsapp/fenetre-partenaire.ts`) :
   * rendu seulement à un espace qui a droit à la ligne et n'a encore aucun numéro ; `null` sinon. 🔴 Jamais dans le
   * bundle : la ligne du partenaire paierait les messages d'un espace qui ne l'a pas payée.
   */
  solutionDuPartenaire(tenantId: string): Promise<string | null>;
  /**
   * Un numéro connecté par la fenêtre du partenaire (`connexionParLaLigne`) : le numéro marqué, le droit relu, Julien
   * alerté du geste à faire. `coexistence` : le numéro garde l'application, il ne passe pas sur la ligne (relecture du lot
   * V2, jaune 6). Ne lève jamais : la connexion est faite.
   */
  connexionParLaLigne(tenantId: string, n: { wabaId: string; phoneNumberId: string | null; numero: string | null; coexistence: boolean }): Promise<void>;
  /**
   * Une fin par la fenêtre du partenaire que notre serveur refuse (`fenetreRefuseeParLaLigne`, relecture du lot E,
   * jaune 1), ou qu'une erreur interrompt (`statut` 500, relecture du lot E5, jaune 7) : le compte est peut-être déjà
   * partagé avec le partenaire, Julien est alerté (une fois par espace et par demi-heure, par un libellé fixe : jamais le
   * message de Meta, relecture du lot E6, jaune 6). Le compte et le numéro sont ceux que le corps dit : interrompue, la
   * connexion a pu rattacher le numéro, qui est alors marqué selon les règles de la connexion. Ne lève jamais.
   */
  fenetreRefusee(tenantId: string, i: { statut: number; wabaId: string | null; phoneNumberId: string | null }): Promise<void>;

  // ----- « Délier » et « Relier » : l'interrupteur du numéro sur l'Accueil -----
  //
  // Requises, comme les précédentes. Aucune ne parle à Meta : délier est un état de cet espace, le numéro reste
  // relié à son compte WhatsApp et son jeton reste chiffré chez nous.

  /**
   * Délie le numéro de l'espace et met en pause ses campagnes WhatsApp en cours ou programmées
   * (`PgNumeroDelieStore.delier`). `null` = l'espace n'a aucun numéro.
   */
  delierNumero(tenantId: string): Promise<{ delieLe: string; campagnesEnPause: number } | null>;
  /**
   * Relie le numéro et lève les pauses `numero_delie` (`PgNumeroDelieStore.relier`). `null` = aucun numéro ;
   * `coexistence_coupee` : Meta a coupé sa coexistence, rien n'est écrit.
   */
  relierNumero(tenantId: string): Promise<{ campagnesReprises: number; campagnesReprogrammees: number } | null | 'coexistence_coupee'>;

  /**
   * Les verrous courts partagés par les copies de l'API (`src/db/verrous-courts.ts`) : ils tiennent la minute entre
   * deux demandes de code d'un numéro, quelle que soit la copie qui sert chacune. Requis : en mémoire, deux copies
   * laissaient partir deux demandes dans la même minute, et chacune coûte un des dix essais de Meta. Ils tiennent aussi
   * « Déconnecter le numéro » le temps du geste : un double clic, ou deux copies, ne le jouent pas deux fois.
   */
  verrous: Pick<VerrousCourts, 'prendre' | 'relacher'>;

  // ----- « Déconnecter le numéro » : le numéro quitte l'espace pour de bon -----
  //
  // Requises, comme les précédentes, et sans jeton : le câblage le résout.

  /**
   * Ce que la déconnexion effacerait et arrêterait, lu sans rien écrire (`PgDeconnexionNumeroStore.bilan`, plus le jeton
   * relu par le résolveur des appels chez Meta). `null` = l'espace n'a aucun numéro.
   */
  bilanDeconnexion(tenantId: string): Promise<BilanDeconnexion | null>;
  /**
   * Le déroulé (`deconnecterNumero`, `src/account/deconnexion-numero.ts`) avec ses gestes câblés, puis les caches de ce
   * process vidés (garde du numéro délié, jetons).
   */
  deconnecterNumero(tenantId: string, bilan: BilanDeconnexion): Promise<IssueDeconnexion>;

  // ----- La fenêtre de Meta sans retour (2026-12-15) -----

  /**
   * L'alerte à Julien (`envoyerTelegram`) d'une fenêtre de Meta rendue sans code et sans annonce
   * (`signalerContactPerdu`). Ne lève pas ; rend l'issue, pour rendre la retenue d'une alerte que Telegram n'a pas reçue.
   */
  alerter(texte: string): Promise<IssueTelegram>;
  /**
   * L'e-mail d'aide au client après des fenêtres sans retour (`envoyerAideConnexion`, plan 2026-12-17, lot C), appelé à
   * chaque fenêtre qui n'a pas abouti (contact perdu, page quittée, restée sans issue, annulée : `ACTIONS_AIDE_CONNEXION`) :
   * c'est lui qui compte et décide. Au mieux : sa panne ne coûte que lui.
   */
  aideApresContactsPerdus(tenantId: string): Promise<void>;
  /**
   * La dernière étape de fenêtre de l'espace (`ETAPES_FENETRE`) sur `FENETRE_AIDE_CONNEXION_MS`, et son heure ; `null` sans
   * elle. Lue à chaque ouverture de la fenêtre de Meta : une ouverture encore en dernier n'a rien rendu (2026-12-21).
   */
  derniereEtapeFenetre(tenantId: string): Promise<{ action: string; at: Date; agent: string | null } | null>;
  /**
   * L'aide WhatsApp à la connexion (2026-12-22, `src/application/aide-connexion.ts`) : `proposee` dit si la page demande
   * son numéro au client (jamais une fois l'aide partie, ni dans l'espace d'aide), `laisser` et `retirer` écrivent son
   * choix. `null` : éteinte, la page ne demande rien. Le message, lui, part du worker.
   */
  aideWhatsApp: {
    proposee(tenantId: string): Promise<boolean>;
    laisser(tenantId: string, waId: string, langue: LangueAide): Promise<void>;
    retirer(tenantId: string): Promise<void>;
  } | null;

  // ----- La connexion par redirection, sur téléphone (plan 2026-12-21-redirection-mobile) -----

  /**
   * L'adresse de la boîte de dialogue de Meta pour un départ par redirection, l'état signé dedans (`adresseDeMeta`,
   * `signerEtat`, `src/http/embedded-signup-retour.ts`) ; `null` quand la redirection n'est pas configurée (pas de
   * secret, d'adresse de retour ou de configuration Meta).
   */
  lienRedirection(e: { tenantId: string; userId: string; viaLien: boolean; coexistence: boolean }): string | null;
}

/** Combien de fenêtres qui n'ont pas abouti, dans `FENETRE_AIDE_CONNEXION_MS`, avant l'e-mail d'aide au client. */
export const CONTACTS_PERDUS_AVANT_AIDE = 2;
/**
 * Sur combien de temps ces fenêtres se comptent : sept jours, et plus la demi-heure de la retenue de l'alerte. Un client qui
 * revient une heure et demie après son premier essai manqué n'était pas aidé (gp25r4, 2026-12-18 : un contact perdu à
 * 7 h 07, une page quittée à 8 h 37, sur un téléphone). L'e-mail reste unique par espace (son occasion en base).
 */
export const FENETRE_AIDE_CONNEXION_MS = 7 * 24 * 60 * 60_000;

export interface DepsAideConnexion {
  /** Les fenêtres qui n'ont pas abouti (`ACTIONS_AIDE_CONNEXION`) depuis `FENETRE_AIDE_CONNEXION_MS`, celle qui vient d'arriver comprise. */
  compter(tenantId: string): Promise<number>;
  /** L'espace a-t-il un numéro relié ? Alors l'aide n'a plus d'objet. */
  numeroRelie(tenantId: string): Promise<boolean>;
  /** L'aide WhatsApp tient-elle déjà cet espace (`TIENT_L_AIDE`) ? L'e-mail se tait : jamais les deux. */
  parWhatsApp(tenantId: string): Promise<boolean>;
  emettre: EmetteurEmails['emettre'];
  pages: { numero: string; support: string };
}

/**
 * L'AIDE AU CLIENT APRÈS DES FENÊTRES DE META SANS RETOUR (plan `2026-12-17-tunnel-fenetre-meta.md`, lot C) : Julien était
 * seul prévenu ; le client, sur son téléphone, recommençait cinq fois (pvksg2, 2026-12-17). À la deuxième fenêtre sans retour
 * en sept jours (`FENETRE_AIDE_CONNEXION_MS`), sans numéro relié, l'e-mail `aide_connexion` part aux admins, une fois par espace : l'occasion est la
 * réservation en base (`creerEmetteurEmails`), quel que soit le nombre de copies de l'API. Ne lève jamais.
 */
export async function envoyerAideConnexion(d: DepsAideConnexion, tenant: string): Promise<void> {
  try {
    if ((await d.compter(tenant)) < CONTACTS_PERDUS_AVANT_AIDE) return;
    if (await d.numeroRelie(tenant)) return;
    if (await d.parWhatsApp(tenant)) return;
    await emettreAideParEmail(d.emettre, d.pages, tenant);
  } catch (err) {
    journaliser('error', 'aide_connexion_impossible', { tenantId: tenant, err });
  }
}

/**
 * La retenue de l'alerte d'une fenêtre de Meta sans retour : une par espace et par demi-heure. Une fermeture par la croix
 * tombe aussi dans ce cas (essai 377 : Meta n'annonce rien), la retenue borne donc le bruit d'un client qui hésite.
 */
export const RETENUE_ALERTE_CONTACT_PERDU_MS = 30 * 60_000;

/**
 * LES FENÊTRES DE META SANS RETOUR, au journal de l'espace : le contact perdu (la page a reçu une réponse vide) et la page
 * quittée pendant que la fenêtre était ouverte (le code, s'il vient, n'a plus de page où arriver ; plan
 * `2026-12-17-page-quittee-alerte.md`, l'espace warxg3). Les deux comptent pour l'e-mail d'aide et pour ce que l'attente de
 * Claude dit ; une seule clé de retenue pour l'alerte.
 */
export const ACTIONS_SANS_RETOUR = ['numero.contact_perdu', 'numero.fenetre_quittee'] as const;

/**
 * CE QUE L'E-MAIL D'AIDE COMPTE (2026-12-21, l'espace azw1y0) : les fenêtres sans retour, plus celle restée sans issue et
 * celle fermée avant la fin. azw1y0 s'est arrêté au code QR de la coexistence après un contact perdu et une fenêtre muette :
 * le compte des seules fenêtres sans retour disait un, et l'aide n'est pas partie. `ACTIONS_SANS_RETOUR` reste à part : il
 * porte l'encadré de la page et ce que dit l'attente de Claude, qu'une annulation ne doit pas allumer.
 */
export const ACTIONS_AIDE_CONNEXION = [...ACTIONS_SANS_RETOUR, 'numero.fenetre_sans_issue', 'numero.fenetre_annulee'] as const;

/** Ce que l'alerte à Julien dit de la cause, par chemin. */
const CAUSE_SANS_RETOUR = {
  contact_perdu: 'Fenêtre de Meta sans retour',
  page_quittee: 'Page de connexion quittée pendant que la fenêtre de Meta était ouverte',
  sans_issue: 'Fenêtre de Meta restée sans issue (rouverte sans que la précédente ait rien rendu)',
} as const;
const SUITE_SANS_RETOUR = {
  contact_perdu: 'Le client voit « Reprendre la connexion » (fenêtre fermée par la croix, ou lien coupé par une page de Meta). ',
  page_quittee: 'Le code de Meta, s’il vient, n’a plus de page où arriver (téléphone qui passe dans WhatsApp Business, onglet '
    + 'fermé ou rechargé) ; rouvrir la fenêtre ne redemande que la confirmation. ',
  sans_issue: 'Ni code, ni annonce, ni page quittée : le client a laissé la fenêtre, ou changé d’onglet ou d’appareil '
    + '(onglet Connexions de /ops). ',
} as const;

/**
 * LA FENÊTRE DE META A RENDU SANS CODE ET SANS ANNONCE (`issueSansCode` = `contact_perdu`, console, 2026-12-15) : une page
 * de Meta a pu couper le lien entre la fenêtre et la console, ou le client l'a fermée par la croix. Rien de ce cas
 * n'arrivait chez nous : le 2026-12-15, la production n'avait aucune trace des échecs qu'un utilisateur de Claude Code
 * racontait. Désormais : une ligne de journal, une trace d'audit dans l'espace (qui dit le lien de Claude Code), et une
 * alerte à Julien, retenue une demi-heure par espace (`verrous`, partagés par les copies de l'API). Comme pour la fenêtre
 * du partenaire (`fenetreRefuseeParLaLigne`), seule une alerte que Telegram n'a pas reçue rend sa retenue, et une retenue
 * illisible n'éteint pas l'alerte. Ne lève jamais : la console n'attend rien de cette route.
 */
export async function signalerContactPerdu(
  deps: Pick<EmbeddedSignupRouteDeps, 'audit' | 'verrous' | 'alerter' | 'aideApresContactsPerdus'>,
  tenant: string,
  auteur: { auth?: { userId: string; viaLien?: true } },
): Promise<void> {
  journaliser('warn', 'fenetre_meta_sans_retour', { tenantId: tenant, viaLien: auteur.auth?.viaLien === true });
  await makeJournal(deps.audit)(tenant, auteur, 'numero.contact_perdu', { kind: 'tenant', id: tenant }, {});
  await suiteSansRetour(deps, tenant, auteur, 'contact_perdu');
}

/**
 * LA SUITE D'UNE FENÊTRE SANS RETOUR, une fois sa trace écrite : l'e-mail d'aide au client, puis l'alerte à Julien retenue
 * une demi-heure par espace, QUELLE QUE SOIT LA CAUSE (contact perdu ou page quittée : une seule clé). Ne lève jamais.
 */
async function suiteSansRetour(
  deps: Pick<EmbeddedSignupRouteDeps, 'verrous' | 'alerter' | 'aideApresContactsPerdus'>,
  tenant: string,
  auteur: { auth?: { userId: string; viaLien?: true } },
  cause: keyof typeof CAUSE_SANS_RETOUR,
): Promise<void> {
  const viaLien = auteur.auth?.viaLien === true;
  // L'aide au client (lot C du 2026-12-17), APRÈS la trace qu'elle compte, et avant la retenue de l'alerte, qui l'aurait sautée.
  await aiderSansLever(deps, tenant);
  let prise: Prise | null = null;
  try {
    prise = await deps.verrous.prendre([[`numero.contact-perdu:${tenant}`, RETENUE_ALERTE_CONTACT_PERDU_MS]]);
    if (prise === null) {
      journaliser('info', 'alerte_contact_perdu_retenue', { tenantId: tenant });
      return;
    }
  } catch (err) {
    journaliser('error', 'alerte_contact_perdu_retenue_illisible', { tenantId: tenant, err });
  }
  let issue: IssueTelegram = 'non_recue';
  try {
    issue = await deps.alerter(
      `${CAUSE_SANS_RETOUR[cause]} : espace ${tenant}, ${viaLien ? 'par le lien de Claude Code (/brancher)' : 'dans la console'}. `
      + SUITE_SANS_RETOUR[cause]
      + 'Si l’espace n’a toujours pas de numéro dans l’heure, le relancer. Plus d’alerte pour cet espace pendant 30 minutes.',
    );
  } catch (err) {
    journaliser('error', 'alerte_contact_perdu_impossible', { tenantId: tenant, err });
  }
  if (issue === 'non_recue' && prise !== null) {
    try {
      await deps.verrous.relacher(prise);
    } catch (err) {
      journaliser('error', 'alerte_contact_perdu_retenue_non_rendue', { tenantId: tenant, err });
    }
  }
}

/** Ce que la page de connexion signale (`ETAPES_PAGE`), lu strictement : une étape inconnue, ou un champ de trop, est refusé. */
export const corpsEtape = z.discriminatedUnion('etape', [
  z.object({ etape: z.literal('page_ouverte') }).strict(),
  z.object({
    etape: z.literal('fenetre_ouverte'), reprise: z.boolean(), coexistence: z.boolean(), parLaLigne: z.boolean(),
    // Le départ par redirection (téléphone, 2026-12-21) : absent, la fenêtre d'avant.
    redirection: z.boolean().optional(),
  }).strict(),
  z.object({ etape: z.literal('fenetre_annulee'), ecran: z.string().regex(ECRAN_META).optional() }).strict(),
  z.object({ etape: z.literal('fenetre_erreur'), code: z.string().regex(CODE_ERREUR_META) }).strict(),
  z.object({ etape: z.literal('fenetre_quittee') }).strict(),
  z.object({ etape: z.literal('fenetre_non_ouverte'), cause: z.enum(CAUSES_NON_OUVERTE) }).strict(),
]);

/** Le numéro laissé pour l'aide WhatsApp ; vide, le client le retire. */
export const corpsAide = z.object({ numero: z.string().trim().max(32), langue: z.enum(LANGUES_AIDE) }).strict();

/**
 * Le numéro du client, en chiffres. 🔴 L'indicatif est exigé (`+` ou `00`) : `612 345 678` saisi par un Espagnol se lirait
 * comme un mobile français, et le message partirait chez un inconnu.
 */
export function numeroDAide(saisi: string): string | null {
  const international = saisi.replace(/^00/, '+');
  if (!international.startsWith('+')) return null;
  const e164 = normalizePhone(international).e164;
  return e164 ? waIdOf(e164, null) : null;
}

/**
 * UNE ÉTAPE DE LA PAGE DE CONNEXION, AU JOURNAL DE L'ESPACE (lot 2 du parcours disséqué) : la page montrée, la fenêtre
 * ouverte, annulée ou fermée sur une erreur. La trace dit d'elle-même le lien de Claude Code (`via`). Ne lève jamais (`makeJournal`
 * est au mieux) : la page n'attend rien de cette route.
 * 🔴 La page quittée pendant la fenêtre est une fenêtre sans retour (2026-12-17, warxg3 : trois pages quittées, aucune
 * alerte, le client au support) : elle prend la suite du contact perdu, e-mail d'aide et alerte.
 */
export async function journaliserEtape(
  deps: Pick<EmbeddedSignupRouteDeps, 'audit' | 'verrous' | 'alerter' | 'aideApresContactsPerdus' | 'derniereEtapeFenetre'>,
  tenant: string,
  auteur: { auth?: { userId: string; viaLien?: true } },
  signal: SignalEtape,
): Promise<void> {
  const { etape, ...detail } = signal;
  // 🔴 LA FENÊTRE PRÉCÉDENTE N'A RIEN RENDU (2026-12-21, azw1y0) : à la réouverture, si la dernière étape de fenêtre est
  // encore une ouverture, ni code, ni annonce, ni page quittée ne sont venus. Rien d'autre ne pouvait le dire : un iPhone
  // qui change d'onglet ne décharge pas la page. Écrite AVANT la nouvelle ouverture, qu'elle précède dans la frise.
  if (etape === 'fenetre_ouverte') await fenetreSansIssue(deps, tenant, auteur);
  await makeJournal(deps.audit)(tenant, auteur, `numero.${etape}` as const, { kind: 'tenant', id: tenant }, detail);
  if (etape === 'fenetre_quittee') await suiteSansRetour(deps, tenant, auteur, 'page_quittee');
  // Fermée avant la fin (le code QR de la coexistence, le plus souvent) : elle compte pour l'aide, sans alerte à Julien.
  if (etape === 'fenetre_annulee') await aiderSansLever(deps, tenant);
}

/** La trace de la fenêtre restée sans issue, puis sa suite (aide et alerte). Ne lève jamais : la page n'attend rien. */
async function fenetreSansIssue(
  deps: Pick<EmbeddedSignupRouteDeps, 'audit' | 'verrous' | 'alerter' | 'aideApresContactsPerdus' | 'derniereEtapeFenetre'>,
  tenant: string,
  auteur: { auth?: { userId: string; viaLien?: true } },
): Promise<void> {
  let derniere: { action: string; at: Date; agent: string | null } | null;
  try {
    derniere = await deps.derniereEtapeFenetre(tenant);
  } catch (err) {
    journaliser('error', 'fenetre_sans_issue_illisible', { tenantId: tenant, err });
    return;
  }
  if (derniere?.action !== 'numero.fenetre_ouverte') return;
  // L'appareil de la fenêtre ABANDONNÉE : la ligne, elle, porte l'agent de la requête qui rouvre (relecture du lot).
  const appareil = appareilDe(derniere.agent);
  await makeJournal(deps.audit)(tenant, auteur, 'numero.fenetre_sans_issue', { kind: 'tenant', id: tenant }, {
    ouverteLe: derniere.at.toISOString(), ...(appareil !== null ? { appareil } : {}),
  });
  await suiteSansRetour(deps, tenant, auteur, 'sans_issue');
}

async function aiderSansLever(deps: Pick<EmbeddedSignupRouteDeps, 'aideApresContactsPerdus'>, tenant: string): Promise<void> {
  try {
    await deps.aideApresContactsPerdus(tenant);
  } catch (err) {
    journaliser('error', 'aide_connexion_impossible', { tenantId: tenant, err });
  }
}

/**
 * La durée du verrou de « Déconnecter le numéro » : relâché à la fin du geste, il ne sert d'échéance que si la copie qui
 * le tient meurt en route. Assez long pour une purge et trois appels à Meta, assez court pour qu'un geste interrompu se
 * rejoue sans attendre.
 */
export const DUREE_VERROU_DECONNEXION_MS = 5 * 60_000;

/** Le corps de « Déconnecter le numéro » : la confirmation, explicite. */
const CORPS_DECONNEXION = z.object({ confirme: z.literal(true) });

/**
 * Le corps de `POST /numero/code` (B10, livraison 8c-1, lu par son schéma, exporté pour la parité des champs) : l'appel
 * (VOICE, le défaut quand il est absent) ou le SMS, comme `request_number_code`. Un corps qui n'est pas un objet se lit
 * vide, donc VOICE, comme la lecture d'avant.
 */
export const corpsDemandeCode = z.object({ methode: z.enum(['VOICE', 'SMS']).optional() });

/**
 * Le corps de `POST /numero/activer` (B10, livraison 8c-1) : le code reçu, sans ses blancs, quand le numéro en attend un
 * (`activate_number`). 🔴 Ce qui n'est pas un texte non vide compte pour absent, et jamais pour un refus (`.catch`),
 * comme la lecture d'avant : un numéro déjà vérifié s'active sans code.
 */
export const corpsActivation = z.object({ code: z.string().trim().min(1).optional().catch(undefined) });

/** Ce que dit un échec, par raison : rien de technique, et ce qu'il faut faire. */
const MESSAGE_ECHEC_DECONNEXION: Record<'purge' | 'detachement' | 'deja_detache', string> = {
  purge: 'L’effacement des conversations a échoué : le numéro est toujours connecté. Recommencez dans un instant.',
  detachement: 'Le numéro n’a pas pu être détaché : il est toujours connecté, mais Meta a peut-être déjà été prévenu. Recommencez dans un instant.',
  deja_detache: 'Cet espace n’a plus de numéro : la déconnexion a déjà eu lieu.',
};

/**
 * La trace d'une connexion réussie au journal de l'espace, la même pour la fenêtre (`/complete`) et la redirection : le
 * compte relié sans numéro, ou le numéro connecté avec son compte, ses avertissements, la coexistence et la ligne.
 */
function traceurDeConnexion(
  journal: Journal, tenant: string, auteur: { auth?: { userId: string; viaLien?: true } }, parLaLigne: boolean, redirection = false,
): TracerConnexionNumero {
  const parRedirection = redirection ? { redirection: true } : {};
  return async (trace) => {
    if (trace.action === 'compte.relie_sans_numero') {
      await journal(tenant, auteur, trace.action, { kind: 'waba', id: trace.wabaId }, { avertissements: trace.avertissements, parLaLigne, ...parRedirection });
      return;
    }
    if (trace.action === 'numero.connecte') {
      await journal(tenant, auteur, trace.action, { kind: 'phone_number', id: trace.phoneNumberId }, {
        wabaId: trace.wabaId,
        avertissements: trace.avertissements,
        coexistence: trace.coexistence,
        ...(trace.ancienNumero !== undefined ? { ancienNumero: trace.ancienNumero } : {}),
        parLaLigne,
        ...parRedirection,
      });
    }
  };
}

/**
 * LA CONNEXION AU RETOUR DE META, PAR REDIRECTION (téléphone, 2026-12-21) : le chemin de `/complete` (`connecterNumero`),
 * avec l'adresse de retour à redonner à l'échange du code, sans ligne de crédit (sa fenêtre est celle du partenaire, que
 * la console n'envoie jamais par ici). L'échec se trace comme celui de la fenêtre, marqué `redirection`.
 */
export async function connecterParRedirection(
  deps: EmbeddedSignupRouteDeps, tenant: string, auteur: { auth: { userId: string; viaLien?: true } }, code: string, adresseRetour: string,
  coexistence = false,
): Promise<IssueTerminer> {
  const journal = makeJournal(deps.audit);
  const echec = (statut: number, cause?: CauseRefusConnexion) =>
    journal(tenant, auteur, 'numero.connexion_echouee', { kind: 'tenant', id: tenant }, { statut, parLaLigne: false, redirection: true, ...(cause ? { cause } : {}) });
  let r: Awaited<ReturnType<typeof connecterNumero>>;
  try {
    // 🔴 En coexistence, l'événement de fin que la fenêtre aurait annoncé (relecture du lot) : sans lui, tout reposerait sur
    // `is_on_biz_app`, que Meta peut rendre faux ou muet juste après l'inscription, et un `/register` interdit serait tenté.
    // Le départ par la carte qui garde l'application ne mène qu'à la fenêtre de la coexistence.
    r = await connecterNumero(deps, {
      tenantId: tenant, code, redirectUri: adresseRetour, ...(coexistence ? { evenement: EVENEMENT_COEXISTENCE } : {}),
    }, traceurDeConnexion(journal, tenant, auteur, false, true));
  } catch (err) {
    await echec(500);
    throw err;
  }
  if (!r.ok) {
    // Un retour rejoué (page rechargée, lien rouvert) présente un code déjà échangé : si l'espace a son numéro, c'est que
    // le premier passage l'a relié, et la console le dit au lieu d'un échec (relecture du lot).
    if (r.cause === 'echange_code' && (await deps.numeroDuTenant(tenant).catch(() => null)) !== null) {
      return { ok: true, connected: true, aActiver: false };
    }
    await echec(r.statut, r.cause);
    return { ok: false, cause: r.cause ?? null };
  }
  if (!r.connected) return { ok: true, connected: false };
  return { ok: true, connected: true, aActiver: r.aActiver === true };
}

/** Le client a quitté le parcours chez Meta, revenu par la redirection : la trace d'une fenêtre fermée, et l'aide. */
export async function annuleeParRedirection(
  deps: Pick<EmbeddedSignupRouteDeps, 'audit' | 'aideApresContactsPerdus'>,
  tenant: string, auteur: { auth: { userId: string; viaLien?: true } }, raison: string | null,
): Promise<void> {
  await makeJournal(deps.audit)(tenant, auteur, 'numero.fenetre_annulee', { kind: 'tenant', id: tenant }, {
    redirection: true, ...(raison !== null ? { raison } : {}),
  });
  await aiderSansLever(deps, tenant);
}

/** Ce que délier, relier et déconnecter demandent : les fonctions du câblage de l'inscription, et le journal. */
export type DepsGestesNumero = Pick<EmbeddedSignupRouteDeps, 'delierNumero' | 'relierNumero' | 'bilanDeconnexion' | 'deconnecterNumero' | 'verrous'>
  & { audit: AuditSink };
const AUCUN_NUMERO = 'aucun numéro rattaché à cet espace';

/**
 * Délie le numéro de l'espace (interrupteur « Numéro WhatsApp » de l'Accueil, éteint), par la MÊME fonction pour l'Accueil
 * et le oui d'un déliement préparé par Claude (B10, livraison 6d) : aucun envoi ne part (`NumeroDelieError`), les
 * campagnes WhatsApp en cours ou programmées passent en pause `numero_delie`, et les messages reçus ne sont plus
 * enregistrés. Rien n'est touché chez Meta ni supprimé chez nous : « Relier » se fait d'un clic.
 */
export async function delierLeNumero(
  deps: Pick<DepsGestesNumero, 'delierNumero' | 'audit'>, tenant: string, auteur: { auth?: { userId: string } },
): Promise<Issue<{ delieLe: string; campagnesEnPause: number }>> {
  const r = await deps.delierNumero(tenant);
  if (r === null) return refus(404, AUCUN_NUMERO);
  // L'identifiant de l'espace en cible : délier porte sur tous ses numéros, et le numéro affiché est une donnée
  // personnelle que ce journal, jamais purgé, n'a pas à porter.
  await makeJournal(deps.audit)(tenant, auteur, 'numero.delie', { kind: 'tenant', id: tenant }, { campagnesEnPause: r.campagnesEnPause });
  return { ok: true, valeur: r };
}

/**
 * Relie le numéro, par la MÊME fonction pour l'Accueil et le oui (B10, livraison 6d). Les campagnes mises en pause par
 * « Délier » repartent : `running` pour celles qui tournaient (reprises par le balayage), `scheduled` pour les programmées.
 */
export async function relierLeNumero(
  deps: Pick<DepsGestesNumero, 'relierNumero' | 'audit'>, tenant: string, auteur: { auth?: { userId: string } },
): Promise<Issue<{ campagnesReprises: number; campagnesReprogrammees: number }>> {
  const r = await deps.relierNumero(tenant);
  if (r === null) return refus(404, AUCUN_NUMERO);
  // Une coexistence coupée par Meta ne se relie pas d'un clic : la marche à suivre, à l'Accueil comme chez Claude.
  if (r === 'coexistence_coupee') return refus(409, MESSAGE_COEXISTENCE_COUPEE, { cause: 'coexistence_coupee' });
  await makeJournal(deps.audit)(tenant, auteur, 'numero.relie', { kind: 'tenant', id: tenant }, { ...r });
  return { ok: true, valeur: r };
}

/**
 * « Déconnecter le numéro », par la MÊME fonction pour l'Accueil et le oui (B10, livraison 6d), sous le MÊME verrou : le
 * numéro quitte l'espace pour de bon. 🔴 Un échec rend 409 avec les étapes jouées, jamais une panne : avant le détachement,
 * rien n'est perdu que les conversations déjà effacées, et le geste se rejoue. `attendu` : le numéro que le oui a montré ;
 * 🔴 un AUTRE numéro rattaché depuis (une reprise après une coupure, l'espace ayant connecté un nouveau numéro) n'est JAMAIS
 * déconnecté : celui qui a été montré est parti, la fonction le dit comme une absence de numéro.
 */
export async function deconnecterLeNumero(
  deps: Pick<DepsGestesNumero, 'bilanDeconnexion' | 'deconnecterNumero' | 'verrous' | 'audit'>, tenant: string, auteur: { auth?: { userId: string } },
  attendu?: { phoneNumberId: string; rattacheLe: string },
): Promise<Issue<{ conversations: number; campagnesArretees: number; etapes: IssueDeconnexion['etapes'] }>> {
  const prise = await deps.verrous.prendre([[`numero.deconnecter:${tenant}`, DUREE_VERROU_DECONNEXION_MS]]);
  if (prise === null) return refus(409, 'Une déconnexion du numéro est déjà en cours pour cet espace.', { cause: 'en_cours' });
  try {
    const b = await deps.bilanDeconnexion(tenant);
    if (b === null) return refus(404, AUCUN_NUMERO);
    if (attendu && (b.phoneNumberId !== attendu.phoneNumberId || b.rattacheLe !== attendu.rattacheLe)) return refus(404, AUCUN_NUMERO);
    const r = await deps.deconnecterNumero(tenant, b);
    // Les identifiants Meta seulement : le numéro affiché est une donnée personnelle, et ce journal n'est jamais purgé.
    await makeJournal(deps.audit)(tenant, auteur, 'numero.deconnecte', { kind: 'tenant', id: tenant }, {
      phoneNumberId: b.phoneNumberId, wabaId: b.wabaId, fait: r.fait, etapes: r.etapes.map((e) => `${e.etape}:${e.etat}`),
    });
    if (!r.fait) return refus(409, MESSAGE_ECHEC_DECONNEXION[r.raison], { cause: r.raison, etapes: r.etapes });
    return { ok: true, valeur: { conversations: r.conversations, campagnesArretees: r.campagnesArretees, etapes: r.etapes } };
  } finally {
    // Au mieux : un verrou qui ne se relâche pas expire seul (`DUREE_VERROU_DECONNEXION_MS`), et une déconnexion FAITE ne
    // doit jamais revenir en panne pour lui (la route rendrait un 500, le oui une « interruption » à reprendre).
    await deps.verrous.relacher(prise).catch((err: unknown) => {
      journaliser('error', 'deconnexion_verrou_non_relache', { tenantId: tenant, err: err instanceof Error ? err.message : String(err) });
    });
  }
}

/**
 * Embedded Signup (Tech Provider), admin. Quatre routes :
 *  - GET  /embedded-signup/config   : de quoi le front lance la popup (appId + configId publics, pas de secret).
 *  - POST /embedded-signup/complete : reçoit { code, wabaId, phoneNumberId } de la popup (code TTL 30 s),
 *    échange le code contre un business token, rattache WABA et numéro à l'espace, abonne les webhooks, register
 *    un numéro neuf (jamais un numéro déjà CONNECTED, non vérifié ni en coexistence), stocke le token chiffré, et
 *    offre le crédit de bienvenue si Meta dit le numéro vérifié ou dans l'application WhatsApp Business : jamais sur
 *    l'événement de la fenêtre seul, que le corps porte. Les étapes non bloquantes qui échouent remontent en
 *    `warnings`.
 *  - POST /numero/code              : Meta envoie le code de vérification du numéro (appel par défaut, ou SMS).
 *  - POST /numero/activer           : vérifie le code s'il le faut (le crédit de bienvenue part alors), puis
 *    enregistre le numéro sur la Cloud API.
 * Les deux dernières existent parce que la fenêtre Meta peut se terminer sur un numéro non vérifié.
 */
export function registerEmbeddedSignup(
  app: FastifyInstance,
  deps: EmbeddedSignupRouteDeps,
  /**
   * La garde des quatre routes de la connexion : `adminOuLien`, la session d'admin OU le lien que donne Claude Code
   * (lot 3c). « Délier » et « relier » ne sont pas de la connexion : elles restent sur `gardeAdmin`.
   */
  garde: Guard,
  gardeAdmin: Guard,
  limiteCouteuse?: PreHandler,
): void {
  const journal = makeJournal(deps.audit);
  const opts = { preHandler: garde };
  const optsAdmin = { preHandler: gardeAdmin };
  // Les deux routes d'activation appellent Meta sur un quota étroit : elles portent la limite coûteuse, comme
  // l'import ou l'aperçu de site.
  const couteux = gardeEtendue(garde, limiteCouteuse);
  /**
   * L'enregistrement refusé après la fenêtre de Meta (lot 2 du parcours disséqué) : son statut et la cause du refus, en
   * liste fermée (`CAUSES_REFUS_CONNEXION`), jamais le message, qui peut reprendre ce que le corps disait. Une panne (500)
   * n'a pas de cause. Au mieux (`makeJournal`) : il ne remplace jamais l'erreur de la connexion.
   */
  const journalEchec = (
    tenant: string, req: { auth?: { userId: string; viaLien?: true } }, statut: number, parLaLigne: boolean, cause?: CauseRefusConnexion,
  ): Promise<void> =>
    journal(tenant, req, 'numero.connexion_echouee', { kind: 'tenant', id: tenant }, { statut, parLaLigne, ...(cause ? { cause } : {}) });

  app.get('/tenants/:tenantId/embedded-signup/config', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const enabled = deps.configId !== '' && deps.appId !== '';
    // La solution du partenaire : seulement à l'espace que sa règle désigne (lot E du Crédit WhatsApp).
    const solutionId = enabled ? await deps.solutionDuPartenaire(tenant) : null;
    // Facultative : illisible, la page se passe du champ, la connexion n'en dépend jamais.
    const aideWhatsApp = enabled && deps.aideWhatsApp !== null && await deps.aideWhatsApp.proposee(tenant).catch((err: unknown) => {
      journaliser('error', 'aide_whatsapp_illisible', { tenantId: tenant, err });
      return false;
    });
    return reply.code(200).send({ enabled, appId: deps.appId, configId: deps.configId, graphVersion: deps.graphVersion, solutionId, aideWhatsApp });
  });

  /**
   * Le numéro WhatsApp que le client laisse, s'il le veut, pour être aidé si la connexion bloque (2026-12-22), même garde
   * que la connexion : la console ou le lien de Claude Code. Vide, il le retire. 400 sans indicatif, 503 aide éteinte.
   */
  app.post('/tenants/:tenantId/embedded-signup/aide', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    if (deps.aideWhatsApp === null) return reply.code(503).send({ error: 'aide par WhatsApp non configurée' });
    const lu = corpsAide.safeParse(req.body);
    if (!lu.success) return reply.code(400).send({ error: 'numero et langue requis' });
    if (lu.data.numero === '') {
      await deps.aideWhatsApp.retirer(tenant);
      return reply.code(204).send();
    }
    const waId = numeroDAide(lu.data.numero);
    if (waId === null) return reply.code(400).send({ error: 'numéro invalide : indicatif du pays compris, par exemple +33 6 12 34 56 78' });
    await deps.aideWhatsApp.laisser(tenant, waId, lu.data.langue);
    return reply.code(204).send();
  });

  /**
   * La fenêtre de Meta a rendu sans code et sans annonce (`signalerContactPerdu`) : la console le signale, sans corps et
   * sans attendre la réponse. Même garde que la connexion : la console ou le lien de Claude Code.
   */
  app.post('/tenants/:tenantId/embedded-signup/contact-perdu', opts, async (req, reply) => {
    await signalerContactPerdu(deps, espaceVerifie(req), req);
    return reply.code(204).send();
  });

  /**
   * Une étape de la page de connexion (`journaliserEtape`), même garde que la connexion : la console ou le lien de Claude
   * Code. 400 sur une étape inconnue, 204 sinon.
   */
  app.post('/tenants/:tenantId/embedded-signup/etape', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const lu = corpsEtape.safeParse(req.body);
    if (!lu.success) return reply.code(400).send({ error: `étape invalide (${ETAPES_PAGE.join(', ')})` });
    await journaliserEtape(deps, tenant, req, lu.data);
    return reply.code(204).send();
  });

  /**
   * Le départ par redirection (téléphone, 2026-12-21) : l'adresse de Meta où la console envoie l'onglet, l'espace et le
   * membre signés dedans. 503 quand la redirection n'est pas configurée : la console garde alors la fenêtre.
   * 🔴 Session d'admin SEULE (`optsAdmin`), pas le lien de Claude Code : Meta renvoie le client sur `/connecter-whatsapp`,
   * que la page du lien ne peut pas suivre (`tests/scope-tenant.test.ts`, `ROUTES_DU_LIEN`).
   */
  app.get('/tenants/:tenantId/embedded-signup/lien', optsAdmin, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const userId = req.auth?.userId;
    if (!userId) return reply.code(401).send({ error: 'session requise' });
    const coexistence = (req.query as { coexistence?: unknown } | undefined)?.coexistence === '1';
    const url = deps.lienRedirection({ tenantId: tenant, userId, viaLien: req.auth?.viaLien === true, coexistence });
    if (url === null) return reply.code(503).send({ error: 'connexion par redirection non configurée' });
    return reply.code(200).send({ url });
  });

  app.post('/tenants/:tenantId/embedded-signup/complete', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    if (deps.configId === '') return reply.code(503).send({ error: 'Embedded Signup non configuré (META_ES_CONFIG_ID)' });
    const b = (req.body ?? {}) as { code?: unknown; wabaId?: unknown; phoneNumberId?: unknown; evenement?: unknown; parLaLigne?: unknown };
    if (!nonEmpty(b.code)) return reply.code(400).send({ error: 'code requis' });
    // Ce que le corps DIT de la fenêtre : la trace d'audit le garde, le droit se relit au serveur (`connexionParLaLigne`).
    const parLaLigne = b.parLaLigne === true;
    // Le compte et le numéro tels que le corps les dit : `fenetreRefuseeParLaLigne` ne les reprend que s'ils ont la forme
    // d'un identifiant de Meta.
    const wabaDuCorps = nonEmpty(b.wabaId) ? b.wabaId.trim() : null;
    const numeroDuCorps = nonEmpty(b.phoneNumberId) ? b.phoneNumberId.trim() : null;
    let r: Awaited<ReturnType<typeof connecterNumero>>;
    try {
      r = await connecterNumero(deps, {
        tenantId: tenant,
        code: b.code.trim(),
        ...(wabaDuCorps !== null ? { wabaId: wabaDuCorps } : {}),
        ...(numeroDuCorps !== null ? { phoneNumberId: numeroDuCorps } : {}),
        ...(typeof b.evenement === 'string' ? { evenement: b.evenement } : {}),
      }, traceurDeConnexion(journal, tenant, req, parLaLigne));
    } catch (err) {
      // Une erreur en route (le rattachement, le jeton, la trace) : la fenêtre du partenaire a fini chez Meta, le compte est
      // peut-être partagé avec lui et relié à moitié chez nous (relecture du lot E5, jaune 7). Julien est alerté, le numéro
      // rattaché attend sa ligne s'il est à poser (relecture du lot E6, jaune 1), l'erreur remonte telle quelle.
      await journalEchec(tenant, req, 500, parLaLigne);
      if (parLaLigne) await deps.fenetreRefusee(tenant, { statut: 500, wabaId: wabaDuCorps, phoneNumberId: numeroDuCorps });
      throw err;
    }
    if (!r.ok) {
      await journalEchec(tenant, req, r.statut, parLaLigne, r.cause);
      // La fenêtre du partenaire a fini chez Meta : le compte est peut-être déjà partagé avec lui, même refusé ici (relecture
      // du lot E, jaune 1). Julien est alerté ; la réponse d'erreur part de toute façon, avec son message.
      if (parLaLigne) {
        // La cause, au journal du serveur seulement, que l'alerte cite (relecture du lot E7, jaune 5) : le message peut
        // reprendre le compte du corps, il ne part jamais dans l'alerte.
        journaliser('warn', 'fenetre_partenaire_refusee', { tenantId: tenant, statut: r.statut, error: r.error });
        await deps.fenetreRefusee(tenant, { statut: r.statut, wabaId: wabaDuCorps, phoneNumberId: numeroDuCorps });
      }
      return reply.code(r.statut).send({ error: r.error });
    }
    // Une connexion par la fenêtre du partenaire (lot E du Crédit WhatsApp) : le compte est partagé avec lui. Le numéro est
    // marqué, Julien pose la ligne et demande au partenaire d'attacher la sienne. Le droit se relit au serveur.
    if (parLaLigne) {
      await deps.connexionParLaLigne(tenant, {
        wabaId: r.wabaId,
        phoneNumberId: r.connected ? r.phoneNumberId : null,
        numero: r.connected ? (r.displayPhoneNumber ?? null) : null,
        coexistence: r.connected && r.coexistence === true,
      });
    }
    if (!r.connected) {
      return reply.code(200).send({ connected: false, sansNumero: true, wabaId: r.wabaId, warnings: r.warnings });
    }
    return reply.code(200).send({
      connected: true,
      wabaId: r.wabaId,
      phoneNumberId: r.phoneNumberId,
      displayPhoneNumber: r.displayPhoneNumber,
      ...(r.aActiver ? { aActiver: true } : {}),
      // Seulement quand c'est vrai : la réponse d'un rattachement ordinaire reste celle d'avant la coexistence.
      ...(r.coexistence ? { coexistence: true } : {}),
      ...(r.warnings.length > 0 ? { warnings: r.warnings } : {}),
    });
  });

  /**
   * Demande à Meta d'envoyer le code de vérification du numéro de l'espace. Elle lit l'état avant d'agir : Meta
   * refuse une demande sur un numéro déjà vérifié (136024), et chaque refus consomme une des dix requêtes.
   */
  app.post('/tenants/:tenantId/numero/code', couteux, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const lu = corpsDemandeCode.safeParse(objetOuNull(req.body) ?? {});
    if (!lu.success) return reply.code(400).send({ error: "methode invalide ('VOICE' ou 'SMS')" });
    // VOICE par défaut : Meta déconseille le SMS sur un numéro VoIP, et un numéro qui ne reçoit pas de SMS
    // laisserait le client sans recours. Le SMS reste offert, c'est lui qui sait ce qu'est son numéro.
    const methode = lu.data.methode ?? 'VOICE';
    const r = await demanderCodeNumero(deps, { tenantId: tenant, methode });
    if (!r.ok) return reply.code(r.statut).send({ error: r.error });
    return reply.code(200).send({ envoye: true, methode: r.methode });
  });

  /**
   * Active le numéro : vérifie le code s'il le faut, puis l'enregistre sur la Cloud API. Aucune relance
   * automatique : un échec laisse le numéro « à activer », et une répétition invisible consommerait le quota.
   */
  app.post('/tenants/:tenantId/numero/activer', couteux, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const code = corpsActivation.safeParse(objetOuNull(req.body) ?? {}).data?.code;
    const r = await activerNumero(deps, {
      tenantId: tenant,
      ...(code !== undefined ? { code } : {}),
    }, async (trace) => {
      if (trace.action === 'numero.active') {
        await journal(tenant, req, trace.action, { kind: 'phone_number', id: trace.phoneNumberId }, {
          verificationFaite: trace.verificationFaite,
        });
      }
    });
    if (!r.ok) return reply.code(r.statut).send({ error: r.error });
    return reply.code(200).send({ actif: true, ...(r.deja ? { deja: true } : {}) });
  });

  /**
   * Délie le numéro de l'espace (interrupteur « Numéro WhatsApp » de l'Accueil, éteint) : aucun envoi ne part
   * (`NumeroDelieError`), les campagnes WhatsApp en cours ou programmées passent en pause `numero_delie`, et les
   * messages reçus ne sont plus enregistrés. Rien n'est touché chez Meta ni supprimé chez nous : « Relier » se
   * fait d'un clic. Admin seulement (`g.admin`).
   */
  app.post('/tenants/:tenantId/numero/delier', optsAdmin, async (req, reply) => {
    const r = await delierLeNumero(deps, espaceVerifie(req), req);
    return r.ok ? reply.code(200).send({ delie: true, ...r.valeur }) : reply.code(r.statut).send(corpsDuRefus(r));
  });

  /**
   * Relie le numéro, sans confirmation (éteindre se confirme, rallumer non). Les campagnes mises en pause par
   * « Délier » repartent : `running` pour celles qui tournaient (reprises par le balayage), `scheduled` pour les
   * programmées.
   */
  app.post('/tenants/:tenantId/numero/relier', optsAdmin, async (req, reply) => {
    const r = await relierLeNumero(deps, espaceVerifie(req), req);
    return r.ok ? reply.code(200).send({ relie: true, ...r.valeur }) : reply.code(r.statut).send(corpsDuRefus(r));
  });

  /**
   * Le bilan que la confirmation de « Déconnecter le numéro » affiche : ce qui sera effacé, arrêté, perdu. Lecture seule.
   */
  app.get('/tenants/:tenantId/numero/deconnexion', optsAdmin, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const b = await deps.bilanDeconnexion(tenant);
    if (b === null) return reply.code(404).send({ error: AUCUN_NUMERO });
    return reply.code(200).send(b);
  });

  /**
   * « Déconnecter le numéro » : le numéro quitte l'espace pour de bon (plan
   * `docs/superpowers/plans/2026-10-10-deconnecter-le-numero.md`). Les conversations sont effacées, l'agent de Meta
   * éteint et notre app désabonnée du compte WhatsApp (sauf objet partagé ou jeton global), un numéro fourni sorti et son
   * abonnement arrêté en fin de période, puis le numéro, son compte et son jeton oubliés : l'espace peut en connecter un
   * autre. Admin seulement, et `{ confirme: true }` exigé : un appel nu ne détache rien.
   *
   * 🔴 Un échec rend 409 avec les étapes jouées, jamais 5xx (Cloudflare remplacerait le corps par sa page) : avant le
   * détachement, rien n'est perdu que les conversations déjà effacées, et le geste se rejoue.
   */
  app.post('/tenants/:tenantId/numero/deconnecter', optsAdmin, async (req, reply) => {
    const tenant = espaceVerifie(req);
    if (!CORPS_DECONNEXION.safeParse(req.body).success) {
      return reply.code(400).send({ error: 'confirmation requise : { "confirme": true }' });
    }
    const r = await deconnecterLeNumero(deps, tenant, req);
    return r.ok ? reply.code(200).send({ deconnecte: true, ...r.valeur }) : reply.code(r.statut).send(corpsDuRefus(r));
  });
}
