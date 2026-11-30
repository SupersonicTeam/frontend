// Confere que o build de produção usa o `environment.prod.ts` (#175).
//
// Sem o `fileReplacements` no `angular.json`, a produção empacota o `environment.ts`: o
// `dominioBase` vira `localhost`, nenhum host é de escritório, e o modo escritório, a marca no login
// e o redirecionamento ficam mortos no ar, com todos os specs verdes. Este script roda na CI depois
// do `Build` e falha quando:
//
// 1. a configuração `production` do `angular.json` não troca o `environment.ts` pelo `.prod.ts`;
// 2. nenhum `.js` do build contém `agroconia.com.br` (o domínio só pode chegar lá pelo `.prod.ts`);
// 3. algum fonte que vai para o bundle escreve `agroconia.com.br` à mão (`.ts` de `src/` fora dos
//    environments e dos specs, e os templates `.html` de `src/app/`) — um texto assim faria a
//    conferência 2 passar mesmo sem o `fileReplacements`. Os textos que citam www montam o endereço
//    com o `urlDoHost` (`core/utils/host-escritorio.ts`). O `src/index.html` fica de fora: ele não
//    vira `.js`, e a landing (#174) põe o domínio nas tags de SEO dele.
// 4. (#174, PR A) a biblioteca de animação da landing entrou no **carregamento inicial**: algum
//    `.js` referenciado pelo `index.html` (script ou `modulepreload`) traz o código do Motion. Ela
//    é pedida por `import()` dinâmico, só na landing e depois do `load`; no inicial, pesaria em
//    toda tela do app, que já encosta no aviso de 500 kB.
// 5. (#174, PR A) o `licencas-terceiros.txt` não foi publicado, ou a versão do Motion escrita nele
//    não é a instalada. O aviso de licença precisa chegar ao site (MIT: "included in all copies"),
//    e o `3rdpartylicenses.txt` do Angular fica fora da pasta `browser/`, a única que o Dockerfile
//    copia. Trocar a versão no `package.json` sem reler a licença reprova aqui.
// 6. (#174, PR J) a rota `/previa-landing` chegou ao carregamento inicial: a prévia da landing é
//    só de desenvolvimento, desligada por uma constante de compilação (`define` PREVIA_LANDING).
// 7. (#212) um marcador de rascunho ("Murillo", `TODO:`, `lorem ipsum`) chegou ao que o navegador
//    baixa, ou o texto da landing ainda tem um `[falta preencher]` entre colchetes.
// 8. (#227) a base legal voltou a se espalhar pela landing: a lista completa de artigos aparece
//    em mais de um lugar, ou `art. 137` passa de tres mencoes no texto visivel da pagina.
//
// Node puro, sem dependência. Uso: `node scripts/conferir-build-producao.mjs` (depois do build).

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const DOMINIO = 'agroconia.com.br';
const SRC = join(RAIZ, 'src');
const APP = join(SRC, 'app');
const ENVIRONMENTS = join(SRC, 'environments');

const falhas = [];

// 1. O par do fileReplacements na configuração production.
const angular = JSON.parse(readFileSync(join(RAIZ, 'angular.json'), 'utf8'));
const [nomeDoProjeto, projeto] = Object.entries(angular.projects)[0];
const producao = projeto?.architect?.build?.configurations?.production ?? {};
const trocaOEnvironment = (producao.fileReplacements ?? []).some(
  (f) =>
    f.replace === 'src/environments/environment.ts' &&
    f.with === 'src/environments/environment.prod.ts',
);
// O bundle fica no `outputPath` do próprio angular.json (padrão do Angular: `dist/<projeto>`), e o
// builder põe os .js em `browser/`.
const saida = projeto?.architect?.build?.options?.outputPath;
const baseDaSaida =
  typeof saida === 'string' ? saida : (saida?.base ?? join('dist', nomeDoProjeto));
const DIST = join(RAIZ, baseDaSaida, 'browser');

if (!trocaOEnvironment) {
  falhas.push(
    'angular.json: a configuração "production" do build não troca src/environments/environment.ts ' +
      'por src/environments/environment.prod.ts (fileReplacements).',
  );
}

/** Todos os arquivos de `pasta` (recursivo) cujo nome passa em `aceita`. */
function arquivos(pasta, aceita) {
  if (!existsSync(pasta)) return [];
  return readdirSync(pasta).flatMap((nome) => {
    const caminho = join(pasta, nome);
    if (statSync(caminho).isDirectory()) return arquivos(caminho, aceita);
    return aceita(nome) ? [caminho] : [];
  });
}

// 2. O domínio de produção chegou ao bundle.
const bundles = arquivos(DIST, (nome) => nome.endsWith('.js'));
if (bundles.length === 0) {
  falhas.push(`Nenhum .js em ${relative(RAIZ, DIST)}: rode o build de produção antes do script.`);
} else if (!bundles.some((arquivo) => readFileSync(arquivo, 'utf8').includes(DOMINIO))) {
  falhas.push(
    `Nenhum .js de ${relative(RAIZ, DIST)} contém "${DOMINIO}": o build de produção não usou o ` +
      'environment.prod.ts.',
  );
}

// 3. Ninguém escreve o domínio à mão num fonte que vai para o bundle.
const fontes = [
  ...arquivos(SRC, (nome) => nome.endsWith('.ts') && !nome.endsWith('.spec.ts')).filter(
    (arquivo) => !arquivo.startsWith(ENVIRONMENTS),
  ),
  ...arquivos(APP, (nome) => nome.endsWith('.html')),
];
for (const arquivo of fontes) {
  if (readFileSync(arquivo, 'utf8').includes(DOMINIO)) {
    falhas.push(
      `${relative(RAIZ, arquivo)} escreve "${DOMINIO}" à mão: monte o endereço com o urlDoHost.`,
    );
  }
}

// 4. A biblioteca de animação fica fora do carregamento inicial.
//
// O marcador é um texto que só existe dentro do Motion: `transformPerspective`, o nome de um dos
// valores que o `animate()` conhece. Conferido no chunk dele em 12/11/2026, na versão 14.11.1
// (80,5 kB cru, 29,6 kB gzip, depois do tree-shaking). Nenhum fonte do app o escreve. **Ao trocar
// a versão do Motion, confira que o marcador continua no chunk** — se ele sumir, esta conferência
// passa a aprovar qualquer coisa.
const MARCADORES_DO_MOTION = ['transformPerspective'];
const indexHtml = join(DIST, 'index.html');
if (existsSync(indexHtml)) {
  const html = readFileSync(indexHtml, 'utf8');
  const iniciais = [...html.matchAll(/(?:src|href)="([^"]+\.js)"/g)].map((m) => m[1]);
  for (const nome of iniciais) {
    const caminho = join(DIST, nome);
    if (!existsSync(caminho)) continue;
    const conteudo = readFileSync(caminho, 'utf8');
    const achado = MARCADORES_DO_MOTION.find((marcador) => conteudo.includes(marcador));
    if (achado) {
      falhas.push(
        `${nome} está no carregamento inicial e contém "${achado}": a biblioteca de animação ` +
          'só pode entrar por import() dinâmico (CARREGAR_ANIMACAO).',
      );
    }
    // 6. A prévia da landing (#174) não existe em produção. As rotas moram no carregamento
    // inicial; se o caminho da prévia aparecer ali, o `define` PREVIA_LANDING do `angular.json`
    // deixou de valer `false` na configuração `production`.
    if (conteudo.includes('previa-landing')) {
      falhas.push(
        `${nome} registra a rota "previa-landing": a prévia da landing só existe fora de ` +
          'produção (define PREVIA_LANDING no angular.json).',
      );
    }
  }
}

// 7. (#212) Nenhum marcador de rascunho vai ao ar.
//
// A landing em produção mostrou por semanas "(só se o Murillo se comprometer)" e "Conforme a lei
// em [data da revisão, Murillo]". Anotação interna não quebra teste nenhum: ela só é vista por
// quem abre o site — a banca, um contador, um produtor. Por isso a conferência é aqui, no que o
// build publica, e não num spec sobre o fonte.
//
// `Murillo` em comentário de `.ts` é esperado e some na minificação; o que esta regra pega é o
// nome num texto que chega ao navegador.
const MARCADORES_DE_RASCUNHO = [/\bMurillo\b/i, /lorem ipsum/i, /\bTODO:/, /\bFIXME\b/];
const publicados = [...bundles, ...(existsSync(indexHtml) ? [indexHtml] : [])];
for (const arquivo of publicados) {
  const conteudo = readFileSync(arquivo, 'utf8');
  for (const marcador of MARCADORES_DE_RASCUNHO) {
    const achado = conteudo.match(marcador);
    if (achado) {
      falhas.push(
        `${relative(DIST, arquivo)} publica o marcador de rascunho "${achado[0]}": anotação ` +
          'interna não pode chegar ao navegador.',
      );
    }
  }
}

// E o colchete de "falta preencher" no texto da landing. No template só se olha o **texto
// visível**: `[...]` em atributo é binding do Angular, e em comentário é anotação de código.
const TEMPLATE_DA_LANDING = join(APP, 'pages', 'landing', 'landing.html');
if (existsSync(TEMPLATE_DA_LANDING)) {
  const visivel = readFileSync(TEMPLATE_DA_LANDING, 'utf8')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]*>/g, ' ');
  const colchete = visivel.match(/\[[^\]\n]{3,}\]/);
  if (colchete) {
    falhas.push(
      `landing.html mostra "${colchete[0].trim()}" no texto da página: troque o marcador pelo ` +
        'valor real.',
    );
  }

  // 8. (#227) A base legal se espalhou por 11 lugares da landing uma vez, com `art. 137` em
  // quatro deles. O remedio nao e proibir citacao -- citar a lei e o produto -- e sim manter a
  // **lista completa** num lugar so e nao repetir a mesma citacao de secao em secao.
  //
  // O template e lido como texto visivel: `data-fonte="..."` e atributo, sai junto com as tags,
  // e e isso que se quer -- a fonte por produto da calculadora e dado, nao citacao na tela.
  const texto = visivel.replace(/\s+/g, ' ');

  const listaCompleta = (texto.match(/arts\. 1., I e II, 125/g) ?? []).length;
  if (listaCompleta !== 1) {
    falhas.push(
      `a lista completa de artigos da LC 214 aparece ${listaCompleta} vez(es) em landing.html: ` +
        'ela vive so no bloco "Base legal" do rodape (#base-legal), e o resto da pagina aponta ' +
        'para la.',
    );
  }

  // Tres e o que a pagina tem hoje: o mockup do hero, o resultado da calculadora e o mockup da
  // Ceres -- os tres sao o produto citando, nao enfeite. A meta da #227 e dois, e chegar la e
  // decisao de design (tirar a citacao do cartao do hero ou trocar o exemplo dele), nao conserto.
  // Este teto existe para nao voltar a crescer enquanto isso nao for decidido.
  const TETO_ART_137 = 3;
  const art137 = (texto.match(/art\. 137/g) ?? []).length;
  if (art137 > TETO_ART_137) {
    falhas.push(
      `"art. 137" aparece ${art137} vezes no texto visivel de landing.html (teto ` +
        `${TETO_ART_137}, meta 2): a mesma citacao repetida de secao em secao e o que a #227 ` +
        'veio tirar.',
    );
  }
}

// 5. O aviso de licença chega ao site, com a versão instalada.
const versaoDoMotion = JSON.parse(readFileSync(join(RAIZ, 'package.json'), 'utf8')).dependencies
  ?.motion;
if (versaoDoMotion) {
  const licencas = join(DIST, 'licencas-terceiros.txt');
  if (!existsSync(licencas)) {
    falhas.push(
      `${relative(RAIZ, licencas)} não existe: o aviso de licença do Motion (public/` +
        'licencas-terceiros.txt) não foi publicado.',
    );
  } else {
    const texto = readFileSync(licencas, 'utf8');
    if (!texto.includes(`motion@${versaoDoMotion}`)) {
      falhas.push(
        `licencas-terceiros.txt não cita "motion@${versaoDoMotion}", a versão do package.json: ` +
          'releia a licença da versão nova e atualize o arquivo.',
      );
    }
    if (!texto.includes('The MIT License') || !texto.includes('Permission is hereby granted')) {
      falhas.push('licencas-terceiros.txt está sem o texto da licença MIT do Motion.');
    }
  }
}

if (falhas.length) {
  console.error('Conferência do build de produção falhou:');
  for (const falha of falhas) console.error(`- ${falha}`);
  process.exit(1);
}
console.log(
  `Build de produção conferido: fileReplacements no lugar, "${DOMINIO}" no bundle e em nenhum ` +
    'fonte do app; biblioteca de animação fora do carregamento inicial, aviso de licença publicado e base legal num lugar só.',
);
