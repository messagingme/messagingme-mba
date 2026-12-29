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

/** La page du site où est posée la bulle : ce que le panneau en reçoit, sans ce qui suit « ? ». */
const PAGE = '/canapes/lin';
interface Reglages { bulle?: Partial<BulleDuChat>; tactile?: boolean; local?: ReturnType<typeof magasin>; session?: ReturnType<typeof magasin>; langues?: string[]; charge?: boolean }
function page(o: Reglages = {}) {
  const document = new Document();
  if (o.charge === false) document.readyState = 'loading';
  const location = { pathname: PAGE, search: '?cle=secret' };
  const local = o.local ?? magasin();
  const session = o.session ?? magasin();
  const fenetre = Object.assign(new Fenetre(), {
    matchMedia: () => ({ matches: o.tactile ?? false }), navigator: { languages: o.langues ?? ['fr-FR'] }, localStorage: local, sessionStorage: session, location,
    setTimeout: (f: () => void, ms: number) => setTimeout(f, ms), clearTimeout: (t: ReturnType<typeof setTimeout>) => clearTimeout(t),
  });
  new Function('document', 'window', construireBulleDuChat({ ...B, ...o.bulle }))(document, fenetre);
  const bouton = () => document.body.parTag('button')[0]!;
  const cadres = () => document.body.parTag('iframe').map((n) => Object.assign(n, { contentWindow: (n.contentWindow as Fenetre | undefined) ?? new Fenetre() }));
  return {
    document, fenetre, local, session, bouton, cadres, location,
    /** Le point sur la bulle et le début du message, quand quelque chose l'attend. */
    nouveau: () => [...document.body.parClasse('pastille'), ...document.body.parClasse('apercu')].filter((n) => n.seVoit()).map((n) => n.textContent),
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
    expect(panneau.recus).toEqual([{ message: { mm: 'ouvrir', jeton: 'jeton-1', geste: true, page: PAGE }, pour: NOUS }]);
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
    expect(suivante.cadres()[0]!.contentWindow.recus.at(-1)!.message).toEqual({ mm: 'ouvrir', jeton: 'jeton-1', geste: false, page: PAGE });
    expect(page({ local: p.local }).cadres().map((c) => c.hidden)).toEqual([true]);
  });

  it('fermé par le panneau ou par la bulle : caché, dit au panneau, le bouton reprend la main ; rouvert, le même cadre', () => {
    const p = page();
    const panneau = p.ouvrir();
    p.panneau({ mm: 'pret' });
    p.panneau({ mm: 'jeton', jeton: 'j' });
    p.panneau({ mm: 'fermer' });
    expect([p.cadres()[0]!.hidden, p.bouton().aLeFocus, p.bouton().attributs['aria-expanded'], [...p.session.contenu]]).toEqual([true, true, 'false', []]);
    expect(p.document.body.parClasse('ouverte')).toHaveLength(0);
    expect(panneau.recus.at(-1)!.message).toEqual({ mm: 'fermer', page: PAGE });
    p.bouton().cliquer();
    expect([p.cadres().length, p.cadres()[0]!.hidden, panneau.recus.at(-1)!.message]).toEqual([1, false, { mm: 'ouvrir', jeton: 'j', geste: true, page: PAGE }]);
  });

  it('fermé avant que son premier message ne soit arrivé : le jeton se garde, la page suivante ne s’ouvre pas seule', () => {
    const p = page();
    p.ouvrir();
    p.panneau({ mm: 'pret' });
    p.bouton().cliquer();
    p.panneau({ mm: 'jeton', jeton: 'j' });
    expect([[...p.local.contenu], [...p.session.contenu]]).toEqual([[[B.cle, 'j']], []]);
  });

  it('🔴 sa conversation est effacée pendant qu’un message l’attendait : l’aperçu disparaît avec elle', () => {
    const p = page();
    p.ouvrir();
    p.panneau({ mm: 'pret' });
    p.panneau({ mm: 'jeton', jeton: 'j' });
    p.bouton().cliquer();
    p.panneau({ mm: 'nonvus', combien: 1, texte: 'Oui' });
    p.panneau({ mm: 'oublier' });
    expect([p.nouveau(), [...p.local.contenu], p.document.body.tous().some((n) => n.textContent.includes('Oui'))]).toEqual([[], [], false]);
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
    expect(panneau.recus.at(-1)!.message).toEqual({ mm: 'ouvrir', jeton: 'j', geste: true, page: PAGE });
  });

  it('un onglet voisin ouvre la conversation : le panneau la rejoint, ouvert ou fermé ; une autre clé ne dit rien', () => {
    const p = page();
    const panneau = p.ouvrir();
    p.panneau({ mm: 'pret' });
    const avant = panneau.recus.length;
    p.fenetre.recevoir('storage', { key: 'panier', newValue: 'x' });
    p.fenetre.recevoir('storage', { key: B.cle, newValue: null });
    expect(panneau.recus).toHaveLength(avant);
    p.fenetre.recevoir('storage', { key: B.cle, newValue: 'voisin' });
    expect(panneau.recus.at(-1)!.message).toEqual({ mm: 'ouvrir', jeton: 'voisin', page: PAGE });
    p.bouton().cliquer();
    p.fenetre.recevoir('storage', { key: B.cle, newValue: 'encore' });
    expect(panneau.recus.at(-1)!.message).toEqual({ mm: 'veiller', jeton: 'encore', page: PAGE });
    // Une page où il n'avait encore rien ouvert se met à veiller.
    const autre = page();
    autre.local.setItem(B.cle, 'voisin');
    autre.fenetre.recevoir('storage', { key: B.cle, newValue: 'voisin' });
    expect(autre.cadres().map((c) => c.hidden)).toEqual([true]);
  });

  it('🔴 il a déjà parlé : la page chargée, le panneau veille, caché ; un message l’attend, un point et le début du message', () => {
    const p = page({ local: Object.assign(magasin(), {}), charge: false });
    p.local.setItem(B.cle, 'j');
    // La page du client passe d'abord : ses images, ses scripts, puis nous.
    p.document.readyState = 'interactive';
    p.document.recevoir('DOMContentLoaded');
    expect(p.cadres()).toHaveLength(0);
    p.fenetre.recevoir('load');
    expect(p.cadres().map((c) => [c.src, c.hidden])).toEqual([[B.page, true]]);
    p.panneau({ mm: 'pret' });
    expect(p.cadres()[0]!.contentWindow.recus).toEqual([{ message: { mm: 'veiller', jeton: 'j', page: PAGE }, pour: NOUS }]);
    expect([p.nouveau(), p.bouton().attributs['aria-expanded'], p.document.body.parClasse('ouverte')]).toEqual([[], 'false', []]);

    p.panneau({ mm: 'nonvus', combien: 2, texte: 'Maison Lin : Oui, sous trois jours.' });
    expect(p.nouveau()).toEqual(['2', 'Maison Lin : Oui, sous trois jours.']);
    // Le libellé du client s'efface devant lui ; un lecteur d'écran l'entend, sur le bouton et à son arrivée.
    expect(p.document.body.parClasse('etiquette').filter((n) => n.seVoit()).map((n) => n.textContent)).toEqual(['Maison Lin : Oui, sous trois jours.']);
    expect(p.bouton().attributs['aria-label']).toBe('Ouvrir le chat. Maison Lin : Oui, sous trois jours.');
    expect(p.document.body.tous().filter((n) => n.attributs.role === 'status').map((n) => n.textContent)).toEqual(['Maison Lin : Oui, sous trois jours.']);

    p.bouton().cliquer();
    expect([p.cadres().map((c) => c.hidden), p.nouveau(), p.bouton().attributs['aria-label']]).toEqual([[false], [], 'Ouvrir le chat']);
    expect(p.cadres()[0]!.contentWindow.recus.at(-1)!.message).toEqual({ mm: 'ouvrir', jeton: 'j', geste: true, page: PAGE });
    // Refermé, le libellé du client revient.
    p.bouton().cliquer();
    expect(p.document.body.parClasse('etiquette').filter((n) => n.seVoit()).map((n) => n.textContent)).toEqual(['Une question ?']);
  });

  it('lus ailleurs, le point s’éteint ; au-delà de neuf, « 9+ » ; ouvert, rien ne s’allume ; un message bancal ne dit rien', () => {
    const p = page({ local: Object.assign(magasin(), {}) });
    p.local.setItem(B.cle, 'j');
    const q = page({ local: p.local });
    q.panneau({ mm: 'pret' });
    q.panneau({ mm: 'nonvus', combien: 12, texte: 'a' });
    expect(q.nouveau()).toEqual(['9+', 'a']);
    for (const bancal of [{ combien: '3', texte: 'b' }, { combien: 3 }, { combien: 3, texte: { a: 1 } }, { combien: -1, texte: 'b' }]) q.panneau({ mm: 'nonvus', ...bancal });
    expect(q.nouveau()).toEqual(['9+', 'a']);
    q.panneau({ mm: 'nonvus', combien: 0, texte: '' });
    expect(q.nouveau()).toEqual([]);
    q.bouton().cliquer();
    q.panneau({ mm: 'nonvus', combien: 1, texte: 'trop tard' });
    expect(q.nouveau()).toEqual([]);
  });

  it('le panneau demande où il est : la page du site à cet instant, jamais ce qui suit « ? »', () => {
    const p = page();
    const panneau = p.ouvrir();
    p.panneau({ mm: 'pret' });
    p.location.pathname = '/panier';
    p.panneau({ mm: 'page' });
    expect(panneau.recus.at(-1)).toEqual({ message: { mm: 'page', page: '/panier' }, pour: NOUS });
  });

  it('🔴 un site qui interdit nos cadres et un visiteur qui a déjà parlé : rien ne s’affiche avant son clic, puis WhatsApp', () => {
    const p = page({ local: Object.assign(magasin(), {}) });
    p.local.setItem(B.cle, 'j');
    const q = page({ local: p.local });
    vi.advanceTimersByTime(60_000);
    expect(q.secours()).toBeUndefined();
    q.bouton().cliquer();
    vi.advanceTimersByTime(8000);
    expect(q.secours()!.parTag('a').map((a) => a.href)).toEqual([B.lien]);
  });

  it('🔴 caché, un panneau lent à charger garde sa place : les huit secondes partent du clic', () => {
    const p = page({ local: Object.assign(magasin(), {}) });
    p.local.setItem(B.cle, 'j');
    const q = page({ local: p.local });
    vi.advanceTimersByTime(60_000);
    q.panneau({ mm: 'pret' });
    q.bouton().cliquer();
    vi.advanceTimersByTime(60_000);
    expect([q.cadres().length, q.secours()]).toEqual([1, undefined]);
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

  it('🔴 au téléphone, le panneau plein écran passe devant la bulle : elle recouvrait « Envoyer »', () => {
    // La pastille demande une bulle positionnée, donc peinte après un cadre qui n'a pas de rang.
    expect(construireBulleDuChat(B)).toMatch(/\(max-width:640px\)\{\.cadre\{position:fixed;z-index:1;/);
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
    const q = page({ local: Object.assign(magasin(), {}) });
    q.ouvrir();
    q.panneau({ mm: 'pret' });
    q.bouton().cliquer();
    q.panneau({ mm: 'nonvus', combien: 1, texte: hostile });
    expect([q.nouveau()[1], q.document.body.parTag('img')]).toEqual([hostile, []]);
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

  it('🔴 notre badge mène à notre site ; celui d’une agence reste un texte, sans notre adresse dans le code', () => {
    const badge = (nom: string) => page({ bulle: { badge: nom } }).document.body.parClasse('badge').map((n) => [n.tag, n.href]);
    expect(badge('Messaging Me')).toEqual([['a', 'https://app.messagingme.fr/']]);
    expect(badge('Agence Paul')).toEqual([['p', undefined]]);
    for (const nom of ['Agence Paul', null]) expect(construireBulleDuChat({ ...B, badge: nom })).not.toMatch(/messaging ?me/i);
  });
});
