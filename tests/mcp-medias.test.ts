import { describe, it, expect } from 'vitest';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import type { IssueSuppression, RcsMediaResume } from '../src/rcs/media-store.pg';
import type { RcsMediaRouteDeps } from '../src/http/rcs-media';
import { REFUS_MOV, TAILLE_VIDEO_PDF_MAX } from '../src/medias/fichier';
import { TAILLE_IMAGE_MAX } from '../src/rcs/image';
import { LimiteOffreError } from '../src/offres/refus';
import { CSM, T } from './mise-en-ligne-fixtures';

/**
 * LA MÉDIATHÈQUE DEPUIS CLAUDE (lot 1 du CSM virtuel, B10, livraison 7e-2) : la lire, y déposer un fichier par son adresse
 * publique, en retirer un qui ne sert plus. Par le MÊME câblage que l'écran Médias (un faux qui compte les appels) et ses
 * MÊMES contrôles ; le téléchargement gardé est injecté (ses gardes ont leurs tests : `tests/entete-par-url.test.ts`).
 */
const outil = (nom: string) => OUTILS.find((o) => o.nom === nom)!;
const CODE = 'abcdefghjkmnpqrstvwxyz0123';
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
const PDF = Buffer.from('%PDF-1.7\n%âãÏÓ\n1 0 obj\n<<>>\nendobj\n');
/** Une vidéo d'iPhone : un conteneur QuickTime (`ftyp` puis `qt  `). */
const MOV = Buffer.concat([Buffer.from([0, 0, 0, 0x14]), Buffer.from('ftypqt  '), Buffer.alloc(32)]);

const resume = (o: Partial<RcsMediaResume & { url: string }>): RcsMediaResume & { url: string } => ({
  id: 'm1', code: CODE, mime: 'image/png', taille: 72, nom: 'Carte.png', createdAt: '2026-11-30T09:00:00.000Z',
  url: `https://api.example/m/${CODE}.png`, ...o,
});

function monter(o: {
  fichier?: { octets: Buffer } | { refus: string };
  suppression?: IssueSuppression;
  quotaDepasse?: boolean;
  placesPrises?: boolean;
  existant?: boolean;
} = {}) {
  const depots: Array<{ tenant: string; mime: string; taille: number; nom: string | null }> = [];
  const telecharges: Array<{ url: string; plafond: number }> = [];
  const suppressions: Array<{ tenant: string; code: string }> = [];
  const places = { prises: 0, rendues: 0 };
  const plafond = { accepte: true, attenteMs: 0 };
  const depot = {
    medias: { getByCode: async () => null },
    create: async (tenant: string, input: { mime: RcsMediaResume['mime']; bytes: Buffer; nom: string | null }) => {
      if (o.quotaDepasse === true) throw new LimiteOffreError(tenant, 'stockageOctets', 100 * 1024 * 1024);
      depots.push({ tenant, mime: input.mime, taille: input.bytes.length, nom: input.nom });
      const media = resume({ mime: input.mime, taille: input.bytes.length, nom: input.nom });
      return { media, url: media.url, existant: o.existant === true };
    },
    lister: async (tenant: string) => ({
      fichiers: tenant === T ? [resume({}), resume({ id: 'm2', code: 'zyxwvtsrqpnmkjhgfedcba9876', mime: 'application/pdf', nom: 'Tarifs.pdf', url: 'https://api.example/m/zyxwvtsrqpnmkjhgfedcba9876.pdf' })] : [],
      occupation: 1234, quota: 100 * 1024 * 1024,
    }),
    supprimer: async (tenant: string, code: string) => { suppressions.push({ tenant, code }); return o.suppression ?? { issue: 'supprime' as const }; },
    lire: async () => null,
  } as unknown as RcsMediaRouteDeps;
  const deps = {
    medias: {
      depot,
      telecharger: async (url: string, p: number) => { telecharges.push({ url, plafond: p }); return o.fichier ?? { octets: PNG }; },
      places: { prendre: () => { if (o.placesPrises === true) return null; places.prises += 1; return () => { places.rendues += 1; }; } },
    },
    couteux: { consommer: async () => ({ ...plafond }) },
  } as unknown as DepsMcp;
  return { deps, depots, telecharges, suppressions, places, plafond };
}

describe('la médiathèque depuis Claude (CSM, B10, livraison 7e-2)', () => {
  it('les trois outils sont de la fonction des scénarios, comme l’écran ; ajouter et supprimer exigent une personne', () => {
    for (const nom of ['list_media', 'add_media', 'delete_media']) expect(outil(nom).fonction, nom).toBe('scenarios');
    expect(outil('list_media').exigePersonne).toBeUndefined();
    expect(outil('add_media').exigePersonne).toBe(true);
    expect(outil('delete_media').exigePersonne).toBe(true);
  });

  it('list_media : les fichiers de l’espace, l’adresse publique d’une image seulement, le stockage et le quota', async () => {
    const { deps } = monter();
    expect(await outil('list_media').executer(deps, T, {}, null)).toEqual({
      files: [
        { code: CODE, name: 'Carte.png', type: 'image/png', size_bytes: 72, created_at: '2026-11-30T09:00:00.000Z', url: `https://api.example/m/${CODE}.png` },
        // Un PDF n'est pas servi à son adresse `/m/` : la console l'ouvre sous session.
        { code: 'zyxwvtsrqpnmkjhgfedcba9876', name: 'Tarifs.pdf', type: 'application/pdf', size_bytes: 72, created_at: '2026-11-30T09:00:00.000Z', url: 'https://api.example/m/zyxwvtsrqpnmkjhgfedcba9876.pdf' },
      ],
      used_bytes: 1234, quota_bytes: 100 * 1024 * 1024,
    });
  });

  it('🔴 add_media : télécharge sous le plafond le plus haut, juge sur les octets comme l’écran, dépose au nom de l’adresse', async () => {
    const { deps, depots, telecharges, places } = monter();
    const r = await outil('add_media').executer(deps, T, { url: 'https://cdn.client.fr/visuels/Carte%20Noel.png' }, CSM);
    expect(telecharges).toEqual([{ url: 'https://cdn.client.fr/visuels/Carte%20Noel.png', plafond: TAILLE_VIDEO_PDF_MAX }]);
    expect(depots).toEqual([{ tenant: T, mime: 'image/png', taille: PNG.length, nom: 'Carte Noel.png' }]);
    expect(r).toEqual({ file: expect.objectContaining({ code: CODE, type: 'image/png', name: 'Carte Noel.png', url: `https://api.example/m/${CODE}.png` }), existing: false });
    // La place de la copie est rendue.
    expect(places).toEqual({ prises: 1, rendues: 1 });
  });

  it('add_media : le nom donné l’emporte ; un fichier déjà là est rendu tel quel ; un PDF rend son adresse, celle que send_message prend', async () => {
    const { deps, depots } = monter({ fichier: { octets: PDF }, existant: true });
    const r = await outil('add_media').executer(deps, T, { url: 'https://cdn.client.fr/a.pdf', name: 'Tarifs 2027.pdf' }, CSM);
    expect(depots).toEqual([{ tenant: T, mime: 'application/pdf', taille: PDF.length, nom: 'Tarifs 2027.pdf' }]);
    expect(r).toMatchObject({ file: { type: 'application/pdf', name: 'Tarifs 2027.pdf', url: expect.stringContaining('https://api.example/m/') }, existing: true });
  });

  it('🔴 add_media refuse comme l’écran, sans rien déposer : un MOV d’iPhone, une image trop lourde, un téléchargement refusé', async () => {
    const lourde = Buffer.concat([PNG, Buffer.alloc(TAILLE_IMAGE_MAX)]);
    const cas: Array<[{ octets: Buffer } | { refus: string }, string, RegExp | string]> = [
      [{ octets: MOV }, 'unsupported', REFUS_MOV],
      [{ octets: lourde }, 'too_large', /fichier trop lourd \(2 Mo maximum\)/],
      [{ refus: 'ce nom pointe vers une adresse interne' }, 'invalid_args', /^fichier : ce nom pointe vers une adresse interne$/],
      // Trop lourd au téléchargement : les deux plafonds de l'écran, dits ensemble (relecture de la 7e-2).
      [{ refus: 'fichier trop lourd : 16 Mo au plus' }, 'too_large', 'fichier trop lourd : 16 Mo au plus (2 Mo pour une image)'],
    ];
    for (const [fichier, code, message] of cas) {
      const { deps, depots, places } = monter({ fichier });
      const essai = outil('add_media').executer(deps, T, { url: 'https://cdn.client.fr/x' }, CSM);
      await expect(essai, code).rejects.toMatchObject({ code });
      await expect(essai).rejects.toThrow(message);
      expect(depots, code).toEqual([]);
      expect(places, code).toEqual({ prises: 1, rendues: 1 });
    }
  });

  it('🔴 add_media : sans personne, rien ; sous le plafond coûteux épuisé ou sans place, aucun téléchargement', async () => {
    const sans = monter();
    await expect(outil('add_media').executer(sans.deps, T, { url: 'https://cdn.client.fr/x.png' }, null)).rejects.toMatchObject({ code: 'forbidden' });
    expect(sans.telecharges).toEqual([]);
    const epuise = monter();
    epuise.plafond.accepte = false;
    epuise.plafond.attenteMs = 30_000;
    await expect(outil('add_media').executer(epuise.deps, T, { url: 'https://cdn.client.fr/x.png' }, CSM)).rejects.toMatchObject({ code: 'rate_limited' });
    expect(epuise.telecharges).toEqual([]);
    const occupe = monter({ placesPrises: true });
    await expect(outil('add_media').executer(occupe.deps, T, { url: 'https://cdn.client.fr/x.png' }, CSM)).rejects.toMatchObject({ code: 'rate_limited' });
    expect(occupe.telecharges).toEqual([]);
  });

  it('add_media : le quota de stockage de l’offre est le refus de la route, avec le lien de l’offre', async () => {
    const { deps, places } = monter({ quotaDepasse: true });
    await expect(outil('add_media').executer(deps, T, { url: 'https://cdn.client.fr/x.png' }, CSM))
      .rejects.toMatchObject({ code: 'plan_limit', precisions: { cause: 'plan_limit_reached', action: expect.stringMatching(/^https?:\/\//) } });
    expect(places).toEqual({ prises: 1, rendues: 1 });
  });

  it('🔴 delete_media : une personne ; un code mal formé ou inconnu n’existe pas ici ; un fichier qui sert est refusé en nommant où', async () => {
    const sans = monter();
    await expect(outil('delete_media').executer(sans.deps, T, { code: CODE }, null)).rejects.toMatchObject({ code: 'forbidden' });
    expect(sans.suppressions).toEqual([]);
    const mal = monter();
    await expect(outil('delete_media').executer(mal.deps, T, { code: 'pas-un-code' }, CSM)).rejects.toMatchObject({ code: 'not_found' });
    expect(mal.suppressions).toEqual([]);
    const inconnu = monter({ suppression: { issue: 'introuvable' } });
    await expect(outil('delete_media').executer(inconnu.deps, T, { code: CODE }, CSM)).rejects.toMatchObject({ code: 'not_found' });
    const sert = monter({ suppression: { issue: 'utilise', utilisations: [{ lieu: 'scenario', nom: 'Accueil' }, { lieu: 'campagne', nom: 'Noël' }] } });
    const refus = outil('delete_media').executer(sert.deps, T, { code: CODE }, CSM);
    await expect(refus).rejects.toMatchObject({ code: 'conflict' });
    await expect(refus).rejects.toThrow('ce fichier est encore utilisé par le scénario « Accueil », la campagne « Noël »');
  });

  it('delete_media : le fichier de l’espace du jeton, retiré par la suppression de l’écran', async () => {
    const { deps, suppressions } = monter();
    expect(await outil('delete_media').executer(deps, T, { code: CODE }, CSM)).toEqual({ code: CODE, deleted: true });
    expect(suppressions).toEqual([{ tenant: T, code: CODE }]);
  });
});
