// LE MINUTEUR DE LA CLOCHE DE L'INBOX (`repeterHorsPage`, web/lib/poll.ts). Il vit dans un worker parce qu'un navigateur ralentit à une
// minute les minuteurs d'un onglet caché, pas les siens. Il ne lit rien et n'appelle rien : il dit à la page qu'il est l'heure, à 20 % près
// comme les autres relevés.
onmessage = function (e) {
  (function tour() {
    setTimeout(function () { postMessage(0); tour(); }, e.data * (0.8 + Math.random() * 0.4));
  })();
};
