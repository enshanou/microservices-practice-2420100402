# Week 14 · 笔记服务拆分

## 服务职责

- task-service 保留原有工作台 /api/tasks/notes、视频与合集入口，管理任务生命周期、课程与字幕来源、笔记结果、个人修订、版本冲突校验和偏好记录。已有的笔记读取与编辑使用原表结构。
- note-service 作为独立 Spring Boot Web 服务注册至 Nacos，负责模型选择、长字幕分段整理、校对、摘要、知识要点、思维导图、解释与举例。环境变量 NOTES_*（模型地址、API Key、模型名）只由 note-service 读取。
- 当前 `compose.yaml` 将 `NOTE_SERVICE_URL` 设为 `http://note-service:8080`，task-service 直接通过 Docker 内网调用笔记服务。该地址为空时，代码才会从 Nacos 获取实例。远程生成期间每隔约 30 秒更新任务进度时间，保持任务租约；任务被接管时旧任务不能覆盖新结果。
- note-service 按生成请求的 SHA-256 指纹缓存成功生成的 JSON，最多 32 条或 800 万字符，按最近访问顺序淘汰。本缓存仅在实例进程内有效，重启会清空。task-service 持久化最终结果及编辑后的版本。

## 接口和配置

内部接口由 task-service 调用，工作台仍使用原来的网关 API。

| 路径 | 方法 | 请求与响应 |
| --- | --- | --- |
| /internal/notes/config | GET | 返回配置状态、默认模型及可用 provider 列表 |
| /internal/notes/generate | POST | taskId、title、model、transcript、options、style；返回结构化笔记 JSON |
| /internal/notes/explain | POST | title、text、mode、provider；返回 answer |
| /actuator/health | GET | 健康状态 |
| /actuator/prometheus | GET | 模型操作耗时及结果指标 |

Nacos 服务名为 note-service，默认端口 18085，支持 SERVER_PORT、NACOS_SERVER_ADDR、NACOS_USERNAME、NACOS_PASSWORD、NACOS_NAMESPACE 和 NACOS_GROUP。

task-service 参数 NOTE_CONNECT_TIMEOUT_MS（默认 2000）和 NOTE_OPERATION_TIMEOUT_MS（默认 1800000）控制请求超时。笔记服务每批校对和生成最多等待 240 秒，选段解释最多等待 90 秒。本地测试可使用 NOTE_SERVICE_URL 指定固定地址。

联调可显式设置 NOTES_MOCK_ENABLED=true，无需模型 Key。生成内容带有联调模式标识，仅从字幕提取要点、保留待复核段落以及返回选段提示，便于重复验收 HTTP 调用、任务状态、内容持久化和监控。真实 AI 模式使用原来的 NOTES_API_BASE_URL、NOTES_API_KEY、NOTES_MODEL 或各 provider 前缀配置。

## 监控与测试

- note_operations_seconds_count、note_operations_seconds_sum、note_operations_seconds_max 使用 operation（generate/explain）和 outcome（success/failure）标签。Prometheus 使用 sum/count 计算平均操作时长。
- note_model_http_seconds_count、note_model_http_seconds_sum、note_model_http_seconds_max 使用 provider 和 outcome 标签，仅真实模型 HTTP 调用产生该时序。
- note_model_mock_enabled 标记联调模式是否启用，1 代表启用，0 代表关闭。
- note_generation_cache_hits_total 统计成功生成缓存命中。
- note-service 的 NoteApiTests 使用内置联调模型测试长字幕结果、缓存、失败请求、选段解释以及 Prometheus 暴露；ModelNotesTests 使用本机 HTTP 假模型验证真实 provider 协议、长字幕分段、校对和解释输入。
- task-service 的 ApiTests 使用本机 HTTP 模拟 note-service 接口，继续覆盖笔记读取、保存、修订、版本冲突、旧格式兼容和合集处理。

在两个服务目录分别执行 mvnw.cmd test 可运行测试套件。
