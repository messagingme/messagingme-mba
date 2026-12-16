import type { Pool } from 'pg';
import { enTransaction } from '../db/transaction';
import { codeDEspace } from '../ids/code';
import {
  DOMAINE_INTERNE, LIMITE_ESPACES_ACTIVATION, etatDeLEssai,
  type AbonnementLu, type CohorteJours, type LigneActivation, type OffreDeLEspace, type VueActivation,
} from '../../web/lib/partage/activation';

/**
 * LA LECTURE DE L'ACTIVATION (lot 0 du CSM virtuel, onglet « Activation » de `/ops`) : pour chaque espace créé dans la
 * fenêtre, la date où il a atteint chaque étape de la mise en service, et ses abonnements Pro réels, dont l'état de
 * l'essai se déduit (`etatDeLEssai`, partagé avec la console).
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
  abonnements: {
    cree_le: string; essai_fin_le: string | null; periode_fin: string | null; fin_prevue_le: string | null;
    fini_le: string | null; statut: AbonnementLu['statut'];
  }[];
  numero_le: Date | null;
  agent_le: Date | null;
  scenario_le: Date | null;
  automation_le: Date | null;
  bulle_le: Date | null;
  modele_le: Date | null;
  conversation_le: Date | null;
}

const SQL_ACTIVATION = `
  select
    t.id, t.name, t.public_code, t.created_at,
    offre_de_l_espace(t.id) as offre,
    exists (select 1 from users u
             where u.tenant_id = t.id and u.disabled_at is null and not u.invitation_en_attente
               and lower(u.email) like $3) as notre,
    (select p.status from phone_numbers p where p.tenant_id = t.id order by p.created_at limit 1) as numero_statut,
    coalesce((select json_agg(json_build_object(
                'cree_le', a.cree_le, 'essai_fin_le', a.essai_fin_le, 'periode_fin', a.periode_fin,
                'fin_prevue_le', a.fin_prevue_le, 'fini_le', a.fini_le, 'statut', a.statut)
                order by a.cree_le)
              from abonnements_offre a where a.tenant_id = t.id and a.livemode), '[]'::json) as abonnements,
    (select min(p.created_at) from phone_numbers p where p.tenant_id = t.id) as numero_le,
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
      essai: etatDeLEssai(r.abonnements.map((a) => ({
        creeLe: isoTexte(a.cree_le) ?? r.created_at.toISOString(),
        essaiFinLe: isoTexte(a.essai_fin_le),
        periodeFin: isoTexte(a.periode_fin),
        finPrevueLe: isoTexte(a.fin_prevue_le),
        finiLe: isoTexte(a.fini_le),
        statut: a.statut,
      })), maintenant),
      etapes: {
        numero: iso(r.numero_le),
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
}
