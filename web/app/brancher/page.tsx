'use client';

import { useEffect, useMemo, useState } from 'react';
import { Logo } from '@/components/Logo';
import { LocaleToggle } from '@/components/LocaleToggle';
import { TitrePage, IntroPage } from '@/components/TitrePage';
import { Squelette } from '@/components/Squelette';
import { ParcoursDuLien } from '@/components/ParcoursDuLien';
import { MesureEntree } from '@/components/MesureEntree';
import { noterEtape } from '@/lib/mesure';
import { useT, ZoneLangue } from '@/lib/i18n';
import { useMarque } from '@/lib/marque-contexte';
import { connexionFinie, lireLien, CLE_JETON_LIEN, type LienLu } from '@/lib/lien-numero';
import { apiDuLien, LienRefuse } from '@/lib/api/connexion-numero';
import { oublierTunnel } from '@/lib/tunnel-garde';

/**
 * « /brancher » (lot 3c, spec `docs/superpowers/specs/2026-10-06-lien-attente-abonnement-design.md`) : la connexion du
 * numéro WhatsApp, ouverte par le lien que donne l'IA du client, quelle qu'elle soit. 🔴 LE CLIENT NE PASSE JAMAIS PAR LA CONSOLE (décision de
 * Julien du 2026-10-06) : pas de coquille, pas de session, seulement le jeton du lien.
 *
 * Le jeton voyage après le `#` : le navigateur ne l'envoie à aucun serveur, il n'apparaît dans aucun journal ni dans
 * aucun en-tête `Referer`. La page le range dans l'onglet (`sessionStorage`), l'efface de la barre d'adresse, et
 * l'envoie en Bearer sur chaque appel ; le serveur le vérifie à chaque fois (`adminOuLien`).
 *
 * Le lien ne porte plus de mode (2026-12-25) : la page pose alors les questions de la console. Un lien d'avant, avec le
 * sien, ouvre son étape comme avant.
 */
export default function BrancherPage() {
  const t = useT();
  /** `undefined` : pas encore lu ; `null` : aucun lien utilisable. */
  const [lien, setLien] = useState<{ jeton: string; lu: LienLu } | null | undefined>(undefined);
  const [refuse, setRefuse] = useState(false);
  /** Le serveur a accepté le lien (une lecture de l'état réussie). 🔴 Avant, le nom qu'il porte n'est pas affiché : un lien fabriqué écrirait ce qu'il veut. */
  const [accepte, setAccepte] = useState(false);
  const [connecte, setConnecte] = useState(false);
  /** Relié, mais Meta ne l'a pas encore activé : ce n'est pas « connecté », la vérification reste à finir. */
  const [aActiver, setAActiver] = useState(false);
  const [avertissements, setAvertissements] = useState<string[]>([]);
  /** Venu de la console ouverte sous le domaine propre d'une agence (0383), où Meta n'ouvre pas sa fenêtre ; sinon, d'une IA. */
  const [venuDeLaConsole, setVenuDeLaConsole] = useState(false);
  const domainePropre = useMarque().marque?.domainePropre ?? null;

  useEffect(() => {
    setVenuDeLaConsole(new URLSearchParams(window.location.search).get('retour') === 'console');
    let jeton = window.location.hash.slice(1);
    if (jeton) {
      try { window.sessionStorage.setItem(CLE_JETON_LIEN, jeton); } catch { /* onglet sans stockage : le jeton vit en mémoire */ }
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    } else {
      try { jeton = window.sessionStorage.getItem(CLE_JETON_LIEN) ?? ''; } catch { jeton = ''; }
    }
    const lu = jeton ? lireLien(jeton) : null;
    setLien(lu ? { jeton, lu } : null);
  }, []);

  const api = useMemo(() => (lien ? apiDuLien(lien.lu.tenantId, lien.jeton) : null), [lien]);
  const filiere = lien?.lu.filiere ?? 'api';
  const tenantId = lien?.lu.tenantId;
  /** `null` : « votre IA ». */
  const ia = accepte && !refuse ? lien?.lu.ia ?? null : null;

  // L'état de la connexion, relu toutes les trois secondes jusqu'à la connexion : c'est lui qui dit « connecté », et
  // un 401 (lien expiré, révoqué, forgé) fait redemander le lien.
  useEffect(() => {
    if (!api || connecte || refuse) return undefined;
    let vivant = true;
    // Déjà connecté à la première lecture : le lien est rouvert après coup, ce n'est pas l'étape `numero_connecte`.
    let premiere = true;
    const lire = () => {
      api.etat().then((r) => {
        if (!vivant) return;
        setAccepte(true);
        setAActiver(r.etat.connecte?.aActiver === true);
        if (connexionFinie(r.etat, filiere)) {
          setConnecte(true);
          if (!premiere) noterEtape('numero_connecte');
        }
        premiere = false;
      }).catch((err: unknown) => {
        if (vivant && err instanceof LienRefuse) setRefuse(true);
      });
    };
    lire();
    const minuterie = setInterval(lire, 3_000);
    return () => { vivant = false; clearInterval(minuterie); };
  }, [api, filiere, connecte, refuse]);
  // Le numéro connecté, les réponses gardées dans l'onglet n'ont plus rien à reprendre, comme dans la console.
  useEffect(() => { if (connecte && tenantId) oublierTunnel(tenantId); }, [connecte, tenantId]);

  return (
    <>
    <ZoneLangue><main className="relative flex min-h-screen items-start justify-center px-4 py-12">
      <div className="absolute end-4 top-4"><LocaleToggle /></div>
      <div className="w-full max-w-formulaire">
        <Logo className="mx-auto mb-6 h-9 w-auto" />
        <TitrePage>{t('Connecter WhatsApp', 'Connect WhatsApp')}</TitrePage>
        {lien === undefined ? (
          <Squelette forme="carte" />
        ) : lien === null || refuse || !api ? (
          <p data-testid="brancher-sans-lien" className="mt-6 rounded-carte border border-ink-200 bg-white p-5 text-sm text-ink-700">
            {venuDeLaConsole ? t('Cette page a expiré. Revenez à votre console et recommencez la connexion.', 'This page has expired. Go back to your console and start the connection again.') : t(
              'Ce lien a expiré ou ne vaut plus. Redemandez-en un à votre IA : elle vous en donnera un nouveau.',
              'This link has expired or is no longer valid. Ask your AI for one: it will give you a new link.',
            )}
          </p>
        ) : connecte ? (
          <div data-testid="brancher-connecte" className="mt-6 rounded-carte border border-ink-200 bg-white p-5">
            <div className="text-lg font-semibold text-ink-900">{t('Votre numéro WhatsApp est connecté', 'Your WhatsApp number is connected')}</div>
            {/* Le retour mène au domaine que l'agence a prouvé, jamais à une adresse lue dans la page ou d'où vient l'onglet. */}
            {venuDeLaConsole && domainePropre ? (
              <a data-testid="brancher-retour" href={`https://${domainePropre}`} className="mt-2 inline-block text-sm font-medium text-brand-600 underline">{t('Revenir à ma console', 'Back to my console')}</a>
            ) : (
              <p className="mt-1 text-sm text-ink-500">{venuDeLaConsole ? t('C’est bon, retournez dans votre console.', 'All set, go back to your console.') : ia
                ? t('C’est bon, retournez dans {ia}.', 'All set, go back to {ia}.').replace('{ia}', ia)
                : t('C’est bon, retournez voir votre IA.', 'All set, go back to your AI.')}</p>
            )}
          </div>
        ) : (
          <>
            {!venuDeLaConsole && <IntroPage>{ia
              ? t('La connexion de votre numéro WhatsApp, ouverte par {ia}.', 'Your WhatsApp number connection, opened by {ia}.').replace('{ia}', ia)
              : t('La connexion de votre numéro WhatsApp, ouverte par votre IA.', 'Your WhatsApp number connection, opened by your AI.')}</IntroPage>}
            {aActiver && (
              <p data-testid="brancher-a-activer" className="mt-4 rounded-controle bg-alerte-50 px-3 py-2 text-xs text-alerte-700">
                {venuDeLaConsole ? t('Votre numéro est relié, mais Meta ne l’a pas encore activé : la vérification n’est pas allée au bout. Votre console vous dit comment la terminer.', 'Your number is linked, but Meta has not activated it yet: verification did not complete. Your console tells you how to finish it.') : ia ? t(
                  'Votre numéro est relié, mais Meta ne l’a pas encore activé : la vérification n’est pas allée au bout. {ia} vous dira comment la terminer.',
                  'Your number is linked, but Meta has not activated it yet: verification did not complete. {ia} will tell you how to finish it.',
                ).replace('{ia}', ia) : t(
                  'Votre numéro est relié, mais Meta ne l’a pas encore activé : la vérification n’est pas allée au bout. Votre IA vous dira comment la terminer.',
                  'Your number is linked, but Meta has not activated it yet: verification did not complete. Your AI will tell you how to finish it.',
                )}
              </p>
            )}
            <ParcoursDuLien
              tenantId={lien.lu.tenantId}
              api={api}
              choixInitial={lien.lu.mode}
              filiere={lien.lu.filiere}
              sansNumeroFourni={lien.lu.sansVente}
              ia={ia}
              connecte={connecte}
              // « Connecté » vient de l'état relu, pas de la fin de la fenêtre : un compte relié sans numéro n'est pas connecté.
              surConnexion={setAvertissements}
            />
          </>
        )}
        {avertissements.length > 0 && (
          <p data-testid="avertissements-connexion" className="mt-4 rounded-controle bg-alerte-50 px-3 py-2 text-xs text-alerte-700">
            {t('À savoir', 'Note')} : {avertissements.join(' · ')}
          </p>
        )}
      </div>
    </main></ZoneLangue>
    {lien && !refuse && <MesureEntree page="/brancher" />}
    </>
  );
}
