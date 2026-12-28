import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { meneA, saisieDomaine } from '../agences/domaine-propre';
import { lireLogo, saisieMarque } from '../agences/marque';
import type { PgMarquesStore } from '../agences/marque.pg';
import {
  changerFormuleDuClient, choisirLigneDuClient, CLIENT_INCONNU, contexteDuGeste, creerClient, reglerIaDuClient,
  type Contexte, type DepsGestesAgence,
} from '../agences/gestes';
import type { PgAgencesStore } from '../agences/store.pg';
import { makeJournal } from '../audit/journal';
import { PRIX_AGENCE_HT_CENTIMES } from '../agences/prix';
import { htCentimesWhatsapp, OFFRES_WHATSAPP } from '../stripe/offres-whatsapp';
import { gardeEtendue, type Guard, type PreHandler } from '../auth/middleware';
import { corpsDuRefus, refus, type Issue, type Refus } from '../lib/issue';
import { espaceVerifie } from './scope';
import { inviterMembre, lireInvitation, type DepsInvitation } from './users';

/**
 * LES CLIENTS D'UNE AGENCE (0367, onglet « Clients ») : `:tenantId` est l'espace de l'agence, `:clientId` celui d'un de ses
 * marchands. Administrateurs seulement.
 */
export interface ClientsAgenceRouteDeps extends DepsGestesAgence {
  agences: DepsGestesAgence['agences'] & Pick<PgAgencesStore, 'marchands' | 'domainePropre' | 'domainePris' | 'poserDomainePropre'>;
  /** La marque de l'agence (0377) : elle la publie elle-même, `/ops` peut la retirer. */
  marques: Pick<PgMarquesStore, 'deAgences' | 'proposer' | 'valider'>;
  /** Le domaine des adresses d'agence (`DOMAINE_AGENCES`), `''` : aucun. */
  domaineAgences: string;
  /** Ouvre `<agence>.<domaine>` sur la console (`src/agences/vercel.ts`). Sans domaine, rien à ouvrir : jamais appelée. */
  ouvrirAdresse(nom: string): Promise<boolean>;
  /** Fait RENVOYER un domaine propre vers l'adresse neutre de l'agence (`src/agences/vercel.ts`) : aucune page n'y est servie. */
  renvoyerAdresse(nom: string, vers: string): Promise<boolean>;
  /** Ferme un domaine propre quitté. Au mieux : un échec est au journal, et ce qui reste ne fait que renvoyer. */
  fermerAdresse(nom: string): Promise<void>;
  /** Le DNS de ce domaine mène-t-il à cette adresse ? (`src/agences/domaine-propre.ts`) */
  meneA?: typeof meneA;
  /** Prévenir l'équipe (Telegram) : une marque neuve est en ligne, ou son adresse ne s'ouvre pas. */
  prevenir(texte: string): void;
  /** L'invitation de Compte & équipe, la même : même compte en attente, même lien, même e-mail. */
  invitation: Omit<DepsInvitation, 'audit'>;
}

export const corpsInvitation = z.object({ email: z.string(), nom: z.string().optional() }).strict();

const ADRESSE_FERMEE = refus(409, 'Votre marque est enregistrée, mais son adresse ne s’ouvre pas encore. Réessayez dans quelques minutes : si rien ne change, écrivez-nous, nous sommes prévenus.', { code: 'adresse_non_ouverte' });
const ADRESSE_PRISE = refus(409, 'Cette adresse est déjà celle d’une autre agence : choisissez-en une autre.', { code: 'sous_domaine_pris' });
const MARQUE_D_ABORD = refus(409, 'Mettez d’abord votre marque en ligne : votre domaine mène à l’adresse qu’elle vous donne.', { code: 'marque_absente' });
const DOMAINE_PRIS = refus(409, 'Ce domaine est déjà celui d’une autre agence.', { code: 'domaine_pris' });
const DNS_ABSENT = refus(409, 'L’enregistrement n’est pas encore visible. Vérifiez-le chez votre hébergeur de domaine, puis réessayez : il met de quelques minutes à une heure.', { code: 'dns_absent' });
const DOMAINE_FERME = refus(409, 'L’enregistrement est bon, mais votre domaine ne s’ouvre pas encore. Réessayez dans quelques minutes : si rien ne change, écrivez-nous, nous sommes prévenus.', { code: 'domaine_non_ouvert' });
const MARQUE_CHANGEE = refus(409, 'Votre marque vient d’être modifiée dans une autre fenêtre : rechargez la page.', { code: 'marque_changee' });
const refuser = (reply: FastifyReply, r: Refus) => reply.code(r.statut).send(corpsDuRefus(r));
const rendre = <T>(reply: FastifyReply, r: Issue<T>, statut = 200) => (r.ok ? reply.code(statut).send(r.valeur) : refuser(reply, r));

export function registerClientsAgence(app: FastifyInstance, deps: ClientsAgenceRouteDeps, garde: Guard, limiteCouteuse?: PreHandler): void {
  const journal = makeJournal(deps.audit);
  const lourd = gardeEtendue(garde, limiteCouteuse);

  /**
   * 🔴 LE SEUL POSEUR DES ROUTES DU MODULE. Chaque handler passe d'abord la porte (`contexteDuGeste`) et ne reçoit `clientId` que
   * d'elle : il ne peut pas lire celui de l'adresse sans contrôle.
   */
  const poser = (
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', suite: string,
    handler: (c: Contexte, req: FastifyRequest, reply: FastifyReply) => Promise<unknown>,
    options: { preHandler: Guard } = { preHandler: garde },
  ): void => {
    app.route({
      method, url: `/tenants/:tenantId/clients${suite}`, ...options,
      handler: async (req, reply) => {
        const tenant = espaceVerifie(req);
        const { clientId } = req.params as { clientId?: string };
        const c = await contexteDuGeste(deps.agences, tenant, clientId, method !== 'GET');
        return c.ok ? handler(c.valeur, req, reply) : refuser(reply, c);
      },
    });
  };

  poser('GET', '', async ({ agence }, _req, reply) => reply.code(200).send({
    agence: { nom: agence.nom, plafondFree: agence.plafondFree, suspendue: agence.suspendueLe !== null },
    clients: (await deps.agences.marchands([agence.id])).get(agence.id) ?? [],
    ligne: {
      enVente: deps.ligne.enVente, prixCentimes: PRIX_AGENCE_HT_CENTIMES.ligne,
      recharges: OFFRES_WHATSAPP.map((offre) => ({ offre, htCentimes: htCentimesWhatsapp(offre) })),
    },
  }));

  /** Ce que l'agence a enregistré, et ce qui est en ligne. */
  poser('GET', '/marque', async ({ agence }, _req, reply) => reply.code(200).send({
    ...(await deps.marques.deAgences([agence.id])).get(agence.id)!, domaine: deps.domaineAgences || null,
    domainePropre: deps.domaineAgences === '' ? null : await deps.agences.domainePropre(agence.id),
  }));

  /**
   * L'agence publie sa marque, sans relecture. 🔴 L'adresse s'ouvre AVANT la mise en ligne : une marque servie envoie les
   * invitations vers elle, une adresse fermée les rendrait mortes. Une route lourde : chaque adresse neuve entre chez Vercel.
   */
  poser('PUT', '/marque', async ({ tenant, agence }, req, reply) => {
    const lu = saisieMarque.safeParse(req.body);
    if (!lu.success) return reply.code(400).send({ error: lu.error.issues[0]!.message });
    const { logo: logoSaisi, icone: iconeSaisie, ...marque } = lu.data;
    const logo = typeof logoSaisi === 'string' ? lireLogo(logoSaisi) : logoSaisi;
    if (typeof logo === 'string') return reply.code(400).send({ error: logo });
    const icone = typeof iconeSaisie === 'string' ? lireLogo(iconeSaisie, 'L’icône') : iconeSaisie;
    if (typeof icone === 'string') return reply.code(400).send({ error: icone });
    const lire = async () => (await deps.marques.deAgences([agence.id])).get(agence.id)!;
    const avant = await lire();
    const version = await deps.marques.proposer(agence.id, marque, logo, icone);
    const adresse = deps.domaineAgences === '' ? marque.sousDomaine : `${marque.sousDomaine}.${deps.domaineAgences}`;
    if (deps.domaineAgences !== '' && avant.validee?.sousDomaine !== marque.sousDomaine && !(await deps.ouvrirAdresse(adresse))) {
      deps.prevenir(`L’adresse ${adresse} de l’agence « ${agence.nom} » ne s’ouvre pas chez Vercel (la raison est au journal) : sa marque attend.`);
      return refuser(reply, ADRESSE_FERMEE);
    }
    const r = await deps.marques.valider(tenant, version, req.auth!.userId);
    if (r === 'inconnu') return refuser(reply, CLIENT_INCONNU);
    if (r === 'changee') return refuser(reply, MARQUE_CHANGEE);
    if (r === 'prise') return refuser(reply, ADRESSE_PRISE);
    // Une adresse neuve : son domaine propre renvoyait vers l'ancienne, qu'une autre agence peut désormais prendre.
    if (deps.domaineAgences !== '' && avant.validee?.sousDomaine !== marque.sousDomaine) {
      const propre = await deps.agences.domainePropre(agence.id);
      if (propre !== null && !(await deps.renvoyerAdresse(propre, adresse))) {
        deps.prevenir(`Le domaine ${propre} de l’agence « ${agence.nom} » ne renvoie pas vers sa nouvelle adresse ${adresse} (la raison est au journal) : à corriger chez Vercel.`);
      }
    }
    await journal(tenant, req, 'agence.marque_publiee', { kind: 'tenant', id: tenant }, { sousDomaine: marque.sousDomaine, couleur: marque.couleur });
    // La même marque réenregistrée ne prévient pas ; un nom, une adresse ou un logo neufs, si : l'équipe les regarde après coup.
    const apres = await lire();
    if ((['nom', 'sousDomaine', 'logo', 'icone', 'accueil', 'invitation', 'lienAide'] as const).some((c) => avant.validee?.[c] !== apres.validee?.[c])) {
      deps.prevenir(`L’agence « ${agence.nom} » a mis sa marque en ligne : ${marque.nom}, ${adresse}. À regarder dans /ops, onglet Agences.`);
    }
    return reply.code(200).send(apres);
  }, lourd);

  /**
   * Le domaine propre de l'agence (0383), écrit seulement une fois son DNS lu et son renvoi posé : une adresse rangée est une
   * adresse qui marche. Il renvoie vers l'adresse neutre, où est la console.
   *
   * 🔴 « Pris » se lit AVANT Vercel : une agence qui reprend l'ancien sous-domaine d'une autre passe la preuve du DNS de cette
   * autre, et changerait où mène son domaine avant que la base ne la refuse.
   */
  poser('PUT', '/domaine', async ({ tenant, agence }, req, reply) => {
    if (deps.domaineAgences === '') return refuser(reply, CLIENT_INCONNU);
    const lu = saisieDomaine(deps.domaineAgences).safeParse(req.body);
    if (!lu.success) return reply.code(400).send({ error: lu.error.issues[0]!.message });
    const { domaine } = lu.data;
    const servie = (await deps.marques.deAgences([agence.id])).get(agence.id)!.validee;
    if (servie === null) return refuser(reply, MARQUE_D_ABORD);
    const cible = `${servie.sousDomaine}.${deps.domaineAgences}`;
    if (await deps.agences.domainePris(agence.id, domaine)) return refuser(reply, DOMAINE_PRIS);
    if (!(await (deps.meneA ?? meneA)(domaine, cible))) return refuser(reply, DNS_ABSENT);
    if (!(await deps.renvoyerAdresse(domaine, cible))) {
      deps.prevenir(`Le domaine ${domaine} de l’agence « ${agence.nom} » ne s’ouvre pas chez Vercel, alors que son DNS est bon (la raison est au journal).`);
      return refuser(reply, DOMAINE_FERME);
    }
    const r = await deps.agences.poserDomainePropre(agence.id, domaine);
    if (r === 'pris') return refuser(reply, DOMAINE_PRIS);
    if (r.avant !== null && r.avant !== domaine) await deps.fermerAdresse(r.avant);
    if (r.avant !== domaine) {
      await journal(tenant, req, 'agence.domaine_ouvert', { kind: 'tenant', id: tenant }, { domaine });
      deps.prevenir(`L’agence « ${agence.nom} » fait mener ${domaine} à sa console, ${cible}.`);
    }
    return reply.code(200).send({ domainePropre: domaine });
  }, lourd);

  poser('DELETE', '/domaine', async ({ tenant, agence }, req, reply) => {
    const r = await deps.agences.poserDomainePropre(agence.id, null);
    if (r !== 'pris' && r.avant !== null) {
      await deps.fermerAdresse(r.avant);
      await journal(tenant, req, 'agence.domaine_retire', { kind: 'tenant', id: tenant }, { domaine: r.avant });
    }
    return reply.code(200).send({ domainePropre: null });
  }, lourd);

  poser('POST', '', async (c, req, reply) => rendre(reply, await creerClient(deps, c, req, req.body), 201));
  poser('PATCH', '/:clientId', async (c, req, reply) => rendre(reply, await changerFormuleDuClient(deps, c, req, req.body)));
  poser('PUT', '/:clientId/ia', async (c, req, reply) => rendre(reply, await reglerIaDuClient(deps, c, req, req.body)));
  poser('PUT', '/:clientId/ligne', async (c, req, reply) => rendre(reply, await choisirLigneDuClient(deps, c, req, req.body)));

  /** Recharger sa ligne, avec la carte de l'agence : la page de Stripe, dont la facture est à l'agence. Seul le webhook crédite. */
  poser('POST', '/:clientId/ligne/recharge', async (c, req, reply) => {
    const r = await deps.ligne.recharger(c.tenant, c.clientId, req.body, req.auth?.userId ?? '');
    return r.ok ? reply.code(200).send({ url: r.valeur.url }) : refuser(reply, r);
  }, lourd);

  /**
   * 🔴 Une route lourde, comme l'invitation de Compte & équipe : chaque appel fait partir un e-mail de notre domaine, au nom de
   * l'agence, vers une adresse qu'elle choisit.
   */
  poser('POST', '/:clientId/invitations', async (c, req, reply) => {
    const corps = corpsInvitation.safeParse(req.body);
    if (!corps.success) return reply.code(400).send({ error: 'email requis, nom facultatif' });
    // Le marchand administre son espace. Une limite de sa formule lève, et la route la rend comme Compte & équipe.
    const lu = lireInvitation({ email: corps.data.email, role: 'admin', ...(corps.data.nom === undefined ? {} : { name: corps.data.nom }) });
    if (!lu.ok) return refuser(reply, lu);
    const r = await inviterMembre({ ...deps.invitation, audit: deps.audit, motDeLAgence: true }, c.clientId, lu.valeur, req);
    if (!r.ok) return refuser(reply, r);
    // Le journal du marchand porte déjà l'invitation (`inviterMembre`) ; celui de l'agence, ici.
    await journal(c.tenant, req, 'agence.client_invite', { kind: 'tenant', id: c.clientId }, { emailSent: r.valeur.emailSent });
    return reply.code(201).send(r.valeur);
  }, lourd);
}
