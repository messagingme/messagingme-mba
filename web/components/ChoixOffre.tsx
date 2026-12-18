'use client';

import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import Link from 'next/link';
import { Bouton, classesBouton } from '@/components/Bouton';
import { Icone } from '@/components/Icone';
import { useT } from '@/lib/i18n';
import { abandonnerEssai, demarrerEssai, payerPro } from '@/lib/api/offre';
import { ApiError, erreurDeChargement } from '@/lib/http';
import { essaiOffert, type VueOffre } from '@/lib/offre';
import { relireOffre } from '@/lib/use-offre';
import { CARTES_OFFRE, QUESTION_OFFRE, type FormuleChoisie } from '@/lib/questions-numero';

/**
 * LA FORMULE, AU PREMIER ÉCRAN D'UN ESPACE NEUF (lot 3b, Julien, 2026-11-09). Les cartes de la vitrine, à ses mots
 * (`CARTES_OFFRE`), chacune avec le geste de la console :
 * - Free : la suite d'aujourd'hui, « Qui paie vos messages à Meta ? » (`surFree`) ;
 * - Solo (Julien, 2026-12-17 : « il faut aussi intégrer l'offre Solo ») : seulement quand il est en vente (`prixSolo` et
 *   la colonne `solo` de la grille, que le serveur ne rend qu'avec ses prix Stripe posés), payé sur la page de Stripe ;
 * - Pro : la page de Stripe, mensuelle, avec l'essai quand l'espace y a droit (décision de Julien du 2026-11-10 :
 *   « Stripe direct, puis le numéro ») ; le retour de Stripe ramène au numéro (`suiteApresPro`). Un Pro qui n'est pas en
 *   vente (prix non posé, 404 ou 503) se demande au Support, comme sur la page de l'offre ;
 * - Business et Entreprise : le formulaire de contact de la console, son sujet prérempli.
 *
 * EN CARROUSEL (Julien, 2026-12-17) : Free, Solo et Pro côte à côte, Business et Entreprise à leur droite, hors du cadre ;
 * qui fait défiler sait qu'elles existent. Free choisie, les autres cartes s'effacent, la sienne glisse au milieu et passe
 * au vert, puis devient l'étape 1 faite (« Formule Free choisie ») par une transition de vue du navigateur : le même nom
 * de transition (`NOM_TRANSITION`) sur la carte et sur l'étape, « on ne doit pas avoir l'impression de changer d'écran ».
 *
 * L'ESSAI SANS CARTE (Julien, 2026-12-17 : « le mec choisit sa formule, 1 semaine gratos pour solo, 2 semaines pour pro »,
 * sans carte, sans écran Stripe) : à un espace qui y a droit, sur une API qui sait l'ouvrir (`essaiOffert`), « Essayer
 * Solo 7 jours » et « Essayer Pro 14 jours » ouvrent l'essai d'un appel, puis la carte fait le même effet que la Free et
 * devient l'étape 1 (`surEssai`). Sinon la formule se paie sur la page de Stripe, comme avant.
 */
export const NOM_TRANSITION = 'etape-formule';
/** Le temps où les autres cartes s'effacent et la choisie glisse, avant de devenir l'étape 1. */
const SORTIE_MS = 450;

export function ChoixOffre({ tenantId, vue, surFree, surEssai }: {
  tenantId: string; vue: VueOffre; surFree: () => void;
  /** L'essai sans carte vient de s'ouvrir : sa formule et sa fin, que l'étape 1 dit (nulle : il attend le numéro). */
  surEssai: (formule: 'pro' | 'solo', finLe: string | null) => void;
}) {
  const t = useT();
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [proIndisponible, setProIndisponible] = useState(vue.prixPro === null);
  /** La formule choisie (Free, ou un essai ouvert), le temps de son effet : les autres cartes s'effacent, la sienne glisse (`decalage`, en px). */
  const [partie, setPartie] = useState<{ offre: FormuleChoisie; decalage: number } | null>(null);
  const rail = useRef<HTMLDivElement>(null);
  const essai = vue.essai?.possible === true;
  const sansCarte = essaiOffert(vue);
  const joursSolo = vue.essai?.joursSolo ?? 7;
  const soloEnVente = vue.grille.solo !== undefined && vue.prixSolo !== null;
  const cartes = CARTES_OFFRE.filter((c) => c.offre !== 'solo' || soloEnVente);
  // Les formules qu'on voit sans défiler : Free, Solo (en vente) et Pro.
  const visibles = cartes.filter((c) => c.offre === 'free' || c.offre === 'solo' || c.offre === 'pro').length;

  /** La formule se paie sur la page de Stripe ; sur une API d'avant l'essai sans carte, l'essai du Pro s'y ouvre. */
  async function payer(formule: 'pro' | 'solo'): Promise<void> {
    setEnCours(true);
    setErreur(null);
    try {
      window.location.assign((await payerPro(tenantId, 'mois', formule)).url);
    } catch (err) {
      setEnCours(false);
      if (err instanceof ApiError && (err.status === 404 || err.status === 503)) { setProIndisponible(true); return; }
      setErreur(erreurDeChargement(err, t));
    }
  }

  /** L'essai sans carte : un appel, puis l'effet de la carte ; un refus se dit, rien ne bouge. Sinon, le paiement. */
  async function essayer(formule: 'pro' | 'solo'): Promise<void> {
    if (!sansCarte) { await payer(formule); return; }
    setEnCours(true);
    setErreur(null);
    try {
      const r = await demarrerEssai(tenantId, formule);
      // Une réponse sans fin lisible : l'essai est ouvert, l'offre relue le dira (jamais « Invalid Date » à l'étape 1).
      // Une fin NULLE est lisible : l'essai attend la connexion du numéro (2026-12-18).
      if ((r.formule !== 'pro' && r.formule !== 'solo') || (r.finLe !== null && (typeof r.finLe !== 'string' || Number.isNaN(Date.parse(r.finLe))))) {
        await relireOffre(tenantId);
        setEnCours(false);
        return;
      }
      setEnCours(false);
      partir(formule, () => surEssai(r.formule, r.finLe));
    } catch (err) {
      setEnCours(false);
      setErreur(erreurDeChargement(err, t));
    }
  }

  /** L'effet, puis l'étape 1 faite (`suite`). Sans animation pour qui la refuse, ni transition de vue là où elle manque. */
  function partir(offre: FormuleChoisie, suite: () => void): void {
    if (partie) return;
    const sansAnimation = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const doc = document as Document & { startViewTransition?: (maj: () => void) => unknown };
    const passer = () => {
      if (sansAnimation || typeof doc.startViewTransition !== 'function') { suite(); return; }
      doc.startViewTransition(() => { flushSync(suite); });
    };
    if (sansAnimation) { passer(); return; }
    const cadre = rail.current?.getBoundingClientRect();
    const carte = rail.current?.querySelector<HTMLElement>(`[data-carte-offre="${offre}"]`)?.getBoundingClientRect();
    const decalage = cadre && carte ? (cadre.left + cadre.width / 2) - (carte.left + carte.width / 2) : 0;
    setPartie({ offre, decalage });
    window.setTimeout(passer, SORTIE_MS);
  }
  /**
   * La Free. Pendant un essai EN ATTENTE du numéro (2026-12-18), elle l'efface d'abord chez le serveur : sans cela, l'espace
   * garderait la formule essayée. Un refus se dit, rien ne bouge.
   */
  const choisirFree = () => {
    if (vue.essai?.enAttente !== true) { partir('free', surFree); return; }
    setEnCours(true);
    setErreur(null);
    abandonnerEssai(tenantId).then(
      async () => { await relireOffre(tenantId); setEnCours(false); partir('free', surFree); },
      (err: unknown) => { setEnCours(false); setErreur(erreurDeChargement(err, t)); },
    );
  };

  const geste = (offre: FormuleChoisie) => {
    if (offre === 'free') {
      return <Bouton type="button" variante="secondaire" className="w-full" disabled={enCours || partie !== null} onClick={choisirFree} data-testid="offre-choisir-free">{t('Continuer avec Free', 'Continue with Free')}</Bouton>;
    }
    if (offre === 'solo') {
      return (
        <Bouton type="button" variante="secondaire" className="w-full" enCours={enCours} disabled={enCours || partie !== null} onClick={() => { void essayer('solo'); }} data-testid="offre-choisir-solo">
          {sansCarte ? t(`Essayer Solo ${joursSolo} jours`, `Try Solo for ${joursSolo} days`) : t('Passer en Solo', 'Switch to Solo')}
        </Bouton>
      );
    }
    if (offre === 'pro') {
      return proIndisponible ? (
        <Link href="/support?sujet=pro" className={classesBouton('principal', 'normale', 'w-full')} data-testid="offre-choisir-pro-support">{t('Passer en Pro', 'Switch to Pro')}</Link>
      ) : (
        <Bouton type="button" className="w-full" enCours={enCours} disabled={enCours || partie !== null} onClick={() => { void essayer('pro'); }} data-testid="offre-choisir-pro">
          {essai ? t('Essayer Pro 14 jours', 'Try Pro for 14 days') : t('Passer en Pro', 'Switch to Pro')}
        </Bouton>
      );
    }
    return (
      <Link href={`/support?sujet=${offre}`} className={classesBouton('secondaire', 'normale', 'w-full')} data-testid={`offre-choisir-${offre}`}>
        {t('Nous contacter', 'Contact us')}
      </Link>
    );
  };

  const ecart = 12; // gap-3
  return (
    <section data-testid="choix-offre" className="mt-6 rounded-carte border border-ink-200 bg-white p-5">
      <div className={`transition-opacity duration-300 motion-reduce:transition-none ${partie ? 'opacity-0' : ''}`}>
        <h2 className="text-base font-semibold text-ink-900">{t(QUESTION_OFFRE.texte.fr, QUESTION_OFFRE.texte.en)}</h2>
        <p className="mt-1 text-xs"><a href={t(QUESTION_OFFRE.tarifs.fr, QUESTION_OFFRE.tarifs.en)} target="_blank" rel="noopener" className="font-semibold text-ink-900 underline" data-testid="offre-comparer">{t(QUESTION_OFFRE.precision.fr, QUESTION_OFFRE.precision.en)}</a></p>
      </div>
      {/* Le carrousel : chaque formule en colonne, la carte et son geste dessous ; Business et Entreprise hors du cadre, à
          droite. Au téléphone, une carte et demie se voit, le reste au doigt. */}
      <div
        ref={rail}
        data-testid="offre-carrousel"
        className={`mt-4 flex snap-x snap-mandatory gap-3 pb-2 ${partie ? 'overflow-hidden' : 'overflow-x-auto'}`}
      >
        {cartes.map((c) => {
          const choisie = partie?.offre === c.offre;
          const effacee = partie !== null && !choisie;
          return (
            <div
              key={c.offre}
              data-carte-offre={c.offre}
              className={`grid w-[var(--largeur)] shrink-0 snap-start grid-rows-[1fr_auto] gap-3 transition-all duration-300 ease-out motion-reduce:transition-none max-sm:w-[70%] ${effacee ? 'pointer-events-none scale-95 opacity-0' : ''}`}
              style={{
                ['--largeur' as string]: `calc((100% - ${(visibles - 1) * ecart}px) / ${visibles})`,
                ...(choisie ? { transform: `translateX(${partie.decalage}px)` } : {}),
              }}
            >
              <div
                data-testid={`carte-offre-${c.offre}`}
                className={`rounded-carte border p-4 transition-colors duration-300 ${choisie ? 'border-succes-200 bg-succes-50' : c.offre === 'pro' ? 'border-ink-900' : 'border-ink-200'}`}
                style={choisie ? { viewTransitionName: NOM_TRANSITION } : undefined}
              >
                {/* L'essai, seulement à un espace qui y a droit (jaune 2 de la relecture) ; celui du Solo et « Sans carte
                    bancaire » quand l'API ouvre l'essai sans carte (2026-12-17). */}
                {(() => {
                  const badge = c.offre === 'solo'
                    ? (sansCarte ? t(`${joursSolo} jours d’essai gratuit`, `${joursSolo}-day free trial`) : null)
                    : c.badge && (c.offre !== 'pro' || essai) ? t(c.badge.fr, c.badge.en) : null;
                  if (badge === null) return null;
                  return (
                    <p className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span data-testid="carte-offre-essai" className="inline-block rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-700">{badge}</span>
                      {sansCarte && (c.offre === 'pro' || c.offre === 'solo') && (
                        <span data-testid="offre-sans-carte" className="text-xs font-semibold text-ink-700">{t('Sans carte bancaire', 'No credit card')}</span>
                      )}
                    </p>
                  );
                })()}
                <div className="text-sm font-semibold text-ink-900">{t(c.titre.fr, c.titre.en)}</div>
                <p className="mt-1 text-2xl font-bold text-ink-900">{t(c.prix.fr, c.prix.en)}</p>
                {c.unite && <p className="text-xs text-ink-500">{t(c.unite.fr, c.unite.en)}</p>}
                {c.note && <p className="mt-3 border-t border-ink-100 pt-2 text-xs text-ink-700">{t(c.note.fr, c.note.en)}</p>}
                <ul className="mt-2 space-y-1 text-sm text-ink-700">
                  {c.plus.map((p) => (
                    <li key={p.fr} className="flex gap-2"><Icone nom="valide" taille="ligne" className="mt-0.5 shrink-0 text-succes" titre={t('Pour', 'For')} />{t(p.fr, p.en)}</li>
                  ))}
                  {c.moins.map((m) => (
                    <li key={m.fr} className="flex gap-2"><Icone nom="refuse" taille="ligne" className="mt-0.5 shrink-0 text-ink-500" titre={t('Contre', 'Against')} />{t(m.fr, m.en)}</li>
                  ))}
                </ul>
              </div>
              <div className={`transition-opacity duration-300 ${choisie ? 'opacity-0' : ''}`}>{geste(c.offre)}</div>
            </div>
          );
        })}
      </div>
      {erreur && <p className="mt-3 rounded-controle bg-danger-50 px-3 py-2 text-sm text-danger-700">{erreur}</p>}
    </section>
  );
}
