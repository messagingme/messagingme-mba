'use client';

import { DONNEES_WOO, LIBELLES_DONNEES_WOO } from '@/lib/partage/woocommerce-messages';
import '@xyflow/react/dist/style.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GroupesDuBloc } from '@/lib/cible-du-bloc';
import {
  ReactFlow, Background, Controls, useNodesState, useEdgesState, addEdge,
  type Connection, type ReactFlowInstance, type OnConnectEnd,
} from '@xyflow/react';
import {
  listTemplates, listFlows, listTags, listUserFields, listUserFieldUsage, createTag, createUserField, listEmailAccounts, listEmailTemplates, listRcsMessages, publishWorkflow,
  modelesDuScenario, annulerProgrammation,
  type WorkflowGraph, type WorkflowNodeType, type TemplateSummary, type FlowSummary, type TagCount, type UserFieldDef,
  type EmailAccount, type EmailTemplate, type RcsMessage, type ModeleDeBloc, type ProgrammationVue, type ModeleCreeDepuisUnBloc,
  type TemplateParamHint,
} from '@/lib/api';
import { ModeleDuBloc } from '@/components/ModeleDuBloc';
import { useLocale, useT } from '@/lib/i18n';
import { formatDate, hourMin } from '@/lib/day';
import type { AgentResume } from '@/lib/api-agent';
import { NODE_META, NODE_ORDER, RCS_NODE_ORDER, EMAIL_NODE_ORDER, AGENT_NODE_ORDER, HTTP_NODE_ORDER, RCS_GATE_TITRE, EMAIL_GATE_TITRE, AGENT_GATE_TITRE, HTTP_GATE_TITRE, aretesApresChangementDAgent, nodeMetaOf } from '@/lib/nodeMeta';
import { isCampaignEligible, waitBeforeSessionMessage, sessionMessageAfterRcs, entryNodeOf, canalDOuvertureDuGraphe } from '@/lib/campaign-eligibility';
import { autoLayoutHorizontal } from '@/lib/workflow-layout';
import { EDGE_OPTS, toRF, fromRF, type RFNode, type RFEdge } from '@/lib/workflow-canevas';
import { flechesSuivantLesBoutons, sansSortieEnsuite, sansSortieFichier, sansSortiePasDeReponse, sortiesDeBoutons, sortiesDeClicLien } from '@/lib/workflow-sorties';
import { estPoigneeDeFamille } from '@/lib/condition-familles';
import { useEnregistrementScenario } from '@/lib/use-enregistrement-scenario';
import { ApercuBlocCtx, ModelesDeBlocCtx, ModifierModeleCtx, TemplatesCtx, TestDepuisBlocCtx, nodeTypes, edgeTypes } from '@/components/WorkflowNode';
import { ConfigPanel } from '@/components/WorkflowConfigPanel';
import { lireShopify } from '@/lib/api-shopify';
import { donneesDuScenario, type DonneeEvenement } from '@/lib/shopify-lignes';
import { estPremierBlocVerrouille } from '@/lib/partage/premier-bloc';
import { analyserFenetreConsole } from '@/lib/fenetre-console';
import type { Constat, Depart } from '@/lib/partage/fenetre-scenario';
import { Bouton } from '@/components/Bouton';
import { ink } from '@/lib/couleurs';
import { Icone } from '@/components/Icone';
import { VoileMenu } from '@/components/Flottant';
import { annoncerOuiAuCsm } from '@/lib/api-csm';
import { TESTID_CSM } from '@/lib/partage/cibles-console';

/** La clé locale de « Messages en entier » : une préférence de ce poste, jamais partagée. */
const CLE_MESSAGES_EN_ENTIER = 'mba.builder.messagesEnEntier';

function uid(): string {
  return (globalThis.crypto?.randomUUID?.() ?? `id-${Math.random().toString(36).slice(2)}-${Date.now()}`);
}

/**
 * Config de départ d'un bloc qu'on vient de créer. Partagée par les TROIS chemins de création (palette, lâcher
 * dans le vide, insertion sur une flèche) : sans ça, un bloc « Action » né d'un chemin démarrait sans
 * `actionKind` et restait un no-op silencieux tant qu'on ne l'ouvrait pas.
 */
function initialDataFor(wfType: WorkflowNodeType): Record<string, unknown> {
  if (wfType === 'action') return { wfType, actionKind: 'add_tag' };
  if (wfType === 'wait') return { wfType, delay: 1, unit: 'hours' };
  // Question : une ligne de menu VIDE au depart, pour que le menu soit visible et evident a remplir.
  // Pas d'echeance par defaut (`timeoutValue: 0`) : une question attend sans limite, comme un message
  // rapide a boutons. Poser un delai que personne n'a demande ferait partir des contacts dans une
  // branche << pas de reponse >> a leur insu.
  // 🔴 AUCUNE ligne au depart. Une ligne vide dessinerait aussitot une sortie non reliee, donc une
  // pastille rouge « ne mene nulle part » sur un bloc que personne n'a encore configure. Une alerte qui
  // s'allume avant la moindre faute apprend a ignorer les alertes. Le panneau propose « + reponse ».
  if (wfType === 'question') return { wfType, body: '', buttonLabel: '', rows: [], timeoutValue: 0, timeoutUnit: 'hours' };
  if (wfType === 'email') return { wfType, emailAccountId: '', templateId: '', to: { kind: 'literal', value: '' } };
  // Bloc agent : aucun agent choisi au départ, et AUCUNE sortie déclarée. Les sorties sont COPIÉES de la
  // fiche au moment du choix (cf. `appliquerAgent`) ; en inventer ici dessinerait des branches que l'agent
  // ne saurait pas emprunter.
  if (wfType === 'agent') return { wfType, agentId: '', agentLabel: '', sorties: [] };
  // « Aller à » : aucune cible au départ. La publication refuse un saut qui ne vise rien, l'écran le dit sur la carte.
  if (wfType === 'aller_a') return { wfType, cible: '', cibleLibelle: '' };
  return { wfType };
}

/**
 * Éditeur visuel d'un workflow (bot builder). Blocs reliés par des flèches drag-and-drop (tirer depuis le
 * point bas d'un bloc vers un autre). +/poubelle sur chaque flèche. Panneau de config par bloc. Le graphe est
 * validé/sanitisé côté serveur au save.
 *
 * 🔴 CE QUI S'ÉDITE ICI EST UN BROUILLON (lot 7, 2026-09-01). L'enregistrement automatique n'atteint plus les
 * contacts : il écrit une version de travail, et seul le bouton « Publier » la met en ligne. Avant ce lot, une
 * retouche partait en production dans la seconde, y compris pour les parcours déjà en cours.
 */
export function WorkflowBuilder({ tenantId, workflowId, initialGraph, brouillonInitial = false, publieLe = null, mbaEnabled = false, rcsEnabled = false, emailEnabled = false, agents = [], membres = null, groupes = null, requetes = null, canalExige, onPublie, onTesterBloc, departs, rayon }: { tenantId: string; workflowId: string;
  /** Ce que l'éditeur ouvre : le brouillon s'il existe, sinon la version en ligne (cf. `grapheEditable`). */
  initialGraph: WorkflowGraph;
  /** Un brouillon non publié attendait-il déjà à l'ouverture ? Pilote l'état initial du bouton « Publier ». */
  brouillonInitial?: boolean;
  /** Date de la dernière mise en ligne (ISO), null si jamais publié. */
  publieLe?: string | null;
  mbaEnabled?: boolean; rcsEnabled?: boolean; emailEnabled?: boolean; /** Agents IA ACTIFS du workspace. `null` = pas encore chargés (ou lecture en échec), `[]` = aucun : la
   *  brique « Agent IA » est grisée dans les deux cas, mais seul `[]` autorise à AFFIRMER qu'un agent n'est
   *  plus actif. */ agents?: AgentResume[] | null;
  /** Membres de l'équipe, pour le sélecteur d'affectation du bloc « passer à un humain ». */
  membres?: Array<{ id: string; name: string | null; email: string }> | null;
  /** Les groupes de l'Inbox pour le même sélecteur (lot 3 des groupes) : `null` = inconnus, rien n'est affirmé. */
  groupes?: GroupesDuBloc;
  /** Appels déclarés dans Tools > Connecteurs API, pour le bloc « Appel API ». `null` = pas encore chargés. */
  requetes?: Array<{ id: string; label: string; methode: string; chemin: string; systeme?: string }> | null;
  /**
   * LE CANAL QUE CE SCÉNARIO DOIT SAVOIR OUVRIR, quand l'éditeur est monté DEPUIS une campagne.
   *
   * 🔴 SANS LUI, LA VÉRIFICATION N'ARRIVE QU'AU RÉCAPITULATIF, c'est-à-dire après avoir construit tout un
   * scénario. Avec lui, la publication refuse tout de suite, en disant par quoi il faut ouvrir. Absent
   * (l'onglet Scénario ordinaire) : aucune exigence, un scénario n'a pas à savoir ouvrir une campagne.
   */
  canalExige?: 'whatsapp' | 'rcs';
  /** Appelé après une publication réussie. Sert à l'hôte qui doit refermer sa fenêtre et choisir le scénario. */
  onPublie?: () => void;
  /**
   * L'hôte ouvre son panneau de test SUR CE BLOC. Absent : aucun bouton lecture n'apparaît sur les blocs,
   * ce qui est le bon défaut pour un constructeur monté ailleurs que dans l'onglet Scénarios.
   */
  onTesterBloc?: (nodeId: string) => void;
  /**
   * D'où part ce scénario, fenêtre ouverte ou fermée (menu « Scénario », lot 2, `GET /workflows/:id`). Absent : un départ
   * ouvert à l'entrée, le comportement d'avant. Le builder en tire ses avertissements de fenêtre, sans jamais refuser.
   */
  departs?: readonly Depart[];
  /**
   * Le rayon du scénario (menu « Scénario ») : `shopify` propose les données de l'événement (variables d'un template,
   * `{{shopify.<clé>}}` dans un texte) ; `hubspot` les lit sur la fiche, comme le Builder (décision 38), et son premier bloc
   * dit que HubSpot l'envoie. Absent : le Builder général.
   */
  rayon?: string }) {
  const t = useT();
  const { locale } = useLocale();
  const seed = useMemo(() => toRF(initialGraph), [initialGraph]);
  const [nodes, setNodes, onNodesChangeBrut] = useNodesState<RFNode>(seed.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<RFEdge>(seed.edges);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  /**
   * 🔴 LE PREMIER BLOC D'UNE AUTOMATION (décision 13) : il ne se supprime ni au ✕, ni par le panneau, ni au clavier
   * (Retour arrière), et aucune flèche n'entre en lui. Le serveur refuse de toute façon un graphe qui le perd (422) : ces
   * gardes évitent un brouillon que l'enregistrement refuserait.
   */
  const estVerrouille = useCallback(
    (nodeId: string | null | undefined): boolean => nodes.some((n) => n.id === nodeId && estPremierBlocVerrouille(n.data as Record<string, unknown>)),
    [nodes],
  );
  const onNodesChange = useCallback<typeof onNodesChangeBrut>(
    (changes) => onNodesChangeBrut(changes.filter((c) => !(c.type === 'remove' && estVerrouille(c.id)))),
    [onNodesChangeBrut, estVerrouille],
  );
  const connexionPermise = useCallback((c: { target: string | null }) => !estVerrouille(c.target), [estVerrouille]);

  // Les données de l'événement d'un scénario Shopify : celles de sa ligne, toutes pour une copie. Une lecture en échec
  // laisse le choix sans elles (les variables déjà posées restent affichées, `SourceDeVariable`).
  const [donneesEvenement, setDonneesEvenement] = useState<DonneeEvenement[] | undefined>(undefined);
  // Le domaine de la boutique : l'adresse du bouton « Reprendre mon panier » d'un template écrit dans ce scénario.
  const [domaineBoutique, setDomaineBoutique] = useState<string | undefined>(undefined);
  useEffect(() => {
    // Une commande WooCommerce (lot 2) : ses trois données, les mêmes pour ses deux automations, lues en `{{woocommerce.<clé>}}`.
    if (rayon === 'woocommerce') {
      setDonneesEvenement(DONNEES_WOO.map((cle) => ({ cle, libelle: LIBELLES_DONNEES_WOO[cle], source: 'woocommerce' as const })));
      return;
    }
    if (rayon !== 'shopify') return;
    let vivant = true;
    lireShopify(tenantId)
      .then((v) => {
        if (!vivant) return;
        setDonneesEvenement(donneesDuScenario(v?.lignes ?? [], workflowId));
        if (v?.boutique?.domaine) setDomaineBoutique(v.boutique.domaine);
      })
      .catch(() => { if (vivant) setDonneesEvenement(donneesDuScenario([], workflowId)); });
    return () => { vivant = false; };
  }, [rayon, tenantId, workflowId]);

  // Données de config des blocs.
  // Menu « Scénario », lot 3 : la liste COMPLÈTE sert l'aperçu des blocs et la valeur d'un bloc dont le template est en
  // validation ; seuls les approuvés se proposent au choix.
  const [tousLesTemplates, setTousLesTemplates] = useState<TemplateSummary[]>([]);
  const templates = useMemo(() => tousLesTemplates.filter((x) => x.status === 'APPROVED'), [tousLesTemplates]);
  const rechargerTemplates = useCallback(() => {
    listTemplates(tenantId).then((r) => setTousLesTemplates(r.templates)).catch(() => {});
  }, [tenantId]);
  const [flows, setFlows] = useState<FlowSummary[]>([]);
  const [tags, setTags] = useState<TagCount[]>([]);
  const [fields, setFields] = useState<UserFieldDef[]>([]);
  // « Messages en entier » (Julien, 2026-11-20) : déplie le texte de tous les blocs du canevas. Retenu sur ce poste, au
  // mieux (une navigation privée ou un stockage bloqué le laissent simplement éteint).
  const [messagesEnEntier, setMessagesEnEntier] = useState(false);
  useEffect(() => {
    try { setMessagesEnEntier(window.localStorage.getItem(CLE_MESSAGES_EN_ENTIER) === 'oui'); } catch { /* stockage indisponible */ }
  }, []);
  const basculerMessagesEnEntier = useCallback(() => {
    setMessagesEnEntier((v) => {
      try { window.localStorage.setItem(CLE_MESSAGES_EN_ENTIER, v ? 'non' : 'oui'); } catch { /* stockage indisponible */ }
      return !v;
    });
  }, []);
  const apercuBloc = useMemo(() => ({ enEntier: messagesEnEntier, champs: fields }), [messagesEnEntier, fields]);
  /** Combien de fiches ont chaque champ rempli, sur combien en tout. Vide = relévé indisponible. */
  const [usageChamps, setUsageChamps] = useState<{ total: number; parChamp: Record<string, number> } | null>(null);
  const [emailAccounts, setEmailAccounts] = useState<EmailAccount[]>([]);
  const [emailTemplates, setEmailTemplates] = useState<EmailTemplate[]>([]);
  const [rcsMessages, setRcsMessages] = useState<RcsMessage[]>([]);
  useEffect(() => {
    rechargerTemplates();
    listFlows(tenantId).then((r) => setFlows(r.flows.filter((f) => f.status === 'PUBLISHED'))).catch(() => {});
    listTags(tenantId).then((r) => setTags(r.tags)).catch(() => {});
    listUserFields(tenantId).then((r) => setFields(r.fields)).catch(() => {});
    // Combien de fiches ont chaque champ rempli. Best-effort : en cas d'échec, le sélecteur affiche les
    // champs sans compteur, comme avant. Un relevé manquant ne doit pas empêcher de configurer un bloc.
    // Forme VÉRIFIÉE avant d'être posée dans l'état : une réponse inattendue (backend plus ancien, route non
    // montée, repli d'un mock) afficherait « 0/undefined fiches » dans le sélecteur. Même défense que pour
    // `listRcsMessages` juste en dessous.
    listUserFieldUsage(tenantId)
      .then((r) => { if (r && typeof r.total === 'number' && r.parChamp && typeof r.parChamp === 'object') setUsageChamps(r); })
      .catch(() => {});
    listEmailAccounts(tenantId).then((r) => setEmailAccounts(r.accounts)).catch(() => {});
    listEmailTemplates(tenantId).then((r) => setEmailTemplates(r.templates)).catch(() => {});
    // `Array.isArray` : une réponse sans le champ `messages` (backend plus ancien que le front, route non
    // montée) poserait `undefined` dans l'état, et le premier `.filter` ferait tomber TOUT le builder.
    listRcsMessages(tenantId).then((r) => { if (Array.isArray(r.messages)) setRcsMessages(r.messages); }).catch(() => {});
  }, [tenantId, rechargerTemplates]);

  /**
   * Les templates écrits depuis les blocs de ce scénario, et sa version programmée (menu « Scénario », lot 3). Sondés
   * toutes les 15 s, onglet visible, tant qu'un template est en validation ou qu'une mise en ligne est programmée : c'est
   * NOTRE base qu'on lit (le statut de Meta y arrive par le webhook et le filet), jamais Meta à chaque sondage. Une API
   * d'avant ce lot (404) : aucun état, l'éditeur se comporte comme avant.
   */
  const [modelesDeBloc, setModelesDeBloc] = useState<{ modeles: ModeleDeBloc[]; programmee: ProgrammationVue | null } | null>(null);
  const relireModeles = useCallback(() => {
    if (!workflowId) return;
    modelesDuScenario(tenantId, workflowId)
      .then((r) => {
        if (!r || !Array.isArray(r.modeles)) return;
        setModelesDeBloc((avant) => {
          // Un template vient d'être tranché : la liste de Meta change aussi (statut, aperçu).
          if (avant && avant.modeles.some((m) => m.etat === 'en_validation' && r.modeles.some((n) => n.modele === m.modele && n.langue === m.langue && n.etat !== 'en_validation'))) rechargerTemplates();
          return r;
        });
      })
      .catch(() => {});
  }, [tenantId, workflowId, rechargerTemplates]);
  useEffect(() => { relireModeles(); }, [relireModeles]);
  const aSonder = !!modelesDeBloc && (modelesDeBloc.programmee !== null || modelesDeBloc.modeles.some((m) => m.etat === 'en_validation'));
  useEffect(() => {
    if (!aSonder) return;
    const minuterie = setInterval(() => { if (document.visibilityState === 'visible') relireModeles(); }, 15_000);
    return () => clearInterval(minuterie);
  }, [aSonder, relireModeles]);
  const etatParModele = useMemo(
    () => new Map((modelesDeBloc?.modeles ?? []).map((m) => [`${m.modele}|${m.langue}`, { etat: m.etat, raison: m.raison }])),
    [modelesDeBloc],
  );
  /**
   * Le formulaire du bloc ouvert : écrire un template neuf, ou modifier celui du bloc choisi. 🔴 Le template de départ et
   * les choix de variables du bloc sont FIGÉS à l'ouverture (relecture de 3b) : recalculés à chaque rendu, un rechargement
   * de la liste par le sondage (un autre template tranché) rejouait les indices par-dessus les choix faits dans le formulaire.
   */
  const [formulaireDuBloc, setFormulaireDuBloc] = useState<{
    nodeId: string; mode: 'nouveau' | 'modifier'; initial?: TemplateSummary; sourcesDuBloc: TemplateParamHint[];
  } | null>(null);
  const ouvrirFormulaireDuBloc = (bloc: RFNode, mode: 'nouveau' | 'modifier'): void => {
    const d = bloc.data as Record<string, unknown>;
    const nom = typeof d.templateName === 'string' ? d.templateName : '';
    const initial = mode === 'modifier'
      ? tousLesTemplates.find((x) => x.name === nom && x.language === d.language) ?? tousLesTemplates.find((x) => x.name === nom)
      : undefined;
    // Les choix de variables du bloc (`node.data.variables`, lus défensivement : du JSON libre).
    const sourcesDuBloc: TemplateParamHint[] = Array.isArray(d.variables)
      ? (d.variables as Array<{ position?: unknown; source?: unknown }>).flatMap((v) => (typeof v?.position === 'number' && v.source && typeof v.source === 'object' ? [v as TemplateParamHint] : []))
      : [];
    setFormulaireDuBloc({ nodeId: bloc.id, mode, ...(initial ? { initial } : {}), sourcesDuBloc });
  };
  /** Une demande de relecture de l'état des templates, à servir APRÈS l'enregistrement du bloc patché (plus bas). */
  const [relireApresEnregistrement, setRelireApresEnregistrement] = useState(0);

  // Persiste un tag saisi inline dans un nœud « ajout de tag » (au blur) -> il apparaît tout de suite dans Contenus >
  // Tags ET dans l'autocomplétion, sans attendre l'enregistrement du workflow (best-effort ; declareTags au save = filet).
  const commitTag = useCallback(async (raw: string) => {
    const clean = raw.trim().slice(0, 64);
    if (!clean || tags.some((t) => t.tag === clean)) return;
    try { await createTag(tenantId, clean); } catch { /* best-effort */ }
    listTags(tenantId).then((r) => setTags(r.tags)).catch(() => {});
  }, [tenantId, tags]);

  /**
   * CRÉER UN CHAMP DE CONTACT SANS QUITTER LE SCÉNARIO (demande de Julien, 2026-09-11 : « il faut que je
   * puisse créer à la volée un nouveau champ, qui se répercutera bien sûr partout où c'est nécessaire, y
   * compris jusqu'au mini-CRM »).
   *
   * 🔴 IL SE RÉPERCUTE PARTOUT PAR CONSTRUCTION, pas par une synchronisation : c'est la MÊME table que le
   * mini-CRM, la même route que l'écran Contenu > Champs. Il n'y a donc rien à propager, et rien qui puisse
   * se désynchroniser. Décalque de `commitTag` juste au-dessus, qui fait le même geste pour un tag.
   *
   * ⚠️ TYPE `text`, ET C'EST UN CHOIX : le bloc JS range ce que sa fonction rend, converti en texte
   * (`enTexte`), et le bloc « Appel API » fait pareil. Proposer un choix de type ici ferait porter à
   * quelqu'un qui écrit un scénario une décision de modèle de données, pour un champ qui recevra du texte.
   * Le type se change ensuite dans Contenu > Champs, qui est fait pour ça.
   *
   * Rend la CLÉ créée (ou `null` si le nom est refusé, typiquement un doublon), pour que l'appelant la
   * sélectionne tout de suite : créer un champ puis devoir le rechercher dans la liste serait à moitié fait.
   */
  const creerChamp = useCallback(async (label: string): Promise<string | null> => {
    const propre = label.trim().slice(0, 64);
    if (propre === '') return null;
    try {
      const cree = await createUserField(tenantId, { label: propre, type: 'text' });
      setFields((prec) => (prec.some((f) => f.key === cree.key) ? prec : [...prec, cree]));
      return cree.key;
    } catch {
      // Un doublon (409) ou un nom réservé : l'appelant l'annonce, on ne devine pas à sa place.
      return null;
    }
  }, [tenantId]);

  // Une seule cible par SORTIE : relier depuis un handle déjà relié remplace l'arête existante de ce
  // (source, sourceHandle) — un bouton mène à un seul bloc suivant.
  const onConnect = useCallback((c: Connection) => setEdges((eds) => addEdge(
    { ...c, id: uid(), ...EDGE_OPTS },
    eds.filter((e) => !(e.source === c.source && (e.sourceHandle ?? null) === (c.sourceHandle ?? null))),
  )), [setEdges]);

  const addNode = useCallback((wfType: WorkflowNodeType) => {
    const id = uid();
    setNodes((ns) => [...ns, { id, type: 'wf', position: { x: 60 + (ns.length % 4) * 60, y: 60 + ns.length * 30 }, data: initialDataFor(wfType) }]);
    setSelectedId(id);
  }, [setNodes]);

  // Instance React Flow capturée à l'init (pas de ReactFlowProvider parent -> useReactFlow() indisponible) :
  // sert à screenToFlowPosition pour placer le bloc créé au lâcher de flèche.
  const rfRef = useRef<ReactFlowInstance<RFNode, RFEdge> | null>(null);

  // Crée un bloc connecté, du type DÉJÀ choisi par l'utilisateur (le panneau de droite ne type plus).
  // Réplique l'invariant « une seule arête par (source, sourceHandle) » de onConnect.
  const createConnectedNode = useCallback((wfType: WorkflowNodeType, position: { x: number; y: number }, sourceId: string, sourceHandle?: string) => {
    const nid = uid();
    setNodes((ns) => [...ns, { id: nid, type: 'wf', position, data: initialDataFor(wfType) }]);
    setEdges((eds) => addEdge(
      { id: uid(), source: sourceId, target: nid, ...(sourceHandle ? { sourceHandle } : {}), ...EDGE_OPTS },
      eds.filter((e) => !(e.source === sourceId && (e.sourceHandle ?? null) === (sourceHandle ?? null))),
    ));
    setSelectedId(nid);
  }, [setNodes, setEdges]);

  /** Choix de la NATURE d'un bloc en cours de création (lâcher dans le vide, ou + sur une flèche). */
  type Chooser =
    | { kind: 'connect'; x: number; y: number; screenX: number; screenY: number; sourceId: string; sourceHandle?: string }
    | { kind: 'insert'; edgeId: string; screenX: number; screenY: number };
  const [chooser, setChooser] = useState<Chooser | null>(null);

  /** Insère un bloc du type choisi AU MILIEU d'une flèche : source -> nouveau -> cible. */
  const insertOnEdge = useCallback((edgeId: string, wfType: WorkflowNodeType) => {
    setEdges((eds) => {
      const edge = eds.find((e) => e.id === edgeId);
      if (!edge) return eds;
      const src = nodesRef.current.find((n) => n.id === edge.source);
      const tgt = nodesRef.current.find((n) => n.id === edge.target);
      const nid = uid();
      const x = src && tgt ? (src.position.x + tgt.position.x) / 2 : 120;
      const y = src && tgt ? (src.position.y + tgt.position.y) / 2 : 120;
      setNodes((ns) => [...ns, { id: nid, type: 'wf', position: { x, y }, data: initialDataFor(wfType) }]);
      setSelectedId(nid);
      return [
        ...eds.filter((e) => e.id !== edgeId),
        // La moitié AMONT hérite du sourceHandle d'origine (une famille ou « Sinon » d'une condition, 'card:i:btn:j' d'un
        // bouton) : sans ça, insérer un bloc sur la branche « Si réunie » la déconnecterait silencieusement.
        { id: uid(), source: edge.source, target: nid, ...(edge.sourceHandle ? { sourceHandle: edge.sourceHandle } : {}), ...EDGE_OPTS },
        { id: uid(), source: nid, target: edge.target, ...EDGE_OPTS },
      ];
    });
  }, [setEdges, setNodes]);

  /** Applique le type choisi au bloc en attente de création, puis referme la liste. */
  const pickType = useCallback((wfType: WorkflowNodeType) => {
    setChooser((c) => {
      if (!c) return null;
      if (c.kind === 'connect') createConnectedNode(wfType, { x: c.x, y: c.y }, c.sourceId, c.sourceHandle);
      else insertOnEdge(c.edgeId, wfType);
      return null;
    });
  }, [createConnectedNode, insertOnEdge]);

  // Lâcher une flèche dans le VIDE ouvre la liste des natures de bloc à cet endroit ; le bloc n'est créé
  // qu'une fois la nature choisie. Un lâcher sur un handle valide est déjà géré par onConnect (state.isValid)
  // -> on ne double pas. On n'étend que depuis une SORTIE (fromHandle.type source).
  const onConnectEnd = useCallback<OnConnectEnd>((event, state) => {
    if (state.isValid) return;
    const from = state.fromNode;
    const handle = state.fromHandle;
    if (!from || handle?.type !== 'source') return;
    const rf = rfRef.current;
    if (!rf) return;
    const pt = 'changedTouches' in event ? event.changedTouches[0] : event;
    if (!pt) return;
    const p = rf.screenToFlowPosition({ x: pt.clientX, y: pt.clientY });
    // On NE DEVINE PLUS le type : on propose la liste. Le panneau de droite ne sert plus qu'à configurer,
    // donc si on choisissait à la place de l'utilisateur, il n'aurait plus aucun moyen de corriger.
    setChooser({ kind: 'connect', x: p.x - 88, y: p.y - 20, screenX: pt.clientX, screenY: pt.clientY, sourceId: from.id, ...(handle.id ? { sourceHandle: handle.id } : {}) });
  }, []);

  // `nodes` lu via une ref pour enregistrer les listeners UNE seule fois (pas de ré-abonnement à chaque drag).
  const nodesRef = useRef(nodes);
  useEffect(() => { nodesRef.current = nodes; }, [nodes]);

  // Insertion d'un bloc SUR une flèche (+) : on remplace l'arête par source->nouveau->target.
  useEffect(() => {
    // Insérer sur une flèche demande AUSSI la nature du bloc (même raison que le lâcher dans le vide).
    const onInsert = (ev: Event) => {
      const detail = (ev as CustomEvent).detail as { edgeId: string; screenX: number; screenY: number };
      setChooser({ kind: 'insert', edgeId: detail.edgeId, screenX: detail.screenX, screenY: detail.screenY });
    };
    const onDelete = (ev: Event) => {
      const edgeId = (ev as CustomEvent).detail as string;
      setEdges((eds) => eds.filter((e) => e.id !== edgeId));
    };
    /**
     * 🔴 Suppression d'une LIGNE de menu d'un bloc Question. Elle ne peut PAS se faire depuis le panneau,
     * parce qu'elle touche aux ARÊTES autant qu'aux données.
     *
     * L'index d'une ligne EST sa sortie (`row:<i>`). Retirer la 2e ligne d'un menu de 3 fait de la 3e la
     * nouvelle ligne 1 : sans remappage, le contact qui choisit « Non » part dans la branche de la réponse
     * SUPPRIMÉE, et la branche de « Non » devient inatteignable. Rien ne le signalerait : la pastille
     * d'orpheline ne regarde que les sorties NON reliées, et celle-ci l'est.
     */
    const onRowDelete = (ev: Event) => {
      const { nodeId, index } = (ev as CustomEvent).detail as { nodeId: string; index: number };
      setNodes((ns) => ns.map((n) => (n.id === nodeId
        ? { ...n, data: { ...n.data, rows: (Array.isArray(n.data.rows) ? (n.data.rows as unknown[]) : []).filter((_, j) => j !== index) } }
        : n)));
      setEdges((eds) => eds
        // L'arête de la ligne supprimée s'en va avec elle : la garder pointerait vers une branche fantôme.
        .filter((e) => !(e.source === nodeId && e.sourceHandle === `row:${index}`))
        // Les lignes SUIVANTES reculent d'un cran : leurs arêtes suivent, sinon elles désignent la voisine.
        .map((e) => {
          if (e.source !== nodeId) return e;
          const m = /^row:(\d+)$/.exec(e.sourceHandle ?? '');
          const j = m ? Number(m[1]) : -1;
          return j > index ? { ...e, sourceHandle: `row:${j - 1}` } : e;
        }));
    };
    /**
     * 🔴 CHANGER (ou effacer) l'agent d'un bloc EMPORTE les arêtes de ses anciennes règles d'arrêt.
     *
     * Sans ça, elles restent en base alors que leur poignée a disparu : invisibles à l'écran, mais bien
     * enregistrées. Et le danger n'est pas cosmétique. Un bloc agent SANS agent est un passe-plat : il suivait
     * la première arête venue, donc typiquement la branche « échec technique » d'un bloc qu'on vient de vider,
     * et y envoyait tous les contacts sans le moindre signal. Le moteur a été durci depuis (arête libre
     * seulement), mais laisser des arêtes fantômes derrière soi reste la faute que la suppression d'une ligne
     * de menu ci-dessus corrige déjà, pour exactement la même raison.
     *
     * Seules les sorties DÉCLARÉES sont concernées : les réservées ne bougent jamais d'un agent à l'autre. Elles
     * s'appellent pourtant aussi `sortie:…` : le filtre est dans `aretesApresChangementDAgent`, qui les garde.
     */
    const onAgentChange = (ev: Event) => {
      const { nodeId, codes } = (ev as CustomEvent).detail as { nodeId: string; codes: string[] };
      setEdges((eds) => aretesApresChangementDAgent(eds, nodeId, codes));
    };
    /**
     * 🔴 RETIRER UNE FAMILLE D'UN BLOC CONDITION EMPORTE SON ARÊTE, ET AUCUNE AUTRE (RC5). Même contrat que
     * `wf-agent-change` : le panneau annonce les poignées de famille qui RESTENT, et on retire les arêtes des
     * familles disparues. Une famille sort par une poignée tirée de son CODE (`true` ou `famille:<code>`), jamais
     * de sa place : retirer la deuxième ne décale pas la troisième, contrairement aux lignes de menu ci-dessus.
     * « Sinon » (`false`) et les arêtes libres ne sont jamais touchés.
     */
    const onConditionFamilles = (ev: Event) => {
      const { nodeId, poignees } = (ev as CustomEvent).detail as { nodeId: string; poignees: string[] };
      const gardees = new Set(poignees);
      setEdges((eds) => eds.filter((e) => {
        if (e.source !== nodeId) return true;
        const h = e.sourceHandle ?? '';
        return !estPoigneeDeFamille(h) || gardees.has(h);
      }));
    };
    /**
     * Décocher « Attendre un fichier » sur un bloc Question (2026-11-02) : l'attente s'éteint ET son arête « Fichier
     * reçu » s'en va, dans le même geste. Le panneau ne voit pas les arêtes, d'où l'événement, comme `wf-row-delete`.
     */
    const onFichierOff = (ev: Event) => {
      const { nodeId } = (ev as CustomEvent).detail as { nodeId: string };
      setNodes((ns) => ns.map((n) => (n.id === nodeId ? { ...n, data: { ...n.data, attendreFichier: false } } : n)));
      setEdges((eds) => sansSortieFichier(eds, nodeId));
    };
    /**
     * Un délai « pas de réponse » VALIDÉ à 0 (le champ quitté, template ou Question) : sa flèche s'en va. Jamais pendant la
     * saisie : corriger 2 en 3 au clavier passe par un champ vide, donc par 0, et retirer la flèche à ce moment-là la
     * perdait (relecture de 2b-2, rouge : une Question en production ne relançait plus personne).
     */
    const onTimeoutOff = (ev: Event) => {
      const { nodeId } = (ev as CustomEvent).detail as { nodeId: string };
      setEdges((eds) => sansSortiePasDeReponse(eds, nodeId));
    };
    // Suppression d'un bloc via son ✕ : retire le node ET ses arêtes ; déselectionne si c'était lui.
    const onNodeDelete = (ev: Event) => {
      const nodeId = (ev as CustomEvent).detail as string;
      setNodes((ns) => ns.filter((n) => n.id !== nodeId));
      setEdges((eds) => eds.filter((e) => e.source !== nodeId && e.target !== nodeId));
      setSelectedId((cur) => (cur === nodeId ? null : cur));
    };
    window.addEventListener('wf-edge-insert', onInsert);
    window.addEventListener('wf-edge-delete', onDelete);
    window.addEventListener('wf-node-delete', onNodeDelete);
    window.addEventListener('wf-row-delete', onRowDelete);
    window.addEventListener('wf-agent-change', onAgentChange);
    window.addEventListener('wf-condition-familles', onConditionFamilles);
    window.addEventListener('wf-fichier-off', onFichierOff);
    window.addEventListener('wf-timeout-off', onTimeoutOff);
    return () => {
      window.removeEventListener('wf-timeout-off', onTimeoutOff);
      window.removeEventListener('wf-fichier-off', onFichierOff);
      window.removeEventListener('wf-condition-familles', onConditionFamilles);
      window.removeEventListener('wf-edge-insert', onInsert);
      window.removeEventListener('wf-edge-delete', onDelete);
      window.removeEventListener('wf-node-delete', onNodeDelete);
      window.removeEventListener('wf-row-delete', onRowDelete);
      window.removeEventListener('wf-agent-change', onAgentChange);
    };
  }, [setEdges, setNodes, setSelectedId]);

  /** Modifie les données d'un bloc, et les flèches que ce changement emporte. */
  const patcherBloc = useCallback((nodeId: string, p: Record<string, unknown>) => {
    // `nodesRef` (plus haut) : les flèches se calculent HORS de l'updater de `setNodes`, qui doit rester pur.
    const avant = nodesRef.current.find((n) => n.id === nodeId);
    setNodes((ns) => ns.map((n) => (n.id === nodeId ? { ...n, data: { ...n.data, ...p } } : n)));
    // Menu « Scénario », lot 3 : un autre template (choisi dans la liste, ou écrit depuis le bloc) change ses boutons, et
    // ses sorties sont POSITIONNELLES. Chaque flèche suit le bouton du même texte, sinon elle part
    // (`flechesSuivantLesBoutons`) : jamais une branche décalée.
    if (avant && avant.data.wfType === 'template' && ('templateButtons' in p || 'templateCards' in p)) {
      const sortiesAvant = sortiesDeBoutons(avant.data);
      const sortiesApres = sortiesDeBoutons({ ...avant.data, ...p });
      // Les sorties « A cliqué sur le lien » suivent la MÊME règle, par le même outil (2026-11-30) : sans ça, l'arête
      // d'un bouton lien disparu resterait en base, invisible, et un clic sur le bouton qui a pris sa place suivrait
      // une branche écrite pour un autre.
      const clicsAvant = sortiesDeClicLien(avant.data);
      const clicsApres = sortiesDeClicLien({ ...avant.data, ...p });
      setEdges((eds) => flechesSuivantLesBoutons(
        flechesSuivantLesBoutons(eds, nodeId, sortiesAvant, sortiesApres), nodeId, clicsAvant, clicsApres,
      ));
    }
    // Plus aucun bouton (le dernier retiré, ou le bouton de lien coché, qui vide la liste) : « Puis, sans attendre »
    // disparaît du bloc, son arête avec (`sansSortieEnsuite`). `quickReplies` n'existe que sur un message rapide.
    if (Array.isArray(p.quickReplies) && p.quickReplies.length === 0) setEdges((eds) => sansSortieEnsuite(eds, nodeId));
  }, [setNodes, setEdges]);
  const patchSelected = useCallback((p: Record<string, unknown>) => {
    if (selectedId) patcherBloc(selectedId, p);
  }, [selectedId, patcherBloc]);

  /**
   * Un template vient d'être écrit depuis un bloc : le bloc l'envoie désormais, avec ses boutons, sans carte. Ses choix de
   * variables propres se réduisent aux données de l'événement (sources `variable`, que le template ne peut pas porter :
   * sans elles, un message Shopify partirait sans ses données) ; les autres sources ont été posées à la création du
   * template. Ses flèches suivent le texte des boutons. La liste de Meta et l'état des templates du scénario se relisent.
   */
  const surModeleCree = useCallback((nodeId: string, cree: ModeleCreeDepuisUnBloc, variablesDuBloc: TemplateParamHint[]) => {
    // Un template écrit ici n'a pas d'en-tête Document : le PDF choisi pour l'ancien (`documentUrl`) ne vaut plus.
    patcherBloc(nodeId, { templateName: cree.modele, language: cree.langue, templateButtons: cree.boutons, templateCards: [], variables: variablesDuBloc, documentUrl: '' });
    setFormulaireDuBloc(null);
    rechargerTemplates();
    // Le serveur lit l'état des templates que NOMME le brouillon ENREGISTRÉ : relire tout de suite ne verrait pas encore le
    // nouveau, et le sondage ne démarrerait pas. On relit après l'enregistrement du bloc patché (effet plus bas).
    setRelireApresEnregistrement((n) => n + 1);
  }, [patcherBloc, rechargerTemplates]);

  const deleteSelected = useCallback(() => {
    if (!selectedId || estVerrouille(selectedId)) return;
    setNodes((ns) => ns.filter((n) => n.id !== selectedId));
    setEdges((eds) => eds.filter((e) => e.source !== selectedId && e.target !== selectedId));
    setSelectedId(null);
  }, [selectedId, setNodes, setEdges, estVerrouille]);

  // Enregistrement automatique du scénario : debounce, un seul PATCH en vol, vidage au démontage et à la
  // fermeture d'onglet. Tout est dans `useEnregistrementScenario` (aucun de ces états ne touche le canevas).
  /**
   * Les codes que le serveur vient de poser, recopiés sur les blocs qui ne les portaient pas encore (RC5). Seuls les
   * blocs dont le code CHANGE sont touchés : sinon chaque enregistrement relancerait le suivant. Le premier recopiage en
   * provoque un de plus, identique, sans effet en base.
   */
  const surCodes = useCallback((codes: Map<string, string>) => {
    setNodes((ns) => (ns.some((n) => codes.has(n.id) && n.data.code !== codes.get(n.id))
      ? ns.map((n) => (codes.has(n.id) && n.data.code !== codes.get(n.id) ? { ...n, data: { ...n.data, code: codes.get(n.id) } } : n))
      : ns));
  }, [setNodes]);
  const enregistrement = useEnregistrementScenario(tenantId, workflowId, nodes, edges, brouillonInitial, surCodes);
  // ⚠️ LE HOOK REND UN OBJET NEUF À CHAQUE RENDU : toute mémoïsation qui dépend de LUI est inerte. Ses
  // fonctions, elles, sont stables (`useCallback` sans dépendance mouvante) : on dépend donc de la FONCTION
  // dont on a besoin, jamais de l'objet qui la porte. Une ref ferait le travail aussi, mais elle se lit
  // après la peinture, donc elle ajouterait une fenêtre de péremption pour rien.
  const { enregistrerMaintenant } = enregistrement;

  // Après la création d'un template depuis un bloc : vider l'enregistrement (le bloc patché part au serveur), PUIS relire
  // l'état des templates, que le serveur tire de ce brouillon.
  useEffect(() => {
    if (relireApresEnregistrement === 0) return;
    void enregistrerMaintenant().then(() => relireModeles());
  }, [relireApresEnregistrement, enregistrerMaintenant, relireModeles]);

  // Mise en ligne. Deux états seulement : en cours, et le message d'échec.
  const [publication, setPublication] = useState<{ enCours: boolean; erreur: string | null }>({ enCours: false, erreur: null });
  /** Le refus d'ouverture, quand l'éditeur est monté depuis une campagne. `null` = rien à signaler. */
  const [refusOuverture, setRefusOuverture] = useState<string | null>(null);
  /** Pourquoi le test n'a pas pu s'ouvrir. Aujourd'hui une seule cause : le brouillon n'est pas parti. */
  const [refusTest, setRefusTest] = useState<string | null>(null);
  const [publieA, setPublieA] = useState<string | null>(publieLe);
  const publier = useCallback(async () => {
    /**
     * 🔴 LA GARDE D'OUVERTURE, QUAND L'ÉDITEUR EST MONTÉ DEPUIS UNE CAMPAGNE. Une campagne part sur une
     * audience FROIDE : si son premier envoi n'est pas du canal attendu, Meta refuse la campagne ENTIÈRE,
     * pas un destinataire. Refuser ICI plutôt qu'au récapitulatif évite de construire tout un scénario
     * avant d'apprendre qu'il ne pourra pas servir.
     *
     * ⚠️ Le graphe est relu de `nodes`/`edges` plutôt que du `graphe` mémoïsé : celui-ci est déclaré plus
     * bas, le nommer dans les dépendances de ce `useCallback` le lirait avant son initialisation.
     */
    if (canalExige) {
      const ouvre = canalDOuvertureDuGraphe(fromRF(nodes, edges));
      if (ouvre !== canalExige) {
        setRefusOuverture(canalExige === 'whatsapp'
          ? t('Ce scénario ne commence pas par un modèle WhatsApp : il ne peut pas ouvrir cet étage. Mettez un bloc « Modèle » en premier, avec un modèle approuvé.',
            'This scenario does not start with a WhatsApp template: it cannot open this step. Put a “Template” block first, with an approved template.')
          : t('Ce scénario ne commence pas par un message RCS : il ne peut pas ouvrir cet étage. Mettez un bloc « Message RCS » en premier.',
            'This scenario does not start with an RCS message: it cannot open this step. Put an “RCS message” block first.'));
        return;
      }
      setRefusOuverture(null);
    }
    setPublication({ enCours: true, erreur: null });
    // 🔴 On vide D'ABORD la file d'enregistrement. L'auto-save attend 1,2 s : publier sans ça, juste après une
    // modification, mettrait en ligne le brouillon PRÉCÉDENT, et l'écran affirmerait pourtant « publié ».
    const propre = await enregistrement.enregistrerMaintenant();
    if (!propre) {
      setPublication({ enCours: false, erreur: t('Modifications pas encore enregistrées : rien n’a été publié.', 'Changes not saved yet: nothing was published.') });
      return;
    }
    try {
      const rep = await publishWorkflow(tenantId, workflowId);
      if (rep.programmee) {
        // 202 (lot 3) : un template écrit depuis un bloc attend Meta ; la mise en ligne est PROGRAMMÉE. Rien n'est en ligne
        // de neuf : le brouillon reste un brouillon, et le bandeau dit ce qui attend.
        setPublication({ enCours: false, erreur: null });
        relireModeles();
        return;
      }
      setPublieA(rep.publishedAt);
      enregistrement.marquerPublie();
      setPublication({ enCours: false, erreur: null });
      relireModeles();
      onPublie?.();
      // Publié : le CSM qui a ouvert cet éditeur pour sa publication enchaîne de lui-même (parité des deux CSM, lot 6).
      annoncerOuiAuCsm({ scenario_id: workflowId });
    } catch (err) {
      setPublication({ enCours: false, erreur: err instanceof Error ? err.message : t('Publication impossible', 'Could not publish') });
    }
  }, [tenantId, workflowId, enregistrement, t, canalExige, nodes, edges, onPublie, relireModeles]);

  /**
   * 🔴 ON VIDE LA FILE D'ENREGISTREMENT AVANT D'OUVRIR LE PANNEAU, et c'est la seule chose qui rend le
   * bouton juste sur un bloc qu'on vient de poser. Le lien fait jouer le BROUILLON tel que le SERVEUR le
   * connaît ; l'enregistrement automatique attend 1,2 s. Sans ce vidage, tester dans la seconde qui suit une
   * modification ferait jouer la version PRÉCÉDENTE, et l'écran n'en dirait rien. Même raison, et même
   * geste, que pour « Publier ».
   *
   * ⚠️ ET UN ÉCHEC D'ENREGISTREMENT ARRÊTE TOUT. Ouvrir quand même donnerait un lien qui joue l'avant-dernier
   * brouillon : le testeur essaierait une version qu'il ne voit plus à l'écran, sans aucun moyen de le savoir.
   */
  const testerDepuisBloc = useCallback(async (nodeId: string): Promise<void> => {
    setRefusTest(null);
    if (!(await enregistrerMaintenant())) {
      setRefusTest(t('Modifications pas encore enregistrées : le test n’a pas été ouvert, il aurait joué la version précédente.',
        'Changes not saved yet: the test was not opened, it would have played the previous version.'));
      return;
    }
    onTesterBloc?.(nodeId);
  }, [enregistrerMaintenant, onTesterBloc, t]);

  // Mémoïsé : la valeur d'un contexte re-rend TOUS ses consommateurs quand elle change d'identité, et ici
  // les consommateurs sont tous les blocs du canevas.
  //
  // 🔴 ET LA MÉMOÏSATION A ÉTÉ INERTE DEUX FOIS (revue finale, puis sa seconde passe, 2026-09-16). D'abord
  // parce qu'elle dépendait de `enregistrement`, que le hook recrée à chaque rendu. Puis, une fois cela
  // corrigé, parce que `onTesterBloc` arrivait comme une flèche écrite EN LIGNE dans le JSX du parent : à
  // chaque rendu de la page, l'identité changeait quand même, et tous les blocs re-rendaient. Les DEUX
  // moitiés doivent tenir, et la seconde vit chez l'appelant (`web/app/workflows/page.tsx`).
  const rappelTest = useMemo(
    () => (onTesterBloc ? (nodeId: string) => { void testerDepuisBloc(nodeId); } : null),
    [onTesterBloc, testerDepuisBloc],
  );

  /**
   * « Modifier » sur le message déplié d'un bloc template : le même formulaire que « Modifier ce template ». 🔴 STABLE (la
   * valeur d'un contexte re-rend tous les blocs) : la fonction du moment est lue dans une référence, l'identité ne change
   * qu'avec `workflowId` (sans scénario enregistré, aucun template ne s'écrit depuis un bloc).
   */
  const ouvrirModification = useRef<(nodeId: string) => void>(() => {});
  ouvrirModification.current = (nodeId: string) => {
    const bloc = nodes.find((n) => n.id === nodeId);
    if (bloc) { setSelectedId(nodeId); ouvrirFormulaireDuBloc(bloc, 'modifier'); }
  };
  const rappelModifier = useMemo(() => (workflowId ? (nodeId: string) => ouvrirModification.current(nodeId) : null), [workflowId]);

  const selected = nodes.find((n) => n.id === selectedId) ?? null;

  // Bloc RACINE (sans arête entrante) + éligibilité CAMPAGNE, calculée avec le MÊME helper que le sélecteur de
  // campagne (source unique : `isCampaignEligible`). Depuis le 2026-08-15, la règle porte sur ce qui OUVRE et
  // non sur la racine : « tag -> template » est éligible. L'avertissement reste posé sur la racine, faute d'un
  // bloc fautif unique (l'inéligibilité peut venir d'une branche, d'une attente ou d'une ambiguïté).
  // Mémoïsé : ces calculs ne dépendent QUE du graphe, alors que le composant re-rend aussi sur la
  // sélection, l'ouverture du chooser, le statut de sauvegarde ou l'arrivée des templates.
  const graphe = useMemo(() => fromRF(nodes, edges), [nodes, edges]);
  // `entryNodeOf` porte déjà cette règle (« bloc sans arête entrante, sinon le premier »), elle est testée, et
  // elle sert juste en dessous à juger l'éligibilité : la réécrire ici en ferait une seconde version.
  const rootNodeId = entryNodeOf(graphe)?.id ?? null;
  const campaignEligible = nodes.length === 0 || isCampaignEligible(graphe);
  // Montage qui ne partira JAMAIS : attente >= 24 h puis message hors template. Nommé au constructeur plutôt
  // que découvert par le silence en production. N'empêche PAS l'enregistrement (le builder sauve en continu).
  const montageImpossible = useMemo(() => waitBeforeSessionMessage(graphe), [graphe]);
  // FORMULAIRE derrière un bloc RCS : un WhatsApp Flow n'a pas d'équivalent RCS, il part donc forcément par
  // WhatsApp, où la fenêtre est fermée si l'échange s'est fait en RCS. (Un message rapide, lui, suit le canal
  // du parcours : il n'est plus concerné.) Signalé, jamais interdit.
  const sessionApresRcs = useMemo(() => sessionMessageAfterRcs(graphe), [graphe]);
  // LA FENÊTRE AU DÉPART (menu « Scénario », lot 2, décisions 11 et 16) : un message de session atteint fenêtre fermée,
  // depuis chaque départ que le serveur a donné. Un bandeau par constat, jamais un refus. Le message que « Ce montage ne
  // partira pas » nomme déjà n'est pas redit.
  const constatsFenetre = useMemo(
    () => analyserFenetreConsole(graphe, departs ?? []).filter((c) => c.noeudId !== montageImpossible?.messageNodeId),
    [graphe, departs, montageImpossible],
  );
  const nomDuBloc = (id: string): string => {
    const n = nodes.find((x) => x.id === id);
    const propre = String(n?.data?.name ?? '').trim();
    return propre || t(...nodeMetaOf(((n?.data?.wfType as WorkflowNodeType) ?? 'template')).label);
  };
  /**
   * CE QUE FAIT L'ATTENTE, dit en une phrase juste pour les trois modes.
   *
   * ⚠️ L'avertissement disait « attend 24 h ou plus » et conseillait de « raccourcir l'attente ». Depuis les
   * modes datés (2026-09-08), les deux sont faux : « jusqu'à demain 9 h » peut ne durer que huit heures, et
   * il n'y a rien à raccourcir, c'est le MODE qu'il faut changer. Un texte faux dans un avertissement envoie
   * l'opérateur chercher un réglage qui n'existe pas.
   */
  const attenteDite = (id: string): { quoi: string; remede: string } => {
    const n = nodes.find((x) => x.id === id);
    const mode = String((n?.data as Record<string, unknown> | undefined)?.waitMode ?? 'delai');
    return mode === 'date' || mode === 'heures_ouvrees'
      ? {
        quoi: t('retient le parcours pour une durée qu’on ne connaît pas d’avance', 'holds the parcours for a length not known in advance'),
        remede: t('Remplacez ce bloc par un envoi de template, ou repassez l’attente en délai court.', 'Replace that block with a template, or switch the wait back to a short delay.'),
      }
      : {
        quoi: t('attend 24 h ou plus', 'waits 24h or more'),
        remede: t('Remplacez ce bloc par un envoi de template, ou raccourcissez l’attente.', 'Replace that block with a template, or shorten the wait.'),
      };
  };

  /**
   * La phrase d'un constat de fenêtre, qui dit quoi faire. Le français nomme ce qui lance le scénario (`raison`, écrite
   * par le serveur en français) ; l'anglais s'en passe plutôt que de mêler les deux langues.
   */
  const phraseFenetre = (c: Constat): string => {
    const nom = nomDuBloc(c.noeudId);
    const quand = c.depart.fenetre === 'fermee' && c.depart.raison !== '' ? ` quand ${c.depart.raison} lance ce scénario` : '';
    if (c.raison === 'saut_fenetre_fermee') {
      return t(
        `« ${nom} » mène vers un autre scénario sans que le client ait répondu${quand} : le premier message de ce scénario doit être un template.`,
        `“${nom}” leads to another scenario before the customer has replied: that scenario’s first message must be a template.`,
      );
    }
    return c.depart.fenetre === 'fermee'
      ? t(
        `« ${nom} » part sans que le client ait répondu${quand} : WhatsApp n’accepte alors qu’un template. Remplacez ce bloc par un template, ou placez-le après une réponse du client.`,
        `“${nom}” is sent before the customer has replied: WhatsApp then only accepts a template. Replace this block with a template, or place it after a reply from the customer.`,
      )
      : t(
        `« ${nom} » part plus de 24 h après le dernier message du client : WhatsApp n’accepte alors qu’un template. Remplacez ce bloc par un template, ou raccourcissez l’attente.`,
        `“${nom}” is sent more than 24h after the customer’s last message: WhatsApp then only accepts a template. Replace this block with a template, or shorten the wait.`,
      );
  };
  const alerteDuBlocChoisi = selected ? constatsFenetre.find((c) => c.noeudId === selected.id) : undefined;

  // Auto-arranger : recalcule les positions (couches horizontales) et recadre. Le changement de position est
  // capté par l'auto-save existant (effet sur [nodes, edges]) -> persistance automatique, aucun appel API dédié.
  function autoArrange() {
    const layout = autoLayoutHorizontal(
      nodes.map((n) => ({ id: n.id })),
      edges.map((e) => ({ source: e.source, target: e.target })),
    );
    setNodes((ns) => ns.map((n) => { const p = layout.get(n.id); return p ? { ...n, position: p } : n; }));
    requestAnimationFrame(() => rfRef.current?.fitView({ padding: 0.2, duration: 300 }));
  }

  // Les blocs proposables, DÉRIVÉS des trois listes de `nodeMeta.ts` avec leur grisage. Une seule construction,
  // consommée par la palette ET par le menu du fil : c'est leur divergence qui a rendu email et RCS
  // inatteignables au fil. Ne pas réintroduire une liste écrite à la main ici.
  // Un agent ACTIF au moins : sans lui, le bloc ne pourrait tenir aucune conversation.
  const agentEnabled = (agents ?? []).length > 0;
  // Un appel déclaré au moins : sans lui, le bloc n'aurait rien à désigner.
  const httpEnabled = (requetes ?? []).length > 0;
  const choixBlocs: Array<{ nt: WorkflowNodeType; actif: boolean; titre: string | undefined }> = [
    ...NODE_ORDER.map((nt) => ({ nt, actif: true, titre: undefined })),
    ...RCS_NODE_ORDER.map((nt) => ({ nt, actif: rcsEnabled, titre: rcsEnabled ? undefined : t(...RCS_GATE_TITRE) })),
    ...EMAIL_NODE_ORDER.map((nt) => ({ nt, actif: emailEnabled, titre: emailEnabled ? undefined : t(...EMAIL_GATE_TITRE) })),
    ...AGENT_NODE_ORDER.map((nt) => ({ nt, actif: agentEnabled, titre: agentEnabled ? undefined : t(...AGENT_GATE_TITRE) })),
    ...HTTP_NODE_ORDER.map((nt) => ({ nt, actif: httpEnabled, titre: httpEnabled ? undefined : t(...HTTP_GATE_TITRE) })),
  ];

  return (
    <div className="flex flex-col gap-3 lg:h-full">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-ink-500">{t('Créer un bloc :', 'Create a block:')}</span>
        {NODE_ORDER.map((nt) => (
          <button key={nt} data-testid={`add-node-${nt}`} onClick={() => addNode(nt)} className="inline-flex items-center gap-1 rounded-controle border border-ink-200 px-2 py-1 text-xs text-brand-600 hover:bg-brand-50">
            <Icone nom={NODE_META[nt].icone} taille="petite" />{t(...NODE_META[nt].label)}
          </button>
        ))}
        {/* Bloc RCS : GRISÉ + non cliquable tant qu'aucun agent RCS n'est rattaché au tenant. Le canal est
            complet côté outil, mais rien ne peut partir avant qu'un agent soit déposé et approuvé par Google
            et les opérateurs. Le bloc reste visible pour préparer ses scénarios. */}
        {RCS_NODE_ORDER.map((nt) => (
          <button
            key={nt}
            data-testid={`add-node-${nt}`}
            onClick={() => { if (rcsEnabled) addNode(nt); }}
            disabled={!rcsEnabled}
            title={rcsEnabled ? undefined : t(...RCS_GATE_TITRE)}
            className="inline-flex items-center gap-1 rounded-controle border border-ink-200 px-2 py-1 text-xs text-ink-500 disabled:cursor-not-allowed disabled:opacity-60 enabled:text-brand-600 enabled:hover:bg-brand-50"
          >
            <Icone nom={NODE_META[nt].icone} taille="petite" />{t(...NODE_META[nt].label)}
          </button>
        ))}
        {/* Bloc Email : GRISÉ + non cliquable tant qu'aucune boîte SMTP n'est connectée (menu Compte > Boîtes
            email). Même doctrine que le bloc RCS ci-dessus. */}
        {EMAIL_NODE_ORDER.map((nt) => (
          <button
            key={nt}
            data-testid={`add-node-${nt}`}
            onClick={() => { if (emailEnabled) addNode(nt); }}
            disabled={!emailEnabled}
            title={emailEnabled ? undefined : t(...EMAIL_GATE_TITRE)}
            className="inline-flex items-center gap-1 rounded-controle border border-ink-200 px-2 py-1 text-xs text-ink-500 disabled:cursor-not-allowed disabled:opacity-60 enabled:text-brand-600 enabled:hover:bg-brand-50"
          >
            <Icone nom={NODE_META[nt].icone} taille="petite" />{t(...NODE_META[nt].label)}
          </button>
        ))}
        {/* Bloc Agent IA : GRISÉ + non cliquable tant qu'aucun agent n'est actif (menu AI Agent). Même
            doctrine que les deux blocs ci-dessus. */}
        {AGENT_NODE_ORDER.map((nt) => (
          <button
            key={nt}
            data-testid={`add-node-${nt}`}
            onClick={() => { if (agentEnabled) addNode(nt); }}
            disabled={!agentEnabled}
            title={agentEnabled ? undefined : t(...AGENT_GATE_TITRE)}
            className="inline-flex items-center gap-1 rounded-controle border border-ink-200 px-2 py-1 text-xs text-ink-500 disabled:cursor-not-allowed disabled:opacity-60 enabled:text-brand-600 enabled:hover:bg-brand-50"
          >
            <Icone nom={NODE_META[nt].icone} taille="petite" />{t(...NODE_META[nt].label)}
          </button>
        ))}
        {/* Bloc Appel API : GRISÉ tant qu'aucun appel n'est déclaré dans Tools > Connecteurs API. */}
        {HTTP_NODE_ORDER.map((nt) => (
          <button
            key={nt}
            data-testid={`add-node-${nt}`}
            onClick={() => { if (httpEnabled) addNode(nt); }}
            disabled={!httpEnabled}
            title={httpEnabled ? undefined : t(...HTTP_GATE_TITRE)}
            className="inline-flex items-center gap-1 rounded-controle border border-ink-200 px-2 py-1 text-xs text-ink-500 disabled:cursor-not-allowed disabled:opacity-60 enabled:text-brand-600 enabled:hover:bg-brand-50"
          >
            <Icone nom={NODE_META[nt].icone} taille="petite" />{t(...NODE_META[nt].label)}
          </button>
        ))}
        <Bouton variante="secondaire" taille="petite"
          onClick={autoArrange}
          disabled={nodes.length === 0}
          title={t('Aligner les blocs automatiquement (disposition horizontale)', 'Auto-arrange blocks (horizontal layout)')}
          data-testid="workflow-autoarrange"
        >
          ⇥ {t('Auto-arranger', 'Auto-arrange')}
        </Bouton>
        {/* Indicateur d'enregistrement. Il existait déjà, mais placé en FIN de cette rangée, après une douzaine
            de boutons : sur un écran étroit il passait à la ligne et sortait du champ de vision, d'où le doute
            « est-ce que mon scénario est enregistré ». Il est désormais toujours VISIBLE (fond, bordure) et son
            état au repos DIT qu'il n'y a rien à cliquer, au lieu d'un simple « Enregistrement automatique »
            qu'on pouvait lire comme une option à activer.
            ⚠️ Ce groupe passe à la ligne quand la place manque, jamais `shrink-0` : insécable, il faisait 428 px et le
            builder débordait de 50 px au téléphone (e2e/mobile-debordement.spec.ts). Sur ordinateur, il tient sur une ligne. */}
        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
        <div className="flex shrink-0 items-center gap-2 rounded-controle border border-ink-200 bg-white px-2.5 py-1 text-xs" data-testid="workflow-autosave">
          {enregistrement.erreur ? (
            <>
              <span className="inline-flex items-center gap-1 font-medium text-danger"><Icone nom="attention" taille="petite" />{t('Échec de l’enregistrement', 'Save failed')}</span>
              <button onClick={enregistrement.enregistrer} className="font-medium text-brand-600 hover:underline">{t('réessayer', 'retry')}</button>
            </>
          ) : enregistrement.enCours ? (
            <span className="text-ink-500">{t('Enregistrement…', 'Saving…')}</span>
          ) : enregistrement.enregistreA ? (
            <span className="inline-flex items-center gap-1 text-succes-700"><Icone nom="valide" taille="petite" />{t('Brouillon enregistré à', 'Draft saved at')} {hourMin(enregistrement.enregistreA.toISOString(), locale)}</span>
          ) : (
            // ⚠️ Ce message DISAIT « aucun bouton à cliquer ». Depuis le lot 7 il y en a un, juste à côté, et
            // c'est lui qui met en ligne : promettre le contraire ferait croire qu'éditer suffit.
            // Au téléphone, la forme courte : la longue déborde de 66 px. Elle restait invisible tant qu'un
            // enregistrement inutile partait à l'ouverture et la remplaçait aussitôt (jusqu'au 2026-10-20).
            <span className="inline-flex items-center gap-1 text-ink-500"><Icone nom="valide" taille="petite" />
              <span className="sm:hidden">{t('Enregistré', 'Saved')}</span>
              <span className="hidden sm:inline">{t('Brouillon enregistré automatiquement', 'Draft saved automatically')}</span>
            </span>
          )}
        </div>
        {/* MISE EN LIGNE. Le bouton n'apparaît que s'il y a quelque chose à publier ; sinon on affiche depuis
            quand la version en cours est en ligne, parce que « rien à publier » et « jamais publié » ne sont
            pas la même situation et que la seconde mérite d'être vue. */}
        <label className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 text-xs text-ink-700" title={t('Afficher le texte entier de chaque message sur le canevas', 'Show the full text of every message on the canvas')}>
          <input type="checkbox" checked={messagesEnEntier} onChange={basculerMessagesEnEntier} data-testid="workflow-messages-en-entier" className="h-3.5 w-3.5 accent-brand-600" />
          {t('Messages en entier', 'Full messages')}
        </label>
        {enregistrement.aPublier ? (
          // L'enveloppe nomme le scénario : le CSM l'entoure quand il fait publier CE scénario (parité des deux CSM, lot 6).
          <span className="inline-flex shrink-0" data-testid={TESTID_CSM.scenarioPublier(workflowId)}>
            <Bouton taille="petite" enCours={publication.enCours}
              onClick={() => { void publier(); }}
              disabled={publication.enCours}
              data-testid="workflow-publier"
              title={t('Met cette version en ligne. Les parcours en cours basculent dessus, et il n’y a pas de retour arrière.', 'Puts this version live. Runs in progress switch to it, and there is no going back.')}
              className="shrink-0"
            >
              {publication.enCours ? t('Publication…', 'Publishing…') : t('Publier', 'Publish')}
            </Bouton>
          </span>
        ) : (
          <span className="shrink-0 rounded-controle border border-ink-200 bg-white px-2.5 py-1 text-xs text-ink-500" data-testid="workflow-publie">
            {publieA
              ? `${t('En ligne depuis le', 'Live since')} ${formatDate(publieA, locale)}`
              : t('En ligne', 'Live')}
          </span>
        )}
        </div>
      </div>

      {refusOuverture !== null && (
        <div className="rounded-carte border border-alerte-300 bg-alerte-50 px-3 py-2 text-xs text-alerte-900" data-testid="refus-ouverture">
          {refusOuverture}
        </div>
      )}

      {modelesDeBloc?.programmee && (() => {
        const p = modelesDeBloc.programmee;
        return (
          <div className="flex flex-wrap items-center gap-2 rounded-carte border border-brand-200 bg-brand-50 px-3 py-2 text-xs text-ink-900" data-testid="workflow-programmee">
            <span className="min-w-0 flex-1">
              <b>{t('Mise en ligne programmée.', 'Publication scheduled.')}</b>{' '}
              {p.attend.length > 0
                ? t(`La version publiée partira dès que Meta aura approuvé ${p.attend.map((a) => `« ${a.modele} »`).join(', ')}. Un e-mail vous le dira. D’ici là, la version précédente continue de tourner.`, `The published version goes live as soon as Meta approves ${p.attend.map((a) => `“${a.modele}”`).join(', ')}. An e-mail will tell you. Until then, the previous version keeps running.`)
                : p.campagnes.length > 0
                  ? t(`Meta a approuvé : la mise en ligne attend la fin de la campagne ${p.campagnes.map((c) => `« ${c} »`).join(', ')}. Vous pouvez aussi publier vous-même.`, `Meta approved: going live waits for the end of the campaign ${p.campagnes.map((c) => `“${c}”`).join(', ')}. You can also publish yourself.`)
                  : t('Meta a approuvé : la mise en ligne se fait dans les minutes qui viennent.', 'Meta approved: it goes live within the next few minutes.')}
            </span>
            <Bouton variante="secondaire" taille="petite" type="button" data-testid="workflow-programmee-annuler"
              onClick={() => { if (workflowId) void annulerProgrammation(tenantId, workflowId).then(relireModeles, () => relireModeles()); }}>
              {t('Annuler la mise en ligne programmée', 'Cancel the scheduled publication')}
            </Bouton>
          </div>
        );
      })()}

      {publication.erreur && (
        <div className="rounded-carte border border-danger-300 bg-danger-50 px-3 py-2 text-xs text-danger-800" data-testid="workflow-publier-erreur">
          <b>{t('Publication impossible.', 'Could not publish.')}</b> {publication.erreur}
        </div>
      )}

      {refusTest !== null && (
        <div className="rounded-carte border border-danger-300 bg-danger-50 px-3 py-2 text-xs text-danger-800" data-testid="workflow-test-bloc-erreur">
          {refusTest}
        </div>
      )}

      {montageImpossible && (() => {
        const attente = attenteDite(montageImpossible.waitNodeId);
        return (
        <div className="rounded-carte border border-alerte-300 bg-alerte-50 px-3 py-2 text-xs text-alerte-900">
          <b>{t('Ce montage ne partira pas.', 'This setup will not be sent.')}</b>{' '}
          {t(
            `Le bloc « ${nomDuBloc(montageImpossible.waitNodeId)} » ${attente.quoi}, puis « ${nomDuBloc(montageImpossible.messageNodeId)} » envoie un message hors template. Passé 24 h sans nouveau message du contact, WhatsApp n’accepte plus qu’un template. ${attente.remede}`,
            `Block “${nomDuBloc(montageImpossible.waitNodeId)}” ${attente.quoi}, then “${nomDuBloc(montageImpossible.messageNodeId)}” sends a non-template message. After 24h without a new message from the contact, WhatsApp only accepts templates. ${attente.remede}`,
          )}
        </div>
        );
      })()}

      {sessionApresRcs && (
        <div className="rounded-carte border border-alerte-300 bg-alerte-50 px-3 py-2 text-xs text-alerte-900" data-testid="alerte-session-apres-rcs">
          <b>{t('Ce montage ne partira pas toujours.', 'This setup will not always be sent.')}</b>{' '}
          {t(
            `« ${nomDuBloc(sessionApresRcs.messageNodeId)} » n’existe que sur WhatsApp (formulaire ou question) et suit le bloc RCS « ${nomDuBloc(sessionApresRcs.rcsNodeId)} » : il ne part que si le contact a écrit sur WhatsApp dans les 24 h, et une réponse en RCS ne rouvre pas cette fenêtre. Un message rapide, lui, suivrait le canal du parcours.`,
            `“${nomDuBloc(sessionApresRcs.messageNodeId)}” only exists on WhatsApp (form or question) and follows the RCS block “${nomDuBloc(sessionApresRcs.rcsNodeId)}”: it only goes out if the contact wrote on WhatsApp within 24h, and a reply on RCS does not reopen that window. A quick message would follow the run channel.`,
          )}
        </div>
      )}

      {constatsFenetre.map((c) => (
        <div key={`${c.depart.noeudId ?? 'entree'}|${c.noeudId}`} className="rounded-carte border border-alerte-300 bg-alerte-50 px-3 py-2 text-xs text-alerte-900" data-testid="alerte-fenetre" data-noeud={c.noeudId}>
          <b>{t('Fenêtre de 24 h fermée.', '24-hour window closed.')}</b> {phraseFenetre(c)}
        </div>
      ))}

      <div className="flex flex-col gap-3 lg:min-h-0 lg:flex-1 lg:flex-row">
        {/* `data-canevas-edition` : c'est ce qui donne aux points de liaison leur zone de prise (globals.css).
            Mesuré le 2026-08-28 : sans elle, la tolérance de visée est de ±2 px sur un point de 5,7 px. */}
        <div data-canevas-edition data-testid="workflow-canevas" className="h-[70vh] overflow-hidden rounded-carte border border-ink-200 bg-ink-50 lg:h-auto lg:min-h-0 lg:flex-1">
          <TemplatesCtx.Provider value={tousLesTemplates}>
          <ModelesDeBlocCtx.Provider value={etatParModele}>
          <TestDepuisBlocCtx.Provider value={rappelTest}>
          <ApercuBlocCtx.Provider value={apercuBloc}>
          <ModifierModeleCtx.Provider value={rappelModifier}>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onConnectEnd={onConnectEnd}
            isValidConnection={connexionPermise}
            onInit={(inst) => { rfRef.current = inst; }}
            onNodeClick={(_, n) => setSelectedId(n.id)}
            onPaneClick={() => setSelectedId(null)}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            defaultEdgeOptions={EDGE_OPTS}
            // Rayon d'accrochage élargi : par défaut il faut lâcher la flèche à 20 px du petit point d'entrée
            // du bloc visé, sinon rien ne se passe et l'éditeur a l'air cassé. Lâcher SUR le bloc suffit.
            connectionRadius={60}
            fitView
            proOptions={{ hideAttribution: true }}
          >
            <Background color={ink[200]} gap={18} />
            <Controls showInteractive={false} />
          </ReactFlow>
          </ModifierModeleCtx.Provider>
          </ApercuBlocCtx.Provider>
          </TestDepuisBlocCtx.Provider>
          </ModelesDeBlocCtx.Provider>
          </TemplatesCtx.Provider>
          {/* Choix de la NATURE du bloc qu'on vient de créer. Consomme les TROIS listes de la palette, avec les
              MÊMES grisages : n'en lire qu'une rendait `email` et `rcs_message` inatteignables dès qu'on créait
              un bloc en tirant un fil, alors qu'ils étaient bien dans la palette. C'est ce qui s'est produit
              quand ces deux canaux ont été ajoutés (palette mise à jour, ce menu-ci oublié).
              Le grisage doit suivre, pas disparaître : proposer un envoi sans agent RCS ni boîte SMTP derrière,
              c'est promettre un envoi qui finira en erreur (cf. la doctrine dans `nodeMeta.ts`). */}
          {chooser && (
            <>
              <VoileMenu onClose={() => setChooser(null)} />
              <div
                data-testid="node-type-chooser"
                className="fixed z-50 w-52 rounded-carte border border-ink-200 bg-white p-1.5 shadow-mm-md"
                // Bornée à la fenêtre : lâcher une flèche en bas ou à droite du canevas sortait la liste de
                // l'écran, donc rendait le bloc impossible à choisir. La hauteur est DÉRIVÉE du nombre
                // d'entrées : la valeur en dur d'avant était calibrée pour 7 et débordait dès qu'on en ajoutait.
                style={{
                  left: Math.max(8, Math.min(chooser.screenX, (typeof window !== 'undefined' ? window.innerWidth : 1280) - 220)),
                  top: Math.max(8, Math.min(chooser.screenY, (typeof window !== 'undefined' ? window.innerHeight : 800) - (40 + choixBlocs.length * 30))),
                }}
              >
                <p className="px-2 py-1 text-xs font-medium text-ink-500">{t('Quel bloc ?', 'Which block?')}</p>
                {choixBlocs.map(({ nt, actif, titre }) => (
                  <button
                    key={nt}
                    data-testid={`node-type-${nt}`}
                    onClick={() => { if (actif) pickType(nt); }}
                    disabled={!actif}
                    title={titre}
                    className="flex w-full items-center gap-2 rounded-controle px-2 py-1.5 text-left text-xs text-ink-900 transition-colors duration-150 disabled:cursor-not-allowed disabled:text-ink-400 disabled:opacity-60 enabled:hover:bg-brand-50"
                  >
                    <Icone nom={NODE_META[nt].icone} taille="petite" />
                    <span>{t(...NODE_META[nt].label)}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        {/* 360 px : à 280, le message d'un bloc s'écrivait sur une colonne de quelques mots (2026-10-15). */}
        <div className="rounded-carte border border-ink-200 bg-white p-4 lg:w-[360px] lg:shrink-0 lg:overflow-y-auto">
          {!selected ? (
            <p className="text-sm text-ink-500">{t('Cliquez sur un bloc pour le configurer. Tirez une flèche depuis le point d’un bloc : lâchez-la sur un autre bloc pour les relier, ou dans le vide pour créer un bloc. Le ✕ en coin d’un bloc le supprime.', "Click a block to configure it. Drag an arrow from a block's dot: drop it on another block to connect, or in empty space to create a new block. The ✕ in a block's corner deletes it.")}</p>
          ) : (
            <ConfigPanel node={selected} tenantId={tenantId} workflowId={workflowId} blocsDuScenario={nodes} isRoot={selected.id === rootNodeId} campaignEligible={campaignEligible} onPatch={patchSelected} onDelete={deleteSelected} templates={templates} flows={flows} tags={tags} fields={fields} usageChamps={usageChamps} emailAccounts={emailAccounts} emailTemplates={emailTemplates} rcsMessages={rcsMessages} agents={agents} membres={membres} groupes={groupes} requetes={requetes} onCommitTag={commitTag} onCreerChamp={creerChamp} mbaEnabled={mbaEnabled} alerteFenetre={alerteDuBlocChoisi ? phraseFenetre(alerteDuBlocChoisi) : null}
              tousLesTemplates={tousLesTemplates} modelesDeBloc={etatParModele}
              {...(donneesEvenement ? { donneesEvenement } : {})}
              {...(rayon ? { rayon } : {})}
              {...(workflowId ? { onEcrireModele: (mode: 'nouveau' | 'modifier') => ouvrirFormulaireDuBloc(selected, mode) } : {})} />
          )}
        </div>
      </div>

      {/* Écrire ou modifier le template d'un bloc (lot 3) : monté hors du canevas, au-dessus de tout. */}
      {formulaireDuBloc && workflowId && (() => {
        const bloc = nodes.find((n) => n.id === formulaireDuBloc.nodeId);
        if (!bloc) return null;
        const { initial, sourcesDuBloc } = formulaireDuBloc;
        return (
          <ModeleDuBloc
            tenantId={tenantId}
            workflowId={workflowId}
            nodeId={bloc.id}
            {...(initial ? { initial } : {})}
            {...(sourcesDuBloc.length > 0 ? { sourcesDuBloc } : {})}
            {...(donneesEvenement ? { donneesEvenement } : {})}
            {...(domaineBoutique ? { domaineBoutique } : {})}
            enregistrerMaintenant={enregistrerMaintenant}
            onCree={(cree, v) => surModeleCree(bloc.id, cree, v)}
            onClose={() => setFormulaireDuBloc(null)}
          />
        );
      })()}
    </div>
  );
}
