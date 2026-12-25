import { renderBrandedEmail } from '../support/email-templates';
import { escapeHtml } from '../crm/render';
import { PHRASES } from '../emails-produit/rendu';
import { HEURES_LIEN_INSCRIPTION, JOURS_LIEN_RELANCE } from '../../web/lib/partage/inscription';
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
  id: {
    sujet: 'Konfirmasi alamat Anda untuk membuat ruang kerja Messaging Me',
    titre: 'Buat ruang kerja Messaging Me Anda',
    corps: 'Ada permintaan pembuatan ruang kerja Messaging Me dengan alamat ini. Untuk membuat ruang kerja Anda, buka tautan ini: di sana Anda memilih namanya dan kata sandi Anda.',
    duree: `Tautan berlaku selama ${HEURES_LIEN_INSCRIPTION} jam dan hanya dapat dipakai sekali.`,
    ignorer: 'Jika Anda tidak membuat permintaan ini, abaikan pesan ini: tidak ada yang akan dibuat.',
    bouton: 'Buat ruang kerja saya',
    pied: 'Messaging Me, platform percakapan untuk WhatsApp.',
  },
  ar: {
    sujet: 'أكّد عنوانك لإنشاء مساحة عملك على Messaging Me',
    titre: 'أنشئ مساحة عملك على Messaging Me',
    corps: 'تلقّينا طلبًا لإنشاء مساحة عمل على Messaging Me بهذا العنوان. لإنشاء مساحة عملك، افتح هذا الرابط: ستختار فيه اسمها وكلمة مرورك.',
    duree: `الرابط صالح لمدة ${HEURES_LIEN_INSCRIPTION} ساعة ويُستخدم مرة واحدة فقط.`,
    ignorer: 'إذا لم تكن أنت من قدّم هذا الطلب، فتجاهل هذه الرسالة: لن يُنشأ أي شيء.',
    bouton: 'إنشاء مساحة عملي',
    pied: 'Messaging Me، منصة المحادثات على WhatsApp.',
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

interface TextesRelance { sujet: string; titre: string; corps: string }

/**
 * LES DEUX RELANCES D'UNE INSCRIPTION SANS SUITE (2026-12-23, `relance-inscription.ts`). 🔴 La même règle que le premier e-mail :
 * aucun texte saisi. La seconde dit qu'elle est la dernière, et chacune dit comment faire effacer son adresse.
 */
const RELANCES: Readonly<Record<Langue, { 1: TextesRelance; 2: TextesRelance; duree: string; ignorer: string }>> = {
  fr: {
    1: {
      sujet: 'Votre espace Messaging Me vous attend, il reste un clic',
      titre: 'Il reste un clic',
      corps: 'Vous avez laissé votre adresse pour créer un espace Messaging Me, mais il n’est pas encore ouvert. Ouvrez ce lien, choisissez son nom et votre mot de passe, et c’est prêt. Commencer est gratuit, sans carte bancaire.',
    },
    2: {
      sujet: 'Dernier rappel : votre espace Messaging Me n’est pas encore ouvert',
      titre: 'Toujours envie d’essayer ?',
      corps: 'Votre espace Messaging Me n’est toujours pas ouvert. Pour répondre à vos clients sur WhatsApp, vous-même ou avec un agent IA, il suffit d’ouvrir ce lien. Commencer est gratuit, sans carte bancaire. C’est notre dernier message à ce sujet.',
    },
    duree: `Le lien est valable ${JOURS_LIEN_RELANCE} jours et ne sert qu’une fois.`,
    ignorer: 'Ce n’était pas vous ? Cliquez sur « Ne plus recevoir ces e-mails », en bas de ce message : votre adresse sera effacée.',
  },
  en: {
    1: {
      sujet: 'Your Messaging Me workspace is waiting, one click to go',
      titre: 'One click to go',
      corps: 'You left your address to create a Messaging Me workspace, but it is not open yet. Open this link, choose its name and your password, and you are ready. It is free to start, no credit card needed.',
    },
    2: {
      sujet: 'Last reminder: your Messaging Me workspace is not open yet',
      titre: 'Still want to try it?',
      corps: 'Your Messaging Me workspace is still not open. To reply to your customers on WhatsApp, yourself or with an AI agent, just open this link. It is free to start, no credit card needed. This is our last message about it.',
    },
    duree: `The link is valid for ${JOURS_LIEN_RELANCE} days and works only once.`,
    ignorer: 'Not you? Click “Stop receiving these e-mails” at the bottom of this message: your address will be erased.',
  },
  es: {
    1: {
      sujet: 'Su espacio de Messaging Me le espera, solo falta un clic',
      titre: 'Solo falta un clic',
      corps: 'Dejó su dirección para crear un espacio de Messaging Me, pero todavía no está abierto. Abra este enlace, elija su nombre y su contraseña, y listo. Empezar es gratis, sin tarjeta bancaria.',
    },
    2: {
      sujet: 'Último recordatorio: su espacio de Messaging Me aún no está abierto',
      titre: '¿Todavía quiere probarlo?',
      corps: 'Su espacio de Messaging Me sigue sin abrirse. Para responder a sus clientes en WhatsApp, usted mismo o con un agente de IA, basta con abrir este enlace. Empezar es gratis, sin tarjeta bancaria. Es nuestro último mensaje sobre este tema.',
    },
    duree: `El enlace es válido durante ${JOURS_LIEN_RELANCE} días y solo sirve una vez.`,
    ignorer: '¿No fue usted? Haga clic en «Dejar de recibir estos correos», al final de este mensaje: su dirección se borrará.',
  },
  pt: {
    1: {
      sujet: 'Seu espaço no Messaging Me está esperando, falta só um clique',
      titre: 'Falta só um clique',
      corps: 'Você deixou seu endereço para criar um espaço no Messaging Me, mas ele ainda não está aberto. Abra este link, escolha o nome do espaço e a sua senha, e pronto. Começar é grátis, sem cartão de crédito.',
    },
    2: {
      sujet: 'Último lembrete: seu espaço no Messaging Me ainda não está aberto',
      titre: 'Ainda quer experimentar?',
      corps: 'Seu espaço no Messaging Me continua sem ser aberto. Para responder aos seus clientes no WhatsApp, você mesmo ou com um agente de IA, basta abrir este link. Começar é grátis, sem cartão de crédito. Esta é a nossa última mensagem sobre o assunto.',
    },
    duree: `O link é válido por ${JOURS_LIEN_RELANCE} dias e só funciona uma vez.`,
    ignorer: 'Não foi você? Clique em “Parar de receber estes e-mails”, no fim desta mensagem: seu endereço será apagado.',
  },
  de: {
    1: {
      sujet: 'Ihr Messaging Me-Arbeitsbereich wartet, nur noch ein Klick',
      titre: 'Nur noch ein Klick',
      corps: 'Sie haben Ihre Adresse hinterlassen, um einen Messaging Me-Arbeitsbereich zu erstellen, aber er ist noch nicht geöffnet. Öffnen Sie diesen Link, wählen Sie den Namen und Ihr Passwort, und schon ist alles bereit. Der Start ist kostenlos und ohne Kreditkarte.',
    },
    2: {
      sujet: 'Letzte Erinnerung: Ihr Messaging Me-Arbeitsbereich ist noch nicht geöffnet',
      titre: 'Möchten Sie es noch ausprobieren?',
      corps: 'Ihr Messaging Me-Arbeitsbereich ist immer noch nicht geöffnet. Um Ihren Kunden auf WhatsApp zu antworten, selbst oder mit einem KI-Agenten, öffnen Sie einfach diesen Link. Der Start ist kostenlos und ohne Kreditkarte. Dies ist unsere letzte Nachricht dazu.',
    },
    duree: `Der Link ist ${JOURS_LIEN_RELANCE} Tage gültig und funktioniert nur einmal.`,
    ignorer: 'Das waren nicht Sie? Klicken Sie unten in dieser Nachricht auf „Diese E-Mails nicht mehr erhalten“: Ihre Adresse wird gelöscht.',
  },
  it: {
    1: {
      sujet: 'Il suo spazio Messaging Me la aspetta, manca solo un clic',
      titre: 'Manca solo un clic',
      corps: 'Ha lasciato il suo indirizzo per creare uno spazio Messaging Me, ma non è ancora aperto. Apra questo link, scelga il nome dello spazio e la sua password, ed è pronto. Iniziare è gratis, senza carta di credito.',
    },
    2: {
      sujet: 'Ultimo promemoria: il suo spazio Messaging Me non è ancora aperto',
      titre: 'Vuole ancora provarlo?',
      corps: 'Il suo spazio Messaging Me non è ancora stato aperto. Per rispondere ai suoi clienti su WhatsApp, di persona o con un agente IA, basta aprire questo link. Iniziare è gratis, senza carta di credito. È il nostro ultimo messaggio in merito.',
    },
    duree: `Il link è valido per ${JOURS_LIEN_RELANCE} giorni e funziona una sola volta.`,
    ignorer: 'Non è stato lei? Clicchi su «Non ricevere più queste e-mail», in fondo a questo messaggio: il suo indirizzo verrà cancellato.',
  },
  tr: {
    1: {
      sujet: 'Messaging Me çalışma alanınız sizi bekliyor, tek bir tıklama kaldı',
      titre: 'Tek bir tıklama kaldı',
      corps: 'Bir Messaging Me çalışma alanı oluşturmak için adresinizi bıraktınız, ancak alanınız henüz açılmadı. Bu bağlantıyı açın, alanın adını ve parolanızı seçin, hepsi bu. Başlamak ücretsizdir, kredi kartı gerekmez.',
    },
    2: {
      sujet: 'Son hatırlatma: Messaging Me çalışma alanınız henüz açılmadı',
      titre: 'Hâlâ denemek ister misiniz?',
      corps: 'Messaging Me çalışma alanınız hâlâ açılmadı. Müşterilerinize WhatsApp üzerinden kendiniz ya da bir yapay zekâ temsilcisiyle yanıt vermek için bu bağlantıyı açmanız yeterli. Başlamak ücretsizdir, kredi kartı gerekmez. Bu konudaki son mesajımızdır.',
    },
    duree: `Bağlantı ${JOURS_LIEN_RELANCE} gün geçerlidir ve yalnızca bir kez kullanılabilir.`,
    ignorer: 'Bu siz değil miydiniz? Bu mesajın altındaki “Bu e-postaları artık alma” bağlantısına tıklayın: adresiniz silinir.',
  },
  id: {
    1: {
      sujet: 'Ruang kerja Messaging Me Anda menunggu, tinggal satu klik',
      titre: 'Tinggal satu klik',
      corps: 'Anda meninggalkan alamat untuk membuat ruang kerja Messaging Me, tetapi ruang kerja itu belum dibuka. Buka tautan ini, pilih namanya dan kata sandi Anda, lalu semuanya siap. Memulai itu gratis, tanpa kartu kredit.',
    },
    2: {
      sujet: 'Pengingat terakhir: ruang kerja Messaging Me Anda belum dibuka',
      titre: 'Masih ingin mencobanya?',
      corps: 'Ruang kerja Messaging Me Anda masih belum dibuka. Untuk membalas pelanggan di WhatsApp, sendiri atau dengan agen AI, cukup buka tautan ini. Memulai itu gratis, tanpa kartu kredit. Ini pesan terakhir kami tentang hal ini.',
    },
    duree: `Tautan berlaku selama ${JOURS_LIEN_RELANCE} hari dan hanya dapat dipakai sekali.`,
    ignorer: 'Bukan Anda? Klik “Berhenti menerima email ini” di bagian bawah pesan ini: alamat Anda akan dihapus.',
  },
  ar: {
    1: {
      sujet: 'مساحة عملك على Messaging Me بانتظارك، بقيت نقرة واحدة',
      titre: 'بقيت نقرة واحدة',
      corps: 'تركت عنوانك لإنشاء مساحة عمل على Messaging Me، لكنها لم تُفتح بعد. افتح هذا الرابط، واختر اسمها وكلمة مرورك، وستكون جاهزة. البدء مجاني، من دون بطاقة مصرفية.',
    },
    2: {
      sujet: 'تذكير أخير: مساحة عملك على Messaging Me لم تُفتح بعد',
      titre: 'هل ما زلت ترغب في التجربة؟',
      corps: 'مساحة عملك على Messaging Me لم تُفتح حتى الآن. للرد على عملائك عبر WhatsApp، بنفسك أو بمساعدة وكيل ذكاء اصطناعي، يكفي أن تفتح هذا الرابط. البدء مجاني، من دون بطاقة مصرفية. هذه آخر رسالة نرسلها إليك بهذا الشأن.',
    },
    duree: `الرابط صالح لمدة ${JOURS_LIEN_RELANCE} أيام ويُستخدم مرة واحدة فقط.`,
    ignorer: 'لم تكن أنت؟ انقر على «إيقاف استلام هذه الرسائل» في أسفل هذه الرسالة: سيُحذف عنوانك.',
  },
};

/** `arret` : l'adresse signée qui arrête les relances et efface l'adresse (`jetonArretRelance`). */
export function emailRelance(langue: Langue, relance: 1 | 2, lien: string, arret: string): EmailInscription & { headers: Record<string, string> } {
  const t = RELANCES[langue];
  const { sujet, titre, corps } = t[relance];
  const { bouton, pied } = TEXTES[langue];
  const phrases = PHRASES[langue];
  return {
    subject: sujet,
    text: `${corps}\n\n${lien}\n\n${t.duree}\n${t.ignorer}\n\n${phrases.desinscriptionTexte} ${arret}`,
    html: renderBrandedEmail({
      langue,
      title: titre,
      bodyHtml: `<p>${escapeHtml(corps)}</p><p>${escapeHtml(t.ignorer)}</p>`,
      ctaLabel: bouton,
      ctaUrl: lien,
      preheader: t.duree,
      footnote: t.duree,
      pied,
      desinscription: { texte: phrases.desinscription, url: arret },
    }),
    headers: { 'List-Unsubscribe': `<${arret}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    tags: [{ ...ETIQUETTE_INSCRIPTION }],
  };
}
