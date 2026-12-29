import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContenuDuSite } from '../src/chat-site/contenu';
import { validerReponse, type EcranDuSite } from '../src/chat-site/formulaire';
import { pageDuPanneau, type ConfigDuPanneau } from '../src/chat-site/page';
import { ACCEPTE, POIDS_MAX } from '../src/chat-site/pieces';
import type { FlowElement, FlowFieldEl, FlowFieldType } from '../src/meta/flow-json';
import { Document, Fenetre, Noeud } from './aide/faux-navigateur';

/**
 * LE PANNEAU DU CHAT, EXÉCUTÉ (`src/chat-site/panneau.client.js`) dans un faux navigateur, contre un faux serveur qui garde le fil
 * comme le vrai : un message envoyé s'y relit, sous l'identifiant qu'il a reçu ici.
 */
const SOURCE = readFileSync(new URL('../src/chat-site/panneau.client.js', import.meta.url), 'utf8');
const CHEMIN = '/chat/k7m2p3q4r5s6';
const SITE = 'https://boutique.test';
const V = `site_${'a'.repeat(32)}`;

type Corps = { numero: string; texte: string; appui: { id: string; message: string | null } | null; formulaire?: { id: string; message: string; valeurs: Record<string, unknown> }; ouvertureVue: boolean; naissance: { cle: string; defi: string } | null; nom?: string; fichier?: unknown };
type Message = { id: string; de: 'site' | 'visiteur'; contenu: ContenuDuSite; le: number };
type Reponse = { statut?: number; corps: Record<string, unknown> } | 'panne';

const CONFIG: ConfigDuPanneau = {
  ouvert: true, nom: 'Boutique', accueil: 'Que cherchez-vous ?', phrases: ['Un devis', 'Ma commande'], ouverture: null, couleur: '#123abc',
  badge: 'Messaging Me', whatsapp: null, confidentialite: null, defi: null, fichiers: { accepte: ACCEPTE, max: POIDS_MAX },
};
/** Le lien du widget, pour qui n'a rien dit ; et celui que la porte prépare pour une conversation. */
const WIDGET = { lien: 'https://wa.me/441887593342?text=Bonjour', qr: '<svg>widget</svg>' };
const SIEN = { lien: 'https://wa.me/441887593342?text=K7P2', qr: '<svg>le sien</svg>' };
const OUVERTURE: ContenuDuSite = { texte: 'Quel projet ?', boutons: [{ id: 'btn:0', texte: 'Cuisine' }, { id: 'btn:1', texte: 'Salle de bain' }] };

beforeEach(() => { vi.useFakeTimers({ now: new Date('2026-12-24T09:00:00.000Z') }); });
afterEach(() => { vi.useRealTimers(); });

function panneau(o: { config?: Partial<ConfigDuPanneau>; langues?: string[]; tactile?: boolean; seul?: boolean } = {}) {
  const page = new Document();
  const config = new Noeud('script');
  config.textContent = JSON.stringify({ ...CONFIG, ...o.config });
  page.parId.set('config', config);
  const parent = new Fenetre();
  const fenetre = new Fenetre();
  Object.assign(fenetre, { parent: o.seul ? fenetre : parent, matchMedia: () => ({ matches: o.tactile ?? false }) });

  const serveur = {
    messages: [] as Message[], robot: false,
    /** Quand l'équipe reprend, et ce qui l'attend panneau fermé. */
    reprise: undefined as number | undefined,
    nonVus: { combien: 0, texte: null as string | null },
    /** L'équipe se fait trop attendre : le chat propose WhatsApp. Et ce que rend la porte, une fois, à la place de son lien. */
    propose: undefined as true | undefined,
    liens: [] as Array<Reponse | Promise<Reponse>>,
    /** Ce que rend le prochain envoi, à la place de la règle ordinaire. */
    envois: [] as Array<Reponse | ((c: Corps) => Reponse | Promise<Reponse>)>,
    relectures: [] as Reponse[],
    /** Le formulaire que rend la porte, ou ce qu'elle rend à la place, une fois. */
    ecrans: [] as EcranDuSite[],
    ouvertures: [] as Reponse[],
    dire: (id: string, contenu: ContenuDuSite) => { serveur.messages.push({ id: `site:${id}`, de: 'site', contenu, le: Date.now() }); },
    recevoir: (c: Corps): Reponse => {
      const id = `site:${V}:${c.numero}`;
      if (!serveur.messages.some((m) => m.id === id)) serveur.messages.push({ id, de: 'visiteur', contenu: c.fichier ? { texte: '', joint: { type: 'image' } } : { texte: c.texte }, le: Date.now() });
      return { corps: { id, ...(c.naissance ? { jeton: `jeton-${c.naissance.cle.slice(0, 4)}` } : {}) } };
    },
  };
  const posts: { corps: Corps; jeton: string }[] = [];
  const gets: { url: string; jeton: string; page?: string }[] = [];
  const fetch = async (url: string, options: { method?: string; headers: Record<string, string>; body?: unknown }) => {
    const jeton = options.headers['x-chat-jeton']!;
    let r: Reponse;
    if (options.method === 'POST') {
      const envoi = options.headers['x-chat-envoi'];
      expect([url, options.headers['content-type']]).toEqual(envoi === undefined ? [`${CHEMIN}/messages`, 'application/json'] : [`${CHEMIN}/fichiers`, 'application/octet-stream']);
      // Un en-tête ne porte que de l'ASCII.
      if (envoi !== undefined) expect(envoi).toMatch(/^[!-~]+$/);
      const corps = (envoi === undefined ? JSON.parse(options.body as string) : { ...JSON.parse(decodeURIComponent(envoi)) as object, fichier: options.body }) as Corps;
      posts.push({ corps, jeton });
      const prevu = serveur.envois.shift() ?? serveur.recevoir;
      r = typeof prevu === 'function' ? await prevu(corps) : prevu;
    } else {
      gets.push({ url, jeton, page: options.headers['x-chat-page'] });
      const depuis = /\?depuis=(\d+)$/.exec(url)?.[1];
      r = url.includes('/formulaires/') ? serveur.ouvertures.shift() ?? { corps: { ecrans: serveur.ecrans } }
        : url.includes('/whatsapp?') ? await (serveur.liens.shift() ?? { corps: SIEN }) : serveur.relectures.shift()
        ?? { corps: url.endsWith('?ferme=1') ? { nonVus: serveur.nonVus }
          : { messages: serveur.messages.filter((m) => depuis === undefined || m.le > Number(depuis) - 10_000), robot: serveur.robot, reprise: serveur.reprise, whatsapp: serveur.propose } };
    }
    if (r === 'panne') throw new TypeError('Failed to fetch');
    const { statut = 200, corps } = r;
    return { ok: statut < 300, status: statut, json: async () => JSON.parse(JSON.stringify(corps)) as unknown };
  };
  new Function('document', 'window', 'navigator', 'location', 'fetch', SOURCE)(
    page, fenetre, { languages: o.langues ?? ['fr-FR'], language: 'fr-FR' }, { pathname: CHEMIN }, fetch,
  );

  const p = {
    page, parent, fenetre, serveur, posts, gets,
    /** Ce que la bulle dit au panneau, puis de quoi laisser les réponses arriver. */
    bulle: async (data: Record<string, unknown>, de: { source?: unknown; origin?: string } = {}) => {
      fenetre.recevoir('message', { data, source: parent, origin: SITE, ...de });
      await vi.advanceTimersByTimeAsync(0);
    },
    attendre: (ms: number) => vi.advanceTimersByTimeAsync(ms),
    /** Les textes du fil, dans l'ordre, les siens précédés de « > ». */
    fil: () => page.body.parClasse('bulle').map((n) => (n.parent?.className === 'moi' ? '> ' : '') + n.textContent),
    boutons: () => page.body.parClasse('choix').flatMap((n) => n.enfants),
    toucher: async (texte: string) => {
      page.body.parTag('button').filter((b) => b.textContent === texte).at(-1)!.cliquer();
      await vi.advanceTimersByTimeAsync(0);
    },
    champ: page.body.parTag('textarea')[0]!,
    ecrire: async (texte: string) => {
      page.body.parTag('textarea')[0]!.value = texte;
      page.body.parTag('form')[0]!.recevoir('submit');
      await vi.advanceTimersByTimeAsync(0);
    },
    suites: () => page.body.parClasse('suite').map((n) => n.textContent),
    trombone: () => page.body.parTag('button').find((b) => b.attributs['aria-label'] === 'Joindre un fichier'),
    selecteur: () => page.body.parTag('input').find((n) => n.type === 'file')!,
    /** Il choisit ce fichier dans le sélecteur. */
    joindre: async (fichier: File) => {
      Object.assign(p.selecteur(), { files: [fichier], value: `C:\\fakepath\\${fichier.name}` }).recevoir('change');
      await vi.advanceTimersByTimeAsync(0);
    },
    /** Les photos des bulles : ce qu'on en dit, et leur adresse. */
    photos: () => page.body.parClasse('bulle').flatMap((n) => n.parTag('img')),
    /** Le formulaire ouvert par-dessus le fil. */
    formulaire: () => page.body.parTag('dialog').find((d) => d.open === true),
    /** Ce que ce formulaire montre, dans l'ordre : les textes, les libellés, le bouton. */
    montre: () => p.formulaire()!.tous().filter((n) => n.seVoit() && ['h2', 'h3', 'h4', 'p', 'label', 'legend'].includes(n.tag)).map((n) => n.textContent),
    /** Le champ que ce libellé nomme, parmi ceux qui se voient. */
    controle: (libelle: string) => p.formulaire()!.parTag('label').find((n) => n.seVoit() && n.textContent.startsWith(libelle))!
      .tous().find((n) => ['input', 'select', 'textarea'].includes(n.tag))!,
    saisir: (libelle: string, valeur: string | boolean) => {
      const n = p.controle(libelle);
      if (typeof valeur === 'boolean') n.checked = valeur;
      else n.value = valeur;
      n.remonter('input');
      n.remonter('change');
    },
    /** « Continuer », ou le bouton final ; `false` : le navigateur retient le formulaire. */
    continuer: async () => {
      const parti = p.formulaire()!.parTag('form')[0]!.soumettre();
      await vi.advanceTimersByTimeAsync(0);
      return parti;
    },
    etat: () => page.body.parClasse('etat').filter((n) => n.hidden !== true).map((n) => n.textContent).join(),
    points: () => page.body.parClasse('points')[0]!.hidden !== true,
    badge: () => page.body.parClasse('badge').map((n) => n.textContent),
    /** Ce que le panneau a dit à la bulle. */
    dits: () => parent.recus.map((r) => r.message),
    /** Le lien de ce nom qui se voit. */
    lien: (nom: string) => page.body.parTag('a').find((n) => n.seVoit() && (n.attributs['aria-label'] ?? n.textContent) === nom),
    /** Il touche ce lien : l'adresse où le navigateur l'emmène ; `null` : il reste dans le chat. */
    suivre: async (nom: string) => {
      let parti = true;
      const n = p.lien(nom)!;
      n.recevoir('click', { preventDefault: () => { parti = false; } });
      await vi.advanceTimersByTimeAsync(0);
      return parti ? n.href : null;
    },
    /** Ce que montre la vue ouverte par-dessus le fil : ses textes, ses images et ses liens, dans l'ordre ; `null` : aucune. */
    vue: () => p.formulaire()?.tous().filter((n) => n.seVoit() && ['h2', 'p', 'img', 'a'].includes(n.tag))
      .map((n) => (n.tag === 'img' ? decodeURIComponent(String(n.src)) : n.tag === 'a' ? `${n.textContent} > ${String(n.href)}` : n.textContent)) ?? null,
  };
  return p;
}
type Panneau = ReturnType<typeof panneau>;
const ouvert = async (o: Parameters<typeof panneau>[0] = {}, jeton: string | null = null): Promise<Panneau> => {
  const p = panneau(o);
  await p.bulle({ mm: 'ouvrir', jeton });
  return p;
};

describe('à l’ouverture', () => {
  it('🔴 rien ne part avant un geste : ni message, ni relecture ; l’accueil et les phrases du client sont là', async () => {
    const p = panneau();
    expect(p.dits()).toEqual([{ mm: 'pret' }]);
    expect(p.fil()).toEqual([]);
    await p.bulle({ mm: 'ouvrir', jeton: null });
    await p.attendre(60_000);
    expect(p.fil()).toEqual(['Que cherchez-vous ?']);
    expect(p.boutons().map((b) => b.textContent)).toEqual(['Un devis', 'Ma commande']);
    expect([p.posts, p.gets]).toEqual([[], []]);
    expect(p.dits()).toEqual([{ mm: 'pret' }]);
  });

  it('🔴 le nom au bas du chat est celui qu’on lui donne ; sans badge, la page n’en porte aucun, pas même le nôtre dans son code', () => {
    const dit = (badge: string | null) => panneau({ config: { badge } }).badge();
    expect(dit('Agence Paul')).toEqual(['Propulsé par Agence Paul']);
    expect(dit(null)).toEqual([]);
    for (const badge of ['Agence Paul', null]) expect(pageDuPanneau({ ...CONFIG, badge })).not.toMatch(/messaging ?me/i);
  });

  it('🔴 notre nom mène à notre site, dans la langue du visiteur ; celui d’une agence reste un texte', () => {
    const lien = (badge: string, langues: string[]) => {
      // La configuration telle que la page la porte : c'est elle qui ajoute l'adresse.
      const servie = JSON.parse(/id="config">(.*?)<\/script>/.exec(pageDuPanneau({ ...CONFIG, badge }))![1]!) as ConfigDuPanneau;
      return panneau({ config: servie, langues }).page.body.parClasse('badge').map((n) => [n.tag, n.href, n.target, n.rel]);
    };
    expect(lien('Messaging Me', ['fr-FR'])).toEqual([['a', 'https://app.messagingme.fr/', '_blank', 'noopener']]);
    expect(lien('Messaging Me', ['de-DE'])).toEqual([['a', 'https://app.messagingme.fr/en/', '_blank', 'noopener']]);
    expect(lien('Agence Paul', ['fr-FR'])).toEqual([['div', undefined, undefined, undefined]]);
  });

  it('sans réglage, un accueil par défaut, dans la langue du navigateur', async () => {
    const vide = { nom: null, accueil: null, phrases: [] };
    expect((await ouvert({ config: vide })).fil()).toEqual(['Bonjour, comment pouvons-nous vous aider ?']);
    const anglais = await ouvert({ config: vide, langues: ['de-DE'] });
    expect([anglais.fil(), anglais.page.documentElement.lang, anglais.page.title]).toEqual([['Hello, how can we help you?'], 'en', 'Chat']);
  });

  it('celui qui revient retrouve sa conversation, sans les phrases d’accueil', async () => {
    const p = panneau();
    p.serveur.recevoir({ numero: 'n1', texte: 'bonjour', appui: null, ouvertureVue: false, naissance: null });
    p.serveur.dire('a', { texte: 'Bonjour !' });
    await p.bulle({ mm: 'ouvrir', jeton: 'j1' });
    expect(p.gets).toEqual([{ url: `${CHEMIN}/messages`, jeton: 'j1' }]);
    expect(p.fil()).toEqual(['Que cherchez-vous ?', '> bonjour', 'Bonjour !']);
    expect(p.boutons()).toEqual([]);
  });

  it('🔴 le clavier va au champ quand la personne ouvre le chat ; rouvert tout seul, il reste à la page du client', async () => {
    const p = panneau();
    await p.bulle({ mm: 'ouvrir', jeton: 'j1' });
    await p.bulle({ mm: 'ouvrir', jeton: 'voisin' });
    expect(p.champ.aLeFocus).toBe(false);
    await p.bulle({ mm: 'ouvrir', jeton: 'voisin', geste: true });
    expect(p.champ.aLeFocus).toBe(true);
    // Au téléphone, il couvrirait la moitié de la conversation.
    const telephone = panneau({ tactile: true });
    await telephone.bulle({ mm: 'ouvrir', jeton: null, geste: true });
    expect(telephone.champ.aLeFocus).toBe(false);
  });

  it('🔴 il n’écoute que la page qui l’héberge', async () => {
    const p = panneau();
    await p.bulle({ mm: 'ouvrir', jeton: 'j1' }, { source: new Fenetre() });
    expect([p.fil(), p.gets]).toEqual([[], []]);
  });

  it('un chat indisponible le dit, et ne laisse rien écrire', async () => {
    const p = panneau({ config: { ouvert: false } });
    await p.bulle({ mm: 'ouvrir', jeton: 'j1' });
    expect([p.etat(), p.page.body.parTag('form')[0]!.hidden, p.gets]).toEqual(['Le chat est momentanément indisponible.', true, []]);
  });

  it('ouvert seul dans un onglet, sans bulle : il s’ouvre de lui-même et n’a personne à qui parler', async () => {
    const p = panneau({ seul: true });
    await p.attendre(0);
    expect(p.fil()).toEqual(['Que cherchez-vous ?']);
    expect([p.page.body.parClasse('fermer'), p.champ.aLeFocus]).toEqual([[], true]);
    await p.ecrire('bonjour');
    expect([p.posts.length, p.fenetre.recus, p.parent.recus]).toEqual([1, [], []]);
  });

});

describe('continuer sur WhatsApp', () => {
  const ICONE = 'Continuer sur WhatsApp';
  const RECEVOIR = 'Recevoir la réponse sur WhatsApp';
  const SCANNER = 'Scannez avec votre téléphone, puis envoyez le message déjà écrit.';
  const ORDINATEUR = 'Ouvrir WhatsApp sur cet ordinateur';
  const avec = (o: Parameters<typeof panneau>[0] = {}, jeton: string | null = null) => ouvert({ ...o, config: { whatsapp: WIDGET, ...o.config } }, jeton);
  /** Les liens demandés à la porte. */
  const demandes = (p: Panneau) => p.gets.filter((g) => g.url.includes('/whatsapp?'));
  const image = (qr: string) => `data:image/svg+xml,${qr}`;

  it('🔴 dès l’ouverture, un bouton sous l’en-tête le propose, logo et texte, et y reste pendant l’échange ; sans numéro, il n’existe pas, et la porte n’est pas dérangée', async () => {
    const p = await avec();
    const montre = () => p.page.body.enfants.filter((n) => n.seVoit()).slice(0, 3).map((n) => n.className);
    expect(montre()).toEqual(['tete', 'whatsapp', 'fil']);
    const bouton = p.page.body.parClasse('whatsapp')[0]!;
    expect([bouton.enfants.map((n) => n.tag), bouton.textContent, bouton === p.lien(ICONE)]).toEqual([['svg', '#texte'], ICONE, true]);
    expect([bouton.target, bouton.rel, demandes(p)]).toEqual(['_blank', 'noopener noreferrer', []]);
    await p.ecrire('bonjour');
    await p.attendre(20_000);
    expect(montre()).toEqual(['tete', 'whatsapp', 'fil']);
    const sans = await ouvert({}, 'j1');
    await sans.ecrire('bonjour');
    await sans.attendre(20_000);
    expect([sans.lien(ICONE), demandes(sans)]).toEqual([undefined, []]);
  });

  it('il n’a rien dit : le message du widget ; le téléphone y va, l’ordinateur montre un QR code', async () => {
    const telephone = await avec({ tactile: true });
    expect([await telephone.suivre(ICONE), telephone.vue()]).toEqual([WIDGET.lien, null]);
    const ordi = await avec();
    expect(await ordi.suivre(ICONE)).toBeNull();
    expect(ordi.vue()).toEqual([ICONE, image(WIDGET.qr), SCANNER, `${ORDINATEUR} > ${WIDGET.lien}`]);
    ordi.page.recevoir('keydown', { key: 'Escape' });
    expect(ordi.dits().some((m) => m.mm === 'fermer'), 'Échap ne ferme que la vue').toBe(false);
    ordi.page.body.parTag('button').find((b) => b.attributs['aria-label'] === 'Revenir au chat')!.cliquer();
    expect(ordi.vue()).toBeNull();
    await ordi.suivre(ICONE);
    expect(ordi.vue()).toHaveLength(4);
  });

  it('🔴 il a écrit : son message à lui, qui porte SA conversation, demandé une fois, sous son jeton et dans sa langue', async () => {
    const p = await avec({ tactile: true });
    await p.ecrire('Vous livrez ?');
    await p.attendre(60_000);
    expect(demandes(p)).toEqual([{ url: `${CHEMIN}/whatsapp?langue=fr`, jeton: p.posts[0]!.corps.naissance ? `jeton-${p.posts[0]!.corps.naissance.cle.slice(0, 4)}` : '' }]);
    expect(await p.suivre(ICONE)).toBe(SIEN.lien);
    const anglais = await avec({ langues: ['en-GB'] });
    anglais.serveur.dire('a', { texte: 'Hello' });
    await anglais.ecrire('Do you deliver?');
    await anglais.attendre(1000);
    expect(demandes(anglais).map((g) => g.url)).toEqual([`${CHEMIN}/whatsapp?langue=en`]);
    await anglais.suivre('Continue on WhatsApp');
    expect(anglais.vue()).toEqual(['Continue on WhatsApp', image(SIEN.qr), 'Scan with your phone, then send the message already written for you.', `Open WhatsApp on this computer > ${SIEN.lien}`]);
  });

  it('celui qui revient a le sien dès l’ouverture ; il se redemande avant que son code ne périme', async () => {
    const p = panneau({ config: { whatsapp: WIDGET }, tactile: true });
    p.serveur.dire('a', { texte: 'Bonjour !' });
    await p.bulle({ mm: 'ouvrir', jeton: 'j1' });
    expect([await p.suivre(ICONE), demandes(p).length]).toEqual([SIEN.lien, 1]);
    await p.attendre(5 * 3_600_000);
    expect(demandes(p)).toHaveLength(1);
    await p.attendre(2 * 3_600_000);
    expect(demandes(p)).toHaveLength(2);
  });

  it('🔴 son lien se prépare encore : jamais celui du widget, qui perdrait sa conversation ; la vue le dit, puis se remplit', async () => {
    for (const tactile of [true, false]) {
      const p = await avec({ tactile });
      let donner = (_r: Reponse): void => {};
      p.serveur.liens = [{ statut: 409, corps: { code: 'pas_encore' } }, new Promise((r) => { donner = r; })];
      await p.ecrire('Vous livrez ?');
      expect(p.lien(ICONE)!.href).not.toContain('wa.me');
      expect([await p.suivre(ICONE), p.vue()]).toEqual([null, [ICONE, 'Un instant…']]);
      await p.attendre(3000);
      expect([demandes(p).length, p.vue()]).toEqual([2, [ICONE, 'Un instant…']]);
      donner({ corps: SIEN });
      await p.attendre(0);
      expect(p.vue()).toEqual(tactile ? [ICONE, `Ouvrir WhatsApp > ${SIEN.lien}`] : [ICONE, image(SIEN.qr), SCANNER, `${ORDINATEUR} > ${SIEN.lien}`]);
    }
  });

  it('son premier message n’est pas parti, ou sa conversation a été vidée : WhatsApp reste ouvert, par le message du widget', async () => {
    const p = await avec({ tactile: true });
    p.serveur.envois = ['panne', 'panne'];
    void p.ecrire('bonjour');
    await p.attendre(5000);
    expect([p.posts.length, await p.suivre(ICONE), demandes(p)]).toEqual([2, WIDGET.lien, []]);
    const vide = await avec({ tactile: true }, 'j1');
    expect([await vide.suivre(ICONE), demandes(vide)]).toEqual([WIDGET.lien, []]);
  });

  it('le client a délié son numéro : l’icône s’en va, la vue se ferme, et plus rien ne se demande', async () => {
    const p = await avec();
    p.serveur.liens = [{ corps: { lien: null, qr: null } }];
    p.serveur.propose = true;
    await p.ecrire('bonjour');
    await p.suivre(ICONE);
    await p.attendre(60_000);
    expect([p.lien(ICONE), p.lien(RECEVOIR), p.vue(), demandes(p).length]).toEqual([undefined, undefined, null, 1]);
  });

  it('un navigateur qui n’ouvre pas de vue (un Safari d’avant 2022), ou un QR code qui n’a pas pu se dessiner : l’icône mène à WhatsApp', async () => {
    expect(await (await avec({ config: { whatsapp: { ...WIDGET, qr: null } } })).suivre(ICONE)).toBe(WIDGET.lien);
    vi.spyOn(Noeud.prototype, 'showModal', 'get' as never).mockReturnValue(undefined as never);
    try {
      expect(await (await avec()).suivre(ICONE)).toBe(WIDGET.lien);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('🔴 l’équipe se fait attendre : le chat propose d’y recevoir la réponse, sous l’heure où elle reprend ; elle répond, il ne propose plus', async () => {
    const p = await avec({ tactile: true }, 'j1');
    await p.ecrire('Vous livrez ?');
    expect(p.lien(RECEVOIR)).toBeUndefined();
    p.serveur.propose = true;
    await p.attendre(1000);
    expect(p.page.body.parClasse('fil')[0]!.enfants.at(-1)!.textContent).toBe(RECEVOIR);
    expect(await p.suivre(RECEVOIR)).toBe(SIEN.lien);
    p.serveur.reprise = new Date(2026, 11, 28, 9).getTime();
    await p.attendre(2100);
    expect(p.page.body.parClasse('fil')[0]!.enfants.at(-1)!.textContent).toBe(`Notre équipe reprend lundi à 9 h.${RECEVOIR}`);
    p.serveur.propose = p.serveur.reprise = undefined;
    p.serveur.dire('a', { texte: 'Oui.' });
    await p.attendre(2100);
    expect([p.lien(RECEVOIR), p.page.body.parClasse('absence')[0]!.hidden]).toEqual([undefined, true]);
  });

  describe('🔴 la conversation y est passée', () => {
    const PARTIE = { statut: 410, corps: { code: 'sur_whatsapp' } };
    const CONTINUE = 'Cette conversation continue sur WhatsApp.';
    const montre = (p: Panneau) => p.page.body.parClasse('fil')[0]!.tous().filter((n) => n.seVoit() && ['p', 'button'].includes(n.tag)).map((n) => n.textContent);

    it('le site ne montre plus rien d’elle, ne laisse plus écrire et ne demande plus rien ; « Nouvelle conversation » repart de zéro', async () => {
      const p = await avec();
      p.serveur.dire('a', { texte: 'Quel tissu ?', boutons: [{ id: 'btn:0', texte: 'Le lin' }] });
      await p.ecrire('bonjour');
      await p.attendre(1000);
      await p.suivre(ICONE);
      p.serveur.relectures = [PARTIE];
      await p.attendre(2100);
      expect([p.vue(), montre(p), p.fil(), p.boutons(), p.page.body.parClasse('saisie')[0]!.hidden]).toEqual([null, [CONTINUE, 'Nouvelle conversation'], [], [], true]);
      // La bulle garde la preuve : rouvert plus tard, le chat le redira.
      expect(p.dits().some((m) => m.mm === 'oublier')).toBe(false);
      const lectures = p.gets.length;
      await p.attendre(600_000);
      expect(p.gets).toHaveLength(lectures);
      await p.toucher('Nouvelle conversation');
      expect([p.fil(), p.page.body.parClasse('saisie')[0]!.hidden, p.lien(ICONE)!.href, p.dits().at(-1)]).toEqual([['Que cherchez-vous ?'], false, WIDGET.lien, { mm: 'oublier' }]);
      await p.ecrire('autre chose');
      expect(p.posts.at(-1)).toMatchObject({ jeton: '', corps: { texte: 'autre chose', naissance: { cle: expect.any(String) } } });
    });

    it('🔴 l’icône y ramène, sans message déjà écrit : celui du widget ferait repartir son scénario de zéro', async () => {
      for (const tactile of [true, false]) {
        const p = await avec({ tactile }, 'j1');
        p.serveur.relectures = [PARTIE];
        await p.attendre(2100);
        expect([await p.suivre(ICONE), p.vue()]).toEqual(['https://wa.me/441887593342', null]);
      }
    });

    it('apprise en écrivant : son texte n’est pas parti, il le retrouve', async () => {
      const p = await avec({}, 'j1');
      p.serveur.envois = [PARTIE];
      await p.ecrire('encore une question');
      expect([montre(p), p.champ.value]).toEqual([[CONTINUE, 'Nouvelle conversation'], 'encore une question']);
    });

    it('apprise panneau fermé : la bulle n’annonce plus rien, et il ne veille plus ; rouvert, il le dit', async () => {
      const p = await avec({}, 'j1');
      await p.bulle({ mm: 'fermer' });
      p.serveur.relectures = [PARTIE, PARTIE];
      await p.attendre(5000);
      expect(p.dits().at(-1)).toEqual({ mm: 'nonvus', combien: 0, texte: '' });
      const lectures = p.gets.length;
      await p.attendre(120_000);
      expect(p.gets).toHaveLength(lectures);
      await p.bulle({ mm: 'ouvrir', jeton: 'j1', geste: true });
      expect(montre(p)).toEqual([CONTINUE, 'Nouvelle conversation']);
    });

    it('un onglet voisin en ouvre une autre : celui-ci la rejoint', async () => {
      const p = await avec({}, 'j1');
      p.serveur.relectures = [PARTIE];
      await p.attendre(2100);
      p.serveur.dire('b', { texte: 'La nouvelle' });
      await p.bulle({ mm: 'ouvrir', jeton: 'voisin' });
      expect([p.fil(), p.page.body.parClasse('saisie')[0]!.hidden]).toEqual([['Que cherchez-vous ?', 'La nouvelle'], false]);
    });
  });
});

describe('🔴 rien de ce qui vient d’ailleurs ne s’exécute', () => {
  const H = '<img src=x onerror=alert(1)>';

  it('noms, textes, boutons, listes, cartes, fichiers : du texte, et aucun lien hors du web', async () => {
    const p = panneau({ config: { nom: H, accueil: H, phrases: [H], confidentialite: 'javascript:alert(1)' } });
    p.serveur.dire('a', {
      titre: H, texte: `${H} javascript:alert(1)`, pied: H, fichier: { type: 'document', adresse: '"><script>', nom: H },
      boutons: [{ id: 'btn:0', texte: H }, { texte: 'Piège', lien: 'javascript:alert(1)' }, { texte: 'Site', lien: 'https://exemple.test/' }],
    });
    p.serveur.dire('b', { texte: H, liste: { bouton: H, lignes: [{ id: 'row:0', titre: H, description: H }] } });
    p.serveur.dire('c', { texte: '', cartes: [{ texte: H, fichier: { type: 'document', adresse: 'x' }, boutons: [{ texte: H, lien: 'data:text/html,x' }] }] });
    await p.bulle({ mm: 'ouvrir', jeton: 'j1' });
    expect(p.page.body.tous().filter((n) => n.tag === 'img' || n.tag === 'script')).toEqual([]);
    expect(p.page.body.parTag('a').map((n) => n.href)).toEqual([`${CHEMIN}/fichiers/%22%3E%3Cscript%3E`, 'https://exemple.test/', `${CHEMIN}/fichiers/x`]);
    expect(p.page.body.textContent).toContain(H);
    expect(p.page.title).toBe(H);
  });

  it('une couleur qui n’en est pas une ne se pose pas', async () => {
    const p = await ouvert({ config: { couleur: 'red;background:url(//x)' } });
    expect(p.page.body.parClasse('tete')[0]!.style.backgroundColor).toBe('#1f2937');
  });

  it('le fichier n’écrit jamais de HTML, et rien n’y ferme la page qui le porte', () => {
    expect(SOURCE).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\b|new Function/);
    expect(SOURCE).not.toMatch(/<\/script|<!--/i);
  });

  it('les mises en forme de WhatsApp et les liens d’un texte', async () => {
    const p = panneau();
    p.serveur.dire('a', { texte: 'Le *devis* est prêt (voir https://exemple.test/d_1_a.pdf). 3*4*5 et _à bientôt_' });
    await p.bulle({ mm: 'ouvrir', jeton: 'j1' });
    const bulle = p.page.body.parClasse('bulle')[1]!;
    expect(bulle.textContent).toBe('Le devis est prêt (voir https://exemple.test/d_1_a.pdf). 3*4*5 et à bientôt');
    expect([...bulle.parTag('strong'), ...bulle.parTag('em')].map((n) => n.textContent)).toEqual(['devis', 'à bientôt']);
    expect(bulle.parTag('a').map((n) => [n.href, n.target, n.rel])).toEqual([['https://exemple.test/d_1_a.pdf', '_blank', 'noopener noreferrer']]);
  });
});

describe('écrire', () => {
  it('🔴 le premier message fait naître le visiteur ; sa preuve va à la seule page qui l’héberge, et porte la suite', async () => {
    const p = await ouvert();
    await p.ecrire('  bonjour ');
    expect(p.posts).toEqual([{ jeton: '', corps: { numero: expect.stringMatching(/^[0-9a-f]{32}$/), texte: 'bonjour', appui: null, ouvertureVue: false, naissance: { cle: expect.stringMatching(/^[0-9a-f]{32}$/), defi: '' } } }]);
    expect(p.parent.recus.at(-1)).toEqual({ message: { mm: 'jeton', jeton: expect.any(String) }, pour: SITE });
    expect([p.fil(), p.suites(), p.champ.value, p.boutons()]).toEqual([['Que cherchez-vous ?', '> bonjour'], ['Envoyé'], '', []]);
    await p.ecrire('encore');
    expect(p.posts[1]).toEqual({ jeton: p.parent.recus.at(-1)!.message.jeton, corps: expect.objectContaining({ texte: 'encore', naissance: null }) });
    // Relus, les siens ne se doublent pas.
    await p.attendre(3000);
    expect(p.fil()).toEqual(['Que cherchez-vous ?', '> bonjour', '> encore']);
  });

  it('🔴 deux messages tapés vite partent l’un après l’autre : un seul visiteur naît', async () => {
    const p = await ouvert();
    await Promise.all([p.ecrire('un'), p.ecrire('deux')]);
    await p.attendre(10);
    expect(p.posts.map((x) => [x.corps.texte, x.corps.naissance === null])).toEqual([['un', false], ['deux', true]]);
  });

  it('Entrée envoie, Maj+Entrée et la saisie d’un accent ou d’un idéogramme non ; un message vide ne part pas', async () => {
    const p = await ouvert();
    p.champ.value = 'bonjour';
    p.champ.recevoir('keydown', { key: 'Enter', shiftKey: true });
    p.champ.recevoir('keydown', { key: 'Enter', isComposing: true });
    await p.attendre(0);
    expect(p.posts).toHaveLength(0);
    p.champ.recevoir('keydown', { key: 'Enter' });
    await p.attendre(0);
    await p.ecrire('   ');
    expect(p.posts).toHaveLength(1);
  });

  it('🔴 une réponse perdue se redemande sous le même numéro et la même clé : il n’arrive qu’une fois', async () => {
    const p = await ouvert();
    p.serveur.envois = [(c) => { p.serveur.recevoir(c); return 'panne'; }];
    await p.ecrire('bonjour');
    await p.attendre(1500);
    expect(p.posts).toHaveLength(2);
    expect(p.posts[1]!.corps).toEqual(p.posts[0]!.corps);
    await p.attendre(3000);
    expect([p.fil(), p.suites()]).toEqual([['Que cherchez-vous ?', '> bonjour'], ['Envoyé']]);
  });

  it('une panne qui dure se dit, et « Réessayer » renvoie le même message', async () => {
    const p = await ouvert();
    p.serveur.envois = ['panne', { statut: 502, corps: {} }];
    await p.ecrire('bonjour');
    await p.attendre(1500);
    expect(p.suites()).toEqual(['Message non envoyé. Réessayer']);
    await p.toucher('Réessayer');
    expect(p.suites()).toEqual(['Envoyé']);
    expect(new Set(p.posts.map((x) => x.corps.numero)).size).toBe(1);
  });

  it('trop de messages : dit, sans insister', async () => {
    const p = await ouvert({}, 'j1');
    p.serveur.envois = [{ statut: 429, corps: { code: 'trop' } }];
    await p.ecrire('bonjour');
    await p.attendre(5000);
    expect(p.posts).toHaveLength(1);
    expect(p.suites()).toEqual(['Trop de messages pour l’instant : réessayez dans quelques minutes. Réessayer']);
  });

  it('le chat s’est fermé entre-temps : il le dit et ne laisse plus écrire', async () => {
    const p = await ouvert({}, 'j1');
    p.serveur.envois = [{ statut: 404, corps: { code: 'indisponible' } }];
    await p.ecrire('bonjour');
    expect([p.etat(), p.page.body.parTag('form')[0]!.hidden]).toEqual(['Le chat est momentanément indisponible.', true]);
    const lus = p.gets.length;
    await p.attendre(60_000);
    expect(p.gets).toHaveLength(lus);
  });

  it('le même, appris en relisant', async () => {
    const p = panneau();
    p.serveur.relectures = [{ statut: 404, corps: { code: 'indisponible' } }];
    await p.bulle({ mm: 'ouvrir', jeton: 'j1' });
    await p.attendre(60_000);
    expect([p.etat(), p.page.body.parTag('form')[0]!.hidden, p.gets.length]).toEqual(['Le chat est momentanément indisponible.', true, 1]);
  });
});

describe('toucher une réponse', () => {
  it('une phrase proposée part comme un message', async () => {
    const p = await ouvert();
    await p.toucher('Un devis');
    expect(p.posts[0]!.corps).toMatchObject({ texte: 'Un devis', appui: null, ouvertureVue: false });
    expect(p.boutons()).toEqual([]);
  });

  it('🔴 un second appui, sur elle ou sur sa voisine, n’envoie rien', async () => {
    const p = panneau();
    p.serveur.dire('a', { texte: 'Lequel ?', boutons: [{ id: 'btn:0', texte: 'Oui' }, { id: 'btn:1', texte: 'Non' }] });
    await p.bulle({ mm: 'ouvrir', jeton: 'j1' });
    for (const b of p.boutons()) { b.cliquer(); b.cliquer(); }
    await p.attendre(5000);
    expect(p.posts.map((x) => x.corps.appui)).toEqual([{ id: 'btn:0', message: 'site:a' }]);
    expect(p.boutons().map((b) => [b.disabled, b.className])).toEqual([[true, 'pris'], [true, '']]);
  });

  it('une ligne de menu et le bouton d’une carte portent leur identifiant et leur message', async () => {
    const p = panneau();
    p.serveur.dire('a', { texte: 'Où ?', liste: { bouton: 'Les villes', lignes: [{ id: 'row:0', titre: 'Lyon', description: 'et autour' }] } });
    p.serveur.dire('b', { texte: '', cartes: [{ texte: 'La rouge', fichier: { type: 'image', adresse: 'x' }, boutons: [{ id: 'card:0:btn:0', texte: 'Je la veux' }] }] });
    await p.bulle({ mm: 'ouvrir', jeton: 'j1' });
    for (const b of p.boutons()) b.cliquer();
    await p.attendre(10);
    expect(p.posts.map((x) => [x.corps.texte, x.corps.appui])).toEqual([['Lyon', { id: 'row:0', message: 'site:a' }], ['Je la veux', { id: 'card:0:btn:0', message: 'site:b' }]]);
  });

  it('une réponse qui n’est plus proposée se dit, sans « Réessayer »', async () => {
    const p = panneau();
    p.serveur.dire('a', { texte: 'Lequel ?', boutons: [{ id: 'btn:0', texte: 'Oui' }] });
    await p.bulle({ mm: 'ouvrir', jeton: 'j1' });
    p.serveur.envois = [{ statut: 409, corps: { code: 'appui' } }];
    await p.toucher('Oui');
    expect(p.suites()).toEqual(['Cette réponse n’est plus disponible : écrivez votre message. ']);
  });
});

describe('joindre un fichier', () => {
  const fichier = (nom: string, type: string, poids = 3): File => new File([new Uint8Array(poids)], nom, { type });
  const PHOTO = fichier('Été à la mer.jpg', 'image/jpeg');

  it('le trombone ouvre le sélecteur, sur les types que la porte prend ; l’envoi de fichiers fermé, il n’existe pas', async () => {
    const p = await ouvert();
    p.trombone()!.cliquer();
    expect([p.selecteur().ouvertParLeScript, p.selecteur().accept, p.selecteur().hidden]).toEqual([true, ACCEPTE, true]);
    const ferme = await ouvert({ config: { fichiers: null } });
    expect([ferme.trombone(), ferme.page.body.parTag('input')]).toEqual([undefined, []]);
  });

  it('🔴 la photo part telle quelle, sous le jeton du visiteur ; il la voit tout de suite, et relue elle ne se double pas', async () => {
    const p = await ouvert({}, 'j1');
    await p.joindre(PHOTO);
    expect(p.posts).toEqual([{ jeton: 'j1', corps: expect.objectContaining({ numero: expect.stringMatching(/^[0-9a-f]{32}$/), nom: 'Été à la mer.jpg', ouvertureVue: false, naissance: null }) }]);
    expect(p.posts[0]!.corps.fichier).toBe(PHOTO);
    const [photo] = p.photos();
    expect([photo!.alt, String(photo!.src).startsWith('blob:'), p.suites()]).toEqual(['Photo', true, ['Envoyé']]);
    // Vidé, le sélecteur reprend le même fichier ; affichée, la photo rend sa mémoire.
    expect(p.selecteur().value).toBe('');
    const rendue = vi.spyOn(URL, 'revokeObjectURL');
    photo!.recevoir('load');
    expect(rendue).toHaveBeenCalledWith(photo!.src);
    rendue.mockRestore();
    await p.attendre(3000);
    expect(p.photos()).toHaveLength(1);
    expect(p.fil()).toHaveLength(2);
  });

  it('🔴 en premier message, elle fait naître le visiteur, l’ouverture sous les yeux ; ce qu’il écrit ensuite attend son jeton', async () => {
    const p = await ouvert({ config: { ouverture: OUVERTURE } });
    await Promise.all([p.joindre(PHOTO), p.ecrire('la voici')]);
    await p.attendre(10);
    expect(p.posts.map(({ corps, jeton }) => [corps.nom ?? corps.texte, corps.ouvertureVue, corps.naissance === null, jeton !== ''])).toEqual([[PHOTO.name, true, false, false], ['la voici', true, true, true]]);
    expect(p.posts[0]!.corps.naissance).toEqual({ cle: expect.stringMatching(/^[0-9a-f]{32}$/), defi: '' });
  });

  it('trop lourd : dit tout de suite, et rien ne part', async () => {
    const p = await ouvert({}, 'j1');
    await p.joindre(fichier('film.mp4', 'video/mp4', POIDS_MAX + 1));
    expect([p.posts, p.fil().length, p.etat()]).toEqual([[], 1, 'Ce fichier est trop lourd : 16 Mo au plus.']);
    await p.joindre(fichier('film.mp4', 'video/mp4', POIDS_MAX));
    expect([p.posts.length, p.etat(), p.fil().at(-1)]).toEqual([1, '', '> Vidéo']);
  });

  it('chaque refus sous son texte ; « Réessayer » seulement quand ça peut marcher', async () => {
    const DITS: [number, string, string][] = [
      [413, 'fichier_lourd', 'Ce fichier est trop lourd : 16 Mo au plus. '],
      [415, 'fichier_refuse', 'Ce type de fichier n’est pas accepté. '],
      [422, 'fichier_lent', 'L’envoi de ce fichier a pris trop de temps. Réessayer'],
      [429, 'trop_de_fichiers', 'Vous avez envoyé beaucoup de fichiers aujourd’hui : réessayez demain. '],
      [503, 'fichiers_fermes', 'L’envoi de fichiers est momentanément indisponible. '],
      [429, 'trop', 'Trop de messages pour l’instant : réessayez dans quelques minutes. Réessayer'],
      [400, 'requete', 'Message non envoyé. Réessayer'],
    ];
    for (const [statut, code, dit] of DITS) {
      const p = await ouvert({}, 'j1');
      p.serveur.envois = [{ statut, corps: { code } }];
      await p.joindre(PHOTO);
      expect([p.posts.length, p.suites()], code).toEqual([1, [dit]]);
    }
  });

  it('🔴 pendant un envoi qui dure, le fil se relit : l’équipe peut lui répondre avant la fin', async () => {
    const p = await ouvert({}, 'j1');
    let finir = (): void => {};
    p.serveur.envois = [(c) => new Promise((rendre) => { finir = () => rendre(p.serveur.recevoir(c)); })];
    await p.joindre(PHOTO);
    p.serveur.dire('r', { texte: 'Je regarde' });
    await p.attendre(10_000);
    expect([p.fil().at(-1), p.suites()]).toEqual(['Je regarde', ['Envoi en cours']]);
    finir();
    await p.attendre(0);
    expect(p.suites()).toEqual(['Envoyé']);
  });

  it('une panne, puis « Réessayer » : le même fichier, sous le même numéro', async () => {
    const p = await ouvert({}, 'j1');
    p.serveur.envois = ['panne', 'panne'];
    await p.joindre(PHOTO);
    await p.attendre(1500);
    await p.toucher('Réessayer');
    expect(p.suites()).toEqual(['Envoyé']);
    expect([p.posts.length, new Set(p.posts.map((x) => x.corps.numero)).size, new Set(p.posts.map((x) => x.corps.fichier)).size]).toEqual([3, 1, 1]);
  });

  it('🔴 un onglet voisin a ouvert la conversation : le fichier qui attendait y part, et se voit encore', async () => {
    const p = await ouvert();
    p.serveur.envois = ['panne'];
    await p.joindre(PHOTO);
    await p.bulle({ mm: 'ouvrir', jeton: 'voisin' });
    await p.attendre(2000);
    expect([p.posts.at(-1)!.jeton, p.posts.at(-1)!.corps.fichier === PHOTO, p.photos().length, p.suites()]).toEqual(['voisin', true, 1, ['Envoyé']]);
  });

  it('relu, il se nomme : ce que c’est, ou le nom d’un document, en texte', async () => {
    const p = panneau();
    const JOINTS = [{ type: 'image' }, { type: 'video' }, { type: 'audio' }, { type: 'document', nom: '<img src=x>.pdf' }];
    JOINTS.forEach((joint, i) => p.serveur.messages.push({ id: `site:${V}:relu${i}`, de: 'visiteur', contenu: { texte: '', joint }, le: Date.now() }));
    await p.bulle({ mm: 'ouvrir', jeton: 'j1' });
    expect(p.fil().slice(1)).toEqual(['> Photo', '> Vidéo', '> Audio', '> <img src=x>.pdf']);
    expect(p.photos()).toEqual([]);
    await p.joindre(fichier('Devis n°3.pdf', 'application/pdf'));
    expect(p.fil().at(-1)).toBe('> Devis n°3.pdf');
  });

  it('une photo que son navigateur ne sait pas montrer : ce que c’est, à sa place', async () => {
    const p = await ouvert({}, 'j1');
    await p.joindre(PHOTO);
    p.photos()[0]!.recevoir('error');
    expect([p.photos(), p.fil().at(-1)]).toEqual([[], '> Photo']);
  });

  it('la conversation effacée pendant l’envoi : un visiteur neuf, et rien dans son champ de texte', async () => {
    const p = await ouvert({}, 'j1');
    p.serveur.envois = [{ statut: 410, corps: { code: 'conversation_effacee' } }];
    await p.joindre(PHOTO);
    expect([p.etat(), p.champ.value, p.photos()]).toEqual(['Votre conversation précédente n’existe plus.', '', []]);
  });
});

describe('un formulaire', () => {
  const champ = (label: string, type: FlowFieldType, sur: Partial<FlowFieldEl> = {}): FlowFieldEl =>
    ({ kind: 'field', key: label.toLowerCase(), label, type, required: false, ...sur });
  const ecran = (elements: FlowElement[], titre = 'Devis', bouton = 'Envoyer'): EcranDuSite => ({ titre, bouton, elements });
  const DEUX = [
    ecran([{ kind: 'heading', text: 'Votre projet' }, champ('Nom', 'text', { required: true }), champ('Pièce', 'radio', { options: ['Cuisine', 'Bain'], required: true }),
      champ('Surface', 'number', { required: true, visibleIf: { fieldKey: 'pièce', op: 'eq', value: 'Cuisine' } })], 'Vous', 'Continuer'),
    ecran([champ('Rappel', 'optin'), champ('Quand', 'dropdown', { options: ['Matin', 'Soir'], required: true, visibleIf: { fieldKey: 'rappel', op: 'eq', value: true } })], 'La suite', 'Recevoir mon devis'),
  ];
  const BOUTON = { texte: 'Commencer', formulaire: '123456' };
  async function propose(ecrans: EcranDuSite[], o: Parameters<typeof panneau>[0] = {}): Promise<Panneau> {
    const p = panneau(o);
    p.serveur.ecrans = ecrans;
    p.serveur.dire('f', { texte: 'Deux questions', boutons: [BOUTON, { id: 'btn:1', texte: 'Plus tard' }] });
    await p.bulle({ mm: 'ouvrir', jeton: 'j1' });
    await p.toucher('Commencer');
    return p;
  }

  it('🔴 il s’ouvre par-dessus le fil, sous le jeton du visiteur ; fermé, il garde ce qui est saisi, et Échap ne ferme que lui', async () => {
    const p = await propose(DEUX);
    expect(p.gets.at(-1)).toEqual({ url: `${CHEMIN}/formulaires/123456?message=site%3Af`, jeton: 'j1' });
    expect(p.montre()).toEqual(['Vous', 'Votre projet', 'Nom', 'Pièce', 'Cuisine', 'Bain']);
    p.saisir('Nom', 'Camille');
    p.page.recevoir('keydown', { key: 'Escape' });
    p.formulaire()!.close();
    expect([p.formulaire(), p.dits().some((m) => m.mm === 'fermer'), p.posts]).toEqual([undefined, false, []]);
    expect(p.boutons()[0]!.aLeFocus, 'le clavier revient au bouton').toBe(true);
    const lectures = p.gets.length;
    await p.toucher('Commencer');
    expect([p.controle('Nom').value, p.gets.length]).toEqual(['Camille', lectures]);
    p.formulaire()!.close();
    p.page.recevoir('keydown', { key: 'Escape' });
    expect(p.dits().at(-1)).toEqual({ mm: 'fermer' });
  });

  it('🔴 deux écrans : on avance, on revient, rien ne se perd ; tout part ensemble, une fois, et le bouton est pris', async () => {
    const p = await propose(DEUX);
    p.saisir('Nom', 'Camille');
    p.saisir('Bain', true);
    expect(await p.continuer()).toBe(true);
    expect(p.montre()).toEqual(['La suite', 'Rappel']);
    p.saisir('Rappel', true);
    p.saisir('Quand', 'Soir');
    p.formulaire()!.parTag('button').find((b) => b.attributs['aria-label'] === 'Écran précédent')!.cliquer();
    expect([p.montre()[0], p.controle('Nom').value]).toEqual(['Vous', 'Camille']);
    await p.continuer();
    expect(await p.continuer()).toBe(true);
    expect(p.posts.map((x) => x.corps)).toMatchObject([{
      texte: 'Formulaire envoyé', appui: null, formulaire: { id: '123456', message: 'site:f', valeurs: { nom: 'Camille', pièce: 'Bain', rappel: true, quand: 'Soir' } },
    }]);
    expect(p.posts[0]!.corps.formulaire!.valeurs).not.toHaveProperty('surface');
    expect(p.fil().at(-1)).toBe('> Formulaire envoyé');
    expect([p.formulaire(), p.boutons().map((b) => [b.disabled, b.className])]).toEqual([undefined, [[true, 'pris'], [true, '']]]);
    p.boutons().forEach((b) => b.cliquer());
    await p.attendre(5000);
    expect(p.posts).toHaveLength(1);
  });

  it('🔴 un champ masqué par sa condition ne retient pas le formulaire et ne part pas, même rempli avant', async () => {
    const p = await propose(DEUX);
    p.saisir('Nom', 'Camille');
    p.saisir('Cuisine', true);
    expect(p.montre()).toContain('Surface');
    expect(await p.continuer()).toBe(false);
    p.saisir('Surface', '12,5');
    p.saisir('Cuisine', false);
    p.saisir('Bain', true);
    expect(p.montre()).not.toContain('Surface');
    expect(await p.continuer()).toBe(true);
    expect(await p.continuer()).toBe(true);
    expect(p.posts[0]!.corps.formulaire!.valeurs).toEqual({ nom: 'Camille', pièce: 'Bain', rappel: false });
  });

  it('ce qui est demandé retient l’envoi : un texte, une case à cocher, un accord', async () => {
    const p = await propose([ecran([
      champ('Nom', 'text', { required: true }), champ('Jours', 'checkbox', { options: ['Lundi', 'Mardi'], required: true }), champ('Accord', 'optin', { required: true }), champ('Note', 'textarea'),
    ])]);
    expect(p.montre()).toEqual(['Devis', 'Nom', 'Jours', 'Lundi', 'Mardi', 'Accord', 'Note (facultatif)']);
    p.saisir('Nom', '   ');
    p.saisir('Accord', true);
    p.saisir('Mardi', true);
    expect([p.controle('Nom').value, await p.continuer()]).toEqual(['', false]);
    p.saisir('Nom', 'Camille');
    p.saisir('Mardi', false);
    expect(await p.continuer()).toBe(false);
    p.saisir('Lundi', true);
    p.saisir('Mardi', true);
    p.saisir('Accord', false);
    expect(await p.continuer()).toBe(false);
    p.saisir('Accord', true);
    expect(await p.continuer()).toBe(true);
    expect(p.posts[0]!.corps.formulaire!.valeurs).toMatchObject({ nom: 'Camille', jours: ['Lundi', 'Mardi'], accord: true });
  });

  it('🔴 le navigateur et le serveur jugent pareil : ce que l’un laisse partir, l’autre le garde', async () => {
    const CAS: [FlowFieldType, string[]][] = [
      ['email', ['a@b.fr', 'a@b', 'a b@c.fr', 'deux@a.fr@b.fr']], ['phone', ['06 12 34 56 78', '+33 (0)6.12-34/56', '12345', 'appelez-moi', '0612345678 poste 3']],
      ['number', ['12', '-3', '12,5', '1.25', '12.', 'douze', '1e3']], ['passcode', ['0042', '12a', '-1']], ['date', ['2026-12-24']],
      ['text', ['x'.repeat(80)]], ['textarea', ['x'.repeat(600)]],
    ];
    for (const [type, valeurs] of CAS) {
      const ecrans = [ecran([champ('Valeur', type)])];
      const p = await propose(ecrans);
      for (const valeur of valeurs) {
        p.saisir('Valeur', valeur);
        expect(p.controle('Valeur').valide(), `${type} « ${valeur} »`).toBe(validerReponse(ecrans, { valeur }) !== null);
      }
      if (type === 'text' || type === 'textarea') expect(p.controle('Valeur').maxLength).toBe(valeurs[0]!.length);
      expect(validerReponse(ecrans, { valeur: 'x'.repeat(601) })).toBeNull();
    }
  });

  it('refusé par le serveur : « Corriger » rouvre le formulaire tel qu’il était, et le message raté s’efface', async () => {
    const p = await propose([ecran([champ('Nom', 'text', { required: true })])]);
    p.saisir('Nom', 'Camille');
    p.serveur.envois = [{ statut: 422, corps: { code: 'formulaire' } }];
    await p.continuer();
    expect(p.suites()).toEqual(['Une réponse ne suit pas le formulaire. Corriger']);
    await p.toucher('Corriger');
    expect([p.controle('Nom').value, p.fil()]).toEqual(['Camille', ['Que cherchez-vous ?', 'Deux questions']]);
    await p.continuer();
    expect([p.posts.length, new Set(p.posts.map((x) => x.corps.numero)).size, p.fil().at(-1)]).toEqual([2, 2, '> Formulaire envoyé']);
  });

  it('une panne pendant l’envoi : « Réessayer » renvoie les mêmes réponses sous le même numéro', async () => {
    const p = await propose([ecran([champ('Nom', 'text')])]);
    p.saisir('Nom', 'Camille');
    p.serveur.envois = ['panne', 'panne'];
    await p.continuer();
    await p.attendre(1500);
    await p.toucher('Réessayer');
    expect(p.posts).toHaveLength(3);
    expect(new Set(p.posts.map((x) => JSON.stringify(x.corps))).size).toBe(1);
  });

  it('un navigateur sans `dialog` (un iPhone d’avant 2022) : dit quoi faire, au lieu d’un bouton muet', async () => {
    const { showModal } = Noeud.prototype;
    (Noeud.prototype as { showModal?: unknown }).showModal = undefined;
    try {
      const p = await propose(DEUX);
      expect([p.etat(), p.page.body.parTag('dialog')]).toEqual(['Ce formulaire n’est plus disponible : écrivez votre message.', []]);
    } finally {
      Noeud.prototype.showModal = showModal;
    }
  });

  it('il ne s’ouvre pas : dit pourquoi, et le bouton se touche encore si ça peut marcher', async () => {
    const p = panneau();
    p.serveur.ecrans = DEUX;
    p.serveur.dire('f', { texte: 'Deux questions', boutons: [BOUTON] });
    await p.bulle({ mm: 'ouvrir', jeton: 'j1' });
    for (const [reponse, dit] of [
      ['panne', 'Le formulaire ne s’est pas ouvert : réessayez.'], [{ statut: 429, corps: { code: 'trop' } }, 'Trop de messages pour l’instant : réessayez dans quelques minutes.'],
      [{ statut: 409, corps: { code: 'appui' } }, 'Ce formulaire n’est plus disponible : écrivez votre message.'],
    ] as const) {
      p.serveur.ouvertures = [reponse];
      await p.toucher('Commencer');
      expect([p.formulaire(), p.etat(), p.boutons()[0]!.disabled]).toEqual([undefined, dit, false]);
    }
    await p.toucher('Commencer');
    expect([p.montre()[0], p.etat()]).toEqual(['Vous', '']);
  });

  it('🔴 « Nouvelle conversation » ferme et oublie le formulaire, même en train de s’ouvrir', async () => {
    const p = await propose(DEUX);
    p.saisir('Nom', 'Camille');
    await p.toucher('Nouvelle conversation');
    expect(p.page.body.parTag('dialog')).toEqual([]);
    p.page.recevoir('keydown', { key: 'Escape' });
    expect(p.dits().at(-1)).toEqual({ mm: 'fermer' });

    const lent = panneau();
    lent.serveur.dire('f', { texte: 'Deux questions', boutons: [BOUTON] });
    await lent.bulle({ mm: 'ouvrir', jeton: 'j1' });
    lent.boutons()[0]!.cliquer();
    lent.page.body.parTag('button').find((b) => b.textContent === 'Nouvelle conversation')!.cliquer();
    await lent.attendre(0);
    expect(lent.page.body.parTag('dialog')).toEqual([]);
  });

  it('🔴 effacée pendant l’envoi : « Formulaire envoyé » n’est pas remis dans son champ de texte', async () => {
    const p = await propose([ecran([champ('Nom', 'text')])]);
    p.serveur.envois = [{ statut: 410, corps: { code: 'conversation_effacee' } }];
    await p.continuer();
    expect([p.champ.value, p.etat()]).toEqual(['', 'Votre conversation précédente n’existe plus.']);
  });

  it('🔴 rien n’y est exécuté : titres, textes, libellés, choix en texte ; une image, jamais une adresse', async () => {
    const H = '<img src=x onerror=alert(1)>';
    const p = await propose([ecran([
      { kind: 'heading', text: H }, { kind: 'caption', text: H }, { kind: 'image', src: '/9j/4AAQ' }, { kind: 'image', src: 'iVBORw0KGgo' },
      champ(H, 'text', { key: 'a' }), champ('Choix', 'radio', { options: [H] }), champ('Liste', 'dropdown', { options: [H] }), champ('Accord', 'optin', { label: H }),
    ], H, H)]);
    const d = p.formulaire()!;
    expect(d.parTag('img').map((n) => n.src)).toEqual(['data:image/jpeg;base64,/9j/4AAQ', 'data:image/png;base64,iVBORw0KGgo']);
    expect(d.tous().filter((n) => n.tag === 'script')).toEqual([]);
    expect(d.parTag('option').map((n) => [n.textContent, n.value])).toEqual([['Choisir', ''], [H, H]]);
    expect(d.textContent).toContain(H);
  });
});

describe('le premier message du scénario, montré avant d’être envoyé', () => {
  const ecritPar = (p: Panneau) => { p.serveur.envois = [(c) => { p.serveur.dire('ouverture', OUVERTURE); return p.serveur.recevoir(c); }]; };

  it('🔴 il remplace l’accueil, et n’est pas doublé quand le serveur l’a écrit', async () => {
    const p = await ouvert({ config: { ouverture: OUVERTURE } });
    expect([p.fil(), p.boutons().map((b) => b.textContent), p.gets]).toEqual([['Quel projet ?'], ['Cuisine', 'Salle de bain'], []]);
    ecritPar(p);
    await p.toucher('Cuisine');
    expect(p.posts[0]!.corps).toMatchObject({ texte: 'Cuisine', appui: { id: 'btn:0', message: null }, ouvertureVue: true });
    await p.attendre(3000);
    expect(p.fil()).toEqual(['Quel projet ?', '> Cuisine']);
  });

  it('il écrit au lieu de toucher : le message y répond, et un appui plus tard porte le vrai identifiant', async () => {
    const p = await ouvert({ config: { ouverture: OUVERTURE } });
    ecritPar(p);
    await p.ecrire('une question d’abord');
    expect(p.posts[0]!.corps).toMatchObject({ appui: null, ouvertureVue: true });
    await p.attendre(3000);
    expect(p.fil()).toEqual(['Quel projet ?', '> une question d’abord']);
    await p.toucher('Cuisine');
    expect(p.posts[1]!.corps).toMatchObject({ appui: { id: 'btn:0', message: 'site:ouverture' }, ouvertureVue: false });
  });

  it('celui qui revient ne la revoit pas en double : son fil la porte déjà', async () => {
    const p = panneau({ config: { ouverture: OUVERTURE } });
    p.serveur.dire('ouverture', OUVERTURE);
    await p.bulle({ mm: 'ouvrir', jeton: 'j1' });
    expect(p.fil()).toEqual(['Quel projet ?']);
  });
});

describe('🔴 la conversation effacée, ou reprise ailleurs', () => {
  it('effacée pendant qu’il écrit : un visiteur neuf, son texte rendu, et la bulle oublie l’ancien', async () => {
    const p = await ouvert({}, 'j1');
    p.serveur.envois = [{ statut: 410, corps: { code: 'conversation_effacee' } }];
    await p.ecrire('mon texte');
    expect([p.champ.value, p.etat(), p.fil()]).toEqual(['mon texte', 'Votre conversation précédente n’existe plus.', ['Que cherchez-vous ?']]);
    expect(p.dits()).toContainEqual({ mm: 'oublier' });
    await p.ecrire('mon texte');
    expect(p.posts[1]).toMatchObject({ jeton: '', corps: { naissance: { cle: expect.any(String) } } });
    expect(p.etat()).toBe('');
  });

  it('effacée pendant qu’il lit', async () => {
    const p = panneau();
    p.serveur.relectures = [{ statut: 410, corps: { code: 'conversation_effacee' } }];
    await p.bulle({ mm: 'ouvrir', jeton: 'j1' });
    expect([p.fil(), p.boutons().length, p.dits().at(-1)]).toEqual([['Que cherchez-vous ?'], 2, { mm: 'oublier' }]);
    await p.attendre(60_000);
    expect(p.gets).toHaveLength(1);
  });

  it('« Nouvelle conversation » : deux visiteurs, deux clés, et rien de l’ancienne', async () => {
    const p = await ouvert();
    await p.ecrire('bonjour');
    await p.toucher('Nouvelle conversation');
    expect([p.fil(), p.dits().at(-1)]).toEqual([['Que cherchez-vous ?'], { mm: 'oublier' }]);
    await p.ecrire('autre chose');
    expect(new Set(p.posts.map((x) => x.corps.naissance?.cle)).size).toBe(2);
  });

  it('🔴 la réponse d’une conversation oubliée ne se pose pas dans la suivante', async () => {
    const p = panneau();
    p.serveur.dire('ancien', { texte: 'ancien secret' });
    const premiere = p.bulle({ mm: 'ouvrir', jeton: 'j1' });
    p.page.body.parTag('button').find((b) => b.textContent === 'Nouvelle conversation')!.cliquer();
    await premiere;
    await p.attendre(5000);
    expect(p.fil()).toEqual(['Que cherchez-vous ?']);
  });

  it('un onglet voisin a ouvert la conversation : celui-ci la rejoint, et ce qu’il écrivait y part', async () => {
    const p = await ouvert();
    p.serveur.envois = ['panne', 'panne'];
    void p.ecrire('écrit ici');
    await p.attendre(10);
    p.serveur.dire('voisin', { texte: 'dit dans l’autre onglet' });
    p.serveur.envois = [];
    await p.bulle({ mm: 'ouvrir', jeton: 'voisin' });
    await p.attendre(3000);
    expect(p.fil()).toEqual(expect.arrayContaining(['dit dans l’autre onglet', '> écrit ici']));
    expect(p.fil().filter((t) => t === '> écrit ici')).toHaveLength(1);
    expect(p.posts.at(-1)).toMatchObject({ jeton: 'voisin', corps: { texte: 'écrit ici', naissance: null } });
  });
});

describe('relire', () => {
  it('🔴 fermé, le fil ne se relit plus ; rouvert, tout de suite, depuis là où il en était ; onglet caché, rien ne part', async () => {
    const p = await ouvert({}, 'j1');
    await p.ecrire('bonjour');
    const duFil = () => p.gets.filter((g) => !g.url.endsWith('?ferme=1'));
    await p.bulle({ mm: 'fermer' });
    const lus = duFil().length;
    await p.attendre(60_000);
    p.page.recevoir('visibilitychange');
    await p.attendre(0);
    expect(duFil()).toHaveLength(lus);
    p.fenetre.recevoir('message', { data: { mm: 'ouvrir', jeton: 'j1' }, source: p.parent, origin: SITE });
    expect(p.fil()).toEqual(['Que cherchez-vous ?', '> bonjour']);
    await p.attendre(0);
    expect(duFil().map((g) => g.url.includes('?depuis='))).toEqual([false, ...Array<boolean>(lus).fill(true)]);
    const lusAvant = p.gets.length;
    p.page.hidden = true;
    await p.attendre(60_000);
    expect(p.gets.length).toBeLessThanOrEqual(lusAvant + 1);
    const caches = p.gets.length;
    await p.attendre(60_000);
    expect(p.gets).toHaveLength(caches);
    p.page.hidden = false;
    p.page.recevoir('visibilitychange');
    await p.attendre(0);
    expect(p.gets).toHaveLength(caches + 1);
  });

  it('plus vite quand une réponse est attendue, plus lentement dans le silence', async () => {
    const p = await ouvert({}, 'j1');
    const pendant = async (ms: number) => { const n = p.gets.length; await p.attendre(ms); return p.gets.length - n; };
    await p.ecrire('bonjour');
    expect(await pendant(7000)).toBeGreaterThanOrEqual(9);
    expect(await pendant(60_000)).toBeLessThanOrEqual(31);
    await p.attendre(5 * 60_000);
    expect(await pendant(60_000)).toBeLessThanOrEqual(6);
  });

  it('un serveur qui dit « trop » ou qui tombe est laissé tranquille, puis la suite arrive', async () => {
    const p = await ouvert({}, 'j1');
    p.serveur.relectures = [{ statut: 429, corps: { code: 'trop' } }, 'panne'];
    await p.attendre(2000);
    const n = p.gets.length;
    await p.attendre(29_000);
    expect(p.gets).toHaveLength(n);
    p.serveur.dire('a', { texte: 'enfin' });
    await p.attendre(12_000);
    expect(p.fil()).toContain('enfin');
  });

  it('les trois points : seulement si un robot répond, tant que rien n’arrive, quarante-cinq secondes au plus', async () => {
    const p = await ouvert({}, 'j1');
    p.serveur.robot = true;
    await p.attendre(2100);
    expect(p.points()).toBe(false);
    await p.ecrire('bonjour');
    await p.attendre(800);
    expect(p.points()).toBe(true);
    p.serveur.dire('a', { texte: 'Bonjour !' });
    await p.attendre(2100);
    expect(p.points()).toBe(false);
    await p.ecrire('et encore');
    await p.attendre(60_000);
    expect(p.points()).toBe(false);
    p.serveur.robot = false;
    await p.ecrire('une personne ?');
    await p.attendre(800);
    expect(p.points()).toBe(false);
  });

  it('l’adresse d’un fichier se renouvelle, sauf sur ce qui est déjà affiché', async () => {
    const p = panneau();
    const image = (adresse: string): ContenuDuSite => ({ texte: '', fichier: { type: 'image', adresse, nom: 'Plan' } });
    p.serveur.dire('a', image('a.1'));
    p.serveur.dire('b', image('b.1'));
    await p.bulle({ mm: 'ouvrir', jeton: 'j1' });
    const [a, b] = p.page.body.parTag('img');
    expect([a!.src, a!.alt]).toEqual([`${CHEMIN}/fichiers/a.1`, 'Plan']);
    a!.naturalWidth = 300;
    p.serveur.messages[0]!.contenu = image('a.2');
    p.serveur.messages[1]!.contenu = image('b.2');
    await p.attendre(11 * 60_000);
    expect([a!.src, b!.src]).toEqual([`${CHEMIN}/fichiers/a.1`, `${CHEMIN}/fichiers/b.2`]);
  });

  it('il lisait plus haut : un message qui arrive ne le ramène pas en bas ; en bas, il suit', async () => {
    const p = await ouvert({}, 'j1');
    const fil = p.page.body.parClasse('fil')[0]!;
    Object.assign(fil, { scrollHeight: 2000, clientHeight: 400, scrollTop: 100 });
    fil.recevoir('scroll');
    p.serveur.dire('a', { texte: 'nouveau' });
    await p.attendre(2100);
    expect(fil.scrollTop).toBe(100);
    fil.scrollTop = 1600;
    fil.recevoir('scroll');
    p.serveur.dire('b', { texte: 'encore' });
    await p.attendre(2100);
    expect(fil.scrollTop).toBe(2000);
  });
});

describe('refermé, il veille', () => {
  const VU = `${CHEMIN}/messages?ferme=1`;
  const vus = (p: Panneau) => p.gets.filter((g) => g.url === VU).length;
  const dit = (p: Panneau) => p.dits().filter((m) => m.mm === 'nonvus');

  it('🔴 la bulle apprend combien de messages l’attendent et le début du dernier : cinq secondes après, puis toutes les trente', async () => {
    const p = await ouvert({}, 'j1');
    await p.bulle({ mm: 'fermer' });
    p.serveur.nonVus = { combien: 2, texte: 'Oui, sous *trois jours*.' };
    await p.attendre(4900);
    expect(vus(p)).toBe(0);
    await p.attendre(200);
    expect(dit(p)).toEqual([{ mm: 'nonvus', combien: 2, texte: 'Boutique : Oui, sous trois jours.' }]);
    await p.attendre(60_000);
    expect(vus(p)).toBe(3);
    // Rien de tout ça ne touche au fil, ni au clavier.
    expect([p.fil(), p.champ.aLeFocus]).toEqual([['Que cherchez-vous ?'], false]);
    // Lus ailleurs : le point s'éteint.
    p.serveur.nonVus = { combien: 0, texte: null };
    await p.attendre(30_000);
    expect(dit(p).at(-1)).toMatchObject({ combien: 0 });
  });

  it('🔴 la page suivante du site : il veille sans s’ouvrir, puis ouvert montre tout le fil', async () => {
    const p = panneau({ config: { defi: 'cle' } });
    p.serveur.dire('a', { texte: 'Oui, sous trois jours.' });
    p.serveur.nonVus = { combien: 1, texte: 'Oui, sous trois jours.' };
    await p.bulle({ mm: 'veiller', jeton: 'j1' });
    expect([p.gets.map((g) => [g.url, g.jeton]), dit(p).length, p.champ.aLeFocus]).toEqual([[[VU, 'j1']], 1, false]);
    await p.bulle({ mm: 'ouvrir', jeton: 'j1', geste: true });
    expect([p.gets.at(-1)!.url, p.fil(), p.champ.aLeFocus]).toEqual([`${CHEMIN}/messages`, ['Que cherchez-vous ?', 'Oui, sous trois jours.'], true]);
    // Il a déjà parlé : ni phrases proposées, ni vérification.
    expect([p.boutons(), p.page.head.parTag('script')]).toEqual([[], []]);
    await p.attendre(60_000);
    expect(vus(p)).toBe(1);
  });

  it('qui n’a rien dit ne coûte rien : aucune relecture, fermé ou non', async () => {
    const p = await ouvert();
    await p.bulle({ mm: 'fermer' });
    await p.bulle({ mm: 'veiller', jeton: null });
    await p.attendre(120_000);
    expect(p.gets).toEqual([]);
  });

  it('onglet caché, il se tait ; revenu, il regarde tout de suite ; ouvert pendant qu’il regarde, il n’annonce rien', async () => {
    const p = await ouvert({}, 'j1');
    await p.bulle({ mm: 'fermer' });
    p.page.hidden = true;
    await p.attendre(120_000);
    expect(vus(p)).toBe(0);
    p.serveur.nonVus = { combien: 1, texte: 'Oui' };
    p.page.hidden = false;
    p.page.recevoir('visibilitychange');
    p.fenetre.recevoir('message', { data: { mm: 'ouvrir', jeton: 'j1' }, source: p.parent, origin: SITE });
    await p.attendre(0);
    expect([vus(p), dit(p)]).toEqual([1, []]);
  });

  it('une photo n’a pas de texte ; en anglais ; sans nom d’entreprise', async () => {
    const annonce = async (o: Parameters<typeof panneau>[0], texte: string | null) => {
      const p = panneau(o);
      p.serveur.nonVus = { combien: 1, texte };
      await p.bulle({ mm: 'veiller', jeton: 'j1' });
      return dit(p)[0]!.texte;
    };
    expect(await annonce({}, null)).toBe('Boutique : Nouveau message');
    expect(await annonce({ langues: ['de'] }, null)).toBe('Boutique: New message');
    expect(await annonce({ config: { nom: null } }, 'Oui')).toBe('Oui');
  });

  it('sa conversation n’existe plus : la bulle l’oublie, il ne regarde plus ; le chat est retiré : non plus', async () => {
    for (const [statut, code, reste] of [[410, 'conversation_effacee', 'oublier'], [404, 'indisponible', 'page']] as const) {
      const p = panneau();
      p.serveur.relectures = [{ statut, corps: { code } }];
      await p.bulle({ mm: 'veiller', jeton: 'j1' });
      await p.attendre(120_000);
      expect([p.gets.length, p.dits().at(-1)!.mm]).toEqual([1, reste]);
    }
  });

  it('un onglet voisin ouvre une autre conversation : c’est elle qu’il surveille', async () => {
    const p = await ouvert({}, 'j1');
    await p.bulle({ mm: 'fermer' });
    await p.bulle({ mm: 'veiller', jeton: 'j2' });
    expect(p.gets.at(-1)).toMatchObject({ url: VU, jeton: 'j2' });
  });
});

describe('la page du site où il est', () => {
  it('🔴 elle part avec chaque relecture, telle que la bulle la dit à cet instant ; ce qui ne tient pas dans un en-tête ne part pas', async () => {
    const p = panneau();
    await p.bulle({ mm: 'ouvrir', jeton: 'j1', page: '/canapes/lin' });
    expect(p.dits()).toEqual([{ mm: 'pret' }, { mm: 'page' }]);
    await p.bulle({ mm: 'page', page: '/panier' });
    await p.attendre(2100);
    for (const page of ['/panier\r\nx-autre: 1', '/été', 'https://ailleurs.test/', `/${'a'.repeat(600)}`, { a: 1 }]) {
      await p.bulle({ mm: 'page', page });
      await p.attendre(2100);
    }
    // Sans page, la dernière connue serait fausse : rien ne part.
    expect(p.gets.map((g) => g.page).slice(0, 2)).toEqual(['/canapes/lin', '/panier']);
    expect(p.gets.slice(2, 6).map((g) => g.page)).toEqual([undefined, undefined, undefined, undefined]);
  });
});

describe('l’équipe est fermée', () => {
  /** Dans `jours` jours, à cette heure de l'horloge du visiteur. */
  const dans = (jours: number, h: number, m = 0) => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + jours, h, m).getTime(); };
  const dernier = (p: Panneau) => { const n = p.page.body.parClasse('fil')[0]!.enfants.at(-1)!; return n.hidden === true ? '' : n.textContent; };

  it('🔴 à elle de répondre : sous ce qui s’est dit, quand elle reprend ; quelqu’un répond, la ligne s’efface', async () => {
    const p = await ouvert({}, 'j1');
    await p.ecrire('Vous livrez ?');
    p.serveur.reprise = dans(4, 9);
    await p.attendre(800);
    expect([p.fil().at(-1), dernier(p)]).toEqual(['> Vous livrez ?', 'Notre équipe reprend lundi à 9 h.']);
    p.serveur.reprise = undefined;
    p.serveur.dire('a', { texte: 'Oui.' });
    await p.attendre(2100);
    expect([p.fil().at(-1), dernier(p)]).toEqual(['Oui.', '']);
  });

  it('dans les mots du visiteur : tout à l’heure, demain, un jour de la semaine, une date', async () => {
    const dite = async (reprise: number, langue: string) => {
      const p = panneau({ langues: [langue] });
      p.serveur.reprise = reprise;
      await p.bulle({ mm: 'ouvrir', jeton: 'j1' });
      return dernier(p);
    };
    const fr = ['à 23 h 30', 'demain à 9 h', 'mercredi à 14 h 05', 'jeudi 31 décembre à 9 h', 'vendredi 1er janvier à 9 h'];
    const en = ['at 11:30 PM', 'tomorrow at 9 AM', 'Wednesday at 2:05 PM', 'Thursday, December 31 at 9 AM', 'Friday, January 1 at 9 AM'];
    const quand = [dans(0, 23, 30), dans(1, 9), dans(6, 14, 5), dans(7, 9), dans(8, 9)];
    for (const [i, reprise] of quand.entries()) {
      expect([await dite(reprise, 'fr'), await dite(reprise, 'en')]).toEqual([`Notre équipe reprend ${fr[i]}.`, `Our team is back ${en[i]}.`]);
    }
  });

  it('« Nouvelle conversation » l’efface', async () => {
    const p = await ouvert({}, 'j1');
    p.serveur.reprise = dans(1, 9);
    await p.attendre(2100);
    expect(dernier(p)).not.toBe('');
    await p.toucher('Nouvelle conversation');
    expect(dernier(p)).toBe('');
  });
});

describe('le défi de Cloudflare, au premier message seulement', () => {
  function avecTurnstile(p: Panneau) {
    const t = { render: vi.fn((_n: unknown, _o: Record<string, unknown>) => 'cadre-1'), reset: vi.fn(), remove: vi.fn() };
    p.fenetre.turnstile = t;
    (p.fenetre.mmDefi as () => void)();
    const o = t.render.mock.calls[0]![1] as { sitekey: string; callback(j: string): void; 'error-callback'(): void; 'expired-callback'(): void };
    return { ...t, ...o };
  }
  const scripts = (p: Panneau) => p.page.head.enfants.map((n) => String(n.src).split('?')[0]);

  it('🔴 son script ne se charge que si le chat s’ouvre, et pour qui n’a pas encore de conversation', async () => {
    const p = panneau({ config: { defi: '0xCLE' } });
    expect(scripts(p)).toEqual([]);
    await p.bulle({ mm: 'ouvrir', jeton: null });
    expect(scripts(p)).toEqual(['https://challenges.cloudflare.com/turnstile/v0/api.js']);
    expect(scripts(await ouvert({ config: { defi: '0xCLE' } }, 'j1'))).toEqual([]);
    expect(scripts(await ouvert())).toEqual([]);
  });

  it('le message attend la preuve, la porte une fois, puis le défi s’en va', async () => {
    const p = await ouvert({ config: { defi: '0xCLE' } });
    await p.ecrire('bonjour');
    expect(p.posts).toHaveLength(0);
    const t = avecTurnstile(p);
    expect(t.sitekey).toBe('0xCLE');
    t.callback('preuve-1');
    await p.attendre(0);
    expect(p.posts.map((x) => x.corps.naissance?.defi)).toEqual(['preuve-1']);
    expect(t.remove).toHaveBeenCalledWith('cadre-1');
  });

  it('refusée, une preuve ne resert pas : une nouvelle est demandée, puis le refus se dit', async () => {
    const p = await ouvert({ config: { defi: '0xCLE' } });
    const t = avecTurnstile(p);
    t.callback('usée');
    p.serveur.envois = [{ statut: 403, corps: { code: 'defi' } }, { statut: 403, corps: { code: 'defi' } }];
    await p.ecrire('bonjour');
    expect(t.reset).toHaveBeenCalledWith('cadre-1');
    await p.attendre(1500);
    t.callback('neuve');
    await p.attendre(0);
    expect(p.posts.map((x) => x.corps.naissance?.defi)).toEqual(['usée', 'neuve']);
    expect(p.suites()).toEqual(['La vérification anti-robot n’a pas abouti. Réessayer']);
  });

  it('un bloqueur empêche Cloudflare de se charger : le message le dit au lieu d’attendre sans fin', async () => {
    const p = await ouvert({ config: { defi: '0xCLE' } });
    p.page.head.enfants[0]!.recevoir('error');
    await p.ecrire('bonjour');
    p.page.head.enfants[0]!.recevoir('error');
    await p.attendre(1500);
    p.page.head.enfants[0]!.recevoir('error');
    await p.attendre(0);
    expect(p.posts).toHaveLength(0);
    expect(p.suites()).toEqual(['La vérification anti-robot n’a pas abouti. Réessayer']);
  });
});
