import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import type { JobEntrantDuSite } from '../../src/chat-site/entrant';
import { formulaireDuSite, validerReponse } from '../../src/chat-site/formulaire';
import { PgLectureDuSite } from '../../src/chat-site/lecture.pg';
import type { FlowScreenDef } from '../../src/meta/flow-json';
import type { MetaTemplateClient, TemplateSummary } from '../../src/meta/templates';
import { PgWidgetStore } from '../../src/widgets/store.pg';
import type { WorkflowGraph, WorkflowNodeType } from '../../src/workflow/graph';
import { SORTIE_FICHIER } from '../../web/lib/partage/question-piece';
import { SORTIE_FORMULAIRE_REMPLI } from '../../web/lib/partage/sorties-formulaire';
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

/** Une question qui attend un PDF. */
const AVEC_FICHIER: WorkflowGraph = {
  nodes: [
    n('piece', 'question', { body: 'Envoyez-nous votre devis en PDF', attendreFichier: true, genresFichier: ['pdf'] }),
    n('recu', 'quick_message', { body: 'Bien reçu.' }), n('autre', 'quick_message', { body: 'Il nous faut un PDF.', quickReplies: ['Je recommence'] }),
  ],
  edges: [e('piece', 'recu', SORTIE_FICHIER), e('piece', 'autre')],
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

/** Un formulaire de deux écrans, et le scénario qui l'envoie : ce bloc range la ville, le réglage du formulaire range le reste. */
const FORMULAIRE = '7700112233445566';
const ECRANS: FlowScreenDef[] = [
  { title: 'Vous', elements: [{ kind: 'field', label: 'Nom', key: 'nom', type: 'text', required: true }, { kind: 'field', label: 'Ville', key: 'ville', type: 'text', required: true }] },
  { elements: [
    { kind: 'field', label: 'Quand ?', key: 'moments', type: 'checkbox', required: false, options: ['Matin', 'Soir'] },
    { kind: 'field', label: 'Nos offres', key: 'offres', type: 'optin', required: false },
  ] },
];
const AVEC_FORMULAIRE: WorkflowGraph = {
  nodes: [
    n('devis', 'flow', { flowId: FORMULAIRE, body: 'Votre projet en deux questions', cta: 'Commencer', rangement: { ville: 'itest_ville_du_bloc' } }),
    n('tri', 'condition', { match: 'all', clauses: [{ kind: 'field', key: 'itest_ville_du_bloc', op: 'eq', value: 'Lyon' }] }),
    n('proche', 'quick_message', { body: 'Nous passons chez vous.' }), n('loin', 'quick_message', { body: 'Nous vous appelons.' }),
    n('autre', 'quick_message', { body: 'Écrivez-nous.' }),
  ],
  edges: [e('devis', 'tri', SORTIE_FORMULAIRE_REMPLI), e('devis', 'autre'), e('tri', 'proche', 'true'), e('tri', 'loin', 'false')],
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
    const messages = await lecture.fil(t, v, null);
    const robot = (await lecture.etat(t, v))?.robot;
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

    // Il attend l'équipe, jusqu'à ce que quelqu'un lui réponde par l'Inbox.
    expect((await lecture.etat(t, v))!.attendEquipe).toBe(true);
    const { id } = (await pool.query<{ id: string }>('select id from conversations where tenant_id = $1 and wa_id = $2', [t, v])).rows[0]!;
    await banc.socle.inboxStore.recordOutbound(id, 'Bonjour', `site:itest:${v}`, 'humain');
    expect((await lecture.etat(t, v))!.attendEquipe).toBe(false);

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

  it('🔴 un formulaire rempli range sa fiche comme sur WhatsApp, puis fait avancer le scénario', async () => {
    const formulaires = banc.socle.flowStore;
    await formulaires.insert({
      id: FORMULAIRE, tenantId: t, name: 'Devis', screens: ECRANS, ref: 'itest-chat-site-ref',
      mapping: { nom: '@profile_name', ville: 'itest_ville', moments: 'itest_moments', offres: 'itest_offres' },
    });
    await pool.query(`update flows set status = 'PUBLISHED' where id = $1`, [FORMULAIRE]);
    const versLeFormulaire = await widgetVers('Devis', AVEC_FORMULAIRE);
    const v = visiteur();
    await banc.recevoir(job(v, { code: versLeFormulaire }));
    const propose = (await fil(v)).dernier!;
    expect(propose.contenu).toEqual({ texte: 'Votre projet en deux questions', boutons: [{ texte: 'Commencer', formulaire: FORMULAIRE }] });
    expect(await lecture.proposeFormulaire(t, v, propose.id, FORMULAIRE)).toBe(true);

    // Ce que la porte met dans la file : le formulaire relu, la saisie jugée.
    const lu = formulaireDuSite(await formulaires.getById(FORMULAIRE, t));
    if ('refus' in lu) throw new Error(lu.refus);
    const valeurs = validerReponse(lu.ecrans, { nom: 'Camille', ville: 'Lyon', moments: ['Matin', 'Soir'], offres: true })!;
    await banc.recevoir(job(v, { code: versLeFormulaire, texte: 'Formulaire envoyé', formulaire: { id: FORMULAIRE, ref: lu.ref, valeurs } }));

    expect((await fil(v)).textes.slice(1)).toEqual(['Votre projet en deux questions', '> Formulaire envoyé', 'Nous passons chez vous.']);
    const { rows } = await pool.query('select profile_name, opt_in_status, fields from contacts where tenant_id = $1 and visiteur_id = $2', [t, v]);
    // La ville est au bloc : elle ne s'écrit pas une seconde fois selon le réglage du formulaire.
    expect(rows).toEqual([{ profile_name: 'Camille', opt_in_status: 'opted_in', fields: { itest_ville_du_bloc: 'Lyon', itest_moments: ['Matin', 'Soir'], itest_offres: 'true' } }]);
    // L'équipe relit les réponses dans l'Inbox : la réponse structurée est sur le message, comme celle de WhatsApp.
    const { rows: [recu] } = await pool.query(
      `select m.type, m.button_payload from conversation_messages m join conversations c on c.id = m.conversation_id
        where c.tenant_id = $1 and c.wa_id = $2 and m.body = 'Formulaire envoyé'`, [t, v]);
    expect(recu.type).toBe('interactive');
    expect(JSON.parse(recu.button_payload)).toMatchObject({ nom: 'Camille', ville: 'Lyon' });
  });

  it('🔴 une question qui attend un PDF le prend, et refuse une photo, comme sur WhatsApp', async () => {
    const versLaPiece = await widgetVers('Pièce', AVEC_FICHIER);
    const joindre = (type: 'image' | 'document', mime: string) => ({ code: versLaPiece, texte: `[${type}]`, piece: { id: `site:chat_${'0a'.repeat(20)}`, type, mime, nom: 'piece.pdf' } });
    for (const [piece, suite] of [[joindre('document', 'application/pdf'), 'Bien reçu.'], [joindre('image', 'image/jpeg'), 'Il nous faut un PDF.']] as const) {
      const v = visiteur();
      await banc.recevoir(job(v, { code: versLaPiece }));
      await banc.recevoir(job(v, piece));
      const { textes, dernier } = await fil(v);
      expect([textes.length, dernier!.contenu.texte]).toEqual([4, suite]);
    }
  });

  it('🔴 un widget éteint, ou d’un autre espace, ne lance rien : le message arrive seul', async () => {
    const v = visiteur();
    await banc.recevoir(job(v, { code: 'inconnu' }));
    expect((await fil(v)).textes).toEqual(['> bonjour']);
    expect((await fiche(v))!.tags).toEqual([]);
  });
});
