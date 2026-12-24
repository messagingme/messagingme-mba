import { describe, expect, it, vi } from 'vitest';
import { emailInvitation, emailReinitialisation } from '../src/auth/emails-compte';
import { AdressesDesEspaces } from '../src/agences/adresses';
import { couleurDesBoutons, expediteur, refusChezLAgence, type Signature } from '../src/agences/signature';
import { creerEnvoisResend } from '../src/support/resend';
import { LANGUES } from '../web/lib/partage/langues';

/**
 * AUCUN E-MAIL DU CLIENT D'UNE AGENCE NE PORTE NOTRE NOM (marque blanche, lot 2), en-têtes compris. Un e-mail de compte neuf
 * envoyé à une personne d'un espace entre ici.
 */
const PAUL: Signature = { nom: 'Paul & <Fils>', couleur: '#ffee00', logo: 'https://api.agences.exemple/marque/logo/a.png', support: 'aide@paul.exemple', domaine: 'agences.exemple' };
const NEUTRE: Signature = { nom: 'Agence Paul', couleur: null, logo: null, support: null, domaine: 'agences.exemple' };
const NOUS = /messaging ?me|engage ?me/i;
const invitation = { inviterName: 'Paul', inviterEmail: 'paul@paul.exemple', workspaceName: 'Boutique Marie', role: 'admin', acceptUrl: 'https://paul.agences.exemple/invite/j' };

describe('les e-mails de compte, au nom d’une agence', () => {
  it('🔴 dans chaque langue, ni notre nom, ni notre logo, ni Google ; sans agence, rien ne change', () => {
    for (const langue of LANGUES) {
      for (const s of [PAUL, NEUTRE]) {
        for (const m of [emailInvitation(langue, invitation, s), emailInvitation(langue, { role: 'agent', acceptUrl: 'https://x.exemple/' }, s), emailReinitialisation(langue, 'https://paul.agences.exemple/reset/j', s)]) {
          const tout = `${m.subject}\n${m.text}\n${m.html}`;
          expect(tout, `${langue} ${m.subject}`).not.toMatch(NOUS);
          expect(tout).not.toMatch(/google/i);
          expect(m.html).not.toContain('<Fils>');
          expect(m.html).toContain(s === PAUL ? 'Paul &amp; &lt;Fils&gt;' : 'Agence Paul');
        }
      }
      expect(emailInvitation(langue, invitation)).toEqual(emailInvitation(langue, invitation, null));
      expect(emailInvitation(langue, invitation).subject).toMatch(/Messaging Me/);
    }
  });

  it('🔴 l’expéditeur est sous le domaine neutre, les réponses vont à l’agence, et son nom ne sort pas de l’en-tête', async () => {
    const appels: Array<Record<string, unknown>> = [];
    const envois = creerEnvoisResend('cle', 'nous@messagingme.exemple', async (_u, i) => {
      appels.push(JSON.parse(String(i.body)) as Record<string, unknown>);
      return new Response('{"id":"e"}', { status: 200 });
    }, { apresEnvoi: () => {}, apresRefus: () => {} } as never);
    await envois.produit({ to: 'm@x.exemple', subject: 's', text: 't' }, PAUL);
    await envois.produit({ to: 'm@x.exemple', subject: 's', text: 't', replyTo: 'marie@x.exemple' }, PAUL);
    await envois.produit({ to: 'm@x.exemple', subject: 's', text: 't' }, null);
    expect(appels.map((a) => [a.from, a.reply_to])).toEqual([
      ['"Paul &  Fils" <ne-pas-repondre@agences.exemple>', 'aide@paul.exemple'],
      ['"Paul &  Fils" <ne-pas-repondre@agences.exemple>', 'marie@x.exemple'],
      ['Messaging Me <nous@messagingme.exemple>', undefined],
    ]);
    expect(expediteur({ ...PAUL, nom: 'A" <pirate@x.exemple>\r\nBcc: z' })).toBe('"A   pirate@x.exemple   Bcc: z" <ne-pas-repondre@agences.exemple>');
  });

  it('un bouton se lit sur une couleur trop claire, foncée', () => {
    expect(couleurDesBoutons(PAUL)).toMatch(/^#[0-9a-f]{6}$/);
    expect(couleurDesBoutons(PAUL)).not.toBe('#ffee00');
  });
});

describe('le refus d’une offre, chez le client d’une agence', () => {
  it('🔴 la phrase qui vend notre formule et donne notre adresse tombe', () => {
    const url = 'https://console.messagingme.exemple/offre';
    expect(refusChezLAgence({ error: `Votre offre ne comprend pas les agents IA. Passez en Pro : ${url}`, code: 'plan_feature_unavailable', upgradeUrl: url }, 'https://paul.agences.exemple')).toEqual({
      error: 'Votre offre ne comprend pas les agents IA. Voyez avec votre agence.', code: 'plan_feature_unavailable', upgradeUrl: 'https://paul.agences.exemple/offre',
    });
  });
});

describe('la console de chaque espace, sans attendre', () => {
  it('🔴 un marchand a celle de son agence dès le démarrage, tout autre espace la nôtre ; sans domaine, la base n’est pas lue', async () => {
    const query = vi.fn(async () => ({ rows: [{ id: 'a1', sous_domaine: 'paul' }, { id: 'a2', sous_domaine: null }] }));
    const base = { APP_URL: 'https://console.nous.exemple', PUBLIC_API_URL: 'https://api.nous.exemple' };
    let console_: ((t: string) => string) | null = null;
    await new AdressesDesEspaces({ query } as never, { ...base, DOMAINE_AGENCES: '' }).suivre((f) => { console_ = f; });
    expect([console_, query.mock.calls.length]).toEqual([null, 0]);
    await new AdressesDesEspaces({ query } as never, { ...base, DOMAINE_AGENCES: 'agences.exemple' }).suivre((f) => { console_ = f; });
    expect(['A1', 'a2', 'a3'].map((t) => console_!(t))).toEqual(['https://paul.agences.exemple', 'https://connexion.agences.exemple', 'https://console.nous.exemple']);
    await expect(new AdressesDesEspaces({ query: async () => { throw new Error('panne'); } } as never, { ...base, DOMAINE_AGENCES: 'agences.exemple' }).suivre(() => {})).rejects.toThrow('panne');
  });
});
