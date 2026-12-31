import { estAdresseDeVisiteur } from './identity';

/**
 * Le consentement d'un contact, côté reconnaissance : « cette personne demande-t-elle à ne plus rien recevoir ? ».
 * Vit ici, à côté de l'écriture qu'il commande (`setOptInByWaId`), pour que WhatsApp et RCS l'appliquent pareil.
 *
 * 🔴 Ce n'est pas le seul chemin d'opt-out (fiche contact, action en masse, bloc « Action » d'un scénario),
 * mais c'est le seul qui ne demande rien à l'opérateur : le respect d'un refus ne peut pas dépendre de ce que
 * chaque client aura pensé à câbler.
 */

/**
 * Le message demande-t-il l'arrêt des envois ? Ancré en début de message : « stop » n'importe où attraperait
 * « c'est du non-stop », et un faux positif désabonne en silence. L'ancrage ne protège pas tout : « arrêt
 * maladie » ou « stopper la commande » désabonnent aussi ; le resserrer ferait perdre « stop merci », un vrai
 * refus. Arbitrage produit en attente, comportement figé par `tests/consentement-observation.test.ts`.
 * « Je voudrais me désabonner » n'est pas reconnu : un humain ou une automation du client s'en charge.
 */
export function estDemandeArret(texte: string | null): boolean {
  if (!texte) return false;
  // « optout », « opt-out », « opt out » : le mot imprimé dans les modèles anglais. « Stopp » : stop, en allemand.
  return /^\s*(stopp?|stopper|unsubscribe|opt[\s-]?out|desabonner|désabonner|arret|arrêt)\b/i.test(texte.trim())
    || estMotDArretSeul(texte);
}

/**
 * Les mots du refus des autres langues de la console, ceux que les modèles de chaque pays impriment (« Responda SAIR »).
 * SEULS, ponctuation permise, jamais en tête de phrase comme les mots ci-dessus : « Cancelar o pedido » ou « Sair às
 * 15h » sont des messages ordinaires d'un client, qu'un ancrage en début de message désabonnerait en silence. Les
 * phrases de refus remontent par `estPeutEtreUnArret`.
 * 🔴 La liste vaut pour TOUS les espaces, quelle que soit leur langue. N'y entre ni un mot ordinaire ailleurs (« dur », stop
 * en turc ; « baja », acier en indonésien), ni un mot qui annule ou résilie autre chose que des messages (« iptal »,
 * « Darme de baja », « abbestellen », et « Cancelar », la réponse ordinaire à un rappel de rendez-vous : Julien, 2026-12-31) :
 * ceux-là remontent à confirmer.
 */
const ARRET_SEUL = new RegExp(`^\\s*(${[
  'sair|parar',
  'abmelden',
  'disiscrivi(mi|ti)?|disiscrivermi|disiscrizione',
  // İ et ı, que `i` ne rapproche pas de « i ».
  'ret|durdur|abonel[iİ]kten [çc][ıi]k',
  'berhenti|unreg',
  '[إا]يقاف|[أا]وقف',
  // Une seule classe à la fin : deux `\s*` autour de la ponctuation gèlent l'API sur un long blanc.
].join('|')})[\\s.!]*$`, 'i');
/** Partagée avec la réponse à un e-mail (`estUnStopParEmail`), qui n'admet aussi que le mot seul. */
export const estMotDArretSeul = (texte: string): boolean => ARRET_SEUL.test(texte);

/**
 * La règle élargie, qui ne désabonne personne : une observation, pas une décision. Elle remonte dans l'écran
 * Consentement les messages qu'elle aurait attrapés, sans rien écrire, pour calibrer sur de vrais messages.
 * Non ancrée, elle ne peut pas agir : un faux positif qui remonte une ligne ne coûte rien, le même qui
 * désabonne coûte un contact qui cesse de recevoir sans que personne le voie.
 */
export function estPeutEtreUnArret(texte: string | null): boolean {
  if (!texte) return false;
  // « İ » en minuscule laisse un point combinant, qui couperait les mots turcs.
  const t = texte.trim().toLowerCase().replace(/\u0307/g, '');
  if (t === '') return false;
  return [
    /d[eé]sabonn/,
    /unsubscribe/,
    /ne (plus|jamais) (me |m.)?(envoyer|ecrire|écrire|contacter|recevoir)/,
    // « ne m'envoyez plus », « ne me contactez jamais » : le français met le verbe avant « plus ».
    /ne (me |m.)?(envoyez|ecrivez|écrivez|contactez|sollicitez)\w* (plus|jamais|rien)/,
    /(plus|jamais) de (message|sms|pub|publicit)/,
    /arr[eê]tez? de (me |m.)?(parler|contacter|envoyer|[eé]crire|solliciter)/,
    /(retirez|supprimez|enlevez)[ -](moi|mon num)/,
    /(remove|delete) me/,
    /stop (me |sending|messages)/,
    /laissez[ -]moi tranquille/,
    /je (ne )?(veux|souhaite) (plus|pas) (de |recevoir|être|etre)/,
    // Le portugais du Brésil (2026-12-16) : les phrases de refus, que la règle qui agit ne prend que réduites au mot.
    /descadastr/,
    /n[aã]o (quero|desejo) (mais )?receber/,
    /^(sair|parar)\b.*\b(lista|receber|mensage)/,
    // Les autres langues de la console (2026-12-31), même principe.
    /no (quiero|deseo) (recibir|m[aá]s mensajes)/,
    /^cancelar[\s.!]*$/,
    /^[¡\s]*baja(?:[\s,.!]|por favor|gracias)*$/,
    /\b(dar(me|se|nos)?|da(d)?me|den?me) de baja/,
    /no me (escrib|env[ií]|contact|mand)\w* m[aá]s/,
    /no m[aá]s mensajes|desuscri|cancelar (la |mi )?suscripci[oó]n/,
    /abmeld|abbestell/,
    /melden sie mich .{0,30}\bab\b/,
    /keine (weiteren nachrichten|nachrichten mehr|(weitere )?werbung)/,
    /nicht mehr (kontaktier|anschreib|schreib)/,
    /disiscri|cancella(te)?mi\b|rimuov(i|ete)mi/,
    /(annull|cancell)\w* (la mia |l['’])?iscrizione/,
    /non (voglio|desidero|vorrei) (pi[uù] )?ricevere/,
    /non (mi |ci )?(scriv|contatt|mand|invi)\w* pi[uù]/,
    /abonelikten|aboneli[gğ]imi iptal|listeden [çc][ıi]k|^ret l[uü]tfen/,
    /mesajlar[ıi] durdur|(mesaj|sms)[^\s]{0,20} (almak )?istemiyorum/,
    /(mesaj|sms)[^\s]{0,20} (atma|gönderme|yazma)y[ıi]n/,
    /berhenti (ya\b|kirim|mengirim|berlangganan|langganan)|batalkan langganan/,
    /jangan (kirim|hubungi|chat)/,
    /(tidak|nggak|gak) (mau|ingin) (lagi )?(menerima|terima|dapat)/,
    /[إا]لغاء (ال)?[إا]شتراك/,
    /^توقف[\s.!]*$|توقف من فضلك|([إا]يقاف|[أا]وقفوا?) الرسائل/,
    /لا [أا](ريد|رغب).{0,20}(رسائل|رسالة|[إا]علانات)/,
    /لا ترسل/,
  ].some((r) => r.test(t));
}

/** Ce qu'un message entrant dit du consentement. */
export type VerdictArret = 'arret' | 'peut_etre' | 'non';

/**
 * Le verdict, en trois valeurs. 🔴 `peut_etre` n'est pas un `arret` faible : une ligne à faire lire par un
 * humain, rien de plus ; les confondre désabonnerait sur une règle jamais calibrée. La règle ancrée gagne
 * toujours : un message qui commence par « stop » est un arrêt.
 */
export function classerDemandeArret(texte: string | null): VerdictArret {
  if (estDemandeArret(texte)) return 'arret';
  return estPeutEtreUnArret(texte) ? 'peut_etre' : 'non';
}

/**
 * Ce message désabonne-t-il qui l'écrit ? Les messages TEXTE seulement, et le texte corrigé d'un message (`edit`) : un bouton porte son libellé
 * dans son texte, et « Stopper la simulation » ne désabonne personne. Sur le chat du site, « stop » est un mot ordinaire : rien n'y est envoyé à qui est parti.
 */
export function estUnStop(m: { waId: string; type: string; body: string | null }): boolean {
  return (m.type === 'text' || m.type === 'edit') && !estAdresseDeVisiteur(m.waId) && estDemandeArret(m.body);
}

/** La valeur écrite dans `contacts.opt_in_source` quand le refus vient d'un message WhatsApp entrant. */
export const SOURCE_STOP_WHATSAPP = 'whatsapp_stop';
/** La même, quand la personne a répondu STOP à un e-mail (`src/email/entrant.ts`). */
export const SOURCE_STOP_EMAIL = 'email_stop';
