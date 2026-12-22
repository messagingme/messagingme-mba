import { describe, it, expect } from 'vitest';
import {
  redigerObjectif, gabaritObjectif, sortieSchema, SCHEMA_ACTIVITE, ACTIVITE_MAX, TITRES_MAX,
  TITRE_MAX, OUTIL_ACTIVITE, SANS_DEVINER, type DepsRedactionObjectif, type EntreeObjectif,
} from '../src/agent/simple-objectif';
import type { ChatMessage, OutilExpose, ReponseChat } from '../src/agent/llm/chat-client';

/** L'objectif d'un agent créé en mode Simple (plan du 2026-12-21, tâche 4). */
const RECLAMATION = 'écrivez à sav@boutique.fr ou https://boutique.fr/retours';
const NON: EntreeObjectif = { espace: 'Boutique Lumière', titresFiches: ['Livraison'], donnees: false, transfert: 'non', reclamation: RECLAMATION };
const OUI: EntreeObjectif = { espace: 'Boutique Lumière', titresFiches: ['Livraison'], donnees: true, transfert: 'oui', reclamation: null };
const ACTIVITE = 'L’entreprise vend des luminaires et des ampoules.';

function reponse(args: unknown, cout = 0.001): ReponseChat {
  return {
    texte: null,
    appelsOutils: [{ id: 'a1', nom: OUTIL_ACTIVITE, argumentsJson: typeof args === 'string' ? args : JSON.stringify(args) }],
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
      return o.sortie ? o.sortie() : reponse({ activite: ACTIVITE });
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
      monter({ sortie: async () => reponse({ activite: `${ACTIVITE} Contactez sav@autre.fr.` }) }).deps,
      monter({ sortie: async () => { throw new Error('panne'); } }).deps,
      null,
    ];
    for (const deps of cas) {
      const objectif = await redigerObjectif(deps, 't1', NON);
      expect(objectif.startsWith('RÈGLE PRIORITAIRE')).toBe(true);
      expect(objectif).toContain(`« ${RECLAMATION} »`);
    }
  });

  it('ajoute l’activité du modèle à la présentation écrite par le code', async () => {
    const objectif = await redigerObjectif(monter().deps, 't1', OUI);
    expect(objectif).toContain(`Tu es l’assistant de Boutique Lumière sur WhatsApp. Tu réponds aux questions de ses clients, avec exactitude et sans rien inventer. ${ACTIVITE}`);
    expect(objectif).toContain('lis d’abord la fiche du contact');
    expect(objectif).toContain('passe-lui la main');
    expect(objectif).not.toContain('RÈGLE PRIORITAIRE');
  });

  it('🔴 le nom de l’espace ne part JAMAIS au modèle, et l’agent n’en déduit pas un métier (essai réel du 2026-12-22)', async () => {
    // D'un espace « Banc CSM » et d'une base sans contenu, le modèle avait déduit une banque, et l'agent proposait des virements.
    const m = monter({ sortie: async () => reponse({ activite: '' }) });
    const objectif = await redigerObjectif(m.deps, 't1', { ...OUI, espace: 'Banc CSM', titresFiches: ['Messaging Me Essai'] });
    expect(JSON.stringify(m.cap.appels)).not.toContain('Banc');
    expect(objectif).toContain('Tu es l’assistant de Banc CSM sur WhatsApp.');
    expect(objectif).toContain(SANS_DEVINER);
    expect(objectif).toBe(gabaritObjectif({ ...OUI, espace: 'Banc CSM' }));
    expect(await redigerObjectif(monter().deps, 't1', OUI)).toContain(SANS_DEVINER);
  });

  it('retombe sur le gabarit : plafond atteint, panne, sortie illisible, activité absente, vide, trop courte ou trop longue', async () => {
    const gabarit = gabaritObjectif(OUI);
    const refuse = monter({ budgetRefuse: true });
    expect(await redigerObjectif(refuse.deps, 't1', OUI)).toBe(gabarit);
    expect(refuse.cap.appels).toHaveLength(0);
    for (const sortie of [
      async () => { throw new Error('panne'); },
      async () => reponse('{pas du json'),
      async () => reponse({}),
      async () => reponse({ activite: '  ' }),
      async () => reponse({ activite: 'court' }),
      async () => reponse({ activite: 'x'.repeat(ACTIVITE_MAX + 1) }),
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
    expect(m.cap.appels[0]!.outils[0]!.parameters).toEqual(SCHEMA_ACTIVITE);
    expect(SCHEMA_ACTIVITE.properties.activite.maxLength).toBe(ACTIVITE_MAX);
    expect(sortieSchema.safeParse({ activite: 'p'.repeat(ACTIVITE_MAX) }).success).toBe(true);
    expect(sortieSchema.safeParse({ activite: 'p'.repeat(ACTIVITE_MAX + 1) }).success).toBe(false);
    // Vide est une réponse, pas une erreur : les titres ne disent pas toujours ce que fait l'entreprise.
    expect(sortieSchema.safeParse({ activite: '' }).success).toBe(true);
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
