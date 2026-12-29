# OurTaiko Tournaments

太鼓赛事平台：`/` 为赛事目录，`/login` 为共享账号入口。第一届八猫杯已于 2026-09-27 结束，`/hachicats/20260927` 现为静态赛果存档，数据来自 `data/archive/hachicats-20260927.json`，不再读取赛事数据库或赛况接口；主办方昵称直接保存在静态文件中。

比赛期间使用的实时管理系统（三组单败淘汰、两台并行比赛、选曲与 Ban、手动录分、自动晋级、轮空、选手管理及重置）的后端接口、Atlas 存储和管理组件仍保留在仓库中，但目前没有页面挂载管理界面。

赛事相册位于 `/gallery`（按赛事浏览），八猫杯相册位于 `/hachicats/20260927/gallery`；照片在 `public/hachicats/20260927/`，照片描述与章节在 `data/gallery/hachicats-20260927.json`（由 `lib/gallery.ts` 读取），添加方法见维护手册第 15 节。

第二届世纪汇单店赛（CenturyLink）为 8 人双败正赛，已于 2026-12-27 结束。`/centurylink/20261227` 现为静态赛果存档，数据来自 `data/archive/centurylink-20261227.json`，包含最终排名、完整对阵、排位赛、曲库与赛事规则，不再轮询接口或提供管理功能；比赛期间的后端与管理组件仍保留在仓库中，详见维护手册第 14 节。

OBS 对阵控件位于 `/<系列>/<日期>/obs`，例如 `/centurylink/20261227/obs`。目前两场赛事均已存档，控件只显示「赛事已结束」；以下为进行中赛事的行为。在 OBS 添加「浏览器」来源并填写完整网址，建议宽 960、高 720，背景透明，无需登录。已公布且进行中的对阵按机台排序，多场每 3 秒轮换、500ms 淡入淡出；单场固定显示，无比赛时显示等待状态。使用与验证见维护手册第 17 节（本地实现，尚未发布）。

- 正式网站：[tournaments.ourtaiko.org](https://tournaments.ourtaiko.org)
- 生产：Next.js / Vercel + MongoDB Atlas，登录使用既有 OurTaiko SSO。
- 维护入口：[维护手册](docs/MAINTENANCE.md)；Codex / 其他代码助手先读 [AGENTS.md](AGENTS.md)。

## 数据和代码在哪里

| 内容 | 位置 |
| --- | --- |
| 页面、对阵图、管理表单 | `app/page.tsx`（目录）、`app/hachicats/20260927/page.tsx`（八猫杯存档）、`app/centurylink/20261227/page.tsx`（世纪汇存档）、`components/` |
| 赛果存档 | `data/archive/hachicats-20260927.json`、`data/archive/centurylink-20261227.json`，由 `scripts/archive-tournament.mjs` 从公开接口生成 |
| 后端 HTTP 接口 | `app/api/tournaments/[series]/[edition]/**/route.ts`、`lib/tournament-api/`（世纪汇在 `centurylink.ts`） |
| 赛事 ID 与后端作用域 | `lib/tournament-scope.ts`（八猫杯 → `hachicats-20260927` / `demo`；世纪汇 → `centurylink-20261227` / `demo-centurylink`） |
| 世纪汇赛制与规则 | `lib/centurylink.ts`（对阵表、公开过滤）、`lib/centurylink-rules.ts`（服务端校验）、`lib/centurylink.server.ts`（读写与曲库） |
| 比赛规则、晋级与持久化 | `lib/rules.ts`、`lib/tournament.ts`、`lib/store.ts` |
| 选手姓名、初始出场序号、rating | MongoDB `tournament_participants`，按 `tournamentId` 关联 |
| 正式曲库与指定曲 | MongoDB `song_libraries`，文档 `hachicats-20260927` |
| 正式比分与比赛进度 | MongoDB `matches`，按 `tournamentId` 关联 |
| 管理员权限 | SSO 本站 Is admin，或数据库赛事文档中的 organizers / admins（SSO username） |
| 赛事主办方与管理员 | 进行中赛事：MongoDB `tournaments.organizers` / `admins`（username）；已结束赛事：`data/archive/<赛事 ID>.json`的 organizerNames（仅昵称） |
| 登录会话、重置备份 | MongoDB `sessions`、`tournament_backups`；旧 `admins` 仅留存回退 |

曲名与星级从 OurTaiko 曲目接口获取。八猫杯未公布的指定曲不进入公开 API 或浏览器代码；世纪汇全部曲目已由主办方公开，指定曲与决胜曲在赛前即可查看。实际曲库仍从数据库读取，配置不要提交进 Git。旧 Git 历史曾保存过指定曲，当前移除不代表历史已清除。

## 界面维护

全站采用 OurTaiko 太鼓视觉：暖白纸面、深棕描边、红蓝强调与圆体。共用样式在 `components/styles.ts`，主题在 `app/globals.css`；素材及来源说明在 `public/ourtaiko/`。相册浏览页使用纸面风格，灯箱保持深色。视觉改造当前仅为本地实现，验证方法见维护手册第 16 节。

## 本地开发

推荐 Node.js 24；项目最低要求 Node.js 22.13。以下命令从本仓库根目录执行，使用独立 SQLite 演示库，不需要生产数据库或 SSO 凭证：

```sh
npm ci
MONGODB_URI='' MONGODB_DB='' VERCEL='' DEMO_MODE=true \
  APP_ORIGIN=http://127.0.0.1:5192 DATABASE_PATH=.data/local-demo.sqlite \
  npm run dev -- --hostname 127.0.0.1 --port 5192
```

访问 `http://127.0.0.1:5192`。八猫杯与世纪汇页面都是静态存档，不依赖数据库；接口（如 `/api/tournaments/hachicats/20260927`）仍读取本地 SQLite 演示库，首次访问自动初始化。`127.0.0.1` 与 `localhost` 不要混用。

## 常用验证

```sh
npm test
npm run test:admins
npm run test:storage
npm run test:reset
npm run typecheck
npm run build
```

本地演示服务运行时，另外执行：

```sh
TEST_ORIGIN=http://127.0.0.1:5192 npm run test:api
```

按改动范围选择验证；纯文档修改只核对事实、路径、链接与命令，不需要运行应用测试。Atlas 集成测试的使用条件见维护手册。

## 生产更新

GitHub `OurTaiko/OurTaikoTournaments` 的 `main` 分支连接 Vercel 项目 `vanillaaaa/tournaments`。推送后自动构建 `npm run build`，前端与后端一起部署。需确认部署 Ready、正式域名对应新版本，再验证公开页面与相关接口。

管理员设置、曲库维护、重置 / 恢复、备份、故障定位和历史迁移工具，都以 [维护手册](docs/MAINTENANCE.md) 为准。

## 新赛事接入

在 `lib/tournaments.ts` 添加公开目录条目，并为赛事建立独立页面。根布局已经挂载 `SsoProvider`；客户端通过 `useSSO()`（`components/auth/sso-context.tsx`）读取 `user/loading/error/busy/demoAllowed`，调用 `login(returnTo)`、`logout()`、`loginDemo()` 和 `refresh()`。账号入口使用 `loginHref(returnTo)`，SSO 成功或失败会保留安全的站内返回路径。

前端通过 `useTournamentAccess(tournamentId)` 获取赛事权限；服务端每次管理请求调用 `requireTournamentAdmin`。原 HachiCats Application 的 isAdmin 作为网站管理员角色，覆盖所有已登记赛事；每场赛事再与其主办方、额外管理员名单取并集。可以将客户端显示名改为 OurTaikoTournament，ID、Secret 和 callback 无需改变。

八猫杯公共 ID 为 `hachicats-20260927`，新 API 前缀为 `/api/tournaments/hachicats/20260927`，后缀有 `/matches/[id]`、`/players`、`/songs`、`/reset`、`/access`。`lib/tournament-scope.ts` 使用 `hachicats-20260927` 数据和曲库（演示为 `demo`），不会复制、重置或重写赛事。旧 `/api/tournament`、`/api/matches`、`/api/players` 和 `/api/songs` 保留为八猫杯兼容入口，共用同一组处理器和 revision 校验。

添加下一场赛事需要在服务端注册独立数据键、规则格式，在数据库赛事文档中配置 `organizers` / `admins`，并显式准备其名册和曲库；仅添加目录卡片不会启用后端。未注册 ID（包括旧存储键 `edition-1` / `demo`）一律返回 404，不会初始化数据。目前接入两种赛制：八猫杯单败（`hachicats-single-elimination`）和世纪汇双败（`centurylink-double-elimination`）；各 API 处理器按 `isCenturyLinkScope` 分派。尚无通用建赛或赛事人员编辑后台。

## 主办方与赛事管理员

进行中赛事的主办方与额外管理员保存在 MongoDB `tournaments` 对应文档的 `organizers`、`admins` 数组，值为 SSO username（精确区分大小写）。不再从赛事配置文件读取。

管理权限为 `SSO isAdmin || organizers.includes(username) || admins.includes(username)`。主办方自动有本赛事管理权限。网站管理员仍来自原 HachiCats Application 的实时身份查询。数据库名单变化在下次请求生效，无需重新部署。

进行中赛事详情只显示 SSO 昵称；查询失败显示加载失败与重试，绝不回退 username。需要 SSO 支持 独立的 `/internal/v1/users/lookup-by-username` 接口 及本站 Application 的资料查询权限。已结束赛事改用 `data/archive/<赛事 ID>.json` 的 `organizerNames`，不查数据库或 SSO，也不保存账号及管理员名单。八猫杯静态主办方为「涵涵、鵺」，世纪汇为「社畜」。

已有赛事补充 / 调整人员使用 `scripts/set-tournament-people.mjs`：默认只读预检，写入需提供当前 revision，事务内备份元信息后按版本更新；不重置比赛。具体命令与发布状态见维护手册第 4 节。

## MongoDB 数据库配置

目标为 OurTaiko Atlas 集群中的 `tournaments` 数据库。后端 `lib/mongodb.ts` 使用服务端环境变量 `MONGODB_DB=tournaments` 选择数据库，`MONGODB_URI` 继续指向原集群。Vercel Production 环境也需要设置此值并重新部署；本地 `.env.local` 不会同步至 Vercel。

集合仍为 `tournaments`、`song_libraries`、`sessions`、`tournament_backups`，第一届八猫杯文档键改为 `hachicats-20260927`。本次配置修改不搬迁数据；目标库应已包含原有集合和记录，连接账号需具有目标库读写权限。

赛事 ID 统一由 `tournamentId(seriesSlug, edition)` 生成：`/系列/YYYYMMDD` → `系列-YYYYMMDD`。已有 `edition-1` 需要执行 `scripts/migrate-tournament-id.mjs` 的事务迁移，详见维护手册；发布代码不会自动搬迁数据。

## Atlas 原生结构（schemaVersion 3）

赛事元信息保存在 `tournaments`，名册在 `tournament_participants`，比赛、比分、选曲及 Ban 在 `matches`。正式赛事记录不再存放 JSON 字符串 `body`。读写由 `lib/mongo-tournaments.ts` 维护快照一致性、整届版本 CAS 和多文档事务；私有曲库仍独立保存。SQLite 和现有规则使用的字符串 DTO 只保留在适配层，不再是 Atlas 的赛事存储格式。

迁移直接从旧 body 到最终分集合结构，无中间原生单文档阶段。操作和恢复约定见维护手册第 13 节；此前规划中的两步发布路线已由本次用户要求取代。
