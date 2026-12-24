import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { meneA, saisieDomaine } from '../agences/domaine-propre';
import { lireLogo, saisieMarque } from '../agences/marque';
import type { PgMarquesStore } from '../agences/marque.pg';
import { FORMULES_AGENCE, type Agence, type PgAgencesStore, type RefusAgence, type ReglageIa } from '../agences/store.pg';
import { makeJournal, type AuditSink } from '../audit/journal';
import type { AuditAction } from '../audit/store.pg';
import { PRIX_AGENCE_HT_CENTIMES } from '../agences/prix';
import { htCentimesWhatsapp, OFFRES_WHATSAPP } from '../stripe/offres-whatsapp';
import { gardeEtendue, type Guard, type PreHandler } from '../auth/middleware';
import { corpsDuRefus, refus, type Issue, type Refus } from '../lib/issue';
import { MESSAGE_NOM_ESPACE_INVALIDE, nomEspace } from '../user/nom-espace';
import { espaceVerifie, estUuid } from './scope';
import { inviterMembre, lireInvitation, type DepsInvitation } from './users';

/**
 * LES CLIENTS D'UNE AGENCE (0367, onglet « Clients ») : `:tenantId` est l'espace de l'agence, `:clientId` celui d'un de ses
 * marchands. Administrateurs seulement.
 */
export interface ClientsAgenceRouteDeps {
  agences: Pick<PgAgencesStore, 'contexte' | 'marchands' | 'creerMarchand' | 'changerFormule' | 'choisirLigne' | 'reglerIa' | 'domainePropre' | 'poserDomainePropre'>;
  /** La marque de l'agence (0377) : elle la publie elle-même, `/ops` peut la retirer. */
  marques: Pick<PgMarquesStore, 'deAgences' | 'proposer' | 'valider'>;
  /** Le domaine des adresses d'agence (`DOMAINE_AGENCES`), `''` : aucun. */
  domaineAgences: string;
  /** Ouvre `<agence>.<domaine>` sur la console (`src/agences/vercel.ts`). Sans domaine, rien à ouvrir : jamais appelée. */
  ouvrirAdresse(nom: string): Promise<boolean>;
  /** Ferme un domaine propre quitté. Au mieux : un échec est au journal, la console n'y reconnaît déjà plus l'agence. */
  fermerAdresse(nom: string): Promise<void>;
  /** Le DNS de ce domaine mène-t-il à cette adresse ? (`src/agences/domaine-propre.ts`) */
  meneA?: typeof meneA;
  /** Prévenir l'équipe (Telegram) : une marque neuve est en ligne, ou son adresse ne s'ouvre pas. */
  prevenir(texte: string): void;
  /** L'invitation de Compte & équipe, la même : même compte en attente, même lien, même e-mail. */
  invitation: Omit<DepsInvitation, 'audit'>;
  audit: AuditSink;
  /** La ligne de crédit d'un client (0386) : ses messages passent par elle, sans carte chez Meta. */
  ligne: {
    /** Son prix est posé et la fenêtre du partenaire est ouverte : sans l'une ou l'autre, elle ne se prend pas. */
    enVente: boolean;
    /** Son numéro est déjà connecté avec sa carte chez Meta (`numeroAvecCarte`) : Meta refuse de l'y passer. */
    numeroAvecCarte(clientId: string): Promise<boolean>;
    /** La page de Stripe où l'agence `tenant` recharge ce client avec SA carte. Le client, déjà vérifié comme le sien. */
    recharger(tenant: string, clientId: string, corps: unknown, payeur: string): Promise<Issue<{ url: string }>>;
  };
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
const corpsLigne = z.object({ prise: z.boolean() }).strict();
const corpsInvitation = z.object({ email: z.string(), nom: z.string().optional() }).strict();
const FORMULES_LUES = FORMULES_AGENCE.join(', ');

const INCONNU = refus(404, 'client introuvable');
const ADRESSE_FERMEE = refus(409, 'Votre marque est enregistrée, mais son adresse ne s’ouvre pas encore. Réessayez dans quelques minutes : si rien ne change, écrivez-nous, nous sommes prévenus.', { code: 'adresse_non_ouverte' });
const ADRESSE_PRISE = refus(409, 'Cette adresse est déjà celle d’une autre agence : choisissez-en une autre.', { code: 'sous_domaine_pris' });
const MARQUE_D_ABORD = refus(409, 'Mettez d’abord votre marque en ligne : votre domaine mène à l’adresse qu’elle vous donne.', { code: 'marque_absente' });
const DOMAINE_PRIS = refus(409, 'Ce domaine est déjà celui d’une autre agence.', { code: 'domaine_pris' });
const DNS_ABSENT = refus(409, 'L’enregistrement n’est pas encore visible. Vérifiez-le chez votre hébergeur de domaine, puis réessayez : il met de quelques minutes à une heure.', { code: 'dns_absent' });
const DOMAINE_FERME = refus(409, 'L’enregistrement est bon, mais votre domaine ne s’ouvre pas encore. Réessayez dans quelques minutes : si rien ne change, écrivez-nous, nous sommes prévenus.', { code: 'domaine_non_ouvert' });
const MARQUE_CHANGEE = refus(409, 'Votre marque vient d’être modifiée dans une autre fenêtre : rechargez la page.', { code: 'marque_changee' });
const CARTE_REQUISE = refus(409, 'Enregistrez d’abord votre carte, dans « Facturation ». Rien n’est débité tant qu’aucun client en Solo ou en Pro n’a connecté son numéro.', { code: 'carte_requise' });
const LIGNE_INDISPONIBLE = refus(503, 'La ligne de crédit n’est pas encore disponible pour vos clients.', { code: 'ligne_indisponible' });
const LIGNE_TROP_TARD = refus(409, 'Le numéro de ce client est déjà connecté avec sa carte chez Meta : il ne peut plus passer sur la ligne de crédit.', { code: 'numero_avec_carte' });
const refusDe = (r: RefusAgence, plafondFree: number): Refus => {
  if (r === 'suspendue') return refus(409, 'Votre compte agence est suspendu : vos clients se consultent, rien ne se modifie. Écrivez-nous.', { code: 'agence_suspendue' });
  if (r === 'plafond_free') return refus(409, `Vous avez atteint votre limite de ${plafondFree} clients en Free : choisissez une autre formule.`, { code: 'plafond_free', max: plafondFree });
  if (r === 'ligne') return refus(409, 'Arrêtez d’abord la ligne de crédit de ce client : elle ne va qu’avec la formule Pro, et vous la gardez jusqu’à la fin du mois payé.', { code: 'ligne_en_cours' });
  if (r === 'pas_pro') return refus(409, 'La ligne de crédit ne va qu’avec la formule Pro : passez d’abord ce client en Pro.', { code: 'ligne_hors_pro' });
  return INCONNU;
};
const refuser = (reply: FastifyReply, r: Refus) => reply.code(r.statut).send(corpsDuRefus(r));

/** Ce que l'étape a vérifié, et que chaque route reçoit. */
interface Contexte { tenant: string; agence: Agence; clientId: string; carteRequise: boolean }

export function registerClientsAgence(app: FastifyInstance, deps: ClientsAgenceRouteDeps, garde: Guard, limiteCouteuse?: PreHandler): void {
  const journal = makeJournal(deps.audit);
  const lourd = gardeEtendue(garde, limiteCouteuse);

  /**
   * 🔴 LE SEUL POSEUR DES ROUTES DU MODULE. Avant chaque handler : l'espace de la session a une agence, et `:clientId`, s'il
   * est dans l'adresse, est un de ses marchands ; sinon 404, la même réponse pour un espace d'une autre agence, un client
   * direct, l'espace de l'agence et un identifiant inventé. Une agence suspendue n'écrit rien. Sans sa carte (0384), une agence
   * règle sa marque et crée des clients en Free : ni Solo, ni Pro, ni invitation (`CARTE_REQUISE`). Un handler ne reçoit
   * `clientId` que d'ici : il ne peut pas lire celui de l'adresse sans contrôle.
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
        if (clientId !== undefined && !estUuid(clientId)) return refuser(reply, INCONNU);
        const lu = await deps.agences.contexte(tenant, clientId ?? null);
        if (lu === null || (clientId !== undefined && !lu.estClient)) return refuser(reply, INCONNU);
        if (method !== 'GET' && lu.agence.suspendueLe !== null) return refuser(reply, refusDe('suspendue', lu.agence.plafondFree));
        return handler({ tenant, agence: lu.agence, clientId: clientId ?? '', carteRequise: lu.carteRequise }, req, reply);
      },
    });
  };

  /** Une ligne au journal de l'agence, et la même à celui du marchand : chacun lit ce qui a été fait, et par qui. */
  const auxDeux = async (req: FastifyRequest, c: Contexte, clientId: string, action: AuditAction, detail: Record<string, unknown>): Promise<void> => {
    for (const espace of [c.tenant, clientId]) await journal(espace, req, action, { kind: 'tenant', id: clientId }, detail);
  };

  poser('GET', '', async ({ agence, carteRequise }, _req, reply) => reply.code(200).send({
    agence: { nom: agence.nom, plafondFree: agence.plafondFree, suspendue: agence.suspendueLe !== null, carteRequise },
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
    if (r === 'inconnu') return refuser(reply, INCONNU);
    if (r === 'changee') return refuser(reply, MARQUE_CHANGEE);
    if (r === 'prise') return refuser(reply, ADRESSE_PRISE);
    await journal(tenant, req, 'agence.marque_publiee', { kind: 'tenant', id: tenant }, { sousDomaine: marque.sousDomaine, couleur: marque.couleur });
    // La même marque réenregistrée ne prévient pas ; un nom, une adresse ou un logo neufs, si : l'équipe les regarde après coup.
    const apres = await lire();
    if ((['nom', 'sousDomaine', 'logo', 'icone', 'accueil', 'invitation', 'lienAide'] as const).some((c) => avant.validee?.[c] !== apres.validee?.[c])) {
      deps.prevenir(`L’agence « ${agence.nom} » a mis sa marque en ligne : ${marque.nom}, ${adresse}. À regarder dans /ops, onglet Agences.`);
    }
    return reply.code(200).send(apres);
  }, lourd);

  /**
   * Le domaine propre de l'agence (0383), écrit seulement une fois son DNS lu et son nom ouvert : une adresse rangée est une
   * adresse qui marche. L'adresse neutre reste ouverte à côté.
   */
  poser('PUT', '/domaine', async ({ tenant, agence }, req, reply) => {
    if (deps.domaineAgences === '') return refuser(reply, INCONNU);
    const lu = saisieDomaine(deps.domaineAgences).safeParse(req.body);
    if (!lu.success) return reply.code(400).send({ error: lu.error.issues[0]!.message });
    const { domaine } = lu.data;
    const servie = (await deps.marques.deAgences([agence.id])).get(agence.id)!.validee;
    if (servie === null) return refuser(reply, MARQUE_D_ABORD);
    const cible = `${servie.sousDomaine}.${deps.domaineAgences}`;
    if (!(await (deps.meneA ?? meneA)(domaine, cible))) return refuser(reply, DNS_ABSENT);
    if (!(await deps.ouvrirAdresse(domaine))) {
      deps.prevenir(`Le domaine ${domaine} de l’agence « ${agence.nom} » ne s’ouvre pas chez Vercel, alors que son DNS est bon (la raison est au journal).`);
      return refuser(reply, DOMAINE_FERME);
    }
    const r = await deps.agences.poserDomainePropre(agence.id, domaine);
    if (r === 'pris') return refuser(reply, DOMAINE_PRIS);
    if (r.avant !== null && r.avant !== domaine) await deps.fermerAdresse(r.avant);
    if (r.avant !== domaine) {
      await journal(tenant, req, 'agence.domaine_ouvert', { kind: 'tenant', id: tenant }, { domaine });
      deps.prevenir(`L’agence « ${agence.nom} » ouvre sa console sous ${domaine}.`);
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

  poser('POST', '', async (c, req, reply) => {
    const lu = corpsCreation.safeParse(req.body);
    if (!lu.success) {
      const sur = (champ: string): boolean => lu.error.issues.some((i) => i.path[0] === champ);
      return reply.code(400).send({ error: sur('nom') ? MESSAGE_NOM_ESPACE_INVALIDE : sur('ia') ? ATTENDU_IA : `nom et formule requis (${FORMULES_LUES})` });
    }
    if (c.carteRequise && lu.data.formule !== 'base') return refuser(reply, CARTE_REQUISE);
    const r = await deps.agences.creerMarchand(c.agence.id, lu.data.nom, lu.data.formule, reglageDe(lu.data.ia));
    if (typeof r === 'string') return refuser(reply, refusDe(r, c.agence.plafondFree));
    await auxDeux(req, c, r.id, 'agence.client_cree', { formule: lu.data.formule, ia: lu.data.ia.mode });
    return reply.code(201).send({ id: r.id, nom: lu.data.nom, formule: lu.data.formule });
  });

  poser('PATCH', '/:clientId', async (c, req, reply) => {
    const lu = corpsFormule.safeParse(req.body);
    if (!lu.success) return reply.code(400).send({ error: `formule requise (${FORMULES_LUES})` });
    if (c.carteRequise && lu.data.formule !== 'base') return refuser(reply, CARTE_REQUISE);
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

  /** Sa ligne de crédit, au mois. Prise, elle se choisit AVANT de connecter le numéro ; arrêtée, elle finit le mois payé. */
  poser('PUT', '/:clientId/ligne', async (c, req, reply) => {
    const lu = corpsLigne.safeParse(req.body);
    if (!lu.success) return reply.code(400).send({ error: 'prise requise : true ou false' });
    const { prise } = lu.data;
    if (prise) {
      if (!deps.ligne.enVente) return refuser(reply, LIGNE_INDISPONIBLE);
      if (c.carteRequise) return refuser(reply, CARTE_REQUISE);
      if (await deps.ligne.numeroAvecCarte(c.clientId)) return refuser(reply, LIGNE_TROP_TARD);
    }
    const r = await deps.agences.choisirLigne(c.agence.id, c.clientId, prise);
    if (typeof r === 'string') return refuser(reply, refusDe(r, c.agence.plafondFree));
    const jusquAu = r.jusquAu?.toISOString() ?? null;
    if (r.change) await auxDeux(req, c, c.clientId, prise ? 'agence.ligne_prise' : 'agence.ligne_arretee', prise ? {} : { jusquAu });
    return reply.code(200).send({ id: c.clientId, prise, jusquAu });
  });

  /** Recharger sa ligne, avec la carte de l'agence : la page de Stripe, dont la facture est à l'agence. Seul le webhook crédite. */
  poser('POST', '/:clientId/ligne/recharge', async (c, req, reply) => {
    const r = await deps.ligne.recharger(c.tenant, c.clientId, req.body, req.auth?.userId ?? '');
    if (!r.ok) return refuser(reply, r);
    return reply.code(200).send({ url: r.valeur.url });
  }, lourd);

  poser('POST', '/:clientId/invitations', async (c, req, reply) => {
    const corps = corpsInvitation.safeParse(req.body);
    if (!corps.success) return reply.code(400).send({ error: 'email requis, nom facultatif' });
    // Une invitation porte la marque de l'agence à quelqu'un : la carte dit au moins qui l'envoie.
    if (c.carteRequise) return refuser(reply, CARTE_REQUISE);
    // Le marchand administre son espace. Une limite de sa formule lève, et la route la rend comme Compte & équipe.
    const lu = lireInvitation({ email: corps.data.email, role: 'admin', ...(corps.data.nom === undefined ? {} : { name: corps.data.nom }) });
    if (!lu.ok) return refuser(reply, lu);
    const r = await inviterMembre({ ...deps.invitation, audit: deps.audit, motDeLAgence: true }, c.clientId, lu.valeur, req);
    if (!r.ok) return refuser(reply, r);
    // Le journal du marchand porte déjà l'invitation (`inviterMembre`) ; celui de l'agence, ici.
    await journal(c.tenant, req, 'agence.client_invite', { kind: 'tenant', id: c.clientId }, { emailSent: r.valeur.emailSent });
    return reply.code(201).send(r.valeur);
  });
}
