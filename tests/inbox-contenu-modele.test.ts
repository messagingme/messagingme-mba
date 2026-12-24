import { describe, it, expect } from 'vitest';
import { affichageDansLaLangue, contenuDuModeleEnvoye } from '../src/inbox/contenu-modele';
import { buildTemplateComponents } from '../src/meta/template-components';
import type { AffichageDuModele, TplInfo } from '../src/workflow/envois-bloc';

/**
 * CE QUE LE FIL GARDE D'UN MODÈLE ENVOYÉ (`src/inbox/contenu-modele.ts`, plan du 2026-12-24). Les composants sont ceux du
 * vrai constructeur (`buildTemplateComponents`) : ce qui est rendu ici est ce que Meta a reçu.
 */
const JETON = 'jeton-du-contact';
const MODELE: AffichageDuModele = {
  body: 'Bonjour {{1}}, voici votre livre blanc.', headerText: 'Votre document', footer: 'STOP pour ne plus recevoir',
  buttons: [
    { type: 'QUICK_REPLY', text: 'Une question' },
    { type: 'URL', text: 'Voir le site', url: 'https://api.exemple.fr/r/abc/{{1}}' },
    { type: 'FLOW', text: 'Prendre rendez-vous', flowId: '123' },
  ],
};

describe('contenuDuModeleEnvoye', () => {
  it('🔴 le texte avec ses valeurs, l’en-tête, le pied, les libellés, le nom du PDF', () => {
    const components = buildTemplateComponents({
      bodyParams: ['Léa'], headerFormat: 'DOCUMENT', headerMediaId: 'media-9', headerFilename: 'Livre blanc.pdf', suffixesBoutons: { 1: JETON },
    });
    expect(contenuDuModeleEnvoye(MODELE, components)).toEqual({
      titre: 'Votre document', fichier: { genre: 'document', nom: 'Livre blanc.pdf' },
      texte: 'Bonjour Léa, voici votre livre blanc.', pied: 'STOP pour ne plus recevoir',
      boutons: ['Une question', 'Voir le site', 'Prendre rendez-vous'],
    });
  });

  it('🔴 ni lien, ni jeton du contact, ni identifiant ou adresse de fichier : un clic de conseiller compterait pour lui', () => {
    for (const media of [{ headerMediaId: 'media-9' }, { headerMediaUrl: 'https://cdn.exemple.fr/visuel.jpg' }]) {
      const garde = JSON.stringify(contenuDuModeleEnvoye(MODELE, buildTemplateComponents({
        bodyParams: ['Léa'], headerFormat: 'IMAGE', ...media, suffixesBoutons: { 1: JETON },
      })));
      expect(garde).toContain('"fichier":{"genre":"image"}');
      for (const interdit of [JETON, 'https://', 'media-9']) expect(garde).not.toContain(interdit);
    }
  });

  it('un bouton tracé sans suffixe, ou un bouton d’appel (lu comme une réponse rapide) : le texte est gardé quand même', () => {
    expect(contenuDuModeleEnvoye({ ...MODELE, boutonsNonRelus: true }, buildTemplateComponents({ bodyParams: ['Léa'] })))
      .toMatchObject({ texte: 'Bonjour Léa, voici votre livre blanc.', boutons: ['Une question', 'Voir le site', 'Prendre rendez-vous'] });
  });

  it('un carousel : l’introduction et chaque carte, avec ses boutons', () => {
    const contenu = contenuDuModeleEnvoye({
      body: 'Nos deux offres', buttons: [],
      carousel: { cards: [
        { body: 'La première', mediaUrl: 'https://cdn.exemple.fr/1.jpg', mediaFormat: 'IMAGE', buttons: [{ type: 'QUICK_REPLY', text: 'Je la veux' }] },
        { mediaUrl: 'https://cdn.exemple.fr/2.jpg', mediaFormat: 'IMAGE' },
      ] },
    }, []);
    expect(contenu).toEqual({ texte: 'Nos deux offres', cartes: [{ texte: 'La première', boutons: ['Je la veux'] }, { texte: '', boutons: [] }] });
  });

  it('un corps sans rien d’autre : le texte seul, sans clé vide', () => {
    expect(contenuDuModeleEnvoye({ body: 'Bonjour' }, [])).toEqual({ texte: 'Bonjour' });
  });

  it('🔴 un caractère que la base refuserait ferait perdre la ligne du fil : il est retiré', () => {
    const contenu = contenuDuModeleEnvoye({ body: 'Bonjour {{1}}' }, buildTemplateComponents({ bodyParams: ['Léa\ud83d\0 😀'] }));
    expect(contenu).toEqual({ texte: 'Bonjour Léa 😀' });
  });

  it('🔴 rien à rendre : `null`, jamais une levée (le message est déjà parti)', () => {
    expect(contenuDuModeleEnvoye(null, [])).toBeNull();
    expect(contenuDuModeleEnvoye(MODELE, [])).toBeNull(); // la valeur de {{1}} manque
    expect(contenuDuModeleEnvoye({ body: 'Bonjour' }, [null])).toBeNull();
    expect(contenuDuModeleEnvoye({ body: undefined as unknown as string }, [])).toBeNull();
  });
});

describe('affichageDansLaLangue', () => {
  const lu: TplInfo = { count: 0, statut: 'APPROVED', langue: 'fr', category: 'utility', nonEnvoyable: null, affichage: MODELE };

  it('🔴 la lecture retombée sur une autre langue ne donne pas son texte : le contact en a lu un autre', () => {
    expect(affichageDansLaLangue(lu, 'fr')).toBe(MODELE);
    expect(affichageDansLaLangue(lu, 'en')).toBeNull();
    expect(affichageDansLaLangue(null, 'fr')).toBeNull();
    expect(affichageDansLaLangue({ ...lu, affichage: undefined }, 'fr')).toBeNull();
  });
});
