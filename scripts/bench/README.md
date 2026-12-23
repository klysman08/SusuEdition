# Benchmarks

Medem o import de mídias no **app nativo** (WebView2 controlado via Chrome DevTools Protocol).

1. Gere as mídias de teste (fora do repositório):
   ```bash
   python scripts/bench/gen-media.py ../susu-bench-media
   ```
2. Compile o app com os ganchos de depuração (`window.__susu`):
   ```bash
   VITE_SUSU_DEBUG=1 pnpm tauri build --no-bundle
   ```
3. Abra o app com a porta de depuração do WebView2 (PowerShell):
   ```powershell
   $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=9333"
   ./src-tauri/target/release/susuedition.exe
   ```
4. Rode o benchmark (cache frio: apague antes `%LOCALAPPDATA%\com.klysman.susuedition\media`):
   ```bash
   node scripts/bench/import-bench.mjs 9333 ../susu-bench-media . cold
   ```

Saída: tempo total, primeiro item visível, primeira miniatura, status por item, heap JS e um screenshot (`<label>.png`).

| Data | Máquina | Cenário | Frio | Quente |
| --- | --- | --- | --- | --- |
| 2026-11-08 | Windows 11, desktop | 100 fotos + 50 vídeos (479 MB) | 3,7 s | 56 ms |

## Música

```bash
node scripts/bench/music-bench.mjs 9333 caminho/para/musica.mp3 musica.png
```

| Data | Máquina | Arquivo | Frio | Quente | Resultado |
| --- | --- | --- | --- | --- | --- |
| 2026-11-08 | Windows 11, desktop | MP3 sintético 3 min, 124 BPM | 243 ms | 13 ms | 123,6 BPM, 362 batidas |

## Reprodução do preview

Com mídias e música já carregadas no Video Maker (aba Formato ou Tempo):

```bash
node scripts/bench/playback-bench.mjs 9333
```

| Data | Máquina | Cenário | fps | Pior quadro | Tarefas longas | Heap JS |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-11-09 | Windows 11, desktop (tela 100 Hz) | 12 fotos + 3 vídeos, fundo desfocado | 99 | 65 ms | 2 (máx. 56 ms) | 7 MB |

## Exportação

Importa todas as mídias da pasta + a música, liga fade e som dos vídeos, e exporta pela UI:

```bash
node scripts/bench/export-bench.mjs 9333 ../susu-bench-media musica.mp3 1080p 30 export.png
```

Com `IMPORT=0` reaproveita o projeto já aberto (só troca a qualidade e exporta).

| Data | Máquina | Cenário | Tempo | Arquivo | Heap JS máx. |
| --- | --- | --- | --- | --- | --- |
| 2026-11-09 | Windows 11, desktop | 1 min, 1080p30, só fotos | 10 s | 29 MB | 24 MB |
| 2026-11-09 | Windows 11, desktop | 1 min, 4K30, fotos + vídeos | 21 s | 191 MB | 40 MB |

## Colagem

Importa as fotos da pasta na Photo Collage e exporta pela UI (rótulos em pt-BR; o script ajusta o idioma):

```bash
node scripts/bench/collage-bench.mjs 9333 ../susu-bench-media max jpeg colagem.png
```

| Data | Máquina | Cenário | Saída | Tempo | Tarefas longas | Heap JS |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-11-09 | Windows 11, desktop | 14 fotos (12 MP, 2 com EXIF girado), layout auto | JPEG 3277×4096 | 0,87 s | 0 | 8 MB |
| 2026-11-09 | Windows 11, desktop | 100 fotos (60 × 12 MP) | PNG 3277×4096 | 2,3 s | 0 | 10 MB |
| 2026-11-09 | Windows 11, desktop | 100 fotos (60 × 12 MP) | JPEG 3277×4096 | 2,5 s | 0 | 10 MB |

## Android com centenas de mídias

Mede no aparelho, por adb, um projeto de 210 mídias (170 fotos, algumas de 50 MP, e 40 vídeos) com música de 4 min.

1. Gere as mídias e copie para o aparelho:
   ```bash
   python scripts/bench/gen-phone-media.py ../susu-phone-media
   adb push ../susu-phone-media /data/local/tmp/susu-bench
   ```
2. Instale um APK de depuração com os ganchos (`VITE_SUSU_DEBUG=1 pnpm tauri android build --debug --apk --target aarch64`), abra o app e o projeto.

   Para não mexer no app instalado nem nos projetos dele, compile com `SUSU_ANDROID_SUFFIX=.teste`: instala uma cópia ao lado (`com.klysman.susuedition.teste`), com dados próprios. Nas medições, acrescente `--pkg=com.klysman.susuedition.teste`.

3. Rode as etapas desejadas (`import`, `play`, `scroll`, `edit`, `export`):
   ```bash
   node scripts/bench/android-bench.mjs play scroll edit --serial=<aparelho> --seconds=8
   ```

Pixel 10 Pro XL, 210 mídias, 2026-12-23:

| Etapa | Antes | Depois |
| --- | --- | --- |
| Rolar a timeline | 62 fps, p95 63 ms, 25 tarefas longas (1547 ms) | 94 fps, p95 22 ms, nenhuma |
| Reproduzir | 118 fps, p95 12 ms, 2 tarefas longas | 115 fps, p95 9 ms, 4 tarefas longas (319 ms) |
| Editar (recalcular tudo) | não medido | mediana 18 ms, pior 72 ms |
| Clipes no DOM | 210 | 10 |

## Batidas e cortes

Sintetiza 13 músicas com batidas, compassos e seções conhecidos (house, pop, rock, trap, funk, reggaeton, balada, drum and bass, baião, violão, andamento que oscila, slow jam e valsa), roda a análise do app e, com `--cuts`, mede onde os cortes caem:

```bash
python scripts/bench/beat-eval.py ../susu-beats --formats wav,mp3,m4a --cuts
python scripts/bench/beat-eval.py ../susu-beats-2 --seed 1 --cuts   # outra versão de cada música
```

Precisa de `ffmpeg` e `numpy`. "Forte" = tempos 1 e 3; ao acaso, metade dos cortes em batidas cairia neles.

| 2026-12-23, 13 músicas | Antes | Depois |
| --- | --- | --- |
| Acerto das batidas (F, ±50 ms) | 0,864 | 0,998 |
| Dinâmico, 2 s por foto: cortes em batida forte | 20% | 96% |
| Constante, 2 s por foto: cortes em batida forte | 26% | 99% |
| Compassos, 2 s por foto: cortes em batida forte | 24% | 100% |
| Dinâmico: mudanças de seção com corte | 14% | 97% |
| Dinâmico: durações de 1, 2, 4 ou 8 batidas | 62% | 97% |
| 150 fotos em 80 s: cortes na batida ou meia batida | 80% | 99% |

Em 39 variações que não foram usadas para ajustar o detector, o acerto das batidas foi de 0,99 ou mais em todas; uma balada saiu com o andamento em dobro. São músicas sintéticas: gravações reais tendem a ser mais difíceis.
