# Guia Operacional do cutuCÃO

Este documento descreve todas as premissas, convenções e configurações que o cutuCÃO espera encontrar para funcionar corretamente. Leia antes de configurar uma nova instância ou contribuir com o projeto.

Para colocar o bot no ar do zero em um servidor, consulte o [guia de deploy no Oracle Cloud Free Tier](deploy-oracle-cloud.md), que cobre a instalação completa com systemd.

---

## 1. Premissas do servidor Discord

O cutuCÃO não é um bot genérico — ele foi projetado para um contexto específico: acompanhamento de orientandos em grupos de pesquisa acadêmica. Para funcionar, ele depende de uma estrutura de servidor Discord que siga convenções de nomenclatura e organização.

### 1.1. Categorias monitoradas

Por padrão, o bot monitora uma categoria chamada **"Orientações"** (com acento). A lista de categorias é configurável via `config.json` (campo `categorias`) — é possível usar um nome diferente ou múltiplas categorias simultaneamente (veja a seção 4).

O log de inicialização mostra quais categorias foram detectadas e quantos canais foram encontrados:

```
🐕 Categorias ["Orientações"] detectadas com 16 canal(is) de orientação.
```

Se nenhum canal for encontrado, as causas mais comuns são: nome da categoria diferente do configurado em `config.json`, canais sem prefixo válido, ou falta de permissão de Ver Canal.

### 1.2. Convenção de nomenclatura dos canais

Dentro da categoria "Orientações", o bot monitora **apenas** canais cujo nome segue o padrão:

```
<nível>-<nome-do-aluno>
```

Onde `<nível>` é um dos prefixos configurados. Os prefixos padrão são:

| Prefixo | Label nos relatórios | Exemplo                 |
| ------- | -------------------- | ----------------------- |
| `phd-`  | Doutorado            | `#phd-jack-bauer`       |
| `msc-`  | Mestrado             | `#msc-natasha-romanoff` |
| `bsc-`  | Graduação (TCC)      | `#bsc-harry-potter`     |

Os prefixos (e os labels que aparecem nos relatórios) são configuráveis via `config.json` (campo `prefixos`). Veja a seção 4 para exemplos.

**Regras do nome:**

- Tudo em minúsculas (requisito do Discord)
- Palavras separadas por hífen (requisito do Discord)
- O prefixo determina o nível exibido nos relatórios
- Canais sem esses prefixos na categoria são ignorados silenciosamente

**Exemplos válidos:**

```
#phd-jack-bauer         ✅
#msc-natasha-romanoff   ✅
#bsc-harry-potter       ✅
```

**Exemplos inválidos (ignorados pelo bot):**

```
#mestrado-natasha           ❌ (prefixo errado)
#msc_natasha_romanoff      ❌ (underscore em vez de hífen — Discord não permite de qualquer forma)
#orientacao-geral         ❌ (sem prefixo de nível)
```

### 1.3. Canal de boas-vindas

O bot busca **por nome** um canal chamado exatamente **`boas-vindas-e-regras`** para enviar mensagens de boas-vindas a novos membros. Se o canal não existir, a funcionalidade de boas-vindas é desativada silenciosamente (sem erro).

### 1.4. Permissões do bot

O cargo do cutuCÃO precisa ter as seguintes permissões **na categoria "Orientações"**:

| Permissão                                         | Motivo                                   |
| ------------------------------------------------- | ---------------------------------------- |
| Ver Canal (View Channel)                          | Listar e acessar os canais de orientação |
| Enviar Mensagens (Send Messages)                  | Postar lembretes e cobranças             |
| Ler Histórico de Mensagens (Read Message History) | Verificar se houve check-in              |

Essas permissões devem ser configuradas **na categoria** (não em cada canal individual), para que novos canais herdem automaticamente.

O bot **não precisa e não deve ter** permissão de Administrator, Manage Channels, Manage Roles, Ban Members, ou Kick Members.

### 1.5. Canais privados

Os canais de orientação são tipicamente configurados como **privados** (apenas o aluno, o orientador e o bot têm acesso). Isso é uma decisão do administrador do servidor, não um requisito do bot. O bot funciona igualmente em canais públicos ou privados, desde que tenha as permissões da seção 1.4.

---

## 2. Como o bot detecta canais

Na inicialização e durante a execução, o bot usa a seguinte lógica:

```
1. Buscar todas as categorias do servidor
2. Encontrar a categoria cujo nome é "Orientações" (case-sensitive)
3. Listar os canais de texto dentro dessa categoria
4. Filtrar apenas os que começam com "phd-", "msc-" ou "bsc-"
5. Extrair o nível (phd/msc/bsc) e o nome do aluno do nome do canal
```

**Detecção automática de novos canais:** Quando um novo canal é criado na categoria "Orientações" com um prefixo válido, o bot detecta automaticamente via o evento `channelCreate` do Discord — sem necessidade de reiniciar ou reconfigurar.

**Nome do aluno nos relatórios:** O bot converte o nome do canal em nome legível:

- `msc-natasha-romanoff` → "Natasha Romanoff (msc)"
- `phd-harry-potter` → "Harry Potter (phd)"

A conversão capitaliza cada palavra e remove o prefixo de nível.

---

## 3. Como o check-in funciona

### 3.1. O que conta como check-in

**Qualquer mensagem** enviada pelo aluno (não pelo bot ou outro bot) no seu canal de orientação durante a semana é registrada como check-in. O bot não exige formato específico — a detecção é por atividade, não por conteúdo.

- A semana vai de segunda-feira 00:00 a domingo 23:59 (fuso `America/Recife`).
- Apenas a **primeira mensagem** da semana é registrada. Mensagens subsequentes não geram registros duplicados.
- Mensagens de bots são ignoradas.
- Mensagens fora dos canais monitorados são ignoradas.

### 3.2. Ciclo semanal

| Dia               | Horário | Ação                                                          |
| ----------------- | ------- | ------------------------------------------------------------- |
| Segunda           | 09:00   | Bot envia **lembrete** com template de check-in em cada canal |
| Segunda a domingo | —       | Bot **detecta** mensagens dos alunos como check-in            |
| Quarta            | 09:00   | Bot envia **cobrança gentil** nos canais sem check-in         |
| Sexta             | 18:00   | Bot envia **resumo semanal** por DM ao orientador             |

Os horários são configuráveis via `config.json` (campo `horarios`). Veja a seção 4 para detalhes e exemplos.

### 3.3. Escalação por inatividade

O bot rastreia semanas consecutivas sem check-in:

| Semanas sem check-in | Ação do bot                       |
| -------------------- | --------------------------------- |
| 1 semana             | Cobrança gentil no canal (quarta) |
| 2+ semanas           | Notificação por DM ao orientador  |
| 3+ semanas           | Marcado com ⚠️ no resumo semanal  |

O bot nunca pune ou restringe o aluno — ele apenas torna a inatividade visível.

### 3.4. Recesso

O comando `/recesso` (só para o orientador) pausa a cobrança de check-ins por um período:

| Comando | O que faz |
| ------- | --------- |
| `/recesso iniciar inicio:21/12/2026 fim:03/01/2027` | Inicia ou agenda um recesso. As duas datas fazem parte do recesso; o limite é de 180 dias. |
| `/recesso status` | Mostra o recesso atual e os agendados, com seus números. |
| `/recesso encerrar` | Encerra hoje o recesso em andamento. |
| `/recesso cancelar` | Cancela um recesso que ainda não começou. Se houver mais de um, informe o `id`. |

**Avisos:** todos os canais de orientação recebem uma mensagem no primeiro dia e outra no dia seguinte ao fim, a partir das 08:00. Ao iniciar um recesso que começa hoje, ou ao encerrar antes do prazo, os avisos saem na hora. São até 20 mensagens por ciclo de 10 minutos; os canais restantes ficam para o ciclo seguinte. Se o bot estiver fora do ar, o aviso sai quando ele voltar (o de fim, em até 7 dias). Só recebe o aviso de fim quem recebeu o de início.

**Semanas parciais:** lembrete, cobrança e resumo ficam suspensos em toda semana que tenha algum dia de recesso. Se o recesso termina numa quinta, a cobrança volta na segunda seguinte. Se começa numa quarta, o lembrete da segunda anterior sai normalmente.

**Contagem de inatividade:** semanas de recesso não contam como falta e também não zeram a contagem. Quem estava há 2 semanas sem check-in continua com 2 na volta. Um check-in espontâneo durante o recesso é registrado e zera a contagem.

**Consultas:** `/status` e `/resumo` indicam as semanas de recesso, que ficam fora da taxa de adesão do `/exportar`.

---

## 4. config.json — configuração por arquivo

O arquivo `config.json` na raiz do projeto complementa as variáveis de ambiente, permitindo customizar o comportamento do bot **sem alterar código**. Diferente do `.env`, o `config.json` é versionado no Git: cada instância mantém seu próprio arquivo com os valores corretos para o servidor.

Se o arquivo não existir, o bot inicia com valores padrão (retrocompatibilidade total).

### 4.1. Estrutura do config.json

```json
{
  "categorias": ["Orientações"],
  "prefixos": {
    "phd": "Doutorado",
    "msc": "Mestrado",
    "bsc": "Graduação"
  },
  "canal_boas_vindas": "boas-vindas-e-regras",
  "horarios": {
    "lembrete": "0 9 * * 1",
    "cobranca": "0 9 * * 3",
    "resumo": "0 18 * * 5"
  },
  "escalacao": {
    "semanas_para_cobranca_dm": 2,
    "semanas_para_alerta": 3
  },
  "visualizacao": {
    "semanas_historico_padrao": 4,
    "meses_resumo_padrao": 6
  }
}
```

### 4.2. Descrição dos campos

| Campo | Padrão | Descrição |
| ----- | ------ | --------- |
| `categorias` | `["Orientações"]` | Lista de categorias Discord a monitorar. Pode ter múltiplas. |
| `prefixos` | `{phd, msc, bsc}` | Prefixo de canal → label nos relatórios. A chave é usada no nome do canal; o valor aparece nos relatórios. |
| `canal_boas_vindas` | `boas-vindas-e-regras` | Nome do canal (sem `#`) para mensagens de boas-vindas. |
| `horarios.lembrete` | `0 9 * * 1` | Cron: segunda 09:00 |
| `horarios.cobranca` | `0 9 * * 3` | Cron: quarta 09:00 |
| `horarios.resumo` | `0 18 * * 5` | Cron: sexta 18:00 |
| `escalacao.semanas_para_cobranca_dm` | `2` | Semanas de inatividade para enviar DM ao orientador |
| `escalacao.semanas_para_alerta` | `3` | Semanas de inatividade para exibir ⚠️ no resumo |
| `visualizacao.semanas_historico_padrao` | `4` | Semanas exibidas pelo `/resumo #canal` |
| `visualizacao.meses_resumo_padrao` | `6` | Reservado para filtro de visualização no dashboard futuro |

### 4.3. Exemplos de customização

**Uma categoria por nível (ex: servidor organizado por programa):**

Alguns grupos preferem criar uma categoria separada para cada nível em vez de uma única categoria "Orientações". Com o `config.json`, isso funciona sem alterar nenhuma linha de código:

```json
{
  "categorias": ["PhD", "MSc", "TCC"]
}
```

Com essa configuração, o bot monitora canais com prefixo `phd-`/`msc-`/`bsc-` em **qualquer uma** das três categorias. A estrutura do servidor fica assim:

```
📁 PhD
   🔒 #phd-jack-bauer
   🔒 #phd-natasha-romanoff

📁 MSc
   🔒 #msc-harry-potter
   🔒 #msc-hermione-granger

📁 TCC
   🔒 #bsc-ron-weasley
```

Isso permite que cada grupo organize o servidor como faz mais sentido para sua dinâmica — por nível, por linha de pesquisa, por semestre — sem depender de uma estrutura rígida de nomenclatura de categorias.

**Múltiplas categorias misturando contextos (ex: Orientações + colaboradores externos):**
```json
{
  "categorias": ["Orientações", "Colaboradores externos"]
}
```

**Prefixos customizados com labels em português:**
```json
{
  "prefixos": {
    "phd": "Doutorado",
    "msc": "Mestrado",
    "bsc": "Iniciação Científica"
  }
}
```

**Horário de lembrete às 8h em vez de 9h:**
```json
{
  "horarios": {
    "lembrete": "0 8 * * 1"
  }
}
```

### 4.4. Validação

Se uma **cron expression** for inválida, o bot se recusa a iniciar e mostra mensagem de erro indicando qual campo está incorreto. Campos ausentes no `config.json` usam os valores padrão automaticamente.

Use `config.example.json` na raiz do repositório como referência documentada de todos os campos.

---

## 5. Variáveis de ambiente

| Variável        | Obrigatória | Descrição                                                              | Exemplo              |
| --------------- | ----------- | ---------------------------------------------------------------------- | -------------------- |
| `DISCORD_TOKEN` | Sim         | Token do bot (Discord Developer Portal → Bot → Reset Token)            | `MTQ5NjQ2...`        |
| `GUILD_ID`      | Sim         | ID do servidor Discord (botão direito no nome do servidor → Copiar ID) | `123456789012345678` |
| `ORIENTADOR_ID` | Sim         | ID do usuário que recebe resumos e acessa comandos restritos           | `987654321098765432` |
| `DATABASE_PATH` | Sim         | Caminho do arquivo SQLite                                              | `./data/cutucao.db`  |
| `TZ`            | Sim         | Fuso horário para os agendamentos (formato IANA)                       | `America/Recife`     |

**Como obter IDs:** Ative o Modo de Desenvolvedor no Discord (Configurações → Avançado → Modo de Desenvolvedor). Depois, clique com botão direito em qualquer elemento para ver a opção "Copiar ID".

**Sobre o fuso horário:** O bot usa o fuso configurado em `TZ` para todos os agendamentos. Se seu grupo está em São Paulo, use `America/Sao_Paulo`. Em Manaus, `America/Manaus`. A lista completa está em https://en.wikipedia.org/wiki/List_of_tz_database_time_zones.

---

## 6. Estrutura do banco de dados

O bot usa SQLite com WAL mode. O banco é criado automaticamente na primeira execução.

### Tabela: `checkins`

| Coluna                          | Tipo            | Descrição                                    |
| ------------------------------- | --------------- | -------------------------------------------- |
| `id`                            | INTEGER (PK)    | ID auto-incremento                           |
| `canalId`                       | TEXT            | ID do canal Discord                          |
| `nomeCanal`                     | TEXT            | Nome do canal (ex: "msc-natasha-romanoff")    |
| `nivel`                         | TEXT            | Prefixo do canal (ex: "phd", "msc", "bsc")   |
| `semana`                        | TEXT            | Semana ISO (ex: "2026-W17")                  |
| `checkinRealizado`              | INTEGER         | 0 = não postou, 1 = postou                   |
| `dataCheckin`                   | TEXT (nullable) | ISO timestamp do primeiro check-in da semana |
| `semanasConsecutivasSemCheckin` | INTEGER         | Contador de inatividade consecutiva          |

**Índices:** `(semana, canalId)` para consultas rápidas por semana.

### Tabelas de recesso

- `recessos`: datas de início, fim e encerramento antecipado de cada recesso.
- `recesso_avisos`: quais canais (por ID) já receberam cada aviso. É apagada automaticamente mais de 7 dias após o fim do recesso.

**Retenção:** O histórico é mantido até ser removido manualmente. O campo `visualizacao.meses_resumo_padrao` em `config.json` só controla a visualização, não apaga dados. Veja [Retenção e dados pessoais (LGPD)](#retenção-e-dados-pessoais-lgpd).

**O que NÃO é armazenado:** conteúdo de mensagens, IDs de usuários dos alunos, e-mails ou qualquer outro dado além do nome do canal.

### Retenção e dados pessoais (LGPD)

O nome do canal (por exemplo `phd-nome-sobrenome`) identifica o aluno e, junto com as datas de check-in, é **dado pessoal**. Recomendações para o grupo:

- **Finalidade:** acompanhar a regularidade das orientações. Não use o banco ou as exportações para outro fim.
- **Acesso:** só o orientador acessa os dados (`/status`, `/resumo`, `/exportar`, `/limpar`). O arquivo do banco deve ter permissão `600` e a pasta `data/` `700`, e os backups merecem o mesmo cuidado.
- **Retenção:** defina um prazo (sugestão: manter só o período letivo/da orientação em curso) e apague o que passar dele com `/limpar`.
- **Desligamento do aluno:** ao fim da orientação, exporte o que for necessário e remova os registros do canal com `/limpar escopo:canal`.
- **Solicitação do titular:** a remoção de dados de uma pessoa a pedido dela também se faz com `/limpar escopo:canal` (ou `escopo:canais`). Lembre de apagar backups e exportações antigas (`cutucao-*.json`, cópias de `cutucao.db`).

Não há exclusão automática por prazo; a retenção depende desta rotina manual.

---

## 7. Configurando uma nova instância

Checklist completa para colocar o cutuCÃO no ar em um novo servidor:

### No Discord Developer Portal

- [ ] Criar uma nova aplicação em https://discord.com/developers/applications
- [ ] Ir em Bot → Reset Token → copiar e guardar o token
- [ ] Ativar Server Members Intent (Message Content Intent deve ficar **desativado**)
- [ ] Em OAuth2 → URL Generator: marcar `bot` + `applications.commands`
- [ ] Permissões: apenas Send Messages, Read Message History, View Channels, Use Slash Commands
- [ ] Copiar a URL e adicionar o bot ao servidor

### No servidor Discord

- [ ] Criar uma categoria chamada exatamente **"Orientações"**
- [ ] Dentro dela, criar canais com prefixo `phd-`, `msc-` ou `bsc-` seguido do nome do aluno
- [ ] Configurar os canais como privados (opcional, mas recomendado)
- [ ] Nas permissões da categoria, adicionar o cargo do bot com Ver Canal, Enviar Mensagens e Ler Histórico
- [ ] Criar um canal `#boas-vindas-e-regras` (se quiser mensagens de boas-vindas)
- [ ] Ativar Modo de Desenvolvedor e copiar: ID do servidor e ID do orientador

### Na máquina de desenvolvimento

- [ ] Clonar o repositório
- [ ] Rodar `npm install`
- [ ] Criar o `.env` com as 5 variáveis
- [ ] (Opcional) Copiar `config.example.json` para `config.json` e ajustar
- [ ] Rodar `npm run build && npm start`
- [ ] Verificar que o log mostra: "Categorias [...] detectadas com X canal(is)"
- [ ] Testar com `/teste-lembrete`

### Na hospedagem (Oracle Cloud ou similar)

Para o deploy do zero em uma VM gratuita, siga o [guia de deploy no Oracle Cloud](deploy-oracle-cloud.md), que cobre a criação da instância, instalação do Node.js, o serviço systemd e o script de atualização. Em resumo:

- [ ] Provisionar a VM e instalar Node.js 24+, Git e dependências de compilação
- [ ] Clonar o repositório e rodar `npm ci`
- [ ] Criar o `.env` com as 5 variáveis e o `config.json` na VM
- [ ] Rodar `npm run build` e configurar o serviço systemd
- [ ] Verificar nos logs que o bot logou com sucesso
- [ ] Parar a instância local

---

## 8. Adicionando um novo orientando

Quando um novo aluno entra no grupo:

1. Criar o canal na categoria "Orientações" com o padrão `nível-nome` (ex: `#msc-novo-aluno`)
2. Configurar permissões do canal: apenas o aluno, o orientador e o bot
3. O cutuCÃO detecta automaticamente — não precisa reiniciar
4. Na próxima segunda às 09:00, o aluno receberá o lembrete

## 9. Removendo um orientando

Quando um aluno defende ou sai do grupo:

1. O canal pode ser deletado ou movido para outra categoria (ex: "Alumni")
2. Se deletado, os registros de check-in permanecem no banco indefinidamente
3. Se movido para outra categoria, o bot para de monitorá-lo automaticamente

---

## 10. Comandos de gestão de dados (orientador)

A partir da v1.3.0 o cutuCÃO oferece três comandos administrativos para inspecionar, exportar e limpar a base de check-ins. Todos exigem o `ORIENTADOR_ID`, respondem ephemeral (apenas você vê), e nunca executam em servidores diferentes do `GUILD_ID`.

### 10.1. `/uso`

Mostra estatísticas atuais do banco:

- Total de check-ins registrados.
- Quantos canais distintos já apareceram nos registros (não necessariamente os atualmente monitorados — inclui canais antigos que ainda têm linhas no histórico).
- Datas (DD/MM/YYYY) do registro mais antigo e mais recente, calculadas a partir da segunda-feira da semana ISO.
- Tamanho do arquivo SQLite em KB ou MB.
- Breakdown por nível usando os labels configurados em `config.json` (ex: "Doutorado: 234 registros, Mestrado: 1.200 registros, Graduação: 413 registros").

Use para ter uma noção rápida de volume antes de exportar ou limpar.

### 10.2. `/exportar`

Exporta registros em JSON. O arquivo é entregue **por DM ao orientador** (não no canal, para não expor dados); a resposta no canal é apenas confirmação ephemeral.

**Parâmetros:**

| Parâmetro | Tipo | Quando usar |
| --------- | ---- | ----------- |
| `escopo` | choice obrigatório (`tudo`, `canal`, `nivel`, `periodo`) | Sempre |
| `canal` | canal de texto | quando `escopo=canal` |
| `nivel` | choice (derivado de `prefixos` do `config.json`) | quando `escopo=nivel` |
| `meses` | inteiro 1–240, default 6 | quando `escopo=periodo` |

**Estrutura do JSON exportado:**

```json
{
  "exportacao": {
    "data": "2026-04-25T18:00:00.000Z",
    "versao": "1.4.0",
    "servidor": "ASSERT Lab (CIn-UFPE)",
    "filtro": "canal: msc-alana-fernandes (Alana Fernandes)"
  },
  "registros": [
    {
      "canal": "msc-alana-fernandes",
      "nivel": "msc",
      "label": "Mestrado",
      "semana": "2026-W17",
      "checkin_realizado": true,
      "recesso": false,
      "data_checkin": "2026-04-21T10:30:00.000Z",
      "semanas_consecutivas_sem_checkin": 0
    }
  ],
  "resumo": {
    "total_registros": 48,
    "total_checkins_realizados": 35,
    "total_registros_em_recesso": 0,
    "taxa_adesao": "72.9%"
  }
}
```

**Limites:**

- Discord limita anexos em DM a 25 MB. Se a exportação ultrapassar esse limite, o bot recusa e sugere fatiar por canal, nível ou um período menor.
- Se você bloquear DMs do bot, a exportação falha com aviso (habilite "Mensagens diretas de membros do servidor").

### 10.3. `/limpar`

Remove registros do banco. **Esta operação é irreversível.** Por isso, o `/limpar` sempre exige pelo menos uma interação por botão antes de executar a deleção.

**Parâmetros:**

| Parâmetro | Tipo | Quando usar |
| --------- | ---- | ----------- |
| `escopo` | choice obrigatório (`tudo`, `canal`, `canais`, `nivel`) | Sempre |
| `canal` | canal de texto | quando `escopo=canal` |
| `nivel` | choice (derivado dos `prefixos`) | quando `escopo=nivel` |
| `lista` | string com nomes separados por vírgula (`phd-jack, msc-natasha`) | quando `escopo=canais` |

**Fluxo de confirmação:**

1. O bot calcula quantos registros casariam com o filtro e exibe um aviso ephemeral com o total impactado e três botões:
   - **Exportar antes e limpar** (azul) — gera o JSON, envia por DM e, se a exportação for bem-sucedida, deleta. Se a exportação falhar (DM bloqueada, arquivo grande), a limpeza é abortada para preservar o histórico.
   - **Limpar sem exportar** (vermelho) — exibe uma confirmação final com botões **Confirmar limpeza** (vermelho) e **Cancelar** (cinza).
   - **Cancelar** (cinza) — descarta o pedido sem deletar.
2. Se você não interagir com os botões em até 5 minutos, o pedido expira e nada é deletado.
3. Botões clicados por usuários diferentes do `ORIENTADOR_ID` são rejeitados.

O estado do pedido pendente é mantido em memória — se o bot reiniciar entre o slash command e o clique no botão, o pedido é perdido (e nada é deletado, comportamento seguro).

**Boas práticas:**

- Sempre prefira **Exportar antes e limpar** se houver chance de querer os dados depois.
- Para alunos que defenderam: deletar o canal no Discord não remove os registros do banco. Use `/limpar escopo:canal canal:#...` para liberar espaço, ou `/limpar escopo:canais lista:msc-aluno1,bsc-aluno2` em lote.

---

## 11. Troubleshooting

### O bot não encontra os canais

```
🐕 Categorias ["Orientações"] detectadas com 0 canal(is) de orientação.
```

**Causas possíveis:**

- O nome da categoria não coincide com o configurado em `config.json` (padrão: "Orientações" — verificar acento e capitalização)
- Os canais não têm um dos prefixos configurados em `config.json` (padrão: `phd-`, `msc-`, `bsc-`)
- O bot não tem permissão de Ver Canal na categoria

### "Missing Access" ao enviar mensagens

```
❌ Falha ao processar item em lembrete Missing Access
```

**Causa:** O bot não tem permissão de Enviar Mensagens no canal. Solução: adicionar o cargo do bot nas permissões da categoria "Orientações" com Send Messages habilitado.

### Bot fica offline na hospedagem

No Oracle Cloud (ou qualquer VPS com systemd), verifique o estado e os logs do serviço:

```bash
sudo systemctl status cutucao
sudo journalctl -u cutucao -n 30
```

O erro mais comum é `DISCORD_TOKEN` ausente ou inválido no `.env`. Consulte a seção de troubleshooting do [guia de deploy no Oracle Cloud](deploy-oracle-cloud.md) para falhas de conexão, SSH e memória durante o `npm ci`.

### Check-in não é detectado

O bot só detecta mensagens em canais que estão dentro das categorias configuradas em `config.json` e cujo nome começa com um dos prefixos configurados. Mensagens do próprio bot ou de outros bots são ignoradas.

### O resumo semanal não chega

Verificar que `ORIENTADOR_ID` está correto e que o orientador permite receber DMs de membros do servidor (Configurações → Privacidade e Segurança → Mensagens Diretas de Membros do Servidor).
