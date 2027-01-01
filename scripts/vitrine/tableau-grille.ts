// scripts/vitrine/tableau-grille.ts
// Le tableau des prix par pays de la page du calculateur (/outils/simulateur-couts-whatsapp/, 2026-12-28).
//
// Le calculateur remplit ses prix dans le navigateur : un moteur ou une IA qui lit la page sans exécuter son script n'y
// voyait aucun prix. Ce tableau les écrit dans la page. Il se dérive de `site/outils/grille-whatsapp.json` :
// `npm run vitrine:grille` le réécrit en français avec la grille, et chaque langue traduite pose le sien à la place
// (`pageTraduite`), donc aucun nom de pays ni aucun prix ne passe par un dictionnaire.
// `tests/vitrine-outil-couts.test.ts` refuse un tableau qui n'est pas celui de la grille.
//
// Les noms de pays sont écrits ici et non demandés à `Intl` : ses noms changent d'une version de Node à l'autre, et la CI
// n'a pas celle du poste.
import type { GrilleVitrine } from './grille-whatsapp';
import type { LangueDuSite } from './prix';

export type LangueTableau = LangueDuSite;
export const TABLEAU_GRILLE = /<table data-grille>[\s\S]*?<\/table>/;

/** Les pays de la grille, puis les régions de Meta, en bas du tableau, dans cet ordre. */
const PAYS = [
  'AR', 'BD', 'BR', 'CL', 'CO', 'EG', 'FR', 'DE', 'HK', 'HU', 'IN', 'ID', 'IL', 'IQ', 'IT', 'KZ',
  'KW', 'MY', 'MX', 'MA', 'NP', 'NL', 'NG', 'OM', 'PK', 'PE', 'PL', 'QA', 'RO', 'RU', 'SA', 'SG',
  'LK', 'ZA', 'ES', 'TR', 'UA', 'AE', 'GB', 'north_america',
] as const;
const REGIONS = [
  'rest_of_western_europe', 'rest_of_central_eastern_europe', 'rest_of_africa', 'rest_of_middle_east',
  'rest_of_asia_pacific', 'rest_of_latin_america', 'other',
] as const;

interface TextesTableau {
  /** Les trois colonnes, puis la légende, que suit la date. */
  titres: readonly [string, string, string, string];
  mois: readonly string[];
  date: (jour: number, mois: string, annee: number) => string;
  pays: Readonly<Record<(typeof PAYS)[number], string>>;
  /** Avec des exemples de leurs pays, ceux que le lecteur de cette langue cherche. */
  regions: Readonly<Record<(typeof REGIONS)[number], string>>;
}
/** Ouvrir une langue du site, c'est écrire son bloc ici : la compilation refuse une langue, un pays ou une région qui manque. */
const TEXTES: Readonly<Record<LangueTableau, TextesTableau>> = {
  fr: {
    titres: ['Pays du destinataire', 'Marketing', 'Utility, authentification, réponse', 'Prix par message en euros, tarif de base de Meta, en vigueur depuis le'],
    mois: ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'],
    date: (j, mois, a) => `${j}${j === 1 ? 'er' : ''} ${mois} ${a}`,
    pays: {
      AR: 'Argentine', BD: 'Bangladesh', BR: 'Brésil', CL: 'Chili', CO: 'Colombie',
      EG: 'Égypte', FR: 'France', DE: 'Allemagne', HK: 'Hong Kong', HU: 'Hongrie',
      IN: 'Inde', ID: 'Indonésie', IL: 'Israël', IQ: 'Irak', IT: 'Italie',
      KZ: 'Kazakhstan', KW: 'Koweït', MY: 'Malaisie', MX: 'Mexique', MA: 'Maroc',
      NP: 'Népal', NL: 'Pays-Bas', NG: 'Nigeria', OM: 'Oman', PK: 'Pakistan',
      PE: 'Pérou', PL: 'Pologne', QA: 'Qatar', RO: 'Roumanie', RU: 'Russie',
      SA: 'Arabie saoudite', SG: 'Singapour', LK: 'Sri Lanka', ZA: 'Afrique du Sud', ES: 'Espagne',
      TR: 'Turquie', UA: 'Ukraine', AE: 'Émirats arabes unis', GB: 'Royaume-Uni', north_america: 'États-Unis et Canada',
    },
    regions: {
      rest_of_western_europe: 'Autres pays d’Europe de l’Ouest (Belgique, Suisse, Portugal…)',
      rest_of_central_eastern_europe: 'Autres pays d’Europe centrale et de l’Est (Grèce, Bulgarie, Croatie…)',
      rest_of_africa: 'Autres pays d’Afrique (Algérie, Tunisie, Sénégal, Côte d’Ivoire…)',
      rest_of_middle_east: 'Autres pays du Moyen-Orient (Jordanie, Liban, Bahreïn, Yémen)',
      rest_of_asia_pacific: 'Autres pays d’Asie et du Pacifique (Japon, Australie, Viêt Nam…)',
      rest_of_latin_america: 'Autres pays d’Amérique latine (Équateur, Costa Rica, Uruguay…)',
      other: 'Tous les autres pays',
    },
  },
  en: {
    titres: ['Recipient’s country', 'Marketing', 'Utility, authentication, reply', 'Price per message in euros, Meta’s base rate, effective since'],
    mois: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
    date: (j, mois, a) => `${mois} ${j}, ${a}`,
    pays: {
      AR: 'Argentina', BD: 'Bangladesh', BR: 'Brazil', CL: 'Chile', CO: 'Colombia',
      EG: 'Egypt', FR: 'France', DE: 'Germany', HK: 'Hong Kong', HU: 'Hungary',
      IN: 'India', ID: 'Indonesia', IL: 'Israel', IQ: 'Iraq', IT: 'Italy',
      KZ: 'Kazakhstan', KW: 'Kuwait', MY: 'Malaysia', MX: 'Mexico', MA: 'Morocco',
      NP: 'Nepal', NL: 'Netherlands', NG: 'Nigeria', OM: 'Oman', PK: 'Pakistan',
      PE: 'Peru', PL: 'Poland', QA: 'Qatar', RO: 'Romania', RU: 'Russia',
      SA: 'Saudi Arabia', SG: 'Singapore', LK: 'Sri Lanka', ZA: 'South Africa', ES: 'Spain',
      TR: 'Turkey', UA: 'Ukraine', AE: 'United Arab Emirates', GB: 'United Kingdom', north_america: 'United States and Canada',
    },
    regions: {
      rest_of_western_europe: 'Rest of Western Europe (Belgium, Switzerland, Ireland…)',
      rest_of_central_eastern_europe: 'Rest of Central and Eastern Europe (Greece, Bulgaria, Croatia…)',
      rest_of_africa: 'Rest of Africa (Kenya, Ghana, Algeria, Tunisia…)',
      rest_of_middle_east: 'Rest of the Middle East (Jordan, Lebanon, Bahrain, Yemen)',
      rest_of_asia_pacific: 'Rest of Asia Pacific (Japan, Australia, Philippines…)',
      rest_of_latin_america: 'Rest of Latin America (Ecuador, Costa Rica, Uruguay…)',
      other: 'All other countries',
    },
  },
  pt: {
    titres: ['País do destinatário', 'Marketing', 'Utility, autenticação, resposta', 'Preço por mensagem em euros, tarifa básica da Meta, em vigor desde'],
    mois: ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'],
    date: (j, mois, a) => `${j}${j === 1 ? 'º' : ''} de ${mois} de ${a}`,
    pays: {
      AR: 'Argentina', BD: 'Bangladesh', BR: 'Brasil', CL: 'Chile', CO: 'Colômbia',
      EG: 'Egito', FR: 'França', DE: 'Alemanha', HK: 'Hong Kong', HU: 'Hungria',
      IN: 'Índia', ID: 'Indonésia', IL: 'Israel', IQ: 'Iraque', IT: 'Itália',
      KZ: 'Cazaquistão', KW: 'Kuwait', MY: 'Malásia', MX: 'México', MA: 'Marrocos',
      NP: 'Nepal', NL: 'Países Baixos', NG: 'Nigéria', OM: 'Omã', PK: 'Paquistão',
      PE: 'Peru', PL: 'Polônia', QA: 'Catar', RO: 'Romênia', RU: 'Rússia',
      SA: 'Arábia Saudita', SG: 'Singapura', LK: 'Sri Lanka', ZA: 'África do Sul', ES: 'Espanha',
      TR: 'Turquia', UA: 'Ucrânia', AE: 'Emirados Árabes Unidos', GB: 'Reino Unido', north_america: 'Estados Unidos e Canadá',
    },
    regions: {
      rest_of_western_europe: 'Outros países da Europa Ocidental (Portugal, Bélgica, Suíça…)',
      rest_of_central_eastern_europe: 'Outros países da Europa Central e Oriental (Grécia, Bulgária, Croácia…)',
      rest_of_africa: 'Outros países da África (Angola, Moçambique, Quênia…)',
      rest_of_middle_east: 'Outros países do Oriente Médio (Jordânia, Líbano, Bahrein, Iêmen)',
      rest_of_asia_pacific: 'Outros países da Ásia e do Pacífico (Japão, Austrália, Filipinas…)',
      rest_of_latin_america: 'Outros países da América Latina (Equador, Paraguai, Uruguai…)',
      other: 'Todos os outros países',
    },
  },
  es: {
    titres: ['País del destinatario', 'Marketing', 'Utility, autenticación, respuesta', 'Precio por mensaje en euros, tarifa base de Meta, vigente desde el'],
    mois: ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'],
    date: (j, mois, a) => `${j} de ${mois} de ${a}`,
    pays: {
      AR: 'Argentina', BD: 'Bangladés', BR: 'Brasil', CL: 'Chile', CO: 'Colombia',
      EG: 'Egipto', FR: 'Francia', DE: 'Alemania', HK: 'Hong Kong', HU: 'Hungría',
      IN: 'India', ID: 'Indonesia', IL: 'Israel', IQ: 'Irak', IT: 'Italia',
      KZ: 'Kazajistán', KW: 'Kuwait', MY: 'Malasia', MX: 'México', MA: 'Marruecos',
      NP: 'Nepal', NL: 'Países Bajos', NG: 'Nigeria', OM: 'Omán', PK: 'Pakistán',
      PE: 'Perú', PL: 'Polonia', QA: 'Catar', RO: 'Rumanía', RU: 'Rusia',
      SA: 'Arabia Saudí', SG: 'Singapur', LK: 'Sri Lanka', ZA: 'Sudáfrica', ES: 'España',
      TR: 'Turquía', UA: 'Ucrania', AE: 'Emiratos Árabes Unidos', GB: 'Reino Unido', north_america: 'Estados Unidos y Canadá',
    },
    regions: {
      rest_of_western_europe: 'Otros países de Europa Occidental (Portugal, Bélgica, Suiza…)',
      rest_of_central_eastern_europe: 'Otros países de Europa Central y del Este (Grecia, Bulgaria, Croacia…)',
      rest_of_africa: 'Otros países de África (Argelia, Túnez, Kenia…)',
      rest_of_middle_east: 'Otros países de Oriente Medio (Jordania, Líbano, Baréin, Yemen)',
      rest_of_asia_pacific: 'Otros países de Asia y el Pacífico (Japón, Australia, Filipinas…)',
      rest_of_latin_america: 'Otros países de América Latina (Ecuador, Costa Rica, Uruguay…)',
      other: 'Todos los demás países',
    },
  },
  de: {
    titres: ['Land des Empfängers', 'Marketing', 'Utility, Authentifizierung, Antwort', 'Preis pro Nachricht in Euro, Basistarif von Meta, gültig ab dem'],
    mois: ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'],
    date: (j, mois, a) => `${j}. ${mois} ${a}`,
    pays: {
      AR: 'Argentinien', BD: 'Bangladesch', BR: 'Brasilien', CL: 'Chile', CO: 'Kolumbien',
      EG: 'Ägypten', FR: 'Frankreich', DE: 'Deutschland', HK: 'Hongkong', HU: 'Ungarn',
      IN: 'Indien', ID: 'Indonesien', IL: 'Israel', IQ: 'Irak', IT: 'Italien',
      KZ: 'Kasachstan', KW: 'Kuwait', MY: 'Malaysia', MX: 'Mexiko', MA: 'Marokko',
      NP: 'Nepal', NL: 'Niederlande', NG: 'Nigeria', OM: 'Oman', PK: 'Pakistan',
      PE: 'Peru', PL: 'Polen', QA: 'Katar', RO: 'Rumänien', RU: 'Russland',
      SA: 'Saudi-Arabien', SG: 'Singapur', LK: 'Sri Lanka', ZA: 'Südafrika', ES: 'Spanien',
      TR: 'Türkei', UA: 'Ukraine', AE: 'Vereinigte Arabische Emirate', GB: 'Vereinigtes Königreich', north_america: 'USA und Kanada',
    },
    regions: {
      rest_of_western_europe: 'Weitere Länder Westeuropas (Österreich, Schweiz, Belgien…)',
      rest_of_central_eastern_europe: 'Weitere Länder Mittel- und Osteuropas (Griechenland, Bulgarien, Kroatien…)',
      rest_of_africa: 'Weitere Länder Afrikas (Algerien, Tunesien, Kenia…)',
      rest_of_middle_east: 'Weitere Länder des Nahen Ostens (Jordanien, Libanon, Bahrain, Jemen)',
      rest_of_asia_pacific: 'Weitere Länder im Raum Asien-Pazifik (Japan, Australien, Philippinen…)',
      rest_of_latin_america: 'Weitere Länder Lateinamerikas (Ecuador, Costa Rica, Uruguay…)',
      other: 'Alle übrigen Länder',
    },
  },
  it: {
    titres: ['Paese del destinatario', 'Marketing', 'Utility, autenticazione, risposta', 'Prezzo per messaggio in euro, tariffa base di Meta, in vigore dal'],
    mois: ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'],
    date: (j, mois, a) => `${j === 1 ? '1°' : j} ${mois} ${a}`,
    pays: {
      AR: 'Argentina', BD: 'Bangladesh', BR: 'Brasile', CL: 'Cile', CO: 'Colombia',
      EG: 'Egitto', FR: 'Francia', DE: 'Germania', HK: 'Hong Kong', HU: 'Ungheria',
      IN: 'India', ID: 'Indonesia', IL: 'Israele', IQ: 'Iraq', IT: 'Italia',
      KZ: 'Kazakistan', KW: 'Kuwait', MY: 'Malaysia', MX: 'Messico', MA: 'Marocco',
      NP: 'Nepal', NL: 'Paesi Bassi', NG: 'Nigeria', OM: 'Oman', PK: 'Pakistan',
      PE: 'Perù', PL: 'Polonia', QA: 'Qatar', RO: 'Romania', RU: 'Russia',
      SA: 'Arabia Saudita', SG: 'Singapore', LK: 'Sri Lanka', ZA: 'Sudafrica', ES: 'Spagna',
      TR: 'Turchia', UA: 'Ucraina', AE: 'Emirati Arabi Uniti', GB: 'Regno Unito', north_america: 'Stati Uniti e Canada',
    },
    regions: {
      rest_of_western_europe: 'Altri paesi dell’Europa occidentale (Svizzera, Austria, Belgio…)',
      rest_of_central_eastern_europe: 'Altri paesi dell’Europa centrale e orientale (Grecia, Bulgaria, Croazia…)',
      rest_of_africa: 'Altri paesi dell’Africa (Algeria, Tunisia, Kenya…)',
      rest_of_middle_east: 'Altri paesi del Medio Oriente (Giordania, Libano, Bahrein, Yemen)',
      rest_of_asia_pacific: 'Altri paesi dell’Asia e del Pacifico (Giappone, Australia, Filippine…)',
      rest_of_latin_america: 'Altri paesi dell’America latina (Ecuador, Costa Rica, Uruguay…)',
      other: 'Tutti gli altri paesi',
    },
  },
  id: {
    titres: ['Negara penerima', 'Marketing', 'Utility, autentikasi, balasan', 'Harga per pesan dalam euro, tarif dasar Meta, berlaku sejak'],
    mois: ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'],
    date: (j, mois, a) => `${j} ${mois} ${a}`,
    pays: {
      AR: 'Argentina', BD: 'Bangladesh', BR: 'Brasil', CL: 'Cile', CO: 'Kolombia',
      EG: 'Mesir', FR: 'Prancis', DE: 'Jerman', HK: 'Hong Kong', HU: 'Hungaria',
      IN: 'India', ID: 'Indonesia', IL: 'Israel', IQ: 'Irak', IT: 'Italia',
      KZ: 'Kazakhstan', KW: 'Kuwait', MY: 'Malaysia', MX: 'Meksiko', MA: 'Maroko',
      NP: 'Nepal', NL: 'Belanda', NG: 'Nigeria', OM: 'Oman', PK: 'Pakistan',
      PE: 'Peru', PL: 'Polandia', QA: 'Qatar', RO: 'Rumania', RU: 'Rusia',
      SA: 'Arab Saudi', SG: 'Singapura', LK: 'Sri Lanka', ZA: 'Afrika Selatan', ES: 'Spanyol',
      TR: 'Turki', UA: 'Ukraina', AE: 'Uni Emirat Arab', GB: 'Inggris Raya', north_america: 'Amerika Serikat dan Kanada',
    },
    regions: {
      rest_of_western_europe: 'Negara lain di Eropa Barat (Swiss, Austria, Belgia…)',
      rest_of_central_eastern_europe: 'Negara lain di Eropa Tengah dan Timur (Yunani, Bulgaria, Kroasia…)',
      rest_of_africa: 'Negara lain di Afrika (Aljazair, Tunisia, Kenya…)',
      rest_of_middle_east: 'Negara lain di Timur Tengah (Yordania, Lebanon, Bahrain, Yaman)',
      rest_of_asia_pacific: 'Negara lain di Asia Pasifik (Jepang, Australia, Filipina…)',
      rest_of_latin_america: 'Negara lain di Amerika Latin (Ekuador, Kosta Rika, Uruguay…)',
      other: 'Semua negara lain',
    },
  },

};

export function dateLongue(iso: string, l: LangueTableau): string {
  const [a, m, j] = iso.split('-').map(Number) as [number, number, number];
  return TEXTES[l].date(j, TEXTES[l].mois[m - 1]!, a);
}

/** Quatre décimales, comme la grille de Meta : `0,0712 €` dans toutes les langues, `€0.0712` en anglais. */
export function prixUnitaire(microEuros: number, l: LangueTableau): string {
  const n = (microEuros / 1e6).toFixed(4);
  return l === 'en' ? `€${n}` : `${n.replace('.', ',')}&nbsp;€`;
}

/** Les lignes du tableau, dans la langue : les pays par ordre alphabétique, puis les régions de Meta. */
export function lignesGrille(g: GrilleVitrine, l: LangueTableau): Array<{ nom: string; marketing: string; autres: string }> {
  const { pays, regions } = TEXTES[l];
  const oublies = Object.keys(g.marches).filter((c) => !(c in pays) && !(c in regions));
  if (oublies.length > 0) throw new Error(`marché sans nom dans tableau-grille.ts : ${oublies.join(', ')}`);
  const ligne = (cle: string, nom: string): { nom: string; marketing: string; autres: string } => {
    const p = g.marches[cle]!.prix;
    // Une seule colonne pour trois catégories, parce que Meta leur donne le même prix partout. Le jour où ce n'est plus
    // vrai, le tableau doit changer de forme : on s'arrête plutôt que d'écrire un prix faux.
    if (p.utility !== p.authentication || p.utility !== p.service) throw new Error(`${cle} : utility, authentification et service n'ont plus le même prix, le tableau doit les séparer`);
    return { nom, marketing: prixUnitaire(p.marketing, l), autres: prixUnitaire(p.utility, l) };
  };
  return [
    ...PAYS.filter((c) => g.marches[c]).map((c) => ligne(c, pays[c])).sort((a, b) => a.nom.localeCompare(b.nom, l)),
    ...REGIONS.filter((c) => g.marches[c]).map((c) => ligne(c, regions[c])),
  ];
}

export function tableauGrille(g: GrilleVitrine, l: LangueTableau): string {
  const [pays, marketing, autres, legende] = TEXTES[l].titres;
  return `<table data-grille>
          <caption>${legende} ${dateLongue(g.enVigueurLe, l)}</caption>
          <thead><tr><th scope="col">${pays}</th><th scope="col">${marketing}</th><th scope="col">${autres}</th></tr></thead>
          <tbody>
${lignesGrille(g, l).map((x) => `            <tr><th scope="row">${x.nom}</th><td>${x.marketing}</td><td>${x.autres}</td></tr>`).join('\n')}
          </tbody>
        </table>`;
}
