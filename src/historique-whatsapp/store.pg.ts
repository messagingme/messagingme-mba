import type { Pool, PoolClient } from 'pg';
import { ficheActive, type PgContactStore } from '../crm/contact-store.pg';
import { estDemandeArret } from '../crm/consentement';
import { ecritureDuConsentement } from '../crm/transition-consentement';
import { enTransaction } from '../db/transaction';
import {
  choisirFils, lireMorceau, lireNoms, placesPourImport, PRESQUE_FINI,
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
  /** Personnes que l'espace avait effacées : elles ne reviennent pas. */
  effacees: number;
}

export interface EtatHistorique {
  etat: 'en_cours' | 'finie' | 'refusee' | 'echouee';
  conversations: number;
  horsPlace: number;
}

export interface DepsHistoriqueStore {
  contacts: Pick<PgContactStore, 'placesContacts' | 'upsertManyByPhone' | 'effacementsDesNumeros'>;
  /** La conservation des conversations de l'espace, en jours ; 0 : jamais purgées (`PgInboxStore.conservationJours`). */
  conservationJours(tenantId: string): Promise<number>;
}

/** Le client a refusé, sur son téléphone, de partager ses conversations (webhook `history`). */
const CODE_REFUS_DU_CLIENT = '2593109';

const NUMERO_PARTI = 'historique WhatsApp : le numéro a quitté l’espace pendant l’écriture';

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
 * ni une automation ne la lisent (`tests/historique-whatsapp-inventaire.test.ts`). Aucun événement ne part d'ici.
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
   * Réclame une demande, quelle que soit l'offre (la Free comprise, décision de Julien du 2026-12-24), et la passe à
   * « demandée » AVANT l'appel à Meta : deux passages ne demandent jamais deux fois. `sauf` : celles déjà vues dans ce passage.
   */
  async reclamerUneDemande(sauf: readonly string[]): Promise<{ phoneNumberId: string; tenantId: string; wabaId: string } | null> {
    const r = await this.pool.query<{ phone_number_id: string; tenant_id: string; waba_id: string }>(
      `update whatsapp_historiques h set etat = 'demandee', demandee_le = now()
         from phone_numbers p
        where p.id = h.phone_number_id and h.etat = 'attente'
          and h.phone_number_id = (
            select x.phone_number_id from whatsapp_historiques x
              join phone_numbers n on n.id = x.phone_number_id and n.tenant_id = x.tenant_id
             where x.etat = 'attente' and x.phone_number_id <> all($1::text[])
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

  /**
   * Où en est l'import du numéro de l'espace, pour la carte de la console ; `null` : aucun import demandé. Une demande
   * expirée se dit comme un échec : le client avait répondu Oui, et rien n'est venu.
   */
  async etatDe(tenantId: string): Promise<EtatHistorique | null> {
    const r = await this.pool.query<{ etat: string; bilan: Partial<BilanHistorique> | null }>(
      `select h.etat, h.bilan from whatsapp_historiques h
         join phone_numbers p on p.id = h.phone_number_id and p.tenant_id = h.tenant_id
        where h.tenant_id = $1 order by h.connecte_le desc limit 1`,
      [tenantId],
    );
    const l = r.rows[0];
    if (l === undefined) return null;
    const etat = l.etat === 'finie' || l.etat === 'refusee' ? l.etat : l.etat === 'echouee' || l.etat === 'expiree' ? 'echouee' : 'en_cours';
    return { etat, conversations: l.bilan?.conversations ?? 0, horsPlace: l.bilan?.horsPlace ?? 0 };
  }

  /**
   * Ce que l'import apporterait à cet espace, dit au client avant qu'il réponde : le nombre de conversations au plus (`null`,
   * sans limite) et leur ancienneté en jours (0, toutes). `null` : plus aucune place, ou l'import de ce numéro est en cours ou
   * fini (`noter` ne le rouvrirait pas, une liaison recoupée puis relevée comprise) : la question ne se pose pas.
   */
  async proposition(tenantId: string): Promise<{ places: number | null; jours: number } | null> {
    const deja = await this.pool.query(
      `select 1 from whatsapp_historiques h join phone_numbers p on p.id = h.phone_number_id and p.tenant_id = h.tenant_id
        where h.tenant_id = $1 and h.etat in ('demandee', 'ecriture', 'finie') limit 1`,
      [tenantId],
    );
    if (deja.rows.length > 0) return null;
    const { limite, comptees } = await this.deps.contacts.placesContacts(tenantId, []);
    const places = placesPourImport(limite, comptees);
    return places === 0 ? null : { places, jours: await this.deps.conservationJours(tenantId) };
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
   * médias arrivent après les textes), a annoncé 100 % d'une phase qui n'est pas la dernière et se tait depuis deux heures
   * (`PRESQUE_FINI`), ou se tait depuis six heures. Un bail échu (worker arrêté) se reprend.
   */
  async reclamerUneEcriture(): Promise<{ phoneNumberId: string; tenantId: string } | null> {
    const r = await this.pool.query<{ phone_number_id: string; tenant_id: string }>(
      `update whatsapp_historiques set etat = 'ecriture', bail_jusqu_a = now() + interval '15 minutes'
        where phone_number_id = (
          select x.phone_number_id from whatsapp_historiques x
           where (x.etat = 'demandee' and x.code_erreur is distinct from $1
                  and x.dernier_morceau_le < now() - case x.progression when 100 then interval '10 minutes' when ${PRESQUE_FINI} then interval '2 hours' else interval '6 hours' end)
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
   * 🔴 L'espace est celui de la demande ET du numéro : un numéro passé ailleurs entre-temps n'écrit rien. Relu à chaque lot
   * et à la fin : un numéro déconnecté pendant l'écriture l'arrête, et aucun succès n'est annoncé.
   */
  async finaliser(phoneNumberId: string): Promise<BilanHistorique> {
    // `connecte_le` désigne CETTE demande : le même numéro, déconnecté puis reconnecté pendant l'écriture, en a une neuve.
    const demande = await this.pool.query<{ tenant_id: string; connecte_le: string }>(
      `select h.tenant_id, h.connecte_le::text from whatsapp_historiques h
         join phone_numbers p on p.id = h.phone_number_id and p.tenant_id = h.tenant_id
        where h.phone_number_id = $1`,
      [phoneNumberId],
    );
    const tenantId = demande.rows[0]?.tenant_id;
    if (tenantId === undefined) throw new Error(`historique WhatsApp : demande introuvable pour le numéro ${phoneNumberId}`);

    const tri = await this.trier(phoneNumberId);
    const effacees = await this.personnesEffacees(tenantId, tri.fils.map((f) => f.waId), this.pool);
    const fils = tri.fils.filter((f) => !effacees.has(f.waId));
    const { limite, comptees, presents } = await this.deps.contacts.placesContacts(tenantId, fils.map((f) => e164(f.waId)));
    const connus = new Set([...presents].map((tel) => tel.slice(1)));
    const jours = await this.deps.conservationJours(tenantId);
    const depuis = jours > 0 ? new Date(Date.now() - jours * 86_400_000) : null;
    const dansLaPeriode = choisirFils(fils, { depuis, places: null, connus });
    const choisis = choisirFils(fils, { depuis, places: placesPourImport(limite, comptees), connus });

    const conversations = new Map<string, string>();
    for (const lot of parLots(choisis, FILS_PAR_LOT)) {
      for (const [waId, id] of await this.ecrireFils(tenantId, phoneNumberId, lot, connus, tri.noms)) conversations.set(waId, id);
    }
    await this.ecrireMessages(tenantId, phoneNumberId, conversations, tri.medias);

    const compte = await this.pool.query<{ n: number }>(
      `select count(*)::int as n from messages_repris r join conversations c on c.id = r.conversation_id
        where c.tenant_id = $1 and r.conversation_id = any($2::uuid[])`,
      [tenantId, [...conversations.values()]],
    );
    const bilan: BilanHistorique = {
      conversations: conversations.size,
      messages: compte.rows[0]?.n ?? 0,
      horsPeriode: fils.length - dansLaPeriode.length,
      horsPlace: dansLaPeriode.length - choisis.length,
      sansNumero: tri.sansNumero,
      effacees: tri.fils.length - fils.length,
    };
    const fin = await this.pool.query(
      `with fin as (
         update whatsapp_historiques h set etat = 'finie', finie_le = now(), bail_jusqu_a = null, bilan = $2::jsonb
           from phone_numbers p
          where h.phone_number_id = $1 and h.tenant_id = $3 and h.connecte_le = $4::timestamptz
            and p.id = h.phone_number_id and p.tenant_id = h.tenant_id
         returning h.phone_number_id
       ), vide as (delete from whatsapp_historique_recus t using fin where t.phone_number_id = fin.phone_number_id)
       select phone_number_id from fin`,
      [phoneNumberId, JSON.stringify(bilan), tenantId, demande.rows[0]!.connecte_le],
    );
    if (fin.rows.length === 0) throw new Error(NUMERO_PARTI);
    return bilan;
  }

  /**
   * 🔴 Celles de ces personnes que l'espace a effacées : leur numéro est dans la trace des effacements, ou leur fiche est
   * supprimée. Elles ne reviennent jamais par l'import, même si elles ont réécrit depuis : leurs anciens messages sont
   * justement ce qui a été effacé.
   */
  private async personnesEffacees(tenantId: string, waIds: readonly string[], q: Pick<PoolClient, 'query'>): Promise<Set<string>> {
    const numeros = waIds.map(e164);
    const effaces = await this.deps.contacts.effacementsDesNumeros(tenantId, numeros, q);
    const supprimees = await q.query<{ phone_e164: string }>(
      'select phone_e164 from contacts where tenant_id = $1 and phone_e164 = any($2::text[]) and deleted_at is not null',
      [tenantId, numeros],
    );
    return new Set([...effaces.keys(), ...supprimees.rows.map((r) => r.phone_e164)].map((tel) => tel.slice(1)));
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
   * 🔴 L'espace vit pendant l'import. Une personne qui écrit entre-temps a déjà sa fiche : `creerSeulement` la laisse telle
   * quelle. Une personne effacée entre-temps est relue ici, et les fiches du lot sont verrouillées avant leurs conversations :
   * une purge simultanée passe avant (la fiche n'est plus là) ou après (elle emporte la conversation), jamais au milieu.
   */
  private async ecrireFils(
    tenantId: string, phoneNumberId: string, lotChoisi: readonly ResumeFil[], connus: ReadonlySet<string>, noms: ReadonlyMap<string, string>,
  ): Promise<Array<[string, string]>> {
    return enTransaction(this.pool, async (client) => {
      const tenu = await client.query('select 1 from phone_numbers where id = $1 and tenant_id = $2 for share', [phoneNumberId, tenantId]);
      if (tenu.rowCount === 0) throw new Error(NUMERO_PARTI);
      const effacees = await this.personnesEffacees(tenantId, lotChoisi.map((f) => f.waId), client);
      const lot = lotChoisi.filter((f) => !effacees.has(f.waId));
      const inconnus = lot.filter((f) => !connus.has(f.waId));
      const issues = await this.deps.contacts.upsertManyByPhone({
        tenantId, optInStatus: 'unknown', autorite: 'import', neeDe: 'whatsapp_historique', creerSeulement: true,
        contacts: inconnus.map((f) => ({ phoneE164: e164(f.waId), profileName: noms.get(f.waId) ?? null, fields: {} })),
      }, client);
      const arrets = inconnus.filter((f, i) => issues[i] === 'created' && estDemandeArret(f.dernierRecu)).map((f) => e164(f.waId));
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
      const fiches = await client.query<{ id: string; phone_e164: string }>(
        `select x.id, x.phone_e164 from contacts x
          where x.tenant_id = $1 and x.phone_e164 = any($2::text[]) and ${ficheActive('x')} order by x.id for share`,
        [tenantId, lot.map((f) => e164(f.waId))],
      );
      const ficheDe = new Map(fiches.rows.map((c) => [c.phone_e164, c.id] as const));
      const tenus = lot.filter((f) => ficheDe.has(e164(f.waId)));
      await client.query(
        `insert into conversations (tenant_id, wa_id, contact_id, last_message_at, last_preview)
         select $1::uuid, x.wa_id, x.fiche, x.dernier_le, x.apercu
           from jsonb_to_recordset($2::jsonb) as x(wa_id text, fiche uuid, dernier_le timestamptz, apercu text)
         on conflict (tenant_id, wa_id) do nothing`,
        [tenantId, jsonPourPostgres(tenus.map((f) => ({
          wa_id: f.waId, fiche: ficheDe.get(e164(f.waId)), dernier_le: f.dernierLe, apercu: f.apercu,
        })))],
      );
      const r = await client.query<{ id: string; wa_id: string }>(
        'select id, wa_id from conversations where tenant_id = $1 and wa_id = any($2::text[])',
        [tenantId, tenus.map((f) => f.waId)],
      );
      return r.rows.map((c): [string, string] => [c.wa_id, c.id]);
    });
  }

  /**
   * Seconde lecture : les messages des conversations choisies, sans ceux que l'Inbox a déjà reçus depuis la connexion. La
   * jointure relit la conversation dans l'espace : effacée ou déconnectée entre-temps, ses messages ne s'écrivent pas.
   */
  private async ecrireMessages(
    tenantId: string, phoneNumberId: string, conversations: ReadonlyMap<string, string>, medias: ReadonlyMap<string, MediaLu>,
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
           select c.id, x.direction, x.type, x.corps, x.id, x.envoye_le
             from jsonb_to_recordset($1::jsonb)
               as x(conversation uuid, direction text, type text, corps text, id text, envoye_le timestamptz)
             join conversations c on c.id = x.conversation and c.tenant_id = $2
            where not exists (select 1 from conversation_messages m where m.meta_message_id = x.id)
           on conflict (conversation_id, meta_message_id) do nothing`,
          [jsonPourPostgres(lot), tenantId],
        );
      }
    }
  }
}
