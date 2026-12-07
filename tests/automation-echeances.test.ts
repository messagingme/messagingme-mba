import { describe, expect, it } from 'vitest';
import {
  ECHEANCES_MAX, borneBasseDesDates, echeancesDuOui, enteteEcheances, estPlafonnee, heureEnMots, ligneRegleQuittee, lignesEcheances,
  rappelsAVenir, type DateDuChamp,
} from '../src/automation/echeances';
import { cleDeLaConfig, marqueurDuRappel, type ConfigAvantDate } from '../src/automation/avant-date';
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
/** Une date du champ déjà rappelée sous une règle (lot D : le marqueur porte la date ET le réglage). */
const rappeleeSous = (h: number, r: ConfigAvantDate, base = NOW): DateDuChamp => {
  const valeur = new Date(base + h * H).toISOString();
  return { valeur, dejaTirePour: marqueurDuRappel(valeur, cleDeLaConfig(r)) };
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

  it('🔴 un contact rappelé AVANT le lot D (la date seule pour marqueur) ne l’est pas une seconde fois : la page le compte à part', () => {
    const e = compter([date(20, true), date(30)], regle(24, 'heures'), regle(2, 'heures'));
    expect(e).toMatchObject({ aVenir: 1, dejaRappeles: 1, secondsRappels: 0 });
  });

  it('🔴 lot D : un contact rappelé à 24 h l’est une seconde fois à 2 h, ni « déplacé » ni « perdu »', () => {
    // RDV dans 20 h, rappelé « 24 h avant » : sous « 2 h avant », son rappel revient dans 18 h. RDV dans 30 h, pas encore
    // rappelé : son rappel est déplacé (de 6 h à 28 h).
    const e = compter([rappeleeSous(20, regle(24, 'heures')), date(30)], regle(24, 'heures'), regle(2, 'heures'));
    expect(e).toMatchObject({ aVenir: 2, deplaces: 1, secondsRappels: 1, dejaRappeles: 0, perdus: 0, aussitot: 0 });
    // Le prochain est le second rappel : il n'a pas d'heure d'avant, l'ancien est déjà parti.
    expect(e.prochain).toEqual({ apres: new Date(NOW + 18 * H), avant: null });
  });

  it('🔴 lot D : un rappel donné sous l’ancienne règle, il y a moins que la tolérance, n’est pas « déplacé »', () => {
    // RDV dans 23 h 30, rappelé « 24 h avant » il y a 30 minutes : l'ancienne heure est dans la tolérance, mais le rappel est
    // parti. Sous « 2 h avant », c'est un second rappel, sans heure d'avant (la page ne dit pas « au lieu du » d'un passé).
    const e = compter([rappeleeSous(23.5, regle(24, 'heures'))], regle(24, 'heures'), regle(2, 'heures'));
    expect(e).toMatchObject({ aVenir: 1, deplaces: 0, secondsRappels: 1 });
    expect(e.prochain?.avant).toBeNull();
  });

  it('🔴 lot D : sous le MÊME réglage, pas de nouveau ; 24 heures et 1 jour sont le même réglage', () => {
    // Rappelé « 2 h avant » plus tôt : repasser à « 2 h avant » ne le rappelle pas.
    expect(compter([rappeleeSous(20, regle(2, 'heures'))], regle(24, 'heures'), regle(2, 'heures')))
      .toMatchObject({ aVenir: 0, dejaRappeles: 1, secondsRappels: 0 });
    expect(compter([rappeleeSous(30, regle(1, 'jours'))], null, regle(24, 'heures')))
      .toMatchObject({ aVenir: 0, dejaRappeles: 1, secondsRappels: 0 });
    // Le sens fait partie du réglage : rappelé « 24 h après » une date, « 24 h avant » le rappelle encore.
    expect(compter([rappeleeSous(30, regle(24, 'heures', 'apres'))], null, regle(24, 'heures')))
      .toMatchObject({ aVenir: 1, secondsRappels: 1, dejaRappeles: 0 });
  });

  it('🔴 lot D : un second rappel tout juste passé part aussitôt le clic ; passé depuis longtemps, il n’est ni dû ni « perdu »', () => {
    // RDV dans 2 h 30, rappelé à 24 h : « 3 h avant » est passé de 30 minutes (dans la tolérance).
    expect(compter([rappeleeSous(2.5, regle(24, 'heures'))], regle(24, 'heures'), regle(3, 'heures')))
      .toMatchObject({ aussitot: 1, secondsRappels: 1, aVenir: 0, perdus: 0 });
    // RDV dans 1 h, rappelé à 24 h : « 3 h avant » est passé de 2 h. Rien ne part, et l'ancien rappel a été donné : rien de perdu.
    expect(compter([rappeleeSous(1, regle(24, 'heures'))], regle(24, 'heures'), regle(3, 'heures')))
      .toEqual({ aVenir: 0, deplaces: 0, prochain: null, aussitot: 0, perdus: 0, dejaRappeles: 0, secondsRappels: 0 });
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

  it('🔴 lot D : une règle quittée perd le rappel d’un contact rappelé sous un AUTRE réglage, pas sous le sien', () => {
    const dates = [rappeleeSous(72, regle(2, 'jours')), rappeleeSous(72.5, regle(2, 'heures'))];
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
    const e = { aVenir: 1, deplaces: 1, prochain: { apres: new Date(NOW + 28 * H), avant: new Date(NOW + 6 * H) }, aussitot: 2, perdus: 1, dejaRappeles: 3, secondsRappels: 0 };
    expect(lignesEcheances(e, PARIS, true, false, NOW)).toEqual([
      entete,
      `1 rappel est à venir, dont 1 qui change d’heure : le prochain partira le ${heureEnMots(new Date(NOW + 28 * H), PARIS)} au lieu du ${heureEnMots(new Date(NOW + 6 * H), PARIS)}.`,
      '2 rappels partiraient aussitôt le clic : leur nouvelle heure est déjà passée, depuis peu.',
      '1 rappel ne partira pas : sa nouvelle heure est déjà passée, alors que l’ancienne était à venir.',
      '3 contacts déjà rappelés pour leur date sous ce même réglage (ou avant que les rappels ne suivent leur réglage) ne le seront pas de nouveau.',
    ]);
    expect(lignesEcheances({ aVenir: 0, deplaces: 0, prochain: null, aussitot: 0, perdus: 0, dejaRappeles: 0, secondsRappels: 0 }, PARIS, false, false, NOW))
      .toEqual([entete, 'Aucun rappel n’est prévu sur ce champ.']);
  });

  it('🔴 une lecture plafonnée dit « au moins » et ne nomme pas « le prochain » (la lecture n’est pas triée)', () => {
    const e = { aVenir: 1, deplaces: 1, prochain: { apres: new Date(NOW + 28 * H), avant: new Date(NOW + 6 * H) }, aussitot: 0, perdus: 0, dejaRappeles: 0, secondsRappels: 0 };
    expect(lignesEcheances(e, PARIS, true, true, NOW)).toEqual([entete, 'Au moins 1 rappel est à venir, dont 1 qui change d’heure.']);
  });

  it('🔴 lot D : les seconds rappels ont leur ligne, après les rappels à venir et ceux du clic', () => {
    const e = { aVenir: 3, deplaces: 0, prochain: null, aussitot: 1, perdus: 0, dejaRappeles: 0, secondsRappels: 2 };
    expect(lignesEcheances(e, PARIS, true, false, NOW)).toEqual([
      entete,
      '3 rappels sont à venir.',
      '1 rappel partirait aussitôt le clic : sa nouvelle heure est déjà passée, depuis peu.',
      'Parmi ces rappels, 2 vont à des contacts déjà rappelés pour leur date sous un autre réglage : ils le seront de nouveau.',
    ]);
    expect(lignesEcheances({ ...e, aVenir: 1, aussitot: 0, secondsRappels: 1 }, PARIS, true, true, NOW)).toEqual([
      entete,
      'Au moins 1 rappel est à venir.',
      'Parmi ces rappels, au moins 1 va à un contact déjà rappelé pour sa date sous un autre réglage : il le sera de nouveau.',
    ]);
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
    expect(page).toContain('1 contact déjà rappelé pour sa date sous ce même réglage (ou avant que les rappels ne suivent leur réglage) ne le sera pas de nouveau.');
    // Une heure plus tard, les nombres auraient bougé : le clic reste valable.
    m.horloge.now += H;
    const clic = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(clic.ok && clic.valeur.etat).toBe('faite');
  });

  it('🔴 lot D : la page dit qu’un contact rappelé sous l’ancien réglage le sera une seconde fois', async () => {
    const { m, dates } = monterOui();
    const now = m.horloge.now;
    // Le rappel allumé est « 2 jours avant » ; le RDV dans 20 h a été rappelé sous lui. Sous « 2 heures avant », il le sera
    // de nouveau, dans 18 h.
    dates.push(rappeleeSous(20, regle(2, 'jours'), now));
    const r = await proposer(m.deps, T, CSM, changer('avant_date', { fieldKey: 'rdv', delai: 2, unite: 'heures', sens: 'avant' }));
    if (!r.ok) throw new Error(r.erreur);
    const page = r.valeur.recapitulatif.join('\n');
    expect(page).toContain(`1 rappel est à venir : le prochain partira le ${heureEnMots(new Date(now + 18 * H), PARIS)}.`);
    expect(page).toContain('Parmi ces rappels, 1 va à un contact déjà rappelé pour sa date sous un autre réglage : il le sera de nouveau.');
    expect(page).not.toContain('ne le sera pas de nouveau');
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
