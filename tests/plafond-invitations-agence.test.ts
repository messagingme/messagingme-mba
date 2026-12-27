import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { comptageDesInvitations, plafondDesInvitations, refusDuPlafond } from '../src/agences/plafond-invitations';
import { CompteurDebitMemoire } from '../src/db/debit.memoire';
import type { Comptage, CompteurDebit } from '../src/db/debit';
import { schema } from '../src/config';

/**
 * LE PLAFOND PAR JOUR DES INVITATIONS D'UNE AGENCE (`src/agences/plafond-invitations.ts`, décision du 2026-12-27 : 50).
 * Le compteur est celui d'une copie, aux mêmes règles que la base ; la vraie requête et la vraie table sont jouées par
 * `tests/integration/plafond-invitations-agence.integration.test.ts`.
 */
const PAUL = 'aaaaaaaa-0000-4000-8000-000000000001';
const LEA = 'aaaaaaaa-0000-4000-8000-000000000002';
/** Les marchands, et l'espace de l'agence qui les tient. Tout autre espace est un client direct. */
const MARCHANDS: Record<string, string> = { 'boutique-1': PAUL, 'boutique-2': PAUL, 'salon-1': LEA };

// Le 2026-12-27 à 12 h, heure de Paris (11 h UTC).
const MIDI = Date.UTC(2026, 11, 27, 11, 0, 0);
const HEURE = 3_600_000;

function monter(parJour: number, t0 = MIDI) {
  const horloge = { t: t0 };
  const lus: string[] = [];
  const comptes: Comptage[] = [];
  const memoire = new CompteurDebitMemoire(() => horloge.t);
  const compteur: Pick<CompteurDebit, 'compter'> = {
    compter: async (c) => { comptes.push(...c); return memoire.compter(c); },
  };
  const agences = {
    agenceDuClient: async (clientId: string) => {
      lus.push(clientId);
      const tenantId = MARCHANDS[clientId];
      return tenantId === undefined ? null : { tenantId, client: clientId };
    },
  };
  return { place: plafondDesInvitations({ agences, compteur, parJour, maintenant: () => horloge.t }), horloge, lus, comptes };
}

describe('le plafond par jour des invitations d’une agence', () => {
  it('🔴 la place de trop est refusée, avec le nombre et l’attente jusqu’à minuit, heure de Paris', async () => {
    const m = monter(3);
    for (let i = 0; i < 3; i += 1) expect(await m.place('boutique-1')).toBeNull();
    // 12 h à Paris : il reste douze heures avant minuit.
    expect(await m.place('boutique-1')).toEqual({ max: 3, attenteS: 12 * 3_600 });
    // Un refus ne compte pas : le plafond ne s'éloigne pas à force d'insister.
    m.horloge.t += HEURE;
    expect(await m.place('boutique-1')).toEqual({ max: 3, attenteS: 11 * 3_600 });
  });

  it('🔴 le compte est celui de l’AGENCE, tous ses marchands confondus, et chaque agence a le sien', async () => {
    const m = monter(3);
    expect(await m.place('boutique-1')).toBeNull();
    expect(await m.place('boutique-2')).toBeNull();
    expect(await m.place('boutique-1')).toBeNull();
    // La quatrième, chez l'autre marchand de la même agence : refusée.
    expect(await m.place('boutique-2')).toMatchObject({ max: 3 });
    // L'autre agence n'a rien dépensé.
    expect(await m.place('salon-1')).toBeNull();
    expect(new Set(m.comptes.map((c) => c.cle))).toEqual(new Set([
      `agence.invitations.jour|${PAUL}|2026-12-27`, `agence.invitations.jour|${LEA}|2026-12-27`,
    ]));
  });

  it('🔴 un espace qui n’est celui d’aucune agence n’est ni compté ni refusé', async () => {
    const m = monter(1);
    for (let i = 0; i < 5; i += 1) expect(await m.place('client-direct')).toBeNull();
    expect(m.comptes).toEqual([]);
    // L'espace de l'agence elle-même n'est pas celui d'un marchand : ses invitations partent à notre nom.
    expect(await m.place(PAUL)).toBeNull();
    expect(m.comptes).toEqual([]);
  });

  it('🔴 le jour est celui de Paris : il repart à minuit, heure de Paris, pas à minuit UTC', async () => {
    // 23 h 30 à Paris (22 h 30 UTC) : le jour de Paris finit dans une demi-heure, le jour UTC dans une heure et demie.
    const m = monter(1, Date.UTC(2026, 11, 27, 22, 30, 0));
    expect(await m.place('boutique-1')).toBeNull();
    expect(await m.place('boutique-1')).toEqual({ max: 1, attenteS: 1_800 });
    // 0 h 10 à Paris, encore le 27 en UTC : la place est revenue.
    m.horloge.t = Date.UTC(2026, 11, 27, 23, 10, 0);
    expect(await m.place('boutique-1')).toBeNull();
    expect(m.comptes.at(-1)!.cle).toBe(`agence.invitations.jour|${PAUL}|2026-12-28`);
  });

  it('la fenêtre du compteur est le jour entier de Paris, ancrée à son minuit, changement d’heure compris', () => {
    const hiver = comptageDesInvitations(PAUL.toUpperCase(), 50, MIDI);
    expect(hiver).toEqual({
      cle: `agence.invitations.jour|${PAUL}|2026-12-27`, max: 50,
      origineMs: Date.UTC(2026, 11, 26, 23, 0, 0), dureeMs: 24 * HEURE,
    });
    // Le dimanche du passage à l'heure d'été n'a que 23 heures.
    const ete = comptageDesInvitations(PAUL, 50, Date.UTC(2026, 2, 29, 10, 0, 0));
    expect(ete.dureeMs).toBe(23 * HEURE);
  });

  it('0 désactive : rien n’est lu ni compté', async () => {
    const m = monter(0);
    for (let i = 0; i < 60; i += 1) expect(await m.place('boutique-1')).toBeNull();
    expect(m.lus).toEqual([]);
    expect(m.comptes).toEqual([]);
  });

  it('🔴 base muette : le plafond LÈVE, il ne laisse pas passer', async () => {
    const lit = { agenceDuClient: async () => ({ tenantId: PAUL, client: 'x' }) };
    const muet = { compter: async () => { throw new Error('base muette'); } };
    await expect(plafondDesInvitations({ agences: lit, compteur: muet, parJour: 50 })('boutique-1')).rejects.toThrow('base muette');
    const illisible = { agenceDuClient: async () => { throw new Error('lecture ratée'); } };
    await expect(plafondDesInvitations({ agences: illisible, compteur: muet, parJour: 50 })('boutique-1')).rejects.toThrow('lecture ratée');
  });

  it('le refus se dit à qui clique : l’agence apprend son nombre, le marchand ne lit pas qu’il le partage', () => {
    const plein = { max: 50, attenteS: 120 };
    expect(refusDuPlafond(plein, true)).toEqual({
      ok: false, statut: 429,
      erreur: 'Votre agence a atteint son plafond de 50 invitations par jour, tous clients confondus. Il repart à minuit, heure de Paris.',
      details: { code: 'invitations_jour', reessayerDansS: 120 },
    });
    const marchand = refusDuPlafond(plein, false);
    expect(marchand).toMatchObject({ statut: 429, details: { code: 'invitations_jour', reessayerDansS: 120 } });
    expect(marchand.erreur).toBe('Le plafond d’invitations du jour est atteint. Réessayez demain : il repart à minuit, heure de Paris.');
    expect(marchand.erreur).not.toMatch(/agence|50/i);
  });
});

describe('le plafond des invitations d’une agence, dans le câblage', () => {
  const index = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

  it('🔴 50 par défaut, et 0 est accepté (le levier d’urgence)', () => {
    expect(schema.parse({}).AGENCE_INVITATIONS_PAR_JOUR).toBe(50);
    expect(schema.parse({ AGENCE_INVITATIONS_PAR_JOUR: '0' }).AGENCE_INVITATIONS_PAR_JOUR).toBe(0);
    expect(schema.safeParse({ AGENCE_INVITATIONS_PAR_JOUR: '-1' }).success).toBe(false);
  });

  it('🔴 les trois portes de l’invitation reçoivent la MÊME place, comptée en base au total des copies', () => {
    const debut = index.indexOf('const invitationDeLaConsole = {');
    const bloc = index.slice(debut, index.indexOf('} satisfies', debut));
    expect(bloc).toContain('placeDuJour: plafondDesInvitations({ agences: agencesStore, compteur: compteurDebit, parJour: config.AGENCE_INVITATIONS_PAR_JOUR }),');
    // Compte & équipe, la route de l'agence, le oui d'une invitation préparée par Claude.
    expect(index).toContain('      ...invitationDeLaConsole,\n      lienInvitation:');
    expect(index).toContain('invitation: { users: userStore, ...invitationDeLaConsole }, audit: auditSink,');
    expect(index).toContain('equipe: { users: userStore, invitation: invitationDeLaConsole },');
    // Le compteur du socle est celui de la base, jamais celui d'une copie.
    expect(readFileSync(new URL('../src/socle.ts', import.meta.url), 'utf8')).toContain('const compteurDebit = new PgCompteurDebit(pool);');
  });
});
