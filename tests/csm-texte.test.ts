import { describe, expect, it } from 'vitest';
import { blocsDuCsm, GESTES_ENTOURES_MAX, lienAOuvrir, liensAOuvrir, liensDuCsm, premierRepere, segmentsDuCsm } from '../web/lib/csm-texte';
import { blocDuMessage, estUnGeste, zoneCsm } from '../web/lib/partage/cibles-console';

/**
 * LE TEXTE DU CSM DANS LE PANNEAU (lot 4, livraison 4.3) : le modèle colle ses listes au texte qui les annonce, et numérote
 * ses étapes. Relecture de la 4.3 : le découpage des fiches d'aide en faisait un seul paragraphe « Voici : - a - b ».
 */
describe('le découpage du texte du CSM', () => {
  it('une liste collée à la phrase qui l’annonce reste une liste', () => {
    expect(blocsDuCsm('Je vois trois pistes :\n- un agent IA\n- un scénario\n- une campagne')).toEqual([
      { type: 'texte', lignes: ['Je vois trois pistes :'] },
      { type: 'puces', items: ['un agent IA', 'un scénario', 'une campagne'] },
    ]);
  });

  it('les étapes numérotées font une liste numérotée, et `*` est une puce', () => {
    expect(blocsDuCsm('1. Brancher le numéro\n2) Créer l’agent\n\n* une puce')).toEqual([
      { type: 'numeros', items: ['Brancher le numéro', 'Créer l’agent'] },
      { type: 'puces', items: ['une puce'] },
    ]);
  });

  it('une ligne en retrait prolonge le point ; une ligne vide sépare ; un titre se détache', () => {
    expect(blocsDuCsm('## Le plan\n- un point\n  qui continue\n\nSuite.\nAutre ligne.')).toEqual([
      { type: 'titre', texte: 'Le plan' },
      { type: 'puces', items: ['un point qui continue'] },
      { type: 'texte', lignes: ['Suite.', 'Autre ligne.'] },
    ]);
  });

  it('une ligne collée sous une liste, sans retrait, la ferme ; les fins de ligne Windows se lisent', () => {
    expect(blocsDuCsm('- a\r\nFin.')).toEqual([
      { type: 'puces', items: ['a'] },
      { type: 'texte', lignes: ['Fin.'] },
    ]);
  });
});

describe('les phrases liées à une zone de la console', () => {
  it('un lien `repere:` devient une phrase liée, entre du texte et du gras', () => {
    expect(segmentsDuCsm('Aujourd’hui, [personne ne répond](repere:choisir_repondeur) : le mode est **équipe**.')).toEqual([
      { texte: 'Aujourd’hui, ' },
      { texte: 'personne ne répond', repere: 'choisir_repondeur' },
      { texte: ' : le mode est ' },
      { texte: 'équipe', gras: true },
      { texte: '.' },
    ]);
  });

  it('ni une adresse, ni une clé mal formée, ni un lien coupé ne deviennent une phrase liée', () => {
    expect(segmentsDuCsm('[le site](https://exemple.fr)')).toEqual([{ texte: '[le site](https://exemple.fr)' }]);
    expect(segmentsDuCsm('[x](repere:Choisir-Repondeur)')).toEqual([{ texte: '[x](repere:Choisir-Repondeur)' }]);
    expect(segmentsDuCsm('[x](repere:choisir_repondeur')).toEqual([{ texte: '[x](repere:choisir_repondeur' }]);
  });

  it('4.4 c : un lien `objet:` se garde entier, un uuid seul ; rien d’autre ne passe pour un objet', () => {
    const id = '0f8c2a4e-1b3d-4c5e-8f9a-0b1c2d3e4f5a';
    expect(segmentsDuCsm(`Voici [l’agent « Accueil »](objet:agent:${id}).`)).toEqual([
      { texte: 'Voici ' }, { texte: 'l’agent « Accueil »', repere: `objet:agent:${id}` }, { texte: '.' },
    ]);
    // Une clé (le champ d'une fiche) passe le découpage ; `zoneCsm` décide ensuite si le type l'accepte (4.4 e).
    expect(segmentsDuCsm('le champ [budget](objet:champ:budget)')).toEqual([{ texte: 'le champ ' }, { texte: 'budget', repere: 'objet:champ:budget' }]);
    // Un type en majuscules, un sélecteur glissé, un caractère hors de `[A-Za-z0-9_-]` : du texte.
    for (const lien of [`[x](objet:Agent:${id})`, `[x](objet:agent:${id}"])`, '[x](objet:champ:a b)', '[x](objet:champ:-x)']) {
      expect(segmentsDuCsm(lien), lien).toEqual([{ texte: lien }]);
    }
  });
});

describe('la première phrase liée d’un message, comme le panneau la rend', () => {
  const connu = (cle: string) => cle === 'choisir_repondeur' || cle === 'brancher_numero';
  it('saute une clé inconnue, un libellé vide, et suit l’ordre des blocs', () => {
    expect(premierRepere('[x](repere:inconnu) puis [y](repere:brancher_numero)', connu)).toBe('brancher_numero');
    expect(premierRepere('[](repere:choisir_repondeur) et rien', connu)).toBeNull();
    expect(premierRepere('## [Le titre](repere:choisir_repondeur)\n- [un point](repere:brancher_numero)', connu)).toBe('choisir_repondeur');
    expect(premierRepere('Rien de lié.', connu)).toBeNull();
  });
});

describe('4.4 f : le lien qu’un message neuf ouvre d’office (Julien : « particulièrement si tu demandes au client de faire des trucs »)', () => {
  const A = '0f8c2a4e-1b3d-4c5e-8f9a-0b1c2d3e4f5a';
  const connu = (cle: string) => cle.startsWith('objet:') || cle === 'mettre_en_ligne';
  const geste = (cle: string) => cle === 'mettre_en_ligne' || cle.startsWith('objet:appel_essayer:');

  it('le premier lien de GESTE passe avant une mention, et son rang nomme la phrase d’où part la flèche', () => {
    const texte = `Votre [scénario](objet:scenario:${A}) partira : cliquez [« Mettre en ligne »](repere:mettre_en_ligne).`;
    expect(lienAOuvrir(texte, connu, geste)).toEqual({ cle: 'mettre_en_ligne', rang: 1 });
    expect(liensDuCsm(texte, connu)).toEqual([`objet:scenario:${A}`, 'mettre_en_ligne']);
  });

  it('sans geste, le premier lien ; sans lien connu, rien', () => {
    expect(lienAOuvrir(`L’[agent](objet:agent:${A}) et l’[appel](objet:appel:${A}).`, connu, geste)).toEqual({ cle: `objet:agent:${A}`, rang: 0 });
    expect(lienAOuvrir('[x](repere:inconnu), rien d’autre.', connu, geste)).toBeNull();
    // Le rang compte les liens CONNUS, comme le rendu numérote ses boutons : une clé inconnue n'en prend pas.
    expect(lienAOuvrir(`[x](repere:inconnu) puis [« Essayer »](objet:appel_essayer:${A})`, connu, geste)).toEqual({ cle: `objet:appel_essayer:${A}`, rang: 0 });
    expect(premierRepere(`[a](objet:agent:${A}) [b](repere:mettre_en_ligne)`, connu)).toBe(`objet:agent:${A}`);
  });

  it('🔴 4.5 : les réponses d’une même question liées ensemble ouvrent leur bloc, jamais la première (relecture de la 4.5)', () => {
    const vraiConnu = (cle: string) => zoneCsm(cle) !== undefined;
    const question = 'Si vous avez fait de la publicité sur Facebook, c’est [« Oui »](objet:tunnel:compte-oui) ; sinon [« Non »](objet:tunnel:compte-non).';
    expect(lienAOuvrir(question, vraiConnu, estUnGeste, blocDuMessage)).toEqual({ cle: 'objet:tunnel:compte', rang: 0 });
    // Sans la règle des blocs, la première réponse était entourée : c'est ce que la relecture a refusé.
    expect(lienAOuvrir(question, vraiConnu, estUnGeste)).toEqual({ cle: 'objet:tunnel:compte-oui', rang: 0 });
    // Une seule réponse liée reste le geste à faire.
    expect(lienAOuvrir('C’est sans doute [« Oui »](objet:tunnel:compte-oui).', vraiConnu, estUnGeste, blocDuMessage))
      .toEqual({ cle: 'objet:tunnel:compte-oui', rang: 0 });
    // La flèche part du premier lien du bloc, après une mention qui le précède.
    const apres = 'Sur [la page](objet:tunnel:compte), choisissez [« Oui »](objet:tunnel:compte-oui) ou [« Non »](objet:tunnel:compte-non).';
    expect(lienAOuvrir(apres, vraiConnu, estUnGeste, blocDuMessage)).toEqual({ cle: 'objet:tunnel:compte', rang: 1 });
  });
});

describe('essai 371 : une flèche par geste demandé (Julien : « ce qui serait top c’est qu’il y ait 2 flèches sur le même texte »)', () => {
  const A = '0f8c2a4e-1b3d-4c5e-8f9a-0b1c2d3e4f5a';
  const B = '7d1e9b2c-3a4f-4b5c-9d6e-1f2a3b4c5d6e';
  const vraiConnu = (cle: string) => zoneCsm(cle) !== undefined;

  it('🔴 chacun des gestes d’un message, dans l’ordre du texte, avec le rang de sa phrase ; le premier reste celui de la 4.4 f', () => {
    const texte = `Faites l’essai.\n1. Regardez [les valeurs d’essai](objet:appel_valeurs:${A}) : tout y est.\n`
      + `2. [Cliquez « Essayer »](objet:appel_essayer:${A}).`;
    expect(liensAOuvrir(texte, vraiConnu, estUnGeste, blocDuMessage)).toEqual([
      { cle: `objet:appel_valeurs:${A}`, rang: 0 }, { cle: `objet:appel_essayer:${A}`, rang: 1 },
    ]);
    expect(lienAOuvrir(texte, vraiConnu, estUnGeste, blocDuMessage)).toEqual({ cle: `objet:appel_valeurs:${A}`, rang: 0 });
  });

  it('une mention ne prend pas de flèche à côté d’un geste ; sans geste, la première mention seule ; sans lien, rien', () => {
    const texte = `Votre [appel](objet:appel:${A}) est prêt : [cliquez « Essayer »](objet:appel_essayer:${A}).`;
    expect(liensAOuvrir(texte, vraiConnu, estUnGeste)).toEqual([{ cle: `objet:appel_essayer:${A}`, rang: 1 }]);
    expect(liensAOuvrir(`Par notre [connecteur d’API](objet:ecran:connecteurs) et votre [appel](objet:appel:${A}).`, vraiConnu, estUnGeste))
      .toEqual([{ cle: 'objet:ecran:connecteurs', rang: 0 }]);
    expect(liensAOuvrir('Rien de lié.', vraiConnu, estUnGeste)).toEqual([]);
  });

  it('un geste lié deux fois ne prend qu’une flèche, et un message en entoure trois au plus', () => {
    const deux = `[Essayer](objet:appel_essayer:${A}), puis encore [Essayer](objet:appel_essayer:${A}).`;
    expect(liensAOuvrir(deux, vraiConnu, estUnGeste)).toEqual([{ cle: `objet:appel_essayer:${A}`, rang: 0 }]);
    const quatre = `[a](objet:connecteur_cle:${A}) [b](objet:connecteur_cle_enregistrer:${A}) [c](objet:appel_valeurs:${B}) `
      + `[d](objet:appel_essayer:${B})`;
    expect(GESTES_ENTOURES_MAX).toBe(3);
    expect(liensAOuvrir(quatre, vraiConnu, estUnGeste).map((l) => l.rang)).toEqual([0, 1, 2]);
  });

  it('les réponses liées d’une même question gardent leur bloc, seul (4.5)', () => {
    const question = 'C’est [« Oui »](objet:tunnel:compte-oui) ou [« Non »](objet:tunnel:compte-non).';
    expect(liensAOuvrir(question, vraiConnu, estUnGeste, blocDuMessage)).toEqual([{ cle: 'objet:tunnel:compte', rang: 0 }]);
  });
});
