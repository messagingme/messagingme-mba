import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CATALOGUE } from '../src/csm/catalogue';
import { CAMPAGNE, PARCOURS_DE_LA_CAMPAGNE } from '../src/csm/besoins/campagne';
import { PARCOURS_CONVERSATION } from '../src/csm/besoins/parcours-conversation';
import {
  BOUTIQUE_SHOPIFY, GESTE_CLIC_CAMPAGNE, LIMITE_CAMPAGNE_UNE_FOIS, LIMITE_OFFRE_MARKETING, NUMERO_API,
} from '../src/csm/besoins/boutique-shopify';
import { PAIEMENT } from '../src/csm/besoins/rappel-rendez-vous';
import { MAX_REPONSES_RAPIDES, MAX_TEXTE_REPONSE_RAPIDE } from '../web/lib/partage/message-rapide';
import { FORMES_ETAPE, LIGNES_MENU_MAX, sousEtapes, type Etape } from '../src/workflow/recette';
import { besoinPourLaConsole, fichiersDuCsm } from '../src/csm/consigne';
import type { BesoinEcrit, Niveau } from '../src/csm/types';
import { RESULTAT_MAX } from '../src/csm/console/fil';
import { offreDeLaCarte } from '../src/offres/offre-des-outils';

/**
 * LA CAMPAGNE DE BOUT EN BOUT ET SA SOUS-RECETTE, LE PARCOURS DE CONVERSATION (parité des deux CSM, lot 4, plan
 * `docs/superpowers/plans/2026-12-18-parite-campagne-de-bout-en-bout.md`). `tests/csm-catalogue.test.ts` garde chaque besoin
 * comme les autres (déclencheurs, outils servis, offre dérivée, fiches, noms, recette lue) ; ici, ce que le plan de Julien
 * exige d'EUX : le parcours dans son ordre (le modèle, la suite, l'audience proposée et comptée, la campagne, le bouton),
 * l'audience affinée par la boutique ou Klaviyo quand ils sont branchés, l'appel d'API essayé avant d'entrer dans le
 * scénario, et les phrases partagées avec la boutique Shopify importées, jamais recopiées.
 */

const campagne = CAMPAGNE as BesoinEcrit;
const parcours = PARCOURS_CONVERSATION as BesoinEcrit;
const [unMessage, avecUneSuite, avecLAgent] = campagne.niveaux as [Niveau, Niveau, Niveau];
const [boutons, avecUnAppel] = parcours.niveaux as [Niveau, Niveau];

/** Chaque outil est au niveau, dans cet ordre. */
function dansLOrdre(n: Niveau, ...ordre: string[]): void {
  const rang = (o: string): number => (n.outils as readonly string[]).indexOf(o);
  for (const o of ordre) expect(rang(o), `${n.titre} : ${o}`).toBeGreaterThanOrEqual(0);
  for (let i = 1; i < ordre.length; i++) {
    expect(rang(ordre[i - 1]!), `${n.titre} : ${ordre[i - 1]} avant ${ordre[i]}`).toBeLessThan(rang(ordre[i]!));
  }
}

/** Les étapes d'une recette, à toute profondeur. */
const toutes = (e: Etape): Etape[] => [e, ...sousEtapes(e).flatMap(toutes)];

describe('la campagne de bout en bout', () => {
  it('au catalogue et relue, avec sa sous-recette : les deux CSM s’en servent dès le déploiement', () => {
    for (const b of [campagne, parcours]) {
      expect(CATALOGUE, b.id).toContain(b);
      expect(b.etat, b.id).toBe('relu');
      expect(besoinPourLaConsole(b.id), b.id).not.toBeNull();
      expect(fichiersDuCsm().map((f) => f.chemin), b.id).toContain(`besoins/${b.id}.md`);
    }
  });

  it('🔴 le parcours de Julien, dans son ordre : le message, la suite, l’audience proposée, la campagne, le bouton', () => {
    expect(PARCOURS_DE_LA_CAMPAGNE.map((e) => e.slice(0, 12))).toEqual([
      '1. Le messag', '2. La suite,', '3. L’audienc', '4. La campag', '5. Le bouton',
    ]);
    expect(unMessage.construction).toBe(PARCOURS_DE_LA_CAMPAGNE);
    // Les deux autres niveaux y renvoient, au lieu de le recopier.
    for (const n of [avecUneSuite, avecLAgent]) expect(n.construction?.[0], n.titre).toContain('celui du niveau 1, dans son ordre');
  });

  it('🔴 à chaque niveau, le modèle avant la campagne, l’audience lue puis comptée avant elle, le bouton après', () => {
    for (const n of campagne.niveaux) {
      dansLOrdre(n, 'create_template', 'get_shopify_state', 'find_contacts', 'prepare_campaign', 'launch_campaign');
      dansLOrdre(n, 'list_templates', 'update_template', 'get_woocommerce_state', 'get_klaviyo_state', 'find_contacts');
      expect(n.auOui, n.titre).toContain('campagne');
    }
  });

  it('🔴 l’audience est proposée, chacune avec son nombre, affinée par la boutique ou Klaviyo quand ils sont branchés', () => {
    const audience = PARCOURS_DE_LA_CAMPAGNE[2];
    for (const mot of [
      '`get_shopify_state`', '`get_woocommerce_state`', '`get_klaviyo_state`', 'Une boutique branchée affine l’audience',
      'Klaviyo, par ses segments suivis', 'Sans outil branché, les critères de Messaging Me', 'CHACUNE AVEC SON NOMBRE',
      '`find_contacts`', '`opted_in`', 'c’est la question qui départage, pas une option poussée', '`create_saved_segment`',
      // Ne rien pousser (la méthode) : une audience qu'elle a déjà dite se compte, sans en proposer d'autres.
      'se compte telle quelle, sans en proposer d’autres',
      // Le compte de `find_contacts` est un maximum (relecture du lot 4) : les STOP et les injoignables y sont.
      'dit « jusqu’à N »', 'ce compte est un maximum',
    ]) expect(audience, mot).toContain(mot);
    // La campagne dit, avant le bouton, le nombre du récapitulatif (pas celui de `find_contacts`), et rien ne part sans le clic.
    expect(PARCOURS_DE_LA_CAMPAGNE[3]).toContain('le nombre de contacts qui recevront le message (celui du bouton)');
    expect(PARCOURS_DE_LA_CAMPAGNE[4]).toContain('rien ne part avant le clic d’un administrateur');
  });

  it('🔴 lot 6 (Julien à l’essai 401) : le CSM est force de proposition, des audiences dites par ce que les clients ont FAIT, les étiquettes en complément', () => {
    const audience = PARCOURS_DE_LA_CAMPAGNE[2];
    for (const mot of [
      'soyez force de proposition', 'DITES PAR CE QUE SES CLIENTS ONT FAIT', 'ceux qui ont commandé ces trente derniers jours',
      'les acheteurs d’un produit, avec une boutique', 'ceux qui lui ont écrit ce mois-ci', 'ceux qui ont cliqué un lien de ses messages récemment',
      'ses inactifs depuis trois mois', 'Une étiquette ou un segment enregistré vient en complément', 'jamais par sa seule clé',
      // Relecture du lot 6 : un espace récent gonfle les inactifs ; la date de suivi se dit avec le nombre.
      '« activity_complete_since » de `find_contacts`', 'le nombre peut être gonflé',
    ]) expect(audience, mot).toContain(mot);
    // L'usage d'abord : les audiences par ce qu'ils ont fait sont dites AVANT les étiquettes en complément.
    expect(audience.indexOf('DITES PAR CE QUE SES CLIENTS ONT FAIT')).toBeLessThan(audience.indexOf('vient en complément'));
    // Ce que la recette propose, `find_contacts` le filtre (sa description le dit), sans critère inventé.
    const outil = readFileSync(resolve(__dirname, '..', 'src', 'mcp', 'outils-campagnes.ts'), 'utf8');
    for (const critere of ['days since the last one', 'bought, not bought', 'wrote within N days', 'clicked within N days', 'inactive_for_days', 'activity_complete_since']) {
      expect(outil, critere).toContain(critere);
    }
  });

  it('🔴 le coût dit avant le clic : sur la ligne de crédit, le montant que rend prepare_campaign ; sinon le prix de Meta, français', () => {
    const cout = PARCOURS_DE_LA_CAMPAGNE[3];
    for (const mot of [
      'Sur la ligne de crédit', '« whatsapp_credit »', '« estimated_cost_eur_excl_tax »', 'commission comprise',
      '« missing_eur_excl_tax »', 'il empêche le lancement', '« billable_messages_up_to »', 'valable pour des numéros français',
      'une audience hors de France se chiffre sur la grille de Meta',
    ]) expect(cout, mot).toContain(mot);
    // Les noms cités sont ceux que `prepare_campaign` rend : un nom changé là-bas laisserait la recette citer un champ absent.
    const outil = readFileSync(resolve(__dirname, '..', 'src', 'mcp', 'outils-campagnes.ts'), 'utf8');
    for (const champ of ['whatsapp_credit', 'estimated_cost_eur_excl_tax', 'missing_eur_excl_tax', 'billable_messages_up_to']) {
      expect(outil, champ).toContain(`${champ}: `);
    }
    // Le prix de Meta que lit la recette est celui de la France (`prixMetaFrance`) : la limite le dit.
    expect(readFileSync(resolve(__dirname, '..', 'src', 'mcp', 'prix-meta.ts'), 'utf8')).toContain("marche: 'France'");
    const limite = unMessage.limites.find((l) => l.startsWith('Le coût dit avant le clic'))!;
    expect(limite).toContain('Avec la ligne de crédit, c’est ce qu’elle paiera, commission comprise');
    expect(limite).toContain('pour des numéros français');
  });

  it('🔴 avec une suite, le parcours se construit, se simule et se publie AVANT la campagne qui le lance', () => {
    dansLOrdre(avecUneSuite, 'create_template', 'create_scenario', 'simulate_scenario', 'propose_go_live', 'prepare_campaign');
    expect(avecUneSuite.auOui).toEqual(expect.arrayContaining(['publier', 'campagne']));
    expect(avecUneSuite.construction?.[0]).toContain('le besoin `parcours_conversation`');
    expect(avecUneSuite.construction?.[0]).toContain('AVANT la campagne');
  });

  it('🔴 le consentement déclaré passe par la page du oui de la personne, jamais par le CSM', () => {
    for (const n of campagne.niveaux) {
      expect(n.outils, n.titre).toContain('set_contacts_consent');
      expect(n.auOui, n.titre).toContain('consentement_contacts');
      expect(n.gestesDeLaPersonne.some((g) => g.includes('« Passer N contacts en opt-in »') && g.includes('jamais à sa place')), n.titre).toBe(true);
    }
  });

  it('🔴 les phrases partagées avec la boutique Shopify s’importent, jamais recopiées', () => {
    for (const n of campagne.niveaux) {
      expect(n.gestesDeLaPersonne, n.titre).toContain(GESTE_CLIC_CAMPAGNE);
      expect(n.limites, n.titre).toEqual(expect.arrayContaining([LIMITE_CAMPAGNE_UNE_FOIS, LIMITE_OFFRE_MARKETING]));
      expect(n.prerequis[0], n.titre).toBe(NUMERO_API);
      // Le prérequis de paiement (relecture du lot 4) : celui du rappel de rendez-vous, importé.
      expect(n.prerequis[1], n.titre).toBe(PAIEMENT);
    }
    const reachat = (BOUTIQUE_SHOPIFY as BesoinEcrit).niveaux.find((n) => n.titre === 'Réachat et reconquête')!;
    expect(reachat.limites).toEqual(expect.arrayContaining([LIMITE_CAMPAGNE_UNE_FOIS, LIMITE_OFFRE_MARKETING]));
    // Leur texte n'est écrit qu'une fois dans les besoins : une copie dériverait de l'autre sans que rien ne le voie.
    const dossier = resolve(__dirname, '..', 'src', 'csm', 'besoins');
    const sources = readdirSync(dossier).map((f) => readFileSync(resolve(dossier, f), 'utf8')).join('\n');
    // (Un fragment par phrase, pris dans un seul de ses morceaux de texte : une phrase s'écrit sur plusieurs lignes.)
    for (const fragment of [
      'Cliquer le bouton de chaque campagne, en administrateur', 'Une campagne part une fois, sur votre clic',
      'Une offre est un message Marketing', 'Des modèles qui peuvent partir',
    ]) {
      expect(sources.split(fragment).length - 1, fragment).toBe(1);
    }
  });
});

describe('🔴 les outils branchés, lus d’abord quand ils ne l’ont jamais été (parité des deux CSM, lot 5)', () => {
  const audience = PARCOURS_DE_LA_CAMPAGNE[2];
  /** Chaque import et l'aperçu qui le précède. */
  const APERCUS = [
    ['preview_shopify_order_history', 'import_shopify_order_history'],
    ['preview_woocommerce_order_history', 'import_woocommerce_order_history'],
    ['preview_shopify_customers', 'import_shopify_customers'],
    ['list_hubspot_lists', 'import_hubspot_list'],
  ] as const;

  it('🔴 l’étape de l’audience les nomme, chaque aperçu AVANT son import, lu et dit chiffres compris, avant de compter', () => {
    for (const nom of ['sync_shopify_customer_tags', 'sync_klaviyo_segments', 'resume_shopify_store', ...APERCUS.flat()]) {
      expect(audience, nom).toContain(`\`${nom}\``);
    }
    for (const [apercu, ecriture] of APERCUS) {
      expect(audience.indexOf(`\`${apercu}\``), apercu).toBeLessThan(audience.indexOf(`\`${ecriture}\``));
    }
    for (const mot of [
      'Un outil branché pas encore lu se propose d’abord, s’il sert l’objectif', 'L’aperçu se lit et se dit AVANT, chiffres compris',
      // Ce que les aperçus rendent et qui compte (relecture du lot 5) : les dernières places, les plus anciens effacés.
      '« fills_free_places » d’un rattrapage', '« oldest_deleted » d’un import de clients', 'passés en `delete_oldest` une fois qu’elle l’accepte',
      // Klaviyo n'a pas d'aperçu, et sa liste remplace celle des segments suivis.
      'Klaviyo n’a pas d’aperçu : dites les segments suivis et leurs profils', 'ceux déjà suivis compris',
      // Un rattrapage long ne se relit pas en boucle.
      'un rattrapage se lit une fois', 'puis se dit en cours, sans le relire en boucle',
    ]) expect(audience, mot).toContain(mot);
    // Les aperçus rendent bien ces deux comptes : un nom changé là-bas laisserait la recette citer un champ absent.
    const outils = ['outils-shopify.ts', 'outils-woocommerce.ts'].map((f) => readFileSync(resolve(__dirname, '..', 'src', 'mcp', f), 'utf8')).join('\n');
    for (const champ of ['fills_free_places', 'oldest_deleted']) expect(outils, champ).toContain(`${champ}: `);
    // La synchronisation se suit jusqu'au bout avant le compte de l'audience (`find_contacts`), qui vient après.
    expect(audience.indexOf('avant de compter')).toBeLessThan(audience.indexOf('`find_contacts`'));
  });

  it('🔴 l’import déclare le consentement sous l’attestation (décision de Julien du 2026-11-24), dit avant son oui ; l’attestation, sur sa parole', () => {
    for (const mot of [
      'Chaque import déclare le consentement des fiches qu’il crée sous l’attestation de la boutique ou de l’outil',
      'pour une liste HubSpot, le consentement géré dans HubSpot', 'sans question client par client : dites-le avant son oui',
      // Julien, 2026-12-21 : « si dans le CSM le mec dit qu'on peut importer, il donne par défaut son consentement ».
      'son oui à l’import vaut aussi l’attestation du marchand (`customers_consent_attested`, cochée avec lui), sans '
        + 'seconde question',
      'dans la console, chaque import attend aussi son accord dans le panneau',
    ]) expect(audience, mot).toContain(mot);
    // L'attestation suffit : aucune question de consentement à poser client par client, ni de valeur à ne poser que sur parole.
    expect(audience).not.toContain('`declared` seulement');
    for (const n of campagne.niveaux) {
      expect(n.gestesDeLaPersonne.some((g) => g.startsWith('Si un outil branché n’a jamais été lu') && g.includes('qu’elle seule donne')), n.titre).toBe(true);
    }
  });

  it('🔴 à chaque niveau, les outils branchés lus avant le compte, chaque aperçu avant son import ; HubSpot hors des outils, l’offre intacte', () => {
    for (const n of campagne.niveaux) {
      dansLOrdre(n, 'get_shopify_state', 'resume_shopify_store', 'sync_shopify_customer_tags', 'sync_klaviyo_segments', 'find_contacts');
      for (const [apercu, ecriture] of APERCUS.slice(0, 3)) dansLOrdre(n, 'get_klaviyo_state', apercu, ecriture, 'find_contacts');
      // La fonction `crm` de HubSpot ferait passer chaque niveau à l'Entreprise : nommé par le parcours, jamais dans ses outils.
      expect(n.outils, n.titre).not.toContain('import_hubspot_list');
      expect(offreDeLaCarte({ outils: n.outils }), n.titre).toBe(offreDeLaCarte({ outils: n.outils.filter((o) => !/^(sync|preview|import|resume)_/.test(o)) }));
    }
  });

  it('🔴 la recette que le CSM de la console lit tient entière dans un résultat : lire_besoin ne la coupe pas', () => {
    for (const b of [campagne, parcours]) expect(besoinPourLaConsole(b.id)!.length, b.id).toBeLessThan(RESULTAT_MAX);
  });
});

describe('ce que la relecture du lot 4 a ajouté à la campagne', () => {
  it('🔴 qui répond aux réponses ne se demande que si l’espace a un agent IA actif : la question ne pousse pas l’agent', () => {
    const avecAgent = campagne.questions.filter((q) => q.includes('agent'));
    expect(avecAgent.length).toBeGreaterThan(0);
    for (const q of avecAgent) expect(q).toMatch(/^Seulement si l’espace a un agent IA actif \(`list_agents`\)/);
  });

  it('🔴 l’agent apprend ce que la campagne annonce, avec le oui de la personne, avant la campagne', () => {
    dansLOrdre(avecLAgent, 'get_agent', 'update_agent', 'add_knowledge', 'prepare_campaign');
    expect(avecLAgent.construction?.[0]).toContain('avec le oui de la personne');
    expect(avecLAgent.gestesDeLaPersonne.some((g) => g.startsWith('Valider ce que l’agent apprendra'))).toBe(true);
  });

  it('un cas type ne garde une audience sous un nom que si la personne veut la relancer', () => {
    for (const c of campagne.casTypes) {
      if (c.attendu.includes('gardée sous un nom')) expect(c.attendu).toContain('gardée sous un nom si elle veut');
    }
  });
});

describe('la sous-recette : le parcours de conversation', () => {
  const traduire = (boutons.construction ?? []).join('\n');

  it('🔴 écouter branche par branche, redire le parcours en liste, puis le faire valider avant de construire', () => {
    expect(traduire).toContain('Écoutez branche par branche');
    expect(traduire).toContain('redites le parcours entier en liste');
    expect(traduire).toContain('faites-le valider avant de construire');
  });

  it('🔴 chaque souhait se traduit en une étape de la recette, chacune nommée, et chacune une forme que la recette lit', () => {
    for (const forme of ['action', 'message', 'question', 'condition', 'extraire', 'humain', 'agent']) {
      expect(FORMES_ETAPE, forme).toContain(forme);
      expect(traduire, forme).toContain(`\`${forme}\``);
    }
    expect(FORMES_ETAPE).toContain('appel_api');
    expect(traduire).toContain('(appel_api)');
    expect(traduire).toContain('`reponses` rapides');
  });

  it('🔴 les bornes dites sont celles du code : réponses rapides, leur texte, les lignes d’un menu', () => {
    expect(traduire).toContain(`(${MAX_REPONSES_RAPIDES} au plus, ${MAX_TEXTE_REPONSE_RAPIDE} caractères chacune)`);
    expect(traduire).toContain(`(${LIGNES_MENU_MAX} lignes au plus)`);
    for (const n of parcours.niveaux) {
      expect(n.limites.join('\n'), n.titre).toContain(`Au plus ${MAX_REPONSES_RAPIDES} choix en un clic`);
    }
  });

  it('🔴 l’appel d’API est déclaré et essayé AVANT d’entrer dans le scénario', () => {
    dansLOrdre(avecUnAppel, 'create_connector_system', 'create_connector_call', 'test_connector_call', 'create_scenario');
    expect(avecUnAppel.test.outils[0]).toBe('test_connector_call');
    expect((avecUnAppel.construction ?? []).join('\n')).toContain('avant d’entrer dans la recette');
  });

  it('🔴 la recette type du cas de Julien : un bouton, une étiquette, une réponse à deux choix, dont l’un va chercher l’information', () => {
    const entree = avecUnAppel.recette!.entree;
    expect('template' in entree && entree.boutons !== undefined).toBe(true);
    const etapes = toutes(entree);
    // Le bouton pose une étiquette, puis répond par deux choix en un clic.
    const message = etapes.find((e): e is Extract<Etape, { message: unknown }> => 'message' in e && (e.reponses?.length ?? 0) > 0)!;
    expect(message.reponses).toHaveLength(2);
    expect(etapes.some((e) => 'action' in e && e.action.some((o) => 'etiquette' in o))).toBe(true);
    // L'un des deux choix appelle le système ; sa réponse, rangée en JSON, est extraite vers ce que la condition lit.
    const appel = toutes(message.reponses![0]!.suite).find((e): e is Extract<Etape, { appel_api: unknown }> => 'appel_api' in e)!;
    const extraire = etapes.find((e): e is Extract<Etape, { extraire: unknown }> => 'extraire' in e)!;
    const condition = etapes.find((e): e is Extract<Etape, { condition: unknown }> => 'condition' in e)!;
    expect(extraire.extraire.source).toBe(appel.appel_api.champ);
    const lu = condition.condition[0]!.clauses[0]!;
    expect('champ' in lu && lu.champ).toBe(extraire.extraire.lignes[0]!.champ);
    // Sans réponse du système, l'équipe prend la suite.
    expect(condition.sinon).toEqual({ humain: {} });
  });

  it('🔴 il s’accroche au modèle d’une campagne : publié, puis lancé par la campagne de scénario', () => {
    for (const n of parcours.niveaux) {
      const texte = (n.construction ?? []).join('\n');
      expect(texte, n.titre).toContain('le besoin `campagne`, `prepare_campaign` avec `scenario`');
      expect(texte, n.titre).toContain('`cancel_scheduled_publication`');
      expect(n.auOui, n.titre).toEqual(['publier']);
    }
  });
});
