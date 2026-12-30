'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import type { Session } from '@/lib/session';
import { useLocale, useT } from '@/lib/i18n';
import { dateHeure } from '@/lib/day';
import {
  listAutomations, createAutomation, updateAutomation, deleteAutomation, listWorkflows, listHubspotDealStages,
  listUserFields, estEnLigne, getWorkflow,
  type Automation, type AutomationTriggerKind, type WorkflowSummary, type HubspotDealPipeline, type UserFieldDef,
} from '@/lib/api';
import {
  RELANCE_PAR_DEFAUT, blocsDInvitation, configDeRelance, delaiDeRelanceValide, idsDuScenario, memeRelance, reglageDeRelance,
  type BlocDInvitation, type ReglageRelance, type UniteRelance,
} from '@/lib/relance-calendly';
import { RELANCE_DELAI_MAX_MINUTES, RELANCE_DELAI_MIN_MINUTES } from '@/lib/partage/relance-calendly';
import { listActionsAgent, type ActionAgentMenu } from '@/lib/api/integrations';
import { lireCalendly } from '@/lib/api-calendly';
import { estDeclencheurCalendly } from '@/lib/partage/automations';
import { declencheurAEnvoyer } from '@/lib/declencheur-a-envoyer';
import { useFermeture } from '@/lib/use-offre';
import { nomDeLOffre, offreQuiOuvre } from '@/lib/offre';
import { Bouton } from '@/components/Bouton';
import { IntroPage, TitrePage } from '@/components/TitrePage';
import { BoutonConfirme } from '@/components/Confirmation';
import { Squelette } from '@/components/Squelette';
import { erreurDeChargement } from '@/lib/http';
import { Icone } from '@/components/Icone';
import { EditeurFiltreAnalyse, type FiltreAnalyseValide } from '@/components/EditeurFiltreAnalyse';
import { champsPourOperateurs, decrireFiltreAnalyse, filtreAnalyseParDefaut } from '@/lib/champs-fiche';
import { useChampsFiltrables } from '@/lib/use-champs-filtrables';
import { OPERATEURS_CONVERSATION_ANALYSEE, OPERATEURS_DEVIENT } from '@/lib/api/integrations';
import { LienCsm } from '@/components/DemanderAuCsm';
import { TESTID_CSM } from '@/lib/partage/cibles-console';

/**
 * SCÉNARIO > AUTOMATION > AUTRES (menu « Scénario », lot 7) : les automations qui lancent un scénario du Builder. Les
 * automations de la boutique ont leur page (`/automations/shopify`), celles de HubSpot la leur (`/automations/hubspot`) ;
 * l'adresse de celle-ci ne bouge pas.
 */
export default function AutomationsPage() {
  return <AppShell active="automations">{(session) => <AutomationsInner session={session} />}</AppShell>;
}

const inputCls = 'w-full rounded-controle border border-ink-300 px-3 py-1.5 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100';
const inputAuto = 'rounded-controle border border-ink-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100';

/** Les délais de relance proposés, en secondes : tous au-dessus du plancher des déclencheurs d'analyse (1 h), et
 *  sous la borne de la route (7 jours). `null` = le défaut du déclencheur. */
const DELAIS_RELANCE: ReadonlyArray<{ secondes: number; libelle: [string, string] }> = [
  { secondes: 3600, libelle: ['1 heure', '1 hour'] },
  { secondes: 6 * 3600, libelle: ['6 heures', '6 hours'] },
  { secondes: 24 * 3600, libelle: ['1 jour', '1 day'] },
  { secondes: 3 * 24 * 3600, libelle: ['3 jours', '3 days'] },
  { secondes: 7 * 24 * 3600, libelle: ['7 jours', '7 days'] },
];

/** Le défaut d'un déclencheur sans réglage, comme le serveur l'applique (`antiRebondParDefaut`, `AUTOMATION_COOLDOWN_SECONDS`). */
function delaiParDefaut(kind: AutomationTriggerKind): [string, string] {
  if (kind === 'risque_eleve') return ['30 jours', '30 days'];
  if (kind === 'analyse_devient') return ['7 jours', '7 days'];
  return ['1 heure', '1 hour'];
}

function AutomationsInner({ session }: { session: Session }) {
  const t = useT();
  const { locale, langue } = useLocale();
  const [items, setItems] = useState<Automation[]>([]);
  const [workflows, setWorkflows] = useState<WorkflowSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Formulaire de création OU de modification (replié tant qu'on ne clique pas « Ajouter » ou « Modifier »).
  const [creating, setCreating] = useState(false);
  // L'automation en cours de modification ; `null` = on en crée une. Elle garde son état allumé ou éteint.
  const [enEdition, setEnEdition] = useState<Automation | null>(null);
  const formulaire = useRef<HTMLDivElement | null>(null);
  const [name, setName] = useState('');
  const [triggerKind, setTriggerKind] = useState<AutomationTriggerKind>('keyword');
  const [keywords, setKeywords] = useState('');
  const [mode, setMode] = useState<'contains' | 'equals'>('contains');
  const [tag, setTag] = useState('');
  // Identifiant de la publicité Click-to-WhatsApp. VIDE = n'importe quelle pub, qui est le montage le plus
  // courant (« tout lead venu d'une pub part dans le scénario d'accueil »).
  const [adId, setAdId] = useState('');
  const [sentiment, setSentiment] = useState<'' | 'positif' | 'neutre' | 'negatif'>('negatif');
  const [unresolvedOnly, setUnresolvedOnly] = useState(false);
  // La dernière analyse (lot 3 de « Tout sur la fiche ») : la liste des champs vient du serveur, restreinte aux
  // opérateurs que chaque déclencheur accepte.
  const champsAnalyse = useChampsFiltrables(session.tenantId);
  const champsDevient = champsPourOperateurs(champsAnalyse, OPERATEURS_DEVIENT);
  const champsFiltresAnalyse = champsPourOperateurs(champsAnalyse, OPERATEURS_CONVERSATION_ANALYSEE);
  // Les déclencheurs nés d'une analyse sont à l'Entreprise seule, même si le Business analyse (`analyse_avancee` ; le serveur
  // refuse en 402) : grisés ailleurs, avec l'offre qui l'ouvre. Celui d'une automation existante reste choisi.
  const analyseFermee = useFermeture(session.tenantId, 'analyse_avancee');
  const offreAnalyse = analyseFermee ? offreQuiOuvre(analyseFermee, 'analyse_avancee') : null;
  const suffixeAnalyse = analyseFermee && offreAnalyse
    ? ` (${t(`offre ${nomDeLOffre(offreAnalyse, t)}`, `${nomDeLOffre(offreAnalyse, t)} plan`)})` : '';
  const analyseGrisee = (kind: AutomationTriggerKind) => analyseFermee != null && triggerKind !== kind;
  const [filtreDevient, setFiltreDevient] = useState<FiltreAnalyseValide | null>(null);
  const devient = filtreDevient ?? (champsDevient[0] ? filtreAnalyseParDefaut(champsDevient[0]) : null);
  const [filtresAnalyse, setFiltresAnalyse] = useState<FiltreAnalyseValide[]>([]);
  // Délai avant de relancer pour un même contact ; `null` = le défaut du déclencheur.
  const [antiRebond, setAntiRebond] = useState<number | null>(null);
  const [workflowId, setWorkflowId] = useState('');
  // Étapes de deal : chargées SEULEMENT quand on choisit ce déclencheur (elles coûtent un aller-retour
  // jusqu'à HubSpot, inutile de le payer sur chaque ouverture de l'écran). `etatEtapes` distingue « aucun
  // portail lié » d'une vraie panne : dire « connecte HubSpot » alors que le serveur a échoué serait un
  // mensonge qui enverrait chercher le problème au mauvais endroit.
  const [dealPipelines, setDealPipelines] = useState<HubspotDealPipeline[]>([]);
  const [etatEtapes, setEtatEtapes] = useState<'idle' | 'chargement' | 'ok' | 'non_connecte' | 'erreur'>('idle');
  const [dealStageKey, setDealStageKey] = useState('');
  // Déclencheur « avant une date » : seuls les champs de type DATE ET HEURE peuvent porter une échéance.
  // Proposer les autres ferait créer une automation qui ne partirait jamais, sans rien dire.
  const [champsDate, setChampsDate] = useState<UserFieldDef[]>([]);
  const [dateField, setDateField] = useState('');
  const [delai, setDelai] = useState(2);
  const [unite, setUnite] = useState<'minutes' | 'heures' | 'jours'>('heures');
  // `avant` au départ : c'est ce que ce déclencheur a toujours fait, et une automation existante rouverte
  // sans `sens` doit se réafficher telle qu'elle est, pas telle qu'on la préférerait aujourd'hui.
  const [sensDate, setSensDate] = useState<'avant' | 'apres'>('avant');
  // « Un agent IA déclenche une action » (plan du 2026-10-13) : les actions des agents de l'espace, et celle choisie.
  const [actionsAgent, setActionsAgent] = useState<ActionAgentMenu[]>([]);
  // Une lecture ratée n'est pas « aucune action » : une automation existante ne se dit alors pas « supprimée ».
  const [actionsIllisibles, setActionsIllisibles] = useState(false);
  const [actionId, setActionId] = useState('');
  // Calendly (plan du 2026-12-04) : ses trois déclencheurs ne s'offrent qu'à un espace qui a branché un compte. Une lecture
  // refusée (offre, rôle) ou ratée se lit « aucun compte » : une automation Calendly existante garde son option.
  const [calendlyBranche, setCalendlyBranche] = useState(false);
  useEffect(() => {
    let vivant = true;
    lireCalendly(session.tenantId).then((v) => { if (vivant) setCalendlyBranche(v.comptes.length > 0); }).catch(() => {});
    return () => { vivant = false; };
  }, [session.tenantId]);
  // La case « J'atteste avoir l'accord marketing… » (décisions 6 et B du 2026-11-02) : le serveur pose qui et quand.
  const [accordMarketing, setAccordMarketing] = useState(false);
  // La relance de qui n'a pas réservé (pilote Calendly du CSM, lot E) : le scénario et le bloc d'invitation, le délai. Les
  // blocs se lisent dans le scénario choisi (version publiée, puis brouillon), à chaque changement de scénario.
  const [relance, setRelance] = useState<ReglageRelance>(RELANCE_PAR_DEFAUT);
  const [blocsInvitation, setBlocsInvitation] = useState<{ etat: 'idle' | 'chargement' | 'ok' | 'erreur'; blocs: BlocDInvitation[]; ids: string[] }>({ etat: 'idle', blocs: [], ids: [] });
  useEffect(() => {
    if (triggerKind !== 'calendly_sans_rdv' || relance.invitationWorkflowId === '') {
      setBlocsInvitation({ etat: 'idle', blocs: [], ids: [] });
      return;
    }
    let vivant = true;
    setBlocsInvitation({ etat: 'chargement', blocs: [], ids: [] });
    getWorkflow(session.tenantId, relance.invitationWorkflowId)
      .then((r) => {
        if (!vivant) return;
        setBlocsInvitation({
          etat: 'ok',
          blocs: blocsDInvitation(r.workflow.graph, r.workflow.draftGraph, locale),
          ids: idsDuScenario(r.workflow.graph, r.workflow.draftGraph),
        });
      })
      .catch(() => { if (vivant) setBlocsInvitation({ etat: 'erreur', blocs: [], ids: [] }); });
    return () => { vivant = false; };
  }, [triggerKind, relance.invitationWorkflowId, session.tenantId, locale, langue]);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [a, w, f, actions] = await Promise.all([
        listAutomations(session.tenantId),
        listWorkflows(session.tenantId),
        listUserFields(session.tenantId),
        // Au mieux : une lecture ratée retire seulement ce déclencheur du menu.
        listActionsAgent(session.tenantId).then((r) => (Array.isArray(r?.actions) ? r.actions : null)).catch(() => null),
      ]);
      setItems(a.automations);
      setActionsAgent(actions ?? []);
      setActionsIllisibles(actions === null);
      setWorkflows(w.workflows);
      // Normalisation au bord du réseau : une 200 sans le champ attendu poserait `undefined` dans un état
      // typé tableau, et le premier `.map` démonterait l'écran entier.
      setChampsDate((Array.isArray(f?.fields) ? f.fields : []).filter((x) => x.type === 'datetime'));
    } catch (err) {
      setError(erreurDeChargement(err, t));
    } finally {
      setLoading(false);
    }
  }, [session.tenantId, t]);

  useEffect(() => { void load(); }, [load]);

  /**
   * Chargement PARESSEUX des étapes, une seule fois : on ne rappelle pas HubSpot chaque fois que l'admin
   * rebascule entre deux déclencheurs.
   *
   * ⚠️ Le garde-fou « déjà demandé » est une RÉFÉRENCE, pas l'état lui-même. Mettre `etatEtapes` dans les
   * dépendances créait un blocage : `setEtatEtapes('chargement')` relançait l'effet, dont le nettoyage
   * annulait la requête en vol, et l'écran restait figé sur « Lecture des étapes… » pour toujours. Trouvé par
   * le test de bout en bout, pas à la lecture.
   *
   * Seule une automation « étape de deal » EXISTANTE les lit encore : le déclencheur ne se crée plus ici (menu
   * « Scénario », lot 6c, décision 8), il se règle dans la section HubSpot, au-dessus.
   */
  const etapesDemandees = useRef(false);
  useEffect(() => {
    if (triggerKind !== 'hubspot_deal_stage' || etapesDemandees.current) return;
    etapesDemandees.current = true;
    setEtatEtapes('chargement');
    void listHubspotDealStages(session.tenantId)
      .then((r) => {
        setDealPipelines(r.pipelines);
        setEtatEtapes(r.connected ? 'ok' : 'non_connecte');
      })
      .catch(() => setEtatEtapes('erreur'));
  }, [triggerKind, session.tenantId]);

  // Étapes aplaties, chacune avec sa clé « pipeline::étape » : le sélecteur ne peut pas porter deux valeurs,
  // et il faut les DEUX (le serveur exige le pipeline, l'identifiant d'étape seul ne suffit pas).
  const etapes = dealPipelines.flatMap((p) => p.stages.map((s) => ({ ...s, cle: `${p.id}::${s.id}`, pipeline: p.label })));
  const etapeChoisie = etapes.find((s) => s.cle === dealStageKey);

  const wfName = (id: string): string => workflows.find((w) => w.id === id)?.name ?? t('scénario supprimé', 'deleted scenario');

  /**
   * Config du déclencheur, selon son type. L'étape de deal emporte son LIBELLÉ en plus des identifiants :
   * purement décoratif (la correspondance se fait sur l'identifiant, insensible à un renommage côté HubSpot),
   * mais il évite de rappeler HubSpot juste pour réafficher « Devis envoyé » dans la liste.
   */
  function configDuDeclencheur(): Record<string, unknown> {
    if (triggerKind === 'keyword') return { keywords: keywords.split(',').map((k) => k.trim()).filter((k) => k !== ''), mode };
    if (triggerKind === 'tag_added') return { tag: tag.trim() };
    if (triggerKind === 'ctwa_ad') return adId.trim() !== '' ? { adId: adId.trim() } : {};
    if (triggerKind === 'conversation_analyzed') {
      return {
        ...(sentiment !== '' ? { sentiment } : {}),
        ...(unresolvedOnly ? { unresolvedOnly: true } : {}),
        ...(filtresAnalyse.length > 0 ? { filtres: filtresAnalyse.map((f) => ({ cle: f.key, op: f.op, valeur: f.value })) } : {}),
      };
    }
    if (triggerKind === 'analyse_devient') return devient ? { cle: devient.key, op: devient.op, valeur: devient.value } : {};
    if (triggerKind === 'avant_date') return { fieldKey: dateField, delai, unite, sens: sensDate };
    if (triggerKind === 'agent_action') return { actionId };
    // La relance Calendly (lot E du pilote) : les quatre clés que la route juge. Sur une relance existante au réglage
    // inchangé, rien ne repart (`declencheurAEnvoyer`).
    if (triggerKind === 'calendly_sans_rdv') return configDeRelance(relance);
    if (triggerKind === 'hubspot_deal_stage') {
      const [pipelineId = '', stageId = ''] = dealStageKey.split('::');
      return { pipelineId, stageId, ...(etapeChoisie ? { stageLabel: etapeChoisie.label } : {}) };
    }
    return {};
  }

  /**
   * Remise à zéro COMPLÈTE du formulaire : un filtre resté collé (ressenti, « non résolue », étape) produirait une
   * automation plus restrictive que voulu, sans que rien ne le signale à l'écran. Et une case d'accord restée cochée,
   * une automation qui atteste l'accord sans que l'admin l'ait coché.
   */
  function reinitialiser() {
    setCreating(false); setEnEdition(null); setName(''); setKeywords(''); setTag(''); setWorkflowId(''); setDealStageKey('');
    setMode('contains'); setSentiment('negatif'); setUnresolvedOnly(false); setTriggerKind('keyword'); setAdId('');
    setFiltreDevient(null); setFiltresAnalyse([]); setAntiRebond(null);
    setDateField(''); setDelai(2); setUnite('heures'); setSensDate('avant'); setActionId('');
    setAccordMarketing(false); setRelance(RELANCE_PAR_DEFAUT);
  }

  /**
   * Rouvre le formulaire sur une automation existante, avec TOUT ce qu'elle porte : un champ laissé à sa valeur de
   * création écraserait la configuration enregistrée au moment d'enregistrer. Une configuration illisible retombe
   * sur le défaut du champ, comme à la création.
   */
  function ouvrirEdition(a: Automation) {
    reinitialiser();
    const c = a.triggerConfig;
    const texte = (v: unknown): string => (typeof v === 'string' ? v : '');
    setEnEdition(a);
    setCreating(true);
    setName(a.name);
    setTriggerKind(a.triggerKind);
    setWorkflowId(a.workflowId);
    setAntiRebond(a.cooldownSeconds);
    setAccordMarketing(a.accordMarketing != null);
    if (a.triggerKind === 'keyword') {
      setKeywords((Array.isArray(c.keywords) ? c.keywords : []).map(String).join(', '));
      setMode(c.mode === 'equals' ? 'equals' : 'contains');
    }
    if (a.triggerKind === 'tag_added') setTag(texte(c.tag));
    if (a.triggerKind === 'ctwa_ad') setAdId(texte(c.adId));
    if (a.triggerKind === 'conversation_analyzed') {
      const s = texte(c.sentiment);
      setSentiment(s === 'positif' || s === 'neutre' || s === 'negatif' ? s : '');
      setUnresolvedOnly(c.unresolvedOnly === true);
      const filtres = Array.isArray(c.filtres) ? (c.filtres as Array<Record<string, unknown>>) : [];
      setFiltresAnalyse(filtres.map((f) => ({ key: texte(f.cle), op: texte(f.op) as FiltreAnalyseValide['op'], value: texte(f.valeur) })));
    }
    if (a.triggerKind === 'analyse_devient' && typeof c.cle === 'string') {
      setFiltreDevient({ key: c.cle, op: texte(c.op) as FiltreAnalyseValide['op'], value: texte(c.valeur) });
    }
    if (a.triggerKind === 'avant_date') {
      setDateField(texte(c.fieldKey));
      setDelai(typeof c.delai === 'number' ? c.delai : 2);
      setUnite(c.unite === 'minutes' || c.unite === 'jours' ? c.unite : 'heures');
      setSensDate(c.sens === 'apres' ? 'apres' : 'avant');
    }
    if (a.triggerKind === 'hubspot_deal_stage') setDealStageKey(`${texte(c.pipelineId)}::${texte(c.stageId)}`);
    if (a.triggerKind === 'agent_action') setActionId(texte(c.actionId));
    if (a.triggerKind === 'calendly_sans_rdv') setRelance(reglageDeRelance(c));
    // Le formulaire vit en haut de l'écran : une ligne cliquée plus bas le laisserait hors de vue.
    requestAnimationFrame(() => formulaire.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  // La relance relue à l'ouverture : son réglage ne repart que s'il a changé (`declencheurAEnvoyer`), et une relance allumée
  // qui change prévient de ce que deviennent les invitations en attente.
  const relanceLue = enEdition?.triggerKind === 'calendly_sans_rdv' ? reglageDeRelance(enEdition.triggerConfig) : null;
  const relanceChangee = relanceLue !== null && triggerKind === 'calendly_sans_rdv'
    && delaiDeRelanceValide(relance.delai, relance.unite) && !memeRelance(relance, relanceLue);
  // Une automation qui DEVIENT relance, ou qui la QUITTE (relecture du lot E) : allumée, ce changement agit dès
  // l'enregistrement sur des invitations qu'on ne voit pas, l'écran le dit.
  const devientRelance = enEdition !== null && enEdition.triggerKind !== 'calendly_sans_rdv' && triggerKind === 'calendly_sans_rdv';
  const quitteRelance = enEdition?.triggerKind === 'calendly_sans_rdv' && triggerKind !== 'calendly_sans_rdv';
  // 🔴 La route refuse une relance qui part par son propre scénario d'invitation (chaque relance serait une invitation de
  // plus, relancée sans fin) : l'écran le dit avant l'envoi.
  const relanceSurSonInvitation = triggerKind === 'calendly_sans_rdv' && workflowId !== ''
    && workflowId.toLowerCase() === relance.invitationWorkflowId.toLowerCase();
  const delaiRelanceValide = delaiDeRelanceValide(relance.delai, relance.unite);
  // Le bloc RELU d'une relance existante, quand la liste ne le propose pas : il reste choisissable même après qu'on en a
  // choisi un autre, et l'écran dit pourquoi il n'y est pas (un bloc d'un autre type posé par Claude, ou un bloc disparu du
  // scénario, dont la relance ne repartira plus).
  const blocLu = relanceLue !== null && relanceLue.invitationWorkflowId.toLowerCase() === relance.invitationWorkflowId.toLowerCase()
    ? relanceLue.invitationNodeId : '';
  const blocLuHorsListe = blocLu !== '' && !blocsInvitation.blocs.some((b) => b.id === blocLu);
  const blocLuDisparu = blocLuHorsListe && blocsInvitation.etat === 'ok' && !blocsInvitation.ids.includes(blocLu);
  // Un rappel allumé dont le délai, le côté ou le champ change rappelle de nouveau les contacts déjà rappelés (lot D).
  const enMinutes = (d: unknown, u: unknown): number => (typeof d === 'number' ? d : Number.NaN) * (u === 'minutes' ? 1 : u === 'jours' ? 24 * 60 : 60);
  const rappelChange = enEdition?.triggerKind === 'avant_date' && triggerKind === 'avant_date' && (
    enEdition.triggerConfig.fieldKey !== dateField
    || (enEdition.triggerConfig.sens === 'apres' ? 'apres' : 'avant') !== sensDate
    || enMinutes(enEdition.triggerConfig.delai, enEdition.triggerConfig.unite) !== enMinutes(delai, unite)
  );

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      if (enEdition) {
        // Le type et la configuration partent ENSEMBLE (la route l'exige), sauf un type réglé hors de l'écran et inchangé
        // (`declencheurAEnvoyer`) ; l'état allumé ou éteint ne bouge pas.
        await updateAutomation(session.tenantId, enEdition.id, {
          name: name.trim(),
          ...declencheurAEnvoyer(enEdition.triggerKind, triggerKind, configDuDeclencheur, relanceChangee),
          workflowId,
          ...(triggerKind !== 'avant_date' && triggerKind !== 'calendly_sans_rdv' ? { cooldownSeconds: antiRebond } : {}),
          // Cochée sur une automation déjà attestée, le serveur garde le tampon d'origine.
          accordMarketing,
        });
      } else {
        await createAutomation(session.tenantId, {
          name: name.trim(),
          triggerKind,
          triggerConfig: configDuDeclencheur(),
          workflowId,
          accordMarketing,
          enabled: false, // jamais active à la création : on l'allume explicitement après relecture
          // Ni « avant une date » ni la relance n'ont d'anti-rebond : leur unicité tient à l'occurrence (`runner.ts`).
          ...(antiRebond !== null && triggerKind !== 'avant_date' && triggerKind !== 'calendly_sans_rdv' ? { cooldownSeconds: antiRebond } : {}),
        });
      }
      reinitialiser();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : enEdition ? t('Modification impossible', 'Unable to update') : t('Création impossible', 'Unable to create'));
    } finally {
      setBusy(false);
    }
  }

  async function toggle(a: Automation) {
    // Optimiste : la bascule doit être immédiate, l'erreur éventuelle recharge l'état réel.
    setItems((prev) => prev.map((x) => (x.id === a.id ? { ...x, enabled: !x.enabled } : x)));
    try {
      await updateAutomation(session.tenantId, a.id, { enabled: !a.enabled });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Modification impossible', 'Unable to update'));
      await load();
    }
  }

  async function remove(a: Automation) {
    try {
      await deleteAutomation(session.tenantId, a.id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Suppression impossible', 'Unable to delete'));
    }
  }

  // Libellé affiché = EXACTEMENT celui du sélecteur : l'admin doit relire ce qu'il a choisi, pas la valeur brute.
  const sentimentLabel = (s: string): string =>
    s === 'negatif' ? t('négatif', 'negative') : s === 'neutre' ? t('neutre', 'neutral') : s === 'positif' ? t('positif', 'positive') : s;

  const describeTrigger = (a: Automation): string => {
    if (a.triggerKind === 'keyword') {
      const words = Array.isArray(a.triggerConfig.keywords) ? (a.triggerConfig.keywords as unknown[]).map(String) : [];
      const m = a.triggerConfig.mode === 'equals' ? t('message exactement égal à', 'message exactly equals') : t('message contenant', 'message containing');
      // Les guillemets suivent la langue eux aussi : « … » en français, “…” en anglais.
      const cite = (w: string): string => t(`« ${w} »`, `“${w}”`);
      return `${m} ${words.map(cite).join(t(' ou ', ' or '))}`;
    }
    if (a.triggerKind === 'new_contact') return t('1er message d’un nouveau contact', 'first message from a new contact');
    if (a.triggerKind === 'ctwa_ad') {
      const pub = String(a.triggerConfig.adId ?? '').trim();
      return pub === ''
        ? t('le contact arrive d’une publicité WhatsApp', 'the contact comes from a WhatsApp ad')
        : t(`le contact arrive de la publicité ${pub}`, `the contact comes from ad ${pub}`);
    }
    if (a.triggerKind === 'tag_added') return `${t('étiquette « ', 'tag "')}${String(a.triggerConfig.tag ?? '')}${t(' » ajoutée', '" added')}`;
    if (a.triggerKind === 'conversation_analyzed') {
      const s = String(a.triggerConfig.sentiment ?? '');
      const filtres = Array.isArray(a.triggerConfig.filtres) ? (a.triggerConfig.filtres as Array<{ cle: string; op: string; valeur?: string }>) : [];
      const parts = [
        s !== '' ? `${t('ressenti ', 'sentiment ')}${sentimentLabel(s)}` : t('toute conversation analysée', 'any analyzed conversation'),
        a.triggerConfig.unresolvedOnly === true ? t('non résolue', 'unresolved') : '',
        ...filtres.map((f) => decrireFiltreAnalyse(f, champsAnalyse, t)),
      ].filter((x) => x !== '');
      return parts.join(', ');
    }
    if (a.triggerKind === 'analyse_devient') {
      const c = a.triggerConfig as { cle?: string; op?: string; valeur?: string };
      return `${t('la dernière analyse devient : ', 'the latest analysis becomes: ')}${decrireFiltreAnalyse({ cle: String(c.cle ?? ''), op: String(c.op ?? ''), valeur: c.valeur }, champsAnalyse, t)}`;
    }
    if (a.triggerKind === 'avant_date') {
      const c = a.triggerConfig as { fieldKey?: string; delai?: number; unite?: string; sens?: string };
      const champ = champsDate.find((f) => f.key === c.fieldKey)?.label ?? String(c.fieldKey ?? '');
      // Une automation d'avant le 2026-09-08 n'a pas de `sens` : elle se lit « avant », ce qu'elle fait.
      const sens = c.sens === 'apres' ? t('après', 'after') : t('avant', 'before');
      return `${String(c.delai ?? '')} ${String(c.unite ?? '')} ${sens} « ${champ} »`;
    }
    if (a.triggerKind === 'risque_eleve') return t('le risque de désengagement d’un contact devient élevé', 'a contact’s disengagement risk becomes high');
    if (a.triggerKind === 'calendly_rdv_pris') return t('un rendez-vous Calendly est pris', 'a Calendly meeting is booked');
    if (a.triggerKind === 'calendly_rdv_deplace') return t('un rendez-vous Calendly est déplacé', 'a Calendly meeting is rescheduled');
    if (a.triggerKind === 'calendly_rdv_annule') return t('un rendez-vous Calendly est annulé', 'a Calendly meeting is canceled');
    if (a.triggerKind === 'calendly_sans_rdv') {
      const c = a.triggerConfig as { invitationWorkflowId?: string; delai?: number; unite?: string };
      const invitation = workflows.find((w) => w.id === c.invitationWorkflowId)?.name;
      const unite = c.unite === 'minutes' ? t('minutes', 'minutes') : c.unite === 'jours' ? t('jours', 'days') : t('heures', 'hours');
      return t(
        `aucun rendez-vous Calendly ${String(c.delai ?? '')} ${unite} après l’invitation du scénario « ${invitation ?? t('supprimé', 'deleted')} »`,
        `no Calendly meeting ${String(c.delai ?? '')} ${unite} after the invitation of scenario "${invitation ?? t('supprimé', 'deleted')}"`,
      );
    }
    if (a.triggerKind === 'agent_action') {
      const action = actionsAgent.find((x) => x.id === a.triggerConfig.actionId);
      if (action) return t(`l’agent IA ${action.agent} déclenche l’action « ${action.nom} »`, `AI agent ${action.agent} triggers the action “${action.nom}”`);
      return actionsIllisibles
        ? t('un agent IA déclenche une action', 'an AI agent triggers an action')
        : t('une action d’agent IA supprimée', 'a deleted AI agent action');
    }
    if (a.triggerKind === 'hubspot_deal_stage') {
      // Le libellé n'est qu'un souvenir de ce qui a été choisi : s'il manque (automation créée par API), on
      // le dit plutôt que d'afficher un identifiant opaque qui ne parlerait à personne.
      const etape = String(a.triggerConfig.stageLabel ?? '').trim();
      return etape !== ''
        ? t(`un deal HubSpot atteint « ${etape} »`, `a HubSpot deal reaches "${etape}"`)
        : t('un deal HubSpot atteint l’étape configurée', 'a HubSpot deal reaches the configured stage');
    }
    return a.triggerKind;
  };

  const canSubmit = name.trim() !== '' && workflowId !== ''
    && (triggerKind !== 'keyword' || keywords.trim() !== '')
    && (triggerKind !== 'tag_added' || tag.trim() !== '')
    && (triggerKind !== 'hubspot_deal_stage' || dealStageKey !== '')
    && (triggerKind !== 'avant_date' || (dateField !== '' && Number.isInteger(delai) && delai > 0))
    && (triggerKind !== 'analyse_devient' || devient !== null)
    // L'action doit exister : un identifiant d'action supprimée passerait la forme et ne partirait jamais.
    && (triggerKind !== 'agent_action' || actionsAgent.some((x) => x.id === actionId))
    && (triggerKind !== 'calendly_sans_rdv' || (
      relance.invitationWorkflowId !== '' && relance.invitationNodeId !== '' && delaiRelanceValide && !relanceSurSonInvitation
    ));

  return (
    <div className="space-y-5 p-4">
      <div>
        <TitrePage>{t('Autres automations', 'Other automations')}</TitrePage>
        <IntroPage>
          {t(
            'Lancez un scénario sur un événement, sans campagne. Jamais sur une conversation qu’un opérateur a prise en main.',
            'Start a scenario on an event, without a campaign. Never on a conversation an operator has taken over.',
          )}
        </IntroPage>
        {/* La fenêtre WhatsApp dépend du message reçu, pas seulement du nom du déclencheur : mot-clé et nouveau
            contact peuvent aussi venir de RCS, tandis qu'une publicité WhatsApp suit bien un message entrant. */}
        <p className="mt-2 max-w-prose text-xs text-ink-500">
          {t(
            'Pour un mot-clé, un nouveau contact ou une arrivée depuis une publicité WhatsApp, si le client vient d’écrire sur WhatsApp, le scénario peut commencer par un message rapide ou un formulaire. Pour les autres événements, il doit commencer par un template.',
            'For a keyword, new contact or arrival from a WhatsApp ad, if the customer has just written on WhatsApp, the scenario may start with a quick message or a form. For other events, it must start with a template.',
          )}
        </p>
      </div>

      {error && <p className="rounded-controle bg-danger-50 px-3 py-2 text-sm text-danger-700">{error}</p>}

      {!creating ? (
        <Bouton onClick={() => { reinitialiser(); setCreating(true); }} data-testid="automation-add">
          <Icone nom="ajouter" />{t('Ajouter une automation', 'Add an automation')}
        </Bouton>
      ) : (
        <div ref={formulaire} data-testid="automation-form" className="max-w-formulaire space-y-3 rounded-carte border border-ink-200 bg-white p-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-ink-900">{t('Nom (interne)', 'Name (internal)')}</label>
            <input value={name} onChange={(e) => setName(e.target.value)} data-testid="automation-name" className={inputCls} placeholder={t('Demande de RDV', 'Appointment request')} />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-ink-900">{t('Quand…', 'When…')}</label>
            <select value={triggerKind} onChange={(e) => setTriggerKind(e.target.value as AutomationTriggerKind)} data-testid="automation-trigger" className={inputCls}>
              <option value="keyword">{t('le client envoie un mot-clé', 'the customer sends a keyword')}</option>
              <option value="new_contact">{t('un nouveau contact écrit pour la 1re fois', 'a new contact writes for the first time')}</option>
              <option value="tag_added">{t('une étiquette est posée sur un contact', 'a tag is added to a contact')}</option>
              <option value="conversation_analyzed" disabled={analyseGrisee('conversation_analyzed')}>{t('une conversation vient d’être analysée', 'a conversation has just been analyzed')}{suffixeAnalyse}</option>
              {/* 🔴 « Changement d'étape HubSpot » NE SE CRÉE PLUS ICI (menu « Scénario », lot 6c, décision 8) : il vit
                  dans la section HubSpot, au-dessus, où chaque étape a son scénario. Une automation EXISTANTE de ce type
                  reste lisible et modifiable (la bascule de l'API l'éteint) : son option reste, et elle seule. Le
                  grisage après sélection RESTE : il attrape un portail dont les étapes ne remontent plus. */}
              {enEdition?.triggerKind === 'hubspot_deal_stage' && (
                <option value="hubspot_deal_stage" disabled={etatEtapes === 'non_connecte'} data-testid="automation-trigger-deal">
                  {etatEtapes === 'non_connecte'
                    ? t('un deal HubSpot atteint une étape (HubSpot non connecté)', 'a HubSpot deal reaches a stage (HubSpot not connected)')
                    : t('un deal HubSpot atteint une étape', 'a HubSpot deal reaches a stage')}
                </option>
              )}
              <option value="avant_date">{t('un délai avant ou après une date enregistrée', 'a delay before or after a stored date')}</option>
              <option value="ctwa_ad">{t('le contact arrive d’une publicité WhatsApp', 'the contact comes from a WhatsApp ad')}</option>
              <option value="risque_eleve">{t('le risque de désengagement d’un contact devient élevé', 'a contact’s disengagement risk becomes high')}</option>
              {/* Offert dès qu'un compte Calendly est branché (Tools > Intégrations), et toujours pour une automation qui en a déjà un. */}
              {(calendlyBranche || estDeclencheurCalendly(triggerKind)) && (
                <>
                  <option value="calendly_rdv_pris">{t('un rendez-vous Calendly est pris', 'a Calendly meeting is booked')}</option>
                  <option value="calendly_rdv_deplace">{t('un rendez-vous Calendly est déplacé', 'a Calendly meeting is rescheduled')}</option>
                  <option value="calendly_rdv_annule">{t('un rendez-vous Calendly est annulé', 'a Calendly meeting is canceled')}</option>
                </>
              )}
              {/* La relance de qui n'a pas réservé (lot E du pilote) : offerte comme les trois autres, et toujours à une automation qui l'a déjà. */}
              {(calendlyBranche || triggerKind === 'calendly_sans_rdv') && (
                <option value="calendly_sans_rdv">{t('pas de rendez-vous Calendly après une invitation', 'no Calendly meeting after an invitation')}</option>
              )}
              {/* Offert dès qu'un agent IA porte une action (et toujours pour une automation qui en a déjà une). */}
              {(actionsAgent.length > 0 || triggerKind === 'agent_action') && (
                <option value="agent_action">{t('un agent IA déclenche une action', 'an AI agent triggers an action')}</option>
              )}
              {/* Offert seulement si l'API décrit les champs de la fiche : elle seule sait appliquer ce déclencheur. */}
              {champsDevient.length > 0 && (
                <option value="analyse_devient" disabled={analyseGrisee('analyse_devient')}>{t('la dernière analyse d’un contact change (ex. le sentiment devient négatif)', 'a contact’s latest analysis changes (e.g. sentiment becomes negative)')}{suffixeAnalyse}</option>
              )}
            </select>
          </div>
          {/* « RISQUE ÉLEVÉ » NE SE RÈGLE PAS, il se constate : aucune configuration, seulement ce qu'il faut savoir
              AVANT de le brancher sur un scénario facturé. Les bornes sont celles du serveur
              (`src/engagement/balayage.ts` et `antiRebondParDefaut`) : un PASSAGE et pas un état, jamais la nuit
              (départ à l'ouverture de l'espace), 200 par jour et par espace, 30 jours entre deux relances d'un
              même contact, et rien pour un désabonné ou un contact bloqué. */}
          {triggerKind === 'risque_eleve' && (
            <div data-testid="config-risque-eleve" className="space-y-1 text-xs text-ink-500">
              <p>
                {t('Chaque nuit, le risque de désengagement de chaque contact est recalculé (absence de réponse, de clic et de lecture, dernière conversation, joignabilité). Le scénario part quand un contact passe en risque élevé : une fois par passage, pas à chaque nuit où il y reste.',
                    'Every night, each contact’s disengagement risk is recomputed (no reply, click or read, last conversation, reachability). The scenario runs when a contact moves to high risk: once per move, not every night they stay there.')}
              </p>
              <p data-testid="config-risque-eleve-depart">
                {t('Le scénario ne part jamais la nuit : il attend l’ouverture de votre espace (Paramètres, Fuseau & heures d’ouverture ; du lundi au vendredi de 9 h à 18 h tant que rien n’est réglé). Un espace fermé tous les jours part à 9 h, heure de Paris.',
                    'The scenario never runs at night: it waits for your workspace to open (Settings, Time zone & business hours; Monday to Friday, 9 am to 6 pm until you set them). A workspace closed every day runs at 9 am, Paris time.')}
              </p>
              <p>
                {t('Au plus 200 contacts par jour et par espace. Au-delà, le niveau est bien enregistré sur la fiche, mais le scénario ne part pas pour eux. Un même contact ne relance pas le scénario avant 30 jours, même s’il ressort puis repasse en risque élevé. Un contact désabonné ou bloqué ne déclenche rien.',
                    'At most 200 contacts per day and per workspace. Beyond that, the level is still recorded on the contact, but the scenario does not run for them. The same contact does not run the scenario again within 30 days, even if they leave and re-enter high risk. An unsubscribed or blocked contact triggers nothing.')}
              </p>
              <p>
                {t('Le contact n’a pas écrit : le scénario doit commencer par un envoi de template.',
                    'The contact has not written: the scenario must start with a template send.')}
              </p>
            </div>
          )}
          {/* L'ACTION D'UN AGENT IA : le scénario démarre pendant que l'agent parle au client (relecture de la livraison
              A). La fenêtre n'est prouvée que par un message entrant : un scénario qui écrit au client est refusé, ou
              coupe l'agent s'il ouvre par un modèle. Seul un scénario fait d'actions laisse l'agent continuer. */}
          {triggerKind === 'agent_action' && (
            <div data-testid="config-agent-action">
              <label className="mb-1 block text-sm font-medium text-ink-900">{t('Quelle action', 'Which action')}</label>
              <select value={actionId} onChange={(e) => setActionId(e.target.value)} data-testid="automation-action" className={inputCls}>
                <option value="">{t('Choisir une action', 'Pick an action')}</option>
                {actionId !== '' && !actionsAgent.some((x) => x.id === actionId) && (
                  <option value={actionId} disabled>
                    {actionsIllisibles ? t('Action (liste illisible)', 'Action (list unreadable)') : t('Action supprimée', 'Deleted action')}
                  </option>
                )}
                {actionsAgent.map((x) => <option key={x.id} value={x.id}>{`${x.agent} : ${x.nom}`}</option>)}
              </select>
              <p className="mt-1 text-xs text-ink-500">
                {t('Le scénario part une fois par jour au plus, par contact et par action, pendant que l’agent parle au client. Choisissez un scénario fait d’actions (poser un tag, prévenir l’équipe par e-mail) : un scénario qui écrit au client est refusé, ou interrompt l’agent.',
                    'The scenario runs at most once a day, per contact and per action, while the agent is talking to the customer. Pick a scenario made of actions (add a tag, alert the team by email): a scenario that writes to the customer is refused, or interrupts the agent.')}
              </p>
            </div>
          )}
          {triggerKind === 'ctwa_ad' && (
            <div data-testid="config-ctwa-ad">
              <label className="mb-1 block text-sm font-medium text-ink-900">{t('Publicité (facultatif)', 'Ad (optional)')}</label>
              <input
                value={adId}
                onChange={(e) => setAdId(e.target.value)}
                data-testid="automation-ad-id"
                className={inputCls}
                placeholder={t('identifiant de la pub, ou vide pour toutes', 'ad ID, or empty for any ad')}
              />
              <p className="mt-1 text-xs text-ink-500">
                {t('Laissé vide, le scénario part pour toute personne arrivant par une publicité. L’identifiant se trouve dans le gestionnaire de publicités Meta, et il apparaît aussi sur la fiche du contact (champ « Pub (identifiant) ») dès le premier message.',
                    'Left empty, the scenario runs for anyone arriving from an ad. The ID is in Meta Ads Manager, and it also lands on the contact record (field “Pub (identifiant)”) from the very first message.')}
              </p>
              <p className="mt-1 text-xs text-ink-500">
                {t('Le contact vient d’écrire : la fenêtre de 24 h est ouverte, ce scénario peut donc commencer par un message rapide, sans template à faire approuver.',
                    'The contact has just written: the 24-hour window is open, so this scenario can start with a quick message, with no template to get approved.')}
              </p>
            </div>
          )}
          {/* LA RELANCE DE QUI N'A PAS RÉSERVÉ (pilote Calendly du CSM, lot E) : le scénario et le bloc d'invitation, puis le
              délai. La route juge le même réglage (`raisonConfigRelance`, `validateTriggerReferences`) ; l'écran l'annonce. */}
          {triggerKind === 'calendly_sans_rdv' && (
            <div data-testid="config-relance-calendly" className="space-y-3">
              <div>
                <label className="mb-1 block text-sm font-medium text-ink-900">{t('Le scénario qui envoie l’invitation', 'The scenario that sends the invitation')}</label>
                <select
                  value={relance.invitationWorkflowId}
                  onChange={(e) => setRelance({ ...relance, invitationWorkflowId: e.target.value, invitationNodeId: '' })}
                  data-testid="relance-invitation-scenario" className={inputCls}
                >
                  <option value="">{t('Choisir un scénario…', 'Choose a scenario…')}</option>
                  {relance.invitationWorkflowId !== '' && !workflows.some((w) => w.id === relance.invitationWorkflowId) && (
                    <option value={relance.invitationWorkflowId} disabled>{t('Scénario supprimé', 'Deleted scenario')}</option>
                  )}
                  {workflows.map((w) => (
                    <option key={w.id} value={w.id}>{estEnLigne(w) ? w.name : `${w.name} (${t('non publié', 'not published')})`}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-ink-900">{t('Son bloc qui envoie le bouton Calendly', 'Its block that sends the Calendly button')}</label>
                {relance.invitationWorkflowId === '' ? (
                  <p className="text-xs text-ink-500">{t('Choisissez d’abord le scénario.', 'Choose the scenario first.')}</p>
                ) : blocsInvitation.etat === 'chargement' || blocsInvitation.etat === 'idle' ? (
                  <p className="text-xs text-ink-500">{t('Lecture des blocs du scénario…', 'Reading the scenario’s blocks…')}</p>
                ) : blocsInvitation.etat === 'erreur' ? (
                  <p className="text-xs text-danger-700" data-testid="relance-blocs-erreur">
                    {t('Les blocs n’ont pas pu être lus. Réessayez dans un instant.', 'The blocks could not be read. Try again shortly.')}
                  </p>
                ) : (
                  <select
                    value={relance.invitationNodeId}
                    onChange={(e) => setRelance({ ...relance, invitationNodeId: e.target.value })}
                    data-testid="relance-invitation-bloc" className={inputCls}
                  >
                    <option value="">{t('Choisir un bloc…', 'Choose a block…')}</option>
                    {blocLuHorsListe && (
                      <option value={blocLu} data-testid="relance-bloc-lu">
                        {blocLuDisparu
                          ? t('Le bloc actuel (absent du scénario : la relance ne repart plus, choisissez-en un autre)', 'The current block (gone from the scenario: the follow-up no longer runs, choose another one)')
                          : t('Le bloc actuel (ni modèle ni message rapide : son bouton ne reconnaît pas le contact)', 'The current block (neither a template nor a quick message: its button does not identify the contact)')}
                      </option>
                    )}
                    {blocsInvitation.blocs.map((b) => (
                      <option key={b.id} value={b.id}>
                        {[
                          b.titre,
                          b.calendly === true ? t('lien Calendly', 'Calendly link') : null,
                          b.brouillon ? t('brouillon', 'draft') : null,
                        ].filter((x): x is string => x !== null).join(' · ')}
                      </option>
                    ))}
                  </select>
                )}
                {blocsInvitation.etat === 'ok' && blocsInvitation.blocs.length === 0 && (
                  <p className="mt-1 text-xs text-alerte-700" data-testid="relance-aucun-bloc">
                    {t(
                      'Ce scénario n’envoie ni modèle ni message rapide : choisissez celui qui envoie le bouton Calendly.',
                      'This scenario sends neither a template nor a quick message: choose the one that sends the Calendly button.',
                    )}
                  </p>
                )}
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-ink-900">{t('Sans rendez-vous au bout de', 'Without a meeting after')}</label>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="number" min={1} value={Number.isNaN(relance.delai) ? '' : relance.delai}
                    onChange={(e) => setRelance({ ...relance, delai: Number.parseInt(e.target.value, 10) })}
                    className={`${inputCls} w-24`} data-testid="relance-delai"
                  />
                  <select
                    value={relance.unite} onChange={(e) => setRelance({ ...relance, unite: e.target.value as UniteRelance })}
                    className={`${inputCls} w-40`} data-testid="relance-unite"
                  >
                    <option value="minutes">{t('minutes', 'minutes')}</option>
                    <option value="heures">{t('heures', 'hours')}</option>
                    <option value="jours">{t('jours', 'days')}</option>
                  </select>
                </div>
                {!delaiRelanceValide && (
                  <p className="mt-1 text-xs text-danger-700" data-testid="relance-delai-hors-bornes">
                    {t(
                      `Un délai de ${RELANCE_DELAI_MIN_MINUTES} minutes à ${RELANCE_DELAI_MAX_MINUTES / (24 * 60)} jours.`,
                      `A delay from ${RELANCE_DELAI_MIN_MINUTES} minutes to ${RELANCE_DELAI_MAX_MINUTES / (24 * 60)} days.`,
                    )}
                  </p>
                )}
              </div>
              <p className="text-xs text-ink-500">
                {t(
                  'Le scénario choisi plus bas part pour chaque contact qui a reçu ce bloc et n’a pas pris de rendez-vous Calendly dans ce délai : une fois par contact, tant qu’il n’a pas réservé depuis. Seules comptent les invitations envoyées après la création de cette automation, et les réservations faites depuis le bouton du message (une réservation faite ailleurs n’est pas vue). L’agenda est relu juste avant chaque relance : s’il n’est pas sûr, la relance attend, et la carte Calendly (Tools > Intégrations) dit pourquoi. Le contact n’a pas écrit : le scénario de relance doit commencer par un envoi de template.',
                  'The scenario chosen below runs for each contact who received this block and has not booked a Calendly meeting within this delay: once per contact, as long as they have not booked since. Only invitations sent after this automation was created count, and only bookings made from the message button (a booking made elsewhere is not seen). The calendar is read again just before each follow-up: if it is not reliable, the follow-up waits, and the Calendly card (Tools > Integrations) says why. The contact has not written: the follow-up scenario must start with a template send.',
                )}
              </p>
            </div>
          )}
          {triggerKind === 'avant_date' && (
            <div data-testid="config-avant-date">
              <label className="mb-1 block text-sm font-medium text-ink-900">{t('Combien de temps, et de quel côté', 'How long, and which side')}</label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="number"
                  min={1}
                  value={delai}
                  onChange={(e) => setDelai(Number.parseInt(e.target.value, 10))}
                  className={`${inputCls} w-24`}
                  data-testid="avant-date-delai"
                />
                <select value={unite} onChange={(e) => setUnite(e.target.value as 'minutes' | 'heures' | 'jours')} className={`${inputCls} w-40`} data-testid="avant-date-unite">
                  <option value="minutes">{t('minutes', 'minutes')}</option>
                  <option value="heures">{t('heures', 'hours')}</option>
                  <option value="jours">{t('jours', 'days')}</option>
                </select>
                <select
                  value={sensDate}
                  onChange={(e) => setSensDate(e.target.value as 'avant' | 'apres')}
                  className={`${inputCls} w-32`}
                  data-testid="avant-date-sens"
                >
                  <option value="avant">{t('avant', 'before')}</option>
                  <option value="apres">{t('après', 'after')}</option>
                </select>
                <select value={dateField} onChange={(e) => setDateField(e.target.value)} className={`${inputCls} flex-1`} data-testid="avant-date-champ">
                  <option value="">{t('choisir un champ…', 'pick a field…')}</option>
                  {champsDate.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
                </select>
              </div>
              {champsDate.length === 0 ? (
                <p className="mt-2 rounded-controle bg-alerte-50 px-3 py-2 text-sm text-alerte-800" data-testid="avant-date-aucun-champ">
                  {t(
                    'Aucun champ « date et heure » : créez-en un dans Contenu > Champs, ou depuis le mapping d’un webhook.',
                    'No “date & time” field: create one in Content > Fields, or from a webhook mapping.',
                  )}
                </p>
              ) : (
                <p className="mt-2 text-sm text-ink-500">
                  {t(
                    'Une échéance déjà passée n’envoie rien : un rappel qui part en retard dit quelque chose de faux au client. Si la date change, le rappel repart sur la nouvelle. Cela vaut aussi pour « après » : activer cette automation ne rattrape pas les dates déjà dépassées, sinon tous vos contacts concernés partiraient d’un coup.',
                    'A due date already past sends nothing: a late reminder tells the customer something untrue. If the date changes, the reminder runs again on the new one. This also holds for “after”: turning this automation on does not catch up on dates already gone, otherwise every matching contact would go out at once.',
                  )}
                </p>
              )}
            </div>
          )}
          {triggerKind === 'hubspot_deal_stage' && (
            <div>
              <label className="mb-1 block text-sm font-medium text-ink-900">{t('Étape du deal', 'Deal stage')}</label>
              {etatEtapes === 'chargement' ? (
                <p className="text-xs text-ink-500">{t('Lecture des étapes du portail…', 'Reading portal stages…')}</p>
              ) : etatEtapes === 'non_connecte' ? (
                <p className="text-xs text-alerte-700">
                  {t(
                    'Aucun portail HubSpot relié : connectez HubSpot depuis l’Accueil.',
                    'No HubSpot portal linked: connect HubSpot from the Home page.',
                  )}
                </p>
              ) : etatEtapes === 'erreur' ? (
                <p className="text-xs text-danger-700">
                  {t('Les étapes n’ont pas pu être lues. Réessayez dans un instant.', 'Stages could not be read. Try again shortly.')}
                </p>
              ) : etapes.length === 0 ? (
                <p className="text-xs text-alerte-700">{t('Ce portail n’a aucune étape de deal.', 'This portal has no deal stage.')}</p>
              ) : (
                <select value={dealStageKey} onChange={(e) => setDealStageKey(e.target.value)} data-testid="automation-deal-stage" className={inputCls}>
                  <option value="">{t('Choisir une étape…', 'Choose a stage…')}</option>
                  {/* Groupé par pipeline : deux pipelines ont souvent une étape du même nom, et sans le
                      groupe on ne saurait pas laquelle on choisit. */}
                  {dealPipelines.map((p) => (
                    <optgroup key={p.id} label={p.label}>
                      {p.stages.map((s) => (
                        <option key={s.id} value={`${p.id}::${s.id}`}>
                          {s.label}{s.closed ? t(' (étape de fin)', ' (closing stage)') : ''}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              )}
              <p className="mt-1 text-xs text-ink-500">
                {t(
                  'Le scénario part quand un deal arrive sur cette étape, pour le contact rattaché au deal, à condition qu’il ait un numéro. L’étape est retenue par son identifiant : la renommer dans HubSpot ne cassera rien. Le client n’écrivant pas à ce moment-là, le scénario doit commencer par un envoi de template.',
                  'The scenario runs when a deal reaches this stage, for the contact linked to the deal, provided they have a phone number. The stage is kept by its id: renaming it in HubSpot breaks nothing. As the customer is not writing at that moment, the scenario must start with a template send.',
                )}
              </p>
            </div>
          )}
          {triggerKind === 'analyse_devient' && (
            <div data-testid="config-analyse-devient" className="space-y-2">
              <label className="block text-sm font-medium text-ink-900">{t('Quand la dernière analyse d’un contact devient', 'When a contact’s latest analysis becomes')}</label>
              {devient && (
                <div className="flex flex-wrap items-center gap-2">
                  <EditeurFiltreAnalyse champs={champsDevient} filtre={devient} onChange={setFiltreDevient} sel={inputAuto} inp={`${inputAuto} w-20`} />
                </div>
              )}
              <p className="text-xs text-ink-500">
                {t(
                  'Le scénario part quand une analyse fait passer le contact dans ce cas, pas s’il y était déjà : un contact qui reste mécontent ne relance rien. La première analyse d’un contact compte. L’analyse tourne quand la conversation est retombée inactive : le scénario doit commencer par un envoi de template.',
                  'The scenario runs when an analysis moves the contact into this case, not if they were already there: a contact who stays unhappy triggers nothing again. A contact’s first analysis counts. Analysis runs once the conversation has gone idle: the scenario must start with a template send.',
                )}
              </p>
            </div>
          )}
          {triggerKind === 'tag_added' && (
            <div>
              <label className="mb-1 block text-sm font-medium text-ink-900">{t('Étiquette déclencheuse', 'Triggering tag')}</label>
              <input value={tag} onChange={(e) => setTag(e.target.value)} data-testid="automation-tag" className={inputCls} placeholder={t('rappeler', 'callback')} />
              <p className="mt-1 text-xs text-ink-500">
                {t(
                  'Vaut pour un tag posé sur une fiche contact, ou par un bloc Action d’un scénario lancé pour un seul contact (réponse, autre automation, test). Un tag posé en masse, par import ou par une campagne ne déclenche rien : pour toucher une liste, utilisez une campagne.',
                  'Applies to a tag added on a contact record, or by an Action block of a scenario started for a single contact (reply, another automation, test). A tag added in bulk, by import or by a campaign triggers nothing: to reach a list, use a campaign.',
                )}
              </p>
            </div>
          )}
          {triggerKind === 'conversation_analyzed' && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-sm font-medium text-ink-900">{t('Ressenti du client', 'Customer sentiment')}</label>
                <select value={sentiment} onChange={(e) => setSentiment(e.target.value as '' | 'positif' | 'neutre' | 'negatif')} data-testid="automation-sentiment" className={inputCls}>
                  <option value="negatif">{t('négatif', 'negative')}</option>
                  <option value="neutre">{t('neutre', 'neutral')}</option>
                  <option value="positif">{t('positif', 'positive')}</option>
                  <option value="">{t('peu importe', 'any')}</option>
                </select>
              </div>
              <div className="flex items-end">
                <label className="flex items-center gap-2 pb-1.5 text-sm text-ink-900">
                  <input type="checkbox" checked={unresolvedOnly} onChange={(e) => setUnresolvedOnly(e.target.checked)} className="h-4 w-4" />
                  {t('seulement si la demande n’a pas été résolue', 'only if the request was not resolved')}
                </label>
              </div>
              {/* Les filtres de la liste des contacts, sur tous les champs de l'analyse (lot 3 de « Tout sur la fiche »). */}
              {champsFiltresAnalyse.length > 0 && (
                <div className="flex flex-col gap-1.5 sm:col-span-2" data-testid="automation-filtres-analyse">
                  <span className="text-sm font-medium text-ink-900">{t('Et si l’analyse dit aussi', 'And if the analysis also says')}</span>
                  {filtresAnalyse.map((f, i) => (
                    <div key={i} className="flex flex-wrap items-center gap-2" data-testid="automation-filtre-analyse">
                      <EditeurFiltreAnalyse
                        champs={champsFiltresAnalyse} filtre={f}
                        onChange={(nf) => setFiltresAnalyse(filtresAnalyse.map((x, j) => (j === i ? nf : x)))}
                        sel={inputAuto} inp={`${inputAuto} w-20`}
                      />
                      <button type="button" onClick={() => setFiltresAnalyse(filtresAnalyse.filter((_, j) => j !== i))} className="text-ink-400 hover:text-danger" aria-label={t('Retirer', 'Remove')}><Icone nom="fermer" taille="petite" /></button>
                    </div>
                  ))}
                  {filtresAnalyse.length < 10 && (
                    <button
                      type="button" data-testid="automation-ajouter-filtre-analyse"
                      onClick={() => { const c = champsFiltresAnalyse[0]; if (c) setFiltresAnalyse([...filtresAnalyse, filtreAnalyseParDefaut(c)]); }}
                      className="inline-flex items-center gap-1 self-start text-sm font-medium text-brand-600 hover:text-brand-700"
                    ><Icone nom="ajouter" />{t('Filtre sur l’analyse', 'Analysis filter')}</button>
                  )}
                </div>
              )}
              <p className="text-xs text-ink-500 sm:col-span-2">
                {t(
                  'L’analyse tourne quand la conversation est retombée inactive : ce déclencheur est donc différé, pas immédiat. Le client n’écrivant plus, le scénario doit commencer par un envoi de template.',
                  'Analysis runs once the conversation has gone idle: this trigger is therefore delayed, not immediate. As the customer is no longer writing, the scenario must start with a template send.',
                )}
              </p>
              <p className="rounded-controle border border-alerte-300 bg-alerte-50 px-2.5 py-2 text-xs text-alerte-800 sm:col-span-2">
                {t(
                  'Ce déclencheur repose sur l’analyse de conversation. Si elle n’est pas activée sur votre compte, l’automation s’affichera « active » mais ne partira jamais : vérifiez-le dans Performance Lab > Analyse des conversations avant de compter dessus.',
                  'This trigger relies on conversation analysis. If it is not enabled on your account, the automation will show as "enabled" but will never run: check Performance Lab > Conversation analysis before relying on it.',
                )}
              </p>
            </div>
          )}
          {triggerKind === 'keyword' && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-sm font-medium text-ink-900">{t('Mots-clés (séparés par une virgule)', 'Keywords (comma-separated)')}</label>
                <input value={keywords} onChange={(e) => setKeywords(e.target.value)} data-testid="automation-keywords" className={inputCls} placeholder={t('rdv, rendez-vous', 'appointment, booking')} />
                <p className="mt-1 text-xs text-ink-500">{t('La casse et les accents sont ignorés.', 'Case and accents are ignored.')}</p>
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-ink-900">{t('Correspondance', 'Matching')}</label>
                <select value={mode} onChange={(e) => setMode(e.target.value as 'contains' | 'equals')} className={inputCls}>
                  <option value="contains">{t('le message contient le mot-clé', 'the message contains the keyword')}</option>
                  <option value="equals">{t('le message est exactement le mot-clé', 'the message is exactly the keyword')}</option>
                </select>
              </div>
            </div>
          )}
          <div>
            <label className="mb-1 block text-sm font-medium text-ink-900">{t('Alors lancer le scénario', 'Then start the scenario')}</label>
            {workflows.length === 0 ? (
              <p className="text-xs text-alerte-700">{t('Aucun scénario : créez-en un dans Scénario > Builder.', 'No scenario yet: create one in Scenario > Builder.')}</p>
            ) : (
              <select value={workflowId} onChange={(e) => setWorkflowId(e.target.value)} data-testid="automation-workflow" className={inputCls}>
                <option value="">{t('Choisir un scénario…', 'Choose a scenario…')}</option>
                {/* « non publié » : un scénario jamais mis en ligne se déclenche et ne fait RIEN. Le dire
                    ici, au moment du choix, plutôt que de laisser chercher pourquoi l'automation est muette. */}
                {workflows.map((w) => (
                  <option key={w.id} value={w.id}>{estEnLigne(w) ? w.name : `${w.name} (${t('non publié', 'not published')})`}</option>
                ))}
              </select>
            )}
            {relanceSurSonInvitation && (
              <p className="mt-1 text-xs text-danger-700" data-testid="relance-meme-scenario">
                {t(
                  'Choisissez un autre scénario que celui de l’invitation : chaque relance serait une invitation de plus, relancée sans fin.',
                  'Choose another scenario than the invitation’s: each follow-up would be one more invitation, followed up endlessly.',
                )}
              </p>
            )}
          </div>
          {/* Le délai de relance d'un même contact : réglable ici, et plus seulement par l'API (décision 13). Pas pour
              « avant une date », dont l'unicité tient à l'occurrence de la date, pas à un délai. */}
          {triggerKind !== 'avant_date' && triggerKind !== 'calendly_sans_rdv' && (
            <div>
              <label className="mb-1 block text-sm font-medium text-ink-900">{t('Pour un même contact, ne pas relancer avant', 'For the same contact, do not run again within')}</label>
              <select
                value={antiRebond === null ? '' : String(antiRebond)}
                onChange={(e) => setAntiRebond(e.target.value === '' ? null : Number(e.target.value))}
                data-testid="automation-anti-rebond" className={inputCls}
              >
                <option value="">{t(`le délai par défaut (${delaiParDefaut(triggerKind)[0]})`, `the default delay (${delaiParDefaut(triggerKind)[1]})`)}</option>
                {DELAIS_RELANCE.map((d) => <option key={d.secondes} value={d.secondes}>{t(d.libelle[0], d.libelle[1])}</option>)}
                {antiRebond !== null && !DELAIS_RELANCE.some((d) => d.secondes === antiRebond) && (
                  <option value={antiRebond}>{t(`${antiRebond} secondes (réglé par l’API)`, `${antiRebond} seconds (set through the API)`)}</option>
                )}
              </select>
            </div>
          )}
          {/* Une automation ALLUMÉE dont le réglage change (lot E ; jaune du lot D pour les rappels) : ce que deviennent les
              contacts déjà rappelés, ou les invitations en attente. */}
          {enEdition?.enabled && rappelChange && (
            <p className="rounded-controle border border-alerte-300 bg-alerte-50 px-2.5 py-2 text-xs leading-snug text-alerte-800" data-testid="automation-rappel-change">
              {t(
                'Cette automation est active : avec un autre délai, un autre côté ou un autre champ, les contacts déjà rappelés le sont de nouveau à la nouvelle heure, sauf si elle est passée depuis plus d’une heure.',
                'This automation is enabled: with another delay, side or field, the contacts already reminded are reminded again at the new time, unless it passed more than an hour ago.',
              )}
            </p>
          )}
          {enEdition?.enabled && relanceChangee && (
            <p className="rounded-controle border border-alerte-300 bg-alerte-50 px-2.5 py-2 text-xs leading-snug text-alerte-800" data-testid="automation-relance-change">
              {t(
                'Cette automation est active : les invitations encore sans décision (celles du bloc choisi, envoyées depuis la création de l’automation) prennent l’échéance du nouveau réglage. Passée depuis moins d’une heure, la relance part aussitôt ; depuis plus longtemps, elle ne part plus. Un contact déjà relancé par cette automation ne l’est pas une seconde fois.',
                'This automation is enabled: invitations still without a decision (those of the chosen block, sent since the automation was created) take the due time of the new setting. Past by less than an hour, the follow-up goes right away; past by longer, it no longer goes. A contact already followed up by this automation is not followed up a second time.',
              )}
            </p>
          )}
          {enEdition?.enabled && devientRelance && (
            <p className="rounded-controle border border-alerte-300 bg-alerte-50 px-2.5 py-2 text-xs leading-snug text-alerte-800" data-testid="automation-devient-relance">
              {t(
                'Cette automation est active : devenue relance, elle relance dès l’enregistrement les invitations du bloc choisi envoyées depuis sa création, celles dont l’échéance est passée depuis moins d’une heure aussitôt.',
                'This automation is enabled: once a follow-up, it follows up from the moment you save on the invitations of the chosen block sent since it was created, right away for those whose due time passed less than an hour ago.',
              )}
            </p>
          )}
          {enEdition?.enabled && quitteRelance && (
            <p className="rounded-controle border border-alerte-300 bg-alerte-50 px-2.5 py-2 text-xs leading-snug text-alerte-800" data-testid="automation-quitte-relance">
              {t(
                'Cette automation est active : elle ne relancera plus, et les invitations encore sans décision resteront sans relance.',
                'This automation is enabled: it will no longer follow up, and invitations still without a decision will get no follow-up.',
              )}
            </p>
          )}
          {enEdition?.avertissementFenetre && (
            <p className="rounded-controle border border-alerte-300 bg-alerte-50 px-2.5 py-2 text-xs leading-snug text-alerte-800" data-testid="automation-form-fenetre">
              {enEdition.avertissementFenetre}
            </p>
          )}
          {/* L'accord marketing (décisions 6 et B du 2026-11-02), pour tous les déclencheurs : le serveur pose qui et quand. */}
          <div data-testid="automation-accord">
            <label className="flex items-start gap-2 text-sm text-ink-900">
              <input
                type="checkbox" checked={accordMarketing} onChange={(e) => setAccordMarketing(e.target.checked)}
                data-testid="automation-accord-case" className="mt-0.5 h-4 w-4"
              />
              {t('J’atteste avoir l’accord marketing des contacts que cette automation touche', 'I confirm I have marketing consent from the contacts this automation reaches')}
            </label>
            {accordMarketing && enEdition?.accordMarketing && (
              <p className="mt-1 text-xs text-ink-500" data-testid="automation-accord-tampon">
                {t('Attestée par', 'Confirmed by')} {enEdition.accordMarketing.email ?? t('un compte inconnu', 'an unknown account')} {t('le', 'on')} {dateHeure(enEdition.accordMarketing.le, locale)}
              </p>
            )}
            <p className="mt-1 text-xs text-ink-500">
              {t(
                'Cochée, chaque contact qui déclenche cette automation est enregistré comme ayant donné son accord marketing, avec cette automation pour source. Sans elle, un modèle Marketing du scénario ne part qu’aux contacts qui l’ont déjà donné. Un contact qui a répondu STOP reste toujours écarté.',
                'When checked, every contact who triggers this automation is recorded as having given marketing consent, with this automation as the source. Without it, a Marketing template in the scenario only goes to contacts who already gave it. A contact who replied STOP is always left out.',
              )}
            </p>
          </div>
          <div className="flex items-center gap-2 pt-1">
            <Bouton enCours={busy} onClick={() => { void submit(); }} disabled={!canSubmit || busy} data-testid="automation-submit">
              {enEdition
                ? (busy ? t('Enregistrement…', 'Saving…') : t('Enregistrer', 'Save'))
                : (busy ? t('Création…', 'Creating…') : t('Créer (désactivée)', 'Create (disabled)'))}
            </Bouton>
            <button onClick={reinitialiser} className="text-sm text-ink-500 hover:underline">{t('Annuler', 'Cancel')}</button>
            <span className="text-xs text-ink-500" data-testid="automation-form-note">
              {!enEdition
                ? t('Elle ne partira qu’une fois activée.', 'It will only run once enabled.')
                : enEdition.enabled
                  ? t('Elle est active : vos changements s’appliquent dès l’enregistrement.', 'It is enabled: your changes apply as soon as you save.')
                  : t('Elle reste désactivée.', 'It stays disabled.')}
            </span>
          </div>
        </div>
      )}

      {loading ? (
        <Squelette forme="lignes" />
      ) : items.length === 0 ? (
        <div className="px-4 py-10 text-center text-sm text-ink-500">
          <p>{t('Aucune automation : ajoutez-en une pour qu’un scénario se lance tout seul.', 'No automation yet: add one so a scenario starts on its own.')}</p>
          <LienCsm phrase={t('Je veux qu’un scénario se lance tout seul.', 'I want a scenario to start on its own.')} />
        </div>
      ) : (
        <div className="overflow-x-auto rounded-carte border border-ink-200 bg-white">
          <table className="w-full text-sm">
            <thead className="border-b border-ink-100 text-left text-xs text-ink-500">
              <tr>
                <th className="px-4 py-2 font-medium">{t('Nom', 'Name')}</th>
                <th className="px-4 py-2 font-medium">{t('Quand', 'When')}</th>
                <th className="px-4 py-2 font-medium">{t('Scénario', 'Scenario')}</th>
                <th className="px-4 py-2 font-medium">{t('Active', 'Enabled')}</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {items.map((a) => (
                <tr key={a.id} data-testid={TESTID_CSM.automationLigne(a.id)} className="border-b border-ink-50 last:border-0">
                  <td className="px-4 py-2 font-medium text-ink-900">
                    {a.name}
                    {a.avertissementFenetre && (
                      <p className="mt-1 max-w-md text-xs font-normal text-alerte-800" data-testid={`automation-fenetre-${a.id}`}>{a.avertissementFenetre}</p>
                    )}
                  </td>
                  <td className="px-4 py-2 text-ink-500">{describeTrigger(a)}</td>
                  <td className="px-4 py-2 text-ink-500">{wfName(a.workflowId)}</td>
                  <td className="px-4 py-2">
                    <button
                      onClick={() => { void toggle(a); }}
                      data-testid={`automation-toggle-${a.id}`}
                      className={`rounded-full px-2 py-0.5 text-xs font-medium transition-colors duration-150 ${a.enabled ? 'bg-succes-50 text-succes-700 hover:bg-succes-100' : 'bg-ink-100 text-ink-500 hover:bg-ink-200'}`}
                    >
                      {a.enabled ? t('active', 'enabled') : t('désactivée', 'disabled')}
                    </button>
                  </td>
                  <td className="whitespace-nowrap px-4 py-2 text-right">
                    <button type="button" onClick={() => ouvrirEdition(a)} data-testid={`automation-modifier-${a.id}`} className="mr-3 text-xs text-brand-600 hover:underline">{t('Modifier', 'Edit')}</button>
                    <BoutonConfirme question={t(`Supprimer « ${a.name} » ?`, `Delete "${a.name}"?`)} onConfirme={() => { void remove(a); }} libelleConfirmer={t('Supprimer', 'Delete')} testId={TESTID_CSM.automationSupprimer(a.id)} className="text-xs text-danger hover:underline">{t('Supprimer', 'Delete')}</BoutonConfirme>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
