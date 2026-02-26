// ============================================================
// auth.js - 用户认证模块
// 处理注册、登录、登出、Session 验证
// ============================================================

const { getDatabase, UserDB, SessionDB, ConfigDB } = require('./db');

// ============================================================
// Cookie 解析工具
// ============================================================

function parseCookies(cookieHeader) {
    const cookies = {};
    if (!cookieHeader) return cookies;

    cookieHeader.split(';').forEach(cookie => {
        const [name, ...rest] = cookie.split('=');
        const value = rest.join('=').trim();
        if (name) {
            cookies[name.trim()] = decodeURIComponent(value);
        }
    });

    return cookies;
}

function setCookie(res, name, value, options = {}) {
    const maxAge = options.maxAge || 7 * 24 * 60 * 60; // 默认 7 天
    const path = options.path || '/';
    const httpOnly = options.httpOnly !== false;
    const sameSite = options.sameSite || 'Lax';

    let cookie = `${name}=${encodeURIComponent(value)}; Path=${path}; Max-Age=${maxAge}; SameSite=${sameSite}`;
    if (httpOnly) cookie += '; HttpOnly';
    if (options.secure) cookie += '; Secure';

    // 追加到现有的 Set-Cookie 头
    const existing = res.getHeader('Set-Cookie') || [];
    const cookies = Array.isArray(existing) ? existing : [existing];
    cookies.push(cookie);
    res.setHeader('Set-Cookie', cookies);
}

function clearCookie(res, name) {
    setCookie(res, name, '', { maxAge: 0 });
}

// ============================================================
// 认证中间件
// ============================================================

function getSessionFromRequest(req) {
    const cookies = parseCookies(req.headers.cookie);
    return cookies.session_id || null;
}

function getUserFromRequest(req) {
    const sessionId = getSessionFromRequest(req);
    if (!sessionId) return null;

    const db = getDatabase();
    const sessionDB = new SessionDB(db);
    const userId = sessionDB.validateSession(sessionId);
    if (!userId) return null;

    const userDB = new UserDB(db);
    return userDB.findUserById(userId);
}

// 认证中间件 - 检查用户是否登录
function requireAuth(req, res) {
    const user = getUserFromRequest(req);
    if (!user) {
        return null;
    }
    return user;
}

// ============================================================
// 注册处理
// ============================================================

async function handleRegister(req, res, body) {
    const { username, email, password } = body;

    // 验证输入
    if (!username || !email || !password) {
        return { status: 400, data: { error: '请填写所有必填字段' } };
    }

    // 用户名验证
    if (username.length < 3 || username.length > 20) {
        return { status: 400, data: { error: '用户名长度需要在 3-20 个字符之间' } };
    }
    if (!/^[a-zA-Z0-9_\u4e00-\u9fa5]+$/.test(username)) {
        return { status: 400, data: { error: '用户名只能包含字母、数字、下划线和中文' } };
    }

    // 邮箱验证
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return { status: 400, data: { error: '请输入有效的邮箱地址' } };
    }

    // 密码验证
    if (password.length < 6) {
        return { status: 400, data: { error: '密码长度至少 6 个字符' } };
    }

    try {
        const db = getDatabase();
        const userDB = new UserDB(db);
        const sessionDB = new SessionDB(db);
        const configDB = new ConfigDB(db);

        // 创建用户
        const user = userDB.createUser(username, email, password);

        // 创建默认配置
        configDB.createDefaultConfig(user.id);

        // 创建 Session
        const sessionId = sessionDB.createSession(user.id);

        // 设置 Cookie
        setCookie(res, 'session_id', sessionId);

        return {
            status: 200,
            data: {
                ok: true,
                user: { id: user.id, username: user.username, email: user.email }
            }
        };
    } catch (err) {
        return { status: 400, data: { error: err.message } };
    }
}

// ============================================================
// 登录处理
// ============================================================

async function handleLogin(req, res, body) {
    const { username, password } = body;

    if (!username || !password) {
        return { status: 400, data: { error: '请输入用户名和密码' } };
    }

    try {
        const db = getDatabase();
        const userDB = new UserDB(db);
        const sessionDB = new SessionDB(db);

        // 验证登录
        const user = userDB.verifyLogin(username, password);
        if (!user) {
            return { status: 401, data: { error: '用户名或密码错误' } };
        }

        // 创建 Session
        const sessionId = sessionDB.createSession(user.id);

        // 设置 Cookie
        setCookie(res, 'session_id', sessionId);

        return {
            status: 200,
            data: {
                ok: true,
                user: { id: user.id, username: user.username, email: user.email }
            }
        };
    } catch (err) {
        return { status: 500, data: { error: '登录失败，请稍后重试' } };
    }
}

// ============================================================
// 登出处理
// ============================================================

async function handleLogout(req, res) {
    const sessionId = getSessionFromRequest(req);

    if (sessionId) {
        const db = getDatabase();
        const sessionDB = new SessionDB(db);
        sessionDB.deleteSession(sessionId);
    }

    clearCookie(res, 'session_id');

    return { status: 200, data: { ok: true } };
}

// ============================================================
// 获取当前用户信息
// ============================================================

async function handleGetCurrentUser(req, res) {
    const user = getUserFromRequest(req);

    if (!user) {
        return { status: 401, data: { error: '未登录', loggedIn: false } };
    }

    return {
        status: 200,
        data: {
            loggedIn: true,
            user: { id: user.id, username: user.username, email: user.email }
        }
    };
}

// ============================================================
// 修改密码
// ============================================================

async function handleChangePassword(req, res, body) {
    const user = getUserFromRequest(req);
    if (!user) {
        return { status: 401, data: { error: '未登录' } };
    }

    const { oldPassword, newPassword } = body;

    if (!oldPassword || !newPassword) {
        return { status: 400, data: { error: '请填写所有字段' } };
    }

    if (newPassword.length < 6) {
        return { status: 400, data: { error: '新密码长度至少 6 个字符' } };
    }

    try {
        const db = getDatabase();
        const userDB = new UserDB(db);

        // 验证旧密码
        const verified = userDB.verifyLogin(user.username, oldPassword);
        if (!verified) {
            return { status: 400, data: { error: '原密码错误' } };
        }

        // 更新密码
        userDB.updatePassword(user.id, newPassword);

        return { status: 200, data: { ok: true, message: '密码修改成功' } };
    } catch (err) {
        return { status: 500, data: { error: '修改失败，请稍后重试' } };
    }
}

// ============================================================
// 导出
// ============================================================

module.exports = {
    parseCookies,
    setCookie,
    clearCookie,
    getSessionFromRequest,
    getUserFromRequest,
    requireAuth,
    handleRegister,
    handleLogin,
    handleLogout,
    handleGetCurrentUser,
    handleChangePassword
};
