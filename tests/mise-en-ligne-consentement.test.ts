import { describe, it, expect } from 'vitest';
import { accepter, proposer, reprendre } from '../src/mise-en-ligne/mise-en-ligne';
import {
  ACTION_INCONNUE, executerEnvoi, releverEnvoi, type ContexteExecution, type DepsEnvoisAuOui, type EnvoiGarde,
} from '../src/mise-en-ligne/envois';
import { issueDeLaTransition, type StatutConsentement } from '../src/crm/transition-consentement';
import type { BulkEdits, BulkTarget, IssueActionEnMasse } from '../src/crm/contact-store.pg';
import { basculerConsentementEnMasse } from '../src/http/contacts';
import { FICHES_DE_L_APERCU, MAX_FICHES_PAR_CONSENTEMENT } from '../web/lib/partage/catalogue-mcp';
import { quiLeveUnStop } from '../web/lib/partage/stops-gardes';
import { quiLeveUnStop as quiLeveUnStopDeLaConsole } from '../web/lib/stops-gardes';
import { OUTILS, outilsPour, type DepsMcp } from '../src/mcp/outils';
import type { Fonction, Offre } from '../src/offres/offres';
import { envoisAuOuiInertes } from './routes-inertes';
import { ADMIN, AUTRE, CSM, T, monter } from './mise-en-ligne-fixtures';

/**
 * LE CONSENTEMENT POSÉ EN MASSE, AU OUI (lot 1 du CSM virtuel, B10, livraison 7g-4, décision Q2 de la 7g) : passer des
 * contacts en opt-in ou en opt-out depuis Claude. L'outil prépare et fige les identifiants de la cible, un administrateur
 * clique, et le clic passe par la MÊME écriture que l'action en masse de la liste des contacts (`basculerConsentementEnMasse`,
 * autorité `action_en_masse`) : 🔴 un STOP n'y est jamais levé, et un désabonnement posé en masse ne se lève plus en masse.
 * Le faux dépôt est une classe dont les méthodes lisent `this`, comme `PgContactStore` : il ne voit que les fiches vivantes
 * de son espace, et son écriture applique LA règle (`issueDeLaTransition`), comme le SQL qui la déplie.
 */
const A = '0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a0a0a';
const B = '0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b';
const C = '0c0c0c0c-0c0c-4c0c-8c0c-0c0c0c0c0c0c';
const D = '0d0d0d0d-0d0d-4d0d-8d0d-0d0d0d0d0d0d';
const AILLEURS = '0e0e0e0e-0e0e-4e0e-8e0e-0e0e0e0e0e0e';
const APPEL = '11111111-1111-4111-8111-111111111111';
/** Un autre appel de l'espace, du MÊME libellé : seul son identifiant le distingue. */
const AUTRE_APPEL = '22222222-2222-4222-8222-222222222222';
const OUI = '33333333-3333-4333-8333-333333333333';
const CTX: ContexteExecution = {
  miseEnLigne: OUI, cle: `oui:${OUI}:1`, accepteeLe: '2026-11-24T10:00:00.000Z', maintenant: Date.parse('2026-11-24T10:00:00.000Z'),
  prolonger: async () => true,
};
/** Qui lève un STOP : la phrase partagée avec la console. */
const QUI_LEVE = quiLeveUnStop((fr) => fr);

class FauxContacts {
  readonly fiches = new Map<string, { tenant: string; statut: StatutConsentement; supprimee?: true }>([
    [A, { tenant: T, statut: 'opted_in' }],
    [B, { tenant: T, statut: 'unknown' }],
    [C, { tenant: T, statut: 'opted_out' }],
    [D, { tenant: T, statut: 'opted_in', supprimee: true }],
    [AILLEURS, { tenant: AUTRE, statut: 'opted_in' }],
  ]);
  readonly ecritures: Array<{ tenant: string; cible: BulkTarget; edits: BulkEdits }> = [];
  async consentementsDesFiches(tenant: string, ids: readonly string[]): Promise<Array<{ id: string; statut: StatutConsentement }>> {
    return ids.flatMap((id) => {
      const f = this.fiches.get(id);
      return f && f.tenant === tenant && !f.supprimee ? [{ id, statut: f.statut }] : [];
    });
  }
  async applyEditsMany(tenant: string, cible: BulkTarget, edits: BulkEdits): Promise<IssueActionEnMasse> {
    this.ecritures.push({ tenant, cible, edits });
    let affected = 0;
    let stopsGardes = 0;
    for (const { id, statut } of await this.consentementsDesFiches(tenant, 'ids' in cible ? cible.ids : [])) {
      const issue = issueDeLaTransition(statut, edits.setOptIn!, 'action_en_masse');
      if (issue === 'ecrit') { this.fiches.get(id)!.statut = edits.setOptIn!; affected += 1; }
      if (issue === 'stop_garde') stopsGardes += 1;
    }
    return { affected, stopsGardes };
  }
}

/** Les envois du oui sur ces fiches, et le réglage de la poussée des désabonnements (l'appel prévenu, modifiable). */
function envoisPour(contacts: FauxContacts, reglage: { actuelle: string | null } = { actuelle: APPEL }): DepsEnvoisAuOui {
  return {
    ...envoisAuOuiInertes,
    consentement: contacts,
    pousseeOptout: {
      lister: async (t) => (t === T ? [{ id: APPEL, label: 'Prévenir le CRM' }, { id: AUTRE_APPEL, label: 'Prévenir le CRM' }] : []),
      actuelle: async (t) => (t === T ? reglage.actuelle : null),
      choisir: async () => { throw new Error('choisir ne devrait pas être appelée'); },
    },
  };
}

function monterConsentement(o: { offre?: Offre; appel?: string | null } = {}) {
  const contacts = new FauxContacts();
  const reglage = { actuelle: o.appel === undefined ? APPEL : o.appel };
  const envois = envoisPour(contacts, reglage);
  return { m: monter({ envois, ...(o.offre === undefined ? {} : { offre: o.offre }) }), contacts, reglage };
}

const consentement = (contacts: string[], accord: 'opted_in' | 'opted_out') => [{ type: 'consentement_contacts' as const, contacts, accord }];
const gardeDe = (m: ReturnType<typeof monter>, id: string) => m.store.lignes.get(id)!.actions[0] as Extract<EnvoiGarde, { type: 'consentement_contacts' }>;
const sansTrace = async (): Promise<void> => {};

describe('le consentement posé en masse, au oui (CSM, B10, livraison 7g-4)', () => {
  it('🔴 désabonner : préparé sans rien écrire, la page dit combien changent et ce qui ne se rattrape pas ; le clic écrit une fois', async () => {
    const { m, contacts } = monterConsentement();
    const r = await proposer(m.deps, T, CSM, consentement([B, A, A], 'opted_out'));
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.libelle).toBe('Passer 2 contacts en opt-out');
    const page = r.valeur.recapitulatif.join('\n');
    expect(page).toMatch(/^2 contacts passent en opt-out dès votre clic : ils sont exclus de toute campagne, y compris de celles déjà programmées/);
    expect(page).toMatch(/à l’appel « Prévenir le CRM », prévenu à chaque désabonnement[\s\S]*ne se rattrape pas/);
    expect(page).toContain(`Un désabonnement posé en masse ne se lève plus en masse, ni depuis votre IA : il compte comme un STOP, et ${QUI_LEVE}`);
    expect(page).toMatch(/La sélection a été figée/);
    expect(contacts.ecritures).toEqual([]);
    const clic = await accepter(m.deps, T, r.valeur.id, ADMIN);
    if (!clic.ok) throw new Error(clic.erreur);
    expect(clic.valeur.actions[0]!.resultat).toEqual({ ok: true, etat: 'consentement_pose', accord: 'opted_out', contacts: 2, stopsGardes: 0 });
    // Les identifiants figés, triés : la MÊME écriture que l'action en masse de la console.
    expect(contacts.ecritures).toEqual([{ tenant: T, cible: { ids: [A, B] }, edits: { setOptIn: 'opted_out' } }]);
    // La trace de la route, au nom de l'admin qui a cliqué, marquée du oui qui l'a portée (relecture : jamais `via: 'mcp'`,
    // la marque d'une écriture directe de Claude).
    expect(m.audit.filter((a) => a.action === 'contact.optout')).toEqual([
      { action: 'contact.optout', userId: ADMIN.userId, detail: { affected: 2, stopsGardes: 0, via: 'mise_en_ligne', mise_en_ligne: r.valeur.id } },
    ]);
    // Un second clic, une reprise : rien n'est refait.
    await accepter(m.deps, T, r.valeur.id, ADMIN);
    await reprendre(m.deps, T, r.valeur.id);
    expect(contacts.ecritures).toHaveLength(1);
  });

  it('🔴 abonner : l’accord se dit, un STOP est gardé et compté, ce qui y est déjà aussi', async () => {
    const { m, contacts } = monterConsentement();
    const r = await proposer(m.deps, T, CSM, consentement([A, B, C], 'opted_in'));
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.libelle).toBe('Passer 1 contact en opt-in');
    expect(r.valeur.recapitulatif).toEqual([
      '1 contact passe en opt-in dès votre clic : il devient destinataire de vos campagnes marketing.',
      'Ce clic confirme son accord, déclaré dans votre IA par celle ou celui qui a préparé ce bouton, sous la responsabilité de '
        + 'l’espace : à n’utiliser que si vous détenez une preuve de ce consentement.',
      `1 contact garde son STOP : un STOP ne se lève pas en masse, ni depuis votre IA ; ${QUI_LEVE}`,
      '1 autre contact de la sélection y était déjà.',
      'La sélection a été figée quand votre IA a préparé ce bouton : un contact entré depuis dans ses critères n’est pas touché, '
        + 'et si l’un de ceux-ci change de consentement avant votre clic, le clic n’écrit rien.',
    ]);
    // Un accord ne s'annonce à personne : l'appel prévenu n'est ni nommé, ni gardé (un réglage changé ne le rend pas caduc).
    expect(r.valeur.recapitulatif.join(' ')).not.toContain('Prévenir le CRM');
    expect(gardeDe(m, r.valeur.id)).toMatchObject({ type: 'consentement_contacts', appelId: null, appel: null, changent: 1, stopsGardes: 1, deja: 1 });
    const clic = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(clic.ok && clic.valeur.actions[0]!.resultat).toEqual({ ok: true, etat: 'consentement_pose', accord: 'opted_in', contacts: 1, stopsGardes: 1 });
    expect(contacts.fiches.get(C)!.statut).toBe('opted_out');
    expect(contacts.fiches.get(B)!.statut).toBe('opted_in');
    expect(m.audit.filter((a) => a.action === 'contact.optin').map((a) => a.detail)).toEqual([
      { affected: 1, stopsGardes: 1, via: 'mise_en_ligne', mise_en_ligne: r.valeur.id },
    ]);
  });

  it('sans appel prévenu, la page dit les autres outils branchés, Batch compris ; pluriel et singulier', async () => {
    const { m } = monterConsentement({ appel: null });
    const r = await proposer(m.deps, T, CSM, consentement([A], 'opted_out'));
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.recapitulatif[0]).toMatch(/^1 contact passe en opt-out dès votre clic : il est exclu de toute campagne[\s\S]*Sa fiche et son historique restent intacts\.$/);
    expect(r.valeur.recapitulatif[1]).toBe('Chacun de ces désabonnements part, comme un STOP, aux outils branchés qui les suivent (vos webhooks, Batch, HubSpot) : ce qui leur est parti ne se rattrape pas.');
  });

  it('🔴 relecture : Batch reçoit aussi chaque désabonnement, la page le dit à côté de l’appel prévenu', async () => {
    const { m } = monterConsentement();
    const r = await proposer(m.deps, T, CSM, consentement([A], 'opted_out'));
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.recapitulatif.join(' ')).toContain('et aux autres outils branchés qui les suivent (vos webhooks, Batch, HubSpot)');
  });

  it('🔴 rien ne changerait (déjà au statut, ou un STOP gardé) : refusé, aucun bouton ; jamais « a répondu STOP »', async () => {
    const { m, contacts } = monterConsentement();
    const deja = await proposer(m.deps, T, CSM, consentement([C], 'opted_out'));
    expect(deja.ok).toBe(false);
    if (!deja.ok) expect([deja.statut, deja.erreur]).toEqual([409, 'aucun de ces contacts ne changerait : 1 contact est déjà en opt-out']);
    const stop = await proposer(m.deps, T, CSM, consentement([A, C], 'opted_in'));
    expect(!stop.ok && stop.erreur).toBe('aucun de ces contacts ne changerait : 1 contact est déjà en opt-in ; 1 contact garde son STOP, et un STOP ne se lève pas en masse');
    // Les mots de la console (« ont gardé leur STOP ») : une fiche désabonnée en masse n'a jamais répondu STOP.
    contacts.fiches.get(B)!.statut = 'opted_out';
    const stops = await proposer(m.deps, T, CSM, consentement([B, C], 'opted_in'));
    expect(!stops.ok && stops.erreur).toBe('aucun de ces contacts ne changerait : 2 contacts gardent leur STOP, et un STOP ne se lève pas en masse');
    expect(m.store.lignes.size).toBe(0);
    expect(contacts.ecritures).toEqual([]);
  });

  it('🔴 relecture : la page d’un accord dit qu’un contact déjà désabonné garde son STOP, au pluriel aussi', async () => {
    const { m, contacts } = monterConsentement();
    contacts.fiches.get(A)!.statut = 'opted_out';
    const r = await proposer(m.deps, T, CSM, consentement([A, B, C], 'opted_in'));
    if (!r.ok) throw new Error(r.erreur);
    const page = r.valeur.recapitulatif.join('\n');
    expect(page).toContain(`2 contacts gardent leur STOP : un STOP ne se lève pas en masse, ni depuis votre IA ; ${QUI_LEVE}`);
    expect(page).not.toMatch(/répondu STOP/);
  });

  it('🔴 une fiche d’un autre espace, ou supprimée, n’est jamais comptée ni écrite', async () => {
    const { m, contacts } = monterConsentement();
    const r = await proposer(m.deps, T, CSM, consentement([A, D, AILLEURS], 'opted_out'));
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.libelle).toBe('Passer 1 contact en opt-out');
    await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(contacts.ecritures).toEqual([{ tenant: T, cible: { ids: [A] }, edits: { setOptIn: 'opted_out' } }]);
    expect(contacts.fiches.get(AILLEURS)!.statut).toBe('opted_in');
    const personne = await proposer(m.deps, T, CSM, consentement([D, AILLEURS], 'opted_out'));
    expect(!personne.ok && [personne.statut, personne.erreur]).toEqual([409, 'aucun de ces contacts n’existe plus dans cet espace : rien à changer']);
  });

  it('🔴 un contact qui change de consentement entre la préparation et le clic, même à nombres égaux : rien n’est écrit', async () => {
    const { m, contacts } = monterConsentement();
    const r = await proposer(m.deps, T, CSM, consentement([A, B], 'opted_out'));
    if (!r.ok) throw new Error(r.erreur);
    // A et B échangent leur statut : deux à changer avant, deux à changer après, mais pas les mêmes fiches.
    contacts.fiches.get(A)!.statut = 'unknown';
    contacts.fiches.get(B)!.statut = 'opted_in';
    const clic = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(clic.ok).toBe(false);
    expect(contacts.ecritures).toEqual([]);
  });

  it('🔴 relecture : un autre appel prévenu entre la préparation et le clic, même de libellé égal, rend le clic caduc ; la reprise aussi', async () => {
    const { m, contacts, reglage } = monterConsentement();
    const p = await proposer(m.deps, T, CSM, consentement([A], 'opted_out'));
    if (!p.ok) throw new Error(p.erreur);
    // L'identifiant de l'appel est gardé avec son libellé, comme `poussee_optout`.
    expect(gardeDe(m, p.valeur.id)).toMatchObject({ appelId: APPEL, appel: 'Prévenir le CRM' });
    reglage.actuelle = AUTRE_APPEL;
    const clic = await accepter(m.deps, T, p.valeur.id, ADMIN);
    expect(clic).toMatchObject({ ok: false, statut: 409, details: { code: 'modifiee' } });
    expect(contacts.ecritures).toEqual([]);
    // Cliqué sous l'appel montré, puis coupé avant l'écriture : la reprise relit l'appel, et n'écrit rien sous un autre.
    const fiches = new FauxContacts();
    const r = await executerEnvoi(envoisPour(fiches, { actuelle: AUTRE_APPEL }), T, gardeDe(m, p.valeur.id), { auth: ADMIN }, sansTrace, CTX);
    expect(r).toMatchObject({ ok: false, code: 'modifiee' });
    expect(fiches.ecritures).toEqual([]);
    // Sous l'appel montré, la même reprise écrit, et sa trace cite le oui.
    const traces: unknown[] = [];
    const ecrit = await executerEnvoi(envoisPour(fiches), T, gardeDe(m, p.valeur.id), { auth: ADMIN },
      async (_t, _a, _action, _c, detail) => { traces.push(detail); }, CTX);
    expect(ecrit).toEqual({ ok: true, etat: 'consentement_pose', accord: 'opted_out', contacts: 1, stopsGardes: 0 });
    expect(traces).toEqual([{ affected: 1, stopsGardes: 0, via: 'mise_en_ligne', mise_en_ligne: OUI }]);
  });

  it('🔴 l’exécution relit : une reprise après l’écriture ne réécrit rien ; une fiche changée depuis le clic arrête tout', async () => {
    // La garde telle que la page l'a montrée, relue sur la ligne gardée (un aller-retour JSON, comme en base).
    const { m, contacts: montree } = monterConsentement();
    const p = await proposer(m.deps, T, CSM, consentement([A, B], 'opted_out'));
    if (!p.ok) throw new Error(p.erreur);
    const garde = gardeDe(m, p.valeur.id);
    // Écrite une fois, puis reprise après une coupure : déjà fait, aucune seconde écriture.
    const envois = envoisPour(montree);
    expect(await executerEnvoi(envois, T, garde, { auth: ADMIN }, sansTrace, CTX)).toEqual({ ok: true, etat: 'consentement_pose', accord: 'opted_out', contacts: 2, stopsGardes: 0 });
    expect(await executerEnvoi(envois, T, garde, { auth: ADMIN }, sansTrace, CTX)).toEqual({ ok: true, etat: 'consentement_deja_pose' });
    expect(montree.ecritures).toHaveLength(1);
    // Une fiche qui a changé depuis le clic (ici, A réabonnée par la personne, avant toute écriture) : rien n'est écrit.
    const changee = new FauxContacts();
    changee.fiches.get(A)!.statut = 'unknown';
    expect(await executerEnvoi(envoisPour(changee), T, garde, { auth: ADMIN }, sansTrace, CTX)).toMatchObject({ ok: false, code: 'modifiee' });
    expect(changee.ecritures).toEqual([]);
  });

  it('🔴 relecture : une reprise ne dit « déjà fait » que sur l’état attendu, jamais sur des nombres qui tombent juste', async () => {
    // Un accord sur B (sans réponse) et C (désabonné) : B doit passer en opt-in, C garder son STOP. Coupé avant l'écriture,
    // puis B se désabonne et C se réabonne : rien à changer et un STOP gardé, les nombres d'après l'écriture, et pourtant
    // rien n'a été écrit. La reprise refuse.
    const { m } = monterConsentement();
    const p = await proposer(m.deps, T, CSM, consentement([B, C], 'opted_in'));
    if (!p.ok) throw new Error(p.erreur);
    const garde = gardeDe(m, p.valeur.id);
    const croisees = new FauxContacts();
    croisees.fiches.get(B)!.statut = 'opted_out';
    croisees.fiches.get(C)!.statut = 'opted_in';
    expect(await executerEnvoi(envoisPour(croisees), T, garde, { auth: ADMIN }, sansTrace, CTX)).toMatchObject({ ok: false, code: 'modifiee' });
    expect(croisees.ecritures).toEqual([]);
    // L'état attendu, lui (B en opt-in, C toujours désabonné) : déjà fait, sans réécrire.
    const attendues = new FauxContacts();
    attendues.fiches.get(B)!.statut = 'opted_in';
    expect(await executerEnvoi(envoisPour(attendues), T, garde, { auth: ADMIN }, sansTrace, CTX)).toEqual({ ok: true, etat: 'consentement_deja_pose' });
    expect(attendues.ecritures).toEqual([]);
  });

  it('🔴 un accord coupé puis repris quand un contact a dit STOP entre-temps : rien n’est écrit, la page ne dit pas « déjà fait »', async () => {
    const { m } = monterConsentement();
    const p = await proposer(m.deps, T, CSM, consentement([B], 'opted_in'));
    if (!p.ok) throw new Error(p.erreur);
    const stop = new FauxContacts();
    stop.fiches.get(B)!.statut = 'opted_out';
    const r = await executerEnvoi(envoisPour(stop), T, gardeDe(m, p.valeur.id), { auth: ADMIN }, sansTrace, CTX);
    expect(r).toMatchObject({ ok: false, code: 'modifiee' });
    expect(stop.ecritures).toEqual([]);
  });

  // La forme du consentement en masse (`contacts`) sous un type que ce serveur ne connaît pas, ou ne connaît plus : une
  // suppression de contacts acceptée avant le 2026-12-17, que Claude fait lui-même depuis. Rien n'est relevé ni exécuté.
  it.each(['inconnue', 'suppression'])('🔴 relecture : aucune branche par défaut, le type « %s » est refusé fermé', async (type) => {
    const inconnue = { type, contacts: [A] } as never;
    const fonctions: ReadonlySet<Fonction> = new Set<Fonction>(['console']);
    expect(await releverEnvoi(envoisAuOuiInertes, T, fonctions, inconnue, CTX.maintenant, monter().deps.tiers)).toEqual({ ok: false, statut: 400, erreur: ACTION_INCONNUE });
    expect(await executerEnvoi(envoisAuOuiInertes, T, inconnue, { auth: ADMIN }, sansTrace, CTX))
      .toEqual({ ok: false, code: 'action_inconnue', message: ACTION_INCONNUE });
  });

  it('🔴 la fonction de la console : refusé en Free, et au clic d’un espace redescendu en Free depuis la préparation', async () => {
    const free = monterConsentement({ offre: 'base' });
    const r = await proposer(free.m.deps, T, CSM, consentement([A], 'opted_out'));
    expect(!r.ok && r.statut).toBe(402);
    const { m, contacts } = monterConsentement();
    const p = await proposer(m.deps, T, CSM, consentement([A], 'opted_out'));
    if (!p.ok) throw new Error(p.erreur);
    m.offre.valeur = 'base';
    const clic = await accepter(m.deps, T, p.valeur.id, ADMIN);
    expect(clic.ok).toBe(false);
    expect(contacts.ecritures).toEqual([]);
  });

  it('🔴 une reprise relit l’offre : coupé au moment d’écrire, puis l’espace redescendu en Free, rien n’est écrit', async () => {
    const { m, contacts } = monterConsentement();
    const p = await proposer(m.deps, T, CSM, consentement([A], 'opted_out'));
    if (!p.ok) throw new Error(p.erreur);
    // Une panne au moment d'écrire : le bail se rend, la mise en ligne reste acceptée, à reprendre.
    const ecrire = contacts.applyEditsMany.bind(contacts);
    let panne = true;
    contacts.applyEditsMany = async (tenant: string, cible: BulkTarget, edits: BulkEdits) => {
      if (panne) { panne = false; throw new Error('coupure avant l’écriture'); }
      return ecrire(tenant, cible, edits);
    };
    await accepter(m.deps, T, p.valeur.id, ADMIN);
    expect(contacts.ecritures).toEqual([]);
    m.offre.valeur = 'base';
    const v = await reprendre(m.deps, T, p.valeur.id);
    expect(v.ok && v.valeur.actions[0]!.resultat).toMatchObject({ ok: false, code: 'plan_feature_unavailable' });
    expect(contacts.ecritures).toEqual([]);
    expect(contacts.fiches.get(A)!.statut).toBe('opted_in');
  });

  it('une demande mal formée est refusée avant toute lecture', async () => {
    const { m } = monterConsentement();
    const trop = Array.from({ length: MAX_FICHES_PAR_CONSENTEMENT + 1 }, () => A);
    for (const [contacts, accord] of [[[], 'opted_out'], [trop, 'opted_out'], [['pas-un-uuid'], 'opted_out'], [[A], 'unknown']] as const) {
      const r = await proposer(m.deps, T, CSM, [{ type: 'consentement_contacts', contacts: [...contacts], accord: accord as 'opted_in' }]);
      expect(!r.ok && r.statut, `${contacts.length} ${accord}`).toBe(400);
    }
  });

  it('relecture : la console et la page du oui disent la MÊME phrase de qui lève un STOP, partagée, jamais recopiée', () => {
    expect(quiLeveUnStopDeLaConsole).toBe(quiLeveUnStop);
  });

  it('🔴 la fonction partagée avec la route : l’écriture de l’action en masse, puis sa trace, au nom de l’auteur', async () => {
    const contacts = new FauxContacts();
    const traces: Array<{ tenant: string; userId: string | null; action: string; detail: unknown }> = [];
    const audit = async (tenant: string, acteur: { userId: string | null }, action: string, _cible: unknown, detail?: unknown) => {
      traces.push({ tenant, userId: acteur.userId, action, detail });
    };
    expect(await basculerConsentementEnMasse({ contacts, audit }, T, { ids: [A, C] }, 'opted_in', { auth: { userId: 'u9' } }))
      .toEqual({ affected: 0, stopsGardes: 1 });
    expect(traces).toEqual([{ tenant: T, userId: 'u9', action: 'contact.optin', detail: { affected: 0, stopsGardes: 1 } }]);
  });
});

/**
 * L'OUTIL `set_contacts_consent` : il prépare, au nom d'une personne, et ne change rien. La cible commune (les filtres de
 * `find_contacts`, ou des identifiants), résolue DANS l'espace et figée par identifiant ; l'accord dit ; le plafond des
 * opérations coûteuses compté avant de lire la cible ; qui la cible désigne, montré comme une suppression.
 */
describe('set_contacts_consent (CSM, B10, livraison 7g-4)', () => {
  const outil = OUTILS.find((o) => o.nom === 'set_contacts_consent')!;

  function deps(o: { ids?: string[]; plafond?: boolean } = {}) {
    const { m, contacts } = monterConsentement();
    for (const id of o.ids ?? []) if (!contacts.fiches.has(id)) contacts.fiches.set(id, { tenant: T, statut: 'unknown' });
    const ordre: string[] = [];
    const cibles: Array<{ tenant: string; cible: BulkTarget; limite: number }> = [];
    const d = {
      misesEnLigne: m.deps,
      offres: { offreDe: async () => ({ droits: { fonctions: new Set(['console']) } }) },
      couteux: { consommer: async () => { ordre.push('plafond'); return { accepte: o.plafond ?? true, attenteMs: 2000 }; } },
      inbox: { contactIdsDesConversations: async () => [] },
      champs: { list: async () => [] },
      contacts: {
        suiviSegments: async () => ({ boutique: null }),
        etiquettesInconnues: async () => [],
        // La résolution d'une liste d'identifiants DANS l'espace (`lireCibleMcp`).
        contactIdsForTarget: async (tenant: string, cible: BulkTarget) => {
          ordre.push('identifiants');
          return 'ids' in cible ? cible.ids.filter((id) => contacts.fiches.get(id)?.tenant === tenant) : [];
        },
      },
      // La lecture de `prepare_contacts_deletion` : les fiches vivantes de la cible, leur nom et leur numéro.
      suppression: {
        selection: async (tenant: string, cible: BulkTarget, limite: number) => {
          ordre.push('cible');
          cibles.push({ tenant, cible, limite });
          const ids = 'ids' in cible ? cible.ids : o.ids ?? [A, B];
          return ids.slice(0, limite).map((id, i) => ({
            id, profileName: id === A ? 'Léa' : null, phoneE164: `+336123456${String(i + 1).padStart(2, '0')}`, bsuid: null,
            createdAt: '2026-11-01T00:00:00.000Z',
          }));
        },
      },
    } as unknown as DepsMcp;
    return { d, m, contacts, ordre, cibles };
  }

  it('🔴 une écriture de l’offre console, au nom d’une personne, qui prépare un nouveau oui à chaque appel', () => {
    expect(outil.scope).toBe('mcp:write');
    expect(outil.exigePersonne).toBe(true);
    expect(outil.fonction).toBe('console');
    expect(outil.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false });
    expect(outil.ecran?.({}, {})).toBe('/contacts');
    expect(outilsPour({ scopes: ['mcp:read', 'mcp:write'], personne: null }).map((x) => x.nom)).not.toContain('set_contacts_consent');
  });

  it('🔴 la cible par filtres figée à la préparation, sous le plafond ; rien ne change, la page et le bouton sont rendus', async () => {
    const { d, m, contacts, ordre, cibles } = deps();
    const r = await outil.executer(d, T, { consent: 'opted_out', tags: ['salon'] }, CSM) as { recapitulatif: string[]; go_live: { bouton: string; go_live_id: string } };
    expect(ordre).toEqual(['plafond', 'cible']);
    expect(cibles).toEqual([{ tenant: T, cible: { filters: expect.objectContaining({ tags: ['salon'] }), excludeIds: [] }, limite: MAX_FICHES_PAR_CONSENTEMENT + 1 }]);
    expect(r.go_live.bouton).toBe('Passer 2 contacts en opt-out');
    expect(r.recapitulatif[0]).toMatch(/^2 contacts passent en opt-out/);
    expect(contacts.ecritures).toEqual([]);
    // Le oui garde les identifiants, jamais les critères : un contact entré depuis dans la cible n'est pas touché.
    expect(m.store.lignes.get(r.go_live.go_live_id)!.actions[0]).toMatchObject({ type: 'consentement_contacts', contacts: [A, B], accord: 'opted_out' });
  });

  it('🔴 relecture : l’outil montre qui la cible désigne, le compte et un échantillon au numéro masqué, à montrer avant le lien', async () => {
    const { d } = deps();
    const r = await outil.executer(d, T, { consent: 'opted_out', tags: ['salon'] }, CSM) as {
      count: number; sample: Array<{ name: string | null; phone: string }>; a_savoir: string;
    };
    expect(r.count).toBe(2);
    expect(r.sample).toEqual([{ name: 'Léa', phone: '+33 •• •• •• 01' }, { name: null, phone: '+33 •• •• •• 02' }]);
    expect(JSON.stringify(r)).not.toMatch(/\+336123456\d\d/);
    expect(r.a_savoir).toBe('Rien n’a changé. Montre l’échantillon et le récapitulatif à la personne, puis le lien : un administrateur '
      + 'clique « Passer 2 contacts en opt-out » dans la console. Après le clic, get_go_live avec go_live_id dit ce qui a été fait.');
    // Au plus `FICHES_DE_L_APERCU` fiches dans l'échantillon, le compte entier à côté.
    const ids = Array.from({ length: FICHES_DE_L_APERCU + 5 }, (_v, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
    const grand = await outil.executer(deps({ ids }).d, T, { consent: 'opted_out', tags: ['salon'] }, CSM) as { count: number; sample: unknown[] };
    expect([grand.count, grand.sample.length]).toEqual([FICHES_DE_L_APERCU + 5, FICHES_DE_L_APERCU]);
  });

  it('une liste d’identifiants est résolue DANS l’espace du jeton ; un identifiant d’ailleurs ne désigne personne', async () => {
    const { d, m } = deps();
    const r = await outil.executer(d, T, { consent: 'opted_out', contact_ids: [A, AILLEURS] }, CSM) as { go_live: { go_live_id: string } };
    expect(m.store.lignes.get(r.go_live.go_live_id)!.actions[0]).toMatchObject({ contacts: [A] });
  });

  it('🔴 au-delà du plafond de fiches : refusé sans découpage, la console fait le reste ; une cible vide aussi', async () => {
    const trop = deps({ ids: Array.from({ length: MAX_FICHES_PAR_CONSENTEMENT + 1 }, (_v, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`) });
    const refus = outil.executer(trop.d, T, { consent: 'opted_out', tags: ['salon'] }, CSM);
    await expect(refus).rejects.toMatchObject({ code: 'too_large' });
    await expect(refus).rejects.toThrow(/ou passez le reste par l’action en masse de la liste des contacts de la console/);
    expect(trop.m.store.lignes.size).toBe(0);
    const vide = deps({ ids: [] });
    await expect(outil.executer(vide.d, T, { consent: 'opted_out', tags: ['salon'] }, CSM)).rejects.toMatchObject({ code: 'conflict' });
  });

  it('🔴 l’accord se dit, la cible aussi, une personne aussi : sinon refusé avant le plafond, rien n’est préparé', async () => {
    const { d, m, ordre } = deps();
    for (const args of [{ tags: ['salon'] }, { consent: 'unknown', tags: ['salon'] }, { consent: true, tags: ['salon'] }, { consent: 'opted_in' }]) {
      await expect(outil.executer(d, T, args, CSM), JSON.stringify(args)).rejects.toMatchObject({ code: 'invalid_args' });
    }
    await expect(outil.executer(d, T, { consent: 'opted_in', tags: ['salon'] }, null)).rejects.toMatchObject({ code: 'forbidden' });
    expect(ordre).toEqual([]);
    expect(m.store.lignes.size).toBe(0);
  });

  it('🔴 le plafond des opérations coûteuses refuse : la cible n’est pas lue, rien n’est préparé', async () => {
    const { d, m, ordre } = deps({ plafond: false });
    await expect(outil.executer(d, T, { consent: 'opted_out', tags: ['salon'] }, CSM)).rejects.toMatchObject({ code: 'rate_limited' });
    expect(ordre).toEqual(['plafond']);
    expect(m.store.lignes.size).toBe(0);
  });

  it('le schéma et la description : consent fermé, la cible commune, le plafond sans découpage, l’échantillon, Batch, le STOP gardé', () => {
    expect(outil.entree.required).toEqual(['consent']);
    expect(outil.entree.properties.consent).toMatchObject({ enum: ['opted_in', 'opted_out'] });
    expect(Object.keys(outil.entree.properties)).toEqual(expect.arrayContaining(['tags', 'opt_in', 'contact_ids', 'conversation_ids']));
    expect(outil.description).toContain(`${MAX_FICHES_PAR_CONSENTEMENT} contacts at most. A bigger target is refused (too_large) and never split: `
      + 'narrow it, or mark the rest from the bulk action of the console\'s contact list.');
    expect(outil.description).toContain(`sample (${FICHES_DE_L_APERCU} of them at most: name, masked number)`);
    expect(outil.description).toContain('show the sample and the summary, then give the link');
    expect(outil.description).toContain('(the connector call of get_optout_push, outgoing webhooks, Batch, HubSpot)');
    expect(outil.description).toContain('a contact already opted out keeps their STOP');
    expect(outil.description).not.toMatch(/replied STOP/);
  });
});
