import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  lireLesEvenementsDuCompte, traiterCoupuresCoexistence, type DepsCoupuresCoexistence,
} from '../src/webhooks/coupures-coexistence';
import type { CoupureMarquee } from '../src/account/numero-delie.pg';

/**
 * QUAND META COUPE LA COEXISTENCE (tâche 6 du lot 2, plan `docs/superpowers/plans/2026-10-24-coexistence.md`) : le webhook
 * `account_update`, abonné depuis le lot 1 et lu par personne jusqu'au 2026-12-15. Les formes sont celles de la doc de
 * Meta (`tests/webhooks-coexistence-abonnement.test.ts`) et de la production (`waba_info.waba_id` sur `PARTNER_ADDED`).
 */
const COMPTE = '980198427658004';
const evenement = (value: Record<string, unknown>, entryId = '2949482758682047') => ({
  object: 'whatsapp_business_account',
  entry: [{ id: entryId, time: 1748477359, changes: [{ value, field: 'account_update' }] }],
});
const COUPURE = evenement({
  event: 'PARTNER_REMOVED',
  waba_info: { waba_id: COMPTE, owner_business_id: '2329417887457253' },
  disconnection_info: { reason: 'PRIMARY_INACTIVITY', initiated_by: 'SYSTEM' },
});
const MARQUEE: CoupureMarquee = { phoneNumberId: 'pn1', numero: '+33 6 12 34 56 78', coupeeLe: new Date('2026-12-15T08:00:00Z'), campagnesEnPause: 2 };

function banc(o: { comptes?: Record<string, string>; horsCoexistence?: boolean; prevenirLeve?: boolean; espaceLeve?: string; finiLeve?: boolean } = {}) {
  const vu: string[] = [];
  const deps: DepsCoupuresCoexistence = {
    espaceDuCompte: async (w) => {
      if (w === o.espaceLeve) throw new Error('base indisponible');
      return (o.comptes ?? { [COMPTE]: 't1' })[w] ?? null;
    },
    couperCoexistence: async (t, raison) => { vu.push(`couper:${t}:${raison ?? '-'}`); return o.horsCoexistence ? null : MARQUEE; },
    leverCoupure: async (t) => { vu.push(`lever:${t}`); return true; },
    prevenir: async (t, c, raison) => {
      if (o.prevenirLeve) throw new Error('e-mail en panne');
      vu.push(`prevenir:${t}:${c.phoneNumberId}:${raison ?? '-'}`);
    },
    finiChezMeta: async (comptes) => {
      if (o.finiLeve) throw new Error('base indisponible');
      vu.push(`fini:${comptes.join(',')}`);
    },
  };
  return { deps, vu };
}
const traiter = (p: unknown, deps: DepsCoupuresCoexistence) => traiterCoupuresCoexistence(lireLesEvenementsDuCompte(p), deps);

afterEach(() => { vi.restoreAllMocks(); });

describe('la coupure d’une coexistence par Meta', () => {
  it('🔴 PARTNER_REMOVED : l’espace par waba_info.waba_id, le numéro coupé, les administrateurs prévenus avec la raison', async () => {
    const { deps, vu } = banc();
    await traiter(COUPURE, deps);
    expect(vu).toEqual(['couper:t1:PRIMARY_INACTIVITY', 'prevenir:t1:pn1:PRIMARY_INACTIVITY']);
  });

  it('🔴 ACCOUNT_OFFBOARDED sans waba_info : l’espace par entry.id ; la coupure écrite et journalisée, personne de prévenu au moment même', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { deps, vu } = banc({ comptes: { '102290129340398': 't2' } });
    await traiter(evenement({ event: 'ACCOUNT_OFFBOARDED' }, '102290129340398'), deps);
    expect(vu).toEqual(['couper:t2:-']);
    expect(String(warn.mock.calls[0]?.[0])).toContain('coexistence_coupee');
  });

  it('🔴 un compte parti n’emporte pas l’événement suivant du même payload : l’accès retiré prévient', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { deps, vu } = banc();
    await traiter({ entry: [{ id: COMPTE, changes: [{ field: 'account_update', value: { event: 'ACCOUNT_OFFBOARDED' } }] }, COUPURE.entry[0]] }, deps);
    expect(vu).toEqual(['couper:t1:-', 'couper:t1:PRIMARY_INACTIVITY', 'prevenir:t1:pn1:PRIMARY_INACTIVITY']);
  });

  it('un waba_info inconnu de nous retombe sur entry.id', async () => {
    const { deps, vu } = banc({ comptes: { '2949482758682047': 't3' } });
    await traiter(COUPURE, deps);
    expect(vu).toEqual(['couper:t3:PRIMARY_INACTIVITY', 'prevenir:t3:pn1:PRIMARY_INACTIVITY']);
  });

  it('🔴 hors coexistence (un partenaire retiré d’un numéro relié autrement) : rien de prévenu', async () => {
    const { deps, vu } = banc({ horsCoexistence: true });
    await traiter(COUPURE, deps);
    expect(vu).toEqual(['couper:t1:PRIMARY_INACTIVITY']);
  });

  it('ACCOUNT_RECONNECTED lève la coupure, sans rien couper ni prévenir', async () => {
    const { deps, vu } = banc();
    await traiter(evenement({ event: 'ACCOUNT_RECONNECTED', waba_info: { waba_id: COMPTE } }), deps);
    expect(vu).toEqual(['lever:t1']);
  });

  it('🔴 les autres événements de toute connexion (PARTNER_APP_INSTALLED, MM_LITE_TERMS_SIGNED...) : rien, et en silence, compte connu ou pas', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    for (const o of [{}, { comptes: {} }]) {
      const { deps, vu } = banc(o);
      for (const e of ['PARTNER_APP_INSTALLED', 'MM_LITE_TERMS_SIGNED', 'WEBHOOK_CONFIG_UPDATED']) {
        await traiter(evenement({ event: e, waba_info: { waba_id: COMPTE } }), deps);
      }
      expect(vu).toEqual([]);
    }
    expect(log).not.toHaveBeenCalled();
  });

  it('🔴 PARTNER_ADDED : le compte déjà à un espace, rien et en silence ; à aucun, l’annonce est traitée, sans journal « inconnu »', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const annonce = evenement({ event: 'PARTNER_ADDED', waba_info: { waba_id: COMPTE } });
    const connu = banc();
    await traiter(annonce, connu.deps);
    expect(connu.vu).toEqual([]);
    const neuf = banc({ comptes: {} });
    await traiter(annonce, neuf.deps);
    expect(neuf.vu).toEqual([`fini:${COMPTE},2949482758682047`]);
    expect(log).not.toHaveBeenCalled();
  });

  it('🔴 une annonce en échec est journalisée et n’emporte pas l’événement suivant', async () => {
    const erreur = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { deps, vu } = banc({ finiLeve: true });
    await traiter({ entry: [{ id: 'w-neuf', changes: [{ field: 'account_update', value: { event: 'PARTNER_ADDED' } }] }, COUPURE.entry[0]] }, deps);
    expect(vu).toEqual(['couper:t1:PRIMARY_INACTIVITY', 'prevenir:t1:pn1:PRIMARY_INACTIVITY']);
    expect(erreur.mock.calls.map((c) => String(c[0])).join()).toContain('account_update_echec');
  });

  it('un événement inconnu : rien d’écrit, journalisé en entier pour qu’on apprenne sa forme', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { deps, vu } = banc();
    await traiter(evenement({ event: 'ACCOUNT_RESTRICTION', restriction_info: [{ restriction_type: 'RESTRICTED_ADD_PHONE_NUMBER_ACTION' }] }), deps);
    expect(vu).toEqual([]);
    expect(String(log.mock.calls[0]?.[0])).toContain('RESTRICTED_ADD_PHONE_NUMBER_ACTION');
  });

  it('un compte à aucun espace : rien', async () => {
    const { deps, vu } = banc({ comptes: {} });
    await traiter(COUPURE, deps);
    expect(vu).toEqual([]);
  });

  it('🔴 l’e-mail en panne ne défait pas la coupure, et rien ne lève', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { deps, vu } = banc({ prevenirLeve: true });
    await expect(traiter(COUPURE, deps)).resolves.toBeUndefined();
    expect(vu).toEqual(['couper:t1:PRIMARY_INACTIVITY']);
  });

  it('un événement en échec n’emporte pas le suivant du même payload', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { deps, vu } = banc({ espaceLeve: 'w-panne', comptes: { [COMPTE]: 't1' } });
    const deux = {
      entry: [
        { id: 'w-panne', changes: [{ field: 'account_update', value: { event: 'PARTNER_REMOVED' } }] },
        COUPURE.entry[0],
      ],
    };
    await traiter(deux, deps);
    expect(vu).toEqual(['couper:t1:PRIMARY_INACTIVITY', 'prevenir:t1:pn1:PRIMARY_INACTIVITY']);
  });

  it('les autres champs (messages, statuts, échos) ne sont pas des événements du compte', () => {
    expect(lireLesEvenementsDuCompte({ entry: [{ id: 'w', changes: [{ field: 'messages', value: { event: 'PARTNER_REMOVED' } }] }] })).toEqual([]);
  });
});
