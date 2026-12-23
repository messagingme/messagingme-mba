import { describe, it, expect } from 'vitest';
import {
  blocsQuiRetiennentPerdus, compilerRecette, decompilerGraphe, cleTemplateRecette, retientUnContact, type ReferencesResolues,
} from '../src/workflow/recette-graphe';
import { empreinteRecette, lireRecette, referencesDe, type Etape } from '../src/workflow/recette';
import { parseGraph, type WorkflowGraph } from '../src/workflow/graph';
import {
  actionOf, cibleDuClicLien, FENETRE_SERVICE_MS, nextNode, waitEstimationMs, waitMode, waitResumeInMs, walk,
} from '../src/workflow/engine';
import type { EvalContext } from '../src/workflow/conditions';

/**
 * LA RECETTE APPREND LES BLOCS DE LA 7G-7 (CSM virtuel, lot I, B10) : l'Attente, le Formulaire, « Extraire du JSON », la
 * sortie « A cliqué sur le lien » (`si_clic`) et le champ rempli par la date ou la dernière saisie (`remplir_avec`). Dans
 * les deux sens : Claude les écrit, et un scénario de la console qui les porte se décrit. Et le contrat public d'avant ne
 * bouge pas d'un octet (`tests/workflow-recette-graphe.test.ts` garde le reste de la recette).
 */
const AGENT = '7f6b1c2e-1d2a-4b3c-8d4e-5f6a7b8c9d0e';
const humain: Etape = { humain: {} };
/** Deux formulaires WhatsApp publiés de l'espace ; un brouillon n'est pas dans les références (`listPublies`). */
const FORMULAIRE = '1234567890';
const AUTRE_FORMULAIRE = '1234567891';
const BROUILLON = '555';

const refs = (): ReferencesResolues => ({
  templates: new Map([
    // Les templates des recettes d'avant : la référence porte un bouton lien sans branche, comme avant la livraison.
    [cleTemplateRecette('relance_devis', 'fr'), {
      etat: 'approuve' as const, refusDocument: null,
      boutons: [{ type: 'QUICK_REPLY', text: 'Oui' }, { type: 'QUICK_REPLY', text: 'Plus tard' }, { type: 'URL', text: 'Site', url: 'https://exemple.fr' }],
      variables: 1,
      indices: [{ position: 1, source: { type: 'field' as const, key: 'prenom' } }],
    }],
    [cleTemplateRecette('info', 'fr'), { etat: 'approuve' as const, refusDocument: null, boutons: [], variables: 0, indices: [] }],
    // Une réponse rapide AVANT deux boutons lien (rangs 1 et 2), et un template aux seuls boutons lien.
    [cleTemplateRecette('suivi_commande', 'fr'), {
      etat: 'approuve' as const, refusDocument: null, variables: 0, indices: [],
      boutons: [
        { type: 'QUICK_REPLY', text: 'Merci' },
        { type: 'URL', text: 'Suivre mon colis', url: 'https://api.messagingme.app/r/abc' },
        { type: 'URL', text: 'Nous écrire', url: 'https://api.messagingme.app/r/def' },
      ],
    }],
    [cleTemplateRecette('lien_seul', 'fr'), {
      etat: 'approuve' as const, refusDocument: null, variables: 0, indices: [], boutons: [{ type: 'URL', text: 'Voir le devis', url: 'https://api.messagingme.app/r/ghi' }],
    }],
  ]),
  agents: new Map([[AGENT, { actif: true, label: 'Conseiller', sorties: [{ code: 'devis', label: 'Veut un devis' }] }]]),
  champs: new Set(['prenom', 'ville', 'besoin', 'budget', 'delai', 'reponse_api', 'statut', 'nb_articles', 'derniere_visite', 'commentaire']),
  champsJson: new Set(['reponse_api']),
  formulaires: new Map([
    [FORMULAIRE, { nom: 'Inscription' }],
    [AUTRE_FORMULAIRE, { nom: 'Rappel' }],
  ]),
  boitesEmail: new Set(),
  modelesEmail: new Set(),
  appels: new Map(),
  // Le 20 décembre 2026 à 11 h à Paris : une Attente datée se juge contre cette heure.
  horloge: { maintenant: Date.parse('2026-12-20T10:00:00Z'), fuseau: 'Europe/Paris' },
});

const compile = (e: Etape, precedent: WorkflowGraph | null = null): WorkflowGraph => {
  const r = compilerRecette(e, refs(), precedent);
  if (!r.ok) throw new Error(`compilation refusée : ${r.message}`);
  return r.valeur;
};
const refusDe = (e: Etape) => {
  const r = compilerRecette(e, refs(), null);
  if (r.ok) throw new Error('attendu : un refus');
  return r;
};
const lue = (entree: unknown) => lireRecette({ nom: 'x', entree });
const refusDeLecture = (entree: unknown) => {
  const r = lue(entree);
  if (r.ok) throw new Error('attendu : un refus');
  return r;
};
const suivant = (g: WorkflowGraph, source: string, handle?: string) =>
  g.nodes.find((n) => n.id === g.edges.find((x) => x.source === source && x.sourceHandle === handle)?.target);
const bloc = (g: WorkflowGraph, type: string) => g.nodes.find((n) => n.type === type)!;
/** Une recette qui ouvre par un message : une Attente n'ouvre jamais un scénario. */
const parMessage = (suite: Etape): Etape => ({ message: { texte: 'Bonjour' }, suite });
const contexte = (now: string, derniereSaisie: string | null = null): EvalContext => ({
  fields: {}, tags: [], optIn: 'opted_in', name: null, phone: null, bsuid: null, now: new Date(now), timeZone: 'Europe/Paris',
  businessHours: {}, derniereSaisie, analyse: null,
});

/** La recette de référence des tests de la recette : un template à deux réponses rapides, un message à fichier, un agent. */
const complete = (): Etape => ({
  template: { nom: 'relance_devis', langue: 'fr', variables: { 1: { champ: 'prenom' } } },
  boutons: [
    { texte: 'Oui', suite: { agent: { agent_id: AGENT } } },
    {
      texte: 'Plus tard',
      suite: {
        message: { texte: 'Voici la brochure', fichier: { url: 'https://exemple.fr/brochure.pdf' } },
        reponses: [{ texte: 'Merci', suite: humain }, { texte: 'Rappel', suite: { message: { texte: 'Je vous rappelle.' } } }],
        autre_reponse: humain,
      },
    },
  ],
  autre_reponse: humain,
});

/**
 * 🔴 LE CONTRAT PUBLIC : la recette de `/v1/scenarios` ne fait qu'AJOUTER. Une recette qui se décrivait avant la livraison
 * se relit à l'identique, donc garde son empreinte : un `If-Match` lu avant le déploiement reste valable après. Les
 * empreintes ci-dessous ont été calculées sur la base de la livraison (`c36581f4f`), avant tout changement : elles ne se
 * recalculent pas, elles se comparent.
 */
describe('🔴 les recettes d’avant la 7g-7 gardent leur relecture et leur empreinte', () => {
  const pilote: Etape = {
    question: { texte: 'Bonjour ! Que recherchez-vous ?', champ: 'besoin' },
    suite: {
      question: { texte: 'Quel est votre budget ?', champ: 'budget', bouton: 'Choisir', ranger_choix: true, sans_reponse_apres: { valeur: 2, unite: 'hours' } },
      menu: [
        { titre: 'Moins de 1 000 €', suite: { action: [{ etiquette: 'petit-budget' }], suite: humain } },
        {
          titre: 'Plus de 1 000 €', description: 'Un conseiller vous rappelle',
          suite: { action: [{ etiquette: 'lead-chaud' }, { champ: 'delai', valeur: 'rapide' }, { retirer_etiquettes: ['froid'] }, { vider_champs: ['ville'] }], suite: humain },
        },
      ],
      autre_reponse: humain,
      sans_reponse: { message: { texte: 'Vous êtes toujours là ? Un conseiller prend le relais.' }, suite: humain },
    },
  };
  const avant: Array<[string, Etape, string]> = [
    ['la recette de référence (un bouton lien sans branche compris)', complete(), '3f8448a82ec0db044c845e197bf066a8'],
    ['un message et sa suite', { message: { texte: 'Bonjour' }, suite: humain }, 'af6e0532932db6bdd326eef592a2a746'],
    ['un message à réponses rapides', { message: { texte: 'Un choix ?' }, reponses: [{ texte: '1', suite: humain }, { texte: '2', suite: { agent: { agent_id: AGENT } } }] }, '0f7f3c7f1666955a8f21caa25c2afabd'],
    ['un template sans bouton', { template: { nom: 'info', langue: 'fr' } }, '8d6689d0f7c6719263d8eb9d013f8869'],
    ['un agent', { agent: { agent_id: AGENT } }, 'b3b2a12e9981036c6987273d82fc9de5'],
    ['le parcours du pilote (Questions et Actions)', pilote, 'a18c4028a8c199d0e6dc26ddefd8f878'],
    ['« En cas d’échec »', { template: { nom: 'info', langue: 'fr' }, si_echec: { message: { texte: 'Repli' }, suite: humain } }, '533956daa315da4af2c294229ff6f6c6'],
    ['la référence et « En cas d’échec »', { ...complete(), si_echec: humain } as Etape, '2fc0660cf3bf278753b5ecfa5a1b5e0a'],
  ];
  for (const [nom, recette, empreinte] of avant) {
    it(nom, () => {
      expect(lue(recette)).toEqual({ ok: true, valeur: { nom: 'x', entree: recette } });
      const relue = decompilerGraphe(compile(recette));
      expect(relue).toEqual({ ok: true, valeur: recette });
      expect(relue.ok && empreinteRecette(relue.valeur)).toBe(empreinte);
    });
  }

  it('un graphe de la console d’avant (une valeur fixe que l’écran marque « fixed ») se relit comme avant', () => {
    const g: WorkflowGraph = {
      nodes: [
        { id: '11111111-aaaa-4bbb-8ccc-dddddddddddd', type: 'quick_message', position: { x: 0, y: 0 }, data: { body: 'Bonjour', quickReplies: [] } },
        { id: '22222222-aaaa-4bbb-8ccc-dddddddddddd', type: 'action', position: { x: 1, y: 0 }, data: { actionKind: 'set_field', fieldKey: 'ville', fieldLabel: 'Ville', valueKind: 'fixed', value: 'Paris' } },
        { id: '33333333-aaaa-4bbb-8ccc-dddddddddddd', type: 'inbox', position: { x: 2, y: 0 }, data: {} },
      ],
      edges: [
        { id: 'xy-1', source: '11111111-aaaa-4bbb-8ccc-dddddddddddd', target: '22222222-aaaa-4bbb-8ccc-dddddddddddd' },
        { id: 'xy-2', source: '22222222-aaaa-4bbb-8ccc-dddddddddddd', target: '33333333-aaaa-4bbb-8ccc-dddddddddddd' },
      ],
    };
    const relue = decompilerGraphe(g);
    expect(relue).toEqual({ ok: true, valeur: { message: { texte: 'Bonjour' }, suite: { action: [{ champ: 'ville', valeur: 'Paris' }], suite: humain } } });
    expect(relue.ok && empreinteRecette(relue.valeur)).toBe('9af89f5d4fa3a1752395f5e5652f93c1');
  });
});

describe('lireRecette : les formes neuves et leurs bornes', () => {
  it('l’Attente : un délai entier, 59 secondes, 30 jours, une date qui existe, les heures ouvrées', () => {
    const a = (attente: unknown) => parMessage({ attente } as Etape);
    expect(lue(a({ valeur: 59, unite: 'seconds' })).ok).toBe(true);
    expect(refusDeLecture(a({ valeur: 60, unite: 'seconds' })).chemin).toBe('entree.suite.attente.valeur');
    expect(lue(a({ valeur: 30, unite: 'days' })).ok).toBe(true);
    expect(refusDeLecture(a({ valeur: 30 * 24 + 1, unite: 'hours' })).chemin).toBe('entree.suite.attente');
    expect(refusDeLecture(a({ valeur: 1.5, unite: 'hours' })).chemin).toBe('entree.suite.attente.valeur');
    expect(refusDeLecture(a({ valeur: 0, unite: 'hours' })).chemin).toBe('entree.suite.attente.valeur');
    expect(refusDeLecture(a({ valeur: 2, unite: 'weeks' })).chemin).toBe('entree.suite.attente.unite');
    expect(refusDeLecture(a({ date: '2026-02-30T09:00' })).chemin).toBe('entree.suite.attente.date');
    expect(refusDeLecture(a({ date: '2026-12-24 09:00' })).chemin).toBe('entree.suite.attente.date');
    expect(refusDeLecture(a({ date: '2026-12-24T24:00' })).chemin).toBe('entree.suite.attente.date');
    expect(lue(a({ date: ' 2026-12-24T09:00 ' }))).toMatchObject({ ok: true, valeur: { entree: { suite: { attente: { date: '2026-12-24T09:00' } } } } });
    expect(refusDeLecture(a({ heures_ouvrees: false })).chemin).toBe('entree.suite.attente.heures_ouvrees');
    expect(refusDeLecture(a({ date: '2026-12-24T09:00', heures_ouvrees: true })).chemin).toBe('entree.suite.attente');
    expect(refusDeLecture(a({})).chemin).toBe('entree.suite.attente');
    expect(refusDeLecture(parMessage({ attente: { valeur: 1, unite: 'hours' }, autre_reponse: humain } as never)).chemin).toBe('entree.suite');
  });

  it('le Formulaire : un identifiant de Meta, un texte de 1 024, un bouton de 30, rognés, jamais vides', () => {
    const f = (formulaire: unknown, reste: object = {}) => parMessage({ formulaire, ...reste } as Etape);
    expect(lue(f({ formulaire_id: FORMULAIRE, texte: '  Inscrivez-vous ', bouton: ' Remplir ' })))
      .toMatchObject({ ok: true, valeur: { entree: { suite: { formulaire: { formulaire_id: FORMULAIRE, texte: 'Inscrivez-vous', bouton: 'Remplir' } } } } });
    expect(refusDeLecture(f({ formulaire_id: 'abc' })).chemin).toBe('entree.suite.formulaire.formulaire_id');
    expect(refusDeLecture(f({ formulaire_id: FORMULAIRE, texte: '  ' })).chemin).toBe('entree.suite.formulaire.texte');
    expect(lue(f({ formulaire_id: FORMULAIRE, texte: 'x'.repeat(1024) })).ok).toBe(true);
    expect(refusDeLecture(f({ formulaire_id: FORMULAIRE, texte: 'x'.repeat(1025) })).chemin).toBe('entree.suite.formulaire.texte');
    expect(lue(f({ formulaire_id: FORMULAIRE, bouton: 'x'.repeat(30) })).ok).toBe(true);
    expect(refusDeLecture(f({ formulaire_id: FORMULAIRE, bouton: 'x'.repeat(31) })).chemin).toBe('entree.suite.formulaire.bouton');
    expect(refusDeLecture(f({ formulaire_id: FORMULAIRE, couleur: 'bleu' })).chemin).toBe('entree.suite.formulaire');
    expect(refusDeLecture(f({ formulaire_id: FORMULAIRE }, { suite: humain })).chemin).toBe('entree.suite');
  });

  it('« Extraire du JSON » : de 1 à 20 lignes, un chemin lisible ou vide, « prendre : valeur » ne s’écrit pas', () => {
    const x = (lignes: unknown) => parMessage({ extraire: { source: 'reponse_api', lignes } } as Etape);
    const ligne = (i: number) => ({ chemin: `a${i}`, champ: 'statut' });
    expect(refusDeLecture(x([])).chemin).toBe('entree.suite.extraire.lignes');
    expect(lue(x(Array.from({ length: 20 }, (_, i) => ligne(i)))).ok).toBe(true);
    expect(refusDeLecture(x(Array.from({ length: 21 }, (_, i) => ligne(i)))).chemin).toBe('entree.suite.extraire.lignes');
    expect(refusDeLecture(x([{ chemin: 'a..b', champ: 'statut' }])).chemin).toBe('entree.suite.extraire.lignes[0].chemin');
    expect(refusDeLecture(x([{ chemin: 'a'.repeat(301), champ: 'statut' }])).chemin).toBe('entree.suite.extraire.lignes[0].chemin');
    expect(refusDeLecture(x([{ chemin: 'a', champ: 'statut', prendre: 'somme' }])).chemin).toBe('entree.suite.extraire.lignes[0].prendre');
    const normale = lue(x([{ chemin: ' a[-1] ', champ: 'statut', prendre: 'valeur' }, { chemin: '', champ: 'commentaire', prendre: 'nombre' }]));
    expect(normale.ok && normale.valeur.entree).toEqual(parMessage({
      extraire: { source: 'reponse_api', lignes: [{ chemin: 'a[-1]', champ: 'statut' }, { chemin: '', champ: 'commentaire', prendre: 'nombre' }] },
    }));
  });

  it('le champ rempli : « maintenant » ou « derniere_saisie », et jamais le consentement', () => {
    expect(lue(parMessage({ action: [{ champ: 'statut', remplir_avec: 'maintenant' }] })).ok).toBe(true);
    expect(refusDeLecture(parMessage({ action: [{ champ: 'statut', remplir_avec: 'demain' }] } as never)).chemin).toBe('entree.suite.action[0]');
    expect(refusDeLecture(parMessage({ action: [{ champ: 'statut', valeur: 'x', remplir_avec: 'maintenant' }] } as never)).chemin).toBe('entree.suite.action[0]');
    expect(refusDeLecture(parMessage({ action: [{ consentement: 'opted_in' }] } as never)).chemin).toBe('entree.suite.action[0]');
  });

  it('« si_clic » : une liste de branches nommées par leur texte, distinctes', () => {
    const t = (si_clic: unknown) => ({ template: { nom: 'suivi_commande', langue: 'fr' }, si_clic });
    expect(refusDeLecture(t([{ texte: 'A', suite: humain }, { texte: ' A ', suite: humain }])).chemin).toBe('entree.si_clic[1].texte');
    expect(refusDeLecture(t([{ texte: 'x'.repeat(26), suite: humain }])).chemin).toBe('entree.si_clic[0].texte');
    expect(refusDeLecture(t({ texte: 'A', suite: humain })).chemin).toBe('entree.si_clic');
  });

  it('referencesDe nomme les formulaires et les champs des blocs neufs', () => {
    const r = referencesDe(parMessage({
      formulaire: { formulaire_id: FORMULAIRE },
      si_rempli: { extraire: { source: 'reponse_api', lignes: [{ chemin: 'a', champ: 'statut' }] }, suite: { action: [{ champ: 'derniere_visite', remplir_avec: 'maintenant' }] } },
    }));
    expect(r.formulaires).toEqual([FORMULAIRE]);
    expect(r.champs.sort()).toEqual(['derniere_visite', 'reponse_api', 'statut']);
    expect(r.attenteDatee).toBe(false);
    expect(referencesDe(parMessage({ attente: { valeur: 1, unite: 'days' }, suite: { attente: { date: '2026-12-24T09:00' } } })).attenteDatee).toBe(true);
  });
});

describe('compilerRecette : les blocs neufs, posés comme la console les pose et joués par le moteur', () => {
  it('🔴 relecture : une Attente datée à plus de 30 jours est refusée à la compilation, contre l’heure et le fuseau de l’espace', () => {
    const datee = (date: string): Etape => parMessage({ attente: { date }, suite: humain });
    // Le 20 décembre à 11 h à Paris : le 19 janvier à 11 h est à 30 jours pile, 11 h 01 au-delà (le moteur plafonnerait).
    expect(compilerRecette(datee('2027-01-19T11:00'), refs(), null).ok).toBe(true);
    expect(refusDe(datee('2027-01-19T11:01'))).toMatchObject({ code: 'invalid_body', chemin: 'entree.suite.attente.date' });
    expect(refusDe(datee('2027-01-19T11:01')).message).toContain('30 jours');
    // Sans l'heure de l'espace, une Attente datée ne se juge pas : refusée.
    const { horloge: _sans, ...sansHorloge } = refs();
    expect(compilerRecette(datee('2026-12-24T09:00'), sansHorloge, null)).toMatchObject({ ok: false, code: 'invalid_body', chemin: 'entree.suite.attente.date' });
    // `lireRecette` ne dépend d'aucune heure : elle lit une date lointaine telle quelle.
    expect(lue(datee('2030-01-01T09:00')).ok).toBe(true);
  });

  it('l’Attente : un délai, une date, les heures ouvrées', () => {
    const delai = bloc(compile(parMessage({ attente: { valeur: 2, unite: 'hours' }, suite: humain })), 'wait');
    expect(delai.data).toEqual({ waitMode: 'delai', delay: 2, unit: 'hours' });
    expect(waitResumeInMs(delai)).toBe(2 * 3_600_000);
    const secondes = bloc(compile(parMessage({ attente: { valeur: 30, unite: 'seconds' } })), 'wait');
    expect(waitResumeInMs(secondes)).toBe(30_000);
    const date = bloc(compile(parMessage({ attente: { date: '2026-12-24T09:00' }, suite: humain })), 'wait');
    expect(date.data).toEqual({ waitMode: 'date', waitDate: '2026-12-24T09:00' });
    // Une heure murale de l'espace : 9 h à Paris le 24 décembre, 24 heures après le 23 à 9 h (8 h UTC).
    expect(waitResumeInMs(date, contexte('2026-12-23T08:00:00Z'))).toBe(24 * 3_600_000);
    const ouvert = bloc(compile(parMessage({ attente: { heures_ouvrees: true } })), 'wait');
    expect(waitMode(ouvert)).toBe('heures_ouvrees');
    // Les deux modes datés comptent pour une attente longue, comme le panneau l'annonce.
    expect(waitEstimationMs(date)).toBe(FENETRE_SERVICE_MS);
    expect(waitEstimationMs(ouvert)).toBe(FENETRE_SERVICE_MS);
    // Une seule sortie, libre : le parcours s'endort sur l'Attente et repart de sa suite.
    const g = compile(parMessage({ attente: { valeur: 2, unite: 'hours' }, suite: humain }));
    expect(walk(g, g.nodes[0]!.id).rest).toEqual({ status: 'sleeping', nodeId: bloc(g, 'wait').id, resumeInMs: 2 * 3_600_000 });
    expect(nextNode(g, bloc(g, 'wait').id)).toBe(bloc(g, 'inbox').id);
  });

  it('le Formulaire : le formulaire publié, son texte, son bouton, ses deux sorties', () => {
    const g = compile(parMessage({
      formulaire: { formulaire_id: FORMULAIRE, texte: 'Inscrivez-vous', bouton: 'Remplir' },
      si_rempli: { action: [{ etiquette: 'inscrit' }] },
      autre_reponse: humain,
    }));
    const f = bloc(g, 'flow');
    expect(f.data).toEqual({ flowId: FORMULAIRE, flowName: 'Inscription', body: 'Inscrivez-vous', cta: 'Remplir' });
    expect(actionOf(f)).toEqual({ kind: 'sendFlow', flowId: FORMULAIRE, flowName: 'Inscription', body: 'Inscrivez-vous', cta: 'Remplir' });
    expect(suivant(g, f.id, 'rempli')?.data.tag).toBe('inscrit');
    expect(suivant(g, f.id, undefined)?.type).toBe('inbox');
    expect(walk(g, g.nodes[0]!.id).rest).toEqual({ status: 'waiting', nodeId: f.id });
    // Sans texte ni bouton : l'accroche et le libellé par défaut du moteur, rien de recopié dans le bloc.
    const nu = bloc(compile(parMessage({ formulaire: { formulaire_id: FORMULAIRE } })), 'flow');
    expect(nu.data).toEqual({ flowId: FORMULAIRE, flowName: 'Inscription' });
    expect(actionOf(nu)).toMatchObject({ body: 'Formulaire : Inscription', cta: 'Envoyer' });
  });

  it('« Extraire du JSON » : la source JSON, les lignes, la mesure', () => {
    const x = bloc(compile(parMessage({
      extraire: { source: 'reponse_api', lignes: [{ chemin: 'commande.statut', champ: 'statut' }, { chemin: 'articles', champ: 'nb_articles', prendre: 'nombre' }, { chemin: '', champ: 'commentaire' }] },
      suite: humain,
    })), 'extraire');
    expect(x.data).toEqual({
      champSource: 'reponse_api',
      lignes: [
        { chemin: 'commande.statut', mesure: 'valeur', champCible: 'statut' },
        { chemin: 'articles', mesure: 'nombre', champCible: 'nb_articles' },
        { chemin: '', mesure: 'valeur', champCible: 'commentaire' },
      ],
    });
    expect(actionOf(x)).toEqual({ kind: 'extraireJson', champSource: 'reponse_api', lignes: x.data.lignes });
  });

  it('le champ rempli par la date ou par la dernière saisie : la nature que pose le panneau', () => {
    const g = compile(parMessage({ action: [{ champ: 'derniere_visite', remplir_avec: 'maintenant' }, { champ: 'commentaire', remplir_avec: 'derniere_saisie' }] }));
    const a = bloc(g, 'action');
    expect(a.data).toEqual({
      actionKind: 'set_field', fieldKey: 'derniere_visite', fieldLabel: 'derniere_visite', valueKind: 'now',
      suite: [{ actionKind: 'set_field', fieldKey: 'commentaire', fieldLabel: 'commentaire', valueKind: 'derniere_saisie' }],
    });
    const actions = walk(g, a.id, contexte('2026-12-01T10:00:00Z', 'Livrez lundi')).actions.map((s) => s.action);
    expect(actions[0]).toMatchObject({ kind: 'field', key: 'derniere_visite' });
    expect(Date.parse((actions[0] as { value: string }).value)).toBe(Date.parse('2026-12-01T10:00:00Z'));
    expect(actions[1]).toEqual({ kind: 'field', key: 'commentaire', value: 'Livrez lundi' });
  });

  it('« A cliqué sur le lien » : une sortie par bouton lien, à son rang parmi tous les boutons, jamais prise pour une suite', () => {
    const g = compile({
      template: { nom: 'suivi_commande', langue: 'fr' },
      boutons: [{ texte: 'Merci', suite: humain }],
      si_clic: [{ texte: 'Nous écrire', suite: { action: [{ etiquette: 'a-ecrit' }] } }],
    });
    const t = g.nodes[0]!;
    expect(parseGraph(g)).not.toBeNull();
    expect(g.edges.filter((e) => e.source === t.id).map((e) => e.sourceHandle).sort()).toEqual(['btn:0', 'clic:btn:2']);
    expect(g.nodes.find((n) => n.id === cibleDuClicLien(g, t.id, null, 2))?.data.tag).toBe('a-ecrit');
    expect(cibleDuClicLien(g, t.id, null, 1)).toBeNull();
    // Le moteur ne prend jamais la sortie d'un signal pour la suite du bloc.
    expect(nextNode(g, t.id)).toBe(bloc(g, 'inbox').id);
  });

  it('un template aux seuls boutons lien attend une réponse écrite : « autre_reponse » y est permise', () => {
    const g = compile({ template: { nom: 'lien_seul', langue: 'fr' }, si_clic: [{ texte: 'Voir le devis', suite: humain }], autre_reponse: { message: { texte: 'Une question ?' } } });
    const t = g.nodes[0]!;
    expect(walk(g, t.id).rest).toEqual({ status: 'waiting', nodeId: t.id });
    expect(suivant(g, t.id, undefined)?.data.body).toBe('Une question ?');
    // Sans aucun bouton, rien à attendre : refusé comme avant.
    expect(refusDe({ template: { nom: 'info', langue: 'fr' }, autre_reponse: humain })).toMatchObject({ code: 'invalid_body', chemin: 'entree.autre_reponse' });
  });

  it('les refus, à leur chemin', () => {
    expect(refusDe(parMessage({ formulaire: { formulaire_id: '999' } }))).toMatchObject({ code: 'unsendable_target', chemin: 'entree.suite.formulaire.formulaire_id' });
    const brouillon = refusDe(parMessage({ formulaire: { formulaire_id: BROUILLON } }));
    expect(brouillon).toMatchObject({ code: 'unsendable_target', chemin: 'entree.suite.formulaire.formulaire_id' });
    expect(brouillon.message).toContain('aucun formulaire publié');
    expect(brouillon.message).toContain('publish_whatsapp_form');
    const ligne = { chemin: 'a', champ: 'statut' };
    expect(refusDe(parMessage({ extraire: { source: 'inconnu', lignes: [ligne] } }))).toMatchObject({ code: 'field_unknown', chemin: 'entree.suite.extraire.source' });
    expect(refusDe(parMessage({ extraire: { source: 'statut', lignes: [ligne] } }))).toMatchObject({ code: 'invalid_body', chemin: 'entree.suite.extraire.source' });
    expect(refusDe(parMessage({ extraire: { source: 'reponse_api', lignes: [ligne, { chemin: 'b', champ: 'inconnu' }] } })))
      .toMatchObject({ code: 'field_unknown', chemin: 'entree.suite.extraire.lignes[1].champ' });
    expect(refusDe(parMessage({ action: [{ champ: 'reponse_api', remplir_avec: 'maintenant' }] }))).toMatchObject({ code: 'invalid_body', chemin: 'entree.suite.action[0].champ' });
    expect(refusDe(parMessage({ action: [{ champ: 'inconnu', remplir_avec: 'derniere_saisie' }] }))).toMatchObject({ code: 'field_unknown', chemin: 'entree.suite.action[0].champ' });
    const pasUnLien = refusDe({ template: { nom: 'suivi_commande', langue: 'fr' }, boutons: [{ texte: 'Merci', suite: humain }], si_clic: [{ texte: 'Merci', suite: humain }] });
    expect(pasUnLien).toMatchObject({ code: 'template_button_unknown', chemin: 'entree.si_clic[0].texte' });
    expect(pasUnLien.message).toContain('« Suivre mon colis », « Nous écrire »');
    expect(refusDe({ template: { nom: 'info', langue: 'fr' }, si_clic: [{ texte: 'Site', suite: humain }] }).message).toContain('aucun bouton lien');
  });
});

describe('l’aller-retour recette, graphe, recette, par bloc neuf', () => {
  const recettes: Array<[string, Etape]> = [
    ['une Attente d’un délai', parMessage({ attente: { valeur: 3, unite: 'days' }, suite: humain })],
    ['une Attente de quelques secondes, sans suite', parMessage({ attente: { valeur: 59, unite: 'seconds' } })],
    ['une Attente jusqu’à une date', parMessage({ attente: { date: '2027-01-15T08:30' }, suite: { message: { texte: 'Bonne année' } } })],
    ['une Attente jusqu’aux heures ouvrées', parMessage({ attente: { heures_ouvrees: true }, suite: humain })],
    ['un Formulaire et ses deux sorties', parMessage({ formulaire: { formulaire_id: FORMULAIRE, texte: 'Inscrivez-vous', bouton: 'Remplir' }, si_rempli: humain, autre_reponse: { message: { texte: 'Pas de souci' } } })],
    ['un Formulaire nu', parMessage({ formulaire: { formulaire_id: FORMULAIRE } })],
    ['un « Extraire du JSON »', parMessage({ extraire: { source: 'reponse_api', lignes: [{ chemin: 'commande.statut', champ: 'statut' }, { chemin: 'articles[-1]', champ: 'commentaire' }, { chemin: 'articles', champ: 'nb_articles', prendre: 'nombre' }] }, suite: humain })],
    ['un champ rempli par la date ou la dernière saisie', parMessage({ action: [{ etiquette: 'vu' }, { champ: 'derniere_visite', remplir_avec: 'maintenant' }, { champ: 'commentaire', remplir_avec: 'derniere_saisie' }], suite: humain })],
    ['« A cliqué sur le lien » avec les réponses rapides', { template: { nom: 'suivi_commande', langue: 'fr' }, boutons: [{ texte: 'Merci', suite: humain }], autre_reponse: humain, si_clic: [{ texte: 'Suivre mon colis', suite: { action: [{ etiquette: 'suivi' }] } }, { texte: 'Nous écrire', suite: humain }] }],
    ['« A cliqué sur le lien » et « En cas d’échec »', { template: { nom: 'lien_seul', langue: 'fr' }, si_echec: humain, si_clic: [{ texte: 'Voir le devis', suite: parMessage(humain) }] }],
    ['un lien sans branche, une réponse écrite', { template: { nom: 'lien_seul', langue: 'fr' }, autre_reponse: humain }],
  ];
  for (const [nom, recette] of recettes) {
    it(nom, () => {
      expect(lue(recette)).toEqual({ ok: true, valeur: { nom: 'x', entree: recette } });
      const relue = decompilerGraphe(compile(recette));
      expect(relue).toEqual({ ok: true, valeur: recette });
      expect(relue.ok && empreinteRecette(relue.valeur)).toBe(empreinteRecette(recette));
    });
  }

  it('l’ordre des clés relues d’un template est celui de la lecture : boutons, autre_reponse, si_echec, si_clic', () => {
    const e: Etape = { template: { nom: 'suivi_commande', langue: 'fr' }, boutons: [{ texte: 'Merci', suite: humain }], autre_reponse: humain, si_echec: humain, si_clic: [{ texte: 'Nous écrire', suite: humain }] };
    const relue = decompilerGraphe(compile(e));
    if (!relue.ok) throw new Error(relue.message);
    expect(Object.keys(relue.valeur)).toEqual(['template', 'boutons', 'autre_reponse', 'si_echec', 'si_clic']);
    const r = lue(e);
    expect(r.ok && Object.keys(r.valeur.entree)).toEqual(['template', 'boutons', 'autre_reponse', 'si_echec', 'si_clic']);
  });
});

/**
 * Un scénario DE LA CONSOLE qui porte les blocs neufs (blocs en UUID, placés à la main, données telles que le panneau les
 * écrit) : il se décrit, et sa réécriture par Claude garde l'id de chaque bloc. 🔴 Une Attente porte des contacts endormis :
 * changer sa durée ne doit jamais changer son id.
 */
describe('un scénario de la console qui porte les blocs neufs', () => {
  const U = (i: number): string => `${String(i).padStart(8, '0')}-aaaa-4bbb-8ccc-dddddddddddd`;
  const console7g7 = (): WorkflowGraph => ({
    nodes: [
      {
        id: U(1), type: 'template', position: { x: 10, y: 10 },
        data: { templateName: 'suivi_commande', language: 'fr', templateButtons: [{ type: 'QUICK_REPLY', text: 'Merci' }, { type: 'URL', text: 'Suivre mon colis', url: 'https://api.messagingme.app/r/abc' }, { type: 'URL', text: 'Nous écrire', url: 'https://api.messagingme.app/r/def' }], variables: [], timeoutValue: 0 },
      },
      { id: U(2), type: 'inbox', position: { x: 20, y: 10 }, data: {} },
      // L'Attente telle que la palette la crée : sans `waitMode`.
      { id: U(3), type: 'wait', position: { x: 20, y: 20 }, data: { delay: 1, unit: 'hours' } },
      // Le Formulaire tel que le sélecteur le règle : le libellé pré-rempli, un rangement vide.
      { id: U(4), type: 'flow', position: { x: 30, y: 20 }, data: { flowId: FORMULAIRE, flowName: 'Inscription', cta: 'Envoyer', rangement: {} } },
      { id: U(5), type: 'extraire', position: { x: 40, y: 20 }, data: { champSource: 'reponse_api', lignes: [{ chemin: 'statut', mesure: 'valeur', champCible: 'statut' }] } },
      // La date, avec une ancienne valeur fixe restée dans `value`, que le moteur ne lit pas.
      { id: U(6), type: 'action', position: { x: 50, y: 20 }, data: { actionKind: 'set_field', fieldKey: 'derniere_visite', fieldLabel: 'Dernière visite', valueKind: 'now', value: 'ancienne' } },
      { id: U(7), type: 'inbox', position: { x: 60, y: 20 }, data: {} },
      { id: U(8), type: 'inbox', position: { x: 40, y: 30 }, data: {} },
    ],
    edges: [
      { id: 'xy-1', source: U(1), target: U(2), sourceHandle: 'btn:0' },
      { id: 'xy-2', source: U(1), target: U(3), sourceHandle: 'clic:btn:1' },
      { id: 'xy-3', source: U(3), target: U(4) },
      { id: 'xy-4', source: U(4), target: U(5), sourceHandle: 'rempli' },
      { id: 'xy-5', source: U(4), target: U(8) },
      { id: 'xy-6', source: U(5), target: U(6) },
      { id: 'xy-7', source: U(6), target: U(7) },
    ],
  });
  const attendue = (): Etape => ({
    template: { nom: 'suivi_commande', langue: 'fr' },
    boutons: [{ texte: 'Merci', suite: humain }],
    si_clic: [{
      texte: 'Suivre mon colis',
      suite: {
        attente: { valeur: 1, unite: 'hours' },
        suite: {
          formulaire: { formulaire_id: FORMULAIRE, bouton: 'Envoyer' },
          si_rempli: { extraire: { source: 'reponse_api', lignes: [{ chemin: 'statut', champ: 'statut' }] }, suite: { action: [{ champ: 'derniere_visite', remplir_avec: 'maintenant' }], suite: humain } },
          autre_reponse: humain,
        },
      },
    }],
  });
  const ids = (x: WorkflowGraph) => x.nodes.map((n) => n.id).sort();

  it('se décrit par la recette', () => {
    expect(decompilerGraphe(console7g7())).toEqual({ ok: true, valeur: attendue() });
  });

  it('🔴 sa réécriture garde l’id et la place de chaque bloc, même quand la durée, le formulaire et les lignes changent', () => {
    const dessine = console7g7();
    const meme = compile(attendue(), dessine);
    expect(ids(meme)).toEqual(ids(dessine));
    for (const n of meme.nodes) expect(n.position, n.id).toEqual(dessine.nodes.find((d) => d.id === n.id)!.position);
    const changee = attendue() as Extract<Etape, { template: unknown }>;
    const attente = changee.si_clic![0]!.suite as Extract<Etape, { attente: unknown }>;
    attente.attente = { valeur: 3, unite: 'days' };
    const formulaire = attente.suite as Extract<Etape, { formulaire: unknown }>;
    formulaire.formulaire = { formulaire_id: AUTRE_FORMULAIRE, texte: 'Une minute ?' };
    (formulaire.si_rempli as Extract<Etape, { extraire: unknown }>).extraire.lignes.push({ chemin: 'articles', champ: 'nb_articles', prendre: 'nombre' });
    const apres = compile(changee, dessine);
    expect(ids(apres)).toEqual(ids(dessine));
    expect(apres.nodes.find((n) => n.id === U(3))!.data).toEqual({ waitMode: 'delai', delay: 3, unit: 'days' });
    expect(apres.nodes.find((n) => n.id === U(4))!.data).toMatchObject({ flowId: AUTRE_FORMULAIRE, flowName: 'Rappel', body: 'Une minute ?' });
  });

  it('ce que la recette ne dit pas de ces blocs reste à la console', () => {
    const avec = (id: string, data: Record<string, unknown>): WorkflowGraph => {
      const g = console7g7();
      return { ...g, nodes: g.nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...data } } : n)) };
    };
    const indescriptible = (g: WorkflowGraph, raison: string) =>
      expect(decompilerGraphe(g)).toMatchObject({ ok: false, code: 'scenario_not_describable', message: expect.stringContaining(raison) });
    // 🔴 Le rangement propre au bloc : il peut retirer une case de consentement au formulaire, ce qu'une recette ne décide pas.
    indescriptible(avec(U(4), { rangement: { optin: '' } }), 'se rangent autrement');
    indescriptible(avec(U(4), { rangement: { email: 'email' } }), 'se rangent autrement');
    indescriptible(avec(U(4), { flowId: '' }), 'sans formulaire choisi');
    indescriptible(avec(U(5), { lignes: [{ chemin: 'statut', champCible: '' }] }), 'ligne d’extraction incomplète');
    indescriptible(avec(U(5), { lignes: [] }), 'un réglage que la recette refuse');
    indescriptible(avec(U(3), { delay: 45, unit: 'days' }), 'un réglage que la recette refuse');
    indescriptible(avec(U(3), { delay: 0 }), 'un réglage que la recette refuse');
    indescriptible(avec(U(3), { waitMode: 'date', waitDate: '2026-02-30T09:00' }), 'un réglage que la recette refuse');
    const g = console7g7();
    const clicVers = (handle: string): WorkflowGraph => ({ ...g, edges: g.edges.map((e) => (e.id === 'xy-2' ? { ...e, sourceHandle: handle } : e)) });
    // Une sortie de clic qu'aucun bouton lien ne porte (une réponse rapide, une carte de carrousel) se nomme dans le refus.
    indescriptible(clicVers('clic:btn:0'), 'A cliqué sur le lien');
    indescriptible(clicVers('clic:card:0:btn:1'), 'A cliqué sur le lien');
    indescriptible({ ...g, edges: g.edges.map((e) => (e.id === 'xy-3' ? { ...e, sourceHandle: 'timeout' } : e)) }, 'sortie d’attente inconnue');
    indescriptible({ ...g, edges: g.edges.map((e) => (e.id === 'xy-5' ? { ...e, sourceHandle: 'autre' } : e)) }, 'sortie de formulaire inconnue');
    indescriptible({ ...g, edges: g.edges.map((e) => (e.id === 'xy-6' ? { ...e, sourceHandle: 'libre' } : e)) }, 'sortie d’extraction inconnue');
  });
});

describe('🔴 relecture : un bloc qui peut retenir un contact s’apparie par sa sous-recette, puis par son chemin', () => {
  const attente = (valeur: number, unite: 'hours' | 'days', suite?: Etape): Etape => ({ attente: { valeur, unite }, ...(suite ? { suite } : {}) });
  const question = (suite: Etape): Etape => ({ question: { texte: 'Votre besoin ?' }, suite });
  const message = (texte: string, suite: Etape): Etape => ({ message: { texte }, suite });
  const relance: Etape = { template: { nom: 'info', langue: 'fr' } };
  const lead = (suite: Etape): Etape => ({ action: [{ etiquette: 'lead' }], suite });
  const attentes = (g: WorkflowGraph) => g.nodes.filter((n) => n.type === 'wait');
  /** Ce que le moteur fait d'un contact endormi sur ce bloc à son réveil (`reprendre`) : il repart du bloc suivant. */
  const auReveil = (g: WorkflowGraph, id: string): string => {
    const ici = g.nodes.find((n) => n.id === id);
    if (!ici) return 'bloc absent : parcours clos, sans suite ni trace';
    const suite = g.nodes.find((n) => n.id === nextNode(g, id));
    return `${ici.type === 'wait' ? `attente de ${String(ici.data.delay)} ${String(ici.data.unit)}` : ici.type}, puis ${suite ? suite.type : 'fin'}`;
  };
  const uniques = (g: WorkflowGraph) => expect(new Set(g.nodes.map((n) => n.id)).size).toBe(g.nodes.length);

  it('(a) une Action insérée après la Question : l’Attente descend d’un étage et garde son id, ses contacts reprennent vers le template', () => {
    const avant = compile(question(attente(1, 'days', relance)));
    const w = attentes(avant)[0]!;
    const apres = compile(question(lead(attente(1, 'days', relance))), avant);
    expect(auReveil(apres, w.id)).toBe('attente de 1 days, puis template');
    // La Question n'a pas bougé : elle garde son id par son chemin, alors que sa sous-recette a changé.
    expect(bloc(apres, 'question').id).toBe(bloc(avant, 'question').id);
    uniques(apres);
    const places = apres.nodes.map((n) => `${n.position.x},${n.position.y}`);
    expect(new Set(places).size).toBe(places.length);
  });

  it('(b) W1 (1 h) retirée devant W2 (3 jours) : W2 garde son id, celui de W1 disparaît au lieu de passer à W2', () => {
    const avant = compile(message('Bonjour', attente(1, 'hours', attente(3, 'days', lead(relance)))));
    const [w1, w2] = attentes(avant);
    const apres = compile(message('Bonjour', attente(3, 'days', lead(relance))), avant);
    // Les contacts de W1 ne sautent pas les 3 jours sur son id : W1 est retirée, et le récapitulatif de mise en ligne le dit.
    expect([auReveil(apres, w1!.id), auReveil(apres, w2!.id)]).toEqual(['bloc absent : parcours clos, sans suite ni trace', 'attente de 3 days, puis action']);
    expect(blocsQuiRetiennentPerdus(avant, apres).map((n) => n.id)).toEqual([w1!.id]);
  });

  it('(c) un message inséré devant W1 : W1 et W2 descendent d’un étage et gardent chacune son id', () => {
    const avant = compile(message('Bonjour', attente(1, 'hours', attente(3, 'days', lead(relance)))));
    const [w1, w2] = attentes(avant);
    const apres = compile(message('Bonjour', message('Petit rappel', attente(1, 'hours', attente(3, 'days', lead(relance))))), avant);
    expect([auReveil(apres, w1!.id), auReveil(apres, w2!.id)]).toEqual(['attente de 1 hours, puis wait', 'attente de 3 days, puis action']);
    expect(blocsQuiRetiennentPerdus(avant, apres)).toEqual([]);
  });

  it('modifiée ET déplacée, une Attente prend un id neuf, jamais celui d’un autre bloc, et le récapitulatif le dira', () => {
    const avant = compile(question(attente(1, 'days', relance)));
    const w = attentes(avant)[0]!;
    const apres = compile(question(lead(attente(2, 'days', relance))), avant);
    expect(auReveil(apres, w.id)).toBe('bloc absent : parcours clos, sans suite ni trace');
    expect(blocsQuiRetiennentPerdus(avant, apres).map((n) => n.id)).toEqual([w.id]);
  });

  it('🔴 un id neuf ne reprend jamais celui d’un bloc remplacé : une Attente insérée au-dessus d’une autre', () => {
    const avant = compile(message('Bonjour', attente(1, 'days', humain)));
    const w = attentes(avant)[0]!;
    const apres = compile(message('Bonjour', attente(2, 'hours', attente(1, 'days', humain))), avant);
    uniques(apres);
    expect(auReveil(apres, w.id)).toBe('attente de 1 days, puis inbox');
    const nouvelle = attentes(apres).find((n) => n.data.delay === 2)!;
    expect(avant.nodes.map((n) => n.id)).not.toContain(nouvelle.id);
  });

  it('le même chemin départage deux sous-recettes égales : une branche insérée devant n’emprunte pas l’id de sa voisine', () => {
    const choix = (textes: string[]): Etape => ({ message: { texte: 'Quand ?' }, reponses: textes.map((texte) => ({ texte, suite: attente(1, 'days', humain) })) });
    const avant = compile(choix(['Matin', 'Soir']));
    const apres = compile(choix(['Midi', 'Matin', 'Soir']), avant);
    const attenteDe = (g: WorkflowGraph, rang: number) => suivant(g, bloc(g, 'quick_message').id, `btn:${rang}`)!;
    expect(attenteDe(apres, 1).id).toBe(attenteDe(avant, 0).id);
    expect(attenteDe(apres, 2).id).toBe(attenteDe(avant, 1).id);
    expect(avant.nodes.map((n) => n.id)).not.toContain(attenteDe(apres, 0).id);
  });

  it('le code public suit le bloc déplacé ; le bloc qui prend son ancien chemin n’en hérite pas', () => {
    const avant = compile(question(attente(1, 'days', relance)));
    const codes: WorkflowGraph = { ...avant, nodes: avant.nodes.map((n, i) => ({ ...n, data: { ...n.data, code: `nod_abc_${String(i).padStart(26, '0')}` } })) };
    const w = attentes(codes)[0]!;
    const apres = compile(question(lead(attente(1, 'days', relance))), codes);
    expect(apres.nodes.find((n) => n.id === w.id)!.data.code).toBe(w.data.code);
    expect(bloc(apres, 'action').data.code).toBeUndefined();
  });

  it('un message ne retient un contact que s’il offre une réponse rapide ; à bouton de lien, le moteur vide ses réponses', () => {
    const m = (data: Record<string, unknown>) => ({ id: 'm', type: 'quick_message' as const, position: { x: 0, y: 0 }, data: { body: 'Voir', ...data } });
    expect(retientUnContact(m({ quickReplies: ['Oui'] }))).toBe(true);
    expect(retientUnContact(m({ quickReplies: ['Oui'], lienActif: true }))).toBe(false);
    expect(retientUnContact(m({ quickReplies: [' '] }))).toBe(false);
    expect(retientUnContact(m({}))).toBe(false);
  });

  it('étendu à chaque bloc qui retient un contact (Question, message à réponses, Formulaire)', () => {
    const choix: Etape = {
      message: { texte: 'Un choix ?' }, reponses: [{ texte: 'Oui', suite: { formulaire: { formulaire_id: FORMULAIRE }, si_rempli: humain } }, { texte: 'Non', suite: humain }],
    };
    const avant = compile(message('Bonjour', question(choix)));
    const apres = compile(message('Bonjour', lead(question(choix))), avant);
    for (const type of ['question', 'flow']) expect(bloc(apres, type).id, type).toBe(bloc(avant, type).id);
    const aChoix = (g: WorkflowGraph) => g.nodes.find((n) => n.data.body === 'Un choix ?')!;
    expect(aChoix(apres).id).toBe(aChoix(avant).id);
    expect(blocsQuiRetiennentPerdus(avant, apres)).toEqual([]);
  });
});
