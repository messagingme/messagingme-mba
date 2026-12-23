'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type { AdminUser } from '@/lib/api';
import {
  creerGroupe, listGroupes, modifierGroupe, poserMembreGroupe, retirerMembreGroupe, supprimerGroupe,
  NOM_GROUPE_MAX, POIDS_MAX, REGLES_GROUPE, type Groupe, type RegleGroupe,
} from '@/lib/api/groupes';
import { useT } from '@/lib/i18n';
import { inputCls } from '@/lib/ui';
import { routeInconnue } from '@/lib/canaux-services';
import { nomDeLOffre, offreQuiOuvre } from '@/lib/offre';
import { useOffre } from '@/lib/use-offre';
import { NON_ENREGISTRE } from '@/lib/api-csm';
import { TESTID_CSM } from '@/lib/partage/cibles-console';
import { Bouton, classesBouton } from './Bouton';
import { Icone } from './Icone';
import { useConfirmation } from './Confirmation';

type T = (fr: string, en?: string) => string;

/**
 * LA CARTE GROUPES DE COMPTE & ÉQUIPE (plan `docs/superpowers/plans/2026-12-02-groupes-affectation.md`, lot 2).
 *
 * Seuls les admins créent, suppriment et composent les groupes (demande de Julien, 2026-12-02), et cette page est la
 * leur. Un groupe reçoit les conversations qu'un scénario ou un membre lui envoie, et les répartit selon sa règle ; seuls
 * ses AGENTS en reçoivent automatiquement (décision du même jour), ses managers et ses admins le supervisent. D'où le
 * poids en face des seuls agents, et seulement pour la règle « au hasard ».
 *
 * 🔴 CHAQUE GROUPE A SES DEUX BOUTONS, « Modifier » et « Supprimer », et le détail est un BROUILLON qui ne part qu'à
 * « Enregistrer » (essai réel du 2026-12-03, Julien : on ne savait ni qu'on pouvait cliquer sur le nom, ni que chaque
 * geste était déjà enregistré). La carte dit ensuite ce qui a été enregistré.
 *
 * Fermée en Pro (tout membre y est administrateur, les rôles n'y jouent pas), avec le lien vers l'offre. Masquée si
 * l'API déployée ne connaît pas encore la route : la console est publiée au push, l'API à son déploiement.
 */
export function GroupesCard({ tenantId, membres }: { tenantId: string; membres: AdminUser[] }) {
  const t = useT();
  const confirmer = useConfirmation();
  const vue = useOffre(tenantId);
  const ouverte = vue ? vue.fonctions.has('groupes') : null;
  const [groupes, setGroupes] = useState<Groupe[] | null>(null);
  const [absente, setAbsente] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [fait, setFait] = useState<string | null>(null);
  const [nom, setNom] = useState('');
  const [enEdition, setEnEdition] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const charger = useCallback(async () => {
    try {
      setGroupes(await listGroupes(tenantId));
    } catch (err) {
      if (routeInconnue(err)) setAbsente(true);
      else setErreur(err instanceof Error ? err.message : t('Les groupes n’ont pas pu être lus.', 'Groups could not be read.'));
    }
  }, [tenantId, t]);

  useEffect(() => { if (ouverte) void charger(); }, [ouverte, charger]);

  /** Un geste, puis la liste relue : l'écran montre toujours ce que le serveur a gardé. Rend `true` s'il a réussi. */
  async function geste(f: () => Promise<unknown>): Promise<boolean> {
    setBusy(true); setErreur(null); setFait(null);
    try {
      await f();
      return true;
    } catch (err) {
      setErreur(err instanceof Error ? err.message : t('Action impossible.', 'Action failed.'));
      return false;
    } finally {
      setBusy(false);
      await charger();
    }
  }

  async function supprimer(g: Groupe): Promise<void> {
    const n = g.conversations;
    const ok = await confirmer({
      titre: t(`Supprimer le groupe « ${g.nom} » ?`, `Delete the group “${g.nom}”?`),
      message: n > 0
        ? t(`Ses ${n} conversation(s) reviennent dans les non affectées. Ses membres gardent celles qui leur sont confiées.`,
          `Its ${n} conversation(s) go back to unassigned. Its members keep the ones assigned to them.`)
        : t('Ses membres gardent les conversations qui leur sont confiées.', 'Its members keep the conversations assigned to them.'),
      confirmer: t('Supprimer', 'Delete'),
    });
    if (!ok) return;
    if (await geste(() => supprimerGroupe(tenantId, g.id))) {
      if (enEdition === g.id) setEnEdition(null);
      setFait(t(`Groupe « ${g.nom} » supprimé.`, `Group “${g.nom}” deleted.`));
    }
  }

  if (ouverte === null || absente) return null;

  const carte = 'rounded-carte border border-ink-200 bg-white p-5';
  if (!ouverte) {
    const offre = vue ? offreQuiOuvre(vue, 'groupes') : null;
    // Aucune offre ne l'ouvre : l'API déployée ne connaît pas encore la fonction (console publiée avant elle). Ne rien
    // dire plutôt que « ne fait pas partie de votre offre » à un espace Business (relecture du lot 2).
    if (offre === null) return null;
    return (
      <section className={carte} data-testid="carte-groupes-fermee">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-ink-900">
          <Icone nom="cadenas" className="text-ink-400" />{t('Groupes', 'Groups')}
        </h3>
        <p className="mt-1 text-sm text-ink-500">
          {t(`Réunir vos agents en groupes qui reçoivent et répartissent les conversations fait partie de l’offre ${nomDeLOffre(offre, t)}.`,
            `Gathering your agents into groups that receive and share out conversations is part of the ${nomDeLOffre(offre, t)} plan.`)}
        </p>
        <Link href="/offre" className={`${classesBouton('secondaire', 'petite')} mt-3`}>{t('Voir les offres', 'See the plans')}</Link>
      </section>
    );
  }

  // Les comptes qui peuvent entrer dans un groupe : les membres, pas les invitations en attente.
  const candidats = membres.filter((m) => !m.pending);

  return (
    <section className={carte} data-testid="carte-groupes">
      <h3 className="text-sm font-semibold text-ink-900">{t('Groupes', 'Groups')} ({groupes?.length ?? 0})</h3>
      <p className="mt-1 text-sm text-ink-500">
        {t('Un groupe reçoit les conversations qu’un scénario ou un membre lui envoie, et les répartit selon sa règle. Seuls ses agents en reçoivent automatiquement ; ses managers et ses admins le supervisent.',
          'A group receives the conversations a scenario or a member sends it, and shares them out by its rule. Only its agents receive them automatically; its managers and admins supervise it.')}
      </p>
      {erreur && <p className="mt-2 rounded-controle bg-danger-50 px-3 py-2 text-sm text-danger-700" data-testid="groupes-erreur">{erreur}</p>}
      {fait && <p className="mt-2 text-sm text-succes-700" data-testid="groupes-fait">{fait}</p>}

      <form
        className="mt-3 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const n = nom.trim();
          if (!n) return;
          void (async () => {
            if (await geste(() => creerGroupe(tenantId, n))) {
              setNom('');
              setFait(t(`Groupe « ${n} » créé : « Modifier » pour choisir sa règle et ses membres.`,
                `Group “${n}” created: “Edit” to choose its rule and members.`));
            }
          })();
        }}
      >
        <input
          data-testid="groupe-creer-nom"
          value={nom}
          onChange={(e) => setNom(e.target.value)}
          maxLength={NOM_GROUPE_MAX}
          placeholder={t('Nom du groupe (ex. Sinistres)', 'Group name (e.g. Claims)')}
          className={`${inputCls} max-w-xs`}
        />
        <Bouton type="submit" taille="petite" disabled={busy || nom.trim() === ''} data-testid="groupe-creer">{t('Créer un groupe', 'Create a group')}</Bouton>
      </form>

      <ul className="mt-4 divide-y divide-ink-100">
        {(groupes ?? []).map((g) => (
          <li key={g.id} data-testid={TESTID_CSM.groupe(g.id)} className="py-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 text-sm">
                <span className="font-medium text-ink-900">{g.nom}</span>
                <span className="ml-2 text-xs text-ink-500">
                  {libelleRegle(g.regle, t)} · {t(`${g.membres.length} membre(s)`, `${g.membres.length} member(s)`)}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Bouton
                  variante="secondaire" taille="petite" data-testid="groupe-modifier"
                  disabled={busy || enEdition === g.id}
                  onClick={() => { setFait(null); setErreur(null); setEnEdition(g.id); }}
                >
                  {t('Modifier', 'Edit')}
                </Bouton>
                <span className="inline-flex" data-testid={TESTID_CSM.groupeSupprimer(g.id)}>
                  <button
                    type="button"
                    onClick={() => { void supprimer(g); }}
                    disabled={busy}
                    data-testid="groupe-supprimer"
                    className="text-sm text-danger hover:text-danger-500 disabled:text-ink-400"
                  >
                    {t('Supprimer', 'Delete')}
                  </button>
                </span>
              </div>
            </div>
            {enEdition === g.id && (
              <EditionGroupe
                tenantId={tenantId} groupe={g} candidats={candidats} busy={busy} geste={geste}
                onFini={(message) => { setEnEdition(null); if (message) setFait(message); }}
              />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function libelleRegle(r: RegleGroupe, t: T): string {
  return r === 'hasard' ? t('Au hasard, selon le poids', 'At random, by weight')
    : r === 'tour_de_role' ? t('Chacun son tour', 'Each in turn')
      : t('Pas d’affectation', 'No assignment');
}

function aideRegle(r: RegleGroupe, t: T): string {
  return r === 'hasard' ? t('La conversation part aussitôt à un agent du groupe tiré au sort : un poids de 50 reçoit moitié moins qu’un poids de 100, 0 ne reçoit rien.',
    'The conversation goes straight to an agent of the group drawn at random: a weight of 50 gets half as many as 100, 0 gets none.')
    : r === 'tour_de_role' ? t('La conversation part aussitôt à l’agent qui attend la sienne depuis le plus longtemps.',
      'The conversation goes straight to the agent who has waited longest for theirs.')
      : t('La conversation reste au groupe : un manager la confie à l’un de ses agents.',
        'The conversation stays with the group: a manager hands it to one of its agents.');
}

/**
 * LE BROUILLON D'UN GROUPE : nom, règle, membres et poids changent à l'écran seulement ; « Enregistrer » envoie ce qui
 * diffère du groupe relu (le nom et la règle, puis les retraits, les entrées et les poids), « Annuler » oublie tout.
 */
function EditionGroupe({ tenantId, groupe, candidats, busy, geste, onFini }: {
  tenantId: string; groupe: Groupe; candidats: AdminUser[]; busy: boolean;
  geste: (f: () => Promise<unknown>) => Promise<boolean>; onFini: (message: string | null) => void;
}) {
  const t = useT();
  const [nom, setNom] = useState(groupe.nom);
  const [regle, setRegle] = useState<RegleGroupe>(groupe.regle);
  // Membre -> poids saisi (texte, validé à l'enregistrement).
  const [dedans, setDedans] = useState<Map<string, string>>(() => new Map(groupe.membres.map((m) => [m.userId, String(m.poids)])));
  const [refus, setRefus] = useState<string | null>(null);
  const avant = new Map(groupe.membres.map((m) => [m.userId, m.poids]));

  const nomPropre = nom.trim();
  const retraits = [...avant.keys()].filter((u) => !dedans.has(u));
  const entrees = [...dedans.keys()].filter((u) => !avant.has(u));
  const poidsLu = (u: string): number | null => {
    const p = Number(dedans.get(u));
    return Number.isInteger(p) && p >= 0 && p <= POIDS_MAX ? p : null;
  };
  // Le poids ne sert qu'au tirage au hasard, et seuls les agents reçoivent : on ne l'envoie que dans ce cas.
  const poidsCompte = (u: string): boolean => regle === 'hasard' && candidats.find((c) => c.id === u)?.role === 'agent';
  const poidsChanges = [...dedans.keys()].filter((u) => avant.has(u) && poidsCompte(u) && poidsLu(u) !== avant.get(u));
  const change = (nomPropre !== '' && nomPropre !== groupe.nom) || regle !== groupe.regle
    || retraits.length > 0 || entrees.length > 0 || poidsChanges.length > 0;

  async function enregistrer(): Promise<void> {
    setRefus(null);
    if (nomPropre === '') { setRefus(t('Le groupe a besoin d’un nom.', 'The group needs a name.')); return; }
    const invalide = [...dedans.keys()].find((u) => poidsCompte(u) && poidsLu(u) === null);
    if (invalide) { setRefus(t(`Un poids est un nombre entier de 0 à ${POIDS_MAX}.`, `A weight is a whole number from 0 to ${POIDS_MAX}.`)); return; }
    const ok = await geste(async () => {
      const patch: { nom?: string; regle?: RegleGroupe } = {};
      if (nomPropre !== groupe.nom) patch.nom = nomPropre;
      if (regle !== groupe.regle) patch.regle = regle;
      if (Object.keys(patch).length > 0) await modifierGroupe(tenantId, groupe.id, patch);
      for (const u of retraits) await retirerMembreGroupe(tenantId, groupe.id, u);
      for (const u of entrees) {
        const p = poidsCompte(u) ? poidsLu(u) : null;
        await poserMembreGroupe(tenantId, groupe.id, u, p !== null && p !== 100 ? p : undefined);
      }
      for (const u of poidsChanges) await poserMembreGroupe(tenantId, groupe.id, u, poidsLu(u)!);
    });
    if (ok) onFini(t(`Groupe « ${nomPropre} » enregistré.`, `Group “${nomPropre}” saved.`));
  }

  return (
    <div className="mt-3 space-y-4 rounded-controle bg-ink-50 p-3" data-testid="groupe-edition" {...(change ? { [NON_ENREGISTRE]: 'oui' } : {})}>
      <label className="block text-xs font-medium text-ink-700">
        {t('Nom', 'Name')}
        <input
          data-testid="groupe-nom"
          value={nom}
          onChange={(e) => setNom(e.target.value)}
          maxLength={NOM_GROUPE_MAX}
          className={`${inputCls} mt-1 max-w-xs`}
        />
      </label>

      <fieldset>
        <legend className="text-xs font-medium text-ink-700">{t('Règle d’affectation', 'Assignment rule')}</legend>
        <div className="mt-1 space-y-1">
          {REGLES_GROUPE.map((r) => (
            <label key={r} className="flex items-start gap-2 text-sm text-ink-900">
              <input
                type="radio"
                name={`regle-${groupe.id}`}
                data-testid={`groupe-regle-${r}`}
                checked={regle === r}
                onChange={() => setRegle(r)}
                className="mt-1 accent-brand-500"
              />
              <span>
                <span className="font-medium">{libelleRegle(r, t)}</span>
                <span className="block text-xs text-ink-500">{aideRegle(r, t)}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div>
        <p className="text-xs font-medium text-ink-700">{t('Membres', 'Members')}</p>
        <ul className="mt-1 space-y-1">
          {candidats.map((u) => {
            const present = dedans.has(u.id);
            const avecPoids = present && poidsCompte(u.id);
            return (
              <li key={u.id} className="flex flex-wrap items-center gap-3 text-sm" data-testid={`groupe-membre-${u.id}`}>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    role="switch"
                    checked={present}
                    onChange={(e) => {
                      const suivant = new Map(dedans);
                      if (e.target.checked) suivant.set(u.id, String(avant.get(u.id) ?? 100));
                      else suivant.delete(u.id);
                      setDedans(suivant);
                    }}
                    className="h-3.5 w-3.5 accent-brand-500"
                  />
                  <span className={u.disabled ? 'text-ink-400' : 'text-ink-900'}>{u.name || u.email}</span>
                </label>
                <span className="text-xs text-ink-500">
                  {u.role === 'admin' ? t('administrateur', 'administrator') : u.role === 'manager' ? t('manager', 'manager') : t('agent', 'agent')}
                  {u.disabled ? t(' · révoqué', ' · revoked') : ''}
                </span>
                {avecPoids && (
                  <label className="flex items-center gap-1 text-xs text-ink-700">
                    {t('Poids', 'Weight')}
                    <input
                      type="number"
                      min={0}
                      max={POIDS_MAX}
                      step={1}
                      data-testid={`groupe-poids-${u.id}`}
                      value={dedans.get(u.id) ?? ''}
                      onChange={(e) => setDedans(new Map(dedans).set(u.id, e.target.value))}
                      className={`${inputCls} w-20`}
                    />
                  </label>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      {refus && <p className="text-sm text-danger-700" data-testid="groupe-refus">{refus}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Bouton taille="petite" data-testid="groupe-enregistrer" disabled={busy || !change} enCours={busy} onClick={() => { void enregistrer(); }}>
          {t('Enregistrer', 'Save')}
        </Bouton>
        <Bouton variante="secondaire" taille="petite" data-testid="groupe-annuler" disabled={busy} onClick={() => onFini(null)}>
          {t('Annuler', 'Cancel')}
        </Bouton>
        {!change && <span className="text-xs text-ink-500">{t('Aucun changement à enregistrer.', 'No change to save.')}</span>}
      </div>
    </div>
  );
}
