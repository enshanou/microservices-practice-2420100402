# CourseCreated · 课程创建通知

用户创建课程后，CourseLens 在课程所有者的通知列表中增加一条记录。创建接口仍同步校验所有者是否存在；通知可以稍后到达。用户服务暂时离线时，已提交的课程仍可读取。

| 项目 | 取值 |
| --- | --- |
| 领域事件 | `CourseCreated`（AMQP type），第一版 |
| 生产者 | `course-service`，两个实例共用课程数据库 |
| 消费者 | `user-service`，将课程通知写入用户数据库 |
| Exchange | `courselens.events`，持久化 direct exchange |
| Routing key | `course.created.v1` |
| Queue | `courselens.user.course-notifications`，按上述键绑定的持久化队列 |
| 消费结果查询 | `GET /api/users/{ownerId}/course-notifications`，经网关访问需要 ADMIN 身份 |

消息体使用 UTF-8 JSON，AMQP 的 messageId 与正文 eventId 相同。

```json
{
  "eventId": "55b413d4-b9ce-4031-b4f4-0d4253477799",
  "courseId": "fe507bac-4487-466f-a44e-f006bd59b91b",
  "ownerId": "330ef14f-4f85-4683-9847-bbc91011a004",
  "title": "微服务异步消息实践"
}
```

1. `POST /api/courses` 在同一个数据库事务中写入课程及 `course_event_outbox`。事务回滚时两项一起撤销。
2. 后台任务每秒扫描待发事件，使用行锁在两个实例间分工。发送持久化消息，收到 broker 确认并确认未被退回后才删除待发记录。发送失败记录 eventId，保留记录供下次重试。
3. 消费者写入 `course_notifications` 后才正常返回。若发布确认或消费确认丢失，可能出现重复投递；用户表以 eventId 为主键，同一事件产生一条通知。
4. 消费异常记录 eventId 和堆栈，有限重试耗尽后拒绝消息。该演示未配置死信队列，永久失败通过错误日志排查。

[运行命令、验证结果与截图位置](homework/week-11/index.md)
