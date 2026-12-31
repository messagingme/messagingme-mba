import { describe, it, expect } from 'vitest';
import { estDemandeArret, estPeutEtreUnArret, classerDemandeArret } from '../src/crm/consentement';

/**
 * LA RÈGLE ÉLARGIE, EN OBSERVATION.
 *
 * 🔴 CE QUE CE FICHIER PROTÈGE N'EST PAS « la règle reconnaît bien les refus », C'EST QU'ELLE N'AGIT PAS.
 * Mesure du 2026-09-13 sur la base de production : sur 135 messages entrants porteurs de texte, ZÉRO reconnu
 * par la règle ancrée, ZÉRO par une règle élargie candidate. Il n'y a rien sur quoi calibrer, donc élargir
 * au jugé serait exactement ce que le code déconseille. La règle OBSERVE, un humain tranchera au vu de vrais
 * messages, et ce test est ce qui empêche l'observation de se transformer en désabonnement un jour de
 * distraction.
 */
describe('la règle qui AGIT ne bouge pas', () => {
  it('🔴 « stop » en début de message désabonne toujours, sans confirmation', () => {
    for (const texte of ['STOP', 'stop', '  stop  ', 'Stop merci', 'arrêt', 'unsubscribe', 'désabonner']) {
      expect(estDemandeArret(texte), texte).toBe(true);
      expect(classerDemandeArret(texte), texte).toBe('arret');
    }
  });

  /**
   * ⚠️ L'ANCRAGE EST CE QUI REND LA RÈGLE SÛRE, et il ne doit pas bouger en ajoutant la règle élargie à
   * côté. Un faux positif ici désabonne quelqu'un en silence : il cesse simplement de recevoir.
   */
  it('⚠️ ...et « stop » AILLEURS dans la phrase ne désabonne toujours pas', () => {
    for (const texte of ['je ne peux pas m’arrêter là', 'c’est du non-stop', 'je passe à l’arrêt']) {
      expect(estDemandeArret(texte), texte).toBe(false);
    }
  });

  /**
   * 🔴 CE QUE LA RÈGLE ACTUELLE DÉSABONNE ET QUI N'EST PAS UN REFUS. Ce test fige le comportement d'AUJOURD'HUI,
   * il ne le valide pas : le docblock d'`estDemandeArret` citait « arrêt de bus » comme un cas évité, alors
   * que cette phrase COMMENCE par « arrêt ». Sur un espace d'assureur, « arrêt maladie » est un message
   * ordinaire, et la personne cesserait de recevoir sans que quiconque le sache.
   *
   * ⚠️ Resserrer l'ancrage ferait perdre « stop merci », qui est un vrai refus : c'est un arbitrage produit,
   * posé à Julien. En attendant, ce test existe pour que le comportement ne bouge pas PAR ACCIDENT, et pour
   * que quiconque le modifie voie la liste de ce qu'il change.
   */
  it('🔴 CONNU ET POSÉ À JULIEN : « arrêt maladie » désabonne aujourd’hui', () => {
    for (const texte of ['arrêt maladie', 'arrêt de bus', 'stop covid', 'stopper la commande', 'arrêt du traitement']) {
      expect(estDemandeArret(texte), `${texte} : comportement ACTUEL, figé le temps de l’arbitrage`).toBe(true);
    }
  });
});

/**
 * LES MOTS DU REFUS AU BRÉSIL (pilote portugais, décision de Julien du 2026-12-16). Les modèles brésiliens impriment
 * « Responda SAIR », et un client brésilien qui répond SAIR, PARAR ou CANCELAR doit cesser de recevoir.
 *
 * 🔴 SEULS, JAMAIS EN TÊTE DE PHRASE : « Cancelar o pedido » (annuler la commande) ou « Sair às 15h » sont des messages
 * ordinaires d'un client. Ancrés en début de message comme « stop », ils désabonneraient en silence, le défaut que
 * le test « arrêt maladie » fige pour le français ; ces phrases-là remontent au plus en « à confirmer ».
 */
describe('les mots du refus au Brésil', () => {
  it('🔴 SAIR, PARAR ou CANCELAR envoyés seuls désabonnent', () => {
    for (const texte of ['SAIR', 'sair', ' Sair. ', 'PARAR', 'parar!', 'CANCELAR', 'Cancelar !']) {
      expect(estDemandeArret(texte), texte).toBe(true);
      expect(classerDemandeArret(texte), texte).toBe('arret');
    }
  });

  it('🔴 ...et en tête d’une phrase ordinaire, ils ne désabonnent pas', () => {
    for (const texte of ['Cancelar o pedido 1234', 'cancelar minha compra', 'Sair às 15h?', 'Parar no endereço de entrega', 'sairam os produtos?']) {
      expect(estDemandeArret(texte), texte).toBe(false);
    }
  });

  it('un refus en phrase remonte en « à confirmer », sans désabonner', () => {
    for (const texte of ['quero me descadastrar', 'não quero mais receber mensagens', 'Sair da lista, por favor', 'parar de receber']) {
      expect(estDemandeArret(texte), texte).toBe(false);
      expect(classerDemandeArret(texte), texte).toBe('peut_etre');
    }
  });
});

/** Les autres langues de la console (2026-12-31) : le site attire ces pays, leurs clients répondent avec leurs mots. */
describe('les mots du refus des autres langues', () => {
  it('🔴 STOP désabonne dans toutes les langues, et « Stopp » est son écriture allemande', () => {
    for (const texte of ['STOP', 'Stopp', 'STOPP!', 'Stopp bitte', 'Stop lütfen', 'STOP por favor']) {
      expect(classerDemandeArret(texte), texte).toBe('arret');
    }
    for (const texte of ['Stoppschild', 'Stoppuhr kaufen']) expect(estDemandeArret(texte), texte).toBe(false);
  });

  it('🔴 le mot du pays, envoyé seul, désabonne', () => {
    for (const texte of [
      'Abmelden', 'ABMELDEN!', 'disiscrivimi', 'Disiscrizione.', 'RET', 'Abonelikten çık', 'ABONELİKTEN ÇIK', 'Berhenti', 'UNREG',
      'إيقاف', 'ايقاف', 'أوقف',
    ]) {
      expect(classerDemandeArret(texte), texte).toBe('arret');
    }
  });

  it('🔴 ...et ni en tête d’une phrase ordinaire, ni quand il annule une commande ou dit autre chose ailleurs', () => {
    for (const texte of [
      'Baja el precio y lo compro', 'Abmelden vom Kurs am Freitag', 'Cancella il mio ordine', 'annulla', 'iptal', 'Dur !', 'retour', 'Ret mig',
      'berhenti di depan toko', 'batal', 'إلغاء', 'إلغاء الطلب', 'توقف الجهاز عن العمل', 'basta',
    ]) {
      expect(estDemandeArret(texte), texte).toBe(false);
    }
  });

  it('🔴 un mot à deux sens, ou une phrase de refus, remonte en « à confirmer », sans désabonner', () => {
    for (const texte of [
      // « baja » est l'acier en indonésien ; les suivants résilient aussi un contrat, annulent un rendez-vous, ou disent une panne.
      'BAJA', '¡BAJA!', 'baja por favor', 'Darme de baja', 'Dame de baja', 'Cancelar suscripción', 'abbestellen', 'Abmeldung', 'Cancellami',
      'berhenti langganan', 'إلغاء الاشتراك', 'إلغاء الإشتراك', 'توقف',
      'quiero darme de baja', 'No quiero recibir más mensajes', 'no me escriban más', 'Ich möchte mich abmelden', 'Bitte keine Werbung mehr',
      'Melden Sie mich bitte ab', 'Bitte nicht mehr kontaktieren', 'vorrei disiscrivermi', 'Non voglio più ricevere messaggi',
      'non mi scrivete più', 'annulla l’iscrizione', 'Artık mesaj almak istemiyorum', 'SMS GÖNDERMEYİN', 'ABONELİKTEN çıkmak istiyorum',
      'jangan kirim pesan lagi', 'saya tidak mau menerima pesan', 'لا أريد استلام رسائل', 'أريد إلغاء اشتراكي', 'لا ترسلوا لي رسائل',
    ]) {
      expect(classerDemandeArret(texte), texte).toBe('peut_etre');
    }
  });

  it('🔴 un très long blanc ne gèle pas la règle, que la réponse à un e-mail lit dans l’API', () => {
    const depart = performance.now();
    expect(estDemandeArret(`abmelden${' '.repeat(50_000)}x`)).toBe(false);
    expect(performance.now() - depart).toBeLessThan(500);
  });

  it('un message ordinaire de ces langues n’est ni l’un ni l’autre', () => {
    for (const texte of [
      'Ich habe keine Nachrichten bekommen', '¿cuál es el precio?', 'Quanto costa la spedizione?', 'Siparişim nerede?', 'Pesanan saya di mana?',
      'أين طلبي؟', 'mesaj atmak istiyorum',
    ]) {
      expect(classerDemandeArret(texte), texte).toBe('non');
    }
  });
});

describe('la règle ÉLARGIE reconnaît, et ne désabonne personne', () => {
  const refusNonAncres = [
    'je voudrais me désabonner s’il vous plaît',
    'arrêtez de me contacter',
    'arretez de m envoyer des messages',
    'ne m’envoyez plus rien',
    'plus de publicité merci',
    'retirez-moi de votre liste',
    'please remove me from this list',
    'laissez-moi tranquille',
    'je ne veux plus recevoir vos offres',
  ];

  it('elle reconnaît les formulations que la règle ancrée laisse passer', () => {
    for (const texte of refusNonAncres) {
      expect(estPeutEtreUnArret(texte), texte).toBe(true);
    }
  });

  /**
   * 🔴 LE CAS LE PLUS IMPORTANT DU FICHIER. Sans lui, un jour de distraction transformerait l'observation en
   * désabonnement automatique, sur une règle que PERSONNE n'a calibrée faute de données.
   */
  it('🔴 un refus reconnu par la SEULE règle élargie ne compte PAS comme un arrêt', () => {
    for (const texte of refusNonAncres) {
      expect(estDemandeArret(texte), `${texte} : la règle qui AGIT ne doit pas le reconnaître`).toBe(false);
      expect(classerDemandeArret(texte), texte).toBe('peut_etre');
    }
  });

  it('un message ordinaire n’est ni l’un ni l’autre', () => {
    for (const texte of ['bonjour', 'ma commande est arrivée ?', 'merci beaucoup', 'je veux un devis', '']) {
      expect(classerDemandeArret(texte), texte).toBe('non');
    }
  });

  /**
   * ⚠️ LA RÈGLE ANCRÉE GAGNE TOUJOURS. Un message qui commence par « stop » est un arrêt, même s'il porte
   * par ailleurs une formule que la règle élargie reconnaîtrait : sinon il descendrait en « à confirmer »
   * et cesserait d'être appliqué tout seul, ce qui serait une RÉGRESSION du respect des refus.
   */
  it('⚠️ « stop, je veux me désabonner » reste un ARRÊT, pas un « peut-être »', () => {
    expect(classerDemandeArret('stop, je veux me désabonner')).toBe('arret');
  });

  it('ni null ni vide ne déclenchent quoi que ce soit', () => {
    expect(classerDemandeArret(null)).toBe('non');
    expect(classerDemandeArret('   ')).toBe('non');
    expect(estPeutEtreUnArret(null)).toBe(false);
  });
});
