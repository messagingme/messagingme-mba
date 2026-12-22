'use client';

import { useCallback, useEffect, useState } from 'react';
import { useLocale, useT } from '@/lib/i18n';
import { formatDate } from '@/lib/day';
import { Bouton } from '@/components/Bouton';
import { useConfirmation } from '@/components/Confirmation';
import { HorsOffre } from '@/components/HorsOffre';
import { routeInconnue } from '@/lib/canaux-services';
import { useFermeture } from '@/lib/use-offre';
import { choisirUneSheet, demanderCodeGoogle } from '@/lib/google-scripts';
import {
  ajouterSheet, connecterGoogle, deconnecterGoogle, jetonDuSelecteur, lireGoogleSheets, retirerSheet,
  type IntegrationGoogleSheetsVue, type SheetGoogleVue,
} from '@/lib/api-google-sheets';

/**
 * LE VOLET « GOOGLE SHEETS » DE TOOLS > INTÉGRATIONS (tâche 7 du plan `2026-12-04-integration-google-sheets.md` ; les routes
 * : `src/http/integration-google-sheets.ts`). Un admin connecte le compte Google de l'espace, puis choisit dans son Drive
 * les Sheets où les scénarios écriront (l'action « Écrire dans Google Sheets » du bloc Action).
 *
 * Pro et au-delà (fonction `console`) : une autre offre voit « Inclus dans l'offre… ».
 * 🔴 Le droit demandé à Google est `drive.file` : l'app n'ouvre QUE les Sheets choisies ici, rien d'autre du Drive.
 * 🔴 Le sélecteur montre le Drive du compte connecté : seul le membre qui l'a connecté l'ouvre, les autres admins voient
 * la liste et peuvent retirer une Sheet ou déconnecter le compte.
 * Rien quand l'API est plus ancienne que l'écran (404 du routeur).
 */
export function IntegrationGoogleSheets({ tenantId }: { tenantId: string }) {
  const t = useT();
  const ferme = useFermeture(tenantId, 'console');
  if (ferme === undefined) return <p className="text-sm text-ink-500">{t('Lecture…', 'Loading…')}</p>;
  if (ferme) return <HorsOffre fonction="console" vue={ferme} />;
  return <GoogleSheetsOuvert tenantId={tenantId} />;
}

function GoogleSheetsOuvert({ tenantId }: { tenantId: string }) {
  const t = useT();
  const { locale } = useLocale();
  const confirmer = useConfirmation();
  const [vue, setVue] = useState<IntegrationGoogleSheetsVue | null | 'absente' | 'erreur'>(null);
  const [enCours, setEnCours] = useState(false);
  const [message, setMessage] = useState<{ genre: 'ok' | 'erreur'; texte: string } | null>(null);

  const relire = useCallback(() => lireGoogleSheets(tenantId)
    .then((v) => setVue(v))
    .catch((e: unknown) => setVue(routeInconnue(e) ? 'absente' : 'erreur')), [tenantId]);
  useEffect(() => { void relire(); }, [relire]);

  if (vue === 'absente') return null;
  const echec = (e: unknown, repli: string) => setMessage({ genre: 'erreur', texte: e instanceof Error ? e.message : repli });
  const geste = async (travail: () => Promise<void>): Promise<void> => {
    setEnCours(true);
    setMessage(null);
    try {
      await travail();
    } finally {
      setEnCours(false);
    }
  };

  const v = vue !== null && vue !== 'erreur' ? vue : null;

  const connecter = () => geste(async () => {
    if (!v?.selecteur) return;
    try {
      const code = await demanderCodeGoogle(v.selecteur.clientId, v.selecteur.droit);
      setVue(await connecterGoogle(tenantId, code));
      setMessage({ genre: 'ok', texte: t(
        'Le compte Google est connecté. Ajoutez maintenant les Sheets où vos scénarios écriront.',
        'The Google account is connected. Now add the Sheets your scenarios will write to.',
      ) });
    } catch (e: unknown) {
      echec(e, t('Connexion impossible', 'Unable to connect'));
    }
  });

  const ajouter = () => geste(async () => {
    if (!v?.selecteur) return;
    try {
      const jeton = await jetonDuSelecteur(tenantId);
      const choisie = await choisirUneSheet({ jeton, cleApi: v.selecteur.cleApi, numeroProjet: v.selecteur.numeroProjet, locale });
      if (choisie === null) return;
      setVue(await ajouterSheet(tenantId, choisie.id));
      setMessage({ genre: 'ok', texte: t(
        `« ${choisie.nom} » est ajoutée : choisissez-la dans l’action « Écrire dans Google Sheets » d’un scénario.`,
        `"${choisie.nom}" is added: pick it in the "Write to Google Sheets" action of a scenario.`,
      ) });
    } catch (e: unknown) {
      echec(e, t('Ajout impossible', 'Unable to add'));
    }
  });

  const retirer = async (s: SheetGoogleVue) => {
    if (!(await confirmer({ titre: t('Retirer la Sheet', 'Remove the Sheet'), message: t(
      `Retirer « ${s.nom} » ? Les scénarios qui y écrivent s’arrêteront d’écrire, et l’erreur se verra au journal. Le fichier reste dans votre Drive.`,
      `Remove "${s.nom}"? Scenarios writing to it will stop writing, and the error will show in the log. The file stays in your Drive.`,
    ), confirmer: t('Retirer', 'Remove') }))) return;
    await geste(async () => {
      try {
        setVue(await retirerSheet(tenantId, s.spreadsheetId));
      } catch (e: unknown) {
        echec(e, t('Retrait impossible', 'Unable to remove'));
      }
    });
  };

  const deconnecter = async () => {
    if (!(await confirmer({ titre: t('Déconnecter Google', 'Disconnect Google'), message: t(
      'Déconnecter le compte Google ? Toutes les écritures des scénarios s’arrêtent, et ses Sheets sont retirées de l’espace. Les fichiers restent dans votre Drive.',
      'Disconnect the Google account? Every scenario write stops, and its Sheets are removed from the workspace. The files stay in your Drive.',
    ), confirmer: t('Déconnecter', 'Disconnect') }))) return;
    await geste(async () => {
      try {
        setVue(await deconnecterGoogle(tenantId));
      } catch (e: unknown) {
        echec(e, t('Déconnexion impossible', 'Unable to disconnect'));
      }
    });
  };

  const corps = (() => {
    if (vue === null) return <p className="text-sm text-ink-500">{t('Lecture…', 'Loading…')}</p>;
    if (v === null) return <p className="text-sm text-ink-500">{t('État inconnu : la lecture a échoué.', 'Unknown state: the read failed.')}</p>;
    if (!v.disponible) {
      return (
        <p className="text-sm text-ink-500" data-testid="sheets-indisponible">
          {t('La connexion de Google Sheets n’est pas disponible sur cette instance.', 'Connecting Google Sheets is not available on this instance.')}
        </p>
      );
    }
    const c = v.connexion;
    if (c === null) {
      return (
        <div className="space-y-2" data-testid="sheets-non-connecte">
          <p className="text-xs text-ink-500">
            {t(
              'Google vous demandera l’accès aux seuls fichiers que vous choisirez dans Messaging Me : rien d’autre de votre Drive n’est lu.',
              'Google will ask access to the files you pick in Messaging Me only: nothing else in your Drive is read.',
            )}
          </p>
          <Bouton type="button" taille="petite" disabled={enCours} onClick={() => void connecter()} data-testid="sheets-connecter">
            {t('Connecter Google', 'Connect Google')}
          </Bouton>
        </div>
      );
    }
    return (
      <div className="space-y-3" data-testid="sheets-connecte">
        <p className="text-sm text-ink-700" data-testid="sheets-compte">
          {t(`Compte Google : ${c.email}`, `Google account: ${c.email}`)}
          {c.connecteParEmail ? t(`, connecté par ${c.connecteParEmail}`, `, connected by ${c.connecteParEmail}`) : ''}
          {c.connecteLe ? t(` le ${formatDate(c.connecteLe, locale)}`, ` on ${formatDate(c.connecteLe, locale)}`) : ''}
        </p>
        {c.etat === 'refuse' && (
          <div className="space-y-2 rounded-controle border border-danger-500 px-3 py-2" data-testid="sheets-refuse">
            <p className="text-sm text-danger">
              {t(
                'Google a retiré l’accès de ce compte (mot de passe changé, accès révoqué) : les écritures sont arrêtées. Reconnectez-le.',
                'Google withdrew this account’s access (password changed, access revoked): writes are stopped. Connect it again.',
              )}
            </p>
            <Bouton type="button" taille="petite" disabled={enCours} onClick={() => void connecter()} data-testid="sheets-reconnecter">
              {t('Reconnecter Google', 'Connect Google again')}
            </Bouton>
          </div>
        )}
        {v.sheets.length > 0 ? (
          <ul className="space-y-1" data-testid="sheets-liste">
            {v.sheets.map((s) => (
              <li key={s.spreadsheetId} className="flex items-center justify-between gap-3 text-sm text-ink-900">
                <span className="truncate">{s.nom}</span>
                <button type="button" disabled={enCours} onClick={() => void retirer(s)} className="text-xs text-ink-500 hover:text-danger" data-testid="sheets-retirer">
                  {t('Retirer', 'Remove')}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-500">{t('Aucune Sheet choisie pour l’instant.', 'No Sheet picked yet.')}</p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          {c.estMoi ? (
            <Bouton type="button" taille="petite" disabled={enCours || c.etat === 'refuse'} onClick={() => void ajouter()} data-testid="sheets-ajouter">
              {t('Ajouter une Sheet', 'Add a Sheet')}
            </Bouton>
          ) : (
            <p className="text-xs text-ink-500" data-testid="sheets-pas-moi">
              {t(
                `Seul ${c.connecteParEmail ?? 'le membre qui a connecté le compte'} peut ajouter une Sheet : le sélecteur montre son Drive.`,
                `Only ${c.connecteParEmail ?? t('le membre qui a connecté le compte', 'the member who connected the account')} can add a Sheet: the picker shows their Drive.`,
              )}
            </p>
          )}
          <button type="button" disabled={enCours} onClick={() => void deconnecter()} className="text-sm text-ink-500 hover:text-danger" data-testid="sheets-deconnecter">
            {t('Déconnecter Google', 'Disconnect Google')}
          </button>
        </div>
      </div>
    );
  })();

  return (
    <div className="space-y-4" data-testid="integration-google-sheets">
      <p className="text-sm text-ink-700">
        {t(
          'Vos scénarios écrivent la ligne d’un contact dans une Sheet de votre Drive : ses champs, le résumé de sa conversation, la date. La ligne se retrouve par le téléphone et se met à jour au passage suivant.',
          'Your scenarios write a contact’s row in a Sheet of your Drive: their fields, the summary of their conversation, the date. The row is found by the phone number and updated on the next pass.',
        )}
      </p>
      {corps}
      {message && (
        <p className={`text-sm ${message.genre === 'ok' ? 'text-ink-700' : 'text-danger'}`} data-testid="sheets-message">{message.texte}</p>
      )}
    </div>
  );
}
