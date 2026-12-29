import type { Pool } from 'pg';
import { depsConsentementDe } from '../../src/api/consentement';
import { creerDejaRecu } from '../../src/application/entrant.pg';
import { ecrivainDAccord, runAutomations, type AutomationRunnerDeps } from '../../src/automation/runner';
import { depsEntrantDuSite, traiterEntrantDuSite, type JobEntrantDuSite } from '../../src/chat-site/entrant';
import { config } from '../../src/config';
import { canalDuFil } from '../../src/crm/identity';
import { construireSocle } from '../../src/socle';
import { modeEffectif, standbyPourNous } from '../../src/repondeur/mode';
import type { EspacesPleins } from '../../src/webhooks/espace-plein';
import { handleWebhookJob } from '../../src/webhooks/handler';
import { creerRangementParLesParcours } from '../../src/webhooks/rangement-par-le-parcours';
import { PgEventStore } from '../../src/webhooks/store';
import { avanceDuParcours, type WorkflowAdvanceDeps } from '../../src/webhooks/workflow-advance';
import { creerBoutonApresParcours } from '../../src/workflow/bouton-apres-parcours';
import { PgBoutonApresParcours } from '../../src/workflow/bouton-apres-parcours.pg';
import { arriveeParWidget } from '../../src/widgets/arrivee';
import { aucunStop } from '../consentement';
import {
  aucuneArriveePub, aucuneCoupureCoexistence, aucunEchoCoexistence, aucunNumeroDelie, aucunRoutagePub, aucunSignalReponse,
} from '../webhook-fixtures';

/**
 * LA RÉCEPTION D'UN MESSAGE DU PANNEAU, montée sur une vraie base comme le worker la monte (`entrantsDuSite`, `src/worker.ts`) : le socle
 * de production, son exécuteur, ses automations. La file est la seule pièce fausse : ce qu'on y met se lit dans `enfiles`.
 *
 * `recevoirWhatsapp` prend un webhook de Meta par la réception de WhatsApp (`handleWebhookJob`), sur les mêmes pièces : le numéro qui le
 * reçoit doit exister en base, et l'appelant remplace le client d'envoi de `socle.metaFactory`.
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
  const espacesPleins: EspacesPleins = {
    // Aucun espace de ce banc n'est gelé : la porte d'un espace plein seule, comme le worker la compose (`creerRefusDesEntrants`).
    refuses: async (t, ids) => { const p = await contactStore.inconnusRefuses(t, ids); return p && { ...p, cause: 'plein' as const }; },
    prevenir: async (t) => { enfiles.push({ file: 'espace plein', job: t }); },
  };
  const avance: WorkflowAdvanceDeps = {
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
  };
  const deps = depsEntrantDuSite(pool, {
    dejaRecu: creerDejaRecu(pool),
    suivie: (t, v) => socle.suitesDuSite.suivie(t, v),
    espacesPleins,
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
    avance,
    remise: { remettre: fil.remettreSiPersonneNeSuit },
    etiquettes, runner,
  });
  const recevoirWhatsapp = (recu: unknown): Promise<void> => handleWebhookJob(recu, {
    store: new PgEventStore(pool), inbox: inboxStore, espacesPleins, detenteur: fil, workflowAdvance: avance,
    inboundContactUpsert: (t, m) => contactStore.upsertFromInbound(t, m.waId, m.profileName),
    listeALArrivee: {
      standbyPourNous: async (t) => standbyPourNous(modeEffectif(await socle.settingsStore.get(t))),
      presents: (t, waIds) => socle.listeDeLAgent.presents(t, waIds),
    },
    remiseMbaEntrant: { remettre: fil.remettreSiPersonneNeSuit },
    triggers: { run: (t, ev, opts) => runAutomations(t, ev, runner, opts) },
    inboundWidget: arriveeParWidget(pool, { etiquettes, runner }),
    suitesDuSite: {
      suites: socle.suitesDuSite, fil, runs: runStore,
      graphePublie: async (t, id) => (await workflowStore.getById(id, t))?.graph ?? null,
      lancer: (d) => lancements.lancer(d),
    },
    inboundOptOut: aucunStop, numerosDelies: aucunNumeroDelie, signalReponse: aucunSignalReponse, arriveesPub: aucuneArriveePub, routagePub: aucunRoutagePub,
    echosCoexistence: aucunEchoCoexistence, coupuresCoexistence: aucuneCoupureCoexistence,
  });
  return { socle, enfiles, recevoir: (job: JobEntrantDuSite): Promise<void> => traiterEntrantDuSite(job, deps), recevoirWhatsapp };
}
