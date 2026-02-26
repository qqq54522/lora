// ============================================================
// knowledge-store.js - IndexedDB 知识库
// 6 张表: sessions, patterns, userProfile, captionHistory, providerMetrics, promptCache
// ============================================================

const KnowledgeStore = (() => {
    const DB_NAME = 'LoraTrainerKB';
    const DB_VERSION = 1;
    let db = null;

    function init() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(DB_NAME, DB_VERSION);

            request.onupgradeneeded = (event) => {
                const database = event.target.result;

                if (!database.objectStoreNames.contains('sessions')) {
                    const store = database.createObjectStore('sessions', { keyPath: 'id', autoIncrement: true });
                    store.createIndex('timestamp', 'timestamp');
                    store.createIndex('baseModel', 'input.baseModel');
                    store.createIndex('trainingType', 'input.trainingType');
                }

                if (!database.objectStoreNames.contains('patterns')) {
                    const store = database.createObjectStore('patterns', { keyPath: 'id' });
                    store.createIndex('category', 'category');
                    store.createIndex('updatedAt', 'updatedAt');
                }

                if (!database.objectStoreNames.contains('userProfile')) {
                    database.createObjectStore('userProfile', { keyPath: 'key' });
                }

                if (!database.objectStoreNames.contains('captionHistory')) {
                    const store = database.createObjectStore('captionHistory', { keyPath: 'id', autoIncrement: true });
                    store.createIndex('timestamp', 'timestamp');
                    store.createIndex('baseModel', 'baseModel');
                    store.createIndex('algorithm', 'algorithm');
                }

                if (!database.objectStoreNames.contains('providerMetrics')) {
                    const store = database.createObjectStore('providerMetrics', { keyPath: 'id', autoIncrement: true });
                    store.createIndex('provider', 'provider');
                    store.createIndex('taskType', 'taskType');
                    store.createIndex('timestamp', 'timestamp');
                }

                if (!database.objectStoreNames.contains('promptCache')) {
                    const store = database.createObjectStore('promptCache', { keyPath: 'id' });
                    store.createIndex('provider', 'provider');
                    store.createIndex('taskType', 'taskType');
                }
            };

            request.onsuccess = (event) => {
                db = event.target.result;
                resolve();
            };
            request.onerror = (event) => reject(event.target.error);
        });
    }

    function getDB() {
        if (!db) throw new Error('KnowledgeStore not initialized. Call init() first.');
        return db;
    }

    // Generic helpers
    function _add(storeName, record) {
        return new Promise((resolve, reject) => {
            const tx = getDB().transaction(storeName, 'readwrite');
            const store = tx.objectStore(storeName);
            const req = store.add(record);
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
    }

    function _put(storeName, record) {
        return new Promise((resolve, reject) => {
            const tx = getDB().transaction(storeName, 'readwrite');
            const store = tx.objectStore(storeName);
            const req = store.put(record);
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
    }

    function _get(storeName, key) {
        return new Promise((resolve, reject) => {
            const tx = getDB().transaction(storeName, 'readonly');
            const store = tx.objectStore(storeName);
            const req = store.get(key);
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => reject(req.error);
        });
    }

    function _getAll(storeName) {
        return new Promise((resolve, reject) => {
            const tx = getDB().transaction(storeName, 'readonly');
            const store = tx.objectStore(storeName);
            const req = store.getAll();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => reject(req.error);
        });
    }

    function _delete(storeName, key) {
        return new Promise((resolve, reject) => {
            const tx = getDB().transaction(storeName, 'readwrite');
            const store = tx.objectStore(storeName);
            const req = store.delete(key);
            req.onsuccess = () => resolve();
            req.onerror = () => reject(req.error);
        });
    }

    function _count(storeName) {
        return new Promise((resolve, reject) => {
            const tx = getDB().transaction(storeName, 'readonly');
            const store = tx.objectStore(storeName);
            const req = store.count();
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
    }

    // Sessions
    function addSession(session) { return _add('sessions', session); }
    function getSession(id) { return _get('sessions', id); }
    function putSession(session) { return _put('sessions', session); }
    function getAllSessions() { return _getAll('sessions'); }
    function deleteSession(id) { return _delete('sessions', id); }
    function countSessions() { return _count('sessions'); }

    // Patterns
    function getPattern(id) { return _get('patterns', id); }
    function putPattern(pattern) { return _put('patterns', pattern); }
    function getAllPatterns() { return _getAll('patterns'); }

    // User Profile
    function getProfile(key) { return _get('userProfile', key || 'preferences'); }
    function putProfile(record) { return _put('userProfile', record); }

    // Caption History
    function addCaptionHistory(record) { return _add('captionHistory', record); }
    function getAllCaptionHistory() { return _getAll('captionHistory'); }
    function deleteCaptionHistory(id) { return _delete('captionHistory', id); }
    function countCaptionHistory() { return _count('captionHistory'); }

    // Provider Metrics
    function addProviderMetric(record) { return _add('providerMetrics', record); }
    function getAllProviderMetrics() { return _getAll('providerMetrics'); }
    function deleteProviderMetric(id) { return _delete('providerMetrics', id); }
    function countProviderMetrics() { return _count('providerMetrics'); }

    // Prompt Cache
    function getPromptCache(id) { return _get('promptCache', id); }
    function putPromptCache(record) { return _put('promptCache', record); }

    // Utility: get summary stats
    async function getStats() {
        return {
            sessions: await countSessions(),
            captionHistory: await countCaptionHistory(),
            providerMetrics: await countProviderMetrics()
        };
    }

    return {
        init,
        addSession, getSession, putSession, getAllSessions, deleteSession, countSessions,
        getPattern, putPattern, getAllPatterns,
        getProfile, putProfile,
        addCaptionHistory, getAllCaptionHistory, deleteCaptionHistory, countCaptionHistory,
        addProviderMetric, getAllProviderMetrics, deleteProviderMetric, countProviderMetrics,
        getPromptCache, putPromptCache,
        getStats
    };
})();
