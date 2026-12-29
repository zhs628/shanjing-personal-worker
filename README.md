# 山径个人 Worker

独立 Cloudflare Worker，单用户、一个固定 SQLite Durable Object。端到端加密同步协议兼容山径 V1；客户端加密，服务仅保存密文和版本。设置 OWNER_SPACE 为山径中的同步空间标识（64 位小写十六进制），不是配对码。首次保存成功绑定该空间，不能通过改 secret 将该 Worker 转给另一用户。迁移时保留旧数据，先让持有完整数据的设备初始化新 Worker，再让其他设备拉取。默认不开放任何数据，未配置之前同步返回 503。

受控浏览工作区只提供本 Worker 自有的两个第一方示例页面，支持页内搜索、导航和可见文本回传。不是通用虚拟机，不代理第三方网页，不进行指纹修改或第三方认证。现有音乐工作台 MCP relay 没有改动。

部署：GitHub 私有仓库根目录连接 Cloudflare Workers Builds，生产分支 main，npx wrangler deploy。不要创建预览部署或把密钥提交到 Git。每个用户独立部署一个 Worker。

## Tiny Browser 独立传输接口

部署只需更新 worker.mjs，无需新增 Secret。使用已登记并曾成功连接此 Worker 的山径 AI 设备。Worker 只读核验已绑定的设备码摘要，不触发首次配对或断开 MCP。宿主在本地生成中转专用凭据，不将设备码或凭据交给客体网页，不写进静态文件。

在独立工作区的宿主引擎中导入 tiny-fetch.mjs，把原先抛错的 fetch 回调换为 `fetch: createTinyFetch(cfg.client)`。cfg.client 是宿主已有的设备 id 和 code。不同站点不共享本地存储，独立工作区需另行接入。调用 tab.navigate(url) 发起导航，保留原离线测试入口。此目录不改变现有工作区页面和地址栏。

POST /tiny/v1/fetch 要求受支持的 Origin 和设备派生的 Bearer 凭据。请求和响应分别用 X-Tiny-Request、X-Tiny-Response 传输 Base64 UTF-8 JSON 元数据，正文为二进制。外层状态代表中转结果，内层保留 HTTP 状态、选定响应头和原始重定向，由引擎决定下一跳。只允许主应用和独立实验室作为浏览器来源。上游使用 HTTP(S) 标准端口域名，客体请求头（User-Agent、Origin、Referer、Sec-* 及站点自定义头）原样转发，但不转发 Authorization、X-Api-Key、逐跳头和 X-Forwarded-*、CF-* 等网络身份头，也不转发宿主 Cookie。仅在 guestJar 开启时通过 HTTPS 传递客体 Cookie，由 WASM 内核按域和路径管理，关闭会话即清空。不支持 WebSocket 或直连 IP。域名检查不做 DNS 解析，依赖 Workers 公网出站环境，勿绑定内网服务。上传由客户端缓冲，下载流式返回，超时 30 秒。

## AI 多客户端连接

同一设备编号可同时保持最多 16 个连接，不会互相断开。每个 MCP 请求只发给最近连接的在线客户端；它断开后由其他在线客户端接手。不同设备编号仍使用各自的 MCP 地址。运行 `node --test tests/relay.test.mjs` 验证连接路由。
