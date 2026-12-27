import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { creerAlerteRemplacements, SEUIL_REMPLACEMENTS_ENTRANTS } from '../src/crm/alerte-remplacements';
import { CompteurDebitMemoire } from '../src/db/debit.memoire';

/**
 * L'ALERTE DES CONTACTS REMPLACÉS PAR DES ENTRANTS (2026-12-27).
 *
 * « Le plus ancien laisse sa place » reste tel quel : ce fichier ne garde que l'alerte. Elle doit partir une fois, au
 * franchissement du seuil, pour les remplacements que des inconnus provoquent en écrivant (WhatsApp ou Live Chat), et
 * jamais pour un geste de l'espace lui-même.
 */
const ESPACE = 'aaaaaaaa-0000-4000-8000-000000000001';
const AUTRE = 'bbbbbbbb-0000-4000-8000-000000000002';
const JOUR_MS = 24 * 60 * 60 * 1000;

function banc(o: { nom?: string | null; seuil?: number; nomEnPanne?: boolean } = {}) {
  let maintenant = 1_000_000;
  const alertes: string[] = [];
  const alerte = creerAlerteRemplacements({
    compteur: new CompteurDebitMemoire(() => maintenant),
    alerter: (texte) => { alertes.push(texte); },
    nomDeLEspace: async () => { if (o.nomEnPanne) throw new Error('base muette'); return o.nom === undefined ? 'Boulangerie' : o.nom; },
    ...(o.seuil === undefined ? {} : { seuil: o.seuil }),
  });
  const purger = (n: number, chemin: 'entrant' | 'import' | 'console' | 'api' = 'entrant', tenantId = ESPACE) =>
    alerte({ tenantId, contactIds: Array.from({ length: n }, (_, i) => `c${i}`), chemin });
  return { alertes, purger, avancer: (ms: number) => { maintenant += ms; } };
}

describe('l’alerte des contacts remplacés par des entrants', () => {
  it('sous le seuil, rien ne part', async () => {
    const b = banc();
    for (let i = 0; i < SEUIL_REMPLACEMENTS_ENTRANTS - 1; i++) await b.purger(1);
    expect(b.alertes).toEqual([]);
  });

  it('🔴 au franchissement du seuil, UNE alerte, qui nomme l’espace, son identifiant et le compte', async () => {
    const b = banc();
    for (let i = 0; i < SEUIL_REMPLACEMENTS_ENTRANTS; i++) await b.purger(1);
    expect(b.alertes).toHaveLength(1);
    expect(b.alertes[0]).toContain('« Boulangerie »');
    expect(b.alertes[0]).toContain(ESPACE);
    expect(b.alertes[0]).toContain(`a perdu ${SEUIL_REMPLACEMENTS_ENTRANTS} de ses plus anciens contacts`);
    // Ce qu'il y a à faire, écrit dans l'alerte : elle arrive à quelqu'un qui n'a pas le code sous les yeux.
    expect(b.alertes[0]).toContain('le plus ancien laisse sa place');
    expect(b.alertes[0]).toContain('CHAT_SITE_ESPACES');
  });

  it('🔴 une seule par jour : les remplacements suivants n’en renvoient pas', async () => {
    const b = banc({ seuil: 5 });
    for (let i = 0; i < 40; i++) await b.purger(1);
    expect(b.alertes).toHaveLength(1);
  });

  it('un lot qui enjambe le seuil prévient, avec le compte réel', async () => {
    const b = banc({ seuil: 50 });
    await b.purger(48);
    expect(b.alertes).toEqual([]);
    await b.purger(4);
    expect(b.alertes).toHaveLength(1);
    expect(b.alertes[0]).toContain('a perdu 52 de ses');
    await b.purger(1);
    expect(b.alertes).toHaveLength(1);
  });

  it('🔴 un geste de l’espace (import, console, API) ne compte pas et ne prévient pas', async () => {
    const b = banc({ seuil: 5 });
    await b.purger(500, 'import');
    await b.purger(500, 'console');
    await b.purger(500, 'api');
    expect(b.alertes).toEqual([]);
    // Et ils n'ont rien avancé : il faut encore tout le seuil d'entrants.
    await b.purger(4);
    expect(b.alertes).toEqual([]);
    await b.purger(1);
    expect(b.alertes).toHaveLength(1);
  });

  it('le compte est par espace : un espace calme n’hérite pas de celui d’un autre', async () => {
    const b = banc({ seuil: 5 });
    await b.purger(4, 'entrant', ESPACE);
    await b.purger(4, 'entrant', AUTRE);
    expect(b.alertes).toEqual([]);
    await b.purger(1, 'entrant', AUTRE);
    expect(b.alertes).toHaveLength(1);
    expect(b.alertes[0]).toContain(AUTRE);
  });

  it('le lendemain, le compte repart de zéro et l’alerte peut repartir', async () => {
    const b = banc({ seuil: 5 });
    await b.purger(5);
    expect(b.alertes).toHaveLength(1);
    b.avancer(JOUR_MS);
    await b.purger(4);
    expect(b.alertes).toHaveLength(1);
    await b.purger(1);
    expect(b.alertes).toHaveLength(2);
  });

  it('⚠️ un nom illisible ou absent n’empêche pas l’alerte : l’identifiant suffit', async () => {
    const enPanne = banc({ seuil: 1, nomEnPanne: true });
    await enPanne.purger(1);
    expect(enPanne.alertes).toHaveLength(1);
    expect(enPanne.alertes[0]).toContain(`l’espace (${ESPACE})`);
    const sansNom = banc({ seuil: 1, nom: null });
    await sansNom.purger(1);
    expect(sansNom.alertes[0]).toContain(`l’espace (${ESPACE})`);
  });

  it('un remplacement vide ne compte rien', async () => {
    const b = banc({ seuil: 1 });
    await b.purger(0);
    expect(b.alertes).toEqual([]);
  });
});

describe('le câblage de l’alerte', () => {
  const socle = readFileSync(resolve(__dirname, '../src/socle.ts'), 'utf8');

  it('🔴 la suite d’un remplacement l’appelle, isolée : une alerte en panne n’emporte ni la trace ni le retrait chez Meta', () => {
    expect(socle).toContain("await tenter('remplacement : alerte ignorée', () => alerteRemplacements(r));");
  });

  it('🔴 elle compte dans le compteur PARTAGÉ : en mémoire, chaque copie et chaque worker aurait son propre seuil', () => {
    const debut = socle.indexOf('const alerteRemplacements = creerAlerteRemplacements({');
    expect(debut).toBeGreaterThan(-1);
    expect(socle.slice(debut, debut + 300)).toContain('compteur: compteurDebit,');
  });
});
