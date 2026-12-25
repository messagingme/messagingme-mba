import { signLienNumero } from '../../src/auth/token';
import {
  creerAccompagnementConnexionNumeroMcp,
  type AccompagnementConnexionNumeroMcp,
  type DepsConnexionNumeroMcp,
} from '../../src/mcp/connexion-numero';
import type { EtatConnexion } from '../../src/otp/etat-connexion';

/**
 * Monte le vrai module de connexion avec des bords inertes. Les tests des outils MCP gardent ainsi la même forme de
 * câblage que la production, au lieu de recopier son ancienne liste de dépendances dans des objets littéraux.
 */
export function connexionNumeroPourTest(options: {
  secret: string;
  etat: () => Promise<EtatConnexion>;
}): AccompagnementConnexionNumeroMcp {
  return creerAccompagnementConnexionNumeroMcp({
    signerLien: (lien) => signLienNumero(lien, options.secret),
    etat: () => options.etat(),
    urlConsole: 'https://console.exemple.test',
    attendre: async () => {},
    maintenant: () => 1_000_000,
    numeroAide: async () => null,
    creditWhatsapp: {
      option: {
        offre: async () => 'pro',
        optionPrenable: async () => true,
        options: { enCours: async () => null },
        numeroAvecCarte: async () => false,
      },
      vue: {
        lignes: async () => [],
        numeros: async () => [],
      },
    },
  });
}
