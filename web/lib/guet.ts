'use client';

import { useSyncExternalStore } from 'react';
import type { AttenteRecente } from './api/inbox';

/**
 * LA CLOCHE DE L'INBOX : un son et une notification quand une conversation entre dans « À traiter », quel que soit le canal, sur toutes les
 * pages de la console. Elle appartient à CE navigateur, comme le choix de langue : `ClocheInbox` l'allume, `AppShell` fait le guet.
 */
const CLE = 'mm.cloche';
const CLE_DERNIERE = 'mm.cloche.derniere.';
const CHANGEMENT = 'mm:cloche';
/** Le nombre de conversations qui attendent, relu par `AppShell` et porté par l'onglet du navigateur (`MarqueProvider`). */
export const ATTENDENT_EVENT = 'mm:attendent';

export function clocheAllumee(): boolean {
  try { return window.localStorage.getItem(CLE) === '1'; } catch { return false; }
}

export function basculerCloche(allumee: boolean): void {
  try {
    if (allumee) window.localStorage.setItem(CLE, '1');
    else window.localStorage.removeItem(CLE);
  } catch { /* stockage bloqué : elle reste éteinte */ }
  window.dispatchEvent(new Event(CHANGEMENT));
}

const suivre = (f: () => void): (() => void) => {
  window.addEventListener(CHANGEMENT, f);
  window.addEventListener('storage', f); // allumée ou éteinte dans un autre onglet
  return () => { window.removeEventListener(CHANGEMENT, f); window.removeEventListener('storage', f); };
};
export const useCloche = (): boolean => useSyncExternalStore(suivre, clocheAllumee, () => false);

let ouverte: string | null = null;
/** La conversation ouverte dans l'Inbox : on ne l'annonce pas à qui la lit. */
export function poserConversationOuverte(id: string | null): void { ouverte = id; }

/**
 * Est-ce une nouvelle pour ce navigateur ? Vrai une seule fois, tous onglets confondus : l'instant de la dernière signalée est retenu par
 * espace. La conversation qu'on a sous les yeux n'en est pas une, et ne le devient pas quand on la quitte.
 */
export function vientDEntrer(tenantId: string, attente: AttenteRecente): boolean {
  try {
    const cle = `${CLE_DERNIERE}${tenantId}`;
    if (attente.depuis <= (window.localStorage.getItem(cle) ?? '')) return false;
    window.localStorage.setItem(cle, attente.depuis);
  } catch { return false; }
  return !(attente.id === ouverte && document.visibilityState === 'visible');
}

/** Un navigateur interdit le son à une page où personne n'a encore cliqué (un rechargement suffit). */
const sonPermis = (): boolean => navigator.userActivation?.hasBeenActive === true;

/**
 * Montre une notification. Rend `false` là où la console ne le peut pas : refusée, absente (iPhone), ou interdite à une page (Android, dont
 * le constructeur lève). Notre son la rend muette ; quand il est interdit, c'est elle qui sonne.
 */
export function notifier({ titre, corps, marque }: { titre: string; corps: string; marque: string }, ouvrir?: () => void): boolean {
  try {
    if (Notification.permission !== 'granted') return false;
    const n = new Notification(titre, { body: corps, tag: marque, silent: sonPermis() });
    n.onclick = () => { window.focus(); n.close(); ouvrir?.(); };
    return true;
  } catch { return false; }
}

export type Notifications = 'permises' | 'bloquees' | 'absentes';

/** Demande au navigateur le droit de notifier, et montre un exemple : Android ne dit qu'à l'affichage qu'il ne sait pas le faire. */
export async function demanderNotifications(exemple: { titre: string; corps: string }): Promise<Notifications> {
  if (typeof Notification === 'undefined') return 'absentes';
  if (Notification.permission === 'default') await Notification.requestPermission();
  if (Notification.permission !== 'granted') return 'bloquees';
  return notifier({ ...exemple, marque: 'mm-cloche' }) ? 'permises' : 'absentes';
}

/** Passé ce délai, un son jusque-là interdit n'annonce plus rien : le navigateur le rend au premier clic, parfois dix minutes après. */
const SON_PERIME_MS = 3000;
let son: AudioContext | null = null;

/** Deux notes courtes, sans fichier. La sortie audio se referme aussitôt : ouverte, elle empêcherait le poste de se mettre en veille. */
export function sonner(): void {
  try {
    const ctx = (son ??= new AudioContext());
    const demande = Date.now();
    void ctx.resume().then(() => {
      if (Date.now() - demande > SON_PERIME_MS) return void ctx.suspend();
      const notes = [[880, 0], [1175, 0.14]].map(([hz, apres]) => {
        const debut = ctx.currentTime + apres!;
        const note = ctx.createOscillator();
        const volume = ctx.createGain();
        note.frequency.value = hz!;
        volume.gain.setValueAtTime(0, debut);
        volume.gain.linearRampToValueAtTime(0.15, debut + 0.01);
        volume.gain.exponentialRampToValueAtTime(0.001, debut + 0.4);
        note.connect(volume).connect(ctx.destination);
        note.start(debut);
        return { note, fin: debut + 0.4 };
      });
      notes.at(-1)!.note.onended = () => { void ctx.suspend(); };
      for (const { note, fin } of notes) note.stop(fin);
    }).catch(() => { /* aucune sortie audio */ });
  } catch { /* ce navigateur ne joue pas de son */ }
}
