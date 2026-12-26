import { Worker } from 'node:worker_threads';
import { DELAI_JS_MS, MAX_CODE_JS, nomDeParametreSur } from '../../web/lib/partage/fonction-js';
import { journaliser } from '../lib/journal';

/**
 * Exécuter du JavaScript écrit par un client, sur notre infrastructure.
 *
 * 🔴 `node:vm` n'est pas un bac à sable (on s'en échappe par la chaîne des prototypes, la doc de Node le dit).
 * Le code d'un client s'exécute donc dans QuickJS compilé en WebAssembly : un autre moteur, dans un autre tas,
 * sans passerelle vers le nôtre. `require`, `process` et `fetch` y valent `undefined`.
 *
 * 🔴 ET IL TOURNE DANS UN FIL À PART (`fonction-js-worker.mjs`), JAMAIS DANS LA BOUCLE D'ÉVÉNEMENTS. Le gestionnaire
 * d'interruption de QuickJS n'est consulté qu'entre deux instructions : il coupe une boucle, pas une fonction native
 * (`new Array(n).join('')` tenait le process des secondes, pour tous les clients). L'échéance qui tient est donc celle
 * du fil principal, qui TUE le fil à `delaiMs + MARGE_ECHEANCE_MS` quoi qu'il soit en train de faire, et en démarre un
 * neuf pour le travail suivant. Trois bornes, chacune avec ce qu'elle ferme :
 * - le temps : l'interruption de QuickJS (un refus propre à `delaiMs`), puis l'échéance du fil principal ;
 * - la mémoire : celle du module WebAssembly (`TAS_JS_OCTETS`), au-delà de laquelle l'allocation échoue ;
 * - le résultat : `SORTIE_JS_MAX` caractères, pour que le fil principal ne reçoive jamais des dizaines de Mo.
 *
 * Un seul fil par process, une exécution à la fois : une fonction lente fait attendre celles des autres espaces, elle
 * ne fait plus attendre le serveur.
 */

/**
 * Ce qu'une fonction a pour tourner, tel que l'aide l'annonce au client (`docs/aide/fiches/bloc-fonction-js.md`, tenu
 * par `tests/aide-blocs-bornes.test.ts`). ⚠️ Passée à `setMemoryLimit`, cette valeur ne borne PAS des octets : sous
 * WebAssembly, QuickJS compte 8 octets par allocation, quelle que soit sa taille. Elle borne donc leur nombre (un
 * million environ). Le poids, c'est `TAS_JS_OCTETS` qui le borne.
 */
export const MEMOIRE_JS_OCTETS = 8 * 1024 * 1024;

/**
 * 🔴 Le vrai plafond de mémoire : celle du module WebAssembly, moteur, pile et entrée compris. Elle part de 16 Mio et ne
 * grandit pas au-delà. Mesuré : une fonction y range 25 Mo de chaînes avant le refus, donc les 8 Mo annoncés tiennent.
 * Un tas qui a grandi n'est jamais rendu par WebAssembly : le fil est jeté après la réponse, et le suivant repart de 16.
 */
export const TAS_JS_OCTETS = 32 * 1024 * 1024;

/** Le texte rendu par une fonction, en caractères. Un champ de contact n'en porte jamais autant. */
export const SORTIE_JS_MAX = 1_000_000;

/**
 * La pile de QuickJS, sa valeur par défaut, écrite pour que le rapport avec celle du fil (`stackSizeMb`) ne dépende pas
 * d'une version : à 1 Mio contre 4 Mo, une récursion sans fin est refusée par QuickJS (« stack overflow », vers 6 000
 * niveaux) avant de déborder la pile de l'hôte, ce qui laisserait le runtime à moitié défait.
 */
const PILE_JS_OCTETS = 1024 * 1024;
const PILE_DU_FIL_MO = 4;
/** Le tas V8 du fil : la source (deux fois l'entrée) et le résultat relu par l'hôte. Au-delà, le fil meurt seul. */
const TAS_DU_FIL_MO = 64;

/**
 * Ce que le fil principal laisse au fil, au-delà du budget du client, avant de le tuer : la création du contexte, les
 * deux messages et la relecture du résultat. Large, parce que l'interruption de QuickJS rend déjà un refus propre à
 * `delaiMs` dans le cas courant : cette marge ne décide que du temps perdu sur une fonction native qui ne rend pas.
 */
const MARGE_ECHEANCE_MS = 300;
/** Un fil démarre en quelques dizaines de millisecondes. Au-delà de ce délai, il ne démarrera pas. */
const DEMARRAGE_MAX_MS = 10_000;
/** Après un démarrage raté, on ne retente pas avant ce délai : sinon chaque exécution lancerait un fil qui tombe. */
const REPRISE_MS = 5_000;

/**
 * Le plafond de temps et la taille du code vivent dans le module partagé (`web/lib/partage/fonction-js.ts`) : le contrat
 * public de la recette les lit sans charger le bac à sable (relecture de la 7g-8).
 */
export { DELAI_JS_MS, MAX_CODE_JS };

export interface ResultatJs {
  ok: boolean;
  /** La valeur produite, déjà mise en forme pour un champ de contact. Vide si `ok` est faux. */
  valeur: string;
  /** Lisible par le client, à afficher sous le bouton « Essayer ». Absente si tout va bien. */
  erreur?: string;
}

const echec = (erreur: string): ResultatJs => ({ ok: false, valeur: '', erreur });
const depassement = (delaiMs: number): string => `la fonction a dépassé ${delaiMs} ms`;
const TROP_DE_MEMOIRE = 'la fonction demande trop de mémoire';
const INDISPONIBLE = 'exécution impossible';

/** Ce que le fil rend pour un travail (`jouer`, `fonction-js-worker.mjs`). `recycler` : son module n'est plus à garder. */
interface ReponseDuFil {
  ok: boolean;
  valeur?: string;
  erreur?: string;
  raison?: 'delai' | 'memoire' | 'sortie';
  recycler: boolean;
}

function lire(m: ReponseDuFil, delaiMs: number): ResultatJs {
  if (m.ok) return { ok: true, valeur: m.valeur ?? '' };
  if (m.raison === 'delai') return echec(depassement(delaiMs));
  if (m.raison === 'memoire') return echec(TROP_DE_MEMOIRE);
  if (m.raison === 'sortie') return echec(`le résultat dépasse ${SORTIE_JS_MAX} caractères`);
  return echec(m.erreur ?? INDISPONIBLE);
}

interface Travail {
  source: string;
  delaiMs: number;
  rendre(resultat: ResultatJs): void;
}

const FIL = new URL('./fonction-js-worker.mjs', import.meta.url);

let fil: Worker | null = null;
/** Le fil a chargé QuickJS et attend un travail. */
let pret = false;
let demarrage: NodeJS.Timeout | undefined;
/** Un travail à la fois : le fil ne rend pas d'identifiant avec sa réponse. */
let enCours: { travail: Travail; minuteur: NodeJS.Timeout } | null = null;
const file: Travail[] = [];
let repriseA = 0;

/** Combien de fils ont démarré, et combien ont été tués à l'échéance, depuis le lancement du process. */
const compteurs = { demarres: 0, tues: 0 };
export const compteursDuBacJs = (): Readonly<typeof compteurs> => ({ ...compteurs });

/** Jette le fil, quoi qu'il soit en train de faire. Le travail suivant en démarrera un autre. */
function jeter(): void {
  const f = fil;
  fil = null;
  pret = false;
  clearTimeout(demarrage);
  if (f === null) return;
  f.removeAllListeners();
  // Sans écouteur, un `error` que le fil lèverait en mourant serait levé comme une exception, dans le process.
  f.on('error', () => undefined);
  void f.terminate();
}

function conclure(resultat: ResultatJs): void {
  const c = enCours;
  if (c === null) return;
  enCours = null;
  clearTimeout(c.minuteur);
  c.travail.rendre(resultat);
}

/** Le fil est tombé seul : sa mémoire d'hôte dépassée, une sortie inattendue, ou un démarrage qui n'aboutit pas. */
function filTombe(raison: Error & { code?: string }): void {
  const demarrait = !pret;
  jeter();
  conclure(echec(raison.code === 'ERR_WORKER_OUT_OF_MEMORY' ? TROP_DE_MEMOIRE : INDISPONIBLE));
  if (!demarrait) {
    journaliser('warn', 'fonction_js_fil_tombe', { err: raison });
    avancer();
    return;
  }
  // Rien n'a démarré : ceux qui attendent n'attendront pas un fil qui ne vient pas, et on ne relance pas tout de suite.
  journaliser('error', 'fonction_js_fil_indisponible', { err: raison });
  repriseA = Date.now() + REPRISE_MS;
  for (const t of file.splice(0)) t.rendre(echec(INDISPONIBLE));
}

function demarrer(): void {
  compteurs.demarres += 1;
  const f = new Worker(FIL, {
    workerData: { tasMaxOctets: TAS_JS_OCTETS },
    resourceLimits: { maxOldGenerationSizeMb: TAS_DU_FIL_MO, stackSizeMb: PILE_DU_FIL_MO },
    // Sans les options du process : ce fil n'a pas besoin de tsx, qu'il chargerait sinon à chaque démarrage.
    execArgv: [],
  });
  fil = f;
  f.on('message', (m: ReponseDuFil | { pret: true }) => {
    if ('pret' in m) {
      pret = true;
      clearTimeout(demarrage);
    } else {
      const delaiMs = enCours?.travail.delaiMs ?? DELAI_JS_MS;
      if (m.recycler) jeter();
      conclure(lire(m, delaiMs));
    }
    avancer();
  });
  f.once('error', filTombe);
  f.once('exit', (code) => filTombe(new Error(`le fil des fonctions JS est sorti (code ${code})`)));
  // 🔴 Le fil ne retient jamais le process : ce sont les minuteurs (démarrage, échéance) qui le tiennent en vie tant qu'un
  // travail attend sa réponse. APRÈS l'écouteur de `message`, pas avant : Node retient de nouveau le fil au premier
  // écouteur posé, et un `unref` passé plus tôt serait défait (mesuré : le process ne sortait plus).
  f.unref();
  demarrage = setTimeout(() => filTombe(new Error('le fil des fonctions JS ne démarre pas')), DEMARRAGE_MAX_MS);
}

/** Donne le travail suivant au fil, s'il est libre ; le démarre s'il n'y en a pas. */
function avancer(): void {
  if (enCours !== null) return;
  const travail = file[0];
  if (travail === undefined) return;
  if (fil === null) {
    if (Date.now() < repriseA) {
      for (const t of file.splice(0)) t.rendre(echec(INDISPONIBLE));
      return;
    }
    try {
      demarrer();
    } catch (err) {
      filTombe(err instanceof Error ? err : new Error(String(err)));
    }
    return;
  }
  if (!pret) return;
  file.shift();
  const { source, delaiMs } = travail;
  // 🔴 L'échéance qui tient : une fonction native de QuickJS ne rend pas la main à son gestionnaire d'interruption, et
  // seul le fil principal peut alors l'arrêter. Armée à l'envoi du travail, pas à son entrée dans la file : attendre
  // son tour ne coûte rien au client.
  const minuteur = setTimeout(() => {
    compteurs.tues += 1;
    jeter();
    journaliser('warn', 'fonction_js_tuee', { delaiMs });
    conclure(echec(depassement(delaiMs)));
    avancer();
  }, delaiMs + MARGE_ECHEANCE_MS);
  enCours = { travail, minuteur };
  fil.postMessage({ source, delaiMs, allocationsOctets: MEMOIRE_JS_OCTETS, pileOctets: PILE_JS_OCTETS, sortieMaxCar: SORTIE_JS_MAX });
}

/**
 * Exécute `code` avec `valeur` en entrée, et rend ce que la fonction retourne. Le code est le corps d'une
 * fonction qui reçoit `valeur` : il doit faire `return`.
 *
 * Ne lève jamais : faute de frappe, exception, dépassement de temps ou de mémoire ressortent en `{ok: false, erreur}`.
 * Un parcours ne s'arrête pas parce qu'une transformation a raté, et l'écran de mise au point veut le message.
 */
export async function executerFonctionJs(
  code: string,
  valeur: string,
  opts: { delaiMs?: number; nomParametre?: string } = {},
): Promise<ResultatJs> {
  if (code.trim() === '') return { ok: false, valeur: '', erreur: 'aucun code' };
  if (code.length > MAX_CODE_JS) return { ok: false, valeur: '', erreur: `code trop long (${MAX_CODE_JS} caractères maximum)` };

  // La valeur d'entrée voyage en JSON, sans référence à un objet de notre tas : aucun pont entre les deux mondes.
  const entree = JSON.stringify(valeur);
  /**
   * La valeur arrive sous deux noms : le nom du champ (ce que l'écran montre) et `valeur`, que des blocs
   * existants emploient et qu'on ne peut donc pas retirer sans les casser en silence.
   */
  const alias = nomDeParametreSur(opts.nomParametre);
  const source = alias
    ? `(function(valeur, ${alias}){
${code}
})(${entree}, ${entree})`
    : `(function(valeur){
${code}
})(${entree})`;
  return new Promise<ResultatJs>((rendre) => {
    file.push({ source, delaiMs: opts.delaiMs ?? DELAI_JS_MS, rendre });
    avancer();
  });
}
