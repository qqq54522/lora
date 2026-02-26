// ============================================================
// distiller.js - 模式提炼引擎 + 自动清理
// 从历史数据中提取统计规律，维护用户画像
// ============================================================

const PatternDistiller = (() => {

    const MAX_SESSIONS = 200;
    const MAX_METRICS = 1000;
    const MAX_CAPTION_HISTORY = 100;

    async function distillAll() {
        try {
            const sessions = await KnowledgeStore.getAllSessions();
            await distillModelParamPatterns(sessions);
            await distillUserProfile(sessions);
            await distillProviderReliability();
            await distillCaptionPatterns();
            await distillCaptionLossCorrelation();
            await autoCleanup();
        } catch (e) {
            console.warn('Distillation error:', e);
        }
    }

    async function distillModelParamPatterns(sessions) {
        if (!sessions) sessions = await KnowledgeStore.getAllSessions();
        if (sessions.length < 3) return;

        const groups = {};
        for (const s of sessions) {
            const key = `${s.input?.baseModel || 'unknown'}:${s.input?.trainingType || 'unknown'}`;
            if (!groups[key]) groups[key] = [];
            groups[key].push(s);
        }

        for (const [key, group] of Object.entries(groups)) {
            if (group.length < 3) continue;

            const [baseModel, trainingType] = key.split(':');
            const paramNames = new Set();
            group.forEach(s => {
                if (s.aiRecommendation?.params) {
                    Object.keys(s.aiRecommendation.params).forEach(k => paramNames.add(k));
                }
            });

            const paramAverages = {};
            const userAdjustmentTrend = {};

            for (const param of paramNames) {
                const aiValues = group
                    .map(s => s.aiRecommendation?.params?.[param])
                    .filter(v => typeof v === 'number');

                if (aiValues.length >= 2) {
                    const mean = aiValues.reduce((a, b) => a + b, 0) / aiValues.length;
                    const sorted = [...aiValues].sort((a, b) => a - b);
                    const median = sorted[Math.floor(sorted.length / 2)];
                    const variance = aiValues.reduce((s, v) => s + (v - mean) ** 2, 0) / aiValues.length;
                    paramAverages[param] = {
                        mean: Math.round(mean * 10000) / 10000,
                        median,
                        stdDev: Math.round(Math.sqrt(variance) * 10000) / 10000
                    };
                }

                const adjustments = group
                    .map(s => s.userAdjustments?.changedParams?.[param])
                    .filter(Boolean)
                    .map(c => {
                        const from = typeof c.from === 'number' ? c.from : parseFloat(c.from);
                        const to = typeof c.to === 'number' ? c.to : parseFloat(c.to);
                        return isNaN(from) || isNaN(to) ? 0 : to - from;
                    })
                    .filter(v => v !== 0);

                if (adjustments.length >= 2) {
                    userAdjustmentTrend[param] =
                        Math.round((adjustments.reduce((a, b) => a + b, 0) / adjustments.length) * 10000) / 10000;
                }
            }

            const highQualitySessions = group.filter(s => {
                const score = s.feedback?.qualityScore || s.feedback?.autoScore;
                return score && score >= 4;
            });

            const highQuality = {};
            if (highQualitySessions.length >= 2) {
                for (const param of paramNames) {
                    const vals = highQualitySessions
                        .map(s => s.outcome?.finalParams?.[param] ?? s.aiRecommendation?.params?.[param])
                        .filter(v => typeof v === 'number');
                    if (vals.length >= 2) {
                        highQuality[param] = [Math.min(...vals), Math.max(...vals)];
                    }
                }
            }

            await KnowledgeStore.putPattern({
                id: `model-param-stats:${key}`,
                category: 'model-param',
                updatedAt: Date.now(),
                sampleCount: group.length,
                data: {
                    baseModel,
                    trainingType,
                    paramAverages,
                    userAdjustmentTrend,
                    qualityCorrelation: { highQuality }
                }
            });
        }
    }

    async function distillUserProfile(sessions) {
        if (!sessions) sessions = await KnowledgeStore.getAllSessions();
        if (sessions.length < 3) return;

        const modelCounts = {};
        const typeCounts = {};
        let totalImages = 0;
        const paramBiases = {};

        for (const s of sessions) {
            const m = s.input?.baseModel;
            if (m) modelCounts[m] = (modelCounts[m] || 0) + 1;

            const t = s.input?.trainingType;
            if (t) typeCounts[t] = (typeCounts[t] || 0) + 1;

            totalImages += (s.input?.imageCount || 0);

            for (const [param, change] of Object.entries(s.userAdjustments?.changedParams || {})) {
                if (!paramBiases[param]) paramBiases[param] = [];
                const aiVal = s.aiRecommendation?.params?.[param];
                const to = typeof change.to === 'number' ? change.to : parseFloat(change.to);
                if (typeof aiVal === 'number' && !isNaN(to) && Math.abs(aiVal) > 0.0001) {
                    paramBiases[param].push((to - aiVal) / Math.abs(aiVal));
                }
            }
        }

        const favoriteModels = Object.entries(modelCounts)
            .sort(([, a], [, b]) => b - a)
            .map(([model, count]) => ({ model, useCount: count }));

        const total = Object.values(typeCounts).reduce((a, b) => a + b, 0);
        const trainingTypeDistribution = {};
        for (const [type, count] of Object.entries(typeCounts)) {
            trainingTypeDistribution[type] = Math.round((count / total) * 100) / 100;
        }

        const parameterTendencies = {};
        for (const [param, biases] of Object.entries(paramBiases)) {
            if (biases.length >= 3) {
                parameterTendencies[param] =
                    Math.round((biases.reduce((a, b) => a + b, 0) / biases.length) * 10000) / 10000;
            }
        }

        const captionHist = await KnowledgeStore.getAllCaptionHistory();
        const captionPreferences = {};
        if (captionHist.length > 0) {
            const algoCounts = {};
            let totalEdits = 0;
            let totalCaps = 0;
            for (const h of captionHist) {
                algoCounts[h.algorithm] = (algoCounts[h.algorithm] || 0) + 1;
                totalEdits += (h.stats?.userEditCount || 0);
                totalCaps += (h.stats?.totalCaptions || 0);
            }
            const sorted = Object.entries(algoCounts).sort(([, a], [, b]) => b - a);
            captionPreferences.favoriteAlgorithm = sorted[0]?.[0] || '';
            captionPreferences.avgEditRatio = totalCaps > 0 ? Math.round((totalEdits / totalCaps) * 100) / 100 : 0;
        }

        await KnowledgeStore.putProfile({
            key: 'preferences',
            data: {
                favoriteModels,
                trainingTypeDistribution,
                avgDatasetSize: Math.round(totalImages / sessions.length),
                parameterTendencies,
                captionPreferences,
                totalSessions: sessions.length,
                lastUpdated: Date.now()
            }
        });
    }

    async function distillProviderReliability() {
        const metrics = await KnowledgeStore.getAllProviderMetrics();
        if (metrics.length < 5) return;

        const byProvider = {};
        for (const m of metrics) {
            const p = m.provider || 'unknown';
            if (!byProvider[p]) byProvider[p] = [];
            byProvider[p].push(m);
        }

        for (const [provider, records] of Object.entries(byProvider)) {
            const recent = records.filter(r =>
                Date.now() - (r.timestamp || 0) < 30 * 24 * 60 * 60 * 1000
            );
            if (recent.length < 5) continue;

            const byTask = {};
            for (const r of recent) {
                const t = r.taskType || 'unknown';
                if (!byTask[t]) byTask[t] = [];
                byTask[t].push(r);
            }

            const avgResponseMs = {};
            for (const [task, recs] of Object.entries(byTask)) {
                avgResponseMs[task] = Math.round(
                    recs.reduce((s, r) => s + (r.metrics?.responseTimeMs || 0), 0) / recs.length
                );
            }

            await KnowledgeStore.putPattern({
                id: `provider-reliability:${provider}`,
                category: 'provider',
                updatedAt: Date.now(),
                data: {
                    provider,
                    totalCalls: recent.length,
                    successRate: Math.round(
                        (recent.filter(r => r.metrics?.success).length / recent.length) * 100
                    ) / 100,
                    avgResponseMs,
                    jsonParseRate: Math.round(
                        (recent.filter(r => r.metrics?.jsonParseSuccess).length / recent.length) * 100
                    ) / 100
                }
            });
        }
    }

    async function distillCaptionPatterns() {
        const history = await KnowledgeStore.getAllCaptionHistory();
        if (history.length < 3) return;

        const allRemoved = [];
        const allAdded = [];
        for (const h of history) {
            for (const edit of (h.stats?.editPatterns || [])) {
                if (edit.type === 'removed') allRemoved.push(...(edit.tokens || []));
                if (edit.type === 'added') allAdded.push(...(edit.tokens || []));
            }
        }

        function countTokens(arr) {
            const counts = {};
            arr.forEach(t => counts[t] = (counts[t] || 0) + 1);
            return Object.entries(counts).sort(([, a], [, b]) => b - a).slice(0, 10);
        }

        const totalEdits = history.reduce((s, h) => s + (h.stats?.userEditRatio || 0), 0);

        await KnowledgeStore.putPattern({
            id: 'caption-edit-patterns',
            category: 'caption',
            updatedAt: Date.now(),
            data: {
                commonlyRemoved: countTokens(allRemoved),
                commonlyAdded: countTokens(allAdded),
                avgEditRatio: history.length > 0 ? Math.round((totalEdits / history.length) * 100) / 100 : 0,
                sampleCount: history.length
            }
        });
    }

    async function distillCaptionLossCorrelation() {
        const sessions = await KnowledgeStore.getAllSessions();
        const lossSessions = sessions.filter(s => s.type === 'loss_analysis' && s.captionDiagnosis);
        if (lossSessions.length < 3) return;

        const gradeToLoss = {};
        for (const s of lossSessions) {
            const grade = s.captionDiagnosis.healthGrade;
            if (!grade) continue;
            if (!gradeToLoss[grade]) gradeToLoss[grade] = [];
            gradeToLoss[grade].push(s.lossAnalysis?.summary?.slice(0, 80) || 'unknown');
        }

        let fixedAndImproved = 0, fixedTotal = 0;
        const sorted = lossSessions.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
        for (let i = 1; i < sorted.length; i++) {
            const prev = sorted[i - 1];
            const curr = sorted[i];
            if (prev.captionDiagnosis?.captionFixApplied) {
                fixedTotal++;
                const prevScore = prev.captionDiagnosis?.healthScore || 0;
                const currScore = curr.captionDiagnosis?.healthScore || 0;
                if (currScore > prevScore) fixedAndImproved++;
            }
        }

        await KnowledgeStore.putPattern({
            id: 'caption-loss-correlation',
            category: 'caption-loss',
            updatedAt: Date.now(),
            sampleCount: lossSessions.length,
            data: {
                gradeToLoss,
                fixEffectiveness: fixedTotal > 0 ? +(fixedAndImproved / fixedTotal).toFixed(2) : null,
                fixedTotal,
                fixedAndImproved
            }
        });
    }

    async function autoCleanup() {
        const sessionCount = await KnowledgeStore.countSessions();
        if (sessionCount > MAX_SESSIONS) {
            const sessions = await KnowledgeStore.getAllSessions();
            const toDelete = sessions
                .sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0))
                .slice(0, sessionCount - MAX_SESSIONS);
            for (const s of toDelete) {
                await KnowledgeStore.deleteSession(s.id);
            }
        }

        const metricCount = await KnowledgeStore.countProviderMetrics();
        if (metricCount > MAX_METRICS) {
            const metrics = await KnowledgeStore.getAllProviderMetrics();
            const toDelete = metrics
                .sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0))
                .slice(0, metricCount - MAX_METRICS);
            for (const m of toDelete) {
                await KnowledgeStore.deleteProviderMetric(m.id);
            }
        }

        const captionCount = await KnowledgeStore.countCaptionHistory();
        if (captionCount > MAX_CAPTION_HISTORY) {
            const history = await KnowledgeStore.getAllCaptionHistory();
            const toDelete = history
                .sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0))
                .slice(0, captionCount - MAX_CAPTION_HISTORY);
            for (const h of toDelete) {
                await KnowledgeStore.deleteCaptionHistory(h.id);
            }
        }
    }

    return {
        distillAll,
        distillModelParamPatterns,
        distillUserProfile,
        distillProviderReliability,
        distillCaptionPatterns,
        distillCaptionLossCorrelation,
        autoCleanup
    };
})();
