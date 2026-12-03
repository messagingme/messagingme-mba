import { describe, it, expect } from 'vitest';
import { ALPHABET_CODE, DUREE_CODE_MS, empreinteCode, empreinteEtat, nouveauCode, type EtatConfirme } from '../src/campaign/confirmation';

/**
 * LA CONFIRMATION D'UNE CAMPAGNE PRÉPARÉE PAR L'ASSISTANT (plan « Campagnes depuis Claude », tâche 7), sa partie pure.
 * Le code lie le lancement à ce que la personne a VU : toute différence de l'état (modèle, catégorie, date, variables,
 * nombre de destinataires, statut, depuis la livraison 8d de B10 le débit et le réessai des échecs, et depuis la 9b les
 * heures ouvrées, le rattrapage, le devenir d'une réponse, sa répartition et le répondeur) change l'empreinte, donc le
 * code ne lance plus rien.
 */
const ETAT: EtatConfirme = {
  templateName: 'retard_livraison', templateLanguage: 'fr', category: 'utility', prevueLe: '2027-10-30T08:00:00.000Z',
  paramMapping: [{ position: 1, source: { type: 'attribute', key: 'name' } }], recipientCount: 38, status: 'draft',
  ratePerMinute: 60, reessayer: true,
  heuresOuvrees: true, rattrapageHorsHoraires: false, devenir: 'inbox', assignation: 'personne',
  assignationUserId: '99999999-9999-4999-8999-999999999999', assignationEmail: 'julien@exemple.test', assignationNom: 'Julien',
  repondeur: null, repondeurAgentId: null, repondeurAgentNom: null, workflowId: null, scenario: null,
  // Une campagne de modèle : aucune ouverture figée (B10, livraison 9d).
  ouverture: null, scenarioSupprime: false,
};

/** Le scénario d'une campagne de scénario (B10, livraison 9c), tel que la base le relit. */
const SCENARIO = '77777777-0000-4000-8000-000000000001';
const DE_SCENARIO: NonNullable<EtatConfirme['scenario']> = {
  nom: 'Relance', version: 3, publieeLe: '2026-12-01T09:00:00.000Z',
  graphe: { nodes: [{ id: 't1', type: 'template', position: { x: 0, y: 0 }, data: { templateName: 'relance', language: 'fr' } }], edges: [] },
};

describe('empreinteEtat', () => {
  it('la même pour le même état, quel que soit l’ordre des clés', () => {
    const inverse = Object.fromEntries(Object.entries(ETAT).reverse()) as unknown as EtatConfirme;
    expect(empreinteEtat(inverse)).toBe(empreinteEtat(ETAT));
  });

  it('🔴 change dès qu’un seul champ change', () => {
    const variantes: Array<Partial<EtatConfirme>> = [
      { templateName: 'autre' }, { templateLanguage: 'en' }, { category: 'marketing' }, { prevueLe: null },
      { prevueLe: '2027-10-30T09:00:00.000Z' }, { paramMapping: [] }, { recipientCount: 39 }, { status: 'scheduled' },
      { ratePerMinute: 30 }, { ratePerMinute: null }, { reessayer: false },
      // B10, livraison 9b : chacun des réglages que la page du oui dit.
      { heuresOuvrees: false }, { rattrapageHorsHoraires: true }, { devenir: 'mba' }, { devenir: null },
      { assignation: 'tour_de_role' }, { assignation: null }, { assignationUserId: '88888888-8888-4888-8888-888888888888' },
      { assignationUserId: null }, { assignationNom: 'Julie' }, { assignationNom: null }, { repondeur: 'mba' },
      { repondeurAgentId: '77777777-7777-4777-8777-777777777777' },
      // La relecture de la 9b : l'adresse de la personne, et le nom de l'agent IA désigné tant qu'il est actif.
      { assignationEmail: 'julien.m@exemple.test' }, { assignationEmail: null }, { repondeurAgentNom: 'Léa' },
      // B10, livraison 9c : une campagne de scénario, son scénario.
      { workflowId: SCENARIO }, { scenario: DE_SCENARIO },
      // B10, livraison 9d : l'ouverture sur laquelle elle est figée, et son scénario supprimé.
      { ouverture: { ouverture: 'whatsapp_template', modele: 'relance', langue: 'fr' } }, { scenarioSupprime: true },
    ];
    for (const v of variantes) expect(empreinteEtat({ ...ETAT, ...v }), JSON.stringify(v)).not.toBe(empreinteEtat(ETAT));
  });

  it('🔴 le scénario d’une campagne de scénario : sa version, son nom, sa date et son graphe changent l’empreinte (B10, livraison 9c)', () => {
    const base: EtatConfirme = { ...ETAT, templateName: '', templateLanguage: '', workflowId: SCENARIO, scenario: DE_SCENARIO };
    const variantes: Array<Partial<NonNullable<EtatConfirme['scenario']>>> = [
      { version: 4 }, { version: null }, { nom: 'Relance 2' }, { publieeLe: '2026-12-02T09:00:00.000Z' },
      { graphe: { nodes: [...DE_SCENARIO.graphe.nodes, { id: 'm1', type: 'quick_message', position: { x: 0, y: 0 }, data: { body: 'Merci' } }], edges: [] } },
    ];
    for (const v of variantes) expect(empreinteEtat({ ...base, scenario: { ...DE_SCENARIO, ...v } }), JSON.stringify(v)).not.toBe(empreinteEtat(base));
    expect(empreinteEtat({ ...base, workflowId: null, scenario: null })).not.toBe(empreinteEtat(base));
  });
});

describe('le code', () => {
  it('six caractères d’un alphabet sans 0, O, 1 ni I', () => {
    expect(ALPHABET_CODE).not.toMatch(/[0O1I]/);
    for (let i = 0; i < 200; i += 1) expect(nouveauCode()).toMatch(new RegExp(`^[${ALPHABET_CODE}]{6}$`));
  });

  it('jamais deux fois le même sur un petit tirage', () => {
    expect(new Set(Array.from({ length: 200 }, nouveauCode)).size).toBe(200);
  });

  it('son empreinte ne dépend pas de la casse ni des espaces qu’un assistant ajoute en recopiant', () => {
    expect(empreinteCode(' k7m2qp ')).toBe(empreinteCode('K7M2QP'));
    expect(empreinteCode('K7M2QP')).not.toBe(empreinteCode('K7M2QR'));
    expect(empreinteCode('K7M2QP')).not.toContain('K7M2QP');
  });

  it('valable 30 minutes', () => {
    expect(DUREE_CODE_MS).toBe(30 * 60 * 1000);
  });
});
