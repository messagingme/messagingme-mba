import { describe, expect, it, vi } from 'vitest';
import { adresseDEssai, creerExecuteurCsm, executeurSansOutils, resultatDeLaReponse } from '../src/csm/console/executeur';
import { ECRITURES_QUI_REMPLACENT_UN_CONTENU } from '../src/csm/console/fil';
import { outilsDuCsmConsole } from '../src/csm/console/outils';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';

/** `tools/list` en panne sur commande (jaune du lot 1) : le nombre de listes à faire échouer ; le reste est le vrai serveur. */
const panne = vi.hoisted(() => ({ listes: 0 }));
vi.mock('../src/mcp/serveur', async (importOriginal) => {
  const reel = await importOriginal<typeof import('../src/mcp/serveur')>();
  return {
    ...reel,
    traiterMessage: async (...a: Parameters<typeof reel.traiterMessage>) => {
      if ((a[2] as { method?: unknown }).method === 'tools/list' && panne.listes > 0) {
        panne.listes -= 1;
        return { jsonrpc: '2.0', id: 0, error: { code: -32603, message: 'panne' } };
      }
      return reel.traiterMessage(...a);
    },
  };
});

/**
 * L'EXÉCUTEUR DES OUTILS DU CSM DE LA CONSOLE (lot 4, livraison 4.2) : la réponse JSON-RPC du serveur MCP lue en résultat
 * d'outil, et la liste réelle que `tools/list` rend, réduite aux outils de la console.
 */

describe('la réponse du serveur MCP, lue en résultat d’outil', () => {
  it('les blocs de texte se joignent, et le bloc de l’écran se lit à part', () => {
    const r = resultatDeLaReponse({ jsonrpc: '2.0', id: 1, result: { content: [
      { type: 'text', text: '{"id":"s1"}' }, { type: 'text', text: '{"ecran":"https://console.example/scenarios/s1"}' },
      { type: 'text', text: 'Rappel : votre abonnement' },
    ], isError: false } });
    expect(r).toEqual({
      texte: '{"id":"s1"}\n{"ecran":"https://console.example/scenarios/s1"}\nRappel : votre abonnement', erreur: false,
      ecran: 'https://console.example/scenarios/s1', valeur: { id: 's1' },
    });
  });

  it('4.4 c : le résultat se relit du premier bloc qui n’est pas l’écran, et seulement s’il est du JSON', () => {
    const apresLEcran = resultatDeLaReponse({ jsonrpc: '2.0', id: 1, result: { content: [
      { type: 'text', text: '{"ecran":"https://console.example/agents"}' }, { type: 'text', text: '{"agent":{"id":"a1"}}' },
    ] } });
    expect(apresLEcran.valeur).toEqual({ agent: { id: 'a1' } });
    // Une phrase n'est pas un objet : rien à désigner, et la clé reste absente (le bloc JSON qui suit n'est pas relu).
    expect(resultatDeLaReponse({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: 'Fait.' }, { type: 'text', text: '{"id":"x"}' }] } }))
      .not.toHaveProperty('valeur');
  });

  it('un refus métier est une erreur, une panne JSON-RPC aussi, et une image se dit sans ses octets', () => {
    expect(resultatDeLaReponse({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: 'refusé' }], isError: true } }))
      .toEqual({ texte: 'refusé', erreur: true, ecran: null });
    expect(resultatDeLaReponse({ jsonrpc: '2.0', id: 1, error: { code: -32603, message: 'outil cassé' } }))
      .toEqual({ texte: 'outil cassé', erreur: true, ecran: null });
    expect(resultatDeLaReponse(null)).toMatchObject({ erreur: true });
    expect(resultatDeLaReponse({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'image', data: 'AAAA', mimeType: 'image/png' }] } }).texte)
      .not.toContain('AAAA');
  });

  it('un objet à une seule clé qui n’est pas l’écran n’est pas pris pour lui', () => {
    expect(resultatDeLaReponse({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: '{"ecran":3}' }] } }).ecran).toBeNull();
    expect(resultatDeLaReponse({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: '{"id":"x"}' }] } }).ecran).toBeNull();
  });
});

describe('la liste des outils, telle que le modèle la reçoit', () => {
  it('🔴 exactement les outils de la console, avec le schéma que `tools/list` annonce', async () => {
    // `tools/list` ne lit les dépendances que pour les outils qui s'ajustent à l'instance (`selonInstance`) : un bouchon
    // qui rend un bouchon à toute lecture suffit à la liste, comme le serveur de sonde.
    const bouchon = (): unknown => new Proxy(function () {} as never, {
      get: (_c, p) => (typeof p === 'symbol' || p === 'then' ? undefined : bouchon()),
      apply: () => bouchon(),
    });
    const liste = await creerExecuteurCsm(bouchon() as DepsMcp).lister();
    expect(liste.map((o) => o.name).sort()).toEqual([...outilsDuCsmConsole()]);
    for (const o of liste) {
      expect((o.parameters as { type?: string }).type, o.name).toBe('object');
      expect((o.parameters as { additionalProperties?: boolean }).additionalProperties, o.name).toBe(false);
    }
  });

  it('sans câblage MCP, chaque outil refuse au lieu de casser', async () => {
    expect(await executeurSansOutils.lister()).toEqual([]);
    expect(await executeurSansOutils.appeler({ tenantId: 't', userId: 'u', seanceId: 's' }, 'get_setup_state', {})).toMatchObject({ erreur: true });
  });

  it('🔴 un catalogue vide (`tools/list` en panne) ne se garde pas : la lecture suivante le redemande (jaune du lot 1)', async () => {
    const bouchon = (): unknown => new Proxy(function () {} as never, {
      get: (_c, p) => (typeof p === 'symbol' || p === 'then' ? undefined : bouchon()),
      apply: () => bouchon(),
    });
    const ex = creerExecuteurCsm(bouchon() as DepsMcp);
    panne.listes = 1;
    expect(await ex.catalogue()).toEqual([]);
    expect(await ex.lister()).toHaveLength(outilsDuCsmConsole().length);
    expect(await ex.catalogue()).toHaveLength(OUTILS.length);
    // Une liste lue se garde, elle : une panne ensuite ne la vide pas.
    panne.listes = 1;
    expect(await ex.catalogue()).toHaveLength(OUTILS.length);
    panne.listes = 0;
  });
});

describe('l’adresse d’un essai de connecteur, lue en base', () => {
  const SYS = '11111111-1111-4111-8111-111111111111';
  const MCP = '22222222-2222-4222-8222-222222222222';
  const APPEL = '33333333-3333-4333-8333-333333333333';
  const lus: string[] = [];
  const deps = {
    systemesApi: {
      sources: {
        parId: async (t: string, id: string) => {
          lus.push(`${t}:${id}`);
          if (t !== 'esp') return null;
          if (id === SYS) return { id, kind: 'http', baseUrl: 'https://api.client.example/v1/' };
          if (id === MCP) return { id, kind: 'mcp', baseUrl: 'https://mcp.client.example' };
          return null;
        },
      },
    },
    appelsApi: { requetes: { parId: async (t: string, id: string) => (t === 'esp' && id === APPEL ? { id, sourceId: SYS, chemin: '/commandes/{numero}' } : null) } },
  } as unknown as DepsMcp;
  const ex = creerExecuteurCsm(deps);

  it('le système de l’espace, suivi du chemin demandé ou de celui de l’appel', async () => {
    expect(await ex.destination('esp', 'test_connector_system', { system_id: SYS, path: '/sante' })).toBe('https://api.client.example/v1/sante');
    expect(await ex.destination('esp', 'test_connector_system', { system_id: SYS })).toBe('https://api.client.example/v1/');
    expect(await ex.destination('esp', 'test_connector_call', { call_id: APPEL })).toBe('https://api.client.example/v1/commandes/{numero}');
  });

  it('rien pour un autre espace, un serveur MCP, un identifiant qui n’en est pas un ou un autre outil', async () => {
    lus.length = 0;
    expect(await ex.destination('autre', 'test_connector_system', { system_id: SYS })).toBeNull();
    expect(await ex.destination('esp', 'test_connector_system', { system_id: MCP })).toBeNull();
    expect(await ex.destination('esp', 'test_connector_system', { system_id: 'pas-un-uuid' })).toBeNull();
    expect(await ex.destination('autre', 'test_connector_call', { call_id: APPEL })).toBeNull();
    expect(await ex.destination('esp', 'preview_site', { url: 'https://a.fr' })).toBeNull();
    expect(lus).toEqual([`autre:${SYS}`, `esp:${MCP}`]);
    expect(adresseDEssai('https://a.fr///', '///b')).toBe('https://a.fr/b');
  });
});

describe('le nom actuel de l’objet dont une écriture remplace le contenu, lu en base ou chez Meta (parité des deux CSM, lots 8 et 9)', () => {
  const OBJET = 'aaaaaaaa-1111-4111-8111-111111111111';
  const FLOW = '1234567890';
  const AGENT = 'bbbbbbbb-1111-4111-8111-111111111111';
  const SERVEUR = 'cccccccc-1111-4111-8111-111111111111';
  /** Chaque dépôt ne rend l'objet que dans SON espace, comme la requête filtrée ; les espaces lus se notent. */
  const lus: string[] = [];
  const dans = <T,>(t: string, v: T): T[] => { lus.push(t); return t === 'esp' ? [v] : []; };
  /** Ce que Meta garde sur le numéro de l'espace, dont une entrée rendue sans identifiant, qui ne doit passer pour aucune. */
  const META = '9876543210';
  const numero = { getTenantPhoneNumberId: async (t: string) => dans(t, 'PN-esp')[0] ?? null };
  const chez = <T,>(pn: string, v: T): unknown[] => {
    expect(pn).toBe('PN-esp');
    return [{ question: 'Sans identifiant', title: 'sans-identifiant', titre: 'sans-identifiant' }, v];
  };
  let agentConnu: string | null = 'agent-1';
  const client = {
    getSettings: async () => ({ agent_id: agentConnu }),
    listFaqs: async (pn: string) => chez(pn, { id: META, question: 'Vos horaires ?' }),
    listSkills: async (pn: string, agent: string) => { expect(agent).toBe('agent-1'); return chez(pn, { id: META, title: 'accueil' }); },
    listMessagesInteractifs: async (pn: string) => chez(pn, { id: META, titre: 'promo' }),
  };
  const deps = {
    formulaires: { flows: { getById: async (id: string, t: string) => dans(t, { id: FLOW, name: 'Devis' }).find((f) => f.id === id) ?? null } },
    rcs: { messages: { list: async (t: string) => dans(t, { id: OBJET, name: 'Offre du jour' }) } },
    email: { modeles: { getById: async (t: string, id: string) => dans(t, { id: OBJET, name: 'Bienvenue' }).find((m) => m.id === id) ?? null } },
    publicites: { brouillons: { lister: async (t: string) => dans(t, { id: OBJET, nom: 'Rentrée' }) } },
    tableaux: { list: async (t: string) => dans(t, { id: OBJET, name: 'Entonnoir' }) },
    hubspot: { lignes: { lignes: { lire: async (t: string, id: string) => dans(t, { id: OBJET, nom: 'Devis envoyé' }).find((l) => l.id === id) ?? null } } },
    // Lot 11 : la connaissance et les actions d'un agent IA, les serveurs MCP et leurs outils, les liens de la chaîne.
    agentIa: {
      connaissance: { connaissance: { lister: async (t: string, agent: string) => (agent === AGENT ? dans(t, { id: OBJET, titre: 'Nos horaires' }) : []) } },
      outils: { listToutes: async (t: string, agent: string) => (agent === AGENT ? dans(t, { id: OBJET, title: 'Demande de devis' }) : []) },
    },
    serveursMcpApi: { mcp: {
      listerServeurs: async (t: string) => dans(t, { id: OBJET, label: 'Notre CRM' }),
      outilsPourEcran: async (t: string, serveur: string) => (serveur === SERVEUR ? dans(t, { id: OBJET, title: 'Chercher un dossier' }) : []),
    } },
    chaine: { liens: { list: async (t: string) => dans(t, { id: OBJET, phrase: 'Je veux un devis' }) } },
    appelsApi: { requetes: { parId: async (t: string, id: string) => dans(t, { id: OBJET, label: 'Suivi colis' }).find((r) => r.id === id) ?? null } },
    widgets: { gestion: { widgets: { lister: async (t: string) => dans(t, { id: OBJET, nom: 'Site' }) } } },
    evenements: { gestion: { adresses: { lire: async (t: string, id: string) => dans(t, { id: OBJET, description: 'Production', url: 'https://app.client.fr' }).find((x) => x.id === id) ?? null } } },
    agentMeta: { repo: numero, meta: { mbaClientForTenant: async (t: string) => { expect(t).toBe('esp'); return client; } } },
    mbaOutils: {
      repo: numero,
      lister: async (t: string, pn: string) => { expect([t, pn]).toEqual(['esp', 'PN-esp']); return [{ id: OBJET, name: 'suivi', title: 'Suivi de commande', origin: 'mba' }]; },
      contexte: async () => ({}),
    },
  } as unknown as DepsMcp;
  const ex = creerExecuteurCsm(deps);
  /** Pour chaque écriture, l'argument qui désigne son objet, et le nom attendu. */
  const CAS: Record<string, [string, string, string]> = {
    update_whatsapp_form: ['form_id', FLOW, 'Devis'], update_rcs_message: ['id', OBJET, 'Offre du jour'],
    update_email_template: ['template_id', OBJET, 'Bienvenue'], update_ad_draft: ['draft_id', OBJET, 'Rentrée'],
    update_scenario_report: ['report', OBJET, 'Entonnoir'],
    update_meta_agent_faq: ['faq_id', META, 'Vos horaires ?'], update_meta_agent_skill: ['skill_id', META, 'accueil'],
    update_meta_agent_interactive_message: ['message_id', META, 'promo'], update_meta_agent_tool: ['tool_id', OBJET, 'Suivi de commande'],
    set_hubspot_line: ['line_id', OBJET, 'Devis envoyé'],
    update_knowledge: ['fiche_id', OBJET, 'Nos horaires'], set_agent_action: ['action_id', OBJET, 'Demande de devis'],
    update_mcp_tool: ['tool_id', OBJET, 'Chercher un dossier'], import_mcp_tools: ['server_id', OBJET, 'Notre CRM'],
    update_connector_call: ['call_id', OBJET, 'Suivi colis'], update_webhook_endpoint: ['adresse_id', OBJET, 'Production'],
  };
  /** Ce que l'appel porte en plus : l'agent, ou le serveur, où l'objet se cherche. */
  const PARENT: Record<string, Record<string, string>> = {
    update_knowledge: { agent_id: AGENT }, set_agent_action: { agent_id: AGENT }, update_mcp_tool: { server_id: SERVEUR },
  };
  /**
   * Celles qui ne désignent aucun objet : l'agent de Meta n'a qu'une fiche, qu'un réglage et qu'un plafond, la carte HubSpot et
   * l'attestation d'une boutique sont uniques. Celles des boutiques portent la clé d'une automation, au libellé fixe (plus bas).
   */
  const SANS_OBJET = [
    'update_meta_agent_business_info', 'import_meta_agent_faq', 'update_meta_agent_settings', 'set_meta_agent_budget', 'set_hubspot_fields',
    'set_hubspot_features', 'withdraw_shopify_consent', 'set_shopify_message', 'set_woocommerce_automation',
  ];

  it('🔴 chaque écriture qui remplace un contenu a son nom, dans son espace seulement', async () => {
    expect([...Object.keys(CAS), ...SANS_OBJET].sort()).toEqual([...ECRITURES_QUI_REMPLACENT_UN_CONTENU].sort());
    for (const nom of SANS_OBJET) expect(await ex.nomActuel('esp', nom, {}), nom).toBeNull();
    for (const [nom, [cle, id, attendu]] of Object.entries(CAS)) {
      expect(await ex.nomActuel('esp', nom, { ...PARENT[nom], [cle]: id }), nom).toBe(attendu);
      lus.length = 0;
      expect(await ex.nomActuel('autre', nom, { ...PARENT[nom], [cle]: id }), nom).toBeNull();
      expect(lus, nom).toEqual(['autre']);
      for (const illisible of ['pas-un-identifiant', 42, null, undefined]) {
        expect(await ex.nomActuel('esp', nom, { ...PARENT[nom], [cle]: illisible }), `${nom} ${String(illisible)}`).toBeNull();
      }
    }
  });

  it('🔴 lot 11 : le lien d’une chaîne se nomme par sa phrase ; une fiche, une action ou un outil sans son agent ou son serveur, aucun nom', async () => {
    expect(await ex.nomActuel('esp', 'set_channel_link', { link_id: OBJET.toUpperCase(), active: true })).toBe('Je veux un devis');
    expect(await ex.nomActuel('autre', 'set_channel_link', { link_id: OBJET })).toBeNull();
    expect(await ex.nomActuel('esp', 'set_channel_link', {})).toBeNull();
    expect(await ex.nomActuel('esp', 'update_widget', { widget_id: OBJET.toUpperCase(), actif: true })).toBe('Site');
    expect(await ex.nomActuel('autre', 'update_widget', { widget_id: OBJET })).toBeNull();
    for (const nom of Object.keys(PARENT)) expect(await ex.nomActuel('esp', nom, { [CAS[nom]![0]]: OBJET }), nom).toBeNull();
  });

  it('🔴 le message d’une boutique : le libellé de l’écran, par la clé de l’appel ; une clé inconnue ou l’attestation retirée, aucun nom', async () => {
    for (const [nom, args, attendu] of [
      ['set_shopify_message', { event: 'order_paid' }, 'Commande payée (Shopify)'],
      ['set_shopify_message', { event: 'checkout_abandoned_agent' }, 'Panier abandonné avec agent IA (Shopify)'],
      ['set_shopify_message', { event: 'constructor' }, null],
      ['set_woocommerce_automation', { automation: 'order_completed', active: true }, 'Commande expédiée (WooCommerce)'],
      ['set_woocommerce_automation', { automation: 'order_paid', customers_consent_attested: true }, 'Commande payée (WooCommerce)'],
      // Retirer l'attestation éteint les deux messages : n'en nommer qu'un tromperait.
      ['set_woocommerce_automation', { automation: 'order_paid', customers_consent_attested: false }, null],
      ['set_woocommerce_automation', { automation: 'x' }, null],
    ] as ReadonlyArray<readonly [string, Record<string, unknown>, string | null]>) {
      expect(await ex.nomActuel('esp', nom, args), `${nom} ${JSON.stringify(args)}`).toBe(attendu);
    }
  });

  it('🔴 l’autre relance de panier : dite éteinte seulement si elle est allumée, dans l’espace de la séance, et pour une relance', async () => {
    const lues: string[] = [];
    // Une classe, comme le vrai magasin : une méthode détachée y perdrait son `this`.
    class Magasin {
      constructor(private readonly allumee: string | null) {}
      async ligne(t: string, evenement: string) { lues.push(`${t} ${evenement}`); return this.allumee === null ? null : { actif: this.allumee === evenement }; }
    }
    const eteint = (allumee: string | null, nom: string, event: string) =>
      creerExecuteurCsm({ shopify: { lignes: { store: new Magasin(allumee) } } } as unknown as DepsMcp).eteintLAutreRelance('esp', nom, { event });
    expect(await eteint('checkout_abandoned_agent', 'set_shopify_message', 'checkout_abandoned')).toBe(true);
    expect(await eteint('checkout_abandoned', 'set_shopify_message', 'checkout_abandoned_agent')).toBe(true);
    expect(await eteint('checkout_abandoned', 'set_shopify_message', 'checkout_abandoned')).toBe(false);
    expect(await eteint(null, 'set_shopify_message', 'checkout_abandoned')).toBe(false);
    expect(lues).toEqual(['esp checkout_abandoned_agent', 'esp checkout_abandoned', 'esp checkout_abandoned_agent', 'esp checkout_abandoned_agent']);
    lues.length = 0;
    expect(await eteint('checkout_abandoned', 'set_shopify_message', 'order_paid')).toBe(false);
    expect(await eteint('checkout_abandoned', 'set_woocommerce_automation', 'checkout_abandoned_agent')).toBe(false);
    expect(lues).toEqual([]);
  });

  it('une consigne, sans agent de Meta sur le numéro : aucun nom, et aucune consigne lue', async () => {
    agentConnu = null;
    expect(await ex.nomActuel('esp', 'update_meta_agent_skill', { skill_id: META })).toBeNull();
    agentConnu = 'agent-1';
  });

  it('🔴 une automation HubSpot se nomme comme à l’écran : deux workflows, ou deux délais d’un même rendez-vous, ne se confondent pas', async () => {
    const nomme = async (ligne: Record<string, unknown>, scenario: string | null = 'Relance devis', rayon = 'hubspot') => {
      const lignes = {
        lignes: { lire: async (t: string, id: string) => { expect([t, id]).toEqual(['esp', OBJET]); return { id: OBJET, workflowId: 'wf', ...ligne }; } },
        workflows: { getById: async (id: string, t: string) => { expect([id, t]).toEqual(['wf', 'esp']); return scenario === null ? null : { name: scenario, rayon }; } },
      };
      return creerExecuteurCsm({ hubspot: { lignes } } as unknown as DepsMcp).nomActuel('esp', 'set_hubspot_line', { line_id: OBJET });
    };
    const WORKFLOW = { famille: 'workflow', config: {}, nom: 'Lancé par un workflow HubSpot' };
    expect(await nomme(WORKFLOW)).toBe('Relance devis');
    expect(await nomme(WORKFLOW, null)).toBe('Lancé par un workflow HubSpot');
    expect(await nomme(WORKFLOW, 'Un autre scénario', 'builder')).toBe('Lancé par un workflow HubSpot');
    const rdv = (delaiMinutes: number, sens: string) => nomme({ famille: 'rdv', nom: 'Rendez-vous hs_rdv', config: { fieldKey: 'hs_rdv', delaiMinutes, sens } });
    expect(await rdv(2880, 'avant')).toBe('Rendez-vous hs_rdv, 2 j avant');
    expect(await rdv(180, 'avant')).toBe('Rendez-vous hs_rdv, 3 h avant');
    expect(await rdv(45, 'apres')).toBe('Rendez-vous hs_rdv, 45 min après');
    expect(await nomme({ famille: 'etape', config: {}, nom: 'Étape Devis envoyé' })).toBe('Étape Devis envoyé');
  });

  describe('🔴 ce qu’un accord nomme après une lecture de tiers (essai du 2026-12-27)', () => {
    const SCENARIO = '3e1f0c52-0000-4000-8000-0000000000a1';
    const ACTION = '3e1f0c52-0000-4000-8000-0000000000a2';
    const vus: string[] = [];
    const chez = <T,>(t: string, quoi: string, v: T): T[] => { vus.push(`${t} ${quoi}`); return t === 'esp' ? [v] : []; };
    // Des classes, comme les vrais magasins : une méthode détachée y perdrait son `this`.
    class Scenarios { private readonly nom = 'Relance de devis'; async lireParApi(t: string, ref: string) { return chez(t, 'scenario', { name: this.nom }).filter(() => ref === SCENARIO || ref === 'scn_abc')[0] ?? null; } }
    class Champs { private readonly cles = [{ key: 'devis_envoye_le', label: 'Devis envoyé le', type: 'datetime' }]; async list(t: string) { return chez(t, 'champs', this.cles).flat(); } }
    const cable = (plus: Record<string, unknown> = {}) => creerExecuteurCsm({
      scenariosApi: { scenarios: new Scenarios() }, champs: new Champs(),
      automations: {
        automations: { getById: async (id: string, t: string, rayon: string) => { expect(rayon).toBe('general'); return chez(t, 'automation', { id: OBJET, name: 'Relance J+3' }).find((a) => a.id === id) ?? null; } },
        actionsDeLEspace: async (t: string) => chez(t, 'actions', { id: ACTION, nom: 'Devis demandé', agentId: AGENT, agent: 'Accueil' }),
      },
      agentIa: {
        gestion: { agents: { listToutes: async (t: string) => chez(t, 'agents', { id: AGENT, label: 'Accueil' }) } },
        outils: { listToutes: async (t: string, agent: string) => (agent === AGENT ? chez(t, 'outils', { id: OBJET, title: 'Poser une étiquette' }) : []) },
      },
      ...plus,
    } as unknown as DepsMcp);

    it('l’objet réglé : le scénario par son identifiant ou son code, l’automation, l’agent IA, son outil, le champ ; rien d’un autre espace', async () => {
      const x = cable();
      for (const [nom, args, attendu] of [
        ['update_scenario', { scenario: SCENARIO.toUpperCase() }, 'Relance de devis'], ['rename_scenario', { scenario: 'scn_abc' }, 'Relance de devis'],
        ['update_automation', { automation_id: OBJET }, 'Relance J+3'], ['update_agent', { agent_id: AGENT }, 'Accueil'],
        ['update_agent_tool', { agent_id: AGENT, tool_id: OBJET }, 'Poser une étiquette'], ['update_field', { key: 'devis_envoye_le' }, 'Devis envoyé le'],
      ] as ReadonlyArray<readonly [string, Record<string, unknown>, string]>) {
        expect(await x.nomActuel('esp', nom, args), nom).toBe(attendu);
        expect(await x.nomActuel('autre', nom, args), nom).toBeNull();
        expect(await x.nomActuel('esp', nom, {}), nom).toBeNull();
      }
    });

    it('les noms cités, sous l’identifiant tel que l’appel l’écrit, un champ de base compris ; un identifiant inconnu n’y est pas', async () => {
      const x = cable();
      const args = {
        scenario_id: SCENARIO, agent_id: AGENT, key: 'prenom', clear_fields: ['devis_envoye_le', 'inconnu'], fields: [{ key: 'email', value: 'x' }, null],
        trigger_config: { fieldKey: 'devis_envoye_le', actionId: ACTION, invitationWorkflowId: 'absent' }, contact_id: OBJET, name: 'Anna',
      };
      expect(await x.nomsCites('esp', args)).toEqual({
        [SCENARIO]: 'Relance de devis', [AGENT]: 'Accueil', prenom: 'Prénom', devis_envoye_le: 'Devis envoyé le', email: 'Email', [ACTION]: 'Accueil : Devis demandé',
      });
      // Un autre espace : les champs de base seuls, les mêmes partout.
      expect(await x.nomsCites('autre', args)).toEqual({ prenom: 'Prénom', email: 'Email' });
    });

    it('🔴 un appel qui ne cite rien ne lit rien, un contact compris ; une lecture en panne n’efface que le sien', async () => {
      vus.length = 0;
      expect(await cable().nomsCites('esp', { contact_id: OBJET, name: 'Anna', phone: '+33600000000', trigger_config: 'x', fields: 'x' })).toEqual({});
      expect(vus).toEqual([]);
      const panne = cable({ champs: { list: async () => { throw new Error('base'); } } });
      expect(await panne.nomsCites('esp', { scenario_id: SCENARIO, key: 'devis_envoye_le' })).toEqual({ [SCENARIO]: 'Relance de devis' });
    });
  });

  it('un tableau désigné par son nom, un uuid en majuscules, un autre outil', async () => {
    expect(await ex.nomActuel('esp', 'update_scenario_report', { report: ' Entonnoir ' })).toBe('Entonnoir');
    expect(await ex.nomActuel('esp', 'update_email_template', { template_id: OBJET.toUpperCase() })).toBe('Bienvenue');
    // Le nom d'un contact n'est pas un nom que l'équipe écrit : jamais lu pour l'accord.
    expect(await ex.nomActuel('esp', 'update_contact', { contact_id: OBJET })).toBeNull();
    expect(await ex.nomActuel('esp', 'constructor', {})).toBeNull();
  });
});
