import { describe, it, expect } from 'vitest';
import {
  FILE_SIGNAUX_KLAVIYO, KLAVIYO_FENETRE_FLOWS_MS, KlaviyoEvenementError, URL_EVENEMENTS_KLAVIYO, pousserEvenementKlaviyo, versKlaviyo,
  type CorpsEvenementKlaviyo,
} from '../src/signaux/klaviyo';
import { versBatch } from '../src/signaux/batch';
import { REVISION_KLAVIYO } from '../src/klaviyo/client';
import { BASE_QUEUES } from '../src/queue/names';
import {
  CHAMPS_EVENEMENT, CHAMP_ID_EVENEMENT, MORCEAUX_RESUME, NOMS_EVENEMENTS, type AnalyseDuSignal, type ContenuSignal, type SignalComplet,
} from '../src/signaux/types';
import type { HttpResponse, HttpTransport } from '../src/meta/http';

/**
 * L'ADAPTATEUR KLAVIYO (lot C, plan `docs/superpowers/plans/2026-12-04-klaviyo-lot-c-signaux.md`) : la traduction en corps de
 * Create Event (pure) et le client. Ce qu'il porte d'invisible : 🔴 jamais un identifiant dont Klaviyo ferait un profil, le
 * résumé seulement coché, et les mêmes champs que Batch (la documentation publique promet les mêmes pour tout outil).
 */

const LE = '2026-12-04T10:00:00.000Z';
const C = '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b';
const C2 = '7a2d3c4b-5e6f-4a71-9b8c-0d1e2f3a4b5c';
const S = 'd4e5f6a7-b8c9-4d0e-9f1a-2b3c4d5e6f70';
const ID = 'a'.repeat(32);
const PROFIL = '01JABCDEF0123456789XYZ0001';
const PROFILS = new Map([[C, PROFIL]]);

function signal(contenu: ContenuSignal, over: { contactId?: string; id?: string; le?: string } = {}): SignalComplet {
  return {
    id: over.id ?? ID,
    le: over.le ?? LE,
    contact: {
      contactId: over.contactId ?? C, telephone: '+33611111111', nom: 'Claire', externalId: 'crm-7781', optOutWhatsapp: false,
      optOutRcs: false, derniereAnalyse: null,
    },
    contenu,
  };
}
const livre: ContenuSignal = { nom: 'em_message_delivered', canal: 'whatsapp', origine: 'api', sendId: S };
const analyse = (over: Partial<AnalyseDuSignal> = {}): ContenuSignal => ({
  nom: 'em_conversation_analyzed',
  analyse: {
    intent: 'sav', sentiment: 'positif', satisfaction: 8, urgence: 2, resolved: true, topic: 'livraison',
    actionSuggestion: 'aucune', handledBy: 'humain', exchangesCount: 6, summary: 'Le client demande où en est sa livraison.', ...over,
  },
});
/** Un signal de chaque type, chaque champ rempli. */
const PLEINS: ContenuSignal[] = [
  { nom: 'em_message_delivered', canal: 'rcs', origine: 'campagne', sendId: S },
  { nom: 'em_message_read', canal: 'whatsapp', origine: 'api', sendId: S },
  { nom: 'em_message_failed', canal: 'whatsapp', origine: 'api', sendId: S, motif: '131026 Message undeliverable', codeMeta: 131026 },
  { nom: 'em_replied', canal: 'whatsapp', bouton: 'Oui' },
  { nom: 'em_link_clicked', lien: 'ab12cd34ef56', template: 'promo', destination: 'https://client.fr/promo' },
  { nom: 'em_opted_out', canal: 'whatsapp', source: 'whatsapp_stop' },
  analyse({ summary: 'x'.repeat(700) }),
  { nom: 'em_risk_changed', niveau: 'eleve', ancienNiveau: 'moyen', score: 70, raisons: ['silence_60j', 'sans_reponse', 'non_lu'] },
];
const seul = (r: ReturnType<typeof versKlaviyo>): CorpsEvenementKlaviyo => {
  expect(r.evenements).toHaveLength(1);
  return r.evenements[0]!;
};

describe('versKlaviyo : la traduction du dictionnaire (fonction PURE)', () => {
  it('la file est déclarée, et chaque type du dictionnaire est couvert par ces tests', () => {
    expect(BASE_QUEUES).toContain(FILE_SIGNAUX_KLAVIYO);
    expect(PLEINS.map((c) => c.nom).sort()).toEqual([...NOMS_EVENEMENTS].sort());
  });

  it('🔴 un signal devient UN événement sur le profil connu de sa fiche, désigné par son seul id', () => {
    expect(versKlaviyo([signal(livre)], PROFILS, { resume: false })).toEqual({
      sansProfil: 0,
      evenements: [{
        data: {
          type: 'event',
          attributes: {
            properties: { em_event_id: ID, canal: 'whatsapp', origine: 'api', send_id: S },
            time: LE,
            unique_id: ID,
            metric: { data: { type: 'metric', attributes: { name: 'em_message_delivered' } } },
            profile: { data: { type: 'profile', id: PROFIL, attributes: {} } },
          },
        },
      }],
    });
  });

  it('🔴 JAMAIS un identifiant dont Klaviyo ferait un profil : ni e-mail, ni téléphone, ni identifiant externe, sur aucun type', () => {
    for (const c of PLEINS) {
      const e = seul(versKlaviyo([signal(c)], PROFILS, { resume: true }));
      expect(e.data.attributes.profile, c.nom).toEqual({ data: { type: 'profile', id: PROFIL, attributes: {} } });
      const texte = JSON.stringify(e);
      for (const interdit of ['email', 'phone_number', 'external_id', 'anonymous_id', '+33611111111', 'crm-7781', 'Claire']) {
        expect(texte, `${c.nom} : ${interdit}`).not.toContain(interdit);
      }
    }
  });

  it('🔴 une fiche sans profil Klaviyo connu n’est pas poussée : son signal est COMPTÉ', () => {
    const r = versKlaviyo([signal(livre, { contactId: C2, id: 'b'.repeat(32) }), signal(livre), signal(livre, { contactId: C2, id: 'c'.repeat(32) })], PROFILS, { resume: false });
    expect(r.sansProfil).toBe(2);
    expect(r.evenements.map((e) => e.data.attributes.profile.data.id)).toEqual([PROFIL]);
  });

  it('un même em_event_id ne part qu’une fois par job ; deux signaux distincts d’une fiche partent tous les deux, dans l’ordre', () => {
    const r = versKlaviyo([signal(livre), signal(livre), signal({ nom: 'em_replied', canal: 'whatsapp', bouton: null }, { id: 'b'.repeat(32) })], PROFILS, { resume: false });
    expect(r.evenements.map((e) => e.data.attributes.unique_id)).toEqual([ID, 'b'.repeat(32)]);
  });

  it('🔴 le résumé (des propos du client) ne part QUE coché, entier, en morceaux recollables de 300 au plus', () => {
    const long = `${'a'.repeat(300)}${'b'.repeat(300)}${'c'.repeat(200)}`;
    const sans = seul(versKlaviyo([signal(analyse({ summary: long }))], PROFILS, { resume: false })).data.attributes.properties;
    for (const m of MORCEAUX_RESUME) expect(sans).not.toHaveProperty(m);
    const avec = seul(versKlaviyo([signal(analyse({ summary: long }))], PROFILS, { resume: true })).data.attributes.properties;
    expect(MORCEAUX_RESUME.map((m) => avec[m]).join('')).toBe(long);
    for (const m of MORCEAUX_RESUME) expect(String(avec[m]).length).toBeLessThanOrEqual(300);
  });

  it('🔴 un événement antérieur à `flowsDepuis` part en backfill (enregistré, sans déclencher de flow) ; un récent, non', () => {
    const depuis = new Date(Date.parse(LE) - 1000).toISOString();
    const vieux = seul(versKlaviyo([signal(livre, { le: new Date(Date.parse(LE) - 2000).toISOString() })], PROFILS, { resume: false, flowsDepuis: depuis }));
    expect(vieux.data.attributes.backfill).toBe(true);
    const recent = seul(versKlaviyo([signal(livre)], PROFILS, { resume: false, flowsDepuis: depuis }));
    expect(recent.data.attributes).not.toHaveProperty('backfill');
    expect(KLAVIYO_FENETRE_FLOWS_MS).toBe(24 * 60 * 60_000);
  });

  it('🔴 les propriétés sont EXACTEMENT les champs que reçoit Batch, pour chaque type, résumé coché ou non', () => {
    for (const c of PLEINS) {
      for (const resume of [false, true]) {
        const k = seul(versKlaviyo([signal(c)], PROFILS, { resume })).data.attributes.properties;
        const b = versBatch([signal(c)], { resume }).requetes[0]![0]!.events![0]!.attributes;
        expect(k, `${c.nom} ${resume}`).toEqual(b);
      }
      // Coché, et chaque champ rempli : exactement ceux du dictionnaire, plus em_event_id.
      const k = seul(versKlaviyo([signal(c)], PROFILS, { resume: true })).data.attributes.properties;
      expect(Object.keys(k).sort(), c.nom).toEqual([CHAMP_ID_EVENEMENT, ...CHAMPS_EVENEMENT[c.nom]].sort());
    }
  });

  it('une valeur absente ou vide ne part pas ; un texte long est borné à 300 ; une adresse trop longue est omise, jamais coupée', () => {
    const p = seul(versKlaviyo([signal({ nom: 'em_message_failed', canal: 'whatsapp', origine: null, sendId: null, motif: 'x'.repeat(400), codeMeta: null })], PROFILS, { resume: false }))
      .data.attributes.properties;
    expect(p).toEqual({ em_event_id: ID, canal: 'whatsapp', motif: 'x'.repeat(300) });
    const clic = seul(versKlaviyo([signal({ nom: 'em_link_clicked', lien: 'ab12', template: '', destination: `https://client.fr/${'y'.repeat(300)}` })], PROFILS, { resume: false }));
    expect(clic.data.attributes.properties).toEqual({ em_event_id: ID, lien: 'ab12' });
  });
});

class FauxTransport implements HttpTransport {
  readonly appels: Array<{ url: string; body: unknown; headers: Record<string, string> }> = [];
  constructor(private readonly reponses: Array<HttpResponse | Error>) {}
  async post(url: string, body: unknown, headers: Record<string, string>): Promise<HttpResponse> {
    this.appels.push({ url, body, headers });
    const r = this.reponses.shift();
    if (r === undefined) throw new Error('faux transport : plus de réponse prévue');
    if (r instanceof Error) throw r;
    return r;
  }
}
const CORPS = versKlaviyo([signal(livre)], PROFILS, { resume: false }).evenements[0]!;
const vite = { sleep: async (): Promise<void> => {} };
const erreur = (status: number, detail: string): HttpResponse => ({ status, json: { errors: [{ id: 'e1', code: 'x', title: 'Erreur', detail }] } });

describe('pousserEvenementKlaviyo : le client HTTP', () => {
  it('pose l’adresse, la clé, la révision épinglée, le type JSON:API et le corps ; 202 sans corps = accepté', async () => {
    const t = new FauxTransport([{ status: 202, json: null }]);
    await expect(pousserEvenementKlaviyo(t, 'pk_test', CORPS, vite)).resolves.toBeUndefined();
    expect(URL_EVENEMENTS_KLAVIYO).toBe('https://a.klaviyo.com/api/events');
    expect(t.appels).toEqual([{
      url: URL_EVENEMENTS_KLAVIYO, body: CORPS,
      headers: {
        authorization: 'Klaviyo-API-Key pk_test', revision: REVISION_KLAVIYO, accept: 'application/vnd.api+json',
        'content-type': 'application/vnd.api+json',
      },
    }]);
  });

  it('🔴 401, 403 et les autres 4xx sont TERMINAUX et nommés : clé, droits, refus ; un seul appel', async () => {
    for (const [status, refus] of [[401, 'cle'], [403, 'droits'], [400, 'refus'], [409, 'refus']] as const) {
      const t = new FauxTransport([erreur(status, 'détail du refus')]);
      const err = await pousserEvenementKlaviyo(t, 'pk_test', CORPS, vite).catch((e: unknown) => e);
      expect(err, String(status)).toBeInstanceOf(KlaviyoEvenementError);
      expect(err).toMatchObject({ status, retryable: false, refus });
      expect((err as Error).message).toBe(`l’outil branché a répondu ${status} : Erreur : détail du refus`);
      expect(t.appels).toHaveLength(1);
    }
  });

  it('🔴 429 (Retry-After respecté), 5xx et panne réseau sont rejoués', async () => {
    const attentes: number[] = [];
    const t = new FauxTransport([
      { status: 429, json: null, headers: { 'retry-after': '2' } },
      { status: 503, json: null },
      new TypeError('fetch failed'),
      { status: 202, json: null },
    ]);
    await pousserEvenementKlaviyo(t, 'pk_test', CORPS, { sleep: async (ms) => { attentes.push(ms); } });
    expect(t.appels).toHaveLength(4);
    expect(attentes[0]).toBe(2000);
  });

  it('les rejeux sont bornés, puis l’erreur remonte REJOUABLE (pour la file)', async () => {
    const t = new FauxTransport([{ status: 500, json: null }, { status: 500, json: null }]);
    const err = await pousserEvenementKlaviyo(t, 'pk_test', CORPS, { ...vite, maxRetries: 1 }).catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 500, retryable: true, refus: 'panne' });
    expect(t.appels).toHaveLength(2);
  });

  it('une réponse d’erreur illisible garde son statut, sans détail', async () => {
    const t = new FauxTransport([{ status: 400, json: 'pas du JSON:API' }]);
    const err = await pousserEvenementKlaviyo(t, 'pk_test', CORPS, vite).catch((e: unknown) => e);
    expect((err as Error).message).toBe('l’outil branché a répondu 400');
  });
});
