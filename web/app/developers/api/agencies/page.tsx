'use client';

import { CadreDoc } from '@/components/doc-api/CadreDoc';
import {
  Bloc, C, Encadre, EnTetePage, Erreurs, LienDoc, Liste, Route, Section, Sous, SurCettePage, Tableau, curl, curlGet, json,
} from '@/components/doc-api/elements';
import { useT } from '@/lib/i18n';
import { CLIENT_ID, EXEMPLES_CORPS, EXEMPLES_REPONSES } from '@/lib/api-exemples';

/** LA CLÉ D'UNE AGENCE : une seule pour tous ses clients. Deux routes à elle, et l'en-tête qui la fait travailler chez l'un d'eux. */
export default function ApiAgencesPage() {
  return <CadreDoc page="agencies">{() => <Agences />}</CadreDoc>;
}

/** La même commande, chez le client nommé : l'en-tête se glisse avant la dernière ligne. */
const chezLeClient = (commande: string): string => {
  const lignes = commande.split('\n');
  return [lignes[0], `  -H "X-Client-Id: ${CLIENT_ID}" \\`, ...lignes.slice(1)].join('\n');
};

function Agences() {
  const t = useT();
  const commande = t('Commande', 'Command');
  const erreurs = t('Erreurs', 'Errors');
  return (
    <>
      <EnTetePage page="agencies">
        <p>
          {t(
            'Vous êtes une agence ? Une seule clé suffit pour tous vos clients : elle les liste, en crée, et travaille chez chacun d’eux avec toutes les routes de cette API.',
            'Are you an agency? A single key covers all your clients: it lists them, creates them, and works in each one’s workspace with every route of this API.',
          )}
        </p>
      </EnTetePage>
      <SurCettePage page="agencies" />

      <Section id="cle" titre={t('Votre clé', 'Your key')}>
        <p>
          {t('Dans l’espace de votre agence, créez une clé d’API et cochez', 'In your agency’s workspace, create an API key and tick')} <C>clients:manage</C>
          {t(', avec les droits des routes que vous appellerez chez vos clients. Une clé sans ce droit reste dans l’espace de votre agence.',
            ', plus the scopes of the routes you will call for your clients. A key without this scope stays in your agency’s workspace.')}
        </p>
        <Encadre sorte="attention">
          <p>{t('Cette clé ouvre tous vos clients : gardez-la sur un serveur, jamais dans une page web ni chez un client.', 'This key opens every client: keep it on a server, never in a web page nor at a client’s.')}</p>
        </Encadre>
      </Section>

      <Section id="chez-un-client" titre={t('Travailler chez un client', 'Working for a client')}>
        <p>
          {t('Ajoutez l’en-tête X-Client-Id à n’importe quelle autre route, avec l’id du client. L’appel se fait alors dans son espace : ses contacts, son numéro, son offre, son journal.',
            'Add the X-Client-Id header to any other route, with the client’s id. The call then runs in that client’s workspace: its contacts, its number, its plan, its log.')}
        </p>
        <Bloc legende={commande}>{chezLeClient(curl('/v1/contacts', EXEMPLES_CORPS.contactCreer.corps))}</Bloc>
        <Liste>
          <li>{t('Sans l’en-tête, l’appel se fait dans l’espace de votre agence.', 'Without the header, the call runs in your agency’s workspace.')}</li>
          <li>{t('Le débit par minute est celui de votre agence, tous clients confondus. Le quota du jour (envois, fiches) est celui de chaque client.', 'The per-minute rate is your agency’s, all clients together. The daily quota (sends, records) is each client’s.')}</li>
          <li>{t('L’en-tête ne vaut que pour cette API. Avec Claude, chaque outil demande le client :', 'The header only applies to this API. With Claude, every tool asks for the client:')} <LienDoc page="mcp">{t('MCP', 'MCP')}</LienDoc>.</li>
        </Liste>
        <Sous>{erreurs}</Sous>
        <Erreurs
          lignes={[
            ['client_not_found', t('Aucun client de votre agence n’a cet id.', 'No client of your agency has this id.')],
            ['missing_scope', t('La clé n’a pas clients:manage.', 'The key lacks clients:manage.')],
            ['tenant_locked', t('L’espace du client est suspendu.', 'The client’s workspace is suspended.')],
          ]}
        />
      </Section>

      <Route ep="GET /v1/clients">
        <Bloc legende={commande}>{curlGet('/v1/clients')}</Bloc>
        <Sous>{t('Réponse 200', '200 response')}</Sous>
        <Bloc legende="JSON">{json(EXEMPLES_REPONSES.clients)}</Bloc>
        <Tableau
          entetes={[t('Champ', 'Field'), t('Sens', 'Meaning')]}
          lignes={[
            { cle: 'on_free_until_top_up', cellules: [<C key="c">on_free_until_top_up</C>, t('Présent, à true, quand votre crédit ne paie plus sa formule : il est en Free et la retrouve à votre prochaine recharge.', 'Present, true, when your credit no longer pays their plan: they are on Free and get it back on your next top-up.')] },
            { cle: 'keeps_until_month_end', cellules: [<C key="c">keeps_until_month_end</C>, t('Présent quand vous avez baissé sa formule : l’ancienne (plan) est payée, il la garde jusqu’à until.', 'Present once you have lowered their plan: the former one (plan) is paid, they keep it until until.')] },
            { cle: 'whatsapp_number', cellules: [<C key="c">whatsapp_number</C>, t('null tant qu’aucun numéro n’est connecté. state : connected, unlinked (délié par un administrateur) ou cut_by_meta (coupé par Meta).', 'null until a number is connected. state: connected, unlinked (by an administrator) or cut_by_meta.')] },
            { cle: 'ai', cellules: [<C key="c">ai</C>, t('none : pas d’IA. budget : given_eur et left_eur, en euros. unlimited : seul le crédit de votre agence, vide, l’arrête.', 'none: no AI. budget: given_eur and left_eur, in euros. unlimited: only your agency’s credit, once empty, stops it.')] },
            { cle: 'credit_line', cellules: [<C key="c">credit_line</C>, t('null sans ligne de crédit. balance_eur : son solde. Arrêtée (stopped), elle marche jusqu’à until.', 'null without a credit line. balance_eur: its balance. Once stopped, it runs until the until date.')] },
          ]}
        />
        <Sous>{erreurs}</Sous>
        <Erreurs lignes={[['agency_required', t('L’espace de la clé n’est pas celui d’une agence, ou l’appel porte X-Client-Id.', 'The key’s workspace is not an agency’s, or the call carries X-Client-Id.')]]} />
      </Route>

      <Route ep="POST /v1/clients">
        <Bloc legende={commande}>{curl('/v1/clients', EXEMPLES_CORPS.clientCreer.corps)}</Bloc>
        <Sous>{t('Réponse 201', '201 response')}</Sous>
        <Bloc legende="JSON">{json(EXEMPLES_REPONSES.clientCree)}</Bloc>
        <Liste>
          <li>{t('ai_mode : none (par défaut), budget (avec ai_budget_eur, en euros entiers) ou unlimited. Payé par le crédit de votre agence.', 'ai_mode: none (default), budget (with ai_budget_eur, in whole euros) or unlimited. Paid from your agency’s credit.')}</li>
          <li>{t('Le numéro du client, sa formule payante et sa ligne de crédit se choisissent dans la console, où vous lisez leur prix.', 'The client’s number, paid plan and credit line are chosen in the console, where you read their price.')}</li>
          <li>{t('Deux appels identiques créent deux clients : avant de réessayer, relisez la liste.', 'Two identical calls create two clients: before retrying, read the list again.')}</li>
        </Liste>
        <Sous>{erreurs}</Sous>
        <Erreurs
          lignes={[
            ['client_limit_reached', t('Vous avez déjà tous les clients en Free que vous pouvez avoir.', 'You already have every Free client you may have.')],
            ['agency_suspended', t('Le compte de votre agence est suspendu.', 'Your agency’s account is suspended.')],
            ['agency_required', t('L’espace de la clé n’est pas celui d’une agence.', 'The key’s workspace is not an agency’s.')],
          ]}
        />
      </Route>
    </>
  );
}
