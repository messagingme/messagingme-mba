import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { FetchTransportStripe, formulaire, VERSION_API_STRIPE, type TransportStripe } from '../../src/stripe/client';
import type { ArticleEnLigne } from '../../src/stripe/prix';
import { DEVISES, TARIFS_HT, type Devise } from '../../web/lib/partage/devises';

/**
 * POSE CHEZ STRIPE LES MONTANTS DE LA GRILLE dans les devises autres que l'euro (tâche 7 du plan `2026-12-25-prix-par-devise.md`),
 * sur nos prix d'abonnement et sur le bon du numéro payé pendant l'essai. Rejouable : ce qui est déjà juste ne bouge pas, et un
 * second passage sans rien à poser vaut vérification.
 *
 *   npx tsx scripts/stripe/poser-devises.ts
 *
 * 🔴 UN MONTANT POSÉ EST DÉFINITIF (Stripe refuse de le changer, éprouvé le 2026-12-25) : le script montre tout et attend un OUI.
 * 🔴 Jamais avant que le lot 1 soit en production : une image plus ancienne ne dit pas sa devise, et la page de paiement
 * choisirait seule celle du pays du visiteur.
 *
 * Nos prix se reconnaissent à leur montant en euros et à leur période, sans lire la configuration de la production : tout prix
 * qu'elle vend est actif et au montant de la grille, donc il est dans le relevé. Deux articles au même prix en euros (le Solo
 * et un utilisateur en plus) ont le même prix dans chaque devise, sinon le relevé s'arrête. 🔴 L'inverse est faux : le compte
 * Stripe sert aussi à d'autres activités, et l'un de leurs prix peut tomber sur un montant à nous. Un objet de TROP se dit, et le
 * script demande lesquels laisser de côté avant de rien écrire.
 */
const API = 'https://api.stripe.com/v1';
const AUTRES = DEVISES.filter((d): d is Exclude<Devise, 'eur'> => d !== 'eur');
type Montants = Record<(typeof AUTRES)[number], number>;

const ARTICLES: ReadonlyArray<{ article: ArticleEnLigne; periode: 'mois' | 'an' }> = [
  ...(['solo', 'pro', 'siege', 'packContacts'] as const).flatMap((article) => [{ article, periode: 'mois' as const }, { article, periode: 'an' as const }]),
  { article: 'numero', periode: 'mois' }, { article: 'ligneCredit', periode: 'mois' },
];
const tarif = (d: Devise, a: (typeof ARTICLES)[number]): number => (TARIFS_HT[d][a.article] as { mois: number; an?: number })[a.periode]!;

const optionsSchema = z.record(z.string(), z.object({
  unit_amount: z.number().nullable().optional(), amount_off: z.number().nullable().optional(), tax_behavior: z.string().nullable().optional(),
})).optional();
const prixSchema = z.object({
  id: z.string(), unit_amount: z.number().nullable(), tax_behavior: z.string().nullable().optional(),
  recurring: z.object({ interval: z.string(), interval_count: z.number() }).nullable(),
  product: z.union([z.string(), z.object({ name: z.string().optional() })]), currency_options: optionsSchema,
});
const bonSchema = z.object({
  id: z.string(), name: z.string().nullable().optional(), amount_off: z.number().nullable(), currency: z.string().nullable(), duration: z.string(),
  valid: z.boolean(), currency_options: optionsSchema,
});
const refusSchema = z.object({ error: z.object({ message: z.string().optional() }) });

export interface Acces { transport: TransportStripe; cle: string }
export interface Objet {
  genre: 'prix' | 'bon'; id: string; nom: string; euros: number; periode: 'mois' | 'an' | null;
  /** Ce qu'il faut encore poser ; `faux`, ce qui est posé autrement que la grille et ne se corrige plus. */
  manquants: Partial<Montants>; faux: string[];
}

const sansCle = (s: string): string => s.replace(/(sk|rk)_(test|live)_[\w*]+/g, '[clé]');

async function appeler(a: Acces, chemin: string, champs?: Record<string, string>): Promise<unknown> {
  const entetes = { authorization: `Bearer ${a.cle}`, 'stripe-version': VERSION_API_STRIPE };
  const r = champs ? await a.transport.post(`${API}${chemin}`, formulaire(champs), entetes) : await a.transport.get(`${API}${chemin}`, entetes);
  if (r.status >= 200 && r.status < 300) return r.json;
  const e = refusSchema.safeParse(r.json);
  throw new Error(`Stripe refuse (${r.status}) : ${sansCle(e.success ? e.data.error.message ?? '' : 'réponse illisible')}`);
}

async function lister<T extends { id: string }>(a: Acces, chemin: string, champs: Record<string, string>, schema: z.ZodType<T>): Promise<T[]> {
  const page = z.object({ data: z.array(schema), has_more: z.boolean() });
  const tout: T[] = [];
  for (;;) {
    const lu = page.safeParse(await appeler(a, `${chemin}?${formulaire({ ...champs, limit: '100', ...(tout.length > 0 ? { starting_after: tout.at(-1)!.id } : {}) })}`));
    if (!lu.success) throw new Error(`Réponse de Stripe illisible sur ${chemin}.`);
    tout.push(...lu.data.data);
    if (!lu.data.has_more || lu.data.data.length === 0) return tout;
  }
}

function comparer(voulus: Montants, poses: z.infer<typeof optionsSchema>, champ: 'unit_amount' | 'amount_off'): Pick<Objet, 'manquants' | 'faux'> {
  const manquants: Partial<Montants> = {};
  const faux: string[] = [];
  for (const d of AUTRES) {
    const pose = poses?.[d];
    if (!pose) manquants[d] = voulus[d];
    else if (pose[champ] !== voulus[d]) faux.push(`${d} posé à ${pose[champ] ?? '?'} au lieu de ${voulus[d]}`);
    else if (champ === 'unit_amount' && pose.tax_behavior !== 'exclusive') faux.push(`${d} : taxe « ${pose.tax_behavior ?? '?'} » au lieu de « en sus »`);
  }
  return { manquants, faux };
}

export interface Releve { objets: Objet[]; absents: string[]; enTrop: string[] }

/**
 * Tout ce que la grille vend chez Stripe, et ce qu'il y manque. `absents` : un article dont aucun prix actif n'a le montant.
 * `enTrop` : plus d'objets à un montant que nous n'en vendons, l'un d'eux n'est donc peut-être pas à nous. `ecartes` : les
 * identifiants que la personne a laissés de côté, ils ne comptent plus nulle part.
 */
export async function relever(a: Acces, ecartes: ReadonlySet<string> = new Set()): Promise<Releve> {
  const prix = await lister(a, '/prices', { active: 'true', type: 'recurring', currency: 'eur', 'expand[0]': 'data.currency_options', 'expand[1]': 'data.product' }, prixSchema);
  const objets: Objet[] = [];
  const vus = new Map<string, number>();
  const cle = (euros: number, periode: 'mois' | 'an'): string => `${euros} ${periode}`;
  for (const p of prix) {
    if (p.recurring?.interval_count !== 1 || ecartes.has(p.id)) continue;
    const articles = ARTICLES.filter((x) => tarif('eur', x) === p.unit_amount && (x.periode === 'an' ? 'year' : 'month') === p.recurring?.interval);
    const premier = articles[0];
    if (!premier) continue;
    const montants = (x: (typeof ARTICLES)[number]): Montants => Object.fromEntries(AUTRES.map((d) => [d, tarif(d, x)])) as Montants;
    const voulus = montants(premier);
    if (articles.some((x) => JSON.stringify(montants(x)) !== JSON.stringify(voulus))) {
      throw new Error(`${articles.map((x) => x.article).join(' et ')} ont le même prix en euros mais pas ailleurs : le relevé ne sait plus les distinguer.`);
    }
    const k = cle(p.unit_amount!, premier.periode);
    vus.set(k, (vus.get(k) ?? 0) + 1);
    objets.push({
      genre: 'prix', id: p.id, nom: typeof p.product === 'string' ? p.product : p.product.name ?? '?', euros: p.unit_amount!, periode: premier.periode,
      ...comparer(voulus, p.currency_options, 'unit_amount'),
    });
  }
  const absents: string[] = [];
  for (const x of ARTICLES) {
    const k = cle(tarif('eur', x), x.periode);
    const reste = (vus.get(k) ?? 0) - 1;
    if (reste < 0) absents.push(`${x.article}, ${tarif('eur', x) / 100} € par ${x.periode}`);
    vus.set(k, reste);
  }
  const enTrop = [...vus].filter(([, reste]) => reste > 0).map(([k, reste]) => `${reste} prix de trop à ${Number(k.split(' ')[0]) / 100} € par ${k.split(' ')[1]}`);
  const numero = Object.fromEntries(AUTRES.map((d) => [d, TARIFS_HT[d].numero.mois])) as Montants;
  const bons = (await lister(a, '/coupons', { 'expand[0]': 'data.currency_options' }, bonSchema))
    .filter((b) => !ecartes.has(b.id) && b.valid && b.duration === 'once' && b.currency === 'eur' && b.amount_off === TARIFS_HT.eur.numero.mois);
  for (const b of bons) objets.push({ genre: 'bon', id: b.id, nom: b.name ?? b.id, euros: b.amount_off!, periode: null, ...comparer(numero, b.currency_options, 'amount_off') });
  if (bons.length === 0) absents.push('le bon « une fois » de 3,50 € du numéro payé pendant l’essai');
  if (bons.length > 1) enTrop.push(`${bons.length - 1} bon de trop à 3,50 €`);
  return { objets, absents, enTrop };
}

/** Pose les seuls montants manquants ; ceux qui sont là, l'euro compris, ne sont pas renvoyés. */
export async function poser(a: Acces, o: Objet): Promise<void> {
  const champs = Object.fromEntries(Object.entries(o.manquants).flatMap(([d, m]) => (o.genre === 'bon'
    ? [[`currency_options[${d}][amount_off]`, String(m)]]
    : [[`currency_options[${d}][unit_amount]`, String(m)], [`currency_options[${d}][tax_behavior]`, 'exclusive']])));
  if (Object.keys(champs).length === 0) return;
  await appeler(a, `/${o.genre === 'bon' ? 'coupons' : 'prices'}/${encodeURIComponent(o.id)}`, champs);
}

export const estPret = (r: Pick<Releve, 'objets' | 'absents'>): boolean =>
  r.absents.length === 0 && r.objets.every((o) => o.faux.length === 0 && Object.keys(o.manquants).length === 0);

function montrer(r: Releve): void {
  for (const [i, o] of r.objets.entries()) {
    const quoi = o.genre === 'bon' ? 'bon, une fois' : `par ${o.periode}`;
    const reste = Object.entries(o.manquants).map(([d, m]) => `${d.toUpperCase()} ${m / 100}`).join(', ');
    console.log(`${String(i + 1).padStart(3)}. ${o.nom}, ${o.euros / 100} € ${quoi} [${o.id}] : ${[reste && `à poser ${reste}`, ...o.faux.map((f) => `FAUX, ${f}`)].filter(Boolean).join(' ; ') || 'tout est posé'}`);
  }
  for (const x of r.absents) console.log(`  INTROUVABLE : ${x}`);
  for (const x of r.enTrop) console.log(`  EN TROP : ${x}`);
}

/** Une saisie au terminal ; masquée, rien ne s'affiche. */
function demander(question: string, masquee: boolean): Promise<string> {
  const e = process.stdin;
  if (!e.isTTY) return Promise.reject(new Error('Ce script se lance dans un terminal : il pose une question.'));
  process.stdout.write(question);
  return new Promise((rendre) => {
    let saisie = '';
    e.setRawMode(true); e.resume(); e.setEncoding('utf8');
    const lire = (morceau: string): void => {
      if (morceau.includes('\u0003')) { e.setRawMode(false); process.stdout.write('\n'); process.exit(1); }
      const propre = morceau.replace(/\u001b\[20[01]~/g, '');
      for (const c of propre.split(/[\r\n]/)[0]!) {
        saisie = c === '\u007f' || c === '\b' ? saisie.slice(0, -1) : saisie + c;
        if (!masquee) process.stdout.write(c === '\u007f' || c === '\b' ? '\b \b' : c);
      }
      if (!/[\r\n]/.test(propre)) return;
      e.off('data', lire); e.setRawMode(false); e.pause(); process.stdout.write('\n');
      rendre(saisie.trim());
    };
    e.on('data', lire);
  });
}

async function principal(): Promise<number> {
  // La variable ne sert qu'à l'essai : une vraie clé écrite sur une ligne de commande resterait dans l'historique du terminal.
  const essai = /^(sk|rk)_test_\w+$/.exec(process.env.STRIPE_CLE_DEVISES ?? '')?.[0];
  const cle = essai ?? await demander('Clé restreinte Stripe (rk_live_...), collez-la puis Entrée (rien ne s’affiche) : ', true);
  if (!/^(rk_live|rk_test|sk_test)_\w+$/.test(cle)) { console.log('Refusé : il faut une clé RESTREINTE (rk_live_...). Rien n’a été envoyé.'); return 1; }
  const compte = cle.includes('_test_') ? 'le compte de TEST de Stripe (pas le vrai)' : 'Stripe';
  const a: Acces = { transport: new FetchTransportStripe(), cle };
  const ecartes = new Set<string>();
  let avant = await relever(a);
  montrer(avant);
  if (avant.enTrop.length > 0) {
    const n = await demander('\nCes objets doivent tous être ceux de Messaging Me. Numéros à LAISSER DE CÔTÉ (par exemple 3, 7), ou Entrée si tous sont à nous : ', false);
    const choisis = n.split(/[\s,;]+/).filter((x) => x !== '').map((x) => avant.objets[Number(x) - 1]);
    if (choisis.includes(undefined)) { console.log('Un numéro n’est pas dans la liste. Rien n’a été écrit.'); return 1; }
    for (const o of choisis) ecartes.add(o!.id);
    if (ecartes.size > 0) { avant = await relever(a, ecartes); console.log('\nIl reste :'); montrer(avant); }
  }
  if (estPret(avant)) { console.log(`\nPRÊT : tous les montants sont dans ${compte}. Rien à poser.`); return 0; }
  if (avant.absents.length > 0 || avant.objets.some((o) => o.faux.length > 0)) { console.log('\nARRÊT : un prix est introuvable ou posé autrement que la grille. Rien n’a été écrit.'); return 1; }
  const oui = await demander(`\nUn montant posé ne se change plus. Vérifiez que chaque nom est un produit de Messaging Me, puis tapez OUI pour poser dans ${compte} : `, false);
  if (oui !== 'OUI') { console.log('Rien n’a été écrit.'); return 1; }
  for (const o of avant.objets) await poser(a, o);
  const apres = await relever(a, ecartes);
  console.log('\nRelu chez Stripe :');
  montrer(apres);
  console.log(estPret(apres) ? `\nPRÊT : tous les montants sont dans ${compte}. Révoquez la clé.` : '\nPAS PRÊT : relancez le script, il ne pose que ce qui manque.');
  return estPret(apres) ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  principal().then((c) => { process.exitCode = c; }, (e: unknown) => { console.error(sansCle(e instanceof Error ? e.message : String(e))); process.exitCode = 1; });
}
