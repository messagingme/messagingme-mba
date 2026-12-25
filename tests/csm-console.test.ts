import { describe, expect, it } from 'vitest';
import { CARTE_CONSOLE } from '../src/aide/carte-console';
import {
  besoinPourLaConsole, besoinsDe, consigneDeLaConsole, famillePourLaConsole, FAMILLES_LISIBLES,
} from '../src/csm/consigne';
import {
  ADRESSE_MAX, ARGS_DE_SEANCE, cheminDEmmener, cheminDeLaConsole, jamaisDansLaConsole, outilsDeSeanceExposes,
  outilsDesTextesConsole, outilsDuCsmConsole, SOCLE_CSM, textesDuCsmConsole,
} from '../src/csm/console/outils';
import { consigneDuPas } from '../src/csm/console/pas';
import { methode } from '../src/csm/methode';
import { LIBELLE_AJOUT_MEDIATHEQUE } from '../web/lib/partage/cibles-console';
import { REPERES } from '../src/csm/reperes';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import { aSonEcran } from '../src/csm/console/cibles';
import { creerExecuteurCsm } from '../src/csm/console/executeur';
import { OUTILS_DE_L_ETAPE } from '../src/mcp/mise-en-service';
import { AIDE_NUMERO_FOURNI } from '../web/lib/partage/aide-connexion';
import { LISTES } from '../src/mcp/ecran';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * LE CSM DE LA CONSOLE, SA CONSIGNE ET SES OUTILS (lot 4, livraison 4.1). La compétence de Claude Code, elle, est gardée
 * octet pour octet par `tests/plugin-csm.test.ts` : la variante `console` de la méthode ne doit rien y changer.
 */

const NOMS_MCP = new Set(OUTILS.map((o) => o.nom));

describe('la consigne de la console', () => {
  const texte = consigneDeLaConsole();

  it('🔴 donne l’heure de Paris, hiver comme été, et interdit de dire celle d’UTC (essai 426)', () => {
    const hiver = consigneDuPas(new Date('2026-12-24T08:12:00Z'));
    expect(hiver).toContain('Nous sommes le 2026-12-24 (UTC)');
    expect(hiver).toContain('Paris est à UTC+1.');
    expect(hiver).toContain('jamais celle d’UTC');
    expect(consigneDuPas(new Date('2026-07-01T23:30:00Z'))).toContain('Paris est à UTC+2.');
    // La même toute la journée : la marque de cache posée sur elle en dépend.
    expect(consigneDuPas(new Date('2026-12-24T21:40:00Z'))).toBe(hiver);
  });

  it('porte la méthode en variante console, entière', () => {
    expect(texte).toContain(methode('console'));
  });

  it('ne parle jamais comme Claude Code : ni compétence à suivre, ni permission à refuser, ni outil branché dans Claude', () => {
    for (const phrase of [
      'Si Claude Code refuse', 'suivez la compétence', 'dans le dossier de cette compétence', 'branché dans Claude',
      'compétence `regles-whatsapp`', 'compétence `faq`', 'compétence `mise-en-service`',
    ]) expect(texte, phrase).not.toContain(phrase);
  });

  it('nomme ses outils de séance', () => {
    for (const nom of Object.keys(ARGS_DE_SEANCE)) expect(texte, nom).toContain(`\`${nom}\``);
  });

  it('donne l’adresse de la fiche du numéro fourni, que le modèle n’a nulle part ailleurs', () => {
    expect(texte).toContain(AIDE_NUMERO_FOURNI.fr);
  });

  it('indexe chaque besoin relu par son identifiant, sans en porter la recette (elle se lit à la demande)', () => {
    for (const b of besoinsDe()) {
      expect(texte, b.id).toContain(`(\`${b.id}\`) : « ${b.declencheurs[0]} »`);
      expect(texte, b.id).not.toContain(`### ${b.titre}`);
    }
  });

  it('🔴 essai 374 (Julien : « raconte pas ta vie ») : une vérification réussie se tait, un repère interne ne se dit pas', () => {
    expect(texte).toContain('**Ne dites que ce qui fait avancer la personne**');
    expect(texte).toContain('Une\n  vérification réussie se tait');
    expect(texte).toContain('le nom\n  d’un niveau, d’un besoin ou d’un mode du catalogue ne se dit jamais');
    // La règle vit dans le panneau de la console : la compétence de Claude Code, à sa limite de taille, n'en reçoit rien.
    expect(methode('claude_code')).not.toContain('Ne dites que ce qui fait avancer la personne');
  });

  it('🔴 essai 373 : sans alerte, le bilan de santé se tait dans la MÉTHODE de la console, qui passait avant la règle du panneau', () => {
    // Le CSM disait encore « Votre espace ne signale aucune alerte, et votre numéro WhatsApp est branché » : la méthode,
    // lue avant le panneau, lui demandait le bilan d'abord. La variante console le dit là, la compétence ne change pas.
    expect(methode('console')).toContain('**Sans alerte, n’en dites rien** : ni que vous lisez l’espace, ni ce qui va bien');
    expect(methode('claude_code')).not.toContain('Sans alerte, n’en dites rien');
    expect(methode('claude_code')).toContain('dites chaque alerte, ce qu’elle empêche et qui la\n  lève. Une lecture manquée se dit');
  });

  it('la méthode par défaut reste celle de Claude Code, et les deux variantes diffèrent', () => {
    expect(methode()).toBe(methode('claude_code'));
    expect(methode('console')).not.toBe(methode('claude_code'));
    // Lot 6 (Julien à l'essai 401) : l'adresse du bouton se clique dans le panneau, une publication s'ouvre dans l'éditeur, le
    // clic revient au CSM, et un fichier du poste entre par le bouton du panneau ; la console seule, Claude Code inchangé.
    for (const mot of [
      'Écrivez aussi cette adresse en entier, seule sur sa ligne : elle se clique dans le panneau',
      'la console ouvre plutôt son éditeur et entoure son bouton « Publier »', '(« Publier les modifications »)',
      'Son clic, sur l’un ou l’autre, vous est', 'enchaînez sur la suite sans attendre qu’elle vous relance',
      `« ${LIBELLE_AJOUT_MEDIATHEQUE.fr} »`, '`add_media` ne sert qu’à une adresse en https',
    ]) {
      expect(methode('console'), mot).toContain(mot);
      expect(methode('claude_code'), mot).not.toContain(mot);
    }
    expect(methode('claude_code')).toContain('Si Claude Code refuse l’appel');
  });
});

describe('la recette d’un besoin et la famille d’un outil, lues à la demande', () => {
  it('chaque besoin relu se lit, un besoin inconnu rend null', () => {
    for (const b of besoinsDe()) {
      const r = besoinPourLaConsole(b.id);
      expect(r, b.id).not.toBeNull();
      expect(r, b.id).toContain(`### ${b.titre} (\`${b.id}\`)`);
      if ((b.outilsDuClient ?? []).length > 0) expect(r, b.id).toContain('par `lire_outils_du_client`');
    }
    expect(besoinPourLaConsole('inconnu')).toBeNull();
  });

  it('un niveau mené par une compétence se dit sans elle : la mise en service est menée, le reste passe par Claude Code', () => {
    const textes = besoinsDe().map((b) => besoinPourLaConsole(b.id) ?? '').join('\n');
    expect(textes).not.toContain('le mène déjà : suivez-la');
    for (const b of besoinsDe()) {
      for (const n of b.niveaux) {
        if (n.competence === undefined) continue;
        const r = besoinPourLaConsole(b.id) ?? '';
        expect(r, `${b.id} : ${n.titre}`).toContain(n.competence === 'mise-en-service'
          ? 'la mise en service de l’espace'
          : `le plugin Messaging Me (son guide « ${n.competence} »)`);
      }
    }
  });

  it('un niveau monté avec Claude Code ne porte ni ses outils ni sa recette : aucun outil à secret n’entre par lui', () => {
    // `set_incoming_webhook_secret` n'est pas dans la liste : la méthode le nomme pour dire de NE PAS l'appeler, et
    // `jamaisDansLaConsole` l'écarte de toute façon.
    const tout = textesDuCsmConsole().join('\n');
    for (const nom of ['create_api_key', 'create_webhook_endpoint', 'connect_shopify', 'send_test_event']) {
      expect(tout, nom).not.toContain(`\`${nom}\``);
    }
  });

  it('chaque famille, et les passerelles, se lisent', () => {
    for (const f of FAMILLES_LISIBLES) expect(famillePourLaConsole(f).length, f).toBeGreaterThan(100);
  });
});

describe('les outils MCP que les textes du CSM de la console nomment (par le socle ou par appeler_outil)', () => {
  const liste = outilsDesTextesConsole();

  it('sont figés : un outil n’y entre ni n’en sort sans que ce test, relu, le dise', () => {
    // Le lot 4 de la parité (la campagne de bout en bout et le parcours de conversation) y fait entrer la famille des
    // campagnes, les audiences de Shopify, WooCommerce et Klaviyo, et les cinq écritures de son chemin, cartographiées.
    // `set_message_budget` en est sorti au lot 2 de la parité des deux CSM : le budget des messages se répond par la FAQ
    // (`lire_faq`), et l’outil reste appelable par `appeler_outil` (une écriture sans cible motivée, `ECRITURES_SANS_CIBLE`).
    // Le lot 5 de la parité y fait entrer les outils branchés au service des audiences : synchroniser, rattraper, importer
    // (leurs aperçus et leur suivi compris), une liste HubSpot, la reprise d'une boutique en pause, tous cartographiés.
    // Le lot 9 y fait entrer deux outils de l'agent de Meta : l'essai qui suit une série de changements, et l'envoi chez Meta
    // d'un outil ajouté. Ses dix-sept autres écritures ne sont pas nommées, `chercher_outils` les trouve.
    // La relance de devis avec son PDF y fait entrer `update_contact` : lui seul vide un champ de la fiche.
    expect(liste).toEqual([
      'activate_agent', 'activate_number', 'add_agent_tool', 'add_knowledge', 'add_media', 'attach_connector_call',
      'cancel_scheduled_publication', 'contact_support', 'control_conversation', 'create_agent', 'create_automation',
      'create_connector_call', 'create_connector_system', 'create_contact', 'create_field', 'create_incoming_webhook',
      'create_saved_segment', 'create_scenario', 'create_template', 'create_whatsapp_form', 'create_widget',
      'duplicate_scenario', 'find_contacts', 'get_account_status', 'get_agent', 'get_business_hours',
      'get_calendly_state', 'get_campaign', 'get_campaign_stats', 'get_contact', 'get_contact_journey',
      'get_conversation', 'get_credit', 'get_go_live', 'get_incoming_webhook', 'get_klaviyo_state',
      'get_message_budget', 'get_messages', 'get_plan', 'get_scenario', 'get_scenario_templates',
      'get_scenario_test_link', 'get_setup_state', 'get_shopify_order_history', 'get_shopify_purchases', 'get_shopify_state',
      'get_template_status', 'get_woocommerce_order_history', 'get_woocommerce_state', 'import_contacts', 'import_document_text',
      'import_hubspot_list', 'import_shopify_customers', 'import_shopify_order_history', 'import_site',
      'import_woocommerce_order_history', 'launch_campaign', 'list_agents', 'list_automations', 'list_connector_calls',
      'list_connector_systems', 'list_conversations', 'list_delivery_errors', 'list_fields', 'list_hubspot_lists',
      'list_incoming_webhooks', 'list_saved_segments', 'list_scenarios', 'list_system_errors', 'list_tags', 'list_templates',
      'list_whatsapp_forms', 'prepare_campaign', 'preview_contacts_import', 'preview_shopify_customers',
      'preview_shopify_order_history', 'preview_site', 'preview_woocommerce_order_history', 'propose_go_live',
      'publish_meta_agent_tools', 'publish_whatsapp_form', 'request_number_code', 'resume_shopify_store', 'send_template_to_contact', 'set_agent_tools',
      'set_business_hours', 'set_contacts_consent', 'set_default_responder', 'set_meta_agent_active', 'set_transfer_mode',
      'simulate_scenario', 'subscribe_pro', 'sync_klaviyo_segments', 'sync_shopify_customer_tags', 'test_agent',
      'test_connector_call', 'test_connector_system', 'test_js_function', 'test_meta_agent', 'update_agent', 'update_agent_tool', 'update_automation',
      'update_connector_system', 'update_contact', 'update_incoming_webhook', 'update_scenario', 'update_template',
    ]);
  });

  it('existent tous au serveur MCP', () => {
    for (const nom of liste) expect(NOMS_MCP.has(nom), nom).toBe(true);
  });

  it('écartent les effacements, déconnexions, révocations, connexions, gestes sur les accès et secrets', () => {
    for (const nom of ['erase_conversation_messages', 'erase_incoming_webhook_payload', 'delete_contacts', 'delete_field',
      'prepare_contacts_deletion', 'disconnect_number', 'revoke_api_key', 'connect_shopify', 'connect_hubspot',
      'invite_member', 'rename_member', 'remove_member', 'set_member_role', 'set_member_disabled', 'create_api_key',
      'create_webhook_endpoint', 'set_incoming_webhook_secret', 'create_mcp_server',
      'update_email_account', 'send_message', 'reply_in_open_window', 'start_whatsapp_connection', 'watch_whatsapp_connection']) {
      expect(NOMS_MCP.has(nom), `${nom} existe au serveur`).toBe(true);
      expect(jamaisDansLaConsole(nom), nom).toBe(true);
    }
    expect(jamaisDansLaConsole('create_scenario')).toBe(false);
    // Un webhook sortant se règle, hors son secret neuf, qu'`exclusionParSesArguments` refuse (`csm-cibles.test.ts`).
    expect(jamaisDansLaConsole('update_webhook_endpoint')).toBe(false);
  });

  it('couvrent chaque outil que nomme un niveau que la console mène (ce qu’il fait, son test, ses prérequis)', () => {
    // `auOui` n'en est pas : ce sont les gestes de la page du oui (`DemandeAction['type']`), que seul le clic joue. Un
    // niveau qu'une compétence de Claude Code mène (hors la mise en service) se monte avec Claude Code : la console le
    // propose sans le construire, et ses outils à secret lui restent fermés.
    for (const b of besoinsDe()) {
      for (const n of b.niveaux) {
        if (n.competence !== undefined && n.competence !== 'mise-en-service') continue;
        const noms = [...n.outils, ...n.test.outils, ...n.prerequis.map((p) => p.verifiePar)];
        for (const nom of noms) {
          expect(jamaisDansLaConsole(nom), `${b.id} : ${nom} est exclu de la console`).toBe(false);
          expect(liste, `${b.id} : ${nom}`).toContain(nom);
        }
      }
    }
  });

  it('portent les outils de chaque étape de la mise en service, que la méthode de la console fait mener', () => {
    // Sauf le branchement du numéro : la page « Connecter WhatsApp » le mène, le CSM l'accompagne (4.5, relecture de la 4.5 :
    // le lien de Claude Code choisirait la voie, son attente tiendrait le panneau).
    const parLaPage = ['start_whatsapp_connection', 'watch_whatsapp_connection'];
    expect(OUTILS_DE_L_ETAPE.connecter_numero).toEqual(expect.arrayContaining(parLaPage));
    for (const nom of Object.values(OUTILS_DE_L_ETAPE).flat()) {
      if (parLaPage.includes(nom)) expect(liste, nom).not.toContain(nom);
      else expect(liste, nom).toContain(nom);
    }
  });
});

describe('les outils de séance', () => {
  const exposes = outilsDeSeanceExposes();

  it('sont onze, aucun ne porte le nom d’un outil MCP, et chacun a un schéma objet', () => {
    // Les trois derniers depuis la parité des deux CSM, lot 2 : la FAQ, les règles de WhatsApp et les fiches d’aide.
    expect(exposes.map((o) => o.name)).toEqual([
      'noter_besoin', 'lire_besoin', 'lire_outils_du_client', 'emmener', 'montrer', 'chercher_outils', 'lire_outil', 'appeler_outil',
      'lire_faq', 'lire_regles', 'lire_fiche',
    ]);
    for (const o of exposes) {
      expect(NOMS_MCP.has(o.name), o.name).toBe(false);
      expect((o.parameters as { type?: string }).type, o.name).toBe('object');
      expect(o.parameters as object, o.name).not.toHaveProperty('$schema');
    }
  });

  it('annoncent leurs bornes : les besoins, les familles, la longueur d’une adresse, et les écrans dans la description', () => {
    const outil = (nom: string) => exposes.find((o) => o.name === nom);
    const schema = (nom: string) => JSON.stringify(outil(nom)?.parameters);
    for (const b of besoinsDe()) expect(schema('lire_besoin'), b.id).toContain(`"${b.id}"`);
    for (const f of FAMILLES_LISIBLES) expect(schema('lire_outils_du_client'), f).toContain(`"${f}"`);
    expect(schema('emmener')).toContain(`"maxLength":${ADRESSE_MAX}`);
    expect(schema('emmener')).toContain('"required":["vers"]');
    for (const e of CARTE_CONSOLE) expect(outil('emmener')?.description, e.cle).toContain(e.cle);
    // `montrer` : chaque repère dans l'énumération du schéma ET dans la description, avec ce qu'il est.
    for (const r of REPERES) {
      expect(schema('montrer'), r.cle).toContain(`"${r.cle}"`);
      expect(outil('montrer')?.description, r.cle).toContain(`${r.cle} (${r.quoi})`);
    }
  });

  it('🔴 emmener nomme les deux écrans du menu Compte, absents de la carte, sous leur libellé et leur adresse (séance geste_collegue)', () => {
    const description = exposes.find((o) => o.name === 'emmener')!.description;
    const menu = readFileSync(resolve(__dirname, '..', 'web', 'components', 'AccountMenu.tsx'), 'utf8');
    for (const [libelle, adresse] of [['Compte & équipe', LISTES.equipe], ['Mon compte', LISTES.compte]] as const) {
      expect(description, libelle).toContain(`« ${libelle} » (${adresse},`);
      // Le libellé est celui du menu, et l’adresse, celle de son lien ; la carte ne la porte pas, d’où sa place ici.
      expect(menu, libelle).toContain(`href="${adresse}"`);
      expect(menu, libelle).toContain(`t('${libelle}'`);
      expect(CARTE_CONSOLE.map((e) => e.href), libelle).not.toContain(adresse);
      expect(cheminDEmmener(adresse, 'https://console.messagingme.app'), libelle).toBe(adresse);
    }
  });

  it('🔴 appeler_outil annonce `arguments` facultatif, `{}` par défaut, et l’applique (jaune du lot 1)', () => {
    const schema = exposes.find((o) => o.name === 'appeler_outil')!.parameters as {
      required?: string[]; properties?: Record<string, { default?: unknown }>;
    };
    expect(schema.required).toEqual(['nom']);
    expect(schema.properties?.arguments?.default).toEqual({});
    expect(ARGS_DE_SEANCE.appeler_outil.safeParse({ nom: 'list_tags' })).toMatchObject({ success: true, data: { arguments: {} } });
    expect(ARGS_DE_SEANCE.appeler_outil.safeParse({ nom: 'list_tags', arguments: null }).success).toBe(false);
    expect(ARGS_DE_SEANCE.appeler_outil.safeParse({ nom: 'list_tags', arguments: [] }).success).toBe(false);
  });

  it('refusent ce que leur schéma refuse', () => {
    expect(ARGS_DE_SEANCE.lire_besoin.safeParse({ besoin: 'inconnu' }).success).toBe(false);
    expect(ARGS_DE_SEANCE.lire_besoin.safeParse({ besoin: besoinsDe()[0]!.id, autre: 1 }).success).toBe(false);
    expect(ARGS_DE_SEANCE.emmener.safeParse({ vers: 'x'.repeat(ADRESSE_MAX + 1) }).success).toBe(false);
    expect(ARGS_DE_SEANCE.emmener.safeParse({}).success).toBe(false);
    expect(ARGS_DE_SEANCE.emmener.safeParse({ vers: 'accueil' }).success).toBe(true);
    expect(ARGS_DE_SEANCE.montrer.safeParse({ repere: 'inconnu' }).success).toBe(false);
    expect(ARGS_DE_SEANCE.montrer.safeParse({ repere: 'brancher_numero' }).success).toBe(true);
  });
});

describe('emmener n’ouvre que la console', () => {
  const APP = 'https://console.messagingme.app';

  it('rend un chemin de la console', () => {
    expect(cheminDeLaConsole('/scenarios/abc?x=1', APP)).toBe('/scenarios/abc?x=1');
    expect(cheminDeLaConsole(`${APP}/mise-en-ligne?id=42#a`, APP)).toBe('/mise-en-ligne?id=42#a');
    expect(cheminDeLaConsole(`  ${APP}/accueil  `, APP)).toBe('/accueil');
  });

  it('refuse tout autre hôte, et ce qui en changerait (mesuré à la relecture : contrôle, double barre)', () => {
    for (const a of [
      '//evil.example/x', '/\\evil.example', 'https://evil.example/x', 'javascript:alert(1)',
      'https://console.messagingme.app.evil.example/', 'http://console.messagingme.app/accueil', 'accueil', '',
      '/\t/evil.example/x', '/\n/evil.example/x', '/\r/evil.example/x', `${APP}//evil.example/x`, '/..//evil.example/x',
      `${APP}/\t/evil.example`, '/accueil\u0000',
    ]) {
      expect(cheminDeLaConsole(a, APP), JSON.stringify(a)).toBeNull();
    }
  });

  it('mène à un écran de la carte par sa clé, ou à une adresse de la console, jamais ailleurs', () => {
    const accueil = CARTE_CONSOLE.find((e) => e.cle === 'accueil');
    expect(cheminDEmmener('accueil', APP)).toBe(accueil?.href);
    expect(cheminDEmmener(`${APP}/mise-en-ligne?id=7`, APP)).toBe('/mise-en-ligne?id=7');
    expect(cheminDEmmener('ecran-inconnu', APP)).toBeNull();
    expect(cheminDEmmener('https://evil.example/', APP)).toBeNull();
  });
});

describe('les phrases liées du CSM de la console', () => {
  it('la consigne apprend au modèle à lier une phrase à une zone, avec une clé de repère réelle', () => {
    const consigne = consigneDeLaConsole();
    const lien = /\]\(repere:([a-z]+(?:_[a-z]+)*)\)/.exec(consigne);
    expect(lien, 'la consigne montre la forme du lien').not.toBeNull();
    expect(REPERES.map((r) => r.cle)).toContain(lien![1]);
  });
});

describe('🔴 le socle du CSM de la console (parité des deux CSM, tâche 1.4)', () => {
  it('est figé : l’état et l’offre, les listes des objets courants et leurs quatre lectures, le bouton du oui et le Support', () => {
    expect(outilsDuCsmConsole()).toEqual([
      'contact_support', 'get_agent', 'get_business_hours', 'get_credit', 'get_go_live', 'get_plan', 'get_scenario', 'get_setup_state',
      'get_template_status', 'list_agents', 'list_automations', 'list_connector_systems', 'list_conversations', 'list_fields',
      'list_incoming_webhooks', 'list_scenarios', 'list_tags', 'list_templates', 'propose_go_live',
    ]);
    expect([...SOCLE_CSM].sort()).toEqual(outilsDuCsmConsole());
    for (const nom of SOCLE_CSM) {
      expect(NOMS_MCP.has(nom), nom).toBe(true);
      expect(jamaisDansLaConsole(nom), nom).toBe(false);
    }
    expect(outilsDuCsmConsole().length + outilsDeSeanceExposes().length).toBeLessThanOrEqual(30);
  });

  it('🔴 ses définitions et celles des outils de séance tiennent sous 120 000 caractères (213 000 avant le socle)', async () => {
    const bouchon = (): unknown => new Proxy(function () {} as never, {
      get: (_c, p) => (typeof p === 'symbol' || p === 'then' ? undefined : bouchon()),
      apply: () => bouchon(),
    });
    const socle = await creerExecuteurCsm(bouchon() as DepsMcp).lister();
    expect(socle.map((o) => o.name).sort()).toEqual(outilsDuCsmConsole());
    expect(JSON.stringify([...socle, ...outilsDeSeanceExposes()]).length).toBeLessThan(120_000);
  });

  it('🔴 chaque outil que ses textes nomment reste appelable par appeler_outil : au catalogue, jamais exclu, montré s’il écrit', () => {
    for (const nom of outilsDesTextesConsole()) {
      const o = OUTILS.find((x) => x.nom === nom);
      expect(o, nom).toBeDefined();
      expect(jamaisDansLaConsole(nom), nom).toBe(false);
      if (!o!.annotations.readOnlyHint) expect(aSonEcran(nom), `${nom} écrit sans écran`).toBe(true);
    }
  });
});
