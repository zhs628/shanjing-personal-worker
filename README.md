# 山径个人 Worker

此 Worker 的同步、AI 中继和 Tiny Browser 中转接口无需身份验证。知道 Worker 地址的客户端可以访问服务；同步接口仍保存客户端加密的快照，写入使用版本号避免意外覆盖。连接编号只用于将 AI 请求路由到相应会话，不进行身份验证。未指定编号时 `/browser` 和 `/mcp` 使用默认会话。

已有同步数据保留在原有 Durable Object 中。开放访问意味着任何客户端可以请求中转、占用配额，并读取或覆盖同步密文；客户端加密仍由应用负责。

部署通过 Cloudflare Workers Builds 跟踪 main，执行 `npx wrangler deploy`。现有 Durable Object 绑定继续使用。运行 `node --test tests/*.test.mjs` 验证连接路由和开放访问。
