import { describe, it, expect } from 'vitest';
import { champsDeLaFiche, dateLisible, declencheurDe, etatDeLaFiche } from '../src/calendly/fiche';
import { traiterInvite, type DepsTraitementCalendly, type InviteCalendly } from '../src/calendly/traitement';
import type { RdvAEcrire, RdvStocke } from '../src/calendly/store.pg';

/**
 * Ranger un invité Calendly sur sa fiche (tâche 4 du plan `2026-12-04-integration-calendly.md`) : les fonctions pures de
 * la fiche, puis le traitement contre un magasin en mémoire, avec les cas de « À surveiller en relecture ».
 */
const MAINTENANT = new Date('2026-12-04T12:00:00Z');
const FICHE = '11111111-1111-4111-8111-111111111111';
const AUTRE_FICHE = '22222222-2222-4222-8222-222222222222';
const inv = (id: string) => `https://api.calendly.com/scheduled_events/E/invitees/${id}`;

function rdv(id: string, debut: string, o: Partial<RdvStocke> = {}): RdvStocke {
  return { inviteUri: inv(id), inviteId: id, debut: new Date(debut), conseiller: null, typeRdv: null, actif: true, remplaceParUri: null, ...o };
}

function invite(id: string, debut: string, o: Partial<InviteCalendly> = {}): InviteCalendly {
  return {
    uri: inv(id),
    tracking: { utm_content: FICHE },
    scheduled_event: { start_time: debut, name: 'Entretien découverte', event_memberships: [{ user_name: 'Jean Conseil' }] },
    ...o,
  } as InviteCalendly;
}

/** Un magasin en mémoire : les espaces de chaque compte, les fiches de chaque espace, les RDV et les champs. */
function monter(o: { consoleOuverte?: boolean } = {}) {
  const espacesParCompte = new Map<string, string[]>([['compte-a', ['t1']], ['compte-org', ['t1', 't2']]]);
  const fiches = new Map<string, string>([[FICHE, 't1'], [AUTRE_FICHE, 't3']]);
  const rdvs: RdvAEcrire[] = [];
  const champs = new Map<string, Record<string, string>>();
  const evenements: { tenantId: string; contactId: string; declencheur: string }[] = [];
  const deps: DepsTraitementCalendly = {
    magasin: {
      async espacesDuCompte(c) { return espacesParCompte.get(c) ?? []; },
      async ficheParmi(espaces, contactId) {
        const t = fiches.get(contactId);
        return t && espaces.includes(t) ? { tenantId: t, contactId } : null;
      },
      async avecFiche(tenantId, contactId, travail) {
        return travail({
          async rdv() { return rdvs.map(({ compteId: _c, ...r }) => ({ ...r })); },
          async ranger(r) {
            const i = rdvs.findIndex((x) => x.inviteUri === r.inviteUri);
            if (i >= 0) rdvs[i] = { ...r, remplaceParUri: r.remplaceParUri ?? rdvs[i]!.remplaceParUri };
            else rdvs.push({ ...r });
          },
          async marquerRemplace(ancien, nouveau) {
            const r = rdvs.find((x) => x.inviteUri === ancien);
            if (r) { r.remplaceParUri = nouveau; r.actif = false; }
          },
          async ecrireChamps(poser, retirer) {
            const avant = { ...(champs.get(`${tenantId}|${contactId}`) ?? {}) };
            for (const k of retirer) delete avant[k];
            champs.set(`${tenantId}|${contactId}`, { ...avant, ...poser });
          },
        });
      },
    },
    consoleOuverte: async () => o.consoleOuverte ?? true,
    fuseauDe: async () => 'Europe/Paris',
    enfilerEvenement: async (tenantId, contactId, declencheur) => { evenements.push({ tenantId, contactId, declencheur }); },
  };
  const fiche = () => champs.get(`t1|${FICHE}`) ?? {};
  return { deps, rdvs, evenements, fiche };
}
const traiter = (deps: DepsTraitementCalendly, ev: 'cree' | 'annule', i: InviteCalendly, origine: 'webhook' | 'rattrapage' = 'webhook', compte = 'compte-a') =>
  traiterInvite(deps, compte, ev, i, origine, MAINTENANT);

describe('la fiche, en fonctions pures', () => {
  it('le prochain RDV à venir l’emporte ; à défaut, le plus récent', () => {
    const e = etatDeLaFiche([rdv('a', '2026-12-20T09:00:00Z'), rdv('b', '2026-12-10T09:00:00Z'), rdv('c', '2026-11-01T09:00:00Z')], MAINTENANT);
    expect(e.rdv?.inviteId).toBe('b');
    expect(etatDeLaFiche([rdv('c', '2026-11-01T09:00:00Z'), rdv('d', '2026-11-20T09:00:00Z')], MAINTENANT).rdv?.inviteId).toBe('d');
    expect(etatDeLaFiche([], MAINTENANT)).toEqual({ rdvPris: false, rdv: null });
  });

  it('🔴 un remplacé compte tant que son remplaçant n’est pas arrivé, plus après', () => {
    const remplace = rdv('a', '2026-12-10T09:00:00Z', { actif: false, remplaceParUri: inv('b') });
    expect(etatDeLaFiche([remplace], MAINTENANT).rdvPris).toBe(true);
    expect(etatDeLaFiche([remplace, rdv('b', '2026-12-12T09:00:00Z')], MAINTENANT).rdv?.inviteId).toBe('b');
  });

  it('🔴 un seul déclencheur par changement ; « déplacé » seulement pour un vrai report', () => {
    const non = { rdvPris: false, rdv: null };
    const oui = (id: string, d: string) => ({ rdvPris: true, rdv: rdv(id, d) });
    expect(declencheurDe(non, oui('a', '2026-12-10T09:00:00Z'), [])).toBe('calendly_rdv_pris');
    expect(declencheurDe(oui('a', '2026-12-10T09:00:00Z'), non, [])).toBe('calendly_rdv_annule');
    // Le même invité à une autre date, ou son remplaçant : un report.
    expect(declencheurDe(oui('a', '2026-12-10T09:00:00Z'), oui('a', '2026-12-11T09:00:00Z'), [])).toBe('calendly_rdv_deplace');
    const remplace = [rdv('a', '2026-12-10T09:00:00Z', { actif: false, remplaceParUri: inv('b') }), rdv('b', '2026-12-12T09:00:00Z')];
    expect(declencheurDe(oui('a', '2026-12-10T09:00:00Z'), oui('b', '2026-12-12T09:00:00Z'), remplace)).toBe('calendly_rdv_deplace');
    // Un AUTRE RDV qui prend la place d'un RDV annulé : rien.
    const autre = [rdv('a', '2026-12-10T09:00:00Z', { actif: false }), rdv('b', '2026-12-12T09:00:00Z')];
    expect(declencheurDe(oui('a', '2026-12-10T09:00:00Z'), oui('b', '2026-12-12T09:00:00Z'), autre)).toBeNull();
    expect(declencheurDe(oui('a', '2026-12-10T09:00:00Z'), oui('a', '2026-12-10T09:00:00Z'), [])).toBeNull();
    expect(declencheurDe(non, non, [])).toBeNull();
  });

  it('la date en clair, dans le fuseau de l’espace, comme le bloc Fonction JS du CSM', () => {
    expect(dateLisible(new Date('2026-12-07T13:00:00Z'), 'Europe/Paris')).toBe('lundi 7 décembre à 14 h');
    expect(dateLisible(new Date('2026-07-01T07:30:00Z'), 'Europe/Paris')).toBe('mercredi 1er juillet à 9 h 30');
    expect(dateLisible(new Date('2026-12-07T13:00:00Z'), 'Fuseau/Inconnu')).toBe('lundi 7 décembre à 14 h');
  });

  it('les champs : Oui avec la date et l’identifiant ; Non retire tout le reste', () => {
    const e = etatDeLaFiche([rdv('INV1', '2026-12-07T13:00:00Z', { conseiller: 'Jean' })], MAINTENANT);
    expect(champsDeLaFiche(e, 'Europe/Paris')).toEqual({
      poser: {
        calendly_rdv_pris: 'Oui', calendly_date_rdv: '2026-12-07T13:00:00.000Z', calendly_date_rdv_lisible: 'lundi 7 décembre à 14 h',
        calendly_invite: 'INV1', calendly_conseiller: 'Jean',
      },
      retirer: ['calendly_type_rdv'],
    });
    expect(champsDeLaFiche({ rdvPris: false, rdv: null }, 'Europe/Paris')).toEqual({
      poser: { calendly_rdv_pris: 'Non' },
      retirer: ['calendly_date_rdv', 'calendly_date_rdv_lisible', 'calendly_conseiller', 'calendly_type_rdv', 'calendly_invite'],
    });
  });
});

describe('traiterInvite', () => {
  it('🔴 une réservation : la fiche passe à Oui, avec la date, le conseiller, le type ; « RDV pris » part', async () => {
    const { deps, evenements, fiche } = monter();
    const r = await traiter(deps, 'cree', invite('A', '2026-12-10T09:00:00.000000Z'));
    expect(r).toEqual({ issue: 'range', tenantId: 't1', contactId: FICHE, declencheur: 'calendly_rdv_pris' });
    expect(fiche()).toMatchObject({
      calendly_rdv_pris: 'Oui', calendly_date_rdv: '2026-12-10T09:00:00.000Z', calendly_conseiller: 'Jean Conseil',
      calendly_type_rdv: 'Entretien découverte', calendly_invite: 'A',
    });
    expect(evenements).toEqual([{ tenantId: 't1', contactId: FICHE, declencheur: 'calendly_rdv_pris' }]);
  });

  it('🔴 une annulation : Non, la date retirée, « RDV annulé »', async () => {
    const { deps, evenements, fiche } = monter();
    await traiter(deps, 'cree', invite('A', '2026-12-10T09:00:00Z'));
    await traiter(deps, 'annule', invite('A', '2026-12-10T09:00:00Z', { status: 'canceled' }));
    expect(fiche().calendly_rdv_pris).toBe('Non');
    expect(fiche().calendly_date_rdv).toBeUndefined();
    expect(evenements.map((e) => e.declencheur)).toEqual(['calendly_rdv_pris', 'calendly_rdv_annule']);
  });

  it('🔴 un report livré dans l’ordre de la doc (annulation, puis réservation) : jamais Non, un seul « déplacé »', async () => {
    const { deps, evenements, fiche } = monter();
    await traiter(deps, 'cree', invite('A', '2026-12-10T09:00:00Z'));
    await traiter(deps, 'annule', invite('A', '2026-12-10T09:00:00Z', { rescheduled: true, new_invitee: inv('B') }));
    expect(fiche().calendly_rdv_pris).toBe('Oui');
    await traiter(deps, 'cree', invite('B', '2026-12-12T15:00:00Z', { old_invitee: inv('A') }));
    expect(fiche()).toMatchObject({ calendly_rdv_pris: 'Oui', calendly_date_rdv: '2026-12-12T15:00:00.000Z', calendly_invite: 'B' });
    expect(evenements.map((e) => e.declencheur)).toEqual(['calendly_rdv_pris', 'calendly_rdv_deplace']);
  });

  it('🔴 un report livré à l’envers (réservation, puis annulation) : jamais Non, un seul « déplacé »', async () => {
    const { deps, evenements, fiche } = monter();
    await traiter(deps, 'cree', invite('A', '2026-12-10T09:00:00Z'));
    await traiter(deps, 'cree', invite('B', '2026-12-12T15:00:00Z', { old_invitee: inv('A') }));
    expect(fiche()).toMatchObject({ calendly_rdv_pris: 'Oui', calendly_invite: 'B' });
    await traiter(deps, 'annule', invite('A', '2026-12-10T09:00:00Z', { rescheduled: true, new_invitee: inv('B') }));
    expect(fiche()).toMatchObject({ calendly_rdv_pris: 'Oui', calendly_invite: 'B' });
    expect(evenements.map((e) => e.declencheur)).toEqual(['calendly_rdv_pris', 'calendly_rdv_deplace']);
  });

  it('🔴 deux RDV, l’un s’annule : la fiche reste Oui sur l’autre, aucun déclencheur', async () => {
    const { deps, evenements, fiche } = monter();
    await traiter(deps, 'cree', invite('A', '2026-12-10T09:00:00Z'));
    await traiter(deps, 'cree', invite('B', '2026-12-15T09:00:00Z'));
    await traiter(deps, 'annule', invite('A', '2026-12-10T09:00:00Z'));
    expect(fiche()).toMatchObject({ calendly_rdv_pris: 'Oui', calendly_invite: 'B' });
    expect(evenements.map((e) => e.declencheur)).toEqual(['calendly_rdv_pris']);
  });

  it('🔴 le même invité livré deux fois (deux comptes, ou un rejeu) : la même fiche, aucun second déclencheur', async () => {
    const { deps, evenements, rdvs } = monter();
    await traiter(deps, 'cree', invite('A', '2026-12-10T09:00:00Z'), 'webhook', 'compte-a');
    await traiter(deps, 'cree', invite('A', '2026-12-10T09:00:00Z'), 'webhook', 'compte-org');
    expect(rdvs).toHaveLength(1);
    expect(evenements).toHaveLength(1);
  });

  it('🔴 une fiche d’un espace qui n’a pas branché ce compte est ignorée, rien n’est écrit', async () => {
    const { deps, rdvs, evenements } = monter();
    const r = await traiter(deps, 'cree', invite('A', '2026-12-10T09:00:00Z', { tracking: { utm_content: AUTRE_FICHE } }));
    expect(r).toEqual({ issue: 'ignore', raison: 'fiche_inconnue' });
    expect(rdvs).toHaveLength(0);
    expect(evenements).toHaveLength(0);
  });

  it('sans marque, hors offre, ou une date illisible : ignoré', async () => {
    const a = monter();
    expect(await traiter(a.deps, 'cree', invite('A', '2026-12-10T09:00:00Z', { tracking: null }))).toEqual({ issue: 'ignore', raison: 'sans_marque' });
    const b = monter({ consoleOuverte: false });
    expect(await traiter(b.deps, 'cree', invite('A', '2026-12-10T09:00:00Z'))).toEqual({ issue: 'ignore', raison: 'hors_offre' });
    expect(await traiter(a.deps, 'cree', invite('A', 'pas une date'))).toEqual({ issue: 'ignore', raison: 'date_illisible' });
  });

  it('🔴 au rattrapage, un RDV passé se range sans déclencheur ; un RDV à venir déclenche', async () => {
    const { deps, evenements, fiche } = monter();
    await traiter(deps, 'cree', invite('PASSE', '2026-11-20T09:00:00Z'), 'rattrapage');
    expect(fiche().calendly_rdv_pris).toBe('Oui');
    expect(evenements).toHaveLength(0);
    await traiter(deps, 'annule', invite('PASSE', '2026-11-20T09:00:00Z'), 'rattrapage');
    expect(evenements).toHaveLength(0);
    await traiter(deps, 'cree', invite('FUTUR', '2026-12-20T09:00:00Z'), 'rattrapage');
    expect(evenements.map((e) => e.declencheur)).toEqual(['calendly_rdv_pris']);
  });
});
