import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { DROITS, PRIX_PRO_HT_CENTIMES } from '../src/offres/offres';
import { CODE_RE } from '../src/http/widget-public';
import { PRIX_NUMERO_HT_CENTIMES } from '../src/stripe/abonnement';
import { schema } from '../src/config';
import { adresseDuScript, baliseDuScript } from '../src/widgets/adresses';
import { API_PUBLIQUE, AUTORISATION_CODEX, COMMANDE_DEMARRAGE, COMMANDES_CODEX, COMMANDES_PLUGIN, SERVEUR_PLUGIN_MCP } from '../web/lib/demarrer';
import { MARQUE_DEBUT } from '../scripts/plugin/generer';
import { EXEMPLES_SDK, VERSION_SDK } from '../web/lib/exemples-code';
import { CATALOGUE_MCP, type NomOutilMcp } from '../web/lib/partage/catalogue-mcp';
import { NOMS_OFFRES, offreDeLaCarte } from '../scripts/vitrine/offres-outils';
import { SITE, lire, pagesHtml, parAttribut, texte, vue } from './vitrine-lecture';

/**
 * LA SECTION DÉVELOPPEURS DE LA VITRINE DIT CE QUE LE PRODUIT FAIT (lot 18). La vitrine est du HTML statique, publiée par
 * Vercel sans build : rien ne la relie au code, sauf ce test. Il tient les chiffres de la Free et le prix du Pro, la
 * commande qui branche Claude Code, les outils que montre le terminal, la balise de la bulle et l'exemple du SDK ; puis
 * les liens entre les pages, et ce que lisent les moteurs (plan du site, `llms.txt`, langues).
 *
 * ⚠️ C'est parce qu'il lit `site/` que `ci.yml` ne l'ignore plus : un push de la vitrine seule lance la CI.
 */

const FR = 'buildwithyourai/index.html';
const EN = 'en/buildwithyourai/index.html';
const ADRESSE_FR = 'https://app.messagingme.fr/buildwithyourai/';
const ADRESSE_EN = 'https://app.messagingme.fr/en/buildwithyourai/';

const PAGES = { fr: lire(FR), en: lire(EN) };

/** Une colonne du premier écran (`build` ou `run`) : de son ouverture à celle de la suivante, ou aux portes du code. */
const colonne = (html: string, nom: 'build' | 'run'): string =>
  html.split(`data-colonne="${nom}"`)[1]?.split(/data-colonne="|<nav class="dev-portes"/)[0] ?? '';

describe('les chiffres de l’offre sont ceux du code', () => {
  const ATTENDU: Record<string, number> = {
    'base.envois-modeles-mois': DROITS.base.limites.envoisModelesMois ?? NaN,
    'base.contacts': DROITS.base.limites.contacts ?? NaN,
    'base.utilisateurs': DROITS.base.limites.utilisateurs ?? NaN,
    'pro.prix-mois': PRIX_PRO_HT_CENTIMES.mois / 100,
    'pro.utilisateurs': DROITS.pro.limites.utilisateurs ?? NaN,
    // Le Pro resserré (spec offres v2, livraison 5) : ses contacts ont une limite, la page la dit.
    'pro.contacts': DROITS.pro.limites.contacts ?? NaN,
    // « 3,50 » et « 3.50 » se lisent 350 : les centimes, comme la constante que la route compare au prix de Stripe.
    'numero.prix-mois': PRIX_NUMERO_HT_CENTIMES,
    // Le crédit IA offert au premier numéro, en euros : le défaut du code.
    'credit.offert-euros': schema.shape.CREDIT_OFFERT_MICRO_EUR.parse(undefined) / 1_000_000,
  };

  for (const [langue, html] of Object.entries(PAGES)) {
    it(`page ${langue} : chaque chiffre marqué vaut ce que dit le code, et tous y sont`, () => {
      const marques = parAttribut(html, 'data-offre');
      for (const { valeur, contenu } of marques) {
        expect(Object.keys(ATTENDU), `clé inconnue ${valeur}`).toContain(valeur);
        expect(Number(texte(contenu).replace(/\D/g, '')), `${valeur} sur la page ${langue}`).toBe(ATTENDU[valeur]);
      }
      expect(new Set(marques.map((m) => m.valeur))).toEqual(new Set(Object.keys(ATTENDU)));
    });
  }
});

describe('les commandes qui branchent Claude Code sont celles du plugin (lot 10, B)', () => {
  for (const [langue, html] of Object.entries(PAGES)) {
    it(`page ${langue} : les deux commandes, puis le lancement, une par bloc (collées ensemble, Claude Code n’en lancerait qu’une)`, () => {
      const blocs = Object.fromEntries(parAttribut(html, 'data-commande').map((b) => [b.valeur, texte(b.contenu).trim()]));
      expect(blocs).toEqual({ 'plugin-1': COMMANDES_PLUGIN[0], 'plugin-2': COMMANDES_PLUGIN[1], demarrage: COMMANDE_DEMARRAGE,
        'codex-1': COMMANDES_CODEX[0], 'codex-2': COMMANDES_CODEX[1], 'codex-login': AUTORISATION_CODEX,
      });
      expect(texte(parAttribut(html, 'data-commande-terminal')[0]?.contenu ?? '')).toBe(COMMANDE_DEMARRAGE);
      // Le nom que /mcp affiche pour le serveur du plugin.
      expect(parAttribut(html, 'data-serveur').map((b) => texte(b.contenu))).toEqual([SERVEUR_PLUGIN_MCP]);
    });
  }

  it('toute ligne `/plugin` de la vitrine est une commande du plugin, et plus aucun bloc de code ne montre `claude mcp add`', () => {
    let vues = 0;
    for (const page of pagesHtml()) {
      const html = lire(page);
      for (const m of texte(html).matchAll(/^\s*(\/plugin [^\n]*?)\s*$/gm)) {
        expect([...COMMANDES_PLUGIN] as string[], page).toContain(m[1]!);
        vues++;
      }
      for (const bloc of html.matchAll(/<pre[^>]*>([\s\S]*?)<\/pre>/g)) expect(texte(bloc[1]!), page).not.toContain('claude mcp add');
    }
    // Deux par page développeurs, deux à l'accueil : une commande disparue ne doit pas rendre ce test vide.
    expect(vues).toBeGreaterThanOrEqual(6);
  });

  it('aucun lien vers `/mcp` sur le domaine de la console, où il rend 404', () => {
    for (const page of pagesHtml()) expect(lire(page), page).not.toMatch(/console\.messagingme\.app\/mcp/);
  });
});

describe('le terminal montre de vrais outils et la vraie balise', () => {
  for (const [langue, html] of Object.entries(PAGES)) {
    it(`page ${langue} : chaque outil existe, sous son nom, dans un ordre que le produit accepte`, () => {
      // La séance de mise en service est la colonne Build (2026-11-18) ; la colonne Run montre d'autres outils, tenus
      // par le test suivant.
      const marques = parAttribut(colonne(html, 'build'), 'data-outil');
      expect(marques.length).toBeGreaterThan(0);
      for (const { valeur, contenu } of marques) {
        expect(Object.keys(CATALOGUE_MCP), valeur).toContain(valeur);
        expect(texte(contenu), `le nom affiché de ${valeur}`).toBe(valeur);
      }
      const outils = marques.map((o) => o.valeur);
      const rang = (o: string) => {
        expect(outils, `${o} manque à la séance`).toContain(o);
        return outils.indexOf(o);
      };
      // La mise en service du plugin lit d'abord où en est l'espace.
      expect(rang('get_setup_state')).toBe(0);
      expect(rang('create_agent')).toBeGreaterThan(rang('get_setup_state'));
      // L'import du site range ses fiches dans l'agent : après sa création.
      expect(rang('import_site')).toBeGreaterThan(rang('create_agent'));
      // L'activation refuse un agent sans fiche complète ni outil actif (`activate_agent`, src/mcp/outils-agent.ts).
      expect(rang('activate_agent')).toBeGreaterThan(Math.max(rang('import_site'), rang('update_agent'), rang('set_agent_tools')));
      // Seul un agent actif répond.
      expect(rang('set_default_responder')).toBeGreaterThan(rang('activate_agent'));
      expect(outils.at(-1)).toBe('create_widget');
    });

    it(`page ${langue} : la balise de la bulle a la forme que rend le produit`, () => {
      const [balise] = parAttribut(html, 'data-balise');
      expect(balise).toBeDefined();
      const vue = texte(balise!.contenu).trim();
      const code = /\/widget\/([^.]+)\.js/.exec(vue)?.[1] ?? '';
      // Le format d'un code de widget, celui que la route publique accepte.
      expect(code).toMatch(CODE_RE);
      expect(vue).toBe(baliseDuScript(adresseDuScript(API_PUBLIQUE, code)));
    });

    it(`page ${langue} : l’exemple de code est celui du SDK, compilé par la CI`, () => {
      const [exemple] = parAttribut(html, 'data-exemple');
      expect(exemple?.valeur).toBe('sdk.premierAppel');
      expect(texte(exemple!.contenu).trim()).toBe(EXEMPLES_SDK.premierAppel.code);
      // Le paquet n'est pas sur npm : la page dit comment l'installer, à la version que la doc fait installer.
      const [installation] = parAttribut(html, 'data-installation');
      expect(texte(installation?.contenu ?? '').trim()).toBe(`npm install github:messagingme/messagingme-sdk#v${VERSION_SDK}`);
    });

    it(`page ${langue} : la voie « Votre IA » donne l’adresse du serveur MCP de l’API publique`, () => {
      const [adresse, ...autres] = parAttribut(html, 'data-adresse');
      expect(adresse?.valeur).toBe('mcp');
      expect(texte(adresse!.contenu).trim()).toBe(`${API_PUBLIQUE}/mcp`);
      expect(autres).toEqual([]);
    });
  }
});

/**
 * LA PAGE « AVEC VOTRE IA » MONTRE BUILD ET RUN DÈS L'OUVERTURE (Julien, 2026-11-18, spec
 * `2026-11-18-menu-solutions-et-page-avec-votre-ia-design.md`). Les volets Run montrent de vrais outils, et chacun porte
 * l'offre qui l'ouvre, CALCULÉE comme les étiquettes du catalogue : une page qui dirait « Free » sur un geste du Pro
 * ferait une promesse fausse en tête de page.
 */
describe('les volets Build et Run', () => {
  const MOTEURS = ['Claude', 'ChatGPT', 'Mistral', 'Perplexity', 'Codex', 'Cursor'];
  for (const [langue, html] of Object.entries(PAGES) as Array<['fr' | 'en', string]>) {
    it(`page ${langue} : cinq volets Run, de vrais outils, et la pastille de l’offre qui les ouvre`, () => {
      const volets = [...colonne(html, 'run').matchAll(/<details class="ia-volet"[^>]*data-offre-volet="(\w+)"[^>]*>([\s\S]*?)<\/details>/g)];
      expect(volets).toHaveLength(5);
      volets.forEach(([, offre, contenu], i) => {
        const outils = parAttribut(contenu!, 'data-outil').map((o) => o.valeur);
        expect(outils.length, `volet ${i + 1}`).toBeGreaterThan(0);
        for (const o of outils) expect(Object.keys(CATALOGUE_MCP), o).toContain(o);
        const attendue = offreDeLaCarte({ outils: outils as NomOutilMcp[] });
        expect(offre, `volet ${i + 1} (${outils.join(', ')})`).toBe(attendue);
        expect(contenu, `volet ${i + 1}`).toContain(`<span class="ia-offre">${NOMS_OFFRES[langue][attendue]}</span>`);
      });
      // Le premier geste est le numéro, relié depuis toute IA par le lien qu'elle donne (2026-12-25, plan
      // 2026-12-25-tunnel-numero-tous-assistants) ; le scénario suit.
      expect(parAttribut(volets[0]![2]!, 'data-outil').map((o) => o.valeur)).toEqual(['start_whatsapp_connection', 'watch_whatsapp_connection']);
      expect(parAttribut(volets[1]![2]!, 'data-outil').map((o) => o.valeur)).toEqual(['create_scenario', 'send_scenario_to_contact']);
    });

    it(`page ${langue} : la colonne Build est gratuite, quatre volets`, () => {
      const build = colonne(html, 'build');
      expect(build.match(/<details class="ia-volet"/g)).toHaveLength(4);
      expect(build).toContain('class="dev-gratuit"');
    });

    it(`page ${langue} : toute IA d’abord, puis celle qui travaille seule, puis le plugin (Julien, 2026-12-25)`, () => {
      // La voie « Votre IA » (l'adresse du serveur) précède celles du plugin ; Run précède Build ; et la section des IA
      // qui travaillent seules nomme Hermes, Muse, OpenClaw et Manus, sans étapes propres à chacun.
      const rang = (s: string) => {
        expect(html.split(s).length - 1, s).toBe(1);
        return html.indexOf(s);
      };
      expect(rang('data-adresse="mcp"')).toBeLessThan(rang('data-commande="plugin-1"'));
      expect(rang('data-commande="plugin-1"')).toBeLessThan(rang('data-commande="codex-1"'));
      expect(rang('data-colonne="run"')).toBeLessThan(rang('data-colonne="build"'));
      const seule = html.split('<section class="f-bloc bande-claire" id="agents">')[1]?.split('</section>')[0] ?? '';
      for (const nom of ['Hermes', 'Muse', 'OpenClaw', 'Manus']) expect(texte(seule), nom).toContain(nom);
      expect(seule.split('<li>').length - 1).toBe(3);
      expect(rang('id="demarrer"')).toBeLessThan(rang('id="agents"'));
      expect(rang('id="agents"')).toBeLessThan(rang('id="construire"'));
      // « Ce que vous gardez » nomme la formule qui suffit et celle qui ouvre le reste : celles que le code calcule.
      const payant = offreDeLaCarte({ outils: ['tag_contacts', 'create_scenario', 'prepare_campaign', 'get_campaign_stats'] });
      expect(payant).not.toBe('base');
      expect(offreDeLaCarte({ outils: ['start_whatsapp_connection', 'watch_whatsapp_connection', 'get_conversation', 'reply_in_open_window'] })).toBe('base');
      for (const offre of [payant, 'base'] as const) expect(texte(seule), offre).toContain(NOMS_OFFRES[langue][offre]);
    });

    it(`page ${langue} : 🔴 un volet qui prépare un envoi montre le clic avant que rien ne parte (relecture du 2026-12-26)`, () => {
      // Ces trois outils PRÉPARENT : l'envoi attend le clic d'un administrateur (`src/mcp/outils-scenarios.ts`, « NOTHING IS
      // SENT BEFORE THAT CLICK » ; `src/aide/faq.ts` pour la campagne). Le volet « Créer un scénario » montrait le message
      // reçu sans ce clic : une promesse que le produit refuse. `data-clic` marque la ligne où la personne dit avoir cliqué.
      const PREPARENT = ['send_scenario_to_contact', 'send_template_to_contact', 'prepare_campaign'] as const;
      for (const p of PREPARENT) expect(Object.keys(CATALOGUE_MCP), p).toContain(p);
      const volets = [...colonne(html, 'run').matchAll(/<details class="ia-volet"[^>]*>([\s\S]*?)<\/details>/g)].map((m) => m[1]!);
      let vus = 0;
      for (const contenu of volets) {
        const prepare = Math.max(...PREPARENT.map((p) => contenu.indexOf(`data-outil="${p}"`)));
        if (prepare < 0) continue;
        vus++;
        const clic = contenu.indexOf(' data-clic');
        expect(clic, 'la ligne du clic vient après l’outil qui prépare').toBeGreaterThan(prepare);
        // Rien ne part avant : ni le résultat montré, ni la lecture de ce que le clic a fait.
        expect(contenu.indexOf('class="ia-resultat"'), 'le résultat vient après le clic').toBeGreaterThan(clic);
        const lance = contenu.indexOf('data-outil="launch_campaign"');
        if (lance >= 0) expect(lance, 'launch_campaign lit ce que le clic a fait').toBeGreaterThan(clic);
      }
      expect(vus).toBeGreaterThan(0);
    });

    it(`page ${langue} : le titre nomme les moteurs dans l’ordre, et jamais Gemini (Julien, 2026-11-18)`, () => {
      const h1 = /<h1>([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? '';
      const lu = texte(parAttribut(h1, 'data-moteurs')[0]?.contenu ?? '');
      const rangs = MOTEURS.map((m) => lu.indexOf(m));
      expect(rangs.every((r) => r >= 0), lu).toBe(true);
      expect([...rangs].sort((a, b) => a - b)).toEqual(rangs);
      expect(html).not.toMatch(/gemini/i);
    });
  }
});

describe('les liens entre les pages', () => {
  it('plus aucun lien vers l’ancien bloc `/#developpeurs`', () => {
    for (const page of pagesHtml()) expect(lire(page), page).not.toContain('/#developpeurs');
  });

  it('chaque page française qui porte le menu mène à `/buildwithyourai/` (« Avec votre IA »), sur ordinateur et sur téléphone', () => {
    const avecMenu = pagesHtml().filter((p) => lire(p).includes('<html lang="fr"') && lire(p).includes('aria-label="Principale"'));
    expect(avecMenu.length).toBeGreaterThanOrEqual(12);
    for (const page of avecMenu) {
      const html = lire(page);
      expect(html.match(/href="\/buildwithyourai\/"/g)?.length ?? 0, page).toBeGreaterThanOrEqual(2);
    }
  });

  for (const page of ['index.html', FR, EN]) {
    it(`${page} : chaque lien interne mène à une page qui existe`, () => {
      for (const m of lire(page).matchAll(/href="(\/[^"#?]*)/g)) {
        const chemin = m[1]!;
        const fichier = chemin.endsWith('/') ? join(SITE, chemin, 'index.html') : join(SITE, chemin);
        expect(existsSync(fichier), `${page} -> ${chemin}`).toBe(true);
      }
    });
  }

  it('la page anglaise ouvre la console en anglais', () => {
    const liens = [...PAGES.en.matchAll(/href="(https:\/\/console\.messagingme\.app[^"]*)"/g)].map((m) => m[1]!);
    expect(liens.length).toBeGreaterThanOrEqual(2);
    for (const l of liens) expect(new URL(l.replace(/&amp;/g, '&')).searchParams.get('lang'), l).toBe('en');
  });

  it('les deux pages se déclarent l’une l’autre, le français par défaut', () => {
    for (const html of Object.values(PAGES)) {
      expect(html).toContain(`<link rel="alternate" hreflang="fr" href="${ADRESSE_FR}">`);
      expect(html).toContain(`<link rel="alternate" hreflang="en" href="${ADRESSE_EN}">`);
      expect(html).toContain(`<link rel="alternate" hreflang="x-default" href="${ADRESSE_FR}">`);
    }
    expect(PAGES.fr).toContain(`<link rel="canonical" href="${ADRESSE_FR}">`);
    expect(PAGES.en).toContain(`<link rel="canonical" href="${ADRESSE_EN}">`);
  });
});

describe('ce que lisent les moteurs et les modèles', () => {
  it('les deux pages portent la FAQ générée (son contenu est tenu par tests/plugin-faq.test.ts)', () => {
    for (const html of Object.values(PAGES)) expect(html).toContain(MARQUE_DEBUT);
    expect(lire('llms.txt')).toContain('https://app.messagingme.fr/buildwithyourai/#faq');
    expect(lire('llms.txt')).toContain('https://github.com/messagingme/messagingme-plugin');
  });

  it('le plan du site et `llms.txt` citent les deux pages', () => {
    for (const fichier of ['sitemap.xml', 'llms.txt']) {
      expect(lire(fichier), fichier).toContain(ADRESSE_FR);
      expect(lire(fichier), fichier).toContain(ADRESSE_EN);
    }
  });
});

describe('le démarrage passe par le plugin, sans créer d’espace avant (Julien, 2026-10-19)', () => {
  // L'espace naît à l'autorisation : « Continuer avec Google » sur une adresse inconnue le crée, avec son admin
  // (`creerEspaceParGoogle`, tenu par tests/http-oauth.test.ts). Envoyer d'abord vers l'inscription de la console était
  // un détour, et le portefeuille Meta n'est demandé qu'au numéro, dans /messagingme:demarrer.
  for (const [langue, html] of Object.entries(PAGES)) {
    it(`page ${langue} : aucun lien vers l’inscription, les appels mènent au plugin et à son dépôt`, () => {
      // Le corps de la page : l'en-tête, commun à tout le site, porte « Créer mon espace » (Julien, 2026-12-24).
      expect(html.replace(/<header class="cadre entete">[\s\S]*?<\/header>/, '')).not.toContain('console.messagingme.app/signup');
      // Les étapes portent la bande claire de la page (2026-10-20)
      expect(html).toContain('<section class="f-bloc dev-etapes bande-claire" id="demarrer">');
      expect(html.split('href="#demarrer"').length - 1, 'le haut et le bas de la page').toBe(2);
      expect(html).toContain('href="https://github.com/messagingme/messagingme-plugin"');
      // Sous les boutons du haut : aucun compte, un numéro fourni, un compte Meta Business ou l'application WhatsApp Business
      // seulement (Julien, 2026-10-19, puis 2026-10-26).
      const promesses = html.split('<ul class="dev-sans">')[1]?.split('</ul>')[0] ?? '';
      expect(promesses.split('<li>').length - 1).toBe(3);
    });
  }
  for (const page of ['tarifs/index.html', 'en/pricing/index.html']) {
    // Depuis le 2026-10-30, chaque offre ouvre le tunnel du numéro, l'offre déjà choisie (`tests/vitrine-tunnel.test.ts`) :
    // son bout mène la Free au plugin et le Pro à sa souscription, jamais l'une à l'inscription de l'autre.
    it(`${page} : la Free se démarre par le tunnel, qui mène au plugin, jamais par l’inscription`, () => {
      const html = vue(lire(page));
      const free = html.slice(html.indexOf('<h2 class="tarif-nom">Free</h2>'), html.indexOf('<h2 class="tarif-nom">Pro</h2>'));
      expect(free.length).toBeGreaterThan(0);
      expect(free).toMatch(/href="\/(en\/get-started|demarrer)\/\?offre=free"/);
      expect(free).not.toContain('signup');
    });

    it(`${page} : le Pro s'ouvre sur le tunnel, l’offre Pro choisie, jamais sur l’inscription de la Free (Julien, 2026-10-28)`, () => {
      const html = vue(lire(page));
      const debut = html.indexOf('<h2 class="tarif-nom">Pro</h2>');
      const pro = html.slice(debut, html.indexOf('<h2 class="tarif-nom">', debut + 1));
      expect(pro.length).toBeGreaterThan(0);
      // Le tunnel répond « Le Pro » à l'ouverture ; son bout mène à `signup?offre=pro` (`arriveeDUnNouvelEspace`).
      expect(pro).toMatch(/href="\/(en\/get-started|demarrer)\/\?offre=pro"/);
      expect(pro).not.toMatch(/signup(?!\?offre=pro)/);
    });
  }
});
