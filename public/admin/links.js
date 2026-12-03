import { stringToBase64, base64ToString } from './utils.js';
import { store } from './store.js';

// 友链数据写在 src/config/friends.json（前台 src/config/friendsConfig.ts 从这里导入）
const FRIENDS_PATH = 'src/config/friends.json';
const REQUESTS_PATH = 'public/data/friend_requests.yaml';

function apiUrl(path) {
    return `https://api.github.com/repos/${store.owner}/${store.repo}/contents/${path}?ref=${store.branch}`;
}

export async function getFriendRequests() {
    try {
        const res = await fetch(apiUrl(REQUESTS_PATH), { headers: { Authorization: `token ${store.token}` } });
        if (!res.ok) return { sha: null, data: [] };
        const file = await res.json();
        return { sha: file.sha, data: jsyaml.load(base64ToString(file.content)) || [] };
    } catch (err) {
        console.error('获取友链请求失败:', err);
        return { sha: null, data: [] };
    }
}

export async function getFriends() {
    try {
        const res = await fetch(apiUrl(FRIENDS_PATH), { headers: { Authorization: `token ${store.token}` } });
        if (!res.ok) return { sha: null, page: {}, data: [] };
        const file = await res.json();
        const doc = JSON.parse(base64ToString(file.content)) || {};
        return { sha: file.sha, page: doc.page || {}, data: Array.isArray(doc.links) ? doc.links : [] };
    } catch (err) {
        console.error('获取友链列表失败:', err);
        return { sha: null, page: {}, data: [] };
    }
}

// asJson 为真时按 JSON 写出（friends.json 必须保持可被 import 解析），否则沿用 YAML
async function updateFile(path, content, sha, message, asJson = false) {
    const encoded = asJson
        ? `${JSON.stringify(content, null, '\t')}\n`
        : jsyaml.dump(content);
    const res = await fetch(apiUrl(path), {
        method: 'PUT',
        headers: {
            Authorization: `token ${store.token}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({ message, content: stringToBase64(encoded), branch: store.branch, sha })
    });
    return res;
}

// 409 冲突时拉取最新 sha 重试一次
async function updateFileWithRetry(path, newContent, initialSha, message, asJson = false) {
    let sha = initialSha;
    for (let attempt = 0; attempt < 2; attempt++) {
        const res = await updateFile(path, newContent, sha, message, asJson);
        if (res.ok) return true;
        if (res.status === 409 && attempt === 0) {
            const getRes = await fetch(apiUrl(path), { headers: { Authorization: `token ${store.token}` } });
            if (getRes.ok) {
                const file = await getRes.json();
                sha = file.sha;
                continue;
            }
        }
        const errData = await res.json().catch(() => ({}));
        throw new Error(`GitHub API ${res.status} (${path}): ${errData.message || res.statusText}`);
    }
    return false;
}

async function writeFriends(page, links, sha, message) {
    return updateFileWithRetry(FRIENDS_PATH, { page: page || {}, links }, sha, message, true);
}

export async function approveRequest(index) {
    const reqRes = await getFriendRequests();
    const friendRes = await getFriends();
    const request = reqRes.data[index];
    if (!request) return false;
    const newRequests = reqRes.data.filter((_, i) => i !== index);
    const newFriends = [...friendRes.data, { ...request, enabled: true }];
    // 两次写入无法真正原子：先写友链（失败则申请仍在队列，可重试），
    // 再移出队列。顺序反了会丢申请。
    try {
        await writeFriends(friendRes.page, newFriends, friendRes.sha, `新增友链: ${request.title}`);
    } catch (e) {
        console.error('批准失败（写友链）:', e);
        return false;
    }
    try {
        await updateFileWithRetry(REQUESTS_PATH, newRequests, reqRes.sha, `审核通过: ${request.title}`);
    } catch (e) {
        console.error('友链已写入，但移出待审队列失败:', e);
        return false;
    }
    return true;
}

export async function rejectRequest(index) {
    const { sha, data } = await getFriendRequests();
    const newData = data.filter((_, i) => i !== index);
    try {
        await updateFileWithRetry(REQUESTS_PATH, newData, sha, '拒绝友链申请');
        return true;
    } catch (e) {
        console.error('拒绝失败:', e);
        return false;
    }
}

export async function updateFriend(index, updatedData) {
    const { sha, page, data } = await getFriends();
    if (index < 0 || index >= data.length) return false;
    const newData = [...data];
    newData[index] = { ...newData[index], ...updatedData };
    try {
        await writeFriends(page, newData, sha, `更新友链: ${updatedData.title}`);
        return true;
    } catch (e) {
        console.error('更新失败:', e);
        return false;
    }
}

export async function deleteFriend(index) {
    const { sha, page, data } = await getFriends();
    if (index < 0 || index >= data.length) return false;
    const newData = data.filter((_, i) => i !== index);
    try {
        await writeFriends(page, newData, sha, '删除友链');
        return true;
    } catch (e) {
        console.error('删除失败:', e);
        return false;
    }
}
