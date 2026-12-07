import { describe, expect, it } from 'vitest';
import {
  RELANCE_RELUE, compterEnMemoire, echeancesDesComptes, enteteRelances, ligneRelancesQuittees, lignesRelances, seuilsDeRelance,
  type EcheancesRelance,
} from '../src/calendly/echeances-relance';
import { heureEnMots } from '../src/automation/echeances';
import { accepter, proposer } from '../src/mise-en-ligne/mise-en-ligne';
import type { DepsEnvoisAuOui } from '../src/mise-en-ligne/envois';
import { envoisAuOuiInertes } from './routes-inertes';
import { ADMIN, CSM, T, WF, WF2, monter } from './mise-en-ligne-fixtures';
import { A_ALLUMEE, A_ETEINTE, monterAutomations } from './automation-faux';

/**
 * CE QU'UN OUI FAIT AUX INVITATIONS EN ATTENTE D'UNE RELANCE CALENDLY (pilote Calendly du CSM, lot C ; brief, étape 3 :
 * « finalement, relance après 12 heures »). Les seuils et le compte (le modèle que la requête suit, comparé à elle sur le
 * banc), ses lignes, puis la page du oui d'une relance qu'on corrige, qu'on allume, qu'on quitte. 🔴 Le compte bouge avec
 * l'heure : dans le récapitulatif seulement, jamais dans l'empreinte.
 */
const H = 3600_000;
const NOW = Date.parse('2026-11-24T10:00:00.000Z');
const PARIS = 'Europe/Paris';
const TOL = H;
const envoyee = (h: number, base = NOW): Date => new Date(base - h * H);
/** Le compte complet d'une règle : seuils, compte en mémoire, échéances. */
const compter = (invitations: Date[], avantH: number | null, apresH: number): EcheancesRelance => {
  const avantMs = avantH === null ? null : avantH * H;
  const s = seuilsDeRelance(NOW, TOL, apresH * H, avantMs);
  return echeancesDesComptes(compterEnMemoire(invitations, s), s, apresH * H, avantMs);
};
const ctx = (o: Partial<{ changement: boolean; nouveauBloc: boolean; plafondParHeure: number }> = {}) =>
  ({ changement: true, nouveauBloc: false, plafondParHeure: 200, ...o });

describe('le compte des invitations en attente', () => {
  it('« finalement après 12 heures » : à venir, déplacées, la prochaine avec son heure d’avant', () => {
    const e = compter([envoyee(2), envoyee(5)], 24, 12);
    expect(e).toMatchObject({ aVenir: 2, deplacees: 2, aussitot: 0, perdues: 0 });
    expect(e.prochaine).toEqual({ apres: new Date(NOW + 7 * H), avant: new Date(NOW + 19 * H) });
  });

  it('une nouvelle échéance passée depuis peu part aussitôt ; passée au-delà, elle est perdue si l’ancienne était due', () => {
    // Envoyée il y a 12 h 30 : à 12 h, l'échéance est passée de 30 minutes (aussitôt) ; à 24 h, elle était dans 11 h 30.
    // Envoyée il y a 20 h : à 12 h, passée de 8 h (perdue) ; à 24 h, elle était dans 4 h.
    expect(compter([envoyee(12.5), envoyee(20)], 24, 12)).toMatchObject({ aussitot: 1, perdues: 1, aVenir: 0 });
  });

  it('🔴 les bornes du balayage : échéance à l’instant même, ou passée d’exactement la tolérance, partent aussitôt', () => {
    // Échéance = maintenant : pas « à venir » (le balayage la prend), aussitôt. Passée de la tolérance exacte : aussitôt.
    expect(compter([envoyee(12)], 24, 12)).toMatchObject({ aVenir: 0, aussitot: 1 });
    expect(compter([envoyee(13)], 24, 12)).toMatchObject({ aussitot: 1, perdues: 0 });
    // Une milliseconde de plus : hors de la tolérance, perdue (l'ancienne, à 24 h, était encore due).
    expect(compter([new Date(NOW - 13 * H - 1)], 24, 12)).toMatchObject({ aussitot: 0, perdues: 1 });
    // L'ancienne passée d'exactement la tolérance était encore due : la nouvelle, plus loin, la déplace.
    expect(compter([envoyee(25)], 24, 48)).toMatchObject({ aVenir: 1, deplacees: 1 });
  });

  it('🔴 une ancienne échéance passée au-delà de la tolérance : ni « déplacée », ni « perdue » (elle ne serait jamais partie)', () => {
    const allongee = compter([envoyee(30)], 24, 48);
    expect(allongee).toMatchObject({ aVenir: 1, deplacees: 0 });
    expect(allongee.prochaine?.avant).toBeNull();
    expect(compter([envoyee(30)], 24, 12)).toMatchObject({ aVenir: 0, aussitot: 0, perdues: 0 });
  });

  it('🔴 à délai inchangé (un autre scénario de relance), rien n’est déplacé et la prochaine n’a pas d’heure d’avant', () => {
    const e = compter([envoyee(2)], 24, 24);
    expect(e).toMatchObject({ aVenir: 1, deplacees: 0 });
    expect(e.prochaine).toEqual({ apres: new Date(NOW + 22 * H), avant: null });
  });

  it('un allumage (aucune règle d’avant) : rien n’est déplacé ni perdu, et la rafale du clic se compte', () => {
    const e = compter([envoyee(1), envoyee(24.5), envoyee(40)], null, 24);
    expect(e).toMatchObject({ aVenir: 1, deplacees: 0, aussitot: 1, perdues: 0 });
    expect(e.prochaine).toEqual({ apres: new Date(NOW + 23 * H), avant: null });
  });

  it('les seuils : la lecture remonte au plus long des deux délais plus la tolérance', () => {
    expect(seuilsDeRelance(NOW, TOL, 12 * H, 24 * H)).toEqual({
      depuis: new Date(NOW - 25 * H), aVenirApres: new Date(NOW - 12 * H), aussitotDepuis: new Date(NOW - 13 * H),
      ancienneDueDepuis: new Date(NOW - 25 * H),
    });
    expect(seuilsDeRelance(NOW, TOL, 12 * H, null).ancienneDueDepuis).toBeNull();
    // Plus ancienne que la borne : hors du compte, même sous la règle d'avant.
    expect(compterEnMemoire([envoyee(26)], seuilsDeRelance(NOW, TOL, 12 * H, 48 * H)).perdues).toBe(1);
    expect(compterEnMemoire([envoyee(26)], seuilsDeRelance(NOW, TOL, 12 * H, 24 * H)).perdues).toBe(0);
  });
});

describe('les lignes de la page', () => {
  const entete = `Les invitations en attente de relance, comptées à la préparation (${heureEnMots(new Date(NOW), PARIS)}) :`;
  const vide: EcheancesRelance = { aVenir: 0, deplacees: 0, prochaine: null, aussitot: 0, perdues: 0 };

  it('l’en-tête dit l’heure de la préparation, dans le fuseau de l’espace', () => {
    expect(enteteRelances(NOW, PARIS)).toBe('Les invitations en attente de relance, comptées à la préparation (mardi 24 novembre à 11:00) :');
  });

  it('des invitations, pas des relances : au singulier, au pluriel, puis la relecture au départ', () => {
    const e = { aVenir: 1, deplacees: 1, prochaine: { apres: new Date(NOW + 7 * H), avant: new Date(NOW + 19 * H) }, aussitot: 2, perdues: 1 };
    expect(lignesRelances(e, 0, PARIS, ctx(), NOW)).toEqual([
      entete,
      `1 invitation a sa relance à venir, dont 1 à une nouvelle heure : la prochaine partira le ${heureEnMots(new Date(NOW + 7 * H), PARIS)} au lieu du ${heureEnMots(new Date(NOW + 19 * H), PARIS)}.`,
      '2 invitations ont leur échéance tout juste passée : leurs relances partiraient aussitôt le clic.',
      '1 invitation n’aura pas de relance : sa nouvelle échéance est déjà passée, alors que l’ancienne était encore due.',
      RELANCE_RELUE,
    ]);
    expect(lignesRelances({ ...vide, aVenir: 2, prochaine: { apres: new Date(NOW + H), avant: null } }, 0, PARIS, ctx({ changement: false }), NOW))
      .toEqual([entete, `2 invitations ont leur relance à venir : la prochaine partira le ${heureEnMots(new Date(NOW + H), PARIS)}.`, RELANCE_RELUE]);
  });

  it('🔴 la rafale au-delà du plafond horaire de l’automation se dit', () => {
    const e = { ...vide, aussitot: 300 };
    expect(lignesRelances(e, 0, PARIS, ctx({ plafondParHeure: 200 }), NOW)).toContain(
      'Au plus 200 relances partent par heure pour cette automation : au moins 100 de celles-ci ne partiront pas.');
    expect(lignesRelances(e, 0, PARIS, ctx({ plafondParHeure: 300 }), NOW).some((l) => l.startsWith('Au plus'))).toBe(false);
    expect(lignesRelances(e, 0, PARIS, ctx({ plafondParHeure: 0 }), NOW).some((l) => l.startsWith('Au plus'))).toBe(false);
  });

  it('aucune invitation ; le nouveau bloc ; la règle quittée, avant la relecture', () => {
    expect(lignesRelances(vide, 0, PARIS, ctx(), NOW)).toEqual([entete, 'Aucune invitation n’attend de relance.']);
    expect(lignesRelances(vide, 1, PARIS, ctx({ nouveauBloc: true }), NOW)).toEqual([
      entete, 'Aucune invitation du nouveau bloc n’attend de relance.', '1 invitation de l’ancienne règle n’aura plus de relance.']);
    expect(lignesRelances(null, 4, PARIS, ctx(), NOW)).toEqual([entete, '4 invitations de l’ancienne règle n’auront plus de relance.']);
    expect(lignesRelances({ ...vide, aVenir: 1, prochaine: { apres: new Date(NOW + H), avant: null } }, 2, PARIS, ctx({ nouveauBloc: true }), NOW).slice(-2))
      .toEqual(['2 invitations de l’ancienne règle n’auront plus de relance.', RELANCE_RELUE]);
    expect(ligneRelancesQuittees(1)).toBe('1 invitation de l’ancienne règle n’aura plus de relance.');
  });
});

describe('🔴 la page du oui d’une relance Calendly', () => {
  /** L'automation allumée du faux, passée en relance « 24 heures après l'invitation » (le bloc « Accueil » de WF). */
  const RELANCE_24H = { invitationWorkflowId: WF, invitationNodeId: 'r', delai: 24, unite: 'heures' };
  function monterOui() {
    const a = monterAutomations();
    const ligne = a.store.lignes.get(A_ALLUMEE)!;
    ligne.triggerKind = 'calendly_sans_rdv';
    ligne.triggerConfig = { ...RELANCE_24H };
    ligne.workflowId = WF2;
    const envois: DepsEnvoisAuOui = { ...envoisAuOuiInertes, automations: a.oui };
    return { m: monter({ envois }), ...a };
  }
  const regler = (automation: string, changements: Record<string, unknown>) =>
    [{ type: 'configuration_automation' as const, automation, changements }];
  const page = (r: { recapitulatif: string[] }) => r.recapitulatif.join('\n');
  const entete = (now: number) => `Les invitations en attente de relance, comptées à la préparation (${heureEnMots(new Date(now), PARIS)}) :`;

  it('« après 12 heures » : la relance déplacée et sa nouvelle heure ; le clic passe une heure plus tard (l’empreinte ne la porte pas)', async () => {
    const { m, invitations } = monterOui();
    const now = m.horloge.now;
    invitations.push({ workflowId: WF, nodeId: 'r', at: envoyee(2, now) });
    const r = await proposer(m.deps, T, CSM, regler(A_ALLUMEE, {
      triggerKind: 'calendly_sans_rdv', triggerConfig: { ...RELANCE_24H, delai: 12 },
    }));
    if (!r.ok) throw new Error(r.erreur);
    expect(page(r.valeur)).toContain(`${entete(now)}\n`
      + `1 invitation a sa relance à venir, dont 1 à une nouvelle heure : la prochaine partira le ${heureEnMots(new Date(now + 10 * H), PARIS)} `
      + `au lieu du ${heureEnMots(new Date(now + 22 * H), PARIS)}.\n${RELANCE_RELUE}`);
    m.horloge.now += H;
    const clic = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(clic.ok && clic.valeur.etat).toBe('faite');
  });

  it('🔴 un délai raccourci perd les invitations dont la nouvelle échéance est déjà passée (lues jusqu’à l’ancien délai)', async () => {
    const { m, invitations } = monterOui();
    // Envoyée il y a 20 h : à 24 h, sa relance était dans 4 h ; à 12 h, elle est passée de 8 h.
    invitations.push({ workflowId: WF, nodeId: 'r', at: envoyee(20, m.horloge.now) });
    const r = await proposer(m.deps, T, CSM, regler(A_ALLUMEE, {
      triggerKind: 'calendly_sans_rdv', triggerConfig: { ...RELANCE_24H, delai: 12 },
    }));
    if (!r.ok) throw new Error(r.erreur);
    expect(page(r.valeur)).toContain('1 invitation n’aura pas de relance : sa nouvelle échéance est déjà passée, alors que l’ancienne était encore due.');
  });

  it('🔴 quitter la relance (un autre déclencheur) dit les invitations qui n’auront plus de relance', async () => {
    const { m, invitations } = monterOui();
    // À venir (2 h), dans la tolérance (24 h 30 : son échéance vient de passer), trop vieille (30 h : jamais relancée).
    invitations.push(
      { workflowId: WF, nodeId: 'r', at: envoyee(2, m.horloge.now) }, { workflowId: WF, nodeId: 'r', at: envoyee(24.5, m.horloge.now) },
      { workflowId: WF, nodeId: 'r', at: envoyee(30, m.horloge.now) },
    );
    const r = await proposer(m.deps, T, CSM, regler(A_ALLUMEE, { triggerKind: 'keyword', triggerConfig: { keywords: ['rdv'], mode: 'contains' } }));
    if (!r.ok) throw new Error(r.erreur);
    const lignes = r.valeur.recapitulatif;
    const i = lignes.findIndex((l) => l.startsWith('Les invitations en attente de relance'));
    expect(lignes.slice(i)).toEqual([entete(m.horloge.now), '2 invitations de l’ancienne règle n’auront plus de relance.']);
  });

  it('🔴 un autre bloc d’invitation : le nouveau se compte comme un allumage, puis ce que l’ancien ne relancera plus', async () => {
    const { m, invitations, graphes } = monterOui();
    const now = m.horloge.now;
    // Le scénario d'invitation WF gagne un second bloc « Rappel » ; la relance passe à lui.
    graphes.set(WF, { nodes: [...graphes.get(WF)!.nodes, { id: 'r2', type: 'quick_message', position: { x: 0, y: 0 }, data: { body: 'Réservez', name: 'Rappel' } }], edges: [] });
    invitations.push({ workflowId: WF, nodeId: 'r', at: envoyee(2, now) }, { workflowId: WF, nodeId: 'r2', at: envoyee(1, now) });
    // Un autre délai aussi : les invitations du nouveau bloc n'ont aucune échéance d'avant, rien n'y est « déplacé ».
    const r = await proposer(m.deps, T, CSM, regler(A_ALLUMEE, {
      triggerKind: 'calendly_sans_rdv', triggerConfig: { ...RELANCE_24H, invitationNodeId: 'r2', delai: 12 },
    }));
    if (!r.ok) throw new Error(r.erreur);
    const lignes = r.valeur.recapitulatif;
    const i = lignes.findIndex((l) => l.startsWith('Les invitations en attente de relance'));
    expect(lignes.slice(i)).toEqual([
      entete(now),
      `1 invitation a sa relance à venir : la prochaine partira le ${heureEnMots(new Date(now + 11 * H), PARIS)}.`,
      '1 invitation de l’ancienne règle n’aura plus de relance.',
      RELANCE_RELUE,
    ]);
    // Le nouveau bloc sans invitation : « aucune » parle de lui, pas de l'ancien.
    invitations.splice(1, 1);
    const vide = await proposer(m.deps, T, CSM, regler(A_ALLUMEE, {
      triggerKind: 'calendly_sans_rdv', triggerConfig: { ...RELANCE_24H, invitationNodeId: 'r2' },
    }));
    if (!vide.ok) throw new Error(vide.erreur);
    expect(vide.valeur.recapitulatif).toContain('Aucune invitation du nouveau bloc n’attend de relance.');
  });

  it('🔴 la rafale d’un allumage au-delà du plafond horaire de l’automation se dit', async () => {
    const { m, invitations } = monterOui();
    for (let k = 0; k < 201; k++) invitations.push({ workflowId: WF, nodeId: 'r', at: new Date(envoyee(24.5, m.horloge.now).getTime() + k) });
    const r = await proposer(m.deps, T, CSM, regler(A_ETEINTE, {
      enabled: true, triggerKind: 'calendly_sans_rdv', triggerConfig: { ...RELANCE_24H }, workflowId: WF2, cooldownSeconds: null,
    }));
    if (!r.ok) throw new Error(r.erreur);
    expect(page(r.valeur)).toContain('201 invitations ont leur échéance tout juste passée : leurs relances partiraient aussitôt le clic.');
    expect(page(r.valeur)).toContain('Au plus 200 relances partent par heure pour cette automation : au moins 1 de celles-ci ne partira pas.');
  });

  it('allumer une relance : la rafale du clic se dit (les invitations depuis sa création dont l’échéance vient de passer)', async () => {
    const { m, invitations } = monterOui();
    const now = m.horloge.now;
    invitations.push({ workflowId: WF, nodeId: 'r', at: envoyee(24.5, now) }, { workflowId: WF, nodeId: 'r', at: envoyee(3, now) });
    const r = await proposer(m.deps, T, CSM, regler(A_ETEINTE, {
      enabled: true, triggerKind: 'calendly_sans_rdv', triggerConfig: { ...RELANCE_24H }, workflowId: WF2, cooldownSeconds: null,
    }));
    if (!r.ok) throw new Error(r.erreur);
    expect(page(r.valeur)).toContain(`1 invitation a sa relance à venir : la prochaine partira le ${heureEnMots(new Date(now + 21 * H), PARIS)}.`);
    expect(page(r.valeur)).toContain('1 invitation a son échéance tout juste passée : sa relance partirait aussitôt le clic.');
  });

  it('une lecture en échec le dit sans bloquer la page', async () => {
    const { m, oui } = monterOui();
    oui.compterRelances = async () => { throw new Error('base indisponible'); };
    const r = await proposer(m.deps, T, CSM, regler(A_ALLUMEE, {
      triggerKind: 'calendly_sans_rdv', triggerConfig: { ...RELANCE_24H, delai: 12 },
    }));
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.recapitulatif).toContain('Les relances en attente n’ont pas pu être comptées à la préparation.');
  });

  it('une automation qui ne relance ni avant ni après le clic ne compte aucune relance', async () => {
    const { m, invitations } = monterOui();
    invitations.push({ workflowId: WF, nodeId: 'r', at: envoyee(2, m.horloge.now) });
    const r = await proposer(m.deps, T, CSM, regler(A_ETEINTE, { enabled: true }));
    if (!r.ok) throw new Error(r.erreur);
    expect(page(r.valeur)).not.toMatch(/en attente de relance/);
  });
});
