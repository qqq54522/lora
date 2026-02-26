// ============================================================
// llm-client.js - 前端统一 LLM 客户端
// 所有 LLM 请求通过本地后端代理，不直接接触外部 API
// ============================================================

const LLMClient = (() => {
    const BASE = '';

    async function readSSEStream(response, onChunk) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let fullText = '';
        let buffer = '';

        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';

            for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed || !trimmed.startsWith('data:')) continue;
                const payload = trimmed.slice(5).trim();
                if (payload === '[DONE]') continue;
                try {
                    const json = JSON.parse(payload);
                    const delta = json.choices?.[0]?.delta?.content;
                    if (delta) {
                        fullText += delta;
                        if (onChunk) onChunk(delta, fullText);
                    }
                } catch (e) { console.warn('[llm-client] SSE chunk parse error:', e.message); }
            }
        }

        if (buffer.trim()) {
            const trimmed = buffer.trim();
            if (trimmed.startsWith('data:')) {
                const payload = trimmed.slice(5).trim();
                if (payload !== '[DONE]') {
                    try {
                        const json = JSON.parse(payload);
                        const delta = json.choices?.[0]?.delta?.content;
                        if (delta) {
                            fullText += delta;
                            if (onChunk) onChunk(delta, fullText);
                        }
                    } catch (e) { console.warn('[llm-client] SSE tail parse error:', e.message); }
                }
            }
        }

        return fullText;
    }

    async function fetchWithRetry(url, options, maxRetries = 2) {
        for (let attempt = 0; attempt <= maxRetries; attempt++) {
            try {
                if (options.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
                const response = await fetch(url, options);
                if (response.ok) return response;
                if ([429, 500, 502, 503].includes(response.status) && attempt < maxRetries) {
                    await new Promise(r => setTimeout(r, Math.pow(2, attempt + 1) * 1000));
                    continue;
                }
                return response;
            } catch (error) {
                if (error.name === 'AbortError') throw error;
                if (attempt === maxRetries) throw error;
                await new Promise(r => setTimeout(r, Math.pow(2, attempt) * 1000));
            }
        }
    }

    // Unified chat call (text only)
    async function chat({ messages, temperature, maxTokens, stream, onChunk, signal }) {
        const startTime = Date.now();
        const response = await fetchWithRetry(`${BASE}/api/llm/chat`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({
                messages,
                temperature: temperature ?? 0.4,
                max_tokens: maxTokens ?? 2000,
                stream: stream !== false
            }),
            signal
        });

        if (!response.ok) {
            const err = await response.text().catch(() => '');
            throw new Error(`LLM 请求失败 (${response.status}): ${err}`);
        }

        const text = (stream !== false)
            ? await readSSEStream(response, onChunk)
            : (await response.json()).choices?.[0]?.message?.content || '';

        return {
            text,
            responseTimeMs: Date.now() - startTime,
            success: true
        };
    }

    // Vision chat call (with image)
    async function chatWithVision({ systemPrompt, imageBase64, userText, temperature, maxTokens, stream, onChunk, signal }) {
        // 先检查是否支持视觉
        const visionCheck = await checkVisionSupport();
        if (!visionCheck.supported) {
            throw new Error(visionCheck.reason);
        }

        const messages = [
            { role: 'system', content: systemPrompt },
            {
                role: 'user',
                content: [
                    { type: 'image_url', image_url: { url: imageBase64 } },
                    { type: 'text', text: userText }
                ]
            }
        ];

        const startTime = Date.now();
        const response = await fetchWithRetry(`${BASE}/api/llm/chat`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({
                messages,
                temperature: temperature ?? 0.3,
                max_tokens: maxTokens ?? 400,
                stream: stream !== false,
                _useVisionModel: true
            }),
            signal
        });

        if (!response.ok) {
            const err = await response.text().catch(() => '');
            throw new Error(`Vision 请求失败 (${response.status}): ${err}`);
        }

        const text = (stream !== false)
            ? await readSSEStream(response, onChunk)
            : (await response.json()).choices?.[0]?.message?.content || '';

        return {
            text,
            responseTimeMs: Date.now() - startTime,
            success: true
        };
    }

    // Vision chat with multiple images / mixed content blocks
    async function chatWithMultiImage({ systemPrompt, contentBlocks, temperature, maxTokens, stream, onChunk, signal }) {
        // 先检查是否支持视觉
        const visionCheck = await checkVisionSupport();
        if (!visionCheck.supported) {
            throw new Error(visionCheck.reason);
        }

        const userContent = [];
        for (const block of contentBlocks) {
            if (block.imageBase64) {
                userContent.push({ type: 'image_url', image_url: { url: block.imageBase64 } });
            }
            if (block.text) {
                userContent.push({ type: 'text', text: block.text });
            }
        }
        const messages = [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userContent }
        ];

        const startTime = Date.now();
        const response = await fetchWithRetry(`${BASE}/api/llm/chat`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({
                messages,
                temperature: temperature ?? 0.3,
                max_tokens: maxTokens ?? 800,
                stream: stream !== false,
                _useVisionModel: true
            }),
            signal
        });

        if (!response.ok) {
            const err = await response.text().catch(() => '');
            throw new Error(`MultiImage 请求失败 (${response.status}): ${err}`);
        }

        const text = (stream !== false)
            ? await readSSEStream(response, onChunk)
            : (await response.json()).choices?.[0]?.message?.content || '';

        return { text, responseTimeMs: Date.now() - startTime, success: true };
    }

    // Get provider config (safe, keys masked)
    async function getConfig() {
        const res = await fetch(`${BASE}/api/config`, {
            credentials: 'include'
        });
        return res.json();
    }

    // Get full config (with keys, for settings form)
    async function getFullConfig() {
        const res = await fetch(`${BASE}/api/config/full`, {
            credentials: 'include'
        });
        return res.json();
    }

    // Update provider config
    async function updateConfig(config) {
        const res = await fetch(`${BASE}/api/config`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify(config)
        });
        return res.json();
    }

    // Get capabilities
    async function getCapabilities() {
        const res = await fetch(`${BASE}/api/llm/capabilities`, {
            credentials: 'include'
        });
        return res.json();
    }

    // Check if vision is supported
    async function checkVisionSupport() {
        try {
            const caps = await getCapabilities();
            if (!caps.configured) {
                return { supported: false, reason: '请先配置 API' };
            }
            if (!caps.visionSupported) {
                return { supported: false, reason: '当前模型不支持图片分析，请在设置中配置视觉模型' };
            }
            return { supported: true };
        } catch (e) {
            return { supported: false, reason: '无法检查视觉支持: ' + e.message };
        }
    }

    // Health check
    async function healthCheck() {
        try {
            const res = await fetch(`${BASE}/api/health`);
            return res.ok;
        } catch {
            return false;
        }
    }

    return {
        chat,
        chatWithVision,
        chatWithMultiImage,
        readSSEStream,
        getConfig,
        getFullConfig,
        updateConfig,
        getCapabilities,
        checkVisionSupport,
        healthCheck
    };
})();
