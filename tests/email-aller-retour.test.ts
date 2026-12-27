import { describe, expect, it, vi } from 'vitest';
import { envoyerMailDuBloc, type DepsAllerRetour } from '../src/email/aller-retour';
import { adresseDeReponse, jetonDeLAdresse } from '../src/email/fils.pg';
import type { SmtpMessage } from '../src/email/smtp';

const JETON = '0123456789abcdefghjkmnpqrst';
const REPONSE = `reponse+${JETON}@reponses.exemple.test`;

function monter(over: Partial<DepsAllerRetour> = {}, echec?: (m: SmtpMessage) => boolean) {
  const partis: SmtpMessage[] = [];
  const fils = { ouvrir: vi.fn(async () => JETON), inscrireEnvoi: vi.fn(async () => 'e1') };
  const deps: DepsAllerRetour = { rangeLesReponses: async () => true, domaine: async () => 'reponses.exemple.test', fils, ...over };
  const send = async (m: SmtpMessage): Promise<void> => {
    if (echec?.(m)) throw new Error('refusé');
    partis.push(m);
  };
  const envoyer = (adresses: string[], message: { subject: string; text?: string; html?: string } = { subject: 'Devis', text: 'Mardi ?' }, emailDuContact: string | null = 'lea@exemple.fr') =>
    envoyerMailDuBloc(deps, send, { tenantId: 't', waId: '336', emailAccountId: 'b', adresses, emailDuContact, message });
  return { partis, fils, envoyer };
}

describe('le mail d’un scénario et son adresse de réponse', () => {
  it('au contact seul : son adresse de réponse, et l’envoi inscrit dans sa conversation', async () => {
    const m = monter();
    await m.envoyer(['Lea@Exemple.fr']);
    expect(m.partis).toEqual([{ to: 'Lea@Exemple.fr', replyTo: REPONSE, subject: 'Devis', text: 'Mardi ?' }]);
    expect(m.fils.ouvrir).toHaveBeenCalledWith('t', '336', 'b', 'Devis');
    expect(m.fils.inscrireEnvoi).toHaveBeenCalledWith(JETON, { sujet: 'Devis', texte: 'Mardi ?', origine: 'scenario', operateur: null });
  });

  it('🔴 les autres destinataires ne reçoivent jamais l’adresse du contact', async () => {
    const m = monter();
    await m.envoyer(['equipe@boutique.test', 'lea@exemple.fr', 'copie@boutique.test']);
    expect(m.partis).toEqual([
      { to: 'lea@exemple.fr', replyTo: REPONSE, subject: 'Devis', text: 'Mardi ?' },
      { to: 'equipe@boutique.test', bcc: ['copie@boutique.test'], subject: 'Devis', text: 'Mardi ?' },
    ]);
  });

  it.each([
    ['la boîte ne range pas les réponses', { rangeLesReponses: async () => false }, 'lea@exemple.fr'],
    ['le contact n’est pas parmi les destinataires', {}, 'autre@exemple.fr'],
    ['la fiche n’a pas d’e-mail', {}, null],
  ] as const)('envoi inchangé quand %s', async (_nom, over, emailDuContact) => {
    const m = monter(over);
    await m.envoyer(['lea@exemple.fr', 'copie@boutique.test'], undefined, emailDuContact);
    expect(m.partis).toEqual([{ to: 'lea@exemple.fr', bcc: ['copie@boutique.test'], subject: 'Devis', text: 'Mardi ?' }]);
    expect(m.fils.ouvrir).not.toHaveBeenCalled();
  });

  it('🔴 une base muette n’empêche pas le mail de partir, avant comme après l’envoi', async () => {
    const journal = vi.spyOn(console, 'error').mockImplementation(() => {});
    const avant = monter({ fils: { ouvrir: async () => { throw new Error('base'); }, inscrireEnvoi: async () => 'x' } });
    await avant.envoyer(['lea@exemple.fr']);
    expect(avant.partis).toEqual([{ to: 'lea@exemple.fr', subject: 'Devis', text: 'Mardi ?' }]);
    const apres = monter({ fils: { ouvrir: async () => JETON, inscrireEnvoi: async () => { throw new Error('base'); } } });
    await apres.envoyer(['lea@exemple.fr']);
    expect(apres.partis).toHaveLength(1);
    journal.mockRestore();
  });

  it('un envoi refusé remonte, et rien ne s’inscrit', async () => {
    const m = monter({}, () => true);
    await expect(m.envoyer(['lea@exemple.fr'])).rejects.toThrow('refusé');
    expect(m.fils.inscrireEnvoi).not.toHaveBeenCalled();
  });

  it('un modèle HTML part en HTML, et s’inscrit en texte', async () => {
    const m = monter();
    await m.envoyer(['lea@exemple.fr'], { subject: 'Devis', html: '<p>Bonjour <b>Léa</b></p><p>Mardi ?</p>' });
    expect(m.partis[0]!.html).toContain('<b>');
    expect(m.fils.inscrireEnvoi).toHaveBeenCalledWith(JETON, expect.objectContaining({ texte: 'Bonjour Léa\nMardi ?' }));
  });
});

it('🔴 la réception coupée sur l’instance (domaine vide) : le mail part comme avant, à tous ensemble, et aucun fil ne s’ouvre', async () => {
  const m = monter({ domaine: async () => null });
  await m.envoyer(['lea@exemple.fr', 'ventes@boutique.test']);
  expect(m.partis).toEqual([{ to: 'lea@exemple.fr', bcc: ['ventes@boutique.test'], subject: 'Devis', text: 'Mardi ?' }]);
  expect(m.fils.ouvrir).not.toHaveBeenCalled();
  expect(m.fils.inscrireEnvoi).not.toHaveBeenCalled();
});

it('l’adresse de réponse et son jeton se relisent, quels que soient la casse et le domaine', () => {
  expect(adresseDeReponse(JETON, 'reponses.exemple.test')).toBe(REPONSE);
  expect(jetonDeLAdresse(REPONSE.toUpperCase())).toBe(JETON);
  expect(jetonDeLAdresse(`<${REPONSE}>`)).toBe(JETON);
  expect(REPONSE.split('@')[0]!.length).toBeLessThanOrEqual(64);
  for (const a of ['reponse@reponses.exemple.test', `reponse+${JETON}x@x`, `reponse+${JETON.slice(1)}@x`, `autre+${JETON}@x`, '']) expect(jetonDeLAdresse(a), a).toBeNull();
});
