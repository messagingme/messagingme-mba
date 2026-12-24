import { describe, expect, it, vi } from 'vitest';
import {
  activerNumero,
  connecterNumero,
  EVENEMENT_COEXISTENCE,
  type DepsActivationNumero,
  type DepsConnexionNumero,
  type MetaInscriptionDep,
  type TraceConnexionNumero,
} from '../src/account/connexion-numero';

describe('connexion du numéro possédée par account', () => {
  it('tient l’ordre complet jusqu’à la trace puis au crédit', async () => {
    const appels: string[] = [];
    let pinConserve: string | null = null;
    const deps: DepsConnexionNumero = {
      fournisseurDeLEspace: async () => { appels.push('fournisseur'); return null; },
      numeroDuTenant: async () => { throw new Error('inutile quand les identifiants sont annoncés'); },
      meta: {
        exchangeCode: async () => { appels.push('echange'); return 'jeton'; },
        verifyWaba: async () => { appels.push('preuve'); },
        wabasForToken: async () => { throw new Error('inutile'); },
        listPhones: async () => { throw new Error('inutile'); },
        getPhone: async () => {
          appels.push('numero');
          return {
            displayPhoneNumber: '+33600000000', verifiedName: 'Maison',
            status: 'PENDING', codeVerificationStatus: 'VERIFIED',
          };
        },
        surApplication: async () => { appels.push('application'); return false; },
        subscribeApp: async () => { appels.push('webhooks'); },
        register: async (_numero, _jeton, pin) => { appels.push('register'); pinConserve = pin; },
      },
      inscriptions: {
        linkTenant: async (input) => { appels.push('rattachement'); return input.coexistence === true; },
        lierCompteSansNumero: async () => { throw new Error('inutile'); },
      },
      saveCredentials: async (_waba, _tenant, _jeton, pin) => {
        appels.push('identifiants');
        expect(pin).toBe(pinConserve);
      },
      offrirCredit: async () => { appels.push('credit'); },
      // Hors coexistence, l'appareil lié par QR code n'est jamais retiré : l'ordre attendu le dit.
      retirerCompteApplication: async () => { appels.push('retrait'); return 'aucun'; },
      leverCoupure: async () => { appels.push('lever'); return false; },
      noterHistorique: async () => { appels.push('historique'); },
      comptesDAutresEspaces: async () => new Set<string>(),
    numeroCoupe: async () => null,
    };
    const traces: TraceConnexionNumero[] = [];

    const r = await connecterNumero(deps, {
      tenantId: 't1', code: 'code', wabaId: 'w1', phoneNumberId: 'p1',
    }, async (trace) => { appels.push('trace'); traces.push(trace); });

    expect(r).toMatchObject({ ok: true, connected: true, wabaId: 'w1', phoneNumberId: 'p1', coexistence: false });
    expect(pinConserve).toMatch(/^\d{6}$/);
    // La levée d'une coupure de coexistence suit le jeton neuf, à toute connexion (sans coupure, elle n'écrit rien).
    expect(appels).toEqual([
      'fournisseur', 'echange', 'preuve', 'numero', 'application', 'rattachement', 'webhooks', 'register', 'identifiants', 'lever', 'trace', 'credit',
    ]);
    expect(traces).toEqual([{ action: 'numero.connecte', wabaId: 'w1', phoneNumberId: 'p1', avertissements: 0, coexistence: false }]);
  });

  it('active après la vérification et sert le crédit avant le register', async () => {
    const appels: string[] = [];
    let pinMeta = '';
    const deps: DepsActivationNumero = {
      numeroDuTenant: async () => { appels.push('numero'); return 'p1'; },
      enCoexistence: async () => { appels.push('coexistence'); return false; },
      etatNumero: async () => { appels.push('etat'); return { status: 'PENDING', codeVerificationStatus: 'NOT_VERIFIED' }; },
      verifierCode: async () => { appels.push('verification'); },
      offrirCredit: async () => { appels.push('credit'); },
      enregistrerNumero: async (_tenant, _numero, pin) => { appels.push('register'); pinMeta = pin; },
      sauverPin: async (_tenant, pin) => { appels.push('pin'); expect(pin).toBe(pinMeta); },
    };

    const r = await activerNumero(deps, { tenantId: 't1', code: '123456' }, async (trace) => {
      appels.push('trace');
      expect(trace).toEqual({ action: 'numero.active', phoneNumberId: 'p1', verificationFaite: true });
    });

    expect(r).toEqual({ ok: true, actif: true, deja: false });
    // La coexistence se lit avant Meta : un numéro en coexistence n'a rien à activer (`tests/numero-activation.test.ts`).
    expect(appels).toEqual(['numero', 'coexistence', 'etat', 'verification', 'credit', 'register', 'pin', 'trace']);
  });
});

/**
 * LA COEXISTENCE (plan `docs/superpowers/plans/2026-10-24-coexistence.md`, tâche 2) : le numéro reste dans l'application
 * WhatsApp Business et passe aussi sur l'API Cloud. 🔴 Jamais `/register` sur un tel numéro (l'application l'a déjà
 * enregistré), et un espace relié par QR code ne garde pas deux filières vivantes : son appareil lié se retire.
 */
describe('connexion en coexistence', () => {
  /** Un numéro vérifié qui n'est pas encore `CONNECTED` : hors coexistence, le parcours ordinaire l'enregistre. */
  const PHONE: Awaited<ReturnType<MetaInscriptionDep['getPhone']>> = {
    displayPhoneNumber: '+44 1555 479304', verifiedName: 'Maison', status: 'PENDING', codeVerificationStatus: 'VERIFIED',
  };

  /** `surApplication` : ce que Meta dit du numéro ; absent, il le dit dans l'application (le cas réel d'une coexistence). */
  function monter(o: {
    surApplication?: boolean | null;
    retrait?: () => Promise<'retire' | 'aucun' | 'echec'>;
    lever?: () => Promise<boolean>;
    historique?: () => Promise<void>;
    abonnement?: () => Promise<void>;
    phone?: typeof PHONE;
    /** La coexistence déjà en base pour ce numéro : ce que le rattachement garde quand personne ne sait (`null`). */
    enBase?: boolean;
    /** Le numéro de l'espace dont Meta avait coupé la coexistence. */
    coupe?: { id: string; affiche: string | null };
    /** Les comptes que le jeton ouvre et leurs numéros, quand la fenêtre n'annonce rien. */
    comptes?: Record<string, Array<{ id: string; displayPhoneNumber: string }>>;
  } = {}) {
    const appels: string[] = [];
    const lies: Array<{ coexistence: boolean | null }> = [];
    const pins: Array<string | null> = [];
    const deps: DepsConnexionNumero = {
      fournisseurDeLEspace: async () => null,
      numeroDuTenant: async () => { if (o.coupe) return o.coupe.id; throw new Error('inutile quand les identifiants sont annoncés'); },
      meta: {
        exchangeCode: async () => 'jeton',
        verifyWaba: async () => {},
        wabasForToken: async () => { if (o.comptes) return Object.keys(o.comptes); throw new Error('inutile'); },
        listPhones: async (waba) => { if (o.comptes) return o.comptes[waba]!; throw new Error('inutile'); },
        getPhone: async () => { appels.push('numero'); return o.phone ?? PHONE; },
        surApplication: async () => { appels.push('application'); return o.surApplication === undefined ? true : o.surApplication; },
        subscribeApp: async () => { appels.push('webhooks'); await o.abonnement?.(); },
        register: async () => { appels.push('register'); },
      },
      inscriptions: {
        linkTenant: async (input) => { appels.push('rattachement'); lies.push({ coexistence: input.coexistence }); return input.coexistence ?? o.enBase ?? false; },
        lierCompteSansNumero: async () => { throw new Error('inutile'); },
      },
      saveCredentials: async (_waba, _tenant, _jeton, pin) => { appels.push('identifiants'); pins.push(pin); },
      offrirCredit: async () => { appels.push('credit'); },
      retirerCompteApplication: async () => { appels.push('retrait'); return o.retrait ? o.retrait() : 'retire'; },
      leverCoupure: async () => { appels.push('lever'); return o.lever ? o.lever() : false; },
      noterHistorique: async (t, n) => { appels.push(`historique:${t}:${n}`); await o.historique?.(); },
      comptesDAutresEspaces: async () => new Set<string>(),
    numeroCoupe: async () => o.coupe ?? null,
    };
    const traces: TraceConnexionNumero[] = [];
    const connecter = (evenement?: string, historique?: boolean) => connecterNumero(deps, {
      tenantId: 't1', code: 'code', wabaId: 'w1', phoneNumberId: 'p1', ...(evenement !== undefined ? { evenement } : {}), historique,
    }, async (trace) => { appels.push('trace'); traces.push(trace); });
    const connecterSansAnnonce = () => connecterNumero(deps, { tenantId: 't1', code: 'code' }, async (trace) => { traces.push(trace); });
    return { connecter, connecterSansAnnonce, appels, lies, pins, traces };
  }

  it('🔴 le numéro coupé revient sous un autre identifiant : relié, l’ancien au journal, le client prévenu', async () => {
    const m = monter({ coupe: { id: 'p-ancien', affiche: '+441555479304' } });
    const r = await m.connecter(EVENEMENT_COEXISTENCE);
    expect(r).toMatchObject({ ok: true, connected: true, phoneNumberId: 'p1', warnings: [expect.stringContaining('nouveau compte WhatsApp')] });
    expect(m.traces).toEqual([{ action: 'numero.connecte', wabaId: 'w1', phoneNumberId: 'p1', avertissements: 1, coexistence: true, ancienNumero: 'p-ancien' }]);
    // Le même identifiant qu'avant : rien à signaler.
    expect(await monter({ coupe: { id: 'p1', affiche: '+441555479304' } }).connecter(EVENEMENT_COEXISTENCE)).toMatchObject({ ok: true, warnings: [] });
  });

  it('🔴 fenêtre muette, plusieurs comptes et plusieurs numéros : le numéro coupé se reconnaît à son affichage', async () => {
    const comptes = {
      autre: [{ id: 'x', displayPhoneNumber: '+44 1555 000000' }],
      neuf: [{ id: 'y', displayPhoneNumber: '+44 1555 111111' }, { id: 'p-neuf', displayPhoneNumber: '+44 1555 479304' }],
    };
    expect(await monter({ comptes, coupe: { id: 'p-ancien', affiche: '+441555479304' } }).connecterSansAnnonce())
      .toMatchObject({ ok: true, wabaId: 'neuf', phoneNumberId: 'p-neuf' });
    // L'ancien compte liste encore le numéro : le nouveau prime.
    const lesDeux = { ancien: [{ id: 'p-ancien', displayPhoneNumber: '+44 1555 479304' }], ...comptes };
    expect(await monter({ comptes: lesDeux, coupe: { id: 'p-ancien', affiche: '+441555479304' } }).connecterSansAnnonce())
      .toMatchObject({ ok: true, wabaId: 'neuf', phoneNumberId: 'p-neuf' });
    expect(await monter({ comptes, coupe: { id: 'p-ancien', affiche: null } }).connecterSansAnnonce())
      .toMatchObject({ ok: false, cause: 'plusieurs_comptes' });
  });

  it('🔴 coexistence annoncée par la fenêtre : aucun register, aucun PIN, rattachée en coexistence, crédit offert', async () => {
    const m = monter();
    const r = await m.connecter(EVENEMENT_COEXISTENCE);
    expect(r).toEqual({
      ok: true, connected: true, wabaId: 'w1', phoneNumberId: 'p1', displayPhoneNumber: '+44 1555 479304',
      aActiver: false, coexistence: true, warnings: [],
    });
    expect(m.appels).not.toContain('register');
    // Meta est interrogé quand même, une fois : seul son signal ouvre le crédit (jamais l'événement, que le navigateur envoie).
    expect(m.appels.filter((a) => a === 'application')).toHaveLength(1);
    expect(m.lies).toEqual([{ coexistence: true }]);
    expect(m.pins).toEqual([null]);
    expect(m.appels).toContain('credit');
    expect(m.traces).toEqual([{ action: 'numero.connecte', wabaId: 'w1', phoneNumberId: 'p1', avertissements: 0, coexistence: true }]);
  });

  it('🔴 sans le Oui du client, l’import de l’historique n’est jamais noté', async () => {
    for (const reponse of [undefined, false]) {
      const m = monter();
      expect(await m.connecter(EVENEMENT_COEXISTENCE, reponse)).toMatchObject({ ok: true, coexistence: true });
      expect(m.appels.filter((a) => a.startsWith('historique'))).toEqual([]);
    }
  });

  it('🔴 l’import de l’historique se note après le jeton neuf, que la fenêtre ait annoncé la coexistence ou que Meta la dise', async () => {
    const m = monter();
    await m.connecter(EVENEMENT_COEXISTENCE, true);
    expect(m.appels.filter((a) => a.startsWith('historique'))).toEqual(['historique:t1:p1']);
    expect(m.appels.indexOf('historique:t1:p1')).toBeGreaterThan(m.appels.indexOf('identifiants'));
    // Le message de la fenêtre s'est perdu en route : le Oui du client, lui, est arrivé.
    const muette = monter({ surApplication: true });
    expect(await muette.connecter(undefined, true)).toMatchObject({ coexistence: true, warnings: [] });
    expect(muette.appels).toContain('historique:t1:p1');
    // Hors coexistence, Meta n'a rien à donner : rien n'est noté, et le client le lit.
    const apiSeule = monter({ surApplication: false });
    expect(await apiSeule.connecter('FINISH', true)).toMatchObject({ warnings: [expect.stringContaining('ne pourront pas être reprises')] });
    expect(apiSeule.appels).not.toContain('historique:t1:p1');
  });

  it('🔴 abonnement aux webhooks raté : l’import n’est pas noté, la demande unique partirait sans que rien n’arrive', async () => {
    const m = monter({ abonnement: async () => { throw new Error('non'); } });
    expect(await m.connecter(EVENEMENT_COEXISTENCE, true)).toMatchObject({
      ok: true, warnings: [expect.stringContaining('abonnement webhooks'), expect.stringContaining('ne pourront pas être reprises')],
    });
    expect(m.appels).not.toContain('historique:t1:p1');
  });

  it('🔴 une panne de l’import ne défait pas la connexion, et le client le lit', async () => {
    const m = monter({ historique: async () => { throw new Error('base coupée'); } });
    expect(await m.connecter(EVENEMENT_COEXISTENCE, true)).toMatchObject({ ok: true, connected: true, warnings: [expect.stringContaining('ne pourront pas être reprises')] });
    expect(m.appels).toContain('historique:t1:p1');
    expect(m.appels).toContain('credit');
  });

  it('🔴 coexistence lue chez Meta sans l’événement (un parcours rejoué n’annonce rien) : la même issue', async () => {
    const m = monter({ surApplication: true });
    const r = await m.connecter('FINISH');
    expect(r).toMatchObject({ ok: true, connected: true, aActiver: false, coexistence: true, warnings: [] });
    expect(m.appels.indexOf('application')).toBeGreaterThan(m.appels.indexOf('numero'));
    expect(m.appels).not.toContain('register');
    expect(m.lies).toEqual([{ coexistence: true }]);
    expect(m.pins).toEqual([null]);
    expect(m.appels).toContain('credit');
  });

  it('🔴 l’événement seul, Meta contraire ou muet, sur un numéro NOT_VERIFIED : ni register, ni « à activer », et AUCUN crédit', async () => {
    // L'événement est une chaîne que le navigateur envoie librement à la route : il saute /register et retire l'appareil lié
    // (des effets qui ne touchent que l'espace du demandeur), il n'ouvre jamais le crédit. Sinon la fenêtre ordinaire, un
    // numéro laissé NOT_VERIFIED et un corps qui annonce la coexistence récolteraient l'offre fermée le 2026-09-29.
    const avertis = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      for (const surApplication of [false, null] as const) {
        for (const codeVerificationStatus of ['NOT_VERIFIED', null] as const) {
          const cas = `is_on_biz_app ${String(surApplication)}, ${String(codeVerificationStatus)}`;
          const m = monter({ surApplication, phone: { ...PHONE, codeVerificationStatus } });
          expect(await m.connecter(EVENEMENT_COEXISTENCE), cas).toMatchObject({ ok: true, aActiver: false, coexistence: true });
          // Meta est toujours interrogé, et rien de ce qu'il dit n'autorise l'offre.
          expect(m.appels, cas).toContain('application');
          expect(m.appels, cas).not.toContain('register');
          expect(m.appels, cas).not.toContain('credit');
        }
      }
      // Le désaccord entre la fenêtre et Meta est journalisé.
      expect(avertis.mock.calls.flat().join(' ')).toContain('Meta rend is_on_biz_app faux');
    } finally {
      avertis.mockRestore();
    }
  });

  it('🔴 l’événement et Meta d’accord (is_on_biz_app vrai), sur un numéro NOT_VERIFIED : le crédit est offert', async () => {
    const m = monter({ surApplication: true, phone: { ...PHONE, codeVerificationStatus: 'NOT_VERIFIED' } });
    expect(await m.connecter(EVENEMENT_COEXISTENCE)).toMatchObject({ ok: true, aActiver: false, coexistence: true, warnings: [] });
    expect(m.appels).not.toContain('register');
    expect(m.appels).toContain('credit');
  });

  it('🔴 surApplication en échec (null) sur un numéro neuf : le parcours ordinaire (un register, hors coexistence)', async () => {
    const m = monter({ surApplication: null });
    const r = await m.connecter();
    expect(r).toMatchObject({ ok: true, connected: true, coexistence: false });
    expect(m.appels.filter((a) => a === 'register')).toHaveLength(1);
    // Personne ne sait : le rattachement reçoit `null` et garde la valeur en base (ici, aucune : un numéro neuf).
    expect(m.lies).toEqual([{ coexistence: null }]);
    expect(m.pins[0]).toMatch(/^\d{6}$/);
    expect(m.appels).not.toContain('retrait');
  });

  it('🔴 « Renouveler la connexion Meta » d’un numéro EN coexistence, Meta muet : la coexistence est gardée, aucun register', async () => {
    const m = monter({ surApplication: null, enBase: true, phone: { ...PHONE, status: 'PENDING' } });
    const r = await m.connecter('FINISH');
    expect(m.lies).toEqual([{ coexistence: null }]);
    expect(r).toMatchObject({ ok: true, connected: true, aActiver: false, coexistence: true });
    expect(m.appels).not.toContain('register');
    expect(m.pins).toEqual([null]);
    // Meta qui DÉMENT (faux, sans l'événement) l'en sort toujours : le numéro a quitté l'application.
    const sorti = monter({ surApplication: false, enBase: true });
    await sorti.connecter('FINISH');
    expect(sorti.lies).toEqual([{ coexistence: false }]);
  });

  it('🔴 espace relié par QR code : l’appareil lié se retire APRÈS le rattachement, et seulement en coexistence', async () => {
    const m = monter();
    await m.connecter(EVENEMENT_COEXISTENCE);
    expect(m.appels.indexOf('retrait')).toBeGreaterThan(m.appels.indexOf('rattachement'));
    // Le parcours ordinaire ne retire jamais rien.
    const ordinaire = monter({ surApplication: false });
    await ordinaire.connecter('FINISH');
    expect(ordinaire.appels).not.toContain('retrait');
  });

  it('🔴 numéro coupé reconnecté (tâche 6) : la coupure se lève APRÈS le jeton neuf, en coexistence ET en numéro API seul', async () => {
    const m = monter({ lever: async () => true });
    await m.connecter(EVENEMENT_COEXISTENCE);
    expect(m.appels.indexOf('lever')).toBeGreaterThan(m.appels.indexOf('identifiants'));
    // Relecture du 2026-12-15 : reconnecté sans l'application, il serait sinon resté délié pour toujours.
    const ordinaire = monter({ surApplication: false, lever: async () => true });
    await ordinaire.connecter('FINISH');
    expect(ordinaire.appels.indexOf('lever')).toBeGreaterThan(ordinaire.appels.indexOf('identifiants'));
  });

  it('🔴 la levée en panne : la connexion reste un succès, et l’avertissement dit que le numéro reste délié', async () => {
    const erreurs = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const panne = monter({ lever: async () => { throw new Error('base indisponible'); } });
      const r = await panne.connecter(EVENEMENT_COEXISTENCE);
      expect(r).toMatchObject({ ok: true, connected: true, coexistence: true });
      expect((r as { warnings: string[] }).warnings.join(' ')).toMatch(/il reste délié/);
      expect(panne.appels).toContain('credit');
    } finally {
      erreurs.mockRestore();
    }
  });

  it('🔴 le retrait en échec : l’issue reste un succès, avec l’avertissement, jamais un refus', async () => {
    const avertissement = 'L’appareil lié par QR code n’a pas pu être retiré de notre côté : WhatsApp l’a déjà délié, et l’espace passe par l’API.';
    const echec = monter({ retrait: async () => 'echec' });
    expect(await echec.connecter(EVENEMENT_COEXISTENCE)).toMatchObject({ ok: true, connected: true, coexistence: true, warnings: [avertissement] });
    // Une panne qui lève (la base) vaut un échec : le rattachement est fait, il ne se défait pas.
    const erreurs = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const panne = monter({ retrait: async () => { throw new Error('base indisponible'); } });
      expect(await panne.connecter(EVENEMENT_COEXISTENCE)).toMatchObject({ ok: true, connected: true, coexistence: true, warnings: [avertissement] });
      expect(panne.appels).toContain('credit');
    } finally {
      erreurs.mockRestore();
    }
    // Rien à retirer (aucun compte, ou déjà retiré) : rien à dire.
    const aucun = monter({ retrait: async () => 'aucun' });
    expect(await aucun.connecter(EVENEMENT_COEXISTENCE)).toMatchObject({ ok: true, warnings: [] });
  });
});
