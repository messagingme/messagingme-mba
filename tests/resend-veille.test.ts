import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  creerVeilleResend, lireCompteurs, masquerAdresses, QUOTA_FREE, QUOTA_MOIS_PAYANT_MIN, REPOS_ALERTE_MS, SANS_COMPTEURS,
  type CompteursResend,
} from '../src/support/resend-veille';

/**
 * LA VEILLE DE RESEND (2026-12-15) : Resend refuse en silence au-delà du quota de l'offre. La veille lit les compteurs de
 * chaque réponse et prévient l'équipe avant (80 %) et au premier refus, une fois par sujet et par demi-heure.
 */

function veille(depart = 0) {
  let t = depart;
  const alertes: string[] = [];
  const v = creerVeilleResend({ alerter: (texte) => { alertes.push(texte); }, maintenant: () => t });
  return { v, alertes, avancer: (ms: number) => { t += ms; } };
}
const free = (jour: number, mois = 0): CompteursResend => ({ jour, mois });
const payant = (mois: number): CompteursResend => ({ jour: null, mois });

afterEach(() => { vi.restoreAllMocks(); });

describe('lireCompteurs', () => {
  it('lit les deux en-têtes de Resend', () => {
    const h = new Headers({ 'x-resend-daily-quota': '42', 'x-resend-monthly-quota': '1234' });
    expect(lireCompteurs((n) => h.get(n))).toEqual({ jour: 42, mois: 1234 });
  });
  it('un en-tête absent ou illisible vaut null, jamais 0', () => {
    const h = new Headers({ 'x-resend-daily-quota': 'beaucoup', 'x-resend-monthly-quota': '-3' });
    expect(lireCompteurs((n) => h.get(n))).toEqual({ jour: null, mois: null });
    expect(lireCompteurs(() => null)).toEqual(SANS_COMPTEURS);
    expect(lireCompteurs(() => ' ')).toEqual(SANS_COMPTEURS);
  });
});

describe('les seuils : prévenir avant la fermeture', () => {
  it('Free : rien à 79 e-mails du jour, une alerte à 80', () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { v, alertes } = veille();
    v.apresEnvoi(free(QUOTA_FREE.jour * .8 - 1));
    expect(alertes).toEqual([]);
    v.apresEnvoi(free(QUOTA_FREE.jour * .8));
    expect(alertes).toHaveLength(1);
    expect(alertes[0]).toContain('80 envoyés aujourd’hui sur les 100 de la Free');
    expect(alertes[0]).toContain('minuit UTC');
  });

  it('une alerte par sujet et par demi-heure, puis elle revient si ça dure', () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { v, alertes, avancer } = veille();
    v.apresEnvoi(free(80));
    v.apresEnvoi(free(85));
    avancer(REPOS_ALERTE_MS - 1);
    v.apresEnvoi(free(90));
    expect(alertes).toHaveLength(1);
    avancer(1);
    v.apresEnvoi(free(95));
    expect(alertes).toHaveLength(2);
    expect(alertes[1]).toContain('95 envoyés');
  });

  it('Free : le mois a son propre seuil (2 400 sur 3 000)', () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { v, alertes } = veille();
    v.apresEnvoi(free(3, QUOTA_FREE.mois * .8 - 1));
    expect(alertes).toEqual([]);
    v.apresEnvoi(free(4, QUOTA_FREE.mois * .8));
    expect(alertes).toHaveLength(1);
    expect(alertes[0]).toMatch(/2\s400 envoyés ce mois-ci sur 3\s000 \(la Free de Resend\)/);
  });

  it('sans compteur du jour (offre payante), le seuil est celui de la plus petite offre payante', () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { v, alertes } = veille();
    v.apresEnvoi(payant(QUOTA_MOIS_PAYANT_MIN * .8 - 1));
    expect(alertes).toEqual([]);
    v.apresEnvoi(payant(QUOTA_MOIS_PAYANT_MIN * .8));
    expect(alertes).toHaveLength(1);
    expect(alertes[0]).toMatch(/40\s000 envoyés ce mois-ci sur 50\s000/);
    expect(alertes[0]).toContain('plus petite offre payante');
  });

  it('sans aucun compteur, elle se tait', () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { v, alertes } = veille();
    v.apresEnvoi(SANS_COMPTEURS);
    expect(alertes).toEqual([]);
  });

  it('chaque envoi réussi écrit ses compteurs au journal (l’essai réel de la feature)', () => {
    const lignes: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((l: unknown) => { lignes.push(String(l)); });
    const { v } = veille();
    v.apresEnvoi(free(12, 345));
    expect(lignes.map((l) => JSON.parse(l) as Record<string, unknown>)).toEqual([{ lvl: 'info', msg: 'resend_compteurs', jour: 12, mois: 345 }]);
  });
});

describe('les refus : prévenir au premier', () => {
  it('le quota du jour atteint (429 daily_quota_exceeded)', () => {
    const { v, alertes } = veille();
    v.apresRefus({ statut: 429, nom: 'daily_quota_exceeded', message: 'You have exceeded your daily email sending quota.', compteurs: free(100) });
    expect(alertes).toHaveLength(1);
    expect(alertes[0]).toContain('le quota du jour est atteint');
    expect(alertes[0]).toContain('429 daily_quota_exceeded');
    expect(alertes[0]).toContain('les liens d’inscription, d’invitation et de mot de passe sont perdus');
  });

  it('le quota du mois atteint (429 monthly_quota_exceeded)', () => {
    const { v, alertes } = veille();
    v.apresRefus({ statut: 429, nom: 'monthly_quota_exceeded', message: 'You have exceeded your monthly email sending quota.', compteurs: SANS_COMPTEURS });
    expect(alertes[0]).toContain('le quota du mois est atteint');
  });

  it('une panne réseau, une clé refusée, une panne de Resend : chacune son alerte', () => {
    const { v, alertes } = veille();
    v.apresRefus({ statut: 0, nom: null, message: 'fetch failed', compteurs: SANS_COMPTEURS });
    v.apresRefus({ statut: 403, nom: 'validation_error', message: 'The messagingme.app domain is not verified.', compteurs: SANS_COMPTEURS });
    v.apresRefus({ statut: 503, nom: 'service_unavailable', message: 'Service unavailable', compteurs: SANS_COMPTEURS });
    expect(alertes).toHaveLength(3);
    expect(alertes[0]).toContain('Resend ne répond pas');
    expect(alertes[0]).toContain('(réseau : fetch failed)');
    expect(alertes[1]).toContain('la clé ou le domaine est refusé');
    expect(alertes[2]).toContain('Resend est en panne');
  });

  it('le même refus ne sonne qu’une fois par demi-heure', () => {
    const { v, alertes, avancer } = veille();
    const refus = { statut: 429, nom: 'daily_quota_exceeded', message: 'quota', compteurs: SANS_COMPTEURS };
    v.apresRefus(refus);
    v.apresRefus(refus);
    avancer(REPOS_ALERTE_MS);
    v.apresRefus(refus);
    expect(alertes).toHaveLength(2);
  });

  it('le débit dépassé (429 rate_limit_exceeded) dit les 10 requêtes par seconde', () => {
    const { v, alertes } = veille();
    v.apresRefus({ statut: 429, nom: 'rate_limit_exceeded', message: 'Too many requests.', compteurs: SANS_COMPTEURS });
    expect(alertes[0]).toContain('plus de 10 requêtes par seconde');
    expect(alertes[0]).toContain('sont perdus');
  });

  it('🔴 le refus d’UN message (422) ne dit pas que la poste est fermée', () => {
    // Relecture du lot : une adresse mal tapée dans une invitation n'arrête pas les autres envois, l'alerte ne doit pas
    // annoncer que les liens d'inscription et de mot de passe sont perdus.
    const { v, alertes } = veille();
    v.apresRefus({ statut: 422, nom: 'validation_error', message: 'Invalid `to` field.', compteurs: SANS_COMPTEURS });
    expect(alertes[0]).toContain('une adresse ou un champ de ce message est refusé');
    expect(alertes[0]).toContain('les autres partent');
    expect(alertes[0]).not.toContain('sont perdus');
  });

  it('🔴 une adresse e-mail ne part jamais dans une alerte', () => {
    const { v, alertes } = veille();
    v.apresRefus({ statut: 422, nom: 'validation_error', message: 'Invalid `to` field: jean.dupont@exemple.fr is not valid', compteurs: SANS_COMPTEURS });
    expect(alertes[0]).not.toContain('jean.dupont@exemple.fr');
    expect(alertes[0]).toContain('[adresse]');
    expect(masquerAdresses('à <Marie Curie <marie@labo.fr>> et paul@x.io.')).toBe('à <Marie Curie <[adresse]>> et [adresse]');
  });

  it('🔴 un alerteur qui lève ne fait jamais échouer un envoi', () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const v = creerVeilleResend({ alerter: () => { throw new Error('Telegram en panne'); } });
    expect(() => v.apresEnvoi(free(99, 2999))).not.toThrow();
    expect(() => v.apresRefus({ statut: 429, nom: 'daily_quota_exceeded', message: 'quota', compteurs: SANS_COMPTEURS })).not.toThrow();
  });
});
