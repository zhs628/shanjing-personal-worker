# 山径个人 Worker

独立 Cloudflare Worker，单用户、一个固定 SQLite Durable Object。端到端加密同步协议兼容山径 V1；客户端加密，服务仅保存密文和版本。设置 OWNER_SPACE 为山径中的同步空间标识（64 位小写十六进制），不是配对码。首次保存成功绑定该空间，不能通过改 secret 将该 Worker 转给另一用户。迁移时保留旧数据，先让持有完整数据的设备初始化新 Worker，再让其他设备拉取。默认不开放任何数据，未配置之前同步返回 503。

受控浏览工作区只提供本 Worker 自有的两个第一方示例页面，支持页内搜索、导航和可见文本回传。不是通用虚拟机，不代理第三方网页，不进行指纹修改或第三方认证。现有音乐工作台 MCP relay 没有改动。

部署：GitHub 私有仓库根目录连接 Cloudflare Workers Builds，生产分支 main，npx wrangler deploy。不要创建预览部署或把密钥提交到 Git。每个用户独立部署一个 Worker。
