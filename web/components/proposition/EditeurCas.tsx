'use client';

import { BoutonConfirme } from '@/components/Confirmation';
import { Bouton, classesBouton } from '@/components/Bouton';
import { Icone } from '@/components/Icone';
import { useT } from '@/lib/i18n';
import { BORNES, casNeuf, volumeAffiche, volumeParAn, type CasUsage } from '@/lib/partage/proposition';
import { idNeuf } from '@/lib/saisie-proposition';
import { ChampListe, ChampNombre, ChampTexte, Grille } from './commun';

const MAX = 10;

/** Les cas d'usage WhatsApp de la page : à qui l'on écrit, combien de fois, et combien répondent. */
export function EditeurCas({ cas, onCas }: { cas: CasUsage[]; onCas: (c: CasUsage[]) => void }) {
  const t = useT();
  return (
    <div className="space-y-4">
      {cas.map((c, i) => {
        const changer = (patch: Partial<CasUsage>) => onCas(cas.map((x) => (x.id === c.id ? { ...x, ...patch } : x)));
        const parMois = c.periode === 'mois';
        return (
          <div key={c.id} className="space-y-4 rounded-carte border border-ink-200 p-4" data-testid="proposition-cas">
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <ChampTexte
                  libelle={t(`Cas d’usage ${i + 1}`, `Use case ${i + 1}`)} valeur={c.nom} max={80} testid="proposition-cas-nom"
                  exemple={t('Campagnes promotionnelles', 'Promotional campaigns')} onValeur={(nom) => changer({ nom })}
                />
              </div>
              <BoutonConfirme
                question={t('Retirer ce cas d’usage ?', 'Remove this use case?')} className={classesBouton('discret', 'petite', 'mb-1')}
                titre={t('Retirer le cas d’usage', 'Remove the use case')} testId="proposition-cas-retirer" onConfirme={() => onCas(cas.filter((x) => x.id !== c.id))}
              >
                <Icone nom="supprimer" titre={t('Retirer le cas d’usage', 'Remove the use case')} />
              </BoutonConfirme>
            </div>
            <ChampTexte
              libelle={t('Description, sous le nom', 'Description, under the name')} valeur={c.description} max={600} lignes={2}
              testid="proposition-cas-description" onValeur={(description) => changer({ description })}
            />
            <Grille>
              <ChampTexte
                libelle={t('Qui reçoit le message, au pluriel', 'Who gets the message, plural')} valeur={c.destinataires} max={40} exemple="prospects"
                testid="proposition-cas-destinataires" onValeur={(destinataires) => changer({ destinataires })}
              />
              <ChampListe
                libelle={t('Premier message', 'First message')} valeur={c.categorie} testid="proposition-cas-categorie"
                choix={[{ valeur: 'marketing', nom: 'Marketing' }, { valeur: 'utility', nom: 'Utility' }]} onValeur={(categorie) => changer({ categorie })}
              />
              <ChampListe
                libelle={t('Le volume se montre', 'The volume is shown')} valeur={c.periode} testid="proposition-cas-periode"
                choix={[{ valeur: 'an', nom: t('par an', 'per year') }, { valeur: 'mois', nom: t('par mois', 'per month') }]}
                onValeur={(periode) => changer({ periode, ...(Number.isNaN(c.volumeAnnuel) ? { volumeAnnuel: null } : {}) })}
              />
              {/* La clé change avec l'unité : le champ se relit alors du volume annuel, qui n'a pas bougé. */}
              <ChampNombre
                key={c.periode} libelle={t('Volume', 'Volume')} unite={parMois ? t('par mois', 'per month') : t('par an', 'per year')}
                valeur={c.volumeAnnuel === null ? null : volumeAffiche(c.volumeAnnuel, c.periode)} testid="proposition-cas-volume"
                borne={parMois ? { min: 0, max: volumeAffiche(BORNES.volumeAnnuel.max, 'mois'), decimales: 2 } : BORNES.volumeAnnuel}
                onValeur={(n) => changer({ volumeAnnuel: n === null ? null : volumeParAn(n, c.periode) })}
              />
              <ChampNombre
                libelle={t('Messages délivrés', 'Messages delivered')} unite="%" valeur={c.delivrance} borne={BORNES.taux} testid="proposition-cas-delivrance"
                onValeur={(delivrance) => changer({ delivrance })}
              />
              <ChampNombre
                libelle={t('Personnes qui répondent', 'People who reply')} unite="%" valeur={c.reponse} borne={BORNES.taux} testid="proposition-cas-reponse"
                onValeur={(reponse) => changer({ reponse })}
              />
              <ChampNombre
                libelle={t('Messages échangés avec chacune', 'Messages exchanged with each')} valeur={c.echanges} borne={BORNES.echanges}
                testid="proposition-cas-echanges" onValeur={(echanges) => changer({ echanges })}
              />
            </Grille>
          </div>
        );
      })}
      {cas.length < MAX && (
        <Bouton type="button" variante="secondaire" taille="petite" data-testid="proposition-cas-ajouter" onClick={() => onCas([...cas, casNeuf(idNeuf())])}>
          <Icone nom="ajouter" taille="petite" />{t('Ajouter un cas d’usage', 'Add a use case')}
        </Bouton>
      )}
    </div>
  );
}
