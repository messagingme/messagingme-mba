'use client';

import { useRef, useState } from 'react';
import { createFlowJson, updateFlowJson, type ErreurFlowJson } from '@/lib/api';
import { ApiError } from '@/lib/http';
import { useT } from '@/lib/i18n';
import { inputClsAuto } from '@/lib/ui';
import { Bouton } from '@/components/Bouton';

/**
 * L'ÉDITEUR D'UN FORMULAIRE ÉCRIT EN JSON (Julien, 2026-12-04) : le Flow JSON de Meta, envoyé tel quel. Pour ce que le
 * constructeur ne sait pas faire (une liste qui change selon une réponse, `If`, `Switch`, plusieurs chemins). Le texte
 * part sans être reformaté : la ligne que Meta donne dans son refus est celle qu'on voit ici, et un clic dessus y mène.
 */
export function FlowJsonEditeur({ tenantId, mode, flowId, initialName = '', initialJson = '', onDone }: {
  tenantId: string;
  mode: 'create' | 'edit';
  flowId?: string;
  initialName?: string;
  initialJson?: string;
  onDone: () => void;
}) {
  const t = useT();
  const [name, setName] = useState(initialName);
  const [json, setJson] = useState(initialJson);
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [erreurs, setErreurs] = useState<ErreurFlowJson[]>([]);
  const zone = useRef<HTMLTextAreaElement>(null);

  /** Place le curseur au début de la ligne désignée par Meta, et la sélectionne. */
  function allerA(ligne: number) {
    const el = zone.current;
    if (!el) return;
    const lignes = json.split('\n');
    const debut = lignes.slice(0, ligne - 1).reduce((n, l) => n + l.length + 1, 0);
    const fin = debut + (lignes[ligne - 1]?.length ?? 0);
    el.focus();
    el.setSelectionRange(debut, fin);
    // Une ligne fait environ 16 px dans cette police : assez pour l'amener à l'écran sans mesurer.
    el.scrollTop = Math.max(0, (ligne - 5) * 16);
  }

  async function envoyer() {
    setErreur(null);
    setErreurs([]);
    if (mode === 'create' && name.trim() === '') {
      setErreur(t('Donnez un nom au formulaire.', 'Give the form a name.'));
      return;
    }
    try {
      JSON.parse(json);
    } catch (err) {
      setErreur(`${t('JSON illisible', 'Unreadable JSON')} : ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    setEnCours(true);
    try {
      if (mode === 'edit' && flowId) await updateFlowJson(tenantId, flowId, json);
      else await createFlowJson(tenantId, { name: name.trim(), flow_json: json });
      onDone();
    } catch (err) {
      setErreur(err instanceof Error ? err.message : t('Envoi impossible', 'Sending failed'));
      const corps = err instanceof ApiError ? (err.corps as { erreurs?: unknown } | undefined) : undefined;
      if (Array.isArray(corps?.erreurs)) setErreurs(corps.erreurs as ErreurFlowJson[]);
    } finally {
      setEnCours(false);
    }
  }

  return (
    <div className="space-y-3" data-testid="flow-json-editeur">
      <p className="text-xs text-ink-500">
        {t('Le Flow JSON de Meta part tel quel dans votre compte WhatsApp. Sans serveur : navigate, update_data et complete, pas de data_exchange. Les réponses se rangent dans la fiche depuis le bloc Formulaire d’un scénario ; une case de consentement écrite ici n’inscrit personne au marketing. Pour l’attacher au bouton d’un modèle, nommez son premier écran FORM.',
          'Meta’s Flow JSON goes to your WhatsApp account as is. No server: navigate, update_data and complete, no data_exchange. Answers are saved to the contact record from the Form block of a scenario; an opt-in written here subscribes nobody to marketing. To attach it to a template button, name its first screen FORM.')}
      </p>
      {mode === 'create' && (
        <div>
          <label className="mb-1 block text-xs font-medium text-ink-700" htmlFor="flow-json-nom">{t('Nom', 'Name')}</label>
          <input id="flow-json-nom" data-testid="flow-json-nom" value={name} onChange={(e) => setName(e.target.value)} className={`${inputClsAuto} w-full`} placeholder={t('Demande de rappel', 'Callback request')} />
        </div>
      )}
      <div>
        <label className="mb-1 block text-xs font-medium text-ink-700" htmlFor="flow-json-texte">Flow JSON</label>
        <textarea
          id="flow-json-texte"
          data-testid="flow-json-texte"
          ref={zone}
          value={json}
          onChange={(e) => setJson(e.target.value)}
          rows={28}
          spellCheck={false}
          wrap="off"
          className={`${inputClsAuto} w-full font-mono text-xs leading-4`}
          placeholder={'{\n  "version": "7.2",\n  "screens": [ ... ]\n}'}
        />
      </div>
      {erreur && <p className="rounded-controle bg-danger-50 px-3 py-2 text-sm text-danger-700">{erreur}</p>}
      {erreurs.length > 0 && (
        <ul className="space-y-1 text-xs" data-testid="flow-json-erreurs">
          {erreurs.map((e, i) => (
            <li key={i} className="text-danger-700">
              {e.ligne !== undefined
                ? <button onClick={() => allerA(e.ligne!)} className="font-medium underline hover:text-danger-900">{t('Ligne', 'Line')} {e.ligne}{e.colonne !== undefined ? `, ${t('colonne', 'column')} ${e.colonne}` : ''}</button>
                : null}
              {e.ligne !== undefined ? ' : ' : ''}{e.message}
            </li>
          ))}
        </ul>
      )}
      <div className="flex justify-end">
        <Bouton enCours={enCours} disabled={enCours} onClick={() => void envoyer()}>
          {mode === 'edit' ? t('Enregistrer le brouillon', 'Save the draft') : t('Créer chez Meta', 'Create at Meta')}
        </Bouton>
      </div>
    </div>
  );
}
