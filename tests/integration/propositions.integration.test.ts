import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import { decryptSecret, encryptSecret } from '../../src/crypto/secretbox';
import { FichiersDesPages } from '../../src/propositions/fichiers';
import { DevisDesPages } from '../../src/propositions/generation';
import { Propositions } from '../../src/propositions/service';
import { PgPropositionsStore, type ChampsProposition, type DevisRange } from '../../src/propositions/store.pg';
import { reglagesInventes } from '../propositions-fausses';
import { verrousEnMemoire } from '../verrous';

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
  const vider = async () => {
    await pool.query(`delete from propositions where nom like $1`, [`${MARQUE}-%`]);
    await pool.query(`delete from proposition_documents where cle_objet like $1`, [`${MARQUE}/%`]);
  };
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
    expect(p).toMatchObject({ devis: null, devisAJour: true, anciensDevis: [], logo: null });
    const { reglages: _r, hypotheses: _h, motDePasseChiffre: _m, anciensDevis: _a, logo: _l, ...etat } = p;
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

  it('le devis se range sans monter la version, et n’est à jour que si la page est encore celle qu’on avait lue', async () => {
    const p = await creee('j');
    const devis: DevisRange = { id: '20000000000001', numero: 'D-1', statut: 'en_attente', montantMicroEur: 9_462_760_000, ecritLe: '2027-01-15T09:00:00.000Z' };
    const ancien: DevisRange = { ...devis, numero: 'D-0', statut: 'expire' };
    await store.rangerDevis(p.id, { version: 1, devis, anciensDevis: [ancien], hypotheses: { utilisateurs: 10 } });
    const range = await store.lire(p.id);
    expect(range).toEqual({ ...p, devis, anciensDevis: [ancien], hypotheses: { utilisateurs: 10 } });
    expect((await store.lister()).find((x) => x.id === p.id)).toMatchObject({ devis, devisAJour: true });

    await store.devisEnEcriture(p.id);
    expect(await store.lire(p.id)).toMatchObject({ devis, devisAJour: false, version: 1 });
    // Les hypothèses d'avant restent quand le devis ne fait que suivre un prix.
    await store.rangerDevis(p.id, { version: 1, devis, anciensDevis: [], hypotheses: null });
    expect(await store.lire(p.id)).toMatchObject({ devisAJour: true, hypotheses: { utilisateurs: 10 }, anciensDevis: [] });

    // Un collègue enregistre : le devis ne suit plus, et l'écriture partie avant lui n'y change rien.
    expect(await store.enregistrer(p.id, 1, champs('j', { entreprise: 'Autre' }), PAR)).toMatchObject({ version: 2, devisAJour: false, devis });
    await store.rangerDevis(p.id, { version: 1, devis, anciensDevis: [], hypotheses: null });
    expect(await store.lire(p.id)).toMatchObject({ devisAJour: false });
    // Un devis mort que rien ne remplace : la page n'en a plus, donc rien n'est en retard.
    await store.rangerDevis(p.id, { version: 1, devis: null, anciensDevis: [ancien], hypotheses: null });
    expect(await store.lire(p.id)).toMatchObject({ devis: null, devisAJour: true, anciensDevis: [ancien] });
  });

  it('enregistrer une page sans devis ne la dit pas en retard', async () => {
    const p = await creee('k');
    expect(await store.enregistrer(p.id, 1, champs('k', { entreprise: 'Autre' }), PAR)).toMatchObject({ devis: null, devisAJour: true });
  });

  it('le logo se remplace sans monter la version, et chaque remplacement rend la clé qu’il a vraiment remplacée', async () => {
    const p = await creee('l');
    const logo = (n: number) => ({ cle: `${MARQUE}/logo-${n}`, type: 'image/png' });
    expect(await store.rangerLogo(p.id, logo(1))).toEqual({ page: { ...p, logo: logo(1) }, ancienne: null });
    const deux = await Promise.all([2, 3].map((n) => store.rangerLogo(p.id, logo(n))));
    const restant = (await store.lire(p.id))!.logo!.cle;
    // Le premier fichier, et celui des deux que l'autre a remplacé : jamais celui que la page montre.
    expect(deux.map((r) => r!.ancienne).sort()).toEqual([logo(1).cle, logo(2).cle, logo(3).cle].filter((c) => c !== restant));
    expect(await store.rangerLogo(p.id, null)).toMatchObject({ page: { logo: null, version: 1 }, ancienne: restant });
    expect(await store.rangerLogo('00000000-0000-4000-8000-000000000000', logo(4))).toBeNull();
  });

  it('les documents RSSI gardent leur place quand on les renomme ou les remplace', async () => {
    const ajouter = (n: number) => store.ajouterDocument({ titre: `Document ${n}`, groupe: 'Politiques', octets: 10 * n, cle: `${MARQUE}/doc-${n}` }, PAR);
    const [a, b] = [await ajouter(1), await ajouter(2)];
    expect(a).toMatchObject({ titre: 'Document 1', groupe: 'Politiques', octets: 10, cle: `${MARQUE}/doc-1`, ajoutePar: PAR });
    const nous = async () => (await store.documents()).filter((d) => d.cle.startsWith(`${MARQUE}/`));
    expect(await nous()).toEqual([a, b]);
    expect(await store.modifierDocument(a.id, { titre: 'Politique' }, 'autre@exemple.fr')).toEqual({ document: { ...a, titre: 'Politique' }, ancienne: null });
    expect(await store.modifierDocument(a.id, { groupe: '' }, PAR)).toMatchObject({ document: { titre: 'Politique', groupe: '' } });
    const remplace = await store.modifierDocument(a.id, { cle: `${MARQUE}/doc-3`, octets: 30 }, 'autre@exemple.fr');
    expect(remplace).toMatchObject({ document: { titre: 'Politique', octets: 30, ajoutePar: 'autre@exemple.fr' }, ancienne: `${MARQUE}/doc-1` });
    expect((await nous()).map((d) => d.titre)).toEqual(['Politique', 'Document 2']);
    expect(await store.retirerDocument(a.id)).toBe(`${MARQUE}/doc-3`);
    expect([await store.retirerDocument(a.id), await store.modifierDocument(a.id, { titre: 'x' }, PAR)]).toEqual([null, null]);
    expect(await nous()).toEqual([b]);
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
    const pages = new Propositions({
      store, chiffrer: (c) => encryptSecret(c, cle), dechiffrer: (c) => decryptSecret(c, cle),
      devis: new DevisDesPages({ store, verrous: verrousEnMemoire(), comptabilite: null }),
      fichiers: new FichiersDesPages({ store, objets: null }),
    });
    const { reglages, ...identite } = champs('i');
    // Les documents sont communs à toutes les pages : la base de la CI n'en a aucun à nous.
    reglages.documentsRssi = false;
    const cree = await pages.creer(identite, null, PAR);
    if (cree.issue !== 'ok') throw new Error(cree.issue);
    const rempli = await pages.enregistrer(cree.page.id, 1, { ...identite, reglages }, PAR);
    expect(rempli.issue).toBe('ok');
    const publiee = await pages.mettreEnLigne(cree.page.id, 2, PAR);
    if (publiee.issue !== 'ok') throw new Error(publiee.issue);
    const ouverte = await pages.ouvrir(identite.nom, publiee.motDePasse);
    expect(ouverte?.page).toEqual({ nom: identite.nom, entreprise: identite.entreprise, version: 3, reglages, hypotheses: {}, devis: null, logo: null, documents: [] });
    expect(await pages.relire(identite.nom, ouverte!.acces)).toEqual(ouverte!.page);
    expect(await pages.ouvrir('a\u0000b', 'x')).toBeNull();
  });
});
