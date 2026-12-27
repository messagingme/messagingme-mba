/**
 * LE RELEVÉ D'ACTIVITÉ DES ESPACES RÉCENTS (étude de conversion des espaces Free, 2026-12-27) : pour chaque espace créé
 * dans la fenêtre et dont un numéro est relié, ce qu'il a fait, outil par outil. Il sort un JSON sur la sortie standard,
 * que l'on analyse ensuite ; il n'écrit rien, ni en base ni sur le disque.
 *
 * Usage, sur la machine des workers avec l'image en service (`DEPLOY.md`, « Lire la production ») :
 *   docker run --rm --env-file /opt/messagingme/.env.prod -v /root/releve-espaces-free.mts:/app/scripts/releve-espaces-free.mts:ro \
 *     rg.nl-ams.scw.cloud/messagingme/mba:<sha en service> npx tsx scripts/releve-espaces-free.mts > releve.json
 * Réglages par l'environnement : `RELEVE_JOURS` (30 par défaut, de 1 à 120), `RELEVE_AVEC_NOMS=1` et `RELEVE_DETAIL=1`.
 *
 * Ce qui sort : `entonnoir` (toute la cohorte : créés, reliés, par offre), `syntheses` (les mêmes comptes sur la Free
 * récente, la Free plus ancienne, les essais, les payants et les clients d'agence), `lignes` (un résumé par espace : son
 * niveau d'activité, ses signaux, ses outils) et, avec `RELEVE_DETAIL=1`, `espaces` (le détail brut de chacun).
 *
 * 🔴 LECTURE SEULE : chaque requête dans sa propre transaction `read only`, sous un délai de 30 s posé en `set local`,
 * sur UNE connexion, l'une après l'autre. Un bloc qui échoue est nommé dans `meta.blocs_en_echec` et les autres sortent.
 * Les lectures par espace passent par les index `tenant_id` ; les espaces Business et Entreprise ne sont pas détaillés
 * (hors de la cible, et leurs volumes ne sont pas bornés par une offre).
 *
 * 🔴 AUCUNE DONNÉE PERSONNELLE NE SORT : ni adresse, ni numéro, ni contact, ni texte de message. Un espace est désigné par
 * son code public ; son nom ne sort qu'avec `RELEVE_AVEC_NOMS=1`. Le numéro relié ne sert qu'à dire son pays, l'adresse
 * d'un membre qu'à dire « boîte personnelle ou domaine d'entreprise » et « l'un des nôtres ».
 * 🔴 LE DÉPÔT EST PUBLIC : le JSON produit ne se commite pas, ni ici ni ailleurs.
 *
 * Ce que la base ne sait PAS dire (mesuré en écrivant ce script) : les LECTURES par outil (seules les écritures du MCP et
 * de l'API laissent une ligne au journal), au-delà de leur nombre par jour sur sept jours (`http_espaces`) ; et les
 * REFUS d'offre (402), qui ne laissent aucune trace durable.
 */
import '../src/charger-env';
import { Client } from 'pg';
import { pgSsl } from '../src/db/ssl';
import { paysDuNumero } from '../src/crm/phone';
import { DROITS, estOffre, type Offre } from '../src/offres/offres';
import { DOMAINE_INTERNE } from '../web/lib/partage/activation';

const DELAI = '30s';
/** Au-delà, le relevé le dit (`meta.tronque`) plutôt que de lire sans borne. */
const LIMITE_ESPACES = 2000;
/** Les offres dont on détaille l'activité : la Free, et celles qu'on achète en ligne, pour comparer qui a converti. */
const OFFRES_DETAILLEES: readonly Offre[] = ['base', 'solo', 'pro'];
/** Les boîtes personnelles : une adresse qui n'y est pas est celle d'un domaine, donc plutôt d'une entreprise. */
const BOITES_PERSONNELLES = [
  'gmail.com', 'googlemail.com', 'outlook.com', 'outlook.fr', 'hotmail.com', 'hotmail.fr', 'live.com', 'live.fr', 'msn.com',
  'yahoo.com', 'yahoo.fr', 'ymail.com', 'icloud.com', 'me.com', 'mac.com', 'proton.me', 'protonmail.com', 'pm.me', 'gmx.com',
  'gmx.fr', 'gmx.de', 'web.de', 'aol.com', 'orange.fr', 'wanadoo.fr', 'free.fr', 'sfr.fr', 'laposte.net', 'bbox.fr',
  'yandex.com', 'yandex.ru', 'mail.ru', 'qq.com', '163.com', 'uol.com.br', 'bol.com.br', 'terra.com.br', 'libero.it',
];

const jours = (() => {
  const n = Number(process.env['RELEVE_JOURS'] ?? '30');
  if (!Number.isInteger(n) || n < 1 || n > 120) throw new Error('RELEVE_JOURS : un entier de 1 à 120');
  return n;
})();
const avecNoms = process.env['RELEVE_AVEC_NOMS'] === '1';
/** Le détail brut de chaque espace, en plus de la synthèse et de sa ligne. */
const detail = process.env['RELEVE_DETAIL'] === '1';

const url = process.env['DATABASE_URL'];
if (!url) throw new Error('DATABASE_URL manquant');
const client = new Client({ connectionString: url, ssl: pgSsl() });
await client.connect();

type Ligne = Record<string, unknown>;
const blocsEnEchec: { bloc: string; erreur: string }[] = [];

/** Une lecture, dans sa transaction en lecture seule et sous son délai. Un échec rend `[]` et se note. */
async function lire<T extends Ligne = Ligne>(bloc: string, sql: string, params: unknown[] = [], obligatoire = false): Promise<T[]> {
  try {
    await client.query('begin read only');
    await client.query(`set local statement_timeout = '${DELAI}'`);
    const r = await client.query<T>(sql, params);
    return r.rows;
  } catch (err) {
    const erreur = err instanceof Error ? err.message : String(err);
    if (obligatoire) throw new Error(`${bloc} : ${erreur}`);
    blocsEnEchec.push({ bloc, erreur });
    return [];
  } finally {
    await client.query('rollback').catch(() => undefined);
  }
}

const iso = (d: unknown): string | null => (d instanceof Date ? d.toISOString() : typeof d === 'string' ? new Date(d).toISOString() : null);
const nombre = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));

/** Regroupe des lignes par espace, la colonne `tenant_id` retirée. */
function parEspace(lignes: Ligne[]): Map<string, Ligne[]> {
  const m = new Map<string, Ligne[]>();
  for (const l of lignes) {
    const { tenant_id: id, ...reste } = l;
    const cle = String(id);
    const liste = m.get(cle);
    if (liste) liste.push(reste);
    else m.set(cle, [reste]);
  }
  return m;
}

/** Les dates d'une ligne en ISO, le reste tel quel : le JSON ne porte pas d'objet `Date`. */
const dates = (l: Ligne): Ligne => Object.fromEntries(Object.entries(l).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v]));

try {
  // ── 1. La cohorte : tous les espaces créés dans la fenêtre, avec ce qui les classe. ────────────────────────────────
  // Les colonnes les plus récentes se lisent par `to_jsonb` : sur une base en retard d'une migration, elles valent `null`
  // au lieu de faire échouer la seule requête dont tout le relevé dépend.
  const cohorte = await lire<{
    id: string; name: string; public_code: string | null; created_at: Date; status: string; origine: string | null;
    provenance: string | null; devise: string | null; offre: string; essai_formule: string | null; essai_debut_le: Date | null;
    essai_fin_le: Date | null; client_agence: boolean; notre: boolean; numeros: number; comptes_application: number;
  }>('cohorte', `
    select t.id, t.name, t.public_code, t.created_at, t.status, t.origine,
           to_jsonb(t)->>'provenance' as provenance, to_jsonb(t)->>'devise' as devise,
           offre_de_l_espace(t.id) as offre, to_jsonb(t)->>'essai_formule' as essai_formule,
           (to_jsonb(t)->>'essai_debut_le')::timestamptz as essai_debut_le, (to_jsonb(t)->>'essai_fin_le')::timestamptz as essai_fin_le,
           (to_jsonb(t)->>'agence_id') is not null as client_agence,
           exists (select 1 from users u
                    where u.tenant_id = t.id and u.disabled_at is null and not u.invitation_en_attente
                      and lower(u.email) like $2) as notre,
           (select count(*) from phone_numbers p where p.tenant_id = t.id and p.delie_le is null)::int as numeros,
           (select count(*) from comptes_application a where a.tenant_id = t.id and a.statut = 'relie')::int as comptes_application
      from tenants t
     where t.created_at >= now() - ($1::int * interval '1 day')
     order by t.created_at desc
     limit $3`, [jours, `%${DOMAINE_INTERNE}`, LIMITE_ESPACES + 1], true);
  const tronque = cohorte.length > LIMITE_ESPACES;
  const espaces = cohorte.slice(0, LIMITE_ESPACES);
  const offreDe = (o: string): Offre => (estOffre(o) ? o : 'base');
  const relie = (e: (typeof espaces)[number]): boolean => e.numeros > 0 || e.comptes_application > 0;
  const detailles = espaces.filter((e) => relie(e) && OFFRES_DETAILLEES.includes(offreDe(e.offre)));
  const ids = detailles.map((e) => e.id);
  const depuis = new Date(Date.now() - (jours + 1) * 86_400_000);

  // ── 2. Les blocs de détail, chacun groupé par espace. ───────────────────────────────────────────────────────────────
  const agences = new Set((await lire<{ tenant_id: string }>('agences', `
    select g.tenant_id from agences g where g.tenant_id = any($1::uuid[])`, [ids])).map((l) => l.tenant_id));

  const numeros = parEspace(await lire('numeros', `
    select p.tenant_id, p.display_phone_number, p.created_at, p.status, p.coexistence, p.quality_rating, p.messaging_limit_tier,
           p.name_status, p.business_verification_status, p.account_review_status, p.waba_paiement_bloque,
           exists (select 1 from numeros_fournis f
                    where f.numero = regexp_replace(coalesce(p.display_phone_number, ''), '[^0-9]', '', 'g')) as fourni
      from phone_numbers p
     where p.tenant_id = any($1::uuid[]) and p.delie_le is null
     order by p.created_at`, [ids]));

  const membres = parEspace(await lire('membres', `
    select u.tenant_id,
           count(*) filter (where u.disabled_at is null and not u.invitation_en_attente)::int as actifs,
           max(u.last_login_at) as derniere_connexion,
           (array_agg(i.langue order by u.created_at) filter (where i.langue is not null))[1] as langue,
           bool_or(split_part(lower(u.email), '@', 2) = any($2::text[])) as boite_personnelle
      from users u left join identities i on i.id = u.identity_id
     where u.tenant_id = any($1::uuid[])
     group by u.tenant_id`, [ids, BOITES_PERSONNELLES]));

  const cles = parEspace(await lire('cles_api', `
    select k.tenant_id,
           count(*) filter (where k.revoked_at is null and k.oauth_autorisation_id is null)::int as actives,
           count(*) filter (where k.revoked_at is not null)::int as revoquees,
           min(k.created_at) as premiere_le, max(k.last_used_at) as dernier_usage_le
      from api_keys k
     where k.tenant_id = any($1::uuid[])
     group by k.tenant_id`, [ids]));

  const oauth = parEspace(await lire('oauth', `
    select a.tenant_id, coalesce(a.client_nom, c.nom, 'inconnu') as client, a.client_hote as hote,
           count(*)::int as autorisations, count(*) filter (where a.revoque_le is not null)::int as revoquees,
           bool_or('mcp:write' = any(a.scopes)) as ecriture,
           min(a.cree_le) as premiere_le, max(a.dernier_usage_le) as dernier_usage_le
      from oauth_autorisations a left join oauth_clients c on c.client_id = a.client_id
     where a.tenant_id = any($1::uuid[])
     group by a.tenant_id, 2, 3`, [ids]));

  // Le journal : chaque écriture, par action, par canal (console, api, mcp, ops, systeme) et, pour le MCP, par outil.
  const journal = parEspace(await lire('journal', `
    select l.tenant_id, l.action, coalesce(l.canal, '') as canal,
           case when l.action = 'mcp.ecriture' then l.target_id end as outil,
           coalesce(l.detail->>'via', '') as via, coalesce(l.detail->>'par', '') as par,
           count(*)::int as n, min(l.at) as premier_le, max(l.at) as dernier_le,
           count(distinct (l.at at time zone 'Europe/Paris')::date)::int as jours
      from audit_log l
     where l.tenant_id = any($1::uuid[]) and l.at >= $2
     group by 1, 2, 3, 4, 5, 6`, [ids, depuis]));

  const joursActifs = parEspace(await lire('jours_actifs', `
    select l.tenant_id, array_agg(distinct (l.at at time zone 'Europe/Paris')::date::text) as jours
      from audit_log l
     where l.tenant_id = any($1::uuid[]) and l.at >= $2 and coalesce(l.canal, '') <> 'systeme'
     group by 1`, [ids, depuis]));

  // Les messages, sans leur texte : par sens, origine (humain, scenario, ia, mba, campagne, mcp, api), canal, modèle ou non.
  const messages = parEspace(await lire('messages', `
    select c.tenant_id, c.is_test as essai, m.direction as sens, coalesce(m.origin, '') as origine, coalesce(m.channel, '') as canal,
           (m.type = 'template') as modele, coalesce(m.template_category, '') as categorie,
           count(*)::int as n, count(distinct m.conversation_id)::int as conversations,
           count(*) filter (where m.statut = 'failed')::int as echecs,
           min(m.created_at) as premier_le, max(m.created_at) as dernier_le,
           count(distinct (m.created_at at time zone 'Europe/Paris')::date)::int as jours
      from conversations c join conversation_messages m on m.conversation_id = c.id
     where c.tenant_id = any($1::uuid[])
     group by 1, 2, 3, 4, 5, 6, 7`, [ids]));

  // Les jours distincts où un vrai message (hors conversation d'essai) est passé : c'est ce qui dit qu'un usage revient.
  const joursDeMessages = parEspace(await lire('jours_de_messages', `
    select c.tenant_id, count(distinct (m.created_at at time zone 'Europe/Paris')::date)::int as jours, max(m.created_at) as dernier_le
      from conversations c join conversation_messages m on m.conversation_id = c.id
     where c.tenant_id = any($1::uuid[]) and not c.is_test
     group by 1`, [ids]));

  const contacts = parEspace(await lire('contacts', `
    select x.tenant_id,
           count(*) filter (where x.deleted_at is null and x.anonymized_at is null)::int as actifs,
           count(*) filter (where x.deleted_at is null and x.anonymized_at is null and x.opt_in_status = 'opted_in')::int as opt_in,
           count(*) filter (where x.deleted_at is null and x.anonymized_at is null and x.ne_entrant)::int as venus_par_message,
           count(*) filter (where x.deleted_at is null and x.anonymized_at is null and x.external_id is not null)::int as avec_identifiant_externe,
           count(*) filter (where x.deleted_at is not null or x.anonymized_at is not null)::int as supprimes
      from contacts x
     where x.tenant_id = any($1::uuid[])
     group by x.tenant_id`, [ids]));

  // Ce que l'espace a construit : un compte par objet, lu par l'index de l'espace. Les parcours et les tirs de widget n'en
  // ont pas sur l'espace : ils se lisent par leur scénario et leur widget ; les campagnes, par leur index partiel (non archivées).
  const objets = parEspace(await lire('objets', `
    select t.id as tenant_id,
      (select count(*) from agents a where a.tenant_id = t.id)::int as agents,
      (select count(*) from agents a where a.tenant_id = t.id and a.status = 'active')::int as agents_actifs,
      (select count(*) from agent_knowledge k where k.tenant_id = t.id)::int as fiches_connaissance,
      (select count(*) from agent_tools o where o.tenant_id = t.id)::int as outils_d_agent,
      (select count(*) from agent_sessions s where s.tenant_id = t.id)::int as sessions_agent,
      (select coalesce(sum(s.tours), 0) from agent_sessions s where s.tenant_id = t.id)::int as tours_agent,
      (select count(*) from workflows w where w.tenant_id = t.id and w.systeme is null)::int as scenarios,
      (select count(*) from workflows w where w.tenant_id = t.id and w.systeme is null and w.published_at is not null)::int as scenarios_publies,
      (select count(*) from workflows w where w.tenant_id = t.id and w.systeme is null and w.origine = 'api')::int as scenarios_par_api,
      (select count(*) from workflows w join workflow_runs r on r.workflow_id = w.id where w.tenant_id = t.id)::int as parcours,
      (select count(*) from automations au where au.tenant_id = t.id and au.possede_par is null)::int as automations,
      (select count(*) from automations au where au.tenant_id = t.id and au.possede_par is null and au.enabled)::int as automations_actives,
      (select array_agg(distinct au.trigger_kind) from automations au where au.tenant_id = t.id and au.possede_par is null) as declencheurs,
      (select count(*) from widgets wd where wd.tenant_id = t.id)::int as widgets,
      (select count(*) from widgets wd where wd.tenant_id = t.id and wd.ouvre = 'site')::int as widgets_live_chat,
      (select count(*) from widgets wd join widget_tirs wt on wt.widget_id = wd.id where wd.tenant_id = t.id)::int as tirs_de_widget,
      (select count(*) from webhooks wh where wh.tenant_id = t.id)::int as webhooks_entrants,
      (select max(wh.last_received_at) from webhooks wh where wh.tenant_id = t.id) as webhook_entrant_recu_le,
      (select count(*) from adresses_evenements ae where ae.tenant_id = t.id and ae.active)::int as webhooks_sortants,
      (select count(*) from envois_evenements ee where ee.tenant_id = t.id)::int as evenements_envoyes,
      (select count(*) from flows f where f.tenant_id = t.id)::int as formulaires,
      (select count(*) from campaigns c where c.tenant_id = t.id and c.archived_at is null)::int as campagnes,
      (select count(*) from tracked_links tl where tl.tenant_id = t.id)::int as liens_traces,
      (select count(*) from mises_en_ligne ml where ml.tenant_id = t.id)::int as mises_en_ligne,
      (select count(*) from mises_en_ligne ml where ml.tenant_id = t.id and ml.etat = 'faite')::int as mises_en_ligne_faites,
      exists (select 1 from shopify_boutiques sb where sb.tenant_id = t.id) as shopify,
      exists (select 1 from woocommerce_boutiques wb where wb.tenant_id = t.id) as woocommerce,
      exists (select 1 from integration_klaviyo ik where ik.tenant_id = t.id) as klaviyo,
      exists (select 1 from google_connexions gc where gc.tenant_id = t.id) as google,
      (select s.repondeur_mode from tenant_settings s where s.tenant_id = t.id) as repondeur
    from unnest($1::uuid[]) as t(id)`, [ids]));

  const credit = parEspace(await lire('credit_ia', `
    select m.tenant_id, m.raison, (m.delta_micro_eur > 0) as entree, (m.stripe_session_id is not null) as achat,
           count(*)::int as n, sum(m.delta_micro_eur)::bigint as micro_eur, min(m.at) as premier_le, max(m.at) as dernier_le
      from agent_credit_mouvements m
     where m.tenant_id = any($1::uuid[])
     group by 1, 2, 3, 4`, [ids]));
  const soldes = parEspace(await lire('solde_ia', `
    select tenant_id, solde_micro_eur from agent_credits where tenant_id = any($1::uuid[])`, [ids]));

  const emails = parEspace(await lire('emails_produit', `
    select e.tenant_id, e.cle, count(*)::int as n, count(*) filter (where e.envoye_le is not null)::int as envoyes,
           count(*) filter (where e.ouvert_le is not null)::int as ouverts,
           count(*) filter (where e.clique_le is not null)::int as cliques, min(e.cree_le) as premier_le
      from emails_produit_envois e
     where e.tenant_id = any($1::uuid[])
     group by 1, 2`, [ids]));

  // La charge HTTP authentifiée des sept derniers jours (toutes routes, lectures comprises) : par jour, et la route la plus lente.
  const http = parEspace(await lire('http_7_jours', `
    select h.espace::uuid as tenant_id, (h.fenetre at time zone 'Europe/Paris')::date::text as jour, sum(h.requetes)::int as requetes
      from http_espaces h
     where h.espace = any($1::text[])
     group by 1, 2 order by 2`, [ids]));
  const routes = parEspace(await lire('http_routes', `
    select h.espace::uuid as tenant_id, h.route_max as route, count(*)::int as fenetres, sum(h.requetes)::int as requetes
      from http_espaces h
     where h.espace = any($1::text[])
     group by 1, 2`, [ids]));

  const abonnements = parEspace(await lire('abonnements', `
    select a.tenant_id, a.formule, a.statut, a.periodicite, a.cree_le, a.essai_fin_le, a.fin_prevue_le, a.fini_le, a.fin_raison
      from abonnements_offre a
     where a.tenant_id = any($1::uuid[]) and a.livemode
     order by a.cree_le`, [ids]));
  const paiements = parEspace(await lire('paiements', `
    select p.tenant_id, coalesce(p.offre, '') as objet, count(*)::int as n, sum(p.montant_ht_centimes)::int as ht_centimes, min(p.cree_le) as premier_le
      from stripe_paiements p
     where p.tenant_id = any($1::uuid[]) and p.livemode
     group by 1, 2`, [ids]));

  // Les modèles envoyés ce mois-ci, tels que la limite de l'offre les compte.
  const mois = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' }).slice(0, 7);
  const modelesDuMois = new Map<string, number>();
  for (const l of await lire<{ cle: string; n: number }>('modeles_du_mois', `
    select cle, sum(n)::int as n from compteurs_debit where cle = any($1::text[]) group by cle`, [ids.map((id) => `offre.modeles|${id}|${mois}`)])) {
    modelesDuMois.set(l.cle.split('|')[1] ?? '', nombre(l.n));
  }

  const echecs = parEspace(await lire('echecs_messages', `
    select e.tenant_id, e.code, coalesce(e.origine, '') as origine, count(*)::int as n, max(e.at) as dernier_le
      from echecs_messages e
     where e.tenant_id = any($1::uuid[])
     group by 1, 2, 3`, [ids]));

  // ── 3. L'assemblage. ────────────────────────────────────────────────────────────────────────────────────────────────
  const maintenant = Date.now();
  const age = (d: Date): number => Math.floor((maintenant - d.getTime()) / 86_400_000);
  const un = (m: Map<string, Ligne[]>, id: string): Ligne => dates(m.get(id)?.[0] ?? {});
  const tous = (m: Map<string, Ligne[]>, id: string): Ligne[] => (m.get(id) ?? []).map(dates);

  const fiches = detailles.map((e) => {
    const offre = offreDe(e.offre);
    const nums = numeros.get(e.id) ?? [];
    const essaiEnCours = e.essai_fin_le !== null && e.essai_fin_le.getTime() > maintenant;
    const abos = tous(abonnements, e.id);
    return {
      code: e.public_code ?? e.id.slice(0, 8),
      ...(avecNoms ? { nom: e.name } : {}),
      cree_le: e.created_at.toISOString(),
      age_jours: age(e.created_at),
      origine: e.origine,
      provenance: e.provenance,
      devise: e.devise,
      statut: e.status,
      notre: e.notre,
      client_agence: e.client_agence,
      est_agence: agences.has(e.id),
      offre,
      // Payant : un abonnement vivant chez Stripe, hors essai sans carte (qui donne l'offre sans rien payer).
      paye: abos.some((a) => a['fini_le'] === null),
      essai: e.essai_formule === null ? null : {
        formule: e.essai_formule, debut_le: iso(e.essai_debut_le), fin_le: iso(e.essai_fin_le), en_cours: essaiEnCours,
      },
      abonnements: abos,
      paiements: tous(paiements, e.id),
      numeros: nums.map((n) => ({
        pays: paysDuNumero(typeof n['display_phone_number'] === 'string' ? n['display_phone_number'] : null),
        relie_le: iso(n['created_at']),
        heures_apres_creation: n['created_at'] instanceof Date ? Math.round((n['created_at'].getTime() - e.created_at.getTime()) / 360_000) / 10 : null,
        statut: n['status'], coexistence: n['coexistence'], fourni: n['fourni'], qualite: n['quality_rating'],
        palier: n['messaging_limit_tier'], nom_affiche: n['name_status'], verification_entreprise: n['business_verification_status'],
        revue_du_compte: n['account_review_status'], paiement_meta_bloque: n['waba_paiement_bloque'],
      })),
      comptes_application: e.comptes_application,
      membres: un(membres, e.id),
      cles_api: un(cles, e.id),
      clients_oauth: tous(oauth, e.id),
      journal: tous(journal, e.id),
      jours_actifs: ((joursActifs.get(e.id)?.[0]?.['jours'] as string[] | undefined) ?? []).sort(),
      messages: tous(messages, e.id),
      jours_de_messages: nombre(joursDeMessages.get(e.id)?.[0]?.['jours']),
      dernier_message_le: iso(joursDeMessages.get(e.id)?.[0]?.['dernier_le']),
      contacts: un(contacts, e.id),
      objets: un(objets, e.id),
      credit_ia: { solde_micro_eur: nombre(soldes.get(e.id)?.[0]?.['solde_micro_eur']), mouvements: tous(credit, e.id).map((m): Ligne & { micro_eur: number } => ({ ...m, micro_eur: nombre(m['micro_eur']) })) },
      emails_produit: tous(emails, e.id),
      http_7_jours: tous(http, e.id),
      http_routes_lentes: tous(routes, e.id),
      echecs_messages: tous(echecs, e.id),
      // Où l'espace en est de ses limites, celles de son offre du jour.
      limites: {
        contacts: DROITS[offre].limites.contacts,
        modeles_mois: DROITS[offre].limites.envoisModelesMois,
        modeles_envoyes_ce_mois: modelesDuMois.get(e.id) ?? 0,
        automations: DROITS[offre].limites.automations,
        cles_api: DROITS[offre].limites.clesApi,
        webhooks_sortants: DROITS[offre].limites.adressesWebhook,
        widgets: DROITS[offre].limites.widgets,
      },
    };
  });

  // L'entonnoir de toute la cohorte, nôtres et agences à part : combien créés, combien reliés, dans quelle offre.
  const compter = <T,>(liste: readonly T[], cle: (x: T) => string): Record<string, number> => {
    const r: Record<string, number> = {};
    for (const x of liste) r[cle(x)] = (r[cle(x)] ?? 0) + 1;
    return r;
  };
  const clients = espaces.filter((e) => !e.notre);
  const tranche = (e: (typeof espaces)[number]): string => (age(e.created_at) < 15 ? '0-14 j' : age(e.created_at) < 30 ? '15-29 j' : '30 j et plus');
  const entonnoir = {
    crees: clients.length,
    des_notres_exclus: espaces.length - clients.length,
    clients_d_agence: clients.filter((e) => e.client_agence).length,
    par_tranche: compter(clients, tranche),
    par_offre: compter(clients, (e) => offreDe(e.offre)),
    par_origine: compter(clients, (e) => e.origine ?? 'inconnue'),
    relies: clients.filter(relie).length,
    relies_par_tranche: compter(clients.filter(relie), tranche),
    relies_par_offre: compter(clients.filter(relie), (e) => offreDe(e.offre)),
    relies_par_filiere: compter(clients.filter(relie), (e) => (e.numeros > 0 ? 'api' : 'application')),
    essais_en_cours: clients.filter((e) => e.essai_fin_le !== null && e.essai_fin_le.getTime() > maintenant).length,
    essais_finis: clients.filter((e) => e.essai_fin_le !== null && e.essai_fin_le.getTime() <= maintenant).length,
  };

  // ── 4. La synthèse : une ligne par espace, puis les mêmes comptes sur chaque groupe. ───────────────────────────────
  type Fiche = (typeof fiches)[number];
  const somme = (lignes: readonly Ligne[], garde: (l: Ligne) => boolean = () => true): number =>
    lignes.filter(garde).reduce((t, l) => t + nombre(l['n']), 0);
  const part = (n: number, max: number | null): number | null => (max === null || max === 0 ? null : Math.round((100 * n) / max));

  const resumer = (f: Fiche) => {
    const reels = f.messages.filter((m) => m['essai'] === false);
    const recus = somme(reels, (m) => m['sens'] === 'in');
    const modeles = somme(reels, (m) => m['sens'] === 'out' && m['modele'] === true);
    const libres = somme(reels, (m) => m['sens'] === 'out' && m['modele'] !== true);
    const ecrituresMcp = f.journal.filter((l) => l['action'] === 'mcp.ecriture');
    const ecrituresApi = f.journal.filter((l) => l['canal'] === 'api');
    const ecrituresConsole = f.journal.filter((l) => l['canal'] === 'console');
    const outils = new Map<string, number>();
    for (const l of ecrituresMcp) outils.set(String(l['outil']), (outils.get(String(l['outil'])) ?? 0) + nombre(l['n']));
    const o = f.objets;
    const construit = [
      nombre(o['agents_actifs']) > 0 && 'agent_ia_actif', nombre(o['agents']) > nombre(o['agents_actifs']) && 'agent_ia_brouillon',
      nombre(o['scenarios_publies']) > 0 && 'scenario_publie', nombre(o['automations_actives']) > 0 && 'automation_active',
      nombre(o['widgets']) > 0 && 'widget', nombre(o['widgets_live_chat']) > 0 && 'live_chat', nombre(o['webhooks_sortants']) > 0 && 'webhook_sortant',
      nombre(o['webhooks_entrants']) > 0 && 'webhook_entrant', nombre(o['formulaires']) > 0 && 'formulaire', nombre(o['liens_traces']) > 0 && 'lien_trace',
      nombre(o['mises_en_ligne_faites']) > 0 && 'mise_en_ligne', o['shopify'] === true && 'shopify', o['woocommerce'] === true && 'woocommerce',
      o['klaviyo'] === true && 'klaviyo', o['google'] === true && 'google_sheets',
    ].filter((x): x is string => typeof x === 'string');
    const consommeIa = -f.credit_ia.mouvements.filter((m) => m['entree'] === false).reduce((t, m) => t + m.micro_eur, 0);
    const achatIa = f.credit_ia.mouvements.some((m) => m['achat'] === true);
    const contactsActifs = nombre(f.contacts['actifs']);
    const pctContacts = part(contactsActifs, f.limites.contacts);
    const pctModeles = part(f.limites.modeles_envoyes_ce_mois, f.limites.modeles_mois);
    const requetes7j = f.http_7_jours.reduce((t, l) => t + nombre(l['requetes']), 0);
    const derniereConnexion = typeof f.membres['derniere_connexion'] === 'string' ? Date.parse(f.membres['derniere_connexion']) : null;
    const emailsCliques = f.emails_produit.filter((m) => nombre(m['cliques']) > 0).map((m) => String(m['cle']));
    // Le niveau d'activité : du numéro relié sans suite à l'usage qui revient.
    const messagesReels = recus + modeles + libres;
    const niveau = messagesReels >= 20 || f.jours_de_messages >= 3 ? '4_regulier'
      : messagesReels > 0 ? '3_echange'
        : f.journal.length > 0 || construit.length > 0 || somme(f.messages) > 0 ? '2_configure'
          : requetes7j > 0 ? '1_regarde' : '0_dormant';
    // Les signes qu'une offre payante répondrait à un besoin déjà là.
    const signaux = [
      f.essai?.en_cours === true && 'essai_en_cours',
      f.essai !== null && f.essai.en_cours === false && !f.paye && 'essai_fini_sans_payer',
      pctContacts !== null && pctContacts >= 80 && 'contacts_a_80_pct',
      pctModeles !== null && pctModeles >= 80 && 'modeles_a_80_pct',
      f.limites.automations !== null && nombre(o['automations']) >= f.limites.automations && 'automations_au_plafond',
      f.limites.cles_api !== null && nombre(f.cles_api['actives']) >= f.limites.cles_api && 'cles_api_au_plafond',
      f.limites.webhooks_sortants !== null && nombre(o['webhooks_sortants']) >= f.limites.webhooks_sortants && 'webhook_sortant_au_plafond',
      achatIa && 'credit_ia_achete',
      consommeIa > 0 && f.credit_ia.solde_micro_eur <= 0 && 'credit_ia_epuise',
      emailsCliques.length > 0 && 'email_clique',
      derniereConnexion !== null && maintenant - derniereConnexion < 3 * 86_400_000 && 'console_ouverte_3j',
      f.numeros.some((n) => n.paiement_meta_bloque === true) && 'paiement_meta_bloque',
    ].filter((x): x is string => typeof x === 'string');
    return {
      code: f.code, ...(avecNoms && 'nom' in f ? { nom: f.nom } : {}),
      age_jours: f.age_jours, offre: f.offre, paye: f.paye, essai: f.essai === null ? null : `${f.essai.formule}${f.essai.en_cours ? ' en cours' : ' fini'}`,
      origine: f.origine, provenance: f.provenance, client_agence: f.client_agence,
      pays: [...new Set(f.numeros.map((n) => n.pays).filter((x): x is string => x !== null))],
      filiere: f.numeros.length === 0 ? 'application' : f.numeros.some((n) => n.coexistence === true) ? 'coexistence' : f.numeros.some((n) => n.fourni === true) ? 'numero_fourni' : 'api',
      heures_avant_numero: f.numeros[0]?.heures_apres_creation ?? null,
      langue: f.membres['langue'] ?? null, boite_personnelle: f.membres['boite_personnelle'] ?? null,
      clients_ia: f.clients_oauth.map((c) => String(c['client'])), cle_api_utilisee: typeof f.cles_api['dernier_usage_le'] === 'string',
      niveau, signaux,
      jours_actifs: f.jours_actifs.length, dernier_jour_actif: f.jours_actifs.at(-1) ?? null,
      ecritures: { mcp: somme(ecrituresMcp), api: somme(ecrituresApi), console: somme(ecrituresConsole) },
      outils_mcp: Object.fromEntries([...outils.entries()].sort((a, b) => b[1] - a[1])),
      actions_api: Object.fromEntries(ecrituresApi.map((l) => [String(l['action']), nombre(l['n'])])),
      messages: { recus, modeles_envoyes: modeles, libres_envoyes: libres, d_essai: somme(f.messages, (m) => m['essai'] === true), jours: f.jours_de_messages, dernier_le: f.dernier_message_le },
      envois_par_origine: Object.fromEntries(Object.entries(reels.filter((m) => m['sens'] === 'out').reduce<Record<string, number>>((t, m) => {
        const k = String(m['origine'] || 'inconnue'); t[k] = (t[k] ?? 0) + nombre(m['n']); return t;
      }, {}))),
      contacts: contactsActifs, pct_contacts: pctContacts, pct_modeles_du_mois: pctModeles,
      construit, credit_ia_consomme_eur: Math.round(consommeIa / 10_000) / 100, requetes_7j: requetes7j,
      emails: Object.fromEntries(f.emails_produit.map((m) => [String(m['cle']), nombre(m['cliques']) > 0 ? 'clique' : nombre(m['ouverts']) > 0 ? 'ouvert' : 'envoye'])),
    };
  };
  type Resume = ReturnType<typeof resumer>;
  const resumes = fiches.filter((f) => !f.notre).map(resumer);

  /** Sur un groupe : dans combien d'espaces chaque valeur apparaît, et son total quand elle se compte. */
  const repartition = (groupe: readonly Resume[], valeurs: (r: Resume) => readonly string[]): Record<string, number> =>
    Object.fromEntries(Object.entries(compter(groupe.flatMap((r) => [...new Set(valeurs(r))]), (x) => x)).sort((a, b) => b[1] - a[1]));
  const usage = (groupe: readonly Resume[], table: (r: Resume) => Record<string, number>): Record<string, { espaces: number; appels: number }> => {
    const t: Record<string, { espaces: number; appels: number }> = {};
    for (const r of groupe) for (const [k, n] of Object.entries(table(r))) { const c = (t[k] ??= { espaces: 0, appels: 0 }); c.espaces += 1; c.appels += n; }
    return Object.fromEntries(Object.entries(t).sort((a, b) => b[1].espaces - a[1].espaces || b[1].appels - a[1].appels));
  };
  const mediane = (v: readonly number[]): number | null => {
    if (v.length === 0) return null;
    const t = [...v].sort((a, b) => a - b);
    return t.length % 2 === 1 ? t[(t.length - 1) / 2]! : Math.round(((t[t.length / 2 - 1]! + t[t.length / 2]!) / 2) * 10) / 10;
  };
  const synthese = (groupe: readonly Resume[]) => ({
    espaces: groupe.length,
    par_niveau: compter(groupe, (r) => r.niveau),
    signaux: repartition(groupe, (r) => r.signaux),
    outils_mcp: usage(groupe, (r) => r.outils_mcp),
    actions_api: usage(groupe, (r) => r.actions_api),
    clients_ia: repartition(groupe, (r) => (r.clients_ia.length > 0 ? r.clients_ia : ['aucun'])),
    cle_api_utilisee: groupe.filter((r) => r.cle_api_utilisee).length,
    construit: repartition(groupe, (r) => r.construit),
    envois_par_origine: usage(groupe, (r) => r.envois_par_origine),
    avec_messages_recus: groupe.filter((r) => r.messages.recus > 0).length,
    avec_modeles_envoyes: groupe.filter((r) => r.messages.modeles_envoyes > 0).length,
    pays: repartition(groupe, (r) => r.pays),
    langues: repartition(groupe, (r) => [String(r.langue ?? 'inconnue')]),
    filieres: compter(groupe, (r) => r.filiere),
    origines: compter(groupe, (r) => r.origine ?? 'inconnue'),
    provenances: repartition(groupe, (r) => [r.provenance ?? 'aucune']),
    boite_personnelle: groupe.filter((r) => r.boite_personnelle === true).length,
    mediane_heures_avant_numero: mediane(groupe.map((r) => r.heures_avant_numero).filter((x): x is number => x !== null)),
    mediane_jours_actifs: mediane(groupe.map((r) => r.jours_actifs)),
    emails: repartition(groupe, (r) => Object.entries(r.emails).map(([cle, etat]) => `${cle}:${etat}`)),
  });
  // La cible : les espaces en Free, numéro relié, hors nôtres ; ceux d'une agence à part (leur offre se décide chez elle).
  const cible = resumes.filter((r) => r.offre === 'base' && !r.client_agence);
  const syntheses = {
    free_0_14_jours: synthese(cible.filter((r) => r.age_jours < 15)),
    free_15_jours_et_plus: synthese(cible.filter((r) => r.age_jours >= 15)),
    en_essai: synthese(resumes.filter((r) => !r.paye && r.offre !== 'base' && !r.client_agence)),
    payants: synthese(resumes.filter((r) => r.paye)),
    clients_d_agence: synthese(resumes.filter((r) => r.client_agence)),
  };

  process.stdout.write(`${JSON.stringify({
    meta: {
      releve: 'espaces-free', version: 1, genere_le: new Date(maintenant).toISOString(), fenetre_jours: jours, avec_noms: avecNoms,
      tronque, offres_detaillees: OFFRES_DETAILLEES, blocs_en_echec: blocsEnEchec,
    },
    entonnoir,
    syntheses,
    lignes: resumes,
    ...(detail ? { espaces: fiches } : {}),
  }, null, detail ? 1 : undefined)}\n`);
} finally {
  await client.end();
}
