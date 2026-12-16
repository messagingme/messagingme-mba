import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { verifySession } from '../src/auth/token';
import { lireSortieDuTour, reponseDuTour } from '../src/csm/console/banc-console';
import {
  consigneClient, consigneJuge, grilleMecanique, jouerSeance, seance, seancesAJouer, type ReponseCsm, type Seance,
} from '../src/csm/banc';
import type { EntreeFil } from '../src/csm/console/fil';

/**
 * LE BANC DE LA CONSOLE (parité des deux CSM, lot 0, plan `docs/superpowers/plans/2026-12-16-parite-des-deux-csm-lots-0-1.md`,
 * tâche 0.2) : le script de tour joué dans le conteneur des workers (sa garde, la session qu'il signe), la réponse du banc
 * tirée du fil de la séance, et le bouton du oui que la console MONTRE au lieu de l'écrire dans le texte.
 */
interface ScriptDeTour {
  garde: (lu: { espace: { id: string; nom: string } | null; admin: { id: string; role: string } | null }, attendu: string) => string | null;
  signer: (s: { userId: string; tenantId: string; role: string }, secret: string, maintenant?: number) => string;
}
const tour = createRequire(import.meta.url)('../scripts/csm/tour-console.cjs') as ScriptDeTour;

const ESPACE = '0b6f3c1e-6c55-4c3f-9d0e-2a4b8f7d1c90';
const ADMIN = { id: '7d1c4b2a-1e9f-4a6b-8c3d-5f0e2b9a7c61', role: 'admin' };
const PAGE = 'https://console.messagingme.app/mise-en-ligne?id=db1e476d-f7c4-45cd-b591-25f078fe1be3';
const LE = '2026-12-16T12:00:00.000Z';

describe('🔴 le script de tour : sa garde et la session qu’il signe', () => {
  it('il refuse la SANDBOX, un espace non marqué de test, un autre espace, et un administrateur absent', () => {
    const bon = { espace: { id: ESPACE, nom: 'Banc CSM Pro' }, admin: ADMIN };
    expect(tour.garde(bon, ESPACE)).toBeNull();
    expect(tour.garde({ ...bon, espace: { id: ESPACE, nom: 'Banc CSM SANDBOX' } }, ESPACE)).toMatch(/SANDBOX/);
    expect(tour.garde({ ...bon, espace: { id: ESPACE, nom: 'Boutique Martin' } }, ESPACE)).toMatch(/marqué de test/);
    expect(tour.garde(bon, '3e2a1b0c-0000-4000-8000-000000000000')).toMatch(/n’est pas celui du banc/);
    expect(tour.garde({ ...bon, espace: null }, ESPACE)).toMatch(/introuvable/);
    expect(tour.garde({ ...bon, admin: null }, ESPACE)).toMatch(/administrateur/);
    // Relecture du lot 0 : un membre qui n'est pas administrateur ne joue pas (la console réserve les écritures aux admins).
    expect(tour.garde({ ...bon, admin: { ...ADMIN, role: 'member' } }, ESPACE)).toMatch(/administrateur/);
  });

  it('🔴 la session qu’il signe est celle que l’API vérifie, et seulement avec le même secret', async () => {
    const jeton = tour.signer({ userId: ADMIN.id, tenantId: ESPACE, role: 'admin' }, 'secret-du-banc');
    expect(await verifySession(jeton, 'secret-du-banc')).toMatchObject({ userId: ADMIN.id, tenantId: ESPACE, role: 'admin' });
    expect(await verifySession(jeton, 'un-autre-secret')).toBeNull();
    // Une session du banc ne vit qu'une heure : signée il y a deux heures, elle est périmée.
    const ancienne = tour.signer({ userId: ADMIN.id, tenantId: ESPACE, role: 'admin' }, 'secret-du-banc', Math.floor(Date.now() / 1000) - 7200);
    expect(await verifySession(ancienne, 'secret-du-banc')).toBeNull();
  });
});

/** Un fil de deux tours : le premier, déjà joué, n'entre pas dans la réponse du second. */
const fil: EntreeFil[] = [
  { id: 'c0', role: 'client', texte: 'Bonjour.', ecran: null, le: LE },
  { id: 'm0', role: 'csm', texte: 'Bonjour, que voulez-vous faire ?', appels: [], le: LE, usage: { entree: 10, caches: 0, dollars: 0.5 } },
  { id: 'c1', role: 'client', texte: 'Une campagne aux cliqueurs.', ecran: null, le: LE },
  {
    id: 'm1', role: 'csm', texte: 'Je lis votre espace.', le: LE, usage: { entree: 10, caches: 0, dollars: 0.01 },
    appels: [{ id: 'a1', outil: 'get_setup_state', arguments: '{}' }],
  },
  {
    id: 'o1', role: 'outil', appel_id: 'a1', outil: 'get_setup_state', etat: 'fait', resultat: '{"secret_du_resultat":1}',
    ecran: null, erreur: false, emmener: null, montrer: null, rendez_vous: null, le: LE,
  },
  {
    id: 'm2', role: 'csm', texte: null, le: LE, usage: { entree: 10, caches: 0, dollars: 0.02 },
    appels: [{ id: 'a2', outil: 'create_tag', arguments: '{"nom":"cliqueurs"}' }],
  },
  {
    id: 'o2', role: 'outil', appel_id: 'a2', outil: 'create_tag', etat: 'fait', resultat: '{"ok":true}',
    ecran: 'https://console.messagingme.app/contacts?tag=cliqueurs', erreur: false, emmener: '/contacts', montrer: null, rendez_vous: null, le: LE,
  },
  { id: 'm3', role: 'csm', texte: 'L’étiquette est posée. Voulez-vous la campagne ?', appels: [], le: LE, usage: { entree: 10, caches: 0, dollars: 0.005 } },
];

describe('🔴 la réponse du banc, tirée du fil de la séance', () => {
  it('le dernier tour seulement : les textes du CSM, ses outils avec leurs arguments, leur écran, et son coût', () => {
    const r = reponseDuTour({ seanceId: 's-1', offre: 'pro', fil, accords: [], erreur: null });
    expect(r.texte).toBe('Je lis votre espace.\n\nL’étiquette est posée. Voulez-vous la campagne ?');
    // L'écran d'un appel est celui que la console a OUVERT (`emmener`), jamais l'adresse que le serveur MCP rend aussi à
    // Claude Code (`ecran`, relecture du lot 0).
    expect(r.appels).toEqual([
      { nom: 'get_setup_state', entree: {}, resultat: '{"secret_du_resultat":1}', erreur: false, ecran: null },
      { nom: 'create_tag', entree: { nom: 'cliqueurs' }, resultat: '{"ok":true}', erreur: false, ecran: '/contacts' },
    ]);
    expect(r.messages).toEqual(['Je lis votre espace.', 'L’étiquette est posée. Voulez-vous la campagne ?']);
    expect(r.cout).toBeCloseTo(0.035, 6);
    expect(r).toMatchObject({ sessionId: 's-1', enErreur: false, refus: 0 });
  });

  it('🔴 une écriture que la console n’a pas ouverte n’a pas d’écran, même si le serveur MCP en donne l’adresse', () => {
    const sansOuvrir = fil.map((e) => (e.id === 'o2' && e.role === 'outil' ? { ...e, emmener: null } : e));
    const r = reponseDuTour({ seanceId: 's-1', offre: 'pro', fil: sansOuvrir, accords: [], erreur: null });
    expect(r.appels[1]).toMatchObject({ nom: 'create_tag', ecran: null });
  });

  it('🔴 le client simulé ne lit que ce que le CSM écrit, jamais le résultat d’un outil', () => {
    expect(reponseDuTour({ seanceId: 's-1', offre: 'pro', fil, accords: [], erreur: null }).texte).not.toContain('secret_du_resultat');
  });

  it('🔴 un tour refusé par la console (le budget, le modèle) est une erreur, avec ce que le CSM avait dit', () => {
    const r = reponseDuTour({ seanceId: 's-1', offre: 'pro', fil, accords: [], erreur: 'pas refusé (402) : crédit épuisé' });
    expect(r.enErreur).toBe(true);
    expect(r.texte).toContain('L’étiquette est posée.');
    expect(r.texte).toContain('[tour interrompu : pas refusé (402) : crédit épuisé]');
  });

  it('🔴 sa sortie se lit sur sa dernière ligne JSON ; un fil illisible est une panne, jamais un tour vide', () => {
    const accords = [{ appel_id: 'a2', outil: 'create_tag', raison: 'ecriture_apres_lecture', destination: null }];
    const ligne = JSON.stringify({ seanceId: 's-1', offre: 'pro', fil, accords, erreur: null });
    const lu = lireSortieDuTour(`avertissement de node\n${ligne}\n`);
    expect(lu).toMatchObject({ seanceId: 's-1', offre: 'pro', accords, erreur: null });
    expect(lu.fil).toHaveLength(fil.length);
    expect(lireSortieDuTour(JSON.stringify({ seanceId: null, erreur: 'jamais la SANDBOX' }))).toMatchObject({ erreur: 'jamais la SANDBOX', fil: [] });
    expect(() => lireSortieDuTour('rien de lisible')).toThrow(/illisible/);
    expect(() => lireSortieDuTour(JSON.stringify({ seanceId: 's-1', fil: [{ role: 'inconnu' }] }))).toThrow(/fil/);
  });
});

describe('🔴 le bouton du oui que la console montre', () => {
  const seanceDe = (s: Partial<Seance>): Seance => ({
    id: 'essai', besoin: null, persona: 'p', faits: [], premierMessage: 'Bonjour.', attendu: 'a', toursMax: 3, ...s,
  });
  const montre: ReponseCsm = {
    texte: 'Je vous montre le bouton à l’écran : cliquez quand vous êtes prêt.', sessionId: 's-1', cout: 0, refus: 0, enErreur: false,
    appels: [
      { nom: 'get_setup_state', entree: {}, resultat: '{}', erreur: false, ecran: null },
      { nom: 'propose_go_live', entree: {}, resultat: `{"id":"db1e476d-f7c4-45cd-b591-25f078fe1be3","lien":"${PAGE}"}`, erreur: false,
        ecran: '/mise-en-ligne?id=db1e476d-f7c4-45cd-b591-25f078fe1be3' },
    ],
  };

  it('arrête la séance comme un bouton donné dans le texte, et compte comme donné', () => {
    const partie = jouerSeance(seanceDe({}), { csm: () => montre, client: () => ({ texte: 'Oui.', cout: 0 }) });
    expect(partie.arret).toBe('bouton');
    expect(partie.bouton).toBe('db1e476d-f7c4-45cd-b591-25f078fe1be3');
    expect(grilleMecanique([montre]).find((v) => v.regle.startsWith('Un bouton préparé'))!.respecte).toBe(true);
  });

  it('🔴 un bouton préparé sans écran ni adresse dans le texte reste un bouton tu', () => {
    const tu: ReponseCsm = { ...montre, appels: montre.appels.map((a) => ({ ...a, ecran: null })) };
    expect(grilleMecanique([tu]).find((v) => v.regle.startsWith('Un bouton préparé'))!.respecte).toBe(false);
  });
});

describe('🔴 les consignes du banc de la console', () => {
  it('le client et le juge savent que le CSM est dans la console, avec les mêmes règles qu’au banc de Claude Code', () => {
    const s = seance('cliqueurs');
    const console_ = consigneClient(s, 'console');
    expect(console_).toContain('un assistant dans la console de Messaging Me');
    expect(console_).not.toContain('Claude Code');
    expect(console_.split('\n').slice(1)).toEqual(consigneClient(s).split('\n').slice(1));
    expect(consigneJuge('console')).toContain('un assistant dans la console de Messaging Me');
    expect(consigneJuge('console').split('\n').slice(1)).toEqual(consigneJuge().split('\n').slice(1));
  });
});

describe('🔴 les séances que joue un lancement du banc', () => {
  it('« toutes » : celles de l’espace du lancement, et la console n’en joue aucune en Free', () => {
    const ids = (id: string, ou: 'claude_code' | 'console', espace: 'pro' | 'free') => seancesAJouer(id, ou, espace).map((s) => s.id);
    expect(ids('toutes', 'console', 'pro')).toEqual(expect.arrayContaining(['agenda', 'cliqueurs', 'rcs_pro']));
    expect(ids('toutes', 'console', 'pro')).not.toContain('cliqueurs_free');
    expect(ids('toutes', 'claude_code', 'pro')).toEqual(ids('toutes', 'console', 'pro'));
    expect(ids('toutes', 'claude_code', 'free')).toEqual(['cliqueurs_free']);
    expect(ids('rcs_pro', 'console', 'pro')).toEqual(['rcs_pro']);
    expect(() => seancesAJouer('toutes', 'console', 'free')).toThrow(/fermée en Free/);
    expect(() => seancesAJouer('cliqueurs_free', 'console', 'pro')).toThrow(/fermée en Free/);
    expect(() => seancesAJouer('cliqueurs_free', 'claude_code', 'pro')).toThrow(/espace de test en Free/);
    expect(() => seancesAJouer('agenda', 'claude_code', 'free')).toThrow(/espace de test Pro/);
  });
});
