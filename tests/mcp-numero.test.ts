import { describe, it, expect } from 'vitest';
import { randomBytes } from 'node:crypto';
import { OUTILS, outilsPour, type AppelantMcp, type DepsMcp, type OutilMcp } from '../src/mcp/outils';
import { DELAI_ATTENTE_MS, PAS_ATTENTE_MS, rappelDeLAbonnement, rappelDeLaSuiteDuPro } from '../src/mcp/outils-numero';
import type { EtatDeLEspace } from '../src/stripe/abonnements.pg';
import { RefusOutil } from '../src/mcp/saisie';
import type { Issue } from '../src/lib/issue';
import { signLienNumero, verifyLienNumero, DUREE_LIEN_NUMERO_MS } from '../src/auth/token';
import { empreinteEtat, type EtatConnexion } from '../src/otp/etat-connexion';
import { ETAPES_CARTE_META } from '../web/lib/partage/etapes-meta';
import { ETAPES_COMPTE_FOURNI, ETAPES_RELIER_APPLICATION } from '../web/lib/partage/etapes-application';
import { ETAPES_NUMERO_FOURNI } from '../web/lib/partage/etapes-numero-fourni';
import { COEXISTENCE_BOUTON } from '../web/lib/fenetre-meta';
import { BOUTON_REPRENDRE, creerAccompagnementConnexionNumeroMcp, lienDuServeur } from '../src/mcp/connexion-numero';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * LES OUTILS DE LA CONNEXION DU NUMÉRO (lot 3c, livraison A, tâche 4). `start_whatsapp_connection` donne le lien qui
 * ouvre la page de connexion sans la console ; `watch_whatsapp_connection` attend le prochain changement (numéro
 * attribué, code, connexion) et rend le code pour que Claude l'affiche dans le terminal.
 */
const SECRET = randomBytes(32).toString('hex');
const PERSONNE = { userId: 'u-admin', autorisationId: 'aut-1' };
const VIDE: EtatConnexion = { fourni: null, code: null, connecte: null, abonnement: null, inclusDansLePro: false };
const outil = (nom: string): OutilMcp => OUTILS.find((o) => o.nom === nom)!;

/** Une horloge simulée : `attendre` avance le temps, et chaque lecture de l'état est comptée avec son heure. */
function monter(etats: (t: number) => EtatConnexion, o: {
  portail?: Issue<{ url: string }>; abonnement?: EtatDeLEspace | null; proVivant?: boolean; suite?: { finPrevueLe: Date | null; rendreNumero: boolean };
  /** Notre numéro WhatsApp d'aide montré à cet espace ; `panne` : sa lecture échoue. */
  numeroAide?: string | null | 'panne';
  /** L'espace est celui d'une agence, ou de son marchand (0367). */
  agence?: 'agence' | 'marchand';
  /** Une ligne du Crédit WhatsApp active sur un numéro qui ne garde pas l'application (lot 3v-2b). */
  ligneActive?: boolean;
  /** L'option payée (ses places), à jour ou en retard ; sans ligne posée, l'état de la ligne est « en attente ». */
  option?: 'actif' | 'en_retard';
  offre?: 'base' | 'pro' | 'business' | 'entreprise';
  /** La lecture des lignes en panne. */
  lecturePanne?: boolean;
  /**
   * Un numéro connecté avec sa carte chez Meta (`numeroAvecCarte`, décision du 2026-11-13) : une suite de réponses, la
   * dernière répétée (le numéro relié avant sa marque, la course du lot 3v-2b).
   */
  avecCarte?: boolean | boolean[];
  /** Le numéro est arrivé par la fenêtre du partenaire et attend sa ligne (`attendLigne`). */
  attendLigne?: boolean;
} = {}) {
  let t = 1_000_000;
  const lectures: Array<{ tenant: string; t: number }> = [];
  const lecturesCarte: number[] = [];
  const portails: Array<{ tenant: string; payeur: string }> = [];
  const paiements: Array<{ tenant: string; payeur: string }> = [];
  const couteux: string[] = [];
  const rendus: Array<{ tenant: string; rendre: boolean }> = [];
  const lireEtat = async (tenant: string) => { lectures.push({ tenant, t }); return etats(t); };
  const creditWhatsapp = {
    option: {
      offre: async () => o.offre ?? 'pro', optionPrenable: async () => true,
      options: { enCours: async () => (o.option ? { places: 1, statut: o.option } : null) },
      numeroAvecCarte: async () => {
        lecturesCarte.push(t);
        return Array.isArray(o.avecCarte) ? (o.avecCarte.length > 1 ? o.avecCarte.shift()! : o.avecCarte[0]!) : o.avecCarte ?? false;
      },
    },
    vue: {
      lignes: async () => { if (o.lecturePanne) throw new Error('base injoignable'); return o.ligneActive ? [{ arreteeLe: null }] : []; },
      numeros: async () => [{ coexistence: false, delie: false, attendLigne: o.attendLigne ?? false }],
    },
  };
  const connexion = creerAccompagnementConnexionNumeroMcp({
    signerLien: (l) => signLienNumero(l, SECRET),
    etat: lireEtat,
    urlConsole: 'https://console.exemple.test',
    attendre: async (ms) => { t += ms; },
    maintenant: () => t,
    numeroAide: async () => { if (o.numeroAide === 'panne') throw new Error('base injoignable'); return o.numeroAide ?? null; },
    creditWhatsapp,
  });
  const deps = {
    offres: { offreDe: async () => ({ agence: o.agence === undefined ? null : { role: o.agence } }) },
    numero: {
      connexion,
      etat: lireEtat,
      ouvrirPortail: async (tenant: string, payeur: string) => {
        portails.push({ tenant, payeur });
        return o.portail ?? { ok: true as const, valeur: { url: 'https://billing.stripe.com/p/session/x' } };
      },
      abonnement: async () => (o.abonnement === undefined ? null : o.abonnement),
      ouvrirAbonnement: async (tenant: string, payeur: string) => {
        paiements.push({ tenant, payeur });
        return { ok: true as const, valeur: { url: 'https://checkout.stripe.com/c/pay/cs_reabo' } };
      },
      suiteDuPro: async () => o.suite ?? null,
      rendreLeNumero: async (tenant: string, rendre: boolean) => { rendus.push({ tenant, rendre }); return o.proVivant ?? true; },
    },
    // Les lectures de l'état de la ligne (`lireEtatLigne`) : une ligne active, ou aucune (une option jamais prise).
    agentIa: {
      creditWhatsapp,
    },
    couteux: { consommer: async (tenant: string) => { couteux.push(tenant); return { accepte: true, attenteMs: 0 }; } },
  } as unknown as DepsMcp;
  return { deps, lectures, lecturesCarte, debut: t, maintenant: () => t, portails, couteux, paiements, rendus };
}

/** Le contenu vérifié du jeton d'un lien, sans son heure d'émission. */
async function jetonDe(lien: string | null | undefined): Promise<Record<string, unknown>> {
  const lu = await verifyLienNumero(lien!.split('#')[1]!, SECRET);
  if (lu === null) throw new Error(`lien invalide : ${lien}`);
  const { emisLe: _emisLe, ...reste } = lu;
  return reste;
}
const A_QUI = { tenantId: 't1', userId: 'u-admin' };
const appelant = (o: Partial<AppelantMcp> = {}): AppelantMcp => ({ ia: null, sansVente: false, voit: () => true, acces: 'cle:essai', ...o });

const FOURNI_ATTRIBUE: EtatConnexion = { ...VIDE, fourni: '+441235619343' };
/** Relié par QR code : son compte de l'application vaut « connecté », sous son numéro. */
const PAR_QR_CODE: EtatConnexion = {
  ...VIDE, connecte: { chiffres: '441555479304', aActiver: false }, application: { statut: 'relie', numero: '441555479304' },
};
const COUPEE: EtatConnexion = { ...VIDE, connecte: { chiffres: '33600000000', aActiver: false, coexistence: true, coupee: true } };
const compteApplication = (statut: 'en_attente' | 'sommeil' | 'deconnecte' | 'banni' | 'retire'): EtatConnexion =>
  ({ ...VIDE, application: { statut, numero: '441555479304' } });

/** Les reprises que le serveur connaît, et le mode qu'il signe lui-même pour chacune. */
const REPRISES: ReadonlyArray<readonly [string, EtatConnexion, string]> = [
  ['coexistence coupée par Meta', COUPEE, 'coexistence'],
  ['relié par QR code', PAR_QR_CODE, 'coexistence'],
  ['compte endormi', compteApplication('sommeil'), 'coexistence'],
  ['appareil retiré', compteApplication('deconnecte'), 'coexistence'],
  ['numéro fourni, fenêtre de Meta', { ...FOURNI_ATTRIBUE, destination: 'api' }, 'fourni'],
  ['numéro fourni, compte à créer', { ...FOURNI_ATTRIBUE, destination: 'application' }, 'fourni_application'],
  ['numéro fourni, compte créé', { ...FOURNI_ATTRIBUE, destination: 'application', codeDejaCapte: true }, 'coexistence'],
];
/** Les états où rien ne dit la voie : la page pose ses questions. */
const SANS_REPRISE: ReadonlyArray<readonly [string, EtatConnexion]> = [
  ['rien', VIDE],
  ['une destination retenue sans numéro attribué (changement d’avis avant de payer)', { ...VIDE, destination: 'application' }],
  ['la même, par la fenêtre de Meta', { ...VIDE, destination: 'api' }],
  ['numéro fourni, destination inconnue', { ...FOURNI_ATTRIBUE, codeDejaCapte: true }],
  ['QR code préparé et jamais scanné : rien ne prouve que son numéro est dans l’application', compteApplication('en_attente')],
  ['numéro coupé par WhatsApp', compteApplication('banni')],
  ['compte retiré', compteApplication('retire')],
];

describe('start_whatsapp_connection', () => {
  const demarrer = (etat: EtatConnexion, args: Record<string, unknown> = {}, qui?: AppelantMcp, o: Parameters<typeof monter>[1] = {}) =>
    outil('start_whatsapp_connection').executer(monter(() => etat, o).deps, 't1', args, PERSONNE, 'mcp', qui) as Promise<Record<string, string>>;

  it('🔴 sa trace au journal compte les IA restées sur l’ancienne liste : le mode hérité, d’une liste fermée, jamais le numéro', () => {
    const trace = outil('start_whatsapp_connection').detailTrace!;
    expect(trace({ mode: 'coexistence' })).toEqual({ mode_herite: 'coexistence' });
    expect(trace({ mode: 'apporte', filiere: 'application', numero: '+33600000000' })).toEqual({ mode_herite: 'apporte' });
    expect(trace({ mode: '<script>' })).toEqual({ mode_herite: 'inconnu' });
    expect(trace({})).toEqual({});
  });

  it('🔴 rend un lien vers /brancher, le jeton APRÈS le #, signé pour cet espace et cette personne, SANS mode', async () => {
    const { deps, debut } = monter(() => VIDE);
    const r = await outil('start_whatsapp_connection').executer(deps, 't1', {}, PERSONNE) as Record<string, string>;
    expect(r.url!.split('#')[0]).toBe('https://console.exemple.test/brancher');
    expect(await jetonDe(r.url)).toEqual(A_QUI);
    expect(r.expire_le).toBe(new Date(debut + DUREE_LIEN_NUMERO_MS).toISOString());
  });

  it('🔴 un mode, une filière ou un numéro reçus d’une ancienne liste ne changent rien au lien', async () => {
    for (const mode of ['fourni', 'apporte', 'coexistence', 'fourni_application', 'autre']) {
      expect(await jetonDe((await demarrer(VIDE, { mode, filiere: 'application', numero: '+33600000000' })).url), mode).toEqual(A_QUI);
    }
  });

  it('🔴 une reprise que le serveur connaît : il signe lui-même le mode, quoi que l’IA envoie', async () => {
    for (const [cas, etat, mode] of REPRISES) {
      for (const args of [{}, { mode: 'apporte' }]) expect(await jetonDe((await demarrer(etat, args)).url), cas).toEqual({ ...A_QUI, mode });
    }
  });

  it('🔴 sans reprise connue, aucun mode : un numéro coupé par WhatsApp ou une destination inconnue passent par les questions', async () => {
    for (const [cas, etat] of SANS_REPRISE) expect(await jetonDe((await demarrer(etat)).url), cas).toEqual(A_QUI);
  });

  it('la filière « application » n’est lue que pour un QR code préparé et pas encore scanné', async () => {
    const herite = { mode: 'apporte', filiere: 'application' };
    expect(await jetonDe((await demarrer(compteApplication('en_attente'), herite)).url)).toEqual({ ...A_QUI, mode: 'apporte', filiere: 'application' });
    expect(await jetonDe((await demarrer({ ...compteApplication('en_attente'), fourni: '+441555479304' }, herite)).url))
      .toEqual({ ...A_QUI, mode: 'fourni', filiere: 'application' });
    for (const [cas, etat, mode] of REPRISES) {
      expect(lienDuServeur(etat, 'application'), cas).toEqual({ mode });
    }
  });

  it('🔴 essai 99 et onboarding du 2026-11-07 : la consigne porte l’adresse EN ENTIER, hors bloc de code, la page gardée ouverte', async () => {
    for (const etat of [VIDE, ...REPRISES.map(([, e]) => e)]) {
      const r = await demarrer(etat);
      // Claude avait écrit « j'ai généré le lien » sans le lien : la personne ne voit pas le résultat de l'outil.
      expect(r.consigne).toMatch(/en entier/i);
      expect(r.consigne).toContain(r.url!);
      expect(r.consigne).toMatch(/bloc de code/);
      expect(r.consigne).toMatch(/ouverte jusqu’au bout/);
      expect(r.consigne).toMatch(/watch_whatsapp_connection/);
      expect(r.consigne).toMatch(/sans rendre la main/);
    }
  });

  it('🔴 la consigne laisse les questions à la page : ni prix, ni étapes, ni voie ; une reprise dit que la page reprend', async () => {
    const { consigne } = await demarrer(VIDE);
    expect(consigne).toMatch(/quelques questions/);
    expect(consigne).toMatch(/ne choisis rien à sa place/);
    expect(consigne).not.toMatch(/€|carte|numéro fourni|application|1\)/);
    for (const [cas, etat] of REPRISES) {
      const reprise = (await demarrer(etat)).consigne!;
      expect(reprise, cas).toMatch(/reprend là où la connexion s’est arrêtée/);
      expect(reprise, cas).not.toMatch(/quelques questions/);
    }
  });

  it('🔴 refuse un numéro déjà connecté, ou relié et pas encore activé par Meta, quoi que l’IA envoie', async () => {
    for (const args of [{}, { mode: 'coexistence' }, { mode: 'fourni' }]) {
      await expect(demarrer({ ...VIDE, connecte: { chiffres: '33600000000', aActiver: false } }, args))
        .rejects.toThrow('Cet espace a déjà un numéro WhatsApp connecté : il n’y a rien à brancher.');
      await expect(demarrer({ ...VIDE, connecte: { chiffres: '33600000000', aActiver: true } }, args)).rejects.toThrow(/Activer le numéro/);
    }
    await expect(demarrer({ ...VIDE, connecte: { chiffres: '33600000000', aActiver: false } })).rejects.toBeInstanceOf(RefusOutil);
  });

  it('🔴 le lien porte le nom de l’IA quand il est connu, et rien sinon', async () => {
    expect(await jetonDe((await demarrer(VIDE, {}, appelant({ ia: 'Hermes Agent' }))).url)).toEqual({ ...A_QUI, ia: 'Hermes Agent' });
    expect(await jetonDe((await demarrer(COUPEE, {}, appelant({ ia: 'Muse' }))).url)).toEqual({ ...A_QUI, mode: 'coexistence', ia: 'Muse' });
    expect(await jetonDe((await demarrer(VIDE, {}, appelant())).url)).toEqual(A_QUI);
  });

  it('🔴 notre numéro payant se tait pour un client d’OpenAI, et dans l’espace d’une agence ou de son marchand', async () => {
    expect(await jetonDe((await demarrer(VIDE, {}, appelant({ sansVente: true }))).url)).toEqual({ ...A_QUI, sansVente: true });
    for (const agence of ['agence', 'marchand'] as const) {
      expect(await jetonDe((await demarrer(VIDE, {}, appelant(), { agence })).url), agence).toEqual({ ...A_QUI, sansVente: true });
    }
  });
});

describe('watch_whatsapp_connection', () => {
  const ATTRIBUE: EtatConnexion = { ...VIDE, fourni: '+441235619343' };

  it('🔴 une coexistence coupée par Meta n’est pas « connectée » : l’IA le dit, et l’attente continue avec le lien qui la refait', async () => {
    const r = await outil('watch_whatsapp_connection').executer(monter(() => COUPEE).deps, 't1', {}, PERSONNE) as Record<string, unknown>;
    expect(r.etat).toMatchObject({ connecte: false, coexistence: false, coexistence_coupee: true });
    expect(r.suite).toMatch(/Meta a coupé la liaison/);
    expect(r.suite).toContain(String(r.lien));
    expect(r.suite).toMatch(/coexistence vaut true/);
    // L'état reste coupé jusqu'au bout : renvoyer à start_whatsapp_connection tournerait en rond.
    expect(r.suite).not.toMatch(/(appelle|rappelle) start_whatsapp_connection/i);
    // La raison de Meta, quand il l'a donnée : jamais « deux semaines sans l'ouvrir » pour un numéro passé dans l'autre application.
    const PASSE: EtatConnexion = { ...COUPEE, connecte: { ...COUPEE.connecte!, raisonCoupure: 'BUSINESS_DOWNGRADE' } };
    const passe = await outil('watch_whatsapp_connection').executer(monter(() => PASSE).deps, 't1', {}, PERSONNE) as Record<string, unknown>;
    expect(passe.suite).toMatch(/l’application WhatsApp ordinaire/);
    expect(passe.suite).not.toMatch(/deux semaines/);
  });
  const AVEC_CODE: EtatConnexion = { ...ATTRIBUE, code: { code: '123456', recuLe: '2026-10-06T08:53:01.000Z' } };

  it('sans état connu : rend tout de suite, une seule lecture', async () => {
    const { deps, lectures } = monter(() => ATTRIBUE);
    const r = await outil('watch_whatsapp_connection').executer(deps, 't1', {}, PERSONNE) as Record<string, unknown>;
    expect(lectures).toHaveLength(1);
    expect(r.change).toBe(true);
    expect(r.empreinte).toBe(empreinteEtat(ATTRIBUE));
  });

  it('rend dès que l’état change, avec le code en clair pour que Claude l’affiche', async () => {
    const { deps, debut, maintenant } = monter((t) => (t >= 1_000_000 + 6_000 ? AVEC_CODE : ATTRIBUE));
    const r = await outil('watch_whatsapp_connection').executer(deps, 't1', { etat_connu: empreinteEtat(ATTRIBUE) }, PERSONNE) as Record<string, unknown>;
    expect(r.change).toBe(true);
    expect(r.code).toBe('123456');
    expect(r.empreinte).toBe(empreinteEtat(AVEC_CODE));
    expect(maintenant() - debut).toBe(6_000);
  });

  it(`🔴 sans changement : rend au plus tard à ${DELAI_ATTENTE_MS / 1000} s, sans aucune lecture au-delà`, async () => {
    const { deps, lectures, debut, maintenant } = monter(() => ATTRIBUE);
    const r = await outil('watch_whatsapp_connection').executer(deps, 't1', { etat_connu: empreinteEtat(ATTRIBUE) }, PERSONNE) as Record<string, unknown>;
    expect(r.change).toBe(false);
    expect(lectures.every((l) => l.t - debut <= DELAI_ATTENTE_MS)).toBe(true);
    expect(maintenant() - debut).toBeLessThanOrEqual(DELAI_ATTENTE_MS);
    expect(lectures.length).toBe(Math.floor(DELAI_ATTENTE_MS / PAS_ATTENTE_MS) + 1);
    expect(lectures.every((l) => l.tenant === 't1')).toBe(true);
  });

  it('le délai passe sous les 45 s du proxy de l’API, avec de la marge', () => {
    expect(DELAI_ATTENTE_MS).toBeLessThanOrEqual(30_000);
  });

  it('🔴 essai 99 : numéro attribué sans code, la suite dit où être (la page, la fenêtre de Meta, CE numéro)', async () => {
    const { deps } = monter(() => ATTRIBUE);
    const r = await outil('watch_whatsapp_connection').executer(deps, 't1', {}, PERSONNE) as Record<string, unknown>;
    expect(String(r.suite)).toMatch(/\+441235619343/);
    expect(String(r.suite)).toMatch(/fenêtre de Meta/);
    expect(String(r.suite)).toMatch(/etat_connu/);
  });

  it('🔴 2026-11-17 : l’application WhatsApp a appelé le numéro, la suite dit qu’il se saisit dans la fenêtre de Meta, pas dans l’application', async () => {
    const etat: EtatConnexion = { ...ATTRIBUE, appelApplication: true };
    const { deps } = monter(() => etat);
    const r = await outil('watch_whatsapp_connection').executer(deps, 't1', {}, PERSONNE) as Record<string, unknown>;
    expect(String(r.suite)).toMatch(/saisi dans une application WhatsApp/);
    expect(String(r.suite)).toMatch(/fenêtre de Meta/);
    expect(String(r.suite)).toMatch(/etat_connu/);
    // L'empreinte change : Claude, qui attendait le numéro attribué, voit l'appel arriver.
    expect(empreinteEtat(etat)).not.toBe(empreinteEtat(ATTRIBUE));
  });

  it('🔴 essai 99 : le code arrivé, la suite dit de le lire à la personne pour la fenêtre de Meta', async () => {
    const { deps } = monter(() => AVEC_CODE);
    const r = await outil('watch_whatsapp_connection').executer(deps, 't1', {}, PERSONNE) as Record<string, unknown>;
    expect(r.code).toBe('123456');
    expect(String(r.suite)).toMatch(/code/);
    expect(String(r.suite)).toMatch(/fenêtre de Meta/);
  });

  it('🔴 essai 99 : connecté, la suite fait relire get_setup_state (Claude annonçait 0 € après le crédit offert)', async () => {
    const { deps } = monter(() => ({ ...ATTRIBUE, connecte: { chiffres: '441235619343', aActiver: false } }));
    const r = await outil('watch_whatsapp_connection').executer(deps, 't1', {}, PERSONNE) as Record<string, unknown>;
    expect(String(r.suite)).toMatch(/get_setup_state/);
    // Le crédit offert est écrit quelques secondes APRÈS la liaison (relecture du lot) : une seconde lecture.
    expect(String(r.suite)).toMatch(/quelques secondes/);
  });

  it('🟡 payé, la réserve vidée entre-temps : la suite dit « en préparation », jamais « rien n’a bougé »', async () => {
    const { deps } = monter(() => ({ ...VIDE, abonnement: { statut: 'actif', periodeFin: '2026-11-13T09:00:00.000Z' } }));
    const r = await outil('watch_whatsapp_connection').executer(deps, 't1', {}, PERSONNE) as Record<string, unknown>;
    expect(String(r.suite)).toMatch(/préparation/);
    expect(String(r.suite)).not.toMatch(/Rien n’a encore bougé/);
  });

  it('rien encore : la suite dit de redonner le lien si la personne revient', async () => {
    const { deps } = monter(() => VIDE);
    const r = await outil('watch_whatsapp_connection').executer(deps, 't1', {}, PERSONNE) as Record<string, unknown>;
    expect(String(r.suite)).toMatch(/lien/);
    expect(String(r.suite)).toMatch(/etat_connu/);
  });

  /**
   * L'onboarding du 2026-11-07 : Claude a dit « ce lien expire à 19 h 19, je surveille », sans jamais écrire le lien, et
   * a tourné 2 min 30 dans l'attente. Tant que rien n'a bougé, l'attente redonne un lien neuf et exige qu'il soit écrit.
   */
  it('🔴 rien n’a bougé : l’attente rend un lien neuf, le même que start donnerait, quoi que l’IA envoie', async () => {
    const cas: Array<readonly [string, EtatConnexion]> = [
      ...SANS_REPRISE,
      // Les reprises où la personne n'a peut-être jamais eu le lien : pas un numéro déjà attribué dont elle suit les étapes.
      ...REPRISES.filter(([, e]) => e.fourni === null && e.application?.statut !== 'relie').map(([c, e]) => [c, e] as const),
    ];
    for (const [nom, etat] of cas) {
      for (const args of [{}, { mode: 'fourni' }, { mode: 'inconnu' }]) {
        const { deps } = monter(() => etat);
        const r = await outil('watch_whatsapp_connection').executer(deps, 't1', args, PERSONNE, 'mcp', appelant({ ia: 'Muse', sansVente: true })) as { lien: string | null; suite: string };
        expect(r.lien, nom).toMatch(/^https:\/\/console\.exemple\.test\/brancher#/);
        expect(await jetonDe(r.lien), nom).toEqual({ ...A_QUI, ...lienDuServeur(etat), ia: 'Muse', sansVente: true });
        expect(r.suite, nom).toContain(r.lien!);
        expect(r.suite, nom).toMatch(/ne voit pas/);
        // Pas de répétition à chaque tour : seulement si son dernier message ne contenait aucun lien de connexion, et
        // chaque réponse en porte un neuf qui vaut les précédents.
        expect(r.suite, nom).toMatch(/dernier message/);
        expect(r.suite, nom).toMatch(/ils se valent/);
      }
    }
  });

  it('🔴 dans l’espace d’une agence, le lien neuf de l’attente tait aussi notre numéro payant', async () => {
    const { deps } = monter(() => VIDE, { agence: 'marchand' });
    const r = await outil('watch_whatsapp_connection').executer(deps, 't1', {}, PERSONNE) as { lien: string };
    expect(await jetonDe(r.lien)).toEqual({ ...A_QUI, sansVente: true });
  });

  /**
   * La suite de Johan (2026-11-06) : un numéro fourni déjà dans l'application, son compte créé, se garde par la fenêtre de
   * Meta. Passé l'heure du lien, l'attente en redonne un neuf, sur cette étape.
   */
  it('🔴 la reprise prescrite (numéro fourni dans l’application, compte créé) : le lien neuf qui garde l’application', async () => {
    const REPRISE: EtatConnexion = { ...VIDE, fourni: '+441235619343', destination: 'application', codeDejaCapte: true };
    const { deps } = monter(() => REPRISE);
    const r = await outil('watch_whatsapp_connection').executer(deps, 't1', {}, PERSONNE) as { lien: string | null; suite: string };
    expect(await jetonDe(r.lien)).toEqual({ ...A_QUI, mode: 'coexistence' });
    expect(r.suite).toContain(r.lien!);
  });

  it('🔴 dès qu’un signe arrive (numéro attribué, code, numéro connecté, paiement), plus de lien ni de rappel', async () => {
    const signes: EtatConnexion[] = [
      ATTRIBUE, AVEC_CODE,
      { ...ATTRIBUE, connecte: { chiffres: '441235619343', aActiver: false } },
      { ...VIDE, abonnement: { statut: 'actif', periodeFin: '2026-11-13T09:00:00.000Z' } },
    ];
    for (const etat of signes) {
      const { deps } = monter(() => etat);
      const r = await outil('watch_whatsapp_connection').executer(deps, 't1', { mode: 'fourni' }, PERSONNE) as { lien: string | null; suite: string };
      expect(r.lien).toBeNull();
      expect(r.suite).not.toMatch(/ne voit pas/);
    }
  });

  it('🔴 relié mais pas encore activé par Meta : ni « connecté » ni « fini », et Claude le dit', async () => {
    const { deps } = monter(() => ({ ...ATTRIBUE, connecte: { chiffres: '441235619343', aActiver: true } }));
    const r = await outil('watch_whatsapp_connection').executer(deps, 't1', {}, PERSONNE) as Record<string, unknown>;
    expect(r.etat).toMatchObject({ connecte: false, a_activer: true });
    expect(String(r.suite)).toMatch(/activ/);
    expect(String(r.suite)).not.toMatch(/fini/);
  });

  it('le paiement confirmé réveille l’attente, et l’état dit l’abonnement et sa prochaine échéance', async () => {
    const PAYE: EtatConnexion = { ...VIDE, abonnement: { statut: 'actif', periodeFin: '2026-11-06T09:00:00.000Z' } };
    const { deps } = monter((t) => (t >= 1_000_000 + 4_000 ? PAYE : VIDE));
    const r = await outil('watch_whatsapp_connection').executer(deps, 't1', { etat_connu: empreinteEtat(VIDE) }, PERSONNE) as Record<string, unknown>;
    expect(r.change).toBe(true);
    expect(r.etat).toMatchObject({ abonnement: 'actif', prochaine_echeance: '2026-11-06T09:00:00.000Z' });
  });

  it('pas de code tant qu’il n’est pas arrivé ; le numéro connecté est dit', async () => {
    const { deps } = monter(() => ({ ...ATTRIBUE, connecte: { chiffres: '441235619343', aActiver: false } }));
    const r = await outil('watch_whatsapp_connection').executer(deps, 't1', {}, PERSONNE) as Record<string, unknown>;
    expect(r.code).toBeNull();
    expect(r.etat).toMatchObject({ numero_fourni: '+441235619343', numero_connecte: '+441235619343', connecte: true, a_activer: false });
  });
});

describe('les outils de l’abonnement du numéro (livraison B)', () => {
  it('get_number_subscription : le statut, la prochaine échéance, le numéro fourni ; et sans abonnement, null', async () => {
    const { deps } = monter(() => ({ ...VIDE, fourni: '+441235619343', abonnement: { statut: 'en_retard', periodeFin: '2026-11-06T09:00:00.000Z' } }));
    expect(await outil('get_number_subscription').executer(deps, 't1', {}, null))
      .toEqual({
        abonnement: 'en_retard', prochaine_echeance: '2026-11-06T09:00:00.000Z', numero_fourni: '+441235619343', prix: '3,50\u00a0€ HT par mois',
        inclus_dans_le_pro: false, etat: null, fin_prevue: null, coupure_le: null, liberation_le: null,
      });
    const sans = monter(() => VIDE).deps;
    expect(await outil('get_number_subscription').executer(sans, 't1', {}, null)).toMatchObject({ abonnement: null, prochaine_echeance: null });
  });

  it('🔴 J4 : en Pro, get_number_subscription dit que le numéro est inclus, sans prix ; l’état de la connexion aussi', async () => {
    const { deps } = monter(() => ({ ...VIDE, fourni: '+441235619343', inclusDansLePro: true }));
    expect(await outil('get_number_subscription').executer(deps, 't1', {}, null))
      .toMatchObject({ abonnement: null, inclus_dans_le_pro: true, prix: 'inclus en formule Pro' });
    expect(outil('get_number_subscription').description).toMatch(/inclus_dans_le_pro/);
    const r = await outil('watch_whatsapp_connection').executer(deps, 't1', {}, PERSONNE) as Record<string, unknown>;
    expect(r.etat).toMatchObject({ inclus_dans_le_pro: true });
  });

  it('🔴 lot 2 du 2026-11-17 : en essai du Pro, le prix du numéro dit la déduction de la première facture ET le non-remboursement (lot 5)', async () => {
    const enEssai = monter(() => ({ ...VIDE, essaiPro: true }));
    expect(await outil('get_number_subscription').executer(enEssai.deps, 't1', {}, null))
      .toMatchObject({ inclus_dans_le_pro: false, prix: '3,50\u00a0€ HT par mois, déduits de la première facture de formule Pro, non remboursés sans formule Pro au bout de l’essai (essai en cours)' });
    // Hors essai, le prix seul.
    expect(await outil('get_number_subscription').executer(monter(() => VIDE).deps, 't1', {}, null)).toMatchObject({ prix: '3,50\u00a0€ HT par mois' });
    // Hors de l'euro, le prix de la grille dans la devise de l'espace.
    expect(await outil('get_number_subscription').executer(monter(() => ({ ...VIDE, devise: 'try' })).deps, 't1', {}, null)).toMatchObject({ prix: '219\u00a0₺ HT par mois' });
  });

  it('🔴 manage_number_subscription : le portail de Stripe au nom de la personne, compté dans les opérations lourdes', async () => {
    const { deps, portails, couteux } = monter(() => VIDE);
    expect(await outil('manage_number_subscription').executer(deps, 't1', {}, PERSONNE)).toEqual({ url: 'https://billing.stripe.com/p/session/x', etat: null });
    // Son état dit à la console où le montrer ; illisible, le portail s'ouvre quand même.
    const court = monter(() => VIDE, { abonnement: etatAbo({ etat: 'fin_prevue' }) });
    expect(await outil('manage_number_subscription').executer(court.deps, 't1', {}, PERSONNE)).toMatchObject({ etat: 'fin_prevue' });
    court.deps.numero = { ...court.deps.numero, abonnement: async () => { throw new Error('pooler injoignable'); } };
    expect(await outil('manage_number_subscription').executer(court.deps, 't1', {}, PERSONNE)).toEqual({ url: 'https://billing.stripe.com/p/session/x', etat: null });
    expect(portails).toEqual([{ tenant: 't1', payeur: 'u-admin' }]);
    expect(couteux).toEqual(['t1']);
    const refus = monter(() => VIDE, { portail: { ok: false, statut: 409, erreur: 'Cet espace n’a aucun abonnement à gérer.' } }).deps;
    await expect(outil('manage_number_subscription').executer(refus, 't1', {}, PERSONNE)).rejects.toBeInstanceOf(RefusOutil);
  });

  it('🔴 manage exige une personne ; get se lit avec une clé', () => {
    expect(outil('manage_number_subscription')).toMatchObject({ scope: 'mcp:write', exigePersonne: true });
    expect(outil('get_number_subscription')).toMatchObject({ scope: 'mcp:read' });
    expect(outil('get_number_subscription').exigePersonne).toBeUndefined();
  });
});

const DATE = (iso: string) => new Date(iso);
const etatAbo = (e: Partial<EtatDeLEspace>): EtatDeLEspace => ({
  abonnementId: 'sub_1', etat: 'actif', finPrevueLe: null, liberationLe: null, coupureLe: null, finiLe: null, libereLe: null, ...e,
});

describe('le lot 4 : l’état de l’abonnement pour Claude, et le réabonnement', () => {
  it('get_number_subscription dit l’état et ses dates (coupure, fin prévue, libération)', async () => {
    const { deps } = monter(() => VIDE, { abonnement: etatAbo({ etat: 'suspendu', finiLe: DATE('2026-10-06T15:14:51Z'), liberationLe: DATE('2026-10-13T15:14:51Z') }) });
    expect(await outil('get_number_subscription').executer(deps, 't1', {}, null)).toMatchObject({
      etat: 'suspendu', liberation_le: '2026-10-13T15:14:51.000Z', coupure_le: null, fin_prevue: null,
    });
  });

  it('🔴 resubscribe_number : abonnement FINI, numéro gardé -> un nouveau paiement, au nom de la personne, compté', async () => {
    const { deps, paiements, portails, couteux } = monter(() => VIDE, { abonnement: etatAbo({ etat: 'suspendu', finiLe: DATE('2026-10-06T15:14:51Z') }) });
    const r = await outil('resubscribe_number').executer(deps, 't1', {}, PERSONNE) as Record<string, string>;
    expect(r.url).toBe('https://checkout.stripe.com/c/pay/cs_reabo');
    expect(paiements).toEqual([{ tenant: 't1', payeur: 'u-admin' }]);
    expect(portails).toEqual([]);
    expect(couteux).toEqual(['t1']);
  });

  it('resubscribe_number : impayé (en retard ou suspendu sans fin) ou fin prévue -> le portail', async () => {
    for (const e of [etatAbo({ etat: 'en_retard' }), etatAbo({ etat: 'suspendu' }), etatAbo({ etat: 'fin_prevue', finPrevueLe: DATE('2026-11-06T00:00:00Z') })]) {
      const { deps, portails, paiements } = monter(() => VIDE, { abonnement: e });
      expect((await outil('resubscribe_number').executer(deps, 't1', {}, PERSONNE) as Record<string, string>).url).toBe('https://billing.stripe.com/p/session/x');
      expect([portails.length, paiements.length]).toEqual([1, 0]);
    }
  });

  it('resubscribe_number : actif, libéré, ou aucun abonnement -> un refus qui dit quoi faire', async () => {
    for (const [e, motif] of [[etatAbo({ etat: 'actif' }), /actif/], [etatAbo({ etat: 'libere' }), /start_whatsapp_connection/], [null, /start_whatsapp_connection/]] as const) {
      const { deps } = monter(() => VIDE, { abonnement: e });
      await expect(outil('resubscribe_number').executer(deps, 't1', {}, PERSONNE)).rejects.toThrow(motif);
    }
  });

  it('🔴 resubscribe_number exige une personne (le paiement est son geste)', () => {
    expect(outil('resubscribe_number')).toMatchObject({ scope: 'mcp:write', exigePersonne: true });
  });

  it('le rappel : en retard, avec la date de coupure ; suspendu, avec la libération si le numéro est gardé ; sinon rien', () => {
    expect(rappelDeLAbonnement(etatAbo({ etat: 'en_retard', coupureLe: DATE('2026-10-20T10:00:00Z') }))).toMatch(/2026-10-20/);
    expect(rappelDeLAbonnement(etatAbo({ etat: 'suspendu', finiLe: DATE('2026-10-06T15:14:51Z'), liberationLe: DATE('2026-10-13T15:14:51Z') }))).toMatch(/coupés[\s\S]*2026-10-13/);
    expect(rappelDeLAbonnement(etatAbo({ etat: 'suspendu' }))).toMatch(/resubscribe_number/);
    for (const e of [null, etatAbo({ etat: 'actif' }), etatAbo({ etat: 'fin_prevue' }), etatAbo({ etat: 'libere' })]) {
      expect(rappelDeLAbonnement(e)).toBeNull();
    }
  });

  it('🔴 en retard SANS date de coupure (un autre numéro envoie, rien ne sera coupé) : aucune date inventée', () => {
    const r = rappelDeLAbonnement(etatAbo({ etat: 'en_retard', coupureLe: null }));
    expect(r).toMatch(/resubscribe_number/);
    expect(r).not.toMatch(/coupés|bientôt/);
  });

  it('🔴 get_number_subscription répond même si la lecture de l’état échoue (jaune 7 de A)', async () => {
    const { deps } = monter(() => VIDE);
    deps.numero = { ...deps.numero, abonnement: async () => { throw new Error('pooler injoignable'); } };
    expect(await outil('get_number_subscription').executer(deps, 't1', {}, null)).toMatchObject({ etat: null, liberation_le: null });
  });
});

describe('les deux outils dans le catalogue', () => {
  it('🔴 écritures qui exigent une personne : invisibles avec une clé d’API', () => {
    for (const nom of ['start_whatsapp_connection', 'watch_whatsapp_connection']) {
      expect(outil(nom).scope).toBe('mcp:write');
      expect(outil(nom).exigePersonne).toBe(true);
    }
    const avecCle = outilsPour({ scopes: ['mcp:read', 'mcp:write'], personne: null }).map((o) => o.nom);
    expect(avecCle).not.toContain('start_whatsapp_connection');
    expect(avecCle).not.toContain('watch_whatsapp_connection');
  });

  it('🔴 ni mode, ni filière, ni numéro annoncés : l’IA n’a rien à choisir, et l’ancienne liste reste acceptée', () => {
    expect(outil('start_whatsapp_connection').entree).toEqual({ type: 'object', properties: {}, additionalProperties: false });
    expect(Object.keys(outil('watch_whatsapp_connection').entree.properties)).toEqual(['etat_connu']);
    // Aucun autre outil n'ignore une clé : un critère ignoré élargirait ce qu'il touche.
    expect(OUTILS.filter((o) => o.clesHeritees !== undefined).map((o) => [o.nom, o.clesHeritees])).toEqual(
      ['start_whatsapp_connection', 'watch_whatsapp_connection'].map((nom) => [nom, ['mode', 'filiere', 'numero']]),
    );
  });

  it('les bornes de l’empreinte sont annoncées dans le schéma', () => {
    const p = outil('watch_whatsapp_connection').entree.properties.etat_connu!;
    expect(p.maxLength).toBe(16);
    expect(p.pattern).toBe('^[0-9a-f]{16}$');
  });
});

/** Garder l'application (plan `docs/superpowers/plans/2026-10-24-coexistence.md`) : ce que l'attente en dit, par l'état seul. */
describe('watch_whatsapp_connection en coexistence', () => {
  const EN_COEXISTENCE: EtatConnexion = { ...VIDE, connecte: { chiffres: '441555479304', aActiver: false, coexistence: true } };
  const attendre = (etat: EtatConnexion, args: Record<string, unknown> = {}) =>
    outil('watch_whatsapp_connection').executer(monter(() => etat).deps, 't1', args, PERSONNE) as Promise<{ etat: Record<string, unknown>; suite: string }>;

  it('🔴 relié en coexistence : l’état le rend (coexistence: true), et la suite est celle d’un numéro connecté', async () => {
    const r = await attendre(EN_COEXISTENCE);
    expect(r.etat).toMatchObject({ connecte: true, coexistence: true, numero_connecte: '+441555479304' });
    expect(r.suite).toMatch(/get_setup_state/);
  });

  it('🔴 relié par QR code : fini s’il vient de l’être, et pas fini tant qu’un passage par Meta est en cours', async () => {
    const r = await attendre(PAR_QR_CODE);
    expect(r.etat).toMatchObject({ coexistence: false });
    expect(r.suite).toMatch(/branchement est fini/);
    expect(r.suite).toMatch(/Si tu lui as donné un lien pour passer ce même numéro par Meta, ce n’est pas fini/);
    expect(r.suite).toMatch(/coexistence vaille true/);
    expect(r.suite).toMatch(/etat_connu/);
  });

  it('🔴 plus aucun nouveau QR code proposé (2026-10-30) : un appareil retiré ou endormi garde l’application, par Meta', async () => {
    for (const statut of ['deconnecte', 'sommeil'] as const) {
      const { suite } = await attendre(compteApplication(statut));
      expect(suite, statut).toMatch(/Ne propose pas de nouveau QR code/);
      expect(suite, statut).toMatch(/garder l’application WhatsApp Business et relier le même numéro par Meta/);
      for (const e of ETAPES_RELIER_APPLICATION) expect(suite, statut).not.toContain(e.fr);
    }
    const banni = await attendre(compteApplication('banni'));
    expect(banni.suite).toMatch(/un autre numéro/);
    expect(banni.suite).toMatch(/fenêtre de Meta/);
  });

  it('🔴 un QR code préparé et jamais scanné : le lien des questions par défaut, le QR code pour l’IA qui suit encore cette voie', async () => {
    const parMeta = await attendre(compteApplication('en_attente')) as unknown as { suite: string; lien: string };
    // Rien ne dit que la personne veut encore ce numéro, ni qu'il est dans l'application : ni voie imposée, ni attente de coexistence.
    expect(parMeta.suite).toMatch(/Rien n’a encore bougé/);
    expect(parMeta.suite).not.toMatch(/coexistence vaut true/);
    expect(await jetonDe(parMeta.lien)).toEqual(A_QUI);
    for (const e of ETAPES_RELIER_APPLICATION) expect(parMeta.suite).not.toContain(e.fr);
    const parQr = await attendre(compteApplication('en_attente'), { filiere: 'application' });
    expect(parQr.suite).toContain(ETAPES_RELIER_APPLICATION[0]!.fr);
    expect(parQr.suite).not.toMatch(/coexistence vaut true/);
    const code = { code: '345679', recuLe: '2026-10-31T10:00:00.000Z' };
    expect((await attendre({ ...compteApplication('en_attente'), code }, { filiere: 'application' })).suite).toMatch(/Écris ce code en entier.*puis scanne le QR code/);
  });

  it('🔴 l’empreinte change quand la coexistence arrive, et pas autrement', () => {
    const ordinaire: EtatConnexion = { ...VIDE, connecte: { chiffres: '441555479304', aActiver: false } };
    expect(empreinteEtat(EN_COEXISTENCE)).not.toBe(empreinteEtat(ordinaire));
    expect(empreinteEtat({ ...ordinaire })).toBe(empreinteEtat(ordinaire));
  });
});

/**
 * LA FENÊTRE DE META REVENUE SANS RETOUR (2026-12-15) : Claude, qui attend dans le terminal, le voit et dit à la personne
 * ce que la page affiche, au lieu d'attendre un quart d'heure en silence (Geral la veille, p1xel ce soir-là).
 */
describe('watch_whatsapp_connection après un numéro de l’application refusé en API (#3441072, 2026-12-17)', () => {
  const REFUS = '2026-12-17T00:05:44.000Z';
  const attendre = (etat: EtatConnexion, args: Record<string, unknown> = {}) =>
    outil('watch_whatsapp_connection').executer(monter(() => etat).deps, 't1', args, PERSONNE) as Promise<{
      etat: Record<string, unknown>; suite: string; empreinte: string;
    }>;

  it('🔴 la suite fait garder l’application, avant la reprise d’une fenêtre sans retour, et l’état porte l’heure du refus', async () => {
    const r = await attendre({ ...VIDE, numeroDeLApplication: REFUS, fenetreSansRetour: REFUS });
    expect(r.suite).toMatch(/se relie en gardant l’application/);
    expect(r.suite).toContain('« Garder mon application WhatsApp Business »');
    expect(r.suite).not.toContain(BOUTON_REPRENDRE);
    expect(r.etat).toMatchObject({ connecte: false, numero_de_l_application_le: REFUS });
  });

  it('🔴 le refus reste dit une heure : la suite porte son lien et ne renvoie pas en boucle à start_whatsapp_connection', async () => {
    const r = await attendre({ ...VIDE, numeroDeLApplication: REFUS }) as unknown as { suite: string; lien: string };
    expect(r.suite).toContain(r.lien);
    expect(r.suite).not.toMatch(/(appelle|rappelle) (tout de suite )?start_whatsapp_connection/i);
  });

  it('🔴 une fenêtre rouverte APRÈS le refus et revenue sans réponse : « Reprendre la connexion », plus le refus', async () => {
    // L'attente ne reçoit plus de mode qui dise que la personne a suivi le refus : le signe le plus récent décide.
    const apres = await attendre({ ...VIDE, numeroDeLApplication: REFUS, fenetreSansRetour: '2026-12-17T00:09:00.000Z' });
    expect(apres.suite).toContain(`« ${BOUTON_REPRENDRE} »`);
    expect(apres.suite).not.toMatch(/Meta a refusé le numéro/);
    // Une fenêtre sans réponse d'AVANT le refus ne le masque pas.
    const avant = await attendre({ ...VIDE, numeroDeLApplication: REFUS, fenetreSansRetour: '2026-12-17T00:01:00.000Z' });
    expect(avant.suite).toMatch(/Meta a refusé le numéro/);
    expect(avant.suite).not.toContain(BOUTON_REPRENDRE);
  });

  it('🔴 le libellé est celui du bouton de la page, sous l’erreur de Meta', () => {
    expect(readFileSync(join(__dirname, '..', 'web', 'components', 'AideErreurMeta.tsx'), 'utf8')).toContain("t('Garder mon application WhatsApp Business', ");
  });

  it('l’empreinte change avec le refus : l’attente se réveille', () => {
    expect(empreinteEtat({ ...VIDE, numeroDeLApplication: REFUS })).not.toBe(empreinteEtat(VIDE));
  });
});

describe('watch_whatsapp_connection après une fenêtre de Meta sans retour', () => {
  const ECHEC = '2026-12-15T18:19:28.000Z';
  const attendre = (etat: EtatConnexion, o: Parameters<typeof monter>[1] = {}) =>
    outil('watch_whatsapp_connection').executer(monter(() => etat, o).deps, 't1', {}, PERSONNE) as Promise<{
      etat: Record<string, unknown>; suite: string; empreinte: string; change: boolean; lien: string | null;
    }>;

  it('🔴 la suite dit « Reprendre la connexion », sans redémarrer ni tout refaire, et l’état porte l’heure de l’échec', async () => {
    const r = await attendre({ ...VIDE, fenetreSansRetour: ECHEC });
    expect(r.suite).toContain(`« ${BOUTON_REPRENDRE} »`);
    expect(r.suite).toMatch(/Inutile de redémarrer le navigateur ou de tout refaire/);
    // Une fenêtre fermée sur un ordinateur laisse « Rouvrir la fenêtre de Meta », pas « Reprendre » : les deux sont dits.
    // Revenir sur la page après le code est le chemin normal : un numéro pas encore relié, jamais un abandon.
    expect(r.suite).toMatch(/^Le numéro n’est pas encore relié : il reste à finir chez Meta/);
    expect(r.suite).toMatch(/si la fenêtre de Meta est encore ouverte, qu’elle y retourne et aille au bout ; sinon/);
    expect(r.suite).toMatch(/sans parler de panne ni d’abandon/);
    expect(r.suite).toContain(`« ${BOUTON_REPRENDRE} », ou le bouton qui ouvre la fenêtre de Meta`);
    expect(r.suite).toMatch(/etat_connu/);
    expect(r.etat).toMatchObject({ connecte: false, fenetre_sans_retour_le: ECHEC });
  });

  it('🔴 notre numéro WhatsApp quand il existe ; rien sinon, ni quand sa lecture échoue', async () => {
    const etat: EtatConnexion = { ...VIDE, fenetreSansRetour: ECHEC };
    expect((await attendre(etat, { numeroAide: '+33 6 00 00 00 00' })).suite).toMatch(/nous écrire sur WhatsApp au \+33 6 00 00 00 00/);
    for (const numeroAide of [null, 'panne'] as const) {
      const { suite } = await attendre(etat, { numeroAide });
      expect(suite).not.toMatch(/nous écrire/);
      expect(suite).toContain(BOUTON_REPRENDRE);
    }
    // Seulement après une fenêtre revenue sans réponse.
    expect((await attendre(VIDE, { numeroAide: '+33 6 00 00 00 00' })).suite).not.toMatch(/nous écrire/);
  });

  it('🔴 un QR code préparé aussi : avant la suite « rien n’a encore bougé »', async () => {
    const r = await attendre({ ...compteApplication('en_attente'), fenetreSansRetour: ECHEC });
    expect(r.suite).toContain(`« ${BOUTON_REPRENDRE} »`);
    expect(r.suite).not.toMatch(/coexistence vaut true/);
  });

  it('🔴 un code arrivé APRÈS l’échec : la personne a repris, c’est le code qui se dit', async () => {
    const apres = await attendre({ ...VIDE, fourni: '+441235619343', code: { code: '123456', recuLe: '2026-12-15T18:21:00.000Z' }, fenetreSansRetour: ECHEC });
    expect(apres.suite).not.toContain(BOUTON_REPRENDRE);
    expect(apres.suite).toMatch(/Écris ce code/);
    // Un code arrivé AVANT l'échec ne dit rien de la reprise : l'échec prime.
    const avant = await attendre({ ...VIDE, fourni: '+441235619343', code: { code: '123456', recuLe: '2026-12-15T18:10:00.000Z' }, fenetreSansRetour: ECHEC });
    expect(avant.suite).toContain(BOUTON_REPRENDRE);
  });

  it('🔴 l’attente se réveille à l’échec, une fois : l’empreinte change avec lui, puis reste la même', async () => {
    expect(empreinteEtat({ ...VIDE, fenetreSansRetour: ECHEC })).not.toBe(empreinteEtat(VIDE));
    expect(empreinteEtat({ ...VIDE, fenetreSansRetour: ECHEC })).toBe(empreinteEtat({ ...VIDE, fenetreSansRetour: ECHEC }));
    // Un second échec réveille de nouveau.
    expect(empreinteEtat({ ...VIDE, fenetreSansRetour: '2026-12-15T18:40:00.000Z' })).not.toBe(empreinteEtat({ ...VIDE, fenetreSansRetour: ECHEC }));
    // L'empreinte d'un état sans échec ne bouge pas : une attente en cours n'est pas réveillée par le déploiement.
    expect(empreinteEtat(VIDE)).toBe(empreinteEtat({ ...VIDE }));
    const { deps, maintenant, debut } = monter((t) => (t < 1_000_000 + PAS_ATTENTE_MS ? VIDE : { ...VIDE, fenetreSansRetour: ECHEC }));
    const r = await outil('watch_whatsapp_connection').executer(deps, 't1', { etat_connu: empreinteEtat(VIDE) }, PERSONNE) as { change: boolean; suite: string };
    expect(r.change).toBe(true);
    expect(r.suite).toContain(BOUTON_REPRENDRE);
    expect(maintenant() - debut).toBeLessThan(DELAI_ATTENTE_MS);
  });

  it('🔴 le libellé est celui du bouton de la page', () => {
    const page = readFileSync(join(__dirname, '..', 'web', 'components', 'ContactPerdu.tsx'), 'utf8');
    expect(page).toContain(`t('${BOUTON_REPRENDRE}', `);
  });
});

describe('watch_whatsapp_connection quand tout est fait chez Meta', () => {
  const FINI = '2026-12-15T18:19:28.000Z';
  const attendre = (etat: EtatConnexion) =>
    outil('watch_whatsapp_connection').executer(monter(() => etat).deps, 't1', {}, PERSONNE) as Promise<{ etat: Record<string, unknown>; suite: string }>;
  const DIT = /Tout est fait du côté de Meta/;

  it('🔴 la suite dit de rouvrir la page et de toucher Reprendre, et de redemander un lien expiré', async () => {
    const r = await attendre({ ...VIDE, finiChezMeta: FINI });
    expect(r.suite).toMatch(DIT);
    expect(r.suite).toContain(`« ${BOUTON_REPRENDRE} »`);
    expect(r.suite).toMatch(/l’heure du lien est passée, rappelle start_whatsapp_connection/);
    expect(r.suite).toMatch(/etat_connu/);
    expect(r.etat).toMatchObject({ connecte: false, fini_chez_meta_le: FINI });
    expect((await attendre(VIDE)).suite).not.toMatch(DIT);
  });

  it('🔴 la fenêtre fermée ou la page quittée après l’annonce n’y change rien : c’est ainsi que le retour s’est perdu', async () => {
    expect((await attendre({ ...VIDE, finiChezMeta: FINI, fenetreSansRetour: '2026-12-15T18:25:00.000Z' })).suite).toMatch(DIT);
  });

  it('🔴 un code reçu ou un numéro refusé APRÈS l’annonce l’emportent ; avant elle, non', async () => {
    const code = (recuLe: string): EtatConnexion => ({ ...VIDE, fourni: '+441235619343', finiChezMeta: FINI, code: { code: '123456', recuLe } });
    expect((await attendre(code('2026-12-15T18:21:00.000Z'))).suite).toMatch(/Écris ce code/);
    expect((await attendre(code('2026-12-15T18:10:00.000Z'))).suite).toMatch(DIT);
    expect((await attendre({ ...VIDE, finiChezMeta: FINI, numeroDeLApplication: '2026-12-15T18:21:00.000Z' })).suite).toMatch(/erreur 3441072/);
    expect((await attendre({ ...VIDE, finiChezMeta: FINI, numeroDeLApplication: '2026-12-15T18:10:00.000Z' })).suite).toMatch(DIT);
  });

  it('🔴 l’attente se réveille à l’annonce', () => {
    expect(empreinteEtat({ ...VIDE, finiChezMeta: FINI })).not.toBe(empreinteEtat(VIDE));
  });
});

/** Le numéro inclus dans le Pro (lot 6, B2b) : la suite que Claude rappelle, et le choix de rendre le numéro. */
describe('le numéro inclus dans le Pro', () => {
  const FIN = new Date('2026-11-08T10:00:00Z');

  it('🔴 le rappel : un Pro qui finit annonce le numéro à 3,50 € HT par mois sur la même carte, ou rendu ; rien sans fin', () => {
    expect(rappelDeLaSuiteDuPro(null)).toBeNull();
    expect(rappelDeLaSuiteDuPro({ finPrevueLe: null, rendreNumero: false })).toBeNull();
    const garde = rappelDeLaSuiteDuPro({ finPrevueLe: FIN, rendreNumero: false })!;
    expect(garde).toMatch(/2026-11-08/);
    expect(garde).toMatch(/3,50\s€ HT par mois/);
    expect(garde).toMatch(/return_number_at_plan_end/);
    const rendu = rappelDeLaSuiteDuPro({ finPrevueLe: FIN, rendreNumero: true })!;
    expect(rendu).toMatch(/rendu/);
    expect(rendu).not.toMatch(/3,50/);
  });

  it('🔴 return_number_at_plan_end pose puis retire le choix sur l’espace de la personne', async () => {
    const { deps, rendus } = monter(() => VIDE, { suite: { finPrevueLe: null, rendreNumero: false } });
    expect(await outil('return_number_at_plan_end').executer(deps, 't1', { rendre: true }, PERSONNE)).toMatchObject({ rendre_numero: true });
    expect(await outil('return_number_at_plan_end').executer(deps, 't1', { rendre: false }, PERSONNE)).toMatchObject({ rendre_numero: false });
    expect(rendus).toEqual([{ tenant: 't1', rendre: true }, { tenant: 't1', rendre: false }]);
  });

  it('sans Pro en cours, ou sans booléen : un refus qui le dit, rien d’écrit', async () => {
    // Un Pro sans numéro fourni attribué : la page Offre ne montre pas ce choix, l'outil ne l'écrit pas (relecture du lot 12).
    const sansNumero = monter(() => VIDE);
    await expect(outil('return_number_at_plan_end').executer(sansNumero.deps, 't1', { rendre: true }, PERSONNE)).rejects.toThrow(/numéro fourni/);
    expect(sansNumero.rendus).toEqual([]);
    const sansPro = monter(() => VIDE, { proVivant: false, suite: { finPrevueLe: null, rendreNumero: false } });
    await expect(outil('return_number_at_plan_end').executer(sansPro.deps, 't1', { rendre: true }, PERSONNE)).rejects.toBeInstanceOf(RefusOutil);
    const m = monter(() => VIDE);
    await expect(outil('return_number_at_plan_end').executer(m.deps, 't1', { rendre: 'oui' }, PERSONNE)).rejects.toBeInstanceOf(RefusOutil);
    expect(m.rendus).toEqual([]);
  });

  it('une écriture qui exige une personne : invisible avec une clé d’API', () => {
    expect(outil('return_number_at_plan_end')).toMatchObject({ scope: 'mcp:write', exigePersonne: true, fonction: null });
  });
});

/**
 * LE NUMÉRO FOURNI MIS DANS L'APPLICATION (plan `docs/superpowers/plans/2026-10-31-numero-fourni-dans-application.md`,
 * décision de Julien) : le payer ou l'obtenir, créer avec lui le compte de l'application WhatsApp Business (le code
 * s'affiche sur la page et arrive ici), puis la fenêtre de Meta en coexistence sur ce même numéro.
 */
describe('le numéro fourni mis dans l’application', () => {
  const attendre = (etat: EtatConnexion) =>
    outil('watch_whatsapp_connection').executer(monter(() => etat).deps, 't1', {}, PERSONNE) as Promise<{ suite: string; code: string | null }>;
  const FOURNI: EtatConnexion = { ...VIDE, fourni: '+441235619343', destination: 'application', abonnement: { statut: 'actif', periodeFin: null } };

  it('🔴 le code se saisit dans l’application, pas dans la fenêtre de Meta ; puis « Ouvrir la fenêtre de Meta »', async () => {
    const r = await attendre({ ...FOURNI, code: { code: '345679', recuLe: '2026-10-31T10:00:00.000Z' } });
    expect(r.code).toBe('345679');
    expect(r.suite).toMatch(/dans l’application WhatsApp Business/);
    expect(r.suite).toMatch(/pas dans la fenêtre de Meta/);
    // Un numéro neuf (Julien, 2026-11-11) : répondre dès le premier jour, sans refus de Meta ni délai annoncé.
    expect(r.suite).toMatch(/dès le premier jour/i);
    expect(r.suite).not.toMatch(/quelques jours|refuse souvent|tout neuf|\d+ jours/);
    expect(r.suite).toContain(`« ${COEXISTENCE_BOUTON.fr} »`);
    expect(r.suite).not.toMatch(/Finish/);
  });

  it('le numéro attribué sans code : les étapes de l’application ; relié : le branchement est fini', async () => {
    const attribue = await attendre(FOURNI);
    for (const e of ETAPES_COMPTE_FOURNI) expect(attribue.suite).toContain(e.fr);
    // Plus aucune voie par QR code (Julien, 2026-10-30).
    for (const e of ETAPES_RELIER_APPLICATION) expect(attribue.suite).not.toContain(e.fr);
    const relie = await attendre({ ...FOURNI, connecte: { chiffres: '441235619343', aActiver: false, coexistence: true } });
    expect(relie.suite).toMatch(/branchement est fini/);
  });
});

/**
 * LA REPRISE D'UN NUMÉRO FOURNI MIS DANS L'APPLICATION (plan 2026-11-06). Vécu par Johan : son compte créé, le code passé
 * de 15 minutes, la suite lui redonnait les étapes de création du compte, et rien ne disait « garder l'application ». Le
 * serveur retient désormais la destination au lien et la relit, quel que soit le `mode` que Claude repasse.
 */
describe('la reprise d’un numéro fourni (Johan, 2026-11-06)', () => {
  const FOURNI: EtatConnexion = { ...VIDE, fourni: '+441235619343', abonnement: { statut: 'actif', periodeFin: null } };
  /** Le compte de l'application créé : un code capté depuis l'attribution, plus lisible (15 minutes passées). */
  const COMPTE_CREE: EtatConnexion = { ...FOURNI, destination: 'application', codeDejaCapte: true };
  const attendre = (etat: EtatConnexion, args: Record<string, unknown> = {}) =>
    outil('watch_whatsapp_connection').executer(monter(() => etat).deps, 't1', args, PERSONNE) as Promise<{ suite: string; lien: string | null }>;
  const ditDeGarder = (suite: string) => {
    expect(suite).toContain(`« ${COEXISTENCE_BOUTON.fr} »`);
    expect(suite).toMatch(/ouvre directement cette fenêtre/);
    expect(suite).toMatch(/Ne redonne PAS les étapes de création du compte/);
    for (const e of ETAPES_COMPTE_FOURNI) expect(suite).not.toContain(e.fr);
    for (const e of ETAPES_NUMERO_FOURNI) expect(suite).not.toContain(e.fr);
  };

  it('🔴 les 15 minutes du code passées : « le compte est créé, il reste à garder l’application », jamais les étapes de création', async () => {
    ditDeGarder((await attendre(COMPTE_CREE)).suite);
  });

  it('🔴 un mode reçu d’une ancienne liste n’y change rien : la destination retenue décide', async () => {
    ditDeGarder((await attendre(COMPTE_CREE, { mode: 'fourni' })).suite);
  });

  it('destination inconnue : l’attente donne son lien sans mode, sans promettre une question que la page ne pose pas, et renvoie au Support si Meta refuse', async () => {
    const r = await attendre({ ...FOURNI, codeDejaCapte: true }, { mode: 'fourni_application' });
    expect(r.suite).toMatch(/Le lien de connexion rouvre la page sur ce numéro/);
    expect(r.suite).toMatch(/contact_support/);
    expect(r.suite).not.toMatch(/le lui demande/);
    expect(r.suite).toContain(r.lien!);
    expect(await jetonDe(r.lien)).toEqual(A_QUI);
    for (const e of ETAPES_NUMERO_FOURNI) expect(r.suite).not.toContain(e.fr);
  });

  it('par la fenêtre de Meta, rien ne change : les étapes du numéro neuf', async () => {
    const suite = (await attendre({ ...FOURNI, destination: 'api', codeDejaCapte: true })).suite;
    for (const e of ETAPES_NUMERO_FOURNI) expect(suite).toContain(e.fr);
  });
});

/**
 * Une fois connecté, la suite ne demande pas la carte chez Meta à un numéro que la ligne de crédit paie, et dit au numéro
 * connecté avec sa carte que la ligne ne le prendra pas.
 */
describe('qui paie Meta pour le numéro connecté (lot 3v-2b)', () => {
  const CONNECTE: EtatConnexion = { ...VIDE, connecte: { chiffres: '33600000000', aActiver: false } };
  const suite = async (o: Parameters<typeof monter>[1]) =>
    ((await outil('watch_whatsapp_connection').executer(monter(() => CONNECTE, o).deps, 't1', {}, PERSONNE)) as { suite: string }).suite;

  it('🔴 connecté : la carte chez Meta seulement si elle paie ; sinon la ligne de crédit, sans carte', async () => {
    const carte = await suite({});
    expect(carte).toContain(ETAPES_CARTE_META[0]!.fr);
    const credit = await suite({ ligneActive: true });
    expect(credit).not.toContain(ETAPES_CARTE_META[0]!.fr);
    expect(credit).toMatch(/ne lui demande aucune carte/);
    expect(credit).toMatch(/buy_credit avec credit « whatsapp »/);
    for (const s of [carte, credit]) expect(s).toMatch(/Relis ensuite get_setup_state/);
  });

  /**
   * UN NUMÉRO CONNECTÉ AVEC SA CARTE CHEZ META (décision de Julien du 2026-11-13) : Meta refuse sa reconnexion, la ligne
   * ne le prendra jamais. L'option payée (à jour ou non) ou une Entreprise ne changent rien : sa carte paie, et le Support
   * est la seule suite, comme le dit la console (texte (1)). Plus jamais « sous 24 h ouvrées » ni « aucune carte ».
   */
  it('🔴 connecté avec sa carte, l’option payée ou en Entreprise : la ligne de crédit ne le prend pas, sa carte paie', async () => {
    for (const o of [{ option: 'actif' as const }, { option: 'en_retard' as const }, { offre: 'entreprise' as const }]) {
      const s = await suite({ ...o, avecCarte: true });
      const cas = JSON.stringify(o);
      expect(s, cas).toMatch(/la ligne de crédit ne peut pas le prendre en charge/);
      expect(s, cas).toMatch(/Support de la console/);
      expect(s, cas).toContain(ETAPES_CARTE_META[0]!.fr);
      expect(s, cas).not.toMatch(/ne lui demande aucune carte|sous 24 h ouvrées|buy_credit|Reconnecter/);
      expect(s, cas).toMatch(/Relis ensuite get_setup_state/);
    }
  });

  it('🔴 sans option ni Entreprise, un numéro connecté avec sa carte garde la suite de la carte, sans rien attendre', async () => {
    const m = monter(() => CONNECTE, { avecCarte: true });
    const s = ((await outil('watch_whatsapp_connection').executer(m.deps, 't1', {}, PERSONNE)) as { suite: string }).suite;
    expect(s).toContain(ETAPES_CARTE_META[0]!.fr);
    expect(s).not.toMatch(/ligne de crédit/);
    // Aucune ligne n'aurait pu le prendre : la règle ne se lit même pas, aucune course à attendre.
    expect(m.lecturesCarte).toEqual([]);
  });

  it('🔴 la course de la connexion sans carte : relié AVANT sa marque, le numéro n’est pas annoncé « connecté avec sa carte »', async () => {
    // `linkTenant` relie le numéro, puis quelques secondes d'appels à Meta, puis la marque « arrivé par la fenêtre du
    // partenaire » et la pose de sa ligne : entre les deux, il paraît connecté avec sa carte (rouge de la relecture du
    // lot 3v-2b, revenu avec `numeroAvecCarte`).
    const m = monter(() => CONNECTE, { avecCarte: [true, true, false], option: 'actif' });
    const s = ((await outil('watch_whatsapp_connection').executer(m.deps, 't1', {}, PERSONNE)) as { suite: string }).suite;
    expect(s).toMatch(/ne lui demande aucune carte/);
    expect(s).not.toMatch(/ne peut pas le prendre en charge/);
    expect(m.lecturesCarte).toHaveLength(3);
  });

  it('🔴 un vrai numéro avec sa carte le reste jusqu’au bout de l’attente : relu au moins cinq fois avant de le dire', async () => {
    const m = monter(() => CONNECTE, { avecCarte: true, option: 'actif' });
    const s = ((await outil('watch_whatsapp_connection').executer(m.deps, 't1', {}, PERSONNE)) as { suite: string }).suite;
    expect(s).toMatch(/ne peut pas le prendre en charge/);
    expect(m.lecturesCarte.length).toBeGreaterThan(5);
    // Détecté dès le premier pas : jamais au-delà du délai de l'attente (détecté plus tard, cinq pas au moins après lui).
    expect(m.lecturesCarte.at(-1)! - m.debut).toBeLessThanOrEqual(DELAI_ATTENTE_MS);
  });

  it('🔴 l’option payée, la ligne pas encore posée : ni carte, ni recharge (refusée avant la ligne)', async () => {
    const s = await suite({ option: 'actif' });
    expect(s).toMatch(/ne lui demande aucune carte/);
    expect(s).toMatch(/s’ouvre sous 24 h ouvrées/);
    expect(s).not.toMatch(/buy_credit/);
  });

  it('🔴 une Entreprise dont le numéro arrivé par la fenêtre attend sa ligne : ni carte, ni « connecté avec sa carte »', async () => {
    const s = await suite({ offre: 'entreprise', attendLigne: true });
    expect(s).toMatch(/ne lui demande aucune carte/);
    expect(s).not.toMatch(/ne peut pas le prendre en charge/);
  });

  it('🟡 une lecture en panne garde la suite de la carte', async () => {
    expect(await suite({ lecturePanne: true })).toContain(ETAPES_CARTE_META[0]!.fr);
  });
});
