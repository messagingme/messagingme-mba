'use client';

import { CadreDoc } from '@/components/doc-api/CadreDoc';
import {
  Bloc, C, Encadre, EnTetePage, Erreurs, LienDoc, Liste, Route, Section, Sous, SurCettePage, Tableau, curl, curlDelete, curlGet, json,
} from '@/components/doc-api/elements';
import { useT } from '@/lib/i18n';
import { EXEMPLES_CORPS, EXEMPLES_REPONSES } from '@/lib/api-exemples';

/**
 * LES SCÉNARIOS PAR L'API (spec 2026-11-02-scenarios-api) : une recette, compilée en scénario et publiée aussitôt. La
 * liste des scénarios publiés reste au catalogue (`catalogs`) ; leur envoi passe par `sends`.
 */
export default function ApiScenariosPage() {
  return <CadreDoc page="scenarios">{() => <Scenarios />}</CadreDoc>;
}

const ID = '/v1/scenarios/7d2e4c1a-3b5f-4e6d-8a9b-0c1d2e3f4a5b';

function Scenarios() {
  const t = useT();
  const commande = t('Commande', 'Command');
  const erreurs = t('Erreurs', 'Errors');

  return (
    <>
      <EnTetePage page="scenarios">
        <p>
          {t(
            'Créer un scénario simple sans ouvrir la console, avec le droit scenarios:write : un template et ses boutons, lien compris, des messages à réponses rapides avec un fichier, des questions dont la réponse se range dans un champ, des formulaires WhatsApp, des attentes, des étiquettes et des champs posés en chemin, des valeurs tirées d’un champ JSON, des e-mails, des appels API déclarés, des fonctions JS, des conditions, un agent IA et ses sorties, l’équipe. Toute écriture le publie aussitôt ; il part ensuite par',
            'Create a simple scenario without opening the console, with the scenarios:write right: a template and its buttons, links included, quick-reply messages with a file, questions whose answer goes into a field, WhatsApp forms, waits, tags and fields set along the way, values taken from a JSON field, emails, declared API calls, JS functions, conditions, an AI agent and its outputs, the team. Every write publishes it at once; it then goes out through',
          )}{' '}
          <LienDoc page="sends">{t('Envois', 'Sends')}</LienDoc>.
        </p>
      </EnTetePage>
      <SurCettePage page="scenarios" />

      <Section id="recette" titre={t('La recette', 'The recipe')}>
        <p>
          {t(
            'Un scénario se décrit par une arborescence d’étapes, sans identifiant ni position. Chaque étape est exactement une de ces treize formes :',
            'A scenario is described as a tree of steps, with no id or position. Each step is exactly one of these thirteen forms:',
          )}
        </p>
        <Tableau
          entetes={[t('Étape', 'Step'), t('Sens', 'Meaning')]}
          lignes={[
            { cle: 'template', cellules: [<C key="c">template</C>, t('Envoie un template APPROUVÉ (nom, langue, variables). boutons : une suite par réponse rapide, nommée par son texte exact ; chacune en demande une. autre_reponse : le contact écrit au lieu de cliquer. si_echec : WhatsApp n’a pas pu livrer le template (numéro sans WhatsApp, injoignable). si_clic : une suite par bouton lien, nommée par son texte, chacune facultative ; elle part quand le contact clique ce lien (seulement un lien que nous suivons, d’un template créé dans la console ou par l’API), et un clic ne rouvre pas la fenêtre de 24 h. Sans aucun bouton, le template termine le parcours.', 'Sends an APPROVED template (name, language, variables). boutons: one next step per quick reply, named by its exact text; each one needs one. autre_reponse: the contact writes instead of tapping. si_echec: WhatsApp could not deliver the template (no WhatsApp on the number, unreachable). si_clic: one next step per link button, named by its text, each optional; it runs when the contact taps that link (only a link we track, from a template created in the console or through the API), and a tap does not reopen the 24-hour window. Without any button, the template ends the scenario.')] },
            { cle: 'message', cellules: [<C key="c">message</C>, t('Un message libre dans la fenêtre de 24 h, avec un fichier facultatif (image JPEG, PNG ou GIF, vidéo MP4, PDF). reponses : 3 réponses rapides au plus, 20 caractères chacune. lien : un bouton qui ouvre une adresse (texte de 20 caractères, url http ou https écrite en entier, sans variable), à la place des réponses rapides, jamais avec elles. Sans réponse rapide, il n’attend pas : suite est l’étape d’après.', 'A free message within the 24-hour window, with an optional file (JPEG, PNG or GIF image, MP4 video, PDF). reponses: 3 quick replies at most, 20 characters each. lien: a button that opens an address (a 20-character texte, an http or https url written in full, without a variable), instead of quick replies, never with them. Without quick replies, it does not wait: suite is the next step.')] },
            { cle: 'agent', cellules: [<C key="c">agent</C>, t('Confie la conversation à un agent IA actif de l’espace, qui la tient et la rend par une de ses sorties. Sans aucune sortie dans la recette, comme avant : ses règles d’arrêt, le transfert à un humain et l’absence de réponse terminent le parcours, « aucune source », le plafond et l’échec passent à l’équipe. Avec sorties (les règles d’arrêt suivies, chacune avec sa suite, même aucune), le câblage est celui de la console : si_humain, sans_reponse, sans_source, si_plafond et si_echec mènent à leur suite, et une sortie non donnée ne mène nulle part (l’équipe la reprend ; le répondeur de l’espace après l’absence de réponse).', 'Hands the conversation to an active AI agent of the workspace, which holds it and gives it back through one of its outputs. Without any output in the recipe, as before: its stop rules, the hand-over to a human and no reply end the scenario, no source, the cap and a failure go to the team. With sorties (the stop rules followed, each with its next step, even none), the wiring is the console’s: si_humain, sans_reponse, sans_source, si_plafond and si_echec lead to their next step, and an output not given leads nowhere (the team takes over; the workspace’s responder after no reply).')] },
            { cle: 'humain', cellules: [<C key="c">humain</C>, t('Passe la conversation à l’équipe (À traiter). Il termine le parcours. Sans rien, au pot commun ; membre : un membre actif de l’espace, à qui elle est affectée ; groupe : un groupe de l’espace (offres Business et Entreprise, sinon plan_feature_unavailable), dont la règle la donne à un agent ou la garde ; jamais les deux.', 'Hands the conversation to the team (To handle). It ends the scenario. With neither, to the shared pool; membre: an active member of the workspace, who gets it; groupe: a group of the workspace (Business and Enterprise plans, otherwise plan_feature_unavailable), whose rule hands it to an agent or keeps it; never both.')] },
            { cle: 'question', cellules: [<C key="c">question</C>, t('Pose une question et attend la réponse, rangée dans champ si vous le donnez. menu : une liste WhatsApp de 10 lignes au plus (titre de 24 caractères, description de 72), chacune avec sa suite ; avec menu, bouton nomme la liste, ranger_choix range le titre choisi et autre_reponse reçoit une réponse écrite ; sans menu, suite vient après la réponse. fichiers_attendus (photo, pdf, document, video, vocal) : la question attend un fichier, qui mène à fichier_recu ; tout autre fichier part comme une réponse écrite ; champ reçoit une mention datée, et un appel_api placé après envoie à sa place un lien vers le fichier, valable 15 minutes. sans_reponse_apres (valeur, et unite : minutes, hours ou days ; 30 jours au plus) mène à sans_reponse : l’équipe, ou une relance (au-delà de 24 h après le dernier message du contact, seul un template l’atteint).', 'Asks a question and waits for the answer, stored in champ if you give it. menu: a WhatsApp list of 10 lines at most (24-character title, 72-character description), each with its next step; with a menu, bouton labels the list, ranger_choix stores the chosen title and autre_reponse takes a written answer; without a menu, suite comes after the answer. fichiers_attendus (photo, pdf, document, video, vocal): the question waits for a file, which leads to fichier_recu; any other file goes like a written answer; champ receives a dated mention, and an appel_api placed after sends a link to the file in its place, valid 15 minutes. sans_reponse_apres (valeur, and unite: minutes, hours or days; 30 days at most) leads to sans_reponse: the team, or a reminder (beyond 24 hours after the contact’s last message, only a template reaches them).')] },
            { cle: 'action', cellules: [<C key="c">action</C>, t('Joue dans l’ordre 10 opérations au plus : etiquette (poser une étiquette), retirer_etiquettes, champ et valeur (donner une valeur à un champ), champ et remplir_avec (maintenant : la date et l’heure du passage ; derniere_saisie : le dernier message écrit par le contact ; jamais un champ JSON), vider_champs. Jamais le consentement du contact. suite : l’étape d’après.', 'Plays up to 10 operations in order: etiquette (add a tag), retirer_etiquettes, champ and valeur (give a field a value), champ and remplir_avec (maintenant: the date and time of the passage; derniere_saisie: the last message the contact wrote; never a JSON field), vider_champs. Never the contact’s consent. suite: the next step.')] },
            { cle: 'attente', cellules: [<C key="c">attente</C>, t('Met le parcours en pause, puis joue suite : un délai (valeur entière, et unite : seconds, minutes, hours ou days ; 59 secondes au plus en secondes, 30 jours au plus en tout), une date (AAAA-MM-JJTHH:MM, dans le fuseau de l’espace, 30 jours au plus après l’écriture), ou les prochaines heures ouvrées (heures_ouvrees : true). Jamais avant le premier envoi. Après 24 h ou plus, une date ou les heures ouvrées, seul un template atteint un contact qui n’a pas écrit.', 'Pauses the scenario, then plays suite: a delay (a whole valeur, and unite: seconds, minutes, hours or days; 59 seconds at most in seconds, 30 days at most in all), a date (YYYY-MM-DDTHH:MM, in the workspace time zone, 30 days at most after the write), or the next business hours (heures_ouvrees: true). Never before the first send. After 24 hours or more, a date or business hours, only a template reaches a contact who has not written.')] },
            { cle: 'formulaire', cellules: [<C key="c">formulaire</C>, t('Envoie un formulaire WhatsApp PUBLIÉ de l’espace (formulaire_id), dans la fenêtre de 24 h, avec un texte (1 024 caractères ; absent : « Formulaire : » et son nom) et le libellé de son bouton (30 caractères ; absent : « Envoyer »), puis attend. Les réponses se rangent comme le formulaire le dit. si_rempli : le contact a renvoyé le formulaire (absent : autre_reponse) ; autre_reponse : il écrit à la place.', 'Sends a PUBLISHED WhatsApp form of the workspace (formulaire_id), within the 24-hour window, with a text (1,024 characters; absent: “Formulaire :” and its name) and the label of its button (30 characters; absent: “Envoyer”), then waits. The answers are saved as the form says. si_rempli: the contact sent the form back (absent: autre_reponse); autre_reponse: they write instead.')] },
            { cle: 'extraire', cellules: [<C key="c">extraire</C>, t('Lit un champ JSON de l’espace (source, là où un appel API range sa réponse) et range des valeurs dans d’autres champs : de 1 à 20 lignes, chacune un chemin (commande.statut, articles[0].nom, articles[-1] ; vide : le JSON entier), un champ, et prendre : valeur (par défaut) ou nombre (les éléments d’une liste). Un chemin absent, ou une source vide, VIDE le champ. suite : l’étape d’après.', 'Reads a JSON field of the workspace (source, where an API call stores its answer) and stores values in other fields: 1 to 20 lines, each a path (order.status, items[0].name, items[-1]; empty: the whole JSON), a field, and prendre: valeur (default) or nombre (the items of a list). A missing path, or an empty source, EMPTIES the field. suite: the next step.')] },
            { cle: 'email', cellules: [<C key="c">email</C>, t('Envoie un e-mail : boite, une boîte d’envoi de l’espace ; modele, un modèle d’e-mail de l’espace (ses variables {{champ}} prennent les valeurs du contact) ; destinataires, de 1 à 3, distincts, chacun une adresse écrite (adresse) ou le champ du contact qui porte la sienne (champ, par exemple email ; jamais name ni wa_id). Le premier est en « À », les suivants en copie cachée. Il n’attend rien : un échec est journalisé et n’arrête jamais le parcours. Demande la fonction e-mail de l’offre. suite : l’étape d’après.', 'Sends an email: boite, a mailbox of the workspace; modele, an email template of the workspace (its {{field}} variables take the contact’s values); destinataires, 1 to 3, distinct, each a written address (adresse) or the contact field holding one (champ, for example email; never name or wa_id). The first is in To, the others in Bcc. It waits for nothing: a failure is logged and never stops the journey. Needs the email feature of the plan. suite: the next step.')] },
            { cle: 'appel_api', cellules: [<C key="c">appel_api</C>, t('Joue un appel déclaré dans Connecteurs API (appel_id) : son adresse, sa méthode, ses variables et son corps vivent là, éprouvés par « Essayer » ; aucune adresse ne se saisit dans la recette. champ : où ranger la réponse (un champ JSON la reçoit entière ; absent, l’appel envoie seulement). Il n’attend rien : un échec vide le champ. Les variables que l’appel lit sur la fiche partent avec lui. suite : l’étape d’après.', 'Runs a call declared in API connectors (appel_id): its address, method, variables and body live there, tested with “Try”; no address is typed in the recipe. champ: where to store the answer (a JSON field receives it whole; absent, the call only sends). It waits for nothing: a failure empties the field. The variables the call reads from the record leave with it. suite: the next step.')] },
            { cle: 'fonction_js', cellules: [<C key="c">fonction_js</C>, t('Transforme une valeur : code (4 000 caractères), le corps d’une fonction qui reçoit la valeur de source (un champ, ou now : la date et l’heure du passage) et la rend transformée par return ; le résultat va dans champ, qu’un échec vide. Le code tourne dans un bac à sable sans réseau, 200 ms au plus. suite : l’étape d’après.', 'Transforms a value: code (4,000 characters), the body of a function that receives the value of source (a field, or now: the date and time of the passage) and returns it transformed with return; the result goes into champ, which a failure empties. The code runs in a sandbox without network, 200 ms at most. suite: the next step.')] },
            { cle: 'condition', cellules: [<C key="c">condition</C>, t('Teste de 1 à 10 familles de haut en bas, sans attendre : le contact suit la PREMIÈRE vraie, sinon sinon. Une famille : nom (40 caractères ; absent : « Si réunie » pour la première, « Famille N »), combiner (all, par défaut : toutes ses conditions ; any : l’une d’elles), clauses (20 au plus) et suite ; une famille ou sinon sans suite termine le parcours. Une condition porte sur un champ de l’espace (ou name, phone, bsuid) avec les opérateurs de son type, comme dans la console (texte, nombre, oui ou non, JSON, date : avant ou après now ou une date, ancienneté en minutes, heures ou jours, 3 650 jours au plus), sur un champ système (systeme:dernier_message_recu, systeme:langue_detectee, systeme:pays, systeme:statut_conversation : is ou is_not, sur a_traiter, en_attente, traitee, urgente, signalee ou archivee, tel qu’il était juste avant le lancement), sur la dernière analyse, une étiquette, le jour, les heures ouvrées, l’heure ou les coordonnées. Jamais sur le consentement : cette condition reste à la console.', 'Tests 1 to 10 groups top to bottom, without waiting: the contact takes the FIRST true one, otherwise sinon. A group: nom (40 characters; absent: “Si réunie” for the first, “Famille N”), combiner (all, the default: all its conditions; any: one of them), clauses (20 at most) and suite; a group or sinon without a next step ends the scenario. A condition reads a field of the workspace (or name, phone, bsuid) with the operators of its type, as in the console (text, number, yes or no, JSON, date: before or after now or a date, age in minutes, hours or days, 3,650 days at most), a system field (systeme:dernier_message_recu, systeme:langue_detectee, systeme:pays, systeme:statut_conversation: is or is_not, on a_traiter, en_attente, traitee, urgente, signalee or archivee, as it was just before the launch), the latest analysis, a tag, the day, business hours, the time or contact details. Never the consent: such a condition stays in the console.')] },
          ]}
        />
        <Liste>
          <li>{t('variables : pour chaque position du template ({{1}} s’écrit 1), un champ de la fiche (champ), un texte fixe (texte), ou le nom ou le numéro du contact (attribut : name ou phone). Absent : les associations posées dans la console.', 'variables: for each template position ({{1}} is written 1), a record field (champ), a fixed text (texte), or the contact’s name or number (attribut: name or phone). Absent: the associations set in the console.')}</li>
          <li>{t('document : { url }, pour un template à en-tête document seulement. Chaque contact reçoit ce PDF à la place du fichier d’exemple du template, sans nouvelle validation de Meta. Refusé quand le template envoie déjà un document propre à chaque destinataire.', 'document: { url }, for a template with a document header only. Every contact receives this PDF in place of the sample file of the template, with no new review by Meta. Refused when the template already sends each recipient a document of their own.')}</li>
          <li>{t('Un fichier se donne par son adresse https publique (16 Mo au plus, 5 Mo pour une image, sans redirection ; celle d’un PDF d’en-tête finit par .pdf). Il est lu une fois à l’écriture pour être vérifié, puis gardé jusqu’à 7 jours chez WhatsApp une fois envoyé : pour changer le fichier, changez son adresse. Un lien signé qui expire finirait par faire échouer les envois.', 'A file is given by its public https address (16 MB at most, 5 MB for an image, no redirect; that of a header PDF ends in .pdf). It is read once at write time to be checked, then kept up to 7 days at WhatsApp once sent: to change the file, change its address. A signed link that expires would end up making the sends fail.')}</li>
          <li>{t('Un template doit être approuvé par Meta avant d’entrer dans une recette : créez-le d’abord par', 'A template must be approved by Meta before it goes into a recipe: create it first with')} <LienDoc page="templates" ancre="creer">POST /v1/templates</LienDoc>.</li>
        </Liste>
      </Section>

      <Route ep="POST /v1/scenarios">
        <p>{t('Compile la recette, publie le scénario et rend la recette relue, son empreinte et son ouverture.', 'Compiles the recipe, publishes the scenario and returns the recipe read back, its fingerprint and its opening.')}</p>
        <Bloc legende={commande}>{curl('/v1/scenarios', EXEMPLES_CORPS.recetteScenario.corps)}</Bloc>
        <Sous>{t('Réponse 201', '201 response')}</Sous>
        <Bloc legende="JSON">{json(EXEMPLES_REPONSES.scenarioCree)}</Bloc>
        <Sous>{erreurs}</Sous>
        <Erreurs
          lignes={[
            ['invalid_body', t('Recette hors de la forme : chemin dit où.', 'Recipe outside the shape: chemin says where.')],
            ['plan_feature_unavailable', t('Les scénarios ne sont pas dans l’offre de l’espace, ou, pour une étape email, les e-mails.', 'Scenarios are not in the workspace plan, or, for an email step, emails.')],
            ['template_not_found', t('Aucun template de ce nom dans cette langue.', 'No template with this name in this language.')],
            ['template_not_approved', t('Le template n’est pas encore approuvé : rien n’est enregistré.', 'The template is not approved yet: nothing is saved.')],
            ['template_button_unknown', t('Un texte de bouton n’est pas une réponse rapide (boutons) ou un bouton lien (si_clic) du template.', 'A button text is not a quick reply (boutons) or a link button (si_clic) of the template.')],
            ['quick_reply_unwired', t('Une réponse rapide du template n’a pas de suite.', 'A quick reply of the template has no next step.')],
            ['agent_unavailable', t('L’agent n’existe pas dans l’espace, ou il est inactif.', 'The agent does not exist in the workspace, or it is inactive.')],
            ['field_unknown', t('Un champ cité n’existe pas.', 'A quoted field does not exist.')],
            ['file_refused', t('Le fichier n’a pas pu être lu, ou WhatsApp ne l’accepte pas.', 'The file could not be read, or WhatsApp does not accept it.')],
            ['unsendable_target', t('Le scénario ne pourrait pas partir (par exemple, une attente précède tout envoi, ou son formulaire n’existe pas ou n’est pas publié), ou une boîte d’envoi, un modèle d’e-mail ou un appel déclaré cité n’existe pas dans l’espace. Un scénario qui ne fait que passer la main (à l’équipe, à l’agent de Meta) s’écrit, avec une ouverture nulle : un déclencheur le lance, Envois le refuse.', 'The scenario could not go out (for example, a wait comes before any send, or its form does not exist or is not published), or a quoted mailbox, email template or declared call does not exist in the workspace. A scenario that only hands over (to the team, to the Meta agent) is written, with a null opening: a trigger starts it, Sends refuses it.')],
            ['scenario_name_taken', t('Le nom est pris : id donne le scénario existant.', 'The name is taken: id gives the existing scenario.')],
          ]}
        />
        <Encadre sorte="attention">
          <p>{t('Pas de brouillon : le scénario est en ligne dès la réponse. Il n’écrit à personne tant qu’aucun envoi ni déclencheur ne le lance.', 'No draft: the scenario is live as soon as the response arrives. It writes to nobody until a send or a trigger starts it.')}</p>
        </Encadre>
      </Route>

      <Route ep="GET /v1/scenarios/{scenarioId}">
        <p>{t('Rend le scénario sous forme de recette, par son id ou son code scn_, avec l’empreinte à renvoyer pour le remplacer.', 'Returns the scenario as a recipe, by its id or its scn_ code, with the fingerprint to send back to replace it.')}</p>
        <Bloc legende={commande}>{curlGet(ID)}</Bloc>
        <Sous>{erreurs}</Sous>
        <Erreurs
          lignes={[
            ['scenario_not_found', t('Aucun scénario de ce nom dans l’espace.', 'No such scenario in the workspace.')],
            ['scenario_not_describable', t('Modifié dans la console au-delà de ce qu’une recette sait dire, ou pas encore publié (un brouillon de Claude).', 'Edited in the console beyond what a recipe can describe, or not published yet (a draft written by Claude).')],
          ]}
        />
      </Route>

      <Route ep="PUT /v1/scenarios/{scenarioId}">
        <p>{t('Remplace tout le scénario et le publie. L’empreinte lue passe dans If-Match (ou dans empreinte, dans le corps) : si le scénario a changé entre-temps, l’appel est refusé au lieu d’écraser.', 'Replaces the whole scenario and publishes it. The fingerprint read goes in If-Match (or in empreinte, in the body): if the scenario changed in the meantime, the call is refused instead of overwriting.')}</p>
        <Bloc legende={commande}>{curl(ID, { ...EXEMPLES_CORPS.recetteScenario.corps, empreinte: EXEMPLES_REPONSES.scenarioCree.empreinte }, 'PUT')}</Bloc>
        <Liste>
          <li>{t('Seuls les scénarios créés par l’API se remplacent. Un bloc où un contact peut attendre (attente, question, template, formulaire, agent IA, message à réponses rapides) garde son identifiant, et ce contact reprend où il était, s’il reste au même endroit ou s’il se déplace sans changer (le même bloc, suivi des mêmes blocs). Modifié et déplacé, ou retiré, il en reçoit un neuf : un contact qui y attendait sort du scénario.', 'Only scenarios created through the API can be replaced. A step where a contact can be waiting (attente, question, template, formulaire, AI agent, message with quick replies) keeps its id, and that contact resumes where they were, if it stays in the same place or moves unchanged (the same step, followed by the same steps). Changed and moved, or removed, it gets a new one: a contact waiting on it leaves the scenario.')}</li>
        </Liste>
        <Sous>{erreurs}</Sous>
        <Erreurs
          lignes={[
            ['precondition_required', t('L’empreinte manque.', 'The fingerprint is missing.')],
            ['scenario_managed_in_console', t('Le scénario a été créé dans la console.', 'The scenario was created in the console.')],
            ['scenario_changed', t('Il a changé depuis votre lecture, ou un brouillon attend d’être publié (fait dans la console ou par Claude).', 'It changed since you read it, or a draft is waiting to be published (made in the console or by Claude).')],
            ['scenario_not_describable', t('Modifié dans la console au-delà de ce qu’une recette sait dire, ou pas encore publié (un brouillon de Claude).', 'Edited in the console beyond what a recipe can describe, or not published yet (a draft written by Claude).')],
          ]}
        />
        <p>{t('Et les erreurs de la création.', 'And the errors of creation.')}</p>
      </Route>

      <Route ep="DELETE /v1/scenarios/{scenarioId}">
        <p>{t('Supprime un scénario créé par l’API, si plus rien ne l’utilise.', 'Deletes a scenario created through the API, if nothing uses it any more.')}</p>
        <Bloc legende={commande}>{curlDelete(ID)}</Bloc>
        <Sous>{erreurs}</Sous>
        <Erreurs
          lignes={[
            ['scenario_managed_in_console', t('Le scénario a été créé dans la console.', 'The scenario was created in the console.')],
            ['scenario_in_use', t('Une automation, le répondeur, une campagne, une publicité, un widget ou un « Aller à » l’utilise : le message dit lequel.', 'An automation, the responder, a campaign, an ad, a widget or a “Go to” uses it: the message says which.')],
          ]}
        />
      </Route>
    </>
  );
}
