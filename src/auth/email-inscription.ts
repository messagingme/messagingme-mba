import { renderBrandedEmail } from '../support/email-templates';
import { escapeHtml } from '../crm/render';
import { HEURES_LIEN_INSCRIPTION } from '../../web/lib/partage/inscription';
import type { Langue } from '../../web/lib/partage/langues';

/**
 * L'E-MAIL DU LIEN D'INSCRIPTION (lot identité B). Il part vers une adresse saisie par n'importe qui, qui n'a peut-être
 * rien demandé : 🔴 il ne reprend AUCUN texte saisi (ni nom d'espace, ni nom), sinon nos e-mails transporteraient le
 * message d'un anonyme, signé Messaging Me. Au vouvoiement, comme la console, dans la langue de la page qui a
 * fait la demande. Sans « Business Agent » dans l'en-tête : c'est le nom du produit de Meta.
 */

/** L'étiquette Resend de ces e-mails, que le webhook de Resend lit pour compter leurs rebonds et leurs plaintes. */
export const ETIQUETTE_INSCRIPTION = { name: 'categorie', value: 'inscription' } as const;

export interface EmailInscription {
  subject: string;
  text: string;
  html: string;
  tags: Array<{ name: string; value: string }>;
}

interface TextesInscription {
  sujet: string; titre: string; corps: string; duree: string; ignorer: string; bouton: string; pied: string;
}

const TEXTES: Readonly<Record<Langue, TextesInscription>> = {
  fr: {
    sujet: 'Confirmez votre adresse pour créer votre espace Messaging Me',
    titre: 'Créez votre espace Messaging Me',
    corps: 'Une demande de création d’un espace Messaging Me a été faite avec cette adresse. Pour créer votre espace, ouvrez ce lien : vous y choisirez son nom et votre mot de passe.',
    duree: `Le lien est valable ${HEURES_LIEN_INSCRIPTION} heures et ne sert qu’une fois.`,
    ignorer: 'Si vous n’êtes pas à l’origine de cette demande, ignorez ce message : rien ne sera créé.',
    bouton: 'Créer mon espace',
    pied: 'Messaging Me, la plateforme conversationnelle WhatsApp.',
  },
  en: {
    sujet: 'Confirm your address to create your Messaging Me workspace',
    titre: 'Create your Messaging Me workspace',
    corps: 'A request to create a Messaging Me workspace was made with this address. To create your workspace, open this link: you will choose its name and your password there.',
    duree: `The link is valid for ${HEURES_LIEN_INSCRIPTION} hours and works only once.`,
    ignorer: 'If you did not make this request, ignore this message: nothing will be created.',
    bouton: 'Create my workspace',
    pied: 'Messaging Me, the WhatsApp conversational platform.',
  },
  es: {
    sujet: 'Confirme su dirección para crear su espacio de Messaging Me',
    titre: 'Cree su espacio de Messaging Me',
    corps: 'Se ha solicitado la creación de un espacio de Messaging Me con esta dirección. Para crear su espacio, abra este enlace: allí elegirá su nombre y su contraseña.',
    duree: `El enlace es válido durante ${HEURES_LIEN_INSCRIPTION} horas y solo sirve una vez.`,
    ignorer: 'Si no ha hecho usted esta solicitud, ignore este mensaje: no se creará nada.',
    bouton: 'Crear mi espacio',
    pied: 'Messaging Me, la plataforma conversacional de WhatsApp.',
  },
  pt: {
    sujet: 'Confirme seu endereço para criar seu espaço no Messaging Me',
    titre: 'Crie seu espaço no Messaging Me',
    corps: 'Foi feito um pedido de criação de um espaço no Messaging Me com este endereço. Para criar seu espaço, abra este link: nele você escolhe o nome do espaço e a sua senha.',
    duree: `O link é válido por ${HEURES_LIEN_INSCRIPTION} horas e só funciona uma vez.`,
    ignorer: 'Se você não fez este pedido, ignore esta mensagem: nada será criado.',
    bouton: 'Criar meu espaço',
    pied: 'Messaging Me, a plataforma conversacional do WhatsApp.',
  },
  de: {
    sujet: 'Bestätigen Sie Ihre Adresse, um Ihren Messaging Me-Arbeitsbereich zu erstellen',
    titre: 'Erstellen Sie Ihren Messaging Me-Arbeitsbereich',
    corps: 'Mit dieser Adresse wurde angefordert, einen Messaging Me-Arbeitsbereich zu erstellen. Öffnen Sie dazu diesen Link: Dort wählen Sie den Namen des Arbeitsbereichs und Ihr Passwort.',
    duree: `Der Link ist ${HEURES_LIEN_INSCRIPTION} Stunden gültig und funktioniert nur einmal.`,
    ignorer: 'Wenn diese Anforderung nicht von Ihnen stammt, ignorieren Sie diese Nachricht: Es wird nichts erstellt.',
    bouton: 'Meinen Arbeitsbereich erstellen',
    pied: 'Messaging Me, die Konversationsplattform für WhatsApp.',
  },
  it: {
    sujet: 'Confermi il suo indirizzo per creare il suo spazio Messaging Me',
    titre: 'Crei il suo spazio Messaging Me',
    corps: 'È stata richiesta la creazione di uno spazio Messaging Me con questo indirizzo. Per creare il suo spazio, apra questo link: lì sceglierà il nome dello spazio e la sua password.',
    duree: `Il link è valido per ${HEURES_LIEN_INSCRIPTION} ore e funziona una sola volta.`,
    ignorer: 'Se non ha fatto lei questa richiesta, ignori questo messaggio: non verrà creato nulla.',
    bouton: 'Crea il mio spazio',
    pied: 'Messaging Me, la piattaforma conversazionale per WhatsApp.',
  },
  tr: {
    sujet: 'Messaging Me çalışma alanınızı oluşturmak için adresinizi onaylayın',
    titre: 'Messaging Me çalışma alanınızı oluşturun',
    corps: 'Bu adresle bir Messaging Me çalışma alanı oluşturma isteği yapıldı. Çalışma alanınızı oluşturmak için bu bağlantıyı açın: adını ve parolanızı orada seçersiniz.',
    duree: `Bağlantı ${HEURES_LIEN_INSCRIPTION} saat geçerlidir ve yalnızca bir kez kullanılabilir.`,
    ignorer: 'Bu isteği siz yapmadıysanız bu mesajı dikkate almayın: hiçbir şey oluşturulmaz.',
    bouton: 'Çalışma alanımı oluştur',
    pied: 'Messaging Me, WhatsApp için konuşma platformu.',
  },
};

/** Le lien de la page qui consomme le jeton : jeton dans le chemin, comme `/reset`, éprouvé par les messageries. */
export function lienInscription(appUrl: string, jeton: string, langue: Langue): string {
  return `${appUrl.replace(/\/+$/, '')}/signup/confirm/${encodeURIComponent(jeton)}?lang=${langue}`;
}

export function emailInscription(langue: Langue, lien: string): EmailInscription {
  const t = TEXTES[langue];
  return {
    subject: t.sujet,
    text: `${t.corps}\n\n${lien}\n\n${t.duree}\n${t.ignorer}`,
    html: renderBrandedEmail({
      langue,
      title: t.titre,
      bodyHtml: `<p>${escapeHtml(t.corps)}</p><p>${escapeHtml(t.ignorer)}</p>`,
      ctaLabel: t.bouton,
      ctaUrl: lien,
      preheader: t.duree,
      footnote: t.duree,
      pied: t.pied,
    }),
    tags: [{ ...ETIQUETTE_INSCRIPTION }],
  };
}
