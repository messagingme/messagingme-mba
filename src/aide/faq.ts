/**
 * LA FAQ DE MESSAGING ME (lot 10) : UNE source, en français et en anglais. `npm run plugin:generer` l'écrit dans la skill
 * `faq` du plugin Claude Code (`plugin/skills/faq/SKILL.md`) et dans le bloc FAQ des deux pages développeurs de la
 * vitrine ; `tests/plugin-faq.test.ts` refait les sorties et exige l'égalité au caractère près. Le centre d'aide de la
 * vitrine la reprend (`npm run vitrine:aide`), et le CSM de la console la lit à la demande (`lire_faq`, parité des deux
 * CSM, lot 2) : d'où sa place dans `src/`, que l'image embarque, depuis `scripts/plugin/` (2026-12-17).
 *
 * 🔴 CHAQUE RÉPONSE NOMME SA SOURCE (`source`), relue au moment de l'écrire. Les chiffres de nos offres viennent du code,
 * jamais recopiés. Les tarifs de Meta ne portent AUCUN chiffre (décision du lot 17) : ils changent plusieurs fois par an,
 * et notre fiche produit (`brain/MESSAGINGME.md`, § tarifs) est la seule référence avant d'en écrire un mot.
 */
import { DROITS, PRIX_SIEGE_BUSINESS_HT_CENTIMES, PRIX_SIEGE_HT_CENTIMES, PRIX_SOLO_HT_CENTIMES } from '../offres/offres';
import { PRIX_NUMERO_HT_CENTIMES } from '../stripe/abonnement';
import { ETAPES_CARTE_META, PREREQUIS_META, WHATSAPP_ORDINAIRE } from '../../web/lib/partage/etapes-meta';
import { AIDE_GARDER_APPLICATION, AIDE_NUMERO_FOURNI, VITRINE_AIDE, type AdresseAide } from '../../web/lib/partage/aide-connexion';
import { NOMS_DU_RECAPITULATIF } from '../mcp/outils-campagnes';
import { PLAFOND_MOIS_DES_LE } from '../auth/plafond-mois';

export interface EntreeFaq {
  /** L'ancre, stable : la vitrine et la skill la portent. */
  id: string;
  question: { fr: string; en: string };
  reponse: { fr: string; en: string };
  /** Ce qui fait foi pour la réponse : un fichier du dépôt, une fiche d'aide, la fiche produit. */
  source: string;
}

const prix = (centimes: number, langue: 'fr' | 'en'): string => {
  const e = (centimes / 100).toFixed(2);
  return langue === 'fr' ? `${e.replace('.', ',')} €` : `€${e}`;
};
const NUMERO_FR = `${prix(PRIX_NUMERO_HT_CENTIMES, 'fr')} par mois`;
const NUMERO_EN = `${prix(PRIX_NUMERO_HT_CENTIMES, 'en')} a month`;
const nombre = (n: number, langue: 'fr' | 'en'): string =>
  langue === 'fr' ? n.toLocaleString('fr-FR').replace(/\u202f/g, ' ') : n.toLocaleString('en-US');
/** Les modèles par mois d'une offre, dits depuis `DROITS` : `null` (sans limite) se dit, il ne devient jamais « 0 ». */
const modeles = (limite: number | null, langue: 'fr' | 'en'): string => limite === null
  ? (langue === 'fr' ? 'illimités' : 'unlimited')
  : (langue === 'fr' ? `${nombre(limite, 'fr')} modèles par mois` : `${nombre(limite, 'en')} templates a month`);
const UTILISATEURS_FREE = DROITS.base.limites.utilisateurs;
const UTILISATEURS_PRO = DROITS.pro.limites.utilisateurs;
const CONTACTS_FREE = DROITS.base.limites.contacts!;
/** Les contacts du Pro, ceux qui écrivent compris depuis le 2026-11-13 (toutes les offres depuis le 2026-11-25). */
const CONTACTS_PRO = DROITS.pro.limites.contacts!;
/** Le Solo (en vente depuis le 2026-12-16) : ses contacts et son prix au mois, en euros entiers. */
const CONTACTS_SOLO = DROITS.solo.limites.contacts!;
const SOLO_MOIS = PRIX_SOLO_HT_CENTIMES.mois / 100;
/** Le prix d'un utilisateur en plus du Pro, au mois (livraison 7), en euros entiers. */
const SIEGE_MOIS = PRIX_SIEGE_HT_CENTIMES.mois / 100;
/** Les utilisateurs inclus dans le Business, et le prix d'un de plus au mois (spec Business), en euros entiers. */
const UTILISATEURS_BUSINESS = DROITS.business.limites.utilisateurs;
const SIEGE_BUSINESS_MOIS = PRIX_SIEGE_BUSINESS_HT_CENTIMES.mois / 100;
const INCLUS_FR = DROITS.pro.limites.numeroInclus ? ', inclus en formule Pro' : '';
const INCLUS_EN = DROITS.pro.limites.numeroInclus ? ', included in Pro' : '';
/** Pendant l'essai du Pro, le numéro fourni se paie, puis se déduit du premier mois (lot 2 du 2026-11-17). */
const ESSAI_FR = DROITS.pro.limites.numeroInclus
  ? ` Pendant l’essai de la formule Pro, il se paie ${prix(PRIX_NUMERO_HT_CENTIMES, 'fr')}, déduits de votre première facture de formule Pro, et non remboursés si vous ne la gardez pas au bout de l’essai.` : '';
const ESSAI_EN = DROITS.pro.limites.numeroInclus
  ? ` During the Pro trial, it costs ${prix(PRIX_NUMERO_HT_CENTIMES, 'en')}, deducted from your first Pro plan invoice, and not refunded if you do not keep it at the end of the trial.` : '';
/**
 * Les plafonds d'appels à l'API et au MCP, par heure et par jour (plan du 2026-12-27), lus dans la grille : ceux de la Free
 * et du Solo, l'heure du Pro, qui n'a de plafond ni par jour ni par mois, et le jour où celui du mois commence à s'appliquer.
 */
const APPELS = {
  free: { heure: DROITS.base.limites.appelsHeure!, jour: DROITS.base.limites.appelsJour!, mois: DROITS.base.limites.appelsMois! },
  solo: { heure: DROITS.solo.limites.appelsHeure!, jour: DROITS.solo.limites.appelsJour!, mois: DROITS.solo.limites.appelsMois! },
  proHeure: DROITS.pro.limites.appelsHeure!,
};
const jourDuPlafondDuMois = (langue: 'fr' | 'en'): string => new Date(`${PLAFOND_MOIS_DES_LE}T12:00:00Z`)
  .toLocaleDateString(langue === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
  .replace(/^1 /, langue === 'fr' ? '1er ' : '1 ');
/** La grille officielle de Meta : la FAQ la cite, les pages du centre composées de sources en font un bouton. */
export const GRILLE_META = 'https://developers.facebook.com/docs/whatsapp/pricing';
/** Les pays que Meta exclut de sa plateforme, à la section « Country restrictions » de sa page support. */
const PAYS_EXCLUS_META = 'https://developers.facebook.com/documentation/business-messaging/whatsapp/support';
/** Les étapes chez Meta, de la même source que la console et que Claude (`web/lib/partage/etapes-meta.ts`). */
const enUnBloc = (etapes: ReadonlyArray<{ fr: string; en: string }>, langue: 'fr' | 'en'): string =>
  etapes.map((e, i) => `${i + 1}) ${e[langue]}`).join('\n');

/**
 * Une réponse porte deux marques de mise en page, rendues par `scripts/plugin/generer.ts` : `\n` va à la ligne, `**…**`
 * met en gras. Une page qui reprend la réponse en texte simple (le centre d'aide) passe par ici.
 */
/** La page d'aide « Connecter mon numéro WhatsApp », qui porte sa vidéo. */
const AIDE_CONNECTER_NUMERO: AdresseAide = {
  fr: `${VITRINE_AIDE}/aide/connecter-mon-numero-whatsapp/`,
  en: `${VITRINE_AIDE}/en/help/connect-my-whatsapp-number/`,
};
/** La page d'aide « Changer le nom et la photo de mon numéro WhatsApp », qui porte les captures du Business Manager. */
const AIDE_NOM_ET_PHOTO: AdresseAide = {
  fr: `${VITRINE_AIDE}/aide/changer-le-nom-et-la-photo-de-mon-numero/`,
  en: `${VITRINE_AIDE}/en/help/change-my-number-name-and-photo/`,
};
/**
 * Le lien d'une vidéo, ou d'un guide en captures, du centre d'aide, pour la FAQ de la vitrine. La skill du plugin l'ôte
 * (`SANS_VIDEO`) : Claude reçoit ces pages par les champs `aide` de `get_setup_state`, et aucune adresse du centre n'est
 * tapée dans le plugin (`tests/aide-connexion-adresses.test.ts`).
 */
const video = (a: AdresseAide, langue: 'fr' | 'en', duree = ''): string =>
  langue === 'fr' ? ` Le parcours en vidéo${duree} : ${a.fr}` : ` The path in a video${duree}: ${a.en}`;
const guide = (a: AdresseAide, langue: 'fr' | 'en'): string =>
  langue === 'fr' ? ` Le guide avec les captures : ${a.fr}` : ` The guide with screenshots: ${a.en}`;
export const SANS_VIDEO = new RegExp(
  ` (?:Le parcours en vidéo|The path in a video|Le guide avec les captures|The guide with screenshots)[^:]*: ${VITRINE_AIDE.replace(/\./g, '\\.')}\\S+`,
  'g',
);

export const texteBrut =(t: string): string => t.replace(/\*\*/g, '').replace(/\n+/g, ' ');

/** La fin de la dernière condition chez Meta (`PREREQUIS_META`), que la FAQ remplace par sa phrase en gras. */
export const FIN_DES_PREREQUIS = { fr: 'Sans numéro, nous vous en fournissons un.', en: 'No number? We provide one.' } as const;

/**
 * Retire une fin de phrase attendue ; sans elle, rend le texte tel quel. 🔴 Jamais d'exception : la FAQ se charge au
 * démarrage de l'API (le CSM de la console la lit, `src/csm/console/pas.ts`), et une étape réécrite ailleurs ne doit pas
 * l'empêcher de démarrer. C'est `tests/plugin-faq.test.ts` qui exige la fin, dans les deux langues.
 */
const sansFin = (t: string, fin: string): string => (t.endsWith(fin) ? t.slice(0, -fin.length).trimEnd() : t);
/** Les conditions chez Meta, une par ligne ; le numéro fourni, en gras à la fin, pour qu'on le voie avant tout. */
const prerequisMeta = (langue: 'fr' | 'en'): string => {
  const fin = FIN_DES_PREREQUIS[langue];
  const etapes = PREREQUIS_META.map((e, i) => (i === PREREQUIS_META.length - 1 ? { ...e, [langue]: sansFin(e[langue], fin) } : e));
  const gras = { fr: '**Vous n’avez pas de numéro ? Nous vous en fournissons un !**', en: '**No number? We provide one!**' }[langue];
  return `${enUnBloc(etapes, langue)}\n${gras}`;
};

export const FAQ: readonly EntreeFaq[] = [
  {
    id: 'api-officielle',
    question: { fr: 'C’est l’API officielle de WhatsApp ?', en: 'Is this the official WhatsApp API?' },
    reponse: {
      fr: 'Oui : la WhatsApp Business Platform de Meta. Messaging Me est Tech Provider de Meta, et le compte WhatsApp Business est dans votre compte Meta Business (l’ancien Business Manager) et reste à vous. Pas encore de compte Meta Business ? La fenêtre de Meta vous le fait créer en chemin.',
      en: 'Yes: Meta’s WhatsApp Business Platform. Messaging Me is a Meta Tech Provider, and the WhatsApp Business account lives in your Meta Business account (formerly Business Manager) and stays yours. No Meta Business account yet? Meta’s window has you create it along the way.',
    },
    source: 'src/http/embedded-signup.ts (connexion par l’Embedded Signup de Meta) ; l’arbre du numéro de Julien du 2026-10-30, sans voie par QR code (scripts/vitrine/tunnel-textes.ts) ; brain/MESSAGINGME.md',
  },
  {
    id: 'application-whatsapp-business',
    question: { fr: 'Je n’ai pas de compte Meta Business : je peux quand même ?', en: 'I have no Meta Business account: can I still use it?' },
    reponse: {
      // L'application ou l'API, au choix (Julien, 2026-11-17, lot 4), quand l'application n'a pas de numéro, qu'on ne
      // veut pas le sien (un 2e compte, deux au plus par application) ou qu'on ne l'a pas (la choisir, c'est l'installer
      // d'abord) : l'application reçoit le nôtre ou un numéro à soi, puis se garde ; l'API relie son numéro, ou le nôtre.
      // Un numéro qui sert dans WhatsApp, l'application ordinaire, passe d'abord par WhatsApp Business.
      fr: 'Oui. La fenêtre de Meta vous fait créer votre compte Meta Business en chemin, avec votre profil Facebook (le nom de votre entreprise, une adresse e-mail, le pays et le site), puis vous propose un moyen de paiement. Vous avez déjà l’application WhatsApp Business ? Gardez-la : son numéro envoie aussi depuis Messaging Me, et vous répondez toujours depuis votre téléphone. Pas de numéro dans l’application, ou vous préférez ne pas utiliser le sien ? Mettez-y un numéro à vous, ou celui que nous vous fournissons (une application WhatsApp Business porte deux comptes au plus), puis gardez-la de la même façon ; ou passez directement par l’API officielle, avec votre numéro ou le nôtre. Vous n’avez pas l’application ? Vous n’en avez pas besoin : la fenêtre de Meta relie à l’API officielle votre numéro libre ou, sans numéro, celui que nous vous fournissons. Pour répondre aussi depuis votre téléphone, installez d’abord WhatsApp Business : elle est gratuite. Le code de vérification d’un numéro fourni s’affiche sur la page de Messaging Me. '
        + `${WHATSAPP_ORDINAIRE.fr} Puis gardez WhatsApp Business de la même façon.`,
      en: 'Yes. Meta’s window has you create your Meta Business account along the way, with your Facebook profile (your business name, an email address, the country and the website), then offers a payment method. Already have the WhatsApp Business app? Keep it: its number also sends from Messaging Me, and you still reply from your phone. No number in the app, or you would rather not use the one it has? Put a number of yours in it, or the one we provide (a WhatsApp Business app holds two accounts at most), then keep the app the same way; or go directly through the official API, with your number or ours. No app? You do not need it: Meta’s window connects your available number to the official API or, without a number, the one we provide. To also reply from your phone, first install WhatsApp Business: it is free. A provided number’s verification code shows on the Messaging Me page. '
        + `${WHATSAPP_ORDINAIRE.en} Then keep WhatsApp Business the same way.`,
    },
    source: 'l’arbre du numéro de Julien du 2026-10-30, sa 4e question du 2026-10-31, sa révision du 2026-11-12, celle du 2026-11-17 (lot 3), un numéro mis dans l’application qu’on garde, et le lot 4 du même jour, « Comment voulez-vous utiliser WhatsApp ? » : l’application (à installer d’abord quand on ne l’a pas, deux comptes au plus) ou l’API (scripts/vitrine/tunnel-textes.ts, repris par web/lib/questions-numero.ts, QUESTION_DEPLOIEMENT et DEPLOIEMENT_SECOND) ; web/lib/partage/etapes-meta.ts (la fenêtre de Meta crée le portefeuille, essai 161)',
  },
  {
    id: 'api-ou-application',
    question: { fr: 'Quel numéro WhatsApp prendre ?', en: 'Which WhatsApp number should I use?' },
    reponse: {
      fr: `Votre numéro passe par l’API officielle de WhatsApp, relié par Meta. Il vous permet d’écrire en premier à vos clients (confirmations, rappels, campagnes, messages Shopify) avec des modèles (« templates » en anglais), que Meta valide puis vous facture. Trois cas.\n1) Un numéro qui ne sert dans aucune application WhatsApp : il devient votre numéro API.\n2) Le numéro de votre application WhatsApp Business : vous le gardez dans l’application de votre téléphone, et il envoie aussi depuis Messaging Me. ${WHATSAPP_ORDINAIRE.fr}\n3) Pas de numéro : nous vous en fournissons un (${NUMERO_FR}${INCLUS_FR}), relié par la fenêtre de Meta ou, si vous choisissez l’application WhatsApp Business, mis dans l’application, que vous gardez alors de la même façon.\nAu moment de connecter le numéro, la page de connexion vous pose quelques questions et vous mène au bon cas.`,
      en: `Your number goes through the official WhatsApp API, connected through Meta. It lets you write first to your customers (confirmations, reminders, campaigns, Shopify messages) with templates, which Meta approves and then bills you for. Three cases.\n1) A number used in no WhatsApp app: it becomes your API number.\n2) The number of your WhatsApp Business app: you keep it in the app on your phone, and it also sends from Messaging Me. ${WHATSAPP_ORDINAIRE.en}\n3) No number: we provide one (${NUMERO_EN}${INCLUS_EN}), connected through Meta’s window or, if you choose the WhatsApp Business app, put in the app, which you then keep the same way.\nWhen you connect the number, the connection page asks you a few questions and leads you to the right case.`,
    },
    source: 'l’arbre du numéro de Julien du 2026-10-30, sa question du paiement du 2026-11-06, sa révision du 2026-11-12, celle du 2026-11-17 (lot 3), le numéro fourni de nouveau mis dans l’application, et le lot 4 du même jour, l’application ou l’API au choix, « Comment voulez-vous utiliser WhatsApp ? » (scripts/vitrine/tunnel-textes.ts), repris par la page de connexion, console et lien d’une IA (web/lib/questions-numero.ts) ; src/stripe/abonnement.ts ; réécrite le 2026-11-13 à la demande de Julien : elle répond à la question posée, le paiement vit dans `ce-que-meta-facture`',
  },
  {
    id: 'compte-meta',
    question: { fr: 'Que faut-il chez Meta avant de commencer ?', en: 'What do I need at Meta before I start?' },
    reponse: { fr: prerequisMeta('fr'), en: prerequisMeta('en') },
    source: 'web/lib/partage/etapes-meta.ts (doc Embedded Signup de Meta, aide « Créer un portefeuille business », relues le 2026-10-13)',
  },
  {
    id: 'nom-affiche',
    question: { fr: 'Mon nom ou ma photo ne s’affiche pas sur WhatsApp.', en: 'My name or photo does not show on WhatsApp.' },
    reponse: {
      fr: 'C’est le nom d’affichage de votre numéro chez Meta, distinct du nom de votre espace. Où le changer dépend de votre numéro.\n'
        + '**Vous gardez l’application WhatsApp Business ?** Le nom et la photo ne se changent ni dans le Business Manager, ni dans Messaging Me : Meta les laisse à l’application. Changez-les dans son profil d’entreprise, sur votre téléphone.\n'
        + '**Votre numéro est relié directement à l’API, sans l’application ?** Le nom et la photo se changent dans votre Business Manager :\n'
        + '1) Ouvrez le Gestionnaire WhatsApp : https://business.facebook.com/wa/manage/home/ (ou le menu ≡ en bas à gauche, « Tous les outils », puis « Gestionnaire WhatsApp »).\n'
        + '2) Cliquez sur votre numéro, sous votre compte WhatsApp (ou « Outils du compte », puis « Numéros de téléphone »).\n'
        + '3) Onglet « Profil » : « Modifier » sous « Nom d’affichage » pour le nom, le bouton sous « Photo de profil » pour la photo.\n'
        + 'Meta relit chaque nouveau nom (dix changements au plus par période de 30 jours) : pendant la relecture, ou après un refus, WhatsApp peut afficher le numéro à la place.\n'
        + `**Nom approuvé ? Écrivez-nous** : Meta demande de réenregistrer le numéro dans les 14 jours pour que le nouveau nom s’affiche.${guide(AIDE_NOM_ET_PHOTO, 'fr')}`,
      en: 'That is your number’s display name at Meta, separate from your workspace name. Where to change it depends on your number.\n'
        + '**Do you keep the WhatsApp Business app?** The name and photo can be changed neither in Business Manager nor in Messaging Me: Meta leaves them to the app. Change them in its business profile, on your phone.\n'
        + '**Is your number connected directly to the API, without the app?** The name and photo are changed in your Business Manager:\n'
        + '1) Open WhatsApp Manager: https://business.facebook.com/wa/manage/home/ (or the ≡ menu at the bottom left, “All tools”, then “WhatsApp Manager”).\n'
        + '2) Click your number, under your WhatsApp account (or “Account tools”, then “Phone numbers”).\n'
        + '3) “Profile” tab: “Edit” under “Display name” for the name, the button under “Profile picture” for the photo.\n'
        + 'Meta reviews every new name (ten changes at most per 30-day period): during the review, or after a rejection, WhatsApp may show the number instead.\n'
        + `**Name approved? Write to us**: Meta requires the number to be re-registered within 14 days for the new name to show.${guide(AIDE_NOM_ET_PHOTO, 'en')}`,
    },
    source: 'la page « Display names » de la documentation WhatsApp de Meta, relue le 2026-11-13 : chemin dans le Gestionnaire WhatsApp, dix changements par 30 jours, réenregistrement sous 14 jours après approbation ; la page « Onboard WhatsApp Business app users » de Meta, relue le 2026-11-17 : le profil d’entreprise (nom compris) reste à l’application, la Cloud API ne le prend pas en charge ; les captures du Business Manager de Julien du 2026-11-17 ; docs/aide/fiches/changer-le-nom-et-la-photo-de-mon-numero.md',
  },
  {
    id: 'fenetre-24-heures',
    question: { fr: 'Mon message n’est pas parti.', en: 'My message was not sent.' },
    reponse: {
      fr: 'Passé 24 heures sans message de la personne, seul un modèle approuvé par Meta peut partir : Claude le prépare (send_template_to_contact), et il part sur le clic d’un administrateur, sur la page dont Claude donne le lien. Dans les 24 heures qui suivent son dernier message, une réponse libre part tout de suite (reply_in_open_window). get_conversation dit si la fenêtre est ouverte.',
      en: 'After 24 hours without a message from the person, only a template approved by Meta can be sent: Claude prepares it (send_template_to_contact), and it goes out on an administrator’s click, on the page Claude links to. Within 24 hours of their last message, a free-form reply goes out right away (reply_in_open_window). get_conversation tells whether the window is open.',
    },
    source: 'docs/aide/fiches/la-fenetre-de-24-heures.md',
  },
  {
    id: 'ce-que-meta-facture',
    question: { fr: 'Pourquoi Meta me demande une carte, et que facture-t-il ?', en: 'Why does Meta ask for a card, and what does it charge?' },
    reponse: {
      fr: '**Avec la ligne de crédit Messaging Me, aucune carte chez Meta.** Vous la prépayez chez nous, depuis Claude avant de connecter le numéro, ou dans la console (Offre, onglet Ligne de crédit), avec la formule Pro ou Business (pas avec l’application WhatsApp Business), et vos messages WhatsApp se paient dessus.\n'
        + 'Meta facture sur le moyen de paiement de votre compte Meta Business, sauf avec la ligne de crédit : les modèles et, depuis le 1er octobre 2026, les réponses au-delà d’une franchise mensuelle, selon sa grille et le pays de la personne. Aucune formule, Free comprise, n’inclut ces frais.\n'
        + `Claude vous donne le tarif en vigueur d’un message livré en France, catégorie par catégorie, lu dans la grille de Meta (list_templates) ; pour un autre pays, la grille de Meta : ${GRILLE_META}.\n`
        + `Pour ajouter la carte :\n${enUnBloc(ETAPES_CARTE_META, 'fr')}`,
      en: '**With the Messaging Me credit line, no card at Meta.** You prepay it with us, from Claude before connecting the number, or in the console (Plan, Credit line tab), with the Pro or Business plan (not with the WhatsApp Business app), and your WhatsApp messages are paid from it.\n'
        + 'Meta bills the payment method of your Meta Business account, except with the credit line: the templates and, since October 1, 2026, the replies beyond a monthly allowance, according to its rate card and the person’s country. No plan, Free included, includes these fees.\n'
        + `Claude gives you the current price of a message delivered in France, category by category, read from Meta’s rate card (list_templates); for another country, Meta’s rate card: ${GRILLE_META}.\n`
        + `To add the card:\n${enUnBloc(ETAPES_CARTE_META, 'en')}`,
    },
    // Le Crédit WhatsApp et la franchise depuis le lot 4a-3 de l'aide à la connexion : la réponse disait « Meta facture
    // directement votre entreprise », « Messaging Me ne touche pas à ces frais » et toutes les réponses payantes, faux
    // avec le Crédit WhatsApp et contraire à `api-ou-application` (rouge de la relecture du lot 4a-2).
    source: 'brain/MESSAGINGME.md, § Pricing WhatsApp (fin de la fenêtre de service gratuite le 2026-10-01 ; franchise par numéro, page Pricing de Meta relue le 2026-10-29) ; web/lib/partage/etapes-meta.ts (aide Meta 488291839463771, relue le 2026-10-13) ; le prix lu dans la grille de Meta chargée dans /ops (src/mcp/prix-meta.ts, plan 2026-11-06)',
  },
  {
    id: 'plafonner-ce-que-meta-facture',
    question: { fr: 'Puis-je plafonner ce que Meta me facture chaque mois ?', en: 'Can I cap what Meta bills me each month?' },
    reponse: {
      fr: 'Oui, par un budget mensuel en euros hors taxes, pour un numéro payé par carte chez Meta (la ligne de crédit est déjà bornée par son solde). Claude le pose, pour un administrateur, même avant de connecter le numéro (set_message_budget), et le relit (get_message_budget). Chaque message que Meta facture est compté avant de partir, au tarif le plus élevé de Meta pour le pays du destinataire, lu sur son numéro : celui qui dépasserait le budget ne part pas (whatsapp_budget_reached), et une campagne s’arrête là. Le budget repart de zéro le 1er du mois, heure de Paris. Par l’API, PATCH /v1/message-budget, avec une clé qui ne peut que poser ou baisser le budget.\n'
        + 'Ses limites : il est hors taxes (4 € restent sous 5 € avec 19 % de TVA) ; les messages envoyés hors de Messaging Me ne sont ni arrêtés ni comptés, et ceux tapés dans l’application WhatsApp Business restent gratuits chez Meta ; une hausse de tarif de Meta pas encore chargée fausse le compte. Ce n’est pas une garantie sur la facture de Meta.',
      en: 'Yes, with a monthly budget in euros excluding VAT, for a number paid by card at Meta (the credit line is already capped by its balance). Claude sets it, for an administrator, even before the number is connected (set_message_budget), and reads it back (get_message_budget). Every message Meta charges for is counted before it leaves, at Meta’s highest rate for the recipient’s country, read from the phone number: one that would go over the budget is not sent (whatsapp_budget_reached), and a campaign stops there. The budget starts again from zero on the 1st of the month, Paris time. Through the API, PATCH /v1/message-budget, with a key that can only set or lower the budget.\n'
        + 'Its limits: it excludes VAT (€4 stays under €5 with 19% VAT); messages sent outside Messaging Me are neither stopped nor counted, and those typed in the WhatsApp Business app stay free at Meta; a Meta price change not yet loaded skews the count. It is not a guarantee on Meta’s invoice.',
    },
    source: 'src/budget-meta/ (la garde et le réglage) ; features.md, § Budget mensuel des messages WhatsApp ; docs/aide/fiches/en/garder-mon-application-whatsapp-business.md (les messages tapés dans l’application restent gratuits)',
  },
  {
    id: 'utility-ou-marketing',
    question: { fr: 'Utility ou marketing : qu’est-ce qui décide ?', en: 'Utility or marketing: what decides?' },
    reponse: {
      fr: 'L’objet du message, pas son ton. Utility : sans aucune promotion, et lié à ce que la personne a fait ou demandé (sa commande, son rendez-vous, son compte, son paiement, la confirmation de son inscription), factuel et précis. Marketing : tout le reste, une offre, un code promo, une nouveauté, une lettre d’information, une bienvenue qui présente l’entreprise, une relance de panier, une enquête générale ; un modèle qui mêle une information de commande et une promotion est marketing. Le marketing coûte plus cher : Claude vous dit la catégorie et son prix avant de soumettre un modèle. Un modèle déclaré utility qui ne l’est pas est approuvé en marketing par Meta, et un abus répété limite les modèles utility du compte.',
      en: 'What the message is for, not its tone. Utility: no promotion at all, and about something the person did or asked for (their order, booking, account, payment, the confirmation of their sign-up), factual and specific. Marketing: everything else, an offer, a promo code, something new, a newsletter, a welcome that presents the business, an abandoned cart reminder, a general survey; a template that mixes order information and a promotion is marketing. Marketing costs more: Claude tells you the category and its price before submitting a template. A template declared utility that is not is approved as marketing by Meta, and repeated misuse limits the account’s utility templates.',
    },
    source: 'les pages de Meta « Template categorization » et « new-template-guidelines », relues le 2026-11-06 ; src/aide/regles-whatsapp.ts (la skill regles-whatsapp)',
  },
  {
    id: 'modele-refuse',
    question: { fr: 'Mon modèle a été refusé.', en: 'My template was rejected.' },
    reponse: {
      fr: 'Claude lit le motif du refus (get_template_status), propose une version corrigée et la soumet de nouveau (create_template). Meta peut aussi changer la catégorie d’un modèle : list_templates montre celle qui s’applique.',
      en: 'Claude reads the rejection reason (get_template_status), suggests a corrected version and submits it again (create_template). Meta may also change a template’s category: list_templates shows the one that applies.',
    },
    source: 'docs/aide/fiches/faire-approuver-un-modele.md ; src/mcp/outils-modeles.ts',
  },
  {
    id: 'pdf-par-destinataire',
    question: { fr: 'Comment envoyer à chacun son propre PDF (bon, facture, devis) ?', en: 'How do I send each person their own PDF (booking form, invoice, quote)?' },
    reponse: {
      fr: 'Par un modèle à en-tête Document marqué « un document par destinataire » : Claude le crée ainsi (create_template) ou marque un modèle existant (set_template_per_recipient_document). Son PDF d’exemple ne part alors plus jamais. Chaque envoi porte le PDF de la personne, 5 Mo au plus : Claude le prépare avec son adresse (send_template_to_contact), le télécharge tout de suite, et il part au clic d’un administrateur ; votre site le donne par l’API (POST /v1/sends, recipients[0].document, un destinataire par appel). Une campagne, l’Inbox et un scénario refusent un tel modèle. Pour qu’un scénario envoie le PDF tout seul (la relance d’un devis), le modèle le lit sur la fiche du contact : un champ de type lien, choisi à la création du modèle, qui contient l’adresse de son PDF.',
      en: 'With a template with a Document header marked “one document per recipient”: Claude creates it that way (create_template) or marks an existing template (set_template_per_recipient_document). Its sample PDF is then never sent. Each send carries the person’s PDF, 5 MB at most: Claude prepares it with its address (send_template_to_contact), downloads it right away, and it goes out on an administrator’s click; your site gives it through the API (POST /v1/sends, recipients[0].document, one recipient per call). A campaign, the Inbox and a scenario refuse such a template. For a scenario to send the PDF on its own (a quote reminder), the template reads it on the contact record: a link field, chosen when the template is created, that holds the address of their PDF.',
    },
    source: 'docs/superpowers/plans/2026-12-18-pdf-par-destinataire-api.md ; docs/aide/fiches/faire-approuver-un-modele.md ; src/mcp/outils-modeles.ts ; src/api/envoi-public.ts (schemaDocument)',
  },
  {
    id: 'agent-muet',
    question: { fr: 'Mon agent IA ne répond plus.', en: 'My AI agent stopped answering.' },
    reponse: {
      fr: `Quatre causes. Le crédit IA est épuisé : get_credit, puis buy_credit. L’agent a été désactivé, ou n’est plus celui qui répond : get_setup_state le dit. Quelqu’un a répondu à la main, Claude compris (reply_in_open_window) : répondre prend la conversation, et l’agent se tait jusqu’à ce qu’elle lui revienne, d’elle-même après un délai sans nouvelle réponse, ou tout de suite : control_conversation la rend depuis Claude, ou « Rendre la main » dans l’Inbox de la console. Et en formule Free, un nouveau client qui écrit à un espace qui a déjà ses ${nombre(CONTACTS_FREE, 'fr')} contacts n’entre pas, donc l’agent ne lui répond pas : get_plan montre le compte.`,
      en: `Four causes. The AI credit is used up: get_credit, then buy_credit. The agent was deactivated, or is no longer the one answering: get_setup_state tells. Someone replied by hand, Claude included (reply_in_open_window): replying takes over the conversation, and the agent stays silent until it gets it back, on its own after a delay without a new reply, or right away: control_conversation hands it back from Claude, or “Hand back” in the console Inbox. And on Free, a new customer who writes to a workspace that already has its ${nombre(CONTACTS_FREE, 'en')} contacts does not get in, so the agent does not answer them: get_plan shows the count.`,
    },
    source: 'docs/aide/fiches/recharger-le-credit-ia.md ; docs/aide/fiches/repondre-dans-l-inbox.md (le délai, « Rendre la main ») ; src/mcp/outils.ts (reply_in_open_window prend le fil, control_conversation le rend) ; src/mcp/mise-en-service.ts',
  },
  {
    id: 'agent-actions',
    question: { fr: 'Mon agent IA peut-il agir dans mon application ?', en: 'Can my AI agent act in my application?' },
    reponse: {
      fr: 'Oui, par une action : set_agent_action la pose sur l’agent, avec une consigne (quand la déclencher, quoi dire au client ensuite) et ce qu’il recueille (un numéro de contrat, une date, un motif), tout facultatif. Quand le client fait la demande, l’agent lui répond ce que prévoit la consigne et continue, et votre application reçoit le webhook agent.action, une fois par jour au plus par contact et par action. Ce type est décoché par défaut : ajoutez-le à l’adresse qui sert déjà votre application (update_webhook_endpoint, ou la console, Developers > Webhooks sortants), ou créez-en une (create_webhook_endpoint). Sans application, une automation de la console peut partir de l’action.',
      en: 'Yes, through an action: set_agent_action adds it to the agent, with an instruction (when to trigger it, what to tell the customer next) and what it collects (a contract number, a date, a reason), all optional. When the customer makes the request, the agent answers what the instruction says and carries on, and your application receives the agent.action webhook, at most once a day per contact and per action. This type is unchecked by default: add it to the address that already serves your application (update_webhook_endpoint, or the console, Developers > Webhooks sortants), or create one (create_webhook_endpoint). Without an application, a console automation can start from the action.',
    },
    source: 'src/agent/actions.ts ; src/mcp/outils-agent.ts (set_agent_action) ; docs/superpowers/specs/2026-10-13-actions-agent-design.md',
  },
  {
    id: 'attendre-un-message',
    question: { fr: 'Comment mon IA sait-elle qu’un client a écrit ?', en: 'How does my AI know a customer wrote?' },
    reponse: {
      fr: 'Avec wait_for_messages : l’outil attend le prochain message reçu, 25 secondes au plus, et rend les nouveaux messages avec leur conversation et qui la tient déjà (un scénario ou un agent IA de l’espace, l’agent de Meta, l’équipe). Votre IA le rappelle avec le cursor rendu, tel quel : d’un appel au suivant, rien n’est perdu ni rendu deux fois. Une réponse vide est normale, elle rappelle. C’est ce qu’il faut à une IA sans serveur pour recevoir des webhooks. Une attente à la fois par accès. Pour répondre : reply_in_open_window. Si votre application a une adresse, les webhooks sortants (événement message.received) la préviennent sans attente.',
      en: 'With wait_for_messages: the tool waits for the next incoming message, 25 seconds at most, and returns the new messages with their conversation and who already handles it (a scenario or an AI agent of the workspace, Meta’s agent, the team). Your AI calls it again with the returned cursor, unchanged: from one call to the next, nothing is lost and nothing comes twice. An empty answer is normal, it calls again. It is what an AI without a server to receive webhooks needs. One wait at a time per access. To reply: reply_in_open_window. If your application has an address, outgoing webhooks (the message.received event) notify it without waiting.',
    },
    source: 'src/mcp/attente-messages.ts ; src/mcp/outils.ts (wait_for_messages) ; docs/superpowers/plans/2026-12-27-attente-des-messages.md',
  },
  {
    id: 'contact-sans-numero',
    question: { fr: 'Un contact apparaît sans numéro de téléphone.', en: 'A contact shows no phone number.' },
    reponse: {
      fr: 'Il cache son numéro dans WhatsApp, qui ne le transmet pas. À la place, il porte un identifiant WhatsApp (BSUID) qui commence par le code de son pays, par exemple « TR.1862640498115478 ». Dans Claude, list_conversations le montre à la place du numéro, et get_contact le rend en bsuid ; dans l’API, GET /v1/conversations rend contact.phone à null et contact.bsuid. Vous lui répondez comme à n’importe qui, dans les 24 h qui suivent son dernier message (reply_in_open_window, ou POST /v1/messages/whatsapp avec contactId ou bsuid). S’il vous avait déjà écrit avec son numéro visible, il peut avoir une seconde fiche, sous cet identifiant.',
      en: 'They hide their number in WhatsApp, which does not pass it on. Instead, they carry a WhatsApp ID (BSUID) that starts with their country code, for example “TR.1862640498115478”. In Claude, list_conversations shows it in place of the number, and get_contact returns it as bsuid; in the API, GET /v1/conversations returns contact.phone as null and contact.bsuid. You reply to them like anyone else, within 24 hours of their last message (reply_in_open_window, or POST /v1/messages/whatsapp with contactId or bsuid). If they had already written to you with their number visible, they may have a second record, under this ID.',
    },
    source: 'src/webhooks/parse.ts (expediteurDuMessage) ; src/api/conversations-v1.pg.ts (contact.bsuid) ; src/mcp/outils.ts (list_conversations, get_contact) ; docs/aide/fiches/repondre-dans-l-inbox.md (« Quand un client cache son numéro »)',
  },
  {
    id: 'pays-non-couverts',
    question: { fr: 'Un client de Syrie, de Cuba ou d’Iran m’écrit et son message n’arrive pas.', en: 'A customer from Syria, Cuba or Iran writes to me and their message does not arrive.' },
    reponse: {
      fr: `Meta n’ouvre pas sa plateforme WhatsApp Business aux utilisateurs de Cuba, d’Iran, de Corée du Nord, de Syrie et de trois régions d’Ukraine (Crimée, Donetsk, Louhansk). Meta ne nous transmet pas leurs messages : ni l’Inbox ni list_conversations ne les montrent, et ni un agent IA, ni un scénario, ni reply_in_open_window ne peuvent leur répondre. Si vous avez gardé votre application WhatsApp Business, le message y apparaît : répondez-y, et votre réponse, elle, s’affiche dans Messaging Me. Ce n’est ni un réglage de votre espace ni une panne, et les clients des autres pays ne sont pas concernés. La liste de Meta : ${PAYS_EXCLUS_META}`,
      en: `Meta does not open its WhatsApp Business platform to users in Cuba, Iran, North Korea, Syria and three regions of Ukraine (Crimea, Donetsk, Luhansk). Meta does not pass their messages on to us: neither the Inbox nor list_conversations shows them, and neither an AI agent, nor a scenario, nor reply_in_open_window can reply to them. If you kept your WhatsApp Business app, the message shows there: reply there, and your reply does show in Messaging Me. It is neither a setting of your workspace nor an outage, and customers from other countries are not affected. Meta’s list: ${PAYS_EXCLUS_META}`,
    },
    // Deux moitiés, de deux sources : la page de Meta dit que ces utilisateurs ne reçoivent rien de la plateforme ; que
    // leurs messages ENTRANTS ne nous arrivent pas est notre mesure (numéros syriens, en coexistence), pas son texte.
    source: `Page support de Meta, « Country restrictions » (${PAYS_EXCLUS_META}, relue le 2026-12-28) ; mesure en production du 2026-12-28 sur des numéros syriens en coexistence : aucun message reçu, les échos de l’application et leurs accusés arrivent ; docs/aide/fiches/garder-mon-application-whatsapp-business.md (son encadré)`,
  },
  {
    id: 'code-de-verification',
    question: { fr: 'Le code de vérification n’arrive pas.', en: 'The verification code does not arrive.' },
    reponse: {
      fr: `**Avec un numéro fourni par Messaging Me**, le code est capté pour vous : il s’affiche sur la page de connexion, et Claude l’affiche aussi (watch_whatsapp_connection).${video(AIDE_NUMERO_FOURNI, 'fr', ' (3 minutes)')}\n`
        + '**Avec un numéro fourni mis dans votre application WhatsApp Business**, son code s’affiche de la même façon : vous le tapez dans l’application, pas dans la fenêtre de Meta.\n'
        + `**Avec votre numéro**, demandez l’appel plutôt que le SMS quand Meta laisse le choix.${video(AIDE_CONNECTER_NUMERO, 'fr')}\n`
        + `**Avec votre numéro dans l’application WhatsApp Business**, Meta envoie le code à ce numéro, par message ou par appel : gardez le téléphone à portée de main.${video(AIDE_GARDER_APPLICATION, 'fr')}\n`
        + 'Meta ne tolère que dix demandes de code par numéro sur 72 heures.',
      en: `**With a number provided by Messaging Me**, the code is captured for you: it shows on the connection page, and Claude shows it too (watch_whatsapp_connection).${video(AIDE_NUMERO_FOURNI, 'en', ' (3 minutes)')}\n`
        + '**With a provided number put in your WhatsApp Business app**, its code shows the same way: you type it in the app, not in Meta’s window.\n'
        + `**With your own number**, ask for a call rather than an SMS when Meta offers the choice.${video(AIDE_CONNECTER_NUMERO, 'en')}\n`
        + `**With your own number in the WhatsApp Business app**, Meta sends the code to that number, by text message or phone call: keep the phone at hand.${video(AIDE_GARDER_APPLICATION, 'en')}\n`
        + 'Meta allows only ten code requests per number over 72 hours.',
    },
    // Le numéro fourni mis dans l'application (mode `fourni_application`), de nouveau proposé le 2026-11-17 (lot 3) : son
    // code de création du compte s'affiche sur la page et chez Claude, et se tape dans l'application.
    source: 'docs/aide/fiches/connecter-mon-numero-whatsapp.md ; docs/aide/fiches/numero-fourni-par-messaging-me.md ; src/mcp/outils-numero.ts (consigneFourniApplication)',
  },
  {
    id: 'numero-dans-l-application',
    question: { fr: 'Puis-je garder ce numéro dans l’application WhatsApp ?', en: 'Can I keep this number in the WhatsApp app?' },
    reponse: {
      fr: `Oui, avec l’application WhatsApp Business : le même numéro reste dans l’application de votre téléphone et passe aussi par l’API, si vous le voulez : c’est ce que Meta appelle la « coexistence » (le bouton « Ouvrir la fenêtre de Meta » de la page « Connecter WhatsApp », dans la console ou par le lien de Claude). Un numéro que nous vous fournissons peut y aller aussi : vous l’ajoutez dans l’application, son code de vérification s’affiche sur la page de connexion, puis vous la gardez de la même façon. Vous continuez de répondre depuis votre téléphone, et ce que vous y tapez apparaît aussi dans Messaging Me. Le catalogue, les étiquettes et le message d’absence de l’application ne changent pas, ses listes de diffusion passent en lecture seule, et il faut l’ouvrir au moins toutes les deux semaines. Vous payez Meta avec votre carte : la ligne de crédit n’est pas possible avec l’application. `
        // WhatsApp ordinaire (Julien, lot 3a) : le numéro passe dans WhatsApp Business, jamais vers un autre numéro.
        + `${WHATSAPP_ORDINAIRE.fr} Puis gardez WhatsApp Business de la même façon.`,
      en: `Yes, with the WhatsApp Business app: the same number stays in the app on your phone and also goes through the API, if you want: this is what Meta calls “coexistence” (the “Open the Meta window” button of the “Connect WhatsApp” page, in the console or through Claude’s link). A number we provide can go there too: you add it in the app, its verification code shows on the connection page, then you keep the app the same way. You keep replying from your phone, and what you type there also shows in Messaging Me. The app’s catalog, labels and away message do not change, its broadcast lists become read-only, and you need to open the app at least every two weeks. You pay Meta with your card: the credit line is not possible with the app. `
        + `${WHATSAPP_ORDINAIRE.en} Then keep WhatsApp Business the same way.`,
    },
    source: 'docs/superpowers/specs/2026-10-24-coexistence-design.md (la coexistence : lot 1 en production, essai 161 ; le lot 2, les messages tapés dans l’application, à venir) ; src/mcp (le mode coexistence de la connexion) ; le numéro fourni mis dans l’application, de nouveau proposé le 2026-11-17 (docs/superpowers/plans/2026-11-17-numero-fourni-application-et-essai.md, lot 3)',
  },
  {
    id: 'numero-fourni',
    question: { fr: 'Le numéro fourni m’appartient-il ?', en: 'Do I own the provided number?' },
    reponse: {
      fr: `Non : il est loué ${NUMERO_FR}${INCLUS_FR}.${ESSAI_FR} Un numéro que vous apportez reste à vous.`,
      en: `No: it is rented for ${NUMERO_EN}${INCLUS_EN}.${ESSAI_EN} A number you bring stays yours.`,
    },
    source: 'src/stripe/abonnement.ts (PRIX_NUMERO_HT_CENTIMES) ; src/offres/offres.ts (numeroInclus) ; src/offres/numero-inclus.ts (inclutLeNumero, l’essai du Pro)',
  },
  {
    id: 'numero-britannique',
    question: { fr: 'Pourquoi un numéro britannique ?', en: 'Why a UK number?' },
    reponse: {
      fr: 'Un numéro britannique s’obtient sans formalité : nous en gardons une réserve, et le vôtre vous est attribué tout de suite, sans dossier ni délai. Le pays du numéro ne change rien pour WhatsApp : il écrit à vos clients en France comme ailleurs. Vous voulez un numéro français ? Apportez le vôtre : un numéro qui ne sert dans aucune application WhatsApp, ou celui de votre application WhatsApp Business.',
      en: 'A UK number comes with no paperwork: we keep a pool of them, and yours is assigned right away, with no file and no wait. The number’s country changes nothing for WhatsApp: it writes to your customers wherever they are. Want a number from your own country? Bring your own: a number used in no WhatsApp app, or your WhatsApp Business app’s number.',
    },
    // Décision 5 du lot 2 du CSM : une réponse publique, sans nommer le fournisseur, dont Julien a validé le fond
    // (2026-12-04, sans la phrase sur l'attribution des numéros français, non établie). « Tout de suite » plutôt que
    // « dès le paiement » : en formule Pro, le numéro s'obtient sans rien payer.
    source: 'docs/aide/fiches/numero-fourni-par-messaging-me.md (le numéro britannique de notre réserve) ; la décision 5 du lot 2 du CSM (docs/superpowers/plans/2026-12-03-csm-lot2-savoir-faire.md), texte validé par Julien le 2026-12-04 ; « sans formalité » mesuré chez notre fournisseur à l’achat de la réserve',
  },
  {
    id: 'combien-de-messages',
    question: { fr: 'Combien de messages puis-je envoyer ?', en: 'How many messages can I send?' },
    reponse: {
      fr: `Trois limites. Celle de l’offre : ${modeles(DROITS.base.limites.envoisModelesMois, 'fr')} en formule Free comme en formule Solo, ${modeles(DROITS.pro.limites.envoisModelesMois, 'fr')} en formule Pro ; les réponses dans la fenêtre de 24 heures n’y comptent jamais. Celle de l’API : un quota par jour et par espace, selon l’offre, où les modèles et les réponses se comptent à part (un envoi de modèles ne prend jamais la place des réponses), relevable sur demande ; au-delà, le refus quota_exceeded jusqu’au lendemain. Et celle de Meta, qui fixe ce qu’un numéro peut envoyer et l’augmente avec sa qualité.`,
      en: `Three limits. The plan’s: ${modeles(DROITS.base.limites.envoisModelesMois, 'en')} on Free as on Solo, ${modeles(DROITS.pro.limites.envoisModelesMois, 'en')} on Pro; replies within the 24-hour window never count. The API’s: a daily quota per workspace, set by the plan, where templates and replies are counted separately (sending templates never takes the room of replies), raised on request; beyond it, the quota_exceeded refusal until the next day. And Meta’s, which sets what a number can send and raises it with its quality.`,
    },
    // Le quota du jour ne se chiffre pas : une limite invisible (spec offres v2). Les plafonds d'appels, eux, se disent (entrée suivante).
    source: 'src/offres/offres.ts (DROITS) ; src/api/quotas.ts (les familles du quota) ; docs/aide/fiches/choisir-mon-offre.md',
  },
  {
    id: 'limites-d-appels',
    question: { fr: 'Combien d’appels à l’API et au MCP ma formule permet-elle ?', en: 'How many API and MCP calls does my plan allow?' },
    reponse: {
      fr: `En formule Free, ${nombre(APPELS.free.heure, 'fr')} appels par heure, ${nombre(APPELS.free.jour, 'fr')} par jour et ${nombre(APPELS.free.mois, 'fr')} par mois ; en formule Solo, ${nombre(APPELS.solo.heure, 'fr')} par heure, ${nombre(APPELS.solo.jour, 'fr')} par jour et ${nombre(APPELS.solo.mois, 'fr')} par mois ; en formule Pro, ${nombre(APPELS.proHeure, 'fr')} par heure, sans plafond par jour ni par mois. Le plafond par mois s’applique à partir du ${jourDuPlafondDuMois('fr')}. Le compte est celui de l’espace : les appels à l’API et au MCP s’y additionnent, toutes clés confondues. Au-delà, les appels sont refusés jusqu’à l’heure suivante, jusqu’à minuit (heure de Paris) pour le plafond du jour, ou jusqu’au 1er du mois suivant pour celui du mois. En formule Free et en formule Solo, chaque réponse de l’API dit ce qu’il reste du jour et du mois (en-têtes x-daily-remaining et x-monthly-remaining), chaque résultat d’outil réussi redit vos limites, et get_plan donne vos limites et ce que vous en avez utilisé. Seule une formule plus haute relève ces limites : elle se prend sur la page Offre de la console.`,
      en: `On Free, ${nombre(APPELS.free.heure, 'en')} calls an hour, ${nombre(APPELS.free.jour, 'en')} a day and ${nombre(APPELS.free.mois, 'en')} a month; on Solo, ${nombre(APPELS.solo.heure, 'en')} an hour, ${nombre(APPELS.solo.jour, 'en')} a day and ${nombre(APPELS.solo.mois, 'en')} a month; on Pro, ${nombre(APPELS.proHeure, 'en')} an hour, with no daily or monthly limit. The monthly limit applies from ${jourDuPlafondDuMois('en')}. The count is the workspace’s: API and MCP calls add up, across all keys. Beyond a limit, calls are refused until the next hour, until midnight (Paris time) for the daily limit, or until the 1st of the following month for the monthly one. On Free and on Solo, every API response tells what is left of the day and of the month (the x-daily-remaining and x-monthly-remaining headers), every successful tool result repeats your limits, and get_plan gives your limits and what you have used of them. Only a higher plan raises these limits: it is taken on the Plan page of the console.`,
    },
    source: 'src/offres/offres.ts (DROITS : appelsHeure, appelsJour, appelsMois) ; src/auth/plafond-mois.ts (la date) ; src/offres/refus.ts (ce que disent les refus et la ligne des outils)',
  },
  {
    id: 'monnaie-des-prix',
    question: { fr: 'Dans quelle monnaie sont vos prix ?', en: 'What currency are your prices in?' },
    reponse: {
      fr: 'Nos abonnements se paient en euros, en dollars américains, en livres sterling, en reals brésiliens ou en livres turques. Notre site et la console affichent les prix dans la monnaie de votre pays, et c’est ce montant qui est prélevé, sans conversion ; hors de l’Europe, du Maroc, de la Tunisie, du Brésil et de la Turquie, c’est en général le dollar. Vous pouvez en choisir une autre sous les formules ou sur la page Offre, jusqu’à votre premier abonnement. Les prix cités dans l’aide sont ceux en euros. Les recharges de crédit se paient toujours en euros.',
      en: 'Our subscriptions are paid in euros, US dollars, pounds sterling, Brazilian reais or Turkish lira. Our website and the console show prices in your country’s currency, and that is the amount charged, with no conversion; outside Europe, Morocco, Tunisia, Brazil and Turkey, it is usually the dollar. You can pick another one below the plans or on the Plan page, until your first subscription. Prices quoted in the help are the euro ones. Credit top-ups are always paid in euros.',
    },
    source: 'web/lib/partage/devises.ts (la grille et les pays) ; src/offres/devise.pg.ts (quand la devise se fige)',
  },
  {
    id: 'espace-free-plein',
    question: {
      fr: `Que se passe-t-il quand mon espace Free atteint ses ${nombre(CONTACTS_FREE, 'fr')} contacts ?`,
      en: `What happens when my Free workspace reaches ${nombre(CONTACTS_FREE, 'en')} contacts?`,
    },
    reponse: {
      fr: `En formule Free, tous vos contacts comptent, ceux qui vous écrivent les premiers compris. Une fois l’espace plein, créer ou importer un contact est refusé (plan_limit_reached), et un nouveau client qui vous écrit n’entre pas : ni fiche, ni conversation, ni réponse de votre agent IA. Un e-mail vous prévient, un par jour au plus. Si ce client a écrit STOP, son refus est quand même gardé. Vos contacts déjà là écrivent et reçoivent comme avant. Pour faire de la place, demandez à Claude de supprimer les contacts dont vous n’avez plus besoin, en masse : les plus anciens, ceux d’une étiquette, selon leur consentement ou d’après une liste (prepare_contacts_deletion, puis delete_contacts). Il vous montre d’abord combien et quelques fiches, puis supprime sur votre accord, 1 000 au plus par fois ; la suppression est définitive. Ou passez en formule Solo (${SOLO_MOIS} € HT par mois, un seul utilisateur), qui en permet ${nombre(CONTACTS_SOLO, 'fr')}, ou en formule Pro, qui en permet ${nombre(CONTACTS_PRO, 'fr')}, ceux qui vous écrivent compris.`,
      en: `On Free, all your contacts count, those who write to you first included. Once the workspace is full, creating or importing a contact is refused (plan_limit_reached), and a new customer who writes to you does not get in: no record, no conversation, no reply from your AI agent. An email lets you know, one a day at most. If that customer wrote STOP, their refusal is still kept. Your existing contacts write and receive as before. To make room, ask Claude to delete the contacts you no longer need, in bulk: the oldest, those with a tag, by consent or from a list (prepare_contacts_deletion, then delete_contacts). It first shows you how many and a few records, then deletes on your go-ahead, 1,000 at most at a time; the deletion is permanent. Or move to Solo (€${SOLO_MOIS} excl. VAT a month, a single user), which allows ${nombre(CONTACTS_SOLO, 'en')}, or to Pro, which allows ${nombre(CONTACTS_PRO, 'en')}, those who write to you included.`,
    },
    source: 'docs/superpowers/plans/2026-10-25-free-100-contacts.md ; src/offres/offres.ts (DROITS) ; src/crm/contact-store.pg.ts (le compte des contacts)',
  },
  {
    id: 'preparer-une-campagne',
    question: { fr: 'Claude peut-il préparer et lancer une campagne ?', en: 'Can Claude prepare and launch a campaign?' },
    reponse: {
      fr: `Oui, en formule Solo ou Pro, et rien ne part sans votre oui. Claude trouve les contacts (find_contacts), garde au besoin leurs critères sous un nom pour les retrouver plus tard (un segment enregistré, create_saved_segment) ou fige leur liste par une étiquette (tag_contacts), puis prépare la campagne (prepare_campaign) : un brouillon visible dans la console, avec un récapitulatif (contacts visés, combien partiront, les écartés et pourquoi, ${NOMS_DU_RECAPITULATIF} noms, le nombre de messages facturables par Meta) et le lien d'une page de la console : rien ne part avant qu'un administrateur y clique « Envoyer à N contacts », dans les 24 heures ; une date choisie programme l'envoi, et Claude lit ensuite ce que le clic a fait (launch_campaign). Vous pouvez aussi lancer le brouillon depuis la console. Le modèle doit être approuvé, et un modèle marketing ne part qu'aux contacts qui ont consenti.`,
      en: `Yes, on Solo or Pro, and nothing goes out without your yes. Claude finds the contacts (find_contacts), if needed keeps their criteria under a name to find them again later (a saved segment, create_saved_segment) or freezes their list with a tag (tag_contacts), then prepares the campaign (prepare_campaign): a draft visible in the console, with a summary (contacts targeted, how many will receive it, those left out and why, ${NOMS_DU_RECAPITULATIF} names, the number of messages Meta bills) and the link of a console page: nothing leaves before an administrator clicks the send button there, within 24 hours; a chosen date schedules the send, and Claude then reads what the click did (launch_campaign). You can also launch the draft from the console. The template must be approved, and a marketing template only reaches contacts who opted in.`,
    },
    source: 'docs/superpowers/specs/2026-10-20-campagnes-depuis-claude-design.md ; src/mcp/outils-campagnes.ts ; src/campaign/confirmation.ts',
  },
  {
    id: 'ajouter-un-collegue',
    question: { fr: 'Comment ajouter un collègue ?', en: 'How do I add a colleague?' },
    reponse: {
      fr: `Depuis la console, par une invitation. ${UTILISATEURS_FREE} utilisateur en formule Free comme en formule Solo (sans utilisateur payé en plus), ${UTILISATEURS_PRO} en formule Pro puis ${SIEGE_MOIS} € par utilisateur en plus et par mois (proposé à l'invitation), ${UTILISATEURS_BUSINESS} en Business puis ${SIEGE_BUSINESS_MOIS} € par utilisateur en plus et par mois (demandé au Support), selon le devis en Entreprise.`,
      en: `From the console, with an invitation. ${UTILISATEURS_FREE} user on Free as on Solo (no paid extra user), ${UTILISATEURS_PRO} on Pro then €${SIEGE_MOIS} per extra user per month (offered when inviting), ${UTILISATEURS_BUSINESS} on Business then €${SIEGE_BUSINESS_MOIS} per extra user per month (asked from Support), per quote on Enterprise.`,
    },
    source: 'src/offres/offres.ts (DROITS) ; docs/aide/fiches/inviter-mon-equipe-et-gerer-les-acces.md',
  },
  {
    id: 'resilier',
    question: { fr: 'Comment résilier, et que devient le numéro ?', en: 'How do I cancel, and what happens to the number?' },
    reponse: {
      fr: `Tout se résilie dans le portail de Stripe. Le numéro fourni payé à part (${NUMERO_FR}) : demandez à Claude, qui ouvre le portail (manage_number_subscription), ou dans la console, page Offre ou page « Connecter WhatsApp », bouton de l'abonnement du numéro. La formule Pro ou Solo : page Offre, « Résilier mon abonnement ». Une résiliation prend effet à la fin de la période déjà payée, sans remboursement. Le numéro envoie jusque-là ; ensuite ses envois sont coupés, un réabonnement dans les 7 jours rend le même numéro, puis il est libéré et quitte l'espace. À la fin de la formule Pro, le numéro fourni passe à ${NUMERO_FR} sur la même carte, sauf si vous choisissez de le rendre (return_number_at_plan_end).`,
      en: `Everything is cancelled in the Stripe portal. The provided number paid on its own (${NUMERO_EN}): ask Claude, which opens the portal (manage_number_subscription), or in the console, Plan page or "Connect WhatsApp" page, number subscription button. Pro or Solo: Plan page, "Cancel my subscription". A cancellation takes effect at the end of the period already paid, with no refund. The number keeps sending until then; after that its sends stop, resubscribing within 7 days gives back the same number, then it is released and leaves the workspace. When Pro ends, the provided number moves to ${NUMERO_EN} on the same card, unless you choose to give it back (return_number_at_plan_end).`,
    },
    source: 'docs/aide/fiches/choisir-mon-offre.md ; src/mcp/outils-numero.ts',
  },
  {
    id: 'mettre-a-jour-le-plugin',
    question: { fr: 'Comment mettre à jour le plugin ?', en: 'How do I update the plugin?' },
    reponse: {
      fr: 'Il ne se met pas à jour tout seul. Dans Claude Code : /plugin, onglet Marketplaces, messagingme, « Update marketplace » (ou « Enable auto-update » pour la suite). En terminal : claude plugin update messagingme@messagingme ; sous Windows, dans PowerShell, écrivez claude.cmd au lieu de claude (PowerShell bloque le script claude.ps1). Le nouveau code se charge à la session suivante, ou après /reload-plugins.',
      en: 'It does not update on its own. In Claude Code: /plugin, Marketplaces tab, messagingme, “Update marketplace” (or “Enable auto-update” from then on). In a terminal: claude plugin update messagingme@messagingme; on Windows, in PowerShell, type claude.cmd instead of claude (PowerShell blocks the claude.ps1 script). The new code loads in the next session, or after /reload-plugins.',
    },
    source: 'documentation de Claude Code (plugins, mises à jour), lue le 2026-10-12 ; claude.ps1 refusé par la politique d’exécution de PowerShell, claude.cmd accepté, mesuré le 2026-10-22 sur le poste de Julien',
  },
  {
    id: 'serveur-ajoute-a-la-main',
    question: { fr: 'J’avais déjà ajouté le serveur à la main : que faire ?', en: 'I had already added the server by hand: what now?' },
    reponse: {
      fr: 'Branché sans clé (autorisé par /mcp) : rien à faire. Claude Code garde le vôtre et met celui du plugin de côté, sans outil en double. Branché avec une clé d’API : retirez-le (claude mcp remove suivi de son nom). Une clé n’ouvre pas les outils de mise en service, et c’est pourtant ce serveur-là que Claude Code garderait.',
      en: 'Connected without a key (authorized through /mcp): nothing to do. Claude Code keeps yours and sets the plugin’s aside, with no duplicate tools. Connected with an API key: remove it (claude mcp remove followed by its name). A key does not open the setup tools, and yet Claude Code would keep that server.',
    },
    source: 'Claude Code, journal de débogage lu le 2026-10-13 (« Suppressing plugin MCP server … duplicates manually-configured »)',
  },
];

/**
 * L'index de la FAQ, en français, tel que le CSM de la console le lit (`lire_faq`, parité des deux CSM, lot 2) : chaque
 * entrée sous son identifiant et sa question, sans réponse. Un refus le rend aussi : le CSM choisit une entrée qui existe,
 * jamais une réponse approchée.
 */
export function indexDeLaFaq(servie: (id: string) => boolean = () => true): string {
  return [
    'La FAQ de Messaging Me, une entrée par ligne : son identifiant, puis sa question.',
    ...FAQ.filter((e) => servie(e.id)).map((e) => `- \`${e.id}\` : ${e.question.fr}`),
  ].join('\n');
}

/** Une entrée de la FAQ, en français, telle qu'écrite : sa question, puis sa réponse ; `null` pour un identifiant inconnu. */
export function entreeDeLaFaq(id: string): string | null {
  const e = FAQ.find((x) => x.id === id);
  return e === undefined ? null : `${e.question.fr}\n\n${e.reponse.fr}`;
}
