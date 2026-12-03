import { describe, it, expect } from 'vitest';
import {
  cibleAutorisee, peutEcrire, peutPrendre, peutReaffecter, porteeAdmin, voit, REGLES_PAR_DEFAUT,
  type CibleConversation, type PorteeActeur, type ReglesAffectation,
} from '../src/inbox/assignment';

/**
 * LES RÈGLES DE L'INBOX AVEC LES GROUPES (plan `docs/superpowers/plans/2026-12-02-groupes-affectation.md`, tâche 3.1,
 * spec § 7.2). Le décor : Moi, agent ou manager, dans le groupe G1 avec ma collègue Lou ; Paul est dans G2, sans moi.
 */

const MOI = 'u-moi';
const LOU = 'u-lou';
const PAUL = 'u-paul';
const G1 = 'g-1';
const G2 = 'g-2';

const portee = (role: string, regles: Partial<ReglesAffectation> = {}, groupes = [G1], collegues = [MOI, LOU]): PorteeActeur => ({
  acteur: { userId: MOI, role },
  mesGroupes: new Set(groupes),
  mesCollegues: new Set(groupes.length ? collegues : []),
  regles: { ...REGLES_PAR_DEFAUT, ...regles },
});
const a = (assignedTo: string | null, assignedGroup: string | null = null): CibleConversation => ({ assignedTo, assignedGroup });

const POT = a(null);
const MIENNE = a(MOI);
const DE_LOU = a(LOU);
const DE_PAUL = a(PAUL);
const DE_G1 = a(null, G1);
const DE_G2 = a(null, G2);
const TOUTES = { POT, MIENNE, DE_LOU, DE_PAUL, DE_G1, DE_G2 };

const visibles = (p: PorteeActeur): string[] => Object.entries(TOUTES).filter(([, c]) => voit(p, c)).map(([n]) => n);

describe('voit : ce que chaque réglage montre', () => {
  it('🔴 les défauts reproduisent le comportement d’avant : agents et managers voient tout', () => {
    expect(visibles(portee('agent'))).toEqual(Object.keys(TOUTES));
    expect(visibles(portee('manager'))).toEqual(Object.keys(TOUTES));
  });

  it.each([
    ['siennes', ['MIENNE']],
    ['groupes', ['MIENNE', 'DE_G1']],
    ['collegues', ['MIENNE', 'DE_LOU', 'DE_G1']],
    ['entreprise', ['MIENNE', 'DE_LOU', 'DE_PAUL', 'DE_G1', 'DE_G2']],
  ] as const)('agent en « %s », sans les non affectées', (mode, attendu) => {
    expect(visibles(portee('agent', { visibiliteAgents: mode, visibiliteAgentsNonAffectees: false }))).toEqual(attendu);
  });

  it('la case « non affectées » ajoute le pot commun, et rien d’autre', () => {
    expect(visibles(portee('agent', { visibiliteAgents: 'siennes', visibiliteAgentsNonAffectees: true }))).toEqual(['POT', 'MIENNE']);
  });

  it('un manager en « groupes » voit comme un agent en « collègues »', () => {
    expect(visibles(portee('manager', { visibiliteManagers: 'groupes', visibiliteManagersNonAffectees: false })))
      .toEqual(['MIENNE', 'DE_LOU', 'DE_G1']);
  });

  it('🔴 un admin voit tout, quels que soient les réglages', () => {
    const p = { ...portee('admin', { visibiliteAgents: 'siennes', visibiliteManagers: 'groupes', visibiliteAgentsNonAffectees: false }) };
    expect(visibles(p)).toEqual(Object.keys(TOUTES));
    expect(visibles(porteeAdmin({ userId: MOI, role: 'admin' }))).toEqual(Object.keys(TOUTES));
  });

  it('🔴 un rôle inconnu suit les règles des agents (fermé par défaut)', () => {
    expect(visibles(portee('stagiaire', { visibiliteAgents: 'siennes', visibiliteAgentsNonAffectees: false }))).toEqual(['MIENNE']);
  });
});

describe('peutEcrire', () => {
  it('🔴 un agent : les siennes, le pot commun, celles de son groupe ; jamais celle d’un collègue, même visible', () => {
    const p = portee('agent');
    expect(Object.entries(TOUTES).filter(([, c]) => peutEcrire(p, c)).map(([n]) => n)).toEqual(['POT', 'MIENNE', 'DE_G1']);
  });

  it('manager et admin écrivent dans tout ce qu’ils voient', () => {
    const m = portee('manager', { visibiliteManagers: 'groupes', visibiliteManagersNonAffectees: false });
    expect(Object.entries(TOUTES).filter(([, c]) => peutEcrire(m, c)).map(([n]) => n)).toEqual(['MIENNE', 'DE_LOU', 'DE_G1']);
  });

  it('🔴 ce qu’on ne voit pas, on n’y écrit pas, pot commun compris', () => {
    expect(peutEcrire(portee('agent', { visibiliteAgentsNonAffectees: false }), POT)).toBe(false);
  });
});

describe('peutPrendre (« Je m’en occupe »)', () => {
  it('un agent prend le pot commun ou son groupe si l’espace l’autorise, jamais celle d’un autre groupe', () => {
    const p = portee('agent');
    expect(peutPrendre(p, POT, true)).toBe(true);
    expect(peutPrendre(p, DE_G1, true)).toBe(true);
    expect(peutPrendre(p, DE_G2, true)).toBe(false);
    expect(peutPrendre(p, DE_LOU, true)).toBe(false);
    expect(peutPrendre(p, POT, false)).toBe(false);
  });

  it('l’encadrement prend sans le réglage ; une identité absente ne prend rien', () => {
    expect(peutPrendre(portee('manager'), DE_G2, false)).toBe(true);
    expect(peutPrendre({ ...portee('admin'), acteur: { userId: null, role: 'admin' } }, POT, true)).toBe(false);
  });
});

describe('peutReaffecter et cibleAutorisee', () => {
  it('🔴 un agent ne réaffecte que les siennes, et seulement si l’espace l’autorise', () => {
    expect(peutReaffecter(portee('agent'), MIENNE)).toBe(false);
    const p = portee('agent', { agentsPeuventReaffecter: true });
    expect(peutReaffecter(p, MIENNE)).toBe(true);
    expect(peutReaffecter(p, DE_LOU)).toBe(false);
    expect(peutReaffecter(p, DE_G1)).toBe(false);
  });

  it('🔴 un agent dans un groupe vise ses collègues et ses groupes ; hors de tout groupe, tout le monde', () => {
    const p = portee('agent', { agentsPeuventReaffecter: true });
    expect(cibleAutorisee(p, { membre: LOU })).toBe(true);
    expect(cibleAutorisee(p, { groupe: G1 })).toBe(true);
    expect(cibleAutorisee(p, { membre: PAUL })).toBe(false);
    expect(cibleAutorisee(p, { groupe: G2 })).toBe(false);
    const seul = portee('agent', { agentsPeuventReaffecter: true }, []);
    expect(cibleAutorisee(seul, { membre: PAUL })).toBe(true);
    expect(cibleAutorisee(seul, { groupe: G2 })).toBe(true);
  });

  it('un manager borné à ses groupes, sauf réglage contraire ou s’il n’est dans aucun groupe', () => {
    const borne = portee('manager', { managersHorsGroupes: false });
    expect(cibleAutorisee(borne, { membre: PAUL })).toBe(false);
    expect(cibleAutorisee(borne, { groupe: G2 })).toBe(false);
    expect(cibleAutorisee(borne, { membre: LOU })).toBe(true);
    expect(cibleAutorisee(portee('manager', { managersHorsGroupes: true }), { membre: PAUL })).toBe(true);
    expect(cibleAutorisee(portee('manager', { managersHorsGroupes: false }, []), { groupe: G2 })).toBe(true);
  });

  it('désaffecter suit le droit de réaffecter : la cible « personne » est toujours permise', () => {
    expect(cibleAutorisee(portee('manager', { managersHorsGroupes: false }), null)).toBe(true);
  });

  it('🔴 un manager ne réaffecte pas ce qu’il ne voit pas ; un admin réaffecte tout, vers tout', () => {
    const m = portee('manager', { visibiliteManagers: 'groupes', visibiliteManagersNonAffectees: false });
    expect(peutReaffecter(m, DE_PAUL)).toBe(false);
    expect(peutReaffecter(m, DE_LOU)).toBe(true);
    const ad = portee('admin', { managersHorsGroupes: false });
    expect(peutReaffecter(ad, DE_PAUL)).toBe(true);
    expect(cibleAutorisee(ad, { groupe: G2 })).toBe(true);
  });
});

/**
 * LES CAS DE L'ANCIEN FICHIER, GARDÉS (règle du dépôt : réécrire un test conserve le cas qu'il exerçait). Ils portaient
 * sur `peutEcrire(acteur, assignedTo)` et `peutAffecter(acteur)`, remplacés par les règles à portée.
 */
describe('les garanties d’avant les groupes, toujours tenues', () => {
  const sans = (role: string | null): PorteeActeur => ({ ...portee(role ?? 'agent'), acteur: { userId: null, role } });

  it('🔴 sans identité, on refuse une conversation confiée à quelqu’un ; le pot commun reste ouvert', () => {
    expect(peutEcrire(sans('agent'), a('u1'))).toBe(false);
    expect(peutEcrire(sans(null), a('u1'))).toBe(false);
    expect(peutEcrire(sans(null), POT)).toBe(true);
  });

  it('un rôle inconnu n’ouvre aucun droit, et la casse ne fait pas un admin', () => {
    expect(peutEcrire({ ...portee('superviseur'), acteur: { userId: 'u9', role: 'superviseur' } }, a('u1'))).toBe(false);
    expect(peutEcrire({ ...portee('ADMIN'), acteur: { userId: 'u9', role: 'ADMIN' } }, a('u1'))).toBe(false);
    expect(peutReaffecter({ ...portee('ADMIN'), acteur: { userId: 'u9', role: 'ADMIN' } }, a('u1'))).toBe(false);
  });

  it('manager et admin affectent ; un agent non, tant que l’espace ne l’y autorise pas', () => {
    expect(peutReaffecter(portee('manager'), DE_PAUL)).toBe(true);
    expect(peutReaffecter(portee('admin'), DE_PAUL)).toBe(true);
    expect(peutReaffecter(portee('agent'), MIENNE)).toBe(false);
  });

  it('🔴 la règle ignore le détenteur du fil : elle ne reçoit que la cible, jamais `controlOwner`', () => {
    // Affecter dit qui s'en occupe, pas qui parle (scénario, humain, agent de Meta) : une conversation affectée peut
    // rester tenue par le scénario. La garantie est structurelle : deux paramètres, et la cible n'a que deux champs.
    expect(peutEcrire.length).toBe(2);
    expect(Object.keys(MIENNE).sort()).toEqual(['assignedGroup', 'assignedTo']);
  });
});
