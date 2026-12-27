import type { Pool } from 'pg';
import { encryptSecret, decryptSecret } from '../crypto/secretbox';
import { config } from '../config';
import { HOTE_API_GMAIL, type EmailAccount, type DecryptedEmailAccount, type EmailAccountInput, type EmailAccountUpdate, type FournisseurBoite } from './types';
import { scenariosQuiEnvoient } from './usages.pg';
import { langueDeLaPersonne } from './langue-personne.pg';
import type { Langue } from '../../web/lib/partage/langues';

const COLS = `id, tenant_id, fournisseur, acces_retire_le, label, host, port, secure, username, from_address, from_name, reply_to,
  reponses_dans_inbox, verified_at, created_at`;

/** Forme brute d'une ligne `email_accounts` (colonnes de COLS, jamais le secret). */
interface EmailAccountRow {
  id: string;
  tenant_id: string;
  fournisseur: FournisseurBoite;
  acces_retire_le: Date | null;
  label: string;
  host: string;
  port: number;
  secure: boolean;
  username: string;
  from_address: string;
  from_name: string | null;
  reply_to: string | null;
  reponses_dans_inbox: boolean;
  verified_at: Date | null;
  created_at: Date;
}

/** Idem avec le secret chiffré : uniquement pour getDecrypted(), jamais sélectionné ailleurs. */
interface EmailAccountRowWithSecret extends EmailAccountRow {
  password_enc: string;
}

/** Ligne brute -> EmailAccount, partagée par les méthodes qui sélectionnent COLS. */
function toAccount(r: EmailAccountRow): EmailAccount {
  return {
    id: r.id,
    tenantId: r.tenant_id,
    fournisseur: r.fournisseur,
    accesRetireLe: r.acces_retire_le ? r.acces_retire_le.toISOString() : null,
    label: r.label,
    host: r.host,
    port: r.port,
    secure: r.secure,
    username: r.username,
    fromAddress: r.from_address,
    fromName: r.from_name,
    replyTo: r.reply_to,
    reponsesDansInbox: r.reponses_dans_inbox,
    verifiedAt: r.verified_at ? r.verified_at.toISOString() : null,
    createdAt: r.created_at.toISOString(),
  };
}

export class PgEmailAccountStore {
  constructor(private readonly pool: Pool) {}

  /** Les scénarios publiés qui envoient par cette boîte (B10, livraison 7b, `scenariosQuiEnvoient`). */
  async scenariosQuiEnvoient(tenantId: string, id: string): Promise<string[]> {
    return scenariosQuiEnvoient(this.pool, tenantId, { emailAccountId: id });
  }

  async list(tenantId: string): Promise<EmailAccount[]> {
    const { rows } = await this.pool.query<EmailAccountRow>(
      `select ${COLS} from email_accounts where tenant_id=$1 and deleted_at is null order by created_at desc`,
      [tenantId],
    );
    return rows.map(toAccount);
  }

  async getById(tenantId: string, id: string): Promise<EmailAccount | null> {
    const { rows } = await this.pool.query<EmailAccountRow>(
      `select ${COLS} from email_accounts where tenant_id=$1 and id=$2 and deleted_at is null`,
      [tenantId, id],
    );
    return rows[0] ? toAccount(rows[0]) : null;
  }

  async getDecrypted(tenantId: string, id: string): Promise<DecryptedEmailAccount | null> {
    const { rows } = await this.pool.query<EmailAccountRowWithSecret>(
      `select ${COLS}, password_enc from email_accounts where tenant_id=$1 and id=$2 and deleted_at is null`,
      [tenantId, id],
    );
    const row = rows[0];
    if (!row) return null;
    return { ...toAccount(row), password: decryptSecret(row.password_enc, config.ENCRYPTION_KEY) };
  }

  async create(tenantId: string, input: EmailAccountInput): Promise<EmailAccount> {
    const { rows } = await this.pool.query<EmailAccountRow>(
      `insert into email_accounts
         (tenant_id, label, host, port, secure, username, password_enc, from_address, from_name, reply_to, reponses_dans_inbox)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning ${COLS}`,
      [tenantId, input.label, input.host, input.port, input.secure, input.username,
       encryptSecret(input.password, config.ENCRYPTION_KEY), input.fromAddress,
       input.fromName ?? null, input.replyTo ?? null, input.reponsesDansInbox ?? false],
    );
    return toAccount(rows[0]!);
  }

  async update(tenantId: string, id: string, patch: EmailAccountUpdate): Promise<EmailAccount | null> {
    const sets: string[] = [];
    const vals: unknown[] = [];
    let i = 1;
    const push = (col: string, v: unknown): void => { sets.push(`${col}=$${i++}`); vals.push(v); };
    if (patch.label !== undefined) push('label', patch.label);
    if (patch.host !== undefined) push('host', patch.host);
    if (patch.port !== undefined) push('port', patch.port);
    if (patch.secure !== undefined) push('secure', patch.secure);
    if (patch.username !== undefined) push('username', patch.username);
    if (patch.password !== undefined) push('password_enc', encryptSecret(patch.password, config.ENCRYPTION_KEY));
    if (patch.fromAddress !== undefined) push('from_address', patch.fromAddress);
    if (patch.fromName !== undefined) push('from_name', patch.fromName);
    if (patch.replyTo !== undefined) push('reply_to', patch.replyTo);
    if (patch.reponsesDansInbox !== undefined) push('reponses_dans_inbox', patch.reponsesDansInbox);
    // Patch vide : pas d'UPDATE, on relit l'état actuel pour rendre la même forme.
    if (sets.length === 0) return this.getById(tenantId, id);
    sets.push('updated_at=now()');
    vals.push(tenantId, id);
    const { rows } = await this.pool.query<EmailAccountRow>(
      `update email_accounts set ${sets.join(', ')}
        where tenant_id=$${i++} and id=$${i} and deleted_at is null returning ${COLS}`,
      vals,
    );
    return rows[0] ? toAccount(rows[0]) : null;
  }

  /**
   * Range une boîte Gmail connectée par OAuth (`src/http/email.ts`). Le jeton de rafraîchissement est chiffré ici, comme
   * un mot de passe SMTP ; l'adresse du compte, vérifiée par Google, devient l'identifiant ET l'adresse d'envoi.
   */
  async creerGmail(tenantId: string, e: { label: string; email: string; jeton: string; reponsesDansInbox: boolean }): Promise<EmailAccount> {
    const email = e.email.trim().toLowerCase();
    const { rows } = await this.pool.query<EmailAccountRow>(
      `insert into email_accounts
         (tenant_id, fournisseur, label, host, port, secure, username, password_enc, from_address, reponses_dans_inbox)
       values ($1, 'gmail', $2, $3, 443, true, $4, $5, $4, $6) returning ${COLS}`,
      [tenantId, e.label, HOTE_API_GMAIL, email, encryptSecret(e.jeton, config.ENCRYPTION_KEY), e.reponsesDansInbox],
    );
    return toAccount(rows[0]!);
  }

  /**
   * Remplace le jeton d'une boîte Gmail reconnectée et lève l'accès retiré, si le compte connecté est bien celui de la
   * boîte : une autre adresse changerait l'expéditeur des scénarios en silence.
   */
  async renouvelerJetonGmail(tenantId: string, id: string, e: { email: string; jeton: string }): Promise<'ok' | 'autre_adresse' | 'introuvable'> {
    const { rows } = await this.pool.query<{ from_address: string }>(
      `select from_address from email_accounts where tenant_id=$1 and id=$2 and fournisseur='gmail' and deleted_at is null`,
      [tenantId, id],
    );
    const boite = rows[0];
    if (!boite) return 'introuvable';
    if (boite.from_address.toLowerCase() !== e.email.trim().toLowerCase()) return 'autre_adresse';
    const { rowCount } = await this.pool.query(
      `update email_accounts set password_enc=$3, acces_retire_le=null, updated_at=now()
        where tenant_id=$1 and id=$2 and fournisseur='gmail' and deleted_at is null`,
      [tenantId, id, encryptSecret(e.jeton, config.ENCRYPTION_KEY)],
    );
    return (rowCount ?? 0) > 0 ? 'ok' : 'introuvable';
  }

  /** Marque l'accès Gmail retiré par Google. Vrai au seul PREMIER marquage : le journal des erreurs n'en dit qu'une ligne. */
  async marquerAccesRetire(tenantId: string, id: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `update email_accounts set acces_retire_le=now()
        where tenant_id=$1 and id=$2 and fournisseur='gmail' and acces_retire_le is null and deleted_at is null`,
      [tenantId, id],
    );
    return (rowCount ?? 0) > 0;
  }

  /**
   * Les boîtes Gmail vivantes d'un compte Google, TOUS espaces confondus : une révocation chez Google retire à l'application
   * tous les droits du compte, donc elle n'a lieu que si plus rien ne s'en sert. Ne rend qu'un nombre.
   */
  async boitesGmailDuCompte(email: string): Promise<number> {
    const { rows } = await this.pool.query<{ n: number }>(
      `select count(*)::int as n from email_accounts where fournisseur='gmail' and deleted_at is null and lower(from_address)=lower($1)`,
      [email.trim()],
    );
    return rows[0]?.n ?? 0;
  }

  async softDelete(tenantId: string, id: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `update email_accounts set deleted_at=now() where tenant_id=$1 and id=$2 and deleted_at is null`,
      [tenantId, id],
    );
    return (rowCount ?? 0) > 0;
  }

  /** La langue de qui teste une boîte : celle de l'e-mail de test. */
  async langueDe(tenantId: string, userId: string): Promise<Langue> {
    return langueDeLaPersonne(this.pool, tenantId, userId);
  }

  async markVerified(tenantId: string, id: string): Promise<void> {
    await this.pool.query(
      `update email_accounts set verified_at=now() where tenant_id=$1 and id=$2 and deleted_at is null`,
      [tenantId, id],
    );
  }
}
