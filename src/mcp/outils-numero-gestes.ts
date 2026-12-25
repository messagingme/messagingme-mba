import { ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import type { OutilMcp } from './outils';
import { RefusOutil, booleen, valeurOuRefus } from './saisie';
import { lecture, ecriture, personneRequise } from './outils-agent';
import type { BilanDeconnexion } from '../account/deconnexion-numero';
import { proposer } from '../mise-en-ligne/mise-en-ligne';
import { boutonDuOui } from './outils-mise-en-ligne';
import { LISTES } from './ecran';

/**
 * LES GESTES DU NUMÉRO DEPUIS CLAUDE (lot 1 du CSM virtuel, B10, livraison 6d) : délier, relier, déconnecter le numéro de
 * l'espace, par les MÊMES fonctions que l'Accueil (`delierLeNumero`, `relierLeNumero`, `deconnecterLeNumero`). 🔴 Chacun
 * se PRÉPARE au oui d'un administrateur : délier coupe les envois et n'enregistre plus les messages que les clients
 * écrivent, relier fait repartir des campagnes arrêtées par le déliement, déconnecter ne se rattrape pas ; une consigne
 * glissée dans un message lu par Claude couperait sinon le numéro d'un client. Ce que la déconnexion coupera se LIT,
 * comme la confirmation de l'Accueil le montre. Remplacer ou abandonner le numéro fourni se fait sur la page que le lien
 * de `start_whatsapp_connection` ouvre.
 */
export interface DepsGestesNumeroMcp {
  /** Le bilan que la confirmation de « Déconnecter le numéro » affiche, la MÊME fonction que l'Accueil. */
  bilanDeconnexion(tenantId: string): Promise<BilanDeconnexion | null>;
  /** Le numéro tel que la console le lit : son fournisseur (360dialog garde le numéro et sa clé). */
  numeroDeLEspace(tenantId: string): Promise<{ fournisseur?: string } | null>;
}

const QUE_PREPARE = 'Nothing changes before an administrator clicks the button of go_live in the console (the person clicks it, '
  + 'never you): show the summary, then give the link. Returns the summary and go_live.';

export const OUTILS_GESTES_NUMERO: OutilMcp[] = [
  {
    ...ficheOutilMcp('get_disconnection_impact'),
    fonction: null,
    description:
      'What disconnecting the WhatsApp number of the workspace would cut, as the confirmation of the console Home shows '
      + 'it: the number, the conversations erased for good (contact records stay), the WhatsApp campaigns stopped, '
      + 'whether Meta\'s agent is on, whether the WhatsApp account also serves another workspace (then nothing changes '
      + 'at Meta), whether Messaging Me can remove itself from the account at Meta (jeton: propre, global or invalide), '
      + 'whether the number was provided by Messaging Me (it is then lost), and chez_360dialog (the number and its key '
      + 'stay in the 360dialog account, whatever jeton says). disconnect_number prepares it.',
    annotations: lecture('Read what disconnecting the number would cut'),
    entree: { type: 'object', properties: {} },
    async executer(deps, tenantId, _args, personne) {
      personneRequise(personne);
      const b = await deps.compte.numero.bilanDeconnexion(tenantId);
      if (b === null) throw new RefusOutil('aucun numéro rattaché à cet espace', 'not_found');
      return {
        numero: b.affiche, conversations: b.conversations, campagnes_arretees: b.campagnesArretees, agent_de_meta_allume: b.mbaAllume,
        contacts_sur_la_liste_de_meta: b.contactsSurLaListe, compte_partage: b.partage, jeton: b.jeton,
        numero_fourni: b.numeroFourni !== null,
        chez_360dialog: (await deps.compte.numero.numeroDeLEspace(tenantId))?.fournisseur === '360dialog',
      };
    },
  },
  {
    ...ficheOutilMcp('set_number_link'),
    fonction: null,
    description:
      'Prepares unlinking the WhatsApp number of the workspace (linked: false), or linking it again (linked: true), as the '
      + 'switch of the console Home does. Unlinked, no WhatsApp message goes out, running or scheduled WhatsApp campaigns '
      + 'are paused, and the messages customers write are NOT recorded until it is linked again; nothing changes at Meta. '
      + 'Linking again resumes the campaigns paused by the unlinking. Both touch real customers. ' + QUE_PREPARE,
    annotations: ecriture('Prepare unlinking or linking the number', false, false),
    entree: {
      type: 'object',
      properties: { linked: { type: 'boolean', description: 'false unlinks the number, true links it again.' } },
      required: ['linked'],
    },
    ecran: () => LISTES.accueil,
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const relier = booleen(args, 'linked');
      if (relier === undefined) throw new RefusOutil('linked : true ou false', 'invalid_args');
      const oui = valeurOuRefus(await proposer(deps.misesEnLigne, tenantId, p, [{ type: relier ? 'relier_numero' : 'delier_numero' }]));
      return { recapitulatif: oui.recapitulatif, go_live: boutonDuOui(oui) };
    },
  },
  {
    ...ficheOutilMcp('disconnect_number'),
    fonction: null,
    description:
      'Prepares disconnecting the WhatsApp number of the workspace for good, as the console Home does: the number leaves '
      + 'the workspace (Messaging Me forgets it, its WhatsApp account and its authorization), every conversation is '
      + 'erased (contact records stay), WhatsApp campaigns stop, Meta\'s agent is turned off, and a number provided by '
      + 'Messaging Me is lost. It cannot be undone; get_disconnection_impact reads what it would cut. The workspace can '
      + 'then connect another number. ' + QUE_PREPARE,
    annotations: ecriture('Prepare disconnecting the number', false, false),
    entree: { type: 'object', properties: {} },
    ecran: () => LISTES.accueil,
    async executer(deps, tenantId, _args, personne) {
      const p = personneRequise(personne);
      const oui = valeurOuRefus(await proposer(deps.misesEnLigne, tenantId, p, [{ type: 'deconnexion_numero' }]));
      return { recapitulatif: oui.recapitulatif, go_live: boutonDuOui(oui) };
    },
  },
];
