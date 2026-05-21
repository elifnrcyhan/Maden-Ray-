const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const uiLayer = document.getElementById("ui-layer");
const menuContent = document.getElementById("menu-content");
const actionBtn = document.getElementById("action-btn");

// =====================
// SESLER
// =====================
const goldSound = new Audio("assets/sounds/gold.mp3"); goldSound.volume = 0.4;
const crashSound = new Audio("assets/sounds/hit.mp3"); crashSound.volume = 0.5;
const explosionSound = new Audio("assets/sounds/rockbom.mp3"); explosionSound.volume = 0.5;
const bgMusic = new Audio("assets/sounds/arkaplan.mp3"); bgMusic.volume = 0.2; bgMusic.loop = true;
const moveSound = new Audio("assets/sounds/ray.mp3"); moveSound.volume = 0.10;

let moveSoundCooldown = 0;

// =====================
// ASSETS
// =====================
const images = {};
const assets = {
    bg: "assets/images/background2.png",
    player: "assets/images/wagon.png",
    railH: "assets/images/yatay.png",
    railV: "assets/images/dikey.png",
    railTL: "assets/images/sol_ust.png",
    railTR: "assets/images/sag_ust.png",
    railBL: "assets/images/sol_alt.png",
    railBR: "assets/images/sag_alt.png",
    rock: "assets/images/rock.png",
    gold: "assets/images/gold.jpeg",
    miner: "assets/images/miner.png",
    bomb: "assets/images/bomb.png"
};

let loaded = 0;
let ready = false;
for (let k in assets) {
    images[k] = new Image();
    images[k].src = assets[k];
    images[k].onload = () => { if (++loaded === Object.keys(assets).length) ready = true; };
}

// =====================
// OYUN DEĞİŞKENLERİ
// =====================
const gridSize = 7;
let score = 0, gameOver = false, gameStarted = false, canMove = true;
const ENTITY = { NONE: 0, ROCK: 1, GOLD: 2, MINER: 3, BOMB: 4 };

let rails, entities, nextRowEntities, minerEffects, player;
let scrollProgress = 0;
const scrollDuration = 2000;

// Bağımsız akacak altınlar ve otomatik akış zamanlayıcısı
let collectedGolds = [];
let goldMoveTimer = 0;
const goldMoveInterval = 200; // Altınların rayda kare değiştirme hızı (milisaniye)

function initGame() {
    score = 0;
    gameOver = false;
    scrollProgress = 0;
    goldMoveTimer = 0;
    minerEffects = [];
    collectedGolds = []; 
    rails = Array.from({ length: gridSize }, () => Array(gridSize).fill(null));
    entities = Array.from({ length: gridSize }, () => Array(gridSize).fill(ENTITY.NONE));
    nextRowEntities = Array(gridSize).fill(ENTITY.NONE);
    
    player = { x: Math.floor(gridSize / 2), y: gridSize - 2, angle: 0 };
    rails[player.x][player.y] = { up: false, right: false, down: false, left: false };

    for (let y = 0; y < gridSize - 1; y++) {
        for (let x = 0; x < gridSize; x++) {
            const r = Math.random();
            if (r < 0.15) entities[x][y] = ENTITY.ROCK;
            else if (r < 0.20) entities[x][y] = ENTITY.GOLD;
            else if (r < 0.25) entities[x][y] = ENTITY.BOMB;
            else if (r < 0.30) entities[x][y] = ENTITY.MINER;
        }
    }
    prepareNextRow();
}

actionBtn.onclick = () => {
    if (!gameStarted || gameOver) {
        initGame();
        gameStarted = true;
        uiLayer.style.display = "none";
        bgMusic.play();
    }
};

function prepareNextRow() {
    for (let x = 0; x < gridSize; x++) {
        const r = Math.random();
        if (r < 0.15) nextRowEntities[x] = ENTITY.ROCK;
        else if (r < 0.22) nextRowEntities[x] = ENTITY.GOLD;
        else if (r < 0.28) nextRowEntities[x] = ENTITY.BOMB;
        else if (r < 0.34) nextRowEntities[x] = ENTITY.MINER; 
        else nextRowEntities[x] = ENTITY.NONE;
    }
}

// =====================
// MEKANİKLER: KAYA PATLATMA (Flood Fill)
// =====================
function checkRockBreak() {
    const visited = Array.from({ length: gridSize }, () => Array(gridSize).fill(false));
    const queue = [];

    for (let x = 0; x < gridSize; x++) {
        queue.push([x, 0], [x, gridSize - 1]);
    }
    for (let y = 0; y < gridSize; y++) {
        queue.push([0, y], [gridSize - 1, y]);
    }

    function canPass(x, y, nx, ny) {
        if (nx < 0 || ny < 0 || nx >= gridSize || ny >= gridSize) return false;
        const dx = nx - x;
        const dy = ny - y;
        const r = rails[x][y];
        const nr = rails[nx][ny];
        if (!r && !nr) return true;
        if (dx === 1) return r?.right && nr?.left;
        if (dx === -1) return r?.left && nr?.right;
        if (dy === 1) return r?.down && nr?.up;
        if (dy === -1) return r?.up && nr?.down;
        return false;
    }

    while (queue.length) {
        const [x, y] = queue.shift();
        if (visited[x][y]) continue;
        visited[x][y] = true;
        [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => {
            if (canPass(x, y, x + dx, y + dy)) queue.push([x + dx, y + dy]);
        });
    }

    for (let x = 0; x < gridSize; x++) {
        for (let y = 0; y < gridSize; y++) {
            if (!visited[x][y] && entities[x][y] === ENTITY.ROCK) {
                explosionSound.currentTime = 0;
                explosionSound.play();
                entities[x][y] = ENTITY.NONE;
                score += 5;
                minerEffects.push({ x: x, y: y, life: 600, isExplosion: true });
            }
        }
    }
}

// =====================
// MEKANİKLER: BOMBA (Zincirleme)
// =====================
function explode(tx, ty) {
    explosionSound.currentTime = 0; 
    explosionSound.play();
    
    for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
            const nx = tx + dx;
            const ny = ty + dy;

            if (nx >= 0 && nx < gridSize && ny >= 0 && ny < gridSize) {
                const target = entities[nx][ny];
                if (target !== ENTITY.NONE) {
                    minerEffects.push({ x: nx, y: ny, life: 600, isExplosion: true });
                    if (target === ENTITY.ROCK) {
                        score += 1;
                        entities[nx][ny] = ENTITY.NONE;
                    } else if (target === ENTITY.GOLD) {
                        entities[nx][ny] = ENTITY.NONE;
                    } else if (target === ENTITY.BOMB) {
                        entities[nx][ny] = ENTITY.NONE;
                        explode(nx, ny);
                    }
                }
            }
        }
    }
}

// =====================
// HAREKET KONTROLÜ
// =====================
window.addEventListener("keydown", (e) => {
    if (!gameStarted || gameOver || !canMove) return;
    const px = player.x, py = player.y;
    
    if (e.code === "ArrowRight") { player.x++; player.angle = Math.PI / 2; }
    else if (e.code === "ArrowLeft") { player.x--; player.angle = -Math.PI / 2; }
    else if (e.code === "ArrowUp") { player.y--; player.angle = 0; }
    else if (e.code === "ArrowDown") { player.y++; player.angle = Math.PI; }

    player.x = Math.max(0, Math.min(gridSize - 1, player.x));
    player.y = Math.max(0, Math.min(gridSize - 1, player.y));
    
    if (px === player.x && py === player.y) return;

    if (moveSoundCooldown <= 0) {
        moveSound.currentTime = 0; moveSound.play();
        moveSoundCooldown = 70;
    }

    let moveDir = player.x > px ? "right" : player.x < px ? "left" : player.y > py ? "down" : "up";
    const opp = { right: "left", left: "right", up: "down", down: "up" };

    if (rails[player.x][player.y] && rails[player.x][player.y][opp[moveDir]]) {
        endGame(); return;
    }

    canMove = false;
    if (!rails[player.x][player.y]) rails[player.x][player.y] = { up: false, right: false, down: false, left: false };
    rails[px][py][moveDir] = true;
    rails[player.x][player.y][opp[moveDir]] = true;

    if (entities[player.x][player.y] === ENTITY.ROCK) endGame();
    if (entities[player.x][player.y] === ENTITY.BOMB) {
        entities[player.x][player.y] = ENTITY.NONE;
        explode(player.x, player.y);
    }
    if (entities[player.x][player.y] === ENTITY.GOLD) {
        goldSound.currentTime = 0; goldSound.play();
        entities[player.x][player.y] = ENTITY.NONE; 
        score += 1;
        
        collectedGolds.push({
            x: px,
            y: py,
            drawX: px,
            drawY: py,
            lastX: px,
            lastY: py,
            rewardedMiners: []
        });
    }

    checkGoldNearMiners();
    checkRockBreak();
});

window.addEventListener("keyup", () => canMove = true);

// AKIŞ MANTIĞI: Altınlar sadece rayları takip ederek doğrudan aşağı/yanlara akar
function moveGoldsOnRails() {
    for (let i = collectedGolds.length - 1; i >= 0; i--) {
        let gold = collectedGolds[i];
        let currentRail = rails[gold.x][gold.y];
        
        if (!currentRail) continue;

        let nextPos = null;

        if (currentRail.down && gold.y < gridSize - 1 && rails[gold.x][gold.y + 1]?.up) {
            nextPos = { x: gold.x, y: gold.y + 1 };
        } 
        else if (currentRail.right && gold.x < gridSize - 1 && rails[gold.x + 1][gold.y]?.left && (gold.x + 1 !== gold.lastX)) {
            nextPos = { x: gold.x + 1, y: gold.y };
        } 
        else if (currentRail.left && gold.x > 0 && rails[gold.x - 1][gold.y]?.right && (gold.x - 1 !== gold.lastX)) {
            nextPos = { x: gold.x - 1, y: gold.y };
        }

        if (nextPos) {
            gold.lastX = gold.x;
            gold.lastY = gold.y;
            gold.x = nextPos.x;
            gold.y = nextPos.y;
        }
    }
    checkGoldNearMiners();
}

// ÖZELLİK: Altınlar madencinin yanından geçerken doğrudan +1 puan ekler
function checkGoldNearMiners() {
    for (let x = 0; x < gridSize; x++) {
        for (let y = 0; y < gridSize; y++) {
            if (entities[x][y] === ENTITY.MINER) {
                collectedGolds.forEach(gold => {
                    const dx = Math.abs(gold.x - x);
                    const dy = Math.abs(gold.y - y);
                    if ((dx === 0 && dy === 1) || (dx === 1 && dy === 0)) {
                        const minerId = `${x},${y}`;
                        // Eğer bu altın o madenciden daha önce bonus almadıysa +1 puan ekle
                        if (!gold.rewardedMiners.includes(minerId)) {
                            gold.rewardedMiners.push(minerId);
                            score += 1; // Doğrudan +1 puan ekleniyor
                            goldSound.currentTime = 0; goldSound.play();
                            minerEffects.push({ x: x, y: y, life: 400, isExplosion: false });
                        }
                    }
                });
            }
        }
    }
}

function endGame() {
    crashSound.play();
    gameOver = true;
    bgMusic.pause();
    uiLayer.style.display = "flex";
    menuContent.innerHTML = `<h1>ÖLDÜN!</h1><p style="font-size:24px">Skor: ${score}</p><button onclick="location.reload()">TEKRAR DENE</button>`;
}

// =====================
// HARİTA VE AKIŞ GÜNCELLEME
// =====================
function update(dt) {
    if (!gameStarted || gameOver) return;
    
    goldMoveTimer += dt;
    if (goldMoveTimer >= goldMoveInterval) {
        moveGoldsOnRails();
        goldMoveTimer = 0;
    }

    collectedGolds.forEach(gold => {
        gold.drawX += (gold.x - gold.drawX) * 0.15;
        gold.drawY += (gold.y - gold.drawY) * 0.15;
    });

    scrollProgress += dt / scrollDuration;
    
    if (scrollProgress >= 1) {
        for (let x = 0; x < gridSize; x++) {
            for (let y = gridSize - 1; y > 0; y--) {
                rails[x][y] = rails[x][y - 1];
                entities[x][y] = entities[x][y - 1];
            }
            entities[x][0] = nextRowEntities[x];
            rails[x][0] = null;
        }
        prepareNextRow();
        player.y++;
        
        collectedGolds.forEach(gold => {
            gold.y++;
            gold.drawY++; 
            gold.lastY++;
        });
        
        if (player.y >= gridSize) endGame();
        scrollProgress = 0;
        checkRockBreak();
    }
    
    collectedGolds = collectedGolds.filter(gold => gold.y < gridSize - 1);

    minerEffects.forEach(e => e.life -= dt);
    minerEffects = minerEffects.filter(e => e.life > 0);
    moveSoundCooldown -= dt;
}

// =====================
// RENDERING (ÇİZİM)
// =====================
function draw() {
    if (!ready) return;
    const tile = Math.min(canvas.width, canvas.height) / gridSize;
    const offX = (canvas.width - gridSize * tile) / 2;
    const baseY = (canvas.height - gridSize * tile) / 2;
    const scrollY = scrollProgress * tile;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    ctx.drawImage(images.bg, offX, baseY + scrollY, gridSize * tile, gridSize * tile);
    ctx.drawImage(images.bg, offX, baseY + scrollY - (gridSize * tile), gridSize * tile, gridSize * tile);

    if (gameStarted) {
        for (let x = 0; x < gridSize; x++) {
            for (let y = -1; y < gridSize; y++) {
                const px = offX + x * tile;
                const py = baseY + y * tile + scrollY;
                let item = (y === -1) ? nextRowEntities[x] : entities[x][y];
                
                if (item === ENTITY.ROCK) ctx.drawImage(images.rock, px, py, tile, tile);
                if (item === ENTITY.BOMB) ctx.drawImage(images.bomb, px, py, tile, tile);
                if (item === ENTITY.GOLD) ctx.drawImage(images.gold, px, py, tile, tile);
                
                if (item === ENTITY.MINER) {
                    ctx.drawImage(images.miner, px - (tile * 0.5) / 2, py - (tile * 0.5) / 2, tile * 0.5, tile * 0.5);
                }
                
                if (y >= 0 && rails[x][y]) {
                    const r = rails[x][y];
                    let img = null;
                    if (r.left && r.right) img = images.railH;
                    else if (r.up && r.down) img = images.railV;
                    else if (r.up && r.right) img = images.railBR;
                    else if (r.up && r.left) img = images.railBL;
                    else if (r.down && r.right) img = images.railTR;
                    else if (r.down && r.left) img = images.railTL;
                    if (img) ctx.drawImage(img, px, py, tile, tile);
                }
            }
        }

        collectedGolds.forEach(gold => {
            if (gold.y >= 0 && gold.y < gridSize) {
                const goldX = offX + gold.drawX * tile;
                const goldY = baseY + gold.drawY * tile + scrollY;
                ctx.drawImage(images.gold, goldX, goldY, tile, tile);
            }
        });

        minerEffects.forEach(e => {
            const t = e.life / 600;
            ctx.beginPath();
            ctx.arc(offX + e.x * tile + tile/2, baseY + e.y * tile + tile/2 + scrollY, tile * (0.2 + (1-t)*0.8), 0, Math.PI*2);
            ctx.strokeStyle = `rgba(255,100,0,${t})`;
            ctx.lineWidth = 6;
            ctx.stroke();
        });

        const vagonX = offX + player.x * tile + tile / 2;
        const vagonY = baseY + player.y * tile + scrollY + tile / 2;
        ctx.save();
        ctx.translate(vagonX, vagonY);
        ctx.rotate(player.angle);
        ctx.drawImage(images.player, -tile/2, -tile/2, tile, tile);
        ctx.restore();

        // ARAYÜZ ÇİZİMİ
        ctx.fillStyle = "white";
        ctx.font = "bold 24px Arial";
        ctx.textAlign = "left";
        ctx.fillText("Skor: " + score, 20, 40);
    }
}

let last = 0;
function loop(t) {
    const dt = t - last; last = t;
    update(dt); draw();
    requestAnimationFrame(loop);
}

window.addEventListener("resize", () => {
    canvas.width = window.innerWidth; canvas.height = window.innerHeight;
});
canvas.width = window.innerWidth; canvas.height = window.innerHeight;
loop(0);