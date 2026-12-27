import { test, expect } from './aide/test';

/**
 * LES E-MAILS DANS UNE CONVERSATION (2026-12-27) : la réponse d'un contact à l'e-mail d'un scénario s'affiche dans son fil, et l'équipe
 * lui répond par e-mail. Ce que seul l'écran peut montrer : ce qu'un opérateur lit d'un e-mail (l'objet, le texte neuf, l'historique
 * replié, les pièces), que le bouton n'existe que quand il y a quelqu'un à qui répondre, fenêtre de 24 heures ouverte ou fermée, et
 * ce qui part au serveur.
 */
const SESSION = { token: 'e2e-token', email: 'admin@e2e.test', role: 'admin', tenantId: 't-e2e' };
const CONV = {
  id: 'c1', waId: '33600000001', profileName: 'Alice', lastPreview: 'Re: Votre devis',
  lastMessageAt: '2026-12-27T10:00:00Z', controlOwner: 'app_workflow', unread: false, curseur: '2026-12-27T10:00:00Z', signaleeMain: false,
};
const WHATSAPP = { id: 'm1', direction: 'in', type: 'text', body: 'Bonjour', buttonPayload: null, channel: 'whatsapp', createdAt: '2026-12-27T08:00:00Z' };
const ENVOYE = {
  id: '11111111-1111-4111-8111-111111111111', direction: 'out', type: 'email', channel: 'email', body: 'Voici votre devis.', buttonPayload: null,
  createdAt: '2026-12-27T09:00:00Z', email: { sujet: 'Votre devis', expediteur: null, texteEntier: null, pieces: [] },
};
const RECU = {
  id: '22222222-2222-4222-8222-222222222222', direction: 'in', type: 'email', channel: 'email', body: 'Oui pour mardi, merci.', buttonPayload: null,
  createdAt: '2026-12-27T10:00:00Z',
  email: {
    sujet: 'Re: Votre devis', expediteur: 'alice@exemple.fr',
    texteEntier: 'Oui pour mardi, merci.\n\nLe 27 déc. 2026, Support a écrit :\n> Voici votre devis.',
    pieces: [{ nom: 'bon-de-commande.pdf', type: 'document' }, { nom: 'archive.exe', refus: 'type' }],
  },
};

async function monter(page: import('@playwright/test').Page, o: { messages: unknown[]; fenetre?: boolean; refus?: { statut: number; error: string } }) {
  const partis: Array<Record<string, unknown>> = [];
  const messages = [...o.messages];
  await page.addInitScript((s) => window.localStorage.setItem('mba.session', JSON.stringify(s)), SESSION);
  await page.route('**/api/backend/**', async (route) => {
    const req = route.request();
    const url = req.url();
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (/\/emails\/22222222-2222-4222-8222-222222222222\/pieces\/0$/.test(url)) return route.fulfill({ status: 200, contentType: 'application/pdf', body: Buffer.from('%PDF-1.4 faux') });
    if (req.method() === 'POST' && url.endsWith('/c1/reply-email')) {
      if (o.refus) return json({ error: o.refus.error, code: 'email_not_sent' }, o.refus.statut);
      const corps = (req.postDataJSON() ?? {}) as Record<string, unknown>;
      partis.push(corps);
      messages.push({ ...ENVOYE, id: '33333333-3333-4333-8333-333333333333', body: String(corps.text), createdAt: '2026-12-27T10:05:00Z', senderName: 'Jean Test', email: { ...ENVOYE.email, sujet: 'Re: Votre devis' } });
      return json({ ok: true, messageId: 'email:c1', journal: 'recorded' });
    }
    if (/\/conversations\/counts/.test(url)) return json({ tout: 1, aTraiter: 1, signalees: 0, archivees: 0, traitees: 0, nonAffectees: 1, parMembre: [] });
    if (/\/c1\/messages/.test(url)) return json({ messages, windowOpen: o.fenetre !== false, controlOwner: 'app_workflow' });
    if (/\/conversations\?|\/conversations$/.test(url)) return json({ conversations: [CONV] });
    if (url.includes('/users')) return json({ users: [] });
    if (url.includes('/unread-count')) return json({ count: 0 });
    if (url.endsWith('/me')) return json({ email: SESSION.email, name: 'Jean Test', role: 'admin' });
    return json({});
  });
  await page.goto('/inbox');
  await page.getByRole('button', { name: /Ouvrir la conversation|Open conversation/ }).first().click();
  // La bulle porte aussi son heure : on attend le texte DANS le fil, pas un élément qui ne contiendrait que lui.
  await expect(page.getByTestId('fil-messages')).toContainText('Bonjour');
  return { partis };
}

test('🔴 un e-mail reçu se lit dans le fil : son objet, son texte neuf, l’historique replié, ses pièces', async ({ page }) => {
  await monter(page, { messages: [WHATSAPP, ENVOYE, RECU] });
  const recu = page.getByTestId(`email-${RECU.id}`);
  await expect(recu).toContainText('Re: Votre devis');
  await expect(recu).toContainText('alice@exemple.fr');
  await expect(recu).toContainText('Oui pour mardi, merci.');
  // L'historique cité redit le message d'au-dessus : replié tant qu'on ne le demande pas.
  await expect(recu).not.toContainText('Support a écrit');
  await page.getByTestId(`email-entier-${RECU.id}`).click();
  await expect(recu).toContainText('Support a écrit');
  // Un e-mail envoyé n'a rien à déplier, et ne montre pas d'expéditeur.
  await expect(page.getByTestId(`email-entier-${ENVOYE.id}`)).toHaveCount(0);
  await expect(page.getByTestId('message-email')).toHaveCount(2);

  // La pièce gardée se télécharge sous son nom ; la pièce refusée reste nommée, avec sa raison, sans bouton.
  const telechargement = page.waitForEvent('download');
  await page.getByTestId(`email-piece-${RECU.id}-0`).click();
  expect((await telechargement).suggestedFilename()).toBe('bon-de-commande.pdf');
  await expect(page.getByTestId(`email-piece-refusee-${RECU.id}-1`)).toContainText('archive.exe');
  await expect(page.getByTestId(`email-piece-refusee-${RECU.id}-1`)).toContainText('type de fichier non accepté');
  await expect(page.getByTestId(`email-piece-${RECU.id}-1`)).toHaveCount(0);
});

test('🔴 « Répondre par e-mail » dit à qui et sous quel objet, envoie le texte, et la réponse rejoint le fil', async ({ page }) => {
  const { partis } = await monter(page, { messages: [WHATSAPP, ENVOYE, RECU] });
  await page.getByTestId('inbox-open-email').click();
  const fenetre = page.getByTestId('reponse-email');
  await expect(page.getByTestId('reponse-email-destinataire')).toHaveText('alice@exemple.fr');
  // L'objet de son e-mail commence déjà par « Re: » : il n'est pas préfixé une seconde fois.
  await expect(fenetre).toContainText('Re: Votre devis');
  await expect(fenetre).not.toContainText('Re: Re:');
  await expect(page.getByTestId('reponse-email-envoyer')).toBeDisabled();
  await page.getByTestId('reponse-email-texte').fill('Parfait, à mardi 10 h.');
  await page.getByTestId('reponse-email-envoyer').click();
  await expect.poll(() => partis).toEqual([{ text: 'Parfait, à mardi 10 h.' }]);
  await expect(fenetre).toHaveCount(0);
  await expect(page.getByTestId('email-33333333-3333-4333-8333-333333333333')).toContainText('Parfait, à mardi 10 h.');
});

test('fenêtre de 24 heures fermée : la réponse par e-mail reste proposée, à côté du template', async ({ page }) => {
  await monter(page, { messages: [WHATSAPP, ENVOYE, RECU], fenetre: false });
  await expect(page.getByTestId('zone-saisie')).toHaveCount(0);
  await page.getByTestId('inbox-open-email').click();
  await expect(page.getByTestId('reponse-email-destinataire')).toHaveText('alice@exemple.fr');
});

test('un refus de la boîte s’affiche dans la fenêtre, qui reste ouverte avec le texte', async ({ page }) => {
  await monter(page, { messages: [WHATSAPP, RECU], refus: { statut: 422, error: 'votre boîte e-mail a refusé ce message : vérifiez-la dans Tools > SMTP email' } });
  await page.getByTestId('inbox-open-email').click();
  await page.getByTestId('reponse-email-texte').fill('Bien reçu.');
  await page.getByTestId('reponse-email-envoyer').click();
  await expect(page.getByTestId('reponse-email')).toContainText('votre boîte e-mail a refusé ce message');
  await expect(page.getByTestId('reponse-email-texte')).toHaveValue('Bien reçu.');
});

test('🔴 sans e-mail reçu, aucun bouton : un e-mail seulement envoyé n’a personne à qui répondre', async ({ page }) => {
  await monter(page, { messages: [WHATSAPP, ENVOYE] });
  await expect(page.getByTestId(`email-${ENVOYE.id}`)).toContainText('Votre devis');
  await expect(page.getByTestId('inbox-open-email')).toHaveCount(0);
});
