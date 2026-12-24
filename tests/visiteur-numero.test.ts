import { describe, it, expect } from 'vitest';
import { e164DepuisSaisie, normalizePhone, paysDuNumero } from '../src/crm/phone';
import { trouverLigne } from '../src/google/reperage';
import { creerEcritureSheetsScenario, type DepsEcritureSheetsScenario } from '../src/google/ecriture-scenario';
import { schemaTravailSheets, type TravailSheets } from '../src/google/travail';
import type { ActionSheets } from '../src/workflow/engine';

/**
 * 🔴 L'IDENTIFIANT D'UN VISITEUR DU SITE N'EST JAMAIS UN NUMÉRO. Il porte trente-deux caractères au hasard, chiffres compris :
 * une bibliothèque qui cherche un numéro DANS un texte en trouve un dans certains (`0612345678` ci-dessous), et le visiteur
 * se confondrait avec le contact qui le porte vraiment. Chaque cas porte ce visiteur-là.
 */
const V = 'site_abcdef0612345678abcdefabcdefabcd';
const AUTRE = 'site_0123456789abcdef0123456789abcdef';
const T = '11111111-1111-4111-8111-111111111111';

describe('lire un numéro', () => {
  it('🔴 rien ne se lit dans l’identifiant d’un visiteur, même quand il contient les chiffres d’un vrai numéro', () => {
    for (const v of [V, `  ${V} `, AUTRE]) {
      expect(normalizePhone(v).e164, v).toBeUndefined();
      expect(e164DepuisSaisie(v), v).toBeNull();
      expect(paysDuNumero(v), v).toBeNull();
    }
    // Le témoin : le même numéro, seul.
    expect(normalizePhone('0612345678').e164).toBe('+33612345678');
    expect(e164DepuisSaisie('33612345678')).toBe('+33612345678');
    expect(paysDuNumero('33612345678')).toBe('FR');
  });
});

describe('Google Sheets : la ligne d’un visiteur', () => {
  it('🔴 se retrouve par son identifiant tel quel, jamais par les chiffres qu’il contient', () => {
    const telephones = ['Téléphone', '0612345678', AUTRE, ` ${V} `, V];
    expect(trouverLigne(telephones, null, V, null)).toEqual({ ligne: 4, doublons: 1 });
    // Et le contact qui porte vraiment ce numéro garde sa ligne à lui.
    expect(trouverLigne(telephones, null, '+33612345678', null)).toEqual({ ligne: 2, doublons: 0 });
    expect(trouverLigne(['Téléphone', '0612345678', AUTRE], null, V, null)).toBeNull();
  });

  const ACTION: ActionSheets = {
    kind: 'googleSheets', spreadsheetId: '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789', spreadsheetNom: 'Leads', onglet: 'Leads',
    mode: 'mettre_a_jour_ou_ajouter', colonneTelephone: 'Téléphone', colonneEspace: null,
    colonnes: [{ entete: 'Nom', source: { type: 'champ', cle: 'prenom' } }, { entete: 'Joindre', source: { type: 'calcul', valeur: 'telephone' } }],
  };
  const passer = async (waId: string, telephone: string | null): Promise<TravailSheets[]> => {
    const enfiles: TravailSheets[] = [];
    const deps: DepsEcritureSheetsScenario = {
      aLaConsole: async () => true, sheetChoisie: async () => true, contact: async () => ({ telephone, champs: { prenom: 'Léa' } }),
      resume: async () => null, nomEspace: async () => '', fuseau: async () => 'Europe/Paris',
      enfiler: async (t) => { enfiles.push(t); }, journal: { ouvrir: async () => 'j1', clore: async () => {} },
    };
    await creerEcritureSheetsScenario(deps)(T, waId, ACTION, { workflowId: null, nodeId: 'n1' });
    return enfiles;
  };

  it('🔴 le passage d’un visiteur écrit son identifiant dans la colonne du téléphone : c’est lui qui retrouvera sa ligne', async () => {
    const [t] = await passer(V, null);
    expect(schemaTravailSheets.safeParse(t).success).toBe(true);
    expect(t?.telephone).toBe(V);
    expect(t?.cellules).toEqual([{ entete: 'Nom', valeur: 'Léa' }, { entete: 'Joindre', valeur: V }, { entete: 'Téléphone', valeur: V }]);
  });

  it('un contact WhatsApp sans numéro (connu par son seul identifiant Meta) n’écrit rien, comme avant', async () => {
    expect(await passer('FR.1234567890', null)).toEqual([]);
    expect((await passer('33612345678', '+33612345678'))[0]?.telephone).toBe('+33612345678');
  });
});
