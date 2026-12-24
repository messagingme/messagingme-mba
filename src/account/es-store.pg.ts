import type { Pool, PoolClient } from 'pg';
import { langueOuEcrire } from '../../web/lib/partage/langues';
import { paysDuNumero } from '../crm/phone';
import { enTransaction } from '../db/transaction';
import { journaliser } from '../lib/journal';
import { oublierAgentDeMeta } from './agent-de-meta-detache.pg';
import { completerAuPassageBusiness, offrirALOuvertureDuChat, offrirAuCompteApplication, offrirAuNumeroVerifie } from '../agent/credits.pg';
import { suivreLeNumero } from '../budget-meta/budget.pg';
import type { Fournisseur, WabaCredential } from '../meta/credentials';

/**
 * 🔴 Un WABA, un numéro ou des credentials appartiennent déjà à un autre espace : on refuse de les réaffecter en
 * silence. La route de l'Embedded Signup la traduit en 409.
 */
export class TenantConflictError extends Error {
  constructor(
    readonly resource: 'waba' | 'phone_number' | 'waba_credentials',
    readonly id: string,
  ) {
    super(`${resource} ${id} appartient déjà à un autre workspace`);
    this.name = 'TenantConflictError';
  }
}

/**
 * L'espace a déjà un numéro, et le produit n'en accepte qu'un.
 *
 * Le modèle de données suppose un fil par `(tenant_id, wa_id)` : conversations, parcours, automations, inbox et
 * analytics ne portent pas `phone_number_id`. Un second numéro fusionnerait donc les deux canaux en silence (une
 * même personne sur les deux numéros tomberait dans une seule conversation). Lever la limite demande de propager
 * `phone_number_id` partout, pas de supprimer ce test.
 */
export class SecondNumeroRefuseError extends Error {
  constructor(
    readonly dejaRattache: string,
    readonly refuse: string,
    /** Le numéro déjà relié, tel qu'il s'affiche, et si Meta avait coupé sa liaison : le message en dépend. */
    readonly actuel: { affiche: string | null; coupe: boolean } = { affiche: null, coupe: false },
  ) {
    super(`ce workspace a déjà le numéro ${dejaRattache} : un seul numéro par workspace`);
    this.name = 'SecondNumeroRefuseError';
  }
}

/**
 * 🔴 UN COMPTE SANS NUMÉRO EST PROVISOIRE (lot 3b). Relier un compte à l'espace (`$2`) retire ses AUTRES comptes qui
 * n'ont aucun numéro, et leur jeton par la cascade : sinon l'espace en porterait deux, et `getTenantWabaId` (le
 * premier créé) ferait partir les modèles vers celui qui n'a pas de numéro. Un compte qui porte un numéro n'est
 * jamais retiré. Avant le lot 3b, aucun compte sans numéro ne pouvait exister.
 */
export const RETIRER_COMPTE_SANS_NUMERO = `delete from waba w
  where w.tenant_id = $1 and w.id <> $2
    and not exists (select 1 from phone_numbers p where p.waba_id = w.id)`;

/** Le numéro déjà relié à l'espace, verrouillé : ce que `linkTenant` et `lierCompteSansNumero` jugent. */
interface NumeroActuel { id: string; display_phone_number: string | null; coupe: boolean; ligne: boolean }

const NUMERO_ACTUEL = `select id, display_phone_number, (coexistence and coexistence_coupee_le is not null) as coupe,
         exists (select 1 from lignes_credit_whatsapp l where l.tenant_id = $1 and l.retiree_le is null) as ligne
    from phone_numbers where tenant_id = $1`;

const refusSecondNumero = (n: NumeroActuel, refuse: string) =>
  new SecondNumeroRefuseError(n.id, refuse, { affiche: n.display_phone_number, coupe: n.coupe });

/** Deux affichages du même numéro (« +33 5 00… » et « +33500… »). Un numéro illisible n'est le même qu'aucun autre. */
export function memeNumero(a: string | null, b: string | null): boolean {
  const chiffres = (n: string | null) => (n ?? '').replace(/[^0-9]/g, '');
  return chiffres(a).length >= 8 && chiffres(a) === chiffres(b);
}

/**
 * LE MÊME NUMÉRO REVIENT SOUS UN AUTRE IDENTIFIANT META (2026-12-22). Après une coupure de la coexistence, Meta peut
 * recréer un compte WhatsApp à la reconnexion : le numéro y porte un nouveau `phone_number_id`. La ligne garde sa place,
 * ses réglages et sa coupure (`leverCoupure` la lève après le jeton neuf) et change d'identifiant.
 *
 * 🔴 LA BASE NE LE FAIT PAS SUIVRE : tout ce qui porte l'identifiant en clair, sans clé étrangère, suit ici, dans la même
 * transaction. Les campagnes (sinon « numéro non rattaché »), les webhooks bruts (la purge RGPD les vise par les
 * numéros de l'espace) et les messages de service du mois (la franchise de Meta). Les index partiels imposent les
 * prédicats écrits. Ce que Meta a dit de l'ancien compte s'efface : le prochain relevé le redira du nouveau.
 */
async function changerIdentifiant(
  client: PoolClient, input: { tenantId: string; wabaId: string; phoneNumberId: string }, ancien: string,
): Promise<void> {
  const p = [input.tenantId, ancien, input.phoneNumberId];
  // 🔴 LA SEULE CLÉ ÉTRANGÈRE vers `phone_numbers.id` (0365, sans `on update`) : la demande d'historique de l'ancien compte
  // ferait refuser le changement (23503). Elle part, la nouvelle connexion a droit à la sienne ; les messages déjà repris
  // tiennent aux conversations et restent.
  await client.query('delete from whatsapp_historiques where tenant_id = $1 and phone_number_id = $2', [input.tenantId, ancien]);
  const res = await client.query(
    `update phone_numbers set id = $3, waba_id = $4, status = null, quality_rating = 'UNKNOWN', messaging_limit_tier = null,
            name_status = null, code_verification_status = null, throughput_level = null, waba_health_status = null,
            account_review_status = null, business_verification_status = null, marketing_messages_lite_api_status = null,
            owner_business_name = null, waba_paiement_bloque = null, status_checked_at = null
      where tenant_id = $1 and id = $2 and not exists (select 1 from phone_numbers o where o.id = $3)`,
    [...p, input.wabaId],
  );
  if ((res.rowCount ?? 0) === 0) throw new TenantConflictError('phone_number', input.phoneNumberId);
  await client.query('update campaigns set phone_number_id = $3 where tenant_id = $1 and phone_number_id = $2', p);
  // 🔴 Les campagnes que la coupure avait mises en pause y restent, sans son motif : `leverCoupure` ne les relance pas. Un
  // modèle absent du nouveau compte ferait refuser chaque envoi, et un destinataire refusé ainsi ne se renvoie pas.
  await client.query(
    `update campaigns set pause_reason = null where tenant_id = $1 and status = 'paused' and pause_reason = 'numero_delie'`,
    [input.tenantId],
  );
  await client.query('update webhook_events set phone_number_id = $2 where phone_number_id = $1', [ancien, input.phoneNumberId]);
  await suivreLeNumero(client, input.tenantId, ancien, input.phoneNumberId);
  await client.query(
    `update credit_whatsapp_provisions set phone_number_id = $3
      where tenant_id = $1 and phone_number_id = $2 and categorie = 'service' and etat <> 'rendu'`, p,
  );
  // L'agent de Meta vivait sur l'ancien compte : le garder « allumé » laisserait les clients sans réponse.
  await oublierAgentDeMeta(client, input.tenantId, [ancien]);
}

/**
 * LES E-MAILS DANS LA LANGUE DU CLIENT, à la PREMIÈRE liaison de son numéro (Julien, 2026-12-23) : un écran resté en anglais
 * n'est souvent que le repli, l'indicatif du numéro en dit plus (`langueOuEcrire`). 🔴 Jamais à une reconnexion, même après une
 * déconnexion (le journal garde la première) : la personne a pu choisir l'anglais dans « Mon compte » entre-temps. Ni pour une
 * adresse qui sert plusieurs espaces, sa langue vaut pour tous ; ni pour un numéro fourni par nous, dont l'indicatif est le nôtre.
 */
async function accorderLaLangue(pool: Pool, tenantId: string, numero: string | null): Promise<void> {
  const langue = langueOuEcrire('en', paysDuNumero(numero));
  if (langue === 'en') return;
  await pool.query(
    `update identities i set langue = $2
       from users u
      where u.tenant_id = $1 and u.identity_id = i.id and u.role = 'admin' and u.disabled_at is null and i.langue = 'en'
        and not exists (select 1 from users a where a.identity_id = i.id and a.tenant_id <> $1)
        and not exists (select 1 from audit_log j where j.tenant_id = $1 and j.action = 'numero.connecte')
        and not exists (select 1 from numeros_fournis n where n.tenant_id = $1 and n.statut = 'attribue')`,
    [tenantId, langue],
  );
}

/**
 * Persistance de l'Embedded Signup : rattache le WABA et le numéro à l'espace, et conserve le token business
 * (chiffré en amont par l'appelant) dans `waba_credentials`.
 * 🔴 Chaque upsert porte `where <table>.tenant_id = excluded.tenant_id` : un conflit avec un autre espace ne met
 * rien à jour (rowCount 0) et lève TenantConflictError.
 */
export class PgEmbeddedSignupStore {
  /**
   * `offre.creditOffertMicroEur` : le crédit offert au premier numéro vérifié d'un espace, quelle que soit son origine
   * (`CREDIT_OFFERT_MICRO_EUR`, 1 € par défaut depuis le lot 6, 0 l'éteint). `offre.creditOffertBusinessMicroEur` : celui
   * d'un Business (`CREDIT_OFFERT_BUSINESS_MICRO_EUR`, 10 €, spec du 2026-10-27), au premier numéro ou en complément.
   * Requis : un câblage qui les oublierait relierait des numéros sans jamais rien offrir, sans le dire.
   */
  constructor(
    private readonly pool: Pool,
    private readonly offre: { creditOffertMicroEur: number; creditOffertBusinessMicroEur: number },
  ) {}

  /**
   * Le montant offert au premier numéro, lu DANS la transaction de l'offre : celui du Business si l'espace l'est à ce
   * moment (essai compris), celui de toujours ailleurs. La seule définition de l'offre est en SQL (`offre_de_l_espace`).
   */
  private async montantOffert(client: PoolClient, tenantId: string): Promise<number> {
    const r = await client.query<{ offre: string }>('select offre_de_l_espace($1::uuid) as offre', [tenantId]);
    return r.rows[0]?.offre === 'business' ? this.offre.creditOffertBusinessMicroEur : this.offre.creditOffertMicroEur;
  }

  /**
   * Rattache le WABA et le numéro à l'espace.
   *
   * 🔴 ELLE N'OFFRE PLUS RIEN (relecture du 2026-09-29). L'offre y était écrite, dans sa transaction, et la liaison
   * tourne AVANT que la route ne sache si Meta a vérifié le numéro : un numéro que Meta dit `NOT_VERIFIED` recevait
   * donc son crédit offert. L'offre vit dans `offrirCredit`, que la route appelle quand Meta dit le numéro vérifié.
   *
   * `coexistence` (migration 0253) s'écrit à l'insertion ET sur un numéro déjà là : un espace relié par QR code passe en
   * coexistence sur le même numéro, et un numéro rattaché de nouveau par la fenêtre ordinaire en sort. Requise : un
   * appelant qui l'oublierait effacerait la coexistence d'un numéro sans le dire. 🔴 `null` = personne ne sait (Meta n'a
   * pas répondu sur l'application, la fenêtre n'a rien annoncé) : la valeur en base est GARDÉE, et un numéro neuf naît hors
   * coexistence (plan de la coexistence, relecture du lot 1 : « Renouveler la connexion Meta » effaçait sinon la
   * coexistence, et la coupure par Meta n'était plus vue). Rend la valeur effective, celle qui décide de `/register`.
   */
  async linkTenant(input: {
    tenantId: string;
    wabaId: string;
    phoneNumberId: string;
    displayPhoneNumber: string | null;
    verifiedName: string | null;
    coexistence: boolean | null;
  }): Promise<boolean> {
    const lie = await enTransaction(this.pool, async (client) => {
      // Conflit d'id avec un autre espace : l'update ne s'exécute pas, rowCount 0, refus.
      const wabaRes = await client.query(
        `insert into waba (id, tenant_id) values ($1, $2)
         on conflict (id) do update set tenant_id = excluded.tenant_id
         where waba.tenant_id = excluded.tenant_id`,
        [input.wabaId, input.tenantId],
      );
      if ((wabaRes.rowCount ?? 0) === 0) throw new TenantConflictError('waba', input.wabaId);

      // Un seul numéro par espace, testé dans la transaction. Le numéro qu'on rattache est ignoré : rejouer
      // l'Embedded Signup sur le même numéro reste idempotent.
      const dejaLa = await client.query<NumeroActuel>(`${NUMERO_ACTUEL} and id <> $2 limit 1 for update`, [input.tenantId, input.phoneNumberId]);
      const existant = dejaLa.rows[0];
      if (existant) {
        // 🔴 Trois conditions ensemble, sinon le refus : Meta avait coupé la liaison, le numéro affiché (rendu par Meta,
        // ou saisi dans /ops pour 360dialog, jamais par le client) est le même, et aucune ligne de crédit ne paie l'ancien compte.
        if (!existant.coupe || existant.ligne || !memeNumero(existant.display_phone_number, input.displayPhoneNumber)) {
          throw refusSecondNumero(existant, input.phoneNumberId);
        }
        await changerIdentifiant(client, input, existant.id);
      }
      // display/verified fournis quand le GET du numéro a réussi, sinon on garde l'existant (coalesce).
      const phoneRes = await client.query<{ coexistence: boolean; neuf: boolean }>(
        `insert into phone_numbers (id, waba_id, tenant_id, display_phone_number, verified_name, coexistence)
         values ($1, $2, $3, $4, $5, coalesce($6::boolean, false))
         on conflict (id) do update set
           waba_id = excluded.waba_id,
           tenant_id = excluded.tenant_id,
           display_phone_number = coalesce(excluded.display_phone_number, phone_numbers.display_phone_number),
           verified_name = coalesce(excluded.verified_name, phone_numbers.verified_name),
           coexistence = coalesce($6::boolean, phone_numbers.coexistence)
         where phone_numbers.tenant_id = excluded.tenant_id
         returning coexistence, (xmax = 0) as neuf`,
        [input.phoneNumberId, input.wabaId, input.tenantId, input.displayPhoneNumber, input.verifiedName, input.coexistence],
      );
      const ligne = phoneRes.rows[0];
      if (!ligne) throw new TenantConflictError('phone_number', input.phoneNumberId);
      await client.query(RETIRER_COMPTE_SANS_NUMERO, [input.tenantId, input.wabaId]);
      return ligne;
    });
    // Hors de la transaction, et sans lever : une langue d'e-mail ne défait jamais une connexion.
    if (lie.neuf) {
      await accorderLaLangue(this.pool, input.tenantId, input.displayPhoneNumber)
        .catch((err: unknown) => journaliser('error', 'langue_du_numero', { tenantId: input.tenantId, err }));
    }
    return lie.coexistence === true;
  }

  /**
   * Relie à l'espace un compte WhatsApp revenu de la fenêtre SANS numéro (lot 3b), pour que le serveur y ajoute le
   * numéro fourni. Mêmes refus que `linkTenant` : le compte d'un autre espace, un espace qui a déjà son numéro.
   * Rejouer est sans effet ; un compte sans numéro relié avant, sous un autre identifiant, est remplacé.
   */
  /** Parmi `comptes`, ceux d'un autre espace (`waba`, la table que `linkTenant` défend). */
  async comptesDAutresEspaces(tenantId: string, comptes: readonly string[]): Promise<ReadonlySet<string>> {
    const r = await this.pool.query<{ id: string }>('select id from waba where tenant_id <> $1 and id = any($2::text[])', [tenantId, [...comptes]]);
    return new Set(r.rows.map((x) => x.id));
  }

  async lierCompteSansNumero(input: { tenantId: string; wabaId: string }): Promise<void> {
    await enTransaction(this.pool, async (client) => {
      const dejaLa = await client.query<NumeroActuel>(`${NUMERO_ACTUEL} limit 1`, [input.tenantId]);
      const existant = dejaLa.rows[0];
      if (existant) throw refusSecondNumero(existant, '');
      const wabaRes = await client.query(
        `insert into waba (id, tenant_id) values ($1, $2)
         on conflict (id) do update set tenant_id = excluded.tenant_id
         where waba.tenant_id = excluded.tenant_id`,
        [input.wabaId, input.tenantId],
      );
      if ((wabaRes.rowCount ?? 0) === 0) throw new TenantConflictError('waba', input.wabaId);
      await client.query(RETIRER_COMPTE_SANS_NUMERO, [input.tenantId, input.wabaId]);
    });
  }

  /**
   * Offre le crédit de bienvenue pour ce numéro, sur un signal de Meta : `CONNECTED`, `VERIFIED`, un code ou un register
   * accepté, ou le numéro dans l'application WhatsApp Business (`is_on_biz_app`, la coexistence). 🔴 Jamais sur l'événement
   * de la fenêtre seul, une chaîne que le navigateur envoie librement. C'est la ROUTE qui sait ce que Meta a dit, pas ce
   * dépôt : il ne l'appelle jamais de lui-même. Rend le montant offert (0 si rien), pour que le câblage remonte le plafond
   * d'une clé de modèle déjà ouverte.
   *
   * Les bornes sont celles de `offrirAuNumeroVerifie` (une par espace, jamais deux pour un numéro, par son identifiant
   * ni par son numéro affiché) : rappeler ce geste sur un numéro déjà servi n'offre rien de plus. Une transaction :
   * l'offre et son crédit s'écrivent ensemble ou pas du tout.
   */
  async offrirCredit(tenantId: string, phoneNumberId: string): Promise<number> {
    // Le même montant pour toutes les origines (lot 6, C) : la console et Claude Code offrent 1 €, 10 € en Business.
    return enTransaction(this.pool, async (client) =>
      offrirAuNumeroVerifie(client, tenantId, phoneNumberId, await this.montantOffert(client, tenantId)));
  }

  /** Le même crédit, pour un compte de l'application WhatsApp Business relié (`offrirAuCompteApplication`). */
  async offrirCreditApplication(tenantId: string): Promise<number> {
    return enTransaction(this.pool, async (client) =>
      offrirAuCompteApplication(client, tenantId, await this.montantOffert(client, tenantId)));
  }

  /** Le même crédit, à l'ouverture du chat du site, `parJour` fois au plus pour toute la plateforme (`offrirALOuvertureDuChat`). */
  async offrirCreditDuChat(tenantId: string, parJour: number): Promise<{ offert: number; dernierDuJour: boolean }> {
    return enTransaction(this.pool, async (client) =>
      offrirALOuvertureDuChat(client, tenantId, await this.montantOffert(client, tenantId), parJour));
  }

  /**
   * Le complément du crédit offert au passage en Business (`completerAuPassageBusiness`), appelé par la route de /ops qui
   * pose le Business. Rend le montant crédité, 0 si rien : le câblage remonte alors le plafond de la clé de l'espace.
   */
  async completerCreditBusiness(tenantId: string): Promise<number> {
    return enTransaction(this.pool, (client) => completerAuPassageBusiness(client, tenantId, this.offre.creditOffertBusinessMicroEur));
  }

  /**
   * Upsert des credentials du WABA. `businessTokenEnc` et `pinEnc` sont déjà chiffrés (AES-GCM) par l'appelant.
   * 🔴 L'état suit le JETON, pas le WABA : un jeton neuf (une reconnexion) repart `active`, sinon un WABA marqué
   * invalide le resterait après avoir été reconnecté. Le même chiffré réécrit garde son état.
   */
  async saveCredentials(
    wabaId: string, tenantId: string, businessTokenEnc: string, pinEnc: string | null,
    /** `360dialog` : `businessTokenEnc` est la clé d'API du numéro (rattachement par `/ops`). Réécrit à chaque appel. */
    fournisseur: Fournisseur = 'meta',
  ): Promise<void> {
    // Même garde entre espaces que linkTenant : le token d'un WABA d'un autre espace ne se réattribue pas.
    const res = await this.pool.query(
      `insert into waba_credentials (waba_id, tenant_id, business_token_enc, pin_enc, fournisseur)
       values ($1, $2, $3, $4, $5)
       on conflict (waba_id) do update set
         tenant_id = excluded.tenant_id,
         business_token_enc = excluded.business_token_enc,
         fournisseur = excluded.fournisseur,
         pin_enc = coalesce(excluded.pin_enc, waba_credentials.pin_enc),
         token_status = case when waba_credentials.business_token_enc = excluded.business_token_enc
                             then waba_credentials.token_status else 'active' end,
         token_invalid_at = case when waba_credentials.business_token_enc = excluded.business_token_enc
                                 then waba_credentials.token_invalid_at else null end,
         updated_at = now()
       where waba_credentials.tenant_id = excluded.tenant_id`,
      [wabaId, tenantId, businessTokenEnc, pinEnc, fournisseur],
    );
    if ((res.rowCount ?? 0) === 0) throw new TenantConflictError('waba_credentials', wabaId);
  }

  /**
   * Conserve le PIN 2FA d'un numéro activé depuis la console, sans toucher au token business : la route n'a pas le
   * token (le câblage ne le laisse jamais entrer dans une route), et `saveCredentials` l'écraserait.
   * `tenantId` est dans le `where` : même garde entre espaces que partout ailleurs.
   */
  async enregistrerPin(wabaId: string, tenantId: string, pinEnc: string): Promise<void> {
    const res = await this.pool.query(
      `update waba_credentials set pin_enc = $3, updated_at = now() where waba_id = $1 and tenant_id = $2`,
      [wabaId, tenantId, pinEnc],
    );
    if ((res.rowCount ?? 0) === 0) throw new TenantConflictError('waba_credentials', wabaId);
  }

  /** Le fournisseur du compte de l'espace, `null` sans ligne. Filtré par espace : un seul compte par espace. */
  async fournisseurDeLEspace(tenantId: string): Promise<Fournisseur | null> {
    const res = await this.pool.query<{ fournisseur: Fournisseur }>(
      `select fournisseur from waba_credentials where tenant_id = $1 order by updated_at desc limit 1`,
      [tenantId],
    );
    return res.rows[0]?.fournisseur ?? null;
  }

  /**
   * Lit le token business chiffré d'un WABA, son état et son fournisseur. null si aucun credential (numéro branché à
   * la main) : l'appelant retombe sur le token global.
   */
  async getCredentialsByWaba(wabaId: string): Promise<WabaCredential | null> {
    const res = await this.pool.query<{ business_token_enc: string; token_status: 'active' | 'invalid'; fournisseur: Fournisseur }>(
      `select business_token_enc, token_status, fournisseur from waba_credentials where waba_id = $1`,
      [wabaId],
    );
    const r = res.rows[0];
    return r ? { businessTokenEnc: r.business_token_enc, tokenStatus: r.token_status, fournisseur: r.fournisseur } : null;
  }

  /**
   * Marque le token d'un WABA invalide (révoqué, expiré), détecté sur une erreur d'auth Meta. Idempotent, garde la
   * première date.
   * 🔴 Seulement si le jeton stocké est ENCORE celui qui a échoué (`businessTokenEnc`, le chiffré lu avant l'appel) :
   * une copie de l'API qui garde l'ancien jeton en cache après une reconnexion ne doit pas condamner le jeton neuf.
   */
  async markTokenInvalid(wabaId: string, businessTokenEnc: string): Promise<void> {
    await this.pool.query(
      `update waba_credentials
       set token_status = 'invalid', token_invalid_at = coalesce(token_invalid_at, now()), updated_at = now()
       where waba_id = $1 and business_token_enc = $2 and token_status <> 'invalid'`,
      [wabaId, businessTokenEnc],
    );
  }
}
