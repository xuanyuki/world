# 潮汐岛 · World

一个持续演算的像素群岛。沿着海面拖动画布，可以从西礁经过灯塔岛到东湾镇。看守塔人巡灯、渔民坐船探亲，也可以跟着守塔日志回到一场台风或一场流星雨发生的那天。

镜像内含 Python 3.13、SQLite、压缩归档、北京时间设置、演算服务、画布、日志页和回放资源。宿主机只需支持 Linux 容器的 Docker 和 Compose 插件，运行时无需另装 Python、Node.js 或数据库，也无需外部模型和 API 密钥。

## 快速启动

**离线启动**　登录 GitHub，在 [Compose 自动检查](https://github.com/xuanyuki/world/actions/workflows/compose.yml) 中选择最近一次成功的 `main` 推送，下载 `world-offline-linux-amd64`。解压到固定目录，按[离线说明](docs/OFFLINE.md)校验后，在该目录运行以下命令。预构建包适用于 Linux x86-64 容器，保留 30 天。

```sh
docker image load -i world-island.tar.gz
docker compose up -d --no-build --pull never
```

**从源码启动**　使用 Git 获取仓库并在本机构建。首次构建需要联网下载 Python 基础镜像。

```sh
git clone https://github.com/xuanyuki/world.git
cd world
docker compose up -d --build
docker compose ps
```

服务就绪后打开 [群岛实况](http://127.0.0.1:8765/) 或 [独立日志](http://127.0.0.1:8765/logs)。默认仅绑定运行 Docker 的电脑的 IPv4 回环地址。

如果 `8765` 已被占用，在 `compose.yaml` 同一目录新建 `.env`，写入下面这行，再执行对应的 `docker compose up` 命令。

```dotenv
WORLD_PORT=8766
```

此时浏览器地址是 [http://127.0.0.1:8766/](http://127.0.0.1:8766/)。端口变更不会更换世界。

## 观察与回放

- **群岛实况**　地点按钮可定位三座岛屿。拖动画布平移，滚轮或双指缩放，可全屏查看河流、潮汐、天气、节庆装饰与居民日程。
- **人物决策**　展开「人物 → 决策」，可以看两人的实际分工、动作、体力和工作进度。渡船、接待、双人协作和天气准备会改变原先的日程。用「人物回看」选择活动，镜头会跟随当事人重放当天。
- **天气准备**　岛民根据眼前的天气、体力、工作和同一份岛历预报，随机决定是否加缆、收网、备好雪铲和防滑砂，或关防风板。次日结束后用实际阵风、降水或新增积雪结算一次。预报落空不会获得防护收益，缺测时不判定成败。结果会轻微影响下次判断，可在准备日与次日之间来回查看。
- **渔获与补给**　垂钓可能空竿。有鱼入库后，四个岛历日内有空做饭的岛民可能用它煮汤。可从鱼汤追溯渔获，在相应记录仍可用时也能从垂钓回看煮汤。赶集、采购和送粮在东湾镇扣除相应份数，每份增加灯塔岛六点储备，镇上至少留足十二天的口粮。镇内用粮、跨岛转运和外贸分别展示。
- **守塔日志**　按岛历年、月、日、类别、地点和关键词组合查询。独立日志页打开「联动主屏」后，可在同一浏览器的另一块屏幕控制回放。
- **日期回放**　选择单日或日期范围，调整播放倍速，也可启用定格模式。点击日志会定位到对应岛历日。页面底部能下载最近 24 小时的独立 HTML 回放，保存后可离线打开。
- **回到实时**　拖动时间轴会显示所选记录距最新记录的时长。点击「回到实时」可退出回放或定格，继续跟随新记录。断线时点击「等待更新」可立即重连。离线文件中对应按钮跳到末帧。
- **画布快捷键**　聚焦画布后按空格播放或暂停，按 `L` 回到实时或末帧，按 `F` 切换全屏。搜索框、日期选择和时间轴仍使用各自的按键。手动切换明暗主题后，浏览器会记住选择，并同步到同一浏览器打开的独立日志页。
- **时间**　每 10 个真实秒推进一刻，每 4 刻为一个岛历日，每小时一季，每 4 小时一年。日夜光照有独立的 6 倍速时钟。事件同时标记岛历日期和北京时间。
- **实时更新**　实况优先使用 SSE，掉线后回退到轮询。页面保留在线人数和观测状态。实况、回放界面和导出的回放 CSV 都不显示服务器资源指标。

## 存档、更新与备份

空卷首次运行会随机生成世界，此后从 Compose 具名卷 `world-data` 继续。每个卷只允许一个写入进程。容器以普通用户运行，代码只读，所有需要保留的数据都在 `/data`。离线包不含任何现有世界的存档。

旧版存档首次启动时会自动升级到第 3 版。保留已有的双人协作启用日期。新增日程、渔获和天气准备从已保存进度的下一个岛历日生效，已经封存的日卷保持原样。旧日期不会补造行为或结果。升级前请按下文备份，回退旧版本时请使用升级前的备份。

| 文件 | 内容 |
| --- | --- |
| `world.sqlite3` | 世界起点、每卷种子、分钟观测和已提交的演算进度 |
| `daily/000000.json.gz` 等 | 从世界起点算起，每满 24 个真实小时封存一卷，保留历史回放 |
| `journal.sqlite3` | 供分页、筛选和搜索使用的日志索引，可从回放和当前卷重建 |

每条已采集的分钟记录驱动六刻演算。重启会重演当前卷已记录的输入，整分钟未采样的区间保留为空缺。后台仍保留原始采样，状态接口与下载的离线 HTML 中包含这些数据，请仅在可信环境中使用。

历史卷持续累积，请定期检查磁盘空间。[健康状态](http://127.0.0.1:8765/health.json) 中的 `freeMiB` 是可用空间，`missingMinutes` 和 `missingDays` 分别表示最近窗口中缺失的实测分钟和岛历日。

| 操作 | 命令 |
| --- | --- |
| 查看运行日志 | `docker compose logs -f --tail=100 world` |
| 暂停并保留容器与存档 | `docker compose stop` |
| 继续运行 | `docker compose start` |
| 移除容器，保留存档 | `docker compose down` |
| 更新代码 | `git pull --ff-only` 后运行 `docker compose up -d --build` |

**请勿给 `docker compose down` 加 `-v`，这个选项会删除存档卷。** 保持同一 Compose 项目名。改名或换目录可能会创建一份新的空卷。

升级前建议停服备份。首次备份先用 `mkdir backups` 创建父目录。以下命令将整个数据目录复制到当前目录的 `backups/world-01`。每次备份使用一个新的目录名。

```sh
docker compose stop world
docker compose cp world:/data/. ./backups/world-01
docker compose start world
```

需要恢复时，建议先用单独的项目名和空卷核对备份。下方示例用于原服务已停止、端口空闲的情况。

```sh
docker compose -p world-restore build
docker compose -p world-restore run --rm --no-deps -v ./backups/world-01:/backup:ro world python server/restore.py
docker compose -p world-restore up -d
```

检查世界起点、岛历日期与守塔日志。恢复的实例以后使用 `docker compose -p world-restore` 管理，原卷保持独立。

## 开发与验证

`server/` 存放演算、采样、存档与 HTTP 服务，`web/` 存放画布和页面源文件，`tests/` 包含回放一致性、跨日归档、断点恢复、实时推送和日志查询测试。使用 Python 3.13 标准库。在仓库根目录执行以下命令。

```sh
docker compose config --quiet
docker compose build
docker compose run --rm --no-deps -v ./tests:/tests:ro -e PYTHONPATH=/app/server world python -m unittest discover -s /tests -v
```

GitHub Actions 会检查镜像环境、人物动画和回放，在独立端口启动测试世界，检查 SSE 和离线回放，再重建容器核对原存档。最后移除测试镜像，从离线包导入并禁用构建和拉取，再次验证世界起点、种子、首条采样与日志。测试只使用临时数据。
