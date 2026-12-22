import { z } from 'zod';
import { envoyer, lireCorps } from './appel-externe';

/**
 * L'ANNUAIRE PUBLIC DES ENTREPRISES (`recherche-entreprises.api.gouv.fr`, sans clé) : le nom et l'adresse du siège à partir du
 * SIREN, pour créer dans la comptabilité le client d'un premier devis.
 */
const ANNUAIRE = 'https://recherche-entreprises.api.gouv.fr/search';

export interface EntrepriseAnnuaire {
  siren: string;
  nom: string;
  adresse: string;
  codePostal: string;
  ville: string;
}

const champ = z.string().nullish();
const reponse = z.object({
  results: z.array(z.object({
    siren: z.string(), nom_raison_sociale: champ, nom_complet: champ,
    // Vide pour une entreprise qui a refusé d'être publiée.
    siege: z.object({
      complement_adresse: champ, numero_voie: champ, indice_repetition: champ, type_voie: champ, libelle_voie: champ, distribution_speciale: champ,
      code_postal: champ, libelle_commune: champ,
    }).nullish(),
  })),
});

const joindre = (morceaux: Array<string | null | undefined>, separateur: string) => morceaux.map((m) => m?.trim()).filter(Boolean).join(separateur);

/** `null` : SIREN inconnu, entreprise non publiée ou siège à l'étranger. Une panne de l'annuaire lève, elle ne dit pas « inconnu ». */
export async function lireEntreprise(siren: string, signal: AbortSignal, transport: typeof fetch = fetch): Promise<EntrepriseAnnuaire | null> {
  const geste = 'annuaire des entreprises';
  const r = await envoyer(geste, transport, `${ANNUAIRE}?q=${encodeURIComponent(siren)}&page=1&per_page=1`, { headers: { accept: 'application/json' }, signal });
  const trouvee = (await lireCorps(geste, r, reponse)).results[0];
  // Une recherche, pas une lecture par clé : seule l'entreprise demandée compte.
  if (!trouvee || trouvee.siren !== siren) return null;
  const s = trouvee.siege;
  const nom = joindre([trouvee.nom_raison_sociale ?? trouvee.nom_complet], '');
  const adresse = joindre([s?.complement_adresse, joindre([s?.numero_voie, s?.indice_repetition, s?.type_voie, s?.libelle_voie], ' '), s?.distribution_speciale], ', ');
  return nom && adresse && s?.code_postal && s.libelle_commune ? { siren, nom, adresse, codePostal: s.code_postal, ville: s.libelle_commune } : null;
}
