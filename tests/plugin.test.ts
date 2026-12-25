import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { vueDuClient } from '../src/agences/vue-client';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import { CATALOGUE_MCP } from '../web/lib/partage/catalogue-mcp';
import { API_PUBLIQUE, AUTORISATION_CODEX, COMMANDE_DEMARRAGE, COMMANDES_CODEX, COMMANDES_PLUGIN, SERVEUR_PLUGIN_MCP } from '../web/lib/demarrer';
import { AVERTISSEMENTS, OUTILS_DE_L_ETAPE, etatMiseEnService, type EtatMiseEnService } from '../src/mcp/mise-en-service';
import { STATUT_PAR_CODE } from '../src/api/erreurs';
import { OUTILS_SURS } from '../src/agent/reglages';
import { QUOTAS_API_DEFAUT } from '../src/api/quotas';
import { commandesPubliees } from '../scripts/plugin/generer';
import { commandeLue, monterReprise, page } from './reprise-faux';
import { nomsConnusDuCsm } from './csm-noms';
import { CATALOGUE } from '../src/csm/catalogue';
import { metadonneesServeur } from '../src/oauth/metadonnees';
import { OUTILS_DES_OFFRES } from '../src/mcp/vente';
import { OUTILS_HORS_OPENAI } from '../src/mcp/openai';
import { RACINE_HORS_OPENAI, SKILLS_HORS_OPENAI } from '../scripts/plugin/zip-openai';
import { MODES_NUMERO } from '../web/lib/partage/parcours-numero';
import { QUESTION_APPLICATION, QUESTION_COMPTE, QUESTION_DEPLOIEMENT, QUESTION_FOURNIR, QUESTION_MEME_NUMERO, QUESTION_NUMERO } from '../web/lib/questions-numero';
import { NOMS_OUTILS_AGENCE } from '../src/mcp/outils-agence';

/**
 * LE PLUGIN CLAUDE CODE (lot 10), tel qu'il part dans `messagingme/messagingme-plugin` : ce dossier est copié tel
 * quel par `.github/workflows/plugin.yml`. Ce que la doc de Claude Code exige (lue le 2026-10-12) et ce que nos outils
 * permettent, vérifié ici parce qu'un plugin faux ne se voit qu'à l'installation, chez quelqu'un d'autre.
 */
const PLUGIN = resolve(__dirname, '..', 'plugin');
const json = <T>(p: string): T => JSON.parse(readFileSync(resolve(PLUGIN, p), 'utf8')) as T;
const NOM = 'messagingme';
const PREFIXE = `mcp__plugin_${NOM}_${NOM}__`;

const SKILLS = readdirSync(resolve(PLUGIN, 'skills')).map((nom) => {
  const texte = readFileSync(resolve(PLUGIN, 'skills', nom, 'SKILL.md'), 'utf8');
  const [, entete = '', corps = ''] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(texte) ?? [];
  const champ = (c: string) => new RegExp(`^${c}: (.*)$`, 'm').exec(entete)?.[1]?.trim();
  return { nom, entete, corps, champ };
});

describe('la fiche du répertoire de Claude (spec 2026-10-14-repertoire-claude-design.md)', () => {
  const manifeste = () => json<Record<string, string> & { icon: string }>('.claude-plugin/plugin.json');

  it('🔴 le manifeste porte la licence, l’icône et les liens que la fiche du répertoire exige, en https', () => {
    // La licence est BLOQUANTE à la soumission ; le reste alimente la fiche (Claude Code ignore ces champs).
    const p = manifeste();
    expect(p.license).toBe('MIT');
    expect(existsSync(resolve(PLUGIN, 'LICENSE'))).toBe(true);
    expect(p.icon).toMatch(/^\.\/[a-z-]+\.(svg|png)$/);
    expect(existsSync(resolve(PLUGIN, p.icon))).toBe(true);
    expect(p.displayName).toBe('Messaging Me');
    for (const champ of ['homepage', 'documentationUrl', 'supportUrl', 'privacyPolicyUrl', 'termsOfServiceUrl']) {
      expect(p[champ], champ).toMatch(/^https:\/\/[a-z.]+\//);
    }
  });

  it('le README dit ce que le plugin envoie et récupère, avec les mêmes liens, en plus de 40 mots hors code', () => {
    const p = manifeste();
    const lisezmoi = readFileSync(resolve(PLUGIN, 'README.md'), 'utf8');
    const horsCode = lisezmoi.replace(/```[\s\S]*?```/g, '');
    expect(horsCode.split(/\s+/).filter(Boolean).length).toBeGreaterThan(40);
    expect(lisezmoi).toMatch(/^## Data and privacy$/m);
    expect(lisezmoi).toContain(p.privacyPolicyUrl);
    expect(lisezmoi).toContain(p.termsOfServiceUrl);
  });
});

describe('les manifestes', () => {
  it('le plugin, son entrée au catalogue et le serveur portent le même nom', () => {
    const plugin = json<{ name: string; version: string; author: { name: string } }>('.claude-plugin/plugin.json');
    const catalogue = json<{ name: string; owner: { name: string }; plugins: Array<{ name: string; source: string }> }>('.claude-plugin/marketplace.json');
    expect(plugin.name).toBe(NOM);
    expect(catalogue.name).toBe(NOM);
    expect(catalogue.plugins).toEqual([expect.objectContaining({ name: NOM, source: './' })]);
    // Face au public, l'éditeur est SmartLink (CLAUDE.md global).
    expect(plugin.author.name).toBe('SmartLink');
    expect(catalogue.owner.name).toBe('SmartLink');
    // La version fige les installations jusqu'à son changement : la publication refuse un contenu neuf sans elle.
    expect(plugin.version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('🔴 le serveur est l’API publique, sans clé ni en-tête : l’autorisation passe par OAuth', () => {
    const mcp = json<{ mcpServers: Record<string, { type: string; url: string; headers?: unknown; extensions?: unknown }> }>('.mcp.json');
    expect(Object.keys(mcp.mcpServers)).toEqual([NOM]);
    const { extensions: _openai, ...serveur } = mcp.mcpServers[NOM]!;
    expect(serveur).toEqual({ type: 'http', url: `${API_PUBLIQUE}/mcp` });
  });

  it('l’OAuth annoncé à OpenAI est celui que le serveur publie : ses deux adresses, et la fiche d’identité (cimd)', () => {
    // L'annuaire de plugins d'OpenAI exige ce bloc même quand le serveur publie ses métadonnées (doc « submission », lue le
    // 2026-12-15) : il se DÉRIVE de `metadonneesServeur`, sinon une adresse renommée laisserait ChatGPT sur l'ancienne.
    // Claude Code ignore la clé `extensions` : mesuré le 2026-12-15, `claude --plugin-dir plugin mcp list` (configuration
    // jetable) charge le serveur, et le laisse tomber dès que `.mcp.json` est faux.
    const mcp = json<{ mcpServers: Record<string, { extensions?: Record<string, { auth?: unknown }> }> }>('.mcp.json');
    const meta = metadonneesServeur(API_PUBLIQUE);
    expect(meta.client_id_metadata_document_supported).toBe(true);
    expect(mcp.mcpServers[NOM]!.extensions?.['com.openai']?.auth).toEqual({
      type: 'oauth', authorizationUrl: meta.authorization_endpoint, tokenUrl: meta.token_endpoint, client: { mode: 'cimd' },
    });
  });
});

describe('🔴 ce que la console et la vitrine font taper (lot 10, B) est ce que le plugin publie', () => {
  it('les deux commandes, le lancement et le nom du serveur dans /mcp viennent des manifestes', () => {
    const plugin = json<{ name: string; repository: string }>('.claude-plugin/plugin.json');
    const catalogue = json<{ name: string }>('.claude-plugin/marketplace.json');
    const [serveur] = Object.keys(json<{ mcpServers: Record<string, unknown> }>('.mcp.json').mcpServers);
    // La forme HTTPS complète, jamais `owner/repo`, qui fait cloner en SSH et échoue sans clé GitHub (2026-11-11).
    const adresse = `${plugin.repository.replace(/\.git$/, '')}.git`;
    expect(adresse).toMatch(/^https:\/\/github\.com\//);
    expect(COMMANDES_PLUGIN).toEqual([`/plugin marketplace add ${adresse}`, `/plugin install ${plugin.name}@${catalogue.name}`]);
    expect(COMMANDE_DEMARRAGE).toBe(`/${plugin.name}:demarrer`);
    expect(SKILLS.map((s) => s.nom)).toContain('demarrer');
    expect(SERVEUR_PLUGIN_MCP).toBe(`plugin:${plugin.name}:${serveur}`);
    // Le README publié dit les mêmes.
    const lisezmoi = readFileSync(resolve(PLUGIN, 'README.md'), 'utf8');
    for (const c of [...COMMANDES_PLUGIN, COMMANDE_DEMARRAGE, SERVEUR_PLUGIN_MCP]) expect(lisezmoi, c).toContain(c);
  });

  it('🔴 le même plugin dans Codex (mesuré le 2026-11-08) : ses commandes viennent des mêmes manifestes, et le README les dit', () => {
    const plugin = json<{ name: string; repository: string }>('.claude-plugin/plugin.json');
    const catalogue = json<{ name: string }>('.claude-plugin/marketplace.json');
    const [serveur] = Object.keys(json<{ mcpServers: Record<string, unknown> }>('.mcp.json').mcpServers);
    // La forme HTTPS complète, jamais `owner/repo`, qui fait cloner en SSH et échoue sans clé GitHub (2026-11-11).
    const adresse = `${plugin.repository.replace(/\.git$/, '')}.git`;
    expect(adresse).toMatch(/^https:\/\/github\.com\//);
    expect(COMMANDES_CODEX).toEqual([`codex plugin marketplace add ${adresse}`, `codex plugin add ${plugin.name}@${catalogue.name}`]);
    expect(AUTORISATION_CODEX).toBe(`codex mcp login ${serveur}`);
    const lisezmoi = readFileSync(resolve(PLUGIN, 'README.md'), 'utf8');
    for (const c of [...COMMANDES_CODEX, AUTORISATION_CODEX]) expect(lisezmoi, c).toContain(c);
  });

  it('🔴 les skills qui démarrent donnent la commande de Codex à côté de l’autorisation par /mcp', () => {
    // Chaque section qui fait autoriser le serveur (`/mcp`, puis le serveur, puis Authenticate) donne aussi Codex. La
    // section du serveur ajouté à la main en garde une de plus : elle est propre à Claude Code (`claude mcp remove`).
    const sections = (texte: string) => texte.split(/\n## /).filter((s) => /`\/mcp`, select/.test(s));
    for (const nom of ['mise-en-service', 'demarrer']) {
      const s = sections(SKILLS.find((x) => x.nom === nom)!.corps);
      expect(s.length, nom).toBeGreaterThan(0);
      for (const section of s) expect(section, `${nom} : ${section.slice(0, 40)}`).toContain(AUTORISATION_CODEX);
    }
  });
});

describe('les skills', () => {
  it('chacune a son nom, celui de son dossier, et une description', () => {
    // Les sept écrites à la main (le connecteur Shopify depuis le 2026-10-21, WooCommerce au lot 2, l'agence le 2026-12-24), puis les commandes de cas générées depuis le
    // registre (lot 6 bis, livraison D), et la compétence du CSM générée depuis `src/csm/` (livraison 9 du lot 2 du CSM).
    expect(SKILLS.map((s) => s.nom).sort()).toEqual(['accompagner', 'agence', 'demarrer', 'faq', 'mise-en-service', 'regles-whatsapp', 'shopify', 'woocommerce', ...commandesPubliees()].sort());
    for (const s of SKILLS) {
      expect(s.champ('name'), s.nom).toBe(s.nom);
      expect((s.champ('description') ?? '').length, s.nom).toBeGreaterThan(40);
      // L'en-tête est du YAML : « : » ou « # » précédés d'une espace y casseraient la description en silence.
      expect(s.champ('description'), s.nom).not.toMatch(/: | #/);
    }
  });

  it('🔴 la ligne de crédit se prend depuis Claude (plan 2026-11-13) : Pro, puis take_credit_line, puis le lien, jamais l’inverse', () => {
    const texte = readFileSync(resolve(PLUGIN, 'skills', 'mise-en-service', 'SKILL.md'), 'utf8');
    const q2 = texte.slice(texte.indexOf('**"How do you want to pay for your Meta messages?"**'), texte.indexOf('4. **The wait.**'));
    expect(q2).toMatch(/take_credit_line/);
    expect(q2.indexOf('subscribe_pro')).toBeGreaterThan(-1);
    expect(q2.indexOf('subscribe_pro')).toBeLessThan(q2.indexOf('take_credit_line'));
    expect(q2.indexOf('take_credit_line')).toBeLessThan(q2.indexOf('start_whatsapp_connection'));
    // Plus de renvoi vers l'onglet de la console pour la PRISE, ni d'interdiction de l'ouvrir d'ici.
    expect(q2).not.toMatch(/never offer to buy the option/);
    expect(q2).not.toMatch(/it is taken in the console/);
  });

  it('🔴 aucune skill ne pose les questions du numéro ni ne nomme une voie : elle donne le lien, la page demande (plan 2026-12-25)', () => {
    // Le Markdown passe à la ligne au milieu d'une phrase : les blancs se comparent un pour un.
    const plat = (t: string) => t.replace(/\s+/g, ' ');
    const questions = [QUESTION_COMPTE, QUESTION_APPLICATION, QUESTION_MEME_NUMERO, QUESTION_DEPLOIEMENT, QUESTION_FOURNIR, QUESTION_NUMERO].map((q) => plat(q.texte.en));
    expect(questions).toEqual(expect.arrayContaining(['Do you use the WhatsApp Business app?', 'Would you like us to provide a number?']));
    for (const s of SKILLS) {
      const corps = plat(s.corps);
      for (const q of questions) expect(corps, `${s.nom} pose « ${q} »`).not.toContain(q);
      // Le mot « coexistence » reste permis hors des accents graves (la règle de ne jamais l'écrire à la personne).
      for (const m of MODES_NUMERO) expect(corps, `${s.nom} nomme la voie ${m}`).not.toContain(`\`${m}\``);
      expect(corps, `${s.nom} : un champ que get_setup_state ne rend plus`).not.toContain('numero.reprise');
    }
    expect(plat(SKILLS.find((s) => s.nom === 'mise-en-service')!.corps)).toContain('Call `start_whatsapp_connection`, with no parameter.');
  });

  it('🔴 aucun outil du serveur ne renvoie à la skill pour les questions du numéro : une IA sans plugin ne l’a pas', () => {
    for (const o of OUTILS) expect(JSON.stringify([o.description, o.entree]), o.nom).not.toMatch(/setup skill|the skill asks/i);
  });

  it('/messagingme:demarrer est réservé à la personne : Claude ne le lance pas de lui-même', () => {
    expect(SKILLS.find((s) => s.nom === 'demarrer')!.champ('disable-model-invocation')).toBe('true');
  });

  it('🔴 chaque nom en code d’une skill existe : un outil du catalogue, ou un nom que le code porte', async () => {
    // Ce qu'une skill peut nommer d'autre qu'un outil, DÉRIVÉ du code : renommer une étape, un champ de get_setup_state,
    // un argument d'outil ou un code de refus laisse sinon la skill périmée et ce test vert.
    // Les champs que rend `list_templates` (le prix de Meta, plan 2026-11-06), par le VRAI outil sur une grille d'exemple.
    const sortieListe = await OUTILS.find((o) => o.nom === 'list_templates')!.executer({
      modeles: {
        lister: async () => [],
        grilleMeta: async () => ({ id: 'g', enVigueurLe: '2026-10-01', tarifs: [{ marche: 'FR', categorie: 'utility', palier: 0, prixMicroEur: 1 }] }),
      },
    } as unknown as DepsMcp, 't', {}, null);
    // Les champs que rend `take_credit_line` quand l'option est déjà prise (`deja_prise`, plan 2026-11-13), par le VRAI outil.
    const sortieOption = await OUTILS.find((o) => o.nom === 'take_credit_line')!.executer({
      offre: { option: { etat: async () => ({ statut: 'actif', places: 1 }), ouvrir: async () => { throw new Error('pas d’ouverture'); } } },
      couteux: { consommer: async () => ({ accepte: true, attenteMs: 0 }) },
    } as unknown as DepsMcp, 't', {}, { userId: 'u', autorisationId: 'a' });
    // Les champs que rend `subscribe_pro` quand il ouvre l'essai sans carte (`essai_fin_le`, 2026-12-17), par le VRAI outil.
    const sortieEssai = await OUTILS.find((o) => o.nom === 'subscribe_pro')!.executer({
      offre: { pro: { ouvrir: async () => ({ ok: true, valeur: { url: 'https://console.messagingme.app/offre', portail: false, essai: { finLe: '2026-12-31T12:00:00.000Z' } } }) } },
      couteux: { consommer: async () => ({ accepte: true, attenteMs: 0 }) },
    } as unknown as DepsMcp, 't', { periodicite: 'mois' }, { userId: 'u', autorisationId: 'a' });
    // Les comptes que rendent l'aperçu et l'état du rattrapage des commandes (segments Shopify, lot 5b : `records_to_create`,
    // `free_places`...), par les VRAIS outils sur le faux du rattrapage.
    const reprise = monterReprise({ pages: { '': page([commandeLue(1)], null) } });
    const depsReprise = { shopify: { reprise: reprise.deps }, couteux: { consommer: async () => ({ accepte: true, attenteMs: 0 }) } } as unknown as DepsMcp;
    const personne = { userId: 'u', autorisationId: 'a' };
    const sortieApercu = await OUTILS.find((o) => o.nom === 'preview_shopify_order_history')!.executer(depsReprise, 't', {}, personne);
    await OUTILS.find((o) => o.nom === 'import_shopify_order_history')!.executer(depsReprise, 't', {}, personne);
    const sortieRattrapage = await OUTILS.find((o) => o.nom === 'get_shopify_order_history')!.executer(depsReprise, 't', {}, personne);
    const clesRendues = (o: unknown): string[] => (o !== null && typeof o === 'object')
      ? Object.entries(o).flatMap(([k, v]) => [k, ...clesRendues(Array.isArray(v) ? v[0] : v)]) : [];
    // Ce que `get_setup_state` lit À CÔTÉ de l'étape (`lireMiseEnService`) : le nom de l'espace, « Bien démarrer » et les
    // boutons en attente (plan 2026-12-07-boutons-en-attente.md), sous leur type, comme les rend l'outil.
    const aCote: Pick<EtatMiseEnService, 'nom_espace' | 'bien_demarrer' | 'boutons_en_attente'> = {
      nom_espace: 'Espace',
      bien_demarrer: { numero: true, outil: false, scenario_ou_campagne: false, agent: false, bulle: false },
      boutons_en_attente: [{ go_live_id: 'g', bouton: 'B', lien: 'https://console.messagingme.app/mise-en-ligne?id=g', expire_le: 'e' }],
    };
    const exemple = etatMiseEnService({
      offre: { offre: 'free', fonctions: [] }, soldeMicroEur: 0,
      // Bloqué pour sa carte : l'exemple rend aussi `etapes_carte_meta`, que la skill nomme.
      numero: { fourni: '+44', code: null, connecte: { chiffres: '44', aActiver: false, paiementBloque: true }, abonnement: null, inclusDansLePro: false },
      agents: [{ id: 'a', label: 'A', status: 'draft', nbManques: 1 }, { id: 'b', label: 'B', status: 'active', nbManques: null },
        { id: 'c', label: 'C', status: 'disabled', nbManques: null }],
      reglages: { mbaEnabled: false, repondeurMode: 'equipe', repondeurAgentId: null, repondeurWorkflowId: null, repondeurAdresseId: null },
      widgets: [{ id: 'w', nom: 'W', actif: true }],
      // Une Entreprise (Crédit IA illimité, lot B) : l'exemple rend aussi `credit_illimite`, que la skill nomme.
      creditIa: { illimite: true, plafondAtteint: false },
    });
    // Ce que `list_clients` dit d'un client que le crédit de l'agence ne paie plus (0389), par la VRAIE vue.
    const sortieClient = vueDuClient({
      id: 'c', code: 'c', nom: 'C', formule: 'base', sansCredit: true, formulePayee: null, utilisateurs: 1, numero: null, creditMessagesMicroEur: 0,
      ia: { mode: 'aucune', donneMicroEur: 0, resteMicroEur: 0, coutDuMoisMicroEur: 0 }, ligne: { etat: null, jusquAu: null, numeroDessus: false },
    } as unknown as Parameters<typeof vueDuClient>[0]);
    const arguments_ = OUTILS.flatMap((o) => Object.keys((o.entree as { properties?: object }).properties ?? {}));
    // Les valeurs permises d'un argument (le mode `business_hours` de set_transfer_mode, par exemple), et celles des éléments
    // d'un argument liste (les données Shopify de set_shopify_message).
    const valeurs = OUTILS.flatMap((o) => Object.values((o.entree as { properties?: Record<string, { enum?: unknown[]; items?: { enum?: unknown[] } }> }).properties ?? {})
      .flatMap((p) => [...(p.enum ?? []), ...(p.items?.enum ?? [])].filter((v): v is string => typeof v === 'string')));
    const connus = new Set<string>([
      ...Object.keys(CATALOGUE_MCP), ...Object.keys(OUTILS_DE_L_ETAPE), ...AVERTISSEMENTS, ...clesRendues(exemple), ...clesRendues(aCote), ...clesRendues(sortieListe), ...clesRendues(sortieOption),
      ...clesRendues(sortieApercu), ...clesRendues(sortieRattrapage), ...clesRendues(sortieEssai), ...clesRendues(sortieClient),
      ...arguments_, ...valeurs, ...NOMS_OUTILS_AGENCE, ...OUTILS_SURS, ...Object.keys(STATUT_PAR_CODE),
    ]);
    // La compétence du CSM (lot 2) nomme aussi ce que son catalogue déclare : la liste partagée avec ses propres gardes.
    const duCsm = new Set([...connus, ...nomsConnusDuCsm(CATALOGUE)]);
    for (const s of SKILLS) {
      const c = s.nom === 'accompagner' ? duCsm : connus;
      for (const m of s.corps.matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)) expect(c.has(m[1]!), `${s.nom} : ${m[1]}`).toBe(true);
    }
  });

  it('🔴 aucune skill ne chiffre un prix de Meta (des centimes par message) : seule la FAQ en parle, par la grille', () => {
    for (const s of SKILLS) expect(s.corps, s.nom).not.toMatch(/\b0[,.]\d|\bcts?\b|centimes?|\bcents?\b|\$\s*\d|\d\s*\$/);
  });

  it('🔴 la skill des règles dit le quota du jour de l’API sans le chiffrer (une limite invisible, spec offres v2)', () => {
    const corps = SKILLS.find((s) => s.nom === 'regles-whatsapp')!.corps;
    expect(corps).not.toContain(`${QUOTAS_API_DEFAUT.envois.toLocaleString('en-US')} sends a day`);
    expect(corps).not.toMatch(/\d[\d,]* (sends|templates|replies) a day/);
    expect(corps).toMatch(/templates and free-form\s+replies are counted separately/i);
    expect(corps).toContain('quota_exceeded');
  });

  it('🔴 les étapes nommées par la skill de mise en service sont celles de get_setup_state', async () => {
    const { OUTILS_DE_L_ETAPE } = await import('../src/mcp/mise-en-service');
    const corps = SKILLS.find((s) => s.nom === 'mise-en-service')!.corps;
    for (const etape of Object.keys(OUTILS_DE_L_ETAPE)) expect(corps, etape).toContain(etape);
  });

  it('🔴 allowed-tools ne pré-autorise que des lectures et l’attente du numéro, sous leur nom complet', () => {
    const lectures = new Set(OUTILS.filter((o) => o.annotations.readOnlyHint === true).map((o) => o.nom));
    for (const s of SKILLS) {
      const permis = s.champ('allowed-tools');
      if (permis === undefined) continue;
      for (const nom of permis.split(',').map((x) => x.trim())) {
        expect(nom.startsWith(PREFIXE), nom).toBe(true);
        const outil = nom.slice(PREFIXE.length);
        expect(Object.keys(CATALOGUE_MCP), nom).toContain(outil);
        expect(lectures.has(outil) || outil === 'watch_whatsapp_connection', `${outil} écrit : jamais pré-autorisé`).toBe(true);
      }
    }
  });
});

describe('l’annuaire de plugins d’OpenAI (ChatGPT, Codex) : `.codex-plugin/plugin.json`, lu aussi par Codex', () => {
  // Les limites de la soumission publique (doc « submission » et « submission-errors » d'OpenAI, lues le 2026-12-15). Le
  // dossier : `docs/OPENAI-ANNUAIRE-PLUGINS-2026-12-15.md`.
  type Cas = { description: string; prompt: string; tools_triggered?: string; expected_behavior?: string };
  const codex = () => json<{
    name: string; version: string; skills: string; mcpServers: string;
    interface: Record<string, string> & {
      displayName: string; shortDescription: string; longDescription: string; capabilities: string[]; defaultPrompt: string[];
    };
    extensions: { 'com.openai': {
      onboardingSkill?: string; review: { commerce: boolean; commerce_description: string; test_cases: { positive: Cas[]; negative: Cas[] } };
      publication: { translations: Record<string, { subtitle: string; description: string }> };
    } };
  }>('.codex-plugin/plugin.json');
  const claude = () => json<{ name: string; version: string; privacyPolicyUrl: string; termsOfServiceUrl: string }>('.claude-plugin/plugin.json');

  it('le même plugin : son nom, et sa VERSION, qui fige l’installation dans Codex comme dans Claude Code', () => {
    expect(codex().name).toBe(claude().name);
    expect(codex().version, 'monter aussi plugin/.codex-plugin/plugin.json').toBe(claude().version);
    expect(codex().skills).toBe('./skills/');
    expect(codex().mcpServers).toBe('./.mcp.json');
  });

  it('la fiche tient dans les limites de la soumission, avec les mêmes liens légaux que celle de Claude', () => {
    const i = codex().interface;
    const n = (t: string) => [...t].length;
    expect(n(i.displayName)).toBeLessThanOrEqual(30);
    expect(n(i.shortDescription)).toBeLessThanOrEqual(30);
    expect(n(i.longDescription)).toBeLessThanOrEqual(4000);
    expect(i.capabilities.length).toBeLessThanOrEqual(20);
    for (const c of i.capabilities) expect(n(c), c).toBeLessThanOrEqual(120);
    expect(i.defaultPrompt.length).toBeLessThanOrEqual(3);
    for (const p of i.defaultPrompt) expect(n(p), p).toBeLessThanOrEqual(128);
    expect(i.privacyPolicyURL).toBe(claude().privacyPolicyUrl);
    expect(i.termsOfServiceURL).toBe(claude().termsOfServiceUrl);
    for (const c of ['websiteURL', 'supportURL', 'privacyPolicyURL', 'termsOfServiceURL']) expect(i[c], c).toMatch(/^https:\/\/[a-z.]+\//);
    for (const c of ['logo', 'logoDark', 'composerIcon', 'composerIconDark']) expect(existsSync(resolve(PLUGIN, i[c]!)), c).toBe(true);
    for (const [langue, t] of Object.entries(codex().extensions['com.openai'].publication.translations)) {
      expect(n(t.subtitle), langue).toBeLessThanOrEqual(30);
      expect(t.subtitle, langue).not.toContain('\n');
      expect(n(t.description), langue).toBeLessThanOrEqual(4000);
    }
    // Les règles de rédaction des fiches : ni prix, ni essai, ni promotion (lignes directrices 1.3).
    expect(`${i.shortDescription} ${i.longDescription}`).not.toMatch(/€|\$|\bprice|\btrial|\bfree\b|discount/i);
  });

  it('cinq cas qui doivent réussir et trois qui doivent être refusés, chacun sur des outils qui existent', () => {
    const { positive, negative } = codex().extensions['com.openai'].review.test_cases;
    expect([positive.length, negative.length]).toEqual([5, 3]);
    for (const c of positive) {
      expect(c.expected_behavior, c.prompt).toBeTruthy();
      for (const outil of c.tools_triggered!.split(',').map((x) => x.trim())) expect(Object.keys(CATALOGUE_MCP), outil).toContain(outil);
    }
    for (const c of negative) expect(c.description.length, c.prompt).toBeGreaterThan(40);
    // Les accès des relecteurs passent par le formulaire du portail, jamais par le paquet (refusés à l'envoi).
    expect(JSON.stringify(codex())).not.toMatch(/test_credentials|reviewer_instructions/);
  });

  it('🔴 rien ne se vend chez OpenAI : aucun fichier du ZIP ne nomme un outil qui vend ni un prix, et le manifeste le déclare', () => {
    // Règle 5.1 de l'annuaire d'OpenAI (plan 2026-12-15-openai-sans-vente) : le serveur retire ces outils aux clients d'OpenAI
    // (`src/mcp/vente.ts`), le ZIP retire les skills et le README qui affichent les offres (`scripts/plugin/zip-openai.ts`).
    // TOUT ce qui part est relu, racine comprise : le README du paquet du 2026-12-15 portait nos prix, et seules les skills l'étaient.
    const livrees = SKILLS.filter((s) => !(SKILLS_HORS_OPENAI as readonly string[]).includes(s.nom));
    expect(livrees.length).toBeGreaterThan(0);
    for (const s of SKILLS_HORS_OPENAI) expect(SKILLS.map((x) => x.nom), s).toContain(s);
    const fichiers = (dossier: string): string[] => readdirSync(dossier, { withFileTypes: true })
      .flatMap((e) => (e.isDirectory() ? fichiers(resolve(dossier, e.name)) : [resolve(dossier, e.name)]));
    const exclus = [...RACINE_HORS_OPENAI, ...SKILLS_HORS_OPENAI.map((s) => `skills/${s}`)].map((c) => resolve(PLUGIN, c));
    for (const e of exclus) expect(existsSync(e), e).toBe(true);
    const partent = fichiers(PLUGIN).filter((f) => !exclus.some((e) => f === e || f.startsWith(e + sep)));
    expect(partent).toContain(resolve(PLUGIN, '.codex-plugin', 'plugin.json'));
    for (const f of partent) {
      const texte = readFileSync(f, 'utf8');
      // Aucun outil que ChatGPT n'a pas, sauf une lecture de l'offre : une skill qui en nomme une reste juste (`vente.ts`).
      for (const outil of OUTILS_HORS_OPENAI) if (!OUTILS_DES_OFFRES.has(outil)) expect(texte, `${f} nomme ${outil}`).not.toContain(outil);
      expect(texte, `${f} : un prix`).not.toMatch(/€|\d\s?EUR\b/);
    }
    // La skill d'accueil, si elle revient, doit être livrée.
    const accueil = codex().extensions['com.openai'].onboardingSkill;
    if (accueil !== undefined) expect(livrees.map((s) => `./skills/${s.nom}/SKILL.md`)).toContain(accueil);
    expect(codex().extensions['com.openai'].review.commerce).toBe(false);
    expect(codex().extensions['com.openai'].review.commerce_description).toMatch(/sells nothing/);
  });

  it('le paquet reste éligible : aucun crochet ni application, des skills aux noms et descriptions dans les bornes', () => {
    // Un crochet (`hooks/`) rend le plugin inéligible à l'annuaire public ; `.app.json` y est refusé.
    expect(existsSync(resolve(PLUGIN, 'hooks'))).toBe(false);
    expect(existsSync(resolve(PLUGIN, '.app.json'))).toBe(false);
    for (const s of SKILLS) {
      expect(`${NOM}:${s.nom}`.length, s.nom).toBeLessThanOrEqual(64);
      expect([...(s.champ('description') ?? '')].length, s.nom).toBeLessThanOrEqual(1024);
    }
  });
});
