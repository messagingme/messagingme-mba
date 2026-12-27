import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  AIDE_EMAIL_FENETRE_OUVERTE_MS, AIDE_EMAIL_PERIMEE_MS, balayerAideParEmail, cleAideConnexion, CLES_AIDE_CONNEXION, emettreAideParEmail,
  type CauseEchec, type DepsBalayageEmail,
} from '../src/emails-produit/aide-connexion';
import type { FiniSansRetour } from '../src/account/fini-chez-meta';
import { CLE_ASSISTANT, MOTS_ASSISTANT, NUMERO_EXEMPLE } from '../src/emails-produit/assistant';
import { CATALOGUE, modeleDe, type ModeleEmail } from '../src/emails-produit/catalogue';
import { CLE_APPAREIL, CLE_VOIE, SANS_APPLICATION, TELEPHONE } from '../src/emails-produit/films';
import type { Emission } from '../src/emails-produit/emission';
import { rendre, valeursExemple } from '../src/emails-produit/rendu';
import { texteDOrigine } from '../src/emails-produit/traductions';
import { LANGUES } from '../web/lib/partage/langues';

/**
 * L'E-MAIL D'AIDE À LA CONNEXION, AU TEXTE DE L'ÉCHEC (2026-12-22), sur des faux. Ce que la base choisit (les deux délais, la
 * dernière étape, un seul par espace) : `tests/integration/aide-connexion-email.integration.test.ts`, en CI.
 */
const T = 'aaaaaaaa-0000-4000-8000-000000000001';
const T2 = 'aaaaaaaa-0000-4000-8000-000000000002';
const QR = 'WHATSAPP_BUSINESS_APP_ONBOARDING_QR_CODE';

function monter(o: { espaces?: string[]; cause?: CauseEchec | null; partie?: boolean; relie?: string; panne?: string; ouverture?: { agent: string | null; coexistence: boolean }; assistant?: () => Promise<string | null>; finis?: Array<Partial<FiniSansRetour>>; fini?: boolean } = {}) {
  const emis: Emission[] = [];
  const bornes: number[][] = [];
  const ages: number[] = [];
  const d: DepsBalayageEmail = {
    echecs: {
      aAider: async (...b) => { bornes.push(b); return o.espaces ?? [T]; },
      cause: async (t) => { if (o.panne === t) throw new Error('base injoignable'); return o.cause ?? null; },
      derniereOuverture: async (t) => (t === T ? o.ouverture ?? null : null),
      dejaPartie: async () => o.partie === true,
    },
    finis: {
      sansRetour: async (age) => {
        ages.push(age);
        return (o.finis ?? []).map((f) => ({ tenantId: T, depuis: new Date(0), marchand: false, rouverte: false, ...f }));
      },
      depuis: async () => (o.fini || o.finis ? new Date(0) : null),
    },
    emettre: async (e) => { emis.push(e); return { destinataires: 1, reserves: 1 }; },
    pages: { numero: 'https://c/connecter-whatsapp', support: 'https://c/support' },
    numeroRelie: async (t) => o.relie === t,
    numeroAssistant: o.assistant ?? (async () => null),
  };
  return { d, emis, bornes, ages };
}

describe('le texte suit l’échec', () => {
  it('🔴 chaque blocage relevé en production a le sien', () => {
    const annulee = (ecran: string | null) => cleAideConnexion({ action: 'numero.fenetre_annulee', ecran });
    expect(cleAideConnexion({ action: 'numero.contact_perdu', ecran: null })).toBe('aide_connexion_perdue');
    expect(annulee(QR)).toBe('aide_connexion_code');
    expect(annulee('ASSET_CREATION')).toBe('aide_connexion_compte');
    expect(annulee('ASSET_SELECTION')).toBe('aide_connexion_compte');
    // Un écran que Meta ajouterait, un abandon sans écran, une fenêtre sans réponse : le texte général.
    expect([annulee('PHONE_NUMBER_SETUP'), annulee(null), cleAideConnexion(null), cleAideConnexion({ action: 'numero.fenetre_erreur', ecran: null })]).toEqual(Array(4).fill('aide_connexion'));
  });

  it('les cinq sont au catalogue, de service : ils partent aussi à qui s’est désinscrit', () => {
    for (const cle of CLES_AIDE_CONNEXION) expect(modeleDe(cle)?.categorie, cle).toBe('service');
  });
});

describe('le balayage', () => {
  it('🔴 dès la première fenêtre manquée, trois minutes après un échec dit et vingt après une fenêtre muette, aux administrateurs', async () => {
    const m = monter({ cause: { action: 'numero.fenetre_annulee', ecran: QR } });
    expect(await balayerAideParEmail(m.d)).toBe(1);
    expect(m.bornes).toEqual([[3 * 60_000, 20 * 60_000, 24 * 3_600_000]]);
    expect(m.emis).toEqual([{
      cle: 'aide_connexion_code', tenantId: T, occasion: 'aide_connexion', a: 'admins',
      valeurs: { lien_numero: 'https://c/connecter-whatsapp', lien_support: 'https://c/support' },
    }]);
    expect(AIDE_EMAIL_PERIMEE_MS).toBeGreaterThan(AIDE_EMAIL_FENETRE_OUVERTE_MS);
  });

  it('🔴 l’appareil et le chemin de la dernière ouverture, de SON espace, partent avec l’e-mail et choisissent le film', async () => {
    const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) Chrome/143.0.0.0 Mobile', WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/143.0.0.0';
    const de = async (agent: string | null, coexistence: boolean, espace = T) => {
      const m = monter({ espaces: [espace], ouverture: { agent, coexistence } });
      await balayerAideParEmail(m.d);
      return [m.emis[0]?.valeurs[CLE_APPAREIL], m.emis[0]?.valeurs[CLE_VOIE]];
    };
    expect(await de(ANDROID, true)).toEqual([TELEPHONE, undefined]);
    expect(await de(WINDOWS, true)).toEqual([undefined, undefined]);
    expect(await de(ANDROID, false)).toEqual([TELEPHONE, SANS_APPLICATION]);
    expect(await de(null, false)).toEqual([undefined, SANS_APPLICATION]);
    expect(await de(ANDROID, false, T2)).toEqual([undefined, undefined]);
  });

  it('🔴 rien si un numéro est relié ; l’espace d’à côté est servi', async () => {
    const relie = monter({ espaces: [T, T2], relie: T });
    expect(await balayerAideParEmail(relie.d)).toBe(1);
    expect(relie.emis.map((e) => e.tenantId)).toEqual([T2]);
  });

  it('🔴 un seul des cinq par espace', async () => {
    const m = monter({ partie: true, cause: { action: 'numero.contact_perdu', ecran: null } });
    expect(await emettreAideParEmail(m.d, T)).toBe(false);
    expect(await balayerAideParEmail(m.d)).toBe(0);
    expect(m.emis).toEqual([]);
  });

  it('🔴 fini chez Meta sans retour : son texte, trois minutes après l’annonce, quelle que soit la cause d’avant', async () => {
    const m = monter({ espaces: [], finis: [{}], cause: { action: 'numero.fenetre_annulee', ecran: QR } });
    expect(await balayerAideParEmail(m.d)).toBe(1);
    expect(m.ages).toEqual([3 * 60_000]);
    expect(m.emis.map((e) => [e.cle, e.tenantId, e.occasion])).toEqual([['aide_connexion_finie', T, 'aide_connexion']]);
    // Le même espace rendu aussi par l'échec : un seul e-mail. Déjà parti ou relié : aucun.
    const deux = monter({ espaces: [T], finis: [{}] });
    expect(await balayerAideParEmail(deux.d)).toBe(1);
    for (const o of [{ partie: true }, { relie: T }]) expect(await balayerAideParEmail(monter({ espaces: [], finis: [{}], ...o }).d)).toBe(0);
  });

  it('🔴 rien chez le client d’une agence, ni tant que la fenêtre rouverte peut aboutir', async () => {
    for (const f of [{ marchand: true }, { rouverte: true }]) expect(await balayerAideParEmail(monter({ espaces: [], finis: [f] }).d)).toBe(0);
    // La fenêtre rouverte n'a rien rendu à son tour : le délai de l'échec la reprend, avec le texte de l'annonce.
    const m = monter({ espaces: [T], finis: [{ rouverte: true }] });
    await balayerAideParEmail(m.d);
    expect(m.emis.map((e) => e.cle)).toEqual(['aide_connexion_finie']);
  });

  it('un espace en panne n’arrête pas les autres', async () => {
    const m = monter({ espaces: [T, T2], panne: T });
    expect(await balayerAideParEmail(m.d)).toBe(1);
    expect(m.emis.map((e) => e.tenantId)).toEqual([T2]);
  });

  it('🔴 le worker le programme sans condition : l’aide WhatsApp éteinte ne l’éteint pas', () => {
    const worker = readFileSync(new URL('../src/worker.ts', import.meta.url), 'utf8');
    // Chaque minute : un délai de trois minutes relu toutes les cinq en ferait huit.
    expect(worker).toMatch(/\n {2}taches\.programmer\('aide-connexion-email', 60_000,/);
    // Relié par l'application pendant l'attente : « pas encore relié » serait faux.
    expect(worker).toMatch(/const numeroRelie = [^;]*comptesApplication\.parEspace\(t\)\)\?\.statut === 'relie';/);
  });
});

describe('l’encadré de notre assistant WhatsApp', () => {
  const NUMERO = '+33 6 12 34 56 78';
  const ecrit = (cle: string, langue: (typeof LANGUES)[number], valeurs: Record<string, string>) => {
    const m = modeleDe(cle)!;
    return rendre(m, texteDOrigine(m, langue).texte, { lien_numero: 'https://c/n', lien_support: 'https://c/s', espace: 'Atelier', ...valeurs }, langue);
  };

  it('🔴 le numéro relié part avec l’e-mail ; débranché ou illisible, l’e-mail part sans lui', async () => {
    const de = async (assistant: () => Promise<string | null>) => {
      const m = monter({ assistant });
      expect(await balayerAideParEmail(m.d)).toBe(1);
      return m.emis[0]!.valeurs;
    };
    expect((await de(async () => NUMERO))[CLE_ASSISTANT]).toBe(NUMERO);
    expect(await de(async () => null)).not.toHaveProperty(CLE_ASSISTANT);
    expect(await de(async () => { throw new Error('base injoignable'); })).not.toHaveProperty(CLE_ASSISTANT);
  });

  it('🔴 les cinq e-mails le montrent dans chaque langue, sous le bouton, le message déjà écrit', () => {
    for (const cle of CLES_AIDE_CONNEXION) for (const l of LANGUES) {
      const { html, text } = ecrit(cle, l, { [CLE_ASSISTANT]: NUMERO });
      const lien = `https://wa.me/33612345678?text=${encodeURIComponent(MOTS_ASSISTANT[l].message)}`;
      expect(html, `${cle} ${l}`).toContain(`>${NUMERO}</a>`);
      expect(html.indexOf('wa.me'), `${cle} ${l}`).toBeGreaterThan(html.indexOf('Bouton CTA'));
      expect(text, `${cle} ${l}`).toContain(`${MOTS_ASSISTANT[l].invite} ${NUMERO} (${lien})\n${MOTS_ASSISTANT[l].precision}`);
    }
  });

  it('🔴 sans numéro, aucun encadré ni phrase orpheline ; et aucun autre e-mail ne le porte', () => {
    for (const valeurs of [{}, { [CLE_ASSISTANT]: '' }] as Array<Record<string, string>>) {
      const { html, text } = ecrit('aide_connexion', 'fr', valeurs);
      expect(html + text).not.toContain('wa.me');
      expect(html + text).not.toContain(MOTS_ASSISTANT.fr.precision);
    }
    expect((CATALOGUE as readonly ModeleEmail[]).filter((m) => m.assistant).map((m) => m.cle).sort()).toEqual([...CLES_AIDE_CONNEXION].sort());
  });

  it('l’aperçu de /ops le montre, avec un numéro que personne ne porte', () => {
    expect(valeursExemple(modeleDe('aide_connexion')!)[CLE_ASSISTANT]).toBe(NUMERO_EXEMPLE);
    expect(valeursExemple(modeleDe('numero_libere')!)).not.toHaveProperty(CLE_ASSISTANT);
  });

  it('🔴 les mots sont ceux de la console, dans chaque langue', () => {
    const lire = (p: string) => readFileSync(new URL(`../web/${p}`, import.meta.url), 'utf8');
    const console = lire('components/AideParWhatsApp.tsx');
    const { fr, en } = MOTS_ASSISTANT;
    for (const [f, e, fin] of [[fr.invite, en.invite, ' '], [fr.precision, en.precision, ''], [fr.message, en.message, '']] as const) {
      expect(console).toContain(`t('${f}${fin}', '${e}${fin}')`);
      for (const l of LANGUES.filter((x) => x !== 'fr' && x !== 'en')) {
        const traduits = JSON.parse(lire(`lib/langues/${l}.json`)) as Record<string, string>;
        expect(Object.values(MOTS_ASSISTANT[l]), `${l} : ${e}`).toContain(traduits[`${e}${fin}`]?.trim());
      }
    }
  });
});
