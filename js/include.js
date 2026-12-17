(function () {
  // Начертания, без которых первый экран выглядит не так, как задуман. Ждём именно
  // их поимённо, а не document.fonts.ready: ready резолвится, только когда доедут
  // ВСЕ шрифты, которые страница успела запросить, — включая Moula-Bold в скрытой
  // плашке навигации и Moula-Regular в модалках. Показ первого экрана не должен
  // зависеть от того, что нужно совсем другим блокам.
  var CRITICAL_FONTS = [
    '400 1em Soledago', // заголовок "ЗАИСЬ"
    '500 1em Moula',    // "всё будет", "алеся мал", заголовки категорий
    '100 1em Moula'     // подписи вокруг hero, роль и текст в about
  ];

  // Предохранитель: если шрифт не доедет (404, оффлайн, очень медленная сеть),
  // страница обязана показаться всё равно — пусть системным шрифтом, но показаться.
  // Невидимый сайт хуже некрасивого.
  var REVEAL_TIMEOUT = 2500;

  // Второй предохранитель, главный. Он не про шрифты, а про саму сборку страницы:
  // через столько миллисекунд после старта скрипта сайт запускается с тем, что
  // успело доехать, даже если какой-то include ещё висит в воздухе.
  //
  // Зачем. Страница скрыта (html:not(.fonts-ready) body { visibility: hidden }), и
  // снимал заслонку только успешный .then() на Promise.all всех fetch'ей. Промис,
  // который не разрешается и не отклоняется, — обычное дело на плохом соединении:
  // через VPN запрос нередко просто зависает, а не падает с ошибкой. Для человека
  // это выглядело как «сайт не открывается»: белый экран навсегда, хотя шапка и
  // первый экран, может, уже доехали. 15.11.2026 на это и пожаловались
  // пользователи с включённым VPN.
  var BOOT_TIMEOUT = 8000;

  // Сколько ждём один include, прежде чем оборвать запрос и попробовать второй раз.
  // Обрыв важнее повтора: пока висит первый запрос, браузер держит соединение и
  // следующие файлы за ним в очереди.
  var FETCH_TIMEOUT = 5000;

  // fetch, который гарантированно завершается: по таймауту сам себя обрывает.
  // AbortController есть во всех браузерах, где есть fetch, но проверяем — без него
  // просто работаем как раньше, без обрыва.
  function fetchWithTimeout(url, ms) {
    if (typeof AbortController !== 'function') return fetch(url);
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, ms);
    return fetch(url, { signal: ctrl.signal }).then(
      function (res) { clearTimeout(timer); return res; },
      function (err) { clearTimeout(timer); throw err; }
    );
  }

  // Таймер карусели не должен показывать пустой кадр при сбое сети.
  function prepareShapes(deco) {
    var shapes = Array.from(deco.querySelectorAll('img.shape'));
    if (!shapes.length) return;
    var ready = [];
    deco.classList.add('is-empty');

    function watch(img) {
      var retried = false;
      img.classList.add('is-pending');
      function loaded() {
        img.classList.remove('is-pending');
        deco.classList.remove('is-empty');
        ready.push(img);
        // Одна готовая фигура видна постоянно, две чередуются до загрузки третьей.
        ready.forEach(function (item, index) {
          item.classList.toggle('is-only', ready.length === 1);
          item.classList.toggle('is-pair', ready.length === 2);
          item.classList.toggle('is-second', ready.length === 2 && index === 1);
        });
      }
      function failed() {
        if (retried) return;
        retried = true;
        setTimeout(function () { img.src += '?retry=1'; }, 400);
      }
      if (img.complete && img.naturalWidth) {
        loaded();
        return;
      }
      img.addEventListener('load', loaded, { once: true });
      img.addEventListener('error', failed, { once: true });
      if (img.complete) failed();
    }
    shapes.forEach(watch);
  }

  function loadOne(node) {
    var url = node.getAttribute('data-include');
    function attempt(tries) {
      return fetchWithTimeout(url, FETCH_TIMEOUT)
        .then(function (res) {
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return res.text();
        })
        .then(function (html) {
          var tmp = document.createElement('div');
          tmp.innerHTML = html.trim();
          var content = tmp.firstElementChild;
          // Узел мог уже уехать из документа (страница запустилась по таймауту и
          // кто-то успел его тронуть) — replaceWith на таком узле безвреден, но
          // проверка дешевле исключения.
          if (content && node.parentNode) {
            content.querySelectorAll('.deco').forEach(prepareShapes);
            node.replaceWith(content);
          }
        })
        .catch(function (err) {
          // Одна повторная попытка: обрыв по таймауту и единичный сбой соединения
          // лечатся именно ей. Дальше не настаиваем — страница важнее блока.
          if (tries > 0) return attempt(tries - 1);
          console.error('Failed to load include:', url, err);
        });
    }
    return attempt(1);
  }

  function loadIncludes() {
    var nodes = Array.prototype.slice.call(document.querySelectorAll('[data-include]'));
    return Promise.all(nodes.map(loadOne));
  }

  // Пункт меню текущей страницы подсвечивается сам: раньше «is-active» был вписан
  // в partials/header.html руками, и на второй странице подсветка осталась бы на
  // портфолио. Шапка одна на все страницы, поэтому сравниваем с именем файла.
  function markActiveNav() {
    var page = location.pathname.split('/').pop() || 'index.html';
    var items = document.querySelectorAll('.logo-nav__item[href]');
    Array.prototype.forEach.call(items, function (item) {
      var href = item.getAttribute('href').split('/').pop();
      item.classList.toggle('is-active', href === page);
    });
  }

  // Вызывается ровно один раз — из ветки "шрифты готовы" или из таймаута, что
  // наступит раньше.
  var revealed = false;
  function reveal() {
    if (revealed) return;
    revealed = true;
    document.documentElement.classList.add('fonts-ready');
  }

  function waitForFonts() {
    // Старые браузеры без CSS Font Loading API — показываем сразу, для них поведение
    // просто откатывается к прежнему (шрифт подменится по мере загрузки).
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    return Promise.all(CRITICAL_FONTS.map(function (font) {
      // .load() отклоняется, если начертание не нашлось — ловим здесь, чтобы одно
      // сломанное не заблокировало показ остальных.
      return document.fonts.load(font).catch(function () {});
    }));
  }

  function loadPageScripts() {
    // Какой скрипт страницы подключать — написано на самом теге include.js
    // (data-main). У портфолио это js/main.js, у магазина — свой набор.
    var self = document.querySelector('script[src$="include.js"]');
    var main = self && self.hasAttribute('data-main') ? self.getAttribute('data-main') : 'js/main.js';
    // Можно перечислить несколько файлов через запятую — у магазина их два.
    main.split(',').forEach(function (src) {
      src = src.trim();
      if (!src) return;
      var script = document.createElement('script');
      // Обязательно: у скрипта, добавленного через JS, async по умолчанию true, и
      // файлы выполнились бы в случайном порядке. А pointer.js должен отработать
      // раньше страничного скрипта — тот сразу зовёт Pointer.
      script.async = false;
      script.src = src;
      document.body.appendChild(script);
    });
  }

  // Запуск страницы. Идемпотентен: зовёт его и ветка «include'ы собраны», и
  // предохранитель по BOOT_TIMEOUT — кто первый.
  var booted = false;
  function boot() {
    if (booted) return;
    booted = true;

    // Перевод — до того, как страница показана (заслонку снимает reveal ниже): на
    // английской версии русский текст не должен мелькнуть даже на кадр. Если
    // i18n.js не подключён, всё работает как раньше.
    if (window.I18N) window.I18N.apply();

    // Порядок важен: сначала include'ы в DOM, потом ожидание шрифтов, и только потом
    // main.js. Так main.js меряет rest-позиции для доджа уже после того, как метрики
    // Moula/Soledago применились, — иначе он кэширует ширины фолбэк-шрифта и зоны
    // реакции не совпадают с реальными буквами (его собственный пересчёт по
    // document.fonts.ready остаётся как подстраховка, но теперь почти не нужен).
    setTimeout(reveal, REVEAL_TIMEOUT);

    waitForFonts().then(function () {
      reveal();
      markActiveNav();
      loadPageScripts();
    });
  }

  // Предохранитель вешаем СРАЗУ, а не внутри .then() сборки: смысл его как раз в
  // том, чтобы сработать, когда сборка не завершилась ни успехом, ни ошибкой.
  setTimeout(boot, BOOT_TIMEOUT);

  loadIncludes().then(boot);
})();
