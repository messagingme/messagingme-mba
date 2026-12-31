import { describe, expect, it } from 'vitest';
import { lignesDeLAccord } from './accord-csm';

const fr = (f: string): string => f;
const en = (f: string, e?: string): string => e ?? f;
const SCENARIO = '3e1f0c52-0000-4000-8000-000000000001';
const AUTOMATION = '3e1f0c52-0000-4000-8000-000000000002';
const AGENT = '3e1f0c52-0000-4000-8000-000000000003';
const AUTRES = ['Autres réglages', 'dans « Le détail »'];
const lire = (outil: string, args: unknown, plus: { objet?: string | null; destination?: string; noms?: Record<string, string> } = {}, t = fr) =>
  lignesDeLAccord({ outil, arguments: typeof args === 'string' ? args : JSON.stringify(args), ...plus }, [], t);

describe('🔴 les lignes d’un accord du CSM (essai du 2026-12-27 : il ne montrait que le JSON de l’appel)', () => {
  const RELANCE = {
    name: 'Relance de devis', trigger_kind: 'avant_date', trigger_config: { fieldKey: 'devis_envoye_le', delai: 3, unite: 'jours', sens: 'apres' }, scenario_id: SCENARIO,
  };
  const NOMS = { [SCENARIO]: 'Relance de devis avec son PDF', devis_envoye_le: 'Devis envoyé le' };

  it('une automation créée : son nom, ce qui la déclenche, son scénario, et qu’elle naît éteinte', () => {
    expect(lire('create_automation', RELANCE, { noms: NOMS })).toEqual([
      ['Nom', 'Relance de devis'], ['Déclencheur', '3 jours après « Devis envoyé le »'],
      ['Scénario', 'Relance de devis avec son PDF'], ['État', 'éteinte, rien ne part'],
    ]);
    expect(lire('create_automation', RELANCE, { noms: NOMS }, en)).toEqual([
      ['Name', 'Relance de devis'], ['Trigger', '3 days after “Devis envoyé le”'],
      ['Scenario', 'Relance de devis avec son PDF'], ['Status', 'off, nothing is sent'],
    ]);
  });

  it('🔴 `enabled: true` ne se lit pas « elle s’allume » : le bouton reste à cliquer', () => {
    expect(lire('update_automation', { automation_id: AUTOMATION, enabled: true }, { objet: 'Relance de devis' }))
      .toEqual([['État', 'ne s’allume qu’à votre clic sur son bouton']]);
    expect(lire('update_automation', { automation_id: AUTOMATION, enabled: false }, { objet: 'Relance de devis' })).toEqual([['État', 'éteinte, rien ne part']]);
    expect(lire('update_automation', { automation_id: AUTOMATION, name: 'Relance J+3' }, { objet: 'Relance de devis' })).toEqual([['Nouveau nom', 'Relance J+3']]);
  });

  it('un champ, une valeur posée, une fiche et ses champs, un modèle et son texte', () => {
    expect(lire('create_field', { label: 'Devis envoyé le', type: 'datetime' })).toEqual([['Nom', 'Devis envoyé le'], ['Type', 'Date et heure']]);
    expect(lire('set_contact_field', { key: 'ville', value: 'Paris', contact_ids: ['a', 'b'] }, { noms: { ville: 'Ville' } }))
      .toEqual([['Champ', 'Ville'], ['Valeur', 'Paris'], ['Contacts', '2']]);
    expect(lire('set_contact_field', { key: 'ville', value: '' })).toEqual([['Champ', 'ville'], ['Valeur', 'vide']]);
    expect(lire('create_contact', { phone: '+33600000000', name: 'Anna', opt_in: true, fields: [{ key: 'pdf_du_devis', value: 'https://exemple.fr/d.pdf' }] }, { noms: { pdf_du_devis: 'PDF du devis' } }))
      .toEqual([['Nom', 'Anna'], ['Téléphone', '+33600000000'], ['PDF du devis', 'https://exemple.fr/d.pdf'], ['Accord marketing', 'oui, déclaré en votre nom']]);
    expect(lire('create_template', { template: { name: 'relance_devis', language: 'fr', components: [{ type: 'HEADER', format: 'DOCUMENT' }, { type: 'BODY', text: 'Bonjour {{1}},\nvotre devis' }] } }))
      .toEqual([['Nom', 'relance_devis'], ['Texte', 'Bonjour {{1}}, votre devis'], AUTRES]);
    expect(lire('update_contact', { contact_id: 'x', name: null, clear_fields: ['pdf_du_devis'] }, { noms: { pdf_du_devis: 'PDF du devis' } }))
      .toEqual([['Nouveau nom', 'vide'], ['Champs vidés', 'PDF du devis'], AUTRES]);
    expect(lire('send_template_to_contact', { name: 'relance_devis', phone: '+33600000000' })).toEqual([['Modèle', 'relance_devis'], ['Téléphone', '+33600000000']]);
    expect(lire('contact_support', { sujet: 'x', message: 'Mon numéro ne se branche pas' })).toEqual([['Message', 'Mon numéro ne se branche pas'], AUTRES]);
    // `tags` CHOISIT des contacts ici, et pose des étiquettes à la création d'une fiche ; une étiquette ne prend jamais le nom d'un champ.
    expect(lire('tag_contacts', { add_tags: ['vip', 'devis'], tags: ['client'] }, { noms: { vip: 'Champ VIP' } })).toEqual([['Étiquettes posées', 'vip, devis'], AUTRES]);
    expect(lire('create_contact', { phone: '+33600000000', opt_in: false, tags: ['vip'] })).toEqual([['Téléphone', '+33600000000'], ['Étiquettes posées', 'vip']]);
  });

  it('🔴 ce qu’aucune ligne ne dit est annoncé, jamais tu (relecture du lot)', () => {
    expect(lire('update_agent', { agent_id: AGENT, objectif: 'Vendre' }, { objet: 'Accueil', noms: { [AGENT]: 'Accueil' } })).toEqual([AUTRES]);
    expect(lire('activate_agent', { agent_id: AGENT, active: false }, { noms: { [AGENT]: 'Accueil' } })).toEqual([['Agent IA', 'Accueil'], ['État', 'Inactif']]);
    // Un nom illisible, un réglage de déclencheur seul, plus de champs que l'accord n'en montre.
    expect(lire('activate_agent', { agent_id: AGENT, active: true })).toEqual([['État', 'Actif'], AUTRES]);
    expect(lire('update_automation', { automation_id: AUTOMATION, trigger_config: { delai: 5 } }, { objet: 'Relance' })).toEqual([AUTRES]);
    expect(lire('create_contact', { fields: Array.from({ length: 11 }, (_, i) => ({ key: `c${i}`, value: 'x' })) }).slice(9)).toEqual([['c9', 'x'], AUTRES]);
    // Une adresse déjà montrée au-dessus (`destination`) n'est pas un reste.
    expect(lire('preview_site', { url: 'https://exemple.fr' }, { destination: 'https://exemple.fr' })).toEqual([]);
  });

  it('l’objet que l’appel change n’est pas redit ; l’agent et le scénario cités ailleurs, si', () => {
    expect(lire('update_scenario', { scenario: SCENARIO, nom: 'Relance' }, { objet: 'Relance', noms: { [SCENARIO]: 'Relance' } })).toEqual([]);
    expect(lire('add_agent_tool', { agent_id: AGENT, outil: 'poser_tag', cible: {} }, { noms: { [AGENT]: 'Accueil' } })).toEqual([['Agent IA', 'Accueil'], AUTRES]);
  });

  it('🔴 une API d’avant, sans noms : ce que l’appel porte reste, aucun identifiant ne s’affiche', () => {
    const lignes = lire('create_automation', RELANCE);
    expect(lignes).toEqual([['Nom', 'Relance de devis'], ['Déclencheur', '3 jours après « devis_envoye_le »'], ['État', 'éteinte, rien ne part'], AUTRES]);
    expect(JSON.stringify(lignes)).not.toContain(SCENARIO);
  });

  it('🔴 des arguments coupés, illisibles ou d’une autre forme ne donnent aucune ligne, et rien ne lève', () => {
    for (const a of ['{"name":"Rel… [812 caractères de plus]', '', 'null', '[]', '"x"']) expect(lire('create_automation', a), a).toEqual([]);
    expect(lire('create_template', { template: 'x', trigger_kind: 3, fields: 'x', add_tags: 'x', contact_ids: 'x' })).toEqual([AUTRES]);
    // Le modèle écrit un nombre, une liste ou rien là où la règle attend un texte : la console entière tombait (relecture du lot).
    const analyse = (filtres: unknown) => lire('create_automation', { name: 'n', trigger_kind: 'conversation_analyzed', trigger_config: { filtres }, scenario_id: SCENARIO }, { noms: NOMS })[1]![1];
    expect(analyse([{ cle: 'satisfaction', op: 'lte', valeur: 3 }])).toBe(analyse([{ cle: 'satisfaction', op: 'lte', valeur: '3' }]));
    expect(analyse([{ cle: 'theme', op: 'in', valeur: ['a', 'b'] }])).toBe(analyse([{ cle: 'theme', op: 'in', valeur: 'a,b' }]));
    expect(analyse([null, 3, { cle: 'satisfaction', op: 'lte', valeur: null }])).toContain('satisfaction');
    expect(lire('create_automation', { trigger_kind: 'analyse_devient', trigger_config: { cle: 'satisfaction', op: 'lte', valeur: 3 } })[0]![1]).toContain('3');
    // Et ce que personne n'a prévu : aucune ligne, jamais une exception. « Le détail » et « Refuser » restent.
    expect(lire('create_automation', '{"trigger_kind":"tag_added","trigger_config":{"tag":{"toString":1,"valueOf":1}}}')).toEqual([]);
    expect(lire('create_contact', { fields: [null, 3, { key: 'constructor', value: 'x' }] })).toEqual([['constructor', 'x']]);
  });

  it('une valeur longue est bornée, et « Le détail » la garde entière', () => {
    const [[, valeur]] = lire('set_contact_field', { key: 'note', value: 'x'.repeat(900) }).slice(1) as [[string, string]];
    expect(valeur).toBe(`${'x'.repeat(300)}…`);
  });
});
