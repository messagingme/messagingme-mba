// GÉNÉRÉ par `npm run vitrine:devis` depuis web/lib/partage/proposition.ts : ne pas modifier à la main.
export const BORNES = {
    dureeTotale: { min: 1, max: 24, decimales: 0 },
    miseEnPlace: { min: 0, max: 23, decimales: 0 },
    joursParSemaine: { min: 0, max: 5, decimales: 2 },
    sessionsFormation: { min: 0, max: 50, decimales: 0 },
    utilisateurs: { min: 0, max: 1000, decimales: 0 },
    heuresCsm: { min: 0, max: 200, decimales: 2 },
    volumeAnnuel: { min: 0, max: 5000000, decimales: 0 },
    taux: { min: 0, max: 100, decimales: 2 },
    echanges: { min: 0, max: 50, decimales: 2 },
    heuresParSession: { min: 0, max: 24, decimales: 2 },
    conversations: { min: 0, max: 5000000, decimales: 0 },
    gratuitsParMois: { min: 0, max: 1000000, decimales: 0 },
    prix: { min: 0, max: 100000, decimales: 2 },
    prixMessage: { min: 0, max: 10, decimales: 6 },
};
export const CARTE = { points: 12, caracteres: 600 };
const estObjet = (x) => typeof x === 'object' && x !== null && !Array.isArray(x);
const objet = (x) => (estObjet(x) ? x : {});
export const estMois = (x) => typeof x === 'string' && /^20\d\d-(0[1-9]|1[0-2])$/.test(x);
const arrondir = (n, decimales) => Math.round(n * 10 ** decimales) / 10 ** decimales;
const montant = (quantite, prixMicroEur) => Math.round(Math.round(quantite * 100) * prixMicroEur / 1000000) * 10000;
function borner(recue, depart, { min, max, decimales }) {
    const n = typeof recue === 'number' && Number.isFinite(recue) ? recue : depart ?? 0;
    return Math.max(min, Math.min(max, arrondir(n, decimales)));
}
export function accorderHypotheses(reglages, hypotheses) {
    const h = objet(hypotheses), options = objet(h.options), cas = objet(h.cas);
    const { calendrier, miseEnPlace, licence } = reglages;
    const dureeTotale = borner(h.dureeTotale, calendrier.dureeTotale, BORNES.dureeTotale);
    return {
        dureeTotale,
        miseEnPlace: Math.min(borner(h.miseEnPlace, calendrier.miseEnPlace, BORNES.miseEnPlace), dureeTotale - 1),
        debut: estMois(h.debut) ? h.debut : calendrier.debut,
        joursAccompagnement: borner(h.joursAccompagnement, miseEnPlace.joursParSemaine, BORNES.joursParSemaine),
        options: Object.fromEntries(miseEnPlace.options.map((o) => [o.id, borner(options[o.id], o.joursParSemaine, BORNES.joursParSemaine)])),
        sessionsFormation: miseEnPlace.formation ? borner(h.sessionsFormation, miseEnPlace.formation.sessions, BORNES.sessionsFormation) : 0,
        utilisateurs: borner(h.utilisateurs, licence.utilisateursInclus, { ...BORNES.utilisateurs, min: licence.utilisateursInclus ?? 0 }),
        heuresCsm: borner(h.heuresCsm, licence.heuresCsmIncluses, { ...BORNES.heuresCsm, min: licence.heuresCsmIncluses ?? 0 }),
        cas: Object.fromEntries(reglages.cas.map((c) => {
            const recu = objet(cas[c.id]);
            return [c.id, {
                    volumeAnnuel: borner(recu.volumeAnnuel, c.volumeAnnuel, BORNES.volumeAnnuel),
                    delivrance: borner(recu.delivrance, c.delivrance, BORNES.taux),
                    reponse: borner(recu.reponse, c.reponse, BORNES.taux),
                    echanges: borner(recu.echanges, c.echanges, BORNES.echanges),
                }];
        })),
    };
}
export const hypothesesDeDepart = (reglages) => accorderHypotheses(reglages, null);
export function ecartsAuDepart(reglages, hypotheses) {
    const ecarts = (depart, valeurs) => {
        const d = objet(depart);
        return Object.fromEntries(Object.entries(valeurs).flatMap(([cle, valeur]) => {
            if (!estObjet(valeur))
                return valeur === d[cle] ? [] : [[cle, valeur]];
            const dedans = ecarts(objet(d[cle]), valeur);
            return Object.keys(dedans).length > 0 ? [[cle, dedans]] : [];
        }));
    };
    return ecarts(hypothesesDeDepart(reglages), accorderHypotheses(reglages, hypotheses));
}
export function moisPlus(mois, n) {
    const rang = Number(mois.slice(0, 4)) * 12 + Number(mois.slice(5)) - 1 + n;
    return `${Math.floor(rang / 12)}-${String((rang % 12) + 1).padStart(2, '0')}`;
}
function echeances(dureeTotale) {
    const fin = `à la fin du projet (${dureeTotale} mois)`;
    if (dureeTotale <= 3)
        return [{ part: 30, quand: 'à la signature' }, { part: 70, quand: fin }];
    return [{ part: 30, quand: 'à la signature' }, { part: 40, quand: 'à 3 mois' }, { part: 30, quand: dureeTotale <= 6 ? fin : 'à 6 mois' }];
}
export function calculer(reglages, touche) {
    const h = accorderHypotheses(reglages, touche);
    const { miseEnPlace: setup, licence: l, messages: m } = reglages;
    const exploitation = h.dureeTotale - h.miseEnPlace;
    const debutExploitation = moisPlus(h.debut, h.miseEnPlace);
    const lignes = [];
    const ajouter = (partie, poste, quantite, prix, optionId) => {
        const prixUnitaireMicroEur = prix ?? 0;
        lignes.push({ partie, poste, ...(optionId ? { optionId } : {}), quantite, prixUnitaireMicroEur, montantMicroEur: montant(quantite, prixUnitaireMicroEur) });
    };
    const semaines = Math.round(h.miseEnPlace * 52 / 12);
    const jours = (parSemaine) => arrondir(parSemaine * semaines, 2);
    const accompagnement = jours(h.joursAccompagnement);
    if (accompagnement > 0)
        ajouter('miseEnPlace', 'accompagnement', accompagnement, setup.prixJourneeMicroEur);
    for (const o of setup.options) {
        const quantite = jours(h.options[o.id] ?? 0);
        if (quantite > 0)
            ajouter('miseEnPlace', 'option', quantite, setup.prixJourneeMicroEur, o.id);
    }
    const heures = arrondir(h.sessionsFormation * (setup.formation?.heuresParSession ?? 0), 2);
    if (heures > 0)
        ajouter('miseEnPlace', 'formation', heures, setup.formation?.prixHeureMicroEur ?? 0);
    const cas = reglages.cas.map((c) => {
        const v = h.cas[c.id];
        const parMois = v.volumeAnnuel / 12, envoyes = parMois * exploitation;
        const delivres = envoyes * v.delivrance / 100, repondants = delivres * v.reponse / 100;
        return { id: c.id, parMois, envoyes, delivres, repondants, service: repondants * v.echanges };
    });
    const volumeAnnuel = Object.values(h.cas).reduce((t, v) => t + v.volumeAnnuel, 0);
    const conversationsParMois = Math.round(volumeAnnuel / 12);
    const enPlus = Math.max(0, conversationsParMois - (l.conversationsIncluses ?? 0));
    const tranches = l.tranche ? Math.ceil(enPlus / l.tranche) : 0;
    const utilisateursEnPlus = h.utilisateurs - (l.utilisateursInclus ?? 0);
    const heuresCsmEnPlus = arrondir(h.heuresCsm - (l.heuresCsmIncluses ?? 0), 2);
    const parMois = {
        licence: l.prixMensuelMicroEur ?? 0,
        utilisateurs: utilisateursEnPlus * (l.prixUtilisateurMicroEur ?? 0),
        conversations: tranches * (l.prixTrancheMicroEur ?? 0),
        csm: montant(heuresCsmEnPlus, l.prixHeureCsmMicroEur ?? 0),
    };
    ajouter('licence', 'licence', exploitation, parMois.licence);
    if (utilisateursEnPlus > 0)
        ajouter('licence', 'utilisateurs', exploitation, parMois.utilisateurs);
    if (tranches > 0)
        ajouter('licence', 'conversations', exploitation, parMois.conversations);
    if (heuresCsmEnPlus > 0)
        ajouter('licence', 'csm', exploitation, parMois.csm);
    const factures = (categorie) => Math.round(cas.reduce((t, c, i) => t + (reglages.cas[i].categorie === categorie ? c.delivres : 0), 0));
    const messages = Math.round(cas.reduce((t, c) => t + c.service, 0));
    const gratuits = Math.min(messages, (m.gratuitsParMois ?? 0) * exploitation);
    ajouter('messages', 'marketing', factures('marketing'), m.prixMarketingMicroEur);
    ajouter('messages', 'utility', factures('utility'), m.prixUtilityMicroEur);
    ajouter('messages', 'service', messages - gratuits, m.prixServiceMicroEur);
    const somme = (partie) => lignes.reduce((t, x) => t + (x.partie === partie ? x.montantMicroEur : 0), 0);
    const sousTotauxMicroEur = { miseEnPlace: somme('miseEnPlace'), licence: somme('licence'), messages: somme('messages') };
    return {
        hypotheses: h,
        semaines,
        moisExploitation: exploitation,
        miseEnPlace: h.miseEnPlace > 0 ? { debut: h.debut, fin: moisPlus(debutExploitation, -1) } : null,
        exploitation: { debut: debutExploitation, fin: moisPlus(h.debut, h.dureeTotale - 1) },
        lignes,
        sousTotauxMicroEur,
        totalMicroEur: sousTotauxMicroEur.miseEnPlace + sousTotauxMicroEur.licence + sousTotauxMicroEur.messages,
        licence: {
            mensuelMicroEur: parMois.licence + parMois.utilisateurs + parMois.conversations + parMois.csm,
            conversationsParMois, tranches, utilisateursEnPlus, heuresCsmEnPlus,
            jetonsParMoisMicroEur: (l.jetonsInclusMicroEur ?? 0) + tranches * (l.jetonsParTrancheMicroEur ?? 0),
        },
        cas,
        service: { messages, gratuits, factures: messages - gratuits },
        echeances: echeances(h.dureeTotale),
    };
}
const LIBELLES_LICENCE = {
    prixMensuelMicroEur: 'le prix de la licence par mois',
    utilisateursInclus: 'le nombre d’utilisateurs inclus',
    prixUtilisateurMicroEur: 'le prix d’un utilisateur en plus',
    conversationsIncluses: 'le nombre de conversations incluses',
    tranche: 'la taille d’une tranche de conversations',
    prixTrancheMicroEur: 'le prix d’une tranche de conversations',
    heuresCsmIncluses: 'les heures de CSM incluses',
    prixHeureCsmMicroEur: 'le prix d’une heure de CSM en plus',
    jetonsInclusMicroEur: 'les jetons IA inclus',
    jetonsParTrancheMicroEur: 'les jetons IA par tranche',
};
const LIBELLES_MESSAGES = {
    prixMarketingMicroEur: 'le prix d’un message marketing',
    prixUtilityMicroEur: 'le prix d’un message utility',
    prixServiceMicroEur: 'le prix d’un message de service',
    gratuitsParMois: 'les messages de service gratuits par mois',
};
const LIBELLES_FORMATION = {
    sessions: 'le nombre de sessions de formation',
    heuresParSession: 'la durée d’une session de formation',
    prixHeureMicroEur: 'le prix de l’heure de formation',
};
const LIBELLES_CAS = {
    volumeAnnuel: 'le volume', delivrance: 'le taux de délivrance', reponse: 'le taux de réponse', echanges: 'les messages par conversation',
};
export function manquesAvantMiseEnLigne({ siren, reglages }) {
    const manques = [];
    const exiger = (present, quoi) => { if (!present)
        manques.push(quoi); };
    const chiffre = (valeur) => Number.isFinite(valeur);
    const tous = (valeurs, libelles, suite = '') => {
        for (const cle of Object.keys(libelles))
            exiger(chiffre(valeurs[cle]), `${libelles[cle]}${suite}`);
    };
    const rempli = (texte) => texte.trim() !== '';
    const nomme = (quoi, nom, i) => (rempli(nom) ? `${quoi} « ${nom.trim()} »` : `${quoi} ${i + 1}`);
    const { miseEnPlace, licence } = reglages;
    exiger(siren !== null, 'le SIREN de l’entreprise');
    miseEnPlace.cartes.forEach((c, i) => {
        exiger(rempli(c.titre), `le titre de la carte ${i + 1}`);
        exiger(c.points.length > 0 && c.points.every(rempli), `le texte de ${nomme('la carte', c.titre, i)}`);
    });
    exiger(chiffre(miseEnPlace.prixJourneeMicroEur), 'le prix de la journée');
    exiger(chiffre(miseEnPlace.joursParSemaine), 'les jours d’accompagnement par semaine');
    miseEnPlace.options.forEach((o, i) => {
        exiger(rempli(o.nom), `le nom de l’option ${i + 1}`);
        exiger(chiffre(o.joursParSemaine), `les jours par semaine de ${nomme('l’option', o.nom, i)}`);
    });
    const { formation } = miseEnPlace;
    if (formation)
        tous({ ...formation, heuresParSession: formation.heuresParSession || null }, LIBELLES_FORMATION);
    tous({ ...licence, tranche: licence.tranche || null }, LIBELLES_LICENCE);
    tous(reglages.messages, LIBELLES_MESSAGES);
    exiger(reglages.cas.length > 0, 'au moins un cas d’usage');
    reglages.cas.forEach((c, i) => {
        exiger(rempli(c.nom), `le nom du cas ${i + 1}`);
        exiger(rempli(c.destinataires), `qui reçoit le message ${nomme('du cas', c.nom, i)}`);
        tous(c, LIBELLES_CAS, ` ${nomme('du cas', c.nom, i)}`);
    });
    return manques;
}
export const avecEntreprise = (texte, nom) => texte.replace(/\{entreprise\}/gi, () => nom);
export const casNeuf = (id) => ({
    id, nom: '', description: '', destinataires: '', categorie: 'marketing', periode: 'an',
    volumeAnnuel: null, delivrance: 92, reponse: null, echanges: null,
});
export const volumeAffiche = (parAn, periode) => (periode === 'mois' ? arrondir(parAn / 12, 2) : parAn);
export const volumeParAn = (affiche, periode) => Math.round(periode === 'mois' ? affiche * 12 : affiche);
export const nombre = (n, decimales = 0) => n.toLocaleString('fr-FR', { maximumFractionDigits: decimales });
export const LOGO_MAX = 300000;
export const DOCUMENT_RSSI_MAX = 10 * 1024 * 1024;
export const accorder = (n, mot) => `${nombre(n, 2)} ${mot}${n >= 2 ? 's' : ''}`;
export function ecrireInclus({ utilisateursInclus, heuresCsmIncluses, conversationsIncluses }) {
    return [
        ...(utilisateursInclus ? [accorder(utilisateursInclus, 'utilisateur')] : []),
        ...(heuresCsmIncluses ? [`${accorder(heuresCsmIncluses, 'heure')} de CSM`] : []),
        ...(conversationsIncluses ? [`jusqu’à ${nombre(conversationsIncluses)} conversations initiées`] : []),
    ].join(', ').replace(/, ([^,]*)$/, ' et $1');
}
export const ecrireDureeSession = (heures) => (heures === 1 ? 'd’une heure'
    : `de ${nombre(Math.floor(heures))} h${heures % 1 ? ` ${String(Math.round((heures % 1) * 60)).padStart(2, '0')}` : ''}`);
const date = (mois, format) => new Date(`${mois}-15T12:00:00Z`).toLocaleDateString('fr-FR', { ...format, timeZone: 'UTC' });
export const ecrireMois = (mois) => date(mois, { month: 'long', year: 'numeric' });
export function ecrirePeriode({ debut, fin }) {
    if (debut === fin)
        return `en ${ecrireMois(debut)}`;
    const premier = debut.slice(0, 4) === fin.slice(0, 4) ? date(debut, { month: 'long' }) : ecrireMois(debut);
    return `${/^[ao]/.test(premier) ? 'd’' : 'de '}${premier} à ${ecrireMois(fin)}`;
}
export const ecrireEuros = (microEur) => (microEur / 1000000).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
export const ecrirePrix = (microEur) => (microEur / 1000000).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: microEur % 1000000 === 0 ? 0 : 2 });
export const ecrireConditions = (toutes) => `Conditions de facturation : ${toutes.map((e) => `${e.part} % ${e.quand}`).join(', ')}.`;
export const FRAIS_DE_DEPLACEMENT = 'Hors frais de déplacement, refacturés au réel.';
export function sirenValide(siren) {
    if (!/^\d{9}$/.test(siren))
        return false;
    const somme = [...siren].reduce((t, c, i) => {
        const n = Number(c) * (i % 2 === 1 ? 2 : 1);
        return t + (n > 9 ? n - 9 : n);
    }, 0);
    return somme % 10 === 0;
}
export const adresseProposee = (entreprise) => entreprise
    .replace(/œ/gi, 'oe').replace(/æ/gi, 'ae').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-/, '').slice(0, 40).replace(/-$/, '');
export const adresseValide = (nom) => nom.length >= 2 && nom.length <= 40 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(nom);
