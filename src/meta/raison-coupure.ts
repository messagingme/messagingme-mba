import type { Langue } from '../../web/lib/partage/langues';

/**
 * POURQUOI META A COUPÉ LA LIAISON d'un numéro gardé dans l'application WhatsApp Business, en une phrase pour le client.
 * Les raisons sont celles de `disconnection_info.reason` (page « Onboard WhatsApp Business app users » de Meta, relue le
 * 2026-12-22). Une seule table pour l'e-mail, la console et Claude. Jamais le mot « coexistence » : c'est face au client.
 * La console lit le français et l'anglais, et traduit par son dictionnaire (`web/lib/langues/`) : les autres langues
 * servent l'e-mail, et `tests/raison-coupure.test.ts` exige le même texte des deux côtés.
 */
export type CauseCoupure = Readonly<Record<Langue, string>>;

const CAUSES: ReadonlyMap<string, CauseCoupure> = new Map([
  ['PRIMARY_INACTIVITY', {
    fr: 'L’application WhatsApp Business n’a pas été ouverte sur votre téléphone depuis environ deux semaines.',
    en: 'The WhatsApp Business app has not been opened on your phone for about two weeks.',
    es: 'La aplicación WhatsApp Business no se ha abierto en su teléfono desde hace unas dos semanas.',
    pt: 'O app WhatsApp Business não é aberto no seu celular há cerca de duas semanas.',
    de: 'Die WhatsApp Business-App wurde auf Ihrem Telefon seit etwa zwei Wochen nicht geöffnet.',
    it: 'L’app WhatsApp Business non viene aperta sul telefono da circa due settimane.',
    tr: 'WhatsApp Business uygulaması yaklaşık iki haftadır telefonunuzda açılmadı.',
    id: 'Aplikasi WhatsApp Business belum dibuka di ponsel Anda selama sekitar dua minggu.',
    ar: 'لم يُفتح تطبيق WhatsApp Business على هاتفك منذ أسبوعين تقريبًا.',
  }],
  ['COMPANION_INACTIVITY', {
    fr: 'Un appareil lié à votre compte WhatsApp est resté inactif environ 30 jours.',
    en: 'A device linked to your WhatsApp account stayed inactive for about 30 days.',
    es: 'Un dispositivo vinculado a su cuenta de WhatsApp ha estado inactivo unos 30 días.',
    pt: 'Um aparelho conectado à sua conta do WhatsApp ficou inativo por cerca de 30 dias.',
    de: 'Ein mit Ihrem WhatsApp-Konto verknüpftes Gerät war etwa 30 Tage lang inaktiv.',
    it: 'Un dispositivo collegato al suo account WhatsApp è rimasto inattivo per circa 30 giorni.',
    tr: 'WhatsApp hesabınıza bağlı bir cihaz yaklaşık 30 gün etkin olmadı.',
    id: 'Perangkat yang tertaut ke akun WhatsApp Anda tidak aktif selama sekitar 30 hari.',
    ar: 'ظلّ جهاز مرتبط بحسابك على WhatsApp غير نشط لمدة 30 يومًا تقريبًا.',
  }],
  ['BUSINESS_DOWNGRADE', {
    fr: 'Le numéro a été enregistré dans l’application WhatsApp ordinaire. Vérifiez qu’il est de nouveau dans WhatsApp Business avant de continuer.',
    en: 'The number was registered in the regular WhatsApp app. Check that it is back in WhatsApp Business before you continue.',
    es: 'El número se registró en la aplicación WhatsApp normal. Compruebe que está de nuevo en WhatsApp Business antes de continuar.',
    pt: 'O número foi registrado no app WhatsApp comum. Verifique se ele voltou para o WhatsApp Business antes de continuar.',
    de: 'Die Nummer wurde in der normalen WhatsApp-App registriert. Prüfen Sie, ob sie wieder in WhatsApp Business ist, bevor Sie fortfahren.',
    it: 'Il numero è stato registrato nell’app WhatsApp normale. Verifichi che sia di nuovo in WhatsApp Business prima di continuare.',
    tr: 'Numara standart WhatsApp uygulamasına kaydedildi. Devam etmeden önce WhatsApp Business’a geri döndüğünü kontrol edin.',
    id: 'Nomor ini didaftarkan di aplikasi WhatsApp biasa. Pastikan nomor sudah kembali ke WhatsApp Business sebelum melanjutkan.',
    ar: 'سُجِّل الرقم في تطبيق WhatsApp العادي. تأكّد من أنه عاد إلى WhatsApp Business قبل المتابعة.',
  }],
  ['CHANGE_NUMBER', {
    fr: 'Le numéro de votre compte WhatsApp a été changé dans l’application. Écrivez-nous depuis la page Support avant de continuer.',
    en: 'The number of your WhatsApp account was changed in the app. Write to us from the Support page before you continue.',
    es: 'El número de su cuenta de WhatsApp se cambió en la aplicación. Escríbanos desde la página Soporte antes de continuar.',
    pt: 'O número da sua conta do WhatsApp foi alterado no app. Escreva para nós pela página Suporte antes de continuar.',
    de: 'Die Nummer Ihres WhatsApp-Kontos wurde in der App geändert. Schreiben Sie uns über die Seite „Support“, bevor Sie fortfahren.',
    it: 'Il numero del suo account WhatsApp è stato cambiato nell’app. Ci scriva dalla pagina Assistenza prima di continuare.',
    tr: 'WhatsApp hesabınızın numarası uygulamada değiştirildi. Devam etmeden önce Destek sayfasından bize yazın.',
    id: 'Nomor akun WhatsApp Anda telah diganti di aplikasi. Hubungi kami dari halaman Dukungan sebelum melanjutkan.',
    ar: 'تغيّر رقم حسابك على WhatsApp في التطبيق. راسلنا من صفحة الدعم قبل المتابعة.',
  }],
  ['ACCOUNT_DISCONNECTED', {
    fr: 'Le compte WhatsApp a été supprimé, ou déconnecté par WhatsApp.',
    en: 'The WhatsApp account was deleted, or disconnected by WhatsApp.',
    es: 'La cuenta de WhatsApp fue eliminada, o desconectada por WhatsApp.',
    pt: 'A conta do WhatsApp foi excluída, ou desconectada pelo WhatsApp.',
    de: 'Das WhatsApp-Konto wurde gelöscht oder von WhatsApp getrennt.',
    it: 'L’account WhatsApp è stato eliminato, o disconnesso da WhatsApp.',
    tr: 'WhatsApp hesabı silindi veya WhatsApp tarafından bağlantısı kesildi.',
    id: 'Akun WhatsApp telah dihapus, atau diputus oleh WhatsApp.',
    ar: 'حُذف حساب WhatsApp، أو فصله WhatsApp.',
  }],
  ['USER_RE_REGISTERED', {
    fr: 'Le numéro a été enregistré de nouveau dans l’application, par exemple sur un nouveau téléphone.',
    en: 'The number was registered again in the app, for example on a new phone.',
    es: 'El número se registró de nuevo en la aplicación, por ejemplo en un teléfono nuevo.',
    pt: 'O número foi registrado de novo no app, por exemplo em um celular novo.',
    de: 'Die Nummer wurde in der App erneut registriert, zum Beispiel auf einem neuen Telefon.',
    it: 'Il numero è stato registrato di nuovo nell’app, per esempio su un nuovo telefono.',
    tr: 'Numara uygulamada yeniden kaydedildi, örneğin yeni bir telefonda.',
    id: 'Nomor ini didaftarkan lagi di aplikasi, misalnya di ponsel baru.',
    ar: 'سُجِّل الرقم مجددًا في التطبيق، على هاتف جديد مثلًا.',
  }],
]);

/** Sans raison, ou avec une raison que Meta aurait ajoutée depuis : on ne devine pas, on cite les cas courants. */
const CAUSE_INCONNUE: CauseCoupure = {
  fr: 'Cela arrive par exemple quand l’application n’est pas ouverte pendant environ deux semaines, ou quand le numéro passe dans l’application WhatsApp ordinaire.',
  en: 'This happens for example when the app is not opened for about two weeks, or when the number moves to the regular WhatsApp app.',
  es: 'Esto ocurre, por ejemplo, cuando la aplicación no se abre durante unas dos semanas, o cuando el número pasa a la aplicación WhatsApp normal.',
  pt: 'Isso acontece, por exemplo, quando o app não é aberto por cerca de duas semanas, ou quando o número passa para o app WhatsApp comum.',
  de: 'Das passiert zum Beispiel, wenn die App etwa zwei Wochen lang nicht geöffnet wird oder wenn die Nummer in die normale WhatsApp-App wechselt.',
  it: 'Succede per esempio quando l’app non viene aperta per circa due settimane, o quando il numero passa all’app WhatsApp normale.',
  tr: 'Bu, örneğin uygulama yaklaşık iki hafta açılmadığında veya numara standart WhatsApp uygulamasına geçtiğinde olur.',
  id: 'Ini terjadi misalnya saat aplikasi tidak dibuka selama sekitar dua minggu, atau saat nomor pindah ke aplikasi WhatsApp biasa.',
  ar: 'يحدث ذلك مثلًا عندما لا يُفتح التطبيق لمدة أسبوعين تقريبًا، أو عندما ينتقل الرقم إلى تطبيق WhatsApp العادي.',
};

export function causeDeCoupure(raison: string | null | undefined): CauseCoupure {
  return CAUSES.get(raison ?? '') ?? CAUSE_INCONNUE;
}
