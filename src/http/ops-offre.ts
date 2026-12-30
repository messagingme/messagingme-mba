import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { horodatageIso } from '../lib/horodatage-iso';
import { auteurOps, type PreHandler } from '../auth/middleware';
import { estUuid } from './scope';
import { journaliser } from '../lib/journal';
import type { AlertesOffreManuelle, EcritureEntreprise, ReglageEntreprise } from '../offres/offre.pg';
import { texteDe } from '../lib/erreur';
// Le même seuil que les autres écritures de `/ops` : importé, pas recopié.
import { MIN_NOTE } from './ops';
import { makeTraceOps, type AuditSink } from '../audit/journal';

/**
 * L'ENTREPRISE D'UN ESPACE, POSÉE PAR L'EXPLOITATION (lot 6, tâche 6, spec § 3). L'Entreprise est sur devis : elle ne
 * s'achète pas en ligne, elle se pose ici après signature, avec sa limite d'utilisateurs et sa conservation des
 * conversations. 🔴 Dans `/ops` et nulle part ailleurs, avec la même autorité (la session d'exploitation), la même note
 * obligatoire et la ligne de journal signée de son auteur que le plafond de l'API. Sert aussi à ramener un espace
 * d'essai en Base. Depuis le 2026-10-27, elle pose aussi le Business, vendu sur démo et facturé hors Stripe, avec sa
 * limite d'utilisateurs (spec `docs/superpowers/specs/2026-10-27-offre-business-design.md`).
 */
export interface OpsOffreDeps {
  store: {
    lireEntreprise(tenantId: string): Promise<ReglageEntreprise | null>;
    ecrireEntreprise(tenantId: string, r: EcritureEntreprise): Promise<boolean>;
    /** Ce que l'exploitant doit voir avant de poser ou de retirer (`PgOffresStore.alertes`). */
    alertes(tenantId: string): Promise<AlertesOffreManuelle>;
  };
  /** Le cache de l'offre de CE process : l'espace change d'offre tout de suite ici, en moins de 30 s ailleurs. */
  invalider(tenantId: string): void;
  /** Le journal des actions de l'espace (lot 5) : l'offre posée, avant et après, l'exploitant pour acteur. */
  audit: AuditSink;
  /**
   * Les gestes qui suivent la pose ou le retrait d'une offre à la main (spec Business), après l'écriture : aucun ne la
   * défait, un échec se journalise et la réponse le dit. Aucun n'écrit chez Stripe (aucun objet Stripe pour le Business),
   * sauf les fins de droit de l'option du Crédit WhatsApp (lot 4a) et des packs de contacts du Business, qui les résilient.
   */
  gestes: {
    /** L'entrée en Business : les avis du numéro oubliés, les campagnes `numero_suspendu` reprises (`surPassageEnPro`). */
    passageBusiness(tenantId: string): Promise<void>;
    /** Le complément du crédit offert jusqu'au montant du Business, plafond de la clé remonté ; rend le montant crédité. */
    completerCredit(tenantId: string): Promise<number>;
    /** La sortie de toute offre posée à la main : la fin du numéro fourni que plus rien ne couvre (`surFinDeLOffreManuelle`). */
    finOffreManuelle(tenantId: string, finiLe: Date): Promise<string>;
    /**
     * L'entrée en Entreprise (illimitée depuis le 2026-11-02) : les campagnes en pause faute de crédit repartent, rien ne
     * les refusera plus (`leverPausesCreditWhatsapp`, plan du Crédit WhatsApp, tâche 11). Rend le nombre de campagnes reprises.
     */
    reprendreCreditWhatsapp(tenantId: string): Promise<number>;
    /**
     * L'IA d'une Entreprise réglée (son entrée, ou son plafond de sécurité changé ; relecture du lot B) : les alertes du
     * mois réarmées sur le nouveau plafond, et sa clé de modèle remontée à un mois de plafond d'avance tout de suite,
     * sans attendre le balayage horaire (une clé prépayée épuisée ferait échouer ses tours jusque-là).
     */
    reglerIaEntreprise(tenantId: string): Promise<void>;
    /**
     * La sortie de toute offre posée à la main : l'option du Crédit WhatsApp que plus aucune offre ne permet se résilie,
     * ses lignes arrêtées (`finDeDroitOption`, lot 4a). Elle écrit chez Stripe, la seule. Rend ce qu'elle a fait.
     */
    finDeDroitOption(tenantId: string): Promise<string>;
    /**
     * 🔴 La sortie du Business (retiré, ou l'Entreprise posée à sa place) : l'abonnement à part de ses packs de contacts est
     * résilié chez Stripe sans remboursement et noté fini (`finDeDroitPacks`, 2026-11-26), sinon le client paierait des
     * packs que plus rien ne compte. Elle écrit chez Stripe. Rend ce qu'elle a fait.
     */
    finDeDroitPacks(tenantId: string): Promise<string>;
    /**
     * La conversion dite au client (lot C du Crédit WhatsApp, moment 2, `signalerConversion`) : un Business devenu confirmé
     * (posé sans essai, ou son essai confirmé). Elle relit la formule payée et ne part qu'une fois ; ne lève jamais.
     */
    signalerConversion(tenantId: string): Promise<void>;
  };
}

/** Ce que les gestes ont fait, rendu à l'écran de /ops : `null` = le geste n'était pas dû. */
interface BilanGestes {
  creditOffert: number | null;
  finDuNumero: string | null;
  /** La fin de droit de l'option du Crédit WhatsApp (lot 4a) : `resiliee`, `garde_son_droit` (un Pro vivant), etc. */
  finDeLOption: string | null;
  /** La fin de droit des packs de contacts du Business (2026-11-26) : `resilie`, `sans_packs`, `a_verifier`, etc. */
  finDesPacks: string | null;
  echecs: Array<'passage' | 'credit' | 'fin' | 'reprise_credit_whatsapp' | 'ia_entreprise' | 'option' | 'packs'>;
}

/** 10 utilisateurs proposés à l'écran ; la route accepte toute limite positive, ou `null` (sans limite). */
export const UTILISATEURS_ENTREPRISE_PROPOSES = 10;

/**
 * L'offre et les utilisateurs sont requis, `null` compris, comme pour le plafond de l'API. 🔴 La conservation, elle, est
 * FACULTATIVE et ABSENTE = INCHANGÉE (relecture finale du lot 6) : requise, elle était réécrite à chaque changement
 * d'offre, et ramener un espace en Base avec une valeur basse lançait la purge irréversible de ses conversations. Elle va
 * de 0 (jamais purgée) à 3650 jours, les bornes de `conversation_retention_days` ; `null` = le défaut de l'instance.
 */
const corpsSchema = z.object({
  entreprise: z.boolean(),
  utilisateurs: z.number().int().min(1).max(10_000).nullable(),
  conservationJours: z.number().int().min(0).max(3650).nullable().optional(),
  // Spec offres v2 : les contacts et la commission d'une Entreprise, réglés sur devis. Facultatifs, absents =
  // inchangés, `null` = le défaut (sans limite, 10 %). La commission est un ENTIER : la vue de la console refuse une
  // décimale, et une vue illisible ouvre tout.
  contacts: z.number().int().min(1).max(100_000_000).nullable().optional(),
  commissionPct: z.number().int().min(0).max(100).nullable().optional(),
  // Le Business (spec du 2026-10-27) : absent = inchangé ; sa limite d'utilisateurs, absente = inchangée, `null` = les 5.
  business: z.boolean().optional(),
  utilisateursBusiness: z.number().int().min(1).max(10_000).nullable().optional(),
  // Sa limite de contacts (0324, 2026-11-25) : absente = inchangée, `null` = les 5 000 de la grille, bornée comme celle
  // de l'Entreprise.
  contactsBusiness: z.number().int().min(1).max(100_000_000).nullable().optional(),
  // L'essai du Business (révision du Crédit WhatsApp, 2026-11-04) : une date ISO = en essai jusqu'à elle, `null` =
  // confirmé, absente = inchangée. Tant qu'il n'est pas confirmé, l'option Crédit WhatsApp ne s'ouvre pas.
  businessEssaiFinLe: horodatageIso().nullable().optional(),
  // Le Crédit WhatsApp de l'Entreprise (plan du 2026-10-30, tâche 8) : la commission des messages négociée. Absente =
  // inchangée ; `null` = la globale, un ENTIER comme l'autre. L'illimité ne se règle pas : toute Entreprise l'est
  // (décision du 2026-11-02), et le schéma strict refuse l'ancien `openBarWhatsapp`.
  commissionMessagesPct: z.number().int().min(0).max(100).nullable().optional(),
  // Le plafond de sécurité de l'IA d'une Entreprise, en euros ENTIERS par mois (Entreprise illimitée, lot B) : absent =
  // inchangé, `null` = le défaut de l'instance. Jamais 0 : la clé Vercel garde ce plafond d'avance, il lui faut un nombre.
  plafondIaMoisEuros: z.number().int().min(1).max(1_000_000).nullable().optional(),
  // Le plus ancien laisse sa place (lot 2 du 2026-11-24) : absent = inchangé. Cochable en Business et en Entreprise.
  remplacerAnciens: z.boolean().optional(),
  // Les contacts sans message depuis X jours (0352, 2026-12-07) : absent = inchangé, `null` = éteinte, les bornes du CHECK.
  // Ici sans la borne de la conservation que Paramètres applique : l'exploitation la voit sur la même fiche. 🔴 Un X plus long
  // que la conservation SUSPEND la règle, il ne la raccourcit pas (`PgContactStore.purgerInactifs`).
  contactsInactifsJours: z.number().int().min(1).max(3650).nullable().optional(),
  note: z.string(),
}).strict();

/** `garde` : la garde d'exploitation, la même instance que celle de `/ops` (`buildServer`). */
export function registerOpsOffre(app: FastifyInstance, deps: OpsOffreDeps, garde: PreHandler): void {
  const opts = { preHandler: garde };
  const tracer = makeTraceOps(deps.audit);

  app.get('/ops/offre/:tenantId', opts, async (req, reply) => {
    const { tenantId } = req.params as { tenantId: string };
    if (!estUuid(tenantId)) return reply.code(404).send({ error: 'espace inconnu' });
    const r = await deps.store.lireEntreprise(tenantId);
    if (r === null) return reply.code(404).send({ error: 'espace inconnu' });
    const alertes = await deps.store.alertes(tenantId);
    return reply.code(200).send({ tenantId, ...r, alertes, utilisateursProposes: UTILISATEURS_ENTREPRISE_PROPOSES });
  });

  app.put('/ops/offre/:tenantId', opts, async (req, reply) => {
    const { tenantId } = req.params as { tenantId: string };
    if (!estUuid(tenantId)) return reply.code(404).send({ error: 'espace inconnu' });
    const lu = corpsSchema.safeParse(req.body ?? {});
    if (!lu.success) {
      return reply.code(400).send({
        error: 'entreprise (booléen) et utilisateurs (entier positif ou null) requis, avec une note ; facultatifs, absents = inchangés : conservationJours (0 à 3650, ou null), contacts et contactsBusiness (entier positif, ou null), commissionPct (entier de 0 à 100, ou null), commissionMessagesPct (entier de 0 à 100, ou null), plafondIaMoisEuros (entier de 1 à 1 000 000, ou null), contactsInactifsJours (entier de 1 à 3650, ou null)',
      });
    }
    if (lu.data.entreprise && lu.data.business === true) {
      return reply.code(400).send({ error: 'une seule offre posée à la main : l’Entreprise ou le Business, pas les deux' });
    }
    const note = lu.data.note.trim().slice(0, 500);

    const avant = await deps.store.lireEntreprise(tenantId);
    if (avant === null) return reply.code(404).send({ error: 'espace inconnu' });
    // 🔴 Chez un marchand (0367), c'est son agence qui choisit la formule : une offre posée ici l'emporterait en silence, et
    // l'écran de l'agence continuerait d'afficher la sienne (vécu à l'essai du 2026-12-23). La retirer passe toujours.
    if (avant.agenceDuMarchand !== null && (lu.data.entreprise || lu.data.business === true)) {
      return reply.code(409).send({ error: `cet espace est un client de l’agence « ${avant.agenceDuMarchand} » : c’est elle qui choisit sa formule`, code: 'gere_par_agence' });
    }
    // 🔴 Dans un numéro ajouté à un compte, la formule est celle du premier numéro : posée ici, elle dormirait, puis
    // ressortirait au détachement, quand le geste promet un espace en Free. La retirer passe toujours.
    if (avant.numeroAjoute === true && (lu.data.entreprise || lu.data.business === true)) {
      return reply.code(409).send({ error: 'cet espace est un numéro ajouté à un compte : sa formule est celle du premier numéro', code: 'gere_par_le_compte' });
    }
    // La note n'est exigée que pour POSER ou RETIRER une offre (Julien, 2026-11-24 : « hyper chiant » à chaque réglage) ;
    // un réglage de l'offre en place reste tracé avec son auteur, sa note est facultative.
    const offreChange = lu.data.entreprise !== avant.entreprise
      || (lu.data.business !== undefined && lu.data.business !== avant.business);
    if (offreChange && note.length < MIN_NOTE) return reply.code(400).send({ error: 'note requise : pourquoi cette offre' });
    // 🟡 Une date d'essai du Business ne s'écrit que sur un Business, jugé sur l'état EFFECTIF après l'écriture (le Business
    // demandé, ou celui d'avant quand il n'est pas dit) : sinon elle dormirait, et rendrait « en essai » un Business posé
    // plus tard (jaune 5 de la relecture du lot A). La confirmation (`null`) passe partout.
    const businessApres = !lu.data.entreprise && (lu.data.business ?? avant.business);
    if (lu.data.businessEssaiFinLe != null && !businessApres) {
      return reply.code(400).send({ error: 'une date d’essai du Business demande un espace en Business' });
    }
    // Le remplacement des plus anciens ne se coche que sur un Business ou une Entreprise, jugé de même sur l'état effectif ;
    // le décocher passe partout.
    if (lu.data.remplacerAnciens === true && !lu.data.entreprise && !businessApres) {
      return reply.code(400).send({ error: 'le remplacement des contacts les plus anciens demande un espace en Business ou en Entreprise' });
    }
    // De même pour les contacts sans message : les régler demande un Business ou une Entreprise effectifs, les éteindre passe partout.
    if (lu.data.contactsInactifsJours != null && !lu.data.entreprise && !businessApres) {
      return reply.code(400).send({ error: 'l’effacement des contacts sans message demande un espace en Business ou en Entreprise' });
    }
    const ecriture: EcritureEntreprise = {
      entreprise: lu.data.entreprise, utilisateurs: lu.data.utilisateurs,
      ...(lu.data.conservationJours !== undefined ? { conservationJours: lu.data.conservationJours } : {}),
      ...(lu.data.contacts !== undefined ? { contacts: lu.data.contacts } : {}),
      ...(lu.data.commissionPct !== undefined ? { commissionPct: lu.data.commissionPct } : {}),
      ...(lu.data.business !== undefined ? { business: lu.data.business } : {}),
      ...(lu.data.utilisateursBusiness !== undefined ? { utilisateursBusiness: lu.data.utilisateursBusiness } : {}),
      ...(lu.data.contactsBusiness !== undefined ? { contactsBusiness: lu.data.contactsBusiness } : {}),
      ...(lu.data.businessEssaiFinLe !== undefined
        ? { businessEssaiFinLe: lu.data.businessEssaiFinLe === null ? null : new Date(lu.data.businessEssaiFinLe) } : {}),
      ...(lu.data.commissionMessagesPct !== undefined ? { commissionMessagesPct: lu.data.commissionMessagesPct } : {}),
      ...(lu.data.plafondIaMoisEuros !== undefined ? { plafondIaMoisEuros: lu.data.plafondIaMoisEuros } : {}),
      ...(lu.data.remplacerAnciens !== undefined ? { remplacerAnciens: lu.data.remplacerAnciens } : {}),
      ...(lu.data.contactsInactifsJours !== undefined ? { contactsInactifsJours: lu.data.contactsInactifsJours } : {}),
    };
    if (!(await deps.store.ecrireEntreprise(tenantId, ecriture))) return reply.code(404).send({ error: 'espace inconnu' });
    // L'état RELU, pour la réponse et la trace : un réglage absent n'a pas été écrit.
    const apres: ReglageEntreprise = (await deps.store.lireEntreprise(tenantId)) ?? { ...avant, ...ecriture };
    deps.invalider(tenantId);
    journaliser('warn', 'ops_offre', { tenantId, avant, apres, par: auteurOps(req), note, at: new Date().toISOString() });
    await tracer(tenantId, auteurOps(req), 'ops.offre_posee', {
      entreprise: apres.entreprise, utilisateurs: apres.utilisateurs, conservationJours: apres.conservationJours,
      contacts: apres.contacts, commissionPct: apres.commissionPct,
      entrepriseAvant: avant.entreprise, utilisateursAvant: avant.utilisateurs, conservationJoursAvant: avant.conservationJours,
      contactsAvant: avant.contacts, commissionPctAvant: avant.commissionPct,
      business: apres.business, utilisateursBusiness: apres.utilisateursBusiness,
      businessAvant: avant.business, utilisateursBusinessAvant: avant.utilisateursBusiness,
      contactsBusiness: apres.contactsBusiness, contactsBusinessAvant: avant.contactsBusiness,
      businessEssaiFinLe: apres.businessEssaiFinLe, businessEssaiFinLeAvant: avant.businessEssaiFinLe,
      commissionMessagesPct: apres.commissionMessagesPct, commissionMessagesPctAvant: avant.commissionMessagesPct,
      plafondIaMoisEuros: apres.plafondIaMoisEuros, plafondIaMoisEurosAvant: avant.plafondIaMoisEuros,
      remplacerAnciens: apres.remplacerAnciens, remplacerAnciensAvant: avant.remplacerAnciens,
      contactsInactifsJours: apres.contactsInactifsJours, contactsInactifsJoursAvant: avant.contactsInactifsJours,
    });
    const gestes = await jouerLesGestes(deps, tenantId, avant, apres);
    const alertes = await deps.store.alertes(tenantId);
    return reply.code(200).send({ tenantId, ...apres, alertes, gestes, utilisateursProposes: UTILISATEURS_ENTREPRISE_PROPOSES });
  });
}

/**
 * LES GESTES APRÈS LA POSE OU LE RETRAIT (spec Business), sur l'état RELU. Entrer en Business : les avis du numéro, puis le
 * complément du crédit. Quitter toute offre posée à la main (ni Entreprise ni Business après) : la fin du numéro fourni.
 * Passer de l'une à l'autre ne quitte rien : l'offre d'arrivée couvre le numéro. Chaque geste joue même si le précédent a
 * échoué : un échec se journalise, l'offre posée reste posée.
 */
async function jouerLesGestes(deps: OpsOffreDeps, tenantId: string, avant: ReglageEntreprise, apres: ReglageEntreprise): Promise<BilanGestes> {
  const bilan: BilanGestes = { creditOffert: null, finDuNumero: null, finDeLOption: null, finDesPacks: null, echecs: [] };
  const tenter = async <T>(geste: BilanGestes['echecs'][number], f: () => Promise<T>): Promise<T | null> => {
    try {
      return await f();
    } catch (err) {
      journaliser('error', 'ops_offre_geste_echoue', { tenantId, geste, err: texteDe(err) });
      bilan.echecs.push(geste);
      return null;
    }
  };
  const entreEnBusiness = !avant.business && apres.business && !apres.entreprise;
  const quitteLaMain = (avant.entreprise || avant.business) && !apres.entreprise && !apres.business;
  if (entreEnBusiness) {
    await tenter('passage', () => deps.gestes.passageBusiness(tenantId));
    bilan.creditOffert = await tenter('credit', () => deps.gestes.completerCredit(tenantId));
  }
  if (quitteLaMain) {
    bilan.finDuNumero = await tenter('fin', () => deps.gestes.finOffreManuelle(tenantId, new Date()));
    // Plus de Business ni d'Entreprise : l'option du Crédit WhatsApp n'y a plus droit, sauf un Pro vivant (elle le lit).
    bilan.finDeLOption = await tenter('option', () => deps.gestes.finDeDroitOption(tenantId));
  }
  // 🔴 La sortie du Business, vers la Free ou vers l'Entreprise (qui le fait tomber) : ses packs n'y comptent plus, leur
  // abonnement à part se résilie. Elle relit l'offre elle-même : un Business resté posé garde ses packs.
  if (avant.business && !avant.entreprise && (!apres.business || apres.entreprise)) {
    bilan.finDesPacks = await tenter('packs', () => deps.gestes.finDeDroitPacks(tenantId));
  }
  // L'Entreprise posée (lue sur l'état relu) : son Crédit WhatsApp devient illimité (décision du 2026-11-02), les campagnes
  // arrêtées faute de crédit repartent. Le retrait ne relance rien : la garde juge le solde au prochain envoi.
  if (!avant.entreprise && apres.entreprise) {
    await tenter('reprise_credit_whatsapp', () => deps.gestes.reprendreCreditWhatsapp(tenantId));
  }
  // Un Business devenu CONFIRMÉ (posé sans essai, ou son essai confirmé) : la conversion dite au client (lot C du Crédit
  // WhatsApp). Un Business déjà confirmé qu'on règle ne la redit pas ; elle ne lève jamais, elle ne compte aucun échec.
  const confirme = (r: ReglageEntreprise): boolean => r.business && !r.entreprise && r.businessEssaiFinLe === null;
  if (confirme(apres) && !confirme(avant)) await deps.gestes.signalerConversion(tenantId);
  // Son Crédit IA aussi : illimité sous un plafond, que l'entrée pose et qu'un plafond changé déplace.
  if (apres.entreprise && (!avant.entreprise || avant.plafondIaMoisEuros !== apres.plafondIaMoisEuros)) {
    await tenter('ia_entreprise', () => deps.gestes.reglerIaEntreprise(tenantId));
  }
  return bilan;
}
