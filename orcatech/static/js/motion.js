/* ==========================================================================
   OrçaTech · motion.js
   Interações globais: tema, dock expansível com pill deslizante, count-up
   de métricas, ripple na origem do toque, barra de progresso, feedback de
   envio e Escape global.
   ========================================================================== */
(function () {
  'use strict';

  var LUA =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="width:18px;height:18px;flex-shrink:0"><path d="M12 3a6.4 6.4 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
  var SOL =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="width:18px;height:18px;flex-shrink:0"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>';

  function temaAtual() {
    return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  }

  function pintarBotoesTema() {
    var t = temaAtual();
    document.querySelectorAll('.theme-btn').forEach(function (btn) {
      btn.innerHTML = t === 'dark' ? SOL : LUA;
      btn.setAttribute('aria-label', t === 'dark' ? 'Mudar para tema claro' : 'Mudar para tema escuro');
      btn.setAttribute('title', t === 'dark' ? 'Tema claro' : 'Tema escuro');
    });
  }

  window.toggleTheme = function () {
    var proximo = temaAtual() === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', proximo);
    try {
      localStorage.setItem('tema', proximo);
    } catch (e) {}
    pintarBotoesTema();
    document.querySelectorAll('.theme-btn').forEach(function (btn) {
      btn.classList.remove('spin');
      void btn.offsetWidth;
      btn.classList.add('spin');
      setTimeout(function () {
        btn.classList.remove('spin');
      }, 400);
    });
    window.dispatchEvent(new CustomEvent('temaAlterado', { detail: { tema: proximo } }));
  };

  function dockExpansivel() {
    var nav = document.getElementById('dockNav');
    var pill = document.getElementById('dockPill');
    if (!nav || !pill) return;

    var itens = nav.querySelectorAll('.dock-item');
    itens.forEach(function (item) {
      var lbl = item.querySelector('.dock-label');
      var inner = item.querySelector('.dock-label-inner');
      if (lbl && inner) {
        lbl.style.setProperty('--label-w', Math.ceil(inner.getBoundingClientRect().width || inner.scrollWidth) + 'px');
      }
    });

    var ativo = nav.querySelector('.dock-item.ativo');
    var focoAtual = ativo;
    var rafSync = 0;

    function posicionarPill(el) {
      if (!el) {
        pill.style.opacity = '0';
        return;
      }
      pill.style.opacity = '1';
      pill.style.width = el.offsetWidth + 'px';
      pill.style.transform = 'translateX(' + el.offsetLeft + 'px)';
    }

    function sincronizarDuranteAnimacao() {
      cancelAnimationFrame(rafSync);
      var inicio = performance.now();
      function passo(agora) {
        posicionarPill(focoAtual);
        if (agora - inicio < 480) {
          rafSync = requestAnimationFrame(passo);
        }
      }
      rafSync = requestAnimationFrame(passo);
    }

    if (ativo) {
      posicionarPill(ativo);
      if (ativo.scrollIntoView) {
        try {
          ativo.scrollIntoView({ inline: 'center', block: 'nearest' });
        } catch (e) {}
      }
    }

    itens.forEach(function (item) {
      item.addEventListener('pointerenter', function () {
        focoAtual = item;
        sincronizarDuranteAnimacao();
      });
      item.addEventListener('focus', function () {
        focoAtual = item;
        sincronizarDuranteAnimacao();
      });
    });

    nav.addEventListener('pointerleave', function () {
      focoAtual = ativo;
      sincronizarDuranteAnimacao();
    });

    window.addEventListener('resize', function () {
      itens.forEach(function (item) {
        var lbl = item.querySelector('.dock-label');
        var inner = item.querySelector('.dock-label-inner');
        if (lbl && inner) {
          lbl.style.setProperty('--label-w', Math.ceil(inner.getBoundingClientRect().width || inner.scrollWidth) + 'px');
        }
      });
      posicionarPill(focoAtual || ativo);
    });
  }

  function animarMetricas() {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    document.querySelectorAll('.stat-val, .stat-card .valor').forEach(function (el) {
      var texto = (el.textContent || '').trim();
      var mInt = texto.match(/^(\d+)$/);
      var mBrl = texto.match(/^R\$\s*([\d.]+),(\d{2})$/);
      var dur = 820;
      var ini = performance.now();

      if (mInt) {
        var alvo = parseInt(mInt[1], 10);
        if (alvo <= 0) return;
        requestAnimationFrame(function step(t) {
          var p = Math.min(1, (t - ini) / dur);
          var ease = 1 - Math.pow(1 - p, 3);
          el.textContent = String(Math.round(alvo * ease));
          if (p < 1) requestAnimationFrame(step);
          else el.textContent = texto;
        });
      } else if (mBrl) {
        var val = parseFloat(mBrl[1].replace(/\./g, '') + '.' + mBrl[2]);
        if (!isFinite(val) || val <= 0) return;
        requestAnimationFrame(function stepBrl(t) {
          var p = Math.min(1, (t - ini) / dur);
          var ease = 1 - Math.pow(1 - p, 3);
          var cur = val * ease;
          el.textContent = 'R$ ' + cur.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
          if (p < 1) requestAnimationFrame(stepBrl);
          else el.textContent = texto;
        });
      }
    });
  }

  function ripple() {
    document.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('.btn,.btn-submit,.btn-sair,.btn-cart,.btn-go,.dock-item,.operador-pill');
      if (!b || b.disabled) return;
      var r = b.getBoundingClientRect();
      var d = Math.max(r.width, r.height) * 2;
      var s = document.createElement('span');
      s.className = 'ot-ripple';
      s.style.width = s.style.height = d + 'px';
      s.style.left = e.clientX - r.left - d / 2 + 'px';
      s.style.top = e.clientY - r.top - d / 2 + 'px';
      b.appendChild(s);
      setTimeout(function () {
        s.remove();
      }, 500);
    });
  }

  function feedbackEnvio() {
    document.addEventListener('submit', function (e) {
      var form = e.target;
      if (!form || e.defaultPrevented) return;
      if (form.id === 'formLogin') return;
      var action = form.getAttribute('action') || '';
      if (/pdf|exportar|csv|download|\/orcamento\/adicionar/i.test(action)) return;
      var btn = e.submitter || form.querySelector('button[type="submit"], input[type="submit"]');
      if (!btn || btn.disabled || btn.classList.contains('is-loading')) return;
      btn.classList.add('is-loading');
      if (btn.tagName === 'BUTTON' && !btn.querySelector('.ot-spin')) {
        var sp = document.createElement('span');
        sp.className = 'ot-spin';
        sp.setAttribute('aria-hidden', 'true');
        btn.prepend(sp);
      }
    });
  }

  function movimentoInterrompivel() {
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      document.querySelectorAll('details[open]').forEach(function (d) {
        d.removeAttribute('open');
      });
      var pop = document.getElementById('pop');
      if (pop) pop.classList.remove('show');
    });
    document.addEventListener('click', function (e) {
      document.querySelectorAll('details[open]').forEach(function (d) {
        if (!d.contains(e.target)) d.removeAttribute('open');
      });
    });
  }

  function barraProgresso() {
    var bar = document.createElement('div');
    bar.id = 'nav-progress';
    document.body.appendChild(bar);
    var timer;
    function iniciar() {
      clearTimeout(timer);
      bar.className = '';
      void bar.offsetWidth;
      bar.className = 'run';
      timer = setTimeout(function () {
        bar.className = 'done';
      }, 5000);
    }
    document.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a[href]');
      if (!a || e.defaultPrevented) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return;
      if (a.target === '_blank' || a.hasAttribute('download')) return;
      var u;
      try {
        u = new URL(a.href, location.href);
      } catch (_) {
        return;
      }
      if (u.origin !== location.origin || (u.pathname === location.pathname && u.search === location.search)) return;
      if (/pdf|exportar|csv|download/i.test(u.pathname)) return;
      iniciar();
    });
    document.addEventListener('submit', function (e) {
      if (e.defaultPrevented) return;
      var action = (e.target && e.target.getAttribute('action')) || '';
      if (/pdf|exportar|csv|download|\/orcamento\/adicionar/i.test(action)) return;
      iniciar();
    });
    window.addEventListener('pageshow', function () {
      clearTimeout(timer);
      bar.className = '';
      document.querySelectorAll('.is-loading').forEach(function (b) {
        b.classList.remove('is-loading');
        var sp = b.querySelector('.ot-spin');
        if (sp) sp.remove();
      });
    });
  }

  function init() {
    pintarBotoesTema();
    dockExpansivel();
    animarMetricas();
    ripple();
    feedbackEnvio();
    movimentoInterrompivel();
    barraProgresso();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
