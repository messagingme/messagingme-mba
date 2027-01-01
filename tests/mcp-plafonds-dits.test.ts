import { describe, expect, it, vi } from 'vitest';
import { INSTRUCTIONS_MCP, instructionsMcp, refusDuPlafondDuJour, traiterMessage, type ContexteMcp } from '../src/mcp/serveur';
import { BlocsMcp } from '../src/mcp/saisie';
import type { DepsMcp, OutilMcp } from '../src/mcp/outils';
import { PAGE_TARIFS } from '../src/mcp/vente';
import { instructionsOpenai } from '../src/mcp/openai';
import { PLAFOND_JOUR_DES_LE, type EtatDuJour } from '../src/auth/plafond-jour';
import {
  SEUIL_LIGNE_COMPLETE_PCT, adresseOffre, lignePlafondDuJour, phraseDesPlafondsPourUneIa, phrasePlafondDeLHeure, phrasePlafondDuJour,
} from '../src/offres/refus';
import { DROITS, appelsHorsVente } from '../src/offres/offres';
import { config } from '../src/config';

/**
 * TOUTE IA SAIT LES PLAFONDS D'APPELS (demande de Julien du 2026-12-27 : « dès que quelqu'un fait des appels, préciser les
 * limites »). Trois endroits : les instructions du serveur, lues à l'ouverture de la session ; une ligne à la suite de
 * CHAQUE résultat d'outil d'un espace plafonné, courte puis complète dès 80 % du jour ; et les refus.
 *
 * 🔴 CE QUE CE FICHIER TIENT : les valeurs viennent de la grille ; aucun de ces textes ne dit comment rester sous un plafond
 * sans payer ; et un client à qui aucune offre ne se dit (ceux d'OpenAI) ne lit ni la formule suivante ni ce qu'elle ouvre.
 */
type Resultat = { content: Array<{ type: string; text?: string; data?: string }>; structuredContent?: Record<string, unknown>; isError: boolean };
const resultatDe = (r: unknown): Resultat => (r as { result: Resultat }).result;

/** Minuit de Paris du 29 décembre 2026 : le premier instant où les plafonds s'appliquent. */
const APRES = Date.UTC(2026, 11, 28, 23, 0, 0) + 9 * 3_600_000;
const AVANT = Date.UTC(2026, 11, 27, 12, 0, 0);
/** Janvier 2027 : le plafond du mois s'applique aussi. */
const JANVIER = Date.UTC(2027, 0, 10, 9, 0, 0);
const en = (n: number): string => n.toLocaleString('en-US');
/** Rien, dans un texte de plafond, ne dit comment y rester sans payer. */
const SORTIE_GRATUITE = /webhook|wait_for_messages|list_conversations|moins souvent|less often|écrivez|contact us|support|boucle|loop/i;

/** Le Solo en vente en euros, ou non, le temps d'un cas : la formule que les textes proposent en dépend. */
async function avecSolo<T>(enVente: boolean, f: () => T | Promise<T>): Promise<T> {
  const avant = { cle: config.STRIPE_SECRET_KEY, mois: config.STRIPE_PRIX_SOLO_MOIS, an: config.STRIPE_PRIX_SOLO_AN, devises: config.DEVISES_EN_VENTE };
  Object.assign(config, enVente
    ? { STRIPE_SECRET_KEY: 'rk_test_x', STRIPE_PRIX_SOLO_MOIS: 'price_solo_mois', STRIPE_PRIX_SOLO_AN: 'price_solo_an', DEVISES_EN_VENTE: ['eur'] }
    : { STRIPE_SECRET_KEY: '', STRIPE_PRIX_SOLO_MOIS: '', STRIPE_PRIX_SOLO_AN: '' });
  try {
    return await f();
  } finally {
    Object.assign(config, { STRIPE_SECRET_KEY: avant.cle, STRIPE_PRIX_SOLO_MOIS: avant.mois, STRIPE_PRIX_SOLO_AN: avant.an, DEVISES_EN_VENTE: avant.devises });
  }
}

const FREE: EtatDuJour = { max: 1000, consomme: 412, desLe: null, maxHeure: 100, consommeHeure: null, refuse: null, attenteS: 54_000 };
const SOLO: EtatDuJour = { max: 5000, consomme: 40, desLe: null, maxHeure: 250, consommeHeure: null, refuse: null, attenteS: 54_000 };
const A_VENIR: EtatDuJour = { max: 1000, consomme: null, desLe: PLAFOND_JOUR_DES_LE, maxHeure: 100, consommeHeure: null, refuse: null, attenteS: null };
/** `attenteS` : un nombre qui ne ressemble à aucune limite d'une autre formule, que les cas sans offre cherchent dans la réponse entière. */
const ATTEINT: EtatDuJour = { max: 1000, consomme: 1001, desLe: null, maxHeure: 100, consommeHeure: null, refuse: 'jour', attenteS: 43_200 };
const HEURE_PLEINE: EtatDuJour = { max: 1000, consomme: null, desLe: null, maxHeure: 100, consommeHeure: null, refuse: 'heure', attenteS: 1_800 };
const CLE: ContexteMcp = { tenantId: 't1', scopes: ['mcp:read', 'mcp:write'], personne: null, acces: 'cle:k1' };

/** Deux outils d'essai, hors du catalogue : une lecture quelconque, et une lecture qui rend des blocs (une image). */
const outil = (nom: string, rendu: unknown, fonction: OutilMcp['fonction'] = null): OutilMcp => ({
  nom, fonction, description: 'essai', scope: 'mcp:read', annotations: { title: nom, readOnlyHint: true, openWorldHint: false },
  entree: { type: 'object', properties: {}, additionalProperties: false }, executer: async () => rendu,
} as unknown as OutilMcp);
const OUTILS_D_ESSAI = [
  outil('lecture_quelconque', { vu: true }),
  outil('lecture_en_image', new BlocsMcp([{ type: 'image', data: 'AAAA', mimeType: 'image/png' }])),
  outil('lecture_hors_offre', { vu: true }, 'scenarios'),
  outil('get_plan', { offre: 'free' }),
  // Une lecture d'état qu'un client sans vente garde (`get_plan`, qui affiche la grille, ne lui est pas listé).
  outil('get_account_status', { hasNumber: true }),
];

type Agence = { role: 'agence'; suspendue: boolean; supportPrioritaire: boolean } | { role: 'marchand'; nom: string; nomSousLeWidget: null } | null;
function monter(o: { offre?: 'base' | 'solo' | 'pro'; agence?: Agence; offreIllisible?: boolean } = {}): DepsMcp {
  return {
    numero: { abonnement: async () => null, suiteDuPro: async () => null },
    // Comme en production (`PgOffresStore.offreDe`) : les droits d'un espace d'agence ou de marchand n'ont plus de plafond du jour.
    offres: {
      offreDe: async () => {
        if (o.offreIllisible) throw new Error('base muette');
        const droits = DROITS[o.offre ?? 'base'];
        return { offre: o.offre ?? 'base', droits: o.agence ? { ...droits, limites: { ...droits.limites, ...appelsHorsVente(droits.limites) } } : droits, agence: o.agence ?? null };
      },
    },
    application: { filiere: async () => 'api' },
    journal: async () => {},
  } as unknown as DepsMcp;
}
const appeler = async (ctx: ContexteMcp, nom: string, deps = monter()): Promise<Resultat> =>
  resultatDe(await traiterMessage(deps, { ...ctx, outils: OUTILS_D_ESSAI }, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: nom, arguments: {} } }));
const textes = (r: Resultat): string[] => r.content.flatMap((b) => (b.type === 'text' && typeof b.text === 'string' ? [b.text] : []));
/**
 * 🔴 `initialize` lit l'heure du poste, et la phrase des plafonds dépend du jour (le plafond du mois s'applique dès le 1er janvier
 * 2027). L'horloge est donc figée en janvier 2027 le temps de l'appel : ce que ces cas lisent ne dépend pas du jour où ils tournent.
 */
const ouvrir = async (deps: DepsMcp, ctx: ContexteMcp = CLE): Promise<string> => {
  const horloge = vi.spyOn(Date, 'now').mockReturnValue(JANVIER);
  try {
    return (resultatDe(await traiterMessage(deps, ctx, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } })) as unknown as { instructions: string }).instructions;
  } finally {
    horloge.mockRestore();
  }
};

describe('les instructions du serveur disent les plafonds à toute IA qui ouvre sa session', () => {
  it('🔴 les valeurs de la Free et du Solo, lues dans la grille, puis la première formule sans plafond par jour', async () => {
    await avecSolo(true, () => {
      const p = phraseDesPlafondsPourUneIa(APRES)!;
      const { base, solo } = DROITS;
      expect(p).toContain(`Free allows ${en(base.limites.appelsHeure!)} calls an hour and ${en(base.limites.appelsJour!)} a day`);
      expect(p).toContain(`Solo allows ${en(solo.limites.appelsHeure!)} calls an hour and ${en(solo.limites.appelsJour!)} a day`);
      expect(p).toContain('and from Pro up there is no daily limit');
      expect(p).toMatch(/^Calls to this server and to the API are limited by the workspace plan, per hour and per day: /);
      expect(p).toMatch(/refused until the next hour, or until midnight Paris time for the daily limit, and only a higher plan raises these limits\.$/);
    });
  });

  it('🔴 dès le 1er janvier 2027, le MOIS aussi, et sa remise à zéro ; avant, pas un mot de lui', async () => {
    await avecSolo(true, () => {
      expect(phraseDesPlafondsPourUneIa(APRES)).not.toMatch(/month/);
      const p = phraseDesPlafondsPourUneIa(JANVIER)!;
      expect(p).toMatch(/^Calls to this server and to the API are limited by the workspace plan, per hour, per day and per month: /);
      expect(p).toContain('Free allows 100 calls an hour, 1,000 a day and 10,000 a month; Solo allows 250 calls an hour, 5,000 a day and 50,000 a month, and from Pro up there is no daily or monthly limit');
      expect(p).toMatch(/until midnight Paris time for the daily limit, or until the 1st of the next month for the monthly limit, and only a higher plan raises these limits\.$/);
      expect(p).not.toMatch(SORTIE_GRATUITE);
      const sans = phraseDesPlafondsPourUneIa(JANVIER, { sansOffre: true })!;
      expect(sans).toContain('are limited by the workspace plan, per hour, per day and per month.');
      expect(sans).not.toMatch(/Free|Solo|Pro\b|get_plan|\b(100|250|1,000|5,000|10,000|50,000)\b|higher plan/);
    });
  });

  it('🔴 elles suivent la grille : une valeur changée dans `DROITS` change la phrase', async () => {
    await avecSolo(true, () => {
      const limites = DROITS.base.limites as { appelsJour: number | null; appelsHeure: number | null };
      const avant = { ...limites };
      try {
        Object.assign(limites, { appelsJour: 1234, appelsHeure: 77 });
        expect(phraseDesPlafondsPourUneIa(APRES)).toContain('Free allows 77 calls an hour and 1,234 a day');
        // Une formule qui perd son plafond du jour sort de la liste, et devient la première sans plafond.
        Object.assign(limites, { appelsJour: null });
        expect(phraseDesPlafondsPourUneIa(APRES)).not.toContain('Free allows');
        expect(phraseDesPlafondsPourUneIa(APRES)).toContain('from Free up there is no daily limit');
      } finally {
        Object.assign(limites, avant);
      }
      expect(phraseDesPlafondsPourUneIa(APRES)).toContain('Free allows 100 calls an hour and 1,000 a day');
    });
  });

  it('🔴 avant le 29 décembre 2026, elles disent à partir de quand ; ensuite, plus de date', async () => {
    await avecSolo(true, () => {
      expect(phraseDesPlafondsPourUneIa(AVANT)).toMatch(/^From 29 December 2026, calls to this server and to the API are limited/);
      expect(phraseDesPlafondsPourUneIa(APRES)).not.toMatch(/2026/);
    });
  });

  it('🔴 la même pour tous les clients : ni prix, ni lien, ni façon de rester sous le plafond', async () => {
    for (const enVente of [true, false]) {
      await avecSolo(enVente, () => {
        for (const instant of [AVANT, APRES]) {
          const p = phraseDesPlafondsPourUneIa(instant)!;
          expect(p).not.toMatch(/€|EUR|\$|http|\/offre|pricing|excl\.|per month|a month/i);
          expect(p).not.toMatch(SORTIE_GRATUITE);
        }
      });
    }
  });

  it('le Solo hors vente n’y est pas : seule une formule que l’espace peut avoir se dit', async () => {
    await avecSolo(false, () => {
      expect(phraseDesPlafondsPourUneIa(APRES)).toContain('Free allows 100 calls an hour and 1,000 a day, and from Pro up');
      expect(phraseDesPlafondsPourUneIa(APRES)).not.toContain('Solo');
    });
  });

  it('🔴 le levier d’urgence tiré (`API_PLAFOND_JOUR=0`) : plus de phrase, les instructions d’avant', () => {
    const avant = config.API_PLAFOND_JOUR;
    try {
      Object.assign(config, { API_PLAFOND_JOUR: 0 });
      expect(phraseDesPlafondsPourUneIa(APRES)).toBeNull();
      expect(instructionsMcp(APRES)).toBe(INSTRUCTIONS_MCP);
    } finally {
      Object.assign(config, { API_PLAFOND_JOUR: avant });
    }
  });

  it('🔴 `initialize` les rend à un espace qui A un plafond du jour (la Free, le Solo) ; jamais à un Pro, à une agence, à son marchand, ni sur une offre illisible', async () => {
    await avecSolo(true, async () => {
      for (const offre of ['base', 'solo'] as const) {
        const lues = await ouvrir(monter({ offre }));
        expect(lues.startsWith(`${INSTRUCTIONS_MCP} `), offre).toBe(true);
        expect(lues, offre).toContain('Free allows 100 calls an hour, 1,000 a day and 10,000 a month');
        expect(lues, offre).toContain('only a higher plan raises these limits.');
      }
      // Un Pro n'a pas de plafond du jour : rien à lui dire.
      expect(await ouvrir(monter({ offre: 'pro' }))).toBe(INSTRUCTIONS_MCP);
      expect(await ouvrir(monter({ agence: { role: 'agence', suspendue: false, supportPrioritaire: false } }))).toBe(INSTRUCTIONS_MCP);
      expect(await ouvrir(monter({ agence: { role: 'agence', suspendue: true, supportPrioritaire: false } }))).toBe(INSTRUCTIONS_MCP);
      expect(await ouvrir(monter({ agence: { role: 'marchand', nom: 'Une agence', nomSousLeWidget: null } }))).toBe(INSTRUCTIONS_MCP);
      expect(await ouvrir(monter({ offreIllisible: true }))).toBe(INSTRUCTIONS_MCP);
      // Une offre rendue SANS ses droits (un câblage incomplet) : la session s'ouvre quand même, sans la phrase.
      const sansDroits = { ...monter(), offres: { offreDe: async () => ({ offre: 'base', agence: null }) } } as unknown as DepsMcp;
      expect(await ouvrir(sansDroits)).toBe(INSTRUCTIONS_MCP);
    });
  });

  it('🔴 un client d’OpenAI ne lit ni les valeurs d’une formule, ni une formule nommée, ni `get_plan`, qu’il ne voit pas', async () => {
    await avecSolo(true, async () => {
      for (const instant of [AVANT, APRES]) {
        const p = phraseDesPlafondsPourUneIa(instant, { sansOffre: true })!;
        expect(p).toContain('are limited by the workspace plan, per hour and per day.');
        expect(p).toContain('another plan raises these limits.');
        expect(p).not.toMatch(/Free|Solo|Pro\b|get_plan|\b(100|250|1,000|5,000)\b|higher plan/);
        expect(p).not.toMatch(/€|EUR|\$|http|\/offre|pricing/i);
        expect(p).not.toMatch(SORTIE_GRATUITE);
      }
      // À l'ouverture de sa session : ses propres instructions (`instructionsOpenai`), puis cette phrase-là.
      const lues = await ouvrir(monter(), { ...CLE, sansVente: true });
      expect(lues.startsWith(`${instructionsOpenai(INSTRUCTIONS_MCP)} `)).toBe(true);
      expect(lues).toContain('another plan raises these limits.');
      expect(lues).not.toMatch(/Solo allows|Free allows|from Pro up|get_plan gives/);
      // Un autre client garde la phrase entière.
      expect(await ouvrir(monter())).toContain('Solo allows 250 calls an hour, 5,000 a day and 50,000 a month');
    });
  });
});

describe('chaque appel d’outil réussi d’un espace plafonné dit ses plafonds', () => {
  it('🔴 en Free, sous 80 % du jour : la ligne COURTE, les limites et le consommé, à la suite du résultat', async () => {
    const r = await appeler({ ...CLE, plafondDuJour: FREE }, 'lecture_quelconque');
    expect(r.isError).toBe(false);
    expect(JSON.parse(textes(r)[0]!)).toEqual({ vu: true });
    expect(textes(r)[1]).toMatch(/^Plafonds : 100 appels par heure et 1.000 par jour en offre Free, 412 utilisés aujourd’hui\.$/);
    expect(textes(r)).toHaveLength(2);
    expect(textes(r)[1]).toBe(lignePlafondDuJour(FREE, { courteAvantLeSeuil: true }));
  });

  it('🔴 en Solo : ses limites à lui', async () => {
    const r = await appeler({ ...CLE, plafondDuJour: SOLO }, 'lecture_quelconque');
    expect(textes(r)[1]).toMatch(/^Plafonds : 250 appels par heure et 5.000 par jour en formule Solo, 40 utilisés aujourd’hui\.$/);
  });

  it('🔴 la ligne courte ne nomme ni formule suivante, ni adresse, ni façon de rester sous le plafond', async () => {
    await avecSolo(true, async () => {
      for (const etat of [FREE, SOLO, A_VENIR]) {
        const ligne = textes(await appeler({ ...CLE, plafondDuJour: etat }, 'lecture_quelconque'))[1]!;
        expect(ligne).not.toMatch(/Seule|autre formule|http|Pro\b/);
        expect(ligne).not.toMatch(SORTIE_GRATUITE);
        if (etat !== SOLO) expect(ligne).not.toMatch(/Solo/);
      }
    });
  });

  it('🔴 à partir de 80 % du jour : la ligne COMPLÈTE, avec la seule formule qui en ouvre plus et son adresse', async () => {
    await avecSolo(true, async () => {
      const seuil = Math.ceil((1000 * SEUIL_LIGNE_COMPLETE_PCT) / 100);
      expect(seuil).toBe(800);
      const juste = await appeler({ ...CLE, plafondDuJour: { ...FREE, consomme: seuil - 1 } }, 'lecture_quelconque');
      expect(textes(juste)[1]).toMatch(/^Plafonds : 100 appels par heure et 1.000 par jour en offre Free, 799 utilisés aujourd’hui\.$/);
      const etat = { ...FREE, consomme: seuil };
      const au = await appeler({ ...CLE, plafondDuJour: etat }, 'lecture_quelconque');
      expect(textes(au)[1]).toBe(lignePlafondDuJour(etat));
      expect(textes(au)[1]).toMatch(/800 utilisés aujourd’hui, remise à zéro du jour à minuit \(heure de Paris\)\. Dis-le à la personne [^.]*\. Seule la formule Solo \(15 € HT par mois\) en ouvre 250 et 5.000 : https?:\/\/.*\/offre$/);
      expect(textes(au)[1]).not.toMatch(SORTIE_GRATUITE);
    });
  });

  it('🔴 à partir de 80 % de l’HEURE : la ligne complète, ce qui est fait de l’heure, et la consigne de prévenir la personne', async () => {
    await avecSolo(true, async () => {
      const juste = await appeler({ ...CLE, plafondDuJour: { ...FREE, consommeHeure: 79 } }, 'lecture_quelconque');
      expect(textes(juste)[1]).toBe(lignePlafondDuJour(FREE, { courteAvantLeSeuil: true }));
      expect(textes(juste)[1]).not.toMatch(/Dis-le/);
      const au = textes(await appeler({ ...CLE, plafondDuJour: { ...FREE, consommeHeure: 80 } }, 'lecture_quelconque'))[1]!;
      expect(au).toMatch(/par jour en offre Free, 80 utilisés depuis le début de l’heure et 412 aujourd’hui, remise à zéro du jour à minuit \(heure de Paris\)\. Dis-le à la personne si ce n’est pas déjà fait : à 100 appels dans l’heure, les suivants sont refusés jusqu’à l’heure suivante\. Seule la formule Solo \(15 € HT par mois\) en ouvre 250 et 5.000 : https?:\/\/\S*\/offre$/);
      expect(au).not.toMatch(SORTIE_GRATUITE);
      // Le Solo a son seuil à lui : 200 sur 250.
      const solo = async (n: number): Promise<string> => textes(await appeler({ ...CLE, plafondDuJour: { ...SOLO, consommeHeure: n } }, 'lecture_quelconque'))[1]!;
      expect(await solo(199)).not.toMatch(/Dis-le/);
      expect(await solo(200)).toMatch(/Dis-le à la personne.*à 250 appels dans l’heure/);
    });
  });

  it('🔴 à partir de 80 % du JOUR : la même consigne, avec minuit', async () => {
    const sous = textes(await appeler({ ...CLE, plafondDuJour: { ...FREE, consomme: 799, consommeHeure: 10 } }, 'get_plan'))[1]!;
    expect(sous).toMatch(/10 utilisés depuis le début de l’heure et 799 aujourd’hui/);
    expect(sous).not.toMatch(/Dis-le/);
    const au = textes(await appeler({ ...CLE, plafondDuJour: { ...FREE, consomme: 800, consommeHeure: 10 } }, 'lecture_quelconque'))[1]!;
    expect(au).toMatch(/Dis-le à la personne si ce n’est pas déjà fait : à 1.000 appels dans la journée, les suivants sont refusés jusqu’à minuit \(heure de Paris\)\. Seule /);
  });

  it('🔴 les deux seuils passés : la limite qui refusera la PREMIÈRE, et le jour à égalité (il coupe plus longtemps)', () => {
    const dite = (consomme: number, consommeHeure: number): string => /fait : à ([^.]*), les suivants/.exec(lignePlafondDuJour({ ...FREE, consomme, consommeHeure }))![1]!;
    expect(dite(850, 95)).toBe('100 appels dans l’heure');
    expect(dite(990, 85)).toMatch(/appels dans la journée$/);
    expect(dite(990, 90)).toMatch(/appels dans la journée$/);
  });

  it('🔴 le MOIS, une fois appliqué : dans la ligne courte, dans la complète, et sa consigne à 80 %', async () => {
    await avecSolo(true, () => {
      const etat = (consommeMois: number, consomme = 412): EtatDuJour => ({ ...FREE, consomme, maxMois: 10_000, consommeMois });
      expect(lignePlafondDuJour(etat(7999), { courteAvantLeSeuil: true })).toMatch(/^Plafonds : 100 appels par heure, 1.000 par jour et 10.000 par mois en offre Free, 412 utilisés aujourd’hui et 7.999 ce mois-ci\.$/);
      const pleine = lignePlafondDuJour(etat(8000), { courteAvantLeSeuil: true });
      expect(pleine).toMatch(/^Plafonds : 100 appels à l’API et au MCP par heure, 1.000 par jour et 10.000 par mois en offre Free, 412 utilisés aujourd’hui et 8.000 ce mois-ci, remise à zéro du jour à minuit et du mois le 1er \(heure de Paris\)\. Dis-le à la personne si ce n’est pas déjà fait : à 10.000 appels dans le mois, les suivants sont refusés jusqu’au 1er du mois prochain \(heure de Paris\)\. Seule la formule Solo \(15 € HT par mois\) en ouvre 250, 5.000 et 50.000 : https?:\/\/\S*\/offre$/);
      expect(pleine).not.toMatch(SORTIE_GRATUITE);
      // Le jour refusera avant le mois : c'est lui qui est nommé. À égalité, le mois, qui coupe le plus longtemps.
      expect(lignePlafondDuJour(etat(8000, 950))).toMatch(/fait : à 1.000 appels dans la journée/);
      expect(lignePlafondDuJour(etat(9900, 900))).toMatch(/fait : à 10.000 appels dans le mois/);
      // Le Solo : la première formule au-dessus n'a ni jour ni mois.
      expect(lignePlafondDuJour({ ...SOLO, maxMois: 50_000, consommeMois: 40_000 })).toMatch(/Seule l’offre Pro en ouvre 1.000 par heure, sans plafond par jour ni par mois : /);
    });
  });

  it('🔴 avant le 29 décembre 2026 : la ligne courte dit à partir de quand', async () => {
    const r = await appeler({ ...CLE, plafondDuJour: A_VENIR }, 'lecture_quelconque');
    expect(textes(r)[1]).toMatch(/^À partir du 29 décembre 2026 : 100 appels par heure et 1.000 par jour en offre Free\.$/);
  });

  it('🔴 les lectures d’état gardent la ligne complète, même loin du seuil', async () => {
    const r = await appeler({ ...CLE, plafondDuJour: FREE }, 'get_plan');
    expect(textes(r)[1]).toBe(lignePlafondDuJour(FREE));
    expect(textes(r)[1]).toMatch(/412 utilisés aujourd’hui, remise à zéro du jour à minuit/);
  });

  it('🔴 un outil qui rend des blocs (une image) garde ses blocs, la ligne les suit', async () => {
    const r = await appeler({ ...CLE, plafondDuJour: FREE }, 'lecture_en_image');
    expect(r.content[0]).toEqual({ type: 'image', data: 'AAAA', mimeType: 'image/png' });
    expect(textes(r)).toEqual([lignePlafondDuJour(FREE, { courteAvantLeSeuil: true })]);
  });

  it('🔴 sans état du jour (un Pro, une agence, le CSM de la console) : aucune ligne, le résultat seul', async () => {
    for (const ctx of [CLE, { ...CLE, plafondDuJour: null }, { ...CLE, via: 'csm' } as ContexteMcp]) {
      const r = await appeler(ctx, 'lecture_quelconque', monter({ offre: 'pro' }));
      expect(r.content).toHaveLength(1);
      expect(JSON.stringify(r)).not.toMatch(/Plafond|par heure|par jour/);
    }
  });

  it('🔴 un refus garde sa propre phrase : ni un refus d’offre ni un refus de plafond ne portent la ligne', async () => {
    const horsOffre = await appeler({ ...CLE, plafondDuJour: FREE }, 'lecture_hors_offre');
    expect(horsOffre.isError).toBe(true);
    expect(JSON.stringify(horsOffre)).not.toMatch(/Plafonds :|utilisés aujourd’hui/);
    const auPlafond = await appeler({ ...CLE, plafondDuJour: ATTEINT }, 'lecture_quelconque');
    expect(auPlafond.isError).toBe(true);
    expect(textes(auPlafond)[0]).toBe(phrasePlafondDuJour(1000));
    expect(JSON.stringify(auPlafond)).not.toMatch(/utilisés aujourd’hui/);
  });
});

describe('à un client à qui aucune offre ne se dit (ceux d’OpenAI)', () => {
  /** Ni la formule suivante, ni ce qu'elle ouvre, ni l'adresse de l'Offre de la console. */
  const SANS_OFFRE = /Solo|Pro\b|Business|250|5.000|15 €|\/offre/;

  it('🔴 la ligne courte reste telle quelle : elle ne dit que les limites de l’espace', async () => {
    const avec = await appeler({ ...CLE, plafondDuJour: FREE }, 'lecture_quelconque');
    const sans = await appeler({ ...CLE, sansVente: true, plafondDuJour: FREE }, 'lecture_quelconque');
    expect(textes(sans)).toEqual(textes(avec));
    expect(textes(sans)[1]).not.toMatch(SANS_OFFRE);
  });

  it('🔴 la ligne complète dit qu’une autre formule relève ces limites, sans la nommer, avec la page des tarifs', async () => {
    await avecSolo(true, async () => {
      for (const [nom, etat] of [['get_account_status', FREE], ['lecture_quelconque', { ...FREE, consomme: 900 }], ['lecture_quelconque', { ...FREE, consommeHeure: 85 }]] as const) {
        const ligne = textes(await appeler({ ...CLE, sansVente: true, plafondDuJour: etat }, nom))[1]!;
        expect(ligne, nom).toMatch(new RegExp(`aujourd’hui, remise à zéro du jour à minuit \\(heure de Paris\\)\\. (?:Dis-le à la personne [^.]*\\. )?Une autre formule relève ces limites : ${PAGE_TARIFS.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`));
        expect(ligne, nom).not.toMatch(SANS_OFFRE);
        expect(ligne, nom).not.toMatch(SORTIE_GRATUITE);
        // Pour tout autre client, rien ne change : la formule et l'adresse de l'Offre.
        const pourLesAutres = textes(await appeler({ ...CLE, plafondDuJour: etat }, nom))[1]!;
        expect(pourLesAutres, nom).toBe(lignePlafondDuJour(etat));
        expect(pourLesAutres, nom).toMatch(/Seule la formule Solo \(15 € HT par mois\) en ouvre 250 et 5.000 : https?:\/\/.*\/offre$/);
      }
    });
  });

  it('🔴 le refus du jour et celui de l’heure : « une autre formule relève cette limite », la page des tarifs, rien d’autre', async () => {
    await avecSolo(true, () => {
      for (const [etat, debut] of [[ATTEINT, /^Limite du jour atteinte : 1.000 appels par jour en offre Free, remise à zéro à minuit \(heure de Paris\)\. /], [HEURE_PLEINE, /^Limite de l’heure atteinte : 100 appels par heure en offre Free\. /]] as const) {
        const sans = resultatDe(refusDuPlafondDuJour({ jsonrpc: '2.0', id: 1, method: 'tools/call' }, etat, true));
        expect(sans.isError).toBe(true);
        expect(textes(sans)[0]).toMatch(debut);
        expect(textes(sans)[0]!.endsWith(`Une autre formule relève cette limite : ${PAGE_TARIFS}`)).toBe(true);
        expect(JSON.stringify(sans)).not.toMatch(SANS_OFFRE);
        expect(JSON.stringify(sans)).not.toMatch(SORTIE_GRATUITE);
        expect(sans.structuredContent).toMatchObject({ code: 'plan_limit', action: PAGE_TARIFS });
        // Pour tout autre client, la formule suivante et l'adresse de l'Offre, comme avant.
        const avec = resultatDe(refusDuPlafondDuJour({ jsonrpc: '2.0', id: 1, method: 'tools/call' }, etat, false));
        expect(textes(avec)[0]).toBe(etat.refuse === 'heure' ? phrasePlafondDeLHeure(100) : phrasePlafondDuJour(1000));
        expect(textes(avec)[0]).toMatch(/La formule Solo \(15 € HT par mois\) en permet (250|5.000) : https?:\/\/.*\/offre$/);
        expect(avec.structuredContent).toMatchObject({ action: adresseOffre() });
      }
    });
  });

  it('🔴 le même refus par un contexte sans vente, hors de la route : aucun outil exécuté, aucune formule', async () => {
    await avecSolo(true, async () => {
      const r = await appeler({ ...CLE, sansVente: true, plafondDuJour: ATTEINT }, 'lecture_quelconque');
      expect(r.isError).toBe(true);
      expect(JSON.stringify(r)).not.toMatch(SANS_OFFRE);
      expect(JSON.stringify(r)).toContain(PAGE_TARIFS);
    });
  });
});
