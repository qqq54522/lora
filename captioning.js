// ===== Captioning Module =====
(function() {

let _datasetPreviewUrls = [];

const captionAlgorithmDefaults = {
    'z-image': 'BLIP',
    'f1': 'Joy2',
    'f1-kontext': 'Joy2',
    'qianwen': 'qianwen_vl',
    'sdxl': 'Deepbooru'
};

const captionAlgorithmLabels = {
    'BLIP': 'BLIP',
    'Deepbooru': 'Deepbooru',
    'trigger_only': '仅触发词',
    'none': '无需标注',
    'Llava': 'Llava',
    'Joy2': 'Joy2',
    'qianwen_vl': '通义千问'
};

const algoThresholdRanges = {
    'BLIP':       { min: 0.28, max: 0.50, default: 0.35, hint: '写实场景偏高(0.40+)，复杂场景偏低(0.30左右)' },
    'Deepbooru':  { min: 0.25, max: 0.50, default: 0.40, hint: '动漫角色偏低(0.30左右)可获取更多标签，简单场景偏高(0.45+)更精确' },
    'Joy2':       { min: 0.28, max: 0.45, default: 0.35, hint: '通用标注，中间值即可；Flux底模首选' },
    'Llava':      { min: 0.28, max: 0.50, default: 0.35, hint: '复杂场景/多人互动适当降低，简单场景可偏高' },
    'qianwen_vl': { min: 0.28, max: 0.45, default: 0.35, hint: '配合千问图像底模效果最佳' }
};

const captionGuides = {
    character: '角色训练标注要点：1) 面部特征描述每张图保持一致 2) 服装/姿态/背景每张图应不同 3) 保持30-75个英文单词',
    style: '风格训练标注要点：1) 描述画面内容而非风格本身 2) 小数据集(<10张)考虑trigger_only 3) 风格由LoRA视觉学习',
    product: '产品训练标注要点：1) 详细描述形状/颜色/材质 2) 不同角度的图片标注需对应变化 3) 推荐较高keep_tokens保护触发词',
    concept: '概念训练标注要点：1) 描述效果表现而非效果名称 2) 可用简化标注或trigger_only 3) 确保触发词独特不冲突',
    clothing: '服装训练标注要点：1) 详细描述款式/剪裁/颜色/材质纹理 2) 区分不同穿着状态和角度 3) 面料质感词汇需准确统一'
};

const captionStructureLayers = [
    { name: '触发词', desc: '永远放在最前面，推理时激活LoRA的开关' },
    { name: '主体描述', desc: '描述是什么：人物/物体/场景' },
    { name: '核心视觉特征', desc: '关键外貌/形态：发型、发色、眼色等' },
    { name: '服装/装饰', desc: '服装、配饰、首饰' },
    { name: '动作/姿态', desc: '站/坐/跑、表情、视线方向' },
    { name: '场景/背景', desc: '环境、光线、时间' },
    { name: '画质修饰', desc: '通常不建议加，避免绑定画质与触发词' }
];

function selectCaptionAlgo(card) {
    document.querySelectorAll('.caption-algo-card').forEach(c => c.classList.remove('active'));
    card.classList.add('active');
    const algo = card.dataset.algo;
    state.captionAlgorithm = algo;
    const thresholdCard = document.getElementById('threshold-card');
    if (thresholdCard) {
        thresholdCard.style.display = ['trigger_only', 'none'].includes(algo) ? 'none' : '';
    }
    updateThresholdForAlgo(algo);
}

function updateThresholdForAlgo(algo) {
    const range = algoThresholdRanges[algo];
    if (!range) return;

    const rangeEl = document.getElementById('caption-threshold-range');
    const display = document.getElementById('threshold-display');
    const hintEl = document.getElementById('threshold-algo-hint');
    const rangeTagEl = document.getElementById('threshold-range-tag');

    state.captionThreshold = range.default;
    if (rangeEl) rangeEl.value = range.default;
    if (display) display.textContent = range.default.toFixed(2);

    if (hintEl) {
        hintEl.textContent = range.hint;
        hintEl.style.display = '';
    }
    if (rangeTagEl) {
        rangeTagEl.textContent = `${range.min.toFixed(2)} ~ ${range.max.toFixed(2)}`;
        rangeTagEl.style.display = '';
    }
}

function onThresholdSliderChange(value) {
    state.captionThreshold = parseFloat(value) || 0.30;
    const display = document.getElementById('threshold-display');
    if (display) display.textContent = parseFloat(value).toFixed(2);
}

function onCaptionAlgorithmChange(value) {
    state.captionAlgorithm = value;
}

function onCaptionThresholdChange(value) {
    state.captionThreshold = parseFloat(value) || 0.30;
}

function applyCaptionDefaults() {
    const algo = captionAlgorithmDefaults[state.selectedModel] || 'Joy2';
    state.captionAlgorithm = algo;
    document.querySelectorAll('.caption-algo-card').forEach(c => {
        c.classList.toggle('active', c.dataset.algo === algo);
    });
    const thresholdCard = document.getElementById('threshold-card');
    if (thresholdCard) {
        thresholdCard.style.display = ['trigger_only', 'none'].includes(algo) ? 'none' : '';
    }
    const range = algoThresholdRanges[algo];
    if (range) {
        updateThresholdForAlgo(algo);
    } else {
        state.captionThreshold = 0.30;
        const rangeEl = document.getElementById('caption-threshold-range');
        if (rangeEl) rangeEl.value = '0.30';
        const display = document.getElementById('threshold-display');
        if (display) display.textContent = '0.30';
    }
}

function buildVisionCaptionSystemPrompt() {
    const algo = state.captionAlgorithm;
    const trainingType = state.selectedType || 'character';
    const trigger = state.triggerWord;
    const isTagMode = (algo === 'Deepbooru');

    const styleRules = isTagMode
        ? `输出格式：Danbooru风格的英文标签，逗号分隔。
规则：
- 使用下划线连接多词标签（如 long_hair, school_uniform）
- 从最重要的特征到最次要的特征排列
- 数量标签在前（1girl, solo, 2boys等）
- 不要使用句子，只用标签
- 标签数量控制在15-35个
示例输出: ${trigger}, 1girl, solo, long_hair, black_hair, blue_eyes, school_uniform, white_shirt, pleated_skirt, standing, smile, looking_at_viewer, classroom, window, sunlight, indoors, upper_body`
        : `输出格式：流畅的英文自然语言描述，一段话。
规则：
- 30-75个英文单词
- 描述要具体、准确，使用可视化的形容词
- 按重要性排列：主体 → 外貌特征 → 服装 → 动作 → 场景 → 光线
- 不要使用"the image shows"、"I can see"等元描述，直接描述画面内容
示例输出: ${trigger}, a young woman with long black hair and bright blue eyes, wearing a white school uniform with a pleated skirt, standing near a window in a sunlit classroom, smiling gently while looking directly forward, soft natural lighting`;

    const typeInstructions = {
        character: `这是【角色/人物】训练。重点描述：面部特征（发型、发色、眼色、肤色）必须精确；服装要具体到款式、颜色；姿势、表情、视线方向；背景简要描述。不要添加画质词。`,
        style: `这是【画风/风格】训练。重点描述：画面具体内容和构图；颜色和色调氛围；构图和透视。不要描述风格名称或技法名称（这些由LoRA学习）。`,
        product: `这是【产品/物品】训练。重点描述：产品形状、颜色、材质、表面质感；关键设计细节；拍摄角度和视角；背景环境和灯光。`,
        concept: `这是【概念/特效】训练。重点描述：视觉效果的表现形式；效果位置、范围、强度；色彩表现；与主体的关系。`
    };

    return `你是专业的LoRA训练数据集标注专家。根据图片的实际内容生成精确的训练标注文本。

${typeInstructions[trainingType] || typeInstructions.character}

${styleRules}

【核心规则】
1. 触发词 "${trigger}" 必须放在标注的最开头
2. 标注必须100%忠实于图片实际内容，不能编造不存在的元素
3. 如果细节看不清楚，宁可不写也不要猜测
4. 只输出标注文本本身，不要任何额外说明、引号或前缀
5. 不要输出 masterpiece、best quality、highres 等画质词`;
}

async function generateCaptionsWithVision(files, onProgress, signal) {
    const algo = state.captionAlgorithm;
    const trigger = state.triggerWord;

    if (algo === 'none') return files.map(() => ({ text: '', type: 'none' }));
    if (algo === 'trigger_only') return files.map(() => ({ text: trigger, type: 'trigger_only' }));

    const systemPrompt = buildVisionCaptionSystemPrompt();
    const results = new Array(files.length).fill(null);
    const CONCURRENCY = 3;
    let completed = 0;

    async function processOne(index) {
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        const file = files[index];
        const dataUrl = await fileToBase64Compressed(file, 1024, 0.85);
        if (!dataUrl) {
            results[index] = { text: `${trigger}, [image load failed]`, type: 'error' };
            completed++;
            if (onProgress) onProgress(completed, files.length, index);
            return;
        }

        for (let attempt = 0; attempt < 3; attempt++) {
            if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
            try {
                const result = await LLMClient.chatWithVision({
                    systemPrompt,
                    imageBase64: dataUrl,
                    userText: '请为这张图片生成训练标注。',
                    temperature: 0.3,
                    maxTokens: 400,
                    stream: true,
                    signal
                });

                let text = (result.text || '').trim();
                text = text.replace(/^["'`]+|["'`]+$/g, '');
                if (!text.toLowerCase().startsWith(trigger.toLowerCase())) {
                    text = `${trigger}, ${text}`;
                }

                results[index] = { text, type: 'generated' };
                break;
            } catch (error) {
                if (error.name === 'AbortError') throw error;
                if (error.message && error.message.includes('429')) {
                    await new Promise(r => setTimeout(r, 2000 * (attempt + 1)));
                    continue;
                }
                if (attempt === 2) {
                    results[index] = { text: `${trigger}, [generation failed]`, type: 'error' };
                } else {
                    await new Promise(r => setTimeout(r, 1500 * (attempt + 1)));
                }
            }
        }
        completed++;
        if (onProgress) onProgress(completed, files.length, index);
    }

    const queue = [...Array(files.length).keys()];
    const workers = [];
    for (let i = 0; i < Math.min(CONCURRENCY, files.length); i++) {
        workers.push((async () => {
            while (queue.length > 0) {
                if (signal?.aborted) break;
                const idx = queue.shift();
                if (idx !== undefined) await processOne(idx);
            }
        })());
    }
    await Promise.all(workers);
    return results;
}

async function regenerateSingleCaption(index) {
    if (!state.files[index]) return;
    const items = document.querySelectorAll('.dataset-item');
    const item = items[index];
    if (!item) return;
    const captionEl = item.querySelector('.dataset-item-caption');
    const btnGroup = item.querySelector('.caption-btn-group');
    if (captionEl) {
        captionEl.textContent = '🔄 重新生成中...';
        captionEl.className = 'dataset-item-caption pending-caption';
    }
    if (btnGroup) btnGroup.querySelectorAll('button').forEach(b => b.disabled = true);

    const result = await generateCaptionsWithVision([state.files[index]], null);
    if (result && result[0]) {
        state.generatedCaptions[index] = result[0];
        if (captionEl) {
            captionEl.textContent = result[0].text;
            captionEl.className = 'dataset-item-caption ' +
                (result[0].type === 'error' ? 'error-caption' : 'generated-caption');
        }
    }
    if (btnGroup) btnGroup.querySelectorAll('button').forEach(b => b.disabled = false);
}

function validateCaption(text, algo) {
    const issues = [];
    if (!text || text.length < 5) { issues.push('标注为空或过短'); return { valid: false, issues }; }
    if (!text.startsWith(state.triggerWord)) issues.push('缺少触发词');

    if (algo === 'Deepbooru') {
        const tags = text.split(',').map(t => t.trim());
        if (tags.length < 5) issues.push('标签过少');
        if (tags.length > 50) issues.push('标签过多');
    } else {
        const wordCount = text.split(/\s+/).length;
        if (wordCount < 10) issues.push(`词数过少(${wordCount})`);
        if (wordCount > 120) issues.push(`词数过多(${wordCount})`);
    }

    const forbidden = ['the image shows', 'i can see', 'this is a picture', 'masterpiece', 'best quality'];
    const lower = text.toLowerCase();
    for (const w of forbidden) {
        if (lower.includes(w)) issues.push(`含不推荐内容: "${w}"`);
    }
    return { valid: issues.length === 0, issues };
}

function buildDatasetPreview() {
    const grid = document.getElementById('dataset-grid');
    const countEl = document.getElementById('dataset-count');
    const tagEl = document.getElementById('dataset-algo-tag');
    if (!grid) return;

    const triggerInput = document.getElementById('trigger-word-input');
    if (triggerInput) triggerInput.value = state.triggerWord;

    _datasetPreviewUrls.forEach(u => URL.revokeObjectURL(u));
    _datasetPreviewUrls = [];
    grid.innerHTML = '';
    const existingGuide = grid.parentNode.querySelector('.dataset-guide-card');
    if (existingGuide) existingGuide.remove();

    if (countEl) countEl.textContent = `共 ${state.files.length} 张图片`;
    if (tagEl) tagEl.textContent = captionAlgorithmLabels[state.captionAlgorithm] || state.captionAlgorithm;

    const algo = state.captionAlgorithm;
    const isNoCap = ['trigger_only', 'none'].includes(algo);

    if (isNoCap) {
        const trigger = state.triggerWord;
        state.generatedCaptions = state.files.map(() => ({
            text: algo === 'trigger_only' ? trigger : '',
            type: algo === 'trigger_only' ? 'trigger_only' : 'none'
        }));
    } else {
        state.generatedCaptions = state.files.map(() => ({
            text: '',
            type: 'pending'
        }));
    }

    const trainingType = state.selectedType || 'character';
    const guideText = captionGuides[trainingType] || captionGuides.character;

    const guideCard = document.createElement('div');
    guideCard.className = 'dataset-guide-card';
    guideCard.innerHTML = `
        <div class="guide-header">
            <span class="guide-icon">📋</span>
            <span class="guide-title">标注结构说明</span>
            <span class="guide-type-tag">${escapeHtml(typeParams[trainingType]?.name || '通用')} · ${escapeHtml(captionAlgorithmLabels[algo] || algo)}</span>
        </div>
        <div class="guide-layers">
            ${captionStructureLayers.map((layer, i) => `
                <div class="guide-layer">
                    <span class="layer-num">${i + 1}</span>
                    <div class="layer-content">
                        <div class="layer-name">${escapeHtml(layer.name)}</div>
                        <div class="layer-desc">${escapeHtml(layer.desc)}</div>
                    </div>
                </div>
            `).join('')}
        </div>
        <div class="guide-tip">${escapeHtml(guideText)}</div>
    `;
    grid.parentNode.insertBefore(guideCard, grid);

    state.files.forEach((file, idx) => {
        const card = document.createElement('div');
        card.className = 'dataset-item';

        const imgWrap = document.createElement('div');
        imgWrap.className = 'dataset-img-wrap';
        const img = document.createElement('img');
        img.className = 'dataset-img';
        if (state.previewUrls[idx]) {
            img.src = state.previewUrls[idx];
        } else {
            const blobUrl = URL.createObjectURL(file);
            _datasetPreviewUrls.push(blobUrl);
            img.src = blobUrl;
        }
        img.alt = file.name;
        imgWrap.appendChild(img);

        const info = document.createElement('div');
        info.className = 'dataset-item-info';

        const nameRow = document.createElement('div');
        nameRow.className = 'dataset-item-name-row';
        const nameEl = document.createElement('div');
        nameEl.className = 'dataset-item-name';
        nameEl.textContent = file.name;
        const txtName = document.createElement('div');
        txtName.className = 'dataset-txt-name';
        txtName.textContent = file.name.replace(/\.[^.]+$/, '.txt');
        nameRow.appendChild(nameEl);
        nameRow.appendChild(txtName);
        info.appendChild(nameRow);

        const captionEl = document.createElement('div');
        captionEl.className = 'dataset-item-caption';
        const capData = state.generatedCaptions[idx];

        if (capData.type === 'none') {
            captionEl.textContent = '（无标注）';
            captionEl.classList.add('no-caption');
        } else if (capData.type === 'trigger_only') {
            captionEl.textContent = capData.text;
            captionEl.classList.add('trigger-caption');
        } else if (capData.type === 'pending') {
            captionEl.textContent = '点击上方「AI 看图标注」生成';
            captionEl.classList.add('pending-caption');
        } else if (capData.type === 'error') {
            captionEl.textContent = capData.text;
            captionEl.classList.add('error-caption');
        } else {
            captionEl.textContent = capData.text;
            captionEl.classList.add('generated-caption');
        }
        info.appendChild(captionEl);

        if (!isNoCap) {
            const btnGroup = document.createElement('div');
            btnGroup.className = 'caption-btn-group';
            const editBtn = document.createElement('button');
            editBtn.className = 'caption-edit-btn';
            editBtn.textContent = '编辑';
            editBtn.onclick = () => editCaption(idx);
            const regenBtn = document.createElement('button');
            regenBtn.className = 'caption-regen-btn';
            regenBtn.textContent = '🔄 重新生成';
            regenBtn.onclick = () => regenerateSingleCaption(idx);
            const subjectBtn = document.createElement('button');
            subjectBtn.className = 'caption-subject-btn';
            subjectBtn.textContent = '🎯 主体增强';
            subjectBtn.title = '只针对主体角色生成详细描述，可一键替换';
            subjectBtn.onclick = () => generateSubjectCaption(idx);
            btnGroup.appendChild(editBtn);
            btnGroup.appendChild(regenBtn);
            btnGroup.appendChild(subjectBtn);
            info.appendChild(btnGroup);
        }

        card.appendChild(imgWrap);
        card.appendChild(info);
        grid.appendChild(card);
    });
}

function applyTriggerWordChange() {
    const input = document.getElementById('trigger-word-input');
    if (!input) return;
    const newTrigger = input.value.trim();
    if (!newTrigger) {
        showToast('触发词不能为空');
        return;
    }
    const oldTrigger = state.triggerWord;
    if (newTrigger === oldTrigger) {
        showToast('触发词未更改');
        return;
    }
    state.triggerWord = newTrigger;

    let updated = 0;
    state.generatedCaptions.forEach((cap, idx) => {
        if (!cap.text) return;
        if (cap.text.startsWith(oldTrigger)) {
            cap.text = newTrigger + cap.text.slice(oldTrigger.length);
            updated++;
        } else if (cap.type === 'trigger_only') {
            cap.text = newTrigger;
            updated++;
        }
    });

    const items = document.querySelectorAll('.dataset-item');
    items.forEach((item, idx) => {
        const captionEl = item.querySelector('.dataset-item-caption');
        if (captionEl && state.generatedCaptions[idx]) {
            captionEl.textContent = state.generatedCaptions[idx].text;
        }
    });

    showToast(`触发词已更新，影响 ${updated} 条标注`);
}

function applyBatchPrompt() {
    const input = document.getElementById('batch-prompt-input');
    const posSelect = document.getElementById('batch-prompt-position');
    if (!input || !posSelect) return;
    const text = input.value.trim();
    if (!text) {
        showToast('请输入要添加的提示词');
        return;
    }
    const position = posSelect.value;
    let updated = 0;

    const trigger = state.triggerWord;
    state.generatedCaptions.forEach((cap) => {
        if (!cap.text || cap.type === 'none' || cap.type === 'pending') return;
        if (position === 'prepend') {
            if (cap.text.startsWith(trigger + ',') || cap.text.startsWith(trigger + ', ')) {
                const afterTrigger = cap.text.slice(cap.text.indexOf(',') + 1).trimStart();
                cap.text = trigger + ', ' + text + ', ' + afterTrigger;
            } else {
                cap.text = text + ', ' + cap.text;
            }
        } else {
            cap.text = cap.text + ', ' + text;
        }
        updated++;
    });

    const items = document.querySelectorAll('.dataset-item');
    items.forEach((item, idx) => {
        const captionEl = item.querySelector('.dataset-item-caption');
        if (captionEl && state.generatedCaptions[idx]) {
            captionEl.textContent = state.generatedCaptions[idx].text;
        }
    });

    input.value = '';
    showToast(`已为 ${updated} 条标注${position === 'prepend' ? '首部' : '尾部'}添加提示词`);
}

async function refreshAllCaptions() {
    const algo = state.captionAlgorithm;
    if (['trigger_only', 'none'].includes(algo)) {
        showToast('当前模式无需AI标注');
        return;
    }
    const apiReady = _serverAvailable || apiConfig.key;
    if (!apiReady) {
        showToast('请先配置 API 密钥');
        return;
    }
    if (!confirm('确定要清除所有标注并重新生成吗？')) return;

    state.generatedCaptions = state.files.map(() => ({
        text: '',
        type: 'pending'
    }));

    const items = document.querySelectorAll('.dataset-item');
    items.forEach((item) => {
        const captionEl = item.querySelector('.dataset-item-caption');
        if (captionEl) {
            captionEl.textContent = '等待重新生成...';
            captionEl.className = 'dataset-item-caption pending-caption';
        }
    });

    await startAICaptioning();
}

async function startAICaptioning() {
    const algo = state.captionAlgorithm;
    if (['trigger_only', 'none'].includes(algo)) {
        showToast('当前模式无需AI标注');
        return;
    }
    const apiReady = _serverAvailable || apiConfig.key;
    if (!apiReady) {
        showToast('请先配置 API 密钥');
        return;
    }
    if (state.files.length === 0) {
        showToast('没有图片');
        return;
    }
    const _lockToken = acquireLock('captioning');
    if (!_lockToken) {
        showToast('标注正在进行中，请稍候');
        return;
    }

    const btn = document.getElementById('ai-caption-gen-btn');
    const progressWrap = document.getElementById('caption-progress-wrap');
    const progressBar = document.getElementById('caption-progress-bar');
    const progressText = document.getElementById('caption-progress-text');

    if (btn) { btn.disabled = true; btn.innerHTML = '<span class="ai-icon spinning">✨</span><span>正在分析图片...</span>'; }
    if (progressWrap) progressWrap.style.display = 'block';

    function onProgress(done, total, lastIdx) {
        const pct = Math.round((done / total) * 100);
        if (progressBar) progressBar.style.width = pct + '%';
        if (progressText) progressText.textContent = `${done} / ${total} 张已完成`;

        if (state.generatedCaptions[lastIdx]) {
            const items = document.querySelectorAll('.dataset-item');
            const item = items[lastIdx];
            if (item) {
                const capEl = item.querySelector('.dataset-item-caption');
                const capData = state.generatedCaptions[lastIdx];
                if (capEl && capData.text) {
                    capEl.textContent = capData.text;
                    capEl.className = 'dataset-item-caption ' +
                        (capData.type === 'error' ? 'error-caption' : 'generated-caption');
                }
            }
        }
    }

    const signal = getLockSignal('captioning');
    try {
        const results = await generateCaptionsWithVision(state.files, onProgress, signal);
        state.generatedCaptions = results;

        const items = document.querySelectorAll('.dataset-item');
        results.forEach((cap, idx) => {
            if (!items[idx]) return;
            const capEl = items[idx].querySelector('.dataset-item-caption');
            if (!capEl) return;
            capEl.textContent = cap.text || '（生成失败）';
            capEl.className = 'dataset-item-caption ' +
                (cap.type === 'error' ? 'error-caption' : 'generated-caption');

            const v = validateCaption(cap.text, algo);
            if (!v.valid) {
                let warnEl = items[idx].querySelector('.caption-warning');
                if (!warnEl) {
                    warnEl = document.createElement('div');
                    warnEl.className = 'caption-warning';
                    items[idx].querySelector('.dataset-item-info')?.appendChild(warnEl);
                }
                warnEl.textContent = '⚠️ ' + v.issues.join('；');
            }
        });

        const errorCount = results.filter(r => r.type === 'error').length;
        if (errorCount > 0) {
            showToast(`完成！${results.length - errorCount}张成功，${errorCount}张失败`);
        } else {
            showToast(`全部 ${results.length} 张标注生成完成`);
        }
    } catch (error) {
        if (error.name === 'AbortError') {
            showToast('标注已取消');
        } else {
            console.error('AI标注失败:', error);
            showToast('AI标注过程出错: ' + error.message);
        }
    } finally {
        releaseLock('captioning', _lockToken);
        if (btn) { btn.disabled = false; btn.innerHTML = '<span class="ai-icon">🤖</span><span>AI 看图标注</span>'; }
        if (progressWrap) { setTimeout(() => { progressWrap.style.display = 'none'; }, 2000); }
    }
}

function editCaption(index) {
    if (!state.generatedCaptions || !state.generatedCaptions[index]) return;
    const current = state.generatedCaptions[index].text;
    const textarea = document.createElement('textarea');
    textarea.className = 'caption-edit-textarea';
    textarea.value = current;

    const items = document.querySelectorAll('.dataset-item');
    if (!items[index]) return;
    const info = items[index].querySelector('.dataset-item-info');
    const captionEl = info.querySelector('.dataset-item-caption');
    const editBtn = info.querySelector('.caption-edit-btn');

    captionEl.style.display = 'none';
    if (editBtn) editBtn.style.display = 'none';

    const saveBtn = document.createElement('button');
    saveBtn.className = 'caption-save-btn';
    saveBtn.textContent = '保存';
    saveBtn.onclick = () => {
        state.generatedCaptions[index].text = textarea.value;
        captionEl.textContent = textarea.value;
        captionEl.style.display = '';
        if (editBtn) editBtn.style.display = '';
        textarea.remove();
        saveBtn.remove();
    };

    info.appendChild(textarea);
    info.appendChild(saveBtn);
    textarea.focus();
}

function downloadDataset() {
    if (state.files.length === 0) {
        showToast('没有可下载的数据');
        return;
    }
    if (!state.generatedCaptions || state.generatedCaptions.length === 0) {
        showToast('请先预览数据集以生成标注');
        return;
    }

    const algo = state.captionAlgorithm;
    if (algo === 'none') {
        showToast('当前模式无需标注文件');
        return;
    }

    const pendingCount = state.generatedCaptions.filter(c => c.type === 'pending').length;
    if (pendingCount > 0) {
        showToast('请先点击「AI 看图标注」生成标注内容');
        return;
    }

    const captions = state.generatedCaptions;
    const triggerWord = state.triggerWord;
    const modelName = modelLabels[state.selectedModel] || state.selectedModel || 'unknown';
    const typeName = typeParams[state.selectedType]?.name || state.selectedType || 'character';
    const algoName = captionAlgorithmLabels[state.captionAlgorithm] || state.captionAlgorithm;

    let readmeContent = `# LoRA训练数据集标注说明\n\n`;
    readmeContent += `## 基本信息\n`;
    readmeContent += `- 底模: ${modelName}\n`;
    readmeContent += `- 训练类型: ${typeName}\n`;
    readmeContent += `- 打标算法: ${algoName}\n`;
    readmeContent += `- 打标阈值: ${state.captionThreshold}\n`;
    readmeContent += `- 图片数量: ${state.files.length}\n\n`;
    readmeContent += `## 文件夹结构\n`;
    readmeContent += `\`\`\`\n`;
    readmeContent += `训练集/\n`;
    readmeContent += `├── ${state.files[0]?.name || 'image001.png'}\n`;
    readmeContent += `├── ${state.files[0]?.name.replace(/\.[^.]+$/, '.txt') || 'image001.txt'}\n`;
    readmeContent += `├── ...\n`;
    readmeContent += `\`\`\`\n\n`;
    readmeContent += `## 触发词\n`;
    readmeContent += `\`${triggerWord}\` （请替换为你的实际触发词）\n\n`;
    readmeContent += `## 标注层级结构\n\n`;
    captionStructureLayers.forEach((layer, i) => {
        readmeContent += `${i + 1}. **${layer.name}**: ${layer.desc}\n`;
    });
    readmeContent += `\n## 注意事项\n`;
    readmeContent += `1. .txt文件名必须与图片文件名完全一致（仅后缀不同）\n`;
    readmeContent += `2. 编码必须是UTF-8（无BOM）\n`;
    readmeContent += `3. 一行纯文本，不要有多行/换行\n`;
    readmeContent += `4. 标注必须与图片内容一致\n`;
    readmeContent += `5. 不要标注你想让LoRA学习的风格特征\n`;
    readmeContent += `6. 推荐标注长度：30-75个英文单词\n`;
    readmeContent += `7. 触发词不要与已有概念冲突\n`;
    readmeContent += `8. 不同图片的标注应有差异，避免过拟合到固定文本\n`;

    const allTexts = [];

    allTexts.push({ name: 'README_标注说明.md', content: readmeContent });

    captions.forEach((cap, idx) => {
        if (!cap.text && cap.type === 'none') return;
        const originalName = state.files[idx]?.name || `image${idx}.png`;
        const txtName = originalName.replace(/\.[^.]+$/, '.txt');
        allTexts.push({ name: txtName, content: cap.text });
    });

    if (allTexts.length <= 2) {
        allTexts.forEach(item => {
            const blob = new Blob([item.content], { type: 'text/plain;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = item.name;
            a.click();
            URL.revokeObjectURL(url);
        });
        showToast('标注文件已下载');
        return;
    }

    downloadAsZip(allTexts);
}

function _crc32(data) {
    let table = _crc32._table;
    if (!table) {
        table = new Uint32Array(256);
        for (let i = 0; i < 256; i++) {
            let c = i;
            for (let j = 0; j < 8; j++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
            table[i] = c;
        }
        _crc32._table = table;
    }
    let crc = 0xFFFFFFFF;
    for (let i = 0; i < data.length; i++) crc = table[(crc ^ data[i]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
}

async function downloadAsZip(files) {
    const btn = document.querySelector('.dataset-toolbar .action-btn.primary');
    if (btn) {
        btn.disabled = true;
        btn.textContent = '⏳ 打包中...';
    }

    try {
        const now = new Date();
        const dosTime = ((now.getSeconds() >> 1) | (now.getMinutes() << 5) | (now.getHours() << 11)) & 0xFFFF;
        const dosDate = (now.getDate() | ((now.getMonth() + 1) << 5) | ((now.getFullYear() - 1980) << 9)) & 0xFFFF;

        const zipParts = [];
        for (const file of files) {
            const encoded = new TextEncoder().encode(file.content);
            const nameEncoded = new TextEncoder().encode(file.name);
            const crc = _crc32(encoded);

            const localHeader = new Uint8Array(30 + nameEncoded.length);
            const view = new DataView(localHeader.buffer);
            view.setUint32(0, 0x04034b50, true);
            view.setUint16(4, 20, true);
            view.setUint16(6, 0x0800, true);
            view.setUint16(8, 0, true);
            view.setUint16(10, dosTime, true);
            view.setUint16(12, dosDate, true);
            view.setUint32(14, crc, true);
            view.setUint32(18, encoded.length, true);
            view.setUint32(22, encoded.length, true);
            view.setUint16(26, nameEncoded.length, true);
            localHeader.set(nameEncoded, 30);

            zipParts.push({ localHeader, nameEncoded, data: encoded, crc, offset: 0 });
        }

        let offset = 0;
        zipParts.forEach(part => {
            part.offset = offset;
            offset += part.localHeader.length + part.data.length;
        });

        const centralParts = [];
        for (const part of zipParts) {
            const central = new Uint8Array(46 + part.nameEncoded.length);
            const cv = new DataView(central.buffer);
            cv.setUint32(0, 0x02014b50, true);
            cv.setUint16(4, 20, true);
            cv.setUint16(6, 20, true);
            cv.setUint16(8, 0x0800, true);
            cv.setUint16(12, dosTime, true);
            cv.setUint16(14, dosDate, true);
            cv.setUint32(16, part.crc, true);
            cv.setUint32(20, part.data.length, true);
            cv.setUint32(24, part.data.length, true);
            cv.setUint16(28, part.nameEncoded.length, true);
            cv.setUint32(42, part.offset, true);
            central.set(part.nameEncoded, 46);
            centralParts.push(central);
        }

        const centralSize = centralParts.reduce((s, c) => s + c.length, 0);
        const endRecord = new Uint8Array(22);
        const ev = new DataView(endRecord.buffer);
        ev.setUint32(0, 0x06054b50, true);
        ev.setUint16(8, zipParts.length, true);
        ev.setUint16(10, zipParts.length, true);
        ev.setUint32(12, centralSize, true);
        ev.setUint32(16, offset, true);

        const totalSize = offset + centralSize + 22;
        const zipData = new Uint8Array(totalSize);
        let pos = 0;
        for (const part of zipParts) {
            zipData.set(part.localHeader, pos);
            pos += part.localHeader.length;
            zipData.set(part.data, pos);
            pos += part.data.length;
        }
        for (const central of centralParts) {
            zipData.set(central, pos);
            pos += central.length;
        }
        zipData.set(endRecord, pos);

        const blob = new Blob([zipData], { type: 'application/zip' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'lora_captions.zip';
        a.click();
        URL.revokeObjectURL(url);
        showToast(`已下载 ${files.length} 个标注文件（ZIP）`);
    } catch (error) {
        console.error('ZIP打包失败:', error);
        showToast('打包下载失败，正在逐个下载...');
        files.forEach(item => {
            const blob = new Blob([item.content], { type: 'text/plain;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = item.name;
            a.click();
            URL.revokeObjectURL(url);
        });
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.textContent = '📥 下载标注文件';
        }
    }
}

// ===== Subject-Focused Caption Enhancement =====

function buildSubjectFocusSystemPrompt() {
    const trigger = state.triggerWord;
    const trainingType = state.selectedType || 'character';
    const algo = state.captionAlgorithm;
    const isTagMode = (algo === 'Deepbooru');

    const typeSpecific = {
        character: `重点关注人物主体：
- 面部：脸型轮廓、眼睛形状/颜色/大小、眉毛形态、鼻型、嘴唇厚薄/颜色、肤色/肤质、面部表情
- 发型：长度、颜色（含渐变/挑染）、卷直程度、刘海样式、扎法/散落方式
- 体型：大致身材比例、当前姿态的身体朝向
- 服装：每件衣物的款式名称、颜色、材质纹理、图案、层次穿搭
- 配饰：首饰、眼镜、帽子、发饰、包、手套等
- 特殊标识：纹身、疤痕、胎记、耳洞、妆容细节`,
        style: `重点关注画面中的核心视觉主体：
- 主体的形态、颜色、纹理
- 主体的轮廓和造型特点
- 主体与画面的关系（大小占比、位置）`,
        product: `重点关注产品/物品主体：
- 产品形状、整体轮廓
- 颜色（主色、辅色、点缀色）
- 材质和表面质感（光泽、纹理、透明度）
- 关键设计细节（logo、按钮、接口、图案）
- 尺寸感和比例关系`,
        concept: `重点关注概念/特效的主体表现：
- 效果的视觉形态和形状
- 颜色和光效表现
- 动态感和方向性
- 与承载主体的关系和交互方式`,
        clothing: `重点关注服装/面料主体：
- 款式和剪裁（领型、袖型、版型）
- 面料材质和质感（丝绸、棉麻、针织等）
- 颜色和图案（纯色、印花、格纹等）
- 细节工艺（纽扣、拉链、刺绣、褶皱）
- 穿着效果（垂坠感、贴合度、飘逸感）`
    };

    if (isTagMode) {
        return `你是专业的LoRA训练数据集标注专家。你的任务是【只针对图片中的主体】生成极其详细的Danbooru标签描述。

【核心要求】只描述主体本身的细节特征，不要描述背景、场景、光线等环境信息。

${typeSpecific[trainingType] || typeSpecific.character}

输出格式：Danbooru风格的英文标签，逗号分隔。
规则：
- 使用下划线连接多词标签
- 优先输出主体最显著的特征标签
- 标签数量 20-45 个，尽可能详细
- 不要包含背景、场景相关标签（如 indoors, outdoors, sky 等）
- 不要包含画质标签

示例: ${trigger}, 1girl, solo, long_hair, wavy_hair, silver_hair, gradient_hair, blue_tips, red_eyes, thick_eyelashes, light_skin, small_nose, pink_lips, gentle_smile, white_blouse, lace_collar, puff_sleeves, black_corset, gold_buttons, pleated_skirt, navy_blue_skirt, black_thigh_highs, silver_necklace, pendant, stud_earrings

触发词 "${trigger}" 必须放在最前面。只输出标签，不要任何说明。`;
    }

    return `你是专业的LoRA训练数据集标注专家。你的任务是【只针对图片中的主体】生成极其详细的自然语言描述。

【核心要求】只描述主体本身的细节特征，忽略背景、场景、光线等环境信息。把所有注意力集中在主体的外观细节上。

${typeSpecific[trainingType] || typeSpecific.character}

输出格式：流畅的英文自然语言描述，一段话。
规则：
- 50-100 个英文单词
- 使用具体、精确的视觉形容词
- 按特征重要性排列：最显著特征 → 次要特征 → 细节特征
- 不要描述背景、场景、光线、构图
- 不要使用 "the image shows"、"I can see" 等元描述
- 不要添加画质词（masterpiece、best quality 等）

示例: ${trigger}, a young woman with long wavy silver hair fading to blue tips, striking red eyes with thick dark eyelashes, fair porcelain skin, delicate small nose and soft pink lips curved in a gentle smile, wearing a white lace-collared blouse with puff sleeves layered under a fitted black corset with gold buttons, paired with a navy blue pleated skirt and black thigh-high stockings, accessorized with a silver chain necklace bearing a small crystal pendant and simple stud earrings

触发词 "${trigger}" 必须放在最开头。只输出描述文本，不要任何额外说明。`;
}

async function generateSubjectCaption(index) {
    if (!state.files[index]) return;

    const items = document.querySelectorAll('.dataset-item');
    const item = items[index];
    if (!item) return;

    const info = item.querySelector('.dataset-item-info');
    const btnGroup = item.querySelector('.caption-btn-group');
    const subjectBtn = btnGroup?.querySelector('.caption-subject-btn');

    let existingPreview = info.querySelector('.subject-preview-wrap');
    if (existingPreview) existingPreview.remove();

    if (subjectBtn) {
        subjectBtn.disabled = true;
        subjectBtn.textContent = '🎯 生成中...';
    }

    try {
        const file = state.files[index];
        const dataUrl = await fileToBase64Compressed(file, 1024, 0.85);
        if (!dataUrl) {
            showToast('图片加载失败');
            return;
        }

        const systemPrompt = buildSubjectFocusSystemPrompt();
        let streamText = '';

        const previewWrap = document.createElement('div');
        previewWrap.className = 'subject-preview-wrap';
        previewWrap.innerHTML = `
            <div class="subject-preview-header">
                <span class="subject-preview-icon">🎯</span>
                <span class="subject-preview-title">主体描述预览</span>
            </div>
            <div class="subject-preview-text streaming">生成中...</div>
            <div class="subject-preview-actions" style="display:none;">
                <button class="subject-replace-btn">✅ 替换当前标注</button>
                <button class="subject-cancel-btn">❌ 取消</button>
            </div>
        `;
        info.appendChild(previewWrap);

        const previewTextEl = previewWrap.querySelector('.subject-preview-text');
        const actionsEl = previewWrap.querySelector('.subject-preview-actions');

        const result = await LLMClient.chatWithVision({
            systemPrompt,
            imageBase64: dataUrl,
            userText: '请只针对图片中的主体角色/对象，生成极其详细的特征描述。忽略背景和环境。',
            temperature: 0.3,
            maxTokens: 500,
            stream: true,
            onChunk: (delta, full) => {
                streamText = full;
                if (previewTextEl) {
                    previewTextEl.textContent = full;
                    previewTextEl.scrollTop = previewTextEl.scrollHeight;
                }
            }
        });

        let text = (result.text || streamText || '').trim();
        text = text.replace(/^["'`]+|["'`]+$/g, '');
        const trigger = state.triggerWord;
        if (!text.toLowerCase().startsWith(trigger.toLowerCase())) {
            text = `${trigger}, ${text}`;
        }

        if (previewTextEl) {
            previewTextEl.textContent = text;
            previewTextEl.classList.remove('streaming');
        }
        if (actionsEl) actionsEl.style.display = '';

        const replaceBtn = previewWrap.querySelector('.subject-replace-btn');
        const cancelBtn = previewWrap.querySelector('.subject-cancel-btn');

        replaceBtn.onclick = () => {
            state.generatedCaptions[index] = { text, type: 'generated' };
            const captionEl = item.querySelector('.dataset-item-caption');
            if (captionEl) {
                captionEl.textContent = text;
                captionEl.className = 'dataset-item-caption generated-caption';
            }
            previewWrap.remove();
            showToast('已替换为主体增强描述');
        };

        cancelBtn.onclick = () => {
            previewWrap.remove();
        };

    } catch (error) {
        if (error.name === 'AbortError') return;
        console.error('主体描述生成失败:', error);
        showToast('主体描述生成失败: ' + error.message);
        const existingWrap = info.querySelector('.subject-preview-wrap');
        if (existingWrap) existingWrap.remove();
    } finally {
        if (subjectBtn) {
            subjectBtn.disabled = false;
            subjectBtn.textContent = '🎯 主体增强';
        }
    }
}

function downloadSingleCaption(index) {
    if (!state.generatedCaptions || !state.generatedCaptions[index]) return;
    const cap = state.generatedCaptions[index];
    const originalName = state.files[index]?.name || `image${index}.png`;
    const txtName = originalName.replace(/\.[^.]+$/, '.txt');
    const blob = new Blob([cap.text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = txtName;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`${txtName} 已下载`);
}

Object.assign(window, {
    captionAlgorithmLabels, captionAlgorithmDefaults, captionStructureLayers, captionGuides,
    algoThresholdRanges, updateThresholdForAlgo,
    selectCaptionAlgo, onThresholdSliderChange, onCaptionAlgorithmChange, onCaptionThresholdChange,
    applyCaptionDefaults, buildDatasetPreview, startAICaptioning, downloadDataset,
    applyTriggerWordChange, applyBatchPrompt, refreshAllCaptions, downloadSingleCaption,
    editCaption, regenerateSingleCaption, generateCaptionsWithVision, validateCaption,
    generateSubjectCaption
});

})();
