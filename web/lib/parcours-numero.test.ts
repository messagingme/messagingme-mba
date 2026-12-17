import { describe, expect, it } from 'vitest';
import {
  QUESTIONS_NUMERO_INITIALES, rejouer, repondreAuxQuestionsNumero, reponsesDeLEtat, reponsesDesQuestionsNumero,
  type EtatQuestionsNumero, type ReponseQuestionNumero,
} from './parcours-numero';

const repondre = (etat: EtatQuestionsNumero, ...actions: ReponseQuestionNumero[]): EtatQuestionsNumero =>
  actions.reduce(repondreAuxQuestionsNumero, etat);

describe('l’arbre des questions du numéro', () => {
  it('oui au compte Meta Business pose aussi la question de l’application (Julien, 2026-12-17)', () => {
    const e = repondre(QUESTIONS_NUMERO_INITIALES, { question: 'compte', reponse: 'oui' });
    expect(e.etape).toBe('application');
    expect(reponsesDesQuestionsNumero(e)).toMatchObject({ compte: 'oui', application: null });
  });

  it('changer la réponse au compte garde la suite : elle ne fait que préparer (2026-12-17)', () => {
    const e = repondre(QUESTIONS_NUMERO_INITIALES,
      { question: 'compte', reponse: 'non' }, { question: 'application', reponse: 'oui' }, { question: 'meme_numero', reponse: 'oui' });
    expect(repondreAuxQuestionsNumero(e, { question: 'compte', reponse: 'oui' })).toEqual({ ...e, compte: 'oui' });
  });

  it('avec un compte Meta Business, on peut garder son application (coexistence)', () => {
    const e = repondre(QUESTIONS_NUMERO_INITIALES,
      { question: 'compte', reponse: 'oui' }, { question: 'application', reponse: 'oui' }, { question: 'meme_numero', reponse: 'oui' });
    expect(e.etape).toBe('coexistence');
  });

  it('oui à l’application mène à « Voulez-vous utiliser ce numéro-là ? » (plus de question sur le numéro dedans)', () => {
    const e = repondre(QUESTIONS_NUMERO_INITIALES,
      { question: 'compte', reponse: 'non' }, { question: 'application', reponse: 'oui' });
    expect(e.etape).toBe('meme_numero');
    expect(reponsesDesQuestionsNumero(e)).toMatchObject({ application: 'oui', memeNumero: null, variante: null });
  });

  it('non à ce numéro-là mène au déploiement en second compte', () => {
    const e = repondre(QUESTIONS_NUMERO_INITIALES,
      { question: 'compte', reponse: 'nsp' }, { question: 'application', reponse: 'oui' },
      { question: 'meme_numero', reponse: 'non' });
    expect(e.etape).toBe('deploiement');
    expect(reponsesDesQuestionsNumero(e)).toMatchObject({ variante: 'second', memeNumero: 'non', deploiement: null });
  });

  it('construit chacune des deux origines du choix de déploiement', () => {
    const sans = repondre(QUESTIONS_NUMERO_INITIALES,
      { question: 'compte', reponse: 'non' }, { question: 'application', reponse: 'non' });
    expect(reponsesDesQuestionsNumero(sans)).toMatchObject({ variante: 'sans', deploiement: null });

    const second = repondre(QUESTIONS_NUMERO_INITIALES,
      { question: 'compte', reponse: 'non' }, { question: 'application', reponse: 'oui' },
      { question: 'meme_numero', reponse: 'non' });
    expect(reponsesDesQuestionsNumero(second)).toMatchObject({ variante: 'second', memeNumero: 'non' });
  });

  it('changer une réponse parente retire toute l’ancienne branche', () => {
    const remplie = repondre(QUESTIONS_NUMERO_INITIALES,
      { question: 'compte', reponse: 'non' }, { question: 'application', reponse: 'oui' },
      { question: 'meme_numero', reponse: 'non' },
      { question: 'deploiement', reponse: 'application' }, { question: 'fournir', reponse: 'oui' });
    expect(reponsesDesQuestionsNumero(remplie)).toMatchObject({
      application: 'oui', memeNumero: 'non', deploiement: 'application', fournir: 'oui',
    });

    const changee = repondreAuxQuestionsNumero(remplie, { question: 'application', reponse: 'non' });
    expect(reponsesDesQuestionsNumero(changee)).toEqual({
      compte: 'non', application: 'non', memeNumero: null, variante: 'sans',
      deploiement: null, fournir: null, numero: null, sert: null,
    });
  });

  it('changer de déploiement retire la réponse propre à l’ancienne voie', () => {
    const application = repondre(QUESTIONS_NUMERO_INITIALES,
      { question: 'compte', reponse: 'non' }, { question: 'application', reponse: 'non' },
      { question: 'deploiement', reponse: 'application' }, { question: 'fournir', reponse: 'non' });
    const api = repondre(application,
      { question: 'deploiement', reponse: 'api' }, { question: 'numero', reponse: 'oui' });
    expect(reponsesDesQuestionsNumero(api)).toMatchObject({ deploiement: 'api', fournir: null, numero: 'oui' });

    const retour = repondreAuxQuestionsNumero(api, { question: 'deploiement', reponse: 'application' });
    expect(reponsesDesQuestionsNumero(retour)).toMatchObject({ deploiement: 'application', fournir: null, numero: null });
  });

  it('« où sert votre numéro ? » ne vient qu’après « Non merci » sur l’API, et une autre réponse au numéro l’efface (2026-12-17)', () => {
    const api = repondre(QUESTIONS_NUMERO_INITIALES,
      { question: 'compte', reponse: 'non' }, { question: 'application', reponse: 'non' }, { question: 'deploiement', reponse: 'api' });
    expect(repondreAuxQuestionsNumero(api, { question: 'sert', reponse: 'libre' })).toBe(api);
    const fourni = repondreAuxQuestionsNumero(api, { question: 'numero', reponse: 'oui' });
    expect(repondreAuxQuestionsNumero(fourni, { question: 'sert', reponse: 'libre' })).toBe(fourni);
    const sien = repondre(api, { question: 'numero', reponse: 'non' }, { question: 'sert', reponse: 'whatsapp' });
    expect(reponsesDesQuestionsNumero(sien)).toMatchObject({ numero: 'non', sert: 'whatsapp' });
    expect(reponsesDesQuestionsNumero(repondreAuxQuestionsNumero(sien, { question: 'numero', reponse: 'oui' }))).toMatchObject({ numero: 'oui', sert: null });
    expect(reponsesDesQuestionsNumero(repondreAuxQuestionsNumero(sien, { question: 'numero', reponse: 'non' }))).toMatchObject({ numero: 'non', sert: null });
  });

  it('ignore une réponse qui ne peut pas appartenir à la branche courante', () => {
    expect(repondreAuxQuestionsNumero(QUESTIONS_NUMERO_INITIALES, { question: 'fournir', reponse: 'oui' }))
      .toBe(QUESTIONS_NUMERO_INITIALES);
  });
});

/** Tous les états que l'arbre peut atteindre, en le parcourant réponse par réponse depuis le début. */
function etatsAtteignables(): EtatQuestionsNumero[] {
  const toutes: ReponseQuestionNumero[] = [
    ...(['oui', 'non', 'nsp'] as const).map((r) => ({ question: 'compte' as const, reponse: r })),
    ...(['oui', 'non'] as const).map((r) => ({ question: 'application' as const, reponse: r })),
    ...(['oui', 'non'] as const).map((r) => ({ question: 'meme_numero' as const, reponse: r })),
    ...(['application', 'api'] as const).map((r) => ({ question: 'deploiement' as const, reponse: r })),
    ...(['oui', 'non'] as const).map((r) => ({ question: 'fournir' as const, reponse: r })),
    ...(['oui', 'non'] as const).map((r) => ({ question: 'numero' as const, reponse: r })),
    ...(['libre', 'business', 'whatsapp'] as const).map((r) => ({ question: 'sert' as const, reponse: r })),
  ];
  const vus = new Map<string, EtatQuestionsNumero>();
  const file: EtatQuestionsNumero[] = [QUESTIONS_NUMERO_INITIALES];
  while (file.length > 0) {
    const e = file.shift()!;
    const cle = JSON.stringify(e);
    if (vus.has(cle)) continue;
    vus.set(cle, e);
    for (const a of toutes) {
      const suite = repondreAuxQuestionsNumero(e, a);
      if (suite !== e) file.push(suite);
    }
  }
  return [...vus.values()];
}

describe('le tunnel rejoué depuis la mémoire de l’onglet (2026-12-17)', () => {
  it('rejouer(reponsesDeLEtat(e)) redonne e, pour chaque état que l’arbre peut atteindre', () => {
    const etats = etatsAtteignables();
    expect(etats.length).toBeGreaterThan(15);
    for (const e of etats) expect(rejouer(reponsesDeLEtat(e)), JSON.stringify(e)).toEqual(e);
  });

  it('rejouer ignore ce qu’il ne connaît pas (un onglet d’avant le déploiement) et garde ce qui suit, s’il est valide', () => {
    const e = rejouer([
      { question: 'compte', reponse: 'non' }, { question: 'numero_application', reponse: 'oui' }, 'n’importe quoi', null,
      { question: 'compte', reponse: 'peut-être' }, { question: 'application', reponse: 'oui' },
    ]);
    expect(e).toEqual(repondre(QUESTIONS_NUMERO_INITIALES, { question: 'compte', reponse: 'non' }, { question: 'application', reponse: 'oui' }));
    expect(rejouer([])).toBe(QUESTIONS_NUMERO_INITIALES);
  });
});
