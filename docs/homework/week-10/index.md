# Week 10 Nacos Config

仓库链接 [enshanou/microservices-practice-2420100402](https://github.com/enshanou/microservices-practice-2420100402)

## 1. 配置中心

用户、课程和任务服务引入 Nacos Config Starter，通过 `spring.config.import` 导入各自的日志级别。`course-service` 的两个实例读取同一项配置。首次部署先按 [README](../../../README.md) 配置 `.env`、启动 Nacos 并完成管理员初始化。已运行 Nacos 的机器，在仓库根目录打开 Git Bash：

```bash
bash scripts/config-test.sh --seed
export WEEK10_CONFIG_ENV=dev
export WEEK10_ACTUATOR_ENDPOINTS=health,loggers
docker compose up -d --build
bash scripts/config-test.sh --check
```

`--seed` 发布 dev/test 共六条配置，`--check` 读取四个实例的实际日志级别并与 Nacos 中当前值比对。首次构建需要等待 Maven 构建完成。只切换环境时可省去 `--build`。

## 2. 多环境配置

本地开发用 `COURSELENS_CONFIG_dev`，测试和演示用 `COURSELENS_CONFIG_test`。两组使用同名 Data ID。dev 的用户、课程、任务服务分别使用 DEBUG、INFO、DEBUG，test 统一为 WARN。prod 的 Group 和样例已列在 [配置说明](../../configuration.md)，供生产部署使用。

在同一个 Git Bash 验证 test：

```bash
export WEEK10_CONFIG_ENV=test
docker compose up -d --no-build
bash scripts/config-test.sh --check
```

切回 dev 继续第 3 节。切换环境需要重新创建使用该环境变量的服务容器，环境内更新日志级别可以动态生效。

## 3. 动态配置验证

```bash
export WEEK10_CONFIG_ENV=dev
docker compose up -d --no-build
bash scripts/config-test.sh
echo "exit=$?"
```

脚本先验证各服务读取的值，随后将 dev 的 `task-service.properties` 日志级别从 DEBUG 改为 ERROR，观察任务服务的 `configuredLevel`、`effectiveLevel`，再恢复原值并复核。变更前后的容器 ID、镜像 ID、启动时间和重启次数应一致。全部断言通过时，末尾显示 `PASS Week 10 Nacos Config tests` 和 `exit=0`。

## 4. 安全配置

`.env.example` 提供本机设置项及占位值，真实密码、签名密钥和 API Key 存于被 Git 忽略的 `.env`。Nacos 记录和示例仅含日志级别。验收时临时启用只读日志端点，脚本通过 Docker 内部网络读取，网关不转发管理接口。

```bash
git check-ignore .env
git ls-files -- .env
```

第一条应显示 `.env`，第二条应为空。截图后若需恢复默认管理端点，可以运行 `unset WEEK10_ACTUATOR_ENDPOINTS` 和 `docker compose up -d --no-build`。如果之前在本机 `.env` 中开启过 `loggers`，把该设置改回 `WEEK10_ACTUATOR_ENDPOINTS=health`。

## 本机验证记录

2026-11-29 在原仓库 Compose 环境实测。初始化生成 6 条 dev/test 配置，重复运行保留原条目。dev 的用户、课程、任务和课程副本分别读取 DEBUG、INFO、DEBUG、INFO；test 的四个实例均为 WARN。任务服务在 dev 从 DEBUG 热更新到 ERROR，再恢复 DEBUG，前后容器 ID、镜像 ID、启动时间和重启次数一致。脚本退出码为 0，网关健康检查返回 HTTP 200。见 [脚本实测输出](evidence/config-test.txt)。

三个服务通过 JDK 25 的 Maven 测试，用户服务 3 项、课程服务 9 项、任务服务 19 项。Docker 内 Maven 下载遇到 TLS 握手失败，本机使用 Maven 缓存离线打包，再用仓库 Dockerfile 的运行阶段制作镜像完成实测。已构建过镜像的本机截图时可用 `docker compose up -d --no-build`。

## 截图与上传

使用 Windows 的 `Win+Shift+S` 框选并保存为 PNG，位置是本周的 `screenshots/`。只截配置列表或脚本输出。

| 作业系统小题 | 文件名 | 截图操作 |
| --- | --- | --- |
| 1. 配置中心 | `01-nacos-config-list.png` | 浏览器打开 [Nacos 控制台](http://127.0.0.1:18080/)，登录后进入「配置管理 → 配置列表」，选择 `public`，截取 Data ID 和 Group 列。 |
| 1. 配置中心 | `02-dev-config-read.png` | 运行第 1 节的 `--check`，截图包含 `COURSELENS_CONFIG_dev` 及用户、课程、任务和课程副本的 PASS 行。 |
| 2. 多环境配置（选留） | `03-test-config-read.png` | 运行第 2 节，截图包含 `COURSELENS_CONFIG_test` 和各实例的 WARN。可留作仓库证据。 |
| 3. 动态配置验证 | `04-dynamic-refresh.png` | 运行第 3 节，截取 `Published`、ERROR 的 PASS、`Restored`、恢复后 PASS、Before/After 和 `exit=0`。 |

## 作业系统可填写文字

1. **配置中心**

   我给用户、课程和任务三个 Spring Boot 服务接入了 Nacos Config，将服务日志级别集中维护。使用配置列表核对 Data ID，再运行脚本比较各服务实例实际生效的日志级别。
2. **多环境配置**

   本地开发使用 `COURSELENS_CONFIG_dev`，自动测试或演示使用 `COURSELENS_CONFIG_test`。两组有同名的三个 Data ID，各自保存独立的日志策略。切换后，dev 实例显示 DEBUG 或 INFO，test 实例统一为 WARN。另提供 prod 分组与配置样例。
3. **动态配置验证**

   脚本在 Nacos 发布任务服务日志级别变更，观察实际值从 DEBUG 变成 ERROR，再恢复为 DEBUG。前后容器、镜像、启动时间和重启次数一致，验证了无需重启或打包即可生效。
4. **安全配置**

   MySQL 密码、Nacos 认证凭据、JWT 签名密钥和模型 API Key 通过本机环境变量注入。`.env.example` 仅保存变量名和占位值，Git 已忽略真实的 `.env`。Nacos 只存非敏感日志配置，临时开放的日志验证接口为只读，并从容器网络访问。
