import { describe, it, expect } from 'vitest';
import { accepter, proposer, reprendre } from '../src/mise-en-ligne/mise-en-ligne';
import type { DepsEnvoisAuOui } from '../src/mise-en-ligne/envois';
import { MetaApiError } from '../src/meta/errors';
import { envoisAuOuiInertes } from './routes-inertes';
import { ADMIN, AUTRE, CSM, T, monter } from './mise-en-ligne-fixtures';
import { FD, FP, IMAGE, brouillon, monterFormulaires } from './formulaire-faux';

/**
 * LES FORMULAIRES WHATSAPP AU OUI (lot 1 du CSM virtuel, B10, livraison 7c) : publier un brouillon chez Meta, retirer un
 * formulaire publié. L'outil prépare, un administrateur clique ; la page montre ce que le contact remplira et où chaque
 * réponse s'écrit ; le clic relit DANS l'espace, rejoue le relevé (une image changée comprise) et passe par les MÊMES
 * fonctions que l'écran Formulaires ; une reprise ne refait rien, et un refus de Meta se dit.
 */
function monterOui(offre: 'business' | 'base' = 'business') {
  const f = monterFormulaires();
  const envois: DepsEnvoisAuOui = { ...envoisAuOuiInertes, formulaires: f.deps };
  return { m: monter({ envois, offre }), ...f };
}
const publier = (formulaire = FD) => [{ type: 'publication_formulaire' as const, formulaire }];
const retirer = (formulaire = FP) => [{ type: 'retrait_formulaire' as const, formulaire }];

describe('un formulaire né sans WhatsApp, pour le chat du site (2026-12-24)', () => {
  const SITE = `site_${'a'.repeat(32)}`;

  it('🔴 le clic le publie, puis le retire, sans un appel à Meta, et la page ne parle pas de Meta', async () => {
    const { m, flows, meta } = monterOui();
    flows.lignes.set(SITE, brouillon({ id: SITE, ref: 'ref-site' }));
    const p = await proposer(m.deps, T, CSM, publier(SITE));
    if (!p.ok) throw new Error(p.erreur);
    expect(p.valeur.recapitulatif[0]).toBe(
      'Le formulaire « Inscription » est publié dès votre clic : il pourra s’afficher dans le chat de votre site, et il ne se modifiera plus (pour le changer, on le duplique).',
    );
    expect(p.valeur.recapitulatif.join(' ')).not.toContain('Meta');
    const publie = await accepter(m.deps, T, p.valeur.id, ADMIN);
    expect(publie.ok && publie.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'formulaire_publie' } }] });
    expect(flows.lignes.get(SITE)!.status).toBe('PUBLISHED');

    const r = await proposer(m.deps, T, CSM, retirer(SITE));
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.recapitulatif[0]).toBe('Le formulaire « Inscription » est retiré dès votre clic : il ne s’envoie plus.');
    const retire = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(retire.ok && retire.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'formulaire_retire' } }] });
    expect(flows.lignes.has(SITE)).toBe(false);
    expect(meta.appels).toEqual([]);
  });
});

describe('un formulaire né sans WhatsApp, puis ajouté (2026-12-24)', () => {
  const SITE = `site_${'a'.repeat(32)}`;
  const LA_BAS = '7777777777777777';

  it('🔴 son retrait part aussi chez Meta : la page le dit, et nomme ses scénarios même désigné par son identifiant là-bas', async () => {
    for (const designe of [SITE, LA_BAS]) {
      const { m, flows, meta } = monterOui();
      flows.lignes.set(SITE, brouillon({ id: SITE, status: 'PUBLISHED', ref: 'ref-site', metaId: LA_BAS }));
      flows.scenarios = ['Accueil'];
      const r = await proposer(m.deps, T, CSM, retirer(designe));
      if (!r.ok) throw new Error(r.erreur);
      expect(r.valeur.recapitulatif[0], designe).toBe(
        'Le formulaire « Inscription » est retiré chez Meta dès votre clic : il ne s’envoie plus, et une application qui l’envoie par l’API reçoit une erreur.',
      );
      expect(r.valeur.recapitulatif[1], designe).toContain('« Accueil »');
      const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
      expect(v.ok && v.valeur, designe).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'formulaire_retire' } }] });
      expect(meta.appels, designe).toEqual([`deprecate ${LA_BAS}`]);
      expect(flows.lignes.has(SITE)).toBe(false);
    }
  });
});

describe('publier un formulaire WhatsApp au oui (CSM, B10, livraison 7c)', () => {
  it('🔴 la page montre chaque écran tel que le contact le remplira, où chaque réponse s’écrit, et les scénarios qui l’envoient ; le clic publie, une fois', async () => {
    const { m, flows, meta } = monterOui();
    flows.scenarios = ['Accueil', 'Relance'];
    const r = await proposer(m.deps, T, CSM, publier());
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.libelle).toBe('Publier le formulaire');
    expect(r.valeur.recapitulatif).toEqual([
      'Le formulaire « Inscription » est publié chez Meta dès votre clic : il pourra partir vers vos contacts, et il ne se modifiera plus (pour le changer, on le duplique).',
      'Les scénarios « Accueil », « Relance » l’envoient : chaque contact qu’ils atteignent le recevra tel que décrit ici.',
      'Écran 1 « Vos infos » : le titre « Bienvenue » ; la question « Prénom » (texte, obligatoire), rangée dans le champ « first_name » de la fiche ; '
        + 'la question « Formule » (liste, facultative, choix « Solo », « Famille »), rangée dans le champ « formule » de la fiche ; '
        + 'la question « Enfants » (nombre, facultative), rangée dans le champ « enfants » de la fiche, seulement si « Formule » vaut « Famille » ; '
        + 'son bouton « Continuer ».',
      'Écran 2 « Accord » : la question « Offres » (case de consentement, facultative), cochée, elle donne le consentement WhatsApp du contact (envois marketing).',
      'Le bouton final : « Envoyer mes réponses ».',
      'La publication ne se rattrape pas : un formulaire publié se retire, il ne revient pas en brouillon.',
    ]);
    expect(meta.appels).toEqual([]);
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'formulaire_publie' } }] });
    // 🔴 Ce qui part est ce que la page a montré : le brouillon de Meta réécrit depuis la ligne d'ici, puis publié.
    expect(meta.appels).toEqual([`updateDraft ${FD}`, `publish ${FD}`]);
    const ligne = brouillon();
    expect(meta.envoyes).toEqual([{ name: ligne.name, screens: ligne.screens, ref: ligne.ref, cta: ligne.cta }]);
    expect(flows.lignes.get(FD)!.status).toBe('PUBLISHED');
    await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(meta.appels).toEqual([`updateDraft ${FD}`, `publish ${FD}`]);
  });

  it('🔴 une case de consentement rangée ailleurs : la page dit les deux (le champ, et le consentement marketing)', async () => {
    const { m, flows } = monterOui();
    flows.lignes.get(FD)!.mapping = { ...flows.lignes.get(FD)!.mapping, offres: 'newsletter' };
    const r = await proposer(m.deps, T, CSM, publier());
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.recapitulatif).toContain(
      'Écran 2 « Accord » : la question « Offres » (case de consentement, facultative), rangée dans le champ « newsletter » de la fiche ; '
        + 'cochée, elle donne aussi le consentement WhatsApp du contact (envois marketing).',
    );
  });

  it('🔴 le bouton final se montre tel que Meta l’affiche : coupé à 30 caractères, sans moitié de caractère', async () => {
    const { m, flows } = monterOui();
    flows.lignes.get(FD)!.cta = `${'b'.repeat(29)}${String.fromCodePoint(0x1f600)}fin`;
    const r = await proposer(m.deps, T, CSM, publier());
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.recapitulatif).toContain(`Le bouton final : « ${'b'.repeat(29)} ».`);
  });

  it('🔴 une ligne lue autrement par l’exécution que par le relevé rejoué (un aller-retour entre deux lectures) : rien ne part', async () => {
    const { m, flows, meta } = monterOui();
    const r = await proposer(m.deps, T, CSM, publier());
    if (!r.ok) throw new Error(r.erreur);
    const lire = flows.getById.bind(flows);
    let n = 0;
    flows.getById = async (id: string, t: string) => {
      const l = await lire(id, t);
      // La 2e lecture est celle de l'exécution : elle trouve un autre rangement, revenu à celui de la page à la 3e.
      if (++n === 2 && l) l.mapping = { ...l.mapping, prenom: 'nom_de_famille' };
      return l;
    };
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'modifiee' } }] });
    expect(meta.appels).toEqual([]);
  });

  it('🔴 un jeton refusé par Meta au clic : le résultat le dit, rien n’est marqué publié', async () => {
    const { m, flows, meta } = monterOui();
    const r = await proposer(m.deps, T, CSM, publier());
    if (!r.ok) throw new Error(r.erreur);
    meta.refus = new MetaApiError(401, { message: 'Error validating access token', code: 190 } as never);
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'meta_auth_failed' } }] });
    expect(flows.lignes.get(FD)!.status).toBe('DRAFT');
  });

  it('🔴 rien ne se prépare pour un formulaire inconnu ou d’un autre espace, ou déjà publié', async () => {
    const { m } = monterOui();
    expect(await proposer(m.deps, AUTRE, CSM, publier())).toMatchObject({ ok: false, statut: 404 });
    expect(await proposer(m.deps, T, CSM, publier('pas-un-id'))).toMatchObject({ ok: false, statut: 404 });
    expect(await proposer(m.deps, T, CSM, publier(FP))).toMatchObject({ ok: false, statut: 409 });
  });

  it('🔴 une image remplacée dans la console entre la préparation et le clic : la page ne la montrait pas, l’empreinte du contenu la voit, rien n’est publié', async () => {
    const { m, flows, meta } = monterOui();
    flows.lignes.get(FD)!.screens![0]!.elements.push({ kind: 'image', src: IMAGE });
    const r = await proposer(m.deps, T, CSM, publier());
    if (!r.ok) throw new Error(r.erreur);
    const image = flows.lignes.get(FD)!.screens![0]!.elements.at(-1) as { src: string };
    image.src = `${IMAGE}AAAA`;
    expect(await accepter(m.deps, T, r.valeur.id, ADMIN)).toMatchObject({ ok: false, statut: 409 });
    expect(meta.appels).toEqual([]);
  });

  it('🔴 une question renommée ou rangée ailleurs avant le clic : le clic est caduc', async () => {
    for (const changer of [
      (l: ReturnType<typeof brouillon>) => { l.mapping = { ...l.mapping, prenom: 'last_name' }; },
      (l: ReturnType<typeof brouillon>) => { (l.screens![0]!.elements[1] as { label: string }).label = 'Nom'; },
      (l: ReturnType<typeof brouillon>) => { l.cta = 'OK'; },
    ]) {
      const { m, flows, meta } = monterOui();
      const r = await proposer(m.deps, T, CSM, publier());
      if (!r.ok) throw new Error(r.erreur);
      changer(flows.lignes.get(FD)!);
      expect(await accepter(m.deps, T, r.valeur.id, ADMIN)).toMatchObject({ ok: false, statut: 409 });
      expect(meta.appels).toEqual([]);
    }
  });

  it('🔴 Meta refuse la publication : le refus se dit, rien n’est marqué publié', async () => {
    const { m, flows, meta } = monterOui();
    const r = await proposer(m.deps, T, CSM, publier());
    if (!r.ok) throw new Error(r.erreur);
    meta.refus = new MetaApiError(400, { message: 'Invalid parameter', code: 100, error_user_msg: 'Le formulaire contient une erreur.' } as never);
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'meta_rejected', message: expect.stringContaining('Meta a refusé') } }] });
    expect(flows.lignes.get(FD)!.status).toBe('DRAFT');
  });

  it('🔴 une reprise qui trouve le formulaire publié (une coupure après Meta) : « déjà publié », rien n’est refait', async () => {
    const { m, flows, meta } = monterOui();
    const r = await proposer(m.deps, T, CSM, publier());
    if (!r.ok) throw new Error(r.erreur);
    const marquer = flows.markPublished.bind(flows);
    let coupe = true;
    flows.markPublished = async (id: string, t: string) => {
      const fait = await marquer(id, t);
      if (coupe) { coupe = false; throw new Error('coupure après la publication'); }
      return fait;
    };
    const coupee = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(coupee.ok && coupee.valeur.etat).toBe('interrompue');
    const v = await reprendre(m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'formulaire_deja_publie' } }] });
    expect(meta.appels).toEqual([`updateDraft ${FD}`, `publish ${FD}`]);
  });

  it('🔴 une reprise qui trouve d’autres scénarios l’envoyer (une coupure avant Meta) ne publie rien : la page ne les nommait pas', async () => {
    const { m, flows, meta } = monterOui();
    const r = await proposer(m.deps, T, CSM, publier());
    if (!r.ok) throw new Error(r.erreur);
    meta.refus = new Error('coupure réseau avant Meta');
    const coupee = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(coupee.ok && coupee.valeur.etat).toBe('interrompue');
    flows.scenarios = ['Relance des inscrits'];
    const v = await reprendre(m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'modifiee' } }] });
    expect(meta.appels).toEqual([]);
    expect(flows.lignes.get(FD)!.status).toBe('DRAFT');
  });

  it('🔴 un espace redescendu en Free entre le clic et la reprise : rien n’est publié', async () => {
    const { m, flows, meta } = monterOui();
    const r = await proposer(m.deps, T, CSM, publier());
    if (!r.ok) throw new Error(r.erreur);
    // Une panne AVANT Meta : la première lecture du formulaire par l'exécution lève, une fois.
    const lire = flows.getById.bind(flows);
    let lectures = 0;
    flows.getById = async (id: string, t: string) => {
      lectures++;
      if (lectures === 2) throw new Error('coupure avant la publication');
      return lire(id, t);
    };
    const coupee = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(coupee.ok && coupee.valeur.etat).toBe('interrompue');
    m.offre.valeur = 'base';
    const v = await reprendre(m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'plan_feature_unavailable' } }] });
    expect(meta.appels).toEqual([]);
  });

  it('🔴 en Free, rien ne se prépare : les formulaires sont une fonction des scénarios', async () => {
    const { m } = monterOui('base');
    for (const demande of [...publier(), ...retirer()]) {
      expect(await proposer(m.deps, T, CSM, [demande]), demande.type).toMatchObject({ ok: false, details: { code: 'plan_feature_unavailable' } });
    }
  });
});

describe('retirer un formulaire publié au oui (CSM, B10, livraison 7c)', () => {
  it('🔴 la page dit que le retrait ne se rattrape pas et nomme les scénarios qui l’envoient ; le clic le déprécie chez Meta, une fois', async () => {
    const { m, flows, meta } = monterOui();
    flows.scenarios = ['Accueil'];
    const r = await proposer(m.deps, T, CSM, retirer());
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.libelle).toBe('Retirer le formulaire');
    expect(r.valeur.recapitulatif).toEqual([
      'Le formulaire « Avis » est retiré chez Meta dès votre clic : il ne s’envoie plus, et une application qui l’envoie par l’API reçoit une erreur.',
      'Les scénarios « Accueil » l’envoient : leur bloc « Formulaire » échouera, sans rien envoyer, tant qu’un autre formulaire n’est pas choisi.',
      'Le retrait ne se rattrape pas : un formulaire retiré ne revient pas.',
    ]);
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'formulaire_retire' } }] });
    expect(meta.appels).toEqual([`deprecate ${FP}`]);
    expect(flows.lignes.has(FP)).toBe(false);
  });

  it('🔴 un brouillon ne se retire pas au oui (il se supprime directement) ; un formulaire d’un autre espace non plus', async () => {
    const { m } = monterOui();
    expect(await proposer(m.deps, T, CSM, retirer(FD))).toMatchObject({ ok: false, statut: 409 });
    expect(await proposer(m.deps, AUTRE, CSM, retirer())).toMatchObject({ ok: false, statut: 404 });
  });

  it('🔴 un message interactif de l’agent de Meta l’ouvre encore au moment du clic : rien n’est retiré, et le résultat le dit', async () => {
    const { m, flows, meta, mba } = monterOui();
    const r = await proposer(m.deps, T, CSM, retirer());
    if (!r.ok) throw new Error(r.erreur);
    mba.messages = ['Prise de rendez-vous'];
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'conflict', message: expect.stringContaining('Prise de rendez-vous') } }] });
    expect(meta.appels).toEqual([]);
    expect(flows.lignes.has(FP)).toBe(true);
  });

  it('🔴 la vérification de l’agent de Meta en panne au clic : le geste est interrompu, et se reprend', async () => {
    const { m, flows, meta, mba } = monterOui();
    const r = await proposer(m.deps, T, CSM, retirer());
    if (!r.ok) throw new Error(r.erreur);
    mba.panne = true;
    const coupee = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(coupee.ok && coupee.valeur.etat).toBe('interrompue');
    expect(flows.lignes.has(FP)).toBe(true);
    mba.panne = false;
    const v = await reprendre(m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'formulaire_retire' } }] });
    expect(meta.appels).toEqual([`deprecate ${FP}`]);
  });

  it('🔴 une reprise qui trouve le formulaire déjà retiré : « déjà retiré », rien n’est refait', async () => {
    const { m, flows, meta } = monterOui();
    const r = await proposer(m.deps, T, CSM, retirer());
    if (!r.ok) throw new Error(r.erreur);
    const retirerLigne = flows.remove.bind(flows);
    let coupe = true;
    flows.remove = async (id: string, t: string) => {
      const fait = await retirerLigne(id, t);
      if (coupe) { coupe = false; throw new Error('coupure après le retrait'); }
      return fait;
    };
    const coupee = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(coupee.ok && coupee.valeur.etat).toBe('interrompue');
    const v = await reprendre(m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'formulaire_deja_retire' } }] });
    expect(meta.appels).toEqual([`deprecate ${FP}`]);
  });
});


/**
 * UN FORMULAIRE ÉCRIT EN JSON (ou dans WhatsApp Manager) AU OUI (lot « parité du lot 1 », point 5) : son contenu ne vit que
 * chez Meta. La page le relit LÀ-BAS et le montre, le clic le relit et ne publie que ce contenu-là, sans rien réécrire ; une
 * lecture ratée au clic est une panne, et le oui reste reprenable.
 */
describe('publier au oui un formulaire écrit en JSON (lot « parité du lot 1 », point 5)', () => {
  const FJ = '3333333333333333';
  const ecran = (id: string, title?: string) => ({ id, ...(title ? { title } : {}), layout: { type: 'SingleColumnLayout', children: [] } });
  /** Un écran qui renvoie une réponse : un champ nommé, repris par le `complete` de son pied. */
  const ecranAvis = {
    id: 'ACCUEIL', title: 'Votre avis',
    layout: { type: 'SingleColumnLayout', children: [{ type: 'Form', name: 'form', children: [
      { type: 'TextInput', name: 'avis', label: 'Votre avis' },
      { type: 'Footer', label: 'Envoyer', 'on-click-action': { name: 'complete', payload: { avis: '${form.avis}' } } },
    ] }] },
  };
  function monterJson() {
    const b = monterOui();
    b.flows.lignes.set(FJ, brouillon({ id: FJ, name: 'Avis libre', ref: null, screens: null, fields: [], mapping: null }));
    b.meta.jsonGarde = { version: '7.2', screens: [ecranAvis, ecran('MERCI')] };
    return b;
  }

  it('🔴 la page le résume tel que Meta le garde ; le clic le relit chez Meta et le publie, sans rien réécrire', async () => {
    const { m, flows, meta } = monterJson();
    flows.scenarios = ['Accueil'];
    const r = await proposer(m.deps, T, CSM, publier(FJ));
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.recapitulatif).toEqual([
      'Le formulaire « Avis libre » est publié chez Meta dès votre clic : il pourra partir vers vos contacts, et il ne se modifiera plus (pour le changer, on le duplique).',
      'Il a été écrit en JSON (ou dans WhatsApp Manager) : en voici le résumé, lu chez Meta à l’instant ; s’il change d’ici votre clic, le clic ne publie rien.',
      'Les scénarios « Accueil » l’envoient : chaque contact qu’ils atteignent le recevra tel que décrit ici.',
      'Ses écrans, dans l’ordre : « Votre avis », « MERCI ».',
      'Ce qu’il renvoie : « Votre avis ».',
      'Ses réponses sans champ s’enregistrent là où le bloc « Formulaire » de chaque scénario qui l’envoie les range.',
      'La publication ne se rattrape pas : un formulaire publié se retire, il ne revient pas en brouillon.',
    ]);
    meta.appels.splice(0);
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'formulaire_publie' } }] });
    // UNE lecture chez Meta par relevé (l'acceptation compare l'empreinte, l'exécution rejoue le relevé), puis la
    // publication : jamais réécrit depuis une ligne d'ici, qui n'a pas son contenu.
    expect(meta.appels).toEqual([`flowJson ${FJ}`, `flowJson ${FJ}`, `publish ${FJ}`]);
    expect(meta.envoyes).toEqual([]);
    expect(flows.lignes.get(FJ)!.status).toBe('PUBLISHED');
  });

  it('🔴 un détail changé chez Meta entre la page et le clic, invisible sur la page : l’empreinte le voit, le clic est refusé', async () => {
    const { m, meta } = monterJson();
    const r = await proposer(m.deps, T, CSM, publier(FJ));
    if (!r.ok) throw new Error(r.erreur);
    // Un texte dans un écran : les titres et les sorties restent, seule l'empreinte du JSON le voit.
    meta.jsonGarde = { version: '7.2', screens: [ecranAvis, { ...ecran('MERCI'), layout: { type: 'SingleColumnLayout', children: [{ type: 'TextBody', text: 'Changé chez Meta' }] } }] };
    expect(await accepter(m.deps, T, r.valeur.id, ADMIN)).toMatchObject({ ok: false, statut: 409, details: { code: 'modifiee' } });
    expect(meta.appels.filter((a) => a.startsWith('publish'))).toEqual([]);
  });

  it('🔴 Meta muet à la préparation ou au clic : un refus qui dit de réessayer, et le bouton reste valable (un nouveau clic publie)', async () => {
    const { m, flows, meta } = monterJson();
    meta.refus = new Error('réseau coupé');
    expect(await proposer(m.deps, T, CSM, publier(FJ))).toMatchObject({ ok: false, statut: 503 });
    const r = await proposer(m.deps, T, CSM, publier(FJ));
    if (!r.ok) throw new Error(r.erreur);
    meta.refus = new Error('réseau coupé');
    expect(await accepter(m.deps, T, r.valeur.id, ADMIN)).toMatchObject({ ok: false, statut: 503, details: { code: 'indisponible' }, erreur: expect.stringContaining('Recliquez') });
    expect(flows.lignes.get(FJ)!.status).toBe('DRAFT');
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'formulaire_publie' } }] });
  });

  it('🔴 Meta muet entre l’acceptation et l’exécution : une PANNE, le oui reste reprenable, et la reprise publie', async () => {
    const { m, flows, meta } = monterJson();
    const r = await proposer(m.deps, T, CSM, publier(FJ));
    if (!r.ok) throw new Error(r.erreur);
    // Après la préparation : la lecture de l'acceptation passe, celle de l'exécution tombe. Jamais un refus définitif.
    const vraie = meta.flowJson.bind(meta);
    let lectures = 0;
    meta.flowJson = async (id: string) => { lectures += 1; if (lectures === 2) throw new Error('réseau coupé'); return vraie(id); };
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'interrompue', actions: [{ resultat: null }] });
    expect(flows.lignes.get(FJ)!.status).toBe('DRAFT');
    const reprise = await reprendre(m.deps, T, r.valeur.id);
    expect(reprise.ok && reprise.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'formulaire_publie' } }] });
  });

  it('🔴 un JSON qui porte la clé interne « _ref » d’un formulaire du constructeur : refusé, ses réponses iraient au rangement d’un autre', async () => {
    const { m, meta } = monterJson();
    meta.jsonGarde = { version: '7.2', screens: [{ ...ecranAvis, layout: { type: 'SingleColumnLayout', children: [{ type: 'Footer', label: 'Envoyer', 'on-click-action': { name: 'complete', payload: { _ref: 'ref-autre', avis: '${form.avis}' } } }] } }] };
    expect(await proposer(m.deps, T, CSM, publier(FJ))).toMatchObject({ ok: false, statut: 409, erreur: expect.stringContaining('_ref') });
  });

  it('un écran que Meta rend illisible se nomme « écran i » au lieu de casser la page', async () => {
    const { m, meta } = monterJson();
    meta.jsonGarde = { version: '7.2', screens: [null, ecran('MERCI')] };
    const r = await proposer(m.deps, T, CSM, publier(FJ));
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.recapitulatif).toContain('Ses écrans, dans l’ordre : « écran 1 », « MERCI ».');
  });

  it('un formulaire qui appelle un serveur (fait dans WhatsApp Manager) : la page le dit', async () => {
    const { m, meta } = monterJson();
    meta.jsonGarde = { version: '7.2', data_api_version: '3.0', screens: [ecranAvis] };
    const r = await proposer(m.deps, T, CSM, publier(FJ));
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.recapitulatif).toContain('Il appelle un serveur (data_exchange) : celui que son auteur a déclaré chez Meta, que Messaging Me ne fournit pas.');
  });
});
