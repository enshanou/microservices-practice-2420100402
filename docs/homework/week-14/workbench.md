# Week 14 · 工作台与网关
## 启动与登录
最终模式以 `WORKBENCH_MODE=final` 和网关 `FINAL_MODE=true` 显式开启。通过最终 Compose 启动后，在浏览器打开配置的工作台公开地址（默认 `http://127.0.0.1:28090`）。使用已配置的 `week09-user` 或 `week09-admin` 账号登录。
- 登录请求发送给用户服务的 `/api/auth/login`，经过网关。
- 工作台服务器将 JWT 保存在进程内会话中，浏览器仅接收不透明 HttpOnly、SameSite=Strict 会话 cookie。JWT 有效期最多 15 分钟，到期需重新登录。
- 用户身份由网关校验签名后的用户名、角色和用户服务 `/api/auth/me` 推导。普通账号与管理员分别拥有独立且稳定的业务用户 UUID；原有数据可借助 `AUTH_FINAL_USER_ID` 和 `AUTH_FINAL_ADMIN_ID` 配置绑定。
- 两个账号均可以维护自身课程、生成或修改笔记、提交任务、上传或转写视频、导出笔记。
- `WORKBENCH_MODE=legacy` 保留上一阶段原有工作台与登录配置。

## 业务操作
- 课程资料 → 新建课程 → 上传字幕、链接转写或上传视频 → 任务记录 → 打开学习页。模型与视频转写依赖原有配置和 worker。
- 右上角铃铛提示未读消息；进入消息中心可查看通知、逐条标为已读或全部标为已读。
- 左侧学习统计可切换近 7、14、30 天，显示新建课程、处理任务与结果、处理耗时和视频总时长，并查看每日趋势。事件数据从最终版本启动并产生相关事件后累计，统计时间按 UTC 日分组。没有耗时样本时显示 —。

## 配置与转发
- frontend: `WORKBENCH_MODE=final`，`WORKBENCH_GATEWAY_URL=http://gateway-service:8080`，`WORKBENCH_BIND=0.0.0.0`，`WORKBENCH_PUBLIC_ORIGIN=http://127.0.0.1:28090`（以实际公开地址为准）。
- gateway: `FINAL_MODE=true`，`NOTIFICATION_SERVICE_URL=http://notification-service:8080`，`STATISTICS_SERVICE_URL=http://statistics-service:8080`，`METRICS_PORT=9090`，沿用 JWT/Nacos/用户和任务服务配置。
- user-service: `AUTH_ENABLED=true`、`AUTH_FINAL_ENABLED=true`，沿用 JWT 密钥和两个密码哈希配置。用户名与对应业务用户通过服务内配置关联。
- Notion 凭据可选通过工作台服务器 settings 文件的 `notionByUser` 按用户名配置。文件和 token 不得放在 public 目录。
- Prometheus 在 Compose 内部通过 `gateway-service:9090/metrics` 采集 `http_server_requests_seconds_count` 与 `http_server_requests_seconds_sum`。标签仅为方法、路由类别和 HTTP 状态。
