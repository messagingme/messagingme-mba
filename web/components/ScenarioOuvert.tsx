'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { WorkflowBuilder } from '@/components/WorkflowBuilder';
import { getSettings, getWorkflow, grapheEditable, listEmailAccounts, nomDuScenario, type WorkflowSummary } from '@/lib/api';
import { listAgents, type AgentResume } from '@/lib/api-agent';
import { listUsers, type AdminUser } from '@/lib/api/compte';
import { listGroupes } from '@/lib/api/groupes';
import type { GroupeDuBloc, GroupesDuBloc } from '@/lib/cible-du-bloc';
import { offreQuiOuvre } from '@/lib/offre';
import { useOffre } from '@/lib/use-offre';
import { listRequetes, type RequeteApi } from '@/lib/api-agent-requetes';
import { listSources } from '@/lib/api-agent-sources';
import { useT } from '@/lib/i18n';
import { AccordeonDeLigne } from '@/components/AccordeonDeLigne';
import { Squelette } from '@/components/Squelette';
import { useTestDeScenario } from '@/components/TestDeScenario';
import type { Depart } from '@/lib/partage/fenetre-scenario';

/**
 * UN SCÉNARIO OUVERT DANS LE BUILDER, où qu'il s'ouvre : la page des scénarios, ou déplié sous la liste des automations
 * Shopify et HubSpot (Julien, 2026-11-20 : « les gens ne voient pas le bouton en haut à gauche pour revenir »). Il lit ce
 * que le builder gouverne (agent de Meta, RCS, boîte d'envoi, agents IA actifs, membres, appels API) et porte le lien de
 * test d'un bloc. Chaque lecture est au mieux : un échec laisse la brique concernée grisée, défaut prudent.
 *
 * `plein` : la page des scénarios, où le builder prend la hauteur de la coquille ; sinon une hauteur fixe, dans la page.
 */
export function ScenarioOuvert({ tenantId, workflow, departs, entete, plein = false }: {
  tenantId: string;
  workflow: WorkflowSummary;
  departs: Depart[] | null;
  entete: ReactNode;
  plein?: boolean;
}) {
  // MBA actif chez le tenant ? Gouverne l'activation des blocs MBA (grisés sinon) dans le builder. Défaut prudent : false.
  const [mbaEnabled, setMbaEnabled] = useState(false);
  const [rcsEnabled, setRcsEnabled] = useState(false);
  // Au moins une boîte SMTP connectée ? Gouverne le bloc « Envoi de mail » (grisé sinon), même doctrine que RCS.
  // Dérivé de `listEmailAccounts` (pas de `getSettings`, contrairement à rcsEnabled) : contrairement à l'agent
  // RCS, une boîte email n'a pas de réglage tenant dédié, sa seule preuve d'existence est la liste elle-même.
  const [emailEnabled, setEmailEnabled] = useState(false);
  // Agents IA ACTIFS : gouverne la brique « Agent IA » (grisée tant que la liste est vide) et alimente son
  // sélecteur. `null` tant que la lecture n'a pas abouti, pour ne pas affirmer qu'un agent a disparu.
  const [agents, setAgents] = useState<AgentResume[] | null>(null);
  /**
   * Les MEMBRES de l'équipe, pour le sélecteur du bloc « passer à un humain ».
   *
   * ⚠️ Les comptes RÉVOQUÉS et les invitations EN ATTENTE sont retirés : affecter une conversation à
   * quelqu'un qui ne peut pas se connecter la rendrait invisible de tous les autres, ce qui est exactement
   * la conversation qu'on ne veut pas perdre. Le serveur refuse de toute façon, mais proposer un nom qu'il
   * refusera est une invitation à l'échec.
   */
  const [membres, setMembres] = useState<AdminUser[] | null>(null);
  /**
   * Les GROUPES de l'Inbox, pour le même sélecteur (lot 3 des groupes) : lus quand l'offre les ouvre (Business et
   * Entreprise) ; fermés, l'offre qui les ouvre ; inconnus tant que l'offre ou la liste n'est pas lue, ou si la lecture
   * échoue (la route est réservée aux admins, l'API déployée peut ne pas la connaître encore) : rien n'est alors affirmé.
   */
  const vueOffre = useOffre(tenantId);
  const groupesOuverts = vueOffre ? vueOffre.fonctions.has('groupes') : null;
  const [listeGroupes, setListeGroupes] = useState<GroupeDuBloc[] | null>(null);
  useEffect(() => {
    if (groupesOuverts !== true) return;
    void listGroupes(tenantId).then((l) => setListeGroupes(l.map((g) => ({ id: g.id, nom: g.nom })))).catch(() => {});
  }, [tenantId, groupesOuverts]);
  const groupes = useMemo((): GroupesDuBloc => {
    if (groupesOuverts === true) return listeGroupes ? { etat: 'ouverts', liste: listeGroupes } : null;
    const offre = groupesOuverts === false && vueOffre ? offreQuiOuvre(vueOffre, 'groupes') : null;
    return offre ? { etat: 'fermes', offre } : null;
  }, [groupesOuverts, listeGroupes, vueOffre]);
  /** Les appels de Tools > Connecteurs API : ils GATENT le bloc « Appel API » et alimentent son sélecteur. */
  const [requetes, setRequetes] = useState<Array<RequeteApi & { systeme?: string }> | null>(null);
  const test = useTestDeScenario(tenantId);

  useEffect(() => {
    void getSettings(tenantId).then((s) => { setMbaEnabled(s.mbaEnabled); setRcsEnabled(s.rcsEnabled === true); }).catch(() => {});
    void listEmailAccounts(tenantId).then((r) => setEmailEnabled(r.accounts.length > 0)).catch(() => {});
    void listAgents(tenantId).then(setAgents).catch(() => {});
    // Échec silencieux comme pour les agents : le sélecteur s'affiche vide, l'éditeur reste utilisable.
    void listUsers(tenantId)
      .then((r) => setMembres(r.users.filter((u) => !u.disabled && !u.pending)))
      .catch(() => {});
    /**
     * Chaque appel porte le NOM DE SON SYSTÈME (2026-11-11) : deux appels de même nom et de même chemin, l'un vers
     * l'essai et l'autre vers la production, étaient indiscernables dans le bloc « Appel API ». Systèmes illisibles :
     * la liste reste, sans le nom.
     */
    void Promise.all([listRequetes(tenantId), listSources(tenantId).catch(() => [])])
      .then(([r, sources]) => setRequetes(r.requetes.map((q) => ({ ...q, systeme: sources.find((s) => s.id === q.sourceId)?.label }))))
      .catch(() => {});
  }, [tenantId]);

  /**
   * ⚠️ STABLE (seconde passe de revue finale, 2026-09-16). Le constructeur mémoïse la valeur du contexte que TOUS ses
   * blocs consomment ; une flèche écrite en ligne dans le JSX changeait d'identité à chaque rendu, ce qui rendait cette
   * mémoïsation inerte et faisait re-rendre le canevas entier. Les deux moitiés doivent tenir.
   */
  const { tester } = test;
  const ouvrirTestDepuisBloc = useCallback((nodeId: string) => {
    void tester(workflow, nodeId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workflow]);

  return (
    <div className={plein ? 'flex flex-col gap-3 p-3 lg:h-full' : 'flex flex-col gap-3'} data-testid="scenario-ouvert">
      {entete}
      {test.erreur && <p className="rounded-controle bg-danger-50 px-3 py-2 text-sm text-danger-700">{test.erreur}</p>}
      <div className={plein ? 'min-h-0 flex-1' : 'flex h-[80vh] min-h-[480px] flex-col'}>
        {/* L'éditeur ouvre le BROUILLON s'il y en a un (lot 7) : c'est le travail en cours de l'auteur, pas
            forcément ce qui tourne. `brouillonInitial` allume le bouton « Publier » dès l'ouverture. */}
        <WorkflowBuilder
          key={workflow.id} tenantId={tenantId} workflowId={workflow.id} initialGraph={grapheEditable(workflow)}
          brouillonInitial={Boolean(workflow.draftGraph)} publieLe={workflow.publishedAt ?? null} mbaEnabled={mbaEnabled}
          rcsEnabled={rcsEnabled} emailEnabled={emailEnabled} agents={agents} membres={membres} groupes={groupes} requetes={requetes}
          onTesterBloc={ouvrirTestDepuisBloc} departs={departs ?? undefined} {...(workflow.rayon ? { rayon: workflow.rayon } : {})}
        />
      </div>
      {test.panneau}
    </div>
  );
}

type ScenarioLu = { workflow: WorkflowSummary; departs: Depart[] | null } | 'lecture' | string;

/** Le scénario lu par son identifiant : `lecture`, lui, ou le message de l'échec. */
function useScenarioLu(tenantId: string, workflowId: string): ScenarioLu {
  const t = useT();
  const [lu, setLu] = useState<ScenarioLu>('lecture');
  useEffect(() => {
    let vivant = true;
    setLu('lecture');
    getWorkflow(tenantId, workflowId)
      .then((r) => { if (vivant) setLu({ workflow: r.workflow, departs: r.departs ?? null }); })
      .catch((err: unknown) => { if (vivant) setLu(err instanceof Error ? err.message : t('Ouverture impossible', 'Unable to open')); });
    return () => { vivant = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId, workflowId]);
  return lu;
}

function CorpsDuScenario({ tenantId, lu }: { tenantId: string; lu: ScenarioLu }) {
  if (lu === 'lecture') return <Squelette forme="lignes" />;
  if (typeof lu === 'string') {
    return <p className="rounded-controle bg-danger-50 px-3 py-2 text-sm text-danger-700" data-testid="scenario-ouvert-erreur">{lu}</p>;
  }
  return <ScenarioOuvert tenantId={tenantId} workflow={lu.workflow} departs={lu.departs} entete={null} />;
}

/**
 * LE SCÉNARIO D'UNE AUTOMATION, DÉPLIÉ SOUS SA LIGNE (Shopify, HubSpot et WooCommerce ; sous la liste entière du
 * 2026-11-20 au 2026-12-31) : ouvert par son identifiant (la route le rend quel que soit son rayon), dans le cadre
 * d'accordéon, avec son nom et ses deux « Fermer ». Une seule automation dépliée à la fois : l'appelant passe la clé de
 * celle qu'il montre, et la rend dans un `<li>` juste après celui de sa ligne.
 */
export function ScenarioDeLAutomation({ tenantId, workflowId, onFermer }: {
  tenantId: string;
  workflowId: string;
  onFermer: () => void;
}) {
  const t = useT();
  const lu = useScenarioLu(tenantId, workflowId);

  // Le scénario lu, l'écran y descend et le titre prend le focus : sous une longue liste, ou sur un petit écran, le clic
  // semblerait sinon ne rien faire (la plainte d'origine : « les gens ne voient pas »).
  const titre = useRef<HTMLHeadingElement>(null);
  const charge = typeof lu === 'object';
  useEffect(() => {
    if (!charge) return;
    titre.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    titre.current?.focus({ preventScroll: true });
  }, [charge]);

  // Le cadre est là dès le clic, avec ses deux « Fermer » : une lecture lente ou ratée se referme comme le reste.
  return (
    <AccordeonDeLigne
      prefixe="scenario-ouvert" refTitre={titre} onFermer={onFermer}
      titre={typeof lu === 'object' ? nomDuScenario(lu.workflow, t) : t('Scénario', 'Scenario')}
    >
      <CorpsDuScenario tenantId={tenantId} lu={lu} />
    </AccordeonDeLigne>
  );
}

/**
 * Le même scénario, SANS cadre : sous le dialogue de création d'un agent IA, dans l'accordéon de la ligne qui s'en sert
 * (fenêtre « Votre agent IA », 2026-12-31). Un cadre dans un cadre aurait deux jeux de « Fermer ».
 */
export function ScenarioSansCadre({ tenantId, workflowId }: { tenantId: string; workflowId: string }) {
  return <CorpsDuScenario tenantId={tenantId} lu={useScenarioLu(tenantId, workflowId)} />;
}
