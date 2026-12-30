import { describe, it, expect } from 'vitest';
import { GUIDE_NUMERO } from '../scripts/vitrine/aide-pages';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PRIX_NUMERO_HT_CENTIMES } from '../src/stripe/abonnement';
import { PRIX_BUSINESS_HT_CENTIMES } from '../src/offres/offres';
import { MAGASINS, PRIX_NUMERO_AFFICHE_HT_CENTIMES, TEXTES_TUNNEL, demandeDe, type Origine } from '../scripts/vitrine/tunnel-textes';
import { DEMARRER, TEXTES_DEMARRER, profondeurTunnel } from '../scripts/vitrine/tunnel';
import { TEXTES_CARREFOUR, type Langue } from '../scripts/vitrine/cas-textes';
import { JUMELLES } from '../scripts/vitrine/anglais';
import { JUMELLES_PT } from '../scripts/vitrine/jumelles-pt';
import { ENTREES } from '../web/lib/registre-vitrine';
import { fichierDe } from '../scripts/vitrine/cas';
import { ADRESSE_MCP, AUTORISATION_CODEX, COMMANDES_CODEX, COMMANDES_PLUGIN, SERVEUR_PLUGIN_MCP } from '../web/lib/demarrer';
import { FENETRE_COMPTE_META, IPHONE_WHATSAPP_BUSINESS } from '../web/lib/questions-numero';
import { commandeHtml } from '../scripts/vitrine/tunnel';
import { FAQ } from '../src/aide/faq';
import { ETAPES_NUMERO_FOURNI } from '../web/lib/partage/etapes-numero-fourni';
import { lire, pagesHtml, texte, vue } from './vitrine-lecture';

/**
 * LE TUNNEL DU NUMÉRO WHATSAPP (l'arbre de Julien du 2026-10-30, plan `docs/superpowers/plans/2026-10-30-tunnel-numero-generique.md`) :
 * le même sur la page « Démarrer », Boutiques Shopify et SaaS et app builders. Que chaque page soit égale à sa génération,
 * `tests/vitrine-cas.test.ts` le tient ; ici, ce que le tunnel PROMET et ce qu'il ne dit plus.
 *
 * 🔴 Plus aucune voie qui ne fait que répondre (le numéro relié par code) : Julien, 2026-10-30, « on supprime une bonne
 * fois pour toutes l'option QR code ». Chaque issue mène à un numéro de l'API officielle.
 */
const shopify = ENTREES.find((e) => e.cle === 'shopify')!;
/** Chaque page qui porte le tunnel, sa langue et la page d'origine que sa demande à coller reprend. */
const PAGES: ReadonlyArray<{ adresse: string; langue: Langue; origine: Origine }> = [
  { adresse: DEMARRER.fr, langue: 'fr', origine: 'generique' },
  { adresse: DEMARRER.en, langue: 'en', origine: 'generique' },
  { adresse: shopify.fr.adresse, langue: 'fr', origine: 'shopify' },
  { adresse: shopify.en.adresse, langue: 'en', origine: 'shopify' },
  { adresse: TEXTES_CARREFOUR.fr.adresse, langue: 'fr', origine: 'saas' },
  { adresse: TEXTES_CARREFOUR.en.adresse, langue: 'en', origine: 'saas' },
];
const corps = (html: string): string => texte(html
  .replace(/<header class="cadre entete">[\s\S]*?<\/header>/, '')
  .replace(/<footer class="pied">[\s\S]*?<\/footer>/, '')
  .replace(/<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>|<!--[\s\S]*?-->/g, ''));
const guide = (html: string): string => html.match(/<div class="bt-guide" data-guide-numero data-prix>[\s\S]*?<\/details>\n {6}<\/div>/)?.[0] ?? '';
/** Les commandes d'un morceau de HTML, dans l'ordre, telles qu'on les copie : balises (`<wbr>`) retirées, entités décodées. */
const codes = (h: string): string[] => [...h.matchAll(/<code>([\s\S]*?)<\/code>/g)].map((m) => texte(m[1]!));
/** Ce qu'on choisit dans une liste plutôt qu'on ne le tape (`.bt-choix`), dans l'ordre et tel qu'on le lit. */
const choix = (h: string): string[] => [...h.matchAll(/<span class="bt-choix">([\s\S]*?)<\/span>/g)].map((m) => texte(m[1]!));
/** Le texte que le HTML affiche, entités décodées : une demande se compare à ce que « Copier » met dans le presse-papiers. */
const affiche = (h: string): string => h.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');

describe('le tunnel du numéro WhatsApp', () => {
  it('le numéro fourni cite le prix du code', () => {
    expect(PRIX_NUMERO_AFFICHE_HT_CENTIMES).toBe(PRIX_NUMERO_HT_CENTIMES);
    // Dans la demande à coller (2026-12-30, plus de paragraphe de prix au bout du tunnel) : payé en Free et en Solo, inclus en Pro.
    for (const [langue, prix, inclus] of [['fr', /3,50.€ par mois/, /inclus en formule Pro/], ['en', /€3\.50 a month/, /included in Pro/]] as const) {
      const { free, pro, solo } = TEXTES_TUNNEL[langue].issues.find((x) => x.id === 'fourni')!.numero!;
      for (const d of [free, solo]) expect(affiche(d!), langue).toMatch(prix);
      expect(affiche(pro!), langue).toMatch(inclus);
      expect(corps(lire(fichierDe(DEMARRER[langue]))), langue).toMatch(prix);
    }
  });

  it('est posé, une seule fois, sur chaque page qui le porte, et nulle part ailleurs', () => {
    for (const p of PAGES) expect(lire(fichierDe(p.adresse)).split('data-guide-numero').length - 1, p.adresse).toBe(1);
    const avec = pagesHtml().filter((x) => lire(x).includes('data-guide-numero')).sort();
    // Le guide du centre d'aide (lot 4a) le porte aussi, à partir de « Qui paie vos messages à Meta ? », dans ses deux langues.
    const guide = (['fr', 'en'] as const).map((l) => fichierDe(GUIDE_NUMERO[l]));
    for (const g of guide) expect(lire(g).split('data-guide-numero').length - 1, g).toBe(1);
    // La vitrine portugaise (2026-12-17) le porte sur les jumelles portugaises de ces pages, traduites depuis le français.
    const portugaises = [...PAGES.filter((p) => p.langue === 'fr').map((p) => p.adresse), GUIDE_NUMERO.fr].map((a) => fichierDe(JUMELLES_PT[a]!));
    expect(avec).toEqual([...PAGES.map((p) => fichierDe(p.adresse)), ...guide, ...portugaises].sort());
  });

  it('est un arbre : chaque réponse mène quelque part, tout se rejoint, rien ne boucle, et les deux langues ont le même', () => {
    for (const langue of ['fr', 'en'] as const) {
      const { questions, issues } = TEXTES_TUNNEL[langue];
      const qIds = questions.map((q) => q.id);
      const iIds = issues.map((x) => x.id);
      expect(new Set([...qIds, ...iIds]).size, `${langue} : identifiants uniques`).toBe(qIds.length + iIds.length);
      const atteints = new Set<string>();
      const parcourir = (id: string, chemin: readonly string[]): void => {
        expect(chemin, `${langue} : boucle sur ${id}`).not.toContain(id);
        atteints.add(id);
        const q = questions.find((x) => x.id === id);
        if (!q) {
          expect(iIds, `${langue} : ${id} n'est ni une question ni une issue`).toContain(id);
          return;
        }
        // Une seule réponse sans destination, et seulement si la question a une aide à déplier ; une réponse grisée n'en
        // a pas encore, et dit pourquoi pour chaque formule qui mène à sa question (Free et Pro).
        expect(q.reponses.filter((r) => !r.vers && !r.grisee).length, `${langue} : ${id}`).toBeLessThanOrEqual(q.aide ? 1 : 0);
        // Grisée pour toutes les formules qui y mènent (Free et Pro), ou pour la Free seulement quand elle mène ailleurs
        // en Pro (la ligne de crédit depuis Claude, plan 2026-11-13).
        for (const r of q.reponses.filter((x) => x.grisee)) {
          // Le Solo n'a pas la ligne de crédit, comme la Free (spec Solo, décision du 2026-12-16).
          expect(Object.keys(r.grisee!).sort(), `${langue} : ${id}`).toEqual(r.vers ? ['free', 'solo'] : ['free', 'pro']);
        }
        for (const r of q.reponses) if (r.vers) parcourir(r.vers, [...chemin, id]);
      };
      parcourir(qIds[0]!, []);
      expect([...atteints].sort(), `${langue} : une question ou une issue que rien n'atteint`).toEqual([...qIds, ...iIds].sort());
    }
    const forme = (l: Langue) => TEXTES_TUNNEL[l].questions.map((q) => `${q.id}:${q.reponses.map((r) => `${r.vers ?? '?'}${r.offre ?? ''}${r.note ? '+' : ''}${r.grisee ? '~' : ''}`).join(',')}`);
    expect(forme('en')).toEqual(forme('fr'));
    expect(TEXTES_TUNNEL.en.issues.map((x) => x.id)).toEqual(TEXTES_TUNNEL.fr.issues.map((x) => x.id));
  });

  it('🔴 suit l’arbre de Julien : l’offre, la console ou Claude Code (en Free aussi), qui paie Meta, le compte Meta Business, l’application WhatsApp Business, puis le numéro', () => {
    for (const langue of ['fr', 'en'] as const) {
      const { questions } = TEXTES_TUNNEL[langue];
      const q = (id: string) => questions.find((x) => x.id === id)!;
      expect(questions.map((x) => x.id), langue).toEqual(['offre', 'pilote', 'pilote-free', 'paiement', 'numero-ligne', 'compte', 'application', 'meme-numero',
        'deploiement', 'deploiement-second', 'fournir', 'numero', 'sert']);
      // Chaque formule qui se branche seule choisit d'abord « Console ou Claude Code ? » (lot 3c ; en Free aussi, Julien,
      // 2026-12-29) : la console finit sur son issue. Claude Code rejoint la question du paiement, sauf en Free, qui va au
      // compte Meta Business (Julien, 2026-12-17 : Free n'a que la carte chez Meta, la question n'apprend rien et peut faire fuir). Business et Entreprise mènent à la
      // démo et au contact, jamais aux questions du numéro (Julien, 2026-10-30).
      expect(q('offre').reponses.filter((r) => r.vers).map((r) => `${r.offre}>${r.vers}`), langue)
        .toEqual(['free>pilote-free', 'solo>pilote', 'pro>pilote', 'business>echange', 'entreprise>echange']);
      expect(q('pilote').reponses.map((r) => r.vers), langue).toEqual(['console', 'paiement']);
      expect(q('pilote-free').reponses.map((r) => r.vers), langue).toEqual(['console', 'compte']);
      expect({ ...q('pilote-free'), id: '', reponses: q('pilote-free').reponses.map((r) => r.libelleToutes ?? r.libelle) }, langue)
        .toEqual({ ...q('pilote'), id: '', reponses: q('pilote').reponses.map((r) => r.libelleToutes ?? r.libelle) });
      // Qui paie Meta (2026-11-06) : la carte chez Meta mène au compte Meta Business ; la ligne de crédit, grisée en Free,
      // mène en Pro au numéro (plan 2026-11-13) : le sien ou le nôtre, chacun à son issue.
      expect(q('paiement').reponses.map((r) => r.vers), langue).toEqual(['compte', 'numero-ligne']);
      expect(q('paiement').reponses[1]!.grisee, langue).toEqual({ free: expect.any(String), solo: expect.any(String) });
      expect(q('numero-ligne').reponses.map((r) => r.vers), langue).toEqual(['ligne-mien', 'ligne-fourni']);
      // Les trois réponses mènent à l'application (Julien, 2026-12-17) ; « Je ne sais pas » dit où vérifier.
      expect(q('compte').reponses.map((r) => r.vers), langue).toEqual(['application', 'application', 'application']);
      expect(q('compte').reponses[2]!.note, langue).toContain('business.facebook.com');
      expect(q('compte').reponses[2]!.note, langue).toMatch(/Facebook ou Instagram|Facebook or Instagram/);
      // Qui utilise l'application y a un numéro (Julien, 2026-12-17) : Oui demande si c'est celui-là (le cas 4) ; Oui, on
      // la garde. Sinon, et sans l'application (lot 4 du 2026-11-17) : comment utiliser WhatsApp, à deux endroits,
      // l'application menant à « faut-il en fournir un ? » (Oui, le nôtre dedans ; Non, le sien qu'on y installe), l'API à la
      // question du numéro.
      expect(q('application').reponses.map((r) => r.vers), langue).toEqual(['meme-numero', 'deploiement']);
      expect(q('application').reponses.map((r) => r.note), langue).toEqual([undefined, undefined]);
      expect(q('meme-numero').reponses.map((r) => r.vers), langue).toEqual(['garder', 'deploiement-second']);
      for (const id of ['deploiement', 'deploiement-second']) {
        expect(q(id).reponses.map((r) => r.vers), `${langue} ${id}`).toEqual(['fournir', 'numero']);
        expect(q(id).voies?.length, `${langue} ${id}`).toBe(2);
      }
      // Sans l'application, la choisir, c'est d'abord l'installer : sa note le dit ; ailleurs, aucune note.
      expect(q('deploiement').reponses[0]!.note, langue).toMatch(/Installez d’abord WhatsApp Business|First install WhatsApp Business/);
      expect(q('deploiement-second').reponses.map((r) => r.note), langue).toEqual([undefined, undefined]);
      // Le 2e compte : deux au plus dans une application.
      expect(q('deploiement-second').voies![0]!.titre, langue).toMatch(/2e compte|2nd account/);
      expect(q('deploiement-second').voies![0]!.note, langue).toMatch(/deux comptes au plus|two accounts at most/);
      expect(q('fournir').reponses.map((r) => r.vers), langue).toEqual(['fourni-application', 'installer']);
      // 🔴 Jamais le mot « coexistence » dans une question (Julien) : seulement dans les issues qui l'expliquent.
      for (const x of questions) expect(`${x.texte} ${x.precision ?? ''}`, `${langue} ${x.id}`).not.toMatch(/coexist/i);
      // 🔴 Un numéro à soi : le sien seul, en numéro API, sans proposer d'en fournir un (Julien, 2026-11-17, lot 4) ;
      // aucun : un numéro de chez nous, relié par la fenêtre de Meta.
      // Le sien : où sert-il déjà (2026-12-30, la question de la console) ? Libre, en numéro API ; dans WhatsApp Business, il
      // y reste ; dans WhatsApp, il passe d'abord dans WhatsApp Business.
      expect(q('numero').reponses.map((r) => r.vers), langue).toEqual(['fourni', 'sert']);
      expect(q('sert').reponses.map((r) => r.vers), langue).toEqual(['api-mien', 'garder', 'ordinaire']);
      const mien = TEXTES_TUNNEL[langue].issues.find((x) => x.id === 'api-mien')!;
      expect([...mien.textes, ...Object.values(mien.numero ?? {})].join(' '), langue).not.toMatch(/fourni|provide/i);
      expect(TEXTES_TUNNEL[langue].issues.map((x) => x.id), langue).not.toContain('telecharger');
    }
  });

  /**
   * 🔴 AU BOUT DU TUNNEL, PLUS DE BARATIN (Julien, 2026-12-30). La console : « tu pousses juste le bouton Créer mon espace et le
   * tuto juste en dessous » ; Claude Code et les autres : « contente-toi de donner les étapes ». Les textes d'une issue ne se
   * lisent que dans le guide du centre d'aide, qui, lui, explique.
   */
  it('🔴 la fin de la console est un bouton et le tuto dessous, celle de l’IA ses étapes : aucun paragraphe (Julien, 2026-12-30)', () => {
    for (const p of PAGES) {
      const html = lire(fichierDe(p.adresse));
      const t = TEXTES_TUNNEL[p.langue];
      for (const x of t.issues.filter((y) => !y.contact)) {
        const ou = `${p.adresse} : ${x.id}`;
        const article = html.match(new RegExp(`<article class="bt-chemin" data-chemin="${x.id}"[\\s\\S]*?</article>`))?.[0] ?? '';
        const avant = article.slice(0, article.indexOf('<div class="bt-appels">'));
        // Avant le bouton ou les étapes : la situation (sans script) et le titre, rien d'autre.
        expect(avant.match(/<(p|ul|ol|div|a)\b[^>]*>/g), ou).toEqual(['<p class="bt-situation">']);
        expect(affiche(avant), ou).toContain(x.console ? x.titre : t.appels.assistant);
        for (const texteIssue of x.textes) expect(texte(article), ou).not.toContain(texte(texteIssue));
        if (!x.console) continue;
        expect(x.textes, ou).toEqual([]);
        // Le bouton d'abord, le tuto ensuite, puis la fiche ; en Free, l'étape du paiement de Meta se masque.
        expect(article.indexOf('bouton-plein'), ou).toBeLessThan(article.indexOf('<ol class="bt-ecrans bt-tuto">'));
        const etapes = [...article.matchAll(/<li( data-hors-free)?><figure class="bt-ecran">[\s\S]*?<img src="([^"?]+)\?v=[0-9a-f]+"[\s\S]*?<figcaption>([^<]+)<\/figcaption>/g)];
        const suffixe = p.langue === 'en' ? '-en' : '';
        expect(etapes.map((m) => m[2]), ou).toEqual([1, 2, 3, 4, 5].map((n) => `/img/aide/connecter-mon-numero-whatsapp/etape-${n}${suffixe}.webp`));
        expect(etapes.map((m) => Boolean(m[1])), ou).toEqual([false, true, false, false, false]);
      }
    }
    expect(lire('site.css')).toContain('.js .bt-guide[data-offre="free"] .bt-tuto > [data-hors-free]{display:none}');
  });

  it('🔴 le tunnel montre ce que la console montre : l’iPhone, les fenêtres d’explication, aux mêmes endroits (Julien, 2026-12-30)', () => {
    for (const p of PAGES) {
      const html = lire(fichierDe(p.adresse));
      const champ = (id: string) => html.match(new RegExp(`<fieldset class="bt-question" data-question="${id}"[\\s\\S]*?</fieldset>`))?.[0] ?? '';
      // L'iPhone à côté de « Utilisez-vous l'application WhatsApp Business ? », et là seulement.
      expect(html.split('<figure class="bt-iphone">').length - 1, p.adresse).toBe(1);
      for (const x of [IPHONE_WHATSAPP_BUSINESS.oui, IPHONE_WHATSAPP_BUSINESS.non]) expect(texte(champ('application')), p.adresse).toContain(texte(x[p.langue]));
      const fenetres = (id: string) => [...champ(id).matchAll(/data-fenetre="([a-z-]+)"/g)].map((m) => m[1]);
      expect(fenetres('application'), p.adresse).toEqual(['whatsapp-business']);
      expect(fenetres('compte'), p.adresse).toEqual(['compte']);
      expect(fenetres('paiement'), p.adresse).toEqual(['paiement', 'compte']);
      // « Voir » derrière chaque puce du numéro ou du nom que voient les clients.
      expect([...'meme-numero deploiement deploiement-second'.split(' ')].map((id) => fenetres(id).join()), p.adresse).toEqual(['nom', 'nom,nom', 'nom,nom']);
      // Chaque explication a sa fenêtre, une seule fois, avec un titre et une croix qui la ferme sans script ; hors du tunnel,
      // donc hors de `data-prix` : les prix de Meta y restent en euros.
      const ouvertes = new Set([...html.matchAll(/data-fenetre="([a-z-]+)"/g)].map((m) => m[1]!));
      for (const cle of ouvertes) {
        expect(html.split(`<dialog class="bt-fen" id="fenetre-${cle}" aria-labelledby="fenetre-${cle}-titre">`).length - 1, `${p.adresse} : ${cle}`).toBe(1);
        expect(html.split(`id="fenetre-${cle}-titre"`).length - 1, `${p.adresse} : ${cle}`).toBe(1);
      }
      expect(html.split('<form method="dialog">').length - 1, p.adresse).toBe(ouvertes.size);
      expect(guide(html), p.adresse).not.toContain('<dialog');
    }
    // La capture du compte Meta Business est celle de la console, octet pour octet.
    expect(readFileSync(join(process.cwd(), 'site/img/demarrer/compte-meta-business.webp')).equals(readFileSync(join(process.cwd(), 'web/public', FENETRE_COMPTE_META.image)))).toBe(true);
    // Le clic ouvre la fenêtre avant de pouvoir choisir la carte qui la porte.
    const js = lire('site.js');
    expect(js.indexOf("closest('[data-fenetre]')")).toBeGreaterThan(0);
    expect(js.indexOf("closest('[data-fenetre]')")).toBeLessThan(js.indexOf("closest('.bt-voie-choix')", js.indexOf("g.addEventListener('click'")));
  });

  it('🔴 « Où voulez-vous construire ? » : deux boutons de même forme, leurs logos, « ou » entre eux (Julien, 2026-12-30)', () => {
    for (const p of PAGES) {
      const html = lire(fichierDe(p.adresse));
      for (const id of ['pilote', 'pilote-free']) {
        const champ = html.match(new RegExp(`<fieldset class="bt-question" data-question="${id}"[\\s\\S]*?</fieldset>`))?.[0] ?? '';
        const boutons = [...champ.matchAll(/<button [^>]*data-vers="([^"]+)"[^>]*data-outils>([\s\S]*?)<\/button>/g)];
        expect(boutons.map((m) => m[1]), `${p.adresse} : ${id}`).toEqual(['console', id === 'pilote' ? 'paiement' : 'compte']);
        for (const b of boutons) expect(b[2], `${p.adresse} : ${id}`).toMatch(/^<span class="bt-logos"><span class="bt-assist [\s\S]*<span class="bt-logos-nom">/);
        expect(champ.split('<span class="bt-ou">').length - 1, `${p.adresse} : ${id}`).toBe(1);
      }
    }
  });

  it('🔴 le cas 4, WhatsApp ordinaire et la carte chez Meta (aide à la connexion, lot 3a)', () => {
    for (const langue of ['fr', 'en'] as const) {
      const { questions, issues } = TEXTES_TUNNEL[langue];
      const issue = (id: string) => issues.find((x) => x.id === id)!;
      // Le numéro de chez nous mis DANS l'application (lot 3 du 2026-11-17) : son code s'affiche sur la page, puis la
      // fenêtre de Meta garde l'application ; son pas-à-pas, le mode op du numéro fourni.
      const dansApplication = issue('fourni-application');
      expect(dansApplication.textes.join(' '), langue).toMatch(/s’affiche sur la page de connexion|shows on the connection page/);
      expect(dansApplication.pasAPas, langue).toBe(langue === 'fr' ? '/aide/numero-fourni-par-messaging-me/' : '/en/help/get-a-number-provided-by-messaging-me/');
      expect(Object.values(dansApplication.numero ?? {}).join(' '), langue).toMatch(/fournis-moi un numéro .*que je mets dans l’application|provide me a number .*that I put in the app/);
      // Le numéro à soi installé dans l'application : le pas-à-pas de l'application gardée.
      expect(issue('installer').pasAPas, langue).toBe(langue === 'fr' ? '/aide/garder-mon-application-whatsapp-business/' : '/en/help/keep-my-whatsapp-business-app/');
      // WhatsApp ordinaire : plus aucun texte n'envoie un numéro qui sert dans WhatsApp vers un autre numéro ; il passe
      // dans WhatsApp Business, gardée, que dit l'issue de l'application.
      // Plus d'issue `api` depuis le 2026-12-17 (« Oui » au compte mène à l'application) : le numéro API se rejoint par
      // « Par l'API », puis le numéro, le sien (`api-mien`) ou le nôtre (`fourni`).
      expect(TEXTES_TUNNEL[langue].issues.map((x) => x.id), langue).not.toContain('api');
      const api = issue('api-mien');
      expect(api.textes.join(' '), langue).not.toMatch(/Sans numéro libre|Without an available number/);
      expect(Object.values(api.numero ?? {}).join(' '), langue).not.toMatch(/si je n’en ai pas|if I have none/);
      // 🔴 Le numéro API se rejoint aussi sans compte (2026-11-12) : ni sa demande ni ses textes ne disent qu'on en a un,
      // et le compte manquant se crée en chemin.
      expect(Object.values(api.numero ?? {}).join(' '), langue).not.toMatch(/J’ai un compte Meta Business|I have a Meta Business account/);
      for (const d of Object.values(api.numero ?? {})) expect(d, langue).toMatch(/s’il me manque un compte Meta Business|if I lack a Meta Business account/);
      expect(api.textes[0], langue).toMatch(/ou vous le fait créer en chemin|or has you create it along the way/);
      expect(issue('ordinaire').textes.join(' '), langue).toMatch(/reprendre ce numéro, avec vos conversations|take over that number, with your chats/);
      // La carte chez Meta (Julien, 2026-11-09) : son libellé, et ses deux liens vers des fiches publiées.
      const carte = questions.find((x) => x.id === 'paiement')!.voies![0]!;
      expect(carte.titre, langue).toMatch(/Visa \/ Mastercard/);
      for (const l of carte.liens ?? []) expect(existsSync(join('site', l.href, 'index.html')), `${langue} ${l.href}`).toBe(true);
      expect(carte.liens?.length, langue).toBe(2);
      // 🔴 Un numéro neuf passe en coexistence sans attendre (testé, Julien, 2026-11-11) : aucune issue ne dit le contraire.
      for (const x of TEXTES_TUNNEL[langue].issues) expect([...x.textes, ...Object.values(x.numero ?? {})].join(' '), `${langue} ${x.id}`).not.toMatch(/numéro (trop|tout) neuf|quelques jours|too new|brand-new|few days/);
    }
    // Un lien de la carte s'ouvre dans un autre onglet sans la choisir (jaune 1) : le clic ne vaut pas choix.
    expect(lire('site.js')).toContain("closest('.bt-voie-liens a[href]')");
    for (const adresse of [DEMARRER.fr, DEMARRER.en]) {
      expect(lire(fichierDe(adresse)), adresse).toMatch(/<p class="bt-voie-liens"><a href="[^"]+" target="_blank" rel="noopener"/);
    }
  });

  it('🔴 une phrase qui demande notre numéro ou la ligne de crédit dit où les prendre depuis ChatGPT et Codex, à qui rien ne se vend (`src/mcp/vente.ts`)', () => {
    for (const langue of ['fr', 'en'] as const) {
      for (const x of TEXTES_TUNNEL[langue].issues) {
        const demande = Object.values(x.numero ?? {}).join(' ');
        const notreNumero = /fournis-|\bprovide\b/.test(demande);
        const option = /ouvre-moi l’option|open the option/.test(demande);
        const dit = (r: RegExp): boolean => r.test(x.horsClaude ?? '');
        expect(dit(/Dans ChatGPT et Codex, ce numéro se prend dans la console|In ChatGPT and Codex, you get this number in the console/), `${langue} ${x.id}`).toBe(notreNumero);
        expect(dit(/Dans ChatGPT et Codex, prenez d’abord l’option dans la console|In ChatGPT and Codex, take the option in the console first/), `${langue} ${x.id}`).toBe(option);
      }
      // Et la phrase se lit à l'étape de la demande, sur chaque page.
      for (const p of PAGES.filter((y) => y.langue === langue)) {
        const html = lire(fichierDe(p.adresse));
        expect(html.split('<p class="bt-hors-claude">').length - 1, p.adresse).toBe(TEXTES_TUNNEL[langue].issues.filter((x) => x.horsClaude).length);
      }
    }
  });

  it('🔴 avec l’application et ce numéro-là, on la garde, et le numéro fourni n’y est jamais proposé (Julien, 2026-10-31)', () => {
    for (const langue of ['fr', 'en'] as const) {
      const garder = TEXTES_TUNNEL[langue].issues.find((x) => x.id === 'garder')!;
      expect([...garder.textes, ...Object.values(garder.numero ?? {})].join(' '), langue).not.toMatch(/fourni|provide|\d+[,.]\d+/i);
    }
  });

  it('🔴 sans compte, ni application, ni numéro : un numéro de chez nous, relié par la fenêtre de Meta, jamais mis dans l’application (Julien, 2026-11-12)', () => {
    for (const langue of ['fr', 'en'] as const) {
      const { issues } = TEXTES_TUNNEL[langue];
      const fourni = issues.find((x) => x.id === 'fourni')!;
      // Son code par l'appel (la source du lot 2c), le compte créé en chemin, le pas-à-pas du numéro fourni.
      const appel = ETAPES_NUMERO_FOURNI.find((e) => e.insiste)!;
      expect(fourni.textes.join(' '), langue).toContain(appel[langue]);
      expect(fourni.textes.join(' '), langue).toMatch(/La fenêtre de Meta le crée en chemin|Meta’s window creates it along the way/);
      expect(fourni.pasAPas, langue).toBe(langue === 'fr' ? '/aide/numero-fourni-par-messaging-me/' : '/en/help/get-a-number-provided-by-messaging-me/');
      // 🔴 Rien n'y parle de l'application : ni à télécharger, ni à garder, ni à y mettre le numéro, ni ses magasins.
      expect(fourni.liens, langue).toBeUndefined();
      const tout = [fourni.titre, fourni.situation.replace(/^Sans l’application WhatsApp Business|^Without the WhatsApp Business app/, ''), ...fourni.textes, ...Object.values(fourni.numero ?? {})].join(' ');
      expect(tout, langue).not.toMatch(/Téléchargez|télécharger|download|Installez|install|garde|keep|dans l’application|in the app\b|créez-y|create your account there/i);
      for (const d of Object.values(fourni.numero ?? {})) expect(d, langue).toMatch(langue === 'fr' ? /fournis-m’en un .*relie-le par Meta en numéro API, et guide-moi pour créer mon compte Meta Business en chemin/ : /provide one .*connect it through Meta as an API number, and walk me through creating my Meta Business account along the way/);
    }
  });

  it('une question répondue ne garde que sa réponse, au milieu et en blanc, reliée à la suivante par un fil ; la recliquer la rouvre (Julien, 2026-11-13)', () => {
    const js = lire('site.js');
    const css = lire('site.css');
    // Pas de « Modifier » : on change d'avis en recliquant la réponse, qui rouvre la question.
    expect(js).not.toMatch(/data-modifier|data-resume/);
    for (const p of PAGES) expect(lire(fichierDe(p.adresse)), p.adresse).not.toMatch(/data-modifier|data-resume/);
    expect(js).toContain("if (b.getAttribute('aria-pressed') === 'true') {");
    expect(js).toContain("q.classList.toggle('rouverte')");
    // « Les autres disparaissent et celle qu'il a choisie vient au milieu », sauf question rouverte.
    expect(css).toContain('.bt-question.repondue:not(.rouverte) :is(.bt-voie-choix:not(:has([aria-pressed="true"])),.bt-reponses > .bouton:not([aria-pressed="true"])){display:none}');
    expect(css).toContain('.bt-question.repondue:not(.rouverte) .bt-voies{display:flex;justify-content:center}');
    // « Chaque phase choisie en fond blanc », et le fil entre deux étapes.
    expect(css).toContain('.bt-question.repondue .bt-voie-choix:has([aria-pressed="true"]) .bt-voie{background:#fff;');
    expect(css).toContain('.bt-question [aria-pressed="true"]{background:#fff;');
    expect(css).toContain('.bt-question.repondue::after{');
    expect(css).toContain('.bt-voie-choix:has([aria-pressed="true"]) .bt-voie{');
  });

  it('🔴 la carte Pro dit son essai sous son prix, le titre aligné sur les autres (2026-11-13) ; le Solo aussi, 7 jours (2026-12-17), et « sans carte » sur les deux (2026-12-18)', () => {
    for (const [langue, essai, essaiSolo] of [['fr', /^14&nbsp;jours d’essai gratuit, sans carte$/, /^7&nbsp;jours d’essai gratuit, sans carte$/], ['en', /^14-day free trial, no card$/, /^7-day free trial, no card$/]] as const) {
      const cartes = TEXTES_TUNNEL[langue].questions.find((x) => x.id === 'offre')!.voies!;
      expect(cartes.map((c) => Boolean(c.badge)), langue).toEqual([false, true, true, false, false]);
      expect(cartes[1]!.badge, langue).toMatch(essaiSolo);
      expect(cartes[2]!.badge, langue).toMatch(essai);
    }
    for (const p of PAGES) {
      const html = lire(fichierDe(p.adresse));
      // Le titre de la carte suit le niveau de sa section (h2 sous un h1, h3 sous un h2) : `tunnel`, paramètre `niveau`.
      expect(html, p.adresse).toMatch(/<h([23])>Pro<\/h\1>\s*<p class="bt-tarif">[\s\S]*?<\/p>\s*<p class="bt-badge">/);
    }
  });

  it('🔴 le plus long parcours fait neuf questions (Pro par Claude Code, avec l’application, un autre numéro par l’API, le sien) : l’étape le dit, les titres non (Julien, 2026-11-13 : « dis pas 6, tu décourages »)', () => {
    for (const [langue, quelques] of [['fr', 'quelques questions'], ['en', 'a few questions']] as const) {
      const max = profondeurTunnel(TEXTES_TUNNEL[langue].questions);
      // Six jusqu'au lot 3 du 2026-11-17 (« un numéro y fonctionne-t-il ? », « faut-il en fournir un ? »), huit jusqu'au
      // lot 4 (« comment voulez-vous utiliser WhatsApp ? »), neuf ensuite, huit depuis le 2026-12-17 (« un numéro y
      // fonctionne-t-il ? » retirée : qui utilise l'application y a un numéro), neuf depuis le 2026-12-30 (« votre numéro
      // sert-il déjà dans WhatsApp ? », que la console posait déjà).
      expect(max).toBe(9);
      for (const x of [TEXTES_TUNNEL[langue].chapeau, TEXTES_DEMARRER[langue].h1.join(' '), TEXTES_DEMARRER[langue].titre]) {
        expect(x, langue).toContain(quelques);
        expect(x, langue).not.toMatch(/\b(\d+|six|huit|neuf|eight|nine) questions?\b/);
      }
      for (const p of PAGES.filter((x) => x.langue === langue)) {
        const html = lire(fichierDe(p.adresse));
        expect(html, p.adresse).toContain(`data-max="${max}"`);
        expect(html, p.adresse).toContain(langue === 'fr' ? `Question 1 sur ${max} au plus` : `Question 1 of ${max} at most`);
      }
    }
  });

  it('🔴 ne dit ni « QR code », ni « appareils liés », et aucune voie ne fait seulement répondre ; « coexistence » oui, pour le référencement (Julien, 2026-11-13)', () => {
    for (const p of PAGES) {
      const g = texte(guide(lire(fichierDe(p.adresse))));
      expect(g.length, p.adresse).toBeGreaterThan(1000);
      // « Aucune voie ne fait seulement répondre » : refusé, ce qui ne ferait QUE répondre. « pour répondre » seul ne l'est plus
      // depuis les cartes à puces du 2026-12-17 (« pour répondre et envoyer vos messages », « Pas d'application pour
      // répondre depuis votre téléphone », mots de Julien) : il n'y dit pas une voie qui ne fait que répondre.
      expect(g, p.adresse).not.toMatch(/QR|appareils? liés?|linked devices?|scann|code à scanner|(?:seulement|uniquement|ne (?:fait|sert) qu[’']?e?) ?(?:à |pour )?répondre|répondre seulement|to answer\b|rien ne part en premier|nothing goes out first/i);
      expect(g, p.adresse).toMatch(/coexistence/);
    }
    // Ni la page Shopify entière (sa FAQ comprise) ne parle de QR code.
    for (const a of [shopify.fr.adresse, shopify.en.adresse]) expect(corps(lire(fichierDe(a))), a).not.toMatch(/QR/);
    // « Coexistence » s'emploie partout depuis le 2026-11-13 (Julien), jamais seul : la FAQ qui le nomme dit aussi ce qu'il apporte.
    for (const q of FAQ.filter((x) => /coexist/i.test(x.reponse.fr))) expect(q.reponse.fr, q.id).toMatch(/reste dans l’application/);
  });

  it('🔴 les questions et les cartes ne parlent jamais de boutique : elles servent à tous les métiers', () => {
    for (const langue of ['fr', 'en'] as const) {
      const t = TEXTES_TUNNEL[langue];
      // Les liens d'une note sont des noms propres (l'« App Store » d'Apple), pas une boutique : on lit le texte autour.
      const sansLiens = (h: string) => h.replace(/<a\b[\s\S]*?<\/a>/g, '');
      const tout = [
        t.chapeau, ...t.questions.flatMap((q) => [q.texte, q.precision ?? '', q.aide ?? '', ...q.reponses.map((r) => `${r.libelle} ${sansLiens(r.note ?? '')}`),
          ...(q.voies ?? []).flatMap((v) => [v.titre, ...v.plus, ...v.moins])]),
        ...t.issues.flatMap((x) => [x.titre, x.situation, ...x.textes, ...Object.values(x.numero ?? {})]),
        ...t.lexique.termes.flatMap((x) => [x.terme, x.court, x.detail]),
      ].join(' ');
      expect(tout, langue).not.toMatch(/boutique|shopify|\bstore\b|checkout/i);
    }
  });

  it('🔴 les voies sans compte disent que le compte Meta Business se crée en chemin, sans mise en garde sur un numéro neuf ni aucun chiffre', () => {
    for (const [langue, enChemin] of [
      ['fr', /Pas de compte Meta Business \? La fenêtre de Meta le crée en chemin/],
      ['en', /No Meta Business account\? Meta’s window creates it along the way/],
    ] as const) {
      const { issues } = TEXTES_TUNNEL[langue];
      for (const id of ['garder', 'fourni-application', 'installer', 'fourni']) expect(issues.find((x) => x.id === id)!.textes.join(' '), `${langue} : ${id}`).toMatch(enChemin);
      // Meta ne publie aucun seuil : jamais un nombre de jours ni d'heures.
      for (const x of issues.filter((y) => y.id === 'garder' || y.id === 'fourni')) {
        expect([...x.textes, ...Object.values(x.numero ?? {})].join(' '), `${langue} : ${x.id}`).not.toMatch(/\d+\s*(jours?|days?|heures?|hours?|semaines?|weeks?)/i);
      }
    }
  });

  it('chaque note de réponse est reliée à son bouton, et seulement sur une réponse qui mène quelque part', () => {
    for (const p of PAGES) {
      const html = lire(fichierDe(p.adresse));
      for (const q of TEXTES_TUNNEL[p.langue].questions) {
        q.reponses.forEach((r, k) => {
          if (!r.note) return;
          expect(r.vers, `${p.adresse} : ${q.id}`).toBeTruthy();
          expect(html, p.adresse).toContain(`data-note="note-${q.id}-${k}"`);
          expect(html, p.adresse).toContain(`<p class="bt-note-reponse" id="note-${q.id}-${k}" role="status" hidden>`);
        });
      }
    }
  });

  it('se lit sans script : les questions cachées, chaque issue avec sa situation, le lexique replié', () => {
    for (const p of PAGES) {
      const html = lire(fichierDe(p.adresse));
      expect(html, p.adresse).toContain('<details class="bt-lexique">');
      expect(html, p.adresse).toMatch(/<div class="bt-questions" hidden>/);
      expect(html, p.adresse).toMatch(/<div class="bt-progression"[^>]*\shidden>/);
      for (const x of TEXTES_TUNNEL[p.langue].issues) {
        expect(html, p.adresse).toMatch(new RegExp(`data-chemin="${x.id}" id="numero-${x.id}">\\s*<p class="bt-situation">`));
      }
    }
    expect(lire('site.js')).toContain("querySelectorAll('[data-guide-numero]')");
    expect(lire('site.css')).toContain('.bt-guide [hidden]{display:none}');
  });

  it('une question à cartes porte, sous chaque carte, le bouton de même rang (Julien, 2026-10-27)', () => {
    for (const p of PAGES) {
      const html = lire(fichierDe(p.adresse));
      const aCartes = TEXTES_TUNNEL[p.langue].questions.filter((q) => q.voies);
      expect(aCartes.map((q) => q.id), p.adresse).toEqual(['offre', 'paiement', 'meme-numero', 'deploiement', 'deploiement-second']);
      for (const q of aCartes) {
        const menent = q.reponses.filter((r) => r.vers || r.grisee);
        const fieldset = html.match(new RegExp(`<fieldset class="bt-question" data-question="${q.id}"[\\s\\S]*?</fieldset>`))?.[0] ?? '';
        const cartes = fieldset.split('<div class="bt-voie-choix').slice(1);
        expect(cartes.length, p.adresse).toBe(q.voies!.length);
        cartes.forEach((c, i) => {
          const r = menent[i]!;
          const ou = `${p.adresse}, ${q.id}, carte ${i + 1}`;
          if (r.grisee && r.vers) {
            // Grisée pour certaines formules : leur bouton grisé, la raison, et le bouton qui mène ailleurs pour les autres.
            expect(c, ou).toMatch(/^">/);
            for (const offre of Object.keys(r.grisee)) {
              expect(c, ou).toContain(`<button type="button" class="bouton bouton-trait" data-pour="${offre}" disabled>`);
              expect(c, ou).toContain(`<p class="bt-grisee" data-pour="${offre}">`);
            }
            expect(c, ou).toContain(`data-vers="${r.vers}" data-sauf="${Object.keys(r.grisee).join(' ')}"`);
            return;
          }
          if (r.grisee) {
            // Grisée : un bouton qui ne se choisit pas, et la raison de chaque formule dans la carte.
            expect(c, ou).toMatch(/^ bt-voie-grisee">/);
            expect(c, ou).toContain('<button type="button" class="bouton bouton-trait" disabled>');
            expect(c, ou).not.toContain('data-vers=');
            for (const offre of Object.keys(r.grisee)) expect(c, ou).toContain(`<p class="bt-grisee" data-pour="${offre}">`);
            return;
          }
          expect(c.match(/data-vers="([^"]+)"(?: data-offre="([^"]+)")?/)?.slice(1), ou).toEqual([r.vers, r.offre]);
        });
      }
    }
    // La raison d'une carte grisée ne s'affiche que pour la formule choisie, et la carte ne se choisit pas.
    expect(lire('site.css')).toContain('.js .bt-guide:not([data-offre="free"]) .bt-grisee[data-pour="free"],.js .bt-guide:not([data-offre="pro"]) .bt-grisee[data-pour="pro"]{display:none}');
    expect(lire('site.js')).toContain("carte && carte.querySelector('[data-vers]')");
    // Une réponse grisée pour la formule choisie seulement : un seul de ses deux boutons se voit, et sa carte ne se choisit pas.
    expect(lire('site.css')).toContain('.js .bt-guide:not([data-offre="free"]) button[data-pour="free"],.js .bt-guide[data-offre="free"] button[data-sauf~="free"]{display:none}');
    expect(lire('site.js')).toContain("b.getAttribute('data-sauf')");
    // La formule choisie ne laisse dans une issue que son titre et sa demande : la règle qui masque l'autre offre, que le
    // bloc d'étapes unique suppose (jaune 7 des lots 3b et 3c).
    expect(lire('site.css')).toContain('.js .bt-guide[data-offre="free"] .bt-chemin :is([data-offre="pro"],[data-offre="solo"]),.js .bt-guide[data-offre="pro"] .bt-chemin :is([data-offre="free"],[data-offre="solo"]),.js .bt-guide[data-offre="solo"] .bt-chemin :is([data-offre="free"],[data-offre="pro"]){display:none}');
  });

  it('🔴 chaque issue finit sur les boutons de chaque offre, et sa demande reprend l’offre, les réponses et la page d’origine', () => {
    for (const p of PAGES) {
      const html = lire(fichierDe(p.adresse));
      const t = TEXTES_TUNNEL[p.langue];
      const lue = { generique: 'site-demarrer', shopify: 'site-shopify', saas: 'site-saas' }[p.origine];
      const plugin = p.langue === 'fr' ? '/developpeurs/installer-le-plugin/' : '/en/developers/install-the-plugin/';
      for (const x of t.issues) {
        if (x.contact) continue;
        const article = html.match(new RegExp(`<article class="bt-chemin" data-chemin="${x.id}"[\\s\\S]*?</article>`))?.[0] ?? '';
        if (x.console) {
          // Le Pro par la console (lot 3c) : l'inscription qui mène à la souscription du Pro, et le pas-à-pas de la
          // console ; pas de demande à coller. Le Solo (2026-12-17) : la console lui fait choisir sa formule, et son
          // inscription dit quand même d'où il vient (`?offre=solo`, 2026-12-27) : sans ce drapeau, `/ops` ne sait pas
          // qu'une adresse laissée sans suite voulait le Solo. Un bloc par offre, chacun marqué, chacun avec SON lien.
          // La Free (2026-12-29) n'a pas de drapeau : c'est l'arrivée d'un espace neuf, qui choisit sa formule dans la console.
          for (const offre of ['free', 'pro', 'solo'] as const) {
            const bloc = article.match(new RegExp(`<div class="bt-appels-boutons" data-offre="${offre}">[\\s\\S]*?</div>`))?.[0] ?? '';
            const liens = [...bloc.matchAll(/href="(https:\/\/console\.messagingme\.app\/signup[^"]*)"/g)].map((m) => m[1]);
            expect(liens, `${p.adresse} : ${x.id}, ${offre}`).toEqual([`https://console.messagingme.app/signup?${offre === 'free' ? '' : `offre=${offre}&amp;`}src=${lue}${p.langue === 'en' ? '&amp;lang=en' : ''}`]);
          }
          expect(article, `${p.adresse} : ${x.id}`).toContain(`href="${x.pasAPas}"`);
          expect(article, `${p.adresse} : ${x.id}`).not.toContain('data-copier');
          expect(existsSync(join(process.cwd(), 'site', x.pasAPas, 'index.html')), x.pasAPas).toBe(true);
          continue;
        }
        // UN bloc d'étapes par issue (jaune 7 de la relecture des lots 3b et 3c) : le titre et la demande de chaque offre y
        // sont marqués (`data-offre`), les étapes communes n'y figurent qu'une fois.
        expect(article.split('<div class="bt-appels"').length - 1, `${p.adresse} : ${x.id}`).toBe(1);
        expect(article.split('class="bt-etapes bt-etapes-fin"').length - 1, `${p.adresse} : ${x.id}`).toBe(1);
        const bloc = article.slice(article.indexOf('<div class="bt-appels">'));
        // En Free comme en Pro par l'assistant (lot 3c) : le pas-à-pas du plugin, à l'étape 1 ; l'inscription à la console
        // n'est plus ici, elle est l'issue de la console.
        expect(bloc, `${p.adresse} : ${x.id}`).toContain(`href="${plugin}"`);
        expect(bloc, `${p.adresse} : ${x.id}`).not.toContain('signup?offre=pro');
        expect(existsSync(join(process.cwd(), 'site', x.pasAPas, 'index.html')), x.pasAPas).toBe(true);
        for (const offre of ['free', 'pro'] as const) {
          const id = `demande-${x.id}-${offre}`;
          expect(bloc, `${p.adresse} : ${id}`).toContain(`<div class="bt-demande" data-offre="${offre}"><p id="${id}">`);
          expect(bloc, `${p.adresse} : ${id}`).toContain(`data-copier="${id}"`);
          const demande = affiche(bloc.match(new RegExp(`<p id="${id}">([^]*?)</p>`))?.[1] ?? '');
          expect(demande, `${p.adresse} : ${id}`).toBe(affiche(demandeDe(t, x, offre, p.origine)).replace(/ ([:;?!])/g, p.langue === 'fr' ? ' $1' : ' $1'));
          // L'offre la première, la page d'origine ensuite.
          expect(demande, `${p.adresse} : ${id}`).toMatch(offre === 'free' ? /(formule|the Messaging Me) Free/ : /(formule|the Messaging Me) Pro/);
          if (p.origine === 'shopify') expect(demande, `${p.adresse} : ${id}`).toMatch(/Shopify/);
          if (p.origine === 'saas') expect(demande, `${p.adresse} : ${id}`).toMatch(/mon app|my app/);
          if (p.origine === 'generique') expect(demande, `${p.adresse} : ${id}`).not.toMatch(/Shopify|boutique|store|mon app\b|my app\b/);
        }
      }
    }
  });

  /**
   * Julien, 2026-11-09 : « quand le mec choisit la Free (et va être dans Claude Code), tout à la fin, avant de lui filer le
   * texte à copier coller dans Claude Code, il faut lui (re)donner les étapes : 1) télécharger le plugin 2) MCP à
   * connecter 3) texte en copié collé ». Les commandes sont celles des manifestes du plugin, pour Claude Code et Codex.
   */
  it('🔴 en Free comme en Pro par l’assistant, trois étapes avant la demande : installer le plugin, le relier à Messaging Me, coller la demande', () => {
    for (const p of PAGES) {
      const html = lire(fichierDe(p.adresse));
      const plugin = p.langue === 'fr' ? '/developpeurs/installer-le-plugin/' : '/en/developers/install-the-plugin/';
      for (const x of TEXTES_TUNNEL[p.langue].issues) {
        if (x.contact || x.console) continue;
        const article = html.match(new RegExp(`<article class="bt-chemin" data-chemin="${x.id}"[\\s\\S]*?</article>`))?.[0] ?? '';
        {
        // Le bloc unique de l'issue (les étapes communes aux deux offres) ; chaque offre a sa demande à l'étape 3.
        const free = article.slice(article.indexOf('<div class="bt-appels">'));
        const etapes = free.split('<li><span class="bt-num">').slice(1);
        const ou = `${p.adresse} : ${x.id}`;
        expect(etapes.map((e) => e.slice(0, 1)), ou).toEqual(['1', '2', '3']);
        // Julien, 2026-11-09 : « des logos Claude Code ou Codex avec la commande en face ». À chaque étape, le logo de
        // Claude Code puis celui de Codex, chacun devant ce qu'on y tape ; là où toute IA convient (plan 2026-12-25, lot 4),
        // une troisième ligne, « Une autre IA ». Shopify et les pages de code, qui veulent le plugin, ne l'ont pas.
        const touteIA = p.origine === 'generique';
        for (const e of etapes) expect(e.match(/bt-assist-(claude|codex|chatgpt)"/g), ou).toEqual(['bt-assist-claude"', 'bt-assist-codex"', ...(touteIA ? ['bt-assist-chatgpt"'] : [])]);
        if (touteIA) expect(etapes[0], ou).toContain(`href="${p.langue === 'fr' ? '/mcp-whatsapp/' : '/en/whatsapp-mcp/'}#installer"`);
        // 1 : le plugin, dans Claude Code puis dans Codex, avec son pas-à-pas. Une commande se lit telle quelle,
        // ses coupures permises (`<wbr>`) retirées.
        expect(codes(etapes[0]!), ou).toEqual([...COMMANDES_PLUGIN, ...COMMANDES_CODEX, ...(touteIA ? [ADRESSE_MCP] : [])]);
        expect(etapes[0], ou).toContain(`href="${plugin}"`);
        // 2 : la connexion MCP, obligatoire avant toute demande (jamais « la première étape », juste sous l'étape 1) : dans
        // Claude Code, `/mcp` puis deux CHOIX (le serveur, Authenticate) ; dans Codex, sa commande.
        expect(codes(etapes[1]!), ou).toEqual(['/mcp', AUTORISATION_CODEX]);
        expect(choix(etapes[1]!), ou).toEqual([SERVEUR_PLUGIN_MCP, 'Authenticate']);
        const relier = affiche(etapes[1]!);
        expect(relier, ou).toMatch(p.langue === 'fr' ? /obligatoire/ : /required/);
        expect(relier, ou).not.toMatch(/première étape|first step/i);
        // Puis les écrans de la page d'autorisation, dans l'ordre, chacun présent sur disque, avec ses dimensions et son
        // texte ; le premier montre Google ET l'adresse e-mail, et sa légende le dit.
        const ecrans = [...etapes[1]!.matchAll(/<img src="([^"?]+)\?v=[0-9a-f]+" alt="([^"]+)" width="(\d+)" height="(\d+)"/g)];
        // Les trois écrans de Google, puis le détour par e-mail (jaune de 76a0e2b4) : la page du lien reçu.
        expect(ecrans.map((m) => m[1]), ou).toEqual([1, 2, 3, 4].map((n) => `/img/demarrer/autoriser-${n}${p.langue === 'en' ? '-en' : ''}.webp`));
        expect(relier, ou).toMatch(p.langue === 'fr' ? /Sans Google\s:\s*le lien de l’e-mail/ : /Without Google:\s*the email link/);
        // Codex voit « non vérifié » sur la page d'autorisation : le tunnel l'annonce sous sa ligne (jaune de 76a0e2b4).
        expect(relier, ou).toMatch(p.langue === 'fr' ? /«\snon vérifié\s»\s:\sc’est normal/ : /“unverified”: that is expected/);
        for (const m of ecrans) expect(existsSync(join(process.cwd(), 'site', m[1]!)), m[1]).toBe(true);
        expect(ecrans[0]![2], ou).toMatch(p.langue === 'fr' ? /Google[^]*adresse e-mail/ : /Google[^]*email address/);
        expect(relier, ou).toMatch(p.langue === 'fr' ? /Google, ou votre adresse e-mail/ : /Google, or your email address/);
        // 3 : la demande à coller, celle de chaque offre, et elle seule ; aucune marque restée dans les étapes.
        for (const offre of ['free', 'pro'] as const) expect(etapes[2], ou).toContain(`data-copier="demande-${x.id}-${offre}"`);
        for (const e of etapes.slice(0, 2)) expect(e, ou).not.toContain('data-copier');
        expect(free, ou).not.toMatch(/\{[^{}\s]+\}/);
        }
      }
    }
  });

  /**
   * La fin du tunnel donne le focus au titre de l'issue, quelle que soit l'offre : un lecteur d'écran l'annonce et lit
   * l'issue depuis le début, et aucune région live ne la relit en entier par-dessus. Le comportement se mesure au
   * navigateur ; ici, ce qui le porte : le titre focalisable de chaque issue, et `site.js` qui le vise aux deux endroits
   * où une issue se montre, sans plus viser un bouton.
   */
  it('la fin du tunnel donne le focus au titre de l’issue, sans région live', () => {
    for (const p of PAGES) {
      const html = lire(fichierDe(p.adresse));
      for (const x of TEXTES_TUNNEL[p.langue].issues) {
        const article = html.match(new RegExp(`<article class="bt-chemin" data-chemin="${x.id}"[\\s\\S]*?</article>`))?.[0] ?? '';
        expect(article.match(/<h3 tabindex="-1"(?: class="bt-sr")?>/g), `${p.adresse} : ${x.id}`).toHaveLength(1);
      }
      expect(guide(html), p.adresse).not.toContain('aria-live');
    }
    const js = lire('site.js');
    expect(js).toContain("var premierArret = function (issue) { return issue && issue.querySelector('h3[tabindex]'); };");
    expect(js.match(/premierArret\(\w+\)/g)).toEqual(['premierArret(issue)']);
    expect(js).not.toContain('"] a\')');
  });

  it('une commande est échappée, et sécable après un « / », un « @ » ou un « : » qui suit un caractère', () => {
    // Jamais après le « / » de tête.
    expect(commandeHtml('/mcp')).toBe('/mcp');
    expect(commandeHtml('/plugin install messagingme@messagingme')).toBe('/plugin install messagingme@<wbr>messagingme');
    expect(commandeHtml('plugin:messagingme:messagingme')).toBe('plugin:<wbr>messagingme:<wbr>messagingme');
    expect(commandeHtml('a<b & c')).toBe('a&lt;b &amp; c');
  });

  it('la page « Démarrer » existe dans les deux langues, déclarée, au plan du site et dans llms.txt', () => {
    expect(JUMELLES[DEMARRER.fr]).toBe(DEMARRER.en);
    expect(lire(fichierDe(DEMARRER.fr))).toContain('<html lang="fr"');
    expect(lire(fichierDe(DEMARRER.en))).toContain('<html lang="en"');
    for (const a of Object.values(DEMARRER)) {
      expect(lire('sitemap.xml'), a).toContain(`<loc>https://app.messagingme.fr${a}</loc>`);
      expect(lire('llms.txt'), a).toContain(`(https://app.messagingme.fr${a})`);
    }
  });

  it('🔴 l’en-tête de chaque page porte « Démarrer » et l’inscription en vert, jamais la connexion hors du burger, le pied à « Démarrer », et les offres de la page Tarifs ouvrent le tunnel', () => {
    for (const p of pagesHtml().filter((x) => lire(x).includes('<header class="cadre entete">'))) {
      const html = lire(p);
      const entete = html.match(/<header class="cadre entete">[\s\S]*?<\/header>/)![0];
      // Julien, 2026-12-24 : le bouton vert était « Se connecter », qui ne sert qu'aux clients déjà inscrits.
      const verts = [...entete.matchAll(/<a class="bouton bouton-vert[^"]*" href="([^"]+)"/g)].map((m) => m[1]!);
      expect(verts.length, `${p} : le bouton du burger, celui du bureau`).toBe(2);
      for (const u of verts) expect(u, p).toMatch(/^https:\/\/console\.messagingme\.app\/signup\?src=site-[a-z0-9-]+(&amp;lang=(en|pt))?$/);
      // Julien, 2026-12-29 : « à la place on voit se connecter, c'est débile ». La connexion reste dans le burger et au pied.
      const connexion = /<a class="([^"]*)" href="https:\/\/console\.messagingme\.app\/login\?src=site-connexion/g;
      expect([...entete.matchAll(connexion)].map((m) => m[1]), p).toEqual(['burger-ligne']);
      // La vitrine portugaise (sous pt/) a son tunnel depuis le 2026-12-17 : la jumelle de /demarrer/.
      const adresse = p.startsWith('en/') ? DEMARRER.en : p.startsWith('pt/') ? JUMELLES_PT[DEMARRER.fr] : DEMARRER.fr;
      expect([...entete.matchAll(/<a class="bouton bouton-plein (entete|nav)-demarrer" href="([^"]+)"/g)].map((m) => [m[1], m[2]]), p)
        .toEqual([['entete', adresse], ['nav', adresse]]);
      const pied = html.match(/<footer class="pied">[\s\S]*?<\/footer>/)?.[0];
      expect(pied, p).toContain(`href="${adresse}"`);
      expect(pied, p).toContain('href="https://console.messagingme.app/login?src=site-connexion');
    }
    for (const [fichier, demarrer] of [['tarifs/index.html', DEMARRER.fr], ['en/pricing/index.html', DEMARRER.en]] as const) {
      const html = vue(lire(fichier));
      const offres = html.match(/<ul class="cadre tarifs-grille">[\s\S]*?<\/ul>\n {2}<\/section>/)?.[0] ?? '';
      const boutons = [...offres.matchAll(/<h2 class="tarif-nom">([^<]+)<\/h2>[\s\S]*?<a class="bouton [^"]+" href="([^"]+)">/g)].map((m) => [m[1], m[2]]);
      // Le Solo a son chemin dans le tunnel et son essai (2026-12-17) : sa carte ouvre le tunnel sur le Solo.
      expect(boutons.slice(0, 3), fichier).toEqual([['Free', `${demarrer}?offre=free`], ['Solo', `${demarrer}?offre=solo`], ['Pro', `${demarrer}?offre=pro`]]);
      // L'appel du bas de page aussi, pour la Free.
      expect(html.match(/<section class="f-appel">[\s\S]*?<\/section>/)?.[0], fichier).toContain(`href="${demarrer}?offre=free"`);
    }
    // Et l'accueil y mène depuis sa une.
    expect(lire('index.html').match(/<section class="cadre une">[\s\S]*?<div class="scene-cadre">/)?.[0]).toContain(`href="${DEMARRER.fr}"`);
    expect(lire('en/index.html').match(/<section class="cadre une">[\s\S]*?<div class="scene-cadre">/)?.[0]).toContain(`href="${DEMARRER.en}"`);
    // `site.js` ne répond qu'à `?offre=free` ou `?offre=pro`, les valeurs que les réponses portent.
    expect(lire('site.js')).toContain('offre=(free|solo|pro|business|entreprise)');
  });
});

/**
 * FREE ET PRO SANS ARTICLE (Julien, 2026-10-30 : « on arrête de dire en français la Free ou le Pro, c'est Free ou Pro, ou
 * formule Free ou formule Pro »). Toute la vitrine française, tournures dérivées comprises, FAQ du plugin comprise (« oui,
 * partout »). Seuls restent les libellés de la console cités entre guillemets, comme le bouton « Passer en Pro », que Julien
 * a gardé.
 */
describe('Free et Pro, sans article, sur la vitrine française', () => {
  const ARTICLE = /(?<![\p{L}’'])(?:la|le|au|du|en)\s+(?:Free|Pro)\b/iu;
  it('aucune page française ne dit « la Free », « le Pro », « en Free », « au Pro »', () => {
    const francaises = pagesHtml().filter((p) => !p.startsWith('en/') && p !== '404.html');
    expect(francaises.length).toBeGreaterThan(40);
    for (const p of francaises) {
      // Le texte affiché, sans les libellés cités entre guillemets français.
      const lu = corps(lire(p)).replace(/«[^»]*»/g, '');
      const m = lu.match(new RegExp(`.{0,40}${ARTICLE.source}.{0,40}`, 'iu'));
      expect(m?.[0], p).toBeUndefined();
    }
  });

  it('llms.txt non plus, dans sa partie française', () => {
    const francais = lire('llms.txt').split('## In English')[0]!.replace(/«[^»]*»/g, '');
    expect(francais.match(new RegExp(`.{0,40}${ARTICLE.source}.{0,40}`, 'iu'))?.[0]).toBeUndefined();
  });
});

describe('Business et Entreprise, et les mots du guide (Julien, 2026-10-30)', () => {
  it('🔴 Business et Entreprise ont leur carte, aux chiffres du code, et finissent sur la démo et le contact, sans demande', () => {
    // Depuis le 2026-11-13, une carte ne dit plus que son nom et son prix (Julien : « pas de textes qui décrivent les options »).
    for (const [langue, business, entreprise, devis, contact] of [
      ['fr', `${PRIX_BUSINESS_HT_CENTIMES.mois / 100}&nbsp;€`, 'Entreprise', 'Sur devis', '/contact/'],
      ['en', `€${PRIX_BUSINESS_HT_CENTIMES.mois / 100}`, 'Enterprise', 'On quote', '/en/contact/'],
    ] as const) {
      const offre = TEXTES_TUNNEL[langue].questions.find((x) => x.id === 'offre')!;
      expect(offre.voies!.map((v) => v.titre), langue).toEqual(['Free', 'Solo', 'Pro', 'Business', entreprise]);
      expect(offre.voies!.map((v) => v.plus.length + v.moins.length), langue).toEqual([0, 0, 0, 0, 0]);
      expect(offre.voies![3]!.prix, langue).toBe(business);
      expect(offre.voies![4]!.prix, langue).toBe(devis);
      const echange = TEXTES_TUNNEL[langue].issues.find((x) => x.id === 'echange')!;
      expect(echange.contact, langue).toBe(true);
      for (const p of PAGES.filter((x) => x.langue === langue)) {
        const article = lire(fichierDe(p.adresse)).match(/<article class="bt-chemin" data-chemin="echange"[\s\S]*?<\/article>/)?.[0] ?? '';
        expect(article, p.adresse).toContain(`href="${contact}#formulaire"`);
        expect(article, p.adresse).toContain(`href="${contact}"`);
        expect(article, p.adresse).not.toMatch(/data-copier|installer-le-plugin|install-the-plugin|signup/);
        expect(article, p.adresse).not.toContain('data-offre=');
      }
    }
  });

  it('les formules tiennent sur une rangée, sans carrousel ni flèches (2026-11-13 : elles ne disent plus que leur nom et leur prix)', () => {
    for (const p of PAGES) {
      const html = lire(fichierDe(p.adresse));
      expect(html, p.adresse).toContain('<div class="bt-voies" id="voies-offre">');
      expect(html, p.adresse).not.toMatch(/bt-carrousel|bt-fleche|data-defiler/);
    }
    expect(lire('site.js')).not.toContain('data-defiler');
    expect(lire('site.css')).not.toMatch(/bt-carrousel|bt-fleche/);
  });

  it('les mots du guide se déplient un à un, sans nombre au titre, avec les liens de Meta et des magasins', () => {
    for (const langue of ['fr', 'en'] as const) {
      const { lexique, issues } = TEXTES_TUNNEL[langue];
      expect(lexique.titre, langue).not.toMatch(/\d|\b(deux|trois|quatre|cinq|two|three|four|five)\b/i);
      const liens = lexique.termes.flatMap((x) => x.liens ?? []).map((l) => l.href);
      expect(liens, langue).toEqual(expect.arrayContaining([MAGASINS.metaBusiness, MAGASINS.appStore, MAGASINS.googlePlay]));
      // La voie qui garde l'application porte les mêmes magasins : WhatsApp ordinaire y installe WhatsApp Business.
      // Seule elle (2026-11-12) : on ne fait plus télécharger l'application à qui ne l'a pas.
      expect(issues.filter((x) => x.liens).map((x) => x.id), langue).toEqual(['ordinaire']);
      expect(issues.find((x) => x.id === 'ordinaire')!.liens?.map((l) => l.href), langue).toEqual([MAGASINS.appStore, MAGASINS.googlePlay]);
    }
    for (const p of PAGES) {
      const html = lire(fichierDe(p.adresse));
      expect(html.match(/<details class="bt-mot">/g)?.length, p.adresse).toBe(TEXTES_TUNNEL[p.langue].lexique.termes.length);
      for (const href of Object.values(MAGASINS)) expect(html, p.adresse).toContain(`href="${href}" rel="noopener"`);
    }
  });
});
