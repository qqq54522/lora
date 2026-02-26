// ===== Loss Curve Analysis Module (Enhanced with Caption Diagnosis) =====

(function() {

let _lossImageBase64 = null;
let _lossAnalysisHistory = [];
let _lastLossSuggestedParams = null;
let _lastCaptionSuggestions = null;
let _lastCaptionHealthReport = null;
let _currentLossSessionId = null;
const _MAX_LOSS_HISTORY = 20;

const _PARAM_ID_MAP = {
    repeat: 'pro-repeat', epoch: 'pro-epoch', batch_size: 'pro-batch',
    network_dim: 'pro-dim', network_alpha: 'pro-alpha',
    learning_rate: 'pro-lr', unet_lr: 'pro-unet-lr', te_lr: 'pro-te-lr',
    optimizer: 'pro-optimizer', scheduler: 'pro-scheduler',
    warmup: 'pro-warmup', precision: 'pro-precision', sampler: 'pro-sampler'
};

// ===== Image Upload Handling =====

function _showLossImage(base64) {
    _lossImageBase64 = base64;
    const preview = document.getElementById('loss-preview-img');
    const placeholder = document.getElementById('loss-upload-placeholder');
    const actions = document.getElementById('loss-actions');
    const area = document.getElementById('loss-upload-area');
    if (preview) { preview.src = base64; preview.style.display = 'block'; }
    if (placeholder) placeholder.style.display = 'none';
    if (actions) actions.style.display = 'flex';
    if (area) area.classList.add('has-image');
    const resultEl = document.getElementById('loss-result');
    if (resultEl) resultEl.style.display = 'none';
    const applyBtn = document.getElementById('loss-result-actions');
    if (applyBtn) applyBtn.style.display = 'none';
    const ratingEl = document.getElementById('loss-rating');
    if (ratingEl) ratingEl.style.display = 'none';

    _runCaptionPrecheck();
}

function handleLossUpload(event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => _showLossImage(e.target.result);
    reader.readAsDataURL(file);
}

function handleLossDrop(event) {
    const files = event.dataTransfer?.files;
    if (files && files[0] && files[0].type.startsWith('image/')) {
        const reader = new FileReader();
        reader.onload = (e) => _showLossImage(e.target.result);
        reader.readAsDataURL(files[0]);
    }
}

function _initLossPasteListener() {
    document.addEventListener('paste', (e) => {
        const analysisPage = document.getElementById('page-analysis');
        if (!analysisPage || !analysisPage.classList.contains('active')) return;
        const items = e.clipboardData?.items;
        if (!items) return;
        for (const item of items) {
            if (item.type.startsWith('image/')) {
                e.preventDefault();
                const blob = item.getAsFile();
                const reader = new FileReader();
                reader.onload = (ev) => _showLossImage(ev.target.result);
                reader.readAsDataURL(blob);
                break;
            }
        }
    });
}

function clearLossUpload() {
    _lossImageBase64 = null;
    _lastLossSuggestedParams = null;
    _lastCaptionSuggestions = null;
    _lastCaptionHealthReport = null;
    const preview = document.getElementById('loss-preview-img');
    const placeholder = document.getElementById('loss-upload-placeholder');
    const actions = document.getElementById('loss-actions');
    const area = document.getElementById('loss-upload-area');
    const input = document.getElementById('loss-file-input');
    const resultEl = document.getElementById('loss-result');
    const applyBtn = document.getElementById('loss-result-actions');
    const ratingEl = document.getElementById('loss-rating');
    const logInput = document.getElementById('loss-log-input');
    if (preview) { preview.src = ''; preview.style.display = 'none'; }
    if (placeholder) placeholder.style.display = 'flex';
    if (actions) actions.style.display = 'none';
    if (area) area.classList.remove('has-image');
    if (input) input.value = '';
    if (resultEl) resultEl.style.display = 'none';
    if (applyBtn) applyBtn.style.display = 'none';
    if (ratingEl) ratingEl.style.display = 'none';
    if (logInput) logInput.value = '';
    _hideCaptionHealth();
    _hideCaptionSuggestions();
}

// ===== Layer 1: Local Caption Precheck =====

function _runCaptionPrecheck() {
    const captions = state.generatedCaptions || [];
    if (!captions.length || captions.every(c => c.type === 'pending' || !c.text)) {
        _hideCaptionHealth();
        _lastCaptionHealthReport = null;
        return;
    }

    _lastCaptionHealthReport = CaptionAuditor.audit(captions, {
        algorithm: state.captionAlgorithm,
        triggerWord: state.triggerWord,
        trainingType: state.selectedType,
        baseModel: state.selectedModel
    });

    if (_lastCaptionHealthReport) {
        _renderCaptionHealthBadge(_lastCaptionHealthReport);
    }
}

function _renderCaptionHealthBadge(report) {
    const container = document.getElementById('caption-health-badge');
    if (!container) return;

    container.style.display = 'flex';
    const scoreText = document.getElementById('health-score-text');
    const gradeEl = document.getElementById('health-grade');
    const ringFill = document.getElementById('health-ring-fill');
    const issuesEl = document.getElementById('health-issues-compact');
    const fixesEl = document.getElementById('health-quick-fixes');

    if (scoreText) scoreText.textContent = report.score;
    if (gradeEl) {
        gradeEl.textContent = report.grade + '级';
        gradeEl.className = 'health-grade grade-' + report.grade.toLowerCase();
    }
    if (ringFill) {
        ringFill.setAttribute('stroke-dasharray', `${report.score}, 100`);
        const color = report.score >= 75 ? 'var(--success)' : report.score >= 50 ? 'var(--warning)' : 'var(--danger)';
        ringFill.style.stroke = color;
    }

    if (issuesEl) {
        if (report.issues.length === 0) {
            issuesEl.innerHTML = '<span class="health-ok">打标质量良好</span>';
        } else {
            issuesEl.innerHTML = report.issues.slice(0, 3).map(i => {
                const icon = i.severity === 'critical' ? '🔴' : '🟡';
                return `<span class="health-issue-tag ${escapeHtml(i.severity)}">${icon} ${escapeHtml(i.label)}</span>`;
            }).join('');
        }
    }

    if (fixesEl) {
        if (report.autoFixActions.length > 0) {
            fixesEl.style.display = 'block';
            fixesEl.innerHTML = report.autoFixActions.map((fix, i) =>
                `<button class="health-fix-btn" onclick="applyCaptionQuickFix(${i})">${escapeHtml(fix.label)}</button>`
            ).join('');
        } else {
            fixesEl.style.display = 'none';
        }
    }
}

function _hideCaptionHealth() {
    const el = document.getElementById('caption-health-badge');
    if (el) el.style.display = 'none';
}

function applyCaptionQuickFix(index) {
    if (!_lastCaptionHealthReport || !_lastCaptionHealthReport.autoFixActions[index]) return;
    const fix = _lastCaptionHealthReport.autoFixActions[index];
    _executeCaptionFix(fix);
}

// ===== Layer 2: AI Image-Caption Alignment Audit =====

async function _auditImageCaptionAlignment(files, captions, signal) {
    const sampleCount = Math.min(3, files.length);
    const step = Math.max(1, Math.floor(files.length / sampleCount));
    const indices = [];
    for (let i = 0; indices.length < sampleCount && i < files.length; i += step) {
        indices.push(i);
    }

    const contentBlocks = [];
    for (const idx of indices) {
        const compressed = await fileToBase64Compressed(files[idx], 512, 0.6);
        if (!compressed) continue;
        contentBlocks.push(
            { imageBase64: compressed },
            { text: `[图${idx + 1} "${files[idx].name}" 的标注] ${captions[idx]?.text || '(空)'}` }
        );
    }
    if (contentBlocks.length < 2) return null;

    const result = await LLMClient.chatWithMultiImage({
        systemPrompt: `你是LoRA训练数据配对审查专家。逐一检查每张图片与其对应标注是否匹配。
对每组配对，直接输出JSON（不要代码块）：
{
  "pairs": [
    {"index": 1, "match_score": 85, "missing": ["标注遗漏的可见元素"], "wrong": ["标注描述但图中不存在的"], "suggestion": "修改建议"}
  ],
  "overall_quality": "good/fair/poor",
  "common_pattern": "所有标注的共性问题，没有就写none"
}`,
        contentBlocks,
        temperature: 0.2,
        maxTokens: 800,
        stream: false,
        signal
    });

    if (!result?.text) return null;
    try {
        return extractBalancedJSON(result.text);
    } catch (_) {
        return null;
    }
}

// ===== Layer 3: Main Loss Analysis Flow =====

async function analyzeLossCurve() {
    if (!_lossImageBase64) { showToast('请先上传 Loss 曲线图片'); return; }
    const apiReady = _serverAvailable || apiConfig.key;
    if (!apiReady) { showToast('请先配置 API 密钥'); return; }
    const _lockToken = acquireLock('lossAnalysis');
    if (!_lockToken) { showToast('Loss 分析正在进行中'); return; }

    const btn = document.getElementById('loss-analyze-btn');
    const resultEl = document.getElementById('loss-result');
    const bodyEl = document.getElementById('loss-result-body');
    const titleEl = document.getElementById('loss-result-title');
    const iconEl = document.getElementById('loss-result-icon');

    if (btn) { btn.disabled = true; btn.textContent = '🔄 AI 正在分析...'; }
    if (resultEl) resultEl.style.display = 'block';
    if (bodyEl) bodyEl.textContent = '正在分析 Loss 曲线，请稍候...';
    if (titleEl) titleEl.textContent = '分析中...';

    const currentParams = _buildCurrentParamsSnapshot();
    const baseModelLabel = modelLabels[state.selectedModel] || state.selectedModel || '未知';
    const trainingType = typeParams[state.selectedType]?.name || '人物角色';
    const logText = (document.getElementById('loss-log-input')?.value || '').trim();

    // === Layer 1: Local precheck (already done on image upload, but refresh) ===
    _runCaptionPrecheck();
    const captionHealthReport = _lastCaptionHealthReport;

    // === Layer 2: AI image-caption alignment (conditional) ===
    let alignmentAudit = null;
    const needsDeepAudit = captionHealthReport && (
        captionHealthReport.score < 70 ||
        captionHealthReport.checks.find(c => c.name === 'similarity')?.severity === 'critical'
    );
    if (needsDeepAudit && state.files?.length > 0 && state.generatedCaptions?.length > 0) {
        try {
            if (bodyEl) bodyEl.textContent = '正在进行图文配对审查...';
            alignmentAudit = await _auditImageCaptionAlignment(
                state.files, state.generatedCaptions, null
            );
        } catch (e) { console.warn('[loss] Image-caption alignment audit failed:', e.message); }
    }

    // === Gather context from knowledge base ===
    let captionHistoryCtx = '';
    if (_kbAvailable) {
        try {
            captionHistoryCtx = await ContextInjector.buildCaptionContext(
                state.selectedModel, state.captionAlgorithm
            );
        } catch (e) { console.warn('[loss] Caption context injection failed:', e.message); }
    }

    let lossHistoryCtx = '';
    if (_lossAnalysisHistory.length > 0) {
        const recent = _lossAnalysisHistory.slice(-3);
        lossHistoryCtx = '\n\n【历史 Loss 诊断记录（本次会话）】\n' +
            recent.map((h, i) => {
                let entry = `第${i + 1}次：${h.summary}`;
                if (h.userRating) entry += ` | 用户评分: ${h.userRating}/5`;
                if (h.captionSuggestions?.length) entry += ` | 曾建议打标修改(${h.captionFixApplied ? '已执行' : '未执行'})`;
                return entry;
            }).join('\n');
    }

    // === Build prompts ===
    if (bodyEl) bodyEl.textContent = '正在综合分析 Loss 曲线 + 打标数据...';
    const systemPrompt = _buildLossAnalysisSystemPrompt(baseModelLabel, trainingType, lossHistoryCtx);
    const userPrompt = _buildLossAnalysisUserPrompt(
        currentParams, baseModelLabel, trainingType, logText,
        captionHealthReport, alignmentAudit, captionHistoryCtx
    );

    try {
        const compressed = await fileToBase64Compressed(
            _dataURLtoFile(_lossImageBase64, 'loss.png'), 1024, 0.85
        );

        const result = await LLMClient.chatWithVision({
            systemPrompt,
            imageBase64: compressed || _lossImageBase64,
            userText: userPrompt,
            temperature: 0.3,
            maxTokens: 2000,
            stream: true,
            onChunk: (delta, full) => { if (bodyEl) bodyEl.textContent = full; }
        });

        if (result?.text) {
            if (bodyEl) bodyEl.textContent = result.text;
            if (titleEl) titleEl.textContent = 'Loss 曲线诊断完成';
            if (iconEl) iconEl.textContent = '✅';

            _lastLossSuggestedParams = _extractSuggestedParams(result.text, currentParams);
            const applyActionsEl = document.getElementById('loss-result-actions');
            if (applyActionsEl && _lastLossSuggestedParams && Object.keys(_lastLossSuggestedParams).length > 0) {
                applyActionsEl.style.display = 'flex';
            }

            _lastCaptionSuggestions = _extractCaptionSuggestions(result.text);
            const merged = _mergeSuggestions(
                captionHealthReport?.autoFixActions || [],
                _lastCaptionSuggestions
            );
            _renderCaptionSuggestions(merged);

            const ratingEl = document.getElementById('loss-rating');
            if (ratingEl) { ratingEl.style.display = 'flex'; _resetLossStars(); }

            const record = {
                timestamp: Date.now(),
                baseModel: baseModelLabel,
                trainingType,
                params: currentParams,
                suggestedParams: _lastLossSuggestedParams,
                summary: result.text.slice(0, 200),
                fullText: result.text,
                logText: logText || null,
                userRating: null,
                kbId: null,
                captionSuggestions: merged,
                captionFixApplied: false,
                captionHealthScore: captionHealthReport?.score ?? null,
                captionHealthGrade: captionHealthReport?.grade ?? null,
                alignmentAudit: alignmentAudit ? {
                    overallQuality: alignmentAudit.overall_quality,
                    avgMatchScore: alignmentAudit.pairs
                        ? Math.round(alignmentAudit.pairs.reduce((s, p) => s + (p.match_score || 0), 0) / alignmentAudit.pairs.length)
                        : null
                } : null
            };
            _lossAnalysisHistory.push(record);
            if (_lossAnalysisHistory.length > _MAX_LOSS_HISTORY) {
                _lossAnalysisHistory = _lossAnalysisHistory.slice(-_MAX_LOSS_HISTORY);
            }
            const kbId = await _saveLossToKnowledge(record);
            record.kbId = kbId;
            _currentLossSessionId = kbId;
            _updateLossHistoryCount();
            _renderLossTimeline();
        }
    } catch (err) {
        if (bodyEl) bodyEl.textContent = `分析失败: ${err.message || '网络错误'}`;
        if (titleEl) titleEl.textContent = '诊断失败';
        if (iconEl) iconEl.textContent = '❌';
    } finally {
        releaseLock('lossAnalysis', _lockToken);
        if (btn) { btn.disabled = false; btn.innerHTML = '<span class="ai-icon">🤖</span> AI 诊断 Loss 曲线'; }
    }
}

// ===== Param Extraction (existing logic) =====

function _extractSuggestedParams(text, currentParams) {
    const suggested = {};
    const lrPattern = /learning_rate\s*[从由]?\s*[\d.e\-]+\s*(?:调整?|改|→|->|=>|设)\s*[为到至]?\s*([\d.]+e[\-]?\d+|[\d.]+)/gi;
    const dimPattern = /network_dim\s*[从由]?\s*\d+\s*(?:调整?|改|→|->|=>|设)\s*[为到至]?\s*(\d+)/gi;
    const alphaPattern = /network_alpha\s*[从由]?\s*\d+\s*(?:调整?|改|→|->|=>|设)\s*[为到至]?\s*(\d+)/gi;
    const epochPattern = /epoch\s*[从由]?\s*\d+\s*(?:调整?|改|→|->|=>|设)\s*[为到至]?\s*(\d+)/gi;
    const repeatPattern = /repeat\s*[从由]?\s*\d+\s*(?:调整?|改|→|->|=>|设)\s*[为到至]?\s*(\d+)/gi;
    const warmupPattern = /warmup\s*[从由]?\s*[\d.]+\s*(?:调整?|改|→|->|=>|设)\s*[为到至]?\s*([\d.]+)/gi;
    const batchPattern = /batch_size\s*[从由]?\s*\d+\s*(?:调整?|改|→|->|=>|设)\s*[为到至]?\s*(\d+)/gi;

    const tryExtract = (regex, key) => {
        let last = null;
        let m;
        while ((m = regex.exec(text)) !== null) {
            if (m[1]) last = m[1];
        }
        if (last) suggested[key] = last;
    };

    tryExtract(lrPattern, 'learning_rate');
    tryExtract(dimPattern, 'network_dim');
    tryExtract(alphaPattern, 'network_alpha');
    tryExtract(epochPattern, 'epoch');
    tryExtract(repeatPattern, 'repeat');
    tryExtract(warmupPattern, 'warmup');
    tryExtract(batchPattern, 'batch_size');

    const unetLrPattern = /unet_lr\s*[从由]?\s*[\d.e\-]+\s*(?:调整?|改|→|->|=>|设)\s*[为到至]?\s*([\d.]+e[\-]?\d+|[\d.]+)/gi;
    const teLrPattern = /te_lr\s*[从由]?\s*[\d.e\-]+\s*(?:调整?|改|→|->|=>|设)\s*[为到至]?\s*([\d.]+e[\-]?\d+|[\d.]+)/gi;
    tryExtract(unetLrPattern, 'unet_lr');
    tryExtract(teLrPattern, 'te_lr');

    const schedulerNames = ['cosine', 'cosine_with_restarts', 'constant', 'constant_with_warmup', 'polynomial', 'linear'];
    for (const s of schedulerNames) {
        if (text.includes(s) && currentParams.scheduler !== s) {
            suggested.scheduler = s;
            break;
        }
    }
    return suggested;
}

// ===== Caption Suggestion Extraction =====

function _extractCaptionSuggestions(text) {
    const suggestions = [];

    const regenMatch = text.match(/【重新打标】.*?(?:使用|切换[为到至]?)\s*(BLIP|Deepbooru|Joy2|Llava|qianwen_vl|通义千问)/i);
    if (regenMatch) {
        const algoMap = { '通义千问': 'qianwen_vl' };
        suggestions.push({
            type: 'regenerate',
            algorithm: algoMap[regenMatch[1]] || regenMatch[1],
            label: `使用 ${regenMatch[1]} 重新生成所有标注`
        });
    }

    const addMatches = [...text.matchAll(/【批量添加】.*?(?:首部|尾部|前面|后面).*?[：:]\s*(.+?)(?:\n|$)/gi)];
    addMatches.forEach(m => {
        const position = m[0].includes('尾部') || m[0].includes('后面') ? 'append' : 'prepend';
        suggestions.push({
            type: 'batch_add',
            content: m[1].trim(),
            position,
            label: `在标注${position === 'prepend' ? '首部' : '尾部'}添加: ${m[1].trim()}`
        });
    });

    const removeMatches = [...text.matchAll(/【批量移除】.*?[：:]\s*(.+?)(?:\n|$)/gi)];
    removeMatches.forEach(m => {
        suggestions.push({
            type: 'batch_remove',
            content: m[1].trim().split(/[,，、]\s*/),
            label: `从标注中移除: ${m[1].trim()}`
        });
    });

    const algoMatch = text.match(/【更换算法】.*?(?:切换[为到至]?|更换[为到至]?|改[为用])\s*(BLIP|Deepbooru|Joy2|Llava|qianwen_vl|通义千问)/i);
    if (algoMatch && !regenMatch) {
        suggestions.push({
            type: 'change_algorithm',
            algorithm: algoMatch[1],
            label: `更换打标算法为 ${algoMatch[1]}`
        });
    }

    if (text.includes('【修复触发词】')) {
        suggestions.push({ type: 'fix_trigger', label: '修复所有缺少触发词的标注' });
    }

    if (text.includes('【精简标注】')) {
        suggestions.push({ type: 'regenerate', algorithm: state.captionAlgorithm, label: '标注过长，建议重新生成更简洁的标注' });
    }
    if (text.includes('【丰富标注】')) {
        suggestions.push({ type: 'regenerate', algorithm: state.captionAlgorithm, label: '标注不足，建议重新生成更丰富的标注' });
    }

    return suggestions;
}

function _mergeSuggestions(localFixes, aiSuggestions) {
    const merged = [...localFixes.map(f => ({ ...f, source: 'local' }))];
    const existingTypes = new Set(merged.map(m => m.type));
    for (const s of aiSuggestions) {
        if (!existingTypes.has(s.type) || s.type === 'batch_add' || s.type === 'batch_remove') {
            merged.push({ ...s, source: 'ai' });
        }
    }
    return merged;
}

// ===== Caption Fix Execution =====

function _executeCaptionFix(fix) {
    const captions = state.generatedCaptions;
    if (!captions || captions.length === 0) {
        showToast('没有可修改的标注数据');
        return;
    }

    switch (fix.type) {
        case 'fix_trigger': {
            const trigger = state.triggerWord;
            let fixed = 0;
            captions.forEach(cap => {
                if (!cap.text || cap.type === 'none' || cap.type === 'pending') return;
                if (!cap.text.toLowerCase().startsWith(trigger.toLowerCase())) {
                    cap.text = `${trigger}, ${cap.text}`;
                    fixed++;
                }
            });
            _refreshDatasetUI();
            showToast(`已为 ${fixed} 条标注补充触发词`);
            break;
        }
        case 'batch_remove': {
            const keywords = Array.isArray(fix.content) ? fix.content : fix.content.split(/[,，、]\s*/);
            let affected = 0;
            captions.forEach(cap => {
                if (!cap.text || cap.type === 'none' || cap.type === 'pending') return;
                let changed = false;
                keywords.forEach(kw => {
                    const escaped = kw.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                    const regex = new RegExp(escaped + '[,，]?\\s*', 'gi');
                    const newText = cap.text.replace(regex, '');
                    if (newText !== cap.text) { cap.text = newText.replace(/[,，]\s*$/, '').trim(); changed = true; }
                });
                if (changed) affected++;
            });
            _refreshDatasetUI();
            showToast(`已从 ${affected} 条标注中移除指定内容`);
            break;
        }
        case 'batch_add': {
            const trigger = state.triggerWord;
            let updated = 0;
            captions.forEach(cap => {
                if (!cap.text || cap.type === 'none' || cap.type === 'pending') return;
                if (fix.position === 'prepend') {
                    if (cap.text.startsWith(trigger + ',') || cap.text.startsWith(trigger + ', ')) {
                        const after = cap.text.slice(cap.text.indexOf(',') + 1).trimStart();
                        cap.text = trigger + ', ' + fix.content + ', ' + after;
                    } else {
                        cap.text = fix.content + ', ' + cap.text;
                    }
                } else {
                    cap.text = cap.text + ', ' + fix.content;
                }
                updated++;
            });
            _refreshDatasetUI();
            showToast(`已为 ${updated} 条标注添加内容`);
            break;
        }
        case 'change_algorithm':
        case 'regenerate': {
            if (fix.algorithm) {
                state.captionAlgorithm = fix.algorithm;
                document.querySelectorAll('.caption-algo-card').forEach(c => {
                    c.classList.toggle('active', c.dataset.algo === fix.algorithm);
                });
            }
            if (confirm(`确定要${fix.algorithm ? '使用 ' + fix.algorithm + ' ' : ''}重新生成所有标注吗？\n这将清除当前所有标注内容。`)) {
                showPage('dataset');
                setTimeout(() => refreshAllCaptions(), 300);
            }
            break;
        }
    }

    if (_currentLossSessionId && _kbAvailable) {
        FeedbackCollector.recordCaptionFixApplied(_currentLossSessionId);
    }
    if (_lossAnalysisHistory.length > 0) {
        _lossAnalysisHistory[_lossAnalysisHistory.length - 1].captionFixApplied = true;
    }

    _runCaptionPrecheck();
}

function _refreshDatasetUI() {
    const items = document.querySelectorAll('.dataset-item');
    items.forEach((item, idx) => {
        const captionEl = item.querySelector('.dataset-item-caption');
        if (captionEl && state.generatedCaptions[idx]) {
            captionEl.textContent = state.generatedCaptions[idx].text;
        }
    });
}

function applyCaptionSuggestion(index) {
    const all = _getCombinedSuggestions();
    if (!all || !all[index]) return;
    _executeCaptionFix(all[index]);
}

function applyAllCaptionSuggestions() {
    const all = _getCombinedSuggestions();
    if (!all || all.length === 0) { showToast('暂无打标修改建议'); return; }
    const safeFixes = all.filter(f => f.type === 'fix_trigger' || f.type === 'batch_remove');
    if (safeFixes.length === 0) {
        if (all.length > 0) _executeCaptionFix(all[0]);
        return;
    }
    safeFixes.forEach(f => _executeCaptionFix(f));
}

function _getCombinedSuggestions() {
    return _mergeSuggestions(
        _lastCaptionHealthReport?.autoFixActions || [],
        _lastCaptionSuggestions || []
    );
}

// ===== Apply Param Suggestions (existing) =====

function applyLossSuggestedParams() {
    if (!_lastLossSuggestedParams || Object.keys(_lastLossSuggestedParams).length === 0) {
        showToast('暂无可应用的参数建议'); return;
    }
    let appliedCount = 0;
    for (const [paramKey, value] of Object.entries(_lastLossSuggestedParams)) {
        const elId = _PARAM_ID_MAP[paramKey];
        if (!elId) continue;
        const el = document.getElementById(elId);
        if (!el || el.disabled) continue;
        if (el.tagName === 'SELECT') {
            const hasOption = Array.from(el.options).some(o => o.value === value);
            if (hasOption) { el.value = value; appliedCount++; el.dispatchEvent(new Event('change', { bubbles: true })); }
        } else {
            el.value = value; appliedCount++;
            el.dispatchEvent(new Event('change', { bubbles: true }));
        }
    }
    showToast(appliedCount > 0
        ? `已应用 ${appliedCount} 个参数调整建议`
        : '未能应用参数（可能被锁定或值不匹配）');
}

// ===== Rating =====

function rateLossResult(score) {
    const stars = document.querySelectorAll('#loss-stars .loss-star');
    stars.forEach(s => {
        const v = parseInt(s.dataset.score);
        s.textContent = v <= score ? '★' : '☆';
        s.classList.toggle('active', v <= score);
    });
    const textEl = document.getElementById('loss-rating-text');
    const labels = ['', '很差', '较差', '一般', '较好', '优秀'];
    if (textEl) textEl.textContent = labels[score] || '';

    if (_lossAnalysisHistory.length > 0) {
        _lossAnalysisHistory[_lossAnalysisHistory.length - 1].userRating = score;
    }
    if (_currentLossSessionId) {
        _updateLossRatingInKB(_currentLossSessionId, score);
    }
}

function _resetLossStars() {
    const stars = document.querySelectorAll('#loss-stars .loss-star');
    stars.forEach(s => { s.textContent = '☆'; s.classList.remove('active'); });
    const textEl = document.getElementById('loss-rating-text');
    if (textEl) textEl.textContent = '';
}

async function _updateLossRatingInKB(sessionId, score) {
    if (!_kbAvailable) return;
    try {
        const target = await KnowledgeStore.getSession(sessionId);
        if (target) {
            target.feedback = target.feedback || {};
            target.feedback.qualityScore = score;
            await KnowledgeStore.putSession(target);
        }
    } catch (e) { console.warn('[loss] Update loss rating in KB failed:', e.message); }
}

// ===== Caption Suggestions UI =====

function _renderCaptionSuggestions(suggestions) {
    const container = document.getElementById('loss-caption-suggestions');
    const list = document.getElementById('caption-suggest-list');
    if (!container || !list) return;

    if (!suggestions || suggestions.length === 0) {
        container.style.display = 'none';
        return;
    }

    container.style.display = 'block';
    list.innerHTML = '';

    const typeIcons = {
        regenerate: '🔄', batch_add: '➕', batch_remove: '➖',
        change_algorithm: '🔀', fix_trigger: '🏷️'
    };

    suggestions.forEach((s, i) => {
        const sourceTag = s.source === 'local' ? '<span class="suggest-source local">本地检测</span>' : '<span class="suggest-source ai">AI建议</span>';
        const item = document.createElement('div');
        item.className = 'caption-suggest-item';
        item.innerHTML = `
            <span class="suggest-icon">${typeIcons[s.type] || '📝'}</span>
            <span class="suggest-label">${escapeHtml(s.label)}</span>
            ${sourceTag}
            <button class="suggest-apply-btn" onclick="applyCaptionSuggestion(${i})">应用</button>
        `;
        list.appendChild(item);
    });
}

function _hideCaptionSuggestions() {
    const el = document.getElementById('loss-caption-suggestions');
    if (el) el.style.display = 'none';
}

// ===== Timeline =====

function _renderLossTimeline() {
    const container = document.getElementById('loss-timeline');
    const itemsEl = document.getElementById('loss-timeline-items');
    if (!container || !itemsEl) return;
    if (_lossAnalysisHistory.length < 2) { container.style.display = 'none'; return; }

    container.style.display = 'block';
    itemsEl.innerHTML = '';
    _lossAnalysisHistory.forEach((h, i) => {
        const item = document.createElement('div');
        item.className = 'timeline-item' + (i === _lossAnalysisHistory.length - 1 ? ' active' : '');
        const t = new Date(h.timestamp);
        const time = `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
        const rating = h.userRating ? `${'★'.repeat(h.userRating)}${'☆'.repeat(5 - h.userRating)}` : '';
        const changesHtml = h.suggestedParams && Object.keys(h.suggestedParams).length > 0
            ? `<div class="timeline-changes">${Object.entries(h.suggestedParams).map(([k, v]) => `<span class="timeline-tag">${escapeHtml(k)}: ${escapeHtml(String(v))}</span>`).join('')}</div>`
            : '';
        const captionTag = h.captionHealthScore != null
            ? `<span class="timeline-tag caption-tag">打标${h.captionHealthGrade || '?'}(${h.captionHealthScore})</span>`
            : '';
        item.innerHTML = `
            <div class="timeline-dot"></div>
            <div class="timeline-body">
                <div class="timeline-head">
                    <span class="timeline-round">第${i + 1}轮</span>
                    <span class="timeline-time">${escapeHtml(time)}</span>
                    ${rating ? `<span class="timeline-rating">${escapeHtml(rating)}</span>` : ''}
                </div>
                <div class="timeline-summary">${escapeHtml(h.summary.slice(0, 80))}...</div>
                ${changesHtml}${captionTag ? `<div class="timeline-changes">${captionTag}</div>` : ''}
            </div>`;
        item.onclick = () => {
            const bodyEl = document.getElementById('loss-result-body');
            const titleEl = document.getElementById('loss-result-title');
            if (bodyEl) bodyEl.textContent = h.fullText;
            if (titleEl) titleEl.textContent = `第${i + 1}轮诊断结果`;
            document.querySelectorAll('.timeline-item').forEach(el => el.classList.remove('active'));
            item.classList.add('active');
        };
        itemsEl.appendChild(item);
    });
}

// ===== Utility =====

function _dataURLtoFile(dataurl, filename) {
    if (!dataurl || !dataurl.includes(',')) {
        return new File([], filename, { type: 'image/png' });
    }
    const arr = dataurl.split(',');
    const mime = arr[0].match(/:(.*?);/)?.[1] || 'image/png';
    try {
        const bstr = atob(arr[1]);
        let n = bstr.length;
        const u8arr = new Uint8Array(n);
        while (n--) u8arr[n] = bstr.charCodeAt(n);
        return new File([u8arr], filename, { type: mime });
    } catch (_) {
        return new File([], filename, { type: mime });
    }
}

function _buildCurrentParamsSnapshot() {
    const get = (id) => {
        const el = document.getElementById(id);
        if (!el) return '';
        return el.type === 'checkbox' ? el.checked : el.value;
    };
    const getNum = (id) => {
        const v = get(id);
        const n = Number(v);
        return isNaN(n) ? v : n;
    };
    return {
        repeat: getNum('pro-repeat'), epoch: getNum('pro-epoch'), batch_size: getNum('pro-batch'),
        network_dim: getNum('pro-dim'), network_alpha: getNum('pro-alpha'),
        learning_rate: getNum('pro-lr'), unet_lr: getNum('pro-unet-lr'), te_lr: getNum('pro-te-lr'),
        optimizer: get('pro-optimizer'), scheduler: get('pro-scheduler'),
        warmup: getNum('pro-warmup'), resolution: `${get('pro-resolution-w')}x${get('pro-resolution-h')}`,
        precision: get('pro-precision'), sampler: get('pro-sampler')
    };
}

// ===== Prompt Building =====

function _buildLossAnalysisSystemPrompt(baseModel, trainingType, lossHistory) {
    return `你是 LoRA 训练 Loss 曲线诊断专家。你需要根据用户上传的 Loss 曲线图片，结合当前训练参数和打标数据，给出精准的诊断和优化建议。

【LoRA 训练 Loss 曲线判读知识】

1. 理想曲线特征：
   - 初期（前10-20%步数）快速下降
   - 中期平滑递减，曲线圆滑
   - 后期趋于平稳，在低值附近小幅波动
   - 最终 loss 在 0.06-0.12 之间（因底模而异）
   - 波动幅度逐步收窄

2. 六种问题模式及对策：

   【过拟合】loss 先降后升，或后期反弹
   → 降低 epoch/repeat、减小 network_dim、增大学习率衰减
   → 最终 loss < 0.04 也是过拟合信号

   【欠拟合】loss 几乎不动，或下降极慢，最终值 > 0.15
   → 增大 learning_rate、增加 epoch/repeat、增大 network_dim

   【震荡】loss 上下剧烈波动，无明确下降趋势
   → 降低 learning_rate（减半）、增加 warmup 比例到 10-15%
   → batch_size=1 时尤其容易震荡

   【发散】loss 突然飙升到很高的值不回落
   → 学习率降低到 1/5~1/10、添加 gradient_clip
   → 通常说明学习率严重过高

   【阶梯状/平台期】loss 阶段性停滞，长时间不动
   → 换用 cosine_with_restarts scheduler、重启次数设 2-3
   → 调整 warmup 比例

   【过早收敛】loss 很快平坦但最终值偏高（>0.15）
   → 增大 network_dim 提高表达能力、换 scheduler
   → 检查 alpha/dim 比值是否合理

3. 底模差异：
   - SD 1.5 (Z-image)：理想最终 loss 0.08-0.12
   - SD XL：理想最终 loss 0.07-0.11
   - Flux.1 (F.1)：理想最终 loss 0.05-0.10
   - F.1 kontext / 千问图像：steps模式，关注推荐步数处的值

4. 关键指标：
   - 最终 loss 值：0.06-0.12 健康，<0.04 可能过拟合，>0.2 欠拟合
   - 收敛位置：总步数 60-80% 处收敛为佳
   - 波动幅度：末期振幅应 < 初期的 1/3

【打标/提示词相关诊断知识】

Loss 异常不仅与训练参数有关，打标质量同样是关键因素：

1. 标注过于雷同（相似度>0.7）→ 过拟合到文本模式
   症状：loss极低(<0.04)、出图缺乏多样性
   方案：使用更详细的算法重新打标，增加差异化描述

2. 标注与图像不匹配 → 梯度矛盾致震荡/不收敛
   症状：loss反复震荡、无稳定下降趋势
   方案：重新生成标注确保准确性

3. 标注信息量不足（仅触发词/词数<15）→ 欠拟合/平台期
   症状：loss下降到某点后停滞
   方案：切换为Joy2/BLIP等算法增加描述

4. 标注过于冗长(>100词) → 学习效率低
   症状：loss下降慢、需更多步数
   方案：精简标注到30-75词

5. 缺少触发词 → 出图时触发词效果弱
   方案：确保所有标注以触发词开头

6. 含有画质词(masterpiece等) → 画质与触发词绑定
   方案：移除所有画质修饰词

7. 打标算法与底模不匹配
   - Z-image(SD1.5写实): BLIP最佳
   - SDXL动漫: Deepbooru最佳
   - F.1: Joy2最佳
   - 千问图像: 通义千问最佳

8. 角色训练中面部描述不一致 → 面部特征学习混乱
   方案：统一所有标注中的面部描述词

【诊断优先级】
先判断是参数问题、打标问题还是两者兼有：
- 如果用户提供了打标健康度预检报告且分数低 → 优先建议修复打标
- 如果打标正常但曲线异常 → 聚焦参数调整
- 两者都有问题时，分别给出建议

当前底模：${baseModel}
训练类型：${trainingType}
${lossHistory}

【输出要求】
请用以下结构输出分析：
1. 📊 曲线状态判断：一句话概括（如"轻微过拟合"、"健康收敛"等）
2. 📈 关键数值读取：从图中读取的起始loss、最终loss、最低点等
3. 🔍 问题诊断：详细分析存在的问题（区分参数问题和打标问题）
4. 🔧 参数调整建议：给出具体的参数修改建议，格式严格为"将 参数名 从 X 调整为 Y"
5. 📝 打标修改建议（如有问题才输出，没问题就跳过此项）：格式为以下之一或多种：
   - "【重新打标】建议使用 算法名 重新生成所有标注"
   - "【批量添加】在所有标注 首部/尾部 添加：具体内容"
   - "【批量移除】从所有标注中移除：具体内容"
   - "【更换算法】从当前算法切换为 目标算法"
   - "【修复触发词】确保所有标注以触发词开头"
   - "【精简标注】标注过长，建议控制在N词以内"
   - "【丰富标注】标注过于雷同/简短，建议使用更详细的算法重新标注"
6. 💡 额外建议

参数调整建议必须具体到数值，如"将 learning_rate 从 1e-4 调整为 5e-5"。
打标修改建议的标记格式（【重新打标】等）必须严格按上述格式，以便系统自动识别和执行。`;
}

function _buildLossAnalysisUserPrompt(currentParams, baseModel, trainingType, logText,
                                       captionHealthReport, alignmentAudit, captionHistoryCtx) {
    let prompt = `请诊断这张 Loss 曲线图片。

当前训练参数：
${JSON.stringify(currentParams, null, 2)}

底模：${baseModel}
训练类型：${trainingType}
${state.files ? `训练集大小：${state.files.length}张图片` : ''}`;

    if (captionHealthReport) {
        prompt += `\n\n${captionHealthReport.summaryText}`;
        prompt += `\n健康评分: ${captionHealthReport.score}/100（${captionHealthReport.grade}级），严重问题: ${captionHealthReport.criticalCount}，警告: ${captionHealthReport.warningCount}`;

        const simCheck = captionHealthReport.checks.find(c => c.name === 'similarity');
        if (simCheck) prompt += `\n标注相似度: ${simCheck.avgSimilarity ?? 'N/A'}（>0.7为高风险）`;
    }

    if (alignmentAudit) {
        prompt += `\n\n【图文配对审查结果（AI视觉审查）】`;
        prompt += `\n整体质量: ${alignmentAudit.overall_quality || 'unknown'}`;
        if (alignmentAudit.common_pattern && alignmentAudit.common_pattern !== 'none') {
            prompt += `\n共性问题: ${alignmentAudit.common_pattern}`;
        }
        if (alignmentAudit.pairs) {
            alignmentAudit.pairs.forEach(p => {
                prompt += `\n- 图${p.index}: 匹配度${p.match_score}%`;
                if (p.missing?.length) prompt += `, 遗漏: ${p.missing.join('、')}`;
                if (p.wrong?.length) prompt += `, 错误: ${p.wrong.join('、')}`;
            });
        }
    }

    if (captionHistoryCtx) {
        prompt += `\n\n${captionHistoryCtx}`;
    }

    const lastRecord = _lossAnalysisHistory.length > 0 ? _lossAnalysisHistory[_lossAnalysisHistory.length - 1] : null;
    if (lastRecord?.captionSuggestions?.length > 0) {
        prompt += `\n\n【上一轮诊断的打标建议】`;
        prompt += `\n上一轮建议: ${lastRecord.captionSuggestions.map(s => s.label).join('；')}`;
        prompt += `\n执行状态: ${lastRecord.captionFixApplied ? '已执行' : '未执行'}`;
        if (lastRecord.captionFixApplied) {
            prompt += '\n请评估本轮 loss 变化是否因打标修改而改善。';
        }
    }

    if (logText) {
        prompt += `\n\n【训练日志片段】\n${logText}`;
    }

    prompt += '\n\n请根据曲线形态、当前参数和打标数据，综合给出优化建议。如果问题出在打标上，请明确指出并给出修复方案（使用上述格式标记）。';
    return prompt;
}

// ===== Knowledge Base =====

async function _saveLossToKnowledge(record) {
    if (!_kbAvailable) return null;
    try {
        const sessionData = {
            timestamp: record.timestamp,
            type: 'loss_analysis',
            input: {
                baseModel: record.baseModel,
                trainingType: record.trainingType,
                imageCount: state.files?.length || 0,
                captionAlgorithm: state.captionAlgorithm
            },
            aiRecommendation: { params: record.params, suggestedParams: record.suggestedParams },
            lossAnalysis: {
                summary: record.summary,
                fullText: record.fullText,
                iterationIndex: _lossAnalysisHistory.length,
                logText: record.logText
            },
            captionDiagnosis: {
                healthScore: record.captionHealthScore,
                healthGrade: record.captionHealthGrade,
                alignmentAudit: record.alignmentAudit,
                captionSuggestions: record.captionSuggestions || [],
                captionFixApplied: record.captionFixApplied || false
            },
            feedback: { qualityScore: record.userRating, tags: [] },
            userAdjustments: { changedParams: {}, adjustmentCount: 0 }
        };
        return await KnowledgeStore.addSession(sessionData);
    } catch (_) {
        return null;
    }
}

function _updateLossHistoryCount() {
    const el = document.getElementById('loss-history-count');
    if (el && _lossAnalysisHistory.length > 0) {
        el.style.display = 'block';
        el.textContent = `📝 本次会话已累计 ${_lossAnalysisHistory.length} 次 Loss 诊断，AI 正在学习优化模式`;
    }
}

Object.assign(window, {
    _initLossPasteListener, handleLossUpload, handleLossDrop,
    analyzeLossCurve, clearLossUpload, applyLossSuggestedParams, rateLossResult,
    applyCaptionSuggestion, applyAllCaptionSuggestions, applyCaptionQuickFix
});

})();
