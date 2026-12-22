import type { Pool } from 'pg';
import type { PgContactStore } from '../crm/contact-store.pg';
import { estDemandeArret } from '../crm/consentement';
import { ecritureDuConsentement } from '../crm/transition-consentement';
import { enTransaction } from '../db/transaction';
import {
  choisirFils, lireMorceau, lireNoms, placesPourImport,
  type ChampHistorique, type MediaLu, type MessageLu, type MorceauRecu, type ResumeFil,
} from './lecture';

/** Ce que l'import a fait, en nombres : gardé dans la demande, et dit à l'exploitation. */
export interface BilanHistorique {
  conversations: number;
  messages: number;
  /** Conversations plus vieilles que la conservation de l'offre. */
  horsPeriode: number;
  /** Conversations laissées faute de place dans la limite de contacts. */
  horsPlace: number;
  /** Personnes qui cachent leur numéro. */
  sansNumero: number;
}

export interface DepsHistoriqueStore {
  contacts: Pick<PgContactStore, 'placesContacts' | 'upsertManyByPhone'>;
  /** La conservation des conversations de l'espace, en jours ; 0 : jamais purgées (`PgInboxStore.conservationJours`). */
  conservationJours(tenantId: string): Promise<number>;
}

/** Le client a refusé, sur son téléphone, de partager ses conversations (webhook `history`). */
const CODE_REFUS_DU_CLIENT = '2593109';

/** Les fiches et conversations écrites par transaction : courte, elle ne retarde pas les vrais messages. */
const FILS_PAR_LOT = 500;
const MESSAGES_PAR_LOT = 500;

/**
 * Un JSON que Postgres accepte : `jsonb` refuse le caractère nul et une moitié d'emoji. Un seul dans une conversation
 * ferait échouer tout le morceau, que Meta renverrait en vain pendant sept jours.
 */
function jsonPourPostgres(v: unknown): string {
  return JSON.stringify(v).replace(/(?<!\\)((?:\\\\)*)\\u(?:0000|d[89a-f][0-9a-f]{2})/gi, '$1\ufffd');
}

const e164 = (waId: string): string => `+${waId}`;
const parLots = <T>(liste: readonly T[], taille: number): T[][] =>
  Array.from({ length: Math.ceil(liste.length / taille) }, (_, i) => liste.slice(i * taille, (i + 1) * taille));

interface Tri {
  fils: ResumeFil[];
  noms: Map<string, string>;
  medias: Map<string, MediaLu>;
  sansNumero: number;
}

/**
 * L'historique WhatsApp en base (migration 0365) : le tampon où le receveur range les morceaux de Meta, puis l'écriture
 * des conversations choisies. 🔴 `messages_repris` est une table À PART : ni l'agent IA, ni l'analyse, ni les statistiques,
 * ni un tiers ne la lisent (`tests/historique-whatsapp-inventaire.test.ts`). Aucun événement ne part d'ici.
 */
export class PgHistoriqueWhatsAppStore {
  constructor(private readonly pool: Pool, private readonly deps: DepsHistoriqueStore) {}

  /**
   * Note un numéro qui vient de se connecter en coexistence. Une connexion neuve redonne 24 heures chez Meta : une demande
   * restée sans import (refusée, échouée, expirée, en attente) ou celle d'un espace que ce numéro a quitté repart de zéro.
   * Un import en cours ou fini n'est jamais rouvert.
   */
  async noter(tenantId: string, phoneNumberId: string): Promise<void> {
    await this.pool.query(
      `delete from whatsapp_historiques where phone_number_id = $1 and (etat not in ('demandee', 'ecriture', 'finie') or tenant_id <> $2)`,
      [phoneNumberId, tenantId],
    );
    await this.pool.query(
      'insert into whatsapp_historiques (phone_number_id, tenant_id) values ($1, $2) on conflict (phone_number_id) do nothing',
      [phoneNumberId, tenantId],
    );
  }

  /** Meta ne donne plus rien 24 heures après la connexion : une heure de marge. Rend le nombre de demandes expirées. */
  async expirer(): Promise<number> {
    const r = await this.pool.query(
      `update whatsapp_historiques set etat = 'expiree' where etat = 'attente' and connecte_le < now() - interval '23 hours'`,
    );
    return r.rowCount ?? 0;
  }

  /**
   * Réclame une demande dont l'offre donne droit à l'import, essai compris, et la passe à « demandée » AVANT l'appel à
   * Meta : deux passages ne demandent jamais deux fois. `sauf` : celles déjà vues dans ce passage.
   */
  async reclamerUneDemande(sauf: readonly string[]): Promise<{ phoneNumberId: string; tenantId: string; wabaId: string } | null> {
    const r = await this.pool.query<{ phone_number_id: string; tenant_id: string; waba_id: string }>(
      `update whatsapp_historiques h set etat = 'demandee', demandee_le = now()
         from phone_numbers p
        where p.id = h.phone_number_id and h.etat = 'attente'
          and h.phone_number_id = (
            select x.phone_number_id from whatsapp_historiques x
              join phone_numbers n on n.id = x.phone_number_id and n.tenant_id = x.tenant_id
             where x.etat = 'attente' and x.phone_number_id <> all($1::text[]) and offre_de_l_espace(x.tenant_id) <> 'base'
             order by x.connecte_le limit 1 for update of x skip locked)
       returning h.phone_number_id, h.tenant_id, p.waba_id`,
      [sauf],
    );
    const l = r.rows[0];
    return l === undefined ? null : { phoneNumberId: l.phone_number_id, tenantId: l.tenant_id, wabaId: l.waba_id };
  }

  /** Rend une demande réclamée pour laquelle rien n'a été envoyé à Meta. */
  async relacher(phoneNumberId: string): Promise<void> {
    await this.pool.query(
      `update whatsapp_historiques set etat = 'attente', demandee_le = null where phone_number_id = $1 and etat = 'demandee'`,
      [phoneNumberId],
    );
  }

  async clore(phoneNumberId: string, etat: 'refusee' | 'echouee', code: string | null): Promise<void> {
    await this.pool.query(
      `with vide as (delete from whatsapp_historique_recus where phone_number_id = $1)
       update whatsapp_historiques set etat = $2, code_erreur = $3, bail_jusqu_a = null where phone_number_id = $1`,
      [phoneNumberId, etat, code],
    );
  }

  /**
   * Clôt ce qui n'aboutira pas, tampon vidé : le client a refusé le partage, Meta n'a rien envoyé en 48 heures, ou
   * l'écriture échoue encore trois jours après le dernier morceau. Un autre code d'erreur de Meta ne clôt rien : il est gardé
   * pour l'exploitation, et ce qui est arrivé s'écrit.
   */
  async abandonner(): Promise<Array<{ phoneNumberId: string; tenantId: string; etat: 'refusee' | 'echouee'; code: string | null }>> {
    const r = await this.pool.query<{ phone_number_id: string; tenant_id: string; etat: 'refusee' | 'echouee'; code_erreur: string | null }>(
      `with closes as (
         update whatsapp_historiques
            set etat = case when code_erreur = $1 then 'refusee' else 'echouee' end, bail_jusqu_a = null
          where (etat = 'demandee' and code_erreur = $1)
             or (etat = 'demandee' and dernier_morceau_le is null and demandee_le < now() - interval '48 hours')
             or (etat = 'ecriture' and bail_jusqu_a < now() and greatest(demandee_le, dernier_morceau_le) < now() - interval '72 hours')
         returning phone_number_id, tenant_id, etat, code_erreur
       ), vide as (delete from whatsapp_historique_recus t using closes c where t.phone_number_id = c.phone_number_id)
       select * from closes`,
      [CODE_REFUS_DU_CLIENT],
    );
    return r.rows.map((l) => ({ phoneNumberId: l.phone_number_id, tenantId: l.tenant_id, etat: l.etat, code: l.code_erreur }));
  }

  /**
   * Réclame un import à écrire, sous un bail de quinze minutes : Meta a annoncé 100 % et se tait depuis dix minutes (les
   * médias arrivent après les textes), ou se tait depuis six heures. Un bail échu (worker arrêté) se reprend.
   */
  async reclamerUneEcriture(): Promise<{ phoneNumberId: string; tenantId: string } | null> {
    const r = await this.pool.query<{ phone_number_id: string; tenant_id: string }>(
      `update whatsapp_historiques set etat = 'ecriture', bail_jusqu_a = now() + interval '15 minutes'
        where phone_number_id = (
          select x.phone_number_id from whatsapp_historiques x
           where (x.etat = 'demandee' and x.code_erreur is distinct from $1
                  and x.dernier_morceau_le < now() - case when x.progression = 100 then interval '10 minutes' else interval '6 hours' end)
              or (x.etat = 'ecriture' and x.bail_jusqu_a < now())
           order by x.demandee_le limit 1 for update skip locked)
       returning phone_number_id, tenant_id`,
      [CODE_REFUS_DU_CLIENT],
    );
    const l = r.rows[0];
    return l === undefined ? null : { phoneNumberId: l.phone_number_id, tenantId: l.tenant_id };
  }

  /**
   * Range un morceau si ce numéro attend son historique, et rend `false` sinon : le carnet d'adresses continue d'arriver à
   * chaque contact modifié sur le téléphone, longtemps après l'import. Une seule instruction : le morceau et la date qui
   * décide de la fin de l'import ne se séparent pas.
   */
  async ranger(m: MorceauRecu): Promise<boolean> {
    const lu = m.champ === 'history' ? lireMorceau(m.valeur) : null;
    const conversations = lu !== null && (lu.refus === null || lu.fils.length > 0 || lu.medias.length > 0);
    const res = await this.pool.query(
      `with h as (
         update whatsapp_historiques
            -- Ni le carnet, ni une erreur seule : l'écriture attend le silence des CONVERSATIONS.
            set dernier_morceau_le = case when $6::boolean then now() else dernier_morceau_le end, progression = greatest(progression, $4::smallint),
                code_erreur = coalesce($5, code_erreur)
          where phone_number_id = $1 and etat = 'demandee'
         returning phone_number_id
       )
       insert into whatsapp_historique_recus (phone_number_id, champ, valeur)
       select phone_number_id, $2, $3::jsonb from h`,
      [m.phoneNumberId, m.champ, jsonPourPostgres(m.valeur), lu?.progression ?? null, lu?.refus?.toString() ?? null, conversations],
    );
    return (res.rowCount ?? 0) > 0;
  }

  /**
   * Écrit les conversations du tampon, puis le vide. Rejouable : une panne à n'importe quelle étape se reprend du début et
   * donne le même état (les fiches déjà créées sont « connues », donc choisies à nouveau sans prendre de place).
   * 🔴 L'espace est celui de la demande ET du numéro : un numéro passé ailleurs entre-temps n'écrit rien.
   */
  async finaliser(phoneNumberId: string): Promise<BilanHistorique> {
    const demande = await this.pool.query<{ tenant_id: string }>(
      `select h.tenant_id from whatsapp_historiques h
         join phone_numbers p on p.id = h.phone_number_id and p.tenant_id = h.tenant_id
        where h.phone_number_id = $1`,
      [phoneNumberId],
    );
    const tenantId = demande.rows[0]?.tenant_id;
    if (tenantId === undefined) throw new Error(`historique WhatsApp : demande introuvable pour le numéro ${phoneNumberId}`);

    const tri = await this.trier(phoneNumberId);
    const { limite, comptees, presents } = await this.deps.contacts.placesContacts(tenantId, tri.fils.map((f) => e164(f.waId)));
    const connus = new Set([...presents].map((tel) => tel.slice(1)));
    const jours = await this.deps.conservationJours(tenantId);
    const depuis = jours > 0 ? new Date(Date.now() - jours * 86_400_000) : null;
    const dansLaPeriode = choisirFils(tri.fils, { depuis, places: null, connus });
    const choisis = choisirFils(tri.fils, { depuis, places: placesPourImport(limite, comptees), connus });

    const conversations = new Map<string, string>();
    for (const lot of parLots(choisis, FILS_PAR_LOT)) {
      for (const [waId, id] of await this.ecrireFils(tenantId, lot, connus, tri.noms)) conversations.set(waId, id);
    }
    await this.ecrireMessages(phoneNumberId, conversations, tri.medias);

    const compte = await this.pool.query<{ n: number }>(
      `select count(*)::int as n from messages_repris r join conversations c on c.id = r.conversation_id
        where c.tenant_id = $1 and r.conversation_id = any($2::uuid[])`,
      [tenantId, [...conversations.values()]],
    );
    const bilan: BilanHistorique = {
      conversations: choisis.length,
      messages: compte.rows[0]?.n ?? 0,
      horsPeriode: tri.fils.length - dansLaPeriode.length,
      horsPlace: dansLaPeriode.length - choisis.length,
      sansNumero: tri.sansNumero,
    };
    await this.pool.query(
      `with vide as (delete from whatsapp_historique_recus where phone_number_id = $1)
       update whatsapp_historiques set etat = 'finie', finie_le = now(), bail_jusqu_a = null, bilan = $2::jsonb
        where phone_number_id = $1`,
      [phoneNumberId, JSON.stringify(bilan)],
    );
    return bilan;
  }

  /** Le tampon, ligne à ligne : un morceau peut peser 3 Mo, et un numéro actif en envoie des centaines. */
  private async *morceaux(phoneNumberId: string): AsyncGenerator<{ champ: ChampHistorique; valeur: unknown }> {
    for (let apres = '0'; ;) {
      const r = await this.pool.query<{ id: string; champ: ChampHistorique; valeur: unknown }>(
        'select id, champ, valeur from whatsapp_historique_recus where phone_number_id = $1 and id > $2 order by id limit 1',
        [phoneNumberId, apres],
      );
      const ligne = r.rows[0];
      if (ligne === undefined) return;
      apres = ligne.id;
      yield ligne;
    }
  }

  /** Première lecture : de quoi choisir les conversations, sans garder leurs messages. */
  private async trier(phoneNumberId: string): Promise<Tri> {
    const noms = new Map<string, string>();
    const medias = new Map<string, MediaLu>();
    const caches = new Set<string>();
    const vus = new Map<string, { dernier: MessageLu; recu: MessageLu | null }>();
    for await (const { champ, valeur } of this.morceaux(phoneNumberId)) {
      if (champ === 'smb_app_state_sync') {
        for (const [numero, nom] of lireNoms(valeur)) noms.set(numero, nom);
        continue;
      }
      const lu = lireMorceau(valeur);
      for (const m of lu.medias) medias.set(m.id, m);
      for (const id of lu.sansNumero) caches.add(id);
      for (const f of lu.fils) {
        const vu = vus.get(f.waId) ?? { dernier: f.messages[0]!, recu: null };
        for (const m of f.messages) {
          if (m.envoyeLe > vu.dernier.envoyeLe) vu.dernier = m;
          if (m.direction === 'in' && (vu.recu === null || m.envoyeLe > vu.recu.envoyeLe)) vu.recu = m;
        }
        vus.set(f.waId, vu);
      }
    }
    const fils = [...vus].map(([waId, { dernier, recu }]): ResumeFil => ({
      waId, dernierLe: dernier.envoyeLe, apercu: medias.get(dernier.id)?.corps ?? dernier.corps, dernierRecu: recu?.corps ?? null,
    }));
    return { fils, noms, medias, sansNumero: caches.size };
  }

  /**
   * Les fiches et les conversations d'un lot, en une transaction courte. Une fiche connue n'est pas touchée : ni son nom,
   * ni son consentement. Une conversation déjà ouverte non plus. Une conversation créée ici naît discrète : sa vraie date,
   * et aucun sens de dernier message, donc hors de « À traiter ».
   */
  private async ecrireFils(
    tenantId: string, lot: readonly ResumeFil[], connus: ReadonlySet<string>, noms: ReadonlyMap<string, string>,
  ): Promise<Array<[string, string]>> {
    return enTransaction(this.pool, async (client) => {
      const neufs = lot.filter((f) => !connus.has(f.waId));
      await this.deps.contacts.upsertManyByPhone({
        tenantId, optInStatus: 'unknown', autorite: 'import', neeDe: 'whatsapp_historique',
        contacts: neufs.map((f) => ({ phoneE164: e164(f.waId), profileName: noms.get(f.waId) ?? null, fields: {} })),
      }, client);
      const arrets = neufs.filter((f) => estDemandeArret(f.dernierRecu)).map((f) => e164(f.waId));
      if (arrets.length > 0) {
        // Un refus écrit avant la connexion vaut toujours. Il n'est pas annoncé à HubSpot : l'import est un chemin de masse.
        await client.query(
          ecritureDuConsentement({
            cible: 'where tenant_id = $1 and phone_e164 = any($2::text[]) and deleted_at is null', espace: '$1',
            voulu: '$3::text', source: '$4::text', autorite: 'personne', rendu: 'compte',
          }),
          [tenantId, arrets, 'opted_out', 'historique_whatsapp'],
        );
      }
      await client.query(
        `insert into conversations (tenant_id, wa_id, contact_id, last_message_at, last_preview)
         select $1::uuid, x.wa_id, (select k.id from contacts k where k.tenant_id = $1::uuid and k.phone_e164 = '+' || x.wa_id),
                x.dernier_le, x.apercu
           from jsonb_to_recordset($2::jsonb) as x(wa_id text, dernier_le timestamptz, apercu text)
         on conflict (tenant_id, wa_id) do nothing`,
        [tenantId, jsonPourPostgres(lot.map((f) => ({ wa_id: f.waId, dernier_le: f.dernierLe, apercu: f.apercu })))],
      );
      const r = await client.query<{ id: string; wa_id: string }>(
        'select id, wa_id from conversations where tenant_id = $1 and wa_id = any($2::text[])',
        [tenantId, lot.map((f) => f.waId)],
      );
      return r.rows.map((c): [string, string] => [c.wa_id, c.id]);
    });
  }

  /** Seconde lecture : les messages des conversations choisies, sans ceux que l'Inbox a déjà reçus depuis la connexion. */
  private async ecrireMessages(
    phoneNumberId: string, conversations: ReadonlyMap<string, string>, medias: ReadonlyMap<string, MediaLu>,
  ): Promise<void> {
    for await (const { champ, valeur } of this.morceaux(phoneNumberId)) {
      if (champ !== 'history') continue;
      const lignes = lireMorceau(valeur).fils.flatMap((f) => {
        const conversation = conversations.get(f.waId);
        if (conversation === undefined) return [];
        return f.messages.map((m) => ({
          conversation, direction: m.direction, id: m.id, envoye_le: m.envoyeLe,
          type: medias.get(m.id)?.type ?? m.type, corps: medias.get(m.id)?.corps ?? m.corps,
        }));
      });
      for (const lot of parLots(lignes, MESSAGES_PAR_LOT)) {
        await this.pool.query(
          `insert into messages_repris (conversation_id, direction, type, body, meta_message_id, envoye_le)
           select x.conversation, x.direction, x.type, x.corps, x.id, x.envoye_le
             from jsonb_to_recordset($1::jsonb)
               as x(conversation uuid, direction text, type text, corps text, id text, envoye_le timestamptz)
            where not exists (select 1 from conversation_messages m where m.meta_message_id = x.id)
           on conflict (conversation_id, meta_message_id) do nothing`,
          [jsonPourPostgres(lot)],
        );
      }
    }
  }
}
