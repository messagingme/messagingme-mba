import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CapacitesConsentement } from '@/components/CapacitesConsentement';
import { OutilsAutorises } from '@/components/OutilsAutorises';
import { PHRASES_CONSENTEMENT } from './consentement';
import { LocaleFixe } from './i18n';
import { OUTILS_MCP } from './mcp-outils';
import type { DemandeAffichee } from './oauth';
import { FAMILLES_OUTILS } from './partage/familles-outils';

/**
 * CE QUE LA PAGE D'AUTORISATION MONTRE, selon la demande. Que ces phrases disent vrai : `tests/consentement-outils.test.ts`, à la
 * racine, contre le serveur. Le dépliage au clic : `e2e/autoriser.spec.ts`.
 */
const lisible = (html: string): string => html.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const DEMANDE: DemandeAffichee = { client: 'Muse', marque: 'declaree', domaine: null, hoteDeRetour: 'localhost', droits: ['mcp:read', 'mcp:write'], outilsMasques: [] };
const page = (d: Partial<DemandeAffichee>, locale: 'fr' | 'en' = 'fr'): string =>
  lisible(renderToStaticMarkup(createElement(LocaleFixe, { locale }, createElement(CapacitesConsentement, { demande: { ...DEMANDE, ...d } }))));
const liste = (droits: string[], outilsMasques: string[] = []): string =>
  lisible(renderToStaticMarkup(createElement(LocaleFixe, { locale: 'fr' }, createElement(OutilsAutorises, { droits, outilsMasques }))));
const compte = (html: string, texte: string): number => html.split(texte).length - 1;
const P = PHRASES_CONSENTEMENT;

describe('le texte court de la page d’autorisation', () => {
  it('🔴 lecture et action : les quatre phrases, et la liste repliée, son état dit aux lecteurs d’écran', () => {
    const html = page({});
    for (const [fr] of Object.values(P)) expect(html).toContain(fr);
    expect(html).toContain('Voir tout ce que Muse pourra faire');
    expect(html).toMatch(/<button[^>]*aria-expanded="false"[^>]*aria-controls="autoriser-liste"/);
    expect(html).toMatch(/<div id="autoriser-liste" hidden=""/);
    const en = page({}, 'en');
    for (const [, phrase] of Object.values(P)) expect(en).toContain(phrase);
    expect(en).toContain('See everything Muse will be able to do');
  });

  it('🔴 lecture seule : aucune phrase d’action, et le bouton dit « lire »', () => {
    const html = page({ droits: ['mcp:read'] });
    expect(html).toContain(P.lire[0]);
    for (const cle of ['agir', 'clic', 'achat'] as const) expect(html, cle).not.toContain(P[cle][0]);
    expect(html).not.toContain('à votre place');
    expect(html).toContain('Voir tout ce que Muse pourra lire');
    expect(html).not.toContain('pourra faire');
  });

  it('action seule : aucune phrase de lecture', () => {
    const html = page({ droits: ['mcp:write'] });
    expect(html).not.toContain('pourra lire');
    expect(html).toContain(P.agir[0]);
    expect(html).toContain('Voir tout ce que Muse pourra faire');
  });

  it('🔴 aucun droit connu : la page le dit, et n’annonce ni lecture, ni action, ni liste', () => {
    for (const droits of [[], ['mcp:inconnu']]) {
      const html = page({ droits });
      expect(html).toContain('Cette page ne sait pas dire ce que Muse pourra faire');
      for (const [fr] of Object.values(P)) expect(html).not.toContain(fr);
      expect(html).not.toContain('<button');
      expect(html).not.toContain('Ces données');
    }
  });

  it('🔴 un client à qui le serveur masque les achats : la phrase n’en parle pas, le reste ne change pas', () => {
    const html = page({ client: 'ChatGPT', outilsMasques: ['subscribe_pro', 'buy_credit'] });
    expect(html).not.toMatch(/achat|Solo|carte enregistrée/);
    for (const cle of ['lire', 'agir', 'clic'] as const) expect(html).toContain(P[cle][0]);
    expect(html).toContain('Voir tout ce que ChatGPT pourra faire');
  });

  it('🔴 l’API d’avant (sans `outilsMasques`) : le texte s’affiche, sans achat ni liste promise complète', () => {
    const html = page({ outilsMasques: undefined });
    for (const cle of ['lire', 'agir', 'clic'] as const) expect(html).toContain(P[cle][0]);
    expect(html).not.toContain(P.achat[0]);
    expect(html).not.toContain('<button');
    expect(html).not.toContain('Voir tout');
  });
});

describe('la liste dépliée', () => {
  const phrase = (nom: string): string => OUTILS_MCP.find((o) => o.nom === nom)!.quoi[0];

  it('🔴 chaque famille s’y ouvre, fermée au départ, et chaque outil y a sa phrase, une fois', () => {
    const html = liste(['mcp:read', 'mcp:write']);
    expect(compte(html, '<summary')).toBe(FAMILLES_OUTILS.length);
    for (const f of FAMILLES_OUTILS) expect(compte(html, `</svg>${f.titre.fr}</summary>`), f.titre.fr).toBe(1);
    expect(html).not.toMatch(/<details[^>]* open/);
    for (const o of OUTILS_MCP) expect(compte(html, `<li>${o.quoi[0]}</li>`), o.nom).toBe(1);
  });

  it('🔴 lecture et action se distinguent, et une demande en lecture seule n’a que la première', () => {
    const tout = liste(['mcp:read', 'mcp:write']);
    expect(tout).toContain('En lecture');
    expect(tout).toContain('En action');
    const lecture = liste(['mcp:read']);
    expect(lecture).toContain('En lecture');
    expect(lecture).not.toContain('En action');
    expect(lecture).toContain(phrase('get_messages'));
    for (const o of OUTILS_MCP) if (o.scope === 'mcp:write') expect(lecture, o.nom).not.toContain(`<li>${o.quoi[0]}</li>`);
    expect(liste(['mcp:write'])).not.toContain('En lecture');
  });

  it('🔴 un outil masqué par le serveur n’y est pas', () => {
    const html = liste(['mcp:read', 'mcp:write'], ['subscribe_pro', 'get_billing']);
    expect(html).not.toContain(phrase('subscribe_pro'));
    expect(html).not.toContain(phrase('get_billing'));
    expect(html).toContain(phrase('rename_workspace'));
  });
});

it('🔴 la page ne charge les phrases des outils qu’à la demande', () => {
  for (const f of ['../app/autoriser/page.tsx', '../components/CapacitesConsentement.tsx', './consentement.ts', './oauth.ts']) {
    const source = readFileSync(new URL(f, import.meta.url), 'utf8');
    expect(source.match(/^(?:import|export) .*from '.*(?:OutilsAutorises|outils-autorises|mcp-outils|familles-outils)'/gm), f).toBeNull();
  }
  expect(readFileSync(new URL('../components/CapacitesConsentement.tsx', import.meta.url), 'utf8')).toContain("import('@/components/OutilsAutorises')");
});
