import { describe, it, expect } from 'vitest';
import {
  apresMessageDuClient, apresRangement, attenteDeLaSelection, destinationsEnLot, estActionRangement, libelleRangement, pastillesStatut,
  type ActionRangement, type DossierLike,
} from '../web/lib/inbox-rangement';

/**
 * Helper PUR du menu « Ranger dans... » de l'Inbox (web/lib/inbox-rangement.ts), testé depuis la suite
 * racine par import RELATIF (aucune dépendance React/Next).
 *
 * 🔴 CE QUE CES TESTS TIENNENT, ET QU'AUCUN AUTRE NE PEUT VOIR. Le menu de la SÉLECTION propose des
 * destinations déduites du dossier ouvert. Un menu qui les proposerait TOUTES, en permanence, passerait tous
 * les tests de route et tous les tests d'intégration : les appels partiraient, le serveur répondrait 200, et
 * l'écran ne changerait pas. Le défaut n'existe qu'ICI, dans le choix des options.
 */
const t = (fr: string) => fr;

describe('Inbox, les destinations proposées à une sélection', () => {
  it('depuis un dossier ordinaire, les destinations demandées par Julien, « Traité » compris', () => {
    // « Traité » s'est ajouté le 2026-09-19 (migration 0160) entre « À traiter » et « Signalé ».
    expect(destinationsEnLot('toutes', false, false, true)).toEqual(['a-traiter', 'traiter', 'signaler', 'archiver']);
  });

  it('🔴 ne propose JAMAIS le dossier où l’on est déjà', () => {
    // La garde qui compte : sans elle, « À traiter » depuis « À traiter » et « Signalé » depuis « Signalé »
    // seraient des allers vers l'endroit où l'on se trouve. L'appel réussirait, rien ne bougerait.
    expect(destinationsEnLot('aTraiter', false, false, true)).not.toContain('a-traiter');
    expect(destinationsEnLot('signalees', true, false, true)).not.toContain('signaler');
    expect(destinationsEnLot('archivees', false, false, true)).not.toContain('archiver');
    expect(destinationsEnLot('traitees', false, true, true)).not.toContain('traiter');
  });

  it('🔴 depuis « Archivé », SEUL « Désarchiver » est proposé', () => {
    // Marquer « Signalé » ou « À traiter » une conversation ARCHIVÉE écrit bien en base, mais les deux
    // dossiers concernés excluent les archivées : elle ne réapparaîtrait nulle part. Proposer le geste
    // reviendrait à promettre un effet qui n'arrive pas.
    expect(destinationsEnLot('archivees', false, false, true)).toEqual(['desarchiver']);
    expect(destinationsEnLot('archivees', true, true, true)).toEqual(['desarchiver']);
  });

  it('🔴 « Ne plus signaler » n’apparaît que si la sélection porte un signalement HUMAIN', () => {
    // Une conversation signalée par le MODÈLE ne se désignale pas à la main : le constat de l'analyse est
    // recalculé, pas effaçable. Proposer le geste ferait cliquer deux fois avant de conclure à une panne.
    expect(destinationsEnLot('signalees', false, false, true)).not.toContain('ne-plus-signaler');
    expect(destinationsEnLot('signalees', true, false, true)).toContain('ne-plus-signaler');
  });

  it('depuis « À traiter », on peut marquer traité, signaler et archiver', () => {
    expect(destinationsEnLot('aTraiter', false, false, true)).toEqual(['traiter', 'signaler', 'archiver']);
  });

  it('🔴 depuis « Traité », ni « Traité » ni « À traiter », mais « Ne plus marquer traité »', () => {
    // « À traiter » y serait une PRISE DU FIL sans effet visible : le dossier « À traiter » exclut ce qui est
    // marqué traité, donc la ligne ne bougerait pas. C'est « Ne plus marquer traité » qui l'y rend.
    expect(destinationsEnLot('traitees', false, true, true)).toEqual(['ne-plus-traiter', 'signaler', 'archiver']);
    // Et le drapeau de sélection ne change rien ici : TOUTE ligne de ce dossier est traitée.
    expect(destinationsEnLot('traitees', false, false, true)).toEqual(['ne-plus-traiter', 'signaler', 'archiver']);
  });

  it('🔴 une sélection ENTIÈREMENT traitée ne se voit pas proposer « À traiter » : ce serait un geste inerte', () => {
    // « À traiter » ne s'applique qu'aux lignes non traitées. Sans aucune, le geste ne ferait rien, et la
    // doctrine de ce menu est de ne proposer que ce qui se voit.
    expect(destinationsEnLot('toutes', false, true, false)).not.toContain('a-traiter');
    expect(destinationsEnLot('toutes', false, true, true)).toContain('a-traiter');
    // Même règle pour « Traité » : sur des lignes déjà traitées, il ne ferait que réécrire l'horodatage.
    expect(destinationsEnLot('toutes', false, true, false)).toEqual(['ne-plus-traiter', 'signaler', 'archiver']);
  });

  it('🔴 hors de « Traité », « Ne plus marquer traité » n’apparaît que si la sélection en porte une', () => {
    // Même règle que « Ne plus signaler » : un geste qui réussirait sans rien changer à l'écran fait conclure
    // à une panne.
    expect(destinationsEnLot('toutes', false, false, true)).not.toContain('ne-plus-traiter');
    expect(destinationsEnLot('toutes', false, true, true)).toEqual(['a-traiter', 'traiter', 'ne-plus-traiter', 'signaler', 'archiver']);
  });

  it('un dossier de collaborateur se comporte comme un dossier ordinaire', () => {
    // L'affectation est ORTHOGONALE au rangement : être dans le dossier de Marie n'interdit aucun geste.
    expect(destinationsEnLot({ membre: 'u1' }, false, false, true)).toEqual(['a-traiter', 'traiter', 'signaler', 'archiver']);
    expect(destinationsEnLot('nonAffectees', false, false, true)).toEqual(['a-traiter', 'traiter', 'signaler', 'archiver']);
  });

  it('« Le client a répondu » se range comme « Tout », dont il n’est qu’un tri', () => {
    // Un filtre sur ce que le client a fait, pas un statut qu'on pose : chaque geste y a le même effet visible que dans
    // « Tout » (la pastille change, l'archivage fait sortir la ligne), donc les mêmes destinations, dans tous les cas.
    for (const manuel of [false, true]) {
      for (const traitee of [false, true]) {
        for (const nonTraitee of [false, true]) {
          expect(destinationsEnLot('repondues', manuel, traitee, nonTraitee)).toEqual(destinationsEnLot('toutes', manuel, traitee, nonTraitee));
        }
      }
    }
  });

  it('🔴 l’urgence (RC2) ne se propose JAMAIS en lot, et le dossier « Urgent » se range comme un dossier ordinaire', () => {
    // Un jugement sur UNE conversation, posé depuis celle qu'on lit. « Traité » et « Archivé » y lèvent l'urgence.
    expect(destinationsEnLot('urgentes', false, false, true)).toEqual(['a-traiter', 'traiter', 'signaler', 'archiver']);
    for (const d of ['toutes', 'repondues', 'aTraiter', 'urgentes', 'enAttente', 'traitees', 'signalees', 'archivees'] as const) {
      for (const drapeau of [false, true]) {
        const dest = destinationsEnLot(d, drapeau, drapeau, true);
        expect(dest, d).not.toContain('urgent');
        expect(dest, d).not.toContain('ne-plus-urgent');
      }
    }
  });

  it('aucune destination n’est proposée deux fois', () => {
    const dossiers: DossierLike[] = ['toutes', 'repondues', 'aTraiter', 'urgentes', 'enAttente', 'traitees', 'signalees', 'archivees', 'nonAffectees', { membre: 'u1' }];
    for (const d of dossiers) {
      for (const manuel of [false, true]) {
        for (const traitee of [false, true]) {
          for (const nonTraitee of [false, true]) {
            for (const attente of [undefined, { avec: true, sans: true, aPrendre: true }, { avec: true, sans: false, aPrendre: false }]) {
              const dest = destinationsEnLot(d, manuel, traitee, nonTraitee, attente);
              expect(new Set(dest).size).toBe(dest.length);
            }
          }
        }
      }
    }
  });
});

/**
 * « En attente » (0398, cadrage du 2026-12-31) : l'équipe a répondu et attend le client. Exclusif de « Traité », hors
 * d'« À traiter », et l'urgence reste.
 */
describe('Inbox, « En attente » sur une sélection', () => {
  /** Des lignes ordinaires : ni traitées, ni en attente. */
  const aucune = { avec: false, sans: true, aPrendre: true };
  const toutes = { avec: true, sans: false, aPrendre: false };

  it('se propose partout où « Traité » se propose, juste avant lui', () => {
    expect(destinationsEnLot('toutes', false, false, true, aucune)).toEqual(['a-traiter', 'attente', 'traiter', 'signaler', 'archiver']);
    expect(destinationsEnLot('aTraiter', false, false, true, aucune)).toEqual(['attente', 'traiter', 'signaler', 'archiver']);
    expect(destinationsEnLot('urgentes', false, false, true, aucune)).toEqual(['a-traiter', 'attente', 'traiter', 'signaler', 'archiver']);
    expect(destinationsEnLot({ membre: 'u1' }, false, false, true, aucune)).toEqual(['a-traiter', 'attente', 'traiter', 'signaler', 'archiver']);
    // Depuis « Traité » aussi : les deux statuts s'excluent, la ligne quitte ce dossier.
    expect(destinationsEnLot('traitees', false, true, false, { avec: false, sans: true, aPrendre: false }))
      .toEqual(['attente', 'ne-plus-traiter', 'signaler', 'archiver']);
  });

  it('🔴 depuis « En attente », son contraire, et ni « En attente » ni « À traiter »', () => {
    // « À traiter » y prendrait un fil que l'équipe tient déjà, dans un dossier que le statut exclut : rien ne bougerait.
    expect(destinationsEnLot('enAttente', false, false, true, toutes)).toEqual(['ne-plus-attendre', 'traiter', 'signaler', 'archiver']);
    // Le dossier suffit à le savoir, quoi que disent les lignes.
    expect(destinationsEnLot('enAttente', false, false, true, aucune)).toEqual(['ne-plus-attendre', 'traiter', 'signaler', 'archiver']);
  });

  it('🔴 une sélection ENTIÈREMENT en attente ne se voit proposer ni « En attente » ni « À traiter »', () => {
    expect(destinationsEnLot('toutes', false, false, true, toutes)).toEqual(['ne-plus-attendre', 'traiter', 'signaler', 'archiver']);
  });

  it('🔴 une traitée et une en attente : « À traiter » ne pourrait rien sur aucune des deux', () => {
    expect(destinationsEnLot('toutes', false, true, true, { avec: true, sans: true, aPrendre: false }))
      .toEqual(['attente', 'ne-plus-attendre', 'traiter', 'ne-plus-traiter', 'signaler', 'archiver']);
  });

  it('🔴 depuis « Archivé », SEUL « Désarchiver », même sur une ligne en attente', () => {
    expect(destinationsEnLot('archivees', false, false, true, { avec: true, sans: true, aPrendre: true })).toEqual(['desarchiver']);
  });

  it('ce qu’une sélection porte se lit sur ses lignes', () => {
    expect(attenteDeLaSelection([{ enAttente: true }, { enAttente: false }])).toEqual({ avec: true, sans: true, aPrendre: true });
    expect(attenteDeLaSelection([{ enAttente: true }, { enAttente: false, traitee: true }])).toEqual({ avec: true, sans: true, aPrendre: false });
    expect(attenteDeLaSelection([])).toEqual({ avec: false, sans: false, aPrendre: false });
  });

  it('🔴 une API d’avant ce statut (champ absent) : aucun des deux gestes, tout le reste comme avant', () => {
    // La route n'y existe pas : proposer le geste mènerait à un échec.
    const attente = attenteDeLaSelection([{ traitee: false }]);
    expect(attente).toEqual({ avec: false, sans: false, aPrendre: true });
    expect(destinationsEnLot('toutes', false, false, true, attente)).toEqual(['a-traiter', 'traiter', 'signaler', 'archiver']);
  });
});

describe('Inbox, le vocabulaire du rangement', () => {
  it('🔴 une valeur inconnue n’est PAS un geste', () => {
    // Le trou que ce garde ferme : le menu terminait par `archiver(action === 'archiver')`, donc TOUTE
    // valeur inattendue DÉSARCHIVAIT en silence. Le titre du menu (chaîne vide) doit aussi être refusé.
    expect(estActionRangement('')).toBe(false);
    expect(estActionRangement('supprimer')).toBe(false);
    expect(estActionRangement('Archiver')).toBe(false);
  });

  it('tous les gestes sont reconnus, et chacun a un libellé non vide', () => {
    const actions: ActionRangement[] = [
      'a-traiter', 'attente', 'ne-plus-attendre', 'traiter', 'ne-plus-traiter', 'urgent', 'ne-plus-urgent', 'signaler', 'ne-plus-signaler',
      'archiver', 'desarchiver',
    ];
    for (const a of actions) {
      expect(estActionRangement(a)).toBe(true);
      expect(libelleRangement(a, t)).not.toBe('');
    }
    // Deux gestes ne partagent jamais un libellé : « Signalé » et « Ne plus signaler » sont proposés au même
    // endroit, les confondre rendrait le menu illisible.
    expect(new Set(actions.map((a) => libelleRangement(a, t))).size).toBe(actions.length);
  });
});

/**
 * L'état de la conversation ouverte juste après un geste (Julien, 2026-11-10 : « quand on met Traité, il faut qu'on
 * voie un badge »). Depuis « À traiter », « Traité » fait quitter la liste : seul le geste peut poser la pastille.
 */
describe('apresRangement et les pastilles de l’en-tête', () => {
  const vierge = { traitee: false, urgente: false, signaleeMain: false };

  it('chaque geste pose son statut, et « Traité » comme « Archivé » lèvent l’urgence (comme le serveur)', () => {
    expect(apresRangement({ ...vierge, urgente: true }, 'traiter')).toEqual({ traitee: true, urgente: false, signaleeMain: false, aTraiter: false });
    expect(apresRangement({ ...vierge, traitee: true }, 'ne-plus-traiter').traitee).toBe(false);
    expect(apresRangement(vierge, 'urgent').urgente).toBe(true);
    expect(apresRangement({ ...vierge, urgente: true }, 'ne-plus-urgent').urgente).toBe(false);
    expect(apresRangement(vierge, 'signaler').signaleeMain).toBe(true);
    expect(apresRangement({ ...vierge, signaleeMain: true }, 'ne-plus-signaler').signaleeMain).toBe(false);
    expect(apresRangement({ ...vierge, urgente: true }, 'archiver')).toMatchObject({ archivee: true, urgente: false });
    expect(apresRangement({ ...vierge, archivee: true }, 'desarchiver').archivee).toBe(false);
    expect(apresRangement(vierge, 'a-traiter')).toEqual(vierge);
  });

  it('ne touche pas au reste de la conversation', () => {
    const c = { id: 'c1', profileName: 'Alice', ...vierge };
    expect(apresRangement(c, 'traiter')).toMatchObject({ id: 'c1', profileName: 'Alice' });
  });

  it('une pastille par statut posé, dans un ordre fixe', () => {
    expect(pastillesStatut(vierge, 'toutes')).toEqual([]);
    expect(pastillesStatut({ traitee: true, urgente: true, signaleeMain: true, archivee: true }, 'toutes'))
      .toEqual(['archivee', 'traitee', 'urgente', 'signalee']);
  });

  it('« Archivé » se lit sur le dossier tant que le geste ne l’a pas posé, et le geste prime', () => {
    expect(pastillesStatut(vierge, 'archivees')).toEqual(['archivee']);
    expect(pastillesStatut({ ...vierge, archivee: false }, 'archivees')).toEqual([]);
    expect(pastillesStatut({ ...vierge, archivee: true }, 'aTraiter')).toEqual(['archivee']);
  });

  it('« À traiter » et le signalement de l’analyse ont leur pastille, dans l’ordre fixe (2026-12-01)', () => {
    expect(pastillesStatut({ ...vierge, aTraiter: true, urgente: true, signalee: true }, 'toutes'))
      .toEqual(['aTraiter', 'urgente', 'signalee']);
    // Signalée par l'analyse seule : la pastille est là, même sans signalement manuel.
    expect(pastillesStatut({ ...vierge, signalee: true }, 'toutes')).toEqual(['signalee']);
    // Et dans son propre dossier aussi : la ligne dit toujours où elle est rangée.
    expect(pastillesStatut({ ...vierge, aTraiter: true }, 'aTraiter')).toEqual(['aTraiter']);
  });

  it('« Traité » et « Archivé » font quitter « À traiter » ; « Ne plus signaler » garde le constat de l’analyse', () => {
    expect(pastillesStatut(apresRangement({ ...vierge, aTraiter: true }, 'traiter'), 'aTraiter')).toEqual(['traitee']);
    expect(pastillesStatut(apresRangement({ ...vierge, aTraiter: true }, 'archiver'), 'aTraiter')).toEqual(['archivee']);
    expect(pastillesStatut(apresRangement({ ...vierge, signaleeMain: true, signalee: true }, 'ne-plus-signaler'), 'toutes')).toEqual([]);
    expect(pastillesStatut(apresRangement({ ...vierge, signalee: true }, 'ne-plus-signaler'), 'toutes')).toEqual(['signalee']);
  });

  it('chaque geste qui pose un statut le fait apparaître dans l’en-tête', () => {
    const attendu: Partial<Record<ActionRangement, string>> = {
      attente: 'enAttente', traiter: 'traitee', urgent: 'urgente', signaler: 'signalee', archiver: 'archivee',
    };
    for (const [geste, pastille] of Object.entries(attendu)) {
      expect(pastillesStatut(apresRangement(vierge, geste as ActionRangement), 'aTraiter')).toContain(pastille);
    }
  });

  it('🔴 « En attente » retire « Traité » et sort d’« À traiter » ; l’urgence RESTE (comme le serveur)', () => {
    const c = { ...vierge, enAttente: false, traitee: true, urgente: true, aTraiter: true };
    expect(apresRangement(c, 'attente')).toEqual({ traitee: false, urgente: true, signaleeMain: false, aTraiter: false, enAttente: true });
    expect(pastillesStatut(apresRangement(c, 'attente'), 'aTraiter')).toEqual(['enAttente', 'urgente']);
    expect(apresRangement({ ...vierge, enAttente: true }, 'ne-plus-attendre').enAttente).toBe(false);
  });

  it('🔴 « Traité » et « Archivé » lèvent « En attente » ; aucun autre geste ne le touche', () => {
    const c = { ...vierge, enAttente: true };
    expect(pastillesStatut(apresRangement(c, 'traiter'), 'enAttente')).toEqual(['traitee']);
    expect(pastillesStatut(apresRangement(c, 'archiver'), 'enAttente')).toEqual(['archivee']);
    for (const geste of ['a-traiter', 'ne-plus-traiter', 'urgent', 'ne-plus-urgent', 'signaler', 'ne-plus-signaler', 'desarchiver'] as const) {
      expect(apresRangement(c, geste).enAttente, geste).toBe(true);
    }
  });

  it('🔴 le client écrit : « En attente » et « Traité » tombent, comme dans l’écriture du serveur', () => {
    const message = [{ direction: 'in', type: 'text' }];
    // En attente, le fil est à l'équipe : la conversation revient dans « À traiter », urgence gardée.
    const c = { ...vierge, enAttente: true, urgente: true, aTraiter: false };
    expect(pastillesStatut(apresMessageDuClient(c, message), 'enAttente')).toEqual(['aTraiter', 'urgente']);
    // Traitée, un robot peut tenir le fil : « À traiter » ne se devine pas.
    expect(apresMessageDuClient({ ...vierge, traitee: true }, message)).toEqual(vierge);
    for (const type of ['image', 'email', null]) expect(apresMessageDuClient(c, [{ direction: 'in', type }]).enAttente, String(type)).toBe(false);
  });

  it('🔴 une réaction, un message supprimé ou notre propre envoi ne lèvent rien, et rien ne change de référence', () => {
    const c = { ...vierge, enAttente: true };
    for (const m of [{ direction: 'in', type: 'reaction' }, { direction: 'in', type: 'revoke' }, { direction: 'out', type: 'text' }]) {
      expect(apresMessageDuClient(c, [m]), m.type).toBe(c);
    }
    expect(apresMessageDuClient(c, [])).toBe(c);
    expect(apresMessageDuClient(vierge, [{ direction: 'in', type: 'text' }])).toBe(vierge);
    // Une réaction suivie d'un vrai message : le message compte.
    expect(apresMessageDuClient(c, [{ direction: 'in', type: 'reaction' }, { direction: 'in', type: 'text' }]).enAttente).toBe(false);
  });

  it('🔴 une conversation d’une API d’avant ce statut : pas de pastille, et aucun geste ne lui invente le champ', () => {
    expect(pastillesStatut(vierge, 'toutes')).toEqual([]);
    // « Absent » cache le geste : le faire passer à faux ici le proposerait, vers une route qui n'existe pas.
    expect('enAttente' in apresRangement(vierge, 'traiter')).toBe(false);
    expect('enAttente' in apresRangement(vierge, 'archiver')).toBe(false);
  });
});
