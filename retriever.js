// ============================================================
// retriever.js - 加权相似度检索引擎
// ============================================================

const HistoryRetriever = (() => {

    function computeSimilarity(query, session) {
        let score = 0;
        const input = session.input;

        if (query.baseModel && query.baseModel === input.baseModel) score += 0.35;

        if (query.trainingType && query.trainingType === input.trainingType) score += 0.20;

        if (query.imageCount && input.imageCount) {
            const ratio = Math.min(query.imageCount, input.imageCount) /
                          Math.max(query.imageCount, input.imageCount);
            score += 0.15 * ratio;
        }

        if (query.avgResolution && input.imageMeta?.avgWidth) {
            const sessionRes = input.imageMeta.avgWidth * (input.imageMeta.avgHeight || input.imageMeta.avgWidth);
            const queryRes = query.avgResolution;
            if (sessionRes > 0 && queryRes > 0) {
                const resRatio = Math.min(queryRes, sessionRes) / Math.max(queryRes, sessionRes);
                score += 0.10 * resRatio;
            }
        }

        if (query.captionAlgorithm && query.captionAlgorithm === input.captionAlgorithm) {
            score += 0.10;
        }

        const quality = session.feedback?.qualityScore || session.feedback?.autoScore || 3;
        score += 0.10 * (quality / 5);

        const daysSince = (Date.now() - (session.timestamp || 0)) / (1000 * 60 * 60 * 24);
        const timeDecay = Math.exp(-0.693 * daysSince / 90);
        score *= (0.5 + 0.5 * timeDecay);

        return score;
    }

    async function findSimilarSessions(query, topK = 3) {
        let sessions;
        try {
            sessions = await KnowledgeStore.getAllSessions();
        } catch {
            return [];
        }
        if (!sessions || sessions.length === 0) return [];

        return sessions
            .map(session => ({
                session,
                score: computeSimilarity(query, session)
            }))
            .filter(item => item.score > 0.3)
            .sort((a, b) => b.score - a.score)
            .slice(0, topK);
    }

    async function findCaptionHistory(baseModel, algorithm, topK = 3) {
        let history;
        try {
            history = await KnowledgeStore.getAllCaptionHistory();
        } catch {
            return [];
        }
        if (!history || history.length === 0) return [];

        return history
            .filter(h => h.baseModel === baseModel || h.algorithm === algorithm)
            .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
            .slice(0, topK);
    }

    async function getProviderStats(provider) {
        let metrics;
        try {
            metrics = await KnowledgeStore.getAllProviderMetrics();
        } catch {
            return null;
        }
        if (!metrics || metrics.length === 0) return null;

        const recent = metrics.filter(m =>
            m.provider === provider &&
            Date.now() - (m.timestamp || 0) < 7 * 24 * 60 * 60 * 1000
        );
        if (recent.length === 0) return null;

        return {
            totalCalls: recent.length,
            successRate: recent.filter(m => m.metrics?.success).length / recent.length,
            avgResponseMs: recent.reduce((s, m) => s + (m.metrics?.responseTimeMs || 0), 0) / recent.length,
            jsonParseRate: recent.filter(m => m.metrics?.jsonParseSuccess).length / recent.length
        };
    }

    async function getUserProfile() {
        try {
            return await KnowledgeStore.getProfile('preferences');
        } catch {
            return null;
        }
    }

    return {
        computeSimilarity,
        findSimilarSessions,
        findCaptionHistory,
        getProviderStats,
        getUserProfile
    };
})();
