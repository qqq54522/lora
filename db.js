// ============================================================
// db.js - 数据库模块 (SQLite)
// 管理用户、配置、文件等数据
// ============================================================

const Database = require('better-sqlite3');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');

const DB_PATH = path.join(__dirname, 'lora-trainer.db');

// 初始化数据库
function initDatabase() {
    const db = new Database(DB_PATH);
    db.pragma('journal_mode = WAL'); // 提升并发性能

    // 用户表
    db.exec(`
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL,
            email TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
    `);

    // 用户配置表 (每个用户的 AI API 配置)
    db.exec(`
        CREATE TABLE IF NOT EXISTS user_configs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            active_provider TEXT NOT NULL DEFAULT 'openai-compatible',
            provider_label TEXT,
            provider_url TEXT,
            provider_key TEXT,
            provider_model TEXT,
            provider_vision_model TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )
    `);

    // Session 表
    db.exec(`
        CREATE TABLE IF NOT EXISTS sessions (
            id TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            expires_at DATETIME NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )
    `);

    // 文件上传记录表
    db.exec(`
        CREATE TABLE IF NOT EXISTS uploads (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            filename TEXT NOT NULL,
            filepath TEXT NOT NULL,
            size INTEGER NOT NULL,
            uploaded_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )
    `);

    // 创建索引
    db.exec(`CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id)`);
    db.exec(`CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at)`);
    db.exec(`CREATE INDEX IF NOT EXISTS idx_uploads_user_id ON uploads(user_id)`);
    db.exec(`CREATE INDEX IF NOT EXISTS idx_user_configs_user_id ON user_configs(user_id)`);

    console.log('[db] Database initialized at:', DB_PATH);
    return db;
}

// ============================================================
// 密码加密工具
// ============================================================

function hashPassword(password) {
    // 使用 SHA-256 + 随机盐
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.pbkdf2Sync(password, salt, 10000, 64, 'sha256').toString('hex');
    return `${salt}:${hash}`;
}

function verifyPassword(password, storedHash) {
    const [salt, hash] = storedHash.split(':');
    const verifyHash = crypto.pbkdf2Sync(password, salt, 10000, 64, 'sha256').toString('hex');
    return hash === verifyHash;
}

// ============================================================
// 用户相关操作
// ============================================================

class UserDB {
    constructor(db) {
        this.db = db;
    }

    // 创建用户
    createUser(username, email, password) {
        const passwordHash = hashPassword(password);
        try {
            const stmt = this.db.prepare(`
                INSERT INTO users (username, email, password_hash)
                VALUES (?, ?, ?)
            `);
            const result = stmt.run(username, email, passwordHash);
            return { id: result.lastInsertRowid, username, email };
        } catch (err) {
            if (err.message.includes('UNIQUE constraint failed')) {
                if (err.message.includes('username')) {
                    throw new Error('用户名已存在');
                }
                if (err.message.includes('email')) {
                    throw new Error('邮箱已被注册');
                }
            }
            throw err;
        }
    }

    // 通过用户名或邮箱查找用户
    findUser(usernameOrEmail) {
        const stmt = this.db.prepare(`
            SELECT id, username, email, password_hash, created_at
            FROM users
            WHERE username = ? OR email = ?
        `);
        return stmt.get(usernameOrEmail, usernameOrEmail);
    }

    // 通过 ID 查找用户
    findUserById(userId) {
        const stmt = this.db.prepare(`
            SELECT id, username, email, created_at
            FROM users
            WHERE id = ?
        `);
        return stmt.get(userId);
    }

    // 验证用户登录
    verifyLogin(usernameOrEmail, password) {
        const user = this.findUser(usernameOrEmail);
        if (!user) {
            return null;
        }
        const valid = verifyPassword(password, user.password_hash);
        if (!valid) {
            return null;
        }
        // 不返回密码哈希
        delete user.password_hash;
        return user;
    }

    // 更新密码
    updatePassword(userId, newPassword) {
        const passwordHash = hashPassword(newPassword);
        const stmt = this.db.prepare(`
            UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `);
        stmt.run(passwordHash, userId);
    }

    // 删除用户
    deleteUser(userId) {
        const stmt = this.db.prepare('DELETE FROM users WHERE id = ?');
        stmt.run(userId);
    }
}

// ============================================================
// 配置相关操作
// ============================================================

class ConfigDB {
    constructor(db) {
        this.db = db;
    }

    // 获取用户配置
    getUserConfig(userId) {
        const stmt = this.db.prepare(`
            SELECT * FROM user_configs WHERE user_id = ? LIMIT 1
        `);
        return stmt.get(userId);
    }

    // 创建默认配置
    createDefaultConfig(userId) {
        const stmt = this.db.prepare(`
            INSERT INTO user_configs (
                user_id, active_provider, provider_label, provider_url,
                provider_key, provider_model, provider_vision_model
            ) VALUES (?, 'openai-compatible', '', '', '', '', '')
        `);
        stmt.run(userId);
        return this.getUserConfig(userId);
    }

    // 更新用户配置
    updateUserConfig(userId, config) {
        const existing = this.getUserConfig(userId);
        if (!existing) {
            this.createDefaultConfig(userId);
        }

        const stmt = this.db.prepare(`
            UPDATE user_configs SET
                active_provider = ?,
                provider_label = ?,
                provider_url = ?,
                provider_key = ?,
                provider_model = ?,
                provider_vision_model = ?,
                updated_at = CURRENT_TIMESTAMP
            WHERE user_id = ?
        `);

        stmt.run(
            config.activeProvider || 'openai-compatible',
            config.label || '',
            config.url || '',
            config.key || '',
            config.model || '',
            config.visionModel || '',
            userId
        );

        return this.getUserConfig(userId);
    }

    // 获取配置（隐藏部分 key）
    getUserConfigSafe(userId) {
        const config = this.getUserConfig(userId);
        if (!config || !config.provider_key) {
            return config;
        }

        // 隐藏 key 的大部分内容
        const key = config.provider_key;
        if (key.length <= 10) {
            config.provider_key = key.slice(0, 2) + '***';
        } else {
            config.provider_key = key.slice(0, 6) + '***' + key.slice(-4);
        }

        return config;
    }
}

// ============================================================
// Session 相关操作
// ============================================================

class SessionDB {
    constructor(db) {
        this.db = db;
    }

    // 生成 Session ID
    generateSessionId() {
        return crypto.randomBytes(32).toString('hex');
    }

    // 创建 Session (有效期 7 天)
    createSession(userId) {
        const sessionId = this.generateSessionId();
        const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 天后过期

        const stmt = this.db.prepare(`
            INSERT INTO sessions (id, user_id, expires_at)
            VALUES (?, ?, ?)
        `);
        stmt.run(sessionId, userId, expiresAt.toISOString());
        return sessionId;
    }

    // 验证 Session
    validateSession(sessionId) {
        const stmt = this.db.prepare(`
            SELECT user_id, expires_at FROM sessions
            WHERE id = ?
        `);
        const session = stmt.get(sessionId);
        if (!session) {
            return null;
        }

        // 检查是否过期
        const expiresAt = new Date(session.expires_at);
        if (expiresAt < new Date()) {
            this.deleteSession(sessionId);
            return null;
        }

        return session.user_id;
    }

    // 删除 Session
    deleteSession(sessionId) {
        const stmt = this.db.prepare('DELETE FROM sessions WHERE id = ?');
        stmt.run(sessionId);
    }

    // 清理过期 Session
    cleanupExpiredSessions() {
        const stmt = this.db.prepare('DELETE FROM sessions WHERE expires_at < ?');
        stmt.run(new Date().toISOString());
    }

    // 删除用户的所有 Session (登出所有设备)
    deleteUserSessions(userId) {
        const stmt = this.db.prepare('DELETE FROM sessions WHERE user_id = ?');
        stmt.run(userId);
    }
}

// ============================================================
// 文件上传记录操作
// ============================================================

class UploadDB {
    constructor(db) {
        this.db = db;
    }

    // 记录上传
    recordUpload(userId, filename, filepath, size) {
        const stmt = this.db.prepare(`
            INSERT INTO uploads (user_id, filename, filepath, size)
            VALUES (?, ?, ?, ?)
        `);
        const result = stmt.run(userId, filename, filepath, size);
        return result.lastInsertRowid;
    }

    // 获取用户的所有上传
    getUserUploads(userId, limit = 100) {
        const stmt = this.db.prepare(`
            SELECT * FROM uploads
            WHERE user_id = ?
            ORDER BY uploaded_at DESC
            LIMIT ?
        `);
        return stmt.all(userId, limit);
    }

    // 删除上传记录
    deleteUpload(uploadId, userId) {
        const stmt = this.db.prepare(`
            DELETE FROM uploads WHERE id = ? AND user_id = ?
        `);
        stmt.run(uploadId, userId);
    }

    // 清理用户的所有上传记录
    deleteUserUploads(userId) {
        const stmt = this.db.prepare('DELETE FROM uploads WHERE user_id = ?');
        stmt.run(userId);
    }
}

// ============================================================
// 导出
// ============================================================

let _db = null;

function getDatabase() {
    if (!_db) {
        _db = initDatabase();
    }
    return _db;
}

module.exports = {
    getDatabase,
    UserDB,
    ConfigDB,
    SessionDB,
    UploadDB,
    hashPassword,
    verifyPassword
};
