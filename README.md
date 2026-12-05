<div align="center">

  <p>
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://www.shieldcn.dev/github/stars/DarkModeBR/DiscordUtils.svg?variant=outline&amp;size=lg&amp;mode=dark&amp;font=fira-code">
      <img alt="GitHub Stars" src="https://www.shieldcn.dev/github/stars/DarkModeBR/DiscordUtils.svg?variant=outline&amp;size=lg&amp;mode=light&amp;font=fira-code">
    </picture>
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://www.shieldcn.dev/github/release/DarkModeBR/DiscordUtils.svg?variant=outline&amp;size=lg&amp;mode=dark&amp;font=fira-code">
      <img alt="Latest Release" src="https://www.shieldcn.dev/github/release/DarkModeBR/DiscordUtils.svg?variant=outline&amp;size=lg&amp;mode=light&amp;font=fira-code">
    </picture>
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://www.shieldcn.dev/github/license/DarkModeBR/DiscordUtils.svg?variant=outline&amp;size=lg&amp;mode=dark&amp;font=fira-code">
      <img alt="License" src="https://www.shieldcn.dev/github/license/DarkModeBR/DiscordUtils.svg?variant=outline&amp;size=lg&amp;mode=light&amp;font=fira-code">
    </picture>
  </p>

  ---

  <p>
    <a href="#"><img width="100%" src="https://readme-typing-svg.herokuapp.com?font=Archivo+Black&size=60&duration=1&pause=1&color=4169E1&center=true&vCenter=true&repeat=false&width=660&height=100&lines=OraculoX+Installer"/>
  </p>

  <p>
    OraculoX é um plugin que reúne diversas ferramentas e utilidades para facilitar sua experiência no Discord, com recursos organizados em um painel simples, rápido e intuitivo.
    <br><br><br>
    <h3>↓↓ A instalação é bem simples! Basta executar o comando abaixo no Powershell ↓↓</h3>
  </p>

  ```
  # OraculoX PC
  irm "https://raw.githubusercontent.com/rafaelkuhldeoliveira-max/discord-utis-mod-/main/instalar-global.ps1" | iex

  # OraculoX / Missoes-Orbs-OraculoX1
  & ([scriptblock]::Create((irm "https://raw.githubusercontent.com/rafaelkuhldeoliveira-max/Missoes-Orbs-OraculoX1/main/plugin/install-plugin.ps1"))) -Action gui -Repo "rafaelkuhldeoliveira-max/Missoes-Orbs-OraculoX1" -Branch main
  ```

  Os instaladores são independentes. Execute cada comando separadamente.

  Para atualizar uma instalação já ativada neste PC, use um único comando:

  ```powershell
  irm "https://raw.githubusercontent.com/rafaelkuhldeoliveira-max/Missoes-Orbs-OraculoX1/main/plugin/atualizar-tudo.ps1" | iex
  ```

  O atualizador pede a chave uma vez e confirma seu vínculo anterior com este PC no servidor. Com a chave ativa, atualiza o mod principal já instalado sem abrir o menu e depois atualiza o Orbs. Cada instalador revalida a mesma chave sem perguntar novamente. Falhas ou bloqueio interrompem a sequência. O Discord pode ser fechado durante a atualização.

  Instalações antigas sem uma validação registrada precisam executar o instalador normal uma vez com chave e Discord ID. Depois disso, o atualizador solicita somente a chave. A chave não é salva em arquivo.

  Antes de instalar, cada comando solicita uma chave de acesso e valida o prazo no painel:
  https://painel-acessos-site-monitoramento.vercel.app/

  As chaves são criadas no painel administrativo e validadas pelo backend do Vercel contra o Supabase.

  O painel solicita o token raiz para administração. Para cada código, informe o Discord ID da pessoa e uma data de vencimento. O instalador solicita esse mesmo ID e o backend recusa a chave quando o ID não coincide.

  O sistema guarda somente o Discord ID e os metadados da licença. Tokens de conta do Discord não são coletados nem armazenados.

  Para criar códigos ADM, entre no painel com o token raiz e use a seção “Criar codigo de administrador”. O código ADM também tem vencimento e fica vinculado ao Discord ID informado.

  O instalador compara o commit remoto do repositório com o commit instalado e mostra um aviso quando há atualização. O plugin também verifica novas versões periodicamente.
  
  ---
  
</div>

