import { randomUUID } from 'node:crypto';
import { estAdresseDeVisiteur } from '../crm/identity';
import type { FlowRow } from '../flow/store.pg';
import type { PgInboxStore } from '../inbox/store.pg';
import { genreParAdresse, type MimeFichier } from '../medias/fichier';
import type { EnTeteMedia } from '../meta/client';
import { codeDeMediatheque, typeEnTete } from '../meta/template-media';
import type { SendResult } from '../meta/types';
import { creerEnvoisDeBloc, type ClientDesEnvois, type DepsEnvoisDeBloc, type EnvoisDeBloc } from '../workflow/envois-bloc';
import { contenuAvecReponses, contenuDeQuestion, contenuDuModele, formulairesDe, type ContenuDuSite, type FichierDuSite } from './contenu';
import { formulaireDuSite } from './formulaire';

/**
 * ÉCRIRE À UN VISITEUR DU SITE. Rien ne part vers un tiers : envoyer, c'est écrire le message dans son fil, d'où son panneau
 * le relit. Une écriture qui échoue est donc un envoi qui échoue, jamais un détail de journal.
 *
 * 🔴 Les quatre envois d'un bloc sont CEUX DE WHATSAPP (`creerEnvoisDeBloc`), joués avec un client qui écrit au lieu
 * d'appeler Meta : mêmes refus, mêmes variables, même ordre, sans une seconde version à tenir alignée. Seuls changent les
 * maillons qui touchent Meta : le client, et la préparation des fichiers (une adresse au lieu d'un dépôt chez Meta).
 */

/**
 * Écrit un message dans le fil d'un visiteur et rend son identifiant. `modele` : le modèle dont il est l'affichage. Sans lui, un
 * bouton de ce message touché une fois le parcours fini ne retrouverait pas sa branche (`bouton-apres-parcours.ts`).
 */
export type EcrireAuVisiteur = (tenant: string, waId: string, contenu: ContenuDuSite, origine: 'scenario' | 'ia', modele?: string) => Promise<SendResult>;

export function creerEcrireAuVisiteur(inbox: Pick<PgInboxStore, 'recordOutboundByWaId' | 'visiteurEstLa'>): EcrireAuVisiteur {
  return async (tenant, waId, contenu, origine, modele) => {
    // Écrire quand même ouvrirait, dans l'Inbox, la conversation d'un visiteur qui n'existe plus.
    if (!(await inbox.visiteurEstLa(tenant, waId))) throw new Error('ce visiteur n’est plus sur le site : sa conversation continue sur WhatsApp, ou elle est effacée');
    // L'unicité de `meta_message_id` est commune à tous les espaces et à tous les canaux : un tirage, jamais un compteur.
    const messageId = `site:${randomUUID()}`;
    await inbox.recordOutboundByWaId(tenant, waId, { body: contenu.texte, messageId, type: 'text', ...(modele ? { templateName: modele } : {}), origine, contenu });
    return { messageId };
  };
}

export interface DepsEnvoisDuSite {
  ecrire: EcrireAuVisiteur;
  /** Le type et le nom d'un fichier de la médiathèque, sans ses octets (`PgRcsMediaStore.ficheServie`). null = introuvable. */
  ficheDuFichier(tenant: string, code: string): Promise<{ mime: MimeFichier; nom: string | null } | null>;
  /** Un formulaire de l'espace (`PgFlowStore.getById`), relu à chaque envoi qui en propose un. */
  formulaire(tenant: string, flowId: string): Promise<FlowRow | null>;
}

/** Ce message ne peut pas s'afficher : un refus nommé, que `sendTemplate` et `sendFlow` rendent comme les leurs. */
class NonAffichable extends Error {}

const fichier = (e: EnTeteMedia): FichierDuSite => ({ type: e.type, adresse: e.id, ...(e.filename ? { nom: e.filename } : {}) });

/** Le client des envois d'un bloc, pour un visiteur : chaque méthode écrit ce que WhatsApp aurait affiché. */
function clientDuSite(tenant: string, deps: DepsEnvoisDuSite, lireModele: DepsEnvoisDeBloc['templateVarInfo']): ClientDesEnvois {
  const envoyer = async (waId: string, contenu: ContenuDuSite, modele?: string): Promise<SendResult> => {
    // 🔴 Refusé ici, où l'équipe prend la suite : le panneau ne l'ouvrirait pas, et le visiteur resterait devant un bouton mort.
    for (const id of formulairesDe(contenu)) {
      const lu = formulaireDuSite(await deps.formulaire(tenant, id));
      if ('refus' in lu) throw new NonAffichable(lu.refus);
    }
    return deps.ecrire(tenant, waId, contenu, 'scenario', modele);
  };
  const sendTemplate: ClientDesEnvois['sendTemplate'] = async (waId, spec) => {
    const lu = await lireModele(tenant, spec.name, spec.language);
    // Meta refuserait un modèle qui n'existe pas dans cette langue : le repli de la lecture sur le nom seul ne s'affiche pas.
    if (!lu?.affichage || lu.langue !== spec.language) throw new NonAffichable('introuvable chez Meta dans cette langue');
    if (lu.nonEnvoyable !== null) throw new NonAffichable(lu.nonEnvoyable);
    const contenu = contenuDuModele(lu.affichage, spec.components ?? []);
    if ('refus' in contenu) throw new NonAffichable(contenu.refus);
    return envoyer(waId, contenu, spec.name);
  };
  return {
    sendTemplate,
    // Jamais appelée : la lecture d'un modèle ne dit pas sa catégorie ici (`creerEnvoisDuSite`). Requise par le contrat.
    sendMarketing: async () => { throw new Error('un visiteur du site ne reçoit rien par la Marketing Messages API'); },
    sendText: (waId, texte) => envoyer(waId, { texte }),
    sendMedia: (waId, media, legende) => envoyer(waId, { texte: legende ?? '', fichier: fichier(media) }),
    sendInteractive: (waId, texte, boutons, media) => envoyer(waId, contenuAvecReponses(texte, boutons, media && fichier(media))),
    sendCtaUrl: (waId, texte, lien, media) => envoyer(waId, {
      texte, ...(media ? { fichier: fichier(media) } : {}), boutons: [{ texte: lien.texte.trim(), lien: lien.url.trim() }],
    }),
    sendList: (waId, texte, libelle, lignes) => envoyer(waId, contenuDeQuestion(texte, libelle, lignes)),
    sendFlowMessage: (waId, { body, flowId, cta }) => envoyer(waId, { texte: body, boutons: [{ texte: cta.trim(), formulaire: flowId }] }),
    signalerSaisie: async () => {}, // l'indicateur de WhatsApp porte sur un message reçu par Meta
  };
}

export function creerEnvoisDuSite(whatsapp: DepsEnvoisDeBloc, deps: DepsEnvoisDuSite): EnvoisDeBloc {
  const envois = creerEnvoisDeBloc({
    ...whatsapp,
    clientWhatsApp: async (tenant) => clientDuSite(tenant, deps, (...a) => whatsapp.templateVarInfo(...a)),
    // Sans catégorie : elle ne sert qu'à choisir l'API de Meta et à chiffrer l'envoi, et un message du site ne se paie pas.
    templateVarInfo: async (...a) => {
      const lu = await whatsapp.templateVarInfo(...a);
      return lu && { ...lu, category: undefined };
    },
    // 🔴 WhatsApp donne toujours un nom ; un visiteur n'en a pas tant qu'il ne l'a pas dit, et tout modèle qui salue par le nom lui
    // serait refusé. Un nom blanc : `contenuDuModele` l'efface.
    contactStore: {
      getResolvableByPhone: async (...a) => {
        const fiche = await whatsapp.contactStore.getResolvableByPhone(...a);
        return fiche && { ...fiche, profile_name: fiche.profile_name || ' ' };
      },
    },
    // Un visuel s'affiche par son adresse : elle tient lieu de l'identifiant que Meta rendrait.
    prepareHeaderMedia: async (_tenant, url) => url,
    prepareCarouselMedia: async (_tenant, cartes) => cartes.map((c) => ({ ...c, mediaId: c.mediaUrl })),
    prepareFichierDuBloc: async (tenant, url) => {
      const code = codeDeMediatheque(url);
      if (code === null) return { mediaId: url, type: genreParAdresse(url) ?? 'image', nom: null };
      const fiche = await deps.ficheDuFichier(tenant, code);
      const type = fiche && typeEnTete(fiche.mime);
      return fiche && type ? { mediaId: url, type, nom: fiche.nom } : null;
    },
    // Un document préparé pour un numéro n'est celui d'aucun visiteur.
    preparerDocumentDuContact: async () => null,
    recopierDocument: async () => ({ refus: 'un visiteur du site ne reçoit pas le document de sa fiche' }),
    // Meta doit savoir par quel écran un formulaire s'ouvre ; ici il s'ouvre par le premier.
    ecranDEntree: async () => '',
    formulaireChezMeta: async (_tenant, id) => ({ id }),
    // Le client vient d'écrire le message dans le fil : l'y écrire encore ferait une seconde bulle.
    inboxStore: { recordOutboundByWaId: async () => {} },
  });
  /** Un message qui ne peut pas s'afficher devient un refus ; toute autre panne remonte. */
  const refuser = (avant: string) => (err: unknown): string => {
    if (!(err instanceof NonAffichable)) throw err;
    return `${avant}${err.message}`;
  };
  return {
    ...envois,
    sendTemplate: (...a) => envois.sendTemplate(...a).catch(refuser(`template « ${a[2]} » : `)),
    sendFlow: (...a) => envois.sendFlow(...a).catch(refuser('')),
  };
}

/** 🔴 Le canal d'un envoi se lit sur l'ADRESSE, ici et nulle part ailleurs : aucun appelant du moteur n'a à y penser. */
export function envoisSelonLAdresse(whatsapp: EnvoisDeBloc, site: EnvoisDeBloc): EnvoisDeBloc {
  const vers = (waId: string): EnvoisDeBloc => (estAdresseDeVisiteur(waId) ? site : whatsapp);
  // `...reste`, jamais la liste des paramètres : une flèche qui en oublierait un compile et l'avale en silence.
  return {
    sendTemplate: (tenant, waId, ...reste) => vers(waId).sendTemplate(tenant, waId, ...reste),
    sendQuickMessage: (tenant, waId, ...reste) => vers(waId).sendQuickMessage(tenant, waId, ...reste),
    sendQuestion: (tenant, waId, ...reste) => vers(waId).sendQuestion(tenant, waId, ...reste),
    sendFlow: (tenant, waId, ...reste) => vers(waId).sendFlow(tenant, waId, ...reste),
    signalerSaisie: whatsapp.signalerSaisie,
  };
}
