/**
 * `npm run csm:banc -- <séance|toutes> [--console] [--rapports <dossier>] [--sans-juge]` : rejoue une séance du banc du CSM (lot 3, plan
 * `docs/superpowers/plans/2026-12-07-csm-lot3-banc.md`). Le CSM est Claude Code non interactif, tel qu'un client le
 * reçoit : la configuration vierge de l'essai C1 (`BANC_CONFIG`, `C:\essai-csm-vierge-config` par défaut, connectée au
 * compte et à la SANDBOX), le dossier `BANC_DOSSIER` (`C:\essai-csm-vierge`) où la compétence `accompagner` est réécrite
 * depuis `src/csm/` avant la séance, le mode automatique. Le client et le juge sont deux autres Claude Code, sans outil,
 * sans serveur MCP ni compétence, dans un dossier neutre HORS du profil (`BANC_NEUTRE`) : sous `C:\Users\julie`, ils
 * chargeaient le `CLAUDE.md` du poste. La séance « agenda » lit sa page de réservation dans `BANC_AGENDA`, « agenda_google » dans `BANC_AGENDA_GOOGLE` (une vraie
 * page Calendly, jamais écrite dans le dépôt, qui est public). Les séances, la boucle et la grille vivent dans
 * `src/csm/banc.ts`.
 * 🔴 Les plugins synchronisés depuis le compte claude.ai (brand-voice, marketing...) se chargent même dans une
 * configuration vierge, Granola connecté : chaque appel les coupe (`--settings`, `enabledPlugins`), mesuré le 2026-12-07.
 * 🔴 La mémoire automatique de Claude Code (un dossier par dossier de travail, dans la configuration) passait d'une
 * séance à l'autre : au rejeu du 2026-12-07, le CSM de la séance « repondeur » reprenait les choix de la séance
 * « qualification ». Coupée (`autoMemoryEnabled`) : chaque séance part d'un client neuf, et une reprise ne retrouve
 * l'état que dans l'espace.
 * 🔴 Le banc tourne sans personne sur un espace qui a de vrais contacts : les deux outils qui écrivent à un contact
 * sans clic (`send_message`, `reply_in_open_window`) sont refusés au CSM (`permissions.deny`).
 * 🔴 Le banc ne clique jamais une page du oui : la séance s'arrête au premier bouton rendu.
 *
 * `--console` (parité des deux CSM, lot 0, plan `docs/superpowers/plans/2026-12-16-parite-des-deux-csm-lots-0-1.md`) : le CSM
 * est celui de la console DÉPLOYÉE. Chaque tour part par ssh dans le conteneur des workers (`scripts/csm/tour-console.cjs`),
 * qui le joue par les vraies routes de la séance sur l'espace de test Pro dédié ; le client, le juge et les grilles sont les
 * mêmes, plus la grille de la console. Il lit `BANC_CONSOLE_ESPACE`, `BANC_CONSOLE_ADMIN`, `BANC_CONSOLE_SAUT` (le bastion),
 * `BANC_CONSOLE_HOTE` (la machine des workers) et `BANC_CONSOLE_CLE` (la clé ssh, `~/.ssh/id_ed25519` par défaut) ; la
 * recette, avec leurs valeurs, vit dans `docs/prive/` (le dépôt est public). `BANC_ESPACE=free` joue la séance en Free, au
 * seul banc de Claude Code (`BANC_CONFIG` relié à l'espace de test en Free).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { z } from 'zod';
import {
  avecPageAgenda, avecPageAgendaGoogle, consigneClient, consigneJuge, demandeAuClient, demandeAuJuge, grilleConsole, grilleMecanique, jouerSeance,
  jugerAvecUneReprise, lireTrace, rapport, seancesAJouer, type OuEstLeCsm, type ReponseCsm, type Seance,
} from '../../src/csm/banc';
import { lireSortieDuTour, reponseDuTour, type TourConsole } from '../../src/csm/console/banc-console';
import type { Offre } from '../../src/offres/offres';
import { fichiersDuCsm, refusDeLaCible } from './consigne';

const DOSSIER = process.env.BANC_DOSSIER ?? 'C:\\essai-csm-vierge';
const CONFIG = process.env.BANC_CONFIG ?? 'C:\\essai-csm-vierge-config';
const NEUTRE = process.env.BANC_NEUTRE ?? 'C:\\essai-csm-vierge-neutre';
/** Le préfixe des outils du serveur MCP du plugin, tel que Claude Code les nomme. */
const OUTIL_DU_PLUGIN = 'mcp__plugin_messagingme_messagingme__';
/** Les réglages de chaque appel : les plugins synchronisés depuis le compte coupés (un client ne les a pas), la
 * mémoire automatique, qui ferait d'une séance la suite de la précédente, et les envois directs à un contact. */
const REGLAGES_DE_SEANCE = {
  enabledPlugins: {
    'brand-voice@synced': false, 'marketing@synced': false, 'cowork-plugin-management@synced': false, 'postiz@synced': false,
  },
  autoMemoryEnabled: false,
  permissions: { deny: ['send_message', 'reply_in_open_window'].map((o) => `${OUTIL_DU_PLUGIN}${o}`) },
};
/** Le temps laissé à une réponse du CSM, outils compris. */
const DELAI_CSM_MS = 15 * 60_000;
const DELAI_AUTRE_MS = 4 * 60_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Le banc de la console : l'espace de test, son administrateur, et le chemin jusqu'au conteneur des workers. */
const CONSOLE = {
  espace: process.env.BANC_CONSOLE_ESPACE ?? '',
  admin: process.env.BANC_CONSOLE_ADMIN ?? '',
  saut: process.env.BANC_CONSOLE_SAUT ?? '',
  hote: process.env.BANC_CONSOLE_HOTE ?? '',
  cle: process.env.BANC_CONSOLE_CLE ?? join(homedir(), '.ssh', 'id_ed25519'),
};
const SCRIPT_DU_TOUR = resolve(dirname(fileURLToPath(import.meta.url)), 'tour-console.cjs');

interface Lancement { sortie: string; erreur: string; code: number | null; panne: string | null }

/** Lance Claude Code, le message sur l'entrée standard (aucun texte libre sur la ligne de commande). */
function claude(args: readonly string[], entree: string, cwd: string, delai: number): Lancement {
  const r = spawnSync('claude', [...args], {
    cwd, input: entree, encoding: 'utf8', timeout: delai, maxBuffer: 64 * 1024 * 1024, shell: process.platform === 'win32',
    env: { ...process.env, CLAUDE_CONFIG_DIR: CONFIG, ENABLE_CLAUDEAI_MCP_SERVERS: 'false' },
  });
  // Un délai dépassé ou un signal : sous Windows seul l'interpréteur de commandes est tué, la session peut encore écrire.
  const panne = r.error ? r.error.message : r.signal ? `signal ${r.signal}` : null;
  return { sortie: r.stdout ?? '', erreur: r.stderr ?? '', code: r.status, panne };
}

/** Le dossier de la séance : les réglages et les consignes, en fichiers (jamais sur la ligne de commande). */
function preparer(s: Seance, ou: OuEstLeCsm): { dossier: string; reglages: string; consigneClient: string; consigneJuge: string } {
  const dossier = mkdtempSync(join(tmpdir(), `banc-${s.id}-`));
  const reglages = join(dossier, 'reglages.json');
  writeFileSync(reglages, JSON.stringify(REGLAGES_DE_SEANCE));
  const cClient = join(dossier, 'client.txt');
  writeFileSync(cClient, consigneClient(s, ou));
  const cJuge = join(dossier, 'juge.txt');
  writeFileSync(cJuge, consigneJuge(ou));
  if (!existsSync(NEUTRE)) mkdirSync(NEUTRE, { recursive: true });
  return { dossier, reglages, consigneClient: cClient, consigneJuge: cJuge };
}

/** Réécrit la compétence `accompagner` du dossier de la séance depuis `src/csm/` (celle qu'on éprouve). */
function ecrireCompetence(): number {
  const cible = join(DOSSIER, '.claude', 'skills', 'accompagner');
  const refus = refusDeLaCible(cible);
  if (refus !== null) throw new Error(refus);
  const fichiers = fichiersDuCsm();
  for (const f of fichiers) {
    const chemin = resolve(cible, f.chemin);
    if (!existsSync(dirname(chemin))) mkdirSync(dirname(chemin), { recursive: true });
    writeFileSync(chemin, f.contenu);
  }
  return fichiers.length;
}

/** Une réponse du CSM : une nouvelle session sans `sessionId`, sinon la suite de la même. */
function repondreCsm(message: string, sessionId: string | null, reglages: string): ReponseCsm {
  // L'identifiant vient de la sortie de Claude Code et passe sur une ligne de commande concaténée (`shell`) : un UUID, ou rien.
  if (sessionId !== null && !UUID.test(sessionId)) throw new Error(`identifiant de session illisible : ${sessionId.slice(0, 60)}`);
  const r = claude([
    '-p', '--output-format', 'stream-json', '--verbose', '--permission-mode', 'auto', '--max-turns', '60',
    '--settings', reglages, ...(sessionId ? ['--resume', sessionId] : []),
  ], message, DOSSIER, DELAI_CSM_MS);
  const lue = lireTrace(r.sortie.split('\n'));
  if (r.panne !== null) return { ...lue, texte: `[réponse interrompue : ${r.panne}]`, enErreur: true };
  if (lue.texte === '' && lue.appels.length === 0) throw new Error(`le CSM n'a rien répondu (code ${r.code}) : ${r.erreur.slice(0, 500)}`);
  return lue;
}

const SORTIE_JSON = z.object({ result: z.string().optional(), total_cost_usd: z.number().optional() });

/** Une réponse de Claude Code sans outil (le client ou le juge), et son coût. */
function sansOutil(consigne: string, demande: string, reglages: string): { texte: string; cout: number } {
  const r = claude([
    '-p', '--output-format', 'json', '--model', 'sonnet', '--tools', '""', '--strict-mcp-config', '--disable-slash-commands',
    '--no-session-persistence', '--system-prompt-file', consigne, '--settings', reglages,
  ], demande, NEUTRE, DELAI_AUTRE_MS);
  if (r.panne !== null) throw new Error(`réponse interrompue : ${r.panne}`);
  let brut: unknown;
  try { brut = JSON.parse(r.sortie); } catch { throw new Error(`réponse illisible (code ${r.code}) : ${(r.sortie || r.erreur).slice(0, 500)}`); }
  const lu = SORTIE_JSON.safeParse(brut);
  if (!lu.success) throw new Error(`réponse de forme inattendue (code ${r.code})`);
  return { texte: (lu.data.result ?? '').trim(), cout: lu.data.total_cost_usd ?? 0 };
}

/**
 * Ce que les tours d'une séance de la console ont appris : la séance en cours, l'offre de l'espace (pour la grille de la
 * console), les accords donnés au nom du client simulé, et le refus de la garde qui arrête tout le lancement.
 */
interface VuDeLaConsole {
  seanceId: string | null;
  offre: Offre | null;
  accords: TourConsole['accords'];
  refus: string | null;
}

/**
 * Un tour du CSM de la console : le script de tour, envoyé par ssh au conteneur des workers, son entrée en base64url sur la
 * ligne de commande (aucun texte libre n'y passe). Une sortie illisible est une panne, que la boucle rapporte.
 * 🔴 La coupure de la séance « reprise » (la boucle repasse une session vide) rouvre la MÊME séance : un client qui revient
 * au panneau retrouve la sienne, fil compris (`ouvrirOuReprendre`) ; seule la première réponse en ouvre une neuve.
 */
function tourConsole(message: string, sessionId: string | null, vu: VuDeLaConsole): ReponseCsm {
  const seanceId = sessionId ?? vu.seanceId;
  if (seanceId !== null && !UUID.test(seanceId)) throw new Error(`identifiant de séance illisible : ${seanceId.slice(0, 60)}`);
  const entree = Buffer.from(JSON.stringify({ espace: CONSOLE.espace, admin: CONSOLE.admin, seanceId, message })).toString('base64url');
  const r = spawnSync('ssh', ['-o', 'BatchMode=yes', '-i', CONSOLE.cle, '-J', CONSOLE.saut, CONSOLE.hote,
    `docker exec -i -w /app mba-worker node - ${entree}`], {
    input: readFileSync(SCRIPT_DU_TOUR, 'utf8'), encoding: 'utf8', timeout: DELAI_CSM_MS, maxBuffer: 64 * 1024 * 1024,
  });
  if (r.error) throw new Error(`tour de la console en panne : ${r.error.message}`);
  let tour: ReturnType<typeof lireSortieDuTour>;
  try {
    tour = lireSortieDuTour(r.stdout ?? '');
  } catch (err) {
    throw new Error(`${err instanceof Error ? err.message : String(err)} (ssh, code ${r.status} : ${(r.stderr ?? '').slice(0, 300)})`);
  }
  // Refusé avant toute séance (la garde, l'ouverture) : le lancement entier s'arrête, aucune séance suivante ne jouerait.
  if (tour.seanceId === null && tour.erreur !== null && vu.seanceId === null) vu.refus = tour.erreur;
  vu.seanceId = tour.seanceId ?? vu.seanceId;
  vu.offre ??= tour.offre;
  vu.accords.push(...tour.accords);
  return reponseDuTour(tour);
}

/** Les accords que le banc a donnés au nom du client, en fin de rapport : l'outil, la raison, la destination. */
function accordsEnMarkdown(accords: TourConsole['accords']): string {
  if (accords.length === 0) return '';
  const lignes = accords.map((a) => `- ${a.outil} (${a.raison ?? 'raison inconnue'})${a.destination ? ` vers ${a.destination}` : ''}`);
  return ['', '## Les accords donnés au nom du client simulé', '', ...lignes, ''].join('\n');
}

/** Joue une séance, écrit son rapport, et rend sa ligne du bilan ; `arreter` quand la garde a refusé l'espace. */
function jouer(s: Seance, ou: OuEstLeCsm, rapports: string, juger: boolean): { ligne: string; arreter: boolean } {
  const debut = `${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`;
  const p = preparer(s, ou);
  const vu: VuDeLaConsole = { seanceId: null, offre: null, accords: [], refus: null };
  try {
    const partie = jouerSeance(s, {
      csm: ou === 'console'
        ? (message, seanceId) => tourConsole(message, seanceId, vu)
        : (message, sessionId) => repondreCsm(message, sessionId, p.reglages),
      client: (echanges) => sansOutil(p.consigneClient, demandeAuClient(echanges), p.reglages),
      journal: (ligne) => console.log(ligne),
    });
    const grille = [
      ...grilleMecanique(partie.reponses),
      ...(ou === 'console' ? grilleConsole({ offre: vu.offre ?? 'pro', reponses: partie.reponses }) : []),
    ];
    let coutTotal = partie.cout;
    let juge: ReturnType<typeof jugerAvecUneReprise>['juge'] | null = null;
    if (juger && vu.refus === null) {
      const j = jugerAvecUneReprise(() => sansOutil(p.consigneJuge, demandeAuJuge(s, partie.echanges, partie.reponses), p.reglages));
      coutTotal += j.cout;
      juge = j.juge;
    }
    if (!existsSync(rapports)) mkdirSync(rapports, { recursive: true });
    const fichier = join(rapports, `${debut.replace(' UTC', '').replace(/[: ]/g, '-')}-${ou === 'console' ? 'console-' : ''}${s.id}.md`);
    writeFileSync(fichier, rapport({
      seance: s, echanges: partie.echanges, reponses: partie.reponses, grille, juge, bouton: partie.bouton,
      coutClientEtJuge: coutTotal, debut, arret: partie.arret,
    }) + accordsEnMarkdown(vu.accords));
    const echecs = grille.filter((v) => !v.respecte).length + (juge?.ok ? juge.verdict.criteres.filter((c) => c.respecte === 'non').length : 0);
    const coutCsm = partie.reponses.reduce((t, r) => t + r.cout, 0);
    console.log(`[${s.id}] rapport : ${fichier}`);
    if (vu.refus !== null) return { ligne: `${s.id} : refusé avant toute séance (${vu.refus}), le lancement s’arrête`, arreter: true };
    return {
      ligne: `${s.id} : ${echecs} règle(s) non tenue(s), arrêt « ${partie.arret} », CSM ${coutCsm.toFixed(2)} $, client et juge `
        + `${coutTotal.toFixed(2)} $${vu.accords.length > 0 ? `, ${vu.accords.length} accord(s) donné(s) au nom du client` : ''}`,
      arreter: false,
    };
  } finally {
    rmSync(p.dossier, { recursive: true, force: true });
  }
}

function main(): void {
  const args = process.argv.slice(2);
  const id = args[0];
  if (id === undefined || id.startsWith('--')) {
    console.error('usage : npm run csm:banc -- <séance|toutes> [--console] [--rapports <dossier>] [--sans-juge]');
    process.exit(2);
  }
  const ou: OuEstLeCsm = args.includes('--console') ? 'console' : 'claude_code';
  const manque = ou === 'console'
    ? (['espace', 'admin', 'saut', 'hote'] as const).filter((k) => CONSOLE[k] === '').map((k) => `BANC_CONSOLE_${k.toUpperCase()}`)
    : [];
  if (manque.length > 0) {
    console.error(`le banc de la console a besoin de ${manque.join(', ')} (la recette est dans docs/prive/)`);
    process.exit(2);
  }
  const seances = seancesAJouer(id, ou, process.env.BANC_ESPACE === 'free' ? 'free' : 'pro')
    .map((s) => avecPageAgendaGoogle(avecPageAgenda(s, process.env.BANC_AGENDA), process.env.BANC_AGENDA_GOOGLE));
  const i = args.indexOf('--rapports');
  const rapports = resolve(i >= 0 && args[i + 1] ? args[i + 1]! : join('docs', 'prive', 'banc-csm'));
  if (ou === 'claude_code') console.log(`compétence réécrite : ${ecrireCompetence()} fichiers dans ${DOSSIER}`);
  const bilan: string[] = [];
  for (const s of seances) {
    const j = jouer(s, ou, rapports, !args.includes('--sans-juge'));
    bilan.push(j.ligne);
    if (j.arreter) break;
  }
  console.log(['', `Bilan (${ou === 'console' ? 'console' : 'Claude Code'}, ${seances.length} séance(s)) :`, ...bilan.map((l) => `- ${l}`)].join('\n'));
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main();
