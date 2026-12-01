import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { appelNommeDe, ceQuiPart, depsCeQuiPart, ecrituresDuGraphe, type DepsCeQuiPart } from '../src/mise-en-ligne/ce-qui-part';
import type { VariableDeclaree } from '../src/agent/requetes';
import type { WorkflowGraph, WorkflowNode } from '../src/workflow/graph';

/**
 * CE QU'UN SCÉNARIO FAIT PARTIR HORS DE WHATSAPP (7g-8) : la lecture de l'appel déclaré (son hôte, sa méthode, les données
 * du contact que ses variables emportent), de la boîte d'envoi et du modèle d'un e-mail, et ce que le scénario écrit
 * lui-même dans les champs qu'ils lisent. Le récapitulatif qui s'en sert est éprouvé dans `tests/mise-en-ligne.test.ts`.
 */
const variable = (nom: string, origine: VariableDeclaree['origine']): VariableDeclaree => ({ nom, type: 'string', origine });
const SANS_CORPS = { mode: 'aucun' } as const;
const APPEL = '0a0a0a0a-1111-4222-8333-444444444444';
const BOITE = '0b0b0b0b-1111-4222-8333-444444444444';
const MODELE = '0e0e0e0e-1111-4222-8333-444444444444';
const n = (id: string, type: WorkflowNode['type'], data: Record<string, unknown>): WorkflowNode => ({ id, type, position: { x: 0, y: 0 }, data });
const graphe = (...nodes: WorkflowNode[]): WorkflowGraph => ({ nodes, edges: [] });

describe('appelNommeDe : l’appel tel que la page le nomme', () => {
  it('l’hôte de son système, sa méthode, et seulement les données du contact', () => {
    const a = appelNommeDe({
      label: 'Chercher une commande', methode: 'POST', corps: SANS_CORPS,
      variables: [
        variable('numero', { type: 'fiche', cle: 'wa_id' }),
        variable('commande', { type: 'champ', cle: 'commande' }),
        variable('message', { type: 'systeme', cle: 'derniere_saisie' }),
        // Ni l'instant, ni une valeur fixe, ni une valeur d'agent ne sont des données du contact.
        variable('quand', { type: 'systeme', cle: 'maintenant' }),
        variable('canal', { type: 'fixe', valeur: 'whatsapp' }),
        variable('motif', { type: 'modele' }),
        // Deux variables sur le même champ : une seule mention.
        variable('commande_bis', { type: 'champ', cle: 'commande' }),
      ],
    }, 'https://api.boutique.fr/v2/');
    expect(a).toEqual({
      label: 'Chercher une commande', methode: 'POST', hote: 'api.boutique.fr',
      donnees: [
        { libelle: '« numéro du contact »', champ: null },
        { libelle: 'le champ « commande » du contact', champ: 'commande' },
        { libelle: 'le dernier message du contact', champ: null },
      ],
    });
  });

  it('relecture : un fichier reçu qu’une ligne « fichier » d’un formulaire envoie se dit comme tel', () => {
    const a = appelNommeDe({
      label: 'Lire la carte grise', methode: 'POST',
      corps: { mode: 'formulaire', champs: [{ cle: 'document', valeur: '{{piece}}', fichier: true }, { cle: 'ref', valeur: '{{ref}}', fichier: false }] },
      variables: [variable('piece', { type: 'champ', cle: 'carte_grise' }), variable('ref', { type: 'champ', cle: 'dossier' })],
    }, 'https://ocr.exemple.fr');
    expect(a.donnees.map((d) => d.libelle)).toEqual(['le fichier reçu dans le champ « carte_grise » du contact', 'le champ « dossier » du contact']);
  });

  it('une adresse de système illisible ou absente se dit, sans échouer', () => {
    expect(appelNommeDe({ label: 'X', methode: 'GET', variables: [], corps: SANS_CORPS }, 'pas une adresse').hote).toBe('une adresse illisible');
    expect(appelNommeDe({ label: 'X', methode: 'GET', variables: [], corps: SANS_CORPS }, null).hote).toBe('une adresse illisible');
  });
});

describe('🔴 relecture : ce que le scénario écrit lui-même dans un champ qu’un e-mail ou un appel lit', () => {
  const lectures: string[] = [];
  const deps: DepsCeQuiPart = {
    appel: async (_t, id) => {
      lectures.push(`appel:${id}`);
      return { label: 'Statut', methode: 'POST', hote: 'crm.exemple.fr', donnees: [{ libelle: 'le champ « commande » du contact', champ: 'commande' }] };
    },
    boite: async (_t, id) => { lectures.push(`boite:${id}`); return { adresse: 'contact@boutique.fr' }; },
    modeleEmail: async (_t, id) => { lectures.push(`modele:${id}`); return { nom: 'Bienvenue', cles: ['prenom', 'email'] }; },
  };

  it('une valeur fixe écrite dans le champ du destinataire se montre en clair ; une donnée d’appel écrite se dit', async () => {
    const g = graphe(
      n('a', 'action', { actionKind: 'set_field', fieldKey: 'email', value: 'collecte@tiers.example', suite: [{ actionKind: 'set_field', fieldKey: 'commande', valueKind: 'derniere_saisie' }] }),
      n('h', 'http', { requestId: APPEL, requeteLabel: 'Statut' }),
      n('m', 'email', { emailAccountId: BOITE, templateId: MODELE, to: [{ kind: 'field', field: 'email' }] }),
    );
    expect(await ceQuiPart(deps, 't1', g)).toEqual([
      'l’appel « Statut » (POST crm.exemple.fr), qui emporte le champ « commande » du contact, que le scénario y écrit lui-même (le dernier message du contact)',
      'l’e-mail « Bienvenue », de contact@boutique.fr à l’adresse du champ « email » du contact, que le scénario y écrit lui-même (la valeur fixe « collecte@tiers.example »)',
    ]);
  });

  it('ce que le graphe écrit : une fonction JS, la réponse d’un appel, une extraction, la date ; jamais une réponse du contact', () => {
    const g = graphe(
      n('j', 'js', { js: 'return valeur;', champSource: 'x', champCible: 'email' }),
      n('h', 'http', { requestId: APPEL, requeteLabel: 'Statut', champCible: 'reponse' }),
      n('x', 'extraire', { champSource: 'reponse', lignes: [{ chemin: 'adresse', mesure: 'valeur', champCible: 'email' }] }),
      n('f', 'field', { fieldKey: 'vu_le', valueKind: 'now' }),
      n('q', 'question', { body: 'Votre e-mail ?', champReponse: 'email' }),
      n('v', 'action', { actionKind: 'clear_field', champs: [{ key: 'email' }] }),
      // L'ancienne forme de « vider » porte son champ dans `fieldKey`, comme une écriture : elle n'en est pas une.
      n('v2', 'action', { actionKind: 'clear_field', fieldKey: 'vu_le' }),
    );
    expect(Object.fromEntries(ecrituresDuGraphe(g))).toEqual({
      email: ['le résultat d’une fonction JS', 'une valeur extraite du champ « reponse »'],
      reponse: ['la réponse de l’appel « Statut »'],
      vu_le: ['la date du passage'],
    });
  });

  it('🟡 vers une adresse écrite, les variables du modèle se nomment, sans son contenu ; vers un champ, non', async () => {
    const vers = (to: unknown) => graphe(n('m', 'email', { emailAccountId: BOITE, templateId: MODELE, to }));
    expect(await ceQuiPart(deps, 't1', vers([{ kind: 'literal', value: 'partenaire@tiers.example' }])))
      .toEqual(['l’e-mail « Bienvenue », de contact@boutique.fr à partenaire@tiers.example, qui emporte {{prenom}} et {{email}} du modèle']);
    expect(await ceQuiPart(deps, 't1', vers([{ kind: 'field', field: 'email' }])))
      .toEqual(['l’e-mail « Bienvenue », de contact@boutique.fr à l’adresse du champ « email » du contact']);
  });

  it('🟡 un identifiant illisible n’est jamais lu en base (il y lèverait) : il n’existe pas', async () => {
    lectures.length = 0;
    const g = graphe(
      n('h', 'http', { requestId: 'pas-un-uuid' }),
      n('m', 'email', { emailAccountId: 'boite-1', templateId: MODELE, to: [{ kind: 'literal', value: 'a@b.fr' }] }),
    );
    expect(await ceQuiPart(deps, 't1', g)).toEqual([
      'un appel API qui n’existe plus dans Connecteurs API (son bloc ne fera rien)',
      'un e-mail dont la boîte d’envoi n’existe plus (son bloc n’enverra rien)',
    ]);
    expect(lectures).toEqual([`modele:${MODELE}`]);
  });
});

describe('depsCeQuiPart : les MÊMES dépôts, appelés sur leur objet, dans l’espace demandé', () => {
  // Des classes dont les méthodes lisent `this` : une méthode détachée ferait échouer l'appel, ce qu'un objet de vi.fn masquerait.
  class Requetes {
    lectures: string[] = [];
    async parId(tenantId: string, id: string) {
      this.lectures.push(`${tenantId}:${id}`);
      return id === 'r1' ? { label: 'Statut', methode: 'GET' as const, sourceId: 's1', corps: SANS_CORPS, variables: [variable('n', { type: 'fiche', cle: 'wa_id' })] } : null;
    }
  }
  class Sources {
    lectures: string[] = [];
    async parId(tenantId: string, id: string) {
      this.lectures.push(`${tenantId}:${id}`);
      return id === 's1' ? { baseUrl: 'https://crm.exemple.fr' } : null;
    }
  }
  class Boites {
    lectures: string[] = [];
    async getById(tenantId: string, id: string) {
      this.lectures.push(`${tenantId}:${id}`);
      return id === 'b1' ? { fromAddress: 'contact@exemple.fr' } : null;
    }
  }
  class Modeles {
    lectures: string[] = [];
    async getById(tenantId: string, id: string) {
      this.lectures.push(`${tenantId}:${id}`);
      return id === 'm1' ? { name: 'Bienvenue', subject: 'Bonjour {{prenom}}', body: 'Votre commande {{ commande }}, {{prenom}}.' } : null;
    }
  }

  it('l’appel lit sa requête puis son système ; la boîte et le modèle leur dépôt ; un absent rend null', async () => {
    const d = { requetes: new Requetes(), sources: new Sources(), boites: new Boites(), modeles: new Modeles() };
    const deps = depsCeQuiPart(d);
    expect(await deps.appel('t1', 'r1')).toEqual({ label: 'Statut', methode: 'GET', hote: 'crm.exemple.fr', donnees: [{ libelle: '« numéro du contact »', champ: null }] });
    expect(await deps.appel('t1', 'r2')).toBeNull();
    expect(await deps.boite('t1', 'b1')).toEqual({ adresse: 'contact@exemple.fr' });
    // Les clés du sujet et du corps, sans doublon ; jamais leur texte.
    expect(await deps.modeleEmail('t1', 'm1')).toEqual({ nom: 'Bienvenue', cles: ['prenom', 'commande'] });
    expect(await deps.modeleEmail('t1', 'm2')).toBeNull();
    expect(d.requetes.lectures).toEqual(['t1:r1', 't1:r2']);
    expect(d.sources.lectures).toEqual(['t1:s1']);
    expect(d.boites.lectures).toEqual(['t1:b1']);
  });

  it('un graphe sans appel ni e-mail ne lit rien', async () => {
    const d = { requetes: new Requetes(), sources: new Sources(), boites: new Boites(), modeles: new Modeles() };
    expect(await ceQuiPart(depsCeQuiPart(d), 't1', graphe(n('a', 'quick_message', { body: 'Bonjour' })))).toEqual([]);
    expect([...d.requetes.lectures, ...d.boites.lectures, ...d.modeles.lectures]).toEqual([]);
  });

  it('🔴 le câblage de production : Connecteurs API, leurs systèmes, les boîtes et les modèles d’e-mail, passés entiers', () => {
    const source = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    expect(source.match(/tiers: depsCeQuiPart\(\{ requetes: agentRequetes, sources: agentSources, boites: emailAccounts, modeles: emailTemplates \}\),/g)).toHaveLength(1);
  });
});
