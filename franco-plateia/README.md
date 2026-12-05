# Plateia 🎬

Um front-end único, moderno e em português para **Sonarr**, **Radarr** e **Bazarr**, feito para rodar no **umbrelOS**.

- 🔎 Busca unificada de séries e filmes, com adição em um clique
- 📺 Controle por temporada e por episódio do que deve ser monitorado
- 🎯 Busca interativa para escolher a fonte (indexador, qualidade, tamanho, seeders, motivos de rejeição)
- ⚡ Busca automática por série, temporada, episódio ou filme
- 📥 Fila de downloads com progresso ao vivo e histórico
- 💬 Legendas pelo Bazarr: o que já tem, o que falta, busca automática ou manual por provedor
- 👥 Vários usuários: cada pessoa vê só o que adicionou, e o administrador vê tudo
- 🔐 Login próprio. As chaves de API ficam só no servidor e nunca vão para o navegador
- 📱 Responsivo, funciona bem no celular (e pode ser instalado como app)

## Estrutura do repositório

```
umbrel-app-store.yml          → identifica a loja comunitária (id + nome)
homelab-plateia/              → o app como o Umbrel enxerga
  ├─ umbrel-app.yml
  ├─ docker-compose.yml
  └─ data/.gitkeep
app/                          → código-fonte (Node.js + front-end sem build)
  ├─ Dockerfile
  ├─ server/index.js
  └─ public/…
.github/workflows/docker-publish.yml → gera e publica a imagem no GHCR
```

O umbrelOS só lê as pastas que têm um `umbrel-app.yml`, então a pasta `app/` não atrapalha a loja.

## Nenhum dado sensível no repositório

Não existe senha, chave de API nem endereço pessoal em nenhum arquivo. Na **primeira abertura**, o app mostra um assistente onde você:

1. cria seu usuário e senha (a senha é guardada com hash *scrypt*);
2. informa endereço e chave de API do Sonarr, do Radarr e do Bazarr (todos opcionais).

Tudo isso fica em `~/umbrel/app-data/homelab-plateia/data/config.json` no seu servidor, com permissão `600`. O workflow do GitHub usa o `GITHUB_TOKEN` automático e não precisa de nenhum segredo configurado.

## Publicando na sua loja

### 1. Ajuste os nomes

Troque `SEU-USUARIO` (em **minúsculas**) e `SEU-REPOSITORIO` em:

- `homelab-plateia/docker-compose.yml` → linha `image: ghcr.io/SEU-USUARIO/plateia:1.1.0`
- `homelab-plateia/umbrel-app.yml` → `icon`, `developer`, `website`, `repo`, `support`, `submitter`, `submission`

> **Quer outro id de loja?** O id do app precisa começar com o id da loja. Se trocar `homelab` por, por exemplo, `joao`, mude também:
> `umbrel-app-store.yml` (`id: "joao"`), o nome da pasta (`joao-plateia`), o `id:` no `umbrel-app.yml` (`joao-plateia`) e o `APP_HOST` no `docker-compose.yml` (`joao-plateia_web_1`).

### 2. Envie para o GitHub e gere a imagem

```bash
git init && git add . && git commit -m "Plateia 1.1.0"
git branch -M main
git remote add origin https://github.com/SEU-USUARIO/SEU-REPOSITORIO.git
git push -u origin main
git tag v1.1.0 && git push origin v1.1.0   # gera a tag 1.1.0 da imagem
```

Acompanhe em **Actions**. O build gera a imagem para `amd64` e `arm64`.

### 3. Deixe a imagem pública (só uma vez)

No GitHub: seu perfil → **Packages** → `plateia` → **Package settings** → **Change visibility** → **Public**.
Sem isso o Umbrel não consegue baixar a imagem.

### 4. Adicione a loja no Umbrel

No Umbrel: **App Store** → menu **⋯** (canto superior direito) → **Community App Stores** → cole a URL do repositório → **Add**.
Abra a loja e instale o **Plateia**.

### 5. Primeiro acesso

Os endereços internos já vêm preenchidos:

| Serviço | Endereço                       | Onde achar a chave de API              |
|---------|--------------------------------|----------------------------------------|
| Sonarr  | `http://sonarr_server_1:8989`  | Sonarr → Settings → General → API Key  |
| Radarr  | `http://radarr_server_1:7878`  | Radarr → Settings → General → API Key  |
| Bazarr  | `http://bazarr_server_1:6767`  | Bazarr → Settings → General → API Key  |

Use **Testar conexão** antes de concluir. Dá para mudar tudo depois em **Ajustes**.

## Usuários e permissões

O primeiro usuário, criado no assistente, é o **administrador**. Em **Ajustes → Usuários** ele cria as outras contas.

Como o Sonarr e o Radarr não têm usuários, o Plateia usa **tags**: cada conta ganha uma tag própria (ex.: `plateia-joao`), aplicada a tudo que essa pessoa adiciona. Isso aparece também no Sonarr/Radarr.

| | Administrador | Usuário |
|---|---|---|
| Biblioteca, calendário, fila e histórico | tudo | só os itens com a tag dele |
| Adicionar série/filme | ✅ | ✅ (se já existir no servidor, só entra na lista dele) |
| Monitorar, buscar, escolher fonte, legendas | ✅ | ✅ nos itens dele |
| Remover | apaga do Sonarr/Radarr (com opção de apagar arquivos) | só tira da lista dele, nunca apaga arquivos |
| Conexões, usuários e acesso por item | ✅ | ❌ |

As regras são aplicadas **no servidor**: chamar a API diretamente também não mostra nem altera o que é de outra pessoa.

Para dar a alguém algo que **já estava** na biblioteca, abra a série ou o filme como administrador e use **Acesso → Gerenciar**. Outra opção é colocar a tag do usuário direto no Sonarr/Radarr.

> Um item compartilhado (na lista de duas pessoas) é o mesmo item no Sonarr/Radarr. Se uma delas desmarcar o monitoramento ou trocar o perfil de qualidade, isso vale para as duas.

## Atualizando

1. Faça as mudanças em `app/`.
2. Crie uma nova tag: `git tag v1.1.1 && git push origin v1.1.1`.
3. Atualize `image: …:1.1.1` no `docker-compose.yml` e `version: "1.1.1"` (e `releaseNotes`) no `umbrel-app.yml`.
4. Faça push. O Umbrel vai oferecer a atualização.

## Perguntas comuns

**Por que não pede o login do Umbrel?** O Plateia tem login próprio, então o `docker-compose.yml` usa `PROXY_AUTH_ADD: "false"`. Se quiser as duas camadas, troque para `"true"`.

**Um usuário esqueceu a senha.** O administrador redefine em Ajustes → Usuários → editar.

**O administrador esqueceu a senha.** Pelo SSH, apague `~/umbrel/app-data/homelab-plateia/data/config.json` e reinicie o app. O assistente volta (você vai precisar recolocar as chaves).

**"O endereço redirecionou para uma página de login".** Você usou o endereço externo (`umbrel.local:8989`). Use o endereço interno do container, como na tabela acima.

**O Bazarr diz que não conhece o item.** O Bazarr sincroniza com o Sonarr/Radarr de tempos em tempos. Espere alguns minutos depois do download terminar.

## Desenvolvimento local

```bash
cd app
npm install
DATA_DIR=./data npm start   # http://localhost:3000
```

Também é possível configurar tudo por variáveis de ambiente, que ficam fora do repositório (`SONARR_URL`, `SONARR_API_KEY`, `RADARR_URL`, `RADARR_API_KEY`, `BAZARR_URL`, `BAZARR_API_KEY`, `ADMIN_USER`, `ADMIN_PASSWORD`).

## Licença

MIT
