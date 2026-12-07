import { describe, expect, it } from 'vitest';
import {
  ECHEANCES_MAX, borneBasseDesDates, echeancesDuOui, enteteEcheances, estPlafonnee, heureEnMots, ligneRegleQuittee, lignesEcheances,
  rappelsAVenir, type DateDuChamp,
} from '../src/automation/echeances';
import type { ConfigAvantDate } from '../src/automation/avant-date';
import { accepter, proposer } from '../src/mise-en-ligne/mise-en-ligne';
import type { DepsEnvoisAuOui } from '../src/mise-en-ligne/envois';
import { envoisAuOuiInertes } from './routes-inertes';
import { ADMIN, CSM, T, monter } from './mise-en-ligne-fixtures';
import { A_ALLUMEE, monterAutomations } from './automation-faux';

/**
 * LES ÉCHÉANCES QU'UN OUI DÉPLACE (pilote Calendly du CSM, lot B ; brief, étape 3 : « finalement, rappelle deux heures
 * avant »). Le compte pur, puis la page du oui d'une automation « avant une date » allumée qu'on corrige. 🔴 Le compte bouge
 * avec l'heure : il est dans le récapitulatif, sous un en-tête qui dit l'heure de la préparation, jamais dans l'empreinte (le
 * clic d'après ne doit pas être « modifié »).
 */
const H = 3600_000;
const NOW = Date.parse('2026-11-24T10:00:00.000Z');
const PARIS = 'Europe/Paris';
const regle = (delai: number, unite: ConfigAvantDate['unite'], sens: ConfigAvantDate['sens'] = 'avant'): ConfigAvantDate => ({ fieldKey: 'rdv', delai, unite, sens });
/** Une date du champ, en heure universelle, `h` heures après `base`. */
const date = (h: number, dejaTire = false, base = NOW): DateDuChamp => {
  const valeur = new Date(base + h * H).toISOString();
  return { valeur, dejaTirePour: dejaTire ? valeur : null };
};
const compter = (dates: DateDuChamp[], avant: ConfigAvantDate | null, apres: ConfigAvantDate) =>
  echeancesDuOui({ dates, avant, apres, now: NOW, toleranceMinutes: 60, timeZone: PARIS });

describe('le compte des échéances', () => {
  it('« finalement deux heures avant » : à venir, déplacés, le prochain avec son heure d’avant', () => {
    const e = compter([date(30), date(72)], regle(24, 'heures'), regle(2, 'heures'));
    expect(e).toMatchObject({ aVenir: 2, deplaces: 2, aussitot: 0, perdus: 0, dejaRappeles: 0 });
    expect(e.prochain).toEqual({ apres: new Date(NOW + 28 * H), avant: new Date(NOW + 6 * H) });
  });

  it('🔴 un ancien rappel passé sans partir n’est pas « déplacé » : la nouvelle règle donne un rappel neuf', () => {
    // RDV dans 3 h : « 24 h avant » est passé depuis 21 h (le rendez-vous a été pris trop tard), « 2 h avant » est dans 1 h.
    const e = compter([date(3)], regle(24, 'heures'), regle(2, 'heures'));
    expect(e).toMatchObject({ aVenir: 1, deplaces: 0 });
    expect(e.prochain).toEqual({ apres: new Date(NOW + H), avant: null });
    // Passé depuis moins que la tolérance, l'ancien était encore dû : il est bien déplacé.
    expect(compter([date(23.5)], regle(24, 'heures'), regle(2, 'heures'))).toMatchObject({ aVenir: 1, deplaces: 1 });
  });

  it('🔴 un contact déjà rappelé à 24 h pour sa date ne l’est pas une seconde fois à 2 h : la page le compte à part', () => {
    const e = compter([date(20, true), date(30)], regle(24, 'heures'), regle(2, 'heures'));
    expect(e).toMatchObject({ aVenir: 1, dejaRappeles: 1 });
  });

  it('une nouvelle heure passée depuis peu part aussitôt ; passée depuis longtemps, elle est perdue si l’ancienne était à venir', () => {
    // RDV dans 1 h 30 : à 2 h avant, l'heure est passée de 30 minutes (aussitôt) ; à 1 h avant, l'ancienne était à venir.
    // RDV dans 30 h, règle « 2 jours avant » : passée de 18 h, perdue (l'ancienne, 24 h avant, était dans 6 h).
    const e = compter([date(1.5), date(30)], regle(1, 'heures'), regle(2, 'heures'));
    expect(e).toMatchObject({ aussitot: 1, aVenir: 1, perdus: 0 });
    const perdu = compter([date(30)], regle(24, 'heures'), regle(2, 'jours'));
    expect(perdu).toMatchObject({ perdus: 1, aVenir: 0 });
  });

  it('un allumage (aucune règle d’avant) : rien n’est « déplacé », rien n’est « perdu »', () => {
    const e = compter([date(30), date(-100)], null, regle(2, 'heures'));
    expect(e).toMatchObject({ aVenir: 1, deplaces: 0, perdus: 0 });
    expect(e.prochain?.avant).toBeNull();
  });

  it('une date illisible est ignorée ; « après » avance le rappel', () => {
    const e = compter([{ valeur: 'demain', dejaTirePour: null }, date(-1)], null, regle(3, 'heures', 'apres'));
    expect(e).toMatchObject({ aVenir: 1 });
    expect(e.prochain?.apres).toEqual(new Date(NOW + 2 * H));
  });

  it('la borne basse de la lecture couvre toutes les règles, la tolérance et un jour de marge', () => {
    const borne = Date.parse(borneBasseDesDates(NOW, [regle(24, 'heures'), regle(2, 'heures')], 60));
    // La date la plus ancienne qui compte : son rappel « 2 h avant » tombe à maintenant moins une heure.
    expect(borne).toBe(NOW - 1 * H + 2 * H - 24 * H);
    const apres = Date.parse(borneBasseDesDates(NOW, [regle(3, 'jours', 'apres')], 60));
    expect(apres).toBe(NOW - 1 * H - 72 * H - 24 * H);
  });

  it('les rappels encore à venir d’une règle quittée : ni passés, ni déjà donnés, ni illisibles', () => {
    const dates = [date(72), date(30), date(72.5, true), { valeur: 'demain', dejaTirePour: null }];
    expect(rappelsAVenir(dates, regle(2, 'jours'), NOW, PARIS)).toBe(1);
  });

  it('la lecture est tenue pour plafonnée dès la marge sous sa limite', () => {
    expect(estPlafonnee(ECHEANCES_MAX - 50)).toBe(true);
    expect(estPlafonnee(ECHEANCES_MAX - 51)).toBe(false);
  });
});

describe('les lignes de la page', () => {
  const entete = `Les rappels de cette automation, comptés à la préparation (${heureEnMots(new Date(NOW), PARIS)}) :`;

  it('l’en-tête dit l’heure de la préparation, dans le fuseau de l’espace', () => {
    expect(enteteEcheances(NOW, PARIS)).toBe('Les rappels de cette automation, comptés à la préparation (mardi 24 novembre à 11:00) :');
  });

  it('au singulier, au pluriel, sous l’en-tête', () => {
    const e = { aVenir: 1, deplaces: 1, prochain: { apres: new Date(NOW + 28 * H), avant: new Date(NOW + 6 * H) }, aussitot: 2, perdus: 1, dejaRappeles: 3 };
    expect(lignesEcheances(e, PARIS, true, false, NOW)).toEqual([
      entete,
      `1 rappel est à venir, dont 1 qui change d’heure : le prochain partira le ${heureEnMots(new Date(NOW + 28 * H), PARIS)} au lieu du ${heureEnMots(new Date(NOW + 6 * H), PARIS)}.`,
      '2 rappels partiraient aussitôt le clic : leur nouvelle heure est déjà passée, depuis peu.',
      '1 rappel ne partira pas : sa nouvelle heure est déjà passée, alors que l’ancienne était à venir.',
      '3 contacts déjà rappelés pour leur date ne le seront pas une seconde fois.',
    ]);
    expect(lignesEcheances({ aVenir: 0, deplaces: 0, prochain: null, aussitot: 0, perdus: 0, dejaRappeles: 0 }, PARIS, false, false, NOW))
      .toEqual([entete, 'Aucun rappel n’est prévu sur ce champ.']);
  });

  it('🔴 une lecture plafonnée dit « au moins » et ne nomme pas « le prochain » (la lecture n’est pas triée)', () => {
    const e = { aVenir: 1, deplaces: 1, prochain: { apres: new Date(NOW + 28 * H), avant: new Date(NOW + 6 * H) }, aussitot: 0, perdus: 0, dejaRappeles: 0 };
    expect(lignesEcheances(e, PARIS, true, true, NOW)).toEqual([entete, 'Au moins 1 rappel est à venir, dont 1 qui change d’heure.']);
  });

  it('la ligne d’une règle quittée', () => {
    expect(ligneRegleQuittee(1, false)).toBe('1 rappel à venir de l’ancienne règle ne partira plus.');
    expect(ligneRegleQuittee(3, true)).toBe('Au moins 3 rappels à venir de l’ancienne règle ne partiront plus.');
  });

  it('l’heure se dit dans le fuseau de l’espace', () => {
    expect(heureEnMots(new Date('2026-11-24T13:00:00Z'), PARIS)).toBe('mardi 24 novembre à 14:00');
  });
});

describe('🔴 la page du oui d’un rappel corrigé', () => {
  function monterOui() {
    const a = monterAutomations();
    const envois: DepsEnvoisAuOui = { ...envoisAuOuiInertes, automations: a.oui };
    return { m: monter({ envois }), ...a };
  }
  const changer = (triggerKind: string, triggerConfig: Record<string, unknown>) =>
    [{ type: 'configuration_automation' as const, automation: A_ALLUMEE, changements: { triggerKind, triggerConfig } }];

  it('dit les rappels déplacés et les contacts déjà rappelés, et le clic passe même une heure plus tard (l’empreinte ne les porte pas)', async () => {
    const { m, dates } = monterOui();
    const now = m.horloge.now;
    // Le rappel allumé est « 2 jours avant » sur « rdv » ; la correction : « 2 heures avant ». Le RDV dans 72 h avait son
    // rappel à venir (déplacé) ; celui dans 30 h l'avait passé sans partir (un rappel neuf) ; celui dans 20 h a été rappelé.
    dates.push(date(72, false, now), date(30, false, now), date(20, true, now));
    const r = await proposer(m.deps, T, CSM, changer('avant_date', { fieldKey: 'rdv', delai: 2, unite: 'heures', sens: 'avant' }));
    if (!r.ok) throw new Error(r.erreur);
    const page = r.valeur.recapitulatif.join('\n');
    expect(page).toContain(`Les rappels de cette automation, comptés à la préparation (${heureEnMots(new Date(now), PARIS)}) :`);
    expect(page).toContain(`2 rappels sont à venir, dont 1 qui change d’heure : le prochain partira le ${heureEnMots(new Date(now + 28 * H), PARIS)}.`);
    expect(page).toContain('1 contact déjà rappelé pour sa date ne le sera pas une seconde fois.');
    // Une heure plus tard, les nombres auraient bougé : le clic reste valable.
    m.horloge.now += H;
    const clic = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(clic.ok && clic.valeur.etat).toBe('faite');
  });

  it('🔴 quitter « avant une date » dit les rappels à venir qui ne partiront plus', async () => {
    const { m, dates } = monterOui();
    dates.push(date(72, false, m.horloge.now));
    const r = await proposer(m.deps, T, CSM, changer('keyword', { keywords: ['rdv'], mode: 'contains' }));
    if (!r.ok) throw new Error(r.erreur);
    const page = r.valeur.recapitulatif.join('\n');
    expect(page).toContain('comptés à la préparation');
    expect(page).toContain('1 rappel à venir de l’ancienne règle ne partira plus.');
  });

  it('🔴 changer de champ : le nouveau se compte, puis ce que l’ancien ne fera plus partir', async () => {
    const { m, dates } = monterOui();
    dates.push(date(72, false, m.horloge.now));
    const r = await proposer(m.deps, T, CSM, changer('avant_date', { fieldKey: 'relance_le', delai: 2, unite: 'jours', sens: 'avant' }));
    if (!r.ok) throw new Error(r.erreur);
    const page = r.valeur.recapitulatif;
    const i = page.findIndex((l) => l.startsWith('Les rappels de cette automation'));
    expect(page.slice(i, i + 3)).toEqual([
      `Les rappels de cette automation, comptés à la préparation (${heureEnMots(new Date(m.horloge.now), PARIS)}) :`,
      'Aucun rappel n’est prévu sur ce champ.',
      '1 rappel à venir de l’ancienne règle ne partira plus.',
    ]);
  });

  it('une règle quittée dont aucun rappel n’est à venir ne compte rien', async () => {
    const { m, dates } = monterOui();
    // RDV dans 30 h : « 2 jours avant » est passé depuis 18 h, plus rien n'était à venir.
    dates.push(date(30, false, m.horloge.now));
    const r = await proposer(m.deps, T, CSM, changer('keyword', { keywords: ['rdv'], mode: 'contains' }));
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.recapitulatif.join('\n')).not.toMatch(/comptés à la préparation/);
  });
});
