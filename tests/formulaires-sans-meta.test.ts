import { beforeAll, describe, expect, it } from 'vitest';
import { signSession } from '../src/auth/token';
import {
  creerFormulaireDepuisSaisie, dupliquerFormulaire, lireJsonDuFormulaire, lireSortiesDuFormulaire, modifierBrouillon, porterChezMeta, publierFormulaire,
  rafraichirFormulaires, supprimerFormulaire,
} from '../src/http/flows';
import { MetaApiError } from '../src/meta/errors';
import { buildServer } from '../src/server';
import { idChezMeta } from '../web/lib/partage/formulaire-chez-meta';
import { FakeQueue } from './fake-queue';
import { brouillon, FD, FP, monterFormulaires } from './formulaire-faux';
import { T } from './mise-en-ligne-fixtures';

/**
 * UN FORMULAIRE NÉ SANS WHATSAPP (2026-12-24) : un espace qui n'a que le chat de son site crée, publie et retire ses formulaires sans que
 * Meta en sache rien ; le jour où un numéro est connecté, « Ajouter à WhatsApp » les y porte.
 */
const SITE = `site_${'a'.repeat(32)}`;
const CHEZ_META = '7777777777777777';
const SAISIE = { name: 'Contact', screens: [{ elements: [{ kind: 'field', label: 'Ville', type: 'text', required: true }] }] };

function monter(o: { whatsapp?: boolean; chat?: boolean } = {}) {
  const m = monterFormulaires();
  if (!o.whatsapp) m.deps.repo = { getTenantWabaId: async () => null };
  const deps = { ...m.deps, chatDuSite: () => o.chat ?? true };
  return { ...m, deps };
}
/** Sous un nom à lui : `Inscription` est celui du brouillon qui vit chez Meta (`FD`). */
const publie = (over = {}) => brouillon({ id: SITE, name: 'Rappel', status: 'PUBLISHED', ref: 'ref-site', ...over });

describe('sans compte WhatsApp, là où le chat du site est permis', () => {
  it('🔴 un formulaire se crée, se modifie et se publie sans un appel à Meta', async () => {
    const { deps, flows, meta } = monter();
    const cree = await creerFormulaireDepuisSaisie(deps, T, SAISIE);
    if (!cree.ok) throw new Error(cree.erreur);
    const { id } = cree.valeur;
    expect(id).toMatch(/^site_[0-9a-f]{32}$/);
    expect(cree.valeur).toMatchObject({ status: 'DRAFT', name: 'Contact', fields: [{ key: 'ville' }] });
    expect(flows.lignes.get(id)).toMatchObject({ status: 'DRAFT', ref: expect.stringMatching(/^[0-9a-f-]{36}$/), mapping: { ville: 'ville' } });

    expect((await modifierBrouillon(deps, T, id, { ...SAISIE, name: 'Contact 2' })).ok).toBe(true);
    expect(flows.lignes.get(id)!.name).toBe('Contact 2');
    expect(await publierFormulaire(deps, T, id)).toEqual({ ok: true, valeur: { id, status: 'PUBLISHED' } });
    expect(flows.lignes.get(id)!.status).toBe('PUBLISHED');
    expect(await publierFormulaire(deps, T, SITE)).toMatchObject({ ok: false, statut: 404 });
    expect(meta.appels).toEqual([]);
  });

  it('« Dupliquer » en fait une copie ici, sous un autre nom et un autre `ref` ; un formulaire écrit en JSON, non : il vit chez Meta', async () => {
    const { deps, flows, meta } = monter();
    flows.lignes.set(SITE, publie());
    const copie = await dupliquerFormulaire(deps, T, SITE);
    if (!copie.ok) throw new Error(copie.erreur);
    expect(copie.valeur).toMatchObject({ id: expect.stringMatching(/^site_/), name: 'Rappel (copie)', status: 'DRAFT' });
    expect(flows.lignes.get(copie.valeur.id)!.ref).not.toBe('ref-site');
    flows.lignes.set(FD, brouillon({ screens: null, ref: null }));
    expect(await dupliquerFormulaire(deps, T, FD)).toMatchObject({ ok: false, statut: 400 });
    expect(meta.appels).toEqual([]);
  });

  it('ce qu’il renvoie se lit ici, même quand il ne pose aucune question', async () => {
    const { deps, flows, meta } = monter();
    flows.lignes.set(SITE, publie());
    expect(await lireSortiesDuFormulaire(deps, T, SITE)).toMatchObject({ ok: true, valeur: { source: 'messagingme', sorties: [{ cle: 'prenom', cible: 'first_name' }, {}, {}, {}] } });
    flows.lignes.set(SITE, publie({ screens: [{ elements: [{ kind: 'heading', text: 'Merci' }] }], fields: [], mapping: {} }));
    expect(await lireSortiesDuFormulaire(deps, T, SITE)).toEqual({ ok: true, valeur: { source: 'messagingme', sorties: [] } });
    expect(meta.appels).toEqual([]);
  });

  it('🔴 il se supprime même quand Meta ne répond pas : aucun agent de Meta ne peut l’ouvrir', async () => {
    const { deps, flows, meta, mba } = monter({ whatsapp: true });
    flows.lignes.set(SITE, publie());
    mba.panne = true;
    expect(await supprimerFormulaire(deps, T, SITE)).toEqual({ ok: true, valeur: { id: SITE, deleted: true } });
    expect(meta.appels).toEqual([]);
    expect(flows.lignes.has(SITE)).toBe(false);
  });

  it('🔴 ailleurs, rien ne change : le refus d’avant sans numéro, la création chez Meta avec un numéro', async () => {
    const ferme = monter({ chat: false });
    for (const r of [
      await creerFormulaireDepuisSaisie(ferme.deps, T, SAISIE), await modifierBrouillon(ferme.deps, T, FD, SAISIE), await dupliquerFormulaire(ferme.deps, T, FP),
      await modifierBrouillon(monter().deps, T, FD, SAISIE), // un brouillon de Meta, dans un espace qui n'a plus de numéro
    ]) expect(r).toEqual({ ok: false, statut: 400, erreur: 'aucun WABA pour ce tenant' });
    const relie = monter({ whatsapp: true });
    expect(await creerFormulaireDepuisSaisie(relie.deps, T, SAISIE)).toMatchObject({ ok: true, valeur: { id: '9000000000000001' } });
    expect(relie.meta.appels).toEqual(['create Contact']);
  });
});

describe('« Ajouter à WhatsApp »', () => {
  it('🔴 créé puis publié chez Meta sous le MÊME `ref`, son identifiant là-bas gardé à part ; un second clic ne refait rien', async () => {
    const { deps, flows, meta } = monter({ whatsapp: true });
    flows.lignes.set(SITE, publie());
    const attendu = { ok: true, valeur: { id: SITE, metaId: '9000000000000001' } };
    expect(await porterChezMeta(deps, T, SITE)).toEqual(attendu);
    expect(meta.appels).toEqual(['create Rappel', 'publish 9000000000000001']);
    expect(meta.crees).toEqual([{ name: 'Rappel', screens: publie().screens, ref: 'ref-site', cta: 'Envoyer mes réponses' }]);
    expect(idChezMeta(flows.lignes.get(SITE)!)).toBe('9000000000000001');
    expect(await porterChezMeta(deps, T, SITE)).toEqual(attendu);
    expect(await porterChezMeta(deps, T, FP)).toEqual({ ok: true, valeur: { id: FP, metaId: FP } }); // il y est né
    expect(meta.appels).toHaveLength(2);
  });

  it('refusé tant qu’il n’est pas publié, sans numéro, ou inconnu ici', async () => {
    const { deps, flows, meta } = monter({ whatsapp: true });
    flows.lignes.set(SITE, publie({ status: 'DRAFT' }));
    expect(await porterChezMeta(deps, T, SITE)).toMatchObject({ ok: false, statut: 409, erreur: expect.stringContaining('Publiez') });
    expect(await porterChezMeta(deps, 't2', SITE)).toMatchObject({ ok: false, statut: 404 });
    const sans = monter();
    sans.flows.lignes.set(SITE, publie());
    expect(await porterChezMeta(sans.deps, T, SITE)).toMatchObject({ ok: false, statut: 400 });
    expect([...meta.appels, ...sans.meta.appels]).toEqual([]);
  });

  it('🔴 un refus de Meta à la publication : son brouillon s’efface, la raison remonte, et le formulaire reste « site seulement »', async () => {
    const { deps, flows, meta } = monter({ whatsapp: true });
    flows.lignes.set(SITE, publie());
    meta.refusDePublier = new MetaApiError(400, { message: 'nom déjà pris', code: 139002 });
    await expect(porterChezMeta(deps, T, SITE)).rejects.toThrow('nom déjà pris');
    expect(meta.appels).toEqual(['create Rappel', 'delete 9000000000000001']);
    expect(idChezMeta(flows.lignes.get(SITE)!)).toBeNull();
  });

  it('🔴 deux clics qui se croisent, ou une base muette : jamais deux formulaires vivants chez Meta', async () => {
    const croise = monter({ whatsapp: true });
    croise.flows.lignes.set(SITE, publie());
    const poser = croise.flows.poserMetaId.bind(croise.flows);
    croise.flows.poserMetaId = async (id, t, metaId) => { await poser(id, t, CHEZ_META); return poser(id, t, metaId); };
    expect(await porterChezMeta(croise.deps, T, SITE)).toEqual({ ok: true, valeur: { id: SITE, metaId: CHEZ_META } });
    expect(croise.meta.appels.at(-1)).toBe('deprecate 9000000000000001');

    const muette = monter({ whatsapp: true });
    muette.flows.lignes.set(SITE, publie());
    muette.flows.poserMetaId = async () => { throw new Error('base muette'); };
    await expect(porterChezMeta(muette.deps, T, SITE)).rejects.toThrow('base muette');
    expect(muette.meta.appels.at(-1)).toBe('deprecate 9000000000000001');
  });

  it('🔴 écrit, puis la réponse de la base perdue : le second essai le reconnaît, et le formulaire reste vivant chez Meta', async () => {
    const { deps, flows, meta } = monter({ whatsapp: true });
    flows.lignes.set(SITE, publie());
    const poser = flows.poserMetaId.bind(flows);
    let n = 0;
    flows.poserMetaId = async (id, t, metaId) => {
      const ecrit = await poser(id, t, metaId);
      n += 1;
      if (n === 1) throw new Error('réponse perdue');
      return ecrit;
    };
    expect(await porterChezMeta(deps, T, SITE)).toEqual({ ok: true, valeur: { id: SITE, metaId: '9000000000000001' } });
    expect(meta.appels).toEqual(['create Rappel', 'publish 9000000000000001']);
  });

  it('🔴 un nom déjà pris chez Meta, qui le veut unique par compte : il y part sous le suivant, et ses écrans gardent leur titre', async () => {
    const { deps, flows, meta } = monter({ whatsapp: true });
    flows.lignes.set(SITE, publie({ name: 'Avis' })); // celui de FP, qui est chez Meta
    // Un homonyme du site seul ne prend rien là-bas.
    flows.lignes.set(`${SITE}b`, publie({ id: `${SITE}b`, name: 'Avis (2)' }));
    expect((await porterChezMeta(deps, T, SITE)).ok).toBe(true);
    const parti = meta.crees[0]!;
    expect(parti.name).toBe('Avis (2)');
    expect(parti.screens.map((e) => e.title)).toEqual(['Vos infos', 'Accord']);

    const sansTitre = monter({ whatsapp: true });
    sansTitre.flows.lignes.set(SITE, publie({ name: 'Avis', screens: [{ elements: [{ kind: 'field', label: 'Note', type: 'text', required: true, key: 'note' }] }] }));
    await porterChezMeta(sansTitre.deps, T, SITE);
    expect(sansTitre.meta.crees[0]!.screens[0]!.title).toBe('Avis');
  });

  it('🔴 une fois chez Meta, c’est là-bas que se vérifie et se retire son usage, sous l’identifiant de Meta', async () => {
    const { deps, flows, meta } = monter({ whatsapp: true });
    flows.lignes.set(SITE, publie({ metaId: CHEZ_META }));
    const verifies: string[] = [];
    deps.messagesInteractifsDuFormulaire = async (_t, id) => { verifies.push(id); return verifies.length === 1 ? ['Prendre rendez-vous'] : []; };
    expect(await supprimerFormulaire(deps, T, SITE)).toMatchObject({ ok: false, statut: 409 });
    expect((await supprimerFormulaire(deps, T, SITE)).ok).toBe(true);
    expect(verifies).toEqual([CHEZ_META, CHEZ_META]);
    expect(meta.appels).toEqual([`deprecate ${CHEZ_META}`]);
  });
});

describe('le reste de l’écran', () => {
  it('🔴 « Rafraîchir » reconnaît un formulaire porté : ni importé une seconde fois, ni compté absent', async () => {
    const { deps, flows, meta } = monter({ whatsapp: true });
    flows.lignes.clear();
    flows.lignes.set(SITE, publie({ metaId: CHEZ_META }));
    flows.lignes.set(`${SITE}b`, publie({ id: `${SITE}b` }));
    meta.distants = [{ id: CHEZ_META, name: 'Renommé chez Meta', status: 'PUBLISHED' }];
    expect(await rafraichirFormulaires(deps, T)).toEqual({ ok: true, valeur: { importes: 0, majs: 1, ignores: 0, absents: 0 } });
    expect(flows.lignes.size).toBe(2);
    expect(flows.lignes.get(SITE)!.name).toBe('Renommé chez Meta');
  });

  it('son JSON se lit chez Meta quand il y est ; sinon, le refus le dit sans appeler Meta', async () => {
    const { deps, flows, meta } = monter({ whatsapp: true });
    flows.lignes.set(SITE, publie());
    expect(await lireJsonDuFormulaire(deps, T, SITE)).toMatchObject({ ok: false, statut: 409 });
    expect(meta.appels).toEqual([]);
    flows.lignes.set(SITE, publie({ metaId: CHEZ_META }));
    expect((await lireJsonDuFormulaire(deps, T, SITE)).ok).toBe(true);
    expect(meta.appels).toEqual([`flowJson ${CHEZ_META}`]);
  });
});

describe('la route', () => {
  let admin = '';
  beforeAll(async () => { admin = await signSession({ userId: 'u1', tenantId: T, role: 'admin' }, 'test-secret'); });

  it('POST /flows/:id/whatsapp porte le formulaire, et rend le refus de Meta lisible', async () => {
    const { deps, flows, meta } = monter({ whatsapp: true });
    flows.lignes.set(SITE, publie());
    const server = buildServer({ queue: new FakeQueue(), auth: { users: { findIdentity: async () => null }, secret: 'test-secret' }, flows: deps });
    const porter = () => server.inject({ method: 'POST', url: `/tenants/${T}/flows/${SITE}/whatsapp`, headers: { authorization: `Bearer ${admin}` } });
    meta.refusDePublier = new MetaApiError(400, { message: 'refusé', error_user_msg: 'Ce nom est déjà pris.', code: 100 });
    const refuse = await porter();
    expect([refuse.statusCode, refuse.json<{ error: string }>().error]).toEqual([422, expect.stringContaining('Ce nom est déjà pris.')]);
    const fait = await porter();
    expect([fait.statusCode, fait.json()]).toEqual([200, { id: SITE, metaId: '9000000000000002' }]);
  });
});
