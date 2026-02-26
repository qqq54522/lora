// ===== App Core: State, Init, Navigation, Utilities, API Settings =====

let apiConfig = {
    url: '',
    key: '',
    model: ''
};

let _serverAvailable = false;
let _kbAvailable = false;
let _isLoggedIn = false;

const state = {
    files: [],
    previewUrls: [],
    totalSize: 0,
    selectedModel: null,
    selectedType: 'character',
    mode: 'simple',
    params: {},
    captionAlgorithm: 'Joy2',
    captionThreshold: 0.30,
    triggerWord: 'sks_trigger',
    generatedCaptions: []
};

let aiProcess = {
    steps: [],
    rawText: ''
};

let chatContext = {
    trainingInfo: null,
    recommendation: null,
    explanation: '',
    rawAiText: '',
    history: []
};

const modelLabels = {
    'z-image': 'Z-image',
    'f1': 'F.1',
    'qianwen': '千问图像',
    'f1-kontext': 'F.1 kontext',
    'sdxl': 'SD XL'
};

// ===== Initialization =====

document.addEventListener('DOMContentLoaded', async () => {
    // 首先检查登录状态
    await initAuth();
    
    try {
        await KnowledgeStore.init();
        _kbAvailable = true;
    } catch (e) {
        _kbAvailable = false;
        console.warn('Knowledge base init failed:', e);
    }

    _serverAvailable = await LLMClient.healthCheck();

    // 只有登录后才加载配置
    if (_serverAvailable && AuthClient.isLoggedIn()) {
        try {
            const cfg = await LLMClient.getFullConfig();
            const active = cfg.activeProvider || 'openai-compatible';
            const p = cfg.providers?.[active];
            if (p) {
                apiConfig.url = p.url || '';
                apiConfig.key = p.key || '';
                apiConfig.model = p.model || '';
            }
            saveApiConfig();
        } catch (e) {
            console.warn('Failed to load server config:', e);
            loadApiConfig();
        }
    } else {
        loadApiConfig();
    }

    initializeUI();

    if (_kbAvailable) {
        PatternDistiller.distillAll().catch(() => {});
    }
    
    // 监听认证状态变化
    AuthClient.onAuthChange(async (authState) => {
        _isLoggedIn = authState.loggedIn;
        if (authState.loggedIn) {
            // 登录后重新加载配置
            try {
                const cfg = await LLMClient.getFullConfig();
                const active = cfg.activeProvider || 'openai-compatible';
                const p = cfg.providers?.[active];
                if (p) {
                    apiConfig.url = p.url || '';
                    apiConfig.key = p.key || '';
                    apiConfig.model = p.model || '';
                }
            } catch (e) {
                console.warn('Failed to reload config after login:', e);
            }
        }
    });
});

function initializeUI() {
    setupUpload();
    setupChatInput();
    setupApiAutoSave();
    switchMode('simple');
    _initLossPasteListener();
}

// ===== Page Navigation =====

function showPage(pageName) {
    if (pageName !== 'analysis' && isLocked('analysis')) {
        cancelLock('analysis');
    }
    if (pageName !== 'dataset' && isLocked('captioning')) {
        cancelLock('captioning');
    }
    const pages = document.querySelectorAll('.page');
    pages.forEach((page) => page.classList.remove('active'));
    const target = document.getElementById(`page-${pageName}`);
    if (target) {
        target.classList.add('active');
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }
}

function goToNextStep() {
    if (state.files.length === 0) {
        showToast('请先上传图片');
        return;
    }
    if (!state.selectedModel) {
        showToast('请先选择底模');
        return;
    }
    applyCaptionDefaults();
    showPage('caption');
}

function goToDatasetStep() {
    buildDatasetPreview();
    showPage('dataset');
    _startEarlyImagePreview();
}

async function goToAnalysisStep() {
    showPage('analysis');
    runAnalysis();
}

// ===== API Settings =====

const providerDefaults = {
    'openai-compatible': { url: 'https://api.openai.com/v1', model: 'gpt-4o' },
    'anthropic': { url: 'https://api.anthropic.com', model: 'claude-sonnet-4-20250514' },
    'gemini': { url: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-2.5-flash' }
};

async function openApiSettings() {
    if (_serverAvailable) {
        try {
            const cfg = await LLMClient.getFullConfig();
            const active = cfg.activeProvider || 'openai-compatible';
            const p = cfg.providers?.[active];
            if (p) {
                setInputValue('api-url', p.url);
                setInputValue('api-key', p.key);
                setInputValue('api-model', p.model);
            }
            const providerSelect = document.getElementById('api-provider');
            if (providerSelect) providerSelect.value = active;
        } catch {
            setInputValue('api-url', apiConfig.url);
            setInputValue('api-key', apiConfig.key);
            setInputValue('api-model', apiConfig.model);
        }
    } else {
        setInputValue('api-url', apiConfig.url);
        setInputValue('api-key', apiConfig.key);
        setInputValue('api-model', apiConfig.model);
    }
    const modal = document.getElementById('api-modal');
    if (modal) {
        modal.classList.add('active');
    }
    loadKBStats();
}

function closeApiSettings() {
    const modal = document.getElementById('api-modal');
    if (modal) {
        modal.classList.remove('active');
    }
}

function closeApiModal(event) {
    if (event.target.id === 'api-modal') {
        closeApiSettings();
    }
}

async function saveApiSettings() {
    const url = getInputValue('api-url');
    const key = getInputValue('api-key');
    const model = getInputValue('api-model');
    const providerSelect = document.getElementById('api-provider');
    const providerType = providerSelect ? providerSelect.value : 'openai-compatible';

    apiConfig.url = url;
    apiConfig.key = key;
    apiConfig.model = model;

    if (_serverAvailable) {
        try {
            await LLMClient.updateConfig({
                activeProvider: providerType,
                providers: {
                    [providerType]: { url, key, model }
                }
            });
        } catch (e) {
            console.warn('Failed to update server config:', e);
        }
    }
    saveApiConfig();
    closeApiSettings();
    showToast('API设置已保存');
}

function togglePassword(inputId) {
    const input = document.getElementById(inputId);
    if (!input) return;
    input.type = input.type === 'password' ? 'text' : 'password';
}

function onProviderChange(providerType) {
    if (_serverAvailable) {
        LLMClient.getFullConfig().then(cfg => {
            const p = cfg.providers?.[providerType];
            if (p) {
                setInputValue('api-url', p.url || providerDefaults[providerType]?.url || '');
                if (p.key && !p.key.includes('***')) {
                    setInputValue('api-key', p.key);
                } else {
                    setInputValue('api-key', '');
                }
                setInputValue('api-model', p.model || providerDefaults[providerType]?.model || '');
            } else {
                const defaults = providerDefaults[providerType] || {};
                setInputValue('api-url', defaults.url || '');
                setInputValue('api-key', '');
                setInputValue('api-model', defaults.model || '');
            }
        }).catch(() => {
            const defaults = providerDefaults[providerType] || {};
            setInputValue('api-url', defaults.url || '');
            setInputValue('api-key', '');
            setInputValue('api-model', defaults.model || '');
        });
    } else {
        const defaults = providerDefaults[providerType] || {};
        setInputValue('api-url', defaults.url || '');
        setInputValue('api-key', '');
        setInputValue('api-model', defaults.model || '');
    }
}

async function loadKBStats() {
    if (!_kbAvailable) return;
    try {
        const stats = await KnowledgeStore.getStats();
        const el = document.getElementById('kb-stats');
        if (el && (stats.sessions > 0 || stats.captionHistory > 0)) {
            el.innerHTML = `<small>📊 知识库: ${stats.sessions} 次训练记录 | ${stats.captionHistory} 次标注记录 | ${stats.providerMetrics} 条性能数据</small>`;
        }
    } catch (e) { console.warn('[app] KB stats load failed:', e.message); }
}

function loadApiConfig() {
    const saved = localStorage.getItem('apiConfig');
    if (saved) {
        try {
            apiConfig = { ...apiConfig, ...JSON.parse(saved) };
        } catch (e) {
            apiConfig = { ...apiConfig };
        }
    }
}

function saveApiConfig() {
    localStorage.setItem('apiConfig', JSON.stringify(apiConfig));
}

// ===== Concurrency Control =====

const _activeLocks = new Map();
const _activeAbortControllers = new Map();
let _lockTokenCounter = 0;

function acquireLock(key) {
    if (_activeLocks.has(key)) return null;
    const token = ++_lockTokenCounter;
    _activeLocks.set(key, token);
    const ac = new AbortController();
    _activeAbortControllers.set(key, ac);
    return token;
}

function releaseLock(key, token) {
    if (token !== undefined && _activeLocks.get(key) !== token) return;
    _activeLocks.delete(key);
    _activeAbortControllers.delete(key);
}

function cancelLock(key) {
    const ac = _activeAbortControllers.get(key);
    if (ac) ac.abort();
    _activeLocks.delete(key);
    _activeAbortControllers.delete(key);
}

function getLockSignal(key) {
    return _activeAbortControllers.get(key)?.signal || null;
}

function isLocked(key) {
    return _activeLocks.has(key);
}

// ===== Utility Functions =====

function normalizeBaseUrl(url) {
    return (url || '').replace(/\/+$/, '');
}

function fileToBase64Compressed(file, maxDim, quality) {
    maxDim = maxDim || 1024;
    quality = quality || 0.85;
    return new Promise(resolve => {
        const img = new Image();
        const url = URL.createObjectURL(file);
        img.onload = () => {
            URL.revokeObjectURL(url);
            const canvas = document.createElement('canvas');
            let w = img.width, h = img.height;
            if (w > maxDim || h > maxDim) {
                const scale = maxDim / Math.max(w, h);
                w = Math.round(w * scale);
                h = Math.round(h * scale);
            }
            canvas.width = w;
            canvas.height = h;
            canvas.getContext('2d').drawImage(img, 0, 0, w, h);
            resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
        img.src = url;
    });
}

function toggleDisplay(id, show) {
    const el = document.getElementById(id);
    if (el) {
        el.style.display = show ? 'block' : 'none';
    }
}

function setText(id, value) {
    const el = document.getElementById(id);
    if (!el) return;
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') {
        el.value = value;
    } else {
        el.textContent = value;
    }
    const range = document.getElementById(id + '-range');
    if (range) range.value = value;
}

function getText(id) {
    const el = document.getElementById(id);
    if (!el) return '';
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') {
        return el.value;
    }
    return el.textContent;
}

function syncSlider(inputId, value) {
    const input = document.getElementById(inputId);
    if (input) input.value = value;
}

function syncRange(rangeId, value) {
    const range = document.getElementById(rangeId);
    if (range) range.value = value;
}

function randomizeSeed(inputId) {
    const el = document.getElementById(inputId);
    if (el) el.value = Math.floor(Math.random() * 2147483647);
}

function setSelectValue(id, value) {
    const el = document.getElementById(id);
    if (!el) return false;
    const hasOption = Array.from(el.options).some(o => o.value === String(value));
    if (hasOption) {
        el.value = value;
        return true;
    }
    return false;
}

function getSelectValue(id) {
    const el = document.getElementById(id);
    return el ? el.value : '';
}

function setInputValue(id, value) {
    const el = document.getElementById(id);
    if (el) {
        el.value = value || '';
    }
}

function getInputValue(id) {
    const el = document.getElementById(id);
    return el ? el.value.trim() : '';
}

function formatBytes(bytes) {
    if (!bytes || bytes <= 0) {
        return '';
    }
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), sizes.length - 1);
    const value = bytes / Math.pow(1024, i);
    return `${value.toFixed(i === 0 ? 0 : 1)} ${sizes[i]}`;
}

function formatLearningRateOption(value) {
    if (!value) {
        return '1e-4';
    }
    const mapping = [
        { val: 0.000001, opt: '1e-6' },
        { val: 0.00001, opt: '1e-5' },
        { val: 0.00005, opt: '5e-5' },
        { val: 0.0001, opt: '1e-4' },
        { val: 0.0002, opt: '2e-4' }
    ];
    let closest = mapping[0];
    mapping.forEach((item) => {
        if (Math.abs(item.val - value) < Math.abs(closest.val - value)) {
            closest = item;
        }
    });
    return closest.opt;
}

function setupApiAutoSave() {
    const bindings = [
        { id: 'api-url', key: 'url' },
        { id: 'api-key', key: 'key' },
        { id: 'api-model', key: 'model' }
    ];

    bindings.forEach((binding) => {
        const input = document.getElementById(binding.id);
        if (!input) return;
        input.addEventListener('input', () => {
            apiConfig[binding.key] = input.value.trim();
        });
    });
}

function selectTrainingType(card) {
    document.querySelectorAll('.type-card').forEach(c => c.classList.remove('active'));
    card.classList.add('active');
    const type = card.dataset.type;
    state.selectedType = type;
    const label = document.getElementById('selected-type-text');
    if (label) {
        label.textContent = typeParams[type]?.name || type;
    }
}

function escapeHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

let _toastTimer = null;

function showToast(message) {
    const toast = document.getElementById('toast');
    if (!toast) {
        return;
    }
    if (_toastTimer) clearTimeout(_toastTimer);
    toast.textContent = message;
    toast.classList.add('show');
    _toastTimer = setTimeout(() => {
        toast.classList.remove('show');
        _toastTimer = null;
    }, 2000);
}
