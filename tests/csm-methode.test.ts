import { describe, it, expect } from 'vitest';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import { CATALOGUE_MCP } from '../web/lib/partage/catalogue-mcp';
import { TYPES_ACTION, TYPES_ENVOI } from '../web/lib/partage/mise-en-ligne';
import { AVERTISSEMENTS, OUTILS_DE_L_ETAPE, bienDemarrerDe, etatMiseEnService } from '../src/mcp/mise-en-service';
import { STATUT_PAR_CODE } from '../src/api/erreurs';
import { OUTILS_SURS } from '../src/agent/reglages';
import { CLES_RESERVEES } from '../src/agent/enchainement';
import { ESSAI_PRO_JOURS, ESSAI_SOLO_JOURS, PRIX_BUSINESS_HT_CENTIMES, PRIX_PRO_HT_CENTIMES, PRIX_SOLO_HT_CENTIMES } from '../src/offres/offres';
import { CATALOGUE, LONGUEUR_NOM_MAX } from '../src/csm/catalogue';
import { MODE_DE_L_ETAPE, PLACE_DE_L_AVERTISSEMENT } from '../src/csm/modes';
import { NOMS_DES_MODES, SENS_DES_PLACES, methode, tableDesModes } from '../src/csm/methode';
import { libelleDe, type ActionGardee } from '../src/mise-en-ligne/mise-en-ligne';
import { FAMILLES_OUTIL, OUTILS_DU_CLIENT, PASSERELLES } from '../src/csm/outils-du-client';
import { BORNES_FICHE, SCHEMA_FICHE_BESOIN, ficheBesoinSchema, type FicheBesoin } from '../src/csm/fiche-besoin';
import type { Besoin, BesoinEcrit, Niveau } from '../src/csm/types';
import { besoinsDe, fichiersDuCsm, offreEtPrix, refusDeLaCible, skillDuCsm } from '../scripts/csm/consigne';
import { nomsConnusDuCsm } from './csm-noms';
import { MESSAGE_MAX } from '../src/http/support';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { offreDeLaCarte } from '../scripts/vitrine/offres-outils';
import { besoinPourLaConsole } from '../src/csm/consigne';
import { FAQ } from '../src/aide/faq';

/**
 * LA MÉTHODE, LA FICHE DE BESOIN ET LA CONSIGNE DU CSM (lot 2 du CSM virtuel, livraison 2). Ce que la compétence générée
 * dit, vérifié contre le code : chaque nom en code existe (la logique de `tests/plugin.test.ts`, étendue aux noms que le
 * catalogue et la fiche déclarent), aucun prix de Meta, la table des modes égale à `modes.ts`, chaque borne de la fiche
 * annoncée dans son JSON Schema, l'offre et le prix de chaque niveau tirés du code, la consigne déterministe. Aucun
 * besoin n'étant écrit, l'assemblage d'un besoin se prouve sur un catalogue de démonstration défini ici.
 */

/*
 * LE CATALOGUE DE DÉMONSTRATION, sans valeur de conseil : un besoin relu, un premier jet, un besoin à écrire. Le relu a
 * deux niveaux d'offres différentes, une recette type, une compétence qui le mène et des noms qu'il pose.
 */
const SIMPLE: Niveau = {
  titre: 'Simple',
  solution: 'Un modèle avec un bouton « Prendre rendez-vous » qui ouvre l’agenda.',
  prerequis: [{ quoi: 'Un numéro connecté', verifiePar: 'get_setup_state' }],
  outils: ['list_templates', 'create_template'],
  gestesDeLaPersonne: [],
  auOui: [],
  test: { comment: 'Le modèle approuvé par Meta.', outils: ['get_template_status'] },
  limites: ['Le rendez-vous pris ne revient pas dans Messaging Me.'],
  fiche: 'faire-approuver-un-modele',
  etiquettes: [],
  champs: [],
};
const SUIVI: Niveau = {
  titre: 'Suivi',
  solution: 'L’agenda prévient Messaging Me de chaque réservation, qui la rappelle la veille.',
  prerequis: [{ quoi: 'Un modèle de rappel approuvé par Meta', verifiePar: 'list_templates' }],
  outils: ['list_tags', 'list_fields', 'create_incoming_webhook', 'create_scenario', 'simulate_scenario', 'propose_go_live'],
  gestesDeLaPersonne: ['Coller l’adresse du webhook dans son agenda.'],
  auOui: ['publier', 'configuration_automation'],
  test: { comment: 'Les deux cas types simulés, puis une fausse réservation.', outils: ['simulate_scenario', 'get_incoming_webhook'] },
  limites: ['Un agenda qui n’envoie pas de webhook ne prévient de rien.'],
  fiche: 'recevoir-des-donnees-par-webhook',
  competence: 'shopify',
  recette: { nom: 'Rappel (démonstration)', entree: { action: [{ etiquette: 'rdv_reserve' }, { champ: 'statut_rdv', valeur: 'reserve' }] } },
  etiquettes: [{ nom: 'rdv_reserve', luPar: 'l’automation « un tag est posé » du rappel' }],
  champs: [{ nom: 'statut_rdv', luPar: 'la condition du scénario de rappel' }],
};
const RELU: BesoinEcrit = {
  id: 'demo_relu',
  titre: 'Un besoin relu de démonstration',
  etat: 'relu',
  declencheurs: ['Je voudrais que mes clients prennent rendez-vous.'],
  questions: ['Quel agenda utilisez-vous ?'],
  casTypes: [
    { client: 'Une kinésithérapeute sur Calendly.', contact: 'Un patient clique sur le bouton.', attendu: 'Le niveau 1.' },
    { client: 'Un garage sans agenda en ligne.', contact: 'Un client écrit une question.', attendu: 'Le niveau 2.' },
  ],
  niveaux: [SIMPLE, SUIVI],
};
const JET: BesoinEcrit = { ...RELU, id: 'demo_jet', titre: 'Un premier jet de démonstration', etat: 'premier_jet' };
const A_ECRIRE: Besoin = { id: 'demo_a_ecrire', titre: 'Un besoin à écrire de démonstration', etat: 'a_ecrire' };
const DEMO: readonly Besoin[] = [RELU, JET, A_ECRIRE];

/** Ce que la consigne peut nommer en code : la liste partagée (`tests/csm-noms.ts`). */
const connus = nomsConnusDuCsm;

/** Les noms en code inconnus d'un texte : la logique de `tests/plugin.test.ts`, chemins à points compris (`a_b.c_d`). */
function inconnus(texte: string, catalogue: readonly Besoin[]): string[] {
  const c = connus(catalogue);
  const noms = [...texte.matchAll(/`([a-z]+(?:[_.][a-z]+)+)`/g)].flatMap((m) => m[1]!.split('.')).filter((n) => n.includes('_'));
  return [...new Set(noms.filter((n) => !c.has(n)))];
}

/** La compétence entière, ses fichiers à la suite : tout ce que Claude Code peut lire du CSM. */
const competence = (options?: Parameters<typeof fichiersDuCsm>[0]): string => fichiersDuCsm(options).map((f) => f.contenu).join('\n');

/** Les textes que les gardes lisent : la compétence du vrai catalogue (avec et sans premiers jets), et celle de démonstration. */
const TEXTES: ReadonlyArray<[string, string, readonly Besoin[]]> = [
  ['la compétence', competence(), CATALOGUE],
  ['la compétence d’essai', competence({ premiersJets: true }), CATALOGUE],
  ['la compétence de démonstration', competence({ premiersJets: true, catalogue: DEMO }), DEMO],
];

describe('ce que la consigne nomme', () => {
  it('🔴 chaque nom en code est un nom que le code porte, ou que le catalogue et la fiche déclarent', () => {
    for (const [nom, texte, catalogue] of TEXTES) expect(inconnus(texte, catalogue), nom).toEqual([]);
  });

  it('🔴 un nom inconnu, ou un chemin à points dont un segment l’est, est vu', () => {
    expect(inconnus('Appelez `get_setup_stat`, puis lisez `bien_demarrer.scenario_ou_campagn`.', CATALOGUE))
      .toEqual(['get_setup_stat', 'scenario_ou_campagn']);
    // Ce que le catalogue déclare n'est connu que de lui : un nom posé par un autre catalogue reste inconnu.
    expect(inconnus('Posez `rdv_reserve`.', CATALOGUE)).toEqual(['rdv_reserve']);
    expect(inconnus('Posez `rdv_reserve`.', DEMO)).toEqual([]);
  });

  it('🔴 aucun prix de Meta (des centimes par message) : la règle de `tests/plugin.test.ts`', () => {
    for (const [nom, texte] of TEXTES) expect(texte, nom).not.toMatch(/\b0[,.]\d|\bcts?\b|centimes?|\bcents?\b|\$\s*\d|\d\s*\$/);
  });

  it('🔴 chaque partie de la méthode dit sa décision par ses outils, et la convention par ses constantes', () => {
    const m = methode();
    /** Une partie de la méthode, de son titre au suivant. */
    const partie = (titre: string): string => {
      const i = m.indexOf(`## ${titre}\n`);
      expect(i, titre).toBeGreaterThanOrEqual(0);
      const j = m.indexOf('\n## ', i + 1);
      return m.slice(i, j < 0 ? undefined : j);
    };
    const attendus: Record<string, readonly string[]> = {
      // La reprise après une coupure (décision de Julien du 2026-12-07, pilote Calendly du CSM) : relire avant de rejouer.
      'Lire l’espace, et le bilan de santé d’abord': [
        '`get_setup_state`', '`list_members`', '**Après une coupure**', '`list_automations`', '`get_go_live`', '`update_automation`',
        // Essai 353 : le dessin d'un tiers perdu à la coupure, un état affirmé de mémoire.
        'demandez à la personne comment il est réglé', '**Un état se lit au moment de l’affirmer**',
        // Le banc du lot 3, sans mémoire : une reprise neuve ne connaissait pas l'identifiant du bouton d'hier ; elle le
        // lit désormais dans `get_setup_state` (plan `2026-12-07-boutons-en-attente.md`).
        // La liste porte les boutons de tout l'espace (relecture du lot) : celui de la séance se reconnaît par `get_go_live`.
        '`boutons_en_attente`', 'redonnez celui qui porte ce que', 'vérifié par `get_go_live`', 'remplace celui qui attendait',
        // Relecture de la livraison 9 : sans les outils (serveur pas encore autorisé), la mise en service d'abord.
        'Sans les outils de Messaging Me', 'qui le fait autoriser',
        // Prêt sans scénario publié ni campagne lancée : les premiers scénarios, pas encore un projet.
        '`etape_suivante`', '`bien_demarrer.scenario_ou_campagne`', '`premiers_scenarios`',
      ],
      'Mener l’entretien': [
        '`simulate_scenario`', '`get_scenario_test_link`', '`propose_go_live`', '« Activer sur WhatsApp »', '`get_go_live`',
        '`list_delivery_errors`', '`get_contact_journey`',
        // Essai 353 : mis en ligne sans le clic (un agent, un répondeur), allumé à la main, permissions à élargir.
        '`update_automation`', '`set_default_responder`', 'Ce qui met en ligne passe par le clic de la personne',
        // Décision de Julien du 2026-12-08 : un niveau sans bouton agit dès le oui de la conversation, et le plan le dit.
        'Un niveau sans bouton agit dès le oui', 'le plan le dit, avant ce oui',
        'ne demandez jamais à la personne de', 'changer ses permissions', 'aucun outil qui écrit avant ce oui',
        'ce que cessera de faire un objet existant', 'devinez rien de ce qu’elle sait', '`get_messages`',
        // B6, jaune 10 : le libellé de chaque page du oui, celui que la personne verra (B1 pour un robot répondeur).
        '« Allumer l’automation »', '« Faire répondre l’agent IA »', '« Faire répondre l’agent de Meta »',
        // Point 1 de B1 : allumer l'agent de Meta quand l'équipe répond se prépare aussi ; le dernier bouton remplace l'ancien.
        '`set_meta_agent_active`', 'un nouveau bouton qui règle le répondeur remplace',
        // Le banc du lot 3 (essai C1 rejoué) : des heures dites en UTC à la main.
        'jamais en UTC',
        // Relecture du lot 3 : « seulement un prérequis manquant » contredisait les besoins à quatre niveaux. Le niveau
        // écarté se dit toujours, quand c'est lui qui aurait répondu (lot 2 bis de la parité).
        'ne s’applique pas à elle',
      ],
      'Construire un agent IA': [
        'en trois tours', '`test_agent`', '« je le mets en ligne sur votre numéro ? »', '`preview_site`', '`activate_agent`',
        // Relecture de la livraison 1 (B6, jaune 9) : l'aperçu suit une redirection sans le dire.
        'suit les', 'ouvrez alors',
        // Le banc du lot 3 : le bouton du répondeur préparé dans la foulée des essais, sans la question ; un agent repris
        // sans le tour des choix ; un passage à l'équipe dit fait alors que le bac à sable le simule.
        'même après un oui au plan', 'ses choix se relisent avec', 'est simulé, rien ne s’écrit',
      ],
      // B6, jaune 6 : le secret d'un webhook se génère dans la console, jamais par la conversation.
      'Les messages': [
        'message rapide', '`get_template_status`', 'il suffit d’écrire', '« Générer un secret »', 'ne le posez donc pas vous-même',
        // Décision 4 de Julien (B2) : le texte d'un modèle se lit depuis Claude.
        'ne demandez jamais à la personne de le recopier',
      ],
      'Faire ou faire faire': [
        '`get_plan`', 'pas même dans', 'une option que vous proposez', 'dites-le une fois',
        'branché dans Claude', 'son accord explicite', 'garde la main',
      ],
      'L’offre d’un niveau': ['`subscribe_pro`', '`get_plan`', '`list_templates`', '`create_template`', 'que Meta a gardée', '`regles-whatsapp`'],
      'Nommer les étiquettes et les champs': [
        '`list_tags`', '`list_fields`', `${LONGUEUR_NOM_MAX} caractères au plus`, ...CLES_RESERVEES.map((c) => `\`${c}\``),
      ],
      'Les leçons du pilote': ['`get_scenario_templates`', '`propose_go_live`', '`control_conversation`', '`hand_back`'],
      'Hors du catalogue': ['`contact_support`', 'la compétence `faq`'],
    };
    for (const [titre, mots] of Object.entries(attendus)) for (const mot of mots) expect(partie(titre), `${titre} : ${mot}`).toContain(mot);
  });

  it('🔴 l’essai 353 : vouvoyer sans condition, tout en français, la personne décide de ce qui part ; les prix de Meta lus, plus tus', () => {
    const m = methode();
    const debut = m.slice(0, m.indexOf('\n## '));
    expect(debut).toContain('même si elle vous tutoie');
    expect(debut).toContain('écrivez tout en français');
    expect(debut).toContain('elle décide de');
    // Décision de Julien du 2026-12-07 : la méthode s'aligne sur `regles-whatsapp`, qui exige le prix avant le modèle.
    expect(m).not.toContain('ni ce que Meta facture');
  });
});

describe('la table des modes et du bilan', () => {
  /** Les lignes `| \`clé\` | valeur |` qui suivent un en-tête, jusqu'à la première ligne qui n'en est pas une. */
  function lignes(texte: string, entete: string): Array<[string, string]> {
    const suite = texte.split('\n');
    const i = suite.indexOf(entete);
    expect(i, entete).toBeGreaterThanOrEqual(0);
    const out: Array<[string, string]> = [];
    for (const l of suite.slice(i + 2)) {
      const m = /^\| `([a-z_]+)` \| (.+) \|$/.exec(l);
      if (!m) break;
      out.push([m[1]!, m[2]!]);
    }
    return out;
  }

  it('🔴 la consigne porte la table générée, et chaque étape et chaque avertissement y ont la place que modes.ts leur donne', () => {
    const texte = competence();
    expect(texte).toContain(tableDesModes());
    expect(lignes(texte, '| Étape | Mode |'))
      .toEqual(Object.entries(MODE_DE_L_ETAPE).map(([etape, mode]) => [etape, NOMS_DES_MODES[mode]]));
    expect(lignes(texte, '| Avertissement de `get_setup_state` | Au bilan |'))
      .toEqual(Object.entries(PLACE_DE_L_AVERTISSEMENT).map(([code, place]) => [code, SENS_DES_PLACES[place]]));
  });
});

describe('la fiche de besoin', () => {
  type Borne = [chemin: string, annonce: string];

  /** Ce que Zod APPLIQUE, chemin par chemin ; une règle (`refine`) n'a rien qui l'annonce. */
  function appliquees(s: unknown, chemin: string, out: Borne[]): Borne[] {
    const d = (s as { _zod?: { def?: any } })?._zod?.def;
    if (!d) return out;
    if (d.type === 'nullable' || d.type === 'optional' || d.type === 'default') return appliquees(d.innerType, chemin, out);
    if (d.type === 'object') {
      if (d.catchall?._zod?.def?.type === 'never') out.push([chemin, 'additionalProperties']);
      for (const [k, v] of Object.entries(d.shape as Record<string, unknown>)) appliquees(v, chemin ? `${chemin}.${k}` : k, out);
    }
    if (d.type === 'enum') out.push([chemin, 'enum']);
    for (const c of d.checks ?? []) {
      const cd = c?._zod?.def ?? c;
      const liste = d.type === 'array';
      if (cd.check === 'max_length') out.push([chemin, liste ? 'maxItems' : 'maxLength']);
      else if (cd.check === 'min_length') out.push([chemin, liste ? 'minItems' : 'minLength']);
      else if (cd.check === 'string_format' && cd.format === 'regex') out.push([chemin, 'pattern']);
      else if (cd.check === 'number_format') out.push([chemin, 'integer']);
      else if (cd.check === 'greater_than') out.push([chemin, cd.inclusive ? 'minimum' : 'exclusiveMinimum']);
      else if (cd.check === 'less_than') out.push([chemin, cd.inclusive ? 'maximum' : 'exclusiveMaximum']);
      else out.push([chemin, `règle ${String(cd.check)}`]);
    }
    if (d.type === 'array') appliquees(d.element, `${chemin}[]`, out);
    return out;
  }

  /** Ce que le JSON Schema ANNONCE, chemin par chemin (une valeur nulle permise se lit dans son `anyOf`). */
  function annoncees(n: unknown, chemin: string, out: Map<string, Set<string>>): Map<string, Set<string>> {
    if (n === null || typeof n !== 'object') return out;
    const s = n as Record<string, unknown>;
    const ici = out.get(chemin) ?? new Set<string>();
    for (const k of ['maxLength', 'minLength', 'pattern', 'maxItems', 'minItems', 'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'enum']) {
      if (k in s) ici.add(k);
    }
    if (s.type === 'integer') ici.add('integer');
    if (s.additionalProperties === false) ici.add('additionalProperties');
    out.set(chemin, ici);
    for (const b of (s.anyOf as unknown[] | undefined) ?? []) annoncees(b, chemin, out);
    for (const [k, v] of Object.entries((s.properties as Record<string, unknown> | undefined) ?? {})) annoncees(v, chemin ? `${chemin}.${k}` : k, out);
    if (s.items) annoncees(s.items, `${chemin}[]`, out);
    return out;
  }

  it('🔴 chaque borne que Zod applique est annoncée dans le JSON Schema que la compétence montre', () => {
    const appliquee = appliquees(ficheBesoinSchema, '', []);
    // Sous ce seuil, c'est l'extracteur qui ne lit plus les internes de Zod : le dire plutôt que passer à vide.
    expect(appliquee.length, 'l’extracteur ne lit plus les bornes de Zod').toBeGreaterThanOrEqual(40);
    const promis = annoncees(SCHEMA_FICHE_BESOIN, '', new Map());
    const muettes = appliquee.filter(([chemin, annonce]) => !promis.get(chemin)?.has(annonce));
    expect(muettes, `bornes jamais annoncées : ${muettes.map(([c, a]) => `${c}/${a}`).join(', ')}`).toEqual([]);
  });

  /** Une fiche remplie, qui passe. */
  const FICHE: FicheBesoin = {
    demande: 'Je voudrais que mes clients prennent rendez-vous sur WhatsApp.',
    besoin: 'agenda',
    mode: 'projet',
    contexte: { espace: 'Cabinet Martin', offre: 'pro', etape: 'pret', alertes: ['carte_meta_a_regler'] },
    outils_du_client: [{ famille: 'agenda', outil: 'Calendly', offre: 'Free' }],
    prerequis_verifies: [{ quoi: 'Un numéro connecté', verifie_par: 'get_setup_state', rempli: true }],
    niveaux_proposes: [{ titre: 'Simple', offre: 'free', limites: 'Le rendez-vous pris ne revient pas.' }],
    niveau_choisi: 1,
    plan: ['Un modèle avec un bouton vers l’agenda.'],
    actions: [{ quoi: 'Créer le modèle', etat: 'construit' }],
    ecrans: [{ quoi: 'Le modèle', ou: 'Contenu > Modèles' }],
    questions_ouvertes: [],
  };

  it('une fiche remplie passe ; 🔴 une clé inconnue est refusée à chaque niveau, une valeur hors énumération aussi', () => {
    expect(ficheBesoinSchema.safeParse(FICHE).success).toBe(true);
    const refusee = (f: unknown) => ficheBesoinSchema.safeParse(f).success;
    expect(refusee({ ...FICHE, note: 'x' })).toBe(false);
    expect(refusee({ ...FICHE, contexte: { ...FICHE.contexte, note: 'x' } })).toBe(false);
    expect(refusee({ ...FICHE, actions: [{ ...FICHE.actions[0], note: 'x' }] })).toBe(false);
    expect(refusee({ ...FICHE, actions: [{ quoi: 'Créer le modèle', etat: 'fini' }] })).toBe(false);
    expect(refusee({ ...FICHE, mode: 'autre' })).toBe(false);
    expect(refusee({ ...FICHE, besoin: 'inconnu' })).toBe(false);
    expect(refusee({ ...FICHE, outils_du_client: [{ ...FICHE.outils_du_client[0], famille: 'tableur' }] })).toBe(false);
    expect(refusee({ ...FICHE, niveau_choisi: BORNES_FICHE.niveaux + 1 })).toBe(false);
  });

  it('🔴 ses énumérations se lisent dans le code : les modes, les étapes et les besoins du catalogue', () => {
    const props = (SCHEMA_FICHE_BESOIN as { properties: Record<string, any> }).properties;
    expect(props.mode.enum).toEqual([...new Set(Object.values(MODE_DE_L_ETAPE))]);
    expect(props.contexte.properties.etape.enum).toEqual(Object.keys(MODE_DE_L_ETAPE));
    expect(props.besoin.anyOf[0].enum).toEqual(CATALOGUE.map((b) => b.id));
  });
});

describe('l’assemblage de la consigne', () => {
  it('🔴 les besoins relus seulement ; les premiers jets aussi pour une compétence d’essai ; un besoin à écrire jamais', () => {
    const seule = competence({ catalogue: DEMO });
    const essai = competence({ catalogue: DEMO, premiersJets: true });
    expect(seule).toContain(RELU.titre);
    expect(seule).not.toContain(JET.titre);
    expect(essai).toContain(`${JET.titre} (\`${JET.id}\`), premier jet`);
    for (const t of [seule, essai]) expect(t).not.toContain(A_ECRIRE.titre);
    expect(competence({ catalogue: [A_ECRIRE] })).toContain('Aucun besoin n’y est encore écrit');
  });

  it('🔴 chaque niveau porte son offre et son prix, tirés du code', () => {
    const texte = competence({ catalogue: DEMO });
    // Les prix recalculés ici depuis leurs constantes, jamais lus dans la consigne.
    const pro = `Pro (${PRIX_PRO_HT_CENTIMES.mois / 100} € HT par mois, essai de ${ESSAI_PRO_JOURS} jours sans carte)`;
    // Le Solo ouvre les fonctions du Pro depuis sa mise en vente : la plus petite offre d'un niveau de la console.
    const solo = `Solo (${PRIX_SOLO_HT_CENTIMES.mois / 100} € HT par mois, essai de ${ESSAI_SOLO_JOURS} jours sans carte)`;
    expect(offreDeLaCarte({ outils: SIMPLE.outils })).toBe('base');
    expect(offreDeLaCarte({ outils: SUIVI.outils })).toBe('solo');
    expect(texte).toContain(`#### Niveau 1 : ${SIMPLE.titre}. Offre Free (gratuite)`);
    expect(texte).toContain(`#### Niveau 2 : ${SUIVI.titre}. Offre ${solo}`);
    expect(offreEtPrix('pro')).toBe(pro);
    expect(texte).toContain(`Business (${PRIX_BUSINESS_HT_CENTIMES.mois / 100} € HT par mois)`);
  });

  it('un niveau dit sa fiche d’aide par son titre, publique ou non, la compétence qui le mène, ce qu’il pose et sa recette', () => {
    const texte = competence({ catalogue: DEMO });
    expect(texte).toContain('la fiche d’aide « Recevoir des données par webhook » (https://app.messagingme.fr/aide/recevoir-des-donnees-par-webhook/)');
    expect(texte).toContain('la compétence `shopify` le mène déjà');
    expect(texte).toContain('l’étiquette `rdv_reserve`, lue par l’automation « un tag est posé » du rappel.');
    expect(texte).toContain('le champ `statut_rdv`, lu par la condition du scénario de rappel.');
    expect(texte).toContain(JSON.stringify(SUIVI.recette, null, 2));
  });

  it('🔴 la mise en forme : aucun point doublé hors des blocs de code, et chaque liste d’un niveau en puces', () => {
    for (const [nom, texte] of TEXTES) {
      const horsCode = texte.replace(/```[\s\S]*?```/g, '');
      expect([...horsCode.matchAll(/[^.]\.\.(?!\.)/g)].map((m) => m[0]), nom).toEqual([]);
      // Un élément peut écrire un « ; » : aucune liste d'un niveau ne se joint plus par « ; ».
      expect(horsCode, nom).not.toMatch(/^- (Ses limites|Ce que la personne fait|Ce qu’il pose) : .+ ; /m);
    }
    const texte = competence({ catalogue: DEMO });
    expect(texte).toContain('- Ses limites :\n  - Le rendez-vous pris ne revient pas dans Messaging Me.');
    expect(texte).toContain('- Le test : Le modèle approuvé par Meta. Ses outils : `get_template_status`.');
    expect(texte).toContain('- Les prérequis, chacun vérifié par sa lecture :\n  - Un numéro connecté (`get_setup_state`).');
  });

  it('🔴 la table des outils du client : chaque outil et chaque passerelle, sa date et ses pages, et le besoin qui y renvoie', () => {
    const essai = fichiersDuCsm({ premiersJets: true });
    const texte = essai.map((f) => f.contenu).join('\n');
    expect(essai.find((f) => f.chemin === 'outils-du-client.md')!.contenu).toContain('## Les outils du client');
    for (const o of OUTILS_DU_CLIENT) {
      expect(texte, o.id).toContain(`#### ${o.nom} : `);
      for (const s of o.sources) expect(texte, o.id).toContain(s.url);
    }
    for (const p of PASSERELLES) expect(texte, p.id).toContain(`#### ${p.nom}\n`);
    expect(texte).toContain('Vérifié le 2026-12-04 : ');
    // Chaque besoin qui dépend d'un outil du client renvoie à la table, avant ses niveaux, en nommant sa famille.
    const avantLesNiveaux = (id: string): string =>
      essai.find((f) => f.chemin === `besoins/${id}.md`)!.contenu.split('#### Niveau 1')[0]!;
    expect(avantLesNiveaux('agenda')).toContain('quand le besoin passe par son agenda, demandez quel outil la personne utilise');
    expect(avantLesNiveaux('qualification_leads')).toContain('quand le besoin passe par son formulaire, demandez quel outil');
    expect(avantLesNiveaux('relance_devis_panier'))
      .toContain('quand le besoin passe par son logiciel de devis ou sa boutique en ligne, demandez quel outil');
    // Chaque famille a sa section, et la ligne de ses outils dit ce qui arrive à ranger.
    for (const s of ['agendas', 'formulaires', 'logiciels de devis', 'boutiques en ligne']) {
      expect(texte, s).toContain(`### Les ${s}\n`);
    }
    expect(texte).toContain('- L’heure : En heure universelle');
    expect(texte).toContain('- Les réponses : Une liste « fields »');
    // Un besoin sans outil du client n'y renvoie pas.
    expect(competence({ catalogue: DEMO })).not.toContain('Son outil : ');
  });

  it('🔴 la consigne est déterministe : deux appels, le même texte', () => {
    expect(competence()).toBe(competence());
    expect(competence({ catalogue: DEMO, premiersJets: true })).toBe(competence({ catalogue: DEMO, premiersJets: true }));
    expect(skillDuCsm({ premiersJets: true })).toBe(skillDuCsm({ premiersJets: true }));
  });

  it('🔴 la compétence a le format de celles du plugin : son nom, une description en YAML sûr', () => {
    const [, entete = ''] = /^---\n([\s\S]*?)\n---\n/.exec(skillDuCsm()) ?? [];
    const champ = (c: string) => new RegExp(`^${c}: (.*)$`, 'm').exec(entete)?.[1]?.trim();
    expect(champ('name')).toBe('accompagner');
    expect((champ('description') ?? '').length).toBeGreaterThan(40);
    expect(champ('description')).not.toMatch(/: | #/);
    for (const b of CATALOGUE) expect(champ('description'), b.id).toContain(b.titre.slice(1));
  });

  it('🔴 la description et le corps portent les mêmes besoins : un premier jet n’est annoncé que dans la compétence d’essai', () => {
    const description = (s: string) => /^description: (.*)$/m.exec(s)?.[1] ?? '';
    expect(description(skillDuCsm({ catalogue: DEMO }))).toContain(RELU.titre.slice(1));
    expect(description(skillDuCsm({ catalogue: DEMO }))).not.toContain(JET.titre.slice(1));
    expect(description(skillDuCsm({ catalogue: DEMO, premiersJets: true }))).toContain(JET.titre.slice(1));
    expect(fichiersDuCsm({ catalogue: DEMO }).map((f) => f.chemin)).toEqual(['SKILL.md', 'fiche-besoin.md', ...FICHIERS_DES_OUTILS, 'besoins/demo_relu.md']);
    // Sans aucun besoin porté : ni « veut » vide, ni fichier de besoin.
    expect(description(skillDuCsm({ catalogue: [A_ECRIRE] }))).not.toMatch(/veut ,|veut $/);
  });

  it('🔴 le script d’essai n’écrit jamais dans plugin/ (seul plugin:generer y écrit la compétence publiée), et écrit ailleurs', () => {
    expect(refusDeLaCible('plugin')).not.toBeNull();
    expect(refusDeLaCible('plugin/skills/accompagner')).not.toBeNull();
    expect(refusDeLaCible('../essai/accompagner')).toBeNull();
    expect(refusDeLaCible('plugin-essai')).toBeNull();
  });
});

/** Les fichiers de la table des outils dans la compétence : ses règles, puis une famille par fichier (livraison 9). */
const FICHIERS_DES_OUTILS = ['outils-du-client.md', ...FAMILLES_OUTIL.map((f) => `outils-du-client/${f}.md`), 'outils-du-client/passerelles.md'];

describe('la compétence en fichiers (relecture du code du lot 2)', () => {
  const fichiers = fichiersDuCsm();
  const skill = fichiers.find((f) => f.chemin === 'SKILL.md')!.contenu;
  const contenu = (chemin: string) => fichiers.find((f) => f.chemin === chemin)!.contenu;

  it('🔴 un SKILL.md court, que Claude Code garde attaché après une compaction ; chaque besoin porté a son fichier, qu’il nomme', () => {
    expect(skill.split('\n').length).toBeLessThan(500);
    expect(skill.length).toBeLessThan(20_000);
    const besoins = besoinsDe();
    expect(besoins.length).toBeGreaterThan(0);
    expect(fichiers.map((f) => f.chemin).sort())
      .toEqual(['SKILL.md', 'fiche-besoin.md', ...FICHIERS_DES_OUTILS, ...besoins.map((b) => `besoins/${b.id}.md`)].sort());
    for (const b of besoins) expect(skill, b.id).toContain(`besoins/${b.id}.md`);
    expect(skill).toContain('`fiche-besoin.md`');
    expect(skill).toContain('`outils-du-client.md`');
  });

  it('🔴 rien ne se perd au découpage : la méthode, la fiche, chaque outil et chaque passerelle, chaque besoin et ses niveaux', () => {
    expect(skill).toContain(methode());
    expect(contenu('fiche-besoin.md')).toContain(JSON.stringify(SCHEMA_FICHE_BESOIN, null, 2));
    // Chaque outil est dans le fichier de SA famille, et là seulement.
    for (const f of FAMILLES_OUTIL) {
      const famille = contenu(`outils-du-client/${f}.md`);
      for (const o of OUTILS_DU_CLIENT) expect(famille.includes(`#### ${o.nom} : `), `${o.id} dans ${f}`).toBe(o.famille === f);
    }
    for (const p of PASSERELLES) expect(contenu('outils-du-client/passerelles.md'), p.id).toContain(`#### ${p.nom}\n`);
    for (const b of besoinsDe()) {
      for (const [i, n] of b.niveaux.entries()) {
        expect(contenu(`besoins/${b.id}.md`), `${b.id}, niveau ${i + 1}`).toContain(`#### Niveau ${i + 1} : ${n.titre}. Offre `);
      }
    }
  });

  it('🔴 chaque compétence nommée existe : celles du plugin, et accompagner elle-même', () => {
    const competences = new Set([...readdirSync(resolve(__dirname, '..', 'plugin', 'skills')), 'accompagner']);
    const nommees = (texte: string) => [...texte.matchAll(/compétences? `([a-z]+(?:-[a-z]+)*)`/g)].map((m) => m[1]!);
    for (const [nom, texte] of TEXTES) expect(nommees(texte).filter((c) => !competences.has(c)), nom).toEqual([]);
    expect(nommees(skill)).toEqual(expect.arrayContaining(['mise-en-service', 'regles-whatsapp', 'faq']));
    expect(nommees('suivez la compétence `mise-en-servise`').filter((c) => !competences.has(c))).toEqual(['mise-en-servise']);
  });

  it('🔴 chaque fichier d’appui se lit d’une traite : la table entière (70 Ko) dépassait la lecture de Claude Code', () => {
    for (const f of fichiers) expect(f.contenu.length, f.chemin).toBeLessThan(40_000);
    // Et l'index nomme chaque fichier d'une famille.
    for (const chemin of FICHIERS_DES_OUTILS.slice(1)) expect(contenu('outils-du-client.md'), chemin).toContain(`\`${chemin}\``);
  });

  it('🔴 la compétence en fichiers est déterministe', () => {
    expect(fichiersDuCsm()).toEqual(fichiersDuCsm());
  });
});

describe('🔴 la méthode commune aux deux CSM (parité des deux CSM, lot 2)', () => {
  const VARIANTES = [['Claude Code', methode('claude_code')], ['la console', methode('console')]] as const;
  /** Une partie d'une variante, de son titre au suivant. */
  const partie = (m: string, titre: string): string => {
    const i = m.indexOf(`## ${titre}\n`);
    expect(i, titre).toBeGreaterThanOrEqual(0);
    const j = m.indexOf('\n## ', i + 1);
    return m.slice(i, j < 0 ? undefined : j);
  };

  it('ne rien pousser : un besoin se reconnaît à ce que la personne dit, une option accessoire attend qu’elle la soulève', () => {
    for (const [nom, m] of VARIANTES) {
      const entretien = partie(m, 'Mener l’entretien');
      expect(entretien, nom).toContain('**Ne rien pousser**');
      expect(entretien, nom).toContain('un besoin se reconnaît à ce qu’elle dit');
      expect(entretien, nom).toContain('une option accessoire');
      expect(entretien, nom).toContain('ne se dit que quand elle la soulève');
    }
  });

  // Essai du 2026-12-24 : « ils répondent pas, faut les relancer, pas ceux qui ont dit non » avait rendu « devis ou paniers ? ».
  it('🔴 une demande floue s’ouvre par UNE question ouverte, elle ne se range pas de force dans un besoin', () => {
    for (const [nom, m] of VARIANTES) {
      const entretien = partie(m, 'Mener l’entretien').replace(/\s+/g, ' ');
      expect(entretien, nom).toContain('**Une demande floue ne se range pas de force**');
      expect(entretien, nom).toMatch(/ce que vous avez compris, puis posez UNE question ouverte/);
    }
    // La console porte le détail ; la compétence de Claude Code tient sous 20 000 caractères.
    const console_ = partie(methode('console'), 'Mener l’entretien').replace(/\s+/g, ' ');
    expect(console_).toContain('Des choix proposés finissent par « autre chose »');
    expect(console_).toContain('est une règle du projet : notez-la, ne la redemandez pas');
  });

  // Lot 2 bis (décision de Julien du 2026-12-18) : l'étape 3 commandait « deux ou trois niveaux, chacun en entier », et
  // la phrase de l'étape 1 ne départageait pas contre elle (banc du 17 : non tenu dans 6 séances sur 11).
  it('🔴 proposer ce qui répond : le plus petit niveau en entier, une phrase sur ce qui existe au-dessus, le reste sur demande', () => {
    for (const [nom, m] of VARIANTES) {
      const entretien = partie(m, 'Mener l’entretien');
      expect(entretien, nom).toContain('3. **Proposer ce qui répond**');
      expect(entretien, nom).toContain('le plus petit niveau qui couvre ce qu’elle a dit, en entier');
      expect(entretien, nom).toContain('tient en une phrase sans');
      expect(entretien, nom).toContain('« il existe aussi une version avec un agent IA, dites-le-moi si elle vous intéresse »');
      // L'offre de ce qui existe au-dessus se dit quand elle est moindre : le catalogue n'est pas monotone en offre.
      expect(entretien, nom).toContain('dites-le-moi si elle vous intéresse »), avec son offre si');
      expect(entretien, nom).toContain('elle est moindre (« comprise dans votre offre »)');
      // Des mots qui ne départagent pas : LA question qui départage, jamais « voici deux façons » (relecture du lot 2 bis).
      expect(entretien, nom).toContain('Si ses mots ne départagent pas deux niveaux, posez la question qui');
      expect(entretien, nom).toContain('Un autre niveau ne se détaille que si elle le demande.');
      expect(entretien, nom).not.toContain('ces deux-là');
      // Étape 1 : seulement les questions que ses mots laissent ouvertes (celles qui nomment un niveau du dessus poussaient).
      expect(entretien, nom).toContain('posez celles de ses questions que ses mots laissent');
      expect(entretien, nom).not.toContain('posez ses questions de découverte');
      expect(entretien, nom).toContain('quand c’est lui qui aurait répondu');
      expect(entretien, nom).toContain('quand plusieurs niveaux lui sont présentés');
      expect(entretien, nom).toContain('son oui porte sur le plan');
      // L'ancienne commande a disparu de toute la méthode, et l'agent IA ne la redit pas.
      for (const ancien of ['deux ou trois niveaux', 'chacun en entier', 'même celui que vous ne recommandez pas']) {
        expect(m, `${nom} : ${ancien}`).not.toContain(ancien);
      }
      expect(partie(m, 'Construire un agent IA'), nom).not.toContain('ses niveaux');
      expect(partie(m, 'Construire un agent IA'), nom).toContain('1. La solution qui répond (étape 3), en une phrase, puis ses limites.');
    }
  });

  it('🔴 une réponse s’arrête quand la demande est servie : aucune offre de fin, la suite de sa demande dite comme une étape', () => {
    for (const [nom, m] of VARIANTES) {
      // Avant toute partie : la règle vaut pour chaque réponse, une question comme un projet.
      const tete = m.slice(0, m.indexOf('\n## '));
      expect(tete, nom).toContain('**Une réponse s’arrête quand sa demande est servie**');
      expect(tete, nom).toContain('aucune offre de fin au-delà de ce qu’elle a demandé');
      // Le mandat borné reste dans l'ouverture : après une compaction, Claude Code ne garde que le début de la compétence.
      expect(tete, nom).toContain('elle garde ce qui engage son identité, son argent ou sa responsabilité');
      expect(tete, nom).toContain('La demande d’accord et l’étape suivante de sa demande n’en sont pas');
      // L'exception que l'étape 3 commande est nommée dans la règle de tête, et c'est bien l'étape 3 qui la porte.
      expect(tete, nom).toContain('hors la phrase de l’étape 3 sur ce qui existe au-dessus');
      const entretien = partie(m, 'Mener l’entretien');
      const etape3 = entretien.slice(entretien.indexOf('\n3. '), entretien.indexOf('\n4. '));
      expect(etape3, nom).toContain('Ce qui existe au-dessus, pour ce besoin, tient en une phrase');
      expect(etape3, nom).toContain('dites-le-moi si elle vous intéresse');
      // L'essai au téléphone reste proposé, comme la suite du test.
      expect(partie(m, 'Mener l’entretien'), nom).toContain('Proposez ensuite l’essai au téléphone');
    }
  });

  it('🔴 la console arrête sa réponse à une question du produit après sa lecture ; ce qu’elle demande de faire se poursuit', () => {
    const hors = partie(methode('console'), 'Hors du catalogue');
    // Ce que la personne demande de FAIRE continue : plafond_meta attend le montant, la pose après le oui, la relecture.
    expect(hors).toContain('ni recette ni autre sujet ne suivent la réponse, mais ce qu’elle demande de faire se poursuit');
    expect(hors).not.toContain('la réponse s’arrête là');
  });

  it('l’offre et ses limites d’abord : la plus petite offre qui ouvre la demande, même deux crans au-dessus, avec son prix', () => {
    for (const [nom, m] of VARIANTES) {
      const offre = partie(m, 'L’offre d’un niveau');
      expect(offre, nom).toContain('**L’offre et ses limites d’abord**');
      expect(offre, nom).toContain('la plus petite offre qui l’ouvre, même deux crans au-dessus');
      expect(offre, nom).toContain('« sur devis »');
      // Une offre au plus au-dessus ne vaut plus que pour ce qu'une recette propose d'elle-même (décision 16), écrit au positif.
      expect(offre, nom).toContain('ce qu’une recette propose d’elle-même reste à une offre au plus au-dessus, celle qui');
      expect(offre, nom).not.toContain('« une offre au plus au-dessus »');
      expect(offre, nom).toContain('`get_plan`');
    }
  });

  it('hors du catalogue, le CSM construit : les recettes sont les chemins éprouvés, le Support ce qu’aucun outil ne fait', () => {
    for (const [nom, m] of VARIANTES) {
      const hors = partie(m, 'Hors du catalogue');
      expect(hors, nom).toContain('les chemins éprouvés');
      expect(hors, nom).toContain('construisez avec les outils, avec la même rigueur');
      expect(hors, nom).toContain('Le Support ne reste que pour ce qu’aucun outil ne fait, ou quand la personne le demande');
      expect(hors, nom).not.toContain('ne s’improvise pas');
    }
    // La console fait faire ce qu'elle ne sait pas encore montrer, le geste lu dans sa fiche (décision 2).
    expect(methode('console')).toContain('vous le ferez bientôt vous-même');
    expect(methode('console')).toContain('`lire_fiche`');
  });

  it('🔴 la console répond aux questions par ses lectures, jamais de mémoire : la FAQ, les règles, les fiches', () => {
    const console_ = methode('console');
    for (const outil of ['lire_faq', 'lire_regles', 'lire_fiche']) {
      expect(console_, outil).toContain(`\`${outil}\``);
      // Claude Code n'a pas ces outils : il lit les compétences `faq` et `regles-whatsapp`.
      expect(methode('claude_code'), outil).not.toContain(`\`${outil}\``);
    }
    expect(partie(console_, 'Hors du catalogue')).toContain('jamais de mémoire');
    // Le budget des messages se répond par la FAQ, et les entrées que la console cite existent.
    for (const id of ['plafonner-ce-que-meta-facture', 'numero-britannique']) {
      expect(console_, id).toContain(`\`${id}\``);
      expect(FAQ.map((e) => e.id), id).toContain(id);
    }
    expect(console_).not.toContain('`set_message_budget`');
    // Ce que la FAQ ne dit pas de lui-même, à côté de son renvoi : l’arrêt au plafond, avant un budget serré.
    expect(partie(console_, 'Hors du catalogue')).toContain('plus aucun message facturé ne part et une campagne s’arrête, à dire avant un budget serré');
  });

  it('🔴 la limite du budget dans la recette du rappel ne se dit que si get_message_budget montre un budget posé qui s’applique', async () => {
    const rappel = besoinPourLaConsole('rappel_rendez_vous') ?? '';
    const condition = 'seulement si `get_message_budget` montre un budget posé qui s’applique (amount_eur renseigné, et '
      + 'number_billing à card';
    expect(rappel).toContain(condition);
    const fichier = fichiersDuCsm().find((f) => f.chemin === 'besoins/rappel_rendez_vous.md')!.contenu;
    expect(fichier).toContain(condition);
    // Les champs et la valeur que la recette nomme sont ceux que rend le VRAI outil, sur un budget posé et payé par carte.
    const lu = await OUTILS.find((o) => o.nom === 'get_message_budget')!.executer({
      budgetMessages: { lire: async () => ({ montantEuros: 20, mois: '2026-12', consommeEuros: 0, restantEuros: 20, depuis: '2026-12-01T00:00:00.000Z', numero: 'carte' }) },
    } as unknown as DepsMcp, 't', {}, null) as Record<string, unknown>;
    expect(lu).toMatchObject({ amount_eur: 20, number_billing: 'card' });
  });
});

describe('ce que la relecture du code du lot 2 a sorti des commentaires', () => {
  it('🔴 chaque note de construction d’un niveau est dite au CSM, dans le fichier de son besoin et dans la recette de la console', () => {
    const notes = besoinsDe().flatMap((b) => b.niveaux.flatMap((n) => (n.construction ?? []).map((note) => ({ id: b.id, niveau: n, note: note.slice(0, 60) }))));
    expect(notes.length).toBeGreaterThan(0);
    for (const { id, niveau, note } of notes) {
      expect(fichiersDuCsm().find((f) => f.chemin === `besoins/${id}.md`)!.contenu, id).toContain(note);
      // La console propose un niveau monté avec Claude Code sans le construire : ses notes n'y sont pas.
      if (niveau.competence === undefined || niveau.competence === 'mise-en-service') expect(besoinPourLaConsole(id), id).toContain(note);
    }
  });

  it('🔴 une recette dont un message porte le nom de la fiche le dit entier, dans le fichier du besoin et à la console ; une autre, non', () => {
    const NOM = 'La variable remplie par `name` est le nom de la fiche en entier';
    const fois = (t: string, m: string) => t.split(m).length - 1;
    let avec = 0;
    for (const b of besoinsDe()) {
      const attendu = b.niveaux.filter((n) => JSON.stringify(n.recette ?? null).includes('"attribut":"name"')).length;
      avec += attendu;
      expect(fois(fichiersDuCsm().find((f) => f.chemin === `besoins/${b.id}.md`)!.contenu, NOM), b.id).toBe(attendu);
      if (b.niveaux.every((n) => n.competence === undefined)) expect(fois(besoinPourLaConsole(b.id)!, NOM), b.id).toBe(attendu);
    }
    expect(avec).toBeGreaterThan(0);
  });

  it('🔴 la console dit un changement de niveau en route ; la compétence, à son plafond, le lit dans la recette du devis', () => {
    expect(methode('console')).toContain('Une réponse qui vous fait changer de niveau en route se dit avant de continuer');
    expect(fichiersDuCsm().find((f) => f.chemin === 'besoins/relance_devis_panier.md')!.contenu).toContain('Si la personne y passe en cours de route');
  });

  it('🔴 la méthode dit la borne du message au Support, celle que contact_support applique', () => {
    expect(methode()).toContain(`${MESSAGE_MAX} caractères`);
  });

  it('🔴 les libellés de bouton que la méthode cite sont ceux que les pages du oui montrent (B6, jaune 10), dérivés du code', () => {
    const page = (g: Record<string, unknown>) => libelleDe([g as unknown as ActionGardee]);
    const robot = (choix: Record<string, unknown>, allumeMba = false) => page({ type: 'configuration_repondeur', choix, allumeMba });
    const libelles = [
      page({ type: 'repondeur', scenario: 'x' }),
      page({ type: 'configuration_automation', allumage: true }),
      robot({ mode: 'agent', agentId: 'x' }),
      robot({ mode: 'scenario', workflowId: 'x', delaiS: 3600 }),
      robot({ mode: 'mba' }),
      // `set_meta_agent_active` quand l'équipe répond (point 1 de B1) : le clic allume aussi l'agent chez Meta.
      robot({ mode: 'mba' }, true),
    ];
    expect(libelles).toEqual([
      'Activer sur WhatsApp', 'Allumer l’automation', 'Faire répondre l’agent IA', 'Faire répondre le scénario',
      'Faire répondre l’agent de Meta', 'Allumer l’agent de Meta et le faire répondre',
    ]);
    const m = methode();
    for (const l of libelles) expect(m, l).toContain(`« ${l} »`);
  });
});
