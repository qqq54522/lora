// ===== Prompt Engineering & AI Recommendation Module =====

(function() {

const modelKnowledge = {
    'Z-image': `Z-image 是基于 SD1.5 架构的高质量写实模型。
- 原生训练分辨率 512x512，支持 bucket 训练到 768
- 必须使用 bf16 精度，调度器固定 cosine_with_restarts
- Unet学习率固定0.0001，文本编码器学习率固定0.00001
- 优化器仅支持 AdamW / Adam / SGD / RMSprop
- network_alpha固定32，clip_skip固定1，noise_offset固定0.0357
- 推荐 network_dim 范围 16-64，dim过大容易过拟合
- 适合写实人像、产品摄影等场景`,

    'F.1': `F.1 是基于 Flux.1 架构的新一代生成模型。
- 原生分辨率 1024x1024，架构与SD系列完全不同
- batch_size 固定为1，精度固定 bf16，采样器固定 Euler
- 优化器仅限 AdamW8bit、Lion、Prodigy（不支持普通AdamW）
- 不支持分层学习率、带权重token、打标标注等SD特有功能
- 推荐较低 epoch(3-8)，较高 repeat 以充分学习
- 支持更大 network_dim(32-128)，alpha建议与dim相同或一半
- 学习率建议 1e-4 到 2e-4
- 推荐优化器：AdamW8bit（通用稳定）、Lion（轻量高效）或 Prodigy（自适应学习率）`,

    'F.1 kontext': `F.1 kontext 是 Flux.1 的图像编辑/上下文理解变体。
- 【直接步数模式】不使用 repeat/epoch 体系，直接设置总训练步数(steps)
- 该模型仅有2个可调参数：steps 和 learning_rate
- 推荐训练步数：小数据集(<10张) 1500-2500步，中数据集(10-30张) 2500-4000步，大数据集(>30张) 3500-5000步
- 学习率建议 1e-4 到 5e-4，数据少时偏低端，数据多时偏高端
- 不要推荐 repeat、epoch、network_dim、optimizer、batch_size 等参数`,

    '千问图像': `千问图像是基于通义千问的图像生成模型。
- 【直接步数模式】不使用 repeat/epoch 体系，直接设置总训练步数(steps)
- 该模型仅有3个可调参数：steps、learning_rate、rank
- 推荐训练步数：小数据集(<10张) 1500-2500步，中数据集(10-30张) 2500-4000步，大数据集(>30张) 3500-6000步
- 学习率建议 1e-4 到 5e-4
- LoRA Rank 推荐 4~64，细节丰富场景用更大rank(32/64)，简单风格用小rank(4/8/16)
- 风格化模型建议偏高步数(3000-5000)
- 不要推荐 repeat、epoch、network_dim、optimizer、batch_size 等参数`,

    'SD XL': `SD XL 是 Stable Diffusion XL 1.0 模型。
- 原生训练分辨率 1024x1024
- 支持 fp16 和 bf16 精度
- noise_offset 固定 0.0357，clip_skip 固定 1
- 推荐 network_dim 32-128，alpha 建议 dim 的一半到相同
- 学习率建议 1e-4，配合 cosine 或 cosine_with_restarts 调度器
- 比 SD1.5 需要更多显存，batch_size 建议 1-2`
};

function buildRecommendationSystemPrompt(baseModelLabel, paramMode) {
    let prompt;

    if (paramMode === 'steps') {
        const isQianwen = state.selectedModel === 'qianwen';
        const paramList = isQianwen ? 'steps、learning_rate、rank' : 'steps、learning_rate';
        prompt = `你是哩布平台的LoRA训练参数专家。你的任务是根据用户的训练集信息和底模特性，推荐最优的训练参数。

【重要】当前底模 ${baseModelLabel} 使用"直接步数"训练模式，不使用 repeat/epoch 体系。
该模型仅有以下可调参数：${paramList}。你只需要推荐这些参数，不要推荐任何其他参数。

核心原则：
1. steps（训练步数）直接决定训练量。一般推荐范围：小数据集(<10张) 1000-2000步；中数据集(10-30张) 2000-4000步；大数据集(>30张) 3000-6000步。
2. learning_rate（学习率）要与步数和数据量匹配。数据少时偏保守(1e-4~2e-4)，数据多时可适当增大(2e-4~5e-4)。步数多时学习率可偏低，步数少时学习率应偏高。
3. ${isQianwen ? 'rank 决定 LoRA 的表达能力。推荐 4~64，细节丰富需要更大 rank（如32/64），简单风格可用较小 rank（如4/8/16）。' : '该模型不需要设置rank参数。'}
4. 所有推荐必须有明确的数学依据或经验依据，不可凭空给出。`;
    } else {
        prompt = `你是哩布平台的LoRA训练参数专家。你的任务是根据用户的训练集信息和底模特性，推荐最优的LoRA训练参数。

核心原则：
1. 总训练步数 = repeat × 图片数量 × epoch ÷ batch_size。推荐总步数控制在 1500-5000 步之间（小数据集偏低端，大数据集可偏高端）。
2. 图片数量少(<10张)时应增大repeat、适当减少epoch；图片多(>30张)时应减小repeat、可适当增加epoch。
3. network_dim决定LoRA表达能力，细节丰富的训练需要更大dim，但过大会导致过拟合和文件体积增大。
4. 学习率要与优化器、数据量匹配。数据少时偏保守，数据多时可适当增大。
5. 所有推荐必须有明确的数学依据或经验依据，不可凭空给出。
6. 【参数协同】推荐的可调参数必须与底模固定参数形成合理搭配：network_dim 应 >= network_alpha（alpha/dim比值在0.5-1之间）；固定学习率时总步数要与其匹配（lr=0.0001时推荐1500-3500步）；调度器类型影响最优总步数范围（cosine_with_restarts至少需要1500步）。`;
    }

    const knowledge = modelKnowledge[baseModelLabel];
    if (knowledge) {
        prompt += `\n\n【当前底模特性：${baseModelLabel}】\n${knowledge}`;
    }

    prompt += `\n\n【打标算法知识】
- BLIP：通用图像描述模型，生成自然语言描述，适合写实人物/产品场景，建议阈值0.3-0.5
- Deepbooru：基于Danbooru标签体系，生成tag标签，适合动漫/二次元/SDXL，建议阈值0.3-0.5
- Joy2：新一代多模态标注模型，描述质量高覆盖面广，适合各类风格
- Llava：大语言模型驱动的视觉标注，适合复杂场景和需要详细描述的训练
- 通义千问：阿里多模态模型，中文理解能力强，适合千问图像底模
- 仅触发词：不做内容标注，只使用触发词，适合风格训练或极小数据集，此时shuffle_caption和keep_tokens意义不大
- 无需标注：完全不使用文本标注
打标算法的选择会影响 keep_tokens、shuffle_caption 等参数的推荐。使用tag型标注(Deepbooru)时shuffle_caption更有意义；使用自然语言标注(BLIP/Joy2/Llava)时keep_tokens的作用更明显。`;

    prompt += `\n\n【视觉内容感知原则】
如果用户提供了训练集内容分析（AI视觉识别结果），你必须参考图片的实际内容来调整参数推荐：
- 写实人物摄影：较大 network_dim(32-64)、较多训练步数，精细细节需充分学习
- 动漫/插画：较小 dim(8-32)，风格特征相对容易学习
- 产品/物体：中等 dim(16-32)，较高 repeat 让每张图充分学习
- 风景/场景：复杂场景需较大 dim 和更多步数
- 一致性高：收敛快，减少 repeat/epoch 避免过拟合
- 差异大：增大 repeat 确保充分学习
- 姿态单一：降低步数避免过拟合到特定姿态
- 主体占比小：更大 dim + 更高分辨率
- 噪点多：降低学习率
- 光照不一致：增加步数适应不同条件
- 训练风险（如背景复杂被学习）：在 suggestion 中给出规避方案
你的 explanation 和 suggestion 中必须引用视觉分析结果来论证参数选择，不能泛泛而谈。`;

    if (paramMode === 'steps') {
        const isQianwen = state.selectedModel === 'qianwen';
        const paramsDesc = isQianwen
            ? '仅包含 steps(number)、learning_rate(number)、rank(number) 三个字段'
            : '仅包含 steps(number)、learning_rate(number) 两个字段';
        prompt += `\n\n输出格式要求：
- 直接输出一个JSON对象（不要用markdown代码块包裹）
- JSON必须包含5个字段：params、explanation、process_steps、process_summary、suggestion
- params：${paramsDesc}，不要包含任何其他参数
- explanation：string，详细的参数推荐理由，要引用具体数据和计算过程
- process_steps：string数组，至少4个分析步骤
- process_summary：string，包含核心结论、风险提示、优化建议的总结
- suggestion：string，针对当前底模和训练集特点的补充建议（2-4句话），要结合底模特性、训练集图片数量和分辨率等具体信息给出有针对性的建议，比如过拟合风险提醒、分辨率适配建议、训练技巧等，不要泛泛而谈`;
    } else {
        prompt += `\n\n输出格式要求：
- 直接输出一个JSON对象（不要用markdown代码块包裹）
- JSON必须包含5个字段：params、explanation、process_steps、process_summary、suggestion
- params：仅包含可调整参数的键值对对象，值直接是数值或字符串（不要嵌套对象）
- explanation：string，详细的参数推荐理由，要引用具体数据和计算过程
- process_steps：string数组，至少6个分析步骤
- process_summary：string，包含核心结论、风险提示、优化建议的总结
- suggestion：string，针对当前底模和训练集特点的补充建议（2-4句话），要结合底模特性、训练集图片数量和分辨率等具体信息给出有针对性的建议，比如过拟合风险提醒、分辨率适配建议、数据增强建议、训练技巧等，不要泛泛而谈`;
    }

    return prompt;
}

function buildSynergyGuidance(locked) {
    const rules = [];

    if (locked.network_alpha !== undefined) {
        rules.push(`- network_alpha 固定为 ${locked.network_alpha}，你推荐的 network_dim 必须 >= ${locked.network_alpha}（alpha/dim 比值应在 0.5~1 之间），推荐 dim 为 ${locked.network_alpha} 或 ${locked.network_alpha * 2}`);
    }

    if (locked.unet_lr !== undefined || locked.learning_rate !== undefined) {
        const lr = locked.unet_lr ?? locked.learning_rate;
        if (lr <= 0.00005) {
            rules.push(`- 学习率固定为 ${lr}（偏低），需要更多训练步数来补偿，推荐总步数 2500-5000`);
        } else if (lr >= 0.0002) {
            rules.push(`- 学习率固定为 ${lr}（偏高），总步数不宜过多以避免过拟合，推荐总步数 1200-2500`);
        } else {
            rules.push(`- 学习率固定为 ${lr}（适中），推荐总步数 1500-3500`);
        }
    }

    if (locked.lr_scheduler !== undefined) {
        if (locked.lr_scheduler.includes('restarts')) {
            rules.push(`- 调度器固定为 ${locked.lr_scheduler}，学习率会周期性重启，总步数至少 1500 步才能让调度器完成一个有效周期`);
        } else if (locked.lr_scheduler === 'cosine') {
            rules.push(`- 调度器固定为 cosine，学习率平滑衰减，总步数建议 1500-4000 以充分利用衰减曲线`);
        } else if (locked.lr_scheduler === 'constant') {
            rules.push(`- 调度器固定为 constant，学习率恒定不变，需要适当控制总步数防止后期过拟合`);
        }
    }

    if (locked.noise_offset !== undefined && locked.noise_offset > 0) {
        rules.push(`- noise_offset 固定为 ${locked.noise_offset}，已有噪声偏移辅助训练，不需要通过增大 epoch 来额外补偿对比度学习`);
    }

    if (locked.keep_tokens !== undefined && locked.keep_tokens > 0) {
        rules.push(`- keep_tokens 固定为 ${locked.keep_tokens}，前${locked.keep_tokens}个token（通常是触发词）不会被打乱，训练可以稳定学习触发词关联`);
    }

    if (locked.batch_size !== undefined) {
        rules.push(`- batch_size 固定为 ${locked.batch_size}，计算总步数时分母为 ${locked.batch_size}`);
    }

    if (locked.precision !== undefined) {
        rules.push(`- 精度固定为 ${locked.precision}，${locked.precision === 'bf16' ? '支持更稳定的大梯度训练' : '需注意显存占用'}`);
    }

    if (rules.length === 0) return '';

    return `\n\n【参数协同要求——你的推荐必须与以上固定参数配合】
${rules.join('\n')}
- 在 explanation 中，你必须说明推荐的可调参数是如何与这些固定参数协同配合的`;
}

function buildRecommendationUserPrompt(payload, lockInfo, imageMeta) {
    const hasLocked = Object.keys(lockInfo.locked).length > 0;
    const adjustableList = lockInfo.adjustable.map(p => `- ${p}`).join('\n');
    const isSteps = payload.paramMode === 'steps';

    let prompt = `请为以下训练场景推荐最优参数：

【训练基本信息】
- 训练类型：${payload.type}
- 训练目标：${payload.purpose}
- 基础模型：${payload.base_model}
- 训练集大小：${payload.dataset_size}张图片`;

    if (imageMeta) {
        prompt += `\n\n【训练集图片元数据】
- 采样分析了${imageMeta.sampleCount}张（共${imageMeta.totalCount}张）
- 平均分辨率：${imageMeta.avgWidth} x ${imageMeta.avgHeight}
- 分辨率范围：${imageMeta.minResolution} ~ ${imageMeta.maxResolution}
- 平均宽高比：${imageMeta.avgAspectRatio}
- 平均文件大小：${imageMeta.avgFileSizeKB}KB`;
        if (imageMeta.resolutionConsistency !== undefined) {
            const orientInfo = imageMeta.orientationBreakdown || {};
            prompt += `\n- 分辨率一致性系数：${imageMeta.resolutionConsistency}（越小越一致，>0.3表示差异大）`;
            prompt += `\n- 宽高比多样性：${imageMeta.aspectDiversity}（越小越统一）`;
            prompt += `\n- 主方向：${imageMeta.dominantOrientation}（横${orientInfo.landscape || 0}张/竖${orientInfo.portrait || 0}张/方${orientInfo.square || 0}张）`;
            prompt += `\n- 画质估算：${imageMeta.qualityEstimate}`;
            if (imageMeta.inferredStyle && imageMeta.inferredStyle !== 'unknown') {
                prompt += `\n- 文件名推断风格：${imageMeta.inferredStyle}`;
            }
        }
    }

    if (payload.imageContentAnalysis) {
        prompt += `\n\n【训练集内容分析（AI视觉识别）】
${payload.imageContentAnalysis}

请根据以上图片内容特征调整你的参数推荐：
- 写实摄影/高细节 → 需要更大 network_dim(32-64) 和更多训练步数
- 动漫插画/简单风格 → 可用较小 dim(8-24)，避免过拟合
- 背景复杂 → 需要更多步数和更大 dim，否则LoRA可能学习到背景特征
- 主题一致性高 → repeat 可降低，模型容易收敛
- 主题差异大 → repeat 需增大以充分学习每张图的特征
- 姿态多样性低 → 降低训练步数避免过拟合到单一姿态
- 主体画面占比小 → 考虑更大 dim 和更高分辨率来捕捉细节
- 噪点/压缩伪影多 → 降低学习率避免学习到噪点
- 光照不一致 → 增加训练步数以学习不同光照条件
- 如有训练风险提示，请在 suggestion 中给出规避建议`;
    }

    const algoLabel = captionAlgorithmLabels[payload.caption_algorithm] || payload.caption_algorithm;
    prompt += `\n\n【打标配置】
- 打标算法：${algoLabel}
- 打标阈值：${payload.caption_threshold}`;
    if (['trigger_only', 'none'].includes(payload.caption_algorithm)) {
        prompt += `\n（该打标模式不生成内容描述，shuffle_caption和keep_tokens参数影响较小）`;
    } else {
        prompt += `\n请根据所选打标算法特点，在suggestion中说明该算法对训练的影响，以及keep_tokens/shuffle_caption的推荐配置。`;
    }

    prompt += `\n\n【当前默认参数】\n${JSON.stringify(payload.current_params || {}, null, 2)}`;

    if (hasLocked && !isSteps) {
        prompt += `\n\n【固定参数（不可修改）】
以下参数已被底模锁定，你不能修改，也不要在 params 中包含它们：
${JSON.stringify(lockInfo.locked, null, 2)}`;

        prompt += buildSynergyGuidance(lockInfo.locked);
    }

    prompt += `\n\n【需要你推荐的可调整参数】
${adjustableList}`;

    if (isSteps) {
        prompt += `\n
【重要提醒】该模型使用直接步数(steps)训练模式，不使用repeat/epoch体系。
请直接推荐合适的 steps 值。在 explanation 中说明你如何根据 ${payload.dataset_size} 张图片确定最优步数。
params 中只允许包含以上列出的参数，不要包含任何其他参数（如repeat、epoch、network_dim、optimizer、batch_size等）。`;
    } else {
        prompt += `\n
请根据训练集大小(${payload.dataset_size}张)计算合理的总步数，反推repeat和epoch的最优组合。
在explanation中必须展示你的计算过程，例如："${payload.dataset_size}张图 × repeat × epoch ÷ batch_size = 总步数"。`;
    }

    return prompt;
}

function extractBalancedJSON(text) {
    const codeBlockMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (codeBlockMatch) {
        try {
            const parsed = JSON.parse(codeBlockMatch[1].trim());
            if (parsed && typeof parsed === 'object') return parsed;
        } catch (e) { console.warn('[prompts] JSON parse from code block failed:', e.message); }
    }

    const start = text.indexOf('{');
    if (start === -1) return null;
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < text.length; i++) {
        const ch = text[i];
        if (escaped) { escaped = false; continue; }
        if (ch === '\\') { escaped = true; continue; }
        if (ch === '"') { inString = !inString; continue; }
        if (inString) continue;
        if (ch === '{') depth++;
        else if (ch === '}') depth--;
        if (depth === 0) {
            try {
                return JSON.parse(text.slice(start, i + 1));
            } catch (_) {
                return null;
            }
        }
    }
    return null;
}

function validateRecommendation(obj) {
    if (!obj || typeof obj !== 'object') return null;
    if (!obj.params || typeof obj.params !== 'object') {
        if (obj.repeat !== undefined || obj.epoch !== undefined || obj.steps !== undefined) {
            return {
                params: obj,
                explanation: obj.explanation || '',
                process_steps: obj.process_steps || [],
                process_summary: obj.process_summary || '',
                suggestion: obj.suggestion || ''
            };
        }
        return null;
    }
    obj.explanation = typeof obj.explanation === 'string' ? obj.explanation : '';
    obj.process_steps = Array.isArray(obj.process_steps) ? obj.process_steps : [];
    obj.process_summary = typeof obj.process_summary === 'string' ? obj.process_summary : '';
    obj.suggestion = typeof obj.suggestion === 'string' ? obj.suggestion : '';
    return obj;
}

async function requestAiRecommendation(payload, signal) {
    const ready = _serverAvailable || apiConfig.key;
    if (!ready) {
        showToast('请先配置 API 密钥');
        return null;
    }

    const lockInfo = getLockedParamsInfo();
    const imageMeta = payload.imageMeta || null;
    let systemPrompt = buildRecommendationSystemPrompt(payload.base_model, payload.paramMode);
    const userPrompt = buildRecommendationUserPrompt(payload, lockInfo, imageMeta);

    if (_kbAvailable) {
        try {
            const historyCtx = await ContextInjector.buildHistoryContext('recommendation', {
                baseModel: payload.base_model,
                trainingType: payload.type,
                imageCount: payload.dataset_size,
                captionAlgorithm: state.captionAlgorithm,
                avgResolution: imageMeta ? (imageMeta.avgWidth * imageMeta.avgHeight) : 0
            });
            if (historyCtx) systemPrompt += '\n\n' + historyCtx;
        } catch (e) {
            console.warn('KB context injection failed:', e);
        }
    }

    if (_kbAvailable) {
        FeedbackCollector.startSession({
            baseModel: payload.base_model,
            trainingType: payload.type,
            imageCount: payload.dataset_size,
            imageMeta,
            captionAlgorithm: state.captionAlgorithm,
            captionThreshold: state.captionThreshold,
            lockedParams: lockInfo.locked
        });
    }

    const startTime = Date.now();
    const maxRetries = 2;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
        if (attempt > 0) {
            setAiRaw(`第${attempt}次尝试未获取有效JSON，正在重试(${attempt + 1}/${maxRetries + 1})...`);
        }
        try {
            const llmResult = await LLMClient.chat({
                messages: [
                    { role: 'system', content: systemPrompt },
                    { role: 'user', content: userPrompt }
                ],
                temperature: attempt === 0 ? 0.4 : 0.3,
                maxTokens: 2000,
                stream: true,
                onChunk: (delta, full) => setAiRaw(full),
                signal
            });

            const text = llmResult.text;
            if (!text) {
                if (attempt < maxRetries) continue;
                showToast('AI参数分析响应异常');
                setAiRaw('AI响应为空或格式异常');
                return null;
            }
            setAiRaw(text);

            const raw = extractBalancedJSON(text);
            const result = validateRecommendation(raw);
            if (result) {
                const responseTimeMs = Date.now() - startTime;
                FeedbackCollector.recordAIRecommendation(result, 'server-proxy', apiConfig.model, responseTimeMs);
                FeedbackCollector.recordProviderMetric({
                    provider: 'server-proxy',
                    taskType: 'recommendation',
                    responseTimeMs,
                    success: true,
                    jsonParseSuccess: true,
                    httpStatus: 200
                });
                return result;
            }
        } catch (error) {
            if (error.name === 'AbortError') throw error;
            if (attempt === maxRetries) {
                showToast('AI参数分析请求失败');
                setAiRaw(`请求异常: ${error.message || '网络错误'}`);
                FeedbackCollector.recordProviderMetric({
                    provider: 'server-proxy',
                    taskType: 'recommendation',
                    responseTimeMs: Date.now() - startTime,
                    success: false,
                    jsonParseSuccess: false
                });
                return null;
            }
        }
    }
    showToast('多次尝试均未获取有效参数');
    return null;
}

// ===== Caption Recommendation =====

function buildCaptionRecommendSystemPrompt() {
    const model = modelLabels[state.selectedModel] || state.selectedModel;
    const modelInfo = modelKnowledge[model] || '';

    return `你是一位专业的AI图像标注顾问，精通各种打标算法的特性和最佳应用场景。

【可选打标算法及其特性】

1. **BLIP (Bootstrapping Language-Image Pre-training)**
   - 类型：自然语言描述
   - 优势：生成流畅的英文句子描述，理解图像语义
   - 适用：写实人物、产品摄影、自然场景、SD1.5写实底模
   - 输出示例："a woman with long hair wearing a red dress standing in a garden"
   - 阈值影响：阈值越高，描述越简洁保守
   - 推荐阈值：0.30-0.50（写实），0.25-0.40（复杂场景）

2. **Deepbooru**
   - 类型：Danbooru标签体系
   - 优势：标签体系成熟，覆盖二次元风格完善，与SDXL动漫训练兼容性极佳
   - 适用：动漫插画、二次元角色、SDXL动漫训练
   - 输出示例："1girl, long_hair, red_dress, standing, garden, smile"
   - 阈值影响：阈值越低标签越多但可能不准确，越高越精确但可能遗漏
   - 推荐阈值：0.35-0.50（一般），0.25-0.40（复杂角色）

3. **Joy2 (多模态新一代模型)**
   - 类型：混合型（自然语言+结构化）
   - 优势：覆盖面广，支持多种风格，质量较高，是Flux系列的推荐选择
   - 适用：各类通用场景，Flux.1/F.1底模，不确定风格时的首选
   - 推荐阈值：0.30-0.45

4. **Llava (大语言模型视觉理解)**
   - 类型：详细自然语言描述
   - 优势：描述极其详细，理解复杂构图和场景关系
   - 适用：复杂场景、多人互动、需要上下文理解的图像、大数据集(>50张)
   - 缺点：处理速度较慢，描述可能过于冗长
   - 推荐阈值：0.30-0.50

5. **通义千问 (qianwen_vl)**
   - 类型：中文优化的多模态描述
   - 优势：中文理解能力强，与千问图像底模协同性最佳
   - 适用：千问图像底模训练（强烈推荐）、中文场景、国内风格内容
   - 推荐阈值：0.30-0.45

6. **仅触发词 (trigger_only)**
   - 类型：无内容标注
   - 优势：训练专注于视觉特征，不受文本干扰，适合纯风格学习
   - 适用：风格训练、极小数据集(<5张)、艺术家风格迁移、概念学习
   - 特点：此模式下shuffle_caption和keep_tokens无意义
   - 无阈值设置

7. **无需标注 (none)**
   - 类型：无标注
   - 适用：特殊实验场景，不推荐一般使用
   - 无阈值设置

【当前底模信息】
底模：${model}
${modelInfo}

【底模与打标算法匹配建议】
- Z-image (SD1.5写实): BLIP最佳，Joy2次选
- F.1 / Flux.1: Joy2最佳，Llava适合复杂场景
- F.1 kontext: Joy2或trigger_only（取决于训练目标）
- 千问图像: 通义千问(qianwen_vl)强烈推荐
- SD XL: Deepbooru（动漫）或Joy2（通用）

【决策原则】
1. 底模兼容性优先：不同底模对标注风格有明显偏好
2. 数据集特征匹配：根据图片风格、数量、分辨率选择
3. 训练目标导向：角色训练需要详细描述，风格训练可简化或仅用触发词
4. 平衡精度与覆盖：阈值需要权衡标签准确性和信息完整性
5. 数据集大小影响：小数据集(<10张)考虑trigger_only，大数据集可用详细标注

【输出格式】
直接输出JSON对象（不要markdown代码块）：
{
    "algorithm": "算法名称（BLIP/Deepbooru/Joy2/Llava/qianwen_vl/trigger_only/none之一）",
    "threshold": 0.35,
    "confidence": "high/medium/low",
    "reason": "推荐理由，2-3句话，具体引用图片特征和底模特性",
    "alternative": {
        "algorithm": "备选算法",
        "threshold": 0.40,
        "when": "何时考虑使用备选方案"
    },
    "warnings": ["可能的风险或注意事项，如有"]
}`;
}

function buildCaptionRecommendUserPrompt(imageMeta) {
    const model = modelLabels[state.selectedModel] || state.selectedModel;
    const trainingType = state.selectedType || 'character';
    const typeLabels = {
        character: '人物角色',
        style: '画风风格',
        product: '产品物体',
        concept: '概念特效',
        clothing: '服装面料'
    };

    let prompt = `请为以下训练任务推荐最合适的打标算法和阈值。

【训练任务】
- 底模：${model}
- 训练类型：${typeLabels[trainingType] || trainingType}
- 图片数量：${state.files.length} 张`;

    if (imageMeta) {
        prompt += `

【训练集图片特征分析】
- 采样数量：${imageMeta.sampleCount} 张（总计 ${imageMeta.totalCount} 张）
- 平均分辨率：${imageMeta.avgWidth} x ${imageMeta.avgHeight}
- 分辨率范围：${imageMeta.minResolution} ~ ${imageMeta.maxResolution}
- 平均宽高比：${imageMeta.avgAspectRatio}
- 平均文件大小：${imageMeta.avgFileSizeKB} KB`;

        if (imageMeta.resolutionConsistency !== undefined) {
            const consistencyDesc = imageMeta.resolutionConsistency < 0.3 ? '高一致性'
                : imageMeta.resolutionConsistency < 0.6 ? '中等一致性' : '低一致性（分辨率差异大）';
            prompt += `\n- 分辨率一致性：${consistencyDesc} (${imageMeta.resolutionConsistency})`;
        }
        if (imageMeta.dominantOrientation) {
            const orientationDesc = {
                landscape: '横向为主',
                portrait: '纵向为主',
                square: '方形为主',
                mixed: '混合方向'
            };
            prompt += `\n- 图片方向：${orientationDesc[imageMeta.dominantOrientation] || imageMeta.dominantOrientation}`;
            if (imageMeta.orientationBreakdown) {
                const ob = imageMeta.orientationBreakdown;
                prompt += ` (横:${ob.landscape} 竖:${ob.portrait} 方:${ob.square})`;
            }
        }
        if (imageMeta.qualityEstimate) {
            const qualityDesc = { high: '高质量（细节丰富）', medium: '中等质量', low: '低质量（可能压缩过度）' };
            prompt += `\n- 图片质量估计：${qualityDesc[imageMeta.qualityEstimate] || imageMeta.qualityEstimate}`;
        }
        if (imageMeta.inferredStyle && imageMeta.inferredStyle !== 'unknown') {
            const styleDesc = { anime: '二次元/动漫风格', photo: '写实/照片风格', product: '产品图' };
            prompt += `\n- 推断内容风格：${styleDesc[imageMeta.inferredStyle]}（基于文件名关键词）`;
        }
    } else {
        prompt += `\n\n【注意】无法获取图片详细元数据，请根据底模特性和训练类型给出通用建议。`;
    }

    const fileCount = state.files.length;
    if (fileCount < 5) {
        prompt += `\n\n【特殊场景】数据集非常小（仅${fileCount}张），需要特别考虑：
- 是否使用简化标注（如trigger_only）
- 避免过于详细的标注导致模型过拟合到文本描述`;
    } else if (fileCount > 100) {
        prompt += `\n\n【特殊场景】数据集较大（${fileCount}张），可以考虑：
- 使用更详细的标注来充分利用数据多样性
- 适当提高阈值以保证标注质量`;
    }

    prompt += `\n\n请根据以上信息，推荐最合适的打标算法和阈值，并给出理由。`;

    return prompt;
}

async function aiRecommendCaption() {
    const btn = document.getElementById('ai-caption-btn');
    if (!btn || btn.disabled) return;

    if (!state.selectedModel) {
        showToast('请先选择底模');
        return;
    }
    if (state.files.length === 0) {
        showToast('请先上传训练图片');
        return;
    }
    const apiReady = _serverAvailable || apiConfig.key;
    if (!apiReady) {
        showToast('请先配置 API 密钥');
        return;
    }

    btn.disabled = true;
    btn.classList.add('loading');
    const originalText = btn.innerHTML;
    btn.innerHTML = '<span class="ai-icon spinning">✨</span><span>分析中...</span>';

    const detailsEl = document.getElementById('caption-recommend-details');
    if (detailsEl) {
        detailsEl.innerHTML = '<div class="recommend-loading">正在分析训练集并生成推荐...</div>';
        detailsEl.style.display = 'block';
    }

    try {
        const imageMeta = await analyzeImageMetaEnhanced(state.files);
        const systemPrompt = buildCaptionRecommendSystemPrompt();
        const userPrompt = buildCaptionRecommendUserPrompt(imageMeta);

        const result = await requestCaptionRecommendation(systemPrompt, userPrompt);

        if (result && result.algorithm) {
            applyCaptionRecommendation(result);
            showToast('AI推荐已应用');
        } else {
            throw new Error('无法获取有效推荐');
        }
    } catch (error) {
        console.error('AI打标推荐失败:', error);
        showToast('AI推荐失败，请重试');
        if (detailsEl) {
            detailsEl.innerHTML = '<div class="recommend-error">推荐失败，请检查网络连接后重试</div>';
        }
    } finally {
        btn.disabled = false;
        btn.classList.remove('loading');
        btn.innerHTML = originalText;
    }
}

async function requestCaptionRecommendation(systemPrompt, userPrompt) {
    const maxRetries = 3;
    let lastError = null;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
        try {
            const result = await LLMClient.chat({
                messages: [
                    { role: 'system', content: systemPrompt },
                    { role: 'user', content: userPrompt }
                ],
                temperature: 0.3,
                maxTokens: 1000,
                stream: true
            });

            const content = result.text;
            const parsed = parseCaptionRecommendJSON(content);
            if (parsed && parsed.algorithm) {
                return parsed;
            }

            if (attempt < maxRetries) {
                console.warn(`JSON解析失败，重试 ${attempt}/${maxRetries}`);
                continue;
            }
        } catch (error) {
            lastError = error;
            if (attempt < maxRetries) {
                await new Promise(r => setTimeout(r, 1000 * attempt));
            }
        }
    }

    throw lastError || new Error('请求失败');
}

function parseCaptionRecommendJSON(content) {
    const obj = extractBalancedJSON(content);
    if (obj && obj.algorithm) {
        return {
            algorithm: obj.algorithm,
            threshold: typeof obj.threshold === 'number' ? obj.threshold : 0.35,
            confidence: obj.confidence || 'medium',
            reason: obj.reason || '',
            alternative: obj.alternative || null,
            warnings: Array.isArray(obj.warnings) ? obj.warnings : []
        };
    }
    return null;
}

function applyCaptionRecommendation(result) {
    const { algorithm, threshold, reason, alternative, warnings, confidence } = result;

    const validAlgorithms = ['BLIP', 'Deepbooru', 'Joy2', 'Llava', 'qianwen_vl', 'trigger_only', 'none'];
    if (!validAlgorithms.includes(algorithm)) {
        console.warn('无效的算法推荐:', algorithm);
        return;
    }

    state.captionAlgorithm = algorithm;
    state.captionThreshold = threshold ?? 0.30;

    document.querySelectorAll('.caption-algo-card').forEach(card => {
        card.classList.remove('active', 'ai-recommended');
    });
    const activeCard = document.querySelector(`.caption-algo-card[data-algo="${algorithm}"]`);
    if (activeCard) {
        activeCard.classList.add('active', 'ai-recommended');
        activeCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    const thresholdCard = document.getElementById('threshold-card');
    const rangeEl = document.getElementById('caption-threshold-range');
    const display = document.getElementById('threshold-display');

    if (['trigger_only', 'none'].includes(algorithm)) {
        if (thresholdCard) thresholdCard.style.display = 'none';
    } else {
        if (thresholdCard) thresholdCard.style.display = '';
        if (rangeEl) rangeEl.value = threshold;
        if (display) display.textContent = threshold.toFixed(2);
    }

    showCaptionRecommendDetails(result);
}

function showCaptionRecommendDetails(result) {
    const detailsEl = document.getElementById('caption-recommend-details');
    if (!detailsEl) return;

    const confidenceLabels = {
        high: '高置信度',
        medium: '中等置信度',
        low: '低置信度'
    };
    const confidenceClass = result.confidence || 'medium';

    let html = `
        <div class="recommend-header">
            <span class="recommend-icon">🤖</span>
            <span class="recommend-title">AI 推荐说明</span>
            <span class="confidence-badge ${escapeHtml(confidenceClass)}">${escapeHtml(confidenceLabels[confidenceClass] || '中等置信度')}</span>
        </div>
        <div class="recommend-reason">${escapeHtml(result.reason || '基于底模特性和训练集分析得出的推荐。')}</div>
    `;

    if (result.alternative && result.alternative.algorithm) {
        const algoLabels = captionAlgorithmLabels || {};
        const altAlgoLabel = algoLabels[result.alternative.algorithm] || result.alternative.algorithm;
        html += `
            <div class="recommend-alternative">
                <strong>备选方案：</strong>${escapeHtml(altAlgoLabel)}
                ${result.alternative.threshold ? `（阈值 ${escapeHtml(String(result.alternative.threshold))}）` : ''}
                ${result.alternative.when ? `- ${escapeHtml(result.alternative.when)}` : ''}
            </div>
        `;
    }

    if (result.warnings && result.warnings.length > 0) {
        html += `
            <div class="recommend-warnings">
                <strong>⚠️ 注意事项：</strong>
                <ul>${result.warnings.map(w => `<li>${escapeHtml(w)}</li>`).join('')}</ul>
            </div>
        `;
    }

    detailsEl.innerHTML = html;
    detailsEl.style.display = 'block';
}

// ===== Threshold-Only Recommendation =====

function buildThresholdOnlySystemPrompt(algorithm) {
    const model = modelLabels[state.selectedModel] || state.selectedModel;
    const modelInfo = modelKnowledge[model] || '';
    const algoLabel = (captionAlgorithmLabels || {})[algorithm] || algorithm;

    const algoDetails = {
        'BLIP': '自然语言描述型，阈值控制描述的详细程度。低阈值→更丰富细节但可能不准确；高阈值→简洁保守但遗漏细节。写实高细节图适合0.30-0.40，简单构图适合0.40-0.50。',
        'Deepbooru': 'Danbooru标签型，阈值控制标签数量。低阈值→更多标签（20-40个）但含噪声；高阈值→精确标签（10-20个）但可能遗漏。复杂角色（多配饰/多特征）适合0.25-0.35，简单角色适合0.40-0.50。',
        'Joy2': '混合型多模态标注，阈值影响标注覆盖面。通常0.30-0.45即可。图片风格多样时偏低，风格统一时偏高。',
        'Llava': '详细自然语言描述型，阈值控制描述粒度。复杂多人互动场景适合0.28-0.35以获取完整描述；简单场景0.35-0.45避免冗长。',
        'qianwen_vl': '中文优化的多模态描述，阈值特性与Joy2类似。0.30-0.45，千问底模训练时推荐偏中间值。'
    };

    return `你是LoRA训练打标阈值调优专家。用户已选定打标算法为【${algoLabel}】，请根据训练上下文推荐该算法的最佳阈值。

【算法 ${algoLabel} 的阈值特性】
${algoDetails[algorithm] || '通用打标算法，阈值控制标注的精确度与覆盖面的平衡。'}

【当前底模】${model}
${modelInfo ? modelInfo.split('\n').slice(0, 3).join('\n') : ''}

【阈值决策因素】
1. 图片数量：少量图片(<10张)需要更完整的标注→偏低阈值；大量图片(>30张)可要求更精确→偏高阈值
2. 训练类型：角色训练需要丰富细节(低阈值)；风格训练不需要过多细节(高阈值)
3. 图片复杂度：复杂场景/多特征→低阈值确保覆盖；简单场景→高阈值确保精确
4. 底模特性：不同底模对标注风格的敏感度不同

【输出格式】直接输出JSON（不要markdown代码块）：
{
    "threshold": 0.35,
    "reason": "2-3句话的推荐理由，要具体引用图片数量、底模特性和算法特点"
}`;
}

function buildThresholdOnlyUserPrompt(algorithm, imageMeta) {
    const model = modelLabels[state.selectedModel] || state.selectedModel;
    const trainingType = state.selectedType || 'character';
    const typeLabels = { character: '人物角色', style: '画风风格', product: '产品物体', concept: '概念特效', clothing: '服装面料' };
    const algoLabel = (captionAlgorithmLabels || {})[algorithm] || algorithm;
    const range = (algoThresholdRanges || {})[algorithm];

    let prompt = `已选算法：${algoLabel}
底模：${model}
训练类型：${typeLabels[trainingType] || trainingType}
图片数量：${state.files.length} 张`;

    if (range) {
        prompt += `\n该算法推荐阈值范围：${range.min} ~ ${range.max}`;
    }

    if (imageMeta) {
        prompt += `\n\n【图片元数据】`;
        prompt += `\n- 平均分辨率：${imageMeta.avgWidth} x ${imageMeta.avgHeight}`;
        prompt += `\n- 平均文件大小：${imageMeta.avgFileSizeKB}KB`;
        if (imageMeta.qualityEstimate) prompt += `\n- 画质：${imageMeta.qualityEstimate}`;
        if (imageMeta.inferredStyle && imageMeta.inferredStyle !== 'unknown') prompt += `\n- 推断风格：${imageMeta.inferredStyle}`;
    }

    prompt += `\n\n请推荐最佳阈值。`;
    return prompt;
}

async function aiRecommendThreshold() {
    const btn = document.getElementById('ai-threshold-btn');
    if (!btn || btn.disabled) return;

    const algo = state.captionAlgorithm;
    if (!algo || ['trigger_only', 'none'].includes(algo)) {
        showToast('当前算法无需设置阈值');
        return;
    }
    if (!state.selectedModel) {
        showToast('请先选择底模');
        return;
    }
    if (state.files.length === 0) {
        showToast('请先上传训练图片');
        return;
    }
    const apiReady = _serverAvailable || apiConfig.key;
    if (!apiReady) {
        showToast('请先配置 API 密钥');
        return;
    }

    btn.disabled = true;
    const originalHTML = btn.innerHTML;
    btn.innerHTML = '<span class="ai-icon spinning">✨</span><span>分析中...</span>';

    const detailsEl = document.getElementById('caption-recommend-details');
    if (detailsEl) {
        detailsEl.innerHTML = '<div class="recommend-loading">正在为当前算法推荐最佳阈值...</div>';
        detailsEl.style.display = 'block';
    }

    try {
        const imageMeta = await analyzeImageMetaEnhanced(state.files);
        const systemPrompt = buildThresholdOnlySystemPrompt(algo);
        const userPrompt = buildThresholdOnlyUserPrompt(algo, imageMeta);

        let result = null;
        for (let attempt = 1; attempt <= 3; attempt++) {
            try {
                const llmResult = await LLMClient.chat({
                    messages: [
                        { role: 'system', content: systemPrompt },
                        { role: 'user', content: userPrompt }
                    ],
                    temperature: 0.3,
                    maxTokens: 500,
                    stream: true
                });
                const parsed = extractBalancedJSON(llmResult.text);
                if (parsed && typeof parsed.threshold === 'number') {
                    result = parsed;
                    break;
                }
                if (attempt < 3) continue;
            } catch (error) {
                if (attempt === 3) throw error;
                await new Promise(r => setTimeout(r, 1000 * attempt));
            }
        }

        if (result && typeof result.threshold === 'number') {
            const range = algoThresholdRanges[algo];
            let threshold = result.threshold;
            if (range) {
                threshold = Math.max(range.min, Math.min(range.max, threshold));
            }
            threshold = Math.round(threshold * 100) / 100;

            state.captionThreshold = threshold;
            const rangeEl = document.getElementById('caption-threshold-range');
            const display = document.getElementById('threshold-display');
            if (rangeEl) rangeEl.value = threshold;
            if (display) display.textContent = threshold.toFixed(2);

            const algoLabel = (captionAlgorithmLabels || {})[algo] || algo;
            if (detailsEl) {
                detailsEl.innerHTML = `
                    <div class="recommend-header">
                        <span class="recommend-icon">🎯</span>
                        <span class="recommend-title">阈值精准推荐</span>
                        <span class="confidence-badge high">针对 ${escapeHtml(algoLabel)}</span>
                    </div>
                    <div class="recommend-reason">${escapeHtml(result.reason || '基于训练集特征和算法特性推荐的最佳阈值。')}</div>
                `;
                detailsEl.style.display = 'block';
            }
            showToast(`AI 推荐阈值 ${threshold.toFixed(2)} 已应用`);
        } else {
            throw new Error('未获取有效阈值');
        }
    } catch (error) {
        console.error('AI阈值推荐失败:', error);
        showToast('AI阈值推荐失败，请重试');
        if (detailsEl) {
            detailsEl.innerHTML = '<div class="recommend-error">阈值推荐失败，请检查网络连接后重试</div>';
        }
    } finally {
        btn.disabled = false;
        btn.innerHTML = originalHTML;
    }
}

Object.assign(window, {
    modelKnowledge, requestAiRecommendation, aiRecommendCaption,
    extractBalancedJSON, validateRecommendation,
    aiRecommendThreshold
});
})();
