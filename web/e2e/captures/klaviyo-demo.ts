import type { Page } from '@playwright/test';
import { CONTACTS_DEMO, REGLAGES_DEMO, SESSION_DEMO, TAGS_DEMO, type Locale } from './donnees-demo';

/**
 * L'ESPACE DE DÉMONSTRATION DES TROIS FICHES KLAVIYO (« Envoyer un WhatsApp depuis un flow Klaviyo », « Cibler un segment
 * Klaviyo », « Envoyer les événements WhatsApp à Klaviyo ») : la carte de Tools > Intégrations dans ses états
 * (`web/lib/api-klaviyo.ts`), la page Scénario > Automation > Klaviyo et le volet Klaviyo des filtres des contacts, devant
 * un serveur simulé. Segments, comptes et dates sont inventés ; rien n'est branché ni envoyé, et les clés montrées aussi.
 */

/** La phrase que le serveur fait cocher, mot pour mot (`TEXTE_ATTESTATION_KLAVIYO`, `src/klaviyo/synchro.ts`). */
export const ATTESTATION_KLAVIYO = {
  fr: 'J’atteste que les profils des segments Klaviyo que je suis ont accepté de recevoir mes messages WhatsApp, offres comprises, et j’en assume la responsabilité.',
  en: 'I confirm that the profiles in the Klaviyo segments I follow have agreed to receive my WhatsApp messages, offers included, and I take responsibility for it.',
} as const;

/** Une clé privée inventée (celles de Klaviyo commencent par `pk_`) ; le champ la masque. */
export const CLE_PRIVEE_DEMO = 'pk_demo_cle_privee_inventee';

const LU_LE = '2026-12-05T06:00:00.000Z';
const NOMS = {
  fr: { paniers: 'Paniers abandonnés', fideles: 'Clients fidèles', nouveaux: 'Nouveaux inscrits' },
  en: { paniers: 'Abandoned carts', fideles: 'Repeat customers', nouveaux: 'New subscribers' },
} as const;

const segment = (segmentId: string, nom: string, o: Record<string, unknown> = {}) => ({
  segmentId, nom, suivi: false, absent: false, luLe: null, partiel: false, membres: 0, fiches: 0, sansMobile: 0, horsLimite: 0, ...o,
});

/** Quatre segments du compte Klaviyo : deux suivis et lus ce matin, deux pas encore suivis. */
function segmentsDemo(locale: Locale) {
  const n = NOMS[locale];
  return [
    segment('Rk7P2a', n.paniers, { suivi: true, luLe: LU_LE, membres: 412, fiches: 386, sansMobile: 26 }),
    segment('Ux4LmQ', n.fideles, { suivi: true, luLe: LU_LE, membres: 1240, fiches: 1198, sansMobile: 42 }),
    segment('Hc9TzB', n.nouveaux),
    segment('Wq3VdN', 'VIP'),
  ];
}

/** La remontée des événements, annoncée par l'API et éteinte : c'est son état au branchement. */
const SIGNAUX_ETEINTS = { actifs: false, resume: false, refus: null, envoyes: 0, envoyesLe: null, sansProfil: 0, sansProfilLe: null };

/** Klaviyo pas encore branché : le champ de la clé privée et la case d'attestation. */
export const NON_BRANCHE = {
  branchee: false, etat: null, brancheeLe: null, attestation: null, texteAttestation: ATTESTATION_KLAVIYO,
  synchro: { synchroLe: null, enCours: false, refus: null, profilsLus: 0, fichesCreees: 0 }, segments: [], segmentsMax: 20,
};

/** Klaviyo branché depuis quatre jours, ses segments lus ce matin ; `o` remplace ce que l'étape montre (`signaux`). */
export function branche(locale: Locale, o: Record<string, unknown> = {}) {
  return {
    branchee: true, etat: 'branchee', brancheeLe: '2026-12-01T09:00:00.000Z',
    attestation: { texte: ATTESTATION_KLAVIYO[locale], email: SESSION_DEMO.email, le: '2026-12-01T09:00:00.000Z' },
    texteAttestation: ATTESTATION_KLAVIYO,
    synchro: { synchroLe: LU_LE, enCours: false, refus: null, profilsLus: 1652, fichesCreees: 1584 },
    segments: segmentsDemo(locale), segmentsMax: 20, signaux: SIGNAUX_ETEINTS, ...o,
  };
}

/** Le modèle de la relance du panier, à deux variables : le prénom, puis le lien du panier. */
export const MODELE_PANIER_ID = '1184203719552847';
const MODELE_PANIER = {
  fr: { name: 'relance_panier', body: 'Bonjour {{1}}, votre panier vous attend : {{2}}' },
  en: { name: 'abandoned_cart', body: 'Hello {{1}}, your cart is waiting for you: {{2}}' },
} as const;
const SCENARIO = { fr: 'Bienvenue', en: 'Welcome' } as const;

/**
 * Les réponses de l'API pour les trois fiches : la carte Klaviyo dans l'état que rend `etat()` (lu aussi par la barre et
 * par le volet Klaviyo des filtres), la page Automation Klaviyo (un modèle, un scénario, la clé d'envoi créée), la liste
 * des contacts, et les cartes voisines de Tools > Intégrations, rien de branché. Posées AVANT `communs`.
 */
export async function simulerKlaviyo(page: Page, locale: Locale, etat: () => unknown): Promise<void> {
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const chemin = new URL(req.url()).pathname;
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (chemin.endsWith('/integrations/klaviyo') || chemin.endsWith('/contacts/segments/segments-klaviyo')) return json(etat());
    if (chemin.endsWith('/integrations/calendly')) return json({ disponible: true, comptes: [] });
    if (chemin.endsWith('/integrations/google-sheets')) return json({ disponible: true, connexion: null, sheets: [], selecteur: null });
    if (chemin.endsWith('/integrations/shopify')) {
      return json({ boutique: null, compteurs: {}, paniers: { relances: {}, fermesATemps: 0, enAttente: 0 }, pageApps: null, lignes: [] });
    }
    if (chemin.endsWith('/integrations/batch')) return json({ branche: false });
    if (chemin.endsWith('/settings/agents-peuvent-prendre')) return json({ actif: false });
    if (chemin.endsWith('/settings')) return json({ ...REGLAGES_DEMO, hubspotPortalConnecte: false, hubspotChoixValideLe: null });
    if (chemin.endsWith('/account-status')) return json({ hasNumber: true, hubspotPortal: { connected: false } });
    if (chemin.endsWith('/templates')) {
      return json({ templates: [{
        id: MODELE_PANIER_ID, ...MODELE_PANIER[locale], status: 'APPROVED', category: 'MARKETING', language: locale,
        headerFormat: null, isCarousel: false,
      }] });
    }
    if (chemin.endsWith('/workflows')) {
      return json({ workflows: [{
        id: 'wf-bienvenue', name: SCENARIO[locale], code: 'scn_bienvenue', publishedAt: '2026-12-01T10:00:00.000Z',
        campaignEligible: true, canalOuverture: 'whatsapp',
      }] });
    }
    if (chemin.endsWith('/api-keys')) {
      return req.method() === 'POST'
        ? json({ id: 'k-klaviyo', key: 'mba_demo_cle_inventee', name: 'Klaviyo', scopes: ['sends:create'] }, 201)
        : json({ keys: [] });
    }
    if (chemin.endsWith('/automations')) return json({ automations: [] });
    if (chemin.endsWith('/contacts/segments-enregistres')) return json({ segments: [] });
    if (chemin.endsWith('/contacts/segments')) return json({ boutique: null, activiteCompleteDepuis: '2026-11-03', segmentsKlaviyo: true });
    if (chemin.endsWith('/contacts/blocked')) return json({ contacts: [] });
    if (chemin.endsWith('/contacts') && req.method() === 'GET') return json({ contacts: CONTACTS_DEMO, total: 1284 });
    if (chemin.endsWith('/conversations/todo-count')) return json({ count: 0 });
    if (chemin.endsWith('/user-fields')) return json({ fields: [] });
    if (chemin.endsWith('/tags')) return json({ tags: TAGS_DEMO });
    return json({});
  });
}
