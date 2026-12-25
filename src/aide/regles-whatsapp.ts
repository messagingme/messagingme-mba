/**
 * LES RÈGLES DE WHATSAPP (parité des deux CSM, lot 2) : UNE source, en anglais et en français, thème par thème. Ce sont
 * les règles de Meta qui décident si un message peut partir par Messaging Me, et ce que Meta le facture.
 *  - `npm run plugin:generer` écrit la compétence `regles-whatsapp` du plugin depuis l'anglais (`skillReglesWhatsapp`),
 *    au caractère près : `tests/regles-whatsapp.test.ts` compare le fichier publié à sa génération ;
 *  - le CSM de la console en lit le français, à la demande (`lire_regles`, `reglesPourLaConsole`).
 *
 * 🔴 UNE RÈGLE CHANGE DANS LES DEUX LANGUES, ici et nulle part ailleurs, jamais dans `plugin/skills/regles-whatsapp/`. Les
 * deux langues citent les mêmes outils et les mêmes codes, dans le même ordre (le test de parité), et le français ne garde
 * aucune phrase anglaise. Aucun prix de Meta n'y est chiffré : il se lit dans l'outil (`list_templates`).
 */

/** Les thèmes, dans l'ordre de la compétence : `lire_regles` les accepte, et rien d'autre. */
export const THEMES_REGLES = ['fenetre-24-heures', 'modeles', 'consentement-stop', 'qualite-et-limites', 'medias-recus', 'argent'] as const;
export type ThemeRegles = (typeof THEMES_REGLES)[number];

interface Bilingue { fr: string; en: string }

export interface ThemeDesRegles {
  id: ThemeRegles;
  titre: Bilingue;
  /** Le texte du thème, en Markdown, ses lignes coupées comme la compétence les montre. */
  texte: Bilingue;
}

const lignes = (...l: string[]): string => l.join('\n');

export const REGLES_WHATSAPP: { description: string; introduction: Bilingue; themes: readonly ThemeDesRegles[] } = {
  description: 'WhatsApp rules that decide whether a message can be sent through Messaging Me, and what Meta charges for '
    + 'it - the 24-hour window, templates and their categories (utility, marketing, authentication) with their price, '
    + 'consent and STOP, number quality and sending limits, received media. Use before creating or sending a template or '
    + 'a message to a contact, when a send is refused, when the user asks what a message costs or which category a '
    + 'template is, or when writing app code that sends WhatsApp messages.',
  introduction: {
    en: "Speak the user's language. These rules come from Meta; Messaging Me applies them and says so in its refusals.",
    fr: 'Répondez dans la langue de la personne. Ces règles viennent de Meta ; Messaging Me les applique et le dit dans ses '
      + 'refus.',
  },
  themes: [
    {
      id: 'fenetre-24-heures',
      titre: { en: 'The 24-hour window', fr: 'La fenêtre de 24 heures' },
      texte: {
        en: lignes(
          "- Within 24 hours of the person's last message, any reply can be sent: free text, media, buttons",
          '  (`reply_in_open_window`, `send_message`). `get_conversation` tells whether the window is open.',
          '- After that, only a template approved by Meta can start the conversation again (`send_template_to_contact`).',
          "- The window is the person's, not yours: writing to them does not reopen it.",
        ),
        fr: lignes(
          '- Dans les 24 heures qui suivent le dernier message du contact, toute réponse peut partir : texte libre, média,',
          '  boutons (`reply_in_open_window`, `send_message`). `get_conversation` dit si la fenêtre est ouverte.',
          '- Passé ce délai, seul un modèle approuvé par Meta peut relancer la conversation (`send_template_to_contact`).',
          '- La fenêtre est celle du contact, pas la vôtre : lui écrire ne la rouvre pas.',
        ),
      },
    },
    {
      id: 'modeles',
      titre: { en: 'Templates', fr: 'Les modèles' },
      texte: {
        en: lignes(
          '- Meta reviews every template, in minutes or up to 24 hours; only an approved template is sent',
          '  (`create_template`, then `get_template_status`).',
          "- Three categories (Meta's template categorization guidelines). What decides is what the message is FOR, not its tone:",
          '  - **Utility**: non-promotional AND about something the person did or asked for (their order, booking, account,',
          '    payment, an opt-in or opt-out confirmation), or an essential alert for them. Factual and specific (an order number,',
          '    a date), with no offer, no recommendation, no up-sell.',
          '  - **Marketing**: everything else. Offers, promo codes, new products, newsletters, events, birthdays, a welcome message',
          '    that presents the business, a general feedback survey, and an abandoned cart reminder (marketing even when the',
          '    person asked for it). A template that mixes an order update with a promotion is marketing, and so is a vague one',
          '    (only a variable, or "Congratulations!").',
          "  - **Authentication**: one-time codes only, from Meta's template library, with a code button, and no link, media or",
          '    emoji. A code never goes out in a utility or marketing template.',
          '- Before `create_template`, tell the user in a few plain lines: the category you chose and why (the rule above), what',
          '  one message costs in that category (see "Money" below), and what Meta will check. When the need fits utility (a',
          '  confirmation, a reminder of their own booking), offer the sober utility wording; when they want an offer in it, say',
          '  that it makes the template marketing, which costs more. Never declare utility to pay less: Meta approves such a',
          "  template as marketing anyway, and repeated misuse gets the account's utility templates limited, then all moved to",
          '  marketing.',
          '- After the review, `get_template_status` and `list_templates` show the category Meta kept. If Meta changed it, tell the',
          '  user, with the new price. A change can be contested within 60 days in WhatsApp Manager (Business Support Home,',
          '  "Template Category Updates", "Request Review").',
          '- A template can be paused for poor quality, then disabled for good if it happens again. Its parameters must match it,',
          '  in number and in kind.',
        ),
        fr: lignes(
          '- Meta relit chaque modèle, en quelques minutes ou jusqu’à 24 heures ; seul un modèle approuvé part',
          '  (`create_template`, puis `get_template_status`).',
          '- Trois catégories (les règles de Meta pour classer les modèles). Ce qui décide, c’est à QUOI sert le message, pas',
          '  son ton :',
          '  - **Utilitaire** : sans aucune promotion ET lié à ce que le contact a fait ou demandé (sa commande, sa réservation,',
          '    son compte, son paiement, la confirmation d’une inscription ou d’une désinscription), ou une alerte essentielle',
          '    pour lui. Factuel et précis (un numéro de commande, une date), sans offre, sans recommandation, sans vente',
          '    additionnelle.',
          '  - **Marketing** : tout le reste. Les offres, les codes promo, les nouveautés, les lettres d’information, les',
          '    événements, les anniversaires, un message de bienvenue qui présente l’entreprise, une enquête de satisfaction',
          '    générale, et la relance d’un panier abandonné (marketing même quand le contact l’a demandée). Un modèle qui mêle',
          '    une information de commande et une promotion est marketing, un modèle vague aussi (une seule variable, ou',
          '    « Félicitations ! »).',
          '  - **Authentification** : les codes à usage unique seulement, tirés de la bibliothèque de modèles de Meta, avec un',
          '    bouton de code, sans lien, média ni émoji. Un code ne part jamais dans un modèle utilitaire ou marketing.',
          '- Avant `create_template`, dites à la personne que vous accompagnez, en quelques lignes simples : la catégorie',
          '  choisie et pourquoi (la règle ci-dessus), ce que coûte un message de cette catégorie (le thème « L’argent ») et ce',
          '  que Meta vérifiera. Quand le besoin relève de l’utilitaire (une confirmation, le rappel d’une réservation du',
          '  contact), proposez la formulation sobre de l’utilitaire ; si elle veut y mettre une offre, dites que le modèle',
          '  devient marketing, qui coûte plus cher. Ne déclarez jamais un modèle utilitaire pour payer moins : Meta l’approuve',
          '  de toute façon en marketing, et un abus répété fait limiter les modèles utilitaires du compte, puis les fait tous',
          '  passer en marketing.',
          '- Après la revue, `get_template_status` et `list_templates` montrent la catégorie que Meta a gardée. Si Meta l’a',
          '  changée, dites-le à la personne, avec le nouveau prix. Un changement se conteste sous 60 jours dans WhatsApp Manager',
          '  (« Business Support Home », « Template Category Updates », « Request Review » : les libellés anglais de Meta).',
          '- Un modèle peut être mis en pause pour une qualité faible, puis désactivé pour de bon si cela se reproduit. Ses',
          '  paramètres doivent lui correspondre, en nombre et en nature.',
        ),
      },
    },
    {
      id: 'consentement-stop',
      titre: { en: 'Consent and STOP', fr: 'Le consentement et STOP' },
      texte: {
        en: lignes(
          '- Send a template only to people who agreed to receive messages from the business. Through Claude, that agreement is',
          "  the user's responsibility, and three tools record it on their behalf: sending a template to one number",
          '  (`send_template_to_contact`) and importing the Shopify customers (`import_shopify_customers`), whose records say who',
          "  declared it, and the Shopify store's messages (`set_shopify_message`), whose records name the store. For these three",
          '  there is no consent question to ask. Campaigns still only reach contacts who agreed.',
          '- A person who answers STOP is unsubscribed, and Messaging Me refuses to send to them. The person can also refuse',
          '  marketing from the business inside WhatsApp itself.',
        ),
        fr: lignes(
          '- N’envoyez un modèle qu’aux contacts qui ont accepté de recevoir des messages de l’entreprise. Depuis Claude comme',
          '  depuis le CSM de la console, cet accord engage la personne, et trois outils l’enregistrent en son nom : l’envoi d’un',
          '  modèle à un numéro (`send_template_to_contact`) et l’import des clients Shopify (`import_shopify_customers`), dont',
          '  les fiches disent qui l’a déclaré, et les messages de la boutique Shopify (`set_shopify_message`), dont les fiches',
          '  nomment la boutique. Pour ces trois-là, aucune question de consentement à poser. Les campagnes, elles, ne touchent',
          '  toujours que les contacts qui ont donné leur accord.',
          '- Un contact qui répond STOP est désinscrit, et Messaging Me refuse de lui écrire. Il peut aussi refuser le',
          '  marketing de l’entreprise dans WhatsApp même.',
        ),
      },
    },
    {
      id: 'qualite-et-limites',
      titre: { en: 'Number quality and limits', fr: 'La qualité du numéro et les limites' },
      texte: {
        en: lignes(
          '- A new number can only start a limited number of conversations a day; Meta raises that limit as the number sends',
          '  well and its quality stays good. Many blocks or reports lower its quality, then its limit.',
          '- Too many messages to the same person in a short time are refused for that person only.',
          '- Meta limits how many marketing templates one person receives, across all businesses.',
          '- The Messaging Me plan limits templates (`get_plan`); replies within the 24-hour window are never limited by the plan.',
          '- The API has daily quotas per workspace, set by the plan and raised on request. Templates and free-form',
          '  replies are counted separately, so sending templates never takes the room of replies to customers. Beyond a quota,',
          '  calls are refused with `quota_exceeded` (HTTP 429) until midnight, Paris time: an app that sends notifications must',
          '  spread them or ask for more.',
        ),
        fr: lignes(
          '- Un numéro neuf ne peut ouvrir qu’un nombre limité de conversations par jour ; Meta relève cette limite à mesure que',
          '  le numéro envoie bien et que sa qualité reste bonne. Beaucoup de blocages ou de signalements font baisser sa qualité,',
          '  puis sa limite.',
          '- Trop de messages à un même contact en peu de temps sont refusés, pour lui seul.',
          '- Meta limite le nombre de modèles marketing qu’un contact reçoit, toutes entreprises confondues.',
          '- L’offre de Messaging Me limite les modèles (`get_plan`) ; les réponses dans la fenêtre de 24 heures ne sont jamais',
          '  limitées par l’offre.',
          '- L’API a des quotas par jour et par espace, fixés par l’offre et relevés sur demande. Les modèles et les réponses',
          '  libres se comptent à part : un envoi de modèles ne prend jamais la place des réponses aux clients. Au-delà d’un',
          '  quota, les appels sont refusés avec `quota_exceeded` (HTTP 429) jusqu’à minuit, heure de Paris : une application',
          '  qui envoie des notifications doit les étaler, ou demander plus.',
        ),
      },
    },
    {
      id: 'medias-recus',
      titre: { en: 'Received media', fr: 'Les médias reçus' },
      texte: {
        en: lignes(
          '- Meta keeps a received file only 7 days: download it as soon as it arrives if the app needs it.',
          '- An AI agent hears a voice message (transcribed, billed to the credit) but does not see a photo or a document: it',
          '  only gets the caption. Reading one takes a scenario: a question that waits for a file and stores it in a field, then',
          '  an API call with that field as a variable, which sends a link (valid 15 minutes) to a reading service; or the team.',
        ),
        fr: lignes(
          '- Meta ne garde un fichier reçu que 7 jours : téléchargez-le dès son arrivée si l’application en a besoin.',
          '- Un agent IA entend un message vocal (transcrit, pris sur le crédit) mais ne voit ni photo ni document : il n’en a',
          '  que la légende. En lire un demande un scénario : une question qui attend un fichier et le range dans un champ, puis',
          '  un appel d’API qui prend ce champ en variable et envoie un lien (valable 15 minutes) à un service de lecture ; ou',
          '  l’équipe.',
        ),
      },
    },
    {
      id: 'argent',
      titre: { en: 'Money', fr: 'L’argent' },
      texte: {
        en: lignes(
          '- Meta bills per delivered message: templates by category, and replies within the 24-hour window beyond a monthly',
          "  allowance. It bills them on the card of the business's Meta Business account, except with the credit line, prepaid at",
          '  Messaging Me (not possible with the WhatsApp Business app). No Messaging Me plan, Free included, includes these fees.',
          '  Who pays and where to add the card: the `faq` skill.',
          "- The price comes from a tool, never from memory: `list_templates` returns `prix_meta`, Meta's base price per delivered",
          "  message for a recipient in France, for each category (`service` is a reply within the window), read from Meta's rate",
          '  card in force (`grille_du`), in euros excluding tax; `create_template` returns the one of its category. Say it is',
          "  Meta's price, not Messaging Me's, give its date, and say that Meta lowers the utility and authentication prices by",
          '  monthly volume tiers (not the marketing one). For a recipient in',
          "  another country, or when `prix_meta` is null, point to Meta's rate card: https://developers.facebook.com/docs/whatsapp/pricing.",
        ),
        fr: lignes(
          '- Meta facture chaque message remis : les modèles selon leur catégorie, et les réponses dans la fenêtre de 24 heures',
          '  au-delà d’une franchise mensuelle. Il les facture sur la carte du compte Meta Business de l’entreprise, sauf avec la',
          '  ligne de crédit, prépayée chez Messaging Me (impossible avec l’application WhatsApp Business). Aucune offre de',
          '  Messaging Me, Free comprise, n’inclut ces frais. Qui paie, et où ajouter la carte : la FAQ (ce-que-meta-facture).',
          '- Le prix se lit dans un outil, jamais de mémoire : `list_templates` rend `prix_meta`, le prix de base de Meta par',
          '  message remis à un destinataire en France, pour chaque catégorie (`service` est une réponse dans la fenêtre), lu',
          '  dans la grille de Meta en vigueur (`grille_du`), en euros hors taxes ; `create_template` rend celui de sa',
          '  catégorie. Dites que c’est le prix de Meta, pas celui de Messaging Me, donnez sa date, et dites que Meta baisse les',
          '  prix utilitaire et authentification par paliers de volume mensuel (pas le prix marketing). Pour un destinataire',
          '  d’un autre pays, ou quand `prix_meta` est vide, renvoyez à la grille de Meta :',
          '  https://developers.facebook.com/docs/whatsapp/pricing.',
        ),
      },
    },
  ],
};

/** La compétence `regles-whatsapp` du plugin, en anglais : `npm run plugin:generer` l'écrit telle quelle. */
export function skillReglesWhatsapp(): string {
  return [
    '---',
    'name: regles-whatsapp',
    `description: ${REGLES_WHATSAPP.description}`,
    '---',
    '',
    '# WhatsApp rules',
    '',
    REGLES_WHATSAPP.introduction.en,
    '',
    ...REGLES_WHATSAPP.themes.flatMap((t) => [`## ${t.titre.en}`, '', t.texte.en, '']),
  ].join('\n');
}

/**
 * Ce que le CSM de la console lit des règles, en français (`lire_regles`) : sans thème, l'introduction et la liste des
 * thèmes, chacun sous son identifiant et son titre ; avec, le titre et le texte de ce thème.
 */
export function reglesPourLaConsole(theme?: ThemeRegles): string {
  if (theme === undefined) {
    return [
      '# Les règles de WhatsApp',
      '',
      REGLES_WHATSAPP.introduction.fr,
      '',
      'Les thèmes, chacun sous son identifiant :',
      ...REGLES_WHATSAPP.themes.map((t) => `- \`${t.id}\` : ${t.titre.fr}`),
    ].join('\n');
  }
  const t = REGLES_WHATSAPP.themes.find((x) => x.id === theme)!;
  return `## ${t.titre.fr}\n\n${t.texte.fr}`;
}
