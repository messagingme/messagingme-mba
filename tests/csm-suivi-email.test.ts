import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { LANGUES, modeleDe, variablesCitees, type Langue, type ModeleEmail } from '../src/emails-produit/catalogue';
import type { Emission } from '../src/emails-produit/emission';
import { rendre } from '../src/emails-produit/rendu';
import { CAUSES_SANS_CORRECTION, type CauseSansCorrection, type ConstatDuJ1, type DefautLu, type FinDeCorrection } from '../src/csm/suivi/correction';
import {
  CAUSES_SANS_EMAIL, creerPrevenirDuSuivi, DEFAUTS_DANS_L_EMAIL, emailDuSuivi, QUOI_DANS_L_EMAIL, texteDesDefauts,
  type EntreeEmailDuSuivi,
} from '../src/csm/suivi/email';
import { cheminMiseEnLigne, lienMiseEnLigne } from '../src/lib/lien-mise-en-ligne';

/**
 * L'E-MAIL DU SUIVI APRÈS SÉANCE (CSM virtuel, lot 6, livraison 6.3 ; plan
 * `docs/superpowers/plans/2026-12-17-csm-lot6-3-email.md`) : quelle fin se dit, par quel modèle, à qui, sous quelle
 * occasion ; le J+7 qui ne redit pas le J+1 ; le texte des défauts ; les quatre modèles rendus dans les deux langues ; la
 * fabrique, et son câblage dans l'API. L'appel depuis la passe : `tests/csm-correction.test.ts`. La lecture du J+1 en base :
 * `tests/integration/csm-corrections.integration.test.ts`.
 */

const T = '11111111-1111-4111-8111-111111111111';
const C1 = '22222222-2222-4222-8222-222222222222';
const ML = '55555555-5555-4555-8555-555555555555';
const CORRECTION = '66666666-6666-4666-8666-666666666666';
const ADMIN = '44444444-4444-4444-8444-444444444444';
const PERSONNE = '99999999-9999-4999-8999-999999999999';
const S1 = '77777777-7777-4777-8777-777777777777';
const S2 = '88888888-8888-4888-8888-888888888888';
const EXPIRE = '2026-12-18T14:30:00.000Z';

const defaut = (o: { id?: string; nom?: string; quoi?: string; source?: DefautLu['source'] } = {}): DefautLu => ({
  source: o.source ?? 'envoi',
  objet: { type: 'scenario', id: o.id ?? S1, nom: o.nom ?? 'Accueil' },
  quoi: o.quoi ?? 'bloc « Message » : le modèle bienvenue n’existe plus chez Meta (#132001)',
  nombre: 4,
  reussites: 1,
  dernierLe: '2026-12-16T09:30:00.000Z',
});

const ADRESSES = {
  appUrl: 'https://console.test/', pageCredit: 'https://console.test/parametres/credit', pageAccueil: 'https://console.test/accueil',
};

const entree = (o: Partial<EntreeEmailDuSuivi> = {}): EntreeEmailDuSuivi => ({
  constat: { id: C1, tenantId: T, jalon: 'j1' },
  fin: { etat: 'corrige', correctionId: CORRECTION },
  defauts: [defaut()],
  identiteAdmin: PERSONNE,
  j1: null,
  expireLe: EXPIRE,
  adresses: ADRESSES,
  ...o,
});

const sans = (cause: CauseSansCorrection): FinDeCorrection => ({ etat: 'sans_correction', cause });

describe('🔴 quelle fin se dit, par quel modèle, à qui (décisions 1 à 4)', () => {
  it('une correction prête : à l’administrateur qui avait cliqué, la page du oui de l’espace et l’expiration relue', () => {
    expect(emailDuSuivi(entree())).toEqual({
      cle: 'suivi_correction_prete',
      tenantId: T,
      occasion: `csm_suivi:${C1}`,
      a: { identites: [PERSONNE] },
      valeurs: {
        defauts: texteDesDefauts([defaut()]),
        lien_correction: `https://console.test/mise-en-ligne?id=${CORRECTION}&e=${T}`,
        expire_le: EXPIRE,
      },
    } satisfies Emission);
  });

  it('sans crédit : recharger le crédit IA, à l’administrateur', () => {
    expect(emailDuSuivi(entree({ fin: sans('budget_credit') }))).toEqual({
      cle: 'suivi_sans_credit', tenantId: T, occasion: `csm_suivi:${C1}`, a: { identites: [PERSONNE] },
      valeurs: { defauts: texteDesDefauts([defaut()]), lien_credit: ADRESSES.pageCredit },
    } satisfies Emission);
  });

  it('🔴 chaque autre cause qui se dit : la reprendre dans la console, à l’administrateur ; l’administrateur perdu : aux administrateurs', () => {
    for (const cause of ['budget_plafond', 'pas', 'sans_proposition', 'modele', 'duree', 'hors_portee'] as const) {
      expect(emailDuSuivi(entree({ fin: sans(cause) })), cause).toEqual({
        cle: 'suivi_sans_correction', tenantId: T, occasion: `csm_suivi:${C1}`, a: { identites: [PERSONNE] },
        valeurs: { defauts: texteDesDefauts([defaut()]), lien_console: ADRESSES.pageAccueil },
      } satisfies Emission);
    }
    expect(emailDuSuivi(entree({ fin: sans('admin_perdu'), identiteAdmin: null }))).toMatchObject({ cle: 'suivi_sans_correction', a: 'admins' });
  });

  it('🔴 l’offre fermée (une Free, sans console) : demander la correction à Claude, sans bouton, à l’administrateur', () => {
    expect(emailDuSuivi(entree({ fin: sans('offre') }))).toEqual({
      cle: 'suivi_sans_correction_claude', tenantId: T, occasion: `csm_suivi:${C1}`, a: { identites: [PERSONNE] },
      valeurs: { defauts: texteDesDefauts([defaut()]) },
    } satisfies Emission);
  });

  it('🔴 un administrateur actif sans personne connue (aucune identité) : aux administrateurs, quel que soit le modèle', () => {
    const emis = [
      emailDuSuivi(entree({ identiteAdmin: null })),
      emailDuSuivi(entree({ identiteAdmin: null, fin: sans('budget_credit') })),
      emailDuSuivi(entree({ identiteAdmin: null, fin: sans('hors_portee') })),
      emailDuSuivi(entree({ identiteAdmin: null, fin: sans('offre') })),
    ];
    expect(emis.map((e) => [e?.cle, e?.a])).toEqual([
      ['suivi_correction_prete', 'admins'], ['suivi_sans_credit', 'admins'], ['suivi_sans_correction', 'admins'],
      ['suivi_sans_correction_claude', 'admins'],
    ]);
  });

  it('🔴 ne se disent pas : la migration (anterieur), ce que l’e-mail de la correction a dit (deja_corrige), une séance coupée (interrompue)', () => {
    for (const cause of ['anterieur', 'deja_corrige', 'interrompue'] as const) {
      expect(emailDuSuivi(entree({ fin: sans(cause) })), cause).toBeNull();
    }
    // Chaque cause est tranchée : celles qui se taisent sont nommées, toutes les autres envoient un e-mail.
    expect([...CAUSES_SANS_EMAIL].sort()).toEqual(['anterieur', 'deja_corrige', 'interrompue']);
    for (const cause of CAUSES_SANS_CORRECTION) {
      expect(emailDuSuivi(entree({ fin: sans(cause), identiteAdmin: cause === 'admin_perdu' ? null : PERSONNE })) === null, cause)
        .toBe(CAUSES_SANS_EMAIL.has(cause));
    }
  });

  it('🔴 jamais une expiration supposée : sans celle relue en base, la correction ne se dit pas ; ni un e-mail sans défaut', () => {
    expect(emailDuSuivi(entree({ expireLe: null }))).toBeNull();
    expect(emailDuSuivi(entree({ defauts: [] }))).toBeNull();
    expect(emailDuSuivi(entree({ fin: sans('hors_portee'), defauts: [] }))).toBeNull();
  });

  it('une occasion par constat : le J+1 et le J+7 d’une même mise en ligne en ont chacun une', () => {
    const autre = '33333333-3333-4333-8333-333333333333';
    expect(emailDuSuivi(entree({ constat: { id: autre, tenantId: T, jalon: 'j7' } }))?.occasion).toBe(`csm_suivi:${autre}`);
  });
});

describe('🔴 le J+7 ne redit pas ce que le J+1 a dit (décision 2)', () => {
  const j7 = { id: C1, tenantId: T, jalon: 'j7' as const };
  const j1 = (o: Partial<ConstatDuJ1> = {}): ConstatDuJ1 => ({ etat: 'sans_correction', cause: 'hors_portee', defauts: [defaut()], ...o });

  it('les mêmes défauts, déjà dits par l’e-mail du J+1 : rien', () => {
    expect(emailDuSuivi(entree({ constat: j7, fin: sans('hors_portee'), j1: j1() }))).toBeNull();
    // La cause du J+7 peut différer : c'est le défaut qui a été dit, pas la cause.
    expect(emailDuSuivi(entree({ constat: j7, fin: sans('budget_credit'), j1: j1({ cause: 'pas' }) }))).toBeNull();
    // Le J+1 en disait plus : le J+7 n'a rien de neuf.
    expect(emailDuSuivi(entree({ constat: j7, fin: sans('modele'), j1: j1({ defauts: [defaut(), defaut({ id: S2 })] }) }))).toBeNull();
    // L'identifiant de l'objet se compare sans la casse, comme ailleurs dans le suivi (un uuid à lettres : la casse s'y voit).
    const lettres = 'abcdef12-3456-4789-8abc-def012345678';
    expect(emailDuSuivi(entree({
      constat: j7, fin: sans('pas'), defauts: [defaut({ id: lettres })], j1: j1({ defauts: [defaut({ id: lettres.toUpperCase() })] }),
    }))).toBeNull();
  });

  it('🔴 seuls les trois défauts que l’e-mail du J+1 a nommés comptent comme dits : un défaut seulement compté dans « (+N) » se dit au J+7', () => {
    const S3 = '99999999-9999-4999-8999-999999999993';
    const S4 = '99999999-9999-4999-8999-999999999994';
    const quatre = [defaut(), defaut({ id: S2 }), defaut({ id: S3 }), defaut({ id: S4 })];
    expect(DEFAUTS_DANS_L_EMAIL).toBe(3);
    expect(emailDuSuivi(entree({ constat: j7, fin: sans('hors_portee'), defauts: [defaut({ id: S4 })], j1: j1({ defauts: quatre }) }))?.cle)
      .toBe('suivi_sans_correction');
    expect(emailDuSuivi(entree({ constat: j7, fin: sans('hors_portee'), defauts: [defaut({ id: S3 })], j1: j1({ defauts: quatre }) }))).toBeNull();
  });

  it('un défaut neuf, ou le même objet avec un autre texte ou une autre source : l’e-mail part', () => {
    const neuf = [defaut(), defaut({ id: S2, nom: 'Relance' })];
    expect(emailDuSuivi(entree({ constat: j7, fin: sans('hors_portee'), defauts: neuf, j1: j1() }))?.cle).toBe('suivi_sans_correction');
    expect(emailDuSuivi(entree({ constat: j7, fin: sans('hors_portee'), defauts: [defaut({ quoi: 'autre chose' })], j1: j1() }))).not.toBeNull();
    expect(emailDuSuivi(entree({ constat: j7, fin: sans('hors_portee'), defauts: [defaut({ source: 'connecteur' })], j1: j1() }))).not.toBeNull();
  });

  it('🔴 un J+1 qui n’a rien dit (sa cause se tait, il n’a pas fini sans correction, il manque, ses défauts sont illisibles) ne tait rien', () => {
    for (const cause of ['interrompue', 'anterieur', 'deja_corrige']) {
      expect(emailDuSuivi(entree({ constat: j7, fin: sans('hors_portee'), j1: j1({ cause }) })), cause).not.toBeNull();
    }
    for (const etat of ['corrige', 'sans_defaut', 'a_corriger', 'en_correction', 'non_controle']) {
      expect(emailDuSuivi(entree({ constat: j7, fin: sans('hors_portee'), j1: j1({ etat, cause: null }) })), etat).not.toBeNull();
    }
    expect(emailDuSuivi(entree({ constat: j7, fin: sans('hors_portee'), j1: null }))).not.toBeNull();
    expect(emailDuSuivi(entree({ constat: j7, fin: sans('hors_portee'), j1: j1({ defauts: 'illisible' }) }))).not.toBeNull();
  });

  it('la règle ne vaut que pour un J+7 qui finit sans correction : une correction prête se dit toujours, un J+1 aussi', () => {
    expect(emailDuSuivi(entree({ constat: j7, j1: j1() }))?.cle).toBe('suivi_correction_prete');
    expect(emailDuSuivi(entree({ fin: sans('hors_portee'), j1: j1() }))?.cle).toBe('suivi_sans_correction');
  });
});

describe('le texte des défauts (décision 3)', () => {
  it('une ligne par défaut, « nom de l’objet » : quoi, trois au plus, puis le compte du reste', () => {
    const d = [defaut({ nom: 'A', quoi: 'un' }), defaut({ nom: 'B', quoi: 'deux' }), defaut({ nom: 'C', quoi: 'trois' }), defaut({ nom: 'D' }), defaut({ nom: 'E' })];
    expect(DEFAUTS_DANS_L_EMAIL).toBe(3);
    expect(texteDesDefauts(d)).toBe('« A » : un\n« B » : deux\n« C » : trois\n(+2)');
    expect(texteDesDefauts(d.slice(0, 3))).toBe('« A » : un\n« B » : deux\n« C » : trois');
    expect(texteDesDefauts(d.slice(0, 1))).toBe('« A » : un');
  });

  it('🔴 chaque texte coupé à 200 caractères, sur une ligne', () => {
    expect(QUOI_DANS_L_EMAIL).toBe(200);
    const long = texteDesDefauts([defaut({ nom: 'A', quoi: 'x'.repeat(500) })]);
    expect(long).toBe(`« A » : ${'x'.repeat(199)}…`);
    expect(texteDesDefauts([defaut({ nom: 'A', quoi: 'y'.repeat(200) })])).toBe(`« A » : ${'y'.repeat(200)}`);
    // Un retour à la ligne dans un texte ferait une ligne de plus, ou un paragraphe : il devient une espace.
    expect(texteDesDefauts([defaut({ nom: 'Mon\nscénario', quoi: 'erreur\n\nsuite' })])).toBe('« Mon scénario » : erreur suite');
  });

  it('🔴 aucune donnée de contact : un numéro ou une adresse dans un nom ou un texte est masqué, avant la coupe', () => {
    const t = texteDesDefauts([defaut({ nom: 'Relance 06 12 34 56 78', quoi: 'refusé pour lea.martin@exemple.fr au +33612345678' })]);
    expect(t).toBe('« Relance [numéro] » : refusé pour [adresse] au [numéro]');
    // Un numéro qui tomberait à cheval sur la coupe est masqué en entier d'abord : coupé avant, ses sept premiers chiffres
    // resteraient, trop peu pour le masque.
    const coupe = texteDesDefauts([defaut({ nom: 'A', quoi: `${'z'.repeat(190)} +33612345678` })]);
    expect(coupe).toBe(`« A » : ${'z'.repeat(190)} [numéro]`);
    expect(coupe).not.toMatch(/\d{3}/);
  });

  it('rien qui dépende de la langue : le même texte pour les deux', () => {
    expect(texteDesDefauts([defaut()])).not.toMatch(/défaut|autre|default|other/i);
  });
});

describe('l’adresse de la page du oui, espace compris', () => {
  it('porte la mise en ligne et l’espace, encodés, sans doubler la barre de la base', () => {
    expect(cheminMiseEnLigne('t 1', 'm/1')).toBe('/mise-en-ligne?id=m%2F1&e=t%201');
    expect(lienMiseEnLigne(' https://console.messagingme.app// ', 't', 'm')).toBe('https://console.messagingme.app/mise-en-ligne?id=m&e=t');
  });
});

describe('🔴 les quatre modèles (décision 4)', () => {
  const CLES = ['suivi_correction_prete', 'suivi_sans_credit', 'suivi_sans_correction', 'suivi_sans_correction_claude'] as const;
  /** Les trois qui mènent à la console ; celui de la Free, qui n'a pas de console, renvoie à Claude sans bouton. */
  const AVEC_BOUTON = ['suivi_correction_prete', 'suivi_sans_credit', 'suivi_sans_correction'] as const;
  const modele = (cle: string): ModeleEmail => modeleDe(cle)!;

  it('au catalogue, de service, avec leurs variables', () => {
    for (const cle of CLES) {
      expect(modeleDe(cle), cle).not.toBeNull();
      expect(modele(cle).categorie, cle).toBe('service');
      expect(modele(cle).variables.defauts?.forme, cle).toBe('texte');
    }
    expect(modele('suivi_correction_prete').variables.lien_correction?.forme).toBe('lien');
    expect(modele('suivi_correction_prete').variables.expire_le?.forme).toBe('date_heure');
    expect(modele('suivi_sans_credit').variables.lien_credit?.forme).toBe('lien');
    expect(modele('suivi_sans_correction').variables.lien_console?.forme).toBe('lien');
    expect(Object.keys(modele('suivi_sans_correction_claude').variables)).toEqual(['defauts']);
    // Ce que l'émission pose est ce que le modèle cite, ni plus ni moins (le nom de l'espace est relu à l'envoi).
    const emis: Array<[string, EntreeEmailDuSuivi]> = [
      ['suivi_correction_prete', entree()], ['suivi_sans_credit', entree({ fin: sans('budget_credit') })],
      ['suivi_sans_correction', entree({ fin: sans('hors_portee') })], ['suivi_sans_correction_claude', entree({ fin: sans('offre') })],
    ];
    for (const [cle, e] of emis) {
      const m = modele(cle);
      for (const l of LANGUES) {
        expect(Object.keys(emailDuSuivi(e)!.valeurs).sort(), `${cle} ${l}`).toEqual(variablesCitees(m.textes[l]).filter((v) => v !== 'espace').sort());
      }
    }
  });

  it('🔴 au vouvoiement, sans tiret long, et le corps qui cite le bouton reprend son libellé exact', () => {
    for (const cle of CLES) {
      const fr = modele(cle).textes.fr;
      // Le « vous », ou un impératif en -ez (« Rechargez-le », « demandez ») : jamais le « tu ».
      expect(`${fr.sujet} ${fr.corps}`, cle).toMatch(/\b(?:vous|votre|vos)\b|\w+ez\b/i);
      expect(`${fr.sujet} ${fr.corps} ${fr.bouton?.libelle ?? ''}`, cle).not.toMatch(/(?<![\p{L}’'-])(tu|toi|te|ta|tes|ton)(?![\p{L}’'-])/iu);
      for (const l of LANGUES) {
        const t = modele(cle).textes[l];
        expect(`${t.sujet}${t.corps}${t.bouton?.libelle ?? ''}`, `${cle} ${l}`).not.toMatch(/[\u2013\u2014]/);
        expect(t.bouton === null, `${cle} ${l}`).toBe(!(AVEC_BOUTON as readonly string[]).includes(cle));
      }
    }
    for (const cle of ['suivi_correction_prete', 'suivi_sans_credit']) {
      expect(modele(cle).textes.fr.corps, cle).toContain(`« ${modele(cle).textes.fr.bouton!.libelle} »`);
      expect(modele(cle).textes.en.corps, cle).toContain(`“${modele(cle).textes.en.bouton!.libelle}”`);
    }
  });

  it('🔴 la correction dit que rien ne change sans le clic, et l’heure où le bouton expire ; sans correction, la reprendre dans la console', () => {
    const prete = modele('suivi_correction_prete').textes;
    expect(prete.fr.corps).toMatch(/Rien ne change tant que vous n’avez pas cliqué[\s\S]*jusqu’au \{\{expire_le\}\}/);
    expect(prete.fr.corps).toContain('puis cliquez sur le bouton de la page.');
    expect(prete.en.corps).toMatch(/Nothing changes until you click[\s\S]*until \{\{expire_le\}\}/);
    const reprendre = modele('suivi_sans_correction').textes;
    expect(reprendre.fr.corps).toMatch(/Reprenez-la dans la console/);
    expect(reprendre.en.corps).toMatch(/Pick it up in the console/);
    expect(modele('suivi_sans_credit').textes.fr.corps).toMatch(/Rechargez-le[\s\S]*CSM de la console/);
  });

  it('🔴 la Free, qui n’a pas de console : la même ouverture, puis demander la correction à Claude, sans console ni bouton', () => {
    const claude = modele('suivi_sans_correction_claude').textes;
    const ouverture = (cle: string, l: Langue): string => modele(cle).textes[l].corps.split('{{defauts}}')[0]!;
    for (const l of LANGUES) expect(ouverture('suivi_sans_correction_claude', l), l).toBe(ouverture('suivi_sans_correction', l));
    expect(claude.fr.corps).toMatch(/\{\{defauts\}\}\n\nDemandez la correction à votre IA : elle la préparera avec vous, et vous la mettrez en ligne d’un clic\.$/);
    expect(claude.en.corps).toMatch(/\{\{defauts\}\}\n\nAsk your AI for the fix: it will prepare it with you, and you will put it live in one click\.$/);
    for (const l of LANGUES) expect(`${claude[l].sujet} ${claude[l].corps}`, l).not.toMatch(/console/i);
  });

  it('🔴 rendus dans les deux langues avec ce que l’émission pose : les défauts, le lien, l’heure dans le fuseau de l’espace', () => {
    const d = [defaut({ nom: 'Accueil', quoi: 'bloc « Message » : le modèle bienvenue n’existe plus chez Meta (#132001)' }), defaut({ id: S2, nom: 'Relance' })];
    const attendus: Record<string, Record<Langue, RegExp[]>> = {
      suivi_correction_prete: {
        fr: [/Une correction attend votre clic dans l’espace Atelier/, /18 décembre à 15:30/, /Voir la correction/],
        en: [/A fix is waiting for your click in the Atelier workspace/, /18 December at 15:30/, /See the fix/],
      },
      suivi_sans_credit: { fr: [/crédit IA épuisé/, /Recharger le crédit IA/], en: [/AI credit used up/, /Top up AI credit/] },
      suivi_sans_correction: { fr: [/Reprenez-la dans la console/, /Ouvrir la console/], en: [/Pick it up in the console/, /Open the console/] },
      suivi_sans_correction_claude: {
        fr: [/Une correction à demander à votre IA dans l’espace Atelier/, /Demandez la correction à votre IA/],
        en: [/A fix to ask your AI for in the Atelier workspace/, /Ask your AI for the fix/],
      },
    };
    const emissions: Record<string, Emission> = {
      suivi_correction_prete: emailDuSuivi(entree({ defauts: d }))!,
      suivi_sans_credit: emailDuSuivi(entree({ defauts: d, fin: sans('budget_credit') }))!,
      suivi_sans_correction: emailDuSuivi(entree({ defauts: d, fin: sans('hors_portee') }))!,
      suivi_sans_correction_claude: emailDuSuivi(entree({ defauts: d, fin: sans('offre') }))!,
    };
    for (const cle of CLES) {
      const e = emissions[cle]!;
      expect(e.cle).toBe(cle);
      for (const l of LANGUES) {
        const r = rendre(modele(cle), modele(cle).textes[l], { ...e.valeurs, espace: 'Atelier', _fuseau: 'Europe/Paris' }, l);
        const tout = `${r.sujet}\n${r.text}\n${r.html}`;
        for (const motif of attendus[cle]![l]) expect(tout, `${cle} ${l} ${motif}`).toMatch(motif);
        // Les défauts, un par ligne : en texte deux lignes, en HTML un saut de ligne dans le même paragraphe.
        expect(r.text, `${cle} ${l}`).toContain('« Accueil » : bloc « Message » : le modèle bienvenue n’existe plus chez Meta (#132001)\n« Relance » : ');
        expect(r.html, `${cle} ${l}`).toContain('« Accueil » : bloc « Message » : le modèle bienvenue n’existe plus chez Meta (#132001)<br />« Relance » : ');
        const lien = Object.entries(e.valeurs).find(([k]) => k.startsWith('lien_'))?.[1];
        // Un lien pour les trois de la console ; aucun pour celui de la Free, ni dans le texte ni dans le HTML.
        if (lien === undefined) expect(`${r.text}\n${r.html}`, `${cle} ${l}`).not.toMatch(/console\.test/);
        else expect(r.html, `${cle} ${l}`).toContain(`href="${lien.replace(/&/g, '&amp;')}"`);
        expect(lien === undefined, `${cle} ${l}`).toBe(cle === 'suivi_sans_correction_claude');
        expect(tout, `${cle} ${l}`).not.toMatch(/\{\{|\}\}/);
        // Aucune donnée de contact dans ce qui se lit : ni adresse, ni numéro (les liens, qui portent des uuid, à part).
        const lu = [r.sujet, ...r.text.split('\n').filter((ligne) => !/https?:\/\//.test(ligne))].join('\n');
        expect(lu, `${cle} ${l}`).not.toMatch(/@|\+?\d(?:[ .-]?\d){8,}/);
      }
    }
  });
});

describe('🔴 la fabrique câblée dans l’API : ce qu’elle relit, et ce qu’elle émet', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  /** Des magasins en classes dont les méthodes lisent `this` : un câblage qui les détacherait casserait (CLAUDE.md). */
  class Magasin {
    readonly lus: string[] = [];
    constructor(private readonly j1: ConstatDuJ1 | null) {}
    async constatDuJ1(tenantId: string, miseEnLigneId: string): Promise<ConstatDuJ1 | null> {
      this.lus.push(`j1:${tenantId}:${miseEnLigneId}`);
      return this.j1;
    }
  }
  class MisesEnLigne {
    readonly lus: string[] = [];
    constructor(private readonly expireLe: string | null) {}
    async lire(tenantId: string, id: string): Promise<{ expireLe: string } | null> {
      this.lus.push(`ml:${tenantId}:${id}`);
      return this.expireLe === null ? null : { expireLe: this.expireLe };
    }
  }
  class Identites {
    readonly lus: string[] = [];
    async identiteDuCompte(tenantId: string, userId: string): Promise<string | null> {
      this.lus.push(`id:${tenantId}:${userId}`);
      return userId === ADMIN ? PERSONNE : null;
    }
  }
  class Emails {
    readonly emis: Emission[] = [];
    async emettre(e: Emission) {
      this.emis.push(e);
      return { destinataires: 1, reserves: 1 };
    }
  }
  const constat = (o: Partial<{ jalon: 'j1' | 'j7'; admin: string | null }> = {}) => ({
    id: C1, tenantId: T, jeton: 'j', miseEnLigneId: ML, jalon: o.jalon ?? 'j1', defauts: [], admin: o.admin === undefined ? ADMIN : o.admin,
    termineeLe: null,
  });
  function monter(o: { j1?: ConstatDuJ1 | null; expireLe?: string | null } = {}) {
    const magasin = new Magasin(o.j1 ?? null);
    const misesEnLigne = new MisesEnLigne(o.expireLe === undefined ? EXPIRE : o.expireLe);
    const identites = new Identites();
    const emails = new Emails();
    const prevenir = creerPrevenirDuSuivi({ magasin, misesEnLigne, identites, emails, adresses: ADRESSES });
    return { prevenir, magasin, misesEnLigne, identites, emails };
  }

  it('une correction : l’expiration relue dans l’espace, la personne de l’administrateur, l’e-mail émis', async () => {
    const m = monter();
    await m.prevenir(constat(), { etat: 'corrige', correctionId: CORRECTION }, [defaut()]);
    expect(m.misesEnLigne.lus).toEqual([`ml:${T}:${CORRECTION}`]);
    expect(m.identites.lus).toEqual([`id:${T}:${ADMIN}`]);
    expect(m.magasin.lus).toEqual([]);
    expect(m.emails.emis).toEqual([emailDuSuivi(entree())]);
  });

  it('🔴 une correction qui ne se relit pas lève : la passe le journalise, rien ne part sur une heure supposée', async () => {
    const m = monter({ expireLe: null });
    await expect(m.prevenir(constat(), { etat: 'corrige', correctionId: CORRECTION }, [defaut()])).rejects.toThrow();
    expect(m.emails.emis).toEqual([]);
  });

  it('un J+7 sans correction relit son J+1 dans l’espace, et se tait sur les mêmes défauts ; un J+1 ne le relit jamais', async () => {
    const dit = monter({ j1: { etat: 'sans_correction', cause: 'hors_portee', defauts: [defaut()] } });
    await dit.prevenir(constat({ jalon: 'j7' }), sans('hors_portee'), [defaut()]);
    expect(dit.magasin.lus).toEqual([`j1:${T}:${ML}`]);
    expect(dit.emails.emis).toEqual([]);
    const premier = monter({ j1: { etat: 'sans_correction', cause: 'hors_portee', defauts: [defaut()] } });
    await premier.prevenir(constat(), sans('hors_portee'), [defaut()]);
    expect(premier.magasin.lus).toEqual([]);
    expect(premier.emails.emis.map((e) => e.cle)).toEqual(['suivi_sans_correction']);
  });

  it('l’administrateur perdu : aux administrateurs, sans chercher de personne ni rien journaliser', async () => {
    const journal = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const m = monter();
    await m.prevenir(constat({ admin: null }), sans('admin_perdu'), [defaut()]);
    expect(m.identites.lus).toEqual([]);
    expect(m.emails.emis[0]).toMatchObject({ cle: 'suivi_sans_correction', a: 'admins' });
    expect(journal.mock.calls.flat().join(' ')).not.toContain('csm_suivi_admin_sans_identite');
  });

  it('🔴 un administrateur actif sans personne connue : aux administrateurs, et le journal le dit', async () => {
    const journal = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const m = monter();
    const sansIdentite = '12121212-1212-4121-8121-121212121212';
    await m.prevenir(constat({ admin: sansIdentite }), { etat: 'corrige', correctionId: CORRECTION }, [defaut()]);
    expect(m.identites.lus).toEqual([`id:${T}:${sansIdentite}`]);
    expect(m.emails.emis[0]).toMatchObject({ cle: 'suivi_correction_prete', a: 'admins' });
    const ecrit = journal.mock.calls.flat().join(' ');
    expect(ecrit).toContain('csm_suivi_admin_sans_identite');
    expect(ecrit).toContain(C1);
  });

  it('une fin qui se tait ne relit rien et n’émet rien', async () => {
    const m = monter();
    await m.prevenir(constat({ jalon: 'j7' }), sans('interrompue'), [defaut()]);
    expect([...m.magasin.lus, ...m.misesEnLigne.lus, ...m.identites.lus]).toEqual([]);
    expect(m.emails.emis).toEqual([]);
  });
});

/**
 * 🔴 LE CÂBLAGE, LU DANS LA SOURCE (sur le modèle de `tests/aide-cablage.test.ts`). Le type exige un `prevenir`, il ne dit
 * pas lequel : une fonction vide compilerait, et aucun e-mail ne partirait, sans erreur. Et la base des liens est celle
 * des pages du FRONT (`APP_URL`, comme `lien-conversation.ts`) : celle de l'API (`PUBLIC_API_URL`) n'y sert aucune page.
 */
describe('🔴 le câblage de l’e-mail dans l’API', () => {
  const source = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
  /** Sans les commentaires : sinon une explication qui CITE le bon code ferait passer un câblage fautif. */
  const sansCommentaires = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const bloc = (debut: string, fin: string): string => {
    const i = sansCommentaires.indexOf(debut);
    expect(i, `« ${debut} » n’est plus dans le câblage`).toBeGreaterThan(-1);
    return sansCommentaires.slice(i, sansCommentaires.indexOf(fin, i) + fin.length);
  };

  it('`prevenir` est la fabrique de la 6.3, jamais une fonction vide', () => {
    const deps = bloc('const depsCorrection = ', '\n  };');
    expect(deps).toContain('prevenir: prevenirDuSuivi,');
    expect(deps).not.toMatch(/prevenir:\s*(?:async\s*)?\(/);
    expect(sansCommentaires).toMatch(/const prevenirDuSuivi = creerPrevenirDuSuivi\(\{/);
  });

  it('ses magasins passent entiers, et la base des liens est `APP_URL`, jamais celle de l’API', () => {
    const fabrique = bloc('const prevenirDuSuivi = creerPrevenirDuSuivi({', '\n  });');
    for (const ligne of ['magasin: correctionsSuivi,', 'misesEnLigne: new PgMisesEnLigne(pool),', 'identites: emailsProduit,', 'emails: emetteurEmails,']) {
      expect(fabrique, ligne).toContain(ligne);
    }
    expect(fabrique).toMatch(/adresses: \{ appUrl: config\.APP_URL, pageCredit: `\$\{consoleDuSuivi\}\/parametres\/credit`, pageAccueil: `\$\{consoleDuSuivi\}\/accueil` \}/);
    expect(sansCommentaires).toMatch(/const consoleDuSuivi = config\.APP_URL\.trim\(\)\.replace\(/);
    expect(`${fabrique}${bloc('const consoleDuSuivi = ', ';')}`).not.toMatch(/PUBLIC_API_URL|adressesPubliques/);
  });
});
