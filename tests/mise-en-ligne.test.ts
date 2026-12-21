import { describe, it, expect } from 'vitest';
import type { WorkflowNode } from '../src/workflow/graph';
import {
  accepter, libelleDe, lireVue, proposer, DUREE_MISE_EN_LIGNE_MS, type ActionGardee, type DemandeAction,
} from '../src/mise-en-ligne/mise-en-ligne';
import type { DepsPublication } from '../src/workflow/modeles-de-bloc';
import { modelesDeBlocInertes } from './routes-inertes';
import {
  ACTIVER, ADMIN, APPEL_DECLARE, AUTRE, BOITE_EMAIL, BROUILLON, CSM, MODELE_EMAIL, T, V1, WF, WF2, bloc, graphe, ligne, monter, proposee,
} from './mise-en-ligne-fixtures';

/**
 * LE OUI DE MISE EN LIGNE (lot 1 du CSM virtuel, B2), sa logique : ce que la proposition refuse sans rien écrire, ce que
 * le clic exige (pas échu, l'état inchangé), qu'il sert une fois, qu'une panne se reprend après le dernier résultat, et
 * qu'un accès retiré bloque. Le magasin est un faux qui reproduit ses requêtes conditionnelles ; la vraie base est
 * éprouvée par `tests/integration/mises-en-ligne.integration.test.ts`.
 */

describe('la proposition : vérifie sans rien écrire', () => {
  it('🔴 le bouton nomme l’effet, le récapitulatif dit ce qui change, et RIEN n’est publié ni branché', async () => {
    const m = monter();
    const r = await proposer(m.deps, T, CSM, ACTIVER);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.valeur.libelle).toBe('Activer sur WhatsApp');
    expect(r.valeur.etat).toBe('proposee');
    // Les publications d'abord, puis le répondeur, quel que soit l'ordre demandé.
    expect(r.valeur.actions.map((a) => a.type)).toEqual(['publier', 'repondeur']);
    expect(r.valeur.recapitulatif[0]).toContain('« Qualification » est publié tel qu’il a été préparé (2 blocs)');
    expect(r.valeur.recapitulatif[1]).toContain('toutes les 24 heures');
    expect(r.valeur.recapitulatif[1]).toContain('c’est l’équipe qui répond');
    expect(r.valeur.expireLe).toBe(new Date(m.horloge.now + DUREE_MISE_EN_LIGNE_MS).toISOString());
    expect(m.publies).toEqual([]);
    expect(m.reglagesEcrits).toEqual([]);
    expect(m.audit).toEqual([]);
    // Lot 6 de la parité : publier ET le répondeur n'est pas une publication simple (l'éditeur n'en fait qu'une partie).
    expect(r.valeur.publicationSimple).toBeUndefined();
  });

  it('🔴 lot 6 de la parité : seule la publication d’UN scénario, sans rien hors de WhatsApp ni contact perdu, est simple ; relue, elle ne l’est plus dite', async () => {
    const m = monter();
    const r = await proposer(m.deps, T, CSM, [{ type: 'publier', scenario: WF }]);
    expect(r.ok && r.valeur.publicationSimple).toBe(true);
    // Ce que la page relit ensuite ne le porte pas : il n'est dit qu'à la préparation.
    const relue = r.ok ? await lireVue(m.deps, T, r.valeur.id) : null;
    expect(relue?.ok).toBe(true);
    expect(relue?.ok && 'publicationSimple' in relue.valeur).toBe(false);
  });

  it('🔴 ce qui part hors de WhatsApp se nomme au lieu du nombre de blocs : l’appel, son hôte, ses données ; l’e-mail, sa boîte, ses destinataires (7g-8)', async () => {
    const m = monter();
    const n = (id: string, type: WorkflowNode['type'], data: Record<string, unknown>): WorkflowNode => ({ id, type, position: { x: 0, y: 0 }, data });
    const aretes = (...ids: string[]) => ids.slice(1).map((id, i) => ({ id: `e${i}`, source: ids[i]!, target: id }));
    m.rows.get(WF)!.draftGraph = {
      nodes: [
        bloc('a', 'Bonjour'),
        n('h1', 'http', { requestId: APPEL_DECLARE, requeteLabel: 'Chercher une commande', champCible: 'commande' }),
        // Le même appel deux fois, et un appel supprimé depuis de Connecteurs API.
        n('h2', 'http', { requestId: APPEL_DECLARE, requeteLabel: 'Chercher une commande' }),
        n('h3', 'http', { requestId: '77777777-1111-4222-8333-444444444444', requeteLabel: 'Ancien' }),
        n('m1', 'email', { emailAccountId: BOITE_EMAIL, templateId: MODELE_EMAIL, to: [{ kind: 'field', field: 'email' }, { kind: 'literal', value: 'ventes@boutique.fr' }] }),
        // Le même e-mail deux fois : nommé une fois.
        n('m2', 'email', { emailAccountId: BOITE_EMAIL, templateId: MODELE_EMAIL, to: [{ kind: 'field', field: 'email' }, { kind: 'literal', value: 'ventes@boutique.fr' }] }),
        // Un bloc à moitié réglé n'envoie rien (`actionOf`) : il ne se nomme pas, et rien ne se lit pour lui.
        n('m3', 'email', { emailAccountId: '', templateId: MODELE_EMAIL, to: [{ kind: 'literal', value: 'x@y.fr' }] }),
      ],
      edges: aretes('a', 'h1', 'h2', 'h3', 'm1', 'm2', 'm3'),
    };
    const r = await proposer(m.deps, T, CSM, [{ type: 'publier', scenario: WF }]);
    expect(r.ok && r.valeur.recapitulatif[0]).toBe('Le scénario « Qualification » est publié tel qu’il a été préparé, et il fait partir hors de WhatsApp '
      + 'l’appel « Chercher une commande » (GET api.boutique.fr), qui emporte « numéro du contact » et le champ « commande » du contact, '
      + 'que le scénario y écrit lui-même (la réponse de l’appel « Chercher une commande ») ; '
      + 'un appel API qui n’existe plus dans Connecteurs API (son bloc ne fera rien) ; '
      + 'l’e-mail « Confirmation », de contact@boutique.fr à l’adresse du champ « email » du contact et ventes@boutique.fr, qui emporte {{prenom}} du modèle.');
    // Lot 6 de la parité : ce qui part vers un tiers se dit sur la page du oui, jamais depuis l'éditeur.
    expect(r.ok && r.valeur.publicationSimple).toBeUndefined();
    // Une lecture par appel, par boîte et par modèle distincts, dans l'espace de la mise en ligne : deux fois chacune, pour la
    // page et pour l'empreinte que le clic recalcule (relecture de la 7g-8).
    expect(m.lecturesTiers).toEqual([...Array(2)].flatMap(() => [`appel:${T}:${APPEL_DECLARE}`, `appel:${T}:77777777-1111-4222-8333-444444444444`, `boite:${T}:${BOITE_EMAIL}`, `modele:${T}:${MODELE_EMAIL}`]));
    // Une restauration le dit aussi, après sa version.
    m.ajouterVersion(WF, 1, m.rows.get(WF)!.draftGraph!);
    const v = await proposer(m.deps, T, CSM, [{ type: 'restaurer', scenario: WF, version: 1 }]);
    expect(v.ok && v.valeur.recapitulatif[0]).toContain('revient à sa version 1, publiée le 20 novembre 2026 (7 blocs). Il fait partir hors de WhatsApp l’appel « Chercher une commande »');
  });

  it('🔴 un bloc en ligne où un contact peut attendre, absent de ce qui part : le récapitulatif le dit (relecture de la 7g-7)', async () => {
    const m = monter();
    const attente: WorkflowNode = { id: 'w', type: 'wait', position: { x: 0, y: 160 }, data: { waitMode: 'delai', delay: 1, unit: 'days' } };
    m.rows.get(WF)!.graph = { nodes: [bloc('a', 'Bonjour'), attente], edges: [{ id: 'a>w', source: 'a', target: 'w' }] };
    const r = await proposer(m.deps, T, CSM, [{ type: 'publier', scenario: WF }]);
    expect(r.ok && r.valeur.recapitulatif[0]).toBe('Le scénario « Qualification » est publié (2 blocs). Attention : 1 bloc où un contact peut '
      + 'attendre (1 Attente) n’y est plus sous le même identifiant, retiré ou modifié et déplacé : un contact qui y attend au moment du clic sort du scénario.');
    // Lot 6 de la parité : un contact perdu se dit sur la page du oui, jamais depuis l'éditeur.
    expect(r.ok && r.valeur.publicationSimple).toBeUndefined();
    // Une restauration aussi : la version 1 n'a pas l'Attente qui est en ligne.
    m.ajouterVersion(WF, 1, V1);
    const v = await proposer(m.deps, T, CSM, [{ type: 'restaurer', scenario: WF, version: 1 }]);
    expect(v.ok && v.valeur.recapitulatif[0]).toContain('(1 bloc). Attention : 1 bloc où un contact peut attendre (1 Attente)');
    // Ce qui part la garde sous son id : rien à dire.
    m.rows.get(WF)!.draftGraph = { nodes: [bloc('a', 'Bonjour'), { ...attente, data: { ...attente.data, delay: 2 } }], edges: [{ id: 'a>w', source: 'a', target: 'w' }] };
    const garde = await proposer(m.deps, T, CSM, [{ type: 'publier', scenario: WF }]);
    expect(garde.ok && garde.valeur.recapitulatif[0]).toBe('Le scénario « Qualification » est publié tel qu’il a été préparé (2 blocs).');
    expect(garde.ok && garde.valeur.publicationSimple).toBe(true);
    expect(v.ok && v.valeur.publicationSimple).toBeUndefined();
  });

  it('le libellé : « Restaurer la version N » pour une restauration seule, « Publier les modifications » sinon', () => {
    const r: ActionGardee = { type: 'restaurer', scenario: WF, nom: 'Q', version: 3, publieeLe: '2026-11-20T09:00:00.000Z', graphe: V1 };
    const p: ActionGardee = { type: 'publier', scenario: WF2, nom: 'A', graphe: V1 };
    expect(libelleDe([r])).toBe('Restaurer la version 3');
    expect(libelleDe([p])).toBe('Publier les modifications');
    expect(libelleDe([r, p])).toBe('Publier les modifications');
  });

  it('🔴 chaque refus, avant toute écriture', async () => {
    const m = monter();
    m.ajouterVersion(WF, 1, V1);
    const cas: Array<[DemandeAction[], number, RegExp]> = [
      [[], 400, /de 1 à 10 actions/],
      [[{ type: 'publier', scenario: 'pas-un-uuid' }], 404, /introuvable/],
      [[{ type: 'publier', scenario: '77777777-7777-4777-8777-777777777777' }], 404, /introuvable/],
      [[{ type: 'publier', scenario: WF2 }], 409, /pas de brouillon/],
      [[{ type: 'restaurer', scenario: WF, version: 1 }], 409, /déjà celle en ligne/],
      [[{ type: 'restaurer', scenario: WF, version: 9 }], 404, /pas de version 9/],
      [[{ type: 'publier', scenario: WF }, { type: 'restaurer', scenario: WF, version: 1 }], 400, /publié deux fois/],
      [[{ type: 'repondeur', scenario: WF2 }, { type: 'repondeur', scenario: WF }, { type: 'publier', scenario: WF }], 400, /une fois au plus/],
      [[{ type: 'repondeur', scenario: WF, delaiHeures: 0 }], 400, /délai/],
    ];
    for (const [demandes, statut, phrase] of cas) {
      const r = await proposer(m.deps, T, CSM, demandes);
      expect(r.ok, JSON.stringify(demandes)).toBe(false);
      if (r.ok) continue;
      expect(r.statut, JSON.stringify(demandes)).toBe(statut);
      expect(r.erreur).toMatch(phrase);
    }
    expect(m.store.lignes.size).toBe(0);
  });

  it('🔴 le répondeur sur un scénario jamais publié exige sa publication dans la même mise en ligne', async () => {
    const m = monter();
    m.rows.set(WF, ligne(WF, 'Qualification', graphe(), BROUILLON));
    const seul = await proposer(m.deps, T, CSM, [{ type: 'repondeur', scenario: WF }]);
    expect(seul.ok).toBe(false);
    if (!seul.ok) expect(seul.erreur).toMatch(/n’est pas publié/);
    expect((await proposer(m.deps, T, CSM, ACTIVER)).ok).toBe(true);
  });

  it('🔴 sans les scénarios dans l’offre, toute action est refusée avec le lien de l’offre, une publication seule comprise', async () => {
    const m = monter({ offre: 'base' });
    for (const demandes of [ACTIVER, [{ type: 'publier', scenario: WF }] as DemandeAction[]]) {
      const r = await proposer(m.deps, T, CSM, demandes);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.statut).toBe(402);
    }
  });

  it('un brouillon que « Publier » refuserait est refusé ici, avec le code de la console', async () => {
    const m = monter();
    const sautSansCible: WorkflowNode = { id: 'g', type: 'aller_a', position: { x: 0, y: 0 }, data: {} };
    m.rows.set(WF, ligne(WF, 'Qualification', V1, graphe(bloc('a', 'Bonjour'), sautSansCible)));
    const r = await proposer(m.deps, T, CSM, [{ type: 'publier', scenario: WF }]);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.statut).toBe(422);
      expect(r.details?.code).toBe('aller_a_invalide');
    }
  });

  it('une mise en ligne d’un autre espace n’existe pas', async () => {
    const m = monter();
    const id = await proposee(m);
    expect((await lireVue(m.deps, AUTRE, id)).ok).toBe(false);
    const clic = await accepter(m.deps, AUTRE, id, ADMIN);
    expect(clic.ok).toBe(false);
    if (!clic.ok) expect(clic.statut).toBe(404);
    expect(m.publies).toEqual([]);
  });
});

describe('le clic : une fois, sur ce qui a été montré', () => {
  it('🔴 publie le brouillon montré, branche le répondeur, et le journal dit qui a cliqué', async () => {
    const m = monter();
    const id = await proposee(m);
    const r = await accepter(m.deps, T, id, ADMIN);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.valeur.etat).toBe('faite');
    expect(r.valeur.actions.map((a) => a.resultat)).toEqual([{ ok: true, etat: 'publie' }, { ok: true, etat: 'branche' }]);
    expect(m.publies).toEqual([{ id: WF, blocs: 2 }]);
    expect(m.reglagesEcrits).toEqual([`scenario:${WF}:86400`]);
    expect(m.audit.map((a) => [a.action, a.userId])).toEqual([
      ['mise_en_ligne.acceptee', ADMIN.userId],
      ['workflow.published', ADMIN.userId],
      ['mise_en_ligne.faite', ADMIN.userId],
    ]);
  });

  it('🔴 un second clic rend le résultat, sans rien refaire', async () => {
    const m = monter();
    const id = await proposee(m);
    await accepter(m.deps, T, id, ADMIN);
    const encore = await accepter(m.deps, T, id, { userId: 'u-admin2' });
    expect(encore.ok).toBe(true);
    if (encore.ok) expect(encore.valeur.etat).toBe('faite');
    expect(m.publies).toHaveLength(1);
    expect(m.reglagesEcrits).toHaveLength(1);
    expect(m.audit.filter((a) => a.action === 'mise_en_ligne.acceptee')).toHaveLength(1);
  });

  it('🔴 un bouton échu au bout de 24 heures est refusé, et rien ne part', async () => {
    const m = monter();
    const id = await proposee(m);
    m.horloge.now += DUREE_MISE_EN_LIGNE_MS;
    const r = await accepter(m.deps, T, id, ADMIN);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.details?.code).toBe('expiree');
    expect((await lireVue(m.deps, T, id)).ok && (await lireVue(m.deps, T, id))).toMatchObject({ valeur: { etat: 'expiree' } });
    expect(m.publies).toEqual([]);
  });

  it('🔴 relecture de la 7g-8 : un appel changé dans Connecteurs API entre la préparation et le clic rend le clic « modifiée »', async () => {
    const m = monter();
    m.rows.get(WF)!.draftGraph = graphe(bloc('a', 'Bonjour'), { id: 'h', type: 'http', position: { x: 0, y: 0 }, data: { requestId: APPEL_DECLARE, requeteLabel: 'Chercher une commande' } });
    const r = await proposer(m.deps, T, CSM, [{ type: 'publier', scenario: WF }]);
    if (!r.ok) throw new Error('proposition attendue');
    // Le graphe ne bouge pas : seul l'appel qu'il désigne emporte désormais l'e-mail du contact, en POST.
    m.appelDeclare.valeur = { ...m.appelDeclare.valeur, methode: 'POST', donnees: [...m.appelDeclare.valeur.donnees, { libelle: 'le champ « email » du contact', champ: 'email' }] };
    const refuse = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(refuse.ok).toBe(false);
    if (!refuse.ok) expect(refuse.details?.code).toBe('modifiee');
    expect(m.publies).toEqual([]);
  });

  it('🔴 un brouillon modifié depuis est refusé (« remontrez ») ; un bloc seulement déplacé ne l’est pas, et part avec sa disposition', async () => {
    const m = monter();
    const id = await proposee(m);
    m.rows.get(WF)!.draftGraph = graphe(bloc('a', 'Bonjour'), bloc('b', 'Autre chose ?'));
    const refuse = await accepter(m.deps, T, id, ADMIN);
    expect(refuse.ok).toBe(false);
    if (!refuse.ok) expect(refuse.details?.code).toBe('modifiee');
    expect(m.publies).toEqual([]);

    const m2 = monter();
    const id2 = await proposee(m2);
    const deplace = graphe(bloc('a', 'Bonjour', 300), bloc('b', 'Votre besoin ?', 600));
    m2.rows.get(WF)!.draftGraph = deplace;
    const ok = await accepter(m2.deps, T, id2, ADMIN);
    expect(ok.ok).toBe(true);
    expect(m2.rows.get(WF)!.graph).toEqual(deplace);
  });

  it('🔴 le graphe MONTRÉ part, pas un brouillon modifié après le clic', async () => {
    const m = monter();
    const id = await proposee(m);
    // Un enregistrement automatique tombe entre l'acceptation et l'exécution (juste après la prise du bail, avant que
    // l'exécution relise le scénario) : c'est le graphe gardé qui part, et le nouveau brouillon reste un brouillon.
    const reclamer = m.store.reclamer.bind(m.store);
    m.store.reclamer = async (t, i, jeton, bailS) => {
      m.rows.get(WF)!.draftGraph = graphe(bloc('z', 'Tout autre chose'));
      return reclamer(t, i, jeton, bailS);
    };
    await accepter(m.deps, T, id, ADMIN);
    expect(m.rows.get(WF)!.graph).toEqual(BROUILLON);
    expect(m.rows.get(WF)!.draftGraph).toEqual(graphe(bloc('z', 'Tout autre chose')));
  });

  it('🔴 une panne au milieu : interrompue, puis un nouveau clic reprend là où elle s’est arrêtée', async () => {
    const m = monter();
    m.ajouterVersion(WF2, 1, graphe(bloc('x', 'Ancien accueil')));
    const id = await proposee(m, [{ type: 'publier', scenario: WF }, { type: 'restaurer', scenario: WF2, version: 1 }]);
    const publier = m.deps.scenarios.publish;
    let appels = 0;
    m.deps.scenarios.publish = async (wfId, t, g) => {
      appels += 1;
      if (appels === 2) throw new Error('base injoignable');
      return publier(wfId, t, g);
    };
    const coupe = await accepter(m.deps, T, id, ADMIN);
    expect(coupe.ok).toBe(true);
    if (coupe.ok) {
      expect(coupe.valeur.etat).toBe('interrompue');
      expect(coupe.valeur.actions.map((a) => a.resultat)).toEqual([{ ok: true, etat: 'publie' }, null]);
    }
    const repris = await accepter(m.deps, T, id, { userId: 'u-admin2' });
    expect(repris.ok).toBe(true);
    if (repris.ok) expect(repris.valeur.etat).toBe('faite');
    // La première action n'a pas été refaite : une publication de WF, une (réussie) de WF2.
    expect(m.publies.map((p) => p.id)).toEqual([WF, WF2]);
    expect(m.audit.filter((a) => a.action === 'mise_en_ligne.acceptee')).toHaveLength(1);
  });

  it('🔴 une exécution en cours (bail tenu) n’est pas doublée par un second clic', async () => {
    const m = monter();
    const id = await proposee(m);
    await m.store.accepter(T, id, ADMIN.userId, m.store.lignes.get(id)!.empreinte);
    await m.store.reclamer(T, id, 'jeton-d-un-autre', 120);
    const r = await accepter(m.deps, T, id, ADMIN);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.valeur.etat).toBe('en_cours');
    expect(m.publies).toEqual([]);
  });

  it('🔴 un refus pendant l’exécution l’arrête : la suite ne part pas, et le journal le dit', async () => {
    const avecModele = graphe({ id: 't', type: 'template', position: { x: 0, y: 0 }, data: { templateName: 'promo', language: 'fr' } });
    const m = monter({
      publication: {
        lignes: {
          ...modelesDeBlocInertes.publication.lignes,
          desModeles: async () => [{ workflowId: WF, modele: 'promo', langue: 'fr', etat: 'refuse', raison: 'refusé par Meta', creeLe: '2026-11-24T00:00:00.000Z', trancheLe: null }],
        },
      },
    });
    m.rows.set(WF, ligne(WF, 'Qualification', V1, avecModele));
    const id = await proposee(m);
    const r = await accepter(m.deps, T, id, ADMIN);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.valeur.etat).toBe('echouee');
    expect(r.valeur.actions[0]!.resultat).toMatchObject({ ok: false, code: 'modele_refuse' });
    expect(r.valeur.actions[1]!.resultat).toBeNull();
    expect(m.reglagesEcrits).toEqual([]);
    expect(m.audit.at(-1)).toMatchObject({ action: 'mise_en_ligne.echouee', detail: { action: 1, code: 'modele_refuse' } });
  });

  it('🔴 un admin retiré, ou l’accès qui a préparé révoqué, avant l’exécution la bloque', async () => {
    for (const retirer of ['clic', 'acces'] as const) {
      const m = monter();
      const id = await proposee(m);
      const ligneFausse = m.store.lignes.get(id)!;
      await m.store.accepter(T, id, ADMIN.userId, ligneFausse.empreinte);
      if (retirer === 'clic') m.store.admins.delete(ADMIN.userId);
      else m.store.revoquees.add(CSM.autorisationId);
      const r = await accepter(m.deps, T, id, { userId: 'u-admin2' });
      expect(r.ok).toBe(true);
      if (!r.ok) continue;
      expect(r.valeur.etat, retirer).toBe('echouee');
      expect(r.valeur.actions[0]!.resultat).toMatchObject({ ok: false, code: 'acces_revoque' });
      expect(m.publies, retirer).toEqual([]);
      expect(m.reglagesEcrits, retirer).toEqual([]);
    }
  });

  it('🔴 un espace redescendu en Base entre la préparation et le clic : refusé, rien n’est publié', async () => {
    const m = monter();
    const id = await proposee(m, [{ type: 'publier', scenario: WF }]);
    m.offre.valeur = 'base';
    const r = await accepter(m.deps, T, id, ADMIN);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.details?.code).toBe('impossible');
    expect(m.publies).toEqual([]);
  });

  it('🔴 une reprise après un refus déjà noté conclut sur lui, sans jamais repartir après', async () => {
    const m = monter();
    const id = await proposee(m);
    await m.store.accepter(T, id, ADMIN.userId, m.store.lignes.get(id)!.empreinte);
    // L'exécution d'avant a noté le refus de la publication, puis s'est arrêtée avant de conclure (une panne).
    await m.store.reclamer(T, id, 'jeton-perdu', 120);
    await m.store.noterResultat(T, id, 'jeton-perdu', { ok: false, code: 'modele_refuse', message: 'refusé par Meta' }, 120);
    m.horloge.now += 121_000;
    const r = await accepter(m.deps, T, id, ADMIN);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.valeur.etat).toBe('echouee');
    expect(r.valeur.actions[1]!.resultat).toBeNull();
    expect(m.reglagesEcrits).toEqual([]);
    expect(m.audit.at(-1)).toMatchObject({ action: 'mise_en_ligne.echouee', detail: { action: 1, code: 'modele_refuse' } });
  });

  it('🔴 restaurer une version republie son graphe d’alors', async () => {
    const m = monter();
    const ancien = graphe(bloc('x', 'Ancien accueil'));
    m.ajouterVersion(WF2, 1, ancien);
    const id = await proposee(m, [{ type: 'restaurer', scenario: WF2, version: 1 }]);
    const vue = await lireVue(m.deps, T, id);
    expect(vue.ok && vue.valeur.libelle).toBe('Restaurer la version 1');
    const r = await accepter(m.deps, T, id, ADMIN);
    expect(r.ok && r.valeur.etat).toBe('faite');
    expect(m.rows.get(WF2)!.graph).toEqual(ancien);
  });
});

/**
 * 🔴 UN TEMPLATE QUI ATTEND META : LE BOUTON ATTEND SON APPROBATION (décision de Julien du 2026-12-08). Claude écrit le
 * brouillon pendant la validation (`tests/workflow-scenarios-api.test.ts`) ; la préparation et le clic relisent le statut
 * chez Meta, sinon le scénario partirait en ligne et chaque envoi serait refusé. Un template de bloc n'est pas relu ici :
 * la publication le juge et programme sa mise en ligne, comme avant.
 */
describe('un template qui attend Meta : le bouton attend son approbation', () => {
  const avecTemplate = graphe({ id: 't', type: 'template', position: { x: 0, y: 0 }, data: { templateName: 'relance', language: 'fr' } });
  const PUBLIER: DemandeAction[] = [{ type: 'publier', scenario: WF }];
  type Lu = Awaited<ReturnType<DepsPublication['statutModele']>>;
  /** Le statut relu chez Meta, modifiable en cours de test ; chaque lecture comptée. */
  const monterAvec = (statut: Lu) => {
    const meta = { statut, lectures: 0 };
    const m = monter({ publication: { statutModele: async () => { meta.lectures += 1; return meta.statut; } } });
    m.rows.set(WF, ligne(WF, 'Qualification', V1, avecTemplate));
    return { m, meta };
  };
  const approuve: Lu = { statut: 'approved', raison: null };

  it('🔴 en validation à la préparation : refusé, rien n’est préparé, et le refus le dit', async () => {
    for (const statut of ['pending', 'in_appeal']) {
      const { m } = monterAvec({ statut, raison: null });
      const r = await proposer(m.deps, T, CSM, PUBLIER);
      expect(r, statut).toMatchObject({ ok: false, statut: 409, details: { code: 'modele_en_validation' } });
      expect(!r.ok && r.erreur, statut).toContain('« relance » (fr) attend encore l’approbation de Meta');
      expect(m.store.lignes.size, statut).toBe(0);
    }
    const { m } = monterAvec(approuve);
    expect((await proposer(m.deps, T, CSM, PUBLIER)).ok).toBe(true);
  });

  it('🔴 approuvé à la préparation, repassé en validation avant le clic : le clic est refusé, rien ne part', async () => {
    const { m, meta } = monterAvec(approuve);
    const id = await proposee(m, PUBLIER);
    // Un template modifié chez Meta repasse en validation.
    meta.statut = { statut: 'pending', raison: null };
    const r = await accepter(m.deps, T, id, ADMIN);
    // Dit à part (relecture du lot) : rien de ce qui a été montré n'a changé, le même bouton resservira.
    expect(r).toMatchObject({ ok: false, statut: 409, details: { code: 'modele_en_validation' } });
    expect(!r.ok && r.erreur).toContain('attend encore l’approbation de Meta');
    expect(!r.ok && r.erreur).toContain('ce bouton reste valable');
    expect(m.publies).toEqual([]);
    // Approuvé de nouveau, rien de ce qui a été montré n'a changé : le même bouton sert.
    meta.statut = approuve;
    expect(await accepter(m.deps, T, id, ADMIN)).toMatchObject({ ok: true, valeur: { etat: 'faite' } });
    expect(m.publies).toEqual([{ id: WF, blocs: 1 }]);
  });

  it('🔴 Meta injoignable : 503 à la préparation ; au clic, rien ne part et le bouton reste valable', async () => {
    const { m, meta } = monterAvec(null);
    expect(await proposer(m.deps, T, CSM, PUBLIER)).toMatchObject({ ok: false, statut: 503 });
    const leve = monter({ publication: { statutModele: async () => { throw new Error('réseau'); } } });
    leve.rows.set(WF, ligne(WF, 'Qualification', V1, avecTemplate));
    expect(await proposer(leve.deps, T, CSM, PUBLIER)).toMatchObject({ ok: false, statut: 503 });
    meta.statut = approuve;
    const id = await proposee(m, PUBLIER);
    meta.statut = null;
    expect(await accepter(m.deps, T, id, ADMIN)).toMatchObject({ ok: false, statut: 503, details: { code: 'indisponible' } });
    expect(m.publies).toEqual([]);
    meta.statut = approuve;
    expect((await accepter(m.deps, T, id, ADMIN)).ok).toBe(true);
    expect(m.publies).toHaveLength(1);
  });

  it('refusé, en pause, supprimé ou d’un statut inattendu : la garde ne juge que l’attente, ils passent comme avant', async () => {
    // Relecture du lot : une restauration de secours ne bute pas sur un template sans rapport (l'envoi le juge, comme avant).
    const cas: Lu[] = [{ statut: 'rejected', raison: 'INVALID_FORMAT' }, { statut: 'paused', raison: null }, 'inconnu', { statut: 'limit_exceeded', raison: null }];
    for (const statut of cas) {
      const { m } = monterAvec(statut);
      expect((await proposer(m.deps, T, CSM, PUBLIER)).ok, JSON.stringify(statut)).toBe(true);
    }
  });

  it('🔴 un scénario mixte : le template de bloc passe sans lecture, l’autre est jugé', async () => {
    const lus: string[] = [];
    const m = monter({
      publication: {
        lignes: {
          ...modelesDeBlocInertes.publication.lignes,
          desModeles: async () => [{ workflowId: WF, modele: 'promo', langue: 'fr', etat: 'en_validation', raison: null, creeLe: '2026-12-08T00:00:00.000Z', trancheLe: null }],
        },
        statutModele: async (_t, modele) => { lus.push(modele); return { statut: 'pending', raison: null }; },
      },
    });
    const mixte = graphe(
      { id: 'p', type: 'template', position: { x: 0, y: 0 }, data: { templateName: 'promo', language: 'fr' } },
      { id: 't', type: 'template', position: { x: 0, y: 0 }, data: { templateName: 'relance', language: 'fr' } },
    );
    m.rows.set(WF, ligne(WF, 'Qualification', V1, mixte));
    const r = await proposer(m.deps, T, CSM, PUBLIER);
    expect(r).toMatchObject({ ok: false, statut: 409, details: { code: 'modele_en_validation' } });
    expect(!r.ok && r.erreur).toContain('« relance »');
    expect(lus).toEqual(['relance']);
  });

  it('🔴 une version restaurée est jugée de même', async () => {
    const { m } = monterAvec({ statut: 'pending', raison: null });
    m.rows.set(WF, ligne(WF, 'Qualification', V1, null));
    m.ajouterVersion(WF, 1, avecTemplate);
    expect(await proposer(m.deps, T, CSM, [{ type: 'restaurer', scenario: WF, version: 1 }]))
      .toMatchObject({ ok: false, statut: 409, details: { code: 'modele_en_validation' } });
  });

  it('🔴 un template de bloc n’est pas relu au oui : la publication le juge et programme sa mise en ligne, comme avant', async () => {
    let lectures = 0;
    const m = monter({
      publication: {
        lignes: {
          ...modelesDeBlocInertes.publication.lignes,
          desModeles: async () => [{ workflowId: WF, modele: 'relance', langue: 'fr', etat: 'en_validation', raison: null, creeLe: '2026-12-08T00:00:00.000Z', trancheLe: null }],
        },
        // Illisible : relu par le oui, il ferait refuser la préparation (503).
        statutModele: async () => { lectures += 1; return null; },
      },
    });
    m.rows.set(WF, ligne(WF, 'Qualification', V1, avecTemplate));
    const r = await proposer(m.deps, T, CSM, PUBLIER);
    if (!r.ok) throw new Error(r.erreur);
    expect(lectures).toBe(0);
    expect((await accepter(m.deps, T, r.valeur.id, ADMIN)).ok).toBe(true);
    // Programmée, pas publiée : le jugement de « Publier » n'a pas bougé.
    expect(m.publies).toEqual([]);
  });
});
