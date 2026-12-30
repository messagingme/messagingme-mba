import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  CATALOGUE, LANGUES, modeleDe, variablesCitees, variablesDe, variablesInconnues, type ModeleEmail, type TexteEmail,
} from '../src/emails-produit/catalogue';
import { ADRESSES_AIDE_CONNEXION, AIDE_DEPANNAGE, AIDE_GUIDE, enFrancais } from '../web/lib/partage/aide-connexion';
import { dateLisible, rendre, valeursExemple } from '../src/emails-produit/rendu';
import { jetonDesinscription, lienDesinscription, lireJetonDesinscription } from '../src/emails-produit/desinscription';
import { creerEmetteurEmails, type JobEmail } from '../src/emails-produit/emission';
import { CLE_APPAREIL, FILMS, TELEPHONE } from '../src/emails-produit/films';
import { creerTravailEmail, DELAIS_REESSAI_MS, reprendreLesEnvois, type DepsTravailEmail } from '../src/emails-produit/envoi';
import type { EnvoiAFaire } from '../src/emails-produit/store.pg';
import { ResendError } from '../src/support/resend';
import { texteDOrigine } from '../src/emails-produit/traductions';
import { DROITS } from '../src/offres/offres';
import { LANGUES as LANGUES_DES_PERSONNES } from '../web/lib/partage/langues';

/**
 * LES E-MAILS DU PRODUIT (lot 7, spec `docs/superpowers/specs/2026-10-14-emails-produit-design.md`) : le catalogue, le
 * rendu, le lien de désinscription, l'émission et le travail de la file. Ce que la base fait vraiment (contrainte unique,
 * prise d'une tentative, cascade) : `tests/integration/emails-produit.integration.test.ts`, en CI.
 */

afterEach(() => { vi.restoreAllMocks(); });

const ID = '0b7e2c1a-4d5e-4f60-8a9b-1c2d3e4f5a6b';
const SECRET = 'secret-de-test-des-sessions';

describe('le catalogue', () => {
  it('🔴 chaque modèle a ses deux langues, ne cite que ses variables, et jamais de tiret long', () => {
    const cles = CATALOGUE.map((m) => m.cle);
    expect(new Set(cles).size).toBe(cles.length);
    for (const m of CATALOGUE) {
      for (const l of LANGUES) {
        const t: TexteEmail = m.textes[l];
        expect(variablesInconnues(m, t), `${m.cle} ${l}`).toEqual([]);
        expect(`${t.sujet}${t.corps}${t.bouton?.libelle ?? ''}`, `${m.cle} ${l}`).not.toMatch(/[\u2013\u2014]/);
        if (t.bouton) expect(t.bouton.lien, `${m.cle} ${l}`).toMatch(/^\{\{[a-z_]+\}\}$|^https:\/\//);
      }
      // Les deux langues citent les mêmes variables : une traduction ne perd pas une date ou un lien.
      expect(variablesCitees(m.textes.en).sort(), m.cle).toEqual(variablesCitees(m.textes.fr).sort());
    }
  });

  /**
   * LA TABLE DES PAGES D'AIDE (lot 5 de l'aide à la connexion) : chaque modèle porte la ligne vers la page publique qui
   * montre son geste, ou figure ici, parmi ceux qu'aucune page n'aide. Un modèle ajouté sans décision fait échouer ce test.
   */
  const SANS_PAGE_D_AIDE = [
    'credit_epuise', 'credit_bas', 'numero_suspendu_fin', 'numero_suspendu_impaye', 'numero_rappel_liberation',
    'paiement_refuse_numero', 'paiement_refuse_pro', 'recap_semaine', 'shopify_demande_donnees',
    // Sa carte est celle de l'option, chez Messaging Me : « Payer Meta » montre celle chez Meta (relecture du lot 5).
    'paiement_refuse_option_wa',
    // La variante du Pro quand l'espace a l'option (V11 du Crédit WhatsApp) : comme lui, aucune page publique ne montre la
    // carte de la formule chez nous.
    'paiement_refuse_pro_option',
    // Le Solo (lot 2) : comme son jumeau du Pro, aucune page ne l'aide.
    'paiement_refuse_solo',
    // Le crédit d'une agence (0389) : il se recharge sur sa page « Facturation ». Le guide des agences pourra la montrer.
    'agence_credit_bientot', 'agence_credit_insuffisant',
    // La boutique WooCommerce débranchée par la relecture (lot 2) : le geste est dans la console (rebrancher), et la fiche
    // d'aide WooCommerce arrive avec l'annonce (2b).
    'woocommerce_cles_refusees',
    // Le suivi après séance (lot 6 du CSM, 6.3) : le geste est sur la page du oui ou avec le CSM de la console, et la fiche
    // publique « Se faire accompagner » le dira avec le lot 2 de la parité des deux CSM.
    'suivi_correction_prete', 'suivi_sans_credit', 'suivi_sans_correction', 'suivi_sans_correction_claude',
  ];

  it('🔴 chaque modèle mène à la page publique qui l’aide, ou figure parmi ceux qu’aucune page n’aide', () => {
    for (const m of CATALOGUE as readonly ModeleEmail[]) {
      if (SANS_PAGE_D_AIDE.includes(m.cle)) {
        expect(m.aide, m.cle).toBeUndefined();
        continue;
      }
      expect(m.aide, `${m.cle} : sa page d’aide, ou SANS_PAGE_D_AIDE`).toBeDefined();
      for (const l of LANGUES) {
        // Une page vérifiée sur le site (`tests/aide-connexion-adresses.test.ts`), jamais une adresse tapée ici.
        expect(ADRESSES_AIDE_CONNEXION, `${m.cle} ${l}`).toContain(m.aide!.page[l]);
        expect(m.aide!.libelle[l], `${m.cle} ${l}`).not.toMatch(/[\u2013\u2014]/);
      }
    }
    for (const cle of SANS_PAGE_D_AIDE) expect(modeleDe(cle), cle).not.toBeNull();
  });

  it('🔴 la relance du numéro : le bouton mène au guide, la ligne au dépannage, et la phrase dit la console et Claude', () => {
    const m = modeleDe('relance_numero')!;
    expect(m.aide?.page).toBe(AIDE_DEPANNAGE);
    for (const l of LANGUES) {
      expect(m.textes[l].bouton?.lien, l).toBe(AIDE_GUIDE[l]);
      expect(m.textes[l].corps, l).toMatch(l === 'fr' ? /« Connecter WhatsApp ».*votre IA/s : /“Connect WhatsApp”.*your AI/s);
    }
  });

  it('une variable inconnue se repère, une commune est permise', () => {
    const m = modeleDe('credit_epuise')!;
    expect(variablesInconnues(m, { sujet: '{{espace}} {{ lien_credit }}', corps: '{{solde}}', bouton: { libelle: 'x', lien: '{{pirate}}' } }))
      .toEqual(['solde', 'pirate']);
    expect(Object.keys(variablesDe(m)).sort()).toEqual(['espace', 'lien_credit']);
    expect(modeleDe('inconnu')).toBeNull();
  });
});

describe('le rendu', () => {
  const m = modeleDe('numero_suspendu_fin')!;
  const valeurs = { espace: 'Atelier <Martin>', date_liberation: '2026-10-13T15:14:51Z', lien_numero: 'https://console.test/connecter', _fuseau: 'Europe/Paris' };

  it('🔴 les valeurs ET le texte sont échappés : ni balise ni attribut injectés', () => {
    const t: TexteEmail = { sujet: 'Bonjour {{espace}}', corps: '<script>alert(1)</script>\n\n{{espace}} "quote"', bouton: { libelle: 'Ouvrir', lien: '{{lien_numero}}' } };
    const r = rendre(m, t, valeurs, 'fr');
    expect(r.html).not.toContain('<script>');
    expect(r.html).not.toContain('<Martin>');
    expect(r.html).toContain('Atelier &lt;Martin&gt;');
    expect(r.sujet).toBe('Bonjour Atelier <Martin>');
    expect(r.html).toContain('href="https://console.test/connecter"');
  });

  it('les dates dans la langue et le fuseau ; une variable sans valeur s’écrit vide ; le sujet sur une ligne', () => {
    expect(dateLisible('2026-10-13T23:30:00Z', 'fr', 'Europe/Paris')).toBe('14 octobre 2026');
    expect(dateLisible('2026-10-13T23:30:00Z', 'en', 'Europe/Paris')).toBe('14 October 2026');
    expect(dateLisible('pas une date', 'fr', 'Europe/Paris')).toBe('pas une date');
    const r = rendre(m, { sujet: 'A\nB {{date_liberation}}', corps: 'X{{inconnue}}Y', bouton: null }, valeurs, 'en');
    expect(r.sujet).toBe('A B 13 October 2026');
    expect(r.text).toBe('XY');
  });

  it('🔴 la ligne d’aide sous le bouton, en HTML et en texte, dans la langue ; et sous un texte réécrit dans /ops', () => {
    const relance = modeleDe('relance_numero')!;
    const v = { ...valeursExemple(relance), espace: 'Atelier' };
    for (const l of LANGUES) {
      const r = rendre(relance, relance.textes[l], v, l);
      const { libelle, page } = { libelle: relance.aide!.libelle[l], page: enFrancais(relance.aide!.page[l]) };
      // 🔴 Un e-mail en français mène à une page qui le reste, où qu'il soit lu (le site range les autres par pays).
      expect(page.endsWith('?langue=fr'), l).toBe(l === 'fr');
      const bouton = enFrancais(AIDE_GUIDE[l]);
      expect(r.html, l).toContain(`href="${page}"`);
      expect(r.html, l).toContain(libelle);
      // Sous le bouton : son lien vient avant celui de la page d'aide.
      expect(r.html.indexOf(`href="${page}"`), l).toBeGreaterThan(r.html.indexOf(`href="${bouton}"`));
      expect(r.text, l).toContain(`${libelle} : ${page}`);
      expect(r.text.indexOf(page), l).toBeGreaterThan(r.text.indexOf(bouton));
    }
    // Un texte réécrit dans /ops ne porte que sujet, corps et bouton : le film et la ligne viennent du modèle et restent.
    const reecrit = rendre(relance, { sujet: 'Modifié', corps: 'Corps', bouton: null }, v, 'fr');
    const { ordinateur, telephone } = relance.film!;
    const page = enFrancais(relance.aide!.page.fr);
    expect(reecrit.text.split('\n\n').map((p) => p.replace(/^.* : (?=https)/, ''))).toEqual(
      ['Corps', ordinateur.video.fr, telephone!.video.fr, page]);
    expect(reecrit.text.endsWith(`${relance.aide!.libelle.fr} : ${page}`)).toBe(true);
    expect(reecrit.html).toContain(`href="${page}"`);
  });

  it('🔴 un modèle sans page d’aide ne porte aucune ligne d’aide', () => {
    const r = rendre(m, m.textes.fr, valeurs, 'fr');
    expect(m.aide).toBeUndefined();
    expect(r.html).not.toContain('Aide pas à pas');
    expect(r.text.endsWith('\n\nOuvrir « Connecter WhatsApp » : https://console.test/connecter')).toBe(true);
  });

  /**
   * « Business Agent » est le nom du produit de Meta, que la console configure sans le porter : aucun e-mail du produit
   * ne l'écrit sous le logo (décision de Julien du 2026-11-11), comme l'e-mail d'inscription.
   */
  it('🔴 aucun e-mail du produit n’écrit « Business Agent » sous le logo', () => {
    for (const modele of CATALOGUE as readonly ModeleEmail[]) {
      for (const l of LANGUES) {
        const html = rendre(modele, modele.textes[l], valeursExemple(modele), l).html;
        expect(html, `${modele.cle} ${l}`).toContain('>Messaging Me<');
        expect(html, `${modele.cle} ${l}`).not.toContain('>Business Agent<');
      }
    }
  });

  it('🔴 un bouton dont le lien est vide ou n’est pas une adresse ne s’affiche pas', () => {
    const r = rendre(m, { sujet: 's', corps: 'c', bouton: { libelle: 'Ouvrir', lien: '{{lien_numero}}' } }, { ...valeurs, lien_numero: 'javascript:alert(1)' }, 'fr');
    expect(r.html).not.toContain('javascript:');
    expect(r.text).not.toContain('Ouvrir');
  });

  it('le lien de désinscription en pied et en clair quand il est donné, la langue du document', () => {
    const r = rendre(m, m.textes.en, valeurs, 'en', { desinscription: 'https://api.test/e/desinscription/x' });
    expect(r.html).toContain('lang="en"');
    expect(r.html).toContain('href="https://api.test/e/desinscription/x"');
    expect(r.text).toContain('Stop receiving these e-mails: https://api.test/e/desinscription/x');
    expect(rendre(m, m.textes.fr, valeurs, 'fr').html).not.toContain('desinscription');
  });

  it('l’aperçu : chaque modèle se rend avec ses valeurs d’exemple, sans accolade restante', () => {
    for (const mod of CATALOGUE) {
      for (const l of LANGUES) {
        const r = rendre(mod, mod.textes[l], { ...valeursExemple(mod), espace: 'Atelier' }, l);
        expect(`${r.sujet}${r.text}${r.html}`, `${mod.cle} ${l}`).not.toMatch(/\{\{|\}\}/);
      }
    }
  });
});

describe('l’annonce de plusieurs numéros par formule', () => {
  const m = modeleDe('annonce_plusieurs_numeros')!;

  it('🔴 le texte validé par Julien, mot pour mot, et commercial (la désinscription est respectée)', () => {
    const r = rendre(m, m.textes.fr, { espace: 'A', prix_solo: '15 €', prix_pro: '49 €', lien_offre: 'https://c/offre' }, 'fr');
    expect(m.categorie).toBe('commercial');
    expect(r.sujet).toBe('Nouveau : deux numéros WhatsApp avec la formule Solo, quatre avec la Pro');
    expect(r.text).toContain('Il peut maintenant rejoindre le premier, sous une seule formule et sans supplément.');
    expect(r.text).toMatch(/La formule Solo couvre 2 numéros et 250 contacts en tout, pour 15\s€ HT par mois\. La formule Pro couvre 4 numéros et 1 000 contacts en tout, pour 49\s€ HT par mois\. Chaque numéro garde ses conversations\./);
    expect(r.text).toContain('Choisissez votre formule, puis écrivez-nous depuis le Support : nous relions votre deuxième numéro pour vous.');
  });

  it.each(LANGUES_DES_PERSONNES)('🔴 en %s : les numéros et les contacts de la grille, et rien sur les appels d’API ni sur les suppressions', (l) => {
    const { texte } = texteDOrigine(m, l);
    const nombres = (texte.corps.replace(/\{\{\w+\}\}/g, '').match(/\d+(?:[.,\s]\d{3})?/g) ?? []).map((n) => Number(n.replace(/\D/g, '')));
    const { solo, pro } = DROITS;
    // L'arabe écrit « deux numéros » au duel, sans chiffre.
    expect(nombres).toEqual([...(l === 'ar' ? [] : [solo.limites.numeros]), solo.limites.contacts, pro.limites.numeros, pro.limites.contacts]);
    expect(texte.corps).not.toMatch(/\bAPI\b|MCP|appels|supprim|calls|delet/i);
  });
});

describe('le lien de désinscription', () => {
  it('🔴 signé pour une personne et une catégorie : ni un autre secret, ni une autre catégorie, ni une autre personne', () => {
    const jeton = jetonDesinscription(ID, 'commercial', SECRET);
    expect(lireJetonDesinscription(jeton, SECRET)).toEqual({ identityId: ID, categorie: 'commercial' });
    expect(lireJetonDesinscription(jeton, 'autre-secret')).toBeNull();
    expect(lireJetonDesinscription(jeton.replace('.commercial.', '.transfert.'), SECRET)).toBeNull();
    expect(lireJetonDesinscription(jeton.replace(ID.slice(0, 8), 'ffffffff'), SECRET)).toBeNull();
    expect(lireJetonDesinscription(`${ID}.service.${jeton.split('.')[2]}`, SECRET)).toBeNull();
    expect(lireJetonDesinscription(jeton, '')).toBeNull();
    expect(lireJetonDesinscription('n.importe.quoi', SECRET)).toBeNull();
    expect(() => jetonDesinscription(ID, 'commercial', '')).toThrow();
    expect(lienDesinscription('https://api.test/', jeton)).toBe(`https://api.test/e/desinscription/${encodeURIComponent(jeton)}`);
  });
});

describe('l’émission', () => {
  it('🔴 une ligne par personne, le fuseau figé avec les valeurs, une mise en file ratée ne lève pas', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const reservees: Array<{ identites: string[]; valeurs: Record<string, string> }> = [];
    const jobs: JobEmail[] = [];
    const e = creerEmetteurEmails({
      adminsConnectes: async () => [],
      reserver: async (r) => { reservees.push(r); return r.identites.map((_, i) => `00000000-0000-4000-8000-00000000000${i}`); },
      fuseau: async () => 'Asia/Tokyo',
      enfiler: async (j) => { if (j.envoiId.endsWith('1')) throw new Error('file'); jobs.push(j); },
    });
    const issue = await e.emettre({ cle: 'numero_libere', tenantId: ID, occasion: 'o', valeurs: { lien_numero: 'x' }, a: { identites: ['i1', 'i2', 'i1'] } });
    expect(issue).toEqual({ destinataires: 2, reserves: 2 });
    expect(reservees[0]).toMatchObject({ identites: ['i1', 'i2'], valeurs: { lien_numero: 'x', _fuseau: 'Asia/Tokyo' } });
    expect(jobs).toEqual([{ envoiId: '00000000-0000-4000-8000-000000000000', tenantId: ID, tentative: 0 }]);
  });
});

describe('le travail de la file', () => {
  const envoi = (o: Partial<EnvoiAFaire> = {}): EnvoiAFaire => ({
    id: '11111111-1111-4111-8111-111111111111', tenantId: ID, cle: 'credit_epuise', statut: 'a_envoyer', tentatives: 0,
    valeurs: { lien_credit: 'https://console.test/credit', _fuseau: 'Europe/Paris' }, identityId: ID, email: 'admin@client.test',
    langue: 'fr', espace: 'Atelier', membreActif: true, desinscriptions: [], ...o,
  });
  const job = (tentative = 0) => ({ envoiId: '11111111-1111-4111-8111-111111111111', tenantId: ID, tentative });

  function monter(o: { e?: EnvoiAFaire | null; actif?: boolean; prendre?: boolean; envoyer?: DepsTravailEmail['envoyer']; texte?: TexteEmail | null; deviseDe?: DepsTravailEmail['deviseDe'] } = {}) {
    const notes: string[] = [];
    const envois: Array<Parameters<NonNullable<DepsTravailEmail['envoyer']>>[0]> = [];
    const d: DepsTravailEmail = {
      pourEnvoi: async () => (o.e === undefined ? envoi() : o.e),
      prendre: async () => o.prendre ?? true,
      noterEnvoye: async (_t, _id, resendId) => { notes.push(`envoye:${resendId}`); },
      noterEchec: async (_t, _id, raison, le) => { notes.push(`echec:${le === null ? 'definitif' : le.toISOString()}:${raison}`); },
      noterIgnore: async (_t, _id, raison) => { notes.push(`ignore:${raison}`); },
      actif: async () => o.actif ?? true,
      texteModifie: async () => o.texte ?? null,
      deviseDe: o.deviseDe ?? (async () => 'eur'),
      envoyer: o.envoyer === undefined ? async (m) => { envois.push(m); return { id: 're_1' }; } : o.envoyer,
      secretDesinscription: SECRET,
      baseApi: 'https://api.test',
      now: () => new Date('2026-10-14T10:00:00.000Z'),
    };
    return { travail: creerTravailEmail(d), notes, envois };
  }

  it('🔴 un e-mail qui cite un prix part dans la devise de l’espace, lue à l’envoi ; les autres ne la lisent pas', async () => {
    const lus: string[] = [];
    const deviseDe = async (t: string) => { lus.push(t); return 'try' as const; };
    const sansPrix = monter({ deviseDe });
    await sansPrix.travail(job());
    expect(lus).toEqual([]);
    const m = monter({ deviseDe, e: envoi({ cle: 'ligne_credit_disponible', valeurs: { lien_offre: 'https://c/offre' } }) });
    await m.travail(job());
    expect(lus).toEqual([ID]);
    expect(m.envois[0]!.text).toMatch(/1\s790\s₺ HT par numéro et par mois/);
  });

  it('🔴 l’appareil figé à l’émission choisit le film de l’e-mail envoyé', async () => {
    const reservees: Array<Record<string, string>> = [];
    await creerEmetteurEmails({
      adminsConnectes: async () => [ID], fuseau: async () => 'Europe/Paris', enfiler: async () => {},
      reserver: async (r) => { reservees.push(r.valeurs); return ['11111111-1111-4111-8111-111111111111']; },
    }).emettre({ cle: 'aide_connexion_perdue', tenantId: ID, occasion: 'aide_connexion', a: 'admins', valeurs: { lien_numero: 'https://c/n', [CLE_APPAREIL]: TELEPHONE } });
    const m = monter({ e: envoi({ cle: 'aide_connexion_perdue', valeurs: reservees[0]! }) });
    await m.travail(job());
    expect(m.envois[0]!.html).toContain(`src="${FILMS.telephone.affiche.fr}"`);
  });

  it('🔴 un envoi de service part à son adresse, dans sa langue, sans lien de désinscription, et se note avec l’identifiant Resend', async () => {
    const m = monter();
    await m.travail(job());
    expect(m.notes).toEqual(['envoye:re_1']);
    expect(m.envois[0]).toMatchObject({ to: 'admin@client.test', tags: [{ name: 'modele', value: 'credit_epuise' }] });
    expect(m.envois[0]!.subject).toMatch(/Crédit IA épuisé/);
    expect(m.envois[0]!.html).toContain('Atelier');
    expect(m.envois[0]!.headers).toBeUndefined();
    expect(m.envois[0]!.cleIdempotence).toBe('emails-produit/11111111-1111-4111-8111-111111111111');
  });

  it('🔴 une exception après la prise (secret absent, rendu) finit en échec compté, jamais sous bail sans fin', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const m = monter({ texte: null });
    const sansSecret = creerTravailEmail({
      pourEnvoi: async () => envoi({ cle: 'numero_libere' }), prendre: async () => true,
      noterEnvoye: async () => { m.notes.push('envoye'); }, noterEchec: async (_t, _i, raison, le) => { m.notes.push(`echec:${le === null ? 'definitif' : 'plus_tard'}:${raison}`); },
      noterIgnore: async () => {}, actif: async () => true, deviseDe: async () => 'eur', texteModifie: async () => { throw new Error('base injoignable'); },
      envoyer: async () => ({ id: 're' }), secretDesinscription: SECRET, baseApi: 'https://api.test',
    });
    await sansSecret(job());
    expect(m.notes).toEqual(['echec:plus_tard:base injoignable']);
  });

  it('🔴 relu au moment d’envoyer : un modèle coupé, une personne qui n’est plus membre, Resend absent : ignoré, rien ne part', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const [o, raison] of [
      [{ actif: false }, 'modele_coupe'],
      [{ e: envoi({ membreActif: false }) }, 'plus_membre'],
      [{ envoyer: null }, 'sans_resend'],
      [{ e: envoi({ cle: 'disparu' }) }, 'modele_inconnu'],
    ] as const) {
      const m = monter(o);
      await m.travail(job());
      expect(m.notes, raison).toEqual([`ignore:${raison}`]);
      expect(m.envois).toEqual([]);
    }
  });

  it('🔴 une désinscription ne coupe jamais une alerte de service', async () => {
    const m = monter({ e: envoi({ desinscriptions: ['commercial', 'transfert'] }) });
    await m.travail(job());
    expect(m.notes).toEqual(['envoye:re_1']);
  });

  it('🔴 périmé ou déjà pris : rien ne part (un doublon de job n’envoie pas deux fois)', async () => {
    for (const o of [{ e: null }, { e: envoi({ statut: 'envoye' }) }, { e: envoi({ tentatives: 1 }) }, { prendre: false }]) {
      const m = monter(o);
      await m.travail(job());
      expect(m.envois).toEqual([]);
      expect(m.notes).toEqual([]);
    }
    const illisible = monter();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await illisible.travail({ envoiId: 'pas-un-uuid' });
    expect(illisible.envois).toEqual([]);
  });

  it('le texte modifié dans /ops et la langue de la personne', async () => {
    const m = monter({ e: envoi({ langue: 'en' }), texte: { sujet: 'Modifié {{espace}}', corps: 'Corps', bouton: null } });
    await m.travail(job());
    expect(m.envois[0]!.subject).toBe('Modifié Atelier');
    expect(m.envois[0]!.html).toContain('lang="en"');
  });

  it('🔴 un échec passager se réessaie à l’heure dite, un refus définitif ou le dernier essai est un échec', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const passager = monter({ envoyer: async () => { throw new ResendError(429, 'trop'); } });
    await passager.travail(job());
    expect(passager.notes).toEqual([`echec:${new Date(Date.parse('2026-10-14T10:00:00.000Z') + DELAIS_REESSAI_MS[0]!).toISOString()}:resend 429 : trop`]);
    const reseau = monter({ envoyer: async () => { throw new Error('ECONNRESET'); } });
    await reseau.travail(job());
    expect(reseau.notes[0]).toMatch(/^echec:2026-10-14T10:05:00.000Z:ECONNRESET/);
    const definitif = monter({ envoyer: async () => { throw new ResendError(422, 'adresse invalide'); } });
    await definitif.travail(job());
    expect(definitif.notes).toEqual(['echec:definitif:resend 422 : adresse invalide']);
    const dernier = monter({ e: envoi({ tentatives: DELAIS_REESSAI_MS.length }), envoyer: async () => { throw new ResendError(500, 'panne'); } });
    await dernier.travail(job(DELAIS_REESSAI_MS.length));
    expect(dernier.notes).toEqual(['echec:definitif:resend 500 : panne']);
  });

  it('la reprise remet en file chaque envoi avec son numéro de tentative', async () => {
    const jobs: JobEmail[] = [];
    const n = await reprendreLesEnvois({
      aReprendre: async () => [{ id: 'a', tenantId: ID, tentatives: 2 }],
      enfiler: async (j) => { jobs.push(j); },
    });
    expect(n).toBe(1);
    expect(jobs).toEqual([{ envoiId: 'a', tenantId: ID, tentative: 2 }]);
  });
});
