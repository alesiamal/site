/* Общий слой указателя и «убегание» элементов от курсора.
   Этим пользуются обе страницы: портфолио (js/main.js) и магазин (js/shop.js),
   поэтому код живёт отдельно, а не внутри main.js, который весь про hero и модалки.

   Подключается ПЕРЕД страничным скриптом (см. data-main у include.js).

   ПРО СКРОЛЛ. preventDefault не зовём нигде и намеренно: отбирать у браузера жест
   нельзя, листать страницу — единственный способ её смотреть.

   Зато сам жест мы различаем. Палец ездит по экрану ровно тогда, когда человек
   листает, и раньше все эффекты отыгрывали прямо во время прокрутки: буквы
   разбегались, лого уезжало, линия тянулась за пальцем. Со стороны это выглядит не
   как интерактив, а как будто страницу ведёт вбок — «небольшой горизонтальный
   скролл», на который и жаловалась Алеся.

   Поэтому: как только палец ушёл по вертикали дальше SCROLL_SLOP и ушёл именно
   вертикально (dy > dx) — считаем жест прокруткой, до конца касания эффекты молчат,
   а те, что уже сработали, немедленно отпускаем (как при отрыве пальца). Короткое
   касание и горизонтальное ведение остаются полноценным интерактивом: вбок страница
   всё равно не прокручивается (overflow-x у html и body), значит этот жест наш.

   ПРО ПРИЗРАЧНУЮ МЫШЬ. После touchend браузер досылает синтетические mousemove/
   mouseenter в точке отрыва пальца. Без защиты они заново включали бы эффект сразу
   после того, как мы его погасили, — и он застревал бы включённым навсегда, потому
   что настоящих mousemove на телефоне больше не будет. Отсюда окно в 700мс, в
   течение которого мышиные события игнорируются. */
window.Pointer = (function () {
  var SCROLL_SLOP = 10;   // px: пока палец не отъехал дальше, жест ещё не прокрутка

  var lastTouchAt = 0;
  function isGhostMouse() { return Date.now() - lastTouchAt < 700; }

  // Слушатели на документе одни на всех, а подписчики лежат списком. Так и дешевле
  // (раньше каждый эффект вешал свою пару touchstart/touchmove), и — главное —
  // решение «это прокрутка» принимается один раз для всей страницы: иначе каждый
  // эффект считал бы его сам и они разъехались бы между собой.
  var moveFns = [];
  var endFns = [];

  // fn получает объект с clientX/clientY — им может быть и MouseEvent, и Touch.
  function onMove(fn) { moveFns.push(fn); }
  // Указателя больше нет: курсор ушёл со вкладки, палец оторвали от экрана — или
  // человек начал листать страницу.
  function onEnd(fn) { endFns.push(fn); }

  function emitMove(p) {
    for (var i = 0; i < moveFns.length; i++) moveFns[i](p);
  }

  function emitEnd() {
    for (var i = 0; i < endFns.length; i++) endFns[i]();
  }

  document.addEventListener('mousemove', function (e) {
    if (isGhostMouse()) return;
    emitMove(e);
  });

  document.documentElement.addEventListener('mouseleave', function () {
    if (isGhostMouse()) return;
    emitEnd();
  });

  var touchStart = null;
  var scrolling = false;

  document.addEventListener('touchstart', function (e) {
    if (e.touches.length !== 1) return;   // мультитач — это зум, не наш жест
    lastTouchAt = Date.now();
    var t = e.touches[0];
    touchStart = { x: t.clientX, y: t.clientY };
    scrolling = false;
    // Эффект отзывается на само касание, не дожидаясь, пока палец поедет.
    emitMove(t);
  }, { passive: true });

  document.addEventListener('touchmove', function (e) {
    if (e.touches.length !== 1) { scrolling = true; return; }
    lastTouchAt = Date.now();
    if (scrolling) return;

    var t = e.touches[0];
    if (touchStart) {
      var dx = Math.abs(t.clientX - touchStart.x);
      var dy = Math.abs(t.clientY - touchStart.y);
      if (dy > SCROLL_SLOP && dy > dx) {
        // Человек листает. Отпускаем всё разом — как будто палец убрали, — и до
        // конца касания в эффекты ничего не шлём.
        scrolling = true;
        emitEnd();
        return;
      }
    }
    emitMove(t);
  }, { passive: true });

  function touchEnd() {
    lastTouchAt = Date.now();
    touchStart = null;
    scrolling = false;
    emitEnd();
  }

  document.addEventListener('touchend', touchEnd);
  document.addEventListener('touchcancel', touchEnd);

  // Элемент отодвигается от курсора, пока тот в зоне, и возвращается, когда уходит.
  // zoneEl позволяет задать зону реакции шире самого элемента.
  // Возвращает функцию перемера — её зовут, когда вёрстка сдвинулась (раскрытие сетки).
  function dodge(el, amount, zoneEl) {
    if (!el) return;
    zoneEl = zoneEl || el;
    var ZONE = 15;
    var DODGE = amount || 20;

    // Позиции покоя кэшируются в координатах документа (не зависят от прокрутки):
    // читать их с элемента во время анимации нельзя — getBoundingClientRect вернёт
    // то, где элемент нарисован сейчас, а не куда он едет, и зона реакции поплывёт.
    var restRect = null;     // сам элемент — от его центра считается вектор побега
    var zoneRestRect = null; // zoneEl — он задаёт границы зоны

    function measureRest() {
      var prevTransition = el.style.transition;
      var prevTransform = el.style.transform;
      el.style.transition = 'none';
      el.style.transform = 'none';
      void el.offsetWidth; // сброс должен примениться до замера
      var r = el.getBoundingClientRect();
      restRect = { left: r.left + window.scrollX, top: r.top + window.scrollY, width: r.width, height: r.height };
      el.style.transform = prevTransform;
      void el.offsetWidth;
      el.style.transition = prevTransition;

      var zr = zoneEl.getBoundingClientRect();
      zoneRestRect = { left: zr.left + window.scrollX, top: zr.top + window.scrollY, width: zr.width, height: zr.height };
    }

    measureRest();
    window.addEventListener('resize', measureRest);
    // Moula грузится асинхронно: если первый замер случился до неё, он снят по
    // метрикам запасного шрифта и после подмены станет неверным.
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(measureRest);

    onMove(function (e) {
      if (!restRect || !zoneRestRect) return;
      var left = zoneRestRect.left - window.scrollX - ZONE;
      var top = zoneRestRect.top - window.scrollY - ZONE;
      var right = left + zoneRestRect.width + ZONE * 2;
      var bottom = top + zoneRestRect.height + ZONE * 2;

      if (e.clientX >= left && e.clientX <= right && e.clientY >= top && e.clientY <= bottom) {
        var cx = restRect.left - window.scrollX + restRect.width / 2;
        var cy = restRect.top - window.scrollY + restRect.height / 2;
        var dx = cx - e.clientX;
        var dy = cy - e.clientY;

        // Масштабируем вектор, а не нормируем: у самого центра dx/dy ≈ 0, и
        // нормированное направление там скачет от любого дрожания мыши.
        var refDist = Math.sqrt(Math.pow(restRect.width / 2 + ZONE, 2) + Math.pow(restRect.height / 2 + ZONE, 2));
        var k = DODGE / refDist;
        var moveX = dx * k;
        var moveY = dy * k;
        var moveDist = Math.sqrt(moveX * moveX + moveY * moveY);
        if (moveDist > DODGE) {
          moveX = moveX / moveDist * DODGE;
          moveY = moveY / moveDist * DODGE;
        }
        el.style.transform = 'translate(' + moveX + 'px, ' + moveY + 'px)';
      } else {
        el.style.transform = '';
      }
    });

    // Палец оторвали — элемент обязан вернуться на место. У мыши это происходит само
    // собой: курсор уезжает из зоны и приходит следующий mousemove с ветки else.
    onEnd(function () { el.style.transform = ''; });

    return measureRest;
  }

  // Лого в шапке: зона реакции зависит от того, открыта ли панель разделов.
  // Панель закрыта — реагируем только рядом с самим лого; открыта — на всю панель.
  function logoDodge() {
    var logoLink = document.querySelector('.logo');
    if (!logoLink) return;
    var logoNav = document.querySelector('.logo-nav');
    var DODGE = 20;
    var CLOSED_ZONE = 50;
    var OPEN_ZONE = 15;

    var logoRest = null;
    var navRest = null;

    function measureRest() {
      var prevTransition = logoLink.style.transition;
      var prevTransform = logoLink.style.transform;
      logoLink.style.transition = 'none';
      logoLink.style.transform = 'none';
      void logoLink.offsetWidth;
      var lr = logoLink.getBoundingClientRect();
      logoRest = { left: lr.left + window.scrollX, top: lr.top + window.scrollY, width: lr.width, height: lr.height };
      logoLink.style.transform = prevTransform;
      void logoLink.offsetWidth;
      logoLink.style.transition = prevTransition;

      if (logoNav) {
        var nr = logoNav.getBoundingClientRect();
        navRest = { left: nr.left + window.scrollX, top: nr.top + window.scrollY, width: nr.width, height: nr.height };
      }
    }

    measureRest();
    window.addEventListener('resize', measureRest);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(measureRest);

    onMove(function (e) {
      if (!logoRest) return;
      var panelOpen = logoNav && getComputedStyle(logoNav).visibility === 'visible';
      var zone = panelOpen && navRest ? navRest : logoRest;
      var pad = panelOpen ? OPEN_ZONE : CLOSED_ZONE;

      var left = zone.left - window.scrollX - pad;
      var top = zone.top - window.scrollY - pad;
      var right = left + zone.width + pad * 2;
      var bottom = top + zone.height + pad * 2;

      if (e.clientX >= left && e.clientX <= right && e.clientY >= top && e.clientY <= bottom) {
        var cx = logoRest.left - window.scrollX + logoRest.width / 2;
        var cy = logoRest.top - window.scrollY + logoRest.height / 2;
        var dx = cx - e.clientX;
        var dy = cy - e.clientY;

        var refDist = Math.sqrt(Math.pow(logoRest.width / 2 + pad, 2) + Math.pow(logoRest.height / 2 + pad, 2));
        var k = DODGE / refDist;
        var moveX = dx * k;
        var moveY = dy * k;
        var moveDist = Math.sqrt(moveX * moveX + moveY * moveY);
        if (moveDist > DODGE) {
          moveX = moveX / moveDist * DODGE;
          moveY = moveY / moveDist * DODGE;
        }
        logoLink.style.transform = 'translate(' + moveX + 'px, ' + moveY + 'px)';
      } else {
        logoLink.style.transform = '';
      }
    });

    onEnd(function () { logoLink.style.transform = ''; });
    return measureRest;
  }

  /* Касание как ховер. На телефоне :hover ведёт себя скверно: во время прокрутки
     браузер его откладывает, а в конце применяет разом, без перехода — карточка под
     пальцем дёргается в конечное состояние рывком. Плюс залипает: убрал палец, а
     ховер остался до следующего касания в другом месте.

     Поэтому у элементов, которые отзываются на ховер формой (скругление карточек на
     портфолио и в магазине), сам :hover оставлен только там, где есть курсор
     (@media (hover: hover)), а на телефоне то же состояние вешается классом
     is-touched: на touchstart поставили, на touchend сняли — и переход отыгрывает
     как положено, в обе стороны.

     Слушатели общие на весь документ: карточек на странице полсотни, и вешать на
     каждую свою пару незачем. */
  function touchHover(selector) {
    var current = null;

    function set(el) {
      if (current === el) return;
      if (current) current.classList.remove('is-touched');
      current = el;
      if (el) el.classList.add('is-touched');
    }

    document.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) { set(null); return; }
      var t = e.target;
      set(t && t.closest ? t.closest(selector) : null);
    }, { passive: true });

    document.addEventListener('touchend', function () { set(null); });
    document.addEventListener('touchcancel', function () { set(null); });
  }

  /* Наклон телефона. Зовущий получает две величины от -1 до 1: насколько телефон
     наклонён вбок и вперёд-назад относительно того, как его держали в начале.

     Точка отсчёта берётся с первого же события, а не из нуля: человек держит телефон
     под своим углом, обычно градусов 30-40 от вертикали, и без этого эффект сразу
     упирался бы в предел.

     Движение сглаживается: показания гироскопа приходят рывками, и без догоняющего
     цикла картинка дёргалась бы. Цикл сам засыпает, когда телефон успокоился.

     Только для телефонов (pointer: coarse). На айфоне доступ к гироскопу спрашивают
     отдельно и только в ответ на жест — поэтому разрешение запрашивается на первом
     касании страницы. Откажут или устройства нет — просто ничего не произойдёт. */
  function tilt(fn) {
    if (!window.DeviceOrientationEvent) return;
    if (!window.matchMedia || !matchMedia('(pointer: coarse)').matches) return;

    var LIMIT = 24;     // градусов наклона до упора
    var EASE = 0.12;    // какую долю пути картинка проходит за кадр

    var base = null;
    var want = { x: 0, y: 0 };
    var now = { x: 0, y: 0 };
    var raf = null;

    function clamp(v) { return v < -1 ? -1 : (v > 1 ? 1 : v); }

    function frame() {
      now.x += (want.x - now.x) * EASE;
      now.y += (want.y - now.y) * EASE;
      fn(now.x, now.y);
      if (Math.abs(want.x - now.x) > 0.002 || Math.abs(want.y - now.y) > 0.002) {
        raf = requestAnimationFrame(frame);
      } else {
        raf = null;
      }
    }

    function onTilt(e) {
      if (e.gamma === null || e.beta === null) return;
      if (!base) base = { g: e.gamma, b: e.beta };
      want.x = clamp((e.gamma - base.g) / LIMIT);
      want.y = clamp((e.beta - base.b) / LIMIT);
      if (raf === null) raf = requestAnimationFrame(frame);
    }

    function listen() { window.addEventListener('deviceorientation', onTilt); }

    if (typeof DeviceOrientationEvent.requestPermission === 'function') {
      document.addEventListener('touchend', function once() {
        document.removeEventListener('touchend', once);
        DeviceOrientationEvent.requestPermission().then(function (state) {
          if (state === 'granted') listen();
        }).catch(function () {});
      });
    } else {
      listen();
    }
  }

  return { isGhostMouse: isGhostMouse, onMove: onMove, onEnd: onEnd, dodge: dodge,
           logoDodge: logoDodge, touchHover: touchHover, tilt: tilt };
})();

// Пока фон кнопки меняет прозрачность, держим пульсацию на одном кадре.
// При быстром развороте перехода браузер отменяет предыдущий transition.
(function () {
  var button = document.querySelector('.shop-cta');
  if (!button) return;
  function syncPulse(event) {
    if (event.target !== button || event.propertyName !== 'background-color') return;
    button.classList.toggle('is-fading', event.type === 'transitionrun');
  }
  button.addEventListener('transitionrun', syncPulse);
  button.addEventListener('transitionend', syncPulse);
  button.addEventListener('transitioncancel', syncPulse);
})();
