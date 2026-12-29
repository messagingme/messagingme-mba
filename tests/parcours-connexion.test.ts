import { describe, it, expect, beforeAll } from 'vitest';
import { buildServer } from '../src/server';
import { accesOps } from './acces-ops';
import { FakeQueue } from './fake-queue';
import { signSession } from '../src/auth/token';
import type { OpsParcoursDeps } from '../src/http/ops-parcours';
import { ACTIONS_SANS_RETOUR, corpsEtape, journaliserEtape, type EmbeddedSignupRouteDeps } from '../src/http/embedded-signup';
import { ACTIONS_JOURNAL } from '../web/lib/partage/actions-journal';
import {
  finsDeFenetre,
  ACTIONS_ECHEC, ACTIONS_PARCOURS, appareilDe, ECHECS_DITS, ETAPES_FENETRE, ETAPES_PAGE, passageDe, regrouper, SANS_REPONSE_APRES_MS,
  type EspaceParcours, type EtapeParcours, type JoursParcours,
} from '../web/lib/partage/parcours-connexion';
import { marquerSansReponse } from '../src/ops/parcours-connexion.pg';
import { lireEcranDeFermetureEs } from '../web/lib/message-es';
import { verrousEnMemoire } from './verrous';

/**
 * LE PARCOURS DE CONNEXION DISSÉQUÉ (lot 2 du plan `docs/superpowers/plans/2026-12-15-parcours-connexion-disseque.md`) :
 * les étapes que la page signale (liste fermée, journal de l'espace), le passage de chaque ligne, le regroupement des
 * attentes de Claude, et les routes de l'onglet « Connexions » de `/ops`. Les requêtes elles-mêmes se jouent sur Postgres
 * (`tests/integration/parcours-connexion.integration.test.ts`).
 */

const T = 'aaaaaaaa-0000-4000-8000-000000000001';

describe('les étapes de la page', () => {
  it('🔴 chaque étape a son libellé au journal, et chaque action du parcours aussi', () => {
    for (const e of ETAPES_PAGE) expect(ACTIONS_JOURNAL[`numero.${e}`], e).toBeDefined();
    for (const a of ACTIONS_PARCOURS) expect(ACTIONS_JOURNAL[a], a).toBeDefined();
  });

  it('🔴 la liste est fermée : une étape inconnue, un champ de trop ou un écran mal formé sont refusés', () => {
    expect(corpsEtape.safeParse({ etape: 'fenetre_ouverte', reprise: false, coexistence: true, parLaLigne: false }).success).toBe(true);
    expect(corpsEtape.safeParse({ etape: 'page_ouverte' }).success).toBe(true);
    expect(corpsEtape.safeParse({ etape: 'fenetre_annulee', ecran: 'PHONE_NUMBER_SETUP' }).success).toBe(true);
    expect(corpsEtape.safeParse({ etape: 'fenetre_annulee' }).success).toBe(true);
    expect(corpsEtape.safeParse({ etape: 'fenetre_erreur', code: '2388386' }).success).toBe(true);
    expect(corpsEtape.safeParse({ etape: 'fenetre_quittee' }).success).toBe(true);
    expect(corpsEtape.safeParse({ etape: 'fenetre_non_ouverte', cause: 'sdk_bloque' }).success).toBe(true);
    expect(corpsEtape.safeParse({ etape: 'fenetre_non_ouverte', cause: 'autre' }).success).toBe(true);
    expect(corpsEtape.safeParse({ etape: 'page_retrouvee' }).success).toBe(true);
    for (const refus of [
      { etape: 'inconnue' }, {}, null, 'fenetre_bloquee',
      { etape: 'page_ouverte', telephone: '+33600000000' },
      { etape: 'fenetre_bloquee' },
      { etape: 'fenetre_annulee', ecran: 'écran libre' },
      { etape: 'fenetre_erreur', code: 'abc' },
      { etape: 'fenetre_quittee', depuis: 12 },
      { etape: 'page_retrouvee', depuis: 12 },
      { etape: 'fenetre_non_ouverte' },
      { etape: 'fenetre_non_ouverte', cause: 'le message du navigateur' },
      { etape: 'fenetre_ouverte', reprise: 'oui', coexistence: false, parLaLigne: false },
    ]) expect(corpsEtape.safeParse(refus).success, JSON.stringify(refus)).toBe(false);
  });

  it('chaque étape s’écrit au journal de l’espace, avec son détail et la marque du lien de Claude Code', async () => {
    const lignes: Array<{ action: string; detail: unknown }> = [];
    const alertes: string[] = [];
    const d: Pick<EmbeddedSignupRouteDeps, 'audit' | 'verrous' | 'alerter' | 'derniereEtapeFenetre'> = {
      audit: async (_t, _a, action, _c, detail) => { lignes.push({ action, detail }); },
      verrous: verrousEnMemoire(),
      alerter: async (texte) => { alertes.push(texte); return 'recue'; },
      derniereEtapeFenetre: async () => null,
    };
    await journaliserEtape(d, T, { auth: { userId: 'u1' } }, { etape: 'fenetre_erreur', code: '2388386' });
    await journaliserEtape(d, T, { auth: { userId: 'u1', viaLien: true } }, { etape: 'fenetre_annulee', ecran: 'PHONE_NUMBER_SETUP' });
    expect(lignes).toEqual([
      { action: 'numero.fenetre_erreur', detail: { code: '2388386' } },
      { action: 'numero.fenetre_annulee', detail: { ecran: 'PHONE_NUMBER_SETUP', via: 'lien_claude_code' } },
    ]);
    // Ni l'erreur nommée par Meta ni l'annulation ne sont une fenêtre sans retour : aucune alerte.
    expect(alertes).toEqual([]);
  });

  describe('🔴 la fenêtre restée sans issue (2026-12-21, azw1y0)', () => {
    const OUVERTE_LE = new Date('2026-12-20T14:38:24.046Z');
    function monter(derniere: { action: string; at: Date; agent?: string | null } | null | Error) {
      const lignes: Array<{ action: string; detail: unknown }> = [];
      const alertes: string[] = [];
      const d: Pick<EmbeddedSignupRouteDeps, 'audit' | 'verrous' | 'alerter' | 'derniereEtapeFenetre'> = {
        audit: async (_t, _a, action, _c, detail) => { lignes.push({ action, detail }); },
        verrous: verrousEnMemoire(),
        alerter: async (texte) => { alertes.push(texte); return 'recue'; },
        derniereEtapeFenetre: async () => { if (derniere instanceof Error) throw derniere; return derniere && { agent: null, ...derniere }; },
      };
      return { d, lignes, alertes };
    }
    const OUVERTURE = { etape: 'fenetre_ouverte', reprise: false, coexistence: true, parLaLigne: false } as const;

    it('une réouverture après une ouverture restée en dernier : la trace AVANT la nouvelle ouverture, puis l’alerte', async () => {
      const m = monter({
        action: 'numero.fenetre_ouverte', at: OUVERTE_LE,
        agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1',
      });
      await journaliserEtape(m.d, T, { auth: { userId: 'u1' } }, OUVERTURE);
      // L'appareil de la fenêtre abandonnée (l'iPhone), pas celui de la requête qui rouvre.
      expect(m.lignes).toEqual([
        { action: 'numero.fenetre_sans_issue', detail: { ouverteLe: OUVERTE_LE.toISOString(), appareil: 'iPhone · Safari' } },
        { action: 'numero.fenetre_ouverte', detail: { reprise: false, coexistence: true, parLaLigne: false } },
      ]);
      expect(m.alertes).toHaveLength(1);
      expect(m.alertes[0]).toContain('restée sans issue');
    });

    it('après une issue, ou sans fenêtre avant, ou une lecture en panne : l’ouverture seule, sans alerte', async () => {
      for (const derniere of [
        null,
        { action: 'numero.contact_perdu', at: OUVERTE_LE },
        { action: 'numero.fenetre_annulee', at: OUVERTE_LE },
        { action: 'numero.connecte', at: OUVERTE_LE },
        // Meta a annoncé que tout est fait chez elle : la fenêtre a abouti, elle n'est pas muette.
        { action: 'numero.fini_chez_meta', at: OUVERTE_LE },
        // nbgpp1 (2026-12-21) : trois clics en huit secondes, la fenêtre jamais ouverte ; ce n'est pas une fenêtre muette.
        { action: 'numero.fenetre_non_ouverte', at: OUVERTE_LE },
        new Error('base injoignable'),
      ]) {
        const m = monter(derniere);
        await journaliserEtape(m.d, T, { auth: { userId: 'u1' } }, OUVERTURE);
        expect(m.lignes.map((l) => l.action), String(derniere)).toEqual(['numero.fenetre_ouverte']);
        expect(m.alertes).toEqual([]);
      }
    });

    it('🔴 la page retrouvée avant la fin (2026-12-29) : écrite une fois, sans alerte, et la reprise n’alerte pas non plus', async () => {
      const m = monter({ action: 'numero.fenetre_ouverte', at: OUVERTE_LE });
      await journaliserEtape(m.d, T, { auth: { userId: 'u1', viaLien: true } }, { etape: 'page_retrouvee' });
      expect(m.lignes).toEqual([{ action: 'numero.page_retrouvee', detail: { via: 'lien_claude_code' } }]);
      expect(m.alertes).toEqual([]);
      // L'attente de l'IA la lit : c'est elle qui la réveille.
      expect(ACTIONS_SANS_RETOUR).toContain('numero.page_retrouvee');
      // Reprise depuis la page : la fenêtre d'avant n'est pas « restée sans issue ».
      const reprise = monter({ action: 'numero.page_retrouvee', at: OUVERTE_LE });
      await journaliserEtape(reprise.d, T, { auth: { userId: 'u1' } }, OUVERTURE);
      expect(reprise.lignes.map((l) => l.action)).toEqual(['numero.fenetre_ouverte']);
      expect(reprise.alertes).toEqual([]);
    });

    it('🔴 la page retrouvée ne dit rien quand la fenêtre a déjà rendu : reliée, fermée chez Meta, ou déjà dite', async () => {
      for (const derniere of [
        null, { action: 'numero.connecte', at: OUVERTE_LE }, { action: 'numero.fenetre_annulee', at: OUVERTE_LE },
        { action: 'numero.page_retrouvee', at: OUVERTE_LE }, { action: 'numero.fini_chez_meta', at: OUVERTE_LE }, new Error('base injoignable'),
      ]) {
        const m = monter(derniere);
        await journaliserEtape(m.d, T, { auth: { userId: 'u1' } }, { etape: 'page_retrouvee' });
        expect(m.lignes, String(derniere)).toEqual([]);
        expect(m.alertes).toEqual([]);
      }
    });

    it('seule l’ouverture regarde la fenêtre d’avant : une autre étape ne déduit rien', async () => {
      const m = monter({ action: 'numero.fenetre_ouverte', at: OUVERTE_LE });
      await journaliserEtape(m.d, T, { auth: { userId: 'u1' } }, { etape: 'page_ouverte' });
      expect(m.lignes.map((l) => l.action)).toEqual(['numero.page_ouverte']);
    });

    it('une fenêtre fermée avant la fin (le code QR) n’alerte pas Julien', async () => {
      const m = monter(null);
      await journaliserEtape(m.d, T, { auth: { userId: 'u1' } }, { etape: 'fenetre_annulee', ecran: 'WHATSAPP_BUSINESS_APP_ONBOARDING_QR_CODE' });
      expect(m.alertes).toEqual([]);
    });

    it('la fenêtre pas ouverte s’écrit avec sa cause, sans alerte, et clôt la fenêtre d’avant', async () => {
      const m = monter({ action: 'numero.fenetre_ouverte', at: OUVERTE_LE });
      await journaliserEtape(m.d, T, { auth: { userId: 'u1' } }, { etape: 'fenetre_non_ouverte', cause: 'sdk_bloque' });
      expect(m.lignes).toEqual([{ action: 'numero.fenetre_non_ouverte', detail: { cause: 'sdk_bloque' } }]);
      expect(m.alertes).toEqual([]);
      expect(ACTIONS_PARCOURS).toContain('numero.fenetre_non_ouverte');
      expect(ACTIONS_ECHEC).toContain('numero.fenetre_non_ouverte');
      expect(ETAPES_FENETRE).toContain('numero.fenetre_non_ouverte');
    });

    it('la nouvelle action est une étape du parcours, un échec, et une étape de fenêtre ; la page ouverte n’en est pas une', () => {
      expect(ACTIONS_PARCOURS).toContain('numero.fenetre_sans_issue');
      expect(ACTIONS_ECHEC).toContain('numero.fenetre_sans_issue');
      expect(ETAPES_FENETRE).toContain('numero.fenetre_sans_issue');
      expect(ETAPES_FENETRE).not.toContain('numero.page_ouverte' as never);
    });
  });

  it('l’écran de la fermeture se lit sur l’annonce de Meta, et seulement là', () => {
    const FB = 'https://www.facebook.com';
    const annonce = (data: unknown) => JSON.stringify({ type: 'WA_EMBEDDED_SIGNUP', event: 'CANCEL', data });
    expect(lireEcranDeFermetureEs(FB, annonce({ current_step: 'PHONE_NUMBER_SETUP' }))).toBe('PHONE_NUMBER_SETUP');
    expect(lireEcranDeFermetureEs(FB, annonce({ error_id: '2388386' }))).toBeNull();
    expect(lireEcranDeFermetureEs(FB, annonce({ current_step: '<script>' }))).toBeNull();
    expect(lireEcranDeFermetureEs('https://evilfacebook.com', annonce({ current_step: 'PHONE_NUMBER_SETUP' }))).toBeNull();
    expect(lireEcranDeFermetureEs(FB, 'pas du json')).toBeNull();
  });
});

describe('le passage et le regroupement', () => {
  it('🔴 le passage : Claude par le MCP, le lien par sa marque, la console par sa session, le reste au serveur', () => {
    expect(passageDe('mcp', { via: 'mcp' })).toBe('claude');
    expect(passageDe('console', { via: 'lien_claude_code' })).toBe('lien');
    expect(passageDe('console', {})).toBe('console');
    expect(passageDe('systeme', {})).toBe('autre');
    expect(passageDe(null, {})).toBe('autre');
  });

  it('🔴 les attentes de Claude qui se suivent sont regroupées, jamais par-dessus une autre étape', () => {
    const e = (at: string, action: string): EtapeParcours => ({ at, action, passage: 'claude', detail: {} });
    const frise = regrouper([
      e('1', 'mcp.start_whatsapp_connection'),
      e('2', 'mcp.watch_whatsapp_connection'), e('3', 'mcp.watch_whatsapp_connection'), e('4', 'mcp.watch_whatsapp_connection'),
      e('5', 'numero.contact_perdu'),
      e('6', 'mcp.watch_whatsapp_connection'),
      e('7', 'numero.connecte'),
    ]);
    // Les ouvertures de la page qui se suivent aussi (dix visites de l'Accueil sans ouvrir la fenêtre, l'espace AITZKA).
    expect(regrouper([e('1', 'numero.page_ouverte'), e('2', 'numero.page_ouverte'), e('3', 'numero.fenetre_ouverte')])
      .map((x) => [x.action, x.repetitions ?? 1])).toEqual([['numero.page_ouverte', 2], ['numero.fenetre_ouverte', 1]]);
    // Jamais par-dessus un changement d'appareil (azw1y0 : iPhone, puis l'ordinateur).
    expect(regrouper([
      { ...e('1', 'numero.page_ouverte'), appareil: 'iPhone · Safari' },
      { ...e('2', 'numero.page_ouverte'), appareil: 'Linux · Chrome' },
      { ...e('3', 'numero.page_ouverte'), appareil: 'Linux · Chrome' },
    ]).map((x) => [x.appareil, x.repetitions ?? 1])).toEqual([['iPhone · Safari', 1], ['Linux · Chrome', 2]]);
    expect(frise.map((x) => [x.action, x.repetitions ?? 1, x.jusqua ?? null])).toEqual([
      ['mcp.start_whatsapp_connection', 1, null],
      ['mcp.watch_whatsapp_connection', 3, '4'],
      ['numero.contact_perdu', 1, null],
      ['mcp.watch_whatsapp_connection', 1, null],
      ['numero.connecte', 1, null],
    ]);
  });
});

describe('l’appareil et la fenêtre restée sans réponse, dans la frise (2026-12-21)', () => {
  it('🔴 l’appareil en clair, sur les agents réels de l’espace azw1y0 et les cas courants', () => {
    expect(appareilDe('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1'))
      .toBe('iPhone · Safari');
    expect(appareilDe('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36'))
      .toBe('Linux (ou Android en version ordinateur) · Chrome');
    expect(appareilDe('Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36'))
      .toBe('Android · Samsung Internet');
    expect(appareilDe('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0'))
      .toBe('Windows · Edge');
    expect(appareilDe('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15'))
      .toBe('Mac · Safari');
    expect(appareilDe('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 [FBAN/FBIOS;FBAV/490.0.0]'))
      .toBe('iPhone · navigateur de Facebook ou Instagram');
    expect(appareilDe('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1'))
      .toBe('iPhone · Chrome');
    expect(appareilDe(null)).toBeNull();
    expect(appareilDe('')).toBeNull();
  });

  it('🔴 seule la DERNIÈRE fenêtre ouverte sans rien après, passé le délai, se lit restée sans réponse', () => {
    const t0 = Date.parse('2026-12-20T14:38:24Z');
    const e = (at: number, action: string): EtapeParcours => ({ at: new Date(at).toISOString(), action, passage: 'console', detail: {} });
    const marquees = (etapes: EtapeParcours[], maintenant: number) => marquerSansReponse(etapes, maintenant).map((x) => x.sansReponse === true);
    // azw1y0 : l'ouverture sur iPhone, puis une simple visite de la page, qui ne dit rien de la fenêtre.
    const frise = [e(t0 - 60_000, 'numero.fenetre_annulee'), e(t0, 'numero.fenetre_ouverte'), e(t0 + 90 * 60_000, 'numero.page_ouverte')];
    expect(marquees(frise, t0 + SANS_REPONSE_APRES_MS)).toEqual([false, true, false]);
    // Pas encore le délai.
    expect(marquees(frise, t0 + SANS_REPONSE_APRES_MS - 1)).toEqual([false, false, false]);
    // Une issue après l'ouverture : rien.
    expect(marquees([e(t0, 'numero.fenetre_ouverte'), e(t0 + 1000, 'numero.connecte')], t0 + 2 * SANS_REPONSE_APRES_MS)).toEqual([false, false]);
    expect(marquees([e(t0, 'numero.fenetre_ouverte'), e(t0 + 1000, 'numero.fini_chez_meta')], t0 + 2 * SANS_REPONSE_APRES_MS)).toEqual([false, false]);
    // Une ouverture plus ancienne suivie d'une autre ouverture : seule la dernière (le serveur a écrit l'autre).
    expect(marquees([e(t0, 'numero.fenetre_ouverte'), e(t0 + 1000, 'numero.fenetre_ouverte')], t0 + 2 * SANS_REPONSE_APRES_MS)).toEqual([false, true]);
    expect(marquerSansReponse([], t0)).toEqual([]);
  });
});

describe('la fin d’une fenêtre de Meta, dans la frise (2026-12-22)', () => {
  const t0 = Date.parse('2026-12-22T10:27:06Z');
  const e = (s: number, action: string, appareil = 'Windows · Chrome') => ({ at: new Date(t0 + s * 1000).toISOString(), action: `numero.${action}`, appareil });

  it('🔴 à une heure pile, c’est Meta qui a coupé ; avant ou après, la durée seule', () => {
    const fin = (s: number, action: string) => finsDeFenetre([e(0, 'fenetre_ouverte'), e(s, action)])[1];
    expect(fin(3608, 'contact_perdu')).toEqual({ minutes: 60, coupee: true });
    expect(fin(3604, 'fenetre_annulee')).toEqual({ minutes: 60, coupee: true });
    expect(fin(706, 'fenetre_annulee')).toEqual({ minutes: 12, coupee: false });
    expect(fin(4306, 'contact_perdu')).toEqual({ minutes: 72, coupee: false });
    expect(fin(3610, 'connecte')).toEqual({ minutes: 60, coupee: false });
  });

  it('🔴 l’annonce de Meta arrive pendant la fenêtre : elle ne la clôt pas, la connexion garde sa durée ; ce n’est pas un échec', () => {
    expect(finsDeFenetre([e(0, 'fenetre_ouverte'), e(260, 'fini_chez_meta'), e(300, 'connecte')])).toEqual([undefined, undefined, { minutes: 5, coupee: false }]);
    expect(finsDeFenetre([e(0, 'fenetre_ouverte'), e(260, 'fini_chez_meta'), e(300, 'fenetre_quittee')])[2]).toEqual({ minutes: 5, coupee: false });
    expect(ACTIONS_PARCOURS).toContain('numero.fini_chez_meta');
    expect(ACTIONS_ECHEC).not.toContain('numero.fini_chez_meta' as never);
  });

  it('🔴 la page retrouvée non plus : ni une fin, ni un échec, ni de quoi presser l’e-mail d’aide', () => {
    expect(finsDeFenetre([e(0, 'fenetre_ouverte'), e(120, 'page_retrouvee'), e(300, 'connecte')])).toEqual([undefined, undefined, { minutes: 5, coupee: false }]);
    expect(ACTIONS_PARCOURS).toContain('numero.page_retrouvee');
    expect(ACTIONS_ECHEC).not.toContain('numero.page_retrouvee' as never);
    expect(ECHECS_DITS).not.toContain('numero.page_retrouvee' as never);
  });

  it('🔴 le téléphone laissé ouvert puis fermé n’est pas un essai de plus', () => {
    const tel = 'Linux (ou Android en version ordinateur) · Chrome';
    const frise = [
      e(0, 'fenetre_ouverte', tel), e(707, 'fenetre_sans_issue'), e(708, 'fenetre_ouverte'), e(1429, 'fenetre_annulee'),
      e(1433, 'fenetre_ouverte'), e(2139, 'fenetre_annulee'), e(3140, 'fenetre_quittee', tel),
    ];
    expect(finsDeFenetre(frise)).toEqual([
      undefined, undefined, undefined, { minutes: 12, coupee: false }, undefined, { minutes: 12, coupee: false }, 'ancien_onglet',
    ]);
    // Pendant qu'une fenêtre est ouverte sur l'ordinateur : l'ancien onglet ne la clôt pas.
    expect(finsDeFenetre([e(0, 'fenetre_ouverte'), e(60, 'fenetre_quittee', tel), e(300, 'connecte')]))
      .toEqual([undefined, 'ancien_onglet', { minutes: 5, coupee: false }]);
    // Finie par un échec du serveur : la page fermée ensuite n'en reçoit pas la durée.
    expect(finsDeFenetre([e(0, 'fenetre_ouverte'), e(200, 'connexion_echouee'), e(900, 'fenetre_quittee')])[2]).toBe('ancien_onglet');
    // La page de la fenêtre en cours, elle, se quitte pour de bon.
    expect(finsDeFenetre([e(0, 'fenetre_ouverte'), e(120, 'fenetre_quittee')])[1]).toEqual({ minutes: 2, coupee: false });
  });
});

describe('GET /ops/parcours-connexion', () => {
  const acces = accesOps();
  const ops: Record<string, string> = {};
  beforeAll(async () => {
    const s = buildServer({ queue: new FakeQueue(), auth: acces.auth });
    ops.authorization = `Bearer ${await acces.jeton(s)}`;
    await s.close();
  });
  const ESPACE: EspaceParcours = {
    tenantId: T, nom: 'p1xel', debutLe: '2026-12-15T18:08:10.000Z', dernierLe: '2026-12-15T18:22:49.000Z',
    derniere: 'numero.connecte', connecteLe: '2026-12-15T18:22:49.000Z', echecs: 1, passages: ['console'],
  };
  function monter() {
    const demandes: Array<JoursParcours | string> = [];
    const deps: OpsParcoursDeps = {
      lecteur: {
        espaces: async (jours) => { demandes.push(jours); return { espaces: [ESPACE], tronquee: false }; },
        frise: async (tenantId) => { demandes.push(tenantId); return { etapes: [], tronquee: false }; },
      },
    };
    return { server: buildServer({ queue: new FakeQueue(), auth: acces.auth, opsParcours: deps }), demandes };
  }

  it('🔴 sans session d’exploitation, ni la liste ni la frise ; le lecteur n’est pas appelé', async () => {
    const { server, demandes } = monter();
    expect((await server.inject({ method: 'GET', url: '/ops/parcours-connexion' })).statusCode).toBe(401);
    expect((await server.inject({ method: 'GET', url: `/ops/parcours-connexion/${T}` })).statusCode).toBe(401);
    // Une session d'espace n'ouvre pas /ops.
    const espace = await signSession({ userId: 'u1', tenantId: T, role: 'admin' }, acces.auth.secret);
    expect((await server.inject({ method: 'GET', url: '/ops/parcours-connexion', headers: { authorization: `Bearer ${espace}` } })).statusCode).toBe(401);
    expect(demandes).toEqual([]);
    await server.close();
  });

  it('la liste sur 7 jours par défaut, la fenêtre demandée sinon ; une fenêtre hors liste en 400', async () => {
    const { server, demandes } = monter();
    const r = await server.inject({ method: 'GET', url: '/ops/parcours-connexion', headers: ops });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ espaces: [ESPACE], tronquee: false });
    expect((await server.inject({ method: 'GET', url: '/ops/parcours-connexion?jours=30', headers: ops })).statusCode).toBe(200);
    for (const q of ['jours=90', 'jours=abc', 'jours=']) {
      expect((await server.inject({ method: 'GET', url: `/ops/parcours-connexion?${q}`, headers: ops })).statusCode, q).toBe(400);
    }
    expect(demandes).toEqual([7, 30]);
    await server.close();
  });

  it('la frise d’un espace ; un identifiant qui n’en est pas un en 400, sans lecture', async () => {
    const { server, demandes } = monter();
    expect((await server.inject({ method: 'GET', url: `/ops/parcours-connexion/${T}`, headers: ops })).statusCode).toBe(200);
    expect((await server.inject({ method: 'GET', url: '/ops/parcours-connexion/pas-un-uuid', headers: ops })).statusCode).toBe(400);
    expect(demandes).toEqual([T]);
    await server.close();
  });

  it('sans lecteur, les routes n’existent pas', async () => {
    const server = buildServer({ queue: new FakeQueue(), auth: acces.auth });
    expect((await server.inject({ method: 'GET', url: '/ops/parcours-connexion', headers: ops })).statusCode).toBe(404);
    await server.close();
  });
});
