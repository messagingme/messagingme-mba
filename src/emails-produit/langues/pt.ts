import type { TraductionsEmails } from '../traductions';

/** Les e-mails du produit en portugais du Brésil. La clé est celle du catalogue ; le lien du bouton vient de lui (`traductions.ts`). */
export const PT: TraductionsEmails = {
  emails: {
    credit_epuise: {
      sujet: 'Crédito de IA esgotado: seus agentes de IA não respondem mais',
      corps: [
        'Olá,',
        'O crédito de IA do espaço {{espace}} está esgotado. Seus agentes de IA, inclusive o atendimento automático, não respondem mais: as mensagens que eles teriam atendido chegam em “A tratar” na Inbox, para a sua equipe.',
        'Recarregue o crédito para que eles voltem a responder, pelo console ou pedindo à sua IA.',
        'Este alerta é enviado no máximo uma vez por dia.',
      ].join('\n\n'),
      bouton: 'Recarregar o crédito de IA',
    },
    numero_suspendu_fin: {
      sujet: 'Seu número do WhatsApp não envia mais mensagens',
      corps: [
        'Olá,',
        'A assinatura do número do WhatsApp fornecido ao espaço {{espace}} terminou: os envios dele estão interrompidos (respostas da Inbox, campanhas, cenários, agentes de IA e API).',
        'O número fica reservado para o seu espaço até {{date_liberation}}. Para mantê-lo, assine de novo antes dessa data na página “Conectar o WhatsApp” do console, ou peça à sua IA: você recupera o mesmo número, sem precisar configurar nada de novo.',
        'Depois dessa data, o número será liberado e não poderá mais ser recuperado.',
      ].join('\n\n'),
      bouton: 'Abrir “Conectar o WhatsApp”',
    },
    numero_suspendu_impaye: {
      sujet: 'Seu número do WhatsApp não envia mais mensagens',
      corps: [
        'Olá,',
        'A renovação da assinatura do número do WhatsApp fornecido ao espaço {{espace}} está há 7 dias sem pagamento: os envios dele estão interrompidos (respostas da Inbox, campanhas, cenários, agentes de IA e API).',
        'Pague a fatura na página “Conectar o WhatsApp” do console (“Gerenciar minha assinatura”), ou peça à sua IA: os envios são retomados assim que ela for paga.',
      ].join('\n\n'),
      bouton: 'Abrir “Conectar o WhatsApp”',
    },
    numero_rappel_liberation: {
      sujet: 'Seu número do WhatsApp será liberado em {{date_liberation}}',
      corps: [
        'Olá,',
        'A assinatura do número do WhatsApp fornecido ao espaço {{espace}} terminou, e o número será liberado em {{date_liberation}}: ele sairá do seu espaço e não poderá mais ser recuperado.',
        'Para mantê-lo, assine de novo antes dessa data na página “Conectar o WhatsApp” do console, ou peça à sua IA.',
      ].join('\n\n'),
      bouton: 'Abrir “Conectar o WhatsApp”',
    },
    numero_libere: {
      sujet: 'Seu número do WhatsApp foi liberado',
      corps: [
        'Olá,',
        'A assinatura do número do WhatsApp fornecido ao espaço {{espace}} terminou há 7 dias, por isso o número foi liberado: ele não faz mais parte do seu espaço e não pode mais ser recuperado.',
        'Para continuar no WhatsApp, conecte outro número na página “Conectar o WhatsApp” do console.',
      ].join('\n\n'),
      bouton: 'Abrir “Conectar o WhatsApp”',
    },
    aide_connexion: {
      sujet: 'Seu número do WhatsApp ainda não está conectado',
      corps: [
        'Olá,',
        'Você começou a conectar o número do espaço {{espace}}, e faltam só alguns minutos. Abra de novo “Conectar o WhatsApp”.',
        'Travou em alguma tela? Envie uma captura pela página Suporte ({{lien_support}}) e nós respondemos.',
      ].join('\n\n'),
      bouton: 'Retomar a conexão',
    },
    aide_connexion_perdue: {
      sujet: 'Seu número do WhatsApp: falta concluir a conexão',
      corps: [
        'Olá,',
        'A janela da Meta foi fechada ou perdeu o vínculo com a nossa página. Isso acontece com frequência, e você não estragou nada.',
        'Abra de novo “Conectar o WhatsApp”: a Meta costuma recuperar o que você já preencheu. Não feche nenhuma página antes de clicar no último botão da Meta: “Finish” ou “Continue to feature setup” (o nome pode variar). Seu número só fica conectado depois desse clique; o cartão bancário pode esperar.',
      ].join('\n\n'),
      bouton: 'Retomar a conexão',
    },
    aide_connexion_code: {
      sujet: 'O código da Meta: como validar',
      corps: [
        'Olá,',
        'Você estava quase no fim. No celular, abra no WhatsApp Business a mensagem do “Facebook Business”, toque em “Connect” e depois escaneie ou cole o código.',
        'Em seguida, volte à Meta e vá até o último botão: “Finish” ou “Continue to feature setup” (o nome pode variar). Seu número só fica conectado depois desse clique; o cartão bancário pode esperar.',
      ].join('\n\n'),
      bouton: 'Retomar a conexão',
    },
    aide_connexion_compte: {
      sujet: 'Qual conta da Meta escolher?',
      corps: [
        'Olá,',
        'Sua empresa está na lista? Escolha-a. Se não estiver, escolha “Create a business portfolio” e informe o nome dela.',
        'Nenhum cartão bancário é necessário nesta etapa.',
      ].join('\n\n'),
      bouton: 'Retomar a conexão',
    },
    aide_connexion_finie: {
      sujet: 'Seu número do WhatsApp: tudo pronto na Meta, falta só um botão',
      corps: [
        'Olá,',
        'Você concluiu as etapas da Meta para o número do espaço {{espace}}, mas a nossa página não recebeu o final da conexão: seu número ainda não está conectado.',
        'Abra de novo “Conectar o WhatsApp” e retome a conexão: a Meta costuma recuperar o que você já preencheu. Deixe a página aberta até ela informar que seu número está conectado.',
      ].join('\n\n'),
      bouton: 'Retomar a conexão',
    },
    coexistence_coupee: {
      sujet: 'Seu número do WhatsApp não envia mais mensagens pela Messaging Me',
      corps: [
        'Olá,',
        'A Meta cortou o vínculo entre seu app WhatsApp Business e a Messaging Me para o número {{numero}} do espaço {{espace}}. {{cause}}',
        'Desde então, nenhuma mensagem é enviada pela Messaging Me (respostas da Inbox, campanhas, cenários, agentes de IA e API), e as campanhas do WhatsApp em andamento estão em pausa.',
        'Para restabelecer o vínculo, abra o app WhatsApp Business no celular e conecte o número de novo mantendo o app, na página “Conectar o WhatsApp” do console, como na primeira vez, ou peça à sua IA. As campanhas são retomadas assim que o vínculo é refeito. Se a Meta criar uma nova conta do WhatsApp nessa ocasião, verifique seus modelos e depois retome você mesmo suas campanhas.',
      ].join('\n\n'),
      bouton: 'Abrir “Conectar o WhatsApp”',
    },
    essai_rappel: {
      sujet: 'Seu teste do plano {{formule}} termina em {{date_fin_essai}}',
      corps: [
        'Olá,',
        'O teste grátis do plano {{formule}} do espaço {{espace}} termina em {{date_fin_essai}}.',
        'Para manter o plano {{formule}}, pague-o na página “Plano” do console, ou peça à sua IA. Caso contrário, seu espaço voltará ao plano Free nessa data: nada é apagado, e o pagamento do plano reabre tudo.',
      ].join('\n\n'),
      bouton: 'Pagar o plano {{formule}}',
    },
    essai_fini: {
      sujet: 'Seu teste do plano {{formule}} terminou',
      corps: [
        'Olá,',
        'O teste grátis do plano {{formule}} do espaço {{espace}} terminou: seu espaço voltou ao plano Free. Nada foi apagado.',
        'Para ter o plano {{formule}} de volta, pague-o na página “Plano” do console, ou peça à sua IA: tudo é reaberto na hora.',
      ].join('\n\n'),
      bouton: 'Pagar o plano {{formule}}',
    },
    pro_suite_numero: {
      sujet: 'Seu plano Pro termina em {{date_fin_pro}}: e o seu número do WhatsApp?',
      corps: [
        'Olá,',
        'O plano Pro do espaço {{espace}} termina em {{date_fin_pro}}. O número do WhatsApp que nós fornecemos estava incluído nele.',
        'Nessa data, você fica com o número: ele passará a custar {{prix_numero}} sem impostos por mês, cobrados no mesmo cartão do seu plano Pro, sem precisar configurar nada de novo.',
        'Se preferir devolvê-lo, escolha essa opção na página “Plano” do console, ou peça à sua IA: os envios dele vão parar no fim do plano Pro, e ele será liberado 7 dias depois.',
      ].join('\n\n'),
      bouton: 'Abrir a página “Plano”',
    },
    credit_bas: {
      sujet: 'Crédito de IA quase esgotado: restam {{solde}}',
      corps: [
        'Olá,',
        'O crédito de IA do espaço {{espace}} caiu abaixo de 0,50 €: restam {{solde}}. Quando ele chegar a zero, seus agentes de IA, inclusive o atendimento automático, vão parar de responder, e as mensagens irão para “A tratar” na Inbox.',
        'Recarregue agora, pelo console ou pedindo à sua IA, para que eles continuem sem interrupção.',
      ].join('\n\n'),
      bouton: 'Recarregar o crédito de IA',
    },
    credit_whatsapp_bas: {
      sujet: 'Linha de crédito quase esgotada: restam {{solde}}',
      corps: [
        'Olá,',
        'O saldo da linha de crédito do espaço {{espace}} caiu abaixo de 10 €: restam {{solde}}. Quando ele chegar a zero, nenhuma mensagem do WhatsApp sairá mais do seu número, nem mesmo as respostas aos seus clientes, e suas campanhas entrarão em pausa.',
        'Recarregue agora, pelo console ou pedindo à sua IA, para que suas mensagens continuem sendo enviadas.',
      ].join('\n\n'),
      bouton: 'Recarregar a linha de crédito',
    },
    credit_whatsapp_epuise: {
      sujet: 'Linha de crédito esgotada: envios do WhatsApp interrompidos',
      corps: [
        'Olá,',
        'A linha de crédito do espaço {{espace}} está esgotada. Nenhuma mensagem do WhatsApp sai mais do seu número, nem mesmo as respostas aos seus clientes: suas campanhas estão em pausa, e as conversas que o atendimento automático teria atendido chegam em “A tratar” na Inbox.',
        'Recarregue a linha de crédito, pelo console ou pedindo à sua IA: suas campanhas são retomadas sozinhas.',
        'Este alerta é enviado no máximo uma vez por dia.',
      ].join('\n\n'),
      bouton: 'Recarregar a linha de crédito',
    },
    budget_messages_seuil: {
      sujet: 'Orçamento de mensagens do WhatsApp: 80% atingidos',
      corps: [
        'Olá,',
        'As mensagens do WhatsApp do espaço {{espace}} atingiram 80% do orçamento mensal de {{budget}} sem impostos, contadas pela tarifa mais alta da Meta. Quando o orçamento for atingido, a Messaging Me deixará de enviar as mensagens que a Meta cobra, até o dia 1º do mês seguinte. As mensagens que a Meta não cobra, como uma resposta a um cliente que acabou de escrever, continuarão sendo enviadas.',
        'Para aumentar o orçamento, peça à sua IA.',
      ].join('\n\n'),
      bouton: null,
    },
    budget_messages_atteint: {
      sujet: 'Orçamento do WhatsApp atingido: envios cobrados interrompidos',
      corps: [
        'Olá,',
        'O espaço {{espace}} atingiu o orçamento mensal de {{budget}} sem impostos para as mensagens do WhatsApp. A Messaging Me não envia mais as mensagens que a Meta cobra, até o dia 1º do mês seguinte: suas campanhas param aí, e os destinatários que faltavam não recebem a mensagem. As mensagens que a Meta não cobra, como uma resposta a um cliente que acabou de escrever, continuam sendo enviadas.',
        'Para aumentar o orçamento, peça à sua IA. Este alerta é enviado no máximo uma vez por mês e por valor de orçamento.',
      ].join('\n\n'),
      bouton: null,
    },
    paiement_refuse_numero: {
      sujet: 'O pagamento do seu número do WhatsApp falhou',
      corps: [
        'Olá,',
        'O pagamento da renovação do número do WhatsApp fornecido ao espaço {{espace}} falhou. Nosso provedor de pagamentos vai tentar de novo nos próximos dias.',
        'Sem pagamento, os envios do número vão parar em {{date_coupure}} (respostas da Inbox, campanhas, cenários, agentes de IA e API). Atualize seu cartão na página “Conectar o WhatsApp” do console (“Gerenciar minha assinatura”), ou peça à sua IA.',
      ].join('\n\n'),
      bouton: 'Atualizar meu cartão',
    },
    paiement_refuse_pro: {
      sujet: 'O pagamento do seu plano Pro falhou',
      corps: [
        'Olá,',
        'O pagamento da renovação do plano Pro do espaço {{espace}} falhou. Nosso provedor de pagamentos vai tentar de novo nos próximos dias.',
        'Sem pagamento, o espaço voltará ao plano Free, com os limites dele. Atualize seu cartão na página “Plano” do console, ou peça à sua IA.',
      ].join('\n\n'),
      bouton: 'Atualizar meu cartão',
    },
    agence_credit_bientot: {
      sujet: 'Recarregue o crédito da sua agência antes de {{date_echeance}}',
      corps: [
        'Olá,',
        'O crédito da sua agência (espaço {{espace}}) não cobre o que se renova a partir de {{date_echeance}}: faltam {{manque}} sem impostos para o próximo mês.',
        'Sem recarga, os clientes que não estiverem mais cobertos passam ao plano Free na data de renovação deles, e suas opções param. Nada será apagado. Recarregue na aba “Faturamento”.',
      ].join('\n\n'),
      bouton: 'Recarregar meu crédito',
    },
    credit_whatsapp_bas_client: {
      sujet: '{{client}}: linha de crédito quase esgotada',
      corps: [
        'Olá,',
        'O saldo da linha de crédito do seu cliente {{client}} ficou abaixo de 10 €: restam {{solde}}. Quando chegar a zero, nenhuma mensagem do WhatsApp sairá mais do número dele, nem mesmo as respostas aos clientes dele, e as campanhas dele entrarão em pausa.',
        'Recarregue em “Clientes”, “Gerenciar”.',
      ].join('\n\n'),
      bouton: 'Recarregar para este cliente',
    },
    credit_whatsapp_epuise_client: {
      sujet: '{{client}}: as mensagens do WhatsApp não saem mais',
      corps: [
        'Olá,',
        'A linha de crédito do seu cliente {{client}} está esgotada. Nenhuma mensagem do WhatsApp sai mais do número dele, nem mesmo as respostas aos clientes dele, e as campanhas dele estão em pausa.',
        'Recarregue em “Clientes”, “Gerenciar”: as campanhas dele são retomadas sozinhas.',
        'Este alerta é enviado no máximo uma vez por dia.',
      ].join('\n\n'),
      bouton: 'Recarregar para este cliente',
    },
    agence_credit_insuffisant: {
      sujet: 'Crédito insuficiente: há clientes da sua agência no plano Free',
      corps: [
        'Olá,',
        'O crédito da sua agência (espaço {{espace}}) não basta mais para pagar todos os seus clientes. Passaram ao plano Free, com os limites dele: {{clients}}.',
        'Nada é apagado. Assim que você recarregar, cada um recupera o plano dele, sem refazer nada.',
      ].join('\n\n'),
      bouton: 'Recarregar meu crédito',
    },
    paiement_refuse_solo: {
      sujet: 'O pagamento do seu plano Solo falhou',
      corps: [
        'Olá,',
        'O pagamento da renovação do plano Solo do espaço {{espace}} falhou. Nosso provedor de pagamentos vai tentar de novo nos próximos dias.',
        'Sem pagamento, o espaço voltará ao plano Free, com os limites dele. Atualize seu cartão na página “Plano” do console, ou peça à sua IA.',
      ].join('\n\n'),
      bouton: 'Atualizar meu cartão',
    },
    paiement_refuse_pro_option: {
      sujet: 'O pagamento do seu plano Pro falhou',
      corps: [
        'Olá,',
        'O pagamento da renovação do plano Pro do espaço {{espace}} falhou. Nosso provedor de pagamentos vai tentar de novo nos próximos dias.',
        'Sem pagamento, o espaço voltará ao plano Free, com os limites dele, e a opção Linha de crédito vai parar junto: as mensagens do WhatsApp dos números da opção deixarão de ser enviadas, inclusive as respostas aos seus clientes. O saldo da linha de crédito é mantido. Atualize seu cartão na página “Plano” do console, ou peça à sua IA.',
      ].join('\n\n'),
      bouton: 'Atualizar meu cartão',
    },
    paiement_refuse_option_wa: {
      sujet: 'O pagamento da sua opção Linha de crédito falhou',
      corps: [
        'Olá,',
        'O pagamento da renovação da opção Linha de crédito do espaço {{espace}} falhou. Nosso provedor de pagamentos vai tentar de novo nos próximos dias.',
        'Sem pagamento, as mensagens do WhatsApp dos números da opção deixarão de ser enviadas, inclusive as respostas aos seus clientes. Atualize seu cartão na aba Linha de crédito da página “Plano” do console.',
      ].join('\n\n'),
      bouton: 'Atualizar meu cartão',
    },
    option_wa_sans_droit: {
      sujet: 'Sua opção Linha de crédito foi cancelada',
      corps: [
        'Olá,',
        'A opção Linha de crédito do espaço {{espace}} foi paga quando o plano do espaço não a incluía mais, por exemplo depois do fim de um teste do plano Pro. Nós a cancelamos: os números dela não enviam pela linha de crédito.',
        'Para qualquer dúvida sobre esse pagamento, fale conosco pelo Suporte do console.',
      ].join('\n\n'),
      bouton: 'Ver meu plano',
    },
    ligne_credit_disponible: {
      sujet: 'Suas mensagens do WhatsApp, pagas na Messaging Me',
      corps: [
        'Olá,',
        'O plano do espaço {{espace}} está ativo: agora você pode pagar suas mensagens do WhatsApp na Messaging Me, sem cartão na Meta, por {{prix_ligne}} sem impostos por número e por mês.',
        'Um número conectado sem o app WhatsApp Business mantém as conversas, os modelos dele são copiados, e a qualidade deles recomeça do zero; as mensagens de um número que mantém o app continuam sendo pagas com o seu cartão na Meta.',
      ].join('\n\n'),
      bouton: 'Contratar a opção',
    },
    annonce_solo: {
      sujet: 'Novidade: o console da Messaging Me por {{prix_solo_mois}} sem impostos por mês',
      corps: [
        'Olá,',
        'O espaço {{espace}} está no plano Free. Hoje lançamos o plano Solo: o console da Messaging Me para uma pessoa só, por {{prix_solo_mois}} sem impostos por mês ou {{prix_solo_an}} sem impostos por ano.',
        'Com ele, você responde aos seus clientes na Inbox, constrói seus cenários, acompanha suas estatísticas, e o assistente constrói seu agente de IA com você, para 250 contatos em vez de 100. Seu widget não traz mais a menção “Messaging Me”.',
        'O plano Solo é contratado na página Plano, em um clique, sem teste. Para uma equipe, o plano Pro continua disponível no mesmo lugar.',
      ].join('\n\n'),
      bouton: 'Ver o plano Solo',
    },
    annonce_plusieurs_numeros: {
      sujet: 'Novidade: dois números de WhatsApp com o plano Solo, quatro com o Pro',
      corps: [
        'Olá,',
        'Você tem um segundo número de WhatsApp, para outra cidade ou outra atividade? Agora ele pode se juntar ao primeiro, em um único plano e sem custo adicional.',
        'O plano Solo cobre 2 números e 250 contatos no total, por {{prix_solo}} sem impostos por mês. O plano Pro cobre 4 números e 1.000 contatos no total, por {{prix_pro}} sem impostos por mês. Cada número mantém suas conversas.',
        'Escolha seu plano e depois escreva para nós pelo Suporte do console: nós conectamos o seu segundo número para você.',
      ].join('\n\n'),
      bouton: 'Ver os planos',
    },
    ligne_credit_sur_demande: {
      sujet: 'Suas mensagens do WhatsApp, pagas na Messaging Me',
      corps: [
        'Olá,',
        'O plano do espaço {{espace}} está ativo: você pode pagar suas mensagens do WhatsApp na Messaging Me, sem cartão na Meta, por {{prix_ligne}} sem impostos por número e por mês. A linha de crédito está disponível sob pedido: escreva para nós pelo Suporte do console.',
        'Um número conectado sem o app WhatsApp Business mantém as conversas, os modelos dele são copiados, e a qualidade deles recomeça do zero; as mensagens de um número que mantém o app continuam sendo pagas com o seu cartão na Meta.',
      ].join('\n\n'),
      bouton: 'Escrever para o Suporte',
    },
    option_wa_arretee: {
      sujet: 'Seus envios pela linha de crédito foram interrompidos',
      corps: [
        'Olá,',
        'A opção Linha de crédito do espaço {{espace}} terminou: seus envios pela linha de crédito estão interrompidos, seu saldo é mantido.',
        'Para voltar a enviar: contrate a opção de novo, ou conecte seu número com o seu cartão na Meta.',
      ].join('\n\n'),
      bouton: 'Conectar o WhatsApp',
    },
    limite_modeles_80: {
      sujet: 'Você enviou 80% dos modelos deste mês',
      corps: [
        'Olá,',
        'O espaço {{espace}} enviou 80% dos {{limite}} modelos do WhatsApp que o plano Free permite neste mês. Acima desse limite, os envios de modelos serão recusados até o próximo mês; as respostas em até 24 horas após uma mensagem do cliente continuam possíveis.',
        'O plano Pro não tem esse limite.',
      ].join('\n\n'),
      bouton: 'Ver os planos',
    },
    limite_modeles_solo_80: {
      sujet: 'Você enviou 80% dos modelos deste mês',
      corps: [
        'Olá,',
        'O espaço {{espace}} enviou 80% dos {{limite}} modelos do WhatsApp que o plano Solo permite neste mês. Acima desse limite, os envios de modelos serão recusados até o próximo mês; as respostas em até 24 horas após uma mensagem do cliente continuam possíveis.',
        'O plano Pro não tem esse limite.',
      ].join('\n\n'),
      bouton: 'Ver os planos',
    },
    limite_modeles_100: {
      sujet: 'Limite atingido: seus modelos do WhatsApp não saem mais neste mês',
      corps: [
        'Olá,',
        'O espaço {{espace}} enviou os {{limite}} modelos do WhatsApp que o plano Free permite neste mês: os envios de modelos (campanhas, lembretes, cenários) são recusados até o próximo mês. As respostas em até 24 horas após uma mensagem do cliente continuam possíveis.',
        'Passe para o Pro para enviar sem esse limite, na hora.',
      ].join('\n\n'),
      bouton: 'Passar para o Pro',
    },
    limite_modeles_solo_100: {
      sujet: 'Limite atingido: seus modelos do WhatsApp não saem mais neste mês',
      corps: [
        'Olá,',
        'O espaço {{espace}} enviou os {{limite}} modelos do WhatsApp que o plano Solo permite neste mês: os envios de modelos (campanhas, lembretes, cenários) são recusados até o próximo mês. As respostas em até 24 horas após uma mensagem do cliente continuam possíveis.',
        'Passe para o Pro para enviar sem esse limite, na hora.',
      ].join('\n\n'),
      bouton: 'Passar para o Pro',
    },
    annonce_plafond_appels: {
      sujet: 'A partir de {{date}}, {{limite_heure}} chamadas por hora e {{limite_jour}} por dia no plano Free',
      corps: [
        'Olá,',
        'A partir de {{date}}, o plano Free permite {{limite_heure}} chamadas à nossa API por hora e {{limite_jour}} por dia. Acima desse limite, as chamadas serão recusadas até a hora seguinte, ou até a meia-noite, horário de Paris.',
        'Para continuar sem interrupção, o plano Solo permite {{limite_heure_solo}} chamadas por hora e {{limite_jour_solo}} por dia, por {{prix_solo}} sem impostos por mês. O plano Pro permite {{limite_heure_pro}} por hora, sem limite diário, por {{prix_pro}} sem impostos por mês.',
      ].join('\n\n'),
      bouton: 'Passar para o Solo',
    },
    limite_appels_80: {
      sujet: 'Você usou 80 % das suas chamadas de hoje',
      corps: [
        'Olá,',
        'O espaço {{espace}} usou 80 % das {{limite}} chamadas à API que o plano Free permite por dia. Acima desse limite, as chamadas serão recusadas até a meia-noite, horário de Paris.',
        'O plano Solo permite {{limite_solo}} por dia, por {{prix_solo}} sem impostos por mês. O plano Pro permite {{limite_heure_pro}} por hora, sem limite diário, por {{prix_pro}} sem impostos por mês.',
      ].join('\n\n'),
      bouton: 'Passar para o Solo',
    },
    limite_appels_100: {
      sujet: 'Seu espaço atingiu o limite de chamadas de hoje',
      corps: [
        'Olá,',
        'O espaço {{espace}} atingiu as {{limite}} chamadas à API que o plano Free permite por dia. As chamadas são recusadas até a meia-noite, horário de Paris.',
        'O plano Solo permite {{limite_solo}} por dia, por {{prix_solo}} sem impostos por mês. O plano Pro permite {{limite_heure_pro}} por hora, sem limite diário, por {{prix_pro}} sem impostos por mês.',
      ].join('\n\n'),
      bouton: 'Passar para o Solo',
    },
    limite_appels_solo_80: {
      sujet: 'Você usou 80 % das suas chamadas de hoje',
      corps: [
        'Olá,',
        'O espaço {{espace}} usou 80 % das {{limite}} chamadas à API que o plano Solo permite por dia. Acima desse limite, as chamadas serão recusadas até a meia-noite, horário de Paris.',
        'O plano Pro permite {{limite_heure_pro}} por hora, sem limite diário, por {{prix_pro}} sem impostos por mês.',
      ].join('\n\n'),
      bouton: 'Ver os planos',
    },
    limite_appels_solo_100: {
      sujet: 'Seu espaço atingiu o limite de chamadas de hoje',
      corps: [
        'Olá,',
        'O espaço {{espace}} atingiu as {{limite}} chamadas à API que o plano Solo permite por dia. As chamadas são recusadas até a meia-noite, horário de Paris.',
        'O plano Pro permite {{limite_heure_pro}} por hora, sem limite diário, por {{prix_pro}} sem impostos por mês.',
      ].join('\n\n'),
      bouton: 'Ver os planos',
    },
    limite_appels_heure: {
      sujet: 'Seu espaço atingiu o limite de chamadas por hora',
      corps: [
        'Olá,',
        'O espaço {{espace}} atingiu as {{limite_heure}} chamadas à API que o plano Free permite por hora. As chamadas são recusadas até a hora seguinte.',
        'O plano Solo permite {{limite_heure_solo}} por hora e {{limite_jour_solo}} por dia, por {{prix_solo}} sem impostos por mês. O plano Pro permite {{limite_heure_pro}} por hora, sem limite diário, por {{prix_pro}} sem impostos por mês.',
      ].join('\n\n'),
      bouton: 'Passar para o Solo',
    },
    limite_appels_solo_heure: {
      sujet: 'Seu espaço atingiu o limite de chamadas por hora',
      corps: [
        'Olá,',
        'O espaço {{espace}} atingiu as {{limite_heure}} chamadas à API que o plano Solo permite por hora. As chamadas são recusadas até a hora seguinte.',
        'O plano Pro permite {{limite_heure_pro}} por hora, sem limite diário, por {{prix_pro}} sem impostos por mês.',
      ].join('\n\n'),
      bouton: 'Ver os planos',
    },
    limite_appels_mois_80: {
      sujet: 'Você usou 80 % das suas chamadas do mês',
      corps: [
        'Olá,',
        'O espaço {{espace}} usou 80 % das {{limite_mois}} chamadas à API que o plano Free permite por mês. Acima desse limite, as chamadas serão recusadas até o dia 1º do próximo mês.',
        'O plano Solo permite {{limite_mois_solo}} por mês, por {{prix_solo}} sem impostos por mês. O plano Pro permite {{limite_heure_pro}} por hora, sem limite diário nem mensal, por {{prix_pro}} sem impostos por mês.',
      ].join('\n\n'),
      bouton: 'Passar para o Solo',
    },
    limite_appels_mois_100: {
      sujet: 'Seu espaço atingiu o limite de chamadas do mês',
      corps: [
        'Olá,',
        'O espaço {{espace}} atingiu as {{limite_mois}} chamadas à API que o plano Free permite por mês. As chamadas são recusadas até o dia 1º do próximo mês.',
        'O plano Solo permite {{limite_mois_solo}} por mês, por {{prix_solo}} sem impostos por mês. O plano Pro permite {{limite_heure_pro}} por hora, sem limite diário nem mensal, por {{prix_pro}} sem impostos por mês.',
      ].join('\n\n'),
      bouton: 'Passar para o Solo',
    },
    limite_appels_mois_solo_80: {
      sujet: 'Você usou 80 % das suas chamadas do mês',
      corps: [
        'Olá,',
        'O espaço {{espace}} usou 80 % das {{limite_mois}} chamadas à API que o plano Solo permite por mês. Acima desse limite, as chamadas serão recusadas até o dia 1º do próximo mês.',
        'O plano Pro permite {{limite_heure_pro}} por hora, sem limite diário nem mensal, por {{prix_pro}} sem impostos por mês.',
      ].join('\n\n'),
      bouton: 'Ver os planos',
    },
    limite_appels_mois_solo_100: {
      sujet: 'Seu espaço atingiu o limite de chamadas do mês',
      corps: [
        'Olá,',
        'O espaço {{espace}} atingiu as {{limite_mois}} chamadas à API que o plano Solo permite por mês. As chamadas são recusadas até o dia 1º do próximo mês.',
        'O plano Pro permite {{limite_heure_pro}} por hora, sem limite diário nem mensal, por {{prix_pro}} sem impostos por mês.',
      ].join('\n\n'),
      bouton: 'Ver os planos',
    },
    conversations_bientot_effacees: {
      sujet: '{{conversations}} conversas serão apagadas da Messaging Me nos próximos {{horizon}} dias',
      corps: [
        'Olá,',
        'Pelo menos {{conversations}} conversas do espaço {{espace}} serão apagadas da Messaging Me nos próximos {{horizon}} dias: o plano Free guarda uma conversa por {{conservation}} dias após a última mensagem.',
        'Passe para o Pro agora e você as mantém: o histórico fica por {{conservation_pro}} dias, na Inbox e também para sua IA e suas ferramentas, por {{prix_pro}} sem impostos por mês.',
        'Seus contatos ficam e, se você também usa o WhatsApp no celular, nada é apagado lá.',
      ].join('\n\n'),
      bouton: 'Manter minhas conversas',
    },
    limite_contacts_80: {
      sujet: 'Você está perto do seu limite de contatos',
      corps: [
        'Olá,',
        'O espaço {{espace}} tem {{contacts}} dos {{limite}} contatos que o plano Free permite, incluindo os que escreveram para você primeiro. Acima desse limite, não será mais possível criar nem importar contatos, e um novo cliente que escrever para você não entrará na Messaging Me.',
        'O plano Pro permite {{limite_pro}}.',
      ].join('\n\n'),
      bouton: 'Ver os planos',
    },
    limite_contacts_solo_80: {
      sujet: 'Você está perto do seu limite de contatos',
      corps: [
        'Olá,',
        'O espaço {{espace}} tem {{contacts}} dos {{limite}} contatos que o plano Solo permite, incluindo os que escreveram para você primeiro. Acima desse limite, não será mais possível criar nem importar contatos, e um novo cliente que escrever para você não entrará na Messaging Me.',
        'O plano Pro permite {{limite_pro}}.',
      ].join('\n\n'),
      bouton: 'Ver os planos',
    },
    limite_contacts_100: {
      sujet: 'Limite atingido: seu espaço Free está cheio',
      corps: [
        'Olá,',
        'O espaço {{espace}} atingiu os {{limite}} contatos que o plano Free permite, incluindo os que escreveram para você primeiro: não é mais possível criar nem importar contatos, e um novo cliente que escreve para você não entra mais na Messaging Me (a mensagem dele não é registrada, e seus agentes de IA não respondem a ele).',
        'Passe para o Pro para gerenciar até {{limite_pro}}, na hora, ou exclua os contatos de que não precisa mais, pedindo à sua IA.',
      ].join('\n\n'),
      bouton: 'Passar para o Pro',
    },
    limite_contacts_solo_100: {
      sujet: 'Limite atingido: seu espaço Solo está cheio',
      corps: [
        'Olá,',
        'O espaço {{espace}} atingiu os {{limite}} contatos que o plano Solo permite, incluindo os que escreveram para você primeiro: não é mais possível criar nem importar contatos, e um novo cliente que escreve para você não entra mais na Messaging Me (a mensagem dele não é registrada, e seus agentes de IA não respondem a ele).',
        'Passe para o Pro para gerenciar até {{limite_pro}}, na hora, ou exclua os contatos de que não precisa mais, pedindo à sua IA.',
      ].join('\n\n'),
      bouton: 'Passar para o Pro',
    },
    limite_contacts_depassee: {
      sujet: 'Seu espaço Free tem contatos demais',
      corps: [
        'Olá,',
        'O espaço {{espace}} tem {{contacts}} contatos, para um limite de {{limite}} no plano Free (incluindo os que escreveram para você primeiro). Exclua pelo menos {{a_supprimer}} deles para voltar ao limite, e mais alguns para abrir espaço, pedindo à sua IA: enquanto o espaço estiver acima do limite, essas exclusões não têm teto por dia.',
        'Enquanto o espaço estiver cheio, nenhum contato pode ser criado ou importado, e um novo cliente que escreve para você não entra na Messaging Me (a mensagem dele não é registrada, e seus agentes de IA não respondem a ele). Seus contatos atuais escrevem para você e recebem suas mensagens como antes.',
        'Passe para o Pro para gerenciar até {{limite_pro}}, na hora.',
      ].join('\n\n'),
      bouton: 'Ver meu plano',
    },
    limite_contacts_solo_depassee: {
      sujet: 'Seu espaço Solo tem contatos demais',
      corps: [
        'Olá,',
        'O espaço {{espace}} tem {{contacts}} contatos, para um limite de {{limite}} no plano Solo (incluindo os que escreveram para você primeiro). Exclua pelo menos {{a_supprimer}} deles para voltar ao limite, e mais alguns para abrir espaço, pedindo à sua IA: enquanto o espaço estiver acima do limite, essas exclusões não têm teto por dia.',
        'Enquanto o espaço estiver cheio, nenhum contato pode ser criado ou importado, e um novo cliente que escreve para você não entra na Messaging Me (a mensagem dele não é registrada, e seus agentes de IA não respondem a ele). Seus contatos atuais escrevem para você e recebem suas mensagens como antes.',
        'Passe para o Pro para gerenciar até {{limite_pro}}, na hora.',
      ].join('\n\n'),
      bouton: 'Ver meu plano',
    },
    limite_contacts_pro_80: {
      sujet: 'Você está perto do seu limite de contatos',
      corps: [
        'Olá,',
        'O espaço {{espace}} tem {{contacts}} dos {{limite}} contatos que o plano Pro permite, incluindo os que escreveram para você primeiro. Acima desse limite, não será mais possível criar nem importar contatos, e um novo cliente que escrever para você não entrará na Messaging Me.',
        'Adicione {{contacts_pack}} contatos por {{prix_pack_mois}} sem impostos por mês ({{prix_pack_an}} sem impostos por ano com o plano Pro anual), em um clique na página Plano. O plano Business vai além: peça-o na mesma página.',
      ].join('\n\n'),
      bouton: 'Adicionar contatos',
    },
    limite_contacts_pro_100: {
      sujet: 'Limite atingido: seu espaço Pro está cheio',
      corps: [
        'Olá,',
        'O espaço {{espace}} atingiu os {{limite}} contatos que o plano Pro permite, incluindo os que escreveram para você primeiro: não é mais possível criar nem importar contatos, e um novo cliente que escreve para você não entra mais na Messaging Me (a mensagem dele não é registrada, e seus agentes de IA não respondem a ele).',
        'Adicione {{contacts_pack}} contatos por {{prix_pack_mois}} sem impostos por mês ({{prix_pack_an}} sem impostos por ano com o plano Pro anual), em um clique na página Plano: o limite aumenta assim que o pagamento é aceito. O plano Business vai além; você também pode excluir os contatos de que não precisa mais.',
      ].join('\n\n'),
      bouton: 'Adicionar contatos',
    },
    limite_contacts_business_80: {
      sujet: 'Você está perto do seu limite de contatos',
      corps: [
        'Olá,',
        'O espaço {{espace}} tem {{contacts}} dos {{limite}} contatos que o plano Business permite, incluindo os que escreveram para você primeiro. Acima desse limite, não será mais possível criar nem importar contatos, e um novo cliente que escrever para você não entrará na Messaging Me.',
        'O plano Enterprise define o número de contatos conforme a sua necessidade: peça-o na página Plano.',
      ].join('\n\n'),
      bouton: 'Ver os planos',
    },
    limite_contacts_business_100: {
      sujet: 'Limite atingido: seu espaço Business está cheio',
      corps: [
        'Olá,',
        'O espaço {{espace}} atingiu os {{limite}} contatos que o plano Business permite, incluindo os que escreveram para você primeiro: não é mais possível criar nem importar contatos, e um novo cliente que escreve para você não entra mais na Messaging Me (a mensagem dele não é registrada, e seus agentes de IA não respondem a ele).',
        'O plano Enterprise define o número de contatos conforme a sua necessidade: peça-o na página Plano, ou exclua os contatos de que não precisa mais.',
      ].join('\n\n'),
      bouton: 'Ver os planos',
    },
    limite_contacts_business_pack_80: {
      sujet: 'Você está perto do seu limite de contatos',
      corps: [
        'Olá,',
        'O espaço {{espace}} tem {{contacts}} dos {{limite}} contatos que o plano Business permite, incluindo os que escreveram para você primeiro. Acima desse limite, não será mais possível criar nem importar contatos, e um novo cliente que escrever para você não entrará na Messaging Me.',
        'Adicione {{contacts_pack}} contatos por {{prix_pack_mois}} sem impostos por mês, em um clique na página Plano.',
      ].join('\n\n'),
      bouton: 'Adicionar contatos',
    },
    limite_contacts_business_pack_100: {
      sujet: 'Limite atingido: seu espaço Business está cheio',
      corps: [
        'Olá,',
        'O espaço {{espace}} atingiu os {{limite}} contatos que o plano Business permite, incluindo os que escreveram para você primeiro: não é mais possível criar nem importar contatos, e um novo cliente que escreve para você não entra mais na Messaging Me (a mensagem dele não é registrada, e seus agentes de IA não respondem a ele).',
        'Adicione {{contacts_pack}} contatos por {{prix_pack_mois}} sem impostos por mês, em um clique na página Plano: o limite aumenta assim que o pagamento é aceito. Ou exclua os contatos de que não precisa mais.',
      ].join('\n\n'),
      bouton: 'Adicionar contatos',
    },
    espace_plein_entrant: {
      sujet: 'Seu espaço está cheio: um novo cliente não entrou',
      corps: [
        'Olá,',
        'Um novo cliente escreveu para você no WhatsApp, mas o espaço {{espace}} já tem os {{limite}} contatos que o plano permite: a mensagem não entrou na Messaging Me. Esse cliente não tem registro nem conversa, e seus agentes de IA não responderam a ele.',
        'Passe para o plano superior para receber todos os seus clientes, ou exclua os contatos de que não precisa mais, pedindo à sua IA.',
        'Este alerta é enviado no máximo uma vez por dia.',
      ].join('\n\n'),
      bouton: 'Ver os planos',
    },
    espace_plein_entrant_business: {
      sujet: 'Seu espaço está cheio: um novo cliente não entrou',
      corps: [
        'Olá,',
        'Um novo cliente escreveu para você no WhatsApp, mas o espaço {{espace}} já tem os {{limite}} contatos que o seu plano Business permite: a mensagem não entrou na Messaging Me. Esse cliente não tem registro nem conversa, e seus agentes de IA não responderam a ele.',
        'Adicione {{contacts_pack}} contatos por {{prix_pack_mois}} sem impostos por mês, em um clique na página Plano, ou exclua os contatos de que não precisa mais, pedindo à sua IA.',
        'Este alerta é enviado no máximo uma vez por dia.',
      ].join('\n\n'),
      bouton: 'Adicionar contatos',
    },
    limite_contacts_entreprise_80: {
      sujet: 'Você está perto do limite de contatos do seu contrato',
      corps: [
        'Olá,',
        'O espaço {{espace}} tem {{contacts}} dos {{limite}} contatos previstos no seu contrato Enterprise, incluindo os que escreveram para você primeiro.',
        'Para aumentar esse limite, fale conosco pelo Suporte do console: nós o ajustamos às suas necessidades.',
      ].join('\n\n'),
      bouton: 'Escrever para o Suporte',
    },
    limite_contacts_entreprise_100: {
      sujet: 'Limite atingido: seu espaço Enterprise está cheio',
      corps: [
        'Olá,',
        'O espaço {{espace}} atingiu os {{limite}} contatos previstos no seu contrato Enterprise, incluindo os que escreveram para você primeiro: não é mais possível criar nem importar contatos, e um novo cliente que escreve para você não entra mais na Messaging Me (a mensagem dele não é registrada, e seus agentes de IA não respondem a ele).',
        'Fale conosco pelo Suporte do console: nós aumentamos o seu limite.',
      ].join('\n\n'),
      bouton: 'Escrever para o Suporte',
    },
    limite_contacts_entreprise_remplacement: {
      sujet: 'Limite atingido: seus contatos mais antigos vão dar lugar aos novos',
      corps: [
        'Olá,',
        'O espaço {{espace}} atingiu os {{limite}} contatos previstos no seu contrato Enterprise, incluindo os que escreveram para você primeiro. A opção “Excluir os mais antigos quando o espaço estiver cheio” está ativada: a partir de agora, cada novo contato apaga o mais antigo, com a conversa, as mensagens e a análise dele. Isso é irreversível.',
        'Para manter todos os seus contatos, fale conosco pelo Suporte do console: nós aumentamos o seu limite.',
      ].join('\n\n'),
      bouton: 'Escrever para o Suporte',
    },
    espace_plein_entrant_entreprise: {
      sujet: 'Seu espaço está cheio: um novo cliente não entrou',
      corps: [
        'Olá,',
        'Um novo cliente escreveu para você no WhatsApp, mas o espaço {{espace}} já tem os {{limite}} contatos previstos no seu contrato Enterprise: a mensagem não entrou na Messaging Me. Esse cliente não tem registro nem conversa, e seus agentes de IA não responderam a ele.',
        'Fale conosco pelo Suporte do console: nós aumentamos o seu limite.',
        'Este alerta é enviado no máximo uma vez por dia.',
      ].join('\n\n'),
      bouton: 'Escrever para o Suporte',
    },
    transfert_equipe: {
      sujet: 'Uma conversa espera a sua equipe: {{contact}}',
      corps: [
        'Olá,',
        'A conversa com {{contact}} acaba de ser passada para a equipe do espaço {{espace}}: o contato espera uma resposta.',
        'Você pode responder livremente até {{fin_fenetre}}; depois disso, é preciso um modelo aprovado (um número vinculado pelo app WhatsApp Business não tem esse limite).',
      ].join('\n\n'),
      bouton: 'Abrir a conversa',
    },
    transfert_equipe_free: {
      sujet: 'Uma conversa espera a sua resposta: {{contact}}',
      corps: [
        'Olá,',
        'A conversa com {{contact}} acaba de ser passada para a equipe do espaço {{espace}}: o contato espera uma resposta.',
        'Responda pela sua IA, pedindo a ela as conversas que esperam uma resposta, ou pelo seu aplicativo. Nos dois casos, a resposta é livre até {{fin_fenetre}}; depois disso, é preciso um modelo aprovado (um número vinculado pelo app WhatsApp Business não tem esse limite).',
        'A Inbox do console, para responder em equipe, faz parte do plano Pro.',
      ].join('\n\n'),
      bouton: 'Ver o plano Pro',
    },
    transfert_equipe_site: {
      sujet: 'Um visitante do seu site espera a sua equipe: {{contact}}',
      corps: [
        'Olá,',
        'Um visitante do seu site ({{contact}}) espera uma resposta: a conversa dele acaba de ser passada para a equipe do espaço {{espace}}.',
        'Você pode responder a qualquer momento, pela sua IA ou pelo seu aplicativo: o Live Chat não tem o limite de 24 horas. Ele vai ler a sua resposta ali se ainda estiver no site; se não, na próxima visita.',
      ].join('\n\n'),
      bouton: 'Abrir a conversa',
    },
    bienvenue: {
      sujet: 'Boas-vindas à Messaging Me',
      corps: [
        'Olá,',
        'Seu espaço {{espace}} está pronto. Três etapas o colocam em funcionamento: conectar seu número do WhatsApp, construir um agente de IA a partir do seu site para que ele responda aos seus clientes, e colocar o botão do WhatsApp no seu site.',
        'Tudo pode ser feito pelo console, ou pedindo à sua IA: ela conhece cada etapa e retoma de onde você parou.',
      ].join('\n\n'),
      bouton: 'Abrir o console',
    },
    relance_numero: {
      sujet: 'Seu número do WhatsApp ainda não está conectado',
      corps: [
        'Olá,',
        'O espaço {{espace}} ainda não tem um número do WhatsApp. É a primeira etapa: sem número, seus clientes não podem escrever para você.',
        'Conecte seu próprio número, ou escolha um número fornecido pela Messaging Me em poucos minutos, na página “Conectar o WhatsApp” do console, ou peça à sua IA. O guia leva você ao caminho certo, em poucas perguntas.',
      ].join('\n\n'),
      bouton: 'Encontrar meu caminho',
    },
    relance_repondeur: {
      sujet: 'Seu número está conectado: quem responde aos seus clientes?',
      corps: [
        'Olá,',
        'O número do WhatsApp do espaço {{espace}} está conectado, mas não há nenhum atendimento automático em funcionamento: cada mensagem espera que alguém da sua equipe responda.',
        'Construa um agente de IA a partir do seu site em poucos minutos, ou peça à sua IA: seus clientes terão uma resposta a qualquer hora.',
      ].join('\n\n'),
      bouton: 'Construir um agente de IA',
    },
    relance_silence: {
      sujet: 'Seu número do WhatsApp ainda não recebeu nenhuma mensagem',
      corps: [
        'Olá,',
        'O número do WhatsApp do espaço {{espace}} está em serviço há uma semana, mas ainda não recebeu nem enviou nenhuma mensagem.',
        'Para que seus clientes escrevam para você, coloque o botão do WhatsApp no seu site, ou compartilhe seu número. Sua IA pode criar o botão e passar o código para você colar.',
      ].join('\n\n'),
      bouton: 'Colocar o botão do WhatsApp',
    },
    recap_semaine: {
      sujet: 'Sua semana no WhatsApp: {{messages_recus}} mensagens recebidas',
      corps: [
        'Olá,',
        'A semana de {{semaine_du}} no espaço {{espace}}:\n{{messages_recus}} mensagens recebidas, {{messages_envoyes}} enviadas, {{conversations}} conversas, {{demandes}} delas passadas para a sua equipe.\nCrédito de IA restante: {{credit}}.',
        'O plano Pro acrescenta as estatísticas detalhadas, a Inbox da equipe e os cenários, sem limite de modelos.',
      ].join('\n\n'),
      bouton: 'Ver os planos',
    },
    shopify_limite_contacts: {
      sujet: 'Alguns clientes da sua loja Shopify não recebem mais as mensagens',
      corps: [
        'Olá,',
        'O espaço {{espace}} atingiu o limite de contatos do plano: as mensagens de pedido da loja {{boutique}} não são mais enviadas aos novos clientes. Os clientes que já estão nos seus contatos continuam a recebê-las.',
        'Passe para um plano superior para que cada cliente volte a receber a confirmação.',
      ].join('\n\n'),
      bouton: 'Ver os planos',
    },
    woocommerce_limite_contacts: {
      sujet: 'Alguns clientes da sua loja WooCommerce não recebem mais as mensagens',
      corps: [
        'Olá,',
        'O espaço {{espace}} atingiu o limite de contatos do plano: as mensagens de pedido da loja {{boutique}} não são mais enviadas aos novos clientes. Os clientes que já estão nos seus contatos continuam a recebê-las.',
        'Passe para um plano superior para que cada cliente volte a receber a confirmação.',
      ].join('\n\n'),
      bouton: 'Ver os planos',
    },
    woocommerce_cles_refusees: {
      sujet: 'Sua loja WooCommerce está desconectada',
      corps: [
        'Olá,',
        'A loja {{boutique}} agora recusa as chaves do espaço {{espace}}: elas foram excluídas ou revogadas no WooCommerce. A loja está desconectada, e as mensagens de pedido dela não são mais enviadas.',
        'Para retomá-las, conecte a loja de novo em Ferramentas > Integrações > WooCommerce.',
      ].join('\n\n'),
      bouton: 'Conectar a loja de novo',
    },
    shopify_demande_donnees: {
      sujet: 'Um cliente da sua loja Shopify solicita os próprios dados',
      corps: [
        'Olá,',
        'O Shopify nos encaminha a solicitação de um cliente da loja {{boutique}} que quer conhecer os dados que você tem sobre ele. A solicitação, com o nome do cliente, está no painel de administração da sua loja.',
        'No espaço {{espace}}, o registro dele pode ser encontrado pelo número de telefone nos contatos do console, ou na sua IA com a ferramenta get_contact. Cabe a você responder a ele.',
      ].join('\n\n'),
      bouton: null,
    },
    scenario_programme_en_ligne: {
      sujet: 'Seu cenário “{{scenario}}” está no ar',
      corps: [
        'Olá,',
        'A Meta aprovou o modelo que você escreveu no cenário “{{scenario}}”: a versão que você publicou está no ar, e seus contatos já a recebem.',
      ].join('\n\n'),
      bouton: 'Abrir o cenário',
    },
    scenario_programme_refuse: {
      sujet: '“{{scenario}}” não entrou no ar',
      corps: [
        'Olá,',
        'A versão do cenário “{{scenario}}” que você publicou não entrou no ar: {{raison}}. Nada mudou para os seus contatos: a versão anterior continua funcionando.',
        'Corrija o bloco no construtor e publique de novo.',
      ].join('\n\n'),
      bouton: 'Corrigir o cenário',
    },
    application_numero_coupe: {
      sujet: 'O WhatsApp desativou seu número',
      corps: [
        'Olá,',
        'O WhatsApp desativou o número {{numero}}, vinculado ao espaço {{espace}} pelo app WhatsApp Business: nenhuma mensagem sai nem chega mais pela Messaging Me.',
        'Um número desativado pelo WhatsApp não pode mais ser vinculado. Pergunte à sua IA como continuar: outro número, ou a API oficial do WhatsApp com uma conta Meta Business.',
      ].join('\n\n'),
      bouton: null,
    },
    application_premiers_geles: {
      sujet: 'O WhatsApp recusou uma mensagem do seu número',
      corps: [
        'Olá,',
        'O WhatsApp recusou uma primeira mensagem do número {{numero}}, vinculado ao espaço {{espace}} pelo app WhatsApp Business. As primeiras mensagens desse número (Shopify, sua IA, a API) ficam suspensas por 72 horas.',
        'As respostas aos clientes que escrevem para você continuam sendo enviadas.',
      ].join('\n\n'),
      bouton: null,
    },
    application_appareil_retire: {
      sujet: 'Seu número do WhatsApp não está mais vinculado',
      corps: [
        'Olá,',
        'O número {{numero}} não está mais vinculado ao espaço {{espace}}: o aparelho Messaging Me foi removido pelo celular (WhatsApp Business, Aparelhos conectados). Nenhuma mensagem sai nem chega mais pela Messaging Me.',
        'Para vinculá-lo de novo, peça à sua IA um novo link de conexão: basta escanear o QR code.',
      ].join('\n\n'),
      bouton: null,
    },
    application_en_sommeil: {
      sujet: 'Seu número do WhatsApp está em repouso',
      corps: [
        'Olá,',
        'O número {{numero}}, vinculado ao espaço {{espace}} pelo app WhatsApp Business, não recebe nem envia nenhuma mensagem há {{jours}} dias: a conexão dele foi colocada em repouso. Enquanto ele estiver em repouso, as mensagens que recebe não chegam à Messaging Me.',
        'Para reativá-lo, peça à sua IA um novo link de conexão.',
      ].join('\n\n'),
      bouton: null,
    },
    suivi_correction_prete: {
      sujet: 'Uma correção espera o seu clique no espaço {{espace}}',
      corps: [
        'Olá,',
        'Depois de uma publicação no espaço {{espace}}, nosso acompanhamento encontrou o que não funciona como previsto:',
        '{{defauts}}',
        'O assistente de IA do console preparou uma correção. Nada muda enquanto você não clicar: abra “Ver a correção”, leia o que ela faz e depois clique no botão da página.',
        'Esse botão vale até {{expire_le}}. Depois disso, peça a correção de novo ao assistente de IA do console.',
      ].join('\n\n'),
      bouton: 'Ver a correção',
    },
    suivi_sans_credit: {
      sujet: 'Não foi possível preparar uma correção: crédito de IA esgotado',
      corps: [
        'Olá,',
        'Depois de uma publicação no espaço {{espace}}, nosso acompanhamento encontrou o que não funciona como previsto:',
        '{{defauts}}',
        'O assistente de IA do console não conseguiu preparar a correção: o crédito de IA do espaço está esgotado. Recarregue-o em “Recarregar o crédito de IA” e depois peça a correção ao assistente de IA do console (“Ajuda” e depois “Receber orientação”, no canto superior direito de cada tela).',
      ].join('\n\n'),
      bouton: 'Recarregar o crédito de IA',
    },
    suivi_sans_correction: {
      sujet: 'Uma correção a retomar no espaço {{espace}}',
      corps: [
        'Olá,',
        'Depois de uma publicação no espaço {{espace}}, nosso acompanhamento encontrou o que não funciona como previsto:',
        '{{defauts}}',
        'O assistente de IA do console não conseguiu preparar a correção sozinho. Retome-a no console com o assistente (“Ajuda” e depois “Receber orientação”, no canto superior direito de cada tela), ou peça à sua IA.',
      ].join('\n\n'),
      bouton: 'Abrir o console',
    },
    suivi_sans_correction_claude: {
      sujet: 'Uma correção a pedir à sua IA no espaço {{espace}}',
      corps: [
        'Olá,',
        'Depois de uma publicação no espaço {{espace}}, nosso acompanhamento encontrou o que não funciona como previsto:',
        '{{defauts}}',
        'Peça a correção à sua IA: ela vai prepará-la com você, e você a publicará em um clique.',
      ].join('\n\n'),
      bouton: null,
    },
  },
  aide: {
    depannage: { libelle: 'Travou? Solução de problemas, passo a passo', page: 'https://app.messagingme.fr/pt/ajuda/resolver-problemas-de-conexao-do-numero/' },
    guide: { libelle: 'Conectar meu número: o guia, em poucas perguntas', page: 'https://app.messagingme.fr/pt/ajuda/guia-do-numero-whatsapp/' },
    application: { libelle: 'Manter meu app WhatsApp Business, passo a passo', page: 'https://app.messagingme.fr/pt/ajuda/manter-meu-app-whatsapp-business/' },
    agent: { libelle: 'Construir um agente de IA, passo a passo', page: 'https://app.messagingme.fr/pt/ajuda/criar-um-agente-de-ia/' },
    bulle: { libelle: 'Colocar um botão do WhatsApp no meu site, passo a passo', page: 'https://app.messagingme.fr/pt/ajuda/colocar-botao-whatsapp-no-meu-site/' },
    inbox: { libelle: 'Responder a um cliente na Inbox, passo a passo', page: 'https://app.messagingme.fr/pt/ajuda/responder-na-inbox/' },
    chezMeta: { libelle: 'O que é preciso na Meta, passo a passo', page: 'https://app.messagingme.fr/pt/ajuda/o-que-voce-precisa-na-meta/' },
    payerMeta: { libelle: 'Pagar a Meta: seu cartão ou a linha de crédito', page: 'https://app.messagingme.fr/pt/ajuda/pagar-a-meta-cadastrar-seu-cartao/' },
    offre: { libelle: 'Escolher meu plano: o que cada um inclui', page: 'https://app.messagingme.fr/pt/ajuda/escolher-meu-plano/' },
    shopify: { libelle: 'Conectar minha loja Shopify, passo a passo', page: 'https://app.messagingme.fr/pt/ajuda/conectar-minha-loja-shopify/' },
    blocTemplate: { libelle: 'O bloco “Enviar um modelo”, passo a passo', page: 'https://app.messagingme.fr/pt/ajuda/bloco-envio-de-modelo/' },
  },
};
