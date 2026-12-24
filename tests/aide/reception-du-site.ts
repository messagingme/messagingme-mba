import type { Pool } from 'pg';
import { depsConsentementDe } from '../../src/api/consentement';
import { creerDejaRecu } from '../../src/application/entrant.pg';
import { ecrivainDAccord, type AutomationRunnerDeps } from '../../src/automation/runner';
import { depsEntrantDuSite, traiterEntrantDuSite, type JobEntrantDuSite } from '../../src/chat-site/entrant';
import { config } from '../../src/config';
import { canalDuFil } from '../../src/crm/identity';
import { construireSocle } from '../../src/socle';
import { creerRangementParLesParcours } from '../../src/webhooks/rangement-par-le-parcours';
import { avanceDuParcours } from '../../src/webhooks/workflow-advance';
import { creerBoutonApresParcours } from '../../src/workflow/bouton-apres-parcours';
import { PgBoutonApresParcours } from '../../src/workflow/bouton-apres-parcours.pg';

/**
 * LA RÉCEPTION D'UN MESSAGE DU PANNEAU, montée sur une vraie base comme le worker la monte (`entrantsDuSite`, `src/worker.ts`) : le socle
 * de production, son exécuteur, ses automations. La file est la seule pièce fausse : ce qu'on y met se lit dans `enfiles`.
 *
 * ⚠️ Rien ne part chez Meta tant qu'on n'écrit qu'à des visiteurs : écrire à l'un d'eux, c'est écrire dans la base.
 */
export function receptionDuSite(pool: Pool) {
  const enfiles: { file: string; job: unknown }[] = [];
  const socle = construireSocle({
    pool, queue: { enqueue: async (file, job) => { enfiles.push({ file, job }); } },
    config: { ...config, DRY_RUN: 'false', ENCRYPTION_KEY: config.ENCRYPTION_KEY || 'a'.repeat(64) },
  });
  const { contactStore, inboxStore, automationStore, offres, fil, auditStore, workflowStore, nodeEventStore, flowStore } = socle;
  const { executor, lancements, runStore, buildEvalContext, etiquettes, ecrituresDeFiche } = socle.workflowRuntime;
  const runner: AutomationRunnerDeps = {
    contacts: contactStore, automations: automationStore, offres,
    maxFiresPerHour: config.AUTOMATION_MAX_FIRES_PER_HOUR, defaultCooldownSeconds: config.AUTOMATION_COOLDOWN_SECONDS,
    evalContext: buildEvalContext,
    startWorkflow: async (demande) => (await lancements.lancer(demande)) ?? false,
    ecrireAccord: ecrivainDAccord(contactStore, depsConsentementDe(contactStore, (t, acteur, action, cible, detail) => auditStore.record(t, acteur, action, cible, detail))),
    journaliserRefusDeDepart: (e) => socle.erreursLivraison.enregistrerRefusDeDepart(e),
  };
  const ancienBouton = new PgBoutonApresParcours(pool);
  const deps = depsEntrantDuSite(pool, {
    dejaRecu: creerDejaRecu(pool),
    espacesPleins: { refuses: (t, ids) => contactStore.inconnusRefuses(t, ids), prevenir: async (t) => { enfiles.push({ file: 'espace plein', job: t }); } },
    inbox: inboxStore,
    entrants: {
      upsertContact: (t, m) => contactStore.upsertFromInbound(t, m.waId, m.profileName),
      optOut: async () => { throw new Error('un visiteur du site ne se désabonne pas'); },
      detenteur: fil,
    },
    parcoursEnAttente: async (t, w) => (await runStore.findWaitingByWaId(t, w)) !== null,
    formulaires: {
      lookup: flowStore, writer: contactStore, audit: (t, acteur, action, cible, detail) => auditStore.record(t, acteur, action, cible, detail),
      parcours: creerRangementParLesParcours({
        trouverEnAttente: (t, w) => runStore.findWaitingByWaId(t, w),
        graphe: async (t, id) => (await workflowStore.getById(id, t))?.graph ?? null,
        ecrire: (t, w, cle, valeur) => ecrituresDeFiche.setField(t, w, cle, valeur),
      }),
    },
    avance: {
      advance: avanceDuParcours({
        trouverEnAttente: (t, w) => runStore.findWaitingByWaId(t, w),
        peutAgir: (t, w) => fil.peutAgir(t, w),
        avancer: (t, w, m, bouton, entrant) => executor.advance(t, w, m, bouton, canalDuFil(w), entrant),
        boutonApresParcours: creerBoutonApresParcours({
          contexteDuClic: (...a) => ancienBouton.contexteDuClic(...a),
          graphePublie: async (t, id) => (await workflowStore.getById(id, t))?.graph ?? null,
          lancer: (demande) => lancements.lancer(demande),
          mesurer: (e) => nodeEventStore.record(e),
          now: () => new Date(),
        }),
      }),
      journaliserEchec: (e) => socle.erreursLivraison.enregistrerEchecAvance(e),
    },
    remise: { remettre: fil.remettreSiPersonneNeSuit },
    etiquettes, runner,
  });
  return { socle, enfiles, recevoir: (job: JobEntrantDuSite): Promise<void> => traiterEntrantDuSite(job, deps) };
}
