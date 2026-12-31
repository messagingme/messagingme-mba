'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useT } from '@/lib/i18n';
import { inputClsAuto } from '@/lib/ui';
import { lireQuiRepond, reglerQuiRepond } from '@/lib/api-agent';
import { cibleDisparue, confirmationQuitterMba, nomDeLaPlage, nomDuMode, type EtatRepondeur, type PlageAgent } from '@/lib/repondeur';
import { clicSurPlace } from '@/lib/ouvrir-sur-place';
import { Bouton } from '@/components/Bouton';
import { Toggle } from '@/components/Toggle';
import { useConfirmation } from '@/components/Confirmation';
import { ChoixPlageAgent } from '@/components/ChoixPlageAgent';

/**
 * LA LIGNE « AGENT IA SUR LES MESSAGES ENTRANTS » DES AUTOMATIONS SHOPIFY (Julien, 2026-12-31) : un interrupteur qui fait
 * répondre un agent IA aux messages que personne ne tient, à toute heure ou seulement quand l'espace est fermé.
 *
 * 🔴 CE N'EST PAS UNE AUTOMATION DE PLUS, c'est une VUE du réglage « Qui répond au client » de l'Accueil : elle le lit
 * (`GET .../repondeur`) et l'écrit (`PUT`), rien d'autre. Deux écrans, un réglage : changer l'un change l'autre à la
 * prochaine lecture, et ils ne peuvent pas se contredire. Allumée = le mode qui s'APPLIQUE est `agent` ; l'éteindre rend
 * les messages à l'équipe.
 *
 * Elle répond à qui écrit : ni l'attestation du consentement, ni la pause de la boutique ne la concernent.
 * Une lecture refusée ou illisible (un non-admin, une API d'avant RC6) : la ligne ne s'affiche pas.
 * `version` : l'écran hôte l'incrémente quand un agent vient d'être créé, pour relire les agents actifs.
 * `propose` : cet agent-là, montré d'abord dans le choix, jamais posé d'office.
 */
export function LigneAgentEntrants({ tenantId, version, propose, fenetreOuverte, onCreerAgent }: {
  tenantId: string;
  version: number;
  propose: string | null;
  /** La fenêtre « Votre agent IA » est ouverte sous cette ligne (l'écran hôte la rend). */
  fenetreOuverte: boolean;
  onCreerAgent: () => void;
}) {
  const t = useT();
  const confirmer = useConfirmation();
  const [etat, setEtat] = useState<EtatRepondeur | null>(null);
  /** Le choix ouvert par l'interrupteur, avant d'allumer. */
  const [choixOuvert, setChoixOuvert] = useState(false);
  const [agentId, setAgentId] = useState('');
  const [plage, setPlage] = useState<PlageAgent>('toujours');
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  /** Pose l'état lu et la saisie sur ce qu'il dit : l'agent proposé d'abord, sinon celui en vigueur, sinon le premier. */
  const appliquer = useCallback((e: EtatRepondeur | null) => {
    setEtat(e);
    if (e === null) return;
    const connu = (id: string | null): id is string => id !== null && e.agentsActifs.some((a) => a.id === id);
    setAgentId(connu(propose) ? propose : connu(e.agentId) ? e.agentId : (e.agentsActifs[0]?.id ?? ''));
    setPlage(e.agentPlage ?? 'toujours');
  }, [propose]);

  useEffect(() => {
    let vivant = true;
    lireQuiRepond(tenantId).then((e) => { if (vivant) appliquer(e); }).catch(() => { if (vivant) setEtat(null); });
    return () => { vivant = false; };
  }, [tenantId, version, appliquer]);

  if (etat === null) return null;

  const nom = t('Agent IA sur les messages entrants', 'AI agent on incoming messages');
  const allumee = etat.modeEffectif === 'agent';
  const sansAgent = etat.agentsActifs.length === 0;
  const sansModele = !etat.modeleDisponible;
  /** Un autre répondeur automatique est en place : allumer ici le remplace, après confirmation. */
  const autre = etat.modeEffectif === 'mba' || etat.modeEffectif === 'scenario' || etat.modeEffectif === 'application' ? etat.modeEffectif : null;
  const nomDeLAutre = autre === null ? '' : nomDuMode(autre, t);
  const agentEnVigueur = etat.agentsActifs.find((a) => a.id === etat.agentId)?.label ?? t('votre agent IA', 'your AI agent');
  const plageEnVigueur = nomDeLaPlage(etat.agentPlage ?? 'toujours', t);
  const modifiee = allumee && (agentId !== etat.agentId || (etat.agentPlage !== null && plage !== etat.agentPlage));
  const avertissement = cibleDisparue(etat, t);

  /** Écrit le réglage, puis RELIT : après une erreur aussi, la ligne dit ce qui est vraiment en vigueur. */
  async function regler(demande: Parameters<typeof reglerQuiRepond>[1]): Promise<void> {
    setEnCours(true);
    setErreur(null);
    try {
      await reglerQuiRepond(tenantId, demande);
      setChoixOuvert(false);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : t('Le réglage n’a pas pu être enregistré.', 'The setting could not be saved.'));
    }
    try {
      appliquer(await lireQuiRepond(tenantId));
    } catch {
      // La lecture a échoué : la ligne reste telle quelle, l'erreur du geste est déjà dite.
    } finally {
      setEnCours(false);
    }
  }

  async function allumer(): Promise<void> {
    if (agentId === '' || enCours) return;
    // L'agent de Meta cesse de répondre aux contacts qu'il tient (la question de l'Accueil) ; un scénario ou une
    // application cessent de recevoir les messages sans suite. 🔴 Sur le mode ÉCRIT, comme la carte de l'Accueil : un
    // mode « MBA » dont l'agent est éteint se lit « Équipe », mais le quitter vide quand même sa liste chez Meta.
    if (etat?.mode === 'mba' && !(await confirmer(confirmationQuitterMba(t)))) return;
    if ((autre === 'scenario' || autre === 'application') && !(await confirmer({
      titre: t('Changer qui répond au client', 'Change who answers the customer'),
      message: t(
        `${nomDeLAutre} répond aujourd’hui aux messages que personne ne tient. L’agent IA prendra sa place.`,
        `${nomDeLAutre} answers today the messages nobody handles. The AI agent will take its place.`,
      ),
      confirmer: t('Confirmer', 'Confirm'),
    }))) return;
    await regler({ mode: 'agent', agentId, ...(etat?.agentPlage !== null ? { plage } : {}) });
  }

  const basculer = (): void => {
    if (allumee) { void regler({ mode: 'equipe' }); return; }
    setErreur(null);
    setChoixOuvert((o) => !o);
  };

  const choix = (
    <div className="flex basis-full flex-col gap-3" data-testid="agent-entrants-choix">
      <label className="flex flex-wrap items-center gap-2 text-ink-500">
        {t('Agent IA', 'AI agent')}
        <select value={agentId} disabled={enCours} className={inputClsAuto} data-testid="agent-entrants-agent" onChange={(ev) => setAgentId(ev.target.value)}>
          {etat.agentsActifs.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
        </select>
      </label>
      {etat.agentPlage !== null && <ChoixPlageAgent tenantId={tenantId} plage={plage} onChange={setPlage} disabled={enCours} prefixe="agent-entrants" />}
      <div className="flex flex-wrap items-center gap-2">
        {allumee ? (
          <Bouton type="button" taille="petite" disabled={enCours || !modifiee || agentId === ''} data-testid="agent-entrants-enregistrer" onClick={() => void allumer()}>
            {t('Enregistrer', 'Save')}
          </Bouton>
        ) : (
          <>
            <Bouton type="button" taille="petite" disabled={enCours || agentId === ''} data-testid="agent-entrants-allumer" onClick={() => void allumer()}>
              {t('Allumer', 'Turn on')}
            </Bouton>
            <Bouton type="button" variante="secondaire" taille="petite" data-testid="agent-entrants-annuler" onClick={() => setChoixOuvert(false)}>{t('Annuler', 'Cancel')}</Bouton>
          </>
        )}
      </div>
    </div>
  );

  return (
    <li className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm" data-testid="automations-shopify-agent-entrants">
      <Toggle
        checked={allumee} onChange={basculer} disabled={enCours || (!allumee && (sansAgent || sansModele))}
        libelle={nom} testid="automations-shopify-interrupteur-agent-entrants"
      />
      <span className="font-medium text-ink-900">{nom}</span>
      <span className={allumee ? 'text-succes-700' : 'text-ink-500'} data-testid="agent-entrants-etat">
        {allumee
          ? t(`active : ${agentEnVigueur} répond ${plageEnVigueur}`, `active: ${agentEnVigueur} answers ${plageEnVigueur}`)
          : autre !== null
            ? t(`éteinte : ${nomDeLAutre} répond aujourd’hui à vos clients`, `off: ${nomDeLAutre} answers your customers today`)
            : t('éteinte : votre équipe répond', 'off: your team answers')}
      </span>
      <p className="basis-full text-xs text-ink-500">
        {t('Il répond à tout message que ni un scénario, ni un mot-clé, ni votre équipe ne tient. C’est le réglage de ',
          'It answers any message no scenario, keyword or team member is handling. It is the setting of ')}
        <Link href="/accueil" className="text-brand-600 hover:underline">{t('Accueil, « Qui répond au client »', 'Home, “Who answers the customer”')}</Link>
        {t(' : le changer ici le change là-bas.', ': changing it here changes it there.')}
      </p>
      {avertissement !== null && <p className="basis-full text-sm text-alerte-700" data-testid="agent-entrants-cible-disparue">{avertissement}</p>}
      {!allumee && sansModele && (
        <p className="basis-full text-ink-500" data-testid="agent-entrants-sans-modele">
          {t('Les agents IA ne peuvent pas répondre sur cette instance.', 'AI agents cannot answer on this instance.')}
        </p>
      )}
      {!sansModele && (
        <p className="basis-full text-ink-500" data-testid="agent-entrants-creer">
          {!allumee && sansAgent && t('Elle demande un agent IA actif. ', 'It needs an active AI agent. ')}
          <Link
            href="/agents" className="text-brand-600 hover:underline" data-testid="agent-entrants-creer-agent"
            aria-expanded={fenetreOuverte} onClick={(ev) => { if (clicSurPlace(ev)) onCreerAgent(); }}
          >
            {sansAgent ? t('Créer un agent IA', 'Create an AI agent') : t('Créer un autre agent IA', 'Create another AI agent')}
          </Link>
        </p>
      )}
      {(allumee || choixOuvert) && !sansAgent && choix}
      {erreur !== null && <p className="basis-full text-sm text-danger" data-testid="agent-entrants-erreur">{erreur}</p>}
    </li>
  );
}
