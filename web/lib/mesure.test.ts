import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * L'ACCORD DU VISITEUR SUR LES PAGES D'ENTRÉE, ET LES ÉTAPES MESURÉES. Le module lit l'arrivée une fois au chargement : chaque
 * cas le recharge avec son faux navigateur.
 */
const VITRINE = 'https://app.messagingme.fr/';

function navigateur(o: { recherche?: string; precedente?: string; garde?: unknown; cookies?: string; stockageRefuse?: boolean } = {}) {
  const local = new Map<string, string>();
  const session = new Map<string, string>();
  if (o.garde !== undefined) local.set('mm-consentement', JSON.stringify(o.garde));
  const ecrits: string[] = [];
  const messages: unknown[] = [];
  const refuse = (): never => { throw new Error('SecurityError'); };
  vi.stubGlobal('window', {
    location: { search: o.recherche ?? '', pathname: '/signup', origin: 'https://console.messagingme.app', hostname: 'console.messagingme.app' },
    localStorage: o.stockageRefuse ? { getItem: refuse, setItem: refuse } : { getItem: (k: string) => local.get(k) ?? null, setItem: (k: string, v: string) => { local.set(k, v); } },
    sessionStorage: { getItem: (k: string) => session.get(k) ?? null, setItem: (k: string, v: string) => { session.set(k, v); } },
    dispatchEvent: () => true,
  });
  vi.stubGlobal('document', {
    referrer: o.precedente ?? '',
    get cookie() { return o.cookies ?? ''; },
    set cookie(v: string) { ecrits.push(v); },
    querySelector: () => ({ contentWindow: { postMessage: (m: unknown) => { messages.push(m); } } }),
  });
  return { local, session, ecrits, messages, garde: () => JSON.parse(local.get('mm-consentement') ?? 'null') as Record<string, unknown> | null };
}

const charger = async () => { vi.resetModules(); return import('./mesure'); };
const recent = (): string => new Date(Date.now() - 1000).toISOString();

beforeEach(() => { vi.resetModules(); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('choixCourant', () => {
  it('🔴 sans réponse : aucun choix, donc rien ne part', async () => {
    navigateur();
    const m = await charger();
    expect(m.choixCourant()).toBeNull();
    expect(m.accordDuCompte()).toBeUndefined();
  });

  it('l’accord reçu de la vitrine vaut ici et se garde', async () => {
    const n = navigateur({ recherche: '?accord=mp', precedente: VITRINE });
    const m = await charger();
    expect(m.choixCourant()).toEqual({ mesure: true, pub: true });
    expect(n.garde()).toMatchObject({ mesure: true, pub: true, v: 2 });
  });

  it('🔴 le même accord écrit par un autre site ne vaut rien et ne se garde pas', async () => {
    const n = navigateur({ recherche: '?accord=mp', precedente: 'https://exemple.fr/' });
    const m = await charger();
    expect(m.choixCourant()).toBeNull();
    expect(n.garde()).toBeNull();
  });

  it('🔴 un choix fait ici prime sur celui de la vitrine', async () => {
    navigateur({ recherche: '?accord=mp', precedente: VITRINE, garde: { mesure: false, pub: false, le: recent() } });
    expect((await charger()).choixCourant()).toEqual({ mesure: false, pub: false });
  });

  it('🔴 un accord retiré sur la vitrine l’est aussi ici, usage par usage, cookies compris', async () => {
    const n = navigateur({ recherche: '?accord=0', precedente: VITRINE, garde: { mesure: true, pub: true, le: recent() }, cookies: '_fbp=1; _ga=2' });
    const m = await charger();
    expect(m.choixCourant()).toEqual({ mesure: false, pub: false });
    expect(m.accordDuCompte()).toBeUndefined();
    expect(n.garde()).toMatchObject({ mesure: false, pub: false });
    expect(n.ecrits).toEqual(expect.arrayContaining(['_fbp=; Max-Age=0; path=/', '_ga=; Max-Age=0; path=/']));

    navigateur({ recherche: '?accord=m', precedente: VITRINE, garde: { mesure: true, pub: true, le: recent() } });
    expect((await charger()).choixCourant()).toEqual({ mesure: true, pub: false });
  });

  it('un choix fait sur la page après l’arrivée prime sur celui de la vitrine', async () => {
    navigateur({ recherche: '?accord=0', precedente: VITRINE });
    const m = await charger();
    expect(m.choixCourant()).toBeNull();
    m.ecrireChoix({ mesure: true, pub: true });
    expect(m.choixCourant()).toEqual({ mesure: true, pub: true });
  });

  it('un refus sur la vitrine n’est pas gardé', async () => {
    const n = navigateur({ recherche: '?accord=0', precedente: VITRINE });
    expect((await charger()).choixCourant()).toBeNull();
    expect(n.garde()).toBeNull();
  });

  it('un choix de plus de six mois, ou illisible, ne vaut plus', async () => {
    navigateur();
    const { lireChoix } = await charger();
    const vieux = new Date(Date.now() - 184 * 86_400_000).toISOString();
    for (const c of [{ mesure: true, pub: true, le: vieux }, { mesure: 'oui', pub: true, le: recent() }, { mesure: true, pub: true }, { mesure: true, pub: true, le: 'hier' }]) {
      expect(lireChoix(JSON.stringify(c)), JSON.stringify(c)).toBeNull();
    }
    expect(lireChoix('{')).toBeNull();
    expect(lireChoix(JSON.stringify({ mesure: true, pub: false, le: recent() }))).toEqual({ mesure: true, pub: false });
  });

  it('stockage refusé : le choix de cette page vaut quand même', async () => {
    navigateur({ stockageRefuse: true });
    const m = await charger();
    m.ecrireChoix({ mesure: true, pub: false });
    expect(m.choixCourant()).toEqual({ mesure: true, pub: false });
  });
});

describe('ecrireChoix', () => {
  it('un usage retiré efface ses cookies, et eux seuls', async () => {
    const n = navigateur({ cookies: '_ga=1; _ga_ABC=2; _fbp=3; _fbc=4; autre=5' });
    const m = await charger();
    m.ecrireChoix({ mesure: true, pub: false });
    expect(n.ecrits).toContain('_fbp=; Max-Age=0; path=/; domain=.messagingme.app');
    expect(n.ecrits.some((c) => c.startsWith('_ga') || c.startsWith('autre'))).toBe(false);
    m.ecrireChoix({ mesure: false, pub: true });
    expect(n.ecrits).toContain('_ga_ABC=; Max-Age=0; path=/; domain=.messagingme.app');
  });
});

describe('accepterEnEntrant : le clic qui crée l’espace vaut accord', () => {
  it('sans réponse, il accepte les deux usages, et l’accord part avec le compte', async () => {
    const n = navigateur();
    const m = await charger();
    m.accepterEnEntrant();
    expect(m.choixCourant()).toEqual({ mesure: true, pub: true });
    expect(n.garde()).toMatchObject({ mesure: true, pub: true });
    expect(m.accordDuCompte()).toEqual({ accord: true, banniere: true });
  });

  it('🔴 le dernier geste compte : la création l’emporte sur un refus d’avant, d’ici ou de la vitrine', async () => {
    for (const o of [
      { garde: { mesure: false, pub: false, le: recent() } },
      { recherche: '?accord=0', precedente: VITRINE },
      { recherche: '?accord=m', precedente: VITRINE },
    ]) {
      const n = navigateur(o);
      const m = await charger();
      expect(m.accordDuCompte(), JSON.stringify(o)).toBeUndefined();
      m.accepterEnEntrant();
      expect(m.accordDuCompte(), JSON.stringify(o)).toEqual({ accord: true, banniere: true });
      expect(n.garde(), JSON.stringify(o)).toMatchObject({ mesure: true, pub: true });
    }
  });

  it('🔴 un retrait fait après la création reste respecté', async () => {
    navigateur({ recherche: '?accord=0', precedente: VITRINE });
    const m = await charger();
    m.accepterEnEntrant();
    m.ecrireChoix({ mesure: false, pub: false });
    expect(m.choixCourant()).toEqual({ mesure: false, pub: false });
    expect(m.accordDuCompte()).toBeUndefined();
  });
});

describe('accordSiEspaceNeuf : Google, qui crée un espace ou rouvre le sien', () => {
  it('🔴 l’accord part avec le jeton, et rien ne s’écrit : un client qui revient garde sa réponse, refus compris', async () => {
    for (const garde of [undefined, { mesure: false, pub: false, le: recent() }]) {
      const n = navigateur(garde ? { garde } : {});
      const m = await charger();
      expect(m.accordSiEspaceNeuf()).toEqual({ accord: true, banniere: true });
      expect(m.choixCourant()).toEqual(garde ? { mesure: false, pub: false } : null);
      expect(n.garde()).toEqual(garde ?? null);
    }
  });
});

describe('accordDuCompte', () => {
  it('🔴 l’accord part avec le compte, et se dit `banniere` : le serveur ne le retient que pour un compte qui naît', async () => {
    navigateur({ garde: { mesure: false, pub: true, le: recent() }, recherche: '?fbc=fb.1.1793300000000.essai' });
    const m = await charger();
    expect(m.accordDuCompte()).toEqual({ accord: true, fbc: 'fb.1.1793300000000.essai', banniere: true });
  });

  it('🔴 la mesure seule acceptée ne donne pas l’accord publicitaire', async () => {
    navigateur({ garde: { mesure: true, pub: false, le: recent() } });
    expect((await charger()).accordDuCompte()).toBeUndefined();
  });

  it('sans identifiants dans l’arrivée, ceux des cookies du pixel ; l’arrivée prime', async () => {
    navigateur({ garde: { mesure: false, pub: true, le: recent() }, recherche: '?fbc=fb.1.1793300000000.arrivee', cookies: '_fbp=fb.1.1793300000000.42; _fbc=fb.1.1793300000000.cookie' });
    expect((await charger()).accordDuCompte()).toEqual({ accord: true, banniere: true, fbc: 'fb.1.1793300000000.arrivee', fbp: 'fb.1.1793300000000.42' });
  });
});

describe('noterEtape', () => {
  it('🔴 sans aucun accord, rien ne se note', async () => {
    for (const garde of [undefined, { mesure: false, pub: false, le: recent() }]) {
      const n = navigateur({ garde });
      (await charger()).noterEtape('lien_demande');
      expect(n.session.size).toBe(0);
      expect(n.messages).toEqual([]);
    }
  });

  it('la publicité seule acceptée : l’étape attend le cadre, qui la trie (Meta reçoit l’adresse laissée)', async () => {
    const n = navigateur({ garde: { mesure: false, pub: true, le: recent() } });
    const m = await charger();
    m.noterEtape('lien_demande');
    expect(JSON.parse(n.session.get(m.CLE_ETAPES)!)).toMatchObject([{ nom: 'lien_demande' }]);
    expect(n.messages).toEqual([m.CLE_ETAPES]);
  });

  it('avec lui, l’étape attend dans l’onglet et le cadre est prévenu ; la file reste bornée', async () => {
    const n = navigateur({ garde: { mesure: true, pub: false, le: recent() } });
    const m = await charger();
    m.noterEtape('inscription', { methode: 'google' });
    expect(JSON.parse(n.session.get(m.CLE_ETAPES)!)).toMatchObject([{ nom: 'inscription', details: { methode: 'google' } }]);
    expect(n.messages).toEqual([m.CLE_ETAPES]);
    for (let i = 0; i < 20; i += 1) m.noterEtape('lien_demande');
    expect(JSON.parse(n.session.get(m.CLE_ETAPES)!)).toHaveLength(10);
  });
});
