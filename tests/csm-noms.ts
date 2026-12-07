import { OUTILS } from '../src/mcp/outils';
import { CATALOGUE_MCP } from '../web/lib/partage/catalogue-mcp';
import { TYPES_ACTION, TYPES_ENVOI } from '../web/lib/partage/mise-en-ligne';
import { AVERTISSEMENTS, OUTILS_DE_L_ETAPE, bienDemarrerDe, etatMiseEnService, type BoutonEnAttente } from '../src/mcp/mise-en-service';
import { STATUT_PAR_CODE } from '../src/api/erreurs';
import { OUTILS_SURS } from '../src/agent/reglages';
import { CLES_RESERVEES } from '../src/agent/enchainement';
import { MODE_DE_L_ETAPE, PLACE_DE_L_AVERTISSEMENT } from '../src/csm/modes';
import { SCHEMA_FICHE_BESOIN } from '../src/csm/fiche-besoin';
import type { Besoin, BesoinEcrit } from '../src/csm/types';

/**
 * LES NOMS QUE LA CONSIGNE ET LA COMPÉTENCE DU CSM PEUVENT ÉCRIRE EN CODE (lot 2 du CSM virtuel), partagés par
 * `tests/csm-methode.test.ts` et `tests/plugin.test.ts` (la compétence `accompagner` publiée) : une seule liste, que la
 * relecture du code du lot 2 a sortie d'un fichier de tests pour qu'aucun des deux n'en recopie une seconde.
 */

/** Les clés d'un objet rendu, à toute profondeur (le premier élément d'une liste). */
const clesRendues = (o: unknown): string[] => (o !== null && typeof o === 'object')
  ? Object.entries(o).flatMap(([k, v]) => [k, ...clesRendues(Array.isArray(v) ? v[0] : v)]) : [];

/** Les noms et les valeurs qu'un JSON Schema déclare : ses propriétés, ses énumérations. */
const nomsDuSchema = (s: unknown): string[] => {
  if (s === null || typeof s !== 'object') return [];
  const n = s as { properties?: Record<string, unknown>; enum?: unknown[]; items?: unknown; anyOf?: unknown[] };
  return [
    ...Object.keys(n.properties ?? {}), ...(n.enum ?? []).filter((v): v is string => typeof v === 'string'),
    ...Object.values(n.properties ?? {}).flatMap(nomsDuSchema), ...nomsDuSchema(n.items), ...(n.anyOf ?? []).flatMap(nomsDuSchema),
  ];
};

/**
 * Ce que la consigne peut nommer en code : ce que `tests/plugin.test.ts` reconnaît (les outils, leurs arguments et leurs
 * valeurs, les étapes et les avertissements de `get_setup_state`, ce qu'il rend, les outils sûrs, les codes de refus),
 * plus ce que le CSM déclare : le résultat entier de `get_setup_state` (son nom d'espace, « Bien démarrer » et les
 * boutons en attente), les modes,
 * les places au bilan, les actions de la mise en ligne, les noms réservés, la fiche de besoin, et du catalogue ses états,
 * ses identifiants et les noms que ses niveaux posent.
 */
export function nomsConnusDuCsm(catalogue: readonly Besoin[]): Set<string> {
  const resultat = {
    nom_espace: 'Espace',
    ...etatMiseEnService({
      offre: { offre: 'free', fonctions: [] }, soldeMicroEur: 0,
      numero: { fourni: '+44', code: null, connecte: { chiffres: '44', aActiver: false, paiementBloque: true }, abonnement: null, inclusDansLePro: false },
      agents: [{ id: 'a', label: 'A', status: 'draft', nbManques: 1 }],
      reglages: { mbaEnabled: false, repondeurMode: 'equipe', repondeurAgentId: null, repondeurWorkflowId: null, repondeurAdresseId: null },
      widgets: [{ id: 'w', nom: 'W', actif: true }],
      creditIa: { illimite: true, plafondAtteint: false },
    }),
    bien_demarrer: bienDemarrerDe({ numero: true, outil: false, scenarioOuCampagne: false, agent: false, bulle: false }),
    // Les pages du oui ouvertes (plan `2026-12-07-boutons-en-attente.md`), lues à côté comme les deux précédents.
    boutons_en_attente: [{
      go_live_id: 'g', bouton: 'B', lien: 'https://console.messagingme.app/mise-en-ligne?id=g', expire_le: '2026-12-08T20:00:00.000Z',
    } satisfies BoutonEnAttente],
  };
  const proprietes = (o: (typeof OUTILS)[number]) => (o.entree as { properties?: Record<string, { enum?: unknown[]; items?: { enum?: unknown[] } }> }).properties ?? {};
  const ecrits = catalogue.filter((b): b is BesoinEcrit => b.etat !== 'a_ecrire');
  return new Set<string>([
    ...Object.keys(CATALOGUE_MCP), ...Object.keys(OUTILS_DE_L_ETAPE), ...AVERTISSEMENTS, ...clesRendues(resultat),
    ...OUTILS.flatMap((o) => Object.keys(proprietes(o))),
    ...OUTILS.flatMap((o) => Object.values(proprietes(o)).flatMap((p) => [...(p.enum ?? []), ...(p.items?.enum ?? [])]))
      .filter((v): v is string => typeof v === 'string'),
    ...OUTILS_SURS, ...Object.keys(STATUT_PAR_CODE),
    ...Object.keys(MODE_DE_L_ETAPE), ...Object.values(MODE_DE_L_ETAPE), ...Object.keys(PLACE_DE_L_AVERTISSEMENT),
    ...TYPES_ACTION, ...TYPES_ENVOI, ...CLES_RESERVEES, ...nomsDuSchema(SCHEMA_FICHE_BESOIN),
    'a_ecrire', 'premier_jet', 'relu',
    ...catalogue.map((b) => b.id), ...ecrits.flatMap((b) => b.niveaux.flatMap((n) => [...n.etiquettes, ...n.champs].map((p) => p.nom))),
  ]);
}

