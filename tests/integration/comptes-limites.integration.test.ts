import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { creerGelNumeros } from '../../src/comptes/gel';
import { ESPACES_COMPTES_SQL, ESPACES_DU_COMPTE_SQL, ESPACES_SERVIS_SQL } from '../../src/comptes/sql';
import { PgComptesStore } from '../../src/comptes/store.pg';
import { PgOffresStore } from '../../src/offres/offre.pg';
import { verifierPlaceAutomation } from '../../src/offres/automations';
import { DROITS } from '../../src/offres/offres';
import { LimiteOffreError } from '../../src/offres/refus';
import { PgAutomationStore } from '../../src/automation/store.pg';
import { PgAdressesEvenementsStore } from '../../src/evenements/store.pg';
import { PgAbonnementsIaStore } from '../../src/evenements/abonnements-ia.pg';
import { PgApiKeyStore } from '../../src/auth/api-key-store.pg';
import { PgRcsMediaStore } from '../../src/rcs/media-store.pg';
import { PgWidgetStore } from '../../src/widgets/store.pg';
import { PgWorkflowReportStore } from '../../src/workflow/reports.pg';
import { PgContactStore } from '../../src/crm/contact-store.pg';
import type { LimiteContacts } from '../../src/offres/offres';

const url = process.env.DATABASE_URL ?? '';

/**
 * LES LIMITES AU COMPTE, sur une vraie base (spec `2026-12-29-plusieurs-numeros-design.md`, lot 2). Ce que compte un
 * espace : les numéros SERVIS de son compte (ceux que la formule ne gèle pas), et lui-même s'il est gelé. Une seule
 * définition (`src/comptes/sql.ts`), que chaque comptage importe.
 */
describe.skipIf(!url)('les comptes : ce que compte un espace', () => {
  let pool: Pool;
  let comptes: PgComptesStore;
  const espaces: string[] = [];

  const espace = async (): Promise<string> => {
    const id = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-comptes-limites') returning id`)).rows[0]!.id;
    espaces.push(id);
    return id;
  };
  /** Un compte : un principal et `n` espaces ajoutés, dans l'ordre (des dates fixes : l'horloge du banc est trop grossière). */
  const compte = async (n: number): Promise<{ principal: string; ajoutes: string[] }> => {
    const principal = await espace();
    const ajoutes: string[] = [];
    for (let i = 1; i <= n; i += 1) {
      const id = await espace();
      await pool.query('update tenants set compte_id = $1, compte_ajoute_le = $2::timestamptz where id = $3', [principal, `2026-0${i}-01T10:00:00Z`, id]);
      ajoutes.push(id);
    }
    return { principal, ajoutes };
  };
  const FORMULES: Record<string, (principal: string) => Promise<unknown>> = {
    base: async () => undefined,
    solo: (p) => pool.query(
      `insert into abonnements_offre (stripe_subscription_id, tenant_id, periodicite, livemode, statut, formule) values ($1, $2, 'mois', true, 'actif', 'solo')`,
      [`sub_limites${p.split('-').join('')}`, p],
    ),
    pro: (p) => pool.query(
      `insert into abonnements_offre (stripe_subscription_id, tenant_id, periodicite, livemode, statut, formule) values ($1, $2, 'mois', true, 'actif', 'pro')`,
      [`sub_limites${p.split('-').join('')}`, p],
    ),
    business: (p) => pool.query('update tenants set offre_business = true where id = $1', [p]),
  };
  const lire = (fragment: (e: string) => string) => async (e: string): Promise<string[]> =>
    (await pool.query<{ id: string }>(`select t.id from tenants t where t.id = any(${fragment('$1::uuid')}) order by t.id`, [e])).rows.map((r) => r.id);
  const servis = lire(ESPACES_SERVIS_SQL);
  const comptesDe = lire(ESPACES_COMPTES_SQL);
  const duCompte = lire(ESPACES_DU_COMPTE_SQL);
  const tries = (ids: string[]): string[] => [...ids].sort();

  beforeAll(() => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    comptes = new PgComptesStore(pool);
  });
  afterAll(async () => {
    await pool.query('delete from abonnements_offre where tenant_id = any($1::uuid[])', [espaces]);
    await pool.query('delete from tenants where id = any($1::uuid[])', [espaces]);
    await pool.end();
  });

  it('🔴 les espaces servis en SQL sont ceux que le gel laisse servis, dans chaque formule, d’où qu’on le demande', async () => {
    const gel = creerGelNumeros({ offres: new PgOffresStore(pool), rang: (t) => comptes.rang(t) });
    for (const [formule, attendus] of [['base', 1], ['solo', 2], ['pro', 4], ['business', 4]] as const) {
      const { principal, ajoutes } = await compte(3);
      await FORMULES[formule]!(principal);
      const tous = [principal, ...ajoutes];
      const laisses: string[] = [];
      for (const e of tous) if ((await gel.horsOffre(e)) === null) laisses.push(e);
      expect(laisses, formule).toHaveLength(attendus);
      // Les plus anciens sont gardés : le principal, puis les ajoutés dans l'ordre de leur ajout.
      expect(laisses, formule).toEqual(tous.slice(0, attendus));
      for (const e of tous) expect(await servis(e), `${formule}, demandé depuis ${tous.indexOf(e)}`).toEqual(tries(laisses));
    }
  });

  it('un espace seul se compte lui-même, et rien d’autre', async () => {
    const [seul, voisin] = [await espace(), await espace()];
    expect(await servis(seul)).toEqual([seul]);
    expect(await comptesDe(seul)).toEqual([seul]);
    expect(await duCompte(seul)).toEqual([seul]);
    expect(await comptes.espacesDuCompte(seul)).toEqual([seul]);
    expect(await servis(voisin)).toEqual([voisin]);
  });

  it('🔴 un espace gelé se compte avec les numéros servis, et ne compte pour aucun d’eux', async () => {
    // En Free : un seul numéro servi, le principal. Les deux espaces ajoutés sont gelés.
    const { principal, ajoutes } = await compte(2);
    const [premier, second] = ajoutes as [string, string];
    expect(await comptesDe(principal)).toEqual([principal]);
    expect(await comptesDe(premier)).toEqual(tries([principal, premier]));
    expect(await comptesDe(second)).toEqual(tries([principal, second]));
  });

  it('tous les espaces du compte, gelés compris, d’où qu’on le demande', async () => {
    const { principal, ajoutes } = await compte(2);
    const tous = tries([principal, ...ajoutes]);
    for (const e of [principal, ...ajoutes]) {
      expect(await duCompte(e)).toEqual(tous);
      expect(tries(await comptes.espacesDuCompte(e))).toEqual(tous);
    }
  });

  /**
   * LES STOCKS (tâche A2). Un compte en Solo : le principal P, A ajouté et servi (le Solo couvre deux numéros), G ajouté
   * et gelé. Et S, un espace seul. Chaque limite compte P et A ensemble ; G ne compte pour personne, mais se compte avec
   * eux ; S ne voit que lui.
   */
  const compteSolo = async (): Promise<{ P: string; A: string; G: string; S: string }> => {
    const { principal, ajoutes } = await compte(2);
    await FORMULES.solo!(principal);
    return { P: principal, A: ajoutes[0]!, G: ajoutes[1]!, S: await espace() };
  };
  const scenario = async (de: string): Promise<string> =>
    (await pool.query<{ id: string }>(`insert into workflows (tenant_id, name) values ($1, 'itest-comptes-limites') returning id`, [de])).rows[0]!.id;
  const jour = (n: number): string => `2026-01-${String(n).padStart(2, '0')}T10:00:00Z`;

  it('🔴 les automations : la place et les plus anciennes se lisent sur le compte', async () => {
    const { P, A, G, S } = await compteSolo();
    const allumee = async (de: string, n: number): Promise<string> => (await pool.query<{ id: string }>(
      `insert into automations (tenant_id, name, enabled, trigger_kind, workflow_id, created_at) values ($1, 'itest', true, 'tag_added', $2, $3) returning id`,
      [de, await scenario(de), jour(n)],
    )).rows[0]!.id;
    const deP = [await allumee(P, 1), await allumee(P, 2)];
    const deA = await allumee(A, 3);
    await allumee(G, 4); await allumee(G, 5);
    // P et A comptent trois automations ensemble, d'où qu'on le demande.
    await expect(verifierPlaceAutomation(pool, A, 3, null)).rejects.toBeInstanceOf(LimiteOffreError);
    await expect(verifierPlaceAutomation(pool, P, 3, null)).rejects.toBeInstanceOf(LimiteOffreError);
    await expect(verifierPlaceAutomation(pool, A, 4, null)).resolves.toBeUndefined();
    // Celle qu'on rallume ne se compte pas elle-même.
    await expect(verifierPlaceAutomation(pool, A, 3, deA)).resolves.toBeUndefined();
    // Le numéro gelé se compte avec les servis (cinq), et ne compte pour aucun d'eux.
    await expect(verifierPlaceAutomation(pool, G, 5, null)).rejects.toBeInstanceOf(LimiteOffreError);
    await expect(verifierPlaceAutomation(pool, G, 6, null)).resolves.toBeUndefined();
    // L'espace seul ne voit que lui.
    await expect(verifierPlaceAutomation(pool, S, 1, null)).resolves.toBeUndefined();
    // Le gel au retour en Free : les plus anciennes DU COMPTE tirent encore, celle de A est la troisième.
    const automations = new PgAutomationStore(pool);
    expect([...(await automations.plusAnciennes(A, 2))].sort()).toEqual([...deP].sort());
    expect([...(await automations.plusAnciennes(A, 3))].sort()).toEqual([...deP, deA].sort());
    expect((await automations.plusAnciennes(S, 5)).size).toBe(0);
  });

  it('🔴 les adresses de webhook : le compte de la limite et le rang du gel se lisent sur le compte', async () => {
    const { P, A, G, S } = await compteSolo();
    const adresse = async (de: string, n: number): Promise<string> => (await pool.query<{ id: string }>(
      `insert into adresses_evenements (tenant_id, url, types, secret_chiffre, cree_le) values ($1, 'https://exemple.test/crochet', '{message.received}', 'chiffre', $2) returning id`,
      [de, jour(n)],
    )).rows[0]!.id;
    const [deP, deA, deG] = [await adresse(P, 1), await adresse(A, 2), await adresse(G, 3)];
    const adresses = new PgAdressesEvenementsStore(pool);
    expect(await adresses.compterActives(A)).toBe(2);
    expect(await adresses.compterActives(P)).toBe(2);
    expect(await adresses.compterActives(A, deA)).toBe(1);
    expect(await adresses.compterActives(G)).toBe(3);
    expect(await adresses.compterActives(S)).toBe(0);
    // Le rang du gel : la plus ancienne du compte d'abord, quel que soit son numéro.
    expect((await adresses.pourEnvoi(P, deP))!.rang).toBe(1);
    expect((await adresses.pourEnvoi(A, deA))!.rang).toBe(2);
    expect((await adresses.pourEnvoi(G, deG))!.rang).toBe(3);
    // La distribution lit le même rang : l'adresse de A est la deuxième du compte, pas la première de son numéro.
    expect(await adresses.activesPourDistribution(A)).toEqual([expect.objectContaining({ id: deA, rang: 2 })]);
    expect(await adresses.activesPourDistribution(P)).toEqual([expect.objectContaining({ id: deP, rang: 1 })]);
    // Les abonnements d'IA suivent la même population (aucun ici : la requête se lit, et rend zéro).
    expect(await new PgAbonnementsIaStore(pool).compter(A, deA)).toBe(0);
  });

  it('🔴 les clés d’API, la médiathèque et les widgets se comptent au compte', async () => {
    const { P, A, G, S } = await compteSolo();
    const cle = (de: string) => pool.query(`insert into api_keys (tenant_id, key_hash, name, scopes) values ($1, md5(random()::text), 'itest', '{contacts:read}')`, [de]);
    await cle(P); await cle(A);
    const cles = new PgApiKeyStore(pool);
    const plafond = (max: number) => ({ max, horsDroit: 'aucun-droit-de-ce-nom' });
    expect(await cles.creerSousPlafond(A, 'itest', ['contacts:read'], plafond(2), null)).toBeNull();
    expect(await cles.creerSousPlafond(P, 'itest', ['contacts:read'], plafond(2), null)).toBeNull();
    expect(await cles.creerSousPlafond(S, 'itest', ['contacts:read'], plafond(1), null)).toEqual(expect.objectContaining({ id: expect.any(String) }));
    expect(await cles.creerSousPlafond(A, 'itest', ['contacts:read'], plafond(3), null)).toEqual(expect.objectContaining({ id: expect.any(String) }));

    const fichier = (de: string, taille: number) => pool.query(
      `insert into rcs_media (tenant_id, code, mime, bytes, taille) values ($1, md5(random()::text), 'image/png', '\\x00', $2)`, [de, taille],
    );
    await fichier(P, 600); await fichier(A, 300); await fichier(G, 50);
    const medias = new PgRcsMediaStore(pool, null);
    expect(await medias.occupation(A)).toBe(900);
    expect(await medias.occupation(P)).toBe(900);
    expect(await medias.occupation(G)).toBe(950);
    expect(await medias.occupation(S)).toBe(0);
    const depot = (de: string, quota: number) => medias.deposer(de, { code: `c${Math.random().toString(36).slice(2, 12)}`, mime: 'image/png', bytes: Buffer.alloc(200, 1), nom: null }, quota);
    await expect(depot(A, 1000)).rejects.toBeInstanceOf(LimiteOffreError);
    await expect(depot(S, 1000)).resolves.toEqual(expect.objectContaining({ existant: false }));

    const widget = (de: string) => pool.query(`insert into widgets (tenant_id, code, nom, phrase) values ($1, md5(random()::text), 'itest', 'Bonjour ' || md5(random()::text))`, [de]);
    await widget(P); await widget(A); await widget(G);
    const widgets = new PgWidgetStore(pool);
    expect(await widgets.compter(A)).toBe(2);
    expect(await widgets.compter(G)).toBe(3);
    expect(await widgets.compter(S)).toBe(0);
  });

  it('🔴 les tableaux : le cinquième du COMPTE est refusé, quel que soit le numéro qui le crée', async () => {
    const { P, A, S } = await compteSolo();
    const business = new PgWorkflowReportStore(pool, { offreDe: async () => ({ offre: 'business', droits: DROITS.business, retourEnBaseLe: null, agence: null }) });
    const [wfP, wfA, wfS] = [await scenario(P), await scenario(A), await scenario(S)];
    for (const n of [1, 2, 3]) await business.save(P, { workflowId: wfP, name: `Tableau ${n}`, mesures: [] });
    await business.save(A, { workflowId: wfA, name: 'Le quatrième', mesures: [] });
    await expect(business.save(A, { workflowId: wfA, name: 'Le cinquième', mesures: [] })).rejects.toBeInstanceOf(LimiteOffreError);
    await expect(business.save(P, { workflowId: wfP, name: 'Le cinquième', mesures: [] })).rejects.toBeInstanceOf(LimiteOffreError);
    expect(await business.save(S, { workflowId: wfS, name: 'Chez le voisin', mesures: [] })).toEqual(expect.objectContaining({ name: 'Chez le voisin' }));
  });

  /**
   * LE MUR DES CONTACTS (tâche A3) : les fiches actives du COMPTE remplissent la limite, quel que soit le numéro qui les
   * porte. Une personne connue de deux numéros compte deux fois (décision de Julien) : « connu » se lit dans le numéro.
   */
  const fiches = (de: string, prefixe: string, n: number) => pool.query(
    `insert into contacts (tenant_id, phone_e164) select $1, $2 || lpad(g::text, 4, '0') from generate_series(1, $3::int) g`, [de, prefixe, n],
  );
  const porte = (limite: LimiteContacts) => new PgContactStore(pool, undefined, async () => limite);
  const actives = async (de: string): Promise<number> =>
    (await pool.query<{ n: number }>('select count(*)::int as n from contacts where tenant_id = $1 and deleted_at is null and anonymized_at is null', [de])).rows[0]!.n;

  it('🔴 le compte plein par un autre numéro : l’inconnu n’entre dans aucun de ses numéros, le connu entre, l’espace seul n’y est pour rien', async () => {
    const { P, A, G, S } = await compteSolo();
    await fiches(P, '+3361100', 3); await fiches(A, '+3361200', 1); await fiches(G, '+3361300', 2);
    const pleine = porte({ max: 4, offre: 'solo' });
    const INCONNU = '33699990001';
    expect(await pleine.inconnusRefuses(A, [INCONNU])).toEqual({ waIds: new Set([INCONNU]), limite: 4 });
    expect(await pleine.inconnusRefuses(P, [INCONNU])).toEqual({ waIds: new Set([INCONNU]), limite: 4 });
    // Le contact que le numéro A connaît déjà entre ; celui que seul P connaît est un inconnu pour A.
    expect(await pleine.inconnusRefuses(A, ['33612000001'])).toBeNull();
    expect(await pleine.inconnusRefuses(A, ['33611000001'])).toEqual({ waIds: new Set(['33611000001']), limite: 4 });
    // Une place de plus dans la formule : il entre.
    expect(await porte({ max: 5, offre: 'solo' }).inconnusRefuses(A, [INCONNU])).toBeNull();
    // L'espace seul ne compte que ses fiches (aucune), et le numéro gelé ne remplit le compte de personne.
    expect(await pleine.inconnusRefuses(S, [INCONNU])).toBeNull();
    expect((await pleine.placesContacts(P, [])).comptees).toBe(4);
    expect((await pleine.placesContacts(A, ['+33612000001', '+33611000001']))).toEqual(expect.objectContaining({ comptees: 4, presents: new Set(['+33612000001']) }));
    expect((await pleine.placesContacts(G, [])).comptees).toBe(6);
    expect(await pleine.aUnePlace(A, INCONNU)).toBe(false);
  });

  it('🔴 créer une fiche dans un numéro compte les fiches du compte ; un numéro déjà dans CE numéro n’est pas une création', async () => {
    const { P, A, S } = await compteSolo();
    await fiches(P, '+3361100', 3); await fiches(A, '+3361200', 1);
    const pleine = porte({ max: 4, offre: 'solo' });
    await expect(pleine.verifierPlaceContacts(A, ['+33699990002'])).rejects.toBeInstanceOf(LimiteOffreError);
    await expect(pleine.verifierPlaceContacts(P, ['+33699990002'])).rejects.toBeInstanceOf(LimiteOffreError);
    await expect(pleine.verifierPlaceContacts(A, ['+33612000001'])).resolves.toBeUndefined();
    // Connue de P seulement : une fiche de plus pour A, donc une de trop.
    await expect(pleine.verifierPlaceContacts(A, ['+33611000001'])).rejects.toBeInstanceOf(LimiteOffreError);
    await expect(porte({ max: 5, offre: 'solo' }).verifierPlaceContacts(A, ['+33699990002'])).resolves.toBeUndefined();
    await expect(pleine.verifierPlaceContacts(S, ['+33699990002'])).resolves.toBeUndefined();
  });

  it('🔴 les contacts achetés en plus sur le principal lèvent le mur d’un numéro ajouté', async () => {
    const { principal, ajoutes } = await compte(1);
    const A = ajoutes[0]!;
    await pool.query(
      `insert into abonnements_offre (stripe_subscription_id, tenant_id, periodicite, livemode, statut, formule, packs_contacts) values ($1, $2, 'mois', true, 'actif', 'pro', 1)`,
      [`sub_packs${principal.split('-').join('')}`, principal],
    );
    await fiches(principal, '+3361400', 1000);
    // Le cache de l'offre dit encore 1 000 (une copie qui n'a pas vu l'achat) : la porte relit le pack EN BASE, sur le principal.
    expect(await porte({ max: 1000, offre: 'pro' }).inconnusRefuses(A, ['33699990003'])).toBeNull();
    // Sans le pack, le compte est plein à 1 000.
    await pool.query('update abonnements_offre set packs_contacts = 0 where tenant_id = $1', [principal]);
    expect(await porte({ max: 1000, offre: 'pro' }).inconnusRefuses(A, ['33699990003'])).toEqual({ waIds: new Set(['33699990003']), limite: 1000 });
  });

  it('🔴 « le plus ancien laisse sa place » joue dans le numéro qui reçoit : il ne purge que ses fiches, et refuse s’il n’en a pas à céder', async () => {
    const { principal, ajoutes } = await compte(1);
    const A = ajoutes[0]!;
    await pool.query('update tenants set offre_business = true, business_contacts = 3 where id = $1', [principal]);
    await pool.query(
      `insert into tenant_settings (tenant_id, contacts_remplacer_anciens) values ($1, true) on conflict (tenant_id) do update set contacts_remplacer_anciens = true`, [A],
    );
    await fiches(principal, '+3361500', 2); await fiches(A, '+3361600', 1);
    const business = porte({ max: 3, offre: 'business' });
    // Le compte est plein (2 + 1). L'inconnu écrit à A, qui a l'option : sa plus ancienne fiche laisse sa place, celles du principal ne bougent pas.
    expect(await business.inconnusRefuses(A, ['33699990004'])).toBeNull();
    expect(await actives(A)).toBe(0);
    expect(await actives(principal)).toBe(2);
    // Le principal remplit maintenant le compte à lui seul : A n'a plus rien à céder, l'inconnu est refusé (ni levée, ni entrée en trop).
    await fiches(principal, '+3361700', 1);
    expect(await business.inconnusRefuses(A, ['33699990005'])).toEqual({ waIds: new Set(['33699990005']), limite: 3 });
    // Le chat du site ne promet donc aucune place à ce visiteur ; dans le principal, qui a de quoi céder, il en a une.
    expect(await business.aUnePlace(A, '33699990005')).toBe(false);
    expect(await actives(principal)).toBe(3);
  });

  it('🔴 un numéro ne purge jamais pour le dépassement des AUTRES numéros de son compte : un entrant, une fiche cédée', async () => {
    const remplacer = (e: string) => pool.query(
      `insert into tenant_settings (tenant_id, contacts_remplacer_anciens) values ($1, true) on conflict (tenant_id) do update set contacts_remplacer_anciens = true`, [e],
    );
    const business = porte({ max: 5, offre: 'business' });
    // Un compte AU-DESSUS de sa limite par la somme de ses numéros (4 + 3 pour 5), comme après un rattachement.
    const { principal, ajoutes } = await compte(1);
    const A = ajoutes[0]!;
    await pool.query('update tenants set offre_business = true, business_contacts = 5 where id = $1', [principal]);
    await remplacer(A);
    await fiches(principal, '+3361800', 4); await fiches(A, '+3361900', 3);
    // L'inconnu écrit à A : UNE fiche de A laisse sa place, pas les trois que le dépassement du compte ferait purger.
    expect(await business.inconnusRefuses(A, ['33699990006'])).toBeNull();
    expect(await actives(A)).toBe(2);
    expect(await actives(principal)).toBe(4);
    // Un numéro qui dépasse À LUI SEUL revient à la limite, comme s'il était seul (6 pour 5, un entrant : deux fiches cédées).
    const autre = await compte(1);
    const B = autre.ajoutes[0]!;
    await pool.query('update tenants set offre_business = true, business_contacts = 5 where id = $1', [autre.principal]);
    await remplacer(B);
    await fiches(autre.principal, '+3362000', 1); await fiches(B, '+3362100', 6);
    expect(await business.inconnusRefuses(B, ['33699990007'])).toBeNull();
    expect(await actives(B)).toBe(4);
    expect(await actives(autre.principal)).toBe(1);
    // Un espace SEUL au-dessus de sa limite garde la règle d'avant : il revient à sa limite (7 pour 5, un entrant : trois cédées).
    const seul = await espace();
    await pool.query('update tenants set offre_business = true, business_contacts = 5 where id = $1', [seul]);
    await remplacer(seul);
    await fiches(seul, '+3362200', 7);
    expect(await business.inconnusRefuses(seul, ['33699990008'])).toBeNull();
    expect(await actives(seul)).toBe(4);
  });

  it('🔴 l’usage affiché et décidé est celui du COMPTE : fiches, automations et personnes', async () => {
    const { P, A, G, S } = await compteSolo();
    await fiches(P, '+3362100', 3); await fiches(A, '+3362200', 2); await fiches(G, '+3362300', 4); await fiches(S, '+3362400', 1);
    const allumee = async (de: string) => pool.query(
      `insert into automations (tenant_id, name, enabled, trigger_kind, workflow_id) values ($1, 'itest', true, 'tag_added', $2)`, [de, await scenario(de)],
    );
    await allumee(P); await allumee(A); await allumee(A); await allumee(G);
    const membre = (de: string, email: string) => pool.query(
      `insert into users (tenant_id, email, code, role) values ($1, $2, 'usr_' || md5(random()::text), 'agent')`, [de, email],
    );
    // La même personne dans P et dans A compte une fois.
    await membre(P, 'chef@usage.invalid'); await membre(A, 'CHEF@usage.invalid'); await membre(A, 'autre@usage.invalid');
    await membre(G, 'gus@usage.invalid'); await membre(S, 'seul@usage.invalid');
    const offres = new PgOffresStore(pool);
    expect(await offres.usage(P)).toEqual({ contacts: 5, automations: 3, membres: 2 });
    expect(await offres.usage(A)).toEqual({ contacts: 5, automations: 3, membres: 2 });
    // Le numéro gelé se compte avec les servis ; l'espace seul ne voit que lui.
    expect(await offres.usage(G)).toEqual({ contacts: 9, automations: 4, membres: 3 });
    expect(await offres.usage(S)).toEqual({ contacts: 1, automations: 0, membres: 1 });
  });
});
