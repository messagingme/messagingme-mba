import { describe, expect, it } from 'vitest';
import { INTRO_OUI, vueDuFil, type EntreeFil } from '../src/csm/console/fil';
import { BAIL_SECONDES, ecrireMessage, ecrireOui, unPas } from '../src/csm/console/pas';
import { ouiAttendu } from '../web/lib/partage/cibles-console';
import { appel, filDe, monter, ouvrir, reponse, T, tour, U, type Monte } from './csm-fixtures';

/**
 * LE CLIC DE LA PERSONNE TRANSMIS AU CSM (parité des deux CSM, lot 6, Julien à l'essai 401 : « j'ai appuyé sur Publier les
 * modifications et le CSM aurait dû avancer ; c'est moi qui suis obligé de le relancer »). Un bouton que le CSM a préparé
 * dans la séance, cliqué sur la page du oui ou par le « Publier » de l'éditeur qu'il a ouvert : le clic entre une fois, le
 * serveur relit ce qui a été fait, et le CSM enchaîne. Jamais deux fois, jamais pendant un pas, jamais avant l'accord.
 */

const CAMPAGNE = '3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f';
const OUI = '7d1e9b2c-3a4f-4b5c-9d6e-1f2a3b4c5d6e';
const SCENARIO = '9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b';
const PUBLICATION = '4b5c6d7e-8f9a-4b0c-9d1e-2f3a4b5c6d7e';

/** Le faux exécuteur, prolongé : la campagne d'essai rend son bouton du oui, et les relectures disent l'état voulu. */
function avecLeOui(m: Monte, etats: { oui?: string; publieeLe?: string; enLigne?: boolean } = {}) {
  const avant = m.deps.outils.appeler;
  m.deps.outils = {
    ...m.deps.outils,
    appeler: async (qui, nom, args) => {
      if (['prepare_campaign', 'propose_go_live', 'get_go_live', 'list_scenario_versions'].includes(nom)) m.appelsOutils.push({ qui, nom, args });
      if (nom === 'prepare_campaign') {
        const valeur = { campaign_id: CAMPAGNE, go_live: { go_live_id: OUI, bouton: 'Envoyer à 1 contact' } };
        return { texte: JSON.stringify(valeur), erreur: false, ecran: null, valeur };
      }
      if (nom === 'propose_go_live') {
        const valeur = { id: PUBLICATION, etat: 'proposee', libelle: 'Publier les modifications', publication_simple: true };
        return { texte: JSON.stringify(valeur), erreur: false, ecran: `https://console.example/mise-en-ligne?id=${PUBLICATION}`, valeur };
      }
      if (nom === 'get_go_live') {
        const valeur = { id: args.id, etat: etats.oui ?? 'faite', libelle: 'Envoyer à 1 contact', actions: [{ type: 'campagne', nom: 'Essai', resultat: { ok: true } }] };
        return { texte: JSON.stringify(valeur), erreur: false, ecran: null, valeur };
      }
      if (nom === 'list_scenario_versions') {
        // La version en ligne, publiée APRÈS la préparation du bouton (l'horloge du faux est au 2026-12-09 à 10 h) par défaut.
        const valeur = { scenario: args.scenario, nom: 'Parcours Noël', versions: [{ numero: 3, publiee_le: etats.publieeLe ?? '2026-12-09T10:05:00.000Z', blocs: 4, en_ligne: etats.enLigne ?? true }] };
        return { texte: JSON.stringify(valeur), erreur: false, ecran: null, valeur };
      }
      return avant(qui, nom, args);
    },
  };
}

/** Une séance où le CSM a préparé la campagne d'essai : son bouton du oui attend le clic. */
async function campagnePreparee(m: Monte) {
  const qui = await ouvrir(m);
  m.reponses.push(reponse(null, [appel('prepare_campaign', { name: 'Essai', template: { name: 'noel', language: 'fr' } })]));
  m.reponses.push(reponse(`Voici le bouton : https://console.example/mise-en-ligne?id=${OUI} .`));
  await ecrireMessage(m.deps, qui, 'Envoie-la-moi en test', null);
  await tour(m, qui);
  return qui;
}

const ouisDe = (fil: EntreeFil[]) => fil.filter((e) => e.role === 'oui');

describe('le bouton préparé, gardé sur la ligne de son outil', () => {
  it('🔴 la ligne de l’outil qui rend un go_live le garde, et la vue le montre au panneau', async () => {
    const m = monter();
    avecLeOui(m);
    const qui = await campagnePreparee(m);
    const ligne = (await filDe(m, qui)).find((e) => e.role === 'outil' && e.outil === 'prepare_campaign');
    expect(ligne).toMatchObject({ go_live: OUI, emmener: `/mise-en-ligne?id=${OUI}`, montrer: 'mise-en-ligne-bouton' });
    expect(vueDuFil(await filDe(m, qui)).find((e) => e.role === 'outil' && e.outil === 'prepare_campaign')).toMatchObject({ go_live: OUI });
  });

  it('un fil écrit avant le lot 6 se relit, sans bouton gardé : la vue dit `null`, et aucun clic n’y est attendu', () => {
    const ancien: EntreeFil = {
      id: 'o', role: 'outil', appel_id: 'a', outil: 'prepare_campaign', etat: 'fait', resultat: '{}', ecran: null, erreur: false,
      emmener: `/mise-en-ligne?id=${OUI}`, montrer: null, rendez_vous: null, le: '2026-12-21T10:00:00.000Z',
    };
    expect(vueDuFil([ancien])[0]).toMatchObject({ go_live: null });
    expect(ouiAttendu([ancien], { go_live: OUI })).toBeNull();
  });
});

describe('le clic transmis au CSM', () => {
  it('🔴 il entre une fois, relu par le serveur, et le CSM enchaîne de lui-même en le lisant comme une donnée', async () => {
    const m = monter();
    avecLeOui(m);
    const qui = await campagnePreparee(m);
    const modeles = m.appelsModele.length;
    expect(await ecrireOui(m.deps, qui, { go_live: OUI })).toEqual({ issue: 'ok', suite: true });
    const fil = await filDe(m, qui);
    expect(ouisDe(fil)).toEqual([expect.objectContaining({ role: 'oui', go_live: OUI, scenario: null, bouton: 'Envoyer à 1 contact', etat: 'faite' })]);
    // Le serveur a relu le bouton lui-même, jamais sur la parole du navigateur.
    expect(m.appelsOutils.filter((a) => a.nom === 'get_go_live')).toEqual([expect.objectContaining({ args: { id: OUI } })]);
    m.reponses.push(reponse('C’est parti à votre téléphone. Passons à l’audience de la vraie campagne.'));
    expect(await tour(m, qui)).toEqual({ issue: 'ok', suite: false });
    const lu = m.appelsModele[modeles]!.messages.at(-1)!;
    expect(lu.role).toBe('user');
    expect(String(lu.content).startsWith(INTRO_OUI)).toBe(true);
    expect(String(lu.content)).toContain(`go_live_id ${OUI}`);
    // Le panneau le montre en une ligne, sans ce que le serveur a relu.
    expect(vueDuFil(await filDe(m, qui)).find((e) => e.role === 'oui')).toEqual({
      id: expect.any(String), role: 'oui', go_live: OUI, scenario: null, bouton: 'Envoyer à 1 contact', etat: 'faite', le: expect.any(String),
    });
  });

  it('🔴 jamais deux fois pour le même clic : le second n’entre pas, et rien ne se paie', async () => {
    const m = monter();
    avecLeOui(m);
    const qui = await campagnePreparee(m);
    await ecrireOui(m.deps, qui, { go_live: OUI });
    m.reponses.push(reponse('Noté.'));
    await tour(m, qui);
    const avant = await filDe(m, qui);
    const modeles = m.appelsModele.length;
    expect(await ecrireOui(m.deps, qui, { go_live: OUI })).toEqual({ issue: 'non_demande' });
    expect(await filDe(m, qui)).toEqual(avant);
    expect(await unPas(m.deps, qui)).toEqual({ issue: 'ok', suite: false });
    expect(m.appelsModele).toHaveLength(modeles);
  });

  it('🔴 un bouton que le CSM n’a pas préparé dans cette séance, ou pas encore cliqué, n’entre pas', async () => {
    const m = monter();
    avecLeOui(m, { oui: 'proposee' });
    const qui = await campagnePreparee(m);
    const avant = await filDe(m, qui);
    expect(await ecrireOui(m.deps, qui, { go_live: '0f8c2a4e-1b3d-4c5e-8f9a-0b1c2d3e4f5a' })).toEqual({ issue: 'non_demande' });
    // Le bouton attend encore son clic : le serveur le relit, et rien n'entre.
    expect(await ecrireOui(m.deps, qui, { go_live: OUI })).toEqual({ issue: 'non_demande' });
    expect(await filDe(m, qui)).toEqual(avant);
  });

  it('🔴 pas pendant qu’un pas tourne : la séance occupée le refuse, et le panneau le garde pour plus tard', async () => {
    const m = monter();
    avecLeOui(m);
    const qui = await campagnePreparee(m);
    const jeton = await m.seances.prendreBail(T, U, qui.seanceId, BAIL_SECONDES);
    expect(jeton).not.toBeNull();
    expect(await ecrireOui(m.deps, qui, { go_live: OUI })).toEqual({ issue: 'occupee' });
    await m.seances.rendreBail(T, qui.seanceId, jeton!);
    expect(await ecrireOui(m.deps, qui, { go_live: OUI })).toEqual({ issue: 'ok', suite: true });
  });

  it('🔴 pas pendant qu’un appel attend l’accord de l’admin : ses boutons d’abord, l’appel n’est pas annulé', async () => {
    const m = monter();
    avecLeOui(m);
    const qui = await campagnePreparee(m);
    // Le CSM lit un site : la sortie attend l'accord de l'admin.
    m.reponses.push(reponse(null, [appel('preview_site', { url: 'https://exemple.fr' })]));
    await ecrireMessage(m.deps, qui, 'Et mon site ?', null);
    await tour(m, qui);
    const avant = await filDe(m, qui);
    expect(avant.at(-1)).toMatchObject({ role: 'outil', etat: 'a_accorder' });
    expect(await ecrireOui(m.deps, qui, { go_live: OUI })).toEqual({ issue: 'occupee' });
    expect(await filDe(m, qui)).toEqual(avant);
  });

  it('🔴 la publication d’un seul scénario ouvre son éditeur ; son « Publier » cliqué entre une fois, et le bouton du oui de la même publication n’entre plus', async () => {
    const m = monter();
    avecLeOui(m);
    const qui = await ouvrir(m);
    m.reponses.push(reponse(null, [appel('propose_go_live', { actions: [{ type: 'publier', scenario: SCENARIO }] })]));
    m.reponses.push(reponse('Cliquez « Publier », ou la page du oui.'));
    await ecrireMessage(m.deps, qui, 'Je le publie', null);
    await tour(m, qui);
    const ligne = (await filDe(m, qui)).find((e) => e.role === 'outil' && e.outil === 'propose_go_live');
    expect(ligne).toMatchObject({ go_live: PUBLICATION, emmener: `/workflows?open=${SCENARIO}`, montrer: `scenario-publier-${SCENARIO}` });
    expect(m.appelsModele[1]!.messages.at(-1)!.content).toContain('entoure son bouton « Publier »');
    expect(await ecrireOui(m.deps, qui, { scenario: SCENARIO })).toEqual({ issue: 'ok', suite: true });
    expect(ouisDe(await filDe(m, qui))).toEqual([expect.objectContaining({ go_live: PUBLICATION, scenario: SCENARIO, bouton: 'Publier', etat: 'publie' })]);
    expect(m.appelsOutils.filter((a) => a.nom === 'list_scenario_versions')).toEqual([expect.objectContaining({ args: { scenario: SCENARIO } })]);
    expect(await ecrireOui(m.deps, qui, { scenario: SCENARIO })).toEqual({ issue: 'non_demande' });
    expect(await ecrireOui(m.deps, qui, { go_live: PUBLICATION })).toEqual({ issue: 'non_demande' });
  });

  it('🔴 relecture du lot 6 : une version en ligne publiée AVANT la préparation du bouton n’entre pas, ni un autre scénario', async () => {
    const m = monter();
    avecLeOui(m, { publieeLe: '2026-12-09T09:00:00.000Z' });
    const qui = await ouvrir(m);
    m.reponses.push(reponse(null, [appel('propose_go_live', { actions: [{ type: 'publier', scenario: SCENARIO }] })]));
    m.reponses.push(reponse('Cliquez « Publier ».'));
    await ecrireMessage(m.deps, qui, 'Je le publie', null);
    await tour(m, qui);
    expect(await ecrireOui(m.deps, qui, { scenario: SCENARIO })).toEqual({ issue: 'non_demande' });
    expect(await ecrireOui(m.deps, qui, { scenario: CAMPAGNE })).toEqual({ issue: 'non_demande' });
    expect(ouisDe(await filDe(m, qui))).toEqual([]);
  });

  it('🔴 relecture du lot 6 : un clic que la page a refusé entre, relu (rien n’est parti), et dit la suite ; il ne ferme pas le bouton', async () => {
    const etat = { oui: 'proposee' };
    const m = monter();
    avecLeOui(m, etat);
    const qui = await campagnePreparee(m);
    // Sans le code du refus, un bouton qui attend encore n'a pas été cliqué : rien n'entre.
    expect(await ecrireOui(m.deps, qui, { go_live: OUI })).toEqual({ issue: 'non_demande' });
    expect(await ecrireOui(m.deps, qui, { go_live: OUI, refus: 'indisponible' })).toEqual({ issue: 'ok', suite: true });
    const refuse = ouisDe(await filDe(m, qui)).at(-1) as Extract<EntreeFil, { role: 'oui' }>;
    expect(refuse).toMatchObject({ etat: 'refuse', go_live: OUI });
    expect(refuse.resultat).toContain('rien n’est parti');
    expect(refuse.resultat).toContain('le même bouton resservira');
    m.reponses.push(reponse('Recliquez dans un instant.'));
    await tour(m, qui);
    // Recliqué, il passe : le refus ne fermait rien, et c'est le clic abouti qui ferme.
    etat.oui = 'faite';
    expect(await ecrireOui(m.deps, qui, { go_live: OUI })).toEqual({ issue: 'ok', suite: true });
    m.reponses.push(reponse('C’est parti.'));
    await tour(m, qui);
    expect(await ecrireOui(m.deps, qui, { go_live: OUI, refus: 'autre' })).toEqual({ issue: 'non_demande' });
    expect(ouisDe(await filDe(m, qui)).map((e) => (e as { etat: string }).etat)).toEqual(['refuse', 'faite']);
  });

  it('un « refus » transmis pour un bouton qui tourne encore n’entre pas : le serveur ne croit que ce qu’il relit', async () => {
    const m = monter();
    avecLeOui(m, { oui: 'en_cours' });
    const qui = await campagnePreparee(m);
    expect(await ecrireOui(m.deps, qui, { go_live: OUI, refus: 'modifiee' })).toEqual({ issue: 'non_demande' });
    expect(ouisDe(await filDe(m, qui))).toEqual([]);
  });
});
