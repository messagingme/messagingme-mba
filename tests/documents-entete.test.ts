import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { champDEntete, enteteParDestinataire, POSITION_ENTETE, SOURCE_DOCUMENT_API } from '../src/documents/entete';
import { modelesPourLeContact } from '../src/http/hubspot-modeles';
import { parseParamHints, resolveHintParams } from '../src/crm/template';
import type { TemplateSummary } from '../src/meta/templates';

/**
 * L'EN-TÊTE DOCUMENT QUI VIENT DE LA FICHE (lot B2 du plan `docs/superpowers/plans/2026-11-12-pdf-par-contact-hubspot.md`).
 * 🔴 L'invariant : seul un SCÉNARIO envoie ce document. Partout ailleurs, le modèle partirait avec son fichier d'exemple,
 * un devis témoin : la carte HubSpot ne le propose pas, et la campagne directe et l'Inbox ne préparent pas son en-tête.
 */
const ZERO = { position: POSITION_ENTETE, source: { type: 'field' as const, key: 'hs_calc_document' } };
/** La marque de l'API publique (plan `docs/superpowers/plans/2026-12-18-pdf-par-destinataire-api.md`). */
const ZERO_API = { position: POSITION_ENTETE, source: SOURCE_DOCUMENT_API };
const PRENOM = { position: 1, source: { type: 'field' as const, key: 'prenom' } };

describe('la position 0', () => {
  it('lit le champ de l’en-tête, et seulement une source « champ »', () => {
    expect(champDEntete([PRENOM, ZERO])).toBe('hs_calc_document');
    expect(champDEntete([PRENOM])).toBeNull();
    expect(champDEntete([{ position: 0, source: { type: 'literal', value: 'x' } }])).toBeNull();
    // La marque de l'API n'est pas un champ de fiche : null ici ne dit PAS « le fichier du modèle part ».
    expect(champDEntete([PRENOM, ZERO_API])).toBeNull();
  });

  it('🔴 `enteteParDestinataire` : vrai dès qu’une position 0 existe, quelle que soit sa source', () => {
    expect(enteteParDestinataire([PRENOM, ZERO])).toBe(true);
    expect(enteteParDestinataire([ZERO_API])).toBe(true);
    // Une source qu'on ne saurait pas lire ne laisse pas partir le fichier d'exemple.
    expect(enteteParDestinataire([{ position: 0, source: { type: 'literal', value: 'x' } }])).toBe(true);
    expect(enteteParDestinataire([PRENOM])).toBe(false);
    expect(enteteParDestinataire([])).toBe(false);
  });

  it('🔴 aucune résolution de variable ne la voit, et aucun lecteur qui revalide ne la rend', () => {
    expect(resolveHintParams([PRENOM, ZERO], 1, { fields: { prenom: 'Sophie', hs_calc_document: 'doc_x' } })).toEqual({ values: ['Sophie'], missing: [] });
    // `v1-catalogues` et `scenarios-api` revalident chaque source par `parseParamHints`, qui refuse la position 0.
    expect(parseParamHints([ZERO])).toBeNull();
    // La marque de l'API non plus : elle n'entre dans aucune résolution de `{{1}}`…`{{n}}`, et ne remplit pas `{{1}}`
    // quand le destinataire porte une variable « document ».
    expect(resolveHintParams([PRENOM, ZERO_API], 1, { fields: { prenom: 'Sophie' } }, { variables: { document: 'doc_x' } })).toEqual({ values: ['Sophie'], missing: [] });
    expect(resolveHintParams([ZERO_API], 1, { fields: {} }, { variables: { document: 'doc_x' } })).toEqual({ values: [''], missing: [1] });
    expect(parseParamHints([ZERO_API], { accepterVariables: true })).toBeNull();
  });
});

describe('la carte HubSpot', () => {
  const modele = (name: string): TemplateSummary => ({
    id: name, name, status: 'APPROVED', category: 'UTILITY', language: 'fr', body: 'Votre devis', headerFormat: 'DOCUMENT', headerMediaUrl: 'https://cdn.meta/devis-temoin.pdf', isCarousel: false, editable: true,
  });
  it('🔴 ne propose pas un modèle dont l’en-tête vient de la fiche ; les autres restent', () => {
    const proposes = modelesPourLeContact(
      [modele('devis_du_contact'), modele('plaquette')],
      [{ name: 'devis_du_contact', language: 'fr', ...ZERO }],
      { optIn: 'opted_in', fiche: { fields: {} } },
      new Date('2026-11-12T10:00:00Z'),
    );
    expect(proposes.map((m) => m.name)).toEqual(['plaquette']);
  });
  it('🔴 ni un modèle marqué « document par destinataire » par l’API', () => {
    const proposes = modelesPourLeContact(
      [modele('bon_de_reservation'), modele('plaquette')],
      [{ name: 'bon_de_reservation', language: 'fr', ...ZERO_API }],
      { optIn: 'opted_in', fiche: { fields: {} } },
      new Date('2026-12-18T10:00:00Z'),
    );
    expect(proposes.map((m) => m.name)).toEqual(['plaquette']);
  });
});

describe('les câblages qui ne sont pas un scénario', () => {
  const texte = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  it('🔴 la campagne directe (worker) et l’Inbox (index) ne préparent pas un en-tête propre à chaque destinataire', () => {
    expect(texte('worker.ts')).toContain('if (enteteParDestinataire(await indicesDesModeles.get(tenant, name, language))) return { headerFormat: info.headerFormat, mediaId: null };');
    expect(texte('index.ts')).toContain('enteteParDestinataire: async (tenant, name, language) => enteteParDestinataire(await templateHintStore.get(tenant, name, language)),');
  });
  it('🔴 l’envoi direct par la carte HubSpot refuse (422) un tel modèle', () => {
    expect(texte('http/hubspot-conversation.ts')).toContain("code: 'header_from_contact'");
    expect(texte('http/hubspot-conversation.ts')).toContain('&& enteteParDestinataire((await deps.modeles.indices(tenantId)).filter((i) => i.name === name && i.language === language))) {');
  });
  it('🔴 hors du scénario, plus aucun chemin ne pose la question par `champDEntete` (il rend null pour la marque de l’API)', () => {
    // `champDEntete(...) !== null` servait de test « en-tête par contact » : laissé à un endroit, le fichier d'exemple d'un
    // modèle marqué par l'API y partirait. Seuls le bloc de scénario et l'action de workflow HubSpot LISENT le champ.
    const sansCommentaires = (f: string) => texte(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const f of ['worker.ts', 'index.ts', 'http/hubspot-conversation.ts', 'http/hubspot-modeles.ts', 'inbox/envoi-modele.ts', 'api/envoi-public.ts', 'campaign/engine.ts', 'http/v1-catalogues.ts']) {
      expect(sansCommentaires(f), f).not.toContain('champDEntete');
    }
  });
});
