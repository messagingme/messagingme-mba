import { describe, it, expect } from 'vitest';
import {
  brancherCalendly, debrancherCalendly, demanderRattrapageCalendly, type DepsBranchementCalendly,
} from '../src/calendly/branchement';
import { BASE, MAINTENANT, MOI, ORG, fauxCalendly, magasinEnMemoire } from './calendly-faux';
import type { UserFieldDef } from '../src/crm/types';

/**
 * Brancher et débrancher un compte Calendly (tâche 3 du plan `2026-12-04-integration-calendly.md`), contre un faux
 * Calendly qui répond selon l'adresse et un magasin en mémoire.
 */
function monter(o: { role?: string; conflit?: boolean; baseApi?: string } = {}) {
  const cal = fauxCalendly(o.role, o.conflit);
  const mem = magasinEnMemoire();
  const champs = new Map<string, UserFieldDef[]>();
  const deps: DepsBranchementCalendly = {
    magasin: mem.magasin,
    champs: {
      async list(t) { return champs.get(t) ?? []; },
      async upsert(t, def) { champs.set(t, [...(champs.get(t) ?? []).filter((f) => f.key !== def.key), def]); },
    },
    http: cal.http,
    chiffrer: (c) => `chiffre:${c}`,
    dechiffrer: (c) => c.replace(/^chiffre:/, ''),
    baseApi: o.baseApi ?? BASE,
    maintenant: () => MAINTENANT,
  };
  return { deps, cal, mem, champs };
}

describe('brancherCalendly', () => {
  it('🔴 un administrateur : un abonnement d’organisation, signé, à l’adresse de l’API ; le jeton rangé chiffré', async () => {
    const { deps, cal, mem, champs } = monter();
    const r = await brancherCalendly(deps, 't1', 'jeton-admin', 'u1');
    expect(r.ok && r.valeur.map((v) => [v.compteId, v.portee, v.abonnementEtat])).toEqual([['c1', 'organization', 'actif']]);
    const creation = cal.appels.find((a) => a.methode === 'POST')!;
    expect(creation.corps).toMatchObject({ url: `${BASE}/calendly/webhooks/c1`, scope: 'organization', organization: ORG });
    const cle = (creation.corps as { signing_key: string }).signing_key;
    expect(cle).toMatch(/^[0-9a-f]{64}$/);
    expect(mem.comptes.get('c1')?.cleSignatureChiffree).toBe(`chiffre:${cle}`);
    expect(mem.branchements.get('t1|c1')?.jetonChiffre).toBe('chiffre:jeton-admin');
    expect((champs.get('t1') ?? []).map((f) => `${f.key}:${f.type}`).sort()).toEqual([
      'calendly_conseiller:text', 'calendly_date_rdv:datetime', 'calendly_date_rdv_lisible:text', 'calendly_invite:text',
      'calendly_rdv_pris:text', 'calendly_type_rdv:text',
    ]);
    expect(mem.rattrapages).toEqual([{ compteId: 'c1', depuis: new Date('2026-11-04T12:00:00Z') }]);
  });

  it('🔴 un second espace avec un jeton du même compte rejoint l’abonnement : aucune seconde création', async () => {
    const { deps, cal } = monter();
    await brancherCalendly(deps, 't1', 'jeton-admin', 'u1');
    const r = await brancherCalendly(deps, 't2', 'jeton-autre-admin', 'u9');
    expect(r.ok && r.valeur.map((v) => v.compteId)).toEqual(['c1']);
    expect(cal.appels.filter((a) => a.methode === 'POST')).toHaveLength(1);
  });

  it('un simple membre : un abonnement à sa seule portée', async () => {
    const { deps, cal } = monter({ role: 'user' });
    const r = await brancherCalendly(deps, 't1', 'jeton-membre', null);
    expect(r.ok && r.valeur[0]?.portee).toBe('user');
    expect(cal.appels.find((a) => a.methode === 'POST')?.corps).toMatchObject({ scope: 'user', user: MOI });
  });

  it('🔴 un abonnement déjà posé à notre adresse (409) est supprimé puis recréé : sa clé ne se relit nulle part', async () => {
    const { deps, cal } = monter({ conflit: true });
    const r = await brancherCalendly(deps, 't1', 'jeton-admin', 'u1');
    expect(r.ok).toBe(true);
    const suppressions = cal.appels.filter((a) => a.methode === 'DELETE').map((a) => a.url);
    expect(suppressions).toEqual(['https://api.calendly.com/webhook_subscriptions/VIEUX']);
    expect(cal.appels.filter((a) => a.methode === 'POST')).toHaveLength(2);
  });

  it('🔴 les refus se disent : jeton refusé (400), pas d’adresse publique (503) ; rien n’est rangé', async () => {
    const a = monter();
    expect(await brancherCalendly(a.deps, 't1', 'refuse', 'u1')).toMatchObject({ ok: false, statut: 400 });
    expect(a.mem.branchements.size).toBe(0);
    const b = monter({ baseApi: '  ' });
    expect(await brancherCalendly(b.deps, 't1', 'jeton-admin', 'u1')).toMatchObject({ ok: false, statut: 503 });
    expect(b.cal.appels).toHaveLength(0);
  });
});

describe('debrancherCalendly', () => {
  it('🔴 un espace part, l’autre garde l’abonnement ; le dernier le supprime chez Calendly avec son jeton', async () => {
    const { deps, cal, mem } = monter();
    await brancherCalendly(deps, 't1', 'jeton-1', 'u1');
    await brancherCalendly(deps, 't2', 'jeton-2', 'u2');
    expect((await debrancherCalendly(deps, 't1', 'c1')).ok).toBe(true);
    expect(cal.appels.filter((a) => a.methode === 'DELETE')).toHaveLength(0);
    expect(mem.comptes.has('c1')).toBe(true);
    await debrancherCalendly(deps, 't2', 'c1');
    const sup = cal.appels.filter((a) => a.methode === 'DELETE');
    expect(sup.map((a) => [a.url, a.jeton])).toEqual([['https://api.calendly.com/webhook_subscriptions/W1', 'jeton-2']]);
    expect(mem.comptes.has('c1')).toBe(false);
  });

  it('un compte qui n’est pas branché sur cet espace : 404', async () => {
    const { deps } = monter();
    await brancherCalendly(deps, 't1', 'jeton-1', 'u1');
    expect(await debrancherCalendly(deps, 't2', 'c1')).toMatchObject({ ok: false, statut: 404 });
  });
});

describe('demanderRattrapageCalendly', () => {
  it('🔴 seulement pour un compte de l’espace, une date passée, un an au plus', async () => {
    const { deps, mem } = monter();
    await brancherCalendly(deps, 't1', 'jeton-1', 'u1');
    mem.rattrapages.length = 0;
    expect(await demanderRattrapageCalendly(deps, 't2', 'c1', new Date('2026-12-01'))).toMatchObject({ ok: false, statut: 404 });
    expect(await demanderRattrapageCalendly(deps, 't1', 'c1', new Date('2026-12-10'))).toMatchObject({ ok: false, statut: 400 });
    expect(await demanderRattrapageCalendly(deps, 't1', 'c1', new Date('2025-11-01'))).toMatchObject({ ok: false, statut: 400 });
    expect(await demanderRattrapageCalendly(deps, 't1', 'c1', new Date('invalide'))).toMatchObject({ ok: false, statut: 400 });
    expect(mem.rattrapages).toHaveLength(0);
    expect((await demanderRattrapageCalendly(deps, 't1', 'c1', new Date('2026-11-01'))).ok).toBe(true);
    expect(mem.rattrapages).toEqual([{ compteId: 'c1', depuis: new Date('2026-11-01') }]);
  });
});
