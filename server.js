// ============================================================
// server.js - 多用户后端服务器
// 支持用户注册、登录、配置隔离
// ============================================================

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const { exec, spawn } = require('child_process');

// 用户认证模块
const auth = require('./auth');
const { getDatabase, UserDB, ConfigDB, SessionDB } = require('./db');

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;

// 是否为生产环境
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf'
};

// ============================================================
//  Helpers
// ============================================================

function sendJSON(res, status, data) {
    const body = JSON.stringify(data);
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(body)
    });
    res.end(body);
}

function readBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        const MAX = 50 * 1024 * 1024;
        req.on('data', chunk => {
            size += chunk.length;
            if (size > MAX) { req.destroy(); reject(new Error('Body too large')); return; }
            chunks.push(chunk);
        });
        req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        req.on('error', reject);
    });
}

function serveStatic(req, res) {
    let urlPath = req.url === '/' ? 'index.html' : req.url.split('?')[0];
    try { urlPath = decodeURIComponent(urlPath); } catch (_) { res.writeHead(400); res.end(); return; }
    if (urlPath.includes('\0')) { res.writeHead(400); res.end(); return; }
    let filePath = path.join(ROOT, urlPath);
    filePath = path.normalize(filePath);
    if (!filePath.startsWith(ROOT + path.sep) && filePath !== ROOT) { res.writeHead(403); res.end(); return; }

    fs.readFile(filePath, (err, data) => {
        if (err) { res.writeHead(404); res.end('Not Found'); return; }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
        res.end(data);
    });
}

// ============================================================
//  用户配置管理 (多用户版本)
// ============================================================

const DEFAULT_PROVIDERS = {
    'openai-compatible': { label: 'OpenAI 兼容 (GPT/DeepSeek/Qwen 等)', url: '', key: '', model: '', visionModel: '' },
    'anthropic': { label: 'Anthropic Claude', url: 'https://api.anthropic.com', key: '', model: 'claude-sonnet-4-20250514', visionModel: '' },
    'gemini': { label: 'Google Gemini', url: 'https://generativelanguage.googleapis.com/v1beta', key: '', model: 'gemini-2.5-flash', visionModel: '' }
};

// 获取用户配置 (从数据库)
function getUserConfig(userId) {
    const db = getDatabase();
    const configDB = new ConfigDB(db);
    let config = configDB.getUserConfig(userId);
    
    if (!config) {
        config = configDB.createDefaultConfig(userId);
    }
    
    // 转换为前端期望的格式
    return {
        activeProvider: config.active_provider || 'openai-compatible',
        providers: {
            [config.active_provider || 'openai-compatible']: {
                label: config.provider_label || DEFAULT_PROVIDERS[config.active_provider]?.label || '',
                url: config.provider_url || '',
                key: config.provider_key || '',
                model: config.provider_model || '',
                visionModel: config.provider_vision_model || ''
            }
        }
    };
}

// 保存用户配置
function saveUserConfig(userId, configData) {
    const db = getDatabase();
    const configDB = new ConfigDB(db);
    
    const activeProvider = configData.activeProvider || 'openai-compatible';
    const providerData = configData.providers?.[activeProvider] || {};
    
    configDB.updateUserConfig(userId, {
        activeProvider,
        label: providerData.label || '',
        url: providerData.url || '',
        key: providerData.key || '',
        model: providerData.model || '',
        visionModel: providerData.visionModel || ''
    });
}

// 获取配置 (隐藏 key)
function handleGetConfig(req, res) {
    const user = auth.getUserFromRequest(req);
    if (!user) {
        sendJSON(res, 401, { error: '请先登录' });
        return;
    }
    
    const config = getUserConfig(user.id);
    // 隐藏 key
    const safe = JSON.parse(JSON.stringify(config));
    for (const p of Object.values(safe.providers)) {
        if (p.key) {
            if (p.key.length <= 10) {
                p.key = p.key.slice(0, 2) + '***';
            } else {
                p.key = p.key.slice(0, 6) + '***' + p.key.slice(-4);
            }
        }
    }
    sendJSON(res, 200, safe);
}

// 获取完整配置 (包含 key)
function handleGetConfigFull(req, res) {
    const user = auth.getUserFromRequest(req);
    if (!user) {
        sendJSON(res, 401, { error: '请先登录' });
        return;
    }
    sendJSON(res, 200, getUserConfig(user.id));
}

// 更新配置
async function handlePutConfig(req, res) {
    const user = auth.getUserFromRequest(req);
    if (!user) {
        sendJSON(res, 401, { error: '请先登录' });
        return;
    }
    
    let body;
    try {
        body = JSON.parse(await readBody(req));
    } catch {
        sendJSON(res, 400, { error: 'Invalid JSON body' });
        return;
    }
    
    if (typeof body !== 'object' || body === null) {
        sendJSON(res, 400, { error: 'Body must be a JSON object' });
        return;
    }
    
    const config = getUserConfig(user.id);
    const validProviders = ['openai-compatible', 'anthropic', 'gemini'];
    
    if (body.activeProvider) {
        if (!validProviders.includes(body.activeProvider)) {
            sendJSON(res, 400, { error: 'Invalid provider type' });
            return;
        }
        config.activeProvider = body.activeProvider;
    }
    
    if (body.providers && typeof body.providers === 'object') {
        const validFields = ['label', 'url', 'key', 'model', 'visionModel'];
        for (const [key, val] of Object.entries(body.providers)) {
            if (!validProviders.includes(key)) continue;
            if (typeof val !== 'object' || val === null) continue;
            if (!config.providers[key]) config.providers[key] = {};
            for (const [field, value] of Object.entries(val)) {
                if (!validFields.includes(field)) continue;
                if (typeof value !== 'string') continue;
                if (field === 'key' && value.includes('***')) continue;
                config.providers[key][field] = value;
            }
        }
    }
    
    saveUserConfig(user.id, config);
    sendJSON(res, 200, { ok: true });
}

// ============================================================
//  LLM Adapter Layer
// ============================================================

function getActiveProvider(userId) {
    const config = getUserConfig(userId);
    const active = config.activeProvider || 'openai-compatible';
    const provider = config.providers[active];
    if (!provider || !provider.key) return null;
    return { type: active, ...provider };
}

function buildOpenAIRequest(provider, body) {
    const url = new URL(provider.url.replace(/\/+$/, '') + '/chat/completions');
    return {
        url,
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${provider.key}`
        },
        body: JSON.stringify({
            model: body.model || provider.model,
            messages: body.messages,
            temperature: body.temperature ?? 0.4,
            max_tokens: body.max_tokens ?? 2000,
            stream: body.stream ?? true
        })
    };
}

function buildAnthropicRequest(provider, body) {
    let systemText = '';
    const messages = [];
    for (const msg of body.messages) {
        if (msg.role === 'system') {
            systemText += (systemText ? '\n' : '') + (typeof msg.content === 'string' ? msg.content : msg.content.map(c => c.text || '').join(''));
        } else if (msg.role === 'user') {
            if (typeof msg.content === 'string') {
                messages.push(msg);
            } else {
                const parts = msg.content.map(c => {
                    if (c.type === 'text') return c;
                    if (c.type === 'image_url') {
                        const dataUrl = c.image_url.url;
                        const match = dataUrl.match(/^data:(image\/\w+);base64,(.+)$/);
                        if (match) {
                            return { type: 'image', source: { type: 'base64', media_type: match[1], data: match[2] } };
                        }
                        return { type: 'text', text: '[image]' };
                    }
                    return c;
                });
                messages.push({ role: 'user', content: parts });
            }
        } else {
            messages.push(msg);
        }
    }

    const url = new URL(provider.url.replace(/\/+$/, '') + '/v1/messages');
    return {
        url,
        headers: {
            'Content-Type': 'application/json',
            'x-api-key': provider.key,
            'anthropic-version': '2023-06-01'
        },
        body: JSON.stringify({
            model: body.model || provider.model,
            system: systemText || undefined,
            messages,
            temperature: body.temperature ?? 0.4,
            max_tokens: body.max_tokens ?? 2000,
            stream: body.stream ?? true
        })
    };
}

function buildGeminiRequest(provider, body) {
    let systemText = '';
    const contents = [];
    for (const msg of body.messages) {
        if (msg.role === 'system') {
            systemText += (systemText ? '\n' : '') + (typeof msg.content === 'string' ? msg.content : msg.content.map(c => c.text || '').join(''));
        } else {
            const role = msg.role === 'assistant' ? 'model' : 'user';
            if (typeof msg.content === 'string') {
                contents.push({ role, parts: [{ text: msg.content }] });
            } else {
                const parts = msg.content.map(c => {
                    if (c.type === 'text') return { text: c.text };
                    if (c.type === 'image_url') {
                        const dataUrl = c.image_url.url;
                        const match = dataUrl.match(/^data:(image\/\w+);base64,(.+)$/);
                        if (match) return { inlineData: { mimeType: match[1], data: match[2] } };
                        return { text: '[image]' };
                    }
                    return { text: '' };
                });
                contents.push({ role, parts });
            }
        }
    }

    const model = body.model || provider.model;
    const streamSuffix = body.stream ? 'streamGenerateContent?alt=sse' : 'generateContent';
    const url = new URL(`${provider.url.replace(/\/+$/, '')}/models/${model}:${streamSuffix}`);
    url.searchParams.set('key', provider.key);

    return {
        url,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            systemInstruction: systemText ? { parts: [{ text: systemText }] } : undefined,
            contents,
            generationConfig: {
                temperature: body.temperature ?? 0.4,
                maxOutputTokens: body.max_tokens ?? 2000
            }
        })
    };
}

function buildProviderRequest(provider, body) {
    switch (provider.type) {
        case 'anthropic': return buildAnthropicRequest(provider, body);
        case 'gemini': return buildGeminiRequest(provider, body);
        default: return buildOpenAIRequest(provider, body);
    }
}

function createSSETransform(providerType) {
    if (providerType === 'anthropic') {
        return (line) => {
            if (!line.startsWith('data:')) return null;
            const payload = line.slice(5).trim();
            try {
                const json = JSON.parse(payload);
                if (json.type === 'content_block_delta' && json.delta?.text) {
                    return `data: ${JSON.stringify({ choices: [{ delta: { content: json.delta.text } }] })}\n\n`;
                }
                if (json.type === 'message_stop') return 'data: [DONE]\n\n';
            } catch (e) { console.warn('[server] Anthropic SSE parse error:', e.message); }
            return null;
        };
    }
    if (providerType === 'gemini') {
        return (line) => {
            if (!line.startsWith('data:')) return null;
            const payload = line.slice(5).trim();
            try {
                const json = JSON.parse(payload);
                const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
                if (text) return `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`;
            } catch (e) { console.warn('[server] Gemini SSE parse error:', e.message); }
            return null;
        };
    }
    return null;
}

// ============================================================
//  LLM Proxy
// ============================================================

async function handleLLMChat(req, res) {
    const user = auth.getUserFromRequest(req);
    if (!user) {
        sendJSON(res, 401, { error: '请先登录' });
        return;
    }
    
    const provider = getActiveProvider(user.id);
    if (!provider) {
        sendJSON(res, 400, { error: '未配置有效的 API Provider，请先在设置中配置' });
        return;
    }

    let body;
    try {
        body = JSON.parse(await readBody(req));
    } catch {
        sendJSON(res, 400, { error: 'Invalid JSON body' });
        return;
    }

    if (body._useVisionModel && provider.visionModel) {
        body.model = provider.visionModel;
    }
    delete body._useVisionModel;

    const providerReq = buildProviderRequest(provider, body);
    const isStream = body.stream !== false;
    const urlObj = providerReq.url;
    const transport = urlObj.protocol === 'https:' ? https : http;

    const LLM_TIMEOUT_MS = isStream ? 300000 : 120000;
    const options = {
        hostname: urlObj.hostname,
        port: urlObj.port || (urlObj.protocol === 'https:' ? 443 : 80),
        path: urlObj.pathname + urlObj.search,
        method: 'POST',
        headers: providerReq.headers,
        timeout: LLM_TIMEOUT_MS
    };

    const proxyReq = transport.request(options, (proxyRes) => {
        if (!isStream || proxyRes.statusCode !== 200) {
            res.writeHead(proxyRes.statusCode, { 'Content-Type': proxyRes.headers['content-type'] || 'application/json' });
            proxyRes.pipe(res);
            return;
        }

        res.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache',
            'Connection': 'keep-alive',
            'X-Accel-Buffering': 'no'
        });

        const transform = createSSETransform(provider.type);
        if (!transform) {
            proxyRes.pipe(res);
            req.on('close', () => { proxyRes.destroy(); });
            return;
        }

        let buffer = '';
        proxyRes.on('data', (chunk) => {
            buffer += chunk.toString();
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';
            for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed) { res.write('\n'); continue; }
                const transformed = transform(trimmed);
                if (transformed) res.write(transformed);
            }
        });
        proxyRes.on('end', () => {
            if (buffer.trim()) {
                const transformed = transform(buffer.trim());
                if (transformed) res.write(transformed);
            }
            res.write('data: [DONE]\n\n');
            res.end();
        });
        proxyRes.on('error', () => res.end());
    });

    req.on('close', () => {
        if (!res.writableEnded) proxyReq.destroy();
    });

    proxyReq.on('timeout', () => {
        proxyReq.destroy(new Error('LLM upstream timeout'));
    });

    proxyReq.on('error', (err) => {
        console.error('LLM proxy error:', err.message);
        if (!res.headersSent) {
            const status = err.message.includes('timeout') ? 504 : 502;
            sendJSON(res, status, { error: `LLM 代理请求失败: ${err.message}` });
        }
    });

    proxyReq.write(providerReq.body);
    proxyReq.end();
}

// LLM 能力查询
function handleLLMCapabilities(req, res) {
    const user = auth.getUserFromRequest(req);
    if (!user) {
        sendJSON(res, 200, { configured: false, visionSupported: false });
        return;
    }
    
    const provider = getActiveProvider(user.id);
    if (!provider) {
        sendJSON(res, 200, { configured: false, visionSupported: false });
        return;
    }
    
    // 检查是否配置了视觉模型，或者当前模型本身支持视觉
    // Anthropic Claude 和 Gemini 默认支持视觉
    // OpenAI 兼容接口需要配置 visionModel 或使用支持视觉的模型
    const hasVisionModel = !!provider.visionModel;
    const isVisionCapableProvider = provider.type === 'anthropic' || provider.type === 'gemini';
    const visionSupported = hasVisionModel || isVisionCapableProvider;
    
    const caps = { 
        configured: true, 
        providerType: provider.type, 
        label: provider.label, 
        vision: true, 
        streaming: true,
        visionSupported: visionSupported,
        visionModel: provider.visionModel || (isVisionCapableProvider ? provider.model : '')
    };
    
    if (provider.type === 'anthropic') {
        caps.maxImageSize = 5242880;
        caps.maxContextTokens = 200000;
    } else if (provider.type === 'gemini') {
        caps.maxImageSize = 20971520;
        caps.maxContextTokens = 1000000;
    } else {
        caps.maxImageSize = 20971520;
        caps.maxContextTokens = 128000;
    }
    sendJSON(res, 200, caps);
}

// ============================================================
//  Router
// ============================================================

const server = http.createServer(async (req, res) => {
    const parsedUrl = new URL(req.url, `http://${req.headers.host}`);
    const pathname = parsedUrl.pathname;
    const method = req.method.toUpperCase();

    try {
        // ========== 认证相关 API ==========
        if (pathname === '/api/auth/register' && method === 'POST') {
            const body = JSON.parse(await readBody(req));
            const result = await auth.handleRegister(req, res, body);
            sendJSON(res, result.status, result.data);
            return;
        }
        
        if (pathname === '/api/auth/login' && method === 'POST') {
            const body = JSON.parse(await readBody(req));
            const result = await auth.handleLogin(req, res, body);
            sendJSON(res, result.status, result.data);
            return;
        }
        
        if (pathname === '/api/auth/logout' && method === 'POST') {
            const result = await auth.handleLogout(req, res);
            sendJSON(res, result.status, result.data);
            return;
        }
        
        if (pathname === '/api/auth/me' && method === 'GET') {
            const result = await auth.handleGetCurrentUser(req, res);
            sendJSON(res, result.status, result.data);
            return;
        }
        
        if (pathname === '/api/auth/password' && method === 'PUT') {
            const body = JSON.parse(await readBody(req));
            const result = await auth.handleChangePassword(req, res, body);
            sendJSON(res, result.status, result.data);
            return;
        }

        // ========== 原有 API ==========
        if (pathname === '/api/health' && method === 'GET') {
            sendJSON(res, 200, { status: 'ok', timestamp: Date.now() });
        } else if (pathname === '/api/config' && method === 'GET') {
            handleGetConfig(req, res);
        } else if (pathname === '/api/config/full' && method === 'GET') {
            handleGetConfigFull(req, res);
        } else if (pathname === '/api/config' && method === 'PUT') {
            await handlePutConfig(req, res);
        } else if (pathname === '/api/llm/chat' && method === 'POST') {
            await handleLLMChat(req, res);
        } else if (pathname === '/api/llm/capabilities' && method === 'GET') {
            handleLLMCapabilities(req, res);
        } else if (pathname.startsWith('/api/')) {
            sendJSON(res, 404, { error: 'API endpoint not found' });
        } else {
            serveStatic(req, res);
        }
    } catch (err) {
        console.error('Server error:', err);
        if (!res.headersSent) sendJSON(res, 500, { error: err.message });
    }
});

// ============================================================
//  Start
// ============================================================

// 初始化数据库
try {
    getDatabase();
    console.log('[server] Database initialized');
} catch (err) {
    console.error('[server] Failed to initialize database:', err.message);
    process.exit(1);
}

// 定期清理过期 Session
setInterval(() => {
    try {
        const db = getDatabase();
        const sessionDB = new SessionDB(db);
        sessionDB.cleanupExpiredSessions();
    } catch (e) {
        console.warn('[server] Session cleanup error:', e.message);
    }
}, 60 * 60 * 1000); // 每小时清理一次

server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
        console.error('');
        console.error(`  [ERROR] Port ${PORT} is already in use!`);
        console.error('  Please close the other application or use a different port.');
        console.error('');
        process.exit(1);
    } else {
        console.error('  [ERROR] Server failed to start:', err.message);
        process.exit(1);
    }
});

server.listen(PORT, () => {
    console.log('');
    console.log('  +------------------------------------------+');
    console.log('  |   LoRA Trainer - Multi-User Server       |');
    console.log('  +------------------------------------------+');
    console.log(`  |   URL: http://localhost:${PORT}              |`);
    console.log('  |   Press Ctrl+C to stop                   |');
    console.log('  +------------------------------------------+');
    console.log('');
    console.log(`  Mode: ${IS_PRODUCTION ? 'Production' : 'Development'}`);
    console.log('');

    // 开发模式下自动打开浏览器
    if (!IS_PRODUCTION) {
        const url = `http://localhost:${PORT}`;
        if (process.platform === 'win32') {
            try {
                spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
            } catch (e) {
                console.warn('  [WARN] Could not auto-open browser:', e.message);
                console.log(`  Please open manually: ${url}`);
            }
        } else {
            const cmd = process.platform === 'darwin' ? 'open' : 'xdg-open';
            exec(`${cmd} "${url}"`, (err) => {
                if (err) console.warn('  [WARN] Could not auto-open browser:', err.message);
            });
        }
    }
});
