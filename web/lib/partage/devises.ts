import { BALISES, type Langue } from './langues';

/**
 * LES PRIX DE NOS ABONNEMENTS, PAR DEVISE, et la devise d'un pays : une seule table, lue par l'API (qui recoupe chaque prix
 * posé chez Stripe avant tout paiement), la console et la vitrine. Grille et pays validés par Julien le 2026-12-25.
 * 🔴 Un montant posé chez Stripe dans une devise ne se change plus (éprouvé le 2026-12-25) : corriger un prix d'ici, une fois
 * posé, demande un nouveau prix chez Stripe.
 * Les recharges (crédit IA, crédit WhatsApp) et les agences n'y sont pas : elles restent en euros.
 */
export const DEVISES = ['eur', 'usd', 'gbp', 'brl', 'try'] as const;
/** Une devise de vente, en minuscules comme chez Stripe. */
export type Devise = (typeof DEVISES)[number];
export const estDevise = (v: unknown): v is Devise => (DEVISES as readonly unknown[]).includes(v);

type ParPeriode = Readonly<{ mois: number; an: number }>;
type Mensuel = Readonly<{ mois: number }>;

/** Les prix HT en centimes : ceux qu'on vend chez Stripe, et ceux du Business, que Julien facture lui-même. */
export interface Tarifs {
  solo: ParPeriode;
  pro: ParPeriode;
  /** Un utilisateur en plus du Pro. */
  siege: ParPeriode;
  /** 1 000 contacts en plus. */
  packContacts: ParPeriode;
  /** Le numéro fourni, payé à part. */
  numero: Mensuel;
  /** L'option Ligne de crédit, par numéro. */
  ligneCredit: Mensuel;
  business: Mensuel;
  /** Un utilisateur en plus du Business. */
  siegeBusiness: Mensuel;
}

/** Les prix par mois, en unités. L'année vaut dix mois, et douze pour les contacts en plus (sans remise). */
function grille(m: Readonly<Record<keyof Tarifs, number>>): Readonly<Tarifs> {
  const centimes = (n: number): number => Math.round(n * 100);
  const sur = (n: number, mois: number): ParPeriode => ({ mois: centimes(n), an: centimes(n) * mois });
  const mensuel = (n: number): Mensuel => ({ mois: centimes(n) });
  return {
    solo: sur(m.solo, 10), pro: sur(m.pro, 10), siege: sur(m.siege, 10), packContacts: sur(m.packContacts, 12),
    numero: mensuel(m.numero), ligneCredit: mensuel(m.ligneCredit), business: mensuel(m.business), siegeBusiness: mensuel(m.siegeBusiness),
  };
}

export const TARIFS_HT: Readonly<Record<Devise, Readonly<Tarifs>>> = {
  eur: grille({ solo: 15, pro: 49, siege: 15, packContacts: 20, numero: 3.5, ligneCredit: 30, business: 349, siegeBusiness: 10 }),
  usd: grille({ solo: 19, pro: 59, siege: 19, packContacts: 24, numero: 4.5, ligneCredit: 36, business: 419, siegeBusiness: 12 }),
  gbp: grille({ solo: 14, pro: 45, siege: 14, packContacts: 18, numero: 3.5, ligneCredit: 27, business: 319, siegeBusiness: 9 }),
  brl: grille({ solo: 99, pro: 329, siege: 99, packContacts: 135, numero: 23, ligneCredit: 199, business: 2299, siegeBusiness: 69 }),
  try: grille({ solo: 899, pro: 2990, siege: 899, packContacts: 1190, numero: 219, ligneCredit: 1790, business: 20990, siegeBusiness: 599 }),
};

/**
 * Les pays (ISO à deux lettres) de chaque devise ; tout autre pays paie en dollars. L'euro (décision de Julien, 2026-12-25) :
 * l'Europe entière, zone euro ou non, sauf le Royaume-Uni et la Turquie ; l'outre-mer ; le Maroc et la Tunisie ; les pays des
 * francs CFA, Pacifique et comorien, dont la monnaie est fixée à l'euro.
 */
const PAYS: Readonly<Record<Exclude<Devise, 'usd'>, string>> = {
  eur: 'AT BE BG HR CY EE FI FR DE GR IE IT LV LT LU MT NL PT SK SI ES '
    + 'AD AL AX BA BY CH CZ DK FO HU IS LI MC MD ME MK NO PL RO RS RU SE SJ SM UA VA XK '
    + 'GP MQ GF RE YT PM BL MF TF NC PF WF MA TN BJ BF CI GW ML NE SN TG CM CF CG GA GQ TD KM',
  gbp: 'GB GG IM JE GI',
  brl: 'BR',
  try: 'TR',
};

/** La devise proposée à qui vient de ce pays. Un pays inconnu (`null`) : l'euro, comme avant les devises. */
export function deviseDuPays(pays: string | null | undefined): Devise {
  const p = pays?.trim().toUpperCase();
  if (!p || !/^[A-Z]{2}$/.test(p)) return 'eur';
  return (Object.keys(PAYS) as Array<keyof typeof PAYS>).find((d) => PAYS[d].split(' ').includes(p)) ?? 'usd';
}

/**
 * Un prix écrit dans sa devise et dans la langue du lecteur : « 15 € », « 4,50 $US », « ₺2.990 ». Les centimes seulement
 * s'il y en a. Le symbole court partout, sauf le dollar hors de l'anglais, qui dit lequel.
 */
export function prixLisible(centimes: number, devise: Devise, langue: Langue): string {
  const decimales = centimes % 100 === 0 ? 0 : 2;
  return new Intl.NumberFormat(BALISES[langue], {
    style: 'currency', currency: devise.toUpperCase(), minimumFractionDigits: decimales, maximumFractionDigits: decimales,
    currencyDisplay: devise === 'usd' && langue !== 'en' ? 'symbol' : 'narrowSymbol',
  }).format(centimes / 100);
}
