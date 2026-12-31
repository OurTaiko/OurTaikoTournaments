# 首次部署说明书

从自己的电脑开始，把网站部署到 `https://t.ot.sakura-bot.cn`。数据迁移和镜像构建都在本地完成，服务器只接收成品，因此不需要在服务器上访问 Docker Hub、npm 或 GitHub。日常维护与故障处理见[维护手册](MAINTENANCE.md)。

命令标有执行位置：**【本地】** 在自己的电脑上（macOS / Linux 终端或 Windows PowerShell 均可），**【服务器】** 在 SSH 登录后的服务器上。`<...>` 换成自己的值。

## 0. 准备

| 位置 | 需要 |
| --- | --- |
| 本地 | Git、Node.js 22.13 或更高（建议 24）、已启动的 Docker Desktop / Docker Engine、能 SSH 登录服务器 |
| 服务器 | Docker Engine、Compose v2、Nginx（已用于 `viewer.sakura-bot.cn`） |
| 账号 | Atlas（读取旧数据）、DNSPod（解析）、OurTaiko SSO 管理权限（回调与客户端密钥） |

【服务器】先确认三件事：

```sh
docker compose version
uname -m
curl -sS -o /dev/null -m 10 -w '%{http_code}\n' https://sso.ourtaiko.org
```

- 第一条报错：先安装 Docker 与 Compose v2。
- 第二条是 `x86_64`：后面的平台用 `linux/amd64`；是 `aarch64`：换成 `linux/arm64`。
- 第三条返回 `302` 等状态码即可。如果超时，登录功能无法使用，先解决网络问题再继续。

检查 3000 端口是否空闲，没有输出表示空闲；被占用就选另一个端口，并在第 4、6 节中同步修改：

```sh
ss -ltn | grep ':3000 '
```

## 1. 获取代码

【本地】

```sh
git clone https://github.com/OurTaiko/OurTaikoTournaments.git
cd OurTaikoTournaments
npm ci
```

以下【本地】命令都在这个目录中执行。

## 2. 从 Atlas 导出并转换数据

迁移对 Atlas 只读，失败可以重来。

1. 在 Atlas 的 **Network Access** 中允许自己电脑当前的 IP；在 **Database → Connect → Drivers** 中取得连接串。
2. 在项目目录新建 `.env.atlas`，填入以下两行。该文件名已被 Git 忽略，不要改名，也不要发给别人：

   ```dotenv
   MONGODB_URI='<连接串>'
   MONGODB_DB=tournaments
   ```

3. 【本地】导出，成功时输出各集合的记录数量：

   ```sh
   mkdir .data
   node --env-file=.env.atlas scripts/atlas/export.mjs .data/atlas-dump.ejson
   ```

4. 【本地】转换为 SQLite：

   ```sh
   npm run atlas:import -- .data/atlas-dump.ejson .data/tournaments.sqlite
   ```

转换会逐条核对，不一致就中止并且不留下文件。核对输出中的两届赛事：

| 赛事 | revision | 比赛 |
| --- | --- | --- |
| `hachicats-20260927` | 168 | 48 |
| `centurylink-20261227` | 225 | 14 |

这两个 revision 来自仓库中的赛果存档。如果输出的数字更大，说明存档之后又有写入，先弄清原因再继续；如果更小，说明连错了数据库。

`.data/` 中的两个文件含私有曲库和人员信息。`atlas-dump.ejson` 是旧数据库的完整归档（不含登录会话），完成后移到安全位置长期保存。

## 3. 构建镜像

【本地】按第 0 节查到的架构选择平台：

```sh
docker build --platform linux/amd64 -t ourtaiko-tournaments:local .
docker save -o .data/ourtaiko-tournaments.tar ourtaiko-tournaments:local
```

导出的文件约 120 MB。Apple 芯片的 Mac 构建 `linux/amd64` 会明显较慢，属于正常现象。拉取 `node:24-bookworm-slim` 失败时，给本地 Docker 配置代理或镜像加速后重试。

## 4. 上传并配置服务器

【本地】

```sh
ssh <用户>@<服务器> "mkdir -p ~/ourtaiko-tournaments && chmod 700 ~/ourtaiko-tournaments"
scp compose.yaml .data/ourtaiko-tournaments.tar .data/tournaments.sqlite <用户>@<服务器>:ourtaiko-tournaments/
```

【服务器】创建 `~/ourtaiko-tournaments/.env`：

```dotenv
APP_ORIGIN='https://t.ot.sakura-bot.cn'
SSO_ISSUER='https://sso.ourtaiko.org'
SSO_CLIENT_ID='<HachiCats 应用的客户端 ID>'
SSO_CLIENT_SECRET='<HachiCats 应用的客户端密钥>'
HOST_PORT='3000'
```

`APP_ORIGIN` 结尾不带 `/`；保留单引号，避免密钥中的 `$` 被改写。然后收紧权限：

```sh
cd ~/ourtaiko-tournaments
chmod 600 .env tournaments.sqlite
```

## 5. 导入数据并启动

【服务器】在 `~/ourtaiko-tournaments` 中依次执行。**必须先导入，再首次启动**：先启动会生成空数据库，之后的导入会被拒绝。

```sh
docker load -i ourtaiko-tournaments.tar
docker compose run --rm -T app sh -c 'set -C; cat > /data/tournaments.sqlite' < tournaments.sqlite
docker compose up -d --no-build --wait
docker compose exec -T app node manage.mjs status
```

`status` 应显示两届赛事的 revision 与第 2 节一致，并且 `library present`。再确认接口正常，应返回 `{"status":"ok"}`：

```sh
curl http://127.0.0.1:3000/api/health
```

> 导入时提示 `File exists`，说明数据卷里已有数据库。先用 `status` 查看：若数据正确就无需再导入。**不要**直接执行 `docker compose down -v`，它会永久删除数据卷。

## 6. 域名、证书与反向代理

1. **DNS。** 在 DNSPod 的 `sakura-bot.cn` 下添加 A 记录：主机记录 `t.ot`，记录值为服务器公网 IP。
2. **证书。** 为 `t.ot.sakura-bot.cn` 单独申请，方式与 `viewer` 相同。通配符只匹配一级，`*.sakura-bot.cn` 不能用于这个域名。
3. **Nginx。** 【服务器】新增站点，不要改动 `viewer` 的配置：

   ```nginx
   server {
       listen 80;
       server_name t.ot.sakura-bot.cn;
       return 301 https://$host$request_uri;
   }
   server {
       listen 443 ssl;
       server_name t.ot.sakura-bot.cn;
       ssl_certificate     <证书路径>;
       ssl_certificate_key <私钥路径>;
       location / {
           proxy_pass http://127.0.0.1:3000;
           proxy_http_version 1.1;
           proxy_set_header Host $host;
           proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
           proxy_set_header X-Forwarded-Proto $scheme;
       }
   }
   ```

   【服务器】检查通过后再重载：

   ```sh
   sudo nginx -t && sudo nginx -s reload
   ```

   Nginx 若运行在容器中，`127.0.0.1` 指向的是 Nginx 容器自己，处理方式见维护手册第 6 节。
4. **SSO。** 在 HachiCats 应用中新增回调地址，必须完全一致：

   ```text
   https://t.ot.sakura-bot.cn/api/auth/callback
   ```

## 7. 验证

- [ ] 打开 `https://t.ot.sakura-bot.cn`，首页、两届赛果存档和相册图片正常，手机上也看一遍。
- [ ] 用真实账号登录，能回到网站并显示昵称；退出正常。
- [ ] `https://t.ot.sakura-bot.cn/api/tournaments/hachicats/20260927` 能返回数据。

不要用正式赛事录分或重置来测试。

## 8. 备份

【服务器】运行 `crontab -e`，加入一行，每天 4:17 备份并保留最近 14 份：

```cron
17 4 * * * cd ~/ourtaiko-tournaments && docker compose exec -T app node manage.mjs backup --keep 14 >> backup.log 2>&1
```

先手动执行一次其中的 `docker compose exec ...` 命令，确认会输出备份文件路径。同一块磁盘上的备份不能防止磁盘损坏，还需定期取回：

【服务器】

```sh
docker compose cp app:/data/backups ./
```

【本地】

```sh
scp -r <用户>@<服务器>:ourtaiko-tournaments/backups <本地安全目录>
```

恢复步骤见维护手册第 5 节。确认网站正常且备份已取回后，删除服务器上的上传文件：

```sh
rm ~/ourtaiko-tournaments/tournaments.sqlite ~/ourtaiko-tournaments/ourtaiko-tournaments.tar
```

## 9. 收尾

- **旧链接（可选）：** `tournaments.ourtaiko.org` 已停止解析。需要让旧链接继续可用时，在 Cloudflare 为它添加一条已开启代理的 DNS 记录，并设置保留路径的 302 跳转到新域名，稳定后改为 301。
- **旧数据：** 稳定运行一段时间前，保留 Vercel 项目与 Atlas 集群；之后的清理见维护手册第 12 节。
- **本地凭证：** 删除 `.env.atlas`，并在 Atlas 移除第 2 节添加的 IP。

## 以后更新版本

1. 【服务器】先备份，并保留当前镜像用于回滚：

   ```sh
   cd ~/ourtaiko-tournaments
   docker compose exec -T app node manage.mjs backup --keep 14
   docker tag ourtaiko-tournaments:local ourtaiko-tournaments:previous
   ```

2. 【本地】`git pull --ff-only`，重新执行第 3 节，然后只上传镜像和 `compose.yaml`：

   ```sh
   scp compose.yaml .data/ourtaiko-tournaments.tar <用户>@<服务器>:ourtaiko-tournaments/
   ```

3. 【服务器】

   ```sh
   docker load -i ourtaiko-tournaments.tar
   docker compose up -d --no-build --wait
   ```

更新不会改动数据卷中的数据。回滚方法见维护手册第 6 节。
