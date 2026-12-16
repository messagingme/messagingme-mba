import { describe, expect, it } from 'vitest';
import type { OutilExpose } from '../src/agent/llm/chat-client';
import { aSonEcran } from '../src/csm/console/cibles';
import { creerExecuteurCsm, executeurSansOutils } from '../src/csm/console/executeur';
import { ARGS_DE_SEANCE, chercherOutils, outilsDeSeanceExposes, outilsDuCsmConsole } from '../src/csm/console/outils';
import { ecrireMessage } from '../src/csm/console/pas';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import { filDe, monter, ouvrir, reponse, tour } from './csm-fixtures';

/**
 * CHERCHER ET LIRE UN OUTIL (parité des deux CSM, lot 1, tâche 1.2, plan
 * `docs/superpowers/plans/2026-12-16-parite-des-deux-csm-lots-0-1.md`) : le CSM de la console ne reçoit plus que son socle ;
 * il trouve un outil hors du socle par des mots-clés (`chercher_outils`), le lit (`lire_outil`), puis l'appelle.
 */
const CATALOGUE: OutilExpose[] = OUTILS.map((o) => ({ name: o.nom, description: o.description, parameters: { type: 'object' } }));

describe('🔴 chercher un outil dans le catalogue entier', () => {
  it('« campaign » trouve prepare_campaign : la plus petite offre qui l’ouvre, sans écran dans la console aujourd’hui', () => {
    const trouve = chercherOutils('campaign', CATALOGUE).find((o) => o.nom === 'prepare_campaign');
    expect(trouve).toMatchObject({ nom: 'prepare_campaign', offre: 'solo', ecran: false, aFaireFaire: false });
    expect(trouve!.ligne.length).toBeGreaterThan(10);
    expect(trouve!.ligne).not.toContain('\n');
    expect(aSonEcran('prepare_campaign')).toBe(false);
  });

  it('« delete contacts » trouve delete_contacts, à faire faire par la personne (une exclusion de sécurité)', () => {
    expect(chercherOutils('delete contacts', CATALOGUE).find((o) => o.nom === 'delete_contacts')).toMatchObject({ aFaireFaire: true });
  });

  it('une lecture n’a pas d’écran à ouvrir : elle s’appelle telle quelle', () => {
    expect(chercherOutils('find contacts clicked', CATALOGUE).find((o) => o.nom === 'find_contacts')).toMatchObject({ ecran: true, aFaireFaire: false });
  });

  it('les résultats sont bornés, les plus pertinents d’abord, et des mots sans rapport ne trouvent rien', () => {
    expect(chercherOutils('contact', CATALOGUE, 3)).toHaveLength(3);
    expect(chercherOutils('contact', CATALOGUE).length).toBeLessThanOrEqual(8);
    expect(chercherOutils('create scenario', CATALOGUE)[0]?.nom).toBe('create_scenario');
    expect(chercherOutils('zzzqqq', CATALOGUE)).toEqual([]);
  });

  it('ses arguments refusent deux caractères ou moins, et plus de 200', () => {
    expect(ARGS_DE_SEANCE.chercher_outils.safeParse({ mots: 'ab' }).success).toBe(false);
    expect(ARGS_DE_SEANCE.chercher_outils.safeParse({ mots: 'abc' }).success).toBe(true);
    expect(ARGS_DE_SEANCE.chercher_outils.safeParse({ mots: 'a'.repeat(201) }).success).toBe(false);
    expect(ARGS_DE_SEANCE.lire_outil.safeParse({ nom: '' }).success).toBe(false);
    const exposes = outilsDeSeanceExposes().map((o) => o.name);
    expect(exposes).toEqual(expect.arrayContaining(['chercher_outils', 'lire_outil']));
  });
});

describe('🔴 le catalogue entier, à côté de la liste du socle', () => {
  it('l’exécuteur rend tous les outils de `tools/list`, pas seulement ceux de la console', async () => {
    const bouchon = (): unknown => new Proxy(function () {} as never, {
      get: (_c, p) => (typeof p === 'symbol' || p === 'then' ? undefined : bouchon()),
      apply: () => bouchon(),
    });
    const ex = creerExecuteurCsm(bouchon() as DepsMcp);
    const catalogue = (await ex.catalogue()).map((o) => o.name);
    expect(catalogue).toEqual(expect.arrayContaining(['prepare_campaign', 'delete_contacts', ...outilsDuCsmConsole()]));
    expect(catalogue.length).toBe(OUTILS.length);
    expect(await executeurSansOutils.catalogue()).toEqual([]);
  });
});

describe('🔴 les outils de séance chercher_outils et lire_outil, dans le pas', () => {
  it('chercher rend les noms, la ligne, l’offre en clair, l’écran et le « à faire faire »', async () => {
    const m = monter();
    const qui = await ouvrir(m);
    m.reponses.push(reponse(null, [{ nom: 'chercher_outils', args: { mots: 'campaign' } }]), reponse('Trouvé.'));
    await ecrireMessage(m.deps, qui, 'Une campagne', null);
    await tour(m, qui);
    const r = (await filDe(m, qui)).find((e) => e.role === 'outil');
    expect(r).toMatchObject({ outil: 'chercher_outils', erreur: false });
    const lu = JSON.parse(r!.role === 'outil' ? r!.resultat ?? '' : '') as { outils: Array<Record<string, unknown>> };
    expect(lu.outils.find((o) => o.nom === 'prepare_campaign')).toMatchObject({ offre: 'Solo', ecran: false, a_faire_faire: false });
    expect(m.appelsOutils).toEqual([]);
  });

  it('lire rend la description entière et les paramètres d’un outil connu ; refuse un nom inconnu', async () => {
    const m = monter();
    const qui = await ouvrir(m);
    m.reponses.push(
      reponse(null, [{ nom: 'lire_outil', args: { nom: 'prepare_campaign' } }]),
      reponse(null, [{ nom: 'lire_outil', args: { nom: 'inconnu_du_catalogue' } }]),
      reponse('Lu.'),
    );
    await ecrireMessage(m.deps, qui, 'Lisez', null);
    await tour(m, qui);
    const sorties = (await filDe(m, qui)).filter((e) => e.role === 'outil');
    const description = OUTILS.find((o) => o.nom === 'prepare_campaign')!.description;
    expect(sorties[0]).toMatchObject({ outil: 'lire_outil', erreur: false });
    expect(sorties[0]!.role === 'outil' ? sorties[0]!.resultat : '').toContain(description.slice(0, 80));
    expect(sorties[1]).toMatchObject({ outil: 'lire_outil', erreur: true });
    expect(sorties[1]!.role === 'outil' ? sorties[1]!.resultat : '').toContain('inconnu_du_catalogue');
  });
});
