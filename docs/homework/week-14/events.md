# Week 14 · 用户服务中的消息中心与学习统计

## 模块与接口

- [通知模块](../../../services/user-service/src/main/java/com/zjgsu/oes/NotificationController.java) 将通知写入用户库的 `notifications` 表，支持列表、未读数量、单条已读和全部已读。
- [统计模块](../../../services/user-service/src/main/java/com/zjgsu/oes/StatisticsController.java) 将事件写入同一用户库的 `learning_events` 表，按登录用户提供学习统计和 1–90 天趋势。
- [两个监听器](../../../services/user-service/src/main/java/com/zjgsu/oes/LearningEventListener.java) 在同一用户服务进程中运行。网关鉴权后写入 X-User-Id（课程 ownerId UUID），通过 user-service:8080 访问这两个模块。用户服务注册到 Nacos，暴露 /actuator/health 和 /actuator/prometheus。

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

在各服务目录以 JDK 25 运行 mvnw.cmd -B -ntp test。通知模块测试覆盖课程和任务事件重复投递、HTTP 未读计数、跨用户读操作、单条及全部已读。统计模块测试覆盖重复事件、按用户聚合、真实视频秒数和耗时均值、无数据日期补零。TaskEventTests 验证终态时间与实际视频时长的持久化。H2 测试以 MySQL 兼容模式运行，完整 RabbitMQ/MySQL/Nacos 链路由 Compose 环境验证。

RabbitMQ 和两个新增消费者都由根目录的 `compose.yaml` 启动，继续使用原有队列卷。用户服务启动时用 `schema.sql` 在原用户库中补建两张表。`NOTIFICATIONS_CONSUMER_ENABLED=false` 只关闭通知监听器，统计和第 11 周消费者仍然运行。
