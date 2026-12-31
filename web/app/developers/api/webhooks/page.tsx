'use client';

import Link from 'next/link';
import { CadreDoc } from '@/components/doc-api/CadreDoc';
import { Bloc, C, Encadre, EnTetePage, Liste, Section, Tableau } from '@/components/doc-api/elements';
import { useT } from '@/lib/i18n';
import { REFERRAL_EXEMPLE, TYPES_DOCUMENTES } from '@/lib/evenements-dictionnaire';

/**
 * LES WEBHOOKS SORTANTS (lot 12) : l'enveloppe, la signature, les réessais et chaque type. Les types et leurs champs
 * sont tenus au contrat du serveur (`src/evenements/types.ts`) par `tests/web-evenements-parite.test.ts`.
 */
export default function ApiWebhooksPage() {
  return <CadreDoc page="webhooks">{() => <Contenu />}</CadreDoc>;
}

/** L'enveloppe d'exemple : un objet sérialisé, jamais du JSON écrit à la main (`tests/api-exemples.test.ts`). */
const ENVELOPPE = JSON.stringify({
  id: 'evt_5f0c2b9e8d7a4c1b9e3f6a2d4c8b1e07',
  type: 'message.received',
  created_at: '2026-10-08T14:03:11.000Z',
  workspace_id: '3f2a9c1e-…',
  data: {
    contact: {
      id: '8b1e07c4-…', phone: '+33612345678', name: 'Claire', external_id: null, opted_out: { whatsapp: false, rcs: false },
      conversation_url: 'https://console.messagingme.app/inbox?c=…&e=3f2a9c1e-…',
    },
    channel: 'whatsapp',
    message_id: 'wamid.…',
    message_type: 'text',
    text: 'Bonjour, où en est ma commande ?',
    transcription: null,
    button: null,
    referral: null,
  },
}, null, 2);

/** La publicité d'un message, les clés de `PubDuMessage` (`src/evenements/types.ts`), tenues par `tests/web-evenements-parite.test.ts`. */
const REFERRAL = JSON.stringify(REFERRAL_EXEMPLE, null, 2);

/** La réponse de l'application à `conversation.needs_reply`, sérialisée elle aussi. */
const REPONSE = JSON.stringify({ contactId: '8b1e07c4-…', text: 'Bonjour Claire, votre commande part demain.' }, null, 2);

const VERIFICATION = [
  "import crypto from 'node:crypto';",
  '',
  '// Le corps BRUT reçu (une chaîne), jamais l’objet déjà analysé : la signature porte sur ces octets-là.',
  'export function verifier(corpsBrut, entetes, secret = process.env.MESSAGINGME_WEBHOOK_SECRET) {',
  "  const id = entetes['webhook-id'];",
  "  const horodatage = entetes['webhook-timestamp'];",
  '  // Refuser un envoi de plus de 5 minutes : un rejeu d’un message intercepté ne passe pas.',
  '  if (Math.abs(Date.now() / 1000 - Number(horodatage)) > 300) return false;',
  "  const cle = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');",
  "  const attendue = crypto.createHmac('sha256', cle).update(id + '.' + horodatage + '.' + corpsBrut).digest('base64');",
  "  // Plusieurs signatures pendant une rotation du secret, séparées par une espace : une seule suffit.",
  "  return entetes['webhook-signature'].split(' ').some((s) => {",
  "    const [version, valeur] = s.split(',');",
  "    return version === 'v1' && valeur.length === attendue.length",
  '      && crypto.timingSafeEqual(Buffer.from(valeur), Buffer.from(attendue));',
  '  });',
  '}',
].join('\n');

function Contenu() {
  const t = useT();
  return (
    <>
      <EnTetePage page="webhooks">
        <p>
          {t(
            'Votre application reçoit en direct ce qui se passe sur WhatsApp : chaque événement part en POST vers l’adresse que vous inscrivez, signé et horodaté. Les adresses se gèrent dans ',
            'Your app receives what happens on WhatsApp as it happens: each event is POSTed to the address you register, signed and timestamped. Addresses are managed in ',
          )}
          <Link href="/developers/evenements" className="font-medium text-brand-600 underline underline-offset-2 hover:text-brand-700">
            {t('Developers > Webhooks sortants', 'Developers > Outgoing webhooks')}
          </Link>
          {t(', ou depuis Claude Code par l’outil MCP create_webhook_endpoint.', ', or from Claude Code with the create_webhook_endpoint MCP tool.')}
        </p>
      </EnTetePage>

      <Section id="enveloppe" titre={t('L’enveloppe', 'The envelope')}>
        <p>{t('Le même format pour tous les événements : seul data change selon type.', 'The same format for every event: only data changes with type.')}</p>
        <Bloc legende={t('Corps reçu', 'Received body')}>{ENVELOPPE}</Bloc>
        <Liste>
          <li>{t('id est stable : le même au réessai et au rejeu. Gardez les id déjà traités pour ignorer un doublon (la livraison est « au moins une fois »).', 'id is stable: the same on retry and replay. Keep processed ids to ignore a duplicate (delivery is “at least once”).')}</li>
          <li>{t('Aucun ordre n’est garanti entre deux événements : un message lu peut arriver avant le message livré.', 'No ordering is guaranteed between two events: a read message may arrive before the delivered one.')}</li>
          <li>{t('Le contenu est figé au moment de l’événement : un réessai renvoie exactement le même corps.', 'The content is frozen when the event happens: a retry sends exactly the same body.')}</li>
        </Liste>
      </Section>

      <Section id="signature" titre={t('Vérifier la signature', 'Verifying the signature')}>
        <p>
          {t('Le format est celui de Standard Webhooks : trois en-têtes, ', 'The format is Standard Webhooks: three headers, ')}
          <C>webhook-id</C>, <C>webhook-timestamp</C>, <C>webhook-signature</C>
          {t(', et une signature HMAC-SHA256 de ', ', and an HMAC-SHA256 signature of ')}<C>id.timestamp.corps</C>
          {t(' avec la clé qui suit whsec_ dans votre secret. Les bibliothèques Standard Webhooks de tous les langages la vérifient telles quelles.', ' with the key after whsec_ in your secret. Standard Webhooks libraries in every language verify it as is.')}
        </p>
        <Bloc legende={t('Vérification en Node.js', 'Verification in Node.js')}>{VERIFICATION}</Bloc>
        <Encadre sorte="obligatoire">
          {t(
            'Rangez le secret dans une variable d’environnement de votre application, jamais dans le code ni dans un fichier suivi par git. Il n’est montré qu’une fois ; un secret perdu se renouvelle (l’ancien signe encore 24 h).',
            'Store the secret in an environment variable of your app, never in the code nor in a file tracked by git. It is shown only once; a lost secret is rotated (the old one keeps signing for 24 h).',
          )}
        </Encadre>
      </Section>

      <Section id="reessais" titre={t('Réponse et réessais', 'Response and retries')}>
        <Liste>
          <li>{t('Répondez 2xx dans les 10 secondes : l’événement est livré. Traitez le travail long après avoir répondu.', 'Answer 2xx within 10 seconds: the event is delivered. Do long work after answering.')}</li>
          <li>{t('Toute autre réponse, ou aucune, fait réessayer : 30 s, 2 min, 10 min, 30 min, puis toutes les heures, pendant 24 h.', 'Any other answer, or none, triggers a retry: 30 s, 2 min, 10 min, 30 min, then hourly, for 24 h.')}</li>
          <li>{t('410 Gone arrête les réessais de cet événement. Les redirections ne sont pas suivies.', '410 Gone stops retrying that event. Redirects are not followed.')}</li>
          <li>{t('Chaque envoi se lit dans le journal de l’adresse (corps envoyé, réponse, tentatives) et se rejoue d’un clic.', 'Each delivery is visible in the address log (body sent, response, attempts) and can be replayed in one click.')}</li>
        </Liste>
      </Section>

      <Section id="types" titre={t('Les événements', 'The events')}>
        <p>{t('Chaque adresse choisit ses types. Les accusés de livraison sont décochés par défaut : une campagne en produit jusqu’à trois par destinataire.', 'Each address picks its types. Delivery receipts are unchecked by default: a campaign produces up to three per recipient.')}</p>
        <Tableau
          entetes={[t('Type', 'Type'), t('Quand', 'When'), t('Champs de data', 'data fields')]}
          lignes={TYPES_DOCUMENTES.map((d) => ({
            cle: d.type,
            cellules: [
              <C key="t">{d.type}</C>,
              <span key="q">{t(d.quand[0], d.quand[1])}{d.decocheParDefaut ? ` ${t('(décoché par défaut)', '(unchecked by default)')}` : ''}</span>,
              <span key="c" className="font-mono text-xs">{d.champs.join(', ')}</span>,
            ],
          }))}
        />
        <p>{t('Le contact porte son id, son numéro (phone), son nom, son identifiant externe et ses désabonnements.', 'The contact carries its id, number (phone), name, external id and opt-outs.')}</p>
        <Liste>
          <li>{t('phone vaut null quand la personne vous écrit sous un nom d’utilisateur WhatsApp, sans montrer son numéro. Pour reconnaître un client, servez-vous de contact.id.', 'phone is null when the person writes to you under a WhatsApp username, without showing their number. To recognise a customer, use contact.id.')}</li>
          <li>{t('Quand l’espace a atteint la limite de contacts de sa formule, le message d’une personne encore inconnue n’est pas enregistré et ne déclenche aucun événement. Les contacts déjà connus continuent. En Business et en Entreprise, vous pouvez choisir que le contact le plus ancien laisse sa place. Vos administrateurs sont prévenus par e-mail avant la limite.', 'When the workspace has reached the contact limit of its plan, a message from a person not yet known is not recorded and triggers no event. Contacts already known carry on. On Business and Enterprise, you can choose that the oldest contact makes room. Your administrators are warned by e-mail before the limit.')}</li>
        </Liste>
      </Section>

      <Section id="publicite" titre={t('La publicité d’un message', 'The ad behind a message')}>
        <p>
          {t('Quand un client vous écrit depuis une publicité Click-to-WhatsApp, ', 'When a customer writes to you from a Click-to-WhatsApp ad, ')}
          <C>message.received</C>
          {t(' porte cette publicité dans ', ' carries that ad in ')}<C>data.referral</C>
          {t(', à partir de la formule Solo :', ', from the Solo plan:')}
        </p>
        <Bloc legende="data.referral">{REFERRAL}</Bloc>
        <Liste>
          <li>{t('source_id est l’identifiant de la publicité chez Meta (ou de la publication, quand source_type vaut post), headline son titre, source_url son lien.', 'source_id is the ID of the ad at Meta (or of the post, when source_type is post), headline its title, source_url its link.')}</li>
          <li>{t('ctwa_clid identifie le clic, pour renvoyer une conversion à Meta. Il vaut null quand Meta ne l’envoie pas, ce qui est courant, surtout sur les numéros européens : pour attribuer un prospect, appuyez-vous sur source_id.', 'ctwa_clid identifies the click, to send a conversion back to Meta. It is null when Meta does not send it, which is common, especially on European numbers: to attribute a lead, rely on source_id.')}</li>
          <li>{t('Meta ne joint la publicité qu’au premier message après le clic : gardez-la à ce moment-là. referral vaut null sur tous les autres messages, et toujours en Free.', 'Meta attaches the ad only to the first message after the click: store it then. referral is null on every other message, and always on Free.')}</li>
        </Liste>
      </Section>

      <Section id="telephone" titre={t('La réponse tapée sur le téléphone', 'A reply typed on the phone')}>
        <p>
          {t('Quand votre numéro reste dans l’application WhatsApp Business, quelqu’un peut répondre à un client depuis son téléphone. ', 'When your number stays in the WhatsApp Business app, someone can reply to a customer from their phone. ')}
          <C>message.sent_from_phone</C>
          {t(' le dit aussitôt à votre application, à partir de la formule Solo : elle sait que le client a eu sa réponse, et n’en envoie pas une deuxième.', ' tells your app right away, from the Solo plan: it knows the customer has been answered, and does not reply a second time.')}
        </p>
        <Liste>
          <li>{t('Ce type se coche exprès, à la création de l’adresse ou plus tard : il n’est jamais envoyé sans avoir été demandé.', 'Pick this type on purpose, when creating the address or later: it is never sent unless asked for.')}</li>
          <li>{t('text porte le texte, ou la légende d’un média ; le fichier lui-même n’est pas envoyé. Une modification ou une suppression faite sur le téléphone ne produit pas d’événement.', 'text carries the text, or the caption of a media; the file itself is not sent. An edit or a deletion made on the phone produces no event.')}</li>
          <li>{t('Les messages automatiques de l’application WhatsApp Business (accueil, absence) arrivent sous la même forme : Meta ne les distingue pas d’une réponse tapée.', 'Automatic messages of the WhatsApp Business app (greeting, away) arrive in the same form: Meta does not tell them apart from a typed reply.')}</li>
          <li>{t('Les messages envoyés par la console, l’API, une campagne ou un agent IA n’en produisent pas non plus.', 'Messages sent by the console, the API, a campaign or an AI agent do not produce one either.')}</li>
        </Liste>
      </Section>

      <Section id="repondre" titre={t('Mon application répond', 'My app answers')}>
        <p>
          {t(
            'Désignez une adresse dans « Qui répond au client » (Accueil), ou par l’outil MCP set_default_responder en mode application : chaque message que personne ne tient lui arrive en ',
            'Pick an address in “Who answers the customer” (Home), or with the set_default_responder MCP tool in application mode: each message nobody handles reaches it as ',
          )}
          <C>conversation.needs_reply</C>
          {t(', sans abonnement à cocher, devant les autres envois. Votre application répond par l’API, avec la clé d’API de l’espace :', ', with no type to check, ahead of other deliveries. Your app answers through the API, with the workspace API key:')}
        </p>
        <Bloc legende="POST /v1/messages/whatsapp">{REPONSE}</Bloc>
        <Liste>
          <li>{t('Répondez 2xx tout de suite au webhook, puis envoyez la réponse : la conversation reste à votre application, hors de la file « À traiter » de l’équipe.', 'Answer the webhook 2xx right away, then send the reply: the conversation stays with your app, out of the team’s “To handle” queue.')}</li>
          <li>{t('La fenêtre de 24 h s’applique : la réponse part tant que le client a écrit dans les 24 dernières heures.', 'The 24-hour window applies: the reply goes out as long as the customer wrote in the last 24 hours.')}</li>
          <li>{t('Répondez à conversation.needs_reply seulement : si l’adresse reçoit aussi message.received, le même message y arrive deux fois, et une réponse aux deux partirait deux fois. La clé d’API doit porter le droit sends:create.', 'Answer conversation.needs_reply only: if the address also receives message.received, the same message arrives twice, and answering both would reply twice. The API key needs the sends:create scope.')}</li>
          <li>{t('Un formulaire WhatsApp que le client vient d’envoyer arrive avec ses réponses dans form_response (null pour tout autre message), jusqu’à 2 000 caractères : au-delà, form_response vaut null.', 'A WhatsApp form the customer just submitted arrives with its answers in form_response (null for any other message), up to 2,000 characters: beyond that, form_response is null.')}</li>
          <li>{t('Ces réponses ne comptent dans aucun quota quotidien de l’API ; le plafond par minute s’applique.', 'These replies count toward no API daily quota; the per-minute cap applies.')}</li>
          <li>{t('Aucun repli : si votre application ne répond pas, personne ne le fait à sa place. Une adresse en pause, supprimée ou au-delà de votre offre rend les messages à l’équipe.', 'No fallback: if your app does not answer, nobody does in its place. A paused or deleted address, or one beyond your plan, hands the messages back to the team.')}</li>
        </Liste>
      </Section>
    </>
  );
}
