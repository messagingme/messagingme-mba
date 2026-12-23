import { describe, it, expect } from 'vitest';
import type { Pool } from 'pg';
import { construireSocle, type ConfigSocle } from '../src/socle';
import { FILE_POUSSEE_OPTOUT } from '../src/crm/poussee-optout';
import { FILE_SIGNAUX_BATCH } from '../src/signaux/batch';
import { FILE_ISSUE_EVENEMENT } from '../src/mba/issue-evenement';
import { SOURCE_STOP_WHATSAPP } from '../src/crm/consentement';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { capturerJournal } from './journal';

/**
 * LE SOCLE COMMUN DE L'API ET DU WORKER, EXÉCUTÉ (`src/socle.ts`).
 *
 * 🔴 « Un opt-out écrit par n'importe quel processus est annoncé » : l'annonce au connecteur du client et le
 * signal vivent sur le dépôt des contacts, et ce dépôt est construit par le socle pour les deux processus. Ce test
 * le construit tel que les deux racines le font, écrit un STOP par ce dépôt et regarde ce qui part dans la file.
 * Il remplace deux expressions régulières qui cherchaient la même construction dans le texte de chaque racine :
 * elles prouvaient qu'un motif était écrit, pas qu'un refus partait.
 */
const TENANT = '11111111-1111-4111-8111-111111111111';
const WA_ID = '33612345678';

const configuration: ConfigSocle = {
  DRY_RUN: 'true',
  PGBOSS_SCHEMA: 'pgboss',
  ENCRYPTION_KEY: 'x'.repeat(64),
  META_ACCESS_TOKEN: '',
  META_APP_ID: '',
  META_APP_SECRET: '',
  META_GRAPH_VERSION: 'v21.0',
  META_MM_LITE: 'false',
  PHONE_RATE_PER_MINUTE_MAX: 80,
  RCS_PROVIDER: 'fake',
  CREDIT_OFFERT_MICRO_EUR: 0,
  CREDIT_OFFERT_BUSINESS_MICRO_EUR: 0,
  CONTROL_HUMAN_TIMEOUT_MS: 2 * 60 * 60 * 1000,
  // Sans modèle ni Resend : le démarreur du répondeur rend `indisponible` sans lire la base, l'alerte se journalise.
  AI_GATEWAY_API_KEY: '',
  RESEND_API_KEY: '',
  SUPPORT_FROM: 'test@exemple.test',
  APP_URL: 'https://console.exemple.test',
  // Sans service de connexions : la filière application est fermée.
  APPLICATION_SERVICE_URL: '',
  APPLICATION_SERVICE_SECRET: '',
  // Sans connecteur HubSpot : `prevenirEquipe` n'enfile pas `push-handoff` (le cas avec, plus bas, le pose).
  HUBSPOT_SERVICE_URL: '',
  HUBSPOT_SERVICE_SECRET: '',
  // Sans stockage objet : la médiathèque reste en base, le magasin vaut null.
  OBJETS_POINT_ACCES: '',
  OBJETS_REGION: '',
  OBJETS_BUCKET: '',
  OBJETS_CLE: '',
  OBJETS_SECRET: '',
  // Sans jeton Vercel : le provisionnement des clés est éteint (`provisionCle` nul) ; le plafond IA d'une Entreprise par défaut.
  ENTREPRISE_PLAFOND_IA_EUROS_MOIS: 100,
  VERCEL_API_TOKEN: '',
  VERCEL_TEAM_ID: '',
  EUR_PER_USD: 0.92,
  GOOGLE_CLIENT_ID: '',
  GOOGLE_CLIENT_SECRET: '',
  ESPACE_AIDE_WHATSAPP: '',
};

/** Un faux pool qui répond aux deux lectures du chemin (la fiche avant l'écriture, les espaces branchés), et une file qui garde ce qu'on lui confie. */
function banc(config: ConfigSocle = configuration) {
  const requetes: string[] = [];
  const pool = {
    query: async (sql: string) => {
      requetes.push(sql);
      // L'espace a branché un outil : sans ça, l'émetteur n'enfile rien, et le test ne verrait pas le signal.
      if (sql.includes('from integration_batch')) return { rows: [{ tenant_id: TENANT }] };
      // La fiche était abonnée : l'écriture la fait passer à `opted_out` (`passe`), donc l'annonce est due. Reconnue
      // à ce qu'elle fait (elle écrit `contacts`) et à la colonne qu'on lui répond (`passe`), pas à l'ordre de ses
      // affectations, que rien ne fixe.
      if (/\bupdate contacts set\b/.test(sql) && /\bas passe\b/.test(sql)) return { rows: [{ id: 'fiche-1', passe: true }] };
      return { rows: [] };
    },
  } as unknown as Pool;
  const enfiles: Array<{ file: string; job: unknown }> = [];
  const queue = {
    enqueue: async (file: string, job: unknown): Promise<void> => { enfiles.push({ file, job }); },
  };
  return { requetes, enfiles, socle: construireSocle({ pool, queue, config }) };
}

describe('le socle commun aux deux processus', () => {
  it('🔴 un STOP écrit par le dépôt de contacts du socle part vers le connecteur ET vers les signaux', async () => {
    const { socle, enfiles } = banc();

    await socle.contactStore.setOptInByWaId(TENANT, WA_ID, 'opted_out', 'personne', SOURCE_STOP_WHATSAPP, 'wamid.STOP');

    const annonces = enfiles.filter((e) => e.file === FILE_POUSSEE_OPTOUT);
    expect(annonces, 'aucune annonce d’opt-out : le connecteur du client ne serait jamais prévenu').toHaveLength(1);
    expect(annonces[0]!.job).toEqual({ tenantId: TENANT, waIds: [WA_ID] });

    const signaux = enfiles.filter((e) => e.file === FILE_SIGNAUX_BATCH);
    expect(signaux, 'aucun signal de désabonnement : l’outil du client ne l’apprendrait pas').toHaveLength(1);
    expect(signaux[0]!.job).toMatchObject({ tenantId: TENANT, signaux: [{ nom: 'em_opted_out', waId: WA_ID, canal: 'whatsapp' }] });
  });

  it('la construction ne touche ni la base ni la file : l’ordre d’appel dans une racine ne change rien', () => {
    const { requetes, enfiles } = banc();
    expect(requetes).toEqual([]);
    expect(enfiles).toEqual([]);
  });

  /**
   * 🔴 LE PASSAGE À L'ÉQUIPE DU VRAI SOCLE ENFILE `push-handoff` (lot 1 de la reprise humaine, 2026-10-23), et
   * seulement avec un connecteur configuré. Le contexte de l'e-mail est vide ici (aucune conversation lue) : l'e-mail
   * ne part pas, l'enfilement si, parce que c'est le job qui relit l'escalade, pas l'enfilement qui filtre.
   */
  it('🔴 avec un connecteur HubSpot, `prevenirEquipe` enfile `push-handoff` (la référence seule) ; sans, rien', async () => {
    const avec = banc({ ...configuration, HUBSPOT_SERVICE_URL: 'http://mm-hubspot-api:8096' });
    await avec.socle.prevenirEquipe(TENANT, WA_ID);
    expect(avec.enfiles).toEqual([{ file: 'push-handoff', job: { tenantId: TENANT, waId: WA_ID } }]);

    const sans = banc();
    await sans.socle.prevenirEquipe(TENANT, WA_ID);
    expect(sans.enfiles.filter((e) => e.file === 'push-handoff')).toEqual([]);
  });

  it('🔴 la lecture de l’issue d’un événement de l’agent part dans SA file, à son heure, groupée par espace ; l’Inbox est le magasin entier', async () => {
    const enfiles: Array<{ file: string; job: unknown; opts: unknown }> = [];
    const pool = { query: async () => ({ rows: [] }) } as unknown as Pool;
    const queue = { enqueue: async (file: string, job: unknown, opts?: unknown): Promise<void> => { enfiles.push({ file, job, opts }); } };
    const socle = construireSocle({ pool, queue, config: configuration });
    const quand = new Date('2026-11-10T11:27:44Z');
    const job = { tenantId: TENANT } as Parameters<typeof socle.issueEvenement.programmer>[0];
    await socle.issueEvenement.programmer(job, quand);
    expect(enfiles).toEqual([{ file: FILE_ISSUE_EVENEMENT, job, opts: { groupId: TENANT, startAfter: quand } }]);
    expect(socle.issueEvenement.inbox).toBe(socle.inboxStore);
  });

  it('🔴 une file qui refuse l’enfilement ne fait JAMAIS échouer l’appelant qui vient de passer la main', async () => {
    const pool = { query: async () => ({ rows: [] }) } as unknown as Pool;
    const queue = { enqueue: async (): Promise<void> => { throw new Error('pg-boss indisponible'); } };
    const socle = construireSocle({ pool, queue, config: { ...configuration, HUBSPOT_SERVICE_URL: 'http://mm-hubspot-api:8096' } });
    await expect(socle.prevenirEquipe(TENANT, WA_ID)).resolves.toBeUndefined();
  });

  /**
   * 🔴 LA LIAISON TARDIVE DU RÉPONDEUR (lot 5). Le fil se construit avant l'exécuteur, le démarreur du répondeur a
   * besoin des lancements de l'exécuteur : le socle branche le démarreur APRÈS, et le fil lève tant qu'il ne l'est
   * pas. Ce cas fait passer un message d'un espace à répondeur IA par le fil du VRAI socle : il doit atteindre le
   * démarreur (sans modèle configuré ici, il rend `indisponible` et la conversation passe à l'équipe), pas lever
   * « non branché ».
   */
  it('🔴 le socle BRANCHE le démarreur du répondeur : un message d’un espace à répondeur IA l’atteint', async () => {
    const requetes: string[] = [];
    const pool = {
      query: async (sql: string) => {
        requetes.push(sql);
        if (/from tenant_settings where tenant_id = \$1/.test(sql)) {
          return { rows: [{ mba_enabled: false, repondeur_agent_id: '22222222-2222-4222-8222-222222222222', control_handback_seconds: null }] };
        }
        if (/from phone_numbers where tenant_id = \$1/.test(sql)) return { rows: [{ id: 'pn1' }] };
        return { rows: [] };
      },
    } as unknown as Pool;
    const socle = construireSocle({ pool, queue: { enqueue: async () => {} }, config: configuration });
    await expect(socle.fil.remettreSiPersonneNeSuit(TENANT, WA_ID, 'Bonjour', { rouverte: false })).resolves.toBeUndefined();
    // Le démarreur a répondu (`indisponible`) : la conversation passe à l'équipe, avec la cause qui le dit.
    const bascule = requetes.find((q) => /update conversations/.test(q) && /'app_human'|\$3/.test(q));
    expect(bascule, 'la conversation passe à l’équipe').toBeDefined();
  });

  it('🔴 RC6 : le socle BRANCHE aussi le démarreur du scénario répondeur : un message d’un espace en mode « Scénario » l’atteint', async () => {
    const requetes: string[] = [];
    const pool = {
      query: async (sql: string) => {
        requetes.push(sql);
        if (/from tenant_settings where tenant_id = \$1/.test(sql)) {
          return { rows: [{ mba_enabled: false, repondeur_mode: 'scenario', repondeur_workflow_id: '33333333-3333-4333-8333-333333333333', repondeur_delai_scenario_s: 86400, control_handback_seconds: null }] };
        }
        if (/from phone_numbers where tenant_id = \$1/.test(sql)) return { rows: [{ id: 'pn1' }] };
        // L'espace est en Entreprise : en Base, le scénario répondeur est gelé (lot 6, B2a), et rien ne le lirait.
        if (/offre_de_l_espace\(\$1::uuid\) as offre/.test(sql)) return { rows: [{ offre: 'entreprise', entreprise_utilisateurs: null, conservation: null, dernier_fini: null }] };
        return { rows: [] };
      },
    } as unknown as Pool;
    const socle = construireSocle({ pool, queue: { enqueue: async () => {} }, config: configuration });
    await expect(socle.fil.remettreSiPersonneNeSuit(TENANT, WA_ID, 'Bonjour', { rouverte: false })).resolves.toBeUndefined();
    // Le démarreur a lu le scénario (introuvable ici : `indisponible`), donc il était branché ; l'équipe prend la suite.
    expect(requetes.some((q) => /from workflows where id = \$1/.test(q)), 'le scénario a été lu').toBe(true);
    expect(requetes.some((q) => /update conversations/.test(q)), 'la conversation passe à l’équipe').toBe(true);
  });

  /**
   * 🔴 LE SOCLE PASSE LE MAGASIN DES CAMPAGNES À LA REMISE (plan du 2026-10-30, migration 0263). Un espace en mode
   * « Équipe » ; la réponse à une campagne dont l'étage désigne un agent IA atteint le démarreur du répondeur. Le VRAI
   * `PgCampaignRepo` sur un faux pool : une méthode détachée du magasin perdrait son `this` et lèverait (`this.pool`), et
   * une lecture oubliée laisserait l'équipe répondre au nom du mode. Sans modèle configuré, le démarreur rend
   * `indisponible` : la bascule à l'équipe porte alors la cause du répondeur, jamais celle du mode « Équipe ».
   */
  it('🔴 le socle BRANCHE la lecture du répondeur de campagne : l’agent IA que désigne l’étage est démarré', async () => {
    const requetes: Array<{ sql: string; params: readonly unknown[] }> = [];
    const pool = {
      query: async (sql: string, params: readonly unknown[] = []) => {
        requetes.push({ sql, params });
        if (/from tenant_settings where tenant_id = \$1/.test(sql)) return { rows: [{ mba_enabled: false, control_handback_seconds: null }] };
        if (/from phone_numbers where tenant_id = \$1/.test(sql)) return { rows: [{ id: 'pn1' }] };
        if (/e\.repondeur is not null/.test(sql)) {
          return { rows: [{ nom: 'Rentrée', repondeur: 'agent', repondeur_agent_id: '22222222-2222-4222-8222-222222222222', premiere_reponse: true }] };
        }
        return { rows: [] };
      },
    } as unknown as Pool;
    const socle = construireSocle({ pool, queue: { enqueue: async () => {} }, config: configuration });
    await expect(socle.fil.remettreSiPersonneNeSuit(TENANT, WA_ID, 'Bonjour', { rouverte: false })).resolves.toBeUndefined();
    expect(requetes.some((q) => /e\.repondeur is not null/.test(q.sql)), 'le répondeur de la campagne a été lu').toBe(true);
    const bascule = requetes.find((q) => /update conversations/.test(q.sql) && q.params.includes('app_human'));
    expect(bascule?.params, 'la cause du répondeur, pas celle du mode « Équipe »').toContain('automatique : le répondeur automatique ne peut pas répondre');
  });

  it('🔴 le socle BRANCHE l’e-mail du paiement refusé de la formule Pro : l’option vivante choisit la variante, l’autre version se cherche par (espace, modèle, occasion), une Entreprise n’en reçoit aucun, et une offre illisible le laisse partir (relecture des lots V11, jaunes 1 et 3, et V12, jaunes 1 et 2)', async () => {
    const ADMIN = '22222222-2222-4222-8222-222222222222';
    const OPTION = {
      stripe_subscription_id: 'sub_opt', tenant_id: TENANT, livemode: false, statut: 'actif', places: 1,
      periode_fin: new Date('2026-12-01T00:00:00Z'), fin_prevue_le: null, fini_le: null, fin_raison: null,
    };
    // `panne` : la lecture de l'offre lève. Lue par le cache, elle rendrait l'Entreprise et tairait l'e-mail ; lue sans
    // cache, elle lève, l'e-mail part et le journal le dit (relecture du lot V12, jaune 1).
    const cas = [
      ['Pro avec option', 'pro', true, 'paiement_refuse_pro_option', 'paiement_refuse_pro'],
      ['Pro sans option', 'pro', false, 'paiement_refuse_pro', 'paiement_refuse_pro_option'],
      ['Entreprise', 'entreprise', true, null, null],
      ['offre illisible', 'panne', false, 'paiement_refuse_pro', 'paiement_refuse_pro_option'],
    ] as const;
    for (const [nom, offre, avecOption, attendu, autre] of cas) {
      const inserees: unknown[][] = [];
      const recherches: unknown[][] = [];
      const pool = {
        query: async (sql: string, params: unknown[] = []) => {
          // Les admins d'abord : leur requête cite aussi `offre_de_l_espace` (le rôle effectif), et ne doit pas être prise
          // pour la lecture de l'offre (relecture du lot V12, jaune 2).
          if (/from users u/.test(sql)) return { rows: [{ identity_id: ADMIN }] };
          if (/as entreprise_utilisateurs/.test(sql)) {
            if (offre === 'panne') throw new Error('base indisponible');
            return { rows: [{ offre }] };
          }
          if (/from options_credit_whatsapp where tenant_id = \$1 and fini_le is null/.test(sql)) return { rows: avecOption ? [OPTION] : [] };
          if (/select 1 from emails_produit_envois/.test(sql)) { recherches.push(params); return { rows: [], rowCount: 0 }; }
          if (/insert into emails_produit_envois/.test(sql)) { inserees.push(params); return { rows: [] }; }
          return { rows: [] };
        },
      } as unknown as Pool;
      const socle = construireSocle({ pool, queue: { enqueue: async () => {} }, config: configuration });
      const { lignes } = await capturerJournal(() => socle.paiementRefuse({ tenantId: TENANT, offre: 'pro', factureId: 'in_1' }));
      expect(inserees.map((p) => [p[0], p[1], p[2], p[3]]), nom).toEqual(attendu === null ? [] : [[TENANT, attendu, 'facture:in_1', [ADMIN]]]);
      expect(recherches, nom).toEqual(autre === null ? [] : [[TENANT, autre, 'facture:in_1']]);
      if (offre === 'panne') {
        expect(lignes, nom).toEqual(expect.arrayContaining([expect.objectContaining({ lvl: 'error', msg: 'paiement_refuse_offre_illisible', tenantId: TENANT })]));
      }
    }
  });
});

/** Les fichiers de `src/`, sans leurs commentaires : une explication qui cite le code ne compte pas. */
function sources(): Array<{ fichier: string; texte: string }> {
  const racine = fileURLToPath(new URL('../src', import.meta.url));
  const out: Array<{ fichier: string; texte: string }> = [];
  const visiter = (dossier: string): void => {
    for (const nom of readdirSync(dossier)) {
      const complet = join(dossier, nom);
      if (statSync(complet).isDirectory()) { visiter(complet); continue; }
      if (!nom.endsWith('.ts')) continue;
      const texte = readFileSync(complet, 'utf8').replace(/^\s*\/\*[\s\S]*?\*\//gm, '').replace(/^\s*\/\/.*$/gm, '');
      out.push({ fichier: `src/${relative(racine, complet).split('\\').join('/')}`, texte });
    }
  };
  visiter(racine);
  return out;
}

describe('le socle est le seul à construire ce qu il garantit', () => {
  it('🔴 aucun dépôt de contacts n est construit hors du socle : il échapperait à l annonce d opt-out', () => {
    const sites = sources().flatMap(({ fichier, texte }) => [...texte.matchAll(/new PgContactStore\(/g)].map(() => fichier));
    expect(sites).toEqual(['src/socle.ts']);
  });

  it('🔴 chaque racine n a qu UN site d appel au socle : deux appels doubleraient ses caches et leurs invalidations', () => {
    const sites = sources().flatMap(({ fichier, texte }) => [...texte.matchAll(/(?<!function )\bconstruireSocle\(/g)].map(() => fichier));
    expect(sites.sort()).toEqual(['src/index.ts', 'src/worker.ts']);
  });
});
