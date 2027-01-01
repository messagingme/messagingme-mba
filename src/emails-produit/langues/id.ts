import type { TraductionsEmails } from '../traductions';

/** Les e-mails du produit en indonésien. La clé est celle du catalogue ; le lien du bouton vient de lui (`traductions.ts`). */
export const ID: TraductionsEmails = {
  emails: {
    credit_epuise: {
      sujet: 'Kredit AI habis: agen AI Anda tidak lagi membalas',
      corps: [
        'Halo,',
        'Kredit AI ruang kerja {{espace}} sudah habis. Agen AI Anda, termasuk penjawab otomatis, tidak lagi membalas: pesan yang seharusnya mereka tangani masuk ke “Perlu ditangani” di Inbox, untuk tim Anda.',
        'Isi ulang kredit agar mereka berjalan lagi, dari konsol atau dengan meminta AI Anda.',
        'Peringatan ini dikirim paling banyak sekali sehari.',
      ].join('\n\n'),
      bouton: 'Isi ulang kredit AI',
    },
    numero_suspendu_fin: {
      sujet: 'Nomor WhatsApp Anda tidak lagi mengirim pesan',
      corps: [
        'Halo,',
        'Langganan nomor WhatsApp yang disediakan untuk ruang kerja {{espace}} telah berakhir: pengirimannya dihentikan (balasan Inbox, kampanye, skenario, agen AI, dan API).',
        'Nomor ini tetap dicadangkan untuk ruang kerja Anda sampai {{date_liberation}}. Untuk mempertahankannya, berlangganan lagi sebelum tanggal itu dari halaman “Hubungkan WhatsApp” di konsol, atau minta AI Anda: Anda mendapatkan kembali nomor yang sama, tanpa perlu mengatur ulang apa pun.',
        'Setelah tanggal itu, nomor akan dilepas dan tidak bisa dikembalikan.',
      ].join('\n\n'),
      bouton: 'Buka “Hubungkan WhatsApp”',
    },
    numero_suspendu_impaye: {
      sujet: 'Nomor WhatsApp Anda tidak lagi mengirim pesan',
      corps: [
        'Halo,',
        'Perpanjangan langganan nomor WhatsApp yang disediakan untuk ruang kerja {{espace}} belum dibayar selama 7 hari: pengirimannya dihentikan (balasan Inbox, kampanye, skenario, agen AI, dan API).',
        'Bayar faktur dari halaman “Hubungkan WhatsApp” di konsol (“Kelola langganan saya”), atau minta AI Anda: pengiriman berlanjut begitu faktur dibayar.',
      ].join('\n\n'),
      bouton: 'Buka “Hubungkan WhatsApp”',
    },
    numero_rappel_liberation: {
      sujet: 'Nomor WhatsApp Anda akan dilepas pada {{date_liberation}}',
      corps: [
        'Halo,',
        'Langganan nomor WhatsApp yang disediakan untuk ruang kerja {{espace}} telah berakhir, dan nomor itu akan dilepas pada {{date_liberation}}: nomor akan keluar dari ruang kerja Anda dan tidak bisa dikembalikan.',
        'Untuk mempertahankannya, berlangganan lagi sebelum tanggal itu dari halaman “Hubungkan WhatsApp” di konsol, atau minta AI Anda.',
      ].join('\n\n'),
      bouton: 'Buka “Hubungkan WhatsApp”',
    },
    numero_libere: {
      sujet: 'Nomor WhatsApp Anda telah dilepas',
      corps: [
        'Halo,',
        'Langganan nomor WhatsApp yang disediakan untuk ruang kerja {{espace}} berakhir 7 hari yang lalu, sehingga nomor itu telah dilepas: nomor tidak lagi menjadi bagian dari ruang kerja Anda dan tidak bisa dikembalikan.',
        'Untuk melanjutkan dengan WhatsApp, hubungkan nomor lain dari halaman “Hubungkan WhatsApp” di konsol.',
      ].join('\n\n'),
      bouton: 'Buka “Hubungkan WhatsApp”',
    },
    aide_connexion: {
      sujet: 'Nomor WhatsApp Anda belum terhubung',
      corps: [
        'Halo,',
        'Anda sudah mulai menghubungkan nomor ruang kerja {{espace}}, dan hanya tersisa beberapa menit. Buka lagi “Hubungkan WhatsApp”.',
        'Tertahan di sebuah layar? Kirimkan tangkapan layar kepada kami dari halaman Dukungan ({{lien_support}}) dan kami akan menjawab Anda.',
      ].join('\n\n'),
      bouton: 'Lanjutkan koneksi',
    },
    aide_connexion_perdue: {
      sujet: 'Nomor WhatsApp Anda: koneksi masih perlu diselesaikan',
      corps: [
        'Halo,',
        'Jendela Meta tertutup atau kehilangan hubungan dengan halaman kami. Ini sering terjadi, dan Anda tidak merusak apa pun.',
        'Buka lagi “Hubungkan WhatsApp”: Meta biasanya melanjutkan dari yang sudah Anda isi. Jangan menutup halaman apa pun sebelum Anda mengeklik tombol terakhir Meta: “Finish” atau “Continue to feature setup” (namanya bisa berbeda). Nomor Anda baru terhubung setelah klik itu; kartu pembayaran bisa menyusul.',
      ].join('\n\n'),
      bouton: 'Lanjutkan koneksi',
    },
    aide_connexion_code: {
      sujet: 'Kode dari Meta: cara mengonfirmasinya',
      corps: [
        'Halo,',
        'Anda hampir selesai. Di ponsel Anda, buka pesan dari “Facebook Business” di WhatsApp Business, ketuk “Connect”, lalu pindai atau tempel kodenya.',
        'Kemudian kembali ke Meta dan lanjutkan sampai tombol terakhir: “Finish” atau “Continue to feature setup” (namanya bisa berbeda). Nomor Anda baru terhubung setelah klik itu; kartu pembayaran bisa menyusul.',
      ].join('\n\n'),
      bouton: 'Lanjutkan koneksi',
    },
    aide_connexion_compte: {
      sujet: 'Akun Meta mana yang harus dipilih?',
      corps: [
        'Halo,',
        'Apakah bisnis Anda ada di daftar? Pilih bisnis itu. Jika tidak, pilih “Create a business portfolio” dan masukkan namanya.',
        'Tidak perlu kartu bank pada langkah ini.',
      ].join('\n\n'),
      bouton: 'Lanjutkan koneksi',
    },
    aide_connexion_finie: {
      sujet: 'Nomor WhatsApp Anda: semua sudah selesai di Meta, tinggal satu tombol',
      corps: [
        'Halo,',
        'Anda sudah menyelesaikan langkah-langkah Meta untuk nomor ruang kerja {{espace}}, tetapi halaman kami tidak menerima akhir koneksinya: nomor Anda belum terhubung.',
        'Buka lagi “Hubungkan WhatsApp” dan lanjutkan koneksi: Meta biasanya melanjutkan dari yang sudah Anda isi. Biarkan halaman tetap terbuka sampai muncul pemberitahuan bahwa nomor Anda sudah terhubung.',
      ].join('\n\n'),
      bouton: 'Lanjutkan koneksi',
    },
    coexistence_coupee: {
      sujet: 'Nomor WhatsApp Anda tidak lagi mengirim pesan lewat Messaging Me',
      corps: [
        'Halo,',
        'Meta memutus hubungan antara aplikasi WhatsApp Business Anda dan Messaging Me untuk nomor {{numero}} di ruang kerja {{espace}}. {{cause}}',
        'Sejak itu, tidak ada pesan yang keluar lewat Messaging Me (balasan Inbox, kampanye, skenario, agen AI, dan API), dan kampanye WhatsApp yang sedang berjalan dijeda.',
        'Untuk memulihkan hubungan, buka aplikasi WhatsApp Business di ponsel Anda, lalu pertahankan lagi aplikasi itu dari halaman “Hubungkan WhatsApp” di konsol, seperti pertama kali, atau minta AI Anda. Kampanye berlanjut begitu hubungan pulih. Jika Meta membuat akun WhatsApp baru pada kesempatan itu, periksa template Anda, lalu jalankan lagi kampanye Anda sendiri.',
      ].join('\n\n'),
      bouton: 'Buka “Hubungkan WhatsApp”',
    },
    essai_rappel: {
      sujet: 'Uji coba paket {{formule}} Anda berakhir pada {{date_fin_essai}}',
      corps: [
        'Halo,',
        'Uji coba gratis paket {{formule}} di ruang kerja {{espace}} berakhir pada {{date_fin_essai}}.',
        'Untuk mempertahankan paket {{formule}}, bayar dari halaman “Paket” di konsol, atau minta AI Anda. Jika tidak, ruang kerja Anda kembali ke paket Free pada tanggal itu: tidak ada yang dihapus, dan membayar paket membuka semuanya lagi.',
      ].join('\n\n'),
      bouton: 'Bayar paket {{formule}}',
    },
    essai_fini: {
      sujet: 'Uji coba paket {{formule}} Anda telah berakhir',
      corps: [
        'Halo,',
        'Uji coba gratis paket {{formule}} di ruang kerja {{espace}} telah berakhir: ruang kerja Anda kembali ke paket Free. Tidak ada yang dihapus.',
        'Untuk mendapatkan kembali paket {{formule}}, bayar dari halaman “Paket” di konsol, atau minta AI Anda: semuanya langsung terbuka lagi.',
      ].join('\n\n'),
      bouton: 'Bayar paket {{formule}}',
    },
    pro_suite_numero: {
      sujet: 'Paket Pro Anda berakhir pada {{date_fin_pro}}: bagaimana dengan nomor WhatsApp Anda?',
      corps: [
        'Halo,',
        'Paket Pro ruang kerja {{espace}} berakhir pada {{date_fin_pro}}. Nomor WhatsApp yang kami sediakan termasuk di dalamnya.',
        'Pada tanggal itu, Anda tetap memilikinya: biayanya {{prix_numero}} belum termasuk PPN per bulan, ditagihkan ke kartu yang sama dengan Pro Anda, tanpa perlu mengatur ulang apa pun.',
        'Jika Anda lebih suka mengembalikannya, pilih hal itu di halaman “Paket” di konsol, atau minta AI Anda: pengirimannya berhenti di akhir masa Pro, lalu nomor dilepas 7 hari kemudian.',
      ].join('\n\n'),
      bouton: 'Buka halaman “Paket”',
    },
    credit_bas: {
      sujet: 'Kredit AI menipis: tersisa {{solde}}',
      corps: [
        'Halo,',
        'Kredit AI ruang kerja {{espace}} turun di bawah €0,50: tersisa {{solde}}. Saat mencapai nol, agen AI Anda, termasuk penjawab otomatis, akan berhenti membalas, dan pesan akan masuk ke “Perlu ditangani” di Inbox.',
        'Isi ulang sekarang, dari konsol atau dengan meminta AI Anda, agar mereka terus berjalan tanpa terputus.',
      ].join('\n\n'),
      bouton: 'Isi ulang kredit AI',
    },
    credit_whatsapp_bas: {
      sujet: 'Lini kredit menipis: tersisa {{solde}}',
      corps: [
        'Halo,',
        'Saldo lini kredit ruang kerja {{espace}} turun di bawah €10: tersisa {{solde}}. Saat mencapai nol, tidak ada lagi pesan WhatsApp yang keluar dari nomor Anda, termasuk balasan kepada pelanggan, dan kampanye Anda akan dijeda.',
        'Isi ulang sekarang, dari konsol atau dengan meminta AI Anda, agar pesan Anda terus terkirim.',
      ].join('\n\n'),
      bouton: 'Isi ulang lini kredit',
    },
    credit_whatsapp_epuise: {
      sujet: 'Lini kredit habis: pesan WhatsApp Anda tidak lagi terkirim',
      corps: [
        'Halo,',
        'Lini kredit ruang kerja {{espace}} sudah habis. Tidak ada lagi pesan WhatsApp yang keluar dari nomor Anda, termasuk balasan kepada pelanggan: kampanye Anda dijeda, dan percakapan yang seharusnya ditangani penjawab otomatis masuk ke “Perlu ditangani” di Inbox.',
        'Isi ulang lini kredit, dari konsol atau dengan meminta AI Anda: kampanye Anda berlanjut dengan sendirinya.',
        'Peringatan ini dikirim paling banyak sekali sehari.',
      ].join('\n\n'),
      bouton: 'Isi ulang lini kredit',
    },
    budget_messages_seuil: {
      sujet: 'Anggaran pesan WhatsApp: 80% tercapai',
      corps: [
        'Halo,',
        'Pesan WhatsApp ruang kerja {{espace}} telah mencapai 80% dari anggaran bulanannya sebesar {{budget}} belum termasuk PPN, dihitung dengan tarif tertinggi Meta. Begitu anggaran tercapai, Messaging Me berhenti mengirim pesan apa pun yang ditagih Meta, sampai tanggal 1 bulan berikutnya. Pesan yang tidak ditagih Meta, seperti balasan kepada pelanggan yang baru saja menulis, tetap terkirim.',
        'Untuk menaikkan anggaran, minta AI Anda.',
      ].join('\n\n'),
      bouton: null,
    },
    budget_messages_atteint: {
      sujet: 'Anggaran pesan WhatsApp tercapai: pesan berbayar dihentikan',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} telah mencapai anggaran bulanan pesan WhatsApp sebesar {{budget}} belum termasuk PPN. Messaging Me tidak lagi mengirim pesan apa pun yang ditagih Meta, sampai tanggal 1 bulan berikutnya: kampanye Anda berhenti di situ, dan penerima yang tersisa tidak dikirimi. Pesan yang tidak ditagih Meta, seperti balasan kepada pelanggan yang baru saja menulis, tetap terkirim.',
        'Untuk menaikkan anggaran, minta AI Anda. Peringatan ini dikirim paling banyak sekali sebulan dan sekali per jumlah anggaran.',
      ].join('\n\n'),
      bouton: null,
    },
    paiement_refuse_numero: {
      sujet: 'Pembayaran nomor WhatsApp Anda gagal',
      corps: [
        'Halo,',
        'Pembayaran perpanjangan nomor WhatsApp yang disediakan untuk ruang kerja {{espace}} gagal. Penyedia pembayaran kami akan mencoba lagi dalam beberapa hari ke depan.',
        'Tanpa pembayaran, pengiriman nomor ini akan berhenti pada {{date_coupure}} (balasan Inbox, kampanye, skenario, agen AI, dan API). Perbarui kartu Anda dari halaman “Hubungkan WhatsApp” di konsol (“Kelola langganan saya”), atau minta AI Anda.',
      ].join('\n\n'),
      bouton: 'Perbarui kartu saya',
    },
    paiement_refuse_pro: {
      sujet: 'Pembayaran paket Pro Anda gagal',
      corps: [
        'Halo,',
        'Pembayaran perpanjangan paket Pro ruang kerja {{espace}} gagal. Penyedia pembayaran kami akan mencoba lagi dalam beberapa hari ke depan.',
        'Tanpa pembayaran, ruang kerja akan kembali ke paket Free, dengan batas-batasnya. Perbarui kartu Anda dari halaman “Paket” di konsol, atau minta AI Anda.',
      ].join('\n\n'),
      bouton: 'Perbarui kartu saya',
    },
    agence_credit_bientot: {
      sujet: 'Isi ulang kredit agensi Anda sebelum {{date_echeance}}',
      corps: [
        'Halo,',
        'Kredit agensi Anda (ruang kerja {{espace}}) tidak mencukupi perpanjangan mulai {{date_echeance}}: kurang {{manque}} belum termasuk PPN untuk bulan mendatang.',
        'Tanpa pengisian ulang, klien yang tidak lagi tercakup pindah ke Free pada tanggal perpanjangannya, dan opsi Anda berhenti. Tidak ada yang akan dihapus. Isi ulang dari tab “Penagihan”.',
      ].join('\n\n'),
      bouton: 'Isi ulang kredit saya',
    },
    agence_credit_insuffisant: {
      sujet: 'Kredit terlalu rendah: sebagian klien agensi Anda kini di Free',
      corps: [
        'Halo,',
        'Kredit agensi Anda (ruang kerja {{espace}}) tidak lagi cukup untuk membayar semua klien Anda. Dipindahkan ke Free, dengan batas-batasnya: {{clients}}.',
        'Tidak ada yang dihapus. Begitu Anda mengisi ulang, setiap klien mendapatkan kembali paketnya, tanpa perlu mengulang apa pun.',
      ].join('\n\n'),
      bouton: 'Isi ulang kredit saya',
    },
    credit_whatsapp_bas_client: {
      sujet: '{{client}}: lini kredit menipis',
      corps: [
        'Halo,',
        'Saldo lini kredit klien Anda {{client}} turun di bawah €10: tersisa {{solde}}. Saat mencapai nol, tidak ada lagi pesan WhatsApp yang keluar dari nomornya, termasuk balasan kepada pelanggannya, dan kampanyenya akan dijeda.',
        'Isi ulang di “Klien”, “Kelola”.',
      ].join('\n\n'),
      bouton: 'Isi ulang untuk klien ini',
    },
    credit_whatsapp_epuise_client: {
      sujet: '{{client}}: pesan WhatsApp-nya tidak lagi terkirim',
      corps: [
        'Halo,',
        'Lini kredit klien Anda {{client}} sudah habis. Tidak ada lagi pesan WhatsApp yang keluar dari nomornya, termasuk balasan kepada pelanggannya, dan kampanyenya dijeda.',
        'Isi ulang di “Klien”, “Kelola”: kampanyenya berlanjut dengan sendirinya.',
        'Peringatan ini dikirim paling banyak sekali sehari.',
      ].join('\n\n'),
      bouton: 'Isi ulang untuk klien ini',
    },
    paiement_refuse_solo: {
      sujet: 'Pembayaran paket Solo Anda gagal',
      corps: [
        'Halo,',
        'Pembayaran perpanjangan paket Solo ruang kerja {{espace}} gagal. Penyedia pembayaran kami akan mencoba lagi dalam beberapa hari ke depan.',
        'Tanpa pembayaran, ruang kerja akan kembali ke paket Free, dengan batas-batasnya. Perbarui kartu Anda dari halaman “Paket” di konsol, atau minta AI Anda.',
      ].join('\n\n'),
      bouton: 'Perbarui kartu saya',
    },
    paiement_refuse_pro_option: {
      sujet: 'Pembayaran paket Pro Anda gagal',
      corps: [
        'Halo,',
        'Pembayaran perpanjangan paket Pro ruang kerja {{espace}} gagal. Penyedia pembayaran kami akan mencoba lagi dalam beberapa hari ke depan.',
        'Tanpa pembayaran, ruang kerja akan kembali ke paket Free, dengan batas-batasnya, dan opsi Lini kreditnya ikut berhenti: pesan WhatsApp dari nomor-nomor opsi ini akan berhenti, termasuk balasan kepada pelanggan. Saldo lini kredit tetap disimpan. Perbarui kartu Anda dari halaman “Paket” di konsol, atau minta AI Anda.',
      ].join('\n\n'),
      bouton: 'Perbarui kartu saya',
    },
    paiement_refuse_option_wa: {
      sujet: 'Pembayaran opsi Lini kredit Anda gagal',
      corps: [
        'Halo,',
        'Pembayaran perpanjangan opsi Lini kredit ruang kerja {{espace}} gagal. Penyedia pembayaran kami akan mencoba lagi dalam beberapa hari ke depan.',
        'Tanpa pembayaran, pesan WhatsApp dari nomor-nomor opsi ini akan berhenti, termasuk balasan kepada pelanggan. Perbarui kartu Anda dari tab Lini kredit di halaman “Paket” di konsol.',
      ].join('\n\n'),
      bouton: 'Perbarui kartu saya',
    },
    option_wa_sans_droit: {
      sujet: 'Opsi Lini kredit Anda telah dibatalkan',
      corps: [
        'Halo,',
        'Opsi Lini kredit ruang kerja {{espace}} dibayar saat paket ruang kerja tidak lagi mencakupnya, misalnya setelah uji coba paket Pro berakhir. Kami telah membatalkannya: nomor-nomornya tidak mengirim lewat lini kredit.',
        'Untuk pertanyaan tentang pembayaran ini, hubungi kami dari Dukungan di konsol.',
      ].join('\n\n'),
      bouton: 'Lihat paket saya',
    },
    ligne_credit_disponible: {
      sujet: 'Pesan WhatsApp Anda, dibayar di Messaging Me',
      corps: [
        'Halo,',
        'Paket ruang kerja {{espace}} sudah aktif: kini Anda bisa membayar pesan WhatsApp di Messaging Me, tanpa kartu di Meta, {{prix_ligne}} belum termasuk PPN per nomor per bulan.',
        'Nomor yang dihubungkan tanpa aplikasi WhatsApp Business mempertahankan percakapannya, template-nya disalin, dan kualitasnya mulai lagi dari nol; nomor yang tetap memakai aplikasi tetap dibayar dengan kartu Anda di Meta.',
      ].join('\n\n'),
      bouton: 'Ambil opsi ini',
    },
    annonce_solo: {
      sujet: 'Baru: konsol Messaging Me seharga {{prix_solo_mois}} belum termasuk PPN per bulan',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} memakai Free. Hari ini kami membuka Solo: konsol Messaging Me untuk satu orang, seharga {{prix_solo_mois}} belum termasuk PPN per bulan atau {{prix_solo_an}} belum termasuk PPN per tahun.',
        'Anda membalas pelanggan di Inbox, membuat skenario, memantau statistik, dan asisten membuat agen AI bersama Anda, untuk 250 kontak, bukan lagi 100. Widget Anda tidak lagi menampilkan keterangan Messaging Me.',
        'Solo diambil di halaman Paket, dalam satu klik, tanpa uji coba. Untuk tim, Pro tetap tersedia di tempat yang sama.',
      ].join('\n\n'),
      bouton: 'Lihat Solo',
    },
    annonce_plusieurs_numeros: {
      sujet: 'Baru: dua nomor WhatsApp dengan Solo, empat dengan Pro',
      corps: [
        'Halo,',
        'Anda punya nomor WhatsApp kedua, untuk kota lain atau usaha lain? Kini nomor itu bisa bergabung dengan yang pertama, dalam satu paket dan tanpa biaya tambahan.',
        'Paket Solo mencakup 2 nomor dan total 250 kontak, seharga {{prix_solo}} belum termasuk PPN per bulan. Paket Pro mencakup 4 nomor dan total 1.000 kontak, seharga {{prix_pro}} belum termasuk PPN per bulan. Setiap nomor mempertahankan percakapannya.',
        'Pilih paket Anda, lalu tulis kepada kami dari Dukungan di konsol: kami yang menghubungkan nomor kedua Anda.',
      ].join('\n\n'),
      bouton: 'Lihat paket',
    },
    ligne_credit_sur_demande: {
      sujet: 'Pesan WhatsApp Anda, dibayar di Messaging Me',
      corps: [
        'Halo,',
        'Paket ruang kerja {{espace}} sudah aktif: Anda bisa membayar pesan WhatsApp di Messaging Me, tanpa kartu di Meta, {{prix_ligne}} belum termasuk PPN per nomor per bulan. Lini kredit tersedia atas permintaan: tulis kepada kami dari Dukungan di konsol.',
        'Nomor yang dihubungkan tanpa aplikasi WhatsApp Business mempertahankan percakapannya, template-nya disalin, dan kualitasnya mulai lagi dari nol; nomor yang tetap memakai aplikasi tetap dibayar dengan kartu Anda di Meta.',
      ].join('\n\n'),
      bouton: 'Tulis ke Dukungan',
    },
    option_wa_arretee: {
      sujet: 'Pengiriman Anda lewat lini kredit dihentikan',
      corps: [
        'Halo,',
        'Opsi Lini kredit ruang kerja {{espace}} telah berakhir: pengiriman Anda lewat lini kredit dihentikan, saldo Anda tetap disimpan.',
        'Untuk mengirim lagi: ambil kembali opsi ini, atau hubungkan nomor Anda dengan kartu Anda di Meta.',
      ].join('\n\n'),
      bouton: 'Hubungkan WhatsApp',
    },
    limite_modeles_80: {
      sujet: 'Anda telah mengirim 80% template bulan ini',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} telah mengirim 80% dari {{limite}} template WhatsApp yang diizinkan paket Free bulan ini. Setelah itu, pengiriman template akan ditolak sampai bulan depan; balasan dalam 24 jam setelah pesan pelanggan tetap bisa dikirim.',
        'Paket Pro tidak memiliki batas ini.',
      ].join('\n\n'),
      bouton: 'Lihat paket',
    },
    limite_modeles_solo_80: {
      sujet: 'Anda telah mengirim 80% template bulan ini',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} telah mengirim 80% dari {{limite}} template WhatsApp yang diizinkan paket Solo bulan ini. Setelah itu, pengiriman template akan ditolak sampai bulan depan; balasan dalam 24 jam setelah pesan pelanggan tetap bisa dikirim.',
        'Paket Pro tidak memiliki batas ini.',
      ].join('\n\n'),
      bouton: 'Lihat paket',
    },
    limite_modeles_100: {
      sujet: 'Batas tercapai: template WhatsApp Anda tidak lagi terkirim bulan ini',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} telah mengirim {{limite}} template WhatsApp yang diizinkan paket Free bulan ini: pengiriman template (kampanye, tindak lanjut, skenario) ditolak sampai bulan depan. Balasan dalam 24 jam setelah pesan pelanggan tetap bisa dikirim.',
        'Beralih ke Pro untuk mengirim tanpa batas ini, sekarang juga.',
      ].join('\n\n'),
      bouton: 'Beralih ke Pro',
    },
    limite_modeles_solo_100: {
      sujet: 'Batas tercapai: template WhatsApp Anda tidak lagi terkirim bulan ini',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} telah mengirim {{limite}} template WhatsApp yang diizinkan paket Solo bulan ini: pengiriman template (kampanye, tindak lanjut, skenario) ditolak sampai bulan depan. Balasan dalam 24 jam setelah pesan pelanggan tetap bisa dikirim.',
        'Beralih ke Pro untuk mengirim tanpa batas ini, sekarang juga.',
      ].join('\n\n'),
      bouton: 'Beralih ke Pro',
    },
    annonce_plafond_appels: {
      sujet: 'Mulai {{date}}, {{limite_heure}} panggilan per jam dan {{limite_jour}} per hari di paket Free',
      corps: [
        'Halo,',
        'Mulai {{date}}, paket Free mengizinkan {{limite_heure}} panggilan ke API kami per jam dan {{limite_jour}} per hari. Di atas batas itu, panggilan akan ditolak sampai jam berikutnya, atau sampai tengah malam waktu Paris.',
        'Agar tetap berjalan tanpa gangguan, paket Solo mengizinkan {{limite_heure_solo}} panggilan per jam dan {{limite_jour_solo}} per hari, seharga {{prix_solo}} belum termasuk PPN per bulan. Paket Pro mengizinkan {{limite_heure_pro}} panggilan per jam, tanpa batas harian, seharga {{prix_pro}} belum termasuk PPN per bulan.',
      ].join('\n\n'),
      bouton: 'Beralih ke Solo',
    },
    limite_appels_80: {
      sujet: 'Anda telah memakai 80 % panggilan hari ini',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} telah memakai 80 % dari {{limite}} panggilan API yang diizinkan paket Free per hari. Di atas batas itu, panggilan akan ditolak sampai tengah malam waktu Paris.',
        'Paket Solo mengizinkan {{limite_solo}} panggilan per hari, seharga {{prix_solo}} belum termasuk PPN per bulan. Paket Pro mengizinkan {{limite_heure_pro}} panggilan per jam, tanpa batas harian, seharga {{prix_pro}} belum termasuk PPN per bulan.',
      ].join('\n\n'),
      bouton: 'Beralih ke Solo',
    },
    limite_appels_100: {
      sujet: 'Ruang kerja Anda telah mencapai batas panggilan hari ini',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} telah mencapai {{limite}} panggilan API yang diizinkan paket Free per hari. Panggilan ditolak sampai tengah malam waktu Paris.',
        'Paket Solo mengizinkan {{limite_solo}} panggilan per hari, seharga {{prix_solo}} belum termasuk PPN per bulan. Paket Pro mengizinkan {{limite_heure_pro}} panggilan per jam, tanpa batas harian, seharga {{prix_pro}} belum termasuk PPN per bulan.',
      ].join('\n\n'),
      bouton: 'Beralih ke Solo',
    },
    limite_appels_solo_80: {
      sujet: 'Anda telah memakai 80 % panggilan hari ini',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} telah memakai 80 % dari {{limite}} panggilan API yang diizinkan paket Solo per hari. Di atas batas itu, panggilan akan ditolak sampai tengah malam waktu Paris.',
        'Paket Pro mengizinkan {{limite_heure_pro}} panggilan per jam, tanpa batas harian, seharga {{prix_pro}} belum termasuk PPN per bulan.',
      ].join('\n\n'),
      bouton: 'Lihat paket',
    },
    limite_appels_solo_100: {
      sujet: 'Ruang kerja Anda telah mencapai batas panggilan hari ini',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} telah mencapai {{limite}} panggilan API yang diizinkan paket Solo per hari. Panggilan ditolak sampai tengah malam waktu Paris.',
        'Paket Pro mengizinkan {{limite_heure_pro}} panggilan per jam, tanpa batas harian, seharga {{prix_pro}} belum termasuk PPN per bulan.',
      ].join('\n\n'),
      bouton: 'Lihat paket',
    },
    limite_appels_heure: {
      sujet: 'Ruang kerja Anda telah mencapai batas panggilan per jam',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} telah mencapai {{limite_heure}} panggilan API yang diizinkan paket Free per jam. Panggilan ditolak sampai jam berikutnya.',
        'Paket Solo mengizinkan {{limite_heure_solo}} panggilan per jam dan {{limite_jour_solo}} per hari, seharga {{prix_solo}} belum termasuk PPN per bulan. Paket Pro mengizinkan {{limite_heure_pro}} panggilan per jam, tanpa batas harian, seharga {{prix_pro}} belum termasuk PPN per bulan.',
      ].join('\n\n'),
      bouton: 'Beralih ke Solo',
    },
    limite_appels_solo_heure: {
      sujet: 'Ruang kerja Anda telah mencapai batas panggilan per jam',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} telah mencapai {{limite_heure}} panggilan API yang diizinkan paket Solo per jam. Panggilan ditolak sampai jam berikutnya.',
        'Paket Pro mengizinkan {{limite_heure_pro}} panggilan per jam, tanpa batas harian, seharga {{prix_pro}} belum termasuk PPN per bulan.',
      ].join('\n\n'),
      bouton: 'Lihat paket',
    },
    limite_appels_mois_80: {
      sujet: 'Anda telah memakai 80 % panggilan bulan ini',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} telah memakai 80 % dari {{limite_mois}} panggilan API yang diizinkan paket Free per bulan. Di atas batas itu, panggilan akan ditolak sampai tanggal 1 bulan depan.',
        'Paket Solo mengizinkan {{limite_mois_solo}} panggilan per bulan, seharga {{prix_solo}} belum termasuk PPN per bulan. Paket Pro mengizinkan {{limite_heure_pro}} panggilan per jam, tanpa batas harian maupun bulanan, seharga {{prix_pro}} belum termasuk PPN per bulan.',
      ].join('\n\n'),
      bouton: 'Beralih ke Solo',
    },
    limite_appels_mois_100: {
      sujet: 'Ruang kerja Anda telah mencapai batas panggilan bulan ini',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} telah mencapai {{limite_mois}} panggilan API yang diizinkan paket Free per bulan. Panggilan ditolak sampai tanggal 1 bulan depan.',
        'Paket Solo mengizinkan {{limite_mois_solo}} panggilan per bulan, seharga {{prix_solo}} belum termasuk PPN per bulan. Paket Pro mengizinkan {{limite_heure_pro}} panggilan per jam, tanpa batas harian maupun bulanan, seharga {{prix_pro}} belum termasuk PPN per bulan.',
      ].join('\n\n'),
      bouton: 'Beralih ke Solo',
    },
    limite_appels_mois_solo_80: {
      sujet: 'Anda telah memakai 80 % panggilan bulan ini',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} telah memakai 80 % dari {{limite_mois}} panggilan API yang diizinkan paket Solo per bulan. Di atas batas itu, panggilan akan ditolak sampai tanggal 1 bulan depan.',
        'Paket Pro mengizinkan {{limite_heure_pro}} panggilan per jam, tanpa batas harian maupun bulanan, seharga {{prix_pro}} belum termasuk PPN per bulan.',
      ].join('\n\n'),
      bouton: 'Lihat paket',
    },
    limite_appels_mois_solo_100: {
      sujet: 'Ruang kerja Anda telah mencapai batas panggilan bulan ini',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} telah mencapai {{limite_mois}} panggilan API yang diizinkan paket Solo per bulan. Panggilan ditolak sampai tanggal 1 bulan depan.',
        'Paket Pro mengizinkan {{limite_heure_pro}} panggilan per jam, tanpa batas harian maupun bulanan, seharga {{prix_pro}} belum termasuk PPN per bulan.',
      ].join('\n\n'),
      bouton: 'Lihat paket',
    },
    conversations_bientot_effacees: {
      sujet: '{{conversations}} percakapan akan dihapus dari Messaging Me dalam {{horizon}} hari',
      corps: [
        'Halo,',
        'Setidaknya {{conversations}} percakapan di ruang kerja {{espace}} akan dihapus dari Messaging Me dalam {{horizon}} hari ke depan: paket Free menyimpan percakapan selama {{conservation}} hari setelah pesan terakhirnya.',
        'Beralihlah ke Pro sekarang dan percakapan itu tetap tersimpan: riwayat bertahan {{conservation_pro}} hari, di Inbox maupun untuk AI dan alat Anda, seharga {{prix_pro}} belum termasuk PPN per bulan.',
        'Kontak Anda tetap ada, dan jika Anda juga memakai WhatsApp di ponsel, tidak ada yang dihapus di sana.',
      ].join('\n\n'),
      bouton: 'Simpan percakapan saya',
    },
    limite_contacts_80: {
      sujet: 'Anda mendekati batas kontak',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} memiliki {{contacts}} dari {{limite}} kontak yang diizinkan paket Free, termasuk yang lebih dulu menulis kepada Anda. Setelah itu, kontak tidak bisa lagi dibuat atau diimpor, dan pelanggan baru yang menulis kepada Anda tidak akan masuk ke Messaging Me.',
        'Paket Pro mengizinkan {{limite_pro}}.',
      ].join('\n\n'),
      bouton: 'Lihat paket',
    },
    limite_contacts_solo_80: {
      sujet: 'Anda mendekati batas kontak',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} memiliki {{contacts}} dari {{limite}} kontak yang diizinkan paket Solo, termasuk yang lebih dulu menulis kepada Anda. Setelah itu, kontak tidak bisa lagi dibuat atau diimpor, dan pelanggan baru yang menulis kepada Anda tidak akan masuk ke Messaging Me.',
        'Paket Pro mengizinkan {{limite_pro}}.',
      ].join('\n\n'),
      bouton: 'Lihat paket',
    },
    limite_contacts_100: {
      sujet: 'Batas tercapai: ruang kerja Free Anda penuh',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} telah mencapai {{limite}} kontak yang diizinkan paket Free, termasuk yang lebih dulu menulis kepada Anda: membuat atau mengimpor kontak ditolak, dan pelanggan baru yang menulis kepada Anda tidak lagi masuk ke Messaging Me (pesannya tidak tercatat di sana, dan agen AI Anda tidak membalasnya).',
        'Beralih ke Pro untuk mengelola hingga {{limite_pro}} kontak, sekarang juga, atau hapus kontak yang tidak lagi Anda perlukan dengan meminta AI Anda.',
      ].join('\n\n'),
      bouton: 'Beralih ke Pro',
    },
    limite_contacts_solo_100: {
      sujet: 'Batas tercapai: ruang kerja Solo Anda penuh',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} telah mencapai {{limite}} kontak yang diizinkan paket Solo, termasuk yang lebih dulu menulis kepada Anda: membuat atau mengimpor kontak ditolak, dan pelanggan baru yang menulis kepada Anda tidak lagi masuk ke Messaging Me (pesannya tidak tercatat di sana, dan agen AI Anda tidak membalasnya).',
        'Beralih ke Pro untuk mengelola hingga {{limite_pro}} kontak, sekarang juga, atau hapus kontak yang tidak lagi Anda perlukan dengan meminta AI Anda.',
      ].join('\n\n'),
      bouton: 'Beralih ke Pro',
    },
    limite_contacts_depassee: {
      sujet: 'Ruang kerja Free Anda memiliki terlalu banyak kontak',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} memiliki {{contacts}} kontak, dari batas {{limite}} pada paket Free (termasuk yang lebih dulu menulis kepada Anda). Hapus setidaknya {{a_supprimer}} di antaranya untuk kembali ke batas, dan beberapa lagi untuk memberi ruang, dengan meminta AI Anda: selama ruang kerja melebihi batasnya, penghapusan ini tidak dibatasi per hari.',
        'Selama ruang kerja penuh, tidak ada kontak yang bisa dibuat atau diimpor, dan pelanggan baru yang menulis kepada Anda tidak masuk ke Messaging Me (pesannya tidak tercatat di sana, dan agen AI Anda tidak membalasnya). Kontak Anda saat ini tetap menulis kepada Anda dan menerima pesan Anda seperti sebelumnya.',
        'Beralih ke Pro untuk mengelola hingga {{limite_pro}} kontak, sekarang juga.',
      ].join('\n\n'),
      bouton: 'Lihat paket saya',
    },
    limite_contacts_solo_depassee: {
      sujet: 'Ruang kerja Solo Anda memiliki terlalu banyak kontak',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} memiliki {{contacts}} kontak, dari batas {{limite}} pada paket Solo (termasuk yang lebih dulu menulis kepada Anda). Hapus setidaknya {{a_supprimer}} di antaranya untuk kembali ke batas, dan beberapa lagi untuk memberi ruang, dengan meminta AI Anda: selama ruang kerja melebihi batasnya, penghapusan ini tidak dibatasi per hari.',
        'Selama ruang kerja penuh, tidak ada kontak yang bisa dibuat atau diimpor, dan pelanggan baru yang menulis kepada Anda tidak masuk ke Messaging Me (pesannya tidak tercatat di sana, dan agen AI Anda tidak membalasnya). Kontak Anda saat ini tetap menulis kepada Anda dan menerima pesan Anda seperti sebelumnya.',
        'Beralih ke Pro untuk mengelola hingga {{limite_pro}} kontak, sekarang juga.',
      ].join('\n\n'),
      bouton: 'Lihat paket saya',
    },
    limite_contacts_pro_80: {
      sujet: 'Anda mendekati batas kontak',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} memiliki {{contacts}} dari {{limite}} kontak yang diizinkan paket Pro, termasuk yang lebih dulu menulis kepada Anda. Setelah itu, kontak tidak bisa lagi dibuat atau diimpor, dan pelanggan baru yang menulis kepada Anda tidak akan masuk ke Messaging Me.',
        'Tambahkan {{contacts_pack}} kontak seharga {{prix_pack_mois}} belum termasuk PPN per bulan ({{prix_pack_an}} belum termasuk PPN per tahun dengan Pro tahunan), dalam satu klik dari halaman Paket. Paket Business menawarkan lebih banyak: mintalah dari halaman yang sama.',
      ].join('\n\n'),
      bouton: 'Tambah kontak',
    },
    limite_contacts_pro_100: {
      sujet: 'Batas tercapai: ruang kerja Pro Anda penuh',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} telah mencapai {{limite}} kontak yang diizinkan paket Pro, termasuk yang lebih dulu menulis kepada Anda: membuat atau mengimpor kontak ditolak, dan pelanggan baru yang menulis kepada Anda tidak lagi masuk ke Messaging Me (pesannya tidak tercatat di sana, dan agen AI Anda tidak membalasnya).',
        'Tambahkan {{contacts_pack}} kontak seharga {{prix_pack_mois}} belum termasuk PPN per bulan ({{prix_pack_an}} belum termasuk PPN per tahun dengan Pro tahunan), dalam satu klik dari halaman Paket: batasnya naik begitu pembayaran diterima. Paket Business menawarkan lebih banyak, atau hapus kontak yang tidak lagi Anda perlukan.',
      ].join('\n\n'),
      bouton: 'Tambah kontak',
    },
    limite_contacts_business_80: {
      sujet: 'Anda mendekati batas kontak',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} memiliki {{contacts}} dari {{limite}} kontak yang diizinkan paket Business, termasuk yang lebih dulu menulis kepada Anda. Setelah itu, kontak tidak bisa lagi dibuat atau diimpor, dan pelanggan baru yang menulis kepada Anda tidak akan masuk ke Messaging Me.',
        'Paket Enterprise menyesuaikan jumlah kontak dengan kebutuhan Anda: mintalah dari halaman Paket.',
      ].join('\n\n'),
      bouton: 'Lihat paket',
    },
    limite_contacts_business_100: {
      sujet: 'Batas tercapai: ruang kerja Business Anda penuh',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} telah mencapai {{limite}} kontak yang diizinkan paket Business, termasuk yang lebih dulu menulis kepada Anda: membuat atau mengimpor kontak ditolak, dan pelanggan baru yang menulis kepada Anda tidak lagi masuk ke Messaging Me (pesannya tidak tercatat di sana, dan agen AI Anda tidak membalasnya).',
        'Paket Enterprise menyesuaikan jumlah kontak dengan kebutuhan Anda: mintalah dari halaman Paket, atau hapus kontak yang tidak lagi Anda perlukan.',
      ].join('\n\n'),
      bouton: 'Lihat paket',
    },
    limite_contacts_business_pack_80: {
      sujet: 'Anda mendekati batas kontak',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} memiliki {{contacts}} dari {{limite}} kontak yang diizinkan paket Business, termasuk yang lebih dulu menulis kepada Anda. Setelah itu, kontak tidak bisa lagi dibuat atau diimpor, dan pelanggan baru yang menulis kepada Anda tidak akan masuk ke Messaging Me.',
        'Tambahkan {{contacts_pack}} kontak seharga {{prix_pack_mois}} belum termasuk PPN per bulan, dalam satu klik dari halaman Paket.',
      ].join('\n\n'),
      bouton: 'Tambah kontak',
    },
    limite_contacts_business_pack_100: {
      sujet: 'Batas tercapai: ruang kerja Business Anda penuh',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} telah mencapai {{limite}} kontak yang diizinkan paket Business, termasuk yang lebih dulu menulis kepada Anda: membuat atau mengimpor kontak ditolak, dan pelanggan baru yang menulis kepada Anda tidak lagi masuk ke Messaging Me (pesannya tidak tercatat di sana, dan agen AI Anda tidak membalasnya).',
        'Tambahkan {{contacts_pack}} kontak seharga {{prix_pack_mois}} belum termasuk PPN per bulan, dalam satu klik dari halaman Paket: batasnya naik begitu pembayaran diterima. Atau hapus kontak yang tidak lagi Anda perlukan.',
      ].join('\n\n'),
      bouton: 'Tambah kontak',
    },
    espace_plein_entrant: {
      sujet: 'Ruang kerja Anda penuh: seorang pelanggan baru tidak masuk',
      corps: [
        'Halo,',
        'Seorang pelanggan baru menulis kepada Anda di WhatsApp, tetapi ruang kerja {{espace}} sudah memiliki {{limite}} kontak yang diizinkan paketnya: pesannya tidak masuk ke Messaging Me. Pelanggan itu tidak memiliki data kontak maupun percakapan, dan agen AI Anda tidak membalasnya.',
        'Beralih ke paket di atasnya untuk menerima semua pelanggan Anda, atau hapus kontak yang tidak lagi Anda perlukan dengan meminta AI Anda.',
        'Peringatan ini dikirim paling banyak sekali sehari.',
      ].join('\n\n'),
      bouton: 'Lihat paket',
    },
    espace_plein_entrant_business: {
      sujet: 'Ruang kerja Anda penuh: seorang pelanggan baru tidak masuk',
      corps: [
        'Halo,',
        'Seorang pelanggan baru menulis kepada Anda di WhatsApp, tetapi ruang kerja {{espace}} sudah memiliki {{limite}} kontak yang diizinkan paket Business Anda: pesannya tidak masuk ke Messaging Me. Pelanggan itu tidak memiliki data kontak maupun percakapan, dan agen AI Anda tidak membalasnya.',
        'Tambahkan {{contacts_pack}} kontak seharga {{prix_pack_mois}} belum termasuk PPN per bulan, dalam satu klik dari halaman Paket, atau hapus kontak yang tidak lagi Anda perlukan dengan meminta AI Anda.',
        'Peringatan ini dikirim paling banyak sekali sehari.',
      ].join('\n\n'),
      bouton: 'Tambah kontak',
    },
    limite_contacts_entreprise_80: {
      sujet: 'Anda mendekati batas kontak dalam kontrak Anda',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} memiliki {{contacts}} dari {{limite}} kontak yang ditetapkan kontrak Enterprise Anda, termasuk yang lebih dulu menulis kepada Anda.',
        'Untuk menaikkan batas ini, hubungi kami dari Dukungan di konsol: kami menyesuaikannya dengan kebutuhan Anda.',
      ].join('\n\n'),
      bouton: 'Tulis ke Dukungan',
    },
    limite_contacts_entreprise_100: {
      sujet: 'Batas tercapai: ruang kerja Enterprise Anda penuh',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} telah mencapai {{limite}} kontak yang ditetapkan kontrak Enterprise Anda, termasuk yang lebih dulu menulis kepada Anda: membuat atau mengimpor kontak ditolak, dan pelanggan baru yang menulis kepada Anda tidak lagi masuk ke Messaging Me (pesannya tidak tercatat di sana, dan agen AI Anda tidak membalasnya).',
        'Hubungi kami dari Dukungan di konsol: kami menaikkan batas Anda.',
      ].join('\n\n'),
      bouton: 'Tulis ke Dukungan',
    },
    limite_contacts_entreprise_remplacement: {
      sujet: 'Batas tercapai: kontak terlama Anda akan memberi tempat',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} telah mencapai {{limite}} kontak yang ditetapkan kontrak Enterprise Anda, termasuk yang lebih dulu menulis kepada Anda. Opsi “kontak terlama memberi tempat” aktif: mulai sekarang, setiap kontak baru menghapus kontak terlama, beserta percakapan, pesan, dan analisisnya. Ini tidak bisa dibatalkan.',
        'Untuk mempertahankan semua kontak Anda, hubungi kami dari Dukungan di konsol: kami menaikkan batas Anda.',
      ].join('\n\n'),
      bouton: 'Tulis ke Dukungan',
    },
    espace_plein_entrant_entreprise: {
      sujet: 'Ruang kerja Anda penuh: seorang pelanggan baru tidak masuk',
      corps: [
        'Halo,',
        'Seorang pelanggan baru menulis kepada Anda di WhatsApp, tetapi ruang kerja {{espace}} sudah memiliki {{limite}} kontak yang ditetapkan kontrak Enterprise Anda: pesannya tidak masuk ke Messaging Me. Pelanggan itu tidak memiliki data kontak maupun percakapan, dan agen AI Anda tidak membalasnya.',
        'Hubungi kami dari Dukungan di konsol: kami menaikkan batas Anda.',
        'Peringatan ini dikirim paling banyak sekali sehari.',
      ].join('\n\n'),
      bouton: 'Tulis ke Dukungan',
    },
    transfert_equipe: {
      sujet: 'Sebuah percakapan menunggu tim Anda: {{contact}}',
      corps: [
        'Halo,',
        'Percakapan dengan {{contact}} baru saja dialihkan ke tim ruang kerja {{espace}}: kontak ini menunggu balasan.',
        'Anda bisa membalas dengan bebas sampai {{fin_fenetre}}; setelah itu, diperlukan template yang disetujui (nomor yang tertaut lewat aplikasi WhatsApp Business tidak memiliki batas ini).',
      ].join('\n\n'),
      bouton: 'Buka percakapan',
    },
    transfert_equipe_free: {
      sujet: 'Sebuah percakapan menunggu balasan Anda: {{contact}}',
      corps: [
        'Halo,',
        'Percakapan dengan {{contact}} baru saja dialihkan ke tim ruang kerja {{espace}}: kontak ini menunggu balasan.',
        'Balas dari AI Anda, dengan meminta percakapan yang menunggu balasan, atau dari aplikasi Anda. Dengan cara mana pun, balasan itu bebas sampai {{fin_fenetre}}; setelah itu, diperlukan template yang disetujui (nomor yang tertaut lewat aplikasi WhatsApp Business tidak memiliki batas ini).',
        'Inbox di konsol, untuk membalas sebagai tim, termasuk dalam paket Pro.',
      ].join('\n\n'),
      bouton: 'Lihat paket Pro',
    },
    transfert_equipe_site: {
      sujet: 'Seorang pengunjung situs web Anda menunggu tim Anda: {{contact}}',
      corps: [
        'Halo,',
        'Seorang pengunjung situs web Anda ({{contact}}) menunggu balasan: percakapannya baru saja dialihkan ke tim ruang kerja {{espace}}.',
        'Anda bisa membalas kapan saja, dari AI Anda atau dari aplikasi Anda: Live Chat tidak memiliki batas 24 jam. Pengunjung akan membaca balasan Anda di sana jika masih berada di situs web Anda, atau pada kunjungan berikutnya.',
      ].join('\n\n'),
      bouton: 'Buka percakapan',
    },
    bienvenue: {
      sujet: 'Selamat datang di Messaging Me',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} Anda sudah siap. Tiga langkah untuk mulai menggunakannya: hubungkan nomor WhatsApp Anda, buat agen AI dari situs web Anda agar menjawab pelanggan, dan tambahkan balon WhatsApp ke situs web Anda.',
        'Semuanya bisa dilakukan dari konsol, atau dengan meminta AI Anda: AI Anda mengenal setiap langkah dan melanjutkan dari titik terakhir Anda.',
      ].join('\n\n'),
      bouton: 'Buka konsol',
    },
    relance_numero: {
      sujet: 'Nomor WhatsApp Anda belum terhubung',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} belum memiliki nomor WhatsApp. Ini langkah pertama: tanpa nomor, pelanggan tidak bisa menulis kepada Anda.',
        'Hubungkan nomor Anda sendiri, atau ambil nomor yang disediakan dalam beberapa menit, dari halaman “Hubungkan WhatsApp” di konsol, atau minta AI Anda. Panduan mengarahkan Anda ke cara yang tepat, dalam beberapa pertanyaan.',
      ].join('\n\n'),
      bouton: 'Temukan cara saya',
    },
    relance_repondeur: {
      sujet: 'Nomor Anda terhubung: siapa yang menjawab pelanggan Anda?',
      corps: [
        'Halo,',
        'Nomor WhatsApp ruang kerja {{espace}} sudah terhubung, tetapi belum ada penjawab otomatis: setiap pesan menunggu dibalas oleh seseorang di tim Anda.',
        'Buat agen AI dari situs web Anda dalam beberapa menit, atau minta AI Anda: pelanggan Anda akan mendapat jawaban kapan saja.',
      ].join('\n\n'),
      bouton: 'Buat agen AI',
    },
    relance_silence: {
      sujet: 'Nomor WhatsApp Anda belum menerima pesan apa pun',
      corps: [
        'Halo,',
        'Nomor WhatsApp ruang kerja {{espace}} sudah berjalan selama seminggu, tetapi belum menerima atau mengirim pesan apa pun.',
        'Agar pelanggan menulis kepada Anda, tambahkan balon WhatsApp ke situs web Anda, atau bagikan nomor Anda. AI Anda bisa membuat balon itu dan memberi Anda kode untuk ditempel.',
      ].join('\n\n'),
      bouton: 'Tambahkan balon WhatsApp',
    },
    recap_semaine: {
      sujet: 'Minggu Anda di WhatsApp: {{messages_recus}} pesan diterima',
      corps: [
        'Halo,',
        'Minggu {{semaine_du}} untuk ruang kerja {{espace}}:\n{{messages_recus}} pesan diterima, {{messages_envoyes}} dikirim, {{conversations}} percakapan, {{demandes}} di antaranya dialihkan ke tim Anda.\nSisa kredit AI: {{credit}}.',
        'Paket Pro menambahkan statistik terperinci, Inbox tim, dan skenario, tanpa batas template.',
      ].join('\n\n'),
      bouton: 'Lihat paket',
    },
    shopify_limite_contacts: {
      sujet: 'Pelanggan toko Shopify Anda tidak lagi menerima pesannya',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} telah mencapai batas kontak paketnya: pesan pesanan dari toko {{boutique}} tidak lagi terkirim ke pelanggan baru. Pelanggan yang sudah ada di kontak Anda tetap menerimanya.',
        'Tingkatkan paket Anda agar setiap pelanggan kembali menerima konfirmasinya.',
      ].join('\n\n'),
      bouton: 'Lihat paket',
    },
    woocommerce_limite_contacts: {
      sujet: 'Pelanggan toko WooCommerce Anda tidak lagi menerima pesannya',
      corps: [
        'Halo,',
        'Ruang kerja {{espace}} telah mencapai batas kontak paketnya: pesan pesanan dari toko {{boutique}} tidak lagi terkirim ke pelanggan baru. Pelanggan yang sudah ada di kontak Anda tetap menerimanya.',
        'Tingkatkan paket Anda agar setiap pelanggan kembali menerima konfirmasinya.',
      ].join('\n\n'),
      bouton: 'Lihat paket',
    },
    woocommerce_cles_refusees: {
      sujet: 'Toko WooCommerce Anda terputus',
      corps: [
        'Halo,',
        'Toko {{boutique}} kini menolak kunci ruang kerja {{espace}}: kunci itu dihapus atau dicabut di WooCommerce. Toko terputus, dan pesan pesanannya tidak lagi terkirim.',
        'Untuk melanjutkannya, hubungkan lagi toko dari Alat > Integrasi > WooCommerce.',
      ].join('\n\n'),
      bouton: 'Hubungkan lagi toko',
    },
    shopify_demande_donnees: {
      sujet: 'Seorang pelanggan toko Shopify Anda meminta datanya',
      corps: [
        'Halo,',
        'Shopify meneruskan permintaan seorang pelanggan toko {{boutique}} yang ingin mengetahui data yang Anda simpan tentang dirinya. Permintaan itu, beserta nama pelanggan, ada di admin toko Anda.',
        'Di ruang kerja {{espace}}, data kontaknya bisa ditemukan lewat nomor telepon di kontak konsol, atau dari AI Anda dengan alat get_contact. Andalah yang harus menjawabnya.',
      ].join('\n\n'),
      bouton: null,
    },
    scenario_programme_en_ligne: {
      sujet: 'Skenario “{{scenario}}” Anda sudah aktif',
      corps: [
        'Halo,',
        'Meta menyetujui template yang Anda tulis di skenario “{{scenario}}”: versi yang Anda publikasikan sudah aktif, dan kontak Anda kini menerimanya.',
      ].join('\n\n'),
      bouton: 'Buka skenario',
    },
    scenario_programme_refuse: {
      sujet: '“{{scenario}}” tidak jadi aktif',
      corps: [
        'Halo,',
        'Versi skenario “{{scenario}}” yang Anda publikasikan tidak jadi diterapkan: {{raison}}. Tidak ada yang berubah bagi kontak Anda: versi sebelumnya tetap berjalan.',
        'Perbaiki blok itu di editor, lalu publikasikan lagi.',
      ].join('\n\n'),
      bouton: 'Perbaiki skenario',
    },
    application_numero_coupe: {
      sujet: 'WhatsApp memutus nomor Anda',
      corps: [
        'Halo,',
        'WhatsApp memutus nomor {{numero}}, yang tertaut ke ruang kerja {{espace}} lewat aplikasi WhatsApp Business: tidak ada lagi pesan yang keluar atau masuk lewat Messaging Me.',
        'Nomor yang diputus WhatsApp tidak bisa ditautkan lagi. Tanyakan langkah berikutnya kepada AI Anda: nomor lain, atau API WhatsApp resmi dengan akun Meta Business.',
      ].join('\n\n'),
      bouton: null,
    },
    application_premiers_geles: {
      sujet: 'WhatsApp menolak sebuah pesan dari nomor Anda',
      corps: [
        'Halo,',
        'WhatsApp menolak pesan pertama dari nomor {{numero}}, yang tertaut ke ruang kerja {{espace}} lewat aplikasi WhatsApp Business. Pesan pertama dari nomor ini (Shopify, AI Anda, API) ditangguhkan selama 72 jam.',
        'Balasan kepada pelanggan yang menulis kepada Anda tetap terkirim.',
      ].join('\n\n'),
      bouton: null,
    },
    application_appareil_retire: {
      sujet: 'Nomor WhatsApp Anda tidak lagi tertaut',
      corps: [
        'Halo,',
        'Nomor {{numero}} tidak lagi tertaut ke ruang kerja {{espace}}: perangkat Messaging Me dihapus dari ponsel (WhatsApp Business, Perangkat tertaut). Tidak ada lagi pesan yang keluar atau masuk lewat Messaging Me.',
        'Untuk menautkannya lagi, minta tautan koneksi baru kepada AI Anda: cukup pindai kode QR.',
      ].join('\n\n'),
      bouton: null,
    },
    application_en_sommeil: {
      sujet: 'Nomor WhatsApp Anda sedang tidur',
      corps: [
        'Halo,',
        'Nomor {{numero}}, yang tertaut ke ruang kerja {{espace}} lewat aplikasi WhatsApp Business, tidak menerima atau mengirim pesan selama {{jours}} hari: koneksinya ditidurkan. Selama tidur, pesan yang diterimanya tidak sampai ke Messaging Me.',
        'Untuk membangunkannya, minta tautan koneksi baru kepada AI Anda.',
      ].join('\n\n'),
      bouton: null,
    },
    suivi_correction_prete: {
      sujet: 'Sebuah perbaikan menunggu klik Anda di ruang kerja {{espace}}',
      corps: [
        'Halo,',
        'Setelah sebuah konfigurasi mulai digunakan di ruang kerja {{espace}}, pemantauan kami menemukan hal yang tidak berjalan sesuai rencana:',
        '{{defauts}}',
        'Asisten AI konsol telah menyiapkan perbaikan. Tidak ada yang berubah sampai Anda mengeklik: buka “Lihat perbaikan”, baca apa yang dilakukannya, lalu klik tombol di halaman itu.',
        'Tombol itu berlaku sampai {{expire_le}}. Setelah itu, minta lagi perbaikannya kepada asisten AI konsol.',
      ].join('\n\n'),
      bouton: 'Lihat perbaikan',
    },
    suivi_sans_credit: {
      sujet: 'Sebuah perbaikan tidak bisa disiapkan: kredit AI habis',
      corps: [
        'Halo,',
        'Setelah sebuah konfigurasi mulai digunakan di ruang kerja {{espace}}, pemantauan kami menemukan hal yang tidak berjalan sesuai rencana:',
        '{{defauts}}',
        'Asisten AI konsol tidak bisa menyiapkan perbaikan: kredit AI ruang kerja sudah habis. Isi ulang dengan “Isi ulang kredit AI”, lalu minta perbaikannya kepada asisten AI konsol (“Bantuan”, lalu “Minta didampingi”, di kanan atas setiap layar).',
      ].join('\n\n'),
      bouton: 'Isi ulang kredit AI',
    },
    suivi_sans_correction: {
      sujet: 'Sebuah perbaikan perlu dilanjutkan di ruang kerja {{espace}}',
      corps: [
        'Halo,',
        'Setelah sebuah konfigurasi mulai digunakan di ruang kerja {{espace}}, pemantauan kami menemukan hal yang tidak berjalan sesuai rencana:',
        '{{defauts}}',
        'Asisten AI konsol tidak bisa menyiapkan perbaikan itu sendiri. Lanjutkan di konsol bersama asisten (“Bantuan”, lalu “Minta didampingi”, di kanan atas setiap layar), atau minta AI Anda.',
      ].join('\n\n'),
      bouton: 'Buka konsol',
    },
    suivi_sans_correction_claude: {
      sujet: 'Sebuah perbaikan untuk diminta kepada AI Anda di ruang kerja {{espace}}',
      corps: [
        'Halo,',
        'Setelah sebuah konfigurasi mulai digunakan di ruang kerja {{espace}}, pemantauan kami menemukan hal yang tidak berjalan sesuai rencana:',
        '{{defauts}}',
        'Minta perbaikannya kepada AI Anda: AI Anda menyiapkannya bersama Anda, lalu Anda menerapkannya dalam satu klik.',
      ].join('\n\n'),
      bouton: null,
    },
  },
  aide: {
    depannage: { libelle: 'Tertahan? Pemecahan masalah, langkah demi langkah', page: 'https://app.messagingme.fr/id/bantuan/mengatasi-masalah-koneksi-nomor/' },
    guide: { libelle: 'Hubungkan nomor saya: panduan, dalam beberapa pertanyaan', page: 'https://app.messagingme.fr/id/bantuan/panduan-nomor-whatsapp/' },
    application: { libelle: 'Tetap memakai aplikasi WhatsApp Business saya, langkah demi langkah', page: 'https://app.messagingme.fr/id/bantuan/mempertahankan-aplikasi-whatsapp-business/' },
    agent: { libelle: 'Buat agen AI, langkah demi langkah', page: 'https://app.messagingme.fr/id/bantuan/membuat-agen-ai/' },
    bulle: { libelle: 'Pasang balon WhatsApp di situs saya, langkah demi langkah', page: 'https://app.messagingme.fr/id/bantuan/memasang-gelembung-whatsapp-di-situs-saya/' },
    inbox: { libelle: 'Balas pelanggan di Inbox, langkah demi langkah', page: 'https://app.messagingme.fr/id/bantuan/membalas-di-inbox/' },
    chezMeta: { libelle: 'Yang Anda perlukan di Meta, langkah demi langkah', page: 'https://app.messagingme.fr/id/bantuan/yang-diperlukan-di-meta/' },
    payerMeta: { libelle: 'Bayar Meta: kartu Anda, atau lini kredit', page: 'https://app.messagingme.fr/id/bantuan/membayar-meta-memasang-kartu/' },
    offre: { libelle: 'Pilih paket saya: isi setiap paket', page: 'https://app.messagingme.fr/id/bantuan/memilih-paket-saya/' },
    shopify: { libelle: 'Hubungkan toko Shopify saya, langkah demi langkah', page: 'https://app.messagingme.fr/id/bantuan/menghubungkan-toko-shopify-saya/' },
    blocTemplate: { libelle: 'Blok “Kirim template”, langkah demi langkah', page: 'https://app.messagingme.fr/id/bantuan/blok-kirim-template/' },
  },
};
