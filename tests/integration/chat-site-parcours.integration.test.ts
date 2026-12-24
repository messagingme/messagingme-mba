import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import type { JobEntrantDuSite } from '../../src/chat-site/entrant';
import { PgLectureDuSite } from '../../src/chat-site/lecture.pg';
import type { MetaTemplateClient, TemplateSummary } from '../../src/meta/templates';
import { PgWidgetStore } from '../../src/widgets/store.pg';
import type { WorkflowGraph, WorkflowNodeType } from '../../src/workflow/graph';
import { receptionDuSite } from '../aide/reception-du-site';

/**
 * UN VISITEUR PARLE À UN SCÉNARIO, de la file à la base, par le socle de production (`tests/aide/reception-du-site.ts`) : ce que
 * les tests unitaires prouvent pièce par pièce, joué d'un bout à l'autre.
 *
 * ⚠️ Ne PAS le lancer en local (ancienne base de production dans le `.env`) : la CI, ou le banc PGlite.
 */
const url = process.env.DATABASE_URL ?? '';
const n = (id: string, type: WorkflowNodeType, data: Record<string, unknown> = {}) => ({ id, type, position: { x: 0, y: 0 }, data });
const e = (source: string, target: string, sourceHandle?: string) => ({ id: `${source}-${target}`, source, target, ...(sourceHandle ? { sourceHandle } : {}) });

const SCENARIO: WorkflowGraph = {
  nodes: [
    n('accueil', 'quick_message', { body: 'Que cherchez-vous ?', quickReplies: ['Un devis', 'Rien'] }),
    n('etiquette', 'tag', { tag: 'devis' }),
    n('tri', 'condition', { match: 'all', clauses: [{ kind: 'tag', op: 'has', tag: 'devis' }] }),
    n('question', 'question', { body: 'Pour quand ?', buttonLabel: 'Choisir', rows: [{ title: 'Ce mois-ci' }, { title: 'Plus tard' }] }),
    n('merci', 'quick_message', { body: 'Votre conseiller arrive.' }),
    n('equipe', 'inbox'),
  ],
  edges: [e('accueil', 'etiquette', 'btn:0'), e('etiquette', 'tri'), e('tri', 'question', 'true'), e('tri', 'equipe', 'false'), e('question', 'merci', 'row:1'), e('merci', 'equipe')],
};

/** Un modèle Marketing, tel que Meta le rend, et le scénario qui l'envoie. */
const OFFRE: TemplateSummary = {
  id: '1', name: 'offre_rentree', status: 'APPROVED', category: 'MARKETING', language: 'fr', body: 'Une offre vous attend.', headerFormat: 'TEXT',
  headerText: 'La rentrée', footer: 'À bientôt', buttons: [{ type: 'QUICK_REPLY', text: 'Je la prends' }, { type: 'QUICK_REPLY', text: 'Plus tard' }],
  isCarousel: false, editable: true,
};
const AVEC_MODELE: WorkflowGraph = {
  nodes: [
    n('offre', 'template', { templateName: OFFRE.name, language: 'fr', templateButtons: OFFRE.buttons }),
    n('prise', 'quick_message', { body: 'Elle est à vous.' }), n('relance', 'quick_message', { body: 'Nous vous la redirons.' }),
  ],
  edges: [e('offre', 'prise', 'btn:0'), e('offre', 'relance', 'btn:1')],
};

describe.skipIf(!url)('un visiteur parle à un scénario (Postgres)', () => {
  let pool: Pool;
  let t = '';
  let code = '';
  let banc: ReturnType<typeof receptionDuSite>;
  let lecture: PgLectureDuSite;
  let numero = 0;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    banc = receptionDuSite(pool);
    lecture = new PgLectureDuSite(pool);
    t = (await pool.query<{ id: string }>(`insert into tenants (name, offre_entreprise) values ('itest-chat-site-parcours', true) returning id`)).rows[0]!.id;
    code = await widgetVers('Accueil du site', SCENARIO);
  });
  /** Un scénario publié et le widget du site qui y mène ; rend son code. */
  const widgetVers = async (nom: string, graphe: WorkflowGraph): Promise<string> => {
    const scenarios = banc.socle.workflowStore;
    const { id } = await scenarios.insert(t, nom, graphe, 'general');
    await scenarios.publish(id, t);
    return (await new PgWidgetStore(pool).creer(t, {
      nom, phrase: `itest bonjour ${nom}`, devenir: 'scenario', agentId: null, workflowId: id, couleur: '#25d366', position: 'bas_droite',
      libelle: null, avatarUrl: null, badge: true, actif: true, maxParHeure: null, ouvre: 'site', chat: null,
    })).code;
  };
  afterEach(() => { banc.enfiles.length = 0; });
  afterAll(async () => {
    await pool.query('delete from tenants where id = $1', [t]);
    await pool.end();
  });

  const visiteur = (): string => `site_${(numero += 1).toString(16).padStart(32, '0')}`;
  const job = (v: string, sur: Partial<JobEntrantDuSite>): JobEntrantDuSite => ({
    tenantId: t, code, visiteurId: v, messageId: `site:${v}:${numero += 1}`, texte: 'bonjour', appui: null, ouvertureVue: false, recuLe: new Date().toISOString(), ...sur,
  });
  const fil = async (v: string) => {
    const { messages, robot } = await lecture.fil(t, v, null);
    return { textes: messages.map((m) => `${m.de === 'site' ? '' : '> '}${m.contenu.texte}`), dernier: messages.at(-1), robot };
  };
  const fiche = async (v: string) => (await pool.query<{ tags: string[]; opt_in_status: string }>(
    'select tags, opt_in_status from contacts where tenant_id = $1 and visiteur_id = $2', [t, v])).rows[0];

  it('🔴 il touche le bouton de l’ouverture, répond au menu, et l’équipe prend la suite', async () => {
    const v = visiteur();
    await banc.recevoir(job(v, { texte: 'Un devis', appui: { id: 'btn:0', message: null }, ouvertureVue: true }));
    const milieu = await fil(v);
    expect(milieu.textes).toEqual(['Que cherchez-vous ?', '> Un devis', 'Pour quand ?']);
    expect(milieu.robot).toBe(true);
    expect((await fiche(v))!.tags.sort()).toEqual(['devis', `widget-${code}`]);

    const menu = milieu.dernier!;
    expect(await lecture.reponseProposee(t, v, menu.id, 'row:1')).toBe('Plus tard');
    const reponse = job(v, { texte: 'Plus tard', appui: { id: 'row:1', message: menu.id } });
    await banc.recevoir(reponse);
    // Renvoyé par le navigateur, ou rejoué par la file : rien ne se refait.
    await banc.recevoir(reponse);
    expect(await fil(v)).toMatchObject({
      textes: ['Que cherchez-vous ?', '> Un devis', 'Pour quand ?', '> Plus tard', 'Votre conseiller arrive.'], robot: false,
    });

    // Tenue par l'équipe, la conversation ne repart pas toute seule ; « stop » n'y est qu'un mot.
    await banc.recevoir(job(v, { texte: 'STOP' }));
    expect((await fil(v)).textes.slice(-1)).toEqual(['> STOP']);
    expect((await fiche(v))!.opt_in_status).toBe('unknown');
  });

  it('il écrit au lieu de toucher : le scénario part sur son message, et l’attend', async () => {
    const v = visiteur();
    await banc.recevoir(job(v, { texte: 'j’ai une question' }));
    expect((await fil(v)).textes).toEqual(['> j’ai une question', 'Que cherchez-vous ?']);
  });

  it('🔴 un modèle s’affiche entier, et son bouton touché une fois le scénario fini joue encore sa branche', async () => {
    await pool.query(`insert into waba (id, tenant_id) values ('itest-chat-site-waba', $1)`, [t]);
    vi.spyOn(banc.socle.metaFactory, 'templateClientForTenant').mockResolvedValue({ list: async () => [OFFRE] } as unknown as MetaTemplateClient);
    const versLeModele = await widgetVers('Offre', AVEC_MODELE);
    const v = visiteur();
    await banc.recevoir(job(v, { code: versLeModele }));
    const offre = (await fil(v)).dernier!;
    expect(offre.contenu).toEqual({
      titre: 'La rentrée', texte: 'Une offre vous attend.', pied: 'À bientôt', boutons: [{ id: 'btn:0', texte: 'Je la prends' }, { id: 'btn:1', texte: 'Plus tard' }],
    });
    for (const [id, texte] of [['btn:0', 'Je la prends'], ['btn:1', 'Plus tard']] as const) {
      await banc.recevoir(job(v, { code: versLeModele, texte, appui: { id, message: offre.id } }));
    }
    expect((await fil(v)).textes.slice(1)).toEqual([
      'Une offre vous attend.', '> Je la prends', 'Elle est à vous.', '> Plus tard', 'Nous vous la redirons.',
    ]);
  });

  it('🔴 un widget éteint, ou d’un autre espace, ne lance rien : le message arrive seul', async () => {
    const v = visiteur();
    await banc.recevoir(job(v, { code: 'inconnu' }));
    expect((await fil(v)).textes).toEqual(['> bonjour']);
    expect((await fiche(v))!.tags).toEqual([]);
  });
});
