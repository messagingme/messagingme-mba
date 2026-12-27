// Le fil où tourne le code des clients (`fonction-js.ts`) : QuickJS en WebAssembly, HORS de la boucle d'événements de
// l'API et du worker. Le fil principal lui envoie un travail à la fois, attend sa réponse, et le TUE s'il ne répond pas
// à l'échéance : c'est ce qui borne une fonction native de QuickJS (`join`, `repeat`, `JSON.parse`), que le gestionnaire
// d'interruption ne voit pas, puisqu'il n'est consulté qu'entre deux instructions.
// En JavaScript et sans tsx, contrairement à `lib/hors-boucle-worker.mjs` : il ne charge aucun module du dépôt, et
// démarre donc en quelques dizaines de millisecondes au lieu d'une demi-seconde.
import { parentPort, workerData } from 'node:worker_threads';
import { newQuickJSWASMModuleFromVariant, newVariant, RELEASE_SYNC } from 'quickjs-emscripten';

const PAGE_WASM = 65536;
// Ce que le module compilé demande au départ (16 Mio, `INITIAL_MEMORY` de sa variante) : une mémoire plus petite est
// refusée à l'instanciation, et le fil ne démarre pas.
const PAGES_INITIALES = 256;

// 🔴 LE VRAI PLAFOND DE MÉMOIRE EST ICI. `setMemoryLimit` de QuickJS ne compte pas le poids de ses blocs sous
// WebAssembly (8 octets par allocation, quelle que soit sa taille) : seule la mémoire du module, qui ne grandit pas
// au-delà de `maximum`, borne ce qu'une fonction peut réellement prendre. Au-delà, l'allocation échoue dans QuickJS.
const memoire = new WebAssembly.Memory({ initial: PAGES_INITIALES, maximum: Math.floor(workerData.tasMaxOctets / PAGE_WASM) });
const QuickJS = await newQuickJSWASMModuleFromVariant(newVariant(RELEASE_SYNC, { wasmMemory: memoire }));

/**
 * La valeur rendue par la fonction, telle qu'elle se range dans un champ. Même règle que le bloc « Appel API »
 * (`valeurPourChamp`) : une valeur simple devient son texte, une structure du JSON.
 */
function enTexte(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

/** Le tas a-t-il grandi depuis le démarrage ? Une mémoire WebAssembly ne rétrécit jamais : seul un fil neuf la rend. */
const tasAgrandi = () => memoire.buffer.byteLength > PAGES_INITIALES * PAGE_WASM;

/**
 * Joue un travail et rend sa réponse. Ne lève jamais : une erreur de l'hôte (pile du fil dépassée, module avorté)
 * ressort en `sale`, et le fil principal jette alors ce fil, dont le module n'est plus sûr.
 */
function jouer({ source, delaiMs, allocationsOctets, pileOctets, sortieMaxCar }) {
  let reponse;
  let sale = false;
  let runtime;
  try {
    runtime = QuickJS.newRuntime();
    runtime.setMemoryLimit(allocationsOctets);
    runtime.setMaxStackSize(pileOctets);
    // Le gestionnaire d'interruption est posé avant tout code (il rend une boucle infinie inoffensive), mais le budget
    // ne démarre qu'au lancement du code du client : `POSITIVE_INFINITY` d'ici là, aucune interruption ne peut partir
    // avant que le budget ne soit armé.
    let echeance = Number.POSITIVE_INFINITY;
    runtime.setInterruptHandler(() => Date.now() > echeance);
    const ctx = runtime.newContext();
    try {
      // Le budget du client commence ici et couvre la compilation de son code comme son exécution (`evalCode` fait
      // les deux).
      echeance = Date.now() + delaiMs;
      const res = ctx.evalCode(source);
      if (res.error) {
        const details = ctx.dump(res.error);
        res.error.dispose();
        const msg = details !== null && typeof details === 'object' && 'message' in details ? String(details.message) : String(details);
        // Le dépassement de temps ressort comme une erreur d'interruption, et une mémoire épuisée comme une erreur sans
        // message (QuickJS n'a plus de quoi en écrire un) : le fil principal les nomme, sinon le client lit un message
        // interne qui ne lui dit pas quoi corriger.
        if (Date.now() > echeance) reponse = { ok: false, raison: 'delai' };
        else if (msg === 'out of memory' || (details === null && tasAgrandi())) reponse = { ok: false, raison: 'memoire' };
        else reponse = { ok: false, erreur: msg };
      } else {
        const sortie = ctx.dump(res.value);
        res.value.dispose();
        const valeur = enTexte(sortie);
        reponse = valeur.length > sortieMaxCar ? { ok: false, raison: 'sortie' } : { ok: true, valeur };
      }
    } finally {
      ctx.dispose();
    }
  } catch (err) {
    sale = true;
    reponse = { ok: false, erreur: err instanceof Error ? err.message : 'exécution impossible' };
  } finally {
    // 🔴 Libérer un runtime qu'une erreur de l'hôte a laissé à moitié défait lève (une assertion de QuickJS). Sans ce
    // `try`, l'erreur sortirait du `finally` et prendrait la place de la réponse.
    try {
      runtime?.dispose();
    } catch {
      sale = true;
    }
  }
  return { ...reponse, recycler: sale || tasAgrandi() };
}

parentPort.on('message', (travail) => parentPort.postMessage(jouer(travail)));
parentPort.postMessage({ pret: true });
