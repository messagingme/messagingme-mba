import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  AIDE_EMAIL_APRES_MS, AIDE_EMAIL_FENETRE_OUVERTE_MS, AIDE_EMAIL_PERIMEE_MS, balayerAideParEmail, cleAideConnexion, CLES_AIDE_CONNEXION, emettreAideParEmail,
  type CauseEchec, type DepsBalayageEmail,
} from '../src/emails-produit/aide-connexion';
import { AIDE_APRES_ECHEC_MS, AIDE_FENETRE_OUVERTE_MS } from '../src/application/aide-connexion';
import { modeleDe } from '../src/emails-produit/catalogue';
import { CLE_APPAREIL, CLE_VOIE, SANS_APPLICATION, TELEPHONE } from '../src/emails-produit/films';
import type { Emission } from '../src/emails-produit/emission';

/**
 * L'E-MAIL D'AIDE À LA CONNEXION, AU TEXTE DE L'ÉCHEC (2026-12-22), sur des faux. Ce que la base choisit (les deux délais, la
 * dernière étape, un seul par espace) : `tests/integration/aide-connexion-email.integration.test.ts`, en CI.
 */
const T = 'aaaaaaaa-0000-4000-8000-000000000001';
const T2 = 'aaaaaaaa-0000-4000-8000-000000000002';
const QR = 'WHATSAPP_BUSINESS_APP_ONBOARDING_QR_CODE';

function monter(o: { espaces?: string[]; cause?: CauseEchec | null; partie?: boolean; relie?: string; whatsapp?: string; panne?: string; ouverture?: { agent: string | null; coexistence: boolean } } = {}) {
  const emis: Emission[] = [];
  const bornes: number[][] = [];
  const d: DepsBalayageEmail = {
    echecs: {
      aAider: async (...b) => { bornes.push(b); return o.espaces ?? [T]; },
      cause: async (t) => { if (o.panne === t) throw new Error('base injoignable'); return o.cause ?? null; },
      derniereOuverture: async (t) => (t === T ? o.ouverture ?? null : null),
      dejaPartie: async () => o.partie === true,
    },
    emettre: async (e) => { emis.push(e); return { destinataires: 1, reserves: 1 }; },
    pages: { numero: 'https://c/connecter-whatsapp', support: 'https://c/support' },
    numeroRelie: async (t) => o.relie === t,
    parWhatsApp: async (t) => o.whatsapp === t,
  };
  return { d, emis, bornes };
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

  it('les quatre sont au catalogue, de service : ils partent aussi à qui s’est désinscrit', () => {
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
    // WhatsApp a le temps de prendre l'aide avant l'e-mail.
    expect(AIDE_EMAIL_APRES_MS).toBeGreaterThan(AIDE_APRES_ECHEC_MS);
    expect(AIDE_EMAIL_FENETRE_OUVERTE_MS).toBeGreaterThan(AIDE_FENETRE_OUVERTE_MS);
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

  it('🔴 rien si un numéro est relié, ni si WhatsApp tient l’aide ; l’espace d’à côté est servi', async () => {
    const relie = monter({ espaces: [T, T2], relie: T });
    expect(await balayerAideParEmail(relie.d)).toBe(1);
    expect(relie.emis.map((e) => e.tenantId)).toEqual([T2]);
    const tenu = monter({ espaces: [T, T2], whatsapp: T });
    await balayerAideParEmail(tenu.d);
    expect(tenu.emis.map((e) => e.tenantId)).toEqual([T2]);
  });

  it('🔴 un seul des quatre par espace, même demandé par l’aide WhatsApp qui n’a pas pu partir', async () => {
    const m = monter({ partie: true, cause: { action: 'numero.contact_perdu', ecran: null } });
    expect(await emettreAideParEmail(m.d, T)).toBe(false);
    expect(await balayerAideParEmail(m.d)).toBe(0);
    expect(m.emis).toEqual([]);
  });

  it('un espace en panne n’arrête pas les autres', async () => {
    const m = monter({ espaces: [T, T2], panne: T });
    expect(await balayerAideParEmail(m.d)).toBe(1);
    expect(m.emis.map((e) => e.tenantId)).toEqual([T2]);
  });

  it('🔴 le worker le programme hors de l’aide WhatsApp, éteinte sans son espace', () => {
    const worker = readFileSync(new URL('../src/worker.ts', import.meta.url), 'utf8');
    // Chaque minute : un délai de trois minutes relu toutes les cinq en ferait huit.
    const email = worker.indexOf("taches.programmer('aide-connexion-email', 60_000,");
    expect(email).toBeGreaterThan(0);
    expect(email).toBeLessThan(worker.indexOf('if (espaceAide !== null && !dryRun) {'));
    // Relié par l'application pendant l'attente : « pas encore relié » serait faux.
    expect(worker).toMatch(/const numeroRelie = [^;]*comptesApplication\.parEspace\(t\)\)\?\.statut === 'relie';/);
  });
});
