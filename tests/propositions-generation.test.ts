import { describe, it, expect, beforeEach } from 'vitest';
import type { EntrepriseAnnuaire } from '../src/propositions/annuaire';
import { PanneExterne } from '../src/propositions/appel-externe';
import { DevisDesPages } from '../src/propositions/generation';
import { Pennylane } from '../src/propositions/pennylane';
import { accorderHypotheses, calculer } from '../web/lib/partage/proposition';
import { FauxPennylane, JETON } from './pennylane-faux';
import { PropositionsEnMemoire, reglagesInventes } from './propositions-fausses';
import { verrousEnMemoire } from './verrous';

/**
 * LE DEVIS D'UNE PAGE, contre une comptabilité en mémoire : jamais deux devis pour une page, jamais un devis accepté qui bouge,
 * jamais un devis annoncé à jour qui ne l'est pas.
 */
const SIREN = '732829320';
let faux: FauxPennylane;
let store: PropositionsEnMemoire;
let verrous: ReturnType<typeof verrousEnMemoire>;
let devis: DevisDesPages;
let annuaire: (siren: string) => Promise<EntrepriseAnnuaire | null>;
let lectures: string[];
let attentes: number[];
let instant: number;
let id: string;

beforeEach(async () => {
  faux = new FauxPennylane();
  store = new PropositionsEnMemoire();
  verrous = verrousEnMemoire();
  lectures = []; attentes = [];
  instant = new Date('2027-01-15T11:00:00Z').getTime();
  annuaire = async (siren) => ({ siren, nom: 'EXEMPLE SA', adresse: '1 rue du Test', codePostal: '75001', ville: 'PARIS' });
  devis = new DevisDesPages({
    store, verrous, comptabilite: { api: new Pennylane(JETON, faux.fetch), codeEquipe: 'Code-Invente' },
    annuaire: (siren) => { lectures.push(siren); return annuaire(siren); },
    maintenant: () => new Date(instant), attendre: async (ms) => { attentes.push(ms); },
  });
  const page = await store.creer({ nom: 'exemple', entreprise: 'Exemple SA', siren: SIREN, site: null, reglages: reglagesInventes() }, 'a@exemple.fr');
  if (page === 'adresse_prise') throw new Error('impossible');
  id = page.id;
  await store.mettreEnLigne(id, 1, 'chiffré', 'a@exemple.fr');
});

const page = async () => (await store.lire(id))!;
const enregistrer = async (champs: Partial<Awaited<ReturnType<typeof page>>>) => {
  const p = await page();
  await store.enregistrer(id, p.version, { nom: p.nom, entreprise: p.entreprise, siren: p.siren, site: p.site, reglages: p.reglages, ...champs }, 'b@exemple.fr');
};
const prixDeLicence = (euros: number) => { const r = reglagesInventes(); r.licence.prixMensuelMicroEur = euros * 1e6; return r; };
const totalPour = (reglages = reglagesInventes(), touche: unknown = {}) => calculer(reglages, accorderHypotheses(reglages, touche)).totalMicroEur;
const DIX_UTILISATEURS = { utilisateurs: 10 };

describe('générer le devis', () => {
  it('le premier : le client se crée depuis l’annuaire, et le devis dit le total de la page', async () => {
    const r = await devis.generer(id, DIX_UTILISATEURS);
    expect(r.issue).toBe('ok');
    expect(faux.clients).toMatchObject([{ name: 'EXEMPLE SA', reg_no: SIREN }]);
    expect(faux.devis).toHaveLength(1);
    expect(await page()).toMatchObject({
      devis: { id: String(faux.devis[0]!.id), numero: 'D-2027-001', statut: 'en_attente', montantMicroEur: totalPour(undefined, DIX_UTILISATEURS), ecritLe: '2027-01-15T11:00:00.000Z' },
      devisAJour: true, anciensDevis: [], hypotheses: DIX_UTILISATEURS,
    });
    expect(faux.montant(faux.devis[0]!) * 1e6).toBe(totalPour(undefined, DIX_UTILISATEURS));
  });

  it('🔴 une catégorie de messages à zéro n’empêche pas le devis : la comptabilité refuse une quantité nulle', async () => {
    const tousAZero = { cas: { promo: { volumeAnnuel: 0 }, suivi: { volumeAnnuel: 0 } } };
    expect((await devis.generer(id, tousAZero)).issue).toBe('ok');
    expect((await devis.generer(id, { cas: { promo: { volumeAnnuel: 0 } } })).issue).toBe('ok');
    expect((await devis.generer(id, tousAZero)).issue).toBe('ok');
    expect((await page()).devis).toMatchObject({ numero: 'D-2027-001', montantMicroEur: totalPour(undefined, tousAZero) });
  });

  it('le suivant réécrit le même, au même numéro', async () => {
    await devis.generer(id, DIX_UTILISATEURS);
    await devis.generer(id, { heuresCsm: 8 });
    expect(faux.devis).toHaveLength(1);
    expect(faux.devis[0]!.versions).toBe(2);
    expect(await page()).toMatchObject({ devis: { numero: 'D-2027-001', montantMicroEur: totalPour(undefined, { heuresCsm: 8 }) }, hypotheses: { heuresCsm: 8 } });
  });

  it('ne garde que ce que le client a bougé, dans ses bornes, et n’a que faire du reste', async () => {
    await devis.generer(id, { utilisateurs: 3, dureeTotale: 99, cas: { promo: { reponse: 10, echanges: 5 }, disparu: { reponse: 2 } }, prix: 1 });
    expect((await page()).hypotheses).toEqual({ dureeTotale: 24, cas: { promo: { echanges: 5 } } });
  });

  it('la version de la page ne bouge pas : l’éditeur ouvert dans `/ops` n’a rien perdu', async () => {
    await devis.generer(id, {});
    expect((await page()).version).toBe(2);
  });

  it('un client de la comptabilité qui a déjà ce SIREN est repris, sans passer par l’annuaire', async () => {
    const connu = faux.client({ reg_no: SIREN });
    await devis.generer(id, {});
    expect(faux.clients).toHaveLength(1);
    expect(faux.devis[0]!.client).toBe(connu.id);
    expect(lectures).toEqual([]);
  });

  it('🔴 un SIREN introuvable ne crée rien', async () => {
    annuaire = async () => null;
    expect((await devis.generer(id, {})).issue).toBe('siren_introuvable');
    expect([faux.clients, faux.devis]).toEqual([[], []]);
    expect((await page()).devis).toBeNull();
  });

  it('🔴 deux demandes en même temps ne font qu’un devis', async () => {
    const issues = (await Promise.all([devis.generer(id, {}), devis.generer(id, {})])).map((r) => r.issue);
    expect(issues.sort()).toEqual(['en_cours', 'ok']);
    expect(faux.devis).toHaveLength(1);
  });

  it('🔴 une création dont la réponse se perd se retrouve : toujours un seul devis', async () => {
    faux.reponsePerdue = 'POST /quotes';
    expect((await devis.generer(id, {})).issue).toBe('panne');
    expect((await page()).devis).toBeNull();
    expect(faux.devis).toHaveLength(1);
    expect((await devis.generer(id, DIX_UTILISATEURS)).issue).toBe('ok');
    expect(faux.devis).toHaveLength(1);
    expect((await page()).devis).toMatchObject({ numero: 'D-2027-001', montantMicroEur: totalPour(undefined, DIX_UTILISATEURS) });
  });

  it('🔴 une réécriture dont la réponse se perd ne passe pas pour à jour : le PDF a peut-être changé', async () => {
    await devis.generer(id, {});
    faux.reponsePerdue = 'PUT /quotes/:id';
    expect((await devis.generer(id, DIX_UTILISATEURS)).issue).toBe('panne');
    expect(await page()).toMatchObject({ devisAJour: false, hypotheses: {} });
    expect((await devis.generer(id, DIX_UTILISATEURS)).issue).toBe('ok');
    expect(await page()).toMatchObject({ devisAJour: true, hypotheses: DIX_UTILISATEURS });
  });

  it('une panne avant d’écrire laisse le devis d’avant intact, et à jour', async () => {
    await devis.generer(id, {});
    faux.panne = { geste: 'GET /quotes/:id/invoice_lines', statut: 500 };
    expect((await devis.generer(id, DIX_UTILISATEURS)).issue).toBe('panne');
    expect(await page()).toMatchObject({ devisAJour: true, hypotheses: {}, devis: { montantMicroEur: totalPour() } });
  });

  it.each([
    ['refusé', 'refuse', () => { faux.devis[0]!.statut = 'denied'; }],
    ['expiré', 'expire', () => { faux.devis[0]!.statut = 'expired'; }],
    ['archivé', 'archive', () => { faux.devis[0]!.archive = true; }],
    ['supprimé', 'supprime', () => { faux.devis.length = 0; }],
  ])('un devis %s ne se touche plus : un neuf naît, et la page garde la trace de l’ancien', async (_quoi, statut, tuer) => {
    await devis.generer(id, {});
    const { devis: ancien } = await page();
    tuer();
    expect((await devis.generer(id, DIX_UTILISATEURS)).issue).toBe('ok');
    const p = await page();
    expect(p.anciensDevis).toEqual([{ ...ancien, statut }]);
    expect(p.devis!.id).not.toBe(ancien!.id);
    expect(p.devis!.montantMicroEur).toBe(totalPour(undefined, DIX_UTILISATEURS));
  });

  it.each([
    ['accepté', 'accepted', 'accepte', false], ['facturé', 'invoiced', 'facture', false],
    ['accepté puis archivé', 'accepted', 'accepte', true], ['facturé puis archivé', 'invoiced', 'facture', true],
  ])('🔴 un devis %s ne bouge plus jamais', async (_quoi, chezEux, statut, archive) => {
    await devis.generer(id, {});
    faux.devis[0]!.statut = chezEux;
    faux.devis[0]!.archive = archive;
    expect((await devis.generer(id, DIX_UTILISATEURS)).issue).toBe('ferme');
    expect(faux.devis).toHaveLength(1);
    expect(faux.devis[0]!.versions).toBe(1);
    expect(await page()).toMatchObject({ devis: { numero: 'D-2027-001', statut, montantMicroEur: totalPour() }, hypotheses: {}, devisAJour: true });
  });

  it('🔴 réécrit sans qu’on le sache, puis accepté : la page prend le montant de Pennylane, celui du PDF', async () => {
    const total = totalPour(undefined, DIX_UTILISATEURS);
    await devis.generer(id, {});
    faux.reponsePerdue = 'PUT /quotes/:id';
    expect((await devis.generer(id, DIX_UTILISATEURS)).issue).toBe('panne');
    faux.devis[0]!.statut = 'accepted';
    expect((await devis.relire(await page())).devis).toMatchObject({ statut: 'accepte', montantMicroEur: total });
    expect((await devis.generer(id, {})).issue).toBe('ferme');
    expect(await page()).toMatchObject({ devisAJour: true, devis: { numero: 'D-2027-001', statut: 'accepte', montantMicroEur: total } });
  });

  it('🔴 une création perdue, puis acceptée chez Pennylane, se reprend telle quelle', async () => {
    faux.reponsePerdue = 'POST /quotes';
    await devis.generer(id, {});
    faux.devis[0]!.statut = 'accepted';
    expect((await devis.generer(id, DIX_UTILISATEURS)).issue).toBe('ferme');
    expect(faux.devis).toHaveLength(1);
    expect((await page()).devis).toMatchObject({ numero: 'D-2027-001', statut: 'accepte' });
  });

  it('un SIREN corrigé dans `/ops` change le client du même devis', async () => {
    await devis.generer(id, {});
    const autre = faux.client({ reg_no: '356000000' });
    await enregistrer({ siren: '356000000' });
    await devis.generer(id, {});
    expect(faux.devis).toHaveLength(1);
    expect(faux.devis[0]!.client).toBe(autre.id);
  });

  it('🔴 un client que la comptabilité ne change pas est une panne, jamais un devis à jour au nom d’un autre', async () => {
    await devis.generer(id, {});
    faux.client({ reg_no: '356000000' });
    await enregistrer({ siren: '356000000' });
    faux.clientFige = true;
    expect((await devis.generer(id, {})).issue).toBe('panne');
    expect(await page()).toMatchObject({ devisAJour: false });
  });

  it('🔴 un prix enregistré PENDANT l’écriture : le devis n’est pas annoncé à jour', async () => {
    await devis.generer(id, {});
    faux.pendant = async (geste) => { if (geste === 'PUT /quotes/:id') await enregistrer({ reglages: prixDeLicence(999) }); };
    await devis.generer(id, {});
    faux.pendant = null;
    expect(await page()).toMatchObject({ devisAJour: false, version: 3 });
    await devis.suivre(id);
    expect(await page()).toMatchObject({ devisAJour: true, devis: { montantMicroEur: totalPour(prixDeLicence(999)) } });
  });

  it('un cas d’usage retiré dans `/ops` ne fait pas perdre le reste des réglages du client', async () => {
    const touche = { utilisateurs: 10, cas: { promo: { reponse: 20 }, suivi: { reponse: 50 } } };
    const reglages = reglagesInventes();
    reglages.cas = [reglages.cas[0]!];
    await enregistrer({ reglages });
    await devis.generer(id, touche);
    expect(await page()).toMatchObject({ hypotheses: { utilisateurs: 10, cas: { promo: { reponse: 20 } } }, devis: { montantMicroEur: totalPour(reglages, touche) } });
  });

  it('le verrou est rendu, que ça marche ou non', async () => {
    await devis.generer(id, {});
    faux.panne = { geste: 'GET /quotes/:id', statut: 0 };
    await devis.generer(id, {});
    faux.panne = null; faux.clients.length = 0;
    annuaire = async () => { throw new Error('imprévu'); };
    await expect(devis.generer(id, {})).rejects.toThrow('imprévu');
    expect(verrous.tenues()).toEqual([]);
  });

  it('une page disparue, ou une comptabilité jamais réglée, le disent', async () => {
    expect((await devis.generer('11111111-1111-4111-8111-111111111111', {})).issue).toBe('inconnue');
    expect((await new DevisDesPages({ store, verrous, comptabilite: null }).generer(id, {})).issue).toBe('pas_configure');
  });

  it('un annuaire en panne n’est pas un SIREN introuvable', async () => {
    annuaire = async () => { throw new PanneExterne('annuaire : 500'); };
    expect((await devis.generer(id, {})).issue).toBe('panne');
  });
});

describe('suivre un changement fait dans `/ops`', () => {
  it('le devis prend les nouveaux prix, avec ce que le client avait réglé', async () => {
    await devis.generer(id, DIX_UTILISATEURS);
    await enregistrer({ reglages: prixDeLicence(400) });
    expect(await page()).toMatchObject({ devisAJour: false });
    expect((await devis.suivre(id)).issue).toBe('ok');
    expect(faux.devis).toHaveLength(1);
    expect(await page()).toMatchObject({ devisAJour: true, hypotheses: DIX_UTILISATEURS, devis: { montantMicroEur: totalPour(prixDeLicence(400), DIX_UTILISATEURS) } });
  });

  it('🔴 sans devis, il n’en crée pas : rien n’est même demandé à la comptabilité', async () => {
    await enregistrer({ reglages: prixDeLicence(400) });
    expect(await page()).toMatchObject({ devis: null, devisAJour: true });
    expect((await devis.suivre(id)).issue).toBe('ok');
    expect(faux.appels).toEqual([]);
  });

  it('🔴 une page archivée dont on vide un prix ne fait pas un devis gratuit : il suivra à la remise en ligne', async () => {
    await devis.generer(id, {});
    await store.archiver(id, 'a@exemple.fr');
    const vide = reglagesInventes();
    vide.licence.prixMensuelMicroEur = null;
    await enregistrer({ reglages: vide });
    expect(await devis.suivre(id)).toMatchObject({ issue: 'ok', page: { devisAJour: false } });
    expect((await devis.generer(id, {})).issue).toBe('inconnue');
    expect(faux.devis[0]!.versions).toBe(1);
    await enregistrer({ reglages: prixDeLicence(400) });
    await store.mettreEnLigne(id, (await page()).version, 'x', 'a@exemple.fr');
    await devis.suivre(id);
    expect(await page()).toMatchObject({ devisAJour: true, devis: { montantMicroEur: totalPour(prixDeLicence(400)) } });
  });

  it('un devis expiré n’en fait pas naître un autre : la page n’a plus de devis, et garde la trace', async () => {
    await devis.generer(id, {});
    faux.devis[0]!.statut = 'expired';
    await enregistrer({ reglages: prixDeLicence(400) });
    expect((await devis.suivre(id)).issue).toBe('ok');
    expect(faux.devis).toHaveLength(1);
    expect(await page()).toMatchObject({ devis: null, devisAJour: true, anciensDevis: [{ numero: 'D-2027-001', statut: 'expire' }] });
  });

  it('un devis accepté reste tel quel, et reste téléchargeable', async () => {
    await devis.generer(id, {});
    faux.devis[0]!.statut = 'accepted';
    await enregistrer({ reglages: prixDeLicence(400) });
    expect((await devis.suivre(id)).issue).toBe('ferme');
    expect(faux.devis[0]!.versions).toBe(1);
    expect(await page()).toMatchObject({ devisAJour: true, devis: { statut: 'accepte', montantMicroEur: totalPour() } });
  });

  it('🔴 la comptabilité en panne : la page est enregistrée, son devis ne passe pas pour à jour, et un nouvel essai le remet d’aplomb', async () => {
    await devis.generer(id, {});
    faux.panne = { geste: 'GET /quotes/:id', statut: 500 };
    await enregistrer({ reglages: prixDeLicence(400) });
    expect((await devis.suivre(id)).issue).toBe('panne');
    expect(await page()).toMatchObject({ devisAJour: false, reglages: prixDeLicence(400) });
    faux.panne = null;
    expect((await devis.suivre(id)).issue).toBe('ok');
    expect(await page()).toMatchObject({ devisAJour: true });
  });

  it('un SIREN retiré ou introuvable se dit, sans toucher au devis', async () => {
    await devis.generer(id, {});
    for (const siren of [null, '356000000']) {
      annuaire = async () => null;
      await enregistrer({ siren });
      expect((await devis.suivre(id)).issue).toBe('siren_introuvable');
      expect(await page()).toMatchObject({ devisAJour: false });
    }
    expect(faux.devis[0]!.versions).toBe(1);
  });
});

describe('le PDF', () => {
  it('se sert au numéro du devis, une fois que la comptabilité a eu le temps de le refaire', async () => {
    await devis.generer(id, {});
    instant += 1000;
    const r = await devis.pdf(id);
    expect(r).toMatchObject({ issue: 'ok', numero: 'D-2027-001' });
    expect(attentes).toEqual([2000]);
    instant += 60_000;
    await devis.pdf(id);
    expect(attentes).toEqual([2000]);
  });

  it('🔴 pas de PDF d’un devis qui n’a pas suivi les derniers prix', async () => {
    await devis.generer(id, {});
    await enregistrer({ reglages: prixDeLicence(400) });
    expect((await devis.pdf(id)).issue).toBe('pas_a_jour');
  });

  it('sans devis, supprimé, ou comptabilité en panne : chacun le dit', async () => {
    expect((await devis.pdf(id)).issue).toBe('aucun');
    await devis.generer(id, {});
    faux.panne = { geste: 'GET pdf', statut: 500 };
    expect((await devis.pdf(id)).issue).toBe('panne');
    faux.devis.length = 0;
    expect((await devis.pdf(id)).issue).toBe('aucun');
  });
});

describe('ce que `/ops` lit avant d’enregistrer', () => {
  it('l’état du devis chez Pennylane, sans rien écrire', async () => {
    await devis.generer(id, {});
    faux.devis[0]!.statut = 'accepted';
    expect((await devis.relire(await page())).devis).toMatchObject({ statut: 'accepte' });
    expect((await page()).devis).toMatchObject({ statut: 'en_attente' });
  });

  it('celui de la dernière fois si Pennylane ne répond pas', async () => {
    await devis.generer(id, {});
    faux.panne = { geste: 'GET /quotes/:id', statut: 0 };
    const p = await page();
    expect(await devis.relire(p)).toEqual(p);
  });
});

it('le code de l’équipe ne tient ni à la casse ni aux tirets, et rien d’autre ne passe', () => {
  expect(['Code-Invente', 'codeinvente', ' CODE INVENTE '].map((c) => devis.codeJuste(c))).toEqual([true, true, true]);
  expect(['', 'code', 'Code-Invente2'].map((c) => devis.codeJuste(c))).toEqual([false, false, false]);
  expect(new DevisDesPages({ store, verrous, comptabilite: null }).codeJuste('')).toBe(false);
});
