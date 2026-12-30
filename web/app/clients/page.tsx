'use client';

import { Suspense, useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Bouton, classesBouton } from '@/components/Bouton';
import { useConfirmation } from '@/components/Confirmation';
import { CoquilleAgence } from '@/components/CoquilleAgence';
import { CarteCsm } from '@/components/DemanderAuCsm';
import { DemarrageAgence } from '@/components/DemarrageAgence';
import { LigneDuClient } from '@/components/LigneDuClient';
import { MbaNotice } from '@/components/MbaNotice';
import { Modale } from '@/components/Modale';
import { RefusAgence } from '@/components/RefusAgence';
import { Squelette } from '@/components/Squelette';
import { IntroPage, TitrePage } from '@/components/TitrePage';
import { eurosDepuisMicro } from '@/lib/agent-solde';
import { getCreditIa, type CreditIaConsole } from '@/lib/api-agent';
import { annoncerClientRegle } from '@/lib/api-csm';
import { lireAgence, type VueAgence } from '@/lib/api/agence';
import {
  BUDGET_IA_MAX_EUROS, FORMULES_AGENCE, MODES_IA, changerFormuleClient, creerClient, estPayant, inviterChezClient, lireClients, lireMarque,
  offreDeLaFormule, reglerIaClient, type ClientAgence, type ClientsAgence, type FormuleAgence, type LigneAVendre, type MarqueAgence, type ModeIa, type ReglageIa,
} from '@/lib/api/clients';
import { basculerVers } from '@/lib/basculer';
import { noterClientOuvert } from '@/lib/espace-agence';
import { budgetEpuise, etatClient, ligneMuette, type EtatClient } from '@/lib/etat-client';
import { fmtNum } from '@/lib/format';
import { ApiError } from '@/lib/http';
import { dateLongue } from '@/lib/day';
import { useLocale, useT } from '@/lib/i18n';
import { balise } from '@/lib/locale';
import { nomDeLOffre, type VueOffre } from '@/lib/offre';
import type { Session } from '@/lib/session';
import { cardCls, inputCls } from '@/lib/ui';
import { useChargement } from '@/lib/use-chargement';
import { useOffre } from '@/lib/use-offre';
import { csmOuvertIci } from '@/lib/use-panneau-csm';

/**
 * L'ACCUEIL D'UNE AGENCE : ses clients (0367), ce qui l'attend chez eux, et la porte de chacun. Elle crée l'espace de chacun, choisit
 * sa formule, l'invite et entre chez lui. Chaque administrateur de l'agence est membre de tous : c'est le serveur qui l'y met, à la
 * création du client comme à l'arrivée d'un collègue. Suspendue, elle lit encore sa liste et rien ne se modifie.
 */
export default function ClientsPage() {
  // Suspense : `useSearchParams` l'exige au build (Next 15).
  return <CoquilleAgence onglet="clients">{(session) => <Suspense fallback={null}><Clients session={session} /></Suspense>}</CoquilleAgence>;
}

type Traduire = ReturnType<typeof useT>;

const messageDe = (err: unknown, t: Traduire): string => (err instanceof Error ? err.message : t('Une erreur est survenue', 'Something went wrong'));

/** Ce que donne une formule, avec les limites que rend la grille du serveur. */
function detailFormule(f: FormuleAgence, vue: VueOffre | null | undefined, t: Traduire): string {
  const l = vue?.grille[offreDeLaFormule(f)]?.limites;
  const acces = f === 'base'
    ? t('Votre client pilote son espace depuis son IA, sans la console complète.', 'Your client runs their workspace from their AI, without the full console.')
    : t('Votre client a la console : l’Inbox, les campagnes, les scénarios.', 'Your client has the console: the Inbox, campaigns, scenarios.');
  if (l?.contacts == null || l.utilisateurs == null) return acces;
  const n = fmtNum(l.contacts, 'fr');
  const en = fmtNum(l.contacts, 'en');
  return l.utilisateurs > 1
    ? t(`${acces} ${l.utilisateurs} utilisateurs, ${n} contacts.`, `${acces} ${l.utilisateurs} users, ${en} contacts.`)
    : t(`${acces} 1 utilisateur, ${n} contacts.`, `${acces} 1 user, ${en} contacts.`);
}

/**
 * Ce que coûte ce client à l'agence, et quand : le prix normal tant qu'aucun autre client payé ne le porte, le tarif agence sinon
 * (`coutDuChoix`, `src/agences/prix.ts`, qui le débite). Vide en Free, ou sans les prix. `c` nul : un client à créer.
 */
function prixDuClient(f: FormuleAgence, c: ClientAgence | null, facture: VueAgence | null | undefined, euros: (n: number) => string, t: Traduire): string {
  if (f === 'base' || !facture?.prix?.premier) return '';
  const autrePremier = facture.compte?.lignes.some((l) => l.objet === 'client' && l.premier && l.payeJusquAu !== null && l.clientId !== c?.id) === true;
  const montant = euros((autrePremier ? facture.prix[f] : facture.prix.premier[f]) / 100);
  if (c !== null && estPayant(c)) {
    return t(`${montant} HT par mois. La différence pour les jours qui restent se débite tout de suite de votre crédit.`, `${montant} per month, excl. VAT. The difference for the days left is taken from your credit right away.`);
  }
  return c !== null && c.numero !== null && c.numero.etat !== 'delie'
    ? t(`${montant} HT débités de votre crédit dès maintenant pour un mois, puis à la même date chaque mois.`, `${montant} excl. VAT taken from your credit right now for one month, then on the same date every month.`)
    : t(`${montant} HT par mois, débités de votre crédit à partir du jour où son numéro est connecté.`, `${montant} per month, excl. VAT, taken from your credit from the day their number is connected.`);
}

/** Un client payant qui passe à une formule moins chère : il finit le mois payé. */
const descend = (c: ClientAgence, vers: FormuleAgence): boolean => estPayant(c) && FORMULES_AGENCE.indexOf(vers) < FORMULES_AGENCE.indexOf(c.formule);

/** Dix relectures, toutes les trois secondes. */
const RELECTURES_DU_SOLDE = 10;
const RELECTURE_DU_SOLDE_MS = 3_000;

/** De retour de la page de paiement d'une recharge (`ouvrirAchatCreditWhatsapp`) : de quel client, et payée ou non. */
function retourDeRecharge(): { client: string; issue: 'recu' | 'abandon' } | null {
  if (typeof window === 'undefined') return null;
  const p = new URLSearchParams(window.location.search);
  const [client, issue] = [p.get('client'), p.get('credit')];
  return client !== null && (issue === 'recu' || issue === 'abandon') ? { client, issue } : null;
}

/** Ce que la page lit. Seule la liste est exigée : une autre lecture ratée retire son chiffre, jamais la page. */
interface Donnees extends ClientsAgence { marque: MarqueAgence | null; credit: CreditIaConsole | null; facture: VueAgence | null }

function Clients({ session }: { session: Session }) {
  const t = useT();
  const { locale } = useLocale();
  const confirmer = useConfirmation();
  const tenantId = session.tenantId;
  const vue = useOffre(tenantId);
  const [donnees, setDonnees] = useState<Donnees | null>(null);
  const [reservee, setReservee] = useState(false);
  const [creer, setCreer] = useState(false);
  const [recharge] = useState(retourDeRecharge);
  const [fiche, setFiche] = useState<string | null>(null);
  /** La fiche que le CSM a ouverte : son panneau reste au-dessus d'elle (`Modale`). */
  const [ficheDuCsm, setFicheDuCsm] = useState(false);
  const adresse = useSearchParams();
  /** Le client demandé que la liste affichée n'a pas, et cette liste : relue une fois avant de renoncer. */
  const relue = useRef<{ client: string; avant: Donnees } | null>(null);
  const [invite, setInvite] = useState<ClientAgence | null>(null);
  const [regleIa, setRegleIa] = useState<ClientAgence | null>(null);
  const [enCours, setEnCours] = useState<string | null>(null);
  const [fait, setFait] = useState<string | null>(null);

  const charger = useCallback(async () => {
    try {
      const [liste, marque, credit, facture] = await Promise.all([
        lireClients(tenantId), lireMarque(tenantId).catch(() => null), getCreditIa(tenantId).catch(() => null), lireAgence(tenantId).catch(() => null),
      ]);
      setDonnees({ ...liste, marque, credit, facture });
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 404)) throw err;
      setReservee(true);
    }
  }, [tenantId]);
  const { chargement, erreur, recharger } = useChargement(charger);
  const [refuse, setRefuse] = useState<unknown>(null);

  // Une recharge payée : le webhook de Stripe crédite en quelques secondes, la fiche ouverte se relit le temps qu'il passe.
  useEffect(() => {
    if (recharge?.issue !== 'recu') return undefined;
    let restantes = RELECTURES_DU_SOLDE;
    const m = setInterval(() => {
      restantes -= 1;
      if (restantes <= 0) clearInterval(m);
      charger().catch(() => {});
    }, RELECTURE_DU_SOLDE_MS);
    return () => clearInterval(m);
  }, [recharge, charger]);

  const clients = donnees?.clients ?? [];

  async function changerFormule(c: ClientAgence, formule: FormuleAgence, duCsm = false): Promise<void> {
    const nom = nomDeLOffre(offreDeLaFormule(formule), t);
    if (!(await confirmer({
      titre: t(`Passer ${c.nom} en ${nom}`, `Move ${c.nom} to ${nom}`),
      message: [detailFormule(formule, vue, t), descend(c, formule) ? t('Le mois déjà payé n’est pas remboursé : il garde sa formule actuelle jusqu’à la fin de ce mois.',
        'The month already paid is not refunded: they keep their current plan until the end of that month.')
        : prixDuClient(formule, c, donnees?.facture, euros, t)].filter(Boolean).join(' '),
      confirmer: t('Changer la formule', 'Change the plan'),
      aCoteDuPanneau: duCsm,
    }))) return;
    setEnCours(c.id);
    setFait(null);
    setRefuse(null);
    try {
      await changerFormuleClient(tenantId, c.id, formule);
      await recharger();
      setFait(t(`${c.nom} est maintenant en ${nom}.`, `${c.nom} is now on ${nom}.`));
      annoncerClientRegle({ client: c.id, formule, phrase: t(`C’est confirmé : ce client est maintenant en ${nom}.`, `Confirmed: this client is now on ${nom}.`) });
    } catch (err) {
      setRefuse(err);
    } finally {
      setFiche(null);
      setEnCours(null);
    }
  }

  async function entrer(c: ClientAgence): Promise<void> {
    setEnCours(c.id);
    setRefuse(null);
    try {
      noterClientOuvert({ agence: tenantId, client: c.id, nom: c.nom });
      await basculerVers(tenantId, c.id);
    } catch (err) {
      setRefuse(err);
      setFiche(null);
      setEnCours(null);
    }
  }

  // Le client que l'adresse désigne (Claude, ou le CSM à côté, sans que la page se recharge) : sa fiche, ou la formule préparée pour lui
  // (`set_client_plan`, `src/mcp/outils-agence.ts`), que la personne confirme. L'adresse perd sa demande : recharger ne la repose pas.
  useEffect(() => {
    const client = adresse.get('client');
    if (donnees === null || client === null) return;
    const c = clients.find((x) => x.id === client);
    // Créé ailleurs depuis (Claude, un collègue) : sans cette relecture, la confirmation annoncée ne s'ouvrait jamais.
    if (c === undefined && relue.current?.client !== client) { relue.current = { client, avant: donnees }; void recharger(); return; }
    if (c === undefined && relue.current?.avant === donnees) return;
    relue.current = null;
    window.history.replaceState(null, '', window.location.pathname);
    if (c === undefined) return;
    const formule = FORMULES_AGENCE.find((f) => f === adresse.get('formule'));
    if (formule === undefined) { setFicheDuCsm(csmOuvertIci()); setFiche(c.id); }
    else if (c.formule !== formule) { setFiche(null); void changerFormule(c, formule, csmOuvertIci()); }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- l'adresse vidée, seul le premier passage agit
  }, [donnees, adresse]);

  const euros = (montant: number): string =>
    new Intl.NumberFormat(balise(locale), { style: 'currency', currency: 'EUR', maximumFractionDigits: Number.isInteger(montant) ? 0 : 2 }).format(montant);
  const eurosMicro = (micro: number): string => euros(Math.round(eurosDepuisMicro(micro) * 100) / 100);

  if (reservee) {
    return (
      <>
        <TitrePage>{t('Clients', 'Clients')}</TitrePage>
        <p className="mt-4 text-sm text-ink-500" data-testid="clients-reserve">
          {t('Cette page est réservée aux agences.', 'This page is for agencies only.')}
          <Link href="/agence" className="ml-1 font-medium text-brand-600 hover:underline">{t('Ouvrir mon agence', 'Open my agency')}</Link>
        </p>
      </>
    );
  }

  const suspendue = donnees?.agence.suspendue === true;
  const solde = donnees?.credit?.soldeMicroEur ?? null;
  const creditVide = donnees?.credit?.illimite !== true && solde !== null && solde <= 0;
  const ouvert = clients.find((c) => c.id === fiche) ?? null;
  const gerer = (c: ClientAgence): void => { setFait(null); setFicheDuCsm(false); setFiche(c.id); };
  const ouvrirCreation = (): void => { setFait(null); setCreer(true); };
  const bloque = enCours !== null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <TitrePage>{t('Clients', 'Clients')}</TitrePage>
          <IntroPage>
            {t('Un espace WhatsApp par client. Vous l’ouvrez quand vous voulez, et votre client a son propre accès.',
              'One WhatsApp workspace per client. You open it whenever you want, and your client has their own access.')}
          </IntroPage>
        </div>
        {donnees && !suspendue && <Bouton onClick={ouvrirCreation} data-testid="clients-creer">{t('Créer un client', 'Create a client')}</Bouton>}
      </div>

      {suspendue && (
        <MbaNotice kind="warning" testid="clients-suspendue">
          {t('Votre compte agence est suspendu : les espaces de vos clients sont en Free, et rien ne se modifie ici.',
            'Your agency account is suspended: your clients’ workspaces are on Free, and nothing can be changed here.')}
          <Link href="/agence" className="ml-1 font-medium underline">{t('Voir ma facturation', 'See my billing')}</Link>
        </MbaNotice>
      )}
      {erreur && <MbaNotice kind="error" testid="clients-erreur">{erreur}</MbaNotice>}
      <RefusAgence erreur={refuse} testid="clients-refus" />
      {fait && <MbaNotice kind="success" testid="clients-fait">{fait}</MbaNotice>}

      {chargement && donnees === null && <Squelette forme="carte" />}
      {donnees && <CarteCsm agence tenantId={tenantId} />}
      {donnees && !suspendue && donnees.marque && donnees.credit && (
        <DemarrageAgence clients={clients} marque={donnees.marque.validee !== null} credit={!creditVide && (solde !== null || donnees.credit.illimite)}
          prixPremier={donnees.facture?.prix?.premier ? euros(donnees.facture.prix.premier.solo / 100) : ''}
          onCreer={ouvrirCreation} onEntrer={(c) => { void entrer(c); }} />
      )}
      {donnees && clients.length > 0 && (
        <>
          <Chiffres clients={clients} donnees={donnees} euros={euros} eurosMicro={eurosMicro} />
          {!suspendue && <ARegler clients={clients} creditVide={creditVide} manque={donnees.facture?.compte?.manque ?? null} euros={euros} onEntrer={(c) => { void entrer(c); }} onIa={(c) => { setFait(null); setRegleIa(c); }} onGerer={gerer} bloque={bloque} />}
        </>
      )}

      {donnees && (clients.length === 0 ? (
        <p className={`${cardCls} text-sm text-ink-500`} data-testid="clients-vide">
          {t('Aucun client pour l’instant. Créez le premier : son espace est prêt tout de suite.', 'No client yet. Create the first one: their workspace is ready right away.')}
        </p>
      ) : (
        <ul className="divide-y divide-ink-100 rounded-carte border border-ink-200 bg-white">
          {clients.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3" data-testid={`client-${c.id}`}>
              <div className="min-w-[12rem] flex-1">
                <div className="font-medium text-ink-900">{c.nom}</div>
                <div className="text-sm text-ink-500">{c.numero === null ? t('Pas encore connecté', 'Not connected yet') : c.numero.numero ?? t('Connecté', 'Connected')}</div>
              </div>
              <div className="w-28 text-sm text-ink-700">{nomDeLOffre(offreDeLaFormule(c.formule), t)}<FormulePayee client={c} /></div>
              <div className="w-40"><Etat etat={etatClient(c, creditVide)} /></div>
              <div className="flex gap-2">
                <Bouton variante="secondaire" taille="petite" disabled={bloque} onClick={() => gerer(c)} data-testid={`client-gerer-${c.id}`}>{t('Gérer', 'Manage')}</Bouton>
                <Bouton taille="petite" disabled={bloque} enCours={enCours === c.id} onClick={() => { void entrer(c); }} data-testid={`client-entrer-${c.id}`}>{t('Ouvrir', 'Open')}</Bouton>
              </div>
            </li>
          ))}
        </ul>
      ))}

      {ouvert && (
        <FicheClient
          aCoteDuPanneau={ficheDuCsm} tenantId={tenantId} client={ouvert} ligne={donnees?.ligne} retour={recharge?.client === ouvert.id ? recharge.issue : null} relire={recharger} euros={eurosMicro} lecture={suspendue} bloque={bloque} etat={etatClient(ouvert, creditVide)} onClose={() => setFiche(null)}
          onFormule={(f) => { void changerFormule(ouvert, f, ficheDuCsm); }} onEntrer={() => { void entrer(ouvert); }}
          onIa={() => { setFiche(null); setRegleIa(ouvert); }} onInviter={() => { setFiche(null); setInvite(ouvert); }}
        />
      )}
      {creer && (
        <CreerClient
          tenantId={tenantId}
          vue={vue}
         
          prix={(f) => prixDuClient(f, null, donnees?.facture, euros, t)}
          onClose={() => setCreer(false)}
          onCree={async (nom) => {
            setCreer(false);
            await recharger();
            setFait(t(`L’espace de ${nom} est créé. Invitez votre client, ou ouvrez son espace pour le préparer.`, `The workspace of ${nom} is created. Invite your client, or open the workspace to set it up.`));
          }}
        />
      )}
      {regleIa && (
        <ReglerIaClient
          tenantId={tenantId}
          client={regleIa}
          euros={eurosMicro}
          onClose={() => setRegleIa(null)}
          onRegle={async () => {
            setRegleIa(null);
            await recharger();
            setFait(t(`L’IA de ${regleIa.nom} est réglée.`, `The AI of ${regleIa.nom} is set.`));
          }}
        />
      )}
      {invite && (
        <InviterClient
          tenantId={tenantId}
          client={invite}
          ligneAPrendre={donnees?.ligne?.enVente === true}
         
          onClose={() => setInvite(null)}
          onInvite={async (email, envoye) => {
            setInvite(null);
            await recharger();
            setFait(envoye
              ? t(`Invitation envoyée à ${email}.`, `Invitation sent to ${email}.`)
              : t(`Invitation créée pour ${email}, mais l’e-mail n’est pas parti. Entrez dans l’espace : « Compte & équipe » donne un lien à copier.`,
                `Invitation created for ${email}, but the email did not go out. Enter the workspace: “Account & team” gives you a link to copy.`));
          }}
        />
      )}
    </div>
  );
}

const COULEUR_ETAT: Record<EtatClient, string> = {
  coupe: 'bg-danger-50 text-danger-700', messages: 'bg-danger-50 text-danger-700', credit: 'bg-danger-50 text-danger-700', delie: 'bg-alerte-50 text-alerte-700', ia: 'bg-alerte-50 text-alerte-700',
  a_connecter: 'bg-ink-100 text-ink-700', en_service: 'bg-succes-50 text-succes-800',
};

/** Où en est un client, en un mot et une couleur. */
function Etat({ etat }: { etat: EtatClient }) {
  const t = useT();
  const texte: Record<EtatClient, string> = {
    coupe: t('Numéro coupé', 'Number cut'),
    delie: t('Numéro délié', 'Number unlinked'),
    messages: t('Messages à l’arrêt', 'Messages stopped'),
    credit: t('Crédit insuffisant', 'Credit too low'),
    ia: t('IA à l’arrêt', 'AI stopped'),
    a_connecter: t('À mettre en service', 'To set up'),
    en_service: t('En service', 'Live'),
  };
  return <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${COULEUR_ETAT[etat]}`} data-etat={etat}>{texte[etat]}</span>;
}

/** Les trois chiffres d'une agence. Ce qu'elle paie et son crédit mènent à la facturation ; illisibles, ils ne s'affichent pas. */
function Chiffres({ clients, donnees, euros, eurosMicro }: {
  clients: ClientAgence[]; donnees: Donnees; euros: (n: number) => string; eurosMicro: (micro: number) => string;
}) {
  const t = useT();
  const relies = clients.filter((c) => c.numero?.etat === 'relie').length;
  const compte = donnees.facture?.compte;
  const credit = donnees.credit;
  const cases: Array<{ cle: string; nom: string; valeur: string; suite: ReactNode }> = [
    { cle: 'clients', nom: t('Clients', 'Clients'), valeur: String(clients.length), suite: t(`${relies} avec un numéro en service`, `${relies} with a live number`) },
    ...(compte && compte.lignes.length > 0 ? [{
      cle: 'mois', nom: t('Par mois, HT', 'Per month, excl. VAT'), valeur: euros(compte.totalCentimes / 100),
      suite: <Link href="/agence" className="font-medium text-brand-600 hover:underline">{t('Voir le détail', 'See details')}</Link>,
    }] : []),
    ...(credit && (credit.illimite || credit.soldeMicroEur !== null) ? [{
      cle: 'credit', nom: t('Crédit restant', 'Credit left'), valeur: credit.illimite ? t('Illimité', 'Unlimited') : eurosMicro(Math.max(0, credit.soldeMicroEur ?? 0)),
      suite: credit.illimite ? null : <Link href="/agence#credit" className="font-medium text-brand-600 hover:underline">{t('Recharger', 'Top up')}</Link>,
    }] : []),
  ];
  return (
    <dl className="grid gap-3 sm:grid-cols-3" data-testid="clients-chiffres">
      {cases.map((c) => (
        <div key={c.cle} className="rounded-carte border border-ink-200 bg-white px-4 py-3" data-testid={`chiffre-${c.cle}`}>
          <dt className="text-xs font-medium text-ink-500">{c.nom}</dt>
          <dd className="mt-1 text-2xl font-semibold tabular-nums text-ink-900">{c.valeur}</dd>
          <dd className="mt-1 text-sm text-ink-500">{c.suite}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Ce qui attend l'agence, et le geste qui le règle. Rien à régler : rien à l'écran. */
function ARegler({ clients, creditVide, manque, euros, onEntrer, onIa, onGerer, bloque }: {
  clients: ClientAgence[]; creditVide: boolean; manque: { le: string; centimes: number } | null; euros: (n: number) => string; onEntrer: (c: ClientAgence) => void; onIa: (c: ClientAgence) => void; onGerer: (c: ClientAgence) => void; bloque: boolean;
}) {
  const t = useT();
  const { locale } = useLocale();
  const lignes: Array<{ cle: string; texte: string; geste: ReactNode }> = [];
  const recharger = <Link href="/agence#credit" className={classesBouton('secondaire', 'petite')}>{t('Recharger', 'Top up')}</Link>;
  const sansFormule = clients.filter((c) => c.sansCredit).map((c) => c.nom).join(', ');
  if (sansFormule !== '') {
    lignes.push({
      cle: 'formules', geste: recharger,
      texte: t(`Votre crédit ne paie plus la formule de : ${sansFormule}. Rechargez, elle revient dans la minute.`, `Your credit no longer pays the plan of: ${sansFormule}. Top up, it comes back within a minute.`),
    });
  }
  if (manque !== null) {
    const [somme, le] = [euros(manque.centimes / 100), dateLongue(manque.le, locale)];
    lignes.push({ cle: 'manque', geste: recharger, texte: t(`Il manque ${somme} de crédit pour le mois qui vient, à recharger avant le ${le}.`, `You are ${somme} short of credit for the coming month, to top up before ${le}.`) });
  }
  if (creditVide && clients.some((c) => c.ia.mode !== 'aucune')) {
    lignes.push({ cle: 'credit', geste: recharger, texte: t('Votre crédit est vide : l’IA est arrêtée chez tous vos clients.', 'Your credit is empty: AI is stopped for all your clients.') });
  }
  for (const c of clients) {
    const etat = c.numero?.etat;
    if (etat === 'coupe' || etat === 'delie') {
      lignes.push({
        cle: `numero-${c.id}`,
        texte: etat === 'coupe' ? t(`${c.nom} : Meta a coupé son numéro.`, `${c.nom}: Meta cut their number.`) : t(`${c.nom} : son numéro n’est plus relié.`, `${c.nom}: their number is no longer linked.`),
        geste: <Bouton variante="secondaire" taille="petite" disabled={bloque} onClick={() => onEntrer(c)}>{t('Ouvrir', 'Open')}</Bouton>,
      });
      continue;
    }
    const muette = ligneMuette(c);
    if (muette !== null) {
      lignes.push({
        cle: `ligne-${c.id}`,
        texte: muette === 'vide' ? t(`${c.nom} : sa ligne de crédit est vide, plus aucun message ne part.`, `${c.nom}: their credit line is empty, no message goes out.`)
          : t(`${c.nom} : sa ligne de crédit est arrêtée, plus aucun message ne part.`, `${c.nom}: their credit line is stopped, no message goes out.`),
        geste: <Bouton variante="secondaire" taille="petite" disabled={bloque} onClick={() => onGerer(c)}>{muette === 'vide' ? t('Recharger', 'Top up') : t('Gérer', 'Manage')}</Bouton>,
      });
    }
    if (budgetEpuise(c)) {
      lignes.push({
        cle: `ia-${c.id}`, texte: t(`${c.nom} : son budget IA est épuisé, son IA ne répond plus.`, `${c.nom}: their AI budget is used up, their AI no longer answers.`),
        geste: <Bouton variante="secondaire" taille="petite" disabled={bloque} onClick={() => onIa(c)}>{t('Régler l’IA', 'Set the AI')}</Bouton>,
      });
    }
  }
  if (lignes.length === 0) return null;
  return (
    <section className="rounded-carte border border-alerte-300 bg-alerte-50 px-4 py-3" data-testid="clients-a-regler">
      <h2 className="text-sm font-semibold text-alerte-900">{t('Besoin de vous', 'Needs your attention')}</h2>
      <ul className="mt-2 space-y-2">
        {lignes.map((l) => (
          <li key={l.cle} className="flex flex-wrap items-center justify-between gap-3 text-sm text-ink-900" data-testid={`a-regler-${l.cle}`}><span>{l.texte}</span>{l.geste}</li>
        ))}
      </ul>
    </section>
  );
}

/** Descendu par son agence, il garde la formule du mois payé : jusqu'à quand. */
function FormulePayee({ client: c }: { client: ClientAgence }) {
  const t = useT();
  const { locale } = useLocale();
  if (!c.formulePayee) return null;
  const [nom, le] = [nomDeLOffre(c.formulePayee.formule, t), dateLongue(c.formulePayee.jusquAu, locale)];
  return <span className="block text-xs text-ink-500" data-testid={`client-payee-${c.id}`}>{t(`${nom} jusqu’au ${le}`, `${nom} until ${le}`)}</span>;
}

/** Tout ce qu'une agence règle chez un client, au même endroit. `lecture` : agence suspendue, rien ne se modifie. */
function FicheClient({ aCoteDuPanneau, tenantId, client: c, ligne: ligneAVendre, retour, relire, euros, lecture, bloque, etat, onClose, onFormule, onEntrer, onIa, onInviter }: {
  aCoteDuPanneau: boolean; tenantId: string; client: ClientAgence; ligne: LigneAVendre | undefined; retour: 'recu' | 'abandon' | null; relire: () => Promise<void>; euros: (micro: number) => string; lecture: boolean; bloque: boolean; etat: EtatClient; onClose: () => void;
  onFormule: (f: FormuleAgence) => void; onEntrer: () => void; onIa: () => void; onInviter: () => void;
}) {
  const t = useT();
  const ligne = 'flex flex-wrap items-center justify-between gap-3 py-3';
  return (
    <Modale titre={c.nom} onClose={onClose} testId="client-fiche" aCoteDuPanneau={aCoteDuPanneau}>
      <dl className="divide-y divide-ink-100 text-sm">
        <div className={ligne}>
          <div><dt className="text-xs text-ink-500">{t('Numéro WhatsApp', 'WhatsApp number')}</dt><dd className="text-ink-900">{c.numero === null ? t('Pas encore connecté', 'Not connected yet') : c.numero.numero ?? t('Connecté', 'Connected')}</dd></div>
          <Etat etat={etat} />
        </div>
        <div className={ligne}>
          <dt className="text-xs text-ink-500">{t('Formule', 'Plan type')}</dt>
          <dd>
            <select
              value={c.formule}
              disabled={lecture || bloque}
              onChange={(e) => onFormule(e.target.value as FormuleAgence)}
              aria-label={t(`Formule de ${c.nom}`, `Plan of ${c.nom}`)}
              data-testid={`client-formule-${c.id}`}
              className="rounded-controle border border-ink-300 bg-white px-2 py-1 text-sm text-ink-900 disabled:bg-ink-50 disabled:text-ink-400"
            >
              {FORMULES_AGENCE.map((f) => <option key={f} value={f}>{nomDeLOffre(offreDeLaFormule(f), t)}</option>)}
            </select>
            <FormulePayee client={c} />
          </dd>
        </div>
        {ligneAVendre && <LigneDuClient tenantId={tenantId} client={c} ligne={ligneAVendre} retour={retour} lecture={lecture} bloque={bloque} aCoteDuPanneau={aCoteDuPanneau} euros={euros} relire={relire} />}
        <div className={ligne} data-testid={`client-ia-${c.id}`}>
          <div>
            <dt className="text-xs text-ink-500">{t('IA, payée par votre crédit', 'AI, paid from your credit')}</dt>
            <dd className="text-ink-900">
              {c.ia.mode === 'aucune' ? t('Pas d’IA', 'No AI') : c.ia.mode === 'illimite' ? t('Illimitée', 'Unlimited') : c.ia.resteMicroEur > 0
                ? t(`Reste ${euros(c.ia.resteMicroEur)} sur ${euros(c.ia.donneMicroEur)}`, `${euros(c.ia.resteMicroEur)} left of ${euros(c.ia.donneMicroEur)}`)
                : <span className="text-danger-700">{t(`Budget de ${euros(c.ia.donneMicroEur)} épuisé`, `Budget of ${euros(c.ia.donneMicroEur)} used up`)}</span>}
              {c.ia.coutDuMoisMicroEur > 0 && <span className="ml-2 text-ink-500">{t(`${euros(c.ia.coutDuMoisMicroEur)} ce mois-ci`, `${euros(c.ia.coutDuMoisMicroEur)} this month`)}</span>}
            </dd>
          </div>
          {!lecture && <Bouton variante="secondaire" taille="petite" disabled={bloque} onClick={onIa} data-testid={`client-ia-regler-${c.id}`}>{t('Régler l’IA', 'Set the AI')}</Bouton>}
        </div>
        <div className={ligne}>
          <div><dt className="text-xs text-ink-500">{t('Utilisateurs', 'Users')}</dt><dd className="tabular-nums text-ink-900">{c.utilisateurs}</dd></div>
          {!lecture && <Bouton variante="secondaire" taille="petite" disabled={bloque} onClick={onInviter} data-testid={`client-inviter-${c.id}`}>{t('Inviter mon client', 'Invite my client')}</Bouton>}
        </div>
        <div className={ligne}><dt className="text-xs text-ink-500">{t('Code d’espace', 'Workspace code')}</dt><dd className="font-mono text-ink-700">{c.code}</dd></div>
      </dl>
      <div className="mt-4 flex justify-end"><Bouton enCours={bloque} disabled={bloque} onClick={onEntrer}>{t('Ouvrir son espace', 'Open their workspace')}</Bouton></div>
    </Modale>
  );
}

/** Les euros entiers saisis, ou `null` hors des bornes du serveur. */
function eurosSaisis(v: string): number | null {
  const n = Number(v.trim());
  return v.trim() !== '' && Number.isInteger(n) && n >= 1 && n <= BUDGET_IA_MAX_EUROS ? n : null;
}
/** Le réglage prêt à partir, ou `null` tant que rien n'est choisi ou que le montant manque. */
function reglageChoisi(mode: ModeIa | null, montant: string): ReglageIa | null {
  if (mode !== 'budget') return mode === null ? null : { mode };
  const euros = eurosSaisis(montant);
  return euros === null ? null : { mode, euros };
}

/** Le choix de l'IA d'un client. `ajout` : il a déjà un budget, le montant s'y ajoute. */
function ChoixIa({ mode, setMode, montant, setMontant, ajout = null }: {
  mode: ModeIa | null; setMode: (m: ModeIa) => void; montant: string; setMontant: (v: string) => void; ajout?: string | null;
}) {
  const t = useT();
  const libelle: Record<ModeIa, [string, string]> = {
    aucune: [t('Pas d’IA', 'No AI'), t('Ses agents IA ne répondent pas, l’Inbox ne traduit pas.', 'Their AI agents do not answer, the Inbox does not translate.')],
    budget: [t('Un budget', 'A budget'), t('Donné une fois. Au bout, l’IA de ce client s’arrête jusqu’à ce que vous en rajoutiez.', 'Given once. When it runs out, this client’s AI stops until you add more.')],
    illimite: [t('Illimitée', 'Unlimited'), t('Tant que votre crédit n’est pas vide.', 'As long as your credit is not empty.')],
  };
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-xs font-medium text-ink-500">{t('IA, décomptée de votre crédit', 'AI, deducted from your credit')}</legend>
      {MODES_IA.map((m) => (
        <div key={m} className={`rounded-carte border p-3 text-sm ${mode === m ? 'border-brand-500 bg-brand-50' : 'border-ink-200 bg-white'}`}>
          <label className="flex cursor-pointer gap-3">
            <input type="radio" name="ia" value={m} checked={mode === m} onChange={() => setMode(m)} className="mt-1" data-testid={`client-ia-choix-${m}`} />
            <span>
              <span className="block font-semibold text-ink-900">{libelle[m][0]}</span>
              <span className="block text-ink-500">{libelle[m][1]}</span>
            </span>
          </label>
          {m === 'budget' && mode === 'budget' && (
            <div className="mt-2 pl-6">
              <label htmlFor="client-ia-montant" className="mb-1 block text-xs font-medium text-ink-500">
                {ajout === null ? t('Montant, en euros', 'Amount, in euros') : t('Montant à ajouter, en euros', 'Amount to add, in euros')}
              </label>
              <input id="client-ia-montant" inputMode="numeric" value={montant} onChange={(e) => setMontant(e.target.value)} className={`${inputCls} max-w-[10rem]`} data-testid="client-ia-montant" />
              {montant.trim() !== '' && eurosSaisis(montant) === null && (
                <p className="mt-1 text-xs text-danger" data-testid="client-ia-montant-refus">
                  {t(`Un nombre entier, de 1 à ${fmtNum(BUDGET_IA_MAX_EUROS, 'fr')}.`, `A whole number, from 1 to ${fmtNum(BUDGET_IA_MAX_EUROS, 'en')}.`)}
                </p>
              )}
              {ajout !== null && <p className="mt-1 text-xs text-ink-500">{ajout}</p>}
            </div>
          )}
        </div>
      ))}
    </fieldset>
  );
}

function ReglerIaClient({ tenantId, client, euros, onClose, onRegle }: {
  tenantId: string; client: ClientAgence; euros: (micro: number) => string; onClose: () => void; onRegle: () => Promise<void>;
}) {
  const t = useT();
  const [mode, setMode] = useState<ModeIa | null>(client.ia.mode);
  const [montant, setMontant] = useState('');
  const [busy, setBusy] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const choix = reglageChoisi(mode, montant);
  // Sans changement, rien à enregistrer ; un budget en cours, lui, se complète.
  const inchange = mode === client.ia.mode && mode !== 'budget';
  const reste = euros(Math.max(0, client.ia.resteMicroEur));

  async function valider(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (choix === null || inchange || busy) return;
    setBusy(true);
    setErreur(null);
    try {
      await reglerIaClient(tenantId, client.id, choix);
      await onRegle();
    } catch (err) {
      setErreur(messageDe(err, t));
      setBusy(false);
    }
  }

  return (
    <Modale titre={t(`L’IA de ${client.nom}`, `The AI of ${client.nom}`)} onClose={onClose} testId="clients-ia">
      <form onSubmit={(e) => { void valider(e); }} className="space-y-4">
        <ChoixIa
          mode={mode} setMode={setMode} montant={montant} setMontant={setMontant}
          ajout={client.ia.mode === 'budget' ? t(`Il lui reste ${reste}. Ce montant s’y ajoute.`, `They have ${reste} left. This amount is added to it.`) : null}
        />
        {client.ia.mode === 'budget' && client.ia.resteMicroEur > 0 && mode !== 'budget' && (
          <p className="text-sm text-alerte-700" data-testid="client-ia-perte">
            {t(`Le budget en cours (reste ${reste}) sera effacé.`, `The current budget (${reste} left) will be cleared.`)}
          </p>
        )}
        {erreur && <p className="text-sm text-danger" data-testid="client-ia-erreur">{erreur}</p>}
        <div className="flex justify-end gap-2">
          <Bouton type="button" variante="secondaire" onClick={onClose} disabled={busy}>{t('Annuler', 'Cancel')}</Bouton>
          <Bouton type="submit" enCours={busy} disabled={busy || choix === null || inchange} data-testid="client-ia-valider">{t('Enregistrer', 'Save')}</Bouton>
        </div>
      </form>
    </Modale>
  );
}

/** La fenêtre de création : le nom, la formule, puis l'IA. Rien n'y est pré-choisi. */
function CreerClient({ tenantId, vue, prix, onClose, onCree }: {
  tenantId: string; vue: VueOffre | null | undefined; prix: (f: FormuleAgence) => string; onClose: () => void; onCree: (nom: string) => Promise<void>;
}) {
  const t = useT();
  const [nom, setNom] = useState('');
  const [formule, setFormule] = useState<FormuleAgence | null>(null);
  const [mode, setMode] = useState<ModeIa | null>(null);
  const [montant, setMontant] = useState('');
  const ia = reglageChoisi(mode, montant);
  const [busy, setBusy] = useState(false);
  const [erreur, setErreur] = useState<unknown>(null);
  const propre = nom.trim();

  async function valider(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (formule === null || ia === null || propre === '' || busy) return;
    setBusy(true);
    setErreur(null);
    try {
      await creerClient(tenantId, propre, formule, ia);
      await onCree(propre);
    } catch (err) {
      setErreur(err);
      setBusy(false);
    }
  }

  return (
    <Modale titre={t('Créer un client', 'Create a client')} onClose={onClose} testId="clients-creation">
      <form onSubmit={(e) => { void valider(e); }} className="space-y-4">
        <div>
          <label htmlFor="client-nom" className="mb-1 block text-xs font-medium text-ink-500">{t('Nom du client', 'Client name')}</label>
          <input id="client-nom" value={nom} onChange={(e) => setNom(e.target.value)} maxLength={80} required className={inputCls} data-testid="client-nom" />
          <p className="mt-1 text-xs text-ink-500">{t('Pour votre propre WhatsApp, créez un client à votre nom.', 'For your own WhatsApp, create a client under your own name.')}</p>
        </div>
        <fieldset className="space-y-2">
          <legend className="mb-1 text-xs font-medium text-ink-500">{t('Formule', 'Plan type')}</legend>
          {FORMULES_AGENCE.map((f) => (
            <label key={f} className={`flex cursor-pointer gap-3 rounded-carte border p-3 text-sm ${formule === f ? 'border-brand-500 bg-brand-50' : 'border-ink-200 bg-white'}`}>
              <input type="radio" name="formule" value={f} checked={formule === f} onChange={() => setFormule(f)} className="mt-1" data-testid={`client-choix-${f}`} />
              <span>
                <span className="block font-semibold text-ink-900">{nomDeLOffre(offreDeLaFormule(f), t)}</span>
                <span className="block text-ink-500">{detailFormule(f, vue, t)}</span>
                {prix(f) !== '' && <span className="block text-ink-700" data-testid={`client-prix-${f}`}>{prix(f)}</span>}
              </span>
            </label>
          ))}
        </fieldset>
        <ChoixIa mode={mode} setMode={setMode} montant={montant} setMontant={setMontant} />
        <RefusAgence erreur={erreur} testid="client-creation-erreur" />
        <div className="flex justify-end gap-2">
          <Bouton type="button" variante="secondaire" onClick={onClose} disabled={busy}>{t('Annuler', 'Cancel')}</Bouton>
          <Bouton type="submit" enCours={busy} disabled={busy || formule === null || ia === null || propre === ''} data-testid="client-creation-valider">{t('Créer', 'Create')}</Bouton>
        </div>
      </form>
    </Modale>
  );
}

function InviterClient({ tenantId, client, ligneAPrendre, onClose, onInvite }: {
  tenantId: string; client: ClientAgence; ligneAPrendre: boolean; onClose: () => void; onInvite: (email: string, envoye: boolean) => Promise<void>;
}) {
  const t = useT();
  const [email, setEmail] = useState('');
  const [nom, setNom] = useState('');
  const [busy, setBusy] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  async function valider(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setErreur(null);
    try {
      const r = await inviterChezClient(tenantId, client.id, email.trim(), nom.trim());
      await onInvite(email.trim(), r.emailSent !== false);
    } catch (err) {
      setErreur(err instanceof ApiError && err.status === 402
        ? t(`La formule de ${client.nom} n’a plus de place pour un utilisateur. Changez-la dans « Gérer », puis invitez.`,
          `The plan of ${client.nom} has no seat left for another user. Change it under “Manage”, then invite.`)
        : messageDe(err, t));
      setBusy(false);
    }
  }

  const titre = t(`Inviter dans l’espace de ${client.nom}`, `Invite to the workspace of ${client.nom}`);
  return (
    <Modale titre={titre} taille="petite" onClose={onClose} testId="clients-invitation">
      <form onSubmit={(e) => { void valider(e); }} className="space-y-4">
        <p className="text-sm text-ink-500">
          {t('Votre client reçoit un e-mail pour choisir son mot de passe et entrer dans son espace.', 'Your client receives an email to choose their password and enter their workspace.')}
        </p>
        {ligneAPrendre && client.formule === 'pro' && client.numero === null && client.ligne?.etat === null && (
          <p className="text-sm text-ink-700" data-testid="invite-ligne">
            {t('Vous voulez payer ses messages à Meta à sa place ? Fermez, puis choisissez-le dans « Gérer » : ce n’est plus possible une fois son numéro connecté.',
              'Want to pay Meta for their messages yourself? Close this, then choose it under “Manage”: it is no longer possible once their number is connected.')}
          </p>
        )}
        <div>
          <label htmlFor="invite-email" className="mb-1 block text-xs font-medium text-ink-500">{t('Email', 'Email')}</label>
          <input id="invite-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} data-testid="invite-email" />
        </div>
        <div>
          <label htmlFor="invite-nom" className="mb-1 block text-xs font-medium text-ink-500">{t('Prénom (facultatif)', 'First name (optional)')}</label>
          <input id="invite-nom" value={nom} onChange={(e) => setNom(e.target.value)} maxLength={60} className={inputCls} data-testid="invite-nom" />
        </div>
        {erreur && <p className="text-sm text-danger" data-testid="invite-erreur">{erreur}</p>}
        <div className="flex justify-end gap-2">
          <Bouton type="button" variante="secondaire" onClick={onClose} disabled={busy}>{t('Annuler', 'Cancel')}</Bouton>
          <Bouton type="submit" enCours={busy} disabled={busy} data-testid="invite-valider">{t('Inviter', 'Invite')}</Bouton>
        </div>
      </form>
    </Modale>
  );
}
