'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  lireReglesAffectation, poserReglesAffectation, VISIBILITES_AGENTS, VISIBILITES_MANAGERS,
  type ReglesAffectation as Regles, type VisibiliteAgents, type VisibiliteManagers,
} from '@/lib/api/groupes';
import { useT } from '@/lib/i18n';
import { routeInconnue } from '@/lib/canaux-services';
import { nomDeLOffre, offreQuiOuvre } from '@/lib/offre';
import { useOffre } from '@/lib/use-offre';
import { Bouton, classesBouton } from './Bouton';
import { Icone } from './Icone';
import { Toggle } from './Toggle';
import { TESTID_CSM } from '@/lib/partage/cibles-console';

type T = ReturnType<typeof useT>;

function libelleVueAgents(v: VisibiliteAgents, t: T): string {
  return v === 'siennes' ? t('Les siennes', 'Their own')
    : v === 'groupes' ? t('Les siennes et celles de ses groupes', 'Their own and their groups’')
      : v === 'collegues' ? t('Les siennes, celles de ses groupes et de ses collègues de groupe', 'Their own, their groups’ and their group colleagues’')
        : t('Toute l’entreprise', 'The whole company');
}

function aideVueAgents(v: VisibiliteAgents, t: T): string {
  return v === 'siennes' ? t('Les conversations qui lui sont affectées.', 'The conversations assigned to them.')
    : v === 'groupes' ? t('Plus celles qu’un de ses groupes garde sans les avoir confiées à quelqu’un.', 'Plus those one of their groups holds without handing them to anyone.')
      : v === 'collegues' ? t('Plus celles affectées aux membres de ses groupes.', 'Plus those assigned to the members of their groups.')
        : t('Toutes les conversations affectées, à qui que ce soit.', 'Every assigned conversation, whoever has it.');
}

function libelleVueManagers(v: VisibiliteManagers, t: T): string {
  return v === 'groupes' ? t('Celles de ses groupes, affectées ou non', 'Their groups’, assigned or not') : t('Toute l’entreprise', 'The whole company');
}

function aideVueManagers(v: VisibiliteManagers, t: T): string {
  return v === 'groupes'
    ? t('Les siennes, celles que ses groupes gardent et celles de ses collègues de groupe.', 'Their own, those their groups hold and those of their group colleagues.')
    : t('Toutes les conversations affectées, à qui que ce soit.', 'Every assigned conversation, whoever has it.');
}

/**
 * LES SIX RÈGLES DE L’ESPACE, PARAMÈTRES > GÉNÉRAL (plan `docs/superpowers/plans/2026-12-02-groupes-affectation.md`,
 * lots 3 et 4) : qui réaffecte (un agent ce qui lui est confié, un manager hors de ses groupes) et ce que voient agents et
 * managers. Elles n’ont de sens qu’avec les groupes : admins seulement, Business et Entreprise, comme la carte Groupes ;
 * fermée en Pro avec l’offre qui l’ouvre, absente si l’API déployée ne connaît pas encore la route. Le refus réel vient du
 * serveur (`src/http/groupes.ts`), les règles elles-mêmes de `src/inbox/assignment.ts`, et la visibilité se tient sur
 * chaque lecture de l’Inbox : l’écran ne fait que la régler.
 *
 * 🔴 UN BROUILLON ET « ENREGISTRER » (essai réel du 2026-12-03) : chaque choix enregistré à l'instant verrouillait la
 * section pendant l'envoi, et un clic fait à ce moment-là était perdu sans rien dire (« Toute l'entreprise » n'est jamais
 * parti). On règle tout, puis un seul envoi porte ce qui a changé, et la section dit qu'il est enregistré.
 */
export function ReglesAffectation({ tenantId }: { tenantId: string }) {
  const t = useT();
  const vue = useOffre(tenantId);
  const ouverte = vue ? vue.fonctions.has('groupes') : null;
  const [regles, setRegles] = useState<Regles | null>(null);
  // Ce que l'écran montre et que l'admin change ; `regles`, ce que le serveur a gardé.
  const [brouillon, setBrouillon] = useState<Regles | null>(null);
  const [absente, setAbsente] = useState(false);
  const [statut, setStatut] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  useEffect(() => {
    if (!ouverte) return;
    let vivant = true;
    lireReglesAffectation(tenantId)
      .then((r) => { if (vivant) { setRegles(r); setBrouillon(r); } })
      .catch((err) => {
        if (!vivant) return;
        if (routeInconnue(err)) setAbsente(true);
        else setStatut('error');
      });
    return () => { vivant = false; };
  }, [tenantId, ouverte]);

  const modifier = (patch: Partial<Regles>) => {
    if (brouillon === null) return;
    setBrouillon({ ...brouillon, ...patch });
    setStatut('idle');
  };
  /** Ce qui diffère de ce que le serveur a gardé : seul cela part. */
  const diff: Partial<Regles> = {};
  if (regles !== null && brouillon !== null) {
    for (const k of Object.keys(brouillon) as Array<keyof Regles>) {
      if (brouillon[k] !== regles[k]) (diff as Record<string, unknown>)[k] = brouillon[k];
    }
  }
  const change = Object.keys(diff).length > 0;
  const enregistrer = () => {
    if (Object.keys(diff).length === 0) return;
    setStatut('saving');
    poserReglesAffectation(tenantId, diff)
      .then((r) => { setRegles(r); setBrouillon(r); setStatut('saved'); })
      .catch(() => { setStatut('error'); });
  };

  if (ouverte === null || absente) return null;
  const carte = 'rounded-carte border border-ink-200 bg-white p-5';
  const titre = t('Affectation et visibilité', 'Assignment and visibility');
  if (!ouverte) {
    const offre = vue ? offreQuiOuvre(vue, 'groupes') : null;
    // Aucune offre ne l'ouvre : l'API déployée ne connaît pas encore la fonction. Ne rien dire plutôt qu'un faux refus.
    if (offre === null) return null;
    return (
      <section className={carte} data-testid="param-regles-affectation-fermee">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-ink-900">
          <Icone nom="cadenas" className="text-ink-400" />{titre}
        </h3>
        <p className="mt-1 text-sm text-ink-500">
          {t(`Régler qui peut confier une conversation à qui, et ce que voit chacun, groupe par groupe, fait partie de l’offre ${nomDeLOffre(offre, t)}.`,
            `Setting who can hand a conversation to whom, and what each person sees, group by group, is part of the ${nomDeLOffre(offre, t)} plan.`)}
        </p>
        <Link href="/offre" className={`${classesBouton('secondaire', 'petite')} mt-3`}>{t('Voir les offres', 'See the plans')}</Link>
      </section>
    );
  }

  const occupe = statut === 'saving';
  const libelle = occupe ? t('enregistrement…', 'saving…') : statut === 'error' ? t('erreur : rien n’a été enregistré', 'error: nothing was saved')
    : change ? t('modifications non enregistrées', 'unsaved changes') : statut === 'saved' ? t('enregistré', 'saved') : '';
  const ligne = (cle: 'agentsPeuventReaffecter' | 'managersHorsGroupes', testid: string, intitule: string, aide: string) => (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-sm font-medium text-ink-900">{intitule}</p>
        <p className="mt-0.5 text-sm text-ink-500">{aide}</p>
      </div>
      {brouillon !== null && (
        <Toggle testid={testid} checked={brouillon[cle]} onChange={() => modifier({ [cle]: !brouillon[cle] })} disabled={occupe} libelle={intitule} />
      )}
    </div>
  );
  const nonAffectees = (cle: 'visibiliteAgentsNonAffectees' | 'visibiliteManagersNonAffectees', testid: string, coche: boolean) => (
    <label className="mt-2 flex items-center gap-2 text-sm text-ink-900">
      <input type="checkbox" data-testid={testid} checked={coche} disabled={occupe}
        onChange={(e) => modifier({ [cle]: e.target.checked })} className="accent-brand-500" />
      {t('Et les conversations non affectées', 'And unassigned conversations')}
    </label>
  );
  // La visibilité ne se règle que si l'API la connaît (lot 4) : d'une API d'avant, la section garde ses deux interrupteurs.
  const visibilite = brouillon !== null && brouillon.visibiliteAgents !== undefined && brouillon.visibiliteManagers !== undefined
    ? { agents: brouillon.visibiliteAgents, managers: brouillon.visibiliteManagers }
    : null;

  return (
    <section className={carte} data-testid={TESTID_CSM.reglesAffectation}>
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-sm font-semibold text-ink-900">{titre}</h3>
        <span className={`text-xs ${statut === 'error' ? 'text-danger' : 'text-ink-500'}`}>{libelle}</span>
      </div>
      <div className="mt-3 space-y-4">
        {ligne('agentsPeuventReaffecter', 'param-agents-reaffectent-toggle',
          t('Un agent peut réaffecter une conversation qui lui est confiée', 'An agent can reassign a conversation assigned to them'),
          t('Aux membres et aux groupes de ses groupes, ou à toute l’équipe s’il n’est dans aucun groupe. Désactivé, seuls les managers et les admins réaffectent.',
            'To the members and groups of their groups, or to the whole team if they are in no group. Off, only managers and admins reassign.'))}
        {ligne('managersHorsGroupes', 'param-managers-hors-groupes-toggle',
          t('Un manager peut affecter hors de ses groupes', 'A manager can assign outside their groups'),
          t('Désactivé, un manager ne confie une conversation qu’aux membres et aux groupes de ses groupes (à toute l’équipe s’il n’est dans aucun groupe). Les admins affectent partout.',
            'Off, a manager only hands a conversation to the members and groups of their groups (to the whole team if they are in no group). Admins assign everywhere.'))}

        {visibilite !== null && brouillon !== null && (
          <>
            <fieldset data-testid="param-visibilite-agents">
              <legend className="text-sm font-medium text-ink-900">{t('Ce que voit un agent', 'What an agent sees')}</legend>
              <div className="mt-1 space-y-1">
                {VISIBILITES_AGENTS.map((v) => (
                  <label key={v} className="flex items-start gap-2 text-sm text-ink-900">
                    <input type="radio" name="visibilite-agents" data-testid={`param-visibilite-agents-${v}`}
                      checked={visibilite.agents === v} disabled={occupe}
                      onChange={() => modifier({ visibiliteAgents: v })} className="mt-1 accent-brand-500" />
                    <span>
                      <span className="font-medium">{libelleVueAgents(v, t)}</span>
                      <span className="block text-xs text-ink-500">{aideVueAgents(v, t)}</span>
                    </span>
                  </label>
                ))}
              </div>
              {nonAffectees('visibiliteAgentsNonAffectees', 'param-visibilite-agents-non-affectees', brouillon.visibiliteAgentsNonAffectees !== false)}
            </fieldset>

            <fieldset data-testid="param-visibilite-managers">
              <legend className="text-sm font-medium text-ink-900">{t('Ce que voit un manager', 'What a manager sees')}</legend>
              <div className="mt-1 space-y-1">
                {VISIBILITES_MANAGERS.map((v) => (
                  <label key={v} className="flex items-start gap-2 text-sm text-ink-900">
                    <input type="radio" name="visibilite-managers" data-testid={`param-visibilite-managers-${v}`}
                      checked={visibilite.managers === v} disabled={occupe}
                      onChange={() => modifier({ visibiliteManagers: v })} className="mt-1 accent-brand-500" />
                    <span>
                      <span className="font-medium">{libelleVueManagers(v, t)}</span>
                      <span className="block text-xs text-ink-500">{aideVueManagers(v, t)}</span>
                    </span>
                  </label>
                ))}
              </div>
              {nonAffectees('visibiliteManagersNonAffectees', 'param-visibilite-managers-non-affectees', brouillon.visibiliteManagersNonAffectees !== false)}
            </fieldset>

            <p className="text-xs text-ink-500">
              {t('Les admins voient et affectent toutes les conversations. Une conversation qu’un membre ne voit pas n’existe pas pour lui : ni dans sa liste, ni dans ses compteurs, ni par son adresse.',
                'Admins see and assign every conversation. A conversation a member cannot see does not exist for them: not in their list, not in their counters, not by its address.')}
            </p>
          </>
        )}
      </div>
      {brouillon !== null && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Bouton taille="petite" data-testid="param-regles-enregistrer" disabled={occupe || !change} enCours={occupe} onClick={enregistrer}>
            {t('Enregistrer', 'Save')}
          </Bouton>
          <Bouton variante="secondaire" taille="petite" data-testid="param-regles-annuler" disabled={occupe || !change}
            onClick={() => { setBrouillon(regles); setStatut('idle'); }}>
            {t('Annuler', 'Cancel')}
          </Bouton>
        </div>
      )}
    </section>
  );
}
