import { describe, it, expect } from 'vitest';
import { creerMarqueurCalendly, estLienCalendly, marquerLienCalendly, marquerCorpsDeMessage } from '../src/calendly/marque';

/** Marquer un lien de réservation Calendly (tâche 5 du plan `2026-12-04-integration-calendly.md`). */
const FICHE = '11111111-1111-4111-8111-111111111111';

describe('marquerLienCalendly', () => {
  it('🔴 une page Calendly sans UTM reçoit nos UTM et la fiche', () => {
    expect(marquerLienCalendly('https://calendly.com/jean-dupont/30min', FICHE))
      .toBe(`https://calendly.com/jean-dupont/30min?utm_source=whatsapp&utm_medium=messagingme&utm_content=${FICHE}`);
  });

  it('🔴 la requête du client se garde octet pour octet ; ses propres UTM ne sont pas écrasés', () => {
    expect(marquerLienCalendly('https://calendly.com/a/b?month=2026-12&x=%E9', FICHE))
      .toBe(`https://calendly.com/a/b?month=2026-12&x=%E9&utm_source=whatsapp&utm_medium=messagingme&utm_content=${FICHE}`);
    expect(marquerLienCalendly('https://calendly.com/a/b?utm_source=site', FICHE))
      .toBe(`https://calendly.com/a/b?utm_source=site&utm_content=${FICHE}`);
  });

  it('🔴 un lien déjà marqué (à la main, à l’import) est rendu tel quel', () => {
    const fait = `https://calendly.com/a/b?utm_source=whatsapp&utm_medium=messagingme&utm_content=${FICHE}`;
    expect(marquerLienCalendly(fait, '22222222-2222-4222-8222-222222222222')).toBe(fait);
  });

  it('seules les pages Calendly en https : ni l’API, ni un autre site, ni un faux sous-domaine', () => {
    expect(estLienCalendly('https://calendly.com/x')).toBe(true);
    expect(estLienCalendly('https://eduservices.calendly.com/x')).toBe(true);
    expect(estLienCalendly('https://api.calendly.com/x')).toBe(false);
    expect(estLienCalendly('https://calendly.com.attaquant.fr/x')).toBe(false);
    expect(estLienCalendly('http://calendly.com/x')).toBe(false);
    expect(estLienCalendly('pas une adresse')).toBe(false);
    expect(marquerLienCalendly('https://www.pigier.com/rdv', FICHE)).toBe('https://www.pigier.com/rdv');
  });
});

describe('creerMarqueurCalendly', () => {
  function monter(branche: boolean) {
    const lectures = { espace: 0, fiche: 0 };
    let t = 0;
    const m = creerMarqueurCalendly({
      espaceABranchement: async () => { lectures.espace += 1; return branche; },
      ficheDuWaId: async (_t, waId) => { lectures.fiche += 1; return waId === '33600000000' ? FICHE : null; },
      maintenant: () => t,
    });
    return { m, lectures, avancer: (ms: number) => { t += ms; } };
  }

  it('🔴 un espace sans Calendly branché : rien ne change', async () => {
    const { m } = monter(false);
    expect(await m.parWaId('t1', '33600000000', 'https://calendly.com/a/b')).toBe('https://calendly.com/a/b');
    expect(await m.parFiche('t1', FICHE, 'https://calendly.com/a/b')).toBe('https://calendly.com/a/b');
  });

  it('🔴 un espace branché : le bouton porte la fiche, par le numéro ou par la fiche', async () => {
    const { m } = monter(true);
    expect(await m.parWaId('t1', '33600000000', 'https://calendly.com/a/b')).toContain(`utm_content=${FICHE}`);
    expect(await m.parFiche('t1', FICHE, 'https://calendly.com/a/b')).toContain(`utm_content=${FICHE}`);
    expect(await m.parWaId('t1', '33699999999', 'https://calendly.com/a/b')).toBe('https://calendly.com/a/b');
  });

  it('une adresse qui n’est pas Calendly ne coûte aucune lecture ; l’espace se relit au bout d’une minute', async () => {
    const { m, lectures, avancer } = monter(true);
    await m.parWaId('t1', '33600000000', 'https://www.pigier.com/');
    expect(lectures).toEqual({ espace: 0, fiche: 0 });
    await m.parFiche('t1', FICHE, 'https://calendly.com/a');
    await m.parFiche('t1', FICHE, 'https://calendly.com/a');
    expect(lectures.espace).toBe(1);
    avancer(60_001);
    await m.parFiche('t1', FICHE, 'https://calendly.com/a');
    expect(lectures.espace).toBe(2);
  });

  it('une lecture en panne rend l’adresse telle quelle, jamais une erreur', async () => {
    const m = creerMarqueurCalendly({
      espaceABranchement: async () => { throw new Error('base'); },
      ficheDuWaId: async () => FICHE,
    });
    expect(await m.parFiche('t1', FICHE, 'https://calendly.com/a')).toBe('https://calendly.com/a');
  });
});

describe('marquerCorpsDeMessage (POST /v1/messages, send_message de Claude)', () => {
  const marquer = async (url: string) => (url.includes('calendly.com') ? `${url}?utm_content=FICHE` : url);
  const lien = (url: string) => ({
    type: 'interactive',
    interactive: { type: 'cta_url', body: { text: 'Prenez rendez-vous' }, action: { name: 'cta_url', parameters: { display_text: 'Réserver', url } } },
  });

  it('🔴 le bouton de lien Calendly part marqué, le reste du corps intact', async () => {
    const r = await marquerCorpsDeMessage(lien('https://calendly.com/jean/30min'), marquer);
    expect(r).toEqual(lien('https://calendly.com/jean/30min?utm_content=FICHE'));
  });

  it('une autre adresse, un autre interactif ou un texte repartent tels quels (le même objet)', async () => {
    const autre = lien('https://client.fr/promo');
    expect(await marquerCorpsDeMessage(autre, marquer)).toBe(autre);
    const boutons = { type: 'interactive', interactive: { type: 'button', body: { text: 'x' }, action: { buttons: [] } } };
    expect(await marquerCorpsDeMessage(boutons, marquer)).toBe(boutons);
    const texte = { type: 'text', text: { body: 'https://calendly.com/jean' } };
    expect(await marquerCorpsDeMessage(texte, marquer)).toBe(texte);
  });
});
