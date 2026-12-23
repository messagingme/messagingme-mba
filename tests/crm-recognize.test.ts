import { describe, it, expect } from 'vitest';
import { recognizeColumns } from '../src/crm/recognize';

describe('recognizeColumns', () => {
  it('reconnaît les attributs standard (FR + EN)', () => {
    const s = recognizeColumns(['Téléphone', 'Mobile', 'Nom']);
    expect(s.map((x) => x.target)).toEqual(['phone', 'phone', 'name']);
  });

  it('prénom -> champ perso "prenom" (n\'écrase pas le nom quand les deux colonnes existent)', () => {
    const s = recognizeColumns(['Prénom', 'Nom', 'First Name']);
    expect(s.map((x) => ({ t: x.target, k: x.suggestedKey }))).toEqual([
      { t: 'custom', k: 'prenom' },
      { t: 'name', k: undefined },
      { t: 'custom', k: 'prenom' },
    ]);
  });

  it('email -> custom avec key normalisée "email"', () => {
    const [s] = recognizeColumns(['Adresse mail']);
    expect(s?.target).toBe('custom');
    expect(s?.suggestedKey).toBe('email');
  });

  it('en-tête inconnu -> custom avec key sluggifiée', () => {
    const [s] = recognizeColumns(['Ville de résidence']);
    expect(s?.target).toBe('custom');
    expect(s?.suggestedKey).toBe('ville_de_residence');
  });

  it('"Numéro" seul -> phone, mais "Numéro de commande" -> custom', () => {
    expect(recognizeColumns(['Numéro'])[0]?.target).toBe('phone');
    const [cmd] = recognizeColumns(['Numéro de commande']);
    expect(cmd?.target).toBe('custom');
    expect(cmd?.suggestedKey).toBe('numero_de_commande');
  });

  it('🔴 d’un en-tête démesuré, seul le début se lit : un fichier piégé n’en a qu’un, de 660 000 caractères', () => {
    // Lu en entier, le « téléphone » de la fin ferait de cette colonne un numéro, et la boucle paierait sa longueur.
    const [s] = recognizeColumns([`${'a '.repeat(330_000)}telephone`]);
    expect(s?.target).toBe('custom');
    expect(s?.suggestedKey?.length).toBeLessThan(256);
    // L'en-tête, lui, reste entier : c'est la clé de la colonne dans les rangées.
    expect(s?.header.length).toBe(660_009);
  });
});
