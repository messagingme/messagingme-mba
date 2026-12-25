import { ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import { MODES_NUMERO, prixDuNumero, type PrixNumero } from '../../web/lib/partage/parcours-numero';
import type { AnnotationsMcp, AppelantMcp, DepsMcp, OutilMcp, PersonneMcp } from './outils';
import { RefusOutil, refusDuPlafond, valeurOuRefus } from './saisie';
import type { Issue } from '../lib/issue';
import type { EtatConnexion } from '../otp/etat-connexion';
import type { EtatDeLEspace } from '../stripe/abonnements.pg';
import { LISTES } from './ecran';
import {
  DELAI_ATTENTE_MS, type AccompagnementConnexionNumeroMcp, type DemandeurDuLien,
} from './connexion-numero';
import { LIGNE_DE_CREDIT_AVANT_LE_LIEN } from './vente';
import { prixLisible, TARIFS_HT, type Devise } from '../../web/lib/partage/devises';

export { DELAI_ATTENTE_MS, PAS_ATTENTE_MS } from './connexion-numero';

/**
 * LES OUTILS DE LA CONNEXION DU NUMÉRO (lot 3c, livraison A, spec `docs/superpowers/specs/2026-10-06-lien-attente-abonnement-design.md`).
 *
 * Le client ne passe jamais par la console (décision de Julien du 2026-10-06) : `start_whatsapp_connection` lui donne
 * un lien qui ouvre la page de connexion du numéro de SON espace, sans écran de connexion, pendant une heure ;
 * `watch_whatsapp_connection` attend le prochain changement (numéro attribué, code capté, numéro connecté) et rend le
 * code pour que Claude l'affiche dans le terminal.
 *
 * 🔴 Les deux exigent une PERSONNE : le lien agit en son nom (la garde relit à chaque appel qu'elle est encore admin),
 * et l'attente rend un code de vérification. Invisibles derrière une clé d'API.
 */
export interface DepsNumeroMcp {
  /** Le parcours de connexion : démarrage, attente et consignes forment désormais une seule capacité. */
  connexion: AccompagnementConnexionNumeroMcp;
  /** L'état courant sert aussi à la lecture de l'abonnement. */
  etat(tenantId: string): Promise<EtatConnexion>;
  ouvrirPortail(tenantId: string, payeur: string): Promise<Issue<{ url: string }>>;
  abonnement(tenantId: string): Promise<EtatDeLEspace | null>;
  ouvrirAbonnement(tenantId: string, payeur: string): Promise<Issue<{ url: string }>>;
  /** `devise` : celle du prix du numéro après le Pro, lue seulement quand une fin est prévue. */
  suiteDuPro(tenantId: string): Promise<{ finPrevueLe: Date | null; rendreNumero: boolean; devise?: Devise } | null>;
  rendreLeNumero(tenantId: string, rendre: boolean): Promise<boolean>;
}

const jour = (d: Date | null): string | null => (d === null ? null : d.toISOString().slice(0, 10));
/** Le prix du numéro fourni, dans la devise de l'espace : « 3,50 € HT par mois ». */
const prixParMois = (devise: Devise = 'eur'): string => `${prixLisible(TARIFS_HT[devise].numero.mois, devise, 'fr')} HT par mois`;
const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);

/**
 * Le rappel que porte chaque réponse d'outil MCP de l'espace (lot 4) : en retard, la date de la coupure ; suspendu, la
 * coupure et, si le numéro est gardé, sa libération. Rien dans les autres états. `src/mcp/serveur.ts` l'ajoute.
 */
export function rappelDeLAbonnement(a: EtatDeLEspace | null, sansVente = false): string | null {
  if (a === null) return null;
  // Sans vente (un client d'OpenAI, `src/mcp/vente.ts`) : le règlement se fait dans la console, sans outil ni lien.
  const regler = sansVente ? 'Le règlement se fait dans la console Messaging Me.' : 'resubscribe_number donne le lien pour régler.';
  if (a.etat === 'en_retard') {
    // Sans date de coupure, rien ne sera coupé (un autre numéro que le numéro fourni envoie) : aucune date inventée.
    return a.coupureLe === null
      ? `Rappel : le renouvellement de l’abonnement du numéro WhatsApp fourni a échoué. ${regler}`
      : `Rappel : le renouvellement de l’abonnement du numéro WhatsApp a échoué. Sans paiement, ses envois seront coupés le ${jour(a.coupureLe)}. `
        + regler;
  }
  if (a.etat === 'suspendu') {
    return a.finiLe !== null
      ? `Les envois du numéro WhatsApp sont coupés : son abonnement est terminé. Sans réabonnement, le numéro sera libéré le ${jour(a.liberationLe)}. `
        + (sansVente ? 'Le réabonnement au même numéro se fait dans la console Messaging Me.' : 'resubscribe_number donne le lien pour se réabonner au même numéro.')
      : `Les envois du numéro WhatsApp sont coupés : son abonnement est impayé. ${regler}`;
  }
  return null;
}

/**
 * Le rappel de la suite du numéro à la fin prévue du Pro (lot 6, B2b, décision de Julien : la console, Claude et un
 * e-mail l'annoncent). Rien tant que le Pro court sans fin, ni sans numéro fourni (`null`).
 */
export function rappelDeLaSuiteDuPro(s: { finPrevueLe: Date | null; rendreNumero: boolean; devise?: Devise } | null): string | null {
  if (s === null || s.finPrevueLe === null) return null;
  return s.rendreNumero
    ? `Rappel : la formule Pro de l’espace se termine le ${jour(s.finPrevueLe)}, et le numéro WhatsApp fourni sera alors rendu (ses `
      + 'envois coupés, puis libéré 7 jours après). return_number_at_plan_end avec rendre = false le garde.'
    : `Rappel : la formule Pro de l’espace se termine le ${jour(s.finPrevueLe)}. Le numéro WhatsApp fourni passera alors à ${prixParMois(s.devise)} `
      + 'sur la même carte ; return_number_at_plan_end avec rendre = true le rend à la place.';
}

/** La forme d'une empreinte (`empreinteEtat`) : seize chiffres hexadécimaux. */
const EMPREINTE_RE = /^[0-9a-f]{16}$/;

/** Une écriture est toujours `destructiveHint: true` (règle du répertoire de Claude, voir `AnnotationsMcp`). */
const ecriture = (title: string, idempotentHint: boolean): AnnotationsMcp =>
  ({ title, readOnlyHint: false, destructiveHint: true, idempotentHint, openWorldHint: false });

function signataire(personne: PersonneMcp | null): string {
  if (personne === null) throw new RefusOutil('connexion OAuth requise : cet outil agit au nom d’une personne', 'forbidden');
  return personne.userId;
}

/**
 * Les paramètres que les deux outils ont annoncés et n'annoncent plus : c'est la page qui pose les questions. Ignorés sans
 * danger : le lien est le même avec ou sans eux. 🔴 Un refus bloquerait la connexion à CHAQUE appel d'une IA qui garde
 * l'ancienne liste (ChatGPT, Muse), jusqu'à ce que la personne la débranche et la rebranche. `filiere` seule est encore lue,
 * pour un QR code déjà préparé (`lienDuServeur`).
 */
const CLES_HERITEES = ['mode', 'filiere', 'numero'] as const;

/**
 * Ce que le lien dit de qui l'a demandé. `sansVente` : un client d'OpenAI, à qui rien ne se vend, et l'espace d'une agence ou
 * de son marchand, à qui le serveur refuse un numéro fourni (`agenceRefuse`) : la page n'en pose pas la question.
 */
async function demandeurDuLien(deps: DepsMcp, tenantId: string, appelant: AppelantMcp | undefined): Promise<DemandeurDuLien> {
  return {
    ia: appelant?.ia ?? null,
    sansVente: appelant?.sansVente === true || (await deps.offres.offreDe(tenantId)).agence != null,
  };
}

const PRIX_DIT: Record<PrixNumero, (parMois: string) => string> = {
  inclus: () => 'inclus en formule Pro',
  essai: (parMois) => `${parMois}, déduits de la première facture de formule Pro, non remboursés sans formule Pro au bout de l’essai (essai en cours)`,
  payant: (parMois) => parMois,
};

export const OUTILS_NUMERO: OutilMcp[] = [
  {
    ...ficheOutilMcp('return_number_at_plan_end'),
    fonction: null,
    description:
      'Chooses what becomes of the provided WhatsApp number at the END of the workspace\'s Pro plan: rendre = true '
      + 'gives it back (its sends are cut when Pro ends, then it is released 7 days later); rendre = false keeps it, '
      + 'billed monthly on the same card as Pro (its price: get_number_subscription). Reversible while Pro runs; refused without a running Pro. '
      + 'This choice belongs to the person and is made at their explicit request.',
    annotations: ecriture('Give back the number when Pro ends', true),
    entree: {
      type: 'object',
      properties: { rendre: { type: 'boolean', description: 'true: give the number back when Pro ends; false: keep it.' } },
      required: ['rendre'],
      additionalProperties: false,
    },
    ecran: () => LISTES.offre,
    async executer(deps: DepsMcp, tenantId, args, personne) {
      signataire(personne);
      if (typeof args.rendre !== 'boolean') throw new RefusOutil('paramètre « rendre » requis : true ou false', 'invalid_args');
      // La même lecture que la page Offre, qui ne montre ce choix qu'à un Pro en cours avec un numéro fourni attribué.
      if ((await deps.numero.suiteDuPro(tenantId)) === null) {
        throw new RefusOutil('Cet espace n’a pas de formule Pro en cours avec un numéro fourni : il n’y a pas de numéro à rendre ou à garder.', 'conflict');
      }
      if (!(await deps.numero.rendreLeNumero(tenantId, args.rendre))) {
        throw new RefusOutil('Cet espace n’a pas de formule Pro en cours : il n’y a pas de fin de formule Pro où rendre le numéro.', 'conflict');
      }
      return { rendre_numero: args.rendre };
    },
  },
  {
    ...ficheOutilMcp('get_number_subscription'),
    fonction: null,
    description:
      'The subscription of the provided WhatsApp number: its price in the workspace currency (prix), its status (actif, en_retard after '
      + 'a failed payment, resilie), the end of the paid period, and the number. `abonnement: null`: the workspace has '
      + 'no paid provided number. `inclus_dans_le_pro: true`: the workspace\'s plan (Pro, Business or Entreprise) includes the number, there is '
      + 'nothing to pay.',
    annotations: { title: 'Read the number subscription', readOnlyHint: true, openWorldHint: false },
    entree: { type: 'object', properties: {}, additionalProperties: false },
    async executer(deps: DepsMcp, tenantId) {
      // L'état calculé est un complément : une lecture qui échoue ne prive pas Claude du statut (jaune 7 de A).
      const [e, a] = await Promise.all([deps.numero.etat(tenantId), deps.numero.abonnement(tenantId).catch(() => null)]);
      return {
        abonnement: e.abonnement?.statut ?? null,
        prochaine_echeance: e.abonnement?.periodeFin ?? null,
        numero_fourni: e.fourni,
        prix: PRIX_DIT[prixDuNumero(e)](prixParMois(e.devise)),
        inclus_dans_le_pro: e.inclusDansLePro,
        // Lot 4 : l'état calculé (actif, fin_prevue, en_retard, suspendu, libere) et ses dates.
        etat: a?.etat ?? null,
        fin_prevue: iso(a?.finPrevueLe),
        coupure_le: iso(a?.coupureLe),
        liberation_le: iso(a?.liberationLe),
      };
    },
  },
  {
    ...ficheOutilMcp('manage_number_subscription'),
    fonction: null,
    description:
      'Returns the URL of the Stripe customer portal for the number subscription: change card, read invoices, '
      + 'cancel. The person acts on that page themselves. Counts toward the workspace\'s heavy operations.',
    // Monde ouvert : une session est créée chez Stripe. Une de plus à chaque appel. Destructrice pour la règle du
    // répertoire de Claude (voir `AnnotationsMcp`).
    annotations: { title: 'Manage the number subscription', readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    entree: { type: 'object', properties: {}, additionalProperties: false },
    ecran: () => LISTES.offre,
    async executer(deps: DepsMcp, tenantId, _args, personne) {
      const payeur = signataire(personne);
      const c = await deps.couteux.consommer(tenantId);
      if (!c.accepte) throw refusDuPlafond(c.attenteMs);
      const portail = valeurOuRefus(await deps.numero.ouvrirPortail(tenantId, payeur));
      // L'état de l'abonnement, un complément : il dit où la console le montre (son bloc, ou le bandeau s'il est à régler).
      const a = await deps.numero.abonnement(tenantId).catch(() => null);
      return { ...portail, etat: a?.etat ?? null };
    },
  },
  {
    ...ficheOutilMcp('resubscribe_number'),
    fonction: null,
    description:
      'Renews the subscription of the provided WhatsApp number when it is unpaid or ended, and returns the URL the '
      + 'person uses. Unpaid (late, or suspended for non-payment): the Stripe portal, to pay the open invoice or change '
      + 'card. Ended, number still held: a new payment, which gives back the SAME number without going through Meta\'s '
      + 'window again. Cancellation scheduled: the portal, to undo it. Counts toward the workspace\'s heavy operations.',
    // Monde ouvert : une session est créée chez Stripe. Destructrice pour la règle du répertoire de Claude.
    annotations: { title: 'Renew the number subscription', readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    entree: { type: 'object', properties: {}, additionalProperties: false },
    ecran: () => LISTES.offre,
    async executer(deps: DepsMcp, tenantId, _args, personne) {
      const payeur = signataire(personne);
      const a = await deps.numero.abonnement(tenantId);
      if (a === null || a.etat === 'libere') {
        throw new RefusOutil('Cet espace n’a plus d’abonnement de numéro à renouveler : pour un nouveau numéro fourni, '
          + 'start_whatsapp_connection, dont la page le propose.', 'conflict');
      }
      if (a.etat === 'actif') throw new RefusOutil('L’abonnement du numéro est actif : rien à renouveler.', 'conflict');
      const c = await deps.couteux.consommer(tenantId);
      if (!c.accepte) throw refusDuPlafond(c.attenteMs);
      if (a.etat === 'suspendu' && a.finiLe !== null) {
        return {
          ...valeurOuRefus(await deps.numero.ouvrirAbonnement(tenantId, payeur)),
          consigne: 'La personne ouvre cette page : le paiement rend le même numéro, et ses envois repartent dès que Stripe '
            + 'l’a confirmé (get_number_subscription le dit).',
        };
      }
      return {
        ...valeurOuRefus(await deps.numero.ouvrirPortail(tenantId, payeur)),
        consigne: a.etat === 'fin_prevue'
          ? 'La personne ouvre cette page : dans le portail de Stripe, elle peut annuler la résiliation programmée.'
          : 'La personne ouvre cette page : dans le portail de Stripe, elle paie la facture en attente ou change de carte.',
      };
    },
  },
  {
    ...ficheOutilMcp('start_whatsapp_connection'),
    fonction: null,
    description:
      'Returns the link that opens the connection page of the workspace\'s WhatsApp number, valid for one hour, without '
      + 'going through the console. Give the link to the person: the person clicks it, never you. The page asks them a few '
      + 'questions, then opens the right Meta window: do not ask these questions yourself and choose nothing for them. Follow the '
      + 'connection with watch_whatsapp_connection.'
      + LIGNE_DE_CREDIT_AVANT_LE_LIEN
      + ' Refused if the workspace already has a connected number, or one that Meta has not activated yet '
      + '(request_number_code, then activate_number). Two numbers already linked can still get a link, to connect the same '
      + 'number again through Meta\'s window: a number linked by QR code, and a number whose link with the WhatsApp Business '
      + 'app Meta cut (watch_whatsapp_connection says coexistence_coupee: true).',
    // Il ne touche rien chez un tiers et ne crée rien : un lien signé de plus à chaque appel.
    annotations: ecriture('Open the WhatsApp number connection', false),
    entree: { type: 'object', properties: {}, additionalProperties: false },
    clesHeritees: CLES_HERITEES,
    ecran: () => LISTES.numero,
    // Combien d'IA envoient encore un mode : le journal du parcours les compte, la valeur prise dans une liste fermée.
    detailTrace: (args): Record<string, string> => (args.mode === undefined ? {} : {
      mode_herite: (MODES_NUMERO as readonly unknown[]).includes(args.mode) ? String(args.mode) : 'inconnu',
    }),
    async executer(deps: DepsMcp, tenantId, args, personne, _via, appelant) {
      const userId = signataire(personne);
      return deps.numero.connexion.demarrer(tenantId, userId, await demandeurDuLien(deps, tenantId, appelant), { filiereHeritee: args.filiere });
    },
  },
  {
    ...ficheOutilMcp('watch_whatsapp_connection'),
    fonction: null,
    description:
      'Waits for the next change in the number connection (number assigned, verification code received, number '
      + `connected) and returns the state, after ${DELAI_ATTENTE_MS / 1000} seconds at most. With the fingerprint `
      + 'returned by the previous call (etat_connu), only something new wakes it up; without it, the state is returned '
      + 'at once. When `code` is present, it is the verification code the person types: `suite` says where, in Meta\'s window or '
      + 'in the WhatsApp Business app. Successive calls follow the connection until `connecte: true`; for a number linked by QR '
      + 'code or whose link with the app Meta cut, until `coexistence: true`. `lien`: while nothing has moved yet, a fresh '
      + 'link to the same connection page; null otherwise.',
    // Écriture parce qu'il rend un code de vérification ; NON idempotent depuis le lot 1 de l'aide à la connexion (jaune 3) :
    // tant que rien n'a bougé, chaque réponse signe un lien neuf, comme chaque appel de start_whatsapp_connection.
    annotations: ecriture('Follow the WhatsApp number connection', false),
    entree: {
      type: 'object',
      properties: {
        etat_connu: {
          type: 'string', maxLength: 16, pattern: EMPREINTE_RE.source,
          description: 'The fingerprint returned by the previous call; absent on the initial call.',
        },
      },
      additionalProperties: false,
    },
    clesHeritees: CLES_HERITEES,
    ecran: () => LISTES.numero,
    async executer(deps: DepsMcp, tenantId, args, personne, _via, appelant) {
      const userId = signataire(personne);
      return deps.numero.connexion.suivre(tenantId, userId, await demandeurDuLien(deps, tenantId, appelant), {
        etatConnu: args.etat_connu, filiereHeritee: args.filiere,
      });
    },
  },
];
