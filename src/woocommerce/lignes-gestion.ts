import { journaliser } from '../lib/journal';
import { messageDe } from '../lib/erreur';
import type { TemplateSummary } from '../meta/templates';
import { RELIER_EN_COEXISTENCE, type Filiere } from '../application/comptes';
import type { PgWorkflowStore } from '../workflow/store.pg';
import type { WorkflowExecutor } from '../workflow/executor';
import { programmerMenage, type DepsMenage, type IssueCreationDeBloc } from '../workflow/modeles-de-bloc';
import { apercuDe, avecLePremierBloc, grapheDUneLigne, lireModeles, nommeUnModele, type ApercuLigne, type IssueProposition } from '../shopify/lignes-gestion';
import { versCorpsPermis } from '../shopify/messages-standard';
import { blocVerrouille } from '../shopify/premier-bloc';
import {
  AUTOMATIONS_WOO, DONNEES_PAR_AUTOMATION_WOO, TEXTES_PROPOSES_WOO, type AutomationWoo,
} from '../../web/lib/partage/woocommerce-messages';
import { NOM_DU_SCENARIO_WOO, prefixeWoo } from './lignes';
import type { AttestationWoo, LigneWoo, PgWooStore } from './store.pg';

/**
 * LES LIGNES WOOCOMMERCE, CÔTÉ GESTION (plan 2026-12-06, lot 2, tâche 4) : la porte unique de la console et de Claude pour
 * la ligne d'une automation et son scénario, calquée sur celle de Shopify (`src/shopify/lignes-gestion.ts`), dont elle
 * reprend les aides plutôt que de les recopier.
 *
 * 🔴 LE SCÉNARIO D'UNE LIGNE NAÎT D'UN SEUL BLOC, LE TEMPLATE VERROUILLÉ, dans le rayon `woocommerce` : jamais celui de
 * Shopify, que ses chemins (parcours « encore voulu », libellés) liraient comme une boutique Shopify.
 */

export interface DepsLignesWoo {
  store: Pick<PgWooStore, 'lire' | 'lignes' | 'ligne' | 'poserLigne' | 'allumerLigne' | 'eteindreLigne' | 'attestation'>;
  /** Le magasin des scénarios, ENTIER (ses méthodes lisent `this`). */
  workflows: Pick<PgWorkflowStore, 'insert' | 'publish' | 'getById' | 'update' | 'publicationProgrammee' | 'programmer'>;
  /** L'exécuteur des parcours, ENTIER. */
  parcours: Pick<WorkflowExecutor, 'arreterParcours'>;
  /** Les templates de l'espace chez Meta (`listerModeles`). */
  modeles(tenantId: string): Promise<readonly TemplateSummary[]>;
  /** Le ménage du template que le premier bloc remplace : programmé, jamais supprimé ici. */
  menage: DepsMenage;
  /** Un template écrit depuis un bloc (`creerModeleDuBloc` lié par le câblage) : la porte du builder. */
  creerModele(tenantId: string, e: { workflowId: string; nodeId: string; corps: Record<string, unknown>; par: string | null }): Promise<IssueCreationDeBloc>;
  /** La filière de l'espace : sur un numéro relié par QR code, aucun template ne part. */
  filiere(tenantId: string): Promise<Filiere | null>;
}

export type RefusWooLigne = { ok: false; statut: 400 | 409 | 422 | 503; message: string };
export type IssueLigneWoo<T> = { ok: true; valeur: T } | RefusWooLigne;
const refus = (statut: RefusWooLigne['statut'], message: string): RefusWooLigne => ({ ok: false, statut, message });

export const PHRASE_WOO_QR_CODE = 'Sur un numéro relié par QR code, les messages WooCommerce ne peuvent pas partir : WhatsApp ne '
  + `laisse pas écrire en premier à un client. Pour écrire en premier tout en gardant l’application WhatsApp Business, ${RELIER_EN_COEXISTENCE}`;

export const PHRASE_ATTESTATION_REQUISE_WOO = 'Avant d’allumer une automation WooCommerce, le marchand atteste que les clients de sa '
  + 'boutique ont accepté de recevoir ses messages WhatsApp : la case en tête de Scénario > Automation > WooCommerce, ou depuis '
  + 'Claude Code, customers_consent_attested à vrai, une fois que le marchand l’a confirmé lui-même. (La case n’apparaît pas : rechargez la page.)';

/** L'attestation EN VIGUEUR : la dernière de l'espace, cochée, et donnée pour CETTE adresse de boutique. */
export async function attestationEnVigueurWoo(deps: { store: Pick<PgWooStore, 'attestation'> }, tenantId: string, adresse: string): Promise<AttestationWoo | null> {
  const a = await deps.store.attestation(tenantId);
  return a !== null && a.coche && a.adresse === adresse ? a : null;
}

/** La boutique de l'espace, branchée : sans elle, aucune ligne ne se règle. */
async function boutiqueBranchee(deps: DepsLignesWoo, tenantId: string): Promise<IssueLigneWoo<{ adresse: string }>> {
  const b = await deps.store.lire(tenantId);
  if (b === null) return refus(409, 'Aucune boutique WooCommerce n’est branchée à cet espace : connect_woocommerce d’abord.');
  if (b.etat === 'coupee') return refus(409, 'La boutique est débranchée : rebranchez-la avant de régler ses automations.');
  return { ok: true, valeur: { adresse: b.adresse } };
}

/** La ligne de l'automation ; créée ÉTEINTE avec son scénario publié si elle manque. */
export async function assurerLigneWoo(deps: DepsLignesWoo, tenantId: string, automation: AutomationWoo, par: string | null): Promise<LigneWoo> {
  const existante = await deps.store.ligne(tenantId, automation);
  if (existante !== null) return existante;
  const { id } = await deps.workflows.insert(tenantId, NOM_DU_SCENARIO_WOO[automation], grapheDUneLigne(), 'woocommerce');
  await deps.workflows.publish(id, tenantId);
  return deps.store.poserLigne(tenantId, { evenement: automation, workflowId: id, par });
}

/** Les parcours d'un préfixe d'origine s'arrêtent, au mieux : une panne se journalise, le geste du marchand passe. */
async function arreterLesParcours(deps: DepsLignesWoo, tenantId: string, prefixe: string, motif: string): Promise<void> {
  try {
    await deps.parcours.arreterParcours(tenantId, { prefixe }, motif);
  } catch (err) {
    journaliser('error', 'woocommerce_arret_parcours_en_echec', { tenantId, motif, erreur: messageDe(err) });
  }
}

/**
 * L'interrupteur d'une ligne. Allumer crée la ligne si elle manque et propose son message standard ; c'est refusé sur un
 * numéro relié par QR code et sans l'attestation en vigueur. Éteindre arrête ses parcours. Une ligne déjà allumée le reste,
 * sans rien refaire.
 */
export async function reglerLigneWoo(
  deps: DepsLignesWoo, tenantId: string, automation: AutomationWoo, actif: boolean, par: string | null,
): Promise<IssueLigneWoo<LigneWoo | null>> {
  const b = await boutiqueBranchee(deps, tenantId);
  if (!b.ok) return b;
  if (actif) {
    if ((await deps.store.ligne(tenantId, automation))?.actif !== true) {
      if ((await deps.filiere(tenantId)) === 'application') return refus(409, PHRASE_WOO_QR_CODE);
      if ((await attestationEnVigueurWoo(deps, tenantId, b.valeur.adresse)) === null) return refus(409, PHRASE_ATTESTATION_REQUISE_WOO);
      await assurerLigneWoo(deps, tenantId, automation, par);
      // Un cas encore vide reçoit son message standard ; un cas qui a son message n'est pas touché. Jamais levé.
      await proposerMessageStandardWoo(deps, tenantId, automation, par);
      await deps.store.allumerLigne(tenantId, automation, par);
    }
  } else if (await deps.store.eteindreLigne(tenantId, automation, par)) {
    await arreterLesParcours(deps, tenantId, prefixeWoo(b.valeur.adresse, automation), 'ligne éteinte');
  }
  return { ok: true, valeur: await deps.store.ligne(tenantId, automation) };
}

/**
 * 🔴 L'ATTESTATION RETIRÉE ÉTEINT LES LIGNES ALLUMÉES (comme Shopify) : elles ne pourraient plus s'allumer, les laisser
 * partir serait envoyer sous une attestation retirée. Appelé par la console et par Claude après `attesterWoo` décoché.
 */
export async function eteindreSansAttestation(deps: DepsLignesWoo, tenantId: string, par: string | null): Promise<void> {
  const b = await deps.store.lire(tenantId);
  if (b === null) return;
  for (const l of await deps.store.lignes(tenantId)) {
    if (l.actif && (await deps.store.eteindreLigne(tenantId, l.evenement, par))) {
      await arreterLesParcours(deps, tenantId, prefixeWoo(b.adresse, l.evenement), 'attestation retirée');
    }
  }
}

/**
 * APRÈS L'ATTESTATION (console et Claude) : cochée, les messages standard des deux automations sont proposés (créés chez
 * Meta, lignes ÉTEINTES) ; retirée, les lignes allumées s'éteignent. 🔴 C'EST LE PREMIER GESTE DE L'API APRÈS LE
 * BRANCHEMENT, et c'est pourquoi la proposition est ici : la finalisation tourne dans le worker, qui n'a pas la porte du
 * builder. Le premier allumage la refait au besoin (`reglerLigneWoo`), sans rien toucher d'un message déjà là.
 */
export async function apresAttestationWoo(deps: DepsLignesWoo, tenantId: string, coche: boolean, par: string | null): Promise<void> {
  if (coche) await proposerMessagesStandardWoo(deps, tenantId, par);
  else await eteindreSansAttestation(deps, tenantId, par);
}

/**
 * LE MESSAGE STANDARD D'UNE LIGNE (Utility, français, prénom en tête), au branchement et au premier allumage d'un cas
 * encore vide. Le schéma de Shopify (`proposerMessageStandard`) : le template se crée par la porte du builder ; tant que
 * Meta le valide, il va dans une version PROGRAMMÉE, jamais dans le publié ; jamais par-dessus le message du marchand ;
 * jamais levé.
 */
export async function proposerMessageStandardWoo(
  deps: DepsLignesWoo, tenantId: string, automation: AutomationWoo, par: string | null,
): Promise<IssueProposition> {
  try {
    if ((await deps.filiere(tenantId)) === 'application') return 'filiere_application';
    const ligne = await assurerLigneWoo(deps, tenantId, automation, par);
    const wf = await deps.workflows.getById(ligne.workflowId, tenantId);
    if (wf === null || wf.rayon !== 'woocommerce') return 'echec';
    const programmee = await deps.workflows.publicationProgrammee(wf.id, tenantId);
    if (nommeUnModele(wf.graph) || nommeUnModele(wf.draftGraph) || nommeUnModele(programmee?.graphe)) return 'deja';
    const bloc = blocVerrouille(wf.draftGraph ?? wf.graph);
    if (bloc === null) return 'echec';
    const lu = versCorpsPermis(DONNEES_PAR_AUTOMATION_WOO[automation], TEXTES_PROPOSES_WOO[automation].fr);
    // Un texte standard invalide est une faute de ce dépôt, que `tests/woocommerce-lignes.test.ts` attrape.
    if (!lu.ok) throw new Error(`message standard WooCommerce ${automation} invalide : ${lu.message}`);
    const corps = { category: 'UTILITY', language: 'fr', body: lu.corps, example: lu.exemples };
    const cree = await deps.creerModele(tenantId, { workflowId: wf.id, nodeId: bloc.id, corps, par });
    if (!cree.ok || cree.etat === 'refuse') {
      journaliser('warn', 'woocommerce_message_standard_non_cree', { tenantId, automation, erreur: cree.ok ? 'refusé par Meta' : cree.erreur });
      return 'non_cree';
    }
    const data = {
      templateName: cree.modele, language: cree.langue, templateButtons: cree.boutons.map((x) => ({ type: x.type, text: x.text })), templateCards: [],
      variables: lu.variables.map((key, i) => ({ position: i + 1, source: { type: 'variable', key } })),
    };
    const version = avecLePremierBloc(wf.graph, data);
    if (version === null) return 'echec';
    if (cree.etat === 'approuve') {
      await deps.workflows.publish(wf.id, tenantId, version);
      await programmerMenage(deps.menage, tenantId, 'woocommerce', wf.graph, version);
    } else {
      await deps.workflows.programmer(wf.id, tenantId, null, version);
    }
    const brouillon = avecLePremierBloc(wf.draftGraph ?? wf.graph, data);
    if (brouillon !== null) await deps.workflows.update(wf.id, tenantId, { graph: brouillon });
    journaliser('info', 'woocommerce_message_standard_propose', { tenantId, automation, etat: cree.etat });
    return 'propose';
  } catch (err) {
    journaliser('error', 'woocommerce_message_standard_en_echec', { tenantId, automation, erreur: messageDe(err) });
    return 'echec';
  }
}

/** Les messages standard des deux automations, l'un après l'autre : au branchement de la boutique. */
export async function proposerMessagesStandardWoo(deps: DepsLignesWoo, tenantId: string, par: string | null): Promise<IssueProposition[]> {
  const issues: IssueProposition[] = [];
  for (const a of AUTOMATIONS_WOO) issues.push(await proposerMessageStandardWoo(deps, tenantId, a, par));
  return issues;
}

/** Une ligne, telle que la console et Claude la montrent. */
export interface EtatLigneWoo {
  evenement: AutomationWoo;
  actif: boolean;
  workflowId: string;
  scenario: string | null;
  /** Le premier template, publié ; `null` tant qu'il n'est pas écrit. */
  modele: string | null;
  langue: string | null;
  /** Son statut chez Meta ; `null` sans template ou introuvable. */
  etatChezMeta: string | null;
  blocs: number;
  versionProgrammee: boolean;
  apercu: ApercuLigne | null;
}

/** Les lignes de l'espace, dans l'ordre des automations, chacune avec son scénario publié et son template chez Meta. */
export async function etatDesLignesWoo(deps: DepsLignesWoo, tenantId: string): Promise<EtatLigneWoo[]> {
  const lignes = await deps.store.lignes(tenantId);
  if (lignes.length === 0) return [];
  // Illisible chez Meta : l'état se lit quand même, sans l'état de chaque template.
  const modeles = (await lireModeles(deps, tenantId)) ?? [];
  const etats: EtatLigneWoo[] = [];
  for (const l of [...lignes].sort((a, c) => AUTOMATIONS_WOO.indexOf(a.evenement) - AUTOMATIONS_WOO.indexOf(c.evenement))) {
    const wf = await deps.workflows.getById(l.workflowId, tenantId);
    const graphe = wf !== null && wf.rayon === 'woocommerce' ? wf.graph : null;
    const bloc = graphe === null ? null : blocVerrouille(graphe);
    const nom = typeof bloc?.data.templateName === 'string' && bloc.data.templateName.trim() !== '' ? bloc.data.templateName.trim() : null;
    const langue = nom === null ? null : String(bloc?.data.language ?? 'fr');
    const tpl = nom === null ? undefined : modeles.find((t) => t.name === nom && t.language === langue);
    const programmee = wf === null ? null : await deps.workflows.publicationProgrammee(wf.id, tenantId);
    const apercu = (programmee !== null ? apercuDe(programmee.graphe, modeles, true) : null) ?? apercuDe(graphe, modeles, false);
    etats.push({
      evenement: l.evenement, actif: l.actif, workflowId: l.workflowId, scenario: wf?.name ?? null,
      modele: nom, langue, etatChezMeta: tpl?.status ?? null, blocs: graphe?.nodes.length ?? 0,
      versionProgrammee: programmee !== null, apercu,
    });
  }
  return etats;
}
