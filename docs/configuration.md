# CourseLens 配置中心

三个 Spring Boot 服务使用 Spring Cloud Alibaba Nacos Config，按 `spring.config.import` 读取 `<spring.application.name>.properties`。根目录 Compose 为三个服务及课程副本启用 `week10-config` profile。课程副本与主实例使用同一个 Data ID。业务服务的日志由 Spring Cloud 配置变更事件更新，可通过内部只读 Actuator 接口观察。

## Data ID 与环境

本地配置 Namespace ID 默认为 `public`。Compose 使用 `WEEK10_CONFIG_ENV` 选择 `COURSELENS_CONFIG_<环境>`。服务注册继续使用原有的 `NACOS_NAMESPACE` 和 `NACOS_GROUP`。配置读取的 Namespace ID 由 `NACOS_CONFIG_NAMESPACE` 指定。

| 环境 | Group | Data ID | 用途 | 日志级别样例 |
| --- | --- | --- | --- | --- |
| dev | `COURSELENS_CONFIG_dev` | `user-service.properties` | 本地开发的用户服务日志 | DEBUG |
| dev | `COURSELENS_CONFIG_dev` | `course-service.properties` | 本地开发的课程服务日志，含两个实例 | INFO |
| dev | `COURSELENS_CONFIG_dev` | `task-service.properties` | 本地开发的任务服务日志，供热更新验证 | DEBUG |
| test | `COURSELENS_CONFIG_test` | `user-service.properties` | 测试或演示时的用户服务日志 | WARN |
| test | `COURSELENS_CONFIG_test` | `course-service.properties` | 测试或演示时的课程服务日志，含两个实例 | WARN |
| test | `COURSELENS_CONFIG_test` | `task-service.properties` | 测试或演示时的任务服务日志 | WARN |
| prod | `COURSELENS_CONFIG_prod` | `user-service.properties` | 生产部署的用户服务日志样例 | INFO |
| prod | `COURSELENS_CONFIG_prod` | `course-service.properties` | 生产部署的课程服务日志样例 | INFO |
| prod | `COURSELENS_CONFIG_prod` | `task-service.properties` | 生产部署的任务服务日志样例 | INFO |

九个样例位于 [docs/nacos](nacos/)。本周运行 dev 和 test。prod 样例供部署时发布到生产 Nacos，配置独立的 `NACOS_CONFIG_NAMESPACE` 和部署凭据，选用 `WEEK10_CONFIG_ENV=prod`，保持管理端点为 `health`。课程脚本只操作 dev/test。Group 区分配置读取范围。部署时使用独立的项目环境和数据卷才能隔离业务数据。

## 初始化与读取

1. 按 [README](../README.md) 设置本机 `.env`，从根目录启动 Nacos 并完成首次管理员初始化。
2. 在仓库根目录用 Git Bash 执行 `bash scripts/config-test.sh --seed`，从样例创建六条 dev/test 配置。重复执行会显示 `KEEP` 并保留已有内容。
3. 设置 `WEEK10_CONFIG_ENV=dev` 或 `test`。选择环境后执行 `docker compose up -d` 让服务加载对应 Group。Git Bash 的 `export` 和 PowerShell 的 `$env:` 只在当前会话及其子进程生效。在本机 `.env` 保存后，各终端可以共用同一配置。
4. 本次迁移使用可选导入。未发布配置时服务使用本地日志默认值，验收脚本会检查 Nacos 记录并断言运行值，缺少配置时验收失败。

## 动态验证与密钥

临时设置 `WEEK10_ACTUATOR_ENDPOINTS=health,loggers` 后使用根 Compose 启动服务。脚本由网关容器从 Docker 内部读取 `/actuator/loggers/com.zjgsu.oes`，比对 `configuredLevel` 和 `effectiveLevel`。默认模式临时修改任务服务日志级别，等待变更生效并恢复原值，同时核对容器 ID、镜像 ID、启动时间和重启次数。`--check` 只读取。运行动态验证时请勿同时编辑该 Data ID。

Nacos 样例只有日志级别。Nacos 登录凭据、认证 Token 密钥、MySQL 密码、JWT 签名密钥和模型 API Key 由被 Git 忽略的 `.env` 或部署环境变量提供。默认只暴露健康检查，验收用的日志接口为只读，根 Compose 不向宿主机发布业务服务端口。

实现参考 [Spring Cloud Alibaba Nacos 进阶指南](https://sca.aliyun.com/docs/2025.x/user-guide/nacos/advanced-guide/)、[Nacos 3.2 Admin API](https://nacos.io/en/docs/v3.2/manual/admin/admin-api/) 和 [Spring Boot Actuator 端点](https://docs.spring.io/spring-boot/reference/actuator/endpoints.html)。
