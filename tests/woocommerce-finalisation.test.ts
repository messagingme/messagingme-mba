import { describe, it, expect } from 'vitest';
import { LANGUES } from '../web/lib/partage/langues';
import { finaliserBranchement, messageAvisWoo, PanneBoutiqueWoo, type DepsFinalisationWoo } from '../src/woocommerce/finalisation';
import type { RefusWoo, WebhookWoo } from '../src/woocommerce/api';
import type { AutorisationRecue, IssueConnexionWoo, VueBoutiqueWoo } from '../src/woocommerce/store.pg';

/**
 * La finalisation d'un branchement WooCommerce (plan 2026-12-05, lot 1, tâche 4 ; cas 3 de « À surveiller ») : les clés
 * éprouvées contre l'adresse du jeton, la boutique branchée, nos webhooks, l'e-mail de sécurité, la demande close.
 */
const T = '11111111-1111-4111-8111-111111111111';
const E = 'e'.repeat(64);
const ADRESSE = 'https://boutique.exemple.fr';
const RECEPTION = 'b'.repeat(32);
const URL_NOTRE = `https://api.messagingme.app/woocommerce/webhooks/${RECEPTION}`;
const VUE: VueBoutiqueWoo = {
  adresse: ADRESSE, nom: 'Boutique', devise: 'EUR', email: 'contact@boutique.exemple.fr', etat: 'connectee', motifCoupure: null, coupeeLe: null,
  brancheeLe: '2026-12-05T10:00:00.000Z', origine: 'claude_code', webhooks: [], avisEnvoyeLe: null, commandesDepuis: '2026-12-05T10:00:00.000Z',
};

function monter(o: {
  autorisation?: AutorisationRecue | null; reglages?: { ok: true; devise: string | null; email: string | null } | RefusWoo;
  connexion?: IssueConnexionWoo; presents?: WebhookWoo[]; creation?: (topic: string) => { ok: true; id: number } | RefusWoo;
  email?: 'sans_resend' | 'leve'; avisDejaPris?: boolean; vue?: VueBoutiqueWoo; duJour?: number; finirLeve?: boolean;
  sonde?: string; reactivation?: { ok: true } | RefusWoo; baseApi?: string; produit?: string;
} = {}) {
  const journal = {
    finies: [] as (string | null)[], connexions: [] as unknown[], crees: [] as { nom: string; topic: string; url: string; secret: string }[],
    notes: [] as number[][], emails: [] as { to: string; subject: string; text: string }[], reglages: [] as unknown[], reactives: [] as number[],
  };
  let finirLeve = o.finirLeve ?? false;
  let avisPris = o.avisDejaPris ?? false;
  const deps: DepsFinalisationWoo = {
    store: {
      autorisationRecue: async () => (o.autorisation === undefined
        ? { adresse: ADRESSE, origine: 'claude_code', par: 'u1', cles: { cle: 'ck', secret: 'cs' }, finie: false }
        : o.autorisation),
      finirAutorisation: async (_t, _e, echec) => {
        if (finirLeve) { finirLeve = false; throw new Error('base en panne'); }
        journal.finies.push(echec);
      },
      connecter: async (_t, b) => { journal.connexions.push(b); return o.connexion ?? 'connectee'; },
      acces: async () => ({ adresse: ADRESSE, cles: { cle: 'ck', secret: 'cs' }, secretWebhooks: 'secret-w', reception: RECEPTION, webhooks: [], etat: 'connectee' }),
      noterWebhooks: async (_t, ids) => { journal.notes.push([...ids]); },
      reserverAvis: async () => { if (avisPris) return false; avisPris = true; return true; },
      lire: async () => o.vue ?? VUE,
      nomEspace: async () => 'Démo',
      langueDe: async () => 'fr',
      branchementsDuJour: async () => o.duJour ?? 0,
    },
    sonder: async (adresse) => ({ ok: true, adresse: o.sonde ?? adresse, nom: 'Boutique' }),
    lireReglages: async (adresse, cles) => { journal.reglages.push({ adresse, cles }); return o.reglages ?? { ok: true, devise: 'EUR', email: 'contact@boutique.exemple.fr' }; },
    listerNosWebhooks: async () => ({ ok: true, webhooks: o.presents ?? [] }),
    creerWebhook: async (_a, _c, w) => { journal.crees.push(w); return o.creation ? o.creation(w.topic) : { ok: true, id: 100 + journal.crees.length }; },
    reactiverWebhook: async (_a, _c, id) => { journal.reactives.push(id); return o.reactivation ?? { ok: true }; },
    envoyerEmail: o.email === 'sans_resend' ? null : async (_t, m) => {
      if (o.email === 'leve') throw new Error('Resend en panne');
      journal.emails.push({ to: m.to, subject: m.subject, text: m.text });
      return { id: 'r1' };
    },
    baseApi: async () => o.baseApi ?? 'https://api.messagingme.app',
    nomDuProduit: async () => o.produit ?? 'Messaging Me',
  };
  return { deps, journal };
}

describe('finaliserBranchement', () => {
  it('🔴 branche la boutique, crée nos deux webhooks avec notre secret, envoie l’e-mail une fois, clôt la demande', async () => {
    const { deps, journal } = monter();
    expect(await finaliserBranchement(deps, { tenantId: T, empreinte: E })).toBe('branchee');
    expect(journal.reglages).toEqual([{ adresse: ADRESSE, cles: { cle: 'ck', secret: 'cs' } }]);
    expect(journal.connexions).toEqual([{
      adresse: ADRESSE, cles: { cle: 'ck', secret: 'cs' }, nom: 'Boutique', devise: 'EUR', email: 'contact@boutique.exemple.fr', origine: 'claude_code', par: 'u1',
    }]);
    expect(journal.crees).toEqual([
      { nom: 'Messaging Me (order.created)', topic: 'order.created', url: URL_NOTRE, secret: 'secret-w' },
      { nom: 'Messaging Me (order.updated)', topic: 'order.updated', url: URL_NOTRE, secret: 'secret-w' },
    ]);
    expect(journal.notes).toEqual([[101, 102]]);
    expect(journal.emails).toHaveLength(1);
    expect(journal.emails[0]!.to).toBe('contact@boutique.exemple.fr');
    expect(journal.finies).toEqual([null]);
  });

  it('🔴 des clés qui n’ouvrent pas l’adresse du jeton : rien n’est branché, la demande close sur la raison', async () => {
    const { deps, journal } = monter({ reglages: { ok: false, cause: 'cles', message: 'WooCommerce refuse la clé' } });
    expect(await finaliserBranchement(deps, { tenantId: T, empreinte: E })).toBe('cles_refusees');
    expect(journal.connexions).toEqual([]);
    expect(journal.crees).toEqual([]);
    expect(journal.emails).toEqual([]);
    expect(journal.finies).toEqual(['WooCommerce refuse la clé']);
  });

  it('une panne de la boutique lève pour que pg-boss rejoue, sans rien clore', async () => {
    const { deps, journal } = monter({ reglages: { ok: false, cause: 'panne', message: 'délai' } });
    await expect(finaliserBranchement(deps, { tenantId: T, empreinte: E })).rejects.toBeInstanceOf(PanneBoutiqueWoo);
    expect(journal.finies).toEqual([]);
  });

  it('🔴 un rejeu après la fin, ou une demande introuvable, ne touche à rien', async () => {
    const finie = monter({ autorisation: { adresse: ADRESSE, origine: 'console', par: null, cles: null, finie: true } });
    expect(await finaliserBranchement(finie.deps, { tenantId: T, empreinte: E })).toBe('deja_finie');
    expect(finie.journal.reglages).toEqual([]);
    const absente = monter({ autorisation: null });
    expect(await finaliserBranchement(absente.deps, { tenantId: T, empreinte: E })).toBe('introuvable');
    expect(absente.journal.connexions).toEqual([]);
  });

  it('🔴 un webhook qui livre déjà à notre adresse n’est pas recréé : un rejeu ne double rien', async () => {
    const { deps, journal } = monter({ presents: [{ id: 7, topic: 'order.created', status: 'active' }] });
    await finaliserBranchement(deps, { tenantId: T, empreinte: E });
    expect(journal.crees.map((w) => w.topic)).toEqual(['order.updated']);
    expect(journal.notes).toEqual([[7, 101]]);
  });

  it('une plateforme par espace, une boutique ailleurs : la demande close sur la phrase, aucun webhook', async () => {
    for (const connexion of ['autre_plateforme', 'boutique_ailleurs'] as const) {
      const { deps, journal } = monter({ connexion });
      expect(await finaliserBranchement(deps, { tenantId: T, empreinte: E })).toBe(connexion);
      expect(journal.crees).toEqual([]);
      expect(journal.finies[0]).toContain(connexion === 'autre_plateforme' ? 'Shopify' : 'autre espace');
    }
  });

  it('🔴 un des nôtres que WooCommerce a désactivé est réactivé, pas doublé ; si la réactivation échoue, un autre est créé', async () => {
    const a = monter({ presents: [{ id: 7, topic: 'order.created', status: 'disabled' }, { id: 8, topic: 'order.updated', status: 'active' }] });
    await finaliserBranchement(a.deps, { tenantId: T, empreinte: E });
    expect(a.journal.reactives).toEqual([7]);
    expect(a.journal.crees).toEqual([]);
    expect(a.journal.notes).toEqual([[7, 8]]);
    const b = monter({ presents: [{ id: 7, topic: 'order.created', status: 'disabled' }], reactivation: { ok: false, cause: 'panne', message: 'x' } });
    await finaliserBranchement(b.deps, { tenantId: T, empreinte: E });
    expect(b.journal.crees.map((w) => w.topic)).toEqual(['order.created', 'order.updated']);
  });

  it('🔴 la boutique gardée est celle DU JETON, même quand la sonde aboutit ailleurs (cas 3)', async () => {
    const { deps, journal } = monter({ sonde: 'https://ailleurs.exemple.fr' });
    await finaliserBranchement(deps, { tenantId: T, empreinte: E });
    expect(journal.connexions).toEqual([expect.objectContaining({ adresse: ADRESSE })]);
  });

  it('🔴 un rejeu après un échec de la fin de demande ne renvoie pas l’e-mail', async () => {
    const { deps, journal } = monter({ finirLeve: true });
    await expect(finaliserBranchement(deps, { tenantId: T, empreinte: E })).rejects.toThrow('base en panne');
    expect(await finaliserBranchement(deps, { tenantId: T, empreinte: E })).toBe('branchee');
    expect(journal.emails).toHaveLength(1);
  });

  it('🔴 au-delà de trois branchements réussis sur 24 heures, l’e-mail de sécurité ne part plus (borne d’un relais)', async () => {
    const { deps, journal } = monter({ duJour: 3 });
    expect(await finaliserBranchement(deps, { tenantId: T, empreinte: E })).toBe('branchee');
    expect(journal.emails).toEqual([]);
  });

  it('sans adresse publique de l’API, la boutique est branchée sans webhooks', async () => {
    const { deps, journal } = monter({ baseApi: '  ' });
    expect(await finaliserBranchement(deps, { tenantId: T, empreinte: E })).toBe('branchee');
    expect(journal.crees).toEqual([]);
    expect(journal.notes).toEqual([]);
  });

  it('un webhook qui ne se crée pas laisse la boutique branchée, avec ce qui a pu l’être', async () => {
    const { deps, journal } = monter({ creation: (topic) => (topic === 'order.created' ? { ok: true, id: 5 } : { ok: false, cause: 'panne', message: 'ping refusé' }) });
    expect(await finaliserBranchement(deps, { tenantId: T, empreinte: E })).toBe('branchee');
    expect(journal.notes).toEqual([[5]]);
  });

  it('l’e-mail : sauté sans Resend, sans adresse, ou déjà envoyé ; une panne de Resend ne refuse pas le branchement', async () => {
    for (const o of [{ email: 'sans_resend' as const }, { vue: { ...VUE, email: null } }, { avisDejaPris: true }]) {
      const { deps, journal } = monter(o);
      expect(await finaliserBranchement(deps, { tenantId: T, empreinte: E })).toBe('branchee');
      expect(journal.emails).toEqual([]);
    }
    const leve = monter({ email: 'leve' });
    expect(await finaliserBranchement(leve.deps, { tenantId: T, empreinte: E })).toBe('branchee');
    expect(leve.journal.finies).toEqual([null]);
  });
});

describe('chez le client d’une agence', () => {
  it('🔴 la boutique ne voit que le nom de l’agence : ses webhooks, leur adresse et l’e-mail de sécurité', async () => {
    const { deps, journal } = monter({ produit: 'Agence Paul', baseApi: 'https://api.agences.exemple' });
    expect(await finaliserBranchement(deps, { tenantId: T, empreinte: E })).toBe('branchee');
    expect(journal.crees.map((w) => w.nom)).toEqual(['Agence Paul (order.created)', 'Agence Paul (order.updated)']);
    expect(JSON.stringify([journal.crees, journal.emails])).not.toMatch(/messaging ?me/i);
    expect(journal.emails).toHaveLength(1);
  });
});

describe('messageAvisWoo', () => {
  it('nomme la boutique, l’espace, la date, et le geste pour révoquer la clé, en français et en anglais', () => {
    const le = new Date('2026-12-05T10:00:00Z');
    const fr = messageAvisWoo('fr', { adresse: ADRESSE, nomEspace: 'Démo', produit: 'Messaging Me', le });
    expect(fr.subject).toBe('Votre boutique WooCommerce a été branchée à Messaging Me');
    expect(fr.text).toContain(`La boutique ${ADRESSE} a été branchée à l’espace « Démo » de Messaging Me le 5 décembre 2026 à 11:00.`);
    expect(fr.text).toContain('WooCommerce > Réglages > Avancé > API REST, supprimez la clé « Messaging Me, espace « Démo » ».');
    const en = messageAvisWoo('en', { adresse: ADRESSE, nomEspace: null, produit: 'Messaging Me', le });
    expect(messageAvisWoo('fr', { adresse: ADRESSE, nomEspace: 'x'.repeat(500), produit: 'Messaging Me', le }).text).not.toContain('x'.repeat(61));
    expect(en.text).toContain('WooCommerce > Settings > Advanced > REST API, delete the key « Messaging Me ».');
    expect(`${fr.text}${en.text}`).not.toMatch(/[–—]/);
  });

  it('🔴 dans chaque langue, sans repli : chacune son texte, avec la boutique, l’espace et la clé à révoquer', () => {
    const lus = LANGUES.map((l) => messageAvisWoo(l, { adresse: ADRESSE, nomEspace: 'Démo', produit: 'Messaging Me', le: new Date('2026-12-05T10:00:00Z') }));
    expect(new Set(lus.map((m) => m.subject)).size).toBe(LANGUES.length);
    for (const [i, m] of lus.entries()) {
      for (const mot of [ADRESSE, 'Démo', 'Messaging Me, espace « Démo »', 'API', '2026']) expect(m.text, `${LANGUES[i]} ${mot}`).toContain(mot);
      expect(m.text, LANGUES[i]).not.toMatch(/undefined|[–—]/);
    }
    expect(lus[LANGUES.indexOf('de')]!.text).toContain('5. Dezember 2026');
  });
});
