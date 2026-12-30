'use client';

import { CadreDoc } from '@/components/doc-api/CadreDoc';
import {
  Bloc, C, CLE_EXEMPLE, Encadre, EnTetePage, Erreurs, LienDoc, Liste, Refus, Section, Tableau, json,
} from '@/components/doc-api/elements';
import { useT } from '@/lib/i18n';
import { BORNES, EXEMPLES_REPONSES } from '@/lib/api-exemples';
import { ENDPOINTS, type Droit } from '@/lib/api-doc-endpoints';

/**
 * AUTHENTIFICATION, LIMITES ET ERREURS : ce qui vaut pour toutes les routes. Le tableau des droits se dérive de
 * l'index des endpoints (`@/lib/api-doc-endpoints`, tenu égal aux gardes du serveur) ; le catalogue des codes a sa
 * page depuis le lot 17 (`errors`). L'adresse garde `reference` (publiée au lot 1).
 *
 * ⚠️ LE TEXTE EST ÉCRIT À LA MAIN d'après les routes (`src/http/v1-*.ts`) : une règle qui change côté serveur ne
 * change pas ici toute seule. Les codes cités passent par `<Code>`, typé sur la table des codes : un code inventé
 * ne compile pas. Le catalogue complet des codes vit sur sa page (`errors`, lot 17). Un comportement décrit ici attend
 * un correctif (`todo.md`) : le corps JSON illisible lu comme un objet vide. Le corriger, c'est corriger cette page dans
 * le même commit.
 */
/** Le jour où le plafond d'appels du jour s'applique, écrit dans la langue lue : « 29 décembre 2026 », « 29 December 2026 ». */
const jourLisible = (jour: string, langue: 'fr' | 'en'): string =>
  new Date(`${jour}T12:00:00Z`).toLocaleDateString(langue === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
    .replace(/^1 /, langue === 'fr' ? '1er ' : '1 ');

export default function ApiReferencePage() {
  return <CadreDoc page="reference">{() => <Reference />}</CadreDoc>;
}

const DROITS: ReadonlyArray<{ droit: Droit; quoi: readonly [string, string] }> = [
  { droit: 'contacts:write', quoi: ['Créer et modifier des fiches.', 'Create and update records.'] },
  { droit: 'contacts:read', quoi: ['Lire et chercher des fiches.', 'Read and find records.'] },
  { droit: 'sends:create', quoi: ['Envoyer, suivre un envoi, lire les catalogues, lire le budget mensuel des messages WhatsApp, le poser ou le baisser.', 'Send, follow a send, read the catalogs, read the monthly WhatsApp message budget, set or lower it.'] },
  { droit: 'conversations:read', quoi: ['Lire les conversations, leurs messages et les fichiers reçus.', 'Read conversations, their messages and received files.'] },
  { droit: 'templates:write', quoi: ['Créer des modèles et suivre leur validation par Meta.', 'Create templates and follow their review by Meta.'] },
  { droit: 'contacts:admin', quoi: ['Créer des champs personnalisés et effacer une fiche pour de vrai (RGPD).', 'Create custom fields and erase a record for good (GDPR).'] },
  { droit: 'webhooks:write', quoi: ['Gérer les webhooks sortants, lire et rejouer leur journal (il porte des données de contacts).', 'Manage outgoing webhooks, read and replay their log (it carries contact data).'] },
  { droit: 'scenarios:write', quoi: ['Créer, lire, remplacer et supprimer des scénarios.', 'Create, read, replace and delete scenarios.'] },
  { droit: 'clients:manage', quoi: ['Pour une agence : lister ses clients, en créer, et travailler chez l’un d’eux par X-Client-Id.', 'For an agency: list its clients, create one, and work in a client’s workspace with X-Client-Id.'] },
];

function Reference() {
  const t = useT();
  return (
    <>
      <EnTetePage page="reference">
        <p>{t('Valable pour toutes les routes.', 'Applies to every route.')}</p>
      </EnTetePage>

      <Section id="authentification" titre={t('Authentification et droits', 'Authentication and scopes')}>
        <Liste>
          <li>{t('Une clé par appel, dans l’en-tête Authorization. Elle commence par mba_.', 'One key per call, in the Authorization header. It starts with mba_.')}</li>
          <li>{t('L’espace se déduit de la clé : aucune adresse ne porte d’identifiant d’espace.', 'The workspace is derived from the key: no URL carries a workspace id.')}</li>
          <li>
            {t('Adresse de base :', 'Base URL:')} <LienDoc page="accueil" ancre="adresse">{t('Accueil', 'Overview')}</LienDoc>.
          </li>
          <li>
            {t('Le droit de chaque route, ses erreurs et ses formes, lisibles par une machine :', 'Each route’s scope, errors and shapes, machine-readable:')}{' '}
            <LienDoc page="accueil" ancre="openapi">{t('le contrat OpenAPI', 'the OpenAPI contract')}</LienDoc>.
          </li>
        </Liste>
        <Bloc legende={t('En-tête', 'Header')}>{`Authorization: Bearer ${CLE_EXEMPLE}`}</Bloc>
        <Tableau
          entetes={[t('Droit', 'Scope'), t('Ouvre', 'Opens'), t('Routes', 'Routes')]}
          lignes={DROITS.map((d) => ({
            cle: d.droit,
            cellules: [
              <C key="d">{d.droit}</C>,
              t(d.quoi[0], d.quoi[1]),
              <span key="r" className="flex flex-col gap-0.5">
                {ENDPOINTS.filter((e) => e.droit === d.droit).map((e) => (
                  <span key={`${e.methode} ${e.chemin}`} className="whitespace-nowrap font-mono text-xs">{e.methode} {e.chemin}</span>
                ))}
              </span>,
            ],
          }))}
        />
        <Erreurs
          lignes={[
            ['unauthorized', t('Clé absente, mal formée, inconnue ou révoquée.', 'Key missing, malformed, unknown or revoked.')],
            ['missing_scope', t('Droit manquant.', 'Scope missing.')],
            ['tenant_locked', t('Espace suspendu. La clé reste valide.', 'Workspace suspended. The key remains valid.')],
          ]}
        />
        <Encadre sorte="note">
          <p>{t('Les droits d’une clé se fixent à sa création. Pour un droit de plus : une nouvelle clé.', 'A key’s scopes are set at creation. For an extra scope: a new key.')}</p>
        </Encadre>
      </Section>

      <Section id="debit" titre={t('Débit', 'Rate limit')}>
        <Liste>
          <li>{t('Un plafond d’appels par minute et par heure, selon l’offre de l’espace.', 'A cap on calls per minute and per hour, set by the workspace’s plan.')}</li>
          <li>{t('Partagé par toutes les clés de l’espace, le serveur MCP, où seul un appel d’outil compte, et les webhooks entrants.', 'Shared by all the workspace’s keys, the MCP server, where only a tool call counts, and the incoming webhooks.')}</li>
          <li>{t(`Un appel compte pour un, quel que soit son volume (${BORNES.contactsParLot} fiches en un lot : un appel).`, `A call counts as one whatever its size (${BORNES.contactsParLot} records at once: one call).`)}</li>
          <li>{t('En Pro, Business et Entreprise : plafond par minute et par heure relevé sur demande.', 'On Pro, Business and Enterprise: higher per-minute and per-hour limit on request.')}</li>
        </Liste>
        <p>{t('Chaque réponse comptée porte, en en-têtes, le compteur de minute ou d’heure le plus proche de son plafond :', 'Every counted response carries, in headers, the minute or hour counter closest to its limit:')}</p>
        <Tableau
          entetes={[t('En-tête', 'Header'), t('Sens', 'Meaning')]}
          lignes={[
            { cle: 'limit', cellules: [<C key="c">x-ratelimit-limit</C>, t('Le plafond de cette fenêtre (minute ou heure).', 'The limit of this window (minute or hour).')] },
            { cle: 'remaining', cellules: [<C key="c">x-ratelimit-remaining</C>, t('Les appels qui restent dans cette fenêtre.', 'The calls left in this window.')] },
            { cle: 'reset', cellules: [<C key="c">x-ratelimit-reset</C>, t('Heure de remise à zéro, en secondes depuis 1970.', 'Reset time, in seconds since 1970.')] },
            { cle: 'retry', cellules: [<C key="c">retry-after</C>, t('Sur un 429 : secondes avant la remise à zéro de la fenêtre pleine (minute ou heure, nommée dans le message).', 'On a 429: seconds until the full window resets (minute or hour, named in the message).')] },
          ]}
        />
        <Liste>
          <li>{t('Au dépassement :', 'On overflow:')}{' '}<Refus c="rate_limited" />{t('. Un appel refusé ne compte pas.', '. A refused call does not count.')}</li>
          <li>{t('Clé inconnue (401) : aucun de ces en-têtes.', 'Unknown key (401): none of these headers.')}</li>
        </Liste>
        <p id="plafond-du-jour">{t(`Les formules Free et Solo ont un plafond d’appels par heure, un par JOUR et, à partir du ${jourLisible(BORNES.plafondMoisDesLe, 'fr')}, un par MOIS :`, `The Free and Solo plans have an hourly cap, a DAILY cap and, from ${jourLisible(BORNES.plafondMoisDesLe, 'en')}, a MONTHLY cap on calls:`)}</p>
        <Tableau
          entetes={[t('Formule', 'Plan'), t('Appels par heure', 'Calls per hour'), t('Appels par jour', 'Calls per day'), t('Appels par mois', 'Calls per month')]}
          lignes={[
            { cle: 'free', cellules: ['Free', String(BORNES.appelsHeureFree), String(BORNES.appelsJourFree), String(BORNES.appelsMoisFree)] },
            { cle: 'solo', cellules: ['Solo', String(BORNES.appelsHeureSolo), String(BORNES.appelsJourSolo), String(BORNES.appelsMoisSolo)] },
            { cle: 'pro', cellules: ['Pro', String(BORNES.appelsHeurePro), t('Aucun plafond par jour', 'No daily cap'), t('Aucun plafond par mois', 'No monthly cap')] },
            { cle: 'business', cellules: [t('Business, Entreprise', 'Business, Enterprise'), t('Selon l’offre', 'Set by the plan'), t('Aucun plafond par jour', 'No daily cap'), t('Aucun plafond par mois', 'No monthly cap')] },
          ]}
        />
        <Liste>
          <li>{t('Ils comptent chaque appel de /v1 et chaque appel d’outil du serveur MCP, toutes clés de l’espace confondues.', 'They count every /v1 call and every MCP server tool call, across all the workspace’s keys.')}</li>
          <li>{t('L’heure se remet à zéro à l’heure pleine, le jour à minuit et le mois le 1er à minuit, heure de Paris.', 'The hour resets on the hour, the day at midnight and the month at midnight on the 1st, Paris time.')}</li>
          <li>{t('Un appel refusé ne compte pas dans le mois.', 'A refused call does not count towards the month.')}</li>
          <li>{t(`Un espace créé depuis moins de 24 heures garde ${BORNES.appelsHeurePremierJour} appels par heure ; son plafond du jour s’applique dès sa création.`, `A workspace created less than 24 hours ago keeps ${BORNES.appelsHeurePremierJour} calls per hour; its daily cap applies from its creation.`)}</li>
        </Liste>
        <p>{t('Chaque réponse comptée d’une formule qui a ces plafonds les dit, trois en-têtes pour le jour et trois pour le mois :', 'Every counted response of a plan with these caps says them, three headers for the day and three for the month:')}</p>
        <Tableau
          entetes={[t('En-tête', 'Header'), t('Sens', 'Meaning')]}
          lignes={[
            { cle: 'limit', cellules: [<C key="c">x-daily-limit</C>, t('Le plafond d’appels du jour de la formule.', 'The plan’s daily call cap.')] },
            { cle: 'remaining', cellules: [<C key="c">x-daily-remaining</C>, t('Les appels qui restent aujourd’hui.', 'The calls left today.')] },
            { cle: 'reset', cellules: [<C key="c">x-daily-reset</C>, t('Le minuit de Paris suivant, en secondes depuis 1970.', 'The next Paris midnight, in seconds since 1970.')] },
            { cle: 'mois-limit', cellules: [<C key="c">x-monthly-limit</C>, t('Le plafond d’appels du mois de la formule.', 'The plan’s monthly call cap.')] },
            { cle: 'mois-remaining', cellules: [<C key="c">x-monthly-remaining</C>, t('Les appels qui restent ce mois-ci.', 'The calls left this month.')] },
            { cle: 'mois-reset', cellules: [<C key="c">x-monthly-reset</C>, t('Le 1er du mois suivant à minuit, heure de Paris, en secondes depuis 1970.', 'Midnight on the 1st of the next month, Paris time, in seconds since 1970.')] },
          ]}
        />
        <Liste>
          <li>{t('Heure atteinte :', 'Hourly cap reached:')}{' '}<Refus c="rate_limited" />{t(', avec retry-after jusqu’à la fin de l’heure et upgradeUrl, l’adresse de la page Offre.', ', with retry-after until the end of the hour and upgradeUrl, the address of the Plan page.')}</li>
          <li>{t('Jour atteint :', 'Daily cap reached:')}{' '}<Refus c="quota_exceeded" />{t(', avec retry-after jusqu’à minuit et upgradeUrl.', ', with retry-after until midnight and upgradeUrl.')}</li>
          <li>{t('Mois atteint :', 'Monthly cap reached:')}{' '}<Refus c="quota_exceeded" />{t(', avec limite « appelsMois », retry-after jusqu’au 1er du mois suivant et upgradeUrl. Par le serveur MCP, ces trois refus sont le résultat de l’outil.', ', with limite “appelsMois”, retry-after until the 1st of the next month and upgradeUrl. Through the MCP server, these three refusals are the tool’s result.')}</li>
          <li>{t('Ces plafonds ne se relèvent qu’en changeant de formule, sur la page Offre de la console :', 'These caps are only raised by changing plan, on the console’s Plan page:')}{' '}<C>https://console.messagingme.app/offre</C></li>
        </Liste>
        <p id="quotas">{t('En plus du débit, des quotas QUOTIDIENS par espace comptent le travail DEMANDÉ (un destinataire écarté ensuite compte quand même), en trois familles qui se comptent à part :', 'On top of the rate limit, DAILY quotas per workspace count the work REQUESTED (a recipient skipped later still counts), in three families counted separately:')}</p>
        <Tableau
          entetes={[t('Famille', 'Family'), t('Ce qu’elle compte', 'What it counts'), t('Quota par jour', 'Daily quota')]}
          lignes={[
            { cle: 'modeles', cellules: [t('Modèles', 'Templates'), t('Les destinataires d’un envoi, et l’envoi d’un modèle par le serveur MCP', 'The recipients of a send, and sending a template from the MCP server'), t('Selon l’offre', 'Set by the plan')] },
            { cle: 'reponses', cellules: [t('Réponses', 'Replies'), t('Les messages libres WhatsApp ou RCS, dans la fenêtre de 24 h. Un envoi de modèles ne prend jamais leur place.', 'Free-form WhatsApp or RCS messages, within the 24-hour window. Sending templates never takes their room.'), t('Selon l’offre', 'Set by the plan')] },
            { cle: 'fiches', cellules: [t('Fiches', 'Records'), t('Les fiches écrites (une par fiche d’un lot)', 'Written contacts (one per contact, multi-contact calls included)'), String(BORNES.quotaFichesJour)] },
          ]}
        />
        <Liste>
          <li>{t('Remise à zéro à minuit, heure de Paris.', 'Reset at midnight, Paris time.')}</li>
          <li>{t('Une requête qui dépasserait le quota est refusée en entier :', 'A request that would exceed the quota is refused entirely:')}{' '}<Refus c="quota_exceeded" />{t(', avec retry-after jusqu’à minuit. Un lot plus petit peut encore passer.', ', with retry-after until midnight. A smaller request may still go through.')}</li>
          <li>{t('Un nouvel appel avec la même clé d’idempotence ne compte pas, qu’il rejoue un envoi fini ou tombe sur un envoi en cours (409). Un envoi refusé par le quota libère sa clé.', 'A new call with the same idempotency key does not count, whether it replays a finished send or hits one in progress (409). A send refused by the quota frees its key.')}</li>
          <li>{t('Les lectures, les catalogues, les campagnes lancées depuis la console et le serveur MCP n’ont pas de quota : un modèle préparé par Claude part sur le clic d’un administrateur, comme un envoi de la console.', 'Reads, catalogs, campaigns launched from the console and the MCP server have no quota: a template prepared by Claude goes out on an administrator’s click, like a send from the console.')}</li>
          <li>{t('Quota relevé pour un espace : sur demande.', 'Higher quota for a workspace: on request.')}</li>
        </Liste>
        <Encadre sorte="note">
          <p>{t('Compteurs tenus en base et partagés par toutes les copies du serveur : un déploiement ne les remet pas à zéro.', 'Counters kept in the database and shared by every server copy: a deploy does not reset them.')}</p>
        </Encadre>
      </Section>

      <Section id="erreurs" titre={t('Erreurs', 'Errors')}>
        <p>{t('Forme d’un refus :', 'Shape of a refusal:')}</p>
        <Bloc legende="JSON">{json(EXEMPLES_REPONSES.erreur)}</Bloc>
        <Liste>
          <li>{t('error : phrase en français, pour un humain. code : identifiant stable, pour un programme.', 'error: sentence in French, for a human. code: stable identifier, for a program.')}</li>
          <li>{t('Un refus porte le même code partout, en erreur comme en motif d’écart d’un envoi.', 'A refusal carries the same code everywhere, as an error or as a skip reason in a send.')}</li>
          <li>
            {t(
              'Corps JSON lisible mais mal formé : invalid_body, champ fautif dans le message. Clé de fiche absente ou illisible : invalid_recipient, invalid_phone.',
              'Readable but malformed JSON body: invalid_body, faulty field in the message. Missing or unreadable record key: invalid_recipient, invalid_phone.',
            )}
          </li>
        </Liste>
        <Tableau
          entetes={[t('Statut', 'Status'), t('Sens', 'Meaning')]}
          lignes={[
            { cle: '400', cellules: ['400', t('Corps invalide.', 'Invalid body.')] },
            { cle: '401', cellules: ['401', t('Clé absente ou invalide.', 'Key missing or invalid.')] },
            { cle: '403', cellules: ['403', t('Droit manquant, ou espace suspendu.', 'Scope missing, or workspace suspended.')] },
            { cle: '404', cellules: ['404', t('Fiche, envoi ou cible introuvable.', 'Record, send or target not found.')] },
            { cle: '409', cellules: ['409', t('L’état de la fiche ou de l’espace interdit l’opération : désabonnée, bloquée, sans consentement, clés contradictoires, canal ou numéro absent, nom de scénario ambigu, clé d’idempotence en cours.', 'The state of the record or workspace forbids the operation: opted out, blocked, no consent, contradictory keys, channel or number missing, ambiguous scenario name, idempotency key in use.')] },
            { cle: '422', cellules: ['422', t('Corps valide, mais l’envoi est impossible en l’état : fenêtre fermée, cible non envoyable, catégorie illisible, fiche sans numéro, numéro injoignable en RCS, clé d’idempotence déjà utilisée, refus de Meta.', 'Valid body, but sending is impossible as things stand: window closed, unsendable target, unreadable category, record without a number, number unreachable over RCS, idempotency key already used, Meta refusal.')] },
            { cle: '429', cellules: ['429', t('Débit ou quota quotidien dépassé.', 'Rate limit or daily quota exceeded.')] },
          ]}
        />
        <p>
          {t('Chaque code, quand il arrive et quoi faire, avec les erreurs de Meta : ', 'Every code, when it happens and what to do, with Meta’s errors: ')}
          <LienDoc page="errors">{t('le catalogue des erreurs', 'the error catalog')}</LienDoc>.
        </p>
        <Encadre sorte="attention">
          <p>
            {t(
              'Un JSON illisible est lu comme un objet vide : le refus nomme ce qui manque, pas la syntaxe. Toujours envoyer Content-Type: application/json.',
              'An unreadable JSON is read as an empty object: the refusal names what is missing, not the syntax. Always send Content-Type: application/json.',
            )}
          </p>
        </Encadre>
      </Section>
    </>
  );
}
