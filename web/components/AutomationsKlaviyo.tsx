'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { createApiKey, listApiKeys, listTemplates, listWorkflows, type TemplateSummary, type WorkflowSummary } from '@/lib/api';
import { API_PUBLIQUE } from '@/lib/demarrer';
import { varCountOf } from '@/lib/fields';
import { BASE } from '@/lib/http';
import { useT } from '@/lib/i18n';
import {
  DROITS_CLE_KLAVIYO, NOM_CLE_KLAVIYO, TAGS_PROFIL, cheminEvenementValide, enTetesDuWebhook, texteDuCorps,
  type CibleFlow, type CleProfil, type ValeurVariable,
} from '@/lib/klaviyo-flow';
import { inputCls } from '@/lib/ui';
import { useChargement } from '@/lib/use-chargement';
import { Bouton } from '@/components/Bouton';
import { Squelette } from '@/components/Squelette';

/**
 * LE CONTENU DE SCÉNARIO > AUTOMATION > KLAVIYO (lot A de l'intégration Klaviyo). L'écran ne décide que du choix ; la
 * forme du corps vit dans `web/lib/klaviyo-flow.ts`, tenue par `tests/klaviyo-flow-corps.test.ts`. Aucune route propre :
 * l'adresse est celle de l'envoi public, et la clé, une clé d'API ordinaire au seul droit `sends:create`.
 */

/** L'adresse que Klaviyo appelle : l'API publique, jamais la console (`/v1` n'est pas servi par Vercel). */
const ADRESSE_ENVOI = `${BASE.startsWith('http') ? BASE : API_PUBLIQUE}/v1/sends`;
/** Les deux en-têtes, dans l'ordre de `enTetesDuWebhook` : le type du corps, puis la clé (dont la valeur attend sa création). */
const [EN_TETE_TYPE, EN_TETE_CLE] = enTetesDuWebhook('') as [{ cle: string; valeur: string }, { cle: string; valeur: string }];

type Sorte = 'modele' | 'scenario';
interface Ligne { sorte: ValeurVariable['kind']; cle: CleProfil; chemin: string; texte: string; repli: string }

/** La première variable prend le prénom ; les suivantes attendent qu'on dise d'où elles viennent. */
function lignesNeuves(n: number): Ligne[] {
  return Array.from({ length: n }, (_, i) => ({ sorte: i === 0 ? 'profil' : 'evenement', cle: 'first_name', chemin: '', texte: '', repli: '' }));
}

/** Le corps à montrer, ou `null` tant que le choix est incomplet (le serveur le refuserait). */
function corpsAffiche(cible: CibleFlow | null, cheminsFaux: boolean, lignes: Ligne[], marketing: boolean): string | null {
  if (!cible || cheminsFaux || (cible.kind === 'modele' && lignes.length !== cible.nbVariables)) return null;
  try {
    return texteDuCorps({ cible, valeurs: cible.kind === 'modele' ? lignes.map(valeurDe) : [], replis: lignes.map((l) => l.repli), marketing });
  } catch {
    return null;
  }
}

function valeurDe(l: Ligne): ValeurVariable {
  if (l.sorte === 'profil') return { kind: 'profil', cle: l.cle };
  if (l.sorte === 'evenement') return { kind: 'evenement', chemin: l.chemin.trim() };
  return { kind: 'texte', texte: l.texte };
}

export function AutomationsKlaviyo({ tenantId }: { tenantId: string }) {
  const t = useT();
  const [modeles, setModeles] = useState<TemplateSummary[]>([]);
  const [scenarios, setScenarios] = useState<WorkflowSummary[]>([]);
  const [cleExistante, setCleExistante] = useState(false);
  const charger = useCallback(async () => {
    const [m, s, k] = await Promise.all([listTemplates(tenantId), listWorkflows(tenantId), listApiKeys(tenantId)]);
    // Un modèle sans identifiant Meta (ancienne réponse) ne peut pas porter la clé anti-doublon : il n'est pas proposé.
    setModeles(m.templates.filter((x) => x.status === 'APPROVED' && x.id !== ''));
    // Seuls ceux qui peuvent partir à froid : publiés, ouverts par un modèle WhatsApp (la règle des campagnes, calculée
    // par le serveur). Un autre serait proposé, puis refusé à chaque passage du flow (relecture du 2026-12-04).
    setScenarios(s.workflows.filter((w) => typeof w.code === 'string' && w.code !== '' && !!w.publishedAt
      && w.campaignEligible === true && w.canalOuverture !== 'rcs'));
    setCleExistante(k.keys.some((c) => c.name === NOM_CLE_KLAVIYO && c.revokedAt === null));
  }, [tenantId]);
  const { chargement, erreur } = useChargement(charger);

  const [sorte, setSorte] = useState<Sorte>('modele');
  const [modeleId, setModeleId] = useState('');
  const [scenarioCode, setScenarioCode] = useState('');
  const [lignes, setLignes] = useState<Ligne[]>([]);
  const [marketing, setMarketing] = useState(false);
  const [cleCreee, setCleCreee] = useState<string | null>(null);
  const [creation, setCreation] = useState(false);
  const [erreurCle, setErreurCle] = useState<string | null>(null);

  const modele = modeles.find((m) => m.id === modeleId);
  const nbVariables = varCountOf(modele?.body);

  /** Un autre modèle, d'autres variables : la liste repart de zéro plutôt que de garder des lignes d'un autre corps. */
  function choisirModele(id: string) {
    setModeleId(id);
    setLignes(lignesNeuves(varCountOf(modeles.find((m) => m.id === id)?.body)));
  }

  const cible: CibleFlow | null = sorte === 'scenario'
    ? (scenarioCode ? { kind: 'scenario', code: scenarioCode } : null)
    : (modele ? { kind: 'modele', id: modele.id, name: modele.name, language: modele.language, nbVariables } : null);
  const cheminsFaux = sorte === 'modele' && lignes.some((l) => l.sorte === 'evenement' && !cheminEvenementValide(l.chemin.trim()));
  const corps = corpsAffiche(cible, cheminsFaux, lignes, marketing);

  function changerLigne(i: number, patch: Partial<Ligne>) {
    setLignes((prev) => prev.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  }

  async function creerCle() {
    setCreation(true);
    setErreurCle(null);
    try {
      const r = await createApiKey(tenantId, NOM_CLE_KLAVIYO, [...DROITS_CLE_KLAVIYO]);
      setCleCreee(r.key);
      setCleExistante(true);
    } catch (e) {
      setErreurCle(e instanceof Error ? e.message : t('Création impossible', 'Creation failed'));
    } finally {
      setCreation(false);
    }
  }

  if (chargement) return <Squelette forme="lignes" />;
  if (erreur) return <p className="rounded-controle bg-danger-50 px-3 py-2 text-sm text-danger-700">{erreur}</p>;

  return (
    <div className="space-y-6">
      <section className="space-y-3 rounded-carte border border-ink-200 bg-white p-4" data-testid="klaviyo-envoi">
        <h2 className="text-sm font-medium text-ink-900">{t('1. Ce que vous envoyez', '1. What you send')}</h2>
        <div className="flex gap-4 text-sm text-ink-900">
          <label className="flex items-center gap-2">
            <input type="radio" name="klaviyo-sorte" checked={sorte === 'modele'} onChange={() => setSorte('modele')} />
            {t('Un modèle', 'A template')}
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="klaviyo-sorte" checked={sorte === 'scenario'} onChange={() => setSorte('scenario')} />
            {t('Un scénario', 'A scenario')}
          </label>
        </div>
        {sorte === 'modele' ? (
          <select className={inputCls} value={modeleId} onChange={(e) => choisirModele(e.target.value)} data-testid="klaviyo-modele">
            <option value="">{modeles.length === 0 ? t('Aucun modèle approuvé', 'No approved template') : t('Choisissez un modèle approuvé', 'Choose an approved template')}</option>
            {modeles.map((m) => <option key={m.id} value={m.id}>{`${m.name} (${m.language})`}</option>)}
          </select>
        ) : (
          <>
            <select className={inputCls} value={scenarioCode} onChange={(e) => setScenarioCode(e.target.value)} data-testid="klaviyo-scenario">
              <option value="">{scenarios.length === 0 ? t('Aucun scénario publié qui commence par un modèle', 'No published scenario starting with a template') : t('Choisissez un scénario', 'Choose a scenario')}</option>
              {scenarios.map((w) => <option key={w.id} value={w.code ?? ''}>{w.name}</option>)}
            </select>
            <p className="text-sm text-ink-500">
              {t(
                'Seuls les scénarios publiés qui commencent par un modèle WhatsApp sont proposés. Leurs variables se remplissent avec la fiche du contact : les données de l’événement Klaviyo n’atteignent qu’un modèle envoyé seul.',
                'Only published scenarios that start with a WhatsApp template are offered. Their variables are filled from the contact record: Klaviyo event data only reaches a template sent on its own.',
              )}
            </p>
          </>
        )}
        <label className="flex items-start gap-2 text-sm text-ink-900">
          <input type="checkbox" className="mt-1" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} data-testid="klaviyo-marketing" />
          <span>
            {t('Envoi marketing', 'Marketing send')}
            <span className="block text-ink-500">
              {t(
                'Vous attestez que ces personnes ont accepté de recevoir vos messages marketing sur WhatsApp. Sans cette case, un modèle Marketing est refusé. Une personne qui a répondu STOP ne reçoit rien.',
                'You confirm these people agreed to receive your marketing messages on WhatsApp. Without this box, a Marketing template is refused. Someone who replied STOP receives nothing.',
              )}
            </span>
          </span>
        </label>
      </section>

      {sorte === 'modele' && modele && nbVariables > 0 && (
        <section className="space-y-3 rounded-carte border border-ink-200 bg-white p-4" data-testid="klaviyo-variables">
          <h2 className="text-sm font-medium text-ink-900">{t('2. Les variables du modèle', '2. The template variables')}</h2>
          {lignes.map((l, i) => (
            <div key={i} className="space-y-1.5">
              <p className="text-sm text-ink-900">{`{{${i + 1}}}`}</p>
              <div className="flex flex-wrap gap-2">
                <select
                  className={inputCls}
                  value={l.sorte === 'profil' ? `profil:${l.cle}` : l.sorte}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v.startsWith('profil:')) changerLigne(i, { sorte: 'profil', cle: v.slice(7) as CleProfil });
                    else changerLigne(i, { sorte: v as Ligne['sorte'] });
                  }}
                >
                  {TAGS_PROFIL.map((p) => <option key={p.cle} value={`profil:${p.cle}`}>{t(p.libelle[0], p.libelle[1])}</option>)}
                  <option value="evenement">{t('Donnée de l’événement…', 'Event data…')}</option>
                  <option value="texte">{t('Texte fixe…', 'Fixed text…')}</option>
                </select>
                {l.sorte === 'evenement' && (
                  <input className={inputCls} value={l.chemin} placeholder="extra.checkout_url" onChange={(e) => changerLigne(i, { chemin: e.target.value })} />
                )}
                {l.sorte === 'texte' && (
                  <input className={inputCls} value={l.texte} onChange={(e) => changerLigne(i, { texte: e.target.value })} />
                )}
                <input className={inputCls} value={l.repli} placeholder={t('Si vide', 'If empty')} onChange={(e) => changerLigne(i, { repli: e.target.value })} />
              </div>
              {l.sorte === 'evenement' && l.chemin.trim() !== '' && !cheminEvenementValide(l.chemin.trim()) && (
                <p className="text-sm text-danger-700">
                  {t('Des mots séparés par des points, sans espace ni accolade : extra.checkout_url', 'Words separated by dots, no spaces or braces: extra.checkout_url')}
                </p>
              )}
            </div>
          ))}
          <p className="text-sm text-ink-500">
            {t(
              'Une donnée de l’événement se lit dans l’activité du flow chez Klaviyo (par exemple extra.checkout_url pour un panier abandonné). Sans valeur ni repli, le message ne part pas.',
              'Event data can be read in the flow activity in Klaviyo (for example extra.checkout_url for an abandoned cart). With no value and no fallback, the message is not sent.',
            )}
          </p>
        </section>
      )}

      <section className="space-y-4 rounded-carte border border-ink-200 bg-white p-4" data-testid="klaviyo-a-coller">
        <h2 className="text-sm font-medium text-ink-900">{t('3. À coller dans l’action Webhook du flow', '3. To paste into the flow’s Webhook action')}</h2>
        <Copiable titre="Destination URL" valeur={ADRESSE_ENVOI} testid="klaviyo-adresse" />
        <div className="space-y-2">
          <p className="text-sm text-ink-900">{t('Premier en-tête (« + Add Headers »)', 'First header (“+ Add Headers”)')}</p>
          <Copiable titre="Key" valeur={EN_TETE_TYPE.cle} testid="klaviyo-entete-type-nom" />
          <Copiable titre="Value" valeur={EN_TETE_TYPE.valeur} testid="klaviyo-entete-type-valeur" />
          <p className="text-sm text-ink-500">
            {t('Indispensable : sans lui, Klaviyo n’envoie pas le corps en JSON et chaque appel est refusé.', 'Required: without it, Klaviyo does not send the body as JSON and every call is refused.')}
          </p>
        </div>
        <div className="space-y-2">
          <p className="text-sm text-ink-900">{t('Second en-tête (« + Add Headers » à nouveau)', 'Second header (“+ Add Headers” again)')}</p>
          <Copiable titre="Key" valeur={EN_TETE_CLE.cle} testid="klaviyo-entete-nom" />
          {cleCreee ? (
            <>
              <Copiable titre="Value" valeur={enTetesDuWebhook(cleCreee)[1]!.valeur} testid="klaviyo-entete-valeur" />
              <p className="text-sm text-danger-700">{t('Copiez-la maintenant : elle ne se réaffichera pas.', 'Copy it now: it will not be shown again.')}</p>
            </>
          ) : (
            <div className="space-y-2">
              <p className="text-sm text-ink-500">
                {cleExistante
                  ? t(
                    'Une clé « Klaviyo » existe déjà : reprenez la valeur collée dans vos autres flows. Perdue ? Créez-en une nouvelle ; l’ancienne reste valable jusqu’à ce que vous la révoquiez dans Developers > Clés d’API.',
                    'A “Klaviyo” key already exists: reuse the value pasted in your other flows. Lost it? Create a new one; the old one stays valid until you revoke it in Developers > API keys.',
                  )
                  : t(
                    'La valeur est une clé d’API limitée aux envois (modèles, messages et scénarios), sans lecture de vos contacts. Créez-la une fois, pour tous vos flows, et révoquez-la dans Developers > Clés d’API si elle circule hors de Klaviyo.',
                    'The value is an API key limited to sending (templates, messages and scenarios), with no access to read your contacts. Create it once, for all your flows, and revoke it in Developers > API keys if it gets out of Klaviyo.',
                  )}
              </p>
              <Bouton variante={cleExistante ? 'secondaire' : 'principal'} enCours={creation} disabled={creation} onClick={() => { void creerCle(); }} data-testid="klaviyo-creer-cle">
                {cleExistante ? t('Créer une nouvelle clé', 'Create a new key') : t('Créer la clé Klaviyo', 'Create the Klaviyo key')}
              </Bouton>
              {erreurCle && <p className="text-sm text-danger-700">{erreurCle}</p>}
            </div>
          )}
        </div>
        {corps
          ? <Copiable titre="Body" valeur={corps} testid="klaviyo-corps" bloc />
          : <p className="text-sm text-ink-500">{t('Le corps s’affiche quand le message et ses variables sont choisis.', 'The body appears once the message and its variables are chosen.')}</p>}
        <p className="text-sm text-ink-500">
          {t(
            'Dans Klaviyo : Flows > votre flow, faites glisser l’action « Webhook », collez l’adresse dans « Destination URL », ajoutez les deux en-têtes par « + Add Headers », collez le corps dans « Body », puis « Save ».',
            'In Klaviyo: Flows > your flow, drag the “Webhook” action, paste the address into “Destination URL”, add both headers with “+ Add Headers”, paste the body into “Body”, then “Save”.',
          )}
        </p>
      </section>

      <section className="space-y-2 rounded-carte border border-ink-200 bg-white p-4 text-sm text-ink-700" data-testid="klaviyo-bon-a-savoir">
        <h2 className="font-medium text-ink-900">{t('Bon à savoir', 'Good to know')}</h2>
        <p>{t(
          'Un profil sans téléphone ne reçoit rien : ajoutez au flow le filtre « Phone Number is set ».',
          'A profile without a phone number receives nothing: add the “Phone Number is set” filter to the flow.',
        )}</p>
        <p>{t(
          'Un même contact ne reçoit pas deux fois le même message en 24 heures : un second passage le même jour (deux commandes, par exemple) n’envoie rien, et l’activité du webhook chez Klaviyo le montre en échec (422), c’est voulu. Un réglage modifié ici (la case, une variable) donne un nouveau corps à coller, et repart aussitôt.',
          'The same contact does not get the same message twice within 24 hours: a second pass on the same day (two orders, for example) sends nothing, and the webhook activity in Klaviyo shows it as failed (422), on purpose. A setting changed here (the box, a variable) gives a new body to paste, which goes out right away.',
        )}</p>
        <p>{t(
          'Klaviyo insère les valeurs telles quelles : un guillemet double dans un prénom ou un nom de produit rend l’appel illisible, et ce message ne part pas. L’activité du webhook chez Klaviyo le montre.',
          'Klaviyo inserts values as they are: a double quote in a first name or product name makes the call unreadable, and that message is not sent. The webhook activity in Klaviyo shows it.',
        )}</p>
        <p>
          {t(
            'Un flow qui démarre pour des milliers de profils d’un coup bute sur le plafond d’appels par minute et le quota quotidien d’envois de votre offre : Klaviyo renouvelle l’appel pendant 24 heures, et les envois partent avec du retard. ',
            'A flow that starts for thousands of profiles at once hits your plan’s per-minute call limit and daily send quota: Klaviyo retries for 24 hours, and the messages go out late. ',
          )}
          <Link href="/offre" className="text-ink-900 underline">{t('Voir votre offre', 'See your plan')}</Link>
        </p>
        <p>{t(
          'Les envois apparaissent dans Campagnes, comme ceux de l’API.',
          'The sends appear in Campaigns, like API sends.',
        )}</p>
      </section>
    </div>
  );
}

/** Une valeur à recopier telle quelle dans Klaviyo, avec son bouton. */
function Copiable({ titre, valeur, testid, bloc = false }: { titre: string; valeur: string; testid: string; bloc?: boolean }) {
  const t = useT();
  const [copie, setCopie] = useState(false);
  useEffect(() => {
    if (!copie) return undefined;
    const minuterie = setTimeout(() => setCopie(false), 2000);
    return () => clearTimeout(minuterie);
  }, [copie]);
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs text-ink-500">{titre}</span>
        <Bouton variante="discret" taille="petite" onClick={() => { void navigator.clipboard?.writeText(valeur).then(() => setCopie(true)); }} data-testid={`${testid}-copier`}>
          {copie ? t('Copié', 'Copied') : t('Copier', 'Copy')}
        </Bouton>
      </div>
      <pre className={`overflow-x-auto rounded-controle bg-ink-50 px-3 py-2 font-mono text-xs text-ink-900 ${bloc ? 'max-h-96' : 'whitespace-pre-wrap break-all'}`} data-testid={testid}>{valeur}</pre>
    </div>
  );
}
