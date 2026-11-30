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

  it('🔴 rien ne se prépare pour un formulaire inconnu ou d’un autre espace, déjà publié, ou construit hors d’ici (son contenu ne se montrerait pas)', async () => {
    const { m, flows } = monterOui();
    expect(await proposer(m.deps, AUTRE, CSM, publier())).toMatchObject({ ok: false, statut: 404 });
    expect(await proposer(m.deps, T, CSM, publier('pas-un-id'))).toMatchObject({ ok: false, statut: 404 });
    expect(await proposer(m.deps, T, CSM, publier(FP))).toMatchObject({ ok: false, statut: 409 });
    flows.lignes.set('3333333333333333', brouillon({ id: '3333333333333333', ref: null, screens: null, fields: [], mapping: null }));
    expect(await proposer(m.deps, T, CSM, publier('3333333333333333'))).toMatchObject({ ok: false, statut: 409, erreur: expect.stringContaining('console') });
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
