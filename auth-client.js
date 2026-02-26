// ============================================================
// auth-client.js - 前端认证模块
// 处理登录、注册、登出等用户认证相关功能
// ============================================================

const AuthClient = (function() {
    let _currentUser = null;
    let _onAuthChange = null;

    // 检查登录状态
    async function checkAuth() {
        try {
            const res = await fetch('/api/auth/me', {
                credentials: 'include'
            });
            const data = await res.json();
            
            if (data.loggedIn && data.user) {
                _currentUser = data.user;
                return { loggedIn: true, user: data.user };
            } else {
                _currentUser = null;
                return { loggedIn: false };
            }
        } catch (err) {
            console.error('[auth] Check auth error:', err);
            _currentUser = null;
            return { loggedIn: false };
        }
    }

    // 注册
    async function register(username, email, password) {
        try {
            const res = await fetch('/api/auth/register', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({ username, email, password })
            });
            const data = await res.json();
            
            if (data.ok && data.user) {
                _currentUser = data.user;
                if (_onAuthChange) _onAuthChange({ loggedIn: true, user: data.user });
                return { ok: true, user: data.user };
            } else {
                return { ok: false, error: data.error || '注册失败' };
            }
        } catch (err) {
            console.error('[auth] Register error:', err);
            return { ok: false, error: '网络错误，请稍后重试' };
        }
    }

    // 登录
    async function login(username, password) {
        try {
            const res = await fetch('/api/auth/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({ username, password })
            });
            const data = await res.json();
            
            if (data.ok && data.user) {
                _currentUser = data.user;
                if (_onAuthChange) _onAuthChange({ loggedIn: true, user: data.user });
                return { ok: true, user: data.user };
            } else {
                return { ok: false, error: data.error || '登录失败' };
            }
        } catch (err) {
            console.error('[auth] Login error:', err);
            return { ok: false, error: '网络错误，请���后重试' };
        }
    }

    // 登出
    async function logout() {
        try {
            await fetch('/api/auth/logout', {
                method: 'POST',
                credentials: 'include'
            });
            _currentUser = null;
            if (_onAuthChange) _onAuthChange({ loggedIn: false });
            return { ok: true };
        } catch (err) {
            console.error('[auth] Logout error:', err);
            return { ok: false, error: '登出失败' };
        }
    }

    // 修改密码
    async function changePassword(oldPassword, newPassword) {
        try {
            const res = await fetch('/api/auth/password', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({ oldPassword, newPassword })
            });
            const data = await res.json();
            
            if (data.ok) {
                return { ok: true };
            } else {
                return { ok: false, error: data.error || '修改失败' };
            }
        } catch (err) {
            console.error('[auth] Change password error:', err);
            return { ok: false, error: '网络错误，请稍后重试' };
        }
    }

    // 获取当前用户
    function getCurrentUser() {
        return _currentUser;
    }

    // 是否已登录
    function isLoggedIn() {
        return _currentUser !== null;
    }

    // 设置认证状态变化回调
    function onAuthChange(callback) {
        _onAuthChange = callback;
    }

    return {
        checkAuth,
        register,
        login,
        logout,
        changePassword,
        getCurrentUser,
        isLoggedIn,
        onAuthChange
    };
})();

// ============================================================
// 登录界面控制
// ============================================================

function showAuthModal() {
    const modal = document.getElementById('auth-modal');
    if (modal) {
        modal.classList.add('active');
        showLoginForm();
    }
}

function hideAuthModal() {
    const modal = document.getElementById('auth-modal');
    if (modal) {
        modal.classList.remove('active');
    }
}

function showLoginForm() {
    document.getElementById('login-form').style.display = 'block';
    document.getElementById('register-form').style.display = 'none';
    document.getElementById('auth-tab-login').classList.add('active');
    document.getElementById('auth-tab-register').classList.remove('active');
    clearAuthErrors();
}

function showRegisterForm() {
    document.getElementById('login-form').style.display = 'none';
    document.getElementById('register-form').style.display = 'block';
    document.getElementById('auth-tab-login').classList.remove('active');
    document.getElementById('auth-tab-register').classList.add('active');
    clearAuthErrors();
}

function clearAuthErrors() {
    const errors = document.querySelectorAll('.auth-error');
    errors.forEach(el => el.textContent = '');
}

function showAuthError(formId, message) {
    const errorEl = document.querySelector(`#${formId} .auth-error`);
    if (errorEl) {
        errorEl.textContent = message;
    }
}

async function handleLogin(event) {
    event.preventDefault();
    
    const username = document.getElementById('login-username').value.trim();
    const password = document.getElementById('login-password').value;
    
    if (!username || !password) {
        showAuthError('login-form', '请填写用户名和密码');
        return;
    }
    
    const btn = document.getElementById('login-btn');
    btn.disabled = true;
    btn.textContent = '登录中...';
    
    const result = await AuthClient.login(username, password);
    
    btn.disabled = false;
    btn.textContent = '登录';
    
    if (result.ok) {
        hideAuthModal();
        updateUserUI(result.user);
        showToast('登录成功');
    } else {
        showAuthError('login-form', result.error);
    }
}

async function handleRegister(event) {
    event.preventDefault();
    
    const username = document.getElementById('register-username').value.trim();
    const email = document.getElementById('register-email').value.trim();
    const password = document.getElementById('register-password').value;
    const confirmPassword = document.getElementById('register-confirm-password').value;
    
    if (!username || !email || !password) {
        showAuthError('register-form', '请填写所有必填字段');
        return;
    }
    
    if (password !== confirmPassword) {
        showAuthError('register-form', '两次输入的密码不一致');
        return;
    }
    
    const btn = document.getElementById('register-btn');
    btn.disabled = true;
    btn.textContent = '注册中...';
    
    const result = await AuthClient.register(username, email, password);
    
    btn.disabled = false;
    btn.textContent = '注册';
    
    if (result.ok) {
        hideAuthModal();
        updateUserUI(result.user);
        showToast('注册成功');
    } else {
        showAuthError('register-form', result.error);
    }
}

async function handleLogout() {
    const result = await AuthClient.logout();
    if (result.ok) {
        updateUserUI(null);
        showToast('已退出登录');
        // 显示登录弹窗
        showAuthModal();
    }
}

function updateUserUI(user) {
    const userInfo = document.getElementById('user-info');
    const loginBtn = document.getElementById('header-login-btn');
    
    if (user) {
        if (userInfo) {
            userInfo.style.display = 'flex';
            const usernameEl = document.getElementById('current-username');
            if (usernameEl) usernameEl.textContent = user.username;
        }
        if (loginBtn) loginBtn.style.display = 'none';
    } else {
        if (userInfo) userInfo.style.display = 'none';
        if (loginBtn) loginBtn.style.display = 'block';
    }
}

// 初始化认证状态
async function initAuth() {
    const result = await AuthClient.checkAuth();
    
    if (result.loggedIn) {
        updateUserUI(result.user);
    } else {
        updateUserUI(null);
        // 未登录时显示登录弹窗
        showAuthModal();
    }
}
