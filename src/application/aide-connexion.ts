import { appareilDe } from '../../web/lib/partage/parcours-connexion';
import { estUuid } from '../http/scope';
import { appliquerConsentement, depsConsentementDe, type DepsConsentement } from '../api/consentement';
import type { AuditSink } from '../audit/journal';
import type { ContactUpsert } from '../crm/import';
import { journaliser } from '../lib/journal';
import type { DemandePremierMessage, RefusPremier, ResultatPremier } from './premier-message';

/**
 * L'AIDE WHATSAPP À LA CONNEXION DU NUMÉRO (plan validé par Julien le 2026-12-22). Avant d'ouvrir la fenêtre de Meta, le
 * client peut laisser son numéro WhatsApp « pour l'aider si ça bloque ». Deux minutes après un échec, un quart d'heure après
 * une fenêtre qui ne dit rien, sans numéro relié, un message part de l'espace d'aide, dont l'agent IA répond ensuite seul.
 *
 * 🔴 UNE AIDE PAR ESPACE ET PAR PERSONNE, `parJour` au plus, et WHATSAPP OU E-MAIL, JAMAIS LES DEUX : tant que WhatsApp
 * tient l'aide (`TIENT_L_AIDE`), l'e-mail d'aide (`src/emails-produit/aide-connexion.ts`) se tait ; WhatsApp ne peut pas (refus de la porte, plafond,
 * message refusé), il part à la place, une seule fois (son occasion en base).
 *
 * 🔴 CHAQUE GESTE SE REJOUE. L'état s'écrit APRÈS le geste, et le geste est idempotent (la clé unique du premier message,
 * l'occasion de l'e-mail) : un arrêt entre les deux laisse l'état d'avant, que la passe suivante reprend sans rien doubler.
 */

/** L'espace d'aide tel que `ESPACE_AIDE_WHATSAPP` le désigne ; vide ou mal formé, `null` : tout est éteint. */
export const espaceAideDe = (valeur: string): string | null => (estUuid(valeur) ? valeur : null);

export const LANGUES_AIDE = ['fr', 'en', 'es', 'pt', 'de', 'it', 'tr'] as const;
export type LangueAide = (typeof LANGUES_AIDE)[number];

/** 🔴 La liste du CHECK de la migration 0370, que `tests/aide-connexion.test.ts` compare. */
export const ETATS_AIDE = ['attente', 'en_file', 'envoyee', 'par_email', 'reliee'] as const;
export type EtatAide = (typeof ETATS_AIDE)[number];
/** WhatsApp tient l'aide de l'espace, ou l'a donnée : l'e-mail se tait. */
export const TIENT_L_AIDE: ReadonlySet<EtatAide> = new Set(['attente', 'en_file', 'envoyee']);

/**
 * Après un échec que la fenêtre a DIT (`ECHECS_DITS`). Mesuré sur 21 jours le 2026-12-23 : 4 liens perdus sur 31 aboutissent
 * seuls en cinq minutes, 6 en quinze. Attendre un quart d'heure ne servait qu'à laisser la personne partir.
 */
export const AIDE_APRES_ECHEC_MS = 2 * 60_000;
/** Une fenêtre sans nouvelle est peut-être en train d'aboutir : 25 connexions réussies sur 30 finissent en moins d'un quart d'heure (même mesure). */
export const AIDE_FENETRE_OUVERTE_MS = 15 * 60_000;
/** Au-delà, le message n'a plus de sens : les workers étaient arrêtés, ou l'aide éteinte. */
export const AIDE_PERIMEE_MS = 24 * 3_600_000;
const JOUR_MS = 24 * 3_600_000;

/** Le premier message, validé par Julien en français le 2026-12-22 ; « STOP » est reconnu tel quel dans toutes les langues. */
export const TEXTES_AIDE: Record<LangueAide, string> = {
  fr: 'Bonjour, ici l’assistant IA de Messaging Me. Vous étiez en train de relier votre numéro WhatsApp et la connexion n’est '
    + 'pas allée au bout. Quel écran voyez-vous ? Répondez ici, je vous guide pas à pas. (STOP pour ne plus recevoir de message.)',
  en: 'Hello, this is Messaging Me’s AI assistant. You were connecting your WhatsApp number and the connection did not finish. '
    + 'Which screen do you see? Reply here and I will guide you step by step. (STOP to receive no more messages.)',
  es: 'Hola, soy el asistente de IA de Messaging Me. Estaba conectando su número de WhatsApp y la conexión no llegó a '
    + 'terminar. ¿Qué pantalla ve? Responda aquí y le guío paso a paso. (STOP para no recibir más mensajes.)',
  pt: 'Olá, aqui é o assistente de IA da Messaging Me. Você estava conectando seu número do WhatsApp e a conexão não foi '
    + 'concluída. Qual tela você vê? Responda aqui e eu guio você passo a passo. (STOP para não receber mais mensagens.)',
  de: 'Guten Tag, hier ist der KI-Assistent von Messaging Me. Sie waren dabei, Ihre WhatsApp-Nummer zu verbinden, und die '
    + 'Verbindung wurde nicht abgeschlossen. Welchen Bildschirm sehen Sie? Antworten Sie hier, ich führe Sie Schritt für '
    + 'Schritt. (STOP, um keine Nachrichten mehr zu erhalten.)',
  it: 'Buongiorno, sono l’assistente IA di Messaging Me. Stava collegando il suo numero WhatsApp e il collegamento non è stato '
    + 'completato. Quale schermata vede? Risponda qui e la guido passo dopo passo. (STOP per non ricevere più messaggi.)',
  tr: 'Merhaba, ben Messaging Me’nin yapay zekâ asistanıyım. WhatsApp numaranızı bağlıyordunuz ve bağlantı tamamlanmadı. '
    + 'Hangi ekranı görüyorsunuz? Buradan yanıtlayın, size adım adım yol göstereyim. (Başka mesaj almamak için STOP yazın.)',
};

/** Une aide à donner : le client a laissé son numéro, et sa dernière fenêtre de Meta a échoué ou ne dit plus rien. */
export interface AideEchue {
  tenantId: string;
  /** Le nom de l'espace, pour la fiche de l'espace d'aide. */
  espace: string;
  waId: string;
  langue: LangueAide;
  /** La dernière étape de fenêtre, ou le numéro laissé après elle. */
  depuis: Date;
  /** Ce que l'agent sait de l'essai : la dernière étape de fenêtre, l'écran où Meta l'a vue fermée, l'agent du navigateur. */
  etape: string | null;
  ecran: string | null;
  agent: string | null;
  /** Sa dernière fenêtre garde l'application WhatsApp Business : la seule voie qu'on aide par WhatsApp. */
  coexistence: boolean;
  /** Son message est déjà en file : la passe précédente s'est arrêtée avant de l'écrire. */
  dejaEnFile: boolean;
  /** Ce numéro a déjà reçu l'aide, pour un autre espace. */
  dejaAide: boolean;
}

/** Où en est la personne qui répond à l'espace d'aide. `tenantId` `null` : on lui a écrit, il y a trop longtemps pour le suivre. */
export interface SuiviAide {
  tenantId: string | null;
  /** Sa dernière étape de fenêtre (`ETAPES_FENETRE`), l'écran où Meta l'a vue fermée, le code d'erreur de Meta. */
  etape: string | null;
  ecran: string | null;
  code: string | null;
  at: Date | null;
}

export interface AidesConnexion {
  /** Le client laisse son numéro, ou le corrige ; sans effet une fois l'aide partie. */
  laisser(tenantId: string, waId: string, langue: LangueAide): Promise<void>;
  /** Le client vide le champ : son accord tombe avec la ligne ; sans effet une fois l'aide partie. */
  retirer(tenantId: string): Promise<void>;
  etat(tenantId: string): Promise<EtatAide | null>;
  /** Les aides dont la dernière étape a plus de `echecMs` si elle dit un échec, de `ouverteMs` sinon. */
  echues(espaceAide: string, echecMs: number, ouverteMs: number): Promise<AideEchue[]>;
  /** Les aides dont le message a eu son issue ; une aide `envoyee` revient si WhatsApp l'a refusée après coup. */
  issues(espaceAide: string): Promise<Array<{ tenantId: string; partie: boolean; issue: string }>>;
  marquer(tenantId: string, etat: EtatAide, motif: string | null): Promise<void>;
  /** La personne qui écrit à l'espace d'aide ; `null` : l'aide ne lui a jamais écrit. */
  suivi(espaceAide: string, waId: string): Promise<SuiviAide | null>;
  /** Les messages d'aide mis en file depuis `ms`. */
  comptees(espaceAide: string, ms: number): Promise<number>;
  /** Efface les numéros laissés il y a plus de `jours` jours ; rend leur nombre. */
  effacerNumeros(jours: number): Promise<number>;
}

/** La clé du premier message : un espace n'en reçoit jamais deux. */
export const cleAide = (tenantId: string): string => `aide_connexion:${tenantId}`;

/** Le tag et la source de l'accord des fiches de l'espace d'aide. */
export const TAG_AIDE = 'aide-connexion';
export const SOURCE_AIDE = 'numéro laissé pour être aidé à la connexion';

/**
 * La fiche de la personne aidée, comme le dépôt de la vitrine (`depotSandbox`) : l'écriture de l'API publique, puis le
 * consentement par l'écriture dédiée, tracée avec sa source. 🔴 Un STOP n'est PAS levé : la porte le relit et refuse. Les
 * champs disent à l'agent où en est l'essai ; vides, ils n'écrasent rien.
 */
export function deposantDAide(
  contacts: Pick<DepsConsentement, 'ecrireConsentementParId'> & { upsertByPhoneReturningId(c: ContactUpsert): Promise<{ id: string }> },
  audit: AuditSink, espaceAide: string,
): DepsBalayageAide['deposerFiche'] {
  const consentement = depsConsentementDe(contacts, audit);
  return async (a) => {
    const champs = { aide_espace: a.espace, aide_langue: a.langue, aide_etape: a.etape, aide_ecran: a.ecran, aide_appareil: appareilDe(a.agent) };
    const { id } = await contacts.upsertByPhoneReturningId({
      tenantId: espaceAide, phoneE164: `+${a.waId}`, profileName: null, optInStatus: 'unknown', tags: [TAG_AIDE],
      fields: Object.fromEntries(Object.entries(champs).filter((c): c is [string, string] => c[1] !== null)),
    });
    await appliquerConsentement(consentement, espaceAide, id, 'opted_in', SOURCE_AIDE);
  };
}

export interface DepsBalayageAide {
  aides: Pick<AidesConnexion, 'echues' | 'issues' | 'marquer' | 'comptees'>;
  espaceAide: string;
  parJour: number;
  numeroRelie(tenantId: string): Promise<boolean>;
  /** La fiche de la personne dans l'espace d'aide, avec ce que l'agent doit savoir et son accord. Un STOP n'est jamais levé. */
  deposerFiche(a: AideEchue): Promise<void>;
  ecrirePremier(demande: DemandePremierMessage): Promise<ResultatPremier>;
  parEmail(tenantId: string): Promise<void>;
  maintenant?: () => Date;
}

type MotifEmail = RefusPremier | 'plafond' | 'deja_aide' | 'perimee' | 'hors_coexistence';

/** La passe : les issues d'abord, puis les aides échues. Une aide en échec n'arrête pas les autres, la passe suivante la reprend. */
export async function balayerAides(d: DepsBalayageAide): Promise<number> {
  const maintenant = (d.maintenant ?? (() => new Date()))();
  let traitees = 0;
  const chacune = async <T extends { tenantId: string }>(liste: readonly T[], geste: (a: T) => Promise<void>): Promise<void> => {
    for (const a of liste) {
      try {
        await geste(a);
        traitees += 1;
      } catch (err) {
        journaliser('error', 'aide_whatsapp_en_echec', { tenantId: a.tenantId, err });
      }
    }
  };
  const remplacer = async (tenantId: string, motif: string): Promise<void> => {
    await d.parEmail(tenantId);
    await d.aides.marquer(tenantId, 'par_email', motif);
  };

  await chacune(await d.aides.issues(d.espaceAide), async (i) => {
    // Un envoi incertain est peut-être arrivé : pas d'e-mail en plus.
    if (i.partie || i.issue === 'envoi_incertain') return d.aides.marquer(i.tenantId, 'envoyee', i.partie ? null : i.issue);
    return remplacer(i.tenantId, i.issue);
  });

  const echues = await d.aides.echues(d.espaceAide, AIDE_APRES_ECHEC_MS, AIDE_FENETRE_OUVERTE_MS);
  let duJour = echues.length > 0 ? await d.aides.comptees(d.espaceAide, JOUR_MS) : 0;
  // 🔴 `dejaAide` est lu une fois pour toute la liste : le même numéro laissé dans cinq espaces recevrait cinq messages.
  const servis = new Set<string>();
  await chacune(echues, async (a) => {
    if (await d.numeroRelie(a.tenantId)) return d.aides.marquer(a.tenantId, 'reliee', null);
    let motif: MotifEmail | null = null;
    // Une journée après (le worker arrêté, une fiche qui ne s'écrit pas), « quel écran voyez-vous ? » n'a plus de sens.
    if (maintenant.getTime() - a.depuis.getTime() > AIDE_PERIMEE_MS) motif = 'perimee';
    // 🔴 Seulement qui garde l'application (Julien, 2026-12-23) : on est sûr qu'il a WhatsApp Business, donc de l'y joindre.
    else if (!a.dejaEnFile && !a.coexistence) motif = 'hors_coexistence';
    else if (!a.dejaEnFile && (a.dejaAide || servis.has(a.waId))) motif = 'deja_aide';
    else if (!a.dejaEnFile && duJour >= d.parJour) motif = 'plafond';
    else {
      await d.deposerFiche(a);
      const r = await d.ecrirePremier({
        tenantId: d.espaceAide, cle: cleAide(a.tenantId), telephone: a.waId, texte: TEXTES_AIDE[a.langue],
        origine: 'aide_connexion', reference: a.tenantId, consentement: { mode: 'aide_connexion' },
      });
      if (r.ok) {
        if (!r.dejaEnFile) duJour += 1;
        servis.add(a.waId);
        return d.aides.marquer(a.tenantId, 'en_file', null);
      }
      motif = r.refus;
    }
    return remplacer(a.tenantId, motif);
  });
  return traitees;
}
