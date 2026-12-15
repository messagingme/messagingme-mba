import { describe, it, expect } from 'vitest';
import { OUTILS, outilsPour, type DepsMcp } from '../src/mcp/outils';
import type { DepsEnvoisAuOui } from '../src/mise-en-ligne/envois';
import type { BilanDeconnexion } from '../src/account/deconnexion-numero';
import { envoisAuOuiInertes } from './routes-inertes';
import { CSM, T, monter } from './mise-en-ligne-fixtures';

/**
 * LES OUTILS DU NUMÉRO (lot 1 du CSM virtuel, B10, livraison 6d) : ce que la déconnexion coupera se LIT ; délier, relier
 * et déconnecter se PRÉPARENT, sans rien couper. Réservés à une personne.
 */
const outil = (nom: string) => OUTILS.find((o) => o.nom === nom)!;
const BILAN: BilanDeconnexion = {
  phoneNumberId: 'pn-1', rattacheLe: '2026-11-01T10:00:00.000Z', affiche: '+33 6 12 34 56 78', wabaId: 'waba-1', partage: false, jeton: 'global', numeroFourni: { numero: '33612345678', vuDeMeta: true },
  conversations: 12, campagnesArretees: 1, mbaAllume: true, contactsSurLaListe: 3,
};

function monterOutils(o: { delie?: boolean; present?: boolean; chez360?: boolean; coupe?: boolean } = {}) {
  const appels: string[] = [];
  const envois: DepsEnvoisAuOui = {
    ...envoisAuOuiInertes,
    numero: {
      ...envoisAuOuiInertes.numero,
      bilanDeconnexion: async (t) => (t === T && o.present !== false ? { ...BILAN } : null),
      numeroDeLEspace: async (t) => (t === T && o.present !== false ? {
        id: 'pn-1', displayPhoneNumber: '+33 6 12 34 56 78', delieLe: o.delie || o.coupe ? '2026-11-28T10:00:00.000Z' : null,
        ...(o.coupe ? { coexistenceCoupeeLe: '2026-11-28T10:00:00.000Z' } : {}),
      } : null),
      delierNumero: async () => { appels.push('delier'); return null; },
      relierNumero: async () => { appels.push('relier'); return null; },
      deconnecterNumero: async () => { appels.push('deconnecter'); throw new Error('jamais'); },
    },
  };
  const m = monter({ envois, offre: 'business' });
  const deps = {
    misesEnLigne: m.deps,
    compte: {
      numero: {
        bilanDeconnexion: async (t: string) => (t === T && o.present !== false ? { ...BILAN } : null),
        numeroDeLEspace: async (t: string) => (t === T ? (o.chez360 ? { fournisseur: '360dialog' } : {}) : null),
      },
    },
  } as unknown as DepsMcp;
  return { deps, appels };
}

describe('les outils du numéro (CSM, B10, livraison 6d)', () => {
  it('🔴 get_disconnection_impact dit ce que la déconnexion coupera, comme la confirmation de l’Accueil ; sans numéro, introuvable', async () => {
    const { deps } = monterOutils();
    expect(await outil('get_disconnection_impact').executer(deps, T, {}, CSM)).toEqual({
      numero: '+33 6 12 34 56 78', conversations: 12, campagnes_arretees: 1, agent_de_meta_allume: true, contacts_sur_la_liste_de_meta: 3,
      compte_partage: false, jeton: 'global', numero_fourni: true, chez_360dialog: false,
    });
    expect(await outil('get_disconnection_impact').executer(monterOutils({ chez360: true }).deps, T, {}, CSM)).toMatchObject({ chez_360dialog: true });
    await expect(outil('get_disconnection_impact').executer(monterOutils({ present: false }).deps, T, {}, CSM)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('🔴 set_number_link refuse de préparer « Relier » sur un numéro dont Meta a coupé la coexistence (tâche 6)', async () => {
    const { deps, appels } = monterOutils({ coupe: true });
    await expect(outil('set_number_link').executer(deps, T, { linked: true }, CSM)).rejects.toMatchObject({ message: expect.stringMatching(/Meta a coupé la liaison/) });
    expect(appels).toEqual([]);
  });

  it('🔴 set_number_link prépare le déliement ou le retour, sans rien couper ; linked est requis', async () => {
    const { deps, appels } = monterOutils();
    const d = await outil('set_number_link').executer(deps, T, { linked: false }, CSM) as { go_live: { bouton: string } };
    expect(d.go_live.bouton).toBe('Délier le numéro');
    const r = await outil('set_number_link').executer(monterOutils({ delie: true }).deps, T, { linked: true }, CSM) as { go_live: { bouton: string } };
    expect(r.go_live.bouton).toBe('Relier le numéro');
    await expect(outil('set_number_link').executer(deps, T, {}, CSM)).rejects.toMatchObject({ code: 'invalid_args' });
    // Relier un numéro relié : refusé, comme l'Accueil n'offre pas le geste.
    await expect(outil('set_number_link').executer(deps, T, { linked: true }, CSM)).rejects.toMatchObject({ code: 'conflict' });
    expect(appels).toEqual([]);
  });

  it('🔴 disconnect_number prépare la déconnexion, sans rien couper', async () => {
    const { deps, appels } = monterOutils();
    const r = await outil('disconnect_number').executer(deps, T, {}, CSM) as { recapitulatif: string[]; go_live: { bouton: string } };
    expect(r.go_live.bouton).toBe('Déconnecter le numéro');
    expect(r.recapitulatif.at(-1)).toBe('La déconnexion ne se rattrape pas.');
    expect(appels).toEqual([]);
  });

  it('🔴 chacun est réservé à une personne : une clé d’API ne les voit pas, et sans personne ils refusent', async () => {
    const noms = ['get_disconnection_impact', 'set_number_link', 'disconnect_number'];
    const cle = outilsPour({ scopes: ['mcp:read', 'mcp:write'], personne: null }).map((o) => o.nom);
    for (const n of noms) expect(cle, n).not.toContain(n);
    const { deps } = monterOutils();
    for (const n of noms) await expect(outil(n).executer(deps, T, { linked: false }, null), n).rejects.toMatchObject({ code: 'forbidden' });
  });
});
