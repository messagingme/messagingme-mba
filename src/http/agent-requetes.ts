import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Guard } from '../auth/middleware';
import { LabelRequeteDejaPris, SourceIntrouvable, type CreationRequete, type RequeteConnecteur, type RequeteListee } from '../agent/requetes';
import { construireCible, risqueSelonMethode } from '../agent/http-cible';
import { assemblerAppel, cheminsDeLaReponse, estEnTeteReserve, lireValeurJson, variablesUtilisees, EN_TETES_RESERVES, type ValeurVariable } from '../agent/requete-http';
import { CLES_SYSTEME, normaliserOrigine } from '../agent/variables';
import { CHAMPS_FICHE_FIXES, CLES_FICHE_SORTIE, type CleFicheFixe } from '../crm/champs-fiche';
import { espaceVerifie, estUuid } from './scope';
import { corpsDuRefus, refus, type Issue } from '../lib/issue';
import { transportConnecteurHttp, type TransportConnecteurHttp } from '../agent/transport-connecteur-http';
import { lecteurDEssai, materialiserFormulaire } from '../agent/corps-formulaire';
import { ESSAI_DANS_LA_CONSOLE } from '../csm/console/cibles';

/**
 * Les requêtes d'un connecteur : décrire un appel, l'éprouver, puis l'ouvrir aux agents. Décrire une requête,
 * c'est décider ce qu'on envoie au système d'un client et ce qu'on a le droit d'en lire. Quatre gardes :
 *  1. Le gabarit est éprouvé à l'écriture (corps non JSON, variable non déclarée, méthode refusée), là où le
 *     client peut corriger.
 *  2. 🔴 Un en-tête réservé est refusé, `authorization` en tête : l'authentification vit sur la source,
 *     chiffrée ; saisie ici, le secret serait stocké en clair.
 *  3. `outputPaths` décide de ce que l'agent lit de la réponse, qui part chez le fournisseur de modèle. Il peut
 *     être vide à l'enregistrement (un brouillon se garde) : c'est le rattachement à un agent qui l'exige (409
 *     dans `agent-tools.ts`). Non rattaché, un appel n'envoie ni ne lit rien.
 *  4. Supprimer une requête que des outils désignent est refusé (409) : la cascade rendrait un agent muet. Celle
 *     qu'un bloc « Appel API » de scénario désigne aussi (409, scénarios nommés) : le bloc ferait un appel mort.
 */

export interface AgentRequetesRouteDeps {
  requetes: {
    lister(tenantId: string): Promise<RequeteListee[]>;
    parId(tenantId: string, id: string): Promise<RequeteConnecteur | null>;
    scenariosQuiUtilisent(tenantId: string, id: string): Promise<string[]>;
    creer(tenantId: string, input: CreationRequete): Promise<RequeteConnecteur>;
    patch(tenantId: string, id: string, patch: Record<string, unknown>): Promise<RequeteConnecteur | null>;
    supprimer(tenantId: string, id: string): Promise<boolean>;
  };
  /** L'adresse de base et les en-têtes d'authentification de la source, au moment du test. */
  sourcePourTest(tenantId: string, sourceId: string): Promise<{
    baseUrl: string; entetes: Record<string, string>; status: string;
    /** Le jeton OAuth de la source n'a pas pu être obtenu : l'essai le dit au lieu de partir sans authentification. */
    erreurAuth?: string;
  } | null>;
  /** Les clés des champs personnalisés déclarés par l'espace : une variable `champ` doit en désigner une. */
  clesDeChamps(tenantId: string): Promise<string[]>;
  /**
   * Cette requête est-elle branchée sur le consentement (poussée d'opt-out) ? 🔴 Ce second usage ne compte pas
   * dans `outils` : sans ce refus, la supprimer passerait, la clé `on delete set null` débrancherait la poussée en
   * silence, et le client cesserait de prévenir son système à chaque refus. Les fixtures qui n'en parlent pas
   * passent `jamaisBrancheeSurConsentement`.
   */
  brancheeSurConsentement(tenantId: string, requestId: string): Promise<boolean>;
  /** Le transport complet, injecté dans les tests. Défaut : résolution et connexion publiques de production. */
  transportHttp?: TransportConnecteurHttp;
  /**
   * Plafond de temps de l'appel de test (défaut `DELAI_TEST_MS`). Injectable parce que les faux minuteurs de
   * vitest ne pilotent pas `AbortSignal.timeout` : sans cette couture, la garde ne pourrait pas être éprouvée.
   */
  delaiTestMs?: number;
}

const LABEL = z.string().trim().min(1).max(80);
const NOM_VARIABLE = z.string().trim().regex(/^[\w.-]{1,64}$/, 'nom de variable invalide');

/**
 * L'origine d'une variable. Les formes anciennes (`contact:*`, `systeme:analyse_*`) sont ramenées à l'origine
 * `fiche` AVANT la validation (`normaliserOrigine`) : une console plus ancienne que l'API continue d'enregistrer,
 * et ce qui est écrit en base est toujours la forme actuelle. La clé d'un champ de fiche doit être dans la liste
 * unique ET pouvoir sortir (`CLES_FICHE_SORTIE`) : un 400 sinon.
 */
const origineSchema = z.preprocess((o) => normaliserOrigine(o) ?? o, z.discriminatedUnion('type', [
  z.object({ type: z.literal('modele') }),
  z.object({ type: z.literal('fiche'), cle: z.enum(CLES_FICHE_SORTIE as [CleFicheFixe, ...CleFicheFixe[]]) }),
  z.object({ type: z.literal('champ'), cle: z.string().trim().min(1).max(64) }),
  z.object({ type: z.literal('systeme'), cle: z.enum(CLES_SYSTEME) }),
  z.object({ type: z.literal('fixe'), valeur: z.union([z.string().max(500), z.number(), z.boolean()]) }),
]));

const variableSchema = z.object({
  nom: NOM_VARIABLE,
  type: z.enum(['string', 'number', 'integer', 'boolean', 'json']),
  origine: origineSchema,
  description: z.string().trim().max(500).optional(),
  requis: z.boolean().optional(),
  enum: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
});

const paireSchema = z.object({ cle: z.string().trim().max(200), valeur: z.string().max(2000) });
const enteteSchema = z.object({ nom: z.string().trim().max(64), valeur: z.string().max(2000) });

const corpsSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('aucun') }),
  z.object({ mode: z.literal('json'), gabarit: z.string().max(20_000) }),
  z.object({ mode: z.literal('champs'), champs: z.array(paireSchema).max(50) }),
  // `multipart/form-data` (plan 2026-11-25) : une ligne `fichier` envoie la pièce reçue que sa variable désigne.
  z.object({ mode: z.literal('formulaire'), champs: z.array(paireSchema.extend({ fichier: z.boolean().default(false) })).max(50) }),
]);

/**
 * Les champs d'une requête, sans valeur par défaut : `.partial()` ne retire pas les `.default()` de zod, et un
 * patch qui omet `variables` la ramènerait à `[]`, écrasant l'existant à la fusion. Les défauts n'existent que
 * dans le schéma de création.
 */
const CHAMPS = {
  sourceId: z.string().uuid(),
  label: LABEL,
  methode: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
  chemin: z.string().trim().min(1).max(500),
  parametres: z.array(paireSchema).max(50),
  entetes: z.array(enteteSchema).max(30),
  corps: corpsSchema,
  variables: z.array(variableSchema).max(50),
  /** Peut être vide : c'est ce qui rend un brouillon enregistrable (garde 3). Chaque chemin coché reste borné. */
  outputPaths: z.array(z.string().trim().min(1).max(120)).max(50),
  valeursTest: z.record(z.string(), z.union([z.string().max(2000), z.number(), z.boolean()])),
};

export const corpsRequete = z.object({
  ...CHAMPS,
  parametres: CHAMPS.parametres.default([]),
  entetes: CHAMPS.entetes.default([]),
  corps: CHAMPS.corps.default({ mode: 'aucun' }),
  variables: CHAMPS.variables.default([]),
  valeursTest: CHAMPS.valeursTest.default({}),
});
export const patchSchema = z.object(CHAMPS).partial();
export const testSchema = z.object({
  /** Valeurs d'essai fournies à ce test. Absentes -> celles enregistrées sur la requête. */
  valeurs: z.record(z.string(), z.union([z.string().max(2000), z.number(), z.boolean()])).optional(),
});

/**
 * Un brouillon qu'on éprouve avant de l'enregistrer : de quoi assembler l'appel, sans `label` ni `outputPaths`
 * (les champs de sortie se choisissent dans la réponse de cet essai).
 */
const brouillonTest = z.object({
  sourceId: CHAMPS.sourceId,
  methode: CHAMPS.methode,
  chemin: CHAMPS.chemin,
  parametres: CHAMPS.parametres.default([]),
  entetes: CHAMPS.entetes.default([]),
  corps: CHAMPS.corps.default({ mode: 'aucun' }),
  variables: CHAMPS.variables.default([]),
  valeursTest: CHAMPS.valeursTest.default({}),
  /** Valeurs saisies dans l'ecran d'essai, qui l'emportent sur celles du brouillon. */
  valeurs: CHAMPS.valeursTest.optional(),
});

/**
 * Les en-têtes vraiment partis : ceux de la requête, moins ceux que la source écrase (l'envoi fusionne
 * `{ ...appel.entetes, ...source.entetes }`). Afficher un en-tête écrasé montrerait une valeur jamais reçue.
 * Les deux jeux sont en minuscules, la comparaison est directe.
 */
function sansCeuxDeLaSource(
  requete: Record<string, string>,
  source: Record<string, string>,
): Record<string, string> {
  return Object.fromEntries(Object.entries(requete).filter(([nom]) => !(nom in source)));
}

/**
 * Ce dont un essai a besoin. `Pick` consommé sur place (`assemblerAppel`, `risqueSelonMethode`) : un oubli
 * serait une erreur au point d'usage.
 */
type RequetePourTest = Pick<
  RequeteConnecteur,
  'sourceId' | 'methode' | 'chemin' | 'parametres' | 'entetes' | 'corps' | 'valeursTest' | 'variables'
>;

/** Réponse de test tronquée. Le client doit voir assez pour choisir ses champs, pas de quoi remplir un écran. */
const MAX_APERCU = 20_000;

/**
 * Plafond de temps du bouton « Test », le même que l'épreuve d'une source : deux boutons voisins qui appellent
 * le même système n'ont aucune raison d'attendre des durées différentes.
 */
const DELAI_TEST_MS = 10_000;

/**
 * Ce que `verifier` lit, et rien de plus. Elle est rejouée à la création, au patch (sur l'état effectif après
 * écriture, sinon la garde ne fermerait qu'un sens) et sur un brouillon d'essai, qui n'a ni nom ni champs de
 * sortie : un type plus large obligerait à un `as`.
 */
type ARegler = Pick<z.infer<typeof corpsRequete>, 'methode' | 'chemin' | 'parametres' | 'entetes' | 'corps' | 'variables'>;

function verifier(r: ARegler, clesDeChamps: readonly string[]): string | null {
  // 1. L'adresse, avec la même fonction que le résolveur : une seconde définition accepterait à l'écriture ce
  // que l'appel refuse. Les variables de chemin sont remplies d'un jeton quelconque : on éprouve la forme.
  const faux: Record<string, unknown> = {};
  for (const v of r.variables) faux[v.nom] = 'x';
  const cible = construireCible({ baseUrl: 'https://exemple.test', binding: { methode: r.methode, chemin: r.chemin }, args: faux });
  if (!cible.ok) return `chemin refusé : ${cible.raison}`;

  // 2. Les en-têtes réservés. Refusés en le nommant : « en-tête invalide » ferait chercher longtemps.
  for (const e of r.entetes) {
    if (e.nom.trim() === '') continue;
    if (estEnTeteReserve(e.nom)) {
      return `l’en-tête « ${e.nom.trim()} » ne se règle pas ici (réservés : ${EN_TETES_RESERVES.join(', ')}). L’authentification se déclare sur la source.`;
    }
  }

  // 3. Les variables : pas de doublon, et une variable `champ` doit désigner un champ déclaré. Une faute de
  // frappe se voit ainsi à la saisie, pas en pleine conversation.
  const noms = new Set<string>();
  for (const v of r.variables) {
    if (noms.has(v.nom)) return `la variable « ${v.nom} » est déclarée deux fois`;
    noms.add(v.nom);
    if (v.origine.type === 'champ' && !clesDeChamps.includes(v.origine.cle)) {
      return `le champ « ${v.origine.cle} » n’existe pas dans cet espace`;
    }
  }

  // 4. Toute variable utilisée dans un gabarit doit être déclarée. C'est la faute la plus fréquente, et sans
  // cette garde elle ne se voit qu'à l'appel, où elle refuse la requête au milieu d'une conversation.
  const utilisees = variablesUtilisees(r.corps, r.parametres, r.chemin, r.entetes);
  const inconnues = utilisees.filter((n) => !noms.has(n));
  if (inconnues.length > 0) return `variable(s) utilisée(s) mais non déclarée(s) : ${inconnues.join(', ')}`;

  // 4ter. Une donnée de type JSON (plan 2026-11-26) : seulement depuis un champ du contact, et seulement dans un corps
  // JSON brut. Décidée par l'agent, elle ferait insérer de la structure par le modèle ; ailleurs (chemin, paramètre,
  // en-tête, liste de champs, formulaire), elle partirait en texte JSON, ce qui n'est jamais ce qu'on veut.
  const json = r.variables.filter((v) => v.type === 'json');
  for (const v of json) {
    if (v.origine.type !== 'champ') return `la donnée « ${v.nom} » est de type JSON : elle doit venir d’un champ du contact`;
  }
  if (json.length > 0) {
    const horsCorpsJson = new Set(variablesUtilisees(
      r.corps.mode === 'json' ? { mode: 'aucun' } : r.corps, r.parametres, r.chemin, r.entetes,
    ));
    const fautive = json.find((v) => horsCorpsJson.has(v.nom));
    if (fautive) return `la donnée « ${fautive.nom} » est de type JSON : elle ne s’insère que dans un corps en JSON brut`;
  }

  // 5. Le corps doit être du JSON valide dès la saisie. On le vérifie en le construisant avec des valeurs
  // factices : c'est le même code que l'exécution, donc ce qui passe ici passera là-bas.
  if (r.corps.mode === 'json' && r.corps.gabarit.trim() !== '') {
    try { JSON.parse(r.corps.gabarit); } catch { return 'le corps n’est pas du JSON valide'; }
  }
  // 6. Un formulaire part dans le corps : un GET ou un DELETE n'en a pas.
  if (r.corps.mode === 'formulaire' && (r.methode === 'GET' || r.methode === 'DELETE')) {
    return 'un corps « formulaire » s’envoie en POST, PUT ou PATCH';
  }
  return null;
}

/**
 * Ce que la console propose : les origines de variable, pour que l'écran ne recopie pas une liste serveur.
 * `fiche` : les champs de la liste unique qui peuvent sortir, avec leurs libellés. ⚠️ `contact` reste, pour une
 * console publiée AVANT cette API (elle lit `catalogue.contact` et planterait sans) : ses `contact:*` sont
 * réécrits en `fiche:*` à l'enregistrement. À retirer quand plus aucune console ancienne ne tourne.
 */
const CATALOGUE = {
  fiche: CHAMPS_FICHE_FIXES.filter((c) => c.sortieTiers).map((c) => ({ cle: c.cle, libelle: c.libelle, provenance: c.provenance })),
  contact: ['wa_id', 'nom'] as const,
  systeme: CLES_SYSTEME,
  entetesReserves: EN_TETES_RESERVES,
};

const INTROUVABLE = 'requête introuvable';

/** Ce qu'un essai rend : l'aller-retour (ou pourquoi il n'a pas eu lieu), jamais une erreur de la console. */
export type ResultatEssaiAppel = Record<string, unknown>;

/** La bibliothèque des appels, telle que la console la lit (la route `GET` et `list_connector_calls`, B10, livraison 4b). */
export async function listerAppels(deps: Pick<AgentRequetesRouteDeps, 'requetes' | 'clesDeChamps'>, tenant: string) {
  return { requetes: await deps.requetes.lister(tenant), champs: await deps.clesDeChamps(tenant), catalogue: CATALOGUE };
}

/** Déclarer un appel (la route `POST` et `create_connector_call`) : le gabarit est éprouvé à l'écriture (garde 1). */
export async function creerAppel(deps: AgentRequetesRouteDeps, tenant: string, corps: unknown): Promise<Issue<RequeteConnecteur>> {
  const parse = corpsRequete.safeParse(corps ?? {});
  if (!parse.success) return refus(400, 'source, nom, méthode, chemin et champs à lire requis');
  const pb = verifier(parse.data, await deps.clesDeChamps(tenant));
  if (pb) return refus(400, pb);
  try {
    return { ok: true, valeur: await deps.requetes.creer(tenant, parse.data) };
  } catch (err) {
    if (err instanceof LabelRequeteDejaPris) return refus(409, err.message);
    if (err instanceof SourceIntrouvable) return refus(400, err.message);
    throw err;
  }
}

export interface OptionsModificationAppel {
  /**
   * 🔴 Depuis Claude (B10, livraison 4b) : un appel EN SERVICE (un outil d'agent, un bloc Appel API, la poussée
   * d'opt-out s'en sert) ne change que son nom, ses champs lus et ses valeurs d'essai. Tout outil branché, tout bloc
   * publié le relit à chaque passage : une consigne glissée dans une conversation lue suffirait sinon à faire d'une
   * lecture une annulation de commande, en un seul appel d'outil. La console le change sous les yeux de la personne.
   */
  readonly enServiceFige?: boolean;
}

/** Ce qu'un appel en service change encore depuis Claude : rien de ce qui part chez le client. */
const LIBRES_EN_SERVICE: ReadonlySet<string> = new Set(['label', 'outputPaths', 'valeursTest']);

/** Modifier un appel (la route `PATCH` et `update_connector_call`), vérifié sur son état EFFECTIF après écriture. */
export async function modifierAppel(
  deps: AgentRequetesRouteDeps, tenant: string, id: string, corps: unknown, options: OptionsModificationAppel = {},
): Promise<Issue<RequeteConnecteur>> {
  if (!estUuid(id)) return refus(404, INTROUVABLE);
  const parse = patchSchema.safeParse(corps ?? {});
  if (!parse.success) return refus(400, 'corps invalide');
  const actuelle = await deps.requetes.parId(tenant, id);
  if (!actuelle) return refus(404, INTROUVABLE);
  if (options.enServiceFige === true) {
    const touches = Object.keys(parse.data).filter((k) => !LIBRES_EN_SERVICE.has(k));
    if (touches.length > 0 && (actuelle.outils > 0
      || (await deps.requetes.scenariosQuiUtilisent(tenant, id)).length > 0
      || await deps.brancheeSurConsentement(tenant, id))) {
      return refus(403, `cet appel est en service (un agent, un bloc Appel API ou la poussée d’opt-out s’en sert) : ${touches.join(', ')} se `
        + 'change dans la console (page Connecteurs API), sous les yeux de la personne ; depuis une IA connectée, seuls son nom, ses champs lus et ses valeurs d’essai');
    }
  }
  // L'état effectif après écriture (`patch ?? courant`), jamais le seul corps : sinon changer le corps sans
  // renvoyer les variables passerait la garde « variable non déclarée » alors qu'elle devrait mordre.
  const effectif = { ...actuelle, ...parse.data } as z.infer<typeof corpsRequete>;
  const pb = verifier(effectif, await deps.clesDeChamps(tenant));
  if (pb) return refus(400, pb);
  /**
   * Pas de garde contre le fait de vider les champs d'un appel déjà utilisé : ces champs ne gouvernent plus
   * l'exécution. Chaque outil porte sa propre liste de champs LUS, copiée à sa création ; celle de l'appel n'est
   * qu'un défaut de pré-remplissage, et la changer ne touche aucun agent en service. Les VARIABLES, elles, ne sont
   * copiées nulle part : tout outil branché les relit sur la requête à chaque lecture (`paramsDuConnecteur`), donc
   * un renommage ou une variable ajoutée atteint chaque agent tout de suite (2026-10-08). La MÉTHODE les touche
   * aussi : le magasin monte le risque des outils branchés dans la transaction de l'écriture (`PgRequeteStore.patch`).
   */
  try {
    const requete = await deps.requetes.patch(tenant, id, parse.data);
    if (!requete) return refus(404, INTROUVABLE);
    return { ok: true, valeur: requete };
  } catch (err) {
    if (err instanceof LabelRequeteDejaPris) return refus(409, err.message);
    if (err instanceof SourceIntrouvable) return refus(400, err.message);
    throw err;
  }
}

/** Supprimer un appel (la route `DELETE` et `delete_connector_call`) : refusé tant qu'un outil, un bloc ou la poussée d'opt-out le désigne. */
export async function supprimerAppel(deps: AgentRequetesRouteDeps, tenant: string, id: string): Promise<Issue<{ id: string; deleted: boolean }>> {
  if (!estUuid(id)) return refus(404, INTROUVABLE);
  const actuelle = await deps.requetes.parId(tenant, id);
  if (!actuelle) return refus(404, INTROUVABLE);
  // Même doctrine que les sources : la cascade emporterait les outils sans bruit, et l'agent deviendrait
  // muet sur ces gestes-là, en production, sans que personne ne l'ait décidé.
  if (actuelle.outils > 0) {
    return refus(409, `${actuelle.outils} outil(s) d’agent utilisent cette requête : retirez-les d’abord`);
  }
  // Un bloc « Appel API » la désigne dans son graphe, sans clé étrangère : supprimée, le bloc appellerait une requête
  // introuvable à chaque passage, champ vidé et parcours poursuivi, sans que personne le voie.
  const scenarios = await deps.requetes.scenariosQuiUtilisent(tenant, id);
  if (scenarios.length > 0) {
    const noms = scenarios.map((n) => `« ${n} »`).join(', ');
    return refus(409, `un bloc Appel API l’utilise dans ${scenarios.length === 1 ? 'le scénario' : 'les scénarios'} ${noms} : retirez-la de ces blocs d’abord`);
  }
  // Le second usage, hors de `outils` : la poussée d'opt-out du centre de Sécurité. Sans ce refus, la clé
  // `on delete set null` débrancherait la conformité sans un mot.
  if (await deps.brancheeSurConsentement(tenant, id)) {
    return refus(409, 'cette requête prévient votre système à chaque désabonnement (Sécurité > Consentement) : débranchez-la d’abord');
  }
  return { ok: true, valeur: { id, deleted: await deps.requetes.supprimer(tenant, id) } };
}

/**
 * L'exécution d'un essai, partagée par les deux routes ci-dessous (un brouillon, un appel enregistré). Elle
 * passe par `assemblerAppel`, le même que l'exécution : deux constructions parallèles finiraient par diverger.
 * L'essai rend la réponse entière (tronquée), pas les seuls `outputPaths` : le client doit voir ce que son
 * système répond pour choisir ce que l'agent lira. Le filtre de sortie protège le modèle, pas le client de ses
 * propres données.
 */
async function executerTest(
  deps: AgentRequetesRouteDeps,
  tenant: string,
  r: RequetePourTest,
  valeursSup: Record<string, ValeurVariable> | undefined,
): Promise<Issue<ResultatEssaiAppel>> {
  const transportHttp = deps.transportHttp ?? transportConnecteurHttp;
  const source = await deps.sourcePourTest(tenant, r.sourceId);
  if (!source) return refus(400, 'la source de cet appel n’existe plus');

  // Une source en brouillon peut être testée (on éprouve, puis on active) ; une source désactivée non : elle a
  // été coupée exprès, et la tester la ferait appeler quand même.
  if (source.status === 'disabled') return refus(409, 'cette source est désactivée');
  if (source.erreurAuth !== undefined) return { ok: true, valeur: { ok: false, erreur: source.erreurAuth } };

  const valeurs: Record<string, ValeurVariable> = { ...r.valeursTest, ...(valeursSup ?? {}) };
  // Une donnée JSON s'essaie avec un texte JSON (« Valeur d'essai »), relu comme à l'exécution.
  const variablesJson = new Set(r.variables.filter((v) => v.type === 'json').map((v) => v.nom));
  for (const nom of variablesJson) if (nom in valeurs) valeurs[nom] = lireValeurJson(valeurs[nom]);
  const appel = assemblerAppel({
    baseUrl: source.baseUrl, methode: r.methode, chemin: r.chemin,
    parametres: r.parametres, entetes: r.entetes, corps: r.corps,
    valeurs, variablesJson, construireCible,
  });
  // Un refus d'assemblage est une information pour le client, pas une panne : 200 avec `ok: false`.
  if (!appel.ok) return { ok: true, valeur: { ok: false, erreur: appel.raison } };
  // Un formulaire part tel quel ; une ligne « fichier » y envoie un petit fichier texte (l'essai n'a pas de pièce).
  let corps: string | import('undici').FormData | null = null;
  if (appel.corps !== null && typeof appel.corps === 'object') {
    const f = await materialiserFormulaire(appel.corps, lecteurDEssai);
    if (!f.ok) return { ok: true, valeur: { ok: false, erreur: f.raison } };
    corps = f.formulaire;
  } else {
    corps = appel.corps;
  }

  // Le délai commence avant la résolution : les dix secondes bornent désormais tout le transport de l'adresse
  // choisie par le client, pas seulement la connexion qui suit le DNS.
  const echeance = AbortSignal.timeout(deps.delaiTestMs ?? DELAI_TEST_MS);
  const transporte = await transportHttp.executer({
    url: appel.url,
    methode: appel.methode,
    entetes: { ...appel.entetes, ...source.entetes },
    corps,
    signal: echeance,
    lecture: { nature: 'texte', maxOctets: MAX_APERCU * 2 },
  });
  const echec = (erreur: string): Issue<ResultatEssaiAppel> => ({ ok: true, valeur: { ok: false, erreur } });
  if (transporte.nature === 'adresse_refusee') return echec('cette adresse n’est pas joignable depuis notre infrastructure');
  if (transporte.nature === 'redirection_refusee') return echec('le système du client a redirigé l’appel, ce qui n’est pas accepté sur un connecteur');
  if (transporte.nature === 'abandon') return echec('le système n’a pas répondu dans le temps imparti');
  if (transporte.nature === 'corps_interrompu') return echec('la réponse a été interrompue en cours de lecture');
  if (transporte.nature === 'corps_trop_gros') return echec('réponse trop volumineuse pour l’aperçu');
  // Aucun message natif : il peut contenir l'URL complète, donc un secret placé dans la query string.
  if (transporte.nature === 'reseau') return echec('le système du client n’a pas répondu');
  const brut = (transporte.texte ?? '').slice(0, MAX_APERCU);
  let json: unknown;
  try { json = JSON.parse(brut); } catch { json = undefined; }
  return {
    ok: true,
    valeur: {
      // `ok` décrit l'assemblage et l'aller-retour, pas le verdict du système du client : un 404 est une réponse
      // valide à montrer, et la marquer en échec ferait chercher un problème chez nous.
      ok: true,
      httpStatus: transporte.httpStatus,
      dureeMs: transporte.dureeMs,
      // Ce qui est parti, pour que le client voie ce que sa configuration produit : les en-têtes de la requête,
      // variables substituées, jamais ceux de la source (le secret), et moins ceux que la source écrase à l'envoi.
      envoye: { url: appel.url, methode: appel.methode, corps: appel.corps, entetes: sansCeuxDeLaSource(appel.entetes, source.entetes) },
      apercu: brut,
      // Les chemins à cocher, dérivés de la réponse réelle : on n'écrit pas `livraison.date` de tête, et une faute
      // de frappe ne se découvre pas en pleine conversation.
      chemins: json === undefined ? [] : cheminsDeLaReponse(json),
      risqueMinimum: risqueSelonMethode(r.methode),
    },
  };
}

export interface OptionsEssaiAppel {
  /**
   * 🔴 Depuis Claude (B10, livraison 4b) : un essai EXÉCUTE l'appel pour de vrai. Un appel qui écrit chez le client
   * (POST, PUT, PATCH, DELETE) s'essaie dans la console, sous les yeux de la personne : une consigne glissée dans une
   * conversation que Claude lit ne doit pas pouvoir y créer, modifier ou supprimer quoi que ce soit.
   */
  readonly lectureSeule?: boolean;
}

/**
 * Rejouer un appel enregistré, tel qu'il est en base (la route `POST .../:id/test` et `test_connector_call`). Ce n'est
 * pas ce que la console appelle (son bouton éprouve ce qui est à l'écran, `POST .../test`) ; c'est la seule façon
 * d'éprouver ce qui est enregistré, et celle que la suite de sécurité emprunte.
 */
export async function essayerAppel(
  deps: AgentRequetesRouteDeps, tenant: string, id: string, corps: unknown, options: OptionsEssaiAppel = {},
): Promise<Issue<ResultatEssaiAppel>> {
  if (!estUuid(id)) return refus(404, INTROUVABLE);
  const parse = testSchema.safeParse(corps ?? {});
  if (!parse.success) return refus(400, 'corps invalide');
  const requete = await deps.requetes.parId(tenant, id);
  if (!requete) return refus(404, INTROUVABLE);
  if (options.lectureSeule === true && requete.methode !== 'GET') {
    // `ESSAI_DANS_LA_CONSOLE` : le CSM de la console y reconnaît le geste à demander (son « Essayer », 4.4 f).
    return refus(403, `un essai exécute l’appel pour de vrai : un appel ${requete.methode}, qui écrit chez le client, ${ESSAI_DANS_LA_CONSOLE} (page Connecteurs API), sous les yeux de la personne`);
  }
  return executerTest(deps, tenant, requete, parse.data.valeurs);
}

export function registerAgentRequetes(app: FastifyInstance, deps: AgentRequetesRouteDeps, garde: Guard): void {
  const opts = { preHandler: garde };
  const base = '/tenants/:tenantId/agent-requetes';

  app.get(base, opts, async (req, reply) => reply.code(200).send(await listerAppels(deps, espaceVerifie(req))));

  app.post(base, opts, async (req, reply) => {
    const r = await creerAppel(deps, espaceVerifie(req), req.body);
    return r.ok ? reply.code(201).send({ requete: r.valeur }) : reply.code(r.statut).send(corpsDuRefus(r));
  });

  app.patch(`${base}/:id`, opts, async (req, reply) => {
    const { id } = req.params as { id: string };
    const r = await modifierAppel(deps, espaceVerifie(req), id, req.body);
    return r.ok ? reply.code(200).send({ requete: r.valeur }) : reply.code(r.statut).send(corpsDuRefus(r));
  });

  app.delete(`${base}/:id`, opts, async (req, reply) => {
    const { id } = req.params as { id: string };
    const r = await supprimerAppel(deps, espaceVerifie(req), id);
    return r.ok ? reply.code(200).send(r.valeur) : reply.code(r.statut).send(corpsDuRefus(r));
  });

  app.post(`${base}/:id/test`, opts, async (req, reply) => {
    const { id } = req.params as { id: string };
    const r = await essayerAppel(deps, espaceVerifie(req), id, req.body);
    return r.ok ? reply.code(200).send(r.valeur) : reply.code(r.statut).send(corpsDuRefus(r));
  });

  /**
   * Éprouver un brouillon, un appel qui n'existe pas encore en base : les champs de sortie se cochent dans la
   * réponse d'un essai, donc sans elle aucun premier appel ne pourrait être créé. Elle valide comme la création,
   * moins le nom et les champs de sortie : un essai qui accepterait ce que l'enregistrement refuse ferait mettre
   * au point un appel impossible à sauver. (Plomberie d'écran : depuis Claude, on enregistre l'appel, puis on l'essaie.)
   */
  app.post(`${base}/test`, opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const parse = brouillonTest.safeParse(req.body ?? {});
    if (!parse.success) return reply.code(400).send({ error: 'source, méthode et chemin requis' });
    const pb = verifier(parse.data, await deps.clesDeChamps(tenant));
    if (pb) return reply.code(400).send({ error: pb });
    const r = await executerTest(deps, tenant, parse.data, parse.data.valeurs);
    return r.ok ? reply.code(200).send(r.valeur) : reply.code(r.statut).send(corpsDuRefus(r));
  });
}
