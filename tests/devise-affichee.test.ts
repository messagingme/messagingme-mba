import { afterEach, describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { config } from '../src/config';
import { offreEtPrix } from '../src/csm/consigne';
import { CATALOGUE } from '../src/emails-produit/catalogue';
import { rendre } from '../src/emails-produit/rendu';
import { texteDOrigine } from '../src/emails-produit/traductions';
import { montantHt } from '../src/mcp/outils-agent';
import { corpsRefusLimite, LimiteOffreError, phraseLimite } from '../src/offres/refus';
import { LANGUES } from '../web/lib/partage/langues';
import { prixDeLaCarte, PRIX_NUMERO_FOURNI, QUESTION_PAIEMENT } from '../web/lib/questions-numero';

/**
 * LE PRIX DANS LA DEVISE DE L'ESPACE, PARTOUT OÙ IL SE LIT (lot 2 du plan `2026-12-25-prix-par-devise.md`). Un prix en euros
 * montré à qui paiera en livres turques est un montant faux : chaque surface a ici son cas hors de l'euro, et le dernier test
 * refuse qu'un prix de la grille se réécrive en dur.
 */
const simple = (t: string): string => t.replace(/[\u00a0\u202f]/g, ' ');

describe('les e-mails qui citent un prix', () => {
  const avecPrix = CATALOGUE.filter((m) => Object.values(m.variables).some((v) => v.prix));

  it('🔴 aucun euro dans un e-mail à un espace en livres turques, dans aucune langue', () => {
    expect(avecPrix.length).toBeGreaterThan(5);
    for (const m of avecPrix) {
      for (const langue of LANGUES) {
        const r = rendre(m, texteDOrigine(m, langue).texte, { espace: 'Atelier', _devise: 'try' }, langue);
        expect(`${r.sujet}\n${r.text}`, `${m.cle} ${langue}`).toContain('₺');
        expect(`${r.sujet}\n${r.text}\n${r.html}`, `${m.cle} ${langue}`).not.toContain('€');
      }
    }
  });

  it('un texte réécrit dans /ops avant les devises, son « € » à côté du prix, ne dit pas deux monnaies', () => {
    const m = avecPrix.find((x) => 'prix_pack_mois' in x.variables)!;
    const vieux = { ...m.textes.fr, corps: 'Pour {{prix_pack_mois}} € HT, ou €{{prix_pack_mois}} excl. VAT.' };
    const texte = (devise: string): string => simple(rendre(m, vieux, { _devise: devise }, 'fr').text);
    expect(texte('eur')).toContain('Pour 20 € HT, ou 20 € excl. VAT.');
    expect(texte('try')).toMatch(/Pour 1 190 ₺ HT, ou 1 190 ₺ excl\. VAT\./);
  });
});

describe('les refus d’offre', () => {
  const enVente = config.DEVISES_EN_VENTE;
  afterEach(() => { (config as { DEVISES_EN_VENTE: typeof enVente }).DEVISES_EN_VENTE = enVente; });
  const refus = (): string[] => [
    phraseLimite('contacts', 100),
    phraseLimite('contacts', 1000, { offre: 'pro' }),
    phraseLimite('utilisateurs', 5, { offre: 'business' }),
  ];

  it('🔴 un prix en euros tant que l’euro est seul en vente ; ensuite plus aucun prix, la page Offre dit celui de l’espace', () => {
    expect(refus().join('\n')).toMatch(/€ HT par mois/);
    (config as { DEVISES_EN_VENTE: readonly string[] }).DEVISES_EN_VENTE = ['eur', 'try'];
    for (const r of refus()) {
      expect(r).not.toMatch(/€|₺/);
      expect(r).toMatch(/\/offre/);
    }
  });

  it('un utilisateur de plus : son prix et sa devise, dans la phrase et pour la console', () => {
    const corps = corpsRefusLimite(new LimiteOffreError('t1', 'utilisateurs', 3, {
      offre: 'pro', siege: { cible: 1, periodicite: 'mois', prixHtCentimes: 89_900, devise: 'try' },
    }));
    expect(simple(corps.error)).toContain('899 ₺ HT par mois');
    expect(corps).toMatchObject({ siege: { devise: 'try' } });
  });
});

describe('l’assistant et le CSM', () => {
  it('un montant garde son nom en euros ; ailleurs il le perd et dit sa devise', () => {
    expect(montantHt('montant_ht_eur', 1500, 'eur')).toEqual({ montant_ht_eur: 15 });
    expect(montantHt('montant_ht_eur', 89_900, 'try')).toEqual({ montant_ht: 899, devise: 'try' });
    expect(montantHt('pro_ht_eur', null, 'gbp')).toEqual({ pro_ht: null, devise: 'gbp' });
  });

  it('le CSM donne les prix de l’espace', () => {
    expect(offreEtPrix('solo')).toMatch(/^Solo \(15 € HT par mois,/);
    expect(offreEtPrix('solo', 'try')).toMatch(/^Solo \(899 ₺ HT par mois,/);
    expect(offreEtPrix('business', 'usd')).toContain('419 $US HT par mois');
    expect(offreEtPrix('base', 'try')).not.toMatch(/₺/);
  });
});

describe('les cartes du tunnel', () => {
  it('chaque formule a le prix de la grille dans la devise ; l’Entreprise est sur devis', () => {
    expect((['free', 'solo', 'pro', 'business', 'entreprise'] as const).map((o) => prixDeLaCarte(o, 'try'))).toEqual([0, 89_900, 299_000, 2_099_000, null]);
    expect(prixDeLaCarte('solo', 'eur')).toBe(1500);
    expect(QUESTION_PAIEMENT.credit.texte('1 790 ₺').fr).toContain('1 790 ₺ par numéro et par mois');
    expect(PRIX_NUMERO_FOURNI.free('219 ₺').en).toContain('219 ₺ a month');
  });
});

/**
 * 🔴 AUCUN PRIX DE LA GRILLE ÉCRIT EN DUR dans la console ni le serveur : il resterait en euros chez qui paie autrement. Les
 * commentaires ne comptent pas. Restent en euros exprès, et sans rapport avec la grille : les recharges et leurs seuils.
 */
describe('l’inventaire des prix en dur', () => {
  const RACINE = join(__dirname, '..');
  const PERMIS = new Set(['src/csm/banc.ts']);
  const MONTANT = String.raw`(?:3[.,]50|15|20|30|49|150|240|349|490)`;
  const EN_DUR = new RegExp(String.raw`(?<![\d.,])${MONTANT}[ \u00a0]?€|€[ \u00a0]?${MONTANT}(?![\d.,]*\d)`);
  const fichiers = (dossier: string): string[] => readdirSync(join(RACINE, dossier), { withFileTypes: true, recursive: true })
    .filter((f) => f.isFile() && /\.tsx?$/.test(f.name) && !/\.test\.tsx?$/.test(f.name))
    .map((f) => relative(RACINE, join(f.parentPath, f.name)).replace(/\\/g, '/'));
  const sansCommentaires = (t: string): string => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');

  it('le motif voit les deux écritures, et pas un autre montant', () => {
    for (const oui of ['3,50 € HT', '€3.50 excl.', '15 €', '€49 a month', '349\u00a0€']) expect(EN_DUR.test(oui), oui).toBe(true);
    for (const non of ['10 €', '€10', '115 €', '€490,000', '1 000 contacts', '€{prix}']) expect(EN_DUR.test(non), non).toBe(false);
  });

  it('🔴 aucun dans la console ni dans le serveur', () => {
    const tous = [...['web/app', 'web/components', 'web/lib'], ...['stripe', 'mcp', 'csm', 'http', 'offres', 'emails-produit', 'mise-en-ligne', 'otp', 'numero'].map((d) => `src/${d}`)].flatMap(fichiers);
    expect(tous.length).toBeGreaterThan(500);
    const trouves = tous.filter((f) => !PERMIS.has(f)).flatMap((f) => sansCommentaires(readFileSync(join(RACINE, f), 'utf8')).split('\n')
      .filter((l) => EN_DUR.test(l)).map((l) => `${f} : ${l.trim().slice(0, 120)}`));
    expect(trouves).toEqual([]);
  });
});
