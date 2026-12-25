import { z } from 'zod';
import { journaliser } from '../lib/journal';
import { BALISES, type Langue } from '../../web/lib/partage/langues';
import type { ClesWoo, RefusWoo, WebhookWoo } from './api';
import { adresseReceptionWoo, nomApplicationWoo, PHRASE_AILLEURS, PHRASE_AUTRE_PLATEFORME } from './gestion';
import type { AdresseParEspace } from '../agences/adresses';
import type { PgWooStore } from './store.pg';
import type { MessageResend } from '../support/resend';

/**
 * LA FINALISATION D'UN BRANCHEMENT WOOCOMMERCE (plan 2026-12-05, lot 1, tâche 4) : le travail de la file
 * `woocommerce-branchement`, un job par retour de WooCommerce accepté.
 *
 * Dans l'ordre, et chaque étape rejouable sans rien doubler :
 *   1. 🔴 les clés éprouvées contre l'adresse DU JETON (`lireReglages`) : des clés valides d'une AUTRE boutique, postées
 *      avec un vrai jeton, n'ouvrent pas celle-ci, et rien n'est gardé (cas 3 de « À surveiller ») ;
 *   2. la boutique branchée (une plateforme par espace, une boutique dans un seul espace) ;
 *   3. nos webhooks `order.created` et `order.updated` : ceux qui livrent déjà à notre adresse ne sont pas recréés ;
 *      un échec laisse la boutique branchée, et l'état le dit (la relecture du lot 2 les recrée) ;
 *   4. l'e-mail de sécurité à l'adresse de la boutique, une fois par branchement (contre le hameçonnage) ;
 *   5. la demande close, ses clés en attente effacées.
 * Une panne de la boutique (cause `panne`) lève : pg-boss rejoue le job.
 */

export const FILE_WOO_BRANCHEMENT = 'woocommerce-branchement';
export const jobBranchementWoo = z.object({ tenantId: z.uuid(), empreinte: z.string().regex(/^[a-f0-9]{64}$/) });
export type JobBranchementWoo = z.infer<typeof jobBranchementWoo>;

/** Au-delà de ce nombre de branchements réussis sur 24 heures, l'e-mail de sécurité n'est plus envoyé (borne d'un relais). */
export const AVIS_PAR_JOUR_MAX = 3;
/** Le nom de l'espace dans l'e-mail est coupé comme sur l'écran « Approuver ». */
const NOM_ESPACE_MAX = 60;

/** Les deux sujets du lot 1 ; le lot 2 en traite les événements. */
export const SUJETS_WOO = ['order.created', 'order.updated'] as const;

export interface DepsFinalisationWoo {
  store: Pick<PgWooStore, 'autorisationRecue' | 'finirAutorisation' | 'connecter' | 'acces' | 'noterWebhooks' | 'reserverAvis' | 'lire' | 'nomEspace' | 'langueDe' | 'branchementsDuJour'>;
  sonder(adresse: string): Promise<{ ok: true; adresse: string; nom: string | null } | RefusWoo>;
  lireReglages(adresse: string, cles: ClesWoo): Promise<{ ok: true; devise: string | null; email: string | null } | RefusWoo>;
  listerNosWebhooks(adresse: string, cles: ClesWoo, url: string): Promise<{ ok: true; webhooks: WebhookWoo[] } | RefusWoo>;
  creerWebhook(adresse: string, cles: ClesWoo, w: { nom: string; topic: string; url: string; secret: string }): Promise<{ ok: true; id: number } | RefusWoo>;
  reactiverWebhook(adresse: string, cles: ClesWoo, id: number): Promise<{ ok: true } | RefusWoo>;
  /** `envoisResend.produit`, au nom de l'agence chez un marchand ; `null` = Resend absent de l'instance : l'e-mail est sauté, rien n'échoue. */
  envoyerEmail: ((tenantId: string, m: MessageResend) => Promise<{ id: string }>) | null;
  /** L'API vue par cet espace (`racinePublique`), et le nom du produit pour lui : la boutique les voit tous les deux. */
  baseApi: AdresseParEspace;
  nomDuProduit(tenantId: string): Promise<string>;
}

export type IssueFinalisation = 'branchee' | 'deja_finie' | 'introuvable' | 'cles_refusees' | 'boutique_ailleurs' | 'autre_plateforme';

export class PanneBoutiqueWoo extends Error {}

export async function finaliserBranchement(deps: DepsFinalisationWoo, job: JobBranchementWoo): Promise<IssueFinalisation> {
  const { tenantId, empreinte } = job;
  const a = await deps.store.autorisationRecue(tenantId, empreinte);
  if (a === null) return 'introuvable';
  if (a.finie || a.cles === null) return 'deja_finie';
  const cles = a.cles;

  const reglages = await deps.lireReglages(a.adresse, cles);
  if (!reglages.ok) {
    if (reglages.cause === 'panne') throw new PanneBoutiqueWoo(reglages.message);
    await deps.store.finirAutorisation(tenantId, empreinte, reglages.message);
    journaliser('warn', 'woocommerce_cles_refusees', { tenantId, cause: reglages.cause });
    return 'cles_refusees';
  }
  const sonde = await deps.sonder(a.adresse);
  const c = await deps.store.connecter(tenantId, {
    adresse: a.adresse, cles, nom: sonde.ok ? sonde.nom : null, devise: reglages.devise, email: reglages.email, origine: a.origine, par: a.par,
  });
  if (c !== 'connectee') {
    await deps.store.finirAutorisation(tenantId, empreinte, c === 'autre_plateforme' ? PHRASE_AUTRE_PLATEFORME : PHRASE_AILLEURS);
    return c;
  }

  const acces = await deps.store.acces(tenantId);
  // Sans adresse publique de l'API, nos webhooks n'auraient pas d'adresse : la boutique reste branchée, sans eux, et
  // l'état le dit (moins de deux webhooks).
  const baseApi = await deps.baseApi(tenantId);
  if (acces !== null && baseApi.trim() === '') journaliser('error', 'woocommerce_sans_adresse_publique', { tenantId });
  if (acces !== null && baseApi.trim() !== '') {
    const { ids } = await reprendreNosWebhooks(deps, tenantId, a.adresse, cles, adresseReceptionWoo(baseApi, acces.reception), acces.secretWebhooks);
    await deps.store.noterWebhooks(tenantId, ids);
  }

  await envoyerAvis(deps, tenantId, a.par);
  await deps.store.finirAutorisation(tenantId, empreinte, null);
  journaliser('info', 'woocommerce_branchee', { tenantId, origine: a.origine });
  return 'branchee';
}

/** Ce que la reprise de nos webhooks appelle chez la boutique (`src/woocommerce/api.ts`, liés par le câblage). */
export type DepsWebhooksWoo = Pick<DepsFinalisationWoo, 'listerNosWebhooks' | 'creerWebhook' | 'reactiverWebhook' | 'nomDuProduit'>;

/**
 * NOS DEUX WEBHOOKS, REPRIS (la finalisation, puis la relecture de sûreté du lot 2) : un des nôtres présent et actif est
 * gardé, désactivé par WooCommerce (cinq échecs de suite) il est réactivé plutôt que doublé, absent il est recréé.
 * `refus` : la liste n'a pas pu se lire (la relecture coupe la boutique sur des clés refusées). La finalisation tente les
 * créations quand même ; la relecture non (`creerSansListe` faux).
 */
export async function reprendreNosWebhooks(
  deps: DepsWebhooksWoo, tenantId: string, adresse: string, cles: ClesWoo, url: string, secret: string,
  { creerSansListe = true }: { creerSansListe?: boolean } = {},
): Promise<{ ids: number[]; refus: RefusWoo | null }> {
  const ids: number[] = [];
  const deja = await deps.listerNosWebhooks(adresse, cles, url);
  // La relecture repasse toutes les 15 minutes : créer sans avoir lu la liste doublerait nos webhooks à chaque panne.
  if (!deja.ok && !creerSansListe) return { ids, refus: deja };
  const presents = deja.ok ? deja.webhooks : [];
  for (const topic of SUJETS_WOO) {
    const existant = presents.find((w) => w.topic === topic);
    if (existant) {
      if (existant.status === 'active' || (await deps.reactiverWebhook(adresse, cles, existant.id)).ok) {
        ids.push(existant.id);
        continue;
      }
    }
    const cree = await deps.creerWebhook(adresse, cles, { nom: `${await deps.nomDuProduit(tenantId)} (${topic})`, topic, url, secret });
    if (cree.ok) ids.push(cree.id);
    else journaliser('warn', 'woocommerce_webhook_non_cree', { tenantId, topic, cause: cree.cause });
  }
  return { ids, refus: deja.ok ? null : deja };
}

/** L'e-mail de sécurité, réservé AVANT l'envoi : un rejeu n'en envoie jamais un second. Jamais un refus du branchement. */
async function envoyerAvis(deps: DepsFinalisationWoo, tenantId: string, par: string | null): Promise<void> {
  if (deps.envoyerEmail === null) return;
  const b = await deps.store.lire(tenantId);
  if (b === null || b.email === null) return;
  // 🔴 L'adresse est celle que le propriétaire de la boutique a choisie : sans borne, des branchements en boucle feraient
  // de nous un relais d'envoi vers elle (relecture du lot 1). Au-delà, rien ne part, et c'est journalisé.
  if ((await deps.store.branchementsDuJour(tenantId)) >= AVIS_PAR_JOUR_MAX) {
    journaliser('warn', 'woocommerce_avis_borne', { tenantId });
    return;
  }
  const produit = await deps.nomDuProduit(tenantId);
  if (!(await deps.store.reserverAvis(tenantId))) return;
  try {
    const nomEspace = await deps.store.nomEspace(tenantId);
    const m = messageAvisWoo(await deps.store.langueDe(tenantId, par), { adresse: b.adresse, nomEspace, produit, le: new Date(b.brancheeLe) });
    await deps.envoyerEmail(tenantId, { to: b.email, ...m, cleIdempotence: `woocommerce-avis-${tenantId}-${b.brancheeLe}` });
  } catch (err) {
    journaliser('warn', 'woocommerce_avis_non_envoye', { tenantId, erreur: String(err) });
  }
}

interface AvisWoo { boutique: string; espace: string; produit: string; date: string; cle: string }

/** L'e-mail de sécurité dans chaque langue : l'objet, puis ses paragraphes. Le chemin de WordPress se cite comme dans la console. */
const AVIS_WOO: Readonly<Record<Langue, (a: AvisWoo) => readonly [string, ...string[]]>> = {
  fr: (a) => [
    `Votre boutique WooCommerce a été branchée à ${a.produit}`, 'Bonjour,',
    `La boutique ${a.boutique} a été branchée à l’espace « ${a.espace} » de ${a.produit} le ${a.date}.`,
    'Si vous êtes à l’origine de ce branchement, vous n’avez rien à faire.',
    `Sinon, révoquez l’accès dès maintenant : dans votre WordPress, WooCommerce > Réglages > Avancé > API REST, supprimez la clé « ${a.cle} ».`,
    `L’équipe ${a.produit}`,
  ],
  en: (a) => [
    `Your WooCommerce store was connected to ${a.produit}`, 'Hello,',
    `The store ${a.boutique} was connected to the « ${a.espace} » workspace of ${a.produit} on ${a.date} (Paris time).`,
    'If you made this connection, there is nothing to do.',
    `Otherwise, revoke the access now: in your WordPress, WooCommerce > Settings > Advanced > REST API, delete the key « ${a.cle} ».`,
    `The ${a.produit} team`,
  ],
  es: (a) => [
    `Su tienda WooCommerce se ha conectado a ${a.produit}`, 'Hola,',
    `La tienda ${a.boutique} se conectó al espacio «${a.espace}» de ${a.produit} el ${a.date} (hora de París).`,
    'Si usted hizo esta conexión, no tiene que hacer nada.',
    `Si no, revoque el acceso ahora mismo: en su WordPress, WooCommerce > Settings > Advanced > REST API, elimine la clave «${a.cle}».`,
    `El equipo de ${a.produit}`,
  ],
  pt: (a) => [
    `Sua loja WooCommerce foi conectada ao ${a.produit}`, 'Olá,',
    `A loja ${a.boutique} foi conectada ao espaço “${a.espace}” do ${a.produit} em ${a.date} (horário de Paris).`,
    'Se foi você que fez esta conexão, não há nada a fazer.',
    `Caso contrário, revogue o acesso agora: no seu WordPress, WooCommerce > Settings > Advanced > REST API, exclua a chave “${a.cle}”.`,
    `A equipe do ${a.produit}`,
  ],
  de: (a) => [
    `Ihr WooCommerce-Shop wurde mit ${a.produit} verbunden`, 'Guten Tag,',
    `Der Shop ${a.boutique} wurde am ${a.date} (Pariser Zeit) mit dem Arbeitsbereich „${a.espace}“ von ${a.produit} verbunden.`,
    'Wenn Sie diese Verbindung selbst hergestellt haben, müssen Sie nichts tun.',
    `Andernfalls widerrufen Sie den Zugriff sofort: Löschen Sie in Ihrem WordPress unter WooCommerce > Settings > Advanced > REST API den Schlüssel „${a.cle}“.`,
    `Das Team von ${a.produit}`,
  ],
  it: (a) => [
    `Il suo negozio WooCommerce è stato collegato a ${a.produit}`, 'Buongiorno,',
    `Il negozio ${a.boutique} è stato collegato allo spazio «${a.espace}» di ${a.produit} il ${a.date} (ora di Parigi).`,
    'Se ha effettuato lei questo collegamento, non deve fare nulla.',
    `In caso contrario, revochi subito l’accesso: nel suo WordPress, WooCommerce > Settings > Advanced > REST API, elimini la chiave «${a.cle}».`,
    `Il team di ${a.produit}`,
  ],
  tr: (a) => [
    `WooCommerce mağazanız ${a.produit} hesabına bağlandı`, 'Merhaba,',
    `${a.boutique} mağazası, ${a.produit} içindeki “${a.espace}” çalışma alanına bağlandı. Tarih: ${a.date} (Paris saati).`,
    'Bu bağlantıyı siz yaptıysanız yapmanız gereken bir şey yok.',
    `Siz yapmadıysanız erişimi hemen iptal edin: WordPress’inizde WooCommerce > Settings > Advanced > REST API altında “${a.cle}” anahtarını silin.`,
    `${a.produit} ekibi`,
  ],
  id: (a) => [
    `Toko WooCommerce Anda telah terhubung ke ${a.produit}`, 'Halo,',
    `Toko ${a.boutique} terhubung ke ruang kerja “${a.espace}” di ${a.produit} pada ${a.date} (waktu Paris).`,
    'Jika Anda sendiri yang menghubungkannya, tidak ada yang perlu Anda lakukan.',
    `Jika bukan, cabut aksesnya sekarang: di WordPress Anda, WooCommerce > Settings > Advanced > REST API, hapus kunci “${a.cle}”.`,
    `Tim ${a.produit}`,
  ],
  ar: (a) => [
    `تم ربط متجرك على WooCommerce مع ${a.produit}`, 'مرحبًا،',
    `تم ربط المتجر ${a.boutique} بمساحة العمل «${a.espace}» على ${a.produit} بتاريخ ${a.date} (بتوقيت باريس).`,
    'إذا كنت أنت من قام بهذا الربط، فلا يلزمك فعل أي شيء.',
    `وإلا فألغِ الوصول الآن: في WordPress الخاص بك، ضمن WooCommerce > Settings > Advanced > REST API، احذف المفتاح «${a.cle}».`,
    `فريق ${a.produit}`,
  ],
};

/** Le texte de l'e-mail de sécurité : la boutique, l'espace, la date, et le geste pour révoquer la clé. */
export function messageAvisWoo(
  langue: Langue, p: { adresse: string; nomEspace: string | null; produit: string; le: Date },
): { subject: string; text: string } {
  const [subject, ...paragraphes] = AVIS_WOO[langue]({
    boutique: p.adresse, produit: p.produit, cle: nomApplicationWoo(p.nomEspace, p.produit),
    espace: (p.nomEspace ?? '').replace(/\s+/g, ' ').trim().slice(0, NOM_ESPACE_MAX) || p.produit,
    date: p.le.toLocaleString(BALISES[langue], { timeZone: 'Europe/Paris', dateStyle: 'long', timeStyle: 'short' }),
  });
  return { subject, text: paragraphes.join('\n\n') };
}
