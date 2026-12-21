import { describe, it, expect } from 'vitest';
import {
  redigerObjectif, gabaritObjectif, sortieSchema, SCHEMA_PRESENTATION, PRESENTATION_MAX, PRESENTATION_MIN, TITRES_MAX,
  TITRE_MAX, OUTIL_PRESENTATION, type DepsRedactionObjectif, type EntreeObjectif,
} from '../src/agent/simple-objectif';
import type { ChatMessage, OutilExpose, ReponseChat } from '../src/agent/llm/chat-client';

/** L'objectif d'un agent créé en mode Simple (plan du 2026-12-21, tâche 4). */
const RECLAMATION = 'écrivez à sav@boutique.fr ou https://boutique.fr/retours';
const NON: EntreeObjectif = { espace: 'Boutique Lumière', titresFiches: ['Livraison'], donnees: false, transfert: 'non', reclamation: RECLAMATION };
const OUI: EntreeObjectif = { espace: 'Boutique Lumière', titresFiches: ['Livraison'], donnees: true, transfert: 'oui', reclamation: null };
const PRESENTATION = 'Tu es l’assistant de Boutique Lumière, qui vend des luminaires. Tu aides ses clients avec leurs commandes.';

function reponse(args: unknown, cout = 0.001): ReponseChat {
  return {
    texte: null,
    appelsOutils: [{ id: 'a1', nom: OUTIL_PRESENTATION, argumentsJson: typeof args === 'string' ? args : JSON.stringify(args) }],
    finish: 'tool_calls',
    usage: { tokensIn: 10, tokensOut: 10, tokensCaches: 0, coutDollars: cout },
    generationId: null,
  };
}

function monter(o: { sortie?: () => Promise<ReponseChat>; budgetRefuse?: boolean } = {}) {
  const cap = { appels: [] as Array<{ messages: ChatMessage[]; outils: OutilExpose[] }>, reservations: 0, soldes: [] as number[] };
  const deps: DepsRedactionObjectif = {
    completer: async (i) => {
      cap.appels.push({ messages: i.messages, outils: i.outils });
      return o.sortie ? o.sortie() : reponse({ presentation: PRESENTATION });
    },
    modele: 'zai/glm-4.7',
    budget: {
      depenses: {
        lire: async () => 0,
        ajouter: async (_t, _m, micro) => { cap.soldes.push(micro); },
        reserver: async () => { cap.reservations++; return !o.budgetRefuse; },
      },
      plafondEuros: 2,
      tauxEurParDollar: 0.9,
    },
  };
  return { deps, cap };
}

describe('objectif du mode Simple', () => {
  it('recopie la réclamation au caractère près, en tête, que le modèle réponde, réécrive ou tombe', async () => {
    const cas: Array<DepsRedactionObjectif | null> = [
      monter().deps,
      monter({ sortie: async () => reponse({ presentation: `${PRESENTATION} Contactez sav@autre.fr.` }) }).deps,
      monter({ sortie: async () => { throw new Error('panne'); } }).deps,
      null,
    ];
    for (const deps of cas) {
      const objectif = await redigerObjectif(deps, 't1', NON);
      expect(objectif.startsWith('RÈGLE PRIORITAIRE')).toBe(true);
      expect(objectif).toContain(`« ${RECLAMATION} »`);
    }
  });

  it('prend la présentation du modèle quand elle est valide', async () => {
    const objectif = await redigerObjectif(monter().deps, 't1', OUI);
    expect(objectif).toContain(PRESENTATION);
    expect(objectif).toContain('lis d’abord la fiche du contact');
    expect(objectif).toContain('passe-lui la main');
    expect(objectif).not.toContain('RÈGLE PRIORITAIRE');
  });

  it('retombe sur le gabarit : plafond atteint, panne, sortie illisible, trop courte ou trop longue', async () => {
    const gabarit = gabaritObjectif(OUI);
    const refuse = monter({ budgetRefuse: true });
    expect(await redigerObjectif(refuse.deps, 't1', OUI)).toBe(gabarit);
    expect(refuse.cap.appels).toHaveLength(0);
    for (const sortie of [
      async () => { throw new Error('panne'); },
      async () => reponse('{pas du json'),
      async () => reponse({ presentation: 'court' }),
      async () => reponse({ presentation: 'x'.repeat(PRESENTATION_MAX + 1) }),
      async (): Promise<ReponseChat> => ({ ...reponse({}), appelsOutils: [] }),
    ]) {
      expect(await redigerObjectif(monter({ sortie }).deps, 't1', OUI)).toBe(gabarit);
    }
  });

  it('n’envoie au modèle que des titres, bornés, dans un bloc délimité', async () => {
    const m = monter();
    const titres = Array.from({ length: TITRES_MAX + 10 }, (_, i) => `Fiche ${i} ${'y'.repeat(TITRE_MAX)}`);
    await redigerObjectif(m.deps, 't1', { ...OUI, titresFiches: titres });
    const user = m.cap.appels[0]!.messages[1]!.content as string;
    expect(user.startsWith('<<<DONNEES>>>')).toBe(true);
    expect(user.trim().endsWith('<<<FIN DONNEES>>>')).toBe(true);
    const json = JSON.parse(user.replace('<<<DONNEES>>>', '').replace('<<<FIN DONNEES>>>', '')) as { titres: string[] };
    expect(json.titres).toHaveLength(TITRES_MAX);
    expect(Math.max(...json.titres.map((t) => t.length))).toBeLessThanOrEqual(TITRE_MAX);
    // La consigne système ne contient aucune donnée du client.
    expect(m.cap.appels[0]!.messages[0]!.content).not.toContain('Boutique Lumière');
  });

  it('annonce dans le schéma envoyé les bornes qu’il applique', async () => {
    const m = monter();
    await redigerObjectif(m.deps, 't1', OUI);
    expect(m.cap.appels[0]!.outils[0]!.parameters).toEqual(SCHEMA_PRESENTATION);
    expect(SCHEMA_PRESENTATION.properties.presentation.minLength).toBe(PRESENTATION_MIN);
    expect(SCHEMA_PRESENTATION.properties.presentation.maxLength).toBe(PRESENTATION_MAX);
    expect(sortieSchema.safeParse({ presentation: 'p'.repeat(PRESENTATION_MAX) }).success).toBe(true);
    expect(sortieSchema.safeParse({ presentation: 'p'.repeat(PRESENTATION_MAX + 1) }).success).toBe(false);
    expect(sortieSchema.safeParse({ presentation: 'p'.repeat(PRESENTATION_MIN - 1) }).success).toBe(false);
  });

  it('solde la réservation sur chaque sortie où elle a été prise', async () => {
    const ok = monter();
    await redigerObjectif(ok.deps, 't1', OUI);
    const panne = monter({ sortie: async () => { throw new Error('panne'); } });
    await redigerObjectif(panne.deps, 't1', OUI);
    const illisible = monter({ sortie: async () => reponse('{') });
    await redigerObjectif(illisible.deps, 't1', OUI);
    for (const m of [ok, panne, illisible]) {
      expect(m.cap.reservations).toBe(1);
      expect(m.cap.soldes).toHaveLength(1);
    }
    // Une panne n'a rien coûté : la réservation entière est rendue.
    expect(panne.cap.soldes[0]).toBeLessThan(0);
  });
});
