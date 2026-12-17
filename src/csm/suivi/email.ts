import type { Emission } from '../../emails-produit/emission';
import { journaliser } from '../../lib/journal';
import { lienMiseEnLigne } from '../../lib/lien-mise-en-ligne';
import { sansDonneeDeContact } from './controle';
import {
  CAUSES_SANS_CORRECTION, lireDefauts, type CauseSansCorrection, type ConstatDuJ1, type ConstatReclame, type DefautLu,
  type DepsCorrection, type FinDeCorrection, type MagasinDesCorrections,
} from './correction';

/**
 * L'E-MAIL DU SUIVI APRÈS SÉANCE (CSM virtuel, lot 6, livraison 6.3 ; plan
 * `docs/superpowers/plans/2026-12-17-csm-lot6-3-email.md`). Quand la passe de correction (6.2) conclut un constat, un e-mail
 * du produit de catégorie `service` part à l'administrateur qui avait cliqué la mise en ligne : les défauts en clair, et soit
 * le lien de la correction prête sur la page du oui avec l'heure où son bouton expire, soit ce qu'il reste à faire. Sans lui,
 * aucune correction préparée n'est vue : aucun écran ne liste les mises en ligne proposées.
 *
 * La décision est une fonction pure (`emailDuSuivi`) ; la fabrique câblée dans l'API (`creerPrevenirDuSuivi`) relit ce qu'il
 * lui faut puis émet. Une occasion par constat (`csm_suivi:<constat>`), tenue par la contrainte unique du journal des envois.
 */

/**
 * Les fins qui ne se disent pas (décision 4 du plan) : `anterieur`, posée par la migration 0362 et jamais par la passe ;
 * `deja_corrige`, que l'e-mail de la correction a dit ; `interrompue`, une séance coupée deux fois ou des défauts illisibles
 * (le J+7 redira le défaut s'il demeure). Toute autre cause envoie un e-mail.
 */
export const CAUSES_SANS_EMAIL: ReadonlySet<string> = new Set(['anterieur', 'deja_corrige', 'interrompue'] satisfies CauseSansCorrection[]);

/** Une cause de la liste fermée qui envoie un e-mail (une valeur relue en base, d'où le contrôle de la liste). */
const causeQuiSeDit = (cause: string): boolean => (CAUSES_SANS_CORRECTION as readonly string[]).includes(cause) && !CAUSES_SANS_EMAIL.has(cause);

/** Les défauts dits au plus par e-mail ; le reste est compté (`(+N)`). */
export const DEFAUTS_DANS_L_EMAIL = 3;

/** La longueur gardée du texte d'un défaut dans l'e-mail, points de suspension compris. */
export const QUOI_DANS_L_EMAIL = 200;

/** Un texte sur une ligne : un retour ferait une ligne de plus dans l'e-mail, ou un paragraphe. */
const surUneLigne = (t: string): string => t.replace(/\s+/g, ' ').trim();

/** Coupé à `max` caractères (par point de code : jamais une moitié d'emoji), le dernier remplacé par « … ». */
function coupe(t: string, max: number): string {
  const car = Array.from(t);
  return car.length > max ? `${car.slice(0, max - 1).join('')}…` : t;
}

/**
 * Les défauts tels que l'e-mail les écrit (variable `defauts`) : une ligne par défaut, `« nom de l'objet » : ce qui s'est
 * passé`, trois au plus, puis `(+N)` s'il en reste ; rien qui dépende de la langue. 🔴 Aucune donnée de contact : le texte de
 * la 6.1 est déjà masqué, le nom donné à l'objet ne l'est pas ; les deux repassent par `sansDonneeDeContact`, AVANT la coupe
 * (un numéro coupé en deux échapperait au masque).
 */
export function texteDesDefauts(defauts: readonly DefautLu[]): string {
  const lignes = defauts.slice(0, DEFAUTS_DANS_L_EMAIL).map((d) => {
    const nom = sansDonneeDeContact(surUneLigne(d.objet.nom));
    const quoi = coupe(sansDonneeDeContact(surUneLigne(d.quoi)), QUOI_DANS_L_EMAIL);
    return `« ${nom} » : ${quoi}`;
  });
  const reste = defauts.length - DEFAUTS_DANS_L_EMAIL;
  return [...lignes, ...(reste > 0 ? [`(+${reste})`] : [])].join('\n');
}

/** Un défaut tel que le J+7 le compare au J+1 : sa source, son objet, ce qui s'est passé. */
const cleDuDefaut = (d: DefautLu): string => JSON.stringify([d.source, d.objet.type, d.objet.id.toLowerCase(), d.quoi]);

/**
 * 🔴 LE J+7 NE REDIT PAS LE J+1 (décision 2) : le J+1 de la même mise en ligne a fini sans correction, par une cause qui
 * envoie un e-mail, et chacun des défauts du J+7 y était déjà. Un J+1 illisible, absent ou qui n'a rien dit ne tait rien.
 * Seuls ses `DEFAUTS_DANS_L_EMAIL` premiers défauts comptent comme dits : l'e-mail du J+1 n'a nommé qu'eux, un défaut
 * seulement compté dans `(+N)` se dit au J+7.
 */
function dejaDitAuJ1(j1: ConstatDuJ1 | null, defauts: readonly DefautLu[]): boolean {
  if (j1 === null || j1.etat !== 'sans_correction' || j1.cause === null || !causeQuiSeDit(j1.cause)) return false;
  const dits = lireDefauts(j1.defauts);
  if (dits === null) return false;
  const cles = new Set(dits.slice(0, DEFAUTS_DANS_L_EMAIL).map(cleDuDefaut));
  return defauts.every((d) => cles.has(cleDuDefaut(d)));
}

/** Les adresses que l'e-mail donne. */
export interface AdressesDuSuivi {
  /** La base de la console (`APP_URL`) : la page du oui de la correction s'y dérive, espace compris (`lienMiseEnLigne`). */
  appUrl: string;
  /** La page Crédit IA, celle des e-mails du crédit. */
  pageCredit: string;
  /** L'accueil de la console, celui de la bienvenue. */
  pageAccueil: string;
}

export interface EntreeEmailDuSuivi {
  constat: Pick<ConstatReclame, 'id' | 'tenantId' | 'jalon'>;
  fin: FinDeCorrection;
  /** Les défauts que la passe a jugés (`corriger`). */
  defauts: readonly DefautLu[];
  /**
   * La personne (l'identité) de l'administrateur qui avait cliqué ; `null` pour `admin_perdu`, ou pour un administrateur
   * actif sans identité : l'e-mail part alors aux administrateurs.
   */
  identiteAdmin: string | null;
  /** Le constat J+1 de la même mise en ligne, relu pour un J+7 qui finit sans correction ; `null` sinon. */
  j1: ConstatDuJ1 | null;
  /** L'expiration RÉELLE du bouton de la correction (ISO 8601), relue en base ; `null` hors `corrige`. */
  expireLe: string | null;
  adresses: AdressesDuSuivi;
}

/**
 * L'e-mail d'une fin de correction, ou `null` (décisions 1 à 4) : `corrige` dit la correction prête (`suivi_correction_prete`),
 * `budget_credit` le crédit à recharger (`suivi_sans_credit`), `offre` (une Free, qui n'a ni console ni CSM) la correction à
 * demander à Claude, sans bouton (`suivi_sans_correction_claude`), toute autre cause qui se dit la correction à reprendre
 * dans la console (`suivi_sans_correction`). À l'administrateur qui avait cliqué ; aux administrateurs connectés quand il ne
 * l'est plus (`admin_perdu` : le défaut reste réel) ou qu'on ne lui connaît aucune personne. Jamais une expiration supposée :
 * sans celle relue en base, rien ne part.
 */
export function emailDuSuivi(e: EntreeEmailDuSuivi): Emission | null {
  const { constat: c, fin, defauts } = e;
  if ((fin.etat === 'sans_correction' && !causeQuiSeDit(fin.cause)) || defauts.length === 0) return null;
  const a: Emission['a'] = (fin.etat === 'sans_correction' && fin.cause === 'admin_perdu') || e.identiteAdmin === null
    ? 'admins'
    : { identites: [e.identiteAdmin] };
  const commun = { tenantId: c.tenantId, occasion: `csm_suivi:${c.id}`, a };
  const texte = texteDesDefauts(defauts);
  if (fin.etat === 'corrige') {
    if (e.expireLe === null) return null;
    return {
      cle: 'suivi_correction_prete', ...commun,
      valeurs: { defauts: texte, lien_correction: lienMiseEnLigne(e.adresses.appUrl, c.tenantId, fin.correctionId), expire_le: e.expireLe },
    };
  }
  if (c.jalon === 'j7' && dejaDitAuJ1(e.j1, defauts)) return null;
  if (fin.cause === 'budget_credit') {
    return { cle: 'suivi_sans_credit', ...commun, valeurs: { defauts: texte, lien_credit: e.adresses.pageCredit } };
  }
  if (fin.cause === 'offre') return { cle: 'suivi_sans_correction_claude', ...commun, valeurs: { defauts: texte } };
  return { cle: 'suivi_sans_correction', ...commun, valeurs: { defauts: texte, lien_console: e.adresses.pageAccueil } };
}

export interface DepsPrevenirDuSuivi {
  /** Le magasin des corrections (`PgCorrectionsSuivi`), passé entier : ses méthodes lisent `this`. */
  magasin: Pick<MagasinDesCorrections, 'constatDuJ1'>;
  /** Les mises en ligne (`PgMisesEnLigne`), passées entières : l'expiration réelle de la correction proposée. */
  misesEnLigne: { lire(tenantId: string, id: string): Promise<{ expireLe: string } | null> };
  /** La personne d'un compte de l'espace (`PgEmailsProduitStore`), passé entier. */
  identites: { identiteDuCompte(tenantId: string, userId: string): Promise<string | null> };
  /** L'émetteur des e-mails du produit, qui réserve l'occasion et enfile l'envoi. */
  emails: { emettre(e: Emission): Promise<unknown> };
  adresses: AdressesDuSuivi;
}

/**
 * Le `prevenir` de la passe (`DepsCorrection`) : relit ce que l'e-mail dit (le J+1 pour un J+7 qui finit sans correction,
 * l'expiration de la correction, la personne de l'administrateur), décide (`emailDuSuivi`), puis émet. Une correction qui ne
 * se relit pas dans l'espace LÈVE : la passe le journalise (`csm_suivi_email_en_echec`), aucune heure n'est supposée. Un
 * administrateur actif sans personne connue écrit aux administrateurs, et le journal le dit (`csm_suivi_admin_sans_identite`).
 */
export function creerPrevenirDuSuivi(d: DepsPrevenirDuSuivi): DepsCorrection['prevenir'] {
  return async (c, fin, defauts) => {
    if ((fin.etat === 'sans_correction' && !causeQuiSeDit(fin.cause)) || defauts.length === 0) return;
    const j1 = c.jalon === 'j7' && fin.etat === 'sans_correction' ? await d.magasin.constatDuJ1(c.tenantId, c.miseEnLigneId) : null;
    let expireLe: string | null = null;
    if (fin.etat === 'corrige') {
      const correction = await d.misesEnLigne.lire(c.tenantId, fin.correctionId);
      if (correction === null) throw new Error(`la correction ${fin.correctionId} ne se relit pas dans son espace`);
      expireLe = correction.expireLe;
    }
    const identiteAdmin = c.admin === null ? null : await d.identites.identiteDuCompte(c.tenantId, c.admin);
    if (c.admin !== null && identiteAdmin === null) {
      journaliser('warn', 'csm_suivi_admin_sans_identite', { tenantId: c.tenantId, suiviId: c.id });
    }
    const e = emailDuSuivi({ constat: c, fin, defauts, identiteAdmin, j1, expireLe, adresses: d.adresses });
    if (e !== null) await d.emails.emettre(e);
  };
}
