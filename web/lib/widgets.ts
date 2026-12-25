'use client';

import { request } from './http';
import type { OuvertureWidget, PositionWidget, ReglageDuChat } from './partage/widgets';

/**
 * Les widgets WhatsApp d'un espace : la bulle que le client pose sur son site (lot 4 de
 * docs/superpowers/plans/2026-10-02-widget-whatsapp.md).
 *
 * ⚠️ Module importé EN DIRECT (`@/lib/widgets`), jamais ajouté au barrel `lib/api.ts`, comme `api-chaine` et
 * `api-pubs`.
 *
 * 🔴 LES CHEMINS SONT ÉCRITS UNE SEULE FOIS, dérivés de `base()`, et `tests/web-widgets-parite.test.ts` les compare
 * aux routes que le serveur monte : un chemin est une chaîne, le compilateur ne voit rien.
 *
 * 🔴 L'ADRESSE DU SCRIPT, LA BALISE ET LE LIEN `wa.me` SONT COMPOSÉS PAR LE SERVEUR, jamais ici. Une balise part
 * chez un client et doit répondre pour toujours : deux compositions divergeraient, et la seconde partirait quand même.
 */

const base = (tenantId: string): string => `/tenants/${tenantId}/widgets`;

// Les bornes du widget (le serveur tranche, l'écran guide la saisie) : `web/lib/partage/widgets.ts`.

/**
 * `agent` existe en base, plus à l'écran (lot 5 : le choix grisé « à venir » a disparu, un agent IA répond désormais
 * par le répondeur de l'espace) ; le serveur le refuse à l'écriture. `mba` est « le répondeur automatique » : il ne
 * prend rien, le réglage de l'espace répond (l'agent de Meta, ou l'agent IA répondeur).
 */
export type DevenirWidget = 'agent' | 'mba' | 'scenario';

// --- Les formes rendues par le serveur --------------------------------------------------------------

/** Un widget tel que `GET /tenants/:id/widgets` le rend (`VueWidget`, `src/widgets/gestion.ts`). */
export interface Widget {
  id: string;
  /** L'identifiant PUBLIC, celui de l'adresse du script. Immuable. */
  code: string;
  nom: string;
  phrase: string;
  /** null = le réglage de l'espace décide qui répond. */
  devenir: DevenirWidget | null;
  workflowId: string | null;
  couleur: string;
  position: PositionWidget;
  libelle: string | null;
  avatarUrl: string | null;
  /** « Propulsé par … ». Pas modifiable depuis la console : il tient à l'offre, pas à un réglage. */
  badge: boolean;
  actif: boolean;
  /** null = le plafond de l'instance, pas « zéro ». */
  maxParHeure: number | null;
  createdAt: string;
  updatedAt: string;
  adresseScript: string;
  /** La balise `<script ... async></script>` à coller sur le site, prête. */
  balise: string;
  /** Le lien `wa.me` de la bulle. null = la bulle s'affiche grisée (aucun numéro relié, ou numéro délié). */
  waMeUrl: string | null;
  /** Devenir « scénario » dont le scénario a été supprimé : le widget ne démarre plus rien. */
  scenarioSupprime: boolean;
  /** Le chat sur le site, pour les seuls espaces où il est ouvert. `essai` : la page où lui parler avant de le poser. */
  chat?: { ouvre: OuvertureWidget; reglage: ReglageDuChat; essai: string };
}

/**
 * Ce que l'écran envoie. Pas de `badge` : le serveur refuse la clé (voir `Widget.badge`). Le devenir `agent` n'y
 * figure pas non plus : il est grisé à l'écran et refusé par le serveur.
 */
export interface SaisieWidget {
  nom: string;
  phrase: string;
  devenir: 'mba' | 'scenario' | null;
  workflowId: string | null;
  couleur: string;
  position: PositionWidget;
  libelle: string | null;
  avatarUrl: string | null;
  actif: boolean;
  maxParHeure: number | null;
  /** 🔴 Ces deux-là seulement si le serveur dit le chat ouvert (`listerWidgets`) : partout ailleurs, il les refuse par leur nom. */
  ouvre?: OuvertureWidget;
  chat?: ReglageDuChat;
}

/** Les champs de l'apparence d'une bulle, que `widget_personnalise` ouvre (spec Business). */
export const CLES_APPARENCE = ['couleur', 'position', 'libelle', 'avatarUrl'] as const;

/**
 * 🔴 Hors offre, l'apparence ne part JAMAIS, ni à la création ni à la modification (rouge 1 de la relecture de B) : le serveur
 * l'ignorerait, mais une API d'avant le Business (la console est publiée avant elle, ou un retour arrière) l'écrirait telle
 * quelle et effacerait le réglage du client.
 */
export function sansApparence<T extends Partial<SaisieWidget>>(saisie: T, personnalisable: boolean): T {
  if (personnalisable) return saisie;
  const copie: Partial<SaisieWidget> = { ...saisie };
  for (const cle of CLES_APPARENCE) delete copie[cle];
  return copie as T;
}

/** Les clés de `SaisieWidget`. `widgets.test.ts` vérifie qu'aucune ne manque : une clé oubliée ne s'enverrait jamais. */
export const CLES_DE_SAISIE: readonly (keyof SaisieWidget)[] = [
  'nom', 'phrase', 'devenir', 'workflowId', 'couleur', 'position', 'libelle', 'avatarUrl', 'actif', 'maxParHeure',
];

/** La saisie qui reproduit un widget existant : le point de départ du formulaire de modification. */
export function saisieDuWidget(w: Widget): SaisieWidget {
  return {
    nom: w.nom,
    phrase: w.phrase,
    // `agent` ne se saisit pas (le serveur le refuse) : un tel widget n'existe qu'en base, et le formulaire part du
    // réglage de l'espace, qui lui répond déjà de la même façon.
    devenir: w.devenir === 'agent' ? null : w.devenir,
    workflowId: w.workflowId,
    couleur: w.couleur,
    position: w.position,
    libelle: w.libelle,
    avatarUrl: w.avatarUrl,
    actif: w.actif,
    maxParHeure: w.maxParHeure,
    ...(w.chat ? { ouvre: w.chat.ouvre, chat: w.chat.reglage } : {}),
  };
}

/**
 * Le réglage du chat tel qu'il part : un champ vidé vaut « rien », une phrase vide n'existe pas. Une adresse qui ne se lit pas part
 * quand même : c'est au serveur de la refuser, et de le dire.
 */
export function reglageSaisi(r: ReglageDuChat): ReglageDuChat {
  const texte = (v: string | null): string | null => v?.trim() || null;
  return {
    nom: texte(r.nom), accueil: texte(r.accueil), phrases: r.phrases.map((p) => p.trim()).filter((p) => p !== ''),
    whatsapp: r.whatsapp, confidentialite: texte(r.confidentialite),
  };
}

/**
 * Ce qui a CHANGÉ entre deux saisies : le corps d'une modification. N'envoyer que l'écart n'est pas une économie,
 * c'est ce qui laisse modifier la couleur d'un widget dont le scénario a été supprimé : renvoyer le devenir
 * « scénario » sans scénario serait CHOISIR ce devenir, que le serveur refuse sans scénario.
 */
export function ecartsDeSaisie(avant: SaisieWidget, apres: SaisieWidget): Partial<SaisieWidget> {
  const ecarts: Partial<SaisieWidget> = {};
  for (const cle of CLES_DE_SAISIE) {
    if (apres[cle] !== avant[cle]) Object.assign(ecarts, { [cle]: apres[cle] });
  }
  if (apres.ouvre !== avant.ouvre) ecarts.ouvre = apres.ouvre;
  // Le réglage du chat est un objet : il se compare par son contenu, et part entier.
  const contenu = (c: ReglageDuChat | undefined): string | undefined => c && JSON.stringify(reglageSaisi(c));
  if (contenu(apres.chat) !== contenu(avant.chat)) ecarts.chat = apres.chat;
  return ecarts;
}

// --- Les quatre appels --------------------------------------------------------------------------------

/**
 * `limite` est celle de l'offre, dite par le serveur (`null` : sans limite) : l'écran l'affiche, il ne la décide pas. `chat` : le chat
 * sur le site est ouvert à cet espace, l'écran en propose le réglage. `whatsapp` : un numéro y est relié, le chat peut porter l'icône WhatsApp.
 */
export function listerWidgets(tenantId: string): Promise<{ widgets: Widget[]; limite: number | null; chat?: true; whatsapp?: true }> {
  return request(base(tenantId));
}

export function creerWidget(tenantId: string, saisie: Partial<SaisieWidget> & Pick<SaisieWidget, 'nom' | 'phrase'>): Promise<{ widget: Widget }> {
  return request(base(tenantId), { method: 'POST', body: JSON.stringify(saisie) });
}

/** Modification PARTIELLE : un champ absent garde sa valeur. */
export function modifierWidget(tenantId: string, id: string, saisie: Partial<SaisieWidget>): Promise<{ widget: Widget }> {
  return request(`${base(tenantId)}/${id}`, { method: 'PATCH', body: JSON.stringify(saisie) });
}

export function supprimerWidget(tenantId: string, id: string): Promise<{ ok: true }> {
  return request(`${base(tenantId)}/${id}`, { method: 'DELETE' });
}
