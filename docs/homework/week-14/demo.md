# Week 14 · 启动与现场演示

## 课前启动

在作业仓库打开 PowerShell。此电脑已完成打包，平时只需要第一条启动命令。首次在新机器运行需准备 Docker Desktop、JDK 25、Node.js 22.9 或以上版本，以及下文的本机转写工具。

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\Start-Final.ps1
```

等终端显示 10 个 UP、LIVE 和实际模型名，再打开 [工作台](http://127.0.0.1:28090/)。登录名用 `week09-user`，密码保存在仓库根目录 `.final-login.json`。账户有各自的课程，切换到 `week09-admin` 会看到另一份数据。演示前重新登录，避免 JWT 在讲解途中到期。不要在投影中打开密码文件。

| 演示窗口 | 重点看什么 |
|---|---|
| [课程工作台](http://127.0.0.1:28090/) | 课程、任务、消息铃铛、学习统计 |
| [Grafana 服务运行](http://127.0.0.1:23000/d/cl-system) | 目标在线数、课程实例数、CPU、堆内存、接口 P95、连接池、错误率、队列 |
| [Grafana 课程处理](http://127.0.0.1:23000/d/cl-jobs) | 任务状态、每分钟完成数、转写耗时与缓存命中、模型调用和事件消费 |
| [Prometheus](http://127.0.0.1:29090/targets) 和 [Alertmanager](http://127.0.0.1:29093/) | 采集目标、当前告警。告警恢复后可在下方命令中查历史 |
| [Nacos](http://127.0.0.1:28080/) | 用 nacos 账号查看 COURSELENS_2420100402 分组，课程服务有两个实例 |
| [RabbitMQ](http://127.0.0.1:25672/) | 用 courselens 账号查看通知与统计队列 |

Nacos、RabbitMQ 管理密码在 `.env.final` 的 `NACOS_PASSWORD` 和 `RABBITMQ_PASSWORD`。Grafana 本机允许匿名只读访问。所有公开端口仅绑定 127.0.0.1。

## 现场讲解顺序

### 1. 为什么增加服务

原来的三个业务服务负责用户、课程、任务。视频处理耗 CPU，模型请求会等待外部接口，统计和通知也没有必要阻塞建课。所以我将它们拆成四个可独立处理的模块。

| 新增服务 | 独立职责 | 数据或运行边界 |
|---|---|---|
| notification-service | 消费课程创建与任务终态事件，管理未读、单条及全部已读 | 独立通知库，按用户过滤，事件 ID 去重 |
| statistics-service | 汇总课程、成功与失败任务、处理时长和每日趋势 | 独立统计库和消息队列，日期按 UTC 汇总 |
| note-service | 选模型、字幕校对、分段摘要、思维导图、选段问答 | Nacos 发现，独立 Java 进程和有界内存缓存。任务服务仍保存笔记结果、编辑和版本 |
| media-service | 下载或读取视频、提取音频、Whisper 转写、复用转写稿 | Windows Python 进程使用本机模型，容器桥接处理租约及指标。未注册到 Nacos |

汇报按 **6 个 Spring Boot 业务服务加 1 个独立媒体处理服务** 介绍。课程副本是同一服务的第二个实例。网关、前端和监控组件单独说明。结课版共用一台 MySQL，各持久化业务按库和账号隔离。

### 2. 从视频到笔记

普通启动与 `-LiveModel` 都会读取本机 `.env` 的 NOTES_API_BASE_URL、NOTES_API_KEY 和 NOTES_MODEL。启动脚本显式设置运行模式，旧 .env.final 里的 NOTES_DEMO_MODE 不再决定普通启动模式。缺少配置时直接报错。使用启动脚本可以让笔记服务拿到模型配置，不要仅用 .env.final 执行 Compose 启动。

启动检查会通过本机工作台核对登录、模型选择和转写服务，不向模型发送测试内容。如需单独复查，在仓库根目录运行 `node scripts/verify-final-model.mjs`。外部网络、额度或接口故障仍可能导致生成失败，失败时保留原笔记，不会切换到字幕摘录。

1. 打开之前已成功生成的在线笔记，核对模型名，展示正文、导图和视频定位。旧的离线任务仍保留原来的摘录。
2. 现场生成时可新建一门课程，导入 `frontend/examples/课堂演示字幕.srt` 后点击生成，或上传 `frontend/examples/课堂演示视频.mp4`。提交前确认生成设置中显示真实模型名。转写使用本机 FFmpeg 和 Whisper，校对与笔记生成会把相关文字发给已配置的模型，可能产生费用。
3. 等待期间可展示任务进度、消息通知和学习统计。长视频会分段调用模型，建议现场用短素材。

仅做离线流程测试时，使用 `-DemoMode` 启动后再运行 `node scripts/final-demo.mjs --samples`。该命令会新建一门课、三条成功任务和一条取消的任务，只保留字幕摘录。测试结束后重新运行普通启动命令即可恢复在线模式。

### 3. 证明异步解耦

```powershell
node scripts/final-demo.mjs --backlog
```

脚本暂停通知服务，创建新课，此时统计仍增加，RabbitMQ 通知队列出现待消费消息。服务恢复后，工作台只出现一条对应通知。课程与课程事件在一个事务里保存，任务终态和待发记录也在同一事务落库。发布收到 RabbitMQ 确认后才标为已发送，消费端按事件 ID 去重。旧的第 11 周用户服务仍保留原课程事件消费者以兼容作业接口。

### 4. 证明单实例故障可以被发现

先打开服务运行看板和 Alertmanager。下方脚本要求当前账号至少有一门课。它会暂停课程副本，等待告警，验证主实例能返回同一门课，最后重启副本并验证告警解除。演示期间避免强行中断终端。

```powershell
node scripts/final-demo.mjs --outage
docker compose --env-file .env.final -f compose.final.yaml logs --tail 12 alert-log
```

Prometheus 每 5 秒采集和评估。目标连续 30 秒无法采集会触发告警，Alertmanager 发到项目内的本地 Webhook。采集失败也可能是网络问题，因此脚本另外检查实际业务请求和响应头。Nacos 更新实例列表存在短暂延迟，测试只能证明收敛后的可用性。

另有五条规则，分别检查进程 CPU 超过 80% 持续 2 分钟、JVM 堆占用超过 85% 持续 2 分钟、待处理任务超过 10 个持续 1 分钟、近 10 分钟至少 10 次终态事件且失败率超过 20% 持续 30 秒、待消费消息超过 20 条持续 1 分钟。这些是演示阈值。Java 进程 CPU 和堆内存无法直接代表 Windows 主机或 Python 的总资源消耗。

### 5. 说明性能优化

首次处理按视频内容、转写参数和模型文件信息计算摘要。命中后直接复用转写稿，跳过 FFmpeg 和 Whisper。缓存最多保留 128 份，并存放在本机被 Git 忽略的 `.final-runtime/transcripts`。重复演示可能两次都命中。用以下基准程序在临时目录中重新测量首次处理和缓存复用。

```powershell
& 'D:/Project/CourseLens-BiliNote/.venv/Scripts/python.exe' services/media-service/benchmark.py
```

## 运行维护

- 修改 Java、网关或前端后，在启动命令末尾加 `-Build`，会执行各模块打包、前端测试和镜像构建。新环境缺少 JAR 时自动构建。
- 视频服务需要 Python 环境中的 faster-whisper、本地模型、FFmpeg 和 FFprobe，公开链接下载另需 yt-dlp。首次启动从原 `.env` 读取 VIDEO_PYTHON、VIDEO_WHISPER_MODEL 和 VIDEO_FFMPEG 三个路径。换电脑后在 `.env.final` 校正。临时只演示字幕可加 `-SkipMedia`，未启动的媒体目标会告警。
- `node scripts/monitor-check.mjs` 检查 10 个目标、6 条规则及所有图表查询。启动过程中可能短暂告警，服务就绪后会自动解除。
- 正常停机先等视频处理结束，再执行 `powershell -ExecutionPolicy Bypass -File .\scripts\Stop-Final.ps1`。中断演练后重新运行启动脚本即可恢复。保留数据卷和本地密码文件。
- 同一仓库内，前几周使用 `compose.yaml` 和原 `.env`。第 14 周保留 `compose.final.yaml`、`.env.final` 与 `courselens-final` 命名卷，启动脚本从原 `.env` 读取模型配置。未迁移旧库的课程和历史任务。
- 更多说明见 [本机验收记录](verification.md)、[工作台与网关](workbench.md)、[消息契约](events.md) 和 [笔记服务](note.md)。
