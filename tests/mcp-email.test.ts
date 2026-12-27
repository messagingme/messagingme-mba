import { describe, it, expect } from 'vitest';
import { OUTILS, outilsPour, type DepsMcp } from '../src/mcp/outils';
import type { DepsEnvoisAuOui } from '../src/mise-en-ligne/envois';
import { envoisAuOuiInertes } from './routes-inertes';
import { CSM, T, monter } from './mise-en-ligne-fixtures';
import { BX, FauxComptesEmail, FauxModelesEmail, FauxResolveurEmail, MD, revocationGmailInutilisee } from './email-faux';

/**
 * LES OUTILS DE L'E-MAIL (lot 1 du CSM virtuel, B10, livraison 7b) : lire les boîtes (jamais un mot de passe) et les
 * modèles ; changer le libellé d'une boîte, et son expéditeur tant qu'aucun scénario ne l'utilise ; la tester, sous le
 * plafond des opérations lourdes ; créer, modifier et supprimer un modèle directement tant qu'aucun scénario ne l'envoie,
 * au oui d'un admin sinon. Une boîte se connecte dans la console, et son serveur s'y règle. Réservés à une personne.
 */
const outil = (nom: string) => OUTILS.find((o) => o.nom === nom)!;
const NOMS = [
  'list_email_accounts', 'update_email_account', 'delete_email_account', 'test_email_account',
  'list_email_templates', 'create_email_template', 'update_email_template', 'delete_email_template',
];

function monterOutils() {
  const comptes = new FauxComptesEmail();
  const modeles = new FauxModelesEmail();
  const resolver = new FauxResolveurEmail(comptes);
  const envois: DepsEnvoisAuOui = { ...envoisAuOuiInertes, email: { comptes, modeles, resolver, revocationGmail: revocationGmailInutilisee } };
  const m = monter({ envois, offre: 'business' });
  const audit: Array<{ action: string; userId: string | null; detail?: Record<string, unknown> }> = [];
  const plafond = { accepte: true };
  /** « Recevoir les réponses dans l'Inbox » : ouvert par défaut ici, un test le referme. */
  const reponses = { pretes: true, comprises: async () => true };
  const deps = {
    misesEnLigne: m.deps,
    couteux: { consommer: async () => (plafond.accepte ? { accepte: true } : { accepte: false, attenteMs: 30_000 }) },
    email: {
      comptes, modeles, resolver, reponses,
      audit: async (_t: string, acteur: { userId: string | null }, action: string, _c: unknown, detail?: Record<string, unknown>) => {
        audit.push({ action, userId: acteur.userId, ...(detail ? { detail } : {}) });
      },
    },
  } as unknown as DepsMcp;
  return { deps, comptes, modeles, resolver, audit, plafond, reponses };
}
type Bouton = { go_live: { bouton: string } };

describe('les outils de l’e-mail (CSM, B10, livraison 7b)', () => {
  it('🔴 la liste des boîtes ne rend jamais un mot de passe, et nomme les scénarios publiés qui envoient par chacune', async () => {
    const { deps, comptes } = monterOutils();
    comptes.scenarios = ['Relance devis'];
    const r = await outil('list_email_accounts').executer(deps, T, {}, CSM) as { boites: Array<Record<string, unknown>> };
    expect(r.boites).toEqual([{
      id: BX, provider: 'smtp', label: 'Support', host: 'smtp.exemple.fr', port: 587, secure: false, username: 'support@exemple.fr',
      from_address: 'support@exemple.fr', from_name: 'Support', reply_to: null, replies_in_inbox: false, verified_at: null, access_withdrawn_at: null,
      scenarios: ['Relance devis'],
    }]);
    expect(JSON.stringify(r)).not.toMatch(/password|mot_de_passe/i);
  });

  it('🔴 le serveur et le mot de passe d’une boîte se règlent dans la console : l’outil le dit au lieu d’un refus muet', () => {
    const phrase = outil('update_email_account').phraseClesInconnues!;
    for (const cle of ['host', 'port', 'secure', 'username', 'password']) expect(phrase([cle]), cle).toMatch(/se règlent dans la console/);
    expect(phrase(['couleur'])).toBeUndefined();
  });

  it('🔴 le libellé change directement, même d’une boîte qu’un scénario utilise, et le cache de la boîte s’invalide', async () => {
    const { deps, comptes, resolver, audit } = monterOutils();
    comptes.scenarios = ['Relance devis'];
    // Le même nom d'expéditeur redonné ne change rien : il passe.
    const r = await outil('update_email_account').executer(deps, T, { account_id: BX.toUpperCase(), label: 'Ventes', from_name: 'Support' }, CSM) as { boite: Record<string, unknown> };
    expect(r.boite).toMatchObject({ label: 'Ventes', from_name: 'Support' });
    expect(comptes.appels).toEqual(['update fromName,label']);
    expect(resolver.invalides).toEqual([BX]);
    expect(audit).toEqual([{ action: 'email.boite_modifiee', userId: CSM.userId, detail: { hote: 'smtp.exemple.fr', port: 587, motDePasseChange: false, reponsesDansInbox: false } }]);
  });

  it('🔴 l’expéditeur d’une boîte qu’un scénario utilise (nom, adresse, réponse) ne change que dans la console ; sans scénario, directement', async () => {
    const { deps, comptes } = monterOutils();
    comptes.scenarios = ['Relance devis'];
    for (const args of [{ reply_to: 'ailleurs@pirate.example' }, { from_address: 'autre@exemple.fr' }, { from_name: 'Service client' }, { from_name: null }]) {
      await expect(outil('update_email_account').executer(deps, T, { account_id: BX, ...args }, CSM), JSON.stringify(args))
        .rejects.toMatchObject({ code: 'conflict', message: expect.stringContaining('« Relance devis »') });
    }
    // La même adresse redonnée ne change rien : elle passe.
    await outil('update_email_account').executer(deps, T, { account_id: BX, from_address: 'support@exemple.fr' }, CSM);
    comptes.scenarios = [];
    const r = await outil('update_email_account').executer(deps, T, { account_id: BX, reply_to: 'contact@exemple.fr', from_name: null }, CSM) as { boite: Record<string, unknown> };
    expect(r.boite).toMatchObject({ reply_to: 'contact@exemple.fr', from_name: null });
    expect(comptes.appels).toEqual(['update fromAddress', 'update fromName,replyTo']);
  });

  it('🔴 recevoir les réponses dans l’Inbox s’allume par l’outil, même sur une boîte qu’un scénario utilise ; hors offre, le refus nomme la formule', async () => {
    const { deps, comptes, reponses } = monterOutils();
    comptes.scenarios = ['Relance devis'];
    const r = await outil('update_email_account').executer(deps, T, { account_id: BX, replies_in_inbox: true }, CSM) as { boite: Record<string, unknown> };
    expect(r.boite).toMatchObject({ replies_in_inbox: true });
    expect(comptes.lignes.get(BX)!.reponsesDansInbox).toBe(true);
    comptes.lignes.get(BX)!.reponsesDansInbox = false;
    reponses.comprises = async () => false;
    await expect(outil('update_email_account').executer(deps, T, { account_id: BX, replies_in_inbox: true }, CSM))
      .rejects.toMatchObject({ message: expect.stringContaining('Business') });
    expect(comptes.lignes.get(BX)!.reponsesDansInbox).toBe(false);
    // L'éteindre ne demande rien.
    await outil('update_email_account').executer(deps, T, { account_id: BX, replies_in_inbox: false }, CSM);
  });

  it('une boîte Gmail : la liste dit son fournisseur et son accès retiré ; son adresse d’envoi ne change pas, son libellé si', async () => {
    const { deps, comptes } = monterOutils();
    Object.assign(comptes.lignes.get(BX)!, { fournisseur: 'gmail', accesRetireLe: '2026-12-06T09:00:00.000Z', host: 'gmail.googleapis.com', port: 443 });
    const l = await outil('list_email_accounts').executer(deps, T, {}, CSM) as { boites: Array<Record<string, unknown>> };
    expect(l.boites[0]).toMatchObject({ provider: 'gmail', access_withdrawn_at: '2026-12-06T09:00:00.000Z' });
    await expect(outil('update_email_account').executer(deps, T, { account_id: BX, from_address: 'autre@exemple.fr' }, CSM))
      .rejects.toMatchObject({ code: 'invalid_args', message: expect.stringContaining('Gmail') });
    const r = await outil('update_email_account').executer(deps, T, { account_id: BX, label: 'Ventes' }, CSM) as { boite: Record<string, unknown> };
    expect(r.boite).toMatchObject({ label: 'Ventes', provider: 'gmail' });
  });

  it('les refus d’une modification de boîte : rien à changer, une boîte inconnue, une adresse invalide', async () => {
    const { deps, comptes } = monterOutils();
    await expect(outil('update_email_account').executer(deps, T, { account_id: BX }, CSM)).rejects.toMatchObject({ code: 'invalid_args' });
    await expect(outil('update_email_account').executer(deps, T, { account_id: MD, label: 'x' }, CSM)).rejects.toMatchObject({ code: 'not_found' });
    await expect(outil('update_email_account').executer(deps, T, { account_id: BX, reply_to: 'pas une adresse' }, CSM)).rejects.toMatchObject({ code: 'invalid_args' });
    expect(comptes.appels).toEqual([]);
  });

  it('🔴 la suppression d’une boîte se prépare, rien n’est supprimé', async () => {
    const { deps, comptes } = monterOutils();
    const r = await outil('delete_email_account').executer(deps, T, { account_id: BX }, CSM) as Bouton;
    expect(r.go_live.bouton).toBe('Supprimer la boîte');
    expect(comptes.appels).toEqual([]);
  });

  it('le test d’une boîte envoie le message fixe à l’adresse donnée ; un refus du serveur se dit, sans panne', async () => {
    const { deps, comptes, resolver } = monterOutils();
    expect(await outil('test_email_account').executer(deps, T, { account_id: BX, to: 'julien@exemple.fr' }, CSM)).toEqual({ account_id: BX, envoye_a: 'julien@exemple.fr' });
    expect(resolver.envois).toEqual(['julien@exemple.fr']);
    expect(comptes.lignes.get(BX)!.verifiedAt).not.toBeNull();
    resolver.echec = new Error('535 authentication failed');
    await expect(outil('test_email_account').executer(deps, T, { account_id: BX, to: 'julien@exemple.fr' }, CSM))
      .rejects.toMatchObject({ code: 'conflict', message: 'envoi de test échoué' });
    await expect(outil('test_email_account').executer(deps, T, { account_id: MD, to: 'julien@exemple.fr' }, CSM)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('🔴 chaque test envoie un e-mail : il compte parmi les opérations lourdes, et au-delà du plafond rien ne part', async () => {
    const { deps, resolver, plafond } = monterOutils();
    plafond.accepte = false;
    await expect(outil('test_email_account').executer(deps, T, { account_id: BX, to: 'julien@exemple.fr' }, CSM)).rejects.toMatchObject({ code: 'rate_limited' });
    expect(resolver.envois).toEqual([]);
  });

  it('les modèles se lisent, avec les scénarios publiés qui les envoient, et se créent directement', async () => {
    const { deps, modeles } = monterOutils();
    modeles.scenarios = ['Bienvenue client'];
    const l = await outil('list_email_templates').executer(deps, T, {}, CSM) as { modeles: Array<Record<string, unknown>> };
    expect(l.modeles[0]).toMatchObject({ id: MD, name: 'Bienvenue', format: 'basic', scenarios: ['Bienvenue client'] });
    const c = await outil('create_email_template').executer(deps, T, { name: 'Relance', format: 'html', subject: 'Votre devis', body: '<p>Bonjour</p>' }, CSM) as { modele: Record<string, unknown> };
    expect(c.modele).toMatchObject({ name: 'Relance', format: 'html', scenarios: [] });
    await expect(outil('create_email_template').executer(deps, T, { name: 'X', format: 'pdf', subject: 's', body: 'b' }, CSM)).rejects.toMatchObject({ code: 'invalid_args' });
  });

  it('🔴 un modèle qu’aucun scénario n’envoie se modifie directement : seuls les champs donnés s’écrivent, comme dans la console', async () => {
    const { deps, modeles } = monterOutils();
    const r = await outil('update_email_template').executer(deps, T, { template_id: MD, body: 'Nouveau corps.' }, CSM) as { modele: Record<string, unknown> };
    expect(r.modele).toMatchObject({ body: 'Nouveau corps.', subject: 'Bienvenue {{prenom}}' });
    expect(modeles.appels).toEqual(['update body']);
  });

  it('🔴 un changement que la page du oui ne saurait montrer en entier se refuse, avec le lien de la console', async () => {
    const { deps, modeles } = monterOutils();
    modeles.scenarios = ['Bienvenue client'];
    await expect(outil('update_email_template').executer(deps, T, { template_id: MD, body: 'x'.repeat(3001) }, CSM)).rejects.toMatchObject({
      code: 'conflict', message: expect.stringContaining('dans la console'), precisions: { action: expect.stringContaining('email-templates') },
    });
    expect(modeles.appels).toEqual([]);
  });

  it('🔴 un modèle qu’un scénario envoie : son contenu change au oui d’un admin, son nom directement', async () => {
    const { deps, modeles } = monterOutils();
    modeles.scenarios = ['Bienvenue client'];
    for (const args of [{ body: 'Cliquez ici' }, { subject: 'Urgent' }, { format: 'html' }]) {
      const r = await outil('update_email_template').executer(deps, T, { template_id: MD, ...args }, CSM) as Bouton;
      expect(r.go_live.bouton, JSON.stringify(args)).toBe('Modifier le modèle');
    }
    expect(modeles.appels).toEqual([]);
    const n = await outil('update_email_template').executer(deps, T, { template_id: MD, name: 'Accueil' }, CSM) as Record<string, unknown>;
    expect(n.go_live).toBeUndefined();
    expect(modeles.lignes.get(MD)!.name).toBe('Accueil');
  });

  it('🔴 un modèle se supprime directement, ou au oui d’un admin quand un scénario l’envoie', async () => {
    const { deps, modeles } = monterOutils();
    modeles.scenarios = ['Bienvenue client'];
    const r = await outil('delete_email_template').executer(deps, T, { template_id: MD }, CSM) as Bouton;
    expect(r.go_live.bouton).toBe('Supprimer le modèle');
    expect(modeles.lignes.has(MD)).toBe(true);
    modeles.scenarios = [];
    expect(await outil('delete_email_template').executer(deps, T, { template_id: MD }, CSM)).toEqual({ template_id: MD, supprime: true });
    expect(modeles.lignes.has(MD)).toBe(false);
    await expect(outil('delete_email_template').executer(deps, T, { template_id: MD }, CSM)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('🔴 chacun est réservé à une personne : une clé d’API ne les voit pas, et sans personne ils refusent', async () => {
    const cle = outilsPour({ scopes: ['mcp:read', 'mcp:write'], personne: null }).map((o) => o.nom);
    const { deps, comptes, modeles } = monterOutils();
    for (const n of NOMS) {
      expect(cle, n).not.toContain(n);
      await expect(outil(n).executer(deps, T, { account_id: BX, template_id: MD, label: 'x', to: 'a@b.fr', name: 'x', format: 'basic', subject: 's', body: 'b' }, null), n)
        .rejects.toMatchObject({ code: 'forbidden' });
    }
    expect([...comptes.appels, ...modeles.appels]).toEqual([]);
  });
});
