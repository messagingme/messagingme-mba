import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  accompagneLeTunnel, blocDesAlternatives, BLOCS_DU_TUNNEL, BOUTONS_DU_CHOIX, BOUTONS_DU_TUNNEL, corpsDuTunnel, depuisLaPersonne, ECRAN_MAX,
  ETAPES_DU_TUNNEL, estUnGesteDuTunnel, QUESTIONS_DU_TUNNEL, TESTID_TUNNEL, ZONES_DU_TUNNEL, type EntreeLue, type EtapeAffichee,
  type QuestionDuTunnel,
} from '../web/lib/partage/tunnel-csm';
import { blocDuMessage, demandeLEssai, estUnGeste, zoneCsm } from '../web/lib/partage/cibles-console';
import { cheminDEmmener, jamaisDansLaConsole, outilsDuCsmConsole } from '../src/csm/console/outils';
import { consigneDeLaConsole } from '../src/csm/consigne';
import { corpsTunnel } from '../src/http/csm';
import { etapeAffichee, etapeDeLaLigne, etapeDuPaiement } from '../web/lib/tunnel-annonce';
import { QUESTIONS_NUMERO_INITIALES, repondreAuxQuestionsNumero } from '../web/lib/parcours-numero';
import { MODES_NUMERO } from '../web/lib/partage/parcours-numero';

/**
 * LA PAGE « CONNECTER WHATSAPP » ACCOMPAGNÉE PAR LE CSM (lot 4, livraison 4.5 ; décision de Julien du 2026-12-10 : le CSM
 * accompagne la page, question par question, au lieu de reposer ses questions dans le panneau). Ce fichier tient la liste
 * fermée des zones (chacune portée par la page), l'étape que la page annonce, et les deux règles qui décident de ce qui
 * remonte au CSM (l'essai qu'il a demandé, la page qu'il accompagne).
 */

const PAGE = ['web/components/ParcoursNumero.tsx', 'web/components/QuiRegleMeta.tsx']
  .map((f) => readFileSync(join(__dirname, '..', f), 'utf8')).join('\n');
const fr = (texte: string): string => texte;

/** Chaque étape que la page peut annoncer : les états de l'arbre des questions, chaque chemin choisi, et le paiement. */
function vuesAnnoncees(): EtapeAffichee[] {
  const r = (etat: ReturnType<typeof repondreAuxQuestionsNumero>, ...a: Parameters<typeof repondreAuxQuestionsNumero>[1][]) =>
    a.reduce(repondreAuxQuestionsNumero, etat);
  const etats = [
    QUESTIONS_NUMERO_INITIALES,
    r(QUESTIONS_NUMERO_INITIALES, { question: 'compte', reponse: 'oui' }),
    r(QUESTIONS_NUMERO_INITIALES, { question: 'compte', reponse: 'non' }),
    r(QUESTIONS_NUMERO_INITIALES, { question: 'compte', reponse: 'non' }, { question: 'application', reponse: 'oui' }),
    r(QUESTIONS_NUMERO_INITIALES, { question: 'compte', reponse: 'non' }, { question: 'application', reponse: 'non' }),
    r(QUESTIONS_NUMERO_INITIALES, { question: 'compte', reponse: 'non' }, { question: 'application', reponse: 'non' }, { question: 'deploiement', reponse: 'api' }),
    r(QUESTIONS_NUMERO_INITIALES, { question: 'compte', reponse: 'non' }, { question: 'application', reponse: 'non' }, { question: 'deploiement', reponse: 'api' }, { question: 'numero', reponse: 'oui' }),
    r(QUESTIONS_NUMERO_INITIALES, { question: 'compte', reponse: 'non' }, { question: 'application', reponse: 'non' }, { question: 'deploiement', reponse: 'application' }, { question: 'fournir', reponse: 'oui' }),
  ];
  const ligne = { texte: { fr: 'Quel numéro voulez-vous connecter ?', en: 'Which number do you want to connect?' }, precision: 'Connectez votre numéro.' };
  return [
    ...etats.map((e) => etapeAffichee(e, null, fr)),
    ...MODES_NUMERO.map((m) => etapeAffichee(QUESTIONS_NUMERO_INITIALES, m, fr)),
    etapeAffichee(QUESTIONS_NUMERO_INITIALES, 'coexistence', fr, { places: 80, jours: 30 }),
    etapeDuPaiement(fr, { carte: 'Je mets un moyen de paiement / Meta vous facture vos modèles.', ligne: 'Ligne de crédit / Sur demande.' }),
    etapeDeLaLigne(fr, { ...ligne, choisie: null }),
    etapeDeLaLigne(fr, { ...ligne, choisie: 'mien' }),
  ];
}

describe('les zones de la page du numéro', () => {
  it('🔴 chaque question passe par TESTID_TUNNEL dans la page, et ses réponses par le composant qui les construit', () => {
    for (const q of Object.keys(QUESTIONS_DU_TUNNEL) as QuestionDuTunnel[]) {
      expect(PAGE.includes(`TESTID_TUNNEL.question('${q}')`), q).toBe(true);
    }
    // Les réponses d'une question générique : `${testid}-${r.cle}` dans le composant `Question` ; celles des deux questions
    // à cartes (2026-12-17), `TESTID_TUNNEL.reponse(...)` passé à `CarteDeChoix`. Tous fabriquent la valeur que la table attend.
    expect(PAGE).toContain('data-testid={`${testid}-${r.cle}`}');
    expect(PAGE).toContain("TESTID_TUNNEL.reponse('deploiement', c.cle)");
    expect(PAGE).toContain("TESTID_TUNNEL.reponse('meme-numero', r)");
    expect(TESTID_TUNNEL.reponse('compte', 'nsp')).toBe(`${TESTID_TUNNEL.question('compte')}-nsp`);
  });

  it('🔴 chaque bouton des issues, et chaque bloc, est porté par la page, sous la valeur que la table vise', () => {
    for (const [cle, testid] of Object.entries({ ...BOUTONS_DU_TUNNEL, ...BLOCS_DU_TUNNEL })) {
      // `testid="…"` : les boutons qui ouvrent la fenêtre de Meta passent par `BoutonFenetreMeta` (lot 3 du tunnel), qui le
      // pose en `data-testid`.
      expect(PAGE.includes(`data-testid="${testid}"`) || PAGE.includes(` testid="${testid}"`) || PAGE.includes(`'${testid}'`), cle).toBe(true);
    }
  });

  it('🔴 la question du numéro de la ligne de crédit est une étape et des zones : ses deux réponses, son bloc, « Connecter mon numéro » (essai 372)', () => {
    expect(ETAPES_DU_TUNNEL).toContain('ligne');
    expect(zoneCsm('objet:tunnel:ligne-mien')).toEqual({ chemin: '/connecter-whatsapp', testid: 'ligne-numero-mien', objet: false });
    expect(zoneCsm('objet:tunnel:ligne-notre')?.testid).toBe('ligne-numero-notre');
    expect(zoneCsm('objet:tunnel:ligne-connecter')?.testid).toBe('carte-credit-wa-connecter-ligne');
    expect(zoneCsm('objet:tunnel:ligne')?.testid).toBe('ligne-numero');
    expect(estUnGeste('objet:tunnel:ligne-mien')).toBe(true);
    expect(estUnGeste('objet:tunnel:ligne-connecter')).toBe(true);
    expect(estUnGeste('objet:tunnel:ligne')).toBe(false);
    // Liées ensemble, ses deux réponses entourent la question entière : le panneau ne choisit pas pour la personne.
    expect(blocDesAlternatives(['ligne-mien', 'ligne-notre'])).toEqual({ bloc: 'ligne', rang: 0 });
  });

  it('🔴 la page n’annonce une étape que par `annoncerEtape`, donc toujours avec ce qui se clique à l’écran, lu à l’écran (essai 372)', () => {
    expect(PAGE).not.toContain('new CustomEvent(CSM_TUNNEL_EVENT');
    for (const annonce of ['annoncerEtape(etapeAffichee(', 'annoncerEtape(etapeDuPaiement(', 'annoncerEtape(etapeDeLaLigne(']) {
      expect(PAGE, annonce).toContain(annonce);
    }
  });

  it('la question de la ligne : sans réponse, ses deux réponses ; « J’utilise un numéro existant » choisie, son bouton (essai 372)', () => {
    const texte = { fr: 'Quel numéro voulez-vous connecter ?', en: 'Which number do you want to connect?' };
    const e = etapeDeLaLigne(fr, { texte, precision: 'Connectez votre numéro.', choisie: null });
    expect(e).toMatchObject({ etape: 'ligne', deja: {}, boutons: [] });
    expect(e.question?.precision).toBe('Connectez votre numéro.');
    expect(e.question?.reponses).toEqual([
      { zone: 'ligne-mien', libelle: 'J’utilise un numéro existant' },
      { zone: 'ligne-notre', libelle: 'J’ai besoin d’un numéro' },
    ]);
    expect(etapeDeLaLigne(fr, { texte, precision: '', choisie: 'mien' })).toMatchObject({ etape: 'ligne', question: null, boutons: ['ligne-connecter'] });
  });

  it('🔴 la reprise des anciennes conversations : tant qu’elle attend sa réponse, la question, et pas le bouton de Meta', () => {
    const e = etapeAffichee(QUESTIONS_NUMERO_INITIALES, 'coexistence', fr, { places: 80, jours: 30 });
    expect(e).toMatchObject({ etape: 'choix:coexistence', boutons: [] });
    expect(e.question?.precision).toBe('Jusqu’à 80 clients des 30 derniers jours. Chaque client repris devient un contact et compte dans votre formule.');
    expect(e.question?.reponses).toEqual([
      { zone: 'historique-oui', libelle: 'Oui, les reprendre' }, { zone: 'historique-non', libelle: 'Non merci' },
    ]);
    expect(etapeAffichee(QUESTIONS_NUMERO_INITIALES, 'coexistence', fr).boutons).toEqual(['fenetre-coexistence']);
    // Sans limite de contacts, ou sans limite d'ancienneté : aucun nombre inventé.
    expect(etapeAffichee(QUESTIONS_NUMERO_INITIALES, 'coexistence', fr, { places: null, jours: 0 }).question?.precision)
      .toBe('Chaque client repris devient un contact et compte dans votre formule.');
  });

  it('🔴 la consigne fait nommer un bouton par son libellé exact, ne citer que l’écran, et changer une réponse par l’autre, affichée (essai 372)', () => {
    const c = consigneDeLaConsole();
    expect(c).toContain('se nomme par son libellé exact, entre guillemets, mot pour mot comme l’écran l’écrit');
    // Les réponses de la question affichée restent à lier, même quand ce ne sont pas des boutons (la rangée de la ligne de
    // crédit) : sinon le CSM lierait la seule carte chez Meta et choisirait pour la personne (relecture de l'essai 372).
    expect(c).toContain('Ne citez et ne liez que ce que l’étape transmet, les réponses de la question');
    expect(c).toContain('affichée et ce qui se clique à l’écran : un bouton absent n’existe pas pour elle');
    expect(c).toContain('**Une réponse choisie se change en cliquant une autre réponse de la même question, quand l’écran l’affiche encore**');
    expect(c).toContain('jamais dans le panneau une question à laquelle l’écran montre une réponse choisie.');
    // Rejeu de l'essai 372 : la réponse qu'on vient de cliquer ne se commente ni ne se lie, le bouton qui suit d'abord.
    expect(c).toContain('**La personne vient de répondre : passez au geste qui suit.**');
  });

  it('une zone se désigne par sa clé, dans une liste fermée ; une réponse ou un bouton est un geste, la question non', () => {
    expect(zoneCsm('objet:tunnel:compte-non')).toEqual({ chemin: '/connecter-whatsapp', testid: 'question-compte-non', objet: false });
    expect(zoneCsm('objet:tunnel:fenetre-meta')?.testid).toBe('ouvrir-fenetre-meta');
    expect(zoneCsm('objet:tunnel:deploiement-api')?.testid).toBe('question-deploiement-api');
    expect(zoneCsm('objet:tunnel:inconnue')).toBeUndefined();
    expect(zoneCsm('objet:tunnel:<script>')).toBeUndefined();
    expect(estUnGeste('objet:tunnel:compte-oui')).toBe(true);
    expect(estUnGeste('objet:tunnel:fenetre-coexistence')).toBe(true);
    expect(estUnGeste('objet:tunnel:compte')).toBe(false);
    expect(estUnGesteDuTunnel('pas-une-zone')).toBe(false);
  });

  it('la consigne de la console nomme l’ouverture de la page par une adresse qu’`emmener` accepte', () => {
    expect(consigneDeLaConsole()).toContain('`emmener` vers `/connecter-whatsapp`');
    expect(cheminDEmmener('/connecter-whatsapp', 'https://console.example')).toBe('/connecter-whatsapp');
  });
});

describe('l’étape que la page annonce', () => {
  it('la première question, ses réponses par leur clé de zone, et rien de répondu', () => {
    const e = etapeAffichee(QUESTIONS_NUMERO_INITIALES, null, fr);
    expect(e).toMatchObject({ etape: 'compte', deja: {}, boutons: [] });
    expect(e.question?.texte).toBe('Avez-vous un compte Meta Business ?');
    expect(e.question?.reponses.map((r) => r.zone)).toEqual(['compte-oui', 'compte-non', 'compte-nsp']);
  });

  it('les deux questions à cartes transmettent au CSM les puces de leurs cartes, sous la borne de la route (2026-12-17)', () => {
    const vues = vuesAnnoncees();
    const meme = vues.find((v) => v.etape === 'meme_numero')!;
    expect(meme.question?.precision).toContain('Vos clients voient votre numéro, pas le nom de votre entreprise.');
    expect(meme.question?.precision).toContain('Non, un autre numéro');
    const dep = vues.find((v) => v.etape === 'deploiement' && v.question !== null)!;
    expect(dep.question?.precision).toContain('Le nom de votre entreprise s’affiche à la place du numéro.');
    expect(dep.question?.precision).toContain('Pas d’application pour répondre depuis votre téléphone.');
    for (const v of [meme, dep]) expect((v.question?.precision ?? '').length).toBeLessThanOrEqual(1500);
  });

  it('chaque étape de l’arbre et chaque chemin choisi n’annonce que des zones de la liste fermée', () => {
    const vues = vuesAnnoncees();
    for (const v of vues) {
      expect(ETAPES_DU_TUNNEL as readonly string[]).toContain(v.etape);
      for (const z of [...(v.question?.reponses.map((x) => x.zone) ?? []), ...v.boutons]) expect(Object.hasOwn(ZONES_DU_TUNNEL, z), `${v.etape} : ${z}`).toBe(true);
    }
    // Plus d'étape `issue_api` (2026-12-17) : « Oui » au compte mène à l'application, comme Non.
    expect(vues.map((v) => v.etape)).not.toContain('issue_api');
    expect(vues.find((v) => v.etape === 'application' && v.deja.compte === 'oui')?.question?.reponses.map((x) => x.zone)).toEqual(['application-oui', 'application-non']);
    // La réponse ouvre son issue sous les questions (suivi du lot 1, 2026-12-17) : plus de carte entre les deux.
    expect(vues.find((v) => v.etape === 'numero_api' && v.question === null)?.boutons).toEqual([]);
    expect(vues.find((v) => v.etape === 'numero_api' && v.question === null)?.deja).toMatchObject({ compte: 'non', deploiement: 'api', numero: 'oui' });
    expect(etapeAffichee(QUESTIONS_NUMERO_INITIALES, 'apporte', fr)).toMatchObject({ etape: 'choix:apporte', question: null, boutons: BOUTONS_DU_CHOIX.apporte });
  });

  it('🔴 chaque étape que la page peut annoncer passe le schéma de la route, ses textes bornés (relecture de la 4.5 : une réponse ajoutée à la page, refusée en 400 en silence)', () => {
    for (const v of vuesAnnoncees()) {
      const r = corpsTunnel.safeParse(corpsDuTunnel(v));
      expect(r.success, `${v.etape} : ${r.success ? '' : JSON.stringify(r.error.issues)}`).toBe(true);
    }
    // Des textes plus longs que la route ne les accepte sont bornés avant de partir, pas refusés.
    const long = etapeDuPaiement(fr, { carte: 'c'.repeat(1000), ligne: 'l'.repeat(1000) });
    expect(corpsTunnel.safeParse(corpsDuTunnel(long)).success).toBe(true);
  });

  it('🔴 ce qui se clique à l’écran passe la route, borné ; une console d’avant, sans lui, aussi ; une zone inconnue non (essai 372)', () => {
    const v = etapeAffichee(QUESTIONS_NUMERO_INITIALES, 'fourni', fr);
    const ecran = [
      { zone: 'ligne-notre', libelle: 'J’ai besoin d’un numéro', choisie: true },
      { zone: 'obtenir-numero', libelle: 'Obtenir mon numéro', choisie: false },
    ];
    const r = corpsTunnel.safeParse(corpsDuTunnel({ ...v, ecran }));
    expect(r.success).toBe(true);
    expect(r.success ? r.data.ecran : null).toEqual(ecran);
    // Trop de zones, des libellés trop longs : bornés avant de partir, jamais refusés en silence.
    const trop = Array.from({ length: ECRAN_MAX + 5 }, () => ({ zone: 'obtenir-numero', libelle: 'x'.repeat(500), choisie: false }));
    expect(corpsTunnel.safeParse(corpsDuTunnel({ ...v, ecran: trop })).success).toBe(true);
    expect(corpsTunnel.safeParse(corpsDuTunnel(v)).success).toBe(true);
    // Une zone que cette API ne connaît pas (une console poussée avant elle) est écartée, l'étape passe (relecture de l'essai 372).
    const inconnue = corpsTunnel.safeParse({ ...corpsDuTunnel(v), ecran: [{ zone: 'inconnue', libelle: 'x', choisie: false }, ecran[1]] });
    expect(inconnue.success ? inconnue.data.ecran : null).toEqual([ecran[1]]);
    // La question de la ligne de crédit, telle que la page l'annoncera.
    expect(corpsTunnel.safeParse({
      etape: 'ligne', deja: {}, boutons: [],
      question: { texte: 'Quel numéro voulez-vous connecter ?', precision: null, reponses: [{ zone: 'ligne-mien', libelle: 'J’utilise un numéro existant' }, { zone: 'ligne-notre', libelle: 'J’ai besoin d’un numéro' }] },
      ecran,
    }).success).toBe(true);
  });

  it('la question du paiement porte ce que ses deux rangées affichent, et ses deux réponses par leur clé de zone', () => {
    const e = etapeDuPaiement(fr, { carte: 'Je mets un moyen de paiement / Meta vous facture vos modèles.', ligne: 'Ligne de crédit / 30 € par numéro et par mois' });
    expect(e).toMatchObject({ etape: 'paiement', deja: {}, boutons: [] });
    expect(e.question?.reponses.map((r) => r.zone)).toEqual(['paiement-carte', 'paiement-ligne']);
    expect(e.question?.precision).toContain('30 € par numéro et par mois');
    expect(e.question?.precision).toContain('Meta vous facture vos modèles');
    // Une rangée absente de l'écran ne laisse pas de ligne vide.
    expect(etapeDuPaiement(fr, { carte: '', ligne: '' }).question?.precision).toBe('Eh oui, Meta facture chaque modèle que vous envoyez 💸');
  });
});

describe('des alternatives liées ensemble', () => {
  it('🔴 deux réponses d’une même question : leur bloc, et le rang du premier de leurs liens (relecture de la 4.5 : la première était entourée, choisie pour la personne)', () => {
    expect(blocDesAlternatives(['compte-oui', 'compte-non'])).toEqual({ bloc: 'compte', rang: 0 });
    expect(blocDesAlternatives([null, 'paiement-carte', 'fenetre-meta', 'paiement-ligne'])).toEqual({ bloc: 'paiement', rang: 1 });
    // La même réponse deux fois, ou deux questions différentes : pas des alternatives.
    expect(blocDesAlternatives(['compte-oui', 'compte-oui'])).toBeNull();
    expect(blocDesAlternatives(['compte-oui', 'application-non'])).toBeNull();
    expect(blocDesAlternatives(['fenetre-meta', null])).toBeNull();
  });

  it('le bloc d’un message est une zone de la page, que le panneau sait entourer ; un bloc n’est pas un geste', () => {
    const b = blocDuMessage(['objet:tunnel:compte-oui', 'repere:choisir_repondeur', 'objet:tunnel:compte-non']);
    expect(b).toEqual({ cle: 'objet:tunnel:compte', rang: 0 });
    expect(zoneCsm(b!.cle)?.testid).toBe('question-compte');
    expect(zoneCsm('objet:tunnel:paiement')).toEqual({ chemin: '/connecter-whatsapp', testid: 'qui-regle-meta', objet: false });
    for (const bloc of Object.keys(BLOCS_DU_TUNNEL)) {
      expect(estUnGeste(`objet:tunnel:${bloc}`), bloc).toBe(false);
      expect(PAGE.includes(`data-testid="${BLOCS_DU_TUNNEL[bloc as keyof typeof BLOCS_DU_TUNNEL]}"`), bloc).toBe(true);
    }
    expect(blocDuMessage(['objet:tunnel:compte-oui', `objet:agent:00000000-0000-4000-8000-000000000000`])).toBeNull();
  });

  it('🔴 le CSM de la console ne branche pas le numéro lui-même : ni le lien de Claude Code, ni son attente (relecture de la 4.5)', () => {
    for (const nom of ['start_whatsapp_connection', 'watch_whatsapp_connection']) {
      expect(jamaisDansLaConsole(nom), nom).toBe(true);
      expect(outilsDuCsmConsole(), nom).not.toContain(nom);
    }
    expect(consigneDeLaConsole()).toContain('rendez-lui la main');
  });
});

describe('ce qui remonte au CSM', () => {
  const ID = '0f8c2a4e-1b3d-4c5e-8f9a-0b1c2d3e4f5a';
  const client = (texte = 'bonjour'): EntreeLue => ({ role: 'client', texte });
  const csm = (texte: string | null): EntreeLue => ({ role: 'csm', texte });
  const outil = (emmener: string | null = null): EntreeLue => ({ role: 'outil', emmener });

  it('🔴 tout ce que le CSM a dit depuis la dernière entrée de la personne compte, pas seulement son dernier texte', () => {
    const fil = [client(), csm(`Cliquez [« Essayer »](objet:appel_essayer:${ID}).`), outil(), csm('C’est noté.')];
    expect(demandeLEssai(fil, ID)).toBe(true);
    expect(depuisLaPersonne(fil).textes).toHaveLength(2);
    // Une entrée de la personne (un message, un essai, une étape) ferme la fenêtre.
    expect(demandeLEssai([...fil, client('voilà')], ID)).toBe(false);
    expect(demandeLEssai([...fil, { role: 'essai' }, csm('Bien.')], ID)).toBe(false);
  });

  it('🔴 le CSM accompagne la page s’il en a lié une zone ou l’a ouverte depuis la dernière entrée de la personne', () => {
    expect(accompagneLeTunnel([client(), csm('Cliquez [« Non »](objet:tunnel:compte-non).')])).toBe(true);
    expect(accompagneLeTunnel([client(), csm('J’ouvre la page.'), outil('/connecter-whatsapp')])).toBe(true);
    expect(accompagneLeTunnel([client(), csm('J’ouvre la page.'), outil('/connecter-whatsapp?pro=recu')])).toBe(true);
    expect(accompagneLeTunnel([client(), csm('Voici vos campagnes.'), outil('/campaigns')])).toBe(false);
    expect(accompagneLeTunnel([csm('[« Non »](objet:tunnel:compte-non)'), { role: 'tunnel' }, csm('Bravo.')])).toBe(false);
    expect(accompagneLeTunnel([])).toBe(false);
  });
});
