import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { gardeEtendue, type Guard, type PreHandler } from '../auth/middleware';
import { makeJournal, type AuditSink } from '../audit/journal';
import { espaceVerifie } from './scope';
import { attesterWoo, couperWoo, demanderBranchement, etatWoo, type DepsGestionWoo, type IssueWoo } from '../woocommerce/gestion';
import { apresAttestationWoo, etatDesLignesWoo, reglerLigneWoo, type DepsLignesWoo } from '../woocommerce/lignes-gestion';
import { apercuRepriseWoo, etatRepriseWoo, lancerRepriseWoo, type DepsRepriseWoo } from '../woocommerce/reprise';
import { estAutomationWoo } from '../../web/lib/partage/woocommerce-messages';

/**
 * TOOLS > INTÉGRATIONS > WOOCOMMERCE (plan 2026-12-05, lot 1, tâche 5) : l'état, la demande de branchement, le
 * débranchement et l'attestation ; au lot 2, les lignes des deux automations (leur état dans la réponse, leur interrupteur).
 * Sous la garde admin (monté par le registre, classe `tenant`), l'espace lu par
 * `espaceVerifie`, chaque corps en Zod strict. Aucune réponse ne porte une clé ni un secret : `etatWoo` n'en lit aucun.
 */

export interface WooRouteDeps {
  gestion: DepsGestionWoo;
  /** Les lignes des automations (lot 2) : leurs magasins passés ENTIERS. */
  lignes: DepsLignesWoo;
  /** Le rattrapage des commandes passées (lot 3) : le MÊME câblage que le job du worker. */
  reprise: DepsRepriseWoo;
  audit: AuditSink;
}

export const corpsDemande = z.object({ adresse: z.string().max(400) }).strict();
export const corpsAttestation = z.object({ coche: z.boolean(), langue: z.enum(['fr', 'en']).optional() }).strict();
export const corpsLigne = z.object({ actif: z.boolean() }).strict();
export const corpsRattrapageWoo = z.object({}).strict();

const CIBLE = { kind: 'integration', id: 'woocommerce' };

export function registerWoo(app: FastifyInstance, deps: WooRouteDeps, garde: Guard, limiteCouteuse?: PreHandler): void {
  const opts = { preHandler: garde };
  // La demande sonde la boutique du marchand : sous le plafond des routes coûteuses, comme le branchement Shopify.
  const optsLourds = gardeEtendue(garde, limiteCouteuse);
  const journal = makeJournal(deps.audit);
  const repondre = <T>(reply: { code(n: number): { send(b: unknown): unknown } }, r: IssueWoo<T>) =>
    (r.ok ? reply.code(200).send(r.valeur) : reply.code(r.statut).send({ error: r.message }));

  app.get('/tenants/:tenantId/integrations/woocommerce', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const [etat, lignes] = await Promise.all([etatWoo(deps.gestion, tenant), etatDesLignesWoo(deps.lignes, tenant)]);
    return reply.code(200).send({ ...etat, lignes });
  });

  // L'interrupteur d'une automation (lot 2) : allumer exige l'attestation, et pas de numéro relié par QR code.
  app.put('/tenants/:tenantId/integrations/woocommerce/lignes/:evenement', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const evenement = (req.params as { evenement?: unknown }).evenement;
    if (!estAutomationWoo(evenement)) return reply.code(404).send({ error: 'automation inconnue : commande_payee ou commande_expediee.' });
    const corps = corpsLigne.safeParse(req.body ?? {});
    if (!corps.success) return reply.code(400).send({ error: 'actif : vrai pour allumer, faux pour éteindre.' });
    const r = await reglerLigneWoo(deps.lignes, tenant, evenement, corps.data.actif, req.auth?.userId ?? null);
    if (r.ok) await journal(tenant, req, 'integration.modifiee', CIBLE, { quoi: 'ligne', evenement, actif: corps.data.actif });
    return repondre(reply, r);
  });

  app.post('/tenants/:tenantId/integrations/woocommerce', optsLourds, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const corps = corpsDemande.safeParse(req.body ?? {});
    if (!corps.success) return reply.code(400).send({ error: 'adresse : l’adresse de la boutique est requise.' });
    const r = await demanderBranchement(deps.gestion, tenant, { adresse: corps.data.adresse }, req.auth?.userId ?? null, 'console');
    if (r.ok) await journal(tenant, req, 'integration.modifiee', CIBLE, { quoi: 'branchement_demande' });
    return repondre(reply, r);
  });

  app.delete('/tenants/:tenantId/integrations/woocommerce', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const r = await couperWoo(deps.gestion, tenant);
    if (r.ok) await journal(tenant, req, 'integration.debranchee', CIBLE, { quoi: 'boutique_debranchee' });
    return repondre(reply, r);
  });

  // LE RATTRAPAGE DES COMMANDES PASSÉES (lot 3) : l'aperçu lit la boutique sans rien écrire, le lancement inscrit la
  // reprise et enfile son job (202, le worker la fait), l'état se relit. Sous le plafond des routes coûteuses, comme Shopify.
  app.get('/tenants/:tenantId/integrations/woocommerce/commandes/apercu', optsLourds, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const r = await apercuRepriseWoo(deps.reprise, tenant);
    if (!r.ok) return reply.code(r.statut).send({ error: r.message });
    return reply.code(200).send(r.valeur);
  });

  app.post('/tenants/:tenantId/integrations/woocommerce/commandes/rattrapage', optsLourds, async (req, reply) => {
    const tenant = espaceVerifie(req);
    if (!corpsRattrapageWoo.safeParse(req.body ?? {}).success) return reply.code(400).send({ error: 'Le lancement ne prend aucun champ.' });
    const r = await lancerRepriseWoo(deps.reprise, tenant, req.auth?.userId ?? null);
    if (!r.ok) return reply.code(r.statut).send({ error: r.message });
    await journal(tenant, req, 'integration.modifiee', CIBLE, { quoi: 'rattrapage', reprise: r.valeur.id, depuis: r.valeur.fenetreDebut });
    return reply.code(202).send({ reprise: r.valeur });
  });

  app.get('/tenants/:tenantId/integrations/woocommerce/commandes/rattrapage', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    return reply.code(200).send({ reprise: await etatRepriseWoo(deps.reprise, tenant) });
  });

  app.post('/tenants/:tenantId/integrations/woocommerce/attestation', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const corps = corpsAttestation.safeParse(req.body ?? {});
    if (!corps.success) return reply.code(400).send({ error: 'coche : vrai pour attester, faux pour retirer l’attestation.' });
    const par = req.auth?.userId ?? null;
    const r = await attesterWoo(deps.gestion, tenant, { coche: corps.data.coche, langue: corps.data.langue ?? 'fr', origine: 'console' }, par);
    if (r.ok) {
      await apresAttestationWoo(deps.lignes, tenant, corps.data.coche, par);
      await journal(tenant, req, 'integration.modifiee', CIBLE, { quoi: 'attestation', coche: corps.data.coche });
    }
    return repondre(reply, r);
  });
}
