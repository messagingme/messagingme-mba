import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { AdressesDesEspaces } from '../../src/agences/adresses';
import { PgMarquesStore, FICHIER_LOGO } from '../../src/agences/marque.pg';
import { PgOffresStore } from '../../src/offres/offre.pg';
import { PgAgencesStore } from '../../src/agences/store.pg';
import { PgUserStore } from '../../src/user/store.pg';

const url = process.env.DATABASE_URL ?? '';

/**
 * 0377 : LA MARQUE D'UNE AGENCE, sur une vraie base : ce qui est proposé n'est jamais servi, ce qui est validé le reste.
 *
 * ⚠️ Ne PAS le lancer contre une vraie base : la CI monte un Postgres jetable pour ça (job `integration`).
 */
describe.skipIf(!url)('0377 : la marque d’une agence', () => {
  let pool: Pool;
  let agences: PgAgencesStore;
  let horloge = 0;
  let marques: PgMarquesStore;
  const suffixe = randomBytes(4).toString('hex');
  const espaces: string[] = [];
  const PNG = { bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47]), mime: 'image/png' as const };
  const JPG = { bytes: Buffer.from([0xff, 0xd8, 0xff]), mime: 'image/jpeg' as const };
  const marque = (nom: string, sousDomaine: string) => ({ nom, couleur: '#0066aa', emailSupport: 'aide@agence.invalid', sousDomaine: `${sousDomaine}-${suffixe}`, accueil: null, invitation: null, menuFonce: false, lienAide: null });

  async function agence(): Promise<{ tenantId: string; id: string }> {
    const { tenantId } = await new PgUserStore(pool).createTenantWithAdmin('itest-0377', { email: `chef.${espaces.length}.${suffixe}@marque.invalid`, name: null, passwordHash: 'scrypt$aa$bb' });
    espaces.push(tenantId);
    const r = await agences.regler(tenantId, { nom: 'Agence', plafondFree: 20, suspendue: false });
    if (typeof r === 'string') throw new Error(r);
    return { tenantId, id: r.apres.id };
  }
  /** Le code d'une image servie, lu dans son adresse. */
  const codeDe = (adresse: string | null) => FICHIER_LOGO.exec(adresse!.slice('/marque/logo/'.length))![1]!;
  const de = async (id: string) => (await marques.deAgences([id])).get(id)!;
  const servie = async (sousDomaine: string) => { horloge += 60_000; return marques.duSousDomaine(`${sousDomaine}-${suffixe}`); };

  beforeAll(() => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    agences = new PgAgencesStore(pool);
    marques = new PgMarquesStore(pool, () => horloge);
  });
  afterAll(async () => {
    await pool.query('delete from tenants where id = any($1::uuid[])', [espaces]);
    await pool.end();
  });

  it('🔴 proposée, elle n’est servie nulle part ; validée, elle l’est, et la modifier garde l’ancienne en ligne', async () => {
    const a = await agence();
    await marques.proposer(a.id, marque('Paul', 'paul'), PNG);
    expect(await servie('paul')).toBeNull();
    const relue = (await de(a.id)).proposee!;
    expect(relue).toMatchObject({ nom: 'Paul', logo: `data:image/png;base64,${PNG.bytes.toString('base64')}`, par: null });
    expect(await marques.valider(a.tenantId, relue.version, 'ops@itest.invalid')).toBe('ok');
    const enLigne = (await servie('paul'))!;
    expect(enLigne).toMatchObject({ agenceId: a.id, nom: 'Paul' });
    const code = codeDe(enLigne.logo);
    expect(await marques.logo(code)).toEqual(PNG);

    await marques.proposer(a.id, marque('Paul neuf', 'paul'), JPG);
    expect((await servie('paul'))!.nom).toBe('Paul');
    expect(await marques.logo(code)).toEqual(PNG);
    expect((await de(a.id)).validee).toMatchObject({ version: relue.version, par: 'ops@itest.invalid' });
  });

  it('🔴 une version que l’agence a changée depuis la relecture ne se valide pas', async () => {
    const a = await agence();
    const version = await marques.proposer(a.id, marque('Avant', 'change'), null);
    expect((await de(a.id)).proposee!.version).toBe(version);
    await marques.proposer(a.id, marque('Après', 'change'), PNG);
    expect(await marques.valider(a.tenantId, version, 'ops')).toBe('changee');
    expect((await de(a.id)).validee).toBeNull();
  });

  it('un logo absent garde le logo proposé ; `null` le retire', async () => {
    const a = await agence();
    await marques.proposer(a.id, marque('Logo', 'logo'), PNG);
    await marques.proposer(a.id, marque('Logo', 'logo'), undefined);
    expect((await de(a.id)).proposee!.logo).not.toBeNull();
    await marques.proposer(a.id, marque('Logo', 'logo'), null);
    expect((await de(a.id)).proposee!.logo).toBeNull();
    await marques.valider(a.tenantId, (await de(a.id)).proposee!.version, 'ops');
    expect((await servie('logo'))!.logo).toBeNull();
  });

  it('🔴 l’icône se sert comme le logo, chacune sous son adresse ; absente de la saisie, elle reste', async () => {
    const a = await agence();
    await marques.proposer(a.id, marque('Icône', 'icone'), PNG, JPG);
    await marques.proposer(a.id, marque('Icône', 'icone'), undefined, undefined);
    await marques.valider(a.tenantId, (await de(a.id)).proposee!.version, 'ops');
    const m = (await servie('icone'))!;
    expect(await marques.logo(codeDe(m.icone))).toEqual(JPG);
    expect(await marques.logo(codeDe(m.logo))).toEqual(PNG);
    await marques.proposer(a.id, marque('Icône', 'icone'), undefined, null);
    expect((await de(a.id)).proposee).toMatchObject({ icone: null, logo: expect.stringMatching(/^data:image\/png/) });
  });

  it('🔴 deux agences proposent la même adresse : la première validée la garde, et la seconde garde ce qu’elle avait en ligne', async () => {
    const [a, b] = [await agence(), await agence()];
    await marques.proposer(a.id, marque('Une', 'dispute'), null);
    await marques.valider(a.tenantId, (await de(a.id)).proposee!.version, 'ops');
    await marques.proposer(b.id, marque('Deux', 'deux'), null);
    await marques.valider(b.tenantId, (await de(b.id)).proposee!.version, 'ops');
    await marques.proposer(b.id, marque('Deux', 'dispute'), null);
    expect(await marques.valider(b.tenantId, (await de(b.id)).proposee!.version, 'ops')).toBe('prise');
    expect((await servie('dispute'))!.nom).toBe('Une');
    expect((await servie('deux'))!.nom).toBe('Deux');
  });

  it('🔴 une agence suspendue n’a plus de marque servie, la reprise la rend ; retirée, elle redevient neutre et la proposition reste', async () => {
    const a = await agence();
    await marques.proposer(a.id, marque('Suspendue', 'arret'), PNG);
    await marques.valider(a.tenantId, (await de(a.id)).proposee!.version, 'ops');
    const regler = (suspendue: boolean) => agences.regler(a.tenantId, { nom: 'Agence', plafondFree: 20, suspendue });
    const code = codeDe((await servie('arret'))!.logo);
    await regler(true);
    expect(await servie('arret')).toBeNull();
    expect(await marques.logo(code)).toBeNull();
    await regler(false);
    expect((await servie('arret'))!.nom).toBe('Suspendue');
    expect(await marques.retirer(a.tenantId)).toBe('ok');
    expect(await marques.duSousDomaine(`arret-${suffixe}`)).toBeNull();
    expect((await de(a.id)).proposee).not.toBeNull();
    expect(await marques.valider(espaces[0]!.replace(/^./, (c) => (c === 'a' ? 'b' : 'a')), (await de(a.id)).proposee!.version, 'ops')).toBe('inconnu');
  });

  it('supprimer l’espace de l’agence emporte sa marque', async () => {
    const a = await agence();
    await marques.proposer(a.id, marque('Partie', 'partie'), PNG);
    await pool.query('delete from tenants where id = $1', [a.tenantId]);
    expect((await pool.query('select 1 from agences_marques where agence_id = $1', [a.id])).rowCount).toBe(0);
  });

  it('🔴 les adresses : seul le marchand suit son agence, sa marque validée d’abord, et une agence suspendue garde la sienne', async () => {
    const a = await agence();
    const { tenantId: marchand } = await new PgUserStore(pool).createTenantWithAdmin('itest-0377', { email: `marie.${espaces.length}.${suffixe}@marque.invalid`, name: null, passwordHash: 'scrypt$aa$bb' });
    espaces.unshift(marchand); // effacé avant son agence
    await pool.query(`update tenants set agence_id = $2, formule_agence = 'base', formule_agence_le = now() where id = $1`, [marchand, a.id]);
    const lire = async () => {
      const adresses = new AdressesDesEspaces(pool, { APP_URL: 'https://console.nous.invalid', PUBLIC_API_URL: 'https://api.nous.invalid', DOMAINE_AGENCES: 'agences.invalid' });
      return [await adresses.console(marchand), await adresses.api(marchand), await adresses.console(a.tenantId), await adresses.api(a.tenantId)];
    };
    const NEUTRE = ['https://api.agences.invalid', 'https://console.nous.invalid', 'https://api.nous.invalid'];
    await marques.proposer(a.id, marque('Adresse', 'adresse'), null);
    expect(await lire()).toEqual(['https://connexion.agences.invalid', ...NEUTRE]);
    const { version } = (await de(a.id)).proposee!;
    expect(await marques.valider(a.tenantId, version, 'ops@itest.invalid')).toBe('ok');
    expect(await lire()).toEqual([`https://adresse-${suffixe}.agences.invalid`, ...NEUTRE]);
    await agences.regler(a.tenantId, { nom: 'Agence', plafondFree: 20, suspendue: true });
    expect(await lire()).toEqual([`https://adresse-${suffixe}.agences.invalid`, ...NEUTRE]);
  });

  it('🔴 la console d’un marchand prend la marque servie de son agence, et la connexion n’ouvre que les espaces de l’adresse', async () => {
    const a = await agence();
    const { tenantId: marchand } = await new PgUserStore(pool).createTenantWithAdmin('itest-0377', { email: `lea.${espaces.length}.${suffixe}@marque.invalid`, name: null, passwordHash: 'scrypt$aa$bb' });
    espaces.unshift(marchand);
    const { tenantId: direct } = await new PgUserStore(pool).createTenantWithAdmin('itest-0377', { email: `jean.${espaces.length}.${suffixe}@marque.invalid`, name: null, passwordHash: 'scrypt$aa$bb' });
    espaces.unshift(direct);
    await pool.query(`update tenants set agence_id = $2, formule_agence = 'base', formule_agence_le = now() where id = $1`, [marchand, a.id]);
    const offres = new PgOffresStore(pool);
    await marques.proposer(a.id, { ...marque('Habillée', 'habille'), accueil: 'Bienvenue', invitation: 'À demain !', menuFonce: true, lienAide: 'https://paul.invalid/aide' }, PNG, JPG);
    expect((await offres.offreDe(marchand)).agence).toEqual({ role: 'marchand', nom: 'Agence', marque: null, nomSousLeWidget: null });
    expect(await marques.valider(a.tenantId, (await de(a.id)).proposee!.version, 'ops@itest.invalid')).toBe('ok');
    expect((await offres.offreDe(marchand)).agence).toEqual({
      role: 'marchand', nom: 'Agence', nomSousLeWidget: null,
      marque: { nom: 'Habillée', couleur: '#0066aa', emailSupport: 'aide@agence.invalid', logo: expect.stringMatching(/^\/marque\/logo\/[0-9a-f]{32}\.png$/),
        icone: expect.stringMatching(/^\/marque\/logo\/[0-9a-f]{32}\.jpg$/), accueil: 'Bienvenue', menuFonce: true, lienAide: 'https://paul.invalid/aide' },
    });
    expect((await offres.offreDe(direct)).agence).toBeNull();

    const adresses = new AdressesDesEspaces(pool, { APP_URL: 'https://console.nous.invalid', PUBLIC_API_URL: 'https://api.nous.invalid', DOMAINE_AGENCES: 'agences.invalid' });
    const tous = [marchand, direct, a.tenantId];
    const ouverts = async (o: string | undefined) => [...await adresses.espacesDeLaPage(o, tous)].sort();
    expect(await ouverts(`https://habille-${suffixe}.agences.invalid`)).toEqual([marchand, a.tenantId].sort());
    expect(await ouverts('https://connexion.agences.invalid')).toEqual([marchand]);
    // Une marque retirée ou une adresse changée : la page répond encore, le marchand y entre.
    expect(await ouverts('https://autre.agences.invalid')).toEqual([marchand]);
    for (const o of [undefined, 'https://console.nous.invalid']) expect(await ouverts(o)).toEqual([...tous].sort());

    // Au nom de qui on écrit : la marque servie, l'agence elle-même et un client direct gardant le nôtre.
    const signee = { nom: 'Habillée', couleur: '#0066aa', support: 'aide@agence.invalid', logo: expect.stringMatching(/^https:\/\/api\.agences\.invalid\/marque\/logo\/[0-9a-f]{32}\.png$/), invitation: 'À demain !', domaine: 'agences.invalid' };
    expect(await adresses.signature(marchand)).toEqual(signee);
    for (const t of [direct, a.tenantId]) expect(await adresses.signature(t)).toBeNull();
    // Et au nom de qui l'aide et l'assistant de la console lui parlent.
    expect(await adresses.parole(marchand)).toEqual({ nom: 'Habillée', console: `https://habille-${suffixe}.agences.invalid`, notreConsole: 'https://console.nous.invalid' });
    for (const t of [direct, a.tenantId]) expect(await adresses.parole(t)).toBeNull();
    expect(await adresses.signatureDeLaConsole(`https://habille-${suffixe}.agences.invalid`)).toEqual(signee);
    expect(await adresses.signatureDeLaConsole('https://connexion.agences.invalid')).toMatchObject({ nom: 'Console', support: null });
    expect(await adresses.signatureDeLaConsole('https://console.nous.invalid')).toBeNull();

    await agences.regler(a.tenantId, { nom: 'Agence', plafondFree: 20, suspendue: true });
    expect((await offres.offreDe(marchand)).agence).toEqual({ role: 'marchand', nom: 'Agence', marque: null, nomSousLeWidget: null });
    expect(await adresses.signature(marchand)).toMatchObject({ nom: 'Agence', couleur: null, logo: null, support: null });
  });

  it('🔴 mot de passe perdu : la page ne choisit que parmi les consoles DU COMPTE, et un nom qui imite une autre marque ne signe rien', async () => {
    const [paul, autre, sansMarque] = [await agence(), await agence(), await agence()];
    const creer = async (prenom: string, de: { id: string } | null) => {
      const { tenantId } = await new PgUserStore(pool).createTenantWithAdmin('itest-0377', { email: `${prenom}.${espaces.length}.${suffixe}@marque.invalid`, name: null, passwordHash: 'scrypt$aa$bb' });
      espaces.unshift(tenantId); // effacé avant son agence
      if (de) await pool.query(`update tenants set agence_id = $2, formule_agence = 'base', formule_agence_le = now() where id = $1`, [tenantId, de.id]);
      return tenantId;
    };
    const [marchand, direct, sansNom] = [await creer('nina', paul), await creer('omar', null), await creer('rose', sansMarque)];
    for (const [a, nom] of [[paul, 'perdu-paul'], [autre, 'perdu-autre']] as const) {
      await marques.proposer(a.id, marque(`Marque ${nom}`, nom), null);
      expect(await marques.valider(a.tenantId, (await de(a.id)).proposee!.version, 'ops@itest.invalid')).toBe('ok');
    }
    const adresses = new AdressesDesEspaces(pool, { APP_URL: 'https://console.nous.invalid', PUBLIC_API_URL: 'https://api.nous.invalid', DOMAINE_AGENCES: 'agences.invalid' });
    const [PAUL, AUTRE, NOUS, NEUTRE] = [`https://perdu-paul-${suffixe}.agences.invalid`, `https://perdu-autre-${suffixe}.agences.invalid`, 'https://console.nous.invalid', 'https://connexion.agences.invalid'];

    // La page de son agence, la nôtre ou aucune : elle choisit, comme avant.
    expect(await adresses.consoleDuCompte(PAUL, [marchand])).toBe(PAUL);
    for (const o of [NOUS, undefined, 'https://ailleurs.invalid']) expect(await adresses.consoleDuCompte(o, [marchand]), String(o)).toBe(NOUS);
    expect(await adresses.consoleDuCompte(NEUTRE, [marchand])).toBe(NEUTRE);
    // 🔴 La page d'une AUTRE agence ne choisit rien : le marchand garde la console de la sienne, tout autre compte la nôtre.
    expect(await adresses.consoleDuCompte(AUTRE, [marchand])).toBe(PAUL);
    expect(await adresses.consoleDuCompte(AUTRE, [marchand.toUpperCase()])).toBe(PAUL);
    expect(await adresses.consoleDuCompte(AUTRE, [sansNom])).toBe(NEUTRE);
    for (const compte of [[direct], [direct, marchand], [paul.tenantId], [paul.tenantId, marchand], []]) {
      expect(await adresses.consoleDuCompte(AUTRE, compte), compte.join()).toBe(NOUS);
    }
    // Et l'e-mail prend la marque de cette console-là, jamais celle de la page.
    expect((await adresses.signatureDeLaConsole(await adresses.consoleDuCompte(AUTRE, [marchand])))?.nom).toBe('Marque perdu-paul');
    expect(await adresses.signatureDeLaConsole(await adresses.consoleDuCompte(AUTRE, [direct]))).toBeNull();
    // L'autre agence garde sa page pour ses propres comptes.
    expect(await adresses.consoleDuCompte(AUTRE, [autre.tenantId])).toBe(AUTRE);

    // 🔴 Sans marque en ligne, c'est le nom de l'agence qui signe, recopié de celui de son espace : il passe le filet de l'envoi.
    expect((await adresses.signature(sansNom))?.nom).toBe('Agence');
    for (const nom of ['WhatsApp Business', 'Meta Business', 'Whats\u0410pp', 'paul-connexion.com', 'Rappelez le 06 12 34 56 78']) {
      await pool.query('update agences set nom = $2 where id = $1', [sansMarque.id, nom]);
      expect(await adresses.signature(sansNom), nom).toMatchObject({ nom: 'Console', couleur: null, logo: null, support: null });
      expect(await adresses.nomDuProduit(sansNom), nom).toBe('Console');
    }
    // Une marque rangée avant ces règles : son nom tombe, sa couleur et son adresse d'aide restent.
    await pool.query(`update agences_marques set nom = 'Facebook Ads' where agence_id = $1 and etat = 'validee'`, [paul.id]);
    expect(await adresses.signature(marchand)).toMatchObject({ nom: 'Console', couleur: '#0066aa', support: 'aide@agence.invalid' });
  });

  it('🔴 le domaine propre (0383) : un par agence, sa marque et ses seuls espaces ; retiré, il ne vaut plus rien', async () => {
    const [a, b] = [await agence(), await agence()];
    const D = `app.${suffixe}.invalid`;
    const cible = `propre-${suffixe}.agences.invalid`;
    await marques.proposer(a.id, marque('Propre', 'propre'), null);
    expect(await marques.valider(a.tenantId, (await de(a.id)).proposee!.version, 'ops@itest.invalid')).toBe('ok');
    expect(await agences.poserDomainePropre(a.id, D)).toEqual({ avant: null });
    expect(await agences.poserDomainePropre(b.id, D)).toBe('pris');
    expect([await agences.domainePropre(a.id), await agences.domainePropre(b.id)]).toEqual([D, null]);
    expect(await new PgMarquesStore(pool).duDomainePropre(D)).toMatchObject({ agenceId: a.id, nom: 'Propre' });

    const monter = () => new AdressesDesEspaces(pool, { APP_URL: 'https://console.nous.invalid', PUBLIC_API_URL: 'https://api.nous.invalid', DOMAINE_AGENCES: 'agences.invalid' });
    const { tenantId: marchand } = await new PgUserStore(pool).createTenantWithAdmin('itest-0383', { email: `propre.${espaces.length}.${suffixe}@marque.invalid`, name: null, passwordHash: 'scrypt$aa$bb' });
    espaces.unshift(marchand);
    await pool.query(`update tenants set agence_id = $2, formule_agence = 'base', formule_agence_le = now() where id = $1`, [marchand, a.id]);
    const adresses = monter();
    expect([await adresses.console(marchand), await adresses.consoleDeLaPage(`https://${D}`)]).toEqual([`https://${cible}`, `https://${cible}`]);
    expect(await adresses.estDomainePropre(`https://${D}`)).toBe(true);
    expect([...await adresses.espacesDeLaPage(`https://${D}`, [marchand, a.tenantId, b.tenantId])].sort()).toEqual([marchand, a.tenantId].sort());
    expect(await adresses.signatureDeLaConsole(await adresses.consoleDeLaPage(`https://${D}`))).toMatchObject({ nom: 'Propre' });

    expect(await agences.poserDomainePropre(a.id, null)).toEqual({ avant: D });
    const apres = monter();
    expect([await apres.console(marchand), await apres.estDomainePropre(`https://${D}`)]).toEqual([`https://${cible}`, false]);
    await expect(pool.query('update agences set domaine_propre = $2 where id = $1', [a.id, D.toUpperCase()])).rejects.toThrow(/agences_domaine_propre_chk/);
  });
});
