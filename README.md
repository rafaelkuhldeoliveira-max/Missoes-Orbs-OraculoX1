# Oraculo X — Missões e Orbs

Plugin de personalização para o Discord com painel de Missões e Orbs. Este repositório contém o código do plugin e scripts de instalação para Windows.

## Estrutura

| Caminho | Conteúdo |
| --- | --- |
| `plugin/inject.js` | Entrada de integração. |
| `plugin/renderer.js` | Interface e recursos do plugin. |
| `plugin/install-plugin.ps1` | Instalador. |
| `plugin/atualizar-tudo.ps1` | Atualizador. |
| `.github/workflows/secret-scan.yml` | Verificação de segredos. |

## Instalação

Leia [`plugin/install-plugin.ps1`](plugin/install-plugin.ps1) antes de executá-lo. A instalação solicita chave de acesso e Discord ID vinculados ao painel administrativo. O atualizador verifica o vínculo existente e interrompe a sequência se a validação falhar. A chave não é salva em arquivo segundo o fluxo documentado anteriormente.

O instalador deste repositório e o instalador do [Oraculo X para Windows](https://github.com/rafaelkuhldeoliveira-max/discord-utis-mod-) são componentes independentes. Execute apenas o fluxo correspondente ao componente que deseja instalar.

## Versões e créditos

Não há diretórios de versão ou manifesto de release na árvore atual deste repositório. Consulte o histórico de commits e os lançamentos do GitHub para identificar uma revisão específica. Partes do projeto derivam de [DarkModeBR/DiscordUtils](https://github.com/DarkModeBR/DiscordUtils), sob a licença MIT preservada em [`LICENSE`](LICENSE). O nome do produto é Oraculo X.
