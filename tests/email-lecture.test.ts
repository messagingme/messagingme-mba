import { describe, expect, it } from 'vitest';
import { estUnStopParEmail, lireEmail, separerLHistorique, texteDuHtml, TEXTE_EMAIL_MAX } from '../src/email/lecture';

/** Des messages tels que Gmail, Outlook et Apple Mail les écrivent, les personnes remplacées. */
const mail = (entetes: string[], corps: string): Buffer => Buffer.from([...entetes, '', corps].join('\n').replace(/\n/g, '\r\n'), 'utf8');
const TETE = ['From: =?UTF-8?Q?L=C3=A9a_Martin?= <lea@exemple.fr>', 'Subject: =?UTF-8?Q?Re:_Votre_devis_n=C2=B012?=', 'Message-ID: <r1@exemple.fr>', 'References: <a@x> <b@x>', 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8'];

const GMAIL = `Bonjour, oui pour mardi.

Le lun. 5 janv. 2026 à 10:04, Boutique Exemple <contact@boutique.test> a
écrit :

> Bonjour Léa,
> mardi vous convient ?
>`;
const APPLE = `C’est parfait

Envoyé de mon iPhone

> Le 5 janv. 2026 à 10:04, Boutique <contact@boutique.test> a écrit :
>
> ${''}Bonjour Léa,`;
const OUTLOOK = `Bonjour,
Pouvez-vous rappeler ?

________________________________
De : Boutique <contact@boutique.test>
Envoyé : lundi 5 janvier 2026 10:04
À : Léa Martin <lea@exemple.fr>
Objet : Votre devis

Bonjour Léa,`;
const OUTLOOK_BUREAU = `Yes, Tuesday works.

From: Boutique <contact@boutique.test>
Sent: Monday, January 5, 2026 10:04 AM
To: Lea Martin <lea@exemple.fr>
Subject: Your quote

Hello Lea,`;

describe('le texte neuf, séparé de l’historique cité', () => {
  it.each([
    ['Gmail, sur deux lignes', GMAIL, 'Bonjour, oui pour mardi.'],
    ['Apple Mail', APPLE, 'C’est parfait\n\nEnvoyé de mon iPhone'],
    ['Outlook mobile', OUTLOOK, 'Bonjour,\nPouvez-vous rappeler ?'],
    ['Outlook de bureau, en anglais', OUTLOOK_BUREAU, 'Yes, Tuesday works.'],
    ['Gmail en portugais', 'Pode ser terça.\n\nEm seg., 5 de jan. de 2026 às 10:04, Loja <l@loja.test> escreveu:\n\n> Olá', 'Pode ser terça.'],
    ['Gmail en anglais', 'Sure!\n\nOn Mon, Jan 5, 2026 at 10:04 AM Shop <s@shop.test> wrote:\n\n> Hi', 'Sure!'],
  ])('%s', (_nom, entier, attendu) => {
    expect(separerLHistorique(entier)).toEqual({ texte: attendu, coupe: true });
  });

  it.each([
    ['une réponse écrite entre les lignes citées', 'Mes réponses ci-dessous.\n\n> Mardi ?\nOui\n> 10 h ?\nPlutôt 11 h'],
    ['une réponse sous le texte cité', 'Le lun. 5 janv. 2026 à 10:04, B <b@b.test> a écrit :\n\n> Mardi ?\n\nOui pour mardi'],
    ['rien au-dessus du texte cité', '> Mardi ?'],
    ['une phrase qui ressemble à un en-tête', 'De : la part de Léa\nje confirme mardi'],
    ['aucune citation', 'Le rendez-vous de mardi me convient.\nOn se voit là-bas : merci'],
  ])('🔴 dans le doute, tout est gardé : %s', (_nom, entier) => {
    expect(separerLHistorique(entier)).toEqual({ texte: entier, coupe: false });
  });
});

describe('un e-mail reçu', () => {
  it('sujet et nom encodés, texte neuf, message entier, identifiant et chaîne du fil', async () => {
    const lu = await lireEmail(mail(TETE, GMAIL));
    expect(lu).toMatchObject({ sujet: 'Re: Votre devis n°12', expediteur: 'lea@exemple.fr', texte: 'Bonjour, oui pour mardi.', messageId: '<r1@exemple.fr>', chaine: '<a@x> <b@x> <r1@exemple.fr>', automatique: false, pieces: [], enTrop: [] });
    expect(lu.texteEntier).toContain('mardi vous convient ?');
  });

  it('un message sans partie texte : le texte de son HTML, jamais ses balises ni ses scripts', async () => {
    const html = '<html><head><style>p{color:red}</style></head><body><p>Bonjour&nbsp;&eacute;</p><script>alert(1)</script><div>Oui<br>merci</div><!-- caché --></body></html>';
    const lu = await lireEmail(mail([...TETE.slice(0, 5), 'Content-Type: text/html; charset=utf-8'], html));
    expect(lu.texte).toBe('Bonjour é\nOui\nmerci');
  });

  it('un HTML mal fermé ne bloque rien', () => {
    const debut = Date.now();
    expect(texteDuHtml('<script>'.repeat(200_000))).toBe('');
    expect(texteDuHtml(`Bonjour <${'a '.repeat(300_000)}`)).toBe('Bonjour');
    expect(texteDuHtml(`a${' '.repeat(900_000)}b`)).toBe('a b');
    expect(Date.now() - debut).toBeLessThan(2000);
  });

  it('un message vide, sans expéditeur ni identifiant, se lit quand même', async () => {
    expect(await lireEmail(Buffer.from('Subject: x\r\n\r\n'))).toMatchObject({ sujet: 'x', expediteur: null, texte: '', messageId: null, chaine: null });
  });

  it('un texte trop long est coupé', async () => {
    expect((await lireEmail(mail(TETE, 'é'.repeat(TEXTE_EMAIL_MAX + 500)))).texte.length).toBeLessThanOrEqual(TEXTE_EMAIL_MAX);
  });

  it.each([['Auto-Submitted: auto-replied', true], ['Auto-Submitted: no', false], ['Precedence: bulk', true], ['X-Autoreply: yes', true], ['X-Priority: 1', false]])('« %s » : automatique %s', async (entete, attendu) => {
    expect((await lireEmail(mail([...TETE, entete], 'Je suis absent.'))).automatique).toBe(attendu);
  });

  it('les pièces dans l’ordre, cinq au plus, sans les images de la signature', async () => {
    const piece = (n: number) => ['--b', 'Content-Type: application/pdf', `Content-Disposition: attachment; filename="devis-${n}.pdf"`, 'Content-Transfer-Encoding: base64', '', Buffer.from(`%PDF-${n}`).toString('base64')];
    const corps = [
      '--b', 'Content-Type: multipart/related; boundary=r', '', '--r', 'Content-Type: text/html', '', '<p>Voici</p><img src="cid:logo">',
      '--r', 'Content-Type: image/png; name=logo.png', 'Content-ID: <logo>', 'Content-Disposition: inline; filename=logo.png', 'Content-Transfer-Encoding: base64', '', 'iVBORw0KGgo=', '--r--',
      ...[1, 2, 3, 4, 5, 6, 7].flatMap(piece), '--b--',
    ].join('\n');
    const lu = await lireEmail(mail([...TETE.slice(0, 5), 'Content-Type: multipart/mixed; boundary=b'], corps));
    expect(lu.pieces.map((p) => p.nom)).toEqual([1, 2, 3, 4, 5].map((n) => `devis-${n}.pdf`));
    expect(lu.pieces[0]!.octets.toString()).toBe('%PDF-1');
    expect(lu.enTrop).toEqual(['devis-6.pdf', 'devis-7.pdf']);
  });

  it('🔴 aucun caractère nul ne sort de la lecture : Postgres le refuse, et le message serait rejoué sans fin', async () => {
    const lu = await lireEmail(mail(['From: lea@exemple.fr', 'Subject: Re: De\u0000vis', 'Message-ID: <r\u00001@exemple.fr>', 'Content-Type: text/plain; charset=utf-8'], 'Oui\u0000 pour mardi'));
    expect(lu).toMatchObject({ sujet: 'Re: Devis', texte: 'Oui pour mardi', messageId: '<r1@exemple.fr>' });
    expect(JSON.stringify(lu)).not.toContain('\\u0000');
  });

  it('🔴 un identifiant de message ne peut pas injecter un en-tête', async () => {
    const lu = await lireEmail(mail([...TETE.slice(0, 2), 'Message-ID: <a b> <ok@x>', 'References: <c@x>\t<d@x>', ...TETE.slice(4)], 'x'));
    expect(lu.messageId).toBe('<ok@x>');
    expect(lu.chaine).toBe('<c@x> <d@x> <ok@x>');
  });
});

it.each([['STOP', true], ['stop.', true], ['Désabonner', true], ['STOP\n\nLéa Martin', true], ['Stop à la livraison du mardi', false], ['Stopp', true], ['Abmelden!', true], ['Berhenti', true], ['ABONELİKTEN ÇIK', true], ['إيقاف', true], ['Cancelar\n\nAna', false], ['Baja', false], ['Merci\nSTOP', false], ['', false]])('le mot STOP seul : « %s » -> %s', (texte, attendu) => {
  expect(estUnStopParEmail(texte)).toBe(attendu);
});
