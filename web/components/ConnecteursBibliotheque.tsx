'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useLocale, useT } from '@/lib/i18n';
import { dateHeure } from '@/lib/day';
import { cardCls, inputCls } from '@/lib/ui';
import { MbaNotice } from '@/components/MbaNotice';
import { RequetesConnecteur } from '@/components/RequetesConnecteur';
import {
  creerSource, eprouverSource, listSources, patchSource, supprimerSource,
  type AuthSource, type ConfigOAuth, type SourceAgent,
} from '@/lib/api-agent-sources';
import { listRequetes } from '@/lib/api-agent-requetes';
import { Bouton } from '@/components/Bouton';
import { Icone } from '@/components/Icone';
import { Squelette } from '@/components/Squelette';
import { erreurDeChargement } from '@/lib/http';
import { TESTID_CSM } from '@/lib/partage/cibles-console';

/**
 * LA BIBLIOTHÈQUE DE SYSTÈMES du workspace (menu Tools).
 *
 * 🔴 POURQUOI ELLE EST ICI ET PAS DANS UN AGENT. Un système appartient au CLIENT, pas à un agent : l'adresse,
 * l'authentification et le secret sont les mêmes quel que soit l'agent qui s'en sert, et plusieurs agents
 * tapent dans la même bibliothèque. La poser dans un agent aurait fait croire qu'elle lui appartient, et on
 * l'aurait supprimée en cassant les autres. En base, `agent_tool_sources` porte `tenant_id` et pas
 * `agent_id` : cet écran ne fait que le rendre visible.
 *
 * Ce que chaque agent fait ensuite, dans SON onglet Outils : choisir un système d'ici et déclarer les appels
 * qu'il a le droit d'y faire, avec ses mots à lui. Deux agents peuvent donc taper le même système avec des
 * consignes différentes, ce qui est exactement le besoin.
 */

export function ConnecteursBibliotheque({ tenantId }: { tenantId: string }) {
  const t = useT();
  const [sources, setSources] = useState<SourceAgent[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [epreuves, setEpreuves] = useState<Record<string, string>>({});
  /**
   * 🔴 UN SEUL SYSTEME OUVERT A LA FOIS, ET RIEN D'OUVERT AU DEPART. L'ecran depliait TOUT : chaque systeme
   * en grande fiche, le formulaire « brancher un systeme » toujours ouvert AU MILIEU, puis les appels de tous
   * les systemes a la suite. On arrivait donc sur un formulaire de creation coince entre ce qu'on a deja et
   * ce qu'on venait chercher. Ici : la liste, on clique, ca s'ouvre.
   */
  // `?source=<id>` déplie ce système (4.4 e) : le CSM y emmène, et entoure sa clé, son adresse ou son mode, même quand la
  // page est déjà ouverte (l'adresse change sans remonter le composant).
  // `?appel=<id>` déplie le système qui porte cet appel, une fois les appels lus (leur système vient avec eux).
  const params = useSearchParams();
  const sourceDemandee = params.get('source');
  const appelDemande = params.get('appel');
  const [systemeDeLAppel, setSystemeDeLAppel] = useState<Record<string, string>>({});
  const [ouvert, setOuvert] = useState<string | null>(sourceDemandee);
  /**
   * Le paramètre de l'adresse déjà appliqué (relecture de la 4.4 e) : une fois par valeur. La table des appels se relit
   * après chaque action de la page, et le réappliquer refermait le système que la personne venait de déplier.
   */
  const appliquee = useRef<string | null>(null);
  useEffect(() => {
    const demande = sourceDemandee !== null ? `source:${sourceDemandee}` : appelDemande !== null ? `appel:${appelDemande}` : null;
    // Une adresse sans paramètre remet la mémoire à zéro (4.5, relecture de la 4.4 f) : `?appel=A`, `/connecteurs`, puis de
    // nouveau `?appel=A` redéplie le système.
    if (demande === null) { appliquee.current = null; return; }
    if (appliquee.current === demande) return;
    const cible = sourceDemandee ?? systemeDeLAppel[appelDemande!] ?? null;
    // Le système d'un appel n'est connu qu'une fois les appels lus : on attend la relecture suivante.
    if (cible === null) return;
    appliquee.current = demande;
    setOuvert(cible);
  }, [sourceDemandee, appelDemande, systemeDeLAppel]);
  const [ajout, setAjout] = useState(false);
  /**
   * 🔴 CE QUI SE SERT DE CHAQUE SYSTÈME, appels et scénarios (Julien, 2026-11-11). La ligne disait « 0 appel(s)
   * actif(s) » d'un système dont l'appel servait un scénario : le chiffre comptait les seuls outils d'agent, et
   * on pouvait croire le système inutile. Lu sur la liste des appels, qui porte déjà ses scénarios. Une lecture
   * en échec rend `null` : la ligne ne dit alors rien plutôt qu'un zéro faux.
   */
  const [usages, setUsages] = useState<Record<string, { appels: number; scenarios: number }> | null>(null);

  const chargerUsages = useCallback(async () => {
    try {
      const { requetes } = await listRequetes(tenantId);
      setSystemeDeLAppel(Object.fromEntries((Array.isArray(requetes) ? requetes : []).map((r) => [r.id, r.sourceId])));
      const parSource: Record<string, { appels: number; scenarios: Set<string> }> = {};
      for (const r of Array.isArray(requetes) ? requetes : []) {
        const u = (parSource[r.sourceId] ??= { appels: 0, scenarios: new Set() });
        u.appels += 1;
        for (const nom of r.scenarios ?? []) u.scenarios.add(nom);
      }
      setUsages(Object.fromEntries(Object.entries(parSource).map(([id, u]) => [id, { appels: u.appels, scenarios: u.scenarios.size }])));
    } catch {
      setUsages(null);
    }
  }, [tenantId]);

  const charger = useCallback(async () => {
    try {
      setSources(await listSources(tenantId));
    } catch (err) {
      setErreur(erreurDeChargement(err, t));
    }
    await chargerUsages();
  }, [tenantId, t, chargerUsages]);
  useEffect(() => { void charger(); }, [charger]);

  async function agir(travail: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setErreur(null);
    try {
      await travail();
      await charger();
    } catch (err) {
      setErreur(err instanceof Error ? err.message : t('Opération impossible', 'Operation failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {erreur && <MbaNotice kind="error" testid="connecteurs-erreur">{erreur}</MbaNotice>}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-ink-900">{t('Vos systèmes', 'Your systems')}</h2>
        <Bouton variante="secondaire"
          type="button"
          data-testid="source-ajouter"
          onClick={() => { setAjout((v) => !v); setOuvert(null); }}
        >
          {ajout ? t('Annuler', 'Cancel') : <><Icone nom="ajouter" />{t('Brancher un système', 'Connect a system')}</>}
        </Bouton>
      </div>

      {/* Le formulaire d'ajout : REPLIE par défaut, et au-dessus de la liste quand il s'ouvre, là où on
          regarde après avoir cliqué. Déplié en permanence au MILIEU de la page, il séparait les systèmes de
          leurs appels et faisait croire qu'il fallait le remplir pour continuer. */}
      {ajout && (
        <NouvelleSource
          busy={busy}
          onCreer={(input) => agir(async () => { await creerSource(tenantId, input); setAjout(false); })}
        />
      )}

      {sources === null && <Squelette forme="lignes" />}
      {sources?.length === 0 && !ajout && (
        <p data-testid="sources-vide" className="text-sm text-ink-500">
          {t('Aucun système branché : déclarez-en un pour que vos agents puissent y chercher une information.', 'No system connected: declare one so your agents can look up information in it.')}
        </p>
      )}

      {(sources ?? []).map((s) => (
        /**
         * 🔴 UN SEUL CADRE POUR LE SYSTÈME DÉPLIÉ, SA FICHE ET SES APPELS (Julien, 2026-11-11 : « c'est pas clair
         * putain »). La ligne avait son cadre, le détail le sien, et les appels flottaient dessous sans aucun :
         * le système SUIVANT, collé sous « Ajouter un appel », se lisait comme un appel du système ouvert, et
         * les appels semblaient passer d'un système à l'autre selon celui qu'on dépliait.
         */
        <div key={s.id} data-testid={TESTID_CSM.connecteurSysteme(s.id)} className={`flex flex-col rounded-carte border transition-colors duration-150 ${
          ouvert === s.id ? 'border-brand-500 bg-white' : 'border-ink-200 bg-white hover:bg-ink-50'
        }`}>
          {/* LA LIGNE : ce qu'on lit d'un coup d'oeil pour choisir. Le détail et les appels sont dessous, à
              la demande. */}
          <div className={`flex w-full items-center ${ouvert === s.id ? 'rounded-t-carte border-b border-brand-200 bg-brand-50/40' : ''}`}>
          <button
            type="button"
            data-testid={`source-ligne-${s.id}`}
            aria-expanded={ouvert === s.id}
            onClick={() => setOuvert((v) => (v === s.id ? null : s.id))}
            className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left"
          >
            <Icone nom="deplier" taille="petite" className={`text-ink-400 transition-transform duration-150 ${ouvert === s.id ? '' : '-rotate-90'}`} />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-baseline gap-2">
                <span className="text-sm font-medium text-ink-900">{s.label}</span>
                <span className={`rounded-controle px-1.5 py-0.5 text-xs ${s.status === 'active' ? 'bg-succes-100 text-succes-700' : 'bg-ink-100 text-ink-500'}`}>
                  {s.status === 'active' ? t('Actif', 'Active') : s.status === 'draft' ? t('Brouillon', 'Draft') : t('Désactivé', 'Disabled')}
                </span>
              </span>
              <span data-testid={TESTID_CSM.connecteurAdresse(s.id)} className="mt-0.5 block truncate text-xs text-ink-500">{s.baseUrl}</span>
            </span>
            {/* 🔴 QUI TAPE DEDANS, dès la liste : sans ce chiffre on croirait le système lié à l'agent d'où
                on l'a vu, et on le supprimerait en cassant les autres. */}
            <span data-testid={`source-usage-${s.id}`} className="shrink-0 text-right text-xs text-ink-500">
              {s.agents === 0
                ? t('aucun agent', 'no agent')
                : t(`${s.agents} agent(s)`, `${s.agents} agent(s)`)}
              {usages && (
                <span className="block text-ink-500">
                  {(() => {
                    const u = usages[s.id] ?? { appels: 0, scenarios: 0 };
                    return u.scenarios > 0
                      ? t(`${u.appels} appel(s), ${u.scenarios} scénario(s)`, `${u.appels} call(s), ${u.scenarios} scenario(s)`)
                      : t(`${u.appels} appel(s)`, `${u.appels} call(s)`);
                  })()}
                </span>
              )}
            </span>
          </button>
          {/* 🔴 ACTIVER SE FAIT DEPUIS LA LISTE (Julien, 2026-10-05). Le bouton vivait dans le détail déplié : un
              système resté en brouillon empêchait d'activer ses outils, et il fallait deviner où l'allumer. Il
              est HORS du bouton de la ligne, qui déplie : un bouton dans un bouton n'est pas cliquable à part. */}
          <div className="shrink-0 pr-3">
            <Bouton variante="secondaire" taille="petite"
              data-testid={TESTID_CSM.connecteurActiver(s.id)}
              disabled={busy}
              onClick={() => agir(async () => { await patchSource(tenantId, s.id, { status: s.status === 'active' ? 'disabled' : 'active' }); })}
            >
              {s.status === 'active' ? t('Désactiver', 'Disable') : t('Activer', 'Activate')}
            </Bouton>
          </div>
          </div>

          {ouvert === s.id && (
            <div className="flex flex-col gap-3 p-3">
              <Source
                source={s}
                busy={busy}
                epreuve={epreuves[s.id]}
                onEprouver={(chemin) => agir(async () => {
                  const r = await eprouverSource(tenantId, s.id, chemin);
                  setEpreuves((e) => ({
                    ...e,
                    [s.id]: r.ok
                      ? t(`Répond (HTTP ${r.httpStatus})`, `Responds (HTTP ${r.httpStatus})`)
                      : t(`Échec : ${r.erreur ?? 'inconnu'}`, `Failed: ${r.erreur ?? t('inconnu', 'unknown')}`),
                  }));
                })}
                onPatch={(patch) => agir(async () => { await patchSource(tenantId, s.id, patch); })}
                onModifier={async (patch) => {
                  await patchSource(tenantId, s.id, patch);
                  // Le verdict affiché, vert ou rouge, était celui de l'ANCIENNE adresse ou de l'ancien en-tête :
                  // il cède la place à ce qui reste à faire. (La dernière épreuve en base, elle, reste à l'écran
                  // après un rechargement : la remettre à zéro est l'affaire de la route, `todo.md`.)
                  if (patch.baseUrl !== undefined || patch.authHeaderName !== undefined) {
                    setEpreuves((e) => ({ ...e, [s.id]: t('Réglage modifié, pas encore éprouvé : éprouvez-le ci-dessous.', 'Settings changed, not tested yet: test them below.') }));
                  }
                  await charger();
                }}
                onSupprimer={() => agir(async () => { await supprimerSource(tenantId, s.id); setOuvert(null); })}
              />

              {/* Les APPELS DE CE SYSTÈME, sous lui. C'est la suite logique du geste : on ne met pas au point
                  un appel sans regarder le système, et l'écran ne montre plus les appels des autres. */}
              <div className="border-t border-ink-200 pt-4">
                <RequetesConnecteur tenantId={tenantId} sources={sources ?? []} sourceFiltre={s.id} onModif={chargerUsages} appelOuvert={appelDemande} />
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

interface ModificationSource { label?: string; baseUrl?: string; authHeaderName?: string; oauth?: ConfigOAuth }

type ModeOAuth = 'oauth_password' | 'oauth_client';
const estModeOAuth = (k: AuthSource): k is ModeOAuth => k === 'oauth_password' || k === 'oauth_client';

/**
 * Les champs d'une connexion OAuth, à la création comme en modification. Le client et son secret n'ont pas
 * d'identifiant de compte ; le mot devant le jeton ne sert qu'aux systèmes qui refusent `Bearer` (Zoho).
 */
function ChampsOAuth({ mode, valeur, onChange, prefixe }: {
  mode: ModeOAuth; valeur: ConfigOAuth; onChange: (v: ConfigOAuth) => void; prefixe: string;
}) {
  const t = useT();
  const champ = (cle: keyof ConfigOAuth, libelle: string, aide?: string) => (
    <label className="text-xs text-ink-500">
      {libelle}
      <input className={`${inputCls} mt-1`} data-testid={`${prefixe}-oauth-${cle}`} autoComplete="off"
        value={valeur[cle] ?? ''} onChange={(e) => onChange({ ...valeur, [cle]: e.target.value })} />
      {aide && <span className="mt-1 block text-xs text-ink-500">{aide}</span>}
    </label>
  );
  return (
    <>
      {champ('tokenUrl', t('Adresse du jeton (HTTPS, publique)', 'Token address (HTTPS, public)'), mode === 'oauth_client'
        ? t('Là où nous demandons le jeton avec le client_id et son secret. Il se renouvelle seul. Un paramètre que votre système exige s’y écrit (Zoho : ?soid=ZohoCRM.<identifiant>).',
          'Where we request the token with the client_id and its secret. It renews on its own. A parameter your system requires goes in it (Zoho: ?soid=ZohoCRM.<id>).')
        : t('Là où nous demandons le jeton avec l’identifiant et le mot de passe. Il se renouvelle seul.', 'Where we request the token with the username and password. It renews on its own.'))}
      {champ('clientId', 'client_id')}
      {mode === 'oauth_password' && champ('username', t('Identifiant', 'Username'))}
      {champ('scope', t('Scope (facultatif)', 'Scope (optional)'))}
      {champ('prefixe', t('Mot devant le jeton (facultatif)', 'Word before the token (optional)'),
        t('Bearer si vous le laissez vide ; Zoho exige Zoho-oauthtoken.', 'Bearer if left empty; Zoho requires Zoho-oauthtoken.'))}
    </>
  );
}

const oauthNettoye = (o: ConfigOAuth): ConfigOAuth => {
  const prefixe = (o.prefixe ?? '').trim();
  return {
    tokenUrl: o.tokenUrl.trim(), clientId: o.clientId.trim(), username: o.username.trim(), scope: o.scope.trim(),
    ...(prefixe !== '' ? { prefixe } : {}),
  };
};
const oauthComplet = (o: ConfigOAuth, mode: AuthSource): boolean =>
  o.tokenUrl.trim() !== '' && o.clientId.trim() !== '' && (mode !== 'oauth_password' || o.username.trim() !== '');

function Source({ source, busy, epreuve, onEprouver, onPatch, onModifier, onSupprimer }: {
  source: SourceAgent;
  busy: boolean;
  epreuve?: string;
  onEprouver: (chemin: string) => void;
  onPatch: (patch: { status?: SourceAgent['status']; authSecret?: string }) => void;
  /** Lève l'erreur du serveur : le formulaire l'affiche sous ses champs et reste ouvert. */
  onModifier: (patch: ModificationSource) => Promise<void>;
  onSupprimer: () => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const [chemin, setChemin] = useState('/');
  const [secret, setSecret] = useState('');
  /**
   * 🔴 LE NOM, L'ADRESSE ET L'EN-TÊTE SE MODIFIENT (Julien, 2026-11-11 : un système branché avec une adresse
   * provisoire, `xxxx`, ne se corrigeait qu'en le supprimant, ce que ses appels et ses scénarios interdisent).
   * La route le savait depuis le lot L2 (adresse revérifiée publique et en HTTPS, changement journalisé) ;
   * seul l'écran manquait. Le formulaire est REPLIÉ derrière « Modifier » : le nom et l'adresse sont déjà
   * dans la ligne au-dessus, les répéter en permanence repousserait l'épreuve hors de vue.
   */
  const [edition, setEdition] = useState<{ label: string; baseUrl: string; entete: string; oauth: ConfigOAuth | null } | null>(null);
  const [erreurEdition, setErreurEdition] = useState<string | null>(null);
  const [enregistrement, setEnregistrement] = useState(false);
  /** Pendant l'enregistrement, rien d'autre ne part : une épreuve lancée là viserait encore l'ancienne adresse. */
  const occupe = busy || enregistrement;

  /** Seulement ce qui a changé : un champ renvoyé tel quel ne ferait que rejouer la vérification de l'adresse. */
  const modification: ModificationSource = {};
  if (edition) {
    if (edition.label.trim() !== source.label) modification.label = edition.label.trim();
    if (edition.baseUrl.trim() !== source.baseUrl) modification.baseUrl = edition.baseUrl.trim();
    if (source.authKind === 'header' && edition.entete.trim() !== (source.authHeaderName ?? '')) {
      modification.authHeaderName = edition.entete.trim();
    }
    if (edition.oauth && JSON.stringify(oauthNettoye(edition.oauth)) !== JSON.stringify(source.oauth ?? null)) {
      modification.oauth = oauthNettoye(edition.oauth);
    }
  }
  const editionValide = edition !== null && edition.label.trim() !== '' && edition.baseUrl.trim() !== ''
    && (source.authKind !== 'header' || edition.entete.trim() !== '')
    && (!edition.oauth || oauthComplet(edition.oauth, source.authKind));

  async function enregistrer() {
    if (enregistrement) return;
    setEnregistrement(true);
    setErreurEdition(null);
    try {
      await onModifier(modification);
      setEdition(null);
    } catch (err) {
      setErreurEdition(err instanceof Error ? err.message : t('Modification impossible', 'Update failed'));
    } finally {
      setEnregistrement(false);
    }
  }

  return (
    <div className={`${cardCls} flex flex-col gap-3`} data-testid={`source-${source.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        {/* ⚠️ NI LE NOM NI L'ADRESSE ICI : ils sont dans la ligne qu'on vient de déplier, juste au-dessus.
            Les répéter donnait deux fois la même information et repoussait les boutons hors de vue. */}
        <div className="min-w-0">
          <p className="text-xs text-ink-500" data-testid={TESTID_CSM.connecteurAuthentification(source.id)}>
            {source.authKind === 'none'
              ? t('Sans authentification', 'No authentication')
              : source.authKind === 'bearer'
                ? t('Jeton (Bearer)', 'Token (Bearer)')
                : source.authKind === 'oauth_password'
                  ? t(`Identifiant et mot de passe (OAuth) : ${source.oauth?.username ?? ''}`, `Username and password (OAuth): ${source.oauth?.username ?? ''}`)
                  : source.authKind === 'oauth_client'
                    ? t(`Client et secret (OAuth) : ${source.oauth?.clientId ?? ''}`, `Client ID and secret (OAuth): ${source.oauth?.clientId ?? ''}`)
                    : t(`En-tête ${source.authHeaderName ?? ''}`, `Header ${source.authHeaderName ?? ''}`)}
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          {/* Activer et désactiver vivent dans la LIGNE, au-dessus : ici restent la modification et la suppression. */}
          {edition === null && (
            <Bouton variante="secondaire" taille="petite"
              data-testid={`source-modifier-${source.id}`}
              disabled={occupe}
              onClick={() => {
                setErreurEdition(null);
                // `?? null` : une API plus ancienne (et les fixtures qui la reproduisent) ne rend pas `oauth`.
                setEdition({ label: source.label, baseUrl: source.baseUrl, entete: source.authHeaderName ?? '', oauth: source.oauth ?? null });
              }}
            >
              {t('Modifier', 'Edit')}
            </Bouton>
          )}
          <button
            data-testid={TESTID_CSM.connecteurSupprimer(source.id)}
            disabled={occupe}
            onClick={onSupprimer}
            className="rounded-controle border border-ink-300 px-3 py-1.5 text-sm text-danger hover:bg-danger-50 disabled:opacity-40"
          >
            {t('Supprimer', 'Delete')}
          </button>
        </div>
      </div>

      {edition && (
        <div className="flex flex-col gap-3 rounded-controle border border-brand-200 px-3 py-3" data-testid={`source-edition-${source.id}`}>
          <label className="text-xs text-ink-500">
            {t('Nom (pour vous)', 'Name (for you)')}
            <input className={`${inputCls} mt-1`} data-testid={`source-edition-label-${source.id}`}
              value={edition.label} onChange={(e) => setEdition({ ...edition, label: e.target.value })} />
          </label>
          <label className="text-xs text-ink-500">
            {t('Adresse de base (HTTPS, publique)', 'Base address (HTTPS, public)')}
            <input className={`${inputCls} mt-1`} data-testid={`source-edition-url-${source.id}`}
              value={edition.baseUrl} onChange={(e) => setEdition({ ...edition, baseUrl: e.target.value })} />
            {/* 🔴 CE QUE LE GESTE CHANGE, DIT AVANT DE LE FAIRE : l'adresse est relue à chaque appel, donc tout ce
                qui passe par ce système part aussitôt ailleurs, appels des agents comme ceux des scénarios. */}
            <span className="mt-1 block text-xs text-ink-500" data-testid={`source-edition-portee-${source.id}`}>
              {t(
                'Une nouvelle adresse vaut tout de suite pour chaque appel de ce système, ceux de vos agents comme ceux de vos scénarios. Éprouvez-la ensuite.',
                'A new address applies at once to every call of this system, from your agents and your scenarios alike. Test it afterwards.',
              )}
            </span>
          </label>
          {source.authKind === 'header' && (
            <label className="text-xs text-ink-500">
              {t('Nom de l’en-tête', 'Header name')}
              <input className={`${inputCls} mt-1`} data-testid={`source-edition-entete-${source.id}`}
                value={edition.entete} onChange={(e) => setEdition({ ...edition, entete: e.target.value })} />
              <span className="mt-1 block text-xs text-ink-500">
                {t('Le secret enregistré reste le même : il part désormais sous ce nom.', 'The stored secret stays the same: it is now sent under this name.')}
              </span>
            </label>
          )}
          {edition.oauth && estModeOAuth(source.authKind) && (
            <ChampsOAuth mode={source.authKind} valeur={edition.oauth} prefixe={`source-edition-${source.id}`} onChange={(oauth) => setEdition({ ...edition, oauth })} />
          )}
          {erreurEdition && <MbaNotice kind="error" testid={`source-edition-erreur-${source.id}`}>{erreurEdition}</MbaNotice>}
          <div className="flex gap-2">
            <Bouton
              data-testid={`source-edition-enregistrer-${source.id}`}
              disabled={occupe || !editionValide || Object.keys(modification).length === 0}
              onClick={() => { void enregistrer(); }}
            >
              {t('Enregistrer', 'Save')}
            </Bouton>
            <Bouton variante="secondaire" data-testid={`source-edition-annuler-${source.id}`} disabled={enregistrement} onClick={() => { setEdition(null); setErreurEdition(null); }}>
              {t('Annuler', 'Cancel')}
            </Bouton>
          </div>
        </div>
      )}

      {/*
        🔴 LES DEUX GESTES NE FONT PAS LA MÊME CHOSE, ET L'ÉCRAN NE LE DISAIT PAS (Julien, 2026-09-24 :
        « la différence entre désactiver et supprimer, je sais pas si ça vaut le coup de garder les 2 »).
        Ils se ressemblent parce que rien ne les distinguait à l'écran, pas parce qu'ils se valent :
        désactiver garde la ligne, son historique d'épreuves et les outils qui en dépendent, et fait échouer
        chaque appel avec une raison lisible ; supprimer efface, et la route REFUSE en 409 tant qu'un outil
        actif s'en sert. On garde donc les deux, et on dit lequel fait quoi.
        ⚠️ ET LE MOT « DÉSACTIVER » NE VEUT PAS DIRE LA MÊME CHOSE ICI QUE SUR UN OUTIL, ce qui est la vraie
        cause de la confusion : désactiver un OUTIL le retire de la vue du modèle, désactiver un CONNECTEUR
        laisse l'outil visible et fait échouer l'appel. La phrase ci-dessous nomme cet écart.
      */}
      <p className="text-xs text-ink-500" data-testid={`source-deux-gestes-${source.id}`}>
        {t(
          'Désactiver garde ce connecteur et les outils qui s’en servent : ils restent proposés à l’agent, mais chaque appel échoue en disant pourquoi. Supprimer l’efface, et c’est refusé tant qu’un outil actif l’utilise.',
          'Disabling keeps this connector and the tools that use it: they stay offered to the agent, but every call fails with a reason. Deleting removes it, and is refused while an active tool uses it.',
        )}
      </p>

      {/* 🔴 L'ÉPREUVE. Un jeton expiré ne produit aucune erreur applicative : l'agent dégraderait en silence
          au milieu d'une conversation. C'est le seul endroit où ça se voit avant qu'un contact ne le trouve. */}
      <div className="flex flex-wrap items-end gap-2 rounded-controle border border-ink-200 px-3 py-2">
        <label className="flex-1 text-xs text-ink-500">
          {t('Éprouver la connexion sur ce chemin', 'Test the connection on this path')}
          <input className={`${inputCls} mt-1`} data-testid={`source-chemin-${source.id}`} value={chemin} onChange={(e) => setChemin(e.target.value)} />
        </label>
        <Bouton variante="secondaire"
          data-testid={`source-eprouver-${source.id}`}
          disabled={occupe}
          onClick={() => onEprouver(chemin)}
        >
          {t('Éprouver', 'Test')}
        </Bouton>
        {/*
          🔴 CE QU'ELLE ÉPROUVE, DIT À L'ÉCRAN (Julien, 2026-09-24 : « à quoi sert Éprouver la connexion sur
          ce chemin, quand on choisit un système déjà branché ? »). La question était juste : l'écran offrait
          un bouton sans dire qu'il fait un VRAI appel avec le VRAI en-tête d'authentification, donc qu'il
          éprouve le SECRET et pas seulement l'adresse. Sans cette phrase, il passe pour une revalidation
          d'URL, c'est-à-dire pour rien sur un système déjà branché.
        */}
        <p className="w-full text-xs text-ink-500" data-testid={`source-epreuve-a-quoi-${source.id}`}>
          {t(
            'Un vrai appel, avec votre authentification : c’est le seul endroit où un jeton expiré se voit avant qu’un client ne le trouve, parce qu’un jeton mort ne produit aucune erreur ailleurs.',
            'A real call, with your authentication: this is the only place an expired token shows up before a customer finds it, because a dead token raises no error anywhere else.',
          )}
        </p>
        <p data-testid={`source-epreuve-${source.id}`} className="w-full text-xs text-ink-500">
          {epreuve ?? (source.lastError
            ? t(`Dernière erreur : ${source.lastError}`, `Last error: ${source.lastError}`)
            : source.lastOkAt
              ? t(`Dernière réussite : ${dateHeure(source.lastOkAt, locale)}`, `Last success: ${dateHeure(source.lastOkAt, locale)}`)
              : t('Jamais éprouvée', 'Never tested'))}
        </p>
      </div>

      {/*
        🔴 LE JETON SE REMPLACE, ET L'ÉCRAN LE DISAIT SI MAL QUE JULIEN A CRU QUE C'ÉTAIT IMPOSSIBLE
        (2026-09-24 : « il faut qu'on puisse vraiment le remplacer, le bouton est tout le temps grisé, c'est
        donc pas clair »). Le bouton n'a JAMAIS été bloqué : sa seule condition est que le champ ne soit pas
        vide, et il se dégrise à la première frappe. Le défaut était l'AFFORDANCE, pas la capacité.
        Trois choses le réparent, et aucune ne touche au mécanisme : le libellé dit quoi taper au lieu de
        décrire une sémantique de formulaire qui n'existe pas ici (« laisser vide = inchangé » décrivait un
        envoi global, alors qu'un bouton dédié ne part que quand on le clique) ; une phrase dit pourquoi le
        champ est vide, sinon le client croit avoir effacé son secret ; et le bouton grisé porte enfin la
        raison de l'être.
        ⚠️ LE CHAMP RESTE VIDE À CHAQUE OUVERTURE, ET CE N'EST PAS NÉGOCIABLE : un secret ne se relit pas, ni
        chez Meta ni chez nous. Le pré-remplir demanderait de le renvoyer au navigateur.
      */}
      {source.authKind !== 'none' && (
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex-1 text-xs text-ink-500">
              {source.authKind === 'bearer'
                ? t('Nouveau jeton', 'New token')
                : source.authKind === 'oauth_password'
                  ? t('Nouveau mot de passe', 'New password')
                  : source.authKind === 'oauth_client'
                    ? t('Nouveau secret client', 'New client secret')
                    : t(`Nouveau secret pour l’en-tête ${source.authHeaderName ?? ''}`, `New secret for header ${source.authHeaderName ?? ''}`)}
              <input
                type="password" autoComplete="off" className={`${inputCls} mt-1`}
                data-testid={TESTID_CSM.connecteurCle(source.id)}
                value={secret} onChange={(e) => setSecret(e.target.value)}
                // Entrée enregistre une PREMIÈRE clé (4.4 e) : on colle, on valide, sans chercher le bouton. Jamais une clé déjà
                // enregistrée (relecture de la 4.4 e) : un secret ne se relit pas, la remplacer se fait d'un clic sur « Remplacer ».
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !source.aAuthentification && !occupe && secret.trim() !== '') { onPatch({ authSecret: secret.trim() }); setSecret(''); }
                }}
                placeholder={source.aAuthentification ? '••••••••' : t('aucun secret enregistré', 'no secret stored')}
              />
            </label>
            <Bouton variante="secondaire"
              data-testid={TESTID_CSM.connecteurCleEnregistrer(source.id)}
              disabled={occupe || secret.trim() === ''}
              title={secret.trim() === ''
                ? t('Tapez le nouveau secret pour activer ce bouton.', 'Type the new secret to enable this button.')
                : undefined}
              onClick={() => { onPatch({ authSecret: secret.trim() }); setSecret(''); }}
            >
              {/* Rien à remplacer tant qu'aucune clé n'est enregistrée (4.4 e, Julien : « j'ai enregistré la clé » alors que
                  « Remplacer » n'avait pas été cliqué) : le bouton dit ce qu'il fait. */}
              {source.aAuthentification ? t('Remplacer', 'Replace') : t('Enregistrer la clé', 'Save the key')}
            </Bouton>
          </div>
          {/* 🔴 Où ce secret partira, sous les yeux de la personne qui le colle (B10, livraison 4a) : l'adresse d'un système
              déclaré depuis Claude n'a encore été vue par personne, et une consigne glissée dans une conversation pourrait
              l'avoir choisie. Un mot de passe ou un secret de client OAuth part vers l'adresse du jeton, une clé vers l'adresse
              de base. */}
          <p className="text-xs text-ink-700" data-testid={`source-secret-destination-${source.id}`}>
            {source.authKind === 'oauth_password'
              ? t(`Ce mot de passe sera envoyé à ${source.oauth?.tokenUrl ?? ''} pour obtenir le jeton.`, `This password will be sent to ${source.oauth?.tokenUrl ?? ''} to get the token.`)
              : source.authKind === 'oauth_client'
                ? t(`Ce secret sera envoyé à ${source.oauth?.tokenUrl ?? ''} pour obtenir le jeton.`, `This secret will be sent to ${source.oauth?.tokenUrl ?? ''} to get the token.`)
                : t(`Ce secret sera envoyé à ${source.baseUrl} avec chaque appel.`, `This secret will be sent to ${source.baseUrl} with each call.`)}
          </p>
          <p className="text-xs text-ink-500" data-testid={`source-secret-aide-${source.id}`}>
            {source.aAuthentification
              ? t('Ce champ part toujours vide : un secret ne se relit jamais, pas même par nous. Le vôtre est bien enregistré. Tapez le nouveau, puis « Remplacer ».',
                'This field always starts empty: a secret is never read back, not even by us. Yours is stored. Type the new one, then “Replace”.')
              : t('Aucun secret enregistré : collez-le, puis « Enregistrer la clé ».',
                'No secret stored yet: paste it, then “Save the key”.')}
          </p>
        </div>
      )}
    </div>
  );
}

function NouvelleSource({ busy, onCreer }: {
  busy: boolean;
  onCreer: (input: { label: string; baseUrl: string; authKind: AuthSource; authHeaderName?: string; oauth?: ConfigOAuth; authSecret?: string }) => void;
}) {
  const t = useT();
  const [label, setLabel] = useState('');
  const [baseUrl, setBaseUrl] = useState('https://');
  const [authKind, setAuthKind] = useState<AuthSource>('bearer');
  const [authHeaderName, setAuthHeaderName] = useState('x-api-key');
  const [authSecret, setAuthSecret] = useState('');
  const [oauth, setOauth] = useState<ConfigOAuth>({ tokenUrl: 'https://', clientId: '', username: '', scope: 'openid' });

  return (
    <div className={`${cardCls} flex flex-col gap-3`}>
      <p className="text-sm font-medium text-ink-900">{t('Brancher un système', 'Connect a system')}</p>
      <label className="text-xs text-ink-500">
        {t('Nom (pour vous)', 'Name (for you)')}
        <input className={`${inputCls} mt-1`} data-testid="source-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="ERP, CRM…" />
      </label>
      <label className="text-xs text-ink-500">
        {t('Adresse de base (HTTPS, publique)', 'Base address (HTTPS, public)')}
        <input className={`${inputCls} mt-1`} data-testid="source-url" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://api.mon-systeme.fr/v1" />
        <span className="mt-1 block text-xs text-ink-500">
          {t('Vos agents ne pourront jamais appeler ailleurs que sous cette adresse.', 'Your agents will never be able to call outside this address.')}
        </span>
      </label>
      <label className="text-xs text-ink-500">
        {t('Authentification', 'Authentication')}
        <select className={`${inputCls} mt-1`} data-testid="source-auth" value={authKind} onChange={(e) => {
          const suivant = e.target.value as AuthSource;
          setAuthKind(suivant);
          // Le scope `openid` est le défaut d'un Keycloak par mot de passe ; un client et son secret n'en a pas (Salesforce
          // en refuse un, Zoho exige le sien).
          if (suivant === 'oauth_client' && oauth.scope === 'openid') setOauth({ ...oauth, scope: '' });
        }}>
          <option value="bearer">{t('Jeton (Bearer)', 'Token (Bearer)')}</option>
          <option value="header">{t('En-tête nommé', 'Named header')}</option>
          <option value="oauth_password">{t('Identifiant et mot de passe (OAuth)', 'Username and password (OAuth)')}</option>
          <option value="oauth_client">{t('Client et secret (OAuth)', 'Client ID and secret (OAuth)')}</option>
          <option value="none">{t('Aucune', 'None')}</option>
        </select>
      </label>
      {authKind === 'header' && (
        <label className="text-xs text-ink-500">
          {t('Nom de l’en-tête', 'Header name')}
          <input className={`${inputCls} mt-1`} data-testid="source-entete" value={authHeaderName} onChange={(e) => setAuthHeaderName(e.target.value)} />
        </label>
      )}
      {estModeOAuth(authKind) && <ChampsOAuth mode={authKind} valeur={oauth} prefixe="source" onChange={setOauth} />}
      {authKind !== 'none' && (
        <label className="text-xs text-ink-500">
          {authKind === 'oauth_password' ? t('Mot de passe', 'Password')
            : authKind === 'oauth_client' ? t('Secret du client', 'Client secret') : t('Secret', 'Secret')}
          <input type="password" autoComplete="off" className={`${inputCls} mt-1`} data-testid="source-secret" value={authSecret} onChange={(e) => setAuthSecret(e.target.value)} />
          <span className="mt-1 block text-xs text-ink-500">
            {t('Chiffré chez nous, jamais réaffiché.', 'Encrypted on our side, never displayed again.')}
          </span>
        </label>
      )}
      <Bouton
        data-testid="source-creer"
        disabled={busy || label.trim() === '' || baseUrl.trim() === '' || (estModeOAuth(authKind) && !oauthComplet(oauth, authKind))}
        onClick={() => onCreer({
          label: label.trim(), baseUrl: baseUrl.trim(), authKind,
          ...(authKind === 'header' ? { authHeaderName: authHeaderName.trim() } : {}),
          // Le client et son secret n'ont pas d'identifiant : un reste tapé en mode mot de passe ne part pas.
          ...(estModeOAuth(authKind) ? { oauth: { ...oauthNettoye(oauth), ...(authKind === 'oauth_client' ? { username: '' } : {}) } } : {}),
          ...(authKind !== 'none' ? { authSecret: authSecret.trim() } : {}),
        })}
        className="self-start"
      >
        {t('Brancher', 'Connect')}
      </Bouton>
    </div>
  );
}
