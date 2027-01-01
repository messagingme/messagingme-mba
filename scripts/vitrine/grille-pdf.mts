// scripts/vitrine/grille-pdf.mts
// La grille de Meta en PDF, un fichier par langue, téléchargeable depuis la page du calculateur (2026-12-28).
//   npx tsx scripts/vitrine/grille-pdf.mts <fichier.csv> <AAAA-MM-JJ, date d'entrée en vigueur>
// Le même csv que `npm run vitrine:grille`. Le PDF peut porter la grille d'APRÈS (celle de janvier, dès décembre) quand la
// page porte encore celle en vigueur : son nom et son titre portent l'année. Il emprunte le navigateur de `web/`
// (Playwright), donc se lance d'un poste qui a installé les deux dossiers, jamais en CI.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { lireGrilleCsv } from '../../src/credit-whatsapp/grille-csv';
import { grilleVitrine } from './grille-whatsapp';
import { tableauGrille, type LangueTableau } from './tableau-grille';

/** Ce que ce script demande à Playwright : la racine du dépôt ne l'installe pas, donc n'en a pas les types. */
interface Navigateur {
  newPage(): Promise<{ setContent(html: string): Promise<void>; pdf(options: Record<string, unknown>): Promise<unknown>; close(): Promise<void> }>;
  close(): Promise<void>;
}

const [csv, date] = process.argv.slice(2);
if (!csv || !date) throw new Error('usage : npx tsx scripts/vitrine/grille-pdf.mts <fichier.csv> <AAAA-MM-JJ>');
const lu = lireGrilleCsv(readFileSync(csv, 'utf8'));
if (!lu.ok) throw new Error(lu.erreur);
const g = grilleVitrine(lu.tarifs, date), an = date.slice(0, 4);
const { chromium } = createRequire(new URL('../../web/package.json', import.meta.url))('playwright') as { chromium: { launch(): Promise<Navigateur> } };
const TEXTES: Record<LangueTableau, { lang: string; fichier: string; titre: string; note: string; page: string }> = {
  fr: { lang: 'fr', fichier: `prix-whatsapp-par-pays-${an}.pdf`, titre: `Prix de l’API WhatsApp Business par pays, ${an}`,
    note: 'D’après la grille publiée par Meta. Chaque mois, les 1 000 premières réponses de chaque numéro sont offertes. Calculez votre budget :', page: '/outils/simulateur-couts-whatsapp/' },
  en: { lang: 'en', fichier: `whatsapp-prices-by-country-${an}.pdf`, titre: `WhatsApp Business API pricing by country, ${an}`,
    note: 'From the rate card published by Meta. Each month, the first 1,000 replies of each number are free. Work out your budget:', page: '/en/tools/whatsapp-cost-calculator/' },
  pt: { lang: 'pt-BR', fichier: `precos-whatsapp-por-pais-${an}.pdf`, titre: `Preço da API do WhatsApp Business por país, ${an}`,
    note: 'Conforme a tabela publicada pela Meta. Todo mês, as 1.000 primeiras respostas de cada número são gratuitas. Calcule seu gasto:', page: '/pt/ferramentas/calculadora-de-custos-whatsapp/' },
  es: { lang: 'es', fichier: `precios-whatsapp-por-pais-${an}.pdf`, titre: `Precios de la API de WhatsApp Business por país, ${an}`,
    note: 'Según la tarifa publicada por Meta. Cada mes, las 1000 primeras respuestas de cada número son gratuitas. Calcule su presupuesto:', page: '/es/herramientas/calculadora-de-precios-whatsapp/' },
  de: { lang: 'de', fichier: `whatsapp-preise-nach-land-${an}.pdf`, titre: `Preise der WhatsApp Business API nach Land, ${an}`,
    note: 'Nach der von Meta veröffentlichten Preisliste. Jeden Monat sind die ersten 1.000 Antworten jeder Nummer kostenlos. Berechnen Sie Ihr Budget:', page: '/de/tools/whatsapp-kostenrechner/' },
  it: { lang: 'it', fichier: `prezzi-whatsapp-per-paese-${an}.pdf`, titre: `Prezzi dell’API WhatsApp Business per paese, ${an}`,
    note: 'Secondo il listino pubblicato da Meta. Ogni mese le prime 1.000 risposte di ogni numero sono gratuite. Calcoli il suo budget:', page: '/it/strumenti/calcolatore-costi-whatsapp/' },
  id: { lang: 'id', fichier: `harga-whatsapp-per-negara-${an}.pdf`, titre: `Harga API WhatsApp Business per negara, ${an}`,
    note: 'Menurut daftar tarif yang dipublikasikan Meta. Setiap bulan, 1.000 balasan pertama dari setiap nomor gratis. Hitung anggaran Anda:', page: '/id/alat/kalkulator-biaya-whatsapp/' },
};
const navigateur = await chromium.launch();
for (const [l, t] of Object.entries(TEXTES) as Array<[LangueTableau, (typeof TEXTES)[LangueTableau]]>) {
  const p = await navigateur.newPage();
  const adresse = `https://app.messagingme.fr${t.page}`;
  await p.setContent(`<!DOCTYPE html><html lang="${t.lang}"><head><meta charset="utf-8"><title>${t.titre}</title><style>
body{margin:0;font:10.5px/1.3 "Segoe UI",Arial,sans-serif;color:#0b1238}h1{margin:0 0 6px;font-size:21px}p{margin:0 0 10px;color:#4d5476}a{color:#0069b4}
table{width:100%;border-collapse:collapse}caption{text-align:left;margin-bottom:6px;color:#4d5476}thead{display:table-header-group}th,td{padding:4px 8px;border-bottom:1px solid #dfe3f2;text-align:right}
th:first-child{text-align:left}thead th{color:#4d5476}tbody th{font-weight:600}tr{break-inside:avoid}</style></head>
<body><h1>${t.titre}</h1><p>${t.note} <a href="${adresse}">${adresse.replace('https://', '')}</a></p>${tableauGrille(g, l)}<p style="margin-top:10px">Messaging Me</p></body></html>`);
  await p.pdf({ path: fileURLToPath(new URL(`../../site/outils/${t.fichier}`, import.meta.url)), format: 'A4', printBackground: true, tagged: true, margin: { top: '14mm', bottom: '14mm', left: '14mm', right: '14mm' } });
  await p.close();
  console.log(t.fichier);
}
await navigateur.close();
