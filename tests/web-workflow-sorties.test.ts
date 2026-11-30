import { describe, it, expect } from 'vitest';
import { SORTIE_LIBRE, poigneeCanevas, poigneeGraphe, sansSortieEnsuite, sansSortieFichier, sansSortiePasDeReponse, sortieEcriteANommer, uneAreteParSortie } from '../web/lib/workflow-sorties';
import { etapeOffreUnChoix } from '../src/workflow/engine';

/**
 * La SORTIE LIBRE d'un bloc, et la traduction entre le canevas et le graphe enregistré.
 *
 * 🔴 CE QUE CES TESTS FERMENT, ET C'EST MESURÉ. Dans le graphe enregistré, la sortie libre est une arête SANS
 * `sourceHandle` : c'est le contrat du moteur (`nextNodeSansHandle`). React Flow, lui, ancre une arête sans
 * poignée sur la PREMIÈRE poignée de sortie du bloc : la flèche de « Toute autre réponse » était donc dessinée
 * sur la ligne de la première réponse rapide, où une autre flèche part déjà. Vérifié le 2026-08-28 en mesurant
 * le point de départ des flèches dans le DOM : l'arête libre partait exactement à l'ordonnée de `btn:0`.
 *
 * D'où la règle testée ici : le canevas NOMME cette poignée, le graphe enregistré continue de ne rien porter.
 */
describe('la sortie libre, entre le canevas et le graphe', () => {
  it('🔴 une arête sans poignée part de la sortie libre DANS LE CANEVAS', () => {
    // Sans ça, React Flow l'ancre sur la première poignée du bloc : deux flèches semblent partir de la même
    // réponse, et celle qu'on vient de relier n'apparaît pas là où on l'a tirée.
    expect(poigneeCanevas(undefined)).toBe(SORTIE_LIBRE);
    expect(poigneeCanevas(null)).toBe(SORTIE_LIBRE);
    expect(poigneeCanevas('')).toBe(SORTIE_LIBRE);
  });

  it('une poignée nommée reste elle-même', () => {
    for (const h of ['btn:0', 'row:2', 'timeout', 'true', 'false', 'sent', 'unreachable', 'sortie:fini', 'card:1:btn:0']) {
      expect(poigneeCanevas(h), h).toBe(h);
    }
  });

  it('🔴 la sortie libre redevient une arête SANS poignée à l’enregistrement', () => {
    // Le moteur lit `!e.sourceHandle` pour router une réponse hors boutons. Enregistrer « libre » ferait
    // disparaître cette branche du parcours, sur tous les scénarios déjà en production.
    expect(poigneeGraphe(SORTIE_LIBRE)).toBeUndefined();
    expect(poigneeGraphe(undefined)).toBeUndefined();
    expect(poigneeGraphe('')).toBeUndefined();
  });

  it('🔴 l’aller-retour ne change RIEN à un graphe existant', () => {
    // La garantie qui compte : ouvrir un scénario et l'enregistrer sans y toucher ne doit pas modifier ses
    // arêtes. Sept arêtes libres existent en production au 2026-08-28.
    for (const avant of [undefined, 'btn:0', 'row:1', 'sortie:escalade']) {
      expect(poigneeGraphe(poigneeCanevas(avant)), String(avant)).toBe(avant);
    }
  });

  it('🔴 une seule arête par sortie : le canevas montre ce que le MOTEUR fera', () => {
    // Le moteur prend la PREMIÈRE arête qui part d'une sortie : une seconde est inatteignable. La dessiner
    // ferait promettre une branche que le parcours n'empruntera jamais.
    const edges = [
      { id: 'a', source: 'n1', target: 'x', sourceHandle: 'btn:0' },
      { id: 'b', source: 'n1', target: 'y', sourceHandle: 'btn:0' },
      { id: 'c', source: 'n1', target: 'z' },
      { id: 'd', source: 'n1', target: 'w' },
      { id: 'e', source: 'n2', target: 'x', sourceHandle: 'btn:0' },
    ];
    expect(uneAreteParSortie(edges).map((e) => e.id)).toEqual(['a', 'c', 'e']);
  });

  it('une arête libre et une arête de bouton COEXISTENT : ce sont deux sorties', () => {
    const edges = [
      { id: 'a', source: 'n1', target: 'x', sourceHandle: 'btn:0' },
      { id: 'b', source: 'n1', target: 'y' },
    ];
    expect(uneAreteParSortie(edges)).toHaveLength(2);
  });
});

describe('la sortie « Fichier reçu » d’un bloc Question (2026-11-02)', () => {
  it('🔴 décocher l’attente d’un fichier emporte l’arête « Fichier reçu » de CE bloc, et aucune autre', () => {
    // Sans ça, l'arête reste en base alors que sa poignée a disparu : invisible, mais enregistrée, et le moteur la
    // suivrait encore pour une pièce que le bloc ne dit plus attendre.
    const edges = [
      { id: 'f', source: 'q', target: 'x', sourceHandle: 'fichier' },
      { id: 'l', source: 'q', target: 'y' },
      { id: 'r', source: 'q', target: 'z', sourceHandle: 'row:0' },
      { id: 'autre', source: 'q2', target: 'x', sourceHandle: 'fichier' },
    ];
    expect(sansSortieFichier(edges, 'q').map((e) => e.id)).toEqual(['l', 'r', 'autre']);
  });
});

describe('la sortie « Puis, sans attendre » d’un message rapide (2026-11-10)', () => {
  it('🔴 le dernier bouton retiré emporte l’arête « Puis, sans attendre » de CE bloc, et aucune autre', () => {
    // Sa poignée n'est dessinée que sur un bloc à boutons : restée en base, l'arête serait invisible, et le moteur la
    // suivrait comme la suite d'un message sans bouton (`nextNode` prend la première arête venue).
    const edges = [
      { id: 's', source: 'm', target: 'x', sourceHandle: 'ensuite' },
      { id: 'l', source: 'm', target: 'y' },
      { id: 'b', source: 'm', target: 'z', sourceHandle: 'btn:0' },
      { id: 'autre', source: 'm2', target: 'x', sourceHandle: 'ensuite' },
    ];
    expect(sansSortieEnsuite(edges, 'm').map((e) => e.id)).toEqual(['l', 'b', 'autre']);
  });

  it('elle reste elle-même entre le canevas et le graphe : ce n’est pas la sortie libre', () => {
    expect(poigneeCanevas('ensuite')).toBe('ensuite');
    expect(poigneeGraphe('ensuite')).toBe('ensuite');
  });
});

describe('la sortie « Pas de réponse » d’un template ou d’une Question (menu « Scénario », lot 2)', () => {
  it('🔴 un délai remis à 0 emporte l’arête « Pas de réponse » de CE bloc, et aucune autre', () => {
    // Sa poignée n'est dessinée qu'avec un délai : restée en base, l'arête serait invisible, et elle repartirait le jour
    // où un délai serait reposé, vers une suite que personne ne voit plus. L'analyse de fenêtre la suivrait aussi, et
    // préviendrait d'un message que rien à l'écran ne relie.
    const edges = [
      { id: 'p', source: 't', target: 'x', sourceHandle: 'timeout' },
      { id: 'l', source: 't', target: 'y' },
      { id: 'b', source: 't', target: 'z', sourceHandle: 'btn:0' },
      { id: 'autre', source: 'q', target: 'x', sourceHandle: 'timeout' },
    ];
    expect(sansSortiePasDeReponse(edges, 't').map((e) => e.id)).toEqual(['l', 'b', 'autre']);
  });

  it('elle reste elle-même entre le canevas et le graphe : ce n’est pas la sortie libre', () => {
    expect(poigneeCanevas('timeout')).toBe('timeout');
    expect(poigneeGraphe('timeout')).toBe('timeout');
  });
});

/**
 * 🔴 LA SORTIE ÉCRITE D'UN TEMPLATE QUI N'A QUE DES BOUTONS LIEN (Julien, 2026-11-30).
 *
 * Un bouton URL ne renvoie rien à WhatsApp, mais le moteur retient quand même le parcours sur le bloc dès qu'un bouton
 * porte un libellé : la seule façon d'en repartir est que le contact ÉCRIVE, par l'arête libre. L'écran n'en montrait
 * qu'un point muet sous le bloc, donc « il fait tout sauf appuyer sur le bouton » n'était ni visible ni prévu.
 *
 * ⚠️ La condition d'AFFICHAGE est DÉRIVÉE de celle du MOTEUR, jamais recopiée : deux listes écrites à la main
 * dérivent, et une sortie nommée sur un bloc qui n'attend pas serait une branche morte.
 */
describe('la sortie « Toute autre réponse » d’un template sans réponse rapide', () => {
  const tpl = (boutons: Array<{ type: string; text: string }>) =>
    ({ kind: 'sendTemplate', templateName: 't', language: 'fr', buttons: boutons }) as const;

  it('🔴 on la nomme exactement quand le MOTEUR fait attendre le bloc, et qu’aucun bouton n’est une réponse rapide', () => {
    const cas: Array<Array<{ type: string; text: string }>> = [
      [],
      [{ type: 'URL', text: 'Réservez votre escapade' }],
      [{ type: 'URL', text: '   ' }],
      [{ type: 'FLOW', text: 'Remplir le formulaire' }],
      [{ type: 'URL', text: 'Voir' }, { type: 'FLOW', text: 'Formulaire' }],
      [{ type: 'QUICK_REPLY', text: 'Oui' }],
      [{ type: 'URL', text: 'Voir' }, { type: 'QUICK_REPLY', text: 'Oui' }],
    ];
    for (const boutons of cas) {
      const attendu = etapeOffreUnChoix(tpl(boutons)) && !boutons.some((b) => b.type === 'QUICK_REPLY');
      expect(sortieEcriteANommer(boutons), JSON.stringify(boutons)).toBe(attendu);
    }
  });

  it('un bouton lien SANS libellé ne la nomme pas : le moteur ne retient pas ce bloc', () => {
    expect(sortieEcriteANommer([{ type: 'URL', text: '' }])).toBe(false);
  });
});
