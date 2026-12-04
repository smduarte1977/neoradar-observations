// Icones do sistema: 12 oficiais do design system NeoRadar (img/icones) e os demais desenhados na mesma regra
// (grade de 24 px, traco de 1,75 px, cantos vivos, sem preenchimento e um detalhe em verde).
// Os simbolos escritos nos textos do codigo (GLIFOS) viram icone automaticamente ao aparecer na tela.
const OFICIAIS = new Set(["alerta", "carga", "embarcacao", "heliponto", "localizacao", "nuvem", "plataforma", "pob", "radar", "relatorio", "relogio", "seguranca"]);

const DESENHOS = {
  "fuel": "<path d=\"M12 3c3.5 4.5 6 7.800 6 11a6 6 0 0 1-12 0c0-3.200 2.500-6.500 6-11z\"/><path class=\"d\" d=\"M9.500 15a2.500 2.500 0 0 0 2.500 2.500\"/>",
  "water": "<path d=\"M3 9c2-1.500 3-1.500 4.500 0s3 1.500 4.500 0 3-1.500 4.500 0 2.500 1.500 4.500 0M3 15c2-1.500 3-1.500 4.500 0s3 1.500 4.500 0 3-1.500 4.500 0 2.500 1.500 4.500 0\"/><path class=\"d\" d=\"M3 21c2-1.500 3-1.500 4.500 0s3 1.500 4.500 0 3-1.500 4.500 0 2.500 1.500 4.500 0\"/>",
  "oil": "<path d=\"M3 9h11l4-3h3v3l-4 3v7H3z\"/><path d=\"M6 9V6h5v3\"/><path class=\"d\" d=\"M7 15h6\"/>",
  "tank": "<path d=\"M5 4h14v17H5z\"/><path class=\"d\" d=\"M5 13h14\"/><path d=\"M9 2h6v2\"/>",
  "calendar": "<path d=\"M3 5h18v16H3zM3 10h18M8 3v4M16 3v4\"/><path class=\"d\" d=\"M7 14h3v3H7z\"/>",
  "list": "<path d=\"M8 6h13M8 12h13M8 18h13\"/><path class=\"d\" d=\"M3 6h1.500M3 12h1.500M3 18h1.500\"/>",
  "chart": "<path d=\"M3 3v18h18\"/><path d=\"M7 17v-5M12 17V8M17 17v-8\"/><path class=\"d\" d=\"M7 9l5-4 5 3\"/>",
  "users": "<circle cx=\"9\" cy=\"8\" r=\"3.500\"/><path d=\"M2.500 20c0-4 2.800-6.500 6.500-6.500s6.500 2.500 6.500 6.500\"/><path class=\"d\" d=\"M16 4.500a3.500 3.500 0 0 1 0 7M18 13.800c2 .8 3.500 2.900 3.500 6.200\"/>",
  "waste": "<path d=\"M5 7h14l-1.2 14H6.200z\"/><path d=\"M3.500 7h17M9.500 7V4h5v3\"/><path class=\"d\" d=\"M9.500 13.500l2 2 3.500-4\"/>",
  "emissions": "<path d=\"M4 21V10l5 3V10l5 3V6h6v15z\"/><path class=\"d\" d=\"M15 3c1-1 2.500-1 3.500 0\"/>",
  "ao_vivo": "<circle class=\"d\" cx=\"12\" cy=\"12\" r=\"8\"/><circle class=\"p\" cx=\"12\" cy=\"12\" r=\"3\"/>",
  "aviao": "<path d=\"M12 2c1 0 1.500 1 1.500 2v6L22 15v2l-8.500-3v5l2.500 2v1l-4-1-4 1v-1l2.500-2v-5L2 17v-2l8.500-5V4c0-1 .5-2 1.500-2z\"/><circle class=\"p\" cx=\"19\" cy=\"6\" r=\"1.5\"/>",
  "baixar": "<path d=\"M4 16v5h16v-5\"/><path d=\"M12 3v12\"/><path class=\"d\" d=\"M7 10.5l5 5 5-5\"/>",
  "bloquear": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path class=\"d\" d=\"M5.8 18.2L18.2 5.8\"/>",
  "boia": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><circle cx=\"12\" cy=\"12\" r=\"3.8\"/><path class=\"d\" d=\"M5.6 5.600l3.700 3.700M18.400 5.600l-3.700 3.700M5.600 18.400l3.700-3.700M18.400 18.400l-3.700-3.700\"/>",
  "cama": "<path d=\"M3 19V6M3 15h18v4M21 15v-3l-3-3h-8v6\"/><circle class=\"p\" cx=\"6.5\" cy=\"11.5\" r=\"1.6\"/>",
  "camera": "<path d=\"M3 7h4l2-3h6l2 3h4v13H3z\"/><circle class=\"d\" cx=\"12\" cy=\"13\" r=\"3.5\"/>",
  "capacete": "<path d=\"M2.5 18h19M5 18v-4a7 7 0 0 1 14 0v4\"/><path class=\"d\" d=\"M10 7.3V12M14 7.3V12\"/>",
  "cartao": "<path d=\"M3 6h18v12H3zM6 14.5h7\"/><path class=\"d\" d=\"M6 9.5h4\"/>",
  "celular": "<path d=\"M7 2h10v20H7zM10.5 5h3\"/><circle class=\"p\" cx=\"12\" cy=\"18.5\" r=\"1.4\"/>",
  "chave": "<circle cx=\"8\" cy=\"15.5\" r=\"4.5\"/><path d=\"M11.3 12.2L20 3.5M16 7.5l3 3\"/><circle class=\"p\" cx=\"8\" cy=\"15.5\" r=\"1.3\"/>",
  "checar": "<path d=\"M4 4h16v16H4z\"/><path class=\"d\" d=\"M8 12l3 3 5-6\"/>",
  "check": "<path class=\"d\" d=\"M5 13l4.5 4.5L19 7\"/>",
  "chegada": "<path d=\"M12 3v14M4 21h16\"/><path class=\"d\" d=\"M6 12l6 6 6-6\"/>",
  "chegadas_saidas": "<path d=\"M8 4v15M16 20V5\"/><path class=\"d\" d=\"M4 15l4 4 4-4M12 9l4-4 4 4\"/>",
  "colunas": "<path d=\"M4 4h16v16H4zM16 4v16\"/><path class=\"d\" d=\"M10 4v16\"/>",
  "congelar": "<path d=\"M12 2v20M3.3 7l17.4 10M20.7 7L3.3 17\"/><circle class=\"p\" cx=\"12\" cy=\"12\" r=\"1.8\"/>",
  "continuar": "<path d=\"M3 12h17\"/><path class=\"d\" d=\"M14 6l6 6-6 6\"/>",
  "cruz": "<path d=\"M9 3h6v6h6v6h-6v6H9v-6H3V9h6z\"/><path class=\"d\" d=\"M12 9.500v5M9.500 12h5\"/>",
  "desfazer": "<path d=\"M4 9h10a6 6 0 0 1 0 12H8\"/><path class=\"d\" d=\"M8 5L4 9l4 4\"/>",
  "editar": "<path d=\"M4 20l1-4L16 5l3 3L8 19z\"/><path class=\"d\" d=\"M14 7l3 3\"/>",
  "email": "<path d=\"M3 5h18v14H3z\"/><path class=\"d\" d=\"M3 6.5l9 7 9-7\"/>",
  "engrenagem": "<path d=\"M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9L7 7M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1\"/><circle cx=\"12\" cy=\"12\" r=\"6.5\"/><circle class=\"d\" cx=\"12\" cy=\"12\" r=\"2.4\"/>",
  "excluir": "<path d=\"M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14\"/><path class=\"d\" d=\"M12 11v6\"/>",
  "fechar": "<path d=\"M6 6l12 12M18 6L6 18\"/>",
  "fogo": "<path d=\"M12 2c.5 3.5 6.5 6 6.5 12a6.5 6.5 0 0 1-13 0c0-3 1.8-4.5 3-7 1 .8 1.8 1.6 2-.5.2-1.500 1-3 1.500-4.500z\"/><path class=\"d\" d=\"M12 13.500c1.500 1.500 2 2.500 2 3.500a2 2 0 0 1-4 0c0-1 .5-2 2-3.500z\"/>",
  "fototeca": "<path d=\"M3 4h18v16H3zM3 16l5-5 5 5 3-3 5 5\"/><circle class=\"p\" cx=\"16\" cy=\"8.5\" r=\"1.5\"/>",
  "funcao": "<path d=\"M5 7h14v14H5z\"/><path class=\"d\" d=\"M10 7V3h4v4\"/><circle cx=\"12\" cy=\"12\" r=\"2\"/><path d=\"M8.5 18.5c.4-2 1.8-2.8 3.5-2.8s3.1.8 3.5 2.8\"/>",
  "importar": "<path d=\"M4 16v5h16v-5\"/><path d=\"M12 16V4\"/><path class=\"d\" d=\"M7 9l5-5 5 5\"/>",
  "imprimir": "<path d=\"M7 8V3h10v5M7 17H3V8h18v9h-4M7 14h10v7H7z\"/><circle class=\"p\" cx=\"18\" cy=\"11\" r=\"1.2\"/>",
  "iniciar": "<path d=\"M6 4l14 8-14 8z\"/><circle class=\"p\" cx=\"10.5\" cy=\"12\" r=\"1.5\"/>",
  "lancha": "<path d=\"M3 14h15l4-4-3 8H5zM8 14v-4h6l2 4\"/><path class=\"d\" d=\"M3 21.500c2-1.500 3-1.500 4.500 0s3 1.500 4.500 0 3-1.500 4.500 0 2.500 1 4.500 0\"/>",
  "lupa": "<circle cx=\"10.5\" cy=\"10.5\" r=\"7\"/><path class=\"d\" d=\"M20.5 20.5l-5-5\"/>",
  "menu": "<path d=\"M3 6h18M3 12h18M3 18h18\"/>",
  "nfc": "<path d=\"M8 8a6 6 0 0 1 0 8M11.5 5a10.5 10.5 0 0 1 0 14M15 2.5a15 15 0 0 1 0 19\"/><circle class=\"p\" cx=\"4.5\" cy=\"12\" r=\"1.8\"/>",
  "olho": "<path d=\"M2 12c3-5 6-7 10-7s7 2 10 7c-3 5-6 7-10 7s-7-2-10-7z\"/><circle class=\"d\" cx=\"12\" cy=\"12\" r=\"3\"/>",
  "passagem": "<path d=\"M3 8h15\"/><path class=\"d\" d=\"M14 4l4 4-4 4\"/><path d=\"M21 16H6\"/><path class=\"d\" d=\"M10 12l-4 4 4 4\"/>",
  "pasta": "<path d=\"M3 5h7l2 3h9v12H3z\"/><path class=\"d\" d=\"M9 14.5l3-3 3 3M12 11.5V17\"/>",
  "pessoa": "<circle cx=\"12\" cy=\"8\" r=\"3.6\"/><path d=\"M4.5 21c0-4.5 3.2-7 7.5-7s7.5 2.5 7.5 7\"/><circle class=\"p\" cx=\"19.5\" cy=\"5\" r=\"1.4\"/>",
  "predio": "<path d=\"M5 21V3h9v18M14 9h5v12M3 21h18M8 7h3M8 11h3\"/><path class=\"d\" d=\"M8 15h3\"/>",
  "qr": "<path d=\"M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM21 14v7h-4\"/><path class=\"d\" d=\"M14 14h3v3h-3z\"/>",
  "reconectando": "<circle cx=\"12\" cy=\"12\" r=\"8\"/><circle class=\"pi\" cx=\"12\" cy=\"12\" r=\"3\"/>",
  "rosto": "<path d=\"M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4\"/><circle cx=\"12\" cy=\"12\" r=\"4.6\"/><path class=\"d\" d=\"M10 13.3c1.1 1 2.9 1 4 0\"/>",
  "saida": "<path d=\"M12 21V7M4 3h16\"/><path class=\"d\" d=\"M6 12l6-6 6 6\"/>",
  "sino": "<path d=\"M6 17v-7a6 6 0 0 1 12 0v7M4 17h16M12 4V2\"/><path class=\"d\" d=\"M10 20.5h4\"/>",
  "sino_off": "<path d=\"M6 17v-7a6 6 0 0 1 12 0v7M4 17h16M12 4V2\"/><path class=\"d\" d=\"M4 3l16 18\"/>",
  "teclado": "<path d=\"M2 6h20v12H2zM6 10h1M10 10h1M14 10h1M18 10h1\"/><path class=\"d\" d=\"M8 14h8\"/>",
  "trocar": "<path d=\"M4 12a8 8 0 0 1 14-5.3L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.3L4 15\"/><path class=\"d\" d=\"M4 20v-5h5\"/>",
  "veiculo": "<path d=\"M3 7h13l5 5v5h-3M6 17H3V7M3 12h18M10 17h4\"/><circle cx=\"8\" cy=\"17.5\" r=\"2\"/><circle class=\"d\" cx=\"16\" cy=\"17.5\" r=\"2\"/>",
  "voltar": "<path d=\"M21 12H4\"/><path class=\"d\" d=\"M10 6l-6 6 6 6\"/>",
};

// Simbolo -> icone. Setas de rota e de ordenacao das tabelas ficam fora: sao texto.
const GLIFOS = {
  '✓': 'check', '✕': 'fechar', '🗑': 'excluir', '✎': 'editar', '🖶': 'imprimir', '⇩': 'baixar', '⇪': 'importar',
  '↻': 'nuvem', '↶': 'desfazer', '↺': 'desfazer', '←': 'voltar', '▶': 'iniciar', '☰': 'menu', '✉': 'email',
  '🔑': 'chave', '⛔': 'bloquear', '❄': 'congelar', '👁': 'olho', '⚠': 'alerta', '🔔': 'sino', '🔕': 'sino_off',
  '🔥': 'fogo', '🛟': 'boia', '✚': 'cruz', '⛴': 'embarcacao', '🚢': 'embarcacao', '🚁': 'heliponto', '🚤': 'lancha',
  '🚐': 'veiculo', '✈': 'aviao', '⇄': 'passagem', '⬇': 'chegada', '⬆': 'saida', '📶': 'nfc', '⌨': 'teclado',
  '🙂': 'rosto', '📷': 'camera', '🖼': 'fototeca', '📁': 'pasta', '🔄': 'trocar', '🪖': 'capacete', '●': 'ao_vivo',
  '○': 'reconectando', '☺': 'pessoa', '📱': 'celular', '▦': 'qr', '▭': 'cartao', '⚙': 'engrenagem', '🛏': 'cama',
  '⚓': 'plataforma', '⛽': 'fuel', '💧': 'water', '🛢': 'oil', '📊': 'chart', '📅': 'calendar',
};
const RE_GLIFO = new RegExp(`(${Object.keys(GLIFOS).join('|')})\uFE0F?`, 'gu');
const TEM_GLIFO = new RegExp(RE_GLIFO.source, 'u'); // sem g: testar nao guarda posicao
const IGNORAR = new Set(['OPTION', 'SELECT', 'TEXTAREA', 'SCRIPT', 'STYLE', 'TITLE']);

export function iconeHtml(nome) {
  if (OFICIAIS.has(nome)) return `<span class="ic ic-of" aria-hidden="true" style="--img:url('${new URL(`img/icones/${nome}.png`, location.href).href}')"></span>`;
  return `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${DESENHOS[nome] || ''}</svg>`;
}

export function iconeEl(nome) {
  const caixa = document.createElement('template');
  caixa.innerHTML = iconeHtml(nome);
  return caixa.content.firstElementChild;
}

// Texto para relatorios e planilhas: sem os simbolos
export const semIcones = (texto) => String(texto ?? '').replace(RE_GLIFO, '').replace(/^\s+/, '');

function trocarNoTexto(no) {
  const texto = no.nodeValue;
  if (!texto || !TEM_GLIFO.test(texto) || IGNORAR.has(no.parentNode?.nodeName)) return;
  const trecho = document.createDocumentFragment();
  let inicio = 0;
  for (const m of texto.matchAll(RE_GLIFO)) {
    if (m.index > inicio) trecho.append(texto.slice(inicio, m.index));
    trecho.append(iconeEl(GLIFOS[m[1]]));
    inicio = m.index + m[0].length;
  }
  if (inicio < texto.length) trecho.append(texto.slice(inicio));
  no.replaceWith(trecho);
}

function varrer(raiz) {
  if (raiz.nodeType === Node.TEXT_NODE) { trocarNoTexto(raiz); return; }
  if (raiz.nodeType !== Node.ELEMENT_NODE || IGNORAR.has(raiz.nodeName)) return;
  if (!TEM_GLIFO.test(raiz.textContent)) return;
  const textos = [];
  const andar = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT);
  while (andar.nextNode()) textos.push(andar.currentNode);
  textos.forEach(trocarNoTexto);
}

export function iniciarIcones() {
  varrer(document.body);
  new MutationObserver((mudancas) => {
    for (const m of mudancas) {
      if (m.type === 'characterData') trocarNoTexto(m.target);
      else m.addedNodes.forEach(varrer);
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
}
