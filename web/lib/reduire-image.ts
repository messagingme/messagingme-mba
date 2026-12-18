import { CAPTURE_MAX_OCTETS, dimensionsReduites, octetsDuBase64 } from './support-connexion';

/** Une capture prête à partir : son base64 nu (ce que la route attend), son aperçu (`data:`), son poids décodé. */
export interface CaptureReduite {
  donnees: string;
  apercu: string;
  octets: number;
}

/** Les qualités essayées, de la plus fidèle à la plus légère : la seconde ne sert qu'à une image qui dépasse 2 Mo. */
const QUALITES = [0.85, 0.6] as const;

/**
 * Réduit une capture dans le navigateur avant l'envoi (spec § 10.1) : 1 600 px au plus sur son grand côté, en JPEG, que
 * tous les navigateurs savent écrire (Safari n'écrit pas le WebP). Une capture d'écran de 4 Mo en PNG en pèse quelques
 * centaines de ko à l'arrivée, sous la borne de 2 Mo de la route.
 *
 * `illisible` : le navigateur ne sait pas décoder le fichier (ce n'est pas une image, ou un format qu'il ignore).
 * `trop_grosse` : même réduite et compressée, elle dépasse la borne.
 * Le fond est peint en blanc : la transparence d'un PNG deviendrait noire en JPEG.
 */
export async function reduireImage(fichier: Blob): Promise<CaptureReduite | 'illisible' | 'trop_grosse'> {
  let image: ImageBitmap;
  try {
    image = await createImageBitmap(fichier);
  } catch {
    return 'illisible';
  }
  try {
    const { largeur, hauteur } = dimensionsReduites(image.width, image.height);
    const toile = document.createElement('canvas');
    toile.width = largeur;
    toile.height = hauteur;
    const dessin = toile.getContext('2d');
    if (!dessin) return 'illisible';
    dessin.fillStyle = '#ffffff';
    dessin.fillRect(0, 0, largeur, hauteur);
    dessin.drawImage(image, 0, 0, largeur, hauteur);
    for (const qualite of QUALITES) {
      const apercu = toile.toDataURL('image/jpeg', qualite);
      const donnees = apercu.slice(apercu.indexOf(',') + 1);
      const octets = octetsDuBase64(donnees);
      // Une toile que le navigateur refuse d'écrire rend `data:,` : rien à envoyer.
      if (octets === 0) return 'illisible';
      if (octets <= CAPTURE_MAX_OCTETS) return { donnees, apercu, octets };
    }
    return 'trop_grosse';
  } finally {
    image.close();
  }
}
