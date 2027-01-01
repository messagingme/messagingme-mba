import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CATALOGUE, LIGNES_AIDE, modeleDe, variablesCitees, type ModeleEmail, type TexteEmail } from '../src/emails-produit/catalogue';
import { rendre, valeursExemple } from '../src/emails-produit/rendu';
import { TRADUCTIONS, ligneAide, texteDOrigine } from '../src/emails-produit/traductions';
import { creerTravailEmail } from '../src/emails-produit/envoi';
import type { EnvoiAFaire } from '../src/emails-produit/store.pg';
import { emailInvitation, emailReinitialisation } from '../src/auth/emails-compte';
import { emailInscription, lienInscription } from '../src/auth/email-inscription';
import { causeDeCoupure } from '../src/meta/raison-coupure';
import { LANGUES, type Langue } from '../web/lib/partage/langues';

/**
 * LES E-MAILS DANS CHAQUE LANGUE (plan 2026-12-22-console-six-langues, dernier lot) : chaque e-mail du catalogue est traduit
 * dans les langues neuves, sans perdre une variable, un paragraphe ou son bouton, et part entier dans la langue de la
 * personne. 🔴 Une traduction qui manquerait envoie l'anglais ENTIER, jamais un e-mail à moitié traduit.
 */
const NEUVES = ['es', 'pt', 'de', 'it', 'tr', 'id', 'ar'] as const;
const T = '22222222-2222-4222-8222-222222222222';
const modeles = CATALOGUE as readonly ModeleEmail[];
const paragraphes = (corps: string) => corps.split(/\n\s*\n/).length;

describe.each(NEUVES)('les e-mails du produit en %s', (l) => {
  const t = TRADUCTIONS[l];

  it('🔴 chaque e-mail et chaque ligne d’aide du catalogue, et rien d’autre', () => {
    expect(Object.keys(t.emails).sort()).toEqual(modeles.map((m) => m.cle).sort());
    expect(Object.keys(t.aide).sort()).toEqual(Object.keys(LIGNES_AIDE).sort());
  });

  it('🔴 mêmes variables, mêmes paragraphes et même bouton que l’anglais', () => {
    for (const m of modeles) {
      const { texte } = texteDOrigine(m, l);
      const en = m.textes.en;
      for (const champ of ['sujet', 'corps', 'bouton'] as const) {
        const seul = (x: TexteEmail): TexteEmail => ({ sujet: '', corps: champ === 'bouton' ? x.bouton?.libelle ?? '' : x[champ], bouton: null });
        expect(variablesCitees(seul(texte)).sort(), `${m.cle} ${champ}`).toEqual(variablesCitees(seul(en)).sort());
      }
      expect(paragraphes(texte.corps), m.cle).toBe(paragraphes(en.corps));
      expect(texte.bouton === null, m.cle).toBe(en.bouton === null);
    }
  });

  it('🔴 rendu entier dans la langue : aucune accolade, aucun mot anglais du cadre, la cause d’une coupure traduite', () => {
    for (const m of modeles) {
      const { langue, texte } = texteDOrigine(m, l);
      const r = rendre(m, texte, { ...valeursExemple(m), espace: 'Atelier' }, langue, { desinscription: 'https://api.test/x' });
      expect(`${r.sujet}${r.text}${r.html}`, m.cle).not.toMatch(/\{\{|\}\}|If the button|Stop receiving|You receive this|Hello,/);
      expect(r.html, m.cle).toContain(`lang="${l}"`);
      if (m.aide) expect(r.text, m.cle).toContain(ligneAide(m.aide, l).libelle);
    }
    const coupee = modeleDe('coexistence_coupee')!;
    expect(rendre(coupee, texteDOrigine(coupee, l).texte, { ...valeursExemple(coupee), cause: 'BUSINESS_DOWNGRADE' }, l).text)
      .toContain(causeDeCoupure('BUSINESS_DOWNGRADE')[l]);
  });

  it('🔴 la cause d’une coupure se lit pareil dans l’e-mail et dans la console', () => {
    const dico = JSON.parse(readFileSync(join(__dirname, '..', 'web', 'lib', 'langues', `${l}.json`), 'utf8')) as Record<string, string>;
    for (const r of ['PRIMARY_INACTIVITY', 'COMPANION_INACTIVITY', 'BUSINESS_DOWNGRADE', 'CHANGE_NUMBER', 'ACCOUNT_DISCONNECTED', 'USER_RE_REGISTERED', 'INCONNUE']) {
      expect(causeDeCoupure(r)[l], r).toBe(dico[causeDeCoupure(r).en]);
    }
  });
});

describe('l’e-mail en arabe', () => {
  it('🔴 se lit de droite à gauche, son numéro isolé de gauche à droite ; aucun autre ne change de sens', () => {
    const m = (CATALOGUE as readonly ModeleEmail[]).find((x) => x.cle === 'coexistence_coupee')!;
    const de = (l: Langue) => rendre(m, texteDOrigine(m, l).texte, { ...valeursExemple(m), numero: '+966 50 123 4567' }, l);
    expect(de('ar').html).toMatch(/<html[^>]*dir="rtl"/);
    expect(de('ar').text).toContain('\u2066+966 50 123 4567\u2069');
    for (const l of LANGUES.filter((x) => x !== 'ar')) {
      expect(de(l).html, l).not.toContain('rtl');
      expect(de(l).text, l).not.toMatch(/[\u2066\u2069]/);
    }
  });
});

describe('la langue d’un e-mail', () => {
  it('🔴 une page d’aide citée existe sur la vitrine ; sans page dans sa langue, l’anglaise', () => {
    for (const l of NEUVES) {
      for (const [cle, ligne] of Object.entries(LIGNES_AIDE)) {
        const { url } = ligneAide(ligne, l);
        const page = join(__dirname, '..', 'site', new URL(url).pathname, 'index.html');
        expect(existsSync(page), `${l} ${cle} : ${url}`).toBe(true);
        // La vitrine a son centre d'aide en portugais, en espagnol, en allemand, en italien et en indonésien ; les autres langues neuves ouvrent la page anglaise.
        if (l === 'pt') expect(url).toContain('/pt/ajuda/');
        else if (l === 'es') expect(url).toContain('/es/ayuda/');
        else if (l === 'de') expect(url).toContain('/de/hilfe/');
        else if (l === 'it') expect(url).toContain('/it/aiuto/');
        else if (l === 'id') expect(url).toContain('/id/bantuan/');
        else expect(url).toBe(ligne.page.en);
      }
    }
    // Un bouton qui mène à une page d'aide suit la langue aussi (la relance du numéro, vers le guide).
    const relance = modeleDe('relance_numero')!;
    expect(texteDOrigine(relance, 'pt').texte.bouton?.lien).toBe(ligneAide(LIGNES_AIDE.guide, 'pt').url);
    expect(texteDOrigine(relance, 'de').texte.bouton?.lien).toBe(ligneAide(LIGNES_AIDE.guide, 'de').url);
    expect(texteDOrigine(relance, 'it').texte.bouton?.lien).toBe(ligneAide(LIGNES_AIDE.guide, 'it').url);
    expect(texteDOrigine(relance, 'tr').texte.bouton?.lien).toBe(LIGNES_AIDE.guide.page.en);
  });

  it('🔴 un e-mail sans traduction part en anglais, cadre et dates compris', () => {
    const m = { ...modeleDe('credit_epuise')!, cle: 'ajoute_demain' } as unknown as ModeleEmail;
    const { langue, texte } = texteDOrigine(m, 'it');
    expect({ langue, texte }).toEqual({ langue: 'en', texte: m.textes.en });
    expect(rendre(m, texte, { ...valeursExemple(m), espace: 'Atelier' }, langue).html).toContain('lang="en"');
  });

  const envoi = (langue: Langue): EnvoiAFaire => ({
    id: '11111111-1111-4111-8111-111111111111', tenantId: T, cle: 'credit_epuise', statut: 'a_envoyer', tentatives: 0,
    valeurs: { lien_credit: 'https://console.test/credit' }, identityId: 'i', email: 'admin@client.test',
    langue, espace: 'Atelier', membreActif: true, desinscriptions: [],
  });
  async function partir(langue: Langue, texte: TexteEmail | null) {
    const lus: string[] = []; const partis: Array<{ subject: string; html?: string }> = [];
    await creerTravailEmail({
      pourEnvoi: async () => envoi(langue), prendre: async () => true, noterEnvoye: async () => {}, noterEchec: async () => {}, noterIgnore: async () => {},
      actif: async () => true, deviseDe: async () => 'eur', texteModifie: async (_c, l) => { lus.push(l); return texte; },
      envoyer: async (m) => { partis.push(m); return { id: 're' }; }, secretDesinscription: 's', baseApi: 'https://api.test',
    })({ envoiId: envoi(langue).id, tenantId: T, tentative: 0 });
    return { lus, parti: partis[0]! };
  }

  it('🔴 il part dans la langue de la personne, et un texte réécrit dans /ops ne touche que le français et l’anglais', async () => {
    const reecrit = { sujet: 'Réécrit', corps: 'x', bouton: null };
    const es = await partir('es', reecrit);
    expect(es.lus).toEqual([]);
    expect(es.parti.subject).toBe(TRADUCTIONS.es.emails.credit_epuise!.sujet);
    expect(es.parti.html).toContain('lang="es"');
    expect((await partir('fr', reecrit)).parti.subject).toBe('Réécrit');
  });
});

describe('les e-mails de compte', () => {
  it('🔴 l’invitation, le mot de passe oublié et l’inscription ont un texte propre à chaque langue', () => {
    const invite = (l: Langue) => emailInvitation(l, { inviterName: 'Léa', inviterEmail: 'lea@exemple.fr', workspaceName: 'Atelier', acceptUrl: 'https://console.test/invite/J', role: 'manager' });
    for (const rendreDans of [invite, (l: Langue) => emailReinitialisation(l, 'https://console.test/reset/J'), (l: Langue) => emailInscription(l, lienInscription('https://console.test', 'J', l))]) {
      expect(new Set(LANGUES.map((l) => rendreDans(l).subject)).size).toBe(LANGUES.length);
      // Sans le lien, qui porte la langue de l'inscription : il ferait passer pour propre un corps recopié d'une autre.
      expect(new Set(LANGUES.map((l) => rendreDans(l).text.replace(/https:\S+/g, ''))).size).toBe(LANGUES.length);
      for (const l of LANGUES) {
        const m = rendreDans(l);
        expect(m.html, l).toContain(`lang="${l}"`);
        expect(m.text, l).toMatch(/https:\/\/console\.test\/\S+J/);
      }
    }
    for (const l of LANGUES) {
      expect(invite(l).html, l).toContain('<strong>Léa (lea@exemple.fr)</strong>');
      expect(invite(l).html, l).toContain('<strong>Atelier</strong>');
    }
    expect(lienInscription('https://console.test', 'J', 'de')).toBe('https://console.test/signup/confirm/J?lang=de');
  });
});
