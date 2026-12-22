'use client';

import { useEffect, useState } from 'react';
import { BoutonConfirme } from '@/components/Confirmation';
import { Bouton, classesBouton } from '@/components/Bouton';
import { MbaNotice } from '@/components/MbaNotice';
import { Modale } from '@/components/Modale';
import { Squelette } from '@/components/Squelette';
import { adressePublique, changerMotDePasseProposition, lireMotDePasseProposition } from '@/lib/api/propositions';
import { useT } from '@/lib/i18n';
import { useGeste } from './commun';

/** Ce qu'on donne au client : l'adresse de sa page et son mot de passe. `connu` : celui que la mise en ligne vient de rendre. */
export function FenetreAcces({ jeton, page, connu = null, onPerdue, onFermer }: {
  jeton: string;
  page: { id: string; nom: string; entreprise: string };
  connu?: string | null;
  onPerdue: () => void;
  onFermer: () => void;
}) {
  const t = useT();
  const { enCours, refus, faire } = useGeste(onPerdue);
  const [motDePasse, setMotDePasse] = useState(connu);
  const [change, setChange] = useState(false);
  const [copie, setCopie] = useState(false);
  const adresse = adressePublique(page.nom);

  const demander = async (geste: typeof lireMotDePasseProposition): Promise<boolean> => {
    const r = await faire(() => geste(jeton, page.id));
    // Sans réponse, on ignore s'il a changé : l'ancien ne se donne plus, il se relit.
    setMotDePasse(r?.motDePasse ?? null);
    return r !== null;
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- une seule lecture, à l'ouverture : elle laisse une trace au journal.
  useEffect(() => { if (connu === null) void demander(lireMotDePasseProposition); }, []);

  const copier = async () => {
    try {
      await navigator.clipboard.writeText(`${adresse}\n${t('Mot de passe', 'Password')} : ${motDePasse}`);
      setCopie(true);
    } catch { /* presse-papiers refusé : les deux lignes se sélectionnent à la main */ }
  };

  return (
    <Modale titre={t(`Donner la page à ${page.entreprise}`, `Share the page with ${page.entreprise}`)} testId="proposition-acces" onClose={onFermer}>
      <div className="space-y-4 text-sm text-ink-900">
        {refus && <MbaNotice kind="error" testid="proposition-acces-refus">{refus.texte}</MbaNotice>}
        {motDePasse === null ? !refus && <Squelette lignes={2} /> : (
          <>
            {change && (
              <MbaNotice kind="success" testid="proposition-acces-change">
                {t('Mot de passe changé : l’ancien n’ouvre plus la page.', 'Password changed: the old one no longer opens the page.')}
              </MbaNotice>
            )}
            <dl className="space-y-3">
              <div>
                <dt className="text-xs font-medium text-ink-500">{t('Adresse', 'Address')}</dt>
                <dd className="break-all">
                  <a className="text-brand-600 hover:underline" href={adresse} target="_blank" rel="noreferrer" data-testid="proposition-acces-adresse">{adresse}</a>
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-ink-500">{t('Mot de passe', 'Password')}</dt>
                <dd className="select-all break-all text-lg font-semibold tabular-nums" data-testid="proposition-acces-mot-de-passe">{motDePasse}</dd>
              </div>
            </dl>
            <p className="text-xs leading-relaxed text-ink-500">
              {t(
                'Il se dicte : ni les majuscules, ni les tirets, ni les accents ne comptent. Il ne change pas quand vous modifiez la page.',
                'It can be dictated: capitals, dashes and accents do not matter. It stays the same when you edit the page.',
              )}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Bouton type="button" data-testid="proposition-acces-copier" onClick={() => { void copier(); }}>
                {copie ? t('Copié', 'Copied') : t('Copier l’adresse et le mot de passe', 'Copy the address and password')}
              </Bouton>
              <BoutonConfirme
                question={t('L’ancien n’ouvrira plus la page. Changer ?', 'The old one will stop opening the page. Change it?')} disabled={enCours}
                className={classesBouton('secondaire')} testId="proposition-acces-changer"
                onConfirme={() => { void demander(changerMotDePasseProposition).then((fait) => { if (fait) { setChange(true); setCopie(false); } }); }}
              >
                {t('Changer le mot de passe', 'Change the password')}
              </BoutonConfirme>
            </div>
          </>
        )}
      </div>
    </Modale>
  );
}
