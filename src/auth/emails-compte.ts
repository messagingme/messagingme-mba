import { libelleInvitant } from '../../web/lib/partage/invitation';
import type { Langue } from '../../web/lib/partage/langues';
import { auNomDe, type Signature } from '../agences/signature';
import { escapeHtml } from '../crm/render';
import { nomPresentable } from '../lib/nom-presentable';
import { renderBrandedEmail } from '../support/email-templates';

/**
 * LES DEUX E-MAILS DE COMPTE : l'invitation d'un membre et le mot de passe oublié, dans la langue de la personne qui les
 * reçoit (`identities.langue`). Une adresse invitée pour la première fois reçoit celle de la personne qui l'invite.
 */
export interface EmailCompte { subject: string; text: string; html: string }

export interface Invitation {
  /** Nom de la personne qui invite. Vide ou null : son adresse seule, ou une phrase générique. */
  inviterName?: string | null;
  /**
   * L'adresse du compte qui invite, toujours montrée à côté du nom (lot identité C) : un nom se choisit librement, une
   * usurpation se voit à l'adresse.
   */
  inviterEmail?: string | null;
  /** Nom de l'espace. Vide ou null : phrase générique sans nom d'espace. */
  workspaceName?: string | null;
  /** Le lien de la page de l'invitation. */
  acceptUrl: string;
  /** Le rôle enregistré (`admin`, `manager` ou `agent`). */
  role: string;
}

interface TextesInvitation {
  /** L'accroche, selon ce qu'on sait : qui invite, dans quel espace. Les deux arrivent prêts à écrire. */
  accroche(qui: string, espace: string): string;
  titre(espace: string): string;
  role(role: string): string;
  roles: Readonly<Record<string, string>>;
  entrer: string;
  lien: string;
  bouton: string;
  duree: string;
  pied: string;
}

const INVITATION: Readonly<Record<Langue, TextesInvitation>> = {
  fr: {
    accroche: (qui, espace) => (qui && espace ? `${qui} vous invite à rejoindre l’espace ${espace} sur Messaging Me.`
      : espace ? `Vous êtes invité à rejoindre l’espace ${espace} sur Messaging Me.`
        : qui ? `${qui} vous invite à rejoindre son espace de travail sur Messaging Me.`
          : 'Vous êtes invité à rejoindre un espace de travail sur Messaging Me.'),
    titre: (espace) => (espace ? `Rejoignez ${espace} sur Messaging Me` : 'Rejoignez votre équipe sur Messaging Me'),
    role: (role) => `Vous y rejoindrez l’équipe avec le rôle ${role}.`,
    roles: { admin: 'administrateur', manager: 'manager', agent: 'agent' },
    entrer: 'Le bouton ci-dessous ouvre l’invitation : vous y entrez avec Google ou avec un mot de passe.',
    lien: 'Ouvrez ce lien pour rejoindre l’espace, avec Google ou avec un mot de passe :',
    bouton: 'Rejoindre l’espace',
    duree: 'Ce lien d’invitation est valable 7 jours.',
    pied: 'Messaging Me, la plateforme conversationnelle WhatsApp. Si vous n’attendiez pas ce message, ignorez-le.',
  },
  en: {
    accroche: (qui, espace) => (qui && espace ? `${qui} invites you to join the ${espace} workspace on Messaging Me.`
      : espace ? `You are invited to join the ${espace} workspace on Messaging Me.`
        : qui ? `${qui} invites you to join their workspace on Messaging Me.`
          : 'You are invited to join a workspace on Messaging Me.'),
    titre: (espace) => (espace ? `Join ${espace} on Messaging Me` : 'Join your team on Messaging Me'),
    role: (role) => `You will join the team with the ${role} role.`,
    roles: { admin: 'administrator', manager: 'manager', agent: 'agent' },
    entrer: 'The button below opens the invitation: you join with Google or with a password.',
    lien: 'Open this link to join the workspace, with Google or with a password:',
    bouton: 'Join the workspace',
    duree: 'This invitation link is valid for 7 days.',
    pied: 'Messaging Me, the WhatsApp conversational platform. If you were not expecting this message, ignore it.',
  },
  es: {
    accroche: (qui, espace) => (qui && espace ? `${qui} le invita a unirse al espacio ${espace} en Messaging Me.`
      : espace ? `Ha recibido una invitación para unirse al espacio ${espace} en Messaging Me.`
        : qui ? `${qui} le invita a unirse a su espacio en Messaging Me.`
          : 'Ha recibido una invitación para unirse a un espacio en Messaging Me.'),
    titre: (espace) => (espace ? `Únase a ${espace} en Messaging Me` : 'Únase a su equipo en Messaging Me'),
    role: (role) => `Se unirá al equipo con el rol de ${role}.`,
    roles: { admin: 'administrador', manager: 'responsable', agent: 'agente' },
    entrer: 'El botón de abajo abre la invitación: puede entrar con Google o con una contraseña.',
    lien: 'Abra este enlace para unirse al espacio, con Google o con una contraseña:',
    bouton: 'Unirse al espacio',
    duree: 'Este enlace de invitación es válido durante 7 días.',
    pied: 'Messaging Me, la plataforma conversacional de WhatsApp. Si no esperaba este mensaje, ignórelo.',
  },
  pt: {
    accroche: (qui, espace) => (qui && espace ? `${qui} convida você para entrar no espaço ${espace} no Messaging Me.`
      : espace ? `Você recebeu um convite para entrar no espaço ${espace} no Messaging Me.`
        : qui ? `${qui} convida você para entrar no espaço dele no Messaging Me.`
          : 'Você recebeu um convite para entrar em um espaço no Messaging Me.'),
    titre: (espace) => (espace ? `Entre no espaço ${espace} no Messaging Me` : 'Entre na sua equipe no Messaging Me'),
    role: (role) => `Você entrará na equipe com a função de ${role}.`,
    roles: { admin: 'administrador', manager: 'gestor', agent: 'atendente' },
    entrer: 'O botão abaixo abre o convite: você entra com o Google ou com uma senha.',
    lien: 'Abra este link para entrar no espaço, com o Google ou com uma senha:',
    bouton: 'Entrar no espaço',
    duree: 'Este link de convite é válido por 7 dias.',
    pied: 'Messaging Me, a plataforma conversacional do WhatsApp. Se você não esperava esta mensagem, ignore-a.',
  },
  de: {
    accroche: (qui, espace) => (qui && espace ? `${qui} lädt Sie ein, dem Arbeitsbereich ${espace} auf Messaging Me beizutreten.`
      : espace ? `Sie sind eingeladen, dem Arbeitsbereich ${espace} auf Messaging Me beizutreten.`
        : qui ? `${qui} lädt Sie in einen Arbeitsbereich auf Messaging Me ein.`
          : 'Sie sind eingeladen, einem Arbeitsbereich auf Messaging Me beizutreten.'),
    titre: (espace) => (espace ? `Treten Sie ${espace} auf Messaging Me bei` : 'Treten Sie Ihrem Team auf Messaging Me bei'),
    role: (role) => `Ihre Rolle im Team: ${role}.`,
    roles: { admin: 'Administrator', manager: 'Manager', agent: 'Agent' },
    entrer: 'Die Schaltfläche unten öffnet die Einladung: Sie treten mit Google oder mit einem Passwort bei.',
    lien: 'Öffnen Sie diesen Link, um dem Arbeitsbereich mit Google oder mit einem Passwort beizutreten:',
    bouton: 'Arbeitsbereich beitreten',
    duree: 'Dieser Einladungslink ist 7 Tage gültig.',
    pied: 'Messaging Me, die Konversationsplattform für WhatsApp. Wenn Sie diese Nachricht nicht erwartet haben, ignorieren Sie sie.',
  },
  it: {
    accroche: (qui, espace) => (qui && espace ? `${qui} la invita a entrare nello spazio ${espace} su Messaging Me.`
      : espace ? `Ha ricevuto un invito a entrare nello spazio ${espace} su Messaging Me.`
        : qui ? `${qui} la invita a entrare nel proprio spazio su Messaging Me.`
          : 'Ha ricevuto un invito a entrare in uno spazio su Messaging Me.'),
    titre: (espace) => (espace ? `Entri in ${espace} su Messaging Me` : 'Entri nel suo team su Messaging Me'),
    role: (role) => `Entrerà nel team con il ruolo di ${role}.`,
    roles: { admin: 'amministratore', manager: 'responsabile', agent: 'operatore' },
    entrer: 'Il pulsante qui sotto apre l’invito: può entrare con Google o con una password.',
    lien: 'Apra questo link per entrare nello spazio, con Google o con una password:',
    bouton: 'Entra nello spazio',
    duree: 'Questo link di invito è valido per 7 giorni.',
    pied: 'Messaging Me, la piattaforma conversazionale per WhatsApp. Se non aspettava questo messaggio, lo ignori.',
  },
  tr: {
    accroche: (qui, espace) => (qui && espace ? `${qui} sizi Messaging Me’de ${espace} çalışma alanına katılmaya davet ediyor.`
      : espace ? `Messaging Me’de ${espace} çalışma alanına katılmaya davet edildiniz.`
        : qui ? `${qui} sizi Messaging Me’deki çalışma alanına katılmaya davet ediyor.`
          : 'Messaging Me’de bir çalışma alanına katılmaya davet edildiniz.'),
    titre: (espace) => (espace ? `Messaging Me’de ${espace} çalışma alanına katılın` : 'Messaging Me’de ekibinize katılın'),
    role: (role) => `Ekipteki rolünüz: ${role}.`,
    roles: { admin: 'yönetici', manager: 'müdür', agent: 'temsilci' },
    entrer: 'Aşağıdaki düğme daveti açar: Google ile ya da bir parolayla katılırsınız.',
    lien: 'Çalışma alanına Google ile ya da bir parolayla katılmak için bu bağlantıyı açın:',
    bouton: 'Çalışma alanına katıl',
    duree: 'Bu davet bağlantısı 7 gün geçerlidir.',
    pied: 'Messaging Me, WhatsApp için konuşma platformu. Bu mesajı beklemiyorsanız dikkate almayın.',
  },
  id: {
    accroche: (qui, espace) => (qui && espace ? `${qui} mengundang Anda bergabung ke ruang kerja ${espace} di Messaging Me.`
      : espace ? `Anda diundang bergabung ke ruang kerja ${espace} di Messaging Me.`
        : qui ? `${qui} mengundang Anda bergabung ke ruang kerjanya di Messaging Me.`
          : 'Anda diundang bergabung ke sebuah ruang kerja di Messaging Me.'),
    titre: (espace) => (espace ? `Bergabunglah dengan ${espace} di Messaging Me` : 'Bergabunglah dengan tim Anda di Messaging Me'),
    role: (role) => `Peran Anda di tim: ${role}.`,
    roles: { admin: 'administrator', manager: 'manajer', agent: 'agen' },
    entrer: 'Tombol di bawah membuka undangan: Anda bergabung dengan Google atau dengan kata sandi.',
    lien: 'Buka tautan ini untuk bergabung ke ruang kerja, dengan Google atau dengan kata sandi:',
    bouton: 'Bergabung ke ruang kerja',
    duree: 'Tautan undangan ini berlaku selama 7 hari.',
    pied: 'Messaging Me, platform percakapan untuk WhatsApp. Jika Anda tidak menunggu pesan ini, abaikan saja.',
  },
  ar: {
    accroche: (qui, espace) => (qui && espace ? `تلقّيت دعوة من ${qui} للانضمام إلى مساحة العمل ${espace} على Messaging Me.`
      : espace ? `أنت مدعوّ للانضمام إلى مساحة العمل ${espace} على Messaging Me.`
        : qui ? `تلقّيت دعوة من ${qui} للانضمام إلى مساحة العمل على Messaging Me.`
          : 'أنت مدعوّ للانضمام إلى مساحة عمل على Messaging Me.'),
    titre: (espace) => (espace ? `انضمّ إلى ${espace} على Messaging Me` : 'انضمّ إلى فريقك على Messaging Me'),
    role: (role) => `دورك في الفريق: ${role}.`,
    roles: { admin: 'مسؤول', manager: 'مدير', agent: 'موظف خدمة العملاء' },
    entrer: 'يفتح الزر أدناه الدعوة: يمكنك الدخول بحساب Google أو بكلمة مرور.',
    lien: 'افتح هذا الرابط للانضمام إلى مساحة العمل، بحساب Google أو بكلمة مرور:',
    bouton: 'الانضمام إلى مساحة العمل',
    duree: 'رابط الدعوة هذا صالح لمدة 7 أيام.',
    pied: 'Messaging Me، منصة المحادثات على WhatsApp. إذا لم تكن تنتظر هذه الرسالة، فتجاهلها.',
  },
};

/** Dans un corps HTML déjà échappé, le nom de l'agence (saisi par elle) s'échappe aussi. */
const enHtml = (html: string, s: Signature | null): string => auNomDe(html, s && { ...s, nom: escapeHtml(s.nom) });

/** Chez une agence, on entre par mot de passe : Google n’y est pas proposé (`GoogleButton`). */
const SANS_GOOGLE: Readonly<Record<Langue, { entrer: string; lien: string }>> = {
  fr: { entrer: 'Le bouton ci-dessous ouvre l’invitation : vous y entrez avec un mot de passe.', lien: 'Ouvrez ce lien pour rejoindre l’espace :' },
  en: { entrer: 'The button below opens the invitation: you join with a password.', lien: 'Open this link to join the workspace:' },
  es: { entrer: 'El botón de abajo abre la invitación: puede entrar con una contraseña.', lien: 'Abra este enlace para unirse al espacio:' },
  pt: { entrer: 'O botão abaixo abre o convite: você entra com uma senha.', lien: 'Abra este link para entrar no espaço:' },
  de: { entrer: 'Die Schaltfläche unten öffnet die Einladung: Sie treten mit einem Passwort bei.', lien: 'Öffnen Sie diesen Link, um dem Arbeitsbereich beizutreten:' },
  it: { entrer: 'Il pulsante qui sotto apre l’invito: può entrare con una password.', lien: 'Apra questo link per entrare nello spazio:' },
  tr: { entrer: 'Aşağıdaki düğme daveti açar: bir parolayla katılırsınız.', lien: 'Çalışma alanına katılmak için bu bağlantıyı açın:' },
  id: { entrer: 'Tombol di bawah membuka undangan: Anda bergabung dengan kata sandi.', lien: 'Buka tautan ini untuk bergabung ke ruang kerja:' },
  ar: { entrer: 'يفتح الزر أدناه الدعوة: يمكنك الدخول بكلمة مرور.', lien: 'افتح هذا الرابط للانضمام إلى مساحة العمل:' },
};

/** L'invitation d'un membre. L'appel reste neutre (« Rejoindre l'espace ») : la page demande, selon l'adresse, Google ou un mot de passe. */
export function emailInvitation(langue: Langue, i: Invitation, signature: Signature | null = null): EmailCompte {
  const t = signature === null ? INVITATION[langue] : { ...INVITATION[langue], ...SANS_GOOGLE[langue] };
  const n = (texte: string): string => auNomDe(texte, signature);
  // 🔴 Le filet de l'envoi : le nom d'un membre et celui d'un espace se choisissent librement et arrivent chez une personne qui
  // ne les a pas choisis. Un nom qui imite une autre marque, ou qui porte un lien ou un numéro, tombe : l'adresse de qui invite
  // reste, la formule sans nom d'espace aussi.
  const qui = libelleInvitant(nomPresentable(i.inviterName) ? i.inviterName : null, i.inviterEmail);
  const espace = nomPresentable(i.workspaceName) ? i.workspaceName.trim() : '';
  const role = t.roles[i.role] ?? i.role;
  const gras = (v: string) => (v ? `<strong>${escapeHtml(v)}</strong>` : '');
  const titre = n(t.titre(espace));
  const mot = signature?.invitation ?? '';
  return {
    subject: titre,
    text: `${n(t.accroche(qui, espace))}\n\n${mot && `${mot}\n\n`}${t.lien}\n${i.acceptUrl}\n\n${t.duree}`,
    html: renderBrandedEmail({
      langue,
      title: titre,
      bodyHtml: `<p style="margin:0 0 14px 0;">${enHtml(t.accroche(gras(qui), gras(espace)), signature)}</p>\n`
        + (mot && `<p style="margin:0 0 14px 0;">${escapeHtml(mot).replaceAll('\n', '<br>')}</p>\n`)
        + `<p style="margin:0 0 14px 0;">${t.role(gras(role))} ${t.entrer}</p>`,
      ctaLabel: t.bouton,
      ctaUrl: i.acceptUrl,
      preheader: n(t.accroche(qui, espace)),
      footnote: t.duree,
      pied: n(t.pied),
      signature,
    }),
  };
}

interface TextesReinitialisation { sujet: string; corps: string; bouton: string; duree: string; ignorer: string; pied: string }

const REINITIALISATION: Readonly<Record<Langue, TextesReinitialisation>> = {
  fr: {
    sujet: 'Réinitialisez votre mot de passe Messaging Me',
    corps: 'Vous avez demandé à réinitialiser votre mot de passe. Ouvrez ce lien pour en choisir un nouveau.',
    bouton: 'Choisir un nouveau mot de passe',
    duree: 'Le lien est valable 1 heure.',
    ignorer: 'Si vous n’êtes pas à l’origine de cette demande, ignorez ce message : votre mot de passe ne change pas.',
    pied: 'Messaging Me, la plateforme conversationnelle WhatsApp.',
  },
  en: {
    sujet: 'Reset your Messaging Me password',
    corps: 'You asked to reset your password. Open this link to choose a new one.',
    bouton: 'Choose a new password',
    duree: 'The link is valid for 1 hour.',
    ignorer: 'If you did not make this request, ignore this message: your password does not change.',
    pied: 'Messaging Me, the WhatsApp conversational platform.',
  },
  es: {
    sujet: 'Restablezca su contraseña de Messaging Me',
    corps: 'Ha solicitado restablecer su contraseña. Abra este enlace para elegir una nueva.',
    bouton: 'Elegir una nueva contraseña',
    duree: 'El enlace es válido durante 1 hora.',
    ignorer: 'Si no ha hecho usted esta solicitud, ignore este mensaje: su contraseña no cambia.',
    pied: 'Messaging Me, la plataforma conversacional de WhatsApp.',
  },
  pt: {
    sujet: 'Redefina sua senha do Messaging Me',
    corps: 'Você pediu para redefinir sua senha. Abra este link para escolher uma nova.',
    bouton: 'Escolher uma nova senha',
    duree: 'O link é válido por 1 hora.',
    ignorer: 'Se você não fez este pedido, ignore esta mensagem: sua senha não muda.',
    pied: 'Messaging Me, a plataforma conversacional do WhatsApp.',
  },
  de: {
    sujet: 'Setzen Sie Ihr Messaging Me-Passwort zurück',
    corps: 'Sie haben angefordert, Ihr Passwort zurückzusetzen. Öffnen Sie diesen Link, um ein neues zu wählen.',
    bouton: 'Neues Passwort wählen',
    duree: 'Der Link ist 1 Stunde gültig.',
    ignorer: 'Wenn diese Anforderung nicht von Ihnen stammt, ignorieren Sie diese Nachricht: Ihr Passwort ändert sich nicht.',
    pied: 'Messaging Me, die Konversationsplattform für WhatsApp.',
  },
  it: {
    sujet: 'Reimposti la sua password Messaging Me',
    corps: 'Ha chiesto di reimpostare la sua password. Apra questo link per sceglierne una nuova.',
    bouton: 'Scegliere una nuova password',
    duree: 'Il link è valido per 1 ora.',
    ignorer: 'Se non ha fatto lei questa richiesta, ignori questo messaggio: la sua password non cambia.',
    pied: 'Messaging Me, la piattaforma conversazionale per WhatsApp.',
  },
  tr: {
    sujet: 'Messaging Me parolanızı sıfırlayın',
    corps: 'Parolanızı sıfırlamak istediniz. Yeni bir parola seçmek için bu bağlantıyı açın.',
    bouton: 'Yeni parola seç',
    duree: 'Bağlantı 1 saat geçerlidir.',
    ignorer: 'Bu isteği siz yapmadıysanız bu mesajı dikkate almayın: parolanız değişmez.',
    pied: 'Messaging Me, WhatsApp için konuşma platformu.',
  },
  id: {
    sujet: 'Atur ulang kata sandi Messaging Me Anda',
    corps: 'Anda meminta pengaturan ulang kata sandi. Buka tautan ini untuk memilih kata sandi baru.',
    bouton: 'Pilih kata sandi baru',
    duree: 'Tautan berlaku selama 1 jam.',
    ignorer: 'Jika Anda tidak membuat permintaan ini, abaikan pesan ini: kata sandi Anda tidak berubah.',
    pied: 'Messaging Me, platform percakapan untuk WhatsApp.',
  },
  ar: {
    sujet: 'أعد تعيين كلمة مرورك على Messaging Me',
    corps: 'طلبت إعادة تعيين كلمة مرورك. افتح هذا الرابط لاختيار كلمة مرور جديدة.',
    bouton: 'اختيار كلمة مرور جديدة',
    duree: 'الرابط صالح لمدة ساعة واحدة.',
    ignorer: 'إذا لم تكن أنت من قدّم هذا الطلب، فتجاهل هذه الرسالة: لن تتغيّر كلمة مرورك.',
    pied: 'Messaging Me، منصة المحادثات على WhatsApp.',
  },
};

/** Le mot de passe oublié. Aucune valeur saisie n'y entre, seulement notre lien. */
export function emailReinitialisation(langue: Langue, lien: string, signature: Signature | null = null): EmailCompte {
  const t = REINITIALISATION[langue];
  const sujet = auNomDe(t.sujet, signature);
  return {
    subject: sujet,
    text: `${t.corps}\n\n${lien}\n\n${t.duree}\n${t.ignorer}`,
    html: renderBrandedEmail({
      langue, title: sujet, bodyHtml: `<p>${escapeHtml(t.corps)}</p><p>${escapeHtml(t.ignorer)}</p>`,
      ctaLabel: t.bouton, ctaUrl: lien, preheader: t.duree, footnote: t.duree, pied: auNomDe(t.pied, signature), signature,
    }),
  };
}
