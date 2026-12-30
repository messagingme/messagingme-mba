// scripts/vitrine/portugais.ts
// Le pilote portugais du Brésil (2026-12-16, plan docs/superpowers/plans/2026-12-16-vitrine-portugais.md) : dix pages
// GÉNÉRÉES depuis leur jumelle française, comme la vitrine anglaise (`anglais.ts`, dont il reprend la mécanique).
//
// Chaque entrée de `portugais/` est `{ fr, pt }` (un fragment entier) ou `{ contexte, pt }` (un extrait exact). Une page
// portugaise garde les images, les films et la bulle de la vitrine anglaise, ouvre la console en portugais (`?lang=pt`,
// 2026-12-22), et un lien vers une page française sans jumelle portugaise mène à sa jumelle anglaise.
// Ce fichier est la CONFIGURATION de la langue ; `traduire.ts` génère (`npm run vitrine:portugais` réécrit les pages et dit ce
// qui reste de français). `tests/vitrine-portugais.test.ts` exige que chaque page soit égale à sa génération.
//
// 🔴 Une page française retouchée se retraduit ICI aussi : le texte neuf entre dans un dictionnaire, puis on régénère.
import type { LangueTraduite } from './langues-traduites';
import { JUMELLES } from './jumelles-en';
import { JUMELLES_PT } from './jumelles-pt';

/**
 * Ce qui a encore l'air français dans un texte portugais. Pas d'accents communs aux deux langues (é, ê, à, ç, ô), pas
 * de « la » (« usá-la »), mais les lettres que le portugais n'a pas, les petits mots que le français seul emploie et ses
 * élisions (l’, d’, qu’), plus les mots d'un bouton ou d'une étape, sans accent ni petit mot, qu'il laissait passer
 * (« Installez », « Voir », vus sur le tunnel le 2026-12-30). Les bornes de mot sont celles de l'Unicode : avec `\b`, « está » contiendrait « est ».
 */
export const FRANCAIS_PT = /[èùîûœë]|(?<!\p{L})(?:le|les|des|un|une|du|au|aux|il|ce|ni|ne|sur|faut|vous|votre|vos|pour|avec|sans|dans|chaque|qui|est|sont|et|voir|savoir|fermer|installez|choisissez|collez|ajoutez|reliez|utilitaire|relance|rappel|connexion)(?!\p{L})|(?<!\p{L})(?:[ldjnmst]|qu)’/iu;

/**
 * La typographie portugaise sur le texte resté entre deux balises (2026-12-17) : une phrase coupée par un lien ou un gras
 * laisse entre ses morceaux l'espace insécable française d'avant « : » ou les guillemets « », qu'aucune entrée ne porte.
 * Les scripts (dont le JSON-LD) et les attributs n'y passent pas.
 */
export const typographiePt = (h: string): string => h.replace(/(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>)|>([^<]*)(?=<)/g,
  (_, bloc: string | undefined, t: string | undefined) => (bloc !== undefined ? bloc : `>${t!
    .replace(/(?:&nbsp;|\u00a0|\u202f)([:;?!])/g, '$1')
    .replace(/«(?:&nbsp;|\u00a0|\u202f| )?/g, '“')
    .replace(/(?:&nbsp;|\u00a0|\u202f| )?»/g, '”')}`));

/**
 * Le français que l'aide portugaise cite EXPRÈS, entre guillemets (2026-12-17) : des écrans de la console encore en
 * français (l'assistant de campagne), les messages Shopify que l'application écrit en français, les champs Calendly que le
 * produit remplit en français. L'aide anglaise les cite de même. Avec leurs guillemets, pour ne rien masquer d'autre.
 */
export const FRANCAIS_CITE_PT: readonly string[] = [
  '“Ignorer et terminer la configuration”', '“Le répondeur automatique prend la main”', '“Partir d’un message enregistré”',
  '“Au fil de l’eau”', '“Quand?”', '“Maintenant”', '“Lancer la campagne”', '“Plus tard”', '“Créer sans envoyer”',
  '“Créer et programmer”', '“Revenir à un message simple”', '“Quel répondeur?”', '“Répondez STOP pour ne plus recevoir ces messages”',
  '“Vous avez une question?”', '“à vous”', '“Bonjour à vous”', '“Je lance le test.”', '“Date du RDV (Calendly)”',
  '“RDV pris (Calendly)”', '“Pièce reçue le …”',
];

/**
 * Les lignes de Secteurs et d'Intégrations du menu (2026-12-17) : le titre et la phrase de chaque page, par son adresse
 * française. Un secteur ou une intégration mis en ligne sans sa ligne ici est refusé à la génération.
 */
const MENU_PT: Readonly<Record<string, readonly [string, string]>> = {
  '/solutions/transport-et-mobilites/': ['Transporte e mobilidade', 'Informação aos passageiros no WhatsApp'],
  '/solutions/enseignement-superieur/': ['Ensino superior', 'A captação de candidatos no WhatsApp'],
  '/solutions/assurance/': ['Seguros', 'Falar com os segurados no WhatsApp'],
  '/solutions/voyage-et-tourisme/': ['Viagens e turismo', 'Acompanhar cada viagem no WhatsApp'],
  '/solutions/saas-et-app-builders/': ['SaaS e app builders', 'O início e todos os casos'],
  '/solutions/shopify/': ['Lojas Shopify', 'Recuperar carrinhos no WhatsApp'],
  '/solutions/deep-hubspot-integration/': ['Integração profunda com HubSpot', 'O WhatsApp no centro do seu HubSpot'],
  '/solutions/salesforce/': ['Salesforce', 'WhatsApp em todo o seu Salesforce'],
  '/solutions/dynamics-365/': ['Dynamics 365', 'WhatsApp nas suas jornadas do Dynamics'],
  '/solutions/klaviyo/': ['Klaviyo', 'WhatsApp nos seus flows do Klaviyo'],
  '/solutions/woocommerce-prestashop/': ['WooCommerce e PrestaShop', 'Pedidos e envios no WhatsApp'],
};

export const PORTUGAIS: LangueTraduite<'pt'> = {
  nom: 'Português',
  hreflang: 'pt-BR',
  drapeau: '<svg viewBox="0 0 20 14" aria-hidden="true"><rect width="20" height="14" fill="#009C3B"/><path d="M10 1.6 18.4 7 10 12.4 1.6 7z" fill="#FFDF00"/><circle cx="10" cy="7" r="3.1" fill="#002776"/></svg>',
  dictionnaires: 'portugais',
  menu: MENU_PT,
  cle: 'pt', jumelles: JUMELLES_PT, repli: JUMELLES, lang: 'pt-BR', locale: 'pt_BR', inLanguage: 'pt-BR', francais: FRANCAIS_PT,
  finition: typographiePt,
  voulu: FRANCAIS_CITE_PT,
};
