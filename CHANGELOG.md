# Changelog

Formato baseado em [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e [SemVer](https://semver.org/lang/pt-BR/).

## [Unreleased]

## [0.9.10] — 2026-12-23 · Música

### Added
- **Vários áudios na música.** "Adicionar áudio" junta quantos forem precisos, um depois do outro, cada um com o próprio trecho. Dá para escolher vários de uma vez, duplicar, trocar, mudar a ordem e desfazer.
- **Transições entre os áudios**: cruzar, baixar e subir, virada (whoosh), impacto ou corte seco, com duração ajustável e um botão para ouvir só a emenda. Com "Alinhar às batidas" ligado, as músicas se encontram na batida.
- **Aviso quando a música acaba antes do vídeo**, com o botão "Completar", que usa mais da música ou a repete até o fim.
- **Android: ícone próprio** do app, com versão para os ícones com tema do Android 13+.

### Changed
- **"Extrair áudio de um vídeo"** saiu de Áudio e foi para a aba **Música**. O som extraído entra na faixa junto com os outros áudios.
- **Cortes na batida** seguem o andamento de cada música da faixa.
- **Marcadores** acompanham o áudio em que foram postos quando ele muda de lugar ou de trecho.

### Fixed
- **Android: M4A, AAC e muitos MP3 não podiam ser escolhidos** como música. O seletor agora mostra todos os arquivos de áudio.
- **Android: o nome da música** aparecia como um código (`audio:1234`) em vez do nome do arquivo.
- **Android: a música sumia do projeto** depois de fechar o app, porque o acesso ao arquivo só valia enquanto ele estava aberto. Vale para músicas escolhidas a partir desta versão; nos projetos antigos, use "Trocar" para escolher a música de novo.
- **Android: avisos no topo da tela** ficavam por baixo do relógio.

## [0.9.9] — 2026-12-23 · Ritmo e Android

### Added
- **Cortes na batida: "Trocar a cada"** 1, 2, 4 ou 8 batidas, ou automático. Nos estilos que acompanham a energia da música, é a média: menos batidas no refrão, mais no verso.
- **Cortes na batida: "Início do compasso"**, para corrigir quando os cortes caem na batida errada do compasso.
- **Efeitos** (em Filtros): clarão na batida, cores separadas (aberração cromática) e grão de filme, além do pulsar e das barras de cinema. O clarão nunca pisca mais rápido que o limite seguro.
- **Aviso "N mídias ficaram fora do vídeo"** com o botão "Incluir todas", que encurta cada mídia ou usa mais da música para caberem todas (dá para desfazer).
- **Mapa da timeline**: uma faixa com o vídeo inteiro acima da timeline, para ir direto a qualquer ponto em projetos longos.
- **Android: salvar na galeria**. Vídeos, colagens e áudios vão direto para a pasta SusuEdition da galeria (Android 10+); "Perguntar onde salvar" continua disponível. Ao terminar, há um botão **Compartilhar**.
- **Android: exportar com o app fora da tela**. A exportação continua com outro app aberto ou a tela apagada e mostra o andamento numa notificação. Na primeira vez o Android pede permissão para notificações; sem ela, a exportação continua igual, só que sem o aviso.
- **Android: resposta tátil** ao passar por cada corte na timeline, ao grudar numa batida e ao reordenar.

### Changed
- **Cortes na batida refeitos**, da detecção à escolha de cada corte. O app agora reconhece o tempo 1 de cada compasso (4/4 e 3/4), a entrada do refrão e as pausas, e cada mídia dura 1, 2, 4 ou 8 batidas. Antes os cortes caíam com frequência na caixa (tempos 2 e 4). Reggaeton, baião e house, que saíam no andamento ou na fase errada, também foram corrigidos. As músicas já usadas são analisadas de novo ao abrir o projeto.
- **Cortes na exportação** caem no quadro mais próximo da batida (antes, até um quadro depois).
- **Projetos com centenas de mídias**: a timeline só desenha o que está visível, as miniaturas não travam mais a rolagem e a exportação limita quantas fotos decodifica ao mesmo tempo, para conter o uso de memória.
- **Editor no celular**: com uma mídia selecionada, as ações dela tomam o lugar da barra de ferramentas; os ajustes abrem numa gaveta que se fecha arrastando para baixo; movimento, transição e filtro são escolhidos em tiras com ícones.
- **Início no celular**: os botões de criar ficaram compactos e os projetos recentes aparecem logo abaixo.
- **Android: barras do sistema** acompanham o tema do app.
- **Exportar** fica sempre visível no rodapé do painel, sem precisar rolar.
- **"Recortar" e "Aparar"**: recortar escolhe a parte da imagem que aparece; aparar escolhe o trecho do vídeo. Antes os nomes estavam trocados.
- **Ajustes que vão do negativo ao positivo** (brilho, contraste…) são preenchidos a partir do zero.

### Fixed
- **Músicas em M4A/AAC**: as batidas ficavam cerca de 20 ms atrasadas, porque o silêncio que o codificador põe no começo não era descontado.
- **Tamanho do arquivo na exportação** aparecia como máximo, mas o codificador de alguns celulares passa do previsto: agora é "estimado", e o aviso de pouco espaço tem mais folga.
- **Android: prévia preta** nos ajustes de um vídeo, até tocar nele.
- **Chiado agudo confundido com batida**: a redução da taxa de amostragem na análise deixava os agudos virarem ruído na faixa analisada.

## [0.9.8] — 2026-12-20 · Colagens

### Added
- **Collage: trocar fotos arrastando**: arrastar uma foto (mouse ou dedo) sobre outra troca as duas de lugar. A foto selecionada ganha uma alça para trocar, e segurar o dedo também inicia a troca. Uma miniatura acompanha o dedo e o destino fica destacado.
- **Collage: estilo livre** (novo layout "Livre"): as fotos ficam soltas e levemente inclinadas, e dá para arrastar, redimensionar e girar cada uma (alça no canto, pinça com dois dedos, roda do mouse, Shift+roda ou teclado), trazer para frente e mandar para trás. Em Estilo: borda (largura e cor), cantos arredondados, sombra e fundo com cor sólida ou imagem (uma das fotos ou outra importada) com desfoque e escurecer. "Reorganizar fotos" volta ao arranjo inicial.
- **Collage: ajustes por foto** (nova ferramenta "Foto", aberta com "Editar" na barra da foto selecionada): girar 90°, espelhar, virar de cabeça, recortar (livre, 1:1, 4:5, 3:4, 4:3, 16:9, 9:16) e filtro próprio de cada foto, por cima do filtro geral. O layout se adapta ao novo formato da foto, e "Original" desfaz tudo.
- **Collage: textos** (nova ferramenta "Texto"): títulos e legendas com as mesmas fontes, cores e destaques dos textos do vídeo, posição e alinhamento; dá para arrastar o texto na prévia.
- **Collage: histórico de colagens**: cada colagem é salva sozinha a partir da primeira foto (fotos, layout, ajustes, textos, fundo e opções de exportação), com uma miniatura. Ao abrir o Photo Collage aparecem "Nova colagem" e "Continuar uma colagem", com as colagens salvas da mais recente para a mais antiga. No editor, o nome da colagem abre um menu: renomear, duplicar, nova colagem, abrir outra e apagar. As fotos são reabertas de onde estão (nada é copiado), e se alguma foi movida ou apagada aparece um aviso.
- Prévia e exportação da colagem usam o mesmo renderizador WebGL, então ficam iguais.

### Fixed
- **Android: fotos e vídeos "não encontrados" ao reabrir um projeto** depois de fechar o app: o acesso às mídias escolhidas no seletor do sistema agora é mantido, então projetos de vídeo e colagens reabrem com tudo. Vale para mídias adicionadas a partir desta versão.
- **Android: aparelhos com páginas de memória de 16 KB**: a biblioteca nativa do app agora é alinhada a 16 KB. Antes, em aparelhos com Android 15+ configurados assim, ela não carregava e o app fechava ao abrir.
- **Android: o APK da release não instalava por cima da versão anterior**: até a 0.9.7 cada release saía assinada com uma chave temporária diferente. Agora todas usam a mesma chave, e a release falha se ela não estiver configurada. **Quem tem a 0.9.7 ou anterior instalada precisa desinstalar uma vez** antes de instalar esta versão (projetos salvos no aparelho são apagados junto); daqui em diante as atualizações instalam por cima.
- **Android: o Voltar saía da tela com um diálogo aberto**: agora ele fecha primeiro o que estiver por cima (diálogo, gaveta, menu, lista de opções ou o painel da ferramenta no editor), uma camada por vez. Sem nada aberto, continua voltando para a tela anterior.

## [0.9.7] — 2026-12-17 · Editor no celular

### Changed
- **Timeline no celular**: o cursor fica fixo no centro e a faixa rola com o dedo (com inércia) — rolar posiciona o vídeo, um toque leva o cursor até ali e a pinça muda o zoom. As mídias ganham largura mínima para o toque, um toque só seleciona, a mídia selecionada se arrasta para mudar de posição e as alças de duração ficaram bem maiores. Barras de texto mais altas e botões da barra da mídia com 40 px. No desktop nada muda.

### Fixed
- **Áudio da prévia com cortes e pulos** (principalmente no Android): a música passou a ser o relógio da prévia, e a imagem a acompanha com ajustes suaves em vez de o áudio ser reposicionado várias vezes por segundo.
- **"Abrir vídeo" / "Abrir imagem" no Android** não fazia nada depois de exportar: agora abre no player ou na galeria escolhidos, com permissão de leitura do arquivo. Se não der para abrir, aparece um aviso.

## [0.9.6] — 2026-12-10 · Textos e Android

### Added
- **Textos sobre o vídeo** (nova ferramenta "Texto"): conteúdo, 5 fontes, negrito, tamanho, cor, destaque (sombra, contorno ou caixa), posição, alinhamento e animação (surgir, subir, saltar, digitar). O tempo de cada texto se ajusta numa faixa própria da timeline (arrastar move, as pontas mudam início e fim, imantando nas batidas e no cursor), no painel (início/fim, "começa/termina no cursor", 2/3/5 s) ou com "Vídeo todo". Dá para arrastar o texto na prévia. Igual na prévia e na exportação; entra no desfazer e no projeto salvo.
- **Repetir automaticamente** ao lado do play da prévia: ao chegar ao fim, volta ao início e continua tocando (lembrado no aparelho).

### Changed
- **Photo Collage no formato do Video Maker**: tela cheia, prévia no centro, ferramentas no rodapé (Fotos, Formato, Layout, Margens, Filtros), painel ao lado no desktop e em gaveta no celular, Exportar no topo e um botão "Próximo" em cada etapa.

### Fixed
- **Android: "Não foi possível exportar [object Object]"** ao salvar vídeos e colagens. Os dados binários agora chegam ao app no Android, e os erros aparecem com a mensagem real.
- **Android mais leve**: menos desfoque de fundo nas barras e miniaturas e canvases limitados a 2× de densidade de pixels.

## [0.9.5] — 2026-11-17 · Formatos de mídia

### Added
- **Fotos HEIC/HEIF e AVIF**: convertidas uma vez para JPEG (libheif em WebAssembly, num worker) e guardadas no cache; a cópia é servida no lugar do original em toda parte (prévia, exportação, colagem). A orientação vem aplicada e a data da foto continua sendo lida do arquivo original.

### Fixed
- **Músicas que davam "formato não suportado"**: quando o leitor nativo não abre o arquivo, o WebView decodifica a faixa. Cobre áudio HE-AAC dentro de MP4 (comum em áudio baixado do Instagram, mesmo com extensão `.mp3`), Opus/OGG, WAV RF64 e MP3 dentro de WAV. Arquivos de áudio viram uma cópia WAV no cache; o áudio de um MP4 só é analisado. O resultado fica em cache: da segunda vez é instantâneo.
- Leitor nativo com todos os codecs e contêineres do Symphonia (ALAC, AIFF, CAF, MP1/MP2…) e nova tentativa sem a dica de extensão quando o arquivo foi renomeado.
- **Extrair áudio dos vídeos** salvava `nome.m4a.mp4` / `nome.wav.mp4` no app instalado: agora salva `.m4a` e `.wav`.

## [0.9.4] — 2026-11-17 · Templates, transições e sons

### Added
- **Templates** (novo item no menu lateral): 12 edições prontas — Cinematic Beat Sync, FrameShift, Grid Effect, Velocity, Glitch Cyber, Sessão de fotos, Memórias, Filme antigo, Diário de viagem, Recap 15 s, Noir e Pulse Party. Cada cartão mostra a prévia animada do template de verdade; ao escolher, basta adicionar fotos e vídeos (e a música) que a edição é aplicada sozinha. Também dá para aplicar ao projeto aberto (Ctrl+Z desfaz).
- **21 transições** em quatro grupos (Suaves, Impacto, Veloz, Efeitos), além do corte seco: flash, impacto, tremor, salto, chicotes nas quatro direções, giro, zoom veloz, glitch, pixels, cortina, íris, queima de filme, FrameShift, fatias e grade. "Misturar" alterna entre as do grupo; cada mídia pode ter a sua.
- **Efeitos sonoros nas transições**: clique, câmera fotográfica, whoosh, swish, impacto, pop, glitch e sino — sintetizados no app, iguais na prévia e na exportação. Modo automático (o som que combina com cada transição), som por mídia e volume próprio em Áudio.
- **Extrair áudio dos vídeos** na ferramenta Áudio: usar o som de um vídeo como a música do projeto ou salvá-lo em M4A/WAV.
- **Efeitos** em Filtros: barras de cinema e pulsar na batida. O movimento (Ken Burns) agora pode valer também para os vídeos.

## [0.9.0] — 2026-11-13 · Desktop refinado

### Added
- **Janela sem a barra de título do Windows**: o layout desenha os próprios controles (minimizar, maximizar/restaurar, fechar) no canto superior direito; o topo da sidebar, a faixa acima do conteúdo e a barra do editor arrastam a janela (duplo clique maximiza). No Android e no navegador nada muda.
- **Ícones animados** com [Animate UI](https://github.com/imskyleen/animate-ui): navegação, tema, cartões do Início, barra e ferramentas do editor, Ajustes (o "Verificar agora" gira enquanto confere) e controles da janela animam ao passar o mouse ou tocar.
- README novo em inglês, com capturas de tela, imagem de compartilhamento (OG) e tabela de recursos.
- **Cortar mídia**: em Ajustes da mídia (e na barra da mídia selecionada) dá para escolher a parte da foto ou do vídeo que aparece — alças nos cantos e lados, arrastar para mover, atalhos de proporção (livre, a do vídeo, 1:1). O enquadramento passa a valer para a parte cortada, na prévia e na exportação; fotos cortadas são decodificadas maiores para não perder nitidez.
- **Mais movimentos das fotos**: para cima, para baixo, impacto (entra ampliada e assenta), pulsar e giro à esquerda/direita, além de aproximar, afastar e deslocar. Valem como padrão das fotos e por mídia.
- **Botão Salvar** na barra do editor (e Ctrl+S): grava na hora o que o salvamento automático ainda não gravou. No celular o botão também mostra o estado do salvamento.
- **Aviso de versão nova**: o app confere sozinho as releases do GitHub (ao abrir e a cada 6 h, com cache) e mostra em Ajustes quando há versão para baixar, com o instalador da plataforma e as novidades; um ponto em "Ajustes" na navegação e um aviso único por versão. "Verificar agora" confere na hora.
- Créditos em Ajustes → Sobre: criado por [@klysman08](https://github.com/klysman08), com link para o código.

### Changed
- **Layout do desktop mais limpo**: sem barra no topo, sidebar um pouco mais estreita com uma marca discreta no item ativo e conteúdo começando mais perto do topo. Ícone da Colagem e do tema "Sistema" atualizados.
- **Ritmo e Tempo viraram uma ferramenta só** ("Ritmo"): sincronia com as batidas, tempo de cada mídia, duração total, excesso de mídia, transição e movimento das fotos no mesmo painel.
- **Tempo de cada mídia a partir de 0,2 s** (antes 0,5 s para fotos e 1 s para vídeos), em passos de 0,1 s. O mínimo de qualquer trecho da timeline também passou a 0,2 s.
- Componentes shadcn animados com [Animate UI](https://github.com/imskyleen/animate-ui) (Motion): diálogos, gavetas, menus, seletores, dicas, interruptores, abas e grupos de botões.
- **Barras de rolagem escondidas** em todo o app (só o visual; roda do mouse, toque e teclado continuam rolando).
- **Celular**: barra do editor não corta mais o botão Exportar; cartões, blocos de ajustes, estados vazios e barras de navegação mais compactos; grade de mídias com 4 miniaturas por linha.

### Fixed
- Tempos como 1,2 s apareciam como "0:01.1" por erro de arredondamento.

## [0.8.0] — 2026-11-11 · M7 Polimento (parte 1)

### Added
- **Projetos com salvamento automático** (RF-G5): o projeto nasce com a primeira mídia e é gravado sozinho a cada mudança. O arquivo guarda só **onde cada mídia está** (caminho/URI) e os ajustes — nada é copiado. Reabrir depois de fechar o programa registra os arquivos de novo pelo caminho; mídia movida ou apagada aparece como "arquivo não encontrado" e continua no projeto. Lista de projetos recentes no Início e na tela inicial do Video Maker; menu do projeto no editor (renomear, novo, abrir, apagar).
- **Faixa de áudio na timeline**: waveform do trecho usado da música com uma marca por batida reconhecida (compassos mais altos, mudanças de seção na altura toda); batidas onde há corte ficam destacadas e cortes fora de batida ganham um entalhe. O divisor entre a prévia e a faixa **ajusta a altura** (arrastar, setas, duplo clique restaura).
- **Ajuste manual do tempo**: tocar numa mídia da faixa a seleciona; arrastar as alças move o corte (imanta nas batidas e no cursor; Alt desliga), arrastar a mídia muda a posição dela no vídeo, e a barra da seleção tem mover ◀ ▶, ±0,1 s, voltar ao automático, recortar, ajustes e remover.
- **Recorte de vídeo** em um modal: vídeo com som, tira de quadros, alças de início/fim, "começar/terminar aqui" e passos de 0,1 s. Duplo toque num vídeo da faixa abre o recorte.
- **Aba Filtros no Video Maker**: os 10 presets da colagem com intensidade + 8 ajustes manuais, aplicados ao vídeo inteiro na prévia e na exportação (passe final no compositor WebGL).
- **Zoom na timeline** (botões, Ctrl + roda) com rolagem horizontal, régua de tempo e cursor que acompanha a reprodução.
- Prévia ampliada (botão no canto da prévia; Esc volta) e navegação por teclado na faixa (setas, Enter, Esc).
- **Desfazer/refazer** (RF-G6): botões na barra do editor e Ctrl+Z / Ctrl+Shift+Z (ou Ctrl+Y). Cobre ajustes do projeto, ordem, mídias removidas ou divididas e o trecho da música; importar mídias e trocar de música não entram no histórico.
- **Dividir no cursor** (botão na barra da mídia ou tecla S): a mídia vira dois trechos do mesmo arquivo, que podem ser movidos, recortados ou removidos separadamente.
- **Por mídia**: filtro (preset + intensidade), movimento (Ken Burns: aproximar, afastar, deslocar) e transição de entrada (corte ou fade) nos ajustes da mídia. **Movimento das fotos** padrão em Ritmo (nenhum, auto, aproximar, afastar).
- **Marcadores manuais na música** (botão da bandeira ou tecla M): aparecem na faixa de áudio, imantam os cortes e a sincronia prefere cortar neles — funcionam também em músicas sem batidas detectadas.
- **Localizar arquivo** para mídias ausentes (mantém posição e ajustes) e **duplicar projeto** (menu do projeto e lista de recentes).

### Changed
- **Celular**: nenhuma ferramenta abre sozinha, a gaveta de ferramentas ficou mais baixa (38% da tela) e a prévia tem altura mínima maior — a prévia passa de ~26% para 34–55% da tela.
- Duração definida à mão (alça, recorte, ±0,1 s ou ajustes da mídia) fica **travada**: a sincronia com as batidas e o "encurtar para caber" não mexem mais nela; os cortes vizinhos continuam buscando as batidas.
- Os controles de filtro são compartilhados entre a colagem e o vídeo (`FilterControls`).

## [0.7.0] — 2026-11-10 · Editor e ritmo

### Added
- **Estilos de sincronia** com a música (ferramenta Ritmo): Dinâmico (acelera nas partes intensas, respira nas calmas), Constante, Compassos e Acentos, com ajuste de flexibilidade.
- **Mapa da música**: energia, compassos e mudanças de seção (refrão, drop, pausa) calculados a partir das batidas e da waveform; aparecem na faixa abaixo das mídias.
- Detecção de BPM/batidas também no modo navegador (detector em TypeScript).
- Barra de espaço toca/pausa de qualquer lugar do editor; duplo clique numa mídia da faixa abre os ajustes dela; botão "voltar ao início".

### Changed
- **Video Maker virou um editor de tela cheia**: prévia sempre visível, faixa das mídias logo abaixo e barra fixa de ferramentas no rodapé (Mídias, Música, Ritmo, Tempo, Áudio, Formato); a ferramenta aberta fica ao lado da prévia no desktop e abaixo da faixa no celular. Exportar é o botão principal no topo.
- No editor a navegação do app encolhe para um trilho de ícones (desktop) ou some (celular, com botão de voltar).
- A sincronia com as batidas escolhe todos os cortes de uma vez (programação dinâmica) em vez de empurrar cada corte para a batida vizinha, e vem ligada por padrão. O ajuste "desvio máximo" deu lugar a "flexibilidade".

## [0.6.0] — 2026-11-09 · M6 Photo Collage

### Added
- **Photo Collage** em cinco passos: Fotos, Layout, Margens, Filtros e Exportar, com prévia ao vivo (WebGL2) ao lado no desktop e acima no celular.
- **Layouts** para qualquer quantidade de fotos: automático (linhas justificadas pelas proporções das fotos, o mínimo de corte), grade, destaque à esquerda/topo/direita/embaixo e combinações de linhas e colunas; proporções 9:16, 16:9, 4:3, 1:1, 4:5 e 3:4.
- **Margem externa, espaço entre fotos e cantos arredondados** (0 por padrão) e cor de fundo; as medidas escalam com a resolução exportada.
- **Ajuste de cada foto**: toque para selecionar, arraste para reposicionar, zoom por pinça, roda do mouse, slider ou teclado (setas, + e −); **trocar fotos** segurando e arrastando ou pelo botão "Trocar"; redefinir ou remover a foto.
- **Filtros** sobre a colagem inteira: 10 presets (Vívido, Quente, Frio, P&B, Noir, Sépia, Vintage, Dramático, Suave) com miniaturas da sua foto e intensidade, mais ajustes de brilho, contraste, saturação, temperatura, vinheta, P&B, sépia e desbotado.
- **Exportar** JPEG (qualidade 60–100%) ou PNG em Padrão (1080 no lado menor), Alta (2160) ou Máxima (4096 no lado maior), gerado num Worker; salvo em **Imagens/SusuEdition** ou onde você escolher.

### Changed
- Biblioteca de mídias aceita o modo "só fotos" (seletor, arrastar e soltar e mensagens).
- Remover uma mídia só libera o arquivo quando nenhuma outra parte do app (vídeo, colagem, música) ainda o usa.

### Fixed
- Nomes de arquivo exportados aceitam `.jpg`/`.png` (antes tudo virava `.mp4`).

### Performance (Windows, app nativo, resolução máxima 3277×4096)
- 14 fotos de 12 MP → JPEG em 0,87 s; 100 fotos → PNG em 2,3 s / JPEG em 2,5 s. Nenhuma tarefa longa na interface (tudo no Worker), heap JS ≤ 10 MB.

## [0.5.0] — 2026-11-09 · M5 Sincronia com as batidas

### Added
- **Sincronizar com as batidas** (aba Tempo): cada corte vai para a batida mais próxima — batidas fortes têm prioridade — sem passar do desvio máximo escolhido (±0,1 a 2 s). Respeita a duração mínima (0,5 s), o que resta de cada vídeo e mantém a duração total.
- Batidas da música e cortes alinhados desenhados na faixa da timeline; contador de cortes alinhados e BPM.
- Vale para a prévia e para a exportação.

### Fixed
- Diferenças de poucos milissegundos entre o vídeo e o trecho da música não geram mais aviso nem fade-out.

### Verified
- Export 1080p de 30 fotos sincronizado a uma faixa de 124 BPM: trocas de cena a 8 ms em média (máx. 21 ms, < 1 quadro) das batidas reais.

## [0.4.0] — 2026-11-09 · M4 Exportação

### Added
- Passo **Exportar**: 720p, 1080p ou 4K a 30/60 fps, resolução final, duração, tamanho máximo estimado e destino.
- Exportação em Web Worker: vídeos decodificados quadro a quadro (Mediabunny/WebCodecs), mesma composição WebGL2 do preview, H.264 High por hardware e áudio AAC 48 kHz estéreo (música + som dos vídeos com fades e ducking).
- Fallback automático: se o aparelho não codifica 4K, exporta em 1080p (e avisa); se não há AAC nativo, usa um encoder AAC em WASM.
- MP4 gravado em streaming num temporário pelo Rust (memória constante) e movido para **Vídeos/SusuEdition** ou para onde você escolher; no Android, o local é escolhido no seletor do sistema.
- Progresso com porcentagem, tempo restante e velocidade; cancelar a qualquer momento; tela mantida ligada (quando suportado).
- Abrir o vídeo ou mostrar na pasta ao terminar; checagem de espaço livre antes de começar.

### Performance (Windows, 1 min, 150 mídias importadas)
- 1080p30: 10 s (~6× tempo real), heap JS máx. 24 MB.
- 4K30 com fotos e vídeos misturados: 21 s (~2,8× tempo real), heap JS máx. 40 MB.

## [0.3.0] — 2026-11-09 · M3 Timeline + Preview

### Added
- Passo **Formato**: proporções 9:16, 16:9, 4:3, 1:1, 4:5, 3:4; enquadramento Inteira/Preencher/Esticar; fundo desfocado ou cor.
- Passo **Tempo**: duração total (trecho da música, personalizada ou soma das mídias), tempo por foto e por vídeo, o que fazer com mídia excedente, corte seco ou fade (0,2–2 s), som dos vídeos, volumes da música/vídeos e ducking; resumo com avisos (mídias de fora, música cortada com fade-out de 3 s).
- **Prévia** ao vivo (WebGL2) com play/pausa, barra de posição e faixa da timeline com miniaturas.
- **Ajustes por mídia** (toque numa mídia): início do vídeo, duração própria, enquadramento, manter som e volume.

### Fixed
- `susu://` agora entrega o arquivo inteiro quando não há cabeçalho Range (fotos acima de 8 MB eram cortadas).

### Performance
- Reprodução de 30 s no Windows: ~99 fps (taxa da tela), 2 tarefas longas (~56 ms) nas trocas de vídeo, heap JS de 7 MB.

## [0.2.0] — 2026-11-08 · M2 Música

### Added
- Passo **Música** no Video Maker: escolher a faixa (MP3, M4A/AAC, WAV, OGG, FLAC ou a trilha de áudio de um MP4/MOV).
- Waveform interativa: arrastar alças de início/fim, mover o trecho, tocar fora para levar a borda até lá, ajuste fino de ±0,1 s, atalhos 15/30/60 s/inteira e navegação por teclado.
- Detecção de BPM e batidas em Rust (Symphonia + spectral flux + programação dinâmica), com cache; as batidas aparecem na waveform e as bordas podem "grudar" nelas.
- Seleção inicial inteligente: pula a introdução em silêncio e termina numa batida.
- Prévia do trecho com cursor de reprodução (streaming por HTTP Range).

### Performance
- Música de 3 min: análise em ~0,25 s (cache frio) e 13 ms (cache quente) no desktop.

### Changed
- CI: jobs Rust ~10× mais rápidos (filtro de caminhos, dependências sem otimização, clippy só no Linux); APK de release só para arm64/armv7.

## [0.1.0] — 2026-11-08 · M1 Mídia & I/O

### Added
- Biblioteca de mídias no Video Maker: importar fotos e vídeos (seletor nativo, Photo Picker no Android, arrastar arquivos para a janela).
- Grade virtualizada com thumbnails, duração dos vídeos e numeração; reordenar arrastando (mouse, toque com pressão longa, teclado); ordenar por data/nome, embaralhar; seleção e remoção.
- Protocolo `susu://` em Rust com HTTP Range (arquivos nunca carregados inteiros no WebView); `content://` no Android via `tauri-plugin-fs`.
- Fotos processadas em Rust em paralelo: dimensões pelo cabeçalho, EXIF (orientação e data), thumbnail com decodificação JPEG reduzida.
- Vídeos processados em Web Workers (Mediabunny + WebCodecs): duração, rotação, áudio, codec, suporte a decodificação, data de criação e thumbnail.
- Cache em disco de thumbnails e metadados — reabrir 150 mídias leva ~60 ms.

### Performance (Windows, build release, 100 fotos + 50 vídeos)
- Cache frio: 150 itens prontos em 3,7 s (primeiro item visível em 80 ms).
- Cache quente: 56 ms.

## [0.0.1] — 2026-11-08

### Added
- Plano, especificações, roadmap e ADRs do projeto.
- Base Tauri v2 + React 19 + Vite + Tailwind v4 + shadcn/ui.
- Tema claro/escuro/sistema e idiomas pt-BR/en.
- Shell responsivo (sidebar no desktop, bottom-nav no mobile) e páginas iniciais.
- Motor de timeline (durações, excesso de mídia, fade-out de 3s) com testes.
- CI (lint, typecheck, testes, clippy) e release por tag (Windows `.exe`/`.msi` + Android `.apk`).
