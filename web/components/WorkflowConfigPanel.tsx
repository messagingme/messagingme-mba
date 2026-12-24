'use client';

import type { TemplateSummary, FlowSummary, TagCount, UserFieldDef, EmailAccount, EmailTemplate, RcsMessage, WorkflowNodeType } from '@/lib/api';
import type { AgentResume } from '@/lib/api-agent';
import Link from 'next/link';
import { useT } from '@/lib/i18n';
import { useChezNous } from '@/lib/marque-contexte';
import { nomDeLOffre } from '@/lib/offre';
import { cibleDisparue, groupesProposes, patchDuChoix, PREFIXE_GROUPE, valeurDuSelecteur, type GroupesDuBloc } from '@/lib/cible-du-bloc';
import { nodeMetaOf } from '@/lib/nodeMeta';
import { MAX_DESTINATAIRES_EMAIL } from '@/lib/partage/blocs';
import { MAX_REPONSES_RAPIDES, MAX_TEXTE_REPONSE_RAPIDE, TEXTE_MAX_AVEC_FICHIER_OU_BOUTON, TEXTE_MAX_SIMPLE } from '@/lib/partage/message-rapide';
import { champsDestinataireEmail, champsEcrivables, emailVariableFields, varCountOf } from '@/lib/fields';
import { SelecteurVariable } from '@/components/SelecteurVariable';
import { carouselOutputs } from '@/lib/carousel-outputs';
import { versBrouillonRcs, maxTexteRcs, MAX_BOUTONS_CARTE, MAX_BOUTONS_RCS } from '@/lib/rcs';
import { boutonsDepuisNode } from '@/lib/rcs-boutons';
import { RcsButtonsEditor } from '@/components/RcsButtonsEditor';
import { ChampImageHebergee } from '@/components/ChampImageHebergee';
import { RcsPreview } from '@/components/RcsPreview';
import { ChampCorpsVariables } from '@/components/ChampCorpsVariables';
import { ChampCompte } from '@/components/ChampCompte';
import { EditeurFamilles } from '@/components/ConditionBuilder';
import { PanneauAllerA } from '@/components/PanneauAllerA';
import { PanneauExtraireJson } from '@/components/PanneauExtraireJson';
import { sortiesDuBloc, type EmailRecipientData, type RFNode } from '@/lib/workflow-canevas';
import { essayerFonctionJs, getTemplateHints, listerMediatheque, listSortiesFormulaire, type EssaiJs, type SortieDeFormulaire, type TemplateParamHint } from '@/lib/api';
import { ApiError } from '@/lib/http';
import { idChezMeta } from '@/lib/partage/formulaire-chez-meta';
import { rangementDuBloc } from '@/lib/partage/rangement-formulaire';
import { PROFILE_NAME_SAVE_KEY } from '@/lib/flow-mapping';
import { SourceDeVariable } from '@/components/SourceDeVariable';
import { estPremierBlocVerrouille } from '@/lib/partage/premier-bloc';
import type { DonneeEvenement } from '@/lib/shopify-lignes';
import { SEL_AUCUN, lignesDuBloc, lireSourcesDuBloc, versSourcesDuBloc } from '@/lib/variables-bloc-template';
import type { VarRow } from '@/lib/variables-template';
import { useEffect, useRef, useState } from 'react';
import { Bouton } from '@/components/Bouton';
import { Icone } from '@/components/Icone';
import { CHAMP_MAINTENANT, nomDeParametreSur } from '@/lib/partage/fonction-js';
import { champsAVider, etiquettesARetirer, sousActions, type SousAction } from '@/lib/partage/actions-bloc';
import { GENRES_PAR_DEFAUT, GENRES_PIECE, type GenrePiece } from '@/lib/partage/question-piece';
import { ActionGoogleSheets, CLES_ACTION_SHEETS } from '@/components/ActionGoogleSheets';

/**
 * Le panneau de DROITE : la configuration du bloc sélectionné, un cas par nature de bloc.
 *
 * Sorti de `WorkflowBuilder.tsx` le 2026-09-01 (lot 7), et c'est la moitié du fichier qui part. Le découpage
 * est sûr parce que la frontière existait DÉJÀ : ce panneau ne touche pas au canevas, il reçoit le bloc et
 * rend un patch de `data` par `onPatch`. Rien de l'état du builder n'a eu à voyager en paramètre.
 */

const cls = 'w-full rounded-controle border border-ink-300 px-2.5 py-1.5 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100';

/**
 * Choix d'un tag, avec suggestions. Partagé par le bloc Action et par le bloc `tag` LEGACY (retiré de la
 * palette mais rendu à vie pour les anciens graphes) : les deux en portaient une copie, et elles avaient déjà
 * commencé à diverger.
 *
 * `onCommit` n'est fourni que pour un AJOUT : quitter le champ crée alors le tag dans Contenu > Tags. Sur un
 * retrait, il n'y a rien à créer.
 */
function TagPicker({ label, value, tags, onChange, onCommit }: {
  label: string;
  value: string;
  tags: TagCount[];
  onChange: (v: string) => void;
  onCommit?: (v: string) => void;
}) {
  const t = useT();
  return (
    <div>
      <label className="mb-1 block text-xs font-medium text-ink-500">{label}</label>
      <input
        list="wf-tags"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={(e) => onCommit?.(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onCommit?.((e.target as HTMLInputElement).value); } }}
        className={cls}
        placeholder={t('vip, prospect…', 'vip, prospect…')}
      />
      <datalist id="wf-tags">{tags.map((tg) => <option key={tg.tag} value={tg.tag} />)}</datalist>
      {onCommit && <p className="mt-1 text-xs text-ink-500">{t('L’étiquette est ajoutée à Contenu > Bibliothèque > Étiquettes dès que vous quittez le champ.', 'The tag is added to Content > Library > Tags as soon as you leave the field.')}</p>}
    </div>
  );
}

/** Les clés qu'une action porte à plat dans `data` : effacées quand la première action est retirée et que la suivante
 *  prend sa place, sinon un reste de l'ancienne (une valeur, une liste) se mêlerait à la nouvelle. */
const CLES_D_UNE_ACTION = ['actionKind', 'tag', 'tags', 'fieldKey', 'fieldLabel', 'key', 'champs', 'valueKind', 'value', ...CLES_ACTION_SHEETS] as const;
/** Au-delà, un bloc ne se lit plus d'un coup d'œil : mieux vaut deux blocs. */
const MAX_ACTIONS_PAR_BLOC = 10;

/**
 * Les actions d'un bloc « Action », jouées à la suite (Julien, 2026-11-11 : trois champs à mettre à jour demandaient
 * trois blocs). La première reste à plat dans `data`, les suivantes vivent dans `data.suite`
 * (`web/lib/partage/actions-bloc.ts`, lu aussi par le moteur).
 */
function ActionsDuBloc({ tenantId, d, tags, fields, onPatch, onCommitTag }: {
  tenantId: string;
  d: Record<string, unknown>;
  tags: TagCount[];
  fields: UserFieldDef[];
  onPatch: (p: Record<string, unknown>) => void;
  onCommitTag: (v: string) => void;
}) {
  const t = useT();
  const actions = sousActions(d);
  const suite = actions.slice(1);
  const patchSuite = (s: SousAction[]) => onPatch({ suite: s });
  const retirer = (i: number) => {
    if (i > 0) return patchSuite(suite.filter((_, j) => j !== i - 1));
    const [suivante, ...reste] = suite;
    onPatch({ ...Object.fromEntries(CLES_D_UNE_ACTION.map((k) => [k, undefined])), ...suivante, suite: reste });
  };
  return (
    <div className="space-y-3">
      {actions.map((sa, i) => (
        <div key={i} data-testid="action-du-bloc" className={actions.length > 1 ? 'space-y-2 rounded-controle border border-ink-200 p-2.5' : ''}>
          {actions.length > 1 && (
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-ink-500">{t(`Action ${i + 1}`, `Action ${i + 1}`)}</span>
              <button type="button" onClick={() => retirer(i)} data-testid="action-retirer" className="text-ink-400 hover:text-danger" aria-label={t('Retirer cette action', 'Remove this action')}>
                <Icone nom="fermer" taille="petite" />
              </button>
            </div>
          )}
          <EditeurAction
            tenantId={tenantId}
            sa={sa}
            tags={tags}
            fields={fields}
            onCommitTag={onCommitTag}
            onPatch={i === 0 ? onPatch : (p) => patchSuite(suite.map((x, j) => (j === i - 1 ? { ...x, ...p } : x)))}
          />
        </div>
      ))}
      {actions.length < MAX_ACTIONS_PAR_BLOC && (
        <button type="button" onClick={() => patchSuite([...suite, { actionKind: 'set_field' }])} data-testid="action-ajouter" className="inline-flex items-center gap-1 text-xs text-brand-600 hover:underline">
          <Icone nom="ajouter" taille="petite" />{t('Ajouter une action', 'Add an action')}
        </button>
      )}
    </div>
  );
}

/** Une action du bloc : son choix, puis ce qu'il y a à régler pour elle. */
function EditeurAction({ tenantId, sa, tags, fields, onPatch, onCommitTag }: {
  tenantId: string;
  sa: SousAction;
  tags: TagCount[];
  fields: UserFieldDef[];
  onPatch: (p: Record<string, unknown>) => void;
  onCommitTag: (v: string) => void;
}) {
  const t = useT();
  const chezNous = useChezNous();
  const kind = (sa.actionKind as string) ?? 'add_tag';
  return (
    <div className="space-y-2">
      <div>
        <label className="mb-1 block text-xs font-medium text-ink-500">{t('Action', 'Action')}</label>
        {/* Changer d'action efface les réglages de l'ancienne : un reste (une valeur « dernier message », une étiquette)
            serait relu par la nouvelle, en pastille à retirer ou en champ à vider. */}
        <select value={kind} onChange={(e) => onPatch({ ...Object.fromEntries(CLES_D_UNE_ACTION.map((k) => [k, undefined])), actionKind: e.target.value })} data-testid="action-kind" className={`${cls} bg-white`}>
          <option value="add_tag">{t('Ajouter une étiquette', 'Add a tag')}</option>
          <option value="remove_tag">{t('Retirer des étiquettes', 'Remove tags')}</option>
          <option value="set_field">{t('Mettre à jour un champ', 'Update a field')}</option>
          <option value="clear_field">{t('Vider des champs', 'Clear fields')}</option>
          <option value="set_optin">{t('Passer en opt-in', 'Mark as opted in')}</option>
          <option value="set_optout">{t('Passer en opt-out', 'Mark as opted out')}</option>
          {(chezNous || kind === 'google_sheets') && <option value="google_sheets">{t('Écrire dans Google Sheets', 'Write to Google Sheets')}</option>}
        </select>
      </div>
      {kind === 'set_optin' || kind === 'set_optout' ? (
        // Le consentement n'a RIEN à configurer : le sens est dans le choix de l'action. Pas de second champ,
        // donc pas d'action « incomplète » possible, contrairement à une étiquette ou un champ laissé vide.
        <p className="text-xs leading-snug text-ink-500">
          {kind === 'set_optin'
            ? t(
              "Le contact devient destinataire des campagnes marketing. À placer après une étape où il a donné son accord, pas au hasard d’un parcours.",
              'The contact becomes eligible for marketing campaigns. Place it after a step where they agreed, not anywhere in a flow.',
            )
            : t(
              "Le contact est exclu de toute campagne, y compris de celles déjà programmées. C’est ce qu’il faut derrière un mot-clé de désinscription.",
              'The contact is excluded from every campaign, including already scheduled ones. This is what belongs behind an unsubscribe keyword.',
            )}
        </p>
      ) : kind === 'add_tag' ? (
        <TagPicker label={t('Étiquette à ajouter', 'Tag to add')} value={(sa.tag as string) ?? ''} tags={tags} onChange={(v) => onPatch({ tag: v })} onCommit={onCommitTag} />
      ) : kind === 'remove_tag' ? (
        <EtiquettesARetirer sa={sa} tags={tags} onPatch={onPatch} />
      ) : kind === 'clear_field' ? (
        <ChampsAVider sa={sa} fields={fields} onPatch={onPatch} />
      ) : kind === 'google_sheets' ? (
        <ActionGoogleSheets tenantId={tenantId} sa={sa} fields={fields} onPatch={onPatch} />
      ) : (
        <FieldValueEditor d={sa} fields={fields} onPatch={onPatch} avecValeur />
      )}
    </div>
  );
}

/** Une pastille retirable d'une liste choisie (étiquette à retirer, champ à vider). */
function Pastille({ texte, onRetirer }: { texte: string; onRetirer: () => void }) {
  const t = useT();
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-ink-100 py-0.5 pl-2.5 pr-1.5 text-xs text-ink-900">
      {texte}
      <button type="button" onClick={onRetirer} className="text-ink-400 hover:text-danger" aria-label={`${t('Retirer', 'Remove')} ${texte}`}>
        <Icone nom="fermer" taille="petite" />
      </button>
    </span>
  );
}

/** Les étiquettes qu'une action retire, en liste : chacune s'ajoute par Entrée ou en quittant la saisie. */
function EtiquettesARetirer({ sa, tags, onPatch }: { sa: SousAction; tags: TagCount[]; onPatch: (p: Record<string, unknown>) => void }) {
  const t = useT();
  const [saisie, setSaisie] = useState('');
  const liste = etiquettesARetirer(sa);
  const ajouter = (v: string) => {
    const tg = v.trim();
    setSaisie('');
    if (tg !== '' && !liste.includes(tg)) onPatch({ tags: [...liste, tg] });
  };
  return (
    <div className="space-y-1.5">
      <label className="block text-xs font-medium text-ink-500">{t('Étiquettes à retirer', 'Tags to remove')}</label>
      {liste.length > 0 && (
        <div className="flex flex-wrap gap-1.5" data-testid="etiquettes-a-retirer">
          {liste.map((tg) => <Pastille key={tg} texte={tg} onRetirer={() => onPatch({ tags: liste.filter((x) => x !== tg) })} />)}
        </div>
      )}
      <input
        list="wf-tags"
        value={saisie}
        onChange={(e) => setSaisie(e.target.value)}
        onBlur={(e) => ajouter(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); ajouter((e.target as HTMLInputElement).value); } }}
        className={cls}
        placeholder={t('vip, prospect…', 'vip, prospect…')}
      />
      <datalist id="wf-tags">{tags.map((tg) => <option key={tg.tag} value={tg.tag} />)}</datalist>
      <p className="text-xs text-ink-500">{t('Entrée pour ajouter une étiquette à la liste.', 'Press Enter to add a tag to the list.')}</p>
    </div>
  );
}

/** Les champs qu'une action vide, en liste : chacun se choisit dans le menu, qui ne propose plus ceux déjà pris. */
function ChampsAVider({ sa, fields: champsDeLEspace, onPatch }: { sa: SousAction; fields: UserFieldDef[]; onPatch: (p: Record<string, unknown>) => void }) {
  const t = useT();
  // Vider est toujours permis, un champ JSON compris.
  const fields = champsEcrivables(champsDeLEspace, t, { avecJson: true });
  const liste = champsAVider(sa);
  const restants = fields.filter((f) => !liste.some((c) => c.key === f.key));
  const libelle = (c: { key: string; label: string }) => fields.find((f) => f.key === c.key)?.label ?? (c.label || c.key);
  return (
    <div className="space-y-1.5">
      <label className="block text-xs font-medium text-ink-500">{t('Champs à vider', 'Fields to clear')}</label>
      {liste.length > 0 && (
        <div className="flex flex-wrap gap-1.5" data-testid="champs-a-vider">
          {liste.map((c) => <Pastille key={c.key} texte={libelle(c)} onRetirer={() => onPatch({ champs: liste.filter((x) => x.key !== c.key) })} />)}
        </div>
      )}
      {restants.length > 0 && (
        <select
          value=""
          data-testid="champ-a-vider-ajouter"
          onChange={(e) => {
            const f = fields.find((x) => x.key === e.target.value);
            if (f) onPatch({ champs: [...liste, { key: f.key, label: f.label }] });
          }}
          className={`${cls} bg-white`}
        >
          <option value="">{liste.length === 0 ? t('Choisir un champ…', 'Choose a field…') : t('Ajouter un champ…', 'Add a field…')}</option>
          {restants.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
        </select>
      )}
    </div>
  );
}

/**
 * Choix d'un champ de contact, et (si `avecValeur`) de la valeur à y poser : fixe, ou l'instant du passage.
 * Partagé par le bloc Action (`set_field` / `clear_field`) et par le bloc `field` LEGACY.
 */
function FieldValueEditor({ d, fields: champsDeLEspace, onPatch, avecValeur }: {
  d: Record<string, unknown>;
  fields: UserFieldDef[];
  onPatch: (p: Record<string, unknown>) => void;
  avecValeur: boolean;
}) {
  const t = useT();
  // Prénom, Nom et Email, même jamais remplis sur cet espace (`champsEcrivables`). Un champ JSON se VIDE, il ne se pose
  // pas à la main : une valeur tapée n'en serait pas un JSON valide.
  const fields = champsEcrivables(champsDeLEspace, t, { avecJson: !avecValeur });
  return (
    <div className="space-y-2">
      <div>
        <label className="mb-1 block text-xs font-medium text-ink-500">{t('Champ', 'Field')}</label>
        <select
          value={(d.fieldKey as string) ?? ''}
          onChange={(e) => { const f = fields.find((x) => x.key === e.target.value); onPatch({ fieldKey: e.target.value, fieldLabel: f?.label ?? '' }); }}
          className={`${cls} bg-white`}
        >
          <option value="">{t('Choisir…', 'Choose…')}</option>
          {fields.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
        </select>
      </div>
      {avecValeur && (
        <div>
          <label className="mb-1 block text-xs font-medium text-ink-500">{t('Valeur', 'Value')}</label>
          <select
            data-testid="champ-valeur-nature"
            value={d.valueKind === 'now' || d.valueKind === 'derniere_saisie' ? String(d.valueKind) : 'fixed'}
            onChange={(e) => onPatch({ valueKind: e.target.value })}
            className={`${cls} bg-white`}
          >
            <option value="fixed">{t('valeur fixe', 'fixed value')}</option>
            <option value="now">{t('maintenant (date + heure)', 'now (date + time)')}</option>
            <option value="derniere_saisie">{t('dernier message du contact', 'contact’s last message')}</option>
          </select>
          {d.valueKind === 'now' ? (
            <p className="mt-1.5 text-xs text-ink-500">{t('Pose la date et l’heure du moment où le contact atteint ce bloc, dans votre fuseau, utile pour une condition « avant / après ».', 'Sets the date and time when the contact reaches this block, in your time zone, useful for a “before / after” condition.')}</p>
          ) : d.valueKind === 'derniere_saisie' ? (
            <p className="mt-1.5 text-xs text-ink-500">{t('Recopie dans ce champ le dernier message écrit par le contact. S’il n’a encore rien écrit, le champ est vidé.', 'Copies the contact’s last written message into this field. If they haven’t written anything yet, the field is emptied.')}</p>
          ) : (
            <input value={(d.value as string) ?? ''} onChange={(e) => onPatch({ value: e.target.value })} className={`${cls} mt-1.5`} placeholder={t('valeur à poser', 'value to set')} />
          )}
        </div>
      )}
    </div>
  );
}

/**
 * 🔴 OÙ S'ENREGISTRE CHAQUE ÉLÉMENT DU FORMULAIRE, POUR CE SCÉNARIO (Julien, 2026-11-10). Une ligne par élément que le
 * formulaire renvoie, avec son champ : celui du formulaire (Contenu > Formulaires), ou vide pour un formulaire créé dans
 * le Business Manager, que rien ne range. Changer une ligne ne vaut que pour ce bloc et remplace, pour cet élément, le
 * réglage du formulaire (`web/lib/partage/rangement-formulaire.ts`). Le bloc ne garde que les lignes changées : revenir
 * au champ du formulaire efface l'exception.
 */
function RangementDuFormulaire({ tenantId, flowId, d, fields: champsDeLEspace, onPatch }: {
  tenantId: string;
  flowId: string;
  d: Record<string, unknown>;
  fields: UserFieldDef[];
  onPatch: (p: Record<string, unknown>) => void;
}) {
  const t = useT();
  const fields = champsEcrivables(champsDeLEspace, t);
  const [lu, setLu] = useState<{ source: 'messagingme' | 'meta'; sorties: SortieDeFormulaire[] } | { erreur: string } | null>(null);
  useEffect(() => {
    let vivant = true;
    listSortiesFormulaire(tenantId, flowId)
      .then((r) => { if (vivant) setLu({ source: r.source, sorties: Array.isArray(r.sorties) ? r.sorties : [] }); })
      .catch((err: unknown) => {
        if (!vivant) return;
        // 404 : la console est partie avant l'API qui porte la route, ou le formulaire n'est plus là. Le bloc reste
        // utilisable, seul le rangement attend.
        setLu({
          erreur: err instanceof ApiError && err.status === 404
            ? t('Le rangement de ce formulaire n’est pas encore disponible. Réessayez dans quelques minutes.', 'This form’s field mapping is not available yet. Try again in a few minutes.')
            : err instanceof Error ? err.message : t('Lecture impossible.', 'Could not read it.'),
        });
      });
    return () => { vivant = false; };
  }, [tenantId, flowId, t]);

  const rangement = rangementDuBloc(d);
  const libelleDe = (cle: string): string => (cle === PROFILE_NAME_SAVE_KEY
    ? t('Nom WhatsApp', 'WhatsApp name')
    : fields.find((f) => f.key === cle)?.label ?? cle);

  return (
    <div className="space-y-2 rounded-controle border border-ink-200 bg-ink-50/50 p-2" data-testid="formulaire-rangement">
      <p className="text-xs font-medium text-ink-500">{t('Enregistrer les réponses dans', 'Save the answers to')}</p>
      {lu === null && <p className="text-xs text-ink-500">{t('Lecture du formulaire…', 'Reading the form…')}</p>}
      {lu !== null && 'erreur' in lu && <p className="text-xs text-danger" data-testid="formulaire-rangement-erreur">{lu.erreur}</p>}
      {lu !== null && 'sorties' in lu && lu.sorties.length === 0 && (
        <p className="text-xs text-ink-500">{t('Ce formulaire ne renvoie aucun élément.', 'This form returns no element.')}</p>
      )}
      {lu !== null && 'sorties' in lu && lu.sorties.map((s) => {
        const exception = Object.prototype.hasOwnProperty.call(rangement, s.cle);
        const valeur = exception ? rangement[s.cle]! : s.cible;
        const changer = (v: string) => {
          const suivant = { ...rangement };
          if (v === s.cible) delete suivant[s.cle];
          else suivant[s.cle] = v;
          onPatch({ rangement: suivant });
        };
        // Une cible qu'aucune option ne porte (le nom WhatsApp d'un ancien réglage, un champ supprimé) reste affichée :
        // un sélecteur qui montrerait « Ne pas enregistrer » mentirait sur ce qui se passe.
        const horsListe = [s.cible, valeur].filter((c, i, tous) => c !== '' && tous.indexOf(c) === i && !fields.some((f) => f.key === c));
        return (
          <div key={s.cle}>
            <label className="mb-1 block text-xs text-ink-900" title={s.cle}>{s.libelle}</label>
            <select value={valeur} onChange={(e) => changer(e.target.value)} data-testid={`formulaire-rangement-${s.cle}`} className={`${cls} bg-white`}>
              <option value="">{t('Ne pas enregistrer', 'Do not save')}</option>
              {horsListe.map((c) => <option key={c} value={c}>{libelleDe(c)}</option>)}
              {fields.map((f) => <option key={f.key} value={f.key}>{f.label || f.key}</option>)}
            </select>
            {exception && (
              <p className="mt-0.5 text-xs text-ink-500" data-testid={`formulaire-rangement-exception-${s.cle}`}>
                {s.cible === ''
                  ? t('Pour ce scénario seulement.', 'For this scenario only.')
                  : t(`Pour ce scénario seulement : le formulaire range ailleurs dans « ${libelleDe(s.cible)} ».`, `For this scenario only: the form otherwise saves to “${libelleDe(s.cible)}”.`)}
              </p>
            )}
          </div>
        );
      })}
      {lu !== null && 'sorties' in lu && lu.source === 'meta' && lu.sorties.length > 0 && (
        <p className="text-xs text-ink-500">
          {t('Formulaire créé dans le Business Manager : rien n’est enregistré tant qu’aucun champ n’est choisi ici. Une case de consentement s’y enregistre comme une autre réponse, mais n’inscrit pas le contact aux campagnes marketing : seul un formulaire construit dans Messaging Me le fait.', 'Form created in Business Manager: nothing is saved until a field is chosen here. A consent checkbox is saved like any other answer, but does not opt the contact in to marketing campaigns: only a form built in Messaging Me does.')}
        </p>
      )}
    </div>
  );
}

/**
 * L'ADRESSE DU BOUTON DE LIEN d'un message rapide. Un champ de la fiche peut en porter une partie
 * (`https://site.fr/rdv?id={{...}}`) ou l'adresse ENTIÈRE : c'est le cas qui l'a fait naître, le lien d'un devis
 * HubSpot posé sur la fiche (`hs_calc_lien_devis`). Le moteur la remplit à l'envoi (`lienPourLeContact`,
 * src/workflow/engine.ts), en WhatsApp seulement.
 *
 * Un `input` nu plutôt que l'éditeur à pastilles : une adresse se colle et se corrige caractère par caractère. Le jeton
 * s'insère au curseur par LE sélecteur de variables, comme dans le sujet d'un modèle d'e-mail, et la ligne du dessous
 * nomme par leur LIBELLÉ les champs que l'adresse utilise. Composant à part pour sa `ref`, comme `FonctionJs` pour
 * son état : un hook dans le panneau serait appelé pour les seize natures de bloc.
 */
function AdresseDuLien({ valeur, fields, onChange }: {
  valeur: string;
  fields: UserFieldDef[];
  onChange: (v: string) => void;
}) {
  const t = useT();
  const champ = useRef<HTMLInputElement>(null);
  const url = valeur.trim();
  const noms = [...new Set([...url.matchAll(/\{\{\s*([\w.-]+)\s*\}\}/g)].map((m) => m[1]!))];
  // ⚠️ MIROIR ALLÉGÉ de `problemeLienBouton` et `lienPourLeContact` (src/workflow/engine.ts) : l'écran dit la règle à
  // la saisie, le moteur la fait respecter à l'envoi. D'accord sur le PRINCIPE : `http(s)://` en tête, ou un champ qui
  // porte l'adresse entière. Le reste ne se juge qu'à l'envoi, une fois la fiche lue.
  const mauvaise = url !== '' && !/^(https?:\/\/|\{\{)/i.test(url);
  const libelles = emailVariableFields(fields, t);
  const utilises = noms.map((n) => libelles.find((f) => f.key === n)?.label ?? n).join(', ');
  // Un champ qui OUVRE l'adresse doit la porter entière. Les liens HubSpot sont de type lien (`typeChampHubspot`) ; un
  // autre type n'est pas forcément faux (un champ texte peut porter une adresse), d'où un avertissement, pas une erreur.
  // Champ introuvable (liste pas encore chargée) : on ne dit rien plutôt qu'une fausse alerte.
  const tete = /^\{\{\s*([\w.-]+)\s*\}\}/.exec(url)?.[1];
  const champDeTete = tete === undefined ? undefined : libelles.find((f) => f.key === tete);
  const teteDouteuse = champDeTete !== undefined && champDeTete.type !== 'url';

  function inserer(cle: string) {
    const jeton = `{{${cle}}}`;
    const debut = champ.current?.selectionStart ?? valeur.length;
    const fin = champ.current?.selectionEnd ?? valeur.length;
    onChange(valeur.slice(0, debut) + jeton + valeur.slice(fin));
    const curseur = debut + jeton.length;
    requestAnimationFrame(() => { champ.current?.focus(); champ.current?.setSelectionRange(curseur, curseur); });
  }

  return (
    <div>
      <input
        ref={champ}
        value={valeur}
        onChange={(e) => onChange(e.target.value)}
        className={cls}
        placeholder="https://…"
        data-testid="quick-node-lien-url"
      />
      <div className="mt-1 flex items-start justify-between gap-2">
        <p className="text-xs text-ink-500" data-testid="quick-node-lien-champs">
          {noms.length > 0 && t(
            `Remplie à l’envoi avec : ${utilises}. Champ vide sur la fiche du contact : le message ne part pas. En WhatsApp seulement, un parcours RCS le refuse.`,
            `Filled at sending time with: ${utilises}. Empty field on the contact record: the message does not go out. WhatsApp only, an RCS journey rejects it.`,
          )}
        </p>
        <SelecteurVariable fields={fields} onInsert={inserer} testId="quick-node-lien-variable" className="shrink-0" />
      </div>
      {mauvaise && (
        <p className="mt-1 text-xs text-danger" data-testid="quick-node-lien-erreur">
          {t('L’adresse doit commencer par http://, https:// ou par une variable qui porte l’adresse entière : sinon WhatsApp refuse le message entier.', 'The address must start with http://, https:// or with a variable that holds the whole address, otherwise WhatsApp rejects the whole message.')}
        </p>
      )}
      {teteDouteuse && (
        <p className="mt-1 text-xs text-alerte-700" data-testid="quick-node-lien-type">
          {t(
            `« ${champDeTete.label} » n’est pas un champ de type lien : il doit contenir une adresse complète (https://…), sinon le message ne part pas.`,
            `“${champDeTete.label}” is not a link field: it must hold a full address (https://…), otherwise the message does not go out.`,
          )}
        </p>
      )}
    </div>
  );
}

export function ConfigPanel({
  node, tenantId, workflowId, blocsDuScenario = [], isRoot, campaignEligible, onPatch, onDelete, templates, flows, tags, fields, usageChamps, emailAccounts, emailTemplates, rcsMessages, agents, membres, groupes = null, requetes, onCommitTag, onCreerChamp, mbaEnabled, alerteFenetre = null,
  tousLesTemplates, modelesDeBloc, onEcrireModele, donneesEvenement, rayon,
}: {
  /**
   * Les données de l'événement d'un scénario Shopify (menu « Scénario », lot 5) : le choix des variables d'un template et
   * `{{shopify.<clé>}}` dans un texte WhatsApp. Absentes au Builder général.
   */
  donneesEvenement?: readonly DonneeEvenement[];
  /** Le rayon du scénario : le premier bloc verrouillé dit qui l'envoie (Shopify, ou HubSpot au lot 6c). */
  rayon?: string;
  /**
   * Menu « Scénario », lot 3. La liste COMPLÈTE des templates (la valeur d'un bloc peut être un template en validation,
   * qui doit rester affiché), l'état chez Meta des templates écrits depuis un bloc, et l'ouverture du formulaire du bloc.
   * Absents (un hôte d'avant le lot) : la liste des approuvés, aucun état, aucun bouton.
   */
  tousLesTemplates?: TemplateSummary[];
  modelesDeBloc?: ReadonlyMap<string, { etat: string; raison: string | null }>;
  onEcrireModele?: (mode: 'nouveau' | 'modifier') => void;
  node: RFNode;
  /** Workspace courant : le champ visuel du bloc RCS téléverse dans SA médiathèque. */
  tenantId: string;
  /** Le scénario édité, et ses blocs tels qu'on les édite : le bloc « Aller à » y choisit sa cible (RC5). */
  workflowId?: string;
  blocsDuScenario?: RFNode[];
  /** Ce bloc est-il la RACINE du scénario (sans arête entrante) ? C'est lui que la règle campagne regarde. */
  isRoot: boolean;
  /** Le scénario est-il lançable en campagne broadcast (ce qui OUVRE doit être un template configuré) ? */
  campaignEligible: boolean;
  onPatch: (p: Record<string, unknown>) => void; onDelete: () => void;
  templates: TemplateSummary[]; flows: FlowSummary[]; tags: TagCount[]; fields: UserFieldDef[];
  /** Crée un champ de contact sans quitter le scénario, et rend sa CLÉ (ou `null` si le nom est refusé).
   *  Optionnel : absent, les listes de champs restent en lecture seule, ce qui est l'ancien comportement. */
  onCreerChamp?: (label: string) => Promise<string | null>;
  /** Relévé « champ rempli sur N fiches ». null = indisponible -> le sélecteur s'affiche sans compteur. */
  usageChamps: { total: number; parChamp: Record<string, number> } | null;
  emailAccounts: EmailAccount[]; emailTemplates: EmailTemplate[]; rcsMessages: RcsMessage[];
  /** Agents IA actifs, pour le sélecteur du bloc agent. `null` = liste pas encore chargée : on ne peut alors
   *  pas AFFIRMER qu'un agent a disparu. */
  agents: AgentResume[] | null;
  /** Membres de l'équipe, pour l'affectation du bloc « passer à un humain ». `null` = pas encore chargés. */
  membres?: Array<{ id: string; name: string | null; email: string }> | null;
  /** Les groupes de l'Inbox pour le même bloc (lot 3 des groupes) : leur liste, l'offre qui les ouvre, ou `null` (inconnus). */
  groupes?: GroupesDuBloc;
  /** Appels déclarés dans Tools > Connecteurs API, pour le bloc « Appel API ». `null` = pas encore chargés. */
  requetes?: Array<{ id: string; label: string; methode: string; chemin: string; systeme?: string }> | null;
  onCommitTag: (tag: string) => void;
  /** L'agent de Meta est-il allumé ? Le bloc « Envoyer au MBA » l'avertit sinon (RC6). `undefined` = non lu : rien n'est dit. */
  mbaEnabled?: boolean;
  /** Ce bloc part fenêtre fermée depuis un départ du scénario (menu « Scénario », lot 2) : la phrase qui dit quoi faire. */
  alerteFenetre?: string | null;
}) {
  const t = useT();
  const d = node.data as Record<string, unknown>;
  const wfType = (d.wfType as WorkflowNodeType) ?? 'template';
  // Le premier bloc d'une automation (décision 13) : jamais supprimé, rien ne mène à lui, toujours un template.
  const verrouille = estPremierBlocVerrouille(d);
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-900"><Icone nom={nodeMetaOf(wfType).icone} />{t(...nodeMetaOf(wfType).label)}</span>
        {!verrouille && <button onClick={onDelete} className="text-xs text-danger hover:underline">{t('Supprimer', 'Delete')}</button>}
      </div>
      {verrouille && (
        <p className="rounded-controle border border-ink-200 bg-ink-50 px-2.5 py-2 text-xs leading-snug text-ink-700" data-testid="panneau-premier-bloc">
          {rayon === 'hubspot'
            // Décision 38 : les données d'un deal se lisent sur la fiche (les champs `hs_*` importés), pas dans le parcours.
            ? t(
              'Le premier message de l’automation : il part à chaque événement HubSpot, puis la suite du scénario répond au client. Il reste un template, et rien ne mène à lui. Ses variables lisent la fiche du contact, où s’écrivent les champs HubSpot importés.',
              'The automation’s first message: it goes out on each HubSpot event, then the rest of the scenario answers the customer. It stays a template, and nothing leads to it. Its variables read the contact record, where imported HubSpot fields are written.',
            )
            : rayon === 'woocommerce'
              ? t(
                'Le premier message de l’automation : il part à chaque commande WooCommerce, puis la suite du scénario répond au client. Il reste un template, et rien ne mène à lui.',
                'The automation’s first message: it goes out on each WooCommerce order, then the rest of the scenario answers the customer. It stays a template, and nothing leads to it.',
              )
              : t(
                'Le premier message de l’automation : Shopify l’envoie à chaque événement, puis la suite du scénario répond au client. Il reste un template, et rien ne mène à lui.',
                'The automation’s first message: Shopify sends it on each event, then the rest of the scenario answers the customer. It stays a template, and nothing leads to it.',
              )}
        </p>
      )}

      {/* Lot D : ouvrir sur autre chose qu'un template est désormais AUTORISÉ (l'enregistrement passe). Ce n'est
          plus une erreur mais une CONSÉQUENCE à connaître : le scénario sort du champ des campagnes broadcast.
          L'avertissement se pose sur la RACINE et suit la MÊME règle que le sélecteur de campagne
          (`isCampaignEligible`), donc il couvre aussi « tag -> template » et un template sans nom choisi. */}
      {alerteFenetre !== null && (
        <p className="rounded-controle border border-alerte-300 bg-alerte-50 px-2.5 py-2 text-xs leading-snug text-alerte-800" data-testid="panneau-alerte-fenetre">
          {alerteFenetre}
        </p>
      )}

      {isRoot && !campaignEligible && (
        <p className="rounded-controle border border-alerte-300 bg-alerte-50 px-2.5 py-2 text-xs leading-snug text-alerte-800">
          {wfType === 'template'
            ? t('Choisissez le template de ce bloc : tant qu’il est vide, ce scénario ne pourra pas être lancé en campagne.',
                'Pick this block’s template: while it is empty, this scenario cannot be launched as a campaign.')
            : t('Ce scénario ne pourra pas être lancé en campagne : une campagne part sur une audience froide, donc le premier message envoyé doit être un template. Une étiquette, une action ou une condition avant lui ne posent aucun problème. Il reste utilisable quand le contact vient d’écrire.', 'This scenario cannot be launched as a campaign: a campaign targets a cold audience, so the first message sent must be a template. A tag, an action or a condition before it is fine. It stays usable when the contact has just written.')}
        </p>
      )}

      <div>
        <label className="mb-1 block text-xs font-medium text-ink-500">{t('Nom du bloc', 'Block name')}</label>
        <input value={(d.name as string) ?? ''} maxLength={64} onChange={(e) => onPatch({ name: e.target.value })} className={cls} placeholder={t('optionnel (ex. « Relance J+3 »)', 'optional (e.g. “Follow-up D+3”)')} />
      </div>

      {/* La NATURE d'un bloc se choisit à sa CRÉATION (palette, ou liste proposée quand on tire une flèche) et
          ne se change plus ici : ce panneau ne sert qu'à configurer. Changer le type d'un bloc déjà relié
          laissait derrière lui de la config d'un autre type et des sorties devenues fausses. */}
      <div className="flex items-center gap-2">
        <Icone nom={nodeMetaOf(wfType).icone} taille="petite" />
        <span className="text-xs font-medium text-ink-500">{t(...nodeMetaOf(wfType).label)}</span>
        {typeof d.code === 'string' && d.code !== '' && (
          <span className="ml-auto font-mono text-xs text-ink-500" title={t('Code public (API) du bloc, posé au 1er enregistrement', 'Public code (API) of the block, set on first save')}>{d.code}</span>
        )}
      </div>

      {wfType === 'wait' && (() => {
        // Le mode est lu défensivement, comme côté serveur (`waitMode`) : un bloc enregistré avant le
        // 2026-09-08 n'a pas ce champ et reste un délai, exactement comme avant.
        const mode = ['delai', 'date', 'heures_ouvrees'].includes(String(d.waitMode ?? 'delai')) ? String(d.waitMode ?? 'delai') : 'delai';
        return (
        <div>
          <label className="mb-1 block text-xs font-medium text-ink-500">{t('Reprendre le parcours…', 'Resume the parcours…')}</label>
          <select value={mode} onChange={(e) => onPatch({ waitMode: e.target.value })} className={`${cls} w-full bg-white`}>
            <option value="delai">{t('après un délai', 'after a delay')}</option>
            <option value="date">{t('à une date précise', 'at a precise date')}</option>
            <option value="heures_ouvrees">{t('aux prochaines heures ouvrées', 'at the next business hours')}</option>
          </select>

          {mode === 'delai' && (() => {
            // En secondes, la pause courte entre deux messages : 59 au plus, au-delà les minutes prennent le relais.
            const unite = String(d.unit ?? 'hours');
            const enSecondes = unite === 'seconds';
            const borne = (v: number) => Math.max(1, Math.min(enSecondes ? 59 : Number.MAX_SAFE_INTEGER, Math.floor(v) || 1));
            return (
              <>
                <div className="mt-2 flex gap-2">
                  <input
                    type="number"
                    min={1}
                    {...(enSecondes ? { max: 59 } : {})}
                    value={Number(d.delay ?? 1)}
                    onChange={(e) => onPatch({ delay: borne(Number(e.target.value)) })}
                    className={`${cls} w-24`}
                  />
                  <select
                    value={unite}
                    onChange={(e) => onPatch(e.target.value === 'seconds'
                      ? { unit: 'seconds', delay: Math.min(59, Number(d.delay ?? 1) || 1) }
                      : { unit: e.target.value })}
                    className={`${cls} bg-white`}
                  >
                    <option value="seconds">{t('secondes', 'seconds')}</option>
                    <option value="minutes">{t('minutes', 'minutes')}</option>
                    <option value="hours">{t('heures', 'hours')}</option>
                    <option value="days">{t('jours', 'days')}</option>
                  </select>
                </div>
                {enSecondes && (
                  <p className="mt-1 text-xs text-ink-500">{t('Au-delà de 59 secondes, passez en minutes.', 'Beyond 59 seconds, switch to minutes.')}</p>
                )}
              </>
            );
          })()}

          {mode === 'date' && (
            <>
              <input
                type="datetime-local"
                data-testid="wait-date"
                value={String(d.waitDate ?? '')}
                onChange={(e) => onPatch({ waitDate: e.target.value })}
                className={`${cls} mt-2 w-full bg-white`}
              />
              <p className="mt-1 text-xs text-ink-500">
                {t("Cette date vaut pour tous les contacts qui passent par ce bloc, dans le fuseau de l’espace (onglet Paramètres). Une date déjà passée ne retient personne : le parcours continue tout de suite. Au-delà de 30 jours d’attente, la reprise est ramenée à 30 jours.", 'This date applies to every contact going through this block, in the workspace time zone (Settings tab). A date already past holds nobody: the parcours continues right away. Beyond 30 days of waiting, the resume is capped at 30 days.')}
              </p>
            </>
          )}

          {mode === 'heures_ouvrees' && (
            <p className="mt-2 text-xs text-ink-500">
              {t("S’il est 1 h du matin, le parcours reprend à l’ouverture du jour, telle qu’elle est réglée dans l’onglet Paramètres. Si on est déjà dans les heures ouvertes, il continue sans attendre. Si aucun jour n’est ouvert, ce bloc ne retient personne : le parcours continue tout de suite.", 'If it is 1am, the parcours resumes at the opening time set in the Settings tab. If it is already within business hours, it continues without waiting. If no day is open at all, this block holds nobody: the parcours continues right away.')}
            </p>
          )}

          {mode !== 'delai' && (
            <p className="mt-1 text-xs text-alerte-700">
              {/* Ce texte annonçait « refusé à la publication » : rien ne le refuse (la route `/publish` ignore ce montage),
                  l'éditeur n'en fait qu'un bandeau. Au réveil, c'est la fenêtre RÉELLE qui décide (`executor.resume`). */}
              {t("La durée de cette attente n’est pas connue d’avance : elle est donc comptée pour une attente longue. Au réveil, si le contact ne vous a pas écrit depuis 24 heures, seul un template part : un message rapide, une question ou un formulaire placé après ne part pas, et la conversation passe à votre équipe.", 'The length of this wait is not known in advance, so it counts as a long wait. On waking, if the contact has not written to you in the last 24 hours, only a template goes out: a quick message, a question or a form placed after it does not, and the conversation goes to your team.')}
            </p>
          )}
        </div>
        );
      })()}

      {wfType === 'rcs_message' && (() => {
        // Les boutons d'un bloc sont du JSON libre dans `node.data` : `boutonsDepuisNode` les relit de façon
        // DÉFENSIVE (une forme inconnue redevient un bouton « Réponse » réparable en un clic) et rend la même
        // structure typée que les deux autres écrans, qui partagent l'éditeur ci-dessous.
        const boutons = boutonsDepuisNode(d.suggestions);
        // 🔴 D'où vient le message : de la BIBLIOTHÈQUE, ou composé ICI. Demandé par Julien le 2026-08-26 :
        // afficher l'image et le texte à modifier sous un message pris en bibliothèque n'a pas de sens, on
        // vient justement de choisir un message tout fait.
        //
        // Défaut « composé ici » : les blocs DÉJÀ construits n'ont pas ce marqueur et doivent garder leurs
        // champs éditables. Le contenu reste COPIÉ dans le bloc dans les deux cas, c'est de l'affichage.
        const source = d.rcsSource === 'bibliotheque' ? 'bibliotheque' : 'libre';
        const composeIci = source === 'libre';
        return (
          <div className="space-y-3">
            <div className="flex gap-1 rounded-controle bg-ink-50 p-1" role="group">
              {([['bibliotheque', t('Message enregistré', 'Saved message')], ['libre', t('Composer ici', 'Compose here')]] as const).map(([v, libelle]) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => onPatch({ rcsSource: v })}
                  data-testid={`rcs-node-source-${v}`}
                  className={`flex-1 rounded-controle px-2 py-1 text-xs font-medium transition-colors duration-150 ${source === v ? 'bg-white text-ink-900' : 'text-ink-500 hover:text-ink-900'}`}
                >
                  {libelle}
                </button>
              ))}
            </div>
            <div className={composeIci ? 'hidden' : undefined}>
              <label className="mb-1 block text-xs font-medium text-ink-500">{t('Partir d’un message enregistré', 'Start from a saved message')}</label>
              <select
                value=""
                onChange={(e) => {
                  const m = rcsMessages.find((x) => x.id === e.target.value);
                  // COPIE, pas référence : le bloc devient autonome. Modifier la bibliothèque ensuite ne
                  // réécrit donc PAS les scénarios déjà construits, et un message supprimé ne casse rien.
                  const b = versBrouillonRcs(m?.content ?? null);
                  if (b) onPatch({ text: b.text, imageUrl: b.imageUrl, suggestions: b.suggestions });
                }}
                className={`${cls} bg-white`}
                data-testid="rcs-node-library"
              >
                <option value="">{rcsMessages.length === 0 ? t('Aucun message enregistré', 'No saved message') : t('Choisir…', 'Choose…')}</option>
                {rcsMessages.filter((m) => versBrouillonRcs(m.content) !== null).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                {/* 🔴 GRISÉS AVEC LEUR RAISON, JAMAIS CACHÉS : le produit ne fait pas disparaître une option
                    indisponible. Un carrousel dans un parcours pose la question de ses SORTIES (une par bouton
                    de chaque carte) : c'est le lot 3 de la spec du 2026-09-21, pas encore construit. */}
                {rcsMessages.filter((m) => m.content?.kind === 'carousel').map((m) => (
                  <option key={m.id} value={m.id} disabled>{m.name} {t('(carrousel : pas encore dans un scénario)', '(carousel: not yet in a scenario)')}</option>
                ))}
              </select>
              <p className="mt-1 text-xs text-ink-500">
                {t('Le message est copié dans ce bloc : le modifier ici ne touche pas la bibliothèque, et modifier la bibliothèque ne touche pas ce bloc.', 'The message is copied into this block: editing it here does not touch the library, and editing the library does not touch this block.')}
              </p>
            </div>

            {!composeIci && (
              // Ce qui a été copié, montré tel que le contact le verra. Sans ça, masquer les champs laisserait
              // un panneau qui ne dit RIEN du message choisi. Même composant que l'aperçu de l'inbox.
              <div data-testid="rcs-node-apercu">
                <RcsPreview
                  brouillon={{ text: (d.text as string) ?? '', imageUrl: (d.imageUrl as string) ?? '', suggestions: boutons }}
                  vide={t('Choisissez un message enregistré ci-dessus.', 'Pick a saved message above.')}
                />
              </div>
            )}

            <div className={composeIci ? undefined : 'hidden'}>
              <label className="mb-1 block text-xs font-medium text-ink-500">{t('Image d’en-tête (facultatif)', 'Header image (optional)')}</label>
              <ChampImageHebergee
                tenantId={tenantId}
                valeur={(d.imageUrl as string) ?? ''}
                onChange={(imageUrl) => onPatch({ imageUrl })}
                testIdPrefix="rcs-node"
                compact
              />
              <p className="mt-1 text-xs text-ink-500">
                {t('JPEG, PNG ou GIF, 2 Mo maximum. Avec un visuel, le texte est limité à 2000 caractères et les boutons passent en liste.', 'JPEG, PNG or GIF, 2 MB maximum. With a visual, the text is capped at 2000 characters and the buttons switch to a list.')}
              </p>
            </div>

            <div className={composeIci ? undefined : 'hidden'}>
              <ChampCorpsVariables
                valeur={(d.text as string) ?? ''}
                onChange={(text) => onPatch({ text })}
                fields={fields}
                label={t('Message RCS', 'RCS message')}
                testId="rcs-node-text"
                max={maxTexteRcs(String(d.imageUrl ?? ''))}
                compact
              />
              <p className="mt-1 text-xs text-ink-500">
                {t('« Variable » insère un champ du contact, remplacé à l’envoi par sa fiche.', '“Variable” inserts a contact field, filled in from their record at send time.')}
              </p>
            </div>

            <div className={composeIci ? undefined : 'hidden'}>
              <label className="mb-1 block text-xs font-medium text-ink-500">{t('Boutons', 'Buttons')}</label>
              <RcsButtonsEditor
                boutons={boutons}
                onChange={(suggestions) => onPatch({ suggestions })}
                // Même règle que les deux autres écrans : un visuel fait passer les boutons DANS la carte,
                // où ils s'affichent en liste pleine largeur, et où le protocole en accepte 4.
                max={String(d.imageUrl ?? '').trim() !== '' ? MAX_BOUTONS_CARTE : MAX_BOUTONS_RCS}
                dateFields={fields}
                compact
                testIdPrefix="rcs-node"
              />
            </div>
          </div>
        );
      })()}

      {wfType === 'template' && (() => {
        // Menu « Scénario », lot 3 : le template du bloc tel que Meta le connaît (la liste COMPLÈTE : il peut être en
        // validation), son état s'il a été écrit depuis un bloc, et ce que le formulaire du bloc peut en reprendre.
        const nom = typeof d.templateName === 'string' ? d.templateName : '';
        const liste = tousLesTemplates ?? templates;
        const actuel = nom === '' ? undefined
          : liste.find((x) => x.name === nom && x.language === d.language) ?? liste.find((x) => x.name === nom);
        const etat = nom === '' ? undefined : modelesDeBloc?.get(`${nom}|${String(d.language ?? 'fr')}`);
        const horsListe = nom !== '' && !templates.some((x) => x.name === nom);
        // La règle de l'écran Templates et de `modifierUnModele` (`editable`, relecture de 3b) : un bouton d'appel, un code à
        // copier ou un catalogue bloquent aussi l'édition ; le carousel et l'en-tête média, pour une réponse plus ancienne.
        const modifiable = !!actuel && actuel.editable !== false && !actuel.isCarousel
          && !(actuel.headerFormat === 'IMAGE' || actuel.headerFormat === 'VIDEO' || actuel.headerFormat === 'DOCUMENT');
        return (
        <div>
          <label className="mb-1 block text-xs font-medium text-ink-500">{t('Template à envoyer', 'Template to send')}</label>
          {/* Changer de template vide aussi le PDF choisi pour l'en-tête : il valait pour l'autre template. */}
          <select value={nom} onChange={(e) => { const tpl = templates.find((x) => x.name === e.target.value); onPatch({ templateName: e.target.value, language: tpl?.language ?? 'fr', templateButtons: tpl?.buttons ?? [], templateCards: carouselOutputs(tpl), variables: [], documentUrl: '' }); }} className={`${cls} bg-white`} data-testid="template-du-bloc">
            <option value="">{t('Choisir…', 'Choose…')}</option>
            {/* La valeur du bloc reste affichée même si elle n'est pas (encore) approuvée : sinon « Choisir… » ferait croire
                que le bloc n'envoie rien. La liste, elle, ne propose que les approuvés. */}
            {horsListe && <option value={nom}>{nom}</option>}
            {templates.map((tpl) => <option key={tpl.id || tpl.name} value={tpl.name}>{tpl.name}</option>)}
          </select>
          {etat && etat.etat !== 'approuve' && (
            <p className={`mt-1 text-xs ${etat.etat === 'refuse' ? 'text-danger' : 'text-alerte-700'}`} data-testid="template-du-bloc-etat" data-etat={etat.etat}>
              {etat.etat === 'refuse'
                ? t(`Refusé par Meta${etat.raison ? ` (raison : ${etat.raison})` : ''} : écrivez-en un autre, ou choisissez un template approuvé.`, `Rejected by Meta${etat.raison ? ` (reason: ${etat.raison})` : ''}: write another one, or choose an approved template.`)
                : t('En validation chez Meta : publiez le scénario, il partira à l’approbation.', 'Under review at Meta: publish the scenario, it will go live on approval.')}
            </p>
          )}
          {onEcrireModele && (
            <div className="mt-2 flex flex-wrap gap-2">
              <Bouton variante="secondaire" taille="petite" type="button" onClick={() => onEcrireModele('nouveau')} data-testid="template-ecrire">
                {t('Écrire un nouveau template', 'Write a new template')}
              </Bouton>
              {modifiable && (
                <Bouton variante="secondaire" taille="petite" type="button" onClick={() => onEcrireModele('modifier')} data-testid="template-modifier">
                  {t('Modifier ce template', 'Edit this template')}
                </Bouton>
              )}
            </div>
          )}
          {onEcrireModele && actuel && !modifiable && (
            <p className="mt-1 text-xs text-ink-500">{t('Un carousel ou un en-tête image, vidéo ou document se modifie dans Contenu > Templates.', 'A carousel or an image, video or document header is edited in Content > Templates.')}</p>
          )}
          {Array.isArray(d.templateCards) && (d.templateCards as unknown[]).length > 0 ? (
            <p className="mt-1 text-xs text-ink-500">{t('Carousel : chaque réponse rapide de chaque carte devient une ', 'Carousel: each quick reply on each card becomes an ')}<b>{t('sortie', 'output')}</b>{t(' à relier (point à droite du bloc, « C1 » = carte 1). Les boutons lien ne se relient pas : ils ouvrent le navigateur et ne renvoient rien.', ' to connect (dot on the right of the block, “C1” = card 1). Link buttons cannot be connected: they open the browser and send nothing back.')}</p>
          ) : Array.isArray(d.templateButtons) && (d.templateButtons as unknown[]).length > 0 ? (
            <p className="mt-1 text-xs text-ink-500">{t('Chaque bouton de réponse rapide devient une ', 'Each quick-reply button becomes an ')}<b>{t('sortie', 'output')}</b>{t(' à relier (point à droite du bloc). Les boutons lien/formulaire ne se relient pas.', ' to connect (dot on the right of the block). Link/form buttons cannot be connected.')}</p>
          ) : null}
          {typeof d.templateName === 'string' && d.templateName !== '' && (
            <VariablesDuTemplate
              key={`${node.id}:${d.templateName}:${String(d.language ?? '')}`}
              tenantId={tenantId}
              template={actuel}
              variables={d.variables}
              fields={fields}
              donnees={donneesEvenement}
              onPatch={onPatch}
            />
          )}
          {actuel?.headerFormat === 'DOCUMENT' && !actuel.isCarousel && (
            <DocumentDuBloc
              key={`${node.id}:document:${actuel.name}:${actuel.language}`}
              tenantId={tenantId}
              template={actuel}
              valeur={typeof d.documentUrl === 'string' ? d.documentUrl : ''}
              fields={fields}
              onPatch={onPatch}
            />
          )}
          {/* « Si le contact ne répond pas » (menu « Scénario », lot 2) : la relance qui part sans réponse. */}
          <div className="mt-3">
            <ReglageSansReponse nodeId={node.id} d={d} onPatch={onPatch} prefixe="template" />
          </div>
        </div>
        );
      })()}
      {wfType === 'question' && (() => {
        // Lecture DÉFENSIVE : `data` est du JSON libre, un scénario enregistré par une version antérieure ne
        // doit jamais faire tomber le panneau. Une forme inattendue donne une ligne vide, pas un crash.
        const rows: Array<{ title: string; description: string }> = Array.isArray(d.rows)
          ? (d.rows as Array<{ title?: unknown; description?: unknown }>).map((r) => ({
            title: String(r?.title ?? ''), description: String(r?.description ?? ''),
          }))
          : [];
        const patchRows = (next: Array<{ title: string; description: string }>) => onPatch({ rows: next });
        return (
          <div className="space-y-3">
            {/* MÊME composant d'insertion de variables que partout ailleurs (bloc RCS, corps d'un template) :
                jamais un champ nu où il faudrait recopier des accolades à la main. */}
            <div>
              <ChampCorpsVariables
                valeur={(d.body as string) ?? ''}
                onChange={(body) => onPatch({ body })}
                fields={fields}
                donnees={donneesEvenement}
                label={t('La question', 'The question')}
                testId="question-node-body"
                max={4096}
                compact
              />
            </div>

            {/* AVANT les réponses, dans l'ordre où le contact le voit : la question, le bouton qui ouvre la
                liste, puis la liste. Le champ reste affiché même sans réponse : le faire apparaître à la
                première réponse ajoutée décalerait vers le bas la ligne qu'on est en train de taper. Un
                libellé vide part en « Choisir ». */}
            <div>
              <label className="mb-1 block text-xs font-medium text-ink-500">{t('Bouton qui ouvre le menu', 'Button that opens the menu')}</label>
              <input
                value={(d.buttonLabel as string) ?? ''}
                maxLength={20}
                onChange={(e) => onPatch({ buttonLabel: e.target.value })}
                data-testid="question-node-button"
                className={cls}
                placeholder={t('Choisir', 'Choose')}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-ink-500">{t('Réponses proposées (menu)', 'Offered answers (menu)')}</label>
              <div className="space-y-1.5">
                {rows.map((r, i) => (
                  <div key={i} className="rounded-controle border border-ink-200 p-1.5">
                    <div className="flex items-center gap-1.5">
                      <ChampCompte
                        value={r.title}
                        max={24}
                        onChange={(e) => { const next = [...rows]; next[i] = { ...r, title: e.target.value }; patchRows(next); }}
                        data-testid={`question-row-title-${i}`}
                        className={cls}
                        placeholder={`${t('Réponse', 'Answer')} ${i + 1}`}
                      />
                      {/* 🔴 Passe par le PARENT : retirer une ligne décale les sorties `row:<i>` suivantes,
                          donc il faut remapper les arêtes en même temps. `patchRows` ne voit pas les arêtes. */}
                      <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('wf-row-delete', { detail: { nodeId: node.id, index: i } }))} data-testid={`question-row-del-${i}`} className="shrink-0 text-ink-400 hover:text-danger" aria-label={t('Retirer', 'Remove')}><Icone nom="fermer" taille="petite" /></button>
                    </div>
                    <input
                      value={r.description}
                      maxLength={72}
                      onChange={(e) => { const next = [...rows]; next[i] = { ...r, description: e.target.value }; patchRows(next); }}
                      data-testid={`question-row-desc-${i}`}
                      className={`${cls} mt-1 text-xs`}
                      placeholder={t('Précision (facultatif)', 'Detail (optional)')}
                    />
                  </div>
                ))}
              </div>
              {rows.length < 10 && (
                <button type="button" onClick={() => patchRows([...rows, { title: '', description: '' }])} data-testid="question-add-row" className="mt-1.5 inline-flex items-center gap-1 text-xs text-brand-600 hover:underline">
                  <Icone nom="ajouter" taille="petite" />{t('Réponse', 'Answer')}
                </button>
              )}
            </div>

            <ReglageSansReponse nodeId={node.id} d={d} onPatch={onPatch} prefixe="question" />

            {/* La réponse RANGÉE (2026-11-02, spec `docs/superpowers/specs/2026-11-02-question-fichier-champ-design.md`).
                Tout est facultatif : sans champ choisi, le bloc ne range rien, comme avant. */}
            <ReglagesReponseRangee node={node} d={d} fields={fields} onPatch={onPatch} avecMenu={rows.some((r) => r.title.trim() !== '')} />
          </div>
        );
      })()}
      {wfType === 'quick_message' && (() => {
        const qr = Array.isArray(d.quickReplies) ? (d.quickReplies as string[]) : [];
        const lienActif = d.lienActif === true;
        return (
          <div className="space-y-2">
            {/* MÊME composant d'insertion que le bloc RCS et le bloc Question : « Variable » pose un champ
                du contact, et le sélecteur d'émojis évite d'aller en chercher un ailleurs. C'était le DERNIER
                corps de message resté un champ nu, où il fallait recopier les accolades de mémoire. */}
            <div>
              <ChampCorpsVariables
                valeur={(d.body as string) ?? ''}
                onChange={(body) => onPatch({ body })}
                fields={fields}
                donnees={donneesEvenement}
                label={t('Message', 'Message')}
                placeholder={t('Votre message…', 'Your message…')}
                testId="quick-node-body"
                // ⚠️ LE PLAFOND DÉPEND DES BOUTONS ET DU FICHIER, et ce n'est pas un détail d'affichage : avec des
                // réponses rapides OU un bouton de lien, le message part en INTERACTIF, que Meta borne à 1024
                // caractères ; avec un fichier sans bouton, le texte devient sa LÉGENDE, bornée à 1024 aussi (spec
                // médias, § 3.4). Sans rien de tout ça, texte simple, borné à 4096. Le moteur refuse le même dépassement.
                max={lienActif || qr.some((x) => x.trim() !== '') || String(d.imageUrl ?? '').trim() !== '' ? TEXTE_MAX_AVEC_FICHIER_OU_BOUTON : TEXTE_MAX_SIMPLE}
                compact
              />
            </div>
            {/* MÊME composant et MÊME champ (`imageUrl`) que le bloc RCS : un seul téléversement, un seul format de
                stockage. Le champ porte aussi une vidéo ou un PDF (spec médias, § 3.3) : l'extension de l'adresse le dit.
                En WhatsApp le fichier devient l'en-tête du message interactif ; sur un parcours RCS, une image devient
                la carte du message, une vidéo ou un PDF font refuser l'envoi (ils ne partent qu'en WhatsApp). */}
            <div>
              <label className="mb-1 block text-xs font-medium text-ink-500">{t('Image, vidéo ou PDF (facultatif)', 'Image, video or PDF (optional)')}</label>
              <ChampImageHebergee
                tenantId={tenantId}
                valeur={(d.imageUrl as string) ?? ''}
                onChange={(imageUrl) => onPatch({ imageUrl })}
                testIdPrefix="quick-node"
                accepte="image-video-pdf"
                compact
              />
              <p className="mt-1 text-xs text-ink-500">
                {t('Image JPEG ou PNG (2 Mo), vidéo MP4 en H.264 ou PDF (16 Mo). La vidéo et le PDF ne partent qu’en WhatsApp.', 'JPEG or PNG image (2 MB), H.264 MP4 video or PDF (16 MB). Video and PDF only go out on WhatsApp.')}
              </p>
            </div>
            {/* BOUTON DE LIEN. 🔴 EXCLUSIF DES RÉPONSES RAPIDES, et ce n'est pas notre choix : chez Meta,
                des réponses rapides (`button`) et un bouton qui ouvre une page (`cta_url`) sont deux TYPES de
                messages interactifs différents. On le dit ICI, au moment où la case se coche, plutôt que de
                laisser le client monter son scénario et découvrir le refus à l'envoi.

                ⚠️ Cocher la case VIDE les réponses rapides, au lieu de les masquer : l'exclusivité vit alors
                dans la DONNÉE, et les trois lecteurs de `quickReplies` (le moteur, la miniature du bloc, les
                alertes de montage) continuent de voir un simple message texte, sans qu'aucun n'ait à
                connaître la nouvelle case. */}
            <div className="rounded-controle border border-ink-200 bg-ink-50/50 p-2">
              <label className="flex items-start gap-2 text-xs font-medium text-ink-900">
                <input
                  type="checkbox"
                  data-testid="quick-node-lien-actif"
                  checked={lienActif}
                  onChange={(e) => onPatch(e.target.checked ? { lienActif: true, quickReplies: [] } : { lienActif: false })}
                  className="mt-0.5 shrink-0"
                />
                <span>{t('Ce message porte un bouton de lien', 'This message carries a link button')}</span>
              </label>
              {lienActif && (
                <div className="mt-2 space-y-1.5">
                  <input
                    value={String(d.lienTexte ?? '')}
                    maxLength={20}
                    onChange={(e) => onPatch({ lienTexte: e.target.value })}
                    className={cls}
                    placeholder={t('Libellé du bouton', 'Button label')}
                    data-testid="quick-node-lien-texte"
                  />
                  <AdresseDuLien valeur={String(d.lienUrl ?? '')} fields={fields} onChange={(lienUrl) => onPatch({ lienUrl })} />
                  <p className="text-xs text-ink-500">
                    {t('Libellé 20 caractères max. Le contact ouvre la page dans son navigateur : rien ne revient au scénario, donc ce bloc n’a pas de sortie à relier et le parcours continue juste après.', 'Label 20 characters max. The contact opens the page in their browser: nothing comes back to the scenario, so this block has no output to connect and the journey continues right after.')}
                  </p>
                </div>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-ink-500">{t('Réponses rapides', 'Quick replies')}</label>
              {lienActif ? (
                <p className="text-xs text-ink-500" data-testid="quick-node-qr-desactivees">
                  {t('Désactivées tant que ce message porte un bouton de lien : WhatsApp ne sait pas envoyer les deux dans un même message. Décochez la case au-dessus pour les retrouver.', 'Disabled while this message carries a link button: WhatsApp cannot send both in one message. Untick the box above to get them back.')}
                </p>
              ) : (<>
              <div className="space-y-1.5">
                {qr.map((r, i) => (
                  <div key={i} className="flex items-center gap-1.5">
                    <ChampCompte value={r} max={MAX_TEXTE_REPONSE_RAPIDE} onChange={(e) => { const next = [...qr]; next[i] = e.target.value; onPatch({ quickReplies: next }); }} className={cls} placeholder={`${t('Réponse', 'Reply')} ${i + 1}`} />
                    <button type="button" onClick={() => onPatch({ quickReplies: qr.filter((_, j) => j !== i) })} className="shrink-0 text-ink-400 hover:text-danger" aria-label={t('Retirer', 'Remove')}><Icone nom="fermer" taille="petite" /></button>
                  </div>
                ))}
              </div>
              {qr.length < MAX_REPONSES_RAPIDES && (
                <button type="button" onClick={() => onPatch({ quickReplies: [...qr, ''] })} className="mt-1.5 inline-flex items-center gap-1 text-xs text-brand-600 hover:underline"><Icone nom="ajouter" taille="petite" />{t('Réponse rapide', 'Quick reply')}</button>
              )}
              </>)}
            </div>
          </div>
        );
      })()}
      {wfType === 'flow' && (
        <div className="space-y-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-ink-500">{t('Formulaire (publié)', 'Form (published)')}</label>
            {/* La sélection pré-remplit le libellé du bouton avec le cta du formulaire (modifiable ensuite). */}
            {/* Changer de formulaire EFFACE le rangement : ses clés désignaient les éléments de l'ancien. */}
            <select value={(d.flowId as string) ?? ''} onChange={(e) => { const f = flows.find((x) => x.id === e.target.value); onPatch({ flowId: e.target.value, flowName: f?.name ?? '', cta: (f?.cta ?? '') || 'Envoyer', rangement: {} }); }} className={`${cls} bg-white`}>
              <option value="">{t('Choisir…', 'Choose…')}</option>
              {flows.map((f) => <option key={f.id} value={f.id}>{idChezMeta(f) === null ? t(`${f.name} (Live Chat seulement)`, `${f.name} (Live Chat only)`) : f.name}</option>)}
            </select>
            {flows.length === 0 && <p className="mt-1 text-xs text-ink-500">{t('Aucun formulaire publié : créez-en un dans Contenu > WhatsApp > Formulaires.', 'No published form: create one in Content > WhatsApp > Forms.')}</p>}
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-ink-500">{t('Texte d’accroche', 'Message text')}</label>
            <textarea value={(d.body as string) ?? ''} onChange={(e) => onPatch({ body: e.target.value })} rows={2} className={cls} placeholder={t('Défaut : « Formulaire : <nom> »', 'Default: “Form: <name>”')} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-ink-500">{t('Libellé du bouton', 'Button label')}</label>
            <input value={(d.cta as string) ?? ''} maxLength={30} onChange={(e) => onPatch({ cta: e.target.value })} className={cls} placeholder={t('Envoyer', 'Send')} />
          </div>
          {typeof d.flowId === 'string' && d.flowId !== '' && (
            <RangementDuFormulaire key={d.flowId} tenantId={tenantId} flowId={d.flowId} d={d} fields={fields} onPatch={onPatch} />
          )}
        </div>
      )}
      {/* Blocs `tag` et `field` : LEGACY (hors palette depuis le bloc Action), mais rendus à vie pour les
          graphes déjà enregistrés. Ils réutilisent les sous-formulaires du bloc Action, sans quoi toute
          correction devrait être faite deux fois. */}
      {wfType === 'tag' && (
        <TagPicker
          label={t('Étiquette à ajouter', 'Tag to add')}
          value={(d.tag as string) ?? ''}
          tags={tags}
          onChange={(v) => onPatch({ tag: v })}
          onCommit={onCommitTag}
        />
      )}
      {wfType === 'field' && <FieldValueEditor d={d} fields={fields} onPatch={onPatch} avecValeur />}
      {wfType === 'action' && <ActionsDuBloc tenantId={tenantId} d={d} tags={tags} fields={fields} onPatch={onPatch} onCommitTag={onCommitTag} />}
      {wfType === 'condition' && (
        // Les familles du bloc (RC5) : un bloc d'avant en a une, « Si réunie », et s'écrit sous sa forme d'origine
        // tant qu'on ne lui en ajoute pas d'autre (`ecrireFamilles`).
        <EditeurFamilles
          tenantId={tenantId}
          nodeId={node.id}
          data={d}
          onPatch={onPatch}
          fields={fields}
          tags={tags.map((tg) => tg.tag)}
        />
      )}
      {wfType === 'inbox' && (
        <div className="flex flex-col gap-2">
          <label className="text-xs font-medium text-ink-900">{t('Affecter à', 'Assign to')}</label>
          {/* Un membre, un groupe (lot 3 des groupes) ou le pot commun, exclusifs : chaque choix réécrit les quatre clés
              (`patchDuChoix`), et le nom est copié à côté de l'identifiant pour qu'un départ ne laisse pas un identifiant nu. */}
          <select
            data-testid="inbox-node-assignee"
            className={`${cls} bg-white`}
            value={valeurDuSelecteur(d)}
            onChange={(e) => onPatch(patchDuChoix(e.target.value, membres ?? [], groupesProposes(d, groupes)))}
          >
            <option value="">{t('personne en particulier (pot commun)', 'no one in particular (shared pool)')}</option>
            {groupesProposes(d, groupes).length > 0 && (
              <optgroup label={t('Un groupe (sa règle choisit l’agent)', 'A group (its rule picks the agent)')}>
                {groupesProposes(d, groupes).map((g) => <option key={g.id} value={`${PREFIXE_GROUPE}${g.id}`}>{g.nom}</option>)}
              </optgroup>
            )}
            <optgroup label={t('Un membre', 'A member')}>
              {(membres ?? []).map((m) => <option key={m.id} value={m.id}>{m.name ?? m.email}</option>)}
            </optgroup>
          </select>
          {/* ⚠️ Un membre RÉVOQUÉ ou un groupe SUPPRIMÉ disparaît de la liste : le sélecteur retomberait sur « pot commun »
              sans rien dire, alors que le graphe porte toujours son identifiant. On le dit, seulement sur une liste connue. */}
          {(() => {
            const partie = cibleDisparue(d, membres, groupes);
            if (!partie) return null;
            return (
              <p className="text-xs text-danger" data-testid="inbox-node-assignee-parti">
                {partie.genre === 'groupe'
                  ? t(`Le groupe « ${partie.nom} » n’existe plus : la conversation ira au pot commun.`, `The “${partie.nom}” group no longer exists: the conversation will go to the shared pool.`)
                  : t(`« ${partie.nom} » n’est plus un membre actif : la conversation ira au pot commun.`, `“${partie.nom}” is no longer an active member: the conversation will go to the shared pool.`)}
              </p>
            );
          })()}
          {groupes?.etat === 'fermes' && (
            <p className="text-xs text-ink-500" data-testid="inbox-node-groupes-fermes">
              {t(`Confier la conversation à un groupe fait partie de l’offre ${nomDeLOffre(groupes.offre, t)}.`,
                `Handing the conversation to a group is part of the ${nomDeLOffre(groupes.offre, t)} plan.`)}{' '}
              <Link href="/offre" className="underline">{t('Voir les offres', 'See the plans')}</Link>
            </p>
          )}
        </div>
      )}
      {wfType === 'vers_mba' && (
        <div className="flex flex-col gap-2">
          <p className="text-xs leading-relaxed text-ink-500">
            {t(
              'Le parcours s’arrête ici, et l’agent de Meta prend la conversation : il répond tout de suite au dernier message du contact, quel que soit le répondeur de l’espace. Il garde ce contact tant qu’un scénario ou un membre de l’équipe ne le reprend pas.',
              'The journey stops here, and Meta’s agent takes the conversation: it answers the contact’s last message right away, whoever answers the workspace. It keeps this contact until a scenario or a team member takes it back.',
            )}
          </p>
          {mbaEnabled === false && (
            <p className="rounded-controle bg-alerte-50 px-3 py-2 text-xs text-alerte-700" data-testid="vers-mba-eteint">
              {t(
                'L’agent de Meta est éteint : tant qu’il l’est, ce bloc passe la conversation à l’équipe, dans « À traiter ».',
                'Meta’s agent is off: as long as it is, this block hands the conversation to the team, in “To handle”.',
              )}
            </p>
          )}
        </div>
      )}
      {wfType === 'aller_a' && (
        <PanneauAllerA tenantId={tenantId} workflowId={workflowId} nodeId={node.id} data={d} blocsDuScenario={blocsDuScenario} onPatch={onPatch} />
      )}
      {wfType === 'js' && (
        <FonctionJs
          tenantId={tenantId}
          // ⚠️ Le repli sur `d.code` sert les graphes écrits AVANT la séparation, et lui seul : un code
          // public minté n'est jamais du JavaScript, donc on ne peut pas les confondre.
          code={String(d.js ?? (/^nod_[a-z0-9]+_[0-9A-HJKMNP-TV-Z]{26}$/.test(String(d.code ?? '')) ? '' : d.code ?? ''))}
          champSource={String(d.champSource ?? '')}
          champCible={String(d.champCible ?? '')}
          fields={fields}
          onPatch={onPatch}
          {...(onCreerChamp ? { onCreerChamp } : {})}
        />
      )}
      {wfType === 'extraire' && (
        <PanneauExtraireJson tenantId={tenantId} data={d} fields={fields} blocsDuScenario={blocsDuScenario} requetes={requetes} onPatch={onPatch} />
      )}
      {wfType === 'http' && (
        <div className="flex flex-col gap-2">
          <p className="text-xs leading-relaxed text-ink-500">
            {t(
              'Ce bloc joue un appel que vous avez déjà mis au point dans Tools > Connecteurs API, puis range sa réponse dans un champ du contact. Le parcours continue sans attendre : la suite peut tester ce champ.',
              'This block runs a call you already set up in Tools > API connectors, then stores its answer in a contact field. The journey continues without waiting: the next steps can test that field.',
            )}
          </p>

          <label className="text-xs font-medium text-ink-900">{t('Quel appel', 'Which call')}</label>
          <select
            data-testid="http-node-requete"
            className={`${cls} bg-white`}
            value={String(d.requestId ?? '')}
            onChange={(e) => {
              const choisi = (requetes ?? []).find((r) => r.id === e.target.value);
              // Le LIBELLÉ est copié dans le graphe à côté de l'identifiant, comme le bloc agent copie ses
              // sorties : la liste des blocs doit pouvoir nommer l'appel sans relire la bibliothèque.
              onPatch(choisi ? { requestId: choisi.id, requeteLabel: choisi.label } : { requestId: '', requeteLabel: '' });
            }}
          >
            <option value="">{t('choisir un appel…', 'choose a call…')}</option>
            {(requetes ?? []).map((r) => (
              <option key={r.id} value={r.id}>{r.label} ({r.systeme ? `${r.systeme}, ` : ''}{r.methode} {r.chemin})</option>
            ))}
          </select>
          {/* ⚠️ Un appel choisi puis SUPPRIMÉ disparaît de la liste : le sélecteur retomberait sur « choisir… »
              sans rien dire, alors que le graphe porte toujours son identifiant. */}
          {requetes != null && String(d.requestId ?? '') !== '' && !requetes.some((r) => r.id === d.requestId) && (
            <p className="text-xs text-danger" data-testid="http-node-requete-partie">
              {t(
                `L’appel « ${String(d.requeteLabel ?? d.requestId)} » n’existe plus : ce bloc ne fera rien.`,
                `The call “${String(d.requeteLabel ?? d.requestId)}” no longer exists: this block will do nothing.`,
              )}
            </p>
          )}

          <label className="text-xs font-medium text-ink-900">{t('Où ranger la réponse (facultatif)', 'Where to store the answer (optional)')}</label>
          <select
            data-testid="http-node-champ"
            className={`${cls} bg-white`}
            value={String(d.champCible ?? '')}
            onChange={(e) => onPatch({ champCible: e.target.value })}
          >
            <option value="">{t('ne rien ranger : l’appel envoie seulement', 'store nothing: the call only sends')}</option>
            {champsEcrivables(fields, t, { avecJson: true }).map((f) => <option key={f.key} value={f.key}>{f.label || f.key}</option>)}
          </select>

          {/* Vers un champ JSON, la réponse ENTIÈRE est rangée (spec du 2026-11-11) : le dire, sinon on la croit filtrée. */}
          {fields.some((f) => f.key === d.champCible && f.type === 'json') && (
            <p className="text-xs text-ink-700" data-testid="http-node-json">
              {t(
                'Champ JSON : la réponse entière y est rangée, sans les champs de réponse du connecteur (16 Ko au plus, sinon le champ est vidé).',
                'JSON field: the whole answer is stored there, without the connector’s answer fields (16 KB at most, otherwise the field is emptied).',
              )}
            </p>
          )}
          {/* 🔴 CE QUE PERSONNE NE DEVINE, ET QUI DÉCIDE DE LA SUITE DU SCÉNARIO. */}
          <p className="text-xs text-ink-500" data-testid="http-node-aide">
            {String(d.champCible ?? '') === ''
              ? t(
                'Sans champ, l’appel envoie une information (un événement, une étiquette, un message) sans rien attendre en retour : la réponse n’est pas lue, et le parcours continue qu’il réussisse ou non. Un échec reste visible dans le journal des appels.',
                'Without a field, the call sends information (an event, a tag, a message) and expects nothing back: the answer is not read, and the journey continues whether it succeeds or not. A failure stays visible in the call log.',
              )
              : t(
                'Si l’appel échoue (système injoignable, information manquante), le champ est vidé. Branchez une condition « ce champ est vide » pour traiter ce cas : une valeur de la veille ferait prendre la bonne branche pour de mauvaises raisons.',
                'If the call fails (unreachable system, missing information), the field is emptied. Add a condition “this field is empty” to handle that case: a value from yesterday would send the journey down the right branch for the wrong reasons.',
              )}
          </p>
        </div>
      )}
      {wfType === 'agent' && (
        <div className="flex flex-col gap-2">
          <label className="text-xs font-medium text-ink-900">{t('Quel agent tient la conversation', 'Which agent holds the conversation')}</label>
          <select
            data-testid="agent-node-select"
            className={`${cls} bg-white`}
            value={String(d.agentId ?? '')}
            onChange={(e) => {
              const choisi = (agents ?? []).find((a) => a.id === e.target.value);
              // Les sorties sont COPIÉES ici. C'est ce qui rend le graphe auto-suffisant : le moteur route
              // sur les handles du graphe, sans relire la fiche de l'agent. Aucun agent choisi -> on efface
              // aussi les sorties, sinon le bloc garderait des branches sans rien derrière.
              onPatch(choisi
                ? { agentId: choisi.id, agentLabel: choisi.label, sorties: choisi.sorties }
                : { agentId: '', agentLabel: '', sorties: [] });
              // Et les ARÊTES des anciennes sorties partent avec elles : les garder laisserait des branches
              // fantômes, enregistrées mais sans poignée pour les voir.
              window.dispatchEvent(new CustomEvent('wf-agent-change', {
                detail: { nodeId: node.id, codes: (choisi?.sorties ?? []).map((s) => s.code) },
              }));
            }}
          >
            <option value="">{t('choisir un agent IA…', 'choose an AI agent…')}</option>
            {(agents ?? []).map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
          </select>
          {/* Un agent choisi puis DÉSACTIVÉ disparaît de la liste : le bloc garde son libellé mais le
              sélecteur retomberait sur « choisir… » sans rien dire. On le dit. */}
          {/* `agents !== null` : sur une liste pas encore arrivée (ou une lecture en échec), affirmer que
              l'agent n'est plus actif serait un mensonge sur un bloc parfaitement configuré. */}
          {agents !== null && String(d.agentId ?? '') !== '' && !agents.some((a) => a.id === d.agentId) && (
            <p data-testid="agent-node-absent" className="rounded-controle bg-alerte-50 px-2 py-1.5 text-xs leading-relaxed text-alerte-800">
              {t(
                `L’agent « ${String(d.agentLabel ?? '')} » n’est plus actif : ce bloc ne répondra pas tant qu’il ne l’est pas de nouveau.`,
                `The agent “${String(d.agentLabel ?? '')}” is no longer active: this block will not answer until it is again.`,
              )}
            </p>
          )}
          <p className="text-xs leading-relaxed text-ink-500">
            {t(
              'L’agent tient la conversation sur plusieurs tours : tant qu’il l’a, les réponses du contact lui reviennent et le scénario n’avance pas. Il n’en ressort que par une des sorties du bloc.',
              'The agent holds the conversation over several turns: while it does, the contact’s replies go to it and the scenario does not advance. It only leaves through one of the block’s outputs.',
            )}
          </p>
          {/* 🔴 La copie est FIGÉE au moment du choix. Une règle d'arrêt ajoutée sur la fiche APRÈS coup
              n'apparaît donc pas toute seule ici, et resterait incâblable : le seul symptôme en production
              serait une escalade en inbox sur une sortie parfaitement légitime. On le dit, et on propose de
              rafraîchir. Jamais automatiquement : ça déclencherait une sauvegarde que personne n'a demandée,
              et ça pourrait élaguer des arêtes sans prévenir. */}
          {(() => {
            const fiche = (agents ?? []).find((a) => a.id === d.agentId);
            if (!fiche) return null;
            const ici = sortiesDuBloc(d).map((s) => s.code).join('|');
            const surLaFiche = fiche.sorties.map((s) => s.code).join('|');
            if (ici === surLaFiche) return null;
            return (
              <div data-testid="agent-node-sorties-obsoletes" className="flex flex-col gap-1.5 rounded-controle bg-brand-50 px-2 py-1.5">
                <p className="text-xs leading-relaxed text-ink-900">
                  {t(
                    'Les règles d’arrêt de cet agent ont changé depuis que ce bloc a été configuré.',
                    'This agent’s stop rules have changed since this block was configured.',
                  )}
                </p>
                <button
                  data-testid="agent-node-sorties-maj"
                  className="self-start rounded-controle border border-brand-300 bg-white px-2 py-1 text-xs text-brand-700 hover:bg-brand-100"
                  onClick={() => {
                    onPatch({ agentLabel: fiche.label, sorties: fiche.sorties });
                    window.dispatchEvent(new CustomEvent('wf-agent-change', {
                      detail: { nodeId: node.id, codes: fiche.sorties.map((s) => s.code) },
                    }));
                  }}
                >
                  {t('Mettre à jour les sorties du bloc', 'Update the block’s outputs')}
                </button>
              </div>
            );
          })()}
          {sortiesDuBloc(d).length === 0 && String(d.agentId ?? '') !== '' && (
            <p className="text-xs leading-relaxed text-ink-500">
              {t(
                'Cet agent n’a aucune règle d’arrêt : il ne sortira que par les sorties automatiques ci-dessous. Les règles d’arrêt, facultatives, se règlent dans l’outil « Terminer » de l’agent (menu AI Agent, onglet Outils).',
                'This agent has no stop rule: it will only leave through the automatic outputs below. Stop rules, optional, are set in the agent’s “Finish” tool (AI Agent menu, Tools tab).',
              )}
            </p>
          )}
        </div>
      )}
      {wfType === 'email' && (() => {
        // ⚠️ `data.to` porte DEUX formes : un OBJET pour les blocs créés avant le 2026-08-25, une LISTE depuis.
        // Rien ne renormalise les anciens graphes, donc la lecture doit tolérer les deux ici comme côté moteur
        // (`emailRecipientsOf`) : n'accepter que la liste afficherait un panneau VIDE sur un bloc qui envoie.
        const destinataires: EmailRecipientData[] = Array.isArray(d.to)
          ? (d.to as EmailRecipientData[])
          : [(d.to as EmailRecipientData | undefined) ?? { kind: 'literal', value: '' }];
        // Écrit TOUJOURS la forme liste : un bloc touché est migré au passage, sans traitement de masse.
        const patchDest = (maj: EmailRecipientData[]) => onPatch({ to: maj });
        const majLigne = (i: number, v: EmailRecipientData) => patchDest(destinataires.map((x, j) => (j === i ? v : x)));
        // Champs proposés comme destinataire « variable » : ceux qui résolvent réellement à l'envoi (le
        // node fait feu au premier échec silencieux si le champ choisi ne tient jamais d'adresse, ex. « Nom »).
        const recipientFields = champsDestinataireEmail(fields, t);
        return (
          <div className="space-y-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-ink-500">{t('Boîte d’envoi', 'Sending mailbox')}</label>
              <select
                data-testid="email-account-select"
                value={(d.emailAccountId as string) ?? ''}
                onChange={(e) => onPatch({ emailAccountId: e.target.value })}
                className={`${cls} bg-white`}
              >
                <option value="">{t('Choisir…', 'Choose…')}</option>
                {emailAccounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
              </select>
              {emailAccounts.length === 0 && (
                <p className="mt-1 text-xs text-ink-500">{t('Aucune boîte connectée : connectez-en une depuis le menu Tools > SMTP email.', 'No mailbox connected yet: connect one from the Tools menu > SMTP email.')}</p>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-ink-500">{t('Modèle', 'Template')}</label>
              <select
                data-testid="email-template-select"
                value={(d.templateId as string) ?? ''}
                onChange={(e) => onPatch({ templateId: e.target.value })}
                className={`${cls} bg-white`}
              >
                <option value="">{t('Choisir…', 'Choose…')}</option>
                {emailTemplates.map((tpl) => <option key={tpl.id} value={tpl.id}>{tpl.name}</option>)}
              </select>
              {emailTemplates.length === 0 && (
                <p className="mt-1 text-xs text-ink-500">{t('Aucun modèle : créez-en un dans Contenu > Modèles d’email.', 'No template yet: create one in Content > Email templates.')}</p>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-ink-500">
                {t('Destinataires', 'Recipients')} <span className="font-normal text-ink-500">({destinataires.length}/{MAX_DESTINATAIRES_EMAIL})</span>
              </label>
              {destinataires.map((r, i) => (
                <div key={i} data-testid={`email-recipient-row-${i}`} className="mb-2 rounded-controle border border-ink-100 p-1.5">
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    {/* Le mode est PAR LIGNE : partagé, changer celui de la 2e adresse remettrait les trois à zéro. */}
                    <div className="inline-flex overflow-hidden rounded-controle border border-ink-200 text-xs">
                      <button
                        type="button"
                        data-testid={`email-recipient-kind-literal-${i}`}
                        onClick={() => majLigne(i, { kind: 'literal', value: '' })}
                        className={`px-2 py-1 font-medium transition-colors duration-150 ${r.kind !== 'field' ? 'bg-brand-600 text-white' : 'text-ink-500 hover:bg-ink-50'}`}
                      >
                        {t('Adresse fixe', 'Fixed address')}
                      </button>
                      <button
                        type="button"
                        data-testid={`email-recipient-kind-field-${i}`}
                        onClick={() => majLigne(i, { kind: 'field', field: '' })}
                        className={`px-2 py-1 font-medium transition-colors duration-150 ${r.kind === 'field' ? 'bg-brand-600 text-white' : 'text-ink-500 hover:bg-ink-50'}`}
                      >
                        {t('Variable', 'Variable')}
                      </button>
                    </div>
                    {/* Le 1er destinataire n'est pas supprimable : il porte le « À », les suivants sont en copie
                        cachée. Une liste vidée rendrait le bloc silencieusement inerte côté moteur. */}
                    {i > 0 && (
                      <button
                        type="button"
                        data-testid={`email-recipient-remove-${i}`}
                        onClick={() => patchDest(destinataires.filter((_, j) => j !== i))}
                        className="rounded-controle px-1.5 py-0.5 text-xs text-ink-500 hover:bg-danger-50 hover:text-danger"
                        aria-label={t('Retirer ce destinataire', 'Remove this recipient')}
                      ><Icone nom="fermer" taille="petite" /></button>
                    )}
                  </div>
                  {r.kind === 'field' ? (
                    <select
                      data-testid={`email-recipient-field-${i}`}
                      value={r.field ?? ''}
                      onChange={(e) => majLigne(i, { kind: 'field', field: e.target.value })}
                      className={`${cls} bg-white`}
                    >
                      <option value="">{t('Choisir un champ…', 'Choose a field…')}</option>
                      {/* 🔴 Le compteur, et pas seulement le libellé. Le 2026-08-25, deux champs voisins
                          (« Email » rempli, « Mail » vide) étaient présentés à l'identique : le bloc a été
                          branché sur le vide, et aucun mail n'est parti. Le nombre de fiches concernées est
                          ce qui distingue les deux d'un coup d'œil. */}
                      {recipientFields.map((f) => (
                        <option key={f.key} value={f.key}>
                          {f.label}{usageChamps ? ` (${usageChamps.parChamp[f.key] ?? 0}/${usageChamps.total} ${t('fiches', 'records')})` : ''}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      data-testid={`email-recipient-value-${i}`}
                      type="email"
                      value={r.value ?? ''}
                      onChange={(e) => majLigne(i, { kind: 'literal', value: e.target.value })}
                      className={cls}
                      placeholder={t('destinataire@exemple.fr', 'recipient@example.com')}
                    />
                  )}
                  {i === 0 && destinataires.length > 1 && (
                    <p className="mt-1 text-xs text-ink-500">{t('En « À ». Les suivants sont en copie cachée.', 'In “To”. The others are blind-copied.')}</p>
                  )}
                </div>
              ))}
              {destinataires.length < MAX_DESTINATAIRES_EMAIL && (
                <button
                  type="button"
                  data-testid="email-recipient-add"
                  onClick={() => patchDest([...destinataires, { kind: 'literal', value: '' }])}
                  className="inline-flex items-center gap-1 text-xs text-brand-600 hover:underline"
                >
                  <Icone nom="ajouter" taille="petite" />{t('Destinataire', 'Recipient')}
                </button>
              )}
              <p className="mt-1 text-xs text-ink-500">
                {t(
                  'En mode variable, le champ choisi doit contenir une adresse email valide sur la fiche du contact (ex. le champ « Email »). Une adresse qui ne résout à rien est ignorée, les autres partent quand même.',
                  'In variable mode, the chosen field must hold a valid email address on the contact (e.g. the “Email” field). An address that resolves to nothing is skipped, the others are still sent.',
                )}
              </p>
            </div>
            <p className="text-xs leading-snug text-ink-500">
              {t(
                "L’envoi est best-effort : un échec (boîte injoignable, adresse invalide…) est journalisé mais n’arrête jamais le parcours du contact.",
                'The send is best-effort: a failure (unreachable mailbox, invalid address…) is logged but never stops the contact’s journey.',
              )}
            </p>
          </div>
        );
      })()}
    </div>
  );
}

const LIBELLES_GENRE: Readonly<Record<GenrePiece, readonly [string, string]>> = {
  photo: ['Photo', 'Photo'],
  pdf: ['PDF', 'PDF'],
  document: ['Autre document', 'Other document'],
  video: ['Vidéo', 'Video'],
  vocal: ['Vocal', 'Voice note'],
};

/**
 * « Si le contact ne répond pas » : le délai qui ouvre la sortie « Pas de réponse » d'une Question ou d'un template (menu
 * « Scénario », lot 2). Le même réglage pour les deux blocs, dans les unités du moteur (`QUESTION_UNITS`) ; 0 = aucune
 * échéance. Quitter le champ à 0 retire aussi la flèche de la sortie (`wf-timeout-off`, `sansSortiePasDeReponse`) ;
 * pendant la saisie, jamais : une correction au clavier passe par un champ vide, donc par 0.
 */
function ReglageSansReponse({ nodeId, d, onPatch, prefixe }: {
  nodeId: string;
  d: Record<string, unknown>;
  onPatch: (p: Record<string, unknown>) => void;
  prefixe: 'question' | 'template';
}) {
  const t = useT();
  const delai = Number(d.timeoutValue ?? 0);
  return (
    <div>
      <label className="mb-1 block text-xs font-medium text-ink-500">{t('Si le contact ne répond pas', 'If the contact does not reply')}</label>
      <div className="flex gap-2">
        <input
          type="number"
          min={0}
          value={Number.isFinite(delai) ? delai : 0}
          onChange={(e) => onPatch({ timeoutValue: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
          onBlur={(e) => {
            if (Math.max(0, Math.floor(Number(e.target.value) || 0)) === 0) {
              window.dispatchEvent(new CustomEvent('wf-timeout-off', { detail: { nodeId } }));
            }
          }}
          data-testid={`${prefixe}-node-timeout`}
          className={`${cls} w-24`}
        />
        <select value={String(d.timeoutUnit ?? 'hours')} onChange={(e) => onPatch({ timeoutUnit: e.target.value })} data-testid={`${prefixe}-node-timeout-unit`} className={`${cls} bg-white`}>
          <option value="minutes">{t('minutes', 'minutes')}</option>
          <option value="hours">{t('heures', 'hours')}</option>
          <option value="days">{t('jours', 'days')}</option>
        </select>
      </div>
      <p className="mt-1 text-xs text-ink-500">
        {t('0 = on attend sans limite. Au-delà de 0, une sortie « Pas de réponse » apparaît sur le bloc.', '0 = wait with no limit. Above 0, a “No reply” output appears on the block.')}
      </p>
    </div>
  );
}

/**
 * La réponse RANGÉE d'un bloc Question (2026-11-02) : le champ personnalisé qui la reçoit, la case de la ligne du menu,
 * et l'attente d'un fichier avec ses types. Tout est facultatif. Décocher l'attente passe par le parent
 * (`wf-fichier-off`) : son arête « Fichier reçu » doit partir avec elle, et le panneau ne voit pas les arêtes.
 */
function ReglagesReponseRangee({ node, d, fields: champsDeLEspace, onPatch, avecMenu }: {
  node: RFNode;
  d: Record<string, unknown>;
  fields: UserFieldDef[];
  onPatch: (p: Record<string, unknown>) => void;
  avecMenu: boolean;
}) {
  const t = useT();
  const fields = champsEcrivables(champsDeLEspace, t);
  const champ = typeof d.champReponse === 'string' ? d.champReponse : '';
  const attendre = d.attendreFichier === true;
  const lus = Array.isArray(d.genresFichier) ? GENRES_PIECE.filter((g) => (d.genresFichier as unknown[]).includes(g)) : [];
  // La même règle que le moteur (`reglagesQuestion`) : sans type lisible, photo et PDF.
  const coches: GenrePiece[] = lus.length > 0 ? lus : [...GENRES_PAR_DEFAUT];
  const basculerGenre = (g: GenrePiece) => {
    const suivants = coches.includes(g) ? coches.filter((x) => x !== g) : GENRES_PIECE.filter((x) => x === g || coches.includes(x));
    // Un type au moins reste coché : une attente sans type n'aurait aucun sens.
    if (suivants.length > 0) onPatch({ genresFichier: suivants });
  };
  return (
    <div className="space-y-2 rounded-controle border border-ink-200 bg-ink-50/50 p-2">
      <div>
        <label className="mb-1 block text-xs font-medium text-ink-500">{t('Ranger la réponse dans le champ', 'Store the reply in the field')}</label>
        <select
          value={champ}
          onChange={(e) => { const f = fields.find((x) => x.key === e.target.value); onPatch({ champReponse: e.target.value, champReponseLabel: f?.label ?? '' }); }}
          data-testid="question-node-champ"
          className={`${cls} bg-white`}
        >
          <option value="">{t('Ne rien ranger', 'Store nothing')}</option>
          {fields.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
        </select>
        <p className="mt-1 text-xs text-ink-500">
          {t(
            'Un texte écrit y entre tel quel. Un fichier attendu y laisse une mention, jamais le fichier : un bloc Appel API placé ensuite l’envoie par un lien valable 15 minutes.',
            'A written reply is stored as is. An expected file leaves a mention, never the file itself: an API call block placed after it sends it through a link valid for 15 minutes.',
          )}
        </p>
      </div>
      {champ !== '' && avecMenu && (
        <label className="flex items-start gap-2 text-xs font-medium text-ink-900">
          <input type="checkbox" data-testid="question-node-ranger-ligne" checked={d.rangerLigne === true} onChange={(e) => onPatch({ rangerLigne: e.target.checked })} className="mt-0.5 shrink-0" />
          <span>{t('Ranger aussi la ligne choisie dans le menu', 'Also store the row picked in the menu')}</span>
        </label>
      )}
      <label className="flex items-start gap-2 text-xs font-medium text-ink-900">
        <input
          type="checkbox"
          data-testid="question-node-attendre-fichier"
          checked={attendre}
          onChange={(e) => (e.target.checked
            ? onPatch({ attendreFichier: true, genresFichier: [...coches] })
            : window.dispatchEvent(new CustomEvent('wf-fichier-off', { detail: { nodeId: node.id } })))}
          className="mt-0.5 shrink-0"
        />
        <span>{t('Attendre un fichier', 'Expect a file')}</span>
      </label>
      {attendre && (
        <div className="space-y-1 pl-5">
          {GENRES_PIECE.map((g) => (
            <label key={g} className="flex items-center gap-2 text-xs text-ink-900">
              <input type="checkbox" data-testid={`question-node-genre-${g}`} checked={coches.includes(g)} onChange={() => basculerGenre(g)} />
              <span>{t(LIBELLES_GENRE[g][0], LIBELLES_GENRE[g][1])}</span>
            </label>
          ))}
          <p className="text-xs text-ink-500">
            {t(
              'Un fichier d’un type coché part par la sortie « Fichier reçu », reconnu par son vrai type : une photo envoyée en fichier reste une photo. Le scénario ne se publie pas tant que cette sortie n’est reliée à aucun bloc.',
              'A file of a ticked type goes out through the “File received” output, recognised by its real type: a photo sent as a file is still a photo. The scenario cannot be published while this output is not connected.',
            )}
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * Les variables du template choisi et le champ du contact qui remplit chacune, modifiable POUR CE BLOC
 * (`data.variables`) : le template et ses autres usages ne changent pas. Le défaut est la source posée sur le
 * template. Composant à part pour la même raison que `FonctionJs` (il porte un état). Indices illisibles : rien
 * n'est affiché plutôt qu'une alerte fausse.
 */
function VariablesDuTemplate({ tenantId, template, variables, fields, donnees, onPatch }: {
  tenantId: string;
  template: TemplateSummary | undefined;
  variables: unknown;
  fields: UserFieldDef[];
  /** Les données de l'événement d'un scénario Shopify, proposées au choix de chaque variable (lot 5). */
  donnees: readonly DonneeEvenement[] | undefined;
  onPatch: (p: Record<string, unknown>) => void;
}) {
  const t = useT();
  const [hints, setHints] = useState<TemplateParamHint[] | null>(null);
  // Un texte fixe en cours de saisie, pas encore enregistrable (vide) : sans ce brouillon, la ligne recalculée
  // depuis le bloc retomberait aussitôt sur sa valeur précédente et le champ de texte n'apparaîtrait jamais.
  const [brouillon, setBrouillon] = useState<Record<number, VarRow>>({});
  const name = template?.name;
  const language = template?.language;
  useEffect(() => {
    if (!name || !language) return;
    let alive = true;
    setHints(null);
    getTemplateHints(tenantId, name, language)
      .then((r) => { if (alive) setHints(r.hints); })
      .catch(() => { /* illisible : on n'affirme rien */ });
    return () => { alive = false; };
  }, [tenantId, name, language]);
  if (!template || template.isCarousel || hints === null) return null;
  const n = varCountOf(template.body);
  const duBloc = lireSourcesDuBloc(variables);
  const base = lignesDuBloc(n, hints, [], fields);
  const lignes = lignesDuBloc(n, hints, duBloc, fields).map((l, i) => brouillon[i] ?? l);
  if (lignes.length === 0) return null;
  const changer = (i: number, patch: Partial<VarRow>): void => {
    const ligne = { ...lignes[i]!, ...patch };
    setBrouillon((b) => {
      const { [i]: _retiree, ...reste } = b;
      return ligne.sel === 'literal' && ligne.value.trim() === '' ? { ...reste, [i]: ligne } : reste;
    });
    // Seules les positions qui diffèrent du template s'enregistrent : les autres continuent de le suivre.
    onPatch({ variables: versSourcesDuBloc(lignes.map((l, j) => (j === i ? ligne : l)), base) });
  };
  const reprendre = (): void => { setBrouillon({}); onPatch({ variables: [] }); };
  return (
    <div className="mt-2 space-y-1.5" data-testid="template-node-variables">
      <p className="text-xs font-medium text-ink-500">{t('Variables du template', 'Template variables')}</p>
      {lignes.map((l, i) => (
        <SourceDeVariable
          key={i + 1}
          position={i + 1}
          ligne={l}
          champs={fields}
          onChange={(patch) => changer(i, patch)}
          testId={`template-node-variable-${i + 1}`}
          avecAucun={l.sel === SEL_AUCUN}
          {...(donnees ? { donnees } : {})}
        />
      ))}
      {lignes.some((l) => l.sel === SEL_AUCUN) ? (
        <p className="text-xs text-danger">
          {t(
            'Ce bloc ne partira pas : une variable n’est reliée à aucun champ du contact. Seule exception, le premier template d’un scénario lancé en campagne, dont les variables se choisissent à l’étape Contenu.',
            'This block will not be sent: a variable is not linked to any contact field. The only exception is the first template of a scenario launched as a campaign, whose variables are picked at the Content step.',
          )}
        </p>
      ) : (
        <p className="text-xs text-ink-500">
          {t('Ce choix ne vaut que pour ce bloc. Un contact sans valeur pour l’un de ces champs ne recevra pas ce message.', 'This choice only applies to this block. A contact with no value for one of these fields will not receive this message.')}
        </p>
      )}
      {(duBloc.length > 0 || Object.keys(brouillon).length > 0) && (
        <button type="button" onClick={reprendre} className="text-xs text-brand-600 hover:underline" data-testid="template-node-variables-reset">
          {t('Reprendre les champs du template', 'Use the template fields')}
        </button>
      )}
    </div>
  );
}

/**
 * LE PDF QUI PART AVEC UN TEMPLATE À EN-TÊTE DOCUMENT (plan du 2026-12-21). Meta ne se sert du fichier déposé à la création
 * du template que pour le valider : à l'envoi, le document est un paramètre, et le bloc peut en donner un autre
 * (`documentUrl`, une adresse de la médiathèque), que le moteur envoie à la place (`src/workflow/envois-bloc.ts`).
 *
 * La position 0 des indications du template (`src/documents/entete.ts`) décide de ce qui s'affiche : reliée à un champ de
 * la fiche, chaque contact reçoit le sien et le bloc n'y change rien ; marquée par l'API, le template ne part pas d'un
 * scénario. Le moteur suit le même ordre. Indications illisibles : rien ne s'affiche, comme pour les variables.
 */
function DocumentDuBloc({ tenantId, template, valeur, fields, onPatch }: {
  tenantId: string;
  template: TemplateSummary;
  valeur: string;
  fields: UserFieldDef[];
  onPatch: (p: Record<string, unknown>) => void;
}) {
  const t = useT();
  const [hints, setHints] = useState<TemplateParamHint[] | null>(null);
  const [nomChoisi, setNomChoisi] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    getTemplateHints(tenantId, template.name, template.language)
      // Une réponse sans liste reste illisible : le panneau ne tombe pas, la section ne s'affiche pas.
      .then((r) => { if (alive && Array.isArray(r?.hints)) setHints(r.hints); })
      .catch(() => { /* illisible : on n'affirme rien */ });
    return () => { alive = false; };
  }, [tenantId, template.name, template.language]);
  // Le nom du PDF choisi, lu dans la médiathèque par son code (`/m/<code>.pdf`) : l'adresse seule ne dit pas lequel c'est.
  const code = /\/m\/([0-9a-z]+)\.pdf(\?.*)?$/i.exec(valeur.trim())?.[1]?.toLowerCase() ?? null;
  useEffect(() => {
    setNomChoisi(null);
    if (code === null) return;
    let alive = true;
    listerMediatheque(tenantId)
      .then((r) => { if (alive) setNomChoisi((Array.isArray(r?.fichiers) ? r.fichiers : []).find((f) => f.code.toLowerCase() === code)?.nom ?? null); })
      .catch(() => { /* le nom n'est qu'un repère */ });
    return () => { alive = false; };
  }, [tenantId, code]);
  if (hints === null) return null;
  const entete = hints.find((h) => h.position === 0);
  const champ = entete?.source.type === 'field' ? (fields.find((f) => f.key === entete.source.key)?.label ?? entete.source.key) : '';
  return (
    <div className="mt-3 space-y-1.5" data-testid="template-node-document">
      <p className="text-xs font-medium text-ink-500">{t('Document envoyé', 'Document sent')}</p>
      {entete?.source.type === 'field' ? (
        <p className="text-xs text-ink-500" data-testid="template-node-document-fiche">
          {t(`Chaque contact reçoit le PDF de sa fiche (champ « ${champ} »), comme ce template le prévoit dans Contenu > Templates.`, `Each contact gets the PDF from their record (field “${champ}”), as this template sets it in Content > Templates.`)}
        </p>
      ) : entete ? (
        <p className="text-xs text-danger" data-testid="template-node-document-api">
          {t('Ce template attend le PDF de chaque destinataire, donné par l’API : il ne part pas d’un scénario.', 'This template expects each recipient’s PDF, given by the API: it is not sent from a scenario.')}
        </p>
      ) : (
        <>
          <p className="text-xs text-ink-500" data-testid="template-node-document-aide">
            {valeur.trim() === ''
              ? t('Le PDF du template part à tous : celui déposé à sa création. Vous pouvez en choisir un autre pour ce bloc.', 'The template’s PDF goes to everyone: the one uploaded when it was created. You can choose another one for this block.')
              : t('Ce PDF part à la place de celui du template, pour ce bloc seulement. Le template n’est pas revalidé par Meta.', 'This PDF goes instead of the template’s, for this block only. The template is not reviewed again by Meta.')}
            {valeur.trim() === '' && template.headerMediaUrl && (
              <>
                {' '}
                <a href={template.headerMediaUrl} target="_blank" rel="noreferrer noopener" className="text-brand-600 hover:underline" data-testid="template-node-document-voir">
                  {t('Voir le PDF du template', 'View the template’s PDF')}
                </a>
              </>
            )}
          </p>
          {nomChoisi && <p className="text-xs font-medium text-ink-700" data-testid="template-node-document-nom">{nomChoisi}</p>}
          <ChampImageHebergee
            tenantId={tenantId}
            valeur={valeur}
            onChange={(documentUrl) => onPatch({ documentUrl })}
            testIdPrefix="template-node-document"
            accepte="entete-document"
            compact
          />
        </>
      )}
    </div>
  );
}

/**
 * LE BLOC « FONCTION JS » : un champ d'entrée, du code, un bouton pour l'éprouver, un champ de sortie.
 *
 * 🔴 COMPOSANT À PART, parce qu'il porte de l'ÉTAT (la valeur d'essai et son résultat) et que le panneau
 * n'en avait aucun. L'écrire en ligne aurait ajouté des hooks à un composant qui rend seize natures de bloc :
 * chaque `useState` y serait appelé pour tous, et le premier `if` autour en ferait un bug de règle des hooks.
 *
 * ⚠️ L'ESSAI PASSE PAR LE SERVEUR, et c'est le point. Le code du client tournera dans le bac à sable du
 * serveur (QuickJS en WebAssembly) : l'éprouver dans le navigateur, où il aurait accès au DOM et au réseau,
 * ferait réussir des essais que l'exécution ne saurait pas reproduire.
 */
function FonctionJs({ tenantId, code, champSource, champCible, fields: champsDeLEspace, onPatch, onCreerChamp }: {
  tenantId: string;
  code: string;
  champSource: string;
  champCible: string;
  fields: UserFieldDef[];
  onPatch: (p: Record<string, unknown>) => void;
  onCreerChamp?: (label: string) => Promise<string | null>;
}) {
  const t = useT();
  // Un champ JSON est une source naturelle (la réponse d'un Appel API à lire) et une cible permise : la garde du serveur
  // vide la cible si la fonction ne rend pas un JSON valide.
  const fields = champsEcrivables(champsDeLEspace, t, { avecJson: true });
  const [valeurEssai, setValeurEssai] = useState('');
  const [resultat, setResultat] = useState<EssaiJs | null>(null);
  const [enCours, setEnCours] = useState(false);
  /** Création d'un champ à la volée : le nom saisi, et le refus éventuel du serveur. */
  const [nouveauChamp, setNouveauChamp] = useState<string | null>(null);
  const [refusChamp, setRefusChamp] = useState<string | null>(null);
  /** Une création EN VOL. Sans ce verrou, deux clics rapides envoient deux `POST` : le second se fait
   *  refuser en 409 sur le nom que le premier vient de créer, et l'écran annonce un échec après un succès. */
  const [creationEnVol, setCreationEnVol] = useState(false);
  const cls = 'w-full rounded-controle border border-ink-200 px-2 py-1.5 text-sm';

  async function essayer(): Promise<void> {
    setEnCours(true);
    try {
      setResultat(await essayerFonctionJs(tenantId, code, valeurEssai, champSource));
    } catch (err) {
      setResultat({ ok: false, valeur: '', erreur: err instanceof Error ? err.message : 'essai impossible' });
    } finally {
      setEnCours(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs leading-relaxed text-ink-500">
        {t(
          'Transforme la valeur d’un champ et range le résultat dans un autre (ou le même). Typiquement après un bloc « Appel API », pour extraire ou mettre en forme ce que votre système a répondu.',
          'Transforms the value of a field and stores the result in another (or the same). Typically after an “API call” block, to extract or reformat what your system answered.',
        )}
      </p>

      <label className="text-xs font-medium text-ink-900">{t('Champ à transformer', 'Field to transform')}</label>
      <select
        data-testid="js-node-source" className={`${cls} bg-white`} value={champSource}
        onChange={(e) => onPatch({ champSource: e.target.value })}
      >
        <option value="">{t('choisir un champ…', 'choose a field…')}</option>
        {/*
          🔴 « MAINTENANT » N'EST PAS UN CHAMP DE LA FICHE, et c'est pour ça qu'il est listé à part.
          Demandé par Julien le 2026-09-14 : « dans la liste des champs à transformer, il faut qu'on puisse
          transformer aussi le NOW, c'est l'heure et la date du bot au moment où on passe sur le node ».
          Sa valeur change à chaque passage : aucun champ de contact ne peut la porter, et l'écrire sur la
          fiche pour la relire aussitôt créerait une donnée que personne n'a demandée.
        */}
        <optgroup label={t('Système', 'System')}>
          <option value={CHAMP_MAINTENANT}>{t('Maintenant (date et heure du passage)', 'Now (date and time of passage)')}</option>
        </optgroup>
        <optgroup label={t('Champs du contact', 'Contact fields')}>
          {fields.map((f) => <option key={f.key} value={f.key}>{f.label || f.key}</option>)}
        </optgroup>
      </select>

      <label className="text-xs font-medium text-ink-900">{t('Votre transformation', 'Your transformation')}</label>
      {/**
        * 🔴 L'ENVELOPPE EST MONTRÉE, PLUS SEULEMENT DÉCRITE (2026-09-11). Le serveur exécute ce texte comme
        * le CORPS d'une fonction qui reçoit la valeur du champ : c'était déjà vrai, c'était écrit en une
        * phrase, et
        * Julien a quand même cru qu'il fallait taper `function (valeur) { … }` en entier. Une phrase se lit
        * ou ne se lit pas ; deux lignes grises au-dessus et en dessous du champ ne se contournent pas. Le
        * libellé disait « Votre fonction », ce qui invitait précisément à écrire la fonction entière.
        */}
      {/*
        🔴 LA SIGNATURE PORTE LE NOM DU CHAMP CHOISI (2026-09-14). Julien a écrit
        `function (valeur) {return new Date(adresse).getFullYear();}` en croyant que le paramètre suivait le
        champ : « j'ai l'impression que ce n'est pas dynamique ». L'enveloppe montrait `valeur` quel que
        soit le champ, ce qui n'aidait pas à le deviner. Le moteur passe désormais la donnée sous LES DEUX
        noms, donc les blocs déjà écrits avec `valeur` continuent de marcher.
      */}
      <div className="font-mono text-xs leading-tight text-ink-500">
        function ({nomDeParametreSur(champSource) ?? 'valeur'}) {'{'}
      </div>
      {/* ⚠️ LE RETRAIT EST SUR L'ENVELOPPE, PAS SUR LE CHAMP. `ml-3` posé sur un élément déjà en `w-full`
          S'AJOUTE à sa largeur (une marge n'entre jamais dans le calcul de `width`, quel que soit le
          `box-sizing`) : mesuré le 2026-09-11, le champ débordait de 12 px de son parent dans un panneau qui
          en faisait alors 280, ce qui y faisait apparaître une barre de défilement horizontale. Un conteneur qui
          porte le `pl-3` donne le même décalage visuel sans toucher à la largeur. */}
      <div className="pl-3">
        <textarea
          data-testid="js-node-code" rows={6} spellCheck={false}
          className={`${cls} font-mono text-xs`}
          value={code}
          /**
           * 🔴 `js` ET SURTOUT PAS `code` : `data.code` porte le CODE PUBLIC du bloc, que le serveur
           * re-minte à chaque enregistrement. Y ranger du JavaScript le faisait détruire à la première
           * sauvegarde, sans un mot.
           */
          onChange={(e) => onPatch({ js: e.target.value })}
          placeholder={'return JSON.parse(valeur).statut;'}
        />
      </div>
      <div className="font-mono text-xs leading-tight text-ink-500">{'}'}</div>
      <p className="text-xs text-ink-500">
        {t('Écrivez seulement l’intérieur : la valeur du champ arrive dans', 'Write only the inside: the field value comes in as')}
        {' '}<code>{nomDeParametreSur(champSource) ?? 'valeur'}</code>
        {/* ⚠️ On NOMME les deux : un bloc écrit avant aujourd'hui emploie `valeur`, et il continue de
            marcher. Le taire ferait croire qu'il faut tout réécrire. */}
        {nomDeParametreSur(champSource) && <>{' '}({t('ou', 'or')} <code>valeur</code>)</>}
        , {t('et il faut', 'and you must')} <code>return</code> {t('le résultat.', 'the result.')}
      </p>

      <label className="text-xs font-medium text-ink-900">{t('Essayer avec cette valeur', 'Try with this value')}</label>
      <div className="flex gap-2">
        <input
          data-testid="js-node-valeur-essai" className={cls} value={valeurEssai}
          onChange={(e) => setValeurEssai(e.target.value)}
          placeholder={'{"statut":"expédiée"}'}
        />
        <Bouton variante="secondaire" taille="petite" enCours={enCours}
          type="button" data-testid="js-node-essayer"
          disabled={enCours || code.trim() === ''}
          onClick={() => { void essayer(); }}
          className="shrink-0"
        >
          {enCours ? t('Essai…', 'Trying…') : t('Essayer', 'Try')}
        </Bouton>
      </div>
      {resultat && (
        <p
          data-testid="js-node-resultat"
          className={`break-all rounded-controle px-2 py-1.5 text-xs ${resultat.ok ? 'bg-succes-50 text-succes-700' : 'bg-danger-50 text-danger-700'}`}
        >
          {resultat.ok ? `→ ${resultat.valeur === '' ? t('(vide)', '(empty)') : resultat.valeur}` : resultat.erreur}
        </p>
      )}

      <label className="text-xs font-medium text-ink-900">{t('Où ranger le résultat', 'Where to store the result')}</label>
      <div className="flex gap-2">
        <select
          data-testid="js-node-cible" className={`${cls} bg-white`} value={champCible}
          onChange={(e) => onPatch({ champCible: e.target.value })}
        >
          <option value="">{t('choisir un champ…', 'choose a field…')}</option>
          {fields.map((f) => <option key={f.key} value={f.key}>{f.label || f.key}</option>)}
        </select>
        {/**
          * 🔴 CRÉER UN CHAMP SANS QUITTER LE SCÉNARIO (demande de Julien, 2026-09-11). Sans ce bouton, il
          * fallait abandonner le bloc en cours d'écriture, aller dans Contenu > Champs, créer, revenir, et
          * retrouver son nœud : assez de friction pour qu'on range le résultat dans un champ approchant
          * plutôt que dans le bon.
          *
          * ⚠️ LE CHAMP CRÉÉ EST CELUI DU MINI-CRM, pas une copie : même table, même route que l'écran
          * Contenu > Champs. Il n'y a donc rien à propager, et rien qui puisse se désynchroniser.
          */}
        {onCreerChamp && nouveauChamp === null && (
          <Bouton variante="secondaire" taille="petite"
            type="button" data-testid="js-node-cible-nouveau"
            onClick={() => { setNouveauChamp(''); setRefusChamp(null); }}
            className="shrink-0"
          >
            <Icone nom="ajouter" taille="petite" />{t('Nouveau champ', 'New field')}
          </Bouton>
        )}
      </div>
      {onCreerChamp && nouveauChamp !== null && (
        <div className="flex flex-col gap-1">
          <div className="flex gap-2">
            <input
              autoFocus
              data-testid="js-node-cible-nom" className={cls} value={nouveauChamp}
              onChange={(e) => { setNouveauChamp(e.target.value); setRefusChamp(null); }}
              placeholder={t('Nom du champ, par exemple « Statut commande »', 'Field name, e.g. “Order status”')}
              onKeyDown={(e) => { if (e.key === 'Escape') setNouveauChamp(null); }}
            />
            <Bouton variante="secondaire" taille="petite" enCours={creationEnVol}
              type="button" data-testid="js-node-cible-creer"
              disabled={creationEnVol || nouveauChamp.trim() === ''}
              onClick={() => {
                setCreationEnVol(true);
                void onCreerChamp(nouveauChamp).finally(() => setCreationEnVol(false)).then((cle) => {
                  // 🔴 CRÉÉ PUIS SÉLECTIONNÉ : créer un champ et devoir ensuite le chercher dans la liste
                  // serait le geste fait à moitié, et personne ne remarquerait qu'il manque la seconde moitié.
                  if (cle === null) { setRefusChamp(t('Ce nom est déjà pris, ou réservé à un champ de base.', 'That name is already taken, or reserved for a base field.')); return; }
                  onPatch({ champCible: cle });
                  setNouveauChamp(null);
                });
              }}
              className="shrink-0"
            >
              {creationEnVol ? t('…', '…') : t('Créer', 'Create')}
            </Bouton>
          </div>
          {/* ⚠️ LE REFUS SE DIT. Un bouton qui ne fait rien sur un nom déjà pris laisserait croire à une
              panne, et le client réessaierait le même nom. */}
          {refusChamp !== null && <p className="text-xs text-danger" data-testid="js-node-cible-refus">{refusChamp}</p>}
          <p className="text-xs text-ink-500">
            {t('Il sera créé en texte et apparaîtra aussitôt dans le mini-CRM. Son type se change dans Contenu > Bibliothèque > Champs, sauf en JSON.',
              'It will be created as text and will appear at once in the mini-CRM. Its type can be changed in Content > Library > Fields, except to JSON.')}
          </p>
        </div>
      )}

      {/* 🔴 LES MÊMES DEUX PHRASES QUE LE BLOC « APPEL API », pour la même raison : ce qui se passe en cas
          d'échec décide de la suite du scénario, et personne ne le devine. */}
      <p className="text-xs text-ink-500">
        {t(
          'Si la fonction échoue (erreur, ou plus de 200 ms), le champ de sortie est vidé. Branchez une condition « ce champ est vide » pour traiter ce cas.',
          'If the function fails (error, or over 200 ms), the output field is emptied. Add a condition “this field is empty” to handle that case.',
        )}
      </p>
    </div>
  );
}
