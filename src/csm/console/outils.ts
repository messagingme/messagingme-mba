import { z } from 'zod';
import { CARTE_CONSOLE } from '../../aide/carte-console';
import { REPERES } from '../reperes';
import { OUTILS } from '../../mcp/outils';
import { OUTILS_DE_L_ETAPE } from '../../mcp/mise-en-service';
import type { OutilExpose } from '../../agent/llm/chat-client';
import { besoinPourLaConsole, besoinsDe, consigneDeLaConsole, famillePourLaConsole, FAMILLES_LISIBLES } from '../consigne';
import { ficheBesoinSchema, SCHEMA_FICHE_BESOIN } from '../fiche-besoin';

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
 *   entourer (`montrer`, livraison 4.4).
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
  'create_api_key', 'create_webhook_endpoint', 'update_webhook_endpoint', 'set_incoming_webhook_secret',
  'create_mcp_server', 'update_email_account',
  // Écrire à un contact sans le clic d'un admin (le banc du lot 3 les refuse déjà au CSM, `permissions.deny`).
  'send_message', 'reply_in_open_window',
  // Le numéro se branche sur la page « Connecter WhatsApp », que le CSM accompagne (4.5, décision de Julien). Le lien de
  // Claude Code choisirait la voie (un numéro fourni est payant) à la place de la personne, et son attente tiendrait le
  // panneau occupé jusqu'à quinze minutes (relecture de la 4.5).
  'start_whatsapp_connection', 'watch_whatsapp_connection',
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

let outilsMemorises: readonly string[] | null = null;

/**
 * Les outils MCP du CSM de la console, triés : ceux que ses textes nomment et ceux de la mise en service, sans ceux
 * qu'il n'a jamais. Calculée une fois par processus : ses textes lisent les fiches d'aide sur le disque, et le pas la
 * demande à chaque appel au modèle.
 */
export function outilsDuCsmConsole(): readonly string[] {
  if (outilsMemorises !== null) return outilsMemorises;
  const connus = new Set(OUTILS.map((o) => o.nom));
  const noms = new Set([
    ...textesDuCsmConsole().flatMap((t) => outilsCites(t, connus)),
    ...Object.values(OUTILS_DE_L_ETAPE).flat(),
  ]);
  outilsMemorises = [...noms].filter((n) => !jamaisDansLaConsole(n)).sort();
  return outilsMemorises;
}

/** La plus longue adresse qu'`emmener` accepte (un chemin de la console et sa requête). */
export const ADRESSE_MAX = 400;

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
  emmener: 'Ouvre un écran de la console à côté du panneau. `vers` : la clé d’un écran de la carte ('
    + `${CARTE_CONSOLE.map((e) => e.cle).join(', ')}), ou l’adresse de la console qu’un outil vient de rendre.`,
  montrer: 'Ouvre l’écran d’un bouton que la personne doit cliquer elle-même, et l’entoure d’un cadre jusqu’à son clic. '
    + `\`repere\` : ${REPERES.map((r) => `${r.cle} (${r.quoi})`).join(' ; ')}.`,
};

/** Le JSON Schema d'arguments, sans sa version (`$schema`), comme la fiche (`SCHEMA_FICHE_BESOIN`). */
function schemaDe(args: z.ZodType): Record<string, unknown> {
  const { $schema: _version, ...schema } = z.toJSONSchema(args);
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
