import { BUDGET_IA_MAX_EUROS, contexteDuGeste, creerClient, refusDePrendreLaLigne, reglerIaDuClient, type Contexte, type DepsGestesAgence } from '../agences/gestes';
import type { EspaceMarchand, FormuleAgence, PgAgencesStore } from '../agences/store.pg';
import type { VueDeLAgence } from '../http/agence';
import { lirePeriodeDuJournal } from '../http/contacts';
import { refus } from '../lib/issue';
import type { PeriodeHistoriqueAgence } from '../agences/historique.pg';
import type { LigneCoutAgence } from '../../web/lib/partage/couts-agence';
import type { PageHistoriqueAgence } from '../../web/lib/partage/historique-agence';
import { OFFRES_WHATSAPP } from '../stripe/offres-whatsapp';
import { NOM_ESPACE_MAX } from '../user/nom-espace';
import { lienDansLEspace } from './ecran';
import { ecriture, lecture, plafondCouteux, signataire } from './outils-agent';
import type { OutilMcp, ProprieteEntree } from './outils';
import { RefusOutil, valeurOuRefus } from './saisie';

/**
 * CE QU'UNE AGENCE FAIT DE SES CLIENTS DEPUIS CLAUDE. Hors de `OUTILS` : seule la personne d'une agence les voit
 * (`src/mcp/agence.ts`). Les gestes sont ceux de l'onglet « Clients » (`src/agences/gestes.ts`). 🔴 Ce qui change la facture de
 * l'agence ne se fait pas d'ici : l'outil rend le lien de la page où elle lit le prix et confirme.
 */
export interface DepsAgenceMcp {
  gestes: DepsGestesAgence & { agences: Pick<PgAgencesStore, 'marchands' | 'entrer'> };
  /** Ce qu'elle paie, ligne par ligne : la lecture de la page « Facturation » (`vueDeLAgence`). */
  facturation(tenantId: string, userId: string): Promise<VueDeLAgence>;
  historique(tenantId: string, periode: PeriodeHistoriqueAgence): Promise<PageHistoriqueAgence>;
  /** Ce que chaque client a coûté sur une période (`coutsDeLAgence`). */
  couts(tenantId: string, periode: PeriodeHistoriqueAgence): Promise<LigneCoutAgence[]>;
}

export const NOMS_OUTILS_AGENCE = [
  'list_clients', 'create_client', 'set_client_ai', 'set_client_plan', 'set_client_credit_line', 'top_up_client_credit_line', 'get_agency_billing', 'get_agency_history',
] as const;

/** Ceux qui mènent à payer : absents d'un client d'OpenAI, comme `OUTILS_DE_VENTE`. */
export const OUTILS_AGENCE_QUI_VENDENT: ReadonlySet<string> = new Set([
  'set_client_plan', 'set_client_credit_line', 'top_up_client_credit_line', 'get_agency_billing',
]);

const FORMULES: Readonly<Record<string, FormuleAgence>> = { free: 'base', solo: 'solo', pro: 'pro' };
const NOM_DE_FORMULE: Readonly<Record<FormuleAgence, string>> = { base: 'free', solo: 'solo', pro: 'pro' };
const MODES: Readonly<Record<string, 'aucune' | 'budget' | 'illimite'>> = { none: 'aucune', budget: 'budget', unlimited: 'illimite' };
const NOM_DE_MODE = { aucune: 'none', budget: 'budget', illimite: 'unlimited' } as const;
const euros = (micro: number): number => Math.round(micro / 10_000) / 100;

export const CLIENT_ID: ProprieteEntree = { type: 'string', format: 'uuid', minLength: 36, maxLength: 36, description: 'The client id, returned by list_clients or create_client.' };
const IA = {
  ai_mode: {
    type: 'string', enum: Object.keys(MODES),
    description: 'none: no AI. budget: the AI stops once the euros given are used up. unlimited: only the agency\'s AI credit stops it.',
  },
  ai_budget_eur: {
    type: 'integer', minimum: 1, maximum: BUDGET_IA_MAX_EUROS,
    description: 'Whole euros, with ai_mode budget only. Given once, taken from the agency\'s AI credit as it is used, added to what is left of a running budget.',
  },
} satisfies Record<string, ProprieteEntree>;

const PERIODE = {
  from: { type: 'string', maxLength: 40, description: 'ISO 8601 date, included.' },
  to: { type: 'string', maxLength: 40, description: 'ISO 8601 date, excluded.' },
} satisfies Record<string, ProprieteEntree>;

/** Le corps que lisent les gestes. Un budget sans euros, ou des euros sans budget, y est refusé avec sa phrase. */
function iaDe(args: Record<string, unknown>): Record<string, unknown> {
  const mode = typeof args.ai_mode === 'string' && Object.hasOwn(MODES, args.ai_mode) ? MODES[args.ai_mode] : args.ai_mode;
  if (mode !== 'budget' && args.ai_budget_eur !== undefined) throw new RefusOutil('ai_budget_eur ne va qu’avec ai_mode budget', 'invalid_args');
  return { mode, ...(mode === 'budget' ? { euros: args.ai_budget_eur } : {}) };
}

function vueDuClient(c: EspaceMarchand): Record<string, unknown> {
  return {
    id: c.id, name: c.nom, workspace_code: c.code, plan: NOM_DE_FORMULE[c.formule], ...(c.sansCredit ? { on_free_until_top_up: true } : {}),
    ...(c.formulePayee === null ? {} : { keeps_until_month_end: { plan: c.formulePayee.formule, until: c.formulePayee.jusquAu } }), users: c.utilisateurs,
    whatsapp_number: c.numero === null ? null : { number: c.numero.numero, state: { relie: 'connected', delie: 'unlinked', coupe: 'cut_by_meta' }[c.numero.etat] },
    ai: {
      mode: NOM_DE_MODE[c.ia.mode], cost_this_month_eur: euros(c.ia.coutDuMoisMicroEur),
      ...(c.ia.mode === 'budget' ? { given_eur: euros(c.ia.donneMicroEur), left_eur: euros(c.ia.resteMicroEur) } : {}),
    },
    credit_line: c.ligne.etat === null ? null : {
      state: c.ligne.etat === 'prise' ? 'active' : 'stopped', until: c.ligne.jusquAu, number_uses_it: c.ligne.numeroDessus, balance_eur: euros(c.creditMessagesMicroEur),
    },
  };
}

/** Ce que l'agence confirme elle-même, sur sa page « Clients » : rien n'a changé tant qu'elle n'a pas cliqué. */
const aConfirmer = (tenantId: string, clientId: string, geste: Record<string, string>, suite: string): Record<string, unknown> => ({
  confirm_url: lienDansLEspace(tenantId, tenantId, `/clients?${new URLSearchParams({ client: clientId, ...geste }).toString()}`),
  a_savoir: `Rien n’a encore changé : la personne ouvre cette page, y lit le prix et confirme. ${suite}`,
});

export function outilsDeLAgence(d: DepsAgenceMcp): OutilMcp[] {
  const contexte = async (tenantId: string, client: string | undefined, ecrit: boolean): Promise<Contexte> =>
    valeurOuRefus(await contexteDuGeste(d.gestes.agences, tenantId, client, ecrit));
  /** Un geste SUR un client : absent, il n'en désigne aucun, et le geste est refusé comme pour un inconnu. */
  const chez = (tenantId: string, client: unknown): Promise<Contexte> => contexte(tenantId, String(client ?? ''), true);
  const par = (userId: string) => ({ auth: { userId } });
  const ecran = () => '/clients';
  const outils: Array<OutilMcp & { nom: (typeof NOMS_OUTILS_AGENCE)[number] }> = [
    {
      nom: 'list_clients', fonction: null, scope: 'mcp:read', annotations: lecture('List the agency\'s clients'), exigePersonne: true,
      description: 'The agency\'s clients, one WhatsApp workspace each: id, plan (on_free_until_top_up: the agency\'s credit no longer pays it), WhatsApp number and its state, AI setting and its cost this month, credit line, users. '
        + 'Starting point for any work on a client: its id goes into the client parameter of the other tools.',
      entree: { type: 'object', properties: {} },
      async executer(_deps, tenantId) {
        const c = await contexte(tenantId, undefined, false);
        const clients = (await d.gestes.agences.marchands([c.agence.id])).get(c.agence.id) ?? [];
        return {
          agency: { name: c.agence.nom, suspended: c.agence.suspendueLe !== null, free_clients_max: c.agence.plafondFree },
          credit_line_available: d.gestes.ligne.enVente,
          clients: clients.map(vueDuClient),
        };
      },
    },
    {
      nom: 'create_client', fonction: null, scope: 'mcp:write', annotations: ecriture('Create a client', false, false), exigePersonne: true, ecran,
      description: 'Creates a client\'s WhatsApp workspace, on the Free plan, at no cost. The agency\'s team can work in it right away. Next: connect the number '
        + '(start_whatsapp_connection with this client), then set_client_plan for a paid plan and invite_member to give the client their access.',
      entree: {
        type: 'object', required: ['name', 'ai_mode'],
        properties: { name: { type: 'string', minLength: 1, maxLength: NOM_ESPACE_MAX, description: 'The client\'s name, as their team will read it.' }, ...IA },
      },
      async executer(_deps, tenantId, args, personne) {
        const c = await contexte(tenantId, undefined, true);
        const r = valeurOuRefus(await creerClient(d.gestes, c, par(signataire(personne)), { nom: args.name, formule: 'base', ia: iaDe(args) }));
        return { client: { id: r.id, name: r.nom, plan: 'free' } };
      },
    },
    {
      nom: 'set_client_ai', fonction: null, scope: 'mcp:write', annotations: ecriture('Set a client\'s AI', false, false), exigePersonne: true, ecran,
      description: 'Decides how much AI a client may use, paid from the agency\'s AI credit: none, a budget in euros, or unlimited. Effective right away.',
      entree: { type: 'object', required: ['client', 'ai_mode'], properties: { client: CLIENT_ID, ...IA } },
      async executer(_deps, tenantId, args, personne) {
        const c = await chez(tenantId, args.client);
        const r = valeurOuRefus(await reglerIaDuClient(d.gestes, c, par(signataire(personne)), iaDe(args)));
        return { client: r.id, ai_mode: NOM_DE_MODE[r.ia] };
      },
    },
    {
      nom: 'set_client_plan', fonction: null, scope: 'mcp:write', annotations: ecriture('Prepare a client\'s plan change', true, false), exigePersonne: true, ecran,
      description: 'Prepares a client\'s change of plan (free, solo or pro) and returns the page where the person reads the price and confirms. Nothing changes before that '
        + 'click. A paid plan is taken from the agency\'s prepaid credit, which must cover its first month: charged the day the client\'s number is connected, then monthly on the same date. Going down is not '
        + 'refunded, the client keeps the paid plan until the end of that month. list_clients tells when it is done.',
      entree: { type: 'object', required: ['client', 'plan'], properties: { client: CLIENT_ID, plan: { type: 'string', enum: Object.keys(FORMULES), description: 'The plan to give.' } } },
      async executer(_deps, tenantId, args) {
        const formule = typeof args.plan === 'string' && Object.hasOwn(FORMULES, args.plan) ? FORMULES[args.plan]! : null;
        if (formule === null) throw new RefusOutil(`plan : ${Object.keys(FORMULES).join(', ')}`, 'invalid_args');
        const c = await chez(tenantId, args.client);
        const actuel = (await d.gestes.agences.marchands([c.agence.id])).get(c.agence.id)?.find((m) => m.id === c.clientId);
        if (actuel?.formule === formule) return { deja_fait: true, plan: args.plan };
        return aConfirmer(tenantId, c.clientId, { formule }, 'list_clients dit ensuite la formule du client.');
      },
    },
    {
      nom: 'set_client_credit_line', fonction: null, scope: 'mcp:write', annotations: ecriture('Prepare a client\'s credit line', true, false), exigePersonne: true, ecran,
      description: 'The credit line pays Meta for a client\'s messages, instead of the client\'s own card at Meta: the agency pays it monthly from its prepaid credit, and tops up the line\'s own balance. Pro plan only, '
        + 'chosen BEFORE the client\'s number is connected. Returns the page where the person reads the price and confirms taking or stopping it. Stopped, it runs until the '
        + 'end of the month started, then the number sends nothing.',
      entree: { type: 'object', required: ['client', 'active'], properties: { client: CLIENT_ID, active: { type: 'boolean', description: 'true: take it. false: stop it.' } } },
      async executer(_deps, tenantId, args) {
        if (typeof args.active !== 'boolean') throw new RefusOutil('active : true ou false', 'invalid_args');
        const c = await chez(tenantId, args.client);
        const actuel = (await d.gestes.agences.marchands([c.agence.id])).get(c.agence.id)?.find((m) => m.id === c.clientId);
        if ((actuel?.ligne.etat === 'prise') === args.active) return { deja_fait: true, active: args.active };
        if (args.active) {
          const non = await refusDePrendreLaLigne(d.gestes, c);
          if (non !== null) valeurOuRefus(non);
          if (actuel?.formule !== 'pro') valeurOuRefus(refus(409, 'La ligne de crédit ne va qu’avec la formule Pro : passez d’abord ce client en Pro (set_client_plan).', { code: 'ligne_hors_pro' }));
        }
        return aConfirmer(tenantId, c.clientId, {}, 'list_clients dit ensuite l’état de sa ligne de crédit.');
      },
    },
    {
      nom: 'top_up_client_credit_line', fonction: null, scope: 'mcp:write', annotations: ecriture('Top up a client\'s credit line', false, false), exigePersonne: true, ecran,
      description: 'Returns the Stripe payment page that tops up the balance of a client\'s credit line, separate from the agency\'s prepaid credit. The balance moves once paid: list_clients shows it.',
      entree: {
        type: 'object', required: ['client', 'amount'],
        properties: { client: CLIENT_ID, amount: { type: 'string', enum: [...OFFRES_WHATSAPP], description: 'The amount in euros, excluding VAT: wa_50 is 50 €.' } },
      },
      async executer(deps, tenantId, args, personne) {
        const c = await chez(tenantId, args.client);
        await plafondCouteux(deps, tenantId);
        return valeurOuRefus(await d.gestes.ligne.recharger(tenantId, c.clientId, { offre: args.amount }, signataire(personne)));
      },
    },
    {
      nom: 'get_agency_billing', fonction: null, scope: 'mcp:read', annotations: lecture('Get the agency\'s billing'), exigePersonne: true,
      description: 'The agency\'s prepaid credit (soldeCentimes) and what it pays per month, line by line: each client, credit line and option has its own month, its own price and the date it is paid '
        + 'until; arretee: it stops on that date; sansCredit: the credit was too low, it comes back after a top-up. manque: the first date the credit does not cover, and how much is missing. The page tops up the credit '
        + 'and holds the invoices and the options. Amounts ending in centimes are euro cents, excluding VAT. Any month started is due. With from or to, couts adds what each client cost over that '
        + 'period, line by line: famille mois (plan, credit line, option), ia (AI, by use) or messages (sent on a client\'s credit line, paid by that line\'s own balance); client null is the agency '
        + 'itself; microEur is in millionths of a euro, excluding VAT.',
      entree: { type: 'object', properties: PERIODE },
      async executer(_deps, tenantId, args, personne) {
        const p = lirePeriodeDuJournal({ depuis: args.from, jusqua: args.to });
        if (!p.ok) throw new RefusOutil(p.erreur, 'invalid_args');
        const [facture, couts] = await Promise.all([
          d.facturation(tenantId, signataire(personne)), p.valeur.depuis || p.valeur.jusqua ? d.couts(tenantId, p.valeur) : undefined,
        ]);
        return { ...facture, ...(couts ? { couts } : {}), page: lienDansLEspace(tenantId, tenantId, '/agence') };
      },
    },
    {
      nom: 'get_agency_history', fonction: null, scope: 'mcp:read', annotations: lecture('Get the agency\'s history'), exigePersonne: true,
      description: 'Everything that happened on the agency\'s account, latest first: clients created or invited, plan changes, options, credit lines, top-ups, months charged to the credit, '
        + 'numbers connected or cut. Two years are kept. The billing page exports it as CSV and PDF.',
      entree: {
        type: 'object',
        properties: {
          ...PERIODE,
          before_at: { type: 'string', maxLength: 40, description: 'suite.at of the previous page, with before_id.' }, before_id: { type: 'string', maxLength: 36, description: 'suite.id of the previous page.' },
        },
      },
      async executer(_deps, tenantId, args) {
        const p = lirePeriodeDuJournal({ depuis: args.from, jusqua: args.to, avantAt: args.before_at, avantId: args.before_id });
        if (!p.ok) throw new RefusOutil(p.erreur, 'invalid_args');
        return d.historique(tenantId, p.valeur);
      },
    },
  ];
  return outils;
}
