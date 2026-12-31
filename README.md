# OurTaiko Tournaments

太鼓赛事平台：`/` 为赛事目录，`/login` 为共享账号入口。第一届八猫杯已于 2026-09-27 结束，`/hachicats/20260927` 现为静态赛果存档，数据来自 `data/archive/hachicats-20260927.json`，不再读取赛事数据库或赛况接口；主办方昵称直接保存在静态文件中。

比赛期间使用的实时管理系统（三组单败淘汰、两台并行比赛、选曲与 Ban、手动录分、自动晋级、轮空、选手管理及重置）的后端接口、数据库存储和管理组件仍保留在仓库中，但目前没有页面挂载管理界面。

赛事相册位于 `/gallery`（按赛事浏览），八猫杯相册位于 `/hachicats/20260927/gallery`；照片在 `public/hachicats/20260927/`，照片描述与章节在 `data/gallery/hachicats-20260927.json`（由 `lib/gallery.ts` 读取），添加方法见维护手册第 15 节。

第二届世纪汇单店赛（CenturyLink）为 8 人双败正赛，已于 2026-12-27 结束。`/centurylink/20261227` 现为静态赛果存档，数据来自 `data/archive/centurylink-20261227.json`，包含最终排名、完整对阵、排位赛、曲库与赛事规则，不再轮询接口或提供管理功能；比赛期间的后端与管理组件仍保留在仓库中，详见维护手册第 14 节。

报名页位于 `/<系列>/<日期>/register`：选手登录报名，只记录 OurTaiko 账号 ID，昵称实时取自 SSO；rating 由服务器从 Sakura Taiko Viewer 读取，主办方在同一页面设置和审核；已存档赛事不接受报名。使用与边界见维护手册第 18 节。

OBS 对阵控件位于 `/<系列>/<日期>/obs`，例如 `/centurylink/20261227/obs`。目前两场赛事均已存档，控件只显示「赛事已结束」；以下为进行中赛事的行为。在 OBS 添加「浏览器」来源并填写完整网址，建议宽 960、高 720，背景透明，无需登录。已公布且进行中的对阵按机台排序，多场每 3 秒轮换、500ms 淡入淡出；单场固定显示，无比赛时显示等待状态。使用与验证见维护手册第 17 节。

- 正式网站：`https://t.ot.sakura-bot.cn`（2026-12-31 上线）。旧域名 `tournaments.ourtaiko.org` 的 DNS 记录已由维护者删除。
- 运行方式：一个 Docker 容器（Next.js 同时提供页面与 API）+ SQLite 单文件数据库，登录使用既有 OurTaiko SSO。旧数据留在 Atlas，决定不迁移，见维护手册第 12 节。
- 首次部署：[部署说明书](docs/DEPLOYMENT.md)。
- 维护入口：[维护手册](docs/MAINTENANCE.md)；Codex / 其他代码助手先读 [AGENTS.md](AGENTS.md)。

## 数据和代码在哪里

| 内容 | 位置 |
| --- | --- |
| 页面、对阵图、管理表单 | `app/page.tsx`（目录）、`app/hachicats/20260927/page.tsx`（八猫杯存档）、`app/centurylink/20261227/page.tsx`（世纪汇存档）、`components/` |
| 赛果存档 | `data/archive/hachicats-20260927.json`、`data/archive/centurylink-20261227.json`，由 `scripts/archive-tournament.mjs` 从公开接口生成 |
| 后端 HTTP 接口 | `app/api/tournaments/[series]/[edition]/**/route.ts`、`lib/tournament-api/`（世纪汇在 `centurylink.ts`） |
| 赛事 ID 与后端作用域 | `lib/tournament-scope.ts`（八猫杯 → `hachicats-20260927` / `demo`；世纪汇 → `centurylink-20261227` / `demo-centurylink`；八猫杯 2027 冬季赛 → `hachicats-20270124` / `demo-hachicats-20270124`） |
| 世纪汇赛制与规则 | `lib/centurylink.ts`（对阵表、公开过滤）、`lib/centurylink-rules.ts`（服务端校验）、`lib/centurylink.server.ts`（读写与曲库） |
| 比赛规则、晋级与持久化 | `lib/rules.ts`、`lib/tournament.ts`、`lib/store.ts` |
| 选手姓名、初始出场序号、rating | SQLite `tournaments.body`（整届状态） |
| 正式曲库与指定曲 | SQLite `song_libraries`，按赛事 ID |
| 正式比分与比赛进度 | SQLite `tournaments.body`（整届状态） |
| 管理员权限 | SSO 本站 Is admin，或数据库赛事记录中的 organizers / admins（SSO username） |
| 赛事主办方与管理员 | 进行中赛事：SQLite `tournaments.people`（username）；已结束赛事：`data/archive/<赛事 ID>.json`的 organizerNames（仅昵称） |
| 登录会话、重置备份 | SQLite `sessions`、`tournament_backups` |
| 部署与维护命令 | `Dockerfile`、`compose.yaml`、`scripts/manage.ts` |

曲名与星级从 OurTaiko 曲目接口获取。八猫杯未公布的指定曲不进入公开 API 或浏览器代码；世纪汇全部曲目已由主办方公开，指定曲与决胜曲在赛前即可查看。实际曲库仍从数据库读取，配置不要提交进 Git。旧 Git 历史曾保存过指定曲，当前移除不代表历史已清除。

## 界面维护

全站采用 OurTaiko 太鼓视觉：暖白纸面、深棕描边、红蓝强调与圆体。共用样式在 `components/styles.ts`，主题在 `app/globals.css`；素材及来源说明在 `public/ourtaiko/`。相册浏览页使用纸面风格，灯箱保持深色。验证方法见维护手册第 16 节。

## 本地开发

推荐 Node.js 24；项目最低要求 Node.js 22.13。以下命令从本仓库根目录执行，使用独立 SQLite 演示库，不需要生产数据库或 SSO 凭证：

```sh
npm ci
DEMO_MODE=true APP_ORIGIN=http://127.0.0.1:5192 DATABASE_PATH=.data/local-demo.sqlite \
  npm run dev -- --hostname 127.0.0.1 --port 5192
```

访问 `http://127.0.0.1:5192`。八猫杯与世纪汇页面都是静态存档，不依赖数据库；接口（如 `/api/tournaments/hachicats/20260927`）仍读取本地 SQLite 演示库，首次访问自动初始化。`127.0.0.1` 与 `localhost` 不要混用。

## 常用验证

```sh
npm test
npm run lint
npm run typecheck
npm run build
docker build -t ourtaiko-tournaments:local .
```

本地演示服务运行时，另外执行：

```sh
TEST_ORIGIN=http://127.0.0.1:5192 npm run test:api
```

按改动范围选择验证；纯文档修改只核对事实、路径、链接与命令，不需要运行应用测试。PR 会在 GitHub Actions 中执行同样的检查，并对构建出的镜像运行接口测试。

## 服务器部署

需要 Docker Engine、Compose v2 和处理 TLS 的反向代理：

```sh
cp .env.docker.example .env && chmod 600 .env   # 填写 SSO 客户端 ID 与密钥
docker compose up -d --build --wait
```

容器只监听宿主机 `127.0.0.1:3000`，数据保存在命名卷中。首次启动时自动建立空数据库，不迁移 Atlas 旧数据。首次部署、反向代理、迁移、更新回滚、备份恢复都以 [维护手册](docs/MAINTENANCE.md) 第 5、6、12、13 节为准。合并 `main` 不会自动部署。

## 新赛事接入

在 `lib/tournaments.ts` 添加公开目录条目，并为赛事建立独立页面。根布局已经挂载 `SsoProvider`；客户端通过 `useSSO()`（`components/auth/sso-context.tsx`）读取 `user/loading/error/busy/demoAllowed`，调用 `login(returnTo)`、`logout()`、`loginDemo()` 和 `refresh()`。账号入口使用 `loginHref(returnTo)`，SSO 成功或失败会保留安全的站内返回路径。

前端通过 `useTournamentAccess(tournamentId)` 获取赛事权限；服务端每次管理请求调用 `requireTournamentAdmin`。原 HachiCats Application 的 isAdmin 作为网站管理员角色，覆盖所有已登记赛事；每场赛事再与其主办方、额外管理员名单取并集。可以将客户端显示名改为 OurTaikoTournament，ID、Secret 和 callback 无需改变。

八猫杯公共 ID 为 `hachicats-20260927`，新 API 前缀为 `/api/tournaments/hachicats/20260927`，后缀有 `/matches/[id]`、`/players`、`/songs`、`/reset`、`/access`。`lib/tournament-scope.ts` 使用 `hachicats-20260927` 数据和曲库（演示为 `demo`），不会复制、重置或重写赛事。旧 `/api/tournament`、`/api/matches`、`/api/players` 和 `/api/songs` 保留为八猫杯兼容入口，共用同一组处理器和 revision 校验。

**赛制未定、先开放报名的赛事：** 在 `lib/tournament-scope.ts` 把 `format` 设为 `registration-only`，页面使用 `components/registration/upcoming-event.tsx`。上线后用 `init` 创建记录、`people` 配置主办方，不需要曲库。对阵、曲库、选手、重置接口和 OBS 控件一律返回 404，不会套用其他赛事的规则。`hachicats-20270124`（“八猫杯”2027·冬季赛）目前属于这种情况。赛事 ID 会成为数据库键，上线后不能再改。赛制完成后把已有记录换成正式赛制的命令还没有实现。

添加下一场赛事需要在服务端注册独立数据键、规则格式，并用维护命令 `init`、`library`、`people` 显式创建赛事、导入曲库和配置 `organizers` / `admins`；仅添加目录卡片不会启用后端。未注册 ID（包括旧存储键 `edition-1` / `demo`）一律返回 404，不会初始化数据。目前接入两种赛制：八猫杯单败（`hachicats-single-elimination`）和世纪汇双败（`centurylink-double-elimination`）；各 API 处理器按 `isCenturyLinkScope` 分派。尚无通用建赛或赛事人员编辑后台。

## 主办方与赛事管理员

进行中赛事的主办方与额外管理员保存在数据库赛事记录的 `organizers`、`admins` 数组，值为 SSO username（精确区分大小写）。不再从赛事配置文件读取。

管理权限为 `SSO isAdmin || organizers.includes(username) || admins.includes(username)`。主办方自动有本赛事管理权限。网站管理员仍来自原 HachiCats Application 的实时身份查询。数据库名单变化在下次请求生效，无需重新部署。

进行中赛事详情只显示 SSO 昵称；查询失败显示加载失败与重试，绝不回退 username。需要 SSO 支持 独立的 `/internal/v1/users/lookup-by-username` 接口 及本站 Application 的资料查询权限。已结束赛事改用 `data/archive/<赛事 ID>.json` 的 `organizerNames`，不查数据库或 SSO，也不保存账号及管理员名单。八猫杯静态主办方为「涵涵、鵺」，世纪汇为「社畜」。

已有赛事补充 / 调整人员使用维护命令 `manage people`：默认只预检，写入需提供当前 revision，事务内备份旧名单后按版本更新；不重置比赛。具体命令见维护手册第 4 节。
