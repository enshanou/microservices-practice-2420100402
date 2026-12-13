# Week 12 · 应用扩容与验证

## 1. 扩容方案

CourseLens 的 `course-service` 负责登记、查询和归档课程。课程数据由 JPA 写入 MySQL `course-db:3306/courselens_course` 的 `courses` 表，数据库文件保存在 Compose 命名卷 `course_data`。通过已有 JWT 网关调用 `POST /api/courses` 创建课程，通过 `GET /api/courses/{id}` 核对 `id`、`ownerId`、`title` 和 `sourceReference`。实验账号和临时课程所有者也通过同一网关登录和创建。

| 组件 | 对应关系 |
| --- | --- |
| Gateway | 本机唯一业务入口，默认 `http://127.0.0.1:8080`，本次实测 `http://127.0.0.1:18088` |
| Nacos | `public` 命名空间、`COURSELENS_2420100402` 分组。两个实例都注册为 `course-service` |
| 原实例 `course-1` | Compose 服务 `course-service`，本次地址 `172.20.0.2:8080` |
| 新增实例 `course-2` | Compose 服务 `course-service-replica`，本次地址 `172.20.0.11:8080` |
| MySQL | 两个实例共用 `course-db` 和同一个 `courselens_course` schema |

| 阶段 | 运行实例数 | 运行实例 |
| --- | --- | --- |
| 单实例基线 | 1 | `course-1` |
| 扩容 | 2 | `course-1`、`course-2` |
| 停止原容器 | 1 | `course-2` |
| 恢复原容器并缩容 | 2 → 1 | 先恢复两实例，再保留 `course-1` |

请求由网关根据 Nacos 返回的列表选择实例，因此同一门课程可能在任一实例上被读写。两个实例连接同一个 schema，任一实例提交的记录都能被另一实例读取。每个实例各有一个 HikariCP 连接池。相同的池上限从一份变为两份，课程服务可占用的数据库连接上限约翻倍，实际连接数受池配置和并发请求影响。

## 2. 多实例配置

- [根目录 Compose](../../../compose.yaml) 沿用原实例和副本配置。两者复用同一镜像、Nacos 分组、数据库和 RabbitMQ 配置，没有固定的 `container_name`，只使用容器内部的 8080 端口。不同的 `COURSE_INSTANCE_ID` 产生不同的课程详情响应头。
- [课程服务配置](../../../services/course-service/src/main/resources/application.yml) 使用 `spring.application.name=course-service` 注册。Nacos 根据各容器自己的 IP 和端口区分两个实例。
- [原有 Node 网关](../../../services/gateway-service/server.mjs) 保留 JWT 鉴权。课程路由通过 [Nacos 客户端 API](https://nacos.io/en/docs/v3.2/manual/user/open-api/) 查询该服务的实例列表，筛选健康、启用且权重为正的地址，轮询转发。实例列表缓存 2 秒，由后续课程请求触发刷新。网关不重放原 HTTP 请求。
- 双实例阶段通过 `docker compose up -d --no-build --no-deps course-service-replica` 启动副本。Compose 显示两个应用容器运行，Nacos 控制台在同一服务下显示两个实例健康。截图 01、02 分别截自 Windows 上实际打开的 PowerShell 和 Chrome 窗口。为拍摄双实例状态，在同一环境再次启动副本，两个地址与实测网关日志一致。

| 截图 | 对应内容 |
| --- | --- |
| [01 Compose 与网关发现](screenshots/01-compose-and-discovery.png) | 配置摘录、两个容器和网关观察到的实例地址变化 |
| [02 Nacos 实例](screenshots/02-nacos-instances.png) | `course-service` 的两个健康实例 |

## 3. 扩容验证

### 运行脚本

在有 Docker Compose v2、Bash 和 Node.js 18+ 的环境，从仓库根目录执行。已有本地镜像时只需重建网关。新环境先按 [README](../../../README.md) 初始化 MySQL、Nacos、Week 09 认证，再构建所需应用镜像。

```bash
# 本次 Windows 主机的 8080 和 9848 均落在端口保留范围内。
# 复现本次端口配置时，在同一个 Git Bash 中设置这两个变量。
export GATEWAY_PORT=18088
export NACOS_GRPC_PORT=19848
docker compose config --quiet
docker compose up -d nacos
docker compose build gateway-service
bash scripts/scaling-test.sh
echo "exit=$?"
```

在隐藏输入提示下填本地 `week09-admin` 密码。自动化环境可以通过 `AUTH_ADMIN_PASSWORD` 提供密码。脚本从 Docker Compose 获取网关端口，也接受显式的 `GATEWAY_URL`。每次运行使用新的实验标识、新用户和两条新课程，所有成功响应都校验关键字段。单次 HTTP 请求设有超时，阶段就绪轮询约每 2 秒一次，最长约 90 秒。验证失败返回非零，已有业务数据和实验数据均保留。如果原实例停止后验证失败，脚本会尝试重新启动原实例。

脚本执行的主要容器命令如下。每条命令之后按对应阶段验证业务响应，完整顺序由 [scaling-test.sh](../../../scripts/scaling-test.sh) 执行。

```bash
docker compose stop course-service-replica
docker compose up -d --no-build gateway-service
docker compose up -d --no-build --no-deps course-service-replica
docker compose stop course-service
docker compose start course-service
docker compose up -d --no-build --no-deps --scale course-service-replica=0 course-service-replica
docker compose ps course-service course-service-replica
docker compose logs --no-color gateway-service | grep -F 'Nacos course-service eligible instances:'
```

### 2026-12-07 实测

实验标识 `1796628932171-b170e7ec`。原容器完整 ID 为 `586eee9ddacc09c93128e0068b82f18b051cf78b5d02c7296150534d415bb679`。扩容和恢复后脚本都核对了这个 ID。两条课程的所有者均为 `70899c26-2df2-4783-99d7-db1a8795911f`。

| 记录 | `id` | `title` | `sourceReference` |
| --- | --- | --- | --- |
| A，扩容前 | `8055ec7e-5508-4693-8af8-0e083a524a96` | `Week12-1796628932171-b170e7ec-baseline` | `week12-scaling/1796628932171-b170e7ec/baseline` |
| B，原实例停止后 | `ada92017-b88d-4797-a7e8-0c0383e571c6` | `Week12-1796628932171-b170e7ec-original-stopped` | `week12-scaling/1796628932171-b170e7ec/original-stopped` |

| 阶段 | 网关结果 | 等待与重试 |
| --- | --- | --- |
| 单实例 | 创建 A 返回 `201`，查询 A 返回 `200` 和 `X-Course-Instance=course-1` | 用户服务启动期间登录曾返回 `502`，第 11 次成功。课程路由先返回 `503`，第 4 次确认连续读通 |
| 双实例 | 查询同一个 A，先后收到 `course-1`、`course-2` 的 `200`，四个字段一致 | 第 7 次查询确认两个实例都响应，共约 12.8 秒 |
| 停原实例 | Compose 只剩 `course-2`。它读回 A，网关随后创建 B 返回 `201`，再由 `course-2` 读回 B | 停止后连续 3 次从副本读到 A，约 4.1 秒 |
| 恢复并缩容 | 启动同一个原容器并确认双方再次响应。副本缩为 0 后，`course-1` 对 A、B 均返回 `200`，四个字段一致 | 恢复原容器后约 16.9 秒重新读到双方。缩容后连续 3 次从原实例读到 A，再读取 B |

网关的实例列表日志依次记录 `172.20.0.2 → .2 与 .11 → .11 → .2 与 .11 → .2`，各地址均使用 8080 端口。课程详情响应头把这些地址对应到实际处理请求的实例。脚本输出 `PASS Week 12 course-service scaling`，退出码为 `0`。用独立的实验标识 `1796629135350-50497c55` 复跑全部四阶段，也以 `0` 退出。截图 03、04 截自 PowerShell 窗口中重看的首次实验原始输出。

| 截图 | 对应内容 |
| --- | --- |
| [03 基线和双实例](screenshots/03-baseline-and-dual.png) | 创建 A、两个响应头和同一条课程的字段 |
| [04 停止和缩容](screenshots/04-stop-and-scale-in.png) | 副本读 A、写 B、读回 B，原实例恢复后读回 A 和 B |

## 4. 复盘说明

- A 在只有 `course-1` 时写入。扩容后，`course-2` 对同一 ID 返回 `200`，`ownerId`、`title`、`sourceReference` 也与写入响应一致。这证明副本可以读取扩容前的数据。
- 原实例停止时，副本已启动并能访问共享 MySQL。网关刷新 Nacos 列表后继续把请求送到副本。课程创建还依赖用户服务验证 `ownerId`。本次保留了 RabbitMQ，供现有课程通知流程使用。恢复时等待原实例重新注册并实际返回 `200`，再移除副本。
- 共用的 MySQL 仍然承担全部课程查询和写入。数据库连接、锁或 I/O 饱和时，增加应用实例会增加数据库压力。数据库不可用时，两份应用都缺少读写所需的依赖。
- Windows 保留端口导致 Nacos 的 9848 宿主机映射启动失败，本次改用 19848，网关用 18088。Compose 内部注册和发现地址依旧是 `nacos:8848`，Java 客户端的内部 gRPC 端口仍是 9848。网关健康接口先于课程路由就绪，本次用实际业务请求确认发现已刷新。本次验证覆盖实例启停后的业务可用性，未测吞吐量和零中断切换。

### 作业系统填报

1. **扩容方案**　选择个人项目 CourseLens 的课程服务。两个实例共用 `courselens_course` MySQL 数据库，业务请求通过同一个 JWT 网关转发。先运行一个实例，再通过 Compose 加入副本，恢复后缩回一个实例。<https://github.com/enshanou/microservices-practice-2420100402>
2. **多实例配置**　原实例和副本复用同一个镜像和数据库配置，标识分别为 course-1 和 course-2。Compose 显示两个容器运行，Nacos 在同一个 course-service 下显示两个健康实例。上传截图 01、02。
3. **扩容验证**　同一条基线课程由 course-1 和 course-2 分别返回，响应头可识别处理实例。停止原实例后，副本读回基线并写入、读回新课程。缩容后原实例读回两条数据，脚本退出码为 0。上传截图 03、04。
4. **复盘说明**　课程数据保存在共享 MySQL，新增实例能用同一 ID 读到扩容前的记录。停止一个实例后，剩余实例和数据库必须就绪，网关也要完成发现刷新。共享数据库出现瓶颈或故障时，单独增加应用实例无法解决。
