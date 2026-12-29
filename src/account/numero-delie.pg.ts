import type { Pool } from 'pg';
import { enTransaction } from '../db/transaction';
import type { MotifBlocage } from '../meta/numero-delie';
import { SOLDE_REPRISE_CREDIT_MICRO_EUR } from '../../web/lib/partage/credit-whatsapp';

/**
 * Le solde à partir duquel une campagne en pause `credit_whatsapp_epuise` repart : un euro, partagé avec la console
 * (`web/lib/partage/credit-whatsapp.ts`). Un simple « solde positif » relançait, au balayage horaire, une campagne
 * arrêtée sur un reste qui ne couvre plus un message (la garde exige `solde - prix >= 0`) : elle repartait, se remettait
 * en pause, et un scénario qui ouvre par un e-mail le refaisait à un contact de plus à chaque heure.
 */
export { SOLDE_REPRISE_CREDIT_MICRO_EUR };

/**
 * Délier et relier le numéro d'un espace. Délier ne supprime rien et ne demande rien à Meta (numéro, compte et
 * jeton chiffré restent) : c'est ce qui permet de relier d'un clic.
 * Tous les numéros de l'espace, pas seulement le premier : une campagne visant un autre numéro partirait sinon
 * d'un espace que l'administrateur croit éteint.
 */
export interface ResultatDelier {
  /** Instant de la déliaison (ISO). Celui qu'on vient de poser, ou celui d'avant si le numéro l'était déjà. */
  delieLe: string;
  /** Campagnes passées en pause `numero_delie` par ce geste. */
  campagnesEnPause: number;
}

export interface ResultatRelier {
  /** Campagnes repassées `running` : le balayage des campagnes gelées les relance dans la minute. */
  campagnesReprises: number;
  /** Campagnes repassées `scheduled` : elles partiront à leur heure, ou dans la minute si elle est passée. */
  campagnesReprogrammees: number;
}

/** Ce que la coupure d'une coexistence a marqué (`couperCoexistence`) : de quoi prévenir, une fois par coupure. */
export interface CoupureMarquee {
  phoneNumberId: string;
  /** Le numéro affiché (`display_phone_number`), `''` s'il est inconnu. */
  numero: string;
  /** L'instant de la coupure : celui de la PREMIÈRE livraison, gardé aux suivantes, donc une occasion stable. */
  coupeeLe: Date;
  /** Campagnes passées en pause `numero_delie` par cette livraison. */
  campagnesEnPause: number;
}

/** La pause `numero_delie` des campagnes WhatsApp d'un espace, partagée par « Délier » et la coupure d'une coexistence. */
const PAUSER_CAMPAGNES_WHATSAPP = `update campaigns c set status = 'paused', pause_reason = 'numero_delie', paused_until = null
  where c.tenant_id = $1 and c.status in ('running', 'scheduled')
    and (c.channel = 'whatsapp'
         or exists (select 1 from campaign_etages e where e.campaign_id = c.id and e.canal = 'whatsapp'))`;

/** La levée des pauses `numero_delie` d'un espace, partagée par « Relier » et la fin d'une coupure (voir `relier`). */
const REPRENDRE_CAMPAGNES_DELIEES = `update campaigns c
    set status = case when c.scheduled_at is not null then 'scheduled' else 'running' end,
        pause_reason = null, paused_until = null
  where c.tenant_id = $1 and c.status = 'paused' and c.pause_reason = 'numero_delie'
  returning (c.scheduled_at is not null) as programmee`;

export class PgNumeroDelieStore {
  constructor(private readonly pool: Pool) {}

  /**
   * Délie les numéros de l'espace et met en pause ses campagnes WhatsApp en cours ou programmées, dans une
   * transaction. `null` = l'espace n'a aucun numéro.
   *
   * Une campagne est « WhatsApp » dès qu'un de ses étages l'est, repli compris.
   * `paused_until` à nul : le balayage de reprise (`reprendreCampagnesDues`) ne reprend que les pauses datées.
   * `scheduled_at` n'est pas touché : il dira, à « Relier », qu'une campagne était programmée.
   * Rejouable : un second « Délier » garde la date du premier.
   */
  async delier(tenantId: string): Promise<ResultatDelier | null> {
    return enTransaction(this.pool, async (client) => {
      const n = await client.query<{ delie_le: Date }>(
        `update phone_numbers set delie_le = coalesce(delie_le, now()) where tenant_id = $1 returning delie_le`,
        [tenantId],
      );
      const premier = n.rows[0];
      if (!premier) return null;
      const c = await client.query(PAUSER_CAMPAGNES_WHATSAPP, [tenantId]);
      return { delieLe: premier.delie_le.toISOString(), campagnesEnPause: c.rowCount ?? 0 };
    });
  }

  /**
   * Relie les numéros de l'espace et lève les pauses `numero_delie`, dans une transaction. `null` = aucun numéro.
   *
   * Aucun enfilement ici : une campagne repassée `running` sans verrou d'exécution est relancée à la minute par le
   * balayage des campagnes gelées (`listCampagnesGelees`), un second chemin de relance serait à tenir aligné.
   * `scheduled_at` non nul = la campagne était programmée : elle redevient `scheduled` et part à son heure. Seules
   * les pauses `numero_delie` sont levées : celles d'un opérateur ou de qualité restent une décision humaine.
   */
  async relier(tenantId: string): Promise<ResultatRelier | null | 'coexistence_coupee'> {
    return enTransaction(this.pool, async (client) => {
      // 🔴 Une coexistence coupée par Meta ne se relie pas d'un clic : chez Meta, le numéro n'est plus à nous, et le relier
      // ici ferait partir des envois que Meta refuse. Seule une nouvelle coexistence lève la coupure (`leverCoupure`).
      // Lu sous verrou, comme le numéro que l'instruction suivante écrit : une coupure qui arrive pendant « Relier » attend.
      const coupe = await client.query(
        `select 1 from phone_numbers where tenant_id = $1 and coexistence and coexistence_coupee_le is not null for update`,
        [tenantId],
      );
      if ((coupe.rowCount ?? 0) > 0) return 'coexistence_coupee';
      const n = await client.query(`update phone_numbers set delie_le = null where tenant_id = $1`, [tenantId]);
      if ((n.rowCount ?? 0) === 0) return null;
      const c = await client.query<{ programmee: boolean }>(REPRENDRE_CAMPAGNES_DELIEES, [tenantId]);
      const reprogrammees = c.rows.filter((r) => r.programmee).length;
      return { campagnesReprises: c.rows.length - reprogrammees, campagnesReprogrammees: reprogrammees };
    });
  }

  /**
   * META A COUPÉ LA COEXISTENCE DE L'ESPACE (`account_update`, `src/webhooks/coupures-coexistence.ts`) : son numéro relié
   * en coexistence est délié et marqué coupé, et ses campagnes WhatsApp passent en pause `numero_delie`, dans une
   * transaction. Rien ne part plus (la garde des envois lit `delie_le`), et « Relier » refuse (`relier`). `null` = aucun
   * numéro en coexistence dans l'espace : la coupure ne le concerne pas, rien n'est écrit.
   * Rejouable : une livraison suivante garde les deux dates de la première (`coalesce`), donc la même occasion d'e-mail, et la première raison donnée.
   * 🔴 `tenant_id = $1` : l'espace vient du compte WhatsApp du webhook, jamais d'un numéro d'un autre espace.
   */
  async couperCoexistence(tenantId: string, raison: string | null): Promise<CoupureMarquee | null> {
    return enTransaction(this.pool, async (client) => {
      const n = await client.query<{ id: string; display_phone_number: string | null; coexistence_coupee_le: Date }>(
        `update phone_numbers
            set coexistence_coupee_le = coalesce(coexistence_coupee_le, now()), delie_le = coalesce(delie_le, now()),
                coexistence_coupure_raison = case when coexistence_coupee_le is null then $2 else coalesce(coexistence_coupure_raison, $2) end
          where tenant_id = $1 and coexistence
          returning id, display_phone_number, coexistence_coupee_le`,
        [tenantId, raison?.slice(0, 60) ?? null],
      );
      const premier = n.rows[0];
      if (!premier) return null;
      const c = await client.query(PAUSER_CAMPAGNES_WHATSAPP, [tenantId]);
      return {
        phoneNumberId: premier.id,
        numero: premier.display_phone_number ?? '',
        coupeeLe: premier.coexistence_coupee_le,
        campagnesEnPause: c.rowCount ?? 0,
      };
    });
  }

  /**
   * LA COUPURE SE LÈVE : l'espace a refait la coexistence (`connecterNumero`), ou Meta annonce la reconnexion du compte.
   * Le numéro est relié de nouveau et ses pauses `numero_delie` levées, comme « Relier », dans une transaction. `false` =
   * rien n'était coupé : rien n'est écrit, et un numéro délié à la main le reste.
   */
  async leverCoupure(tenantId: string): Promise<boolean> {
    return enTransaction(this.pool, async (client) => {
      const n = await client.query(
        `update phone_numbers set coexistence_coupee_le = null, coexistence_coupure_raison = null, delie_le = null
          where tenant_id = $1 and coexistence_coupee_le is not null`,
        [tenantId],
      );
      if ((n.rowCount ?? 0) === 0) return false;
      await client.query(REPRENDRE_CAMPAGNES_DELIEES, [tenantId]);
      return true;
    });
  }

  /**
   * Met une campagne en pause `numero_delie`, depuis un run qui a buté sur la garde des envois. `true` = pause
   * écrite ; `false` = numéro relié en base ou campagne arrêtée.
   *
   * Une seule instruction conditionnelle : lire puis écrire laisserait un « Relier » intercalé poser une pause que
   * plus rien ne lève, et écraserait la pause d'un opérateur.
   * `for share` sur le numéro, cohérent avec `relier` et `delier` qui écrivent le numéro avant les campagnes : l'un
   * attend l'autre, et le perdant voit l'état à jour. Aucun interblocage (aucune ligne de `campaigns` tenue).
   * 🔴 `tenant_id = $2` sur les deux tables : un numéro d'un espace ne décide jamais pour un autre.
   */
  async pauserCampagne(campaignId: string, tenantId: string, phoneNumberId: string, motif: MotifBlocage): Promise<boolean> {
    if (motif !== 'numero_delie') {
      // La suspension (lot 4) ne se relit pas en SQL (elle se calcule sur des dates), le gel non plus (il se calcule de
      // l'offre du compte, 0397) : la pause est écrite sur la foi de la garde, et une pause devenue fausse (paiement ou
      // formule revenue dans la fenêtre du cache) est levée par le balayage des abonnements, toutes les 15 minutes, ou par
      // le paiement lui-même. Toujours sur une campagne qui tourne encore.
      const res = await this.pool.query(
        `update campaigns c set status = 'paused', pause_reason = $3, paused_until = null
          where c.id = $1 and c.tenant_id = $2 and c.status in ('running', 'scheduled')`,
        [campaignId, tenantId, motif],
      );
      return (res.rowCount ?? 0) > 0;
    }
    const res = await this.pool.query(
      `update campaigns c set status = 'paused', pause_reason = 'numero_delie', paused_until = null
        where c.id = $1 and c.tenant_id = $2 and c.status in ('running', 'scheduled')
          and exists (select 1 from phone_numbers p
                       where p.id = $3 and p.tenant_id = $2 and p.delie_le is not null
                       for share)`,
      [campaignId, tenantId, phoneNumberId],
    );
    return (res.rowCount ?? 0) > 0;
  }

  /**
   * Met une campagne en pause sur un refus du Crédit WhatsApp (migration 0264), depuis un run. `true` = pause écrite.
   *
   * 🔴 `credit_whatsapp_epuise` ne s'écrit que si le solde refuse ENCORE le message (nul ou négatif, ou sous son prix), dans la même
   * instruction : un crédit arrivé entre le refus et l'écriture lève les pauses de l'espace AVANT qu'elle n'existe, et
   * une pause écrite après lui ne serait plus levée par personne. `for share` sur la ligne du solde, que le crédit écrit :
   * l'un attend l'autre. `ligne_credit_inactive` s'écrit sur la foi du refus (l'option revient rarement entre les deux).
   * Toujours sur une campagne qui tourne encore, scopée espace : une pause d'opérateur garde sa raison.
   */
  async pauserCampagneCredit(campaignId: string, tenantId: string, motif: 'credit_whatsapp_epuise' | 'ligne_credit_inactive', prixMicroEur: number): Promise<boolean> {
    if (motif === 'ligne_credit_inactive') {
      const res = await this.pool.query(
        `update campaigns c set status = 'paused', pause_reason = 'ligne_credit_inactive', paused_until = null
          where c.id = $1 and c.tenant_id = $2 and c.status in ('running', 'scheduled')`,
        [campaignId, tenantId],
      );
      return (res.rowCount ?? 0) > 0;
    }
    const res = await this.pool.query(
      `update campaigns c set status = 'paused', pause_reason = 'credit_whatsapp_epuise', paused_until = null
        where c.id = $1 and c.tenant_id = $2 and c.status in ('running', 'scheduled')
          and coalesce((select w.solde_micro_eur from credits_whatsapp w where w.tenant_id = $2 for share), 0) < greatest($3::bigint, 1)`,
      [campaignId, tenantId, prixMicroEur],
    );
    return (res.rowCount ?? 0) > 0;
  }

  /**
   * Lève les pauses `numero_suspendu` de l'espace (lot 4) : son abonnement est payé de nouveau. Même reprise que
   * `relier` (une campagne programmée redevient `scheduled`, les autres `running`, relancées par le balayage des
   * campagnes gelées) ; seules ces pauses-là sont levées. Rend le nombre de campagnes reprises.
   */
  async leverPausesSuspension(tenantId: string): Promise<number> {
    return this.leverPausesDe(tenantId, 'numero_suspendu');
  }

  /**
   * Lève les pauses `numero_gele` de l'espace (comptes, 0397) : la formule de son compte couvre de nouveau son numéro.
   * Même reprise que pour une suspension, et sans regarder les autres blocages, comme elle : si le numéro est aussi délié
   * ou suspendu, le run suivant bute sur la garde et repose la pause qui dit vrai.
   */
  async leverPausesGel(tenantId: string): Promise<number> {
    return this.leverPausesDe(tenantId, 'numero_gele');
  }

  private async leverPausesDe(tenantId: string, motif: Exclude<MotifBlocage, 'numero_delie'>): Promise<number> {
    const c = await this.pool.query(
      `update campaigns c
          set status = case when c.scheduled_at is not null then 'scheduled' else 'running' end,
              pause_reason = null, paused_until = null
        where c.tenant_id = $1 and c.status = 'paused' and c.pause_reason = $2`,
      [tenantId, motif],
    );
    return c.rowCount ?? 0;
  }

  /**
   * Lève les pauses `credit_whatsapp_epuise` de l'espace (plan du Crédit WhatsApp, tâche 11), après un crédit, le passage
   * en Entreprise posé dans `/ops`, ou au balayage horaire de secours. Même reprise que `leverPausesSuspension` : une
   * campagne programmée redevient `scheduled` (son heure est passée, le balayage la fait partir aussitôt), les autres
   * `running`, relancées par le balayage des campagnes gelées. Rend le nombre de campagnes reprises.
   *
   * 🔴 Deux conditions dans la MÊME instruction, pour qu'une reprise ne reparte pas aussitôt en pause ou dans le vide : le
   * solde atteint `SOLDE_REPRISE_CREDIT_MICRO_EUR` (ou l'espace est une Entreprise, illimitée, lue par la seule définition
   * de l'offre : décision du 2026-11-02), et l'espace a encore un numéro relié (une campagne dont le numéro a été libéré ne
   * repart jamais : la libération change d'ailleurs sa pause en `numero_delie`). `ligne_credit_inactive` n'est pas levée
   * ici : un crédit n'y change rien.
   */
  async leverPausesCreditWhatsapp(tenantId: string): Promise<number> {
    const c = await this.pool.query(
      `update campaigns c
          set status = case when c.scheduled_at is not null then 'scheduled' else 'running' end,
              pause_reason = null, paused_until = null
        where c.tenant_id = $1 and c.status = 'paused' and c.pause_reason = 'credit_whatsapp_epuise'
          and (coalesce((select w.solde_micro_eur from credits_whatsapp w where w.tenant_id = $1), 0) >= $2
               or offre_de_l_espace($1::uuid) = 'entreprise')
          and exists (select 1 from phone_numbers p where p.tenant_id = $1 and p.delie_le is null)`,
      [tenantId, SOLDE_REPRISE_CREDIT_MICRO_EUR],
    );
    return c.rowCount ?? 0;
  }

  /**
   * Lève les pauses `ligne_credit_inactive` de l'espace (relecture du lot 4a, jaune 6 : rien ne les levait, alors que
   * `messageDePause` promet la reprise), quand ce qui les causait a pu changer : une option prise ou reprise, des places en
   * plus, une ligne posée dans `/ops`. Même reprise que `leverPausesCreditWhatsapp`. 🔴 Seulement si l'espace a une ligne en
   * cours ET active, et un numéro relié, dans la MÊME instruction : sinon la campagne repartirait dans le vide. Une
   * campagne dont le numéro reste hors des places y retourne au premier envoi : la garde le refuse toujours, la levée ne
   * coûte qu'un envoi refusé, jamais un message parti sans place. Rend le nombre de campagnes reprises.
   */
  async leverPausesLigneCredit(tenantId: string): Promise<number> {
    const c = await this.pool.query(
      `update campaigns c
          set status = case when c.scheduled_at is not null then 'scheduled' else 'running' end,
              pause_reason = null, paused_until = null
        where c.tenant_id = $1 and c.status = 'paused' and c.pause_reason = 'ligne_credit_inactive'
          and exists (select 1 from lignes_credit_whatsapp l where l.tenant_id = $1 and l.retiree_le is null and l.arretee_le is null)
          and exists (select 1 from phone_numbers p where p.tenant_id = $1 and p.delie_le is null)`,
      [tenantId],
    );
    return c.rowCount ?? 0;
  }

  /** Les espaces qui ont une campagne en pause `credit_whatsapp_epuise`, pour le balayage horaire de secours. */
  async espacesEnPauseCredit(): Promise<string[]> {
    const res = await this.pool.query<{ tenant_id: string }>(
      `select distinct tenant_id from campaigns where status = 'paused' and pause_reason = 'credit_whatsapp_epuise'`,
    );
    return res.rows.map((r) => r.tenant_id);
  }

  /**
   * L'espace d'un numéro d'envoi et ses chiffres (lot 4, la lecture de la suspension) : `display_phone_number` porte
   * le « + » et des espaces (« +44 1259 797311 »), le numéro fourni est en chiffres seuls. Inconnu : `null`.
   */
  async telephone(phoneNumberId: string): Promise<{ tenantId: string; chiffres: string } | null> {
    const res = await this.pool.query<{ tenant_id: string; chiffres: string }>(
      `select tenant_id, regexp_replace(coalesce(display_phone_number, ''), '[^0-9]', '', 'g') as chiffres
         from phone_numbers where id = $1`,
      [phoneNumberId],
    );
    const l = res.rows[0];
    return l ? { tenantId: l.tenant_id, chiffres: l.chiffres } : null;
  }

  /**
   * Les espaces qui ont une campagne en pause `numero_suspendu` (lot 4), pour le balayage qui lève celles d'un espace
   * qui n'est plus suspendu. Toute la table, délibérément : c'est le worker qui la demande.
   */
  async espacesEnPauseSuspension(): Promise<string[]> {
    return this.espacesEnPauseDe('numero_suspendu');
  }

  /** Les espaces qui ont une campagne en pause `numero_gele` (comptes, 0397), pour le balayage du dégel (`leverLesPausesDuGel`). */
  async espacesEnPauseGel(): Promise<string[]> {
    return this.espacesEnPauseDe('numero_gele');
  }

  private async espacesEnPauseDe(motif: Exclude<MotifBlocage, 'numero_delie'>): Promise<string[]> {
    const res = await this.pool.query<{ tenant_id: string }>(
      `select distinct tenant_id from campaigns where status = 'paused' and pause_reason = $1`,
      [motif],
    );
    return res.rows.map((r) => r.tenant_id);
  }

  /** Le numéro est-il délié ? Lecture par clé primaire. Numéro inconnu : `false`. */
  async estDelie(phoneNumberId: string): Promise<boolean> {
    const res = await this.pool.query(
      `select 1 from phone_numbers where id = $1 and delie_le is not null`,
      [phoneNumberId],
    );
    return (res.rowCount ?? 0) > 0;
  }

  /** Parmi ces numéros, ceux qui sont déliés : une requête pour toutes les clés d'un webhook, aucune si vide. */
  async numerosDelies(ids: readonly string[]): Promise<ReadonlySet<string>> {
    if (ids.length === 0) return new Set();
    const res = await this.pool.query<{ id: string }>(
      `select id from phone_numbers where id = any($1::text[]) and delie_le is not null`,
      [[...ids]],
    );
    return new Set(res.rows.map((r) => r.id));
  }
}
