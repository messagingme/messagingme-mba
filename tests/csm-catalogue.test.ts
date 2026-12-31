import { describe, it, expect } from 'vitest';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { OUTILS } from '../src/mcp/outils';
import { offreDeLaCarte } from '../scripts/vitrine/offres-outils';
import { LONGUEUR_CHAMP_MAX, lireRecette, sousEtapes, type Etape, type Recette } from '../src/workflow/recette';
import { BORNES_GESTE } from '../src/agent/gestes';
import { LONGUEUR_MAX_ETIQUETTE } from '../src/crm/poser-etiquette';
import { CATALOGUE, LONGUEUR_NOM_MAX, refusDuNom } from '../src/csm/catalogue';
import { FAMILLES_OUTIL, OUTILS_DU_CLIENT, PASSERELLES } from '../src/csm/outils-du-client';
import type { Besoin, BesoinEcrit, Niveau } from '../src/csm/types';
import type { NomOutilMcp } from '../web/lib/partage/catalogue-mcp';

/**
 * LA GARDE DU CATALOGUE DU CSM (lot 2 du CSM virtuel, livraison 1) : ce que le type d'un besoin ne peut pas dire, vérifié
 * sur chaque besoin du catalogue. Aucun n'est encore écrit (livraisons 3 à 7) : chaque garde se prouve d'abord sur un
 * besoin de DÉMONSTRATION défini ici, un bon qui passe et, pour chaque garde, un mauvais qui échoue avec son seul message ;
 * puis elle s'applique au vrai catalogue, où chaque besoin écrit tombera dessous sans rien ajouter ici.
 */

/** Les outils que le serveur MCP sert. */
const SERVIS = new Set<string>(OUTILS.map((o) => o.nom));
/** La marque d'une lecture : l'annotation `readOnlyHint` de l'outil, lue comme `tests/plugin.test.ts` (allowed-tools). */
const LECTURES = new Set<string>(OUTILS.filter((o) => o.annotations.readOnlyHint === true).map((o) => o.nom));
const FICHES = new Set(readdirSync(resolve(__dirname, '..', 'docs', 'aide', 'fiches'))
  .filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -'.md'.length)));
const COMPETENCES = new Set(readdirSync(resolve(__dirname, '..', 'plugin', 'skills')));
/** La plus stricte des bornes du code sur un nom d'étiquette ou de champ, recalculée ici depuis ses constantes. */
const BORNE = Math.min(BORNES_GESTE.tag, BORNES_GESTE.champ, LONGUEUR_MAX_ETIQUETTE, LONGUEUR_CHAMP_MAX);
/** Un prix écrit à la main : l'offre d'un niveau et son prix se tirent du code, là où on les affiche. */
const PRIX = /€|\beuros?\b|centimes?/i;

/** Ce qu'une recette type pose, à toute profondeur : les étiquettes d'une Action, les champs qu'elle remplit. */
function posesDeLaRecette(r: Recette): { etiquettes: Set<string>; champs: Set<string> } {
  const etiquettes = new Set<string>();
  const champs = new Set<string>();
  const visiter = (e: Etape): void => {
    if ('action' in e) {
      for (const o of e.action) {
        if ('etiquette' in o) etiquettes.add(o.etiquette);
        if ('champ' in o) champs.add(o.champ);
      }
    }
    if ('question' in e && e.question.champ !== undefined) champs.add(e.question.champ);
    if ('extraire' in e) for (const l of e.extraire.lignes) champs.add(l.champ);
    if ('appel_api' in e && e.appel_api.champ !== undefined) champs.add(e.appel_api.champ);
    if ('fonction_js' in e) champs.add(e.fonction_js.champ);
    sousEtapes(e).forEach(visiter);
  };
  visiter(r.entree);
  return { etiquettes, champs };
}

/** Les clés sous lesquelles une recette nomme un champ ou une étiquette, qu'elle les pose ou qu'elle les lise. */
const CLES_DE_CHAMP = new Set(['champ', 'source', 'vider_champs']);
const CLES_D_ETIQUETTE = new Set(['etiquette', 'retirer_etiquettes']);

/**
 * Ce qu'une recette type NOMME, à toute profondeur et quelle que soit l'étape (relecture du code du lot 2) : les champs
 * d'une condition, d'une fonction, d'une action ou d'une variable, ceux qu'elle vide, les étiquettes qu'elle pose,
 * cherche ou retire. Une faute de frappe dans un nom LU passait sinon toutes les gardes, et la recette n'était refusée
 * qu'en production, ou acceptée sur un autre champ de l'espace.
 */
function nomsDeLaRecette(r: Recette): { etiquettes: Set<string>; champs: Set<string> } {
  const etiquettes = new Set<string>();
  const champs = new Set<string>();
  const visiter = (o: unknown): void => {
    if (Array.isArray(o)) { o.forEach(visiter); return; }
    if (o === null || typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o)) {
      const valeurs = typeof v === 'string' ? [v] : Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
      if (CLES_DE_CHAMP.has(k)) valeurs.forEach((x) => champs.add(x));
      if (CLES_D_ETIQUETTE.has(k)) valeurs.forEach((x) => etiquettes.add(x));
      visiter(v);
    }
  };
  visiter(r.entree);
  return { etiquettes, champs };
}

function defautsDuNiveau(n: Niveau): string[] {
  const d: string[] = [];
  for (const o of new Set([...n.outils, ...n.prerequis.map((p) => p.verifiePar), ...n.test.outils])) {
    if (!SERVIS.has(o)) d.push(`outil inconnu, ${o}`);
  }
  // « Jamais une solution dont le prérequis n'est pas vérifié », rendue mécanique.
  for (const p of n.prerequis) {
    if (SERVIS.has(p.verifiePar) && !LECTURES.has(p.verifiePar)) d.push(`« ${p.quoi} » vérifié par ${p.verifiePar}, qui n’est pas une lecture`);
  }
  try {
    offreDeLaCarte({ outils: n.outils });
  } catch (e) {
    d.push(`son offre ne se dérive pas de ses outils (${e instanceof Error ? e.message : String(e)})`);
  }
  if (!FICHES.has(n.fiche)) d.push(`fiche d’aide introuvable, ${n.fiche}`);
  if (n.competence !== undefined && !COMPETENCES.has(n.competence)) d.push(`compétence du plugin introuvable, ${n.competence}`);
  if (n.recette !== undefined) {
    const lue = lireRecette(n.recette);
    if (!lue.ok) d.push(`recette type refusée (${lue.message})`);
  }
  // La convention de nommage (décision 7) et ses quatre règles : le nom, ce qui le lit, la lecture de ce qui existe.
  for (const p of [...n.etiquettes, ...n.champs]) {
    const refus = refusDuNom(p.nom);
    if (refus !== null) d.push(`« ${p.nom} » : ${refus}`);
    if (p.luPar.trim() === '') d.push(`« ${p.nom} » : rien ne le lit`);
  }
  if (n.etiquettes.length > 0 && !n.outils.includes('list_tags')) d.push('pose des étiquettes sans lire celles de l’espace (list_tags)');
  if (n.champs.length > 0 && !n.outils.includes('list_fields')) d.push('pose des champs sans lire ceux de l’espace (list_fields)');
  // Le secret d'un webhook entrant se génère dans la console et se colle chez l'outil (plan 2026-12-07, B6, jaune 6) :
  // `set_incoming_webhook_secret` le rendrait au CSM, donc le ferait passer par la conversation.
  if (n.outils.includes('set_incoming_webhook_secret')) d.push('fait poser le secret d’un webhook par la conversation (set_incoming_webhook_secret)');
  // Désigner un robot répondeur se prépare et part au clic d'un administrateur (lot 2, B1, décision 5 de Julien). Les
  // niveaux du catalogue n'y désignent que des robots ; un niveau qui rendrait la main à l'équipe, immédiate, en sortirait.
  if (n.outils.includes('set_default_responder') && !n.auOui.includes('configuration_repondeur')) {
    d.push('désigne un répondeur sans la page du oui (configuration_repondeur)');
  }
  if (n.recette !== undefined) {
    const poses = posesDeLaRecette(n.recette);
    for (const e of poses.etiquettes) if (!n.etiquettes.some((x) => x.nom === e)) d.push(`la recette type pose l’étiquette ${e} sans la déclarer`);
    for (const c of poses.champs) if (!n.champs.some((x) => x.nom === c)) d.push(`la recette type pose le champ ${c} sans le déclarer`);
    // Ce qu'elle lit aussi ; un champ du système (`systeme:…`) existe dans tout espace.
    const noms = nomsDeLaRecette(n.recette);
    for (const e of noms.etiquettes) {
      if (!poses.etiquettes.has(e) && !n.etiquettes.some((x) => x.nom === e)) d.push(`la recette type lit l’étiquette ${e} sans la déclarer`);
    }
    for (const c of noms.champs) {
      if (!c.includes(':') && !poses.champs.has(c) && !n.champs.some((x) => x.nom === c)) d.push(`la recette type lit le champ ${c} sans le déclarer`);
    }
  }
  return d;
}

/** Les défauts d'un besoin, un message chacun ; aucun pour un besoin qui tient. */
function defauts(b: Besoin): string[] {
  const d: string[] = [];
  const refusId = refusDuNom(b.id);
  if (refusId !== null) d.push(`identifiant « ${b.id} » : ${refusId}`);
  if (PRIX.test(JSON.stringify(b))) d.push('un prix écrit à la main : l’offre et son prix se tirent du code');
  if (b.etat === 'a_ecrire') return d;
  if (b.niveaux.length < 2 || b.niveaux.length > 4) d.push(`deux à quatre niveaux, pas ${b.niveaux.length}`);
  if (b.casTypes.length !== 2) d.push(`deux cas types, pas ${b.casTypes.length}`);
  b.niveaux.forEach((n, i) => d.push(...defautsDuNiveau(n).map((x) => `niveau ${i + 1} : ${x}`)));
  return d;
}

/*
 * LE BESOIN DE DÉMONSTRATION, sans aucune valeur de conseil : il ne sert qu'à prouver chaque garde dans les deux sens.
 */
const RECETTE: Recette = {
  nom: 'Rappel de rendez-vous (démonstration)',
  entree: {
    question: { texte: 'Votre rendez-vous tient-il toujours ?', champ: 'reponse_rdv' },
    suite: { action: [{ etiquette: 'rdv_reserve' }, { champ: 'statut_rdv', valeur: 'reserve' }] },
  },
};
const SIMPLE: Niveau = {
  titre: 'Simple',
  solution: 'Un modèle avec un bouton « Prendre rendez-vous » qui ouvre l’agenda.',
  prerequis: [{ quoi: 'Un numéro connecté', verifiePar: 'get_setup_state' }],
  outils: ['list_templates', 'create_template'],
  gestesDeLaPersonne: ['Donner son lien de réservation.'],
  auOui: [],
  test: { comment: 'Le modèle approuvé par Meta.', outils: ['get_template_status'] },
  limites: ['Le rendez-vous pris ne revient pas dans Messaging Me.'],
  fiche: 'faire-approuver-un-modele',
  etiquettes: [],
  champs: [],
};
const SUIVI: Niveau = {
  titre: 'Suivi',
  solution: 'L’agenda prévient Messaging Me de chaque réservation, qui la confirme et la rappelle la veille.',
  prerequis: [{ quoi: 'Un modèle de rappel approuvé par Meta', verifiePar: 'list_templates' }],
  outils: ['list_tags', 'list_fields', 'create_incoming_webhook', 'create_scenario', 'simulate_scenario', 'propose_go_live'],
  gestesDeLaPersonne: ['Coller l’adresse du webhook dans son agenda.'],
  auOui: ['publier'],
  test: { comment: 'Les deux cas types simulés, puis une fausse réservation.', outils: ['simulate_scenario', 'get_incoming_webhook'] },
  limites: ['Un agenda qui n’envoie pas de webhook ne prévient de rien.'],
  fiche: 'recevoir-des-donnees-par-webhook',
  recette: RECETTE,
  etiquettes: [{ nom: 'rdv_reserve', luPar: 'l’automation « un tag est posé » du rappel' }],
  champs: [
    { nom: 'reponse_rdv', luPar: 'la condition du scénario de rappel' },
    { nom: 'statut_rdv', luPar: 'la cible de la campagne de relance' },
  ],
};
const BON: BesoinEcrit = {
  id: 'demonstration',
  titre: 'Un besoin de démonstration',
  etat: 'premier_jet',
  declencheurs: ['Je voudrais que mes clients prennent rendez-vous.'],
  questions: ['Quel agenda utilisez-vous ?'],
  casTypes: [
    { client: 'Une kinésithérapeute sur Calendly.', contact: 'Un patient clique sur le bouton.', attendu: 'Le niveau 1 ; le parcours se termine.' },
    { client: 'Un garage sans agenda en ligne.', contact: 'Un client écrit une question.', attendu: 'Le niveau 2 ; l’équipe reprend.' },
  ],
  niveaux: [SIMPLE, SUIVI],
};
/** Le besoin de démonstration, un de ses niveaux changé. */
const avecNiveau = (i: number, n: Partial<Niveau>): BesoinEcrit => ({
  ...BON, niveaux: BON.niveaux.map((x, j) => (j === i ? { ...x, ...n } : x)),
});
const LIT = 'la cible de la campagne de relance';

describe('la convention de nommage du CSM (décision 7)', () => {
  it('🔴 sa borne est la plus stricte des bornes du code (gestes, étiquettes, champs d’une recette), jamais recopiée', () => {
    expect(LONGUEUR_NOM_MAX).toBe(BORNE);
  });

  it('un nom en minuscules et tirets bas passe, jusqu’à la borne comprise', () => {
    for (const nom of ['rdv_demande', 'devis_demande', 'relance_j1', 'a'.repeat(BORNE)]) expect(refusDuNom(nom), nom).toBeNull();
  });

  it('🔴 un tiret, une majuscule, un accent, deux tirets bas, un tiret bas au bord, un chiffre en tête ou un nom vide sont refusés', () => {
    for (const nom of ['lead-chaud', 'Lead_chaud', 'rdv_demandé', 'rdv__demande', '_rdv', 'rdv_', '1rdv', 'rdv demande', '']) {
      expect(refusDuNom(nom), nom).toMatch(/^pas en minuscules et tirets bas/);
    }
  });

  it('🔴 un caractère de plus que la borne est refusé', () => {
    expect(refusDuNom('a'.repeat(BORNE + 1))).toBe(`plus de ${BORNE} caractères`);
  });

  it('🔴 ni message ni deja_demande : l’outil enchaîné de l’agent IA les prend pour ses paramètres', () => {
    for (const nom of ['message', 'deja_demande']) expect(refusDuNom(nom), nom).toMatch(/^réservé à l’agent IA/);
  });
});

describe('la garde d’un besoin, prouvée sur un besoin de démonstration', () => {
  it('le bon besoin passe chaque garde, à deux comme à quatre niveaux', () => {
    expect(defauts(BON)).toEqual([]);
    expect(defauts({ ...BON, niveaux: [SIMPLE, SUIVI, SIMPLE, SUIVI] })).toEqual([]);
  });

  it('🔴 un identifiant hors de la convention', () => {
    expect(defauts({ ...BON, id: 'demo-agenda' })).toEqual([expect.stringMatching(/^identifiant « demo-agenda » : pas en minuscules et tirets bas/)]);
  });

  it('🔴 un prix écrit à la main, même dans une limite', () => {
    expect(defauts(avecNiveau(0, { limites: ['Un modèle de plus à 5 € par mois.'] })))
      .toEqual(['un prix écrit à la main : l’offre et son prix se tirent du code']);
  });

  it('🔴 un besoin écrit a deux à quatre niveaux', () => {
    expect(defauts({ ...BON, niveaux: [SIMPLE] })).toEqual(['deux à quatre niveaux, pas 1']);
    expect(defauts({ ...BON, niveaux: [SIMPLE, SUIVI, SIMPLE, SUIVI, SIMPLE] })).toEqual(['deux à quatre niveaux, pas 5']);
  });

  it('🔴 un besoin écrit a ses deux cas types', () => {
    expect(defauts({ ...BON, casTypes: BON.casTypes.slice(0, 1) })).toEqual(['deux cas types, pas 1']);
  });

  it('🔴 un outil que le serveur ne sert pas', () => {
    expect(defauts(avecNiveau(0, { test: { ...SIMPLE.test, outils: ['outil_fantome' as NomOutilMcp] } })))
      .toEqual(['niveau 1 : outil inconnu, outil_fantome']);
  });

  it('🔴 un prérequis vérifié par une écriture : jamais une solution dont le prérequis n’est pas vérifié', () => {
    expect(defauts(avecNiveau(0, { prerequis: [{ quoi: 'Un modèle approuvé', verifiePar: 'create_template' }] })))
      .toEqual(['niveau 1 : « Un modèle approuvé » vérifié par create_template, qui n’est pas une lecture']);
  });

  it('🔴 un niveau dont l’offre ne se dérive pas de ses outils (offreDeLaCarte)', () => {
    expect(defauts(avecNiveau(0, { outils: [] }))).toEqual([expect.stringMatching(/^niveau 1 : son offre ne se dérive pas de ses outils/)]);
  });

  it('🔴 une fiche d’aide qui n’existe pas', () => {
    expect(defauts(avecNiveau(0, { fiche: 'fiche-fantome' }))).toEqual(['niveau 1 : fiche d’aide introuvable, fiche-fantome']);
  });

  it('🔴 la compétence qui mène un niveau : celle du plugin passe, une inconnue est refusée', () => {
    expect(defauts(avecNiveau(0, { competence: 'shopify' }))).toEqual([]);
    expect(defauts(avecNiveau(0, { competence: 'fantome' }))).toEqual(['niveau 1 : compétence du plugin introuvable, fantome']);
  });

  it('🔴 une recette type que lireRecette refuse', () => {
    expect(defauts(avecNiveau(1, { recette: { ...RECETTE, nom: '' } }))).toEqual(['niveau 2 : recette type refusée (nom : vide)']);
  });

  it('🔴 une étiquette à tiret, comme celles du pilote (lead-chaud)', () => {
    const n = { outils: ['list_tags', ...SIMPLE.outils] as NomOutilMcp[], etiquettes: [{ nom: 'lead-chaud', luPar: LIT }] };
    expect(defauts(avecNiveau(0, n))).toEqual([expect.stringMatching(/^niveau 1 : « lead-chaud » : pas en minuscules et tirets bas/)]);
  });

  it('🔴 un nom d’un caractère de plus que la borne, et un champ réservé', () => {
    const outils = ['list_fields', ...SIMPLE.outils] as NomOutilMcp[];
    const long = 'a'.repeat(BORNE + 1);
    expect(defauts(avecNiveau(0, { outils, champs: [{ nom: long, luPar: LIT }] }))).toEqual([`niveau 1 : « ${long} » : plus de ${BORNE} caractères`]);
    expect(defauts(avecNiveau(0, { outils, champs: [{ nom: 'message', luPar: LIT }] })))
      .toEqual([expect.stringMatching(/^niveau 1 : « message » : réservé à l’agent IA/)]);
  });

  it('🔴 un nom que rien ne lit : un geste n’existe que si quelque chose le lit', () => {
    const n = { outils: ['list_tags', ...SIMPLE.outils] as NomOutilMcp[], etiquettes: [{ nom: 'lead_chaud', luPar: '  ' }] };
    expect(defauts(avecNiveau(0, n))).toEqual(['niveau 1 : « lead_chaud » : rien ne le lit']);
  });

  it('🔴 un niveau qui désigne un agent répondeur passe par la page du oui (B1, décision 5 de Julien)', () => {
    expect(defauts(avecNiveau(1, { outils: [...SUIVI.outils, 'set_default_responder'] as NomOutilMcp[] })))
      .toEqual(['niveau 2 : désigne un répondeur sans la page du oui (configuration_repondeur)']);
    expect(defauts(avecNiveau(1, { outils: [...SUIVI.outils, 'set_default_responder'] as NomOutilMcp[], auOui: [...SUIVI.auOui, 'configuration_repondeur'] })))
      .toEqual([]);
  });

  it('🔴 le secret d’un webhook ne passe jamais par la conversation : la personne le génère dans la console (B6, jaune 6)', () => {
    expect(defauts(avecNiveau(1, { outils: [...SUIVI.outils, 'set_incoming_webhook_secret'] as NomOutilMcp[] })))
      .toEqual(['niveau 2 : fait poser le secret d’un webhook par la conversation (set_incoming_webhook_secret)']);
  });

  it('🔴 réutiliser avant de créer : poser des étiquettes ou des champs sans lire ceux de l’espace', () => {
    expect(defauts(avecNiveau(0, { etiquettes: [{ nom: 'lead_chaud', luPar: LIT }] })))
      .toEqual(['niveau 1 : pose des étiquettes sans lire celles de l’espace (list_tags)']);
    expect(defauts(avecNiveau(0, { champs: [{ nom: 'statut_lead', luPar: LIT }] })))
      .toEqual(['niveau 1 : pose des champs sans lire ceux de l’espace (list_fields)']);
  });

  it('🔴 ce que la recette type LIT est déclaré aussi : une faute de frappe dans une condition, un champ vidé ou une étiquette retirée (relecture du lot 2)', () => {
    const lit = (entree: Recette['entree']) => avecNiveau(1, { recette: { ...RECETTE, entree } });
    expect(defauts(lit({ condition: [{ nom: 'Déjà répondu', clauses: [{ champ: 'reponse_rdvv', operateur: 'empty' }], suite: { humain: {} } }] } as never)))
      .toEqual(['niveau 2 : la recette type lit le champ reponse_rdvv sans le déclarer']);
    expect(defauts(lit({ action: [{ vider_champs: ['statut_rdvv'] }] } as never)))
      .toEqual(['niveau 2 : la recette type lit le champ statut_rdvv sans le déclarer']);
    expect(defauts(lit({ action: [{ retirer_etiquettes: ['rdv_reservee'] }] } as never)))
      .toEqual(['niveau 2 : la recette type lit l’étiquette rdv_reservee sans la déclarer']);
    // Un champ du système existe dans tout espace ; un nom déclaré passe.
    expect(defauts(lit({ condition: [{ nom: 'Récent', clauses: [{ champ: 'systeme:dernier_message_recu', operateur: 'empty' }], suite: { humain: {} } }] } as never))).toEqual([]);
    expect(defauts(lit({ action: [{ vider_champs: ['statut_rdv'] }, { retirer_etiquettes: ['rdv_reserve'] }] } as never))).toEqual([]);
  });

  it('🔴 ce que la recette type pose, à toute profondeur, est déclaré', () => {
    expect(defauts(avecNiveau(1, { etiquettes: [] }))).toEqual(['niveau 2 : la recette type pose l’étiquette rdv_reserve sans la déclarer']);
    expect(defauts(avecNiveau(1, { champs: SUIVI.champs.slice(0, 1) })))
      .toEqual(['niveau 2 : la recette type pose le champ statut_rdv sans le déclarer']);
  });
});

describe('le catalogue', () => {
  it('les neuf besoins, chacun une fois : la décision 1 dans l’ordre du cadrage, puis les 2026-12-03, 04 et 18', () => {
    const ids = CATALOGUE.map((b) => b.id);
    expect(ids).toEqual([
      'agenda', 'qualification_leads', 'relance_devis_panier', 'rappel_rendez_vous', 'repondeur_hors_horaires',
      // Le sixième, décidé par Julien le 2026-12-03 au soir : démarrer avec sa boutique Shopify.
      'boutique_shopify',
      // Le septième, le 2026-12-04 : répondre avec les données du client, sa fiche et son CRM.
      'donnees_du_client',
      // Le huitième et sa sous-recette, le 2026-12-18 : la campagne de bout en bout, et le parcours de conversation.
      'campagne', 'parcours_conversation',
    ]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('🔴 chaque besoin passe la garde', () => {
    for (const b of CATALOGUE) expect(defauts(b), b.id).toEqual([]);
  });
});

describe('la table des outils du client', () => {
  it('🔴 chaque outil et chaque passerelle : un identifiant au nom du CSM, unique, et chaque ligne remplie', () => {
    const ids = [...OUTILS_DU_CLIENT, ...PASSERELLES].map((x) => x.id);
    for (const id of ids) expect(refusDuNom(id), id).toBeNull();
    expect(new Set(ids).size).toBe(ids.length);
    for (const o of OUTILS_DU_CLIENT) {
      const api = o.api === undefined ? [] : [o.api.acces, o.api.recherche, o.api.lecture, o.api.ecriture];
      for (const t of [o.nom, o.prevenir, o.secret, o.telephone, o.donnees, o.passerelles, ...o.pieges, ...api]) {
        expect(t.trim(), o.id).not.toBe('');
      }
    }
    for (const p of PASSERELLES) {
      for (const t of [p.nom, p.envoyer, p.delai, p.repondre ?? 'absente']) expect(t.trim(), p.id).not.toBe('');
    }
  });

  it('🔴 chaque CRM dit ce que l’agent y fait par notre connecteur d’API : son bloc api', () => {
    for (const o of OUTILS_DU_CLIENT.filter((x) => x.famille === 'crm')) expect(o.api, o.id).toBeDefined();
  });

  it('🔴 un outil qu’aucun de nos modes n’appelle, ou un outil maison, a une passerelle qui répond à sa place', () => {
    expect(PASSERELLES.some((p) => p.repondre !== undefined)).toBe(true);
  });

  it('🔴 chaque ligne cite ses pages, en https, et le jour où elles ont été lues', () => {
    for (const x of [...OUTILS_DU_CLIENT, ...PASSERELLES]) {
      for (const s of x.sources) {
        expect(s.url, x.id).toMatch(/^https:\/\/\S+$/);
        expect(s.lue, x.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(Number.isNaN(Date.parse(s.lue)), x.id).toBe(false);
      }
    }
  });

  it('🔴 chaque famille a ses outils : une section vide ne s’écrit pas dans la consigne', () => {
    for (const f of FAMILLES_OUTIL) expect(OUTILS_DU_CLIENT.some((o) => o.famille === f), f).toBe(true);
  });

  it('🔴 la relance d’un devis avec son PDF nomme des paramètres que ses outils prennent, et un champ que le niveau déclare', () => {
    const besoin = CATALOGUE.find((b) => b.id === 'relance_devis_panier') as BesoinEcrit;
    const parametres = (nom: string): string[] => Object.keys(OUTILS.find((o) => o.nom === nom)!.entree.properties);
    const [simple, programmee] = besoin.niveaux.map((n) => (n.construction ?? []).join(' '));
    expect(parametres('create_template')).toEqual(expect.arrayContaining(['per_recipient_document', 'document_from_field']));
    expect(parametres('send_template_to_contact')).toEqual(expect.arrayContaining(['document_url', 'document_filename']));
    for (const nom of ['per_recipient_document', 'document_url', 'document_filename']) expect(simple).toContain(nom);
    expect(programmee).toContain('document_from_field à « pdf_du_devis »');
    expect(besoin.niveaux[1]!.champs.map((c) => c.nom)).toContain('pdf_du_devis');
    // 🔴 Jamais par le webhook (rouge de la relecture) : il n'efface pas un champ, un devis sans PDF enverrait celui d'avant. Et la
    // personne, elle, sait qu'une date notée seule fait repartir l'ancien.
    expect(besoin.niveaux[2]!.outils).toContain('create_incoming_webhook');
    expect(JSON.stringify(besoin.niveaux[2])).not.toContain('pdf_du_devis');
    // `create_contact` refuse une valeur vide : seul `update_contact` vide un champ, la recette le nomme.
    expect(programmee).toContain('pdf_du_devis (update_contact, clear_fields)');
    expect(besoin.niveaux[1]!.outils).toContain('update_contact');
    expect(besoin.niveaux[1]!.limites.join(' ')).toMatch(/nouvelle date notée sans changer le PDF ferait repartir celui du devis précédent/);
  });

  it('🔴 la relance d’un devis prévient avant l’essai au téléphone, et dit ce que « moi-même » change (essai du 2026-12-27)', () => {
    const besoin = CATALOGUE.find((b) => b.id === 'relance_devis_panier') as BesoinEcrit;
    const [simple, programmee, branchee] = besoin.niveaux.map((n) => (n.construction ?? []).join(' '));
    // Le délai de la condition de la recette, dit tel quel : qui a écrit depuis moins de trois jours ne reçoit rien.
    const duree = JSON.stringify(besoin.niveaux[1]!.recette).match(/"valeur":(\d+),"unite":"days"/)![1];
    for (const n of [programmee, branchee]) expect(n).toContain(`ne part pas vers quelqu’un qui a écrit à ce numéro depuis moins de ${duree} jours. Dites-le avant de proposer l’essai`);
    expect(simple).toMatch(/« je relancerai moi-même »\), dites-le avant de continuer : plus aucune relance ne part seule/);
  });

  it('🔴 un besoin qui dépend d’un outil du client trouve sa famille dans la table', () => {
    const familles = new Set(OUTILS_DU_CLIENT.map((o) => o.famille));
    for (const b of CATALOGUE) {
      if (b.etat === 'a_ecrire') continue;
      for (const f of b.outilsDuClient ?? []) expect(familles.has(f), `${b.id} : ${f}`).toBe(true);
    }
  });
});
