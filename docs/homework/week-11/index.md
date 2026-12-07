# Week 11 · RabbitMQ 异步消息

作业系统仓库链接：<https://github.com/enshanou/microservices-practice-2420100402>

## 1. 设计领域事件

课程创建成功是已经发生的业务事实。课程服务负责校验并保存课程，用户服务负责生成课程通知，两边通过 CourseCreated 传递课程 ID、所有者 ID、课程标题和事件 ID。课程创建接口无需等待通知写入。见[事件契约和完整消息 JSON](../../messaging.md)。运行第 4 节脚本，比较创建 API 返回的 courseId 与通知记录中的 courseId。

本机实测：创建课程后，通知记录的 courseId 与课程接口返回值一致。

## 2. 集成 RabbitMQ

根目录 Compose 启动 RabbitMQ 4.3.6 管理版。两个课程实例共用待发表，用户服务监听课程通知队列。新环境先按仓库 README 准备本机 .env、初始化 Nacos。已有环境从仓库根目录打开 Git Bash，运行：

```bash
docker compose up -d --build
docker compose ps
docker compose exec -T rabbitmq rabbitmqctl list_queues name consumers messages_ready messages_unacknowledged
```

待数据库、Nacos 和服务就绪后检查队列。消费者连接后 consumers 至少为 1，已处理完的队列 Ready 可以为 0。

本机实测：指定镜像的健康检查通过。队列 courselens.user.course-notifications 有 1 个消费者，消费完成后 Ready 和 Unacked 都为 0。课程服务 9 项、用户服务 3 项 Maven 测试通过。本机镜像使用 JDK 25 打包的 JAR 和项目 Dockerfile 的运行阶段构建。再次截图可直接运行 `docker compose up -d --no-build`。

## 3. 可观察证据

先运行第 4 节脚本，再查看近十分钟的服务日志：

```bash
docker compose logs --since=10m --no-color course-service course-service-replica user-service | grep -E 'Published CourseCreated|Consumed CourseCreated'
```

取同一个 eventId 的 Published 和 Consumed 行，与脚本 AFTER 中的 eventId 对照。BEFORE 是新建用户的空通知列表，AFTER 是消费后从用户服务查回的记录。

2026-12-05 实测的两轮记录如下。每个事件均在课程服务 Published 日志、用户服务 Consumed 日志和通知查询响应中出现。

| 发布实例 | eventId | courseId |
| --- | --- | --- |
| course-service | 46eb8c8f-168c-46af-911a-1c84de8ed6f8 | dd637bec-259a-45db-8c71-7ed4aacd5f4b |
| course-service-replica | 8553eb7b-6a62-42e5-a65f-ab8c71219a93 | 7e4df3c8-8d6d-4a9f-9807-6266b0246b6c |

## 4. 测试

```bash
bash scripts/message-test.sh
echo "exit=$?"
```

脚本从网关容器内通过 Compose 网络调用两个服务。每次创建独立的用户和课程，先断言通知列表为空，再轮询最多 30 次，检查只新增一条通知，逐项比对课程 ID、用户 ID、标题和事件 ID 格式。异常、超时或字段不符均以非零状态退出。

本机连续运行两次，每次新用户的通知从 0 条变为 1 条，输出 PASS Week 11 RabbitMQ course notification，脚本退出码均为 0。

## 自己截图与上传

在本机按 **Win + Shift + S**，截图存入本页同级的 `screenshots/`，再到作业系统对应小题上传。

| 图片 | 操作和截图范围 | 作业系统 |
| --- | --- | --- |
| 01-rabbitmq-queue.png | 打开 <http://127.0.0.1:15672>，本机演示默认账号 courselens、密码 courselens-local-demo；若已设置 RABBITMQ_USER/PASSWORD，使用自定义值。点 Queues and Streams，进入 courselens.user.course-notifications，截队列名、Consumers 和消息计数。 | 第 2、3 题 |
| 02-message-logs.png | 运行第 3 节日志命令，截到同一 eventId 的发送和消费两行。 | 第 2、3 题 |
| 03-message-test.png | 运行第 4 节两条命令，保留 BEFORE、CREATED、AFTER、PASS 和 exit=0。 | 第 3、4 题 |

## 作业系统填写文字

1. **设计领域事件**：我选择课程创建后的用户通知作为异步场景。课程服务在保存课程时记录 CourseCreated 事件，用户服务收到后生成课程通知。两个服务使用事件 ID 关联记录，用户能够通过课程 ID 核对通知来源。
2. **集成 RabbitMQ**：在根目录 Compose 加入 RabbitMQ 管理版，生产者发送持久化课程事件，消费者写入通知表。通过队列的消费者数量和同一事件的收发日志验证集成。
3. **可观察证据**：用管理台查看课程通知队列，并按事件 ID 对照两个服务的日志。调用课程创建接口前后查询同一用户的通知列表，核对新增记录的课程 ID。
4. **测试**：运行 scripts/message-test.sh 创建独立测试用户和课程，脚本轮询用户通知接口并校验事件字段，以 PASS 和退出码零作为整条异步流程的通过条件。
