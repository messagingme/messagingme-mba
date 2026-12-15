import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { decouperInstructions, veutHorsTransaction } from '../src/db/migration-directives';
import { CATEGORIES_META } from '../src/credit-whatsapp/grille';

/**
 * 0358 : le budget mensuel des messages WhatsApp, lot 1 (plan docs/superpowers/plans/2026-12-15-budget-messages-meta.md).
 * La garde de la fabrique d'envoi lira ces tables à chaque envoi d'un numéro payé par carte : la migration part SEULE,
 * avant le code. Des tables neuves seulement : aucune requête de la ligne de crédit ne change.
 */
const SQL = readFileSync(new URL('../db/migrations/0358_budget_messages_meta.sql', import.meta.url), 'utf8');
const sansCommentaires = (t: string): string => t.split(/\r?\n/).filter((l) => !/^\s*--/.test(l)).join('\n');
const instructions = decouperInstructions(SQL)
  .map(sansCommentaires)
  .map((i) => i.replace(/\s+/g, ' ').replace(/;\s*$/, '').trim())
  .filter((i) => i !== '');
const table = (nom: string): string => instructions.find((i) => i.startsWith(`create table if not exists ${nom} (`)) ?? '';
// Dérivée de la constante, jamais recopiée : une catégorie ajoutée à la grille doit l'être aussi ici.
const CATEGORIES = `check (categorie in (${CATEGORIES_META.map((c) => `'${c}'`).join(', ')}))`;
const MOIS = "~ '^[0-9]{4}-[0-9]{2}$'";

describe('migration 0358 (budget mensuel des messages WhatsApp)', () => {
  it('joue dans une transaction, sans attendre un verrou plus de 5 s', () => {
    expect(veutHorsTransaction(SQL)).toBe(false);
    expect(instructions[0]).toBe("set local lock_timeout = '5s'");
  });

  it('ne crée que des tables neuves : aucune table existante n’est modifiée', () => {
    expect(instructions.filter((i) => /^alter table/.test(i))).toEqual([]);
    expect(instructions.filter((i) => /credit_whatsapp|credits_whatsapp/.test(i))).toEqual([]);
  });

  it('un budget par espace, supprimé avec lui, strictement positif, compté par mois de Paris', () => {
    const t = table('budgets_messages_meta');
    expect(t).toContain('tenant_id uuid primary key references tenants(id) on delete cascade,');
    expect(t).toContain('montant_micro_eur bigint not null check (montant_micro_eur > 0),');
    expect(t).toContain('pose_le timestamptz not null default now(),');
    expect(t).toContain(`mois text not null check (mois ${MOIS}),`);
    expect(t).toContain('consomme_micro_eur bigint not null default 0,');
    // Les e-mails du seuil et du budget atteint se dédoublonnent par l'occasion de l'émetteur, pas par une colonne.
    expect(t).not.toContain('alerte');
  });

  it('une réservation : montant jamais négatif, catégories et états fermés, pays ISO ou inconnu', () => {
    const t = table('budget_meta_reservations');
    expect(t).toContain('tenant_id uuid not null references tenants(id) on delete cascade,');
    expect(t).toContain('montant_micro_eur bigint not null check (montant_micro_eur >= 0),');
    expect(t).toContain(`categorie text not null ${CATEGORIES},`);
    expect(t).toContain("etat text not null default 'reserve' check (etat in ('reserve', 'rendu', 'ajuste')),");
    expect(t).toContain("pays text check (pays is null or pays ~ '^[A-Z]{2}$'),");
    expect(t).toContain(`mois text not null check (mois ${MOIS}),`);
    // La marque survit au numéro, comme celle de la ligne de crédit : aucune clé étrangère vers phone_numbers.
    expect(t).not.toContain('phone_numbers');
  });

  it('🔴 un wamid ne porte qu’une réservation', () => {
    expect(instructions).toContain(
      'create unique index if not exists budget_meta_reservations_wamid_uidx on budget_meta_reservations (tenant_id, wamid) where wamid is not null',
    );
  });

  it('🔴 la franchise de service d’un numéro se compte par un index PARTIEL, et les envois d’un espace par date', () => {
    expect(instructions).toContain(
      "create index if not exists budget_meta_reservations_service_idx on budget_meta_reservations (phone_number_id, cree_le) where categorie = 'service' and etat <> 'rendu'",
    );
    expect(instructions).toContain(
      'create index if not exists budget_meta_reservations_cree_idx on budget_meta_reservations (tenant_id, cree_le)',
    );
  });
});
