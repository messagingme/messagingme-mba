'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useT } from '@/lib/i18n';
import { cardCls, inputCls } from '@/lib/ui';
import { Bouton } from '@/components/Bouton';
import { MbaNotice } from '@/components/MbaNotice';
import { Mascotte, type EtatMascotte } from '@/components/Mascotte';
import { HorairesEditeur } from '@/components/HorairesEditeur';
import { getSettings, listUserFields, type BusinessHours } from '@/lib/api';
import { Icone } from '@/components/Icone';
import type { NomIcone } from '@/lib/icones';
import { SOCLE_CLES } from '@/lib/fields';
import { creerAgentSimple, terminerAgentSimple, type AgentComplet, type CreationSimple } from '@/lib/api-agent';
import { apercuImport, createFiche, importerDocument, importerSource, listFiches } from '@/lib/api-agent-knowledge';
import { AIDE_AGENT_IA } from '@/lib/partage/aide-connexion';
import { ApiError } from '@/lib/http';

/**
 * LE MODE SIMPLE DE L'AGENT IA (plan `docs/superpowers/plans/2026-12-21-agent-ia-mode-simple.md`, tâche 7).
 *
 * Un chat SCRIPTÉ : trois questions écrites d'avance, des boutons, aucun appel au modèle pendant le parcours (seule la fin
 * fait rédiger l'objectif, côté serveur). L'agent naît au premier affichage, en brouillon, pour que la connaissance
 * s'importe par les routes de l'onglet Base de connaissance. 🔴 La fin l'ACTIVE sans le désigner répondeur (décision de
 * Julien du 2026-12-21) : le message de fin le dit, au mot près.
 */
type Etape = 'creation' | 'connaissance' | 'donnees' | 'transfert' | 'fin';
type Ajout = 'document' | 'site' | 'texte' | 'faq' | null;
interface Source { cle: number; libelle: string; etat: 'en_cours' | 'ok' | 'erreur'; detail: string }

const messageDe = (e: unknown, repli: string): string => (e instanceof Error && e.message ? e.message : repli);

function lireFichier(fichier: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const lecteur = new FileReader();
    lecteur.onload = () => resolve(String(lecteur.result));
    lecteur.onerror = () => reject(new Error('lecture du fichier impossible'));
    lecteur.readAsDataURL(fichier);
  });
}

/** Une bulle de l'assistant, à gauche. */
function Question({ children }: { children: ReactNode }) {
  return <div className="max-w-[85%] self-start rounded-carte rounded-bl-none bg-ink-50 px-4 py-3 text-sm text-ink-900">{children}</div>;
}

/** Une réponse déjà donnée, à droite. */
function Reponse({ children }: { children: ReactNode }) {
  return <div className="max-w-[85%] self-end rounded-carte bg-brand-600 px-4 py-2 text-sm text-white">{children}</div>;
}

export function AgentSimple({ tenantId, onOuvrir, onQuitter }: {
  tenantId: string;
  /** La fin du parcours, ou un brouillon que l'on reprend dans tous ses onglets. */
  onOuvrir: (agent: AgentComplet) => void;
  onQuitter: () => void;
}) {
  const t = useT();
  const [etape, setEtape] = useState<Etape>('creation');
  const [creation, setCreation] = useState<CreationSimple | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [creditManquant, setCreditManquant] = useState(false);
  const [occupe, setOccupe] = useState(false);
  // Question 1
  const [boutiqueCochee, setBoutiqueCochee] = useState(true);
  const [siteSaisi, setSiteSaisi] = useState('');
  const [sitesImportes, setSitesImportes] = useState<string[]>([]);
  const [sources, setSources] = useState<Source[]>([]);
  const [ajout, setAjout] = useState<Ajout>(null);
  const [autreSite, setAutreSite] = useState('');
  const [texteTitre, setTexteTitre] = useState('');
  const [texteCorps, setTexteCorps] = useState('');
  const [question, setQuestion] = useState('');
  const [reponseFaq, setReponseFaq] = useState('');
  const cleSource = useRef(0);
  // Question 2
  const [donnees, setDonnees] = useState<boolean | null>(null);
  /** Les champs créés par l'espace (ni socle, ni HubSpot, ni le lien de suivi) : la carte « Sa fiche » les nomme. */
  const [champsPropres, setChampsPropres] = useState<string[]>([]);
  // Question 3
  const [transfert, setTransfert] = useState<'oui' | 'non' | null>(null);
  const [quand, setQuand] = useState('');
  const [mode, setMode] = useState<'always' | 'business_hours'>('business_hours');
  const [reclamation, setReclamation] = useState('');
  /** `null` : pas encore lues ; `'echec'` : lecture ratée, AUCUN éditeur (des défauts écraseraient les vrais horaires). */
  const [heures, setHeures] = useState<BusinessHours | undefined | null | 'echec'>(null);
  const [horairesOuverts, setHorairesOuverts] = useState(false);
  const [fini, setFini] = useState<AgentComplet | null>(null);

  // L'agent naît UNE fois, même si React monte le composant deux fois en développement.
  const lance = useRef(false);
  useEffect(() => {
    if (lance.current) return;
    lance.current = true;
    void creerAgentSimple(tenantId)
      .then((c) => { setCreation(c); setBoutiqueCochee(c.boutique !== null); setEtape('connaissance'); })
      .catch((e: unknown) => {
        // 🔴 Une API d'avant le mode Simple (Vercel publie la console avant le déploiement de l'API) : un 404 sur la route
        // neuve, dit comme une attente et non comme une panne.
        if (e instanceof ApiError && e.status === 404) {
          setErreur(t('Le mode Simple arrive dans quelques minutes. En attendant, créez votre agent avec « Toutes les options ».', 'Simple mode is arriving in a few minutes. Meanwhile, create your agent with “All options”.'));
          return;
        }
        const m = messageDe(e, t('Création impossible.', 'Unable to create.'));
        setErreur(m);
        setCreditManquant(/crédit|credit/i.test(m));
      });
  }, [tenantId, t]);

  // Les champs de l'espace, lus à la question 2. Au mieux : sans eux, la carte dit seulement « vos champs ».
  useEffect(() => {
    if (etape !== 'donnees') return;
    let vivant = true;
    void listUserFields(tenantId)
      .then((r) => {
        if (!vivant) return;
        setChampsPropres(r.fields
          .filter((c) => !SOCLE_CLES.includes(c.key) && !c.key.startsWith('hs_') && c.key !== 'shopify_lien_suivi')
          .map((c) => c.label));
      })
      .catch(() => undefined);
    return () => { vivant = false; };
  }, [etape, tenantId]);

  // Les horaires de l'espace, lus quand le client veut transférer.
  useEffect(() => {
    if (transfert !== 'oui' || heures !== null) return;
    void getSettings(tenantId).then((s) => setHeures(s.businessHours)).catch(() => setHeures('echec'));
  }, [transfert, heures, tenantId]);

  const agentId = creation?.agent.id ?? null;

  async function suivre(libelle: string, travail: () => Promise<number>): Promise<boolean> {
    const cle = ++cleSource.current;
    setSources((s) => [...s, { cle, libelle, etat: 'en_cours', detail: t('lecture…', 'reading…') }]);
    try {
      const n = await travail();
      setSources((s) => s.map((x) => (x.cle === cle ? { ...x, etat: 'ok', detail: t(`${n} fiche${n > 1 ? 's' : ''}`, `${n} entr${n > 1 ? 'ies' : 'y'}`) } : x)));
      return true;
    } catch (e) {
      setSources((s) => s.map((x) => (x.cle === cle ? { ...x, etat: 'erreur', detail: messageDe(e, t('échec', 'failed')) } : x)));
      return false;
    }
  }

  async function lireSite(url: string): Promise<number> {
    if (agentId === null) return 0;
    const apercu = await apercuImport(tenantId, agentId, url);
    const bilan = await importerSource(tenantId, agentId, apercu.url, apercu.pages.map((p) => p.url));
    setSitesImportes((s) => [...s, url]);
    return bilan.ecrites;
  }

  async function ajouterDocument(fichier: File) {
    if (agentId === null) return;
    setAjout(null);
    setOccupe(true);
    await suivre(fichier.name, async () => (await importerDocument(tenantId, agentId, fichier.name, await lireFichier(fichier))).ecrites);
    setOccupe(false);
  }

  async function ajouterAutre() {
    if (agentId === null) return;
    const que = ajout;
    setAjout(null);
    setOccupe(true);
    let reussi = true;
    if (que === 'site' && autreSite.trim() !== '') {
      reussi = await suivre(autreSite.trim(), () => lireSite(autreSite.trim()));
      if (reussi) setAutreSite('');
    } else if (que === 'texte' && texteCorps.trim() !== '') {
      const titre = texteTitre.trim() || t('Informations', 'Information');
      reussi = await suivre(titre, async () => { await createFiche(tenantId, agentId, { titre, corps: texteCorps.trim() }); return 1; });
      if (reussi) { setTexteTitre(''); setTexteCorps(''); }
    } else if (que === 'faq' && question.trim() !== '' && reponseFaq.trim() !== '') {
      reussi = await suivre(question.trim(), async () => { await createFiche(tenantId, agentId, { titre: question.trim(), corps: reponseFaq.trim() }); return 1; });
      if (reussi) { setQuestion(''); setReponseFaq(''); }
    }
    // Un échec rouvre le formulaire avec ce qui avait été saisi.
    if (!reussi) setAjout(que);
    setOccupe(false);
  }

  async function continuerConnaissance() {
    if (agentId === null || creation === null) return;
    setErreur(null);
    setOccupe(true);
    try {
      const site = creation.boutique !== null ? (boutiqueCochee ? creation.boutique.adresse : '') : siteSaisi.trim();
      if (site !== '' && !sitesImportes.includes(site)) await suivre(site, () => lireSite(site));
      const fiches = await listFiches(tenantId, agentId);
      if (fiches.length === 0) {
        setErreur(t('Votre base de connaissance est encore vide : ajoutez au moins une source que votre agent pourra lire.', 'Your knowledge base is still empty: add at least one source your agent can read.'));
        return;
      }
      setEtape('donnees');
    } catch (e) {
      setErreur(messageDe(e, t('Lecture impossible.', 'Unable to read.')));
    } finally {
      setOccupe(false);
    }
  }

  async function terminer() {
    if (agentId === null || donnees === null || transfert === null) return;
    setErreur(null);
    setOccupe(true);
    try {
      const agent = await terminerAgentSimple(tenantId, agentId, {
        donnees,
        transfert: transfert === 'oui' ? { mode, quand: quand.trim() } : { mode: 'never', reclamation: reclamation.trim() },
      });
      setFini(agent);
      setEtape('fin');
    } catch (e) {
      setErreur(messageDe(e, t('Activation impossible.', 'Unable to activate.')));
    } finally {
      setOccupe(false);
    }
  }

  const etatMascotte: EtatMascotte = etape === 'fin' ? 'content'
    : occupe || etape === 'creation' ? 'reflechit'
      : etape === 'connaissance' && sources.length === 0 ? 'accueil' : 'ecoute';
  const boutique = creation?.boutique ?? null;
  const hubspot = creation?.champsHubspot ?? [];
  const cartesDonnees: Array<{ icone: NomIcone; titre: string; detail: string }> = [
    {
      icone: 'contact', titre: t('Sa fiche', 'Their record'),
      detail: champsPropres.length > 0
        ? t(`Prénom, nom, e-mail, et vos champs : ${champsPropres.slice(0, 6).join(', ')}${champsPropres.length > 6 ? '…' : ''}`, `First name, last name, email, and your fields: ${champsPropres.slice(0, 6).join(', ')}${champsPropres.length > 6 ? '…' : ''}`)
        : t('Prénom, nom, e-mail, et les champs que vous créerez', 'First name, last name, email, and the fields you will create'),
    },
    ...(boutique !== null ? [{ icone: 'boutique' as const, titre: t('Ses commandes récentes', 'Their recent orders'), detail: t('Paiement, produits et expédition de ses cinq dernières commandes', 'Payment, products and shipping of their last five orders') }] : []),
    ...(boutique?.plateforme === 'shopify' ? [{ icone: 'localiser' as const, titre: t('Le lien de suivi de son colis', 'Their parcel tracking link'), detail: t('« Où en est ma commande ? » : l’agent donne le lien de son dernier colis', '“Where is my order?”: the agent gives the link of their last parcel') }] : []),
    ...(hubspot.length > 0 ? [{ icone: 'entreprise' as const, titre: t('Vos champs HubSpot', 'Your HubSpot fields'), detail: `${hubspot.slice(0, 6).join(', ')}${hubspot.length > 6 ? '…' : ''}` }] : []),
  ];
  // L'éditeur ne s'ouvre que sur des horaires LUS (ou absents) : jamais sur une lecture ratée ni en cours.
  const heuresLues = heures !== null && heures !== 'echec';
  const heuresValides: BusinessHours | undefined = heures !== null && heures !== 'echec' ? heures : undefined;
  const sansHoraires = heuresLues && (heuresValides === undefined || Object.values(heuresValides).every((j) => !j || j.closed));
  const lues = sources.filter((x) => x.etat === 'ok').length;
  const pretATerminer = donnees !== null && (transfert === 'non' || (transfert === 'oui' && quand.trim() !== ''));

  return (
    <div className={`${cardCls} flex flex-col gap-0 overflow-hidden p-0`} data-testid="agent-simple">
      <div className="flex items-center justify-between gap-3 border-b border-ink-200 px-4 py-3">
        <div className="flex items-center gap-3">
          <Mascotte etat={etatMascotte} taille={80} suitLeCurseur />
          <div>
            <p className="text-sm font-medium text-ink-900">{t('Votre agent en trois questions', 'Your agent in three questions')}</p>
            <p className="text-xs text-ink-500">{t('Je vous guide, vous répondez. Tout reste modifiable ensuite.', 'I guide you, you answer. Everything stays editable afterwards.')}</p>
          </div>
        </div>
        {etape !== 'fin' && (
          <Bouton variante="discret" taille="petite" data-testid="simple-quitter" onClick={onQuitter} disabled={occupe}>
            {t('Quitter', 'Leave')}
          </Bouton>
        )}
      </div>

      <div className="flex flex-col gap-3 px-4 py-4">
        {etape === 'creation' && !erreur && <Question>{t('Je prépare votre agent…', 'Preparing your agent…')}</Question>}

        {etape !== 'creation' && (
          <Question>
            <p className="font-medium">{t('1. Quelle est votre base de connaissance ?', '1. What is your knowledge base?')}</p>
            <p className="mt-1 text-ink-700">{t('Votre agent répondra à partir de ce qu’il y trouve, et de rien d’autre.', 'Your agent will answer from what it finds there, and nothing else.')}</p>
          </Question>
        )}

        {etape === 'connaissance' && (
          <div className="flex flex-col gap-3 self-stretch">
            {boutique !== null ? (
              <label className="flex items-center gap-3 rounded-controle border border-ink-200 px-3 py-2 text-sm">
                <input type="checkbox" data-testid="simple-boutique" checked={boutiqueCochee} onChange={(e) => setBoutiqueCochee(e.target.checked)} className="h-4 w-4" />
                <span>
                  <span className="font-medium text-ink-900">{t(`Le site de votre boutique ${boutique.plateforme === 'shopify' ? 'Shopify' : 'WooCommerce'}`, `Your ${boutique.plateforme === 'shopify' ? 'Shopify' : 'WooCommerce'} store’s website`)}</span>
                  <span className="block text-xs text-ink-500">{boutique.adresse}</span>
                </span>
              </label>
            ) : (
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium text-ink-900">{t('L’adresse de votre site', 'Your website address')}</span>
                <input data-testid="simple-site" className={inputCls} value={siteSaisi} onChange={(e) => setSiteSaisi(e.target.value)} placeholder="https://www.exemple.fr" />
              </label>
            )}

            {sources.length > 0 && (
              <ul className="flex flex-col gap-1" data-testid="simple-sources">
                {sources.map((s) => (
                  <li key={s.cle} className="flex items-center justify-between gap-3 text-sm">
                    <span className="truncate text-ink-900">{s.libelle}</span>
                    <span className={`shrink-0 text-xs ${s.etat === 'erreur' ? 'text-danger' : 'text-ink-500'}`}>{s.detail}</span>
                  </li>
                ))}
              </ul>
            )}

            <div className="flex flex-wrap gap-2">
              <span className="self-center text-sm font-medium text-ink-700">{t('+ Ajouter', '+ Add')}</span>
              <label className="cursor-pointer">
                <input type="file" className="sr-only" data-testid="simple-ajout-document" accept=".pdf,.doc,.docx,.txt,.csv,.md" disabled={occupe}
                  onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void ajouterDocument(f); }} />
                <span className="inline-flex min-h-11 items-center rounded-controle border border-brand-600 px-3 text-sm font-semibold text-brand-600">{t('Un document (PDF, Word)', 'A document (PDF, Word)')}</span>
              </label>
              <Bouton variante="choix" data-testid="simple-ajout-site" disabled={occupe} onClick={() => setAjout('site')}>{t('Un autre site', 'Another website')}</Bouton>
              <Bouton variante="choix" data-testid="simple-ajout-texte" disabled={occupe} onClick={() => setAjout('texte')}>{t('Un texte', 'A text')}</Bouton>
              <Bouton variante="choix" data-testid="simple-ajout-faq" disabled={occupe} onClick={() => setAjout('faq')}>{t('Une question et sa réponse', 'A question and its answer')}</Bouton>
            </div>

            {ajout === 'site' && (
              <div className="flex flex-wrap gap-2">
                <input data-testid="simple-autre-site" className={`${inputCls} max-w-sm`} value={autreSite} onChange={(e) => setAutreSite(e.target.value)} placeholder="https://" />
                <Bouton data-testid="simple-ajout-valider" onClick={() => void ajouterAutre()} disabled={autreSite.trim() === ''}>{t('Lire ce site', 'Read this site')}</Bouton>
              </div>
            )}
            {ajout === 'texte' && (
              <div className="flex flex-col gap-2">
                <input data-testid="simple-texte-titre" className={inputCls} value={texteTitre} onChange={(e) => setTexteTitre(e.target.value)} placeholder={t('Un titre, par exemple « Horaires et adresse »', 'A title, e.g. “Opening hours and address”')} />
                <textarea data-testid="simple-texte-corps" className={`${inputCls} min-h-24`} value={texteCorps} onChange={(e) => setTexteCorps(e.target.value)} placeholder={t('Collez ou tapez votre texte', 'Paste or type your text')} />
                <Bouton data-testid="simple-ajout-valider" className="self-start" onClick={() => void ajouterAutre()} disabled={texteCorps.trim() === ''}>{t('Ajouter ce texte', 'Add this text')}</Bouton>
              </div>
            )}
            {ajout === 'faq' && (
              <div className="flex flex-col gap-2">
                <input data-testid="simple-faq-question" className={inputCls} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={t('La question, par exemple « Livrez-vous à l’étranger ? »', 'The question, e.g. “Do you ship abroad?”')} />
                <textarea data-testid="simple-faq-reponse" className={`${inputCls} min-h-20`} value={reponseFaq} onChange={(e) => setReponseFaq(e.target.value)} placeholder={t('La réponse', 'The answer')} />
                <Bouton data-testid="simple-ajout-valider" className="self-start" onClick={() => void ajouterAutre()} disabled={question.trim() === '' || reponseFaq.trim() === ''}>{t('Ajouter', 'Add')}</Bouton>
              </div>
            )}

            <Bouton data-testid="simple-continuer" className="self-end" enCours={occupe} disabled={occupe} onClick={() => void continuerConnaissance()}>
              {t('Continuer', 'Continue')}
            </Bouton>
          </div>
        )}

        {(etape === 'donnees' || etape === 'transfert' || etape === 'fin') && (
          <>
            <Reponse>{t(`${lues} source${lues > 1 ? 's' : ''} lue${lues > 1 ? 's' : ''}`, `${lues} source${lues > 1 ? 's' : ''} read`)}</Reponse>
            <Question>
              <p className="font-medium">{t('2. Votre agent peut-il utiliser ce que vous savez de chaque client ?', '2. Can your agent use what you know about each customer?')}</p>
              <p className="mt-1 text-ink-700">{t('Il lira la fiche du client qui lui écrit, et lui seul, avant de répondre.', 'It will read the record of the customer writing to it, and only theirs, before answering.')}</p>
            </Question>
          </>
        )}

        {etape === 'donnees' && (
          <div className="flex flex-col gap-3 self-stretch">
            <div className="grid gap-2 sm:grid-cols-2" data-testid="simple-cartes-donnees">
              {cartesDonnees.map((c) => (
                <div key={c.titre} className="flex items-start gap-3 rounded-controle border border-brand-100 bg-brand-50 px-3 py-3 text-sm">
                  <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white text-brand-600"><Icone nom={c.icone} /></span>
                  <span>
                    <span className="block font-medium text-ink-900">{c.titre}</span>
                    <span className="block text-xs text-ink-700">{c.detail}</span>
                  </span>
                </div>
              ))}
            </div>
            <div className="flex gap-2 self-end">
              <Bouton variante="choix" data-testid="simple-donnees-non" onClick={() => { setDonnees(false); setEtape('transfert'); }}>{t('Non', 'No')}</Bouton>
              <Bouton data-testid="simple-donnees-oui" onClick={() => { setDonnees(true); setEtape('transfert'); }}>{t('Oui', 'Yes')}</Bouton>
            </div>
          </div>
        )}

        {(etape === 'transfert' || etape === 'fin') && (
          <>
            <Reponse>{donnees ? t('Oui, il peut lire la fiche', 'Yes, it can read the record') : t('Non', 'No')}</Reponse>
            <Question>
              <p className="font-medium">{t('3. Votre agent doit-il passer certaines conversations à un humain ?', '3. Should your agent hand some conversations over to a person?')}</p>
            </Question>
          </>
        )}

        {etape === 'transfert' && (
          <div className="flex flex-col gap-3 self-stretch">
            <div className="flex gap-2 self-end">
              <Bouton variante={transfert === 'non' ? 'principal' : 'choix'} data-testid="simple-transfert-non" onClick={() => setTransfert('non')}>{t('Non', 'No')}</Bouton>
              <Bouton variante={transfert === 'oui' ? 'principal' : 'choix'} data-testid="simple-transfert-oui" onClick={() => setTransfert('oui')}>{t('Oui', 'Yes')}</Bouton>
            </div>
            {transfert === 'oui' && (
              <>
                <label className="flex flex-col gap-1 text-sm">
                  <span className="font-medium text-ink-900">{t('Lesquelles ? Décrivez-les simplement.', 'Which ones? Describe them simply.')}</span>
                  <textarea data-testid="simple-quand" className={`${inputCls} min-h-20`} value={quand} onChange={(e) => setQuand(e.target.value)}
                    placeholder={t('Par exemple : une réclamation, une demande de remboursement, un client qui veut parler à quelqu’un.', 'For example: a complaint, a refund request, a customer who wants to talk to someone.')} />
                </label>
                <div className="flex flex-col gap-2 text-sm">
                  <span className="font-medium text-ink-900">{t('Quand votre équipe peut-elle les prendre ?', 'When can your team take them?')}</span>
                  <div className="flex flex-wrap gap-2">
                    <Bouton variante={mode === 'always' ? 'principal' : 'choix'} data-testid="simple-mode-toujours" onClick={() => setMode('always')}>{t('Toujours', 'Always')}</Bouton>
                    <Bouton variante={mode === 'business_hours' ? 'principal' : 'choix'} data-testid="simple-mode-horaires" onClick={() => setMode('business_hours')}>{t('Pendant nos heures d’ouverture', 'During our business hours')}</Bouton>
                    {mode === 'business_hours' && heuresLues && !sansHoraires && (
                      <Bouton variante="discret" data-testid="simple-horaires-modifier" onClick={() => setHorairesOuverts((o) => !o)}>
                        {horairesOuverts ? t('Fermer les horaires', 'Close hours') : t('Voir et modifier les horaires', 'See and edit the hours')}
                      </Bouton>
                    )}
                  </div>
                  {mode === 'business_hours' && heures === 'echec' && (
                    <p data-testid="simple-horaires-illisibles" className="text-xs text-danger">
                      {t('Vos heures d’ouverture n’ont pas pu être lues : réglez-les dans Paramètres, puis revenez.', 'Your business hours could not be read: set them in Settings, then come back.')}
                    </p>
                  )}
                  {mode === 'business_hours' && heuresLues && sansHoraires && (
                    <p className="text-xs text-ink-700">{t('Vos heures d’ouverture ne sont pas encore réglées : indiquez-les ici.', 'Your business hours are not set yet: enter them here.')}</p>
                  )}
                  {mode === 'business_hours' && heuresLues && (horairesOuverts || sansHoraires) && (
                    <HorairesEditeur tenantId={tenantId} initial={heuresValides} />
                  )}
                </div>
              </>
            )}
            {transfert === 'non' && (
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium text-ink-900">{t('Alors, que doit dire votre agent à un client qui a une réclamation ou qui demande un conseiller ?', 'Then what should your agent tell a customer with a complaint, or who asks for an advisor?')}</span>
                <textarea data-testid="simple-reclamation" className={`${inputCls} min-h-20`} value={reclamation} onChange={(e) => setReclamation(e.target.value)}
                  placeholder={t('Par exemple : écrivez-nous à sav@votre-boutique.fr, nous répondons sous 48 h.', 'For example: email us at support@your-store.com, we answer within 48 hours.')} />
                <span className="text-xs text-ink-500">{t('Votre agent le recopiera mot pour mot.', 'Your agent will copy it word for word.')}</span>
              </label>
            )}
            {transfert !== null && (
              <Bouton data-testid="simple-terminer" className="self-end" enCours={occupe} disabled={occupe || !pretATerminer} onClick={() => void terminer()}>
                {t('Terminer et activer', 'Finish and activate')}
              </Bouton>
            )}
          </div>
        )}

        {etape === 'fin' && fini !== null && (
          <>
            <Reponse>{transfert === 'oui' ? t('Oui, certaines', 'Yes, some') : t('Non', 'No')}</Reponse>
            <div data-testid="simple-fin" className="flex flex-col gap-3 self-start">
              <Question>
                {t(
                  'Votre agent est prêt et actif. Il répondra à vos clients dès que vous l’aurez placé dans un scénario ou désigné comme répondeur.',
                  'Your agent is ready and active. It will answer your customers as soon as you place it in a scenario or set it as the responder.',
                )}
                {' '}
                <a href={t(AIDE_AGENT_IA.fr, AIDE_AGENT_IA.en)} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-600 underline">
                  {t('Comment faire', 'How to do it')}
                </a>
              </Question>
              <Bouton data-testid="simple-ouvrir" className="self-start" onClick={() => onOuvrir(fini)}>{t('Voir mon agent', 'See my agent')}</Bouton>
            </div>
          </>
        )}

        {erreur && (
          <MbaNotice kind="error" testid="simple-erreur">
            {erreur}
            {creditManquant && (
              <> {' '}<Link href="/offre?tab=credit" className="font-medium underline">{t('Recharger le crédit IA', 'Top up AI credit')}</Link></>
            )}
          </MbaNotice>
        )}
      </div>
    </div>
  );
}
