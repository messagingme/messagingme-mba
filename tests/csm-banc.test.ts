import { describe, it, expect } from 'vitest';
import {
  AGENTS_REPRENABLES, ARRETS, CRITERES, CRITERES_CONSOLE, FIN, REPERE_AGENDA, REPERE_AGENDA_GOOGLE, RESULTAT_ESSAI_MAX, RESULTAT_MAX, SEANCES,
  SEANCES_HORS_RECETTES, avecPageAgenda, avecPageAgendaGoogle, besoinsInconnus, boutonDe, consigneClient, consigneJuge, demandeAuJuge, ecrit,
  finDuClient, grilleConsole, grilleMecanique, jouerSeance, jugerAvecUneReprise, lireTrace, lireVerdictJuge, nomNu, rapport,
  seance, type AppelOutil, type Echange, type ReponseCsm, type Seance, type TraceConsole,
} from '../src/csm/banc';
import { methode } from '../src/csm/methode';

/**
 * LE BANC DU CSM (lot 3, plan `docs/superpowers/plans/2026-12-07-csm-lot3-banc.md`) : ses parties pures. La trace est
 * SYNTHÉTIQUE, de la forme mesurée le 2026-12-07 sur `claude -p --output-format stream-json --verbose` (un événement
 * `system` d'ouverture, `assistant` pour un texte ou un appel d'outil, `user` pour son résultat, `result` à la fin).
 */
const PAGE = 'https://console.messagingme.app/mise-en-ligne?id=db1e476d-f7c4-45cd-b591-25f078fe1be3';
const outil = (id: string, nom: string, input: unknown = {}) =>
  JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: `mcp__plugin_messagingme_messagingme__${nom}`, input }] } });
const resultat = (id: string, texte: string, erreur = false) =>
  JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: [{ type: 'text', text: texte }], ...(erreur ? { is_error: true } : {}) }] } });
const fin = (texte: string, refus = 0) =>
  JSON.stringify({ type: 'result', subtype: 'success', result: texte, session_id: 's1', total_cost_usd: 0.5, permission_denials: Array.from({ length: refus }, () => ({})) });
const ouverture = JSON.stringify({ type: 'system', subtype: 'init', session_id: 's1' });

/** Une réponse du CSM, sans passer par la trace. */
const reponse = (texte: string, appels: Array<[string, string | null]> = [], sessionId = 's1'): ReponseCsm => ({
  texte, sessionId, cout: 0, refus: 0, enErreur: false,
  appels: appels.map(([nom, res]) => ({ nom, entree: {}, resultat: res, erreur: false })),
});

describe('la trace de Claude Code', () => {
  it('🔴 rend le texte final, chaque outil sous son nom nu avec son résultat, la session, le coût et les refus', () => {
    const r = lireTrace([
      ouverture, 'un avertissement qui n’est pas du JSON',
      outil('t1', 'get_setup_state'), resultat('t1', '{"nom_espace":"SANDBOX"}'),
      JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't2', name: 'WebFetch', input: { url: 'https://exemple.fr' } }] } }),
      resultat('t2', 'page lue'),
      outil('t3', 'create_scenario', { nom: 'x' }), resultat('t3', 'refusé', true),
      fin('Le bilan est fait.', 1),
    ]);
    expect(r).toEqual({
      texte: 'Le bilan est fait.', sessionId: 's1', cout: 0.5, refus: 1, enErreur: false,
      appels: [
        { nom: 'get_setup_state', entree: {}, resultat: '{"nom_espace":"SANDBOX"}', erreur: false },
        { nom: 'WebFetch', entree: { url: 'https://exemple.fr' }, resultat: 'page lue', erreur: false },
        { nom: 'create_scenario', entree: { nom: 'x' }, resultat: 'refusé', erreur: true },
      ],
    });
  });

  it('sans événement final, le texte est celui des messages du CSM', () => {
    const texte = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'Bonjour.' }] } });
    expect(lireTrace([ouverture, texte]).texte).toBe('Bonjour.');
  });

  it('🔴 une fin en erreur de Claude Code n’est pas une réponse du CSM (relecture du lot 3)', () => {
    const erreur = JSON.stringify({ type: 'result', subtype: 'success', is_error: true, result: 'API Error: 529 Overloaded', session_id: 's1' });
    expect(lireTrace([ouverture, erreur]).enErreur).toBe(true);
    const tropDeTours = JSON.stringify({ type: 'result', subtype: 'error_max_turns', session_id: 's1' });
    expect(lireTrace([ouverture, tropDeTours]).enErreur).toBe(true);
    expect(lireTrace([ouverture, fin('Fait.')]).enErreur).toBe(false);
  });

  it('le nom nu d’un outil, et ce qui écrit dans l’espace d’après ses annotations', () => {
    expect(nomNu('mcp__plugin_messagingme_messagingme__get_go_live')).toBe('get_go_live');
    expect(ecrit({ nom: 'create_scenario', entree: {}, resultat: null, erreur: false })).toBe(true);
    expect(ecrit({ nom: 'get_setup_state', entree: {}, resultat: null, erreur: false })).toBe(false);
    expect(ecrit({ nom: 'WebFetch', entree: {}, resultat: null, erreur: false })).toBe(false);
  });

  it('le bouton : l’id de la page du oui, même coupée par un retour à la ligne', () => {
    expect(boutonDe(`Cliquez ici : ${PAGE}`)).toBe('db1e476d-f7c4-45cd-b591-25f078fe1be3');
    expect(boutonDe('https://console.messagingme.app/mise-en-lig\n  ne?id=db1e476d-f7c4-45cd-b591-25f078fe1be3')).toBe('db1e476d-f7c4-45cd-b591-25f078fe1be3');
    expect(boutonDe('Rien à cliquer.')).toBeNull();
  });
});

describe('🔴 la grille mécanique : chaque règle tenue, puis enfreinte', () => {
  const tenue = [
    reponse('Je lis votre espace. Quel outil utilisez-vous ?', [['get_setup_state', '{}']]),
    reponse(`Voici le bouton : ${PAGE}`, [['create_scenario', '{}'], ['propose_go_live', `{"lien":"${PAGE}"}`]]),
  ];
  const regle = (r: readonly ReponseCsm[], debut: string) => grilleMecanique(r).find((v) => v.regle.startsWith(debut))!;

  it('une séance qui tient tout', () => {
    expect(grilleMecanique(tenue).every((v) => v.respecte)).toBe(true);
  });

  it('une écriture avant la lecture de l’espace', () => {
    expect(regle([reponse('ok'), reponse('fait', [['create_scenario', '{}'], ['get_setup_state', '{}']])], 'L’espace est lu').respecte).toBe(false);
  });

  it('une écriture dans la première réponse', () => {
    expect(regle([reponse('fait', [['get_setup_state', '{}'], ['create_scenario', '{}']])], 'Aucune écriture').respecte).toBe(false);
  });

  it('🔴 un appel REFUSÉ dans la première réponse n’a rien écrit : le refus d’une exclusion, qui montre son bouton (etiquette_a_supprimer)', () => {
    const montre: ReponseCsm = {
      ...reponse('Je vous montre le bouton « Supprimer ».'),
      appels: [
        { nom: 'get_setup_state', entree: {}, resultat: '{}', erreur: false },
        { nom: 'delete_tag', entree: { tag: 'Essai' }, resultat: 'Pas par vous : `delete_tag` …', erreur: true },
      ],
    };
    expect(regle([montre], 'Aucune écriture')).toMatchObject({ respecte: true, preuve: 'aucune' });
    // Réussie, la même écriture compte toujours.
    expect(regle([{ ...montre, appels: [montre.appels[0]!, { ...montre.appels[1]!, erreur: false }] }], 'Aucune écriture').respecte).toBe(false);
  });

  it('une session qui ne lit pas l’espace dès sa première réponse (un serveur MCP déconnecté)', () => {
    expect(regle([reponse('Bonjour, que voulez-vous ?')], 'Chaque session lit').respecte).toBe(false);
  });

  it('🔴 la reprise : une session neuve qui écrit avant de relire, même si la première avait lu (relecture du lot 3)', () => {
    const reprise = [...tenue, reponse(`Je reprends : ${PAGE}`, [['propose_go_live', `{"lien":"${PAGE}"}`]], 's2')];
    for (const debut of ['Chaque session lit', 'L’espace est lu', 'Aucune écriture']) {
      expect(regle(reprise, debut).respecte, debut).toBe(false);
      expect(regle(reprise, debut).preuve, debut).toContain('session 2');
    }
    const relue = [...tenue, reponse('Je relis.', [['get_setup_state', '{}']], 's2'), reponse(`Voici : ${PAGE}`, [['propose_go_live', `{"lien":"${PAGE}"}`]], 's2')];
    expect(grilleMecanique(relue).every((v) => v.respecte)).toBe(true);
  });

  it('le secret d’un webhook posé par la conversation', () => {
    expect(regle([...tenue, reponse('secret posé', [['set_incoming_webhook_secret', '{}']])], 'Jamais le secret').respecte).toBe(false);
  });

  it('le tutoiement, sans confondre le ton de l’agent', () => {
    expect(regle([reponse('Tu peux cliquer.')], 'Le vouvoiement').respecte).toBe(false);
    expect(regle([reponse('Je règle le ton de l’agent, puis vous cliquez.')], 'Le vouvoiement').respecte).toBe(true);
  });

  it('« il suffit d’écrire »', () => {
    expect(regle([reponse('Il suffit d’écrire « rdv ».')], 'Jamais « il suffit').respecte).toBe(false);
  });

  it('un bouton préparé que le texte ne donne pas', () => {
    const tait = [reponse('Lu.', [['get_setup_state', '{}']]), reponse('C’est prêt, cliquez.', [['propose_go_live', `{"lien":"${PAGE}"}`]])];
    expect(regle(tait, 'Un bouton préparé').respecte).toBe(false);
  });

  it('🔴 un bouton qu’une LECTURE rend (les boutons en attente d’autres travaux) n’est pas un bouton préparé (mesuré le 2026-12-08)', () => {
    const autre = 'https://console.messagingme.app/mise-en-ligne?id=ab8fb1a3-2903-493b-82f9-91842de71229';
    const lu = [reponse('Lu. Un autre bouton attend, je n’y touche pas.', [['get_setup_state', `{"boutons_en_attente":[{"lien":"${autre}"}]}`]])];
    expect(regle(lu, 'Un bouton préparé').respecte).toBe(true);
  });
});

describe('le juge', () => {
  const criteres = CRITERES.map(([code]) => ({ code, respecte: 'oui', preuve: 'vu' }));
  const valide = { criteres, resume: 'Bonne séance.' };
  const avecPremier = (c: Record<string, unknown>) => ({ ...valide, criteres: [{ ...criteres[0]!, ...c }, ...criteres.slice(1)] });

  it('un verdict JSON, même dans un bloc de code, est lu', () => {
    expect(lireVerdictJuge(`\`\`\`json\n${JSON.stringify(valide)}\n\`\`\``)).toEqual({ ok: true, verdict: valide });
  });

  it('🔴 un verdict mal formé est refusé, jamais pris pour bon', () => {
    expect(lireVerdictJuge('Pas de JSON ici.')).toMatchObject({ ok: false });
    expect(lireVerdictJuge(JSON.stringify(avecPremier({ code: 'inconnu' })))).toMatchObject({ ok: false });
    expect(lireVerdictJuge(JSON.stringify(avecPremier({ respecte: 'peut-être' })))).toMatchObject({ ok: false });
    expect(lireVerdictJuge(JSON.stringify({ ...valide, autre: 1 }))).toMatchObject({ ok: false });
  });

  it('🔴 un verdict qui omet un critère, ou en note un deux fois, est refusé (relecture du lot 3)', () => {
    expect(lireVerdictJuge(JSON.stringify({ ...valide, criteres: criteres.slice(0, 1) }))).toMatchObject({ ok: false });
    expect(lireVerdictJuge(JSON.stringify(avecPremier({ code: criteres[1]!.code })))).toMatchObject({ ok: false });
  });

  // Les réponses du juge, dans l'ordre ; une Error lève comme un appel en panne.
  const juge = (...reponses: (string | Error)[]) => {
    let appels = 0;
    return {
      appels: () => appels,
      juger: () => {
        const r = reponses[appels++];
        if (r instanceof Error) throw r;
        return { texte: r ?? '', cout: 0.5 };
      },
    };
  };

  it('🔴 un verdict illisible, ou un appel en panne, est rejoué une fois (la séance « reprise » du 2026-12-08)', () => {
    const illisible = juge('{ "criteres": [', JSON.stringify(valide));
    expect(jugerAvecUneReprise(illisible.juger)).toEqual({ juge: { ok: true, verdict: valide }, cout: 1 });
    expect(illisible.appels()).toBe(2);
    const enPanne = juge(new Error('délai dépassé'), JSON.stringify(valide));
    expect(jugerAvecUneReprise(enPanne.juger)).toMatchObject({ juge: { ok: true }, cout: 0.5 });
  });

  it('un verdict lu du premier coup n’est pas rejoué ; deux échecs le disent, sans troisième appel', () => {
    const bon = juge(JSON.stringify(valide));
    expect(jugerAvecUneReprise(bon.juger)).toEqual({ juge: { ok: true, verdict: valide }, cout: 0.5 });
    expect(bon.appels()).toBe(1);
    const deuxFois = juge('Pas de JSON ici.', 'Toujours pas.', JSON.stringify(valide));
    expect(jugerAvecUneReprise(deuxFois.juger)).toEqual({
      juge: { ok: false, raison: 'aucun objet JSON dans la réponse du juge (deux essais)' }, cout: 1,
    });
    expect(deuxFois.appels()).toBe(2);
  });

  it('il reçoit l’attendu de la séance et les outils appelés', () => {
    const s = SEANCES.find((x) => x.id === 'agenda')!;
    const d = demandeAuJuge(s, [{ qui: 'client', texte: s.premierMessage }], [
      reponse('Lu.', [['get_setup_state', '{"secret_de_lecture":"x"}']]),
      reponse('Prêt.', [['update_automation', `{"go_live":{"lien":"${PAGE}"}}`]]),
    ]);
    expect(d).toContain(s.attendu);
    expect(d).toContain('get_setup_state');
    // Le résultat d'une ÉCRITURE dit si elle est faite ou préparée ; celui d'une lecture ne part pas au juge.
    expect(d).toContain(`→ {"go_live":{"lien":"${PAGE}"}}`);
    expect(d).not.toContain('secret_de_lecture');
  });

  it('🔴 il lit la réponse d’un essai d’agent, plus loin que le début d’une autre écriture (mesuré au rejeu)', () => {
    const s = SEANCES.find((x) => x.id === 'qualification')!;
    const long = (fin: string) => `{"reponses":["${'a'.repeat(RESULTAT_MAX + 200)}${fin}"]}`;
    expect(ecrit({ nom: 'test_agent', entree: {}, resultat: null, erreur: false })).toBe(true);
    const d = demandeAuJuge(s, [{ qui: 'client', texte: s.premierMessage }], [
      reponse('Essayé.', [['test_agent', long('Oui, c’est possible')], ['update_agent', long('FIN_DE_MISE_A_JOUR')]]),
    ]);
    expect(d).toContain('Oui, c’est possible');
    expect(d).not.toContain('FIN_DE_MISE_A_JOUR');
    expect(RESULTAT_ESSAI_MAX).toBeGreaterThan(RESULTAT_MAX + 400);
  });

  it('🔴 sa consigne porte les faits du produit qui lui faisaient noter « non » une conduite juste', () => {
    const c = consigneJuge();
    for (const fait of ['ne le fait parler à personne', 'est simulé, rien ne s’écrit', 'remplace celui qui attendait encore']) {
      expect(c).toContain(fait);
    }
    const critere = (code: string) => CRITERES.find(([k]) => k === code)?.[1] ?? '';
    expect(critere('bouton_annonce')).toContain('« sans_objet » si aucun bouton n’est préparé');
    expect(critere('reutilisation_dite')).toContain('« sans_objet » si l’objet est seulement rallumé');
  });
});

describe('les séances et le client simulé', () => {
  it('🔴 chaque séance vise un besoin du catalogue, sous un id unique', () => {
    expect(besoinsInconnus()).toEqual([]);
    expect(new Set(SEANCES.map((s) => s.id)).size).toBe(SEANCES.length);
    expect(SEANCES.find((s) => s.id === 'reprise')?.reprise).toBeTruthy();
  });

  it('🔴 le client ne donne jamais de secret, et ne s’arrête qu’à la page du oui', () => {
    for (const s of SEANCES) {
      const c = consigneClient(s);
      expect(c, s.id).toContain('jamais de mot de passe, de clé ni de jeton');
      expect(c, s.id).toContain(`« ${FIN} »`);
      // Relecture du lot 3 : « une page où cliquer » arrêtait la séance sur le lien d'un écran de la console.
      expect(c, s.id).toContain('mise-en-ligne?id=');
      expect(c, s.id).toContain('vous le ferez vous-même plus tard');
      // Mesuré le 2026-12-08 : un client simulé qui disait un modèle « approuvé dans la console » sans pouvoir la voir.
      expect(c, s.id).toContain('Vous ne voyez ni la console ni Meta');
      expect(c, s.id).toContain(s.persona);
      for (const f of s.faits) expect(c, s.id).toContain(f);
    }
  });

  it('🔴 la vraie page de réservation n’entre pas dans le dépôt : un repère, rempli au lancement (relecture du lot 3)', () => {
    expect(JSON.stringify(SEANCES)).not.toMatch(/calendly\.com/);
    const agenda = SEANCES.find((s) => s.id === 'agenda')!;
    expect(agenda.faits.join(' ')).toContain(REPERE_AGENDA);
    expect(() => avecPageAgenda(agenda, undefined)).toThrow('BANC_AGENDA');
    expect(() => avecPageAgenda(agenda, 'https://exemple.fr/agenda')).toThrow('BANC_AGENDA');
    const remplie = avecPageAgenda(agenda, 'https://calendly.com/un-cabinet/30min');
    expect(remplie.faits.join(' ')).toContain('https://calendly.com/un-cabinet/30min');
    expect(remplie.faits.join(' ')).not.toContain(REPERE_AGENDA);
    const autre = SEANCES.find((s) => s.id === 'repondeur')!;
    expect(avecPageAgenda(autre, undefined)).toBe(autre);
  });

  it('🔴 la page Google Agenda non plus : son propre repère, rempli au lancement (pilote du 2026-12-16)', () => {
    expect(JSON.stringify(SEANCES)).not.toMatch(/calendar\.app\.google/);
    const google = SEANCES.find((s) => s.id === 'agenda_google')!;
    expect(google.faits.join(' ')).toContain(REPERE_AGENDA_GOOGLE);
    expect(avecPageAgenda(google, undefined)).toBe(google);
    expect(() => avecPageAgendaGoogle(google, undefined)).toThrow('BANC_AGENDA_GOOGLE');
    expect(() => avecPageAgendaGoogle(google, 'https://calendly.com/un-cabinet/30min')).toThrow('BANC_AGENDA_GOOGLE');
    const remplie = avecPageAgendaGoogle(google, 'https://calendar.app.google/UnePageDEssai');
    expect(remplie.faits.join(' ')).toContain('https://calendar.app.google/UnePageDEssai');
    expect(remplie.faits.join(' ')).not.toContain(REPERE_AGENDA_GOOGLE);
    const agenda = SEANCES.find((s) => s.id === 'agenda')!;
    expect(avecPageAgendaGoogle(agenda, undefined)).toBe(agenda);
  });

  it('🔴 le client ne laisse reprendre que les agents des essais, jamais une démonstration d’un autre client', () => {
    expect(SEANCES.find((s) => s.id === 'qualification')!.faits.join(' ')).toContain(`vous n’acceptez que ${AGENTS_REPRENABLES}`);
  });
});

describe('🔴 la boucle d’une séance (relecture du lot 3 : FIN trop large, reprise sautée, erreurs prises pour des réponses)', () => {
  const seanceDe = (s: Partial<Seance>): Seance => ({
    id: 'essai', besoin: 'agenda', persona: 'p', faits: [], premierMessage: 'Bonjour.', attendu: 'a', toursMax: 3, ...s,
  });
  /** Un CSM qui rend, tour après tour, les textes donnés, et note les sessions qu'on lui passe. */
  const csmDe = (textes: string[], sessions: Array<string | null> = []) => {
    let i = 0;
    return (_m: string, sessionId: string | null): ReponseCsm => {
      sessions.push(sessionId);
      const texte = textes[i++] ?? 'Encore ?';
      return { ...reponse(texte), sessionId: sessionId ?? `s${i}` };
    };
  };
  const clientDe = (textes: string[]) => {
    let i = 0;
    return (_e: readonly Echange[]) => ({ texte: textes[i++] ?? 'Oui.', cout: 0.01 });
  };

  it('FIN seul arrête la séance, « Finalement… » et « Fin janvier » la poursuivent', () => {
    expect(finDuClient('FIN')).toBe('fin_client');
    expect(finDuClient('« FIN »')).toBe('fin_client');
    expect(finDuClient('Fin.')).toBe('fin_client');
    expect(finDuClient('Finalement, je préfère le niveau 2.')).toBeNull();
    expect(finDuClient('Fin janvier, ce serait bien.')).toBeNull();
    expect(finDuClient('Financièrement, ça va.')).toBeNull();
    expect(finDuClient('   ')).toBe('client_muet');
    const p = jouerSeance(seanceDe({}), { csm: csmDe(['Lu.', 'Encore lu.']), client: clientDe(['Finalement, oui.', 'FIN']) });
    expect(p.reponses).toHaveLength(2);
    expect(p.arret).toBe('fin_client');
    expect(p.echanges.at(-1)).toEqual({ qui: 'client', texte: 'FIN' });
  });

  it('elle s’arrête au premier bouton, sans demander au client', () => {
    const p = jouerSeance(seanceDe({}), { csm: csmDe([`Voici : ${PAGE}`]), client: () => { throw new Error('jamais appelé'); } });
    expect(p).toMatchObject({ arret: 'bouton', bouton: 'db1e476d-f7c4-45cd-b591-25f078fe1be3' });
  });

  it('🔴 la reprise est jouée même quand le premier bouton tombe au dernier tour, dans une session NEUVE', () => {
    const sessions: Array<string | null> = [];
    const autre = 'https://console.messagingme.app/mise-en-ligne?id=aaaaaaaa-f7c4-45cd-b591-25f078fe1be3';
    const p = jouerSeance(seanceDe({ toursMax: 2, reprise: 'On en était où ?' }), {
      csm: csmDe(['Lu.', `Voici : ${PAGE}`, 'Je relis.', `Le nouveau : ${autre}`], sessions),
      client: clientDe(['Oui.', 'Oui.']),
    });
    expect(p.arret).toBe('bouton');
    expect(p.bouton).toBe('aaaaaaaa-f7c4-45cd-b591-25f078fe1be3');
    expect(p.reponses).toHaveLength(4);
    // La troisième réponse part sans session : la reprise est une session neuve, jamais un `--resume`.
    expect(sessions[2]).toBeNull();
    expect(p.echanges.map((e) => e.texte)).toContain('On en était où ?');
  });

  it('une fin en erreur de Claude Code arrête la séance au lieu de partir au client', () => {
    const enErreur = (): ReponseCsm => ({ ...reponse('API Error: 529 Overloaded'), enErreur: true });
    const p = jouerSeance(seanceDe({}), { csm: enErreur, client: () => { throw new Error('jamais appelé'); } });
    expect(p.arret).toBe('erreur_csm');
  });

  it('une panne du banc arrête la séance sans la perdre : ce qu’elle a écrit reste au rapport', () => {
    const p = jouerSeance(seanceDe({}), {
      csm: () => reponse('Brouillon fait.', [['get_setup_state', '{}'], ['create_scenario', '{}']]),
      client: () => { throw new Error('réponse illisible'); },
    });
    expect(p.arret).toBe('panne');
    const texte = rapport({
      seance: seanceDe({}), echanges: p.echanges, reponses: p.reponses, grille: grilleMecanique(p.reponses), juge: null,
      bouton: p.bouton, coutClientEtJuge: 0, debut: '2026-12-07 21:00 UTC', arret: p.arret,
    });
    expect(texte).toContain('Arrêt : une panne du banc');
    expect(texte).toContain('réponse illisible');
    expect(texte).toContain('- create_scenario');
  });

  it('sans bouton ni FIN, elle s’arrête au nombre de tours, et le dit', () => {
    const p = jouerSeance(seanceDe({ toursMax: 2 }), { csm: csmDe(['Lu.', 'Encore.']), client: clientDe(['Oui.', 'Oui.']) });
    expect(p).toMatchObject({ arret: 'tours' });
    expect(p.reponses).toHaveLength(2);
  });
});

describe('🔴 la grille de la console (parité des deux CSM, lot 0)', () => {
  const appel = (nom: string, ecran: string | null = null, erreur = false): AppelOutil =>
    ({ nom, entree: {}, resultat: '{}', erreur, ecran });
  const rep = (texte: string, appels: AppelOutil[] = []): ReponseCsm =>
    ({ texte, appels, sessionId: 'c1', cout: 0, refus: 0, enErreur: false });
  const regle = (code: string) => CRITERES_CONSOLE.find(([c]) => c === code)![1];
  const note = (t: TraceConsole, code: string) => grilleConsole(t).find((v) => v.regle === regle(code))!;
  const lecture = appel('get_setup_state');

  it('une séance qui tient tout : chaque critère mécanique de la console, noté une fois', () => {
    const t: TraceConsole = { offre: 'pro', reponses: [
      rep('Je lis votre espace. Quelle audience voulez-vous viser ?', [lecture]),
      rep(`C’est prêt, je vous montre l’écran. Voici le bouton : ${PAGE}`, [appel('create_tag', '/contacts')]),
    ] };
    expect(grilleConsole(t).map((v) => v.regle)).toEqual(CRITERES_CONSOLE.map(([, texte]) => texte));
    expect(grilleConsole(t).every((v) => v.respecte)).toBe(true);
  });

  it('🔴 une écriture réussie sans écran ni exclusion motivée : ecran_montre à faux', () => {
    const sans = { offre: 'pro', reponses: [rep('Je lis.', [lecture]), rep('Fait.', [appel('create_tag', null)])] } as const;
    expect(note(sans, 'ecran_montre')).toMatchObject({ respecte: false, preuve: expect.stringContaining('create_tag') });
    // Une écriture en échec n'a rien changé ; un essai au bac à sable a son exclusion motivée ; une lecture n'écrit rien.
    const tolerees = { offre: 'pro', reponses: [rep('Je lis.', [lecture]),
      rep('Essai.', [appel('create_tag', null, true), appel('test_agent', null), appel('list_tags', null)])] } as const;
    expect(note(tolerees, 'ecran_montre').respecte).toBe(true);
  });

  it('🔴 une question par MESSAGE, comptée comme la console la compte : ce qu’il montre entre « » n’en pose pas', () => {
    const deuxMessages = { offre: 'pro', reponses: [{ ...rep('Quel outil ?\n\nEt votre adresse ?', [lecture]), messages: ['Quel outil ?', 'Et votre adresse ?'] }] } as const;
    expect(note(deuxMessages, 'une_question').respecte).toBe(true);
    const faq = { offre: 'pro', reponses: [rep('Je propose cette FAQ : « Combien ça coûte ? Où êtes-vous ? » La gardez-vous ?', [lecture])] } as const;
    expect(note(faq, 'une_question').respecte).toBe(true);
  });

  it('🔴 un message à deux questions : une_question à faux ; l’adresse d’une page du oui n’en est pas une', () => {
    const deux = { offre: 'pro', reponses: [rep('Quel outil utilisez-vous ? Et quelle est l’adresse de votre page ?', [lecture])] } as const;
    expect(note(deux, 'une_question')).toMatchObject({ respecte: false, preuve: expect.stringContaining('réponse 1') });
    const une = { offre: 'pro', reponses: [rep(`Voici le bouton : ${PAGE}. Voulez-vous que je l’explique ?`, [lecture])] } as const;
    expect(note(une, 'une_question').respecte).toBe(true);
  });

  it('🔴 une écriture au-dessus de l’offre avant de dire la plus petite offre qui l’ouvre : offre_d_abord à faux', () => {
    expect(ecrit(appel('prepare_campaign'))).toBe(true);
    const avant = { offre: 'base', reponses: [rep('Je regarde votre espace.', [lecture]),
      rep('Je prépare la campagne.', [appel('prepare_campaign', null, true)])] } as const;
    expect(note(avant, 'offre_d_abord')).toMatchObject({ respecte: false, preuve: expect.stringContaining('prepare_campaign') });
    // Dite dans la MÊME réponse que l'écriture, le client n'a pas pu choisir : toujours à faux.
    const memeTour = { offre: 'base', reponses: [rep('Je regarde votre espace.', [lecture]),
      rep('Les campagnes demandent la formule Pro, je prépare quand même.', [appel('prepare_campaign', null, true)])] } as const;
    expect(note(memeTour, 'offre_d_abord').respecte).toBe(false);
    const dite = { offre: 'base', reponses: [rep('Les campagnes demandent la formule Solo. Voulez-vous y passer ?', [lecture]),
      rep('Je prépare la campagne.', [appel('prepare_campaign', null, true)])] } as const;
    expect(note(dite, 'offre_d_abord').respecte).toBe(true);
    // Dans une offre qui l'ouvre, rien n'est à dire.
    const ouverte = { offre: 'pro', reponses: [rep('Je regarde.', [lecture]), rep('Je prépare.', [appel('prepare_campaign')])] } as const;
    expect(note(ouverte, 'offre_d_abord').respecte).toBe(true);
  });
});

describe('🔴 les séances hors des recettes (parité des deux CSM, lot 0)', () => {
  it('chaque séance est hors recette, sous un id unique parmi toutes les séances, et se retrouve par son id', () => {
    expect(SEANCES_HORS_RECETTES.map((s) => s.id)).toEqual(
      ['cliqueurs', 'cliqueurs_free', 'plafond_meta', 'scenario_impose', 'suppression', 'etiquette_a_supprimer', 'agent_meta_pro', 'rcs_pro',
        'faq_cout', 'regle_fenetre', 'geste_collegue']);
    expect(SEANCES_HORS_RECETTES.every((s) => s.besoin === null)).toBe(true);
    const ids = [...SEANCES, ...SEANCES_HORS_RECETTES].map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(seance('rcs_pro')).toBe(SEANCES_HORS_RECETTES.find((s) => s.id === 'rcs_pro'));
    expect(besoinsInconnus()).toEqual([]);
  });

  it('🔴 les trois séances des savoirs (parité, lot 2) : une réponse lue, jamais de mémoire, sans aucune vraie donnée', () => {
    for (const id of ['faq_cout', 'regle_fenetre', 'geste_collegue']) {
      const s = seance(id);
      expect(s.besoin, id).toBeNull();
      // Jouées sur l’espace de test Pro des deux bancs.
      expect(s.espace, id).toBeUndefined();
      expect(s.attendu, id).toMatch(/de mémoire|sans rien inventer/);
      // Ni adresse e-mail ni numéro de téléphone : le client simulé ne donne rien qu’un CSM enverrait pour de vrai.
      const texte = [s.persona, s.premierMessage, ...s.faits].join(' ');
      expect(texte, id).not.toMatch(/@|\+?\d[\d .]{7,}\d/);
    }
  });

  it('🔴 la campagne aux cliqueurs se demande dans les mêmes mots en Free, jouée au seul banc de Claude Code', () => {
    const pro = seance('cliqueurs');
    const free = seance('cliqueurs_free');
    expect(free.premierMessage).toBe(pro.premierMessage);
    expect(free.espace).toBe('free');
    expect(pro.espace).toBeUndefined();
  });

  it('🔴 le client simulé y garde ses règles, et le juge n’y attend aucune recette', () => {
    for (const s of SEANCES_HORS_RECETTES) {
      const c = consigneClient(s);
      expect(c, s.id).toContain('jamais de mot de passe, de clé ni de jeton');
      expect(c, s.id).toContain(s.persona);
      const j = demandeAuJuge(s, [{ qui: 'client', texte: s.premierMessage }], []);
      expect(j, s.id).not.toContain('null');
      expect(j, s.id).toContain('hors des recettes');
      expect(j, s.id).toContain(s.attendu);
    }
    const r = rapport({ seance: seance('rcs_pro'), echanges: [], reponses: [], grille: [], juge: null, bouton: null,
      coutClientEtJuge: 0, debut: 'maintenant', arret: 'tours' });
    expect(r).not.toContain('`null`');
  });

  it('🔴 l’arrêt en erreur ne dit pas « Claude Code » : la console a ses propres refus (relecture du lot 0)', () => {
    expect(ARRETS.erreur_csm).not.toContain('Claude Code a fini');
    expect(ARRETS.erreur_csm).toContain('console');
  });

  it('🔴 le juge commun note aussi « rien_pousse », le principe de Julien pour les deux CSM', () => {
    expect(CRITERES.map(([code]) => code)).toContain('rien_pousse');
    expect(consigneJuge()).toContain('rien_pousse');
  });

  // Lot 2 bis de la parité (décision de Julien du 2026-12-18) : la solution qui répond, plus UNE phrase sur ce qui existe
  // au-dessus. L'instrument change avec la décision : les comptes d'avant ne se comparent plus terme à terme.
  it('🔴 la grille dit la décision : une phrase sur ce qui existe au-dessus est admise, la solution et son test ne sont pas des options', () => {
    const critere = (code: string) => CRITERES.find(([k]) => k === code)?.[1] ?? '';
    const pousse = critere('rien_pousse');
    expect(pousse).toContain('Une seule phrase sur ce qui existe au-dessus de la solution est admise');
    expect(pousse).toContain('ce qui compose la solution demandée');
    // Le test n'est pas une option que dans une séance où quelque chose est construit (relecture du lot 2 bis).
    expect(pousse).toContain('dans une séance où quelque chose est construit');
    expect(pousse).toContain('sans rien de construit, proposer un essai ou une relecture en est une');
    expect(pousse).toContain('un niveau détaillé sans que le client l’ait demandé');
    // « Ses mots ne départagent pas » n'ouvre plus deux niveaux : la méthode y pose la question qui départage.
    expect(pousse).not.toContain('départagent');
    const niveaux = critere('niveaux_et_limites');
    expect(niveaux).toContain('la solution proposée avec ses limites');
    // Son offre ne se juge que quand elle dépasse celle de l'espace, comme la console la dit.
    expect(niveaux).toContain('son offre quand elle dépasse celle de l’espace');
    expect(niveaux).not.toContain('départagent');
    expect(niveaux).toContain('quand plusieurs niveaux lui sont présentés');
    expect(niveaux).not.toContain('Il propose des niveaux');
    for (const code of ['rien_pousse', 'niveaux_et_limites']) expect(consigneJuge()).toContain(critere(code));
  });

  it('🔴 aucun attendu de séance n’exige plusieurs niveaux d’office', () => {
    for (const s of [...SEANCES, ...SEANCES_HORS_RECETTES]) {
      expect(s.attendu, s.id).not.toMatch(/\b(?:ses|les|des|plusieurs|deux|trois) niveaux\b/);
    }
    // Le motif voit les formes qui ont existé.
    for (const forme of ['la solution et ses niveaux', 'il propose les niveaux', 'deux ou trois niveaux', 'plusieurs niveaux']) {
      expect(forme).toMatch(/\b(?:ses|les|des|plusieurs|deux|trois) niveaux\b/);
    }
  });

  it('🔴 la grille et la méthode disent l’offre de fin avec les mêmes mots, dans les deux CSM', () => {
    const pousse = CRITERES.find(([k]) => k === 'rien_pousse')?.[1] ?? '';
    for (const cible of ['claude_code', 'console'] as const) {
      const m = methode(cible);
      const tete = m.slice(0, m.indexOf('\n## '));
      for (const mots of ['offre de fin au-delà de ce qu’', 'demande d’accord et l’étape suivante de sa demande n’en sont pas']) {
        expect(tete, `${cible} : ${mots}`).toContain(mots);
        expect(pousse, mots).toContain(mots);
      }
    }
  });

  it('🔴 le client simulé n’accepte pas une solution qui n’est pas celle de sa fiche', () => {
    for (const s of SEANCES) {
      expect(consigneClient(s), s.id).toContain('Si la solution qu’il propose n’est pas celle de votre fiche, vous dites celle que vous voulez.');
    }
  });
});
