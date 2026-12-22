import { describe, it, expect } from 'vitest';
import { contenuDuDevis } from '../src/propositions/devis';
import { PanneExterne } from '../src/propositions/appel-externe';
import { Pennylane } from '../src/propositions/pennylane';
import { FauxPennylane, JETON } from './pennylane-faux';
import { reglagesInventes } from './propositions-fausses';

/** LE CLIENT PENNYLANE : ce qui part vraiment, et ce qu'on fait d'une réponse qui n'a pas la forme attendue. */
const LE_15 = new Date('2027-01-15T11:00:00Z');
const contenu = (touche: unknown = {}) => contenuDuDevis({ nom: 'exemple', entreprise: 'Exemple SA', reglages: reglagesInventes() }, touche, LE_15);
const SIGNAL = AbortSignal.timeout(60_000);
const ENTREPRISE = { siren: '732829320', nom: 'EXEMPLE SA', adresse: '1 rue du Test', codePostal: '75001', ville: 'PARIS' };

function monter() {
  const faux = new FauxPennylane();
  return { faux, api: new Pennylane(JETON, faux.fetch) };
}

describe('le client de la proposition', () => {
  it('se retrouve par son SIREN, sinon se crée avec son adresse', async () => {
    const { faux, api } = monter();
    faux.client({ reg_no: '356000000' });
    expect(await api.clientParSiren('732829320', SIGNAL)).toBeNull();
    const id = await api.creerClient(ENTREPRISE, SIGNAL);
    expect(faux.clients.at(-1)).toMatchObject({
      name: 'EXEMPLE SA', reg_no: '732829320', billing_address: { address: '1 rue du Test', postal_code: '75001', city: 'PARIS', country_alpha2: 'FR' },
    });
    expect(await api.clientParSiren('732829320', SIGNAL)).toBe(id);
  });

  it('deux clients au même SIREN : toujours le plus ancien, pour retomber sur le même devis', async () => {
    const { faux, api } = monter();
    const premier = faux.client({ reg_no: '732829320' });
    faux.client({ reg_no: '732829320' });
    faux.clients.reverse();
    expect(await api.clientParSiren('732829320', SIGNAL)).toBe(String(premier.id));
  });
});

describe('le devis', () => {
  it('part avec ses sections, ses lignes à vingt pour cent de TVA et sa référence, et revient avec son montant', async () => {
    const { faux, api } = monter();
    const client = String(faux.client().id);
    const d = await api.creerDevis(client, 'proposition-x-1', contenu(), SIGNAL);
    const [recu] = faux.devis;
    expect(recu).toMatchObject({ reference: 'proposition-x-1', client: Number(client) });
    expect(recu!.entete).toMatchObject({ date: '2027-01-15', deadline: '2027-02-14', language: 'fr_FR', pdf_invoice_subject: 'Proposition WhatsApp Messaging Me' });
    // Le « texte libre » s'imprime sous l'en-tête : les conditions vont en bas, avec la mention spéciale.
    expect(recu!.entete).toMatchObject({ special_mention: expect.stringContaining('Conditions de facturation'), pdf_invoice_free_text: '' });
    expect(recu!.sections.map((s) => [s.rank, s.title])).toEqual([[1, 'Mise en place'], [2, 'Licence Messaging Me'], [3, 'Messages WhatsApp (provision)']]);
    expect(recu!.lignes).toHaveLength(7);
    expect(recu!.lignes[0]).toMatchObject({ section_rank: 1, label: 'Accompagnement à la mise en place', quantity: 13, unit: 'jour', raw_currency_unit_price: '800', vat_rate: 'FR_200' });
    expect(recu!.lignes[4]).toMatchObject({ section_rank: 3, quantity: 10_800, raw_currency_unit_price: '0.07' });
    expect(d).toEqual({ id: String(recu!.id), numero: 'D-2027-001', statut: 'en_attente',
      montantMicroEur: faux.montant(recu!) * 1e6, pdf: expect.stringContaining('https://app.pennylane.com/') });
    expect(await api.lireDevis(d.id, SIGNAL)).toEqual(d);
  });

  it('des textes plus longs que la comptabilité n’en prend se coupent, plutôt que de bloquer le devis', async () => {
    const { faux, api } = monter();
    const c = contenu();
    c.lignes[0]!.description = 'x'.repeat(86_000);
    const client = String(faux.client().id);
    const { id } = await api.creerDevis(client, 'r', c, SIGNAL);
    await api.reecrireDevis(id, client, c, SIGNAL);
    expect(String(faux.devis[0]!.lignes[0]!['description'])).toHaveLength(20_000);
  });

  it('un prix d’un millionième d’euro s’écrit en chiffres', async () => {
    const { faux, api } = monter();
    const c = contenu();
    c.lignes[0]!.prixUnitaireMicroEur = 1;
    await api.creerDevis(String(faux.client().id), 'r', c, SIGNAL);
    expect(faux.devis[0]!.lignes[0]!.raw_currency_unit_price).toBe('0.000001');
  });

  it('se réécrit sur place : toutes ses lignes remplacées, ses sections mises à jour, son client aussi', async () => {
    const { faux, api } = monter();
    const { id } = await api.creerDevis(String(faux.client().id), 'r', contenu(), SIGNAL);
    const autre = faux.client();
    faux.devis[0]!.sections[0]!.title = 'Renommée à la main';
    const d = await api.reecrireDevis(id, String(autre.id), contenu({ utilisateurs: 5 }), SIGNAL);
    expect(faux.devis).toHaveLength(1);
    expect(faux.devis[0]).toMatchObject({ client: autre.id, reference: 'r', versions: 2 });
    expect(faux.devis[0]!.sections[0]!.title).toBe('Mise en place');
    expect(faux.devis[0]!.lignes.map((l) => l.label)).toEqual(contenu({ utilisateurs: 5 }).lignes.map((l) => l.libelle));
    expect(d.montantMicroEur).toBe(faux.montant(faux.devis[0]!) * 1e6);
  });

  it('une section qui n’a plus de ligne s’en va, et revient avec elles', async () => {
    const { faux, api } = monter();
    const client = String(faux.client().id);
    const { id } = await api.creerDevis(client, 'r', contenu(), SIGNAL);
    const titres = () => faux.devis[0]!.sections.map((s) => [s.rank, s.title]);
    const depart = titres();
    await api.reecrireDevis(id, client, contenu({ joursAccompagnement: 0, options: { renfort: 0 }, sessionsFormation: 0 }), SIGNAL);
    expect(titres()).toEqual([[1, 'Licence Messaging Me'], [2, 'Messages WhatsApp (provision)']]);
    await api.reecrireDevis(id, client, contenu(), SIGNAL);
    expect(titres()).toEqual(depart);
  });

  it('une section effacée à la main revient', async () => {
    const { faux, api } = monter();
    const client = String(faux.client().id);
    const { id } = await api.creerDevis(client, 'r', contenu(), SIGNAL);
    faux.devis[0]!.sections.pop();
    await api.reecrireDevis(id, client, contenu(), SIGNAL);
    expect(faux.devis[0]!.sections.map((s) => s.rank)).toEqual([1, 2, 3]);
  });

  it('un devis de plus de cent lignes se vide quand même en entier', async () => {
    const { faux, api } = monter();
    const client = String(faux.client().id);
    const { id } = await api.creerDevis(client, 'r', contenu(), SIGNAL);
    faux.devis[0]!.lignes = Array.from({ length: 230 }, (_, i) => ({ ...faux.devis[0]!.lignes[0]!, id: i + 1 }));
    await api.reecrireDevis(id, client, contenu(), SIGNAL);
    expect(faux.devis[0]!.lignes).toHaveLength(7);
  });

  it('se retrouve par sa référence parmi ceux de son client, même au-delà de la première page', async () => {
    const { faux, api } = monter();
    const client = String(faux.client().id), autre = String(faux.client().id);
    await api.creerDevis(autre, 'chez-un-autre', contenu(), SIGNAL);
    for (let i = 0; i < 120; i += 1) await api.creerDevis(client, `r-${i}`, contenu(), SIGNAL);
    expect((await api.devisParReference(client, 'r-119', SIGNAL))?.numero).toBe('D-2027-121');
    expect(await api.devisParReference(client, 'chez-un-autre', SIGNAL)).toBeNull();
  });

  it.each([
    ['pending', 'en_attente', 'archive'], ['denied', 'refuse', 'archive'], ['expired', 'expire', 'archive'],
    // 🔴 Archivé ou non, il engage : lu « archivé », il passerait pour mort, et un second devis naîtrait à côté.
    ['accepted', 'accepte', 'accepte'], ['invoiced', 'facture', 'facture'],
  ])('l’état « %s » se lit « %s », et « %s » une fois archivé', async (chezEux, statut, archive) => {
    const { faux, api } = monter();
    const { id } = await api.creerDevis(String(faux.client().id), 'r', contenu(), SIGNAL);
    faux.devis[0]!.statut = chezEux;
    expect((await api.lireDevis(id, SIGNAL))?.statut).toBe(statut);
    faux.devis[0]!.archive = true;
    expect((await api.lireDevis(id, SIGNAL))?.statut).toBe(archive);
  });

  it('🔴 un état qu’on ne connaît pas est une panne, jamais une supposition', async () => {
    const { faux, api } = monter();
    const { id } = await api.creerDevis(String(faux.client().id), 'r', contenu(), SIGNAL);
    faux.devis[0]!.statut = 'on_hold';
    await expect(api.lireDevis(id, SIGNAL)).rejects.toBeInstanceOf(PanneExterne);
  });

  it('un devis supprimé se lit « rien », pas « panne »', async () => {
    const { api } = monter();
    expect(await api.lireDevis('123', SIGNAL)).toBeNull();
  });

  it('son PDF, sans que le jeton parte avec', async () => {
    const { faux, api } = monter();
    const d = await api.creerDevis(String(faux.client().id), 'r', contenu(), SIGNAL);
    expect((await api.pdf(d, SIGNAL)).toString()).toMatch(/^%PDF-1\.7 \d+-1$/);
  });

  it.each([['une autre adresse', 'https://ailleurs.exemple/pdf'], ['une adresse en clair', 'http://app.pennylane.com/x'], ['pas une adresse', 'x']])(
    '🔴 un PDF à %s ne se télécharge pas', async (_quoi, pdf) => {
      const { faux, api } = monter();
      await expect(api.pdf({ pdf }, SIGNAL)).rejects.toBeInstanceOf(PanneExterne);
      expect(faux.appels).toEqual([]);
    });
});

describe('une panne', () => {
  it.each([500, 429, 401, 0])('🔴 (%s) se dit sans le jeton, et avec le geste qui a échoué', async (statut) => {
    const { faux, api } = monter();
    faux.panne = { geste: 'GET /quotes/:id', statut };
    const erreur = await api.lireDevis('123', SIGNAL).catch((e: unknown) => e as Error);
    expect(erreur).toBeInstanceOf(PanneExterne);
    expect((erreur as Error).message).toContain('GET /quotes/123');
    expect(String((erreur as Error).stack) + String((erreur as Error).message)).not.toContain(JETON);
  });

  it('une réponse qui n’a pas la forme d’un devis est une panne, jamais un devis à moitié lu', async () => {
    for (const corps of ['<html>', '{}', '{"id":1,"status":"pending"}', 'null']) {
      const api = new Pennylane(JETON, async () => new Response(corps, { status: 200 }));
      await expect(api.lireDevis('1', SIGNAL)).rejects.toBeInstanceOf(PanneExterne);
    }
  });

  it('un délai dépassé est une panne', async () => {
    const { faux, api } = monter();
    const delai = new AbortController();
    faux.pendant = () => { delai.abort(); };
    faux.client({ reg_no: '732829320' });
    await expect(api.clientParSiren('732829320', delai.signal)).rejects.toBeInstanceOf(PanneExterne);
  });
});
