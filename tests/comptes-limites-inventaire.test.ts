import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DROITS, ORDRE_DES_OFFRES, type Limites } from '../src/offres/offres';

/**
 * 🔴 CHAQUE LIMITE DE LA GRILLE DIT COMMENT ELLE SE COMPTE DANS UN COMPTE (spec `2026-12-29-plusieurs-numeros-design.md`,
 * lot 2) : les limites sont PARTAGÉES par les numéros d'un compte. Une limite est donc l'une de trois choses :
 *
 * - un STOCK (des lignes qui existent : fiches, clés, widgets) : son comptage additionne les numéros que compte l'espace,
 *   par `ESPACES_COMPTES_SQL` ou un fragment qui le porte ;
 * - un FLUX (un compteur dans `compteurs_debit`) : sa clé porte le principal du compte (`compte`, `compteDe`) ;
 * - un RÉGLAGE (une valeur lue, rien ne se compte) : il se lit avec l'offre, qui est déjà celle du principal.
 *
 * Une limite ajoutée à la grille sans classement, un comptage remis par espace ou un refus posé dans un fichier de plus
 * rendent ce test rouge : c'est le moment de se demander ce que la limite devient pour un compte à plusieurs numéros.
 */
type Classe =
  | { sorte: 'stock'; comptages: Array<[fichier: string, gabarit: RegExp]>; refus: string[] }
  | { sorte: 'flux'; cle: RegExp; refus: string[] }
  | { sorte: 'reglage'; raison: string };

const PERSONNES: Array<[string, RegExp]> = [
  ['src/offres/membres.ts', /^select count\(\*\)::int as membres/], ['src/user/store.pg.ts', /as est_admin/], ['src/offres/offre.pg.ts', /\)::int as membres$/],
];
const CLASSEMENT: Record<keyof Limites, Classe> = {
  utilisateurs: { sorte: 'stock', comptages: PERSONNES, refus: ['src/offres/membres.ts'] },
  admins: { sorte: 'stock', comptages: PERSONNES, refus: ['src/offres/membres.ts'] },
  contacts: {
    sorte: 'stock', refus: ['src/crm/contact-store.pg.ts', 'src/http/contacts.ts'],
    comptages: [['src/crm/contact-store.pg.ts', /::int as (crees|comptees)\b/], ['src/offres/offre.pg.ts', /\)::int as contacts,/]],
  },
  widgets: { sorte: 'stock', comptages: [['src/widgets/store.pg.ts', /count\(\*\)::int as n from widgets/]], refus: ['src/widgets/gestion.ts'] },
  tableaux: { sorte: 'stock', comptages: [['src/workflow/reports.pg.ts', /count\(\*\) from workflow_reports/]], refus: ['src/workflow/reports.pg.ts'] },
  automations: {
    sorte: 'stock', refus: ['src/offres/automations.ts'],
    comptages: [
      ['src/offres/automations.ts', /count\(\*\)::int as n from automations/], ['src/automation/store.pg.ts', /^select id from automations .* order by created_at, id limit/],
      ['src/offres/offre.pg.ts', /\)::int as automations,/],
    ],
  },
  adressesWebhook: { sorte: 'stock', comptages: [['src/evenements/store.pg.ts', /count\(\*\)::int (as n )?from adresses_evenements/]], refus: ['src/evenements/gestion.ts'] },
  abonnementsIa: { sorte: 'stock', comptages: [['src/evenements/abonnements-ia.pg.ts', /count\(\*\)::int as n from adresses_evenements/]], refus: [] },
  stockageOctets: { sorte: 'stock', comptages: [['src/rcs/media-store.pg.ts', /sum\(taille\)/]], refus: ['src/rcs/media-store.pg.ts'] },
  clesApi: { sorte: 'stock', comptages: [['src/auth/api-key-store.pg.ts', /count\(\*\)::int as n from api_keys/]], refus: ['src/auth/creer-cle.ts'] },

  envoisModelesMois: {
    sorte: 'flux', cle: /^offre\.modeles\|/, refus: ['src/api/envoi-public.ts', 'src/http/campaigns.ts', 'src/meta/factory.ts', 'src/mise-en-ligne/envois.ts'],
  },
  suppressionsJour: { sorte: 'flux', cle: /^offre\.suppressions\|/, refus: ['src/http/contacts.ts', 'src/http/v1-contacts-admin.ts', 'src/mcp/outils-suppression.ts'] },
  appelsMinute: { sorte: 'flux', cle: /^\$\{prefixe\}\$\{f\.nom\}\|/, refus: [] },
  appelsHeure: { sorte: 'flux', cle: /^\$\{prefixe\}\$\{f\.nom\}\|/, refus: [] },
  appelsJour: { sorte: 'flux', cle: /^\$\{prefixe\}jour\|/, refus: [] },
  appelsMois: { sorte: 'flux', cle: /^\$\{PREFIXE_APPELS\}mois\|./, refus: [] },
  modelesJour: { sorte: 'flux', cle: /^quota\.\$\{famille\}\|/, refus: [] },
  reponsesJour: { sorte: 'flux', cle: /^quota\.\$\{famille\}\|/, refus: [] },

  journalWebhooksJours: { sorte: 'reglage', raison: 'une durée de conservation du journal, lue avec l’offre du principal' },
  conservationJours: { sorte: 'reglage', raison: 'une durée de conservation des conversations, lue avec l’offre du principal' },
  commissionPct: { sorte: 'reglage', raison: 'la commission des appels d’IA, lue avec l’offre du principal' },
  badge: { sorte: 'reglage', raison: 'un affichage, lu avec l’offre du principal' },
  numeroInclus: { sorte: 'reglage', raison: 'un droit de la formule, lu avec l’offre du principal' },
  numeros: { sorte: 'reglage', raison: 'la limite de numéros elle-même : c’est elle qui dit quels numéros le compte sert (`ESPACES_SERVIS_SQL`)' },
};

/** Un gabarit qui compte un stock le compte AU COMPTE : il nomme la définition (`src/comptes/sql.ts`) ou un fragment qui la porte. */
const auCompte = (gabarit: string): boolean => /\$\{(ESPACES_COMPTES_SQL\(|PERSONNES_COMPTEES_SQL\(|FICHES_DU_COMPTE_SQL\})/.test(gabarit);
/** Une clé de flux porte le principal : ce qui suit son préfixe est `compte`, ou `compteDe(…)`. */
const cleAuCompte = (gabarit: string): boolean => /^[^|]*\|\$\{compte(De\(offre, tenantId\))?\}/.test(gabarit);

function fichiers(dossier: string): string[] {
  return readdirSync(dossier, { withFileTypes: true }).flatMap((e) => {
    const p = join(dossier, e.name);
    return e.isDirectory() ? fichiers(p) : /\.ts$/.test(e.name) ? [p] : [];
  });
}
const sansCommentaires = (source: string): string => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
/** Les gabarits d'un fichier (sans commentaires), compactés. */
const gabarits = (source: string): string[] => (sansCommentaires(source).match(/`[^`]*`/g) ?? []).map((g) => g.slice(1, -1).replace(/\s+/g, ' ').trim());

const SOURCES = fichiers('src').map((f) => [f.replace(/\\/g, '/'), readFileSync(f, 'utf8')] as const);
const lire = (fichier: string): string => readFileSync(fichier, 'utf8');
const classes = Object.entries(CLASSEMENT) as Array<[keyof Limites, Classe]>;

describe('les limites de la grille, dans un compte à plusieurs numéros', () => {
  it('🔴 chaque limite de la grille est classée, dans chaque offre', () => {
    for (const offre of ORDRE_DES_OFFRES) expect(Object.keys(DROITS[offre].limites).sort(), offre).toEqual(Object.keys(CLASSEMENT).sort());
  });

  const comptages = classes.flatMap(([cle, c]) => (c.sorte === 'stock' ? c.comptages.map(([f, g]) => [cle, f, g] as const) : []));
  it.each(comptages)('🔴 le stock %s se compte au compte dans %s (%s)', (_cle, fichier, motif) => {
    const vus = gabarits(lire(fichier)).filter((g) => motif.test(g));
    expect(vus.length).toBeGreaterThan(0);
    for (const g of vus) expect(auCompte(g), g).toBe(true);
  });

  const flux = classes.flatMap(([cle, c]) => (c.sorte === 'flux' ? [[cle, c.cle] as const] : []));
  it.each(flux)('🔴 la clé du flux %s porte le principal du compte (%s)', (_cle, motif) => {
    const vus = SOURCES.flatMap(([f, s]) => gabarits(s).filter((g) => motif.test(g)).map((g) => `${f} : ${g}`));
    expect(vus.length).toBeGreaterThan(0);
    for (const v of vus) expect(cleAuCompte(v.slice(v.indexOf(' : ') + 3)), v).toBe(true);
  });

  it('🔴 les fichiers qui refusent en nommant une limite sont ceux de l’inventaire', () => {
    const vus = new Map<string, Set<string>>();
    for (const [f, s] of SOURCES) {
      for (const m of sansCommentaires(s).matchAll(/new LimiteOffreError\([^,]+, '([a-zA-Z]+)'/g)) vus.set(m[1]!, (vus.get(m[1]!) ?? new Set()).add(f));
    }
    const attendus = Object.fromEntries(classes.flatMap(([cle, c]) => (c.sorte !== 'reglage' && c.refus.length > 0 ? [[cle, [...c.refus].sort()]] : [])));
    expect(Object.fromEntries([...vus].map(([cle, fs]) => [cle, [...fs].sort()]))).toEqual(attendus);
  });

  it('un réglage dit pourquoi rien ne s’y compte', () => {
    for (const [cle, c] of classes) if (c.sorte === 'reglage') expect(c.raison.length, cle).toBeGreaterThan(20);
  });

  it('un comptage par espace, ou une clé par espace, rougirait', () => {
    expect(auCompte('select count(*)::int as n from widgets where tenant_id = $1')).toBe(false);
    expect(auCompte("select count(*)::int as n from widgets where tenant_id = any(${ESPACES_COMPTES_SQL('$1::uuid')})")).toBe(true);
    expect(cleAuCompte('offre.modeles|${tenantId}|${mois}')).toBe(false);
    expect(cleAuCompte('${prefixe}${f.nom}|${tenantId}')).toBe(false);
    expect(cleAuCompte('${prefixe}${f.nom}|${compte}')).toBe(true);
    expect(cleAuCompte('offre.suppressions|${compteDe(offre, tenantId)}|${jour}')).toBe(true);
  });
});
