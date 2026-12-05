import { describe, it, expect } from 'vitest';
import { creerTravailSignauxKlaviyo, type DepsTravailKlaviyo } from '../src/signaux/travail-klaviyo';
import { KlaviyoEvenementError, type CorpsEvenementKlaviyo } from '../src/signaux/klaviyo';
import { signalDeLaReponse, signalAnalyse } from '../src/signaux/emetteur';
import { HttpTimeoutError } from '../src/meta/http';
import type { JournalAppels } from '../src/agent/catalog';
import type { FicheDuSignal } from '../src/signaux/completer';
import { NOM_APPEL_SIGNAUX, type Signal, type SignalComplet } from '../src/signaux/types';

/**
 * LE TRAVAIL DE LA FILE `signaux-klaviyo` (lot C) : la règle d'identité (un profil connu, lu une fois par fiche et par job),
 * les refus de Klaviyo (401 et 403 suspendent, un autre 4xx passe au suivant, un rejouable épuisé lève), les comptes écrits
 * une fois, et un journal qui ne nomme ni la personne ni l'outil.
 */

const T = '0b8f5c1e-3d2a-4c6b-9e7f-1a2b3c4d5e6f';
const C = '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b';
const C2 = '7a2d3c4b-5e6f-4a71-9b8c-0d1e2f3a4b5c';
const PROFIL = '01JABCDEF0123456789XYZ0001';
const MAINTENANT = Date.parse('2026-12-04T12:00:00.000Z');
const reponse = (x: string, le?: string): Signal => signalDeLaReponse({ messageId: `wamid.${x}`, waId: '33612345678', bouton: 'Oui', ...(le ? { le } : {}) }, 'whatsapp');

/** La fiche de chaque signal : par défaut C ; un signal dont le `messageId` finit par `-sans` va à C2, sans profil connu. */
function fiche(s: Signal): FicheDuSignal {
  const contactId = s.nom === 'em_replied' && s.messageId?.endsWith('-sans') ? C2 : C;
  return {
    contactId, telephone: '+33611111111', nom: 'Claire', externalId: null, optOutWhatsapp: false, optOutRcs: false, derniereAnalyse: null,
    optInSource: null,
  };
}
function complet(s: Signal): SignalComplet {
  const f = fiche(s);
  const contact = { ...f };
  if (s.nom === 'em_conversation_analyzed') {
    return { id: s.id, le: s.le, contact, contenu: { nom: s.nom, analyse: {
      intent: 'sav', sentiment: 'neutre', satisfaction: 5, urgence: 1, resolved: true, topic: 't',
      actionSuggestion: 'aucune', handledBy: 'humain', exchangesCount: 2, summary: 'Propos du client.',
    } } };
  }
  return { id: s.id, le: s.le, contact, contenu: { nom: 'em_replied', canal: 'whatsapp', bouton: 'Oui' } };
}

function monter(over: Partial<DepsTravailKlaviyo> = {}) {
  const trace = {
    pousses: [] as Array<{ corps: CorpsEvenementKlaviyo; cle: string }>,
    journal: [] as Array<Record<string, unknown>>,
    notes: [] as Array<{ envoyes: number; sansProfil: number }>,
    suspendus: [] as Array<{ cause: string; cle: string }>,
    profilsLus: [] as string[],
    poussables: [] as boolean[],
    logs: [] as string[],
  };
  const journal: JournalAppels = {
    ouvrir: async (i) => { trace.journal.push({ ouvert: i }); return 'ligne-1'; },
    clore: async (i) => { trace.journal.push({ clos: i }); },
  };
  const deps: DepsTravailKlaviyo = {
    reglage: async () => ({ cle: 'pk_clair', cleChiffree: 'chiffree:pk', actifs: true, resume: false, refus: null }),
    // Le vrai complément consulte la règle avant de relire le contexte : le faux aussi, et la trace dit ce qu'elle a rendu.
    completer: async (_t, s, poussable) => { trace.poussables.push(await poussable(fiche(s))); return complet(s); },
    profilDeLaFiche: async (_t, contactId) => { trace.profilsLus.push(contactId); return contactId === C ? PROFIL : null; },
    pousser: async (corps, cle) => { trace.pousses.push({ corps, cle }); },
    suspendre: async (_t, cause, cle) => { trace.suspendus.push({ cause, cle }); },
    noter: async (_t, n) => { trace.notes.push(n); },
    journal,
    maintenant: () => MAINTENANT,
    log: (m) => { trace.logs.push(m); },
    ...over,
  };
  return { travail: creerTravailSignauxKlaviyo(deps), trace };
}
const clos = (trace: { journal: Array<Record<string, unknown>> }) =>
  trace.journal.flatMap((l) => ('clos' in l ? [l.clos as Record<string, unknown>] : []));
const ouverts = (trace: { journal: Array<Record<string, unknown>> }) =>
  trace.journal.flatMap((l) => ('ouvert' in l ? [l.ouvert as Record<string, unknown>] : []));

describe('le travail de la file signaux-klaviyo', () => {
  it('🔴 un job hors contrat lève (la file le rejoue puis le range en DLQ)', async () => {
    await expect(monter().travail({ tenantId: T, signaux: [{ nom: 'em_inconnu' }] })).rejects.toThrow(/payload invalide/);
    await expect(monter().travail({ tenantId: T, signaux: [] })).rejects.toThrow(/payload invalide/);
  });

  it('🔴 débranché, éteint ou suspendu depuis l’émission : rien de relu, rien de poussé, rien de compté', async () => {
    for (const reglage of [
      null,
      { cle: 'pk', cleChiffree: 'c', actifs: false, resume: false, refus: null },
      { cle: 'pk', cleChiffree: 'c', actifs: true, resume: false, refus: 'droits' as const },
    ]) {
      const { travail, trace } = monter({ reglage: async () => reglage });
      await travail({ tenantId: T, signaux: [reponse('a')] });
      expect(trace.poussables).toEqual([]);
      expect(trace.pousses).toEqual([]);
      expect(trace.notes).toEqual([]);
    }
  });

  it('🔴 le cas nominal : un événement par signal, avec la clé ; le profil lu UNE fois par fiche ; les comptes une fois ; aucun journal', async () => {
    const { travail, trace } = monter();
    await travail({ tenantId: T, signaux: [reponse('a'), reponse('b'), reponse('c-sans'), reponse('d'), reponse('e-sans')] });
    expect(trace.profilsLus).toEqual([C, C2]);
    expect(trace.poussables).toEqual([true, true, false, true, false]);
    expect(trace.pousses.map((p) => p.cle)).toEqual(['pk_clair', 'pk_clair', 'pk_clair']);
    expect(trace.pousses.every((p) => p.corps.data.attributes.profile.data.id === PROFIL)).toBe(true);
    expect(trace.notes).toEqual([{ envoyes: 3, sansProfil: 2 }]);
    expect(trace.journal).toEqual([]);
  });

  it('🔴 le résumé ne part que si l’espace l’a demandé', async () => {
    const sans = monter();
    await sans.travail({ tenantId: T, signaux: [signalAnalyse('c3d4e5f6-a7b8-4c9d-8e0f-1a2b3c4d5e6f')] });
    expect(sans.trace.pousses[0]!.corps.data.attributes.properties).not.toHaveProperty('summary_1');
    const avec = monter({ reglage: async () => ({ cle: 'pk', cleChiffree: 'c', actifs: true, resume: true, refus: null }) });
    await avec.travail({ tenantId: T, signaux: [signalAnalyse('c3d4e5f6-a7b8-4c9d-8e0f-1a2b3c4d5e6f')] });
    expect(avec.trace.pousses[0]!.corps.data.attributes.properties.summary_1).toBe('Propos du client.');
  });

  it('🔴 une réponse vieille de plus de 24 heures part en backfill (sans déclencher de flow), une récente non', async () => {
    const { travail, trace } = monter();
    await travail({ tenantId: T, signaux: [reponse('vieux', new Date(MAINTENANT - 25 * 3_600_000).toISOString()), reponse('recent')] });
    expect(trace.pousses.map((p) => p.corps.data.attributes.backfill ?? false)).toEqual([true, false]);
  });

  it('🔴 401 et 403 SUSPENDENT la remontée (cette clé-là) et arrêtent le job : une ligne de journal, les comptes de ce qui est parti', async () => {
    for (const [status, cause] of [[401, 'cle'], [403, 'droits']] as const) {
      let appels = 0;
      const { travail, trace } = monter({
        pousser: async (corps) => { appels += 1; if (appels === 2) throw new KlaviyoEvenementError(status, false, cause, null); trace.pousses.push({ corps, cle: '' }); },
      });
      await expect(travail({ tenantId: T, signaux: [reponse('a'), reponse('b'), reponse('c'), reponse('d')] })).resolves.toBeUndefined();
      expect(appels, String(status)).toBe(2);
      expect(trace.suspendus).toEqual([{ cause, cle: 'chiffree:pk' }]);
      expect(clos(trace)).toHaveLength(1);
      expect(clos(trace)[0]).toMatchObject({ status: 'refuse', httpStatus: status });
      expect(trace.notes).toEqual([{ envoyes: 1, sansProfil: 0 }]);
    }
  });

  it('🔴 un autre 4xx est TERMINAL pour son événement : le suivant part, UNE ligne par statut et par job, et le job ne lève pas', async () => {
    let appels = 0;
    const { travail, trace } = monter({
      pousser: async () => { appels += 1; if (appels !== 2) throw new KlaviyoEvenementError(appels === 4 ? 409 : 400, false, 'refus', 'x'); },
    });
    await expect(travail({ tenantId: T, signaux: ['a', 'b', 'c', 'd'].map((x) => reponse(x)) })).resolves.toBeUndefined();
    expect(appels).toBe(4);
    expect(trace.suspendus).toEqual([]);
    expect(clos(trace).map((l) => l.httpStatus)).toEqual([400, 409]);
    expect(ouverts(trace).map((l) => (l.argsRediges as { evenements: number }).evenements)).toEqual([2, 1]);
    expect(trace.notes).toEqual([{ envoyes: 1, sansProfil: 0 }]);
  });

  it('🔴 un 5xx épuisé s’écrit ET lève (la file rejouera) ; ni les comptes ni les refus d’avant ne s’écrivent dans ce passage', async () => {
    let appels = 0;
    const { travail, trace } = monter({
      pousser: async () => {
        appels += 1;
        if (appels === 1) throw new KlaviyoEvenementError(400, false, 'refus', 'x');
        if (appels === 3) throw new KlaviyoEvenementError(503, true, 'panne', null);
      },
    });
    await expect(travail({ tenantId: T, signaux: ['a', 'b', 'c', 'd'].map((x) => reponse(x)) })).rejects.toBeInstanceOf(KlaviyoEvenementError);
    expect(clos(trace)).toEqual([expect.objectContaining({ status: 'erreur_outil', httpStatus: 503 })]);
    expect(trace.notes).toEqual([]);
  });

  it('🔴 un job REJOUÉ après un 5xx compte une fois : seul le passage qui va au bout écrit', async () => {
    let echoue = true;
    const { travail, trace } = monter({
      pousser: async (corps) => {
        if (echoue && corps.data.attributes.unique_id === reponse('b').id) { echoue = false; throw new KlaviyoEvenementError(500, true, 'panne', null); }
      },
    });
    const job = { tenantId: T, signaux: [reponse('a'), reponse('b'), reponse('c-sans')] };
    await expect(travail(job)).rejects.toBeInstanceOf(KlaviyoEvenementError);
    await travail(job);
    expect(trace.notes).toEqual([{ envoyes: 2, sansProfil: 1 }]);
  });

  it('un délai dépassé s’écrit « timeout » et lève', async () => {
    const { travail, trace } = monter({ pousser: async () => { throw new HttpTimeoutError('https://a.klaviyo.com/api/events', 30_000); } });
    await expect(travail({ tenantId: T, signaux: [reponse('a')] })).rejects.toBeInstanceOf(HttpTimeoutError);
    expect(clos(trace)[0]).toMatchObject({ status: 'timeout' });
  });

  it('🔴 la ligne de journal ne porte aucune donnée de la personne, ni le nom ni l’adresse de l’outil', async () => {
    const { travail, trace } = monter({
      pousser: async () => { throw new KlaviyoEvenementError(400, false, 'refus', 'Klaviyo rejected the event, see https://a.klaviyo.com/api/events'); },
    });
    await travail({ tenantId: T, signaux: [reponse('a')] });
    const texte = JSON.stringify(trace.journal);
    expect(ouverts(trace)[0]).toMatchObject({ toolName: NOM_APPEL_SIGNAUX, source: 'signaux', argsRediges: { evenements: 1, noms: 'em_replied' } });
    expect(texte).not.toMatch(/klaviyo/i);
    for (const perso of ['+33611111111', 'Claire', '33612345678', 'wamid']) expect(texte).not.toContain(perso);
    expect(clos(trace)[0]!.erreur).toBe('l’outil branché a répondu 400 : outil rejected the event, see l’adresse de l’outil');
  });

  it('🔴 une suspension qui ne s’écrit pas ne fait pas lever le job : la ligne de journal reste, et le log le dit', async () => {
    const { travail, trace } = monter({
      pousser: async () => { throw new KlaviyoEvenementError(401, false, 'cle', null); },
      suspendre: async () => { throw new Error('base indisponible'); },
    });
    await expect(travail({ tenantId: T, signaux: [reponse('a')] })).resolves.toBeUndefined();
    expect(clos(trace)).toHaveLength(1);
    expect(trace.logs.join('\n')).toMatch(/suspension non ecrite/);
  });
});
