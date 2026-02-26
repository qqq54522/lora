// ===== Analysis & Image Content Module =====

(function() {

let _paramTrackingAttached = false;

async function runAnalysis() {
    const _lockToken = acquireLock('analysis');
    if (!_lockToken) {
        showToast('分析正在进行中，请稍候');
        return;
    }
    const signal = getLockSignal('analysis');
    try {
    _paramTrackingAttached = false;
    updateAnalysisSummary();
    const baseParams = typeParams[state.selectedType]?.params || typeParams.character.params;
    initAiProcess([
        '准备基础信息',
        '分析训练集图片元数据',
        'AI 视觉分析训练集内容',
        '构建底模知识 & 生成Prompt',
        '发送参数分析请求',
        '解析 & 校验返回结果',
        '应用推荐参数'
    ]);
    setAiRaw('等待AI响应...');
    setAiStepStatus(0, 'done');
    setAiStepStatus(1, 'running');
    for (let i = 2; i <= 6; i++) setAiStepStatus(i, 'pending');

    setAnalysisLoading();

    const apiReady = _serverAvailable || apiConfig.key;
    if (apiReady) {
        let imageMeta = null;
        try {
            imageMeta = await analyzeImageMetaEnhanced(state.files);
        } catch (_) {
            try { imageMeta = await analyzeImageMeta(state.files); } catch (_2) {}
        }
        setAiStepStatus(1, 'done');

        setAiStepStatus(2, 'running');
        let imageContentAnalysis = null;
        try {
            imageContentAnalysis = await analyzeImageContent(state.files, signal);
        } catch (e) { if (e.name === 'AbortError') throw e; }
        setAiStepStatus(2, imageContentAnalysis ? 'done' : 'skipped');

        setAiStepStatus(3, 'running');

        const stepsMode = isStepsMode();
        const currentParams = stepsMode ? buildStepsModeParams() : buildCurrentParams(baseParams);
        const payload = {
            type: typeParams[state.selectedType]?.name || '人物角色',
            dataset_size: state.files.length,
            purpose: typeParams[state.selectedType]?.desc || '人物训练',
            base_model: modelLabels[state.selectedModel] || state.selectedModel || '未选择',
            current_params: currentParams,
            imageMeta,
            imageContentAnalysis,
            paramMode: stepsMode ? 'steps' : 'standard',
            caption_algorithm: state.captionAlgorithm,
            caption_threshold: state.captionThreshold
        };

        setAiStepStatus(3, 'done');
        setAiStepStatus(4, 'running');
        const recommendation = await requestAiRecommendation(payload, signal);
        setAiStepStatus(4, 'done');

        if (recommendation) {
            setAiStepStatus(5, 'done');
            applyAiProcessResponse(recommendation);
            if (stepsMode) {
                applyStepsModeRecommendation(recommendation);
            } else {
                applyParams(baseParams);
                applyAiRecommendation(recommendation);
                applyModelLocks();
            }
            applyAnalysisText(baseParams, recommendation);
            setAiStepStatus(6, 'done');
            saveChatContext(payload, recommendation);

            _attachParamChangeTracking();

            if (_kbAvailable) {
                FeedbackCollector.finalizeSession(recommendation.params || {}).then(() => {
                    PatternDistiller.distillAll().catch(() => {});
                }).catch(() => {});
            }
        } else {
            setAiStepStatus(5, 'error', '无有效返回');
            if (!stepsMode) {
                applyParams(baseParams);
            }
            applyAnalysisText(baseParams, null);
            setAiStepStatus(6, 'skipped');
            saveChatContext(payload, null);
        }
    } else {
        showToast('未配置 API 密钥，使用规则推荐参数');
        setAiStepStatus(1, 'skipped');
        for (let i = 2; i <= 5; i++) setAiStepStatus(i, 'skipped');
        setAiRaw('未配置 API 密钥，已使用内置规则生成基础参数推荐。配置 API 后可获得 AI 智能分析。');

        const stepsMode = isStepsMode();
        if (stepsMode) {
            applyStepsModeRecommendation({ params: buildStepsModeParams() });
        } else {
            applyParams(baseParams);
            applyModelLocks();
        }
        applyAnalysisText(baseParams, null);
        setAiStepStatus(6, 'done');
        saveChatContext({
            type: typeParams[state.selectedType]?.name || '人物角色',
            dataset_size: state.files.length,
            purpose: typeParams[state.selectedType]?.desc || '人物训练',
            base_model: modelLabels[state.selectedModel] || state.selectedModel || '未选择',
            current_params: stepsMode ? buildStepsModeParams() : buildCurrentParams(baseParams),
            paramMode: stepsMode ? 'steps' : 'standard',
            caption_algorithm: state.captionAlgorithm,
            caption_threshold: state.captionThreshold
        }, null);
    }
    } catch (e) {
        if (e?.name === 'AbortError') {
            showToast('分析已取消');
            setAiRaw('分析已被用户取消');
        } else {
            throw e;
        }
    } finally {
        releaseLock('analysis', _lockToken);
    }
}

function _attachParamChangeTracking() {
    if (_paramTrackingAttached) return;
    _paramTrackingAttached = true;

    const paramMap = {
        'pro-repeat': 'repeat', 'pro-epoch': 'epoch', 'pro-batch': 'batch_size',
        'pro-dim': 'network_dim', 'pro-alpha': 'network_alpha',
        'pro-lr': 'learning_rate', 'pro-unet-lr': 'unet_lr', 'pro-te-lr': 'te_lr',
        'pro-warmup': 'lr_warmup_ratio', 'pro-scheduler': 'lr_scheduler',
        'pro-optimizer': 'optimizer', 'pro-restarts': 'restarts',
        'pro-precision': 'precision', 'pro-save-precision': 'save_precision',
        'pro-snr-gamma': 'snr_gamma', 'pro-noise-offset': 'noise_offset',
        'pro-keep-tokens': 'keep_tokens', 'pro-max-tokens': 'max_tokens',
        'pro-resolution-w': 'resolution_w', 'pro-resolution-h': 'resolution_h',
        'pro-clip-skip': 'clip_skip', 'pro-save-every': 'save_every',
        'pro-sampler': 'sampler', 'pro-seed': 'seed', 'pro-sample-seed': 'sample_seed',
        'pro-multires-iterations': 'multires_iterations',
        'pro-multires-discount': 'multires_discount',
        'pro-unet-only': 'unet_only', 'pro-te-only': 'te_only',
        'pro-layered-lr': 'layered_lr', 'pro-caption-ext': 'caption_extension',
        'pro-weighted-token': 'weighted_token'
    };

    Object.entries(paramMap).forEach(([elId, paramName]) => {
        const el = document.getElementById(elId);
        if (!el) return;
        const isCheckbox = el.type === 'checkbox';
        const initialValue = isCheckbox ? el.checked : el.value;
        el.dataset.prevValue = String(initialValue);

        el.addEventListener('change', () => {
            const newVal = isCheckbox ? el.checked : el.value;
            const oldVal = el.dataset.prevValue;
            if (String(newVal) !== String(oldVal)) {
                FeedbackCollector.recordParamChange(paramName, oldVal, newVal);
                el.dataset.prevValue = String(newVal);
            }
        });
    });

    const rangeInputs = document.querySelectorAll('.pro-range');
    rangeInputs.forEach(range => {
        const numberId = range.id.replace('-range', '');
        const paramName = paramMap[numberId];
        if (!paramName) return;
        range.addEventListener('change', () => {
            const numEl = document.getElementById(numberId);
            if (numEl) {
                const newVal = range.value;
                const oldVal = numEl.dataset.prevValue;
                if (oldVal !== undefined && String(newVal) !== String(oldVal)) {
                    FeedbackCollector.recordParamChange(paramName, oldVal, newVal);
                    numEl.dataset.prevValue = String(newVal);
                }
            }
        });
    });
}

function updateAnalysisSummary() {
    setText('analysis-count', `${state.files.length} 张`);
    setText('analysis-model', modelLabels[state.selectedModel] || '--');
    const score = calculateScore(state.files.length);
    setText('analysis-score', score.toString());
    const fill = document.getElementById('score-fill');
    if (fill) {
        fill.style.width = `${score}%`;
    }
}

function calculateScore(count) {
    const base = 60;
    const bonus = Math.min(count, 50) / 50 * 35;
    return Math.round(base + bonus);
}

function applyAnalysisText(baseParams, recommendation) {
    const suggestionEl = document.getElementById('analysis-suggestion');
    if (suggestionEl) {
        const aiSuggestion = recommendation?.suggestion;
        suggestionEl.textContent = aiSuggestion || buildSuggestion();
    }
}

function initAiProcess(steps) {
    const list = Array.isArray(steps) ? steps : [];
    aiProcess.steps = list.map((text) => ({
        text,
        status: 'pending',
        time: '',
        detail: ''
    }));
    renderAiProcess();
}

function setAiStepStatus(index, status, detail) {
    const step = aiProcess.steps[index];
    if (!step) {
        return;
    }
    step.status = status;
    if (status !== 'pending') {
        step.time = getAiTimeLabel();
    }
    if (detail !== undefined) {
        step.detail = detail || '';
    }
    renderAiProcess();
}

function setAiRaw(text) {
    aiProcess.rawText = text || '';
    renderAiProcess();
}

function applyAiProcessResponse(data) {
    if (!data || typeof data !== 'object') {
        return;
    }
    const steps = Array.isArray(data.process_steps) ? data.process_steps : [];
    if (steps.length > 0) {
        setAiProcessSteps(steps);
        setAiAllStatus('done');
    } else if (data.process_summary) {
        setAiProcessSteps(buildAiStepsFromSummary(data.process_summary));
        setAiAllStatus('done');
    }
    if (data.process_summary) {
        const currentRaw = aiProcess.rawText || '';
        const summaryText = String(data.process_summary).trim();
        const merged = currentRaw.includes(summaryText)
            ? currentRaw
            : `${summaryText}\n\n${currentRaw}`.trim();
        setAiRaw(merged);
    }
}

function setAiProcessSteps(steps) {
    aiProcess.steps = steps.map((text) => ({
        text: String(text),
        status: 'done',
        time: getAiTimeLabel(),
        detail: ''
    }));
    renderAiProcess();
}

function setAiAllStatus(status) {
    aiProcess.steps.forEach((step) => {
        step.status = status;
        step.time = getAiTimeLabel();
    });
    renderAiProcess();
}

function buildAiStepsFromSummary(summary) {
    const text = String(summary || '').replace(/\s+/g, ' ').trim();
    if (!text) {
        return ['分析完成'];
    }
    const parts = text.split(/。|；|;/).map((item) => item.trim()).filter(Boolean);
    if (parts.length === 0) {
        return [text];
    }
    return parts.slice(0, 8);
}

function renderAiProcess() {
    const list = document.getElementById('ai-process-list');
    if (list) {
        list.innerHTML = '';
        aiProcess.steps.forEach((step) => {
            const item = document.createElement('div');
            item.className = `ai-step ${step.status}`;
            const status = document.createElement('span');
            status.className = 'ai-step-status';
            status.textContent = formatAiStatus(step.status);
            const text = document.createElement('span');
            text.className = 'ai-step-text';
            text.textContent = step.detail ? `${step.text}（${step.detail}）` : step.text;
            const time = document.createElement('span');
            time.className = 'ai-step-time';
            time.textContent = step.time || '';
            item.appendChild(status);
            item.appendChild(text);
            item.appendChild(time);
            list.appendChild(item);
        });
    }
    const raw = document.getElementById('ai-raw');
    if (raw) {
        raw.textContent = aiProcess.rawText || '等待AI响应...';
    }
}

function formatAiStatus(status) {
    const map = {
        pending: '待处理',
        running: '进行中',
        done: '完成',
        error: '失败',
        skipped: '跳过'
    };
    return map[status] || '未知';
}

function getAiTimeLabel() {
    return new Date().toLocaleTimeString('zh-CN', { hour12: false });
}

// ===== Image Meta & Content Analysis =====

function analyzeImageMeta(files) {
    const sample = files.slice(0, 30);
    return Promise.all(sample.map(file => {
        return new Promise(resolve => {
            const img = new Image();
            const url = URL.createObjectURL(file);
            img.onload = () => {
                resolve({ w: img.width, h: img.height, size: file.size });
                URL.revokeObjectURL(url);
            };
            img.onerror = () => {
                URL.revokeObjectURL(url);
                resolve(null);
            };
            img.src = url;
        });
    })).then(results => {
        const valid = results.filter(Boolean);
        if (valid.length === 0) return null;
        const widths = valid.map(i => i.w);
        const heights = valid.map(i => i.h);
        const avgW = Math.round(widths.reduce((s, v) => s + v, 0) / valid.length);
        const avgH = Math.round(heights.reduce((s, v) => s + v, 0) / valid.length);
        const minW = Math.min(...widths);
        const maxW = Math.max(...widths);
        const minH = Math.min(...heights);
        const maxH = Math.max(...heights);
        const ratios = valid.map(i => +(i.w / i.h).toFixed(2));
        const avgRatio = +(ratios.reduce((s, v) => s + v, 0) / ratios.length).toFixed(2);
        const totalBytes = valid.reduce((s, i) => s + i.size, 0);
        return {
            sampleCount: valid.length,
            totalCount: files.length,
            avgWidth: avgW,
            avgHeight: avgH,
            minResolution: `${minW}x${minH}`,
            maxResolution: `${maxW}x${maxH}`,
            avgAspectRatio: avgRatio,
            avgFileSizeKB: Math.round(totalBytes / valid.length / 1024)
        };
    });
}

async function analyzeImageMetaEnhanced(files) {
    const sample = files.slice(0, 50);
    const results = await Promise.all(sample.map(file => {
        return new Promise(resolve => {
            const img = new Image();
            const url = URL.createObjectURL(file);
            img.onload = () => {
                resolve({ w: img.width, h: img.height, size: file.size, name: file.name });
                URL.revokeObjectURL(url);
            };
            img.onerror = () => {
                URL.revokeObjectURL(url);
                resolve(null);
            };
            img.src = url;
        });
    }));

    const valid = results.filter(Boolean);
    if (valid.length === 0) return null;

    const widths = valid.map(i => i.w);
    const heights = valid.map(i => i.h);
    const avgW = Math.round(widths.reduce((s, v) => s + v, 0) / valid.length);
    const avgH = Math.round(heights.reduce((s, v) => s + v, 0) / valid.length);
    const minW = Math.min(...widths);
    const maxW = Math.max(...widths);
    const minH = Math.min(...heights);
    const maxH = Math.max(...heights);

    const resolutions = valid.map(i => i.w * i.h);
    const avgRes = resolutions.reduce((s, v) => s + v, 0) / valid.length;
    const resVariance = Math.sqrt(resolutions.reduce((s, v) => s + Math.pow(v - avgRes, 2), 0) / valid.length);
    const resolutionConsistency = avgRes > 0 ? resVariance / avgRes : 0;

    const ratios = valid.map(i => +(i.w / i.h).toFixed(2));
    const avgRatio = +(ratios.reduce((s, v) => s + v, 0) / ratios.length).toFixed(2);
    const uniqueRatios = new Set(ratios.map(r => Math.round(r * 10) / 10));
    const aspectDiversity = uniqueRatios.size / valid.length;

    const landscapeCount = valid.filter(i => i.w > i.h * 1.1).length;
    const portraitCount = valid.filter(i => i.h > i.w * 1.1).length;
    const squareCount = valid.length - landscapeCount - portraitCount;
    let dominantOrientation = 'mixed';
    if (landscapeCount > portraitCount && landscapeCount > squareCount) {
        dominantOrientation = 'landscape';
    } else if (portraitCount > landscapeCount && portraitCount > squareCount) {
        dominantOrientation = 'portrait';
    } else if (squareCount > landscapeCount && squareCount > portraitCount) {
        dominantOrientation = 'square';
    }

    const sizes = valid.map(i => i.size);
    const avgSize = sizes.reduce((s, v) => s + v, 0) / valid.length;
    const bytesPerPixel = avgSize / (avgW * avgH);
    let qualityEstimate = 'medium';
    if (bytesPerPixel > 2) qualityEstimate = 'high';
    else if (bytesPerPixel < 0.5) qualityEstimate = 'low';

    const filenames = sample.map(f => f.name.toLowerCase());
    const animeKeywords = ['anime', '动漫', '二次元', 'illustration', '插画', 'art', 'manga', '漫画'];
    const photoKeywords = ['photo', '照片', 'portrait', '人像', 'real', '写实', 'camera', 'img_', 'dsc'];
    const productKeywords = ['product', '产品', 'item', '商品', 'object'];
    const animeHits = filenames.filter(n => animeKeywords.some(k => n.includes(k))).length;
    const photoHits = filenames.filter(n => photoKeywords.some(k => n.includes(k))).length;
    const productHits = filenames.filter(n => productKeywords.some(k => n.includes(k))).length;
    let inferredStyle = 'unknown';
    if (animeHits > photoHits && animeHits > productHits && animeHits >= 2) {
        inferredStyle = 'anime';
    } else if (photoHits > animeHits && photoHits > productHits && photoHits >= 2) {
        inferredStyle = 'photo';
    } else if (productHits > animeHits && productHits > photoHits && productHits >= 2) {
        inferredStyle = 'product';
    }

    return {
        sampleCount: valid.length,
        totalCount: files.length,
        avgWidth: avgW,
        avgHeight: avgH,
        minResolution: `${minW}x${minH}`,
        maxResolution: `${maxW}x${maxH}`,
        avgAspectRatio: avgRatio,
        avgFileSizeKB: Math.round(avgSize / 1024),
        resolutionConsistency: +resolutionConsistency.toFixed(3),
        aspectDiversity: +aspectDiversity.toFixed(3),
        dominantOrientation,
        qualityEstimate,
        inferredStyle,
        orientationBreakdown: {
            landscape: landscapeCount,
            portrait: portraitCount,
            square: squareCount
        }
    };
}

function _imageContentCacheKey(files) {
    const parts = files.map(f => `${f.name}:${f.size}`).sort();
    let hash = 0;
    const str = parts.join('|');
    for (let i = 0; i < str.length; i++) {
        hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
    }
    return 'imgcontent_' + Math.abs(hash).toString(36);
}

async function analyzeImageContent(files, signal) {
    const apiReady = _serverAvailable || apiConfig.key;
    if (!apiReady || !files || files.length === 0) return null;

    const cacheKey = _imageContentCacheKey(files);
    if (_kbAvailable) {
        try {
            const cached = await KnowledgeStore.getPromptCache(cacheKey);
            if (cached && cached.result && (Date.now() - cached.timestamp < 3600000)) {
                return cached.result;
            }
        } catch (e) { console.warn('[analysis] Prompt cache read failed:', e.message); }
    }

    const sampleCount = Math.min(5, files.length);
    const samples = _smartSampleImages(files, sampleCount);

    let result = null;
    if (samples.length >= 3) {
        result = await _analyzeViaStitchedGrid(samples, files.length, signal);
    }
    if (!result) {
        result = await _analyzeViaParallel(samples, files.length, signal);
    }

    if (result && _kbAvailable) {
        try {
            await KnowledgeStore.putPromptCache({ id: cacheKey, result, timestamp: Date.now() });
        } catch (e) { console.warn('[analysis] Prompt cache write failed:', e.message); }
    }
    return result;
}

function _smartSampleImages(files, count) {
    if (files.length <= count) return [...files];
    const indexed = files.map((f, i) => ({ file: f, idx: i, size: f.size }));
    indexed.sort((a, b) => a.size - b.size);
    const samples = [];
    const step = Math.max(1, Math.floor(indexed.length / count));
    for (let i = 0; i < indexed.length && samples.length < count; i += step) {
        samples.push(indexed[i].file);
    }
    if (samples.length < count && indexed.length > 0) {
        samples.push(indexed[indexed.length - 1].file);
    }
    return samples;
}

async function _stitchImagesToGrid(imageFiles, maxDim) {
    maxDim = maxDim || 512;
    const cellSize = Math.floor(maxDim / 2);
    const toUse = imageFiles.slice(0, 4);
    const images = await Promise.all(toUse.map(f => new Promise(resolve => {
        const img = new Image();
        const url = URL.createObjectURL(f);
        img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
        img.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
        img.src = url;
    })));
    const valid = images.filter(Boolean);
    if (valid.length < 2) return null;

    const canvas = document.createElement('canvas');
    const cols = 2;
    const rows = Math.ceil(valid.length / cols);
    canvas.width = cols * cellSize;
    canvas.height = rows * cellSize;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#222';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    valid.forEach((img, i) => {
        const col = i % cols;
        const row = Math.floor(i / cols);
        const x = col * cellSize;
        const y = row * cellSize;
        const scale = Math.min(cellSize / img.width, cellSize / img.height);
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const ox = Math.round((cellSize - w) / 2);
        const oy = Math.round((cellSize - h) / 2);
        ctx.drawImage(img, x + ox, y + oy, w, h);
    });

    return canvas.toDataURL('image/jpeg', 0.7);
}

const VISION_SYSTEM_PROMPT = `你是LoRA训练集图片分析专家。请仔细观察图片，用以下JSON格式输出分析结果（直接输出JSON，不要代码块）：
{
  "subject": "主体类型，如：真人人物/动漫角色/风景/产品/动物/建筑/食物等",
  "style": "画风风格，如：写实摄影/动漫插画/3D渲染/水彩/油画/像素/平面设计等",
  "complexity": "视觉复杂度：low/medium/high",
  "detail_level": "细节丰富程度：low/medium/high",
  "background": "背景类型，如：纯色/模糊虚化/简单/复杂场景",
  "color_richness": "色彩丰富度：monochrome/moderate/rich",
  "pose_diversity": "姿态/角度多样性（若为人物/角色）：single/low/medium/high，非人物写none",
  "subject_ratio": "主体在画面中的面积占比：small(<30%)/medium(30-60%)/large(>60%)",
  "lighting": "光照条件：自然光/人工光/混合/暗光/高对比",
  "noise_level": "噪点/压缩伪影程度：clean/moderate/noisy",
  "training_risk": "对LoRA训练的潜在风险提示（一句话，如背景过杂可能被学习、主体太小细节不足等），无风险写none",
  "description": "一句话概述图片内容"
}`;

async function _analyzeViaStitchedGrid(samples, totalCount, signal) {
    try {
        const gridBase64 = await _stitchImagesToGrid(samples);
        if (!gridBase64) return null;

        const gridCount = Math.min(4, samples.length);
        const result = await LLMClient.chatWithVision({
            systemPrompt: VISION_SYSTEM_PROMPT.replace(
                '请仔细观察图片',
                `这是一个${gridCount}张训练集图片的拼接网格。请综合分析所有图片的共性和差异`
            ),
            imageBase64: gridBase64,
            userText: `这是训练集中${gridCount}张代表性样本的拼接网格（共${totalCount}张）。请分析它们的共同特征和差异，特别关注对LoRA训练的影响。`,
            temperature: 0.2,
            maxTokens: 500,
            stream: false,
            signal
        });

        if (!result?.text) return null;

        const gridAnalysis = _parseVisionJSON(result.text);
        if (!gridAnalysis) return null;

        let remaining = samples.slice(4);
        const extraAnalyses = [];
        if (remaining.length > 0) {
            const tasks = remaining.map(f => _analyzeSingleImage(f, signal));
            const results = await Promise.all(tasks);
            results.forEach(r => { if (r) extraAnalyses.push(r); });
        }

        return _buildEnhancedSummary([gridAnalysis, ...extraAnalyses], totalCount, true);
    } catch (_) {
        return null;
    }
}

async function _analyzeViaParallel(samples, totalCount, signal) {
    const concurrency = 3;
    const analyses = [];
    const queue = [...samples];

    async function worker() {
        while (queue.length > 0) {
            if (signal?.aborted) break;
            const file = queue.shift();
            if (!file) break;
            const result = await _analyzeSingleImage(file, signal);
            if (result) analyses.push(result);
        }
    }

    const workers = [];
    for (let i = 0; i < Math.min(concurrency, queue.length); i++) {
        workers.push(worker());
    }
    await Promise.all(workers);

    if (analyses.length === 0) return null;
    return _buildEnhancedSummary(analyses, totalCount, false);
}

async function _analyzeSingleImage(file, signal) {
    try {
        const base64 = await fileToBase64Compressed(file, 512, 0.6);
        if (!base64) return null;
        const result = await LLMClient.chatWithVision({
            systemPrompt: VISION_SYSTEM_PROMPT,
            imageBase64: base64,
            userText: '请分析这张训练集图片的内容特征，特别关注对LoRA训练的影响。',
            temperature: 0.2,
            maxTokens: 400,
            stream: false,
            signal
        });
        if (!result?.text) return null;
        return _parseVisionJSON(result.text);
    } catch (_) {
        return null;
    }
}

function _parseVisionJSON(text) {
    try {
        const start = text.indexOf('{');
        const end = text.lastIndexOf('}');
        if (start !== -1 && end > start) {
            return JSON.parse(text.substring(start, end + 1));
        }
    } catch (e) { console.warn('[analysis] Vision JSON parse failed:', e.message); }
    return null;
}

function _buildEnhancedSummary(parsed, totalCount, usedGrid) {
    if (!parsed || parsed.length === 0) return null;

    const count = (arr, key) => {
        const map = {};
        arr.forEach(item => {
            const val = (item[key] || '').trim();
            if (val && val !== 'none' && val !== '未知') map[val] = (map[val] || 0) + 1;
        });
        return Object.entries(map).sort((a, b) => b[1] - a[1]);
    };

    const dominant = (entries) => entries[0] ? `${entries[0][0]}(${entries[0][1]}/${parsed.length})` : '未知';
    const allEntries = (entries) => entries.length > 0 ? entries.map(e => `${e[0]}(${e[1]}张)`).join('、') : '未知';

    const subjects = count(parsed, 'subject');
    const styles = count(parsed, 'style');
    const complexities = count(parsed, 'complexity');
    const details = count(parsed, 'detail_level');
    const backgrounds = count(parsed, 'background');
    const colors = count(parsed, 'color_richness');
    const poses = count(parsed, 'pose_diversity');
    const ratios = count(parsed, 'subject_ratio');
    const lightings = count(parsed, 'lighting');
    const noises = count(parsed, 'noise_level');
    const risks = parsed.map(p => p.training_risk).filter(r => r && r !== 'none');
    const descriptions = parsed.map(p => p.description).filter(Boolean);

    const consistency = subjects.length <= 2 && subjects[0] && subjects[0][1] >= parsed.length * 0.6 ? '高' : '低';

    const method = usedGrid ? '拼接网格对比+逐张分析' : '并行逐张分析';
    let summary = `AI视觉分析了${parsed.length}张样本图片（共${totalCount}张，${method}）：\n`;
    summary += `- 主体类型：${allEntries(subjects)}\n`;
    summary += `- 画风风格：${allEntries(styles)}\n`;
    summary += `- 视觉复杂度：${dominant(complexities)}\n`;
    summary += `- 细节丰富度：${dominant(details)}\n`;
    summary += `- 背景类型：${allEntries(backgrounds)}\n`;
    summary += `- 色彩丰富度：${dominant(colors)}\n`;
    summary += `- 主题一致性：${consistency}\n`;

    if (poses.length > 0) summary += `- 姿态多样性：${dominant(poses)}\n`;
    if (ratios.length > 0) summary += `- 主体画面占比：${dominant(ratios)}\n`;
    if (lightings.length > 0) summary += `- 光照条件：${allEntries(lightings)}\n`;
    if (noises.length > 0) summary += `- 画面质量：${dominant(noises)}\n`;

    if (risks.length > 0) {
        const uniqueRisks = [...new Set(risks)];
        summary += `- ⚠️ 训练风险提示：${uniqueRisks.slice(0, 3).join('；')}\n`;
    }

    if (descriptions.length > 0) {
        summary += `- 内容概述：${descriptions.slice(0, 3).join('；')}`;
    }
    return summary;
}

Object.assign(window, {
    runAnalysis, analyzeImageMeta, analyzeImageMetaEnhanced,
    updateAnalysisSummary, initAiProcess, setAiStepStatus, setAiRaw,
    applyAiProcessResponse, renderAiProcess
});

})();
