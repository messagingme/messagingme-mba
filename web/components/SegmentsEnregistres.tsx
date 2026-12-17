'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useT } from '@/lib/i18n';
import { inputClsAuto } from '@/lib/ui';
import { Bouton } from '@/components/Bouton';
import { Modale } from '@/components/Modale';
import { useConfirmation } from '@/components/Confirmation';
import { filtersActive, type ContactFilters } from '@/lib/partage/contact-filters';
import { TESTID_CSM } from '@/lib/partage/cibles-console';
import {
  chargerSegmentsEnregistres, enregistrerSegment, messageRefus, modifierSegment, supprimerSegment, type SegmentEnregistreVue,
} from '@/lib/segments-enregistres';

/**
 * LES SEGMENTS ENREGISTRÉS, EN TÊTE DU PANNEAU DE FILTRES (spec du 2026-12-01). Le panneau est le même dans le mini CRM et
 * à l'audience d'une campagne : les deux reçoivent donc les segments.
 *
 * La liste sert de menu (elle revient à « appliquer un segment » : on peut réappliquer le même), le segment choisi se dit
 * à côté. Appliquer un segment REMPLACE les filtres posés par les siens ; on peut ensuite les ajuster sans toucher au segment, et
 * « Remplacer » réécrit le segment appliqué avec les filtres courants. 🔴 Un segment illisible (un de ses filtres n'existe
 * plus) reste listé, grisé, et ne s'applique pas : ses filtres seraient vides, donc tout l'espace.
 *
 * ⚠️ Libellé « Segments enregistrés », jamais « Segments » seul : le volet Shopify a ses « Segments Shopify ».
 * Caché quand la route ne répond pas (API plus ancienne, panne) : le reste du panneau marche sans lui.
 */
export function SegmentsEnregistres({ tenantId, filters, onApply, segmentDemande, onSegmentApplique }: {
  tenantId: string;
  filters: ContactFilters;
  /** Les filtres du segment choisi, qui remplacent ceux du panneau, et son nom. */
  onApply: (filtres: ContactFilters, nom: string) => void;
  /** Le segment que la page demande d'appliquer (`?segment=` des contacts, cartographie des campagnes), ou rien. */
  segmentDemande?: string | null;
  /** La demande est servie (appliquée, ou impossible) : la page ne la redemande plus. */
  onSegmentApplique?: () => void;
}) {
  const t = useT();
  const confirmer = useConfirmation();
  const [segments, setSegments] = useState<SegmentEnregistreVue[] | null>(null);
  const [appliqueId, setAppliqueId] = useState<string | null>(null);
  const [fenetre, setFenetre] = useState<'enregistrer' | 'renommer' | null>(null);
  const [nom, setNom] = useState('');
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);

  // Un rechargement qui échoue GARDE la liste d'avant : le bloc (et une fenêtre ouverte) ne disparaît pas sur un hoquet.
  // Seule la première lecture, sans liste, laisse le bloc caché.
  const recharger = useCallback(async () => {
    const lus = await chargerSegmentsEnregistres(tenantId);
    if (lus !== null) setSegments(lus);
  }, [tenantId]);
  useEffect(() => {
    let vivant = true;
    void chargerSegmentsEnregistres(tenantId).then((lus) => { if (vivant) setSegments(lus); });
    return () => { vivant = false; };
  }, [tenantId]);

  /**
   * Le segment que la page demande (cartographie des campagnes) : appliqué comme un choix dans la liste, dès qu'elle est
   * lue, puis rendu à la page. Absent de la liste (le CSM vient de le créer), elle se relit une fois avant de renoncer, et
   * l'absence ne se conclut que sur la liste RELUE : la page se redessine pendant la relecture, et l'effet avec elle.
   * Illisible, il ne s'applique pas, comme au choix.
   */
  const servie = useRef<string | null>(null);
  const relue = useRef<{ id: string; avant: SegmentEnregistreVue[] } | null>(null);
  useEffect(() => {
    if (!segmentDemande) { servie.current = null; return; }
    if (segments === null || servie.current === segmentDemande) return;
    const s = segments.find((x) => x.id === segmentDemande);
    if (s === undefined) {
      if (relue.current?.id !== segmentDemande) {
        relue.current = { id: segmentDemande, avant: segments };
        void recharger();
        return;
      }
      // La relecture n'est pas encore arrivée : la même liste qu'avant elle.
      if (relue.current.avant === segments) return;
    }
    servie.current = segmentDemande;
    if (s !== undefined && !s.illisible && s.filtres) {
      setAppliqueId(s.id);
      setErreur(null);
      onApply(s.filtres, s.nom);
    }
    onSegmentApplique?.();
  }, [segmentDemande, segments, recharger, onApply, onSegmentApplique]);

  if (segments === null) return null;
  const applique = segments.find((s) => s.id === appliqueId) ?? null;
  const filtresPoses = filtersActive(filters);

  const agir = async (geste: () => Promise<void>, defaut: string): Promise<boolean> => {
    setErreur(null);
    setEnCours(true);
    try {
      await geste();
      await recharger();
      return true;
    } catch (e) {
      setErreur(messageRefus(e, defaut));
      return false;
    } finally {
      setEnCours(false);
    }
  };

  const choisir = (id: string): void => {
    const s = segments.find((x) => x.id === id);
    if (!s || s.illisible || !s.filtres) return;
    setAppliqueId(s.id);
    setErreur(null);
    onApply(s.filtres, s.nom);
  };

  const valider = async (): Promise<void> => {
    const n = nom.trim();
    if (n === '' || enCours) return;
    if (fenetre === 'renommer' && !applique) return;
    const ok = fenetre === 'renommer' && applique
      ? await agir(() => modifierSegment(tenantId, applique.id, { nom: n }), t('Le segment n’a pas pu être renommé.', 'The segment could not be renamed.'))
      : await agir(() => enregistrerSegment(tenantId, n, filters), t('Le segment n’a pas pu être enregistré.', 'The segment could not be saved.'));
    if (ok) setFenetre(null);
  };

  const remplacer = async (): Promise<void> => {
    if (!applique) return;
    const oui = await confirmer({
      titre: t('Remplacer le segment', 'Replace the segment'),
      message: t(`« ${applique.nom} » prendra les filtres affichés maintenant.`, `“${applique.nom}” will take the filters shown now.`),
      confirmer: t('Remplacer', 'Replace'),
    });
    if (oui) await agir(() => modifierSegment(tenantId, applique.id, { filtres: filters }), t('Le segment n’a pas pu être remplacé.', 'The segment could not be replaced.'));
  };

  const supprimer = async (): Promise<void> => {
    if (!applique) return;
    const oui = await confirmer({
      titre: t('Supprimer le segment', 'Delete the segment'),
      message: t(`« ${applique.nom} » sera supprimé pour toute l’équipe. Les filtres affichés restent posés.`, `“${applique.nom}” will be deleted for the whole team. The filters shown stay in place.`),
      confirmer: t('Supprimer', 'Delete'),
    });
    if (oui && await agir(() => supprimerSegment(tenantId, applique.id), t('Le segment n’a pas pu être supprimé.', 'The segment could not be deleted.'))) setAppliqueId(null);
  };

  return (
    <div className="flex flex-col gap-1.5 border-b border-ink-100 pb-3" data-testid="segments-enregistres">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-[14rem] flex-col gap-1 text-xs text-ink-500">
          {t('Segments enregistrés', 'Saved segments')}
          <select
            value=''
            onChange={(e) => choisir(e.target.value)}
            disabled={segments.length === 0}
            className={`${inputClsAuto} bg-white`}
            data-testid="segments-enregistres-liste"
          >
            <option value="">{segments.length === 0 ? t('aucun pour l’instant', 'none yet') : t('appliquer un segment', 'apply a segment')}</option>
            {segments.map((s) => (
              <option key={s.id} value={s.id} disabled={s.illisible}>
                {s.illisible ? t(`${s.nom} (à refaire : un de ses filtres n’existe plus)`, `${s.nom} (to redo: one of its filters no longer exists)`) : s.nom}
              </option>
            ))}
          </select>
        </label>
        {filtresPoses && (
          <Bouton variante="secondaire" taille="petite" disabled={enCours} onClick={() => { setNom(''); setErreur(null); setFenetre('enregistrer'); }} data-testid="segment-enregistrer">
            {t('Enregistrer comme segment', 'Save as segment')}
          </Bouton>
        )}
        {/* Le segment appliqué et ses boutons, dans un cadre qui porte son identifiant : le CSM l'entoure après l'avoir
            enregistré ou réglé, et entoure son « Supprimer » quand la personne le lui demande (cartographie des campagnes). */}
        {applique && (
          <div className="flex flex-wrap items-end gap-2" data-testid={TESTID_CSM.segmentApplique(applique.id)}>
            <span className="self-center text-xs text-ink-500" data-testid="segment-choisi">
              {t('Choisi :', 'Chosen:')} <span className="font-medium text-ink-700">{applique.nom}</span>
            </span>
            {filtresPoses && (
              <Bouton variante="discret" taille="petite" disabled={enCours} onClick={() => void remplacer()} data-testid="segment-remplacer">
                {t('Remplacer', 'Replace')}
              </Bouton>
            )}
            <Bouton
              variante="discret" taille="petite" disabled={enCours}
              onClick={() => { setNom(applique.nom); setErreur(null); setFenetre('renommer'); }}
              data-testid={TESTID_CSM.segmentRenommer(applique.id)}
            >
              {t('Renommer', 'Rename')}
            </Bouton>
            <Bouton variante="discret" taille="petite" disabled={enCours} onClick={() => void supprimer()} data-testid={TESTID_CSM.segmentSupprimer(applique.id)}>
              {t('Supprimer', 'Delete')}
            </Bouton>
          </div>
        )}
      </div>
      {erreur && fenetre === null && <p className="text-xs text-danger-700" role="alert">{erreur}</p>}

      {fenetre && (
        <Modale
          titre={fenetre === 'renommer' ? t('Renommer le segment', 'Rename the segment') : t('Enregistrer comme segment', 'Save as segment')}
          taille="petite"
          onClose={() => setFenetre(null)}
          testId="segment-fenetre"
          pied={(
            <>
              <Bouton variante="secondaire" onClick={() => setFenetre(null)}>{t('Annuler', 'Cancel')}</Bouton>
              <Bouton enCours={enCours} disabled={enCours || nom.trim() === ''} onClick={() => void valider()} data-testid="segment-valider">
                {t('Enregistrer', 'Save')}
              </Bouton>
            </>
          )}
        >
          <label className="flex flex-col gap-1 text-sm text-ink-700">
            {t('Nom du segment', 'Segment name')}
            <input
              value={nom}
              onChange={(e) => setNom(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void valider(); }}
              maxLength={80}
              autoFocus
              className={inputClsAuto}
              placeholder={t('ex. Acheteurs en 06', 'e.g. Buyers in 06')}
              data-testid="segment-nom"
            />
          </label>
          {fenetre === 'enregistrer' && (
            <p className="mt-2 text-xs text-ink-500">
              {t('Le segment garde les filtres, pas la liste : appliqué plus tard, il retrouve aussi les nouveaux contacts qui y répondent.', 'The segment keeps the filters, not the list: applied later, it also finds new matching contacts.')}
            </p>
          )}
          {erreur && <p className="mt-2 text-xs text-danger-700" role="alert">{erreur}</p>}
        </Modale>
      )}
    </div>
  );
}
