import { createCipheriv, createHmac, randomBytes } from 'node:crypto';
import { getMediaKeys } from '@whiskeysockets/baileys';
import { describe, expect, it, vi } from 'vitest';
import {
  adresseDuMedia, CAPTURE_MAX_OCTETS, dechiffrerImage, lireCapture, telechargerCapture, TEXTE_CAPTURE_MAX, type DepsCapture,
} from '../src/application/capture';
import { NOTE_CAPTURE, natureDuMouvement } from '../src/agent/natures-credit';

/**
 * LIRE UNE CAPTURE REÇUE PAR LA FILIÈRE APPLICATION (2026-12-23). Le déchiffrement est tenu contre les clés que Baileys
 * dérive lui-même : le worker ne le charge pas, ce test si.
 */
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('les octets d’un écran')]);
const cle = randomBytes(32);
async function chiffrer(clair: Buffer): Promise<Buffer> {
  const k = await getMediaKeys(cle, 'image');
  const c = createCipheriv('aes-256-cbc', k.cipherKey, k.iv);
  const corps = Buffer.concat([c.update(clair), c.final()]);
  return Buffer.concat([corps, createHmac('sha256', k.macKey!).update(k.iv).update(corps).digest().subarray(0, 10)]);
}
const image = { cle: cle.toString('base64'), chemin: '/v/t62.7118-24/abc.enc?ccb=11-4&oh=x' };

describe('l’image chez WhatsApp', () => {
  it('🔴 se déchiffre avec les clés de Baileys ; un octet changé ou une autre clé, et rien ne sort', async () => {
    const chiffre = await chiffrer(PNG);
    expect(dechiffrerImage(chiffre, cle)).toEqual(PNG);
    const altere = Buffer.from(chiffre); altere[3]! ^= 1;
    expect(() => dechiffrerImage(altere, cle)).toThrow('altérée');
    expect(() => dechiffrerImage(chiffre, randomBytes(32))).toThrow('altérée');
    expect(() => dechiffrerImage(Buffer.alloc(4), cle)).toThrow('vide');
  });

  it('🔴 le chemin vient de l’expéditeur : aucun ne fait quitter l’hôte de WhatsApp', () => {
    expect(adresseDuMedia(image.chemin).href).toBe(`https://mmg.whatsapp.net${image.chemin}`);
    for (const chemin of ['@169.254.169.254/latest', '.pirate.example/x', ':8080/x', ':x@10.0.0.1/']) {
      expect(() => adresseDuMedia(chemin), chemin).toThrow();
    }
  });

  it('🔴 le téléchargement ne suit aucune redirection et s’arrête au plafond', async () => {
    const chiffre = await chiffrer(PNG);
    const appels: Array<[string, RequestInit | undefined]> = [];
    const rendre = (corps: Buffer, statut = 200) => (async (u: URL, o?: RequestInit) => {
      appels.push([String(u), o]);
      return new Response(new Uint8Array(corps), { status: statut });
    }) as unknown as typeof fetch;
    const signal = AbortSignal.timeout(5_000);
    expect(await telechargerCapture(image, signal, rendre(chiffre))).toEqual(PNG);
    expect(appels[0]![1]).toMatchObject({ redirect: 'error', signal });
    await expect(telechargerCapture(image, signal, rendre(Buffer.alloc(CAPTURE_MAX_OCTETS + 1)))).rejects.toThrow('trop lourde');
    await expect(telechargerCapture(image, signal, rendre(chiffre, 410))).rejects.toThrow('410');
  });
});

function monter(o: Partial<DepsCapture> & { acces?: 'ok' | 'epuise'; texte?: string | null; finish?: string; range?: boolean } = {}) {
  const ranges: unknown[][] = [];
  const debits: unknown[][] = [];
  const completer = vi.fn(async () => ({
    texte: o.texte === undefined ? 'Fenêtre de Meta. « Ce numéro est déjà enregistré ».' : o.texte,
    appelsOutils: [], finish: o.finish ?? 'stop', usage: { tokensIn: 1, tokensOut: 1, tokensCaches: 0, coutDollars: 0.001 },
  }));
  const deps: DepsCapture = {
    telecharger: async () => PNG,
    completer: completer as unknown as DepsCapture['completer'],
    modele: 'vision/essai',
    ranger: async (...a) => { ranges.push(a); return o.range ?? true; },
    facturation: { acces: async () => o.acces ?? 'ok', commissionPour: async () => 10, tauxEurParDollar: 1, debiter: async (...a) => { debits.push(a); } },
    ...(o.telecharger ? { telecharger: o.telecharger } : {}),
  };
  return { deps, ranges, debits, completer };
}
const message = { id: 'app:c:WA1', legende: 'Je bloque ici' as string | null, image };

describe('lireCapture', () => {
  it('🔴 range ce que l’image montre, la légende devant, et débite l’espace', async () => {
    const m = monter();
    await lireCapture(m.deps, 't1', message);
    expect(m.ranges).toHaveLength(1);
    const [espace, id, texte, modele] = m.ranges[0]! as string[];
    expect([espace, id, modele]).toEqual(['t1', 'app:c:WA1', 'vision/essai']);
    expect(texte).toMatch(/^Je bloque ici\n\[Image envoyée/);
    expect(texte).toContain('déjà enregistré');
    expect(m.debits).toEqual([['t1', 1_100, NOTE_CAPTURE]]);
    expect(natureDuMouvement('conso', NOTE_CAPTURE)).toBe('transcription');
    const { messages } = (m.completer.mock.calls[0] as unknown as [{ messages: Array<{ content: Array<Record<string, unknown>> }> }])[0];
    expect(messages[0]!.content[1]).toEqual({ type: 'image_url', image_url: { url: `data:image/png;base64,${PNG.toString('base64')}` } });
  });

  it('🔴 lit sans réflexion, qui mangeait la limite de jetons ; une lecture coupée se dit à l’agent', async () => {
    const entiere = monter();
    await lireCapture(entiere.deps, 't1', message);
    expect(entiere.completer).toHaveBeenCalledWith(expect.objectContaining({ sansReflexion: true, maxTokens: 800 }));
    expect(entiere.ranges[0]![2]).not.toContain('coupée');
    const coupee = monter({ texte: 'Il s’agit d’une fenêtre de Meta, pour l’ajout d’un numéro', finish: 'length' });
    await lireCapture(coupee.deps, 't1', message);
    expect(coupee.ranges[0]![2]).toMatch(/d’un numéro \[lecture coupée ici\]$/);
  });

  it('🔴 ne lève jamais : image perdue, fichier qui n’est pas une image, modèle muet, crédit épuisé', async () => {
    const perdue = monter({ telecharger: async () => { throw new Error('410'); } });
    const pasUneImage = monter({ telecharger: async () => Buffer.from('%PDF-1.7 un document') });
    const muet = monter({ texte: null });
    const epuise = monter({ acces: 'epuise' });
    for (const m of [perdue, pasUneImage, muet, epuise]) {
      await expect(lireCapture(m.deps, 't1', message)).resolves.toBeUndefined();
      expect(m.ranges).toEqual([]);
      expect(m.debits).toEqual([]);
    }
    for (const m of [perdue, pasUneImage, epuise]) expect(m.completer).not.toHaveBeenCalled();
  });

  it('déjà rangée, elle ne se paie pas deux fois ; un texte trop long se coupe', async () => {
    const deja = monter({ range: false });
    await lireCapture(deja.deps, 't1', message);
    expect(deja.debits).toEqual([]);
    const long = monter({ texte: 'x'.repeat(5_000) });
    await lireCapture(long.deps, 't1', { ...message, legende: null });
    expect(long.ranges[0]![2]).toHaveLength(TEXTE_CAPTURE_MAX);
  });
});
