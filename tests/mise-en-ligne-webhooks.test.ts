import { describe, it, expect } from 'vitest';
import { accepter, proposer, reprendre } from '../src/mise-en-ligne/mise-en-ligne';
import type { DepsEnvoisAuOui } from '../src/mise-en-ligne/envois';
import { envoisAuOuiInertes } from './routes-inertes';
import { ADMIN, AUTRE, CSM, T, monter } from './mise-en-ligne-fixtures';
import { FauxDepotWebhooks, SCN, SCN2, WH } from './webhooks-entrants-faux';

/**
 * LES WEBHOOKS ENTRANTS AU OUI (lot 1 du CSM virtuel, B10, livraison 7a) : un changement d'un webhook qui envoie (brancher
 * un scénario, l'allumer, changer ce qu'il range), sa suppression et le retrait de son secret. L'outil prépare, un
 * administrateur clique ; le clic relit le webhook DANS l'espace et passe par les MÊMES fonctions que l'écran Webhooks
 * (un faux dont les méthodes lisent `this`), au nom de l'administrateur qui clique ; une reprise ne refait rien.
 */
function monterWebhooks() {
  const depot = new FauxDepotWebhooks();
  const envois: DepsEnvoisAuOui = { ...envoisAuOuiInertes, webhooks: { depot, baseUrl: async () => 'https://api.example' } };
  return { m: monter({ envois, offre: 'business' }), depot };
}
const brancher = (changements: Record<string, unknown>) => [{ type: 'configuration_webhook' as const, webhook: WH, changements }];

describe('changer un webhook qui envoie, au oui (CSM, B10, livraison 7a)', () => {
  it('🔴 brancher un scénario : préparé sans rien écrire, la page dit ce que chaque appel fera ; le clic branche, au nom de l’admin, une fois', async () => {
    const { m, depot } = monterWebhooks();
    const r = await proposer(m.deps, T, CSM, brancher({ workflowId: SCN }));
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.libelle).toBe('Brancher le scénario');
    expect(r.valeur.recapitulatif).toEqual([
      'Ce qui change : le scénario lancé.',
      'Dès votre clic, chaque appel du webhook « Formulaire du site » lance le scénario « Bienvenue » : le contact que l’appel désigne reçoit ses messages.',
      'Le contact n’a pas forcément écrit récemment : le scénario doit commencer par un modèle approuvé, sinon il est refusé au démarrage.',
      'Un même contact ne relance pas le scénario avant l’anti-rebond par défaut des automations.',
      'Il range 2 valeurs du contenu reçu, dont le téléphone, qui désigne le contact.',
      'Un numéro inconnu crée une fiche de contact.',
      'Les contacts qu’il touche sont déclarés consentants au marketing, sur votre attestation.',
      'Sans secret, quiconque connaît son adresse peut l’appeler.',
    ]);
    expect(depot.appels).toEqual([]);
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'webhook_modifie' } }] });
    expect(depot.lignes.get(WH)!.workflowId).toBe(SCN);
    expect(m.audit.filter((a) => a.action === 'webhook.modifie')).toEqual([{ action: 'webhook.modifie', userId: ADMIN.userId, detail: { workflowId: SCN } }]);
    await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(depot.appels).toEqual([`update ${SCN} allume`]);
  });

  it('🔴 la page dit un scénario non publié, un bloc de départ, l’anti-rebond, une campagne nourrie, le secret, ce qui n’est pas consenti', async () => {
    const { m, depot } = monterWebhooks();
    const l = depot.lignes.get(WH)!;
    Object.assign(l, { hasSecret: true, createContact: false, optIn: false, mapping: [{ chemin: 'email', cible: 'field:email' }] });
    depot.campagne = 'Promo « de Noël »';
    const r = await proposer(m.deps, T, CSM, brancher({ workflowId: SCN2, startNodeId: 'n-2', cooldownSeconds: 2 * 86400 }));
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.recapitulatif).toEqual([
      'Ce qui change : le scénario lancé, le bloc de départ, l’anti-rebond.',
      'Dès votre clic, chaque appel du webhook « Formulaire du site » lance le scénario « Relance » : le contact que l’appel désigne reçoit ses messages.',
      'Ce scénario n’est pas publié : il ne fait rien tant qu’il ne l’est pas.',
      'Le contact n’a pas forcément écrit récemment : le scénario doit commencer par un modèle approuvé, sinon il est refusé au démarrage.',
      'Le scénario démarre à un bloc précis, pas à son début.',
      'Un même contact ne relance pas le scénario avant 2 jours.',
      // Le nom saisi perd ce qui le ferait passer pour autre chose.
      'La campagne « Promo de Noël » se nourrit de ce webhook : chaque contact qu’il fait entrer la reçoit, tant qu’elle tourne.',
      'Aucune valeur ne désigne le téléphone : ses appels ne touchent aucun contact.',
      'Un numéro inconnu ne crée rien : seuls les contacts déjà connus sont touchés.',
      'Il ne déclare aucun consentement : les fiches qu’il crée sont écartées des campagnes marketing.',
      'Seul un appel qui porte son secret (en-tête X-Webhook-Secret) est accepté.',
    ]);
    const zero = await proposer(m.deps, T, CSM, brancher({ workflowId: SCN, cooldownSeconds: 0 }));
    expect(zero.ok && zero.valeur.recapitulatif).toContain('Aucun anti-rebond : chaque appel relance le scénario, même pour un contact qui vient de le recevoir.');
    const heures = await proposer(m.deps, T, CSM, brancher({ workflowId: SCN, cooldownSeconds: 5400 }));
    expect(heures.ok && heures.valeur.recapitulatif).toContain('Un même contact ne relance pas le scénario avant 90 minutes.');
  });

  it('🔴 le bouton nomme le geste : allumer un webhook qui lance un scénario, changer ce qu’il range', async () => {
    const { m, depot } = monterWebhooks();
    Object.assign(depot.lignes.get(WH)!, { workflowId: SCN, enabled: false });
    const allumer = await proposer(m.deps, T, CSM, brancher({ enabled: true }));
    expect(allumer.ok && allumer.valeur.libelle).toBe('Allumer le webhook');
    depot.lignes.get(WH)!.enabled = true;
    const ranger = await proposer(m.deps, T, CSM, brancher({ mapping: [{ chemin: 'tel', cible: 'sys:phone' }] }));
    expect(ranger.ok && ranger.valeur.libelle).toBe('Modifier le webhook');
    expect(ranger.ok && ranger.valeur.recapitulatif).toContain('Il range 1 valeur du contenu reçu, dont le téléphone, qui désigne le contact.');
  });

  it('🔴 changer ce que range un webhook qui lance un scénario : le clic écrit le mapping, au nom de l’admin', async () => {
    const { m, depot } = monterWebhooks();
    depot.lignes.get(WH)!.workflowId = SCN;
    const r = await proposer(m.deps, T, CSM, brancher({ mapping: [{ chemin: 'tel', cible: 'sys:phone' }] }));
    if (!r.ok) throw new Error(r.erreur);
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'webhook_modifie' } }] });
    expect(depot.lignes.get(WH)!.mapping).toEqual([{ chemin: 'tel', cible: 'sys:phone' }]);
  });

  it('🔴 un webhook inconnu ou d’un autre espace, un scénario inconnu, un réglage invalide : rien ne se prépare', async () => {
    const { m, depot } = monterWebhooks();
    expect(await proposer(m.deps, T, CSM, [{ type: 'configuration_webhook', webhook: 'pas-un-uuid', changements: { workflowId: SCN } }])).toMatchObject({ ok: false, statut: 404 });
    expect(await proposer(m.deps, AUTRE, CSM, brancher({ workflowId: SCN }))).toMatchObject({ ok: false, statut: 404 });
    expect(await proposer(m.deps, T, CSM, brancher({ workflowId: '99999999-9999-4999-8999-999999999999' }))).toMatchObject({ ok: false, statut: 400 });
    expect(await proposer(m.deps, T, CSM, brancher({ workflowId: 'pas-un-uuid' }))).toMatchObject({ ok: false, statut: 400 });
    expect(await proposer(m.deps, T, CSM, brancher({ workflowId: SCN, cooldownSeconds: -1 }))).toMatchObject({ ok: false, statut: 400 });
    expect(depot.appels).toEqual([]);
  });

  it('🔴 ce qui bouge à chaque appel ne rend pas le clic caduc ; un réglage changé dans la console, si', async () => {
    const { m, depot } = monterWebhooks();
    const r = await proposer(m.deps, T, CSM, brancher({ workflowId: SCN }));
    if (!r.ok) throw new Error(r.erreur);
    // Un appel arrive entre la préparation et le clic.
    Object.assign(depot.lignes.get(WH)!, { lastPayload: { autre: 1 }, lastReceivedAt: '2026-11-30T09:00:00.000Z', contactsCreated: 9 });
    expect(await accepter(m.deps, T, r.valeur.id, ADMIN)).toMatchObject({ ok: true, valeur: { etat: 'faite' } });
    const r2 = await proposer(m.deps, T, CSM, brancher({ workflowId: SCN2 }));
    if (!r2.ok) throw new Error(r2.erreur);
    depot.lignes.get(WH)!.createContact = false;
    expect(await accepter(m.deps, T, r2.valeur.id, ADMIN)).toMatchObject({ ok: false, statut: 409 });
    expect(depot.lignes.get(WH)!.workflowId).toBe(SCN);
  });

  it('🔴 une reprise après une coupure, le réglage déjà écrit : « déjà modifié », rien n’est refait ni journalisé', async () => {
    const { m, depot } = monterWebhooks();
    depot.panne = true;
    const r = await proposer(m.deps, T, CSM, brancher({ workflowId: SCN }));
    if (!r.ok) throw new Error(r.erreur);
    const coupee = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(coupee.ok && coupee.valeur.etat).toBe('interrompue');
    const v = await reprendre(m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'webhook_deja_modifie' } }] });
    expect(depot.appels).toEqual([`update ${SCN} allume`]);
  });

  it('🔴 une reprise qui trouve le webhook changé depuis (un secret retiré) n’écrit rien : le geste se prépare à nouveau', async () => {
    const { m, depot } = monterWebhooks();
    depot.lignes.get(WH)!.hasSecret = true;
    depot.panneAvant = true;
    const r = await proposer(m.deps, T, CSM, brancher({ workflowId: SCN }));
    if (!r.ok) throw new Error(r.erreur);
    await accepter(m.deps, T, r.valeur.id, ADMIN);
    depot.lignes.get(WH)!.hasSecret = false;
    const v = await reprendre(m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'modifiee' } }] });
    expect(depot.lignes.get(WH)!.workflowId).toBeNull();
  });

  it('🔴 un changement glissé entre le relevé rejoué et l’écriture ne s’y ajoute pas : le clic écrit le réglage montré', async () => {
    const { m, depot } = monterWebhooks();
    const r = await proposer(m.deps, T, CSM, brancher({ workflowId: SCN }));
    if (!r.ok) throw new Error(r.erreur);
    // La 1re lecture de la campagne après la préparation est celle du clic, la 2e celle du relevé rejoué à l'exécution :
    // juste après, un appel concurrent coupe la création des numéros inconnus.
    let k = 0;
    depot.apresCampagne = () => { if (++k === 2) depot.lignes.get(WH)!.createContact = false; };
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'webhook_modifie' } }] });
    expect(depot.lignes.get(WH)).toMatchObject({ workflowId: SCN, createContact: true });
  });

  it('🔴 une reprise, le réglage écrit puis le webhook renommé depuis : « déjà modifié », pas « rien fait »', async () => {
    const { m, depot } = monterWebhooks();
    depot.panne = true;
    const r = await proposer(m.deps, T, CSM, brancher({ workflowId: SCN }));
    if (!r.ok) throw new Error(r.erreur);
    await accepter(m.deps, T, r.valeur.id, ADMIN);
    depot.lignes.get(WH)!.name = 'Renommé';
    const v = await reprendre(m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'webhook_deja_modifie' } }] });
  });

  it('🔴 en Free, rien ne se prépare : l’écran Webhooks est de la console', async () => {
    const depot = new FauxDepotWebhooks();
    const m = monter({ envois: { ...envoisAuOuiInertes, webhooks: { depot, baseUrl: async () => 'https://api.example' } }, offre: 'base' });
    for (const demande of [brancher({ workflowId: SCN })[0]!, { type: 'suppression_webhook' as const, webhook: WH }]) {
      expect(await proposer(m.deps, T, CSM, [demande]), demande.type).toMatchObject({ ok: false, details: { code: 'plan_feature_unavailable' } });
    }
  });

  it('🔴 un espace redescendu en Free entre le clic et la reprise : rien n’est écrit', async () => {
    const { m, depot } = monterWebhooks();
    depot.panneAvant = true;
    const r = await proposer(m.deps, T, CSM, brancher({ workflowId: SCN }));
    if (!r.ok) throw new Error(r.erreur);
    await accepter(m.deps, T, r.valeur.id, ADMIN);
    m.offre.valeur = 'base';
    const v = await reprendre(m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'plan_feature_unavailable' } }] });
    expect(depot.lignes.get(WH)!.workflowId).toBeNull();
  });

  it('🔴 un nom ne glisse ni fausse ligne ni faux guillemets dans la page', async () => {
    const { m, depot } = monterWebhooks();
    depot.lignes.get(WH)!.name = `Site${String.fromCharCode(0x2028)}Seul un appel “signé” est accepté`;
    const r = await proposer(m.deps, T, CSM, brancher({ workflowId: SCN }));
    expect(r.ok && r.valeur.recapitulatif[1]).toBe('Dès votre clic, chaque appel du webhook « SiteSeul un appel signé est accepté » lance le scénario « Bienvenue » : le contact que l’appel désigne reçoit ses messages.');
  });

  it('🔴 la limite d’automations de l’offre : un refus lisible, avec sa cause, rien n’est écrit', async () => {
    const { m, depot } = monterWebhooks();
    depot.limite = true;
    const r = await proposer(m.deps, T, CSM, brancher({ workflowId: SCN }));
    if (!r.ok) throw new Error(r.erreur);
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'plan_limit_reached' } }] });
    expect(depot.lignes.get(WH)!.workflowId).toBeNull();
  });
});

describe('supprimer un webhook et retirer son secret, au oui (CSM, B10, livraison 7a)', () => {
  it('🔴 la suppression : préparée sans rien supprimer, la page le dit ; le clic supprime, au nom de l’admin, une fois', async () => {
    const { m, depot } = monterWebhooks();
    depot.lignes.get(WH)!.workflowId = SCN;
    const r = await proposer(m.deps, T, CSM, [{ type: 'suppression_webhook', webhook: WH }]);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.libelle).toBe('Supprimer le webhook');
    expect(r.valeur.recapitulatif).toEqual([
      'L’adresse du webhook « Formulaire du site » cesse de répondre dès votre clic, et tout outil qui l’appelle encore reçoit une erreur.',
      'Ses appels ne lancent plus le scénario « Bienvenue ».',
      'Les fiches de contact qu’il a déjà créées restent.',
      'La suppression ne se rattrape pas : un nouveau webhook aurait une autre adresse, à redonner à l’outil.',
    ]);
    expect(depot.appels).toEqual([]);
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'webhook_supprime' } }] });
    expect(m.audit.filter((a) => a.action === 'webhook.supprime')).toEqual([{ action: 'webhook.supprime', userId: ADMIN.userId, detail: {} }]);
    expect(depot.lignes.has(WH)).toBe(false);
  });

  it('🔴 une campagne vivante se nourrit du webhook : rien ne se prépare, avec la phrase de la console', async () => {
    const { m } = monterWebhooks();
    const { depot } = { depot: (m.deps.envois as DepsEnvoisAuOui).webhooks.depot as FauxDepotWebhooks };
    depot.campagne = 'Promo de Noël';
    expect(await proposer(m.deps, T, CSM, [{ type: 'suppression_webhook', webhook: WH }])).toMatchObject({
      ok: false, statut: 409, erreur: 'La campagne « Promo de Noël » se nourrit de ce webhook. Arrêtez-la avant de supprimer l\'adresse.',
    });
  });

  it('🔴 renommé entre la préparation et le clic : le clic est caduc ; une reprise après la suppression faite : « déjà supprimé »', async () => {
    const { m, depot } = monterWebhooks();
    const r = await proposer(m.deps, T, CSM, [{ type: 'suppression_webhook', webhook: WH }]);
    if (!r.ok) throw new Error(r.erreur);
    depot.lignes.get(WH)!.name = 'Autre';
    expect(await accepter(m.deps, T, r.valeur.id, ADMIN)).toMatchObject({ ok: false, statut: 409 });
    expect(depot.lignes.has(WH)).toBe(true);
    depot.panne = true;
    const r2 = await proposer(m.deps, T, CSM, [{ type: 'suppression_webhook', webhook: WH }]);
    if (!r2.ok) throw new Error(r2.erreur);
    await accepter(m.deps, T, r2.valeur.id, ADMIN);
    const v = await reprendre(m.deps, T, r2.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'webhook_deja_supprime' } }] });
    expect(depot.appels).toEqual(['remove']);
  });

  it('🔴 une reprise de la suppression qui trouve le webhook renommé depuis ne supprime rien', async () => {
    const { m, depot } = monterWebhooks();
    depot.panneAvant = true;
    const r = await proposer(m.deps, T, CSM, [{ type: 'suppression_webhook', webhook: WH }]);
    if (!r.ok) throw new Error(r.erreur);
    await accepter(m.deps, T, r.valeur.id, ADMIN);
    depot.lignes.get(WH)!.name = 'Autre';
    const v = await reprendre(m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'modifiee' } }] });
    expect(depot.lignes.has(WH)).toBe(true);
  });

  it('🔴 une reprise du retrait du secret : déjà retiré, « déjà sans secret » ; renommé depuis, rien n’est retiré', async () => {
    const { m, depot } = monterWebhooks();
    depot.lignes.get(WH)!.hasSecret = true;
    depot.panne = true;
    const r = await proposer(m.deps, T, CSM, [{ type: 'retrait_secret_webhook', webhook: WH }]);
    if (!r.ok) throw new Error(r.erreur);
    await accepter(m.deps, T, r.valeur.id, ADMIN);
    const v = await reprendre(m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'secret_deja_retire' } }] });
    expect(depot.appels).toEqual(['clearSecret']);
    depot.lignes.get(WH)!.hasSecret = true;
    depot.panneAvant = true;
    const r2 = await proposer(m.deps, T, CSM, [{ type: 'retrait_secret_webhook', webhook: WH }]);
    if (!r2.ok) throw new Error(r2.erreur);
    await accepter(m.deps, T, r2.valeur.id, ADMIN);
    depot.lignes.get(WH)!.name = 'Autre';
    const v2 = await reprendre(m.deps, T, r2.valeur.id);
    expect(v2.ok && v2.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'modifiee' } }] });
    expect(depot.lignes.get(WH)!.hasSecret).toBe(true);
  });

  it('🔴 une reprise du retrait qui trouve le webhook rallumé depuis (la page le disait éteint) ne retire rien', async () => {
    const { m, depot } = monterWebhooks();
    Object.assign(depot.lignes.get(WH)!, { hasSecret: true, enabled: false, workflowId: SCN });
    depot.panneAvant = true;
    const r = await proposer(m.deps, T, CSM, [{ type: 'retrait_secret_webhook', webhook: WH }]);
    if (!r.ok) throw new Error(r.erreur);
    await accepter(m.deps, T, r.valeur.id, ADMIN);
    depot.lignes.get(WH)!.enabled = true;
    const v = await reprendre(m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'modifiee' } }] });
    expect(depot.lignes.get(WH)!.hasSecret).toBe(true);
  });

  it('🔴 le retrait du secret : sans secret, rien ne se prépare ; la page dit que l’adresse seule ouvre la porte ; le clic retire', async () => {
    const { m, depot } = monterWebhooks();
    expect(await proposer(m.deps, T, CSM, [{ type: 'retrait_secret_webhook', webhook: WH }])).toMatchObject({ ok: false, statut: 409 });
    Object.assign(depot.lignes.get(WH)!, { hasSecret: true, workflowId: SCN });
    const r = await proposer(m.deps, T, CSM, [{ type: 'retrait_secret_webhook', webhook: WH }]);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.libelle).toBe('Retirer le secret');
    expect(r.valeur.recapitulatif).toEqual([
      'Le webhook « Formulaire du site » accepte dès votre clic tout appel à son adresse, sans secret : quiconque la connaît peut faire partir des messages vers les contacts que ses appels désignent.',
      'Chaque appel lance le scénario « Bienvenue ».',
      'Un secret se repose depuis la page du webhook.',
    ]);
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'secret_retire' } }] });
    expect(depot.lignes.get(WH)!.hasSecret).toBe(false);
    expect(m.audit.filter((a) => a.action === 'webhook.secret_change')).toEqual([{ action: 'webhook.secret_change', userId: ADMIN.userId, detail: { pose: false } }]);
  });

  it('🔴 sans scénario ni campagne, la page dit que l’adresse seule écrit des fiches ; éteint, que ses appels sont refusés', async () => {
    const { m, depot } = monterWebhooks();
    Object.assign(depot.lignes.get(WH)!, { hasSecret: true });
    const r = await proposer(m.deps, T, CSM, [{ type: 'retrait_secret_webhook', webhook: WH }]);
    expect(r.ok && r.valeur.recapitulatif[0]).toBe('Le webhook « Formulaire du site » accepte dès votre clic tout appel à son adresse, sans secret : quiconque la connaît peut créer ou modifier des fiches de contact.');
    Object.assign(depot.lignes.get(WH)!, { enabled: false, workflowId: SCN });
    const e = await proposer(m.deps, T, CSM, [{ type: 'retrait_secret_webhook', webhook: WH }]);
    expect(e.ok && e.valeur.recapitulatif).toEqual([
      'Le webhook « Formulaire du site » accepte dès votre clic tout appel à son adresse, sans secret : quiconque la connaît peut créer ou modifier des fiches de contact.',
      'Il est éteint : ses appels sont refusés tant qu’il le reste.',
      'Un secret se repose depuis la page du webhook.',
    ]);
  });
});
