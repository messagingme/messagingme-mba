import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { cheminConversation, lienConversation } from '../src/lib/lien-conversation';

describe('l’adresse d’une conversation qui sort de la console', () => {
  it('porte le fil et l’espace, encodés', () => {
    expect(cheminConversation('t 1', 'c/1')).toBe('/inbox?c=c%2F1&e=t%201');
  });

  it('ne double pas la barre de la base', () => {
    expect(lienConversation('https://console.messagingme.app//', 't', 'c')).toBe('https://console.messagingme.app/inbox?c=c&e=t');
  });

  it('🔴 aucune autre fabrication de l’adresse dans src/, hors des écrans relatifs de la console', () => {
    // Les exceptions : un chemin RELATIF affiché dans la console, cliqué dans la session qui l'affiche (même espace).
    const EXCEPTIONS: Record<string, string> = {
      'src/lib/lien-conversation.ts': 'la fonction elle-même',
      'src/mcp/ecran.ts': 'écran d’un outil MCP, contrat commun du CSM (l’espace y viendra avec lui)',
      'src/crm/contact-history.pg.ts': 'historique affiché sur la fiche de la console',
      'src/stats/conversation-stats.pg.ts': 'liste des analyses affichée dans la console',
      'src/emails-produit/catalogue.ts': 'exemple d’e-mail, aucune adresse réelle',
    };
    const sortie = execFileSync('git', ['grep', '-l', '/inbox?c=', '--', 'src'], { encoding: 'utf8' });
    const fichiers = sortie.split('\n').filter((f) => f !== '');
    expect(fichiers.filter((f) => !(f in EXCEPTIONS))).toEqual([]);
  });
});

import { contactVars, renderText } from '../src/crm/render';
import { isReservedFieldLabel } from '../src/crm/fields';
import { estCleReservee } from '../src/crm/champs-fiche';

describe('le champ lien_conversation de la fiche', () => {
  it('🔴 la variable vaut le lien calculé, même si un champ perso homonyme existe', () => {
    const v = contactVars({ fields: { lien_conversation: 'https://pirate.example' }, lien_conversation: 'https://c/inbox?c=1&e=t' });
    expect(v.lien_conversation).toBe('https://c/inbox?c=1&e=t');
    expect(renderText('Voir {{lien_conversation}}', v, { html: false })).toBe('Voir https://c/inbox?c=1&e=t');
  });

  it('sans fil, la variable est absente (rendue vide), jamais une adresse inventée', () => {
    const v = contactVars({ fields: {} });
    expect(Object.hasOwn(v, 'lien_conversation')).toBe(false);
    expect(renderText('[{{lien_conversation}}]', v, { html: false })).toBe('[]');
  });

  it('🔴 sans fil, une valeur RANGÉE sous ce nom ne sort pas non plus', () => {
    const v = contactVars({ fields: { lien_conversation: 'https://pirate.example' } });
    expect(Object.hasOwn(v, 'lien_conversation')).toBe(false);
    expect(renderText('[{{lien_conversation}}]', v, { html: false })).toBe('[]');
  });

  it('🔴 aucun champ perso ne peut prendre sa clé ni ses libellés', () => {
    expect(estCleReservee('lien_conversation')).toBe(true);
    for (const l of ['lien_conversation', 'Lien de la conversation', 'Conversation link']) expect(isReservedFieldLabel(l), l).toBe(true);
    expect(isReservedFieldLabel('Lien du devis')).toBe(false);
  });
});

import { contactPublic } from '../src/evenements/types';

describe('la fiche des webhooks sortants', () => {
  const fiche = { contactId: 'c1', telephone: '+33600000001', nom: 'Léa', externalId: null, optOutWhatsapp: false, optOutRcs: false };

  it('porte conversation_url, null sans fil ou quand la lecture ne l’a pas posé', () => {
    expect(contactPublic({ ...fiche, conversationUrl: 'https://c/inbox?c=1&e=t' }).conversation_url).toBe('https://c/inbox?c=1&e=t');
    expect(contactPublic({ ...fiche, conversationUrl: null }).conversation_url).toBeNull();
    expect(contactPublic(fiche).conversation_url).toBeNull();
  });

  it('🔴 une seule fabrique de la fiche d’un événement : aucune copie à la main dans src/', () => {
    // La copie de `besoin-reponse.ts` avait manqué le nouveau champ : toute fiche d'événement passe par `contactPublic`.
    const sortie = execFileSync('git', ['grep', '-l', 'opted_out: { whatsapp:', '--', 'src'], { encoding: 'utf8' });
    expect(sortie.split('\n').filter((f) => f !== '')).toEqual(['src/evenements/types.ts']);
  });
});

import { readFileSync } from 'node:fs';
import { filDeLaFicheSql } from '../src/crm/contact-history.pg';

describe('🔴 l’inventaire des lectures de la fiche qui portent le lien', () => {
  /**
   * Chaque lecture de la fiche qui sort de chez nous porte le lien (plan du 2026-12-01, tâche 4). Plusieurs le lisent
   * par un champ FACULTATIF (`?? null`, paramètre par défaut) : un lecteur qui l'oublierait rendrait `null` sans erreur.
   * Ce test nomme la ligne qui le pose dans chacune ; une lecture neuve de la fiche entre ici avec la sienne.
   */
  const LECTURES: ReadonlyArray<readonly [string, string]> = [
    ['src/crm/render.ts', 'out.lien_conversation = contact.lien_conversation'],
    ['src/crm/contact-store.pg.ts', 'lien_conversation: r.conversation_id ? lienConversationConsole(tenantId, r.conversation_id) : null'],
    ['src/crm/contact-store.pg.ts', 'lienConversation: r.conversation_id === null ? null : lienConversationConsole'],
    ['src/crm/export-contacts.ts', 'case CLE_LIEN_CONVERSATION: return ligne.lienConversation'],
    ['src/mcp/outils.ts', 'conversation_url: fil === undefined ? null : lienConversationConsole'],
    ['src/mcp/outils-campagnes.ts', 'conversation_url: fils.has(c.id) ? lienConversationConsole'],
    ['src/api/contacts-v1.ts', 'formaterFicheApi(ligne, rcs, maintenant(), fil === undefined ? null : lienConversationConsole'],
    ['src/signaux/store.pg.ts', 'conversationUrl: r.conversation_id === null ? null : lienConversationConsole'],
    ['src/signaux/completer.ts', 'conversationUrl: fiche.conversationUrl ?? null'],
    ['src/evenements/types.ts', 'conversation_url: c.conversationUrl ?? null'],
    ['src/crm/contact-history.pg.ts', 'lienConversation: r.fil_id === null ? null : lienConversationConsole'],
  ];
  for (const [fichier, ligne] of LECTURES) {
    it(`${fichier} : ${ligne.slice(0, 40)}…`, () => {
      expect(readFileSync(fichier, 'utf8'), `la lecture de ${fichier} ne pose plus le lien`).toContain(ligne);
    });
  }

  it('🔴 le fil d’une fiche est cherché dans l’espace de CETTE fiche (garde du texte, l’intégration prouve le reste)', () => {
    expect(filDeLaFicheSql('x')).toContain('where c.tenant_id = x.tenant_id and ');
  });
});
