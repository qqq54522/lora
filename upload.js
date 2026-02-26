// ===== Upload & Preview Module =====

(function() {
    let _earlyPreviewResult = null;
    let _earlyPreviewRunning = false;

    function setupUpload() {
        const fileInput = document.getElementById('file-input');
        const folderInput = document.getElementById('folder-input');
        const uploadArea = document.getElementById('upload-area');

        if (fileInput) {
            fileInput.addEventListener('change', (event) => {
                handleFiles(event.target.files);
                event.target.value = '';
            });
        }

        if (folderInput) {
            folderInput.addEventListener('change', (event) => {
                handleFiles(event.target.files);
                event.target.value = '';
            });
        }

        if (uploadArea) {
            uploadArea.addEventListener('dragover', (event) => {
                event.preventDefault();
                uploadArea.classList.add('dragover');
            });

            uploadArea.addEventListener('dragleave', () => {
                uploadArea.classList.remove('dragover');
            });

            uploadArea.addEventListener('drop', (event) => {
                event.preventDefault();
                uploadArea.classList.remove('dragover');
                handleFiles(event.dataTransfer.files);
            });
        }
    }

    function handleFiles(fileList) {
        const files = Array.from(fileList).filter((file) => file.type.startsWith('image/'));
        if (files.length === 0) {
            showToast('未检测到图片文件');
            return;
        }
        const existingKeys = new Set(state.files.map(f => `${f.name}:${f.size}:${f.lastModified}`));
        const unique = files.filter(f => !existingKeys.has(`${f.name}:${f.size}:${f.lastModified}`));
        const dupCount = files.length - unique.length;
        if (unique.length === 0) {
            showToast(`${dupCount} 张重复图片已忽略`);
            return;
        }
        state.files = state.files.concat(unique);
        state.totalSize = state.files.reduce((sum, file) => sum + file.size, 0);
        if (dupCount > 0) {
            showToast(`已添加 ${unique.length} 张，忽略 ${dupCount} 张重复`);
        }
        updatePreview();
    }

    function updatePreview() {
        const section = document.getElementById('preview-section');
        const grid = document.getElementById('preview-grid');
        const countEl = document.getElementById('preview-count');
        const sizeEl = document.getElementById('preview-size');

        if (!section || !grid || !countEl || !sizeEl) {
            return;
        }

        clearPreviewUrls();
        grid.innerHTML = '';

        if (state.files.length === 0) {
            section.style.display = 'none';
            countEl.textContent = '已选择 0 张图片';
            sizeEl.textContent = '';
            return;
        }

        section.style.display = 'block';
        countEl.textContent = `已选择 ${state.files.length} 张图片`;
        sizeEl.textContent = formatBytes(state.totalSize);

        state.files.forEach((file, index) => {
            const item = document.createElement('div');
            item.className = 'preview-item';
            const img = document.createElement('img');
            const url = URL.createObjectURL(file);
            state.previewUrls.push(url);
            img.src = url;
            const removeBtn = document.createElement('button');
            removeBtn.className = 'remove-btn';
            removeBtn.textContent = '×';
            removeBtn.addEventListener('click', () => removeImage(index));
            const name = document.createElement('div');
            name.className = 'file-name';
            name.textContent = file.name;
            item.appendChild(img);
            item.appendChild(removeBtn);
            item.appendChild(name);
            grid.appendChild(item);
        });
    }

    function clearPreviewUrls() {
        state.previewUrls.forEach((url) => URL.revokeObjectURL(url));
        state.previewUrls = [];
    }

    function removeImage(index) {
        state.files.splice(index, 1);
        state.totalSize = state.files.reduce((sum, file) => sum + file.size, 0);
        updatePreview();
    }

    function clearImages() {
        state.files = [];
        state.totalSize = 0;
        clearPreviewUrls();
        updatePreview();
    }

    function selectModel(card) {
        const cards = document.querySelectorAll('.model-card');
        cards.forEach((item) => item.classList.remove('active'));
        card.classList.add('active');
        const model = card.dataset.model;
        state.selectedModel = model;
        const label = document.getElementById('selected-model-text');
        if (label) {
            label.textContent = modelLabels[model] || card.textContent.trim();
        }
        updateCaptionLabel();
        _earlyPreviewResult = null;
        const hintEl = document.getElementById('ai-preview-hint');
        if (hintEl) { hintEl.style.display = 'none'; hintEl.classList.remove('done'); }
    }

    async function _startEarlyImagePreview() {
        if (_earlyPreviewRunning || !state.files || state.files.length === 0) return;
        const apiReady = _serverAvailable || apiConfig.key;
        if (!apiReady) return;

        const hintEl = document.getElementById('ai-preview-hint');
        const textEl = document.getElementById('ai-preview-text');
        if (!hintEl || !textEl) return;

        hintEl.style.display = 'flex';
        hintEl.classList.remove('done');
        textEl.textContent = 'AI 正在识别训练集内容...';

        _earlyPreviewRunning = true;
        try {
            const sample = state.files.slice(0, 1);
            if (!sample[0]) { hintEl.style.display = 'none'; return; }
            const base64 = await fileToBase64Compressed(sample[0], 256, 0.5);
            if (!base64) { hintEl.style.display = 'none'; return; }

            const result = await LLMClient.chatWithVision({
                systemPrompt: '你是训练集图片快速识别专家。用一句简短的中文描述图片的主体类型和画风风格（如"写实人物摄影"、"动漫角色插画"等），不超过20个字。',
                imageBase64: base64,
                userText: '快速识别这张训练集图片',
                temperature: 0.1,
                maxTokens: 60,
                stream: false
            });

            if (result?.text) {
                const desc = result.text.replace(/["""]/g, '').trim().slice(0, 50);
                _earlyPreviewResult = desc;
                textEl.textContent = `AI 识别：${desc}`;
                hintEl.classList.add('done');
            } else {
                hintEl.style.display = 'none';
            }
        } catch (_) {
            hintEl.style.display = 'none';
        } finally {
            _earlyPreviewRunning = false;
        }
    }

    window.setupUpload = setupUpload;
    window.clearImages = clearImages;
    window.selectModel = selectModel;
    window._startEarlyImagePreview = _startEarlyImagePreview;
})();
