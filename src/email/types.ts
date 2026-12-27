/**
 * Qui envoie pour la boîte : un serveur SMTP saisi par l'admin, ou le compte Gmail connecté par OAuth (envoi par l'API
 * Gmail, `src/email/gmail.ts`). Une boîte Gmail garde les colonnes d'une boîte SMTP (migration 0349) : `host`, `port`,
 * `secure` décrivent l'API, `username` et `fromAddress` portent l'adresse du compte, le « mot de passe » est le jeton de
 * rafraîchissement de Google.
 */
export type FournisseurBoite = 'smtp' | 'gmail';

export interface EmailAccount {
  id: string;
  tenantId: string;
  fournisseur: FournisseurBoite;
  /** Google a refusé le jeton de cette boîte Gmail (accès retiré, mot de passe changé) : à reconnecter. Toujours null en SMTP. */
  accesRetireLe: string | null;
  label: string;
  host: string;
  port: number;
  secure: boolean;
  username: string;
  fromAddress: string;
  fromName: string | null;
  replyTo: string | null;
  /** Les réponses des contacts arrivent dans leur conversation de l'Inbox (`src/email/aller-retour.ts`), à la place de `replyTo`. */
  reponsesDansInbox: boolean;
  verifiedAt: string | null;
  createdAt: string;
}

/** En mémoire uniquement, jamais sérialisé vers le client. Pour une boîte Gmail, `password` est le jeton de rafraîchissement. */
export interface DecryptedEmailAccount extends EmailAccount {
  password: string;
}

/** Le point d'accès d'une boîte Gmail, écrit dans ses colonnes SMTP : la boîte décrit ce qu'elle appelle vraiment. */
export const HOTE_API_GMAIL = 'gmail.googleapis.com';

export interface EmailAccountInput {
  label: string;
  host: string;
  port: number;
  secure: boolean;
  username: string;
  password: string;
  fromAddress: string;
  fromName?: string | null;
  replyTo?: string | null;
  reponsesDansInbox?: boolean;
}

/** Mise à jour : le mot de passe n'est re-chiffré que s'il est fourni. */
export type EmailAccountUpdate = Partial<EmailAccountInput>;

export type EmailTemplateFormat = 'basic' | 'html';

export interface EmailTemplate {
  id: string;
  tenantId: string;
  name: string;
  format: EmailTemplateFormat;
  subject: string;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export interface EmailTemplateInput {
  name: string;
  format: EmailTemplateFormat;
  subject: string;
  body: string;
}

/** Mise à jour partielle : seuls les champs fournis sont modifiés. */
export type EmailTemplateUpdate = Partial<EmailTemplateInput>;
