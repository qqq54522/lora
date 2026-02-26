# LoRA 训练器 - 部署指南

## 📋 概述

本应用已改造为多用户版本，支持：
- 用户注册/登录
- 每个用户独立的 API 配置
- SQLite 数据库存储

## 🚀 快速开始

### 本地运行

```bash
# 安装依赖
npm install

# 启动服务器
npm start

# 生产模式启动
npm run start:prod
```

服务器默认运行在 `http://localhost:3000`

### 环境变量

| 变量 | 说明 | 默认值 |
|------|------|--------|
| `PORT` | 服务器端口 | 3000 |
| `NODE_ENV` | 运行环境 | development |

## 🌐 部署到云平台

### 方案 1: Render (推荐新手)

1. 在 [Render](https://render.com) 注册账号
2. 创建新的 Web Service
3. 连接你的 GitHub 仓库
4. 配置：
   - Build Command: `npm install`
   - Start Command: `npm run start:prod`
   - Environment: `NODE_ENV=production`
5. 点击部署

Render 会自动分配一个 `xxx.onrender.com` 域名。

### 方案 2: Railway

1. 在 [Railway](https://railway.app) 注册
2. 新建项目，选择 "Deploy from GitHub repo"
3. 选择你的仓库
4. Railway 会自动检测 Node.js 项目并部署

### 方案 3: 自有服务器 (Linux)

```bash
# 1. 安装 Node.js 18+
curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -
sudo apt-get install -y nodejs

# 2. 克隆代码
git clone <your-repo-url>
cd lora-trainer

# 3. 安装依赖
npm install

# 4. 使用 PM2 管理进程
npm install -g pm2
pm2 start server.js --name lora-trainer
pm2 save
pm2 startup

# 5. 配置 Nginx 反向代理 (可选)
sudo apt install nginx
```

Nginx 配置示例 (`/etc/nginx/sites-available/lora-trainer`):

```nginx
server {
    listen 80;
    server_name your-domain.com;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_cache_bypass $http_upgrade;
    }
}
```

### 方案 4: Docker

创建 `Dockerfile`:

```dockerfile
FROM node:18-alpine

# 安装 better-sqlite3 编译依赖
RUN apk add --no-cache python3 make g++

WORKDIR /app

COPY package*.json ./
RUN npm install --production

COPY . .

ENV NODE_ENV=production
ENV PORT=3000

EXPOSE 3000

CMD ["node", "server.js"]
```

构建和运行：

```bash
docker build -t lora-trainer .
docker run -d -p 3000:3000 -v ./data:/app/data lora-trainer
```

## 🔒 安全建议

### 生产环境必做

1. **启用 HTTPS**
   - 使用 Let's Encrypt 免费证书
   - 或通过 Cloudflare 代理

2. **设置环境变量**
   ```bash
   export NODE_ENV=production
   ```

3. **数据库备份**
   - 定期备份 `lora-trainer.db` 文件
   - 可以使用 cron 定时任务

4. **限流保护** (可选)
   - 使用 Nginx 的 `limit_req` 模块
   - 或添加 rate-limiting 中间件

### 数据库位置

SQLite 数据库文件位于项目根目录：
- `lora-trainer.db` - 主数据库文件
- `lora-trainer.db-wal` - WAL 日志文件
- `lora-trainer.db-shm` - 共享内存文件

## 📁 文件结构

```
├── server.js          # 主服务器
├── db.js              # 数据库模块
├── auth.js            # 认证模块
├── auth-client.js     # 前端认证
├── index.html         # 主页面
├── style.css          # 样式
├── app.js             # 前端主逻辑
├── lora-trainer.db    # SQLite 数据库 (运行后生���)
└── ...
```

## 🔧 常见问题

### Q: better-sqlite3 安装失败？

这是一个原生模块，需要编译环境：

**Windows:**
```bash
npm install --global windows-build-tools
```

**Linux:**
```bash
sudo apt-get install build-essential python3
```

**macOS:**
```bash
xcode-select --install
```

### Q: 如何迁移到 PostgreSQL？

当用户量增长后，可以考虑迁移到 PostgreSQL：
1. 导出 SQLite 数据
2. 修改 `db.js` 使用 `pg` 模块
3. 导入数据到 PostgreSQL

### Q: 如何添加域名？

1. 购买域名（阿里云、腾讯云等）
2. 添加 A 记录指向服务器 IP
3. 配置 Nginx 或直接在平台设置自定义域名
4. 申请 SSL 证书

## 📞 支持

如有问题，请提交 Issue 或联系开发者。
