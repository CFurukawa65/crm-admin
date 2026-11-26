/* CRM Irrigação · Administrador — aplicativo (PWA). Toda a tela é montada com textContent: nenhum dado da planilha vira HTML. */
(function () {
  'use strict';
  var L = window.Logica;
  var VERSAO_APP = '1.0.0';
  var CH_CFG = 'crm_adm_cfg', CH_FEED = 'crm_adm_feed';
  var MAX_LOTE = 50;

  var S = {
    cfg: null, dados: null, visitas: [], defs: { campos: [], ident: [] },
    filtro: { status: 'Pendente', vendedor: '', busca: '' }, sel: {},
    offline: false, carregando: false, ocupado: false, ultimaCarga: 0, idsVistos: null,
    aberta: null, editando: false, lixeiraN: 0, camadaDetalhe: null,
  };

  /* ---------------- utilidades ---------------- */

  function $(id) { return document.getElementById(id); }

  function h(tag, attrs, filhos) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') e.className = v;
      else if (k === 'texto') e.textContent = v;
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
      else if (k === 'checked' || k === 'disabled' || k === 'selected') e[k] = !!v;
      else if (k === 'value') e.value = v;
      else e.setAttribute(k, v === true ? '' : v);
    });
    (filhos || []).forEach(function (f) {
      if (f === null || f === undefined || f === false) return;
      e.appendChild(typeof f === 'string' ? document.createTextNode(f) : f);
    });
    return e;
  }
  function limpar(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

  function lerLS(k) { try { var t = localStorage.getItem(k); return t ? JSON.parse(t) : null; } catch (e) { return null; } }
  function gravarLS(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function apagarLS(k) { try { localStorage.removeItem(k); } catch (e) { /* sem armazenamento */ } }

  function urlDoApp() { return location.origin + location.pathname; }
  function nomeDe(v) { return v.cliente || v.fazenda || '(sem identificação)'; }

  /* ---------------- rede ---------------- */

  /** Sempre devolve um objeto { ok, ... }; falha de rede vira { ok:false, erro:'rede' }. */
  function api(acao, extra) {
    var corpo = JSON.stringify(Object.assign({ acao: acao, codigo: S.cfg.c }, extra || {}));
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var t = setTimeout(function () { if (ctl) ctl.abort(); }, 45000);
    return fetch(S.cfg.u, { method: 'POST', body: corpo, redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.text(); })
      .then(function (txt) {
        clearTimeout(t);
        try { var j = JSON.parse(txt); return j && typeof j === 'object' ? j : { ok: false, erro: 'resposta', msg: 'Resposta inesperada do servidor.' }; }
        catch (e) { return { ok: false, erro: 'resposta', msg: 'O endereço não respondeu como o servidor do CRM. Confira se a implantação está como "Qualquer pessoa" e se o endereço termina em /exec.' }; }
      })
      .catch(function (e) { clearTimeout(t); return { ok: false, erro: 'rede', msg: L.msgRede(e) }; });
  }

  /* ---------------- camadas (folhas) com o botão Voltar do celular ---------------- */

  var pilha = [];

  function abrirCamada(conteudo, opts) {
    opts = opts || {};
    var fundo = h('div', { class: 'camada', role: 'dialog', 'aria-modal': 'true', style: opts.alta ? 'z-index:50' : null }, []);
    var folha = h('div', { class: 'folha' + (opts.cheia ? ' cheia' : '') }, [conteudo]);
    fundo.appendChild(folha);
    fundo.addEventListener('click', function (ev) { if (ev.target === fundo && !opts.fixa) fecharTopo(); });
    // "substitui": troca a camada de cima por esta sem mexer no histórico (evita um back() atrasado fechar a nova camada)
    var trocou = false;
    if (opts.substitui && pilha.length) { removerTopo(); trocou = true; }
    document.body.appendChild(fundo);
    var c = { fundo: fundo, folha: folha, aoFechar: opts.aoFechar || null };
    pilha.push(c);
    try { history[trocou ? 'replaceState' : 'pushState']({ adm: pilha.length }, ''); } catch (e) { /* sem histórico */ }
    return c;
  }
  function removerTopo() {
    var c = pilha.pop();
    if (!c) return;
    if (c.fundo.parentNode) c.fundo.parentNode.removeChild(c.fundo);
    if (c.aoFechar) c.aoFechar();
  }
  /** Fecha a camada de cima (como o botão Voltar) e volta uma entrada do histórico. */
  function fecharTopo() {
    if (!pilha.length) return;
    removerTopo();
    try { history.back(); } catch (e) { /* sem histórico */ }
  }
  /** O botão Voltar do celular leva o histórico ao nível guardado no estado; as camadas acima dele fecham. */
  window.addEventListener('popstate', function () {
    var alvo = history.state && history.state.adm ? history.state.adm : 0;
    while (pilha.length > alvo) removerTopo();
  });
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && pilha.length) fecharTopo(); });

  function confirmar(titulo, texto, rotuloOk, perigo) {
    return new Promise(function (resolve) {
      var feito = false;
      function fim(v) { if (feito) return; feito = true; resolve(v); }
      var corpo = h('div', { class: 'folha-corpo' }, [
        h('div', { class: 'bloco' }, [h('h3', { texto: titulo }), h('p', { texto: texto, style: 'margin:4px 0 0;color:var(--txt);font-size:1rem' })]),
        h('div', { class: 'linha-botoes', style: 'margin-top:0' }, [
          h('button', { type: 'button', class: 'b-sec', texto: 'Cancelar', onclick: function () { fecharTopo(); } }),
          h('button', { type: 'button', class: perigo ? 'b-perigo' : 'b-pri', texto: rotuloOk, onclick: function () { fim(true); fecharTopo(); } }),
        ]),
      ]);
      abrirCamada(corpo, { alta: true, aoFechar: function () { fim(false); } });
    });
  }

  /* ---------------- avisos na tela ---------------- */

  var timerToast = null;
  function toast(texto, erro, acao) {
    var el = $('toast');
    limpar(el);
    el.className = 'toast' + (erro ? ' erro' : '');
    el.appendChild(h('span', { texto: texto }));
    if (acao) el.appendChild(h('button', { type: 'button', texto: acao.rotulo, onclick: function () { el.hidden = true; acao.fn(); } }));
    el.hidden = false;
    el.onclick = function (ev) { if (ev.target === el || ev.target.tagName === 'SPAN') el.hidden = true; };
    clearTimeout(timerToast);
    timerToast = setTimeout(function () { el.hidden = true; }, acao ? 9000 : 5000);
  }

  function faixa(texto, erro) {
    var f = $('faixa-estado');
    if (!texto) { f.hidden = true; return; }
    f.textContent = texto;
    f.className = 'faixa' + (erro ? ' erro' : '');
    f.hidden = false;
  }

  function atualizarMarcadores() {
    var n = L.contarStatus(S.visitas).Pendente;
    document.title = (n ? '(' + n + ') ' : '') + 'CRM Admin';
    try { if (n && navigator.setAppBadge) navigator.setAppBadge(n); else if (navigator.clearAppBadge) navigator.clearAppBadge(); } catch (e) { /* sem selo */ }
  }

  /* ---------------- configuração ---------------- */

  function mostrarTela(qual) {
    $('tela-config').hidden = qual !== 'config';
    $('tela-feed').hidden = qual !== 'feed';
    $('barra-lote').hidden = qual !== 'feed' || !Object.keys(S.sel).length;
    ['btn-atualizar'].forEach(function (i) { $(i).hidden = qual !== 'feed'; });
    $('btn-menu').hidden = qual !== 'feed';
    var bi = $('btn-bi');
    if (qual === 'feed' && S.cfg && S.cfg.b) { bi.href = S.cfg.b; bi.hidden = false; } else bi.hidden = true;
  }

  function mostrarConfig(msg, podeVoltar) {
    var el = limpar($('tela-config'));
    var inU = h('input', { type: 'url', id: 'cfg-u', placeholder: 'https://script.google.com/macros/s/…/exec', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', value: S.cfg ? S.cfg.u : '' });
    var inC = h('input', { type: 'password', id: 'cfg-c', autocomplete: 'current-password', autocapitalize: 'characters', spellcheck: 'false', placeholder: 'Código do administrador', value: '' });
    var inB = h('input', { type: 'url', id: 'cfg-b', placeholder: 'https://script.google.com/macros/s/…/exec?…', autocomplete: 'off', value: S.cfg ? S.cfg.b || '' : '' });
    var erro = h('div', { class: 'erro-form', id: 'cfg-erro', hidden: !msg, texto: msg || '' });
    var salvar = h('button', { type: 'button', class: 'b-pri', id: 'cfg-salvar', texto: 'Salvar e entrar' });
    salvar.addEventListener('click', function () {
      var u = L.urlServidorValida(inU.value), c = L.codigoNormal(inC.value || (S.cfg ? S.cfg.c : '')), b = inB.value.trim();
      var falha = null;
      if (!u) falha = 'O endereço do servidor deve começar com https://script.google.com/macros/s/ e terminar em /exec.';
      else if (!/^[A-Z0-9]{6,32}$/.test(c)) falha = 'Digite o código do administrador (letras e números).';
      else if (b && !L.urlHttps(b)) falha = 'O endereço do BI deve começar com https://.';
      if (falha) { erro.textContent = falha; erro.hidden = false; return; }
      salvar.disabled = true; salvar.textContent = 'Conferindo…';
      var anterior = S.cfg;
      S.cfg = { u: u, c: c, b: b };
      api('feed', { app_url: urlDoApp() }).then(function (r) {
        salvar.disabled = false; salvar.textContent = 'Salvar e entrar';
        if (!r.ok) { S.cfg = anterior; erro.textContent = r.msg || 'Não consegui entrar.'; erro.hidden = false; return; }
        gravarLS(CH_CFG, S.cfg);
        erro.hidden = true;
        aplicarDados(r, false);
        mostrarTela('feed');
        toast('Conectado.');
      });
    });
    el.appendChild(h('h2', { texto: 'Conectar ao CRM' }));
    el.appendChild(h('p', { texto: 'Informe o endereço do servidor do administrador (implantação do Apps Script) e o código de acesso. Ficam salvos só neste aparelho.' }));
    el.appendChild(erro);
    el.appendChild(h('label', { class: 'campo' }, ['Endereço do servidor (termina em /exec)', inU]));
    el.appendChild(h('label', { class: 'campo' }, ['Código do administrador', S.cfg && podeVoltar ? h('span', { class: 'dica', texto: ' (deixe em branco para manter o atual)' }) : null, inC]));
    el.appendChild(h('label', { class: 'campo' }, ['Endereço do BI ', h('span', { class: 'dica', texto: '(opcional — cria o botão 📊 no topo)' }), inB]));
    var botoes = [salvar];
    if (podeVoltar) botoes.unshift(h('button', { type: 'button', class: 'b-sec', texto: 'Voltar', onclick: function () { mostrarTela('feed'); } }));
    el.appendChild(h('div', { class: 'linha-botoes' }, botoes));
    if (podeVoltar && S.cfg) {
      el.appendChild(h('div', { class: 'linha-botoes' }, [
        h('button', { type: 'button', class: 'b-sec', texto: 'Copiar link para outro aparelho', onclick: copiarLinkCfg }),
        h('button', { type: 'button', class: 'b-no', texto: 'Sair deste aparelho', onclick: sairDoAparelho }),
      ]));
      el.appendChild(h('p', { class: 'nota', texto: 'Versão do app ' + VERSAO_APP + (S.dados && S.dados.admin ? ' · servidor ' + S.dados.admin : '') + '.' }));
    }
    mostrarTela('config');
  }

  function copiarLinkCfg() {
    confirmar('Copiar link de configuração', 'O link contém o código de acesso. Cole-o só numa conversa com você mesmo ou direto no outro aparelho.', 'Copiar').then(function (ok) {
      if (!ok) return;
      var link = urlDoApp() + '#cfg=' + L.codificarCfg(S.cfg);
      var fim = function () { toast('Link copiado.'); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(link).then(fim, function () { toast('Não consegui copiar.', true); });
      else toast('Seu navegador não permite copiar daqui.', true);
    });
  }

  function sairDoAparelho() {
    confirmar('Sair deste aparelho', 'O endereço, o código e os dados guardados neste aparelho serão apagados. Nada muda na planilha.', 'Sair', true).then(function (ok) {
      if (!ok) return;
      apagarLS(CH_CFG); apagarLS(CH_FEED);
      S.cfg = null; S.dados = null; S.visitas = []; S.sel = {}; S.idsVistos = null;
      try { if (navigator.clearAppBadge) navigator.clearAppBadge(); } catch (e) { /* sem selo */ }
      document.title = 'CRM Admin';
      faixa('');
      mostrarConfig('');
    });
  }

  /* ---------------- carga dos dados ---------------- */

  function aplicarDados(d, doCache) {
    S.dados = d;
    S.visitas = d.visitas || [];
    S.defs = d.defs || S.defs;
    S.lixeiraN = d.lixeira || 0;
    var ids = {};
    S.visitas.forEach(function (v) { ids[v.id] = true; });
    Object.keys(S.sel).forEach(function (i) { if (!ids[i]) delete S.sel[i]; });
    S.ultimaCarga = Date.now();
    if (!doCache) gravarCache(d);
    renderTudo();
    if (S.aberta && !S.editando) renderDetalhe();
  }

  function gravarCache(d) {
    if (gravarLS(CH_FEED, { quando: Date.now(), dados: d })) return;
    var menor = Object.assign({}, d, { visitas: (d.visitas || []).slice(0, 60) });
    gravarLS(CH_FEED, { quando: Date.now(), dados: menor });
  }

  function carregar(silencioso) {
    if (S.carregando || !S.cfg) return Promise.resolve();
    S.carregando = true;
    $('btn-atualizar').disabled = true;
    if (!silencioso && !S.visitas.length) { limpar($('lista')).appendChild(h('div', { class: 'carregando', texto: 'Carregando visitas…' })); }
    return api('feed', { app_url: urlDoApp() }).then(function (r) {
      S.carregando = false;
      $('btn-atualizar').disabled = false;
      if (!r.ok) return tratarErroFeed(r);
      S.offline = false;
      faixa(r.truncado ? 'Mostrando as ' + r.visitas.length + ' visitas mais recentes (todas as pendentes aparecem).' : '');
      // "nova" = pendente cujo id o administrador nunca viu neste aparelho (restaurar ou desfazer não contam como novas)
      var novas = S.idsVistos ? L.novasPendentes(S.idsVistos, r.visitas) : [];
      aplicarDados(r, false);
      var vistos = {};
      (S.idsVistos || []).concat(S.visitas.map(function (v) { return v.id; })).forEach(function (i) { vistos[i] = true; });
      S.idsVistos = Object.keys(vistos);
      if (novas.length) {
        toast(novas.length === 1 ? '1 visita nova para liberar.' : novas.length + ' visitas novas para liberar.');
        try { if (navigator.vibrate) navigator.vibrate(120); } catch (e) { /* sem vibração */ }
      }
    });
  }

  function tratarErroFeed(r) {
    if (r.erro === 'codigo' || r.erro === 'sem_codigo') { mostrarConfig(r.msg); return; }
    if (r.erro === 'rede') {
      S.offline = true;
      var c = lerLS(CH_FEED);
      var quando = c && c.quando ? new Date(c.quando) : null;
      faixa('Sem conexão. ' + (quando ? 'Mostrando os dados de ' + L.quandoCurto(quando.getFullYear() + '-' + String(quando.getMonth() + 1).padStart(2, '0') + '-' + String(quando.getDate()).padStart(2, '0') + ' ' + String(quando.getHours()).padStart(2, '0') + ':' + String(quando.getMinutes()).padStart(2, '0')) + '. ' : '') + 'Alterações ficam indisponíveis até voltar a internet.', false);
      if (!S.visitas.length) limpar($('lista')).appendChild(h('div', { class: 'vazio', texto: 'Sem conexão e sem dados guardados. Toque em ⟳ para tentar de novo.' }));
      else renderTudo();
      return;
    }
    faixa(r.msg || 'Não consegui carregar as visitas.', true);
    if (!S.visitas.length) limpar($('lista')).appendChild(h('div', { class: 'vazio', texto: 'Não consegui carregar as visitas.' }));
  }

  /* ---------------- tela principal ---------------- */

  function renderTudo() { renderFiltros(); renderVendedores(); renderLista(); renderLote(); atualizarMarcadores(); }

  function renderFiltros() {
    var c = L.contarStatus(S.visitas), el = limpar($('filtros'));
    [['Pendente', 'Pendentes', c.Pendente], ['Liberada', 'Liberadas', c.Liberada], ['Rejeitada', 'Rejeitadas', c.Rejeitada], ['', 'Todas', S.visitas.length]].forEach(function (x) {
      el.appendChild(h('button', {
        type: 'button', class: 'chip', 'aria-pressed': S.filtro.status === x[0] ? 'true' : 'false', 'data-status': x[0],
        onclick: function () { S.filtro.status = x[0]; renderFiltros(); renderLista(); },
      }, [x[1], h('span', { class: 'n', texto: String(x[2]) })]));
    });
  }

  function renderVendedores() {
    var sel = $('filtro-vendedor'), lista = (S.dados && S.dados.vendedores) || [];
    limpar(sel);
    sel.appendChild(h('option', { value: '', texto: 'Vendedor: todos' }));
    lista.forEach(function (n) { sel.appendChild(h('option', { value: n, texto: n })); });
    sel.value = lista.indexOf(S.filtro.vendedor) >= 0 ? S.filtro.vendedor : '';
    if (sel.value !== S.filtro.vendedor) S.filtro.vendedor = sel.value;
  }

  function renderLista() {
    var vis = L.filtrar(S.visitas, S.filtro), el = limpar($('lista'));
    var res = limpar($('resumo-lista'));
    res.appendChild(h('span', { texto: vis.length === 1 ? '1 visita' : vis.length + ' visitas' }));
    if (vis.length > 1 && !S.offline) {
      var todas = vis.every(function (v) { return S.sel[v.id]; });
      res.appendChild(document.createTextNode(' · '));
      res.appendChild(h('button', {
        type: 'button', class: 'b-sec', id: 'sel-todas', style: 'min-height:32px;padding:0 10px;font-size:.8rem',
        texto: todas ? 'Limpar seleção' : 'Selecionar todas',
        onclick: function () { vis.forEach(function (v) { if (todas) delete S.sel[v.id]; else S.sel[v.id] = true; }); renderLista(); renderLote(); },
      }));
    }
    if (!vis.length) {
      var semFiltro = !S.filtro.busca && !S.filtro.vendedor;
      el.appendChild(h('div', { class: 'vazio', texto: S.filtro.status === 'Pendente' && semFiltro ? 'Nenhuma visita pendente. Tudo em dia.' : 'Nenhuma visita encontrada com esses filtros.' }));
      return;
    }
    vis.forEach(function (v) { el.appendChild(cartaoVisita(v)); });
  }

  function cartaoVisita(v) {
    var c = v.campos || {}, defEtapa = S.defs.campos.filter(function (d) { return d.key === 'etapa'; })[0];
    var sub = [v.cliente ? v.fazenda : '', v.municipio].filter(Boolean).join(' · ');
    var meta = [
      h('span', { class: 'selo ' + v.status, texto: v.status }),
      h('span', { texto: L.quandoCurto(v.quando) }),
      h('span', { texto: v.vendedor }),
    ];
    if (v.lancamento && v.lancamento !== 'Campo') meta.push(h('span', { class: 'selo neutro', texto: v.lancamento }));
    if (v.prospect_novo) meta.push(h('span', { class: 'selo neutro', texto: 'Prospect novo' }));
    if (v.revisar) meta.push(h('span', { class: 'selo aviso', texto: 'a conferir' }));
    if (c.etapa && defEtapa) meta.push(h('span', { class: 'selo neutro', texto: L.rotuloOpcao(defEtapa, c.etapa) }));
    if (c.probabilidade) meta.push(h('span', { 'aria-label': 'Probabilidade ' + c.probabilidade + ' de 5', texto: L.estrelas(c.probabilidade) }));
    var valor = L.textoValorProjeto(v.projeto);
    var corpo = h('div', { class: 'v-corpo', role: 'button', tabindex: '0', 'aria-label': 'Abrir visita de ' + nomeDe(v) }, [
      h('div', { class: 'v-nome', texto: nomeDe(v) }),
      sub ? h('div', { class: 'v-sub', texto: sub }) : null,
      h('div', { class: 'v-meta' }, meta),
      valor ? h('div', { class: 'v-valor', texto: valor }) : null,
      c.assunto ? h('div', { class: 'v-assunto', texto: c.assunto }) : null,
    ]);
    var abrir = function () { abrirDetalhe(v.id); };
    corpo.addEventListener('click', abrir);
    corpo.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); abrir(); } });
    var cx = h('input', { type: 'checkbox', checked: !!S.sel[v.id], 'aria-label': 'Selecionar ' + nomeDe(v), disabled: S.offline });
    cx.addEventListener('change', function () { if (cx.checked) S.sel[v.id] = true; else delete S.sel[v.id]; cartao.classList.toggle('marcada', cx.checked); renderLote(); renderLista_resumoSomente(); });
    var cartao = h('article', { class: 'visita st-' + v.status + (S.sel[v.id] ? ' marcada' : ''), 'data-id': v.id }, [
      h('div', { class: 'v-topo' }, [h('label', { class: 'v-sel' }, [cx]), corpo]),
    ]);
    if (v.status === 'Pendente') {
      cartao.appendChild(h('div', { class: 'v-acoes' }, [
        h('button', { type: 'button', class: 'b-ok', texto: 'Liberar', disabled: S.offline, onclick: function () { aplicarStatus([v.id], 'Liberada'); } }),
        h('button', { type: 'button', class: 'b-no', texto: 'Rejeitar', disabled: S.offline, onclick: function () { aplicarStatus([v.id], 'Rejeitada'); } }),
      ]));
    }
    return cartao;
  }

  /** Atualiza só o botão "Selecionar todas / Limpar seleção" sem refazer a lista inteira. */
  function renderLista_resumoSomente() {
    var b = $('sel-todas');
    if (!b) return;
    var vis = L.filtrar(S.visitas, S.filtro);
    b.textContent = vis.every(function (v) { return S.sel[v.id]; }) ? 'Limpar seleção' : 'Selecionar todas';
  }

  function renderLote() {
    var ids = Object.keys(S.sel), barra = $('barra-lote');
    barra.hidden = !ids.length || !$('tela-config').hidden;
    $('lote-texto').textContent = ids.length === 1 ? '1 visita selecionada' : ids.length + ' visitas selecionadas';
    ['lote-liberar', 'lote-rejeitar', 'lote-excluir'].forEach(function (i) { $(i).disabled = S.offline || S.ocupado; });
  }

  /* ---------------- ações ---------------- */

  function travar(sim) { S.ocupado = sim; renderLote(); document.body.style.cursor = sim ? 'progress' : ''; }

  /** Muda a situação das visitas (em blocos de até 50). Guarda a situação anterior para o "Desfazer". */
  function aplicarStatus(ids, novo, semDesfazer) {
    if (S.offline) { toast('Sem conexão: não dá para alterar agora.', true); return Promise.resolve(false); }
    if (S.ocupado || !ids.length) return Promise.resolve(false);
    var anteriores = L.agruparPorStatus(S.visitas, ids);
    travar(true);
    var feitas = 0, naoAch = 0;
    var cadeia = Promise.resolve(null);
    L.dividir(ids, MAX_LOTE).forEach(function (lote) {
      cadeia = cadeia.then(function (falha) {
        if (falha) return falha;
        return api('status', { ids: lote, status: novo }).then(function (r) {
          if (!r.ok) return r;
          S.visitas = L.mesclar(S.visitas, r.visitas || []);
          feitas += r.alteradas || 0; naoAch += (r.nao_encontradas || []).length;
          return null;
        });
      });
    });
    return cadeia.then(function (falha) {
      travar(false);
      if (falha) {
        if (falha.erro === 'codigo') { mostrarConfig(falha.msg); return false; }
        toast(falha.msg || 'Não consegui alterar.', true);
        if (feitas) { renderTudo(); }
        return false;
      }
      ids.forEach(function (i) { delete S.sel[i]; });
      renderTudo();
      if (S.aberta && !S.editando) renderDetalhe();
      var msg = L.textoAplicado(novo, feitas) + '. O BI atualiza em até 10 min.';
      if (naoAch) { msg = naoAch + ' não encontrada(s) (talvez excluída). ' + msg; carregar(true); }
      toast(msg, false, semDesfazer ? null : { rotulo: 'Desfazer', fn: function () { desfazerStatus(anteriores); } });
      return true;
    });
  }

  function desfazerStatus(anteriores) {
    var passos = Object.keys(anteriores).filter(function (s) { return L.STATUS.indexOf(s) >= 0; });
    passos.reduce(function (p, s) { return p.then(function () { return aplicarStatus(anteriores[s], s, true); }); }, Promise.resolve());
  }

  function excluirVisitas(ids) {
    if (S.offline) { toast('Sem conexão: não dá para excluir agora.', true); return Promise.resolve(false); }
    if (S.ocupado || !ids.length) return Promise.resolve(false);
    travar(true);
    var excluidas = [];
    var cadeia = Promise.resolve(null);
    L.dividir(ids, MAX_LOTE).forEach(function (lote) {
      cadeia = cadeia.then(function (falha) {
        if (falha) return falha;
        return api('excluir', { ids: lote }).then(function (r) {
          if (!r.ok) return r;
          excluidas = excluidas.concat(r.excluidas || []);
          S.visitas = L.remover(S.visitas, r.excluidas || []);
          return (r.recusadas || []).length ? { ok: false, msg: 'Uma visita é grande demais para a lixeira e não foi excluída.' } : null;
        });
      });
    });
    return cadeia.then(function (falha) {
      travar(false);
      excluidas.forEach(function (i) { delete S.sel[i]; });
      S.lixeiraN += excluidas.length;
      renderTudo();
      if (falha) toast(falha.msg || 'Não consegui excluir.', true);
      if (excluidas.length) {
        toast(excluidas.length === 1 ? '1 visita excluída. Está na lixeira.' : excluidas.length + ' visitas excluídas. Estão na lixeira.', false, { rotulo: 'Desfazer', fn: function () { restaurar(excluidas); } });
        carregar(true);
      }
      return !falha;
    });
  }

  function restaurar(ids) {
    if (S.offline) { toast('Sem conexão.', true); return Promise.resolve(false); }
    return api('restaurar', { ids: ids }).then(function (r) {
      if (!r.ok) { toast(r.msg || 'Não consegui restaurar.', true); return false; }
      var n = (r.restauradas || []).length;
      S.lixeiraN = Math.max(0, S.lixeiraN - n);
      toast(n === 1 ? '1 visita restaurada.' : n + ' visitas restauradas.');
      carregar(true);
      return true;
    });
  }

  /* ---------------- detalhe ---------------- */

  function par(k, v, extra) {
    if (v === '' || v === null || v === undefined) return null;
    return h('div', { class: 'par' }, [h('span', { class: 'k', texto: k }), h('span', { class: 'v' + (extra ? ' ' + extra : '') }, [v instanceof Node ? v : String(v)])]);
  }
  function link(rot, url) { return url ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', texto: rot }) : null; }

  function abrirDetalhe(id) {
    S.aberta = id; S.editando = false;
    var corpo = h('div', { id: 'detalhe' }, []);
    var c = abrirCamada(corpo, { cheia: true, aoFechar: function () { S.aberta = null; S.editando = false; S.camadaDetalhe = null; } });
    S.camadaDetalhe = c;
    renderDetalhe();
  }

  function visitaAberta() { return S.visitas.filter(function (v) { return v.id === S.aberta; })[0] || null; }

  function renderDetalhe() {
    var raiz = $('detalhe');
    if (!raiz) return;
    var v = visitaAberta();
    limpar(raiz);
    if (!v) { raiz.appendChild(h('div', { class: 'vazio', texto: 'Esta visita não está mais na lista.' })); raiz.appendChild(h('div', { class: 'rodape-folha' }, [h('button', { type: 'button', class: 'b-sec', texto: 'Fechar', onclick: fecharTopo })])); return; }
    var c = v.campos || {};
    raiz.appendChild(h('div', { class: 'folha-topo' }, [h('h2', { texto: nomeDe(v) }), h('button', { type: 'button', class: 'icone', style: 'color:var(--txt)', 'aria-label': 'Fechar', texto: '✕', onclick: fecharTopo })]));
    var corpo = h('div', { class: 'folha-corpo' }, []);

    corpo.appendChild(h('div', { class: 'bloco' }, [
      h('h3', { texto: 'Situação' }),
      par('Situação', h('span', { class: 'selo ' + v.status, texto: v.status })),
      par('Quando', L.quandoLongo(v.quando)), par('Vendedor', v.vendedor),
      par('Lançamento', v.lancamento && v.lancamento !== 'Campo' ? v.lancamento + (v.lancado_por ? ' (' + v.lancado_por + ')' : '') : 'Campo'),
      par('Negócio', v.negocio),
    ]));

    var tel = L.telefoneLink(v.telefone);
    corpo.appendChild(h('div', { class: 'bloco' }, [
      h('h3', { texto: 'Cliente' }), par('Cliente', v.cliente), par('Fazenda', v.fazenda), par('Município', v.municipio),
      par('Telefone', tel ? h('a', { href: tel, texto: v.telefone }) : v.telefone), v.prospect_novo ? par('Cadastro', 'Prospect novo') : null,
    ]));

    var p = v.projeto;
    if (p) {
      var rsha = L.rsPorHa(p);
      corpo.appendChild(h('div', { class: 'bloco' }, [
        h('h3', { texto: 'Projeto lido do PDF' }),
        L.ehNum(p.valor_total) && p.valor_total > 0 ? par('Valor do projeto', h('span', { class: 'destaque', texto: L.fmtReais(p.valor_total) })) : null,
        L.ehNum(p.valor_total) && p.valor_total > 0 && rsha ? par('Custo por hectare', h('span', { class: 'destaque', texto: L.fmtReais(rsha) + '/ha' })) : null,
        par('Tipo', p.tipo), par('Pivôs', L.ehNum(p.n_pivos) ? L.fmtNum(p.n_pivos) : ''), par('Recalques', L.ehNum(p.n_recalques) ? L.fmtNum(p.n_recalques) : ''),
        par('Área', L.ehNum(p.area_ha) ? L.fmtNum(p.area_ha, 1) + ' ha' : ''), par('Equipamento', L.ehNum(p.valor_equipamento) && p.valor_equipamento > 0 ? L.fmtReais(p.valor_equipamento) : ''),
        par('PVC', L.ehNum(p.valor_pvc) && p.valor_pvc > 0 ? L.fmtReais(p.valor_pvc) : ''), par('Versão / data', [p.versao !== null ? 'v' + p.versao : '', L.dataBR(p.data)].filter(Boolean).join(' · ')),
        p.avisos && p.avisos.length ? h('ul', { class: 'avisos' }, p.avisos.map(function (a) { return h('li', { texto: a }); })) : null,
      ]));
    }

    var linhas = S.defs.campos.map(function (d) { return par(d.rotulo, L.textoCampo(d, c[d.key])); }).filter(Boolean);
    if (linhas.length) corpo.appendChild(h('div', { class: 'bloco' }, [h('h3', { texto: 'O que foi registrado' })].concat(linhas)));
    if (v.revisar) corpo.appendChild(h('div', { class: 'bloco' }, [h('h3', { texto: 'A conferir' }), h('div', { class: 'par' }, [h('span', { class: 'v', texto: v.revisar })])]));

    var links = [link('Abrir PDF do projeto', L.linkSeguro(v.pdf_url)), link('Abrir pasta', L.linkSeguro(v.pasta_url)),
      v.gps ? link('Ver no mapa' + (v.gps.prec ? ' (±' + Math.round(v.gps.prec) + ' m)' : ''), L.mapaUrl(v.gps)) : null];
    Object.keys(v.audios || {}).forEach(function (k) {
      var d = S.defs.campos.filter(function (x) { return x.key === k; })[0];
      links.push(link('Áudio: ' + (d ? d.rotulo : k), L.linkSeguro(v.audios[k])));
    });
    links = links.filter(Boolean);
    if (links.length) corpo.appendChild(h('div', { class: 'bloco' }, [h('h3', { texto: 'Arquivos' }), h('div', { class: 'links' }, links)]));
    raiz.appendChild(corpo);

    var off = S.offline || S.ocupado;
    var botStatus = [];
    if (v.status !== 'Liberada') botStatus.push(h('button', { type: 'button', class: 'b-ok', texto: 'Liberar', disabled: off, onclick: function () { aplicarStatus([v.id], 'Liberada'); } }));
    if (v.status !== 'Rejeitada') botStatus.push(h('button', { type: 'button', class: 'b-no', texto: 'Rejeitar', disabled: off, onclick: function () { aplicarStatus([v.id], 'Rejeitada'); } }));
    if (v.status !== 'Pendente') botStatus.push(h('button', { type: 'button', class: 'b-pend', texto: 'Voltar p/ pendente', disabled: off, onclick: function () { aplicarStatus([v.id], 'Pendente'); } }));
    raiz.appendChild(h('div', { class: 'rodape-folha' }, [
      h('div', { class: 'linha-botoes', style: 'margin-top:4px' }, botStatus),
      h('div', { class: 'linha-botoes', style: 'margin-top:0' }, [
        h('button', { type: 'button', class: 'b-sec', texto: 'Editar', disabled: off, onclick: function () { renderEdicao(); } }),
        h('button', { type: 'button', class: 'b-perigo', texto: 'Excluir', disabled: off, onclick: function () {
          confirmar('Excluir visita', 'A visita de ' + nomeDe(v) + ' sai da lista e dos relatórios. Fica na lixeira e pode ser restaurada.', 'Excluir', true).then(function (ok) { if (ok) { fecharTopo(); excluirVisitas([v.id]); } });
        } }),
      ]),
      h('p', { class: 'nota', texto: 'Mudanças de situação, edições e exclusões aparecem no BI e nas carteiras na próxima rodada do Processador (até 10 min).' }),
    ]));
  }

  /* ---------------- edição ---------------- */

  /** Um campo do formulário. get() devolve o valor original enquanto o campo não for tocado (evita falsas mudanças). */
  function campoForm(def, ini) {
    var tocado = false, el, get;
    var marcar = function () { tocado = true; };
    var rotulo = function (extra) { return h('label', { class: 'campo' }, [def.rotulo].concat(extra)); };
    if (def.tipo === 'multi') {
      var caixas = def.opcoes.map(function (o) { var cx = h('input', { type: 'checkbox', value: o.v, checked: ini.indexOf(o.v) >= 0 }); cx.addEventListener('change', marcar); return cx; });
      el = h('div', { class: 'campo' }, [h('div', { class: 'campo', style: 'margin-top:12px;font-size:.85rem;color:var(--txt2);font-weight:600', texto: def.rotulo }),
        h('div', { class: 'multi' }, def.opcoes.map(function (o, i) { return h('label', {}, [caixas[i], o.t]); }))]);
      get = function () { return tocado ? caixas.filter(function (c) { return c.checked; }).map(function (c) { return c.value; }) : ini; };
      return { el: el, get: get };
    }
    var entrada;
    if (def.tipo === 'opcoes' || def.tipo === 'estrelas' || def.tipo === 'sim_nao') {
      var ops = def.tipo === 'opcoes' ? def.opcoes.map(function (o) { return [o.v, o.t]; })
        : def.tipo === 'estrelas' ? [1, 2, 3, 4, 5].map(function (n) { return [String(n), L.estrelas(n)]; }) : [['Sim', 'Sim'], ['Não', 'Não']];
      if (ini && !ops.some(function (o) { return o[0] === ini; })) ops.push([ini, ini]);
      entrada = h('select', {}, [h('option', { value: '', texto: '— em branco —' })].concat(ops.map(function (o) { return h('option', { value: o[0], texto: o[1], selected: o[0] === ini }); })));
      entrada.value = ini;
    } else if (def.tipo === 'texto' && def.longo) {
      entrada = h('textarea', { maxlength: '1500', value: ini });
    } else if (def.tipo === 'mes') {
      entrada = h('input', { type: 'month', value: /^\d{4}-\d{2}$/.test(ini) ? ini : '' });
    } else if (def.tipo === 'data') {
      entrada = h('input', { type: 'date', value: /^\d{4}-\d{2}-\d{2}$/.test(ini) ? ini : '' });
    } else {
      entrada = h('input', { type: 'text', maxlength: def.tipo === 'texto' ? '1500' : '20', inputmode: def.tipo === 'numero' ? 'decimal' : null, value: ini, autocomplete: 'off' });
    }
    entrada.addEventListener('input', marcar); entrada.addEventListener('change', marcar);
    get = function () { return tocado ? entrada.value : ini; };
    return { el: rotulo([entrada]), get: get };
  }

  function renderEdicao() {
    var v = visitaAberta(), raiz = $('detalhe');
    if (!v || !raiz) return;
    S.editando = true;
    limpar(raiz);
    raiz.appendChild(h('div', { class: 'folha-topo' }, [h('h2', { texto: 'Editar · ' + nomeDe(v) }), h('button', { type: 'button', class: 'icone', style: 'color:var(--txt)', 'aria-label': 'Cancelar edição', texto: '✕', onclick: function () { S.editando = false; renderDetalhe(); } })]));
    var campos = {}, erro = h('div', { class: 'erro-form', id: 'edit-erro', hidden: true });
    var grupoId = h('div', { class: 'form-grupo' }, []);
    S.defs.ident.forEach(function (d) {
      var f = campoForm({ key: d.key, tipo: 'texto', rotulo: d.rotulo }, String(v[d.key] || ''));
      campos[d.key] = f; grupoId.appendChild(f.el);
    });
    var grupo = h('div', { class: 'form-grupo' }, []);
    S.defs.campos.forEach(function (d) {
      var f = campoForm(d, L.valorInicial(d, v));
      campos[d.key] = f; grupo.appendChild(f.el);
    });
    raiz.appendChild(h('div', { class: 'folha-corpo' }, [
      h('p', { class: 'nota', texto: 'Mudanças valem para os relatórios depois da próxima rodada do Processador (até 10 min). O que foi dito na visita não pode ser deixado em branco: troque por outro valor.' }),
      grupoId, grupo, erro,
    ]));
    var salvar = h('button', { type: 'button', class: 'b-pri', id: 'edit-salvar', texto: 'Salvar alterações' });
    salvar.addEventListener('click', function () {
      var form = {};
      Object.keys(campos).forEach(function (k) { form[k] = campos[k].get(); });
      var alt = L.alteracoes(S.defs.campos, S.defs.ident, v, form);
      if (!Object.keys(alt).length) { toast('Nada foi alterado.'); S.editando = false; renderDetalhe(); return; }
      salvar.disabled = true; salvar.textContent = 'Salvando…';
      api('editar', { id: v.id, alteracoes: alt }).then(function (r) {
        salvar.disabled = false; salvar.textContent = 'Salvar alterações';
        if (!r.ok) {
          if (r.erro === 'codigo') { fecharTopo(); mostrarConfig(r.msg); return; }
          erro.textContent = r.msg || 'Não consegui salvar.'; erro.hidden = false; erro.scrollIntoView({ block: 'nearest' }); return;
        }
        S.visitas = L.mesclar(S.visitas, r.visitas || []);
        S.editando = false;
        renderTudo(); renderDetalhe();
        toast('Salvo. O BI atualiza em até 10 min.');
      });
    });
    raiz.appendChild(h('div', { class: 'rodape-folha' }, [h('div', { class: 'linha-botoes', style: 'margin-top:0' }, [
      h('button', { type: 'button', class: 'b-sec', texto: 'Cancelar', onclick: function () { S.editando = false; renderDetalhe(); } }), salvar])]));
    raiz.scrollTop = 0;
  }

  /* ---------------- menu e lixeira ---------------- */

  function abrirMenu() {
    var itens = h('div', { class: 'menu-lista' }, [
      h('button', { type: 'button', onclick: function () { abrirLixeira(true); } }, ['Lixeira', h('small', { texto: S.lixeiraN ? S.lixeiraN + ' visita(s) excluída(s) — dá para restaurar' : 'Nenhuma visita excluída' })]),
      h('button', { type: 'button', onclick: function () { fecharTopo(); mostrarConfig('', true); } }, ['Configurações', h('small', { texto: 'Servidor, código e endereço do BI' })]),
      h('button', { type: 'button', onclick: function () { fecharTopo(); carregar(false); } }, ['Atualizar agora']),
    ]);
    abrirCamada(h('div', {}, [
      h('div', { class: 'folha-topo' }, [h('h2', { texto: 'Menu' }), h('button', { type: 'button', class: 'icone', style: 'color:var(--txt)', 'aria-label': 'Fechar', texto: '✕', onclick: fecharTopo })]),
      h('div', { class: 'folha-corpo' }, [h('div', { class: 'bloco' }, [itens])]),
    ]));
  }

  function abrirLixeira(substitui) {
    var lista = h('div', { class: 'bloco', id: 'lixeira-lista' }, [h('div', { class: 'carregando', texto: 'Carregando…' })]);
    abrirCamada(h('div', {}, [
      h('div', { class: 'folha-topo' }, [h('h2', { texto: 'Lixeira' }), h('button', { type: 'button', class: 'icone', style: 'color:var(--txt)', 'aria-label': 'Fechar', texto: '✕', onclick: fecharTopo })]),
      h('div', { class: 'folha-corpo' }, [h('p', { class: 'nota', texto: 'Visitas excluídas ficam guardadas na aba "Visitas_excluídas" da planilha. Restaurar devolve a visita à lista e aos relatórios (próxima rodada do Processador).' }), lista]),
    ]), { cheia: true, substitui: !!substitui });
    api('lixeira').then(function (r) {
      limpar(lista);
      if (!r.ok) { lista.appendChild(h('div', { class: 'vazio', texto: r.msg || 'Não consegui abrir a lixeira.' })); return; }
      if (!r.itens.length) { lista.appendChild(h('div', { class: 'vazio', texto: 'A lixeira está vazia.' })); return; }
      r.itens.forEach(function (it) {
        var b = h('button', { type: 'button', class: 'b-sec', texto: 'Restaurar', disabled: S.offline });
        b.addEventListener('click', function () {
          b.disabled = true;
          restaurar([it.id]).then(function (ok) { if (ok) { var linha = b.parentNode; if (linha && linha.parentNode) linha.parentNode.removeChild(linha); } else b.disabled = false; });
        });
        lista.appendChild(h('div', { class: 'item-lixeira' }, [
          h('div', { class: 't' }, [nomeCurto(it), h('small', { texto: [it.vendedor, L.quandoCurto(it.quando), 'excluída em ' + L.quandoCurto(it.excluida_em), 'era ' + it.status_antes].filter(Boolean).join(' · ') })]), b]));
      });
    });
  }
  function nomeCurto(it) { return it.cliente || it.fazenda || '(sem identificação)'; }

  /* ---------------- eventos e partida ---------------- */

  function ligarEventos() {
    $('btn-atualizar').addEventListener('click', function () { carregar(false); });
    $('btn-menu').addEventListener('click', abrirMenu);
    var tb = null;
    $('busca').addEventListener('input', function () { clearTimeout(tb); tb = setTimeout(function () { S.filtro.busca = $('busca').value; renderLista(); }, 150); });
    $('filtro-vendedor').addEventListener('change', function () { S.filtro.vendedor = $('filtro-vendedor').value; renderLista(); });
    var lote = function (status) {
      return function () {
        var ids = Object.keys(S.sel);
        if (!ids.length) return;
        confirmar(status === 'Liberada' ? 'Liberar visitas' : 'Rejeitar visitas', (status === 'Liberada' ? 'Liberar ' : 'Rejeitar ') + (ids.length === 1 ? '1 visita selecionada?' : ids.length + ' visitas selecionadas?'), status === 'Liberada' ? 'Liberar' : 'Rejeitar', false)
          .then(function (ok) { if (ok) aplicarStatus(ids, status); });
      };
    };
    $('lote-liberar').addEventListener('click', lote('Liberada'));
    $('lote-rejeitar').addEventListener('click', lote('Rejeitada'));
    $('lote-excluir').addEventListener('click', function () {
      var ids = Object.keys(S.sel);
      if (!ids.length) return;
      confirmar('Excluir visitas', 'Excluir ' + (ids.length === 1 ? '1 visita' : ids.length + ' visitas') + '? Saem da lista e dos relatórios, ficam na lixeira e podem ser restauradas.', 'Excluir', true).then(function (ok) { if (ok) excluirVisitas(ids); });
    });
    $('lote-limpar').addEventListener('click', function () { S.sel = {}; renderLista(); renderLote(); });
    window.addEventListener('online', function () { if (S.cfg) { faixa(''); S.offline = false; carregar(true); } });
    window.addEventListener('offline', function () { if (S.cfg) { S.offline = true; faixa('Sem conexão. Alterações ficam indisponíveis até voltar a internet.', false); renderTudo(); } });
    document.addEventListener('visibilitychange', function () { if (!document.hidden && S.cfg && Date.now() - S.ultimaCarga > 20000 && $('tela-config').hidden) carregar(true); });
    setInterval(function () { if (!document.hidden && S.cfg && !S.ocupado && !S.editando && $('tela-config').hidden && navigator.onLine !== false) carregar(true); }, 60000);
  }

  function iniciar() {
    var hashOriginal = location.hash || '';
    var doHash = L.lerCfgDoHash(hashOriginal);
    if (hashOriginal) { try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* sem histórico */ } }
    if (doHash) gravarLS(CH_CFG, doHash);
    S.cfg = lerLS(CH_CFG);
    ligarEventos();
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () { /* sem offline */ });
    if (!S.cfg || !L.urlServidorValida(S.cfg.u) || !S.cfg.c) {
      S.cfg = null;
      mostrarConfig(/cfg=/.test(hashOriginal) && !doHash ? 'O link de configuração está incompleto ou inválido. Digite os dados abaixo.' : '');
      return;
    }
    var cache = lerLS(CH_FEED);
    if (cache && cache.dados) { aplicarDados(cache.dados, true); S.idsVistos = S.visitas.map(function (v) { return v.id; }); }
    mostrarTela('feed');
    carregar(false);
  }

  iniciar();
})();
