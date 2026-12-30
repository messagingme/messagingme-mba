import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FAQ, FIN_DES_PREREQUIS } from '../src/aide/faq';
import { MARQUE_DEBUT, PAGES_FAQ, blocFaqVitrine, pageAvecFaq, skillFaq } from '../scripts/plugin/generer';
import { CATALOGUE_MCP } from '../web/lib/partage/catalogue-mcp';
import { PRIX_NUMERO_HT_CENTIMES } from '../src/stripe/abonnement';
import { QUOTAS_API_DEFAUT } from '../src/api/quotas';
import { STATUT_PAR_CODE } from '../src/api/erreurs';
import { DROITS } from '../src/offres/offres';
import { PREREQUIS_META, WHATSAPP_ORDINAIRE } from '../web/lib/partage/etapes-meta';

/**
 * LA FAQ A UNE SEULE SOURCE (lot 10) : `src/aide/faq.ts`. Ses copies (la skill du plugin, le bloc des pages
 * développeurs de la vitrine) se refont ici et doivent être identiques au caractère près : sinon `npm run plugin:generer`.
 */
const RACINE = resolve(__dirname, '..');
const lire = (p: string) => readFileSync(resolve(RACINE, p), 'utf8');

describe('la source', () => {
  it('chaque entrée a ses deux langues, une ancre unique et une source nommée', () => {
    const ids = FAQ.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const e of FAQ) {
      for (const t of [e.question.fr, e.question.en, e.reponse.fr, e.reponse.en, e.source]) expect(t.trim(), e.id).not.toBe('');
      expect(e.id).toMatch(/^[a-z0-9-]+$/);
    }
  });

  it('🔴 aucune réponse ne chiffre ce que facture Meta : seule la grille de Meta, par son lien', () => {
    const meta = FAQ.find((e) => e.id === 'ce-que-meta-facture')!;
    for (const t of [meta.reponse.fr, meta.reponse.en]) {
      expect(t).not.toMatch(/\d+[,.]\d+\s*(€|cts?|centimes?|cents?)|€\s*\d/);
      expect(t).toContain('https://developers.facebook.com/docs/whatsapp/pricing');
    }
    // Ailleurs non plus : un prix par message de Meta se compte en centimes, jamais les nôtres.
    for (const e of FAQ) {
      for (const t of [e.reponse.fr, e.reponse.en]) expect(t, e.id).not.toMatch(/\b0[,.]\d|\bcts?\b|centimes?|\bcents?\b|\$\s*\d|\d\s*\$/);
    }
  });

  it('🔴 les limites d’envoi sont celles du code ; le quota du jour de l’API se dit SANS chiffre (une limite invisible, spec offres v2)', () => {
    const e = FAQ.find((x) => x.id === 'combien-de-messages')!;
    for (const quota of [DROITS.base.limites.modelesJour!, DROITS.base.limites.reponsesJour!, QUOTAS_API_DEFAUT.envois]) {
      expect(e.reponse.fr).not.toContain(quota.toLocaleString('fr-FR').replace(/\u202f/g, ' '));
      expect(e.reponse.en).not.toContain(quota.toLocaleString('en-US'));
    }
    expect(e.reponse.fr).toMatch(/modèles et les réponses se comptent à part/);
    expect(e.reponse.en).toMatch(/templates and replies are counted separately/);
    expect(e.reponse.en).toContain('quota_exceeded');
    // Le Pro « illimité » ne se dit que si le code n'en pose aucun (« sans plafond de notre part » allait de soi, Julien).
    expect(e.reponse.fr.includes('illimités en formule Pro')).toBe(DROITS.pro.limites.envoisModelesMois === null);
    expect(e.reponse.en.includes('unlimited on Pro')).toBe(DROITS.pro.limites.envoisModelesMois === null);
    expect(`${e.reponse.fr} ${e.reponse.en}`).not.toMatch(/de notre part|from us/);
  });

  it('🔴 les plafonds d’appels sont ceux de la grille, et la seule sortie nommée est une formule plus haute', () => {
    const e = FAQ.find((x) => x.id === 'limites-d-appels')!;
    const fr = (n: number) => n.toLocaleString('fr-FR').replace(/\u202f/g, ' ');
    const en = (n: number) => n.toLocaleString('en-US');
    const { base, solo, pro } = DROITS;
    expect(e.reponse.fr).toContain(`En formule Free, ${fr(base.limites.appelsHeure!)} appels par heure, ${fr(base.limites.appelsJour!)} par jour et ${fr(base.limites.appelsMois!)} par mois`);
    expect(e.reponse.fr).toContain(`en formule Solo, ${fr(solo.limites.appelsHeure!)} par heure, ${fr(solo.limites.appelsJour!)} par jour et ${fr(solo.limites.appelsMois!)} par mois`);
    expect(e.reponse.fr).toContain(`en formule Pro, ${fr(pro.limites.appelsHeure!)} par heure, sans plafond par jour ni par mois`);
    expect(e.reponse.en).toContain(`On Free, ${en(base.limites.appelsHeure!)} calls an hour, ${en(base.limites.appelsJour!)} a day and ${en(base.limites.appelsMois!)} a month`);
    expect(e.reponse.en).toContain(`on Solo, ${en(solo.limites.appelsHeure!)} an hour, ${en(solo.limites.appelsJour!)} a day and ${en(solo.limites.appelsMois!)} a month`);
    // « Sans plafond par jour » ne se dit du Pro que si la grille n'en pose aucun.
    expect([pro.limites.appelsJour, pro.limites.appelsMois]).toEqual([null, null]);
    expect(e.reponse.fr).toContain('Le plafond par mois s’applique à partir du 1er janvier 2027.');
    expect(e.reponse.en).toContain('The monthly limit applies from 1 January 2027.');
    // 🔴 Décision de Julien du 2026-12-27 : la limite, quand elle repart, la formule payante. Rien qui aide à s'en passer.
    for (const texte of [e.reponse.fr, e.reponse.en]) {
      expect(texte).not.toMatch(/webhook|wait_for_messages|list_conversations|moins souvent|less often|écrivez|contact us|sur demande|on request|boucle|loop/i);
    }
    expect(e.reponse.fr).toMatch(/Seule une formule plus haute relève ces limites/);
    expect(e.reponse.en).toMatch(/Only a higher plan raises these limits/);
  });

  it('🔴 WhatsApp ordinaire (lot 3a) : aucune réponse ne l’envoie vers un autre numéro, celle qui en parle dit la reprise par WhatsApp Business', () => {
    const ordinaire = { fr: /WhatsApp ordinaire|WhatsApp, l’application ordinaire/, en: /regular WhatsApp|WhatsApp, the regular app/ };
    const reprise = {
      fr: [/installez (d’abord )?WhatsApp Business/i, /reprend(re)? ce numéro/],
      en: [/install WhatsApp Business/i, /takes? over that number/],
    };
    // La phrase entière, là où elle se dit d'un bloc : l'entrée du numéro dans l'application.
    const application = FAQ.find((e) => e.id === 'numero-dans-l-application')!;
    for (const langue of ['fr', 'en'] as const) expect(application.reponse[langue]).toContain(WHATSAPP_ORDINAIRE[langue]);
    const autreNumero = { fr: /la quitte|prenez alors un numéro|numéro dédié, le vôtre ou/, en: /leaves it|then use a dedicated number|dedicated number, your own or/ };
    let citee = 0;
    for (const e of FAQ) {
      for (const langue of ['fr', 'en'] as const) {
        const r = e.reponse[langue];
        expect(r, `${e.id} ${langue}`).not.toMatch(autreNumero[langue]);
        if (!ordinaire[langue].test(r)) continue;
        // La phrase de Julien, ou sa forme abrégée de l'arbre (« installez d'abord WhatsApp Business, qui reprend ce numéro »).
        for (const motif of reprise[langue]) expect(r, `${e.id} ${langue}`).toMatch(motif);
        citee++;
      }
    }
    // Au moins l'entrée du numéro dans l'application et celle de l'arbre, dans les deux langues : sinon la garde ne garde rien.
    expect(citee).toBeGreaterThanOrEqual(4);
  });

  it('🔴 la dernière condition chez Meta finit par la phrase que la FAQ remplace par son gras, dans les deux langues', () => {
    // La garde quitte le chargement du module (la FAQ se charge au démarrage de l’API, parité des deux CSM, lot 2) : une
    // étape réécrite sans elle redirait le numéro fourni deux fois dans la réponse, sans rien casser au démarrage.
    const derniere = PREREQUIS_META[PREREQUIS_META.length - 1]!;
    for (const langue of ['fr', 'en'] as const) {
      expect(derniere[langue].endsWith(FIN_DES_PREREQUIS[langue]),
        `web/lib/partage/etapes-meta.ts : la dernière étape de PREREQUIS_META (${langue}) ne finit plus par « ${FIN_DES_PREREQUIS[langue]} »,`
        + ' que la FAQ (src/aide/faq.ts, prerequisMeta) remplace par sa phrase en gras : réaccorder les deux.').toBe(true);
    }
  });

  it('le prix du numéro fourni vient du code', () => {
    const e = FAQ.find((x) => x.id === 'numero-fourni')!;
    const euros = (PRIX_NUMERO_HT_CENTIMES / 100).toFixed(2);
    expect(e.reponse.fr).toContain(euros.replace('.', ','));
    expect(e.reponse.en).toContain(euros);
  });

  it('chaque nom en code cité existe : un outil du catalogue, ou un code de refus de l’API', () => {
    const connus = new Set([...Object.keys(CATALOGUE_MCP), ...Object.keys(STATUT_PAR_CODE)]);
    for (const e of FAQ) {
      for (const m of `${e.reponse.fr} ${e.reponse.en}`.matchAll(/\b[a-z]+(?:_[a-z]+)+\b/g)) {
        expect(connus.has(m[0]), `${e.id} : ${m[0]}`).toBe(true);
      }
    }
  });
});

describe('les copies sont à jour (sinon : npm run plugin:generer)', () => {
  it('la skill du plugin', () => {
    expect(lire('plugin/skills/faq/SKILL.md')).toBe(skillFaq());
  });

  it('les pages de la vitrine qui portent les marques', () => {
    for (const { chemin, langue } of PAGES_FAQ) {
      if (!existsSync(resolve(RACINE, chemin))) continue;
      const html = lire(chemin);
      expect(pageAvecFaq(html, langue), chemin).toBe(html);
    }
  });

  it('le bloc de la vitrine porte chaque question, et son balisage FAQPage les mêmes', () => {
    for (const langue of ['fr', 'en'] as const) {
      const bloc = blocFaqVitrine(langue);
      expect(bloc.startsWith(MARQUE_DEBUT)).toBe(true);
      const ld = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(bloc)![1]!) as { mainEntity: Array<{ name: string }> };
      expect(ld.mainEntity.map((q) => q.name)).toEqual(FAQ.map((e) => e.question[langue]));
      for (const e of FAQ) expect(bloc).toContain(`id="faq-${e.id}"`);
    }
  });
});
