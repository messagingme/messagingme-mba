import { z } from 'zod';
import { CARTE_CONSOLE } from '../../aide/carte-console';
import { REPERES } from '../reperes';
import { OUTILS } from '../../mcp/outils';
import { OUTILS_DE_L_ETAPE } from '../../mcp/mise-en-service';
import { ATTENTE_DU_PAIEMENT } from '../../mcp/outils-offre';
import type { OutilExpose } from '../../agent/llm/chat-client';
import { besoinPourLaConsole, besoinsDe, consigneDeLaConsole, famillePourLaConsole, FAMILLES_LISIBLES } from '../consigne';
import { ficheBesoinSchema, SCHEMA_FICHE_BESOIN } from '../fiche-besoin';
import { offreAnnonceeDeLaFonction, sansPhraseDOffre } from '../../offres/offre-des-outils';
import { soloEnVente } from '../../offres/refus';
import type { Offre } from '../../offres/offres';
import { CLE_FICHE, CLE_FICHE_MAX } from '../../aide/fiche-disque';
import { THEMES_REGLES } from '../../aide/regles-whatsapp';
import { FAQ } from '../../aide/faq';
import { LISTES } from '../../mcp/ecran';
import { aSonEcran } from './cibles';

/**
 * LES OUTILS DU CSM DE LA CONSOLE (lot 4, livraison 4.1). Deux familles :
 *
 * - les outils MCP que sa consigne, ses besoins et ses familles d'outils du client NOMMENT, plus ceux des étapes de la
 *   mise en service (`OUTILS_DE_L_ETAPE`, que la méthode de la console fait mener), et rien d'autre : le modèle ne reçoit
 *   pas les 343 outils du serveur (chaque pas les paierait), et un outil qu'aucun texte ne lui apprend à manier n'a rien à
 *   faire dans sa main. La liste se dérive, jamais d'une seconde liste écrite à côté : un niveau neuf du catalogue y fait
 *   entrer ses outils tout seul, et `tests/csm-console.test.ts` la fige, pour qu'aucun ajout n'y entre sans être relu ;
 * - les outils de séance, hors MCP, que le pas exécute lui-même (livraison 4.2) : la fiche de besoin, la recette d'un
 *   besoin et la famille d'un outil lues à la demande, l'écran à ouvrir à côté du panneau (`emmener`), et le bouton à
 *   entourer (`montrer`, livraison 4.4) ; depuis la parité des deux CSM, la recherche d'un outil hors du socle (lot 1),
 *   et les savoirs que Claude Code lit dans ses compétences : la FAQ, les règles de WhatsApp et les fiches d'aide (lot 2).
 *
 * 🔴 CE QUE LE CSM DE LA CONSOLE N'A JAMAIS, même si un texte le nommait :
 * - un effacement (`delete_*`, `erase_*`), une déconnexion, une révocation, une connexion (`connect_*` : une fenêtre de
 *   connexion ou un secret, gestes de la personne), et les accès de l'espace (un membre invité, renommé, retiré, désactivé
 *   ou changé de rôle) : un résultat d'outil peut porter le texte d'un contact, donc une injection, et ce qui ne se
 *   rattrape pas ne doit pas être à portée de la main que ce texte guiderait ;
 * - un outil qui fait passer un secret par la conversation, en entrée ou en sortie (une clé d'API, le secret de
 *   signature d'un webhook, le mot de passe d'une boîte d'envoi, un serveur MCP et sa clé) : dans la console, le fil vit
 *   en base et part au modèle, et la méthode veut qu'un secret se colle dans la console. Les niveaux qui en ont besoin se
 *   montent avec Claude Code ;
 * - un outil qui écrit à un contact sans le clic d'un admin (`send_message`, `reply_in_open_window`).
 *
 * ⚠️ L'adresse d'un webhook entrant (`create_incoming_webhook`) entre, elle : elle est déjà sur l'écran Webhooks de
 * l'admin, les besoins d'agenda et de relance en vivent, et le secret qui la protège ne passe jamais par la conversation.
 */

const NOMS_JAMAIS = new Set([
  'prepare_contacts_deletion', 'invite_member', 'rename_member', 'remove_member', 'set_member_role', 'set_member_disabled',
  // `update_webhook_endpoint` est permis, hors son secret neuf (`rotate_secret`, `BOUTONS_DES_EXCLUSIONS`) : aucun écran ne change
  // les événements d'une adresse, la personne était envoyée faire un geste qui n'existe pas (2026-12-24).
  'create_api_key', 'create_webhook_endpoint', 'set_incoming_webhook_secret',
  'create_mcp_server', 'update_email_account',
  // Écrire à un contact sans le clic d'un admin (le banc du lot 3 les refuse déjà au CSM, `permissions.deny`).
  'send_message', 'reply_in_open_window',
  // Le numéro se branche sur la page « Connecter WhatsApp », que le CSM accompagne (4.5, décision de Julien). Le lien de
  // Claude Code choisirait la voie (un numéro fourni est payant) à la place de la personne, et son attente tiendrait le
  // panneau occupé jusqu'à quinze minutes (relecture de la 4.5).
  'start_whatsapp_connection', 'watch_whatsapp_connection',
  // L'attente d'un message tiendrait le panneau occupé vingt-cinq secondes par pas, pour rien : la console a son Inbox.
  'wait_for_messages',
]);

/** Un outil que le CSM de la console n'a jamais : les préfixes qui défont ou connectent, et les noms de `NOMS_JAMAIS`. */
export function jamaisDansLaConsole(nom: string): boolean {
  return /^(delete|erase|disconnect|revoke|connect)_/.test(nom) || NOMS_JAMAIS.has(nom);
}

/** Les noms d'outils MCP qu'un texte cite entre accents graves (un nom de champ cité ainsi n'est pas un outil : écarté). */
function outilsCites(texte: string, connus: ReadonlySet<string>): string[] {
  return [...texte.matchAll(/`([a-z][a-z0-9]*(?:_[a-z0-9]+)+)`/g)].map((m) => m[1]!).filter((n) => connus.has(n));
}

/** Tout ce que le CSM de la console lit : sa consigne, la recette de chaque besoin, la table de chaque famille. */
export function textesDuCsmConsole(): string[] {
  return [
    consigneDeLaConsole(),
    ...besoinsDe().map((b) => besoinPourLaConsole(b.id) ?? ''),
    ...FAMILLES_LISIBLES.map(famillePourLaConsole),
  ];
}

let outilsDesTextesMemorises: readonly string[] | null = null;

/**
 * Les outils MCP que les textes du CSM de la console nomment, et ceux de la mise en service, sans ceux qu'il n'a jamais,
 * triés : ce que ses recettes lui font faire, par le socle ou par `appeler_outil`. `tests/csm-cibles.test.ts` exige un écran
 * pour chacune de leurs écritures. Calculée une fois par processus : ses textes lisent les fiches d'aide sur le disque.
 */
export function outilsDesTextesConsole(): readonly string[] {
  if (outilsDesTextesMemorises !== null) return outilsDesTextesMemorises;
  const connus = new Set(OUTILS.map((o) => o.nom));
  const noms = new Set([
    ...textesDuCsmConsole().flatMap((t) => outilsCites(t, connus)),
    ...Object.values(OUTILS_DE_L_ETAPE).flat(),
  ]);
  outilsDesTextesMemorises = [...noms].filter((n) => !jamaisDansLaConsole(n)).sort();
  return outilsDesTextesMemorises;
}

/**
 * 🔴 LE SOCLE (parité des deux CSM, lot 1, tâche 1.4) : les seuls outils MCP que le modèle reçoit à chaque pas, avec ses
 * outils de séance. L'état de l'espace et son offre, les listes des objets courants que les recettes lisent d'abord, le
 * bouton du oui et le Support. Tout le reste du catalogue se cherche, se lit et s'appelle à la demande (`chercher_outils`,
 * `lire_outil`, `appeler_outil`) : avant lui, 78 définitions (213 000 caractères) partaient à chaque pas.
 * ⚠️ Un outil y entre pour ce qu'il coûte de ne pas l'avoir, mesuré, jamais par commodité. Les quatre lectures d'un objet (un
 * agent, un scénario, l'état d'un template, les horaires) y sont depuis le 2026-12-25 : 27 à 52 appels chacune sur les 77 séances
 * jouées, et les plus ratées (leur paramètre deviné, `id` pour `scenario`). Elles y remplacent quatre listes appelées six fois au
 * plus (appels API, formulaires, deux listes d'échecs), qui partent sans paramètre, par leur nom, quand une recette les demande.
 */
export const SOCLE_CSM: readonly string[] = [
  'get_setup_state', 'get_plan', 'get_credit', 'get_agent', 'get_scenario', 'get_template_status', 'get_business_hours',
  'list_agents', 'list_automations', 'list_connector_systems', 'list_conversations', 'list_fields', 'list_incoming_webhooks',
  'list_scenarios', 'list_tags', 'list_templates',
  'propose_go_live', 'get_go_live', 'contact_support',
];

const SOCLE_TRIE: readonly string[] = [...SOCLE_CSM].filter((n) => !jamaisDansLaConsole(n)).sort();

/** Les outils MCP que le CSM de la console reçoit et appelle par leur nom : son socle, trié. */
export function outilsDuCsmConsole(): readonly string[] {
  return SOCLE_TRIE;
}

/** La plus longue adresse qu'`emmener` accepte (un chemin de la console et sa requête). */
export const ADRESSE_MAX = 400;
/** Les identifiants des entrées de la FAQ, que `lire_faq` annonce dans son schéma (la liste fermée, comme les thèmes des règles). */
const IDS_DE_LA_FAQ = FAQ.map((e) => e.id);

const IDS_DES_BESOINS = besoinsDe().map((b) => b.id);

/**
 * Les arguments de chaque outil de séance, en Zod. Le schéma que le modèle reçoit se DÉRIVE de ceux-là
 * (`outilsDeSeanceExposes`) : une borne appliquée sans être annoncée ferait perdre un pas que rien ne permettait d'éviter
 * (CLAUDE.md, la parité des bornes). `emmener` prend un seul paramètre, un écran de la carte OU une adresse : deux
 * paramètres facultatifs dont un seul compte ne s'annoncent pas dans un schéma objet, et un `anyOf` à la racine se refuse
 * chez plus d'un fournisseur.
 */
export const ARGS_DE_SEANCE = {
  noter_besoin: ficheBesoinSchema,
  lire_besoin: z.strictObject({ besoin: z.enum(IDS_DES_BESOINS as [string, ...string[]]) }),
  lire_outils_du_client: z.strictObject({ famille: z.enum(FAMILLES_LISIBLES) }),
  emmener: z.strictObject({ vers: z.string().min(1).max(ADRESSE_MAX) }),
  montrer: z.strictObject({ repere: z.enum(REPERES.map((r) => r.cle) as [string, ...string[]]) }),
  // Parité des deux CSM, lot 1 : un outil hors du socle se trouve, se lit, puis s'appelle.
  chercher_outils: z.strictObject({ mots: z.string().trim().min(3).max(200) }),
  lire_outil: z.strictObject({ nom: z.string().min(1).max(100) }),
  // `{}` par défaut, et le schéma le dit (jaune du lot 1) : un outil sans paramètre ne coûte plus un pas si le modèle l'omet.
  appeler_outil: z.strictObject({ nom: z.string().min(1).max(100), arguments: z.record(z.string(), z.unknown()).default({}) }),
  // Parité des deux CSM, lot 2 : les savoirs, lus à la demande. Sans argument, chacun rend son index. L'identifiant d'une
  // entrée de la FAQ et le thème des règles sont des listes fermées, que le schéma annonce : une question posée en clair
  // est refusée avec l'index (vigilance 2). La clé d'une fiche a sa forme : hors d'elle, rien ne touche au disque (vigilance 1).
  lire_faq: z.strictObject({ identifiant: z.enum(IDS_DE_LA_FAQ as [string, ...string[]]).optional() }),
  lire_regles: z.strictObject({ theme: z.enum(THEMES_REGLES).optional() }),
  lire_fiche: z.strictObject({ cle: z.string().max(CLE_FICHE_MAX).regex(CLE_FICHE).optional() }),
} as const;

export type NomOutilDeSeance = keyof typeof ARGS_DE_SEANCE;

/** Ce que le modèle lit de chaque outil de séance. Les écrans d'`emmener` y sont nommés : c'est sa borne. */
const DESCRIPTIONS_DE_SEANCE: Readonly<Record<NomOutilDeSeance, string>> = {
  noter_besoin: 'Écrit la fiche de besoin de la séance, ENTIÈRE : elle remplace la précédente, et le panneau l’affiche'
    + ' à la personne. Appelez-la à chaque étape de l’entretien.',
  lire_besoin: 'Rend la recette entière d’un besoin du catalogue : ses questions de découverte, ses niveaux, leur test,'
    + ' leurs limites et ses deux cas types. À lire avant de poser ses questions.',
  lire_outils_du_client: 'Rend la table d’une famille d’outils du client, ou des passerelles : comment chaque outil se'
    + ' branche, ce qu’il sait faire, et ses pièges.',
  // Les deux écrans du menu Compte n'ont pas de clé : la carte vient de la barre (`web/lib/nav.ts`), où ils ne sont pas.
  emmener: 'Ouvre un écran de la console à côté du panneau. `vers` : la clé d’un écran de la carte ('
    + `${CARTE_CONSOLE.map((e) => e.cle).join(', ')}), l’adresse de la console qu’un outil vient de rendre, ou l’un des deux`
    + ` écrans du menu Compte (en haut à droite), absents de la carte : « Compte & équipe » (${LISTES.equipe}, les membres`
    + ` de l’espace et leur invitation) et « Mon compte » (${LISTES.compte}, les préférences de la personne).`,
  montrer: 'Ouvre l’écran d’un bouton que la personne doit cliquer elle-même, et l’entoure d’un cadre jusqu’à son clic. '
    + `\`repere\` : ${REPERES.map((r) => `${r.cle} (${r.quoi})`).join(' ; ')}.`,
  chercher_outils: 'Cherche, parmi TOUS les outils de Messaging Me, ceux qui font ce qu’il faut, quand aucun outil de votre'
    + ' liste ne le fait. `mots` : des mots-clés EN ANGLAIS, comme les descriptions des outils (« campaign clicked »,'
    + ' « delete contacts »). Rend au plus huit outils : le nom, la première phrase, la plus petite offre qui l’ouvre,'
    + ' `ecran` (faux : une écriture que la console ne sait pas encore montrer, à faire faire) et `a_faire_faire` (vrai :'
    + ' jamais par vous, la personne le fait sur son écran). `geste` dit l’écran et le bouton d’un geste que la personne'
    + ' fait elle-même, quand la console sait les montrer : l’outil entier, ou seulement l’appel que `si` décrit. Appelez-le'
    + ' alors quand même : rien ne part, et la console entoure ce bouton.',
  lire_outil: 'Rend la description entière et les paramètres d’un outil, avant de l’appeler par `appeler_outil`.',
  appeler_outil: 'Appelle un outil de Messaging Me absent de votre liste, par son nom exact (trouvé par `chercher_outils`,'
    + ' lu par `lire_outil`), avec ses `arguments` tels que `lire_outil` les décrit. Les mêmes gardes s’appliquent : l’offre'
    + ' de l’espace, l’accord de la personne, et jamais une écriture que la console ne sait pas montrer. Un outil'
    + ' `a_faire_faire` ne part jamais ; s’il porte un `geste`, son appel ouvre l’écran et entoure le bouton de la personne.',
  lire_faq: 'Rend la FAQ de Messaging Me, en français. Sans `identifiant`, son index : l’identifiant et la question de'
    + ' chaque entrée. Avec l’identifiant d’une entrée (un de ceux que le schéma liste, jamais une question en clair), sa'
    + ' question et sa réponse, telles qu’écrites. Une question sur le produit, un prix, une offre, un numéro, se répond par elle.',
  lire_regles: 'Rend les règles de WhatsApp (celles de Meta, que Messaging Me applique), en français. Sans `theme`, la liste'
    + ' des thèmes ; avec, le texte de ce thème : la fenêtre de 24 heures, les modèles et leurs catégories, le consentement'
    + ' et STOP, la qualité du numéro et les limites, les médias reçus, ce que Meta facture.',
  lire_fiche: 'Rend une fiche d’aide de Messaging Me, en français. Sans `cle`, l’index des fiches : la clé et le titre de'
    + ' chacune. Avec la clé exacte d’une fiche, son titre et son texte : le geste dans la console, écran par écran. À lire'
    + ' avant de dire à la personne un geste qu’elle fait elle-même.',
};

/** Un outil du catalogue, tel que `chercher_outils` et `lire_outil` le décrivent. */
export interface OutilTrouve {
  nom: string;
  titre: string;
  /** La première phrase de sa description. */
  ligne: string;
  /** La plus petite offre qui l'ouvre. */
  offre: Offre;
  /** Il passe par la main du CSM de la console : une lecture, ou une écriture qui a son écran ou une exclusion motivée. */
  ecran: boolean;
  /** Une exclusion de sécurité (`jamaisDansLaConsole`) : la personne le fait, jamais le CSM. */
  aFaireFaire: boolean;
  /** Les noms des paramètres d'une LECTURE : elle s'appelle sans être lue d'abord, et son nom se devinait (essai 435 : `q`). */
  parametres?: string;
}

const OUTIL_PAR_NOM = new Map(OUTILS.map((o) => [o.nom, o]));

const nomsDesParametres = (o: OutilExpose): string => Object.keys((o.parameters as { properties?: object }).properties ?? {}).join(', ') || 'aucun';

/** Un outil du catalogue décrit : son titre, sa première phrase, son offre, son écran et le « à faire faire ». */
export function decrireOutil(o: OutilExpose): OutilTrouve {
  const mcp = OUTIL_PAR_NOM.get(o.name);
  const ligne = (o.description.split(/(?<=[.!?])\s|\n/)[0] ?? '').trim().slice(0, 240);
  return {
    nom: o.name,
    titre: mcp?.annotations.title ?? o.name,
    ligne,
    // L'offre que `tools/list` annonce (lot 3 de la parité) : la plus petite PROPOSABLE, le Solo seulement en vente.
    offre: mcp === undefined || mcp.fonction === null ? 'base' : offreAnnonceeDeLaFonction(mcp.fonction, soloEnVente()) ?? 'base',
    ecran: mcp === undefined || mcp.annotations.readOnlyHint || aSonEcran(o.name),
    aFaireFaire: jamaisDansLaConsole(o.name),
    ...(mcp?.annotations.readOnlyHint === true ? { parametres: nomsDesParametres(o) } : {}),
  };
}

/**
 * Un outil tel que le CSM de la console le lit : sans l'attente d'un paiement (`ATTENTE_DU_PAIEMENT`), écartée comme
 * `watch_whatsapp_connection` et `wait_for_messages`, et pour la même raison. `get_plan` reste, sans son paramètre d'attente.
 */
export function sansAttenteDuPaiement(o: OutilExpose): OutilExpose {
  if (o.name !== 'get_plan' && o.name !== 'subscribe_pro') return o;
  const description = o.description.replace(ATTENTE_DU_PAIEMENT[o.name], '');
  return o.name === 'get_plan' ? { ...o, description, parameters: { ...(o.parameters as object), properties: {} } } : { ...o, description };
}

/** Un mot-clé ramené à sa racine : un pluriel anglais trouve son singulier (« contacts » trouve `get_contact`). */
const racine = (mot: string): string => (mot.length > 3 && mot.endsWith('s') ? mot.slice(0, -1) : mot);

/**
 * Les outils du catalogue que ces mots-clés désignent, les plus pertinents d'abord (pure) : chaque mot pèse trois points
 * trouvé dans le nom, deux dans le titre, un dans la description ; à égalité, le nom le plus court d'abord (l'outil de
 * base avant ses variantes : `create_scenario` avant `create_scenario_report`). Rien sous un point.
 */
export function chercherOutils(mots: string, catalogue: readonly OutilExpose[], limite = 8): OutilTrouve[] {
  const termes = [...new Set(mots.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length >= 2).map(racine))];
  if (termes.length === 0) return [];
  const notes = catalogue.map((o) => {
    const nom = o.name.toLowerCase();
    const titre = (OUTIL_PAR_NOM.get(o.name)?.annotations.title ?? '').toLowerCase();
    const description = sansPhraseDOffre(o.description).toLowerCase();
    const note = termes.reduce((n, t) => n + (nom.includes(t) ? 3 : titre.includes(t) ? 2 : description.includes(t) ? 1 : 0), 0);
    return { o, note };
  });
  return notes.filter((x) => x.note > 0)
    .sort((a, b) => b.note - a.note || a.o.name.length - b.o.name.length || a.o.name.localeCompare(b.o.name))
    .slice(0, limite)
    .map((x) => decrireOutil(x.o));
}

/**
 * Le JSON Schema d'arguments, sans sa version (`$schema`), comme la fiche (`SCHEMA_FICHE_BESOIN`). Celui de l'ENTRÉE (`io:
 * 'input'`) : ce que le modèle écrit, où un champ qui a sa valeur par défaut n'est pas requis (`appeler_outil.arguments`).
 */
export function schemaDe(args: z.ZodType): Record<string, unknown> {
  const { $schema: _version, ...schema } = z.toJSONSchema(args, { io: 'input' });
  return schema;
}

/** Les outils de séance, tels que le pas les expose au modèle à côté des outils MCP. */
export function outilsDeSeanceExposes(): OutilExpose[] {
  return (Object.keys(ARGS_DE_SEANCE) as NomOutilDeSeance[]).map((nom) => ({
    name: nom,
    description: DESCRIPTIONS_DE_SEANCE[nom],
    parameters: nom === 'noter_besoin' ? SCHEMA_FICHE_BESOIN : schemaDe(ARGS_DE_SEANCE[nom]),
  }));
}

/**
 * Le chemin de la console qu'`emmener` peut ouvrir, ou `null`. 🔴 Jamais hors de la console : le modèle a pu lire une
 * adresse dans le texte d'un contact, et le panneau ne doit ouvrir que la console elle-même. Mesuré à la relecture de la
 * 4.1 : une tabulation ou un saut de ligne (le navigateur les retire, et `/\t/hote` devient `//hote`) et une double barre
 * après l'origine (`https://console…//hote`) faisaient changer d'hôte. D'où trois règles : aucun caractère de contrôle ni
 * barre oblique inverse ; un chemin (`/…`) ou une adresse complète, jamais un mot relatif ; résolue sur l'origine de
 * `APP_URL`, la même origine et un chemin qui ne commence pas par deux barres.
 */
export function cheminDeLaConsole(adresse: string, appUrl: string): string | null {
  if ([...adresse].some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f || c === '\\')) return null;
  const a = adresse.trim();
  if (!a.startsWith('/') && !/^https?:\/\//i.test(a)) return null;
  let origine: string;
  let url: URL;
  try {
    origine = new URL(appUrl).origin;
    url = new URL(a, origine);
  } catch {
    return null;
  }
  if (url.origin !== origine || url.pathname.startsWith('//')) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}

/** Où `emmener` mène : l'écran de la carte qui porte cette clé, sinon l'adresse de la console qu'elle est ; `null` sinon. */
export function cheminDEmmener(vers: string, appUrl: string): string | null {
  const ecran = CARTE_CONSOLE.find((e) => e.cle === vers.trim());
  return ecran !== undefined ? ecran.href : cheminDeLaConsole(vers, appUrl);
}
