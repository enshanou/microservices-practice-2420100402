# Week 14 · 通知服务与学习统计服务

## 服务与接口

- notification-service 监听 RabbitMQ 并将通知写入独立 MySQL 数据库，支持列表、未读数量、单条已读和全部已读。
- statistics-service 监听同一业务交换机的独立队列，在自己的 MySQL 库持久化事件，并按登录用户提供学习统计和 1–90 天趋势。
- 两个服务均向 Nacos 注册，暴露 /actuator/health、/actuator/prometheus，经 Gateway 接收鉴权后写入的 X-User-Id（课程 ownerId UUID）。容器业务端口 8080。

| 方法及路径 | 返回 |
|---|---|
| GET /api/notifications | 通知数组，每项含 id、type、courseId、taskId、title、message、createdAt、read |
| GET /api/notifications/unread | count |
| PATCH /api/notifications/{id}/read | 更新后的通知 |
| PATCH /api/notifications/read-all | 本次已读更新的 count |
| GET /api/statistics?days=7 | coursesCreated、totalTasks、succeededTasks、failedTasks、averageProcessingMs、totalVideoSeconds、trend |

趋势每项含 date、coursesCreated、totalTasks、succeededTasks、failedTasks、totalVideoSeconds。日期按 UTC 统计，无事件的日期补零，汇总字段统计已接收的全部事件。totalTasks 统计已进入终态的任务。耗时从任务首次创建到成功或失败的时间差（包括排队、转写和生成）。无真实耗时样本时 averageProcessingMs 为 null。视频秒数来源为转写程序的 ffprobe 测量结果；未提供测量值时不加总，重复的真实任务事件按事件 ID 去重。

## RabbitMQ 事件与可靠性

| 事件 | routing key | 来源 | 数据 |
|---|---|---|---|
| CourseCreated | course.created.v1 | course-service | eventId、courseId、ownerId、title |
| TaskFinished | task.finished.v1 | task-service | eventId、taskId、courseId、ownerId、title、status、processingMs、videoSeconds、occurredAt |

交换机 courselens.events 为直连型耐久交换机。两个新增消费者分别使用 courselens.notifications.events、courselens.statistics.events 耐久队列，每个队列绑定两种事件。原 user-service 课程事件绑定仍可工作。任务回调将完成时间与任务状态在同一数据库事务中持久化。后台 relay 以行锁领取未发送终态记录，并等待 RabbitMQ publisher confirm 和 mandatory return，收到确认才写入 published_at。失败保留记录供重试。任务事件 ID 由 task.finished:{taskId} 生成稳定的 UUID，消费者以 eventId 主键去重，数据库写入失败由 RabbitMQ 重新投递。读取通知不会覆盖另一用户通知或重置已经已读的通知。

CourseCreated 的现有消息体未记录课程创建时刻，因此统计的课程日期为消费者首次持久化时刻。新表通过 CREATE TABLE IF NOT EXISTS 初始化，不改变任务原表；升级前已结束任务缺少可靠事件时刻和用户快照，不生成伪造的历史数据。

## 测试

在各服务目录以 JDK 25 运行 mvnw.cmd -B -ntp test。通知服务测试覆盖课程和任务事件重复投递、HTTP 未读计数、跨用户读操作、单条及全部已读。统计服务测试覆盖重复事件、按用户聚合、真实视频秒数和耗时均值、无数据日期补零。TaskEventTests 验证终态时间与实际视频时长的持久化。H2 测试以 MySQL 兼容模式运行，完整 RabbitMQ/MySQL/Nacos 链路由 Compose 环境验证。

配置项见 compose.final.yaml 和各服务 application.yml。
