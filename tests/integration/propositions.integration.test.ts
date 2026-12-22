import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import { decryptSecret, encryptSecret } from '../../src/crypto/secretbox';
import { Propositions } from '../../src/propositions/service';
import { PgPropositionsStore, type ChampsProposition } from '../../src/propositions/store.pg';
import { reglagesInventes } from '../propositions-fausses';

/**
 * LES PAGES DE PROPOSITION (migration 0371) sur une vraie base : l'adresse unique, la version qui empêche d'écraser le travail
 * d'un collègue, et ce que la base refuse même si le code l'oubliait.
 */
const url = process.env.DATABASE_URL;

describe.skipIf(!url)('les pages de proposition', () => {
  const pool = new Pool({ connectionString: url, max: 6 });
  const store = new PgPropositionsStore(pool);
  const PAR = 'exploitant@exemple.fr';
  const MARQUE = 'itprop';
  const champs = (nom: string, sur: Partial<ChampsProposition> = {}): ChampsProposition => ({
    entreprise: 'Exemple & Fils <test>', nom: `${MARQUE}-${nom}`, siren: '732829320', site: null, reglages: reglagesInventes(), ...sur,
  });
  const vider = () => pool.query(`delete from propositions where nom like $1`, [`${MARQUE}-%`]);
  const creee = async (nom: string, sur: Partial<ChampsProposition> = {}) => {
    const p = await store.creer(champs(nom, sur), PAR);
    if (p === 'adresse_prise') throw new Error(`adresse prise : ${nom}`);
    return p;
  };

  beforeAll(vider);
  beforeEach(vider);
  afterAll(async () => { await vider(); await pool.end(); });

  it('une page se range et se relit à l’identique, en brouillon', async () => {
    const p = await creee('a');
    expect(p).toMatchObject({ ...champs('a'), statut: 'brouillon', version: 1, hypotheses: null, motDePasseChiffre: null, creePar: PAR, modifiePar: PAR });
    expect(await store.lire(p.id)).toEqual(p);
    const { reglages: _r, hypotheses: _h, motDePasseChiffre: _m, ...etat } = p;
    expect((await store.lister()).find((x) => x.id === p.id)).toEqual(etat);
  });

  it('🔴 la même adresse demandée deux fois en même temps : une seule page naît', async () => {
    const r = await Promise.all([store.creer(champs('b'), PAR), store.creer(champs('b', { entreprise: 'Autre' }), PAR)]);
    expect(r.filter((x) => x === 'adresse_prise')).toHaveLength(1);
    expect((await store.lister()).filter((x) => x.nom === `${MARQUE}-b`)).toHaveLength(1);
  });

  it('🔴 deux enregistrements de la même version : un seul passe, et l’autre n’écrase rien', async () => {
    const p = await creee('c');
    const r = await Promise.all(['Première', 'Seconde'].map((entreprise) => store.enregistrer(p.id, p.version, champs('c', { entreprise }), PAR)));
    expect(r.filter((x) => x === 'depassee')).toHaveLength(1);
    const gagnante = r.find((x) => typeof x === 'object');
    expect(await store.lire(p.id)).toEqual(gagnante);
    expect(gagnante).toMatchObject({ version: 2 });
  });

  it('prendre l’adresse d’une autre page en enregistrant : refusé, et rien ne bouge', async () => {
    await creee('d');
    const p = await creee('e');
    expect(await store.enregistrer(p.id, p.version, champs('d'), PAR)).toBe('adresse_prise');
    expect(await store.lire(p.id)).toEqual(p);
  });

  it('🔴 le mot de passe naît à la première mise en ligne, et survit à l’archive', async () => {
    const p = await creee('f');
    expect(await store.accesDe(p.nom)).toBeNull();
    expect(await store.mettreEnLigne(p.id, p.version + 1, 'chiffre-1', PAR)).toBeNull();
    const enLigne = await store.mettreEnLigne(p.id, p.version, 'chiffre-1', PAR);
    expect(enLigne).toMatchObject({ statut: 'en_ligne', version: 2, motDePasseChiffre: 'chiffre-1' });
    expect(await store.accesDe(p.nom)).toEqual({ id: p.id, motDePasseChiffre: 'chiffre-1' });
    const archivee = await store.archiver(p.id, PAR);
    expect(archivee).toMatchObject({ statut: 'archivee', version: 3 });
    expect(await store.accesDe(p.nom)).toBeNull();
    expect(await store.mettreEnLigne(p.id, 3, 'chiffre-2', PAR)).toMatchObject({ statut: 'en_ligne', motDePasseChiffre: 'chiffre-1' });
  });

  it('changer le mot de passe ne vaut que pour une page qui en a un, et ne touche pas la version', async () => {
    const p = await creee('g');
    expect(await store.changerMotDePasse(p.id, 'chiffre-1', PAR)).toBe(false);
    await store.mettreEnLigne(p.id, 1, 'chiffre-1', PAR);
    expect(await store.changerMotDePasse(p.id, 'chiffre-2', PAR)).toBe(true);
    expect(await store.lire(p.id)).toMatchObject({ motDePasseChiffre: 'chiffre-2', version: 2 });
  });

  it('🔴 la base refuse seule une page en ligne sans mot de passe, une adresse mal formée, un SIREN à trous', async () => {
    const p = await creee('h');
    const contrainte = (sql: string, valeurs: unknown[] = [p.id]) =>
      pool.query(sql, valeurs).then(() => 'acceptée', (e: { constraint?: string }) => e.constraint);
    expect(await contrainte(`update propositions set statut = 'en_ligne' where id = $1`)).toBe('propositions_en_ligne_check');
    expect(await contrainte(`update propositions set nom = 'Avec Espace' where id = $1`)).toBe('propositions_nom_check');
    expect(await contrainte(`update propositions set siren = '7328' where id = $1`)).toBe('propositions_siren_check');
    expect(await contrainte(`update propositions set reglages = '[]' where id = $1`)).toBe('propositions_reglages_check');
  });

  it('de bout en bout, par les vraies règles : créer, remplir, mettre en ligne, ouvrir, relire', async () => {
    const cle = randomBytes(32).toString('hex');
    const pages = new Propositions({ store, chiffrer: (c) => encryptSecret(c, cle), dechiffrer: (c) => decryptSecret(c, cle) });
    const { reglages, ...identite } = champs('i');
    const cree = await pages.creer(identite, null, PAR);
    if (cree.issue !== 'ok') throw new Error(cree.issue);
    const rempli = await pages.enregistrer(cree.page.id, 1, { ...identite, reglages }, PAR);
    expect(rempli.issue).toBe('ok');
    const publiee = await pages.mettreEnLigne(cree.page.id, 2, PAR);
    if (publiee.issue !== 'ok') throw new Error(publiee.issue);
    const ouverte = await pages.ouvrir(identite.nom, publiee.motDePasse);
    expect(ouverte?.page).toEqual({ nom: identite.nom, entreprise: identite.entreprise, version: 3, reglages, hypotheses: {} });
    expect(await pages.relire(identite.nom, ouverte!.acces)).toEqual(ouverte!.page);
    expect(await pages.ouvrir('a\u0000b', 'x')).toBeNull();
  });
});
