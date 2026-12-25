import '../../src/charger-env';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { PgAbonnementsAgenceStore, type Vendu } from '../../src/agences/abonnement.pg';
import { historiqueDeLAgence } from '../../src/agences/historique.pg';
import { cleDe, prixCentimes, vendusVoulus } from '../../src/agences/prix';
import { PgAgencesStore } from '../../src/agences/store.pg';
import { PgOptionsCreditStore } from '../../src/credit-whatsapp/options.pg';
import { pgSsl } from '../../src/db/ssl';
import { PgOffresStore } from '../../src/offres/offre.pg';

const url = process.env.DATABASE_URL ?? '';

/** 0380, 0384 et 0387 CONTRE UNE VRAIE BASE : l'agence gratuite et sa carte, un abonnement par client au numéro relié, l'impayé qui la suspend. */
describe.skipIf(!url)('0380 : l’abonnement d’une agence', () => {
  let pool: Pool;
  let store: PgAbonnementsAgenceStore;
  const espaces: string[] = [];
  let n = 0;
  const suffixe = Date.now().toString(36);

  const espace = async (nom = 'itest-0380'): Promise<string> => {
    const id = (await pool.query<{ id: string }>('insert into tenants (name) values ($1) returning id', [nom])).rows[0]!.id;
    espaces.push(id);
    return id;
  };
  /** Un abonnement vivant : celui de sa carte par défaut, sinon ce qu'il vend. */
  const payer = async (tenantId: string, vendu: Vendu | null = null, periodeFin: Date | null = null): Promise<string> => {
    const id = `sub_0380${suffixe}${++n}`;
    expect((await store.enregistrer({ tenantId, abonnementId: id, livemode: true, vendu, periodeFin, finPrevueLe: null })).etat).toBe('enregistre');
    return id;
  };
  const vend = (clientId: string, formule: 'solo' | 'pro', premier = false): Vendu => ({ objet: 'client', clientId, formule, premier });
  const DANS_DIX_JOURS = new Date(Date.now() + 10 * 86_400_000);
  const agencePayee = async () => {
    const t = await espace('Agence Paul');
    const sub = await payer(t);
    await store.ouvrir(t);
    return { t, sub, agence: (await pool.query<{ id: string }>('select id from agences where tenant_id = $1', [t])).rows[0]!.id };
  };
  /** `ilYA` : depuis combien d'heures sa formule est choisie et son numéro relié. */
  const client = async (agence: string, formule: string, numero: 'relie' | 'delie' | null, ilYA = 0): Promise<string> => {
    const id = await espace('Client');
    await pool.query('update tenants set agence_id = $2, formule_agence = $3, formule_agence_le = now() - make_interval(hours => $4) where id = $1', [id, agence, formule, ilYA]);
    if (numero) {
      const pn = `pn0380${suffixe}${++n}`;
      await pool.query(`insert into waba (id, tenant_id, name) values ($1, $2, 'itest')`, [pn, id]);
      await pool.query('insert into phone_numbers (id, tenant_id, waba_id, delie_le, created_at) values ($1, $2, $1, $3, now() - make_interval(hours => $4))', [pn, id, numero === 'delie' ? new Date() : null, ilYA]);
    }
    return id;
  };
  const etat = async (t: string) => (await pool.query<{ suspendue: boolean; par: string | null }>('select suspendue_le is not null as suspendue, suspendue_par as par from agences where tenant_id = $1', [t])).rows[0]!;
  const enRetardDepuis = (sub: string, jours: number) =>
    pool.query(`update abonnements_agence set en_retard_le = now() - make_interval(days => $2) where stripe_subscription_id = $1`, [sub, jours]);
  const offre = async (id: string) => (await pool.query<{ o: string }>('select offre_de_l_espace($1::uuid) as o', [id])).rows[0]!.o;
  const compte = async (t: string) => (await store.comptes(t))[0]!;
  const voulus = async (t: string): Promise<Vendu[]> => vendusVoulus(await compte(t));
  /** Son numéro passe par la ligne de crédit : celle du partenaire est posée sur son compte. */
  const poserLaLigne = (id: string) => pool.query(
    `insert into lignes_credit_whatsapp (tenant_id, phone_number_id, waba_id, origine, note) select tenant_id, id, waba_id, 'option', 'itest' from phone_numbers where tenant_id = $1`, [id]);

  beforeAll(() => { pool = new Pool({ connectionString: url, ssl: pgSsl() }); store = new PgAbonnementsAgenceStore(pool); });
  afterAll(async () => {
    await pool.query('delete from tenants where id = any($1::uuid[])', [espaces]);
    await pool.end();
  });

  it('🔴 l’agence s’ouvre sans payer, au nom de l’espace, une seule fois ; son espace reste en Free', async () => {
    const t = await espace('Agence Paul');
    expect(await store.ouvrir(t)).toBe('ouverte');
    expect(await store.ouvrir(t)).toBe('existante');
    expect((await pool.query('select nom from agences where tenant_id = $1', [t])).rows).toEqual([{ nom: 'Agence Paul' }]);
    expect(await offre(t)).toBe('base');
  });

  it('🔴 la carte est requise tant qu’aucun abonnement ne vit ; une agence ouverte dans /ops n’en a pas besoin', async () => {
    const agences = new PgAgencesStore(pool);
    const requise = async (t: string) => (await agences.contexte(t, null))?.carteRequise;
    const t = await espace('Agence Paul');
    await store.ouvrir(t);
    expect(await requise(t)).toBe(true);
    const sub = await payer(t);
    expect(await requise(t)).toBe(false);
    await store.finir(sub, 'resiliation', new Date());
    expect(await requise(t)).toBe(true);
    const parNous = await espace('Agence de test');
    await agences.regler(parNous, { nom: 'Agence de test', plafondFree: 20, suspendue: false });
    expect(await requise(parNous)).toBe(false);
  });

  it('🔴 l’espace d’un client d’agence n’en devient pas une', async () => {
    const { agence } = await agencePayee();
    expect(await store.ouvrir(await client(agence, 'base', null))).toBe('marchand');
  });

  it('🔴 un seul abonnement vivant par chose vendue ; le même, rejoué, passe', async () => {
    const { t, sub, agence } = await agencePayee();
    const [marie, zoe] = [await client(agence, 'pro', 'relie'), await client(agence, 'pro', 'relie')];
    const base = { tenantId: t, livemode: true, vendu: null, periodeFin: null, finPrevueLe: null };
    expect(await store.enregistrer({ ...base, abonnementId: `${sub}bis` })).toEqual({ etat: 'doublon' });
    expect(await store.enregistrer({ ...base, abonnementId: sub })).toEqual({ etat: 'enregistre', tenantId: t, nouveau: false });
    const deMarie = await payer(t, vend(marie, 'pro', true));
    for (const vendu of [vend(zoe, 'pro'), { objet: 'ligne', clientId: marie }, { objet: 'support' }, { objet: 'widget' }] as Vendu[]) await payer(t, vendu);
    for (const vendu of [vend(marie, 'solo'), { objet: 'ligne', clientId: marie }, { objet: 'support' }] as Vendu[]) {
      expect(await store.enregistrer({ ...base, vendu, abonnementId: `${sub}ter` }), cleDe(vendu)).toEqual({ etat: 'doublon' });
    }
    await store.finir(deMarie, 'resiliation', new Date());
    expect(await store.enregistrer({ ...base, vendu: vend(marie, 'pro'), abonnementId: deMarie })).toEqual({ etat: 'fini' });
    await payer(t, vend(marie, 'solo'));
  });

  it('🔴 seuls les clients en Solo ou en Pro au numéro relié se paient, le plus ancien au prix normal, sans ceux d’une autre agence', async () => {
    const { t, agence } = await agencePayee();
    await client((await agencePayee()).agence, 'pro', 'relie', 50);
    expect(await voulus(t)).toEqual([]);
    await client(agence, 'base', 'relie', 9);
    await client(agence, 'solo', null, 8);
    await client(agence, 'solo', 'delie', 7);
    const marie = await client(agence, 'solo', 'relie', 6);
    const zoe = await client(agence, 'pro', 'relie', 5);
    expect(await voulus(t)).toEqual([vend(marie, 'solo', true), vend(zoe, 'pro')]);
    const deMarie = await payer(t, vend(marie, 'solo', true));
    // Marie part : son mois court encore, Zoé reste au tarif agence jusqu'à ce qu'il finisse.
    await pool.query('update phone_numbers set delie_le = now() where tenant_id = $1', [marie]);
    expect(await voulus(t)).toEqual([vend(zoe, 'pro')]);
    await store.finir(deMarie, 'resiliation', new Date());
    expect(await voulus(t)).toEqual([vend(zoe, 'pro', true)]);
    // Un client en Free au numéro relié depuis longtemps, passé en Solo aujourd'hui, ne prend pas la première place.
    const ancien = await client(agence, 'base', 'relie', 100);
    await pool.query(`update tenants set formule_agence = 'solo', formule_agence_le = now() where id = $1`, [ancien]);
    expect(await voulus(t)).toEqual([vend(zoe, 'pro', true), vend(ancien, 'solo')]);
    await pool.query('update agences set suspendue_le = now() where id = $1', [agence]);
    expect(await voulus(t)).toEqual([]);
    expect((await store.comptes(null)).map((c) => c.tenantId)).toContain(t);
  });

  it('🔴 un client que son agence descend garde la formule de son mois payé, puis la perd ; sa conservation court de ce jour-là', async () => {
    const { t, agence } = await agencePayee();
    const agences = new PgAgencesStore(pool);
    const marie = await client(agence, 'pro', 'relie', 48);
    const sub = await payer(t, vend(marie, 'pro', true), DANS_DIX_JOURS);
    const vue = async () => (await agences.marchands([agence])).get(agence)![0]!;
    expect([await offre(marie), (await vue()).formulePayee]).toEqual(['pro', null]);
    expect(await agences.changerFormule(agence, marie, 'solo')).toEqual({ avant: 'pro' });
    expect([await offre(marie), (await vue()).formule, (await vue()).formulePayee]).toEqual(['pro', 'solo', { formule: 'pro', jusquAu: DANS_DIX_JOURS.toISOString() }]);
    // Une heure plus tôt : la date qui compte est celle où il perd Pro, pas celle du choix.
    const vieillir = () => pool.query(`update tenants set formule_agence_le = now() - interval '9 days' where id = $1`, [marie]);
    const perdueIlYA = async () => (await pool.query<{ h: number }>('select extract(epoch from now() - formule_agence_le)::int / 3600 as h from tenants where id = $1', [marie])).rows[0]!.h;
    await vieillir();
    await store.noter(sub, { vendu: vend(marie, 'solo', true), finPrevueLe: null });
    expect([await offre(marie), (await vue()).formulePayee, await perdueIlYA()]).toEqual(['solo', null, 0]);
    await agences.changerFormule(agence, marie, 'base');
    expect([await offre(marie), (await vue()).formulePayee?.formule]).toEqual(['solo', 'solo']);
    await vieillir();
    await store.finir(sub, 'resiliation', new Date());
    expect([await offre(marie), (await vue()).formulePayee, await perdueIlYA()]).toEqual(['base', null, 0]);
    // Le mois payé d'une agence suspendue ne sert plus : ses clients sont en Free.
    const zoe = await client(agence, 'base', 'relie');
    await payer(t, vend(zoe, 'pro'), DANS_DIX_JOURS);
    expect(await offre(zoe)).toBe('pro');
    await pool.query('update agences set suspendue_le = now() where id = $1', [agence]);
    expect(await offre(zoe)).toBe('base');
  });

  it('🔴 un seul client en retard met l’agence en retard, depuis le premier impayé ; la facture à 0 € de la carte n’y change rien, le règlement si', async () => {
    const { t, sub, agence } = await agencePayee();
    const [marie, zoe] = [await client(agence, 'pro', 'relie'), await client(agence, 'solo', 'relie')];
    const [deMarie, deZoe] = [await payer(t, vend(marie, 'pro', true)), await payer(t, vend(zoe, 'solo'))];
    await store.majStatut(deMarie, 'en_retard', null);
    await enRetardDepuis(deMarie, 10);
    const rendu = await store.majStatut(deZoe, 'en_retard', null);
    const jours = (d: Date | null | undefined) => (d ? Math.round((Date.now() - d.getTime()) / 86_400_000) : null);
    const carte = async () => { const a = (await store.deLEspace(t))!; return [a.statut, jours(a.enRetardLe)]; };
    expect([jours(rendu?.enRetardLe), await carte()]).toEqual([10, ['en_retard', 10]]);
    await store.majStatut(sub, 'actif', DANS_DIX_JOURS);
    expect(await carte()).toEqual(['en_retard', 10]);
    await store.majStatut(deMarie, 'actif', DANS_DIX_JOURS);
    expect(await carte()).toEqual(['en_retard', 0]);
    await store.majStatut(deZoe, 'actif', DANS_DIX_JOURS);
    expect(await carte()).toEqual(['actif', null]);
    // L'impayé d'un client suspend l'agence au bout des quatorze jours.
    await store.majStatut(deZoe, 'en_retard', null);
    for (const x of [sub, deZoe]) await enRetardDepuis(x, 15);
    expect((await store.aligner(t)).suspendues).toHaveLength(1);
    // Le client dont l'abonnement est fini ne doit plus rien.
    await store.finir(deZoe, 'impaye', new Date());
    await store.majStatut(deMarie, 'actif', DANS_DIX_JOURS);
    expect(await carte()).toEqual(['actif', null]);
  });

  it('🔴 deux paiements au même instant laissent la carte en retard : `aligner` la remet sur ce que ses clients doivent vraiment', async () => {
    const { t, sub, agence } = await agencePayee();
    const deMarie = await payer(t, vend(await client(agence, 'pro', 'relie'), 'pro', true));
    const carte = async () => { const a = (await store.deLEspace(t))!; return [a.statut, a.enRetardLe === null]; };
    // Chacun des deux a lu l'autre encore en retard : la carte garde la date du premier, plus rien n'est dû.
    await pool.query(`update abonnements_agence set statut = 'en_retard', en_retard_le = now() - interval '15 days' where stripe_subscription_id = $1`, [sub]);
    expect(await store.aligner(t)).toEqual({ suspendues: [], reprises: [] });
    expect(await carte()).toEqual(['actif', true]);
    await pool.query(`update abonnements_agence set statut = 'en_retard', en_retard_le = now() where stripe_subscription_id = $1`, [deMarie]);
    await store.aligner(null);
    expect(await carte()).toEqual(['en_retard', false]);
    // Abandonné, et la carte pas encore finie avec lui : l'agence ne redevient pas à jour toute seule.
    await store.finir(deMarie, 'impaye', new Date());
    await store.aligner(t);
    expect(await carte()).toEqual(['en_retard', false]);
  });

  it('🔴 une carte reste neuve tant que la passe ne l’a pas posée chez Stripe, quoi que dise un événement', async () => {
    const { t, sub } = await agencePayee();
    const lu = { vendu: null, finPrevueLe: null };
    await store.noter(sub, lu);
    expect(await compte(t)).toMatchObject({ carteNeuve: true, aRelire: true });
    await store.noter(sub, lu, true);
    await store.noter(sub, lu);
    expect(await compte(t)).toMatchObject({ carteNeuve: false, aRelire: false });
  });

  it('🔴 un impayé laisse quatorze jours, puis suspend ; le paiement rouvre, et les clients retrouvent leur formule', async () => {
    const { t, sub, agence } = await agencePayee();
    const marie = await client(agence, 'pro', 'relie');
    const deMarie = await payer(t, vend(marie, 'pro', true));
    await store.majStatut(deMarie, 'en_retard', null);
    await enRetardDepuis(deMarie, 13);
    expect(await store.aligner(t)).toEqual({ suspendues: [], reprises: [] });
    expect(await offre(marie)).toBe('pro');
    await enRetardDepuis(deMarie, 15);
    expect((await store.aligner(t)).suspendues).toEqual([{ tenantId: t, nom: 'Agence Paul', abonnementId: sub }]);
    expect(await etat(t)).toEqual({ suspendue: true, par: 'paiement' });
    expect(await offre(marie)).toBe('base');
    expect((await store.aligner(t)).suspendues).toEqual([]);
    await store.majStatut(deMarie, 'actif', new Date(Date.now() + 86_400_000));
    expect((await store.aligner(t)).reprises).toHaveLength(1);
    expect(await etat(t)).toEqual({ suspendue: false, par: null });
    expect(await offre(marie)).toBe('pro');
  });

  it('🔴 Stripe qui abandonne un impayé ne raccourcit pas les quatorze jours ; une résiliation suspend tout de suite', async () => {
    const impayee = await agencePayee();
    await store.majStatut(impayee.sub, 'en_retard', null);
    await enRetardDepuis(impayee.sub, 5);
    await store.finir(impayee.sub, 'impaye', new Date());
    expect((await store.aligner(impayee.t)).suspendues).toEqual([]);
    await enRetardDepuis(impayee.sub, 15);
    expect((await store.aligner(impayee.t)).suspendues).toHaveLength(1);
    // Stripe dit aussi « annulé » celui qu'il abandonne : en retard, la fin reste celle d'un impayé.
    const annulee = await agencePayee();
    await store.majStatut(annulee.sub, 'en_retard', null);
    await store.finir(annulee.sub, 'resiliation', new Date());
    expect((await store.aligner(annulee.t)).suspendues).toEqual([]);
    const partie = await agencePayee();
    await store.finir(partie.sub, 'resiliation', new Date());
    expect((await store.aligner(partie.t)).suspendues).toHaveLength(1);
    // Un nouvel abonnement la rouvre.
    await payer(partie.t);
    expect((await store.aligner(partie.t)).reprises).toHaveLength(1);
  });

  it('🔴 une agence ouverte dans /ops, sans abonnement, n’est jamais suspendue ; celle que nous suspendons, jamais rouverte', async () => {
    const t = await espace('Agence de test');
    await store.ouvrir(t);
    expect(await store.aligner(t)).toEqual({ suspendues: [], reprises: [] });
    const { t: payee } = await agencePayee();
    await pool.query(`update agences set suspendue_le = now(), suspendue_par = 'ops' where tenant_id = $1`, [payee]);
    expect(await store.aligner(payee)).toEqual({ suspendues: [], reprises: [] });
    const c = await new PgAgencesStore(pool).contexte(payee, null);
    expect(c?.agence.suspendueParPaiement).toBe(false);
  });

  it('🔴 un échec de paiement arrivé après le règlement de la même période est ignoré', async () => {
    const { sub } = await agencePayee();
    const fin = new Date('2027-02-01T00:00:00Z');
    await store.majStatut(sub, 'actif', fin);
    expect(await store.majStatut(sub, 'en_retard', null, fin)).toBeNull();
    expect((await store.deLEspace((await store.majStatut(sub, 'actif', null))!.tenantId))?.statut).toBe('actif');
  });

  const histoire = async (t: string, periode = {}) => (await historiqueDeLAgence(pool, t, periode)).entries;
  /** L'historique se lit à la milliseconde : deux gestes tombés dans la même n'ont pas d'ordre. Le sien se juge plus bas, sur des dates posées. */
  const sansOrdre = (lignes: unknown[]): string[] => lignes.map((l) => JSON.stringify(l)).sort();

  it('🔴 chaque changement laisse UNE ligne à l’historique de l’agence, avec son client, et un événement rejoué, aucune', async () => {
    const { t, sub, agence } = await agencePayee();
    const marie = await client(agence, 'pro', 'relie');
    const fin = new Date('2027-02-01T10:00:00Z');
    const deMarie = await payer(t, vend(marie, 'solo', true));
    for (const _ of [1, 2]) await store.enregistrer({ tenantId: t, abonnementId: deMarie, livemode: true, vendu: vend(marie, 'solo', true), periodeFin: null, finPrevueLe: null });
    const pro = vend(marie, 'pro', true);
    for (const _ of [1, 2]) {
      await store.noter(deMarie, { vendu: pro, finPrevueLe: null });
      await store.facturePayee(t, { id: `in_${suffixe}`, centimes: 5_880, objet: 'client', clientId: marie, formule: 'pro' });
      await store.majStatut(deMarie, 'actif', null);
    }
    for (const _ of [1, 2]) await store.noter(deMarie, { vendu: pro, finPrevueLe: fin });
    for (const _ of [1, 2]) await store.noter(deMarie, { vendu: pro, finPrevueLe: null });
    for (const _ of [1, 2]) await store.majStatut(deMarie, 'en_retard', null);
    for (const x of [sub, deMarie]) await enRetardDepuis(x, 15);
    for (const _ of [1, 2]) await store.aligner(t);
    await store.majStatut(deMarie, 'actif', null);
    for (const _ of [1, 2]) await store.aligner(t);
    for (const _ of [1, 2]) await store.finir(deMarie, 'resiliation', new Date());
    for (const _ of [1, 2]) await store.finir(sub, 'resiliation', new Date());
    await store.aligner(t);
    const lues = await histoire(t);
    const M = { id: marie, nom: 'Client' };
    expect(sansOrdre(lues.map((l) => [l.action, l.client]))).toEqual(sansOrdre([
      ['agence.carte_enregistree', null], ['agence.abonnement_pris', M], ['agence.abonnement_change', M], ['agence.facture_payee', M], ['agence.resiliation_prevue', M],
      ['agence.resiliation_retiree', M], ['agence.paiement_refuse', M], ['agence.suspendue', null], ['agence.rouverte', null], ['agence.abonnement_fini', M],
      ['agence.abonnement_fini', null], ['agence.suspendue', null],
    ]));
    const de = (action: string) => lues.find((l) => l.action === action && l.client !== null)!.detail;
    expect(de('agence.abonnement_pris')).toEqual({ objet: 'client', formule: 'solo', centimes: 1_500 });
    expect(de('agence.abonnement_change')).toEqual({ objet: 'client', formule: 'pro', centimes: 4_900, centimesAvant: 1_500 });
    expect(de('agence.facture_payee')).toEqual({ centimes: 5_880, objet: 'client', clientId: marie, formule: 'pro' });
    expect(new Date(String(de('agence.resiliation_prevue').le))).toEqual(fin);
    expect(de('agence.abonnement_fini')).toEqual({ objet: 'client', formule: 'pro', raison: 'resiliation' });
  });

  it('🔴 l’historique réunit l’agence, les numéros de ses clients et son Crédit IA ; jamais ceux d’une autre, ni l’adresse de notre équipe', async () => {
    const { t, agence } = await agencePayee();
    const autre = await agencePayee();
    const [marie, chezLAutre] = [await client(agence, 'solo', 'relie'), await client(autre.agence, 'pro', 'relie')];
    const noter = (tenant: string, action: string, cible: string, canal: string, le: string) => pool.query(
      `insert into audit_log (tenant_id, action, target_kind, target_id, detail, canal, actor_email, at) values ($1, $2, 'tenant', $3, '{"wabaId":"w"}', $4, $5, $6)`,
      [tenant, action, cible, canal, `${canal}@itest.test`, le],
    );
    await noter(t, 'agence.client_cree', marie, 'console', '2026-12-01T10:00:00Z');
    await noter(marie, 'numero.connecte', marie, 'console', '2026-12-02T10:00:00Z');
    await noter(marie, 'contact.created', marie, 'console', '2026-12-02T11:00:00Z');
    await noter(t, 'ops.agence_reglee', t, 'ops', '2026-12-03T10:00:00Z');
    await noter(chezLAutre, 'numero.connecte', chezLAutre, 'console', '2026-12-04T10:00:00Z');
    await pool.query(`insert into agent_credit_mouvements (tenant_id, delta_micro_eur, raison, at) values ($1, 20000000, 'achat', '2026-12-05T10:00:00Z'), ($1, -5000, 'conso', '2026-12-05T11:00:00Z')`, [t]);
    const decembre = { depuis: new Date('2026-12-01T00:00:00Z'), jusqua: new Date('2026-12-06T00:00:00Z') };
    const nom = { id: marie, nom: 'Client' };
    expect((await histoire(t, decembre)).map(({ id: _id, at: _at, ...l }) => l)).toEqual([
      { action: 'credit.achat', client: null, detail: {}, microEur: 20_000_000, par: null },
      { action: 'ops.agence_reglee', client: null, detail: { wabaId: 'w' }, microEur: null, par: null },
      { action: 'numero.connecte', client: nom, detail: {}, microEur: null, par: 'console@itest.test' },
      { action: 'agence.client_cree', client: nom, detail: { wabaId: 'w' }, microEur: null, par: 'console@itest.test' },
    ]);
    // La page suivante repart après la dernière ligne lue ; un espace qui n'est pas une agence n'a pas d'historique.
    const lues = await histoire(t, decembre);
    expect((await histoire(t, { ...decembre, avant: { at: lues[1]!.at, id: lues[1]!.id } })).map((l) => l.action)).toEqual(['numero.connecte', 'agence.client_cree']);
    expect(await histoire(marie)).toEqual([]);
  });

  it('🔴 une option prise vaut tout de suite et se paie ; arrêtée, elle vaut jusqu’à la fin de son mois ; suspendue, l’agence n’en a plus', async () => {
    const { t, agence } = await agencePayee();
    const m = await client(agence, 'pro', null);
    const lu = async () => {
      const [a, c] = await Promise.all([new PgOffresStore(pool).offreDe(t), new PgOffresStore(pool).offreDe(m)]);
      return [a.agence?.role === 'agence' && a.agence.supportPrioritaire, c.agence?.role === 'marchand' && c.agence.nomSousLeWidget];
    };
    expect(await lu()).toEqual([false, null]);
    // Prises dans le désordre, rangées dans celui de la liste.
    expect([await store.choisirOption(t, 'widget', true), await store.choisirOption(t, 'support', true), await store.choisirOption(t, 'support', true)]).toEqual([true, true, false]);
    expect(await lu()).toEqual([true, 'Agence Paul']);
    expect(await voulus(t)).toEqual([{ objet: 'support' }, { objet: 'widget' }]);
    const [, duWidget] = [await payer(t, { objet: 'support' }), await payer(t, { objet: 'widget' })];
    expect(await store.choisirOption(t, 'widget', false)).toBe(true);
    expect(await voulus(t)).toEqual([{ objet: 'support' }]);
    expect(await lu()).toEqual([true, 'Agence Paul']);
    await store.finir(duWidget, 'resiliation', new Date());
    expect(await lu()).toEqual([true, null]);
    await pool.query('update agences set suspendue_le = now() where id = $1', [agence]);
    expect(await lu()).toEqual([false, null]);
    expect(await store.choisirOption(t, 'widget', true)).toBe(false);
  });

  it('🔴 la carte résiliée emporte les options : une carte reposée plus tard ne les facture pas ; une option finie n’en emporte aucune', async () => {
    const { t, sub } = await agencePayee();
    for (const o of ['support', 'widget'] as const) await store.choisirOption(t, o, true);
    await store.finir(await payer(t, { objet: 'widget' }), 'resiliation', new Date());
    expect((await compte(t)).options).toEqual(['support', 'widget']);
    await store.finir(sub, 'resiliation', new Date());
    await payer(t);
    await store.aligner(t);
    expect(await voulus(t)).toEqual([]);
  });

  it('🔴 la ligne de crédit : en Pro seulement, payée une fois le numéro dessus, gardée jusqu’à la fin de SON mois, et la formule ne descend pas dessous', async () => {
    const { t, agence } = await agencePayee();
    const agences = new PgAgencesStore(pool);
    const marie = await client(agence, 'solo', null);
    const lignes = async () => (await voulus(t)).filter((v) => v.objet === 'ligne');
    expect(await agences.choisirLigne(agence, marie, true)).toBe('pas_pro');
    await agences.changerFormule(agence, marie, 'pro');
    expect(await agences.choisirLigne(agence, marie, true)).toEqual({ change: true, jusquAu: null });
    expect(await agences.choisirLigne(agence, marie, true)).toEqual({ change: false, jusquAu: null });
    expect(await agences.changerFormule(agence, marie, 'solo')).toBe('ligne');
    // Sans numéro, rien ne se paie : elle s'arrête tout de suite.
    expect(await lignes()).toEqual([]);
    expect(await agences.choisirLigne(agence, marie, false)).toEqual({ change: true, jusquAu: null });
    await agences.choisirLigne(agence, marie, true);
    const pn = `pn0386${suffixe}`;
    await pool.query(`insert into waba (id, tenant_id, name) values ($1, $2, 'itest')`, [pn, marie]);
    await pool.query('insert into phone_numbers (id, tenant_id, waba_id) values ($1, $2, $1)', [pn, marie]);
    // Son numéro connecté avec sa carte chez Meta : la ligne ne lui sert pas, elle ne se paie pas et s'arrête sans rien devoir.
    expect(await voulus(t)).toEqual([vend(marie, 'pro', true)]);
    expect(await agences.choisirLigne(agence, marie, false)).toEqual({ change: true, jusquAu: null });
    await agences.choisirLigne(agence, marie, true);
    await poserLaLigne(marie);
    expect(await lignes()).toEqual([{ objet: 'ligne', clientId: marie }]);
    // Commencée il y a moins d'une heure, elle n'est pas encore facturée : arrêtée, elle ne doit rien.
    const sub = await payer(t, { objet: 'ligne', clientId: marie });
    expect(await agences.choisirLigne(agence, marie, false)).toEqual({ change: true, jusquAu: null });
    await agences.choisirLigne(agence, marie, true);
    // Son mois payé, puis arrêtée : elle court jusqu'à sa fin, et ne se renouvelle plus. Le mois du CLIENT n'y change rien.
    await payer(t, vend(marie, 'pro', true), new Date(Date.now() + 25 * 86_400_000));
    await store.majStatut(sub, 'actif', DANS_DIX_JOURS);
    expect(await agences.choisirLigne(agence, marie, false)).toEqual({ change: true, jusquAu: DANS_DIX_JOURS });
    expect(await lignes()).toEqual([]);
    expect(await agences.changerFormule(agence, marie, 'solo')).toBe('ligne');
    // Le mois fini chez Stripe, sa facture pas encore payée : le mois neuf est entamé, elle court jusqu'à son terme. De même le tout premier.
    for (const sql of [`periode_fin = now() - interval '20 minutes'`, `periode_fin = null, cree_le = now() - interval '70 minutes'`]) {
      await agences.choisirLigne(agence, marie, true);
      await pool.query(`update abonnements_agence set ${sql} where stripe_subscription_id = $1`, [sub]);
      const apres = (await agences.choisirLigne(agence, marie, false)) as { jusquAu: Date };
      expect(apres.jusquAu.getTime(), sql).toBeGreaterThan(Date.now() + 27 * 86_400_000);
    }
    expect(await agences.agenceDuClient(marie)).toEqual({ tenantId: t, client: 'Client' });
    expect(await agences.agenceDuClient(t)).toBeNull();
    // Le client d'une autre agence ne se prend pas.
    const { agence: autre } = await agencePayee();
    expect(await agences.choisirLigne(autre, marie, true)).toBe('inconnu');
  });

  it('🔴 la place d’une ligne vaut tant que l’agence la paie : finie ou suspendue, elle s’arrête ; reprise, elle repart', async () => {
    const { t, agence } = await agencePayee();
    const agences = new PgAgencesStore(pool);
    const options = new PgOptionsCreditStore(pool);
    const marie = await client(agence, 'pro', 'relie');
    const pn = (await pool.query<{ id: string }>('select id from phone_numbers where tenant_id = $1', [marie])).rows[0]!.id;
    const aAligner = async () => (await agences.lignesAAligner(1_000)).filter((l) => l.tenantId === marie);
    expect(await options.enCours(marie)).toBeNull();
    await agences.choisirLigne(agence, marie, true);
    expect(await options.enCours(marie)).toEqual({ places: 1, statut: 'actif' });
    expect(await options.vivante(marie)).toBeNull();
    const vue = async () => (await agences.marchands([agence])).get(agence)![0]!.ligne;
    expect(await vue()).toEqual({ etat: 'prise', jusquAu: null, numeroDessus: false });
    await pool.query(`insert into lignes_credit_whatsapp (tenant_id, phone_number_id, waba_id, origine, note) values ($1, $2, $2, 'option', 'itest')`, [marie, pn]);
    expect(await vue()).toEqual({ etat: 'prise', jusquAu: null, numeroDessus: true });
    expect(await aAligner()).toEqual([]);
    const jusqua = (sql: string) => pool.query(`update tenants set agence_ligne_jusqu_au = ${sql} where id = $1`, [marie]);
    await jusqua(`now() + interval '2 days'`);
    expect([(await vue()).etat, await aAligner()]).toEqual(['arretee', []]);
    await jusqua(`now() - interval '1 minute'`);
    expect([(await vue()).etat, await aAligner(), await options.enCours(marie)]).toEqual([null, [{ tenantId: marie, payee: false }], null]);
    await pool.query('update lignes_credit_whatsapp set arretee_le = now() where tenant_id = $1', [marie]);
    expect(await aAligner()).toEqual([]);
    await jusqua(`'infinity'`);
    expect(await aAligner()).toEqual([{ tenantId: marie, payee: true }]);
    await pool.query('update lignes_credit_whatsapp set arretee_le = null where tenant_id = $1', [marie]);
    await pool.query(`update agences set suspendue_le = now() where tenant_id = $1`, [t]);
    expect(await aAligner()).toEqual([{ tenantId: marie, payee: false }]);
  });

  it('🔴 l’historique porte la ligne d’un client et chacune de ses recharges, jamais ce que ses messages coûtent ni celles d’une autre agence', async () => {
    const { t, agence } = await agencePayee();
    const marie = await client(agence, 'pro', 'relie');
    const ailleurs = await client((await agencePayee()).agence, 'pro', 'relie');
    await pool.query(
      `insert into credit_whatsapp_mouvements (tenant_id, raison, delta_micro_eur, reference) values ($1, 'achat', 50000000, $2), ($1, 'regularisation', -90000, null), ($3, 'achat', 70000000, $4)`,
      [marie, `cs_itest_${suffixe}`, ailleurs, `cs_itest_autre_${suffixe}`],
    );
    const { entries } = await historiqueDeLAgence(pool, t, {});
    expect(entries.filter((l) => l.action.startsWith('ligne.')).map((l) => [l.action, l.client?.id, l.microEur])).toEqual([['ligne.achat', marie, 50_000_000]]);
  });

  it('🔴 le montant tracé est celui de la grille, pour tout ce qui se vend', async () => {
    const { t, agence } = await agencePayee();
    const tout: Vendu[] = [{ objet: 'support' }, { objet: 'widget' }];
    for (const formule of ['solo', 'pro'] as const) for (const premier of [true, false]) tout.push(vend(await client(agence, formule, 'relie'), formule, premier));
    tout.push({ objet: 'ligne', clientId: await client(agence, 'pro', 'relie') });
    for (const vendu of tout) await payer(t, vendu);
    const traces = (await histoire(t)).filter((l) => l.action === 'agence.abonnement_pris').map((l) => [l.detail.objet, l.client?.id ?? null, l.detail.centimes]);
    expect(sansOrdre(traces)).toEqual(sansOrdre(tout.map((v) => [v.objet, 'clientId' in v ? v.clientId : null, prixCentimes(v)])));
  });
});
