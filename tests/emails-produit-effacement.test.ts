import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DROITS } from '../src/offres/offres';
import { HORIZON_JOURS, MINIMUM_CONVERSATIONS, SILENCE_JOURS, balayerEffacements, type DepsEffacements } from '../src/emails-produit/effacement';
import type { Emission } from '../src/emails-produit/emission';
import { modeleDe } from '../src/emails-produit/catalogue';
import { rendre } from '../src/emails-produit/rendu';
import { texteDOrigine } from '../src/emails-produit/traductions';
import { TACHES_PAR_ROLE } from '../src/worker/roles';
import { LANGUES } from '../web/lib/partage/langues';

/**
 * L'E-MAIL QUI PRÉVIENT QUE DES CONVERSATIONS S'EFFACENT (demande de Julien du 2026-12-29).
 *
 * 🔴 CE QUE CE FICHIER TIENT : le balayage demande la conservation de l'instance (0 éteint tout avec la purge), le Pro est la
 * seule formule nommée (le Solo ne garde pas plus longtemps que la Free), et le texte dit ce qui n'est PAS effacé. Qui est
 * prévenu, et pour combien de conversations, se prouve en base (`tests/integration/emails-produit-effacement.integration.test.ts`).
 */
const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const PAGE = 'https://c/offre';
/** Le 29 décembre 2026 à 23 h 30 UTC : déjà le 30 à Paris. */
const TARD = Date.UTC(2026, 11, 29, 23, 30, 0);

function banc(proches: Array<{ tenantId: string; conversations: number }>) {
  const emissions: Emission[] = [];
  const demandes: unknown[] = [];
  const d: DepsEffacements = {
    proches: async (p) => { demandes.push(p); return proches; },
    instance: 90,
    emettre: async (e) => { emissions.push(e); return { destinataires: 1, reserves: 1 }; },
    pageOffre: PAGE,
    maintenant: () => TARD,
  };
  return { d, emissions, demandes };
}

describe('le balayage des effacements proches', () => {
  it('un e-mail par espace, avec le compte, les durées de la grille et le jour de Paris', async () => {
    const b = banc([{ tenantId: A, conversations: 1240 }]);
    expect(await balayerEffacements(b.d)).toBe(1);
    expect(b.demandes).toEqual([{ cle: 'conversations_bientot_effacees', instance: 90, horizonJours: HORIZON_JOURS, silenceJours: SILENCE_JOURS, minimum: MINIMUM_CONVERSATIONS }]);
    expect(b.emissions).toEqual([{
      cle: 'conversations_bientot_effacees', tenantId: A, occasion: 'jour:2026-12-30', a: 'admins',
      valeurs: {
        conversations: '1\u202f240', horizon: '7', conservation: String(DROITS.base.limites.conservationJours),
        conservation_pro: String(DROITS.pro.limites.conservationJours), lien_offre: PAGE,
      },
    }]);
  });

  it('un espace en échec n’arrête pas les autres ; une base muette LÈVE, pour que la tâche le dise', async () => {
    const b = banc([{ tenantId: A, conversations: 9 }, { tenantId: B, conversations: 9 }]);
    const emettre = b.d.emettre;
    b.d.emettre = async (e) => { if (e.tenantId === A) throw new Error('base indisponible'); return emettre(e); };
    expect(await balayerEffacements(b.d)).toBe(1);
    expect(b.emissions.map((e) => e.tenantId)).toEqual([B]);
    b.d.proches = async () => { throw new Error('base muette'); };
    await expect(balayerEffacements(b.d)).rejects.toThrow('base muette');
  });

  it('🔴 la tâche lit le défaut de l’instance, celui de la purge, et tourne au rôle principal', () => {
    const worker = readFileSync(resolve(__dirname, '../src/worker.ts'), 'utf8');
    const tache = worker.split("taches.programmer('emails-produit-effacement'")[1]!.split('enEchec')[0]!;
    expect(tache).toContain('instance: config.CONVERSATION_RETENTION_DAYS,');
    expect(worker).toContain('inboxStore.purgeConversationsOlderThan(config.CONVERSATION_RETENTION_DAYS)');
    expect(TACHES_PAR_ROLE['emails-produit-effacement']).toBe('principal');
  });
});

describe('le texte', () => {
  const m = modeleDe('conversations_bientot_effacees')!;
  const valeurs = { espace: 'Boulangerie', conversations: '10', horizon: '7', conservation: '30', conservation_pro: '60', prix_pro: '49 €', lien_offre: PAGE };

  it('🔴 mot pour mot en français', () => {
    const t = rendre(m, m.textes.fr, valeurs, 'fr');
    expect(t.sujet).toBe('10 conversations s’effacent de Messaging Me dans les 7 jours');
    expect(t.text).toContain('Au moins 10 conversations de l’espace Boulangerie s’effacent de Messaging Me dans les 7 prochains jours : l’offre Free garde une conversation 30 jours après son dernier message.');
    expect(t.text).toMatch(/Passez en Pro dès maintenant et vous les gardez : l’historique y reste 60 jours, dans l’Inbox comme pour votre IA et vos outils, pour 49\s€ HT par mois\./);
    expect(t.text).toContain('Vos contacts restent, et si vous utilisez aussi WhatsApp sur votre téléphone, rien n’y est effacé.');
  });

  it('🔴 dans les neuf langues : le Pro et la page Offre, jamais le Solo, rien entre accolades, et le balayage remplit chaque variable', async () => {
    // La condition même de l'e-mail : le Solo ne garde pas plus longtemps que la Free, le Pro si.
    expect(DROITS.solo.limites.conservationJours).toBe(DROITS.base.limites.conservationJours);
    expect(DROITS.pro.limites.conservationJours).toBeGreaterThan(DROITS.base.limites.conservationJours);
    expect(LANGUES).toHaveLength(9);
    for (const l of LANGUES) {
      const { langue, texte } = texteDOrigine(m, l);
      expect(langue, l).toBe(l);
      const t = JSON.stringify(rendre(m, texte, valeurs, langue));
      expect(t, l).not.toMatch(/\{\{|\}\}|Solo/);
      expect(t, l).toContain('Pro');
      expect(t, l).toContain(PAGE);
      expect(t, l).toContain('WhatsApp');
    }
    const b = banc([{ tenantId: A, conversations: 10 }]);
    await balayerEffacements(b.d);
    expect(Object.keys(b.emissions[0]!.valeurs).sort()).toEqual(Object.entries(m.variables).filter(([, v]) => !v.prix).map(([k]) => k).sort());
  });
});
