import { describe, it, expect } from 'vitest';
import { estAMoi, filtrerEspaces, garderEspace } from './ops-filtre';

/** Le filtre de la liste des espaces de `/ops` (code d'espace visible, 2026-11-19) : sur le nom ou le code, sans casse. */
describe('filtrerEspaces', () => {
  const lignes = [
    { name: 'ACME Corp', code: 'k7m2p3' },
    { name: 'Boulangerie', code: 'b4x9qa' },
    { name: 'Ancien' },
  ];

  it('vide ou blanc : toute la liste', () => {
    expect(filtrerEspaces(lignes, '')).toEqual(lignes);
    expect(filtrerEspaces(lignes, '   ')).toEqual(lignes);
  });

  it('sur le nom, sans casse', () => {
    expect(filtrerEspaces(lignes, 'acme')).toEqual([lignes[0]]);
  });

  it('sur le code tapé en majuscules (copié d’un e-mail client), espaces autour ignorés', () => {
    expect(filtrerEspaces(lignes, ' K7M2P3 ')).toEqual([lignes[0]]);
  });

  it('une ligne sans code (API d’avant le champ) reste trouvable par son nom', () => {
    expect(filtrerEspaces(lignes, 'anc')).toEqual([lignes[2]]);
  });
});

/** Les espaces de l'exploitant connecté face aux autres (onglets Clients, Activation et Connexions). */
describe('garderEspace', () => {
  const miens = { adresse: 'moi@exemple.test', ids: new Set(['a']) };

  it('tous, les miens, les autres', () => {
    expect(['a', 'b'].filter((id) => garderEspace('tous', miens, id))).toEqual(['a', 'b']);
    expect(['a', 'b'].filter((id) => garderEspace('miens', miens, id))).toEqual(['a']);
    expect(['a', 'b'].filter((id) => garderEspace('autres', miens, id))).toEqual(['b']);
  });

  it('sans la liste (API plus ancienne) : rien n’est à moi, et rien n’est caché', () => {
    expect(estAMoi(null, 'a')).toBe(false);
    expect(garderEspace('miens', null, 'a')).toBe(true);
    expect(garderEspace('autres', null, 'a')).toBe(true);
  });
});
