import { describe, it, expect } from 'vitest';
import { besoinsDe, fichiersDuCsm, guidePourUneIa, SUJET_METHODE, sujetsDuGuide, TOURNURES_SANS_FORMULE } from '../src/csm/consigne';
import { methode } from '../src/csm/methode';
import { GLOSES_DES_BESOINS, INSTRUCTION_DU_GUIDE, NOM_DU_GUIDE, OUTIL_GUIDE } from '../src/mcp/guide';
import { OUTILS, type DepsMcp, type OutilMcp } from '../src/mcp/outils';
import { OUTILS_HORS_OPENAI } from '../src/mcp/openai';
import { OUTILS_DE_VENTE } from '../src/mcp/vente';
import { traiterMessage, type ContexteMcp } from '../src/mcp/serveur';
import { DROITS } from '../src/offres/offres';

/**
 * LE SAVOIR-FAIRE DU CSM POUR TOUTE IA BRANCHÉE AU SERVEUR (`get_playbook`, plan `2026-12-31-savoir-faire-pour-toute-ia`).
 *
 * 🔴 Fermé, `/mcp` répond comme avant : la relecture du plugin par OpenAI court, et l'outil n'est ouvert qu'aux espaces de
 * l'interrupteur. Ouvert, il rend la source unique du CSM, pour une IA qui n'a ni compétence ni fichier.
 */
const T = '11111111-1111-4111-8111-111111111111';
const bouchon = (): unknown => new Proxy(function () {} as never, {
  get: (_c, p) => (typeof p === 'symbol' || p === 'then' ? undefined : p === 'ouvertA' ? () => false : bouchon()),
  apply: () => bouchon(),
});
interface Cas { ouvert?: boolean; agence?: unknown; panne?: boolean; offre?: 'base' | 'entreprise'; sansInterrupteur?: boolean }
/** Les dépendances que le chemin d'une lecture touche, pour de vrai ; le reste, un bouchon. */
const deps = (o: Cas = {}): DepsMcp => new Proxy({}, {
  get: (_c, p) => (p === 'guide' ? (o.sansInterrupteur ? undefined : { ouvertA: (t: string) => t === T && (o.ouvert ?? true) })
    : p === 'offres' ? { offreDe: async () => { if (o.panne) throw new Error('base muette'); return { offre: o.offre ?? 'base', droits: DROITS[o.offre ?? 'base'], retourEnBaseLe: null, agence: o.agence ?? null }; } }
    : p === 'offre' ? { vue: async () => ({ devise: { code: 'eur' } }) }
    : p === 'numero' ? { abonnement: async () => null, suiteDuPro: async () => null }
    : bouchon()),
}) as DepsMcp;
const ia: ContexteMcp = { tenantId: T, scopes: ['mcp:read', 'mcp:write'], personne: { userId: 'u', autorisationId: 'a' }, acces: 'oauth:a' };
interface Vu { name: string; description: string; inputSchema: { properties?: Record<string, { enum?: string[]; description?: string }> }; annotations: Record<string, unknown> }
const rpc = (d: DepsMcp, ctx: ContexteMcp, method: string, params: unknown = {}) => traiterMessage(d, ctx, { jsonrpc: '2.0', id: 1, method, params });
const lister = async (d: DepsMcp, ctx: ContexteMcp): Promise<Vu[]> => ((await rpc(d, ctx, 'tools/list')) as { result: { tools: Vu[] } }).result.tools;
const instructions = async (d: DepsMcp, ctx: ContexteMcp): Promise<string> => ((await rpc(d, ctx, 'initialize')) as { result: { instructions: string } }).result.instructions;
interface Rendu { result?: { content: Array<{ type: string; text: string }>; isError: boolean; structuredContent?: { code?: string } }; error?: { code: number; message: string } }
const lire = async (d: DepsMcp, ctx: ContexteMcp, args: Record<string, unknown> = {}): Promise<Rendu> =>
  (await rpc(d, ctx, 'tools/call', { name: NOM_DU_GUIDE, arguments: args })) as Rendu;

/** Chaque appelant à qui le guide reste fermé, même dans un espace de l'interrupteur. */
const FERMES: ReadonlyArray<readonly [string, Cas, ContexteMcp]> = [
  ['un espace hors de l’interrupteur', { ouvert: false }, ia],
  ['un autre espace', {}, { ...ia, tenantId: '22222222-2222-4222-8222-222222222222' }],
  ['le CSM de la console', {}, { ...ia, via: 'csm' }],
  ['le catalogue d’une agence', {}, { ...ia, outils: OUTILS }],
  ['l’espace d’une agence ou d’un de ses marchands', { agence: { id: 'a' } }, ia],
  ['une offre illisible', { panne: true }, ia],
  // Les montages partiels des autres suites (`as unknown as DepsMcp`) : la porte ferme, elle ne fait pas tomber l'appel.
  ['un montage qui ne porte pas l’interrupteur', { sansInterrupteur: true }, ia],
];

describe('get_playbook : fermé, /mcp répond comme avant', () => {
  it.each(FERMES)('🔴 %s : ni listé, ni annoncé, ni appelable', async (_nom, cas, ctx) => {
    const outils = await lister(deps(cas), ctx);
    expect(outils.map((o) => o.name)).not.toContain(NOM_DU_GUIDE);
    // Une offre illisible fait lever la lecture des plafonds avant celle du guide : ses instructions se lisent ailleurs.
    if (cas.panne !== true) expect(await instructions(deps(cas), ctx)).not.toContain(NOM_DU_GUIDE);
    const r = await lire(deps(cas), ctx);
    expect(r.result).toBeUndefined();
    expect(r.error?.message).toContain('outil inconnu ou non autorisé');
  });

  it('🔴 l’ouvrir n’ajoute que lui : chaque autre outil sort identique, dans le même ordre', async () => {
    const ferme = await lister(deps({ ouvert: false }), ia);
    const ouvert = await lister(deps(), ia);
    expect(JSON.stringify(ouvert.filter((o) => o.name !== NOM_DU_GUIDE))).toBe(JSON.stringify(ferme));
    expect(ferme).toHaveLength(OUTILS.length);
    expect((await instructions(deps(), ia)).replace(` ${INSTRUCTION_DU_GUIDE}`, '')).toBe(await instructions(deps({ ouvert: false }), ia));
  });

  it('il n’est pas au catalogue tant qu’il est fermé : la documentation, les tarifs et le plugin ne le comptent pas', () => {
    expect(OUTILS.map((o: OutilMcp) => o.nom)).not.toContain(NOM_DU_GUIDE);
  });
});

describe('get_playbook : ouvert', () => {
  it('il est listé juste après l’état de l’espace, en lecture seule, avec la liste fermée de ses sujets', async () => {
    const outils = await lister(deps(), ia);
    expect(outils.slice(0, 2).map((o) => o.name)).toEqual(['get_setup_state', NOM_DU_GUIDE]);
    const lui = outils[1]!;
    expect(lui.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false, openWorldHint: false });
    expect(lui.inputSchema.properties?.topic?.enum).toEqual(sujetsDuGuide());
    expect(await instructions(deps(), ia)).toContain(INSTRUCTION_DU_GUIDE);
  });

  it('une clé d’API en lecture seule le reçoit aussi', async () => {
    const cle: ContexteMcp = { tenantId: T, scopes: ['mcp:read'], personne: null, acces: 'cle' };
    expect((await lister(deps(), cle)).map((o) => o.name)).toContain(NOM_DU_GUIDE);
  });

  it('sans sujet, la méthode ; chaque sujet annoncé se rend, en texte', async () => {
    const defaut = await lire(deps(), ia);
    expect(defaut.result?.isError).toBe(false);
    expect(defaut.result?.content[0]?.text).toBe(guidePourUneIa(SUJET_METHODE, { devise: 'eur', voit: () => true }));
    for (const sujet of sujetsDuGuide()) {
      const r = await lire(deps(), ia, { topic: sujet });
      expect(r.result?.isError, sujet).toBe(false);
      expect(r.result?.content[0]?.text.length, sujet).toBeGreaterThan(300);
      // Du texte tel quel, jamais une chaîne JSON sur une ligne.
      expect(r.result?.content[0]?.text.startsWith('"'), sujet).toBe(false);
    }
  });

  it('un sujet inconnu, ou une clé de trop, est refusé avec la liste', async () => {
    const inconnu = await lire(deps(), ia, { topic: 'besoins/inconnu' });
    expect(inconnu.result?.isError).toBe(true);
    expect(inconnu.result?.structuredContent?.code).toBe('invalid_args');
    expect(inconnu.result?.content[0]?.text).toContain('besoins/campagne');
    expect((await lire(deps(), ia, { sujet: 'methode' })).result?.structuredContent?.code).toBe('invalid_args');
  });
});

describe('le texte qu’une IA lit', () => {
  const sujets = sujetsDuGuide();
  const textes = sujets.map((s) => [s, guidePourUneIa(s, { soloEnVente: true }) ?? ''] as const);

  it('porte chaque besoin du catalogue, sa glose anglaise comprise', () => {
    for (const b of besoinsDe()) {
      expect(sujets, b.id).toContain(`besoins/${b.id}`);
      expect(GLOSES_DES_BESOINS[b.id], `la glose de ${b.id}`).toBeTruthy();
      expect(OUTIL_GUIDE.description).toContain(GLOSES_DES_BESOINS[b.id]!);
      expect(OUTIL_GUIDE.entree.properties.topic!.description).toContain(`besoins/${b.id}: `);
    }
    expect(Object.keys(GLOSES_DES_BESOINS).sort()).toEqual(besoinsDe().map((b) => b.id).sort());
  });

  it('🔴 ne renvoie ni à un fichier, ni à une compétence à suivre, ni à un geste du panneau de la console', () => {
    // Partout : aucun fichier du plugin, aucun outil de séance de la console.
    const jamais = /dans le dossier|dans le même dossier|\.md`|`(lire_besoin|lire_outils_du_client|lire_outil|lire_faq|lire_regles|lire_fiche|emmener|montrer|noter_besoin|chercher_outils|appeler_outil)`/;
    for (const [sujet, texte] of textes) expect(texte, sujet).not.toMatch(jamais);
    // La méthode : ni Claude Code, ni panneau ; « compétence » une seule fois, là où elle dit ce que le mot veut dire dans une recette.
    const laMethode = methode('ia');
    expect(laMethode).not.toMatch(/compétence|Claude|le panneau/);
    expect(guidePourUneIa(SUJET_METHODE)!.match(/compétence/g)).toHaveLength(1);
    // Les mêmes phrases, dans la compétence du plugin et la consigne de la console, les disent : le garde-fou mord.
    expect(methode('claude_code')).toMatch(/compétence/);
    expect(methode('claude_code')).toMatch(/Claude Code/);
    expect(methode('console')).toMatch(/`emmener`/);
    expect(fichiersDuCsm({ soloEnVente: true }).find((f) => f.chemin === 'besoins/agenda.md')!.contenu).toMatch(jamais);
  });

  it('ne renvoie qu’à des sujets qui existent', () => {
    const cite = /`((?:besoins|outils-du-client)\/[a-z_-]+|fiche-besoin|outils-du-client|regles-whatsapp)`/g;
    let vus = 0;
    for (const [sujet, texte] of textes) {
      for (const m of texte.matchAll(cite)) { vus += 1; expect(sujets, `${sujet} cite ${m[1]}`).toContain(m[1]); }
    }
    // La méthode cite chaque recette, la fiche, la table et les règles ; la table, chaque famille.
    expect(vus).toBeGreaterThanOrEqual(besoinsDe().length + 3 + 6);
  });

  it('une recette est celle du plugin, à ses renvois près : mêmes niveaux, mêmes offres, mêmes recettes de scénario', () => {
    const fichiers = new Map(fichiersDuCsm({ soloEnVente: true }).map((f) => [f.chemin, f.contenu]));
    for (const b of besoinsDe()) {
      const plugin = fichiers.get(`besoins/${b.id}.md`)!;
      const guide = guidePourUneIa(`besoins/${b.id}`, { soloEnVente: true })!;
      const niveaux = (t: string) => t.split('\n').filter((l) => l.startsWith('#### Niveau'));
      expect(niveaux(guide), b.id).toEqual(niveaux(plugin));
      const json = (t: string) => [...t.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => m[1]);
      // Un niveau qu'une compétence mène se propose sans sa recette ; les autres la gardent, octet pour octet.
      for (const r of json(guide)) expect(json(plugin), b.id).toContain(r);
    }
  });

  it('🔴 un niveau dont la connexion ne porte pas les outils se propose sans se construire', () => {
    const avecScenario = besoinsDe().find((b) => b.niveaux.some((n) => n.competence === undefined && n.recette !== undefined && n.outils.includes('create_scenario')))!;
    const tout = guidePourUneIa(`besoins/${avecScenario.id}`, { soloEnVente: true, voit: () => true })!;
    expect(tout).toBe(guidePourUneIa(`besoins/${avecScenario.id}`, { soloEnVente: true }));
    expect(tout).not.toContain('ne se construit pas depuis cette connexion');
    const sans = guidePourUneIa(`besoins/${avecScenario.id}`, { soloEnVente: true, voit: (n) => n !== 'create_scenario' })!;
    expect(sans).toContain('ne se construit pas depuis cette connexion');
    expect(sans).not.toContain('`create_scenario` en brouillon');
    // Le niveau reste proposé, avec son offre : seul ce qui le construit disparaît.
    expect(sans.split('\n').filter((l) => l.startsWith('#### Niveau'))).toEqual(tout.split('\n').filter((l) => l.startsWith('#### Niveau')));
  });

  it('🔴 par le serveur, une clé en lecture seule ne reçoit aucune recette à construire', async () => {
    const cle: ContexteMcp = { tenantId: T, scopes: ['mcp:read'], personne: null, acces: 'cle' };
    const r = await lire(deps(), cle, { topic: 'besoins/rappel_rendez_vous' });
    expect(r.result?.content[0]?.text).toContain('ne se construit pas depuis cette connexion');
    expect(r.result?.content[0]?.text).not.toContain('```json');
    // Une personne derrière un jeton, lecture et écriture : la recette entière, celle de la compétence.
    const entier = (await lire(deps(), ia, { topic: 'besoins/rappel_rendez_vous' })).result?.content[0]?.text;
    expect(entier).toBe(guidePourUneIa('besoins/rappel_rendez_vous', { devise: 'eur' }));
    expect(entier).toContain('```json');
    expect(entier).not.toContain('ne se construit pas depuis cette connexion');
  });

  it('sa description est en anglais, sans consigne à l’impératif', () => {
    for (const t of [OUTIL_GUIDE.description, OUTIL_GUIDE.annotations.title, OUTIL_GUIDE.entree.properties.topic!.description!, INSTRUCTION_DU_GUIDE]) {
      expect(t).not.toMatch(/[àâçéèêëîïôùûœ]/i);
      expect(t).not.toMatch(/tell the (user|person)|ask the (user|person)|you must|you should|make sure to|do not forget|always call|never call|first call|always pass|your last message/i);
    }
  });
});

/**
 * CE QUE CHATGPT ET CODEX LISENT (lot 2) : la variante sans vente, rendue par le VRAI serveur, donc après ses filtres
 * (`reponseOpenai`, `sansLienDeVente`). Règle 5.1 de l'annuaire d'OpenAI : rien ne se vend dans ChatGPT, aucune formule
 * ni aucun prix ne s'y nomme ; la compétence `accompagner` est hors de leur plugin pour cette raison.
 */
describe('get_playbook pour un client d’OpenAI : ni formule, ni prix, rien à vendre', () => {
  const openai: ContexteMcp = { ...ia, sansVente: true };
  const rendu = async (sujet: string, cas: Cas = {}): Promise<string> => {
    const r = await lire(deps(cas), openai, { topic: sujet });
    expect(r.result?.isError, sujet).toBe(false);
    return r.result!.content.map((c) => c.text).join('\n');
  };

  it('il le reçoit, et ses instructions le disent', async () => {
    expect((await lister(deps(), openai)).slice(0, 2).map((o) => o.name)).toEqual(['get_setup_state', NOM_DU_GUIDE]);
    expect(await instructions(deps(), openai)).toContain(INSTRUCTION_DU_GUIDE);
    expect(await instructions(deps({ ouvert: false }), openai)).not.toContain(NOM_DU_GUIDE);
  });

  /**
   * Un nom de formule NU, quelle que soit la tournure : « en Pro », « Free comprise », « le Business ». Le mot « Business »
   * reste dans le nom des produits de Meta et de Google, et dans un libellé de WhatsApp Manager (« Business Support Home »). Les tables des outils du client nomment les offres des AUTRES
   * (« HubSpot, offre Free »), et la fiche de besoin en donne un exemple (« Calendly Free ») : nos formules se cherchent ailleurs.
   */
  const FORMULE_NUE = /\b(?:Free|Solo|Pro|Entreprise)\b|(?<!WhatsApp |Meta |Google )\bBusiness\b(?! Agent| Platform| Manager| Support)/;
  const VENTE = /€|Stripe|HT par mois|sur devis|top-up|\brecharg|essai (gratuit|sans carte|de \d+ jours)|attendre_formule/i;

  // Les deux bouts : en Free, presque tout niveau se propose sans se construire ; en Entreprise, chacun sort en entier,
  // prérequis, gestes, construction, test et recette compris.
  it.each(['base', 'entreprise'] as const)('🔴 espace en %s : aucun sujet ne nomme une de nos formules, un prix, une page de paiement ni un outil qui vend', async (offre) => {
    const vend = [...OUTILS_DE_VENTE, 'get_credit'];
    for (const sujet of sujetsDuGuide()) {
      const texte = await rendu(sujet, { offre });
      expect(texte, sujet).not.toMatch(VENTE);
      for (const n of vend) expect(new RegExp(`\\b${n}\\b`).test(texte), `${sujet} nomme ${n}`).toBe(false);
      if (!sujet.startsWith('outils-du-client')) {
        const fuite = FORMULE_NUE.exec(texte.replaceAll('Calendly Free', ''));
        expect(fuite === null ? null : texte.slice(Math.max(0, fuite.index - 60), fuite.index + 40), sujet).toBeNull();
      }
    }
  });

  it('chaque tournure remplacée existe encore dans le texte avec vente, et son remplacement ne nomme rien', () => {
    const avecVente = sujetsDuGuide().map((s) => guidePourUneIa(s, { soloEnVente: true }) ?? '').join('\n');
    for (const [avant, apres] of TOURNURES_SANS_FORMULE) {
      expect(avecVente.includes(avant), avant).toBe(true);
      expect(apres, avant).not.toMatch(FORMULE_NUE);
      expect(apres, avant).not.toMatch(VENTE);
    }
  });

  it('le garde-fou mord : la variante avec vente, elle, nomme des formules, des prix et des outils qui vendent', () => {
    const avecVente = sujetsDuGuide().map((s) => guidePourUneIa(s, { soloEnVente: true }) ?? '').join('\n');
    expect(avecVente).toMatch(/Offre Solo \(/);
    expect(avecVente).toMatch(/€ HT par mois/);
    expect(avecVente).toMatch(/`subscribe_pro`/);
    expect(avecVente).toMatch(/`get_credit`/);
    expect(avecVente).toMatch(/ en offre Pro/);
    // Les tournures que la première version du filtre laissait passer (relecture du lot) : le garde-fou strict les voit.
    for (const nue of ['dans la console, en Pro ; en Free', '(en Pro, la carte Shopify', 'Un garage automobile en Pro,', 'Free comprise', 'Recharger le crédit IA']) {
      expect(avecVente, nue).toContain(nue);
      expect(FORMULE_NUE.test(nue) || VENTE.test(nue), nue).toBe(true);
    }
  });

  it('🔴 un niveau au-dessus de la formule de l’espace se propose sans se construire ; compris, il garde sa recette', async () => {
    const base = await rendu('besoins/rappel_rendez_vous');
    expect(base).toContain('n’est pas compris dans la formule de cet espace');
    const entreprise = await rendu('besoins/rappel_rendez_vous', { offre: 'entreprise' });
    expect(entreprise).not.toContain('n’est pas compris dans la formule de cet espace');
    expect(entreprise).toContain('- Compris dans la formule de cet espace.');
    expect(entreprise).toContain('```json');
    // Chaque niveau dit l'un ou l'autre, celui qu'une compétence du plugin mène compris ; et ce plugin-là n'est pas cité.
    for (const b of besoinsDe()) {
      for (const offre of ['base', 'entreprise'] as const) {
        const niveaux = (await rendu(`besoins/${b.id}`, { offre })).split('#### Niveau').slice(1);
        expect(niveaux).toHaveLength(b.niveaux.length);
        for (const n of niveaux) {
          // Le dernier niveau porte aussi les cas types du besoin : on ne lit que jusqu'à eux.
          const corps = n.split('Les deux cas types')[0]!;
          expect(/Compris dans la formule de cet espace|n’est pas compris dans la formule de cet espace/.test(corps), `${b.id} ${offre} : ${n.slice(0, 50)}`).toBe(true);
          expect(corps, b.id).not.toMatch(/plugin Messaging Me/);
        }
      }
    }
    // Les mêmes niveaux, dans le même ordre, sans leur offre : seul ce qui les construit change.
    const titres = (t: string) => t.split('\n').filter((l) => l.startsWith('#### Niveau'));
    expect(titres(base)).toEqual(titres(entreprise));
    for (const t of titres(base)) expect(t).not.toMatch(/Offre/);
    // Un niveau fermé ne livre ni sa recette ni ses outils.
    const ferme = base.split('#### Niveau').find((n) => n.includes('n’est pas compris dans la formule'))!;
    expect(ferme).not.toContain('```json');
    expect(ferme).not.toContain('Ce que vous faites, dans l’ordre');
  });

  it('une lecture que sa connexion ne porte pas se demande à la personne', async () => {
    // Un niveau que ChatGPT construit (aucun de ses outils ne lui est masqué), mais dont un prérequis se vérifie par `get_credit`.
    const avecCredit = besoinsDe().find((b) => b.niveaux.some((n) => n.competence === undefined
      && n.outils.every((o) => !OUTILS_HORS_OPENAI.has(o)) && n.prerequis.some((p) => p.verifiePar === 'get_credit')))!;
    const texte = await rendu(`besoins/${avecCredit.id}`, { offre: 'entreprise' });
    expect(texte).toContain('cette connexion n’en a pas la lecture');
    // Claude, lui, garde la lecture.
    expect(guidePourUneIa(`besoins/${avecCredit.id}`, { voit: () => true })).toContain('(`get_credit`)');
  });

  it('la méthode garde ses étapes, sans la vente', async () => {
    const sans = await rendu(SUJET_METHODE);
    const avec = guidePourUneIa(SUJET_METHODE, { soloEnVente: true })!;
    const etapes = (t: string) => t.split('\n').filter((l) => /^\d+\. \*\*/.test(l)).map((l) => l.slice(0, 20));
    expect(etapes(sans)).toEqual(etapes(avec));
    expect(etapes(sans).length).toBeGreaterThanOrEqual(11);
    expect(sans).toContain('sans nommer de formule ni de');
    expect(sans).not.toContain('Les offres, dans l’ordre');
    // Les outils du paiement et du code lui sont masqués : la méthode ne promet pas un lien que l'outil ne rendra pas.
    expect(avec).toContain('un paiement, un code reçu par SMS');
    expect(sans).not.toContain('un paiement, un code reçu par SMS');
    expect(sans).toContain('sinon dites que cela se fait dans la console Messaging Me');
    // La fiche de besoin perd la liste fermée de nos formules, pas l'offre du client chez son éditeur.
    const fiche = await rendu('fiche-besoin');
    expect(fiche).not.toMatch(/"solo"|"entreprise"/);
    expect(fiche).toContain('Calendly Free');
    expect(guidePourUneIa('fiche-besoin')).toMatch(/"solo"/);
  });
});
