import { describe, it, expect } from 'vitest';
import { accepter, proposer, reprendre } from '../src/mise-en-ligne/mise-en-ligne';
import { heureEnMots } from '../src/automation/echeances';
import type { DepsEnvoisAuOui } from '../src/mise-en-ligne/envois';
import { envoisAuOuiInertes } from './routes-inertes';
import { ADMIN, AUTRE, CSM, T, WF, WF2, monter } from './mise-en-ligne-fixtures';
import { ACTION, ATTESTEE_LE, A_ALLUMEE, A_AUTRE, A_ETEINTE, monterAutomations } from './automation-faux';

/**
 * LES AUTOMATIONS AU OUI (lot 1 du CSM virtuel, B10, livraison 7d) : allumer une automation, ou changer une automation qui
 * reste allumée. L'outil prépare, un administrateur clique ; la page dit en mots ce qui la déclenche, le scénario lancé, ce
 * qui la borne et l'attestation marketing ; le clic rejoue le relevé, puis écrit le réglage MONTRÉ, entier, par la MÊME
 * fonction que l'écran Automation ; une reprise ne refait rien, et la limite de l'offre se dit.
 */
function monterOui(offre: 'business' | 'base' = 'business') {
  const a = monterAutomations();
  const envois: DepsEnvoisAuOui = { ...envoisAuOuiInertes, automations: a.oui };
  return { m: monter({ envois, offre }), ...a };
}
const regler = (automation: string, changements: Record<string, unknown>) =>
  [{ type: 'configuration_automation' as const, automation, changements }];

describe('allumer ou changer une automation au oui (CSM, B10, livraison 7d)', () => {
  it('🔴 la page dit en mots ce qui la déclenche, le scénario, ce qui la borne et l’attestation ; le clic écrit le réglage montré, entier, une fois', async () => {
    const { m, store } = monterOui();
    const ligne = store.lignes.get(A_ALLUMEE)!;
    ligne.enabled = false;
    ligne.accordMarketing = { par: 'u-admin', email: 'admin@exemple.fr', le: ATTESTEE_LE };
    const r = await proposer(m.deps, T, CSM, regler(A_ALLUMEE, { enabled: true }));
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.libelle).toBe('Allumer l’automation');
    expect(r.valeur.recapitulatif).toEqual([
      'L’automation « Rappel » s’allume dès votre clic : elle lancera son scénario toute seule, sans autre relecture.',
      'Ce qui la déclenche : 2 jours avant la date du champ « Rendez-vous » d’un contact.',
      'Le scénario qu’elle lance, pour le contact concerné : « Qualification ».',
      'Ce déclencheur lance le scénario sans que le client ait écrit : le bloc « Accueil » partirait hors de la fenêtre de 24 h et Meta le refuserait. Faites-le précéder d’un template.',
      // Un rappel par date ET par réglage (lot D, décision de Julien du 2026-12-07).
      'Pour un même contact, elle part une fois par date enregistrée et par réglage : un autre délai, sens ou champ le rappelle de nouveau.',
      'Au plus 200 déclenchements par heure : au-delà, les suivants de l’heure sont ignorés.',
      'Accord marketing attesté par admin@exemple.fr le lundi 2 novembre 2026 à 10:30 : chaque contact qu’elle touche est inscrit comme ayant donné son accord.',
      // Les échéances que le clic déplace (pilote Calendly du CSM, lot B) : aucune date sur le champ dans ce montage.
      `Les rappels de cette automation, comptés à la préparation (${heureEnMots(new Date(m.horloge.now), 'Europe/Paris')}) :`,
      'Aucun rappel n’est prévu sur ce champ.',
    ]);
    expect(store.ecritures).toEqual([]);
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'automation_modifiee' } }] });
    // 🔴 Le réglage écrit est celui montré, entier, et jamais la case d'accord : son tampon reste celui d'origine.
    expect(store.ecritures).toEqual([{
      id: A_ALLUMEE,
      patch: {
        name: 'Rappel', enabled: true, triggerKind: 'avant_date', triggerConfig: { fieldKey: 'rdv', delai: 2, unite: 'jours', sens: 'avant' },
        workflowId: WF, cooldownSeconds: null,
      },
    }]);
    expect(store.lignes.get(A_ALLUMEE)).toMatchObject({ enabled: true, accordMarketing: { par: 'u-admin', le: ATTESTEE_LE } });
    await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(store.ecritures).toHaveLength(1);
  });

  it('🔴 une automation allumée qu’on change : la page dit ce qui change, le délai par défaut, et le clic le fait', async () => {
    const { m, store } = monterOui();
    store.lignes.get(A_ETEINTE)!.enabled = true;
    const r = await proposer(m.deps, T, CSM, regler(A_ETEINTE, { triggerKind: 'keyword', triggerConfig: { keywords: ['devis'], mode: 'equals' } }));
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.libelle).toBe('Modifier l’automation');
    expect(r.valeur.recapitulatif).toEqual([
      'L’automation « Demande RDV » reste allumée, et change dès votre clic : le réglage de son déclencheur.',
      'Ce qui la déclenche : un message du contact exactement égal à « devis » (majuscules et accents ignorés).',
      'Le scénario qu’elle lance, pour le contact concerné : « Qualification ».',
      'Un même contact ne relance pas le scénario avant 1 heure (le délai par défaut).',
      'Au plus 200 déclenchements par heure : au-delà, les suivants de l’heure sont ignorés.',
    ]);
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'automation_modifiee' } }] });
    expect(store.lignes.get(A_ETEINTE)!.triggerConfig).toEqual({ keywords: ['devis'], mode: 'equals' });
  });

  it('chaque déclencheur se dit en mots : une action de l’agent, un scénario jamais publié, ses conditions, son bloc de départ, sans anti-rebond ni plafond', async () => {
    const { m, store } = monterOui();
    const ligne = store.lignes.get(A_ETEINTE)!;
    ligne.startNodeId = 'b';
    ligne.maxFiresPerHour = 0;
    ligne.conditionGroup = { match: 'any', clauses: [{ kind: 'tag', op: 'has', tag: 'vip' }, { kind: 'business_hours', op: 'within' }] };
    const r = await proposer(m.deps, T, CSM, regler(A_ETEINTE, {
      enabled: true, triggerKind: 'agent_action', triggerConfig: { actionId: ACTION }, workflowId: WF2, cooldownSeconds: 0,
    }));
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.recapitulatif).toEqual([
      'L’automation « Demande RDV » s’allume dès votre clic : elle lancera son scénario toute seule, sans autre relecture.',
      'Ce qui change aussi : son déclencheur, le réglage de son déclencheur, le scénario lancé, l’anti-rebond.',
      'Ce qui la déclenche : l’action « résiliation » de l’agent IA « Accueil ».',
      'Le scénario qu’elle lance, pour le contact concerné : « Relance ».',
      'Ce scénario n’est pas publié : elle ne lance rien tant qu’il ne l’est pas.',
      'Le scénario démarre à un bloc précis, pas à son début.',
      'Elle ne part que pour les contacts qui remplissent au moins une de ses 2 conditions, posées hors de l’écran Automation.',
      'Aucun anti-rebond : chaque déclenchement relance le scénario, même pour un contact qui vient de le recevoir.',
      'Aucun plafond horaire : rien ne borne le nombre de contacts qu’elle touche en une heure.',
    ]);
  });

  it('🔴 une relance Calendly se dit par son invitation (le bloc et le scénario par leurs noms), sans anti-rebond, et ne relance jamais par son propre scénario', async () => {
    const { m } = monterOui();
    const relance = { invitationWorkflowId: WF, invitationNodeId: 'r', delai: 24, unite: 'heures' };
    const r = await proposer(m.deps, T, CSM, regler(A_ETEINTE, {
      enabled: true, triggerKind: 'calendly_sans_rdv', triggerConfig: relance, workflowId: WF2, cooldownSeconds: null,
    }));
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.recapitulatif).toContain(
      'Ce qui la déclenche : aucun rendez-vous Calendly pris 24 heures après l’envoi du bloc « Accueil » du scénario « Qualification » : '
      + 'l’agenda est relu juste avant, et un état inconnu suspend la relance.',
    );
    expect(r.valeur.recapitulatif.some((l) => /anti-rebond/i.test(l))).toBe(false);
    // Une relance part une fois par contact, pas « une fois par date » (relecture du lot C).
    expect(r.valeur.recapitulatif).toContain('Pour un même contact, elle ne relance qu’une fois, tant qu’il n’a pas réservé depuis.');
    expect(r.valeur.recapitulatif.some((l) => l.includes('par date enregistrée'))).toBe(false);
    // Son propre scénario d'invitation : refusé par la MÊME règle que l'écran.
    const boucle = await proposer(m.deps, T, CSM, regler(A_ETEINTE, {
      enabled: true, triggerKind: 'calendly_sans_rdv', triggerConfig: relance, workflowId: WF, cooldownSeconds: null,
    }));
    expect(boucle.ok).toBe(false);
    if (!boucle.ok) expect(boucle.erreur).toContain('différent du scénario d’invitation');
  });

  it('🔴 un réglage changé entre la préparation et le clic : rien n’est écrit, il faut un nouveau bouton', async () => {
    const { m, store } = monterOui();
    const r = await proposer(m.deps, T, CSM, regler(A_ETEINTE, { enabled: true }));
    if (!r.ok) throw new Error(r.erreur);
    store.lignes.get(A_ETEINTE)!.triggerConfig = { keywords: ['tout'], mode: 'contains' };
    expect(await accepter(m.deps, T, r.valeur.id, ADMIN)).toMatchObject({ ok: false, statut: 409 });
    expect(store.ecritures).toEqual([]);
    expect(store.lignes.get(A_ETEINTE)!.enabled).toBe(false);
  });

  it('🔴 le MÊME réglage changé entre la préparation et le clic (une correction faite entre-temps) : l’ancien bouton ne la défait pas', async () => {
    const { m, store } = monterOui();
    const r = await proposer(m.deps, T, CSM, regler(A_ALLUMEE, {
      triggerKind: 'avant_date', triggerConfig: { fieldKey: 'rdv', delai: 12, unite: 'heures', sens: 'avant' },
    }));
    if (!r.ok) throw new Error(r.erreur);
    // L'écran règle le même déclencheur entre-temps : le bouton écrirait encore « 12 heures », mais il partait de « 2 jours ».
    store.lignes.get(A_ALLUMEE)!.triggerConfig = { fieldKey: 'rdv', delai: 6, unite: 'heures', sens: 'avant' };
    expect(await accepter(m.deps, T, r.valeur.id, ADMIN)).toMatchObject({ ok: false, statut: 409 });
    expect(store.ecritures).toEqual([]);
  });

  it('🔴 un réglage changé entre le clic et l’exécution (la console, au même instant) : le relevé rejoué le voit, rien n’est écrit', async () => {
    const { m, store, oui } = monterOui();
    const r = await proposer(m.deps, T, CSM, regler(A_ETEINTE, { enabled: true }));
    if (!r.ok) throw new Error(r.erreur);
    // Le relevé du clic lit l'automation, puis son scénario : le changement arrive juste après, avant l'exécution.
    const lire = oui.scenario;
    let premier = true;
    oui.scenario = async (t, id) => {
      const s = await lire(t, id);
      if (premier) { premier = false; store.lignes.get(A_ETEINTE)!.triggerConfig = { keywords: ['tout'], mode: 'contains' }; }
      return s;
    };
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'modifiee' } }] });
    expect(store.ecritures).toEqual([]);
    expect(store.lignes.get(A_ETEINTE)!.enabled).toBe(false);
  });

  it('🔴 une reprise qui trouve le réglage en place (une coupure après l’écriture) : « déjà réglée », rien n’est réécrit', async () => {
    const { m, store } = monterOui();
    const r = await proposer(m.deps, T, CSM, regler(A_ETEINTE, { enabled: true }));
    if (!r.ok) throw new Error(r.erreur);
    const ecrire = store.update.bind(store);
    let coupe = true;
    store.update = async (...args: Parameters<typeof ecrire>) => {
      const ok = await ecrire(...args);
      if (coupe) { coupe = false; throw new Error('coupure après l’écriture'); }
      return ok;
    };
    const coupee = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(coupee.ok && coupee.valeur.etat).toBe('interrompue');
    const v = await reprendre(m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'automation_deja_modifiee' } }] });
    expect(store.ecritures).toHaveLength(1);
  });

  it('le bloc de départ se nomme, dans la version publiée que l’automation lance', async () => {
    const { m, store } = monterOui();
    store.lignes.get(A_ETEINTE)!.startNodeId = 'r';
    const r = await proposer(m.deps, T, CSM, regler(A_ETEINTE, { enabled: true }));
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.recapitulatif).toContain('Le scénario démarre au bloc « Accueil », pas à son début.');
  });

  it('🔴 le oui ne change pas la portée d’une attestation, même sur une demande forgée', async () => {
    const { m, store } = monterOui();
    store.lignes.get(A_ALLUMEE)!.accordMarketing = { par: 'u-admin', email: 'admin@exemple.fr', le: ATTESTEE_LE };
    expect(await proposer(m.deps, T, CSM, regler(A_ALLUMEE, {
      triggerKind: 'avant_date', triggerConfig: { fieldKey: 'rdv', delai: 5, unite: 'jours', sens: 'avant' },
    }))).toMatchObject({ ok: false, statut: 409, erreur: expect.stringContaining('attestation') });
    expect(await proposer(m.deps, T, CSM, regler(A_ALLUMEE, { cooldownSeconds: 7200 }))).toMatchObject({ ok: true });
  });

  it('le délai par défaut d’un risque élevé est le sien : 30 jours', async () => {
    const { m } = monterOui();
    const r = await proposer(m.deps, T, CSM, regler(A_ETEINTE, { enabled: true, triggerKind: 'risque_eleve', triggerConfig: {} }));
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.recapitulatif).toContain('Un même contact ne relance pas le scénario avant 30 jours (le délai par défaut).');
    expect(r.valeur.recapitulatif).toContain('Ce qui la déclenche : le passage d’un contact en risque élevé de désengagement.');
  });

  it('🔴 un espace redescendu en Free entre le clic et la reprise : rien ne s’allume', async () => {
    const { m, store } = monterOui();
    const r = await proposer(m.deps, T, CSM, regler(A_ETEINTE, { enabled: true }));
    if (!r.ok) throw new Error(r.erreur);
    // Une panne AVANT l'écriture, une fois : l'exécution s'interrompt sans rien avoir écrit.
    const ecrire = store.update.bind(store);
    let coupe = true;
    store.update = async (...args: Parameters<typeof ecrire>) => {
      if (coupe) { coupe = false; throw new Error('coupure avant l’écriture'); }
      return ecrire(...args);
    };
    const coupee = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(coupee.ok && coupee.valeur.etat).toBe('interrompue');
    m.offre.valeur = 'base';
    const v = await reprendre(m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'plan_feature_unavailable' } }] });
    expect(store.lignes.get(A_ETEINTE)!.enabled).toBe(false);
  });

  it('🔴 la limite d’automations allumées de l’offre : le clic le dit, rien n’est allumé', async () => {
    const { m, store } = monterOui();
    store.limite = 1;
    const r = await proposer(m.deps, T, CSM, regler(A_ETEINTE, { enabled: true }));
    if (!r.ok) throw new Error(r.erreur);
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'plan_limit_reached' } }] });
    expect(store.lignes.get(A_ETEINTE)!.enabled).toBe(false);
  });

  it('🔴 rien ne se prépare pour une automation d’un autre espace, un réglage refusé par l’écran, ou un changement qui ne fait rien partir', async () => {
    const { m, store } = monterOui();
    expect(await proposer(m.deps, T, CSM, regler(A_AUTRE, { enabled: true }))).toMatchObject({ ok: false, statut: 404 });
    expect(await proposer(m.deps, AUTRE, CSM, regler(A_ETEINTE, { enabled: true }))).toMatchObject({ ok: false, statut: 404 });
    expect(await proposer(m.deps, T, CSM, regler('pas-un-id', { enabled: true }))).toMatchObject({ ok: false, statut: 404 });
    // Les MÊMES contrôles que l'écran : un mot-clé vide ne partirait jamais, un champ qui n'est pas une date non plus.
    expect(await proposer(m.deps, T, CSM, regler(A_ETEINTE, { enabled: true, triggerKind: 'keyword', triggerConfig: { keywords: [' '] } })))
      .toMatchObject({ ok: false, statut: 400, erreur: 'au moins un mot-clé non vide est requis' });
    expect(await proposer(m.deps, T, CSM, regler(A_ETEINTE, {
      enabled: true, triggerKind: 'avant_date', triggerConfig: { fieldKey: 'ville', delai: 1, unite: 'jours', sens: 'avant' },
    }))).toMatchObject({ ok: false, statut: 400, erreur: 'fieldKey doit désigner un champ « date et heure »' });
    // 🔴 La case d'accord ne passe jamais par le oui : elle atteste au nom de l'admin qui la coche, dans la console.
    expect(await proposer(m.deps, T, CSM, regler(A_ETEINTE, { enabled: true, accordMarketing: true }))).toMatchObject({ ok: false, statut: 400 });
    // Éteindre, ou renommer une automation allumée, se fait directement : le oui ne sert qu'à ce qui part.
    expect(await proposer(m.deps, T, CSM, regler(A_ALLUMEE, { enabled: false }))).toMatchObject({ ok: false, statut: 409 });
    expect(await proposer(m.deps, T, CSM, regler(A_ALLUMEE, { name: 'Rappel J-2' }))).toMatchObject({ ok: false, statut: 409 });
    expect(store.ecritures).toEqual([]);
  });

  it('🔴 en Free, rien ne se prépare : les automations sont un écran de la console', async () => {
    const { m } = monterOui('base');
    expect(await proposer(m.deps, T, CSM, regler(A_ETEINTE, { enabled: true }))).toMatchObject({ ok: false, statut: 402 });
  });
});
