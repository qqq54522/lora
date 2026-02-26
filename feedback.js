// ============================================================
// feedback.js - 隐式 + 显式反馈收集器
// ============================================================

const FeedbackCollector = (() => {
    let currentSession = null;
    let sessionStartTime = null;

    function startSession(input) {
        currentSession = {
            timestamp: Date.now(),
            input: {
                baseModel: input.baseModel || '',
                trainingType: input.trainingType || '',
                imageCount: input.imageCount || 0,
                imageMeta: input.imageMeta || null,
                captionAlgorithm: input.captionAlgorithm || '',
                captionThreshold: input.captionThreshold || 0,
                lockedParams: input.lockedParams || {}
            },
            aiRecommendation: null,
            userAdjustments: {
                changedParams: {},
                adjustmentCount: 0,
                adjustmentRatio: 0,
                timeSpentMs: 0
            },
            feedback: {
                qualityScore: null,
                tags: [],
                autoScore: null
            },
            outcome: {
                finalParams: null,
                exported: false
            }
        };
        sessionStartTime = Date.now();
    }

    function recordAIRecommendation(recommendation, providerType, model, responseTimeMs) {
        if (!currentSession) return;
        currentSession.aiRecommendation = {
            provider: providerType || 'unknown',
            model: model || 'unknown',
            params: recommendation.params ? { ...recommendation.params } : {},
            explanation: recommendation.explanation || '',
            suggestion: recommendation.suggestion || '',
            responseTimeMs: responseTimeMs || 0
        };
    }

    function recordParamChange(paramName, oldValue, newValue) {
        if (!currentSession) return;
        currentSession.userAdjustments.changedParams[paramName] = {
            from: oldValue,
            to: newValue,
            timestamp: Date.now()
        };
        currentSession.userAdjustments.adjustmentCount =
            Object.keys(currentSession.userAdjustments.changedParams).length;
    }

    function recordExplicitFeedback(score, tags) {
        if (!currentSession) return;
        if (score !== undefined && score !== null) {
            currentSession.feedback.qualityScore = score;
        }
        if (tags && tags.length > 0) {
            currentSession.feedback.tags = tags;
        }
    }

    async function finalizeSession(finalParams) {
        if (!currentSession) return null;

        currentSession.userAdjustments.timeSpentMs = Date.now() - (sessionStartTime || Date.now());
        currentSession.outcome.finalParams = finalParams ? { ...finalParams } : {};
        currentSession.outcome.exported = true;

        const totalParams = Object.keys(currentSession.aiRecommendation?.params || {}).length;
        const changedCount = currentSession.userAdjustments.adjustmentCount;
        if (totalParams > 0) {
            const ratio = changedCount / totalParams;
            currentSession.userAdjustments.adjustmentRatio = ratio;
            currentSession.feedback.autoScore = Math.max(1, Math.round(5 * (1 - ratio)));
        } else {
            currentSession.feedback.autoScore = 3;
        }

        try {
            await KnowledgeStore.addSession(currentSession);
        } catch (e) {
            console.warn('Failed to save session to KB:', e);
        }

        const session = currentSession;
        currentSession = null;
        sessionStartTime = null;
        return session;
    }

    async function recordCaptionSession(data) {
        try {
            await KnowledgeStore.addCaptionHistory({
                timestamp: Date.now(),
                baseModel: data.baseModel || '',
                algorithm: data.algorithm || '',
                threshold: data.threshold || 0,
                trainingType: data.trainingType || '',
                imageCount: data.imageCount || 0,
                provider: data.provider || '',
                model: data.model || '',
                stats: {
                    totalCaptions: data.totalCaptions || 0,
                    errorCount: data.errorCount || 0,
                    avgCaptionLength: data.avgCaptionLength || 0,
                    userEditCount: data.userEditCount || 0,
                    userEditRatio: data.userEditRatio || 0,
                    editPatterns: data.editPatterns || [],
                    regenerateCount: data.regenerateCount || 0,
                    validationPassRate: data.validationPassRate || 0
                },
                responseTimeAvgMs: data.responseTimeAvgMs || 0
            });
        } catch (e) {
            console.warn('Failed to save caption history:', e);
        }
    }

    async function recordProviderMetric(data) {
        try {
            await KnowledgeStore.addProviderMetric({
                timestamp: Date.now(),
                provider: data.provider || '',
                taskType: data.taskType || '',
                metrics: {
                    responseTimeMs: data.responseTimeMs || 0,
                    success: data.success !== false,
                    retryCount: data.retryCount || 0,
                    jsonParseSuccess: data.jsonParseSuccess !== false,
                    httpStatus: data.httpStatus || 0
                }
            });
        } catch (e) {
            console.warn('Failed to save provider metric:', e);
        }
    }

    async function recordCaptionFixApplied(sessionId) {
        try {
            const session = await KnowledgeStore.getSession(sessionId);
            if (session && session.captionDiagnosis) {
                session.captionDiagnosis.captionFixApplied = true;
                session.captionDiagnosis.fixAppliedAt = Date.now();
                await KnowledgeStore.putSession(session);
            }
        } catch (e) {
            console.warn('Failed to record caption fix:', e);
        }
    }

    function hasActiveSession() {
        return currentSession !== null;
    }

    function getCurrentSession() {
        return currentSession;
    }

    return {
        startSession,
        recordAIRecommendation,
        recordParamChange,
        recordExplicitFeedback,
        finalizeSession,
        recordCaptionSession,
        recordProviderMetric,
        recordCaptionFixApplied,
        hasActiveSession,
        getCurrentSession
    };
})();
