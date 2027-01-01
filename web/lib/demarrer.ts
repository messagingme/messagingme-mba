/**
 * LA PAGE FINALE DU TUNNEL DE LA BASE (lot 19) : ce qu'on donne à copier à un espace qui vient de naître pour vivre dans
 * Claude Code. Logique pure, tenue par `web/lib/demarrer.test.ts` ; l'écran est `web/app/demarrer/page.tsx`.
 */

/**
 * L'API publique, celle qui sert `/mcp` : la connexion OAuth ne s'annonce que sur l'hôte de `PUBLIC_API_URL`
 * (`src/http/mcp.ts`), jamais sur le domaine de la console. Le serveur du plugin (`plugin/.mcp.json`) et la vitrine la
 * nomment ; `tests/plugin.test.ts` et `tests/vitrine-developpeurs.test.ts` les tiennent égaux à elle.
 */
export const API_PUBLIQUE = 'https://api.messagingme.app';
/** Le serveur MCP : l'adresse du connecteur, pour toute IA. Jamais sur le domaine de la console, où `/mcp` rend 404. */
export const ADRESSE_MCP = `${API_PUBLIQUE}/mcp`;

/**
 * « Brancher votre IA » en trois gestes (plan 2026-12-25, lot 4) : la tête des deux `llms.txt`, avant leur première
 * section, là où une IA lit d'abord. Celui de la console se génère (`doc-md.ts`), celui de la vitrine se tient à la main ;
 * `tests/vitrine-seo.test.ts` les tient égaux à ceci.
 */
export const BRANCHER_SON_IA = {
  fr: [
    'Brancher votre IA (ChatGPT, Claude, Codex, Cursor, Mistral, Perplexity, ou toute autre qui accepte un connecteur MCP) :',
    '',
    `1. Ajoutez le connecteur MCP \`${ADRESSE_MCP}\`. Rien à installer, aucune clé à créer.`,
    '2. Autorisez-le : une page s’ouvre dans le navigateur, avec Google, une adresse e-mail ou un mot de passe. Sans compte, votre espace se crée à ce moment-là, gratuitement.',
    '3. Demandez à votre IA de connecter votre numéro WhatsApp : elle vous donne un lien, vous l’ouvrez et vous suivez la fenêtre de Meta.',
    '',
    'La formule Free est gratuite, sans limite de durée, pour 100 contacts ; Meta facture ses messages à part. C’est l’API WhatsApp officielle, pour le numéro d’une entreprise : ce connecteur ne lit pas un compte WhatsApp personnel. Dans Claude Code et Codex, un plugin branche le même serveur et guide chaque étape.',
  ],
  en: [
    'Connect your AI (ChatGPT, Claude, Codex, Cursor, Mistral, Perplexity, or any other that accepts an MCP connector):',
    '',
    `1. Add the MCP connector \`${ADRESSE_MCP}\`. Nothing to install, no key to create.`,
    '2. Authorize it: a page opens in the browser, with Google, an email address or a password. No account yet? Your workspace is created right there, for free.',
    '3. Say “Connect my WhatsApp number”: your AI gives you a link, you open it and follow Meta’s window.',
    '',
    'The Free plan costs nothing, with no time limit, for 100 contacts; Meta bills its messages separately. This is the official WhatsApp API, for a business number: this connector does not read a personal WhatsApp account. In Claude Code and Codex, a plugin connects the same server and guides each step.',
  ],
  pt: [
    'Conecte a sua IA (ChatGPT, Claude, Codex, Cursor, Mistral, Perplexity ou qualquer outra que aceite um conector MCP):',
    '',
    `1. Adicione o conector MCP \`${ADRESSE_MCP}\`. Nada para instalar, nenhuma chave para criar.`,
    '2. Autorize: uma página se abre no navegador, com o Google, o seu e-mail ou uma senha. Ainda não tem conta? O seu espaço é criado ali mesmo, de graça.',
    '3. Diga “Conecte meu número do WhatsApp”: a sua IA envia um link, você abre e segue a janela da Meta.',
    '',
    'O plano Free é gratuito, sem limite de tempo, para 100 contatos; a Meta cobra as mensagens à parte. É a API oficial do WhatsApp, para o número de uma empresa: este conector não lê uma conta pessoal do WhatsApp. No Claude Code e no Codex, um plugin conecta o mesmo servidor e guia cada etapa.',
  ],
  es: [
    'Conecte su IA (ChatGPT, Claude, Codex, Cursor, Mistral, Perplexity o cualquier otra que acepte un conector MCP):',
    '',
    `1. Añada el conector MCP \`${ADRESSE_MCP}\`. Nada que instalar, ninguna clave que crear.`,
    '2. Autorícelo: se abre una página en el navegador, con Google, su correo o una contraseña. ¿Aún no tiene cuenta? Su espacio se crea en ese momento, gratis.',
    '3. Diga «Conecte mi número de WhatsApp»: su IA le da un enlace, usted lo abre y sigue la ventana de Meta.',
    '',
    'El plan Free es gratuito, sin límite de tiempo, para 100 contactos; Meta cobra sus mensajes aparte. Es la API oficial de WhatsApp, para el número de una empresa: este conector no lee una cuenta personal de WhatsApp. En Claude Code y en Codex, un plugin conecta el mismo servidor y guía cada paso.',
  ],
  de: [
    'Verbinden Sie Ihre KI (ChatGPT, Claude, Codex, Cursor, Mistral, Perplexity oder jede andere, die einen MCP-Konnektor annimmt):',
    '',
    `1. Fügen Sie den MCP-Konnektor \`${ADRESSE_MCP}\` hinzu. Nichts zu installieren, kein Schlüssel zu erstellen.`,
    '2. Autorisieren Sie ihn: Im Browser öffnet sich eine Seite, mit Google, Ihrer E-Mail-Adresse oder einem Passwort. Noch kein Konto? Ihr Arbeitsbereich wird dabei kostenlos erstellt.',
    '3. Sagen Sie „Verbinde meine WhatsApp-Nummer“: Ihre KI gibt Ihnen einen Link, Sie öffnen ihn und folgen dem Fenster von Meta.',
    '',
    'Der Free-Tarif ist kostenlos und zeitlich unbegrenzt, für 100 Kontakte; Meta berechnet Ihre Nachrichten separat. Es ist die offizielle WhatsApp API, für die Nummer eines Unternehmens: Dieser Konnektor liest kein privates WhatsApp-Konto. In Claude Code und Codex verbindet ein Plugin denselben Server und führt durch jeden Schritt.',
  ],
  it: [
    'Colleghi la sua IA (ChatGPT, Claude, Codex, Cursor, Mistral, Perplexity o qualsiasi altra che accetti un connettore MCP):',
    '',
    `1. Aggiunga il connettore MCP \`${ADRESSE_MCP}\`. Nulla da installare, nessuna chiave da creare.`,
    '2. Lo autorizzi: si apre una pagina nel browser, con Google, la sua email o una password. Non ha ancora un account? Il suo spazio viene creato in quel momento, gratis.',
    '3. Dica «Collega il mio numero WhatsApp»: la sua IA le dà un link, lei lo apre e segue la finestra di Meta.',
    '',
    'Il piano Free è gratuito, senza limiti di tempo, per 100 contatti; Meta fattura i suoi messaggi a parte. È l’API ufficiale di WhatsApp, per il numero di un’azienda: questo connettore non legge un account WhatsApp personale. In Claude Code e in Codex, un plugin collega lo stesso server e guida ogni passo.',
  ],
  id: [
    'Hubungkan AI Anda (ChatGPT, Claude, Codex, Cursor, Mistral, Perplexity, atau AI lain yang menerima konektor MCP):',
    '',
    `1. Tambahkan konektor MCP \`${ADRESSE_MCP}\`. Tidak ada yang perlu dipasang, tidak ada kunci yang perlu dibuat.`,
    '2. Izinkan: sebuah halaman terbuka di browser, dengan Google, email Anda, atau kata sandi. Belum punya akun? Ruang kerja Anda dibuat saat itu juga, gratis.',
    '3. Katakan “Hubungkan nomor WhatsApp saya”: AI Anda memberikan tautan, Anda membukanya dan mengikuti jendela Meta.',
    '',
    'Paket Free gratis, tanpa batas waktu, untuk 100 kontak; Meta menagih pesannya secara terpisah. Ini API WhatsApp resmi, untuk nomor sebuah bisnis: konektor ini tidak membaca akun WhatsApp pribadi. Di Claude Code dan Codex, sebuah plugin menghubungkan server yang sama dan memandu setiap langkah.',
  ],
} as const;

/**
 * 🔴 LE PLUGIN CLAUDE CODE BRANCHE L'ESPACE (lot 10, livraison B, décision de Julien du 2026-10-12) : deux commandes,
 * sans clé, à la place de `claude mcp add` ; l'autorisation se valide ensuite par `/mcp` (le serveur s'y nomme
 * `SERVEUR_PLUGIN_MCP`), puis `COMMANDE_DEMARRAGE` lance la mise en service, qui lit d'abord où en est l'espace. Le
 * plugin vit dans `plugin/` et se publie dans `messagingme/messagingme-plugin` ; `tests/plugin.test.ts` tient ces
 * noms égaux à ses manifestes. La page finale du tunnel et la vitrine les montrent ; la doc MCP garde `claude mcp add`
 * pour qui ne veut que le serveur.
 *
 * 🔴 LA MARKETPLACE S'AJOUTE PAR L'ADRESSE HTTPS COMPLÈTE DU DÉPÔT (2026-11-11, mesuré sur un PC neuf) : l'adresse courte
 * `messagingme/messagingme-plugin` fait cloner en SSH (`git@github.com:`), qui échoue sans clé GitHub, c'est-à-dire chez
 * presque tout le monde, et laisse une marketplace enregistrée mais vide : le plugin « ne s'installe pas », sans message
 * clair. Claude Code et Codex acceptent tous deux l'adresse HTTPS (mesuré, Codex 0.151).
 */
export const COMMANDES_PLUGIN = [
  '/plugin marketplace add https://github.com/messagingme/messagingme-plugin.git',
  '/plugin install messagingme@messagingme',
] as const;
export const COMMANDE_DEMARRAGE = '/messagingme:demarrer';
export const SERVEUR_PLUGIN_MCP = 'plugin:messagingme:messagingme';
/**
 * LE MÊME PLUGIN DANS CODEX (mesuré le 2026-11-08, Codex CLI 0.151) : Codex lit notre marketplace telle quelle et montre
 * nos skills ; seule l'autorisation diffère, par la commande du serveur que `.mcp.json` nomme. `tests/plugin.test.ts`
 * tient ces commandes égales aux manifestes, comme celles de Claude Code.
 */
export const COMMANDES_CODEX = [
  'codex plugin marketplace add https://github.com/messagingme/messagingme-plugin.git',
  'codex plugin add messagingme@messagingme',
] as const;
export const AUTORISATION_CODEX = 'codex mcp login messagingme';
/** Le dépôt public où le plugin se publie : la vitrine y renvoie (le centre d'aide, le bout du guide du numéro). */
export const DEPOT_PLUGIN = 'https://github.com/messagingme/messagingme-plugin';

/** La variable d'environnement où ranger la clé d'API de l'application : partagée avec le serveur (`create_api_key`). */
export { VARIABLE_CLE } from './partage/droits-api';

/** La valeur de `?suite=` qui fait de `/connecter-whatsapp` une étape du tunnel, et sa clé dans la mémoire de l'onglet. */
export const SUITE_DEMARRER = 'demarrer';
export const CLE_SUITE = 'mba.suite';
/**
 * La formule choisie sur le premier écran (lot 3b), gardée dans l'onglet sous la forme `<espace>:free` ou `<espace>:pro`
 * (le Pro au retour de Stripe) : la question ne revient pas pour CET espace, et revient pour un autre espace neuf.
 */
export const CLE_FORMULE = 'mba.formule';

/**
 * La page du numéro est-elle une étape du tunnel ? Par son adresse, ou par la mémoire de l'onglet : le retour de
 * paiement d'un numéro fourni arrive sur `/connecter-whatsapp?abonnement=recu` (`src/stripe/abonnement.ts`), sans la
 * suite, et l'espace perdrait la page finale. La mémoire ne sert QU'AUX retours de Stripe : celui d'un numéro fourni, ici,
 * et celui du Pro, sur la page de l'offre (`suiteApresPro`, lot 3b) ; un onglet quitté en route, puis la page rouverte
 * depuis l'Accueil, ne doit pas se croire encore dans le tunnel. La page finale l'efface.
 */
export function enSuiteDeDemarrage(recherche: string, memoire: string | null): boolean {
  const p = new URLSearchParams(recherche);
  return p.get('suite') === SUITE_DEMARRER || (p.has('abonnement') && memoire === SUITE_DEMARRER);
}

/**
 * LE RETOUR DE STRIPE D'UN PRO PRIS DANS LE TUNNEL (lot 3b, décision de Julien du 2026-11-10 : « Stripe direct, puis le
 * numéro »). Stripe revient sur `/offre?pro=recu` ou `?pro=abandon` (`src/stripe/abonnement.ts`) ; un onglet dont la
 * mémoire porte la suite (posée par le premier écran, ou par `/offre?suite=demarrer` à l'arrivée d'un espace venu du
 * Pro) repart vers la connexion de son numéro, qui dit l'essai commencé ou le paiement abandonné. Sinon `null` : la
 * page de l'offre reste la page de l'offre.
 */
export function suiteApresPro(recherche: string, memoire: string | null): string | null {
  const pro = new URLSearchParams(recherche).get('pro');
  if (memoire !== SUITE_DEMARRER || (pro !== 'recu' && pro !== 'abandon')) return null;
  return `/connecter-whatsapp?suite=${SUITE_DEMARRER}&pro=${pro}`;
}
