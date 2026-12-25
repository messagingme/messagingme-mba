import { describe, expect, it } from 'vitest';
import { refusDevenirAgence, type DepsDevenirAgence } from '../src/agences/ouverture';
import { passerLesAgences } from '../src/agences/passe';
import {
  compteDeLAgence, coutDuChoix, gestesDuMois, microEurDe, prixCentimes, type ClientFacture, type EtatDuCompte, type GesteDuMois, type MoisPaye, type Vendu,
} from '../src/agences/prix';
import { creerAlerteCreditBas, creerAlertesAgence } from '../src/emails-produit/alertes';

/** LE CRÉDIT D'UNE AGENCE (0389) : ce qui se débite, ce qui s'arrête et ce que la page en dit. L'écriture : `tests/integration/agence-credit.integration.test.ts`. */
const JOUR = 86_400_000;
const le = (iso: string): Date => new Date(`${iso}T10:00:00Z`);
const client = (id: string, o: Partial<ClientFacture> = {}): ClientFacture => ({ id, nom: `Client ${id}`, formule: 'solo', depuis: le('2027-04-10'), ligne: false, sansCredit: false, ligneSansCredit: false, ...o });
const vend = (clientId: string, formule: 'solo' | 'pro' = 'solo', premier = false): Vendu => ({ objet: 'client', clientId, formule, premier });
const mois = (vendu: Vendu, depuis: string, jusquAu: string): MoisPaye => ({ id: JSON.stringify(vendu), vendu, nom: 'clientId' in vendu ? `Client ${vendu.clientId}` : null, depuis: le(depuis), payeJusquAu: le(jusquAu) });
const etat = (centimes: number, o: Partial<EtatDuCompte> = {}): EtatDuCompte => ({ tenantId: 't', suspendue: false, soldeMicroEur: microEurDe(centimes), options: [], clients: [], vivants: [], iaOuverte: false, ...o });
const dit = (g: GesteDuMois): string => {
  const v = g.type === 'finir' ? g.mois.vendu : g.vendu;
  return [g.type, v.objet, ...('clientId' in v ? [v.clientId] : []), ...(v.objet === 'client' ? [v.formule] : []), g.type === 'finir' ? g.raison : g.centimes].join(' ');
};
const gestes = (e: EtatDuCompte, quand: string): string[] => gestesDuMois(e, le(quand)).map(dit);

describe('ce qui se débite et s’arrête', () => {
  it('🔴 le premier client à 15 €, les suivants à 10 €, et rien tant que leur mois est payé', () => {
    const [a, b] = [client('a'), client('b', { depuis: le('2027-04-11') })];
    expect(gestes(etat(2_500, { clients: [b, a] }), '2027-04-12')).toEqual(['debiter client a solo 1500', 'debiter client b solo 1000']);
    const payes = [mois(vend('a', 'solo', true), '2027-04-12', '2027-05-12'), mois(vend('b'), '2027-04-12', '2027-05-12')];
    expect(gestes(etat(0, { clients: [a, b], vivants: payes }), '2027-05-11')).toEqual([]);
    expect(gestes(etat(9_999, { clients: [a, b], vivants: payes }), '2027-05-12')).toEqual(['debiter client a solo 1500', 'debiter client b solo 1000']);
  });

  it('🔴 14,99 € ne paient pas le premier client ; 15 € suffisent, et le second attend la recharge', () => {
    const clients = [client('a'), client('b', { depuis: le('2027-04-11') })];
    expect(gestes(etat(1_499, { clients: [client('a')] }), '2027-04-12')).toEqual(['manque client a solo 1500']);
    // Sans prix normal payé, aucun client ne passe à 10 € : deux clients à 10 € passeraient avec un crédit qui n'en couvre aucun à 15.
    expect(gestes(etat(1_499, { clients }), '2027-04-12')).toEqual(['manque client a solo 1500', 'manque client b solo 1500']);
    expect(gestes(etat(1_500, { clients }), '2027-04-12')).toEqual(['debiter client a solo 1500', 'manque client b solo 1000']);
  });

  it('🔴 à l’échéance sans crédit, le client s’arrête tout de suite ; il ne se redit pas, et reprend à la recharge pour un mois neuf', () => {
    const a = client('a');
    const paye = mois(vend('a', 'solo', true), '2027-04-10', '2027-05-10');
    expect(gestes(etat(1_000, { clients: [a], vivants: [paye] }), '2027-05-10')).toEqual(['finir client a solo credit']);
    const sans = { ...a, sansCredit: true };
    expect(gestes(etat(1_000, { clients: [sans] }), '2027-05-11')).toEqual([]);
    expect(gestes(etat(6_000, { clients: [sans] }), '2027-05-20')).toEqual(['debiter client a solo 1500']);
  });

  it('🔴 un mois entamé est dû : parti, il finit à sa date, sans rien rendre ; revenu avant, il ne paie pas deux fois', () => {
    const vivants = [mois(vend('a', 'pro', true), '2027-04-10', '2027-05-10')];
    expect(gestes(etat(9_000, { vivants }), '2027-05-09')).toEqual([]);
    expect(gestes(etat(9_000, { vivants, clients: [client('a', { formule: 'pro' })] }), '2027-05-09')).toEqual([]);
    expect(gestes(etat(9_000, { vivants }), '2027-05-10')).toEqual(['finir client a pro arret']);
  });

  it('🔴 de Solo à Pro, la différence des jours restants ; de Pro à Solo, rien avant la date, puis le prix de Solo', () => {
    const solo = [mois(vend('a', 'solo', true), '2027-04-10', '2027-05-10')];
    // 34 € de différence, quinze jours sur trente.
    expect(gestes(etat(9_000, { vivants: solo, clients: [client('a', { formule: 'pro' })] }), '2027-04-25')).toEqual(['monter client a pro 1700']);
    // Sans de quoi la payer, il garde le Solo qu'il a payé, et cela ne se dit qu'une fois.
    expect(gestes(etat(1_699, { vivants: solo, clients: [client('a', { formule: 'pro' })] }), '2027-04-25')).toEqual(['manque client a pro 1700']);
    expect(gestes(etat(1_699, { vivants: solo, clients: [client('a', { formule: 'pro', sansCredit: true })] }), '2027-04-25')).toEqual([]);
    const pro = [mois(vend('a', 'pro', true), '2027-04-10', '2027-05-10')];
    expect(gestes(etat(9_000, { vivants: pro, clients: [client('a')] }), '2027-04-25')).toEqual([]);
    expect(gestes(etat(9_000, { vivants: pro, clients: [client('a')] }), '2027-05-10')).toEqual(['debiter client a solo 1500']);
  });

  it('🔴 le prix normal reste au premier jusqu’à la fin de son mois ; parti, le prochain renouvelé le prend', () => {
    const vivants = [mois(vend('a', 'solo', true), '2027-04-10', '2027-05-10'), mois(vend('b'), '2027-04-05', '2027-05-05'), mois(vend('c'), '2027-04-20', '2027-05-20')];
    const clients = [client('b'), client('c')];
    expect(gestes(etat(9_000, { vivants, clients }), '2027-05-05')).toEqual(['debiter client b solo 1000']);
    expect(gestes(etat(9_000, { vivants: [vivants[0]!, vivants[2]!], clients: [client('c')] }), '2027-05-20')).toEqual(['finir client a solo arret', 'debiter client c solo 1500']);
  });

  it('🔴 crédit trop court pour tous : les formules d’abord, puis les lignes, puis les options ; ce qui passe encore passe', () => {
    const clients = [client('a', { formule: 'pro', ligne: true })];
    expect(gestes(etat(4_900, { clients, options: ['support', 'widget'] }), '2027-04-12')).toEqual(['debiter client a pro 4900', 'manque ligne a 2000', 'manque support 10000', 'manque widget 900']);
    expect(gestes(etat(7_800, { clients, options: ['support', 'widget'] }), '2027-04-12')).toEqual(['debiter client a pro 4900', 'debiter ligne a 2000', 'manque support 10000', 'debiter widget 900']);
    // Le client en Free, sa ligne ne se paie pas.
    expect(gestes(etat(2_000, { clients }), '2027-04-12')).toEqual(['manque client a pro 4900']);
  });

  it('🔴 suspendue par nous, l’agence ne se débite plus de rien ; ce qui était payé finit à sa date', () => {
    const o = { suspendue: true, clients: [client('a')], options: ['support' as const], vivants: [mois(vend('a', 'solo', true), '2027-04-10', '2027-05-10')] };
    expect(gestes(etat(99_000, o), '2027-04-20')).toEqual([]);
    expect(gestes(etat(99_000, o), '2027-05-10')).toEqual(['finir client a solo arret']);
  });

  it('🔴 deux cents jours au hasard : jamais sous zéro, que des mois entiers, un seul prix normal, et personne servi sans payer', () => {
    let graine = 7;
    const hasard = (n: number): number => { graine = (graine * 48_271) % 2_147_483_647; return graine % n; };
    const e = etat(8_000);
    let debite = 0;
    let recharge = 8_000;
    for (let j = 0; j < 200; j++) {
      const maintenant = new Date(le('2027-01-01').getTime() + j * JOUR);
      if (hasard(3) === 0 && e.clients.length < 8) e.clients.push(client(`c${j}`, { depuis: maintenant, formule: hasard(2) === 0 ? 'solo' : 'pro', ligne: hasard(3) === 0 }));
      if (hasard(6) === 0) e.clients.splice(hasard(8), 1);
      const change = e.clients[hasard(12)];
      if (change) Object.assign(change, { formule: change.formule === 'solo' ? 'pro' : 'solo', sansCredit: false });
      if (hasard(10) === 0) e.options = e.options.length === 0 ? ['widget'] : [];
      if (hasard(8) === 0) { e.soldeMicroEur += microEurDe(10_000); recharge += 10_000; }
      for (const g of gestesDuMois(e, maintenant)) {
        const v = g.type === 'finir' ? g.mois.vendu : g.vendu;
        const c = 'clientId' in v ? e.clients.find((x) => x.id === v.clientId) : undefined;
        if (g.type === 'finir') { expect(g.mois.payeJusquAu.getTime()).toBeLessThanOrEqual(maintenant.getTime()); e.vivants = e.vivants.filter((m) => m !== g.mois); }
        if (g.type === 'manque' || (g.type === 'finir' && g.raison === 'credit')) {
          if (v.objet === 'client') c!.sansCredit = true; else if (v.objet === 'ligne') c!.ligneSansCredit = true; else e.options = [];
          continue;
        }
        if (g.type === 'finir') continue;
        e.soldeMicroEur -= microEurDe(g.centimes);
        debite += g.centimes;
        if (g.type === 'monter') { g.mois.vendu = g.vendu; c!.sansCredit = false; continue; }
        expect(g.centimes).toBe(prixCentimes(g.vendu));
        if (g.mois !== null) expect(g.mois.payeJusquAu.getTime()).toBeLessThanOrEqual(maintenant.getTime());
        e.vivants = [...e.vivants.filter((m) => m !== g.mois), { id: `${j}${dit(g)}`, vendu: g.vendu, nom: null, depuis: maintenant, payeJusquAu: new Date(maintenant.getTime() + 30 * JOUR) }];
        if (v.objet === 'client') c!.sansCredit = false; else if (v.objet === 'ligne') c!.ligneSansCredit = false;
      }
      expect(e.soldeMicroEur).toBe(microEurDe(recharge - debite));
      expect(e.soldeMicroEur).toBeGreaterThanOrEqual(0);
      expect(e.vivants.filter(({ vendu: v }) => v.objet === 'client' && v.premier).length).toBeLessThanOrEqual(1);
      for (const c of e.clients) expect(c.sansCredit || e.vivants.some(({ vendu: v }) => v.objet === 'client' && v.clientId === c.id), `jour ${j}, ${c.id}`).toBe(true);
      // Rejoué tout de suite, il n'y a plus rien à faire : deux passages ne débitent pas deux fois.
      expect(gestesDuMois(e, maintenant).map(dit)).toEqual([]);
    }
    expect(debite).toBeGreaterThan(50_000);
  });
});

describe('ce que coûte un choix', () => {
  const vivants = [mois(vend('a', 'solo', true), '2027-04-10', '2027-05-10')];
  it.each<[string, MoisPaye[], string | null, 'solo' | 'pro', number]>([
    ['un premier client à créer', [], null, 'solo', 1_500],
    ['un suivant à créer', vivants, null, 'pro', 3_000],
    ['un client dont le mois court', vivants, 'a', 'solo', 0],
    ['le même, de Solo à Pro à mi-mois', vivants, 'a', 'pro', 1_700],
    ['un client parti en Free, son mois fini', [mois(vend('a', 'solo', true), '2027-03-10', '2027-04-10')], 'a', 'pro', 4_900],
  ])('%s', (_nom, m, id, formule, centimes) => {
    expect(coutDuChoix({ vivants: m }, id, formule, le('2027-04-25'))).toBe(centimes);
  });
});

describe('ce que la page « Facturation » montre', () => {
  const vivants = [mois(vend('a', 'solo', true), '2027-04-10', '2027-05-10'), mois(vend('b', 'pro'), '2027-04-20', '2027-05-20')];

  it('🔴 le crédit, chaque chose à son prix et à sa date, le total d’un mois, et le jour que le crédit ne couvre pas', () => {
    const c = compteDeLAgence(etat(2_000, { clients: [client('a'), client('b', { formule: 'pro' })], options: ['widget'], vivants: [...vivants, mois({ objet: 'widget' }, '2027-04-15', '2027-05-15')] }));
    expect(c.lignes.map((l) => [l.objet, l.clientId, l.centimes, l.payeJusquAu?.toISOString().slice(0, 10), l.arretee])).toEqual([
      ['client', 'a', 1_500, '2027-05-10', false], ['client', 'b', 3_000, '2027-05-20', false], ['widget', null, 900, '2027-05-15', false],
    ]);
    // 20 € paient le 10 mai (15 €), pas le 15 (9 € de plus) : il manque 34 € pour les trois.
    expect([c.soldeMicroEur, c.totalCentimes, c.manque]).toEqual([20_000_000, 5_400, { le: le('2027-05-15'), centimes: 3_400 }]);
    expect(compteDeLAgence(etat(5_400, { clients: [client('a'), client('b', { formule: 'pro' })], vivants })).manque).toBeNull();
  });

  it('🔴 un client qui part reste écrit à 0 € jusqu’à sa date, et le total compte déjà le prochain renouvelé au prix normal', () => {
    const c = compteDeLAgence(etat(0, { clients: [client('b', { formule: 'pro' })], vivants }));
    expect(c.lignes.map((l) => [l.clientId, l.premier, l.centimes, l.arretee])).toEqual([['b', true, 4_900, false], ['a', true, 0, true]]);
    expect(c.totalCentimes).toBe(4_900);
  });

  it('🔴 un client que le crédit ne paie plus se dit, avec ce qu’il coûtera à la recharge', () => {
    const c = compteDeLAgence(etat(500, { clients: [client('a', { sansCredit: true })] }));
    expect(c.lignes).toEqual([{ objet: 'client', clientId: 'a', nom: 'Client a', formule: 'solo', premier: true, centimes: 1_500, payeJusquAu: null, arretee: false, sansCredit: true }]);
    expect(c.manque).toBeNull();
  });
});

describe('la passe et ses e-mails', () => {
  const monter = (etats: EtatDuCompte[], apres: EtatDuCompte | null = null) => {
    const vus: string[] = [];
    const d = {
      comptes: {
        tous: async () => etats, compte: async () => apres,
        regler: async (t: string) => { vus.push(`regler ${t}`); if (t === 'casse') throw new Error('verrou'); return [{} as GesteDuMois]; },
      },
      alertes: {
        creditBientot: async (t: string, m: { le: Date; centimes: number }, jours: number) => { vus.push(`bientot ${t} ${m.centimes} J-${jours}`); },
        clientsEnFree: async (t: string, c: ReadonlyArray<{ nom: string }>) => { vus.push(`free ${t} ${c.map((x) => x.nom).join('+')}`); },
        iaBientotArretee: async (t: string, solde: number) => { vus.push(`ia ${t} ${solde}`); },
      },
    };
    return { d, vus };
  };
  const paye = (o: Partial<EtatDuCompte> = {}) => etat(0, { clients: [client('a')], vivants: [mois(vend('a', 'solo', true), '2027-04-10', '2027-05-10')], ...o });

  it('🔴 sept jours avant, puis la veille ; plus tôt, ou un crédit qui suffit, rien', async () => {
    for (const [quand, e, attendu] of [
      ['2027-05-02', paye(), []], ['2027-05-03', paye(), ['bientot t 1500 J-7']], ['2027-05-09', paye(), ['bientot t 1500 J-1']],
      ['2027-05-09', paye({ soldeMicroEur: microEurDe(1_500) }), []], ['2027-05-09', paye({ suspendue: true }), []],
    ] as const) {
      const { d, vus } = monter([e]);
      await passerLesAgences(d, true, le(quand));
      expect(vus, quand).toEqual(attendu);
    }
  });

  it('🔴 le mois d’un client vide le crédit : l’IA de tous va s’arrêter, et cela se dit ; sans IA ouverte, ou avec de quoi répondre, rien', async () => {
    const loin = { vivants: [mois(vend('a', 'solo', true), '2027-05-01', '2027-06-01')] };
    for (const [o, attendu] of [
      [{ iaOuverte: true }, ['ia t 0']], [{}, []], [{ iaOuverte: true, soldeMicroEur: 500_000 }, []], [{ iaOuverte: true, suspendue: true }, []],
    ] as const) {
      const { d, vus } = monter([paye({ ...loin, ...o })]);
      await passerLesAgences(d, true, le('2027-05-10'));
      expect(vus, JSON.stringify(o)).toEqual(attendu);
    }
  });

  it('🔴 une agence où rien ne change ne prend aucun verrou ; l’échec d’une autre n’arrête pas la suite ; un client passé en Free se dit aussitôt', async () => {
    const { d, vus } = monter([paye({ tenantId: 'calme' }), { ...paye(), tenantId: 'casse', clients: [client('z')] }, { ...paye(), tenantId: 't' }], paye({ clients: [client('a', { sansCredit: true })], vivants: [] }));
    expect(await passerLesAgences({ ...d, comptes: { ...d.comptes, tous: async () => [paye({ tenantId: 'calme', soldeMicroEur: microEurDe(1_500), vivants: [mois(vend('a', 'solo', true), '2027-05-01', '2027-06-01')] }), ...(await d.comptes.tous()).slice(1)] } }, false, le('2027-05-10'))).toBe(1);
    expect(vus).toEqual(['regler casse', 'regler t', 'free t Client a']);
  });

  it('🔴 un e-mail par recharge : la suivante réarme, une liste changée aussi, dans n’importe quel ordre', async () => {
    const partis: Array<{ cle: string; occasion: string; valeurs: Record<string, string> }> = [];
    let recharge: string | null = null;
    const emettre = (async (e: { cle: string; occasion: string; valeurs: Record<string, string> }) => { partis.push(e); }) as never;
    const dernierCreditRecu = async () => recharge;
    const creditBas = creerAlerteCreditBas({ emettre, dernierCreditRecu, pageCredit: 'https://console.test/parametres/credit' });
    const a = creerAlertesAgence({ emettre, dernierCreditRecu, creditBas, pageAgence: 'https://console.test/agence' });
    const manque = { le: le('2027-05-10'), centimes: 1_550 };
    await a.creditBientot('t', manque, 7);
    await a.creditBientot('t', manque, 1);
    recharge = 'm1';
    await a.creditBientot('t', manque, 7);
    expect(partis.map((p) => p.occasion)).toEqual(['recharge:aucun:7:2027-05', 'recharge:aucun:1:2027-05', 'recharge:m1:7:2027-05']);
    expect(partis[0]!.valeurs).toEqual({ manque: '15500000', date_echeance: '2027-05-10T10:00:00.000Z', lien_agence: 'https://console.test/agence' });
    const [m, z] = [{ id: 'm', nom: 'Marie' }, { id: 'z', nom: 'Zoé' }];
    for (const c of [[m, z], [z, m], [m]]) await a.clientsEnFree('t', c);
    const [un, deux, trois] = partis.slice(3).map((p) => p.occasion);
    expect([un === deux, un === trois, partis[3]!.valeurs.clients]).toEqual([true, false, 'Marie, Zoé']);
    // La même occasion que le débit d'un tour d'IA : une seule des deux part.
    await a.iaBientotArretee('t', 0);
    await creditBas.surDebit('t', 600_000, 400_000);
    expect(partis.slice(-2).map((p) => [p.cle, p.occasion])).toEqual([['credit_bas', 'recharge:m1'], ['credit_bas', 'recharge:m1']]);
  });
});

describe('devenir une agence', () => {
  const deps = (o: Partial<DepsDevenirAgence> = {}): DepsDevenirAgence => ({ offreDe: async () => ({ offre: 'base', agence: null }), aUnNumero: async () => false, suspendue: async () => false, ...o });
  const agence = { offreDe: async () => ({ offre: 'pro' as const, agence: { role: 'agence' as const } }), aUnNumero: async () => true };

  it.each<[string, Partial<DepsDevenirAgence>, string | null]>([
    ['un espace neuf', {}, null],
    ['une agence déjà ouverte', agence, null],
    ['un espace qui a sa formule', { offreDe: async () => ({ offre: 'pro', agence: null }) }, 'espace_occupe'],
    ['un espace qui a son numéro', { aUnNumero: async () => true }, 'espace_occupe'],
    ['l’espace du client d’une agence', { offreDe: async () => ({ offre: 'pro', agence: { role: 'marchand' } }) }, 'espace_marchand'],
    ['une agence que nous avons suspendue', { ...agence, suspendue: async () => true }, 'agence_suspendue'],
    ['une Entreprise', { offreDe: async () => ({ offre: 'entreprise', agence: null }) }, 'offre_manuelle'],
  ])('🔴 %s', async (_nom, o, code) => {
    expect((await refusDevenirAgence(deps(o), 't'))?.details?.code ?? null).toBe(code);
  });
});
