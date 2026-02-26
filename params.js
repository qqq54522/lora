// ===== Parameter Management Module =====

(function() {

    function setToggle(id, checked) {
        const el = document.getElementById(id);
        if (el) el.checked = checked;
    }

    function getToggle(id) {
        const el = document.getElementById(id);
        return el ? el.checked : false;
    }

    function isFluxModel(model) {
        return model === 'f1' || model === 'f1-kontext';
    }

    function isFluxKontext(model) {
        return model === 'f1-kontext';
    }

    function isSDXLModel(model) {
        return model === 'sdxl';
    }

    function setPrecisionOptions(selectId, options) {
        const el = document.getElementById(selectId);
        if (!el) return;
        el.innerHTML = '';
        options.forEach((opt) => {
            const o = document.createElement('option');
            o.value = opt;
            o.textContent = opt;
            el.appendChild(o);
        });
    }

    function setSelectOptions(selectId, options) {
        const el = document.getElementById(selectId);
        if (!el) return;
        el.innerHTML = '';
        options.forEach((opt) => {
            const o = document.createElement('option');
            o.value = opt.value;
            o.textContent = opt.text;
            el.appendChild(o);
        });
    }

    function lockRow(controlId) {
        const el = document.getElementById(controlId);
        if (!el) return;
        const row = el.closest('.pro-row');
        if (!row) return;
        row.classList.add('locked');
        const label = row.querySelector('.pro-label-zh');
        if (label && !label.querySelector('.pro-lock-icon')) {
            const icon = document.createElement('span');
            icon.className = 'pro-lock-icon';
            icon.textContent = '🔒';
            label.appendChild(icon);
        }
        row.querySelectorAll('input, select, textarea, button').forEach(inp => {
            inp.setAttribute('disabled', 'disabled');
        });
    }

    function unlockAllRows() {
        document.querySelectorAll('.pro-row.locked').forEach((row) => {
            row.classList.remove('locked');
            const icon = row.querySelector('.pro-lock-icon');
            if (icon) icon.remove();
            row.querySelectorAll('input, select, textarea, button').forEach(inp => {
                inp.removeAttribute('disabled');
            });
        });
        resetPrecisionOptions('pro-precision');
        resetPrecisionOptions('pro-save-precision');
        setSelectOptions('pro-optimizer', [
            { value: 'AdamW', text: 'AdamW' },
            { value: 'AdamW8bit', text: 'AdamW8bit' },
            { value: 'Lion', text: 'Lion' },
            { value: 'Prodigy', text: 'Prodigy（仅支持设置总学习率，建议1.0）' }
        ]);
    }

    function resetPrecisionOptions(selectId) {
        const el = document.getElementById(selectId);
        if (!el) return;
        const currentVal = el.value;
        el.innerHTML = '';
        ['fp16', 'bf16', 'fp32'].forEach((opt) => {
            const o = document.createElement('option');
            o.value = opt;
            o.textContent = opt;
            el.appendChild(o);
        });
        el.value = currentVal;
    }

    function buildPreviewPrompt() {
        return '触发词, best quality, highres';
    }

    function getModelDefaults() {
        const model = state.selectedModel;
        if (isSDXLModel(model)) {
            return { resolution: 1024, precision: 'bf16', sampler: 'DPM++ 2M' };
        }
        if (isFluxModel(model)) {
            return { resolution: 1024, precision: 'bf16', sampler: 'Euler' };
        }
        return { resolution: 512, precision: 'fp16', sampler: 'DPM++ 2M' };
    }

    function fallbackCopy(text) {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
        showToast('参数已复制');
    }

    function applyFluxVisibility() {
        const hide = isFluxModel(state.selectedModel);
        toggleDisplay('row-layered-lr', !hide);
        toggleDisplay('row-weighted-token', !hide);
        toggleDisplay('row-caption-ext', !hide);
    }

    function applySDXLVisibility() {
        const sdxl = isSDXLModel(state.selectedModel);
        toggleDisplay('row-multires-iterations', !sdxl);
        toggleDisplay('row-multires-discount', !sdxl);
    }

    function applyKontextVisibility() {
        const kontext = isFluxKontext(state.selectedModel);
        const isQianwen = state.selectedModel === 'qianwen';
        const modeSwitch = document.getElementById('mode-switch');
        if (modeSwitch) {
            modeSwitch.style.display = kontext || isQianwen ? 'none' : 'flex';
        }
        toggleDisplay('qw-rank-item', !kontext);
        if (kontext || isQianwen) {
            state.mode = 'simple';
            toggleDisplay('params-simple', false);
            toggleDisplay('params-pro', false);
            toggleDisplay('params-qianwen', true);
        }
    }

    function applyFluxLocks() {
        setText('pro-batch', 1);
        lockRow('pro-batch');
        setSelectValue('pro-precision', 'bf16');
        lockRow('pro-precision');
        setSelectValue('pro-sampler', 'Euler');
        lockRow('pro-sampler');
        setSelectValue('pro-save-precision', 'bf16');
        lockRow('pro-save-precision');
        setSelectOptions('pro-optimizer', [
            { value: 'AdamW8bit', text: 'AdamW8bit' },
            { value: 'Lion', text: 'Lion' },
            { value: 'Prodigy', text: 'Prodigy（仅支持设置总学习率，建议1.0）' }
        ]);
        setSelectValue('pro-optimizer', 'AdamW8bit');
    }

    function applySDXLLocks() {
        setPrecisionOptions('pro-precision', ['fp16', 'bf16']);
        setPrecisionOptions('pro-save-precision', ['fp16', 'bf16']);
        setText('pro-noise-offset', 0.0357);
        lockRow('pro-noise-offset');
        setText('pro-clip-skip', 1);
        lockRow('pro-clip-skip');
    }

    function applyZImageLocks() {
        setPrecisionOptions('pro-precision', ['bf16', 'fp32']);
        setSelectValue('pro-precision', 'bf16');
        setPrecisionOptions('pro-save-precision', ['bf16', 'fp32']);
        setSelectValue('pro-save-precision', 'bf16');
        setText('pro-unet-lr', 0.0001);
        lockRow('pro-unet-lr');
        setText('pro-te-lr', 0.00001);
        lockRow('pro-te-lr');
        setText('pro-warmup', 0);
        lockRow('pro-warmup');
        setSelectValue('pro-scheduler', 'cosine_with_restarts');
        lockRow('pro-scheduler');
        setText('pro-restarts', 1);
        lockRow('pro-restarts');
        setToggle('pro-unet-only', false);
        lockRow('pro-unet-only');
        setToggle('pro-te-only', false);
        lockRow('pro-te-only');
        setText('pro-snr-gamma', 0);
        lockRow('pro-snr-gamma');
        setToggle('pro-layered-lr', false);
        lockRow('pro-layered-lr');
        setText('pro-alpha', 32);
        lockRow('pro-alpha');
        setToggle('pro-weighted-token', false);
        lockRow('pro-weighted-token');
        setText('pro-keep-tokens', 2);
        lockRow('pro-keep-tokens');
        setText('pro-noise-offset', 0.0357);
        lockRow('pro-noise-offset');
        setText('pro-multires-iterations', 0);
        lockRow('pro-multires-iterations');
        setText('pro-multires-discount', 0);
        lockRow('pro-multires-discount');
        setText('pro-clip-skip', 1);
        lockRow('pro-clip-skip');
        setSelectOptions('pro-optimizer', [
            { value: 'AdamW', text: 'AdamW' },
            { value: 'Adam', text: 'Adam' },
            { value: 'SGD', text: 'SGD' },
            { value: 'RMSprop', text: 'RMSprop' }
        ]);
        setSelectValue('pro-optimizer', 'AdamW');
    }

    // ===== Exported functions =====

    function applyParams(params) {
        setText('param-repeat', params.repeat?.value ?? '--');
        setText('param-epoch', params.epoch?.value ?? '--');
        setText('param-preview-prompt', buildPreviewPrompt());
        setText('pro-repeat', params.repeat?.value ?? 20);
        setText('pro-epoch', params.epoch?.value ?? 5);
        setText('pro-batch', params.batch_size?.value ?? 1);
        const res = params.resolution?.value ?? 1024;
        setText('pro-resolution-w', res);
        setText('pro-resolution-h', res);
        setText('pro-sample-seed', '1000000001');
        setSelectValue('pro-sampler', 'Euler a');
        setText('pro-sample-prompt', buildPreviewPrompt());
        setText('pro-save-every', '1');
        const precision = state.selectedModel === 'sdxl' ? 'bf16' : 'fp16';
        setSelectValue('pro-precision', precision);
        setSelectValue('pro-save-precision', precision);
        const lrValue = params.learning_rate?.value ?? 0.0001;
        const lrSelect = formatLearningRateOption(lrValue);
        setSelectValue('pro-lr', lrSelect);
        setText('pro-unet-lr', lrValue);
        setText('pro-te-lr', lrValue / 10);
        const warmupPct = Math.round((params.lr_warmup_ratio?.value ?? 0) * 100);
        setText('pro-warmup', warmupPct);
        setSelectValue('pro-scheduler', params.lr_scheduler?.value ?? 'cosine');
        setSelectValue('pro-optimizer', params.optimizer?.value ?? 'AdamW8bit');
        setText('pro-restarts', params.lr_scheduler?.value?.includes('restarts') ? '2' : '1');
        setToggle('pro-unet-only', false);
        setToggle('pro-te-only', false);
        setText('pro-snr-gamma', '0');
        setText('pro-dim', params.network_dim?.value ?? 32);
        setText('pro-alpha', params.network_alpha?.value ?? 32);
        setToggle('pro-layered-lr', false);
        setToggle('pro-caption-ext', false);
        setToggle('pro-weighted-token', false);
        setText('pro-keep-tokens', params.keep_tokens?.value ?? 0);
        setSelectValue('pro-max-tokens', '225');
        setText('pro-noise-offset', params.noise_offset?.value ?? 0.1);
        setText('pro-multires-iterations', '0');
        setText('pro-multires-discount', '0');
        setText('pro-seed', '-1');
        setText('pro-clip-skip', params.clip_skip?.value ?? 1);
        const isQianwen = state.selectedModel === 'qianwen';
        const isKontext = isFluxKontext(state.selectedModel);
        toggleDisplay('params-qianwen', isQianwen || isKontext);
        toggleDisplay('params-simple', !isQianwen && !isKontext);
        applyModelLocks();
    }

    function applyModelLocks() {
        unlockAllRows();
        updateCaptionLabel();
        applyFluxVisibility();
        applyKontextVisibility();
        applySDXLVisibility();
        if (state.selectedModel === 'z-image') applyZImageLocks();
        if (isFluxModel(state.selectedModel)) applyFluxLocks();
        if (isSDXLModel(state.selectedModel)) applySDXLLocks();
    }

    function updateCaptionLabel() {
        const label = document.getElementById('caption-label-zh');
        const enLabel = document.getElementById('caption-label-en');
        if (!label || !enLabel) return;
        const isShuffle = state.selectedModel === 'z-image' || isSDXLModel(state.selectedModel);
        label.textContent = isShuffle ? '打乱标注' : '打标标注';
        enLabel.textContent = isShuffle ? 'Shuffle caption' : 'Caption extension';
    }

    function applyAiRecommendation(data) {
        const params = data.params || data;
        if (!params || typeof params !== 'object') return;
        const lockInfo = getLockedParamsInfo();
        const locked = lockInfo.locked || {};
        function isLocked(key) { return locked[key] !== undefined; }
        function applyParam(key, fn) {
            if (isLocked(key)) return;
            if (params[key]?.value !== undefined || params[key] !== undefined) {
                fn(params[key]?.value ?? params[key]);
            }
        }
        applyParam('repeat', v => { setText('param-repeat', v); setText('pro-repeat', v); });
        applyParam('epoch', v => { setText('param-epoch', v); setText('pro-epoch', v); });
        applyParam('network_dim', v => setText('pro-dim', v));
        applyParam('network_alpha', v => setText('pro-alpha', v));
        applyParam('learning_rate', v => {
            const num = Number(v);
            if (!setSelectValue('pro-lr', formatLearningRateOption(num))) {
                console.warn(`AI recommended learning_rate "${v}" not available as option`);
            }
            setText('pro-unet-lr', num);
            setText('pro-te-lr', num / 10);
        });
        applyParam('optimizer', v => {
            if (!setSelectValue('pro-optimizer', v)) {
                console.warn(`AI recommended optimizer "${v}" not available, keeping current`);
            }
        });
        applyParam('batch_size', v => setText('pro-batch', v));
        applyParam('resolution', v => {
            const resStr = String(v);
            if (resStr.includes('x') || resStr.includes('*')) {
                const parts = resStr.split(/[x*×]/);
                setText('pro-resolution-w', parts[0]?.trim() || v);
                setText('pro-resolution-h', parts[1]?.trim() || parts[0]?.trim() || v);
            } else {
                setText('pro-resolution-w', v);
                setText('pro-resolution-h', v);
            }
        });
        if (!isLocked('sample_seed')) {
            if (params.sample_seed?.value !== undefined || params.sample_seed !== undefined) {
                setText('pro-sample-seed', params.sample_seed?.value ?? params.sample_seed);
            } else if (params.seed?.value !== undefined || params.seed !== undefined) {
                setText('pro-seed', params.seed?.value ?? params.seed);
            }
        }
        applyParam('sampler', v => {
            if (!setSelectValue('pro-sampler', v)) console.warn(`AI recommended sampler "${v}" not available`);
        });
        applyParam('sample_prompt', v => setText('pro-sample-prompt', v));
        applyParam('save_every', v => setText('pro-save-every', v));
        applyParam('precision', v => {
            if (!setSelectValue('pro-precision', v)) console.warn(`AI recommended precision "${v}" not available`);
            if (!setSelectValue('pro-save-precision', v)) console.warn(`AI recommended save_precision "${v}" not available`);
        });
        applyParam('save_precision', v => {
            if (!setSelectValue('pro-save-precision', v)) console.warn(`AI recommended save_precision "${v}" not available`);
        });
        applyParam('lr_scheduler', v => {
            if (!setSelectValue('pro-scheduler', v)) console.warn(`AI recommended scheduler "${v}" not available`);
            setText('pro-restarts', String(v).includes('restarts') ? '2' : '0');
        });
        applyParam('lr_warmup_ratio', v => {
            const num = parseFloat(v);
            setText('pro-warmup', !isNaN(num) && num <= 1 ? Math.round(num * 100) : v);
        });
        applyParam('keep_tokens', v => setText('pro-keep-tokens', v));
        applyParam('max_tokens', v => {
            if (!setSelectValue('pro-max-tokens', v)) console.warn(`AI recommended max_tokens "${v}" not available`);
        });
        applyParam('noise_offset', v => setText('pro-noise-offset', v));
        applyParam('clip_skip', v => setText('pro-clip-skip', v));
    }

    function buildSuggestion() {
        const typeKey = state.selectedType;
        const repeatTip = tipsMap.repeat?.[typeKey] || '';
        const epochTip = tipsMap.epoch?.[typeKey] || '';
        const lrTip = tipsMap.learning_rate?.[typeKey] || '';
        return [repeatTip, epochTip, lrTip].filter(Boolean).join(' ');
    }

    function applyStepsModeRecommendation(data) {
        const params = data.params || data;
        if (!params || typeof params !== 'object') return;
        if (params.steps !== undefined) {
            const val = params.steps?.value ?? params.steps;
            setText('qw-steps', val);
            syncRange('qw-steps-range', val);
        }
        if (params.learning_rate !== undefined) {
            const val = params.learning_rate?.value ?? params.learning_rate;
            setText('qw-lr', val);
            syncRange('qw-lr-range', val);
        }
        if (params.rank !== undefined) {
            const val = params.rank?.value ?? params.rank;
            setSelectValue('qw-rank', String(val));
        }
    }

    function buildStepsModeParams() {
        const kontext = isFluxKontext(state.selectedModel);
        const params = {
            steps: kontext ? 2000 : 2500,
            learning_rate: kontext ? 0.0002 : 0.0003
        };
        if (!kontext) params.rank = 16;
        return params;
    }

    function buildCurrentParams(baseParams) {
        const lrValue = baseParams.learning_rate?.value ?? 0.0001;
        const defaults = getModelDefaults();
        const baseRes = baseParams.resolution?.value ?? 512;
        const resolution = (isSDXLModel(state.selectedModel) || isFluxModel(state.selectedModel))
            ? Math.max(baseRes, 1024) : baseRes;
        return {
            repeat: baseParams.repeat?.value ?? '--',
            epoch: baseParams.epoch?.value ?? '--',
            batch_size: baseParams.batch_size?.value ?? '--',
            resolution,
            learning_rate: lrValue,
            optimizer: baseParams.optimizer?.value ?? '--',
            lr_scheduler: baseParams.lr_scheduler?.value ?? 'cosine',
            lr_warmup_ratio: baseParams.lr_warmup_ratio?.value ?? '--',
            network_dim: baseParams.network_dim?.value ?? '--',
            network_alpha: baseParams.network_alpha?.value ?? '--',
            keep_tokens: baseParams.keep_tokens?.value ?? '--',
            clip_skip: baseParams.clip_skip?.value ?? '--',
            noise_offset: baseParams.noise_offset?.value ?? '--',
            precision: defaults.precision,
            save_precision: defaults.precision,
            sampler: defaults.sampler,
            sample_seed: 42,
            sample_prompt: buildPreviewPrompt(),
            save_every: 2,
            max_tokens: 225,
            seed: -1
        };
    }

    function setAnalysisLoading() {
        const suggestionEl = document.getElementById('analysis-suggestion');
        if (suggestionEl) suggestionEl.textContent = 'AI分析中，请稍候...';
        setText('param-repeat', '--');
        setText('param-epoch', '--');
        setText('param-preview-prompt', '--');
        setText('pro-repeat', '');
        setText('pro-epoch', '');
        setText('pro-batch', '');
        setText('pro-resolution-w', '');
        setText('pro-resolution-h', '');
        setText('pro-sample-seed', '');
        setText('pro-sample-prompt', '');
        setText('pro-save-every', '');
        setSelectValue('pro-precision', 'fp16');
        setSelectValue('pro-save-precision', 'fp16');
        setSelectValue('pro-lr', '1e-4');
        setText('pro-unet-lr', '');
        setText('pro-te-lr', '');
        setText('pro-warmup', '');
        setSelectValue('pro-scheduler', 'cosine');
        setSelectValue('pro-optimizer', 'AdamW8bit');
        setText('pro-restarts', '');
        setToggle('pro-unet-only', false);
        setToggle('pro-te-only', false);
        setText('pro-snr-gamma', '');
        setText('pro-dim', '');
        setText('pro-alpha', '');
        setToggle('pro-layered-lr', false);
        setToggle('pro-caption-ext', false);
        setToggle('pro-weighted-token', false);
        setText('pro-keep-tokens', '');
        setSelectValue('pro-max-tokens', '225');
        setText('pro-noise-offset', '');
        setText('pro-multires-iterations', '');
        setText('pro-multires-discount', '');
        setText('pro-seed', '');
        setText('pro-clip-skip', '');
    }

    function isStepsMode() {
        return isFluxKontext(state.selectedModel) || state.selectedModel === 'qianwen';
    }

    function getLockedParamsInfo() {
        if (isFluxKontext(state.selectedModel)) {
            return { locked: {}, adjustable: ['steps', 'learning_rate'], paramMode: 'steps' };
        }
        if (state.selectedModel === 'qianwen') {
            return { locked: {}, adjustable: ['steps', 'learning_rate', 'rank'], paramMode: 'steps' };
        }
        if (state.selectedModel === 'z-image') {
            return {
                locked: {
                    unet_lr: 0.0001, text_encoder_lr: 0.00001, lr_warmup_ratio: 0,
                    lr_scheduler: 'cosine_with_restarts', lr_scheduler_num_cycles: 1,
                    train_unet_only: false, train_te_only: false, min_snr_gamma: 0,
                    layered_lr: false, network_alpha: 32, weighted_token: false,
                    keep_tokens: 2, noise_offset: 0.0357, multires_noise_iterations: 0,
                    multires_noise_discount: 0, clip_skip: 1, precision: 'bf16',
                    optimizer_options: '仅限AdamW、Adam、SGD、RMSprop四个选项'
                },
                adjustable: ['repeat', 'epoch', 'network_dim', 'learning_rate', 'optimizer(仅AdamW/Adam/SGD/RMSprop)', 'batch_size']
            };
        }
        if (isFluxModel(state.selectedModel)) {
            return {
                locked: {
                    layered_lr: false, weighted_token: false, caption_extension: false,
                    batch_size: 1, precision: 'bf16', sampler: 'Euler', save_precision: 'bf16',
                    optimizer_options: '仅限AdamW8bit、Lion、Prodigy三个选项'
                },
                adjustable: ['repeat', 'epoch', 'network_dim', 'network_alpha', 'learning_rate', 'optimizer(仅AdamW8bit/Lion/Prodigy)']
            };
        }
        if (isSDXLModel(state.selectedModel)) {
            return {
                locked: { noise_offset: 0.0357, clip_skip: 1 },
                adjustable: ['repeat', 'epoch', 'network_dim', 'network_alpha', 'learning_rate', 'optimizer', 'batch_size']
            };
        }
        return { locked: {}, adjustable: ['repeat', 'epoch', 'network_dim', 'network_alpha', 'learning_rate', 'optimizer', 'batch_size'] };
    }

    function switchMode(mode) {
        if (isFluxKontext(state.selectedModel) || state.selectedModel === 'qianwen') {
            state.mode = 'simple';
            const modeSwitch = document.getElementById('mode-switch');
            if (modeSwitch) modeSwitch.style.display = 'none';
            toggleDisplay('params-simple', false);
            toggleDisplay('params-pro', false);
            toggleDisplay('params-qianwen', true);
            return;
        }
        state.mode = mode;
        const simpleBtn = document.getElementById('mode-simple');
        const proBtn = document.getElementById('mode-pro');
        const simpleContainer = document.getElementById('params-simple');
        const proContainer = document.getElementById('params-pro');
        if (simpleBtn && proBtn) {
            simpleBtn.classList.toggle('active', mode === 'simple');
            proBtn.classList.toggle('active', mode === 'pro');
        }
        if (simpleContainer && proContainer) {
            simpleContainer.style.display = mode === 'simple' ? 'block' : 'none';
            proContainer.style.display = mode === 'pro' ? 'block' : 'none';
        }
    }

    function updateParam(key, value) {
        state.params[key] = value;
    }

    function updateLearningRate(value) {
        const num = parseFloat(value.replace('e', 'E'));
        if (!Number.isNaN(num)) {
            setText('pro-unet-lr', num);
            setText('pro-te-lr', num / 10);
        }
    }

    function updateScheduler(value) {
        setText('pro-restarts', value.includes('restarts') ? '2' : '0');
    }

    function copyAnalysisParams() {
        const lines = [];
        lines.push(`图片数量: ${state.files.length}`);
        lines.push(`底模: ${modelLabels[state.selectedModel] || '--'}`);
        lines.push(`Repeat: ${getText('pro-repeat')}`);
        lines.push(`Epoch: ${getText('pro-epoch')}`);
        lines.push(`Network Dim: ${getText('pro-dim')}`);
        lines.push(`Network Alpha: ${getText('pro-alpha')}`);
        lines.push(`Learning Rate: ${getSelectValue('pro-lr')}`);
        lines.push(`Optimizer: ${getText('pro-optimizer')}`);
        lines.push(`Batch Size: ${getText('pro-batch')}`);
        lines.push(`Resolution: ${getText('pro-resolution-w')}x${getText('pro-resolution-h')}`);
        lines.push(`Precision: ${getSelectValue('pro-precision')}`);
        lines.push(`Lr Scheduler: ${getSelectValue('pro-scheduler')}`);
        lines.push(`Noise Offset: ${getText('pro-noise-offset')}`);
        lines.push(`Clip Skip: ${getText('pro-clip-skip')}`);
        const text = lines.join('\n');
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(() => showToast('参数已复制')).catch(() => fallbackCopy(text));
        } else {
            fallbackCopy(text);
        }
    }

    Object.assign(window, {
        applyParams, applyModelLocks, updateCaptionLabel,
        applyAiRecommendation, applyStepsModeRecommendation,
        buildSuggestion, buildStepsModeParams, buildCurrentParams,
        setAnalysisLoading, isStepsMode, getLockedParamsInfo,
        switchMode, updateParam, updateLearningRate, updateScheduler,
        copyAnalysisParams
    });

})();
