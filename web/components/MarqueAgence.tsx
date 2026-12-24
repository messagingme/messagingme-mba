'use client';

import { useCallback, useState, type FormEvent } from 'react';
import { Bouton } from '@/components/Bouton';
import { MbaNotice } from '@/components/MbaNotice';
import { Squelette } from '@/components/Squelette';
import { lireMarque, publierMarque, type MarqueAgence as Marque, type VersionMarque } from '@/lib/api/clients';
import { ApiError } from '@/lib/http';
import { useT } from '@/lib/i18n';
import { dataUrlBase64Length, resizeToDataUrl } from '@/lib/image';
import { cardCls, inputCls } from '@/lib/ui';
import { useChargement } from '@/lib/use-chargement';

/** Le plus grand côté du logo envoyé. Un PNG de photo dépasse le poids que le serveur accepte : à 240 px, aucun ne le peut. */
const COTES_LOGO = [480, 240] as const;
/** 512 Ko, en caractères base64 (`LOGO_MAX`, `src/agences/marque.ts`). */
const LOGO_MAX_BASE64 = (512 * 1024 * 4) / 3;

/**
 * L'ONGLET « MA MARQUE » D'UNE AGENCE (0377) : ce que ses clients verront à la place de notre nom. Elle l'enregistre et la
 * marque est en ligne, sans attendre personne. Les règles (adresse libre, couleur lisible, vrai logo) sont au serveur.
 */
export function MarqueAgence({ tenantId, nomAgence }: { tenantId: string; nomAgence: string }) {
  const t = useT();
  const [marque, setMarque] = useState<Marque | null>(null);
  const [absente, setAbsente] = useState(false);
  const charger = useCallback(async () => {
    try {
      setMarque(await lireMarque(tenantId));
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 404)) throw err;
      setAbsente(true);
    }
  }, [tenantId]);
  const { erreur } = useChargement(charger);

  if (absente) return <p className="text-sm text-ink-500" data-testid="marque-absente">{t('Bientôt disponible.', 'Available soon.')}</p>;
  if (erreur) return <MbaNotice kind="error" testid="marque-erreur">{erreur}</MbaNotice>;
  if (marque === null) return <Squelette forme="carte" />;
  const enLigne = marque.validee !== null && marque.validee.version === marque.proposee?.version;
  return (
    <div className="space-y-4">
      {enLigne ? (
        <MbaNotice kind="success" testid="marque-etat">
          {t('Votre marque est en ligne.', 'Your brand is live.')}
          {marque.domaine && (
            <a href={`https://${marque.validee!.sousDomaine}.${marque.domaine}`} target="_blank" rel="noreferrer" className="ml-1 font-medium underline">
              {`${marque.validee!.sousDomaine}.${marque.domaine}`}
            </a>
          )}
        </MbaNotice>
      ) : marque.proposee && (
        <MbaNotice kind="warning" testid="marque-etat">
          {marque.validee
            ? t('Vos derniers changements ne sont pas en ligne : votre marque d’avant reste en place. Enregistrez de nouveau pour les publier.', 'Your latest changes are not live: your previous brand stays in place. Save again to publish them.')
            : t('Votre marque n’est pas encore en ligne. Enregistrez de nouveau pour la publier.', 'Your brand is not live yet. Save again to publish it.')}
        </MbaNotice>
      )}
      <Formulaire key={marque.proposee?.version ?? 'neuve'} tenantId={tenantId} nomAgence={nomAgence} depart={marque.proposee} domaine={marque.domaine}
        onPubliee={(m) => setMarque({ ...m, domaine: marque.domaine })} />
    </div>
  );
}

function Formulaire({ tenantId, nomAgence, depart, domaine, onPubliee }: {
  tenantId: string; nomAgence: string; depart: VersionMarque | null; domaine: string | null; onPubliee: (m: Omit<Marque, 'domaine'>) => void;
}) {
  const t = useT();
  const [nom, setNom] = useState(depart?.nom ?? nomAgence);
  const [couleur, setCouleur] = useState(depart?.couleur ?? '#0066aa');
  const [emailSupport, setEmail] = useState(depart?.emailSupport ?? '');
  const [sousDomaine, setSousDomaine] = useState(depart?.sousDomaine ?? '');
  const [logo, setLogo] = useState<string | null>(depart?.logo ?? null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const complet = nom.trim() !== '' && emailSupport.trim() !== '' && sousDomaine.trim() !== '';

  const choisirLogo = async (fichier: File | undefined): Promise<void> => {
    if (!fichier) return;
    setErreur(null);
    try {
      const grand = await resizeToDataUrl(fichier, COTES_LOGO[0], 1, 'image/png');
      setLogo(dataUrlBase64Length(grand) <= LOGO_MAX_BASE64 ? grand : await resizeToDataUrl(fichier, COTES_LOGO[1], 1, 'image/png'));
    } catch {
      setErreur(t('Cette image ne se lit pas. Essayez un fichier PNG ou JPEG.', 'This image cannot be read. Try a PNG or JPEG file.'));
    }
  };

  const envoyer = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (!complet || busy) return;
    setBusy(true);
    setErreur(null);
    try {
      onPubliee(await publierMarque(tenantId, { nom, couleur, emailSupport, sousDomaine, logo }));
    } catch (err) {
      setErreur(err instanceof Error ? err.message : t('Une erreur est survenue', 'Something went wrong'));
      setBusy(false);
    }
  };

  const libelle = 'mb-1 block text-xs font-medium text-ink-500';
  return (
    <form className="grid gap-5 lg:grid-cols-[1fr_18rem]" onSubmit={(e) => { void envoyer(e); }} data-testid="marque-formulaire">
      <div className={`${cardCls} space-y-4`}>
        <p className="text-sm text-ink-500">
          {t('Ce que vos clients verront à la place de notre nom. Vos changements sont en ligne dès que vous enregistrez.', 'What your clients will see instead of our name. Your changes go live as soon as you save.')}
        </p>
        <div>
          <label htmlFor="marque-nom" className={libelle}>{t('Nom affiché', 'Displayed name')}</label>
          <input id="marque-nom" className={inputCls} value={nom} maxLength={60} onChange={(e) => setNom(e.target.value)} />
        </div>
        <div>
          <span className={libelle}>{t('Logo', 'Logo')}</span>
          <div className="flex flex-wrap items-center gap-3">
            <label className="cursor-pointer rounded-controle focus-within:ring-2 focus-within:ring-brand-500">
              <span className="inline-flex min-h-11 items-center rounded-controle border border-brand-600 px-3 text-sm font-semibold text-brand-600">{t('Choisir un logo', 'Choose a logo')}</span>
              <input type="file" accept="image/*" data-testid="marque-logo" className="sr-only"
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void choisirLogo(f); }} />
            </label>
            {logo && <Bouton type="button" variante="secondaire" onClick={() => setLogo(null)}>{t('Retirer le logo', 'Remove the logo')}</Bouton>}
          </div>
          <p className="mt-1 text-xs text-ink-500">{t('De préférence sur fond transparent. Sans logo, votre nom s’affiche.', 'Preferably on a transparent background. Without a logo, your name is shown.')}</p>
        </div>
        <div>
          <label htmlFor="marque-couleur" className={libelle}>{t('Couleur des boutons', 'Button color')}</label>
          <input id="marque-couleur" type="color" className="h-10 w-20 cursor-pointer rounded-controle border border-ink-200 bg-white p-1" value={couleur} onChange={(e) => setCouleur(e.target.value)} />
        </div>
        <div>
          <label htmlFor="marque-email" className={libelle}>{t('E-mail de support', 'Support email')}</label>
          <input id="marque-email" type="email" className={inputCls} value={emailSupport} maxLength={254} onChange={(e) => setEmail(e.target.value)} />
          <p className="mt-1 text-xs text-ink-500">{t('C’est là que vos clients vous écriront.', 'This is where your clients will write to you.')}</p>
        </div>
        <div>
          <label htmlFor="marque-adresse" className={libelle}>{t('Adresse de la console de vos clients', 'Your clients’ console address')}</label>
          <div className="flex items-center gap-2">
            <input id="marque-adresse" className={inputCls} value={sousDomaine} maxLength={40} autoCapitalize="none" spellCheck={false} onChange={(e) => setSousDomaine(e.target.value.toLowerCase())} />
            {domaine && <span className="shrink-0 text-sm text-ink-500" data-testid="marque-domaine">.{domaine}</span>}
          </div>
        </div>
        {erreur && <MbaNotice kind="error" testid="marque-refus">{erreur}</MbaNotice>}
        <Bouton type="submit" enCours={busy} disabled={!complet || busy} data-testid="marque-envoyer">{t('Enregistrer et mettre en ligne', 'Save and publish')}</Bouton>
      </div>
      <aside className={`${cardCls} self-start text-center`} aria-label={t('Aperçu', 'Preview')} data-testid="marque-apercu">
        <ApercuMarque nom={nom} logo={logo} couleur={couleur} bouton={t('Se connecter', 'Log in')} />
      </aside>
    </form>
  );
}

/** Le logo, ou à défaut le nom, et un bouton à la couleur : la même vue pour l'agence et pour l'exploitation. */
export function ApercuMarque({ nom, logo, couleur, bouton }: { nom: string; logo: string | null; couleur: string; bouton: string }) {
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element -- une data URL, que l'optimiseur d'images ne sait pas servir */}
      {logo ? <img src={logo} alt={nom} className="mx-auto max-h-16 max-w-full object-contain" /> : <p className="truncate text-lg font-semibold text-ink-900">{nom}</p>}
      <span className="mt-4 block rounded-controle px-3 py-2 text-sm font-semibold text-white" style={{ backgroundColor: couleur }}>{bouton}</span>
    </>
  );
}
