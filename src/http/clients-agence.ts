import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { lireLogo, saisieMarque } from '../agences/marque';
import type { PgMarquesStore } from '../agences/marque.pg';
import { FORMULES_AGENCE, type Agence, type PgAgencesStore, type RefusAgence, type ReglageIa } from '../agences/store.pg';
import { makeJournal, type AuditSink } from '../audit/journal';
import type { AuditAction } from '../audit/store.pg';
import type { Guard } from '../auth/middleware';
import { corpsDuRefus, refus, type Refus } from '../lib/issue';
import { MESSAGE_NOM_ESPACE_INVALIDE, nomEspace } from '../user/nom-espace';
import { espaceVerifie, estUuid } from './scope';
import { inviterMembre, lireInvitation, type DepsInvitation } from './users';

/**
 * LES CLIENTS D'UNE AGENCE (0367, onglet « Clients ») : `:tenantId` est l'espace de l'agence, `:clientId` celui d'un de ses
 * marchands. Administrateurs seulement.
 */
export interface ClientsAgenceRouteDeps {
  agences: Pick<PgAgencesStore, 'contexte' | 'marchands' | 'creerMarchand' | 'changerFormule' | 'reglerIa'>;
  /** La marque de l'agence (0377) : elle la propose, `/ops` la valide. */
  marques: Pick<PgMarquesStore, 'deAgences' | 'proposer'>;
  /** Le domaine des adresses d'agence (`DOMAINE_AGENCES`), `''` : aucun. */
  domaineAgences: string;
  /** Prévenir l'équipe (Telegram) : une marque attend sa validation. */
  prevenir(texte: string): void;
  /** L'invitation de Compte & équipe, la même : même compte en attente, même lien, même e-mail. */
  invitation: Omit<DepsInvitation, 'audit'>;
  audit: AuditSink;
  /** Le cache de l'offre de CETTE copie : la formule change tout de suite ici, en moins de 30 s ailleurs. */
  invaliderOffre(tenantId: string): void;
  /** Le plafond de la clé de modèle du marchand suit son IA (`remonterPlafondApresRecharge`), en arrière-plan : Vercel est lent. */
  remonterCle(tenantId: string): void;
}

const formule = z.enum(FORMULES_AGENCE);
/** Un budget se donne en euros entiers : 1 € au moins, ce qu'il faut pour ouvrir la clé de modèle de l'espace. */
const BUDGET_IA_MAX_EUROS = 10_000;
const ia = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('aucune') }).strict(),
  z.object({ mode: z.literal('illimite') }).strict(),
  z.object({ mode: z.literal('budget'), euros: z.number().int().min(1).max(BUDGET_IA_MAX_EUROS) }).strict(),
]);
const reglageDe = (l: z.infer<typeof ia>): ReglageIa => (l.mode === 'budget' ? { mode: 'budget', montantMicroEur: l.euros * 1_000_000 } : l);
const ATTENDU_IA = `ia requise : { mode: "aucune" }, { mode: "illimite" } ou { mode: "budget", euros: un nombre entier de 1 à ${BUDGET_IA_MAX_EUROS} }`;
const corpsCreation = z.object({ nom: nomEspace, formule, ia }).strict();
const corpsFormule = z.object({ formule }).strict();
const corpsInvitation = z.object({ email: z.string(), nom: z.string().optional() }).strict();
const FORMULES_LUES = FORMULES_AGENCE.join(', ');

const INCONNU = refus(404, 'client introuvable');
const refusDe = (r: RefusAgence, plafondFree: number): Refus => {
  if (r === 'suspendue') return refus(409, 'Votre compte agence est suspendu : vos clients se consultent, rien ne se modifie. Écrivez-nous.', { code: 'agence_suspendue' });
  if (r === 'plafond_free') return refus(409, `Vous avez atteint votre limite de ${plafondFree} clients en Free : choisissez une autre formule.`, { code: 'plafond_free', max: plafondFree });
  return INCONNU;
};
const refuser = (reply: FastifyReply, r: Refus) => reply.code(r.statut).send(corpsDuRefus(r));

/** Ce que l'étape a vérifié, et que chaque route reçoit. */
interface Contexte { tenant: string; agence: Agence; clientId: string }

export function registerClientsAgence(app: FastifyInstance, deps: ClientsAgenceRouteDeps, garde: Guard): void {
  const journal = makeJournal(deps.audit);

  /**
   * 🔴 LE SEUL POSEUR DES ROUTES DU MODULE. Avant chaque handler : l'espace de la session a une agence, et `:clientId`, s'il
   * est dans l'adresse, est un de ses marchands ; sinon 404, la même réponse pour un espace d'une autre agence, un client
   * direct, l'espace de l'agence et un identifiant inventé. Une agence suspendue n'écrit rien. Un handler ne reçoit
   * `clientId` que d'ici : il ne peut pas lire celui de l'adresse sans contrôle.
   */
  const poser = (
    method: 'GET' | 'POST' | 'PATCH' | 'PUT', suite: string,
    handler: (c: Contexte, req: FastifyRequest, reply: FastifyReply) => Promise<unknown>,
  ): void => {
    app.route({
      method, url: `/tenants/:tenantId/clients${suite}`, preHandler: garde,
      handler: async (req, reply) => {
        const tenant = espaceVerifie(req);
        const { clientId } = req.params as { clientId?: string };
        if (clientId !== undefined && !estUuid(clientId)) return refuser(reply, INCONNU);
        const lu = await deps.agences.contexte(tenant, clientId ?? null);
        if (lu === null || (clientId !== undefined && !lu.estClient)) return refuser(reply, INCONNU);
        if (method !== 'GET' && lu.agence.suspendueLe !== null) return refuser(reply, refusDe('suspendue', lu.agence.plafondFree));
        return handler({ tenant, agence: lu.agence, clientId: clientId ?? '' }, req, reply);
      },
    });
  };

  /** Une ligne au journal de l'agence, et la même à celui du marchand : chacun lit ce qui a été fait, et par qui. */
  const auxDeux = async (req: FastifyRequest, c: Contexte, clientId: string, action: AuditAction, detail: Record<string, unknown>): Promise<void> => {
    for (const espace of [c.tenant, clientId]) await journal(espace, req, action, { kind: 'tenant', id: clientId }, detail);
  };

  poser('GET', '', async ({ agence }, _req, reply) => reply.code(200).send({
    agence: { nom: agence.nom, plafondFree: agence.plafondFree, suspendue: agence.suspendueLe !== null },
    clients: (await deps.agences.marchands([agence.id])).get(agence.id) ?? [],
  }));

  /** Ce que l'agence a proposé, et ce qui est en ligne. */
  poser('GET', '/marque', async ({ agence }, _req, reply) => reply.code(200).send({
    ...(await deps.marques.deAgences([agence.id])).get(agence.id)!, domaine: deps.domaineAgences || null,
  }));

  poser('PUT', '/marque', async ({ tenant, agence }, req, reply) => {
    const lu = saisieMarque.safeParse(req.body);
    if (!lu.success) return reply.code(400).send({ error: lu.error.issues[0]!.message });
    const { logo: saisi, ...marque } = lu.data;
    const logo = typeof saisi === 'string' ? lireLogo(saisi) : saisi;
    if (typeof logo === 'string') return reply.code(400).send({ error: logo });
    const lire = async () => (await deps.marques.deAgences([agence.id])).get(agence.id)!;
    const avant = await lire();
    await deps.marques.proposer(agence.id, marque, logo);
    await journal(tenant, req, 'agence.marque_proposee', { kind: 'tenant', id: tenant }, { sousDomaine: marque.sousDomaine, couleur: marque.couleur });
    // Une marque qui attendait déjà a déjà prévenu : dix envois ne font pas dix alertes.
    if (avant.proposee === null || avant.proposee.version === avant.validee?.version) deps.prevenir(`L’agence « ${agence.nom} » a déposé sa marque : à valider dans /ops, onglet Agences.`);
    return reply.code(200).send(await lire());
  });

  poser('POST', '', async (c, req, reply) => {
    const lu = corpsCreation.safeParse(req.body);
    if (!lu.success) {
      const sur = (champ: string): boolean => lu.error.issues.some((i) => i.path[0] === champ);
      return reply.code(400).send({ error: sur('nom') ? MESSAGE_NOM_ESPACE_INVALIDE : sur('ia') ? ATTENDU_IA : `nom et formule requis (${FORMULES_LUES})` });
    }
    const r = await deps.agences.creerMarchand(c.agence.id, lu.data.nom, lu.data.formule, reglageDe(lu.data.ia));
    if (typeof r === 'string') return refuser(reply, refusDe(r, c.agence.plafondFree));
    await auxDeux(req, c, r.id, 'agence.client_cree', { formule: lu.data.formule, ia: lu.data.ia.mode });
    return reply.code(201).send({ id: r.id, nom: lu.data.nom, formule: lu.data.formule });
  });

  poser('PATCH', '/:clientId', async (c, req, reply) => {
    const lu = corpsFormule.safeParse(req.body);
    if (!lu.success) return reply.code(400).send({ error: `formule requise (${FORMULES_LUES})` });
    const r = await deps.agences.changerFormule(c.agence.id, c.clientId, lu.data.formule);
    if (typeof r === 'string') return refuser(reply, refusDe(r, c.agence.plafondFree));
    deps.invaliderOffre(c.clientId);
    if (r.avant !== lu.data.formule) await auxDeux(req, c, c.clientId, 'agence.formule_changee', { formule: lu.data.formule, formuleAvant: r.avant });
    return reply.code(200).send({ id: c.clientId, formule: lu.data.formule });
  });

  poser('PUT', '/:clientId/ia', async (c, req, reply) => {
    const lu = ia.safeParse(req.body);
    if (!lu.success) return reply.code(400).send({ error: ATTENDU_IA });
    const r = await deps.agences.reglerIa(c.agence.id, c.clientId, reglageDe(lu.data));
    if (typeof r === 'string') return refuser(reply, refusDe(r, c.agence.plafondFree));
    if (lu.data.mode !== 'aucune') deps.remonterCle(c.clientId);
    // 🔴 Le montant ne va qu'au journal de l'agence : le marchand ne lit aucun euro (décision du 2026-12-23).
    const detail = { ia: lu.data.mode, iaAvant: r.avant };
    const cible = { kind: 'tenant' as const, id: c.clientId };
    await journal(c.tenant, req, 'agence.ia_reglee', cible, { ...detail, ...(lu.data.mode === 'budget' ? { euros: lu.data.euros } : {}) });
    await journal(c.clientId, req, 'agence.ia_reglee', cible, detail);
    return reply.code(200).send({ id: c.clientId, ia: lu.data.mode });
  });

  poser('POST', '/:clientId/invitations', async (c, req, reply) => {
    const corps = corpsInvitation.safeParse(req.body);
    if (!corps.success) return reply.code(400).send({ error: 'email requis, nom facultatif' });
    // Le marchand administre son espace. Une limite de sa formule lève, et la route la rend comme Compte & équipe.
    const lu = lireInvitation({ email: corps.data.email, role: 'admin', ...(corps.data.nom === undefined ? {} : { name: corps.data.nom }) });
    if (!lu.ok) return refuser(reply, lu);
    const r = await inviterMembre({ ...deps.invitation, audit: deps.audit }, c.clientId, lu.valeur, req);
    if (!r.ok) return refuser(reply, r);
    // Le journal du marchand porte déjà l'invitation (`inviterMembre`) ; celui de l'agence, ici.
    await journal(c.tenant, req, 'agence.client_invite', { kind: 'tenant', id: c.clientId }, { emailSent: r.valeur.emailSent });
    return reply.code(201).send(r.valeur);
  });
}
