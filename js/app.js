// Inlined Constants
const CONSTANTS = {
    QUESTION_TIME: 10,
    DEFAULT_QUESTIONS: [
        { type: 'CHOICE', text: "台灣最高的山是哪一座？", options: ["陽明山", "玉山", "阿里山", "雪山"], correct: 1 },
        { type: 'CHOICE', text: "「行人優先」標誌是什麼形狀？", options: ["圓形", "三角形", "方形", "菱形"], correct: 2 },
        { type: 'TF', text: "太陽是從西邊升起的嗎？", options: ["O", "X"], correct: 1 },
        { type: 'TF', text: "企鵝生活在南極嗎？", options: ["O", "X"], correct: 0 },
        { type: 'TEXT', text: "1 + 1 等於多少？(請輸入數字)", correctAnswer: "2" }
    ],
    // Removed Bot Names, now we rely on real (simulated) players or manual bots if needed
    // But user asked for "Player joins screen", so we focus on real tab sync.
    // We can keep some bots if host wants, but prioritized real sync first.
    BOT_NAMES: ["電腦小包", "電腦阿呆"]
};

// Global Game State
const gameState = {
    roomId: null,
    isHost: false,
    myNickname: "我",

    // Host State
    players: [], // { id, nickname, score, isBot }
    activeQuestions: [],
    customQuestions: [],
    currentQuestionIndex: 0,
    timerInterval: null,
    startTime: 0,
    canAnswer: false,

    // Peer State
    peer: null,
    connections: [], // Host stores player connections
    hostConn: null, // Player stores host connection

    // Player State
    hostStarted: false // Player waits for start
};

const VIEWS = { 'home': 'view-home', 'join': 'view-join', 'hostLobby': 'view-host-lobby', 'playerWait': 'view-player-wait', 'game': 'view-game', 'result': 'view-final' };

// --- STORAGE SYNC KEYS ---
const KEY_PREFIX_ROOM = 'GAME_ROOM_'; // Host writes this
const KEY_PREFIX_JOIN = 'GAME_JOIN_'; // Player writes this

function showView(viewName) {
    Object.values(VIEWS).forEach(id => {
        const el = document.getElementById(id);
        if (el) el.classList.add('hidden');
    });
    const targetId = VIEWS[viewName];
    const targetEl = document.getElementById(targetId);
    if (targetEl) targetEl.classList.remove('hidden');
}

// --- Logic ---

function initApp() {
    // 1. Check URL for Join
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room');
    if (roomParam) {
        document.getElementById('input-room-id').value = roomParam;
        showView('join');
    } else {
        showView('home');
    }

    // 2. Bind Buttons
    bindClick('btn-create-mode', createRoom);
    bindClick('btn-join-mode', () => {
        tryPlayMusic();
        const homeName = document.getElementById('input-home-nickname').value.trim();
        if (homeName) document.getElementById('input-nickname').value = homeName;
        showView('join');
    });
    bindClick('btn-join-confirm', joinGameAsPlayer);

    bindClick('btn-copy-link', copyInviteLink);
    bindClick('btn-add-q', addCustomQuestion);
    bindClick('btn-start-game', startGame);
    bindClick('btn-back-home', () => window.location = window.location.pathname);
    document.querySelectorAll('.btn-back-home').forEach(btn => btn.onclick = () => window.location = window.location.pathname);

    initEditorLogic();
    initMusic();
    // initStorageListener() removed for PeerJS
}

// --- PEERJS & NETWORK LOGIC ---

function initPeer(customId = null) {
    return new Promise((resolve, reject) => {
        if (typeof Peer === 'undefined') {
            reject(new Error("PeerJS 模組載入失敗 (CDN)"));
            return;
        }

        const id = customId ? `party-game-${customId}` : undefined;
        // Add config for better reliability
        const peer = new Peer(id, {
            debug: 2,
            config: {
                'iceServers': [
                    { urls: 'stun:stun.l.google.com:19302' },
                    { urls: 'stun:global.stun.twilio.com:3478' },
                    { urls: 'stun:stun1.l.google.com:19302' },
                    { urls: 'stun:stun2.l.google.com:19302' },
                    { urls: 'stun:stun3.l.google.com:19302' },
                    { urls: 'stun:stun4.l.google.com:19302' }
                ]
            }
        });

        // Timeout race to prevent hanging
        const timeout = setTimeout(() => {
            reject(new Error("連線請求逾時 (可能是網路防火牆阻擋)"));
        }, 10000);

        peer.on('open', (id) => {
            clearTimeout(timeout);
            gameState.myPeerId = id;
            resolve(peer);
        });

        peer.on('error', (err) => {
            clearTimeout(timeout);
            console.error("Peer Error:", err);
            // Translate common errors
            let msg = err.type;
            if (err.type === 'unavailable-id') msg = "ID 已被使用，請重試";
            else if (err.type === 'network') msg = "網路連線中斷";
            else if (err.type === 'peer-unavailable') msg = "找不到該房間 (Peer 不存在)";
            else if (err.type === 'server-error') msg = "PeerJS 伺服器錯誤";
            else if (err.type === 'browser-incompatible') msg = "瀏覽器不支援 WebRTC";

            reject(new Error(msg));
        });
    });
}

// --- HOST LOGIC ---

async function createRoom() {
    tryPlayMusic();
    const nick = document.getElementById('input-home-nickname').value.trim();
    if (!nick) { alert("請先輸入您的暱稱"); return; }

    gameState.isHost = true;
    gameState.myNickname = nick;
    gameState.roomId = Math.floor(100000 + Math.random() * 900000);

    setText('host-room-id', `正在建立連線...`);
    showView('hostLobby');

    try {
        gameState.peer = await initPeer(gameState.roomId);
        console.log("Host Created:", gameState.myPeerId);
        setText('host-room-id', `ID: ${gameState.roomId}`);

        gameState.players = [{ id: 'host', nickname: nick, score: 0, isBot: false }];
        updateHostPlayerList();

        gameState.peer.on('connection', (conn) => {
            handleHostConnection(conn);
        });

    } catch (e) {
        alert("連線建立失敗: " + e.message);
        showView('home');
    }
}

function handleHostConnection(conn) {
    conn.on('open', () => {
        if (gameState.players.length >= 50) {
            conn.send({ type: 'ERROR', msg: '房間已滿' });
            setTimeout(() => conn.close(), 500);
            return;
        }

        gameState.connections.push(conn);

        conn.on('data', (data) => {
            handleHostData(conn, data);
        });

        conn.on('close', () => {
            gameState.connections = gameState.connections.filter(c => c !== conn);
        });
    });
}

function handleHostData(conn, data) {
    if (data.type === 'JOIN') {
        const { nickname, id } = data;
        const existing = gameState.players.find(p => p.nickname === nickname);
        if (!existing) {
            gameState.players.push({ id, nickname, score: 0, isBot: false });
            updateHostPlayerList();
            showJoinNotification(nickname);
            broadcastState();
        }
    } else if (data.type === 'SCORE') {
        const { nickname, score } = data;
        const p = gameState.players.find(p => p.nickname === nickname);
        if (p) {
            if (score > p.score) p.score = score;
            broadcastState();
        }
    }
}

function broadcastState() {
    if (!gameState.isHost) return;
    const state = {
        type: 'STATE',
        status: gameState.activeQuestions.length > 0 ? 'PLAYING' : 'LOBBY',
        qIndex: gameState.currentQuestionIndex,
        questions: gameState.activeQuestions,
        players: gameState.players,
        timestamp: Date.now()
    };

    gameState.connections.forEach(conn => {
        if (conn.open) conn.send(state);
    });
}

function updateHostPlayerList() {
    const list = document.getElementById('host-player-list');
    const countEl = document.getElementById('host-player-count');

    countEl.innerText = gameState.players.length;
    list.innerHTML = gameState.players.map(p => `
        <div style="padding: 8px; border-bottom: 1px solid rgba(255,255,255,0.1); display: flex; align-items: center;">
            <span style="font-size: 1.2rem; margin-right: 10px;">${p.isBot ? '🤖' : '👤'}</span>
            <span>${p.nickname}</span>
        </div>
    `).join('');
}

// --- PLAYER LOGIC ---

async function joinGameAsPlayer() {
    tryPlayMusic();
    const roomId = document.getElementById('input-room-id').value.trim();
    const nickname = document.getElementById('input-nickname').value.trim();

    if (!roomId || !nickname) { alert("請輸入完整資訊"); return; }

    gameState.roomId = roomId;
    gameState.myNickname = nickname;
    gameState.isHost = false;

    // 1. Init Peer (Random ID)
    try {
        gameState.peer = await initPeer();

        // 2. Connect to Host
        const hostPeerId = `party-game-${roomId}`;
        console.log("Connecting to:", hostPeerId);

        const conn = gameState.peer.connect(hostPeerId);

        conn.on('open', () => {
            gameState.hostConn = conn;
            conn.send({ type: 'JOIN', nickname: nickname, id: gameState.myPeerId });

            document.getElementById('player-room-host').innerText = roomId;
            document.getElementById('player-my-name').innerText = nickname;
            showView('playerWait');
        });

        conn.on('data', (data) => {
            handlePlayerData(data);
        });

        conn.on('close', () => {
            alert("與房主斷開連線");
            showView('home');
        });

        conn.on('error', (err) => {
            console.error("Conn Error", err);
            alert("找不到房間或連線錯誤");
        });

        setTimeout(() => {
            if (!gameState.hostConn || !gameState.hostConn.open) {
                // Warning if too slow? 
            }
        }, 5000);

    } catch (e) {
        console.error(e);
        alert("連線初始化失敗");
    }
}

function handlePlayerData(data) {
    if (data.type === 'ERROR') {
        alert(data.msg);
        showView('home');
        return;
    }

    if (data.type === 'STATE') {
        const { status, qIndex, questions, players } = data;

        if (players) {
            gameState.players = players;
            updatePlayerLobbyUI(players);
            if (status === 'PLAYING') renderLeaderboard();
        }

        if (status === 'PLAYING') {
            if (!gameState.hostStarted) {
                gameState.hostStarted = true;
                gameState.activeQuestions = questions;
                startGameAsPlayer();
            } else {
                if (qIndex > gameState.currentQuestionIndex) {
                    gameState.currentQuestionIndex = qIndex;
                    loadQuestion(gameState.currentQuestionIndex);
                }
            }
        }
    }
}

// --- SYNC LISTENER (CORE) ---

// Listener Removed

function showJoinNotification(name) {
    const el = document.getElementById('join-notification');
    el.innerText = `${name} 加入了！`;
    el.style.opacity = '1';
    el.style.top = '20%'; // Animation
    setTimeout(() => {
        el.style.opacity = '0';
        el.style.top = '15%';
    }, 3000);
}

// --- GAME LOGIC ---

function startGame() {
    // HOST START
    const targetCount = parseInt(document.getElementById('select-q-count').value);

    // Prepare Pool
    let pool = [...gameState.customQuestions];
    while (pool.length < targetCount) {
        const def = CONSTANTS.DEFAULT_QUESTIONS[pool.length % CONSTANTS.DEFAULT_QUESTIONS.length];
        pool.push(JSON.parse(JSON.stringify(def)));
        if (pool.length > 100) break;
    }
    let finalQuestions = pool.slice(0, targetCount);

    // Shuffle Options
    finalQuestions = finalQuestions.map(q => {
        if (q.type === 'CHOICE') {
            const packs = q.options.map((txt, idx) => ({ txt, isCorrect: idx === q.correct }));
            packs.sort(() => Math.random() - 0.5);
            return { ...q, options: packs.map(p => p.txt), correct: packs.findIndex(p => p.isCorrect) };
        }
        return q;
    });

    gameState.activeQuestions = finalQuestions;
    gameState.totalQuestions = finalQuestions.length;
    gameState.currentQuestionIndex = 0;

    // Broadcast "START" to Players
    broadcastState();

    // Launch Local Game
    showView('game');
    loadQuestion(0);
}

function startGameAsPlayer() {
    // Player just fetched questions from syncHostState listener
    gameState.totalQuestions = gameState.activeQuestions.length;
    gameState.currentQuestionIndex = 0;
    showView('game');
    loadQuestion(0);
}

function loadQuestion(index) {
    if (index >= gameState.totalQuestions) {
        showResults();
        return;
    }

    const q = gameState.activeQuestions[index];
    setText('game-q-index', `Q${index + 1} / ${gameState.totalQuestions}`);
    setText('game-q-text', q.text);

    // Image
    const imgEl = document.getElementById('game-q-img');
    if (q.img) {
        imgEl.style.backgroundImage = `url(${q.img})`;
        imgEl.classList.remove('hidden');
    } else {
        imgEl.classList.add('hidden');
    }

    // Render Options
    const optionsContainer = document.getElementById('game-options');
    optionsContainer.innerHTML = '';

    // Show Mini Leaderboard
    document.getElementById('mini-leaderboard').style.display = 'block';

    if (q.type === 'TEXT') {
        const wrapper = document.createElement('div');
        wrapper.className = 'w-full';
        wrapper.innerHTML = `<input type="text" id="ans-text-input" placeholder="答案..." style="margin-bottom:10px;text-align:center;"><button id="btn-submit-text" class="btn btn-primary" onclick="window.submitTextAnswer()">送出</button>`;
        optionsContainer.appendChild(wrapper);
    } else {
        if (q.type === 'TF') optionsContainer.style.gridTemplateColumns = '1fr 1fr';
        else optionsContainer.style.gridTemplateColumns = '';

        q.options.forEach((optText, optIdx) => {
            const btn = document.createElement('div');
            btn.className = `option-btn ${q.type === 'TF' ? 'text-center' : ''}`;
            btn.innerText = optText;
            if (q.type === 'TF') btn.style.fontSize = '2rem';
            btn.onclick = () => handleAnswer(optIdx);
            optionsContainer.appendChild(btn);
        });
    }

    renderLeaderboard();
    gameState.startTime = Date.now();
    gameState.canAnswer = true;
    startTimer();

    // Host updates sync mainly for "Current Index" tracking
    if (gameState.isHost) broadcastState();

    updateScoreUI();
}

function startTimer() {
    if (gameState.timerInterval) clearInterval(gameState.timerInterval);
    const timerFill = document.getElementById('timer-fill');

    gameState.timerInterval = setInterval(() => {
        const elapsed = (Date.now() - gameState.startTime) / 1000;
        const remaining = CONSTANTS.QUESTION_TIME - elapsed;

        if (remaining <= 0) {
            handleTimeUp();
            return;
        }

        const percent = (remaining / CONSTANTS.QUESTION_TIME) * 100;
        timerFill.style.width = `${percent}%`;
        if (remaining < 4) timerFill.style.background = 'var(--error)';
        else if (remaining < 7) timerFill.style.background = 'var(--warning)';
        else timerFill.style.background = 'linear-gradient(to right, var(--success), var(--warning))';
    }, 100);
}

function handleTimeUp() {
    clearInterval(gameState.timerInterval);
    if (gameState.canAnswer) handleAnswer(-1);
}

window.submitTextAnswer = () => {
    const input = document.getElementById('ans-text-input');
    const isCorrect = (input.value.trim().toLowerCase() === gameState.activeQuestions[gameState.currentQuestionIndex].correctAnswer.toLowerCase());
    handleAnswer(-2, isCorrect);
};

function handleAnswer(selectedIdx, isCorrectText = false) {
    if (!gameState.canAnswer) return;
    gameState.canAnswer = false;
    clearInterval(gameState.timerInterval);

    const currentQ = gameState.activeQuestions[gameState.currentQuestionIndex];
    let isCorrect = (selectedIdx === -2) ? isCorrectText : (selectedIdx === currentQ.correct);

    const elapsed = (Date.now() - gameState.startTime) / 1000;
    const remaining = CONSTANTS.QUESTION_TIME - elapsed;

    let points = 0;
    if (isCorrect) {
        if (remaining >= 8) points = 100;
        else if (remaining >= 5) points = 60;
        else points = 30;
    }

    const me = gameState.players.find(p => p.nickname === gameState.myNickname);
    if (me) me.score += points;

    // SCORE SYNC: Report to Host
    if (!gameState.isHost && gameState.hostConn && gameState.hostConn.open) {
        gameState.hostConn.send({
            type: 'SCORE',
            nickname: gameState.myNickname,
            score: me ? me.score : 0
        });
    }

    // Visual Feedback
    if (selectedIdx >= 0) {
        const opts = document.querySelectorAll('.option-btn');
        if (opts[selectedIdx]) {
            opts[selectedIdx].classList.add(isCorrect ? 'correct' : 'wrong');
            opts[selectedIdx].classList.add('selected');
        }
        if (!isCorrect && currentQ.type !== 'TEXT' && opts[currentQ.correct]) {
            opts[currentQ.correct].classList.add('correct');
        }
    } else if (selectedIdx === -2) {
        const input = document.getElementById('ans-text-input');
        input.style.borderColor = isCorrect ? 'var(--success)' : 'var(--error)';
        const btn = document.getElementById('btn-submit-text');
        if (!isCorrect) {
            btn.innerText = `正解：${currentQ.correctAnswer}`;
            btn.className = 'btn btn-danger';
        }
    }

    // Simulate Bots (Only if Host)
    if (gameState.isHost) {
        gameState.players.forEach(p => {
            if (p.isBot) {
                if (Math.random() > 0.4) p.score += 60; // Simple bot Logic
            }
        });
        broadcastState(); // Sync scores
    }

    renderLeaderboard();
    updateScoreUI();

    setTimeout(() => {
        gameState.currentQuestionIndex++;
        loadQuestion(gameState.currentQuestionIndex);
    }, 1500);
}

function renderLeaderboard() {
    const list = document.getElementById('mini-leaderboard-list');
    const sorted = [...gameState.players].sort((a, b) => b.score - a.score);
    list.innerHTML = sorted.slice(0, 5).map((p, i) => `
        <div style="display:flex; justify-content:space-between; padding:4px 0; color: ${p.nickname === gameState.myNickname ? 'var(--primary)' : '#ccc'}; font-weight:${p.nickname === gameState.myNickname ? 'bold' : 'normal'};">
            <span>#${i + 1} ${p.nickname}</span>
            <span>${p.score}</span>
        </div>
    `).join('');
}

function showResults() {
    showView('result');
    const sorted = [...gameState.players].sort((a, b) => b.score - a.score);
    const container = document.getElementById('final-rank-display');
    const myRank = sorted.findIndex(p => p.nickname === gameState.myNickname) + 1;
    const me = sorted.find(p => p.nickname === gameState.myNickname);

    let html = `
        <div class="card" style="background:rgba(255,255,255,0.1); margin-bottom:20px;">
            <h3>你的成績</h3>
            <h1 style="font-size:3rem; color:var(--primary); margin:10px 0;">${me ? me.score : 0} 分</h1>
            <p>排名：第 ${myRank} 名</p>
        </div>
        <h3>🏆 英雄榜</h3>
        <div style="display:flex; flex-direction:column; gap:10px;">
    `;
    html += sorted.map((p, i) => `
        <div class="leaderboard-item" style="background:${p.nickname === gameState.myNickname ? 'rgba(99, 102, 241, 0.2)' : 'transparent'};">
            <span class="${i < 3 ? 'rank-' + (i + 1) : ''}">#${i + 1} ${p.nickname}</span>
            <span>${p.score} 分</span>
        </div>
    `).join('');
    html += `</div>`;
    container.innerHTML = html;
}

// Helpers & Init
function updatePlayerLobbyUI(players) {
    const listEl = document.getElementById('player-lobby-list');
    const countEl = document.getElementById('player-lobby-count');
    const hostNameEl = document.getElementById('player-room-host');

    if (listEl && countEl) {
        countEl.innerText = players.length;
        listEl.innerHTML = players.map(p => `
            <div style="padding: 6px; border-bottom: 1px solid rgba(255,255,255,0.05); display: flex; align-items: center; justify-content: center;">
                <span style="font-size: 1rem; margin-right: 8px;">${p.nickname === gameState.myNickname ? '⭐' : (p.id === 'host' ? '👑' : '👤')}</span>
                <span style="${p.nickname === gameState.myNickname ? 'color: var(--primary); font-weight: bold;' : 'color: #ccc;'}">
                    ${p.nickname}
                </span>
            </div>
        `).join('');
    }

    const hostReq = players.find(p => p.id === 'host');
    if (hostReq && hostNameEl) hostNameEl.innerText = hostReq.nickname;
}

function bindClick(id, handler) { const el = document.getElementById(id); if (el) el.onclick = handler; }
function setText(id, text) { const el = document.getElementById(id); if (el) el.innerText = text; }
function updateScoreUI() {
    const me = gameState.players.find(p => p.nickname === gameState.myNickname);
    const score = me ? me.score : 0;
    setText('game-score', `${score} 分`);
}
function copyInviteLink() {
    const url = `${window.location.origin}${window.location.pathname}?room=${gameState.roomId}`;
    navigator.clipboard.writeText(url).then(() => alert("已複製連結！")).catch(() => prompt("請複製連結：", url));
}
function addCustomQuestion() { /* Kept simple for brevity, same logic as before */
    const type = document.getElementById('edit-q-type').value;
    const text = document.getElementById('edit-q-text').value.trim();
    if (!text) { alert("請輸入題目"); return; }
    let qData = { type, text, img: null };

    if (type === 'CHOICE') {
        const o0 = document.getElementById('edit-opt-0').value.trim();
        const o1 = document.getElementById('edit-opt-1').value.trim();
        const o2 = document.getElementById('edit-opt-2').value.trim();
        const o3 = document.getElementById('edit-opt-3').value.trim();
        if (!o0 || !o1) return;
        qData.options = [o0, o1, o2, o3].filter(x => x); qData.correct = 0;
    } else if (type === 'TF') {
        qData.options = ["O", "X"]; qData.correct = parseInt(document.querySelector('input[name="tf-correct"]:checked').value);
    } else {
        const ans = document.getElementById('edit-text-answer').value.trim();
        if (!ans) return; qData.correctAnswer = ans;
    }

    // Check Box Logic for Image (simplified for length)
    // ... (Use existing logic)
    gameState.customQuestions.push(qData);
    alert("已新增");
    setText('custom-q-list', `已新增 ${gameState.customQuestions.length} 題`);
}
function initEditorLogic() { /* Bind onchange */
    const typeSelect = document.getElementById('edit-q-type');
    if (typeSelect) {
        typeSelect.onchange = () => {
            ['choice', 'tf', 'text'].forEach(t => document.getElementById(`editor-type-${t}`).style.display = 'none');
            const val = typeSelect.value.toLowerCase();
            const map = { 'choice': 'grid', 'tf': 'flex', 'text': 'block' };
            const el = document.getElementById(`editor-type-${val}`);
            el.classList.remove('hidden'); el.style.display = map[val];
        };
    }
}
function initMusic() {
    const audio = document.getElementById('bg-music');
    const btn = document.getElementById('btn-music-toggle');
    if (audio) {
        audio.volume = 0.3;
        btn.onclick = () => { if (audio.paused) { audio.play(); btn.innerText = '🎵'; btn.style.opacity = '1'; } else { audio.pause(); btn.innerText = '🔇'; btn.style.opacity = '0.5'; } };
    }
}
function tryPlayMusic() { const a = document.getElementById('bg-music'); if (a && a.paused) a.play().catch(() => { }); }

document.addEventListener('DOMContentLoaded', initApp);
