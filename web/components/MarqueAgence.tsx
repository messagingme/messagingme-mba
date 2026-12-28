'use client';

import { useCallback, useState, type FormEvent } from 'react';
import { Bouton } from '@/components/Bouton';
import { useConfirmation } from '@/components/Confirmation';
import { MbaNotice } from '@/components/MbaNotice';
import { Squelette } from '@/components/Squelette';
import { lireMarque, ouvrirDomaine, publierMarque, retirerDomaine, type MarqueAgence as Marque, type VersionMarque } from '@/lib/api/clients';
import { ApiError } from '@/lib/http';
import { useT } from '@/lib/i18n';
import { dataUrlBase64Length, resizeToDataUrl } from '@/lib/image';
import { cardCls, inputCls } from '@/lib/ui';
import { useChargement } from '@/lib/use-chargement';

/** Le plus grand côté du logo envoyé. Un PNG de photo dépasse le poids que le serveur accepte : à 240 px, aucun ne le peut. */
const COTES_LOGO = [480, 240] as const;
/** Une icône d'onglet s'affiche en 32 pixels : 128 suffisent à un écran dense, et tiennent toujours sous sa limite. */
const COTE_ICONE = 128;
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
        onPubliee={(m) => setMarque({ ...m, domaine: marque.domaine, domainePropre: marque.domainePropre })} />
      {/* `undefined` : une API d'avant 0383, qui n'a pas la route. */}
      {marque.domaine && marque.validee && marque.domainePropre !== undefined && (
        <div className={grilleCls}>
          <DomainePropre tenantId={tenantId} cible={`${marque.validee.sousDomaine}.${marque.domaine}`} ouvert={marque.domainePropre}
            onChange={(domainePropre) => setMarque({ ...marque, domainePropre })} />
        </div>
      )}
    </div>
  );
}

/** Le formulaire et son aperçu ; le domaine propre s'aligne sur la même première colonne. */
const grilleCls = 'grid gap-5 lg:grid-cols-[1fr_18rem]';

/** Le domaine propre : l'agence copie un enregistrement chez son hébergeur, puis le serveur le lit. Il mène à son adresse neutre, où est la console. */
function DomainePropre({ tenantId, cible, ouvert, onChange }: { tenantId: string; cible: string; ouvert: string | null; onChange: (d: string | null) => void }) {
  const t = useT();
  const confirmer = useConfirmation();
  const [domaine, setDomaine] = useState('');
  const [erreur, setErreur] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const propre = domaine.trim().toLowerCase();
  const jouer = async (geste: () => Promise<string | null>): Promise<void> => {
    setBusy(true);
    setErreur(null);
    try {
      onChange(await geste());
    } catch (err) {
      setErreur(err instanceof Error ? err.message : t('Une erreur est survenue', 'Something went wrong'));
    } finally {
      setBusy(false);
    }
  };
  const retirer = async (): Promise<void> => {
    if (!(await confirmer({
      titre: t('Retirer votre domaine ?', 'Remove your domain?'),
      message: t(`${ouvert} ne mènera plus à votre console. Vos clients y entreront par ${cible}.`, `${ouvert} will no longer lead to your console. Your clients will enter through ${cible}.`),
      confirmer: t('Retirer', 'Remove'),
    }))) return;
    await jouer(async () => { await retirerDomaine(tenantId); return null; });
  };

  return (
    <section className={`${cardCls} space-y-4`} data-testid="domaine-propre">
      <h3 className="text-sm font-semibold text-ink-900">{t('Votre propre domaine', 'Your own domain')}</h3>
      {ouvert ? (
        <>
          <p className="text-sm text-ink-500">
            {t('Vos clients ouvrent', 'Your clients open')} <a href={`https://${ouvert}`} target="_blank" rel="noreferrer" className="font-medium text-brand-600 underline">{ouvert}</a>
            {' '}{t(`et arrivent sur ${cible}, où ils se connectent.`, `and land on ${cible}, where they sign in.`)}
            {' '}{t('S’il vient d’être ouvert, il répond dans la minute.', 'If you just opened it, it answers within a minute.')}
          </p>
          <p className="text-sm text-ink-500">
            {t('Gardez l’enregistrement en place chez votre hébergeur.', 'Keep the record in place at your provider.')}
            {' '}{t(`Les invitations et les mots de passe oubliés mènent directement à ${cible}.`, `Invitations and forgotten passwords lead straight to ${cible}.`)}
          </p>
          <Bouton type="button" variante="secondaire" enCours={busy} disabled={busy} onClick={() => { void retirer(); }}>{t('Retirer mon domaine', 'Remove my domain')}</Bouton>
        </>
      ) : (
        <>
        <p className="text-sm text-ink-500">{t(`Facultatif. Votre adresse mènera vos clients à ${cible}, où ils se connectent.`, `Optional. Your address will take your clients to ${cible}, where they sign in.`)}</p>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (propre !== '' && !busy) void jouer(async () => (await ouvrirDomaine(tenantId, propre)).domainePropre); }}>
          <div>
            <label htmlFor="domaine-nom" className="mb-1 block text-xs font-medium text-ink-500">{t('L’adresse que vos clients ouvriront', 'The address your clients will open')}</label>
            <input id="domaine-nom" className={inputCls} value={domaine} maxLength={253} autoCapitalize="none" spellCheck={false} placeholder="app.votre-agence.fr" onChange={(e) => setDomaine(e.target.value)} />
          </div>
          <div>
            <p className="text-sm text-ink-900">{t('Chez l’hébergeur de votre domaine, ajoutez cet enregistrement :', 'At your domain provider, add this record:')}</p>
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-controle bg-ink-50 p-3 text-sm" data-testid="domaine-dns">
              <dt className="text-ink-500">{t('Type', 'Type')}</dt><dd className="font-mono">CNAME</dd>
              <dt className="text-ink-500">{t('Nom', 'Name')}</dt><dd className="break-all font-mono">{propre || 'app.votre-agence.fr'}</dd>
              <dt className="text-ink-500">{t('Cible', 'Target')}</dt><dd className="break-all font-mono">{cible}</dd>
            </dl>
            <p className="mt-2 text-xs text-ink-500">{t('Sur Cloudflare, laissez le nuage gris. L’enregistrement met de quelques minutes à une heure à se voir.', 'On Cloudflare, keep the cloud grey. The record takes from a few minutes to an hour to show.')}</p>
          </div>
          <Bouton type="submit" enCours={busy} disabled={busy || propre === ''} data-testid="domaine-ouvrir">{t('Vérifier et ouvrir', 'Check and open')}</Bouton>
        </form>
        </>
      )}
      {erreur && <MbaNotice kind="error" testid="domaine-refus">{erreur}</MbaNotice>}
    </section>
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
  const [icone, setIcone] = useState<string | null>(depart?.icone ?? null);
  const [accueil, setAccueil] = useState(depart?.accueil ?? '');
  const [invitation, setInvitation] = useState(depart?.invitation ?? '');
  const [menuFonce, setMenuFonce] = useState(depart?.menuFonce ?? false);
  const [lienAide, setLienAide] = useState(depart?.lienAide ?? '');
  const [erreur, setErreur] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const complet = nom.trim() !== '' && emailSupport.trim() !== '' && sousDomaine.trim() !== '';

  const reduireLogo = async (fichier: File): Promise<void> => {
    const grand = await resizeToDataUrl(fichier, COTES_LOGO[0], 1, 'image/png');
    setLogo(dataUrlBase64Length(grand) <= LOGO_MAX_BASE64 ? grand : await resizeToDataUrl(fichier, COTES_LOGO[1], 1, 'image/png'));
  };
  const choisir = async (fichier: File | undefined, prendre: (f: File) => Promise<void>): Promise<void> => {
    if (!fichier) return;
    setErreur(null);
    try {
      await prendre(fichier);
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
      onPubliee(await publierMarque(tenantId, { nom, couleur, emailSupport, sousDomaine, logo, icone, accueil, invitation, menuFonce, lienAide }));
    } catch (err) {
      setErreur(err instanceof Error ? err.message : t('Une erreur est survenue', 'Something went wrong'));
      setBusy(false);
    }
  };

  const libelle = 'mb-1 block text-xs font-medium text-ink-500';
  return (
    <form className={grilleCls} onSubmit={(e) => { void envoyer(e); }} data-testid="marque-formulaire">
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
            <ChoisirImage libelle={t('Choisir un logo', 'Choose a logo')} testid="marque-logo" onChoix={(f) => { void choisir(f, reduireLogo); }} />
            {logo && <Bouton type="button" variante="secondaire" onClick={() => setLogo(null)}>{t('Retirer le logo', 'Remove the logo')}</Bouton>}
          </div>
          <p className="mt-1 text-xs text-ink-500">{t('De préférence sur fond transparent. Sans logo, votre nom s’affiche. En haut de la console, votre nom suit un logo carré ; un logo large, qui le porte déjà, reste seul.', 'Preferably on a transparent background. Without a logo, your name is shown. At the top of the console, your name follows a square logo; a wide logo, which already carries it, stays alone.')}</p>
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
        <div className="space-y-4 border-t border-ink-100 pt-4">
          <h3 className="text-sm font-semibold text-ink-900">{t('Pour aller plus loin', 'Going further')}</h3>
          <div>
            <span className={libelle}>{t('Icône de l’onglet du navigateur', 'Browser tab icon')}</span>
            <div className="flex flex-wrap items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- une data URL, que l'optimiseur d'images ne sait pas servir */}
              {icone && <img src={icone} alt={t('Votre icône', 'Your icon')} className="h-8 w-8 object-contain" />}
              <ChoisirImage libelle={t('Choisir une icône', 'Choose an icon')} testid="marque-icone"
                onChoix={(f) => { void choisir(f, async (x) => setIcone(await resizeToDataUrl(x, COTE_ICONE, 1, 'image/png'))); }} />
              {icone && <Bouton type="button" variante="secondaire" onClick={() => setIcone(null)}>{t('Retirer l’icône', 'Remove the icon')}</Bouton>}
            </div>
            <p className="mt-1 text-xs text-ink-500">{t('Une image carrée. Sans elle, votre logo s’affiche.', 'A square image. Without it, your logo is shown.')}</p>
          </div>
          <label className="flex cursor-pointer items-start gap-2 text-sm text-ink-900">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand-600" checked={menuFonce} onChange={(e) => setMenuFonce(e.target.checked)} data-testid="marque-menu" />
            {t('Le menu de gauche prend votre couleur', 'The left menu takes your color')}
          </label>
          <div>
            <label htmlFor="marque-accueil" className={libelle}>{t('Phrase d’accueil de la page de connexion', 'Welcome line on the login page')}</label>
            <input id="marque-accueil" className={inputCls} value={accueil} maxLength={160} onChange={(e) => setAccueil(e.target.value)}
              placeholder={t('Vos conversations WhatsApp, au même endroit', 'Your WhatsApp conversations, in one place')} />
          </div>
          <div>
            <label htmlFor="marque-invitation" className={libelle}>{t('Votre mot dans l’e-mail d’invitation', 'Your message in the invitation email')}</label>
            <textarea id="marque-invitation" className={inputCls} rows={3} value={invitation} maxLength={400} onChange={(e) => setInvitation(e.target.value)}
              placeholder={t('Bonjour, voici votre espace WhatsApp. Je vous appelle demain pour relier votre numéro.', 'Hello, here is your WhatsApp workspace. I will call you tomorrow to connect your number.')} />
          </div>
          <div>
            <label htmlFor="marque-aide" className={libelle}>{t('Votre page d’aide, ou votre lien WhatsApp', 'Your help page, or your WhatsApp link')}</label>
            <input id="marque-aide" type="url" className={inputCls} value={lienAide} maxLength={500} placeholder="https://" onChange={(e) => setLienAide(e.target.value)} />
            <p className="mt-1 text-xs text-ink-500">{t('Vos clients l’ouvrent avec le bouton « Aide ».', 'Your clients open it from the “Help” button.')}</p>
          </div>
        </div>
        {erreur && <MbaNotice kind="error" testid="marque-refus">{erreur}</MbaNotice>}
        <Bouton type="submit" enCours={busy} disabled={!complet || busy} data-testid="marque-envoyer">{t('Enregistrer et mettre en ligne', 'Save and publish')}</Bouton>
      </div>
      <aside className={`${cardCls} self-start text-center`} aria-label={t('Aperçu', 'Preview')} data-testid="marque-apercu">
        <ApercuMarque nom={nom} logo={logo} couleur={couleur} accueil={accueil} bouton={t('Se connecter', 'Log in')} />
      </aside>
    </form>
  );
}

function ChoisirImage({ libelle, testid, onChoix }: { libelle: string; testid: string; onChoix: (f: File | undefined) => void }) {
  return (
    <label className="cursor-pointer rounded-controle focus-within:ring-2 focus-within:ring-brand-500">
      <span className="inline-flex min-h-11 items-center rounded-controle border border-brand-600 px-3 text-sm font-semibold text-brand-600">{libelle}</span>
      <input type="file" accept="image/*" data-testid={testid} className="sr-only"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; onChoix(f); }} />
    </label>
  );
}

/** Le logo, ou à défaut le nom, la phrase d'accueil et un bouton à la couleur : la même vue pour l'agence et pour l'exploitation. */
export function ApercuMarque({ nom, logo, couleur, accueil, bouton }: { nom: string; logo: string | null; couleur: string; accueil?: string | null; bouton: string }) {
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element -- une data URL, que l'optimiseur d'images ne sait pas servir */}
      {logo ? <img src={logo} alt={nom} className="mx-auto max-h-16 max-w-full object-contain" /> : <p className="truncate text-lg font-semibold text-ink-900">{nom}</p>}
      {accueil && <p className="mt-2 text-balance break-words text-sm text-ink-500">{accueil}</p>}
      <span className="mt-4 block rounded-controle px-3 py-2 text-sm font-semibold text-white" style={{ backgroundColor: couleur }}>{bouton}</span>
    </>
  );
}
