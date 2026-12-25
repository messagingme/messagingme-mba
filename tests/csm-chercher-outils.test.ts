import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { config } from '../src/config';
import type { OutilExpose } from '../src/agent/llm/chat-client';
import { aSonEcran, BOUTONS_DES_EXCLUSIONS, CIBLES_DES_ECRITURES } from '../src/csm/console/cibles';
import { creerExecuteurCsm, executeurSansOutils } from '../src/csm/console/executeur';
import { ARGS_DE_SEANCE, chercherOutils, jamaisDansLaConsole, outilsDeSeanceExposes, outilsDuCsmConsole } from '../src/csm/console/outils';
import { APPELER_POUR_MONTRER, ecrireMessage, lectureDeLOutil } from '../src/csm/console/pas';
import { methode } from '../src/csm/methode';
import { borneDuResultat, RESULTAT_LIRE_OUTIL_MAX, RESULTAT_MAX } from '../src/csm/console/fil';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import { filDe, monter, ouvrir, reponse, tour } from './csm-fixtures';

/**
 * CHERCHER ET LIRE UN OUTIL (parité des deux CSM, lot 1, tâche 1.2, plan
 * `docs/superpowers/plans/2026-12-16-parite-des-deux-csm-lots-0-1.md`) : le CSM de la console ne reçoit plus que son socle ;
 * il trouve un outil hors du socle par des mots-clés (`chercher_outils`), le lit (`lire_outil`), puis l'appelle.
 */
const CATALOGUE: OutilExpose[] = OUTILS.map((o) => ({ name: o.nom, description: o.description, parameters: { type: 'object' } }));

// L'offre rendue est celle que `tools/list` annonce (lot 3 de la parité) : le Solo seulement en vente. Il l'est en production ;
// ces tests le posent, comme `tests/offre-solo.test.ts`, puis rendent la configuration.
const avant = { cle: config.STRIPE_SECRET_KEY, mois: config.STRIPE_PRIX_SOLO_MOIS, an: config.STRIPE_PRIX_SOLO_AN };
beforeEach(() => {
  config.STRIPE_SECRET_KEY = 'sk_test_chercher';
  config.STRIPE_PRIX_SOLO_MOIS = 'price_solo_mois';
  config.STRIPE_PRIX_SOLO_AN = 'price_solo_an';
});
afterEach(() => {
  config.STRIPE_SECRET_KEY = avant.cle;
  config.STRIPE_PRIX_SOLO_MOIS = avant.mois;
  config.STRIPE_PRIX_SOLO_AN = avant.an;
});

describe('🔴 chercher un outil dans le catalogue entier', () => {
  it('« campaign » trouve prepare_campaign : la plus petite offre qui l’ouvre, et son écran depuis la cartographie des campagnes', () => {
    const trouve = chercherOutils('campaign', CATALOGUE).find((o) => o.nom === 'prepare_campaign');
    expect(trouve).toMatchObject({ nom: 'prepare_campaign', offre: 'solo', ecran: true, aFaireFaire: false });
    expect(trouve!.ligne.length).toBeGreaterThan(10);
    expect(trouve!.ligne).not.toContain('\n');
    expect(aSonEcran('prepare_campaign')).toBe(true);
  });

  it('une écriture que la console ne sait pas encore montrer se trouve sans écran : à faire faire', () => {
    // Toutes ont le leur depuis le lot 12 de la parité : une écriture neuve du catalogue y passe, le temps d'avoir le sien.
    const chercher = () => chercherOutils('per recipient document', CATALOGUE).find((o) => o.nom === 'set_template_per_recipient_document');
    expect(chercher()).toMatchObject({ ecran: true, aFaireFaire: false });
    const table = CIBLES_DES_ECRITURES as Record<string, unknown>;
    const lecteur = table.set_template_per_recipient_document;
    delete table.set_template_per_recipient_document;
    try {
      expect(chercher()).toMatchObject({ ecran: false, aFaireFaire: false });
      expect(aSonEcran('set_template_per_recipient_document')).toBe(false);
    } finally {
      table.set_template_per_recipient_document = lecteur;
    }
    expect(chercherOutils('widget', CATALOGUE).find((o) => o.nom === 'update_widget')).toMatchObject({ ecran: true, aFaireFaire: false });
    expect(chercherOutils('contact field', CATALOGUE).find((o) => o.nom === 'set_contact_field')).toMatchObject({ ecran: true, aFaireFaire: false });
  });

  it('« delete contacts » trouve delete_contacts, à faire faire par la personne (une exclusion de sécurité)', () => {
    expect(chercherOutils('delete contacts', CATALOGUE).find((o) => o.nom === 'delete_contacts')).toMatchObject({ aFaireFaire: true });
  });

  it('une lecture n’a pas d’écran à ouvrir : elle s’appelle telle quelle', () => {
    expect(chercherOutils('find contacts clicked', CATALOGUE).find((o) => o.nom === 'find_contacts')).toMatchObject({ ecran: true, aFaireFaire: false });
  });

  it('les résultats sont bornés, les plus pertinents d’abord, et des mots sans rapport ne trouvent rien', () => {
    expect(chercherOutils('contact', CATALOGUE, 3)).toHaveLength(3);
    expect(chercherOutils('contact', CATALOGUE).length).toBeLessThanOrEqual(8);
    expect(chercherOutils('create scenario', CATALOGUE)[0]?.nom).toBe('create_scenario');
    expect(chercherOutils('zzzqqq', CATALOGUE)).toEqual([]);
  });

  it('ses arguments refusent deux caractères ou moins, et plus de 200', () => {
    expect(ARGS_DE_SEANCE.chercher_outils.safeParse({ mots: 'ab' }).success).toBe(false);
    expect(ARGS_DE_SEANCE.chercher_outils.safeParse({ mots: 'abc' }).success).toBe(true);
    expect(ARGS_DE_SEANCE.chercher_outils.safeParse({ mots: 'a'.repeat(201) }).success).toBe(false);
    expect(ARGS_DE_SEANCE.lire_outil.safeParse({ nom: '' }).success).toBe(false);
    const exposes = outilsDeSeanceExposes().map((o) => o.name);
    expect(exposes).toEqual(expect.arrayContaining(['chercher_outils', 'lire_outil']));
  });
});

describe('🔴 le catalogue entier, à côté de la liste du socle', () => {
  it('l’exécuteur rend tous les outils de `tools/list`, pas seulement ceux de la console', async () => {
    const bouchon = (): unknown => new Proxy(function () {} as never, {
      get: (_c, p) => (typeof p === 'symbol' || p === 'then' ? undefined : bouchon()),
      apply: () => bouchon(),
    });
    const ex = creerExecuteurCsm(bouchon() as DepsMcp);
    const catalogue = (await ex.catalogue()).map((o) => o.name);
    expect(catalogue).toEqual(expect.arrayContaining(['prepare_campaign', 'delete_contacts', ...outilsDuCsmConsole()]));
    expect(catalogue.length).toBe(OUTILS.length);
    expect(await executeurSansOutils.catalogue()).toEqual([]);
  });
});

describe('🔴 les outils de séance chercher_outils et lire_outil, dans le pas', () => {
  it('chercher rend les noms, la ligne, l’offre en clair, l’écran et le « à faire faire »', async () => {
    const m = monter();
    const qui = await ouvrir(m);
    m.reponses.push(reponse(null, [{ nom: 'chercher_outils', args: { mots: 'campaign' } }]), reponse('Trouvé.'));
    await ecrireMessage(m.deps, qui, 'Une campagne', null);
    await tour(m, qui);
    const r = (await filDe(m, qui)).find((e) => e.role === 'outil');
    expect(r).toMatchObject({ outil: 'chercher_outils', erreur: false });
    const lu = JSON.parse(r!.role === 'outil' ? r!.resultat ?? '' : '') as { outils: Array<Record<string, unknown>> };
    expect(lu.outils.find((o) => o.nom === 'prepare_campaign')).toMatchObject({ offre: 'Solo', ecran: true, a_faire_faire: false });
    expect(lu.outils.find((o) => o.nom === 'prepare_campaign')).not.toHaveProperty('geste');
    expect(m.appelsOutils).toEqual([]);
  });

  it('🔴 décision 3 : une exclusion dont la console sait montrer le bouton dit son écran et son bouton ; une autre, non', async () => {
    const m = monter();
    const qui = await ouvrir(m);
    m.reponses.push(reponse(null, [{ nom: 'chercher_outils', args: { mots: 'delete tag' } }]),
      reponse(null, [{ nom: 'chercher_outils', args: { mots: 'start whatsapp connection' } }]),
      reponse(null, [{ nom: 'chercher_outils', args: { mots: 'control campaign' } }]), reponse('Trouvé.'));
    await ecrireMessage(m.deps, qui, 'Supprimez', null);
    await tour(m, qui);
    const [etiquettes, numero, campagnes] = (await filDe(m, qui)).filter((e) => e.role === 'outil')
      .map((e) => JSON.parse(e.role === 'outil' ? e.resultat ?? '' : '') as { outils: Array<Record<string, unknown>> });
    expect(etiquettes!.outils.find((o) => o.nom === 'delete_tag')).toMatchObject({
      a_faire_faire: true, ecran: false, geste: { ecran: '/tags', bouton: 'Supprimer' },
    });
    expect(etiquettes!.outils.find((o) => o.nom === 'delete_tag')!.geste).not.toHaveProperty('si');
    expect(numero!.outils.find((o) => o.nom === 'start_whatsapp_connection')).toMatchObject({ a_faire_faire: true });
    expect(numero!.outils.find((o) => o.nom === 'start_whatsapp_connection')).not.toHaveProperty('geste');
    // Un outil permis dont UN geste est sans retour : l'outil reste dans la main du CSM, son arrêt se fait faire.
    expect(campagnes!.outils.find((o) => o.nom === 'control_campaign')).toMatchObject({
      a_faire_faire: false, ecran: true, geste: { ecran: '/campaigns', bouton: 'Arrêter', si: { action: 'stop' } },
    });
  });

  it('lire rend la description entière et les paramètres d’un outil connu ; refuse un nom inconnu', async () => {
    const m = monter();
    const qui = await ouvrir(m);
    m.reponses.push(
      reponse(null, [{ nom: 'lire_outil', args: { nom: 'prepare_campaign' } }]),
      reponse(null, [{ nom: 'lire_outil', args: { nom: 'inconnu_du_catalogue' } }]),
      reponse('Lu.'),
    );
    await ecrireMessage(m.deps, qui, 'Lisez', null);
    await tour(m, qui);
    const sorties = (await filDe(m, qui)).filter((e) => e.role === 'outil');
    const description = OUTILS.find((o) => o.nom === 'prepare_campaign')!.description;
    expect(sorties[0]).toMatchObject({ outil: 'lire_outil', erreur: false });
    expect(sorties[0]!.role === 'outil' ? sorties[0]!.resultat : '').toContain(description.slice(0, 80));
    expect(sorties[1]).toMatchObject({ outil: 'lire_outil', erreur: true });
    expect(sorties[1]!.role === 'outil' ? sorties[1]!.resultat : '').toContain('inconnu_du_catalogue');
  });
});

/**
 * Essai 417 rejoué en production : demandé de créer un webhook sortant, le CSM a lu l'outil, vu « à faire faire », ouvert
 * l'écran par `emmener`, et entouré l'entrée du menu au lieu de l'encadré à remplir. L'appel seul entoure le bon endroit.
 */
describe('🔴 un outil à faire faire dont la console sait montrer le bouton s’appelle quand même, et le CSM le lit', () => {
  it('lire_outil le dit pour chacun d’eux, et pour eux seuls', () => {
    const dits = CATALOGUE.filter((o) => lectureDeLOutil(o).includes(APPELER_POUR_MONTRER)).map((o) => o.name).sort();
    const attendus = Object.keys(BOUTONS_DES_EXCLUSIONS).filter((n) => jamaisDansLaConsole(n)).sort();
    expect(dits).toEqual(attendus);
    expect(dits).toContain('create_webhook_endpoint');
    // Sans bouton (`EXCLUSIONS_SANS_BOUTON`), l'appel ne montre rien : `emmener` reste le chemin.
    expect(dits).not.toContain('start_whatsapp_connection');
  });

  it('la consigne et la description d’appeler_outil disent la même chose', () => {
    expect(methode('console')).toMatch(/S’il porte un `geste`,\s+appelez-le quand même : rien ne part/);
    expect(outilsDeSeanceExposes().find((o) => o.name === 'appeler_outil')!.description)
      .toContain('s’il porte un `geste`, son appel ouvre l’écran');
  });

  it('appelé, il ne part pas : l’écran s’ouvre, l’encadré à remplir s’entoure, et le lien à écrire est rendu', async () => {
    const m = monter();
    const qui = await ouvrir(m);
    m.reponses.push(
      reponse(null, [{ nom: 'appeler_outil', args: { nom: 'create_webhook_endpoint', arguments: { url: 'https://exemple.fr/w' } } }]),
      reponse('À vous.'),
    );
    await ecrireMessage(m.deps, qui, 'Créez mon webhook sortant', null);
    await tour(m, qui);
    const e = (await filDe(m, qui)).find((x) => x.role === 'outil');
    expect(e).toMatchObject({ emmener: '/developers/evenements', montrer: 'evt-nouvelle-adresse' });
    expect(e?.role === 'outil' ? e.resultat : '').toContain('(objet:creation:webhook_sortant)');
    expect(m.appelsOutils).toEqual([]);
  });
});

/**
 * Demandé par Julien le 2026-12-09, relevé en production le 2026-12-23 : à « comment lui envoyer mon devis en PDF ? », le CSM
 * expliquait le trombone mais ouvrait une Inbox sans conversation, et n'y entourait rien.
 */
describe('🔴 écrire à un contact reste le geste de la personne, et le CSM lui montre où', () => {
  const ID = '0b0e6f3e-7a55-4c57-9d3b-3a5d5c0f8a11';
  const montre = async (nom: string, args: Record<string, unknown>) => {
    const m = monter();
    const qui = await ouvrir(m);
    m.reponses.push(reponse(null, [{ nom: 'appeler_outil', args: { nom, arguments: args } }]), reponse('À vous.'));
    await ecrireMessage(m.deps, qui, 'Envoyez-lui mon devis', null);
    await tour(m, qui);
    const e = (await filDe(m, qui)).find((x) => x.role === 'outil');
    return { m, e, resultat: e?.role === 'outil' ? e.resultat ?? '' : '' };
  };

  it('un fichier : rien ne part, la conversation s’ouvre, le trombone s’entoure, et le CSM lit quand le geste marche', async () => {
    const { m, e, resultat } = await montre('send_message', { conversation_id: ID, message: { type: 'document', document: { link: 'https://exemple.fr/d.pdf' } } });
    expect(m.appelsOutils).toEqual([]);
    expect(e).toMatchObject({ erreur: true, emmener: `/inbox?c=${ID}`, montrer: `conversation-joindre-${ID}` });
    expect(resultat).toContain(`[« Joindre un fichier »](objet:conversation_joindre:${ID})`);
    expect(resultat).toContain('écrit à un contact');
    expect(resultat).toContain('window_open');
    // Jamais la raison des suppressions et des secrets : elle ferait dire au CSM une chose fausse.
    expect(resultat).not.toContain('touche un accès ou un secret');
  });

  it('un texte : la barre de réponse, et rien ne part non plus', async () => {
    const { m, e, resultat } = await montre('reply_in_open_window', { conversation_id: ID, text: 'Bonjour' });
    expect(m.appelsOutils).toEqual([]);
    expect(e).toMatchObject({ emmener: `/inbox?c=${ID}`, montrer: `conversation-repondre-${ID}` });
    expect(resultat).toContain('la barre de réponse, dont le bouton « Envoyer »');
  });

  it('la méthode de la console le dit ; Claude Code, qui envoie lui-même, ne le lit pas', () => {
    expect(methode('console')).toMatch(/`send_message` \(un fichier\) ou `reply_in_open_window` \(un texte\)/);
    expect(methode('claude_code')).not.toContain('`send_message` (un fichier)');
  });
});

describe('🔴 la borne de lire_outil, la sienne (jaune du lot 1, mesuré)', () => {
  /** Le catalogue tel que `tools/list` le rend au CSM : les vraies descriptions et les vrais schémas. */
  const catalogueReel = async (): Promise<OutilExpose[]> => {
    const bouchon = (): unknown => new Proxy(function () {} as never, {
      get: (_c, p) => (typeof p === 'symbol' || p === 'then' ? undefined : bouchon()),
      apply: () => bouchon(),
    });
    return creerExecuteurCsm(bouchon() as DepsMcp).catalogue();
  };

  it('🔴 une lecture trouvée dit le nom de ses paramètres, une écriture non : elle se lit d’abord (essai 435, `q` deviné pour `query`)', async () => {
    const reel = await catalogueReel();
    expect(chercherOutils('search contacts', reel).find((o) => o.nom === 'search_contacts')?.parametres).toBe('query, limit');
    expect(chercherOutils('setup state', reel).find((o) => o.nom === 'get_setup_state')?.parametres).toBe('aucun');
    expect(chercherOutils('create scenario', reel)[0]).not.toHaveProperty('parametres');
  });

  it('chaque outil du catalogue tient sous elle ; prepare_campaign, le plus gros, dépasse la borne d’un résultat ordinaire', async () => {
    const tailles = (await catalogueReel()).map((o) => [o.name, lectureDeLOutil(o).length] as const).sort((a, b) => b[1] - a[1]);
    expect(tailles.filter(([, n]) => n >= RESULTAT_LIRE_OUTIL_MAX)).toEqual([]);
    expect(tailles[0]![0]).toBe('prepare_campaign');
    // La mesure qui a fait poser cette borne : coupé à 24 000, son schéma perdait ses derniers paramètres.
    expect(tailles[0]![1]).toBeGreaterThan(RESULTAT_MAX);
    expect(borneDuResultat('lire_outil')).toBe(RESULTAT_LIRE_OUTIL_MAX);
    expect(borneDuResultat('get_setup_state')).toBe(RESULTAT_MAX);
  });

  it('🔴 dans le pas, lire_outil de prepare_campaign arrive entier : ni coupé, ni « relisez avec un filtre »', async () => {
    const m = monter();
    const catalogue = await catalogueReel();
    m.deps.outils.catalogue = async () => catalogue;
    const qui = await ouvrir(m);
    m.reponses.push(reponse(null, [{ nom: 'lire_outil', args: { nom: 'prepare_campaign' } }]), reponse('Lu.'));
    await ecrireMessage(m.deps, qui, 'Lisez', null);
    await tour(m, qui);
    const lu = (await filDe(m, qui)).find((e) => e.role === 'outil');
    const texte = lu?.role === 'outil' ? lu.resultat ?? '' : '';
    expect(texte).not.toContain('tronqué');
    expect(texte.length).toBeGreaterThan(RESULTAT_MAX);
    expect(JSON.parse(texte)).toMatchObject({ nom: 'prepare_campaign', parametres: { type: 'object' } });
  });
});
