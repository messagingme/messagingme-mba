import { describe, it, expect } from 'vitest';
import { accepter, proposer, reprendre } from '../src/mise-en-ligne/mise-en-ligne';
import type { Offre } from '../src/offres/offres';
import { OUTILS, outilsPour, type DepsMcp } from '../src/mcp/outils';
import type { DepsEnvoisAuOui } from '../src/mise-en-ligne/envois';
import type { EtatRenvoi, RetryReset } from '../src/campaign/store.pg';
import { renvoiOuvert } from '../src/campaign/renvoi';
import { envoisAuOuiInertes } from './routes-inertes';
import { ADMIN, CSM, T, AUTRE, monter } from './mise-en-ligne-fixtures';

/**
 * LE RENVOI À UN DESTINATAIRE EN ÉCHEC AU OUI (lot 1 du CSM virtuel, B10, livraison 5a) : un message part, donc l'outil
 * prépare et un admin clique, comme tout envoi depuis Claude. Le clic relit que le destinataire est DANS une campagne de
 * l'espace, 🔴 en cours ou terminée (ailleurs, le run du renvoi enverrait toute l'attente de la campagne : relecture de la
 * livraison), toujours en échec d'une variable de modèle ; le renvoi passe par la fonction du bouton « Corriger +
 * renvoyer » de la console (`renvoyerDestinataire`). Le dépôt est un faux dont les méthodes lisent `this`, qui note
 * l'espace visé et lève, comme Postgres, sur un identifiant qui n'est pas un uuid ; son renvoi applique la règle du vrai
 * store (`renvoiOuvert`, la même fonction).
 */
const CAMPAGNE = '77777777-7777-4777-8777-777777777777';
const DEST = '88888888-8888-4888-8888-888888888888';
const MOI = { userId: CSM.userId, autorisationId: CSM.autorisationId };
const RENVOYER = [{ type: 'renvoi_destinataire' as const, campagne: CAMPAGNE, destinataireId: DEST }];
const ERREUR = '(#132000) Number of parameters does not match the expected number of params';
const RECAPITULATIF = [
  'Le destinataire en échec de la campagne « Soldes » reçoit à nouveau le modèle « promo » (fr), avec ses variables relues sur sa fiche, dès votre clic.',
  `Son échec : ${ERREUR}`,
  'Si une variable manque toujours sur sa fiche, rien ne part, et le clic le dit. Votre IA vous a montré lequel dans la '
    + 'conversation, avant de vous envoyer ici. Un message parti ne se rattrape pas.',
];

class FauxDepot {
  /** Les espaces lus, dans l'ordre : un identifiant mal formé n'en ajoute aucun. */
  readonly lus: string[] = [];
  readonly reprises: string[] = [];
  statutCampagne = 'completed';
  webhookId: string | null = null;
  modele: string | null = 'promo';
  langue: string | null = 'fr';
  statut = 'failed';
  code: number | null = 132000;
  anonyme = false;
  manque: number[] = [];
  private lire(tenant: string, id: string): boolean {
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error('22P02 : invalid input syntax for type uuid');
    this.lus.push(tenant);
    return tenant === T && id === CAMPAGNE;
  }
  async campaignBelongsTo(id: string, tenant: string) { return this.lire(tenant, id); }
  async lireRenvoi(tenant: string, campagne: string, destinataire: string): Promise<EtatRenvoi | null> {
    if (!this.lire(tenant, campagne) || destinataire !== DEST) return null;
    return {
      campagne: { nom: 'Soldes', modele: this.modele, langue: this.langue, statut: this.statutCampagne as EtatRenvoi['campagne']['statut'], webhookId: this.webhookId },
      destinataire: { statut: this.statut, erreur: ERREUR, code: this.code, anonyme: this.anonyme },
    };
  }
  async resetRecipientForRetry(tenant: string, campagne: string, destinataire: string): Promise<RetryReset> {
    if (!this.lire(tenant, campagne) || destinataire !== DEST) return { result: 'not_found' };
    if (!renvoiOuvert(this.statutCampagne, this.webhookId)) return { result: 'campagne_fermee', statut: this.statutCampagne as 'paused', webhookId: this.webhookId };
    if (this.statut !== 'failed' || this.code === null || ![131009, 132012, 132000].includes(this.code)) return { result: 'not_retryable' };
    if (this.manque.length > 0) return { result: 'missing_var', missing: this.manque };
    this.statut = 'pending';
    this.reprises.push(destinataire);
    return { result: 'queued', campaignId: campagne };
  }
  async getRunSizing() { return { ratePerMinute: null, pendingCount: 1 }; }
}

class FausseFile {
  readonly enfiles: Array<{ nom: string; donnees: unknown; options: unknown }> = [];
  /** Une coupure, une fois, au moment d'enfiler le run (le destinataire est déjà remis en attente). */
  panne = false;
  async enqueue(nom: string, donnees: unknown, options: unknown) {
    if (this.panne) { this.panne = false; throw new Error('coupure avant l’enfilement'); }
    this.enfiles.push({ nom, donnees, options });
    return 'job-1';
  }
}

function monterRenvoi(offre: Offre = 'pro') {
  const depot = new FauxDepot();
  const file = new FausseFile();
  const campagnes = { repo: depot, queue: file, defaultRatePerMinute: 60, plafondLePlusBas: 60 } as unknown as DepsEnvoisAuOui['campagnes'];
  const envois: DepsEnvoisAuOui = { ...envoisAuOuiInertes, campagnes };
  return { m: monter({ envois, offre }), depot, file };
}
const RUN = { nom: 'campaign-run', donnees: { campaignId: CAMPAGNE }, options: { expireInSeconds: expect.any(Number), groupId: T } };

describe('le renvoi à un destinataire en échec au oui (CSM, B10, livraison 5a)', () => {
  it('🔴 préparé sans rien envoyer, le récapitulatif dit ce qui part ; le clic renvoie, une fois, par la fonction de la console', async () => {
    const { m, depot, file } = monterRenvoi();
    const r = await proposer(m.deps, T, CSM, RENVOYER);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.libelle).toBe('Renvoyer à 1 destinataire');
    expect(r.valeur.recapitulatif).toEqual(RECAPITULATIF);
    expect(r.valeur.actions[0]).toMatchObject({ type: 'renvoi_destinataire', campagne: CAMPAGNE });
    expect(depot.reprises).toEqual([]);
    expect(file.enfiles).toEqual([]);
    const clic = await accepter(m.deps, T, r.valeur.id, ADMIN);
    if (!clic.ok) throw new Error(clic.erreur);
    expect(clic.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'renvoye' } }] });
    expect(depot.reprises).toEqual([DEST]);
    expect(file.enfiles).toEqual([RUN]);
    // Un second clic rend le résultat, sans rien renvoyer.
    await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(depot.reprises).toHaveLength(1);
    expect(file.enfiles).toHaveLength(1);
  });

  it('🔴 seule une campagne en cours ou terminée renvoie : ailleurs, son run enverrait toute son attente, ou rien', async () => {
    for (const [statut, webhook, ouvert] of [
      ['running', null, true], ['completed', null, true], ['running', 'wh-1', true],
      ['completed', 'wh-1', false], ['paused', null, false], ['draft', null, false], ['scheduled', null, false], ['failed', null, false],
    ] as const) {
      const { m, depot, file } = monterRenvoi();
      depot.statutCampagne = statut;
      depot.webhookId = webhook;
      const r = await proposer(m.deps, T, CSM, RENVOYER);
      expect(r.ok, `${statut} ${webhook}`).toBe(ouvert);
      if (!ouvert) expect(r, statut).toMatchObject({ ok: false, statut: 409 });
      if (!r.ok) continue;
      await accepter(m.deps, T, r.valeur.id, ADMIN);
      expect(depot.reprises, statut).toEqual([DEST]);
      expect(file.enfiles, statut).toEqual([RUN]);
    }
  });

  it('🔴 le clic relit la campagne : mise en pause ou repassée en brouillon depuis la préparation, rien ne part', async () => {
    for (const statut of ['paused', 'draft', 'failed']) {
      const { m, depot, file } = monterRenvoi();
      const r = await proposer(m.deps, T, CSM, RENVOYER);
      if (!r.ok) throw new Error(r.erreur);
      depot.statutCampagne = statut;
      expect(await accepter(m.deps, T, r.valeur.id, ADMIN), statut).toMatchObject({ ok: false, statut: 409 });
      expect(depot.reprises).toEqual([]);
      expect(file.enfiles).toEqual([]);
    }
  });

  it('🔴 une reprise relit la campagne : arrêtée entre la coupure et la reprise, ni renvoi ni run', async () => {
    const { m, depot, file } = monterRenvoi();
    depot.statutCampagne = 'running';
    depot.webhookId = 'wh-1';
    const r = await proposer(m.deps, T, CSM, RENVOYER);
    if (!r.ok) throw new Error(r.erreur);
    file.panne = true;
    await accepter(m.deps, T, r.valeur.id, ADMIN);
    depot.statutCampagne = 'completed'; // arrêtée pour de bon (control_campaign stop)
    const v = await reprendre(m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'modifiee', message: expect.stringMatching(/arrêtée/) } }] });
    expect(file.enfiles).toEqual([]);
  });

  it('🔴 aucune donnée de contact n’est gardée (0316) : des identifiants, la campagne, son modèle et l’erreur montrée', async () => {
    const { m } = monterRenvoi();
    const r = await proposer(m.deps, T, CSM, RENVOYER);
    if (!r.ok) throw new Error(r.erreur);
    const gardee = await m.store.lire(T, r.valeur.id);
    expect(Object.keys(gardee!.actions[0]!).sort()).toEqual(['campagne', 'destinataireId', 'erreur', 'modele', 'nom', 'type']);
    expect(JSON.stringify(gardee)).not.toMatch(/\+336/);
  });

  it('le récapitulatif nomme le modèle sans parenthèse vide, et rien quand la campagne n’en a pas (un repli RCS)', async () => {
    for (const [modele, langue, attendu] of [['promo', null, 'reçoit à nouveau le modèle « promo », avec'], ['', 'fr', 'reçoit à nouveau son premier message, avec']] as const) {
      const { m, depot } = monterRenvoi();
      depot.modele = modele;
      depot.langue = langue;
      const r = await proposer(m.deps, T, CSM, RENVOYER);
      if (!r.ok) throw new Error(r.erreur);
      expect(r.valeur.recapitulatif[0]).toContain(attendu);
    }
  });

  it('🔴 une fonction de la console : un espace en Free ne prépare rien', async () => {
    const { m, depot } = monterRenvoi('base');
    expect(await proposer(m.deps, T, CSM, RENVOYER)).toMatchObject({ ok: false, statut: 402 });
    expect(depot.lus).toEqual([]);
  });

  it('🔴 seul un échec de variable de modèle, pas purgé, se renvoie ; une campagne d’ailleurs, inconnue ou mal formée est introuvable', async () => {
    const { m, depot } = monterRenvoi();
    depot.statut = 'sent';
    expect(await proposer(m.deps, T, CSM, RENVOYER)).toMatchObject({ ok: false, statut: 409 });
    depot.statut = 'failed';
    depot.code = 131026;
    expect(await proposer(m.deps, T, CSM, RENVOYER)).toMatchObject({ ok: false, statut: 409 });
    depot.code = 132000;
    depot.anonyme = true;
    expect(await proposer(m.deps, T, CSM, RENVOYER)).toMatchObject({ ok: false, statut: 409 });
    depot.anonyme = false;
    expect(await proposer(m.deps, AUTRE, CSM, RENVOYER)).toMatchObject({ ok: false, statut: 404 });
    expect(await proposer(m.deps, T, CSM, [{ type: 'renvoi_destinataire', campagne: CAMPAGNE, destinataireId: '55555555-5555-4555-8555-555555555555' }]))
      .toMatchObject({ ok: false, statut: 404 });
    const lus = depot.lus.length;
    expect(await proposer(m.deps, T, CSM, [{ type: 'renvoi_destinataire', campagne: 'campagne-1', destinataireId: DEST }])).toMatchObject({ ok: false, statut: 404 });
    expect(depot.lus).toHaveLength(lus);
    expect(depot.reprises).toEqual([]);
  });

  it('🔴 le clic relit le destinataire : repris dans la console depuis la préparation, rien n’est renvoyé', async () => {
    const { m, depot, file } = monterRenvoi();
    const r = await proposer(m.deps, T, CSM, RENVOYER);
    if (!r.ok) throw new Error(r.erreur);
    depot.statut = 'pending';
    expect(await accepter(m.deps, T, r.valeur.id, ADMIN)).toMatchObject({ ok: false, statut: 409 });
    expect(depot.reprises).toEqual([]);
    expect(file.enfiles).toEqual([]);
  });

  it('🔴 une variable toujours manquante au clic : rien ne part, et le résultat la nomme', async () => {
    const { m, depot, file } = monterRenvoi();
    const r = await proposer(m.deps, T, CSM, RENVOYER);
    if (!r.ok) throw new Error(r.erreur);
    depot.manque = [2];
    const clic = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(clic.ok && clic.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'missing_var', message: expect.stringMatching(/\{\{2\}\}/) } }] });
    expect(depot.reprises).toEqual([]);
    expect(file.enfiles).toEqual([]);
  });

  it('🔴 une reprise après une coupure entre la remise en attente et l’enfilement : le run est enfilé, rien n’est renvoyé deux fois', async () => {
    const { m, depot, file } = monterRenvoi();
    const r = await proposer(m.deps, T, CSM, RENVOYER);
    if (!r.ok) throw new Error(r.erreur);
    file.panne = true;
    const coupee = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(coupee.ok && coupee.valeur.etat).toBe('interrompue');
    expect(depot.reprises).toEqual([DEST]);
    const v = await reprendre(m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'deja_repris' } }] });
    expect(depot.reprises).toHaveLength(1);
    expect(file.enfiles).toEqual([RUN]);
  });

  it('l’outil prépare le bouton, sans rien envoyer ; un identifiant mal formé est refusé', async () => {
    const { m, depot } = monterRenvoi();
    const deps = { misesEnLigne: m.deps } as unknown as DepsMcp;
    const outil = OUTILS.find((o) => o.nom === 'retry_campaign_recipient')!;
    const r = await outil.executer(deps, T, { campaign_id: CAMPAGNE, recipient_id: DEST }, MOI) as { go_live: { bouton: string }; recapitulatif: string[] };
    expect(r.go_live.bouton).toBe('Renvoyer à 1 destinataire');
    expect(r.recapitulatif).toEqual(RECAPITULATIF);
    expect(depot.reprises).toEqual([]);
    await expect(outil.executer(deps, T, { campaign_id: CAMPAGNE, recipient_id: 'dest-1' }, MOI)).rejects.toMatchObject({ code: 'invalid_args' });
    await expect(outil.executer(deps, T, { campaign_id: CAMPAGNE, recipient_id: DEST }, null)).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('🔴 l’outil est réservé à une personne : une clé d’API ne le voit pas', () => {
    const cle = outilsPour({ scopes: ['mcp:read', 'mcp:write'], personne: null }).map((o) => o.nom);
    expect(cle).not.toContain('retry_campaign_recipient');
  });
});
