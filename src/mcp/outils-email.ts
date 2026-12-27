import { z } from 'zod';
import { ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import type { OutilMcp, ProprieteEntree } from './outils';
import { RefusOutil, valeurOuRefus } from './saisie';
import { ecriture, lecture, personneRequise, plafondCouteux } from './outils-agent';
import { estUuid } from '../http/scope';
import {
  BOITE_INCONNUE, MODELE_EMAIL_INCONNU, creerModeleEmail, modifierBoite, modifierModeleEmail, supprimerModeleEmail, templatePatch, testerBoite,
  type ReponsesEmailDep,
} from '../http/email';
import type { EmailAccount, EmailTemplate, EmailTemplateInput } from '../email/types';
import type { PgEmailAccountStore } from '../email/account-store.pg';
import type { PgEmailTemplateStore } from '../email/template-store.pg';
import type { EmailAccountResolver } from '../email/resolver';
import type { AuditSink } from '../audit/journal';
import { proposer } from '../mise-en-ligne/mise-en-ligne';
import { boutonDuOui } from './outils-mise-en-ligne';
import { LISTES, adresseEcran } from './ecran';

/**
 * L'E-MAIL DEPUIS CLAUDE (lot 1 du CSM virtuel, B10, livraison 7b) : les boîtes d'envoi et les modèles d'e-mail du bloc
 * « Envoi de mail », par les MÊMES fonctions que les écrans E-mail SMTP et Modèles (`src/http/email.ts`). 🔴 Un mot de passe
 * SMTP ne passe jamais par Claude : une boîte se connecte dans la console, où la personne le tape, et son hôte, son port,
 * sa sécurité et son identifiant n'y changent que là (le mot de passe stocké partirait sinon vers un autre serveur). 🔴 Un
 * scénario envoie ses e-mails sans que rien les relise : l'expéditeur (nom, adresse, adresse de réponse) d'une boîte qu'il
 * utilise ne change que dans la console, et un modèle qu'il envoie se modifie ou se supprime au oui d'un administrateur,
 * la page montrant ce qui change. Un scénario compte par son graphe en ligne, programmé ou en brouillon
 * (`src/email/usages.pg.ts`). Le reste est direct, au nom de la personne. Réservés aux offres qui ont l'e-mail.
 */
export interface DepsEmailMcp {
  /** Le MÊME dépôt que l'écran E-mail SMTP (`PgEmailAccountStore`, passé entier : ses méthodes lisent `this`). */
  comptes: Pick<PgEmailAccountStore, 'list' | 'getById' | 'update' | 'softDelete' | 'markVerified' | 'langueDe' | 'scenariosQuiEnvoient'>;
  /** Le MÊME dépôt que l'écran Modèles (`PgEmailTemplateStore`, passé entier). */
  modeles: Pick<PgEmailTemplateStore, 'list' | 'getById' | 'create' | 'update' | 'softDelete' | 'scenariosQuiEnvoient'>;
  /** Le MÊME résolveur que le scénario : un test l'utilise, une écriture invalide son cache. */
  resolver: Pick<EmailAccountResolver, 'prepareSend' | 'invalidate'>;
  /** Ce qui permet d'allumer « Recevoir les réponses dans l'Inbox » : le même que la route. */
  reponses: ReponsesEmailDep;
  audit: AuditSink;
}

/** Le motif d'une adresse e-mail, celui que la route applique (`z.string().email()`), annoncé tel quel, jamais recopié. */
const MOTIF_EMAIL = z.regexes.email.source;
const BOITE: ProprieteEntree = { type: 'string', format: 'uuid', minLength: 1, maxLength: 100, description: 'The mailbox id (list_email_accounts).' };
const MODELE: ProprieteEntree = { type: 'string', format: 'uuid', minLength: 1, maxLength: 100, description: 'The email template id (list_email_templates).' };
const QUE_PREPARE = 'Nothing changes before an administrator clicks the button of go_live in the console (the person clicks it, '
  + 'never you): show the summary, then give the link. Returns the summary and go_live.';
/** Ce qui ne se règle que dans la console : le serveur, et le mot de passe qui irait vers lui. */
const CHAMPS_DE_LA_CONSOLE = /host|port|secure|username|user|pass|mot_de_passe|secret/i;
const PHRASE_CONSOLE = 'l’hôte, le port, la sécurité, l’identifiant et le mot de passe d’une boîte se règlent dans la console '
  + '(E-mail SMTP), où le mot de passe se tape : il ne passe jamais par l’IA, et celui qui est stocké partirait sinon vers '
  + 'le nouveau serveur';

function idDe(args: Record<string, unknown>, cle: 'account_id' | 'template_id', liste: string): string {
  const v = args[cle];
  if (typeof v !== 'string' || !estUuid(v)) throw new RefusOutil(`paramètre « ${cle} » : un identifiant est attendu (${liste})`, 'invalid_args');
  return v.toLowerCase();
}

/** Une boîte telle que l'écran la montre, jamais son mot de passe, et les scénarios qui l'utilisent. */
function vueBoite(b: EmailAccount, scenarios: string[]) {
  return {
    id: b.id, provider: b.fournisseur, label: b.label, host: b.host, port: b.port, secure: b.secure, username: b.username,
    from_address: b.fromAddress, from_name: b.fromName, reply_to: b.replyTo, replies_in_inbox: b.reponsesDansInbox, verified_at: b.verifiedAt,
    access_withdrawn_at: b.accesRetireLe, scenarios,
  };
}
function vueModele(m: EmailTemplate, scenarios: string[]) {
  return { id: m.id, name: m.name, format: m.format, subject: m.subject, body: m.body, updated_at: m.updatedAt, scenarios };
}

/** Les champs donnés, sous les noms de l'écran ; seuls ceux-là changent. */
function corpsDe(args: Record<string, unknown>, noms: Readonly<Record<string, string>>): Record<string, unknown> {
  const corps: Record<string, unknown> = {};
  for (const [cle, nom] of Object.entries(noms)) if (args[cle] !== undefined) corps[nom] = args[cle];
  if (Object.keys(corps).length === 0) throw new RefusOutil('rien à changer : donnez au moins un champ', 'invalid_args');
  return corps;
}

export const OUTILS_EMAIL: OutilMcp[] = [
  {
    ...ficheOutilMcp('list_email_accounts'),
    fonction: 'email',
    description:
      'The workspace\'s mailboxes, the SMTP accounts the "Send email" block of a scenario sends through, as the console '
      + 'SMTP email page shows them: server, sender address and name, reply address, the date of the last successful test, '
      + 'and the scenarios that send through each one, by their online, scheduled or draft version. A password is never '
      + 'read back. A mailbox is connected in '
      + 'the console (SMTP email, Connect an SMTP mailbox), where its password is typed: it never goes through the assistant. Give '
      + 'the person the values to type instead. A Gmail or Google Workspace mailbox (provider "gmail") is connected in the '
      + 'console too, with Connect Gmail and the Google window, no password; it sends through the Gmail API (its server and '
      + 'port are those of that API), from the address of the connected account. When Google withdraws its access (access_withdrawn_at '
      + 'set), the person reconnects it in the console, and the scenarios keep using the same mailbox.',
    annotations: lecture('List the mailboxes'),
    entree: { type: 'object', properties: {}, additionalProperties: false },
    async executer(deps, tenantId, _args, personne) {
      personneRequise(personne);
      const d = deps.email;
      // Une boîte après l'autre : une lecture par boîte, jamais toutes à la fois sur le pool.
      const boites: Array<ReturnType<typeof vueBoite>> = [];
      for (const b of await d.comptes.list(tenantId)) boites.push(vueBoite(b, await d.comptes.scenariosQuiEnvoient(tenantId, b.id)));
      return { boites };
    },
  },
  {
    ...ficheOutilMcp('update_email_account'),
    fonction: 'email',
    description:
      'Changes a mailbox, as the console SMTP email page does; only the fields provided change. Its server, port, security, '
      + 'username and password change in the console only: the password never goes through the assistant, and the stored one '
      + 'would otherwise go to the new server. A Gmail mailbox keeps the address of the connected account as its sender: only its '
      + 'label, sender name and reply address change. When scenarios send through it (by their online, scheduled or draft version), '
      + 'its sender name, sender address and reply address change in the console too (a diverted reply address would send '
      + 'the contacts\' answers elsewhere): the refusal names those scenarios. Returns the mailbox.',
    annotations: ecriture('Change a mailbox', true, false),
    entree: {
      type: 'object',
      properties: {
        account_id: BOITE,
        label: { type: 'string', minLength: 1, maxLength: 120, description: 'The name shown in the console and the blocks.' },
        from_name: { type: ['string', 'null'], maxLength: 120, description: 'The sender name, or null for none.' },
        from_address: { type: 'string', format: 'email', pattern: MOTIF_EMAIL, maxLength: 254, description: 'The sender address.' },
        reply_to: { type: ['string', 'null'], format: 'email', pattern: MOTIF_EMAIL, maxLength: 254, description: 'The reply address, or null for none.' },
        replies_in_inbox: {
          type: 'boolean',
          description: 'true: when a contact answers an email a scenario sent from this mailbox, the answer lands in their conversation in the Inbox, '
            + 'where the team answers by email (Business and Enterprise plans). reply_to is then not used for them.',
        },
      },
      required: ['account_id'],
      additionalProperties: false,
    },
    phraseClesInconnues: (inconnues) => (inconnues.some((k) => CHAMPS_DE_LA_CONSOLE.test(k)) ? PHRASE_CONSOLE : undefined),
    ecran: () => LISTES.boitesEmail,
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const d = deps.email;
      const id = idDe(args, 'account_id', 'list_email_accounts');
      const corps = corpsDe(args, { label: 'label', from_name: 'fromName', from_address: 'fromAddress', reply_to: 'replyTo', replies_in_inbox: 'reponsesDansInbox' });
      const b = await d.comptes.getById(tenantId, id);
      if (!b) throw new RefusOutil(BOITE_INCONNUE, 'not_found');
      // 🔴 L'expéditeur d'une boîte qu'un scénario utilise (son nom, son adresse, l'adresse de réponse) : dans la console.
      const expediteur = (corps.fromName !== undefined && corps.fromName !== b.fromName)
        || (corps.fromAddress !== undefined && corps.fromAddress !== b.fromAddress)
        || (corps.replyTo !== undefined && corps.replyTo !== b.replyTo);
      const scenarios = await d.comptes.scenariosQuiEnvoient(tenantId, id);
      if (expediteur && scenarios.length > 0) {
        throw new RefusOutil(
          `cette boîte envoie les e-mails des scénarios ${scenarios.map((s) => `« ${s} »`).join(', ')} : son nom d’expéditeur, son `
          + 'adresse d’expédition et son adresse de réponse se changent dans la console (E-mail SMTP)',
          'conflict', { action: adresseEcran(LISTES.boitesEmail) },
        );
      }
      const r = valeurOuRefus(await modifierBoite({ accounts: d.comptes, reponses: d.reponses, resolver: d.resolver, audit: d.audit }, tenantId, id, corps, { auth: { userId: p.userId } }));
      return { boite: vueBoite(r, scenarios) };
    },
  },
  {
    ...ficheOutilMcp('delete_email_account'),
    fonction: 'email',
    description:
      'Prepares deleting a mailbox, as the console SMTP email page does: five minutes after the click, no email goes out '
      + 'through it any more, and the scenarios that send through it (by their online, scheduled or draft version; the '
      + 'summary names them) stay saved but send no email until another mailbox is chosen. It cannot be undone: the mailbox '
      + 'is connected again in the console, with its password. ' + QUE_PREPARE,
    annotations: ecriture('Prepare deleting a mailbox', false, false),
    entree: { type: 'object', properties: { account_id: BOITE }, required: ['account_id'], additionalProperties: false },
    ecran: () => LISTES.boitesEmail,
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const id = idDe(args, 'account_id', 'list_email_accounts');
      const oui = valeurOuRefus(await proposer(deps.misesEnLigne, tenantId, p, [{ type: 'suppression_boite_email', boite: id }]));
      return { account_id: id, recapitulatif: oui.recapitulatif, go_live: boutonDuOui(oui) };
    },
  },
  {
    ...ficheOutilMcp('test_email_account'),
    fonction: 'email',
    description:
      'Sends the test message of a mailbox (a fixed text) to the address given, as the Test button of the '
      + 'console does, and marks the mailbox tested when it goes out. A refusal says why (the server cannot be reached, the '
      + 'login is refused): the mailbox is then fixed in the console. Each call sends an email: it counts toward the '
      + 'workspace\'s heavy operations, capped per minute.',
    // Monde ouvert : un e-mail part. Chaque appel en envoie un.
    annotations: ecriture('Test a mailbox', false, true),
    entree: {
      type: 'object',
      properties: { account_id: BOITE, to: { type: 'string', format: 'email', pattern: MOTIF_EMAIL, maxLength: 254, description: 'The address the test goes to.' } },
      required: ['account_id', 'to'],
      additionalProperties: false,
    },
    ecran: () => LISTES.boitesEmail,
    async executer(deps, tenantId, args, personne) {
      const { userId } = personneRequise(personne);
      const d = deps.email;
      const id = idDe(args, 'account_id', 'list_email_accounts');
      // Chaque appel envoie un e-mail, à l'adresse que Claude donne : borné comme une opération lourde.
      await plafondCouteux(deps, tenantId);
      const r = await testerBoite({ accounts: d.comptes, resolver: d.resolver }, tenantId, id, { auth: { userId } }, { to: args.to });
      // Un envoi refusé par le serveur de la boîte n'est pas une erreur d'arguments : la boîte se corrige dans la console.
      if (!r.ok && r.statut === 422) throw new RefusOutil(r.erreur, 'conflict', { action: adresseEcran(LISTES.boitesEmail) });
      valeurOuRefus(r);
      return { account_id: id, envoye_a: args.to };
    },
  },
  {
    ...ficheOutilMcp('list_email_templates'),
    fonction: 'email',
    description:
      'The workspace\'s email templates, the subject and body the "Send email" block sends (basic text or HTML; {{field}} '
      + 'is replaced by the contact\'s value), as the console Templates page shows them, with the scenarios that send each '
      + 'one, by their online, scheduled or draft version.',
    annotations: lecture('List the email templates'),
    entree: { type: 'object', properties: {}, additionalProperties: false },
    async executer(deps, tenantId, _args, personne) {
      personneRequise(personne);
      const d = deps.email;
      // Un modèle après l'autre : une lecture par modèle, jamais toutes à la fois sur le pool.
      const modeles: Array<ReturnType<typeof vueModele>> = [];
      for (const m of await d.modeles.list(tenantId)) modeles.push(vueModele(m, await d.modeles.scenariosQuiEnvoient(tenantId, m.id)));
      return { modeles };
    },
  },
  {
    ...ficheOutilMcp('create_email_template'),
    fonction: 'email',
    description:
      'Creates an email template, as the console Templates page does: a name, a format (basic: plain text; html), a subject '
      + 'and a body, where {{field}} is replaced by the contact\'s value at sending. No scenario sends it until a "Send '
      + 'email" block chooses it. Returns the template.',
    annotations: ecriture('Create an email template', false, false),
    entree: {
      type: 'object',
      properties: {
        name: { type: 'string', minLength: 1, maxLength: 120, description: 'The name shown in the console and the blocks.' },
        format: { type: 'string', enum: ['basic', 'html'], description: 'basic: plain text; html: an HTML body.' },
        subject: { type: 'string', minLength: 1, maxLength: 500, description: 'The subject.' },
        body: { type: 'string', minLength: 1, maxLength: 100000, description: 'The body.' },
      },
      required: ['name', 'format', 'subject', 'body'],
      additionalProperties: false,
    },
    ecran: () => LISTES.modelesEmail,
    async executer(deps, tenantId, args, personne) {
      personneRequise(personne);
      const m = valeurOuRefus(await creerModeleEmail({ templates: deps.email.modeles }, tenantId, {
        name: args.name, format: args.format, subject: args.subject, body: args.body,
      }));
      return { modele: vueModele(m, []) };
    },
  },
  {
    ...ficheOutilMcp('update_email_template'),
    fonction: 'email',
    description:
      'Changes an email template, as the console Templates page does; only the fields provided change. A scenario sends its '
      + 'emails with nobody reading them first: when one sends this template (by its online, scheduled or draft version), a '
      + 'change of its format, subject or body is prepared, and nothing changes before an administrator clicks the button of '
      + 'go_live in the console (the person clicks it, never you), on a page that shows what changes in the subject and body, and the '
      + 'scenarios concerned: show the summary, then give the link. A change over 3,000 characters in one place cannot be '
      + 'shown there: it is made in the console. Otherwise, and for its name, it changes at once. Returns the template, or '
      + 'the summary and go_live.',
    annotations: ecriture('Change an email template', false, false),
    entree: {
      type: 'object',
      properties: {
        template_id: MODELE,
        name: { type: 'string', minLength: 1, maxLength: 120, description: 'A new name.' },
        format: { type: 'string', enum: ['basic', 'html'], description: 'basic: plain text; html: an HTML body.' },
        subject: { type: 'string', minLength: 1, maxLength: 500, description: 'A new subject.' },
        body: { type: 'string', minLength: 1, maxLength: 100000, description: 'A new body.' },
      },
      required: ['template_id'],
      additionalProperties: false,
    },
    ecran: () => LISTES.modelesEmail,
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const d = deps.email;
      const id = idDe(args, 'template_id', 'list_email_templates');
      const corps = corpsDe(args, { name: 'name', format: 'format', subject: 'subject', body: 'body' });
      const m = await d.modeles.getById(tenantId, id);
      if (!m) throw new RefusOutil(MODELE_EMAIL_INCONNU, 'not_found');
      const lu = templatePatch.safeParse(corps);
      if (!lu.success) throw new RefusOutil('modèle invalide', 'invalid_args');
      const apres: EmailTemplateInput = {
        name: lu.data.name ?? m.name, format: lu.data.format ?? m.format, subject: lu.data.subject ?? m.subject, body: lu.data.body ?? m.body,
      };
      const scenarios = await d.modeles.scenariosQuiEnvoient(tenantId, id);
      // 🔴 Ce qu'un scénario enverra change : au oui d'un administrateur, jamais directement.
      if (scenarios.length > 0 && (apres.format !== m.format || apres.subject !== m.subject || apres.body !== m.body)) {
        const prepare = await proposer(deps.misesEnLigne, tenantId, p, [{ type: 'modification_modele_email', modele: id, changements: corps }]);
        // Un changement que la page du oui ne saurait montrer en entier (409) se fait dans la console, où le modèle se lit.
        if (!prepare.ok && prepare.statut === 409) throw new RefusOutil(prepare.erreur, 'conflict', { action: adresseEcran(LISTES.modelesEmail) });
        const oui = valeurOuRefus(prepare);
        return { template_id: id, recapitulatif: oui.recapitulatif, go_live: boutonDuOui(oui) };
      }
      // Seuls les champs donnés s'écrivent, comme dans la console : un autre champ changé entre-temps y reste.
      const r = valeurOuRefus(await modifierModeleEmail({ templates: d.modeles }, tenantId, id, corps));
      return { modele: vueModele(r, scenarios) };
    },
  },
  {
    ...ficheOutilMcp('delete_email_template'),
    fonction: 'email',
    description:
      'Deletes an email template, as the console Templates page does. When a scenario sends it (by its online, scheduled or '
      + 'draft version), its "Send email" block would stop on an error without sending: the deletion is then prepared, and '
      + 'nothing changes before an '
      + 'administrator clicks the button of go_live in the console (the person clicks it, never you), on a page that names those '
      + 'scenarios: show the summary, then give the link. Otherwise it is deleted at once. Returns the deletion, or the '
      + 'summary and go_live.',
    annotations: ecriture('Delete an email template', false, false),
    entree: { type: 'object', properties: { template_id: MODELE }, required: ['template_id'], additionalProperties: false },
    ecran: () => LISTES.modelesEmail,
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const d = deps.email;
      const id = idDe(args, 'template_id', 'list_email_templates');
      if (!(await d.modeles.getById(tenantId, id))) throw new RefusOutil(MODELE_EMAIL_INCONNU, 'not_found');
      if ((await d.modeles.scenariosQuiEnvoient(tenantId, id)).length > 0) {
        const oui = valeurOuRefus(await proposer(deps.misesEnLigne, tenantId, p, [{ type: 'suppression_modele_email', modele: id }]));
        return { template_id: id, recapitulatif: oui.recapitulatif, go_live: boutonDuOui(oui) };
      }
      valeurOuRefus(await supprimerModeleEmail({ templates: d.modeles }, tenantId, id));
      return { template_id: id, supprime: true };
    },
  },
];
