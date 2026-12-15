import { journaliser } from '../lib/journal';

/**
 * LA VEILLE DE RESEND (2026-12-15, plan `docs/superpowers/plans/2026-12-15-alarme-quota-resend.md`).
 *
 * Au-delà du quota de l'offre, Resend répond 429 (`daily_quota_exceeded`, `monthly_quota_exceeded`), ne garde pas
 * l'e-mail et ne réessaie pas ; Resend ne documente aucun avertissement. Personne n'était prévenu : les e-mails du produit
 * partaient au rebut après 4 h 20 de réessais, le lien de mot de passe se perdait sans trace. La porte de sortie
 * (`src/support/resend.ts`) passe ici chaque réponse : la veille lit les compteurs que Resend renvoie et prévient
 * l'équipe AVANT (80 % du jour ou du mois) et AU PREMIER refus.
 *
 * 🔴 Une veille ne fait jamais échouer un envoi : elle ne lève pas, n'attend pas son alerte, et se tait sur ce qu'elle
 * ne sait pas lire. Une alerte par sujet et par demi-heure, en mémoire du processus (l'API et chaque worker ont la leur).
 */

/** La Free de Resend : 100 e-mails par jour, 3 000 par mois (grille relue le 2026-12-15). */
export const QUOTA_FREE = { jour: 100, mois: 3000 } as const;
/**
 * Sans compteur du jour, l'offre est payante (Resend ne l'envoie qu'aux comptes Free) et son quota ne se lit nulle part :
 * on prend celui de la plus petite offre payante (Pro, 20 $). Une offre plus grosse prévient plus tôt, jamais trop tard.
 */
export const QUOTA_MOIS_PAYANT_MIN = 50_000;
/** Le seuil qui prévient avant la fermeture. */
export const SEUIL_ALERTE = 0.8;
/** Une alerte par sujet et par demi-heure : un quota atteint le reste jusqu'à minuit UTC, inutile de sonner à chaque envoi. */
export const REPOS_ALERTE_MS = 30 * 60_000;

export const ENTETE_JOUR = 'x-resend-daily-quota';
export const ENTETE_MOIS = 'x-resend-monthly-quota';

/** Ce que Resend dit avoir consommé ; `null` quand l'en-tête manque ou ne se lit pas. */
export interface CompteursResend {
  jour: number | null;
  mois: number | null;
}

export const SANS_COMPTEURS: CompteursResend = { jour: null, mois: null };

export interface RefusResend {
  /** Le statut HTTP ; 0 pour une panne réseau ou le délai dépassé. */
  statut: number;
  /** Le `name` de l'erreur de Resend (`daily_quota_exceeded`…), `null` s'il n'y en a pas. */
  nom: string | null;
  message: string;
  compteurs: CompteursResend;
}

export interface VeilleResend {
  apresEnvoi(compteurs: CompteursResend): void;
  apresRefus(refus: RefusResend): void;
}

/** Les compteurs d'une réponse, lus par la fonction qui rend un en-tête. */
export function lireCompteurs(lire: (nom: string) => string | null): CompteursResend {
  const nombre = (v: string | null): number | null => {
    if (v === null || v.trim() === '') return null;
    const n = Number(v.trim());
    return Number.isInteger(n) && n >= 0 ? n : null;
  };
  return { jour: nombre(lire(ENTETE_JOUR)), mois: nombre(lire(ENTETE_MOIS)) };
}

/** Une adresse e-mail ne part jamais dans une alerte : un message de Resend peut citer le destinataire. */
export function masquerAdresses(texte: string): string {
  return texte.replace(/[^\s<>()"'`,;:]+@[^\s<>()"'`,;:]+/g, '[adresse]');
}

const NF = new Intl.NumberFormat('fr-FR');

/**
 * Ce qui touche TOUS les envois (quota, débit, clé ou domaine, panne, réseau), par opposition au refus d'UN message
 * (une adresse ou un champ invalides, 400 ou 422), dont l'alerte ne doit pas annoncer une poste fermée (relecture du lot).
 */
function cause(r: RefusResend): { quoi: string; general: boolean } {
  if (r.nom === 'daily_quota_exceeded') return { quoi: 'le quota du jour est atteint, plus rien ne part jusqu’à minuit UTC (1 h à Paris)', general: true };
  if (r.nom === 'monthly_quota_exceeded') return { quoi: 'le quota du mois est atteint, plus rien ne part jusqu’au mois suivant', general: true };
  if (r.statut === 429) return { quoi: 'plus de 10 requêtes par seconde pour toute l’équipe', general: true };
  if (r.statut === 0) return { quoi: 'Resend ne répond pas (réseau, ou plus de 30 s)', general: true };
  if (r.statut === 401 || r.statut === 403) return { quoi: 'la clé ou le domaine est refusé', general: true };
  if (r.statut >= 500) return { quoi: 'Resend est en panne', general: true };
  return { quoi: 'une adresse ou un champ de ce message est refusé', general: false };
}

export function creerVeilleResend(d: { alerter(texte: string): void; maintenant?: () => number }): VeilleResend {
  const maintenant = d.maintenant ?? (() => Date.now());
  const derniere = new Map<string, number>();
  const prevenir = (cle: string, texte: string): void => {
    const t = maintenant(), avant = derniere.get(cle);
    if (avant !== undefined && t - avant < REPOS_ALERTE_MS) return;
    derniere.set(cle, t);
    try {
      d.alerter(texte);
    } catch {
      // L'alerte est un filet : sa panne ne remonte jamais à l'envoi.
    }
  };
  const seuils = (c: CompteursResend): void => {
    const free = c.jour !== null;
    if (c.jour !== null && c.jour >= QUOTA_FREE.jour * SEUIL_ALERTE) {
      prevenir('jour', `E-mails : ${NF.format(c.jour)} envoyés aujourd’hui sur les ${NF.format(QUOTA_FREE.jour)} de la Free de Resend. Au-delà, plus rien ne part jusqu’à minuit UTC (1 h à Paris) : les liens d’inscription, d’invitation et de mot de passe seront perdus, les e-mails du produit réessaieront 4 h 20.`);
    }
    const quotaMois = free ? QUOTA_FREE.mois : QUOTA_MOIS_PAYANT_MIN;
    if (c.mois !== null && c.mois >= quotaMois * SEUIL_ALERTE) {
      prevenir('mois', `E-mails : ${NF.format(c.mois)} envoyés ce mois-ci sur ${NF.format(quotaMois)} (${free ? 'la Free de Resend' : 'le quota de la plus petite offre payante, le nôtre n’étant écrit nulle part'}). Au-delà, plus rien ne part jusqu’au mois suivant.`);
    }
  };
  return {
    apresEnvoi(compteurs) {
      try {
        journaliser('info', 'resend_compteurs', { jour: compteurs.jour, mois: compteurs.mois });
        seuils(compteurs);
      } catch {
        // Rien ne remonte à l'envoi.
      }
    },
    apresRefus(r) {
      try {
        // Pas de seuil ici : le refus dit déjà tout, et une seconde alerte sur le même quota ne dirait rien de plus.
        const code = `${r.statut || 'réseau'}${r.nom ? ' ' + r.nom : ''}`, { quoi, general } = cause(r);
        const suite = general
          ? 'Les e-mails du produit réessaient pendant 4 h 20 puis partent au rebut ; les liens d’inscription, d’invitation et de mot de passe sont perdus. Une alerte par demi-heure tant que ça dure.'
          : 'Ce message ne partira pas ; les autres partent. Si l’alerte revient, l’expéditeur ou un modèle est peut-être mal réglé.';
        prevenir(`refus:${r.statut}:${r.nom ?? ''}`, `E-mails : Resend refuse un envoi, ${quoi} (${code} : ${masquerAdresses(r.message).slice(0, 200)}). ${suite}`);
      } catch {
        // Rien ne remonte à l'envoi.
      }
    },
  };
}
