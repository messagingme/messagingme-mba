import { describe, it, expect } from 'vitest';
import { accepter, proposer, reprendre } from '../src/mise-en-ligne/mise-en-ligne';
import type { DepsEnvoisAuOui } from '../src/mise-en-ligne/envois';
import { envoisAuOuiInertes } from './routes-inertes';
import { ADMIN, AUTRE, CSM, T, monter } from './mise-en-ligne-fixtures';
import { BX, FauxComptesEmail, FauxModelesEmail, FauxResolveurEmail, MD, revocationGmailInutilisee } from './email-faux';

/**
 * L'E-MAIL AU OUI (lot 1 du CSM virtuel, B10, livraison 7b) : supprimer une boîte d'envoi, modifier ou supprimer un modèle
 * qu'un scénario publié envoie. L'outil prépare, un administrateur clique ; le clic relit DANS l'espace et passe par les
 * MÊMES fonctions que les écrans (des faux dont les méthodes lisent `this`), au nom de l'administrateur qui clique ; une
 * reprise ne refait rien, et le contenu écrit est celui montré.
 */
function monterEmail(offre: 'business' | 'base' = 'business') {
  const comptes = new FauxComptesEmail();
  const modeles = new FauxModelesEmail();
  const resolver = new FauxResolveurEmail(comptes);
  const envois: DepsEnvoisAuOui = { ...envoisAuOuiInertes, email: { comptes, modeles, resolver, revocationGmail: revocationGmailInutilisee } };
  return { m: monter({ envois, offre }), comptes, modeles, resolver };
}
const modifier = (changements: Record<string, unknown>) => [{ type: 'modification_modele_email' as const, modele: MD, changements }];

describe('supprimer une boîte d’envoi au oui (CSM, B10, livraison 7b)', () => {
  it('🔴 préparée sans rien supprimer, la page nomme la boîte et les scénarios touchés ; le clic supprime, au nom de l’admin, une fois', async () => {
    const { m, comptes, resolver } = monterEmail();
    comptes.scenarios = ['Relance devis', 'Bienvenue'];
    const r = await proposer(m.deps, T, CSM, [{ type: 'suppression_boite_email', boite: BX }]);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.libelle).toBe('Supprimer la boîte');
    expect(r.valeur.recapitulatif).toEqual([
      'La boîte d’envoi « Support » (support@exemple.fr) est supprimée dès votre clic : plus aucun e-mail ne part par elle passé cinq minutes.',
      'Les scénarios « Relance devis », « Bienvenue » l’utilisent : ils resteront enregistrés mais n’enverront plus d’e-mail tant qu’une autre boîte n’est pas choisie.',
      'La suppression ne se rattrape pas : la boîte se reconnecte depuis la console, avec son mot de passe.',
    ]);
    expect(comptes.appels).toEqual([]);
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'boite_supprimee' } }] });
    expect(m.audit.filter((a) => a.action === 'email.boite_supprimee')).toEqual([{ action: 'email.boite_supprimee', userId: ADMIN.userId, detail: {} }]);
    expect(resolver.invalides).toEqual([BX]);
    await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(comptes.appels).toEqual(['softDelete']);
  });

  it('🔴 une boîte inconnue ou d’un autre espace ne se prépare pas ; renommée avant le clic, le clic est caduc', async () => {
    const { m, comptes } = monterEmail();
    expect(await proposer(m.deps, AUTRE, CSM, [{ type: 'suppression_boite_email', boite: BX }])).toMatchObject({ ok: false, statut: 404 });
    expect(await proposer(m.deps, T, CSM, [{ type: 'suppression_boite_email', boite: 'pas-un-uuid' }])).toMatchObject({ ok: false, statut: 404 });
    const r = await proposer(m.deps, T, CSM, [{ type: 'suppression_boite_email', boite: BX }]);
    if (!r.ok) throw new Error(r.erreur);
    comptes.lignes.get(BX)!.label = 'Autre';
    expect(await accepter(m.deps, T, r.valeur.id, ADMIN)).toMatchObject({ ok: false, statut: 409 });
    expect(comptes.appels).toEqual([]);
  });

  it('🔴 une reprise après la suppression faite : « déjà supprimée », rien n’est refait ni journalisé', async () => {
    const { m, comptes } = monterEmail();
    comptes.panne = true;
    const r = await proposer(m.deps, T, CSM, [{ type: 'suppression_boite_email', boite: BX }]);
    if (!r.ok) throw new Error(r.erreur);
    await accepter(m.deps, T, r.valeur.id, ADMIN);
    const v = await reprendre(m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'boite_deja_supprimee' } }] });
    expect(comptes.appels).toEqual(['softDelete']);
  });

  it('🔴 une reprise qui trouve la boîte renommée depuis (une coupure avant la suppression) ne supprime rien', async () => {
    const { m, comptes } = monterEmail();
    comptes.panneAvant = true;
    const r = await proposer(m.deps, T, CSM, [{ type: 'suppression_boite_email', boite: BX }]);
    if (!r.ok) throw new Error(r.erreur);
    await accepter(m.deps, T, r.valeur.id, ADMIN);
    comptes.lignes.get(BX)!.label = 'Autre';
    const v = await reprendre(m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'modifiee' } }] });
    expect(comptes.lignes.has(BX)).toBe(true);
  });

  it('🔴 en Free, rien ne se prépare : l’e-mail est une fonction de la formule Pro', async () => {
    const { m } = monterEmail('base');
    for (const demande of [{ type: 'suppression_boite_email' as const, boite: BX }, ...modifier({ body: 'x' }), { type: 'suppression_modele_email' as const, modele: MD }]) {
      expect(await proposer(m.deps, T, CSM, [demande]), demande.type).toMatchObject({ ok: false, details: { code: 'plan_feature_unavailable' } });
    }
  });
});

describe('modifier ou supprimer un modèle d’e-mail au oui (CSM, B10, livraison 7b)', () => {
  it('🔴 la page montre ce qui change, les scénarios qui l’envoient, le sujet et le corps qui partiront ; le clic écrit ce contenu', async () => {
    const { m, modeles } = monterEmail();
    modeles.scenarios = ['Bienvenue client'];
    const r = await proposer(m.deps, T, CSM, modifier({ subject: 'Votre accès', body: 'Connectez-vous ici.' }));
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.libelle).toBe('Modifier le modèle');
    expect(r.valeur.recapitulatif).toEqual([
      'Ce qui change : le sujet, le corps.',
      'Le modèle d’e-mail « Bienvenue » change dès votre clic.',
      'Les scénarios « Bienvenue client » l’envoient : leurs prochains e-mails partent avec ce contenu, que rien ne relit avant l’envoi.',
      'Le sujet, avant : « Bienvenue {{prenom}} »',
      'Le sujet, après : « Votre accès »',
      'Le corps, avant : « Merci de votre inscription. »',
      'Le corps, après : « Connectez-vous ici. »',
    ]);
    expect(modeles.appels).toEqual([]);
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'modele_email_modifie' } }] });
    expect(modeles.lignes.get(MD)).toMatchObject({ name: 'Bienvenue', format: 'basic', subject: 'Votre accès', body: 'Connectez-vous ici.' });
    expect(modeles.appels).toEqual(['update body,format,name,subject']);
  });

  it('🔴 un changement au fond d’un long corps se montre, situé par le texte qui l’entoure, sans saut de ligne ; le nom et le format aussi', async () => {
    const { m, modeles } = monterEmail();
    const nl = String.fromCharCode(10);
    const debut = `Bonjour,${nl}${'a'.repeat(2000)} votre code${nl}est PROMO`;
    modeles.lignes.get(MD)!.body = `${debut}10 jusqu’au 31 décembre.${'b'.repeat(2000)}`;
    const r = await proposer(m.deps, T, CSM, modifier({ name: 'Code promo', format: 'html', body: `${debut}20 jusqu’au 31 décembre.${'b'.repeat(2000)}` }));
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.recapitulatif).toEqual([
      'Ce qui change : son nom, son format, le corps.',
      'Le modèle d’e-mail « Bienvenue » change dès votre clic et prend le nom « Code promo ».',
      'Le format : texte devient HTML.',
      `Le corps, avant : « …${'a'.repeat(39)} votre code est PROMO10 jusqu’au 31 décembre.${'b'.repeat(37)}… »`,
      `Le corps, après : « …${'a'.repeat(39)} votre code est PROMO20 jusqu’au 31 décembre.${'b'.repeat(37)}… »`,
    ]);
  });

  it('🔴 un passage changé trop long pour la page ne se prépare pas : il se fait dans la console', async () => {
    const { m, modeles } = monterEmail();
    expect(await proposer(m.deps, T, CSM, modifier({ body: 'x'.repeat(3001) }))).toMatchObject({ ok: false, statut: 409, erreur: expect.stringContaining('dans la console') });
    expect(await proposer(m.deps, T, CSM, modifier({ subject: 'y'.repeat(3001) }))).toMatchObject({ ok: false, statut: 409 });
    // À la borne, il se prépare.
    expect((await proposer(m.deps, T, CSM, modifier({ body: 'x'.repeat(3000) }))).ok).toBe(true);
    // Un long passage retiré ne se montrerait pas mieux qu'un long passage écrit.
    modeles.lignes.get(MD)!.body = 'z'.repeat(5000);
    expect(await proposer(m.deps, T, CSM, modifier({ body: 'Court.' }))).toMatchObject({ ok: false, statut: 409 });
  });

  it('🔴 aucune borne du texte montré ne coupe un caractère en deux : la page s’enregistre en JSON, que Postgres refuserait', async () => {
    const e = String.fromCodePoint(0x1f600);
    // Le texte d'avant commencerait au milieu d'un caractère, puis celui d'après finirait au milieu d'un autre.
    for (const [avant, apres] of [[`z${e.repeat(40)}yA`, `z${e.repeat(40)}yB`], [`Ay${e.repeat(40)}`, `By${e.repeat(40)}`]] as const) {
      const { m, modeles } = monterEmail();
      modeles.lignes.get(MD)!.body = avant;
      const r = await proposer(m.deps, T, CSM, modifier({ body: apres }));
      if (!r.ok) throw new Error(r.erreur);
      const lignes = r.valeur.recapitulatif.filter((l) => l.startsWith('Le corps'));
      expect(lignes, apres).toHaveLength(2);
      for (const l of lignes) expect(l, apres).not.toMatch(/\p{Cs}/u);
    }
  });

  it('🔴 un changement que la page ne sait pas montrer se dit, plutôt que deux lignes identiques', async () => {
    const { m } = monterEmail();
    const r = await proposer(m.deps, T, CSM, modifier({ body: 'Merci de  votre inscription.' }));
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.recapitulatif).toContain('Le corps ne change que par des caractères que cette page ne montre pas (espaces, sauts de ligne, guillemets, caractères invisibles).');
    expect(r.valeur.recapitulatif.filter((l) => l.startsWith('Le corps,'))).toEqual([]);
  });

  it('🔴 un nom pris entre-temps par un autre modèle : le clic n’écrit rien et le dit, sans parler d’un modèle disparu', async () => {
    const { m, modeles } = monterEmail();
    const r = await proposer(m.deps, T, CSM, modifier({ name: 'Pris', body: 'Nouveau.' }));
    if (!r.ok) throw new Error(r.erreur);
    modeles.doublon = true;
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'conflict', message: expect.stringContaining('déjà ce nom') } }] });
    expect(modeles.lignes.get(MD)!.body).toBe('Merci de votre inscription.');
  });

  it('🔴 un modèle changé dans la console entre la préparation et le clic : le clic est caduc, rien n’est écrit', async () => {
    const { m, modeles } = monterEmail();
    const r = await proposer(m.deps, T, CSM, modifier({ body: 'Nouveau.' }));
    if (!r.ok) throw new Error(r.erreur);
    modeles.lignes.get(MD)!.subject = 'Changé ailleurs';
    expect(await accepter(m.deps, T, r.valeur.id, ADMIN)).toMatchObject({ ok: false, statut: 409 });
    expect(modeles.appels).toEqual([]);
  });

  it('🔴 un changement glissé entre le relevé rejoué et l’écriture ne s’y ajoute pas : le clic écrit le contenu montré', async () => {
    const { m, modeles } = monterEmail();
    const r = await proposer(m.deps, T, CSM, modifier({ body: 'Nouveau.' }));
    if (!r.ok) throw new Error(r.erreur);
    // La 1re lecture des scénarios après la préparation est celle du clic, la 2e celle du relevé rejoué : juste après, un
    // appel concurrent change le sujet.
    let k = 0;
    modeles.apresScenarios = () => { if (++k === 2) modeles.lignes.get(MD)!.subject = 'Glissé'; };
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'modele_email_modifie' } }] });
    expect(modeles.lignes.get(MD)).toMatchObject({ subject: 'Bienvenue {{prenom}}', body: 'Nouveau.' });
  });

  it('🔴 une reprise qui trouve le modèle changé depuis (une coupure avant l’écriture) n’écrit rien', async () => {
    const { m, modeles } = monterEmail();
    modeles.panneAvant = true;
    const r = await proposer(m.deps, T, CSM, modifier({ body: 'Nouveau.' }));
    if (!r.ok) throw new Error(r.erreur);
    await accepter(m.deps, T, r.valeur.id, ADMIN);
    modeles.lignes.get(MD)!.subject = 'Changé ailleurs';
    const v = await reprendre(m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'modifiee' } }] });
    expect(modeles.lignes.get(MD)!.body).toBe('Merci de votre inscription.');
  });

  it('🔴 une reprise après l’écriture faite : « déjà modifié », rien n’est refait', async () => {
    const { m, modeles } = monterEmail();
    modeles.panne = true;
    const r = await proposer(m.deps, T, CSM, modifier({ body: 'Nouveau.' }));
    if (!r.ok) throw new Error(r.erreur);
    await accepter(m.deps, T, r.valeur.id, ADMIN);
    const v = await reprendre(m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'modele_email_deja_modifie' } }] });
    expect(modeles.appels).toEqual(['update body,format,name,subject']);
  });

  it('🔴 la suppression d’un modèle : la page nomme les scénarios qui s’arrêteront ; le clic supprime ; une reprise ne refait rien', async () => {
    const { m, modeles } = monterEmail();
    modeles.scenarios = ['Bienvenue client'];
    modeles.panne = true;
    const r = await proposer(m.deps, T, CSM, [{ type: 'suppression_modele_email', modele: MD }]);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.libelle).toBe('Supprimer le modèle');
    expect(r.valeur.recapitulatif).toEqual([
      'Le modèle d’e-mail « Bienvenue » est supprimé dès votre clic.',
      'Les scénarios « Bienvenue client » l’envoient : leur bloc « Envoi de mail » s’arrêtera sur une erreur, sans rien envoyer, tant qu’un autre modèle n’est pas choisi.',
      'La suppression ne se rattrape pas.',
    ]);
    await accepter(m.deps, T, r.valeur.id, ADMIN);
    const v = await reprendre(m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'modele_email_deja_supprime' } }] });
    expect(modeles.appels).toEqual(['softDelete']);
  });

  it('🔴 un espace redescendu en Free entre le clic et la reprise : rien n’est écrit', async () => {
    const { m, modeles } = monterEmail();
    const r = await proposer(m.deps, T, CSM, modifier({ body: 'Nouveau.' }));
    if (!r.ok) throw new Error(r.erreur);
    // Une panne AVANT l'écriture : la première lecture du modèle par l'exécution lève, une fois.
    const getById = modeles.getById.bind(modeles);
    let lectures = 0;
    modeles.getById = async (t: string, id: string) => {
      lectures++;
      if (lectures === 2) throw new Error('coupure avant l’écriture');
      return getById(t, id);
    };
    const coupee = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(coupee.ok && coupee.valeur.etat).toBe('interrompue');
    m.offre.valeur = 'base';
    const v = await reprendre(m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'plan_feature_unavailable' } }] });
    expect(modeles.lignes.get(MD)!.body).toBe('Merci de votre inscription.');
  });
});
