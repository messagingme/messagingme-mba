import type { TraductionsEmails } from '../traductions';

/** Les e-mails du produit en turc. La clé est celle du catalogue ; le lien du bouton vient de lui (`traductions.ts`). */
export const TR: TraductionsEmails = {
  emails: {
    credit_epuise: {
      sujet: 'Yapay zeka krediniz bitti: yapay zeka temsilcileriniz artık yanıt vermiyor',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanının yapay zeka kredisi bitti. Otomatik yanıtlayıcı dahil yapay zeka temsilcileriniz artık yanıt vermiyor: üstlenecekleri mesajlar, ekibiniz için Inbox’taki “İşlem bekleyen” bölümüne düşüyor.',
        'Yeniden çalışmaları için konsoldan ya da yapay zekânızdan isteyerek kredi yükleyin.',
        'Bu uyarı günde en fazla bir kez gönderilir.',
      ].join('\n\n'),
      bouton: 'Yapay zeka kredisi yükle',
    },
    numero_suspendu_fin: {
      sujet: 'WhatsApp numaranız artık mesaj göndermiyor',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanına sağlanan WhatsApp numarasının aboneliği sona erdi: gönderimleri durduruldu (Inbox yanıtları, kampanyalar, senaryolar, yapay zeka temsilcileri ve API).',
        'Numara, {{date_liberation}} tarihine kadar çalışma alanınız için ayrılmış durumda. Numarayı korumak için bu tarihten önce konsolun “WhatsApp’ı bağla” sayfasından yeniden abone olun ya da yapay zekânızdan isteyin: aynı numarayı, hiçbir şeyi yeniden ayarlamadan geri alırsınız.',
        'Bu tarihten sonra numara serbest bırakılır ve geri verilemez.',
      ].join('\n\n'),
      bouton: '“WhatsApp’ı bağla” sayfasını aç',
    },
    numero_suspendu_impaye: {
      sujet: 'WhatsApp numaranız artık mesaj göndermiyor',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanına sağlanan WhatsApp numarasının abonelik yenilemesi 7 gündür ödenmedi: gönderimleri durduruldu (Inbox yanıtları, kampanyalar, senaryolar, yapay zeka temsilcileri ve API).',
        'Faturayı konsolun “WhatsApp’ı bağla” sayfasından (“Aboneliğimi yönet”) ödeyin ya da yapay zekânızdan isteyin: ödeme yapılır yapılmaz gönderimler devam eder.',
      ].join('\n\n'),
      bouton: '“WhatsApp’ı bağla” sayfasını aç',
    },
    numero_rappel_liberation: {
      sujet: 'WhatsApp numaranız {{date_liberation}} tarihinde serbest bırakılacak',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanına sağlanan WhatsApp numarasının aboneliği sona erdi ve numara {{date_liberation}} tarihinde serbest bırakılacak: çalışma alanınızdan çıkacak ve geri verilemeyecek.',
        'Numarayı korumak için bu tarihten önce konsolun “WhatsApp’ı bağla” sayfasından yeniden abone olun ya da yapay zekânızdan isteyin.',
      ].join('\n\n'),
      bouton: '“WhatsApp’ı bağla” sayfasını aç',
    },
    numero_libere: {
      sujet: 'WhatsApp numaranız serbest bırakıldı',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanına sağlanan WhatsApp numarasının aboneliği 7 gün önce sona erdi, bu nedenle numara serbest bırakıldı: artık çalışma alanınızda değil ve geri verilemez.',
        'WhatsApp ile devam etmek için konsolun “WhatsApp’ı bağla” sayfasından başka bir numara bağlayın.',
      ].join('\n\n'),
      bouton: '“WhatsApp’ı bağla” sayfasını aç',
    },
    aide_connexion: {
      sujet: 'WhatsApp numaranız henüz bağlanmadı',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanının numarasını bağlamaya başladınız ve yalnızca birkaç dakikalık iş kaldı. “WhatsApp’ı bağla” sayfasını yeniden açın.',
        'Bir ekranda mı takıldınız? Destek sayfasından bize bir ekran görüntüsü gönderin ({{lien_support}}), size yanıt verelim.',
      ].join('\n\n'),
      bouton: 'Bağlantıya devam et',
    },
    aide_connexion_perdue: {
      sujet: 'WhatsApp numaranız: bağlantının tamamlanması gerekiyor',
      corps: [
        'Merhaba,',
        'Meta’nın penceresi kapandı ya da sayfamızla bağlantısını kaybetti. Bu sık görülür ve siz hiçbir şeyi bozmadınız.',
        '“WhatsApp’ı bağla” sayfasını yeniden açın: Meta genellikle daha önce doldurduklarınızı hatırlar. Meta’nın son düğmesine basmadan hiçbir sayfayı kapatmayın: “Finish” ya da “Continue to feature setup” (adı değişebilir). Numaranız ancak bu tıklamadan sonra bağlanır; banka kartı bekleyebilir.',
      ].join('\n\n'),
      bouton: 'Bağlantıya devam et',
    },
    aide_connexion_code: {
      sujet: 'Meta’nın kodu: nasıl onaylanır',
      corps: [
        'Merhaba,',
        'Neredeyse bitirmiştiniz. Telefonunuzda WhatsApp Business uygulamasındaki “Facebook Business” mesajını açın, “Connect” düğmesine dokunun, ardından kodu tarayın ya da yapıştırın.',
        'Sonra Meta’ya dönün ve son düğmeye kadar ilerleyin: “Finish” ya da “Continue to feature setup” (adı değişebilir). Numaranız ancak bu tıklamadan sonra bağlanır; banka kartı bekleyebilir.',
      ].join('\n\n'),
      bouton: 'Bağlantıya devam et',
    },
    aide_connexion_compte: {
      sujet: 'Hangi Meta hesabını seçmelisiniz?',
      corps: [
        'Merhaba,',
        'İşletmeniz listede mi? Onu seçin. Değilse “Create a business portfolio” seçeneğini seçin ve işletmenizin adını yazın.',
        'Bu adımda banka kartı gerekmez.',
      ].join('\n\n'),
      bouton: 'Bağlantıya devam et',
    },
    aide_connexion_finie: {
      sujet: 'WhatsApp numaranız: Meta tarafında her şey tamam, geriye tek bir düğme kaldı',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanının numarası için Meta’daki adımları tamamladınız, ancak sayfamız bağlantının sonunu almadı: numaranız henüz bağlanmadı.',
        '“WhatsApp’ı bağla” sayfasını yeniden açın ve bağlantıya devam edin: Meta genellikle daha önce doldurduklarınızı hatırlar. Sayfa numaranızın bağlandığını bildirene kadar onu açık tutun.',
      ].join('\n\n'),
      bouton: 'Bağlantıya devam et',
    },
    coexistence_coupee: {
      sujet: 'WhatsApp numaranız artık Messaging Me üzerinden mesaj göndermiyor',
      corps: [
        'Merhaba,',
        'Meta, {{espace}} çalışma alanının {{numero}} numarası için WhatsApp Business uygulamanız ile Messaging Me arasındaki bağlantıyı kesti. {{cause}}',
        'O zamandan beri Messaging Me üzerinden hiçbir mesaj gitmiyor (Inbox yanıtları, kampanyalar, senaryolar, yapay zeka temsilcileri ve API) ve devam eden WhatsApp kampanyaları duraklatıldı.',
        'Bağlantıyı yeniden kurmak için telefonunuzda WhatsApp Business uygulamasını açın, ardından konsolun “WhatsApp’ı bağla” sayfasından ilk seferki gibi uygulamayı koruyarak yeniden bağlayın ya da yapay zekânızdan isteyin. Bağlantı geri gelir gelmez kampanyalar devam eder. Meta bu sırada yeni bir WhatsApp hesabı oluşturursa şablonlarınızı kontrol edin, ardından kampanyalarınızı kendiniz yeniden başlatın.',
      ].join('\n\n'),
      bouton: '“WhatsApp’ı bağla” sayfasını aç',
    },
    essai_rappel: {
      sujet: '{{formule}} planı denemeniz {{date_fin_essai}} tarihinde bitiyor',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanının ücretsiz {{formule}} planı denemesi {{date_fin_essai}} tarihinde bitiyor.',
        '{{formule}} planını korumak için konsolun “Plan” sayfasından ödeme yapın ya da yapay zekânızdan isteyin. Aksi hâlde çalışma alanınız bu tarihte Free planına döner: hiçbir şey silinmez ve planı ödediğinizde her şey yeniden açılır.',
      ].join('\n\n'),
      bouton: '{{formule}} planını öde',
    },
    essai_fini: {
      sujet: '{{formule}} planı denemeniz sona erdi',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanının ücretsiz {{formule}} planı denemesi sona erdi: çalışma alanınız Free planına döndü. Hiçbir şey silinmedi.',
        '{{formule}} planına geri dönmek için konsolun “Plan” sayfasından ödeme yapın ya da yapay zekânızdan isteyin: her şey hemen yeniden açılır.',
      ].join('\n\n'),
      bouton: '{{formule}} planını öde',
    },
    pro_suite_numero: {
      sujet: 'Pro planınız {{date_fin_pro}} tarihinde bitiyor: WhatsApp numaranız ne olacak?',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanının Pro planı {{date_fin_pro}} tarihinde bitiyor. Sağladığımız WhatsApp numarası bu plana dahildi.',
        'Bu tarihte numaranız sizde kalır: aylık ücreti KDV hariç {{prix_numero}} olur ve Pro planınızla aynı karttan tahsil edilir; hiçbir şeyi yeniden ayarlamanız gerekmez.',
        'Numarayı geri vermek isterseniz bunu konsolun “Plan” sayfasından seçin ya da yapay zekânızdan isteyin: gönderimleri Pro planının bitiminde durur, numara 7 gün sonra serbest bırakılır.',
      ].join('\n\n'),
      bouton: '“Plan” sayfasını aç',
    },
    credit_bas: {
      sujet: 'Yapay zeka krediniz bitmek üzere: kalan {{solde}}',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanının yapay zeka kredisi 0,50 € altına düştü: kalan {{solde}}. Kredi sıfırlandığında, otomatik yanıtlayıcı dahil yapay zeka temsilcileriniz yanıt vermeyi bırakır ve mesajlar Inbox’taki “İşlem bekleyen” bölümüne düşer.',
        'Kesintisiz devam etmeleri için konsoldan ya da yapay zekânızdan isteyerek şimdi kredi yükleyin.',
      ].join('\n\n'),
      bouton: 'Yapay zeka kredisi yükle',
    },
    credit_whatsapp_bas: {
      sujet: 'Kredi hattınız bitmek üzere: kalan {{solde}}',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanının kredi hattı bakiyesi 10 € altına düştü: kalan {{solde}}. Bakiye sıfırlandığında, müşterilerinize verilen yanıtlar dahil numaranızdan hiçbir WhatsApp mesajı gitmez ve kampanyalarınız duraklatılır.',
        'Mesajlarınızın gitmeye devam etmesi için konsoldan ya da yapay zekânızdan isteyerek şimdi kredi yükleyin.',
      ].join('\n\n'),
      bouton: 'Kredi hattına yükleme yap',
    },
    credit_whatsapp_epuise: {
      sujet: 'Kredi hattınız bitti: WhatsApp mesajlarınız artık gitmiyor',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanının kredi hattı bitti. Müşterilerinize verilen yanıtlar dahil numaranızdan artık hiçbir WhatsApp mesajı gitmiyor: kampanyalarınız duraklatıldı ve otomatik yanıtlayıcının üstleneceği konuşmalar Inbox’taki “İşlem bekleyen” bölümüne düşüyor.',
        'Konsoldan ya da yapay zekânızdan isteyerek kredi hattına yükleme yapın: kampanyalarınız kendiliğinden devam eder.',
        'Bu uyarı günde en fazla bir kez gönderilir.',
      ].join('\n\n'),
      bouton: 'Kredi hattına yükleme yap',
    },
    budget_messages_seuil: {
      sujet: 'WhatsApp mesaj bütçesi: %80 seviyesine ulaşıldı',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanının WhatsApp mesajları, KDV hariç {{budget}} tutarındaki aylık bütçesinin %80 seviyesine ulaştı (Meta’nın en yüksek tarifesiyle hesaplanır). Bütçeye ulaşıldığında Messaging Me, Meta’nın ücretlendirdiği mesajları ayın 1’ine kadar göndermez. Az önce yazan bir müşteriye verilen yanıt gibi Meta’nın ücretlendirmediği mesajlar gitmeye devam eder.',
        'Bütçeyi artırmak için yapay zekânızdan isteyin.',
      ].join('\n\n'),
      bouton: null,
    },
    budget_messages_atteint: {
      sujet: 'WhatsApp mesaj bütçesine ulaşıldı: ücretli mesajlar durdu',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanı, KDV hariç {{budget}} tutarındaki aylık WhatsApp mesaj bütçesine ulaştı. Messaging Me, Meta’nın ücretlendirdiği mesajları ayın 1’ine kadar artık göndermiyor: kampanyalarınız burada durur ve kalan alıcılara gönderim yapılmaz. Az önce yazan bir müşteriye verilen yanıt gibi Meta’nın ücretlendirmediği mesajlar gitmeye devam eder.',
        'Bütçeyi artırmak için yapay zekânızdan isteyin. Bu uyarı ayda ve bütçe tutarı başına en fazla bir kez gönderilir.',
      ].join('\n\n'),
      bouton: null,
    },
    paiement_refuse_numero: {
      sujet: 'WhatsApp numaranızın ödemesi başarısız oldu',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanına sağlanan WhatsApp numarasının yenileme ödemesi başarısız oldu. Ödeme sağlayıcımız önümüzdeki günlerde yeniden deneyecek.',
        'Ödeme yapılmazsa numaranın gönderimleri {{date_coupure}} tarihinde durur (Inbox yanıtları, kampanyalar, senaryolar, yapay zeka temsilcileri ve API). Kartınızı konsolun “WhatsApp’ı bağla” sayfasından (“Aboneliğimi yönet”) güncelleyin ya da yapay zekânızdan isteyin.',
      ].join('\n\n'),
      bouton: 'Kartımı güncelle',
    },
    paiement_refuse_pro: {
      sujet: 'Pro planınızın ödemesi başarısız oldu',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanının Pro planı yenileme ödemesi başarısız oldu. Ödeme sağlayıcımız önümüzdeki günlerde yeniden deneyecek.',
        'Ödeme yapılmazsa çalışma alanı, sınırlarıyla birlikte Free planına döner. Kartınızı konsolun “Plan” sayfasından güncelleyin ya da yapay zekânızdan isteyin.',
      ].join('\n\n'),
      bouton: 'Kartımı güncelle',
    },
    agence_credit_bientot: {
      sujet: 'Ajansınızın kredisini {{date_echeance}} tarihinden önce yükleyin',
      corps: [
        'Merhaba,',
        'Ajansınızın ({{espace}} çalışma alanı) kredisi {{date_echeance}} tarihinden itibaren yenilenecekleri karşılamıyor: önümüzdeki ay için KDV hariç {{manque}} eksik.',
        'Yükleme yapılmazsa artık karşılanmayan müşteriler yenileme tarihlerinde Free planına geçer ve seçenekleriniz durur. Hiçbir şey silinmez. “Faturalandırma” sekmesinden yükleyin.',
      ].join('\n\n'),
      bouton: 'Kredimi yükle',
    },
    credit_whatsapp_bas_client: {
      sujet: '{{client}}: kredi hattı bitmek üzere',
      corps: [
        'Merhaba,',
        'Müşteriniz {{client}} için kredi hattı bakiyesi 10 €’nun altına düştü: {{solde}} kaldı. Sıfıra ulaştığında, müşterilerine verilen yanıtlar dahil numarasından hiçbir WhatsApp mesajı gitmeyecek ve kampanyaları duraklatılacak.',
        '“Müşteriler”, “Yönet” bölümünden yükleme yapın.',
      ].join('\n\n'),
      bouton: 'Bu müşteri için yükleme yap',
    },
    credit_whatsapp_epuise_client: {
      sujet: '{{client}}: WhatsApp mesajları artık gitmiyor',
      corps: [
        'Merhaba,',
        'Müşteriniz {{client}} için kredi hattı bitti. Müşterilerine verilen yanıtlar dahil numarasından artık hiçbir WhatsApp mesajı gitmiyor ve kampanyaları duraklatıldı.',
        '“Müşteriler”, “Yönet” bölümünden yükleme yapın: kampanyaları kendiliğinden devam eder.',
        'Bu uyarı günde en fazla bir kez gönderilir.',
      ].join('\n\n'),
      bouton: 'Bu müşteri için yükleme yap',
    },
    agence_credit_insuffisant: {
      sujet: 'Kredi yetersiz: ajansınızın bazı müşterileri Free planında',
      corps: [
        'Merhaba,',
        'Ajansınızın ({{espace}} çalışma alanı) kredisi artık tüm müşterilerinizi ödemeye yetmiyor. Sınırlarıyla birlikte Free planına geçenler: {{clients}}.',
        'Hiçbir şey silinmez. Yükleme yaptığınız anda her biri, hiçbir şeyi yeniden yapmadan planına kavuşur.',
      ].join('\n\n'),
      bouton: 'Kredimi yükle',
    },
    paiement_refuse_solo: {
      sujet: 'Solo planınızın ödemesi başarısız oldu',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanının Solo planı yenileme ödemesi başarısız oldu. Ödeme sağlayıcımız önümüzdeki günlerde yeniden deneyecek.',
        'Ödeme yapılmazsa çalışma alanı, sınırlarıyla birlikte Free planına döner. Kartınızı konsolun “Plan” sayfasından güncelleyin ya da yapay zekânızdan isteyin.',
      ].join('\n\n'),
      bouton: 'Kartımı güncelle',
    },
    paiement_refuse_pro_option: {
      sujet: 'Pro planınızın ödemesi başarısız oldu',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanının Pro planı yenileme ödemesi başarısız oldu. Ödeme sağlayıcımız önümüzdeki günlerde yeniden deneyecek.',
        'Ödeme yapılmazsa çalışma alanı, sınırlarıyla birlikte Free planına döner ve Kredi hattı seçeneği de onunla birlikte durur: seçeneğe bağlı numaraların WhatsApp mesajları, müşterilerinize verilen yanıtlar dahil, kesilir. Kredi hattı bakiyesi korunur. Kartınızı konsolun “Plan” sayfasından güncelleyin ya da yapay zekânızdan isteyin.',
      ].join('\n\n'),
      bouton: 'Kartımı güncelle',
    },
    paiement_refuse_option_wa: {
      sujet: 'Kredi hattı seçeneğinizin ödemesi başarısız oldu',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanının Kredi hattı seçeneği yenileme ödemesi başarısız oldu. Ödeme sağlayıcımız önümüzdeki günlerde yeniden deneyecek.',
        'Ödeme yapılmazsa seçeneğe bağlı numaraların WhatsApp mesajları, müşterilerinize verilen yanıtlar dahil, durur. Kartınızı konsolun “Plan” sayfasındaki Kredi hattı sekmesinden güncelleyin.',
      ].join('\n\n'),
      bouton: 'Kartımı güncelle',
    },
    option_wa_sans_droit: {
      sujet: 'Kredi hattı seçeneğiniz iptal edildi',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanının Kredi hattı seçeneği, çalışma alanının planı bu seçeneği artık kapsamazken ödendi; örneğin bir Pro planı denemesi bittikten sonra. Seçeneği iptal ettik: numaraları kredi hattı üzerinden gönderim yapmıyor.',
        'Bu ödemeyle ilgili her sorunuz için konsolun Destek sayfasından bize ulaşın.',
      ].join('\n\n'),
      bouton: 'Planımı görüntüle',
    },
    ligne_credit_disponible: {
      sujet: 'WhatsApp mesajlarınızı Messaging Me’ye ödeyin',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanının planı etkin: artık WhatsApp mesajlarınızı, Meta’da kart olmadan, Messaging Me’ye ödeyebilirsiniz; numara başına aylık KDV hariç {{prix_ligne}}.',
        'WhatsApp Business uygulaması olmadan bağlanan bir numara konuşmalarını korur, şablonları kopyalanır ve bunların kalite puanı sıfırdan başlar; uygulamayı koruyan bir numara Meta’daki kartınızla devam eder.',
      ].join('\n\n'),
      bouton: 'Seçeneği al',
    },
    annonce_solo: {
      sujet: 'Yeni: Messaging Me konsolu aylık KDV hariç {{prix_solo_mois}}',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanı Free planında. Bugün Solo planını açıyoruz: bir kişilik Messaging Me konsolu, aylık KDV hariç {{prix_solo_mois}} ya da yıllık KDV hariç {{prix_solo_an}}.',
        'Müşterilerinize Inbox’tan yanıt verir, senaryolarınızı oluşturur, istatistiklerinizi izlersiniz; yardımcı da yapay zeka temsilcinizi sizinle birlikte oluşturur. 100 yerine 250 kişi hakkınız olur ve widget’ınızda artık Messaging Me ibaresi görünmez.',
        'Solo, Plan sayfasından tek tıkla, deneme süresi olmadan alınır. Ekipler için Pro planı aynı yerde açık.',
      ].join('\n\n'),
      bouton: 'Solo planını görüntüle',
    },
    annonce_plusieurs_numeros: {
      sujet: 'Yeni: Solo planıyla iki, Pro planıyla dört WhatsApp numarası',
      corps: [
        'Merhaba,',
        'Başka bir şehir ya da başka bir iş için ikinci bir WhatsApp numaranız mı var? Artık tek bir planla ve ek ücret olmadan ilk numaranıza eklenebilir.',
        'Solo planı 2 numarayı ve toplam 250 kişiyi kapsar; aylık KDV hariç {{prix_solo}}. Pro planı 4 numarayı ve toplam 1.000 kişiyi kapsar; aylık KDV hariç {{prix_pro}}. Her numara kendi konuşmalarını korur.',
        'Planınızı seçin, ardından konsolun Destek sayfasından bize yazın: ikinci numaranızı sizin için biz bağlarız.',
      ].join('\n\n'),
      bouton: 'Planları görüntüle',
    },
    ligne_credit_sur_demande: {
      sujet: 'WhatsApp mesajlarınızı Messaging Me’ye ödeyin',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanının planı etkin: WhatsApp mesajlarınızı, Meta’da kart olmadan, Messaging Me’ye ödeyebilirsiniz; numara başına aylık KDV hariç {{prix_ligne}}. Kredi hattı talep üzerine açılır: konsolun Destek sayfasından bize yazın.',
        'WhatsApp Business uygulaması olmadan bağlanan bir numara konuşmalarını korur, şablonları kopyalanır ve bunların kalite puanı sıfırdan başlar; uygulamayı koruyan bir numara Meta’daki kartınızla devam eder.',
      ].join('\n\n'),
      bouton: 'Desteğe yaz',
    },
    option_wa_arretee: {
      sujet: 'Kredi hattı üzerinden gönderimleriniz durdu',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanının Kredi hattı seçeneği sona erdi: kredi hattı üzerinden gönderimleriniz durdu, bakiyeniz korunuyor.',
        'Yeniden göndermek için seçeneği tekrar alın ya da numaranızı Meta’daki kartınızla bağlayın.',
      ].join('\n\n'),
      bouton: 'WhatsApp’ı bağla',
    },
    limite_modeles_80: {
      sujet: 'Bu ayın şablonlarının %80 kadarını gönderdiniz',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanı, Free planının bu ay izin verdiği {{limite}} WhatsApp şablonunun %80 kadarını gönderdi. Bu sınır aşıldığında şablon gönderimleri gelecek aya kadar reddedilir; müşterinin mesajından sonraki 24 saat içindeki yanıtlar yine mümkündür.',
        'Pro planında böyle bir sınır yoktur.',
      ].join('\n\n'),
      bouton: 'Planları görüntüle',
    },
    limite_modeles_solo_80: {
      sujet: 'Bu ayın şablonlarının %80 kadarını gönderdiniz',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanı, Solo planının bu ay izin verdiği {{limite}} WhatsApp şablonunun %80 kadarını gönderdi. Bu sınır aşıldığında şablon gönderimleri gelecek aya kadar reddedilir; müşterinin mesajından sonraki 24 saat içindeki yanıtlar yine mümkündür.',
        'Pro planında böyle bir sınır yoktur.',
      ].join('\n\n'),
      bouton: 'Planları görüntüle',
    },
    limite_modeles_100: {
      sujet: 'Sınıra ulaşıldı: WhatsApp şablonlarınız bu ay artık gitmiyor',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanı, Free planının bu ay izin verdiği {{limite}} WhatsApp şablonunu gönderdi: şablon gönderimleri (kampanyalar, hatırlatmalar, senaryolar) gelecek aya kadar reddediliyor. Müşterinin mesajından sonraki 24 saat içindeki yanıtlar yine mümkündür.',
        'Bu sınır olmadan hemen göndermek için Pro planına geçin.',
      ].join('\n\n'),
      bouton: 'Pro planına geç',
    },
    limite_modeles_solo_100: {
      sujet: 'Sınıra ulaşıldı: WhatsApp şablonlarınız bu ay artık gitmiyor',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanı, Solo planının bu ay izin verdiği {{limite}} WhatsApp şablonunu gönderdi: şablon gönderimleri (kampanyalar, hatırlatmalar, senaryolar) gelecek aya kadar reddediliyor. Müşterinin mesajından sonraki 24 saat içindeki yanıtlar yine mümkündür.',
        'Bu sınır olmadan hemen göndermek için Pro planına geçin.',
      ].join('\n\n'),
      bouton: 'Pro planına geç',
    },
    annonce_plafond_appels: {
      sujet: '{{date}} tarihinden itibaren Free planında saatte {{limite_heure}}, günde {{limite_jour}} çağrı',
      corps: [
        'Merhaba,',
        '{{date}} tarihinden itibaren Free planı, API’mize saatte {{limite_heure}}, günde {{limite_jour}} çağrıya izin verir. Bu sınırın üzerindeki çağrılar bir sonraki saate veya Paris saatiyle gece yarısına kadar reddedilecektir.',
        'Kesintisiz devam etmek için Solo planı saatte {{limite_heure_solo}}, günde {{limite_jour_solo}} çağrıya izin verir; aylık KDV hariç {{prix_solo}}. Pro planı saatte {{limite_heure_pro}} çağrıya izin verir ve günlük sınırı yoktur; aylık KDV hariç {{prix_pro}}.',
      ].join('\n\n'),
      bouton: 'Solo planına geç',
    },
    limite_appels_80: {
      sujet: 'Bugünkü çağrılarınızın %80’ini kullandınız',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanı, Free planının günde izin verdiği {{limite}} API çağrısının %80’ini kullandı. Bu sınırın üzerindeki çağrılar, Paris saatiyle gece yarısına kadar reddedilecektir.',
        'Solo planı günde {{limite_solo}} çağrıya izin verir; aylık KDV hariç {{prix_solo}}. Pro planı saatte {{limite_heure_pro}} çağrıya izin verir ve günlük sınırı yoktur; aylık KDV hariç {{prix_pro}}.',
      ].join('\n\n'),
      bouton: 'Solo planına geç',
    },
    limite_appels_100: {
      sujet: 'Çalışma alanınız bugünkü çağrı sınırına ulaştı',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanı, Free planının günde izin verdiği {{limite}} API çağrısına ulaştı. Çağrılar, Paris saatiyle gece yarısına kadar reddediliyor.',
        'Solo planı günde {{limite_solo}} çağrıya izin verir; aylık KDV hariç {{prix_solo}}. Pro planı saatte {{limite_heure_pro}} çağrıya izin verir ve günlük sınırı yoktur; aylık KDV hariç {{prix_pro}}.',
      ].join('\n\n'),
      bouton: 'Solo planına geç',
    },
    limite_appels_solo_80: {
      sujet: 'Bugünkü çağrılarınızın %80’ini kullandınız',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanı, Solo planının günde izin verdiği {{limite}} API çağrısının %80’ini kullandı. Bu sınırın üzerindeki çağrılar, Paris saatiyle gece yarısına kadar reddedilecektir.',
        'Pro planı saatte {{limite_heure_pro}} çağrıya izin verir ve günlük sınırı yoktur; aylık KDV hariç {{prix_pro}}.',
      ].join('\n\n'),
      bouton: 'Planları görüntüle',
    },
    limite_appels_solo_100: {
      sujet: 'Çalışma alanınız bugünkü çağrı sınırına ulaştı',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanı, Solo planının günde izin verdiği {{limite}} API çağrısına ulaştı. Çağrılar, Paris saatiyle gece yarısına kadar reddediliyor.',
        'Pro planı saatte {{limite_heure_pro}} çağrıya izin verir ve günlük sınırı yoktur; aylık KDV hariç {{prix_pro}}.',
      ].join('\n\n'),
      bouton: 'Planları görüntüle',
    },
    limite_appels_heure: {
      sujet: 'Çalışma alanınız saatlik çağrı sınırına ulaştı',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanı, Free planının saatte izin verdiği {{limite_heure}} API çağrısına ulaştı. Çağrılar bir sonraki saate kadar reddediliyor.',
        'Solo planı saatte {{limite_heure_solo}}, günde {{limite_jour_solo}} çağrıya izin verir; aylık KDV hariç {{prix_solo}}. Pro planı saatte {{limite_heure_pro}} çağrıya izin verir ve günlük sınırı yoktur; aylık KDV hariç {{prix_pro}}.',
      ].join('\n\n'),
      bouton: 'Solo planına geç',
    },
    limite_appels_solo_heure: {
      sujet: 'Çalışma alanınız saatlik çağrı sınırına ulaştı',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanı, Solo planının saatte izin verdiği {{limite_heure}} API çağrısına ulaştı. Çağrılar bir sonraki saate kadar reddediliyor.',
        'Pro planı saatte {{limite_heure_pro}} çağrıya izin verir ve günlük sınırı yoktur; aylık KDV hariç {{prix_pro}}.',
      ].join('\n\n'),
      bouton: 'Planları görüntüle',
    },
    limite_appels_mois_80: {
      sujet: 'Bu ayki çağrılarınızın %80’ini kullandınız',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanı, Free planının ayda izin verdiği {{limite_mois}} API çağrısının %80’ini kullandı. Bu sınırın üzerindeki çağrılar gelecek ayın 1’ine kadar reddedilecektir.',
        'Solo planı ayda {{limite_mois_solo}} çağrıya izin verir; aylık KDV hariç {{prix_solo}}. Pro planı saatte {{limite_heure_pro}} çağrıya izin verir, günlük ve aylık sınırı yoktur; aylık KDV hariç {{prix_pro}}.',
      ].join('\n\n'),
      bouton: 'Solo planına geç',
    },
    limite_appels_mois_100: {
      sujet: 'Çalışma alanınız bu ayki çağrı sınırına ulaştı',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanı, Free planının ayda izin verdiği {{limite_mois}} API çağrısına ulaştı. Çağrılar gelecek ayın 1’ine kadar reddediliyor.',
        'Solo planı ayda {{limite_mois_solo}} çağrıya izin verir; aylık KDV hariç {{prix_solo}}. Pro planı saatte {{limite_heure_pro}} çağrıya izin verir, günlük ve aylık sınırı yoktur; aylık KDV hariç {{prix_pro}}.',
      ].join('\n\n'),
      bouton: 'Solo planına geç',
    },
    limite_appels_mois_solo_80: {
      sujet: 'Bu ayki çağrılarınızın %80’ini kullandınız',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanı, Solo planının ayda izin verdiği {{limite_mois}} API çağrısının %80’ini kullandı. Bu sınırın üzerindeki çağrılar gelecek ayın 1’ine kadar reddedilecektir.',
        'Pro planı saatte {{limite_heure_pro}} çağrıya izin verir, günlük ve aylık sınırı yoktur; aylık KDV hariç {{prix_pro}}.',
      ].join('\n\n'),
      bouton: 'Planları görüntüle',
    },
    limite_appels_mois_solo_100: {
      sujet: 'Çalışma alanınız bu ayki çağrı sınırına ulaştı',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanı, Solo planının ayda izin verdiği {{limite_mois}} API çağrısına ulaştı. Çağrılar gelecek ayın 1’ine kadar reddediliyor.',
        'Pro planı saatte {{limite_heure_pro}} çağrıya izin verir, günlük ve aylık sınırı yoktur; aylık KDV hariç {{prix_pro}}.',
      ].join('\n\n'),
      bouton: 'Planları görüntüle',
    },
    conversations_bientot_effacees: {
      sujet: '{{conversations}} konuşma {{horizon}} gün içinde Messaging Me’den silinecek',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanındaki en az {{conversations}} konuşma önümüzdeki {{horizon}} gün içinde Messaging Me’den silinecek: Free planı bir konuşmayı son mesajından sonra {{conservation}} gün saklar.',
        'Hemen Pro planına geçin, konuşmalarınız kalsın: geçmiş {{conservation_pro}} gün boyunca hem Inbox’ta hem de yapay zekânız ve araçlarınız için saklanır; aylık KDV hariç {{prix_pro}}.',
        'Kişileriniz kalır; WhatsApp’ı telefonunuzda da kullanıyorsanız orada hiçbir şey silinmez.',
      ].join('\n\n'),
      bouton: 'Konuşmalarımı sakla',
    },
    limite_contacts_80: {
      sujet: 'Kişi sınırınıza yaklaştınız',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanı, size ilk yazanlar dahil, Free planının izin verdiği {{limite}} kişiden {{contacts}} kişiye ulaştı. Bu sınır aşıldığında kişi oluşturmak ya da içe aktarmak mümkün olmaz ve size yazan yeni bir müşteri Messaging Me’ye girmez.',
        'Pro planının izin verdiği kişi sayısı: {{limite_pro}}.',
      ].join('\n\n'),
      bouton: 'Planları görüntüle',
    },
    limite_contacts_solo_80: {
      sujet: 'Kişi sınırınıza yaklaştınız',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanı, size ilk yazanlar dahil, Solo planının izin verdiği {{limite}} kişiden {{contacts}} kişiye ulaştı. Bu sınır aşıldığında kişi oluşturmak ya da içe aktarmak mümkün olmaz ve size yazan yeni bir müşteri Messaging Me’ye girmez.',
        'Pro planının izin verdiği kişi sayısı: {{limite_pro}}.',
      ].join('\n\n'),
      bouton: 'Planları görüntüle',
    },
    limite_contacts_100: {
      sujet: 'Sınıra ulaşıldı: Free çalışma alanınız dolu',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanı, size ilk yazanlar dahil, Free planının izin verdiği {{limite}} kişiye ulaştı: kişi oluşturmak ya da içe aktarmak reddediliyor ve size yazan yeni bir müşteri artık Messaging Me’ye girmiyor (mesajı burada kaydedilmiyor ve yapay zeka temsilcileriniz ona yanıt vermiyor).',
        'Hemen Pro planına geçerek kişi sınırınızı yükseltin (Pro planının sınırı: {{limite_pro}}) ya da artık ihtiyaç duymadığınız kişileri silmesini yapay zekânızdan isteyin.',
      ].join('\n\n'),
      bouton: 'Pro planına geç',
    },
    limite_contacts_solo_100: {
      sujet: 'Sınıra ulaşıldı: Solo çalışma alanınız dolu',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanı, size ilk yazanlar dahil, Solo planının izin verdiği {{limite}} kişiye ulaştı: kişi oluşturmak ya da içe aktarmak reddediliyor ve size yazan yeni bir müşteri artık Messaging Me’ye girmiyor (mesajı burada kaydedilmiyor ve yapay zeka temsilcileriniz ona yanıt vermiyor).',
        'Hemen Pro planına geçerek kişi sınırınızı yükseltin (Pro planının sınırı: {{limite_pro}}) ya da artık ihtiyaç duymadığınız kişileri silmesini yapay zekânızdan isteyin.',
      ].join('\n\n'),
      bouton: 'Pro planına geç',
    },
    limite_contacts_depassee: {
      sujet: 'Free çalışma alanınızda çok fazla kişi var',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanında {{contacts}} kişi var; Free planının sınırı ise {{limite}} (size ilk yazanlar dahil). Sınıra dönmek için en az {{a_supprimer}} kişiyi, yer açmak için de birkaç kişiyi daha silmesini yapay zekânızdan isteyin: çalışma alanı sınırının üzerinde olduğu sürece bu silmelerde günlük üst sınır yoktur.',
        'Çalışma alanı dolu olduğu sürece hiçbir kişi oluşturulamaz ya da içe aktarılamaz ve size yazan yeni bir müşteri Messaging Me’ye girmez (mesajı burada kaydedilmez ve yapay zeka temsilcileriniz ona yanıt vermez). Mevcut kişileriniz eskisi gibi size yazar ve mesajlarınızı alır.',
        'Hemen Pro planına geçerek kişi sınırınızı yükseltin (Pro planının sınırı: {{limite_pro}}).',
      ].join('\n\n'),
      bouton: 'Planımı görüntüle',
    },
    limite_contacts_solo_depassee: {
      sujet: 'Solo çalışma alanınızda çok fazla kişi var',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanında {{contacts}} kişi var; Solo planının sınırı ise {{limite}} (size ilk yazanlar dahil). Sınıra dönmek için en az {{a_supprimer}} kişiyi, yer açmak için de birkaç kişiyi daha silmesini yapay zekânızdan isteyin: çalışma alanı sınırının üzerinde olduğu sürece bu silmelerde günlük üst sınır yoktur.',
        'Çalışma alanı dolu olduğu sürece hiçbir kişi oluşturulamaz ya da içe aktarılamaz ve size yazan yeni bir müşteri Messaging Me’ye girmez (mesajı burada kaydedilmez ve yapay zeka temsilcileriniz ona yanıt vermez). Mevcut kişileriniz eskisi gibi size yazar ve mesajlarınızı alır.',
        'Hemen Pro planına geçerek kişi sınırınızı yükseltin (Pro planının sınırı: {{limite_pro}}).',
      ].join('\n\n'),
      bouton: 'Planımı görüntüle',
    },
    limite_contacts_pro_80: {
      sujet: 'Kişi sınırınıza yaklaştınız',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanı, size ilk yazanlar dahil, Pro planının izin verdiği {{limite}} kişiden {{contacts}} kişiye ulaştı. Bu sınır aşıldığında kişi oluşturmak ya da içe aktarmak mümkün olmaz ve size yazan yeni bir müşteri Messaging Me’ye girmez.',
        'Plan sayfasından tek tıkla {{contacts_pack}} kişi ekleyin: aylık KDV hariç {{prix_pack_mois}} (yıllık Pro planında yıllık KDV hariç {{prix_pack_an}}). Business planı daha fazlasını sunar: aynı sayfadan talep edin.',
      ].join('\n\n'),
      bouton: 'Kişi ekle',
    },
    limite_contacts_pro_100: {
      sujet: 'Sınıra ulaşıldı: Pro çalışma alanınız dolu',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanı, size ilk yazanlar dahil, Pro planının izin verdiği {{limite}} kişiye ulaştı: kişi oluşturmak ya da içe aktarmak reddediliyor ve size yazan yeni bir müşteri artık Messaging Me’ye girmiyor (mesajı burada kaydedilmiyor ve yapay zeka temsilcileriniz ona yanıt vermiyor).',
        'Plan sayfasından tek tıkla {{contacts_pack}} kişi ekleyin: aylık KDV hariç {{prix_pack_mois}} (yıllık Pro planında yıllık KDV hariç {{prix_pack_an}}); ödeme kabul edilir edilmez sınır yükselir. Business planı daha fazlasını sunar; ya da artık ihtiyaç duymadığınız kişileri silin.',
      ].join('\n\n'),
      bouton: 'Kişi ekle',
    },
    limite_contacts_business_80: {
      sujet: 'Kişi sınırınıza yaklaştınız',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanı, size ilk yazanlar dahil, Business planının izin verdiği {{limite}} kişiden {{contacts}} kişiye ulaştı. Bu sınır aşıldığında kişi oluşturmak ya da içe aktarmak mümkün olmaz ve size yazan yeni bir müşteri Messaging Me’ye girmez.',
        'Enterprise planı kişi sayısını ihtiyacınıza göre belirler: Plan sayfasından talep edin.',
      ].join('\n\n'),
      bouton: 'Planları görüntüle',
    },
    limite_contacts_business_100: {
      sujet: 'Sınıra ulaşıldı: Business çalışma alanınız dolu',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanı, size ilk yazanlar dahil, Business planının izin verdiği {{limite}} kişiye ulaştı: kişi oluşturmak ya da içe aktarmak reddediliyor ve size yazan yeni bir müşteri artık Messaging Me’ye girmiyor (mesajı burada kaydedilmiyor ve yapay zeka temsilcileriniz ona yanıt vermiyor).',
        'Enterprise planı kişi sayısını ihtiyacınıza göre belirler: Plan sayfasından talep edin ya da artık ihtiyaç duymadığınız kişileri silin.',
      ].join('\n\n'),
      bouton: 'Planları görüntüle',
    },
    limite_contacts_business_pack_80: {
      sujet: 'Kişi sınırınıza yaklaştınız',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanı, size ilk yazanlar dahil, Business planının izin verdiği {{limite}} kişiden {{contacts}} kişiye ulaştı. Bu sınır aşıldığında kişi oluşturmak ya da içe aktarmak mümkün olmaz ve size yazan yeni bir müşteri Messaging Me’ye girmez.',
        'Plan sayfasından tek tıkla {{contacts_pack}} kişi ekleyin: aylık KDV hariç {{prix_pack_mois}}.',
      ].join('\n\n'),
      bouton: 'Kişi ekle',
    },
    limite_contacts_business_pack_100: {
      sujet: 'Sınıra ulaşıldı: Business çalışma alanınız dolu',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanı, size ilk yazanlar dahil, Business planının izin verdiği {{limite}} kişiye ulaştı: kişi oluşturmak ya da içe aktarmak reddediliyor ve size yazan yeni bir müşteri artık Messaging Me’ye girmiyor (mesajı burada kaydedilmiyor ve yapay zeka temsilcileriniz ona yanıt vermiyor).',
        'Plan sayfasından tek tıkla {{contacts_pack}} kişi ekleyin: aylık KDV hariç {{prix_pack_mois}}; ödeme kabul edilir edilmez sınır yükselir. Ya da artık ihtiyaç duymadığınız kişileri silin.',
      ].join('\n\n'),
      bouton: 'Kişi ekle',
    },
    espace_plein_entrant: {
      sujet: 'Çalışma alanınız dolu: yeni bir müşteri giremedi',
      corps: [
        'Merhaba,',
        'Yeni bir müşteri size WhatsApp’tan yazdı, ancak {{espace}} çalışma alanı, planının izin verdiği {{limite}} kişiye zaten ulaşmış durumda: mesajı Messaging Me’ye girmedi. Ne kaydı ne de konuşması var ve yapay zeka temsilcileriniz ona yanıt vermedi.',
        'Tüm müşterilerinizi karşılamak için bir üst plana geçin ya da artık ihtiyaç duymadığınız kişileri silmesini yapay zekânızdan isteyin.',
        'Bu uyarı günde en fazla bir kez gönderilir.',
      ].join('\n\n'),
      bouton: 'Planları görüntüle',
    },
    espace_plein_entrant_business: {
      sujet: 'Çalışma alanınız dolu: yeni bir müşteri giremedi',
      corps: [
        'Merhaba,',
        'Yeni bir müşteri size WhatsApp’tan yazdı, ancak {{espace}} çalışma alanı, Business planınızın izin verdiği {{limite}} kişiye zaten ulaşmış durumda: mesajı Messaging Me’ye girmedi. Ne kaydı ne de konuşması var ve yapay zeka temsilcileriniz ona yanıt vermedi.',
        'Plan sayfasından tek tıkla {{contacts_pack}} kişi ekleyin (aylık KDV hariç {{prix_pack_mois}}) ya da artık ihtiyaç duymadığınız kişileri silmesini yapay zekânızdan isteyin.',
        'Bu uyarı günde en fazla bir kez gönderilir.',
      ].join('\n\n'),
      bouton: 'Kişi ekle',
    },
    limite_contacts_entreprise_80: {
      sujet: 'Sözleşmenizdeki kişi sınırına yaklaştınız',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanı, size ilk yazanlar dahil, Enterprise sözleşmenizde öngörülen {{limite}} kişiden {{contacts}} kişiye ulaştı.',
        'Bu sınırı yükseltmek için konsolun Destek sayfasından bize ulaşın: ihtiyacınıza göre ayarlarız.',
      ].join('\n\n'),
      bouton: 'Desteğe yaz',
    },
    limite_contacts_entreprise_100: {
      sujet: 'Sınıra ulaşıldı: Enterprise çalışma alanınız dolu',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanı, size ilk yazanlar dahil, Enterprise sözleşmenizde öngörülen {{limite}} kişiye ulaştı: kişi oluşturmak ya da içe aktarmak reddediliyor ve size yazan yeni bir müşteri artık Messaging Me’ye girmiyor (mesajı burada kaydedilmiyor ve yapay zeka temsilcileriniz ona yanıt vermiyor).',
        'Konsolun Destek sayfasından bize ulaşın: sınırınızı yükseltiriz.',
      ].join('\n\n'),
      bouton: 'Desteğe yaz',
    },
    limite_contacts_entreprise_remplacement: {
      sujet: 'Sınıra ulaşıldı: en eski kişileriniz yer açacak',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanı, size ilk yazanlar dahil, Enterprise sözleşmenizde öngörülen {{limite}} kişiye ulaştı. “En eski kişi yerini bırakır” seçeneği açık: bundan sonra her yeni kişi, en eski kişiyi konuşması, mesajları ve analiziyle birlikte siler. Bu işlem geri alınamaz.',
        'Tüm kişilerinizi korumak için konsolun Destek sayfasından bize ulaşın: sınırınızı yükseltiriz.',
      ].join('\n\n'),
      bouton: 'Desteğe yaz',
    },
    espace_plein_entrant_entreprise: {
      sujet: 'Çalışma alanınız dolu: yeni bir müşteri giremedi',
      corps: [
        'Merhaba,',
        'Yeni bir müşteri size WhatsApp’tan yazdı, ancak {{espace}} çalışma alanı, Enterprise sözleşmenizde öngörülen {{limite}} kişiye zaten ulaşmış durumda: mesajı Messaging Me’ye girmedi. Ne kaydı ne de konuşması var ve yapay zeka temsilcileriniz ona yanıt vermedi.',
        'Konsolun Destek sayfasından bize ulaşın: sınırınızı yükseltiriz.',
        'Bu uyarı günde en fazla bir kez gönderilir.',
      ].join('\n\n'),
      bouton: 'Desteğe yaz',
    },
    transfert_equipe: {
      sujet: 'Bir konuşma ekibinizi bekliyor: {{contact}}',
      corps: [
        'Merhaba,',
        '{{contact}} ile olan konuşma az önce {{espace}} çalışma alanının ekibine devredildi: kişi yanıt bekliyor.',
        'Şu ana kadar serbestçe yanıt verebilirsiniz: {{fin_fenetre}}. Sonrasında onaylı bir şablon gerekir (WhatsApp Business uygulaması üzerinden bağlanan bir numarada bu sınır yoktur).',
      ].join('\n\n'),
      bouton: 'Konuşmayı aç',
    },
    transfert_equipe_free: {
      sujet: 'Bir konuşma yanıtınızı bekliyor: {{contact}}',
      corps: [
        'Merhaba,',
        '{{contact}} ile olan konuşma az önce {{espace}} çalışma alanının ekibine devredildi: kişi yanıt bekliyor.',
        'Yanıt bekleyen konuşmaları yapay zekânıza sorarak oradan ya da kendi uygulamanızdan yanıt verin. Her iki durumda da şu ana kadar serbestçe yanıt verebilirsiniz: {{fin_fenetre}}. Sonrasında onaylı bir şablon gerekir (WhatsApp Business uygulaması üzerinden bağlanan bir numarada bu sınır yoktur).',
        'Ekipçe yanıt vermek için konsolun Inbox’ı Pro planına dahildir.',
      ].join('\n\n'),
      bouton: 'Pro planını görüntüle',
    },
    transfert_equipe_site: {
      sujet: 'Sitenizin bir ziyaretçisi ekibinizi bekliyor: {{contact}}',
      corps: [
        'Merhaba,',
        'Sitenizin bir ziyaretçisi ({{contact}}) yanıt bekliyor: konuşması az önce {{espace}} çalışma alanının ekibine devredildi.',
        'Yapay zekânızdan ya da kendi uygulamanızdan istediğiniz zaman yanıt verebilirsiniz: Live Chat’te 24 saat sınırı yoktur. Hâlâ sitenizdeyse yanıtınızı orada okur, değilse bir sonraki ziyaretinde.',
      ].join('\n\n'),
      bouton: 'Konuşmayı aç',
    },
    bienvenue: {
      sujet: 'Messaging Me’ye hoş geldiniz',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanınız hazır. Hizmete almak için üç adım yeterli: WhatsApp numaranızı bağlayın, müşterilerinize yanıt vermesi için web sitenizden bir yapay zeka temsilcisi oluşturun ve web sitenize WhatsApp balonunu ekleyin.',
        'Her şey konsoldan ya da yapay zekânızdan isteyerek yapılabilir: her adımı bilir ve kaldığınız yerden devam eder.',
      ].join('\n\n'),
      bouton: 'Konsolu aç',
    },
    relance_numero: {
      sujet: 'WhatsApp numaranız henüz bağlı değil',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanının henüz bir WhatsApp numarası yok. İlk adım budur: numara olmadan müşterileriniz size yazamaz.',
        'Konsolun “WhatsApp’ı bağla” sayfasından kendi numaranızı bağlayın ya da birkaç dakikada sağlanan bir numara alın; yapay zekânızdan da isteyebilirsiniz. Rehber, birkaç soruyla sizi doğru yola götürür.',
      ].join('\n\n'),
      bouton: 'Yolumu bul',
    },
    relance_repondeur: {
      sujet: 'Numaranız bağlı: müşterilerinize kim yanıt veriyor?',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanının WhatsApp numarası bağlı, ancak otomatik yanıtlayıcı yok: her mesaj ekibinizden birinin yanıt vermesini bekliyor.',
        'Birkaç dakikada web sitenizden bir yapay zeka temsilcisi oluşturun ya da yapay zekânızdan isteyin: müşterileriniz günün her saatinde yanıt alır.',
      ].join('\n\n'),
      bouton: 'Yapay zeka temsilcisi oluştur',
    },
    relance_silence: {
      sujet: 'WhatsApp numaranız henüz hiç mesaj almadı',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanının WhatsApp numarası bir haftadır hizmette, ancak henüz hiç mesaj almadı ve göndermedi.',
        'Müşterilerinizin size yazması için web sitenize WhatsApp balonunu ekleyin ya da numaranızı paylaşın. Yapay zekânız balonu oluşturup yapıştırılacak kodu size verebilir.',
      ].join('\n\n'),
      bouton: 'WhatsApp balonunu ekle',
    },
    recap_semaine: {
      sujet: 'WhatsApp’ta haftanız: {{messages_recus}} mesaj alındı',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanının {{semaine_du}} tarihinde başlayan haftası:\nMesajlar: {{messages_recus}} alındı, {{messages_envoyes}} gönderildi. Konuşmalar: {{conversations}}; ekibinize devredilen: {{demandes}}.\nKalan yapay zeka kredisi: {{credit}}.',
        'Pro planı ayrıntılı istatistikler, ekip için Inbox ve senaryolar ekler; şablon sınırı yoktur.',
      ].join('\n\n'),
      bouton: 'Planları görüntüle',
    },
    shopify_limite_contacts: {
      sujet: 'Shopify mağazanızın müşterileri artık mesajlarını almıyor',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanı planının kişi sınırına ulaştı: {{boutique}} mağazasının sipariş mesajları artık yeni müşterilere gitmiyor. Kişilerinizde zaten bulunan müşteriler mesajları almaya devam ediyor.',
        'Her müşterinin onayını yeniden alması için planınızı yükseltin.',
      ].join('\n\n'),
      bouton: 'Planları görüntüle',
    },
    woocommerce_limite_contacts: {
      sujet: 'WooCommerce mağazanızın müşterileri artık mesajlarını almıyor',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanı planının kişi sınırına ulaştı: {{boutique}} mağazasının sipariş mesajları artık yeni müşterilere gitmiyor. Kişilerinizde zaten bulunan müşteriler mesajları almaya devam ediyor.',
        'Her müşterinin onayını yeniden alması için planınızı yükseltin.',
      ].join('\n\n'),
      bouton: 'Planları görüntüle',
    },
    woocommerce_cles_refusees: {
      sujet: 'WooCommerce mağazanızın bağlantısı kesildi',
      corps: [
        'Merhaba,',
        '{{boutique}} mağazası artık {{espace}} çalışma alanının anahtarlarını reddediyor: anahtarlar WooCommerce’te silinmiş ya da iptal edilmiş. Mağazanın bağlantısı kesildi ve sipariş mesajları artık gitmiyor.',
        'Yeniden başlatmak için mağazayı Araçlar > Entegrasyonlar > WooCommerce bölümünden tekrar bağlayın.',
      ].join('\n\n'),
      bouton: 'Mağazayı yeniden bağla',
    },
    shopify_demande_donnees: {
      sujet: 'Shopify mağazanızın bir müşterisi verilerini istiyor',
      corps: [
        'Merhaba,',
        'Shopify, {{boutique}} mağazasının bir müşterisinin talebini iletti: hakkında tuttuğunuz verileri öğrenmek istiyor. Müşterinin adını da içeren talep, mağazanızın yönetim panelinde.',
        '{{espace}} çalışma alanındaki kaydını, konsolun kişilerinde telefon numarasıyla ya da yapay zekânızdan get_contact aracıyla bulabilirsiniz. Müşteriye yanıt vermek size düşer.',
      ].join('\n\n'),
      bouton: null,
    },
    scenario_programme_en_ligne: {
      sujet: '“{{scenario}}” senaryonuz yayında',
      corps: [
        'Merhaba,',
        'Meta, “{{scenario}}” senaryosunda yazdığınız şablonu onayladı: yayınladığınız sürüm yayında ve kişileriniz artık onu alıyor.',
      ].join('\n\n'),
      bouton: 'Senaryoyu aç',
    },
    scenario_programme_refuse: {
      sujet: '“{{scenario}}” yayına alınmadı',
      corps: [
        'Merhaba,',
        '“{{scenario}}” senaryosunun yayınladığınız sürümü devreye girmedi: {{raison}}. Kişileriniz için hiçbir şey değişmedi: önceki sürüm çalışmaya devam ediyor.',
        'Oluşturucuda bloğu düzeltin, ardından yeniden yayınlayın.',
      ].join('\n\n'),
      bouton: 'Senaryoyu düzelt',
    },
    application_numero_coupe: {
      sujet: 'WhatsApp numaranızı kapattı',
      corps: [
        'Merhaba,',
        'WhatsApp, {{espace}} çalışma alanına WhatsApp Business uygulaması üzerinden bağlanan {{numero}} numarasını kapattı: Messaging Me üzerinden artık mesaj gitmiyor ve gelmiyor.',
        'WhatsApp’ın kapattığı bir numara yeniden bağlanamaz. Bundan sonrasını yapay zekânıza sorun: başka bir numara ya da bir Meta Business hesabıyla resmî WhatsApp API.',
      ].join('\n\n'),
      bouton: null,
    },
    application_premiers_geles: {
      sujet: 'WhatsApp, numaranızdan giden bir mesajı reddetti',
      corps: [
        'Merhaba,',
        'WhatsApp, {{espace}} çalışma alanına WhatsApp Business uygulaması üzerinden bağlanan {{numero}} numarasının ilk olarak yazdığı bir mesajı reddetti. Bu numaranın ilk mesajları (Shopify, yapay zekânız, API) 72 saat askıya alındı.',
        'Size yazan müşterilere verilen yanıtlar gitmeye devam ediyor.',
      ].join('\n\n'),
      bouton: null,
    },
    application_appareil_retire: {
      sujet: 'WhatsApp numaranız artık bağlı değil',
      corps: [
        'Merhaba,',
        '{{numero}} numarası artık {{espace}} çalışma alanına bağlı değil: Messaging Me cihazı telefondan kaldırıldı (WhatsApp Business, Linked devices). Messaging Me üzerinden artık mesaj gitmiyor ve gelmiyor.',
        'Yeniden bağlamak için yapay zekânızdan yeni bir bağlantı adresi isteyin: QR kodunu taramak yeterlidir.',
      ].join('\n\n'),
      bouton: null,
    },
    application_en_sommeil: {
      sujet: 'WhatsApp numaranız uyku modunda',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanına WhatsApp Business uygulaması üzerinden bağlanan {{numero}} numarası {{jours}} gündür hiç mesaj almadı ve göndermedi: bağlantısı uyku moduna alındı. Numara uyku modundayken aldığı mesajlar Messaging Me’ye ulaşmaz.',
        'Uyandırmak için yapay zekânızdan yeni bir bağlantı adresi isteyin.',
      ].join('\n\n'),
      bouton: null,
    },
    suivi_correction_prete: {
      sujet: '{{espace}} çalışma alanında bir düzeltme tıklamanızı bekliyor',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanındaki bir yayına almanın ardından yaptığımız kontrol, planlandığı gibi çalışmayanları buldu:',
        '{{defauts}}',
        'Konsolun yapay zeka yardımcısı bir düzeltme hazırladı. Siz tıklamadan hiçbir şey değişmez: “Düzeltmeyi görüntüle” düğmesini açın, ne yaptığını okuyun, ardından sayfadaki düğmeye tıklayın.',
        'O düğmenin geçerlilik süresi: {{expire_le}}. Sonrasında düzeltmeyi konsolun yapay zeka yardımcısından yeniden isteyin.',
      ].join('\n\n'),
      bouton: 'Düzeltmeyi görüntüle',
    },
    suivi_sans_credit: {
      sujet: 'Bir düzeltme hazırlanamadı: yapay zeka kredisi bitti',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanındaki bir yayına almanın ardından yaptığımız kontrol, planlandığı gibi çalışmayanları buldu:',
        '{{defauts}}',
        'Konsolun yapay zeka yardımcısı düzeltmeyi hazırlayamadı: çalışma alanının yapay zeka kredisi bitti. “Yapay zeka kredisi yükle” ile kredi yükleyin, ardından düzeltmeyi konsolun yapay zeka yardımcısından isteyin (her ekranın sağ üstündeki “Yardım”, ardından “Rehberlik al”).',
      ].join('\n\n'),
      bouton: 'Yapay zeka kredisi yükle',
    },
    suivi_sans_correction: {
      sujet: '{{espace}} çalışma alanında ele alınacak bir düzeltme',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanındaki bir yayına almanın ardından yaptığımız kontrol, planlandığı gibi çalışmayanları buldu:',
        '{{defauts}}',
        'Konsolun yapay zeka yardımcısı düzeltmeyi tek başına hazırlayamadı. Konsolda yardımcıyla birlikte ele alın (her ekranın sağ üstündeki “Yardım”, ardından “Rehberlik al”) ya da yapay zekânızdan isteyin.',
      ].join('\n\n'),
      bouton: 'Konsolu aç',
    },
    suivi_sans_correction_claude: {
      sujet: '{{espace}} çalışma alanı için yapay zekânızdan istenecek bir düzeltme',
      corps: [
        'Merhaba,',
        '{{espace}} çalışma alanındaki bir yayına almanın ardından yaptığımız kontrol, planlandığı gibi çalışmayanları buldu:',
        '{{defauts}}',
        'Düzeltmeyi yapay zekânızdan isteyin: sizinle birlikte hazırlar, siz de tek tıkla yayına alırsınız.',
      ].join('\n\n'),
      bouton: null,
    },
  },
  aide: {
    depannage: { libelle: 'Takıldınız mı? Adım adım sorun giderme' },
    guide: { libelle: 'Numaramı bağla: birkaç soruyla rehber' },
    application: { libelle: 'WhatsApp Business uygulamamı koru, adım adım' },
    agent: { libelle: 'Yapay zeka temsilcisi oluştur, adım adım' },
    bulle: { libelle: 'Siteme WhatsApp balonu ekle, adım adım' },
    inbox: { libelle: 'Inbox’ta bir müşteriye yanıt ver, adım adım' },
    chezMeta: { libelle: 'Meta tarafında gerekenler, adım adım' },
    payerMeta: { libelle: 'Meta’ya ödeme: kartınız ya da kredi hattı' },
    offre: { libelle: 'Planımı seç: her plana neler dahil' },
    shopify: { libelle: 'Shopify mağazamı bağla, adım adım' },
    blocTemplate: { libelle: '“Şablon gönder” bloğu, adım adım' },
  },
};
