# RealWave

Descubra música a partir do que você ouve no Spotify. O RealWave reúne recomendações, um mapa de artistas e um histórico de escuta na própria janela do Spotify Desktop.

O download é gratuito. O projeto é independente e usa o [Spicetify](https://spicetify.app/) para integrar a interface ao player. Você precisa de uma conta no Spotify e do aplicativo para computador.

## Baixar o RealWave 0.16.0

| Sistema | Download | Arquivo para abrir |
| --- | --- | --- |
| Mac com chip Intel | [Baixar para Intel](https://github.com/CiprianoAugusto/RealWave/releases/download/v0.16.0/RealWave-Mac-Intel-0.16.0.zip) | `Iniciar RealWave.command` |
| Mac com chip Apple Silicon | [Baixar para Apple Silicon](https://github.com/CiprianoAugusto/RealWave/releases/download/v0.16.0/RealWave-Mac-Apple-Silicon-0.16.0.zip) | `Iniciar RealWave.command` |
| Windows x64 | [Baixar para Windows](https://github.com/CiprianoAugusto/RealWave/releases/download/v0.16.0/RealWave-Windows-x64-0.16.0.zip) | `Iniciar RealWave.cmd` |

No Mac, consulte ** → Sobre Este Mac** para identificar o processador. No Windows, use o instalador direto do Spotify. Esta edição do RealWave não atende à versão da Microsoft Store.

## Primeira instalação

1. [Instale o Spotify Desktop](https://www.spotify.com/download/other/), entre na sua conta e encerre o aplicativo pelo menu **Sair**.
2. Baixe um dos ZIPs acima e extraia a pasta inteira.
3. Abra o arquivo **Iniciar RealWave** da tabela. Mantenha a conexão com a internet durante a instalação.
4. Aguarde o Spotify abrir. A primeira sincronização começa quando o serviço local e a conta estão disponíveis.

O lançador baixa as versões específicas do Node.js e do Spicetify, confere os arquivos com SHA-256 e prepara a interface em uma pasta separada. Ele modifica a pasta de interface do Spotify e guarda a original para restauração. Os lançadores são scripts sem assinatura de distribuidor. No Mac, o Terminal pode precisar de permissão em **Privacidade e Segurança → Gestão de Apps**.

Após reiniciar o computador ou atualizar o Spotify, abra **Iniciar RealWave** de novo. Para alternar entre o RealWave e o Spotify, use **Option + Shift + W** no Mac ou **Alt + Shift + W** no Windows.

## Como explorar sua biblioteca

- **Descobrir** combina artistas seguidos, escutas e estilos. Ajuste o peso de até cinco subgêneros e escolha artistas de referência para orientar as sugestões.
- **Mapa da música** mostra relações entre artistas e gêneros. Selecione um artista para explorar conexões e discografias.
- **Para ouvir** organiza faixas, álbuns e discografias com metas semanais e acompanhamento de progresso.
- **Histórico** registra escutas e indicações. As sugestões podem mudar conforme você ouve e ajusta suas preferências.

## Compatibilidade

O RealWave depende de APIs internas do Spotify. Atualizações podem afetar recursos como pesquisa, filas e equalização.

| Spotify | O que foi verificado |
| --- | --- |
| 1.2.66.447 no Mac Intel com macOS 11 | Instalação, segunda abertura do lançador e restauração em cópia isolada com Spicetify 2.40.11. |
| 1.3.9 | Limite de compatibilidade declarado pelo [Spicetify 2.46.7](https://github.com/spicetify/cli/releases/tag/v2.46.7) para macOS e Windows. |
| 1.3.14.3042 | Montagem da interface com arquivos de Mac Intel, Apple Silicon e Windows x64. Falta validar a reprodução no aplicativo nativo em cada sistema. |

Confira os [requisitos atuais do Spotify](https://support.spotify.com/us/article/supported-devices-for-spotify/). Para consultar o histórico de versões, há arquivos de terceiros no Uptodown para [Mac](https://spotify.br.uptodown.com/mac/versions) e [Windows](https://spotify.br.uptodown.com/windows/versions). Prefira a versão oficial atual se estiver funcionando. Versões antigas podem deixar de receber correções de segurança.

## Dados e privacidade

A biblioteca, as preferências, as imagens e o histórico ficam no computador, com cache no IndexedDB do Spotify. O serviço RealWave Data atende em `127.0.0.1`. A pasta de dados fica em:

- macOS — `~/Library/Application Support/RealWave/Data`
- Windows — `%LOCALAPPDATA%\RealWave\Data`

Para enriquecer a biblioteca, o RealWave consulta serviços como MusicBrainz, ListenBrainz e TheAudioDB usando nomes e identificadores musicais. A curadoria com ChatGPT é opcional. Ao ativá-la, informações musicais e preferências relevantes são enviadas para gerar as sugestões.

Compartilhe os ZIPs da [página de lançamentos](https://github.com/CiprianoAugusto/RealWave/releases). Mantenha privados a pasta de dados, os arquivos da instalação e as exportações da sua biblioteca.

## Restaurar a interface original

Feche o Spotify. Na pasta extraída, execute o comando do seu sistema.

**macOS — Terminal**

```sh
"./Iniciar RealWave.command" --restore
```

**Windows — Prompt de Comando**

```bat
"Iniciar RealWave.cmd" --restore
```

A restauração requer a cópia da mesma versão do Spotify guardada pelo instalador. Os dados do RealWave são preservados.

## Desenvolvimento

Use Node.js 22.24.0. Para gerar os três pacotes, use também Python 3 e zsh em um Mac. O projeto utiliza módulos nativos do Node.js, incluindo SQLite.

```sh
npm test
npm run build
npm run dist
```

Os testes usam um banco em memória e um player simulado. O comando de build valida a interface em memória. O empacotador gera os três ZIPs em `dist/` com a conexão local vazia e sem dados de escuta.

Encontrou um problema? [Abra uma issue](https://github.com/CiprianoAugusto/RealWave/issues/new) com o sistema, a arquitetura, a versão do Spotify e os passos para reproduzir. Remova dados pessoais e credenciais de qualquer captura de tela.
