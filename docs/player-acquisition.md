# 游戏访问与新账号来源

## 发布顺序

1. 在目标环境按现有业务迁移流程应用 `0110_player_acquisitions`，再发布 API。该表在业务库，不需要修改 Better Auth schema 或 Umami 数据库。旧账号无回填。跨域网关若自定义请求头白名单，放行 `x-daoyou-acquisition`。
2. 两个游戏客户端使用同一个游戏站点 ID，构建时设置 `VITE_UMAMI_SCRIPT_URL`（完整 HTTPS 脚本地址）和 `VITE_UMAMI_WEBSITE_ID`。Vite 不自动读取项目 env 文件，变量须进入构建进程。未配置任一项时不加载、不采集、不传来源。第三方部署应使用自己的实例和站点；不要在测试构建中使用正式站点 ID。
3. 发布两个 Astro 官网，最后更新 README。官网保留各自的统计站点和原有 GA4。上线前确认隐私说明涵盖第三方脚本、访问统计与 30 天来源存储，检查两个客户端域名的脚本和 `/api/send` 跨域权限。
4. 分别验证两个线路的首页、登录、注册页面及跨域跳转。统计服务不可用时注册、登录不应受影响。关闭采集时移除客户端两个变量并重新构建；不要回滚已写入的业务表。

## 口径

- 手工推广链接：`?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=hero_cn`。标签限 1–64 位 ASCII 字母、数字、下划线和连字符，统一小写。来源缺失时只识别少量已知外部站点，其他归为 `direct`（包含无法识别）。
- 各浏览器来源隔离。官网向游戏链接传递这四项、`dy_site` 和原始毫秒时间 `dy_ts`。同一浏览器当前域的有效非直接来源保留 30 天，不因刷新续期。不同浏览器、设备和未经过链接的跨域访问无法合并。存储不可用时仅保留当前页面内的归因。启用浏览器 DNT 时不采集游戏事件或发送来源。
- `game_visit` 按客户端加载计，不是独立玩家数。页面取静态路由模板，忽略管理页面、查询、哈希、动态值、标题和原始 Referrer。`signup_started` 与 `signup_accepted` 表示密码注册提交和接口接受，不能作为新增账号数（重复邮箱也可能得到成功响应）。`login_completed` 为密码或验证码主动登录成功；不含恢复会话及 OAuth 回调。`character_creation_started` 是打开创角页，`character_created` 是保存成功，不保证是账号首个角色。`game_entered` 是当前客户端首次加载到有效角色。
- 真实注册以 `better_auth.user` 为准，按 `user_id` 左连接 `wanjiedaoyou_player_acquisitions`。只在账号新建后尝试记录，密码/OTP 走请求头，GitHub 走 Better Auth OAuth state；不会因已有账号登录重写。来源缺失或非法、采集关闭、写入失败都可能没有记录，不等同于 direct。渠道和触达时间均不可信，禁止用于授权及奖励。账号注销后清理记录。
- Umami 不绑定账号标识。官网与游戏不能按访客逐一拼接，不可将事件次数相除当作严格的去重注册转化率。
