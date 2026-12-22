import {
  FRAIS_DE_DEPLACEMENT, accorder, avecEntreprise, calculer, ecrireConditions, ecrireDureeSession, ecrireInclus, ecrirePeriode, ecrirePrix, nombre,
  type CasUsage, type LigneProposition, type PartieProposition, type ReglagesPage,
} from '../../web/lib/partage/proposition';

/**
 * CE QUE DIT LE DEVIS D'UNE PAGE DE PROPOSITION, avant de devenir une requête à la comptabilité (`pennylane.ts`).
 * 🔴 Les quantités, les prix et leur ordre viennent du calcul partagé, que la page du client affiche aussi : ici, seulement
 * des phrases. Un montant recalculé ici finirait par contredire ce que le client a sous les yeux.
 */
export interface LigneDevis {
  /** Le rang de sa section. */
  section: number;
  libelle: string;
  description: string;
  quantite: number;
  unite: string;
  prixUnitaireMicroEur: number;
}

export interface ContenuDevis {
  sujet: string;
  description: string;
  basDePage: string;
  /** `AAAA-MM-JJ`. */
  date: string;
  echeance: string;
  sections: Array<{ rang: number; titre: string; description: string }>;
  lignes: LigneDevis[];
}

const VALIDITE_JOURS = 30;
const PARTIES: readonly PartieProposition[] = ['miseEnPlace', 'licence', 'messages'];

const joindre = (morceaux: Array<string | false>, separateur: string) => morceaux.filter((m) => m !== false && m !== '').join(separateur);
const sansPoint = (texte: string) => texte.trim().replace(/\.$/, '');
const jourDeParis = (instant: Date) => instant.toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' });

export function contenuDuDevis(
  { nom, entreprise, reglages }: { nom: string; entreprise: string; reglages: ReglagesPage }, touche: unknown, maintenant: Date,
): ContenuDevis {
  const r = calculer(reglages, touche);
  const { hypotheses: h, licence: calculee } = r;
  const { miseEnPlace: setup, licence, messages } = reglages;
  const pour = (texte: string) => avecEntreprise(texte, entreprise).trim();
  const adresse = `https://app.messagingme.fr/devis/${nom}/`;
  const surLaMiseEnPlace = `par semaine sur ${accorder(r.semaines, 'semaine')} de mise en place, ${r.miseEnPlace ? ecrirePeriode(r.miseEnPlace) : ''}.`;
  const surLExploitation = `sur ${r.moisExploitation} mois d’exploitation`;
  const inclus = ecrireInclus(licence);
  /** « 5 utilisateurs retenus, dont 3 inclus dans la licence », et rien des inclus quand il n'y en a pas. */
  const dont = (n: number | null, un: string, plusieurs: string) => (n ? `, dont ${nombre(n, 2)} ${n >= 2 ? plusieurs : un} dans la licence` : '');

  const auPrixDeMeta = (prixMicroEur: number | null) => `Prix unitaire de Meta : ${nombre((prixMicroEur ?? 0) / 1e6, 6)}\u00a0€`;
  const provision = (detail: string, prixMicroEur: number | null) =>
    `Provision sur la base des hypothèses retenues : ${detail} ; ${surLExploitation}. ${auPrixDeMeta(prixMicroEur)} ; facturé au réel.`;
  const envois = (categorie: CasUsage['categorie']) => {
    const prix = categorie === 'marketing' ? messages.prixMarketingMicroEur : messages.prixUtilityMicroEur;
    const cas = reglages.cas.flatMap((c, i) => (c.categorie === categorie ? [{ c, x: r.cas[i]! }] : []));
    if (cas.length === 0) return `Aucun cas d’usage dans cette catégorie. ${auPrixDeMeta(prix)}.`;
    return provision(cas.map(({ c, x }) =>
      `${pour(c.nom)}, ${nombre(x.envoyes)} messages envoyés (${nombre(x.parMois)} par mois), dont ${nombre(x.delivres)} délivrés`).join(' ; '), prix);
  };

  const rediger = (l: LigneProposition): Pick<LigneDevis, 'libelle' | 'unite' | 'description'> => {
    switch (l.poste) {
      case 'accompagnement': return { libelle: 'Accompagnement à la mise en place', unite: 'jour', description: joindre([
        `${accorder(h.joursAccompagnement, 'jour')} d’accompagnement ${surLaMiseEnPlace}`,
        ...setup.cartes.map((c) => `${sansPoint(pour(c.titre))} : ${c.points.map((p) => sansPoint(pour(p))).join(' ; ')}.`),
      ], '\n') };
      case 'option': return {
        libelle: pour(setup.options.find((o) => o.id === l.optionId)?.nom ?? 'Option'), unite: 'jour',
        description: `${accorder(h.options[l.optionId ?? ''] ?? 0, 'jour')} ${surLaMiseEnPlace}`,
      };
      case 'formation': return { libelle: 'Formation des utilisateurs à la plateforme', unite: 'heure',
        description: `${accorder(h.sessionsFormation, 'session')} ${ecrireDureeSession(setup.formation?.heuresParSession ?? 0)}.` };
      case 'licence': return { libelle: 'Licence', unite: 'mois', description: joindre([
        `Pendant l’exploitation, ${ecrirePeriode(r.exploitation)}.`,
        inclus !== '' && `Par mois, avec ${inclus}${licence.conversationsIncluses ? ' ; une fois initiée, une conversation est illimitée' : ''}.`,
        calculee.jetonsParMoisMicroEur > 0 && `Inclut ${ecrirePrix(calculee.jetonsParMoisMicroEur)} de jetons IA par mois.`,
      ], ' ') };
      case 'utilisateurs': return { unite: 'mois',
        libelle: `Option ${accorder(calculee.utilisateursEnPlus, 'utilisateur')} supplémentaire${calculee.utilisateursEnPlus >= 2 ? 's' : ''}`,
        description: `${accorder(h.utilisateurs, 'utilisateur')} retenu${h.utilisateurs >= 2 ? 's' : ''}${dont(licence.utilisateursInclus, 'inclus', 'inclus')} : `
          + `${ecrirePrix(licence.prixUtilisateurMicroEur ?? 0)} par utilisateur en plus et par mois.` };
      case 'conversations': return { unite: 'mois',
        libelle: `Option ${nombre(calculee.tranches * (licence.tranche ?? 0))} conversations initiées supplémentaires`,
        description: `${nombre(calculee.conversationsParMois)} conversations initiées par mois sur la base des hypothèses retenues${dont(licence.conversationsIncluses, 'incluse', 'incluses')} : `
          + `${accorder(calculee.tranches, 'tranche')} de ${nombre(licence.tranche ?? 0)} entamée${calculee.tranches >= 2 ? 's' : ''}, `
          + `${ecrirePrix(licence.prixTrancheMicroEur ?? 0)} par tranche et par mois.` };
      case 'csm': return { unite: 'mois',
        libelle: `Option ${accorder(calculee.heuresCsmEnPlus, 'heure')} de CSM supplémentaire${calculee.heuresCsmEnPlus >= 2 ? 's' : ''} par mois`,
        description: `${accorder(h.heuresCsm, 'heure')} de CSM par mois${dont(licence.heuresCsmIncluses, 'incluse', 'incluses')} : `
          + `${ecrirePrix(licence.prixHeureCsmMicroEur ?? 0)} par heure en plus.` };
      case 'marketing': return { libelle: 'Messages marketing', unite: 'unité', description: envois('marketing') };
      case 'utility': return { libelle: 'Messages utility', unite: 'unité', description: envois('utility') };
      case 'service': return { libelle: 'Messages service', unite: 'unité', description: provision(
        `${nombre(r.service.messages)} messages échangés avec les contacts qui répondent, dont ${nombre(r.service.gratuits)} gratuits `
        + `(${nombre(messages.gratuitsParMois ?? 0)} par mois)`, messages.prixServiceMicroEur) };
    }
  };

  // Une partie sans aucune ligne (une mise en place réglée à zéro) n'a pas de section : Pennylane imprimerait son titre tout seul.
  const presentes = PARTIES.filter((p) => r.lignes.some((l) => l.partie === p));
  const rang = (p: PartieProposition) => presentes.indexOf(p) + 1;
  const titres: Record<PartieProposition, { titre: string; description: string }> = {
    miseEnPlace: { titre: 'Mise en place', description: '' },
    licence: { titre: 'Licence Messaging Me', description: '' },
    messages: { titre: 'Messages WhatsApp (provision)',
      description: `Provision sur la base des hypothèses retenues, détaillées sur ${adresse}. Les messages sont facturés au réel, au tarif de Meta en vigueur.` },
  };

  const temps = r.miseEnPlace ? ` : mise en place ${ecrirePeriode(r.miseEnPlace)}, exploitation ${ecrirePeriode(r.exploitation)}` : '';
  const echeance = new Date(maintenant.getTime() + VALIDITE_JOURS * 86_400_000);
  return {
    sujet: 'Proposition WhatsApp Messaging Me',
    description: `Projet de ${h.dureeTotale} mois, ${ecrirePeriode({ debut: h.debut, fin: r.exploitation.fin })}${temps}. `
      + `Le détail des hypothèses est consultable sur ${adresse}`,
    basDePage: `${ecrireConditions(r.echeances)}\n${FRAIS_DE_DEPLACEMENT}`,
    date: jourDeParis(maintenant),
    echeance: jourDeParis(echeance),
    sections: presentes.map((p) => ({ rang: rang(p), ...titres[p] })),
    // Pennylane refuse une quantité nulle : une ligne à zéro s'écrit « 1 × 0 € », et sa description garde le prix unitaire.
    lignes: r.lignes.map((l) => ({ section: rang(l.partie), ...rediger(l), quantite: l.quantite || 1, prixUnitaireMicroEur: l.quantite ? l.prixUnitaireMicroEur : 0 })),
  };
}
