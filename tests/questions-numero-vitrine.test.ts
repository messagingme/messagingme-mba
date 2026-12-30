import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { OFFRE_CREDIT_WHATSAPP, TEXTES_TUNNEL, type Voie } from '../scripts/vitrine/tunnel-textes';
import { FAQ } from '../src/aide/faq';
import {
  CARTES_MEME_NUMERO, CARTES_OFFRE, DEPLOIEMENT_SECOND, ISSUE_API, ISSUE_FOURNI, ISSUE_FOURNI_APPLICATION, ISSUE_INSTALLER, MAGASINS_APPLICATION, META_BUSINESS_URL,
  NOTE_CARTE_APPLICATION, NOTE_INSTALLER_APPLICATION, QUESTION_APPLICATION, QUESTION_COMPTE, QUESTION_DEPLOIEMENT, QUESTION_FOURNIR, QUESTION_MEME_NUMERO,
  QUESTION_LIGNE_NUMERO, QUESTION_NUMERO, QUESTION_OFFRE, QUESTION_PAIEMENT, QUESTION_SERT, RAPPEL_CARTE, RELIER_EN_GARDANT, SUITE_FOURNI_APPLICATION, SUR_DEVIS, WHATSAPP_ORDINAIRE, prixDeLaCarte,
  type CarteChoix,
} from '../web/lib/questions-numero';
import { AIDE_GARDER_APPLICATION, VITRINE_AIDE, enFrancais } from '../web/lib/partage/aide-connexion';
import { AIDE_NUMERO } from '../src/mcp/mise-en-service';
import { prixLisible, TARIFS_HT } from '../web/lib/partage/devises';

/**
 * LA CONSOLE POSE LES QUESTIONS DE LA VITRINE (2026-10-30, plan `docs/superpowers/plans/2026-10-30-tunnel-numero-console-plugin.md`).
 * L'arbre de Julien vit dans `scripts/vitrine/tunnel-textes.ts` ; la page « Connecter WhatsApp » en reprend les questions 2
 * à 5 (`web/lib/questions-numero.ts`), qui ne peut pas importer la vitrine. Retoucher l'une sans l'autre ferait poser
 * deux arbres différents : ce test compare au mot près, balises et espaces insécables de la vitrine retirés.
 */
const texte = (html: string): string => html.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ');
/** La vitrine affiche l'euro, la console la devise de l'espace : la comparaison se fait en euros. */
const enEuros = (centimes: number, l: 'fr' | 'en'): string => prixLisible(centimes, 'eur', l).replace(/\u00a0/g, ' ');
/** Une voie de la vitrine réduite à ce qu'une carte à puces de la console dit (2026-12-17) : titre, puces, pied. */
const voieEnCarte = (v: Voie) => ({ titre: texte(v.titre), plus: v.plus.map(texte), moins: v.moins.map(texte), pied: v.note === undefined ? null : texte(v.note) });
const carteEn = (c: CarteChoix, l: 'fr' | 'en') => ({ titre: c.titre[l], plus: c.plus.map((x) => x[l]), moins: c.moins.map((x) => x[l]), pied: c.pied?.[l] ?? null });

describe('la console pose les questions du tunnel de la vitrine', () => {
  for (const langue of ['fr', 'en'] as const) {
    const v = TEXTES_TUNNEL[langue];
    const question = (id: string) => v.questions.find((q) => q.id === id)!;
    const issue = (id: string) => v.issues.find((x) => x.id === id)!;

    it(`${langue} : la formule au premier écran de la console, la question et ses quatre cartes au mot près (lot 3b)`, () => {
      const q = question('offre');
      expect(QUESTION_OFFRE.texte[langue]).toBe(texte(q.texte));
      // Le lien vers la grille des formules, plus de « Je ne sais pas » (2026-11-13).
      expect(QUESTION_OFFRE.precision[langue]).toBe(texte(q.precision!));
      expect(q.precision).toContain(`href="${QUESTION_OFFRE.tarifs[langue].replace('https://app.messagingme.fr', '')}"`);
      expect(q.aide, langue).toBeUndefined();
      expect(q.reponses.every((r) => r.vers), langue).toBe(true);
      // Les quatre cartes, dans l'ordre de la vitrine, chacune sous la réponse de même formule.
      const avecFormule = q.reponses.filter((r) => r.offre);
      expect(CARTES_OFFRE.map((c) => c.offre)).toEqual(avecFormule.map((r) => r.offre));
      CARTES_OFFRE.forEach((c, i) => {
        const v = q.voies![i]!;
        expect(c.libelle[langue], c.offre).toBe(texte(avecFormule[i]!.libelle));
        expect(c.titre[langue], c.offre).toBe(texte(v.titre));
        // La vitrine ajoute « sans carte » au badge (Julien, 2026-12-18) ; la console le dit à côté, par son propre
        // témoin (`offre-sans-carte`, `ChoixOffre.tsx`), et seulement quand l'essai sans carte est ouvert à l'espace.
        const sansCarte = { fr: ', sans carte', en: ', no card' }[langue];
        if (v.badge !== undefined) expect(texte(v.badge), c.offre).toMatch(new RegExp(`${sansCarte}$`));
        expect(c.badge?.[langue], c.offre).toBe(v.badge === undefined ? undefined : texte(v.badge).replace(sansCarte, ''));
        // Le prix, son unité et la mention au pied (2026-11-13) : celle des pages ouvertes à toute IA (2026-12-25) ; la vitrine y met des logos.
        const prix = prixDeLaCarte(c.offre, 'eur');
        expect(prix === null ? SUR_DEVIS[langue] : enEuros(prix, langue), c.offre).toBe(texte(v.prix!));
        expect(c.unite?.[langue], c.offre).toBe(v.unite === undefined ? undefined : texte(v.unite));
        const note = v.noteToutes ?? v.note;
        expect(c.note?.[langue], c.offre).toBe(note === undefined ? undefined : texte(note).replace('{claude} {codex}', 'Claude, Codex'));
        expect(c.plus.map((x) => x[langue]), c.offre).toEqual(v.plus.map(texte));
        expect(c.moins.map((x) => x[langue]), c.offre).toEqual(v.moins.map(texte));
      });
    });

    it(`${langue} : « Qui paie vos messages à Meta ? » juste après l’offre ; la carte chez Meta mène à l’arbre, la ligne de crédit au numéro`, () => {
      // Révision du Crédit WhatsApp, lot B (Julien, 2026-11-06) : Pro y mène, par « Claude Code ou Codex » de la question du
      // pilotage (lot 3c) ; Free n'y passe plus depuis le 2026-12-17 : sa question du pilotage (2026-12-29) mène au compte
      // Meta Business ; Business et Entreprise, comme avant, à l'échange.
      const offre = question('offre');
      expect(offre.reponses.filter((r) => r.offre === 'free' || r.offre === 'pro').map((r) => r.vers)).toEqual(['pilote-free', 'pilote']);
      expect(question('pilote').reponses.map((r) => r.vers)).toEqual(['console', 'paiement']);
      expect(question('pilote-free').reponses.map((r) => r.vers)).toEqual(['console', 'compte']);
      const q = question('paiement');
      expect(QUESTION_PAIEMENT.texte[langue]).toBe(texte(q.texte));
      // La vitrine y met un emoji, que la console n'a pas (tests/web-icones.test.ts).
      // La boutade porte le même clin d'œil des deux côtés (Julien, 2026-12-18).
      expect(QUESTION_PAIEMENT.precision[langue]).toBe(texte(q.precision!));
      // Ce qui reste gratuit, sous la boutade, des deux côtés (Julien, 2026-12-18 : « ajoute-la » sur la vitrine).
      expect(q.complement, langue).toBeDefined();
      expect(QUESTION_PAIEMENT.gratuit[langue]).toBe(texte(q.complement!));
      const cartes = [QUESTION_PAIEMENT.carte, QUESTION_PAIEMENT.credit];
      expect(q.voies!.map((x) => texte(x.titre))).toEqual(cartes.map((c) => c.titre[langue]));
      expect(q.voies!.map((x) => texte(x.plus[0]!))).toEqual([
        QUESTION_PAIEMENT.carte.texte[langue], QUESTION_PAIEMENT.credit.texte(enEuros(TARIFS_HT.eur.ligneCredit.mois, langue))[langue],
      ]);
      expect(q.reponses.map((r) => r.libelle)).toEqual(cartes.map((c) => c.titre[langue]));
      expect(q.reponses[0]!.vers).toBe('compte');
      // Les deux liens de la carte chez Meta (lot 3a) : les mêmes mots, les mêmes fiches (la console les vise sur la vitrine).
      expect(q.voies![0]!.liens?.map((l) => ({ libelle: texte(l.libelle), href: l.href })))
        .toEqual(QUESTION_PAIEMENT.carte.liens.map((l) => ({ libelle: l.libelle[langue], href: l.href[langue].replace(VITRINE_AIDE, '') })));
      // La ligne de crédit : en Free, elle vient avec la formule Pro (les mots de la console) ; en Pro, depuis Claude, elle
      // mène au numéro, et Claude fait prendre l'option avant le lien (plan 2026-11-13), plus à l'onglet de la console.
      const g = q.reponses[1]!.grisee!;
      expect(texte(g.free!)).toBe(QUESTION_PAIEMENT.grisee.free[langue]);
      expect(g.pro).toBeUndefined();
      expect(q.reponses[1]!.vers).toBe('numero-ligne');
    });

    it(`${langue} : les voies qui gardent l’application disent qu’on y paie Meta avec sa carte, et elles seules`, () => {
      // Lot 3 du 2026-11-17 : garder la sienne, y mettre un numéro de chez nous, ou y installer le sien.
      // Et (2026-12-30) le numéro de WhatsApp ordinaire, passé d'abord dans WhatsApp Business.
      const gardent = ['garder', 'ordinaire', 'fourni-application', 'installer'];
      for (const id of gardent) expect(issue(id).textes.map(texte), id).toContain(NOTE_CARTE_APPLICATION[langue]);
      for (const x of v.issues.filter((y) => !gardent.includes(y.id))) expect(x.textes.map(texte), x.id).not.toContain(NOTE_CARTE_APPLICATION[langue]);
      // La FAQ du plugin, sur la même question (lot C du Crédit WhatsApp) : la même phrase.
      expect(FAQ.find((q) => q.id === 'numero-dans-l-application')!.reponse[langue]).toContain(NOTE_CARTE_APPLICATION[langue]);
    });

    it(`${langue} : « Avez-vous un compte Meta Business ? », ses trois réponses et leurs notes`, () => {
      const q = question('compte');
      expect(QUESTION_COMPTE.texte[langue]).toBe(texte(q.texte));
      expect(QUESTION_COMPTE.precision[langue]).toBe(texte(q.precision!));
      expect([QUESTION_COMPTE.oui, QUESTION_COMPTE.non, QUESTION_COMPTE.nsp].map((r) => r[langue])).toEqual(q.reponses.map((r) => r.libelle));
      // Les trois mènent à la question de l'application (Julien, 2026-12-17 : avec un compte Meta Business, certains
      // veulent garder leur application, et « Oui » leur montrait l'API seule).
      expect(q.reponses.map((r) => r.vers)).toEqual(['application', 'application', 'application']);
      expect(QUESTION_COMPTE.noteNon[langue]).toBe(texte(q.reponses[1]!.note!));
      const n = QUESTION_COMPTE.noteNsp;
      expect(`${n.avant[langue]}business.facebook.com${n.apres[langue]}`).toBe(texte(q.reponses[2]!.note!));
      expect(q.reponses[2]!.note).toContain(`href="${META_BUSINESS_URL}"`);
    });

    it(`${langue} : la question de l’application : Oui demande si c’est ce numéro-là, Non comment utiliser WhatsApp (2026-12-17)`, () => {
      const q = question('application');
      expect(QUESTION_APPLICATION.texte[langue]).toBe(texte(q.texte));
      expect(QUESTION_APPLICATION.precision[langue]).toBe(texte(q.precision!));
      expect([QUESTION_APPLICATION.oui, QUESTION_APPLICATION.non].map((r) => r[langue])).toEqual(q.reponses.map((r) => r.libelle));
      // Qui utilise l'application y a un numéro (Julien, 2026-12-17) : Oui demande si c'est celui-là ; sans elle, comment
      // utiliser WhatsApp (lot 4 du 2026-11-17).
      expect(q.reponses.map((r) => r.vers)).toEqual(['meme-numero', 'deploiement']);
      expect(q.reponses[1]!.note).toBeUndefined();
      expect(Object.keys(QUESTION_APPLICATION)).not.toContain('noteNon');
    });

    it(`${langue} : le cas 4, « Voulez-vous utiliser ce numéro-là ? » : Oui la garde, Non un 2e compte ou l’API (lot 4)`, () => {
      const q = question('meme-numero');
      expect(QUESTION_MEME_NUMERO.texte[langue]).toBe(texte(q.texte));
      expect(QUESTION_MEME_NUMERO.precision[langue]).toBe(texte(q.precision!));
      expect([QUESTION_MEME_NUMERO.oui, QUESTION_MEME_NUMERO.non].map((r) => r[langue])).toEqual(q.reponses.map((r) => r.libelle));
      expect(q.reponses.map((r) => r.vers)).toEqual(['garder', 'deploiement-second']);
      // Ses deux cartes à puces (2026-12-17), les mêmes que la console.
      expect(q.voies!.map(voieEnCarte)).toEqual([CARTES_MEME_NUMERO.oui, CARTES_MEME_NUMERO.non].map((c) => carteEn(c, langue)));
      expect([CARTES_MEME_NUMERO.oui.libelle, CARTES_MEME_NUMERO.non.libelle]).toEqual([QUESTION_MEME_NUMERO.oui, QUESTION_MEME_NUMERO.non]);
    });

    it(`${langue} : « Comment voulez-vous utiliser WhatsApp ? », à deux endroits, ses deux cartes à puces au mot près (2026-12-17)`, () => {
      for (const id of ['deploiement', 'deploiement-second']) {
        const q = question(id);
        expect(QUESTION_DEPLOIEMENT.texte[langue], id).toBe(texte(q.texte));
        expect(QUESTION_DEPLOIEMENT.precision[langue], id).toBe(texte(q.precision!));
        expect([QUESTION_DEPLOIEMENT.application.libelle, QUESTION_DEPLOIEMENT.api.libelle].map((r) => r[langue]), id).toEqual(q.reponses.map((r) => r.libelle));
        expect(q.reponses.map((r) => r.vers), id).toEqual(['fournir', 'numero']);
        const [app, api] = q.voies!;
        const carte = id === 'deploiement-second' ? DEPLOIEMENT_SECOND : QUESTION_DEPLOIEMENT.application;
        expect(voieEnCarte(app!), id).toEqual(carteEn(carte, langue));
        expect(voieEnCarte(api!), id).toEqual(carteEn(QUESTION_DEPLOIEMENT.api, langue));
        // La bulle « Ce que ça change » est partie : ses faits restent dans la fiche de l'application gardée.
        expect(app!.liens?.map((l) => [l.href, l.fenetre]), id).toEqual([[AIDE_GARDER_APPLICATION[langue].replace(VITRINE_AIDE, ''), undefined]]);
        expect(api!.liens, id).toBeUndefined();
      }
      // Sans l'application, la choisir, c'est d'abord l'installer : la même note sous la réponse.
      expect(question('deploiement').reponses[0]!.note).toBe(NOTE_INSTALLER_APPLICATION[langue]);
    });

    it(`${langue} : « Souhaitez-vous qu’on vous fournisse un numéro ? » : Oui, le nôtre dans l’application ; Non, le sien qu’on y installe (lot 3)`, () => {
      const q = question('fournir');
      expect(QUESTION_FOURNIR.texte[langue]).toBe(texte(q.texte));
      expect(QUESTION_FOURNIR.precision[langue]).toBe(texte(q.precision!));
      expect([QUESTION_FOURNIR.oui, QUESTION_FOURNIR.non].map((r) => r[langue])).toEqual(q.reponses.map((r) => r.libelle));
      expect(q.reponses.map((r) => r.vers)).toEqual(['fourni-application', 'installer']);
      for (const [id, console] of [['fourni-application', ISSUE_FOURNI_APPLICATION], ['installer', ISSUE_INSTALLER]] as const) {
        const x = issue(id);
        expect(console.titre[langue], id).toBe(texte(x.titre));
        expect(console.texte[langue], id).toBe(texte(x.textes[0]!));
      }
      expect(ISSUE_FOURNI_APPLICATION.suite[langue]).toBe(texte(issue('fourni-application').textes[1]!));
      // Un numéro à soi dans l'application : un avertissement d'une ligne, sans la longue suite (Julien, 2026-12-17).
      expect(issue('installer').textes.map(texte)).not.toContain(RELIER_EN_GARDANT[langue]);
      expect(RELIER_EN_GARDANT).toBe(ISSUE_FOURNI_APPLICATION.suite);
    });

    it(`${langue} : WhatsApp ordinaire, dit au mot près là où le numéro peut servir dans WhatsApp, avec les magasins (lot 3a)`, () => {
      const ordinaire = issue('ordinaire');
      expect(ordinaire.textes.map(texte)).toContain(WHATSAPP_ORDINAIRE[langue]);
      // WhatsApp Business s'installe sur le même téléphone : les deux magasins, mêmes libellés et mêmes adresses.
      expect(MAGASINS_APPLICATION.map((m) => ({ libelle: m.libelle[langue], href: m.href }))).toEqual(ordinaire.liens);
    });

    it(`${langue} : sur l’API aussi, « Souhaitez-vous qu’on vous fournisse un numéro ? » : Oui, le nôtre ; Non merci, le sien seul (2026-12-17)`, () => {
      const q = question('numero');
      expect(QUESTION_NUMERO.texte[langue]).toBe(texte(q.texte));
      expect(QUESTION_NUMERO.precision[langue]).toBe(texte(q.precision!));
      expect(QUESTION_NUMERO.precision[langue]).not.toMatch(/application|\bapp\b/);
      expect([QUESTION_NUMERO.oui, QUESTION_NUMERO.non].map((r) => r[langue])).toEqual(q.reponses.map((r) => r.libelle));
      expect(q.reponses.map((r) => r.vers)).toEqual(['fourni', 'sert']);
      expect(QUESTION_NUMERO.texte).toEqual(QUESTION_FOURNIR.texte);
      expect([QUESTION_NUMERO.oui, QUESTION_NUMERO.non]).toEqual([QUESTION_FOURNIR.oui, QUESTION_FOURNIR.non]);
      // Son numéro seul : la même tête que le numéro API de la console.
      expect(ISSUE_API.titre[langue]).toBe(texte(issue('api-mien').titre));
    });

    it(`${langue} : « Votre numéro sert-il déjà dans WhatsApp ? » et le numéro de la ligne de crédit, aux mots de la console (2026-12-30)`, () => {
      const sert = question('sert');
      expect(QUESTION_SERT.texte[langue]).toBe(texte(sert.texte));
      expect(QUESTION_SERT.precision[langue]).toBe(texte(sert.precision!));
      expect([QUESTION_SERT.libre, QUESTION_SERT.business, QUESTION_SERT.whatsapp].map((r) => r[langue])).toEqual(sert.reponses.map((r) => r.libelle));
      const ligne = question('numero-ligne');
      expect(QUESTION_LIGNE_NUMERO.texte[langue]).toBe(texte(ligne.texte));
      expect([QUESTION_LIGNE_NUMERO.mien, QUESTION_LIGNE_NUMERO.notre].map((r) => r[langue])).toEqual(ligne.reponses.map((r) => r.libelle));
    });

    it(`${langue} : sans compte, ni application, ni numéro, un numéro de chez nous relié par la fenêtre de Meta (2026-11-12)`, () => {
      const x = issue('fourni');
      expect(ISSUE_FOURNI.titre[langue]).toBe(texte(x.titre));
      expect(ISSUE_FOURNI.texte[langue]).toBe(texte(x.textes[0]!));
      // L'issue du cas 4 par la fenêtre de Meta (`autre-numero`) a disparu le 2026-11-17 (lot 3).
      expect(v.issues.map((y) => y.id)).not.toContain('autre-numero');
    });

  }

  it('🔴 aucun chiffre de jours pour le numéro trop neuf : Meta n’en publie aucun', () => {
    // La reprise d'un numéro fourni mis dans l'application, la seule phrase qui en parle encore.
    expect(`${SUITE_FOURNI_APPLICATION.fr} ${SUITE_FOURNI_APPLICATION.en}`).not.toMatch(/\d/);
  });
});

describe('le plugin pose la formule et le paiement avec les mots de la vitrine, et laisse les questions du numéro à la page', () => {
  const lire = (chemin: string) => readFileSync(join(process.cwd(), chemin), 'utf8');
  const en = TEXTES_TUNNEL.en;
  const q = (id: string) => texte(en.questions.find((x) => x.id === id)!.texte);

  it('🔴 la skill de mise en service : l’offre, puis qui paie Meta, puis le lien, dans cet ordre', () => {
    // Les questions du numéro n'y sont plus : c'est la page du lien qui les pose (`tests/plugin.test.ts` le tient).
    const skill = lire('plugin/skills/mise-en-service/SKILL.md');
    const rangs = ['**The plan: Free or Pro?**', `**"${q('paiement')}"**`, '**The link.**'].map((m) => skill.indexOf(m));
    expect(rangs.every((r) => r > 0), rangs.join(',')).toBe(true);
    expect([...rangs].sort((a, b) => a - b)).toEqual(rangs);
    // 🔴 Une question se pose, elle ne se suppose pas (vu le 2026-11-11) ; et l'application ne se fait plus télécharger
    // (Julien, 2026-11-12).
    expect(skill.replace(/\s+/g, ' ')).toContain('never skip one by assuming its answer');
    expect(skill).not.toMatch(/download/i);
    // Un numéro neuf passe en coexistence sans problème (Julien, 2026-11-11, mesuré) : la skill ne dit pas que Meta le
    // refuse ; et un numéro relié par QR code ne s'en voit jamais proposer un nouveau.
    expect(skill).not.toMatch(/brand-new|too new|a few days/);
    expect(skill).toContain('Never offer a new QR code.');
    expect(skill).not.toMatch(/On the QR code track|By QR code, to answer/);
  });

  it('🔴 la skill, en Free : pas de question du paiement, et une fois connecté ce qu’il reste à faire (Julien, 2026-12-17)', () => {
    const skill = lire('plugin/skills/mise-en-service/SKILL.md').replace(/\s+/g, ' ');
    expect(skill).toContain('On Free, skip this question');
    expect(skill).toContain(RAPPEL_CARTE.titre.en);
    expect(skill).toContain(RAPPEL_CARTE.application.en);
    expect(skill).not.toMatch(/On Free, say it comes with the Pro plan/);
  });

  it('🔴 la carte du moyen de paiement, dans la skill : son libellé et ses deux pages (jaune 8 du lot 3a)', () => {
    const skill = lire('plugin/skills/mise-en-service/SKILL.md');
    expect(skill).toContain(QUESTION_PAIEMENT.carte.titre.en);
    // Depuis le lot 4b, la skill ne tape plus les adresses : elle nomme les champs `aide` de get_setup_state, qui portent
    // les mêmes pages que les deux liens de la carte, dans le même ordre.
    expect(skill).toContain('`aide.payer_meta`');
    expect(skill).toContain('`aide.compte_meta_business`');
    expect(QUESTION_PAIEMENT.carte.liens.map(({ href }) => ({ fr: enFrancais(href.fr), en: href.en }))).toEqual([AIDE_NUMERO.payer_meta, AIDE_NUMERO.compte_meta_business]);
  });

  it('🔴 ni le README ni la FAQ ne proposent le QR code ou l’appareil lié', () => {
    expect(lire('plugin/README.md')).not.toMatch(/QR|linked device/i);
    for (const e of FAQ) {
      expect(`${e.question.fr} ${e.question.en} ${e.reponse.fr} ${e.reponse.en}`, e.id).not.toMatch(/QR|appareil lié|linked device/i);
    }
  });
});

/**
 * Le contresens corrigé le 2026-12-22 : dans le tableau de Meta sur la coexistence, « Not supported » parle de l'API ;
 * dans l'application, le catalogue, les étiquettes et le message d'absence ne changent pas. Il se reconnaît à sa liste :
 * ces fonctions rangées avec les listes de diffusion, qui passent, elles, en lecture seule. Les dictionnaires portent
 * chaque phrase du site dans ses trois langues ; la phrase de la console est tenue par `web/lib/fenetre-meta.test.ts`.
 */
describe('ce que l’application WhatsApp Business garde en coexistence', () => {
  const lire = (chemin: string) => readFileSync(join(process.cwd(), chemin), 'utf8').replace(/\s+/g, ' ');
  const CONTRESENS = new RegExp([
    'listes de diffusion(?:,| et) (?:son |ses |le |les )?(?:catalogue|étiquettes|messages? d[’\']absence)',
    'broadcast lists(?:,| and) (?:its |the )?(?:catalog|labels|away message)',
    'listas de transmissão(?:,| e) (?:o |as? )?(?:catálogo|etiquetas|mensage(?:m|ns) de ausência)',
  ].join('|'), 'i');

  it('🔴 aucun texte ne lui fait perdre son catalogue, ses étiquettes ou son message d’absence', () => {
    const textes = [
      ...['anglais', 'portugais'].flatMap((d) => readdirSync(join(process.cwd(), 'scripts/vitrine', d)).map((f) => `scripts/vitrine/${d}/${f}`)),
      'scripts/vitrine/tunnel-textes.ts',
      'docs/aide/fiches/garder-mon-application-whatsapp-business.md', 'docs/aide/fiches/en/garder-mon-application-whatsapp-business.md',
      'plugin/README.md', 'plugin/skills/faq/SKILL.md', 'plugin/skills/mise-en-service/SKILL.md',
    ];
    expect(textes.filter((f) => CONTRESENS.test(lire(f)))).toEqual([]);
  });
});
