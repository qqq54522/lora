// ============================================================
// admin.js - 管理员工具
// 用法: node admin.js <命令> [参数]
// ============================================================

const { getDatabase, UserDB, ConfigDB, SessionDB } = require('./db');

const COMMANDS = {
    'create-admin': createAdmin,
    'list-users': listUsers,
    'reset-password': resetPassword,
    'delete-user': deleteUser,
    'help': showHelp
};

// 默认管理员信息
const DEFAULT_ADMIN = {
    username: 'admin',
    email: 'admin@localhost',
    password: 'admin123'  // 首次登录后请立即修改！
};

async function createAdmin() {
    const db = getDatabase();
    const userDB = new UserDB(db);
    const configDB = new ConfigDB(db);
    
    try {
        // 检查是否已存在
        const existing = userDB.findUser(DEFAULT_ADMIN.username);
        if (existing) {
            console.log('');
            console.log('  [!] 管理员账号已存在');
            console.log('');
            console.log('  用户名: ' + DEFAULT_ADMIN.username);
            console.log('  如需重置密码，请运行: node admin.js reset-password admin 新密码');
            console.log('');
            return;
        }
        
        const user = userDB.createUser(
            DEFAULT_ADMIN.username,
            DEFAULT_ADMIN.email,
            DEFAULT_ADMIN.password
        );
        
        // 创建默认配置
        configDB.createDefaultConfig(user.id);
        
        console.log('');
        console.log('  +------------------------------------------+');
        console.log('  |   管理员账号创建成功！                    |');
        console.log('  +------------------------------------------+');
        console.log('');
        console.log('  用户名: ' + DEFAULT_ADMIN.username);
        console.log('  密码:   ' + DEFAULT_ADMIN.password);
        console.log('');
        console.log('  [!] 请登录后立即修改密码！');
        console.log('');
    } catch (err) {
        console.error('  [错误] 创建失败:', err.message);
    }
}

async function listUsers() {
    const db = getDatabase();
    
    const users = db.prepare(`
        SELECT id, username, email, created_at 
        FROM users 
        ORDER BY created_at DESC
    `).all();
    
    console.log('');
    console.log('  +------------------------------------------+');
    console.log('  |   用户列表                               |');
    console.log('  +------------------------------------------+');
    console.log('');
    
    if (users.length === 0) {
        console.log('  (暂无用户)');
    } else {
        console.log('  ID\t用户名\t\t邮箱\t\t\t注册时间');
        console.log('  --\t------\t\t----\t\t\t--------');
        for (const u of users) {
            const email = u.email.length > 20 ? u.email.slice(0, 17) + '...' : u.email;
            console.log(`  ${u.id}\t${u.username}\t\t${email}\t\t${u.created_at}`);
        }
    }
    console.log('');
    console.log(`  共 ${users.length} 个用户`);
    console.log('');
}

async function resetPassword() {
    const username = process.argv[3];
    const newPassword = process.argv[4];
    
    if (!username || !newPassword) {
        console.log('');
        console.log('  用法: node admin.js reset-password <用户名> <新密码>');
        console.log('  示例: node admin.js reset-password admin newpass123');
        console.log('');
        return;
    }
    
    if (newPassword.length < 6) {
        console.log('  [错误] 密码长度至少 6 个字符');
        return;
    }
    
    const db = getDatabase();
    const userDB = new UserDB(db);
    
    const user = userDB.findUser(username);
    if (!user) {
        console.log('  [错误] 用户不存在: ' + username);
        return;
    }
    
    userDB.updatePassword(user.id, newPassword);
    
    // 清除该用户的所有 session，强制重新登录
    const sessionDB = new SessionDB(db);
    sessionDB.deleteUserSessions(user.id);
    
    console.log('');
    console.log('  [成功] 密码已重置');
    console.log('  用户: ' + username);
    console.log('  新密码: ' + newPassword);
    console.log('');
}

async function deleteUser() {
    const username = process.argv[3];
    
    if (!username) {
        console.log('');
        console.log('  用法: node admin.js delete-user <用户名>');
        console.log('  示例: node admin.js delete-user testuser');
        console.log('');
        return;
    }
    
    if (username === 'admin') {
        console.log('  [错误] 不能删除管理员账号');
        return;
    }
    
    const db = getDatabase();
    const userDB = new UserDB(db);
    
    const user = userDB.findUser(username);
    if (!user) {
        console.log('  [错误] 用户不存在: ' + username);
        return;
    }
    
    userDB.deleteUser(user.id);
    
    console.log('');
    console.log('  [成功] 用户已删除: ' + username);
    console.log('');
}

function showHelp() {
    console.log('');
    console.log('  +------------------------------------------+');
    console.log('  |   LoRA Trainer 管理工具                   |');
    console.log('  +------------------------------------------+');
    console.log('');
    console.log('  可用命令:');
    console.log('');
    console.log('    node admin.js create-admin');
    console.log('        创建默认管理员账号 (admin/admin123)');
    console.log('');
    console.log('    node admin.js list-users');
    console.log('        列出所有用户');
    console.log('');
    console.log('    node admin.js reset-password <用户名> <新密码>');
    console.log('        重置用户密码');
    console.log('');
    console.log('    node admin.js delete-user <用户名>');
    console.log('        删除用户');
    console.log('');
    console.log('    node admin.js help');
    console.log('        显示此帮助信息');
    console.log('');
    return Promise.resolve();
}

// 主入口
const command = process.argv[2] || 'help';
const handler = COMMANDS[command];

if (handler) {
    handler().catch(err => {
        console.error('  [错误]', err.message);
        process.exit(1);
    });
} else {
    console.log('  [错误] 未知命令: ' + command);
    showHelp();
}
