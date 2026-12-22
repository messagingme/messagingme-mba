import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { PlafondPartage } from '../auth/plafond-partage';
import { refuserTropDeRequetes } from '../auth/rate-limit';
import { empreinteTentative, verifierTentative } from '../auth/tentatives';
import { signAccesPage, verifyAccesPage, type AccesPage } from '../auth/token';
import type { CompteurDebit } from '../db/debit';
import { reseauDuClient } from '../ops/tentatives';
import type { PagePublique, Propositions } from '../propositions/service';
import type { HypothesesPage } from '../../web/lib/partage/proposition';

/**
 * LA PAGE DE PROPOSITION D'UN CLIENT (`app.messagingme.fr/devis/<nom>`, plan `docs/superpowers/plans/2026-12-22-pages-devis.md`) :
 * l'ouvrir avec son mot de passe, puis, avec le jeton reçu, la relire, en générer le devis (le code de l'équipe en plus) et le
 * télécharger, lire son logo et les documents RSSI. Appelée en JavaScript depuis la vitrine, seule origine que le CORS laisse
 * passer ici (`src/server.ts`).
 */
export interface PropositionsPubliquesDeps {
  propositions: Propositions;
  /** Le secret des jetons (`AUTH_SECRET`). */
  secret: string;
  /** Prévenir l'équipe (Telegram). */
  alerter(texte: string): void;
}

/** 🔴 Un seul refus, quelle qu'en soit la cause : une adresse devinée ne dit pas qu'une entreprise est notre prospect. */
const REFUS = 'Mot de passe incorrect, ou page inexistante.';

/**
 * Par réseau et par adresse tapée. Trente et non dix : le réseau d'une entreprise sort souvent par une seule adresse IP, et
 * quinze personnes d'une même réunion ouvrent la page ensemble, avec leurs fautes de frappe.
 */
const ESSAIS = { nom: 'proposition.ouvrir', max: 30, dureeMs: 15 * 60_000, siLaBaseEchoue: 'refuser' } as const;

/**
 * Les mots de passe ratés d'une adresse, tous réseaux confondus : trois cents en un quart d'heure ne sont plus des fautes de
 * frappe. On prévient sans fermer la page, ce qui la fermerait aussi à son client.
 */
const RATES = { nom: 'proposition.rates', max: 300, dureeMs: 15 * 60_000, siLaBaseEchoue: 'laisser-passer' } as const;
/** Par réseau et par page. Vingt : chaque devis envoie le code, et une séance de réglage à plusieurs en refait souvent. */
const ESSAIS_CODE = { nom: 'proposition.devis', max: 20, dureeMs: 15 * 60_000, siLaBaseEchoue: 'refuser' } as const;
/** Chaque PDF coûte deux appels à la comptabilité, qui compte les siens pour toute l'entreprise. */
const PDF = { nom: 'proposition.pdf', max: 30, dureeMs: 15 * 60_000, siLaBaseEchoue: 'refuser' } as const;
/** Une quinzaine de documents, lus par une dizaine de personnes d'un même réseau. */
const DOCUMENTS = { nom: 'proposition.documents', max: 200, dureeMs: 15 * 60_000, siLaBaseEchoue: 'refuser' } as const;
const TROP = 'Trop d’essais. Réessayez dans quelques minutes.';

const ouverture = z.strictObject({ motDePasse: z.string().max(200) });

const nombre = z.number();
const ids = z.string().max(80);
/** 🔴 Aucune autre clé n'est acceptée, donc aucun montant : les prix sont ceux de la page. Les valeurs, elles, se ramènent dans leurs bornes au calcul. */
const demandeDevis = z.strictObject({
  codeEquipe: z.string().max(200),
  hypotheses: z.strictObject({
    dureeTotale: nombre, miseEnPlace: nombre, debut: z.string().max(10), joursAccompagnement: nombre, options: z.record(ids, nombre), sessionsFormation: nombre,
    utilisateurs: nombre, heuresCsm: nombre,
    cas: z.record(ids, z.strictObject({ volumeAnnuel: nombre, delivrance: nombre, reponse: nombre, echanges: nombre }).partial()),
  } satisfies Record<keyof HypothesesPage, z.ZodType>).partial(),
});

const REFUS_DEVIS = {
  pas_configure: [503, 'Les devis ne sont pas encore configurés.'],
  en_cours: [409, 'Un devis est déjà en cours d’écriture. Réessayez dans quelques secondes.'],
  ferme: [409, 'Ce devis est accepté : il ne change plus.'],
  siren_introuvable: [422, 'Le SIREN de cette page ne donne aucune adresse : corrigez-le dans la console, ou créez ce client dans Pennylane.'],
  inconnue: [404, 'Cette page n’est plus en ligne.'],
  panne: [502, 'Le devis n’a pas pu être écrit. Réessayez dans un instant.'],
  aucun: [404, 'Aucun devis pour l’instant.'],
  pas_a_jour: [409, 'Le devis est en cours de mise à jour. Réessayez dans un instant.'],
} as const;

/** Un logo absent n'est montré à personne : la page garde alors le nom de l'entreprise. */
const REFUS_FICHIER = {
  inconnue: [404, 'Ce document n’est plus disponible.'],
  stockage_absent: [503, 'Les documents sont momentanément indisponibles. Réessayez dans un instant.'],
  stockage_en_panne: [502, 'Les documents sont momentanément indisponibles. Réessayez dans un instant.'],
} as const;

export function registerPropositions(app: FastifyInstance, deps: PropositionsPubliquesDeps, debit: CompteurDebit): void {
  const essais = new PlafondPartage(debit, ESSAIS), rates = new PlafondPartage(debit, RATES), essaisDuCode = new PlafondPartage(debit, ESSAIS_CODE);
  const telechargements = new PlafondPartage(debit, PDF), lectures = new PlafondPartage(debit, DOCUMENTS);
  const { devis, fichiers } = deps.propositions;
  const refuser = (reply: FastifyReply) => reply.code(401).header('cache-control', 'no-store').send({ error: REFUS });
  const refuserDevis = (reply: FastifyReply, issue: keyof typeof REFUS_DEVIS) => {
    const [code, error] = REFUS_DEVIS[issue];
    return reply.code(code).header('cache-control', 'no-store').send({ error, code: issue });
  };
  const servir = (reply: FastifyReply, r: { issue: 'ok'; octets: Buffer; type: string } | { issue: keyof typeof REFUS_FICHIER }) => {
    if (r.issue === 'ok') return reply.header('cache-control', 'no-store').header('content-type', r.type).send(r.octets);
    const [code, error] = REFUS_FICHIER[r.issue];
    return reply.code(code).header('cache-control', 'no-store').send({ error });
  };
  /** La page et l'accès du jeton présenté, tant qu'il l'ouvre encore. */
  const ouverteAvec = async (req: FastifyRequest<{ Params: { nom: string } }>): Promise<{ acces: AccesPage; page: PagePublique } | null> => {
    const jeton = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1];
    const acces = jeton ? await verifyAccesPage(jeton, deps.secret) : null;
    const page = acces && await deps.propositions.relire(req.params.nom, acces);
    return acces && page && { acces, page };
  };
  /** `false` : le refus est parti. */
  const admettre = async (req: FastifyRequest, reply: FastifyReply, plafond: PlafondPartage, page: string): Promise<boolean> => {
    const essai = await verifierTentative(plafond, empreinteTentative({ ip: reseauDuClient(req) }, page), TROP);
    if (!essai.acceptee) await refuserTropDeRequetes(reply, essai.attenteMs, essai.message);
    return essai.acceptee;
  };

  app.post<{ Params: { nom: string } }>('/propositions/:nom/ouvrir', { bodyLimit: 4096 }, async (req, reply) => {
    const lu = ouverture.safeParse(req.body);
    if (!lu.success) return reply.code(400).send({ error: 'un mot de passe est attendu' });
    const { nom } = req.params;
    // Compté avant de savoir si la page existe, et sur le nom TAPÉ : une adresse inconnue se ferme au même essai qu'une vraie.
    if (!await admettre(req, reply, essais, nom.toLowerCase())) return reply;
    const ouverte = await deps.propositions.ouvrir(nom, lu.data.motDePasse);
    if (!ouverte) {
      const { restant, accepte, indisponible } = await rates.consommer(empreinteTentative({ ip: 'tous' }, nom.toLowerCase()));
      // Le dernier du quota, donc une seule alerte par fenêtre.
      if (accepte && !indisponible && restant === 0) {
        deps.alerter(`${RATES.max} mots de passe ratés en 15 minutes sur la page /devis/${nom.toLowerCase().replace(/[^a-z0-9-]/g, '?').slice(0, 40)}. Si ça continue, changez son mot de passe dans /ops.`);
      }
      return refuser(reply);
    }
    const jeton = await signAccesPage(ouverte.acces, deps.secret);
    return reply.header('cache-control', 'no-store').send({ jeton, page: ouverte.page });
  });

  /** La page relit cette route chaque minute : elle ne compte pas comme un essai. */
  app.get<{ Params: { nom: string } }>('/propositions/:nom', async (req, reply) => {
    const ouverte = await ouverteAvec(req);
    return ouverte ? reply.header('cache-control', 'no-store').send({ page: ouverte.page }) : refuser(reply);
  });

  /** Le client règle, l'équipe génère : le jeton dit quelle page, le code dit que c'est nous. */
  app.post<{ Params: { nom: string } }>('/propositions/:nom/devis', { bodyLimit: 16_384 }, async (req, reply) => {
    const ouverte = await ouverteAvec(req);
    if (!ouverte) return refuser(reply);
    const lu = demandeDevis.safeParse(req.body);
    if (!lu.success) return reply.code(400).send({ error: 'demande de devis illisible' });
    if (!devis.configure) return refuserDevis(reply, 'pas_configure');
    // Compté avant de comparer, et sur la page : deviner le code sur l'une n'aide pas sur une autre.
    if (!await admettre(req, reply, essaisDuCode, ouverte.acces.page)) return reply;
    // 403 et non 401 : la page lirait un 401 comme un accès expiré, et redemanderait le mot de passe.
    if (!devis.codeJuste(lu.data.codeEquipe)) return reply.code(403).send({ error: 'Le code de l’équipe est incorrect.', code: 'code_equipe' });
    const { issue, page } = await devis.generer(ouverte.acces.page, lu.data.hypotheses);
    return issue === 'ok' && page ? reply.header('cache-control', 'no-store').send({ page: await deps.propositions.pagePublique(page) }) : refuserDevis(reply, issue === 'ok' ? 'inconnue' : issue);
  });

  app.get<{ Params: { nom: string } }>('/propositions/:nom/devis.pdf', async (req, reply) => {
    const ouverte = await ouverteAvec(req);
    if (!ouverte) return refuser(reply);
    if (!await admettre(req, reply, telechargements, ouverte.acces.page)) return reply;
    const r = await devis.pdf(ouverte.acces.page);
    if (r.issue !== 'ok') return refuserDevis(reply, r.issue);
    return reply.header('cache-control', 'no-store').header('content-type', 'application/pdf')
      .header('content-disposition', `attachment; filename="Devis-${r.numero.replace(/[^\w.-]+/g, '-')}.pdf"`).send(r.pdf);
  });

  app.get<{ Params: { nom: string } }>('/propositions/:nom/logo', async (req, reply) => {
    const ouverte = await ouverteAvec(req);
    return ouverte ? servir(reply, await fichiers.logo(ouverte.acces.page)) : refuser(reply);
  });

  app.get<{ Params: { nom: string; id: string } }>('/propositions/:nom/documents/:id', async (req, reply) => {
    const ouverte = await ouverteAvec(req);
    if (!ouverte) return refuser(reply);
    if (!await admettre(req, reply, lectures, ouverte.acces.page)) return reply;
    // 🔴 Cherché parmi ceux que CETTE page montre : case décochée, elle n'en a aucun, et une adresse gardée n'ouvre rien.
    const montre = ouverte.page.documents.some((d) => d.id === req.params.id);
    const r = montre ? await fichiers.document(req.params.id) : { issue: 'inconnue' as const };
    if (r.issue !== 'ok') return servir(reply, r);
    return reply.header('cache-control', 'no-store').header('content-type', 'application/pdf').header('content-length', r.taille).send(r.flux);
  });
}
