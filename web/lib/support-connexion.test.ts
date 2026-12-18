import { describe, expect, it } from 'vitest';
import { BORNES_CONTEXTE, COTE_MAX, contexteDeclare, dimensionsReduites, octetsDuBase64, type EtatDeclare } from './support-connexion';

const etat = (plus: Partial<EtatDeclare> = {}): EtatDeclare => ({
  reponses: [{ question: 'compte', reponse: 'oui' }, { question: 'application', reponse: 'non' }],
  choix: 'fourni', filiere: 'api', parLaLigne: false,
  erreur: null, erreurMeta: null, contactPerdu: false, fenetreBloquee: false, numeroFourni: false, codeRecu: false,
  langue: 'fr', navigateur: 'Mozilla/5.0', largeur: 1440, hauteur: 900, page: '/connecter-whatsapp',
  ...plus,
});

describe('la capture réduite avant l’envoi', () => {
  it('ramène le plus grand côté à 1 600 px, en gardant les proportions', () => {
    expect(COTE_MAX).toBe(1600);
    expect(dimensionsReduites(3200, 1800)).toEqual({ largeur: 1600, hauteur: 900 });
    expect(dimensionsReduites(1000, 4000)).toEqual({ largeur: 400, hauteur: 1600 });
  });

  it('ne grossit jamais une image déjà petite, et ne rend jamais un côté nul', () => {
    expect(dimensionsReduites(800, 600)).toEqual({ largeur: 800, hauteur: 600 });
    expect(dimensionsReduites(1600, 1600)).toEqual({ largeur: 1600, hauteur: 1600 });
    expect(dimensionsReduites(20000, 3)).toEqual({ largeur: 1600, hauteur: 1 });
    expect(dimensionsReduites(0, 0)).toEqual({ largeur: 1, hauteur: 1 });
  });

  it('compte les octets d’un base64, bourrage compris', () => {
    expect(octetsDuBase64('')).toBe(0);
    expect(octetsDuBase64('QQ==')).toBe(1);
    expect(octetsDuBase64('QUI=')).toBe(2);
    expect(octetsDuBase64('QUJD')).toBe(3);
  });
});

describe('ce que le navigateur déclare avec le message', () => {
  it('dit les réponses du tunnel dans l’ordre, le chemin ouvert, la page, l’écran, la langue', () => {
    expect(contexteDeclare(etat())).toEqual({
      reponses: 'compte=oui, application=non',
      cas: 'fourni (filière api)',
      langue: 'fr',
      navigateur: 'Mozilla/5.0',
      ecran: '1440x900',
      page: '/connecter-whatsapp',
    });
  });

  it('dit le dernier état de la connexion : l’erreur, le code de Meta, le contact perdu, la fenêtre peut-être bloquée, le numéro fourni', () => {
    const c = contexteDeclare(etat({
      erreur: 'La fenêtre a été fermée.', erreurMeta: '3441072', contactPerdu: true, fenetreBloquee: true, numeroFourni: true, codeRecu: true, parLaLigne: true,
    }));
    expect(c.etat).toBe('erreur : La fenêtre a été fermée. ; code de Meta : 3441072 ; contact perdu avec la fenêtre de Meta ; fenêtre peut-être bloquée ; numéro fourni attribué ; code de vérification affiché');
    expect(c.cas).toBe('fourni (filière api, par la ligne de crédit)');
  });

  it('sans réponse ni issue ouverte, ne déclare ni réponses ni état, et dit qu’aucun chemin n’est ouvert', () => {
    const c = contexteDeclare(etat({ reponses: [], choix: null }));
    expect(c.reponses).toBeUndefined();
    expect(c.etat).toBeUndefined();
    expect(c.cas).toBe('aucun chemin ouvert (filière api)');
  });

  it('🔴 coupe chaque champ à la borne que le serveur applique : un champ trop long ferait refuser tout le message', () => {
    const long = 'x'.repeat(5000);
    const c = contexteDeclare(etat({ erreur: long, navigateur: long, page: `/${long}`, langue: long }));
    expect(c.etat?.length).toBe(BORNES_CONTEXTE.etat);
    expect(c.navigateur?.length).toBe(BORNES_CONTEXTE.navigateur);
    expect(c.page?.length).toBe(BORNES_CONTEXTE.page);
    expect(c.langue?.length).toBe(BORNES_CONTEXTE.langue);
  });
});
