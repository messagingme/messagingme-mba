// scripts/vitrine/boutique-textes.ts
// Les textes de la page « Boutiques Shopify » (rubrique Solutions), en français et en anglais : la seule chose écrite à
// la main de cette page, que `scripts/vitrine/boutique.ts` assemble (npm run vitrine:cas). Conception d'origine
// `docs/superpowers/specs/2026-10-23-vitrine-shopify-design.md`.
//
// 🔴 LA PAGE VEND, ELLE NE DÉCRIT PAS CLAUDE CODE (Julien, 2026-12-04 : « trop orientée autour de Claude Code »). Son
// ordre est le sien : « Augmentez vos ventes sur votre boutique Shopify », ce que nous faisons, le pilotage par MCP dans
// Claude Code, puis « Comment commencer ? » en deux solutions (Free, Pro) dont le contenu se déplie, des boutons
// « Démarrer » (le tunnel du numéro, celui du bouton « Démarrer » de l'en-tête, gardé ici pour sa demande Shopify) et un
// bouton « Démo » qui dit au visiteur que c'est 15 minutes et à nous qu'il vient pour Shopify.
//
// 🔴 CE QUE LA PAGE AFFIRME SE RELIT DANS LE CODE : les chiffres d'offre viennent de `src/offres/offres.ts` ; le numéro
// fourni, de `src/stripe/abonnement.ts` (`tests/vitrine-boutique.test.ts` les compare). Le tunnel du numéro vit dans
// `tunnel-textes.ts`, le même sur chaque page qui le porte, et seule sa demande à coller parle de la boutique.
// ⚠️ Marque Shopify : compatibilité seulement (`tests/vitrine-marque-shopify.test.ts`).
// Les textes sont du HTML écrit par nous (`&nbsp;` compris) ; le français reçoit ses espaces insécables à l'assemblage.

import { ESSAI_PRO_JOURS, PRIX_PRO_HT_CENTIMES } from '../../src/offres/offres';
import type { Langue } from './cas-textes';
import { PRIX_NUMERO_AFFICHE_HT_CENTIMES, euros, limite, milliers } from './tunnel-textes';

/** Une bulle du téléphone ; `bouton` : le bouton lien d'un template, sous le texte (« Reprendre mon panier », 2026-11-20). */
export interface BulleTel { readonly texte: string; readonly heure: string; readonly envoye?: boolean; readonly pied?: string; readonly bouton?: string }
/** Une chose que nous faisons pour la boutique ; `pro` : elle n'existe qu'en formule Pro, et sa carte le dit. */
export interface Carte { readonly titre: string; readonly texte: string; readonly icone: string; readonly pro?: true }
/** Une formule de « Comment commencer ? » : son en-tête reste visible, sa liste se déplie (`dedans`). */
export interface Solution {
  readonly numero: string; readonly nom: string; readonly prix: string; readonly detail: string;
  readonly offre: 'free' | 'pro'; readonly intro?: string; readonly liste: readonly string[];
}

export interface TexteBoutique {
  readonly titre: string;
  readonly description: string;
  /** La ligne sous le titre dans le menu Solutions. */
  readonly menu: string;
  readonly icone: string;
  readonly surtitre: string;
  readonly h1: readonly [string, string];
  readonly chapeau: string;
  readonly demarrer: string;
  readonly demo: string;
  readonly compat: string;
  readonly telephone: { readonly aria: string; readonly boutique: string; readonly compte: string; readonly jour: string; readonly bulles: readonly BulleTel[] };
  readonly ventes: { readonly surtitre: string; readonly titre: readonly [string, string]; readonly cartes: readonly Carte[] };
  /**
   * Les segments (Julien, 2026-12-04 : « on ne parle pas assez des segments ») : ceux importés de Shopify, ceux créés ici
   * à partir des commandes, et la vraie capture du volet Shopify du mini CRM (celle de l'étape 10 de la fiche d'aide).
   * Cibler un segment, l'enregistrer, en faire une campagne : formule Pro (`find_contacts`, `create_saved_segment`).
   */
  readonly segments: {
    readonly surtitre: string; readonly titre: readonly [string, string]; readonly texte: string;
    readonly importes: { readonly titre: string; readonly liste: readonly string[] };
    readonly crees: { readonly titre: string; readonly liste: readonly string[] };
    readonly note: string; readonly capture: string;
  };
  /**
   * Le pilotage par MCP dans Claude Code : des demandes telles qu'on les tape, puis le film (fait le 2026-10-28 dans
   * `~/engageme-motion/engageme-cas-shopify` : `site/films/<nom>`, `-en` et `-9x16`), qui sert aussi d'image de partage.
   * `film.texte` ne s'affiche pas : il décrit le film dans le JSON-LD.
   */
  readonly mcp: {
    readonly surtitre: string; readonly titre: readonly [string, string]; readonly texte: string;
    readonly exemples: readonly string[]; readonly doc: string;
    readonly film: { readonly nom: string; readonly texte: string; readonly aria: string; readonly duree: string; readonly publie: string };
  };
  /** Le CSM virtuel de la console, pour qui ne passe pas par Claude : ce qu'on lui dit, tel quel, et sa page. */
  readonly csm: { readonly surtitre: string; readonly titre: readonly [string, string]; readonly texte: string; readonly phrases: readonly string[]; readonly lien: string };
  readonly commencer: {
    readonly surtitre: string; readonly titre: readonly [string, string]; readonly dedans: string;
    readonly solutions: readonly [Solution, Solution]; readonly note: string; readonly tarifs: string;
  };
  readonly faq: { readonly titre: string; readonly questions: ReadonlyArray<{ readonly id: string; readonly q: string; readonly r: string }> };
  readonly appel: { readonly titre: string; readonly texte: string };
}

const fr = (): TexteBoutique => {
  const numero = euros(PRIX_NUMERO_AFFICHE_HT_CENTIMES, 'fr');
  return {
    titre: 'Boutiques Shopify : augmentez vos ventes sur WhatsApp',
    description: `Votre boutique Shopify sur WhatsApp : relance des paniers, confirmation et suivi de commande, agent IA sur votre catalogue. Free à 0 €, Pro à ${euros(PRIX_PRO_HT_CENTIMES.mois, 'fr')} par mois.`,
    menu: 'Relancer les paniers sur WhatsApp',
    icone: 'i-cart',
    surtitre: 'Boutiques Shopify',
    h1: ['Augmentez vos ventes', 'sur votre boutique Shopify.'],
    chapeau: 'Vos clients reçoivent sur WhatsApp la relance de leur panier, la confirmation de leur commande et son suivi, et votre agent IA répond à leurs questions sur vos produits.',
    demarrer: 'Démarrer',
    demo: 'Démo de 15&nbsp;min',
    compat: 'Se branche à votre boutique',
    telephone: {
      aria: 'Exemple : la relance d’un panier sur WhatsApp, la question du client, la réponse de l’agent IA, puis la confirmation de la commande',
      boutique: 'Votre boutique', compte: 'Compte professionnel', jour: 'Aujourd’hui',
      bulles: [
        { texte: 'Bonjour Camille, vous avez laissé des articles dans votre panier. Il vous attend : reprenez-le en un clic. À très vite !', heure: '18:04', pied: 'Répondez STOP pour ne plus recevoir ces messages', bouton: 'Reprendre mon panier' },
        { texte: 'La livraison est offerte ?', heure: '18:11', envoye: true },
        { texte: 'Oui, dès 50&nbsp;€ d’achat, livrée en 48&nbsp;heures.', heure: '18:11' },
        { texte: 'Parfait, je commande !', heure: '18:12', envoye: true },
        { texte: 'Merci pour votre commande #1002 de 64,00&nbsp;€ !', heure: '18:14' },
      ],
    },
    ventes: {
      surtitre: 'Ce que nous faisons',
      titre: ['Tout ce qui fait vendre,', 'sur WhatsApp.'],
      cartes: [
        { titre: 'Le panier abandonné', texte: 'Une relance sur WhatsApp au délai que vous choisissez, avec le bouton qui rouvre le panier. Rien ne part si le client a commandé entre-temps.', icone: 'i-cart' },
        { titre: 'La commande payée', texte: 'La confirmation, avec le numéro de la commande, son montant et son lien.', icone: 'i-wallet' },
        { titre: 'La commande expédiée', texte: 'L’avis d’expédition, avec le lien de suivi du colis.', icone: 'i-package' },
        { titre: 'Un agent IA qui connaît votre catalogue', texte: 'Il répond quand un client écrit, d’après vos produits, vos délais de livraison et vos retours. Sans la réponse, il vous passe la main.', icone: 'i-lightning' },
        { titre: 'La bulle WhatsApp sur votre boutique', texte: 'Vos visiteurs vous écrivent d’un clic depuis votre boutique, et votre agent IA leur répond.', icone: 'i-whatsapp' },
        { titre: 'Vos promotions, aux bons clients', texte: 'Une campagne aux clients choisis par leurs commandes (« deux commandes en 90&nbsp;jours », « plus de 200&nbsp;€ dépensés ») qui ont accepté WhatsApp. Elle part à votre oui.', icone: 'i-broadcast', pro: true },
        { titre: 'Vos clients abonnés', texte: 'L’import de vos clients Shopify abonnés à votre marketing qui ont un téléphone. Un STOP est toujours respecté.', icone: 'i-user' },
        { titre: 'Ce que WhatsApp vous rapporte', texte: 'Le chiffre d’affaires des commandes payées après un message WhatsApp, source par source : relance de panier, campagne, agent IA.', icone: 'i-chart-line-up' },
      ],
    },
    segments: {
      surtitre: 'Vos segments',
      titre: ['Vos clients Shopify,', 'en segments prêts à cibler.'],
      texte: 'Importez les segments que vous avez créés dans Shopify, ou créez les vôtres à partir des commandes. Enregistrés sous un nom, ils se recalculent à chaque campagne : le nouveau client qui en remplit les critères y entre tout seul.',
      importes: {
        titre: 'Importés de Shopify',
        liste: [
          'Vos segments Shopify, 20 suivis au plus, relus chaque jour',
          'Les étiquettes de vos clients : VIP, grossiste…',
          'Vos commandes passées, jusqu’à 24&nbsp;mois',
        ],
      },
      crees: {
        titre: 'Créés ici, en quelques clics',
        liste: [
          'Deux commandes en 90&nbsp;jours',
          'Plus de 200&nbsp;€ dépensés',
          'Rien commandé depuis 6&nbsp;mois',
          'A acheté le sérum, pas la crème',
          'Dernier sérum il y a 60 à 120&nbsp;jours',
          'A acheté dans la collection Été',
          'A écrit sans commander',
          'A cliqué sans commander',
        ],
      },
      note: 'Vos segments ciblent vos campagnes, dans la console comme dans Claude Code.',
      capture: 'Le mini CRM de la console, volet Shopify : les clients qui ont passé au moins 2 commandes payées sur les 90 derniers jours',
    },
    mcp: {
      surtitre: 'Avec Claude Code',
      titre: ['Toutes vos intégrations Shopify,', 'pilotées par MCP dans Claude Code.'],
      texte: 'Notre serveur MCP se branche à Claude Code : vous demandez, Claude branche votre boutique, règle vos messages, prépare vos promotions et lit vos ventes.',
      exemples: [
        'Branche ma boutique Shopify sur WhatsApp.',
        'Envoie la relance de panier deux heures après l’abandon.',
        'Combien WhatsApp m’a rapporté ce mois-ci ?',
        'Prépare une promo pour les clients qui ont commandé deux fois en 90&nbsp;jours.',
      ],
      doc: 'Tous les outils du serveur MCP',
      film: {
        nom: 'cas-shopify',
        texte: 'Vous le demandez à Claude Code : il relie votre numéro WhatsApp, crée l’app dans votre organisation Shopify, soumet à Meta vos trois messages déjà écrits et fait lire votre site à votre agent IA. Puis votre client reçoit la relance, pose sa question et commande.',
        aria: 'Film : une boutique Shopify et son WhatsApp branchés depuis Claude Code, puis la relance d’un panier, la réponse de l’agent IA et la commande',
        duree: 'PT41S', publie: '2026-10-28T23:00:00+01:00',
      },
    },
    csm: {
      surtitre: 'Dans la console',
      titre: ['Votre CSM virtuel règle tout', 'avec vous.'],
      texte: 'Dites ce que vous voulez pour votre boutique : il propose, ouvre le bon écran, entoure où cliquer, et rien ne part sans votre accord. Dès la formule Solo.',
      phrases: ['« Relance les clients qui laissent leur panier. »', '« Préviens mes clients quand leur colis part. »', '« Prépare une campagne pour ceux qui ont commandé ce mois-ci. »'],
      lien: 'Voir le CSM virtuel en action',
    },
    commencer: {
      surtitre: 'Commencer',
      titre: ['Comment commencer ?', 'Deux solutions.'],
      dedans: 'Ce qu’il y a dedans',
      solutions: [
        {
          numero: 'Solution 1', nom: 'Free', prix: '0&nbsp;€', detail: 'gratuit, sans limite de durée', offre: 'free',
          liste: [
            'Vos trois messages Shopify : la relance du panier, la confirmation de commande, l’avis d’expédition',
            'L’import de vos clients abonnés',
            'Votre agent IA, qui répond sur votre catalogue, sur votre crédit IA prépayé',
            'La bulle WhatsApp sur votre boutique, avec la mention « Propulsé par Messaging Me »',
            'Ce que WhatsApp vous rapporte, et un message à un client à la fois',
            `${milliers(limite('base', 'contacts'), 'fr')} contacts (chaque nouveau client de la boutique en compte un, chaque personne qui vous écrit aussi), ${milliers(limite('base', 'envoisModelesMois'), 'fr')} modèles envoyés par mois`,
            `Votre numéro relié par Meta, ou un numéro fourni à ${numero} par mois`,
            'Tout se pilote dans Claude Code : la console est en formule Pro',
          ],
        },
        {
          numero: 'Solution 2', nom: 'Pro', prix: euros(PRIX_PRO_HT_CENTIMES.mois, 'fr'), detail: `par mois, ${ESSAI_PRO_JOURS}&nbsp;jours d’essai la première fois`, offre: 'pro',
          intro: 'Tout ce que fait Free, et :',
          liste: [
            'Vos segments : ceux de Shopify, et les vôtres par commandes, dépense, produits ou collections, enregistrés sous un nom',
            'Vos promotions en campagne, à ces segments',
            'La console : l’Inbox de votre équipe et la carte de votre boutique',
            'Votre ROI : le chiffre d’affaires de chaque campagne en face de son coût, et le travail de votre agent IA en chiffres',
            'La bulle WhatsApp sans la mention « Propulsé par Messaging Me »',
            'Un numéro fourni, inclus',
            `Envois illimités, ${milliers(limite('pro', 'contacts'), 'fr')} contacts, ceux qui vous écrivent compris, ${limite('pro', 'utilisateurs')}&nbsp;utilisateurs`,
          ],
        },
      ],
      note: 'Meta facture chaque message directement à votre boutique ; avec la ligne de crédit (formule Pro ou Business), vous les prépayez chez Messaging Me, à un prix tout compris. Votre agent IA consomme un crédit prépayé, rechargeable dès 5&nbsp;€.',
      tarifs: 'Toutes les offres',
    },
    faq: {
      titre: 'Questions fréquentes',
      questions: [
        { id: 'faq-prix', q: 'Combien coûte la relance des paniers abandonnés ?', r: `0&nbsp;€ d’abonnement avec l’offre Free. Meta facture chaque message envoyé à votre boutique, sans supplément de notre part ; avec la ligne de crédit (formule Pro ou Business), vous les prépayez chez Messaging Me, à un prix tout compris. Il vous faut un numéro relié par Meta (le vôtre, ou un numéro fourni à ${numero} par mois), et votre agent IA consomme un crédit prépayé.` },
        { id: 'faq-app', q: 'Faut-il installer une app de l’App Store de Shopify ?', r: 'Non. L’app se crée dans votre propre organisation Shopify, sans validation de Shopify : Claude la crée pour vous, ou la console vous guide en cinq minutes. Vous n’avez qu’à cliquer « Installer ».' },
        { id: 'faq-reponse', q: 'Qui répond quand le client répond à la relance ?', r: 'Celui que vous avez choisi : votre agent IA, avec ce qu’il sait de votre boutique, ou votre équipe. Sans la réponse, l’agent vous passe la main.' },
        { id: 'faq-promotion', q: 'Puis-je envoyer une promotion à mes clients ?', r: 'Oui, avec la formule Pro, depuis la console ou Claude Code : vous choisissez vos clients par segment (importé de Shopify ou créé ici), par étiquette, ou par leurs commandes (combien, pour quel montant, la dernière quand), vous voyez qui recevra la campagne, et rien ne part sans votre oui. Seuls ceux qui ont accepté WhatsApp la reçoivent, et un STOP est toujours respecté. En formule Free, vous envoyez un message à un client à la fois.' },
        { id: 'faq-segments', q: 'Puis-je reprendre mes segments Shopify ?', r: 'Oui, en formule Pro : vous choisissez les segments de votre boutique à suivre, 20 au plus, et leurs membres se relisent chaque jour. Vous les ciblez dans vos campagnes, seuls ou avec vos propres critères (commandes, dépense, produits, collections), et vous enregistrez le tout sous un nom.' },
        { id: 'faq-chiffre', q: 'Comment savoir ce que WhatsApp me rapporte ?', r: 'Dès l’offre Free, en le demandant à Claude Code : le chiffre d’affaires des commandes payées dans les 5&nbsp;jours après un message WhatsApp, source par source (relance de panier, campagne, agent IA), dont la part prouvée (le panier relancé lui-même payé, ou une visite venue d’un lien WhatsApp), et vos paniers relancés et récupérés. En formule Pro, la console met en face le coût de vos messages et votre ROI.' },
        { id: 'faq-repondre', q: 'Puis-je répondre moi-même à mes clients ?', r: 'Oui. En formule Pro, vous et votre équipe répondez depuis l’Inbox de la console, et vous reprenez la main sur votre agent IA quand vous le voulez. En formule Free, vous le demandez à Claude : il vous montre qui vous a écrit, et vous répondez dans les 24&nbsp;heures qui suivent leur message.' },
        { id: 'faq-numero', q: 'Quel numéro WhatsApp utiliser ?', r: `Celui que le guide ci-dessus vous donne, en quelques questions. Les messages de votre boutique partent d’un numéro API, relié par Meta : votre numéro libre, un numéro fourni à ${numero} par mois (inclus en formule Pro), ou le numéro de votre application WhatsApp Business, que vous gardez. Pas de compte Meta Business ? La fenêtre de Meta le crée en chemin.` },
        { id: 'faq-stop', q: 'Que devient le client qui répond STOP ?', r: 'Il ne reçoit plus rien de votre boutique. La relance proposée le dit en bas : « Répondez STOP pour ne plus recevoir ces messages ».' },
      ],
    },
    appel: {
      titre: 'Augmentez vos ventes sur WhatsApp, dès aujourd’hui.',
      texte: '0&nbsp;€ d’abonnement avec l’offre Free, sans limite de durée.',
    },
  };
};

const en = (): TexteBoutique => {
  const numero = euros(PRIX_NUMERO_AFFICHE_HT_CENTIMES, 'en');
  return {
    titre: 'Shopify stores: grow your sales on WhatsApp · Messaging Me',
    description: `Your Shopify store on WhatsApp: checkout reminders, order confirmation and tracking, an AI agent on your catalog. Free at €0, Pro at ${euros(PRIX_PRO_HT_CENTIMES.mois, 'en')} a month.`,
    menu: 'Recover checkouts on WhatsApp',
    icone: 'i-cart',
    surtitre: 'Shopify stores',
    h1: ['Grow your sales', 'on your Shopify store.'],
    chapeau: 'Your customers get on WhatsApp the reminder for their checkout, the confirmation of their order and its tracking, and your AI agent answers their questions about your products.',
    demarrer: 'Get started',
    demo: '15-min demo',
    compat: 'Connects to your store',
    telephone: {
      aria: 'Example: a checkout reminder on WhatsApp, the customer’s question, the AI agent’s answer, then the order confirmation',
      boutique: 'Your store', compte: 'Business account', jour: 'Today',
      bulles: [
        { texte: 'Hello Camille, you left items in your cart. It is waiting for you: pick it up in one click.', heure: '18:04', pied: 'Reply STOP to stop these messages', bouton: 'Back to my cart' },
        { texte: 'Is shipping free?', heure: '18:11', envoye: true },
        { texte: 'Yes, from €50, delivered within 48 hours.', heure: '18:11' },
        { texte: 'Great, I’m ordering!', heure: '18:12', envoye: true },
        { texte: 'Thank you for your order #1002 of €64.00!', heure: '18:14' },
      ],
    },
    ventes: {
      surtitre: 'What we do',
      titre: ['Everything that sells,', 'on WhatsApp.'],
      cartes: [
        { titre: 'The abandoned checkout', texte: 'A reminder on WhatsApp at the delay you choose, with the button that reopens the checkout. Nothing goes out if the customer ordered in the meantime.', icone: 'i-cart' },
        { titre: 'The paid order', texte: 'The confirmation, with the order number, its total and its link.', icone: 'i-wallet' },
        { titre: 'The shipped order', texte: 'The shipping notice, with the parcel’s tracking link.', icone: 'i-package' },
        { titre: 'An AI agent that knows your catalog', texte: 'It answers when a customer writes, from your products, your delivery times and your returns. Without the answer, it hands over to you.', icone: 'i-lightning' },
        { titre: 'The WhatsApp bubble on your store', texte: 'Your visitors write to you in one click from your store, and your AI agent answers them.', icone: 'i-whatsapp' },
        { titre: 'Your promotions, to the right customers', texte: 'A campaign to the customers picked by their orders (“two orders in 90 days”, “over €200 spent”) who accepted WhatsApp. It goes out once you say yes.', icone: 'i-broadcast', pro: true },
        { titre: 'Your subscribed customers', texte: 'The import of your Shopify customers subscribed to your marketing who have a phone number. A STOP is always respected.', icone: 'i-user' },
        { titre: 'What WhatsApp brings you', texte: 'The revenue from orders paid after a WhatsApp message, source by source: checkout reminder, campaign, AI agent.', icone: 'i-chart-line-up' },
      ],
    },
    segments: {
      surtitre: 'Your segments',
      titre: ['Your Shopify customers,', 'in segments ready to target.'],
      texte: 'Import the segments you built in Shopify, or create your own from orders. Saved under a name, they are recalculated at each campaign: a new customer who meets the criteria joins on their own.',
      importes: {
        titre: 'Imported from Shopify',
        liste: [
          'Your Shopify segments, up to 20 followed, read again every day',
          'Your customers’ tags: VIP, wholesale…',
          'Your past orders, up to 24 months',
        ],
      },
      crees: {
        titre: 'Created here, in a few clicks',
        liste: [
          'Two orders in 90 days',
          'Over €200 spent',
          'Nothing ordered for 6 months',
          'Bought the serum, not the cream',
          'Last serum 60 to 120 days ago',
          'Bought in the Summer collection',
          'Wrote without ordering',
          'Clicked without ordering',
        ],
      },
      note: 'Your segments target your campaigns, in the console as in Claude Code.',
      capture: 'The console’s mini CRM, Shopify panel: the customers with at least 2 paid orders over the last 90 days',
    },
    mcp: {
      surtitre: 'With Claude Code',
      titre: ['All your Shopify integrations,', 'run through MCP in Claude Code.'],
      texte: 'Our MCP server connects to Claude Code: you ask, Claude connects your store, sets your messages, prepares your promotions and reads your sales.',
      exemples: [
        'Connect my Shopify store to WhatsApp.',
        'Send the checkout reminder two hours after it is abandoned.',
        'How much did WhatsApp bring me this month?',
        'Prepare a promotion for customers who ordered twice in 90 days.',
      ],
      doc: 'All the MCP server’s tools',
      film: {
        nom: 'cas-shopify',
        texte: 'You ask Claude Code: it connects your WhatsApp number, creates the app in your Shopify organization, submits your three ready-written messages to Meta and has your AI agent read your website. Then your customer gets the reminder, asks their question and orders.',
        aria: 'Film: a Shopify store and its WhatsApp connected from Claude Code, then a checkout reminder, the AI agent’s answer and the order',
        duree: 'PT41S', publie: '2026-10-28T23:00:00+01:00',
      },
    },
    csm: {
      surtitre: 'In the console',
      titre: ['Your virtual CSM sets everything up', 'with you.'],
      texte: 'Say what you want for your store: it suggests, opens the right screen, circles where to click, and nothing goes out without your approval. From the Solo plan up.',
      phrases: ['“Remind the customers who leave their cart.”', '“Tell my customers when their parcel ships.”', '“Prepare a campaign for everyone who ordered this month.”'],
      lien: 'See the virtual CSM in action',
    },
    commencer: {
      surtitre: 'Getting started',
      titre: ['How to get started?', 'Two options.'],
      dedans: 'What’s included',
      solutions: [
        {
          numero: 'Option 1', nom: 'Free', prix: '€0', detail: 'free, with no time limit', offre: 'free',
          liste: [
            'Your three Shopify messages: the checkout reminder, the order confirmation, the shipping notice',
            'The import of your subscribed customers',
            'Your AI agent, which answers about your catalog, using your prepaid AI credit',
            'The WhatsApp bubble on your store, with the “Powered by Messaging Me” line',
            'What WhatsApp brings you, and a message to one customer at a time',
            `${milliers(limite('base', 'contacts'), 'en')} contacts (each new store customer counts as one, and so does each person who writes to you), ${milliers(limite('base', 'envoisModelesMois'), 'en')} templates sent a month`,
            `Your number connected through Meta, or a provided number at ${numero} a month`,
            'Everything is run from Claude Code: the console comes with Pro',
          ],
        },
        {
          numero: 'Option 2', nom: 'Pro', prix: euros(PRIX_PRO_HT_CENTIMES.mois, 'en'), detail: `a month, a ${ESSAI_PRO_JOURS}-day trial the first time`, offre: 'pro',
          intro: 'Everything Free does, and:',
          liste: [
            'Your segments: Shopify’s, and your own by orders, spend, products or collections, saved under a name',
            'Your promotions as campaigns, to these segments',
            'The console: your team’s Inbox and your store’s card',
            'Your ROI: each campaign’s revenue against its cost, and your AI agent’s work in figures',
            'The WhatsApp bubble without the “Powered by Messaging Me” line',
            'A provided number, included',
            `Unlimited sends, ${milliers(limite('pro', 'contacts'), 'en')} contacts, including those who write to you, ${limite('pro', 'utilisateurs')} users`,
          ],
        },
      ],
      note: 'Meta bills each message directly to your store; with the credit line (Pro or Business plan), you prepay them at Messaging Me, at an all-inclusive price. Your AI agent uses prepaid credit, rechargeable from €5.',
      tarifs: 'All plans',
    },
    faq: {
      titre: 'Frequently asked questions',
      questions: [
        { id: 'faq-prix', q: 'How much does the abandoned checkout reminder cost?', r: `€0 a month with the Free plan. Meta bills each message sent to your store, with no surcharge from us; with the credit line (Pro or Business plan), you prepay them at Messaging Me, at an all-inclusive price. You need a number connected through Meta (yours, or a provided number at ${numero} a month), and your AI agent uses prepaid credit.` },
        { id: 'faq-app', q: 'Do I need to install an app from the Shopify App Store?', r: 'No. The app is created in your own Shopify organization, with no Shopify review: Claude creates it for you, or the console walks you through it in five minutes. All you have to do is click “Install”.' },
        { id: 'faq-reponse', q: 'Who answers when the customer replies to the reminder?', r: 'The one you chose: your AI agent, with what it knows about your store, or your team. Without the answer, the agent hands over to you.' },
        { id: 'faq-promotion', q: 'Can I send a promotion to my customers?', r: 'Yes, with the Pro plan, from the console or Claude Code: you pick your customers by segment (imported from Shopify or created here), by tag, or by their orders (how many, for how much, the last one when), you see who will receive the campaign, and nothing goes out without your yes. Only those who accepted WhatsApp receive it, and a STOP is always respected. With the Free plan, you send a message to one customer at a time.' },
        { id: 'faq-segments', q: 'Can I use my Shopify segments?', r: 'Yes, with the Pro plan: you choose the segments of your store to follow, up to 20, and their members are read again every day. You target them in your campaigns, alone or with your own criteria (orders, spend, products, collections), and you save the whole under a name.' },
        { id: 'faq-chiffre', q: 'How do I know what WhatsApp brings me?', r: 'From the Free plan, by asking Claude Code: the revenue from orders paid within 5 days after a WhatsApp message, source by source (checkout reminder, campaign, AI agent), with its proven part (the reminded checkout itself paid, or a visit from a WhatsApp link), and your checkouts reminded and recovered. With Pro, the console sets the cost of your messages and your ROI against it.' },
        { id: 'faq-repondre', q: 'Can I reply to my customers myself?', r: 'Yes. With Pro, you and your team reply from the console’s Inbox, and you take over from your AI agent whenever you want. With Free, you ask Claude: it shows you who wrote to you, and you reply within 24 hours of their message.' },
        { id: 'faq-numero', q: 'Which WhatsApp number should I use?', r: `The one the guide above gives you, in a few questions. Your store’s messages go out from an API number, connected through Meta: your available number, a provided number at ${numero} a month (included in Pro), or the number of your WhatsApp Business app, which you keep. No Meta Business account? Meta’s window creates it along the way.` },
        { id: 'faq-stop', q: 'What happens to a customer who replies STOP?', r: 'They no longer receive anything from your store. The proposed reminder tells them so at the bottom.' },
      ],
    },
    appel: {
      titre: 'Grow your sales on WhatsApp, starting today.',
      texte: '€0 a month with the Free plan, with no time limit.',
    },
  };
};

export const TEXTES_BOUTIQUES: Readonly<Record<string, Readonly<Record<Langue, TexteBoutique>>>> = {
  shopify: { fr: fr(), en: en() },
};
