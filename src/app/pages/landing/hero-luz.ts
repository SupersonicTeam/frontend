/**
 * A luz do hero (#224): um campo de luz desenhado em WebGL atrás do conteúdo, no lugar do
 * `radial-gradient` em CSS.
 *
 * ## Por que não CSS
 *
 * Um degradê escuro e de pouco contraste é quantizado em 8 bits por canal, e os degraus aparecem
 * — o banding que a revisão de 24/11 apontou. Aqui o degradê é calculado por pixel e recebe um
 * ruído de amplitude de cerca de 1/255 **antes** de virar byte: a quantização deixa de estar
 * alinhada e a borda do degrau some. O mesmo ruído, um pouco mais forte, é o grão.
 *
 * As luzes também somam em espaço **linear**, não em sRGB. Somar em sRGB escurece a mistura e é o
 * que deixa o encontro de duas luzes com aquela faixa suja no meio.
 *
 * ## O que quem chama precisa saber
 *
 * - **A luz nunca é requisito para ver o hero.** O canvas fica atrás de tudo, `aria-hidden`, e
 *   começa invisível. Sem WebGL, com o contexto perdido ou com `saveData`, esta função devolve
 *   `null` e o degradê do CSS continua valendo — é a regra do #233 aplicada ao fundo: o estado
 *   final é o padrão, e nada que o JavaScript faça pode ser o que revela a página.
 * - **O tempo é medido em segundos, não em quadros.** Num monitor de 144 Hz a luz anda igual à de
 *   60 Hz; era o pedido do Murillo sobre taxa de atualização.
 * - **Para de desenhar** quando o hero sai da tela ou a aba vai para segundo plano, e com
 *   movimento reduzido desenha **um** quadro e para: a pessoa pediu menos movimento, não um
 *   fundo pior.
 */

/** Uma fonte de luz do campo. Posições em 0..1, com (0,0) no canto superior esquerdo. */
export interface Luz {
  /** Centro da órbita. */
  readonly cx: number;
  readonly cy: number;
  /** Raio da queda, em frações da média geométrica dos lados do hero. */
  readonly raio: number;
  /** Amplitude da órbita. */
  readonly ax: number;
  readonly ay: number;
  /** Quantos segundos uma volta inteira leva. */
  readonly periodo: number;
  /** Deslocamento da volta, para as três luzes não andarem juntas. */
  readonly fase: number;
  /** Quanto a luz acompanha o ponteiro. */
  readonly ponteiro: number;
  /** O token de cor da landing — a paleta da #216 continua sendo a fonte única. */
  readonly token: string;
  /** Quanto a luz soma sobre a base, em luz linear. */
  readonly forca: number;
}

/**
 * As três luzes, e de onde elas vêm.
 *
 * A principal é o lima, **fora do quadro, no alto à direita**: é o sol baixo que o degradê antigo
 * imitava, e é ela que levanta o canto do painel. O verde entra por baixo, também fora do quadro,
 * como luz que voltou do chão — fraco de propósito, porque é sobre ele que o título branco se
 * apoia. O teal da Ceres é um ponto pequeno atrás do painel, só para o encontro das três não ser
 * um degradê de duas cores.
 *
 * A coluna do texto fica **escura de propósito**: o que faz o título aparecer é o contraste com o
 * fundo, não a luz em cima dele.
 */
export const LUZES: readonly Luz[] = [
  {
    cx: 0.76,
    cy: 0.06,
    raio: 0.37,
    ax: 0.05,
    ay: 0.035,
    periodo: 29,
    fase: 0,
    ponteiro: 0.035,
    token: '--lima',
    forca: 0.055,
  },
  {
    cx: 0.26,
    cy: 1.0,
    raio: 0.31,
    ax: 0.05,
    ay: 0.04,
    periodo: 37,
    fase: 0.42,
    ponteiro: 0.02,
    token: '--primary',
    forca: 0.03,
  },
  {
    cx: 0.56,
    cy: 0.5,
    raio: 0.16,
    ax: 0.035,
    ay: 0.03,
    periodo: 23,
    fase: 0.75,
    ponteiro: 0.03,
    token: '--assist',
    forca: 0.025,
  },
];

/** O maior passo de tempo aceito num quadro. */
export const PASSO_MAXIMO_S = 0.1;

/**
 * Onde a luz está, em 0..1, no instante dado.
 *
 * A volta em y corre a 0,8 da de x de propósito: com as duas no mesmo passo a luz andaria em
 * círculo, que o olho reconhece como laço. Em passos diferentes o caminho não fecha.
 */
export function posicaoDaLuz(
  luz: Luz,
  segundos: number,
  px: number,
  py: number,
): readonly [number, number] {
  const volta = Math.PI * 2 * (segundos / luz.periodo + luz.fase);
  return [
    luz.cx + Math.cos(volta) * luz.ax + px * luz.ponteiro,
    luz.cy + Math.sin(volta * 0.8) * luz.ay + py * luz.ponteiro,
  ];
}

/**
 * O relógio da cena: soma o tempo decorrido, em segundos, com teto por quadro.
 *
 * O teto é o que faz a aba que voltou do segundo plano continuar de onde parou em vez de dar um
 * salto — e é também o que torna a cena independente da taxa de atualização do monitor, porque
 * quem anda é o tempo, não o número de quadros.
 */
export function avancarTempo(segundos: number, deltaMs: number): number {
  if (!Number.isFinite(deltaMs) || deltaMs <= 0) return segundos;
  return segundos + Math.min(deltaMs, PASSO_MAXIMO_S * 1000) / 1000;
}

/** sRGB → luz linear, com a mesma aproximação que o shader usa na volta. */
export function paraLinear(canal: number): number {
  return Math.pow(Math.max(0, Math.min(1, canal)), 2.2);
}

/**
 * A cor de um token da landing, em luz linear.
 *
 * A leitura é por sonda: um elemento com `color: var(--token)` devolve sempre `rgb(...)` já
 * resolvido, inclusive quando o token é um `color-mix`. Ler a custom property direto devolveria
 * o texto cru, que nem todo navegador sabe converter.
 */
export function corDoToken(raiz: HTMLElement, token: string): [number, number, number] | null {
  const sonda = document.createElement('span');
  sonda.style.color = `var(${token})`;
  sonda.style.display = 'none';
  raiz.appendChild(sonda);
  const texto = getComputedStyle(sonda).color;
  sonda.remove();
  const canais = texto.match(/[\d.]+/g);
  if (!canais || canais.length < 3) return null;
  const [r, g, b] = canais.map((c) => paraLinear(Number(c) / 255));
  return [r ?? 0, g ?? 0, b ?? 0];
}

const VERTEX = `
attribute vec2 a_pos;
void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }
`;

const FRAGMENTO = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 u_tam;
uniform vec3 u_base;
uniform vec3 u_cor[3];
uniform vec3 u_luz[3];
uniform float u_grao;

// Hash sem sin(): em mediump o sin de valores grandes perde precisão e o ruído vira faixa.
float ruido(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  // Em pixels, com a origem em cima: a luz é um círculo na tela, não uma elipse esticada pela
  // proporção do hero. A unidade é a média geométrica dos lados — num hero deitado (1430x800) e
  // num em pé (390x1839) ela dá quase o mesmo número, então o mesmo raio serve aos dois. Medir em
  // altura fazia a luz do celular cobrir a tela inteira.
  vec2 pix = vec2(gl_FragCoord.x, u_tam.y - gl_FragCoord.y);
  float unidade = sqrt(u_tam.x * u_tam.y);
  vec3 cor = u_base;
  for (int i = 0; i < 3; i++) {
    vec2 d = (pix - u_luz[i].xy * u_tam) / unidade;
    cor += u_cor[i] * exp(-dot(d, d) / (u_luz[i].z * u_luz[i].z) * 2.0);
  }
  cor = pow(max(cor, 0.0), vec3(1.0 / 2.2));
  cor += (ruido(gl_FragCoord.xy) - 0.5) * u_grao;
  gl_FragColor = vec4(cor, 1.0);
}
`;

/** Amplitude do ruído: ~3/255. Mata o degrau do degradê e ainda se lê como grão. */
const GRAO = 0.012;
/** Teto da densidade de pixels. Acima disto é gasto sem diferença num degradê. */
const DENSIDADE_MAXIMA = 2;
/** Teto de pixels desenhados por quadro. */
const AREA_MAXIMA = 2_200_000;

function compilar(gl: WebGLRenderingContext, tipo: number, fonte: string): WebGLShader | null {
  const shader = gl.createShader(tipo);
  if (!shader) return null;
  gl.shaderSource(shader, fonte);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

/**
 * Liga a luz. Devolve o desligar, ou `null` quando não há WebGL — e aí quem chama não mexe em
 * nada, que é como a página já funciona hoje.
 *
 * A classe `luz-ligada` no hero é posta e tirada **aqui**: ela só vale enquanto este módulo está
 * de fato desenhando, inclusive depois de um `webglcontextlost`. Quem decide e quem pinta sendo o
 * mesmo, não existe o estado em que o CSS escondeu o degradê e ninguém pôs nada no lugar.
 */
export function ligarLuzDoHero(
  hero: HTMLElement,
  canvas: HTMLCanvasElement,
  reduzido: () => boolean,
  ponteiro: () => readonly [number, number],
): (() => void) | null {
  const opcoes: WebGLContextAttributes = {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: 'low-power',
  };
  let gl: WebGLRenderingContext | null = null;
  try {
    gl = (canvas.getContext('webgl', opcoes) ??
      canvas.getContext('experimental-webgl', opcoes)) as WebGLRenderingContext | null;
  } catch {
    gl = null;
  }
  if (!gl) return null;

  const vs = compilar(gl, gl.VERTEX_SHADER, VERTEX);
  const fs = compilar(gl, gl.FRAGMENT_SHADER, FRAGMENTO);
  const programa = vs && fs ? gl.createProgram() : null;
  if (!vs || !fs || !programa) return null;
  gl.attachShader(programa, vs);
  gl.attachShader(programa, fs);
  gl.linkProgram(programa);
  if (!gl.getProgramParameter(programa, gl.LINK_STATUS)) return null;
  gl.useProgram(programa);

  // Um triângulo que cobre a tela: mais barato que dois e sem costura na diagonal.
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(programa, 'a_pos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  const uTam = gl.getUniformLocation(programa, 'u_tam');
  const uBase = gl.getUniformLocation(programa, 'u_base');
  const uGrao = gl.getUniformLocation(programa, 'u_grao');
  const uCor = gl.getUniformLocation(programa, 'u_cor');
  const uLuz = gl.getUniformLocation(programa, 'u_luz');

  const base = corDoToken(hero, '--bg') ?? [0, 0, 0];
  const cores = new Float32Array(9);
  LUZES.forEach((luz, i) => {
    const cor = corDoToken(hero, luz.token) ?? [0, 0, 0];
    cores[i * 3] = cor[0] * luz.forca;
    cores[i * 3 + 1] = cor[1] * luz.forca;
    cores[i * 3 + 2] = cor[2] * luz.forca;
  });
  gl.uniform3f(uBase, base[0], base[1], base[2]);
  gl.uniform1f(uGrao, GRAO);
  gl.uniform3fv(uCor, cores);

  const posicoes = new Float32Array(9);
  let largura = 0;
  let altura = 0;
  let tempo = 0;
  let anterior = 0;
  let quadro = 0;
  let vivo = true;
  let naTela = true;

  const medir = () => {
    const area = canvas.getBoundingClientRect();
    // O teto de área importa mais que o de densidade: no celular o hero empilha e fica com quase
    // 1.900 px de altura, e a 2x seriam 2,9 milhões de pixels sombreados a cada quadro.
    const porArea = Math.sqrt(AREA_MAXIMA / Math.max(1, area.width * area.height));
    const densidade = Math.min(devicePixelRatio || 1, DENSIDADE_MAXIMA, porArea);
    const w = Math.max(1, Math.round(area.width * densidade));
    const h = Math.max(1, Math.round(area.height * densidade));
    if (w === largura && h === altura) return;
    largura = w;
    altura = h;
    canvas.width = w;
    canvas.height = h;
    gl.viewport(0, 0, w, h);
    gl.uniform2f(uTam, w, h);
  };

  const desenhar = () => {
    const [px, py] = ponteiro();
    LUZES.forEach((luz, i) => {
      const [x, y] = posicaoDaLuz(luz, tempo, px, py);
      posicoes[i * 3] = x;
      posicoes[i * 3 + 1] = y;
      posicoes[i * 3 + 2] = luz.raio;
    });
    gl.uniform3fv(uLuz, posicoes);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const passo = (agora: number) => {
    quadro = 0;
    if (!vivo) return;
    tempo = avancarTempo(tempo, agora - anterior);
    anterior = agora;
    medir();
    desenhar();
    if (podeAndar()) agendar();
  };
  const agendar = () => {
    if (!quadro && vivo) quadro = requestAnimationFrame(passo);
  };
  const podeAndar = () => naTela && document.visibilityState !== 'hidden' && !reduzido();

  // O primeiro quadro é desenhado na hora: ele é o estado estático, e é o que vale para quem
  // pediu movimento reduzido. Só depois dele é que o laço começa, se puder.
  medir();
  desenhar();
  hero.classList.add('luz-ligada');
  anterior = performance.now();
  if (podeAndar()) agendar();

  const observador =
    'IntersectionObserver' in window
      ? new IntersectionObserver(
          (entradas) => {
            naTela = entradas.some((e) => e.isIntersecting);
            anterior = performance.now();
            if (podeAndar()) agendar();
          },
          { threshold: 0 },
        )
      : null;
  observador?.observe(canvas);

  const aoTrocarVisibilidade = () => {
    anterior = performance.now();
    if (podeAndar()) agendar();
  };
  document.addEventListener('visibilitychange', aoTrocarVisibilidade);

  const tamanho =
    'ResizeObserver' in window
      ? new ResizeObserver(() => {
          medir();
          desenhar();
        })
      : null;
  tamanho?.observe(canvas);

  const desligar = () => {
    if (!vivo) return;
    vivo = false;
    if (quadro) cancelAnimationFrame(quadro);
    quadro = 0;
    observador?.disconnect();
    tamanho?.disconnect();
    document.removeEventListener('visibilitychange', aoTrocarVisibilidade);
    canvas.removeEventListener('webglcontextlost', aoPerder);
    hero.classList.remove('luz-ligada');
  };

  // Contexto perdido (a GPU reiniciou, a aba ficou muito tempo em segundo plano): o canvas fica
  // preto. Tirar a classe devolve o degradê do CSS, que é o estado de quem nunca teve WebGL.
  function aoPerder(evento: Event) {
    evento.preventDefault();
    desligar();
  }
  canvas.addEventListener('webglcontextlost', aoPerder);

  return desligar;
}
