import { describe, it, expect, vi } from 'vitest';
import { etageServable, MOTIF_ECART_A_L_ENVOI, type EcartALEnvoi } from '../src/campaign/engine';
import { lireParcoursEvenement } from '../src/campaign/parcours-evenement';
import { TYPES_DE_LANCEMENT } from '../src/workflow/lancements';
import { lancerCampagne, type DepsMoteurDeTest } from './campagne-canaux';
import type {
  MessageSender, RecipientStore, CampaignStore, QualityProvider, TentativeEnvoi,
} from '../src/campaign/engine';
import type { Campaign, Recipient, QualityRating, GuardrailThresholds } from '../src/campaign/types';
import type { Etage } from '../src/campaign/etages';
import type { SendResult, MarketingParams, TemplateSpec } from '../src/meta/types';
import { MetaApiError } from '../src/meta/errors';
import { RetraitDeLaListeRefuse } from '../src/mba/liste';
import { messageDePause, type MotifDePause } from '../src/campaign/pause';
import { LimiteOffreError } from '../src/offres/refus';
import { CreditWhatsappRefus, CreditWhatsappRefusApresEffets, MESSAGE_REFUS_CREDIT } from '../src/credit-whatsapp/refus';
import { NumeroBloqueError } from '../src/meta/numero-delie';
import { WorkflowExecutor } from '../src/workflow/executor';
import type { WorkflowGraph } from '../src/workflow/graph';
import { avecGardesDEtatInertes, depsInertes } from './executeur-inerte';
import { jamaisDesabonne, toujoursDAccord } from './consentement';
import { RAISON_BUDGET_CAMPAGNE, RAISON_CREDIT_RECHARGE_ENTRE_TEMPS, RAISON_DOCUMENT_ABSENT } from '../src/campaign/engine';
import { OuvertureChangee } from '../src/workflow/ouverture-api';
import { CODE_REFUS_DEFINITIF } from '../src/campaign/echecs-sql';

class FakeSender implements MessageSender {
  readonly calls: string[] = [];
  readonly marketingCalls: string[] = [];
  readonly marketingParams: MarketingParams[] = [];
  readonly templateCalls: string[] = [];
  failFor: Set<string> = new Set();
  /** Destinataires sur lesquels Meta repond un PLAFOND DU NUMERO (130429 par defaut). */
  plafondFor: Set<string> = new Set();
  codePlafond = 130429;
  async sendMarketing(p: MarketingParams): Promise<SendResult> {
    const to = p.to ?? p.recipient ?? '';
    if (this.plafondFor.has(to)) throw new MetaApiError(400, { code: this.codePlafond, message: 'rate limit hit' });
    if (this.failFor.has(to)) throw new MetaApiError(400, { code: 131049, message: 'blocked' });
    this.calls.push(to);
    this.marketingCalls.push(to);
    this.marketingParams.push(p);
    return { messageId: `m-${to}` };
  }
  async sendTemplate(to: string, _tpl: TemplateSpec): Promise<SendResult> {
    if (this.plafondFor.has(to)) throw new MetaApiError(400, { code: this.codePlafond, message: 'rate limit hit' });
    if (this.failFor.has(to)) throw new MetaApiError(400, { code: 131049, message: 'blocked' });
    this.calls.push(to);
    this.templateCalls.push(to);
    return { messageId: `m-${to}` };
  }
}
class FakeRecipients implements RecipientStore {
  readonly results = new Map<string, { status: string; messageId?: string; error?: string; sentAt?: number; errorCode?: number }>();
  readonly claimed: string[] = [];
  /** ids pour lesquels l'écriture `sent` throw (panne de persistance après envoi réussi). */
  throwSentFor: Set<string> = new Set();
  /** ids déjà pris par un autre run (claim -> false). */
  claimFails: Set<string> = new Set();
  /** ids dont la fiche, relue par la réclamation, interdit l'envoi (STOP ou blocage posés après la construction). */
  ecartFor = new Map<string, EcartALEnvoi>();
  constructor(private readonly pending: Recipient[]) {}
  async listPending(): Promise<Recipient[]> {
    return this.pending;
  }
  async claim(id: string): Promise<boolean | { ecart: EcartALEnvoi }> {
    if (this.claimFails.has(id)) return false;
    this.claimed.push(id);
    const ecart = this.ecartFor.get(id);
    return ecart ? { ecart } : true;
  }
  /** Destinataires RENDUS a la file (l'inverse de claim). Le plafond de numero est le seul a s'en servir. */
  readonly relaches: string[] = [];
  async relacher(id: string): Promise<void> {
    this.relaches.push(id);
  }
  async markResult(
    id: string,
    r: { status: 'sent' | 'failed' | 'skipped'; messageId?: string; error?: string; sentAt?: number; errorCode?: number },
  ): Promise<void> {
    if (r.status === 'sent' && this.throwSentFor.has(id)) throw new Error('db down');
    this.results.set(id, r);
  }
  /** La raison écrite après coup (lot 5) : elle seule, rien d'autre du destinataire. */
  readonly raisons: Array<[string, string]> = [];
  async noterRaison(id: string, raison: string): Promise<void> {
    this.raisons.push([id, raison]);
    const r = this.results.get(id);
    if (r) this.results.set(id, { ...r, error: raison });
  }
}
class FakeCampaigns implements CampaignStore {
  readonly statuses: string[] = [];
  /** Raisons de pause vues, avec leur instant de reprise. `null` = pas de reprise automatique. */
  readonly pauses: Array<{ raison: string; reprise: Date | null }> = [];
  async setStatus(_id: string, status: string, pause?: { raison: MotifDePause; reprise: Date | null }): Promise<void> {
    if (pause) this.pauses.push(pause);
    this.statuses.push(status);
  }
}
class FakeQuality implements QualityProvider {
  constructor(public rating: QualityRating = 'GREEN') {}
  async getRating(): Promise<QualityRating> {
    return this.rating;
  }
}

const campaign: Campaign = {
  id: 'c1', tenantId: 't1', phoneNumberId: 'pn1', category: 'marketing',
  templateName: 'promo', templateLanguage: 'fr', paramMapping: [], status: 'draft', workflowId: null, ratePerMinute: null, startNodeId: null,
};
function rec(id: string, to: string, status: Recipient['status'] = 'pending'): Recipient {
  return { id, contactId: `ct-${id}`, toE164: to, resolvedParams: ['X'], status };
}
/** Sender qui capture le TemplateSpec réellement envoyé (marketing + template). Partagé par les blocs qui
 *  vérifient le PAYLOAD (carousel, en-tête média) : un second exemplaire divergerait au premier changement. */
class CapturingSender implements MessageSender {
  readonly specs: TemplateSpec[] = [];
  async sendMarketing(p: MarketingParams): Promise<SendResult> {
    this.specs.push(p.template);
    return { messageId: 'm1' };
  }
  async sendTemplate(_to: string, tpl: TemplateSpec): Promise<SendResult> {
    this.specs.push(tpl);
    return { messageId: 'm1' };
  }
}
function deps(over: Partial<DepsMoteurDeTest> & { recipients: RecipientStore }): DepsMoteurDeTest {
  return {
    sender: new FakeSender(),
    campaigns: new FakeCampaigns(),
    quality: new FakeQuality(),
    now: () => 1_000_000_000,
    ...over,
  };
}

/** Le template est marketing CHEZ META : c'est ce qui fait partir la campagne par `sendMarketing` (plan du 2026-10-14). */
const MARKETING_CHEZ_META = async (): Promise<string> => 'marketing';

/**
 * LA CATÉGORIE DE META CHOISIT L'ENVOI, PAS CELLE DE LA CAMPAGNE (plan du 2026-10-14). `campaign.category` est un choix
 * de consentement, « Marketing » par défaut dans l'assistant : un modèle de service laissé sur ce défaut partirait par
 * `sendMarketing`, que la MM API refuse en bloc (134100) quand `META_MM_LITE` est allumé.
 */
describe('runCampaign : la catégorie du template chez Meta choisit sendMarketing ou sendTemplate', () => {
  it('🔴 campagne marketing (consentement) d’un modèle utility chez Meta -> sendTemplate, jamais sendMarketing', async () => {
    const sender = new FakeSender();
    const recipients = new FakeRecipients([rec('r1', '+33611')]);
    const report = await lancerCampagne(campaign, deps({ recipients, sender, categorieDuModele: async () => 'utility' }));
    expect(campaign.category).toBe('marketing');
    expect(report).toMatchObject({ sent: 1, failed: 0 });
    expect(sender.marketingCalls).toEqual([]);
    expect(sender.templateCalls).toEqual(['+33611']);
  });

  it('campagne utility d’un modèle que Meta a reclassé marketing -> sendMarketing', async () => {
    const sender = new FakeSender();
    const recipients = new FakeRecipients([rec('r1', '+33611')]);
    await lancerCampagne({ ...campaign, category: 'utility' }, deps({ recipients, sender, categorieDuModele: MARKETING_CHEZ_META }));
    expect(sender.marketingCalls).toEqual(['+33611']);
    expect(sender.templateCalls).toEqual([]);
  });

  it('catégorie illisible ou capacité absente -> sendTemplate, comme avant la MM API', async () => {
    for (const lecture of [async (): Promise<string> => { throw new Error('Meta injoignable'); }, async () => null, undefined]) {
      const sender = new FakeSender();
      const recipients = new FakeRecipients([rec('r1', '+33611')]);
      const report = await lancerCampagne(campaign, deps({ recipients, sender, ...(lecture ? { categorieDuModele: lecture } : {}) }));
      expect(report).toMatchObject({ sent: 1, failed: 0 });
      expect(sender.marketingCalls).toEqual([]);
    }
  });

  it('la catégorie est lue UNE fois par run, sur le template de l’étage WhatsApp', async () => {
    const lus: string[] = [];
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622'), rec('r3', '+33633')]);
    await lancerCampagne(campaign, deps({ recipients, categorieDuModele: async (_t, nom, langue) => { lus.push(`${nom}/${langue}`); return 'marketing'; } }));
    expect(lus).toEqual([`${campaign.templateName}/${campaign.templateLanguage}`]);
  });
});

describe('runCampaign', () => {
  it('envoie à tous les pending, enregistre les message ids, statut completed', async () => {
    const sender = new FakeSender();
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622')]);
    const campaigns = new FakeCampaigns();
    const report = await lancerCampagne(campaign, deps({ recipients, sender, campaigns }));
    expect(report).toMatchObject({ sent: 2, skipped: 0, failed: 0, paused: false });
    expect(sender.calls).toEqual(['+33611', '+33622']);
    expect(recipients.results.get('r1')).toMatchObject({ status: 'sent', messageId: 'm-+33611' });
    expect(campaigns.statuses).toEqual(['running', 'completed']);
  });

  /**
   * 🔴 LE DÉFAUT : le moteur ne relisait pas le STOP au moment d'envoyer, seulement à la construction de la liste.
   * Un envoi étalé (débit bas, pause, heures ouvrées) partait donc vers quelqu'un qui avait dit STOP entre-temps.
   * La réclamation relit la fiche (`PgRecipientStore.claim`, son SQL est tenu en intégration) ; ce cas tient ce
   * que le MOTEUR en fait : rien ne part, le destinataire est ÉCARTÉ avec son motif, jamais compté en échec.
   */
  it('🔴 un STOP ou un blocage relus à la réclamation : RIEN ne part, écarté avec son motif, jamais en échec', async () => {
    const sender = new FakeSender();
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622'), rec('r3', '+33633')]);
    recipients.ecartFor.set('r1', 'desabonne');
    recipients.ecartFor.set('r3', 'bloque');
    const campaigns = new FakeCampaigns();
    const notes: Array<{ recipientId: string; statut: string }> = [];
    const report = await lancerCampagne(campaign, deps({
      recipients, sender, campaigns,
      noterEnvoi: async (t: TentativeEnvoi) => { notes.push({ recipientId: t.recipientId, statut: t.statut }); },
    }));
    expect(sender.calls).toEqual(['+33622']);
    expect(report).toMatchObject({ sent: 1, skipped: 2, failed: 0, paused: false });
    expect(recipients.results.get('r1')).toEqual({ status: 'skipped', error: MOTIF_ECART_A_L_ENVOI.desabonne });
    expect(recipients.results.get('r3')).toEqual({ status: 'skipped', error: MOTIF_ECART_A_L_ENVOI.bloque });
    // Le journal par canal le compte « sauté », comme un écart du canal, et la campagne se termine.
    expect(notes.filter((n) => n.statut === 'saute').map((n) => n.recipientId)).toEqual(['r1', 'r3']);
    expect(campaigns.statuses).toEqual(['running', 'completed']);
    // Le motif du STOP est CELUI du scénario : l'opérateur lit le même refus d'où qu'il vienne.
    expect(MOTIF_ECART_A_L_ENVOI.desabonne).toMatch(/^contact désabonné/);
  });

  /**
   * LA LIMITE DES MODÈLES DU MOIS (lot 6, tâche 4) : la fabrique refuse le modèle (`LimiteOffreError`) avant tout appel à
   * Meta. Le destinataire est ÉCARTÉ avec la raison, jamais en échec ; les suivants le sont sans même rappeler le
   * compteur (il refuserait tout le mois), et la campagne se termine.
   */
  it('🔴 limite du mois atteinte en cours : ce destinataire et les suivants écartés avec la raison, jamais en échec', async () => {
    const limite = new LimiteOffreError('t1', 'envoisModelesMois', 1000);
    let essais = 0;
    const sender: MessageSender = {
      sendMarketing: async (p) => { essais += 1; if (essais > 1) throw limite; return { messageId: `m-${p.to ?? ''}` }; },
      sendTemplate: async () => { throw new Error('jamais : campagne marketing'); },
    };
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622'), rec('r3', '+33633')]);
    const campaigns = new FakeCampaigns();
    const report = await lancerCampagne(campaign, deps({ recipients, sender, campaigns, categorieDuModele: MARKETING_CHEZ_META }));
    expect(report).toMatchObject({ sent: 1, skipped: 2, failed: 0, paused: false });
    expect(recipients.results.get('r2')).toEqual({ status: 'skipped', error: limite.message });
    expect(recipients.results.get('r3')).toEqual({ status: 'skipped', error: limite.message });
    expect(essais, 'le troisième n’a pas rappelé la fabrique').toBe(2);
    expect(campaigns.statuses).toEqual(['running', 'completed']);
  });

  /**
   * LE CRÉDIT WHATSAPP À SEC EN COURS (plan du Crédit WhatsApp, tâche 5) : la fabrique refuse AVANT tout appel à Meta. Le
   * destinataire est RENDU à la file, ni écarté ni en échec, la porte de qualité ne le compte pas, et la campagne passe en
   * pause `credit_whatsapp_epuise`, levée par un crédit.
   */
  it('🔴 crédit à sec en cours : destinataire rendu à la file, pause du crédit, rien en échec', async () => {
    let essais = 0;
    const sender: MessageSender = {
      sendMarketing: async (p) => { essais += 1; if (essais > 1) throw new CreditWhatsappRefus('solde', 10_000, 74_760); return { messageId: `m-${p.to ?? ''}` }; },
      sendTemplate: async () => { throw new Error('jamais : campagne marketing'); },
    };
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622'), rec('r3', '+33633')]);
    const campaigns = new FakeCampaigns();
    const report = await lancerCampagne(campaign, deps({ recipients, sender, campaigns, categorieDuModele: MARKETING_CHEZ_META }));
    expect(report).toMatchObject({ sent: 1, failed: 0, paused: true, reason: messageDePause('credit_whatsapp_epuise', null, undefined) });
    expect(recipients.relaches).toEqual(['r2']);
    expect([...recipients.results.keys()]).toEqual(['r1']);
    expect(campaigns.pauses).toEqual([{ raison: 'credit_whatsapp_epuise', reprise: null }]);
    expect(essais, 'le troisième n’a pas été tenté').toBe(2);
  });

  it('une ligne inactive met en pause `ligne_credit_inactive` ; un crédit arrivé entre-temps n’écrit aucune pause', async () => {
    const inactive: MessageSender = {
      sendMarketing: async () => { throw new CreditWhatsappRefus('ligne_inactive'); },
      sendTemplate: async () => { throw new Error('jamais'); },
    };
    const campaigns = new FakeCampaigns();
    await lancerCampagne(campaign, deps({ recipients: new FakeRecipients([rec('r1', '+33611')]), sender: inactive, campaigns, categorieDuModele: MARKETING_CHEZ_META }));
    expect(campaigns.pauses).toEqual([{ raison: 'ligne_credit_inactive', reprise: null }]);

    const aSec: MessageSender = {
      sendMarketing: async () => { throw new CreditWhatsappRefus('solde', 10_000, 74_760); },
      sendTemplate: async () => { throw new Error('jamais'); },
    };
    const ecrites: Array<[string, number]> = [];
    const report = await lancerCampagne(campaign, deps({
      recipients: new FakeRecipients([rec('r1', '+33611')]), sender: aSec, campaigns: new FakeCampaigns(), categorieDuModele: MARKETING_CHEZ_META,
      numerosDelies: {
        pauserCampagne: async () => false,
        pauserCampagneCredit: async (_c, _t, motif, prix) => { ecrites.push([motif, prix]); return false; },
      },
    }));
    expect(ecrites).toEqual([['credit_whatsapp_epuise', 74_760]]);
    expect(report).toMatchObject({ paused: false, reason: RAISON_CREDIT_RECHARGE_ENTRE_TEMPS });
  });

  /**
   * 🔴 RELECTURE DU LOT 2 : une campagne de SCÉNARIO dont le bloc fait partir un e-mail (ou un appel d'API) avant le
   * modèle, sur un solde positif mais sous le prix d'un message (l'état normal d'un solde usé). La vérification préalable
   * laisse passer, l'e-mail part, le modèle est refusé. Le refus revenait en chaîne : le destinataire passait en échec et la
   * campagne au suivant, e-mail compris, jusqu'à la porte de qualité. Avec le VRAI exécuteur : un seul contact touché.
   */
  it('🔴 scénario « e-mail puis modèle », solde sous le prix : un seul contact touché, la campagne en pause du crédit', async () => {
    const effets: string[] = [];
    const graphe: WorkflowGraph = {
      nodes: [
        { id: 'em', type: 'email', position: { x: 0, y: 0 }, data: { emailAccountId: 'a1', templateId: 't1', to: { kind: 'literal', value: 'client@exemple.fr' } } },
        { id: 'tpl', type: 'template', position: { x: 0, y: 0 }, data: { templateName: 'promo' } },
      ],
      edges: [{ id: 'e1', source: 'em', target: 'tpl' }],
    };
    const executeur = new WorkflowExecutor({
      ...depsInertes,
      estDesabonne: jamaisDesabonne,
      aAccordMarketing: toujoursDAccord,
      runs: avecGardesDEtatInertes({
        closeActiveByWaId: async (): Promise<string[]> => [],
        start: async (): Promise<{ id: string }> => ({ id: 'run-1' }),
        findWaitingByWaId: async () => null,
        setState: async () => {},
      }),
      getGraph: async () => graphe,
      isWindowOpen: async () => true,
      applyTag: async () => {},
      setField: async () => {},
      removeTag: async () => {},
      clearField: async () => {},
      sendQuickMessage: async () => { throw new Error('jamais : aucun message rapide'); },
      sendFlow: async () => { throw new Error('jamais : aucun formulaire'); },
      sendQuestion: async () => { throw new Error('jamais : aucune question'); },
      sendEmail: async (_t, waId) => { effets.push(`e-mail ${waId}`); },
      // La garde de la fabrique : le solde ne couvre pas le modèle.
      sendTemplate: async () => { throw new CreditWhatsappRefus('solde', 10_000, 74_760); },
      verifierNumeroWhatsApp: async () => {},
    });
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622'), rec('r3', '+33633')]);
    const campaigns = new FakeCampaigns();
    const report = await lancerCampagne({ ...campaign, workflowId: 'wf1' }, deps({
      recipients, campaigns,
      startWorkflow: (t, wf, waId, contactId) => executeur.demarrer('campagne_scenario', t, wf, graphe, { waId, contactId }),
    }));
    expect(effets).toEqual(['e-mail 33611']);
    expect(report).toMatchObject({ sent: 0, failed: 1, paused: true, reason: messageDePause('credit_whatsapp_epuise', null, undefined) });
    // Jamais rendu à la file : la reprise lui renverrait l'e-mail. Résolu en échec, avec la raison du crédit.
    expect(recipients.relaches).toEqual([]);
    expect([...recipients.results.keys()]).toEqual(['r1']);
    expect(recipients.results.get('r1')).toMatchObject({ status: 'failed', error: MESSAGE_REFUS_CREDIT.solde });
    expect(campaigns.pauses).toEqual([{ raison: 'credit_whatsapp_epuise', reprise: null }]);
  });

  it('🔴 même sur une campagne de SCÉNARIO : le parcours ne démarre pas pour un STOP relu à la réclamation', async () => {
    const started: string[] = [];
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622')]);
    recipients.ecartFor.set('r2', 'desabonne');
    const report = await lancerCampagne({ ...campaign, workflowId: 'wf1' }, deps({
      recipients,
      startWorkflow: async (_t, _w, waId) => { started.push(waId); },
    }));
    expect(started).toEqual(['33611']);
    expect(report).toMatchObject({ sent: 1, skipped: 1, failed: 0 });
    expect(recipients.results.get('r2')).toEqual({ status: 'skipped', error: MOTIF_ECART_A_L_ENVOI.desabonne });
  });

  it('destinataire BSUID (marketing) -> routé en `recipient`, jamais `to`', async () => {
    const sender = new FakeSender();
    // r1 = numéro E.164 -> to ; r2 = BSUID -> recipient.
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', 'BSUID_xyz')]);
    await lancerCampagne(campaign, deps({ recipients, sender, categorieDuModele: MARKETING_CHEZ_META }));
    expect(sender.marketingParams[0]).toMatchObject({ to: '+33611' });
    expect(sender.marketingParams[0]!.recipient).toBeUndefined();
    expect(sender.marketingParams[1]).toMatchObject({ recipient: 'BSUID_xyz' });
    expect(sender.marketingParams[1]!.to).toBeUndefined();
  });

  it('campagne WORKFLOW : le wa_id passé = chiffres nus pour un numéro, BSUID intact', async () => {
    const started: Array<{ waId: string }> = [];
    const wf: Campaign = { ...campaign, workflowId: 'wf1' };
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', 'BSUID_xyz')]);
    await lancerCampagne(wf, deps({
      recipients,
      startWorkflow: async (_t, _w, waId) => { started.push({ waId }); },
    }));
    expect(started.map((s) => s.waId)).toEqual(['33611', 'BSUID_xyz']); // numéro -> chiffres nus, BSUID intact
  });

  it('campagne WORKFLOW : passe r.resolvedParams (variables du 1er template) à startWorkflow', async () => {
    // rec() pose resolvedParams: ['X'] -> chaque destinataire doit transmettre SES params résolus au 5e arg.
    const captured: string[][] = [];
    const wf: Campaign = { ...campaign, workflowId: 'wf1' };
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622')]);
    await lancerCampagne(wf, deps({
      recipients,
      startWorkflow: async (_t, _w, _waId, _cid, params) => { captured.push(params); },
    }));
    expect(captured).toEqual([['X'], ['X']]);
  });

  it('🔴 campagne WORKFLOW : passe le type de lancement de la campagne, `campagne_scenario` faute de mieux', async () => {
    // La ligne d'un workflow HubSpot démarre en `workflow_hubspot` (jamais par-dessus un opérateur, cadrage du
    // 2026-10-29) ; une campagne de la console, ou un faux sans le champ, reste en `campagne_scenario`.
    const types: string[] = [];
    const startWorkflow = async (_t: string, _w: string, _waId: string, _cid: string, _p: string[], lancement: string) => { types.push(lancement); };
    await lancerCampagne({ ...campaign, workflowId: 'wf1', lancement: 'workflow_hubspot' }, deps({ recipients: new FakeRecipients([rec('r1', '+33611')]), startWorkflow }));
    await lancerCampagne({ ...campaign, workflowId: 'wf1' }, deps({ recipients: new FakeRecipients([rec('r2', '+33622')]), startWorkflow }));
    expect(types).toEqual(['workflow_hubspot', 'campagne_scenario']);
  });

  /**
   * 🔴 UNE CAMPAGNE DE SCÉNARIO DONT LE SCÉNARIO A ÉTÉ SUPPRIMÉ (B10, livraison 9d) : la clé étrangère de 0024 vide
   * `workflow_id`, et elle n'a jamais eu de modèle (`templateName` vide). Elle partait en campagne de modèle au nom vide :
   * une lecture chez Meta pour rien, puis un refus de Meta par contact, que la porte de qualité comptait jusqu'à la pause
   * (« taux d'échec »). Ses destinataires sont refusés avec la raison, avant toute lecture chez Meta, sans la porte.
   */
  it('🔴 scénario supprimé : chaque destinataire refusé avec la raison, rien chez Meta, la porte de qualité ne s’en mêle pas', async () => {
    const sender = new FakeSender();
    const lectures: string[] = [];
    const lu = (quoi: string) => async () => { lectures.push(quoi); return null; };
    const campaigns = new FakeCampaigns();
    const recipients = new FakeRecipients(Array.from({ length: 25 }, (_, i) => rec(`r${i}`, `+336${String(i).padStart(4, '0')}`)));
    recipients.ecartFor.set('r3', 'desabonne');
    const supprime: Campaign = { ...campaign, templateName: '', templateLanguage: '', workflowId: null };
    const report = await lancerCampagne(supprime, deps({
      recipients, sender, campaigns, quality: new FakeQuality('GREEN'),
      getTemplateCarousel: lu('carousel'), getTemplateHeaderMedia: lu('entete'), categorieDuModele: lu('categorie'),
      boutonsTraces: async () => { lectures.push('boutons'); return []; },
      startWorkflow: async () => { throw new Error('aucun scénario à démarrer'); },
    }));
    expect(sender.calls).toEqual([]);
    expect(lectures).toEqual([]);
    expect(report).toMatchObject({ sent: 0, failed: 24, skipped: 1, paused: false });
    expect(recipients.results.get('r0')).toEqual({ status: 'failed', error: 'Rien n’est parti : le scénario de cette campagne a été supprimé, et elle n’a pas de modèle à envoyer à sa place.' });
    // Le STOP relu à la réclamation reste un écart, pas un échec.
    expect(recipients.results.get('r3')).toEqual({ status: 'skipped', error: MOTIF_ECART_A_L_ENVOI.desabonne });
    expect(campaigns.statuses.at(-1)).toBe('completed');
  });

  it('🔴 un étage WhatsApp de repli sans modèle ni scénario se dit par son rang', async () => {
    const recipients = new FakeRecipients([{ ...rec('r1', '+33611'), etageCourant: 2 }]);
    const rcs: Campaign = {
      ...campaign, channel: 'rcs', phoneNumberId: '',
      chaine: [{ rang: 1, canal: 'rcs', rcsMessage: { kind: 'text', text: 'Bonjour' } }, { rang: 2, canal: 'whatsapp' }],
    };
    await lancerCampagne(rcs, deps({
      recipients, canaux: { rcs: { sender: { async sendTo() { return { messageId: 'rcs-1' }; } } }, whatsapp: { phoneNumberId: 'pn1' } },
    }));
    expect(recipients.results.get('r1')).toEqual({ status: 'failed', error: 'Rien n’est parti : le scénario de son étage 2 a été supprimé, et l’étage n’a pas de modèle à envoyer à sa place.' });
  });

  /**
   * 🔴 LE REFUS D'UNE OUVERTURE CHANGÉE EST DÉFINITIF (relecture de la 9d) : écrit comme tout départ manqué, une campagne à
   * chaîne de repli le basculait vers son étage suivant au balayage, et le repli partait au contact que la décision dit ne
   * rien recevoir. Le moteur le marque du code interne que `decider` arrête, et les contacts suivants sont jugés chacun.
   */
  it('🔴 une ouverture changée : le contact en échec avec sa raison et le code du refus définitif, le suivant jugé à son tour', async () => {
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622')]);
    const report = await lancerCampagne({ ...campaign, workflowId: 'wf1' }, deps({
      recipients,
      startWorkflow: async (_t, _w, waId) => {
        if (waId === '33611') throw new OuvertureChangee('la campagne est figée sur le modèle « relance » (fr), et le scénario ouvre maintenant par le modèle « promo » (fr)');
        return true;
      },
    }));
    expect(report).toMatchObject({ sent: 1, failed: 1 });
    expect(recipients.results.get('r1')).toEqual({
      status: 'failed', errorCode: CODE_REFUS_DEFINITIF,
      error: 'Scénario non démarré : le scénario a été republié avec un autre modèle d’ouverture depuis la création de la campagne : la '
        + 'campagne est figée sur le modèle « relance » (fr), et le scénario ouvre maintenant par le modèle « promo » (fr). Rien n’est parti à ce contact.',
    });
    expect(recipients.results.get('r2')).toMatchObject({ status: 'sent' });
  });

  /**
   * Un run de workflow qui NE DÉMARRE PAS ne doit JAMAIS être compté comme envoyé (revue Lot D).
   *
   * Le trou : `startWorkflow` renvoyait void, donc le moteur posait un messageId synthétique et marquait `sent`
   * quoi qu'il arrive. Une campagne pouvait afficher « 500 envoyés, 0 échec » alors que 0 message était parti
   * (fil repris par un opérateur, scénario supprimé, ou devenu non lançable après édition).
   */
  it('campagne WORKFLOW : un run NON démarré (false) -> destinataire `failed` avec raison, jamais `sent`', async () => {
    const wf: Campaign = { ...campaign, workflowId: 'wf1' };
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622')]);
    const report = await lancerCampagne(wf, deps({
      recipients,
      // r1 ne démarre pas (ex. fil repris par un opérateur), r2 démarre normalement.
      startWorkflow: async (_t, _w, waId) => waId !== '33611',
    }));
    expect(report).toMatchObject({ sent: 1, failed: 1 });
    expect(recipients.results.get('r1')).toMatchObject({ status: 'failed' });
    expect(recipients.results.get('r1')?.error).toMatch(/non lançable/);
    expect(recipients.results.get('r2')).toMatchObject({ status: 'sent' });
  });

  /**
   * Refus décidé À L'INTÉRIEUR du scénario (visuel de carte non préparable, variable sans valeur, template
   * introuvable chez Meta). La raison doit atterrir SUR le destinataire : sinon elle n'existe que dans les
   * logs du worker et l'écran affiche « envoyé » alors que rien n'est parti (vécu 3 fois le 2026-08-15).
   */
  it('campagne WORKFLOW : la RAISON du refus atterrit sur le destinataire, pas seulement dans les logs', async () => {
    const wf: Campaign = { ...campaign, workflowId: 'wf1' };
    const recipients = new FakeRecipients([rec('r1', '+33611')]);
    const report = await lancerCampagne(wf, deps({
      recipients,
      startWorkflow: async () => 'template « promo » : l’image de la carte 2 n’a pas pu être préparée pour l’envoi',
    }));
    expect(report).toMatchObject({ sent: 0, failed: 1 });
    expect(recipients.results.get('r1')?.error).toContain('carte 2');
  });

  it('campagne NODE : un run NON démarré (false) -> `failed`, jamais `sent`', async () => {
    const node: Campaign = { ...campaign, workflowId: 'wf1', startNodeId: 'n5', templateName: '' };
    const recipients = new FakeRecipients([rec('r1', '+33611')]);
    const report = await lancerCampagne(node, deps({
      recipients,
      startWorkflowFromNode: async () => false, // bloc de départ disparu entre la création et l'exécution
    }));
    expect(report).toMatchObject({ sent: 0, failed: 1 });
    expect(recipients.results.get('r1')).toMatchObject({ status: 'failed' });
  });

  it('un câblage qui renvoie void reste traité comme un démarrage réussi (rétro-compatibilité)', async () => {
    const wf: Campaign = { ...campaign, workflowId: 'wf1' };
    const recipients = new FakeRecipients([rec('r1', '+33611')]);
    const report = await lancerCampagne(wf, deps({
      recipients,
      startWorkflow: async () => { /* void : ne sait pas dire s'il a démarré */ },
    }));
    expect(report).toMatchObject({ sent: 1, failed: 0 });
  });

  // Aiguillage des 3 formes de campagne (cible node de /v1/sends, D-1).
  it('campagne NODE (workflowId + startNodeId) : passe par startWorkflowFromNode, PAS par startWorkflow', async () => {
    const fromNode: string[] = [];
    const classic: string[] = [];
    const sender = new FakeSender();
    const node: Campaign = { ...campaign, workflowId: 'wf1', startNodeId: 'n5', templateName: '' };
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', 'BSUID_xyz')]);
    const report = await lancerCampagne(node, deps({
      recipients, sender,
      startWorkflow: async (_t, wf, waId) => { classic.push(`${wf}:${waId}`); },
      startWorkflowFromNode: async (_t, wf, nodeId, waId, cid) => { fromNode.push(`${wf}:${nodeId}:${waId}:${cid}`); },
    }));
    expect(report).toMatchObject({ sent: 2, failed: 0 });
    expect(classic).toEqual([]); // l'entrée du scénario n'est JAMAIS rejouée
    expect(fromNode).toEqual(['wf1:n5:33611:ct-r1', 'wf1:n5:BSUID_xyz:ct-r2']); // waId = chiffres nus, BSUID intact
    expect(sender.calls).toEqual([]); // aucun envoi de template en direct
  });

  it('campagne WORKFLOW SEUL (startNodeId null) : comportement INCHANGÉ (startWorkflow)', async () => {
    const fromNode: string[] = [];
    const classic: string[] = [];
    const wf: Campaign = { ...campaign, workflowId: 'wf1' };
    const recipients = new FakeRecipients([rec('r1', '+33611')]);
    await lancerCampagne(wf, deps({
      recipients,
      startWorkflow: async (_t, w, waId) => { classic.push(`${w}:${waId}`); },
      startWorkflowFromNode: async () => { fromNode.push('NE DEVRAIT PAS ÊTRE APPELÉ'); },
    }));
    expect(classic).toEqual(['wf1:33611']);
    expect(fromNode).toEqual([]);
  });

  it('campagne TEMPLATE (ni workflow ni node) : comportement INCHANGÉ (envoi direct)', async () => {
    const sender = new FakeSender();
    const recipients = new FakeRecipients([rec('r1', '+33611')]);
    await lancerCampagne(campaign, deps({
      recipients, sender,
      startWorkflow: async () => { throw new Error('ne doit pas être appelé'); },
      startWorkflowFromNode: async () => { throw new Error('ne doit pas être appelé'); },
    }));
    expect(sender.calls).toHaveLength(1);
  });

  it('campagne NODE sans startWorkflowFromNode câblé -> destinataire failed (jamais d’envoi silencieux)', async () => {
    const node: Campaign = { ...campaign, workflowId: 'wf1', startNodeId: 'n5', templateName: '' };
    const recipients = new FakeRecipients([rec('r1', '+33611')]);
    const report = await lancerCampagne(node, deps({ recipients }));
    expect(report).toMatchObject({ sent: 0, failed: 1 });
  });

  it('claim échoue (run concurrent) : le destinataire est sauté, aucun envoi', async () => {
    const sender = new FakeSender();
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622')]);
    recipients.claimFails = new Set(['r1']); // r1 déjà pris par un autre run
    const report = await lancerCampagne(campaign, deps({ recipients, sender }));
    expect(sender.calls).toEqual(['+33622']); // r1 jamais envoyé
    expect(report.sent).toBe(1);
  });

  it('utility : part par sendTemplate (message de service)', async () => {
    const sender = new FakeSender();
    const recipients = new FakeRecipients([rec('r1', '+33611')]);
    const util: Campaign = { ...campaign, category: 'utility' };
    const report = await lancerCampagne(util, deps({ recipients, sender }));
    expect(report).toMatchObject({ sent: 1, skipped: 0 });
    expect(sender.templateCalls).toEqual(['+33611']);
  });

  it('idempotent : un recipient déjà sent est sauté', async () => {
    const sender = new FakeSender();
    const recipients = new FakeRecipients([rec('r1', '+33611', 'sent'), rec('r2', '+33622')]);
    const report = await lancerCampagne(campaign, deps({ recipients, sender }));
    expect(report.sent).toBe(1);
    expect(sender.calls).toEqual(['+33622']);
  });

  it('quality RED : pause immédiate, aucun envoi, statut paused', async () => {
    const sender = new FakeSender();
    const campaigns = new FakeCampaigns();
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622')]);
    const report = await lancerCampagne(campaign, deps({ recipients, sender, campaigns, quality: new FakeQuality('RED') }));
    expect(report.paused).toBe(true);
    expect(report.reason).toMatch(/RED/);
    expect(sender.calls).toEqual([]);
    expect(campaigns.statuses).toEqual(['running', 'paused']);
  });

  it('échec Meta sur un destinataire -> failed + report exact', async () => {
    const sender = new FakeSender();
    sender.failFor = new Set(['+33611']);
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622')]);
    const report = await lancerCampagne(campaign, deps({ recipients, sender }));
    expect(report).toMatchObject({ sent: 1, failed: 1 });
    // Le code Meta (131049) est isolé et transmis à markResult -> alimente le breakdown d'erreurs.
    expect(recipients.results.get('r1')).toMatchObject({ status: 'failed', errorCode: 131049 });
    expect(recipients.results.get('r2')).toMatchObject({ status: 'sent' });
  });

  it('campagne WORKFLOW : démarre le workflow par destinataire (pas d\'envoi template direct), marque sent', async () => {
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622')]);
    const sender = new FakeSender();
    const started: string[] = [];
    const wfCampaign = { ...campaign, workflowId: 'wf1', templateName: '' };
    const report = await lancerCampagne(wfCampaign, deps({
      recipients, sender,
      startWorkflow: async (_t, wf, waId, cid) => { started.push(`${wf}:${waId}:${cid}`); },
    }));
    expect(report).toMatchObject({ sent: 2, failed: 0 });
    expect(sender.calls).toEqual([]); // aucun envoi de template en direct : c'est le workflow qui envoie
    expect(started).toEqual(['wf1:33611:ct-r1', 'wf1:33622:ct-r2']); // waId = chiffres, contactId transmis
    expect(recipients.results.get('r1')).toMatchObject({ status: 'sent' });
  });

  it('taux d échec au-delà du seuil -> pause moteur + arrêt des destinataires restants', async () => {
    // seuil bas : après 3 échecs (rate 100% > 30%, total 3 >= min 3), le gate coupe.
    const T: GuardrailThresholds = { maxFailureRate: 0.3, minSendsForFailureCheck: 3 };
    const sender = new FakeSender();
    sender.failFor = new Set(['+331', '+332', '+333']);
    const recipients = new FakeRecipients([
      rec('r1', '+331'), rec('r2', '+332'), rec('r3', '+333'),
      rec('r4', '+334'), rec('r5', '+335'),
    ]);
    const report = await lancerCampagne(campaign, deps({ recipients, sender, thresholds: T }));
    expect(report.paused).toBe(true);
    expect(report.reason).toMatch(/taux d'échec/);
    expect(report).toMatchObject({ sent: 0, failed: 3 });
    // r4/r5 jamais tentés (ni envoi, ni marquage) : la coupure arrête tout le reste.
    expect(sender.calls).toEqual([]);
    expect(recipients.results.has('r4')).toBe(false);
    expect(recipients.results.has('r5')).toBe(false);
  });

  it('utility -> route vers sendTemplate (pas sendMarketing)', async () => {
    const sender = new FakeSender();
    const util: Campaign = { ...campaign, category: 'utility' };
    const recipients = new FakeRecipients([rec('r1', '+33611')]);
    const report = await lancerCampagne(util, deps({ recipients, sender }));
    expect(report.sent).toBe(1);
    expect(sender.templateCalls).toEqual(['+33611']);
    expect(sender.marketingCalls).toEqual([]);
  });

  it('envoi OK mais persistance `sent` qui throw -> jamais marqué failed, quality gate non pollué', async () => {
    const sender = new FakeSender();
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622')]);
    recipients.throwSentFor = new Set(['r1']); // le message part, mais l'écriture DB casse
    // L'erreur de persistance remonte (erreur dure) : on NE compte PAS r1 comme échec.
    await expect(lancerCampagne(campaign, deps({ recipients, sender, categorieDuModele: MARKETING_CHEZ_META }))).rejects.toThrow(/db down/);
    expect(sender.marketingCalls).toContain('+33611'); // message réellement envoyé
    expect(recipients.results.get('r1')).toBeUndefined(); // ni 'sent' ni 'failed' persisté
  });
});

type OutboundCall = { tenantId: string; waId: string; msg: { body: string; messageId: string | null; type?: string; templateCategory?: string | null; templateName?: string | null; contenu?: unknown } };

describe('runCampaign — journal du sortant (recordOutbound)', () => {
  function capture(): { calls: OutboundCall[]; recordOutbound: NonNullable<DepsMoteurDeTest['inbox']>['recordOutboundByWaId'] } {
    const calls: OutboundCall[] = [];
    return { calls, recordOutbound: async (tenantId, waId, msg) => { calls.push({ tenantId, waId, msg }); } };
  }

  it('envoi template DIRECT réussi -> logue le sortant (wa_id chiffres nus, template, messageId réel)', async () => {
    const { calls, recordOutbound } = capture();
    const recipients = new FakeRecipients([rec('r1', '+33611')]);
    await lancerCampagne(campaign, deps({ recipients, inbox: { recordOutboundByWaId: recordOutbound } }));
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ tenantId: 't1', waId: '33611' }); // '+33611' -> chiffres nus (aligné avec l'inbound)
    expect(calls[0]!.msg).toMatchObject({ type: 'template', templateName: 'promo', templateCategory: 'marketing', messageId: 'm-+33611' });
    expect(calls[0]!.msg.body).toContain('promo');
  });

  it('🔴 le fil garde ce que chaque contact a lu, texte lu une fois par campagne (plan du 2026-12-24)', async () => {
    const { calls, recordOutbound } = capture();
    const lectures: string[] = [];
    const recipients = new FakeRecipients([rec('r1', '+33611'), { ...rec('r2', '+33622'), resolvedParams: ['Y'] }]);
    await lancerCampagne(campaign, deps({
      recipients, inbox: { recordOutboundByWaId: recordOutbound },
      affichageDuModele: async (_t, nom, langue) => { lectures.push(`${nom}/${langue}`); return { body: 'Bonjour {{1}}', footer: 'STOP' }; },
    }));
    expect(lectures).toEqual(['promo/fr']);
    expect(calls.map((c) => c.msg.contenu)).toEqual([{ texte: 'Bonjour X', pied: 'STOP' }, { texte: 'Bonjour Y', pied: 'STOP' }]);
    expect(calls[0]!.msg.body).toBe('Template « promo » (X)');
  });

  it('🔴 un texte illisible chez Meta n’arrête rien : l’envoi part, la ligne s’écrit sans lui', async () => {
    for (const affichageDuModele of [async () => { throw new Error('Meta injoignable'); }, async () => null]) {
      const { calls, recordOutbound } = capture();
      const report = await lancerCampagne(campaign, deps({ recipients: new FakeRecipients([rec('r1', '+33611')]), inbox: { recordOutboundByWaId: recordOutbound }, affichageDuModele }));
      expect(report.sent).toBe(1);
      expect(calls).toHaveLength(1);
      expect(calls[0]!.msg).not.toHaveProperty('contenu');
    }
  });

  it('campagne WORKFLOW -> NE logue PAS ici (le vrai template est loggé par le worker)', async () => {
    const { calls, recordOutbound } = capture();
    const wf: Campaign = { ...campaign, workflowId: 'wf1' };
    const recipients = new FakeRecipients([rec('r1', '+33611')]);
    await lancerCampagne(wf, deps({ recipients, inbox: { recordOutboundByWaId: recordOutbound }, startWorkflow: async () => {} }));
    expect(calls).toHaveLength(0);
  });

  it('envoi ÉCHOUÉ -> pas de log', async () => {
    const { calls, recordOutbound } = capture();
    const sender = new FakeSender();
    sender.failFor = new Set(['+33611']);
    const recipients = new FakeRecipients([rec('r1', '+33611')]);
    await lancerCampagne(campaign, deps({ recipients, sender, inbox: { recordOutboundByWaId: recordOutbound } }));
    expect(calls).toHaveLength(0);
  });

  it('log BEST-EFFORT : un recordOutbound qui throw ne casse pas l\'envoi (sent quand même)', async () => {
    const recipients = new FakeRecipients([rec('r1', '+33611')]);
    const report = await lancerCampagne(campaign, deps({ recipients, inbox: { recordOutboundByWaId: async () => { throw new Error('log down'); } } }));
    expect(report.sent).toBe(1);
    expect(recipients.results.get('r1')).toMatchObject({ status: 'sent' });
  });
});

describe('runCampaign — template CAROUSEL', () => {
  const cards = [{ mediaId: 'mid-a' }, { mediaId: 'mid-b' }];

  it('joint le composant carousel à l envoi, et ne relit le template QU UNE FOIS par run', async () => {
    const sender = new CapturingSender();
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622')]);
    let reads = 0;
    const report = await lancerCampagne(campaign, deps({
      recipients, sender,
      getTemplateCarousel: async () => { reads += 1; return { cards }; },
    }));
    expect(report).toMatchObject({ sent: 2, failed: 0 });
    expect(reads).toBe(1); // JAMAIS un appel Meta par destinataire (une campagne à 5 000 contacts le paierait)
    expect(sender.specs).toHaveLength(2);
    for (const spec of sender.specs) {
      const carousel = (spec.components as Array<{ type: string; cards?: unknown[] }>).find((c) => c.type === 'carousel');
      expect(carousel?.cards).toHaveLength(2);
    }
  });

  it('carousel non envoyable -> chaque destinataire en ÉCHEC avec la vraie raison, AUCUN envoi', async () => {
    const sender = new CapturingSender();
    const recipients = new FakeRecipients([rec('r1', '+33611')]);
    const report = await lancerCampagne(campaign, deps({
      recipients, sender,
      getTemplateCarousel: async () => ({ cards: [{ body: 'carte sans image' }] }),
    }));
    expect(report).toMatchObject({ sent: 0, failed: 1 });
    expect(sender.specs).toHaveLength(0); // rien n'est parti
    const res = recipients.results.get('r1');
    expect(res?.status).toBe('failed');
    expect(res?.error).toContain('Carousel non envoyable');
    expect(res?.error).toContain('carte 1');
  });

  it('carousel non envoyable ET un STOP relu à la réclamation : ce destinataire est ÉCARTÉ, pas mis en échec', async () => {
    const sender = new CapturingSender();
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622')]);
    recipients.ecartFor.set('r2', 'desabonne');
    const report = await lancerCampagne(campaign, deps({
      recipients, sender,
      getTemplateCarousel: async () => ({ cards: [{ body: 'carte sans image' }] }),
    }));
    expect(sender.specs).toHaveLength(0);
    expect(report).toMatchObject({ sent: 0, failed: 1, skipped: 1 });
    expect(recipients.results.get('r1')?.status).toBe('failed');
    expect(recipients.results.get('r2')).toEqual({ status: 'skipped', error: MOTIF_ECART_A_L_ENVOI.desabonne });
  });

  it('carousel refusé sur 25 destinataires -> AUCUNE pause (le quality gate ne voit pas 100 % d échecs)', async () => {
    // Piège : passer par la boucle d envoi ferait compter 20 échecs, puis le quality gate mettrait la campagne
    // en pause avec « taux d échec 100 % » et laisserait les 5 derniers en attente. Diagnostic trompeur.
    const sender = new CapturingSender();
    const list = Array.from({ length: 25 }, (_, i) => rec(`r${i}`, `+3361100${i}`));
    const recipients = new FakeRecipients(list);
    const campaigns = new FakeCampaigns();
    const report = await lancerCampagne(campaign, deps({
      recipients, sender, campaigns,
      getTemplateCarousel: async () => ({ cards: [{ body: 'carte sans image' }] }),
    }));
    expect(report).toMatchObject({ sent: 0, failed: 25, paused: false });
    expect(report.reason).toBeUndefined();
    expect(sender.specs).toHaveLength(0);
    expect(campaigns.statuses).toEqual(['running', 'completed']); // jamais 'paused'
    for (const r of list) expect(recipients.results.get(r.id)?.status).toBe('failed');
  });

  it('lecture du template en erreur -> la campagne part quand même (template sans carousel non affecté)', async () => {
    const sender = new CapturingSender();
    const recipients = new FakeRecipients([rec('r1', '+33611')]);
    const report = await lancerCampagne(campaign, deps({
      recipients, sender,
      getTemplateCarousel: async () => { throw new Error('réseau'); },
    }));
    expect(report).toMatchObject({ sent: 1, failed: 0 });
    expect(sender.specs[0]!.components).toEqual([{ type: 'body', parameters: [{ type: 'text', text: 'X' }] }]);
  });

  it('campagne SCÉNARIO : aucune lecture de template (c est le scénario qui envoie)', async () => {
    let reads = 0;
    const wf: Campaign = { ...campaign, workflowId: 'wf1' };
    const recipients = new FakeRecipients([rec('r1', '+33611')]);
    await lancerCampagne(wf, deps({
      recipients,
      startWorkflow: async () => true,
      getTemplateCarousel: async () => { reads += 1; return null; },
    }));
    expect(reads).toBe(0);
  });
});

/**
 * En-tête média : un template dont Meta a approuvé un en-tête IMAGE/VIDEO/DOCUMENT exige ce média à CHAQUE
 * envoi. Le 2026-08-17, la campagne « Test Napo » est partie sans, et Meta a refusé 2 destinataires sur 2
 * en 132012. Ces cas verrouillent le refus AVANT la boucle, et le média réellement joint quand il est prêt.
 */
describe('runCampaign : en-tête média du template', () => {
  it('media id prêt -> un composant header avec l’ID, lu UNE seule fois pour tous les destinataires', async () => {
    const sender = new CapturingSender();
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622')]);
    let reads = 0;
    const report = await lancerCampagne(campaign, deps({
      recipients, sender,
      getTemplateHeaderMedia: async () => { reads += 1; return { headerFormat: 'IMAGE' as const, mediaId: 'MID-1' }; },
    }));
    expect(report).toMatchObject({ sent: 2, failed: 0 });
    expect(reads).toBe(1); // le visuel est identique pour tous : jamais un re-téléversement par destinataire
    for (const spec of sender.specs) {
      expect(spec.components).toContainEqual({ type: 'header', parameters: [{ type: 'image', image: { id: 'MID-1' } }] });
    }
  });

  it('🔴 média non préparé -> AUCUN envoi, chaque destinataire en échec avec la raison lisible', async () => {
    const sender = new CapturingSender();
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622')]);
    const report = await lancerCampagne(campaign, deps({
      recipients, sender,
      getTemplateHeaderMedia: async () => ({ headerFormat: 'IMAGE' as const, mediaId: null }),
    }));
    expect(report).toMatchObject({ sent: 0, failed: 2 });
    expect(sender.specs).toHaveLength(0); // rien n'est parti : plus de 132012 collectionnés un par un
    const res = recipients.results.get('r1');
    expect(res?.status).toBe('failed');
    expect(res?.error).toContain('Template non envoyable');
    expect(res?.error).toContain('image');
  });

  it('refus sur 25 destinataires -> AUCUNE pause (le quality gate ne voit pas 100 % d’échecs)', async () => {
    const sender = new CapturingSender();
    const list = Array.from({ length: 25 }, (_, i) => rec(`r${i}`, `+3361100${i}`));
    const recipients = new FakeRecipients(list);
    const campaigns = new FakeCampaigns();
    const report = await lancerCampagne(campaign, deps({
      recipients, sender, campaigns,
      getTemplateHeaderMedia: async () => ({ headerFormat: 'IMAGE' as const, mediaId: null }),
    }));
    expect(report).toMatchObject({ sent: 0, failed: 25, paused: false });
    expect(campaigns.statuses).toEqual(['running', 'completed']); // jamais 'paused'
  });

  it('template SANS en-tête média -> envoi inchangé, aucun composant header ajouté', async () => {
    const sender = new CapturingSender();
    const recipients = new FakeRecipients([rec('r1', '+33611')]);
    const report = await lancerCampagne(campaign, deps({ recipients, sender, getTemplateHeaderMedia: async () => null }));
    expect(report).toMatchObject({ sent: 1, failed: 0 });
    expect(sender.specs[0]!.components).toEqual([{ type: 'body', parameters: [{ type: 'text', text: 'X' }] }]);
  });

  it('lecture en erreur -> la campagne part quand même (un template sans visuel ne doit pas être bloqué)', async () => {
    const sender = new CapturingSender();
    const recipients = new FakeRecipients([rec('r1', '+33611')]);
    const report = await lancerCampagne(campaign, deps({
      recipients, sender,
      getTemplateHeaderMedia: async () => { throw new Error('réseau'); },
    }));
    expect(report).toMatchObject({ sent: 1, failed: 0 });
  });

  it('campagne SCÉNARIO ou template à carousel -> aucune lecture d’en-tête (elle n’a pas de sens)', async () => {
    let reads = 0;
    const lecture = async () => { reads += 1; return { headerFormat: 'IMAGE' as const, mediaId: 'M' }; };
    await lancerCampagne({ ...campaign, workflowId: 'wf1' }, deps({
      recipients: new FakeRecipients([rec('r1', '+33611')]),
      startWorkflow: async () => true,
      getTemplateHeaderMedia: lecture,
    }));
    expect(reads).toBe(0);
    // Un carousel porte ses visuels PAR CARTE : lire un en-tête top-level en plus enverrait un composant de trop.
    await lancerCampagne(campaign, deps({
      recipients: new FakeRecipients([rec('r2', '+33622')]),
      sender: new CapturingSender(),
      getTemplateCarousel: async () => ({ cards: [{ mediaId: 'C1' }] }),
      getTemplateHeaderMedia: lecture,
    }));
    expect(reads).toBe(0);
  });
});

/**
 * LE PDF PROPRE À UN DESTINATAIRE (plan `docs/superpowers/plans/2026-12-18-pdf-par-destinataire-api.md`, lot B). Un envoi
 * de l'API publique pose sur son destinataire le code `doc_…` du PDF recopié pendant l'appel (`documentCode`).
 * 🔴 L'INVARIANT : le fichier du modèle (`EXEMPLE`, un bon de réservation témoin) ne part JAMAIS à la place du document
 * d'un destinataire, ni d'un modèle marqué « document par destinataire » (que le worker rend avec `mediaId: null`).
 */
describe('runCampaign : le document propre au destinataire', () => {
  const avecDoc = (id: string, to: string, code = `doc_${id}`): Recipient => ({ ...rec(id, to), documentCode: code });
  const EN_TETE_DOC = (id: string, nom: string) => ({ type: 'header', parameters: [{ type: 'document', document: { id, filename: nom } }] });
  /** Le worker pour un modèle marqué : l'en-tête est un DOCUMENT, et le fichier du modèle n'est jamais préparé. */
  const MARQUE = async () => ({ headerFormat: 'DOCUMENT' as const, mediaId: null });
  /** Un modèle à en-tête Document NON marqué : son fichier est préparé une fois par run. */
  const NON_MARQUE = async () => ({ headerFormat: 'DOCUMENT' as const, mediaId: 'EXEMPLE' });

  function preparateur(connus: Record<string, { mediaId: string; nom: string }>) {
    const appels: Array<[string, string, string]> = [];
    return {
      appels,
      preparerDocumentDuContact: async (tenant: string, waId: string, code: string) => { appels.push([tenant, waId, code]); return connus[`${waId}/${code}`] ?? null; },
    };
  }

  it('🔴 CE document part, déposé pour CE numéro, sous son nom ; le modèle marqué n’arrête pas un destinataire qui le porte', async () => {
    const sender = new CapturingSender();
    const recipients = new FakeRecipients([avecDoc('r1', '+33611'), avecDoc('r2', '+33622')]);
    const p = preparateur({ '33611/doc_r1': { mediaId: 'MID-R1', nom: 'Bon 4812.pdf' }, '33622/doc_r2': { mediaId: 'MID-R2', nom: 'Bon 4813.pdf' } });
    const report = await lancerCampagne(campaign, deps({ recipients, sender, getTemplateHeaderMedia: MARQUE, preparerDocumentDuContact: p.preparerDocumentDuContact }));
    expect(report).toMatchObject({ sent: 2, failed: 0 });
    // Le wa_id est le numéro en chiffres nus (`waIdOfTarget`), celui sous lequel l'appel de l'API a rangé le document.
    expect(p.appels).toEqual([['t1', '33611', 'doc_r1'], ['t1', '33622', 'doc_r2']]);
    expect(sender.specs[0]!.components).toContainEqual(EN_TETE_DOC('MID-R1', 'Bon 4812.pdf'));
    expect(sender.specs[1]!.components).toContainEqual(EN_TETE_DOC('MID-R2', 'Bon 4813.pdf'));
  });

  it('🔴 modèle marqué : le destinataire SANS document est refusé avant la boucle, celui qui porte le sien part, et le fichier du modèle ne part à personne', async () => {
    const sender = new CapturingSender();
    const recipients = new FakeRecipients([rec('sans', '+33611'), avecDoc('avec', '+33622')]);
    const p = preparateur({ '33622/doc_avec': { mediaId: 'MID-AVEC', nom: 'Bon.pdf' } });
    const report = await lancerCampagne(campaign, deps({ recipients, sender, getTemplateHeaderMedia: MARQUE, preparerDocumentDuContact: p.preparerDocumentDuContact }));
    expect(report).toMatchObject({ sent: 1, failed: 1, paused: false });
    expect(recipients.results.get('sans')).toMatchObject({ status: 'failed', error: expect.stringContaining('Template non envoyable') });
    expect(recipients.results.get('avec')?.status).toBe('sent');
    expect(sender.specs).toHaveLength(1);
    expect(sender.specs[0]!.components).toContainEqual(EN_TETE_DOC('MID-AVEC', 'Bon.pdf'));
  });

  it('🔴 un run d’un modèle marqué sans AUCUN document reste refusé entier (la campagne de la console)', async () => {
    const sender = new CapturingSender();
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622')]);
    const p = preparateur({});
    const report = await lancerCampagne(campaign, deps({ recipients, sender, getTemplateHeaderMedia: MARQUE, preparerDocumentDuContact: p.preparerDocumentDuContact }));
    expect(report).toMatchObject({ sent: 0, failed: 2 });
    expect(sender.specs).toHaveLength(0);
    expect(p.appels).toHaveLength(0);
  });

  it('🔴 document introuvable, effacé, d’un autre numéro ou d’un autre espace : le destinataire échoue avec sa raison, RIEN ne part, jamais le fichier du modèle', async () => {
    const sender = new CapturingSender();
    // `doc_autre` existe, mais pour le 33699 : la lecture bornée à (espace, numéro) du préparateur le rend introuvable ici.
    const recipients = new FakeRecipients([avecDoc('efface', '+33611'), avecDoc('voisin', '+33622', 'doc_autre'), avecDoc('ok', '+33633')]);
    const p = preparateur({ '33699/doc_autre': { mediaId: 'MID-AUTRE', nom: 'Autre.pdf' }, '33633/doc_ok': { mediaId: 'MID-OK', nom: 'Ok.pdf' } });
    // Le modèle n'est PAS marqué : son fichier d'exemple est prêt. Il ne doit pas servir de repli.
    const report = await lancerCampagne(campaign, deps({ recipients, sender, getTemplateHeaderMedia: NON_MARQUE, preparerDocumentDuContact: p.preparerDocumentDuContact }));
    expect(report).toMatchObject({ sent: 1, failed: 2, paused: false });
    for (const id of ['efface', 'voisin']) expect(recipients.results.get(id)).toEqual({ status: 'failed', error: RAISON_DOCUMENT_ABSENT });
    expect(sender.specs).toHaveLength(1);
    expect(JSON.stringify(sender.specs)).not.toContain('EXEMPLE');
    expect(JSON.stringify(sender.specs)).not.toContain('MID-AUTRE');
    expect(sender.specs[0]!.components).toContainEqual(EN_TETE_DOC('MID-OK', 'Ok.pdf'));
  });

  it('🔴 la capacité absente (câblage oublié, DRY_RUN) : un destinataire qui porte un document échoue, il ne part pas avec le fichier du modèle', async () => {
    const sender = new CapturingSender();
    const recipients = new FakeRecipients([avecDoc('r1', '+33611'), rec('r2', '+33622')]);
    const report = await lancerCampagne(campaign, deps({ recipients, sender, getTemplateHeaderMedia: NON_MARQUE }));
    expect(report).toMatchObject({ sent: 1, failed: 1 });
    expect(recipients.results.get('r1')).toEqual({ status: 'failed', error: RAISON_DOCUMENT_ABSENT });
    // Le destinataire sans document d'un modèle NON marqué reçoit le fichier du modèle, comme avant.
    expect(sender.specs).toHaveLength(1);
    expect(sender.specs[0]!.components).toContainEqual({ type: 'header', parameters: [{ type: 'document', document: { id: 'EXEMPLE' } }] });
  });

  it('un renvoi (le même destinataire remis en attente) repart avec SON document ; effacé entre-temps, il échoue avec sa raison', async () => {
    const sender = new CapturingSender();
    const connus: Record<string, { mediaId: string; nom: string }> = { '33611/doc_r1': { mediaId: 'MID-1', nom: 'Bon.pdf' } };
    const p = preparateur(connus);
    const cablage = { sender, getTemplateHeaderMedia: MARQUE, preparerDocumentDuContact: p.preparerDocumentDuContact };
    // Le premier envoi, puis le renvoi : la ligne relue porte toujours son `document_code` (`listPending`).
    await lancerCampagne(campaign, deps({ recipients: new FakeRecipients([avecDoc('r1', '+33611')]), ...cablage }));
    const renvoi = new FakeRecipients([avecDoc('r1', '+33611')]);
    expect(await lancerCampagne(campaign, deps({ recipients: renvoi, ...cablage }))).toMatchObject({ sent: 1, failed: 0 });
    expect(p.appels).toEqual([['t1', '33611', 'doc_r1'], ['t1', '33611', 'doc_r1']]);
    expect(sender.specs).toHaveLength(2);
    for (const spec of sender.specs) expect(spec.components).toContainEqual(EN_TETE_DOC('MID-1', 'Bon.pdf'));
    // Au-delà de 30 jours, le balayage a effacé le document : le renvoi ne retombe sur rien.
    delete connus['33611/doc_r1'];
    const tardif = new FakeRecipients([avecDoc('r1', '+33611')]);
    expect(await lancerCampagne(campaign, deps({ recipients: tardif, ...cablage }))).toMatchObject({ sent: 0, failed: 1 });
    expect(tardif.results.get('r1')).toEqual({ status: 'failed', error: RAISON_DOCUMENT_ABSENT });
    expect(sender.specs).toHaveLength(2);
  });

  it('un `documentCode` nul ou vide (toute campagne de la console) ne change rien : l’en-tête du modèle, lu une fois', async () => {
    const sender = new CapturingSender();
    const recipients = new FakeRecipients([{ ...rec('r1', '+33611'), documentCode: null }, { ...rec('r2', '+33622'), documentCode: '' }]);
    const p = preparateur({});
    const report = await lancerCampagne(campaign, deps({ recipients, sender, getTemplateHeaderMedia: NON_MARQUE, preparerDocumentDuContact: p.preparerDocumentDuContact }));
    expect(report).toMatchObject({ sent: 2, failed: 0 });
    expect(p.appels).toHaveLength(0);
    for (const spec of sender.specs) expect(spec.components).toContainEqual({ type: 'header', parameters: [{ type: 'document', document: { id: 'EXEMPLE' } }] });
  });
});

/**
 * Campagne AU FIL DE L'EAU : sa file vide ne veut PAS dire qu'elle est finie, elle attend son prochain
 * arrivant. La marquer `completed` la couperait de son webhook, puisque seules les campagnes `running` sont
 * alimentées, et plus aucun lead ne serait contacté sans que rien ne le signale.
 */
describe('runCampaign : campagne alimentée par un webhook', () => {
  const auFilDeLEau: Campaign = { ...campaign, webhookId: 'wh1' };

  it('🔴 reste RUNNING au lieu de passer completed, même après avoir tout envoyé', async () => {
    const campaigns = new FakeCampaigns();
    const report = await lancerCampagne(auFilDeLEau, deps({
      recipients: new FakeRecipients([rec('r1', '+33611')]),
      campaigns,
    }));
    expect(report.sent).toBe(1);
    expect(campaigns.statuses).toEqual(['running', 'running']);
    expect(campaigns.statuses).not.toContain('completed');
  });

  it('🔴 reste RUNNING aussi quand un run ne trouve aucun destinataire (le cas le plus fréquent)', async () => {
    const campaigns = new FakeCampaigns();
    await lancerCampagne(auFilDeLEau, deps({ recipients: new FakeRecipients([]), campaigns }));
    expect(campaigns.statuses).toEqual(['running', 'running']);
  });

  it("🔴 reste RUNNING même quand le template est injouable (l'adresse doit continuer d'alimenter)", async () => {
    const campaigns = new FakeCampaigns();
    const recipients = new FakeRecipients([rec('r1', '+33611')]);
    // Carousel non envoyable : le run écarte tout le monde AVANT la boucle, par un chemin de sortie distinct.
    await lancerCampagne(auFilDeLEau, deps({
      recipients,
      campaigns,
      getTemplateCarousel: async () => ({ cards: [] }),
    }));
    expect(recipients.results.get('r1')).toMatchObject({ status: 'failed' });
    expect(campaigns.statuses).toEqual(['running', 'running']);
  });

  it("contrôle : une campagne ORDINAIRE se termine toujours (la règle ne déborde pas)", async () => {
    const campaigns = new FakeCampaigns();
    await lancerCampagne(campaign, deps({ recipients: new FakeRecipients([rec('r1', '+33611')]), campaigns }));
    expect(campaigns.statuses).toEqual(['running', 'completed']);
  });

  it("le quality gate garde le dernier mot : une campagne au fil de l'eau se met bien en pause", async () => {
    const campaigns = new FakeCampaigns();
    const report = await lancerCampagne(auFilDeLEau, deps({
      recipients: new FakeRecipients([rec('r1', '+33611')]),
      campaigns,
      quality: new FakeQuality('RED'),
    }));
    expect(report.paused).toBe(true);
    expect(campaigns.statuses).toEqual(['running', 'paused']);
  });
});

/**
 * ARRÊT D'URGENCE (R13). Avant ce lot, écrire `paused` en base n'arrêtait rien : la boucle ne relisait jamais
 * le statut, donc une erreur de ciblage sur 5 000 destinataires partait jusqu'au bout.
 *
 * `FakeCampaigns` ne porte PAS `getStatus` : c'est voulu. Toute la suite ci-dessus s'exécute donc sans la
 * moindre relecture, ce qui vérifie au passage que la dépendance optionnelle absente laisse le comportement
 * historique intact.
 */
class FakeCampaignsRelisibles implements CampaignStore {
  readonly statuses: string[] = [];
  /** Statuts servis à la relecture, dans l'ordre. Le dernier vaut pour toutes les relectures suivantes. */
  constructor(private readonly file: Array<Campaign['status']>) {}
  readonly lues: Array<{ id: string; tenantId: string }> = [];
  async setStatus(_id: string, status: string): Promise<void> {
    this.statuses.push(status);
  }
  async getStatus(campaignId: string, tenantId: string): Promise<Campaign['status'] | null> {
    this.lues.push({ id: campaignId, tenantId });
    return this.file[Math.min(this.lues.length - 1, this.file.length - 1)] ?? null;
  }
}

describe('runCampaign : arrêt demandé pendant l’envoi', () => {
  it('🔴 la campagne passée en pause pendant le run S’ARRÊTE : les destinataires suivants ne sont ni claimés ni envoyés', async () => {
    const sender = new FakeSender();
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622'), rec('r3', '+33633')]);
    // running au 1er contrôle, paused ensuite. statusPollMs: 0 -> un contrôle par destinataire (horloge figée).
    const campaigns = new FakeCampaignsRelisibles(['running', 'paused']);
    const report = await lancerCampagne(campaign, deps({ recipients, sender, campaigns, statusPollMs: 0 }));
    expect(report).toMatchObject({ sent: 1, paused: true });
    expect(report.reason).toContain('pause');
    expect(sender.calls).toEqual(['+33611']);
    expect(recipients.claimed).toEqual(['r1']); // r2 et r3 restent `pending` -> « Reprendre » repart là
    // Le statut N'EST PAS réécrit en sortant : `paused` est la décision de l'opérateur, la réécrire l'écraserait
    // (et `completed` mentirait sur une campagne dont il reste des destinataires).
    expect(campaigns.statuses).toEqual(['running']);
    expect(campaigns.lues).toEqual([{ id: 'c1', tenantId: 't1' }, { id: 'c1', tenantId: 't1' }]);
  });

  it('contrôle en sens inverse : statut resté `running` -> la campagne va jusqu’au bout et se termine', async () => {
    const sender = new FakeSender();
    const campaigns = new FakeCampaignsRelisibles(['running']);
    const report = await lancerCampagne(campaign, deps({
      recipients: new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622')]),
      sender, campaigns, statusPollMs: 0,
    }));
    expect(report).toMatchObject({ sent: 2, paused: false });
    expect(sender.calls).toEqual(['+33611', '+33622']);
    expect(campaigns.statuses).toEqual(['running', 'completed']);
  });

  it('campagne DISPARUE en cours de route (relecture null) : le run continue, on n’invente pas un arrêt', async () => {
    const campaigns = new FakeCampaignsRelisibles([null as unknown as Campaign['status']]);
    const report = await lancerCampagne(campaign, deps({
      recipients: new FakeRecipients([rec('r1', '+33611')]),
      campaigns, statusPollMs: 0,
    }));
    expect(report).toMatchObject({ sent: 1, paused: false });
  });

  it('🔴 le contrôle est cadencé par le TEMPS, pas par destinataire : horloge figée -> aucune relecture', async () => {
    // Sans cadence, ce serait une requête par destinataire, soit 5 000 sur une grosse campagne. Avec une
    // cadence en NOMBRE de destinataires, une campagne à 1 msg/min mettrait des heures à voir la pause.
    const campaigns = new FakeCampaignsRelisibles(['paused']);
    const report = await lancerCampagne(campaign, deps({
      recipients: new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622'), rec('r3', '+33633')]),
      campaigns, // pas de statusPollMs -> défaut 5 s, et `deps()` fige l'horloge : le pas n'est jamais atteint
    }));
    expect(campaigns.lues).toEqual([]);
    expect(report.sent).toBe(3);
  });
});

/**
 * R4 : UN DÉPLOIEMENT NE DOIT PLUS GELER UNE CAMPAGNE.
 *
 * Le worker est tué en plein envoi à chaque `up -d` (SIGKILL vers 10 s, un run de deux heures n'a aucune
 * chance). Le moteur doit donc savoir sortir proprement, SANS toucher au statut : la campagne reste `running`
 * avec ses destinataires en attente, et le balayage de reprise la relance au redémarrage. La marquer `paused`
 * demanderait un geste humain pour repartir, alors que personne n'a rien décidé.
 */
describe('runCampaign : arrêt du service et bail du verrou', () => {
  it('🔴 arrêt demandé : le destinataire suivant n’est NI claimé NI envoyé, et le statut n’est pas réécrit', async () => {
    const sender = new FakeSender();
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622'), rec('r3', '+33633')]);
    const campaigns = new FakeCampaigns();
    let arret = false;
    const report = await lancerCampagne(campaign, deps({
      recipients, sender, campaigns,
      // On coupe APRÈS le premier envoi, comme un SIGTERM en plein run.
      arretDemande: () => { const v = arret; arret = true; return v; },
    }));
    expect(report).toMatchObject({ sent: 1, paused: true });
    expect(report.reason).toContain('arrêt du service');
    expect(sender.calls).toEqual(['+33611']);
    expect(recipients.claimed).toEqual(['r1']); // r2 et r3 restent `pending` pour la reprise
    // 🔴 `running` et RIEN d'autre : ni `completed` (il reste du monde), ni `paused` (personne n'a décidé).
    expect(campaigns.statuses).toEqual(['running']);
  });

  it('contrôle : sans arrêt demandé, le run va jusqu’au bout (la garde ne déborde pas)', async () => {
    const sender = new FakeSender();
    const report = await lancerCampagne(campaign, deps({
      recipients: new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622')]),
      sender, arretDemande: () => false,
    }));
    expect(report).toMatchObject({ sent: 2, paused: false });
  });

  it('🔴 le bail du verrou est RENOUVELÉ à la cadence de la relecture de statut', async () => {
    // Sans renouvellement, le bail devrait couvrir la durée entière du run (des heures) et un worker tué
    // bloquerait la reprise pendant tout ce temps : c'est exactement le gel que R4 supprime.
    let renouvellements = 0;
    const campaigns = new FakeCampaignsRelisibles(['running']);
    const report = await lancerCampagne(campaign, deps({
      recipients: new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622')]),
      campaigns, statusPollMs: 0,
      renouvelerVerrou: async () => { renouvellements += 1; return true; },
    }));
    expect(report.sent).toBe(2);
    expect(renouvellements).toBe(2);
  });

  it('🔴 bail PERDU : le run s’arrête, sinon deux runs enverraient en parallèle', async () => {
    const sender = new FakeSender();
    const campaigns = new FakeCampaignsRelisibles(['running']);
    const report = await lancerCampagne(campaign, deps({
      recipients: new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622')]),
      sender, campaigns, statusPollMs: 0,
      renouvelerVerrou: async () => false,
    }));
    expect(report).toMatchObject({ sent: 0, paused: true });
    expect(report.reason).toContain('verrou');
    expect(sender.calls).toEqual([]);
  });
});

/**
 * PLAFOND DU NUMÉRO (lot 1 du programme, 2026-08-31). `130429` et `131048` n'étaient dans aucune des deux
 * listes de `src/meta/errors.ts`, donc traités par le défaut « 4xx sans code connu = terminal ». Une limite
 * TEMPORAIRE brûlait donc l'audience restante d'une campagne, destinataire par destinataire, définitivement.
 */
describe('runCampaign : plafond du numéro chez Meta', () => {
  it('🔴 met la campagne en PAUSE et rend le destinataire à la file, au lieu de le brûler', async () => {
    const sender = new FakeSender();
    sender.plafondFor.add('+33622');
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622'), rec('r3', '+33633')]);
    const campaigns = new FakeCampaigns();
    const report = await lancerCampagne(campaign, deps({ recipients, sender, campaigns }));

    expect(report.paused).toBe(true);
    expect(report.reason).toContain('plafond Meta');
    expect(report.failed).toBe(0); // personne n'est en échec : le refus visait le NUMÉRO
    expect(recipients.results.get('r2')).toBeUndefined(); // r2 n'est ni sent, ni failed
    expect(recipients.relaches).toEqual(['r2']); // il est RENDU à la file
    expect(campaigns.statuses).toEqual(['running', 'paused']);
  });

  it('🔴 le reste de l’audience n’est PAS parcouru : le suivant échouerait pareil', async () => {
    const sender = new FakeSender();
    sender.plafondFor.add('+33622');
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622'), rec('r3', '+33633')]);
    await lancerCampagne(campaign, deps({ recipients, sender }));
    // r1 est parti, r2 a heurté le plafond, r3 n'a même pas été tenté.
    expect(sender.calls).toEqual(['+33611']);
    expect(recipients.claimed).toEqual(['r1', 'r2']);
  });

  it('131048 (plafond de qualité) met AUSSI en pause, mais SANS reprise automatique', async () => {
    // 🔴 La distinction du lot 0103. Les deux mettent la campagne en pause et ne perdent personne, mais la
    // QUALITÉ n'a pas d'instant de reprise : Meta juge le numéro, pas la cadence, et relancer sans rien
    // changer aggrave le problème et peut coûter le numéro. `reprise: null` est ce qui rend la campagne
    // invisible au balayage de reprise.
    const sender = new FakeSender();
    sender.codePlafond = 131048;
    sender.plafondFor.add('+33611');
    const recipients = new FakeRecipients([rec('r1', '+33611')]);
    const campaigns = new FakeCampaigns();
    const report = await lancerCampagne(campaign, deps({ recipients, sender, campaigns }));
    expect(report.paused).toBe(true);
    expect(recipients.relaches).toEqual(['r1']);
    expect(campaigns.statuses).toEqual(['running', 'paused']);
    expect(campaigns.pauses).toEqual([{ raison: 'qualite', reprise: null }]);
    expect(report.reason).toMatch(/n'est PAS automatique/);
  });

  it('🔴 130429 (plafond de DÉBIT) pose un instant de reprise : c’est lui qui fait repartir la campagne', async () => {
    // L'autre sens, et il compte autant : sans instant, le balayage ne verrait jamais cette campagne et la
    // reprise resterait le clic manuel que le texte affiché promettait déjà à tort.
    const sender = new FakeSender();
    sender.codePlafond = 130429;
    sender.plafondFor.add('+33611');
    const recipients = new FakeRecipients([rec('r1', '+33611')]);
    const campaigns = new FakeCampaigns();
    const report = await lancerCampagne(campaign, deps({ recipients, sender, campaigns }));
    expect(campaigns.pauses).toHaveLength(1);
    expect(campaigns.pauses[0]!.raison).toBe('debit');
    expect(campaigns.pauses[0]!.reprise).toBeInstanceOf(Date);
    expect(report.reason).toMatch(/Reprise automatique/);
  });

  it('⚠️ 131056 (plafond de la PAIRE) reste un échec de destinataire, PAS une pause', async () => {
    // Il dit « trop de messages entre ce numéro et CE contact ». Mettre la campagne en pause pour un seul
    // contact arrêterait 5 000 envois légitimes.
    const sender = new FakeSender();
    sender.codePlafond = 131056;
    sender.plafondFor.add('+33611');
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622')]);
    const campaigns = new FakeCampaigns();
    const report = await lancerCampagne(campaign, deps({ recipients, sender, campaigns }));
    expect(report.paused).toBe(false);
    expect(report.failed).toBe(1);
    expect(report.sent).toBe(1); // r2 est parti : la campagne a continué
    expect(recipients.relaches).toEqual([]);
    expect(campaigns.statuses).toEqual(['running', 'completed']);
  });

  it('une erreur ORDINAIRE reste un échec de destinataire (aucune régression)', async () => {
    const sender = new FakeSender();
    sender.failFor.add('+33611');
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622')]);
    const report = await lancerCampagne(campaign, deps({ recipients, sender }));
    expect(report).toMatchObject({ sent: 1, failed: 1, paused: false });
    expect(recipients.results.get('r1')).toMatchObject({ status: 'failed', errorCode: 131049 });
    expect(recipients.relaches).toEqual([]);
  });
});

/**
 * LOTS COURTS (lot 5 du programme, 2026-08-31).
 *
 * Sans découpage, un job traitait sa campagne jusqu'à épuisement : 5 000 destinataires à 30/min, c'est 2 h 47
 * pendant lesquelles la file `campaign-run` ne sert PERSONNE d'autre. Le run rend désormais la main sur une
 * DURÉE, et l'appelant le réenfile.
 */
describe('runCampaign : lots bornés par la durée', () => {
  /** Horloge qui avance de `pas` à chaque lecture : la durée est donc franchie après quelques appels. */
  const horloge = (pas: number) => {
    let t = 1_000_000_000;
    return () => { t += pas; return t; };
  };

  it('🔴 le run s’arrête sur sa durée, annonce qu’il RESTE du travail, et ne touche pas au statut', async () => {
    const sender = new FakeSender();
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622'), rec('r3', '+33633')]);
    const campaigns = new FakeCampaigns();
    // 10 s par lecture d'horloge, durée max 1 ms : la sortie tombe dès que du travail a été fait.
    const report = await lancerCampagne(campaign, deps({ recipients, sender, campaigns, dureeMaxMs: 1, now: horloge(10_000) }));

    expect(report.reste).toBe(true);
    expect(report.paused).toBe(false); // ce n'est PAS une pause : personne n'a rien décidé
    expect(report.sent).toBeGreaterThanOrEqual(1);
    expect(report.sent).toBeLessThan(3); // ...et tout n'est pas parti
    // La campagne reste `running` : pas de `completed`, pas de `paused`. C'est ce qui permet de la reprendre.
    expect(campaigns.statuses).toEqual(['running']);
  });

  it('🔴 la sortie n’est JAMAIS prise avant d’avoir traité quelqu’un (sinon la file tourne à vide)', async () => {
    // Un run qui sortirait AVANT d'avoir envoyé quoi que ce soit se réenfilerait sans fin, sans jamais
    // progresser : une file qui tourne à vide pour l'éternité. La garde est `traites > 0`.
    const sender = new FakeSender();
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622')]);
    const report = await lancerCampagne(campaign, deps({ recipients, sender, dureeMaxMs: 1, now: horloge(10_000) }));
    expect(report.sent).toBe(1); // le premier destinataire part TOUJOURS
    expect(report.reste).toBe(true); // et c'est seulement APRÈS que le lot rend la main
  });

  it('durée à 0 = découpage RETIRÉ (même sens que dans l’environnement), pas « couper tout de suite »', async () => {
    const sender = new FakeSender();
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622')]);
    const report = await lancerCampagne(campaign, deps({ recipients, sender, dureeMaxMs: 0, now: horloge(10_000) }));
    expect(report.sent).toBe(2);
    expect(report.reste).toBeUndefined();
  });

  it('sans durée injectée -> aucun découpage (comportement d’avant, e2e et fixtures)', async () => {
    const sender = new FakeSender();
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622'), rec('r3', '+33633')]);
    const campaigns = new FakeCampaigns();
    const report = await lancerCampagne(campaign, deps({ recipients, sender, campaigns, now: horloge(10_000) }));
    expect(report.sent).toBe(3);
    expect(report.reste).toBeUndefined();
    expect(campaigns.statuses).toEqual(['running', 'completed']);
  });

  it('durée NON atteinte -> la campagne va au bout et se termine', async () => {
    const sender = new FakeSender();
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622')]);
    const campaigns = new FakeCampaigns();
    const report = await lancerCampagne(campaign, deps({ recipients, sender, campaigns, dureeMaxMs: 10 * 60_000, now: horloge(1) }));
    expect(report.sent).toBe(2);
    expect(report.reste).toBeUndefined();
    expect(campaigns.statuses).toEqual(['running', 'completed']);
  });
});

/**
 * FIN DE CAMPAGNE ET DESTINATAIRE EN VOL (mesuré au banc de charge le 2026-09-01).
 *
 * 🔴 Ce que ce test protège est une perte SILENCIEUSE et DÉFINITIVE. Un `kill -9` du worker en plein envoi
 * laisse le destinataire en cours à l'état `sending`. Le run suivant ne le voit pas (`listPending` ne rend que
 * les `pending`), vide la file et marque la campagne `completed`. Dix minutes plus tard, `reclaimStale` le
 * remet en `pending`... sur une campagne TERMINÉE, que la reprise ne relance plus. Ce contact ne recevait
 * jamais son message, et les compteurs affichaient « 399 sur 400 » avec une campagne « terminée ».
 */
describe('moteur : ne pas clore une campagne avec un destinataire en vol', () => {
  function socle(sending: number) {
    const statuts: string[] = [];
    return {
      statuts,
      campaigns: {
        setStatus: async (_id: string, s: string) => { statuts.push(s); },
        getStatus: async () => 'running' as const,
      },
      recipients: {
        listPending: async () => [],
        claim: async () => true,
        relacher: async () => {},
        markResult: async () => {},
        countSending: async () => sending,
      },
    };
  }

  it('🔴 un destinataire encore RÉSERVÉ laisse la campagne en cours', async () => {
    const s = socle(1);
    await lancerCampagne(campaign, s as never);
    expect(s.statuts[s.statuts.length - 1]).toBe('running');
  });

  it('aucun destinataire réservé : la campagne se termine normalement', async () => {
    const s = socle(0);
    await lancerCampagne(campaign, s as never);
    expect(s.statuts[s.statuts.length - 1]).toBe('completed');
  });
});

/**
 * LA JOIGNABILITÉ WHATSAPP ÉCRITE PAR LE MOTEUR (migration 0133).
 *
 * 🔴 SANS CE CÂBLAGE, LE CHAMP N'EST QU'UNE LISTE NOIRE. Seul le balayage de relance sait écrire « non » :
 * personne n'écrirait jamais « oui », donc aucun écran ne pourrait annoncer une COUVERTURE, seulement une
 * exclusion. C'est la moitié manquante du champ, pas un agrément.
 */
describe('runCampaign : la joignabilité WhatsApp notée à l\'envoi', () => {
  type Note = [string, string, boolean];

  it('un envoi template DIRECT accepté note le contact joignable', async () => {
    const notes: Note[] = [];
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622')]);
    await lancerCampagne(campaign, deps({
      recipients,
      noterJoignabilite: async (t, c, j) => { notes.push([t, c, j]); },
    }));
    // Le CONTACT, pas le destinataire : la mémoire vit sur `contacts` et sert au-delà de cette campagne.
    expect(notes).toEqual([['t1', 'ct-r1', true], ['t1', 'ct-r2', true]]);
  });

  it('un envoi en ÉCHEC ne note rien : le moteur n\'écrit que ce qu\'il a mesuré', async () => {
    const notes: Note[] = [];
    const sender = new FakeSender();
    sender.failFor = new Set(['+33622']);
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622')]);
    await lancerCampagne(campaign, deps({
      recipients,
      sender,
      noterJoignabilite: async (t, c, j) => { notes.push([t, c, j]); },
    }));
    // 🔴 Et surtout PAS `[..., false]` sur l'échoué : un 131049 dit que Meta a plafonné le marketing, pas que
    // le numéro n'a pas WhatsApp. Le seul « non » légitime est celui du second échec 131026, ailleurs.
    expect(notes).toEqual([['t1', 'ct-r1', true]]);
  });

  it('une campagne de SCÉNARIO ne note rien : son messageId est synthétique, rien n\'est parti d\'ici', async () => {
    const notes: Note[] = [];
    const wf: Campaign = { ...campaign, workflowId: 'wf1' };
    const recipients = new FakeRecipients([rec('r1', '+33611')]);
    await lancerCampagne(wf, deps({
      recipients,
      startWorkflow: async () => true,
      noterJoignabilite: async (t, c, j) => { notes.push([t, c, j]); },
    }));
    expect(notes).toEqual([]);
  });

  it('une campagne RCS ne note rien : joignable en RCS ne dit RIEN de WhatsApp', async () => {
    const notes: Note[] = [];
    const recipients = new FakeRecipients([rec('r1', '+33611')]);
    await lancerCampagne(campaign, deps({
      recipients,
      channelSender: { sendTo: async () => ({ messageId: 'rcs-r1' }) },
      noterJoignabilite: async (t, c, j) => { notes.push([t, c, j]); },
    }));
    expect(notes).toEqual([]);
  });

  it('une note qui throw ne relabellise JAMAIS un message livré', async () => {
    const recipients = new FakeRecipients([rec('r1', '+33611')]);
    const report = await lancerCampagne(campaign, deps({
      recipients,
      noterJoignabilite: async () => { throw new Error('base down'); },
    }));
    // Best-effort, exactement comme le journal du fil : le pire coût est un verdict resté `inconnu`.
    expect(report).toMatchObject({ sent: 1, failed: 0 });
    expect(recipients.results.get('r1')).toMatchObject({ status: 'sent' });
  });
});

/**
 * LE JOURNAL DES TENTATIVES ÉCRIT PAR LE MOTEUR (migration 0134).
 *
 * 🔴 CE QUE CE BLOC PROTÈGE, ET QUE LE TEST D'INTÉGRATION NE PEUT PAS PROTÉGER AUSSI BIEN. Le journal est
 * au grain TENTATIVE : il doit s'écrire sur TOUS les chemins de résolution d'un destinataire, y compris les
 * trois qui n'envoient rien. Un chemin oublié ne produit aucune erreur, juste un canal qui semble n'avoir
 * jamais échoué, c'est-à-dire exactement le chiffre sur lequel on déciderait de le remplacer par un autre.
 * Ici les cinq chemins se provoquent à la demande, ce qu'une vraie base rend bien plus difficile.
 */
describe('runCampaign : le journal des tentatives', () => {
  /** Ce que le moteur a voulu journaliser, dans l'ordre. */
  const collecteur = (): { vues: TentativeEnvoi[]; noterEnvoi: DepsMoteurDeTest['noterEnvoi'] } => {
    const vues: TentativeEnvoi[] = [];
    return { vues, noterEnvoi: async (t) => { vues.push(t); } };
  };

  it('un envoi réussi journalise une tentative `sent`, au rang 1 et sur le canal de la campagne', async () => {
    const { vues, noterEnvoi } = collecteur();
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622')]);
    await lancerCampagne(campaign, deps({ recipients, noterEnvoi }));
    expect(vues).toEqual([
      { campaignId: 'c1', recipientId: 'r1', contactId: 'ct-r1', rang: 1, canal: 'whatsapp', statut: 'sent', messageId: 'm-+33611' },
      { campaignId: 'c1', recipientId: 'r2', contactId: 'ct-r2', rang: 1, canal: 'whatsapp', statut: 'sent', messageId: 'm-+33622' },
    ]);
  });

  it('🔴 un ÉCHEC d envoi est journalisé aussi, avec son code Meta', async () => {
    const { vues, noterEnvoi } = collecteur();
    const sender = new FakeSender();
    sender.failFor = new Set(['+33622']);
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622')]);
    await lancerCampagne(campaign, deps({ recipients, sender, noterEnvoi }));
    // Le succès ET l'échec : c'est le couple qui fait un funnel, une seule des deux moitiés ne dit rien.
    expect(vues.map((t) => t.statut)).toEqual(['sent', 'failed']);
    expect(vues[1]).toMatchObject({ recipientId: 'r2', statut: 'failed', errorCode: 131049 });
  });

  it('🔴 un destinataire ÉCARTÉ PAR LE CANAL est journalisé `saute`, jamais `failed`', async () => {
    const { vues, noterEnvoi } = collecteur();
    const rcs: Campaign = { ...campaign, channel: 'rcs' };
    const recipients = new FakeRecipients([rec('r1', '+33611')]);
    // Le sender de canal rend `{ skipped }` : rien n'est parti et rien n'a raté. C'est aujourd'hui le SEUL
    // producteur de `saute` du moteur, et la nuance décide d'un chiffre : compté en échec, ce canal
    // paraîtrait défaillant alors qu'il n'a rien tenté.
    await lancerCampagne(rcs, deps({
      recipients, noterEnvoi,
      channelSender: { sendTo: async () => ({ skipped: 'non joignable en RCS' }) },
    }));
    expect(vues).toHaveLength(1);
    expect(vues[0]).toMatchObject({ statut: 'saute', canal: 'rcs' });
  });

  it('🔴 un scénario qui ne DÉMARRE PAS est journalisé `failed` : rien n est parti', async () => {
    const { vues, noterEnvoi } = collecteur();
    const wf: Campaign = { ...campaign, workflowId: 'wf1' };
    const recipients = new FakeRecipients([rec('r1', '+33611')]);
    await lancerCampagne(wf, deps({ recipients, noterEnvoi, startWorkflow: async () => false }));
    expect(vues).toHaveLength(1);
    expect(vues[0]).toMatchObject({ statut: 'failed' });
  });

  it('🔴 le refus PRÉ-BOUCLE journalise TOUS les destinataires, alors qu aucun n a été tenté', async () => {
    const { vues, noterEnvoi } = collecteur();
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622')]);
    // Un carousel non envoyable arrête le run avant la boucle : les destinataires sont marqués `failed`
    // en bloc. Le journal doit dire la MÊME chose que `campaign_recipients`, sans quoi les deux tables
    // se contrediraient précisément le jour où l'on cherche pourquoi une campagne n'a rien envoyé.
    await lancerCampagne(campaign, deps({
      recipients, noterEnvoi,
      getTemplateCarousel: async () => ({ cards: [] }),
    }));
    expect(vues.map((t) => [t.recipientId, t.statut])).toEqual([['r1', 'failed'], ['r2', 'failed']]);
  });

  it('une campagne RCS journalise sur SON canal', async () => {
    const { vues, noterEnvoi } = collecteur();
    const rcs: Campaign = { ...campaign, channel: 'rcs' };
    const recipients = new FakeRecipients([rec('r1', '+33611')]);
    await lancerCampagne(rcs, deps({
      recipients, noterEnvoi,
      channelSender: { sendTo: async () => ({ messageId: 'rcs-r1' }) },
    }));
    expect(vues[0]).toMatchObject({ canal: 'rcs', statut: 'sent', messageId: 'rcs-r1' });
  });

  it('un journal qui throw ne relabellise JAMAIS un message livré', async () => {
    const recipients = new FakeRecipients([rec('r1', '+33611')]);
    const report = await lancerCampagne(campaign, deps({
      recipients,
      noterEnvoi: async () => { throw new Error('base down'); },
    }));
    // Best-effort, comme le journal du fil et la note de joignabilité : le pire coût est une ligne de
    // statistique manquante, jamais un run interrompu ni un envoi réussi requalifié en échec.
    expect(report).toMatchObject({ sent: 1, failed: 0 });
    expect(recipients.results.get('r1')).toMatchObject({ status: 'sent' });
  });

  it('sans câblage, le moteur n écrit rien : comportement d avant, intact', async () => {
    const recipients = new FakeRecipients([rec('r1', '+33611')]);
    const report = await lancerCampagne(campaign, deps({ recipients }));
    expect(report).toMatchObject({ sent: 1 });
  });
});

/**
 * L'ÉTAGE QUE LE MOTEUR SERT, ET CELUI QU'IL REFUSE (dette du lot 3, soldée le 2026-09-12).
 *
 * 🔴 CE QUE CES TESTS PROTÈGENT : la bascule écrit `etage_courant`, le moteur ne le lisait pas. Un
 * destinataire posé au rang 2 repartait donc avec le contenu du rang 1 sur le canal du rang 1, c'est-à-dire
 * le message qui venait d'échouer. Aucun test ne pouvait le voir : `listPending` ne rendait même pas la
 * colonne, donc le moteur n'avait pas de quoi se tromper, il avait de quoi ne rien savoir.
 *
 * ⚠️ ET CE QU'ILS PROTÈGENT DEPUIS LE LOT 6 : le refus a changé de NATURE sans disparaître. Il ne porte
 * plus sur le RANG (« ce run n'envoie que l'étage 1 ») mais sur le CANAL (« ce run ne sait pas envoyer
 * sur ce canal »), et les faux d'ici ne déclarent aucune table de canaux : leur run ne sert donc que le
 * canal de la campagne, ce qui reproduit exactement le comportement d'avant. Le cas où un second étage
 * PART vraiment vit dans `tests/campagne-envoi-multicanal.test.ts`, qui câble cette table.
 */
describe('runCampaign : l etage du destinataire', () => {
  const collecteurEtage = (): { vues: TentativeEnvoi[]; noterEnvoi: DepsMoteurDeTest['noterEnvoi'] } => {
    const vues: TentativeEnvoi[] = [];
    return { vues, noterEnvoi: async (t) => { vues.push(t); } };
  };
  const CHAINE: Etage[] = [
    { rang: 1, canal: 'whatsapp', templateName: 'promo', templateLanguage: 'fr' },
    { rang: 2, canal: 'rcs' },
  ];

  it('sans chaine, rien ne change : le rang 1 et le canal de la campagne', async () => {
    const { vues, noterEnvoi } = collecteurEtage();
    const sender = new FakeSender();
    const recipients = new FakeRecipients([rec('r1', '+33611')]);
    const report = await lancerCampagne(campaign, deps({ recipients, sender, noterEnvoi }));
    expect(report).toMatchObject({ sent: 1, failed: 0 });
    expect(sender.calls).toEqual(['+33611']);
    expect(vues[0]).toMatchObject({ rang: 1, canal: 'whatsapp', statut: 'sent' });
  });

  it('une chaine a UN seul etage envoie exactement comme avant', async () => {
    const sender = new FakeSender();
    const seul: Campaign = { ...campaign, chaine: [CHAINE[0]!] };
    const recipients = new FakeRecipients([{ ...rec('r1', '+33611'), etageCourant: 1 }]);
    const report = await lancerCampagne(seul, deps({ recipients, sender }));
    expect(report).toMatchObject({ sent: 1, failed: 0 });
    expect(sender.calls).toEqual(['+33611']);
  });

  it('🔴 un destinataire BASCULE au rang 2 n est PAS renvoye sur le canal du rang 1', async () => {
    const { vues, noterEnvoi } = collecteurEtage();
    const sender = new FakeSender();
    const avecRepli: Campaign = { ...campaign, chaine: CHAINE };
    const recipients = new FakeRecipients([{ ...rec('r1', '+33611'), etageCourant: 2 }]);
    const report = await lancerCampagne(avecRepli, deps({ recipients, sender, noterEnvoi }));

    // 🔴 LE CŒUR DE LA DETTE : aucun appel au sender. C'est ce qui distingue la bonne implémentation de
    // celle qui lit le rang pour le journaliser et envoie quand même.
    expect(sender.calls).toEqual([]);
    expect(report).toMatchObject({ sent: 0, failed: 1 });
    // Le refus est LISIBLE, pas un silence : c'est ce que verra le premier qui essaiera une chaîne.
    expect(recipients.results.get('r1')).toMatchObject({ status: 'failed' });
    expect(recipients.results.get('r1')!.error).toContain('étage 2');
    // Et la ligne de journal porte le VRAI rang et le VRAI canal : au rang 1 / whatsapp, l'analytique par
    // canal mettrait cet échec au crédit d'un canal qui n'a rien tenté.
    expect(vues[0]).toMatchObject({ rang: 2, canal: 'rcs', statut: 'failed' });
  });

  it('la presence d un repli ne bloque PAS le rang 1', async () => {
    const sender = new FakeSender();
    const avecRepli: Campaign = { ...campaign, chaine: CHAINE };
    const recipients = new FakeRecipients([{ ...rec('r1', '+33611'), etageCourant: 1 }]);
    const report = await lancerCampagne(avecRepli, deps({ recipients, sender }));
    expect(report).toMatchObject({ sent: 1, failed: 0 });
    expect(sender.calls).toEqual(['+33611']);
  });

  it('un faux sans etageCourant vaut le rang 1, jamais un refus', async () => {
    const sender = new FakeSender();
    const avecRepli: Campaign = { ...campaign, chaine: CHAINE };
    // `rec()` ne pose pas `etageCourant` : c'est le câblage de tous les tests d'avant ce lot, et le
    // traiter comme un rang inconnu les aurait tous rendus rouges.
    const recipients = new FakeRecipients([rec('r1', '+33611')]);
    const report = await lancerCampagne(avecRepli, deps({ recipients, sender }));
    expect(report).toMatchObject({ sent: 1, failed: 0 });
  });

  it('🔴 un etage RETIRE de la chaine refuse, il ne retombe pas sur le contenu de la campagne', async () => {
    const { vues, noterEnvoi } = collecteurEtage();
    const sender = new FakeSender();
    // La chaîne ne porte plus que le rang 1, le destinataire est resté au rang 2.
    const ampute: Campaign = { ...campaign, chaine: [CHAINE[0]!] };
    const recipients = new FakeRecipients([{ ...rec('r1', '+33611'), etageCourant: 2 }]);
    const report = await lancerCampagne(ampute, deps({ recipients, sender, noterEnvoi }));
    expect(sender.calls).toEqual([]);
    expect(report).toMatchObject({ sent: 0, failed: 1 });
    expect(recipients.results.get('r1')!.error).toContain('absent de la chaîne');
    expect(vues[0]).toMatchObject({ rang: 2, statut: 'failed' });
  });
});

/**
 * `etageServable` seule. Elle décide d'un envoi sur le chemin le plus chaud du produit : l'éprouver à
 * travers un run entier ne dirait pas ce qu'elle répond, seulement ce qui en sort.
 */
describe('etageServable', () => {
  it('chaine absente -> rang 1, canal de la campagne, aucun refus', () => {
    expect(etageServable({}, undefined)).toEqual({ rang: 1, canal: 'whatsapp', refus: null });
    expect(etageServable({ channel: 'rcs' }, undefined)).toEqual({ rang: 1, canal: 'rcs', refus: null });
  });

  it('chaine vide -> le comportement d avant, meme si le destinataire porte un rang 2', () => {
    // ⚠️ Une campagne d'avant 0134 non reprise n'a pas d'étage : lui refuser l'envoi arrêterait un parc
    // entier pour une colonne qu'on vient d'ajouter.
    expect(etageServable({ chaine: [] }, 2)).toEqual({ rang: 1, canal: 'whatsapp', refus: null });
  });

  it('🔴 une chaine DESORDONNEE ne change pas la reponse : c est le rang qui compte, pas la position', () => {
    const desordre: Etage[] = [{ rang: 2, canal: 'rcs' }, { rang: 1, canal: 'whatsapp' }];
    // Une implémentation qui lirait `chaine[0]` rendrait ici l'étage RCS pour un destinataire au rang 1,
    // donc refuserait un envoi parfaitement servable. La lecture SQL ne garantit aucun ordre.
    expect(etageServable({ chaine: desordre }, 1)).toEqual({ rang: 1, canal: 'whatsapp', refus: null });
  });

  it('🔴 une chaine TROUEE (rangs 1 et 3) refuse le rang 3 sans se tromper de canal', () => {
    const trouee: Etage[] = [{ rang: 1, canal: 'whatsapp' }, { rang: 3, canal: 'email' }];
    const v = etageServable({ chaine: trouee }, 3);
    // Le canal rendu est celui de l'ÉTAGE (email), pas celui de la campagne : c'est lui que le journal
    // écrira, et une implémentation qui recopierait `campaign.channel` le dirait « whatsapp ».
    expect(v).toMatchObject({ rang: 3, canal: 'email' });
    expect(v.refus).toContain('email');
    // Et le rang ABSENT de la chaîne est un refus distinct, pas un repli sur le rang 1.
    expect(etageServable({ chaine: trouee }, 2)).toMatchObject({ rang: 2, refus: expect.stringContaining('absent') });
  });
});

/**
 * 🔴 UN MODÈLE REFUSÉ PARCE QUE LE CONTACT N'A PAS PU QUITTER LA LISTE DE L'AGENT DE META (mode liste, 2026-09-29).
 * La fabrique Meta lève `RetraitDeLaListeRefuse` avant l'envoi (`src/meta/factory.ts`) : rien n'est parti. La campagne
 * le traite comme tout refus d'envoi rejouable qui ne vise PAS le numéro : ce destinataire en échec avec le motif, les
 * suivants continuent, et surtout AUCUNE pause (un plafond du numéro mettrait toute la campagne en pause pour le refus
 * d'un seul contact).
 */
describe('runCampaign : retrait de la liste de l’agent refusé avant le modèle', () => {
  class SenderListe implements MessageSender {
    readonly envoyes: string[] = [];
    constructor(private readonly refuses: Set<string>) {}
    async sendMarketing(p: MarketingParams): Promise<SendResult> { return this.sendTemplate(p.to ?? p.recipient ?? '', p.template); }
    async sendTemplate(to: string, _tpl: TemplateSpec): Promise<SendResult> {
      if (this.refuses.has(to)) throw new RetraitDeLaListeRefuse();
      this.envoyes.push(to);
      return { messageId: `m-${to}` };
    }
  }

  it('🔴 ce destinataire en échec avec le motif, les autres partent, et la campagne n’est PAS mise en pause', async () => {
    const sender = new SenderListe(new Set(['+33611']));
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622')]);
    const campaigns = new FakeCampaigns();
    const report = await lancerCampagne(campaign, deps({ recipients, sender, campaigns }));
    expect(report).toMatchObject({ sent: 1, failed: 1 });
    expect(report.paused).toBeFalsy();
    expect(campaigns.pauses).toEqual([]);
    expect(recipients.relaches).toEqual([]);
    expect(sender.envoyes).toEqual(['+33622']);
    const r1 = recipients.results.get('r1');
    expect(r1?.status).toBe('failed');
    expect(r1?.error).toContain('retrait de la liste de l’agent de Meta refusé');
    // Le motif s'inscrit sur le destinataire, que la purge RGPD ne réécrit pas : il ne porte pas le numéro.
    expect(r1?.error).not.toContain('33611');
  });
});

/**
 * LE PONT DU PARCOURS D'ÉVÉNEMENT DANS LE MOTEUR DE CAMPAGNE (menu « Scénario », lot 4, décision 28). Sans
 * `parcoursEvenement`, une campagne template envoie EXACTEMENT ce qu'elle envoyait. Avec : chaque réponse rapide part avec
 * son payload `btn:<i>` ; Meta a accepté -> la mesure « envoyé » du bloc D'ABORD, puis UNE demande de parcours ; un refus
 * ou une panne du pont laisse le destinataire `sent` avec la raison, et le run continue ; un échec d'envoi n'appelle rien.
 */
describe('runCampaign : le pont du parcours d’événement (lot 4)', () => {
  const PONT = {
    workflowId: 'wf-panier', noeudId: 'tpl', type: 'evenement_shopify' as const, origine: 'shopify:b:checkouts/create:42',
    boutons: [{ type: 'QUICK_REPLY', text: 'Reprendre' }, { type: 'URL', text: 'Voir' }, { type: 'QUICK_REPLY', text: 'Plus tard' }],
  };
  const avecPont = { ...campaign, parcoursEvenement: PONT };
  const destinataire = (id: string, to: string) => ({ ...rec(id, to), variables: { checkout_url: `https://x/${id}` } });

  function pont(issue: () => Promise<true | string>) {
    const appels: string[] = [];
    return {
      appels,
      capacites: {
        mesurerEnvoiDuBloc: async (_t: string, e: { workflowId: string; nodeId: string; waId: string; messageId: string }) => {
          appels.push(`mesure:${e.workflowId}/${e.nodeId}/${e.waId}/${e.messageId}`);
        },
        naitreParcoursEvenement: async (_t: string, d: { workflowId: string; noeudId: string; waId: string; contactId: string | null; modele: { nom: string; langue: string }; evenement: { origine: string; variables: Record<string, string> } }) => {
          appels.push(`parcours:${d.workflowId}/${d.noeudId}/${d.waId}/${d.contactId}/${d.modele.nom}/${d.modele.langue}/${d.evenement.origine}/${JSON.stringify(d.evenement.variables)}`);
          return issue();
        },
      },
    };
  }

  it('🔴 sans parcours d’événement, les composants sont EXACTEMENT ceux d’avant, sans aucune réponse rapide', async () => {
    const avant = new CapturingSender();
    await lancerCampagne(campaign, deps({ recipients: new FakeRecipients([rec('r1', '+33611')]), sender: avant }));
    const nul = new CapturingSender();
    await lancerCampagne({ ...campaign, parcoursEvenement: null }, deps({ recipients: new FakeRecipients([rec('r1', '+33611')]), sender: nul }));
    expect(nul.specs).toEqual(avant.specs);
    expect(JSON.stringify(avant.specs)).not.toContain('quick_reply');
  });

  it('🔴 avec, chaque réponse rapide part avec son payload btn:<i>, à son index dans le template', async () => {
    const sender = new CapturingSender();
    const p = pont(async () => true);
    await lancerCampagne(avecPont, deps({ recipients: new FakeRecipients([destinataire('r1', '+33611')]), sender, ...p.capacites }));
    const boutons = (sender.specs[0]!.components ?? []).filter((c) => (c as { type?: unknown }).type === 'button');
    expect(boutons).toEqual([
      { type: 'button', sub_type: 'quick_reply', index: '0', parameters: [{ type: 'payload', payload: 'btn:0' }] },
      { type: 'button', sub_type: 'quick_reply', index: '2', parameters: [{ type: 'payload', payload: 'btn:2' }] },
    ]);
  });

  it('🔴 Meta a accepté : la mesure du bloc D’ABORD, puis UNE demande de parcours (scénario, bloc, modèle, origine, variables du destinataire)', async () => {
    const p = pont(async () => true);
    const recipients = new FakeRecipients([destinataire('r1', '+33611')]);
    const report = await lancerCampagne(avecPont, deps({ recipients, sender: new CapturingSender(), ...p.capacites }));
    expect(p.appels).toEqual([
      'mesure:wf-panier/tpl/33611/m1',
      'parcours:wf-panier/tpl/33611/ct-r1/promo/fr/shopify:b:checkouts/create:42/{"checkout_url":"https://x/r1"}',
    ]);
    expect(report).toMatchObject({ sent: 1, failed: 0 });
    expect(recipients.results.get('r1')).toMatchObject({ status: 'sent', messageId: 'm1' });
    expect(recipients.results.get('r1')?.error).toBeUndefined();
  });

  it('🔴 lot 5 : la demande porte l’identifiant Meta du premier message, que le parcours gardera', async () => {
    const vus: unknown[] = [];
    await lancerCampagne(avecPont, deps({
      recipients: new FakeRecipients([destinataire('r1', '+33611')]), sender: new CapturingSender(),
      mesurerEnvoiDuBloc: async () => {},
      naitreParcoursEvenement: async (_t, d) => { vus.push(d.evenement); return true; },
    }));
    expect(vus).toEqual([{ origine: PONT.origine, variables: { checkout_url: 'https://x/r1' }, messageId: 'm1' }]);
  });

  it('🔴 lot 5 : le destinataire est sent et le fil écrit AVANT la mesure et la naissance ; la raison s’écrit ensuite', async () => {
    const ordre: string[] = [];
    class EnOrdre extends FakeRecipients {
      override async markResult(id: string, r: { status: 'sent' | 'failed' | 'skipped'; messageId?: string; error?: string; sentAt?: number; errorCode?: number }): Promise<void> {
        ordre.push(`resultat:${r.status}${r.error ? ':raison' : ''}`);
        await super.markResult(id, r);
      }
      override async noterRaison(id: string, raison: string): Promise<void> {
        ordre.push('raison');
        await super.noterRaison(id, raison);
      }
    }
    const recipients = new EnOrdre([destinataire('r1', '+33611')]);
    await lancerCampagne(avecPont, deps({
      recipients, sender: new CapturingSender(),
      inbox: { recordOutboundByWaId: async () => { ordre.push('fil'); } },
      mesurerEnvoiDuBloc: async () => { ordre.push('mesure'); },
      naitreParcoursEvenement: async () => { ordre.push('parcours'); return 'place prise'; },
    }));
    // Un accusé traité pendant la naissance trouve son destinataire, et l'Inbox montre le template avant la suite. La raison
    // s'écrit SEULE (relecture de 5a) : un second `markResult` effacerait le code d'un accusé failed reçu entre-temps.
    expect(ordre).toEqual(['resultat:sent', 'fil', 'mesure', 'parcours', 'raison']);
    expect(recipients.results.get('r1')).toMatchObject({ status: 'sent', messageId: 'm1', error: 'Parcours non né : place prise' });
  });

  it('🔴 lot 5 : un numéro délié levé par la naissance arrête le run après ce destinataire, resté sent', async () => {
    const recipients = new FakeRecipients([destinataire('r1', '+33611'), destinataire('r2', '+33622')]);
    const sender = new CapturingSender();
    await lancerCampagne(avecPont, deps({
      recipients, sender, mesurerEnvoiDuBloc: async () => {},
      naitreParcoursEvenement: async () => { throw new NumeroBloqueError('pn-1', 'numero_delie'); },
    }));
    expect(recipients.results.get('r1')).toMatchObject({ status: 'sent' });
    expect(sender.specs, 'le second destinataire ne part pas').toHaveLength(1);
  });

  it('🔴 lot 5 : un refus du crédit levé par la naissance arrête le run après ce destinataire, resté sent', async () => {
    const recipients = new FakeRecipients([destinataire('r1', '+33611'), destinataire('r2', '+33622')]);
    const sender = new CapturingSender();
    await lancerCampagne(avecPont, deps({
      recipients, sender, mesurerEnvoiDuBloc: async () => {},
      naitreParcoursEvenement: async () => { throw new CreditWhatsappRefus('solde', 10_000, 74_760); },
    }));
    expect(recipients.results.get('r1')).toMatchObject({ status: 'sent' });
    expect(sender.specs).toHaveLength(1);
  });

  it('🔴 lot 3 du budget : un refus du BUDGET levé par la naissance ne met pas en pause, les suivants WhatsApp sont écartés', async () => {
    const recipients = new FakeRecipients([destinataire('r1', '+33611'), destinataire('r2', '+33622')]);
    const sender = new CapturingSender();
    const campaigns = new FakeCampaigns();
    const report = await lancerCampagne(avecPont, deps({
      recipients, sender, campaigns, mesurerEnvoiDuBloc: async () => {},
      naitreParcoursEvenement: async () => { throw new CreditWhatsappRefus('budget', 13_100, 113_100); },
    }));
    expect(recipients.results.get('r1')).toMatchObject({ status: 'sent' });
    expect(recipients.results.get('r2')).toMatchObject({ status: 'skipped', error: RAISON_BUDGET_CAMPAGNE });
    expect(sender.specs, 'le second destinataire ne part pas').toHaveLength(1);
    expect(campaigns.pauses).toEqual([]);
    expect(report.paused).toBe(false);
  });

  it('🔴 lot 5 : sans la colonne, les deux capacités câblées ne sont jamais appelées et les composants sont ceux d’avant', async () => {
    const p = pont(async () => true);
    const avant = new CapturingSender();
    await lancerCampagne(campaign, deps({ recipients: new FakeRecipients([rec('r1', '+33611')]), sender: avant }));
    const avec = new CapturingSender();
    await lancerCampagne(campaign, deps({ recipients: new FakeRecipients([rec('r1', '+33611')]), sender: avec, ...p.capacites }));
    expect(avec.specs).toEqual(avant.specs);
    expect(p.appels).toEqual([]);
  });

  it('🔴 parcours refusé : la mesure est posée quand même, le destinataire reste sent avec la raison', async () => {
    const p = pont(async () => 'un parcours d’événement est en cours pour ce contact');
    const recipients = new FakeRecipients([destinataire('r1', '+33611')]);
    const report = await lancerCampagne(avecPont, deps({ recipients, sender: new CapturingSender(), ...p.capacites }));
    expect(p.appels[0]).toBe('mesure:wf-panier/tpl/33611/m1');
    expect(report).toMatchObject({ sent: 1, failed: 0 });
    expect(recipients.results.get('r1')).toMatchObject({ status: 'sent', error: 'Parcours non né : un parcours d’événement est en cours pour ce contact' });
  });

  it('🔴 une panne du pont : sent avec la raison, et le run continue au destinataire suivant', async () => {
    const p = pont(async () => { throw new Error('base indisponible'); });
    const recipients = new FakeRecipients([destinataire('r1', '+33611'), destinataire('r2', '+33622')]);
    const report = await lancerCampagne(avecPont, deps({ recipients, sender: new CapturingSender(), ...p.capacites }));
    expect(report).toMatchObject({ sent: 2, failed: 0 });
    expect(recipients.results.get('r1')).toMatchObject({ status: 'sent', error: 'Parcours non né : base indisponible' });
    expect(recipients.results.get('r2')).toMatchObject({ status: 'sent' });
  });

  it('🔴 un envoi refusé par Meta n’appelle ni la mesure ni le parcours', async () => {
    const p = pont(async () => true);
    class SenderEnEchec extends CapturingSender {
      async sendTemplate(): Promise<SendResult> { throw new Error('refus de Meta'); }
      async sendMarketing(): Promise<SendResult> { throw new Error('refus de Meta'); }
    }
    const recipients = new FakeRecipients([destinataire('r1', '+33611')]);
    await lancerCampagne(avecPont, deps({ recipients, sender: new SenderEnEchec(), ...p.capacites }));
    expect(p.appels).toEqual([]);
    expect(recipients.results.get('r1')?.status).toBe('failed');
  });

  it('pont non câblé : sent, avec la raison qui le dit', async () => {
    const recipients = new FakeRecipients([destinataire('r1', '+33611')]);
    await lancerCampagne(avecPont, deps({ recipients, sender: new CapturingSender() }));
    expect(recipients.results.get('r1')).toMatchObject({ status: 'sent', error: 'Parcours non né : pont non câblé.' });
  });

  /**
   * 🔴 LOT 6 : LA DEMANDE PORTE LE TYPE DU PONT. Le pont d'un événement HubSpot doit faire naître un `evenement_hubspot`, celui
   * d'un événement Shopify un `evenement_shopify` : un type écrit en dur au câblage ferait refuser chaque scénario de l'autre
   * rayon comme inconnu, et aucune suite HubSpot ne partirait.
   */
  it('🔴 lot 6 : la demande de parcours porte le type du pont (Shopify ou HubSpot)', async () => {
    const vus: string[] = [];
    const capacites = {
      mesurerEnvoiDuBloc: async () => {},
      naitreParcoursEvenement: async (_t: string, d: { type: string }) => { vus.push(d.type); return true as const; },
    };
    const hubspot = { ...PONT, type: 'evenement_hubspot' as const, origine: 'hubspot:4242:etape:ligne-1:deal-7:etape-9:2026-11-19' };
    for (const pe of [PONT, hubspot]) {
      await lancerCampagne({ ...campaign, parcoursEvenement: pe }, deps({ recipients: new FakeRecipients([destinataire('r1', '+33611')]), sender: new CapturingSender(), ...capacites }));
    }
    expect(vus).toEqual(['evenement_shopify', 'evenement_hubspot']);
  });
});

/**
 * LE PONT RELU EN BASE (`campaigns.parcours_evenement`, un jsonb : une entrée non fiable). Lot 6 : il porte un type
 * d'événement, Shopify ou HubSpot ; tout autre type (le workflow HubSpot, un lancement ordinaire) le rend illisible, et la
 * campagne envoie alors comme une campagne template ordinaire.
 */
describe('lireParcoursEvenement : les types d’événement, et eux seuls', () => {
  const brut = (type: string) => ({ workflowId: 'wf-1', noeudId: 'tpl', type, origine: 'hubspot:4242:rdv:ligne-2:33611:hs_rdv:2026-11-20T14:30:00Z', boutons: [] });

  it('🔴 chaque type d’événement de la table des lancements se relit, HubSpot compris', () => {
    const evenements = TYPES_DE_LANCEMENT.filter((t) => t.startsWith('evenement_'));
    expect(evenements).toContain('evenement_hubspot');
    for (const type of evenements) expect(lireParcoursEvenement(brut(type), 'c1')?.type, type).toBe(type);
  });

  it('🔴 un autre type de lancement est illisible : aucun parcours ne naîtra, et le refus se journalise', () => {
    const erreurs = vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const type of ['workflow_hubspot', 'automatisme_ordinaire', 'evenement_brevo']) {
      expect(lireParcoursEvenement(brut(type), 'c1'), type).toBeNull();
    }
    expect(erreurs).toHaveBeenCalledTimes(3);
    erreurs.mockRestore();
  });
});

/**
 * LE BUDGET MENSUEL DES MESSAGES WHATSAPP EN CAMPAGNE (plan docs/superpowers/plans/2026-12-15-budget-messages-meta.md,
 * lot 3) : la campagne part JUSQU'AU budget (décision de Julien). Le refus `budget` n'est jamais une pause : comme les
 * modèles du mois épuisés, le destinataire refusé et chaque destinataire suivant d'un étage WhatsApp sont ÉCARTÉS avec la
 * raison, sans rappeler la fabrique et sans compter dans la porte de qualité ; un étage RCS continue ; la campagne sort
 * par son statut habituel.
 */
describe('runCampaign : le budget mensuel des messages WhatsApp (lot 3 du budget)', () => {
  const refusBudget = (): CreditWhatsappRefus => new CreditWhatsappRefus('budget', 13_100, 113_100);

  it('🔴 un budget pour un destinataire sur trois : un envoyé, deux écartés avec la raison, campagne terminée, jamais en pause', async () => {
    let essais = 0;
    const sender: MessageSender = {
      sendMarketing: async (p) => { essais += 1; if (essais > 1) throw refusBudget(); return { messageId: `m-${p.to ?? ''}` }; },
      sendTemplate: async () => { throw new Error('jamais : campagne marketing'); },
    };
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622'), rec('r3', '+33633')]);
    const campaigns = new FakeCampaigns();
    const report = await lancerCampagne(campaign, deps({ recipients, sender, campaigns, categorieDuModele: MARKETING_CHEZ_META }));
    expect(report).toMatchObject({ sent: 1, skipped: 2, failed: 0, paused: false });
    expect(recipients.results.get('r2')).toMatchObject({ status: 'skipped', error: RAISON_BUDGET_CAMPAGNE });
    expect(recipients.results.get('r3')).toMatchObject({ status: 'skipped', error: RAISON_BUDGET_CAMPAGNE });
    expect(recipients.relaches).toEqual([]);
    expect(campaigns.pauses).toEqual([]);
    expect(campaigns.statuses.at(-1)).toBe('completed');
    expect(essais, 'le troisième n’a pas été tenté chez Meta').toBe(2);
  });

  it('🔴 un étage RCS continue après le budget atteint : seul l’étage WhatsApp s’arrête', async () => {
    let essais = 0;
    const sender: MessageSender = {
      sendMarketing: async (p) => { essais += 1; if (essais > 1) throw refusBudget(); return { messageId: `m-${p.to ?? ''}` }; },
      sendTemplate: async () => { throw new Error('jamais'); },
    };
    const parRcs: string[] = [];
    const avecRepli: Campaign = {
      ...campaign,
      chaine: [{ rang: 1, canal: 'whatsapp', templateName: 'promo', templateLanguage: 'fr' }, { rang: 2, canal: 'rcs' }],
    };
    const recipients = new FakeRecipients([
      { ...rec('r1', '+33611'), etageCourant: 1 },
      { ...rec('r2', '+33622'), etageCourant: 1 },
      { ...rec('r3', '+33633'), etageCourant: 2 },
      { ...rec('r4', '+33644'), etageCourant: 1 },
    ]);
    const report = await lancerCampagne(avecRepli, deps({
      recipients, sender, categorieDuModele: MARKETING_CHEZ_META,
      canaux: {
        whatsapp: { phoneNumberId: 'pn1' },
        rcs: { sender: { sendTo: async (r: Recipient) => { parRcs.push(r.id); return { messageId: `rcs-${r.id}` }; } } as never, phoneNumberId: 'pn1' },
      },
    }));
    expect(parRcs).toEqual(['r3']);
    expect(recipients.results.get('r3')).toMatchObject({ status: 'sent' });
    expect(recipients.results.get('r4')).toMatchObject({ status: 'skipped', error: RAISON_BUDGET_CAMPAGNE });
    expect(report).toMatchObject({ sent: 2, skipped: 2, paused: false });
  });

  it('un refus du budget APRÈS un effet du scénario : ce destinataire en échec (l’effet est parti), les suivants écartés, sans pause', async () => {
    let essais = 0;
    const sender: MessageSender = {
      sendMarketing: async (p) => {
        essais += 1;
        if (essais === 2) throw new CreditWhatsappRefusApresEffets(refusBudget());
        if (essais > 2) throw new Error('jamais : la fabrique n’est plus appelée après le budget atteint');
        return { messageId: `m-${p.to ?? ''}` };
      },
      sendTemplate: async () => { throw new Error('jamais'); },
    };
    const recipients = new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622'), rec('r3', '+33633')]);
    const campaigns = new FakeCampaigns();
    const report = await lancerCampagne(campaign, deps({ recipients, sender, campaigns, categorieDuModele: MARKETING_CHEZ_META }));
    expect(recipients.results.get('r2')).toMatchObject({ status: 'failed', error: RAISON_BUDGET_CAMPAGNE });
    expect(recipients.results.get('r3')).toMatchObject({ status: 'skipped', error: RAISON_BUDGET_CAMPAGNE });
    expect(report).toMatchObject({ sent: 1, failed: 1, skipped: 1, paused: false });
    expect(campaigns.pauses).toEqual([]);
  });

  it('🔴 la ligne de crédit garde sa pause : un refus `solde` met toujours la campagne en pause `credit_whatsapp_epuise`', async () => {
    const aSec: MessageSender = {
      sendMarketing: async () => { throw new CreditWhatsappRefus('solde', 10_000, 74_760); },
      sendTemplate: async () => { throw new Error('jamais'); },
    };
    const campaigns = new FakeCampaigns();
    await lancerCampagne(campaign, deps({ recipients: new FakeRecipients([rec('r1', '+33611'), rec('r2', '+33622')]), sender: aSec, campaigns, categorieDuModele: MARKETING_CHEZ_META }));
    expect(campaigns.pauses).toEqual([{ raison: 'credit_whatsapp_epuise', reprise: null }]);
  });
});
