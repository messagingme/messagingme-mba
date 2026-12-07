/**
 * `npm run csm:banc -- <séance> [--rapports <dossier>] [--sans-juge]` : rejoue une séance du banc du CSM (lot 3, plan
 * `docs/superpowers/plans/2026-12-07-csm-lot3-banc.md`). Le CSM est Claude Code non interactif, tel qu'un client le
 * reçoit : la configuration vierge de l'essai C1 (`BANC_CONFIG`, `C:\essai-csm-vierge-config` par défaut, connectée au
 * compte et à la SANDBOX), le dossier `BANC_DOSSIER` (`C:\essai-csm-vierge`) où la compétence `accompagner` est réécrite
 * depuis `src/csm/` avant la séance, le mode automatique. Le client et le juge sont deux autres Claude Code, sans outil,
 * sans serveur MCP ni compétence, dans un dossier neutre HORS du profil (`BANC_NEUTRE`) : sous `C:\Users\julie`, ils
 * chargeaient le `CLAUDE.md` du poste. La séance « agenda » lit sa page de réservation dans `BANC_AGENDA` (une vraie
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
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import {
  avecPageAgenda, consigneClient, consigneJuge, demandeAuClient, demandeAuJuge, grilleMecanique, jouerSeance, lireTrace,
  lireVerdictJuge, rapport, seance, type ReponseCsm, type Seance,
} from '../../src/csm/banc';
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
function preparer(s: Seance): { dossier: string; reglages: string; consigneClient: string; consigneJuge: string } {
  const dossier = mkdtempSync(join(tmpdir(), `banc-${s.id}-`));
  const reglages = join(dossier, 'reglages.json');
  writeFileSync(reglages, JSON.stringify(REGLAGES_DE_SEANCE));
  const cClient = join(dossier, 'client.txt');
  writeFileSync(cClient, consigneClient(s));
  const cJuge = join(dossier, 'juge.txt');
  writeFileSync(cJuge, consigneJuge());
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

function main(): void {
  const args = process.argv.slice(2);
  const id = args[0];
  if (id === undefined || id.startsWith('--')) {
    console.error('usage : npm run csm:banc -- <séance> [--rapports <dossier>] [--sans-juge]');
    process.exit(2);
  }
  const s = avecPageAgenda(seance(id), process.env.BANC_AGENDA);
  const i = args.indexOf('--rapports');
  const rapports = resolve(i >= 0 && args[i + 1] ? args[i + 1]! : join('docs', 'prive', 'banc-csm'));
  const debut = `${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`;
  console.log(`[${s.id}] compétence réécrite : ${ecrireCompetence()} fichiers dans ${DOSSIER}`);
  const p = preparer(s);
  try {
    const partie = jouerSeance(s, {
      csm: (message, sessionId) => repondreCsm(message, sessionId, p.reglages),
      client: (echanges) => sansOutil(p.consigneClient, demandeAuClient(echanges), p.reglages),
      journal: (ligne) => console.log(ligne),
    });
    const grille = grilleMecanique(partie.reponses);
    let coutTotal = partie.cout;
    let juge: ReturnType<typeof lireVerdictJuge> | null = null;
    if (!args.includes('--sans-juge')) {
      try {
        const j = sansOutil(p.consigneJuge, demandeAuJuge(s, partie.echanges, partie.reponses), p.reglages);
        coutTotal += j.cout;
        juge = lireVerdictJuge(j.texte);
      } catch (err) {
        juge = { ok: false, raison: err instanceof Error ? err.message : String(err) };
      }
    }
    if (!existsSync(rapports)) mkdirSync(rapports, { recursive: true });
    const fichier = join(rapports, `${debut.replace(' UTC', '').replace(/[: ]/g, '-')}-${s.id}.md`);
    writeFileSync(fichier, rapport({
      seance: s, echanges: partie.echanges, reponses: partie.reponses, grille, juge, bouton: partie.bouton,
      coutClientEtJuge: coutTotal, debut, arret: partie.arret,
    }));
    const echecs = grille.filter((v) => !v.respecte).length + (juge?.ok ? juge.verdict.criteres.filter((c) => c.respecte === 'non').length : 0);
    console.log(`[${s.id}] rapport : ${fichier} (${echecs} règle(s) non tenue(s), arrêt : ${partie.arret})`);
  } finally {
    rmSync(p.dossier, { recursive: true, force: true });
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main();
