'use client';

import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { Modale } from './Modale';
import { MbaTabs } from './MbaTabs';
import { Bloc, Etapes } from './doc-api/elements';
import { useT } from '@/lib/i18n';
import { COMMANDES_PLUGIN, COMMANDE_DEMARRAGE, SERVEUR_PLUGIN_MCP } from '@/lib/demarrer';
import { useAdresseApi, useChezNous } from '@/lib/marque-contexte';

/**
 * « UTILISER AVEC CLAUDE / CHATGPT » (demande de Julien, 2026-11-19) : l'entrée posée en bas de la barre, au-dessus de
 * Paramètres, et sa fenêtre qui dit comment piloter l'espace depuis Claude, ChatGPT, Claude Code ou une autre IA (plan
 * 2026-12-25, lot 4 : le chemin commun à toutes, l'adresse du connecteur).
 *
 * 🔴 AUCUNE CLÉ D'API : les quatre chemins passent par l'autorisation OAuth de `/mcp`, sur l'API publique (jamais le domaine
 * de la console, où `/mcp` rend 404). Une clé ouvrirait MOINS d'outils (ceux qui agissent au nom d'une personne exigent
 * OAuth) : la proposer ici serait le mauvais conseil. Le détail et le chemin à clé restent sur Developers > Serveur MCP.
 *
 * 🔴 CHEZ LE CLIENT D'UNE AGENCE, l'adresse neutre et la commande ordinaire de Claude Code : notre adresse et notre plugin portent
 * notre nom.
 *
 * ⚠️ RÉSERVÉE AUX ADMINS par l'appelant (décision de Julien) : seul un administrateur peut autoriser la connexion.
 *
 * Les onglets servent aussi l'accueil d'une Free et `/demarrer` (`PiloterDepuisClaude`), ouverts sur Claude Code.
 *
 * ⚠️ Les menus de Claude et de ChatGPT sont ceux de leurs aides au 2026-11-19 (Anthropic : Personnaliser > Connecteurs ;
 * OpenAI : la page des plugins, « Add custom MCP server ») ; les libellés français de ChatGPT sont ceux de son application pour
 * Windows au 2026-12-27. Ils bougent : à relire quand un client ne les trouve pas.
 */

type Onglet = 'claude' | 'chatgpt' | 'claude-code' | 'autre';

/** Le nom du serveur dans Claude Code, chez le client d'une agence. */
const SERVEUR_NEUTRE = 'console';

export function UtiliserAvecIA() {
  const t = useT();
  const chezNous = useChezNous();
  const [ouverte, setOuverte] = useState(false);
  const [dernier, setDernier] = useState<Onglet>('claude');

  return (
    <>
      <button
        type="button"
        data-testid="utiliser-avec-ia"
        onClick={() => setOuverte(true)}
        className="mb-1 flex w-full items-center gap-2.5 rounded-controle px-3 py-2 text-left text-sm leading-snug text-ink-500 transition-colors duration-150 hover:bg-ink-100 hover:text-ink-900"
      >
        {/* Décoratifs : le libellé dit déjà les deux noms (`alt` vide, comme `logoDuModele`). Deux PNG de 16 px servis
            tels quels, comme les logos des modèles : `next/image` n'y gagnerait rien. */}
        <span className="flex shrink-0 items-center -space-x-1">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/llm/anthropic.png" alt="" className="h-4 w-4 rounded-full bg-white ring-1 ring-white" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/llm/openai.png" alt="" className="h-4 w-4 rounded-full bg-white ring-1 ring-white" />
        </span>
        {t('Utiliser avec Claude / ChatGPT', 'Use with Claude / ChatGPT')}
      </button>

      {/* 🔴 PAR UN PORTAIL : le bouton vit dans la barre, dont le conteneur `sticky` crée son propre plan d'empilement. Rendue
          sur place, la fenêtre restait sous les interrupteurs de la page (vu à l'écran le 2026-11-19). */}
      {ouverte && createPortal(
        <Modale
          titre={t('Piloter votre espace depuis Claude ou ChatGPT', 'Run your workspace from Claude or ChatGPT')}
          sousTitre={t(
            'L’assistant agit dans votre espace par nos outils : il lit les conversations, crée un modèle, prépare une campagne, règle l’agent IA. Aucune clé à copier.',
            'The assistant acts in your workspace through our tools: it reads conversations, creates a template, prepares a campaign, sets up the AI agent. No key to copy.',
          )}
          testId="fenetre-utiliser-avec-ia"
          onClose={() => setOuverte(false)}
        >
          <div className="space-y-4">
            <OngletsIA depart={dernier} surChoix={setDernier} />

            <p className="border-t border-ink-100 pt-3 text-xs text-ink-500">
              {t(
                'Seul un administrateur de l’espace peut autoriser la connexion. Retirer l’accès : Developers > Clés d’API.',
                'Only a workspace administrator can authorize the connection. To remove access: Developers > API keys.',
              )}
              {chezNous && (
                <>
                  {' '}{t('Cursor, VS Code et les autres clients : ', 'Cursor, VS Code and other clients: ')}
                  <Link href="/developers/mcp" onClick={() => setOuverte(false)} className="font-medium text-brand-600 underline underline-offset-2 hover:text-brand-700">
                    {t('Serveur MCP', 'MCP server')}
                  </Link>
                  .
                </>
              )}
            </p>
          </div>
        </Modale>,
        document.body,
      )}
    </>
  );
}

/**
 * Les gestes pour relier son IA, un onglet par IA. `claudeCode` : ce qu'une page montre à la place des trois commandes
 * (l'accueil d'une Free y ajoute la clé de l'application) ; les autres onglets y prennent alors le cadre de ses blocs.
 */
export function OngletsIA({ depart = 'claude', surChoix, claudeCode }: { depart?: Onglet; surChoix?: (o: Onglet) => void; claudeCode?: ReactNode }) {
  const t = useT();
  const chezNous = useChezNous();
  const adresse = `${useAdresseApi()}/mcp`;
  const [onglet, setOnglet] = useState<Onglet>(depart);
  return (
    <>
      <MbaTabs
        tabs={[
          { key: 'claude', label: 'Claude' },
          { key: 'chatgpt', label: 'ChatGPT' },
          { key: 'claude-code', label: 'Claude Code' },
          { key: 'autre', label: t('Une autre IA', 'Another AI') },
        ]}
        active={onglet}
        onSelect={(k) => { setOnglet(k as Onglet); surChoix?.(k as Onglet); }}
      />
      {onglet === 'claude-code' && claudeCode ? claudeCode : (
        <div className={`space-y-3 text-sm leading-relaxed text-ink-700 ${claudeCode ? 'rounded-carte border border-ink-200 bg-white p-5' : ''}`} data-testid={`ia-onglet-${onglet}`}>
          {onglet === 'claude' && (
            <Etapes>
              <li>
                {t('Dans Claude (site ou application) : ', 'In Claude (web or app): ')}
                <strong className="text-ink-900">{t('Personnaliser > Connecteurs', 'Customize > Connectors')}</strong>
                {t(', puis « + » et « Ajouter un connecteur personnalisé ».', ', then “+” and “Add custom connector”.')}
              </li>
              <li className="space-y-2">
                <p>{t('Nom : Messaging Me. Adresse du serveur :', 'Name: Messaging Me. Server URL:')}</p>
                <Bloc legende={t('Adresse', 'URL')} testid="ia-adresse-claude">{adresse}</Bloc>
              </li>
              <li>
                {t(
                  'Cliquez « Ajouter », puis « Se connecter ». Notre page d’autorisation s’ouvre : connectez-vous et choisissez cet espace.',
                  'Click “Add”, then “Connect”. Our authorization page opens: sign in and pick this workspace.',
                )}
              </li>
              <li>{t('Essayez : « Où en est mon espace Messaging Me ? »', 'Try: “Where does my Messaging Me workspace stand?”')}</li>
            </Etapes>
          )}

          {onglet === 'chatgpt' && (
            <Etapes>
              <li>
                {t('Sur chatgpt.com ou dans l’application, ouvrez ', 'On chatgpt.com, open ')}
                <strong className="text-ink-900">{t('Plugins', 'Plugins')}</strong>
                {t(', puis « + » (« Ajouter » dans l’application) et « Ajouter un serveur MCP personnalisé ».', ', then “+” and “Add custom MCP server”.')}
                {' '}
                {t('Elle n’y est pas ? OpenAI ne l’ouvre pas à toutes les formules ChatGPT.', 'Not there? OpenAI does not open it to every ChatGPT plan.')}
              </li>
              <li className="space-y-2">
                <p>{t('Nom : Messaging Me. URL du serveur :', 'Name: Messaging Me. Server URL:')}</p>
                <Bloc legende={t('Adresse', 'URL')} testid="ia-adresse-chatgpt">{adresse}</Bloc>
              </li>
              <li>
                {t(
                  'Authentification : OAuth. Cochez « Je comprends et souhaite continuer », puis « Créer en tant que plugin » et « Connecter Messaging Me ». Notre page d’autorisation s’ouvre : connectez-vous et choisissez cet espace.',
                  'Authentication: OAuth. Accept the warning, “Create as a plugin”, then install it. Our authorization page opens: sign in and pick this workspace.',
                )}
              </li>
              <li>
                {t(
                  'Dans une conversation, tapez « @ », choisissez Messaging Me et demandez : « Où en est mon espace ? ». Pour valider chaque message avant son envoi, n’autorisez sans accord que les outils en lecture seule : réglages de ChatGPT, « Plugins », Messaging Me.',
                  'In a chat, type “@”, pick Messaging Me and ask: “Where does my workspace stand?”. To approve every message before it is sent, choose “Allow read-only tools” in ChatGPT’s settings, “Plugins”, Messaging Me.',
                )}
              </li>
            </Etapes>
          )}
          {/* Chaque écran de ChatGPT, en images. Notre site porte notre nom : jamais chez le client d'une agence. */}
          {onglet === 'chatgpt' && chezNous && (
            <a
              href={t('https://app.messagingme.fr/aide/brancher-messaging-me-dans-chatgpt/', 'https://app.messagingme.fr/en/help/connect-messaging-me-to-chatgpt/')}
              target="_blank" rel="noopener noreferrer" data-testid="ia-guide-chatgpt"
              className="inline-block text-sm font-medium text-brand-600 hover:underline"
            >
              {t('Le guide pas à pas', 'The step-by-step guide')}
            </a>
          )}

          {onglet === 'claude-code' && (
            <Etapes>
              {chezNous ? (
                <li className="space-y-2">
                  <p>{t('Installez le plugin, une commande après l’autre :', 'Install the plugin, one command after the other:')}</p>
                  {COMMANDES_PLUGIN.map((c, i) => (
                    <Bloc key={c} legende={t(`Commande ${i + 1}`, `Command ${i + 1}`)}>{c}</Bloc>
                  ))}
                </li>
              ) : (
                <li className="space-y-2">
                  <p>{t('Ajoutez le serveur, dans un terminal :', 'Add the server, in a terminal:')}</p>
                  <Bloc legende={t('Commande', 'Command')}>{`claude mcp add --transport http ${SERVEUR_NEUTRE} ${adresse}`}</Bloc>
                </li>
              )}
              <li>
                {t('Autorisez : ', 'Authorize: ')}<code className="font-mono text-ink-900">/mcp</code>
                {t(', choisissez ', ', pick ')}<code className="font-mono text-ink-900">{chezNous ? SERVEUR_PLUGIN_MCP : SERVEUR_NEUTRE}</code>
                {t(', puis « Authenticate », et choisissez cet espace.', ', then “Authenticate”, and pick this workspace.')}
              </li>
              {chezNous && (
                <li className="space-y-2">
                  <p>{t('Lancez la mise en service guidée :', 'Start the guided setup:')}</p>
                  <Bloc legende={t('Commande', 'Command')}>{COMMANDE_DEMARRAGE}</Bloc>
                </li>
              )}
            </Etapes>
          )}

          {onglet === 'autre' && (
            <Etapes>
              <li>
                {t(
                  'Dans les réglages de votre IA (Codex, Cursor, Mistral, Perplexity ou une autre), ajoutez un connecteur MCP personnalisé.',
                  'In your AI’s settings (Codex, Cursor, Mistral, Perplexity or another), add a custom MCP connector.',
                )}
              </li>
              <li className="space-y-2">
                <p>{t('Nom : Messaging Me. Adresse du serveur :', 'Name: Messaging Me. Server URL:')}</p>
                <Bloc legende={t('Adresse', 'URL')} testid="ia-adresse-autre">{adresse}</Bloc>
              </li>
              <li>
                {t(
                  'Autorisez-le : notre page d’autorisation s’ouvre, connectez-vous et choisissez cet espace.',
                  'Authorize it: our authorization page opens, sign in and pick this workspace.',
                )}
              </li>
              <li>{t('Essayez : « Où en est mon espace Messaging Me ? »', 'Try: “Where does my Messaging Me workspace stand?”')}</li>
            </Etapes>
          )}
        </div>
      )}
    </>
  );
}
