import { describe, it, expect } from 'vitest';
import { OUTILS, outilsPour, type OutilMcp } from '../src/mcp/outils';
import { OUTILS_HORS_OPENAI } from '../src/mcp/openai';
import { OUTILS_QUI_VENDENT } from '../src/mcp/vente';
import { annonceUnAchat, PHRASES_CONSENTEMENT } from '../web/lib/consentement';
import { OUTILS_MCP } from '../web/lib/mcp-outils';
import { outilsAutorises } from '../web/lib/outils-autorises';
import { DROITS_CLE_APPLICATION } from '../web/lib/partage/droits-api';
import { FAMILLES_OUTILS } from '../web/lib/partage/familles-outils';

/**
 * LE CONSENTEMENT DIT CE QUE LE SERVEUR FAIT. La liste dépliée est comparée à `outilsPour`, la règle de `tools/list`, et chaque
 * mot du texte court est rattaché à des outils : un outil qui change de nature, une famille qui naît, et la phrase devenue
 * fausse rougit ici.
 */
const TOUS = ['mcp:read', 'mcp:write'];
const PERSONNE = { userId: 'u', autorisationId: 'a' };
const noms = (familles: ReturnType<typeof outilsAutorises>): string[] => familles.flatMap((f) => [...f.lire, ...f.agir].map((o) => o.nom));
const serveur = (scopes: string[], sansVente = false): string[] => outilsPour({ scopes, personne: PERSONNE, sansVente }).map((o) => o.nom);
const outil = (nom: string): OutilMcp => {
  const o = OUTILS.find((x) => x.nom === nom);
  if (!o) throw new Error(`outil inconnu : ${nom}`);
  return o;
};

describe('la liste dépliée est celle que le serveur montrera', () => {
  it.each([
    ['tout', TOUS, false],
    ['lecture seule', ['mcp:read'], false],
    ['action seule', ['mcp:write'], false],
    ['un client d’OpenAI', TOUS, true],
    ['un client d’OpenAI en lecture seule', ['mcp:read'], true],
  ])('🔴 %s : chaque outil visible une fois, aucun autre', (_nom, droits, openai) => {
    const annonces = noms(outilsAutorises(droits, openai ? [...OUTILS_HORS_OPENAI] : []));
    expect(annonces.length).toBe(new Set(annonces).size);
    expect([...annonces].sort()).toEqual([...serveur(droits, openai)].sort());
    expect(annonces.length).toBeGreaterThan(50);
  });

  it('🔴 chaque famille du catalogue est nommée, une fois, avec ses outils', () => {
    const f = outilsAutorises(TOUS, []);
    expect(f.map((x) => x.titre.fr)).toEqual(FAMILLES_OUTILS.map((x) => x.titre.fr));
    expect(f.map((x) => x.lire.length + x.agir.length)).toEqual(FAMILLES_OUTILS.map((x) => x.outils.length));
  });

  it('lecture et action sont rangées par le droit de chaque outil', () => {
    for (const f of outilsAutorises(TOUS, [])) {
      expect(f.lire.every((o) => outil(o.nom).scope === 'mcp:read'), f.titre.fr).toBe(true);
      expect(f.agir.every((o) => outil(o.nom).scope === 'mcp:write'), f.titre.fr).toBe(true);
    }
  });

  it('aucun droit connu : rien à annoncer', () => {
    expect(outilsAutorises([], [])).toEqual([]);
    expect(outilsAutorises(['mcp:inconnu'], [])).toEqual([]);
  });

  it('chez un client d’OpenAI, aucune phrase visible ne nomme un outil masqué', () => {
    const phrases = outilsAutorises(TOUS, [...OUTILS_HORS_OPENAI]).flatMap((f) => [...f.lire, ...f.agir].flatMap((o) => o.quoi));
    for (const n of OUTILS_HORS_OPENAI) expect(phrases.filter((p) => new RegExp(`\\b${n}\\b`).test(p)), n).toEqual([]);
  });
});

/**
 * Les éléments d'une énumération, dans l'ordre : « a, b et c ». Seul le dernier morceau se coupe au « et » : « gérer et supprimer
 * vos contacts » est une seule promesse. Une parenthèse reste avec l'élément qu'elle précise.
 */
const elements = (enumeration: string, et = ' et '): string[] => {
  const morceaux = enumeration.split(', ');
  return [...morceaux.slice(0, -1), ...morceaux.at(-1)!.split(et)].map((s) => s.trim());
};

/**
 * Chaque mot de la phrase et les familles qu'il désigne, par leur titre français. L'union doit couvrir TOUTES les familles qui
 * ont un outil de ce droit : une famille ajoutée demain rougit ici jusqu'à ce qu'on dise quel mot l'annonce, ou qu'on l'ajoute.
 */
const BOUTIQUES = ['Boutique Shopify', 'Boutique WooCommerce'];
const BRANCHES = [...BOUTIQUES, 'Klaviyo', 'HubSpot', 'Chaîne WhatsApp', 'RCS'];
const REGLAGES = [
  'Mise en service et offre', 'Numéro WhatsApp', 'Bulle WhatsApp', 'Publicités', 'Webhooks', 'E-mail', 'Formulaires WhatsApp', 'Automations',
];
const LIRE: Record<string, readonly string[]> = {
  conversations: ['Conversations'],
  contacts: ['Contacts et campagnes'],
  modèles: ['Modèles'],
  campagnes: ['Contacts et campagnes'],
  scénarios: ['Contacts et campagnes'],
  'agents IA': ['Agent IA', 'Connaissance de l’agent IA', 'Meta Business Agent'],
  réglages: [...REGLAGES, ...BRANCHES, 'Calendly', 'Google Sheets'],
  chiffres: ['Statistiques'],
};
const AGIR: Record<string, readonly string[]> = {
  'répondre à un client': ['Conversations'],
  'gérer et supprimer vos contacts': ['Contacts et campagnes'],
  'créer et supprimer des modèles': ['Modèles'],
  'publier des scénarios': ['Contacts et campagnes'],
  'préparer des campagnes': ['Contacts et campagnes'],
  'régler vos agents IA (chaque essai est débité de votre crédit IA)': ['Agent IA', 'Connaissance de l’agent IA', 'Meta Business Agent'],
  'brancher ou débrancher vos outils': BRANCHES,
  'allumer les messages automatiques de votre boutique ou de HubSpot': [...BOUTIQUES, 'HubSpot'],
  'créer une clé d’API': ['Mise en service et offre'],
  'régler votre espace': [...REGLAGES, 'Statistiques'],
};
/** Pour chaque mot, un outil qui le prouve. */
const TEMOINS: Record<string, string> = {
  conversations: 'get_messages', contacts: 'search_contacts', modèles: 'list_templates', campagnes: 'list_campaigns', scénarios: 'get_scenario',
  'agents IA': 'get_agent', réglages: 'get_setup_state', chiffres: 'get_message_stats',
  'répondre à un client': 'reply_in_open_window', 'gérer et supprimer vos contacts': 'update_contact', 'créer et supprimer des modèles': 'create_template',
  'publier des scénarios': 'create_scenario', 'préparer des campagnes': 'prepare_campaign',
  'régler vos agents IA (chaque essai est débité de votre crédit IA)': 'update_agent', 'brancher ou débrancher vos outils': 'connect_hubspot',
  'allumer les messages automatiques de votre boutique ou de HubSpot': 'set_shopify_message', 'créer une clé d’API': 'create_api_key', 'régler votre espace': 'rename_workspace',
};

describe('le texte court tient au catalogue', () => {
  it.each([
    ['lire', /^votre espace : (.+?)\. Jamais /, LIRE, 'mcp:read'],
    ['agir', /^(.+)\.$/, AGIR, 'mcp:write'],
  ] as const)('🔴 « %s » : chaque mot désigne des familles, et aucune famille n’échappe à la phrase', (cle, motif, table, droit) => {
    const mots = elements(motif.exec(PHRASES_CONSENTEMENT[cle][0])?.[1] ?? '');
    expect(mots).toEqual(Object.keys(table));
    const avecCeDroit = FAMILLES_OUTILS.filter((f) => f.outils.some((n) => outil(n).scope === droit)).map((f) => f.titre.fr);
    expect([...new Set(Object.values(table).flat())].sort()).toEqual([...avecCeDroit].sort());
    for (const mot of mots) {
      const temoin = outil(TEMOINS[mot]!);
      expect(temoin.scope, mot).toBe(droit);
      expect(FAMILLES_OUTILS.filter((f) => table[mot]!.includes(f.titre.fr)).some((f) => (f.outils as readonly string[]).includes(temoin.nom)), mot).toBe(true);
    }
    // L'anglais énumère autant de choses que le français.
    const en = PHRASES_CONSENTEMENT[cle][1];
    expect(elements(cle === 'lire' ? en.slice(en.indexOf(':') + 1, en.indexOf('.')) : en, ' and ').length).toBe(mots.length);
  });

  it('« jamais vos mots de passe ni vos clés d’API » : les deux lectures concernées le promettent aussi', () => {
    expect(PHRASES_CONSENTEMENT.lire[0]).toContain('Jamais vos mots de passe ni vos clés d’API');
    expect(outil('list_email_accounts').description).toMatch(/password is never/);
    expect(outil('list_api_keys').description).toMatch(/key itself is never shown again/);
  });
});

/** Un outil qui prépare rend `go_live`, le bouton qu'un administrateur clique dans la console, et sa description le dit. */
const auClic = (nom: string): boolean => /go_live/.test(outil(nom).description);

describe('ce qui attend un clic, et ce qui n’en attend pas', () => {
  it('🔴 une campagne, un modèle ou un scénario envoyé à une personne : au clic d’un administrateur', () => {
    expect(PHRASES_CONSENTEMENT.clic[0]).toMatch(/campagne.*modèle à un client.*attend votre clic dans la console, sauf ces messages automatiques et ce qui part avec une clé d’API/);
    for (const nom of ['prepare_campaign', 'control_campaign', 'retry_campaign_recipient', 'send_template_to_contact', 'send_scenario_to_contact']) {
      expect(auClic(nom), nom).toBe(true);
    }
  });

  /** Les outils qui agissent d'eux-mêmes et surprendraient, et le mot d'« agir » qui annonce chacun. */
  const SANS_CLIC: Record<string, readonly string[]> = {
    'gérer et supprimer vos contacts': ['delete_contacts'],
    'créer et supprimer des modèles': ['delete_template'],
    'régler vos agents IA (chaque essai est débité de votre crédit IA)': ['test_agent'],
    'brancher ou débrancher vos outils': [
      'disconnect_shopify', 'disconnect_woocommerce', 'disconnect_hubspot', 'disconnect_klaviyo', 'disconnect_channel', 'disconnect_rcs_channel',
    ],
    'allumer les messages automatiques de votre boutique ou de HubSpot': ['set_shopify_message', 'set_woocommerce_automation', 'set_hubspot_line'],
    'créer une clé d’API': ['create_api_key'],
  };

  it('🔴 ce qui se fait sans clic et surprendrait est nommé dans « agir »', () => {
    const dits = elements(PHRASES_CONSENTEMENT.agir[0].replace(/\.$/, ''));
    for (const [mot, outils] of Object.entries(SANS_CLIC)) {
      expect(dits, `« ${mot} » a disparu de la phrase, et ${outils.join(', ')} agit toujours sans clic`).toContain(mot);
      for (const nom of outils) {
        expect(outil(nom).scope, nom).toBe('mcp:write');
        expect(auClic(nom), `${nom} passe désormais par un clic : relisez « ${mot} »`).toBe(false);
        expect(FAMILLES_OUTILS.some((f) => AGIR[mot]!.includes(f.titre.fr) && (f.outils as readonly string[]).includes(nom)), nom).toBe(true);
        // Vu de tous les clients : la phrase se dit aussi à ChatGPT.
        expect(OUTILS_HORS_OPENAI.has(nom), nom).toBe(false);
      }
    }
    expect(outil('test_agent').description).toMatch(/Each test CHARGES the customer's credit/);
  });

  /** Les outils qui parlent d'un modèle, écrivent hors de l'espace et n'attendent aucun clic, sans qu'aucun envoi n'en parte de lui-même. */
  const SANS_ENVOI: Record<string, string> = {
    reply_in_open_window: 'une réponse, jamais un modèle',
    create_template: 'soumis à la validation de Meta',
    update_template: 'soumis à la validation de Meta',
    import_shopify_customers: 'des fiches, aucun message',
    set_hubspot_features: 'l’équipe envoie depuis la fiche HubSpot, une personne à la fois',
  };

  it('🔴 un outil qui peut faire partir un modèle sans clic est nommé dans « agir », ou excusé ici avec sa raison', () => {
    const trouves = OUTILS.filter((o) => o.scope === 'mcp:write' && !auClic(o.nom) && o.annotations.openWorldHint === true
      && /template|automatic message/i.test(o.description)).map((o) => o.nom);
    expect(trouves).toContain('set_hubspot_line');
    const nommes = Object.values(SANS_CLIC).flat();
    expect(trouves.filter((n) => !nommes.includes(n) && SANS_ENVOI[n] === undefined)).toEqual([]);
    // Une excuse qui ne sert plus se retire.
    expect(Object.keys(SANS_ENVOI).filter((n) => !trouves.includes(n))).toEqual([]);
  });

  it('la clé créée par l’application sait envoyer, sans rien demander', () => {
    expect(DROITS_CLE_APPLICATION).toContain('sends:create');
  });

  it('🔴 un achat : un clic ou une page de paiement, le passage entre Solo et Pro compris', () => {
    // « Ce clic » est celui de la phrase d'avant, dans la console.
    expect(PHRASES_CONSENTEMENT.clic[0]).toMatch(/attend votre clic dans la console/);
    expect(PHRASES_CONSENTEMENT.achat).toEqual(['Un achat attend ce clic ou votre paiement.', 'A purchase waits for that click or for your payment.']);
    // Rendre le numéro fourni à la fin de la formule, ou revenir sur ce choix : c'est le seul outil de vente sans clic ni page.
    for (const nom of OUTILS_QUI_VENDENT) {
      if (nom !== 'return_number_at_plan_end') expect(auClic(nom) || /Stripe|\bURL\b/.test(outil(nom).description), nom).toBe(true);
    }
    // De Solo à Pro, la page de Stripe ; de Pro à Solo, le clic.
    expect(auClic('subscribe_pro')).toBe(true);
    expect(outil('subscribe_pro').description).toMatch(/url is the Stripe page that shows and charges the difference[^:]*: nothing is charged before the person confirms there/);
    expect(outil('subscribe_pro').description).toMatch(/Nothing changes before an administrator clicks the button of go_live/);
  });

  it('🔴 l’achat ne s’annonce qu’à un client dont on sait qu’il peut acheter', () => {
    expect(annonceUnAchat([])).toBe(true);
    expect(annonceUnAchat([...OUTILS_HORS_OPENAI])).toBe(false);
    expect(annonceUnAchat(undefined)).toBe(false);
    // Les outils de vente sont masqués tous ensemble : en regarder un suffit.
    for (const nom of OUTILS_QUI_VENDENT) expect(OUTILS_HORS_OPENAI.has(nom), nom).toBe(true);
    for (const cle of ['lire', 'agir', 'clic'] as const) {
      expect(PHRASES_CONSENTEMENT[cle].join(' '), cle).not.toMatch(/achat|paie|acheter|recharg|formule|purchase|payment|\bbuy|top-up|\bplan\b/i);
    }
  });
});

it('le catalogue de la page porte une phrase pour chaque outil annoncé', () => {
  const quoi = new Map(OUTILS_MCP.map((o) => [o.nom as string, o.quoi]));
  for (const n of noms(outilsAutorises(TOUS, []))) expect(quoi.get(n)?.every((p) => p.trim() !== ''), n).toBe(true);
});
