import { describe, it, expect } from 'vitest';
import { issueSansCode, lireErreurEs, lireFermetureEs, lireMessageEs, retenirMessageEs } from './message-es';

const FB = 'https://www.facebook.com';
const msg = (event: string, data: Record<string, unknown>) => JSON.stringify({ type: 'WA_EMBEDDED_SIGNUP', event, data });

describe('lireMessageEs : ce que la fenêtre Meta annonce', () => {
  it('fin avec numéro : le compte, le numéro et l’événement', () => {
    expect(lireMessageEs(FB, msg('FINISH', { waba_id: 'w1', phone_number_id: 'p1' }))).toEqual({ wabaId: 'w1', phoneNumberId: 'p1', evenement: 'FINISH' });
  });

  it('🔴 fin SANS numéro (lot 3b) : le compte seul est gardé, avec l’événement', () => {
    expect(lireMessageEs(FB, msg('FINISH_ONLY_WABA', { waba_id: 'w1' }))).toEqual({ wabaId: 'w1', evenement: 'FINISH_ONLY_WABA' });
  });

  it('identifiants en nombre, et message déjà objet : lus quand même (Meta n’est pas constant)', () => {
    expect(lireMessageEs('https://business.facebook.com', { type: 'WA_EMBEDDED_SIGNUP', event: 'FINISH', data: { waba_id: 12, phone_number_id: 34 } }))
      .toEqual({ wabaId: '12', phoneNumberId: '34', evenement: 'FINISH' });
  });

  it('🔴 origine qui n’est pas facebook.com (même finissant par lui) : ignoré', () => {
    expect(lireMessageEs('https://evilfacebook.com', msg('FINISH', { waba_id: 'w1', phone_number_id: 'p1' }))).toBeNull();
    expect(lireMessageEs('http://www.facebook.com', msg('FINISH', { waba_id: 'w1' }))).toBeNull();
  });

  it('autre type, JSON illisible, aucun compte : ignoré', () => {
    expect(lireMessageEs(FB, JSON.stringify({ type: 'AUTRE', data: { waba_id: 'w1' } }))).toBeNull();
    expect(lireMessageEs(FB, '{pas du json')).toBeNull();
    expect(lireMessageEs(FB, msg('CANCEL', { current_step: 'PHONE_NUMBER_SETUP' }))).toBeNull();
  });

  it('un événement hors de la forme attendue n’est pas transmis', () => {
    expect(lireMessageEs(FB, msg('finish<script>', { waba_id: 'w1' }))).toEqual({ wabaId: 'w1' });
  });

  it('🔴 la fin du parcours en coexistence (plan 2026-10-24) : son événement est transmis, le serveur saute register sur lui', () => {
    expect(lireMessageEs(FB, { type: 'WA_EMBEDDED_SIGNUP', event: 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING', data: { waba_id: '123' } }))
      .toEqual({ wabaId: '123', evenement: 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING' });
  });
});

describe('retenirMessageEs : un message tardif n’efface pas ce qui est déjà capturé', () => {
  it('🔴 un compte seul n’écrase pas le couple compte et numéro du MÊME compte (le chemin avec numéro reste exact)', () => {
    const couple = { wabaId: 'w1', phoneNumberId: 'p1', evenement: 'FINISH' };
    expect(retenirMessageEs(couple, { wabaId: 'w1', evenement: 'FINISH_ONLY_WABA' })).toBe(couple);
  });

  it('sinon le dernier message l’emporte : rien avant, un autre compte, ou un couple qui arrive', () => {
    const seul = { wabaId: 'w1', evenement: 'FINISH_ONLY_WABA' };
    expect(retenirMessageEs(undefined, seul)).toBe(seul);
    const autre = { wabaId: 'w2' };
    expect(retenirMessageEs({ wabaId: 'w1', phoneNumberId: 'p1' }, autre)).toBe(autre);
    const couple = { wabaId: 'w1', phoneNumberId: 'p1' };
    expect(retenirMessageEs(seul, couple)).toBe(couple);
  });
});

describe('lireErreurEs : l’erreur que la fenêtre de Meta rend en se fermant (essai 263)', () => {
  it('🔴 la fermeture après une erreur : son code, en chaîne ou en nombre', () => {
    expect(lireErreurEs(FB, msg('CANCEL', { error_message: 'Pour utiliser ce numéro…', error_id: '2388386', session_id: 's1' }))).toEqual({ code: '2388386' });
    expect(lireErreurEs(FB, { type: 'WA_EMBEDDED_SIGNUP', event: 'CANCEL', data: { error_id: 2388386 } })).toEqual({ code: '2388386' });
  });

  it('🔴 une origine qui n’est pas facebook.com, une fermeture sans erreur, un autre événement : rien', () => {
    expect(lireErreurEs('https://evilfacebook.com', msg('CANCEL', { error_id: '2388386' }))).toBeNull();
    expect(lireErreurEs(FB, msg('CANCEL', { current_step: 'PHONE_NUMBER_SETUP' }))).toBeNull();
    expect(lireErreurEs(FB, msg('FINISH', { error_id: '2388386', waba_id: 'w1' }))).toBeNull();
    expect(lireErreurEs(FB, msg('CANCEL', { error_id: 'pas un code' }))).toBeNull();
    expect(lireErreurEs(FB, '{pas du json')).toBeNull();
  });
});

describe('lireFermetureEs : Meta annonce que la fenêtre se ferme (CANCEL)', () => {
  it('🔴 une fermeture, avec ou sans erreur, en texte ou en objet', () => {
    expect(lireFermetureEs(FB, msg('CANCEL', { current_step: 'PHONE_NUMBER_SETUP' }))).toBe(true);
    expect(lireFermetureEs(FB, msg('CANCEL', { error_id: '2388386' }))).toBe(true);
    expect(lireFermetureEs('https://business.facebook.com', { type: 'WA_EMBEDDED_SIGNUP', event: 'CANCEL' })).toBe(true);
  });

  it('🔴 une autre origine, un autre événement, un autre type, du JSON illisible : non', () => {
    expect(lireFermetureEs('https://evilfacebook.com', msg('CANCEL', {}))).toBe(false);
    expect(lireFermetureEs(FB, msg('FINISH', { waba_id: 'w1' }))).toBe(false);
    expect(lireFermetureEs(FB, JSON.stringify({ type: 'AUTRE', event: 'CANCEL' }))).toBe(false);
    expect(lireFermetureEs(FB, '{pas du json')).toBe(false);
  });
});

describe('issueSansCode : ce que la console dit quand la fenêtre rend sans code', () => {
  it('🔴 Meta n’a rien annoncé : le contact est perdu (la fenêtre a pu continuer sans la console), jamais « annulée »', () => {
    expect(issueSansCode({ erreur: null, fermetureAnnoncee: false })).toBe('contact_perdu');
  });

  it('Meta a annoncé une fermeture : annulée ; avec une erreur : l’erreur', () => {
    expect(issueSansCode({ erreur: null, fermetureAnnoncee: true })).toBe('annulee');
    expect(issueSansCode({ erreur: '2388386', fermetureAnnoncee: true })).toBe('erreur');
  });
});
