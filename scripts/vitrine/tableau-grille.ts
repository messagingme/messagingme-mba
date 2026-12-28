// scripts/vitrine/tableau-grille.ts
// Le tableau des prix par pays de la page du calculateur (/outils/simulateur-couts-whatsapp/, 2026-12-28).
//
// Le calculateur remplit ses prix dans le navigateur : un moteur ou une IA qui lit la page sans exécuter son script n'y
// voyait aucun prix. Ce tableau les écrit dans la page. Il se dérive de `site/outils/grille-whatsapp.json` :
// `npm run vitrine:grille` le réécrit en français avec la grille, et les outils anglais et portugais posent le leur à la
// place (`pageTraduite`), donc aucun nom de pays ni aucun prix ne passe par un dictionnaire.
// `tests/vitrine-outil-couts.test.ts` refuse un tableau qui n'est pas celui de la grille.
//
// Les noms de pays sont écrits ici et non demandés à `Intl` : ses noms changent d'une version de Node à l'autre, et la CI
// n'a pas celle du poste.
import type { GrilleVitrine } from './grille-whatsapp';

export type LangueTableau = 'fr' | 'en' | 'pt';
export const TABLEAU_GRILLE = /<table data-grille>[\s\S]*?<\/table>/;

const PAYS: Readonly<Record<string, readonly [string, string, string]>> = {
  AR: ['Argentine', 'Argentina', 'Argentina'],
  BD: ['Bangladesh', 'Bangladesh', 'Bangladesh'],
  BR: ['Brésil', 'Brazil', 'Brasil'],
  CL: ['Chili', 'Chile', 'Chile'],
  CO: ['Colombie', 'Colombia', 'Colômbia'],
  EG: ['Égypte', 'Egypt', 'Egito'],
  FR: ['France', 'France', 'França'],
  DE: ['Allemagne', 'Germany', 'Alemanha'],
  HK: ['Hong Kong', 'Hong Kong', 'Hong Kong'],
  HU: ['Hongrie', 'Hungary', 'Hungria'],
  IN: ['Inde', 'India', 'Índia'],
  ID: ['Indonésie', 'Indonesia', 'Indonésia'],
  IL: ['Israël', 'Israel', 'Israel'],
  IQ: ['Irak', 'Iraq', 'Iraque'],
  IT: ['Italie', 'Italy', 'Itália'],
  KZ: ['Kazakhstan', 'Kazakhstan', 'Cazaquistão'],
  KW: ['Koweït', 'Kuwait', 'Kuwait'],
  MY: ['Malaisie', 'Malaysia', 'Malásia'],
  MX: ['Mexique', 'Mexico', 'México'],
  MA: ['Maroc', 'Morocco', 'Marrocos'],
  NP: ['Népal', 'Nepal', 'Nepal'],
  NL: ['Pays-Bas', 'Netherlands', 'Países Baixos'],
  NG: ['Nigeria', 'Nigeria', 'Nigéria'],
  OM: ['Oman', 'Oman', 'Omã'],
  PK: ['Pakistan', 'Pakistan', 'Paquistão'],
  PE: ['Pérou', 'Peru', 'Peru'],
  PL: ['Pologne', 'Poland', 'Polônia'],
  QA: ['Qatar', 'Qatar', 'Catar'],
  RO: ['Roumanie', 'Romania', 'Romênia'],
  RU: ['Russie', 'Russia', 'Rússia'],
  SA: ['Arabie saoudite', 'Saudi Arabia', 'Arábia Saudita'],
  SG: ['Singapour', 'Singapore', 'Singapura'],
  LK: ['Sri Lanka', 'Sri Lanka', 'Sri Lanka'],
  ZA: ['Afrique du Sud', 'South Africa', 'África do Sul'],
  ES: ['Espagne', 'Spain', 'Espanha'],
  TR: ['Turquie', 'Turkey', 'Turquia'],
  UA: ['Ukraine', 'Ukraine', 'Ucrânia'],
  AE: ['Émirats arabes unis', 'United Arab Emirates', 'Emirados Árabes Unidos'],
  GB: ['Royaume-Uni', 'United Kingdom', 'Reino Unido'],
  north_america: ['États-Unis et Canada', 'United States and Canada', 'Estados Unidos e Canadá'],
};
/** Les régions de Meta, en bas du tableau, dans cet ordre, avec des exemples de leurs pays. */
const REGIONS: Readonly<Record<string, readonly [string, string, string]>> = {
  rest_of_western_europe: ['Autres pays d’Europe de l’Ouest (Belgique, Suisse, Portugal…)', 'Rest of Western Europe (Belgium, Switzerland, Ireland…)', 'Outros países da Europa Ocidental (Portugal, Bélgica, Suíça…)'],
  rest_of_central_eastern_europe: ['Autres pays d’Europe centrale et de l’Est (Grèce, Bulgarie, Croatie…)', 'Rest of Central and Eastern Europe (Greece, Bulgaria, Croatia…)', 'Outros países da Europa Central e Oriental (Grécia, Bulgária, Croácia…)'],
  rest_of_africa: ['Autres pays d’Afrique (Algérie, Tunisie, Sénégal, Côte d’Ivoire…)', 'Rest of Africa (Kenya, Ghana, Algeria, Tunisia…)', 'Outros países da África (Angola, Moçambique, Quênia…)'],
  rest_of_middle_east: ['Autres pays du Moyen-Orient (Jordanie, Liban, Bahreïn, Yémen)', 'Rest of the Middle East (Jordan, Lebanon, Bahrain, Yemen)', 'Outros países do Oriente Médio (Jordânia, Líbano, Bahrein, Iêmen)'],
  rest_of_asia_pacific: ['Autres pays d’Asie et du Pacifique (Japon, Australie, Viêt Nam…)', 'Rest of Asia Pacific (Japan, Australia, Philippines…)', 'Outros países da Ásia e do Pacífico (Japão, Austrália, Filipinas…)'],
  rest_of_latin_america: ['Autres pays d’Amérique latine (Équateur, Costa Rica, Uruguay…)', 'Rest of Latin America (Ecuador, Costa Rica, Uruguay…)', 'Outros países da América Latina (Equador, Paraguai, Uruguai…)'],
  other: ['Tous les autres pays', 'All other countries', 'Todos os outros países'],
};
const TITRES: Readonly<Record<LangueTableau, readonly [string, string, string, string]>> = {
  fr: ['Pays du destinataire', 'Marketing', 'Utility, authentification, réponse', 'Prix par message en euros, tarif de base de Meta, en vigueur depuis le'],
  en: ['Recipient’s country', 'Marketing', 'Utility, authentication, reply', 'Price per message in euros, Meta’s base rate, effective since'],
  pt: ['País do destinatário', 'Marketing', 'Utility, autenticação, resposta', 'Preço por mensagem em euros, tarifa básica da Meta, em vigor desde'],
};
const MOIS: Readonly<Record<LangueTableau, readonly string[]>> = {
  fr: ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  pt: ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'],
};

export function dateLongue(iso: string, l: LangueTableau): string {
  const [a, m, j] = iso.split('-').map(Number) as [number, number, number];
  const mois = MOIS[l][m - 1]!;
  if (l === 'en') return `${mois} ${j}, ${a}`;
  return l === 'pt' ? `${j}${j === 1 ? 'º' : ''} de ${mois} de ${a}` : `${j}${j === 1 ? 'er' : ''} ${mois} ${a}`;
}

/** Quatre décimales, comme la grille de Meta : `0,0712 €` en français et en portugais, `€0.0712` en anglais. */
export function prixUnitaire(microEuros: number, l: LangueTableau): string {
  const n = (microEuros / 1e6).toFixed(4);
  return l === 'en' ? `€${n}` : `${n.replace('.', ',')}&nbsp;€`;
}

/** Les lignes du tableau, dans la langue : les pays par ordre alphabétique, puis les régions de Meta. */
export function lignesGrille(g: GrilleVitrine, l: LangueTableau): Array<{ nom: string; marketing: string; autres: string }> {
  const i = { fr: 0, en: 1, pt: 2 }[l];
  const oublies = Object.keys(g.marches).filter((c) => !PAYS[c] && !REGIONS[c]);
  if (oublies.length > 0) throw new Error(`marché sans nom dans tableau-grille.ts : ${oublies.join(', ')}`);
  const ligne = (cle: string, nom: string): { nom: string; marketing: string; autres: string } => {
    const p = g.marches[cle]!.prix;
    // Une seule colonne pour trois catégories, parce que Meta leur donne le même prix partout. Le jour où ce n'est plus
    // vrai, le tableau doit changer de forme : on s'arrête plutôt que d'écrire un prix faux.
    if (p.utility !== p.authentication || p.utility !== p.service) throw new Error(`${cle} : utility, authentification et service n'ont plus le même prix, le tableau doit les séparer`);
    return { nom, marketing: prixUnitaire(p.marketing, l), autres: prixUnitaire(p.utility, l) };
  };
  return [
    ...Object.entries(PAYS).filter(([c]) => g.marches[c]).map(([c, n]) => ligne(c, n[i]!)).sort((a, b) => a.nom.localeCompare(b.nom, l)),
    ...Object.entries(REGIONS).filter(([c]) => g.marches[c]).map(([c, n]) => ligne(c, n[i]!)),
  ];
}

export function tableauGrille(g: GrilleVitrine, l: LangueTableau): string {
  const [pays, marketing, autres, legende] = TITRES[l];
  return `<table data-grille>
          <caption>${legende} ${dateLongue(g.enVigueurLe, l)}</caption>
          <thead><tr><th scope="col">${pays}</th><th scope="col">${marketing}</th><th scope="col">${autres}</th></tr></thead>
          <tbody>
${lignesGrille(g, l).map((x) => `            <tr><th scope="row">${x.nom}</th><td>${x.marketing}</td><td>${x.autres}</td></tr>`).join('\n')}
          </tbody>
        </table>`;
}
