import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';

/**
 * L'INVENTAIRE DES E-MAILS D'UNE CONVERSATION (migration 0394). Ils vivent dans leur propre table pour que la fenêtre de 24 heures,
 * l'agent IA, l'analyse, les statistiques, l'API publique et HubSpot ne les voient pas PAR CONSTRUCTION : tous lisent
 * `conversation_messages`. Un fichier de plus qui nomme ces tables rend ce test rouge, et se justifie ici.
 */
const RACINE = new URL('../src/', import.meta.url);
const fichiers = (dossier: URL, prefixe = 'src/'): string[] => readdirSync(dossier, { withFileTypes: true }).flatMap((e) => (
  e.isDirectory() ? fichiers(new URL(`${e.name}/`, dossier), `${prefixe}${e.name}/`) : e.name.endsWith('.ts') ? [`${prefixe}${e.name}`] : []));
const lire = (f: string): string => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const quiNomment = (motif: RegExp): string[] => fichiers(RACINE).filter((f) => motif.test(lire(f))).sort();

describe('l’inventaire des e-mails d’une conversation', () => {
  it('🔴 les deux tables ne sont nommées que par leur magasin et par l’Inbox (le fil de l’écran, l’effacement, la réunion du Live Chat)', () => {
    expect(quiNomment(/conversation_emails|email_fils/)).toEqual(['src/email/fils.pg.ts', 'src/inbox/store.pg.ts']);
  });

  it('🔴 « un e-mail attend quelqu’un » ne se lit que par l’Inbox et sa cloche : ni la fenêtre de 24 heures, ni un scénario, ni l’agent IA', () => {
    expect(quiNomment(/email_a_traiter_le/)).toEqual(['src/email/fils.pg.ts', 'src/inbox/guet.pg.ts', 'src/inbox/store.pg.ts']);
  });

  it('🔴 « le dernier message est un e-mail » se lit par un seul fragment, que les relances et l’Inbox de HubSpot emploient', () => {
    expect(quiNomment(/email_dernier_le/)).toEqual(['src/email/dernier-message.ts', 'src/email/fils.pg.ts', 'src/inbox/store.pg.ts']);
    expect(quiNomment(/dernierMessageHorsEmail\(/)).toEqual(['src/analysis/passages-hubspot.ts', 'src/hubspot/inbox.ts']);
  });

  it('🔴 un e-mail entre par une seule porte et sort par deux : le bloc d’un scénario et la réponse de l’équipe', () => {
    expect(quiNomment(/\.inscrireRecu\(/)).toEqual(['src/email/entrant.ts']);
    expect(quiNomment(/\.inscrireEnvoi\(/)).toEqual(['src/email/aller-retour.ts', 'src/inbox/envoi-operateur.ts']);
  });

  it('🔴 la porte ne passe par aucune file et n’émet aucun événement d’automation : un e-mail reçu ne déclenche rien (décision du 2026-12-27)', () => {
    for (const f of ['src/email/entrant.ts', 'src/http/webhook-email.ts', 'src/email/fils.pg.ts']) {
      expect(lire(f), f).not.toMatch(/enqueue\(|\.publier|emettre|from '\.\.\/(queue|automation|evenements|hubspot|analysis|agent)\//);
    }
  });
});
