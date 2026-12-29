import { ISSUES_REPRENABLES, ISSUES_RETOUR, type IssueRetour } from './partage/parcours-connexion';

/**
 * LE RETOUR DE META APRÈS UN DÉPART PAR REDIRECTION (téléphone, 2026-12-21) : ce que disent la console
 * (`/connecter-whatsapp`) et la page du lien (`/brancher`) à qui revient, une seule table pour les deux. L'issue arrive dans
 * l'adresse (`?connexion=`, `src/http/embedded-signup-retour.ts`), dans une liste fermée : rien d'autre ne s'affiche.
 *
 * `lien` : le fait seul, pour la page du lien. La suite de la console y serait fausse (la page Support, une étape plus bas) ;
 * la page ajoute la sienne, selon que son lien sert encore (`suiteDuLien`).
 */
type Texte = { readonly fr: string; readonly en: string };

export const RETOUR_META = {
  ok: { genre: 'success', fr: 'Votre numéro WhatsApp est relié.', en: 'Your WhatsApp number is connected.' },
  a_activer: { genre: 'success', fr: 'Votre numéro est relié. Il reste à l’activer : suivez l’étape ci-dessous.', en: 'Your number is connected. It still needs activating: follow the step below.' },
  sans_numero: {
    genre: 'warning', fr: 'Votre compte WhatsApp est relié, sans numéro pour l’instant. Relancez la connexion et saisissez votre numéro chez Meta.', en: 'Your WhatsApp account is connected, without a number for now. Start the connection again and enter your number at Meta.',
    lien: { fr: 'Votre compte WhatsApp est relié, sans numéro pour l’instant.', en: 'Your WhatsApp account is connected, without a number for now.' },
  },
  annulee: {
    genre: 'warning', fr: 'La connexion chez Meta n’est pas allée au bout. Vous pouvez la reprendre.', en: 'The connection at Meta did not finish. You can start it again.',
    lien: { fr: 'La connexion chez Meta n’est pas allée au bout.', en: 'The connection at Meta did not finish.' },
  },
  echec: {
    genre: 'error', fr: 'La connexion n’a pas pu se terminer. Réessayez, ou écrivez-nous depuis la page Support.', en: 'The connection could not finish. Try again, or write to us from the Support page.',
    lien: { fr: 'La connexion n’a pas pu se terminer.', en: 'The connection could not finish.' },
  },
  lien_invalide: {
    genre: 'error', fr: 'Ce retour de Meta n’est plus valable. Relancez la connexion.', en: 'This return from Meta is no longer valid. Start the connection again.',
    lien: { fr: 'Ce retour de Meta n’est plus valable.', en: 'This return from Meta is no longer valid.' },
  },
  // Une cause de l'échec, pas une issue : la seule que le client règle lui-même, la fenêtre d'un ordinateur annonçant le bon compte.
  plusieurs_comptes: { genre: 'error', fr: 'Votre compte Meta porte plusieurs numéros WhatsApp, et nous n’avons pas pu savoir lequel relier. Refaites la connexion depuis un ordinateur : là, Meta nous dit lequel.', en: 'Your Meta account has several WhatsApp numbers, and we could not tell which one to connect. Connect again from a computer: there, Meta tells us which one.' },
} as const satisfies Record<IssueRetour | 'plusieurs_comptes', Texte & { readonly genre: 'success' | 'warning' | 'error'; readonly lien?: Texte }>;

export type RetourMeta = keyof typeof RETOUR_META;

/**
 * L'issue dans l'adresse, lue une fois puis retirée, pour qu'un rechargement ne la redise pas ; `null` sans elle. Le reste
 * de la requête demeure, le fragment part avec : à ce retour il est à Facebook (`#_=_`, que les redirections gardent).
 */
export function lireRetourMeta(): RetourMeta | null {
  const p = new URLSearchParams(window.location.search);
  const issue = p.get('connexion');
  if (!issue) return null;
  const cause = p.get('cause');
  p.delete('connexion');
  p.delete('cause');
  const reste = p.toString();
  window.history.replaceState(null, '', `${window.location.pathname}${reste ? `?${reste}` : ''}`);
  if (cause === 'plusieurs_comptes') return cause;
  return ISSUES_RETOUR.find((i) => i === issue) ?? 'echec';
}

/**
 * L'état signé du départ, que l'API rend dans le fragment à la page du lien (`src/http/embedded-signup-retour.ts`) : de quoi
 * repartir chez Meta sans le jeton. `null` : rien à reprendre, ou une API d'avant (le fragment est alors vide, ou à Facebook).
 */
export function etatDeReprise(retour: RetourMeta | null, fragment: string): string | null {
  if (retour === null || !ISSUES_REPRENABLES.includes(retour) || fragment.length > 1001) return null;
  return /^#([\w-]+\.[\w-]+)$/.exec(fragment)?.[1] ?? null;
}

/** Cette issue se reprend sur la page du lien, avec ce lien : ni reliée, ni à refaire depuis un autre appareil. */
export const seReprend = (retour: RetourMeta | null): boolean => retour !== null && retour !== 'ok' && retour !== 'a_activer' && retour !== 'plusieurs_comptes';

/**
 * Ce qu'il faut faire ensuite, sur la page du lien. Le lien sert encore, ou l'état du départ (`etatDeReprise`) : le bouton est dessous. Il ne sert plus (échu, ou un
 * autre onglet, qui n'a pas son jeton), ou il faut un autre appareil : un nouveau lien, demandé à l'IA par son nom quand le
 * serveur l'a accepté. `null` : rien à faire, le numéro est relié.
 */
export function suiteDuLien(retour: RetourMeta, o: { lienUtilisable: boolean; ia: string | null }): Texte | null {
  if (retour === 'ok' || retour === 'a_activer') return null;
  if (o.lienUtilisable && seReprend(retour)) return { fr: 'Reprenez la connexion ci-dessous.', en: 'Resume the connection below.' };
  return o.ia !== null
    ? { fr: 'Demandez un nouveau lien de connexion à {ia}.', en: 'Ask {ia} for a new connection link.' }
    : { fr: 'Demandez un nouveau lien de connexion à votre IA.', en: 'Ask your AI for a new connection link.' };
}
