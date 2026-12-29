import type { Pool } from 'pg';
import type { FinisChezMeta } from '../account/fini-chez-meta';
import { ECHECS_DITS, ETAPES_FENETRE } from '../../web/lib/partage/parcours-connexion';
import { journaliser } from '../lib/journal';
import { CLE_ASSISTANT } from './assistant';
import type { EmetteurEmails } from './emission';
import { CLE_APPAREIL, CLE_VOIE, estUnTelephone, SANS_APPLICATION, TELEPHONE } from './films';

/**
 * L'E-MAIL D'AIDE À LA CONNEXION DU NUMÉRO, ADAPTÉ À L'ÉCHEC (demande de Julien, 2026-12-22). Dès la première fenêtre de
 * Meta qui n'aboutit pas, trois minutes après l'échec et sans numéro relié, le client reçoit le texte de SON
 * blocage. Avant, il attendait le deuxième échec, et un seul texte valait pour tous.
 *
 * 🔴 UN SEUL E-MAIL PAR ESPACE, QUEL QUE SOIT LE TEXTE : l'occasion en base ne dédoublonne qu'à l'intérieur d'une clé, donc
 * `dejaPartie` les relit toutes. Le seul message d'aide qui part de nous : par WhatsApp, c'est la personne qui écrit
 * (`src/application/aide-connexion.ts`, 2026-12-24).
 */
export const CLES_AIDE_CONNEXION = ['aide_connexion', 'aide_connexion_perdue', 'aide_connexion_code', 'aide_connexion_compte', 'aide_connexion_finie'] as const;
export type CleAideConnexion = (typeof CLES_AIDE_CONNEXION)[number];

/** Après un échec que la fenêtre a dit (`ECHECS_DITS`), ou l'annonce de Meta sans retour : le temps de la rouvrir d'elle-même. */
export const AIDE_EMAIL_APRES_MS = 3 * 60_000;
/**
 * Une fenêtre ouverte sans rien après peut encore aboutir : 28 connexions réussies sur 30 finissent en vingt minutes (mesuré le
 * 2026-12-23). Au-delà, le texte général part. ponytail: Meta ne dit l'écran qu'en fermant, jusqu'à une heure plus tard :
 * l'attendre donnait le texte exact à quelqu'un qui était parti (Julien : « il ne faut pas attendre aussi longtemps »).
 */
export const AIDE_EMAIL_FENETRE_OUVERTE_MS = 20 * 60_000;
/** Au-delà d'une journée, « vous étiez en train de » n'a plus de sens. */
export const AIDE_EMAIL_PERIMEE_MS = 24 * 3_600_000;

/**
 * Ces étapes ne disent pas où la personne s'est arrêtée : la cause se cherche avant elles, et jamais avant une autre. L'annonce de
 * Meta n'est pas un blocage : `depuis` (`src/account/fini-chez-meta.ts`) décide seule si son texte part.
 */
const ETAPES_MUETTES: readonly string[] = [
  'numero.fenetre_ouverte', 'numero.fenetre_sans_issue', 'numero.fenetre_quittee', 'numero.fini_chez_meta', 'numero.page_retrouvee',
];

export interface CauseEchec { action: string; ecran: string | null }

/** Le texte du blocage. L'écran est celui que Meta annonce à la fermeture (`current_step`) ; inconnu, le texte général. */
export function cleAideConnexion(cause: CauseEchec | null): CleAideConnexion {
  if (cause?.action === 'numero.contact_perdu') return 'aide_connexion_perdue';
  if (cause?.action === 'numero.fenetre_annulee' && cause.ecran !== null) {
    if (cause.ecran.endsWith('QR_CODE')) return 'aide_connexion_code';
    if (cause.ecran.startsWith('ASSET_')) return 'aide_connexion_compte';
  }
  return 'aide_connexion';
}

export interface EchecsConnexion {
  /** Les espaces dont la dernière étape de fenêtre, autre qu'une connexion, a entre `apresMs` si elle dit un échec (`ouverteMs` sinon) et `perimeeMs`, sans e-mail d'aide. */
  aAider(apresMs: number, ouverteMs: number, perimeeMs: number): Promise<string[]>;
  cause(tenantId: string, depuisMs: number): Promise<CauseEchec | null>;
  /** La dernière ouverture de la fenêtre : le navigateur (tel quel) et le chemin choisi. Elle choisit le film. */
  derniereOuverture(tenantId: string, depuisMs: number): Promise<{ agent: string | null; coexistence: boolean } | null>;
  dejaPartie(tenantId: string): Promise<boolean>;
}

export interface DepsAideParEmail {
  echecs: Pick<EchecsConnexion, 'cause' | 'derniereOuverture' | 'dejaPartie'>;
  /** Fini chez Meta sans retour : ce texte passe avant celui de tout blocage. */
  finis: Pick<FinisChezMeta, 'depuis'>;
  emettre: EmetteurEmails['emettre'];
  pages: { numero: string; support: string };
  /** Le numéro de notre assistant à montrer à cet espace (`numeroMontre`) ; `null` : aucun. */
  numeroAssistant(tenantId: string): Promise<string | null>;
}

/** L'e-mail d'aide de l'espace, une seule fois. */
export async function emettreAideParEmail(d: DepsAideParEmail, tenantId: string): Promise<boolean> {
  if (await d.echecs.dejaPartie(tenantId)) return false;
  const ouverture = await d.echecs.derniereOuverture(tenantId, AIDE_EMAIL_PERIMEE_MS);
  // L'encadré est un plus : sans lui, l'e-mail part quand même.
  const assistant = await d.numeroAssistant(tenantId).catch((err: unknown) => {
    journaliser('error', 'aide_connexion_numero_illisible', { tenantId, err });
    return null;
  });
  const cle = await d.finis.depuis(tenantId) !== null ? 'aide_connexion_finie'
    : cleAideConnexion(await d.echecs.cause(tenantId, AIDE_EMAIL_PERIMEE_MS));
  const { reserves } = await d.emettre({
    cle, tenantId, occasion: 'aide_connexion', a: 'admins',
    valeurs: {
      lien_numero: d.pages.numero, lien_support: d.pages.support,
      ...(estUnTelephone(ouverture?.agent) ? { [CLE_APPAREIL]: TELEPHONE } : {}),
      ...(ouverture?.coexistence === false ? { [CLE_VOIE]: SANS_APPLICATION } : {}),
      ...(assistant ? { [CLE_ASSISTANT]: assistant } : {}),
    },
  });
  return reserves > 0;
}

export interface DepsBalayageEmail extends DepsAideParEmail {
  echecs: EchecsConnexion;
  finis: Pick<FinisChezMeta, 'depuis' | 'sansRetour'>;
  numeroRelie(tenantId: string): Promise<boolean>;
}

/** La passe. Un espace en échec n'arrête pas les autres : la suivante le reprend. Rend le nombre d'e-mails émis. */
export async function balayerAideParEmail(d: DepsBalayageEmail): Promise<number> {
  let n = 0;
  // Fini chez Meta sans retour : trois minutes après l'annonce. Pas chez le client d'une agence, et une fenêtre rouverte depuis
  // attend son propre délai (`aAider`) : la personne est peut-être en train de terminer.
  const finis = (await d.finis.sansRetour(AIDE_EMAIL_APRES_MS)).filter((f) => !f.marchand && !f.rouverte).map((f) => f.tenantId);
  const enEchec = await d.echecs.aAider(AIDE_EMAIL_APRES_MS, AIDE_EMAIL_FENETRE_OUVERTE_MS, AIDE_EMAIL_PERIMEE_MS);
  for (const tenantId of new Set([...finis, ...enEchec])) {
    try {
      if (await d.numeroRelie(tenantId)) continue;
      if (await emettreAideParEmail(d, tenantId)) n += 1;
    } catch (err) {
      journaliser('error', 'aide_connexion_impossible', { tenantId, err });
    }
  }
  return n;
}

/** `aAider` parcourt tous les espaces, comme tout balayage du worker ; le reste porte son espace. */
export class PgEchecsConnexion implements EchecsConnexion {
  constructor(private readonly pool: Pool) {}

  async aAider(apresMs: number, ouverteMs: number, perimeeMs: number): Promise<string[]> {
    // La borne d'une journée se sert de l'index sur `at` (0097).
    // 🔴 Le délai court demande un échec dit par l'appareil de la dernière ouverture : un ancien onglet d'ordinateur se ferme
    // pendant que la connexion réussit au téléphone.
    const r = await this.pool.query<{ tenant_id: string }>(
      `select d.tenant_id
         from (select distinct on (tenant_id) tenant_id, action, at, agent_utilisateur as agent from audit_log
                where at > now() - make_interval(secs => $3::double precision / 1000)
                  and action = any($1::text[]) and tenant_id is not null
                order by tenant_id, at desc) d
         join tenants t on t.id = d.tenant_id and t.status <> 'locked' and t.agence_id is null
         left join lateral (select agent_utilisateur as agent from audit_log
                             where tenant_id = d.tenant_id and action = 'numero.fenetre_ouverte' order by at desc limit 1) o on true
        where d.action <> 'numero.connecte'
          and d.at <= now() - make_interval(secs => case
                when d.action = any($6::text[]) and (o.agent is null or coalesce(d.agent, o.agent) = o.agent) then $2::double precision
                else $5::double precision end / 1000)
          and not exists (select 1 from emails_produit_envois e where e.tenant_id = d.tenant_id and e.cle = any($4::text[]))
        order by d.at`,
      [[...ETAPES_FENETRE], apresMs, perimeeMs, [...CLES_AIDE_CONNEXION], ouverteMs, [...ECHECS_DITS]],
    );
    return r.rows.map((l) => l.tenant_id);
  }

  async cause(tenantId: string, depuisMs: number): Promise<CauseEchec | null> {
    const r = await this.pool.query<CauseEchec>(
      `select action, detail->>'ecran' as ecran from audit_log
        where tenant_id = $1 and action = any($2::text[]) and at > now() - make_interval(secs => $3::double precision / 1000)
        order by at desc limit 1`,
      [tenantId, ETAPES_FENETRE.filter((e) => !ETAPES_MUETTES.includes(e)), depuisMs],
    );
    return r.rows[0] ?? null;
  }

  async derniereOuverture(tenantId: string, depuisMs: number): Promise<{ agent: string | null; coexistence: boolean } | null> {
    // L'ouverture seule, jamais une autre étape : un ancien onglet resté sur un autre appareil peut se fermer après elle.
    const r = await this.pool.query<{ agent: string | null; coexistence: boolean }>(
      `select agent_utilisateur as agent, coalesce(detail->>'coexistence', 'true') = 'true' as coexistence from audit_log
        where tenant_id = $1 and action = 'numero.fenetre_ouverte' and at > now() - make_interval(secs => $2::double precision / 1000)
        order by at desc limit 1`,
      [tenantId, depuisMs],
    );
    return r.rows[0] ?? null;
  }

  async dejaPartie(tenantId: string): Promise<boolean> {
    const r = await this.pool.query('select 1 from emails_produit_envois where tenant_id = $1 and cle = any($2::text[]) limit 1',
      [tenantId, [...CLES_AIDE_CONNEXION]]);
    return r.rows.length > 0;
  }
}
