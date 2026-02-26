// ===== Chat Module =====

(function() {

function setupChatInput() {
    const input = document.getElementById('chat-input');
    if (!input) {
        return;
    }
    input.addEventListener('input', () => {
        input.style.height = 'auto';
        input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
    });
}

function saveChatContext(payload, recommendation) {
    chatContext.trainingInfo = {
        type: payload.type,
        dataset_size: payload.dataset_size,
        purpose: payload.purpose,
        base_model: payload.base_model,
        base_params: payload.current_params,
        imageMeta: payload.imageMeta || null,
        imageContentAnalysis: payload.imageContentAnalysis || null,
        paramMode: payload.paramMode || 'standard',
        caption_algorithm: payload.caption_algorithm,
        caption_threshold: payload.caption_threshold
    };
    chatContext.recommendation = recommendation;
    chatContext.explanation = recommendation?.explanation || recommendation?.text || '';
    chatContext.rawAiText = aiProcess.rawText || '';
    chatContext.history = [];
}

function buildChatSystemPrompt() {
    let prompt = '你是哩布LoRA训练器的内置AI助手，精通各种底模的LoRA训练参数调优。';
    if (!chatContext.trainingInfo) {
        prompt += '用户尚未进行参数分析，请引导用户先上传图片并选择底模进行分析。';
        return prompt;
    }
    const info = chatContext.trainingInfo;
    const rec = chatContext.recommendation;
    prompt += `\n\n当前训练会话的完整上下文如下：\n`;
    prompt += `【训练基本信息】\n`;
    prompt += `- 训练类型：${info.type}\n`;
    prompt += `- 训练集大小：${info.dataset_size}张图片\n`;
    prompt += `- 训练目标：${info.purpose}\n`;
    prompt += `- 基础模型：${info.base_model}\n`;

    if (info.imageMeta) {
        const m = info.imageMeta;
        prompt += `\n【训练集图片特征】\n`;
        prompt += `- 平均分辨率：${m.avgWidth}x${m.avgHeight}\n`;
        prompt += `- 分辨率范围：${m.minResolution} ~ ${m.maxResolution}\n`;
        prompt += `- 平均宽高比：${m.avgAspectRatio}\n`;
        prompt += `- 平均文件大小：${m.avgFileSizeKB}KB\n`;
    }

    if (info.imageContentAnalysis) {
        prompt += `\n【训练集内容分析（AI视觉识别）】\n${info.imageContentAnalysis}\n`;
    }

    const knowledge = modelKnowledge[info.base_model];
    if (knowledge) {
        prompt += `\n【底模特性知识】\n${knowledge}\n`;
    }

    if (info.caption_algorithm) {
        const algoLabel = captionAlgorithmLabels[info.caption_algorithm] || info.caption_algorithm;
        prompt += `\n【打标配置】\n`;
        prompt += `- 打标算法：${algoLabel}\n`;
        prompt += `- 打标阈值：${info.caption_threshold}\n`;
    }

    if (info.paramMode === 'steps') {
        prompt += `\n【重要】该模型使用"直接步数(steps)"训练模式，不使用 repeat/epoch 体系。可调参数仅有：${getLockedParamsInfo().adjustable.join('、')}。\n`;
    }

    prompt += `\n【分析前的基础参数】\n${JSON.stringify(info.base_params, null, 2)}\n`;
    if (rec && rec.params) {
        prompt += `\n【AI推荐的最终参数】\n${JSON.stringify(rec.params, null, 2)}\n`;
    }
    if (chatContext.explanation) {
        prompt += `\n【AI给出的参数解释】\n${chatContext.explanation}\n`;
    }
    if (chatContext.recommendation?.process_summary) {
        prompt += `\n【AI分析总结】\n${chatContext.recommendation.process_summary}\n`;
    }
    if (chatContext.recommendation?.suggestion) {
        prompt += `\n【AI补充建议】\n${chatContext.recommendation.suggestion}\n`;
    }
    const lockInfo = getLockedParamsInfo();
    if (info.paramMode !== 'steps' && Object.keys(lockInfo.locked).length > 0) {
        prompt += `\n【底模固定参数（不可修改）】\n${JSON.stringify(lockInfo.locked, null, 2)}\n`;
        prompt += `【可调整参数】${lockInfo.adjustable.join('、')}\n`;
    }

    if (info.paramMode === 'steps') {
        prompt += `\n该模型直接使用 steps 控制训练量，推荐 1500-6000 步（根据数据集大小调整）。`;
    } else {
        prompt += `\n核心公式：总训练步数 = repeat × 图片数量 × epoch ÷ batch_size。推荐总步数 1500-5000 步。`;
    }

    prompt += `\n\n你的职责：
1. 基于以上完整上下文回答用户关于参数的任何疑问
2. ${info.paramMode === 'steps'
        ? '当用户问"为什么推荐这个步数"时，结合数据集大小和学习率来论证'
        : `当用户问"为什么repeat是6而不是7"这类问题时，用具体计算过程来论证（如"6×${info.dataset_size}×epoch=总步数"）`}
3. 如果用户想调整某个参数，先判断该参数是否是底模固定参数。如果是固定参数，明确告知用户该参数不可修改及原因；如果是可调整参数，给出调整建议及可能的影响
4. 回答要专业、具体，直接引用上下文中的数据和底模特性来论证
5. 如果用户问到图片分辨率相关问题，参考训练集图片特征数据来回答`;
    return prompt;
}

function toggleChat() {
    const chatBox = document.getElementById('chat-box');
    const toggleBtn = document.getElementById('chat-toggle');
    if (!chatBox || !toggleBtn) {
        return;
    }
    const isActive = chatBox.classList.contains('active');
    chatBox.classList.toggle('active', !isActive);
    toggleBtn.classList.toggle('hidden', !isActive);
}

function clearChat() {
    const messages = document.getElementById('chat-messages');
    if (!messages) {
        return;
    }
    messages.innerHTML = '';
    chatContext.history = [];
}

function handleChatKeydown(event) {
    if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        sendMessage();
    }
}

let _chatSending = false;

async function sendMessage() {
    if (_chatSending) return;
    const input = document.getElementById('chat-input');
    if (!input) {
        return;
    }
    const text = input.value.trim();
    if (!text) {
        return;
    }
    _chatSending = true;
    const sendBtn = document.getElementById('send-btn');
    if (sendBtn) sendBtn.disabled = true;
    input.value = '';
    input.style.height = 'auto';
    addMessage(text, 'user');
    const streamEl = addMessage('', 'bot', true);
    const contentEl = streamEl?.querySelector('.message-content');
    const messagesContainer = document.getElementById('chat-messages');
    try {
        const response = await sendChatMessage(text, (delta, full) => {
            if (contentEl) contentEl.textContent = full || '...';
            if (messagesContainer) messagesContainer.scrollTop = messagesContainer.scrollHeight;
        });
        if (streamEl) {
            streamEl.classList.remove('loading');
            if (contentEl) contentEl.textContent = response || '暂时无法获取回复，请检查API设置。';
        }
    } finally {
        _chatSending = false;
        if (sendBtn) sendBtn.disabled = false;
    }
}

function addMessage(text, role, loading = false) {
    const messages = document.getElementById('chat-messages');
    if (!messages) {
        return null;
    }
    const wrapper = document.createElement('div');
    wrapper.className = `message ${role}${loading ? ' loading' : ''}`;
    const content = document.createElement('div');
    content.className = 'message-content';
    content.textContent = text;
    wrapper.appendChild(content);
    messages.appendChild(wrapper);
    messages.scrollTop = messages.scrollHeight;
    return wrapper;
}

async function sendChatMessage(message, onChunk) {
    const ready = _serverAvailable || apiConfig.key;
    if (!ready) {
        showToast('请先配置 API 密钥');
        return null;
    }
    try {
        const systemPrompt = buildChatSystemPrompt();
        const messages = [{ role: 'system', content: systemPrompt }];
        const recentHistory = chatContext.history.slice(-10);
        recentHistory.forEach((entry) => {
            messages.push({ role: entry.role, content: entry.content });
        });
        messages.push({ role: 'user', content: message });

        const result = await LLMClient.chat({
            messages,
            temperature: 0.7,
            maxTokens: 1200,
            stream: true,
            onChunk
        });

        const reply = result.text;
        if (reply) {
            chatContext.history.push({ role: 'user', content: message });
            chatContext.history.push({ role: 'assistant', content: reply });
            if (chatContext.history.length > 20) {
                const first = chatContext.history.slice(0, 2);
                const recent = chatContext.history.slice(-18);
                chatContext.history = [...first, ...recent];
            }
            return reply;
        }
        showToast('AI聊天响应异常');
        return null;
    } catch (error) {
        showToast('AI聊天请求失败: ' + (error.message || '网络错误'));
        return null;
    }
}

Object.assign(window, {
    setupChatInput, saveChatContext, toggleChat, clearChat,
    handleChatKeydown, sendMessage
});

})();
