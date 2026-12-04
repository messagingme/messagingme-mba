import { describe, it, expect } from 'vitest';
import { lireSegment, FiltreContactInvalide } from '../src/crm/contact-filters';
import { clauseSegment, ficheDansLeSegmentKlaviyo, segmentsKlaviyoDesFiltres } from '../src/crm/segments';
import { refusDesSegmentsKlaviyo } from '../src/klaviyo/garde';
import { BORNES_SEGMENTS, CLES_SEGMENT as S, OP_SEGMENT, filtreSegment } from '../web/lib/partage/segments';
import { SEGMENTS_KLAVIYO_MAX, MOTIF_ID_KLAVIYO } from '../src/klaviyo/bornes';
import { MOTIF_ID_KLAVIYO as MOTIF_PARTAGE } from '../web/lib/partage/segments';

/**
 * LE CRITÈRE « SEGMENT KLAVIYO » (intégration Klaviyo, lot B2), sans base : la forme refusée au moindre défaut, jamais
 * ignorée ; la clause SQL qui nomme l'espace, « dans tous » (une sous-requête par segment) ou « dans l'un d'eux » ; les
 * segments extraits des filtres pour la garde ; la garde qui REFUSE en nommant le segment (inconnu, supprimé, plus suivi,
 * jamais lu), jamais « personne ». La preuve contre un vrai Postgres : `tests/integration/klaviyo-store.integration.test.ts`.
 */
const lire = (v: unknown) => lireSegment(S.segmentKlaviyo, JSON.stringify(v));

describe('le critère « segment Klaviyo »', () => {
  it('🔴 une seule source pour la borne et le motif : le module partagé, que le serveur reprend', () => {
    expect(SEGMENTS_KLAVIYO_MAX).toBe(BORNES_SEGMENTS.segmentsKlaviyoMax);
    expect(MOTIF_ID_KLAVIYO).toBe(MOTIF_PARTAGE);
  });

  it('🔴 la forme : des identifiants Klaviyo, 20 au plus, dédupliqués, « toutes » par défaut', () => {
    expect(lire({ segments: ['Y6nRLr', ' Y6nRLr ', 'Abc123'] })).toEqual({ segments: ['Y6nRLr', 'Abc123'], mode: 'toutes' });
    expect(lire({ segments: ['Y6nRLr'], mode: 'une' })).toEqual({ segments: ['Y6nRLr'], mode: 'une' });
    for (const mauvais of [
      null, [], { segments: [] }, { segments: ['../x'] }, { segments: ['a b'] }, { segments: ['Y6nRLr'], mode: 'autre' },
      { segments: ['Y6nRLr'], autre: 1 }, { segments: Array.from({ length: 21 }, (_, i) => `S${i}`) },
    ]) {
      expect(() => lire(mauvais), JSON.stringify(mauvais)).toThrow(FiltreContactInvalide);
    }
    expect(() => lire({ segments: ['../x'] })).toThrow(/filtre « segment Klaviyo »/);
  });

  it('🔴 la clause : l’espace nommé, une sous-requête par segment avec « toutes », une liste avec « une »', () => {
    const params: unknown[] = [];
    const add = (v: unknown) => { params.push(v); return `$${params.length + 1}`; };
    expect(ficheDansLeSegmentKlaviyo(['A1'], add)).toBe('id in (select m.contact_id from klaviyo_segment_membres m where m.tenant_id = $1 and m.segment_id in ($2))');
    const toutes = clauseSegment(S.segmentKlaviyo, JSON.stringify({ segments: ['A1', 'B2'], mode: 'toutes' }), add);
    expect(toutes.replace(/\s+/g, ' ')).toContain('and id in (select m.contact_id from klaviyo_segment_membres m where m.tenant_id = $1');
    const une = clauseSegment(S.segmentKlaviyo, JSON.stringify({ segments: ['A1', 'B2'], mode: 'une' }), add);
    expect(une).toMatch(/segment_id in \(\$\d+, \$\d+\)\)$/);
    // Une valeur illisible, arrivée sans la validation, ne vise PERSONNE.
    expect(clauseSegment(S.segmentKlaviyo, '{"segments":["../x"],"mode":"toutes"}', add)).toBe('false');
  });

  it('les segments visés par des filtres, pour la garde ; une valeur illisible n’en vise aucun', () => {
    expect(segmentsKlaviyoDesFiltres([
      filtreSegment(S.segmentKlaviyo, { segments: ['A1', 'B2'], mode: 'toutes' }),
      filtreSegment(S.segmentKlaviyo, { segments: ['B2'], mode: 'une' }),
      { key: S.segmentKlaviyo, op: OP_SEGMENT, value: 'pas du json' },
      filtreSegment(S.segmentShopify, { segments: ['5501'], mode: 'toutes' }),
    ])).toEqual(['A1', 'B2']);
    expect(segmentsKlaviyoDesFiltres(undefined)).toEqual([]);
  });
});

describe('la garde du critère', () => {
  const base = (lignes: Array<{ segment_id: string; nom: string; suivi: boolean; absent: boolean; lu: boolean }>) => ({
    appels: 0,
    async query() { this.appels += 1; return { rows: lignes }; },
  });

  it('🔴 refuse en nommant le segment : inconnu, supprimé chez Klaviyo, plus suivi, jamais lu ; jamais « personne »', async () => {
    const vides = base([]);
    expect(await refusDesSegmentsKlaviyo(vides as never, 't1', ['Inconnu'])).toMatch(/le segment Inconnu n’est pas connu de cet espace/);
    const parti = base([{ segment_id: 'P1', nom: 'Parti', suivi: true, absent: true, lu: true }]);
    expect(await refusDesSegmentsKlaviyo(parti as never, 't1', ['P1'])).toMatch(/« Parti » n’existe plus/);
    const quitte = base([{ segment_id: 'Q1', nom: 'Quitté', suivi: false, absent: false, lu: true }]);
    expect(await refusDesSegmentsKlaviyo(quitte as never, 't1', ['Q1'])).toMatch(/« Quitté » n’est pas suivi/);
    const neuf = base([{ segment_id: 'N1', nom: 'Neuf', suivi: true, absent: false, lu: false }]);
    expect(await refusDesSegmentsKlaviyo(neuf as never, 't1', ['N1'])).toMatch(/« Neuf » n’ont pas encore été lus/);
  });

  it('lu, il s’applique ; aucun segment visé, aucune requête', async () => {
    const lu = base([{ segment_id: 'L1', nom: 'Lu', suivi: true, absent: false, lu: true }]);
    expect(await refusDesSegmentsKlaviyo(lu as never, 't1', ['L1'])).toBeNull();
    const rien = base([]);
    expect(await refusDesSegmentsKlaviyo(rien as never, 't1', [])).toBeNull();
    expect(rien.appels).toBe(0);
  });
});
