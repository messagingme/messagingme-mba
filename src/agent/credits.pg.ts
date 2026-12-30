import type { Pool, PoolClient } from 'pg';
import type { LigneHistorique, MouvementLu, RaisonMouvement } from './credits';
import { JOURS_SERIE, serieDeCredit, type PointDeCredit } from '../lib/serie-credit';

/**
 * Le solde prépayé en base.
 *
 * 🔴 Chaque mouvement est une seule instruction : le worker joue plusieurs tours en parallèle pour le même
 * workspace, et un « lire puis écrire » perdrait des consommations. Les CTE modifiantes écrivent le solde et
 * le journal ensemble, sans état intermédiaire. Une ligne de solde par workspace, clé `tenant_id`.
 */
export class PgCreditStore {
  /**
   * `surDebit` : appelé après chaque débit avec le solde d'avant et d'après (lot 7, l'alerte du crédit bas, câblée par
   * le socle). Il ne doit jamais lever : un débit écrit ne se défait pas parce qu'une alerte tombe. REQUIS, `null`
   * écrit en toutes lettres là où l'alerte n'a pas lieu d'être : un câblage qui l'oublierait ne compilerait pas, au lieu
   * de couper l'alerte en silence.
   */
  constructor(
    private readonly pool: Pool,
    private readonly surDebit: ((tenantId: string, avantMicroEur: number, apresMicroEur: number) => Promise<void>) | null,
  ) {}

  /** Le débit est écrit : l'alerte voit le solde d'avant et d'après, et rien de ce qu'elle fait ne remonte. */
  private async apresDebit(tenantId: string, montant: number, apres: number): Promise<void> {
    if (this.surDebit === null) return;
    await this.surDebit(tenantId, apres + montant, apres).catch(() => {});
  }

  async solde(tenantId: string): Promise<number> {
    const res = await this.pool.query<{ solde_micro_eur: string }>(
      'select solde_micro_eur from agent_credits where tenant_id = $1',
      [tenantId],
    );
    // Aucune ligne = rien à dépenser : un crédit implicite ferait payer une consommation que personne n'a
    // autorisée.
    return Number(res.rows[0]?.solde_micro_eur ?? 0);
  }

  async debiter(tenantId: string, montantMicroEur: number, contexte?: { sessionId?: string; note?: string }): Promise<number> {
    // Un débit nul ou négatif n'est pas écrit : il ne doit pas devenir un rechargement déguisé.
    const montant = Math.max(0, Math.round(montantMicroEur));
    if (montant === 0) return this.solde(tenantId);
    const { solde: apres, illimite, payeur } = await bouger(this.pool, tenantId, -montant, 'conso', contexte ?? {});
    // Illimité (une Entreprise) : le solde n'a pas bougé, aucune alerte de crédit bas n'a lieu d'être. Chez un marchand,
    // c'est le solde de son agence qui a baissé : l'alerte est pour elle.
    if (!illimite) await this.apresDebit(payeur, montant, apres);
    return apres;
  }

  /**
   * Débite une traduction : le solde descend du montant, et la ligne `traduction` du JOUR (Paris) de l'espace
   * grossit d'autant, créée au premier débit du jour. Rend le solde après opération.
   *
   * 🔴 Une seule instruction, donc une seule transaction : le solde et la ligne du jour bougent ensemble ou pas du
   * tout. Deux débits simultanés du même jour se sérialisent sur l'index unique partiel (migration 0190) : aucun
   * n'est perdu, aucun ne crée une seconde ligne. ⚠️ La clause `on conflict` doit reprendre MOT POUR MOT le
   * prédicat de cet index, sinon Postgres n'en trouve aucun à inférer et chaque débit échoue (comparés par
   * `tests/migration-0190.test.ts`).
   *
   * Illimité (une Entreprise, migration 0268) : la ligne du jour grossit, le solde ne bouge pas. ⚠️ La ligne garde le
   * marquage de son PREMIER débit du jour : un espace qui change d'offre dans la journée y mêle les deux, au centime près
   * (le solde, lui, reste juste débit par débit).
   *
   * Un marchand (0373) : la ligne du jour est la sienne, le solde est celui de son agence, comme dans `bouger`.
   */
  async debiterTraduction(tenantId: string, montantMicroEur: number): Promise<number> {
    const montant = Math.max(0, Math.round(montantMicroEur));
    if (montant === 0) return this.solde(tenantId);
    const res = await this.pool.query<{ solde_micro_eur: string; illimite: boolean; payeur: string }>(
      `with aujourdhui as (
         -- Le jour de Paris, calculé une fois : la note et la clé de la ligne le lisent tous deux.
         select (now() at time zone 'Europe/Paris')::date as j
       ),
       drapeau as (
         select p.payeur, offre_de_l_espace(p.payeur) = 'entreprise' as illimite from (select payeur_ia($1::uuid) as payeur) p
       ),
       solde as (
         insert into agent_credits (tenant_id, solde_micro_eur, updated_at)
         select payeur, $2::bigint, now() from drapeau where not illimite
         on conflict (tenant_id) do update
           set solde_micro_eur = agent_credits.solde_micro_eur + excluded.solde_micro_eur,
               updated_at = now()
         returning solde_micro_eur
       ),
       ${BUDGET_DU_MARCHAND_SQL},
       trace as (
         insert into agent_credit_mouvements (tenant_id, delta_micro_eur, raison, note, jour, illimite, payeur_tenant_id)
         select $1::uuid, $2::bigint, 'traduction',
                'traductions du ' || to_char((select j from aujourdhui), 'DD/MM'),
                (select j from aujourdhui), illimite, nullif(payeur, $1::uuid)
           from drapeau
         on conflict (tenant_id, jour) where raison = 'traduction' do update
           set delta_micro_eur = agent_credit_mouvements.delta_micro_eur + excluded.delta_micro_eur,
               at = now()
         returning 1
       )
       select coalesce((select solde_micro_eur from solde),
                       (select solde_micro_eur from agent_credits where tenant_id = (select payeur from drapeau)), 0) as solde_micro_eur,
              (select illimite from drapeau) as illimite, (select payeur from drapeau) as payeur`,
      [tenantId, -montant],
    );
    const apres = Number(res.rows[0]?.solde_micro_eur ?? 0);
    if (res.rows[0]?.illimite !== true) await this.apresDebit(res.rows[0]?.payeur ?? tenantId, montant, apres);
    return apres;
  }

  /**
   * `note` est obligatoire : elle dit qui recharge et pourquoi (la route d'exploitation la signe de l'adresse
   * de son auteur, `noteSignee`).
   */
  async crediter(tenantId: string, montantMicroEur: number, note: string): Promise<number> {
    const montant = Math.max(0, Math.round(montantMicroEur));
    if (montant === 0) return this.solde(tenantId);
    return (await bouger(this.pool, tenantId, montant, 'recharge', { note })).solde;
  }

  async mouvements(tenantId: string, limite: number): Promise<MouvementLu[]> {
    const res = await this.pool.query<{
      id: string; delta_micro_eur: string; raison: string; session_id: string | null;
      note: string | null; at: Date;
    }>(
      `select id, delta_micro_eur, raison, session_id, note, at
         from agent_credit_mouvements
        where tenant_id = $1
        order by at desc
        limit $2::int`,
      [tenantId, Math.max(1, Math.floor(limite))],
    );
    return res.rows.map((r) => ({
      id: r.id,
      deltaMicroEur: Number(r.delta_micro_eur),
      // Telle qu'écrite : ramener tout ce qui n'est pas `recharge` à `conso` faisait lire un crédit offert comme
      // une consommation, donc un solde qui monte comme s'il avait baissé.
      raison: r.raison,
      ...(r.session_id ? { sessionId: r.session_id } : {}),
      ...(r.note ? { note: r.note } : {}),
      at: r.at.toISOString(),
    }));
  }

  /**
   * L'historique montré au client : les mouvements des `JOURS_HISTORIQUE` derniers jours, tels qu'écrits, SAUF les
   * tours d'agent, agrégés par jour de Paris. Un agent actif écrit une ligne par tour : sans agrégat, les cinquante
   * lignes de l'écran ne montreraient plus que des centimes, et jamais l'achat qu'on vient de payer. Les traductions
   * ont déjà une ligne par jour en base (migration 0190). Aucune note ne sort (`LigneHistorique`).
   *
   * 🔴 LA FENÊTRE BORNE LES DEUX BRANCHES, et c'est ce qui borne la lecture (relecture du 2026-09-29). Ce commentaire
   * affirmait qu'une fenêtre posée sur la seule branche des agents gardait la lecture sur l'index, « quel que soit le
   * nombre de tours » : c'était faux. L'index `(tenant_id, at desc)` ne connaît pas la raison, donc la branche
   * `raison <> 'conso'`, sans fenêtre, parcourait TOUS les mouvements de l'espace depuis son ouverture, une ligne par
   * tour d'agent comprise, pour en garder quelques-unes. Les deux branches lisent désormais le même intervalle de
   * l'index. Au-delà, le solde compte tout, l'écran non ; un achat ancien reste sur sa facture Stripe.
   *
   * 🔴 UN SOLDE NE MONTRE QUE CE QUI L'A FAIT BOUGER (0373). Une agence y lit aussi ce que l'IA de ses marchands lui a
   * coûté, une ligne par marchand et par MOIS (par jour, vingt marchands noieraient ses achats) ; un marchand n'y lit
   * rien, ses débits étant ceux du solde de son agence.
   */
  async historique(tenantId: string, limite: number): Promise<LigneHistorique[]> {
    const res = await this.pool.query<{
      id: string; delta_micro_eur: string; raison: string; jour: string | null; at: Date;
      paiement_id: string | null; facture: boolean; client: string | null;
    }>(
      // Le paiement d'un achat, et s'il a une facture : par la session Stripe du mouvement (migration 0193), relue
      // dans les paiements DE CET ESPACE. Aucune autre ligne n'en a.
      `with fenetre as (
         select id, delta_micro_eur, raison, jour, at, stripe_session_id
           from agent_credit_mouvements
          where tenant_id = $1 and payeur_tenant_id is null and at >= now() - make_interval(days => $3::int)
       ),
       clients as (
         select tenant_id, date_trunc('month', at at time zone 'Europe/Paris')::date as mois,
                sum(delta_micro_eur) as delta_micro_eur, max(at) as at
           from agent_credit_mouvements
          where payeur_tenant_id = $1 and at >= now() - make_interval(days => $3::int)
          group by 1, 2
       ),
       agents as (
         select (at at time zone 'Europe/Paris')::date as jour, sum(delta_micro_eur) as delta_micro_eur, max(at) as at
           from fenetre
          where raison = 'conso'
          group by 1
       )
       select f.id::text as id, f.delta_micro_eur, f.raison, to_char(f.jour, 'YYYY-MM-DD') as jour, f.at,
              p.session_id as paiement_id, (p.facture_id is not null) as facture, null::text as client
         from fenetre f
         left join stripe_paiements p on p.session_id = f.stripe_session_id and p.tenant_id = $1
        where f.raison <> 'conso'
       union all
       select 'agents-' || to_char(jour, 'YYYY-MM-DD'), delta_micro_eur, 'conso', to_char(jour, 'YYYY-MM-DD'), at,
              null, false, null
         from agents
       union all
       select 'client-' || c.tenant_id || '-' || to_char(c.mois, 'YYYY-MM'), c.delta_micro_eur, 'client', to_char(c.mois, 'YYYY-MM-DD'),
              c.at, null, false, t.name
         from clients c join tenants t on t.id = c.tenant_id
        order by at desc
        limit $2::int`,
      [tenantId, Math.max(1, Math.floor(limite)), JOURS_HISTORIQUE],
    );
    return res.rows.map((r) => ({
      id: r.id,
      deltaMicroEur: Number(r.delta_micro_eur),
      raison: r.raison,
      jour: r.jour,
      at: r.at.toISOString(),
      paiementId: r.paiement_id,
      facture: r.facture === true,
      ...(r.client === null ? {} : { client: r.client }),
    }));
  }

  /**
   * La courbe des `jours` derniers jours de Paris (lot C, `src/lib/serie-credit.ts`) : ce qui a fait bouger le solde
   * chaque jour (les mouvements non illimités) et ce qui a été consommé (tous les débits, illimités compris), avec le
   * solde courant, en UNE instruction : le solde et les mouvements viennent du même instantané, donc la reconstruction
   * à rebours retombe juste. `generate_series` donne chaque jour, mouvement ou pas. L'index `(tenant_id, at desc)` sert
   * la fenêtre. Les débits des marchands d'une agence (0373) y comptent comme les siens, et pas chez eux.
   */
  async serie(tenantId: string, jours = JOURS_SERIE): Promise<PointDeCredit[]> {
    const res = await this.pool.query<{ jour: string; mouvement_solde: string; consommation: string; solde_courant: string }>(
      `with bornes as (
         select (now() at time zone 'Europe/Paris')::date as aujourdhui,
                (now() at time zone 'Europe/Paris')::date - ($2::int - 1) as premier
       ),
       jours as (
         select g::date as jour
           from bornes b, generate_series(b.premier::timestamp, b.aujourdhui::timestamp, interval '1 day') g
       ),
       par_jour as (
         select (m.at at time zone 'Europe/Paris')::date as jour,
                coalesce(sum(m.delta_micro_eur) filter (where not m.illimite), 0) as mouvement_solde,
                coalesce(-sum(m.delta_micro_eur) filter (where m.delta_micro_eur < 0), 0) as consommation
           from agent_credit_mouvements m, bornes b
          where ((m.tenant_id = $1 and m.payeur_tenant_id is null) or m.payeur_tenant_id = $1)
            and m.at >= (b.premier::timestamp at time zone 'Europe/Paris')
          group by 1
       )
       select to_char(j.jour, 'YYYY-MM-DD') as jour,
              coalesce(p.mouvement_solde, 0) as mouvement_solde,
              coalesce(p.consommation, 0) as consommation,
              coalesce((select c.solde_micro_eur from agent_credits c where c.tenant_id = $1), 0) as solde_courant
         from jours j left join par_jour p on p.jour = j.jour
        order by j.jour`,
      [tenantId, Math.max(1, Math.floor(jours))],
    );
    const solde = Number(res.rows[0]?.solde_courant ?? 0);
    return serieDeCredit(
      res.rows.map((r) => ({ jour: r.jour, mouvementSoldeMicroEur: Number(r.mouvement_solde), consommationMicroEur: Number(r.consommation) })),
      solde,
    );
  }
}

/**
 * Combien de jours de mouvements l'historique du client montre, tours d'agent (agrégés) comme le reste. Au-delà, le
 * solde les compte, l'écran non. La même fenêtre pour les deux branches : c'est elle qui borne la lecture.
 */
export const JOURS_HISTORIQUE = 90;

/** La note du crédit offert, pour le journal d'exploitation (le client lit la raison, pas la note). */
export const NOTE_CREDIT_OFFERT = 'crédit offert au premier numéro WhatsApp vérifié par Meta';
/** La note du crédit offert à l'ouverture du Live Chat (2026-12-24). */
export const NOTE_CREDIT_OFFERT_CHAT = 'crédit offert à l’ouverture du Live Chat';
/** La note du complément de crédit offert au passage en Business (spec du 2026-10-27). */
export const NOTE_COMPLEMENT_BUSINESS = 'complément du crédit offert au passage en Business';

/**
 * Le numéro affiché d'un numéro WhatsApp, normalisé en E.164 : « + » suivi des seuls chiffres de
 * `display_phone_number`, que Meta écrit toujours avec son indicatif (espaces et tirets compris). En SQL et pas en
 * TypeScript : la reprise de la migration 0193 calcule la même valeur sur les lignes existantes, et
 * `tests/migration-0193.test.ts` compare les deux textes. `pn` est l'alias de `phone_numbers`.
 */
export const NUMERO_AFFICHE_SQL = `'+' || regexp_replace(pn.display_phone_number, '[^0-9]', '', 'g')`;
/** Un numéro affiché qu'on sait normaliser : présent, et au moins huit chiffres (indicatif compris). */
export const NUMERO_AFFICHE_VALIDE_SQL = `pn.display_phone_number is not null and length(regexp_replace(pn.display_phone_number, '[^0-9]', '', 'g')) >= 8`;

/**
 * 0367 : l'espace `$1` n'est pas celui d'un marchand. Rien ne s'y offre, son agence tient ses crédits. Ni un numéro ajouté à
 * un compte (0396) : le crédit offert se donne une fois par compte, à son principal, sinon chaque numéro rattaché en
 * rouvrirait un.
 */
const SANS_AGENCE_SQL = 'exists (select 1 from tenants t where t.id = $1 and t.agence_id is null and t.compte_id is null)';

/**
 * Le crédit offert au premier numéro WhatsApp d'un espace, pour un numéro que Meta dit VÉRIFIÉ, ou dans l'application
 * WhatsApp Business en coexistence (décision de Julien du 2026-09-29, plan 2026-10-24) : toujours un signal de Meta,
 * jamais l'événement de la fenêtre seul. L'appelant sait que Meta l'a dit, le dépôt non : `PgEmbeddedSignupStore.offrirCredit`,
 * appelé par la route de l'inscription et par celle de l'activation, jamais par la liaison elle-même. Rend le montant
 * offert, 0 si rien ne l'a été.
 *
 * 🔴 L'OFFRE D'ABORD, LE CRÉDIT ENSUITE, ET SEULEMENT SI L'OFFRE A PRIS. `credits_offerts` tient TROIS bornes par ses
 * contraintes : une offre par espace (clé primaire), jamais deux pour le même identifiant Meta (unique, 0191), jamais
 * deux pour le même numéro AFFICHÉ (index unique, 0193), même s'il change d'espace ou d'identifiant. `on conflict do
 * nothing` sans cible couvre les trois ; une insertion qui n'a pas eu lieu n'écrit ni solde ni mouvement. Deux offres
 * simultanées se sérialisent sur ces contraintes.
 *
 * Le numéro est relu dans `phone_numbers` DE CET ESPACE : un identifiant qui n'y est pas relié n'offre rien, et un
 * numéro sans numéro affiché normalisable non plus (la troisième borne ne tiendrait pas). L'offre reste alors due.
 *
 * Aucune clé Vercel ici : elle s'ouvre au premier usage qui en a besoin. Un espace qui en a déjà une voit son plafond
 * remonté par le câblage, après la transaction (`remonterPlafondApresRecharge`).
 */
export async function offrirAuNumeroVerifie(
  client: PoolClient, tenantId: string, phoneNumberId: string, montantMicroEur: number,
): Promise<number> {
  const montant = Math.max(0, Math.round(montantMicroEur));
  // Éteint (0) : rien n'est marqué, l'offre reste due le jour où on la rallume.
  if (montant === 0) return 0;
  const pris = await client.query(
    `insert into credits_offerts (tenant_id, phone_number_id, numero_affiche, montant_micro_eur)
     select $1, pn.id, ${NUMERO_AFFICHE_SQL}, $3
       from phone_numbers pn
      where pn.id = $2 and pn.tenant_id = $1 and ${NUMERO_AFFICHE_VALIDE_SQL} and ${SANS_AGENCE_SQL}
     on conflict do nothing`,
    [tenantId, phoneNumberId, montant],
  );
  if ((pris.rowCount ?? 0) === 0) return 0;
  await bouger(client, tenantId, montant, 'offert', { note: NOTE_CREDIT_OFFERT });
  return montant;
}

/**
 * Le crédit offert au premier numéro, pour un compte de l'application WhatsApp Business RELIÉ (filière application,
 * 2026-10-22). Les trois bornes de `credits_offerts` sont les mêmes : une offre par espace, jamais deux pour le même
 * identifiant (`app:` et l'identifiant du compte), jamais deux pour le même numéro affiché. 🔴 Le numéro affiché est
 * celui que WhatsApp a donné à l'appairage (`jid`), jamais celui que le développeur a déclaré : un numéro déclaré ne
 * prouve rien, et un même téléphone relié sous dix numéros inventés aurait reçu dix offres. Rend le montant offert.
 */
export async function offrirAuCompteApplication(client: PoolClient, tenantId: string, montantMicroEur: number): Promise<number> {
  const montant = Math.max(0, Math.round(montantMicroEur));
  if (montant === 0) return 0;
  const pris = await client.query(
    `insert into credits_offerts (tenant_id, phone_number_id, numero_affiche, montant_micro_eur)
     select $1, 'app:' || ca.id::text, '+' || substring(ca.jid from '^([0-9]{8,15})[:@]'), $2
       from comptes_application ca
      where ca.tenant_id = $1 and ca.statut = 'relie' and substring(ca.jid from '^([0-9]{8,15})[:@]') is not null and ${SANS_AGENCE_SQL}
     on conflict do nothing`,
    [tenantId, montant],
  );
  if ((pris.rowCount ?? 0) === 0) return 0;
  await bouger(client, tenantId, montant, 'offert', { note: NOTE_CREDIT_OFFERT });
  return montant;
}

/**
 * Le crédit offert à l'ouverture du chat du site (Julien, 2026-12-24), pour un espace qui n'a pas de numéro à faire vérifier. La
 * même offre que les deux autres : une par espace, quel que soit le canal (la clé primaire de `credits_offerts`), sous
 * l'identifiant `chat:` et l'espace.
 *
 * 🔴 `parJour` EST LA SEULE BORNE CONTRE UNE RÉCOLTE PAR SCRIPT : rien, ici, ne prouve un vrai client. Elle vaut pour toute la
 * plateforme, par jour de Paris, comptée sous un verrou commun, pris seulement quand l'offre est due : un widget enregistré de
 * nouveau n'attend personne. Au-delà, rien n'est marqué, l'offre reste due au prochain enregistrement. `dernierDuJour` : celle-ci
 * a épuisé la journée.
 */
export async function offrirALOuvertureDuChat(
  client: PoolClient, tenantId: string, montantMicroEur: number, parJour: number,
): Promise<{ offert: number; dernierDuJour: boolean }> {
  const montant = Math.max(0, Math.round(montantMicroEur));
  const due = montant > 0 && parJour > 0 && ((await client.query(
    `select 1 where ${SANS_AGENCE_SQL} and not exists (select 1 from credits_offerts where tenant_id = $1)
        and exists (select 1 from widgets w where w.tenant_id = $1 and w.actif and w.ouvre = 'site')`,
    [tenantId],
  )).rowCount ?? 0) > 0;
  if (!due) return { offert: 0, dernierDuJour: false };
  await client.query(`select pg_advisory_xact_lock(hashtext('credit-offert-chat'))`);
  const pris = await client.query<{ rang: number }>(
    `with jour as (
       select count(*)::int as n from credits_offerts
        where phone_number_id like 'chat:%' and offert_le >= date_trunc('day', now(), 'Europe/Paris')
     )
     insert into credits_offerts (tenant_id, phone_number_id, montant_micro_eur)
     select $1, $2, $3 from jour where jour.n < $4
     on conflict do nothing
     returning (select n + 1 from jour) as rang`,
    [tenantId, `chat:${tenantId}`, montant, parJour],
  );
  const rang = pris.rows[0]?.rang;
  if (rang === undefined) return { offert: 0, dernierDuJour: false };
  await bouger(client, tenantId, montant, 'offert', { note: NOTE_CREDIT_OFFERT_CHAT });
  return { offert: montant, dernierDuJour: rang >= parJour };
}

/**
 * LE COMPLÉMENT DU CRÉDIT OFFERT AU PASSAGE EN BUSINESS (spec du 2026-10-27) : un espace qui a déjà reçu l'offre du premier
 * numéro (le 1 €, ou 0 pour un espace marqué par la reprise de 0191) reçoit la différence jusqu'au montant du Business, une
 * fois par espace, quand Julien pose le Business dans /ops. Sans offre encore (aucun numéro), rien : le montant du
 * Business viendra au premier numéro, l'espace étant alors en Business. Rend le montant crédité, 0 si rien.
 *
 * 🔴 LE COMPLÉMENT D'ABORD, LE CRÉDIT ENSUITE, ET SEULEMENT S'IL A PRIS. `complement_business_le` nul est la borne :
 * la mise à jour la pose, et deux appels simultanés se sérialisent sur la ligne (le second relit la date posée et ne met
 * rien à jour). Un complément nul (l'espace a déjà reçu le montant du Business) est noté sans rien créditer.
 */
export async function completerAuPassageBusiness(client: PoolClient, tenantId: string, cibleMicroEur: number): Promise<number> {
  const cible = Math.max(0, Math.round(cibleMicroEur));
  // Éteint (0) : rien n'est marqué, le complément reste dû le jour où on le rallume.
  if (cible === 0) return 0;
  const r = await client.query<{ complement: string }>(
    `update credits_offerts
        set complement_business_micro_eur = greatest(0, $2::bigint - montant_micro_eur), complement_business_le = now()
      where tenant_id = $1 and complement_business_le is null and ${SANS_AGENCE_SQL}
      returning complement_business_micro_eur as complement`,
    [tenantId, cible],
  );
  const complement = Number(r.rows[0]?.complement ?? 0);
  if (complement > 0) await bouger(client, tenantId, complement, 'offert', { note: NOTE_COMPLEMENT_BUSINESS });
  return complement;
}

/**
 * Le crédit d'un achat Stripe, écrit DANS la transaction du webhook, juste après la ligne de paiement qui le rend
 * idempotent (`PgStripeStore.crediterPaiement`). Rend le solde après opération.
 * `stripeSessionId` rattache le mouvement à son paiement (migration 0193) : c'est ce lien, et jamais la note, que lit
 * l'historique pour offrir la facture.
 */
export async function crediterAchat(
  client: PoolClient, tenantId: string, montantMicroEur: number, note: string, stripeSessionId: string,
): Promise<number> {
  const montant = Math.max(0, Math.round(montantMicroEur));
  return (await bouger(client, tenantId, montant, 'achat', { note, stripeSessionId })).solde;
}

/**
 * Le budget d'un marchand (0373) baisse de ce qu'il vient de consommer, dans la même instruction que le solde de son agence ;
 * rien ailleurs. ⚠️ `count(*) from solde` n'est là que pour l'ORDRE des verrous : le solde de l'agence d'abord, la ligne du
 * marchand ensuite, dans toutes les instructions, sinon deux débits simultanés pourraient se croiser.
 */
const BUDGET_DU_MARCHAND_SQL = `budget as (
         update tenants t set ia_agence_reste_micro_eur = t.ia_agence_reste_micro_eur + $2::bigint
           from drapeau d
          where t.id = $1::uuid and d.payeur <> $1::uuid and t.ia_agence = 'budget' and (select count(*) from solde) >= 0
       )`;

/**
 * Le solde et le journal, en une instruction. Rend le solde après opération, et si le mouvement était illimité.
 *
 * 🔴 UN DÉBIT D'UNE ENTREPRISE EST ILLIMITÉ (décision de Julien du 2026-11-02, migration 0268) : il s'écrit au journal,
 * marqué, pour la facture du mois, et le solde ne bouge pas. Décidé ICI, dans la même instruction, sur la seule
 * définition de l'offre (`offre_de_l_espace`) : aucun appelant n'a à le savoir. Un crédit (achat, recharge, offre)
 * touche toujours le solde, même en Entreprise : un espace qui en sort le retrouve.
 *
 * 🔴 L'IA D'UN MARCHAND SE DÉBITE CHEZ SON AGENCE (0373) : `payeur_ia` dit quel solde baisse, la ligne du journal reste au
 * marchand avec son payeur, et son budget baisse d'autant. Décidé ICI aussi : aucun appelant n'a à le savoir. Rend le solde
 * du PAYEUR, jamais à montrer au marchand.
 */
async function bouger(
  q: Pool | PoolClient, tenantId: string, delta: number, raison: RaisonMouvement,
  extra: { sessionId?: string; note?: string; stripeSessionId?: string },
): Promise<{ solde: number; illimite: boolean; payeur: string }> {
  const res = await q.query<{ solde_micro_eur: string; illimite: boolean; payeur: string }>(
    `with drapeau as (
       select p.payeur, ($2::bigint < 0 and offre_de_l_espace(p.payeur) = 'entreprise') as illimite
         from (select case when $2::bigint < 0 then payeur_ia($1::uuid) else $1::uuid end as payeur) p
     ),
     solde as (
       insert into agent_credits (tenant_id, solde_micro_eur, updated_at)
       select payeur, $2::bigint, now() from drapeau where not illimite
       on conflict (tenant_id) do update
         set solde_micro_eur = agent_credits.solde_micro_eur + excluded.solde_micro_eur,
             updated_at = now()
       returning solde_micro_eur
     ),
     ${BUDGET_DU_MARCHAND_SQL},
     trace as (
       insert into agent_credit_mouvements (tenant_id, delta_micro_eur, raison, session_id, note, stripe_session_id, illimite, payeur_tenant_id)
       select $1::uuid, $2::bigint, $3, $4::uuid, $5, $6, illimite, nullif(payeur, $1::uuid) from drapeau
       returning 1
     )
     select coalesce((select solde_micro_eur from solde),
                     (select solde_micro_eur from agent_credits where tenant_id = (select payeur from drapeau)), 0) as solde_micro_eur,
            (select illimite from drapeau) as illimite, (select payeur from drapeau) as payeur`,
    [tenantId, delta, raison, extra.sessionId ?? null, extra.note ?? null, extra.stripeSessionId ?? null],
  );
  return { solde: Number(res.rows[0]?.solde_micro_eur ?? 0), illimite: res.rows[0]?.illimite === true, payeur: res.rows[0]?.payeur ?? tenantId };
}

/**
 * Le mois qu'une AGENCE paie sur son crédit (0389) : son solde baisse, une ligne au journal, sans passer par `bouger`. Un forfait n'est pas
 * de l'IA : une agence en Entreprise, dont l'IA est illimitée, le paie quand même. 🔴 L'appelant tient le verrou du solde et l'a lu : jamais
 * sous zéro, et un solde qui aurait baissé quand même annule sa transaction.
 */
export async function debiterForfait(client: PoolClient, tenantId: string, montantMicroEur: number, note: string): Promise<void> {
  if (montantMicroEur === 0) return;
  const r = await client.query(
    `with solde as (update agent_credits set solde_micro_eur = solde_micro_eur - $2::bigint, updated_at = now() where tenant_id = $1 and solde_micro_eur >= $2::bigint returning 1)
     insert into agent_credit_mouvements (tenant_id, delta_micro_eur, raison, note) select $1::uuid, -$2::bigint, 'forfait', $3::text from solde`,
    [tenantId, montantMicroEur, note],
  );
  if (r.rowCount !== 1) throw new Error(`forfait: crédit insuffisant pour ${tenantId}`);
}
