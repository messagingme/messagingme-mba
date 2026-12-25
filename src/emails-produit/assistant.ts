import type { Langue } from '../../web/lib/partage/langues';

/**
 * NOTRE ASSISTANT WHATSAPP DANS LES E-MAILS D'AIDE À LA CONNEXION (Julien, 2026-12-24) : qui a fermé la console n'a plus notre
 * numéro sous les yeux. Le même encadré que dans la console (`web/components/AideParWhatsApp.tsx`, mêmes mots : un test compare).
 * 🔴 La personne nous écrit, jamais l'inverse. Le numéro vient du compte relié (`numeroMontre`) ; sans lui, rien ne s'écrit.
 */

/** Le numéro, prêt à lire, figé à l'émission avec les valeurs, comme l'appareil. Absent : l'e-mail part sans l'encadré. */
export const CLE_ASSISTANT = '_assistant';
/** Pour l'aperçu de `/ops` : la plage que l'Ofcom réserve à la fiction, personne ne la porte. */
export const NUMERO_EXEMPLE = '+44 20 7946 0123';

export const MOTS_ASSISTANT: Readonly<Record<Langue, { invite: string; precision: string; message: string }>> = {
  fr: { invite: 'Besoin d’aide ? Écrivez-nous sur WhatsApp :', precision: 'Notre assistant IA vous répond, et lit vos captures d’écran.', message: 'Bonjour, je n’arrive pas à relier mon numéro WhatsApp à Messaging Me.' },
  en: { invite: 'Need help? Write to us on WhatsApp:', precision: 'Our AI assistant answers you, and reads your screenshots.', message: 'Hello, I cannot connect my WhatsApp number to Messaging Me.' },
  es: { invite: '¿Necesita ayuda? Escríbanos por WhatsApp:', precision: 'Nuestro asistente de IA le responde y lee sus capturas de pantalla.', message: 'Hola, no consigo conectar mi número de WhatsApp a Messaging Me.' },
  pt: { invite: 'Precisa de ajuda? Escreva para nós no WhatsApp:', precision: 'Nosso assistente de IA responde e lê suas capturas de tela.', message: 'Olá, não consigo conectar meu número do WhatsApp à Messaging Me.' },
  de: { invite: 'Brauchen Sie Hilfe? Schreiben Sie uns auf WhatsApp:', precision: 'Unser KI-Assistent antwortet Ihnen und liest Ihre Screenshots.', message: 'Hallo, ich kann meine WhatsApp-Nummer nicht mit Messaging Me verbinden.' },
  it: { invite: 'Ha bisogno di aiuto? Ci scriva su WhatsApp:', precision: 'Il nostro assistente IA le risponde e legge i suoi screenshot.', message: 'Buongiorno, non riesco a collegare il mio numero WhatsApp a Messaging Me.' },
  tr: { invite: 'Yardıma mı ihtiyacınız var? Bize WhatsApp’tan yazın:', precision: 'Yapay zeka asistanımız size yanıt verir ve ekran görüntülerinizi okur.', message: 'Merhaba, WhatsApp numaramı Messaging Me’ye bağlayamıyorum.' },
  id: { invite: 'Perlu bantuan? Tulis kepada kami di WhatsApp:', precision: 'Asisten AI kami menjawab Anda, dan membaca tangkapan layar Anda.', message: 'Halo, saya tidak dapat menghubungkan nomor WhatsApp saya ke Messaging Me.' },
  ar: { invite: 'هل تحتاج إلى مساعدة؟ راسلنا على WhatsApp:', precision: 'يجيبك مساعدنا بالذكاء الاصطناعي ويقرأ لقطات شاشتك.', message: 'مرحبًا، لا أستطيع ربط رقم WhatsApp الخاص بي بـ Messaging Me.' },
};

export interface AssistantDansEmail { invite: string; numero: string; url: string; precision: string }

/** L'encadré, dans la langue de l'e-mail ; `null` sans numéro lisible. Le lien ouvre WhatsApp, le message déjà écrit. */
export function assistantEcrit(numero: string | undefined, langue: Langue): AssistantDansEmail | null {
  const chiffres = (numero ?? '').replace(/\D/g, '');
  if (!numero || chiffres === '') return null;
  const { invite, precision, message } = MOTS_ASSISTANT[langue];
  return { invite, precision, numero, url: `https://wa.me/${chiffres}?text=${encodeURIComponent(message)}` };
}
