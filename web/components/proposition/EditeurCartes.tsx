'use client';

import { BoutonConfirme } from '@/components/Confirmation';
import { Bouton, classesBouton } from '@/components/Bouton';
import { Icone } from '@/components/Icone';
import { useT } from '@/lib/i18n';
import { CARTE, type Carte } from '@/lib/partage/proposition';
import { carteTropLongue } from '@/lib/saisie-proposition';
import { ChampTexte } from './commun';

const MAX = 12;

/** Les cartes de la mise en place : un titre, et une ligne par point. */
export function EditeurCartes({ cartes, onCartes }: { cartes: Carte[]; onCartes: (c: Carte[]) => void }) {
  const t = useT();
  const changer = (i: number, patch: Partial<Carte>) => onCartes(cartes.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  return (
    <div className="space-y-3">
      {cartes.map((c, i) => (
        // Leur nombre dans la clé : une question « Retirer ? » laissée ouverte se referme quand une carte part, au lieu de
        // passer à la suivante.
        <div key={`${cartes.length}-${i}`} className="space-y-3 rounded-carte border border-ink-200 p-4" data-testid="proposition-carte">
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <ChampTexte
                libelle={t(`Carte ${i + 1}`, `Card ${i + 1}`)} valeur={c.titre} max={120} testid="proposition-carte-titre"
                exemple={t('Titre de la carte', 'Card title')} onValeur={(titre) => changer(i, { titre })}
              />
            </div>
            <BoutonConfirme
              question={t('Retirer cette carte ?', 'Remove this card?')} className={classesBouton('discret', 'petite', 'mb-1')}
              titre={t('Retirer la carte', 'Remove the card')} testId="proposition-carte-retirer" onConfirme={() => onCartes(cartes.filter((_, j) => j !== i))}
            >
              <Icone nom="supprimer" titre={t('Retirer la carte', 'Remove the card')} />
            </BoutonConfirme>
          </div>
          <ChampTexte
            libelle={t('Ce qu’on y fait, une ligne par point', 'What it covers, one line per point')} valeur={c.points.join('\n')} max={7300}
            lignes={Math.min(8, Math.max(3, c.points.length + 1))} testid="proposition-carte-points" onValeur={(texte) => changer(i, { points: texte.split('\n') })}
            faux={carteTropLongue(c) ? t(`${CARTE.points} points au plus, de ${CARTE.caracteres} caractères chacun`, `${CARTE.points} points at most, ${CARTE.caracteres} characters each`) : null}
          />
        </div>
      ))}
      {cartes.length < MAX && (
        <Bouton type="button" variante="secondaire" taille="petite" data-testid="proposition-carte-ajouter" onClick={() => onCartes([...cartes, { titre: '', points: [] }])}>
          <Icone nom="ajouter" taille="petite" />{t('Ajouter une carte', 'Add a card')}
        </Bouton>
      )}
    </div>
  );
}
