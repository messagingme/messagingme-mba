import type { FastifyInstance } from 'fastify';
import { sousDomaineDe } from '../agences/marque';
import { FICHIER_LOGO, type PgMarquesStore } from '../agences/marque.pg';

/**
 * LA MARQUE D'UNE ADRESSE D'AGENCE (0377), lue avant toute session par la page de connexion, et le logo qu'elle porte.
 * 🔴 Une marque validée ou `null`, sans dire laquelle des causes : une adresse inventée, une proposition en attente et une
 * agence suspendue se répondent pareil, sinon la route dirait quelles agences existent.
 */
export interface MarquePubliqueDeps {
  marques: Pick<PgMarquesStore, 'duSousDomaine' | 'duDomainePropre' | 'logo'>;
  /** Le domaine des adresses d'agence (`DOMAINE_AGENCES`), `''` : aucune adresse n'en est une. */
  domaineAgences: string;
  /** Cette origine est-elle le domaine propre d'une agence (`AdressesDesEspaces.estDomainePropre`) ? Le CORS la laisse alors entrer. */
  estDomainePropre(origine: string): Promise<boolean>;
}

export function registerMarquePublique(app: FastifyInstance, deps: MarquePubliqueDeps): void {
  app.get('/marque', async (req, reply) => {
    const { hote } = req.query as { hote?: unknown };
    const lu = typeof hote === 'string' && deps.domaineAgences !== '' ? hote.trim().toLowerCase() : '';
    const sousDomaine = sousDomaineDe(lu, deps.domaineAgences);
    const m = sousDomaine !== null ? await deps.marques.duSousDomaine(sousDomaine) : lu === '' ? null : await deps.marques.duDomainePropre(lu);
    // Ni l'agence ni son sous-domaine : la page n'en a pas besoin. Son domaine propre, si : `/brancher` y ramène.
    const publique = m && (({ agenceId: _a, sousDomaine: _s, ...reste }) => reste)(m);
    return reply.header('cache-control', 'public, max-age=60').code(200).send({ marque: publique });
  });

  app.get('/marque/logo/:fichier', async (req, reply) => {
    const code = FICHIER_LOGO.exec((req.params as { fichier: string }).fichier)?.[1];
    const logo = code === undefined ? null : await deps.marques.logo(code);
    if (logo === null) return reply.code(404).send({ error: 'introuvable' });
    // Un jour, pas un an : un logo retiré ne doit pas rester au bord de Cloudflare. Le type est celui lu dans ses octets, et
    // `nosniff` interdit d'en deviner un autre.
    return reply.header('cache-control', 'public, max-age=86400').header('x-content-type-options', 'nosniff')
      .header('cross-origin-resource-policy', 'cross-origin').type(logo.mime).send(logo.bytes);
  });
}
