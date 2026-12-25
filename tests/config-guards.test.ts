import { describe, it, expect, afterEach } from 'vitest';
import { schema } from '../src/config';
import { poolOptions, maintenanceOptions, notifyOptions } from '../src/queue/pgboss';

/**
 * Gardes de démarrage (bloc 0 du PLAN.md). Ces règles BLOQUENT le boot : une erreur ici couche la production
 * au déploiement suivant. D'où des tests qui vérifient les deux sens, refus ET acceptation, et pas seulement
 * que « ça throw » : un fail-fast trop large est aussi dangereux qu'un fail-fast absent.
 *
 * On parse le SCHÉMA (et non `config`, figé à l'import) sur un environnement fabriqué.
 */

// Environnement de production MINIMAL et valide : le socle sur lequel on retire une variable à la fois.
const prodEnv = {
  DATABASE_URL: 'postgres://user:pass@host:5432/db',
  META_APP_SECRET: 'x'.repeat(32),
  AUTH_SECRET: 'y'.repeat(32),
};
const asProd = () => { process.env.NODE_ENV = 'production'; };
const errPaths = (r: { success: boolean; error?: { issues: Array<{ path: PropertyKey[] }> } }): string[] =>
  r.success ? [] : (r.error?.issues ?? []).map((i) => String(i.path[0]));

// RESTAURER la valeur d'entrée, ne pas la réécrire en dur : `src/config` parse à l'IMPORT, donc un
// NODE_ENV=production qui fuiterait vers un autre fichier de test le ferait échouer au chargement de module,
// avec un message qui ne pointerait pas ici. Isolé par le pool `forks` de vitest aujourd'hui, pas demain.
const originalNodeEnv = process.env.NODE_ENV;
afterEach(() => { process.env.NODE_ENV = originalNodeEnv; });

describe('gardes de config en production', () => {
  /**
   * 🔴 LE JETON DES PUBLICITÉS PERMET DE DÉPENSER L'ARGENT DU CLIENT CHEZ META. Sans clé de
   * chiffrement, il serait gardé en clair ou la connexion planterait au premier client. La garde est
   * la même que celle de l'inscription WhatsApp, et pour la même raison.
   */
  it('META_ADS_CONFIG_ID sans ENCRYPTION_KEY -> refusé, en nommant la clé', () => {
    asProd();
    const r = schema.safeParse({ ...prodEnv, META_ADS_CONFIG_ID: '1058398247092403' });
    expect(r.success).toBe(false);
    expect(errPaths(r)).toContain('ENCRYPTION_KEY');
  });

  it('META_ADS_CONFIG_ID AVEC une clé de 64 hex -> accepté (le fail-fast ne bloque pas une prod valide)', () => {
    asProd();
    expect(schema.safeParse({ ...prodEnv, META_ADS_CONFIG_ID: '1058398247092403', ENCRYPTION_KEY: 'a'.repeat(64) }).success).toBe(true);
  });

  it('⚠️ vide -> accepté SANS clé : la fonctionnalité est simplement éteinte, et rien ne doit bloquer', () => {
    asProd();
    expect(schema.safeParse({ ...prodEnv, META_ADS_CONFIG_ID: '' }).success).toBe(true);
  });

  it('environnement complet -> accepté (le fail-fast ne bloque pas une prod valide)', () => {
    asProd();
    expect(schema.safeParse(prodEnv).success).toBe(true);
  });

  it('DATABASE_URL vide -> refusé, en nommant la variable', () => {
    asProd();
    const r = schema.safeParse({ ...prodEnv, DATABASE_URL: '' });
    expect(r.success).toBe(false);
    expect(errPaths(r)).toContain('DATABASE_URL');
  });

  it('META_APP_SECRET vide -> refusé (sinon 100 % des webhooks Meta partent en 403 en silence)', () => {
    asProd();
    const r = schema.safeParse({ ...prodEnv, META_APP_SECRET: '' });
    expect(r.success).toBe(false);
    expect(errPaths(r)).toContain('META_APP_SECRET');
  });

  it('hors production -> les deux gardes sont inertes (ergonomie du dev, aucune variable requise)', () => {
    process.env.NODE_ENV = 'test';
    expect(schema.safeParse({}).success).toBe(true);
  });

  it('les gardes préexistantes ne sont pas affaiblies : AUTH_SECRET faible reste refusé', () => {
    asProd();
    expect(schema.safeParse({ ...prodEnv, AUTH_SECRET: 'dev-insecure-change-me' }).success).toBe(false);
    expect(schema.safeParse({ ...prodEnv, AUTH_SECRET: 'court' }).success).toBe(false);
  });

  it('Salesforce : une seule moitié de la clé d’app -> refusé ; la paire exige ENCRYPTION_KEY ; rien -> inerte', () => {
    // Une moitié demanderait des jetons refusés, mis sur le dos des orgs des clients ; sans clé de chiffrement, le
    // secret de chaque org ne pourrait pas être gardé et la connexion planterait au premier client.
    asProd();
    const cle = { ENCRYPTION_KEY: 'a'.repeat(64) };
    expect(errPaths(schema.safeParse({ ...prodEnv, ...cle, SALESFORCE_CLIENT_ID: 'id' }))).toContain('SALESFORCE_CLIENT_SECRET');
    expect(errPaths(schema.safeParse({ ...prodEnv, ...cle, SALESFORCE_CLIENT_SECRET: 's' }))).toContain('SALESFORCE_CLIENT_SECRET');
    expect(errPaths(schema.safeParse({ ...prodEnv, SALESFORCE_CLIENT_ID: 'id', SALESFORCE_CLIENT_SECRET: 's' }))).toContain('ENCRYPTION_KEY');
    expect(schema.safeParse({ ...prodEnv, ...cle, SALESFORCE_CLIENT_ID: 'id', SALESFORCE_CLIENT_SECRET: 's' }).success).toBe(true);
    expect(schema.safeParse(prodEnv).success).toBe(true);
  });

  it('Salesforce : la version du package est un identifiant 04t, ou rien', () => {
    expect(schema.safeParse({ SALESFORCE_PACKAGE_VERSION: '04tQL00000abcdeYAB' }).success).toBe(true);
    expect(schema.safeParse({ SALESFORCE_PACKAGE_VERSION: '' }).success).toBe(true);
    expect(schema.safeParse({ SALESFORCE_PACKAGE_VERSION: 'https://login.salesforce.com/packaging/installPackage.apexp?p0=04t' }).success).toBe(false);
  });

  it('la solution du partenaire (lot E du Crédit WhatsApp) : des chiffres, ou rien ; les espaces d’un copier-coller sont retirées', () => {
    // Une valeur fausse ouvrirait la fenêtre de Meta avec un identifiant qui n'existe pas : refusée au démarrage.
    const lue = schema.safeParse({ META_SOLUTION_ID: ' 1234567890123456 \n' });
    expect(lue.success && lue.data.META_SOLUTION_ID).toBe('1234567890123456');
    expect(schema.safeParse({ META_SOLUTION_ID: '' }).success).toBe(true);
    const absente = schema.safeParse({});
    expect(absente.success && absente.data.META_SOLUTION_ID).toBe('');
    expect(schema.safeParse({ META_SOLUTION_ID: 'sol-1234' }).success).toBe(false);
    expect(schema.safeParse({ META_SOLUTION_ID: '1234 5678' }).success).toBe(false);
  });

  it('🔴 la clé du Gateway SANS modèle d’agent -> refusée, en nommant les deux variables', () => {
    // Le piège exact qu'on ferait au déploiement : poser la clé, oublier les modèles. Le code retombe alors
    // sur `LLM_MODEL`, qui est l'identifiant de l'ANALYSE de conversation servie EN DIRECT par Anthropic
    // (`claude-haiku-4-5`), alors que le Gateway attend un identifiant préfixé (`zai/glm-4.7-flash`). Rien ne
    // le dirait à la création d'un agent : ça se verrait au premier vrai contact, en pleine conversation.
    asProd();
    const r = schema.safeParse({ ...prodEnv, AI_GATEWAY_API_KEY: 'vck_test' });
    expect(r.success).toBe(false);
    expect(errPaths(r)).toContain('AGENT_MODEL');
    expect(errPaths(r)).toContain('AGENT_SETUP_MODEL');
    // Une seule des deux ne suffit pas non plus.
    expect(errPaths(schema.safeParse({ ...prodEnv, AI_GATEWAY_API_KEY: 'vck_test', AGENT_MODEL: 'zai/glm-4.7-flash' }))).toContain('AGENT_SETUP_MODEL');
  });

  it('🔴 le jeton Vercel SANS l’équipe -> refusé, et l’inverse aussi', () => {
    // `POST /v1/api-keys` exige le `teamId` en paramètre. Avec le jeton seul, CHAQUE provisionnement
    // échouerait ; et comme la création d'agent REFUSE quand elle échoue, plus aucun client ne pourrait
    // créer d'agent. Une panne totale du produit pour une variable oubliée au déploiement.
    asProd();
    const cle = { ENCRYPTION_KEY: 'a'.repeat(64) };
    expect(errPaths(schema.safeParse({ ...prodEnv, ...cle, VERCEL_API_TOKEN: 'jeton' }))).toContain('VERCEL_TEAM_ID');
    expect(errPaths(schema.safeParse({ ...prodEnv, ...cle, VERCEL_TEAM_ID: 'team_x' }))).toContain('VERCEL_API_TOKEN');
    expect(schema.safeParse({ ...prodEnv, ...cle, VERCEL_API_TOKEN: 'jeton', VERCEL_TEAM_ID: 'team_x' }).success).toBe(true);
  });

  it('🔴 la clé Stripe SANS le secret du webhook -> refusé, et l’inverse aussi (relecture du 2026-09-29)', () => {
    // La clé seule laisse des clients payer sans qu'aucun webhook ne les crédite jamais : de l'argent encaissé,
    // jamais crédité. Le secret seul monte un webhook qui ignore le mode de la clé. Les deux se posent ensemble.
    // Les deux valeurs sont fabriquées (aucune vraie clé ici), préfixe compris.
    asProd();
    const cleStripe = ['rk', 'live', 'x'.repeat(24)].join('_');
    const secret = ['whsec', 'y'.repeat(24)].join('_');
    expect(errPaths(schema.safeParse({ ...prodEnv, STRIPE_SECRET_KEY: cleStripe }))).toContain('STRIPE_WEBHOOK_SECRET');
    expect(errPaths(schema.safeParse({ ...prodEnv, STRIPE_WEBHOOK_SECRET: secret }))).toContain('STRIPE_SECRET_KEY');
    expect(schema.safeParse({ ...prodEnv, STRIPE_SECRET_KEY: cleStripe, STRIPE_WEBHOOK_SECRET: secret }).success).toBe(true);
    expect(schema.safeParse(prodEnv).success).toBe(true);
  });

  it('🔴 Google Sheets : le secret exige son client OAuth, et le numéro du projet est un nombre (plan du 2026-12-04)', () => {
    // Un secret sans identifiant ne rafraîchirait aucun jeton : chaque écriture d'une Sheet échouerait au journal. Valeurs
    // fabriquées, aucune vraie clé ici.
    asProd();
    const secret = ['GOCSPX', 'x'.repeat(28)].join('-');
    expect(errPaths(schema.safeParse({ ...prodEnv, GOOGLE_CLIENT_SECRET: secret }))).toContain('GOOGLE_CLIENT_SECRET');
    expect(schema.safeParse({ ...prodEnv, GOOGLE_CLIENT_ID: '123-abc.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: secret }).success).toBe(true);
    expect(errPaths(schema.safeParse({ ...prodEnv, GOOGLE_PROJECT_NUMBER: 'projet-123' }))).toContain('GOOGLE_PROJECT_NUMBER');
    expect(schema.safeParse({ ...prodEnv, GOOGLE_PROJECT_NUMBER: '123456789012' }).success).toBe(true);
    expect(schema.safeParse(prodEnv).success).toBe(true);
  });

  it('🔴 la page de réservation de l’équipe ne fait JAMAIS refuser le démarrage, même mal saisie (4.6 a)', () => {
    // Un bouton ne vaut pas une panne : une adresse invalide est ignorée et dite au journal (`src/index.ts`), jamais refusée ici.
    asProd();
    for (const lien of ['', 'https://rdv.exemple.test/equipe', 'http://rdv.exemple.test/equipe', 'n’importe quoi', `https://x.test/${'a'.repeat(600)}`]) {
      expect(schema.safeParse({ ...prodEnv, CSM_LIEN_RENDEZ_VOUS: lien }).success, lien.slice(0, 40)).toBe(true);
    }
  });

  it('🔴 la ligne du partenaire : adresse https, émetteur et secret ensemble, ou aucun (plan du 2026-11-12)', () => {
    // Valeurs fabriquées : aucune vraie adresse ni vrai secret du partenaire dans le dépôt.
    asProd();
    const ligne = { LIGNE_PARTENAIRE_URL: 'https://ligne.exemple.test/credit-line', LIGNE_PARTENAIRE_EMETTEUR: 'emetteur', LIGNE_PARTENAIRE_SECRET: 'z'.repeat(64) };
    expect(schema.safeParse({ ...prodEnv, ...ligne }).success).toBe(true);
    expect(errPaths(schema.safeParse({ ...prodEnv, ...ligne, LIGNE_PARTENAIRE_SECRET: '' }))).toContain('LIGNE_PARTENAIRE_URL');
    expect(errPaths(schema.safeParse({ ...prodEnv, LIGNE_PARTENAIRE_URL: ligne.LIGNE_PARTENAIRE_URL }))).toContain('LIGNE_PARTENAIRE_URL');
    expect(errPaths(schema.safeParse({ ...prodEnv, ...ligne, LIGNE_PARTENAIRE_URL: 'http://ligne.exemple.test/credit-line' }))).toContain('LIGNE_PARTENAIRE_URL');
    expect(errPaths(schema.safeParse({ ...prodEnv, ...ligne, LIGNE_PARTENAIRE_SECRET: 'court' }))).toContain('LIGNE_PARTENAIRE_SECRET');
    expect(schema.safeParse(prodEnv).success).toBe(true);
  });

  it('🔴 les deux prix du Pro se posent ensemble (lot 6, B1) : un seul ouvrirait une périodicité et pas l’autre', () => {
    asProd();
    expect(errPaths(schema.safeParse({ ...prodEnv, STRIPE_PRIX_PRO_MOIS: 'price_mois' }))).toContain('STRIPE_PRIX_PRO_AN');
    expect(errPaths(schema.safeParse({ ...prodEnv, STRIPE_PRIX_PRO_AN: 'price_an' }))).toContain('STRIPE_PRIX_PRO_MOIS');
    expect(schema.safeParse({ ...prodEnv, STRIPE_PRIX_PRO_MOIS: 'price_mois', STRIPE_PRIX_PRO_AN: 'price_an' }).success).toBe(true);
  });

  it('🔴 les deux prix du siège se posent ensemble (spec offres v2, livraison 7) : un Pro de l’autre formule n’aurait pas le sien', () => {
    asProd();
    expect(errPaths(schema.safeParse({ ...prodEnv, STRIPE_PRIX_SIEGE_MOIS: 'price_siege_mois' }))).toContain('STRIPE_PRIX_SIEGE_AN');
    expect(errPaths(schema.safeParse({ ...prodEnv, STRIPE_PRIX_SIEGE_AN: 'price_siege_an' }))).toContain('STRIPE_PRIX_SIEGE_MOIS');
    expect(schema.safeParse({ ...prodEnv, STRIPE_PRIX_SIEGE_MOIS: 'price_siege_mois', STRIPE_PRIX_SIEGE_AN: 'price_siege_an' }).success).toBe(true);
  });

  it('🔴 les deux prix du pack de contacts se posent ensemble (2026-11-24) : un Pro de l’autre formule n’aurait pas le sien', () => {
    asProd();
    expect(errPaths(schema.safeParse({ ...prodEnv, STRIPE_PRIX_PACK_CONTACTS_MOIS: 'price_pack_mois' }))).toContain('STRIPE_PRIX_PACK_CONTACTS_AN');
    expect(errPaths(schema.safeParse({ ...prodEnv, STRIPE_PRIX_PACK_CONTACTS_AN: 'price_pack_an' }))).toContain('STRIPE_PRIX_PACK_CONTACTS_MOIS');
    expect(schema.safeParse({ ...prodEnv, STRIPE_PRIX_PACK_CONTACTS_MOIS: 'price_pack_mois', STRIPE_PRIX_PACK_CONTACTS_AN: 'price_pack_an' }).success).toBe(true);
  });

  it('🔴 les quatre prix du Crédit WhatsApp se posent ensemble (lot 2) : une offre sans prix serait un bouton en 503', () => {
    asProd();
    const quatre = { STRIPE_PRIX_WA_50: 'price_50', STRIPE_PRIX_WA_100: 'price_100', STRIPE_PRIX_WA_250: 'price_250', STRIPE_PRIX_WA_500: 'price_500' };
    expect(schema.safeParse({ ...prodEnv, ...quatre }).success).toBe(true);
    expect(schema.safeParse(prodEnv).success).toBe(true);
    for (const manquant of Object.keys(quatre)) {
      const trois = { ...quatre, [manquant]: '' };
      expect(errPaths(schema.safeParse({ ...prodEnv, ...trois })), manquant).toContain('STRIPE_PRIX_WA_50');
    }
    expect(errPaths(schema.safeParse({ ...prodEnv, STRIPE_PRIX_WA_500: 'price_500' }))).toContain('STRIPE_PRIX_WA_50');
  });

  it('🔴 le stockage objet des médias : les cinq variables ensemble ou aucune, et un point d’accès https sans chemin', () => {
    // Un réglage partiel ferait échouer chaque dépôt et chaque lecture d'un fichier au bucket, en plein service.
    asProd();
    const objets = {
      OBJETS_POINT_ACCES: 'https://s3.nl-ams.scw.cloud', OBJETS_REGION: 'nl-ams', OBJETS_BUCKET: 'mm-medias-prod',
      OBJETS_CLE: 'cle-fabriquee', OBJETS_SECRET: 'secret-fabrique',
    };
    expect(schema.safeParse({ ...prodEnv, ...objets }).success).toBe(true);
    expect(schema.safeParse(prodEnv).success).toBe(true);
    expect(errPaths(schema.safeParse({ ...prodEnv, ...objets, OBJETS_SECRET: '' }))).toContain('OBJETS_SECRET');
    expect(errPaths(schema.safeParse({ ...prodEnv, OBJETS_BUCKET: 'mm-medias-prod' }))).toContain('OBJETS_POINT_ACCES');
    for (const pointAcces of ['http://s3.nl-ams.scw.cloud', 'https://s3.nl-ams.scw.cloud/mm-medias-prod', 's3.nl-ams.scw.cloud']) {
      expect(errPaths(schema.safeParse({ ...prodEnv, ...objets, OBJETS_POINT_ACCES: pointAcces }))).toContain('OBJETS_POINT_ACCES');
    }
  });

  it('🔴 le provisionnement SANS clé de chiffrement -> refusé', () => {
    // Sans elle, la clé Gateway d'un client finirait en clair dans la base, ou l'écriture échouerait au
    // premier agent créé. Les deux sont inacceptables, et aucun des deux ne se voit avant la production.
    asProd();
    const r = schema.safeParse({ ...prodEnv, VERCEL_API_TOKEN: 'jeton', VERCEL_TEAM_ID: 'team_x' });
    expect(errPaths(r)).toContain('ENCRYPTION_KEY');
  });

  it('les deux modèles posés avec la clé -> accepté ; et SANS clé, rien n’est exigé', () => {
    // Le fail-fast doit rester borné : une instance qui n'a pas câblé l'agent (la plupart) ne doit pas être
    // obligée de déclarer des modèles qu'elle n'utilisera jamais.
    asProd();
    expect(schema.safeParse({ ...prodEnv, AI_GATEWAY_API_KEY: 'vck_test', AGENT_MODEL: 'zai/glm-4.7-flash', AGENT_SETUP_MODEL: 'zai/glm-4.7' }).success).toBe(true);
    expect(schema.safeParse(prodEnv).success).toBe(true);
  });
});

describe('les devises en vente (DEVISES_EN_VENTE)', () => {
  const lire = (v?: string) => schema.safeParse({ ...prodEnv, ...(v === undefined ? {} : { DEVISES_EN_VENTE: v }) });

  it('absente : l’euro seul ; une liste se lit sans égard aux espaces ni à la casse', () => {
    expect(lire().data?.DEVISES_EN_VENTE).toEqual(['eur']);
    expect(lire(' EUR, usd ,try,').data?.DEVISES_EN_VENTE).toEqual(['eur', 'usd', 'try']);
  });

  it('🔴 une devise inconnue, ou une liste sans l’euro : refus au démarrage', () => {
    for (const v of ['eur,chf', 'usd,gbp', '']) expect(errPaths(lire(v)), v).toContain('DEVISES_EN_VENTE');
  });
});

describe('l’analyse des conversations a un prix connu', () => {
  // Un Business la paie sur son Crédit IA : un modèle sans prix (`src/analysis/cout.ts`) serait gratuit en silence.
  const analyse = (modele: string) => schema.safeParse({ ...prodEnv, CONVERSATION_ANALYSIS_ENABLED: 'true', LLM_API_KEY: 'k', LLM_MODEL: modele });
  it('🔴 un modèle sans prix est refusé, celui de la production passe', () => {
    asProd();
    expect(errPaths(analyse('un-modele-sans-prix'))).toContain('LLM_MODEL');
    expect(errPaths(analyse('claude-haiku-4-5'))).not.toContain('LLM_MODEL');
  });
});

describe('budget de connexions Postgres', () => {
  it('les plafonds sont BORNÉS par défaut : sans eux, pg et pg-boss prennent 10 chacun, sans regarder la base', () => {
    const c = schema.parse({});
    // On n'assène pas la constante exacte (ça ne testerait que la relecture du littéral) : ce qui compte est
    // qu'un plafond existe, qu'il reste sous la contrainte RÉELLE, et que l'attente ne soit jamais illimitée.
    // Chaque service fixe les siens (`ops/scaleway/`), instanciés PAR PROCESS : ces défauts ne sont qu'un repli, qui doit
    // rester petit. Le vrai budget (la somme des services dans la base) est tenu par tests/deploy-scaleway.test.ts.
    expect(c.DB_POOL_MAX).toBeGreaterThan(0);
    expect(c.DB_POOL_MAX).toBeLessThanOrEqual(8);
    expect(c.PGBOSS_MAX).toBeGreaterThan(0);
    expect(c.PGBOSS_MAX).toBeLessThan(8);
    // 0 = attente ILLIMITÉE : c'est précisément ce qui figeait l'API sans trace. Ne doit jamais être le défaut.
    expect(c.DB_CONN_TIMEOUT_MS).toBeGreaterThan(0);
  });

  it('surchargeables par l’environnement (coercition depuis des chaînes)', () => {
    const c = schema.parse({ DB_POOL_MAX: '5', PGBOSS_MAX: '4', DB_CONN_TIMEOUT_MS: '2000' });
    expect(c.DB_POOL_MAX).toBe(5);
    expect(c.PGBOSS_MAX).toBe(4);
    expect(c.DB_CONN_TIMEOUT_MS).toBe(2000);
  });
});

/**
 * `poolOptions` est le CÂBLAGE réel du plafond vers pg-boss. Le tester est ce qui distingue un vrai test d'un
 * faux témoin : sans ces cas, on pourrait revenir à `opts.max ? ...` ou retirer l'option sans rien casser.
 */
describe('poolOptions (options de pool passées à pg-boss)', () => {
  it('max: 0 est TRANSMIS : c’est une valeur explicite, pas une absence', () => {
    // Le piège que corrige `!== undefined` : `opts.max ? ...` rendrait `{}` ici, et pg-boss reprendrait
    // son défaut de 10 connexions alors que l'appelant en demandait zéro.
    expect(poolOptions({ max: 0 })).toEqual({ max: 0 });
  });

  it('une option ABSENTE reste absente (pg-boss applique son propre défaut, on ne le devine pas)', () => {
    expect(poolOptions({})).toEqual({});
    expect(poolOptions({ max: 2 })).toEqual({ max: 2 });
  });

  it('transmet les deux plafonds ensemble', () => {
    expect(poolOptions({ max: 2, connectionTimeoutMillis: 8000 })).toEqual({ max: 2, connectionTimeoutMillis: 8000 });
  });

  it('connectionTimeoutMillis: 0 est transmis tel quel (même piège que max)', () => {
    expect(poolOptions({ connectionTimeoutMillis: 0 })).toEqual({ connectionTimeoutMillis: 0 });
  });
});

/**
 * `maintenanceOptions` est le câblage qui a fermé la fuite d'egress du 2026-08-17 (deux instances pg-boss par
 * service, toutes deux en supervision, maintenance « flow » toutes les 5 s). Sans ces cas, retirer `supervise:
 * false` de l'API ou rebrancher le cron ne casserait rien et la facture repartirait en silence.
 */
describe('maintenanceOptions (bruit de l’instance pg-boss sur la base)', () => {
  it('coupe le cron pg-boss INCONDITIONNELLEMENT (aucun boss.schedule dans ce repo)', () => {
    expect(maintenanceOptions({})).toEqual({ schedule: false });
  });

  it('supervise: false est TRANSMIS (valeur explicite, même piège que max: 0)', () => {
    // `opts.supervise ? ...` rendrait `{schedule:false}` ici, et l'API se remettrait à superviser sans bruit.
    expect(maintenanceOptions({ supervise: false })).toEqual({ schedule: false, supervise: false });
  });

  it('une absence reste une absence (pg-boss garde son défaut : le worker supervise)', () => {
    expect(maintenanceOptions({})).not.toHaveProperty('supervise');
    expect(maintenanceOptions({ flowIntervalSeconds: 60 })).toEqual({ schedule: false, flowIntervalSeconds: 60 });
  });

  it('transmet les deux réglages ensemble', () => {
    expect(maintenanceOptions({ supervise: false, flowIntervalSeconds: 60 })).toEqual({
      schedule: false,
      supervise: false,
      flowIntervalSeconds: 60,
    });
  });
});

/**
 * `notifyOptions` est le câblage de l'écouteur LISTEN/NOTIFY, qui ouvre une connexion DÉDIÉE. Même piège que
 * les deux fonctions ci-dessus : `opts.ecouteNotifications ? ...` avalerait un `false` explicite, ce qui est
 * ici parfaitement bénin (pg-boss a le même défaut) mais deviendrait faux le jour où le défaut de pg-boss
 * change. On ne devine pas le défaut d'une dépendance, on le laisse s'appliquer.
 */
describe('notifyOptions (écouteur LISTEN/NOTIFY de l’instance)', () => {
  it('une absence reste une absence : pg-boss applique son propre défaut', () => {
    expect(notifyOptions({})).toEqual({});
    expect(notifyOptions({})).not.toHaveProperty('useListenNotify');
  });

  it('l’écoute demandée est TRANSMISE', () => {
    expect(notifyOptions({ ecouteNotifications: true })).toEqual({ useListenNotify: true });
  });

  it('un refus EXPLICITE est transmis tel quel (même piège que max: 0)', () => {
    expect(notifyOptions({ ecouteNotifications: false })).toEqual({ useListenNotify: false });
  });
});


describe('les deux chaînes de connexion désignent la MÊME base', () => {
  /**
   * 🔴 Cette garde vient d'un incident réel du 2026-09-02. Un banc de charge a été monté en surchargeant
   * `DATABASE_URL` vers une base jetable, mais `APP_DATABASE_URL` est resté sur la PRODUCTION par héritage du
   * fichier d'environnement. Le worker a donc tourné à cheval sur DEUX bases : ses files d'un côté, ses
   * balayages de l'autre. Aucun dégât ce jour-là, par chance : aucune campagne vivante à reprendre. Avec une
   * campagne en cours, le balayage de reprise l'aurait relancée en `DRY_RUN` et aurait marqué de VRAIS
   * destinataires comme envoyés, sans qu'aucun message ne parte.
   */
  it('🔴 des hôtes DIFFÉRENTS sont refusés, quel que soit l’environnement', () => {
    const r = schema.safeParse({
      DATABASE_URL: 'postgres://u:p@banc-pg:5432/banc',
      APP_DATABASE_URL: 'postgres://u:p@aws-1-eu-west-2.pooler.supabase.com:6543/postgres',
    });
    expect(errPaths(r)).toContain('APP_DATABASE_URL');
  });

  it('🔴 le même hôte sur des PORTS différents est ACCEPTÉ : c’est le montage de production', () => {
    // L'autre sens, et il compte autant : session en 5432, transaction en 6543. Une garde qui refuserait ça
    // empêcherait la production de démarrer, ce qui serait pire que le défaut qu'elle corrige.
    const r = schema.safeParse({
      DATABASE_URL: 'postgres://u:p@aws-1-eu-west-2.pooler.supabase.com:5432/postgres',
      APP_DATABASE_URL: 'postgres://u:p@aws-1-eu-west-2.pooler.supabase.com:6543/postgres',
    });
    expect(errPaths(r)).not.toContain('APP_DATABASE_URL');
  });

  it('`APP_DATABASE_URL` vide reste accepté : c’est le repli documenté sur DATABASE_URL', () => {
    const r = schema.safeParse({ DATABASE_URL: 'postgres://u:p@host:5432/db', APP_DATABASE_URL: '' });
    expect(errPaths(r)).not.toContain('APP_DATABASE_URL');
  });
});

describe('le domaine des agences (DOMAINE_AGENCES)', () => {
  it('🔴 un nom nu, en minuscules ; le worker le porte sans l’accès Vercel', () => {
    const lire = (v: string) => schema.safeParse({ DATABASE_URL: 'postgres://user:pass@host:5432/db', DOMAINE_AGENCES: v });
    expect(lire('Agences.exemple').data?.DOMAINE_AGENCES).toBe('agences.exemple');
    for (const v of ['https://agences.exemple', 'agences.exemple/', '*.agences.exemple', 'agences']) expect(errPaths(lire(v)), v).toEqual(['DOMAINE_AGENCES']);
  });
});

/**
 * LA SECONDE ADRESSE DE L'OAUTH. Vide partout, donc éteinte ; à moitié posée ou mal écrite, Claude y recevrait une
 * ressource ou une page de consentement fausse, sans aucune erreur chez nous : refusée au démarrage.
 */
describe('la seconde adresse publique (PUBLIC_API_URL_SECONDE, APP_URL_SECONDE)', () => {
  const base = { DATABASE_URL: 'postgres://u:p@host:5432/db', PUBLIC_API_URL: 'https://api.exemple.test', APP_URL: 'https://console.exemple.test' };
  const posee = { ...base, PUBLIC_API_URL_SECONDE: 'https://api.neutre.test', APP_URL_SECONDE: 'https://console.neutre.test' };

  it('vides, ou posées ensemble : accepté', () => {
    expect(errPaths(schema.safeParse(base))).toEqual([]);
    expect(errPaths(schema.safeParse(posee))).toEqual([]);
    expect(errPaths(schema.safeParse({ ...posee, PUBLIC_API_URL_SECONDE: 'https://api.neutre.test/' }))).toEqual([]);
  });

  it('🔴 une seule des deux : refusé, en nommant celle qui manque', () => {
    expect(errPaths(schema.safeParse({ ...posee, APP_URL_SECONDE: '' }))).toEqual(['APP_URL_SECONDE']);
    expect(errPaths(schema.safeParse({ ...posee, PUBLIC_API_URL_SECONDE: '' }))).toEqual(['PUBLIC_API_URL_SECONDE']);
  });

  it('🔴 autre chose qu’une adresse https nue : refusé', () => {
    for (const mauvaise of ['http://api.neutre.test', 'api.neutre.test', 'https://api.neutre.test/mcp', 'https://api.neutre.test?x=1', 'https://u:p@api.neutre.test', 'https://API.neutre.test']) {
      expect(errPaths(schema.safeParse({ ...posee, PUBLIC_API_URL_SECONDE: mauvaise })), mauvaise).toEqual(['PUBLIC_API_URL_SECONDE']);
      expect(errPaths(schema.safeParse({ ...posee, APP_URL_SECONDE: mauvaise })), mauvaise).toEqual(['APP_URL_SECONDE']);
    }
  });

  it('🔴 sans PUBLIC_API_URL lisible : refusé, la seconde n’aurait pas de principale', () => {
    for (const principale of ['', 'api.exemple.test']) {
      expect(errPaths(schema.safeParse({ ...posee, PUBLIC_API_URL: principale })), principale).toEqual(['PUBLIC_API_URL_SECONDE']);
    }
  });

  it('🔴 la même adresse pour l’API et la console : refusé', () => {
    expect(errPaths(schema.safeParse({ ...posee, APP_URL_SECONDE: 'https://api.neutre.test' }))).toEqual(['APP_URL_SECONDE']);
  });

  it('🔴 l’hôte de la principale : refusé, la seconde ne serait jamais lue', () => {
    expect(errPaths(schema.safeParse({ ...posee, PUBLIC_API_URL_SECONDE: 'https://api.exemple.test' }))).toEqual(['PUBLIC_API_URL_SECONDE']);
    expect(errPaths(schema.safeParse({ ...posee, APP_URL_SECONDE: 'https://console.exemple.test' }))).toEqual(['APP_URL_SECONDE']);
  });
});
