'use client';

import { useCallback, useEffect, useState } from 'react';
import { detacherCompteOps, lireApercuCompteOps, lireComptesOps, rattacherCompteOps } from '@/lib/api/clients';
import { lireEspacesDuplicationOps, type EspaceDuplicationOps } from '@/lib/api/compte';
import { ApiError } from '@/lib/http';
import { useT } from '@/lib/i18n';
import { nomDeLOffre } from '@/lib/offre';
import type { ApercuDeRattachement, CompteLu, Jauge, OffreDuCompte, ReponseApercu } from '@/lib/partage/comptes';
import { cardCls, inputCls } from '@/lib/ui';
import { Bouton } from '@/components/Bouton';
import { MbaNotice } from '@/components/MbaNotice';
import { Squelette } from '@/components/Squelette';

// Le minimum du serveur (`MIN_NOTE`, `src/http/ops.ts`).
const noteSuffit = (note: string): boolean => note.trim().length >= 3;

/**
 * L'ONGLET « COMPTES » DE `/ops` (lot 2 des comptes, livraison C) : réunir deux espaces sous un compte (le premier numéro
 * garde sa formule, l'espace rattaché la prend), après avoir LU ce que le compte deviendrait, et détacher un numéro. Chaque
 * écriture porte une note, que le serveur signe de l'adresse de l'exploitant. L'aperçu se relit à chaque choix : il vient du
 * serveur, qui joue le rattachement sans le garder.
 */
export function OpsComptes({ jeton, onPerdue }: { jeton: string; onPerdue: () => void }) {
  const t = useT();
  const [comptes, setComptes] = useState<CompteLu[] | null>(null);
  const [absente, setAbsente] = useState(false);
  const [espaces, setEspaces] = useState<EspaceDuplicationOps[]>([]);
  const [premier, setPremier] = useState('');
  const [rattache, setRattache] = useState('');
  const [vu, setVu] = useState<ReponseApercu | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [fait, setFait] = useState<string | null>(null);

  const echec = useCallback((e: unknown): void => {
    if (e instanceof ApiError && e.status === 401) { onPerdue(); return; }
    setErreur(e instanceof Error ? e.message : String(e));
  }, [onPerdue]);

  const charger = useCallback(async (): Promise<void> => {
    try {
      const r = await lireComptesOps(jeton);
      if (Array.isArray(r?.comptes)) setComptes(r.comptes); else setAbsente(true);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setAbsente(true); else { setComptes((c) => c ?? []); echec(e); }
    }
  }, [jeton, echec]);
  useEffect(() => {
    void charger();
    lireEspacesDuplicationOps(jeton).then((r) => setEspaces(r.espaces ?? [])).catch(echec);
  }, [charger, jeton, echec]);

  // L'aperçu des deux espaces choisis. Une réponse arrivée après un autre choix est jetée.
  useEffect(() => {
    setVu(null);
    // Une note vaut pour UN couple d'espaces : elle ne suit pas un autre choix.
    setNote('');
    if (premier === '' || rattache === '' || premier === rattache) return;
    let vivant = true;
    lireApercuCompteOps(jeton, premier, rattache).then((r) => { if (vivant) setVu(r); }).catch((e) => { if (vivant) echec(e); });
    return () => { vivant = false; };
  }, [jeton, premier, rattache, echec]);

  const jouer = async (geste: () => Promise<unknown>, dit: string): Promise<boolean> => {
    setErreur(null); setFait(null); setBusy(true);
    try {
      await geste();
      setFait(dit);
      await charger();
      return true;
    } catch (e) {
      echec(e);
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (absente) {
    return <p className="mt-6 text-sm text-ink-500" data-testid="ops-comptes-absente">{t('Pas encore disponible : l’API n’est pas à jour.', 'Not available yet: the API is not up to date.')}</p>;
  }
  if (comptes === null) return <Squelette forme="carte" className="mt-6" />;
  const libelle = (e: EspaceDuplicationOps): string => `${e.nom}${espaces.some((x) => x.id !== e.id && x.nom === e.nom) ? ` (${e.id.slice(0, 8)})` : ''}`;
  const nomDe = (id: string): string => espaces.find((e) => e.id === id)?.nom ?? id;
  const apercu = vu !== null && vu.refus === null ? vu.apercu : null;

  return (
    <div className="mt-6 space-y-5" data-testid="ops-comptes">
      {erreur && <MbaNotice kind="error" testid="ops-comptes-erreur">{erreur}</MbaNotice>}
      {fait && <MbaNotice kind="success" testid="ops-comptes-fait">{fait}</MbaNotice>}

      <section className={cardCls} data-testid="ops-comptes-reunir">
        <h2 className="text-sm font-semibold text-ink-900">{t('Réunir deux espaces sous un compte', 'Bring two workspaces under one account')}</h2>
        <p className="mt-1 text-sm text-ink-500">
          {t('Le premier numéro garde sa formule. L’espace rattaché la prend, et les limites se partagent.', 'The first number keeps its plan. The attached workspace takes it, and the limits are shared.')}
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="block text-xs font-medium text-ink-500">
            {t('Le premier numéro (le compte)', 'The first number (the account)')}
            <select value={premier} onChange={(e) => setPremier(e.target.value)} disabled={busy} className={`${inputCls} mt-1`} data-testid="ops-comptes-premier">
              <option value="">{t('Choisir un espace', 'Choose a workspace')}</option>
              {espaces.filter((e) => e.id !== rattache).map((e) => <option key={e.id} value={e.id}>{libelle(e)}</option>)}
            </select>
          </label>
          <label className="block text-xs font-medium text-ink-500">
            {t('L’espace à rattacher', 'The workspace to attach')}
            <select value={rattache} onChange={(e) => setRattache(e.target.value)} disabled={busy} className={`${inputCls} mt-1`} data-testid="ops-comptes-rattache">
              <option value="">{t('Choisir un espace', 'Choose a workspace')}</option>
              {espaces.filter((e) => e.id !== premier).map((e) => <option key={e.id} value={e.id}>{libelle(e)}</option>)}
            </select>
          </label>
        </div>

        {vu !== null && vu.refus !== null && <div className="mt-4"><MbaNotice kind="error" testid="ops-comptes-refus">{t('Refusé :', 'Refused:')} {vu.message}</MbaNotice></div>}
        {apercu && (
          <>
            <Apercu a={apercu} />
            <form
              className="mt-4 flex flex-wrap items-end gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (!noteSuffit(note) || busy) return;
                void jouer(
                  () => rattacherCompteOps(jeton, premier, rattache, note.trim()),
                  t(`« ${nomDe(rattache)} » est rattaché au compte de « ${nomDe(premier)} ».`, `“${nomDe(rattache)}” is attached to the account of “${nomDe(premier)}”.`),
                ).then((ok) => { if (ok) { setNote(''); setRattache(''); } });
              }}
            >
              <label className="min-w-[12rem] flex-1 text-xs font-medium text-ink-500">
                {t('Note (obligatoire, signée de votre adresse)', 'Note (required, signed with your address)')}
                <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} className={`${inputCls} mt-1`} data-testid="ops-comptes-note" />
              </label>
              <Bouton type="submit" disabled={!noteSuffit(note) || busy} enCours={busy} data-testid="ops-comptes-rattacher">{t('Rattacher au compte', 'Attach to the account')}</Bouton>
            </form>
          </>
        )}
        <p className="mt-3 text-xs text-ink-500">
          {t(
            'Refusé d’office : abonnement ou essai en cours dans l’espace rattaché, formule posée dans /ops, agence ou client d’agence, espace déjà dans un compte.',
            'Always refused: a live subscription or trial in the attached workspace, a plan set in /ops, an agency or an agency’s client, a workspace already in an account.',
          )}
        </p>
      </section>

      <section className={cardCls} data-testid="ops-comptes-liste">
        <h2 className="text-sm font-semibold text-ink-900">{t('Les comptes à plusieurs numéros', 'Accounts with several numbers')}</h2>
        {comptes.length === 0 && <p className="mt-2 text-sm text-ink-500" data-testid="ops-comptes-vide">{t('Aucun compte à plusieurs numéros pour l’instant.', 'No account with several numbers yet.')}</p>}
        {comptes.map((c) => (
          <div key={c.principal.id} className="mt-4" data-testid={`ops-compte-${c.principal.id}`}>
            <p className="text-sm text-ink-500">
              {c.principal.nom} · {nomOffre(c.principal.offre, t)} · {c.numerosMax === null
                ? t(`${c.espaces.length} numéros`, `${c.espaces.length} numbers`)
                : t(`${c.espaces.length} numéros sur ${c.numerosMax}`, `${c.espaces.length} numbers out of ${c.numerosMax}`)}
            </p>
            <ul className="mt-1 divide-y divide-ink-100 text-sm">
              {c.espaces.map((e) => (
                <li key={e.id} className="py-2" data-testid={`ops-compte-numero-${e.id}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-ink-900">
                      {e.nom}
                      {e.ajouteLe && <span className="ml-2 text-xs text-ink-500">{t('ajouté le', 'added on')} {new Date(e.ajouteLe).toLocaleDateString()}</span>}
                    </span>
                    <span className="flex items-center gap-2">
                      {e.premier && <span className="rounded-full bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700">{t('Premier numéro', 'First number')}</span>}
                      {e.gele && <span className="rounded-full bg-danger-50 px-2 py-0.5 text-xs font-medium text-danger-700">{t('Gelé', 'Frozen')}</span>}
                    </span>
                  </div>
                  {!e.premier && (
                    <Detacher testid={`ops-compte-detacher-${e.id}`} busy={busy}
                      onDetacher={(n) => jouer(() => detacherCompteOps(jeton, c.principal.id, e.id, n), t(`« ${e.nom} » est détaché : il redevient un espace seul, en Free.`, `“${e.nom}” is detached: it is a single workspace again, on Free.`))} />
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
        <p className="mt-3 text-xs text-ink-500">
          {t(
            'Détacher demande aussi une note. L’espace redevient seul, en Free, avec ses contacts et ses conversations ; les accès venus du compte y sont désactivés.',
            'Detaching also needs a note. The workspace is single again, on Free, with its contacts and conversations; the accesses that came from the account are disabled there.',
          )}
        </p>
      </section>
    </div>
  );
}

const nomOffre = (o: OffreDuCompte, t: (fr: string, en: string) => string): string => nomDeLOffre(o === 'base' ? 'free' : o, t);

/** Ce que le compte deviendrait : trois compteurs, puis ce qui dépasse, ou rien. */
function Apercu({ a }: { a: ApercuDeRattachement }) {
  const t = useT();
  const au = (j: Jauge): number => (j.max === null ? 0 : Math.max(0, j.apres - j.max));
  const depasse: string[] = [];
  if (a.numeros.geles > 0) {
    depasse.push(a.numeros.geles === 1
      ? t('1 numéro serait gelé (le plus récent).', '1 number would be frozen (the most recent).')
      : t(`${a.numeros.geles} numéros seraient gelés (les plus récents).`, `${a.numeros.geles} numbers would be frozen (the most recent).`));
  }
  if (au(a.personnes) > 0) depasse.push(t(`${au(a.personnes)} personne(s) au-delà de la formule.`, `${au(a.personnes)} person(s) beyond the plan.`));
  if (au(a.contacts) > 0) {
    depasse.push(t(`${au(a.contacts)} contacts au-delà de la formule : les nouveaux contacts seraient refusés.`, `${au(a.contacts)} contacts beyond the plan: new contacts would be refused.`));
  }
  const tuile = (titre: string, j: Jauge, testid: string) => (
    <div className="rounded-controle bg-ink-50 p-3" data-testid={testid}>
      <p className="text-xs text-ink-500">{titre}</p>
      <p className="text-xl font-semibold text-ink-900">
        {j.apres} <span className="text-sm font-normal text-ink-500">{j.max === null ? t('sans limite', 'no limit') : t(`sur ${j.max}`, `out of ${j.max}`)}</span>
      </p>
    </div>
  );
  return (
    <div className="mt-4" data-testid="ops-comptes-apercu">
      <p className="text-sm font-semibold text-ink-900">
        {t('Ce que le compte deviendrait', 'What the account would become')} <span className="font-normal text-ink-500">({a.principal.nom}, {nomOffre(a.principal.offre, t)})</span>
      </p>
      <div className="mt-2 grid gap-3 sm:grid-cols-3">
        {tuile(t('Numéros', 'Numbers'), a.numeros, 'ops-comptes-numeros')}
        {tuile(t('Personnes', 'People'), a.personnes, 'ops-comptes-personnes')}
        {tuile(t('Contacts', 'Contacts'), a.contacts, 'ops-comptes-contacts')}
      </div>
      <div className="mt-3">
        {depasse.length === 0
          ? <MbaNotice kind="success" testid="ops-comptes-rien">{t('Rien ne dépasse la formule. Rien n’est effacé : l’équipe du premier numéro entre dans l’espace rattaché.', 'Nothing exceeds the plan. Nothing is erased: the team of the first number enters the attached workspace.')}</MbaNotice>
          : <MbaNotice kind="warning" testid="ops-comptes-depasse">{depasse.join(' ')} {t('Rien n’est effacé.', 'Nothing is erased.')}</MbaNotice>}
      </div>
    </div>
  );
}

/** « Détacher » : un clic ouvre la note, qui part avec le geste. */
function Detacher({ testid, busy, onDetacher }: { testid: string; busy: boolean; onDetacher: (note: string) => Promise<boolean> }) {
  const t = useT();
  const [ouvert, setOuvert] = useState(false);
  const [note, setNote] = useState('');
  if (!ouvert) {
    return <div className="mt-2 text-right"><Bouton type="button" variante="secondaire" onClick={() => setOuvert(true)} data-testid={testid}>{t('Détacher', 'Detach')}</Bouton></div>;
  }
  return (
    <div className="mt-2 flex flex-wrap items-end gap-3">
      <label className="min-w-[12rem] flex-1 text-xs font-medium text-ink-500">
        {t('Note (obligatoire)', 'Note (required)')}
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} className={`${inputCls} mt-1`} data-testid={`${testid}-note`} />
      </label>
      <Bouton type="button" variante="secondaire" disabled={!noteSuffit(note) || busy} enCours={busy} data-testid={`${testid}-confirmer`}
        onClick={() => { void onDetacher(note.trim()).then((ok) => { if (ok) { setNote(''); setOuvert(false); } }); }}>
        {t('Confirmer le détachement', 'Confirm the detachment')}
      </Bouton>
    </div>
  );
}
