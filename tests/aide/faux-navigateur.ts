/**
 * UN FAUX NAVIGATEUR, pour EXÉCUTER ce que le chat du site envoie aux visiteurs : sa bulle (`src/chat-site/bulle.ts`) et son panneau
 * (`src/chat-site/panneau.client.js`). Il n'a que ce que ces deux scripts utilisent, et il se comporte là-dessus comme un vrai : un
 * nœud n'est qu'à un endroit à la fois, `textContent` remplace ce qu'un nœud contient, un élément désactivé ne reçoit pas de clic.
 */
export type Ecouteur = (e: Record<string, unknown>) => void;

/** Ce qui écoute : un nœud, le document, la fenêtre. */
export class Cible {
  readonly ecouteurs: Record<string, Ecouteur[]> = {};
  addEventListener(type: string, f: Ecouteur): void { (this.ecouteurs[type] ??= []).push(f); }
  /** Fait arriver un événement, comme le navigateur le ferait. */
  recevoir(type: string, e: Record<string, unknown> = {}): void {
    for (const f of this.ecouteurs[type] ?? []) f({ preventDefault: () => {}, ...e });
  }
}

export class Noeud extends Cible {
  /** Les propriétés posées par le script : `className`, `href`, `src`, `hidden`, `disabled`, `value`… */
  [propriete: string]: unknown;
  className = '';
  enfants: Noeud[] = [];
  parent: Noeud | null = null;
  readonly attributs: Record<string, string> = {};
  readonly style: Record<string, string> & { setProperty(cle: string, valeur: string): void };
  ombre: { mode: string; racine: Noeud } | null = null;
  /** Le texte d'un nœud de texte ; ailleurs, `textContent` se lit et s'écrit par ses enfants. */
  private texte: string | null;

  constructor(readonly tag: string, texte: string | null = null) {
    super();
    this.texte = texte;
    const style: Record<string, string> = {};
    this.style = Object.assign(style, { setProperty: (cle: string, valeur: string) => { style[cle] = valeur; } });
  }
  get textContent(): string { return this.texte ?? this.enfants.map((n) => n.textContent).join(''); }
  set textContent(t: string) {
    for (const n of this.enfants) n.parent = null;
    this.enfants = t === '' ? [] : [Object.assign(new Noeud('#texte', String(t)), { parent: this })];
  }
  appendChild(n: Noeud): Noeud { return this.insertBefore(n, null); }
  insertBefore(n: Noeud, avant: Noeud | null): Noeud {
    n.remove();
    const i = avant === null ? this.enfants.length : this.enfants.indexOf(avant);
    if (i < 0) throw new Error('insertBefore : le repère n’est pas un enfant');
    this.enfants.splice(i, 0, n);
    n.parent = this;
    return n;
  }
  remove(): void {
    if (this.parent) this.parent.enfants = this.parent.enfants.filter((x) => x !== this);
    this.parent = null;
  }
  setAttribute(cle: string, valeur: string): void { this.attributs[cle] = String(valeur); }
  attachShadow(options: { mode: string }): Noeud {
    this.ombre = { mode: options.mode, racine: new Noeud('#ombre') };
    return this.ombre.racine;
  }
  /** Un seul nœud a le clavier. Désactivé, il le perd pour de bon ; un `dialog` qui se ferme le rend à qui l'avait en s'ouvrant. */
  private static clavier: Noeud | null = null;
  private desactive = false;
  get aLeFocus(): boolean { return Noeud.clavier === this; }
  focus(): void { if (!this.desactive) Noeud.clavier = this; }
  get disabled(): unknown { return this.desactive; }
  set disabled(oui: unknown) {
    this.desactive = oui === true;
    if (this.desactive && this.aLeFocus) Noeud.clavier = null;
  }
  cliquer(): void {
    if (this.desactive) return;
    if (this.tag === 'button') this.focus();
    this.recevoir('click');
  }
  /** Le clic que le SCRIPT fait : il ouvre le sélecteur d'un champ de fichier. */
  click(): void { this.ouvertParLeScript = true; }
  /** Un événement qui remonte, d'un nœud à ses parents. */
  remonter(type: string): void {
    for (let n: Noeud | null = this; n !== null; n = n.parent) n.recevoir(type, { target: this });
  }
  /** Lui et tout ce qui le contient se voient. */
  seVoit(): boolean { return this.hidden !== true && (this.tag !== 'dialog' || this.open === true) && (this.parent?.seVoit() ?? true); }

  // Un `dialog` : ouvert et fermé par le script, ou par Échap.
  showModal(): void { this.open = true; this.avant = Noeud.clavier; }
  close(): void {
    if (this.open !== true) return;
    this.open = false;
    Noeud.clavier = null;
    (this.avant as Noeud | null)?.focus();
    this.recevoir('close');
  }

  // Un champ de formulaire, jugé comme le navigateur le juge avant de laisser partir.
  setCustomValidity(reproche: string): void { this.reproche = reproche; }
  valide(): boolean {
    if (this.disabled === true || !['input', 'select', 'textarea'].includes(this.tag)) return true;
    if (this.reproche) return false;
    const coche = this.type === 'checkbox' || this.type === 'radio';
    const vide = coche ? !this.groupe().some((n) => n.checked === true) : this.value === '';
    if (vide) return this.required !== true;
    return coche || !this.pattern || new RegExp(`^(?:${String(this.pattern)})$`, 'v').test(String(this.value));
  }
  private groupe(): Noeud[] {
    let racine: Noeud = this;
    while (racine.parent !== null) racine = racine.parent;
    return this.type === 'radio' ? racine.parTag('input').filter((n) => n.type === 'radio' && n.name === this.name) : [this];
  }
  /** Le bouton d'envoi d'un `form` : le navigateur ne laisse partir que si tout champ actif est valide. */
  soumettre(): boolean {
    if (!this.tous().every((n) => n.valide())) return false;
    this.recevoir('submit');
    return true;
  }
  /** Ce nœud et tout ce qu'il contient, ombres comprises. */
  tous(): Noeud[] { return [this, ...this.enfants.flatMap((n) => n.tous()), ...(this.ombre?.racine.tous() ?? [])]; }
  /** Les éléments de cette classe, dans l'ordre de la page. */
  parClasse(classe: string): Noeud[] { return this.tous().filter((n) => n.className.split(' ').includes(classe)); }
  parTag(tag: string): Noeud[] { return this.tous().filter((n) => n.tag === tag); }
}

/** Un `Storage`, ou le refus d'un navigateur qui bloque les données de site. */
export function magasin(refuse = false): { getItem(c: string): string | null; setItem(c: string, v: string): void; removeItem(c: string): void; contenu: Map<string, string> } {
  const contenu = new Map<string, string>();
  const garde = <T>(f: () => T): T => { if (refuse) throw new Error('SecurityError'); return f(); };
  return {
    contenu,
    getItem: (c) => garde(() => contenu.get(c) ?? null),
    setItem: (c, v) => { garde(() => contenu.set(c, v)); },
    removeItem: (c) => { garde(() => contenu.delete(c)); },
  };
}

export class Fenetre extends Cible {
  [propriete: string]: unknown;
  /** Ce qu'une autre fenêtre a dit à celle-ci par `postMessage`, avec l'origine visée. */
  readonly recus: { message: Record<string, unknown>; pour: string }[] = [];
  postMessage(message: Record<string, unknown>, pour: string): void { this.recus.push({ message, pour }); }
}

export class Document extends Cible {
  readonly documentElement = new Noeud('html');
  readonly head = new Noeud('head');
  readonly body = new Noeud('body');
  readyState = 'complete';
  hidden = false;
  title = '';
  /** Les éléments que la page porte déjà, par identifiant. */
  readonly parId = new Map<string, Noeud>();
  createElement(tag: string): Noeud { return Object.assign(new Noeud(tag), ['textarea', 'input', 'select'].includes(tag) ? { value: '' } : {}); }
  createElementNS(_ns: string, tag: string): Noeud { return new Noeud(tag); }
  createTextNode(texte: string): Noeud { return new Noeud('#texte', texte); }
  getElementById(id: string): Noeud | null { return this.parId.get(id) ?? null; }
}
