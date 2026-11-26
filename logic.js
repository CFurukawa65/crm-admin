/* CRM Irrigação · Administrador — lógica pura (sem DOM), testada em Node e usada pelo app.js. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Logica = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  var STATUS = ['Pendente', 'Liberada', 'Rejeitada'];
  var ROTULO_STATUS = { Pendente: 'Pendente', Liberada: 'Liberada', Rejeitada: 'Rejeitada' };

  function ehNum(v) { return v !== '' && v !== null && v !== undefined && isFinite(Number(v)); }

  /** 1234567.5 → "1.234.567,50" */
  function fmtNum(n, casas) {
    if (!ehNum(n)) return '';
    casas = casas === undefined ? 0 : casas;
    var neg = Number(n) < 0;
    var p = Math.abs(Number(n)).toFixed(casas).split('.');
    return (neg ? '-' : '') + p[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (p.length > 1 ? ',' + p[1] : '');
  }
  function fmtReais(n, casas) { return ehNum(n) ? 'R$ ' + fmtNum(n, casas === undefined ? 0 : casas) : ''; }

  /** Custo por hectare do projeto: o valor lido do PDF; se faltar, valor total ÷ área. */
  function rsPorHa(p) {
    if (!p) return null;
    if (ehNum(p.rs_ha) && Number(p.rs_ha) > 0) return Number(p.rs_ha);
    if (ehNum(p.valor_total) && ehNum(p.area_ha) && Number(p.valor_total) > 0 && Number(p.area_ha) > 0) return Number(p.valor_total) / Number(p.area_ha);
    return null;
  }

  /** "R$ 5.400.000 · R$ 30.000/ha" (o custo por hectare sempre acompanha o valor do projeto). */
  function textoValorProjeto(p) {
    if (!p || !ehNum(p.valor_total) || Number(p.valor_total) <= 0) return '';
    var h = rsPorHa(p);
    return fmtReais(p.valor_total) + (h ? ' · ' + fmtReais(h) + '/ha' : '');
  }

  function quandoCurto(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}:\d{2}))?/.exec(String(s || ''));
    return m ? m[3] + '/' + m[2] + (m[4] ? ' ' + m[4] : '') : String(s || '');
  }
  function quandoLongo(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}:\d{2}))?/.exec(String(s || ''));
    return m ? m[3] + '/' + m[2] + '/' + m[1] + (m[4] ? ' ' + m[4] : '') : String(s || '');
  }
  function mesBR(s) { var m = /^(\d{4})-(\d{2})$/.exec(String(s || '')); return m ? MESES[+m[2] - 1] + '/' + m[1] : String(s || ''); }
  function dataBR(s) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '')); return m ? m[3] + '/' + m[2] + '/' + m[1] : String(s || ''); }
  function estrelas(n) { n = Math.max(0, Math.min(5, Number(n) || 0)); return '★★★★★'.slice(0, n) + '☆☆☆☆☆'.slice(0, 5 - n); }

  function rotuloOpcao(def, v) {
    var o = (def.opcoes || []).filter(function (x) { return x.v === v; })[0];
    return o ? o.t : String(v);
  }

  /** Valor de um campo, pronto para ler na tela. */
  function textoCampo(def, v) {
    if (v === undefined || v === null || v === '') return '';
    switch (def.tipo) {
      case 'opcoes': return rotuloOpcao(def, v);
      case 'multi': return String(v).split(/\s*;\s*/).map(function (x) { return rotuloOpcao(def, x); }).join(', ');
      case 'estrelas': return estrelas(v) + ' (' + v + '/5)';
      case 'mes': return mesBR(v);
      case 'data': return dataBR(v);
      case 'numero': return fmtNum(v, Number(v) % 1 ? 1 : 0);
      default: return String(v);
    }
  }

  function semAcento(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }

  function textoBusca(v) {
    return semAcento([v.cliente, v.fazenda, v.municipio, v.vendedor, v.telefone, v.negocio, v.campos && v.campos.assunto, v.campos && v.campos.observacoes, v.campos && v.campos.concorrente_nome].join(' '));
  }

  /** Filtros da lista. status: '' (todas) | Pendente | Liberada | Rejeitada. */
  function filtrar(visitas, f) {
    f = f || {};
    var termos = semAcento(f.busca || '').split(/\s+/).filter(Boolean);
    return visitas.filter(function (v) {
      if (f.status && v.status !== f.status) return false;
      if (f.vendedor && v.vendedor !== f.vendedor) return false;
      if (!termos.length) return true;
      var t = textoBusca(v);
      return termos.every(function (x) { return t.indexOf(x) >= 0; });
    });
  }

  function contarStatus(visitas) {
    var c = { Pendente: 0, Liberada: 0, Rejeitada: 0 };
    visitas.forEach(function (v) { if (c[v.status] !== undefined) c[v.status]++; });
    return c;
  }

  /** Visitas pendentes cujo id não está entre os já vistos (lista de ids de qualquer situação). */
  function novasPendentes(idsAntes, visitas) {
    var antes = {};
    (idsAntes || []).forEach(function (i) { antes[i] = true; });
    return visitas.filter(function (v) { return v.status === 'Pendente' && !antes[v.id]; });
  }

  function idsPendentes(visitas) { return visitas.filter(function (v) { return v.status === 'Pendente'; }).map(function (v) { return v.id; }); }

  /** Troca, na lista, as visitas que voltaram atualizadas do servidor (pelo id), mantendo a posição. */
  function mesclar(lista, atualizadas) {
    var por = {};
    atualizadas.forEach(function (v) { por[v.id] = v; });
    return lista.map(function (v) { return por[v.id] || v; });
  }
  function remover(lista, ids) { var s = {}; ids.forEach(function (i) { s[i] = true; }); return lista.filter(function (v) { return !s[v.id]; }); }

  /** Agrupa os ids pela situação anterior: serve para o "Desfazer" de ações em lote. */
  function agruparPorStatus(lista, ids) {
    var por = {};
    lista.forEach(function (v) { por[v.id] = v.status; });
    var g = {};
    ids.forEach(function (i) { var s = por[i]; if (s) (g[s] = g[s] || []).push(i); });
    return g;
  }

  function dividir(ids, n) { var o = []; for (var i = 0; i < ids.length; i += n) o.push(ids.slice(i, i + n)); return o; }

  /* ---------- formulário de edição ---------- */

  /** Valor atual de um campo como o formulário o usa (texto; multi vira lista). */
  function valorInicial(def, v) {
    var x = v.campos ? v.campos[def.key] : undefined;
    if (def.tipo === 'multi') return x ? String(x).split(/\s*;\s*/).filter(Boolean) : [];
    if (x === undefined || x === null) return '';
    return String(x);
  }

  function igualValor(a, b) {
    if (Array.isArray(a) || Array.isArray(b)) return [].concat(a || []).join('; ') === [].concat(b || []).join('; ');
    return String(a == null ? '' : a).trim() === String(b == null ? '' : b).trim();
  }

  /** Só o que mudou: { campo: novoValor }. Identificação sai de visita[key]; os demais, de visita.campos[key]. */
  function alteracoes(defs, ident, visita, form) {
    var out = {};
    ident.forEach(function (d) {
      if (form[d.key] === undefined) return;
      if (!igualValor(visita[d.key], form[d.key])) out[d.key] = String(form[d.key]).trim();
    });
    defs.forEach(function (d) {
      if (form[d.key] === undefined) return;
      if (!igualValor(valorInicial(d, visita), form[d.key])) out[d.key] = form[d.key];
    });
    return out;
  }

  /* ---------- configuração (endereço do servidor + código) ---------- */

  function urlHttps(u) {
    u = String(u || '').trim();
    return /^https:\/\/[^\s"'<>]{4,600}$/.test(u) ? u : '';
  }
  function urlServidorValida(u) {
    u = urlHttps(u);
    return /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(u) ? u : '';
  }
  function codigoNormal(c) { return String(c || '').replace(/\s+/g, '').toUpperCase(); }

  function b64urlDe(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function b64urlPara(t) {
    t = String(t).replace(/-/g, '+').replace(/_/g, '/');
    while (t.length % 4) t += '=';
    var bin = atob(t), b = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
    return b;
  }
  function codificarCfg(cfg) { return b64urlDe(new TextEncoder().encode(JSON.stringify({ u: cfg.u || '', c: cfg.c || '', b: cfg.b || '' }))); }

  /** "#cfg=..." → { u, c, b } válido, ou null. */
  function lerCfgDoHash(hash) {
    var m = /(?:^#|&)cfg=([A-Za-z0-9_-]+)/.exec(String(hash || ''));
    if (!m) return null;
    try {
      var j = JSON.parse(new TextDecoder().decode(b64urlPara(m[1])));
      var u = urlServidorValida(j.u), c = codigoNormal(j.c);
      if (!u || !/^[A-Z0-9]{6,32}$/.test(c)) return null;
      return { u: u, c: c, b: urlHttps(j.b) };
    } catch (e) { return null; }
  }

  /* ---------- links ---------- */

  function linkSeguro(u) { return /^https:\/\/(drive|docs)\.google\.com\//.test(String(u || '')) ? String(u) : ''; }
  function mapaUrl(gps) { return gps && ehNum(gps.lat) && ehNum(gps.lng) ? 'https://www.google.com/maps?q=' + gps.lat + ',' + gps.lng : ''; }
  function telefoneLink(t) {
    var d = String(t || '').replace(/\D/g, '');
    return d.length >= 8 ? 'tel:' + (String(t).trim().charAt(0) === '+' ? '+' : '') + d : '';
  }

  /** Mensagem amigável para falhas de rede. */
  function msgRede(e) {
    if (e && e.name === 'AbortError') return 'O servidor demorou demais para responder. Tente de novo.';
    return 'Sem conexão com o servidor. Confira a internet e o endereço configurado.';
  }

  function textoAplicado(status, n) {
    var plural = n !== 1;
    var parte = status === 'Liberada' ? 'liberada' : status === 'Rejeitada' ? 'rejeitada' : 'devolvida para pendente';
    if (plural) parte = parte.replace('liberada', 'liberadas').replace('rejeitada', 'rejeitadas').replace('devolvida', 'devolvidas');
    return (plural ? n + ' visitas ' : '1 visita ') + parte;
  }

  return {
    STATUS: STATUS, ROTULO_STATUS: ROTULO_STATUS, MESES: MESES,
    ehNum: ehNum, fmtNum: fmtNum, fmtReais: fmtReais, rsPorHa: rsPorHa, textoValorProjeto: textoValorProjeto,
    quandoCurto: quandoCurto, quandoLongo: quandoLongo, mesBR: mesBR, dataBR: dataBR, estrelas: estrelas,
    rotuloOpcao: rotuloOpcao, textoCampo: textoCampo, semAcento: semAcento, filtrar: filtrar, contarStatus: contarStatus,
    novasPendentes: novasPendentes, idsPendentes: idsPendentes, mesclar: mesclar, remover: remover, agruparPorStatus: agruparPorStatus, dividir: dividir,
    valorInicial: valorInicial, igualValor: igualValor, alteracoes: alteracoes,
    urlHttps: urlHttps, urlServidorValida: urlServidorValida, codigoNormal: codigoNormal, codificarCfg: codificarCfg, lerCfgDoHash: lerCfgDoHash,
    linkSeguro: linkSeguro, mapaUrl: mapaUrl, telefoneLink: telefoneLink, msgRede: msgRede, textoAplicado: textoAplicado,
  };
});
