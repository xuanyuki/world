# 潮汐岛离线启动

目标电脑需要安装 Docker 和 Compose 插件，并支持运行 `linux/amd64` 容器。Windows 上的 Docker Desktop 请使用 Linux 容器模式。镜像已包含 Python、SQLite、演算服务和网页，目标电脑无需安装 Git、Python 或 Node.js。使用原生 ARM 容器的设备请从源码构建。

## 下载与校验

在能联网的电脑上登录 GitHub，打开 [Compose 构建记录](https://github.com/xuanyuki/world/actions/workflows/compose.yml)，选择 `main` 分支上最近一次成功的推送，在运行摘要的 **Artifacts** 下下载 `world-offline-linux-amd64`。将 ZIP 复制到目标电脑，解压到固定目录，例如 `world-offline`。保留 `world-island.tar.gz` 的压缩格式。

在解压目录打开终端，先校验文件。Linux 可运行 `sha256sum -c SHA256SUMS`。Windows PowerShell 可运行以下命令。

```powershell
Get-Content -LiteralPath SHA256SUMS | ForEach-Object {
    $expected, $file = $_ -split ' [ *]', 2
    $actual = (Get-FileHash -LiteralPath $file -Algorithm SHA256 -ErrorAction Stop).Hash
    if ($actual -ne $expected) { throw "文件校验失败 $file" }
    Write-Output "校验通过 $file"
}
```

## 启动与更新

如果默认端口 `8765` 已占用，复制 `.env.example` 为 `.env`，将其中的 `WORLD_PORT` 改为可用端口，例如 `8766`。随后运行以下命令，导入和启动都可以断网进行。

```sh
docker image load -i world-island.tar.gz
docker compose up -d --no-build --pull never
docker compose ps
```

状态显示 `healthy` 后，在同一台电脑打开 [群岛实况](http://127.0.0.1:8765/) 或 [独立日志](http://127.0.0.1:8765/logs)。如已改端口，请相应修改网址。[系统信息](http://127.0.0.1:8765/system) 可以单独打开。默认监听 `0.0.0.0`，内网设备可用主机的内网 IPv4 地址访问。仅在可信网络使用，需限制到本机时在 `.env` 中设置 `WORLD_BIND_IP=127.0.0.1`。

离线包不含历史存档。首次使用空卷时会创建新世界。以后在同一目录执行 `docker compose stop` 暂停，执行 `docker compose start` 继续。

更新前请备份存档。将新版文件解压到原目录，保留原 `.env` 和 Compose 项目名，重新校验并执行上面的导入、启动命令。这样会沿用原来的 `world-data` 数据卷。**不要执行 `docker compose down -v`，它会删除存档卷。**
