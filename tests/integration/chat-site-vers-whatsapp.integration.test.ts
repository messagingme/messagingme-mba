import '../../src/charger-env';
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import { Pool } from 'pg';
import type { JobEntrantDuSite } from '../../src/chat-site/entrant';
import { PgLectureDuSite } from '../../src/chat-site/lecture.pg';
import { messageDeSuite } from '../../src/chat-site/suite';
import { pgSsl } from '../../src/db/ssl';
import type { MetaClient } from '../../src/meta/client';
import { PgWidgetStore } from '../../src/widgets/store.pg';
import type { WorkflowGraph, WorkflowNodeType } from '../../src/workflow/graph';
import { receptionDuSite } from '../aide/reception-du-site';

/**
 * UN VISITEUR COMMENCE SUR LE SITE ET FINIT SUR WHATSAPP, par les deux réceptions de production (`tests/aide/reception-du-site.ts`) et une
 * vraie base. Le client d'envoi de Meta est la seule pièce fausse : ce qu'il aurait envoyé se lit dans `envoyes`.
 *
 * ⚠️ Ne PAS le lancer en local (ancienne base de production dans le `.env`) : la CI, ou le banc PGlite.
 */
const url = process.env.DATABASE_URL ?? '';
const PN = 'pn-itest-vers-whatsapp';
const n = (id: string, type: WorkflowNodeType, data: Record<string, unknown> = {}) => ({ id, type, position: { x: 0, y: 0 }, data });
const e = (source: string, target: string, sourceHandle?: string) => ({ id: `${source}-${target}`, source, target, ...(sourceHandle ? { sourceHandle } : {}) });

const DEVIS: WorkflowGraph = {
  nodes: [
    n('accueil', 'quick_message', { body: 'Que cherchez-vous ?', quickReplies: ['Un devis', 'Rien'] }),
    n('etiquette', 'tag', { tag: 'devis' }),
    n('quand', 'question', { body: 'Pour quand ?', buttonLabel: 'Choisir', rows: [{ title: 'Ce mois-ci' }, { title: 'Plus tard' }] }),
    n('merci', 'quick_message', { body: 'Votre conseiller arrive.' }),
    n('equipe', 'inbox'),
  ],
  edges: [e('accueil', 'etiquette', 'btn:0'), e('etiquette', 'quand'), e('quand', 'merci', 'row:1'), e('merci', 'equipe')],
};
const APRES_UNE_ATTENTE: WorkflowGraph = {
  nodes: [n('bonjour', 'quick_message', { body: 'Nous préparons votre réponse.' }), n('pause', 'wait', { delay: 1, unit: 'hours' }), n('suite', 'quick_message', { body: 'La voici.', quickReplies: ['Merci'] })],
  edges: [e('bonjour', 'pause'), e('pause', 'suite')],
};

const OFFRE: WorkflowGraph = {
  nodes: [n('offre', 'template', { templateName: 'itest_offre', language: 'fr', templateButtons: [{ type: 'QUICK_REPLY', text: 'Je la veux' }] }), n('note', 'quick_message', { body: 'C’est noté.' })],
  edges: [e('offre', 'note', 'btn:0')],
};
/** Ce template, tel que Meta le rend. */
const MODELE = {
  id: '1', name: 'itest_offre', status: 'APPROVED', category: 'MARKETING', language: 'fr', body: 'Notre offre du mois.', headerFormat: null,
  buttons: [{ type: 'QUICK_REPLY', text: 'Je la veux' }], isCarousel: false, editable: true,
};

describe.skipIf(!url)('du Live Chat à WhatsApp (Postgres)', () => {
  let pool: Pool;
  let t = '';
  let banc: ReturnType<typeof receptionDuSite>;
  let lecture: PgLectureDuSite;
  let k = 0;
  /** Ce qui serait parti chez Meta, à qui : le texte, puis ses boutons ou ses lignes. */
  const envoyes: string[] = [];
  /** Meta refuse d'envoyer. */
  let refus: Error | null = null;
  const codes = new Map<WorkflowGraph, string>();

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    banc = receptionDuSite(pool);
    lecture = new PgLectureDuSite(pool);
    t = (await pool.query<{ id: string }>(`insert into tenants (name, offre_entreprise) values ('itest-vers-whatsapp', true) returning id`)).rows[0]!.id;
    await pool.query(`insert into waba (id, tenant_id) values ('waba-itest-vers-whatsapp', $1)`, [t]);
    await pool.query(
      `insert into phone_numbers (id, tenant_id, waba_id, display_phone_number, status) values ($1, $2, 'waba-itest-vers-whatsapp', '+33 6 00 00 00 01', 'CONNECTED')`, [PN, t]);
    const envoi = (dire: (...a: never[]) => string) => async (a: string, ...reste: never[]) => {
      if (refus) throw refus;
      envoyes.push(`${a} ${dire(...reste)}`);
      return { messageId: `wamid.itest.${k += 1}` };
    };
    vi.spyOn(banc.socle.metaFactory, 'clientForTenant').mockResolvedValue({
      sendText: envoi((corps: string) => corps),
      sendInteractive: envoi((corps: string, boutons: { text: string }[]) => `${corps} [${boutons.map((b) => b.text).join(' | ')}]`),
      sendList: envoi((corps: string, bouton: string, lignes: { title: string }[]) => `${corps} [${bouton} : ${lignes.map((l) => l.title).join(' | ')}]`),
      sendMarketing: ({ to, template }: { to: string; template: { name: string } }) => envoi(() => `template ${template.name}`)(to),
      signalerSaisie: async () => {},
    } as unknown as MetaClient);
    vi.spyOn(banc.socle.metaFactory, 'templateClientForTenant').mockResolvedValue({ list: async () => [MODELE] } as never);
  });
  beforeEach(() => { envoyes.length = 0; banc.enfiles.length = 0; refus = null; });
  afterAll(async () => {
    vi.restoreAllMocks();
    await pool.query('delete from tenants where id = $1', [t]);
    await pool.end();
  });

  /** Le widget du site qui mène à ce scénario ; sans scénario, « Qui répond » décide. */
  const widgetVers = async (graphe: WorkflowGraph): Promise<string> => {
    const deja = codes.get(graphe);
    if (deja) return deja;
    const nom = `itest ${codes.size}`;
    const { id } = await banc.socle.workflowStore.insert(t, nom, graphe, 'general');
    await banc.socle.workflowStore.publish(id, t);
    const w = await new PgWidgetStore(pool).creer(t, {
      nom, phrase: `bonjour ${nom}`, devenir: 'scenario', agentId: null, workflowId: id, couleur: '#25d366', position: 'bas_droite',
      libelle: null, avatarUrl: null, badge: true, actif: true, maxParHeure: null, ouvre: 'site', chat: null,
    });
    codes.set(graphe, w.code);
    return w.code;
  };
  const personne = () => ({ v: `site_${(k += 1).toString(16).padStart(32, '0')}`, w: `336${String(20_000_000 + (k += 1))}` });
  const surLeSite = async (v: string, code: string, sur: Partial<JobEntrantDuSite> = {}): Promise<void> => banc.recevoir({
    tenantId: t, code, visiteurId: v, messageId: `site:${v}:${k += 1}`, texte: 'bonjour', appui: null, ouvertureVue: false, recuLe: new Date().toISOString(), ...sur,
  });
  const surWhatsapp = async (w: string, message: object, field = 'messages'): Promise<object> => {
    const recu = { entry: [{ changes: [{ field, value: { metadata: { phone_number_id: PN }, messages: [{ id: `wamid.recu.${k += 1}`, from: w, timestamp: String(Math.floor(Date.now() / 1000)), ...message }] } }] }] };
    await banc.recevoirWhatsapp(recu);
    return recu;
  };
  /** Le message déjà écrit que l'icône ouvre dans WhatsApp, envoyé tel quel. */
  const continuer = async (v: string, w: string, field?: string): Promise<object> =>
    surWhatsapp(w, { type: 'text', text: { body: messageDeSuite((await banc.socle.suitesDuSite.codeDe(t, v))!, 'fr') } }, field);
  /** Le fil de cette adresse, tel que l'Inbox le montre : le canal, qui parle, le texte. Le code change à chaque fois : il se tait ici. */
  const fil = async (adresse: string): Promise<string[]> => (await pool.query<{ ligne: string }>(
    `select concat(case m.channel when 'site' then 'site' else 'whatsapp' end, case m.direction when 'in' then ' > ' else ' < ' end, m.body) as ligne
       from conversation_messages m join conversations c on c.id = m.conversation_id where c.tenant_id = $1 and c.wa_id = $2 order by m.created_at, m.id`, [t, adresse]))
    .rows.map((r) => r.ligne.replace(/\(.{4}-.{4}\)/, '(code)'));
  const tenuPar = async (adresse: string): Promise<string | undefined> => (await pool.query<{ o: string }>(
    'select control_owner as o from conversations where tenant_id = $1 and wa_id = $2', [t, adresse])).rows[0]?.o;
  const parcours = async (adresse: string): Promise<string[]> => (await pool.query<{ p: string }>(
    `select concat(status, ' ', current_node) as p from workflow_runs where tenant_id = $1 and wa_id = $2 order by created_at`, [t, adresse])).rows.map((r) => r.p.trim());

  it('🔴 la question du site revient sur WhatsApp avec ses choix, un choix fait avancer le scénario, et le site ne montre plus rien', async () => {
    const { v, w } = personne();
    const code = await widgetVers(DEVIS);
    await surLeSite(v, code, { texte: 'Un devis', appui: { id: 'btn:0', message: null }, ouvertureVue: true });
    expect(await parcours(v)).toEqual(['waiting quand']);

    const recu = await continuer(v, w);
    expect(envoyes).toEqual([`${w} Pour quand ? [Choisir : Ce mois-ci | Plus tard]`]);
    expect(await parcours(w)).toEqual(['done', 'waiting quand']);
    // Meta redélivre : la question n'est pas reposée.
    await banc.recevoirWhatsapp(recu);
    expect(envoyes).toHaveLength(1);

    await surWhatsapp(w, { type: 'interactive', interactive: { list_reply: { id: 'row:1', title: 'Plus tard' } } });
    expect(envoyes.slice(1)).toEqual([`${w} Votre conseiller arrive.`]);
    expect(await fil(w)).toEqual([
      'site < Que cherchez-vous ?', 'site > Un devis', 'site < Pour quand ?', 'whatsapp > Je continue ici ma conversation (code)',
      'whatsapp < Pour quand ?', 'whatsapp > Plus tard', 'whatsapp < Votre conseiller arrive.',
    ]);
    expect(await tenuPar(w)).toBe('app_human');
    const { rows } = await pool.query(`select phone_e164, visiteur_id, tags from contacts where tenant_id = $1 and (visiteur_id = $2 or phone_e164 = $3)`, [t, v, `+${w}`]);
    expect(rows).toEqual([{ phone_e164: `+${w}`, visiteur_id: null, tags: [`widget-${code}`, 'devis'].sort() }]);

    expect([await fil(v), await lecture.fil(t, v, null), await banc.socle.suitesDuSite.suivie(t, v)]).toEqual([[], [], w]);
  });

  it('🔴 déjà client, avec un scénario resté sans réponse sur WhatsApp : une seule fiche, et c’est la question du site qui est reposée', async () => {
    const { v, w } = personne();
    await banc.socle.contactStore.upsertFromInbound(t, w, 'Camille');
    const ancien = (await banc.socle.workflowStore.insert(t, 'itest ancien', { nodes: [n('relance', 'quick_message', { body: 'Toujours intéressé ?', quickReplies: ['Oui'] })], edges: [] }, 'general')).id;
    await banc.socle.workflowStore.publish(ancien, t);
    await banc.socle.workflowRuntime.lancements.lancer({
      type: 'automatisme_publicite_ou_widget', tenantId: t, workflowId: ancien, waId: w, blocDeDepart: null, fenetreOuverte: true, messageDeclencheur: `wamid.recu.${k += 1}`,
    } as never);
    expect(await parcours(w)).toEqual(['waiting relance']);

    await surLeSite(v, await widgetVers(DEVIS));
    envoyes.length = 0;
    await continuer(v, w);
    expect(envoyes).toEqual([`${w} Que cherchez-vous ? [Un devis | Rien]`]);
    expect((await parcours(w)).filter((p) => !p.startsWith('done'))).toEqual(['waiting accueil']);
    expect((await pool.query('select 1 from contacts where tenant_id = $1 and (visiteur_id = $2 or phone_e164 = $3)', [t, v, `+${w}`])).rowCount).toBe(1);
  });

  it('un template qui attendait sur le site repart en vrai template, dans sa catégorie : le même scénario, joué sur WhatsApp, l’aurait payé', async () => {
    const { v, w } = personne();
    await surLeSite(v, await widgetVers(OFFRE));
    expect(envoyes).toEqual([]);
    await continuer(v, w);
    expect(envoyes).toEqual([`${w} template itest_offre`]);
    await surWhatsapp(w, { type: 'button', button: { payload: 'btn:0', text: 'Je la veux' } });
    expect(envoyes.slice(1)).toEqual([`${w} C’est noté.`]);
    expect((await fil(w)).slice(0, 2)).toEqual(['site > bonjour', 'site < Notre offre du mois.']);
  });

  it('🔴 le scénario attend son heure : rien n’est dit, puis la suite part sur WhatsApp', async () => {
    const { v, w } = personne();
    await surLeSite(v, await widgetVers(APRES_UNE_ATTENTE));
    await continuer(v, w);
    expect([envoyes, await parcours(w)]).toEqual([[], ['sleeping pause']]);

    await pool.query(`update workflow_runs set resume_at = now() - interval '1 minute' where tenant_id = $1 and wa_id = $2`, [t, w]);
    const { executor, runStore } = banc.socle.workflowRuntime;
    for (const r of await runStore.claimDueSleeping(10)) await executor.resume(r);
    expect(envoyes).toEqual([`${w} La voici. [Merci]`]);
  });

  it('🔴 l’équipe tenait la conversation, sur le site ou sur WhatsApp : elle la garde, aucune question ne part', async () => {
    for (const cote of ['site', 'whatsapp'] as const) {
      const { v, w } = personne();
      await surLeSite(v, await widgetVers(DEVIS));
      if (cote === 'whatsapp') await surWhatsapp(w, { type: 'text', text: { body: 'bonjour' } });
      await banc.socle.fil.reprendreLaMain(t, cote === 'site' ? v : w, { cause: 'itest' });
      await continuer(v, w);
      expect([envoyes, await tenuPar(w)], cote).toEqual([[], 'app_human']);
      expect((await fil(w)).at(-1), cote).toBe('whatsapp > Je continue ici ma conversation (code)');
    }
  });

  it('🔴 l’agent IA garde la même conversation : son tour part vers WhatsApp, sans qu’il se présente deux fois', async () => {
    const { v, w } = personne();
    const agentId = (await pool.query<{ id: string }>(
      `insert into agents (tenant_id, label, mention_ia, modele, status) values ($1, 'itest', 'Je suis une IA.', 'm', 'active') returning id`, [t])).rows[0]!.id;
    await surLeSite(v, await widgetVers({ nodes: [n('ia', 'agent', { agentId })], edges: [] }));
    const tours = () => banc.enfiles.filter((x) => x.file === 'agent-turn').map((x) => x.job as { sessionId: string; waId: string; raison: string });
    const [premier] = tours();
    expect(premier).toMatchObject({ waId: v, raison: 'demarrage' });

    await continuer(v, w);
    expect(tours().slice(1)).toEqual([expect.objectContaining({ waId: w, raison: 'message', sessionId: premier!.sessionId })]);
    expect([envoyes, await parcours(w)]).toEqual([[], ['waiting ia']]);
  });

  it('🔴 un client désabonné ne reçoit pas la question : le scénario s’arrête, et son message attend comme celui de tout désabonné', async () => {
    const { v, w } = personne();
    const { w: temoin } = personne();
    for (const adresse of [w, temoin]) {
      await banc.socle.contactStore.upsertFromInbound(t, adresse, 'Camille');
      await banc.socle.contactStore.setOptInByWaId(t, adresse, 'opted_out', 'personne', 'itest', `wamid.stop.${adresse}`);
    }
    await surWhatsapp(temoin, { type: 'text', text: { body: 'bonjour' } });
    await surLeSite(v, await widgetVers(DEVIS));
    await continuer(v, w);
    expect(envoyes).toEqual([]);
    expect((await parcours(w)).filter((p) => /waiting|sleeping/.test(p))).toEqual([]);
    expect(await tenuPar(w)).toBe(await tenuPar(temoin));
  });

  it('🔴 WhatsApp refuse l’envoi : le scénario s’arrête, et l’équipe le voit', async () => {
    const { v, w } = personne();
    await surLeSite(v, await widgetVers(DEVIS));
    refus = new Error('numéro suspendu');
    await continuer(v, w);
    expect((await parcours(w)).filter((p) => /waiting|sleeping/.test(p))).toEqual([]);
    expect(await tenuPar(w)).toBe('app_human');
  });

  it('🔴 le client figurait sur la liste de l’agent de Meta : son message arrive en « standby », et c’est le scénario du site qui lui répond', async () => {
    const { v, w } = personne();
    const retirer = vi.spyOn(banc.socle.listeDeLAgent, 'retirer').mockImplementation(async (tenant, wa) => {
      await pool.query('delete from mba_liste where tenant_id = $1 and wa_id = $2', [tenant, wa]);
      return true;
    });
    await pool.query(`insert into mba_liste (tenant_id, wa_id, phone_number_id, entree_id) values ($1, $2, $3, 'itest')`, [t, w, PN]);
    await surLeSite(v, await widgetVers(DEVIS));
    await continuer(v, w, 'standby');
    expect(retirer).toHaveBeenCalledWith(t, w);
    expect(envoyes).toEqual([`${w} Que cherchez-vous ? [Un devis | Rien]`]);
    retirer.mockRestore();
  });

  it('🔴 un message parti du site juste avant, traité juste après : il prend sa place dans la conversation, sans rien relancer', async () => {
    const { v, w } = personne();
    const code = await widgetVers(DEVIS);
    await surLeSite(v, code);
    await continuer(v, w);
    envoyes.length = 0;
    await surLeSite(v, code, { texte: 'Un devis', appui: { id: 'btn:0', message: null } });
    expect((await fil(w)).at(-1)).toBe('site > Un devis');
    expect([envoyes, await fil(v), await parcours(w)]).toEqual([[], [], ['done', 'waiting accueil']]);
    expect((await pool.query('select 1 from contacts where tenant_id = $1 and visiteur_id = $2', [t, v])).rowCount).toBe(0);
  });

  it('un code qui n’est à personne : le message suit son cours, comme celui d’un inconnu', async () => {
    const { w } = personne();
    await surWhatsapp(w, { type: 'text', text: { body: messageDeSuite('zzzzzzzz', 'fr') } });
    expect(await fil(w)).toEqual(['whatsapp > Je continue ici ma conversation (code)']);
    expect(await tenuPar(w)).toBe('app_human');
  });
});
