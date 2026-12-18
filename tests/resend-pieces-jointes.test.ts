import { describe, it, expect } from 'vitest';
import { creerEnvoisResend, type FetchLike } from '../src/support/resend';
import { creerVeilleResend } from '../src/support/resend-veille';

/**
 * LES PIÈCES JOINTES D'UN E-MAIL DE SUPPORT (lot 4 du tunnel du numéro, 2026-12-18) : les captures qu'un client colle
 * dans « Écrivez-nous » partent avec le message. Resend les attend en base64, sous `attachments`.
 */
const veille = creerVeilleResend({ alerter: () => {} });
function monter() {
  const corps: Array<Record<string, unknown>> = [];
  const transport: FetchLike = async (_url, init) => {
    corps.push(JSON.parse(String(init.body)) as Record<string, unknown>);
    return { ok: true, status: 200, json: async () => ({ id: 'e1' }), headers: new Headers() } as Response;
  };
  return { resend: creerEnvoisResend('cle', 'support@messagingme.app', transport, veille), corps };
}

describe('les pièces jointes dans le client Resend', () => {
  it('🔴 deux captures partent en base64, sous leur nom et leur type', async () => {
    const { resend, corps } = monter();
    await resend.support({
      to: 'equipe@messagingme.fr', subject: 'S', text: 'T',
      piecesJointes: [
        { nom: 'capture-1.png', type: 'image/png', contenu: Buffer.from([0x89, 0x50, 0x4e, 0x47]) },
        { nom: 'capture-2.jpg', type: 'image/jpeg', contenu: Buffer.from('abc') },
      ],
    });
    expect(corps[0]!.attachments).toEqual([
      { filename: 'capture-1.png', content: Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('base64'), content_type: 'image/png' },
      { filename: 'capture-2.jpg', content: 'YWJj', content_type: 'image/jpeg' },
    ]);
  });

  it('🔴 sans pièce jointe, le corps est celui d’avant, à la clé près : aucun `attachments`, même vide', async () => {
    const { resend, corps } = monter();
    await resend.support({ to: 'equipe@messagingme.fr', subject: 'S', text: 'T' });
    await resend.support({ to: 'equipe@messagingme.fr', subject: 'S', text: 'T', piecesJointes: [] });
    for (const c of corps) expect(Object.keys(c).sort()).toEqual(['from', 'subject', 'text', 'to']);
  });
});
