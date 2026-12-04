import type { HttpCalendly, Methode, ReponseHttp } from '../src/calendly/api';
import { adresseWebhookCalendly, type DepsBranchementCalendly } from '../src/calendly/branchement';
import type { CompteStocke, VueBranchement } from '../src/calendly/store.pg';

/** Un faux Calendly qui répond selon l'adresse, et un magasin en mémoire : partagés par les tests du branchement. */
export const ORG = 'https://api.calendly.com/organizations/ORG1';
export const MOI = 'https://api.calendly.com/users/USR1';
export const BASE = 'https://api.messagingme.app';
export const MAINTENANT = new Date('2026-12-04T12:00:00Z');

export function fauxCalendly(role = 'admin', conflitAuPremier = false) {
  const appels: { methode: Methode; url: string; corps: unknown; jeton: string }[] = [];
  let creations = 0;
  const http: HttpCalendly = {
    async requete(methode, url, entetes, corps): Promise<ReponseHttp> {
      const jeton = (entetes.authorization ?? '').replace('Bearer ', '');
      appels.push({ methode, url, corps, jeton });
      if (jeton === 'refuse') return { status: 401, json: null };
      const u = new URL(url);
      if (u.pathname === '/users/me') return { status: 200, json: { resource: { uri: MOI, name: 'Marie Conseil', current_organization: ORG } } };
      if (u.pathname === '/organization_memberships') return { status: 200, json: { collection: [{ role }] } };
      if (methode === 'POST' && u.pathname === '/webhook_subscriptions') {
        creations += 1;
        if (conflitAuPremier && creations === 1) return { status: 409, json: null };
        const c = corps as { url: string };
        return { status: 201, json: { resource: { uri: `https://api.calendly.com/webhook_subscriptions/W${creations}`, callback_url: c.url, state: 'active' } } };
      }
      if (methode === 'GET' && u.pathname === '/webhook_subscriptions') {
        return { status: 200, json: { collection: [
          { uri: 'https://api.calendly.com/webhook_subscriptions/VIEUX', callback_url: adresseWebhookCalendly(BASE, 'c1'), state: 'active' },
          { uri: 'https://api.calendly.com/webhook_subscriptions/AUTRE', callback_url: 'https://ailleurs.fr/hook', state: 'active' },
        ], pagination: { next_page_token: null } } };
      }
      if (methode === 'DELETE') return { status: 204, json: null };
      return { status: 404, json: null };
    },
  };
  return { http, appels };
}

export function magasinEnMemoire() {
  const comptes = new Map<string, CompteStocke>();
  const branchements = new Map<string, { tenantId: string; compteId: string; jetonChiffre: string }>();
  const rattrapages: { compteId: string; depuis: Date }[] = [];
  let n = 0;
  const vue = (tenantId: string): VueBranchement[] => [...branchements.values()].filter((b) => b.tenantId === tenantId).map((b) => {
    const c = comptes.get(b.compteId)!;
    return { compteId: c.id, nom: c.nom, portee: c.portee, abonnementEtat: c.abonnementEtat, jetonRefuse: false, brancheLe: 'x', derniereReceptionLe: null, rdvSeptJours: 0, ignores: 0, dernierIgnoreLe: null };
  });
  const magasin: DepsBranchementCalendly['magasin'] = {
    async branchementsDeLEspace(t) { return vue(t); },
    async trouverOuCreerCompte(c) {
      const deja = [...comptes.values()].find((x) => x.portee === c.portee && x.cibleUri === c.cibleUri);
      if (deja) return { ...deja };
      n += 1;
      const neuf: CompteStocke = { id: `c${n}`, ...c, abonnementUri: null, abonnementEtat: 'aucun', cleSignatureChiffree: null, derniereReceptionLe: null, rattrapageDepuis: null };
      comptes.set(neuf.id, neuf);
      return { ...neuf };
    },
    async compte(id) { const c = comptes.get(id); return c ? { ...c } : null; },
    async poserAbonnement(id, a) { const c = comptes.get(id)!; c.abonnementUri = a.uri; c.abonnementEtat = a.etat; c.cleSignatureChiffree = a.cleChiffree; },
    async brancher(tenantId, compteId, jetonChiffre) { branchements.set(`${tenantId}|${compteId}`, { tenantId, compteId, jetonChiffre }); },
    async debrancher(tenantId, compteId) {
      const b = branchements.get(`${tenantId}|${compteId}`);
      if (!b) return null;
      branchements.delete(`${tenantId}|${compteId}`);
      return { jetonChiffre: b.jetonChiffre, restants: [...branchements.values()].filter((x) => x.compteId === compteId).length };
    },
    async supprimerCompte(id) { comptes.delete(id); },
    async demanderRattrapage(compteId, depuis) { rattrapages.push({ compteId, depuis }); },
  };
  return { magasin, comptes, branchements, rattrapages };
}
