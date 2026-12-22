import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { PlafondPartage } from '../auth/plafond-partage';
import { refuserTropDeRequetes } from '../auth/rate-limit';
import { empreinteTentative, verifierTentative } from '../auth/tentatives';
import { signAccesPage, verifyAccesPage } from '../auth/token';
import type { CompteurDebit } from '../db/debit';
import { reseauDuClient } from '../ops/tentatives';
import type { Propositions } from '../propositions/service';

/**
 * LA PAGE DE PROPOSITION D'UN CLIENT (`app.messagingme.fr/devis/<nom>`, plan `docs/superpowers/plans/2026-12-22-pages-devis.md`) :
 * l'ouvrir avec son mot de passe, puis la relire avec le jeton reçu. Appelée en JavaScript depuis la vitrine, seule origine que
 * le CORS laisse passer ici (`src/server.ts`).
 */
export interface PropositionsPubliquesDeps {
  propositions: Propositions;
  /** Le secret des jetons (`AUTH_SECRET`). */
  secret: string;
}

/** 🔴 Un seul refus, quelle qu'en soit la cause : une adresse devinée ne dit pas qu'une entreprise est notre prospect. */
const REFUS = 'Mot de passe incorrect, ou page inexistante.';

/**
 * Par réseau et par adresse tapée. Trente et non dix : le réseau d'une entreprise sort souvent par une seule adresse IP, et
 * quinze personnes d'une même réunion ouvrent la page ensemble, avec leurs fautes de frappe.
 */
const ESSAIS = { nom: 'proposition.ouvrir', max: 30, dureeMs: 15 * 60_000, siLaBaseEchoue: 'refuser' } as const;

const ouverture = z.strictObject({ motDePasse: z.string().max(200) });

export function registerPropositions(app: FastifyInstance, deps: PropositionsPubliquesDeps, debit: CompteurDebit): void {
  const essais = new PlafondPartage(debit, ESSAIS);
  const refuser = (reply: FastifyReply) => reply.code(401).header('cache-control', 'no-store').send({ error: REFUS });

  app.post<{ Params: { nom: string } }>('/propositions/:nom/ouvrir', { bodyLimit: 4096 }, async (req, reply) => {
    const lu = ouverture.safeParse(req.body);
    if (!lu.success) return reply.code(400).send({ error: 'un mot de passe est attendu' });
    const { nom } = req.params;
    // Compté avant de savoir si la page existe, et sur le nom TAPÉ : une adresse inconnue se ferme au même essai qu'une vraie.
    const essai = await verifierTentative(
      essais, empreinteTentative({ ip: reseauDuClient(req) }, nom.toLowerCase()), 'Trop d’essais. Réessayez dans quelques minutes.',
    );
    if (!essai.acceptee) {
      await refuserTropDeRequetes(reply, essai.attenteMs, essai.message);
      return reply;
    }
    const ouverte = await deps.propositions.ouvrir(nom, lu.data.motDePasse);
    if (!ouverte) return refuser(reply);
    const jeton = await signAccesPage(ouverte.acces, deps.secret);
    return reply.header('cache-control', 'no-store').send({ jeton, page: ouverte.page });
  });

  /** La page relit cette route chaque minute : elle ne compte pas comme un essai. */
  app.get<{ Params: { nom: string } }>('/propositions/:nom', async (req, reply) => {
    const jeton = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1];
    const acces = jeton ? await verifyAccesPage(jeton, deps.secret) : null;
    const page = acces && await deps.propositions.relire(req.params.nom, acces);
    return page ? reply.header('cache-control', 'no-store').send({ page }) : refuser(reply);
  });
}
