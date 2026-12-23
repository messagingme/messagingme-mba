import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  AIDE_APRES_ECHEC_MS, AIDE_FENETRE_OUVERTE_MS, AIDE_PERIMEE_MS, balayerAides, cleAide, deposantDAide, ETATS_AIDE, LANGUES_AIDE, SOURCE_AIDE, TEXTES_AIDE,
  type AideEchue, type DepsBalayageAide, type EtatAide,
} from '../src/application/aide-connexion';
import type { ResultatPremier } from '../src/application/premier-message';
import { estDemandeArret } from '../src/crm/consentement';
import type { ContactUpsert } from '../src/crm/import';
import { numeroDAide, type EmbeddedSignupRouteDeps } from '../src/http/embedded-signup';
import { buildServer } from '../src/server';
import { signSession } from '../src/auth/token';
import type { EmailIdentity, UserAuthStore } from '../src/auth/store';
import { LANGUES } from '../web/lib/locale';
import { FakeQueue } from './fake-queue';
import { metaInscriptionInerte, signupInerte } from './routes-inertes';

/**
 * L'AIDE WHATSAPP À LA CONNEXION (plan validé le 2026-12-22) : le balayage et les routes, sur des faux. Ce que la base
 * fait vraiment (les deux délais, les CHECK) : `tests/integration/aide-connexion.integration.test.ts`, en CI.
 */
const T = 'aaaaaaaa-0000-4000-8000-000000000001';
const T2 = 'aaaaaaaa-0000-4000-8000-000000000002';
const AIDE = 'bbbbbbbb-0000-4000-8000-000000000009';
const MAINTENANT = new Date('2026-12-23T10:00:00Z');

const aide = (o: Partial<AideEchue> = {}): AideEchue => ({
  tenantId: T, espace: 'Boutique', waId: '33612345678', langue: 'fr', depuis: new Date(MAINTENANT.getTime() - AIDE_APRES_ECHEC_MS),
  etape: 'numero.fenetre_annulee', ecran: 'QR', agent: null, coexistence: true, dejaEnFile: false, dejaAide: false, ...o,
});

function monter(o: {
  echues?: AideEchue[]; issues?: Array<{ tenantId: string; partie: boolean; issue: string }>; duJour?: number; parJour?: number;
  relie?: boolean; porte?: ResultatPremier; emailEnPanne?: string;
} = {}) {
  const gestes: string[] = [];
  const etats: Array<[string, EtatAide, string | null]> = [];
  const demandes: unknown[] = [];
  const bornes: unknown[] = [];
  const d: DepsBalayageAide = {
    aides: {
      echues: async (...b) => { bornes.push(b); return o.echues ?? []; },
      issues: async () => o.issues ?? [],
      marquer: async (t, etat, motif) => { gestes.push(`etat:${etat}`); etats.push([t, etat, motif]); },
      comptees: async () => o.duJour ?? 0,
    },
    espaceAide: AIDE, parJour: o.parJour ?? 5, maintenant: () => MAINTENANT,
    numeroRelie: async () => o.relie === true,
    deposerFiche: async (a) => { gestes.push(`fiche:${a.waId}`); },
    ecrirePremier: async (m) => {
      gestes.push('message'); demandes.push(m);
      return o.porte ?? { ok: true, id: 'l1', prevuLe: MAINTENANT, dejaEnFile: false };
    },
    parEmail: async (t) => { if (o.emailEnPanne === t) throw new Error('file indisponible'); gestes.push('email'); },
  };
  return { d, gestes, etats, demandes, bornes };
}

describe('balayerAides', () => {
  it('🔴 deux minutes après un échec dit, un quart d’heure après une fenêtre sans nouvelle', async () => {
    const m = monter();
    await balayerAides(m.d);
    expect(m.bornes).toEqual([[AIDE, 2 * 60_000, 15 * 60_000]]);
    expect([AIDE_APRES_ECHEC_MS, AIDE_FENETRE_OUVERTE_MS]).toEqual([2 * 60_000, 15 * 60_000]);
  });

  it('🔴 sans numéro relié : la fiche, puis LE message, depuis l’espace d’aide, une clé par espace aidé ; aucun e-mail', async () => {
    const m = monter({ echues: [aide({ langue: 'it' })] });
    expect(await balayerAides(m.d)).toBe(1);
    expect(m.gestes).toEqual(['fiche:33612345678', 'message', 'etat:en_file']);
    expect(m.demandes).toEqual([{
      tenantId: AIDE, cle: cleAide(T), telephone: '33612345678', texte: TEXTES_AIDE.it, origine: 'aide_connexion', reference: T,
      consentement: { mode: 'aide_connexion' },
    }]);
  });

  it('🔴 le numéro s’est relié entre-temps : rien ne part ; une journée après, l’e-mail à la place du message', async () => {
    const relie = monter({ echues: [aide()], relie: true });
    await balayerAides(relie.d);
    expect(relie.gestes).toEqual(['etat:reliee']);
    const tard = monter({ echues: [aide({ depuis: new Date(MAINTENANT.getTime() - AIDE_PERIMEE_MS - 1) })] });
    await balayerAides(tard.d);
    expect(tard.gestes).toEqual(['email', 'etat:par_email']);
    expect(tard.etats[0]![2]).toBe('perimee');
  });

  it('🔴 WhatsApp ne peut pas : l’e-mail part à la place, l’état écrit APRÈS lui avec le motif', async () => {
    const gele = monter({ echues: [aide()], porte: { ok: false, refus: 'gele' } });
    await balayerAides(gele.d);
    expect(gele.gestes).toEqual(['fiche:33612345678', 'message', 'email', 'etat:par_email']);
    expect(gele.etats).toEqual([[T, 'par_email', 'gele']]);
    const deja = monter({ echues: [aide({ dejaAide: true })] });
    await balayerAides(deja.d);
    expect(deja.gestes).toEqual(['email', 'etat:par_email']);
    expect(deja.etats[0]![2]).toBe('deja_aide');
  });

  it('🔴 seulement qui garde l’application WhatsApp Business : par une autre voie, l’e-mail, et tout de suite', async () => {
    const m = monter({ echues: [aide({ coexistence: false }), aide({ tenantId: T2, waId: '33612345679' })] });
    await balayerAides(m.d);
    expect(m.etats).toEqual([[T, 'par_email', 'hors_coexistence'], [T2, 'en_file', null]]);
    expect(m.gestes.filter((g) => g === 'email')).toHaveLength(1);
  });

  it('🔴 le même numéro laissé dans deux espaces ne reçoit qu’UN message, même dans une seule passe', async () => {
    const m = monter({ echues: [aide(), aide({ tenantId: T2 })] });
    await balayerAides(m.d);
    expect(m.gestes.filter((g) => g === 'message')).toHaveLength(1);
    expect(m.etats).toEqual([[T, 'en_file', null], [T2, 'par_email', 'deja_aide']]);
  });

  it('🔴 le plafond du jour compte ceux de la passe elle-même ; une aide déjà en file n’en prend pas une seconde place', async () => {
    const m = monter({ echues: [aide(), aide({ tenantId: T2, waId: '33612345679' })], duJour: 4 });
    await balayerAides(m.d);
    expect(m.etats).toEqual([[T, 'en_file', null], [T2, 'par_email', 'plafond']]);
    const reprise = monter({ echues: [aide({ dejaEnFile: true })], duJour: 5, porte: { ok: true, id: 'l1', prevuLe: MAINTENANT, dejaEnFile: true } });
    await balayerAides(reprise.d);
    expect(reprise.etats).toEqual([[T, 'en_file', null]]);
  });

  it('🔴 l’issue du message : parti, refusé (l’e-mail prend la suite), incertain (peut-être arrivé, donc pas d’e-mail en plus)', async () => {
    const m = monter({ issues: [
      { tenantId: T, partie: true, issue: 'envoye' }, { tenantId: T2, partie: false, issue: 'refuse_whatsapp' },
      { tenantId: AIDE, partie: false, issue: 'envoi_incertain' },
    ] });
    await balayerAides(m.d);
    expect(m.etats).toEqual([[T, 'envoyee', null], [T2, 'par_email', 'refuse_whatsapp'], [AIDE, 'envoyee', 'envoi_incertain']]);
    expect(m.gestes.filter((g) => g === 'email')).toHaveLength(1);
  });

  it('🔴 une aide en échec garde son état, que la passe suivante reprend, et n’arrête pas les autres', async () => {
    const m = monter({ echues: [aide({ dejaAide: true }), aide({ tenantId: T2, waId: '33612345679' })], emailEnPanne: T });
    expect(await balayerAides(m.d)).toBe(1);
    expect(m.etats).toEqual([[T2, 'en_file', null]]);
  });
});

describe('ce que l’aide écrit', () => {
  const sql = readFileSync(new URL('../db/migrations/0370_aide_connexion_whatsapp.sql', import.meta.url), 'utf8');
  const liste = (colonne: string) => [...new RegExp(`check \\(${colonne} in \\(([^)]*)\\)\\)`).exec(sql)![1]!.matchAll(/'([a-z_]+)'/g)].map((x) => x[1]);

  it('🔴 les états et les langues sont ceux de la migration, et les langues celles de la console', () => {
    expect(liste('etat')).toEqual([...ETATS_AIDE]);
    expect(liste('langue')).toEqual([...LANGUES_AIDE]);
    expect([...LANGUES_AIDE].sort()).toEqual([...LANGUES].sort());
  });

  it('🔴 chaque texte dit qui écrit, que c’est une IA, et un STOP que la réception reconnaît', () => {
    for (const [langue, texte] of Object.entries(TEXTES_AIDE)) {
      expect(texte, langue).toContain('Messaging Me');
      expect(texte, langue).toMatch(/\b(IA|AI|KI)\b|yapay zekâ/);
      expect(texte, langue).toContain('STOP');
      expect(texte, langue).not.toMatch(/[—–]/);
    }
    expect(estDemandeArret('STOP')).toBe(true);
  });

  it('la fiche porte ce que l’agent doit savoir, sans champ vide, puis l’accord et sa source', async () => {
    const fiches: ContactUpsert[] = [];
    const accords: unknown[] = [];
    const deposer = deposantDAide({
      upsertByPhoneReturningId: async (c) => { fiches.push(c); return { id: 'c1' }; },
      ecrireConsentementParId: async (...a) => { accords.push(a); return 'change'; },
    }, async () => {}, AIDE);
    await deposer(aide({ agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', ecran: null }));
    expect(fiches[0]).toMatchObject({ tenantId: AIDE, phoneE164: '+33612345678', optInStatus: 'unknown' });
    expect(fiches[0]!.fields).toEqual({
      aide_espace: 'Boutique', aide_langue: 'fr', aide_etape: 'numero.fenetre_annulee', aide_appareil: expect.any(String),
    });
    expect(accords).toEqual([[AIDE, 'c1', 'opted_in', SOURCE_AIDE]]);
  });

  it('🔴 le numéro exige son indicatif : un numéro local ne se devine pas', () => {
    expect(numeroDAide('+33 6 12 34 56 78')).toBe('33612345678');
    expect(numeroDAide('0044 7400 123456')).toBe('447400123456');
    // Un mobile espagnol sans indicatif se lirait comme un mobile français.
    for (const n of ['612 345 678', '06 12 34 56 78', '+33 6 12', 'bonjour', '+']) expect(numeroDAide(n), n).toBeNull();
  });
});

describe('POST /tenants/:tenantId/embedded-signup/aide', () => {
  const SECRET = 'a'.repeat(32);
  const jetons: Record<string, string> = {};
  beforeAll(async () => {
    for (const role of ['admin', 'agent'] as const) jetons[role] = await signSession({ userId: 'u1', tenantId: T, role }, SECRET);
  });
  const leve = async (): Promise<never> => { throw new Error('non attendu dans ce test'); };
  function serveur(aideWhatsApp: 'eteinte' | 'proposee' | 'donnee' | 'en_panne') {
    const ecrits: unknown[] = [];
    const users: UserAuthStore = { findIdentity: async (): Promise<EmailIdentity | null> => null };
    const embeddedSignup: EmbeddedSignupRouteDeps = {
      ...signupInerte, configId: 'cfg-123', appId: 'app-1', graphVersion: 'v25.0',
      verrous: { prendre: leve, relacher: async () => {} },
      meta: { ...metaInscriptionInerte, exchangeCode: leve, verifyWaba: leve, getPhone: leve, subscribeApp: leve, register: leve },
      inscriptions: { linkTenant: leve, lierCompteSansNumero: leve },
      saveCredentials: leve, fournisseurDeLEspace: async () => null, offrirCredit: leve, numeroDuTenant: leve, etatNumero: leve,
      demanderCode: leve, verifierCode: leve, enregistrerNumero: leve, sauverPin: leve, delierNumero: leve, relierNumero: leve,
      aideWhatsApp: aideWhatsApp === 'eteinte' ? null : {
        proposee: async () => { if (aideWhatsApp === 'en_panne') throw new Error('base indisponible'); return aideWhatsApp === 'proposee'; },
        laisser: async (...a) => { ecrits.push(['laisser', ...a]); },
        retirer: async (...a) => { ecrits.push(['retirer', ...a]); },
      },
    };
    const server = buildServer({ queue: new FakeQueue(), auth: { users, secret: SECRET }, embeddedSignup });
    const poster = (corps: unknown, role = 'admin') => server.inject({
      method: 'POST', url: `/tenants/${T}/embedded-signup/aide`,
      headers: { authorization: `Bearer ${jetons[role]}`, 'content-type': 'application/json' }, payload: JSON.stringify(corps),
    });
    const proposee = async () => (await server.inject({
      method: 'GET', url: `/tenants/${T}/embedded-signup/config`, headers: { authorization: `Bearer ${jetons.admin}` },
    })).json().aideWhatsApp as unknown;
    return { poster, proposee, ecrits };
  }

  it('🔴 le numéro s’écrit en chiffres avec la langue de la console ; vide, il se retire', async () => {
    const s = serveur('proposee');
    expect((await s.poster({ numero: ' +33 6 12 34 56 78 ', langue: 'tr' })).statusCode).toBe(204);
    expect((await s.poster({ numero: '', langue: 'fr' })).statusCode).toBe(204);
    expect(s.ecrits).toEqual([['laisser', T, '33612345678', 'tr'], ['retirer', T]]);
  });

  it('🔴 un écran en anglais n’est qu’un repli : le pays du numéro donne la langue du message ; un choix tient', async () => {
    const s = serveur('proposee');
    const langue = async (numero: string, ecran: string) => { await s.poster({ numero, langue: ecran }); return (s.ecrits.at(-1) as unknown[])[3]; };
    expect(await langue('+49 1512 3456789', 'en')).toBe('de');
    expect(await langue('+34 612 34 56 78', 'en')).toBe('es');
    expect(await langue('+49 1512 3456789', 'it')).toBe('it');
    // Le Royaume-Uni, et la Suisse aux langues qui se discutent : l'anglais reste.
    expect(await langue('+44 7400 123456', 'en')).toBe('en');
    expect(await langue('+41 78 123 45 67', 'en')).toBe('en');
  });

  it('🔴 sans indicatif, langue inconnue ou champ de trop : 400, rien d’écrit ; un agent : 403', async () => {
    const s = serveur('proposee');
    for (const corps of [{ numero: '0612345678', langue: 'fr' }, { numero: '+33612345678', langue: 'nl' }, { numero: '+33612345678', langue: 'fr', x: 1 }, {}]) {
      expect((await s.poster(corps)).statusCode).toBe(400);
    }
    expect((await s.poster({ numero: '+33612345678', langue: 'fr' }, 'agent')).statusCode).toBe(403);
    expect(s.ecrits).toEqual([]);
  });

  it('🔴 éteinte : la page ne demande rien et la route rend 503 ; illisible, la connexion se passe du champ', async () => {
    const s = serveur('eteinte');
    expect(await s.proposee()).toBe(false);
    expect((await s.poster({ numero: '+33612345678', langue: 'fr' })).statusCode).toBe(503);
    expect(await serveur('proposee').proposee()).toBe(true);
    expect(await serveur('donnee').proposee()).toBe(false);
    expect(await serveur('en_panne').proposee()).toBe(false);
  });
});

describe('le câblage', () => {
  const lire = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  it('🔴 l’API n’écrit jamais en premier ; seul le balayage du worker nomme l’espace d’aide, et l’e-mail se tait quand WhatsApp tient l’aide', () => {
    expect(lire('index.ts')).toContain('    espaceAide: null,\n  } satisfies DepsPremierMessage;');
    expect(lire('worker.ts')).toContain('TIENT_L_AIDE.has(etat)');
    expect(lire('worker.ts').match(/enfilerPremierMessage\(/g)).toHaveLength(1);
    // L'assistant passe la main : Julien est prévenu sur Telegram, pour ce seul espace.
    expect(lire('worker.ts')).toContain('if (bascule && t === espaceAide) alert(');
    // La recherche de l'agent passe par le même magasin en production et au bac à sable (`src/aide/pour-l-agent.ts`).
    expect(lire('worker.ts')).toContain('connaissance: connaissanceDesAgents,');
    expect(lire('index.ts')).toContain('connaissance: connaissanceDesAgents,');
  });
});
