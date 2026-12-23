'use client';

import { useSyncExternalStore } from 'react';
import { arriveeCourante, type ChoixMesure } from './arrivee';
import { champPub, type ChampPub } from './pub';

/**
 * L'ACCORD DU VISITEUR ET LES ÉTAPES MESURÉES DE L'INSCRIPTION (plan docs/superpowers/plans/2026-12-22-mesure-des-inscriptions.md).
 *
 * Deux usages, chacun seulement avec son accord : `mesure` (Google Analytics 4) et `pub` (Meta). Même clé, même forme et
 * même durée que la vitrine (`site/site.js`) ; les deux domaines ne partagent pas leur stockage, l'accord passe donc dans
 * l'adresse (`lib/arrivee.ts`). 🔴 Les scripts de Google et de Meta ne tournent JAMAIS dans la console : ils vivent dans un
 * cadre à part (`public/mesure.html`, monté par `components/MesureEntree.tsx`), qui relit ce choix lui-même.
 */
export type { ChoixMesure };

export const CLE_CHOIX = 'mm-consentement';
export const CLE_ETAPES = 'mm-etapes';
const DUREE_MS = 183 * 86_400_000;
const CHANGEMENT = 'mm-choix';

/** Le choix gardé, `null` s'il n'y en a pas, s'il a plus de six mois ou s'il est illisible. */
export function lireChoix(brut: string | null, maintenant = Date.now()): ChoixMesure | null {
  try {
    const c = JSON.parse(brut ?? 'null') as { mesure?: unknown; pub?: unknown; le?: unknown } | null;
    if (!c || typeof c.mesure !== 'boolean' || typeof c.pub !== 'boolean' || typeof c.le !== 'string') return null;
    return maintenant - Date.parse(c.le) < DUREE_MS ? { mesure: c.mesure, pub: c.pub } : null;
  } catch {
    return null;
  }
}

function effacerCookies(aEffacer: (nom: string) => boolean): void {
  const domaine = window.location.hostname.split('.').slice(-2).join('.');
  for (const nom of document.cookie.split('; ').map((c) => c.split('=')[0] ?? '').filter(aEffacer)) {
    document.cookie = `${nom}=; Max-Age=0; path=/`;
    document.cookie = `${nom}=; Max-Age=0; path=/; domain=.${domaine}`;
  }
}

/** Le choix de cette page quand le stockage est refusé (navigation privée stricte). */
let enMemoire: ChoixMesure | null = null;

function garder(choix: ChoixMesure): void {
  enMemoire = choix;
  // Un usage retiré emporte ses cookies : le cadre, démonté au même moment, ne les repose pas.
  if (!choix.mesure) effacerCookies((n) => n === '_ga' || n.startsWith('_ga_'));
  if (!choix.pub) effacerCookies((n) => n === '_fbp' || n === '_fbc');
  try { window.localStorage.setItem(CLE_CHOIX, JSON.stringify({ ...choix, le: new Date().toISOString(), v: 2 })); } catch { /* reste en mémoire */ }
}

function choixGarde(): ChoixMesure | null {
  try { return lireChoix(window.localStorage.getItem(CLE_CHOIX)) ?? enMemoire; } catch { return enMemoire; }
}

/**
 * Le choix fait sur la vitrine, reçu UNE fois. Sans choix ici, un accord se garde ; un refus, non : sans accord, rien ne
 * part, il n'y a rien à retenir. 🔴 Avec un choix ici, il ne peut que le RÉDUIRE : un accord retiré sur la
 * vitrine l'est aussi ici, et un refus fait ici ne se rouvre pas. Un refus d'avant la création, que la vitrine garde et renvoie
 * à chaque visite, éteint donc aussi ce navigateur : assumé, l'accord donné avec le compte tient en base.
 */
let recu = false;
function recevoirLeChoixDeLaVitrine(): void {
  if (recu) return;
  recu = true;
  const { accord } = arriveeCourante();
  if (accord === null) return;
  const garde = choixGarde();
  if (garde === null) {
    if (accord.mesure || accord.pub) garder(accord);
  } else if ((garde.mesure && !accord.mesure) || (garde.pub && !accord.pub)) {
    garder({ mesure: garde.mesure && accord.mesure, pub: garde.pub && accord.pub });
  }
}

/** Le choix fait sur cette page : il prime sur celui de l'arrivée. */
export function ecrireChoix(choix: ChoixMesure): void {
  recu = true;
  garder(choix);
  window.dispatchEvent(new Event(CHANGEMENT));
}

/**
 * Le clic qui crée l'espace (« Créer mon espace », ou Google) vaut accord aux deux usages : la ligne sous le bouton le dit
 * (`components/MentionConditions.tsx`, 🔴 toujours à côté d'un bouton qui appelle ceci). Le dernier geste compte : il l'emporte
 * sur un refus d'avant, d'ici ou de la vitrine (Julien, 2026-12-23). 🔴 Seulement quand un espace se crée : avec Google, où l'on
 * peut aussi revenir chez soi, on l'appelle au retour, si l'espace est neuf.
 */
export function accepterEnEntrant(): void {
  ecrireChoix({ mesure: true, pub: true });
}

/** Le choix qui vaut ici, `null` sans réponse. */
export function choixCourant(): ChoixMesure | null {
  recevoirLeChoixDeLaVitrine();
  return choixGarde();
}

const enTexte = (): string => { const c = choixCourant(); return c === null ? '' : `${c.mesure ? 'm' : ''}${c.pub ? 'p' : ''}` || '0'; };
const abonner = (f: () => void): (() => void) => { window.addEventListener(CHANGEMENT, f); return () => window.removeEventListener(CHANGEMENT, f); };

/** Le choix, suivi par l'écran. `undefined` : pas encore lu (le premier rendu, identique au serveur). */
export function useChoixMesure(): ChoixMesure | null | undefined {
  const lu = useSyncExternalStore(abonner, enTexte, () => 'inconnu');
  if (lu === 'inconnu') return undefined;
  return lu === '' ? null : { mesure: lu.includes('m'), pub: lu.includes('p') };
}

function cookie(nom: string): string {
  return document.cookie.split('; ').find((c) => c.startsWith(`${nom}=`))?.slice(nom.length + 1) ?? '';
}

/**
 * Le champ `pub` d'une création de compte, pour qui a accepté, sur la vitrine ou en cliquant pour créer son espace (`banniere`,
 * que le serveur ne retient que pour un compte qui NAÎT). Les identifiants de Meta viennent de l'arrivée, sinon des cookies posés avec l'accord.
 */
export function accordDuCompte(): ChampPub | undefined {
  return champDuCompte(choixCourant()?.pub === true);
}

/**
 * Le même champ avec Google, qui crée un espace OU rouvre le sien, sans qu'on sache lequel avant la réponse : la ligne sous le
 * bouton le dit, et l'accord part « au cas où l'espace naît ». 🔴 Rien ne s'écrit ni ne se charge ici : `accepterEnEntrant` ne
 * s'appelle qu'au retour, si l'espace est neuf. Un client qui revient n'est pas touché, son refus non plus.
 */
export function accordSiEspaceNeuf(): ChampPub | undefined {
  return champDuCompte(true);
}

function champDuCompte(accord: boolean): ChampPub | undefined {
  const champ = champPub(accord, arriveeCourante().recherche);
  if (!champ) return undefined;
  const cookies = champPub(true, `fbc=${encodeURIComponent(cookie('_fbc'))}&fbp=${encodeURIComponent(cookie('_fbp'))}`);
  return { ...cookies, ...champ, banniere: true };
}

export type EtapeMesuree = 'lien_demande' | 'inscription' | 'numero_connecte';

/**
 * Note une étape pour GA4, et pour Meta quand elle la concerne (`META`, `public/mesure.js`), seulement si l'un des deux usages
 * est accepté : le cadre trie. Elle attend dans l'onglet que le cadre la prenne : celui de
 * cette page, ou celui de la suivante si la page change aussitôt (une inscription ouvre l'écran du numéro).
 */
export function noterEtape(nom: EtapeMesuree, details: Record<string, string> = {}): void {
  const choix = choixCourant();
  if (choix === null || (!choix.mesure && !choix.pub)) return;
  try {
    const file = JSON.parse(window.sessionStorage.getItem(CLE_ETAPES) ?? '[]') as unknown[];
    window.sessionStorage.setItem(CLE_ETAPES, JSON.stringify([...file, { id: `${Date.now()}-${Math.random()}`, nom, details }].slice(-10)));
    document.querySelector<HTMLIFrameElement>('iframe[data-mesure]')?.contentWindow?.postMessage(CLE_ETAPES, window.location.origin);
  } catch { /* une mesure perdue ne casse pas une inscription */ }
}
