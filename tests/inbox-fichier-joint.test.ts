import { describe, expect, it } from 'vitest';
import { FichierNonPrepare, mediaDeLaMediatheque, messageDePieceJointe, type PreparerFichier } from '../src/inbox/fichier-joint';
import type { FichierPrepare } from '../src/meta/template-media';

/**
 * LA PIÈCE JOINTE DE L'INBOX ET LE MÉDIA DE `send_message` (2026-12-09) : un fichier de la médiathèque part déposé chez
 * Meta (son identifiant), jamais par son adresse, qu'une vidéo ou un PDF n'ont pas de publique.
 */
const T = 'tenant-1';
const CODE = '0123456789abcdefghjkmnpqrs';
const PDF_URL = `https://api.example/m/${CODE}.pdf`;
const IMG_URL = `https://api.example/m/${CODE}.png`;

function preparer(rendu: FichierPrepare | null): { fn: PreparerFichier; appels: Array<[string, string]> } {
  const appels: Array<[string, string]> = [];
  return { fn: async (t, url) => { appels.push([t, url]); return rendu; }, appels };
}

describe('messageDePieceJointe', () => {
  it('un PDF : son identifiant, sa légende, son nom, et la trace qui dit le fichier puis la légende', async () => {
    const p = preparer({ mediaId: 'mid-1', type: 'document', nom: 'Devis 42.pdf' });
    const m = await messageDePieceJointe(p.fn, T, PDF_URL, 'Voici votre devis');
    expect(p.appels).toEqual([[T, PDF_URL]]);
    expect(m).toEqual({
      corps: { type: 'document', document: { id: 'mid-1', caption: 'Voici votre devis', filename: 'Devis 42.pdf' } },
      trace: '[document : Devis 42.pdf]\nVoici votre devis',
      type: 'document',
    });
  });

  it('une image sans légende : ni caption ni filename, la trace dit le genre', async () => {
    const p = preparer({ mediaId: 'mid-2', type: 'image', nom: null });
    const m = await messageDePieceJointe(p.fn, T, IMG_URL, null);
    expect(m).toEqual({ corps: { type: 'image', image: { id: 'mid-2' } }, trace: '[image]', type: 'image' });
  });

  it('une adresse hors médiathèque est refusée sans rien déposer', async () => {
    const p = preparer({ mediaId: 'x', type: 'image', nom: null });
    await expect(messageDePieceJointe(p.fn, T, 'https://ailleurs.example/a.png', null)).rejects.toBeInstanceOf(FichierNonPrepare);
    expect(p.appels).toEqual([]);
  });

  it('un dépôt impossible (fichier supprimé, d’un autre espace) est un refus, jamais un envoi', async () => {
    await expect(messageDePieceJointe(preparer(null).fn, T, PDF_URL, null)).rejects.toBeInstanceOf(FichierNonPrepare);
  });
});

describe('mediaDeLaMediatheque', () => {
  it('un lien de la médiathèque devient l’identifiant déposé, le reste du média gardé, le nom posé', async () => {
    const p = preparer({ mediaId: 'mid-3', type: 'document', nom: 'Tarifs.pdf' });
    const corps = { type: 'document', document: { link: PDF_URL, caption: 'Nos tarifs' } };
    expect(await mediaDeLaMediatheque(p.fn, T, corps)).toEqual({ type: 'document', document: { id: 'mid-3', caption: 'Nos tarifs', filename: 'Tarifs.pdf' } });
    expect(p.appels).toEqual([[T, PDF_URL]]);
  });

  it('un nom donné par l’appelant l’emporte sur celui de la médiathèque', async () => {
    const p = preparer({ mediaId: 'mid-4', type: 'document', nom: 'Tarifs.pdf' });
    const corps = { type: 'document', document: { link: PDF_URL, filename: 'Grille 2027.pdf' } };
    expect(await mediaDeLaMediatheque(p.fn, T, corps)).toEqual({ type: 'document', document: { id: 'mid-4', filename: 'Grille 2027.pdf' } });
  });

  it('une adresse publique quelconque, un texte ou un média par identifiant partent tels quels, sans dépôt', async () => {
    const p = preparer({ mediaId: 'x', type: 'image', nom: null });
    const ailleurs = { type: 'image', image: { link: 'https://cdn.client.fr/a.png' } };
    const texte = { type: 'text', text: { body: 'bonjour' } };
    const parId = { type: 'video', video: { id: 'deja-la' } };
    expect(await mediaDeLaMediatheque(p.fn, T, ailleurs)).toBe(ailleurs);
    expect(await mediaDeLaMediatheque(p.fn, T, texte)).toBe(texte);
    expect(await mediaDeLaMediatheque(p.fn, T, parId)).toBe(parId);
    expect(p.appels).toEqual([]);
  });

  it('un fichier d’un autre genre que le type annoncé est refusé : rien ne part', async () => {
    const p = preparer({ mediaId: 'mid-5', type: 'document', nom: 'a.pdf' });
    await expect(mediaDeLaMediatheque(p.fn, T, { type: 'image', image: { link: PDF_URL } })).rejects.toBeInstanceOf(FichierNonPrepare);
  });

  it('un dépôt impossible lève, plutôt que de laisser partir un lien que Meta ne livrerait pas', async () => {
    await expect(mediaDeLaMediatheque(preparer(null).fn, T, { type: 'video', video: { link: `https://api.example/m/${CODE}.mp4` } }))
      .rejects.toBeInstanceOf(FichierNonPrepare);
  });
});

describe('mediaDeLaMediatheque : une image envoyée en document', () => {
  it('reste permise, comme par le lien : elle part en document, sous son nom', async () => {
    const p = preparer({ mediaId: 'mid-6', type: 'image', nom: 'Plan.png' });
    expect(await mediaDeLaMediatheque(p.fn, T, { type: 'document', document: { link: IMG_URL } }))
      .toEqual({ type: 'document', document: { id: 'mid-6', filename: 'Plan.png' } });
  });
});
