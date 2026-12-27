import { describe, it, expect, beforeAll } from 'vitest';
import { buildServer } from '../src/server';
import { ADRESSE_OPS, accesOps } from './acces-ops';
import { FakeQueue } from './fake-queue';
import type { OpsActivationDeps } from '../src/http/ops-activation';
import { PgActivationStore, fusionnerFil, type LigneEmail } from '../src/ops/activation.pg';
import { PgInscriptionsSansSuite } from '../src/user/inscriptions-sans-suite.pg';
import {
  aPaye, bilanDesEssais, entonnoir, etatDeLEssai, formulePrise, garderFormule, joursEntre,
  type AbonnementLu, type CohorteJours, type EssaiDeLEspace, type LigneActivation, type VueActivation, type VueFil,
} from '../web/lib/partage/activation';

/**
 * L'ONGLET « ACTIVATION » DE /ops (lot 0 du CSM virtuel) : l'état de l'essai, Solo ou Pro, la formule prise et
 * l'entonnoir (fonctions pures, partagées avec la console), la limite de la lecture, puis la route, sous la garde
 * d'exploitation. La requête elle-même se joue sur Postgres (`tests/integration/ops-activation.integration.test.ts`).
 */

const MAINTENANT = new Date('2026-12-04T12:00:00.000Z');
const ilYa = (jours: number): string => new Date(MAINTENANT.getTime() - jours * 86_400_000).toISOString();
const dans = (jours: number): string => new Date(MAINTENANT.getTime() + jours * 86_400_000).toISOString();
/** Un abonnement ; par défaut un Pro payé dès le départ, vivant, sa période payée courant un mois après sa création. */
const abo = (o: Partial<AbonnementLu>): AbonnementLu => ({
  creeLe: ilYa(20), essaiFinLe: null, periodeFin: dans(10), finPrevueLe: null, finiLe: null, statut: 'actif', ...o,
});
/** Un essai de 14 jours ouvert il y a `ilYaJours`, rien de payé : sa période payée s'arrête à la fin de l'essai. */
const essai = (ilYaJours: number, o: Partial<AbonnementLu> = {}): AbonnementLu => {
  const fin = new Date(MAINTENANT.getTime() + (14 - ilYaJours) * 86_400_000).toISOString();
  return abo({ creeLe: ilYa(ilYaJours), essaiFinLe: fin, periodeFin: fin, ...o });
};
const plusUnMois = (iso: string): string => new Date(Date.parse(iso) + 30 * 86_400_000).toISOString();

describe('l’état de l’essai Pro', () => {
  it('aucun Pro : `aucun`', () => {
    expect(etatDeLEssai([], MAINTENANT)).toEqual({ etat: 'aucun', finLe: null, formule: null, payee: null });
  });

  it('un essai dont la fin est à venir : `en_cours`, avec sa fin', () => {
    const e = essai(3);
    expect(etatDeLEssai([e], MAINTENANT)).toEqual({ etat: 'en_cours', finLe: e.essaiFinLe, formule: 'pro', payee: null });
  });

  it('un essai fini dont la première facture a été payée (la période repoussée d’un mois) : `converti`', () => {
    const e = essai(20);
    expect(etatDeLEssai([{ ...e, periodeFin: plusUnMois(e.essaiFinLe!) }], MAINTENANT).etat).toBe('converti');
  });

  it('un essai écourté pour payer tout de suite (sa fin ramenée au paiement, la période d’un mois) : `converti`', () => {
    expect(etatDeLEssai([abo({ creeLe: ilYa(2), essaiFinLe: ilYa(1), periodeFin: dans(29) })], MAINTENANT).etat).toBe('converti');
  });

  it('un essai fini, vivant, sa première facture pas encore tranchée ou en retard : `impaye`', () => {
    expect(etatDeLEssai([essai(15)], MAINTENANT).etat).toBe('impaye');
    expect(etatDeLEssai([essai(18, { statut: 'en_retard' })], MAINTENANT).etat).toBe('impaye');
  });

  it('🔴 un essai dont la première facture a échoué, fini des jours plus tard par Stripe : `perdu`, jamais `converti`', () => {
    const e = essai(30, { statut: 'resilie' });
    const finiApresRelances = new Date(Date.parse(e.essaiFinLe!) + 9 * 86_400_000).toISOString();
    expect(etatDeLEssai([{ ...e, finiLe: finiApresRelances }], MAINTENANT).etat).toBe('perdu');
  });

  it('un essai résilié pendant l’essai, fini à sa fin : `perdu` ; résilié et le webhook de fin pas encore arrivé : `perdu`', () => {
    const e = essai(20, { statut: 'resilie' });
    expect(etatDeLEssai([{ ...e, finiLe: e.essaiFinLe, finPrevueLe: e.essaiFinLe }], MAINTENANT).etat).toBe('perdu');
    expect(etatDeLEssai([{ ...essai(15), finPrevueLe: essai(15).essaiFinLe }], MAINTENANT).etat).toBe('perdu');
  });

  it('un renouvellement en retard après un mois payé : il a payé, `converti`', () => {
    const e = essai(50, { statut: 'en_retard' });
    expect(etatDeLEssai([{ ...e, periodeFin: plusUnMois(e.essaiFinLe!) }], MAINTENANT).etat).toBe('converti');
  });

  it('🔴 la borne d’un jour est stricte : une période qui dépasse l’essai d’un jour pile n’est pas payée', () => {
    const e = essai(20);
    const unJourApres = Date.parse(e.essaiFinLe!) + 86_400_000;
    expect(aPaye({ ...e, periodeFin: new Date(unJourApres).toISOString() })).toBe(false);
    expect(aPaye({ ...e, periodeFin: new Date(unJourApres + 1).toISOString() })).toBe(true);
    expect(aPaye({ ...e, periodeFin: null })).toBe(false);
  });

  it('un Pro payé dès le départ : `paye_sans_essai` ; sans période payée (résilié aussitôt) : `aucun`', () => {
    expect(etatDeLEssai([abo({})], MAINTENANT).etat).toBe('paye_sans_essai');
    expect(etatDeLEssai([abo({ creeLe: ilYa(5), periodeFin: null, finiLe: ilYa(5), statut: 'resilie' })], MAINTENANT).etat).toBe('aucun');
  });

  it('un essai perdu, puis un Pro payé plus tard : l’espace est `converti`, la fin d’essai reste celle du premier', () => {
    const perdu = essai(60, { finiLe: ilYa(46), statut: 'resilie' });
    expect(etatDeLEssai([perdu, abo({ creeLe: ilYa(10), periodeFin: dans(20) })], MAINTENANT))
      .toEqual({ etat: 'converti', finLe: perdu.essaiFinLe, formule: 'pro', payee: 'pro' });
  });
});

/**
 * 🔴 L'ESSAI SANS CARTE (0363, depuis le 2026-12-17 le seul qui s'ouvre) vit sur l'espace, pas dans les abonnements : ne
 * lire qu'eux rendait `aucun` pour chaque essai ouvert depuis, et aucun essai Solo ne paraissait dans `/ops` (2026-12-27).
 */
describe('l’essai sans carte, Solo ou Pro, et la formule prise', () => {
  const solo = (finLe: string | null) => ({ formule: 'solo' as const, finLe });

  it('🔴 choisi sans canal relié : `en_attente`, sans fin ; lancé : `en_cours`, avec sa fin et sa formule', () => {
    expect(etatDeLEssai([], MAINTENANT, solo(null))).toEqual({ etat: 'en_attente', finLe: null, formule: 'solo', payee: null });
    expect(etatDeLEssai([], MAINTENANT, solo(dans(5)))).toEqual({ etat: 'en_cours', finLe: dans(5), formule: 'solo', payee: null });
    expect(etatDeLEssai([], MAINTENANT, { formule: 'pro', finLe: dans(12) })).toMatchObject({ etat: 'en_cours', formule: 'pro' });
  });

  it('🔴 fini sans rien payer : `perdu`, sa formule gardée ; un abonnement vivant qui n’a encore rien payé : `impaye`', () => {
    expect(etatDeLEssai([], MAINTENANT, solo(ilYa(2)))).toEqual({ etat: 'perdu', finLe: ilYa(2), formule: 'solo', payee: null });
    const sansPaiement = abo({ formule: 'solo', creeLe: ilYa(1), periodeFin: null });
    expect(etatDeLEssai([sansPaiement], MAINTENANT, solo(ilYa(2))).etat).toBe('impaye');
    expect(etatDeLEssai([{ ...sansPaiement, finiLe: ilYa(1), statut: 'resilie' }], MAINTENANT, solo(ilYa(2))).etat).toBe('perdu');
  });

  it('🔴 payé : `converti`, la formule payée à côté de la formule essayée (un essai Solo payé en Pro garde les deux)', () => {
    const fin = ilYa(3);
    expect(etatDeLEssai([abo({ formule: 'solo', creeLe: fin, periodeFin: dans(27) })], MAINTENANT, solo(fin)))
      .toEqual({ etat: 'converti', finLe: fin, formule: 'solo', payee: 'solo' });
    expect(etatDeLEssai([abo({ formule: 'pro', creeLe: fin, periodeFin: dans(27) })], MAINTENANT, solo(fin)))
      .toEqual({ etat: 'converti', finLe: fin, formule: 'solo', payee: 'pro' });
  });

  it('un Solo payé dès le départ : `paye_sans_essai`, payé en Solo ; la formule payée est celle du DERNIER abonnement payé', () => {
    expect(etatDeLEssai([abo({ formule: 'solo' })], MAINTENANT)).toEqual({ etat: 'paye_sans_essai', finLe: null, formule: null, payee: 'solo' });
    const pro = abo({ formule: 'pro', creeLe: ilYa(70), periodeFin: ilYa(10), finiLe: ilYa(10), statut: 'resilie' });
    expect(etatDeLEssai([pro, abo({ formule: 'solo', creeLe: ilYa(10), periodeFin: dans(20) })], MAINTENANT).payee).toBe('solo');
    // Un abonnement d'avant la colonne `formule` : le Pro.
    expect(etatDeLEssai([abo({})], MAINTENANT).payee).toBe('pro');
  });

  const l = (offre: LigneActivation['offre'], essai: EssaiDeLEspace) => ({ offre, essai });
  const AUCUN: EssaiDeLEspace = { etat: 'aucun', finLe: null, formule: null, payee: null };

  it('la formule prise : la payée, sinon l’essayée, sinon celle en place (le client d’une agence) ; `null` sans aucune', () => {
    expect(formulePrise(l('pro', { etat: 'converti', finLe: ilYa(3), formule: 'solo', payee: 'pro' }))).toBe('pro');
    expect(formulePrise(l('base', { etat: 'perdu', finLe: ilYa(3), formule: 'solo', payee: null }))).toBe('solo');
    expect(formulePrise(l('solo', AUCUN))).toBe('solo');
    expect(formulePrise(l('base', AUCUN))).toBeNull();
    expect(formulePrise(l('entreprise', AUCUN))).toBeNull();
  });

  it('🔴 le choix de l’écran : Solo garde un Solo essayé, payé ou en place, jamais un Pro ; un essai Solo payé en Pro est des deux', () => {
    const perduSolo = l('base', { etat: 'perdu', finLe: ilYa(3), formule: 'solo', payee: null });
    const proEnCours = l('pro', { etat: 'en_cours', finLe: dans(3), formule: 'pro', payee: null });
    const soloPuisPro = l('pro', { etat: 'converti', finLe: ilYa(3), formule: 'solo', payee: 'pro' });
    const parAgence = l('solo', AUCUN);
    const free = l('base', AUCUN);
    const garde = (c: Parameters<typeof garderFormule>[0]) => [perduSolo, proEnCours, soloPuisPro, parAgence, free].map((x) => garderFormule(c, x));
    expect(garde('toutes')).toEqual([true, true, true, true, true]);
    expect(garde('prise')).toEqual([true, true, true, true, false]);
    expect(garde('solo')).toEqual([true, false, true, true, false]);
    expect(garde('pro')).toEqual([false, true, true, false, false]);
  });

  it('une API d’avant (ni formule ni payée) : un essai reste « une formule prise », sans être rangé en Solo ni en Pro à tort', () => {
    const ancien = l('base', { etat: 'perdu', finLe: ilYa(3) });
    expect(formulePrise(ancien)).toBeNull();
    expect([garderFormule('prise', ancien), garderFormule('solo', ancien), garderFormule('pro', ancien)]).toEqual([true, false, false]);
    // Son offre en place, elle, se lit déjà.
    expect(garderFormule('solo', l('solo', { etat: 'aucun', finLe: null }))).toBe(true);
  });

  it('le bilan compte les essais en attente à part : ils ne pèsent ni pour ni contre le taux', () => {
    const b = bilanDesEssais([
      { essai: { etat: 'en_attente', finLe: null } }, { essai: { etat: 'converti', finLe: ilYa(3) } }, { essai: { etat: 'perdu', finLe: ilYa(3) } },
    ]);
    expect(b.parEtat.en_attente).toBe(1);
    expect(b.taux).toBe(0.5);
  });
});

const ligne = (o: Partial<LigneActivation> & { id: string }): LigneActivation => ({
  code: o.id.toUpperCase(), nom: o.id, creeLe: ilYa(30), offre: 'base', notre: false, numeroStatut: null,
  essai: { etat: 'aucun', finLe: null },
  etapes: { numero: null, agent: null, scenario: null, automation: null, bulle: null, modele: null, conversation: null },
  ...o,
});

describe('l’entonnoir et le bilan des essais', () => {
  const lignes = [
    ligne({ id: 'a', etapes: { numero: ilYa(29), agent: ilYa(28), scenario: null, automation: null, bulle: null, modele: ilYa(20), conversation: ilYa(19) }, essai: { etat: 'converti', finLe: ilYa(16) } }),
    ligne({ id: 'b', etapes: { numero: ilYa(10), agent: null, scenario: null, automation: null, bulle: null, modele: null, conversation: null }, essai: { etat: 'perdu', finLe: ilYa(2) } }),
    ligne({ id: 'c', essai: { etat: 'en_cours', finLe: dans(4) } }),
  ];

  it('l’inscription compte tout le monde, chaque étape ceux qui l’ont atteinte, dans l’ordre du parcours', () => {
    expect(entonnoir(lignes)).toEqual([
      { cle: 'inscription', nombre: 3 }, { cle: 'numero', nombre: 2 }, { cle: 'chat', nombre: 0 }, { cle: 'agent', nombre: 1 }, { cle: 'scenario', nombre: 0 },
      { cle: 'automation', nombre: 0 }, { cle: 'bulle', nombre: 0 }, { cle: 'modele', nombre: 1 }, { cle: 'conversation', nombre: 1 },
    ]);
  });

  it('🔴 le chat du site : compté à sa date, et une API d’avant, qui ne le dit pas, ne le compte pour personne (2026-12-24)', () => {
    const au = (e: (typeof lignes)[number]['etapes']) => entonnoir([{ etapes: e }]).find((x) => x.cle === 'chat')?.nombre;
    const { etapes } = ligne({ id: 'd' });
    expect([au(etapes), au({ ...etapes, chat: null }), au({ ...etapes, chat: ilYa(1) })]).toEqual([0, 0, 1]);
  });

  it('le taux de passage : convertis sur essais tranchés ; `null` tant qu’aucun n’est tranché', () => {
    const b = bilanDesEssais(lignes);
    expect(b.parEtat).toMatchObject({ converti: 1, perdu: 1, en_cours: 1, impaye: 0 });
    expect(b.taux).toBe(0.5);
    expect(bilanDesEssais([lignes[2]!]).taux).toBeNull();
  });

  it('J+n : les jours entiers depuis l’inscription, jamais négatifs', () => {
    expect(joursEntre(ilYa(30), ilYa(27))).toBe(3);
    expect(joursEntre(ilYa(1), ilYa(1))).toBe(0);
    expect(joursEntre(ilYa(1), ilYa(2))).toBe(0);
  });
});

describe('la limite de la lecture', () => {
  /** Un faux pool : la transaction passe, la requête rend `n` espaces nus. */
  const pool = (n: number, requetes: string[]) => ({
    connect: async () => ({
      query: async (sql: string, params?: unknown[]) => {
        requetes.push(params ? `${sql.trim().slice(0, 12)} ${JSON.stringify(params)}` : sql);
        if (!params) return { rows: [] };
        return {
          rows: Array.from({ length: n }, (_, i) => ({
            id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, name: `e${i}`, public_code: null,
            created_at: new Date(MAINTENANT.getTime() - i * 60_000), offre: i === 0 ? 'solo' : 'base', notre: false, numero_statut: null,
            // Le premier : un essai Solo sans carte en attente de son canal (sa fin `'infinity'` sort nulle de la requête).
            essai_formule: i === 0 ? 'solo' : null, essai_fin_le: null, par_agence: false,
            abonnements: [], numero_le: null, agent_le: null, scenario_le: null, automation_le: null, bulle_le: null,
            modele_le: null, conversation_le: null,
          })),
        };
      },
      release: () => {},
    }),
  });

  it('🔴 une de plus que la limite est lue : elle dit `tronquee`, et seule la limite est rendue', async () => {
    const requetes: string[] = [];
    const vue = await new PgActivationStore(pool(4, requetes) as never).lire(90, { maintenant: MAINTENANT, limite: 3 });
    expect(vue.tronquee).toBe(true);
    expect(vue.espaces).toHaveLength(3);
    // La transaction en lecture seule, le délai en `set local`, puis la requête avec la limite plus un et notre domaine.
    expect(requetes).toEqual([
      'begin', 'set transaction read only', `set local statement_timeout = '20s'`,
      `select\n    t ${JSON.stringify([90, 4, '%@messagingme.fr'])}`, 'commit',
    ]);
  });

  it('exactement la limite : rien n’est tronqué', async () => {
    const vue = await new PgActivationStore(pool(3, []) as never).lire(30, { maintenant: MAINTENANT, limite: 3 });
    expect(vue).toMatchObject({ jours: 30, tronquee: false, genereLe: MAINTENANT.toISOString() });
    expect(vue.espaces).toHaveLength(3);
  });

  it('🔴 l’essai sans carte de la ligne passe à l’état de l’essai : un Solo en attente, les autres sans rien', async () => {
    const vue = await new PgActivationStore(pool(2, []) as never).lire(30, { maintenant: MAINTENANT, limite: 3 });
    expect(vue.espaces.map((e) => [e.offre, e.essai, e.parAgence])).toEqual([
      ['solo', { etat: 'en_attente', finLe: null, formule: 'solo', payee: null }, false],
      ['base', { etat: 'aucun', finLe: null, formule: null, payee: null }, false],
    ]);
  });
});

const AUCUNE_ADRESSE: OpsActivationDeps['inscriptions'] = { lister: async () => ({ adresses: [], tronquee: false }) };

describe('GET /ops/inscriptions-sans-suite', () => {
  const acces = accesOps();
  const monter = (lister: OpsActivationDeps['inscriptions']['lister']) => buildServer({
    queue: new FakeQueue(), auth: acces.auth,
    opsActivation: { lecteur: { lire: async () => { throw new Error('non lu'); }, fil: async () => null, espacesDe: async () => [] }, inscriptions: { lister } },
  });
  const url = '/ops/inscriptions-sans-suite';

  it('🔴 ces adresses ne se lisent qu’avec une session d’exploitation', async () => {
    let lectures = 0;
    const vue = { tronquee: false, adresses: [{ email: 'a@b.fr', demandeeLe: MAINTENANT.toISOString(), langue: 'fr', offrePro: false, application: false, provenance: null, relances: [] }] };
    const server = monter(async () => { lectures += 1; return vue; });
    expect((await server.inject({ method: 'GET', url })).statusCode).toBe(401);
    expect(lectures).toBe(0);
    const r = await server.inject({ method: 'GET', url, headers: { authorization: `Bearer ${await acces.jeton(server)}` } });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual(vue);
    await server.close();
  });

  it('une lecture en échec : 503, sans détail', async () => {
    const server = monter(async () => { throw new Error('relation inscriptions_attente'); });
    const r = await server.inject({ method: 'GET', url, headers: { authorization: `Bearer ${await acces.jeton(server)}` } });
    expect(r.statusCode).toBe(503);
    expect(r.body).not.toContain('relation');
    await server.close();
  });

  it('🔴 l’envie de Solo que le magasin lit arrive à l’écran telle quelle (« voulait le Solo », 0393)', async () => {
    const lignes = [
      ligneAttente({ email: 'zoe@exemple.fr', offre_solo: true, provenance: 'google.com | /demarrer/' }),
      ligneAttente({ email: 'lea@exemple.fr', offre_pro: true }),
    ];
    const magasin = new PgInscriptionsSansSuite(fauxPool(lignes).pool as never);
    const server = monter(() => magasin.lister());
    const r = await server.inject({ method: 'GET', url, headers: { authorization: `Bearer ${await acces.jeton(server)}` } });
    expect(r.statusCode).toBe(200);
    expect(r.json<{ adresses: Array<Record<string, unknown>> }>().adresses.map((a) => ({ email: a.email, solo: a.offreSolo, pro: a.offrePro, agence: a.offreAgence }))).toEqual([
      { email: 'zoe@exemple.fr', solo: true, pro: false, agence: false },
      { email: 'lea@exemple.fr', solo: false, pro: true, agence: false },
    ]);
    await server.close();
  });
});

/** Un faux pool qui garde ses requêtes et rend les lignes données ; la vraie requête se joue en intégration. */
function fauxPool(lignes: unknown[]) {
  const requetes: string[] = [];
  return { requetes, pool: { query: async (sql: string) => { requetes.push(sql); return { rows: lignes, rowCount: lignes.length }; } } };
}
/** Une ligne de `lister`, telle que Postgres la rend. */
const ligneAttente = (o: Record<string, unknown>) => ({
  email: 'a@b.fr', demandee_le: MAINTENANT, langue: 'fr', offre_pro: false, offre_agence: false, offre_solo: false, application: false, provenance: null, relances: [], ...o,
});
/** Les éléments d'une liste SQL, coupée aux virgules hors parenthèses. */
function elements(liste: string): string[] {
  const sortie: string[] = [];
  let courant = '';
  let profondeur = 0;
  for (const c of liste) {
    if (c === '(') profondeur += 1;
    if (c === ')') profondeur -= 1;
    if (c === ',' && profondeur === 0) { sortie.push(courant.trim()); courant = ''; } else courant += c;
  }
  return [...sortie, courant.trim()];
}

describe('les adresses sans suite : ce que la personne voulait (0393)', () => {
  it('🔴 `lister` lit l’envie sur la DEMANDE de la personne, jamais sur une relance', async () => {
    const { pool, requetes } = fauxPool([ligneAttente({ offre_solo: true })]);
    const vue = await new PgInscriptionsSansSuite(pool as never).lister();
    expect(vue.adresses[0]).toMatchObject({ offreSolo: true, offrePro: false, offreAgence: false });
    const sql = requetes[0]!;
    // La sous-requête de la demande (`relance is null`) la porte, et la liste la rend.
    const demande = /from \(select distinct on \(lower\(email\)\)([^]*?)from inscriptions_attente where relance is null/.exec(sql)?.[1] ?? '';
    for (const colonne of ['offre_pro', 'offre_agence', 'offre_solo']) {
      expect(elements(demande), colonne).toContain(colonne);
      expect(elements(/^select ([^]*?)\s+from \(/.exec(sql)?.[1] ?? ''), colonne).toContain(`d.${colonne}`);
    }
  });

  it('🔴 `reserver` recopie chaque envie dans SA colonne : la relance d’un Solo reste un Solo', async () => {
    const { pool, requetes } = fauxPool([{ id: 'r1', email: 'zoe@exemple.fr', langue: 'fr' }]);
    expect(await new PgInscriptionsSansSuite(pool as never).reserver('d1', 1, 7 * 86_400_000)).toMatchObject({ id: 'r1', email: 'zoe@exemple.fr' });
    const sql = requetes[0]!;
    const colonnes = elements(/insert into inscriptions_attente \(([^)]*)\)/.exec(sql)?.[1] ?? '');
    const valeurs = elements(/\)\s+select ([^]*?)\s+from inscriptions_attente where id = \$1/.exec(sql)?.[1] ?? '');
    expect(valeurs).toHaveLength(colonnes.length);
    // Une liste d'insertion et une liste de valeurs s'alignent à la main : un rang décalé recopierait le Pro en Solo.
    for (const colonne of ['email', 'langue', 'offre_pro', 'offre_agence', 'offre_solo', 'pub_fbc', 'pub_fbp', 'provenance']) {
      expect(valeurs[colonnes.indexOf(colonne)], colonne).toBe(colonne);
    }
    // « Venue d'une application » ne se recopie pas : l'onglet qui attendait est fermé.
    expect(valeurs[colonnes.indexOf('application')]).toBe('false');
  });
});

describe('GET /ops/activation', () => {
  const acces = accesOps();
  const ops: Record<string, string> = {};
  beforeAll(async () => {
    const s = buildServer({ queue: new FakeQueue(), auth: acces.auth });
    ops.authorization = `Bearer ${await acces.jeton(s)}`;
    await s.close();
  });

  function monter(lire: (jours: CohorteJours) => Promise<VueActivation>) {
    const demandes: CohorteJours[] = [];
    const deps: OpsActivationDeps = {
      lecteur: { lire: async (jours) => { demandes.push(jours); return lire(jours); }, fil: async () => null, espacesDe: async () => [] },
      inscriptions: AUCUNE_ADRESSE,
    };
    return { server: buildServer({ queue: new FakeQueue(), auth: acces.auth, opsActivation: deps }), demandes };
  }
  const vue = (jours: CohorteJours): VueActivation => ({ jours, genereLe: MAINTENANT.toISOString(), tronquee: false, espaces: [ligne({ id: 'a' })] });

  it('🔴 sans session d’exploitation : refusée, le lecteur n’est pas appelé', async () => {
    const { server, demandes } = monter(async (j) => vue(j));
    const r = await server.inject({ method: 'GET', url: '/ops/activation' });
    expect(r.statusCode).toBe(401);
    expect(demandes).toEqual([]);
    await server.close();
  });

  it('sans paramètre, la fenêtre de 90 jours ; avec, celle demandée ; la vue passe telle quelle', async () => {
    const { server, demandes } = monter(async (j) => vue(j));
    const r1 = await server.inject({ method: 'GET', url: '/ops/activation', headers: ops });
    expect(r1.statusCode).toBe(200);
    expect(r1.json()).toEqual(vue(90));
    const r2 = await server.inject({ method: 'GET', url: '/ops/activation?jours=30', headers: ops });
    expect(r2.json().jours).toBe(30);
    expect(demandes).toEqual([90, 30]);
    await server.close();
  });

  it('une fenêtre hors des trois permises est refusée en 400, sans lecture', async () => {
    const { server, demandes } = monter(async (j) => vue(j));
    for (const q of ['jours=7', 'jours=abc', 'jours=90&jours=30', 'jours=']) {
      expect((await server.inject({ method: 'GET', url: `/ops/activation?${q}`, headers: ops })).statusCode, q).toBe(400);
    }
    expect(demandes).toEqual([]);
    await server.close();
  });

  it('une lecture en échec (délai, base) : 503 sans détail de la requête', async () => {
    const { server } = monter(async () => { throw new Error('canceling statement due to statement timeout'); });
    const r = await server.inject({ method: 'GET', url: '/ops/activation', headers: ops });
    expect(r.statusCode).toBe(503);
    expect(r.body).not.toContain('statement');
    await server.close();
  });

  it('sans lecteur, la route n’existe pas (l’écran le dit, comme les autres onglets)', async () => {
    const server = buildServer({ queue: new FakeQueue(), auth: acces.auth });
    expect((await server.inject({ method: 'GET', url: '/ops/activation', headers: ops })).statusCode).toBe(404);
    await server.close();
  });
});

describe('GET /ops/mes-espaces', () => {
  const acces = accesOps();
  const monter = (espacesDe: (adresse: string) => Promise<string[]>) => buildServer({
    queue: new FakeQueue(), auth: acces.auth,
    opsActivation: { lecteur: { lire: async () => { throw new Error('non lu'); }, fil: async () => null, espacesDe }, inscriptions: AUCUNE_ADRESSE },
  });

  it('🔴 l’adresse est celle de la session d’exploitation, jamais celle de la requête ; sans session, 401 sans lecture', async () => {
    const lues: string[] = [];
    const server = monter(async (adresse) => { lues.push(adresse); return ['t-1', 't-2']; });
    expect((await server.inject({ method: 'GET', url: '/ops/mes-espaces' })).statusCode).toBe(401);
    expect(lues).toEqual([]);
    const r = await server.inject({ method: 'GET', url: '/ops/mes-espaces?adresse=autre@exemple.test', headers: await acces.entetes(server) });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ adresse: ADRESSE_OPS, espaces: ['t-1', 't-2'] });
    expect(lues).toEqual([ADRESSE_OPS]);
    await server.close();
  });

  it('une lecture en échec : 503 sans détail', async () => {
    const server = monter(async () => { throw new Error('canceling statement'); });
    const r = await server.inject({ method: 'GET', url: '/ops/mes-espaces', headers: await acces.entetes(server) });
    expect(r.statusCode).toBe(503);
    expect(r.body).not.toContain('statement');
    await server.close();
  });
});

describe('le fil d’un espace : la fusion', () => {
  const t = (min: number): Date => new Date(MAINTENANT.getTime() + min * 60_000);
  const email = (o: Partial<LigneEmail>): LigneEmail => ({
    cle: 'bienvenue', occasion: 'bienvenue', statut: 'envoye', cree_le: t(10), envoye_le: t(11), livre_le: t(12),
    ouvert_le: null, clique_le: null, rebond_le: null, plainte_le: null, ...o,
  });

  it('du plus récent au plus ancien : création, actions, e-mails à leur envoi avec leur état', () => {
    const fil = fusionnerFil(t(0), [
      { at: t(5), action: 'numero.fenetre_ouverte', target_kind: 'tenant', target_id: 'x', canal: 'console', detail: { coexistence: true } },
      { at: t(15), action: 'numero.contact_perdu', target_kind: 'tenant', target_id: 'x', canal: 'console', detail: {} },
    ], [email({})]);
    expect(fil.map((e) => `${e.genre}:${e.quoi}`)).toEqual([
      'action:numero.contact_perdu', 'email:bienvenue', 'action:numero.fenetre_ouverte', 'espace:espace.cree',
    ]);
    const e = fil.find((x) => x.genre === 'email')!;
    expect(e.le).toBe(t(11).toISOString());
    expect(e.email).toEqual({ statut: 'envoye', livreLe: t(12).toISOString(), ouvertLe: null, cliqueLe: null, rebondLe: null, plainteLe: null });
    // Un détail vide ne s'affiche pas ; un détail plein passe tel quel.
    expect(fil[0]!.detail).toBeNull();
    expect(fil[2]!.detail).toEqual({ coexistence: true });
  });

  it('🔴 une ligne d’ouverture et de clic à LEUR heure, et seulement si la date existe', () => {
    const sans = fusionnerFil(t(0), [], [email({})]);
    expect(sans.filter((e) => e.genre !== 'espace' && e.genre !== 'email')).toEqual([]);
    const avec = fusionnerFil(t(0), [], [email({ ouvert_le: t(30), clique_le: t(31) })]);
    expect(avec.slice(0, 2).map((e) => [e.genre, e.le])).toEqual([
      ['email_clique', t(31).toISOString()], ['email_ouvert', t(30).toISOString()],
    ]);
  });

  it('un e-mail pas encore parti se place à sa réservation', () => {
    const fil = fusionnerFil(t(0), [], [email({ envoye_le: null, livre_le: null, statut: 'a_envoyer' })]);
    expect(fil[0]).toMatchObject({ genre: 'email', le: t(10).toISOString() });
  });
});

describe('le fil d’un espace : la lecture', () => {
  it('🔴 l’adresse d’un membre n’est jamais lue, deux paramètres de types distincts, tronqué au-delà des limites', async () => {
    const requetes: { sql: string; params?: unknown[] }[] = [];
    const pool = {
      connect: async () => ({
        query: async (sql: string, params?: unknown[]) => {
          requetes.push({ sql, params });
          if (sql.includes('from tenants')) {
            return { rows: [{ id: 'e1', name: 'Espace', public_code: 'skhk0c', origine: 'client_mcp', created_at: MAINTENANT }] };
          }
          if (sql.includes('from audit_log')) return { rows: [] };
          if (sql.includes('from emails_produit_envois')) {
            return { rows: Array.from({ length: 101 }, () => ({
              cle: 'b', occasion: 'b', statut: 'envoye', cree_le: MAINTENANT, envoye_le: null, livre_le: null,
              ouvert_le: null, clique_le: null, rebond_le: null, plainte_le: null,
            })) };
          }
          return { rows: [] };
        },
        release: () => {},
      }),
    };
    const vue = await new PgActivationStore(pool as never).fil('SKHK0C', { maintenant: MAINTENANT });
    expect(vue).toMatchObject({ code: 'skhk0c', nom: 'Espace', origine: 'client_mcp', tronque: true });
    expect(vue!.evenements.filter((e) => e.genre === 'email')).toHaveLength(100);
    const tenant = requetes.find((r) => r.sql.includes('from tenants'))!;
    expect(tenant.params).toEqual(['SKHK0C', null]);
    expect(requetes.map((r) => r.sql).join('\n')).not.toMatch(/actor_email|email from|i\.email/);
    expect(requetes.slice(0, 3).map((r) => r.sql)).toEqual(['begin', 'set transaction read only', `set local statement_timeout = '20s'`]);
  });

  it('un identifiant d’espace passe en second paramètre ; aucun espace : `null`', async () => {
    const params: unknown[][] = [];
    const pool = { connect: async () => ({ query: async (_s: string, p?: unknown[]) => { if (p) params.push(p); return { rows: [] }; }, release: () => {} }) };
    const id = '21606f39-a921-4abb-9c9d-05423fa42dd3';
    expect(await new PgActivationStore(pool as never).fil(id)).toBeNull();
    expect(params).toEqual([[id, id]]);
  });
});

describe('GET /ops/activation/:code/fil', () => {
  const acces = accesOps();
  const ops: Record<string, string> = {};
  beforeAll(async () => {
    const s = buildServer({ queue: new FakeQueue(), auth: acces.auth });
    ops.authorization = `Bearer ${await acces.jeton(s)}`;
    await s.close();
  });
  const vueFil: VueFil = {
    code: 'skhk0c', nom: 'Espace', creeLe: MAINTENANT.toISOString(), origine: null, genereLe: MAINTENANT.toISOString(),
    tronque: false, evenements: [],
  };
  function monter(fil: (code: string) => Promise<VueFil | null>) {
    const demandes: string[] = [];
    const deps: OpsActivationDeps = {
      lecteur: { lire: async () => { throw new Error('non attendu'); }, fil: async (c) => { demandes.push(c); return fil(c); }, espacesDe: async () => [] },
      inscriptions: AUCUNE_ADRESSE,
    };
    return { server: buildServer({ queue: new FakeQueue(), auth: acces.auth, opsActivation: deps }), demandes };
  }

  it('🔴 sans session d’exploitation : refusée, rien n’est lu', async () => {
    const { server, demandes } = monter(async () => vueFil);
    expect((await server.inject({ method: 'GET', url: '/ops/activation/skhk0c/fil' })).statusCode).toBe(401);
    expect(demandes).toEqual([]);
    await server.close();
  });

  it('la vue passe telle quelle ; un espace inconnu : 404 ; un code mal formé : 400 sans lecture', async () => {
    const { server, demandes } = monter(async (c) => (c === 'skhk0c' ? vueFil : null));
    const r = await server.inject({ method: 'GET', url: '/ops/activation/skhk0c/fil', headers: ops });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual(vueFil);
    expect((await server.inject({ method: 'GET', url: '/ops/activation/zzzzzz/fil', headers: ops })).statusCode).toBe(404);
    for (const c of ['ab', '%27or%201', 'a'.repeat(65)]) {
      expect((await server.inject({ method: 'GET', url: `/ops/activation/${c}/fil`, headers: ops })).statusCode, c).toBe(400);
    }
    expect(demandes).toEqual(['skhk0c', 'zzzzzz']);
    await server.close();
  });

  it('une lecture en échec : 503 sans détail de la requête', async () => {
    const { server } = monter(async () => { throw new Error('canceling statement due to statement timeout'); });
    const r = await server.inject({ method: 'GET', url: '/ops/activation/skhk0c/fil', headers: ops });
    expect(r.statusCode).toBe(503);
    expect(r.body).not.toContain('statement');
    await server.close();
  });
});
