'use client';

import { useEffect, useRef, useState } from 'react';
import { Bouton, classesBouton } from '@/components/Bouton';
import { BoutonConfirme, useConfirmation } from '@/components/Confirmation';
import { Icone } from '@/components/Icone';
import { MbaNotice } from '@/components/MbaNotice';
import {
  adressePublique, archiverProposition, enregistrerProposition, lireProposition, mettreEnLigneProposition, suivreDevisProposition,
  type PageProposition, type SuiteDevis,
} from '@/lib/api/propositions';
import { useT } from '@/lib/i18n';
import {
  BORNES, adresseValide, calculer, ecrireEuros, ecrireMois, manquesAvantMiseEnLigne, moisPlus, sirenValide,
  type OptionMiseEnPlace, type ReglagesPage,
} from '@/lib/partage/proposition';
import { aEnvoyer, carteTropLongue, garderSaisie, idNeuf, illisible, saisieGardee } from '@/lib/saisie-proposition';
import { cardCls } from '@/lib/ui';
import { BlocDevis } from './BlocDevis';
import { EditeurCartes } from './EditeurCartes';
import { EditeurCas } from './EditeurCas';
import { FenetreAcces } from './FenetreAcces';
import { SiteEtLogo } from './SiteEtLogo';
import { Statut } from './Statut';
import { Bloc, ChampEuros, ChampListe, ChampNombre, ChampTexte, Grille, useGeste } from './commun';

const identiteDe = (p: PageProposition) => ({ entreprise: p.entreprise, nom: p.nom, siren: p.siren ?? '', site: p.site ?? '' });

/** Les mois où un projet peut démarrer : les vingt-quatre qui viennent, et celui de la page s'il est passé. */
function departs(choisi: string): Array<{ valeur: string; nom: string }> {
  const ici = new Date();
  const courant = `${ici.getFullYear()}-${String(ici.getMonth() + 1).padStart(2, '0')}`;
  const mois = Array.from({ length: 25 }, (_, i) => moisPlus(courant, i));
  return (mois.includes(choisi) ? mois : [choisi, ...mois]).map((m) => ({ valeur: m, nom: ecrireMois(m) }));
}

/**
 * LE FORMULAIRE D'UNE PAGE DEVIS. À droite, le total que le client verra en l'ouvrant et ce qu'il reste à remplir, par le même
 * calcul que la page et le devis. Rien ne part tout seul : on enregistre, puis on met en ligne.
 */
export function EditeurPage({ jeton, initiale, onPerdue, onFermer, onRecharger, onSaisie }: {
  jeton: string;
  initiale: PageProposition;
  onPerdue: () => void;
  onFermer: () => void;
  /** La page telle qu'elle est en base, dans un formulaire neuf. */
  onRecharger: (p: PageProposition) => void;
  /** Une saisie n'est pas enregistrée : `/ops` demande avant de changer d'onglet. */
  onSaisie: (enCours: boolean) => void;
}) {
  const t = useT();
  const confirmer = useConfirmation();
  const { enCours, refus, faire } = useGeste(onPerdue);
  /** Quittée sans enregistrer, par une session expirée ou un « Précédent » : on la retrouve. */
  const [reprise, setReprise] = useState(() => saisieGardee(initiale.id, initiale.reglages.format));
  const [page, setPage] = useState(() => (reprise ? { ...initiale, version: reprise.version } : initiale));
  const [identite, setIdentite] = useState(() => reprise?.identite ?? identiteDe(initiale));
  const [reglages, setReglages] = useState(() => reprise?.reglages ?? initiale.reglages);
  const [modifiee, setModifiee] = useState(reprise !== null);
  const [acces, setAcces] = useState<{ connu: string | null } | null>(null);
  /** Décochée puis recochée, la formation retrouve ce qu'on y avait tapé. */
  const formationQuittee = useRef<ReglagesPage['miseEnPlace']['formation']>(null);
  const [suiteDevis, setSuiteDevis] = useState<SuiteDevis | null>(null);

  useEffect(() => {
    onSaisie(modifiee);
    if (!modifiee) return undefined;
    const retenir = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', retenir);
    return () => { window.removeEventListener('beforeunload', retenir); onSaisie(false); };
  }, [modifiee, onSaisie]);

  useEffect(() => {
    if (modifiee) garderSaisie({ id: page.id, version: page.version, identite, reglages });
  }, [modifiee, page.id, page.version, identite, reglages]);

  const changer = (patch: Partial<ReglagesPage>) => { setReglages((r) => ({ ...r, ...patch })); setModifiee(true); };
  const calendrier = (patch: Partial<ReglagesPage['calendrier']>) => changer({ calendrier: { ...reglages.calendrier, ...patch } });
  const miseEnPlace = (patch: Partial<ReglagesPage['miseEnPlace']>) => changer({ miseEnPlace: { ...reglages.miseEnPlace, ...patch } });
  const licence = (patch: Partial<ReglagesPage['licence']>) => changer({ licence: { ...reglages.licence, ...patch } });
  const messages = (patch: Partial<ReglagesPage['messages']>) => changer({ messages: { ...reglages.messages, ...patch } });
  const option = (id: string, patch: Partial<OptionMiseEnPlace>) =>
    miseEnPlace({ options: reglages.miseEnPlace.options.map((o) => (o.id === id ? { ...o, ...patch } : o)) });
  const identifier = (patch: Partial<typeof identite>) => { setIdentite((i) => ({ ...i, ...patch })); setModifiee(true); };

  const siren = identite.siren.replace(/\s/g, '');
  const sirenFaux = siren !== '' && !sirenValide(siren);
  const adresseFausse = !adresseValide(identite.nom);
  const chiffreFaux = illisible(reglages);
  const aCorriger = chiffreFaux || sirenFaux || adresseFausse || identite.entreprise.trim() === '' || reglages.miseEnPlace.cartes.some(carteTropLongue);
  const propres = aEnvoyer(reglages);
  const manques = manquesAvantMiseEnLigne({ siren: siren === '' ? null : siren, reglages: propres });
  const calcul = chiffreFaux ? null : calculer(propres, null);
  const enLigne = page.statut === 'en_ligne';

  const enregistrer = async (): Promise<PageProposition | null> => {
    const r = await faire(() => enregistrerProposition(jeton, page.id, {
      version: page.version, entreprise: identite.entreprise, nom: identite.nom, siren: siren === '' ? null : siren,
      site: identite.site.trim() === '' ? null : identite.site, reglages: propres,
    }));
    if (!r) return null;
    garderSaisie(null);
    setReprise(null);
    setPage(r.page);
    setSuiteDevis(r.devis);
    setIdentite(identiteDe(r.page));
    setModifiee(false);
    return r.page;
  };

  const publier = async () => {
    const aJour = modifiee ? await enregistrer() : page;
    const r = aJour && await faire(() => mettreEnLigneProposition(jeton, aJour.id, aJour.version));
    if (!r) return;
    setPage(r.page);
    setSuiteDevis(r.devis);
    setAcces({ connu: r.motDePasse });
  };

  const reessayerDevis = async () => {
    const r = await faire(() => suivreDevisProposition(jeton, page.id));
    if (!r) return;
    // Son devis seulement : un collègue a pu enregistrer entre-temps, et sa version ne doit pas passer pour la nôtre.
    const { devis, devisAJour, anciensDevis } = r.page;
    setPage((p) => ({ ...p, devis, devisAJour, anciensDevis }));
    setSuiteDevis(r.devis);
  };

  const archiver = async () => {
    if (!(await confirmer({
      titre: t(`Archiver la page de ${page.entreprise} ?`, `Archive the ${page.entreprise} page?`),
      message: t(
        'Son client ne pourra plus l’ouvrir. Vous pourrez la remettre en ligne, avec le même mot de passe.',
        'Its customer will no longer be able to open it. You can put it back online, with the same password.',
      ),
      confirmer: t('Archiver', 'Archive'),
    }))) return;
    const r = await faire(() => archiverProposition(jeton, page.id));
    // Une version de plus que la nôtre : un collègue a enregistré entre-temps. On garde celle qu'on a lue, pour que le prochain
    // enregistrement le dise au lieu d'écraser son travail.
    if (r) setPage(r.page.version === page.version + 1 ? r.page : { ...r.page, version: page.version });
  };

  const recharger = async () => {
    const r = await faire(() => lireProposition(jeton, page.id));
    if (!r) return;
    garderSaisie(null);
    onRecharger(r.page);
  };

  const fermer = async () => {
    if (modifiee && !(await confirmer({
      titre: t('Quitter sans enregistrer ?', 'Leave without saving?'),
      message: t('Ce que vous venez de taper sera perdu.', 'What you just typed will be lost.'),
      confirmer: t('Quitter', 'Leave'),
    }))) return;
    garderSaisie(null);
    onFermer();
  };

  const { calendrier: cal, miseEnPlace: mep, licence: lic, messages: msg } = reglages;
  const mois = (n: number) => ({ valeur: n, nom: t(`${n} mois`, `${n} month${n > 1 ? 's' : ''}`) });
  const jours = t('jours par semaine', 'days per week');

  return (
    <div className="space-y-4" data-testid="proposition-formulaire">
      <div className="flex flex-wrap items-center gap-3">
        <Bouton type="button" variante="discret" data-testid="proposition-retour" onClick={() => { void fermer(); }}>
          <Icone nom="precedent" />{t('Toutes les pages', 'All pages')}
        </Bouton>
        <h2 className="min-w-0 break-words text-lg font-semibold text-ink-900">{page.entreprise}</h2>
        <Statut statut={page.statut} />
      </div>
      {reprise && (
        <div className="space-y-2" data-testid="proposition-saisie-reprise">
          <MbaNotice kind="warning">
            {t('Votre dernière saisie n’avait pas été enregistrée : la voici.', 'Your last changes had not been saved: here they are.')}
          </MbaNotice>
          <Bouton type="button" variante="secondaire" taille="petite" data-testid="proposition-saisie-abandonner" disabled={enCours} onClick={() => { void recharger(); }}>
            {t('Repartir de la page enregistrée', 'Go back to the saved page')}
          </Bouton>
        </div>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        {/* Pendant un envoi, plus rien ne se tape : ce qui partirait et ce qui s'affiche ne se séparent jamais. */}
        <fieldset disabled={enCours} className="min-w-0 space-y-4">
          <Bloc titre={t('Entreprise', 'Company')}>
            <div className="grid items-start gap-4 sm:grid-cols-2">
              <ChampTexte
                libelle={t('Nom', 'Name')} valeur={identite.entreprise} max={120} testid="proposition-entreprise"
                onValeur={(entreprise) => identifier({ entreprise })}
                faux={identite.entreprise.trim() === '' ? t('Le nom de l’entreprise, tel qu’elle l’écrit', 'The company name, as it writes it') : null}
              />
              <ChampTexte
                libelle={t('Adresse de la page, après app.messagingme.fr/devis/', 'Page address, after app.messagingme.fr/devis/')} valeur={identite.nom} max={40}
                testid="proposition-nom" fige={page.aUnMotDePasse} onValeur={(nom) => identifier({ nom: nom.toLowerCase() })}
                faux={adresseFausse ? t('Des lettres sans accent, des chiffres et des tirets, 2 au moins', 'Letters without accents, digits and dashes, at least 2') : null}
              />
              <ChampTexte
                libelle="SIREN" valeur={identite.siren} max={40} testid="proposition-siren" exemple="123 456 789" onValeur={(v) => identifier({ siren: v })}
                faux={sirenFaux ? t('Ce SIREN n’existe pas : un chiffre est faux ou manque', 'This SIREN does not exist: a digit is wrong or missing') : null}
              />
              <SiteEtLogo jeton={jeton} page={page} site={identite.site} onSite={(site) => identifier({ site })} onPerdue={onPerdue} />
            </div>
            {page.aUnMotDePasse && (
              <p className="text-xs text-ink-500">
                {t('L’adresse d’une page déjà mise en ligne ne change plus : son client l’a reçue. Pour un autre client, créez une page à partir de celle-ci.', 'The address of a page that has been online no longer changes: its customer has it. For another customer, create a page from this one.')}
              </p>
            )}
          </Bloc>

          <Bloc titre={t('Calendrier', 'Schedule')} aide={t('Le départ : le client l’ajuste sur sa page.', 'The starting point: the customer adjusts it on the page.')}>
            <Grille>
              <ChampListe
                libelle={t('Durée totale', 'Total length')} valeur={cal.dureeTotale} testid="proposition-duree"
                choix={Array.from({ length: BORNES.dureeTotale.max }, (_, i) => mois(i + 1))}
                onValeur={(dureeTotale) => calendrier({ dureeTotale })}
              />
              <ChampListe
                libelle={t('Dont mise en place', 'Of which setup')} valeur={propres.calendrier.miseEnPlace} testid="proposition-setup"
                choix={Array.from({ length: cal.dureeTotale }, (_, i) => mois(i))} onValeur={(n) => calendrier({ miseEnPlace: n })}
              />
              <ChampListe
                libelle={t('Démarrage', 'Start')} valeur={cal.debut} testid="proposition-debut" choix={departs(cal.debut)}
                onValeur={(debut) => calendrier({ debut })}
              />
            </Grille>
          </Bloc>

          <Bloc
            titre={t('Mise en place', 'Setup')}
            aide={t(
              'Écrivez {entreprise} là où son nom doit apparaître. Les jours et les sessions sont un départ : le client les ajuste. Les prix, non.',
              'Write {entreprise} where its name should appear. Days and sessions are a starting point the customer adjusts. Prices are not.',
            )}
          >
            <EditeurCartes cartes={mep.cartes} onCartes={(cartes) => miseEnPlace({ cartes })} />
            <Grille>
              <ChampEuros
                libelle={t('Prix de la journée', 'Day rate')} valeur={mep.prixJourneeMicroEur} testid="proposition-prix-journee"
                onValeur={(prixJourneeMicroEur) => miseEnPlace({ prixJourneeMicroEur })}
              />
              <ChampNombre
                libelle={t('Accompagnement', 'Support')} unite={jours} valeur={mep.joursParSemaine} borne={BORNES.joursParSemaine} testid="proposition-jours"
                onValeur={(joursParSemaine) => miseEnPlace({ joursParSemaine })}
              />
            </Grille>
            {mep.options.map((o, i) => (
              <div key={o.id} className="flex flex-wrap items-end gap-3" data-testid="proposition-option">
                <div className="min-w-[14rem] flex-1">
                  <ChampTexte
                    libelle={t(`Option ${i + 1}, au même prix de la journée`, `Option ${i + 1}, at the same day rate`)} valeur={o.nom} max={120}
                    testid="proposition-option-nom" exemple={t('Renfort technique', 'Technical support')} onValeur={(nom) => option(o.id, { nom })}
                  />
                </div>
                <div className="w-52">
                  <ChampNombre
                    libelle={t('Au départ', 'To start')} unite={jours} valeur={o.joursParSemaine} borne={BORNES.joursParSemaine}
                    testid="proposition-option-jours" onValeur={(joursParSemaine) => option(o.id, { joursParSemaine })}
                  />
                </div>
                <BoutonConfirme
                  question={t('Retirer cette option ?', 'Remove this option?')} className={classesBouton('discret', 'petite', 'mb-1')}
                  titre={t('Retirer l’option', 'Remove the option')} testId="proposition-option-retirer"
                  onConfirme={() => miseEnPlace({ options: mep.options.filter((x) => x.id !== o.id) })}
                >
                  <Icone nom="supprimer" titre={t('Retirer l’option', 'Remove the option')} />
                </BoutonConfirme>
              </div>
            ))}
            {mep.options.length < 10 && (
              <Bouton
                type="button" variante="secondaire" taille="petite" data-testid="proposition-option-ajouter"
                onClick={() => miseEnPlace({ options: [...mep.options, { id: idNeuf(), nom: '', joursParSemaine: 0 }] })}
              >
                <Icone nom="ajouter" taille="petite" />{t('Ajouter une option', 'Add an option')}
              </Bouton>
            )}
            <Case
              coche={mep.formation !== null} testid="proposition-formation" libelle={t('Proposer une formation', 'Offer training')}
              onCoche={(oui) => {
                // Par JSON : un champ illisible (`NaN`) s'y range vide, sinon il reviendrait bloquer la page sans se voir.
                if (mep.formation) formationQuittee.current = JSON.parse(JSON.stringify(mep.formation));
                miseEnPlace({ formation: oui ? formationQuittee.current ?? { sessions: null, heuresParSession: null, prixHeureMicroEur: null } : null });
              }}
            />
            {mep.formation && (
              <Grille>
                <ChampNombre
                  libelle={t('Sessions au départ', 'Sessions to start')} valeur={mep.formation.sessions} borne={BORNES.sessionsFormation}
                  testid="proposition-formation-sessions" onValeur={(sessions) => miseEnPlace({ formation: { ...mep.formation!, sessions } })}
                />
                <ChampNombre
                  libelle={t('Durée d’une session', 'Session length')} unite={t('heures', 'hours')} valeur={mep.formation.heuresParSession}
                  borne={BORNES.heuresParSession} testid="proposition-formation-heures"
                  onValeur={(heuresParSession) => miseEnPlace({ formation: { ...mep.formation!, heuresParSession } })}
                />
                <ChampEuros
                  libelle={t('Prix de l’heure', 'Hourly rate')} valeur={mep.formation.prixHeureMicroEur} testid="proposition-formation-prix"
                  onValeur={(prixHeureMicroEur) => miseEnPlace({ formation: { ...mep.formation!, prixHeureMicroEur } })}
                />
              </Grille>
            )}
          </Bloc>

          <Bloc
            titre={t('Licence', 'Licence')}
            aide={t(
              'Due chaque mois d’exploitation. Le client peut ajouter des utilisateurs et des heures de CSM, jamais descendre sous les nombres inclus.',
              'Due every month of operation. The customer can add users and CSM hours, never go below the included numbers.',
            )}
          >
            <Grille>
              <ChampEuros
                libelle={t('Prix de base', 'Base price')} unite={t('€ par mois', '€ per month')} valeur={lic.prixMensuelMicroEur} testid="proposition-licence"
                onValeur={(prixMensuelMicroEur) => licence({ prixMensuelMicroEur })}
              />
              <ChampNombre
                libelle={t('Utilisateurs inclus', 'Users included')} valeur={lic.utilisateursInclus} borne={BORNES.utilisateurs} testid="proposition-utilisateurs"
                onValeur={(utilisateursInclus) => licence({ utilisateursInclus })}
              />
              <ChampEuros
                libelle={t('Un utilisateur en plus', 'One more user')} unite={t('€ par mois', '€ per month')} valeur={lic.prixUtilisateurMicroEur}
                testid="proposition-prix-utilisateur" onValeur={(prixUtilisateurMicroEur) => licence({ prixUtilisateurMicroEur })}
              />
              <ChampNombre
                libelle={t('Conversations incluses', 'Conversations included')} unite={t('par mois', 'per month')} valeur={lic.conversationsIncluses}
                borne={BORNES.conversations} testid="proposition-conversations" onValeur={(conversationsIncluses) => licence({ conversationsIncluses })}
              />
              <ChampNombre
                libelle={t('Taille d’une tranche au-delà', 'Size of a tier beyond')} unite={t('conversations', 'conversations')} valeur={lic.tranche}
                borne={BORNES.conversations} testid="proposition-tranche" onValeur={(tranche) => licence({ tranche })}
              />
              <ChampEuros
                libelle={t('Prix d’une tranche', 'Price of a tier')} unite={t('€ par mois', '€ per month')} valeur={lic.prixTrancheMicroEur}
                testid="proposition-prix-tranche" onValeur={(prixTrancheMicroEur) => licence({ prixTrancheMicroEur })}
              />
              <ChampNombre
                libelle={t('Heures de CSM incluses', 'CSM hours included')} unite={t('par mois', 'per month')} valeur={lic.heuresCsmIncluses}
                borne={BORNES.heuresCsm} testid="proposition-csm" onValeur={(heuresCsmIncluses) => licence({ heuresCsmIncluses })}
              />
              <ChampEuros
                libelle={t('Une heure de CSM en plus', 'One more CSM hour')} valeur={lic.prixHeureCsmMicroEur} testid="proposition-prix-csm"
                onValeur={(prixHeureCsmMicroEur) => licence({ prixHeureCsmMicroEur })}
              />
              <ChampEuros
                libelle={t('Jetons IA inclus', 'AI tokens included')} unite={t('€ par mois', '€ per month')} valeur={lic.jetonsInclusMicroEur} testid="proposition-jetons"
                onValeur={(jetonsInclusMicroEur) => licence({ jetonsInclusMicroEur })}
              />
              <ChampEuros
                libelle={t('Jetons IA en plus par tranche', 'More AI tokens per tier')} unite={t('€ par mois', '€ per month')} valeur={lic.jetonsParTrancheMicroEur}
                testid="proposition-jetons-tranche" onValeur={(jetonsParTrancheMicroEur) => licence({ jetonsParTrancheMicroEur })}
              />
            </Grille>
          </Bloc>

          <Bloc titre={t('Messages WhatsApp', 'WhatsApp messages')} aide={t('Les prix de Meta, par message. Ceux de la France sont déjà là.', 'Meta’s prices, per message. Those for France are already filled in.')}>
            <Grille>
              <ChampEuros
                libelle="Marketing" valeur={msg.prixMarketingMicroEur} borne={BORNES.prixMessage} testid="proposition-marketing"
                onValeur={(prixMarketingMicroEur) => messages({ prixMarketingMicroEur })}
              />
              <ChampEuros
                libelle="Utility" valeur={msg.prixUtilityMicroEur} borne={BORNES.prixMessage} testid="proposition-utility"
                onValeur={(prixUtilityMicroEur) => messages({ prixUtilityMicroEur })}
              />
              <ChampEuros
                libelle="Service" valeur={msg.prixServiceMicroEur} borne={BORNES.prixMessage} testid="proposition-service"
                onValeur={(prixServiceMicroEur) => messages({ prixServiceMicroEur })}
              />
              <ChampNombre
                libelle={t('Messages de service offerts', 'Free service messages')} unite={t('par mois', 'per month')} valeur={msg.gratuitsParMois}
                borne={BORNES.gratuitsParMois} testid="proposition-gratuits" onValeur={(gratuitsParMois) => messages({ gratuitsParMois })}
              />
            </Grille>
          </Bloc>

          <Bloc
            titre={t('Cas d’usage', 'Use cases')}
            aide={t('Les volumes et les taux sont un départ : le client les ajuste sur sa page.', 'Volumes and rates are a starting point: the customer adjusts them on the page.')}
          >
            <EditeurCas cas={reglages.cas} onCas={(cas) => changer({ cas })} />
          </Bloc>

          {page.logo !== undefined && (
            <Bloc
              titre={t('Documents RSSI', 'Security documents')}
              aide={t('Les PDF de conformité, communs à toutes les pages. Ils se déposent sous la liste des pages.', 'The compliance PDFs, shared by all pages. They are uploaded below the list of pages.')}
            >
              <Case
                coche={reglages.documentsRssi} testid="proposition-documents-rssi" libelle={t('Les montrer sur cette page', 'Show them on this page')}
                onCoche={(documentsRssi) => changer({ documentsRssi })}
              />
            </Bloc>
          )}
        </fieldset>

        <aside className={`${cardCls} space-y-4 lg:sticky lg:top-4`} data-testid="proposition-bilan">
          <div>
            <h3 className="text-xs font-medium text-ink-500">{t('Total au départ, hors taxes', 'Starting total, before tax')}</h3>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-ink-900" data-testid="proposition-total">
              {calcul ? ecrireEuros(calcul.totalMicroEur) : t('à corriger', 'to fix')}
            </p>
            {calcul && (
              <dl className="mt-2 space-y-1 text-xs text-ink-700">
                {([
                  [t('Mise en place', 'Setup'), calcul.sousTotauxMicroEur.miseEnPlace],
                  [t('Licence', 'Licence'), calcul.sousTotauxMicroEur.licence],
                  [t('Messages WhatsApp', 'WhatsApp messages'), calcul.sousTotauxMicroEur.messages],
                ] as const).map(([nom, montant]) => (
                  <div key={nom} className="flex justify-between gap-3"><dt>{nom}</dt><dd className="tabular-nums">{ecrireEuros(montant)}</dd></div>
                ))}
              </dl>
            )}
          </div>

          <BlocDevis page={page} suite={suiteDevis} enCours={enCours} onReessayer={() => { void reessayerDevis(); }} />

          {manques.length > 0 && (
            <div data-testid="proposition-manques">
              <h3 className="text-xs font-medium text-ink-900">
                {enLigne ? t('À remplir pour enregistrer', 'To fill in before saving') : t('À remplir avant la mise en ligne', 'To fill in before going online')}
              </h3>
              <ul className="mt-1 max-h-48 list-disc space-y-0.5 overflow-y-auto pl-4 text-xs text-ink-700">
                {manques.map((m, i) => <li key={`${i}-${m}`}>{m}</li>)}
              </ul>
            </div>
          )}

          {aCorriger && <MbaNotice kind="warning" testid="proposition-a-corriger">{t('Corrigez d’abord les champs en rouge.', 'Fix the fields in red first.')}</MbaNotice>}
          {refus && <MbaNotice kind="error" testid="proposition-refus">{refus.texte}</MbaNotice>}
          {refus?.code === 'version' && (
            <div className="space-y-2 text-xs text-ink-700">
              <p>{t('Votre saisie est encore à l’écran. Recharger la remplace par la version de votre collègue.', 'Your changes are still on screen. Reloading replaces them with your colleague’s version.')}</p>
              <Bouton type="button" variante="secondaire" taille="petite" data-testid="proposition-recharger" disabled={enCours} onClick={() => { void recharger(); }}>
                {t('Recharger la page', 'Reload the page')}
              </Bouton>
            </div>
          )}

          <div className="space-y-2">
            <Bouton
              type="button" variante={enLigne ? 'principal' : 'secondaire'} className="w-full" enCours={enCours} data-testid="proposition-enregistrer"
              disabled={enCours || !modifiee || aCorriger || (enLigne && manques.length > 0)} onClick={() => { void enregistrer(); }}
            >
              {modifiee ? t('Enregistrer', 'Save') : t('Enregistrée', 'Saved')}
            </Bouton>
            {!enLigne && (
              <Bouton
                type="button" className="w-full" enCours={enCours} data-testid="proposition-publier" disabled={enCours || aCorriger || manques.length > 0}
                onClick={() => { void publier(); }}
              >
                {page.aUnMotDePasse ? t('Remettre en ligne', 'Put back online') : t('Mettre en ligne', 'Go online')}
              </Bouton>
            )}
            {enLigne && (
              <>
                <p className="text-xs leading-relaxed text-ink-500">
                  {t('Le client voit vos changements dès que vous enregistrez.', 'The customer sees your changes as soon as you save.')}
                </p>
                <a className={classesBouton('secondaire', 'normale', 'w-full')} href={adressePublique(page.nom)} target="_blank" rel="noreferrer" data-testid="proposition-voir">
                  {t('Voir la page', 'View the page')}
                </a>
                <Bouton type="button" variante="secondaire" className="w-full" data-testid="proposition-mot-de-passe" onClick={() => setAcces({ connu: null })}>
                  {t('Adresse et mot de passe', 'Address and password')}
                </Bouton>
              </>
            )}
            {page.statut !== 'archivee' && (
              <Bouton type="button" variante="discret" className="w-full" disabled={enCours} data-testid="proposition-archiver" onClick={() => { void archiver(); }}>
                {t('Archiver', 'Archive')}
              </Bouton>
            )}
          </div>
        </aside>
      </div>

      {acces && <FenetreAcces jeton={jeton} page={page} connu={acces.connu} onPerdue={onPerdue} onFermer={() => setAcces(null)} />}
    </div>
  );
}

function Case({ coche, libelle, onCoche, testid }: { coche: boolean; libelle: string; onCoche: (oui: boolean) => void; testid: string }) {
  return (
    <label className="flex items-center gap-2 text-sm text-ink-900">
      <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={coche} data-testid={testid} onChange={(e) => onCoche(e.target.checked)} />
      {libelle}
    </label>
  );
}
