# OurTaiko Tournaments 维护手册

最后核对：2026-12-30。本文以同一提交中的代码为依据；线上环境变量、账号权限和赛事进度在实际维护时重新核对。文档不保存凭证、真实指定曲或当前比分。

## 1. 生产环境与已知边界

> **切换状态：** Docker 单容器 + SQLite 已于 2026-12-31 部署上线。旧域名 `tournaments.ourtaiko.org` 的 DNS 记录已由维护者删除，旧站不再对外提供；旧数据仍在 Atlas，**决定不迁移**，新站从空的 SQLite 开始（第 12 节）。`vercel.json` 关闭了 Vercel 的 Git 自动部署。

| 项目 | 当前约定 |
| --- | --- |
| 网站 | `https://t.ot.sakura-bot.cn` |
| 服务器 | 与 `viewer.sakura-bot.cn` 同机；目录 `/root/ourtaiko-tournaments`（`compose.yaml` 与 `.env`），宿主机端口 3005，Compose 插件 v2.14.0。镜像在本地构建后上传，服务器上没有仓库 |
| 反向代理与证书 | `/www/server/panel/vhost/nginx/t.ot.sakura-bot.cn.conf`；证书由 `acme.sh --webroot` 签发到 `/www/server/panel/vhost/cert/t.ot.sakura-bot.cn/`，自动续期并重载 Nginx |
| 仓库 / 主分支 | `OurTaiko/OurTaikoTournaments` / `main` |
| 运行方式 | 一个 Docker 容器（`compose.yaml` 的 `app` 服务），Node.js 24，同一进程提供页面、静态资源、图片优化和 API |
| 构建 | `Dockerfile` → `npm run build` → `next build --webpack`（standalone 输出）+ `scripts/assemble-standalone.mjs` |
| 数据库 | SQLite 单文件 `/data/tournaments.sqlite`，位于 Docker 命名卷 `ourtaiko-tournaments_data` |
| 对外访问 | 容器只监听宿主机 `127.0.0.1:${HOST_PORT}`，TLS 与域名由宿主机反向代理负责 |
| SSO | `https://sso.ourtaiko.org`，Application 名称 `HachiCats` |
| 正式回调 | `<APP_ORIGIN>/api/auth/callback`，须已在 SSO 登记 |
| 管理员权限来源 | SSO HachiCats Client role，或数据库赛事记录中的主办方 / 管理员 username |

SSO 继续运行在原来的服务上，不属于本仓库。Vercel、MongoDB Atlas 和 Vinext / Cloudflare / D1 路线均已移除，不要恢复。

**已上线：** 选曲和 Ban、生成比赛曲目、录分、总分判胜、自动晋级、A/B 台并行比赛、轮空、整届重置及重置前备份。16 进 8、8 进 4 中 rating 低于对手至少 0.50 的选手显示先攻标记。

**已存档：** 第一届八猫杯于 2026-09-27 结束。`/hachicats/20260927` 改为静态页面，从 `data/archive/hachicats-20260927.json` 渲染最终赛果，不再轮询接口，也不再提供管理 tab。存档由 `node scripts/archive-tournament.mjs https://tournaments.ourtaiko.org hachicats 20260927` 从公开接口生成，只含已公布数据；生成前脚本会校验全部场次已公布并结束。数据库中的赛事、曲库和备份保持不变，后端接口及管理组件暂时保留。第二届世纪汇单店赛于 2026-12-27 结束后以同样方式存档，见第 14 节。

**尚未实现：** 独立的赛前「公布决赛曲 / 季军曲」按钮、网页曲库编辑器、本站管理员编辑器（网站角色在 SSO 后台维护，赛事角色在 tournaments 元信息中维护）、备份恢复按钮、单场赛果撤销 / 改判、完整操作审计日志。讨论过这些功能不代表已经上线。

## 2. 前后端如何运行

一个 Next.js standalone 服务处理所有请求：静态页面和资源从镜像内读取，`app/api` 的动态 `route.ts` 在同一进程执行，并直接读写 SQLite。没有 CDN、独立后端或数据库服务。

`lib` 本身不代表后端。模块是否进入浏览器取决于导入关系。私有曲库读取模块包含 `import 'server-only'`，避免误入客户端；`tests/song-boundaries.test.mjs` 检查前端依赖图。

```mermaid
flowchart LR
  Browser[观众或管理员浏览器] --> Proxy[宿主机反向代理：TLS]
  Proxy --> App[Docker 容器：Next.js 页面与接口]
  App --> DB[(SQLite：赛事、曲库、会话、备份)]
  App --> SSO[OurTaiko SSO：验证登录身份及应用角色]
  App --> Catalog[OurTaiko 曲目 API：曲名和星级]
```

管理员角色在服务端实时查询，SSO 密钥仅在服务端读取，不能改成 `NEXT_PUBLIC_*` 或放进客户端 props / JSON 响应。镜像内不含任何凭证或环境配置，同一镜像可用于任意环境。

### 代码入口

| 文件 | 职责 |
| --- | --- |
| `app/hachicats/20260927/page.tsx` | 静态赛果存档：赛事总结、赛事对阵、分组曲库（含已公布指定曲）、赛事指南四个 tab 及只读比赛详情；不请求赛况 / 曲库 / 主办方接口，主办方昵称来自静态文件 |
| `app/centurylink/20261227/page.tsx` | 静态赛果存档：最终排名与赛程对阵、排位赛、比赛曲库、赛事指南四个 tab 及只读比赛详情；不请求任何赛事接口 |
| `app/gallery/page.tsx` / `app/hachicats/20260927/gallery/page.tsx` | 赛事相册总览与八猫杯相册（静态页面），见第 15 节 |
| `data/gallery/*.json` / `scripts/gallery-metadata.mjs` | 各赛事相册清单（照片、描述、章节）及尺寸 / 模糊占位生成脚本 |
| `lib/gallery.ts` / `components/gallery/` | 读取并解析相册清单；灯箱与横向胶片条 |
| `components/styles.ts` / `app/globals.css` | 共用 Tailwind 类组合；主题变量、`mobile:` / `phone:` 断点变体、动画与 `@layer base` 基础样式（见第 16 节） |
| `data/archive/hachicats-20260927.json` | 八猫杯最终公开赛况与曲目（revision 168）；`scripts/archive-tournament.mjs` 生成，`tests/archive.test.mjs` 校验 |
| `data/archive/centurylink-20261227.json` | 世纪汇最终公开赛况与曲目（revision 225）；生成与校验方式同上 |
| `data/archive-corrections.json` | 赛后确认的曲目更正，存档脚本生成时应用（见第 14 节） |
| `lib/tournament-api/organizers.ts` | 主办方昵称接口：已存档赛事返回静态昵称，进行中赛事经 SSO 查询 |
| `app/[series]/[edition]/register/page.tsx` / `components/registration/` | 报名页：选手报名与获取 rating、主办方设置与审核（第 18 节） |
| `lib/registration.ts` / `lib/tournament-api/registration.ts` | 报名规则与接口处理 |
| `lib/sakura-rating.server.ts` | 向 Sakura Taiko Viewer 读取 rating，只在服务端 |
| `app/login/page.tsx` / `components/login-page.tsx` | 独立登录页、账号状态、退出及本地演示入口 |
| `components/player-manager.tsx` | 管理员编辑姓名 / rating、新增同组替补 |
| `lib/player-management.ts` | 首轮互换、替补、锁定规则与选手输入校验 |
| `components/match-editor.tsx` | 选曲、Ban、生成曲目、录分与轮空操作 |
| `components/reset-tournament.tsx` | 重置确认文字、旧版本与重复提交保护 |
| `components/use-song-catalog.ts` | 公开曲库读取，每 30 秒刷新（目前无页面使用） |
| `lib/tournament.ts` | 比赛结构、初始化、晋级、公开赛况过滤 |
| `lib/rules.ts` | 服务端动作校验、总分判定、不可重选曲目与机台约束 |
| `lib/store.ts` | 赛事读写、Origin 校验、错误响应与数据库入口 |
| `lib/database.ts` | 存储接口定义 |
| `lib/runtime.ts` | 环境变量与进程内共享的数据库连接 |
| `lib/sqlite.ts` | SQLite 存储：表结构版本、CAS、事务备份（第 13 节） |
| `lib/tournament-schema.ts` | 写入前的整届赛事结构校验 |
| `scripts/manage.ts` | 数据库维护命令，镜像内为 `manage.mjs`（第 13 节） |
| `lib/auth.ts` / `lib/sso-session.ts` | OIDC、会话、本应用 token 验证与实时 ClientRole |
| `lib/song-library.ts` | 曲库结构校验 |
| `lib/song-library.server.ts` | 按正式 / 演示赛事读取数据库曲库 |
| `lib/song-catalog.server.ts` | 获取曲名 / 星级，按比赛公布状态过滤指定曲 |
| `lib/songs.ts` | 可共享的类型、编号和展示函数，不含真实曲库 |
| `lib/reset-tournament.ts` | 先备份、再按 revision 重置赛事 |

### HTTP 接口

| 方法 / 路径 | 访问与用途 |
| --- | --- |
| `GET /api/tournaments/hachicats/20260927` | 公开赛况；未公布比赛的 picks、bans、scores 被过滤 |
| `GET /api/tournaments/hachicats/20260927/songs` | 36 首普通曲及符合公布条件的指定曲；返回 `catalog`、`pools`、刷新状态 |
| `GET /api/tournaments` | 公开赛事目录，不包含数据键、权限策略或私有曲库 |
| `GET /api/tournaments/hachicats/20260927/access` | 当前账号对本赛事的 `canManage`，未登录为 false；SSO 故障返回 503 |
| `GET /api/tournaments/[series]/[edition]/organizers` | 公开主办方昵称，获取失败返回 503，不返回 username 或管理员名单；进行中赛事读取元信息，已结束赛事读取静态昵称 |
| `GET /api/session` | 当前用户及管理员状态；不返回 token |
| `GET /api/health` | 打开并读取数据库，供容器健康检查使用；200 不代表 SSO、曲库记录或上游曲名接口一定正常 |
| `GET /api/tournaments/hachicats/20260927/matches/[id]` | 仅管理员；该场私有草稿、本组曲库、该场指定曲和赛事 revision |
| `POST /api/tournaments/hachicats/20260927/matches/[id]` | 仅管理员；`draft/start/save/finish/bye`，校验 Origin 和单场 matchRevision；整届 revision 保留 CAS 与旧客户端兼容 |
| `POST /api/tournaments/hachicats/20260927/players` | 仅管理员；编辑资料 / 新增替补 / 首轮换人，校验 Origin 和赛事 revision |
| `POST /api/tournaments/hachicats/20260927/reset` | 仅管理员；确认文字、revision、完整备份及条件更新 |
| `GET /api/tournaments/[series]/[edition]/registration` | 公开报名设置；登录后另含本人的报名，不含他人资料 |
| `POST /api/tournaments/[series]/[edition]/registration` | 需登录；本人 `submit / rating / withdraw`，校验 Origin、报名时间和报名版本 |
| `GET /api/tournaments/[series]/[edition]/registrations` | 仅管理员；报名设置与全部报名，昵称实时取自 SSO |
| `POST /api/tournaments/[series]/[edition]/registrations` | 仅管理员；`settings / review`，校验 Origin 和版本 |
| `GET /api/auth/login`、`GET /api/auth/callback` | 发起和完成 SSO 登录 |
| `POST /api/auth/logout` | 清理本站会话，并尝试撤销 SSO token |
| `POST /api/auth/demo` | 仅演示模式及 loopback 地址允许的本地管理入口 |

旧 `/api/tournament`、`/api/songs`、`/api/matches/[id]`、`/api/players`、`/api/tournament/reset` 继续作为八猫杯固定别名；请求体或 query 不能改变其归属。新页面只调用赛事作用域路由。

公开赛况与曲库响应、私有比赛详情成功响应及错误响应使用 `Cache-Control: no-store`。新增接口不要把管理员响应放进公开缓存。

## 3. 数据归属与稳定编号

### 数据表

| 表 | 关键字段 / 行为 |
| --- | --- |
| `tournaments` | `id`、`revision`、`body`（整届状态 JSON：名册、全部比赛、比分、选曲与 Ban）；`people` 单独保存 organizers / admins 的 SSO username |
| `song_libraries` | `id` 与赛事相同；`body` 为私有曲库 JSON |
| `sessions` | 随机会话 ID、会话数据、`expires` 毫秒时间戳 |
| `tournament_backups` | 重置前的完整 `revision/body/people`，以及 `createdAt`、`actor` |
| `tournament_people_backups` | 修改人员名单前的旧名单 |
| `registration_settings` | 每届赛事的报名开关、报名码、截止时间、说明，`version` 用于条件更新 |
| `registrations` | 主键为赛事 + SSO 用户 ID；`body` 为备注、rating 与审核结果，不含昵称，`version` 用于条件更新；撤回即删除 |

`sessions` 不是所有 SSO 用户的注册表。会话读取始终校验过期时间；过期记录在有新登录时清理。

比赛写入使用 `id + previous revision` 条件更新，单次 CAS 只有一位并发写入者成功。新客户端同时发送打开详情时的 `matchRevision`（`match.revision ?? 0`）：本场未变化时，其他场次更新不再要求重开详情；后端读取最新赛况、重新校验机台 / 选曲 / 晋级规则再保存，写入竞态最多尝试四次。同场变更仍返回 409，不覆盖其他人的成绩。旧客户端未发送 `matchRevision` 时继续按整届 revision 检查。行内 `revision` 与 `body` 内的 revision 必须一致。单场 `match.revision` 在本场保存、参赛选手资料 / 位置变更以及晋级带来选手变化时，更新为此次整届 revision；未变的比赛保持原值，缺省为 0。重置会把全部场次版本设为新整届 revision，即使空白场次也会让旧编辑窗口失效。不要把 `song_libraries.version` 当比赛版本号：它目前是固定的数据结构版本。

### 选手

姓名、初始 seed、rating 保存在赛事记录 `body` 的名册中。每场比赛的 a/b 只保存选手 ID 和位置 seed，读取时关联数据库当前资料。`data/players.json` 仅为 `manage init` 与本地演示的初始化资料，不再作为正式读取来源，也不进入浏览器依赖图。修改资料立即生效，无需部署。

选手资料、首轮位置和比赛进度共用赛事 revision；整届 CAS 保证换人、替补、资料和录分不会被并发旧请求覆盖。替补由「本组名册中未占首轮位置的选手」计算，已淘汰选手仍占原首轮位置，不会误入替补区。新增选手分配稳定 UUID，固定组别，先进入替补。已有选手只能编辑姓名与 rating，不能更改 ID / 组别 / 初始 seed。

报名资料中“社畜”已按主办方确认统一为“社畜桑”。数字昵称仍用字符串；rating 用数字，显示两位小数。

### 曲库

`pools` 按 `siamese/tabby/ragdoll` 分组，每组严格 12 个条目，每项为 `{ id, songID, difficultyIndex }`。内部 ID 按顺序为 `siamese-1` 至 `siamese-12` 等，不得重排或重新编号。`designated` 按组保存 `final` 和 `third`，值为 `{ songID, difficultyIndex }`。

`difficultyIndex` 1–5 分别为简单、普通、困难、魔王、里谱面；不使用 `ura` 布尔值。曲名和星级不存入这份配置，通过 `https://cdn.ourtaiko.org/api/cnsongs` 的 `song_name`、`level_${difficultyIndex}` 关联。

指定曲内部引用为 `special:<group>:final` 或 `special:<group>:third`，不携带真实曲名。读取旧赛事时会把旧的 `special:曲名` 分数引用正规化。

### 指定曲何时公开

目前公开条件是：**该场 `published=true`，且成绩条目中含指定曲引用**。管理员完成选曲 / Ban、生成曲目并点击「开始比赛」后，指定曲随该场公布；仅保存待开始比赛的草稿不会公开。轮空清空成绩，不因此公布指定曲。

管理员的比赛详情接口可以提前读取该场指定曲；不能给普通登录用户或观众返回整份 `designated`。前端曲库页目前仍显示现场公布提示，已公布曲名在对应比赛详情中展示；没有独立提前公布入口。

上游曲名缓存只有 30 秒，且按实例保存；曲库配置与可见性每次由数据库和当前赛况决定。上游不可用时，保留已有元数据或显示曲目编号 / 未知星级，不能把未公布配置作为兜底返回。录分校验不依赖上游曲名请求成功。

## 4. 配置与管理员维护

### 服务器环境变量

服务器上把 `.env.docker.example` 复制为 `.env`（权限 600，已被 Git 忽略），由 `compose.yaml` 读取。缺少必填项时 Compose 会拒绝启动并指出变量名。

| 变量 | 用途 / 约定 |
| --- | --- |
| `APP_ORIGIN` | 浏览器访问的完整来源，服务器上为 `https://t.ot.sakura-bot.cn`，结尾不带 `/`；影响写入来源检查、Cookie 的 Secure 属性和回调地址 |
| `SSO_ISSUER` | `https://sso.ourtaiko.org` |
| `SSO_CLIENT_ID` / `SSO_CLIENT_SECRET` | 已登记的 HachiCats 客户端；更换密钥后已有登录需要重新登录 |
| `SAKURA_SERVICE_ID` / `SAKURA_SERVICE_KEY` | 可选，两项齐全才开放「从 Sakura 获取 rating」；由 Sakura 通过安全渠道提供（第 18 节） |
| `HOST_PORT` | 宿主机回环端口，默认 3000 |
| `DEMO_MODE` | `compose.yaml` 固定为 `false` |
| `DATABASE_PATH` | 镜像内固定为 `/data/tournaments.sqlite`；`NODE_ENV=production` 时必须是绝对路径 |
| SSO 后台的接口权限 | 鉴权开启“允许网站令牌查询和撤销”；主办方昵称还需开启资料查询（allow_profiles），游戏接口不需要开启 |

内部请求复用现有 `SSO_CLIENT_ID` / `SSO_CLIENT_SECRET`，不新增服务凭据。修改 `.env` 后运行 `docker compose up -d` 生效。

正式赛事记录或曲库缺失时，相关接口返回 503，不会自动创建；须用 `manage init` / `manage library` 明确初始化。

### 添加或移除管理员

1. 在 OurTaiko SSO 后台进入 **Client roles**，选择用户及 **HachiCats** Application。
2. 勾选 **Is admin** 并保存即获得所有已登记赛事的管理权限；取消勾选或删除只移除网站角色，若仍在某赛事主办方 / 管理员名单内则保留该赛事权限。不需要修改配置或重新部署。
3. 后端每次管理请求用当前 access token 调用 `/internal/v1/web/introspect`，核对返回 ID 与本站 session 的 sub 一致，并严格读取布尔值 isAdmin。
4. 已打开页面可刷新以更新按钮显示；服务端角色变化在下一次请求生效，已发出的请求不追溯取消。

SSO Application 所有者、Django 工作人员 / 超级用户、其他 Application 的 ClientRole 均不授予本站管理员权限。
SSO 角色按稳定 ID 绑定；赛事名单按 username 绑定，因此同名重新注册会匹配同一配置。改名、注销或交接账号时需同步维护赛事配置。OIDC 登录仍使用授权码、state、nonce、PKCE；登录本身不等于管理员。
SSO 超时、配置错误、格式异常或身份不符均返回 503 并拒绝操作，配置名单不能绕过有效身份验证；明确的失效 token 清理本站 session。

### 进行中赛事人员与静态存档

进行中赛事的人员数据存放于 `tournaments.people`，内容是两个 username 数组，例如 `{"organizers":["fei"],"admins":[]}`。

`lib/tournament-people.ts` 校验列表，`getTournamentPeople` 仅供服务端读取，不加载比赛 / 曲库。未配置时视为空名单；无记录不会被请求自动创建。人员与比赛 `body` 分开存放，录分、选手编辑和重置不会覆盖人员字段，也不会通过公开赛况泄露；重置备份同时保存人员列表。

每次管理请求先通过 SSO 验证本应用 token、账号状态和稳定 sub，再按 `isAdmin || organizers.includes(username) || admins.includes(username)` 判断。username 精确区分大小写，不按昵称或旧 session 名称匹配。演示身份仅能管理演示作用域。名单变化在下一次请求生效，无需部署；单独移除一种授权不影响另外两种授权。

修改已登记且未存档赛事的人员名单（先预检，再带预检显示的 revision 写入）：

```sh
echo '{"organizers":["<username>"],"admins":[]}' | docker compose exec -T app node manage.mjs people <赛事 ID> -
echo '{"organizers":["<username>"],"admins":[]}' | docker compose exec -T app node manage.mjs people <赛事 ID> - --apply --revision <预检版本>
```

写入在一个事务内备份旧名单、更新名单并将赛事 revision 加 1；内容相同则不写入，版本冲突时不改动任何数据。恢复旧名单应以新 revision 再次写入，不能倒退版本。

进行中赛事详情通过本赛事 `/organizers` 接口读取 organizer username 后向 SSO 查询昵称；仅昵称可缓存 60 秒，授权名单和 SSO 身份不缓存。缺少昵称、查询故障或未配置凭据时返回 503，页面显示重试，绝不显示 username。需要先部署 SSO 独立的 `/internal/v1/users/lookup-by-username` 接口并为本站 Application 开启 allow_profiles，现有凭据保持不变。人员名单不会进入公开赛况、HTML、props 或客户端依赖。

已结束赛事在原 `data/archive/<赛事 ID>.json` 中用顶层 `organizerNames` 数组保存公开昵称（八猫杯为 `["涵涵","鵺"]`，世纪汇为 `["社畜"]`），与赛果共用一个存档文件，不保留 username / 管理员名单。页面直接渲染静态文件，不请求人员接口、SSO 或数据库；`/organizers` 接口对已存档赛事也只返回静态昵称，新增存档时须在 `lib/tournament-api/organizers.ts` 登记。后续存档工具先从公开 `/organizers` 获取全部昵称，将昵称与赛果写入同一个存档文件；不能在昵称查询失败时用 username 代替。存档脚本不删除数据库，移除正式赛事仍需单独维护流程。

验证：`tests/tournament-access.test.mjs` 使用临时 SQLite 验证数据库名单即时生效、三类权限并集、跨赛事隔离、SSO 故障拒绝与静态昵称零数据库 / SSO 查询；`tests/archive.test.mjs` 验证八猫杯昵称。`tests/storage.test.mjs` 验证名单更新的 CAS 与备份。

### 七天登录与自动续期

新登录的 Cookie 与数据库会话均在登录后 7 天到期，续期不延长这个绝对期限。旧的一小时会话继续使用到原到期时间，重新登录后获得七天会话。服务端保存访问令牌、其到期时间和 AES-256-GCM 加密的刷新令牌；加密密钥由现有 SSO_CLIENT_SECRET 派生并绑定用户 ID，凭据不返回浏览器。更换此密钥后，已有续期凭据无法解密，需要重新登录。

每次读取身份时，访问令牌不足一分钟有效期便自动续期；即使网站闲置超过一小时，也可在七天内恢复。通过会话 body 的条件更新领取 60 秒续期租约，多标签页只允许一个续期请求。等待者最多等待 10 秒，其后返回可重试的 503；进程中断后租约可超时恢复。更新只改 body，不改 expires。退出时删除会话并撤销刷新、访问令牌；在途续期不能重新创建已删除的会话。

续期后仍实时向 SSO 验证身份和角色。改密、撤销应用授权、禁用账号导致的无效 token / invalid_grant 会清理会话；临时网络错误、SSO 503 或配置错误保留会话并返回 503，不放行管理操作。网络超时无法保证上游没有完成令牌轮换；若之后 SSO 明确拒绝旧刷新令牌，仍须重新登录。

前端在页面打开、窗口聚焦、网络恢复及可见页面每分钟重新验证。验证失败保留最近的账号显示并提示重试，管理权限仍暂时关闭；只有成功确认 user=null 或主动退出才清空身份。首次加载离线时不会从本地缓存假定用户已登录。

验证：`npm run test:sessions`、`npm run test:admins`、`npm run test:storage`、`npm run typecheck`、`npm run build`。浏览器需检查离线/503恢复、明确撤权后的退出及 390px 登录页。正式赛事只读核对，不录分或重置。

## 5. 日常操作

> 本节描述比赛期间的实时管理流程。八猫杯已存档，当前页面不再挂载这些管理界面；以下内容仅供复用该系统时参考。

「赛事对阵」的「正在进行」位于分组切换上方，汇总所有组的进行中比赛，按 A / B 台排序并标明组别。切换分组只影响下方对阵图和替补名单，进行中比赛保持全局展示；点击任意组的比赛可直接查看详情或管理，曲目按该场比赛所属组显示。

本版本页面将「赛事管理」与「赛事对阵」「分组曲库」「赛事指南」并列；管理 tab 放置选手资料和赛事维护工具。未登录或无权限时只显示状态及 `/login` 链接。页头「登录 / 账号」进入独立 `/login`，OurTaiko 登录按钮、本地演示入口及账号退出在该页提供。登录成功返回赛事管理 tab（`/hachicats/20260927?manage=1`）；登录失败返回 `/login?authError=...` 并显示可重试提示。原 SSO 回调、鉴权及写入规则保持不变。管理员在对阵页仍可切换观众视图。

两台并行录分时，分别在比赛详情选择 A 台和 B 台。另一场的保存不会清空本场输入或要求刷新；若提示「本场比赛或参赛选手已更新」，才需要重新打开本场。同场之外的选手管理与整届重置仍使用整届 revision。

比赛结果确认成功（含轮空晋级）后，比赛详情窗口自动关闭，并提示「结果已确认，对阵图已更新」。保存草稿、开始比赛和保存比分仍保留详情窗口，方便继续操作；提交失败时也保留窗口与错误提示。

对阵图的决赛统一标为「冠军赛」，桌面卡片上方增加与季军赛一致的标题和奖杯图标，卡片在桌面和手机上均显示该字样。管理员重新打开已结束比赛时，与观众共用只读比赛记录：展示胜者、双方选曲、各自 Ban 的对方曲目、全部逐曲比分（含指定曲及加赛）和总分。选曲列表的「被对方 Ban」只标记该选手被禁用的选择，双方同名曲不会一起标记。未公布比赛继续隐藏选曲、Ban 和比分。这里的「未公布」指 `published=false`；「开始比赛」会将该场设为已公布，管理员有权限提前读取本场私有详情。公开赛事接口会在服务端移除未公布场次的选曲、Ban 和比分，公开曲库仅加入已公布场次的指定曲对应关系。`tests/songs.test.mjs` 用独立临时 SQLite 检查三组冠军赛 / 季军赛的全部 64 种公布组合，以及匿名、无效会话、普通账号访问管理详情时的拒绝行为；所有外部请求均使用测试替身。

### 赛事总结

「赛事总结」是第一个页签，也是默认首页，可通过 `/hachicats/20260927?view=summary` 直接打开；`/hachicats/20260927?view=bracket` 可直接进入对阵页。顶部的冠军区不受分组切换影响，按「布偶组、狸花组、暹罗组」一行三列排列（含手机端），从各组已公布并已结束的冠军赛读取胜者；未决出时显示占位。冠军卡可点击查看赛果，下面的统计仍可按组切换。仅使用公开赛况和公开曲库，不增加数据库写入或私有数据接口。统计范围为已公布、已确认赛果、双方选手齐全且所有比分完整的比赛，排除草稿、进行中和轮空；赛事未结束时展示截至当前的结算结果。

- 曲目排名支持「选用次数」和「Ban 次数」切换。原始选曲包含被 Ban 的选择，双方选择同一首计两次；双方 Ban 同一首也计两次。随机补曲、指定曲、加赛不额外算作主动选曲。未被选择的普通曲库曲目保留零次数；未公布的指定曲不进入统计。
- 每条曲目同时展示选用数、Ban 数和实际游玩场次。默认折叠，点击展开最高分排行，再次点击收起。每位选手仅保留该曲最高分，同分并列；点击分数可打开来源比赛。同一 `songID` 和 `difficultyIndex` 的曲目别名合并，不同难度分别统计。
- 最大 Rating 逆转展示低 rating 方获胜且双方差距最大的比赛；最大差距并列时全部展示。使用赛事选手资料中的报名 rating v2，并按两位小数比较。
- 「毫厘之争」展示总分差严格小于 2,000 的所有比赛，包含指定曲和加赛成绩，按分差升序排列；2,000 分不纳入。卡片可打开比赛详情。

纯本地回归测试：`node tests/tournament-summary.test.mjs`（已加入 `npm test`），覆盖原始选择 / Ban 计数、最高分去重、并列、曲目别名 / 难度、组别隔离、隐藏数据、状态过滤和 2,000 分边界。UI 验证包含五个页签、手机 390px、排名切换、曲目展开 / 收起和来源比赛详情。

### 选曲与 Ban 的作用范围

Ban 只移除对方所选的一首，不全局删除另一方保留的同名曲。比如 A 选 1、2，B 选 2、3；A Ban B 的 2，B Ban A 的 1，最终保留 A 的 2 和 B 的 3，无需随机补曲。前端生成与后端录分校验共用 `retainedSongs`。仅双方最终保留同一首时才去重并从未禁用、未入选的普通曲中随机补足两首；补曲和加赛仍排除本场 Ban 过的曲目。修复不会自动改写既有场次的选曲、曲目表或成绩。

### 编辑选手及换人

管理员登录后，在「赛事管理」选择组别，通过「选手资料」编辑姓名 / rating 或「新增替补选手」。姓名为 1～60 字，rating 为 0～100、最多两位小数。表单打开时记住赛事版本，期间任何赛事修改都会要求重新打开表单。

在「赛事对阵」管理视图中，点击首轮比赛，在比赛详情顶部的「参赛选手 / 替补」中使用上位 / 下位下拉框；对阵图卡片不再展示换人控件。选择同组另一名正赛选手会原子互换；选择替补则直接上场，原选手进入下方替补区。跨组换人不允许。仅未开赛、未公布、未录分、无胜者且未晋级的首轮位置允许变更；交换时双方比赛均须满足条件。受影响比赛的未使用选曲 / Ban / 曲目草稿会清空，重新选曲。换人成功后保留详情窗口，更新双方选手并重新开始选曲；使用打开详情时的 revision，旧版本提交会被拒绝。后续轮次仍由赛果自动晋级。

### 更新曲库

网页目前没有编辑入口。首次导入用维护命令，从标准输入读取私有 JSON（结构见 `lib/song-library.ts` / `lib/centurylink-song-library.ts`，`id` 为赛事 ID），文件不必进入镜像或数据卷：

```sh
docker compose exec -T app node manage.mjs library <赛事 ID> - < <私有曲库.json>
```

命令校验结构后写入；已有内容相同时只核对，不同时拒绝覆盖，且不会打印曲目内容。它不修改赛事状态。

**目前没有更新已有曲库的命令。** 确需更改时先执行 `manage.mjs backup`，确认目标组别、用途、`songID` 和 `difficultyIndex`，再用脚本在事务中更新 `song_libraries.body`，更新后以 `library` 命令加同一份 JSON 核对。下一次后端读取即可生效，观众通常随 30 秒刷新更新，管理员重新打开比赛以读取新曲库。不能在已录分后随意改变稳定 ID 对应的曲目，否则已有成绩会被解释成另一首歌。

指定曲只保存到数据库。真实配置不能进入 README、测试快照、种子脚本、错误信息或提交说明。旧 Git 历史 / 历史部署中可能已有过去配置；当前移除不消除既有泄露。如需防范已看过旧源码的人，由主办方更换未提交过的新指定曲。

### 重置第一届赛事

入口：「赛事管理 → 第一届赛事维护 → 重置第一届赛事」。输入 `重置第一届八猫杯` 后点击「备份并重置赛事」。

重置三个组全部 48 场的选曲、Ban、成绩、轮空、胜者和晋级状态，恢复数据库名册前 16 位对应的初始对阵；新增选手仍为替补。保留选手资料、曲库、管理员绑定及会话。演示模式确认文字为 `重置演示赛事`，只操作 `demo`。

备份与重置在同一事务中完成：保存完整赛事记录，再以原 revision 条件更新为当前 revision + 1。任一步失败都不留下备份或改动，版本冲突不会覆盖其他人刚录入的成绩。旧录分窗口提交会返回 409。网络中断时先重新读取赛况，不要假定失败而连续提交。

### 备份与恢复

**整库备份：** `manage.mjs backup` 在服务运行时生成一致的单文件副本，写入数据卷的 `/data/backups/`，权限 600，并做完整性检查。副本不含登录会话，恢复后用户重新登录即可。`--keep N` 只保留最近 N 份。

```sh
docker compose exec -T app node manage.mjs backup --keep 14
```

镜像**没有内置定时备份**。在服务器 crontab 中每天执行上面的命令（先 `cd` 到仓库目录），并把备份复制到另一台机器；与数据库同盘的副本不能防止磁盘损坏或误删数据卷：

```sh
docker compose cp app:/data/backups/<备份文件名> <安全目录>/
```

备份含私有曲库，不能提交、公开或放进 `public/`。

**整库恢复**（磁盘损坏、误操作等情况；会丢失备份之后的全部改动）：停止服务，把当前文件移到 `replaced-<时间>/` 保留，放入备份，再启动并核对。必须连同 `-wal`、`-shm` 一起移走，不能只替换主文件。

```sh
docker compose stop
docker compose run --rm -T -e BACKUP=<备份文件名> app sh -ec 'cd /data; test -f "backups/$BACKUP"; old="replaced-$(date +%Y%m%d%H%M%S)"; mkdir "$old"; mv tournaments.sqlite* "$old"/; cp "backups/$BACKUP" tournaments.sqlite'
docker compose up -d --wait
docker compose exec -T app node manage.mjs status
```

**恢复单场赛事的重置快照：** 重置快照在 `tournament_backups`，不自动过期，也不包含曲库和会话。当前没有恢复脚本或 API，流程为：

1. 确认用户要恢复的赛事和具体备份 ID，协调暂停录分；先执行整库备份。
2. 读取目标备份，核对 `tournamentId`、结构、比赛数量、稳定选手 / 曲目引用。迁移前的旧快照可能没有名册，须合入当前名册。
3. 用备份的比赛内容构建候选状态；版本设为**当前 revision + 1**，所有场次的 `match.revision` 同样设为该新版本，更新时间设为恢复时间，不沿用备份旧版本。
4. 通过 `updateTournament` 以当前 revision 条件更新（它会校验结构）。发生冲突就停止，重新评估当前数据，不做无条件覆盖。
5. 读取数据库、公开接口和管理页面核对内容，再恢复录分。不要修改曲库、人员或会话来“配合”恢复。

重新部署、重启容器或回滚镜像都不会回滚数据库。`docker compose down -v` 会**永久删除数据卷**，不要在服务器上使用。禁止通过删除赛事记录来重置 / 恢复。

## 6. 开发、验证与部署

### 本地隔离

[README](../README.md) 提供本地演示命令。数据库只由 `DATABASE_PATH` 决定，本地开发天然与服务器隔离；不要把服务器数据库文件复制到本地用于录分或重置测试。

`DEMO_MODE=true` 使用独立的演示记录（`demo` / `demo-centurylink`），首次访问自动创建；`false` 时读取正式赛事记录，缺失则返回 503。演示登录只在请求地址和 `APP_ORIGIN` 都是回环地址时可用，因此通过端口映射访问的容器不能使用演示登录；需要在容器中验证管理流程时，用 `--network host` 并设置 `HOSTNAME=127.0.0.1`（见 `.github/workflows/ci.yml`）。

本地 SSO 可使用相邻 OurTaikoSSO 项目的开发服务，既有配置是 `http://127.0.0.1:8090`；演示管理不依赖它，正式账号不保证存在于本地 SSO。

### 验证矩阵

| 改动范围 | 相关验证 |
| --- | --- |
| 任何代码 | `npm test`：除需要运行中服务的 `test:api` 外的全部测试，均使用临时 SQLite |
| SSO 应用角色与实时撤权 | `npm run test:admins`；需要时用测试身份走完整 SSO 流程 |
| 存储 / 表结构 | `npm run test:storage`（重启持久化、跨进程 CAS、结构版本、校验、会话清理） |
| 重置与备份 | `npm run test:reset`；维护命令与整库备份为 `node tests/manage.test.mjs` |
| 接口整体流程 | 本地 demo 启动后，`TEST_ORIGIN=http://127.0.0.1:5192 npm run test:api` |
| TypeScript / 生产产物 | `npm run typecheck`、`npm run build`、`docker build .` |
| 赛果存档 | `node tests/archive.test.mjs`（已含于 `npm test`）；确认存档页面在构建输出中为静态（○） |
| UI | 手机 390px 视口、五个 tab、独立 `/login`、登录错误 / 退出、比赛详情换人及草稿清空；管理员 / 观众已结束比赛的逐曲记录运行 `node tests/match-summary.test.mjs`；检查控制台，不以构建通过代替浏览器检查 |
| 纯文档 | 核对代码事实、文件链接、命令脚本和差异；不启动服务或操作生产库 |

GitHub Actions（`.github/workflows/ci.yml`）在 PR 和 `main` 上执行 lint、typecheck、`npm test`，并构建镜像、启动演示容器运行 `test:api`。CI 不发布镜像，也不部署。

### 首次部署

第一次部署按[首次部署说明书](DEPLOYMENT.md)操作：在本地迁移数据并构建镜像，再上传到服务器。以下是服务器能访问 Docker Hub、npm 和 GitHub 时，直接在服务器构建的做法。

服务器需要 Docker Engine、Compose v2 和反向代理。在服务器上克隆仓库，然后：

1. `cp .env.docker.example .env && chmod 600 .env`，填写 SSO 客户端 ID 与密钥。
2. 不需要准备数据库，首次启动时自动建立空库。
3. `docker compose up -d --build --wait`，等待健康检查通过。
4. 配置反向代理（以 Nginx / OpenResty 为例），证书按服务器现有方式管理：

```nginx
server {
    listen 80;
    server_name t.ot.sakura-bot.cn;
    return 301 https://$host$request_uri;
}
server {
    listen 443 ssl;
    server_name t.ot.sakura-bot.cn;
    # ssl_certificate / ssl_certificate_key ...
    # 宝塔的 proxy.conf 对所有站点开启缓存，会长期保留更新前的页面。
    proxy_cache off;
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

证书必须包含 `t.ot.sakura-bot.cn` 本身：通配符只匹配一级，`*.sakura-bot.cn` 不覆盖它。服务只支持部署在域名根路径，不支持子路径。

反向代理若自身也运行在容器中，`127.0.0.1` 指向代理容器而不是宿主机，需要使用宿主机网络或让两者加入同一 Docker 网络。容器须能访问 `https://sso.ourtaiko.org` 和 `https://cdn.ourtaiko.org`。

### 更新与回滚

1. 检查差异，确认没有凭证、真实指定曲或私有备份进入 Git；CI 通过后合并 `main`。合并**不会**自动部署。
2. 在服务器仓库目录执行：

```sh
docker compose exec -T app node manage.mjs backup --keep 14
docker tag ourtaiko-tournaments:local ourtaiko-tournaments:previous
git pull --ff-only
docker compose up -d --build --wait
```

3. 核对 `/api/health`、公开赛况、公开曲库、匿名管理拒绝；需要时检查管理员页面。指定曲相关改动还要检查公开 HTML / JavaScript / JSON 是否泄露。
4. 记录实际 commit 及验证结果。

更新时容器会短暂重启。需要回滚时执行 `docker tag ourtaiko-tournaments:previous ourtaiko-tournaments:local && docker compose up -d --no-build --wait`。若新版本升级过表结构（`user_version` 变大），旧镜像会拒绝打开数据库，此时须同时恢复更新前的备份。

## 7. 故障定位

| 现象 | 先检查什么 |
| --- | --- |
| SSO 中设置角色但没权限 | 检查用户稳定 ID、HachiCats Application、Is admin，以及该应用网站令牌权限；不能选择 Fanmade 的角色 |
| 401 | 会话不存在、过期或 SSO token 无效；重新登录，检查 Cookie 与实际域名 |
| 403「请求来源不匹配」 | Origin 与 `APP_ORIGIN` 是否完全一致；是否混用 localhost / 127.0.0.1，是否多写了结尾的 `/` |
| 403「没有管理权限」 | SSO 返回本应用 isAdmin=false 且 username 不在本赛事 organizers / admins；前端按钮状态不作为权限依据 |
| 503「无法验证登录权限」 | 检查 SSO 可用性、现有应用凭据及网站令牌接口权限；不得回退旧管理员名单 |
| 409 | 新录分窗口：同场 / 参赛选手改变需重开本场；若提示「其他比赛正在更新」，保留输入并稍后重试。旧页面仍按整届版本检查，刷新网页升级；不能强制覆盖 |
| 健康检查失败 / 数据库 503 | `docker compose logs app` 中的 `Database unavailable`：数据卷权限（应属 uid 1000）、磁盘空间、数据库版本是否比镜像新 |
| 登录回到站点后报错 | SSO 是否登记了 `<APP_ORIGIN>/api/auth/callback`；容器能否访问 SSO 域名 |
| 赛事接口 503、健康检查正常 | `manage.mjs status` 是否显示 `NOT PROVISIONED` 或 `library MISSING` |
| 曲目显示编号或星级未知 | 上游曲目接口、songID、对应 level 字段与 30 秒缓存；不要编造难度 |
| 已合并但仍是旧内容 | 合并不会自动部署；服务器是否已 `git pull` 并重新 `up -d --build` |
| 重置请求断线 | 先读当前 revision 和赛况，再查备份；存在备份不一定代表重置成功 |
| 指定曲未出现在观众页面 | 该场是否真正开始 / 公布且成绩含指定曲；当前没有独立提前公布按钮 |

错误响应只应给出适合用户查看的信息。服务端不要直接打印私有文档、完整 SSO 异常载荷或 token。

## 8. 历史资料

早期迁移（选手入库、`edition-1` 改名、Atlas 分集合结构）的脚本和执行记录已移除，可在 Git 历史中查看。维护机忽略目录 `.data/migration/`、`.data/centurylink/` 和 `outputs/` 可能仍有当时的私有快照，不随 Git 分发；查不到时先寻找已有私有备份，不能从 demo 推断正式数据。

服务器上还运行 SSO、PostgreSQL、OpenResty 等其他服务，不要清理或改动它们。

## 9. 文档更新约定与参考

改动数据结构、部署入口、环境变量、权限、公布条件、重置或恢复行为时，同步更新本文和相关测试。`README` 保留快速入口，`AGENTS.md` 保留维护约定，具体流程以本文为主，避免重复产生冲突版本。

- [Next.js Route Handlers](https://nextjs.org/docs/app/getting-started/route-handlers)
- [Next.js 自托管](https://nextjs.org/docs/app/guides/self-hosting)
- [SQLite WAL](https://www.sqlite.org/wal.html)

## 10. 赛事平台与共享登录

`/` 是 OurTaiko 赛事目录，条目定义于 `lib/tournaments.ts`。八猫杯页面位于 `/hachicats/20260927`，现为四个页签的静态赛果存档，包含只读比赛详情和总结。页面迁移本身不修改数据库；不改变现有 API 的八猫杯归属。新增赛事必须提供独立的数据读取与服务端权限检查；目录条目本身不会创建赛事或授权。

根布局 `app/layout.tsx` 挂载 `components/auth/sso-context.tsx` 的 `SsoProvider`。所有赛事客户端可调用 `useSSO()` 共享身份、加载 / 错误状态、刷新、SSO 跳转、本地演示登录及退出；页面不再各自查询 session。窗口获得焦点、网络恢复及可见页面每分钟重新验证身份；验证失败保留最近的账号显示并提示重试，管理操作暂停，明确确认会话失效时才清除身份。服务端仍逐请求向 SSO 验证权限。`user.admin` 仍为现有 HachiCats Application 的网站角色，覆盖已登记赛事；赛事专属权限通过 `/access` 计算。

`/login?returnTo=...` 是通用账号页。安全站内路径随 OIDC attempt 存储，成功返回原路径，失败保留返回目标并显示错误；不接受外部地址或认证 / API 循环目标。原 `hachicats_session` Cookie 保留 `Path=/`，兼容已有会话，token 不进入 React Context。SSO callback 保持 `/api/auth/callback`，无需变更现有注册回调。

验证：`npm test`（含迁移后页面依赖图）、`npm run test:admins`（含返回路径及失败回调）、`npm run typecheck`、`npm run lint`、`npm run build`。本地浏览器检查目录 → 八猫杯 → 登录 → 演示登录返回管理页 → 目录共享账号 → 退出，以及手机布局。真实 SSO 成功回调需要配置现有服务后验证；本地演示不替代生产 SSO 验收。

## 11. 赛事作用域

正式赛事 ID 由路径的系列和届次以 `-` 连接（`tournamentId(seriesSlug, edition)`），例如 `/hachicats/20260927` → `hachicats-20260927`。

- `lib/tournaments.ts` 是公开目录；`lib/tournament-scope.ts` 是服务端允许列表，明确绑定 `hachicats-20260927` → 正式 `hachicats-20260927` / 演示 `demo`。赛事、曲库与重置备份的 `tournamentId` 统一使用该正式 ID。
- `lib/tournament-api/` 保存共用处理器。新动态路由先解析已注册赛事，再将同一 scope 传入赛况读写、曲库读取、权限和重置。未知 ID 返回 404，发生在身份验证、数据库读取及初始化之前。旧 API 固定解析为八猫杯，复用这些处理器，因此旧页面仍可工作且与新页面共用 CAS。
- 正式数据、名册 ID、比赛 ID、曲目内部 ID、songID / difficultyIndex、revision 和比赛进度均不因部署而改变。原有 hydration / legacy special 引用展示兼容保持不变；读取不写回数据库。
- 每次管理请求仍实时调用原 SSO introspect；`requireTournamentAdmin` 对已登记赛事采用 SSO isAdmin 与本赛事 organizers / admins 的并集。应用显示名可更改，客户端 ID、Secret、回调和 Cookie 保持兼容。`Viewer.id` 为稳定 SSO 用户 ID；浏览器使用 `/access` 的 `canManage`，同时纳入全局 `user.admin` 和数据库赛事名单授权。同一账号重新验证权限不会卸载编辑器；失效身份或权限错误会停止显示管理 UI。
- 已公布条件、私有比赛鉴权、Origin、matchRevision / revision、CAS 重试、重置前完整备份和版本递增逻辑保持原样。匹配错误 ID 的曲库拒绝服务，不能读取其他赛事配置作为兜底。所有权限和数据错误响应禁止缓存。

验证覆盖：`tests/tournament-scope.test.mjs` 使用临时 SQLite 和伪 SSO / 曲名服务，检查新旧接口响应一致、读前读后赛事和曲库原始字节一致、未知 ID 不发生 I/O、匿名 / 普通用户 / 实时撤权 / SSO 故障 / Origin 拒绝、旧新客户端相互版本冲突，以及相同 match ID 的其他记录不受影响。`tests/songs.test.mjs` 的全部 64 种指定曲公布组合、并发录分、选手管理和重置测试已改为经过实际 scoped route，浏览器依赖测试排除 scope / access / 存储与私有曲库模块。

### 分层 API 地址

标准前缀为 `/api/tournaments/[series]/[edition]`，八猫杯为 `/api/tournaments/hachicats/20260927`，与页面路径保持一致。服务端按目录中的 `seriesSlug` 和 `edition` 精确匹配，解析到内部 ID `hachicats-20260927`，再读取原 `hachicats-20260927` / `demo` 数据；不拼接 URL 参数生成数据库键。未知系列或届次均返回 404。此前未发布的扁平 `/api/tournaments/hachicats-20260927` 路由已移除，最早的单赛事兼容 API 保持原样。

## 12. 从 Vercel + Atlas 切换到服务器

> **决定（2026-12-31）：不迁移 Atlas 数据，新站从空的 SQLite 开始。** 上线时只执行了本节第 5 步。空库下已验证首页、两届存档、相册、OBS 与登录页正常；两届赛事接口返回 503，`status` 显示 `NOT PROVISIONED`，均属预期。第 1–4 步仅在日后需要归档或恢复旧数据时使用；服务启动后数据卷中已有数据库，第 3 步的导入会被拒绝。

**状态：工具已完成并用隔离的 MongoDB 容器与合成数据验证；正式数据尚未迁移。** 迁移对 Atlas 只读，失败可以重来。

前提：Atlas 中两届赛事均为 schemaVersion 3。准备一个包含 `MONGODB_URI`、`MONGODB_DB=tournaments` 的私有环境文件，在能连接 Atlas 且已 `npm ci` 的维护机上执行；这两个变量不需要出现在服务器上。

1. **导出。** 停止录分等写入后，在快照事务中读取除 `sessions` 外的全部集合，写成权限 600 的 EJSON。该文件也是 Atlas 的完整归档（除会话），须妥善保存。

   ```sh
   mkdir -p .data
   node --env-file=<私有环境文件> scripts/atlas/export.mjs .data/atlas-dump.ejson
   ```

2. **转换。** 离线生成一个新的 SQLite 文件，并逐条读回核对；任何缺失或不一致都会中止且不留下文件。核对输出的 revision、选手和比赛数量。`notImported` 列出仅保留在归档中的记录（演示赛事、旧 `admins`、历史迁移归档等）。

   ```sh
   npm run atlas:import -- .data/atlas-dump.ejson .data/tournaments.sqlite
   ```

3. **放入数据卷。** 用 `scp` 传到服务器仓库目录旁的私有位置，在**首次启动服务之前**执行；目标已存在时会拒绝覆盖：

   ```sh
   docker compose build
   docker compose run --rm -T app sh -c 'set -C; cat > /data/tournaments.sqlite' < <tournaments.sqlite 路径>
   docker compose up -d --wait
   docker compose exec -T app node manage.mjs status
   ```

4. **切换域名前核对。** 在服务器上请求 `http://127.0.0.1:3000/api/tournaments/hachicats/20260927` 与 `.../centurylink/20261227`，与 `data/archive/` 中对应存档的 `revision` 比较（八猫杯 168、世纪汇 225）。
5. **启用新域名。** 服务器位于中国大陆，使用已有主域名下的 `t.ot.sakura-bot.cn`，不沿用 `tournaments.ourtaiko.org`（指向大陆服务器需要先为 `ourtaiko.org` 备案）。在 SSO 登记回调 `https://t.ot.sakura-bot.cn/api/auth/callback`；添加 DNS 记录，配置证书与反向代理。用真实账号验证登录、普通账号被拒绝、管理员可读取比赛详情，不要录分或重置。所有用户需要在新域名重新登录。
6. **旧域名（可选）。** 旧域名已停止解析。需要让旧链接继续可用时，在 Cloudflare 添加已开启代理的记录，并保留路径地 302 跳转到新域名，稳定后改为 301。**回退**时恢复旧 DNS 记录指向 Vercel，前提是旧部署与 Atlas 仍保留；新站上已产生的写入不会带回旧站。
7. **收尾。** 稳定运行并确认异地备份后，由用户决定关闭 Vercel 项目与 Atlas 集群；然后删除 `scripts/atlas/`、`tests/atlas-import.test.mjs`、`atlas:import` 脚本、`mongodb` 开发依赖与 `vercel.json`，并精简本节。

`vercel.json` 目前只用来关闭 Vercel 的 Git 自动部署：新代码没有 Atlas 支持，被自动部署会使线上接口失效。Vercel 项目断开仓库连接之前不要删除它。

## 13. SQLite 存储与维护命令

`lib/sqlite.ts` 使用 Node.js 内置的 `node:sqlite`，没有原生依赖。连接在首次请求时打开，一个进程只有一个连接；数据库为 WAL 模式，`busy_timeout` 5 秒，因此维护命令可以与服务同时运行。

- **单写者：** 只运行一个 `app` 容器，数据卷放在本机磁盘，不要使用 NFS 等网络存储。更新时新旧容器短暂重叠不会损坏数据，CAS 仍然有效。
- **整届一行：** 规则计算始终以整届状态为单位，`body` 保存整届 JSON，由 `lib/tournament-schema.ts` 在每次写入前严格校验（引用、重复 ID、版本一致）。校验失败不写入。
- **结构版本：** `PRAGMA user_version` 记录表结构版本，打开数据库时在事务中自动升级；数据库版本高于代码时拒绝打开。修改表结构时在 `migrations` 数组**末尾追加**一项，不要改动已发布的条目，并在 `tests/storage.test.mjs` 增加旧库升级用例。
- **赛事不会被请求创建：** 只有演示记录会自动初始化。

维护命令在服务器上为 `docker compose exec -T app node manage.mjs <命令>`，本地为 `DATABASE_PATH=<路径> npm run manage -- <命令>`：

| 命令 | 作用 |
| --- | --- |
| `status` | 各赛事的 revision、比赛数、曲库是否存在、人员数量 |
| `init <赛事 ID>` | 创建已登记的空赛事；已存在时不改动。赛制未定的赛事（`registration-only`）只保存主办方，不能导入曲库 |
| `library <赛事 ID> <文件\|->` | 首次导入私有曲库；内容不同时拒绝覆盖 |
| `people <赛事 ID> <文件\|-> [--apply --revision N]` | 设置进行中赛事的主办方 / 管理员，默认只预检 |
| `backup [--keep N]` | 在线整库备份 |

命令只接受 `lib/tournaments.ts` 中登记的赛事，不会输出曲目或 username。

## 14. 第二届世纪汇单店赛（CenturyLink，已结束）

**已存档（2026-12-29）：** 赛事于 2026-12-27 结束，14 场全部确认。`/centurylink/20261227` 改为静态页面，从 `data/archive/centurylink-20261227.json`（revision 225）渲染，不再轮询接口，移除登录入口、管理 tab、「正在进行」区与 OBS 链接，最终排名移到对阵图上方。`lib/tournaments.ts` 标记 `archived: true`，目录显示「赛果存档」，OBS 控件显示赛事已结束，`manage people` 不再接受该赛事。存档由以下命令从公开接口生成：

```sh
node scripts/archive-tournament.mjs https://tournaments.ourtaiko.org centurylink 20261227
```

需经代理访问外网的环境加 `NODE_USE_ENV_PROXY=1`。全部 38 个曲目条目赛前已由主办方公开，因此存档包含未实际演奏的决胜曲。数据库中的赛事、曲库、人员和备份未改动；后端接口及 `components/centurylink/` 管理组件保留但没有页面挂载，写接口对有权限的账号依然有效，此后的数据库改动不会反映到存档页面。不手改存档 JSON。

**曲目更正：** 赛后确认的曲目录入错误登记在 `data/archive-corrections.json`（场次、原曲、实际曲目、说明），存档脚本生成时替换该场选曲与逐曲记录中的曲目，比分和胜负不变，并把更正写入存档的 `corrections` 字段；`note` 会公开显示在该场比赛详情中，卡片标「有备注」；更正与公开数据对不上时拒绝生成。目前一项：G10 第 1 首由曲 15 更正为曲 18（现场实际演奏）。涵在 G7 已打过曲 18，按规则同一阶段不能重复，但存档以现场实际为准。数据库仍是原录入，未改动。比分或胜负有误时需先更正数据库再重新存档。

以下除「验证」外描述比赛期间的实时系统，仅供复用时参考。

2026-09-30 更新：0-1 组各 Ban 1 / 各选 1、决赛逐首抽选、全部曲目提前公开。比赛期间按此执行。

页面 `/centurylink/20261227`，赛事 ID `centurylink-20261227`（演示键 `demo-centurylink`），API 前缀 `/api/tournaments/centurylink/20261227`，复用 `/matches/[id]`、`/players`、`/songs`、`/reset`、`/access` 路由，由 `lib/tournament-api/*.ts` 按 `isCenturyLinkScope` 分派到 `lib/tournament-api/centurylink.ts`。赛制依据主办方文档中的正赛部分（海选、刷分赛、Last Chance 不在网站内）。

### 赛制与数据

- 8 位正赛选手，只保存昵称；排位赛每人一首指定曲，分数从高到低确定 1–8 号顺位。首轮 G1 = 1v8、G2 = 2v7、G3 = 3v6、G4 = 4v5。
- 对阵表 `clBracket`（`lib/centurylink.ts`）按赛制表固定 14 场：第一阶段 G1–G6（G5/G6 为 0-1 组，败者第 7–8 名）；第二阶段 G7–G11（G9/G10 败者第 5–6 名，G11 为殿军赛，败者第 4 名）；决赛阶段 G12 胜者组决赛、G13 败者组决赛（败者季军）、G14 总决赛（单场，无重置）。
- 曲库内部 ID `cl-1`…`cl-32` 对应主办方编号 1–32，第一阶段用曲 1–10，第二阶段曲 5–18，决赛阶段曲 19–32（依主办方文档；登记表中的分组标题与此不同，以文档为准）。
- 规则：G1–G6（首轮及 0-1 组）双方各 Ban 1 首、各选 1 首，两首总分；G7–G11 各 Ban 1、各选 1，再加指定曲（G11 为殿军赛指定曲），三首总分；G12–G14 各 Ban 1（G14 胜者组冠军 Ban 2），每次抽 1 首（最多 4 首），可在比赛前连续逐首抽完，不要求先登记比分；逐曲得分，先得 3 分胜（3:0 时无需演奏第四首），2:2 时演奏该场决胜曲。抽曲时自动保存当前比分和新增曲目；第一次抽曲后 Ban 锁定，已抽曲目不能删除、替换或重排。旧版本已保存的四首抽选表仍可继续录分，不自动清空或重新抽选。总分同分从本阶段曲库抽加赛曲。第一、第二阶段内一名选手不能重复游玩同一首（指定曲除外），决赛阶段不限制。「弃权 / 判负」直接指定胜者。
- 存储：与八猫杯相同，整届一行；`body` 带 `format: 'centurylink'`、`players`（`name`、`rankingScore`）、`ranking`（状态、确认的顺位）和 14 场 `matches`（`group: 'main'`、`round` = 阶段、`index` = 场次号）。
- 曲库记录 `song_libraries/centurylink-20261227`：`{ version: 1, format: 'centurylink', songs: [32 × {id, songID, difficultyIndex}], designated: {ranking, stage2, fourth, winnersFinal, losersFinal, grandFinal} }`，结构由 `lib/centurylink-song-library.ts` 校验。真实配置只在忽略目录 `.data/centurylink/` 和数据库中，不写入源码。

### 公开与权限

- 「比赛曲库」页的曲名链接到 `https://wiki.ourtaiko.org/songs/{songID}`（新标签页打开）；主办方已确认全部曲目公开，32 首普通曲及 6 首指定曲 / 决胜曲在开赛前即显示名称、星级和链接。
- 未开始（未公布）的比赛不公开 Ban / 选曲 / 比分；排位分数在第一次保存后公开。指定曲与决胜曲不再根据排位状态或是否使用过滤；匿名访问 `/songs` 即可读取全部 38 个曲目条目，重置也不会隐藏曲目。实际曲目映射仍从数据库读取，不进入源码或前端依赖图；八猫杯的公布过滤规则保持原样。
- 管理权限：沿用 SSO 网站管理员（Is admin），并与数据库 `tournaments/centurylink-20261227` 的 organizers / admins 取并集（第 4 节）。
- 所有写入沿用 Origin、管理员、整届 revision CAS；比赛写入另校验 `matchRevision`，其他场次并发时重放。

### 日常操作

1. 「赛事管理 → 正赛选手」添加 / 改名 / 排序 / 移除选手（最多 8 人）。排位确认后名单锁定，只能改昵称（用于陪跑递补）。
2. 「排位赛」录入分数并保存（即时公开）；同分时用「与下一位交换」按加赛结果排序，再「确认排位并生成首轮对阵」。首轮尚未选曲或开始前可「撤回排位」。
3. 「赛程对阵」管理视图中打开比赛：选机台 → Ban / 选曲 → 生成比赛曲目 → 开始比赛 → 录分 → 确认赛果。G12–G14 完成 Ban 后依次点「抽取第 1 / 2 / 3 / 4 首曲目」，每次自动保存为草稿，可全部抽完再开始比赛，也可在比赛中继续逐首抽选；无需先登记上一首比分。开始比赛后，抽取会一并保存已填比分和抽选结果、向观众显示这一首；达到 3 分后直接确认赛果。同分时加入决胜曲，决胜曲同分再抽加赛曲；这两种新增曲目也会自动保存。
4. 「重置第二届赛事」输入 `重置第二届世纪汇单店赛`：先备份，保留选手昵称，清空排位分数、顺位及全部比赛。

### 初始化

请求不会自动创建正式赛事。需要重建空赛事时运行 `manage init centurylink-20261227` 与 `manage library centurylink-20261227 <私有曲库.json>`；均不覆盖已有数据。已有数据应从 Atlas 迁移（第 12 节），不要用空赛事代替。

### 验证

存档由 `node tests/archive.test.mjs` 校验：按排位分数和 `clBracket` 重放 14 场的参赛者、胜者与最终排名，核对曲目引用、主办方昵称，并确认存档页面不含轮询、SSO 或管理代码。

`node tests/centurylink.test.mjs`（已加入 `npm test`）：排位 / 同分排序、三种比赛类型规则（G5/G6 Ban / 选曲同首轮）、逐首抽曲及 3:0 / 3:1 / 2:2、赛前连续逐首抽完、未录分时继续抽选、禁止批量抽取 / 替换 / 重排、旧四曲表兼容、阶段内不重复、加赛 / 决胜曲、晋级与最终排名、存储结构校验、公开过滤、API 权限与 revision、全部指定曲开赛前的匿名公开访问、重置后仍公开、重置备份。浏览器依赖测试覆盖新页面。原有 UI 验证包含排位录入与确认、G1 Ban / 选曲 / 录分。2026-09-30 在隔离 SQLite、本地生产构建中检查了 G5 Ban / 选曲 / 生成两曲 / 保存草稿、G12 逐首抽曲和比分自动保存、2:2 决胜曲 / 确认赛果 / 晋级、全部 6 首指定曲链接，以及 390px 手机布局（无横向溢出或浏览器错误）。npm test、typecheck、lint、npm run build 均通过。

## 15. 赛事相册

`/gallery` 按赛事展示所有相册：每场赛事一张封面（进入该赛事相册）加一条可横向滑动的胶片条；尚无照片的赛事列在「即将到来」。`/hachicats/20260927/gallery` 为八猫杯相册：全幅封面、可吸顶的章节导航（赛场、对决、颁奖、相聚），每章一张宽幅主图加瀑布流。点击任意照片打开灯箱，支持左右方向键、手机左右滑动、Esc 关闭，并预加载前后两张。入口：首页标题区「浏览赛事」旁的「赛事相册」按钮进入 `/gallery`；首页赛事卡片 → `/hachicats/20260927` → 赛事标题下方的「赛事相册」按钮进入该赛事相册。两个页面都是静态预渲染（○），不读取数据库或接口。

照片原图放在 `public/<系列>/<届次>/`。每场赛事一份清单 `data/gallery/<赛事 ID>.json`：`directory` 指向照片文件夹，`cover` 为封面文件名（必须出现在某个章节中），`chapters` 按顺序列出章节及其照片（`file`、`alt` 替代文本、`caption` 标题）；`width`、`height`、`blurDataURL` 由脚本生成，不要手改。`lib/gallery.ts` 读取并解析清单，赛事名称和日期取自 `lib/tournaments.ts`。`next/image` 按清单尺寸和模糊占位渲染，并由服务自身（sharp）按屏幕宽度优化输出，结果缓存在容器内、重建后重新生成，浏览器不会直接下载原图。

### 添加或调整照片

1. 把照片放进对应文件夹（如 `public/hachicats/20260927/`），文件名保持不变即可。
2. 在该赛事的 JSON 清单中加入 `{ "file": "...", "alt": "...", "caption": "..." }`，放进合适的章节；替代文本描述画面内容。章节第一张作为宽幅主图，建议选横图。
3. 运行 `node scripts/gallery-metadata.mjs data/gallery/<赛事 ID>.json` 补全尺寸与模糊占位（使用 Next.js 自带的 sharp；会处理 EXIF 旋转）。
4. 新赛事：新建清单，在 `lib/gallery.ts` 的 `manifests` 中导入并加入，再创建 `app/<系列>/<届次>/gallery/page.tsx`（参照八猫杯页面）。
5. 运行 `node tests/gallery.test.mjs`（已含于 `npm test`）：检查 `data/gallery/` 下每份清单——文件夹中的每张照片都必须出现且仅出现一次、封面在章节中、替代文本与模糊占位齐全、尺寸与文件一致，且清单已被 `lib/gallery.ts` 加载并有对应页面。再执行 `npm run build`，确认相册路由为静态。

### 验证

桌面与手机 375px 视口检查封面、章节导航、瀑布流、`/gallery` 胶片条滑动及灯箱（方向键、滑动、Esc）；页面不应出现横向滚动。不发布未经主办方同意公开的照片。

## 16. 样式：Tailwind CSS

全站样式已从手写 CSS 迁移为 Tailwind CSS v4 工具类，写在各组件的 `className` 上；`components/gallery/gallery.css` 已删除，`app/globals.css` 不再包含组件样式。

- **断点：** 沿用原来的桌面优先断点，用自定义变体表示：`mobile:` = `max-width: 760px`，`phone:` = `max-width: 640px`。不要换成 Tailwind 默认的 `sm:` / `md:`（移动优先、阈值不同）。
- **主题：** `@theme` 中定义站点色（`primary` 等）、`line` 边框色、相册纸面色板 `g-bg` / `g-surface` / `g-text` / `g-muted` / `g-soft` / `g-accent`，以及相册动画 `animate-gallery-*`。滚动渐显用 `@utility reveal-on-scroll`（`animation-timeline` 必须写在 `animation` 简写之后，工具类排序无法保证，故单独定义）。
- **基础样式：** 字体、链接、按钮过渡与按下效果、焦点环、标题字重等元素规则在 `@layer base`。未分层的 CSS 优先级高于所有工具类，不要在 `globals.css` 中新增未分层规则。
- **共用类：** `components/styles.ts` 导出顶栏、事件头、主 tab、比赛卡片、曲目行、规则卡、比赛详情抽屉、比分表、录分编辑器、选手管理与相册等类组合。用 `cn()` 组合或覆盖；tailwind-merge 会按顺序去重冲突类，后出现的字号类会去掉前面的 `leading-*`。
- **shadcn 组件：** 原来通过全局 `[data-slot=…]` 选择器覆盖的样式（遮罩颜色、抽屉关闭按钮、确认框圆角与阴影、说明文字行高）已直接写进 `components/ui/sheet.tsx`、`alert-dialog.tsx`；`TabsTrigger` 去掉了 `transition-all`，使用站点统一的按钮过渡。
- **测试：** `tests/match-summary.test.mjs` 按结构（`<h4>` 与列表）而不是 CSS 类名检查选曲记录，修改样式不应影响它。

### OurTaiko 太鼓视觉（2026-10-10）

目录、登录、八猫杯存档、世纪汇存档、相册及 OBS 控件统一使用暖白纸面、深棕正文、红蓝强调和圆体。目录首屏使用柔化太鼓背景与两侧装饰贴纸，赛事卡片为桌面双列、手机单列；其他页面保持信息和操作优先。主操作按钮使用深红底、深棕描边和实体底影，辅助按钮采用浅黄 / 浅青；表单、比赛卡片与表格仅使用细分隔线。焦点轮廓为蓝色，按钮位移遵循减少动态效果偏好。

- `app/globals.css` 管理暖色主题及 `g-*` 相册色板，`components/styles.ts` 管理共用组件类组合。相册浏览页改为暖白背景，照片封面保留深色遮罩和白色说明，灯箱仍为独立深色背景。
- `components/site-brand.tsx` / `site-footer.tsx` 复用 OurTaiko 原始品牌图标；八猫杯和世纪汇保留各自的页头身份。OBS 的透明页面背景、只读轮询、轮换和赛况数据逻辑不变，面板改为纸面风格。
- 字体、首页背景、贴纸与品牌图标位于 `public/ourtaiko/`。`app/layout.tsx` 用 `next/font/local` 加载 `ChillRoundF.woff2`，设置 `display: swap`，不调用外部字体服务。保留该目录中的 `NOTICE`、`UPSTREAM-README.md`，站点页脚提供素材致谢；这些文件的来源说明不构成新的素材授权。
- 仅修改展示层，不修改赛事 ID、API、权限、公开数据过滤、存档文件或数据库映射。八猫杯与相册继续静态预渲染。
- 验证时按照 README 启动服务，为本次演示指定独立 `DATABASE_PATH`。检查 320 / 390px 手机、760 / 850px 临界宽度及 1280px 桌面，覆盖目录链接、两届赛事标签、比赛抽屉、登录 / 演示管理、选手编辑、相册章节与灯箱；检查横向溢出、控制台、图片和键盘焦点。用 `npm test`、`npm run typecheck`、`npm run lint`、`npm run build` 验证现有行为及静态路由。

本次本地验证：`npm test`、类型检查、lint 与生产构建通过；已在浏览器检查首页、两届赛事、登录 / 演示管理、相册的桌面与手机布局，320px 管理抽屉可选择长曲名并生成录分栏；赛果详情、相册翻页与 Esc 关闭正常。仅演示库录入排位分数，未连接或修改正式库。部分演示曲目的上游元数据缺失时继续显示编号 / 未知星级提示。未提交、推送或部署；OBS 桌面客户端与真实手机硬件未实测。

### 迁移验证

迁移前后在本地隔离 SQLite 演示服务中，对首页、登录页（登录前后）、八猫杯存档全部 tab、比赛详情、世纪汇全部 tab 及排位 / 曲库 / 指南 / 管理、进行中与已结束比赛详情、录分编辑器（进行中、待开始）、选手编辑表单、重置确认框、两个相册页及灯箱，分别在 1280×900 和 375×812 视口下逐元素比对了约 100 项计算样式（含 `::before` / `::after`）。除以下不可见差异外全部一致：零宽边框的颜色 / 线型、Tailwind 阴影栈中的透明层、相册动画 keyframes 改名、灯箱中仅供读屏的标题获得 `sr-only` 的 −1px 外边距。悬停 / 焦点等交互状态未逐项比对，按原 CSS 逐条转写。

## 17. OBS 对阵控件

入口为 `/<系列>/<日期>/obs`，由 `app/[series]/[edition]/obs/page.tsx` 按赛事目录和服务端注册表校验；未知系列或届次返回 404。目前两场赛事均已存档，页面不再提供控件链接。页面无需登录，没有管理操作；不增加写入接口或修改赛事数据。

### OBS 使用

1. 添加「浏览器」来源，网址填 `https://tournaments.ourtaiko.org/centurylink/20261227/obs`（需发布此版本后使用）。
2. 建议来源宽 **960**、高 **720**；可按直播画面调整尺寸、缩放或裁剪，多首加赛时适当增加高度。页面外背景透明，卡片为深色半透明背景，无顶栏或登录按钮。
3. 管理员在原赛事页面点击「开始比赛」后，控件自动显示已公布且 `status=live` 的对阵。仅保存草稿不显示，确认赛果后移出轮换。

### 行为与数据边界

- 展示机台、组别 / 阶段、场次、双方昵称、比赛曲目（难度 / 星级）、逐曲比分及当前总分；世纪汇决赛阶段展示胜曲数，使用既有 `clPoints` 规则。未录入分数显示「—」，真实 0 分保留。
- 多场按机台、场次编号排序，每 **3 秒**切换一场，**500ms** 交叉淡入淡出；单场保持显示。轮换计时独立于比分同步，仅场次列表变化时重建，避免轮询不断将画面切回第一场。卡片高度取当前所有场次的最大高度，减少轮换跳动。
- `components/obs/use-obs-feed.ts` 匿名请求既有公开赛况 API；一次同步完成后等待 3 秒再发起，避免请求重叠。公开曲库每 30 秒刷新，出现未知曲目引用时立即补取；每次请求 10 秒超时。曲库失败不丢弃已读取的赛况。
- 赛况连接失败时保留上次画面并明确提示「同步中断 · 显示上次赛况」，自动重试；首次连接失败显示重连状态。无进行中对阵时显示等待下一场。
- `lib/tournaments.ts` 的 `archived` 标记控制存档行为：八猫杯和世纪汇的 `/obs` 均显示赛事已结束，不请求赛事 / 曲库接口，不恢复存档页轮询。根布局仍保留共享账号状态查询，控件不依赖其结果。
- `lib/obs-matches.ts` 仅转换公开赛况；客户端不导入数据库 / 私有曲库，也不调用管理比赛详情。新增赛事时须明确存档状态，并在 OBS 转换器中接入其赛制；仅加目录项不能启用后端。

### 验证

`node tests/obs.test.mjs`（已加入 `npm test`）覆盖公布 / 进行中筛选、机台顺序、输入不变、总分 / 胜曲数、缺失比分与曲名、姓名转义、结束移出和存档空态；`tests/song-boundaries.test.mjs` 包含 OBS 客户端依赖图。执行 typecheck、lint、`npm run build`，再在本地演示服务验证匿名访问、无 / 单 / 多场、3 秒轮换与淡入淡出、比分更新、新增 / 结束场次、断线恢复、未知路径 404、存档不轮询，以及 960px / 375px 下无横向溢出或浏览器错误。使用合成测试对阵，不操作正式赛事。

2026-10-01 本地验证：npm test、typecheck、lint、npm run build 全部通过。生产构建配合独立 SQLite 演示库，通过实际 API 创建、录分、结束测试对阵，浏览器测得轮换间隔约 3000ms 且存在中间透明度；检查了新场次自动出现、单场保持、全场结束后的等待、断线保留画面及恢复、未知地址 404、存档零赛事请求。960×720 与 375×812 下无横向溢出，未捕获浏览器运行错误。尚未在 OBS 桌面客户端实测；以上仅代表本地验证，生产发布须另行确认。本地演示曲库有缺失的上游元数据，已确认会显示编号 / 未知星级及提示。

## 18. 报名

2026-12-31 上线（提交 `4fe0063`，数据库 `user_version` 为 2，服务凭据已填入服务器 `.env`）。两届旧赛事均已存档；`hachicats-20270124` 已上线（提交 `424a74d`），报名由主办方开放，见第 19 节。Sakura 的 rating 接口（Viewer 1.36.2）已用一个真实账号在服务器上直接请求核对过数值，网站容器也能用凭据访问；维护者已用真实账号在正式网站走过登录、报名和获取 rating，确认正常。改为只记录账号 ID、昵称实时取自 SSO 的版本（提交 `da2ccdc`）于北京时间 2027-01-01 上线，网站凭据可调用 `lookup-by-id`；报名列表的审核状态筛选（提交 `2281bbd`）于 2027-01-02 上线，当时正式库的 27 条报名都能从 SSO 查到昵称。

### 使用

入口为 `/<系列>/<日期>/register`，按赛事目录和服务端注册表校验，未知赛事返回 404。首页只给未存档的赛事显示「报名」按钮。已存档赛事一律不接受报名或修改，因此两届旧赛事不受影响；新赛事按 README「新赛事接入」登记、初始化后才能使用；赛制未定时也可以先只开放报名。

- **主办方**（该赛事的管理员）在同一页面底部设置开关、报名码、截止时间和说明，并审核报名。报名列表可按「全部 / 待审核 / 已审核」筛选，已审核包括已通过和未通过。报名默认关闭。截止后选手不能再提交、修改、获取 rating 或撤回，主办方仍可审核。
- **报名码**由主办方设置并在赛事群公布，新报名须填写；不区分大小写和全角 / 半角。留空表示不需要。只有首次提交（包括撤回后重新报名）要填，更换报名码不影响已报名的选手。同一账号 10 分钟内填错 10 次后暂停尝试；计数在内存中，重启清零。报名码只返回给管理员，公开接口只说明是否需要；不要写进报名说明或仓库。
- **选手**用 OurTaiko 账号登录，每个账号每届只能报名一次。修改备注或重新获取 rating 后，状态回到「待审核」。撤回会删除该份资料。
- **昵称**不能填写，也不保存：报名只记录 OurTaiko 账号 ID。选手看到的是当前登录账号的昵称；主办方列表每次读取时用账号 ID 向 SSO 查询（`/internal/v1/users/lookup-by-id`，每次最多 100 个，不缓存，需要应用权限「允许用户资料查询」）。选手在[账号中心](https://sso.ourtaiko.org/profile/)改名后随即更新，不影响审核状态。SSO 查询失败或账号已停用时显示「昵称无法获取」和账号 ID，仍可审核。
- 通过审核**不会**自动写入正式名册，名册仍按第 5 节维护。

### Rating

- 选手和主办方都不能填写 rating；数值只由服务器从 Sakura Taiko Viewer 读取，口径为「A · 完整原始 V2」，约定见 [SAKURA-RATING-API.md](SAKURA-RATING-API.md)。
- 只查询当前登录并经 SSO 验证的本人，由本人点击并看过说明后触发。返回的 `id` 或 `model` 与预期不符时拒绝采用，保留原有资料。
- 四位小数的原值保存在报名资料中，页面显示两位。
- 不核实成绩真实性：以往 rating 也由选手自己填写。`source` 只作标注，`manual` 显示「手动录入成绩」，与同步成绩同样使用；`sync` 也不保证成绩没有在 Viewer 编辑过。
- 选手第一次使用前，须在 Viewer 关联 OurTaiko 账号、允许读取 rating 并绑定鼓众 ID，页面上有对应链接。
- `model` 固定为 `v2`（`lib/sakura-rating.server.ts`）。Sakura 更换模型会使用新的值，须先双方确认再改代码。
- 两个 `SAKURA_*` 变量缺任何一个时，报名照常可用，rating 显示「待获取」。

### 数据边界

报名列表、用户 ID、备注、审核留言和报名码只返回给管理员；选手只能读到自己的一份。日志只记录错误类型，不记录用户 ID 或凭据。备份包含报名资料，按私有数据保管。

### 本地模拟与验证

```sh
node scripts/mock-sakura-rating.mjs
```

```sh
DEMO_MODE=true APP_ORIGIN=http://127.0.0.1:5192 DATABASE_PATH=.data/local-demo.sqlite \
  SAKURA_SERVICE_ID=mock SAKURA_SERVICE_KEY=mock \
  SAKURA_RATING_MOCK_URL=http://127.0.0.1:5999/ npm run dev -- --hostname 127.0.0.1 --port 5192
```

登录页选「体验演示管理模式」后打开报名页，同一演示身份可同时扮演选手和主办方。模拟接口依次返回未授权、同步成绩、手动成绩、暂不可用。演示模式只会请求本机的模拟地址，正式模式只会请求 Viewer，`SAKURA_RATING_MOCK_URL` 在正式模式下无效。

`node tests/registration.test.mjs`（已加入 `npm test`）覆盖权限、输入校验、版本冲突、截止与撤回、审核、昵称的来源与查询失败、rating 的来源与各种失败、演示与正式隔离；`tests/storage.test.mjs` 覆盖旧库升级。

### 上线注意

此版本把 `user_version` 从 1 升到 2，更新前必须备份；回滚到旧镜像须同时恢复该备份（第 6 节）。

## 19. “八猫杯”2027·冬季赛（报名阶段）

赛事 ID 为 `hachicats-20270124`，页面 `/hachicats/20270124`，2026-12-31 上线，目前只有赛事介绍和报名（`registration-only`）。赛事记录已创建并配置一位主办方，增加主办方用 `people` 命令，须写出完整名单。2027 年 1 月 1 日开始报名，1 月 11 日公布分组与曲库，1 月 24 日 12:00 比赛。报名须填写主办方在赛事群公布的报名码，开放报名前先在报名设置中填好。

已确认的规则（2026-12-31）：

- 四组：暹罗、狸花、布偶、猞猁，由主办方按 rating 划分。报名功能没有组别选项，赛事页也暂不写分组和公布安排。
- 某组超过 16 人时，rating 前 14 名直接进入正赛，其余选手打一首指定曲争夺 2 个名额。
- 每组 rating 前四为种子，随机分到四个四分之一区；12 人及以下时种子首轮轮空，其他选手随机落位。
- 每位选手选 2 首，再由双方各从对手所选的 2 首中选 1 首。结果与第一届「各禁对手 1 首」相同，未被选中的即为禁用曲目，不参与后续抽取。
- 双方选到同一首时只打一次，另抽一首；总分相同时加抽一首。
- 16 进 8 和 8 进 4 中，rating 低于对手 0.50 及以上者先攻，否则猜拳。与第一届相同，按两位小数比较。
- 季军赛和决赛增加一首指定曲。指定曲公布前不得写入仓库。
- 上届冠、亚军参赛时可各加一首自选曲，不参赛或弃权则顺延至季军、殿军。上届冠、亚军以存档为准：暹罗组榕、盐汽水，狸花组 bebenk、97，布偶组露露、pkdkar。

尚未实现：主办方分组、公布分组与曲库、第四组、预选赛、种子抽签、自选曲（现有曲库结构固定每组 12 首）、对阵与录分。报名截止时间待主办方确定。
