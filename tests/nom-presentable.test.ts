import { describe, expect, it } from 'vitest';
import { LIEN, NUMERO, meleDeuxAlphabets, nomPresentable, usurpe } from '../src/lib/nom-presentable';
import { emailInvitation } from '../src/auth/emails-compte';

/**
 * UN NOM QUI PART DANS UN E-MAIL DE NOTRE DOMAINE (`src/lib/nom-presentable.ts`) : ni une autre marque, ni un lien, ni un numéro.
 * Les quatre passages que l'ancien filtre laissait : « Meta Business », un А cyrillique, un lien à une lettre, un numéro.
 */
describe('un nom ne se fait passer ni pour WhatsApp, ni pour Meta, ni pour nous', () => {
  it('🔴 écrit collé, espacé, accentué, en sosies ou en chiffres : la même marque', () => {
    for (const nom of [
      'WhatsApp Business', 'Whats App', 'Whats-App', 'What’s App', 'W.h.a.t.s.A.p.p', 'WHATSAPP', 'Whàtsäpp',
      'Whats\u0410pp', 'WH\u0410TS\u0410PP', '\uff37hatsApp', 'Wh4tsApp', 'ᴡʜᴀᴛsᴀᴘᴘ', '\u051dhatsapp',
      'Facebook', 'Face book', 'Faceb00k', 'FACE\u0412OOK', 'Instagram', '1nstagram', 'Insta-gram',
      'Messaging Me', 'MessagingMe', 'messaging-me', 'Support Messaging Me',
    ]) expect(usurpe(nom), nom).toBe(true);
  });

  it('🔴 « Meta » se refuse en mot entier, seul ou accompagné ; un mot qui le contient passe', () => {
    for (const nom of ['Meta', 'meta', 'Meta Business', 'Support Meta', 'Méta Vérification', 'M3ta', '\u041c\u0415\u0422\u0410', 'meta-business', 'M e t a']) {
      expect(usurpe(nom), nom).toBe(true);
    }
    for (const nom of ['Metaverse Studio', 'Métabolisme', 'Agence Metal', 'Thermeta']) expect(usurpe(nom), nom).toBe(false);
  });

  it('un nom ordinaire passe, avec ses accents, ses chiffres et son alphabet', () => {
    for (const nom of ['Agence Paul', 'Paul & Fils 2.0', 'L’Été', 'Agence 44', 'Агентство Москва', 'Agence Москва', '東京スタジオ']) {
      expect(usurpe(nom), nom).toBe(false);
      expect(nomPresentable(nom), nom).toBe(true);
    }
  });
});

describe('un mot ne mêle pas deux alphabets', () => {
  it('🔴 une lettre cyrillique ou grecque glissée dans un mot latin se refuse, quelle que soit la marque imitée', () => {
    for (const nom of ['P\u0430ypal', 'G\u03bfogle Support', 'Banque Cr\u0435dit']) expect(meleDeuxAlphabets(nom), nom).toBe(true);
    // Prix assumé : une lettre grecque de style dans un mot latin se refuse aussi, la phrase du refus dit quoi écrire.
    expect(meleDeuxAlphabets('Studio Ωmega')).toBe(true);
    for (const nom of ['Agence Москва', 'Ελληνικά Studio', 'Paul', 'Été 2026']) expect(meleDeuxAlphabets(nom), nom).toBe(false);
  });
});

describe('ni lien, ni numéro', () => {
  it('🔴 un nom de domaine nu est un lien, même à une lettre devant le point', () => {
    for (const texte of ['paul.fr', 'connexion-espace.com', 't.me/abc', 'x.com/abc', 'https://paul.test', 'www.paul', 'aide@paul.fr', 'g.co']) {
      expect(LIEN.test(texte), texte).toBe(true);
    }
    for (const texte of ['Agence J. Paul', 'Paul & Fils 2.0', 'Bonjour,\nvotre espace est prêt. À demain !', 'v1.2']) expect(LIEN.test(texte), texte).toBe(false);
  });

  it('🔴 neuf chiffres ou plus font un numéro à rappeler, quels que soient leurs séparateurs ; une année ou une plage d’années, non', () => {
    for (const texte of ['Support 01 23 45 67 89', '+33 6 12 34 56 78', '0612345678', '06.12.34.56.78', '(555) 123-4567 89', '\uff10\uff16\uff11\uff12\uff13\uff14\uff15\uff16\uff17\uff18']) {
      expect(NUMERO.test(texte), texte).toBe(true);
    }
    for (const texte of ['Agence 44', 'Depuis 2019', 'Saison 2019-2026', 'Paul 2.0']) expect(NUMERO.test(texte), texte).toBe(false);
  });

  it('🔴 le filet de l’envoi : rien de vide, d’invisible, de cliquable, d’usurpé', () => {
    for (const nom of [null, undefined, '', '   ', 'Pa\u200bul', 'Agence\nPaul', 'paul.fr', 'WhatsApp Business', 'Meta Business', 'Appelez le 0612345678', 'P\u0430ypal']) {
      expect(nomPresentable(nom), String(nom)).toBe(false);
    }
  });
});

describe('l’e-mail d’invitation écarte un nom qui ne se présente pas', () => {
  const base = { acceptUrl: 'https://console.test/invite/J', role: 'admin', inviterEmail: 'chef@agence.test' };

  it('🔴 un espace ou un invitant nommé comme une autre marque, ou d’un lien : la formule sans nom, et l’adresse de qui invite', () => {
    const mail = emailInvitation('fr', { ...base, inviterName: 'WhatsApp Support', workspaceName: 'evil-login.com' });
    for (const partie of [mail.subject, mail.text, mail.html]) {
      expect(partie).not.toContain('WhatsApp Support');
      expect(partie).not.toContain('evil-login');
    }
    expect(mail.subject).toBe('Rejoignez votre équipe sur Messaging Me');
    expect(mail.text).toContain('chef@agence.test vous invite à rejoindre son espace de travail');
  });

  it('un nom ordinaire reste, comme avant', () => {
    const mail = emailInvitation('fr', { ...base, inviterName: 'Léa Martin', workspaceName: 'Boutique Paul' });
    expect(mail.subject).toBe('Rejoignez Boutique Paul sur Messaging Me');
    expect(mail.text).toContain('Léa Martin (chef@agence.test) vous invite à rejoindre l’espace Boutique Paul');
  });
});
