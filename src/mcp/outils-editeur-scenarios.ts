import { ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import type { DepsMcp, OutilMcp, ProprieteEntree } from './outils';
import { RefusOutil, texteObligatoire, valeurOuRefus } from './saisie';
import { LOURDE, ecriture, lecture, personneRequise, plafondCouteux } from './outils-agent';
import { couperSansDemi } from '../lib/couper';
import { annulerPublicationProgrammee, dupliquerScenario, lireModelesDuScenario } from '../http/workflows';
import { executerFonctionJs, MAX_CODE_JS } from '../workflow/fonction-js';
import { ECRANS, lire } from './ecran';

/**
 * L'ÉDITEUR DE SCÉNARIO DEPUIS CLAUDE (lot 1 du CSM virtuel, B10, livraison 7e-1) : dupliquer un scénario, éprouver une
 * Fonction JS, lire l'état des modèles que nomme son brouillon et sa publication programmée, annuler celle-ci, par les
 * MÊMES fonctions que l'éditeur (`src/http/workflows.ts`) et son MÊME câblage (`DepsMcp.editeurScenarios`). Aucun ne
 * touche un contact : une copie naît brouillon, un essai de Fonction JS n'écrit rien, une annulation ne fait que retirer.
 * Fonction `scenarios`, comme l'éditeur. Le scénario se désigne comme pour les autres outils de scénario : son
 * identifiant ou son code `scn_`, du Builder (`lireParApi`).
 */

const SCENARIO: ProprieteEntree = {
  type: 'string', minLength: 1, maxLength: 100,
  description: 'The scenario id, or its scn_ code (create_scenario, get_scenario, list_scenarios).',
};
/** La valeur d'essai d'une Fonction JS : celle d'un champ de la fiche, bornée ici comme une saisie. */
const VALEUR_ESSAI_MAX = 10_000;
/** Le nom d'un champ, tel que le bloc le lit ; le bac à sable refuse lui-même un identifiant qui ne serait pas sûr. */
const CHAMP_SOURCE_MAX = 100;

/** Un scénario du Builder de l'espace, par son identifiant ou son code ; refusé s'il n'y est pas. */
async function scenarioDuBuilder(deps: DepsMcp, tenantId: string, args: Record<string, unknown>): Promise<{ id: string }> {
  const ligne = await deps.scenariosApi.scenarios.lireParApi(tenantId, texteObligatoire(args, 'scenario', 100));
  if (!ligne) throw new RefusOutil('scénario introuvable dans cet espace (list_scenarios)', 'not_found');
  return ligne;
}

/** Un texte facultatif borné : refusé au-delà, jamais coupé en silence. */
function texteFacultatif(args: Record<string, unknown>, cle: string, max: number): string | undefined {
  const v = args[cle];
  if (v === undefined) return undefined;
  if (typeof v !== 'string' || v.length > max) throw new RefusOutil(`paramètre « ${cle} » : un texte de ${max} caractères au plus`, 'invalid_args');
  return v;
}

export const OUTILS_EDITEUR_SCENARIOS: OutilMcp[] = [
  {
    ...ficheOutilMcp('duplicate_scenario'),
    fonction: 'scenarios',
    description:
      'Duplicates a scenario, as the console editor does: a new scenario named after it with "(copie)", made from what its '
      + 'author sees (its draft when it has one). It is born as a DRAFT, that only its test link plays, without its emails and API calls (they run only once published). It is a '
      + 'console scenario: update_scenario with brouillon changes its draft, propose_go_live publishes it, and '
      + 'delete_scenario deletes it only at the click of an administrator. Returns the new scenario id and name.',
    annotations: ecriture('Duplicate a scenario', false, false),
    entree: { type: 'object', properties: { scenario: SCENARIO }, required: ['scenario'], additionalProperties: false },
    ecran: (_args, r) => ECRANS.scenario(lire(r, 'id')),
    async executer(deps, tenantId, args, personne) {
      personneRequise(personne);
      const source = await scenarioDuBuilder(deps, tenantId, args);
      const copie = valeurOuRefus(await dupliquerScenario(deps.editeurScenarios, tenantId, source.id));
      return { id: copie.id, name: copie.name };
    },
  },
  {
    ...ficheOutilMcp('test_js_function'),
    fonction: 'scenarios',
    description:
      'Runs the code of a "JS Function" block on a test value, as the block screen of the console does: in the same sandbox '
      + 'and under the same time and memory limits as the scenario, writing nothing. The value reaches the code as a string, '
      + 'under the name of the source field and as valeur. Returns ok, the result (valeur, cut at 10,000 characters with '
      + `tronque) and, when it fails, the error. ${LOURDE}`,
    annotations: lecture('Test a JS function'),
    entree: {
      type: 'object',
      properties: {
        code: { type: 'string', minLength: 1, maxLength: MAX_CODE_JS, description: 'The JavaScript code of the block.' },
        value: { type: 'string', maxLength: VALEUR_ESSAI_MAX, description: 'The test value, a string as the field gives it at run time (default empty).' },
        source_field: {
          type: 'string', minLength: 1, maxLength: CHAMP_SOURCE_MAX,
          description: 'The key of the field the block reads (list_fields): the code also receives the value under this name.',
        },
      },
      required: ['code'],
      additionalProperties: false,
    },
    async executer(deps, tenantId, args, personne) {
      personneRequise(personne);
      const code = texteFacultatif(args, 'code', MAX_CODE_JS) ?? '';
      const valeur = texteFacultatif(args, 'value', VALEUR_ESSAI_MAX) ?? '';
      const champ = texteFacultatif(args, 'source_field', CHAMP_SOURCE_MAX);
      // Du code écrit par le client tourne chez nous, et un essai occupe jusqu'à son échéance le fil des fonctions JS, le
      // seul de cette copie : sous le plafond des opérations coûteuses de l'espace, consommé AVANT l'essai (relecture de
      // la livraison 7e-1).
      await plafondCouteux(deps, tenantId);
      // Le MÊME bac à sable et les MÊMES plafonds que le parcours et l'écran du bloc.
      const r = await executerFonctionJs(code, valeur, champ === undefined ? {} : { nomParametre: champ });
      // La valeur rendue est bornée, jamais coupée en silence : le bac à sable la laisse aller jusqu'à `SORTIE_JS_MAX`.
      return r.valeur.length > VALEUR_ESSAI_MAX ? { ...r, valeur: couperSansDemi(r.valeur, VALEUR_ESSAI_MAX), tronque: true } : r;
    },
  },
  {
    ...ficheOutilMcp('get_scenario_templates'),
    fonction: 'scenarios',
    description:
      'The approval state at Meta of the templates written from a block of the console editor that the draft of a scenario '
      + 'names (by name, from any scenario); a template created otherwise (create_template, the Templates page) is not '
      + 'listed: get_template_status reads it. And its scheduled publication when one waits: publishing a draft whose block '
      + 'templates are not approved yet schedules it, and it goes live once they are, unless an active campaign holds it. '
      + 'Returns templates (name, language, state, reason, created_at) and scheduled_publication (at, waiting_for, '
      + 'campaigns), null when none waits.',
    annotations: lecture('Read the templates of a scenario'),
    entree: { type: 'object', properties: { scenario: SCENARIO }, required: ['scenario'], additionalProperties: false },
    async executer(deps, tenantId, args) {
      const ligne = await scenarioDuBuilder(deps, tenantId, args);
      const lu = valeurOuRefus(await lireModelesDuScenario(deps.editeurScenarios, tenantId, ligne.id));
      const p = lu.programmee;
      return {
        scenario: ligne.id,
        templates: lu.modeles.map((m) => ({ name: m.modele, language: m.langue, state: m.etat, reason: m.raison, created_at: m.creeLe })),
        scheduled_publication: p === null ? null : {
          at: p.le,
          waiting_for: p.attend.map((m) => ({ name: m.modele, language: m.langue, state: m.etat, reason: m.raison })),
          campaigns: p.campagnes,
        },
      };
    },
  },
  {
    ...ficheOutilMcp('cancel_scheduled_publication'),
    fonction: 'scenarios',
    description:
      'Cancels the scheduled publication of a scenario, as the console editor does: its online version and its draft stay as '
      + 'they are, and nothing goes live when its templates are approved. The scheduled version is the draft as an '
      + 'administrator approved it: if the draft changed since, that version is lost. It cancels whatever is scheduled at '
      + 'the time of the call. Refused when none waits (get_scenario_templates).',
    annotations: ecriture('Cancel a scheduled publication', true, false),
    entree: { type: 'object', properties: { scenario: SCENARIO }, required: ['scenario'], additionalProperties: false },
    ecran: (_args, r) => ECRANS.scenario(lire(r, 'scenario')),
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const ligne = await scenarioDuBuilder(deps, tenantId, args);
      valeurOuRefus(await annulerPublicationProgrammee(deps.editeurScenarios, tenantId, ligne.id, { auth: { userId: p.userId } }));
      return { scenario: ligne.id, annulee: true };
    },
  },
];
