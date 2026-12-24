import { describe, expect, it } from 'vitest';
import { ficheEnTexte, type FicheBesoin } from '../src/csm/fiche-besoin';
import { avecLaFiche, ficheJointe, LIGNE_RENDEZ_VOUS, SEPARATEUR_FICHE } from '../src/csm/console/escalade';
import { filSchema, type EntreeFil, type EntreeOutil } from '../src/csm/console/fil';
import { ecrireMessage, vueDeLaSeance } from '../src/csm/console/pas';
import { methode } from '../src/csm/methode';
import { MESSAGE_MAX } from '../src/http/support';
import { LIBELLE_RENDEZ_VOUS, pageDeRendezVous, RENDEZ_VOUS_MAX } from '../web/lib/partage/rendez-vous';
import { appel, filDe, monter, ouvrir, reponse, T, tour, U, type Monte } from './csm-fixtures';

/**
 * L'ESCALADE VERS L'ÉQUIPE DEPUIS LA CONSOLE (lot 4 du CSM, livraison 4.6 a) : une demande au Support part avec la fiche de
 * besoin de la séance, jointe par la console dans la borne de l'outil ; partie, et l'équipe proposant des rendez-vous (sa
 * page, une variable du serveur), le panneau montre le bouton sous elle et le modèle le dit, sans adresse.
 */

const FICHE: FicheBesoin = {
  demande: 'Je voudrais que mes clients prennent rendez-vous sur WhatsApp.',
  besoin: 'agenda',
  mode: 'projet',
  contexte: { espace: 'Cabinet Martin', offre: 'pro', etape: 'pret', alertes: ['carte_meta_a_regler'] },
  outils_du_client: [{ famille: 'agenda', outil: 'Calendly', offre: 'Free' }],
  prerequis_verifies: [{ quoi: 'Un numéro connecté', verifie_par: 'get_setup_state', rempli: true }],
  niveaux_proposes: [{ titre: 'Simple', offre: 'free', limites: 'Le rendez-vous pris ne revient pas.' }],
  niveau_choisi: 1,
  plan: ['Un modèle avec un bouton vers l’agenda.'],
  actions: [{ quoi: 'Créer le modèle', etat: 'construit' }],
  ecrans: [{ quoi: 'Le modèle', ou: 'Contenu > Modèles' }],
  questions_ouvertes: [],
};
const PAGE = 'https://rdv.example/equipe-messaging-me';
const DEMANDE = { sujet: 'Besoin hors du catalogue', message: 'La personne veut relier son logiciel de caisse.' };
const sortieDe = (fil: EntreeFil[], outil: string): EntreeOutil =>
  fil.find((e): e is EntreeOutil => e.role === 'outil' && e.outil === outil && e.etat === 'fait')!;

/** La fiche notée, puis la demande au Support, puis la réponse du CSM ; rend l'issue du tour. */
async function demander(m: Monte, args: Record<string, unknown> = DEMANDE) {
  const qui = await ouvrir(m);
  m.reponses.push(reponse(null, [{ nom: 'noter_besoin', args: FICHE }, { nom: 'contact_support', args }]));
  m.reponses.push(reponse('C’est parti à l’équipe.'));
  await ecrireMessage(m.deps, qui, 'Je veux relier ma caisse', null);
  await tour(m, qui);
  return qui;
}

describe('4.6 a : la fiche de besoin en texte, pour l’équipe', () => {
  it('chaque partie remplie se dit en lignes lisibles ; une liste vide ne laisse pas de titre', () => {
    const t = ficheEnTexte(FICHE, 5000);
    expect(t).toContain('Demande : Je voudrais que mes clients prennent rendez-vous sur WhatsApp.');
    expect(t).toContain('Besoin reconnu : agenda');
    expect(t).toContain('Espace : Cabinet Martin (offre pro, étape pret, mode projet)');
    expect(t).toContain('Alertes :\n- carte_meta_a_regler');
    expect(t).toContain('- Calendly (agenda, Free)');
    expect(t).toContain('- Un numéro connecté : rempli (get_setup_state)');
    expect(t).toContain('- 1. Simple (offre free) : Le rendez-vous pris ne revient pas.');
    expect(t).toContain('Niveau choisi : Simple');
    expect(t).toContain('- Créer le modèle (construite)');
    expect(t).toContain('- Le modèle : Contenu > Modèles');
    expect(t).not.toContain('Questions ouvertes');
    expect(ficheEnTexte({ ...FICHE, besoin: null, niveau_choisi: null }, 5000)).toContain('Niveau choisi : aucun');
  });

  it('absente, illisible ou sans place : rien, la demande part seule', () => {
    expect(ficheEnTexte(null, 5000)).toBe('');
    expect(ficheEnTexte({ demande: 3 }, 5000)).toBe('');
    expect(ficheEnTexte({ ...FICHE, inconnue: 'x' }, 5000)).toBe('');
    expect(ficheEnTexte(FICHE, 59)).toBe('');
  });

  it('🔴 trop longue, elle est coupée dans sa place, et le dit', () => {
    const longue = { ...FICHE, plan: Array.from({ length: 12 }, (_, i) => `${'x'.repeat(280)} ${i}`) };
    const t = ficheEnTexte(longue, 1000);
    expect(t.length).toBeLessThanOrEqual(1000);
    expect(t.endsWith('\n[fiche coupée]')).toBe(true);
    expect(t.startsWith('Demande : ')).toBe(true);
  });
});

describe('4.6 a : la demande et la fiche, dans la borne de l’outil', () => {
  it('🔴 la fiche suit la demande, le tout dans `MESSAGE_MAX`, même quand la demande est déjà longue', () => {
    const court = avecLaFiche(DEMANDE, FICHE);
    expect(court).toEqual({ ...DEMANDE, message: `${DEMANDE.message}${SEPARATEUR_FICHE}${ficheEnTexte(FICHE, 5000)}` });
    const longue = 'm'.repeat(MESSAGE_MAX - 300);
    const r = avecLaFiche({ ...DEMANDE, message: longue }, FICHE);
    expect((r.message as string).length).toBeLessThanOrEqual(MESSAGE_MAX);
    expect(r.message).toContain('[fiche coupée]');
    // Plus de place pour une fiche utile : la demande part seule, intacte.
    const pleine = 'm'.repeat(MESSAGE_MAX - 10);
    expect(avecLaFiche({ message: pleine }, FICHE)).toEqual({ message: pleine });
  });

  it('une demande absente ou vide, ou sans fiche, part telle quelle : l’outil répond lui-même', () => {
    expect(avecLaFiche({ sujet: 's' }, FICHE)).toEqual({ sujet: 's' });
    expect(avecLaFiche({ message: '   ' }, FICHE)).toEqual({ message: '   ' });
    expect(avecLaFiche({ message: 'x' }, null)).toEqual({ message: 'x' });
  });
});

describe('4.6 a : la page de réservation de l’équipe', () => {
  it('🔴 le panneau n’ouvre qu’une adresse https (un hôte, au besoin un chemin), dans la longueur que le fil garde', () => {
    expect(pageDeRendezVous(PAGE)).toBe(PAGE);
    expect(pageDeRendezVous('https://calendly.com/')).toBe('https://calendly.com/');
    // La racine d'un domaine (relecture de la 4.6 a : refusée sans que la doc le dise, aucun bouton ne s'affichait).
    expect(pageDeRendezVous('https://rdv.exemple.fr')).toBe('https://rdv.exemple.fr');
    for (const refusee of [
      'http://calendly.com/equipe', 'javascript:alert(1)', 'data:text/html,x', 'https://cal endly.com/x', ' https://calendly.com/x', 'https://',
      `https://calendly.com/${'a'.repeat(RENDEZ_VOUS_MAX)}`, '', null, undefined,
    ]) expect(pageDeRendezVous(refusee), String(refusee)).toBeNull();
  });

  it('🔴 le libellé du bouton est le même pour le panneau, le modèle et la méthode, dans les deux langues', () => {
    expect(LIGNE_RENDEZ_VOUS).toContain(`« ${LIBELLE_RENDEZ_VOUS.fr} »`);
    expect(LIGNE_RENDEZ_VOUS).toContain(`« ${LIBELLE_RENDEZ_VOUS.en} »`);
    expect(methode('console')).toContain(`« ${LIBELLE_RENDEZ_VOUS.fr} »`);
  });
});

describe('4.6 a : une demande au Support depuis la console', () => {
  it('🔴 part avec la fiche de la séance, jointe par la console ; le fil garde la demande que le modèle a écrite', async () => {
    const m = monter();
    const qui = await demander(m);
    const envoi = m.appelsOutils.find((a) => a.nom === 'contact_support')!;
    expect(envoi.args).toEqual({ ...DEMANDE, message: `${DEMANDE.message}${SEPARATEUR_FICHE}${ficheEnTexte(FICHE, 5000)}` });
    const fil = await filDe(m, qui);
    const appel = fil.flatMap((e) => (e.role === 'csm' ? e.appels : [])).find((a) => a.outil === 'contact_support')!;
    expect(JSON.parse(appel.arguments)).toEqual(DEMANDE);
    // Sans page de réservation posée : ni bouton, ni phrase qui en parle.
    const sortie = sortieDe(fil, 'contact_support');
    expect(sortie.rendez_vous).toBeNull();
    expect(sortie.resultat).not.toContain(LIGNE_RENDEZ_VOUS);
  });

  it('🔴 partie, la page de réservation va sur sa ligne et le modèle lit que le bouton s’affiche, sans l’adresse', async () => {
    const m = monter();
    m.deps.lienRendezVous = PAGE;
    const qui = await demander(m);
    const sortie = sortieDe(await filDe(m, qui), 'contact_support');
    expect(sortie.rendez_vous).toBe(PAGE);
    expect(sortie.resultat?.startsWith(LIGNE_RENDEZ_VOUS)).toBe(true);
    expect(LIGNE_RENDEZ_VOUS).not.toContain('https://');
    const vue = await vueDeLaSeance(m.deps, (await m.seances.lire(T, U, qui.seanceId))!);
    expect(vue.fil.find((e) => e.role === 'outil' && e.outil === 'contact_support')).toMatchObject({ rendez_vous: PAGE });
    // Les autres outils n'en portent jamais.
    expect(sortieDe(await filDe(m, qui), 'noter_besoin').rendez_vous).toBeNull();
  });

  it('🔴 chez le client d’une agence, notre page de réservation ne s’affiche pas : la demande est partie à l’agence', async () => {
    const m = monter();
    m.deps.lienRendezVous = PAGE;
    m.deps.paroleDe = async () => ({ nom: 'Agence Paul', console: 'https://paul.neutre.example', notreConsole: 'https://console.example' });
    const sortie = sortieDe(await filDe(m, await demander(m)), 'contact_support');
    expect(sortie).toMatchObject({ erreur: false, rendez_vous: null });
    expect(sortie.resultat).not.toContain(LIGNE_RENDEZ_VOUS);
  });

  it('🔴 refusée par l’outil, ou la page posée sans https : aucun bouton', async () => {
    const refusee = monter();
    refusee.deps.lienRendezVous = PAGE;
    const appeler = refusee.deps.outils.appeler;
    refusee.deps.outils = {
      ...refusee.deps.outils,
      appeler: async (qui, nom, args) => (nom === 'contact_support' ? { texte: 'trop de demandes au Support', erreur: true, ecran: null } : appeler(qui, nom, args)),
    };
    const q1 = await demander(refusee);
    expect(sortieDe(await filDe(refusee, q1), 'contact_support')).toMatchObject({ erreur: true, rendez_vous: null });

    const http = monter();
    http.deps.lienRendezVous = 'http://rdv.example/equipe';
    const q2 = await demander(http);
    expect(sortieDe(await filDe(http, q2), 'contact_support').rendez_vous).toBeNull();
  });

  it('🔴 l’accord montre la fiche telle qu’elle partira, et rien quand aucune fiche ne part (relecture de la 4.6 a)', async () => {
    const avec = monter();
    const q1 = await ouvrir(avec);
    // Une lecture de tiers d'abord : l'écriture qui suit attend l'accord de l'admin.
    avec.reponses.push(reponse(null, [{ nom: 'noter_besoin', args: FICHE }, appel('get_messages', {}), { nom: 'contact_support', args: DEMANDE }]));
    await ecrireMessage(avec.deps, q1, 'Lisez puis écrivez à l’équipe', null);
    await tour(avec, q1);
    const v1 = await vueDeLaSeance(avec.deps, (await avec.seances.lire(T, U, q1.seanceId))!);
    expect(v1.accord).toMatchObject({ outil: 'contact_support', fiche_jointe: ficheEnTexte(FICHE, 5000) });
    expect(avec.appelsOutils.some((a) => a.nom === 'contact_support')).toBe(false);

    const sans = monter();
    const q2 = await ouvrir(sans);
    sans.reponses.push(reponse(null, [appel('get_messages', {}), { nom: 'contact_support', args: DEMANDE }]));
    await ecrireMessage(sans.deps, q2, 'Lisez puis écrivez à l’équipe', null);
    await tour(sans, q2);
    expect((await vueDeLaSeance(sans.deps, (await sans.seances.lire(T, U, q2.seanceId))!)).accord).toMatchObject({ outil: 'contact_support', fiche_jointe: null });
  });

  it('la fiche jointe se calcule comme le pas la joindra, et un argument illisible n’en montre aucune', () => {
    expect(ficheJointe(JSON.stringify(DEMANDE), FICHE)).toBe(ficheEnTexte(FICHE, 5000));
    expect(ficheJointe(JSON.stringify(DEMANDE), null)).toBeNull();
    expect(ficheJointe(JSON.stringify({ sujet: 's' }), FICHE)).toBeNull();
    expect(ficheJointe('{pas du json', FICHE)).toBeNull();
    expect(ficheJointe('[]', FICHE)).toBeNull();
  });

  it('🔴 une fiche notée mais illisible ne part pas, et le journal le dit (relecture de la 4.6 a)', async () => {
    const m = monter();
    const qui = await ouvrir(m);
    m.seances.lignes.get(qui.seanceId)!.fiche = { demande: 3 };
    m.reponses.push(reponse(null, [{ nom: 'contact_support', args: DEMANDE }]));
    m.reponses.push(reponse('C’est parti.'));
    await ecrireMessage(m.deps, qui, 'Écrivez à l’équipe', null);
    await tour(m, qui);
    expect(m.appelsOutils.find((a) => a.nom === 'contact_support')?.args).toEqual(DEMANDE);
    expect(m.journal).toContain('csm_fiche_non_jointe');
    // Lisible, rien au journal.
    const bonne = monter();
    await demander(bonne);
    expect(bonne.journal).not.toContain('csm_fiche_non_jointe');
  });

  it('🔴 la page se relit à l’affichage : changée ou retirée sur le conteneur, le bouton suit (relecture de la 4.6 a)', async () => {
    const m = monter();
    m.deps.lienRendezVous = PAGE;
    const qui = await demander(m);
    const vueAvec = async () => vueDeLaSeance(m.deps, (await m.seances.lire(T, U, qui.seanceId))!);
    const bouton = (v: Awaited<ReturnType<typeof vueAvec>>) => v.fil.find((e) => e.role === 'outil' && e.outil === 'contact_support');
    m.deps.lienRendezVous = 'https://rdv.example/nouvelle-page';
    expect(bouton(await vueAvec())).toMatchObject({ rendez_vous: 'https://rdv.example/nouvelle-page' });
    m.deps.lienRendezVous = null;
    expect(bouton(await vueAvec())).toMatchObject({ rendez_vous: null });
    // Une demande partie sans bouton n'en gagne pas un quand la page est posée ensuite.
    const sans = monter();
    const q2 = await demander(sans);
    sans.deps.lienRendezVous = PAGE;
    const v2 = await vueDeLaSeance(sans.deps, (await sans.seances.lire(T, U, q2.seanceId))!);
    expect(v2.fil.find((e) => e.role === 'outil' && e.outil === 'contact_support')).toMatchObject({ rendez_vous: null });
  });

  it('un autre outil ne reçoit ni la fiche ni la page', async () => {
    const m = monter();
    m.deps.lienRendezVous = PAGE;
    const qui = await ouvrir(m);
    // Un champ `message` ne suffit pas à recevoir la fiche : seule la demande au Support la reçoit.
    m.reponses.push(reponse(null, [{ nom: 'noter_besoin', args: FICHE }, appel('create_scenario', { name: 'Agenda', message: 'Bonjour' })]));
    m.reponses.push(reponse('C’est fait.'));
    await ecrireMessage(m.deps, qui, 'Un agenda', null);
    await tour(m, qui);
    expect(m.appelsOutils.find((a) => a.nom === 'create_scenario')?.args).toEqual({ name: 'Agenda', message: 'Bonjour' });
    expect(sortieDe(await filDe(m, qui), 'create_scenario').rendez_vous).toBeNull();
  });
});

describe('4.6 a : les fils d’avant, et la méthode', () => {
  it('une entrée d’outil écrite avant la page de réservation se relit, sans page', () => {
    const lu = filSchema.safeParse([{
      id: 'o1', role: 'outil', appel_id: 'a1', outil: 'contact_support', etat: 'fait', resultat: 'ok', ecran: null, erreur: false,
      emmener: null, le: '2026-12-10T10:00:00.000Z',
    }]);
    expect(lu.success).toBe(true);
    expect(lu.data?.[0]).toMatchObject({ rendez_vous: null, montrer: null });
  });

  it('la méthode de la console dit que la fiche part d’elle-même et que le bouton s’affiche ; celle de Claude Code ne change pas', () => {
    const console_ = methode('console');
    expect(console_).toContain('console y joint d’elle-même la fiche de besoin de la séance, ne la recopiez pas');
    expect(console_).toContain('« Prendre rendez-vous avec l’équipe »');
    expect(console_).not.toContain('abrégez la fiche');
    expect(methode()).toContain(`fiche (le message tient en ${MESSAGE_MAX} caractères : abrégez la fiche s’il le faut)`);
    // L'outil reste cité : la liste des outils de la console se dérive des textes qui le nomment.
    expect(console_).toContain('`contact_support`');
  });
});
