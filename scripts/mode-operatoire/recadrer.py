"""
Les captures du panneau « Dans la fenêtre de Meta » (lot 3 du tunnel du numéro) : les captures des fiches d'aide,
recadrées sur le contenu de la boîte de Meta pour rester lisibles dans un panneau de 380 px. Relancer après le
remplacement d'une capture d'aide :  python -I scripts/mode-operatoire/recadrer.py   (depuis la racine du dépôt).
Une seule capture par écran : les captures « anglaises » des fiches montrent la fenêtre de Meta en français ; la console
dit la consigne et les libellés de Meta dans la langue de la personne (spec du tunnel, § 9.3).
"""
from pathlib import Path
from PIL import Image

RACINE = Path(__file__).resolve().parents[2]
AIDE = RACINE / 'site' / 'img' / 'aide'
SORTIE = RACINE / 'web' / 'public' / 'mode-operatoire'

# Clé de l'écran : (fiche d'aide, numéro de son étape).
ECRANS = {
    'numero-fourni': ('numero-fourni-par-messaging-me', 4),
    'portefeuille': ('numero-fourni-par-messaging-me', 5),
    'terminer-fourni': ('numero-fourni-par-messaging-me', 6),
    'numero-application': ('garder-mon-application-whatsapp-business', 2),
    'profil': ('garder-mon-application-whatsapp-business', 3),
    'portefeuille-application': ('garder-mon-application-whatsapp-business', 4),
    'entreprise': ('garder-mon-application-whatsapp-business', 5),
    'qr': ('garder-mon-application-whatsapp-business', 6),
    'compte-whatsapp': ('garder-mon-application-whatsapp-business', 7),
    'partage': ('garder-mon-application-whatsapp-business', 8),
    'terminer-application': ('garder-mon-application-whatsapp-business', 9),
}


def boite(im: Image.Image) -> tuple[int, int, int, int]:
    """La boîte blanche de Meta, puis son contenu : les colonnes et lignes où quelque chose est écrit."""
    W, H = im.size
    px = im.load()
    blanc = lambda x, y: min(px[x, y]) >= 250
    cols = [x for x in range(W) if sum(blanc(x, y) for y in range(0, H, 8)) > 0.45 * (H / 8)]
    x0, x1 = cols[0], cols[-1]
    encre = lambda x, y: min(px[x, y]) < 200
    lignes = [y for y in range(H) if any(encre(x, y) for x in range(x0 + 4, x1 - 4, 2))]
    colonnes = [x for x in range(x0 + 4, x1 - 4) if any(encre(x, y) for y in range(lignes[0], lignes[-1], 2))]
    marge = 14
    return (max(0, colonnes[0] - marge), max(0, lignes[0] - marge), min(W, colonnes[-1] + marge), min(H, lignes[-1] + marge))


def resserrer(im: Image.Image, b: tuple[int, int, int, int]) -> list[tuple[int, int]]:
    """Les bandes de lignes à garder : un blanc de plus de 48 px (le vide du milieu d'une boîte de Meta) se ramène à 20 px,
    pour qu'un écran tienne dans le panneau sans défiler pour rien."""
    px = im.load()
    encre = [any(min(px[x, y]) < 200 for x in range(b[0], b[2], 2)) for y in range(b[1], b[3])]
    bandes, debut, vide = [], 0, 0
    for i, e in enumerate(encre):
        if e:
            if vide > 48:
                bandes.append((b[1] + debut, b[1] + i - vide + 10))
                debut = i - 10
            vide = 0
        else:
            vide += 1
    bandes.append((b[1] + debut, b[3]))
    return bandes


def coller(im: Image.Image, b: tuple[int, int, int, int], bandes: list[tuple[int, int]]) -> Image.Image:
    morceaux = [im.crop((b[0], y0, b[2], y1)) for y0, y1 in bandes]
    sortie = Image.new('RGB', (b[2] - b[0], sum(m.height for m in morceaux)), 'white')
    y = 0
    for m in morceaux:
        sortie.paste(m, (0, y))
        y += m.height
    return sortie


def main() -> None:
    SORTIE.mkdir(parents=True, exist_ok=True)
    for cle, (fiche, n) in ECRANS.items():
        fr = Image.open(AIDE / fiche / f'etape-{n}.webp').convert('RGB')
        b = boite(fr)
        bandes = resserrer(fr, b)
        sortie = coller(fr, b, bandes)
        sortie.save(SORTIE / f'{cle}.webp', 'WEBP', quality=88)
        print(cle, f'{sortie.width}x{sortie.height}')


if __name__ == '__main__':
    main()
