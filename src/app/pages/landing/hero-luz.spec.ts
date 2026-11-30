import {
  LUZES,
  PASSO_MAXIMO_S,
  avancarTempo,
  corDoToken,
  ligarLuzDoHero,
  paraLinear,
  posicaoDaLuz,
} from './hero-luz';

describe('a luz do hero não é requisito para ver o hero', () => {
  it('sem WebGL, devolve null e não mexe em classe nenhuma', () => {
    // jsdom não implementa getContext: é exatamente o navegador sem WebGL, que é o caso a
    // garantir. Se esta função mexesse no DOM antes de saber que consegue desenhar, o `.brilho`
    // sairia e o fundo ficaria chapado.
    const hero = document.createElement('section');
    const canvas = document.createElement('canvas');
    hero.append(canvas);

    const desligar = ligarLuzDoHero(
      hero,
      canvas,
      () => false,
      () => [0, 0],
    );

    expect(desligar).toBeNull();
    expect(hero.classList.contains('luz-ligada')).toBe(false);
  });
});

describe('o relógio da cena anda em segundos, não em quadros', () => {
  it('soma o tempo decorrido', () => {
    expect(avancarTempo(0, 16.67)).toBeCloseTo(0.01667, 5);
    expect(avancarTempo(2, 8.33)).toBeCloseTo(2.00833, 5);
  });

  it('um monitor de 144 Hz chega ao mesmo lugar que um de 60 Hz', () => {
    // É o pedido do Murillo sobre taxa de atualização: o mesmo segundo de parede, o mesmo quadro.
    const em60 = Array.from({ length: 60 }).reduce<number>((t) => avancarTempo(t, 1000 / 60), 0);
    const em144 = Array.from({ length: 144 }).reduce<number>((t) => avancarTempo(t, 1000 / 144), 0);
    expect(em60).toBeCloseTo(1, 6);
    expect(em144).toBeCloseTo(1, 6);
  });

  it('a aba que voltou do segundo plano continua, não salta', () => {
    // Sem teto, dez minutos parada entrariam de uma vez e a luz pularia para outro lugar.
    expect(avancarTempo(5, 600_000)).toBeCloseTo(5 + PASSO_MAXIMO_S, 6);
  });

  it('delta que não é número não anda', () => {
    expect(avancarTempo(3, Number.NaN)).toBe(3);
    expect(avancarTempo(3, -20)).toBe(3);
    expect(avancarTempo(3, 0)).toBe(3);
  });
});

describe('posicaoDaLuz', () => {
  const luz = LUZES[0]!;

  it('no instante zero está no começo da órbita', () => {
    const [x, y] = posicaoDaLuz({ ...luz, fase: 0 }, 0, 0, 0);
    expect(x).toBeCloseTo(luz.cx + luz.ax, 6);
    expect(y).toBeCloseTo(luz.cy, 6);
  });

  it('uma volta inteira volta ao mesmo x', () => {
    const [x0] = posicaoDaLuz(luz, 0, 0, 0);
    const [x1] = posicaoDaLuz(luz, luz.periodo, 0, 0);
    expect(x1).toBeCloseTo(x0, 6);
  });

  it('o ponteiro desloca, e só até onde a luz deixa', () => {
    const [x] = posicaoDaLuz(luz, 0, 1, 0);
    const [xParado] = posicaoDaLuz(luz, 0, 0, 0);
    expect(x - xParado).toBeCloseTo(luz.ponteiro, 6);
  });

  it('as três luzes andam fora de passo', () => {
    // Com a mesma fase elas subiriam e desceriam juntas, e o campo inteiro pulsaria.
    const fases = new Set(LUZES.map((l) => l.fase));
    expect(fases.size).toBe(LUZES.length);
  });
});

describe('cor e luz linear', () => {
  afterEach(() => vi.restoreAllMocks());

  it('paraLinear vai de 0 a 1 e não passa disso', () => {
    expect(paraLinear(0)).toBe(0);
    expect(paraLinear(1)).toBe(1);
    expect(paraLinear(-3)).toBe(0);
    expect(paraLinear(9)).toBe(1);
    // Meio-tom em sRGB é bem mais escuro em luz: é por isso que a soma é feita aqui.
    expect(paraLinear(0.5)).toBeLessThan(0.25);
  });

  it('lê a cor resolvida da sonda e devolve em luz linear', () => {
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({
      color: 'rgb(216, 240, 122)',
    } as CSSStyleDeclaration);

    const cor = corDoToken(document.body, '--lima');

    expect(cor).not.toBeNull();
    expect(cor![0]).toBeCloseTo(paraLinear(216 / 255), 6);
    expect(cor![2]).toBeCloseTo(paraLinear(122 / 255), 6);
  });

  it('cor que não dá para ler vira null, não NaN', () => {
    // NaN num uniform pinta o hero inteiro de preto, que é pior que não ter luz nenhuma.
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({
      color: 'nenhuma',
    } as CSSStyleDeclaration);

    expect(corDoToken(document.body, '--lima')).toBeNull();
  });

  it('a sonda não fica no DOM', () => {
    const antes = document.body.childElementCount;
    corDoToken(document.body, '--lima');
    expect(document.body.childElementCount).toBe(antes);
  });
});
