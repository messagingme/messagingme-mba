import { describe, it, expect } from 'vitest';
import { SEMAINE_TYPE, bancDuFil, type OptionsBanc } from './banc-du-fil';

/**
 * LA PLAGE DE L'AGENT RÉPONDEUR, À L'ARRIVÉE D'UN MESSAGE (0401, décisions de Julien du 2026-12-31). « Qui répond au
 * client » en mode `agent` peut se régler sur « seulement quand vous êtes fermés » : pendant les heures d'ouverture de
 * l'espace, le message va à l'équipe ; fermé, l'agent répond. La ligne Shopify « Agent IA sur les messages entrants » et
 * la carte de l'Accueil écrivent ce réglage ; c'est ICI qu'il agit, dans la remise « personne ne suit ».
 *
 * 🔴 CE QUE CES CAS GARDENT.
 *  - Le passage à l'équipe « parce que c'est ouvert » ne pose PAS la marque d'escalade : le client qui réécrit une fois
 *    l'espace fermé retrouve l'agent, passé le délai de reprise de l'équipe (la règle des autres répondeurs). Ce qui
 *    garde alors la conversation dans « À traiter » tant que l'équipe n'a pas répondu, c'est le lot du balayage
 *    (`tests/integration/balayage-plage-agent.integration.test.ts`).
 *  - L'agent qu'une CAMPAGNE désigne répond à toute heure : la plage est celle du répondeur de l'espace, pas la sienne.
 *  - Les exceptions du mode « Équipe » valent ici aussi : rien pour une redélivrance, une réaction, un contact muet ou un
 *    fil de test.
 * Le module réel (`src/inbox/fil.ts`) sur le banc (`tests/banc-du-fil.ts`).
 */

const AG = '11111111-1111-4111-8111-111111111111';
const AG_CAMPAGNE = '22222222-2222-4222-8222-222222222222';
const HEURE = 3600_000;
/** Le mardi 29 décembre 2026, à Paris (UTC+1 en hiver) : 10 h, ouvert ; 22 h, fermé. */
const OUVERT = new Date('2026-12-29T09:00:00Z');
const FERME = new Date('2026-12-29T21:00:00Z');
const MSG = 'Bonjour, où en est ma commande ?';
const ENTREE = { rouverte: false, messageDeclencheur: 'wamid.1' };
const il = (ms: number): Date => new Date(Date.now() - ms);

/** Un espace dont l'agent IA répond « seulement quand vous êtes fermés », et le fil `w`, que personne ne tient. */
const banc = (o: OptionsBanc = {}) => bancDuFil({
  mbaEnabled: false, repondeurAgentId: AG, agentPlage: 'ferme', heures: SEMAINE_TYPE, conversations: { w: {} }, ...o,
});
const remettre = (b: ReturnType<typeof banc>, entree: Record<string, unknown> = {}) =>
  b.fil.remettreSiPersonneNeSuit('t1', 'w', MSG, { ...ENTREE, ...entree });

describe('la plage « seulement quand vous êtes fermés » de l’agent répondeur', () => {
  it('🔴 fermé : l’agent répond, comme avant la plage', async () => {
    const b = banc({ maintenant: FERME });
    await remettre(b);
    expect(b.demarrages).toEqual([{ waId: 'w', agentId: AG, messageDeclencheur: 'wamid.1' }]);
    expect(b.etat('w')?.owner).not.toBe('app_human');
  });

  it('🔴 ouvert : l’agent ne part pas, le fil va à l’équipe avec une demande, SANS la marque d’escalade', async () => {
    const b = banc({ maintenant: OUVERT });
    await remettre(b);
    expect(b.demarrages).toEqual([]);
    expect(b.ecritures).toEqual([{ waId: 'w', owner: 'app_human', opts: expect.objectContaining({ ouvreUneDemande: true, escalade: false }) }]);
    expect(b.ecritures[0]?.opts?.par).toMatchObject({ cause: expect.stringContaining('heures d’ouverture') });
    expect(b.etat('w')).toMatchObject({ owner: 'app_human', escaladeeLe: null });
  });

  it('la plage « toujours » ne regarde pas l’heure : ouvert, l’agent répond', async () => {
    const b = banc({ agentPlage: 'toujours', maintenant: OUVERT });
    await remettre(b);
    expect(b.demarrages).toHaveLength(1);
    expect(b.ecritures.filter((e) => e.owner === 'app_human')).toEqual([]);
  });

  it('🔴 l’agent qu’une campagne désigne répond à toute heure, plage « fermé » ou non', async () => {
    const b = banc({ maintenant: OUVERT, campagne: { nom: 'Promo', cible: 'agent', agentId: AG_CAMPAGNE } });
    await remettre(b);
    expect(b.demarrages).toEqual([{ waId: 'w', agentId: AG_CAMPAGNE, messageDeclencheur: 'wamid.1' }]);
  });

  it('🔴 passé à l’équipe pendant l’ouverture, il réécrit fermé : l’équipe dans son délai, puis l’agent une fois le délai passé', async () => {
    // Une heure après : le délai de reprise (2 h) n'est pas écoulé, le fil reste à l'équipe.
    const tot = banc({ maintenant: FERME, conversations: { w: { owner: 'app_human', changedAt: il(HEURE) } } });
    await remettre(tot);
    expect([tot.demarrages.length, tot.etat('w')?.owner]).toEqual([0, 'app_human']);
    // Trois heures après : le fil revient aux robots, l'agent répond.
    const tard = banc({ maintenant: FERME, conversations: { w: { owner: 'app_human', changedAt: il(3 * HEURE) } } });
    await remettre(tard);
    expect(tard.demarrages).toHaveLength(1);
  });

  it('🔴 le passage « ouvert » n’empêche pas ce retour : la suite d’un MÊME fil, ouvert puis fermé après le délai', async () => {
    const b = banc({ maintenant: OUVERT });
    await remettre(b);
    expect(b.etat('w')).toMatchObject({ owner: 'app_human', escaladeeLe: null });
    // Le soir, l'équipe n'a pas répondu : le MÊME état du fil (sa marque d'escalade telle que le passage l'a laissée),
    // daté d'il y a trois heures, l'espace fermé.
    const soir = bancDuFil({
      mbaEnabled: false, repondeurAgentId: AG, agentPlage: 'ferme', heures: SEMAINE_TYPE, maintenant: FERME,
      conversations: { w: { owner: 'app_human', changedAt: il(3 * HEURE), escaladeeLe: b.etat('w')!.escaladeeLe } },
    });
    await soir.fil.remettreSiPersonneNeSuit('t1', 'w', MSG, ENTREE);
    expect(soir.demarrages).toHaveLength(1);
  });

  it('un fil que l’équipe tient encore, délai passé, mais l’espace OUVERT : il lui reste, sans agent ni marque', async () => {
    const b = banc({ maintenant: OUVERT, conversations: { w: { owner: 'app_human', changedAt: il(3 * HEURE) } } });
    await remettre(b);
    expect([b.demarrages.length, b.ecritures.length]).toEqual([0, 0]);
    expect(b.etat('w')).toMatchObject({ owner: 'app_human', escaladeeLe: null });
  });

  it('🔴 un client qui attend un humain (escalade sans réponse) reste à l’équipe, même fermé et délai passé', async () => {
    const b = banc({ maintenant: FERME, conversations: { w: { owner: 'app_human', changedAt: il(3 * HEURE), escaladeeLe: il(3 * HEURE) } } });
    await remettre(b);
    expect(b.demarrages).toEqual([]);
  });

  it('ouvert : rien pour une redélivrance, une réaction seule, un contact qui a dit STOP ou un fil de test', async () => {
    for (const cas of [
      { entree: { redelivre: true } }, { entree: { reactionsSeules: true } },
      { banc: { desabonnes: ['w'] } }, { banc: { conversations: { w: { test: true } } } },
    ] as Array<{ entree?: Record<string, unknown>; banc?: OptionsBanc }>) {
      const b = banc({ maintenant: OUVERT, ...cas.banc });
      await remettre(b, cas.entree);
      expect([b.demarrages, b.ecritures], JSON.stringify(cas)).toEqual([[], []]);
    }
  });

  it('des heures illisibles se lisent « fermé » : l’agent répond plutôt que de laisser le client sans personne', async () => {
    const b = banc({ maintenant: OUVERT, heures: { 2: { closed: false, open: '18:00', close: '09:00' } } });
    await remettre(b);
    expect(b.demarrages).toHaveLength(1);
  });
});

describe('🔴 un parcours d’événement tient le fil (décisions 34 et 35), agent « seulement quand vous êtes fermés »', () => {
  /** Une relance Shopify dort dans son Attente : son parcours tient le fil, et rend le message du client à la remise. */
  const tenu = { conversations: { w: { owner: 'app_workflow' as const } }, enAttente: true };
  const CLIC = { rouverte: false, attenteLevee: false, redelivre: false };

  it('🔴 ouvert : la voie est l’équipe, qui ne coexiste pas avec le parcours ; rien n’est « confié » à un agent qui ne partirait pas', async () => {
    // Relecture du 2026-12-31 : « confié », la remise passait le fil à l'équipe, ce que le magasin refuse tant que le
    // parcours le tient (`saufParcours`) : ni agent, ni équipe, ni demande. `ne_coexiste_pas` : l'exécuteur arrête d'abord
    // le parcours, puis la remise ordinaire donne le message à l'équipe.
    const b = banc({ ...tenu, maintenant: OUVERT });
    expect(await b.fil.remettreLeClicHorsParcours('t1', 'w', 'wamid.clic', CLIC)).toBe('ne_coexiste_pas');
    expect([b.demarrages, b.ecritures]).toEqual([[], []]);
  });

  it('fermé : le message est confié à l’agent, qui coexiste avec le parcours', async () => {
    const b = banc({ ...tenu, maintenant: FERME });
    expect(await b.fil.remettreLeClicHorsParcours('t1', 'w', 'wamid.clic', CLIC)).toBe('confie');
    expect(b.demarrages).toEqual([{ waId: 'w', agentId: AG, messageDeclencheur: 'wamid.clic' }]);
  });

  it('ouvert, mais une campagne désigne un agent pour cette réponse : confié, à toute heure', async () => {
    const b = banc({ ...tenu, maintenant: OUVERT, campagne: { nom: 'Promo', cible: 'agent', agentId: AG_CAMPAGNE } });
    expect(await b.fil.remettreLeClicHorsParcours('t1', 'w', 'wamid.clic', CLIC)).toBe('confie');
    expect(b.demarrages).toEqual([{ waId: 'w', agentId: AG_CAMPAGNE, messageDeclencheur: 'wamid.clic' }]);
  });

  it('une fois le parcours arrêté par l’exécuteur, la remise ordinaire donne le message à l’équipe, sans la marque', async () => {
    const b = banc({ maintenant: OUVERT });
    await remettre(b);
    expect(b.etat('w')).toMatchObject({ owner: 'app_human', escaladeeLe: null });
  });
});
