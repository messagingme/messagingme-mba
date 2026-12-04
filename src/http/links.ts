import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isSendableButtonUrl } from '../../web/lib/partage/button-url';
import { estClicAutomatique } from '../links/clic-automatique';
import { estJeton } from '../links/jeton-contact';
import { porteDesChamps, remplirChampsUrl } from '../links/champs-url';
import { CLE_PANIER_SHOPIFY } from '../../web/lib/partage/champs-url';
import type { DestinationLien, ResolutionJetonLien } from '../links/tracked-links.pg';
import { avecUtm } from '../links/utm';
import { journaliser } from '../lib/journal';
import { escapeHtml as echappe } from '../crm/render';
import type { TravauxEnVol } from '../lib/en-vol';

/**
 * Redirection publique des liens tracés : `GET /r/:code` -> 302 vers la destination, après avoir compté le clic.
 * Route non authentifiée (un destinataire WhatsApp l'ouvre), d'où trois règles :
 *  1. 🔴 `scopeTenant` est inutilisable (pas de `req.auth`) : l'espace vient du code lui-même, retrouvé en base.
 *  2. Surface d'open redirect : la destination, validée à l'écriture, est revalidée à la lecture.
 *  3. Jamais de 5xx pour un humain : Cloudflare remplacerait le corps par sa page d'erreur.
 */

export interface LiensDep {
  /** Destination d'un code, ou null si le code n'existe pas. */
  getByCode(code: string): Promise<DestinationLien | null>;
  /**
   * Enregistre le clic, au mieux : son échec ne doit jamais empêcher la redirection. `contactId` = qui a cliqué,
   * quand l'URL portait un jeton ; `null` sinon (les templates anciens ont une adresse figée chez Meta, sans jeton).
   */
  recordClick(code: string, tenantId: string, contactId?: string | null): Promise<void>;
  /**
   * Résout le jeton une seule fois pour attribuer le clic et, si besoin, remplir la destination.
   * L'espace vient du lien, jamais de l'URL. Une fiche masquée reste attribuable mais ne prête plus ses champs.
   * Sans champ dans l'URL, la lecture ne charge pas la fiche complète.
   */
  resoudreJeton(tenantId: string, jeton: string, avecChamps: boolean): Promise<ResolutionJetonLien | null>;
  /**
   * Le lien de reprise du dernier panier Shopify noté pour le numéro de ce contact, dans CET espace (2026-11-20, le
   * bouton « Reprendre mon panier », clé `{panier_shopify}`) ; null sans panier.
   */
  lienDuPanier(tenantId: string, contactId: string): Promise<string | null>;
}

export interface LinksRouteDeps {
  liens: LiensDep;
  /**
   * Remonte le clic comme signal, seulement quand on sait qui a cliqué (un clic anonyme n'a pas de fiche). Requise :
   * la redirection est le seul endroit où le clic se sait. Elle n'est pas attendue (contrairement à `recordClick`) :
   * lecture en base et enfilement s'ajouteraient au chemin de chaque lien ; sa panne se journalise.
   */
  signalerClic(tenantId: string, contactId: string, code: string): Promise<void>;
  /**
   * Fait repartir le parcours qui attend sur le bloc qui a envoye ce bouton, par sa sortie « A clique sur le lien »
   * (Julien, 2026-11-30). Requise : la redirection est, comme pour le signal, le seul endroit ou le clic se sait.
   * Pas attendue non plus (le contact est deja parti vers sa destination), mais SUIVIE : un arret de la copie doit
   * laisser le temps au message suivant de partir, sinon le contact clique et ne recoit jamais la suite.
   * Rend `true` si un parcours a repris, pour le journal ; sa panne se journalise et n'empeche rien.
   */
  reveillerSurClic(
    tenantId: string, contactId: string, code: string,
    cible: { templateName: string; langue: string; cardIndex: number | null; buttonIndex: number },
  ): Promise<boolean>;
  /**
   * Les travaux que la réponse laisse derrière elle (`src/lib/en-vol.ts`) : le signal du clic part APRÈS le 302, et
   * l'arrêt de la copie doit l'attendre avant de fermer la file où il s'enfile. Requis : oublié, un arrêt (réduction
   * de l'autoscaler) perdrait le clic attribué que l'outil du client attend, sans aucune trace.
   */
  enVol: Pick<TravauxEnVol, 'suivre'>;
  /**
   * L'adresse d'une page de réservation Calendly, marquée de la fiche de celui qui clique quand l'espace a branché
   * Calendly (`src/calendly/marque.ts`) ; toute autre adresse telle quelle. Requise : c'est le chemin des boutons de
   * modèle (`tests/calendly-marque-chemins.test.ts`).
   */
  marquerLienCalendly(tenantId: string, contactId: string, url: string): Promise<string>;
}

/** Un code est 12 caractères base32 minuscules. Tout le reste est refusé sans toucher la base. */
const CODE_RE = /^[0-9a-hjkmnp-tv-z]{12}$/;

/** Page d'erreur minimale : lisible par un humain qui vient de cliquer, sans rien révéler de l'espace. */
function pageErreur(titre: string, message: string): string {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8">`
    + `<meta name="viewport" content="width=device-width,initial-scale=1">`
    + `<title>${echappe(titre)}</title></head>`
    + `<body style="font-family:system-ui,sans-serif;margin:0;display:flex;min-height:100vh;align-items:center;justify-content:center;background:#f6f7f9;color:#2b3245">`
    + `<div style="max-width:28rem;padding:2rem;text-align:center">`
    + `<h1 style="font-size:1.1rem;margin:0 0 .5rem">${echappe(titre)}</h1>`
    + `<p style="margin:0;color:#6b7280;font-size:.9rem">${echappe(message)}</p>`
    + `</div></body></html>`;
}

/** La destination porte-t-elle la clé du panier Shopify (`{panier_shopify}`) ? */
const aLaClePanier = (destination: string): boolean => destination.includes(`{${CLE_PANIER_SHOPIFY}}`);

/**
 * Le lien de reprise, s'il se suit : https, envoyable, et NORMALISÉ (`new URL().href` encode ce qu'un en-tête HTTP ne
 * porte pas, un accent par exemple, qui ferait lever la réponse). La seule source est le webhook signé de la boutique de
 * cet espace : le marchand, qui peut déjà mener un bouton où il veut.
 */
function repriseSuivable(lien: string | null): string | null {
  if (lien === null) return null;
  const brut = lien.trim();
  if (!brut.startsWith('https://') || !isSendableButtonUrl(brut)) return null;
  try { return new URL(brut).href; } catch { return null; }
}

export function registerLinks(app: FastifyInstance, deps: LinksRouteDeps): void {
  /**
   * 🔴 Deux formes, et la première ne disparaîtra jamais : `/r/:code` circule dans des messages déjà livrés (URL
   * figée chez Meta), la retirer casserait ces liens sans recours ; leurs clics restent anonymes. `/r/:code/:jeton`
   * est la forme attribuée (templates récents, messages RCS). Un seul traitement : deux finiraient par diverger.
   */
  const traiter = async (req: FastifyRequest, reply: FastifyReply): Promise<unknown> => {
    const { code, jeton } = req.params as { code: string; jeton?: string };
    const normalise = typeof code === 'string' ? code.trim().toLowerCase() : '';

    // Forme du code vérifiée avant la base : un lien public reçoit robots et scans, pas de requête SQL par essai.
    if (!CODE_RE.test(normalise)) {
      return reply.code(404).type('text/html; charset=utf-8').send(pageErreur('Lien introuvable', "Ce lien n'existe pas ou n'est plus actif."));
    }

    const lien = await deps.liens.getByCode(normalise);
    if (!lien) {
      return reply.code(404).type('text/html; charset=utf-8').send(pageErreur('Lien introuvable', "Ce lien n'existe pas ou n'est plus actif."));
    }

    // Revalidation à la lecture : notre domaine ne sert pas de tremplin si une destination a été écrite avant un
    // durcissement de la règle, ou modifiée hors de la console.
    if (!isSendableButtonUrl(lien.destination)) {
      return reply.code(422).type('text/html; charset=utf-8').send(pageErreur('Lien invalide', "La destination de ce lien n'est pas une adresse valide."));
    }

    // Un robot ne compte pas, mais une destination à champs se remplit tout de même. Un clic humain vers une
    // destination à champs ne résout le jeton qu'une fois, pour les deux usages.
    const automatique = estClicAutomatique({
      userAgent: req.headers['user-agent'],
      referer: req.headers.referer,
      parametres: req.query as Record<string, unknown> | null,
    });
    const avecChamps = porteDesChamps(lien.destination);
    let resolution: ResolutionJetonLien | null = null;
    if (estJeton(jeton) && (!automatique || avecChamps)) {
      try {
        resolution = await deps.liens.resoudreJeton(lien.tenantId, jeton, avecChamps);
      } catch (err) {
        // Un échec de lecture des champs ne doit pas perdre l'attribution si une lecture légère fonctionne encore.
        // Le repli ne coûte une seconde requête que sur ce chemin d'erreur ; la redirection reste toujours un 302.
        if (avecChamps) {
          journaliser('error', 'champs_lien_non_lus', { err, code: normalise, tenantId: lien.tenantId });
          if (!automatique) {
            resolution = await deps.liens.resoudreJeton(lien.tenantId, jeton, false).catch(() => null);
          }
        }
      }
    }

    // Le clic est compté avant la redirection, sans la bloquer en cas d'échec. Meta clique chaque bouton URL
    // pendant la revue du template : ses clics automatiques ne sont jamais comptés.
    if (!automatique) {
      const contactId = resolution?.contactId ?? null;
      try {
        await deps.liens.recordClick(normalise, lien.tenantId, contactId);
      } catch (err) {
        journaliser('error', 'clic_non_enregistre', { err, code: normalise, tenantId: lien.tenantId });
      }
      if (contactId !== null) {
        const attribue = contactId;
        // Lancé, jamais attendu (voir `signalerClic`), mais suivi : l'arrêt de la copie l'attend. La fonction `async`
        // enveloppe aussi une levée synchrone du câblage : aucune promesse rejetée ne reste sans gestionnaire.
        void deps.enVol.suivre((async () => {
          try {
            await deps.signalerClic(lien.tenantId, attribue, normalise);
          } catch (err) {
            journaliser('error', 'signal_clic_non_emis', { err, code: normalise, tenantId: lien.tenantId });
          }
        })());
        /**
         * La sortie « A clique sur le lien » d'un bloc de scenario (2026-11-30). Un lien de message RCS n'a ni modele ni
         * rang de bouton : rien a reveiller, et `buttonIndex` nul le dit (jamais `0`, qui est un vrai rang).
         * Lance a part du signal : l'un part chez l'outil du client, l'autre fait avancer un parcours, et la panne de
         * l'un ne doit pas emporter l'autre.
         */
        const modele = lien.modele;
        const langue = lien.langue;
        const rang = lien.buttonIndex;
        if (modele !== null && langue !== null && rang !== null) {
          void deps.enVol.suivre((async () => {
            try {
              await deps.reveillerSurClic(lien.tenantId, attribue, normalise, {
                templateName: modele, langue, cardIndex: lien.cardIndex, buttonIndex: rang,
              });
            } catch (err) {
              journaliser('error', 'reveil_sur_clic_echoue', { err, code: normalise, tenantId: lien.tenantId });
            }
          })());
        }
      }
    }

    // Une destination à champs (`https://site.fr/commande/{numero_commande}`) se remplit avec la fiche de celui qui
    // clique, robot compris (le comptage seul dépend de `estClicAutomatique`). Sans champ : la destination telle
    // quelle, sans aucune lecture de plus. Jeton absent, `anon`, inconnu ou lecture en échec : les champs sont retirés.
    let location = lien.destination;
    // 🔴 « Reprendre mon panier » (2026-11-20) : la clé `{panier_shopify}` mène au panier de CELUI qui clique, lu dans
    // l'espace du lien. Seule une adresse https envoyable est suivie (le lien vient du webhook signé de la boutique, mais
    // rien d'autre ne sort d'ici) ; sinon, la destination sans la clé (la boutique), comme tout champ absent.
    const reprise = resolution !== null && aLaClePanier(lien.destination)
      ? await deps.liens.lienDuPanier(lien.tenantId, resolution.contactId).catch((err: unknown) => {
        journaliser('error', 'panier_lien_non_lu', { err, code: normalise, tenantId: lien.tenantId });
        return null;
      })
      : null;
    const suivable = repriseSuivable(reprise);
    if (suivable !== null) {
      location = suivable;
    } else if (avecChamps) {
      try {
        location = remplirChampsUrl(lien.destination, resolution?.champs ?? null);
      } catch (err) {
        // `encodeURIComponent` lève sur un demi-substitut isolé : jamais de 5xx ici, les champs sont retirés (sans
        // valeur, rien n'est encodé).
        journaliser('error', 'champs_lien_non_remplis', { err, code: normalise, tenantId: lien.tenantId });
        location = remplirChampsUrl(lien.destination, null);
      }
    }

    // Nos UTM, APRÈS les champs, pour un lien de modèle d'un espace qui a une boutique Shopify : Shopify les relit dans le
    // parcours de la commande, et c'est la preuve de la vente (plan 2026-10-28, tâche 6a). Jamais par-dessus ceux du marchand.
    if (lien.boutique && lien.modele) location = avecUtm(location, lien.modele);
    // L'intégration Calendly : la fiche de celui qui clique, sur une page de réservation, si l'espace a branché Calendly.
    // Une panne rend l'adresse telle quelle : le contact part quand même, sa réservation sera seulement ignorée.
    if (resolution !== null) {
      const avant = location;
      location = await deps.marquerLienCalendly(lien.tenantId, resolution.contactId, location).catch(() => avant);
    }

    // 302 et non 301 : un 301 est mis en cache par le navigateur, qui n'appellerait plus jamais notre route.
    // On perdrait tous les clics suivants de la même personne, et on ne pourrait plus changer la destination.
    // `no-store` compte double pour une destination à champs : l'adresse rendue est propre à celui qui clique.
    return reply.code(302).header('location', location).header('cache-control', 'no-store').send();
  };

  app.get('/r/:code', traiter);
  app.get('/r/:code/:jeton', traiter);
}
