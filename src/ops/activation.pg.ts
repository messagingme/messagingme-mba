import type { Pool } from 'pg';
import { enTransaction } from '../db/transaction';
import { codeDEspace } from '../ids/code';
import {
  DOMAINE_INTERNE, LIMITE_ESPACES_ACTIVATION, LIMITE_FIL_ACTIONS, LIMITE_FIL_EMAILS, etatDeLEssai,
  type AbonnementLu, type CohorteJours, type EvenementFil, type FormulePrise, type LigneActivation, type OffreDeLEspace,
  type VueActivation, type VueFil,
} from '../../web/lib/partage/activation';

/**
 * LA LECTURE DE L'ACTIVATION (lot 0 du CSM virtuel, onglet « Activation » de `/ops`) : pour chaque espace créé dans la
 * fenêtre, la date où il a atteint chaque étape de la mise en service, son essai sans carte (`tenants.essai_*`, 0363) et
 * ses abonnements d'offre réels, Solo ou Pro, dont l'état de l'essai et la formule prise se déduisent (`etatDeLEssai`,
 * partagé avec la console).
 *
 * 🔴 LECTURE SEULE ET BORNÉE : une requête, dans une transaction en lecture seule, sous un délai de 20 s posé en
 * `set local` (un `set` de session resterait sur la connexion du pool) ; au plus `LIMITE_ESPACES_ACTIVATION` espaces,
 * les plus récents d'abord. Les premiers messages se cherchent CONVERSATION PAR CONVERSATION (`order by created_at
 * limit 1` sur l'index `(conversation_id, created_at)`), qui s'arrête au premier message qui convient : un `min` sur
 * tous les messages de l'espace les lirait tous (relecture du lot 0).
 *
 * Les conversations d'essai (`is_test`) ne comptent pas : un scénario essayé sur son propre téléphone n'est pas un
 * client. Le scénario système du répondeur (`systeme = 'repondeur'`) non plus : il naît du choix du répondeur, pas
 * d'une publication. Les abonnements de test de Stripe (`livemode` faux) sont ignorés. Les adresses des membres ne
 * sortent pas de la base : seul « l'un des nôtres » (`notre`) en est déduit.
 */
interface Ligne {
  id: string;
  name: string;
  public_code: string | null;
  created_at: Date;
  offre: string;
  notre: boolean;
  numero_statut: string | null;
  provenance: string | null;
  /** L'essai sans carte de l'espace ; sa fin est nulle tant qu'il attend son premier canal (`'infinity'` en base). */
  essai_formule: FormulePrise | null;
  essai_fin_le: Date | null;
  par_agence: boolean;
  abonnements: {
    cree_le: string; essai_fin_le: string | null; periode_fin: string | null; fin_prevue_le: string | null;
    fini_le: string | null; statut: AbonnementLu['statut']; formule: FormulePrise;
  }[];
  numero_le: Date | null;
  chat_le: Date | null;
  agent_le: Date | null;
  scenario_le: Date | null;
  automation_le: Date | null;
  bulle_le: Date | null;
  modele_le: Date | null;
  conversation_le: Date | null;
}

const SQL_ACTIVATION = `
  select
    t.id, t.name, t.public_code, t.created_at, t.provenance,
    offre_de_l_espace(t.id) as offre,
    exists (select 1 from users u
             where u.tenant_id = t.id and u.disabled_at is null and not u.invitation_en_attente
               and lower(u.email) like $3) as notre,
    (select p.status from phone_numbers p where p.tenant_id = t.id order by p.created_at limit 1) as numero_statut,
    -- Une fin 'infinity' (l'essai en attente de son canal) sort nulle : le pilote la lirait en nombre, pas en date.
    t.essai_formule, nullif(t.essai_fin_le, 'infinity') as essai_fin_le,
    t.agence_id is not null as par_agence,
    coalesce((select json_agg(json_build_object(
                'cree_le', a.cree_le, 'essai_fin_le', a.essai_fin_le, 'periode_fin', a.periode_fin,
                'fin_prevue_le', a.fin_prevue_le, 'fini_le', a.fini_le, 'statut', a.statut, 'formule', a.formule)
                order by a.cree_le)
              from abonnements_offre a where a.tenant_id = t.id and a.livemode), '[]'::json) as abonnements,
    (select min(p.created_at) from phone_numbers p where p.tenant_id = t.id) as numero_le,
    (select min(wd.created_at) from widgets wd where wd.tenant_id = t.id and wd.actif and wd.ouvre = 'site') as chat_le,
    (select min(a.created_at) from agents a where a.tenant_id = t.id and a.status = 'active') as agent_le,
    (select min(w.published_at) from workflows w
      where w.tenant_id = t.id and w.published_at is not null and w.systeme is null) as scenario_le,
    (select min(au.created_at) from automations au where au.tenant_id = t.id and au.enabled) as automation_le,
    (select min(wd.created_at) from widgets wd where wd.tenant_id = t.id) as bulle_le,
    (select min(premier.le) from conversations c
       cross join lateral (select m.created_at as le from conversation_messages m
                            where m.conversation_id = c.id and m.direction = 'out' and m.type = 'template'
                            order by m.created_at limit 1) premier
      where c.tenant_id = t.id and not c.is_test) as modele_le,
    (select min(premier.le) from conversations c
       cross join lateral (select m.created_at as le from conversation_messages m
                            where m.conversation_id = c.id and m.direction = 'in'
                            order by m.created_at limit 1) premier
      where c.tenant_id = t.id and not c.is_test) as conversation_le
  from tenants t
  where t.created_at >= now() - ($1::int * interval '1 day')
  order by t.created_at desc
  limit $2`;

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);
const OFFRES: readonly OffreDeLEspace[] = ['base', 'solo', 'pro', 'business', 'entreprise'];
const offreLue = (o: string): OffreDeLEspace => (OFFRES as readonly string[]).includes(o) ? o as OffreDeLEspace : 'base';
/** Une date venue de `json_build_object` est un texte : ramenée à l'ISO de JavaScript, comme les autres. */
const isoTexte = (s: string | null): string | null => (s === null ? null : new Date(s).toISOString());

export class PgActivationStore {
  constructor(private readonly pool: Pick<Pool, 'connect'>) {}

  /** `limite` : celle de l'écran par défaut ; un test sur une base partagée la lève pour ne lire que ses espaces. */
  async lire(
    jours: CohorteJours, o: { maintenant?: Date; limite?: number } = {},
  ): Promise<VueActivation> {
    const maintenant = o.maintenant ?? new Date();
    const limite = o.limite ?? LIMITE_ESPACES_ACTIVATION;
    const lignes = await enTransaction(this.pool, async (client) => {
      await client.query('set transaction read only');
      await client.query(`set local statement_timeout = '20s'`);
      // Une de plus que la limite : c'est elle qui dit que la cohorte est tronquée.
      return (await client.query<Ligne>(SQL_ACTIVATION, [jours, limite + 1, `%${DOMAINE_INTERNE}`])).rows;
    });
    const tronquee = lignes.length > limite;
    const espaces: LigneActivation[] = lignes.slice(0, limite).map((r) => ({
      id: r.id,
      code: codeDEspace(r.id, r.public_code),
      nom: r.name,
      creeLe: r.created_at.toISOString(),
      offre: offreLue(r.offre),
      notre: r.notre,
      numeroStatut: r.numero_statut,
      provenance: r.provenance,
      essai: etatDeLEssai(r.abonnements.map((a) => ({
        formule: a.formule === 'solo' ? 'solo' as const : 'pro' as const,
        creeLe: isoTexte(a.cree_le) ?? r.created_at.toISOString(),
        essaiFinLe: isoTexte(a.essai_fin_le),
        periodeFin: isoTexte(a.periode_fin),
        finPrevueLe: isoTexte(a.fin_prevue_le),
        finiLe: isoTexte(a.fini_le),
        statut: a.statut,
      })), maintenant, r.essai_formule ? { formule: r.essai_formule, finLe: iso(r.essai_fin_le ?? null) } : null),
      parAgence: r.par_agence === true,
      etapes: {
        numero: iso(r.numero_le),
        chat: iso(r.chat_le),
        agent: iso(r.agent_le),
        scenario: iso(r.scenario_le),
        automation: iso(r.automation_le),
        bulle: iso(r.bulle_le),
        modele: iso(r.modele_le),
        conversation: iso(r.conversation_le),
      },
    }));
    return { jours, genereLe: maintenant.toISOString(), tronquee, espaces };
  }

  /**
   * LE FIL D'UN ESPACE (plan `docs/superpowers/plans/2026-12-18-fil-d-un-espace-ops.md`) : l'espace par son code public ou
   * son identifiant, puis ses dernières actions et ses derniers e-mails du produit, fusionnés par `fusionnerFil`. Même
   * transaction en lecture seule et même délai que `lire`. `null` : aucun espace ne porte ce code. Jamais l'adresse d'un
   * membre (`actor_email` n'est pas lu).
   */
  async fil(code: string, o: { maintenant?: Date } = {}): Promise<VueFil | null> {
    const maintenant = o.maintenant ?? new Date();
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(code) ? code : null;
    return enTransaction(this.pool, async (client) => {
      await client.query('set transaction read only');
      await client.query(`set local statement_timeout = '20s'`);
      // Deux paramètres de types distincts : un seul `$1` lu en texte ET en uuid rendrait 42P08.
      const espace = (await client.query<{ id: string; name: string; public_code: string | null; origine: string | null; created_at: Date }>(
        `select id, name, public_code, origine, created_at from tenants
          where public_code = lower($1::text) or id = $2::uuid
          limit 1`,
        [code, uuid],
      )).rows[0];
      if (!espace) return null;
      const actions = (await client.query<LigneAction>(
        `select at, action, target_kind, target_id, canal, detail from audit_log
          where tenant_id = $1 order by at desc limit $2`,
        [espace.id, LIMITE_FIL_ACTIONS + 1],
      )).rows;
      const emails = (await client.query<LigneEmail>(
        `select cle, occasion, statut, cree_le, envoye_le, livre_le, ouvert_le, clique_le, rebond_le, plainte_le
           from emails_produit_envois where tenant_id = $1 order by cree_le desc limit $2`,
        [espace.id, LIMITE_FIL_EMAILS + 1],
      )).rows;
      return {
        code: codeDEspace(espace.id, espace.public_code),
        nom: espace.name,
        creeLe: espace.created_at.toISOString(),
        origine: espace.origine,
        genereLe: maintenant.toISOString(),
        tronque: actions.length > LIMITE_FIL_ACTIONS || emails.length > LIMITE_FIL_EMAILS,
        evenements: fusionnerFil(espace.created_at, actions.slice(0, LIMITE_FIL_ACTIONS), emails.slice(0, LIMITE_FIL_EMAILS)),
      };
    });
  }

  /**
   * LES ESPACES D'UNE BOÎTE MAIL (2026-12-23) : ceux où cette adresse a un compte, donc ceux qu'elle a créés ou qu'elle
   * gère. Un alias (`nom+essai@`) arrive dans la même boîte : il compte pour elle. Un compte désactivé aussi (elle l'a
   * géré), une invitation jamais acceptée non. Seuls des identifiants d'espace sortent.
   */
  async espacesDe(adresse: string): Promise<string[]> {
    return enTransaction(this.pool, async (client) => {
      await client.query('set transaction read only');
      await client.query(`set local statement_timeout = '20s'`);
      return (await client.query<{ tenant_id: string }>(
        `select distinct tenant_id from users
          where not invitation_en_attente
            and regexp_replace(lower(email), '\\+[^@]*@', '@') = regexp_replace(lower($1::text), '\\+[^@]*@', '@')`,
        [adresse],
      )).rows.map((r) => r.tenant_id);
    });
  }
}

export interface LigneAction {
  at: Date;
  action: string;
  target_kind: string;
  target_id: string;
  canal: string | null;
  detail: Record<string, unknown> | null;
}

export interface LigneEmail {
  cle: string;
  occasion: string;
  statut: string;
  cree_le: Date;
  envoye_le: Date | null;
  livre_le: Date | null;
  ouvert_le: Date | null;
  clique_le: Date | null;
  rebond_le: Date | null;
  plainte_le: Date | null;
}

/**
 * La fusion du fil, du plus récent au plus ancien : la création de l'espace, chaque action, chaque e-mail à son envoi
 * (ou à sa réservation s'il n'est pas parti) avec son état, puis une ligne à part pour chaque ouverture, clic, rebond ou
 * plainte qui a une date : c'est à cette heure-là que la personne a agi.
 */
export function fusionnerFil(creeLe: Date, actions: readonly LigneAction[], emails: readonly LigneEmail[]): EvenementFil[] {
  const ev: EvenementFil[] = [
    { le: creeLe.toISOString(), genre: 'espace', quoi: 'espace.cree', cible: null, canal: null, detail: null, email: null },
  ];
  for (const a of actions) {
    ev.push({
      le: a.at.toISOString(), genre: 'action', quoi: a.action, cible: `${a.target_kind}:${a.target_id}`,
      canal: a.canal, detail: a.detail && Object.keys(a.detail).length > 0 ? a.detail : null, email: null,
    });
  }
  const suites = [
    ['ouvert_le', 'email_ouvert'], ['clique_le', 'email_clique'], ['rebond_le', 'email_rebond'], ['plainte_le', 'email_plainte'],
  ] as const;
  for (const e of emails) {
    // Les suites d'abord : à la même milliseconde que l'envoi, le tri stable les garde AU-DESSUS de lui.
    for (const [colonne, genre] of suites) {
      const d = e[colonne];
      if (d) ev.push({ le: d.toISOString(), genre, quoi: e.cle, cible: null, canal: null, detail: { occasion: e.occasion }, email: null });
    }
    ev.push({
      le: (e.envoye_le ?? e.cree_le).toISOString(), genre: 'email', quoi: e.cle, cible: null, canal: null,
      detail: { occasion: e.occasion },
      email: {
        statut: e.statut, livreLe: iso(e.livre_le), ouvertLe: iso(e.ouvert_le), cliqueLe: iso(e.clique_le),
        rebondLe: iso(e.rebond_le), plainteLe: iso(e.plainte_le),
      },
    });
  }
  // Tri stable du plus récent au plus ancien : deux lignes à la même milliseconde gardent l'ordre d'insertion.
  return ev.sort((x, y) => Date.parse(y.le) - Date.parse(x.le));
}
