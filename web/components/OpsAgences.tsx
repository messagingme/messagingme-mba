'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  lireAgencesOps, offreDeLaFormule, reglerAgenceOps, retirerMarqueOps, type AgenceOps, type ReglageAgence, type VersionMarque,
} from '@/lib/api/clients';
import { lireEspacesDuplicationOps, type EspaceDuplicationOps } from '@/lib/api/compte';
import { ApiError } from '@/lib/http';
import { useT } from '@/lib/i18n';
import { nomDeLOffre } from '@/lib/offre';
import { titreOption } from '@/lib/options-agence';
import { cardCls, inputCls } from '@/lib/ui';
import { Bouton } from '@/components/Bouton';
import { ApercuMarque } from '@/components/MarqueAgence';
import { MbaNotice } from '@/components/MbaNotice';
import { Squelette } from '@/components/Squelette';

/** Le plafond de clients en Free d'une agence neuve ; il se relève ici. */
const PLAFOND_FREE = 20;

/**
 * L'ONGLET « AGENCES » DE `/ops` (0367) : ouvrir une agence sur un espace existant, régler son nom et son plafond de clients
 * en Free, la suspendre (tous ses clients passent en Free) et la reprendre. Chaque écriture porte une note, que le serveur
 * signe de l'adresse de l'exploitant ; la note se vide après chaque geste. La marque qu'une agence publie (0377) s'y regarde et
 * s'y retire ; la suspendre l'empêche de la republier.
 */
export function OpsAgences({ jeton, onPerdue }: { jeton: string; onPerdue: () => void }) {
  const t = useT();
  const [agences, setAgences] = useState<AgenceOps[] | null>(null);
  const [domaine, setDomaine] = useState<string | null>(null);
  const [absente, setAbsente] = useState(false);
  const [espaces, setEspaces] = useState<EspaceDuplicationOps[]>([]);
  const [choisi, setChoisi] = useState('');
  const [erreur, setErreur] = useState<string | null>(null);
  const [avertissement, setAvertissement] = useState<string | null>(null);
  const [fait, setFait] = useState<string | null>(null);

  const echec = useCallback((e: unknown): void => {
    if (e instanceof ApiError && e.status === 401) { onPerdue(); return; }
    setErreur(e instanceof Error ? e.message : String(e));
  }, [onPerdue]);

  const charger = useCallback(async (): Promise<void> => {
    try {
      const r = await lireAgencesOps(jeton);
      if (Array.isArray(r?.agences)) { setAgences(r.agences); setDomaine(r.domaine ?? null); } else setAbsente(true);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setAbsente(true); else { setAgences((a) => a ?? []); echec(e); }
    }
  }, [jeton, echec]);
  useEffect(() => {
    void charger();
    lireEspacesDuplicationOps(jeton).then((r) => setEspaces(r.espaces ?? [])).catch(echec);
  }, [charger, jeton, echec]);

  /** Rend vrai si le réglage est passé. */
  const regler = async (tenantId: string, corps: ReglageAgence): Promise<boolean> => {
    setErreur(null); setFait(null); setAvertissement(null);
    try {
      const r = await reglerAgenceOps(jeton, tenantId, corps);
      setAvertissement(r.avertissement);
      setFait(t(`Agence « ${corps.nom} » enregistrée.`, `Agency “${corps.nom}” saved.`));
      await charger();
      return true;
    } catch (e) {
      echec(e);
      return false;
    }
  };

  /** Rend vrai si le geste sur la marque est passé. */
  const surMarque = async (geste: () => Promise<unknown>, dit: string): Promise<boolean> => {
    setErreur(null); setFait(null); setAvertissement(null);
    try {
      await geste();
      setFait(dit);
      await charger();
      return true;
    } catch (e) {
      echec(e);
      return false;
    }
  };

  if (absente) {
    return <p className="mt-6 text-sm text-ink-500" data-testid="ops-agences-absente">{t('Pas encore disponible : l’API n’est pas à jour.', 'Not available yet: the API is not up to date.')}</p>;
  }
  if (agences === null) return <Squelette forme="carte" className="mt-6" />;
  const prises = new Set(agences.map((a) => a.tenantId));
  const libres = espaces.filter((e) => !prises.has(e.id));
  const espace = libres.find((e) => e.id === choisi);

  return (
    <div className="mt-6 space-y-5" data-testid="ops-agences">
      {erreur && <MbaNotice kind="error" testid="ops-agences-erreur">{erreur}</MbaNotice>}
      {avertissement && <MbaNotice kind="warning" testid="ops-agences-avertissement">{avertissement}</MbaNotice>}
      {fait && <MbaNotice kind="success" testid="ops-agences-fait">{fait}</MbaNotice>}

      <section className={cardCls} data-testid="ops-agences-ouvrir">
        <h2 className="text-sm font-semibold text-ink-900">{t('Ouvrir une agence', 'Open an agency')}</h2>
        <p className="mt-1 text-sm text-ink-500">
          {t('L’espace choisi devient celui d’une agence. Il garde son offre, et n’a pas de carte à poser.', 'The chosen workspace becomes an agency’s. It keeps its plan, and has no card to save.')}
        </p>
        <label className="mt-3 block text-xs font-medium text-ink-500">
          {t('Espace de l’agence', 'Agency workspace')}
          <select value={choisi} onChange={(e) => setChoisi(e.target.value)} className={`${inputCls} mt-1`} data-testid="ops-agences-espace">
            <option value="">{t('Choisir un espace', 'Choose a workspace')}</option>
            {libres.map((e) => <option key={e.id} value={e.id}>{e.nom}{libres.some((x) => x.id !== e.id && x.nom === e.nom) ? ` (${e.id.slice(0, 8)})` : ''}</option>)}
          </select>
        </label>
        {espace && (
          <Reglage key={espace.id} nom={espace.nom} plafondFree={PLAFOND_FREE} bouton={t('Ouvrir l’agence', 'Open the agency')} testid="ops-agence-neuve"
            onValider={async (r) => { const ok = await regler(espace.id, { ...r, suspendue: false }); if (ok) setChoisi(''); return ok; }} />
        )}
      </section>

      {agences.length === 0 && <p className="text-sm text-ink-500" data-testid="ops-agences-vide">{t('Aucune agence pour l’instant.', 'No agency yet.')}</p>}
      {agences.map((a) => {
        const suspendue = a.suspendueLe !== null;
        return (
          <section key={a.id} className={cardCls} data-testid={`ops-agence-${a.tenantId}`}>
            <h2 className="text-sm font-semibold text-ink-900">
              {a.nom} <span className="font-normal text-ink-500">({a.espace})</span>
              {suspendue && <span className="ml-2 rounded-full bg-danger-50 px-2 py-0.5 text-xs font-medium text-danger-700">{t('Suspendue', 'Suspended')}</span>}
            </h2>
            {(a.options ?? []).length > 0 && <p className="mt-1 text-sm text-ink-700">{t('Options :', 'Options:')} {(a.options ?? []).map((o) => titreOption(o, t)).join(', ')}</p>}
            {a.abonnementVivant && (
              <p className="mt-1 text-sm text-alerte-700">{t('Un abonnement payé est encore vivant chez Stripe sur cet espace.', 'A paid subscription is still live at Stripe on this workspace.')}</p>
            )}
            {a.clients.length === 0
              ? <p className="mt-2 text-sm text-ink-500">{t('Aucun client.', 'No client.')}</p>
              : (
                <ul className="mt-2 divide-y divide-ink-100 text-sm">
                  {a.clients.map((c) => (
                    <li key={c.id} className="flex flex-wrap justify-between gap-2 py-1.5">
                      <span className="text-ink-900">{c.nom} <span className="font-mono text-xs text-ink-400">{c.code}</span></span>
                      <span className="text-ink-500">{nomDeLOffre(offreDeLaFormule(c.formule), t)}{c.numero?.numero ? `, ${c.numero.numero}` : ''}</span>
                    </li>
                  ))}
                </ul>
              )}
            <Reglage key={`${a.nom}|${a.plafondFree}|${String(suspendue)}`} nom={a.nom} plafondFree={a.plafondFree} bouton={t('Enregistrer', 'Save')} testid={`ops-agence-reglage-${a.tenantId}`}
              onValider={(r) => regler(a.tenantId, { ...r, suspendue })}
              second={{
                libelle: suspendue ? t('Reprendre', 'Resume') : t('Suspendre', 'Suspend'),
                onClick: (note) => regler(a.tenantId, { nom: a.nom, plafondFree: a.plafondFree, suspendue: !suspendue, note }),
              }} />
            {(a.marque?.proposee || a.marque?.validee) && (
              <MarqueEnLigne key={`${a.marque.proposee?.version ?? ''}|${a.marque.validee?.version ?? ''}`} proposee={a.marque.proposee} validee={a.marque.validee} domaine={domaine} testid={`ops-marque-${a.tenantId}`}
                onRetirer={(note) => surMarque(() => retirerMarqueOps(jeton, a.tenantId, note), t(`Marque de « ${a.nom} » retirée.`, `“${a.nom}” brand withdrawn.`))} />
            )}
          </section>
        );
      })}
    </div>
  );
}

function Reglage({ nom: nomInitial, plafondFree, bouton, testid, onValider, second }: {
  nom: string; plafondFree: number; bouton: string; testid: string;
  onValider: (r: Omit<ReglageAgence, 'suspendue'>) => Promise<boolean>;
  second?: { libelle: string; onClick: (note: string) => Promise<boolean> };
}) {
  const t = useT();
  const [nom, setNom] = useState(nomInitial);
  const [plafond, setPlafond] = useState(String(plafondFree));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  // Le minimum du serveur (`MIN_NOTE`, `src/http/ops.ts`).
  const noteOk = note.trim().length >= 3;
  const valide = nom.trim() !== '' && /^\d{1,5}$/.test(plafond) && noteOk;

  const jouer = async (geste: () => Promise<boolean>): Promise<void> => {
    setBusy(true);
    if (await geste()) setNote('');
    setBusy(false);
  };

  return (
    <form
      data-testid={testid}
      className="mt-4 flex flex-wrap items-end gap-3"
      onSubmit={(e: FormEvent) => { e.preventDefault(); if (valide && !busy) void jouer(() => onValider({ nom: nom.trim(), plafondFree: Number(plafond), note: note.trim() })); }}
    >
      <label className="min-w-[12rem] flex-1 text-xs font-medium text-ink-500">
        {t('Nom de l’agence', 'Agency name')}
        <input value={nom} onChange={(e) => setNom(e.target.value)} maxLength={100} className={`${inputCls} mt-1`} data-testid={`${testid}-nom`} />
      </label>
      <label className="w-32 text-xs font-medium text-ink-500">
        {t('Clients en Free, au plus', 'Clients on Free, at most')}
        <input value={plafond} onChange={(e) => setPlafond(e.target.value)} inputMode="numeric" className={`${inputCls} mt-1`} data-testid={`${testid}-plafond`} />
      </label>
      <label className="min-w-[12rem] flex-1 text-xs font-medium text-ink-500">
        {t('Note (obligatoire)', 'Note (required)')}
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} className={`${inputCls} mt-1`} data-testid={`${testid}-note`} />
      </label>
      <Bouton type="submit" disabled={!valide || busy} enCours={busy} data-testid={`${testid}-valider`}>{bouton}</Bouton>
      {second && (
        <Bouton type="button" variante="secondaire" disabled={!noteOk || busy} onClick={() => { void jouer(() => second.onClick(note.trim())); }} data-testid={`${testid}-suspendre`}>
          {second.libelle}
        </Bouton>
      )}
    </form>
  );
}

/** La marque en ligne, une saisie qui n'a pas pu y passer, et son retrait. */
function MarqueEnLigne({ proposee, validee, domaine, testid, onRetirer }: {
  proposee: VersionMarque | null; validee: VersionMarque | null; domaine: string | null; testid: string;
  onRetirer: (note: string) => Promise<boolean>;
}) {
  const t = useT();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const noteOk = note.trim().length >= 3;
  const attend = proposee !== null && proposee.version !== validee?.version;
  const retirer = async (): Promise<void> => {
    setBusy(true);
    if (await onRetirer(note.trim())) setNote('');
    setBusy(false);
  };
  const vue = (titre: string, m: VersionMarque) => (
    <div className="w-64 rounded-controle border border-ink-200 p-3">
      <p className="mb-3 text-xs font-medium text-ink-500">{titre}</p>
      <div className="text-center"><ApercuMarque nom={m.nom} logo={m.logo} couleur={m.couleur} accueil={m.accueil} bouton={t('Se connecter', 'Log in')} /></div>
      <p className="mt-3 break-words text-sm text-ink-900">{m.nom}</p>
      <p className="break-words text-xs text-ink-500">{m.sousDomaine}{domaine ? `.${domaine}` : ''}</p>
      <p className="break-words text-xs text-ink-500">{m.emailSupport}</p>
      {/* eslint-disable-next-line @next/next/no-img-element -- une data URL */}
      {m.icone && <img src={m.icone} alt={t('Icône', 'Icon')} className="mt-2 h-6 w-6 object-contain" />}
      {m.invitation && <p className="mt-2 whitespace-pre-line break-words text-xs text-ink-700">{m.invitation}</p>}
      {m.lienAide && <p className="mt-1 break-all text-xs text-ink-500">{m.lienAide}</p>}
    </div>
  );
  return (
    <div className="mt-5 border-t border-ink-100 pt-4" data-testid={testid}>
      <h3 className="text-sm font-semibold text-ink-900">{t('Marque', 'Brand')}</h3>
      <div className="mt-2 flex flex-wrap gap-3">
        {validee && vue(t('En ligne', 'Live'), validee)}
        {attend && vue(t('Pas en ligne', 'Not live'), proposee)}
      </div>
      {validee && (
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="min-w-[12rem] flex-1 text-xs font-medium text-ink-500">
            {t('Note (obligatoire)', 'Note (required)')}
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} className={`${inputCls} mt-1`} data-testid={`${testid}-note`} />
          </label>
          <Bouton type="button" variante="secondaire" disabled={!noteOk || busy} enCours={busy} onClick={() => { void retirer(); }} data-testid={`${testid}-retirer`}>
            {t('Retirer la marque', 'Withdraw the brand')}
          </Bouton>
        </div>
      )}
    </div>
  );
}
