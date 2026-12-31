import { decrireFiltreAnalyse, type ChampFiltrable } from './champs-fiche';

type Tr = (fr: string, en?: string) => string;

/** Ce qu'un déclencheur désigne par un identifiant, nommé par qui l'affiche ; `undefined` : illisible ou supprimé. */
export interface NomsDuDeclencheur {
  champsAnalyse: readonly ChampFiltrable[];
  champ(cle: string): string | undefined;
  scenario(id: string): string | undefined;
  /** L'action d'un agent IA : `null` supprimée, `undefined` illisible. */
  action(id: unknown): { agent: string; nom: string } | null | undefined;
}

/**
 * Ce qui déclenche une automation, en mots : l'écran Automation et l'accord du CSM (`accord-csm.ts`) disent la même phrase.
 * Le libellé est EXACTEMENT celui du sélecteur : l'admin relit ce qu'il a choisi, pas la valeur brute.
 */
export function declencheurEnMots(kind: string, config: Record<string, unknown>, noms: NomsDuDeclencheur, t: Tr): string {
  const unite = (u: unknown): string => (u === 'minutes' ? t('minutes', 'minutes') : u === 'jours' ? t('jours', 'days') : t('heures', 'hours'));
  // Les guillemets suivent la langue eux aussi : « … » en français, “…” en anglais.
  const cite = (w: string): string => t(`« ${w} »`, `“${w}”`);
  // La valeur peut être un nombre ou une liste : l'accord du CSM montre ce que le modèle a écrit, avant toute validation.
  const filtreEnMots = (f: Record<string, unknown>): string => decrireFiltreAnalyse(
    { cle: String(f.cle ?? ''), op: String(f.op ?? ''), valeur: f.valeur === undefined || f.valeur === null ? undefined : String(f.valeur) }, noms.champsAnalyse, t);
  if (kind === 'keyword') {
    const words = Array.isArray(config.keywords) ? (config.keywords as unknown[]).map(String) : [];
    const m = config.mode === 'equals' ? t('message exactement égal à', 'message exactly equals') : t('message contenant', 'message containing');
    return `${m} ${words.map(cite).join(t(' ou ', ' or '))}`;
  }
  if (kind === 'new_contact') return t('1er message d’un nouveau contact', 'first message from a new contact');
  if (kind === 'ctwa_ad') {
    const pub = String(config.adId ?? '').trim();
    return pub === ''
      ? t('le contact arrive d’une publicité WhatsApp', 'the contact comes from a WhatsApp ad')
      : t(`le contact arrive de la publicité ${pub}`, `the contact comes from ad ${pub}`);
  }
  if (kind === 'tag_added') return `${t('étiquette « ', 'tag "')}${String(config.tag ?? '')}${t(' » ajoutée', '" added')}`;
  if (kind === 'conversation_analyzed') {
    const s = String(config.sentiment ?? '');
    const ressenti = s === 'negatif' ? t('négatif', 'negative') : s === 'neutre' ? t('neutre', 'neutral') : s === 'positif' ? t('positif', 'positive') : s;
    const filtres = (Array.isArray(config.filtres) ? config.filtres as unknown[] : []).filter((f): f is Record<string, unknown> => typeof f === 'object' && f !== null);
    return [
      s !== '' ? `${t('ressenti ', 'sentiment ')}${ressenti}` : t('toute conversation analysée', 'any analyzed conversation'),
      config.unresolvedOnly === true ? t('non résolue', 'unresolved') : '',
      ...filtres.map(filtreEnMots),
    ].filter((x) => x !== '').join(', ');
  }
  if (kind === 'analyse_devient') {
    return `${t('la dernière analyse devient : ', 'the latest analysis becomes: ')}${filtreEnMots(config)}`;
  }
  if (kind === 'avant_date') {
    const cle = String(config.fieldKey ?? '');
    // Une automation d'avant le 2026-09-08 n'a pas de `sens` : elle se lit « avant », ce qu'elle fait.
    const sens = config.sens === 'apres' ? t('après', 'after') : t('avant', 'before');
    return `${String(config.delai ?? '')} ${unite(config.unite)} ${sens} ${cite(noms.champ(cle) ?? cle)}`;
  }
  if (kind === 'risque_eleve') return t('le risque de désengagement d’un contact devient élevé', 'a contact’s disengagement risk becomes high');
  if (kind === 'calendly_rdv_pris') return t('un rendez-vous Calendly est pris', 'a Calendly meeting is booked');
  if (kind === 'calendly_rdv_deplace') return t('un rendez-vous Calendly est déplacé', 'a Calendly meeting is rescheduled');
  if (kind === 'calendly_rdv_annule') return t('un rendez-vous Calendly est annulé', 'a Calendly meeting is canceled');
  if (kind === 'calendly_sans_rdv') {
    const invitation = noms.scenario(String(config.invitationWorkflowId ?? '')) ?? t('supprimé', 'deleted');
    return t(
      `aucun rendez-vous Calendly ${String(config.delai ?? '')} ${unite(config.unite)} après l’invitation du scénario « ${invitation} »`,
      `no Calendly meeting ${String(config.delai ?? '')} ${unite(config.unite)} after the invitation of scenario "${invitation}"`,
    );
  }
  if (kind === 'agent_action') {
    const action = noms.action(config.actionId);
    if (action) return t(`l’agent IA ${action.agent} déclenche l’action « ${action.nom} »`, `AI agent ${action.agent} triggers the action “${action.nom}”`);
    return action === undefined
      ? t('un agent IA déclenche une action', 'an AI agent triggers an action')
      : t('une action d’agent IA supprimée', 'a deleted AI agent action');
  }
  if (kind === 'hubspot_deal_stage') {
    // Le libellé n'est qu'un souvenir de ce qui a été choisi : s'il manque (automation créée par API), on le dit plutôt que
    // d'afficher un identifiant opaque qui ne parlerait à personne.
    const etape = String(config.stageLabel ?? '').trim();
    return etape !== ''
      ? t(`un deal HubSpot atteint « ${etape} »`, `a HubSpot deal reaches "${etape}"`)
      : t('un deal HubSpot atteint l’étape configurée', 'a HubSpot deal reaches the configured stage');
  }
  return kind;
}
