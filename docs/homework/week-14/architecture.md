# 课览 CourseLens 当前服务架构

[根目录 compose.yaml](../../../compose.yaml) 在原项目 `courselens-week06` 中启动 17 个容器。[启动脚本](../../../scripts/Start-Final.ps1) 另外在 Windows 启动 Python 转写进程。

**5 个业务服务**包括用户、课程、任务、笔记和媒体处理。前四个使用 Spring Boot，课程服务的两个实例共用课程库。媒体桥与 Windows 上的 Python 转写进程共同负责媒体处理。工作台和网关是访问入口。

## 一次视频笔记请求

```mermaid
flowchart LR
  B[浏览器] --> W[工作台 28090]
  W --> G[网关 28088 / 8080]
  G -->|登录与身份| U[用户服务]
  G -->|查询与建课| C[课程服务 × 2]
  G -->|提交任务和取回笔记| T[任务服务]
  C -->|校验用户| U
  T -->|OpenFeign 校验课程| C
  P[Windows Python<br/>FFmpeg + Whisper] -->|领任务、交字幕| M[媒体桥 28086]
  M --> T
  T -->|内部 HTTP| N[笔记服务]
  N --> L[配置的模型接口]
```

1. 工作台在服务端持有 JWT。网关校验令牌并核对课程、任务的归属。网关从 Nacos 查询可用课程实例，轮流转发课程请求。
2. 任务服务校验课程后创建任务。Python 进程通过媒体桥领取视频任务，读取视频、提取音频、转写并回传字幕。直接提交字幕时跳过转写。
3. 任务服务通过 `http://note-service:8080` 请求笔记服务校对、总结并生成导图。笔记服务也注册到 Nacos，只有未设置 `NOTE_SERVICE_URL` 时，任务服务才通过服务发现查找它。
4. 任务服务保存结果、编辑记录和版本。浏览器经工作台和网关查询进度，打开笔记或按时间点读取视频。

## 消息和统计

```mermaid
flowchart LR
  C[课程服务] -. 课程创建 .-> Q[RabbitMQ]
  T[任务服务] -. 任务成功或失败 .-> Q
  subgraph U[用户服务]
    N[通知模块]
    S[学习统计模块]
    A[第 11 周建课消费者]
  end
  Q -. 通知队列 .-> N
  Q -. 统计队列 .-> S
  Q -. 仅课程创建 .-> A
  G[网关] -->|消息与已读状态| N
  G -->|学习统计和趋势| S
  N --> D[(用户库)]
  S --> D
  A --> D
```

用户服务的两个监听器分别读取通知、统计队列。每条队列都订阅课程创建和任务终态事件，各自按事件 ID 去重。单独暂停通知消费时，统计仍能更新。停止整个用户服务则会同时影响登录、通知和统计。旧任务缺乏可靠的事件时间和用户快照，统计从新事件开始累计。

## 存储与部署

| MySQL 容器 | 数据库 | 主要内容 | 命名卷 |
|---|---|---|---|
| `user-db` | `courselens_user` | 业务用户、早期课程通知、消息中心、学习统计 | `user_data` |
| `course-db` | `courselens_course` | 课程、原始字幕、归档和待发送的课程事件 | `course_data` |
| `task-db` | `courselens_task` | 任务、转写稿、笔记、导图、修订和任务事件 | `task_data` |

视频文件用原 `video_data` 卷，挂载到任务服务的 `/app/media`。转写缓存保存在 Windows 本机。笔记服务没有单独的笔记数据库。

| 容器分组 | 数量 | 组成 |
|---|---:|---|
| Spring Boot 实例 | 5 | 用户、课程 × 2、任务、笔记 |
| Web 和媒体接口 | 3 | 工作台、网关、媒体桥 |
| 数据库 | 3 | 用户库、课程库、任务库 |
| 中间件 | 2 | Nacos 注册发现与配置、RabbitMQ 消息队列 |
| 监控告警 | 4 | Prometheus、Grafana、Alertmanager、alert-log |

[Prometheus](http://127.0.0.1:29090/targets) 采集 5 个 Java 实例、网关、媒体桥和 RabbitMQ 共 8 个目标。[Grafana](http://127.0.0.1:23000/d/cl-system) 查询 Prometheus，告警经 Alertmanager 发至本地 alert-log。

日常使用 [启动与演示说明](demo.md)。在仓库根目录运行 `docker compose ps` 即可查看整套容器。单独执行 `docker compose up -d` 只负责容器部分。
