import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { construireBulleDuChat, type BulleDuChat } from '../src/chat-site/bulle';
import { Document, Fenetre, magasin, type Noeud } from './aide/faux-navigateur';

/**
 * LA BULLE QUI OUVRE LE CHAT (`src/chat-site/bulle.ts`), EXÉCUTÉE dans la page d'un client. 🔴 Elle garde le jeton du visiteur : elle
 * ne le donne qu'à notre panneau, et n'écoute que lui.
 */
const NOUS = 'https://api.exemple.test';
const B: BulleDuChat = {
  page: `${NOUS}/chat/k7m2p3q4r5s6`, cle: 'mm-chat-abc', lien: 'https://wa.me/441887593342', svgQr: '<svg></svg>',
  couleur: '#123abc', position: 'bas_gauche', libelle: 'Une question ?', avatarUrl: null, badge: 'Messaging Me',
};

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

interface Reglages { bulle?: Partial<BulleDuChat>; tactile?: boolean; local?: ReturnType<typeof magasin>; session?: ReturnType<typeof magasin>; langues?: string[]; charge?: boolean }
function page(o: Reglages = {}) {
  const document = new Document();
  if (o.charge === false) document.readyState = 'loading';
  const local = o.local ?? magasin();
  const session = o.session ?? magasin();
  const fenetre = Object.assign(new Fenetre(), {
    matchMedia: () => ({ matches: o.tactile ?? false }), navigator: { languages: o.langues ?? ['fr-FR'] }, localStorage: local, sessionStorage: session,
    setTimeout: (f: () => void, ms: number) => setTimeout(f, ms), clearTimeout: (t: ReturnType<typeof setTimeout>) => clearTimeout(t),
  });
  new Function('document', 'window', construireBulleDuChat({ ...B, ...o.bulle }))(document, fenetre);
  const bouton = () => document.body.parTag('button')[0]!;
  const cadres = () => document.body.parTag('iframe').map((n) => Object.assign(n, { contentWindow: (n.contentWindow as Fenetre | undefined) ?? new Fenetre() }));
  return {
    document, fenetre, local, session, bouton, cadres,
    /** Clique, et rend la fenêtre du panneau qu'il a ouvert. */
    ouvrir: () => { bouton().cliquer(); return cadres()[0]!.contentWindow; },
    /** Ce que le panneau dit à la bulle. */
    panneau: (data: unknown, de: { source?: unknown; origin?: string } = {}) =>
      fenetre.recevoir('message', { data, source: cadres()[0]?.contentWindow, origin: NOUS, ...de }),
    secours: (): Noeud | undefined => document.body.parClasse('panneau').find((n) => n.hidden !== true && n.enfants.length > 0),
  };
}

describe('la bulle du chat', () => {
  it('🔴 avant un clic : aucun cadre, rien de rangé, un vrai bouton nommé', () => {
    const p = page();
    expect([p.cadres(), [...p.local.contenu], [...p.session.contenu]]).toEqual([[], [], []]);
    expect(p.bouton().attributs).toMatchObject({ 'aria-label': 'Ouvrir le chat', 'aria-expanded': 'false' });
    expect(p.bouton().textContent).toBe('Une question ?');
    expect(p.document.body.enfants[0]!.ombre!.mode).toBe('closed');
  });

  it('un clic ouvre le panneau ; prêt, il reçoit le jeton, à notre seule adresse', () => {
    const p = page({ local: Object.assign(magasin(), {}) });
    p.local.setItem(B.cle, 'jeton-1');
    const panneau = p.ouvrir();
    expect(p.cadres().map((c) => [c.src, c.title, c.hidden])).toEqual([[B.page, 'Chat', false]]);
    expect(panneau.recus).toEqual([]);
    p.panneau({ mm: 'pret' });
    expect(panneau.recus).toEqual([{ message: { mm: 'ouvrir', jeton: 'jeton-1', geste: true }, pour: NOUS }]);
    expect(p.bouton().attributs['aria-expanded']).toBe('true');
    // Ouvert, le panneau porte déjà le nom et la mention : la bulle reste seule dessous.
    expect(p.document.body.parClasse('ouverte')).toHaveLength(1);
  });

  it('🔴 elle n’écoute ni la page du client, ni un autre cadre, ni notre cadre parti ailleurs', () => {
    const p = page();
    p.ouvrir();
    p.panneau({ mm: 'pret' });
    p.panneau({ mm: 'jeton', jeton: 'volé' }, { source: p.fenetre });
    p.panneau({ mm: 'jeton', jeton: 'volé' }, { source: new Fenetre() });
    p.panneau({ mm: 'jeton', jeton: 'volé' }, { origin: 'https://ailleurs.test' });
    p.panneau(null);
    p.panneau({ mm: 'jeton', jeton: { a: 1 } });
    expect([...p.local.contenu]).toEqual([]);
    p.panneau({ mm: 'jeton', jeton: 'jeton-1' });
    expect([...p.local.contenu, ...p.session.contenu]).toEqual([[B.cle, 'jeton-1'], [B.cle, '1']]);
  });

  it('🔴 la page suivante du site retrouve le chat ouvert, sans lui donner le clavier ; une nouvelle visite, la bulle seule', () => {
    const p = page();
    p.ouvrir();
    p.panneau({ mm: 'pret' });
    // Ouvert sans avoir rien dit : rien ne se retient.
    expect([...p.local.contenu, ...p.session.contenu]).toEqual([]);
    expect(page({ local: p.local, session: p.session }).cadres()).toHaveLength(0);
    p.panneau({ mm: 'jeton', jeton: 'jeton-1' });
    const suivante = page({ local: p.local, session: p.session });
    expect(suivante.cadres()).toHaveLength(1);
    suivante.panneau({ mm: 'pret' });
    expect(suivante.cadres()[0]!.contentWindow.recus.at(-1)!.message).toEqual({ mm: 'ouvrir', jeton: 'jeton-1', geste: false });
    expect(page({ local: p.local }).cadres()).toHaveLength(0);
  });

  it('fermé par le panneau ou par la bulle : caché, dit au panneau, le bouton reprend la main ; rouvert, le même cadre', () => {
    const p = page();
    const panneau = p.ouvrir();
    p.panneau({ mm: 'pret' });
    p.panneau({ mm: 'jeton', jeton: 'j' });
    p.panneau({ mm: 'fermer' });
    expect([p.cadres()[0]!.hidden, p.bouton().aLeFocus, p.bouton().attributs['aria-expanded'], [...p.session.contenu]]).toEqual([true, true, 'false', []]);
    expect(p.document.body.parClasse('ouverte')).toHaveLength(0);
    expect(panneau.recus.at(-1)!.message).toEqual({ mm: 'fermer' });
    p.bouton().cliquer();
    expect([p.cadres().length, p.cadres()[0]!.hidden, panneau.recus.at(-1)!.message]).toEqual([1, false, { mm: 'ouvrir', jeton: 'j', geste: true }]);
  });

  it('« Nouvelle conversation » : le jeton s’oublie', () => {
    const p = page();
    p.ouvrir();
    p.panneau({ mm: 'pret' });
    p.panneau({ mm: 'jeton', jeton: 'j' });
    p.panneau({ mm: 'oublier' });
    expect([...p.local.contenu]).toEqual([]);
  });

  it('un navigateur qui refuse tout stockage : le jeton vit le temps de la page', () => {
    const p = page({ local: magasin(true), session: magasin(true) });
    const panneau = p.ouvrir();
    p.panneau({ mm: 'pret' });
    p.panneau({ mm: 'jeton', jeton: 'j' });
    p.bouton().cliquer();
    p.bouton().cliquer();
    expect(panneau.recus.at(-1)!.message).toEqual({ mm: 'ouvrir', jeton: 'j', geste: true });
  });

  it('un onglet voisin ouvre la conversation : le panneau ouvert la rejoint ; une autre clé ne dit rien', () => {
    const p = page();
    const panneau = p.ouvrir();
    p.panneau({ mm: 'pret' });
    const avant = panneau.recus.length;
    p.fenetre.recevoir('storage', { key: 'panier', newValue: 'x' });
    p.fenetre.recevoir('storage', { key: B.cle, newValue: null });
    expect(panneau.recus).toHaveLength(avant);
    p.fenetre.recevoir('storage', { key: B.cle, newValue: 'voisin' });
    expect(panneau.recus.at(-1)!.message).toEqual({ mm: 'ouvrir', jeton: 'voisin' });
    p.bouton().cliquer();
    const ferme = panneau.recus.length;
    p.fenetre.recevoir('storage', { key: B.cle, newValue: 'encore' });
    expect(panneau.recus).toHaveLength(ferme);
  });

  it('🔴 un site qui interdit nos cadres : au bout de huit secondes, WhatsApp prend la place du vide', () => {
    const p = page();
    p.ouvrir();
    vi.advanceTimersByTime(7999);
    expect(p.secours()).toBeUndefined();
    vi.advanceTimersByTime(1);
    expect(p.cadres()).toHaveLength(0);
    expect(p.secours()!.parTag('a').map((a) => [a.href, a.target, a.textContent])).toEqual([[B.lien, '_blank', 'Ouvrir WhatsApp sur cet ordinateur']]);
    expect(p.secours()!.parTag('img')).toHaveLength(1);
    // La bulle le ferme et le rouvre comme le panneau, sans redemander le cadre.
    p.bouton().cliquer();
    expect(p.secours()).toBeUndefined();
    p.bouton().cliquer();
    expect([p.secours() !== undefined, p.cadres().length]).toEqual([true, 0]);
  });

  it('le même, sur un téléphone, puis sans WhatsApp', () => {
    const telephone = page({ tactile: true });
    telephone.ouvrir();
    vi.advanceTimersByTime(8000);
    expect([telephone.secours()!.parTag('img').length, telephone.secours()!.parTag('a').map((a) => a.textContent)]).toEqual([0, ['Discuter sur WhatsApp']]);
    const sans = page({ bulle: { lien: null, svgQr: null } });
    sans.ouvrir();
    vi.advanceTimersByTime(8000);
    expect([sans.secours()!.textContent, sans.secours()!.parTag('a')]).toEqual(['Le chat est momentanément indisponible', []]);
  });

  it('un panneau prêt n’est jamais remplacé', () => {
    const p = page();
    p.ouvrir();
    p.panneau({ mm: 'pret' });
    vi.advanceTimersByTime(60_000);
    expect([p.cadres().length, p.secours()]).toEqual([1, undefined]);
  });

  it('🔴 un réglage hostile reste une donnée', () => {
    const hostile = '</script><img src=x onerror=alert(1)>';
    const script = construireBulleDuChat({ ...B, libelle: hostile, avatarUrl: `https://x.test/"${hostile}` });
    expect(script).not.toMatch(/<\/script|<img|innerHTML|insertAdjacentHTML|document\.write/);
    const p = page({ bulle: { libelle: hostile, avatarUrl: `https://x.test/"${hostile}` } });
    expect(p.bouton().textContent).toBe(hostile);
    expect(p.document.body.parTag('img').map((n) => n.src)).toEqual([`https://x.test/"${hostile}`]);
  });

  it('posée avant la fin du chargement, elle attend la page ; elle parle la langue du navigateur', () => {
    const p = page({ charge: false, langues: ['de'] });
    expect(p.document.body.enfants).toEqual([]);
    p.document.recevoir('DOMContentLoaded');
    expect(p.bouton().attributs['aria-label']).toBe('Open the chat');
    expect(p.document.body.parClasse('badge').map((n) => n.textContent)).toEqual(['Powered by Messaging Me']);
  });
});
