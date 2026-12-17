import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { PRIX_NUMERO_HT_CENTIMES } from '../src/stripe/abonnement';
import { OFFRES_RECHARGE } from '../src/stripe/offres';
import { TEXTES_BOUTIQUES } from '../scripts/vitrine/boutique-textes';
import { PRIX_NUMERO_AFFICHE_HT_CENTIMES } from '../scripts/vitrine/tunnel-textes';
import { ENTREES } from '../web/lib/registre-vitrine';
import { fichierDe } from '../scripts/vitrine/cas';
import { JUMELLES_PT } from '../scripts/vitrine/jumelles-pt';
import { SITE, lire, pagesHtml, texte } from './vitrine-lecture';
import { FAQ } from '../scripts/plugin/faq';
import { OUTILS } from '../src/mcp/outils';
import { DROITS, ESSAI_PRO_JOURS, PRIX_PRO_HT_CENTIMES, type Offre } from '../src/offres/offres';
import { etiquetteDOffre } from '../scripts/vitrine/offres-outils';
import type { Langue } from '../scripts/vitrine/cas-textes';

/**
 * LA PAGE « BOUTIQUES SHOPIFY » (plan `docs/superpowers/plans/2026-10-24-boutiques-shopify.md`). Qu'elle soit égale à sa
 * génération, `tests/vitrine-cas.test.ts` le tient ; ici, ce qu'elle PROMET. Son tunnel du numéro, commun à d'autres
 * pages depuis le 2026-10-30, se teste dans `tests/vitrine-tunnel.test.ts`.
 */
const boutiques = ENTREES.filter((e) => e.enLigne && e.nature === 'boutique');
const corps = (html: string): string => texte(html
  .replace(/<header class="cadre entete">[\s\S]*?<\/header>/, '')
  .replace(/<footer class="pied">[\s\S]*?<\/footer>/, '')
  .replace(/<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>|<!--[\s\S]*?-->/g, ''));
const phrases = (t: string): string[] => t.split(/(?<=[.!?])\s+|\n/).map((x) => x.trim()).filter((x) => x !== '');

describe('la page Boutiques Shopify', () => {
  it('existe dans les deux langues, au menu Solutions de chaque page', () => {
    expect(boutiques.map((e) => e.cle)).toEqual(['shopify']);
    for (const e of boutiques) {
      expect(lire(fichierDe(e.fr.adresse))).toContain('<html lang="fr"');
      expect(lire(fichierDe(e.en.adresse))).toContain('<html lang="en"');
      // La vitrine portugaise (sous pt/, 2026-12-17) a le même menu Solutions, vers la jumelle portugaise.
      for (const p of pagesHtml().filter((x) => lire(x).includes('<header class="cadre entete">'))) {
        const attendue = p.startsWith('en/') ? e.en.adresse : p.startsWith('pt/') ? JUMELLES_PT[e.fr.adresse] : e.fr.adresse;
        expect(attendue, `${e.fr.adresse} : sa jumelle portugaise`).toBeDefined();
        expect(lire(p), p).toContain(`href="${attendue}"`);
      }
    }
  });

  it('cite les prix du code : le numéro fourni et la recharge la plus petite du crédit IA', () => {
    expect(PRIX_NUMERO_AFFICHE_HT_CENTIMES).toBe(PRIX_NUMERO_HT_CENTIMES);
    expect(OFFRES_RECHARGE).toContain('refill_5');
    const fr = corps(lire(fichierDe(boutiques[0]!.fr.adresse)));
    expect(fr).toContain('3,50 € par mois');
    expect(fr).toContain('dès 5 €');
  });

  it('🔴 l’agent IA n’est jamais dit gratuit, ni sur la page ni dans la FAQ du plugin : il consomme le crédit prépayé', () => {
    const fr = /agent IA[^.]*gratuit|gratuit[^.]*agent IA/i;
    const en = /AI agent[^.]*(for free|free of charge)|(for free|free of charge)[^.]*AI agent/i;
    for (const e of boutiques) {
      for (const [adresse, motif] of [[e.fr.adresse, fr], [e.en.adresse, en]] as const) {
        for (const x of phrases(corps(lire(fichierDe(adresse))))) expect(x, adresse).not.toMatch(motif);
      }
    }
    for (const q of FAQ) {
      for (const x of phrases(q.reponse.fr)) expect(x, q.id).not.toMatch(fr);
      for (const x of phrases(q.reponse.en)) expect(x, q.id).not.toMatch(en);
    }
  });

  const html = (langue: Langue) => lire(fichierDe(langue === 'fr' ? boutiques[0]!.fr.adresse : boutiques[0]!.en.adresse));
  const section = (langue: Langue, id: string) =>
    html(langue).match(new RegExp(`<section class="[^"]*" id="${id}">[\\s\\S]*?</section>`))?.[0] ?? '';
  const rangs = ['base', 'pro', 'business', 'entreprise'] as const;
  /** La plus petite offre qui ouvre tous ces outils, relue dans leur fonction sans le module de la page. */
  const offreDes = (outils: readonly string[]): Offre => {
    const fonctions = outils.map((o) => OUTILS.find((x) => x.nom === o)!.fonction);
    return rangs[Math.max(...fonctions.map((f) => rangs.findIndex((r) => f === null || DROITS[r].fonctions.has(f))))]!;
  };

  it('« Démarrer » mène au tunnel de la page, l’offre choisie depuis sa solution ; « Démo » au formulaire marqué Shopify (Julien, 2026-12-04)', () => {
    const js = lire('site.js');
    for (const langue of ['fr', 'en'] as const) {
      const t = TEXTES_BOUTIQUES.shopify![langue];
      const h = html(langue);
      expect(h, langue).toContain('id="numero"');
      const demarrer = [...h.matchAll(/<a class="bouton bouton-plein" href="([^"]+)">([^<]+)<\/a>/g)].filter((m) => m[2] === t.demarrer).map((m) => m[1]);
      // La une, chaque solution, l'appel final.
      const adresse = langue === 'fr' ? boutiques[0]!.fr.adresse : boutiques[0]!.en.adresse;
      expect(demarrer, langue).toEqual(['#numero', `${adresse}?offre=free#numero`, `${adresse}?offre=pro#numero`, '#numero']);
      // `site.js` ne choisit une offre du tunnel que parmi celles-ci.
      expect(js).toContain('(free|solo|pro|business|entreprise)');
      const demo = [...h.matchAll(/<a class="bouton bouton-trait" href="([^"]+)">([^<]+)<\/a>/g)].filter((m) => m[2] === t.demo).map((m) => m[1]);
      expect(demo, langue).toEqual(Array(3).fill(`${langue === 'en' ? '/en' : ''}/contact/?demo=shopify#formulaire`));
      expect(texte(t.demo), langue).toMatch(/15/);
    }
    // Le formulaire reconnaît la démo Shopify, dans les deux langues, et dit ses 15 minutes.
    expect(js).toMatch(/cle === 'shopify'[^\n]*démo Shopify[^\n]*15 minutes/);
    expect(js).toMatch(/cle === 'shopify'[^\n]*15-minute Shopify demo/);
  });

  it('l’étiquette « Offre Pro » d’une carte est celle que les tests lisent, et seule la carte des promotions la porte', () => {
    expect(etiquetteDOffre('pro', 'fr')).toBe('<span class="bt-offre" data-etiquette="pro">Offre Pro</span>');
    expect(etiquetteDOffre('pro', 'en')).toBe('<span class="bt-offre" data-etiquette="pro">Pro plan</span>');
    // Les promotions sont des campagnes : leur offre se relit dans les outils qui les font.
    expect(offreDes(['prepare_campaign', 'launch_campaign'])).toBe('pro');
    // Le reste de « Ce que nous faisons » est dans la Free : les trois messages, l'import, l'agent, la bulle, les chiffres.
    expect(offreDes(['set_shopify_message', 'import_shopify_customers', 'create_agent', 'activate_agent', 'create_widget', 'get_revenue_stats'])).toBe('base');
    for (const langue of ['fr', 'en'] as const) {
      const cartes = section(langue, 'ventes').split('<li').slice(1);
      const attendues = TEXTES_BOUTIQUES.shopify![langue].ventes.cartes;
      expect(cartes.length, langue).toBe(attendues.length);
      expect(attendues.filter((c) => c.pro).map((c) => c.icone), langue).toEqual(['i-broadcast']);
      attendues.forEach((c, i) => {
        expect(cartes[i]!.startsWith(c.pro ? ' class="bt-payante">' : '>'), `${langue} : ${c.titre}`).toBe(true);
        expect(cartes[i]!.includes('data-etiquette="pro"'), `${langue} : ${c.titre}`).toBe(Boolean(c.pro));
      });
    }
  });

  it('« Vos segments » porte l’étiquette de l’offre qui les cible, et la vraie capture du volet Shopify (Julien, 2026-12-04)', () => {
    // Cibler, enregistrer un segment, en faire une campagne : relu dans les outils qui le font.
    expect(offreDes(['find_contacts', 'create_saved_segment', 'prepare_campaign'])).toBe('pro');
    for (const langue of ['fr', 'en'] as const) {
      const s = section(langue, 'segments');
      expect(s, langue).toContain(etiquetteDOffre('pro', langue));
      // L'image de l'étape 10 de la fiche d'aide, versionnée par son contenu : une capture absente n'aurait pas d'empreinte.
      const src = s.match(/<img src="([^"?]+)\?v=[0-9a-f]{8}"/)?.[1];
      expect(src, langue).toBe(`/img/aide/brancher-ma-boutique-shopify/etape-10${langue === 'en' ? '-en' : ''}.webp`);
      expect(existsSync(join(SITE, src!.slice(1))), langue).toBe(true);
    }
  });

  it('🔴 la solution Pro dit les chiffres de la grille, et la Free qu’elle se pilote sans la console', () => {
    // Ce que la solution affirme sans chiffre : le relire si la grille change.
    expect(DROITS.pro.limites.badge).toBe(false);
    expect(DROITS.pro.limites.numeroInclus).toBe(true);
    expect(DROITS.pro.limites.envoisModelesMois).toBeNull();
    for (const [langue, contacts, utilisateurs, prix] of [
      ['fr', `${DROITS.pro.limites.contacts!.toLocaleString('fr-FR').replace(/\s/g, ' ')} contacts, ceux qui vous écrivent compris`, `${DROITS.pro.limites.utilisateurs} utilisateurs`, `${PRIX_PRO_HT_CENTIMES.mois / 100} € par mois, ${ESSAI_PRO_JOURS} jours d’essai`],
      ['en', `${DROITS.pro.limites.contacts!.toLocaleString('en-US')} contacts, including those who write to you`, `${DROITS.pro.limites.utilisateurs} users`, `€${PRIX_PRO_HT_CENTIMES.mois / 100} a month, a ${ESSAI_PRO_JOURS}-day trial`],
    ] as const) {
      const h = section(langue, 'commencer').replace(/<\/strong>/g, ' ');
      const pro = texte(h.slice(h.indexOf('<h3>Pro</h3>'), h.indexOf('</details>', h.indexOf('<h3>Pro</h3>')))).replace(/\s+/g, ' ');
      expect(pro, langue).toContain(contacts);
      expect(pro, langue).toContain(utilisateurs);
      expect(pro, langue).toContain(prix);
      const free = texte(h.slice(h.indexOf('<h3>Free</h3>'), h.indexOf('<h3>Pro</h3>')));
      expect(free, langue).toMatch(langue === 'fr' ? /la console est en formule Pro/ : /the console comes with Pro/);
      // Les deux contenus restent repliés : on les déplie, on ne les subit pas.
      expect(h, langue).not.toMatch(/<details[^>]* open/);
    }
  });

  it('🔴 la page ne dit jamais « bientôt » : une fonction décidée se dit incluse (Julien)', () => {
    for (const e of boutiques) {
      for (const [adresse, motif] of [[e.fr.adresse, /bientôt|prochainement/i], [e.en.adresse, /\bsoon\b|\bcoming\b/i]] as const) {
        expect(corps(lire(fichierDe(adresse))), adresse).not.toMatch(motif);
      }
    }
  });

  it('les textes des deux langues ont la même forme', () => {
    const { fr, en } = TEXTES_BOUTIQUES.shopify!;
    expect(en.faq.questions.map((q) => q.id)).toEqual(fr.faq.questions.map((q) => q.id));
    // Les mêmes cartes, avec la même étiquette d'offre, dans les deux langues.
    const cartes = (t: typeof fr) => t.ventes.cartes.map((c) => `${c.icone}|${c.pro ? 'pro' : ''}`);
    expect(cartes(en)).toEqual(cartes(fr));
    expect(en.mcp.exemples.length).toBe(fr.mcp.exemples.length);
    expect(en.segments.importes.liste.length).toBe(fr.segments.importes.liste.length);
    expect(en.segments.crees.liste.length).toBe(fr.segments.crees.liste.length);
    const solutions = (t: typeof fr) => t.commencer.solutions.map((s) => `${s.nom}|${s.offre}|${s.liste.length}|${s.intro ? 1 : 0}`);
    expect(solutions(en)).toEqual(solutions(fr));
  });
});
