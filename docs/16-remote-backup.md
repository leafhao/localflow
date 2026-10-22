# WebDAV / S3 兼容存储备份（0.6.1）

## 范围

远程备份是用户主动启用的可选功能，不做数据合并或多人协作。桌面主进程调用统一 Store.bundle 生成包含项目、任务、文档、上下文、设置和附件的 .localflow 完整归档，再上传并下载校验 SHA256。每次使用独立文件名，不覆盖/删除远端历史，不同步活动 SQLite，不自动恢复。完整包沿用现有200MB限制。

0.6.0误将用户所说rclone理解为外部命令行，0.6.1按澄清改为内置S3兼容存储直接配置，移除命令行执行代码与UI；WebDAV保留。旧rclone配置读取时转成停用S3并清除旧程序/remote字段，不触发任何外部命令或网络请求。

## S3 / CSTCloud 配置

在“备份与恢复 → 远程备份”选择“S3 兼容存储 / CSTCloud”。无需安装rclone，无需终端。

| 字段 | 填写说明 |
|---|---|
| Endpoint | 服务提供商的S3 API地址；按用户截图预填 https://s3.cstcloud.cn，无协议时补 https:// |
| Region | 按提供商要求填写，默认us-east-1 |
| Access Key ID | 输入账户分配的访问密钥ID，默认遮罩 |
| Secret Access Key | 配套密钥，默认遮罩 |
| Bucket | 已存在的存储桶名称，不是URL或路径，不从截图截断值猜测 |
| 备份目录前缀 | 默认LocalFlow，可留空或使用多级目录 |
| URL风格 | 默认Path-Style（endpoint/bucket/key）；也可选Virtual-Hosted-Style（bucket.endpoint/key） |

两项密钥一起填写，使用系统safeStorage异步加密后整体保存在本机remote-backup.json中；界面/API只返回hasS3Credentials，不返回密钥。保存后清空输入框，后续两项均留空保持原凭据；修改Endpoint、Region或Bucket后必须重填。可明确清除已存凭据。远程配置和凭据不进入工作区导出/备份，迁到其他机器需重配。钥匙串不可用或解密失败时拒绝保存/上传并提示，不降级明文。

连接使用内置AWS SDK v3、明确指定的凭据及SigV4签名，不使用环境变量中的AWS默认账户或外部命令。仅支持有效HTTPS和直接Endpoint，不跟随Region重定向；隔离测试允许回环HTTP。禁用非必须的新校验头以兼容第三方S3，成功判定仍使用完整回读SHA256。需要PutObject/GetObject权限；测试还需要DeleteObject以清理本次唯一小文件。无需列桶或建桶权限，不自动创建Bucket。

## WebDAV 配置

选择WebDAV，填写已创建的HTTPS目录、用户名和应用密码（Basic认证）。地址不能包含URL凭据、query或fragment，不跟随重定向；密码通过系统加密存储。留空保持原密码，修改地址/用户名需重填。服务器必须允许PUT/GET；测试还需允许删除本次临时文件。

## 使用与调度

1. 保存配置，点击“测试读写连接”；只创建、回读并删除独立小文件，失败会说明可能残留的测试文件名。
2. 点击“立即远程备份”。记录显示成功表示完整上传且下载内容校验通过；手动备份不要求开启定时。
3. 按需启用每小时/每天备份并保存。默认关闭，完全退出App后暂停，关闭窗口但进程仍在则继续；休眠结束/再次启动时在下次到期检查补执行，不安装常驻服务。
4. 启用定时时失败一小时后重试，手动可立即重试。配置保存、测试与运行互斥，换目标独立计算到期。全局失败提示及最近记录持久化；系统通知取决于用户设置和系统权限。

备份归档本身没有额外内容加密，应使用可信私有存储。远端不自动清理；本地backups/remote-outbox保留最近20份本程序归档（含失败归档），记录最多20条，清理不影响其他备份目录。

恢复时先在存储服务控制台/客户端将所需.localflow下载到本机，再选择原有“从备份恢复…”。恢复替换整个工作区，有确认、恢复前备份和并发校验。本轮不提供远端文件浏览、一键远端恢复或离线合并。

## 验证

- 核心、真实MCP、WebDAV和S3测试57/57通过。S3本地协议服务独立验证SDK生成的SigV4签名、Bucket/中文前缀、PUT/GET/DELETE、内容损坏/403/重定向/超时、凭据保留与清除、旧配置迁移；完整归档可在独立SQLite中恢复并读出附件。
- S3四项协议测试另在实际Electron Node运行时通过，见verification/s3-backup-protocol.json。
- 桌面验证见verification/remote-backup-source.json、remote-backup-packaged.json；验证表单、默认值、密钥遮罩及缺项校验、URL风格、持久化和最小窗口。
- 正式服务账户与钥匙串授权尚未验收。截图不包含可用密钥，本轮未向用户CSTCloud端点提交认证或数据；模拟协议服务通过不等于该供应商账户验收。

## 一手来源

- [AWS SDK v3 S3示例](https://docs.aws.amazon.com/sdk-for-javascript/v3/developer-guide/javascript_s3_code_examples.html)
- [S3 URL风格及v3配置](https://github.com/aws/aws-sdk-js-v3/blob/main/UPGRADING.md)
- [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage)：钥匙串与签名限制。当前App为本地ad-hoc签名，后续更新可能要求重新授权，不能解密时重填凭据。
- [WebDAV RFC4918](https://www.rfc-editor.org/rfc/rfc4918.html)
