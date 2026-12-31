# 接口约定：按 OurTaiko 用户 ID 查询 rating

状态：**接口已在 Viewer 上线（当前 1.36.2），服务凭据已签发，并用一个真实账号核对过：返回值与 Viewer 的「A · 完整原始 V2」一致。赛事网站一侧已于 2026-12-31 上线，还没有选手从报名页获取过。** 确认情况见第 4 节。

## 1. 要解决什么

OurTaiko 赛事网站（`https://t.ot.sakura-bot.cn`）希望选手报名时直接带出自己在 Sakura Taiko Viewer 的 rating，用于显示和判断先攻，不再手工填写。

选手用 OurTaiko 账号登录赛事网站，这个账号可以和 Viewer 账号关联。现有的开发者接口 `GET /api/developer/userdata/{userid}/rating` 不能直接用：

- `{userid}` 是太鼓 Source ID，而 OurTaiko 只知道用户 ID 和关联的 Viewer 账号 ID，不知道 Source ID；
- 让选手自己填 Source ID，无法证明是本人的。

Viewer 同时有「OurTaiko 用户 ID ↔ Viewer 账号」和「Viewer 账号 ↔ 当前绑定的太鼓 ID」两层对应，所以希望由 Viewer 提供一个按 OurTaiko 用户 ID 查询的接口。OurTaiko 不需要知道 Source ID，也不需要成绩明细。

## 2. 接口

沿用双方账号互通协议的约定：只用 HTTPS 和 `POST`，正文是 JSON，只供后端调用（带 `Origin` 头的请求一律拒绝）。

```http
POST https://viewer.sakura-bot.cn/api/partner/ourtaiko/rating
Content-Type: application/json
X-Service-ID: <Viewer 发给赛事网站的服务 ID>
X-Service-Key: <对应的密钥>

{"id": "0123456789abcdef0123456789abcdef"}
```

- `id` 是 OurTaiko 用户 ID：32 位小写十六进制，等于 OIDC `sub`，即 Viewer 关联时收到的 `ourtaiko_sub`。
- 一次只查一个用户，不需要批量接口。
- 凭据由 Viewer 单独签发给赛事网站，只能查询 rating，可单独停用。

### 查询规则

1. 只认 Viewer 本地存在、且状态为 `linked` 的关联；`pending`、`failed` 视为未关联。从 OurTaiko 一侧完成的关联，Viewer 可能还没有记录，此时也返回 `NOT_FOUND`，用户要到 Viewer 完成关联确认。
2. 使用该 Viewer 账号**当前绑定**的太鼓 ID 的当前成绩。判断标准与 Viewer 资料页的「已验证」相同：是当前绑定、没有解绑、ID 为纯数字；从 QQ 迁移、没有称号验证记录的绑定也算有效（Viewer 1.36.2 起）。
3. 只读，不触发成绩同步。
4. 使用完整原始 Rating V2，与 Viewer 的「A · 完整原始 V2」计算口径相同。

### 成功（200）

```json
{
  "code": "OK",
  "message": "",
  "data": {
    "id": "0123456789abcdef0123456789abcdef",
    "rating": 11.8437,
    "model": "v2",
    "sampleCount": 20,
    "source": "sync",
    "scoresUpdatedAt": "2026-12-30T12:00:00Z"
  }
}
```

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 原样返回请求的 ID，供调用方核对 |
| `rating` | number \| null | 综合 Rating V2，保留四位小数；有绑定但算不出时为 `null` |
| `model` | string | 计算模型的版本，「A · 完整原始 V2」固定为 `v2`，更换模型时使用新的值 |
| `sampleCount` | integer | 参与计算的有效成绩数 |
| `source` | string | 成绩来源：`sync`（同步）或 `manual`（手动录入） |
| `scoresUpdatedAt` | string \| null | 成绩最后更新时间，ISO 8601，带时区 |

不返回 Source ID、邮箱、QQ、Viewer 用户名或成绩明细，赛事网站用不到。

### 失败

格式同上，`data` 为 `null`。程序只看 `code`。

| HTTP | `code` | 含义 | 赛事网站的处理 |
| --- | --- | --- | --- |
| 400 | `REQUEST_INVALID` | 正文或 `id` 格式不对 | 记录错误 |
| 401 | `SERVICE_UNAUTHORIZED` | 服务凭据错误或已停用 | 记录错误，提示稍后再试 |
| 403 | `SERVICE_FORBIDDEN` | 没有使用此接口的权限 | 同上 |
| 403 | `ORIGIN_INVALID` | 请求带了 `Origin` 头 | 不会发生 |
| 403 | `CONSENT_REQUIRED` | 用户没有在 Viewer 开启 rating 读取授权，或已撤销 | 引导用户去 Viewer 授权 |
| 404 | `NOT_FOUND` | 没有关联，或账号不存在、已停用；不必区分 | 引导用户去 Viewer 完成关联确认 |
| 409 | `PLAYER_NOT_BOUND` | 已关联，但 Viewer 账号没有绑定太鼓 ID | 提示去 Viewer 绑定 |
| 429 | `RATE_LIMITED` | 超过限流，带 `Retry-After`（秒） | 稍后再试 |
| 503 | `UNAVAILABLE` | 正在计算或暂时不可用，可带 `Retry-After` | 提示稍后再试 |

所有响应都带 `Cache-Control: no-store`。

### 用量与超时

- 每人报名时查一次，选手可手动刷新；一场赛事几十人，平时几乎没有请求。
- 限流：每个服务 600 次／10 分钟，每个 `id` 10 次／10 分钟。
- 以 8 秒内返回为目标；超时或暂不可用时返回 503 和 `Retry-After`。赛事网站不自动重试，由选手稍后再点。

## 3. 用户同意与隐私

赛事网站会做到：

- 只查当前登录的用户本人，由本人点击「从 Sakura 获取 rating」触发，不在后台批量查询；
- 点击前说明会读取什么、用在哪里，以及 rating 会公开显示在赛事页面；
- 只保存本接口返回的 rating、模型版本、成绩来源、有效成绩数、成绩更新时间，以及获取时间，作为该届赛事的报名资料，之后不自动更新；
- 不获取 rating 也能报名，rating 显示「待获取」；选手不能自己填写；
- 服务密钥只放在服务器上，不进入网页、仓库或日志。

Viewer 另有独立的 rating 读取授权：用户首次开启后持续有效，可随时撤销。未授权时返回 `CONSENT_REQUIRED`，赛事网站引导用户前往 Viewer 的授权页。

## 4. 确认情况

### Sakura 已确认（2026-12-31）

- **模型**：开发者接口的 V1 与赛事用的 V2 是不同模型；本接口提供完整原始 Rating V2，四位小数。
- **关联**：第一版只接受 Viewer 本地已确认的 `linked` 关联。
- **多个绑定**：用当前有效绑定，切换后下一次查询即生效。
- **手动成绩**：用 `source` 区分 `sync` 和 `manual`，是否用于判断先攻由赛事方决定。
- **授权**：Viewer 增加独立的 rating 读取授权。
- **协议**：地址、鉴权请求头、限流、`Origin` 限制、缓存和超时约定按第 2 节。

### Viewer 已实现（1.36.0 起）

对方的说明见 [ourtaiko-rating.md](https://github.com/sigaer/taiko-viewer/blob/main/docs/ourtaiko-rating.md)。

- `model` 固定为 `v2`；`PLAYER_NOT_BOUND`、`sampleCount`、`scoresUpdatedAt` 按第 2 节。
- 用户页面：[确认关联](https://viewer.sakura-bot.cn/account/ourtaiko/link)、[读取授权](https://viewer.sakura-bot.cn/account/ourtaiko/rating)、[绑定鼓众 ID](https://viewer.sakura-bot.cn/account/profile#account-bindings)。
- `sampleCount` 是全部有效谱面数，可能超过 20。

### 赛事方已确认（2026-12-31）

- **成绩真实性**：不核实。以往 rating 也由选手自己填写，`sync` 和 `manual` 同样使用，只在页面上标注来源。

- **口径**：赛事 rating 一律指 Viewer 的「A · 完整原始 V2」，以往报名用的 rating v2 也是它。不使用 V1 或其他 V2 算法；`model` 不是约定的 V2 取值时，赛事网站拒绝采用。

### 联调结果（2026-12-31）

- 服务凭据有效；查询不存在的 ID 返回 404 `NOT_FOUND`。
- 同一账号依次得到 `CONSENT_REQUIRED`、`PLAYER_NOT_BOUND` 和 200，最终数值与 Viewer 页面一致。其中 `PLAYER_NOT_BOUND` 是因为当时接口要求称号验证记录，已在 Viewer 1.36.2 去掉。
- 以上是在服务器上直接请求接口得到的，还没有经过已上线的报名页。
- 凭据已填入服务器上赛事网站的 `.env`；不经过聊天、邮件正文或仓库。

赛事网站目前只保存两位小数，先攻也按两位小数比较（差距至少 0.50）。接入时保留四位小数的原值，四舍五入到两位后再显示和比较，现有规则不变。

## 5. 验收

| 情况 | 预期 |
| --- | --- |
| 已关联、已绑定太鼓 ID、有成绩 | 200，数值与该用户在 Viewer「A · 完整原始 V2」看到的一致 |
| 已关联、有绑定、没有有效成绩 | 200，`rating` 为 `null` |
| 已关联、没有绑定太鼓 ID | 409 `PLAYER_NOT_BOUND` |
| 未关联，或关联状态为 `pending`／`failed` | 404 `NOT_FOUND` |
| 只在 OurTaiko 一侧完成关联、Viewer 没有记录 | 404 `NOT_FOUND`；在 Viewer 确认后变为 200 |
| 没有开启授权，或已撤销 | 403 `CONSENT_REQUIRED` |
| 用户在 Viewer 切换当前绑定后再查 | 返回新绑定的 rating |
| 密钥错误；请求带 `Origin` 头 | 401；403 |

联调请使用测试账号，不使用真实选手的数据。
