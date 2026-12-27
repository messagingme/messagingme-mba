import { messageDe } from '../lib/erreur';
import { adresseDeReponse, type PgFilsEmail } from './fils.pg';
import { texteDuHtml, TEXTE_EMAIL_MAX } from './lecture';
import type { PreparedEmailSender } from './resolver';
import type { SmtpMessage } from './smtp';

/**
 * L'ENVOI DU BLOC « ENVOI DE MAIL », ET SON ADRESSE DE RÉPONSE. Une boîte qui range les réponses dans l'Inbox écrit au contact avec une
 * adresse qui désigne sa conversation ; toute autre envoie comme avant.
 *
 * 🔴 L'adresse de réponse n'est donnée qu'au CONTACT (l'adresse du champ `email` de sa fiche) : un autre destinataire du bloc qui
 * répondrait parlerait à sa place dans sa conversation. Les autres reçoivent leur propre envoi, avec l'adresse de réponse de la boîte.
 */
export interface DepsAllerRetour {
  /** Cette boîte range-t-elle les réponses dans l'Inbox (son réglage, et l'offre de l'espace) ? */
  rangeLesReponses(tenantId: string, emailAccountId: string): Promise<boolean>;
  /** Le domaine des adresses de réponse de cet espace ; `null` : la réception est coupée sur l'instance, le mail part comme avant. */
  domaine(tenantId: string): Promise<string | null>;
  fils: Pick<PgFilsEmail, 'ouvrir' | 'inscrireEnvoi'>;
}

const memeAdresse = (a: string, b: string | null | undefined): boolean => a.trim().toLowerCase() === (b ?? '').trim().toLowerCase();

export async function envoyerMailDuBloc(deps: DepsAllerRetour, send: PreparedEmailSender, e: {
  tenantId: string; waId: string; emailAccountId: string;
  /** Au moins une. */
  adresses: readonly string[]; emailDuContact: string | null | undefined;
  message: Pick<SmtpMessage, 'subject' | 'text' | 'html'>;
}): Promise<void> {
  /**
   * 🔴 Le 1er en « À », les suivants en copie cachée : les destinataires peuvent être des clients, et les
   * mettre tous en « À » exposerait leurs adresses les uns aux autres (fuite de données personnelles).
   */
  const ensemble = async (adresses: readonly string[]): Promise<void> => {
    const [premier, ...caches] = adresses;
    if (premier !== undefined) await send({ to: premier, ...(caches.length > 0 ? { bcc: caches } : {}), ...e.message });
  };
  const contact = e.adresses.find((a) => memeAdresse(a, e.emailDuContact));
  const fil = contact === undefined ? null : await ouvrirLeFil(deps, e);
  if (contact === undefined || fil === null) return ensemble(e.adresses);

  await send({ to: contact, replyTo: fil.adresse, ...e.message });
  const texte = (e.message.text ?? texteDuHtml(e.message.html ?? '')).slice(0, TEXTE_EMAIL_MAX);
  // Le mail est parti : une trace ratée ne doit pas le faire passer pour un échec.
  await deps.fils.inscrireEnvoi(fil.jeton, { sujet: e.message.subject, texte, origine: 'scenario', operateur: null }).catch((err: unknown) => {
    // eslint-disable-next-line no-console
    console.error('email: envoi non inscrit dans la conversation:', messageDe(err));
  });
  await ensemble(e.adresses.filter((a) => a !== contact));
}

/** Le fil et son adresse, ou `null` : la boîte ne range pas les réponses, ou la base n'a pas répondu (le mail part quand même). */
async function ouvrirLeFil(
  deps: DepsAllerRetour, e: { tenantId: string; waId: string; emailAccountId: string; message: { subject: string } },
): Promise<{ jeton: string; adresse: string } | null> {
  try {
    if (!(await deps.rangeLesReponses(e.tenantId, e.emailAccountId))) return null;
    const domaine = await deps.domaine(e.tenantId);
    if (domaine === null) return null;
    const jeton = await deps.fils.ouvrir(e.tenantId, e.waId, e.emailAccountId, e.message.subject);
    return { jeton, adresse: adresseDeReponse(jeton, domaine) };
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('email: adresse de réponse non posée, le mail part sans elle:', messageDe(err));
    return null;
  }
}
