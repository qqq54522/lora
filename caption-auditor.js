// ============================================================
// caption-auditor.js - 打标质量本地审计引擎
// 纯前端零API调用，即时输出健康度评分 + 问题清单 + 自动修复动作
// ============================================================

const CaptionAuditor = (() => {

    const FORBIDDEN_WORDS = {
        'masterpiece': '画质词，会导致触发词绑定画质',
        'best quality': '画质词',
        'highres': '画质词',
        'high quality': '画质词',
        'the image shows': '元描述，不应出现在训练标注中',
        'i can see': '元描述',
        'this is a picture of': '元描述',
        'this is a photo of': '元描述',
        'in the image': '元描述',
        'in this image': '元描述'
    };

    const ALGO_MODEL_RECOMMEND = {
        'z-image': ['BLIP', 'Joy2'],
        'f1': ['Joy2', 'Llava'],
        'f1-kontext': ['Joy2', 'trigger_only'],
        'qianwen': ['qianwen_vl'],
        'sdxl': ['Deepbooru', 'Joy2']
    };

    const CHECK_WEIGHTS = {
        trigger_word: 0.20,
        forbidden_words: 0.15,
        length_distribution: 0.15,
        similarity: 0.20,
        algo_model_match: 0.10,
        char_consistency: 0.10,
        content_diversity: 0.10
    };

    function audit(captions, options) {
        const { algorithm, triggerWord, trainingType, baseModel } = options;
        const valid = captions.filter(c => c.text && c.type !== 'pending' && c.type !== 'none');
        if (valid.length === 0) return null;

        const checks = [
            _checkTriggerWord(valid, triggerWord),
            _checkForbiddenWords(valid),
            _checkLengthDistribution(valid, algorithm),
            _checkSimilarity(valid),
            _checkAlgorithmModelMatch(algorithm, baseModel),
            _checkConsistency(valid, trainingType),
            _checkDiversity(valid, algorithm, triggerWord)
        ];

        const issues = checks.filter(c => c.severity !== 'ok');
        const score = _computeHealthScore(checks);

        return {
            score,
            grade: _scoreToGrade(score),
            totalCaptions: valid.length,
            checks,
            issues,
            criticalCount: issues.filter(i => i.severity === 'critical').length,
            warningCount: issues.filter(i => i.severity === 'warning').length,
            autoFixActions: _generateAutoFixes(issues, options),
            summaryText: _buildSummaryText(score, issues, valid, options)
        };
    }

    function _checkTriggerWord(captions, trigger) {
        if (!trigger) return { name: 'trigger_word', label: '触发词检查', severity: 'ok', score: 100, detail: '未设置触发词' };
        const missing = captions.filter(c => !c.text.toLowerCase().startsWith(trigger.toLowerCase()));
        const rate = Math.round((captions.length - missing.length) / captions.length * 100);
        return {
            name: 'trigger_word',
            label: '触发词检查',
            severity: rate < 50 ? 'critical' : rate < 90 ? 'warning' : 'ok',
            score: rate,
            detail: rate < 100
                ? `${missing.length}/${captions.length} 条标注缺少触发词（命中率 ${rate}%）`
                : '所有标注均包含触发词',
            fixType: rate < 100 ? 'fix_trigger' : null,
            affectedCount: missing.length
        };
    }

    function _checkForbiddenWords(captions) {
        const hits = {};
        captions.forEach((c) => {
            const lower = c.text.toLowerCase();
            for (const [word, reason] of Object.entries(FORBIDDEN_WORDS)) {
                if (lower.includes(word)) {
                    if (!hits[word]) hits[word] = { reason, count: 0 };
                    hits[word].count++;
                }
            }
        });
        const hitCount = Object.keys(hits).length;
        return {
            name: 'forbidden_words',
            label: '禁忌词检查',
            severity: hitCount > 2 ? 'critical' : hitCount > 0 ? 'warning' : 'ok',
            score: Math.max(0, 100 - hitCount * 25),
            detail: hitCount > 0
                ? `检测到 ${hitCount} 类禁忌词: ${Object.entries(hits).map(([w, h]) => `"${w}"(${h.count}条, ${h.reason})`).join('；')}`
                : '未检测到禁忌词',
            fixType: hitCount > 0 ? 'batch_remove' : null,
            fixPayload: Object.keys(hits)
        };
    }

    function _checkLengthDistribution(captions, algorithm) {
        const isTag = algorithm === 'Deepbooru';
        const lengths = captions.map(c => isTag
            ? c.text.split(',').map(t => t.trim()).filter(Boolean).length
            : c.text.split(/\s+/).length
        );
        const avg = lengths.reduce((a, b) => a + b, 0) / lengths.length;
        const min = Math.min(...lengths);
        const max = Math.max(...lengths);
        const ideal = isTag ? { min: 10, max: 40, label: '标签数' } : { min: 20, max: 80, label: '词数' };
        const tooShort = lengths.filter(l => l < ideal.min).length;
        const tooLong = lengths.filter(l => l > ideal.max).length;
        const badRate = (tooShort + tooLong) / lengths.length;

        return {
            name: 'length_distribution',
            label: `${ideal.label}分布`,
            severity: badRate > 0.5 ? 'critical' : badRate > 0.2 ? 'warning' : 'ok',
            score: Math.max(0, Math.round((1 - badRate) * 100)),
            detail: `平均${avg.toFixed(0)}${ideal.label}（范围 ${min}-${max}），${tooShort}条过短，${tooLong}条过长`,
            stats: { avg: +avg.toFixed(1), min, max, tooShort, tooLong }
        };
    }

    function _checkSimilarity(captions) {
        if (captions.length < 2) return { name: 'similarity', label: '标注多样性', severity: 'ok', score: 100, detail: '样本不足', avgSimilarity: 0 };
        const n = Math.min(captions.length, 15);
        const tokenSets = captions.slice(0, n).map(c =>
            new Set(c.text.toLowerCase().replace(/[,._]/g, ' ').split(/\s+/).filter(t => t.length > 2))
        );

        let totalSim = 0, pairCount = 0;
        for (let i = 0; i < tokenSets.length; i++) {
            for (let j = i + 1; j < tokenSets.length; j++) {
                const inter = [...tokenSets[i]].filter(t => tokenSets[j].has(t)).length;
                const union = new Set([...tokenSets[i], ...tokenSets[j]]).size;
                totalSim += union > 0 ? inter / union : 0;
                pairCount++;
            }
        }
        const avgSim = pairCount > 0 ? totalSim / pairCount : 0;

        const allTokens = {};
        tokenSets.forEach(s => s.forEach(t => { allTokens[t] = (allTokens[t] || 0) + 1; }));
        const overused = Object.entries(allTokens)
            .filter(([, count]) => count / n > 0.8 && count > 3)
            .map(([token]) => token);

        return {
            name: 'similarity',
            label: '标注多样性',
            severity: avgSim > 0.7 ? 'critical' : avgSim > 0.5 ? 'warning' : 'ok',
            score: Math.max(0, Math.round((1 - avgSim) * 100)),
            detail: `平均相似度 ${(avgSim * 100).toFixed(0)}%` +
                (overused.length > 0 ? `，高频重复词: ${overused.slice(0, 5).join(', ')}` : ''),
            avgSimilarity: +avgSim.toFixed(3),
            overusedTokens: overused
        };
    }

    function _checkAlgorithmModelMatch(algorithm, baseModel) {
        if (!baseModel || ['trigger_only', 'none'].includes(algorithm)) {
            return { name: 'algo_model_match', label: '算法-底模匹配', severity: 'ok', score: 100, detail: '跳过' };
        }
        const rec = ALGO_MODEL_RECOMMEND[baseModel] || [];
        const isMatch = rec.length === 0 || rec.includes(algorithm);
        return {
            name: 'algo_model_match',
            label: '算法-底模匹配',
            severity: isMatch ? 'ok' : 'warning',
            score: isMatch ? 100 : 40,
            detail: isMatch
                ? `${algorithm} 与底模匹配良好`
                : `当前算法 ${algorithm} 与底模不够匹配，推荐: ${rec.join(' / ')}`,
            fixType: isMatch ? null : 'change_algorithm',
            fixPayload: rec[0]
        };
    }

    function _checkConsistency(captions, trainingType) {
        if (trainingType !== 'character') {
            return { name: 'char_consistency', label: '角色特征一致性', severity: 'ok', score: 100, detail: '非角色训练，跳过' };
        }
        if (captions.length < 3) {
            return { name: 'char_consistency', label: '角色特征一致性', severity: 'ok', score: 80, detail: '样本不足' };
        }
        const faceKeywords = ['hair', 'eyes', 'skin', 'face', 'blonde', 'brunette', 'redhead', 'black_hair', 'blue_eyes', 'brown_eyes', 'green_eyes'];
        const faceDescriptions = captions.map(c => {
            const words = c.text.toLowerCase().split(/[\s,]+/);
            return words.filter(w => faceKeywords.some(kw => w.includes(kw))).sort().join(' ');
        }).filter(d => d.length > 0);

        if (faceDescriptions.length < 2) {
            return { name: 'char_consistency', label: '角色特征一致性', severity: 'ok', score: 80, detail: '面部描述词不足，无法判断' };
        }
        const unique = new Set(faceDescriptions);
        const consistencyRate = Math.max(0, 1 - (unique.size - 1) / faceDescriptions.length);
        return {
            name: 'char_consistency',
            label: '角色特征一致性',
            severity: consistencyRate < 0.3 ? 'critical' : consistencyRate < 0.6 ? 'warning' : 'ok',
            score: Math.round(consistencyRate * 100),
            detail: `面部特征描述一致性 ${(consistencyRate * 100).toFixed(0)}%（${unique.size} 种不同描述 / ${faceDescriptions.length} 条标注）`
        };
    }

    function _checkDiversity(captions, algorithm, triggerWord) {
        if (['trigger_only', 'none'].includes(algorithm)) {
            return { name: 'content_diversity', label: '内容多样性', severity: 'ok', score: 100, detail: '当前模式无需检查' };
        }
        if (captions.length < 2) {
            return { name: 'content_diversity', label: '内容多样性', severity: 'ok', score: 100, detail: '样本不足' };
        }
        const texts = captions.map(c => c.text);
        const prefix = triggerWord || '';
        const suffixes = texts.map(t => {
            let s = t;
            if (prefix && s.toLowerCase().startsWith(prefix.toLowerCase())) {
                s = s.slice(prefix.length).replace(/^[,\s]+/, '');
            }
            return s.trim();
        }).filter(Boolean);

        const uniqueSuffixes = new Set(suffixes);
        const diversityRate = suffixes.length > 0 ? uniqueSuffixes.size / suffixes.length : 1;

        return {
            name: 'content_diversity',
            label: '内容多样性',
            severity: diversityRate < 0.3 ? 'critical' : diversityRate < 0.6 ? 'warning' : 'ok',
            score: Math.round(diversityRate * 100),
            detail: diversityRate < 0.6
                ? `去除触发词后，仅 ${uniqueSuffixes.size}/${suffixes.length} 条标注有独特描述（多样性 ${(diversityRate * 100).toFixed(0)}%），标注过于雷同`
                : `标注差异化良好（${(diversityRate * 100).toFixed(0)}%）`
        };
    }

    function _computeHealthScore(checks) {
        let total = 0, weightSum = 0;
        for (const check of checks) {
            const w = CHECK_WEIGHTS[check.name] || 0.1;
            total += check.score * w;
            weightSum += w;
        }
        return Math.round(total / weightSum);
    }

    function _scoreToGrade(score) {
        if (score >= 90) return 'A';
        if (score >= 75) return 'B';
        if (score >= 60) return 'C';
        if (score >= 40) return 'D';
        return 'F';
    }

    function _generateAutoFixes(issues, options) {
        const fixes = [];
        for (const issue of issues) {
            if (issue.fixType === 'fix_trigger') {
                fixes.push({ type: 'fix_trigger', label: `修复 ${issue.affectedCount || 0} 条缺失触发词的标注`, priority: 1 });
            }
            if (issue.fixType === 'batch_remove' && issue.fixPayload?.length) {
                fixes.push({ type: 'batch_remove', content: issue.fixPayload, label: `移除禁忌词: ${issue.fixPayload.join(', ')}`, priority: 1 });
            }
            if (issue.fixType === 'change_algorithm' && issue.fixPayload) {
                fixes.push({ type: 'change_algorithm', algorithm: issue.fixPayload, label: `建议切换打标算法为 ${issue.fixPayload}`, priority: 2 });
            }
            if (issue.name === 'similarity' && issue.severity === 'critical') {
                fixes.push({ type: 'regenerate', label: '标注过于雷同，建议使用更详细的算法重新生成', priority: 2 });
            }
            if (issue.name === 'content_diversity' && issue.severity === 'critical') {
                fixes.push({ type: 'regenerate', label: '标注差异化不足，建议重新生成', priority: 2 });
            }
        }
        return fixes.sort((a, b) => a.priority - b.priority);
    }

    function _buildSummaryText(score, issues, captions, options) {
        let text = `【打标健康度预检：${score}分 / ${_scoreToGrade(score)}级】\n`;
        text += `共 ${captions.length} 条有效标注，算法: ${options.algorithm}，触发词: ${options.triggerWord}\n`;
        if (issues.length === 0) {
            text += '未发现明显问题。\n';
        } else {
            const critical = issues.filter(i => i.severity === 'critical');
            const warnings = issues.filter(i => i.severity === 'warning');
            if (critical.length) text += `严重问题(${critical.length}): ${critical.map(i => i.detail).join('；')}\n`;
            if (warnings.length) text += `警告(${warnings.length}): ${warnings.map(i => i.detail).join('；')}\n`;
        }

        const sampleCount = Math.min(3, captions.length);
        const step = Math.max(1, Math.floor(captions.length / sampleCount));
        text += '\n标注样本:\n';
        for (let i = 0, shown = 0; i < captions.length && shown < sampleCount; i += step, shown++) {
            text += `[${i + 1}] ${captions[i].text.slice(0, 150)}\n`;
        }
        return text;
    }

    return { audit };
})();
