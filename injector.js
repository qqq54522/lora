// ============================================================
// injector.js - 上下文注入引擎
// 将历史经验、统计模式、风险预警注入到 Prompt 中
// ============================================================

const ContextInjector = (() => {

    const TOKEN_BUDGET = {
        recommendation: { history: 800, patterns: 400 },
        chat: { history: 600, patterns: 200 },
        caption: { history: 400, patterns: 200 }
    };

    async function buildHistoryContext(taskType, query) {
        const sections = [];

        try {
            const similar = await HistoryRetriever.findSimilarSessions(query);
            const normalSessions = [];
            const lossSessions = [];

            similar.forEach(item => {
                if (item.session.type === 'loss_analysis') {
                    lossSessions.push(item);
                } else {
                    normalSessions.push(item);
                }
            });

            if (normalSessions.length > 0) {
                const examples = normalSessions.map((item, i) => {
                    const s = item.session;
                    const adj = s.userAdjustments || {};
                    let text = `案例${i + 1}（相似度${(item.score * 100).toFixed(0)}%）：`;
                    text += `底模=${s.input?.baseModel || '?'}，类型=${s.input?.trainingType || '?'}，`;
                    text += `图片=${s.input?.imageCount || '?'}张`;
                    if (s.aiRecommendation?.params) {
                        text += `，AI推荐=${JSON.stringify(s.aiRecommendation.params)}`;
                    }
                    if (adj.adjustmentCount > 0 && adj.changedParams) {
                        const changes = {};
                        for (const [k, v] of Object.entries(adj.changedParams)) {
                            changes[k] = `${v.from}→${v.to}`;
                        }
                        text += `，用户调整=${JSON.stringify(changes)}`;
                    }
                    const score = s.feedback?.qualityScore || s.feedback?.autoScore;
                    if (score) text += `，评分=${score}/5`;
                    return text;
                });
                sections.push(`【历史参考案例】\n${examples.join('\n')}`);
            }

            if (lossSessions.length > 0) {
                const lossExamples = lossSessions.map((item, i) => {
                    const s = item.session;
                    const la = s.lossAnalysis || {};
                    let text = `Loss记录${i + 1}（相似度${(item.score * 100).toFixed(0)}%）：`;
                    text += `底模=${s.input?.baseModel || '?'}，`;
                    text += `当时参数=${JSON.stringify(s.aiRecommendation?.params || {})}`;
                    if (la.summary) text += `，诊断=${la.summary}`;
                    return text;
                });
                sections.push(`【历史 Loss 曲线诊断经验】\n${lossExamples.join('\n')}\n请参考这些 Loss 反馈来避免重复出现相同问题。`);
            }
        } catch (e) {
            console.warn('Failed to retrieve similar sessions:', e);
        }

        try {
            const patternKey = `model-param-stats:${query.baseModel}:${query.trainingType}`;
            const pattern = await KnowledgeStore.getPattern(patternKey);
            if (pattern && pattern.sampleCount >= 3) {
                const trends = pattern.data?.userAdjustmentTrend || {};
                const trendParts = Object.entries(trends)
                    .filter(([, v]) => Math.abs(v) > 0.01)
                    .map(([k, v]) => `${k}: 用户倾向${v > 0 ? '调高' : '调低'} ${Math.abs(v).toFixed(4)}`);
                if (trendParts.length > 0) {
                    sections.push(`【用户历史偏好趋势（${pattern.sampleCount}次训练统计）】\n${trendParts.join('，')}`);
                }

                const hq = pattern.data?.qualityCorrelation?.highQuality;
                if (hq && Object.keys(hq).length > 0) {
                    const rangeText = Object.entries(hq)
                        .map(([k, range]) => `${k}: ${range[0]}~${range[1]}`)
                        .join('，');
                    sections.push(`【高评分会话的参数范围】\n${rangeText}`);
                }
            }
        } catch (e) {
            console.warn('Failed to retrieve patterns:', e);
        }

        try {
            const anomalies = await detectAnomalies(query);
            if (anomalies.length > 0) {
                sections.push(`【风险提醒】\n${anomalies.join('\n')}`);
            }
        } catch (e) {
            console.warn('Failed to detect anomalies:', e);
        }

        return sections.join('\n\n');
    }

    async function buildCaptionContext(baseModel, algorithm) {
        try {
            const history = await HistoryRetriever.findCaptionHistory(baseModel, algorithm);
            if (!history || history.length === 0) return '';

            const sections = [];
            for (const h of history) {
                if (h.stats?.userEditCount > 0) {
                    const edits = h.stats.editPatterns || [];
                    const removed = edits.filter(e => e.type === 'removed').flatMap(e => e.tokens || []);
                    const added = edits.filter(e => e.type === 'added').flatMap(e => e.tokens || []);
                    let text = `历史标注（${h.algorithm}, ${h.baseModel}）：`;
                    if (removed.length) text += `用户常删除: ${removed.slice(0, 5).join(', ')}；`;
                    if (added.length) text += `用户常添加: ${added.slice(0, 5).join(', ')}`;
                    if (text.length > 30) sections.push(text);
                }
            }

            const captionPattern = await KnowledgeStore.getPattern('caption-edit-patterns');
            if (captionPattern?.data) {
                const removed = (captionPattern.data.commonlyRemoved || []).slice(0, 5);
                const added = (captionPattern.data.commonlyAdded || []).slice(0, 5);
                if (removed.length > 0 || added.length > 0) {
                    let text = '全局标注编辑统计：';
                    if (removed.length) text += `常被删除: ${removed.map(([t]) => t).join(', ')}；`;
                    if (added.length) text += `常被添加: ${added.map(([t]) => t).join(', ')}`;
                    sections.push(text);
                }
            }

            return sections.length > 0 ? `\n\n【标注历史经验】\n${sections.join('\n')}` : '';
        } catch (e) {
            console.warn('Failed to build caption context:', e);
            return '';
        }
    }

    async function detectAnomalies(query) {
        const warnings = [];

        try {
            const sessions = await KnowledgeStore.getAllSessions();
            const similar = sessions.filter(s =>
                s.input?.baseModel === query.baseModel &&
                Math.abs((s.input?.imageCount || 0) - (query.imageCount || 0)) < 3
            );

            const lowQuality = similar.filter(s => {
                const score = s.feedback?.qualityScore || s.feedback?.autoScore;
                return score && score <= 2;
            });

            if (lowQuality.length > 0) {
                const reasons = lowQuality.flatMap(s => s.feedback?.tags || []);
                if (reasons.length > 0) {
                    warnings.push(`相似配置曾出现问题：${[...new Set(reasons)].join('、')}，请注意规避`);
                }
            }
        } catch (e) { console.warn('[injector] Anomaly detection failed:', e.message); }

        if (query.imageCount < 5) {
            warnings.push('数据集极少(<5张)，过拟合风险高，建议增大正则化或减少训练步数');
        }
        if (query.imageCount > 100) {
            warnings.push('数据集较大(>100张)，建议增大batch_size或减少repeat以控制训练时间');
        }

        return warnings;
    }

    async function buildProviderContext() {
        try {
            const config = await LLMClient.getConfig();
            const active = config?.activeProvider;
            if (!active) return '';

            const stats = await HistoryRetriever.getProviderStats(active);
            if (!stats || stats.totalCalls < 5) return '';

            let text = `【当前Provider近7天统计】成功率=${(stats.successRate * 100).toFixed(0)}%，`;
            text += `平均响应=${Math.round(stats.avgResponseMs)}ms，`;
            text += `JSON解析成功率=${(stats.jsonParseRate * 100).toFixed(0)}%`;
            return text;
        } catch {
            return '';
        }
    }

    return {
        buildHistoryContext,
        buildCaptionContext,
        detectAnomalies,
        buildProviderContext
    };
})();
