import { describe, it, expect } from 'vitest';
import { accepter, proposer, reprendre } from '../src/mise-en-ligne/mise-en-ligne';
import { executerEnvoi, releverEnvoi, type DepsEnvoisAuOui } from '../src/mise-en-ligne/envois';
import type { Fonction } from '../src/offres/offres';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import { creerPublicationChannelsMe, MARGE_UNICITE_MS } from '../src/channels-me/publication';
import { ChannelsMeApiError } from '../src/channels-me/client';
import type { Connexion, Message } from '../src/channels-me/types';
import type { LienRow } from '../src/channels-me/link-store.pg';
import type { EtatScenario } from '../src/workflow/store.pg';
import { envoisAuOuiInertes } from './routes-inertes';
import { ADMIN, AUTRE, CSM, T, monter } from './mise-en-ligne-fixtures';

/**
 * PUBLIER SUR LA CHAÎNE, AU OUI (lot 7 du CSM virtuel, livraison 7.11, décision de Julien du 2026-12-08) : le post part à
 * TOUS les abonnés, sans retour possible. L'outil prépare, un administrateur clique ; le clic relit le post, son lien et son
 * scénario, puis publie par la MÊME fonction que le menu Chaîne (`creerPublicationChannelsMe`, la vraie, sur des faux dont
 * les méthodes lisent `this`). 🔴 Jamais deux fois : Channels Me n'a pas de clé d'idempotence, une exécution reprise relit
 * la chaîne avant de publier.
 */
const LIEN_ID = '2b2b2b2b-2b2b-4b2b-8b2b-2b2b2b2b2b2b';
const WF = '1a1a1a1a-1a1a-4a1a-8a1a-1a1a1a1a1a1a';
const CX: Connexion = { orgId: 'org-1', channelId: 'chan-1', apiKey: 'cle-fictive', secret: 'secret-fictif' };
const TEXTE = 'Nouveautés de la semaine : *trois offres* rien que pour vous.';
const LIEN_WA = 'https://wa.me/33525680250?text=';
const CHAINES: ReadonlySet<Fonction> = new Set<Fonction>(['chaines']);

/** Les identifiants de la chaîne, rangés par espace. */
class FaussesConnexions {
  readonly parEspace = new Map<string, Connexion>([[T, CX]]);
  async getSecrets(t: string): Promise<Connexion | null> { return this.parEspace.get(t) ?? null; }
}

/** La chaîne chez Channels Me : ses messages, et les publications reçues. */
class FauxClient {
  readonly messages: Message[] = [];
  readonly publies: Array<{ text: string; mediaUrl?: string }> = [];
  lectures = 0;
  panneDeLecture = false;
  panneDePublication: ChannelsMeApiError | null = null;
  constructor(private readonly horloge: { now: number }) {}
  async getMessages(_cx: Connexion): Promise<Message[]> {
    this.lectures += 1;
    if (this.panneDeLecture) throw new ChannelsMeApiError(503, 'indisponible');
    return this.messages.map((m) => ({ ...m }));
  }
  async createMessage(_cx: Connexion, m: { text: string; mediaUrl?: string }): Promise<Message> {
    if (this.panneDePublication) throw this.panneDePublication;
    this.publies.push(m);
    const message = { id: `cm-${this.publies.length}`, text: m.text, published_at: new Date(this.horloge.now).toISOString() };
    this.messages.push(message);
    return message;
  }
}

/** Les liens de la chaîne, rangés par espace ; l'allumage de leur automation compagnon, noté. */
class FauxLiens {
  readonly lignes = new Map<string, LienRow>([[LIEN_ID, {
    id: LIEN_ID, tenantId: T, workflowId: WF, startNodeId: null, token: 'cm-a7k2m9p3', phrase: 'Je veux les offres',
    automationId: '3c3c3c3c-3c3c-4c3c-8c3c-3c3c3c3c3c3c', maxParHeure: null, createdAt: '2026-12-01T00:00:00.000Z', enabled: false,
  }]]);
  readonly allumes: string[] = [];
  panneAllumage = false;
  async byId(t: string, id: string): Promise<LienRow | null> {
    const l = this.lignes.get(id);
    return l !== undefined && l.tenantId === t ? { ...l } : null;
  }
  async allumerAutomation(t: string, id: string): Promise<void> {
    if (this.panneAllumage) throw new Error('base indisponible');
    this.allumes.push(`${t}:${id}`);
  }
  async create(): Promise<LienRow> { throw new Error('create : ne devrait pas être appelée'); }
  async supprimerAutomationCompagnon(): Promise<void> { throw new Error('supprimerAutomationCompagnon : ne devrait pas être appelée'); }
  async messagesContenantLaPhrase(): Promise<number> { throw new Error('messagesContenantLaPhrase : ne devrait pas être appelée'); }
}

/** Les traces des posts, comme la table : une par (espace, message), un doublon refusé en 23505. */
class FauxPosts {
  readonly traces: Array<{ tenant: string; cmMessageId: string; linkId: string | null }> = [];
  async create(t: string, p: { cmMessageId: string; linkId: string | null }): Promise<void> {
    if (this.traces.some((x) => x.tenant === t && x.cmMessageId === p.cmMessageId)) throw Object.assign(new Error('doublon'), { code: '23505' });
    this.traces.push({ tenant: t, ...p });
  }
}

function monterChaine(o: { offre?: 'pro' | 'entreprise'; scenario?: EtatScenario; numero?: string | null } = {}) {
  const horloge = { now: Date.parse('2026-12-08T20:00:00.000Z') };
  const connexions = new FaussesConnexions();
  const client = new FauxClient(horloge);
  const liens = new FauxLiens();
  const posts = new FauxPosts();
  const etat = { scenario: o.scenario ?? ('ok' as EtatScenario), numero: o.numero === undefined ? '+33 5 25 68 02 50' : o.numero, nom: 'Offres de la semaine' };
  const publication = creerPublicationChannelsMe({
    connexions, client, liens, posts,
    automations: { create: async () => { throw new Error('automations.create : ne devrait pas être appelée'); } },
    phraseEnConflit: async () => false,
    scenarioEtat: async (t, wf) => (t === T && wf === WF ? etat.scenario : 'inconnu'),
    getDisplayPhoneNumber: async () => etat.numero,
  });
  const envois: DepsEnvoisAuOui = {
    ...envoisAuOuiInertes,
    chaine: { publication, nomDuScenario: async (t, wf) => (t === T && wf === WF ? etat.nom : null) },
  };
  const m = monter({ envois, offre: o.offre ?? 'entreprise' });
  return { m, envois, connexions, client, liens, posts, etat, horloge };
}
const publier = (texte: string, o: { media?: string; lien?: string } = {}) => [{
  type: 'publication_chaine' as const, texte, media: o.media ?? null, lien: o.lien ?? null,
}];

describe('publier sur la chaîne, au oui (lot 7 du CSM, livraison 7.11)', () => {
  it('🔴 préparé sans rien publier, la page montre le post tel qu’il partira ; le clic publie, une fois, et allume le bouton', async () => {
    const c = monterChaine();
    const r = await proposer(c.m.deps, T, CSM, publier(TEXTE, { media: 'https://cdn.exemple.fr/offres.jpg', lien: LIEN_ID }));
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.libelle).toBe('Publier sur la chaîne');
    expect(r.valeur.recapitulatif[0]).toBe('Ce post part à TOUS les abonnés de la chaîne dès votre clic, et ne se reprend pas.');
    expect(r.valeur.recapitulatif[1]).toContain(`« ${TEXTE}\n\n${LIEN_WA}`);
    expect(r.valeur.recapitulatif[2]).toBe('Avec l’image : https://cdn.exemple.fr/offres.jpg');
    expect(r.valeur.recapitulatif[3]).toBe('Son bouton « Discuter » envoie « Je veux les offres » et lance le scénario « Offres de la semaine » ; il s’allume avec le post.');
    expect(c.client.publies).toEqual([]);
    expect(c.client.lectures).toBe(0);
    const v = await accepter(c.m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'post_publie' } }] });
    expect(c.client.publies).toHaveLength(1);
    expect(c.client.publies[0]!.text.startsWith(`${TEXTE}\n\n${LIEN_WA}`)).toBe(true);
    expect(c.client.publies[0]!.mediaUrl).toBe('https://cdn.exemple.fr/offres.jpg');
    expect(c.liens.allumes).toEqual([`${T}:${LIEN_ID}`]);
    expect(c.posts.traces).toEqual([{ tenant: T, cmMessageId: 'cm-1', linkId: LIEN_ID }]);
    // Un second clic, une reprise : rien ne repart.
    await accepter(c.m.deps, T, r.valeur.id, ADMIN);
    await reprendre(c.m.deps, T, r.valeur.id);
    expect(c.client.publies).toHaveLength(1);
  });

  it('sans bouton : le post part seul, et la page le dit', async () => {
    const c = monterChaine();
    const r = await proposer(c.m.deps, T, CSM, publier(TEXTE));
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.recapitulatif).toEqual([
      'Ce post part à TOUS les abonnés de la chaîne dès votre clic, et ne se reprend pas.',
      `Le texte, tel qu’il partira : « ${TEXTE} »`,
      'Sans bouton : le post ne démarre aucune conversation.',
    ]);
    const v = await accepter(c.m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite' });
    expect(c.client.publies).toEqual([{ text: TEXTE }]);
  });

  it('🔴 ne se prépare pas : sans connexion, un lien inconnu ou d’un autre espace, un scénario sans version publiée, sans numéro, un corps faux', async () => {
    const sansConnexion = monterChaine();
    sansConnexion.connexions.parEspace.clear();
    // Un autre espace relié à SA chaîne ne voit pas le lien de celui-ci.
    const voisin = monterChaine();
    voisin.connexions.parEspace.set(AUTRE, CX);
    const cas: Array<[ReturnType<typeof monterChaine>, string, ReturnType<typeof publier>, number]> = [
      [sansConnexion, T, publier(TEXTE), 409],
      [monterChaine(), T, publier(TEXTE, { lien: '9f9f9f9f-9f9f-4f9f-9f9f-9f9f9f9f9f9f' }), 400],
      [voisin, AUTRE, publier(TEXTE, { lien: LIEN_ID }), 400],
      [monterChaine({ scenario: 'vide' }), T, publier(TEXTE, { lien: LIEN_ID }), 409],
      [monterChaine({ numero: null }), T, publier(TEXTE, { lien: LIEN_ID }), 409],
      [monterChaine(), T, publier(''), 400],
      [monterChaine(), T, publier(TEXTE, { media: 'http://cdn.exemple.fr/offres.jpg' }), 400],
      [monterChaine(), T, publier(TEXTE, { media: 'https://127.0.0.1/offres.jpg' }), 400],
      [monterChaine(), T, publier(TEXTE, { lien: 'pas-un-uuid' }), 400],
    ];
    for (const [c, espace, demande, statut] of cas) {
      const r = await proposer(c.m.deps, espace, CSM, demande);
      expect(r.ok, JSON.stringify(demande)).toBe(false);
      if (!r.ok) expect(r.statut, JSON.stringify(demande)).toBe(statut);
      expect(c.client.publies).toEqual([]);
    }
  });

  it('réservé à l’offre qui ouvre le menu Chaîne : refusé ailleurs, avec le refus de l’offre', async () => {
    const c = monterChaine({ offre: 'pro' });
    const r = await proposer(c.m.deps, T, CSM, publier(TEXTE));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r).toMatchObject({ statut: 402, details: { fonction: 'chaines' } });
    expect(c.client.publies).toEqual([]);
  });

  it('🔴 le même post préparé deux fois par la même personne donne le MÊME bouton : deux boutons le publieraient deux fois', async () => {
    const c = monterChaine();
    const a = await proposer(c.m.deps, T, CSM, publier(TEXTE, { lien: LIEN_ID }));
    const b = await proposer(c.m.deps, T, CSM, publier(TEXTE, { lien: LIEN_ID }));
    if (!a.ok || !b.ok) throw new Error('préparation refusée');
    expect(b.valeur.id).toBe(a.valeur.id);
  });

  it('🔴 une reprise après une coupure (le post parti, le résultat pas noté) relit la chaîne et ne republie pas', async () => {
    const c = monterChaine();
    // La garde montrée, telle que le relevé l'écrit, rejouée directement : la chaîne porte déjà le post, paru après le clic.
    const envoi = await releverEnvoi(c.envois, T, CHAINES, publier(TEXTE, { lien: LIEN_ID })[0]!, c.horloge.now, {} as never);
    if (!envoi.ok || envoi.valeur.type !== 'publication_chaine') throw new Error('relevé refusé');
    const accepteeLe = new Date(c.horloge.now).toISOString();
    c.client.messages.push({ id: 'cm-avant', text: envoi.valeur.texteFinal, published_at: new Date(c.horloge.now + 2000).toISOString() });
    const ctx = { miseEnLigne: 'm-1', cle: 'oui:m-1:1', accepteeLe, maintenant: c.horloge.now, prolonger: async () => true };
    expect(await executerEnvoi(c.envois, T, envoi.valeur, { auth: ADMIN }, async () => {}, ctx)).toEqual({ ok: true, etat: 'post_deja_publie' });
    expect(c.client.publies).toEqual([]);
    // La publication interrompue n'avait peut-être allumé ni le bouton ni écrit la trace : la reprise les répare.
    expect(c.liens.allumes).toEqual([`${T}:${LIEN_ID}`]);
    expect(c.posts.traces).toEqual([{ tenant: T, cmMessageId: 'cm-avant', linkId: LIEN_ID }]);
    // Rejouée encore, la trace déjà là ne fait pas échouer la reprise (son index unique la refuse en silence), et ne se
    // compte pas comme une trace manquante.
    expect(await executerEnvoi(c.envois, T, envoi.valeur, { auth: ADMIN }, async () => {}, ctx)).toEqual({ ok: true, etat: 'post_deja_publie' });
    expect(c.posts.traces).toHaveLength(1);
    expect(await c.envois.chaine.publication.dejaParu({ tenantId: T, texte: envoi.valeur.texteFinal, depuis: accepteeLe, linkId: LIEN_ID }))
      .toEqual({ paru: true, avertissements: [] });
  });

  it('un message au même corps mais au texte final différent (un autre bouton) ne compte pas : le post part', async () => {
    const c = monterChaine();
    const envoi = await releverEnvoi(c.envois, T, CHAINES, publier(TEXTE, { lien: LIEN_ID })[0]!, c.horloge.now, {} as never);
    if (!envoi.ok) throw new Error(envoi.erreur);
    c.client.messages.push({ id: 'cm-autre', text: `${TEXTE}\n\nhttps://wa.me/33600000000?text=autre`, published_at: new Date(c.horloge.now).toISOString() });
    c.client.messages.push({ id: 'cm-brouillon', text: TEXTE, published_at: null, is_draft: true });
    const ctx = { miseEnLigne: 'm-1', cle: 'oui:m-1:1', accepteeLe: new Date(c.horloge.now).toISOString(), maintenant: c.horloge.now, prolonger: async () => true };
    expect(await executerEnvoi(c.envois, T, envoi.valeur, { auth: ADMIN }, async () => {}, ctx)).toEqual({ ok: true, etat: 'post_publie' });
    expect(c.client.publies).toHaveLength(1);
  });

  it('un brouillon au même texte, sans date, ne compte pas comme paru : nos posts partent en publication immédiate', async () => {
    const c = monterChaine();
    const envoi = await releverEnvoi(c.envois, T, CHAINES, publier(TEXTE)[0]!, c.horloge.now, {} as never);
    if (!envoi.ok) throw new Error(envoi.erreur);
    c.client.messages.push({ id: 'cm-brouillon', text: TEXTE, published_at: null, is_draft: true });
    const ctx = { miseEnLigne: 'm-1', cle: 'oui:m-1:1', accepteeLe: new Date(c.horloge.now).toISOString(), maintenant: c.horloge.now, prolonger: async () => true };
    expect(await executerEnvoi(c.envois, T, envoi.valeur, { auth: ADMIN }, async () => {}, ctx)).toEqual({ ok: true, etat: 'post_publie' });
  });

  it('publié, mais le bouton n’a pas pu s’allumer : la page le dit, au lieu d’un « publié » qui cacherait un bouton mort', async () => {
    const c = monterChaine();
    const r = await proposer(c.m.deps, T, CSM, publier(TEXTE, { lien: LIEN_ID }));
    if (!r.ok) throw new Error(r.erreur);
    c.liens.panneAllumage = true;
    const v = await accepter(c.m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'post_publie_bouton_eteint' } }] });
    expect(c.client.publies).toHaveLength(1);
  });

  it('un post identique paru bien AVANT le clic (au-delà de la marge) ne bloque pas une nouvelle publication', async () => {
    const c = monterChaine();
    const envoi = await releverEnvoi(c.envois, T, CHAINES, publier(TEXTE)[0]!, c.horloge.now, {} as never);
    if (!envoi.ok) throw new Error(envoi.erreur);
    const accepteeLe = new Date(c.horloge.now).toISOString();
    c.client.messages.push({ id: 'cm-ancien', text: TEXTE, published_at: new Date(c.horloge.now - MARGE_UNICITE_MS - 60_000).toISOString() });
    const ctx = { miseEnLigne: 'm-1', cle: 'oui:m-1:1', accepteeLe, maintenant: c.horloge.now, prolonger: async () => true };
    expect(await executerEnvoi(c.envois, T, envoi.valeur, { auth: ADMIN }, async () => {}, ctx)).toEqual({ ok: true, etat: 'post_publie' });
    expect(c.client.publies).toHaveLength(1);
    // Dans la marge (l'horloge du fournisseur peut retarder sur la nôtre), il compte comme déjà paru.
    const d = monterChaine();
    d.client.messages.push({ id: 'cm-marge', text: `  ${TEXTE}  `, published_at: new Date(d.horloge.now - MARGE_UNICITE_MS + 60_000).toISOString() });
    expect(await executerEnvoi(d.envois, T, envoi.valeur, { auth: ADMIN }, async () => {}, ctx)).toEqual({ ok: true, etat: 'post_deja_publie' });
    expect(d.client.publies).toEqual([]);
  });

  it('un message au même texte SANS date de parution compte comme déjà paru : dans le doute, rien ne repart', async () => {
    const c = monterChaine();
    const envoi = await releverEnvoi(c.envois, T, CHAINES, publier(TEXTE)[0]!, c.horloge.now, {} as never);
    if (!envoi.ok) throw new Error(envoi.erreur);
    c.client.messages.push({ id: 'cm-sans-date', text: TEXTE, published_at: null });
    const ctx = { miseEnLigne: 'm-1', cle: 'oui:m-1:1', accepteeLe: new Date(c.horloge.now).toISOString(), maintenant: c.horloge.now, prolonger: async () => true };
    expect(await executerEnvoi(c.envois, T, envoi.valeur, { auth: ADMIN }, async () => {}, ctx)).toEqual({ ok: true, etat: 'post_deja_publie' });
    expect(c.client.publies).toEqual([]);
  });

  it('🔴 la chaîne illisible au moment de publier : une panne, RIEN ne part, la mise en ligne reste à reprendre', async () => {
    const c = monterChaine();
    const r = await proposer(c.m.deps, T, CSM, publier(TEXTE));
    if (!r.ok) throw new Error(r.erreur);
    c.client.panneDeLecture = true;
    const v = await accepter(c.m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'interrompue' });
    expect(c.client.publies).toEqual([]);
    // Lisible de nouveau, la reprise publie, une fois.
    c.client.panneDeLecture = false;
    const w = await reprendre(c.m.deps, T, r.valeur.id);
    expect(w.ok && w.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'post_publie' } }] });
    expect(c.client.publies).toHaveLength(1);
  });

  it('une réponse perdue (Channels Me n’a pas répondu à temps) : refusé, avec la consigne de regarder la chaîne avant de recommencer', async () => {
    const c = monterChaine();
    const r = await proposer(c.m.deps, T, CSM, publier(TEXTE));
    if (!r.ok) throw new Error(r.erreur);
    c.client.panneDePublication = new ChannelsMeApiError(0, 'délai dépassé');
    const v = await accepter(c.m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'ambigu' } }] });
    const resultat = v.ok ? v.valeur.actions[0]!.resultat : null;
    expect(resultat !== null && !resultat.ok && resultat.message).toContain('Regardez la chaîne elle-même');
  });

  it('🔴 le scénario du bouton renommé entre le clic et une reprise : rien n’est publié, et la page le dit', async () => {
    const c = monterChaine();
    const r = await proposer(c.m.deps, T, CSM, publier(TEXTE, { lien: LIEN_ID }));
    if (!r.ok) throw new Error(r.erreur);
    // Le clic tombe sur une chaîne illisible : la mise en ligne reste acceptée, à reprendre.
    c.client.panneDeLecture = true;
    await accepter(c.m.deps, T, r.valeur.id, ADMIN);
    c.client.panneDeLecture = false;
    c.etat.nom = 'Un autre nom';
    const v = await reprendre(c.m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'modifiee' } }] });
    expect(c.client.publies).toEqual([]);
  });

  it('🔴 le post DÉJÀ paru, puis son scénario renommé avant la reprise : « déjà paru », jamais « rien n’a été publié »', async () => {
    const c = monterChaine();
    const r = await proposer(c.m.deps, T, CSM, publier(TEXTE, { lien: LIEN_ID }));
    if (!r.ok) throw new Error(r.erreur);
    const envoi = await releverEnvoi(c.envois, T, CHAINES, publier(TEXTE, { lien: LIEN_ID })[0]!, c.horloge.now, {} as never);
    if (!envoi.ok || envoi.valeur.type !== 'publication_chaine') throw new Error('relevé refusé');
    c.client.panneDeLecture = true;
    await accepter(c.m.deps, T, r.valeur.id, ADMIN);
    c.client.panneDeLecture = false;
    // Le post était parti avant la coupure ; le scénario est renommé depuis.
    c.client.messages.push({ id: 'cm-parti', text: envoi.valeur.texteFinal, published_at: new Date(c.horloge.now).toISOString() });
    c.etat.nom = 'Un autre nom';
    const v = await reprendre(c.m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'post_deja_publie' } }] });
    expect(c.client.publies).toEqual([]);
  });

  it('🔴 prepare_channel_post : au nom d’une personne, il rend le récapitulatif et le bouton du oui, et ne publie rien', async () => {
    const c = monterChaine();
    const outil = OUTILS.find((o) => o.nom === 'prepare_channel_post')!;
    const deps = { misesEnLigne: c.m.deps } as unknown as DepsMcp;
    await expect(outil.executer(deps, T, { text: TEXTE }, null)).rejects.toMatchObject({ code: 'forbidden' });
    const r = await outil.executer(deps, T, { text: TEXTE, link_id: LIEN_ID }, CSM) as { recapitulatif: string[]; go_live: Record<string, unknown> };
    expect(r.recapitulatif).toHaveLength(3);
    expect(r.go_live).toMatchObject({ bouton: 'Publier sur la chaîne', lien: expect.stringContaining('/mise-en-ligne?id=') });
    expect(c.client.publies).toEqual([]);
    await expect(outil.executer(deps, T, { text: TEXTE, image_url: 'http://cdn.exemple.fr/a.jpg' }, CSM)).rejects.toMatchObject({ code: 'invalid_args' });
    await expect(outil.executer(deps, T, { text: TEXTE, link_id: '9f9f9f9f-9f9f-4f9f-9f9f-9f9f9f9f9f9f' }, CSM)).rejects.toMatchObject({ code: 'invalid_args' });
  });
});
