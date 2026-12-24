import { describe, it, expect, vi } from 'vitest';

// Le socle HTTP est remplacé : ce module n'en a besoin que pour ses appels, que ces tests n'exercent pas.
vi.mock('./http', () => ({ request: () => Promise.resolve({}) }));

import { CLES_DE_SAISIE, ecartsDeSaisie, reglageSaisi, saisieDuWidget, sansApparence, type Widget } from './widgets';

/**
 * Ce que le formulaire envoie à la modification : l'ÉCART, et rien d'autre. C'est ce qui laisse modifier la couleur
 * d'un widget dont le scénario a été supprimé : renvoyer le devenir « scénario » sans scénario serait le CHOISIR, et
 * le serveur le refuse.
 */
const WIDGET: Widget = {
  id: 'w1', code: 'k7m2p3q4r5s6', nom: 'Blog', phrase: 'Je viens du blog', devenir: 'scenario', workflowId: null,
  couleur: '#25d366', position: 'bas_droite', libelle: null, avatarUrl: null, badge: true, actif: true, maxParHeure: null,
  createdAt: '2026-10-02T10:00:00.000Z', updatedAt: '2026-10-02T10:00:00.000Z',
  adresseScript: 'https://api.exemple.test/widget/k7m2p3q4r5s6.js',
  balise: '<script src="https://api.exemple.test/widget/k7m2p3q4r5s6.js" async></script>',
  waMeUrl: null, scenarioSupprime: true,
};

const CHAT: NonNullable<Widget['chat']> = {
  ouvre: 'site', essai: 'https://api.exemple.test/chat/k7m2p3q4r5s6/essai',
  reglage: { nom: 'Boutique', accueil: null, phrases: ['Un devis'], whatsapp: true, confidentialite: null },
};

describe('ecartsDeSaisie', () => {
  it('rien de changé : rien à envoyer', () => {
    expect(ecartsDeSaisie(saisieDuWidget(WIDGET), saisieDuWidget(WIDGET))).toEqual({});
  });

  it('🔴 seule la couleur change : seule la couleur part, pas le devenir d’un widget inerte', () => {
    const avant = saisieDuWidget(WIDGET);
    expect(ecartsDeSaisie(avant, { ...avant, couleur: '#000000' })).toEqual({ couleur: '#000000' });
  });

  it('un champ facultatif vidé part en null, pour être effacé', () => {
    const avant = { ...saisieDuWidget(WIDGET), libelle: 'Une question ?' };
    expect(ecartsDeSaisie(avant, { ...avant, libelle: null })).toEqual({ libelle: null });
  });

  it('le chat sur le site : rien de changé ne part pas, un champ retouché renvoie tout le réglage, et la bulle seule part seule', () => {
    const avant = saisieDuWidget({ ...WIDGET, chat: CHAT });
    expect(ecartsDeSaisie(avant, saisieDuWidget({ ...WIDGET, chat: { ...CHAT, reglage: { ...CHAT.reglage, phrases: ['Un devis'] } } }))).toEqual({});
    expect(ecartsDeSaisie(avant, { ...avant, chat: { ...CHAT.reglage, phrases: ['Un devis', 'Ma commande'] } }))
      .toEqual({ chat: { ...CHAT.reglage, phrases: ['Un devis', 'Ma commande'] } });
    expect(ecartsDeSaisie(avant, { ...avant, ouvre: 'whatsapp' })).toEqual({ ouvre: 'whatsapp' });
  });

  it('la liste des clés couvre toute la saisie : une clé oubliée ne partirait jamais', () => {
    expect([...CLES_DE_SAISIE].sort()).toEqual(Object.keys(saisieDuWidget(WIDGET)).sort());
  });
});

describe('reglageSaisi : le réglage du chat tel qu’il part', () => {
  it('un champ vidé vaut « rien », et une phrase laissée vide n’existe pas', () => {
    expect(reglageSaisi({ nom: '  ', accueil: ' Bonjour ', phrases: ['', ' Un devis ', ''], whatsapp: false, confidentialite: '' }))
      .toEqual({ nom: null, accueil: 'Bonjour', phrases: ['Un devis'], whatsapp: false, confidentialite: null });
  });

  it('🔴 une adresse qui ne se lit pas part quand même : le serveur la refuse et le dit, le formulaire ne la perd pas en silence', () => {
    const avant = saisieDuWidget({ ...WIDGET, chat: CHAT });
    expect(ecartsDeSaisie(avant, { ...avant, chat: { ...CHAT.reglage, confidentialite: 'boutique.fr/confidentialite' } }))
      .toEqual({ chat: { ...CHAT.reglage, confidentialite: 'boutique.fr/confidentialite' } });
  });
});

describe('saisieDuWidget', () => {
  /** Une API d'avant le chat, ou un espace où il est fermé, refuse ces deux champs par leur nom : ils ne partent que s'il les a rendus. */
  it('🔴 le chat sur le site n’entre dans la saisie que si le serveur l’a rendu', () => {
    expect(saisieDuWidget(WIDGET)).not.toHaveProperty('ouvre');
    expect(saisieDuWidget(WIDGET)).not.toHaveProperty('chat');
    expect(saisieDuWidget({ ...WIDGET, chat: CHAT })).toMatchObject({ ouvre: 'site', chat: CHAT.reglage });
  });

  it('le devenir « agent » (refusé par le serveur, absent de l’écran) ne se saisit pas : le formulaire part du réglage de l’espace', () => {
    expect(saisieDuWidget({ ...WIDGET, devenir: 'agent' }).devenir).toBeNull();
  });
});

/** Relecture de B, rouge 1 : hors offre, l’apparence ne part jamais, pour qu’aucune API ne puisse l’écrire à la place du client. */
describe('sansApparence', () => {
  it('🔴 hors offre : ni couleur, ni position, ni libellé, ni avatar dans ce qui part ; le reste part tel quel', () => {
    const saisie = { ...saisieDuWidget(WIDGET), nom: 'Nouveau', couleur: '#25d366' };
    const envoye = sansApparence(saisie, false);
    for (const cle of ['couleur', 'position', 'libelle', 'avatarUrl']) expect(envoye, cle).not.toHaveProperty(cle);
    expect(envoye).toMatchObject({ nom: 'Nouveau', phrase: 'Je viens du blog', actif: true });
  });

  it('dans l’offre : tout part', () => {
    const saisie = saisieDuWidget(WIDGET);
    expect(sansApparence(saisie, true)).toEqual(saisie);
  });
});
