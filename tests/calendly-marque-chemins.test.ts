import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

/**
 * L'INVENTAIRE DES CHEMINS QUI ENVOIENT UN BOUTON DE LIEN, et la marque Calendly sur chacun (tâche 5 du plan
 * `2026-12-04-integration-calendly.md`). Un bouton de lien de SESSION part par `sendCtaUrl` ; un bouton de MODÈLE passe
 * par la redirection `/r/`. Un chemin ajouté sans la marque ferait des réservations que l'intégration ignore en silence :
 * ce test le refuse, comme `tests/lib-adresse-privee.test.ts` tient l'inventaire des adresses saisies.
 */
const RACINE = resolve(__dirname, '..');
const lire = (f: string) => readFileSync(join(RACINE, f), 'utf8');

function fichiersTs(dossier: string): string[] {
  const out: string[] = [];
  for (const nom of readdirSync(dossier)) {
    const chemin = join(dossier, nom);
    if (statSync(chemin).isDirectory()) out.push(...fichiersTs(chemin));
    else if (nom.endsWith('.ts')) out.push(chemin);
  }
  return out;
}

describe('les chemins d’un bouton de lien portent la marque Calendly', () => {
  it('🔴 un seul appelant de sendCtaUrl, et il envoie le lien marqué', () => {
    const appelants = fichiersTs(join(RACINE, 'src'))
      .filter((f) => /\.sendCtaUrl\(/.test(readFileSync(f, 'utf8')))
      .map((f) => relative(RACINE, f).replace(/\\/g, '/'));
    expect(appelants).toEqual(['src/workflow/envois-bloc.ts']);
    const envois = lire('src/workflow/envois-bloc.ts');
    // La marque se pose AVANT le traçage (`adresseSuivie`), qui rend telle quelle une adresse que la marque a changée.
    expect(envois).toMatch(/const urlMarquee = lien \? await deps\.marquerLienDeBouton\(tenant, waId, lien\.url\)/);
    expect(envois).toMatch(/url: await adresseSuivie\(tenant, waId, lien, urlMarquee\)/);
    expect(envois).toMatch(/client\.sendCtaUrl\(waId, body, lienEnvoye, enTete\)/);
  });

  it('🔴 la redirection d’un lien suivi marque la fiche de celui qui clique', () => {
    expect(lire('src/http/links.ts')).toMatch(/deps\.marquerLienCalendly\(lien\.tenantId, resolution\.contactId, location\)/);
  });

  it('🔴 l’envoi au format de Meta (API publique, Claude) marque son bouton de lien', () => {
    expect(lire('src/index.ts')).toMatch(/const marque = await marquerCorpsDeMessage\(corps, \(url\) => marqueurCalendly\.parWaId\(tenant, to, url\)\);\s*return \(await client\.sendMessage\(to, marque\)\)\.messageId;/);
  });

  it('🔴 chaque fichier qui nomme un bouton de lien (`cta_url`) est connu, avec ce qui le marque', () => {
    const CONNUS: Record<string, string> = {
      'src/calendly/marque.ts': 'le marquage lui-même (marquerCorpsDeMessage)',
      'src/api/message-meta.ts': 'le schéma de POST /v1/messages et de send_message : marqué à l’envoi (envoyerMessage, src/index.ts)',
      'src/mcp/outils.ts': 'la description de send_message : même envoi',
      'src/meta/client.ts': 'sendCtaUrl, appelé par envois-bloc seul (le premier cas)',
      'src/workflow/envois-bloc.ts': 'marqué par marquerLienDeBouton',
      'src/workflow/engine.ts': 'des commentaires',
      'src/webhooks/echo-interactif.ts': 'la lecture des échos, rien ne part',
      'src/mba/client.ts': 'une action de l’agent de Meta : son bouton part de chez Meta, non marqué (dit dans la fiche d’aide)',
    };
    const nommant = fichiersTs(join(RACINE, 'src'))
      .filter((f) => readFileSync(f, 'utf8').includes('cta_url'))
      .map((f) => relative(RACINE, f).replace(/\\/g, '/'))
      .sort();
    expect(nommant).toEqual(Object.keys(CONNUS).sort());
  });

  it('🔴 les deux chemins sont câblés au vrai marqueur, en production', () => {
    expect(lire('src/workflow/wiring.ts')).toMatch(/marquerLienDeBouton: \(tenant, waId, url\) => marqueurCalendly\.parWaId\(tenant, waId, url\)/);
    expect(lire('src/index.ts')).toMatch(/marquerLienCalendly: \(tenant, contactId, url\) => marqueurCalendly\.parFiche\(tenant, contactId, url\)/);
  });
});
