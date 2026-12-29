'use client';

import { useEffect, useMemo, useState } from 'react';
import { CONNEXION_SANS_CARTE, ParcoursNumero, Question } from '@/components/ParcoursNumero';
import { NumeroExistantParLaLigne } from '@/components/QuiRegleMeta';
import { Squelette } from '@/components/Squelette';
import type { EsConfig } from '@/lib/api';
import { LienRefuse, type ApiConnexionNumero } from '@/lib/api/connexion-numero';
import { useSignalerPageOuverte } from '@/lib/connexion-numero';
import { useT } from '@/lib/i18n';
import type { FiliereNumero, ModeNumero } from '@/lib/partage/parcours-numero';
import { QUESTION_LIGNE_NUMERO } from '@/lib/questions-numero';
import { garderTunnel, lireTunnel } from '@/lib/tunnel-garde';

interface Props {
  tenantId: string;
  /** L'autorité du lien (`apiDuLien`), d'identité stable. */
  api: ApiConnexionNumero;
  /** Le mode d'un lien qui en porte un ; `null` : les questions. */
  choixInitial: ModeNumero | null;
  filiere: FiliereNumero;
  sansNumeroFourni: boolean;
  /** Le nom de l'IA, une fois le lien accepté par le serveur. */
  ia: string | null;
  connecte: boolean;
  /** De retour de chez Meta dans cet onglet, sans être allé au bout (`seReprend`). */
  auRetour: boolean;
  surConnexion(avertissements: string[]): void;
}

/**
 * LE PARCOURS DU NUMÉRO SUR LA PAGE DU LIEN (plan 2026-12-25-tunnel-numero-tous-assistants). Un lien qui porte son mode
 * ouvre son étape, comme avant ; sans mode, la page pose elle-même les questions.
 */
export function ParcoursDuLien(props: Props) {
  if (props.choixInitial === null) return <QuestionsDuLien {...props} />;
  // L'option Crédit WhatsApp payée, sans numéro (lot 3v-2b) : la fenêtre du partenaire, que la configuration du lien ouvre
  // (`solutionId`), en `apporte` et en `fourni` ; sinon la fenêtre de Meta.
  return <ParcoursNumero {...props} parLaLigne="si-ouverte" retour="brancher" />;
}

/** Le délai avant de relire une configuration qui n'est pas arrivée. */
const RELIRE_MS = 3_000;

/**
 * 🔴 LA LIGNE DE CRÉDIT DÉJÀ PAYÉE CHANGE LA QUESTION. Les questions générales mènent presque toutes à la fenêtre de la
 * carte, et Meta refuse ensuite ce numéro sur la ligne (#2494156). Rien ne s'affiche donc avant d'avoir lu la
 * configuration ; payée, l'arbre n'est jamais monté, et seule la question de la console pour cette ligne se pose, ses deux
 * réponses par la fenêtre du partenaire. Garder l'application malgré la ligne reste un geste de la console.
 */
function QuestionsDuLien({ tenantId, api, sansNumeroFourni, ia, connecte, auRetour, surConnexion }: Props) {
  const t = useT();
  const [cfg, setCfg] = useState<EsConfig | null>(null);
  const [reponse, setReponse] = useState<'mien' | 'notre' | null>(null);
  const [occupe, setOccupe] = useState(false);
  useSignalerPageOuverte(tenantId, api, !connecte && cfg !== null);

  useEffect(() => {
    let vivant = true;
    let relance: ReturnType<typeof setTimeout> | undefined;
    const lire = () => {
      api.config().then((c) => {
        if (!vivant) return;
        if ((c.solutionId ?? null) !== null) {
          // Un choix ou des réponses d'avant le paiement ne valent plus. La réponse à la question de la ligne, si : elle ne
          // se donne qu'après. Au retour de Stripe, un numéro fourni vient d'être payé.
          const gardee = new URLSearchParams(window.location.search).get('abonnement') === 'recu' ? 'notre' : lireTunnel(tenantId)?.ligne ?? null;
          garderTunnel(tenantId, { carte: null, reponses: [], choix: null });
          setReponse(gardee);
          // Un numéro déjà attribué reprend où il en était, sans reposer la question.
          if (gardee === null) api.lire().then((r) => { if (vivant && r.numero) setReponse((avant) => avant ?? 'notre'); }).catch(() => {});
        }
        setCfg(c);
      }).catch((err: unknown) => {
        // Refusé, la page dit que le lien a expiré ; en panne, on relit : sans la configuration, on ne sait pas quoi demander.
        if (vivant && !(err instanceof LienRefuse)) relance = setTimeout(lire, RELIRE_MS);
      });
    };
    lire();
    return () => { vivant = false; clearTimeout(relance); };
  }, [tenantId, api]);

  // La configuration lue ici est celle du parcours : une seconde lecture pourrait dire autre chose que la question posée.
  const apiLue = useMemo(() => (cfg === null ? null : { ...api, config: () => Promise.resolve(cfg) }), [api, cfg]);
  if (cfg === null || apiLue === null) return <Squelette forme="carte" />;

  if ((cfg.solutionId ?? null) === null) {
    return (
      <ParcoursNumero tenantId={tenantId} api={apiLue} choixInitial={null} retour="brancher" connecte={connecte} surConnexion={surConnexion}
        sansNumeroFourni={sansNumeroFourni} ia={ia} auRetour={auRetour} />
    );
  }

  const repondre = (r: 'mien' | 'notre') => {
    garderTunnel(tenantId, { ligne: r });
    if (r === 'notre') void api.retenirDestination?.('api').catch(() => {});
    setReponse(r);
  };
  const voie = sansNumeroFourni ? 'mien' : reponse;
  return (
    <>
      <p data-testid="connexion-sans-carte" className="mt-3 text-sm text-ink-700">{t(CONNEXION_SANS_CARTE.fr, CONNEXION_SANS_CARTE.en)}</p>
      {!sansNumeroFourni && (
        <div className="mt-6">
          <Question testid="ligne-numero" texte={QUESTION_LIGNE_NUMERO.texte} choisie={reponse} fige={occupe}
            reponses={(['mien', 'notre'] as const).map((r) => ({ cle: r, libelle: QUESTION_LIGNE_NUMERO[r], choisir: () => repondre(r) }))} />
        </div>
      )}
      {voie === 'mien' && <NumeroExistantParLaLigne surLaPageDuLien tenantId={tenantId} api={apiLue} surConnexion={surConnexion} surOccupe={setOccupe} />}
      {voie === 'notre' && (
        <ParcoursNumero tenantId={tenantId} api={apiLue} choixInitial="fourni" parLaLigne retour="brancher" connecte={connecte}
          surConnexion={surConnexion} surOccupe={setOccupe} ia={ia} />
      )}
    </>
  );
}
